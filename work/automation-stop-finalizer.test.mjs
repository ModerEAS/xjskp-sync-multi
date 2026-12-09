import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  clearAutomationStopRequest,
  readAutomationStopRequest,
  writeAutomationStopRequest,
} from "./automation-stop.mjs";
import {
  createTeamOrderArchive,
  createTeamOrderRunId,
} from "./team-order-archive.mjs";
import { runGardenCycle } from "./inspect-garden-dryrun.mjs";
import * as automation from "./inspect-garden-dryrun.mjs";

test("user stop finalization writes real status and team archive artifacts after flush", async () => {
  assert.equal(typeof automation.finalizeUserStopped, "function");
  assert.equal(typeof automation.createTeamOrderSessionRuntime, "function");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "automation-user-stopped-artifacts-"));
  const previousEnv = Object.fromEntries(
    ["STATUS_DOC_DIR", "STATUS_JSON_PATH", "STATUS_HTML_PATH", "STATUS_MD_PATH", "PROFILE_ID"]
      .map((key) => [key, process.env[key]]),
  );
  const jsonPath = path.join(dir, "garden-status.json");
  const htmlPath = path.join(dir, "garden-status.html");
  const mdPath = path.join(dir, "garden-status.md");
  const archiveCalls = {
    instances: 0,
    commit: 0,
  };
  try {
    process.env.STATUS_DOC_DIR = dir;
    process.env.STATUS_JSON_PATH = jsonPath;
    process.env.STATUS_HTML_PATH = htmlPath;
    process.env.STATUS_MD_PATH = mdPath;
    process.env.PROFILE_ID = "main";
    const startTime = Date.now();
    const activeTime = startTime + 125;
    const syncValue = {
      orderTeamTot: {
        orderTeam: {
          status: 2,
          startTime,
          activeTime,
          orderNum: 1,
          flowerId: 23_001,
        },
      },
      $usrTot: {
        data: {
          id: "uid-main",
          bag: { 23_001: 15 },
        },
      },
    };
    const runtime = automation.createTeamOrderSessionRuntime(syncValue, {
      profileId: "main",
      statusDir: dir,
      teamOrderConfig: {
        durationSeconds: 50,
        maxOrderNum: 160,
        refreshPerSecond: 4,
        orders: new Map([[1, { orderNum: 1, flowerNum: 15 }]]),
      },
      createTeamOrderArchive(options) {
        archiveCalls.instances++;
        const archive = createTeamOrderArchive(options);
        return {
          commit(value) {
            archiveCalls.commit++;
            return archive.commit(value);
          },
        };
      },
    });

    await automation.finalizeUserStopped(syncValue, runtime, { cycle: 7 });

    const statusJson = JSON.parse(await fs.readFile(jsonPath, "utf8"));
    const statusHtml = await fs.readFile(htmlPath, "utf8");
    assert.equal(statusJson.summary.automationStopped.reason, "user-stopped");
    assert.match(statusHtml, /用户停止/);
    assert.deepEqual(archiveCalls, {
      instances: 1,
      commit: 1,
    });

    const archiveDir = path.join(dir, "team-orders");
    const archiveNames = (await fs.readdir(archiveDir)).filter((name) => name.endsWith(".json"));
    assert.equal(archiveNames.length, 1);
    const ledger = JSON.parse(await fs.readFile(path.join(archiveDir, archiveNames[0]), "utf8"));
    const expectedRunId = createTeamOrderRunId({
      profileId: "main",
      uid: "uid-main",
      startTime,
      activeTime,
    });
    assert.equal(archiveNames[0], `${expectedRunId}.json`);
    assert.equal(ledger.runId, expectedRunId);
    assert.equal(ledger.finalStatus, "user-stopped");
    assert.equal(ledger.stopReason, "用户停止");
    assert.equal(ledger.events.at(-1).reason, "user-stopped");
    assert.equal(ledger.events.at(-1).message, "用户停止");
    const archiveHtml = await fs.readFile(path.join(archiveDir, ledger.htmlFile), "utf8");
    assert.match(archiveHtml, /用户停止/);
  } finally {
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value == null) delete process.env[key];
      else process.env[key] = value;
    }
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("finalizer does not append or finish the same user-stopped run twice", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "automation-user-stop-idempotent-"));
  const previousEnv = Object.fromEntries(
    ["STATUS_DOC_DIR", "STATUS_JSON_PATH", "STATUS_HTML_PATH", "STATUS_MD_PATH", "PROFILE_ID"]
      .map((key) => [key, process.env[key]]),
  );
  const archiveCalls = {
    instances: 0,
    commit: 0,
  };
  const startTime = 1_800_000_000_000;
  const createdTime = 1_800_000_000_125;
  const expectedRunId = createTeamOrderRunId({
    profileId: "main",
    uid: "uid-main",
    startTime,
  });
  const syncValue = {
    orderTeamTot: {
      orderTeam: {
        status: 2,
        startTime,
        activeTime: "",
        createdTime,
        orderNum: 1,
        flowerId: 23_001,
      },
    },
    $usrTot: {
      data: {
        id: "uid-main",
        bag: { 23_001: 15 },
      },
    },
  };
  try {
    process.env.STATUS_DOC_DIR = dir;
    process.env.STATUS_JSON_PATH = path.join(dir, "garden-status.json");
    process.env.STATUS_HTML_PATH = path.join(dir, "garden-status.html");
    process.env.STATUS_MD_PATH = path.join(dir, "garden-status.md");
    process.env.PROFILE_ID = "main";
    const runtime = automation.createTeamOrderSessionRuntime(syncValue, {
      profileId: "main",
      statusDir: dir,
      teamOrderConfig: {
        durationSeconds: 50,
        maxOrderNum: 160,
        refreshPerSecond: 4,
        orders: new Map([[1, { orderNum: 1, flowerNum: 15 }]]),
      },
      createTeamOrderArchive(options) {
        archiveCalls.instances++;
        const archive = createTeamOrderArchive(options);
        return {
          commit(value) {
            archiveCalls.commit++;
            return archive.commit(value);
          },
        };
      },
    });

    runtime.requestStop("user-stop");
    const stopped = await runtime.handle(syncValue, {
      trigger: "cycle",
      config: runtime.config,
      capability: { ready: true },
      experienceGuard: { blocked: false },
    });
    assert.equal(stopped.finalReason, "user-stop");

    await automation.finalizeUserStopped(syncValue, runtime, { cycle: 7 });

    assert.deepEqual(archiveCalls, {
      instances: 1,
      commit: 1,
    });
    const archiveDir = path.join(dir, "team-orders");
    const archiveNames = (await fs.readdir(archiveDir)).filter((name) => name.endsWith(".json"));
    assert.deepEqual(archiveNames, [`${expectedRunId}.json`]);
    const ledger = JSON.parse(await fs.readFile(path.join(archiveDir, archiveNames[0]), "utf8"));
    assert.equal(ledger.runId, expectedRunId);
    assert.equal(ledger.finalStatus, "user-stopped");
    assert.equal(ledger.events.filter((event) => event.reason === "user-stopped").length, 1);
  } finally {
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value == null) delete process.env[key];
      else process.env[key] = value;
    }
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("finalizer does not pollute an already completed team-order ledger", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "automation-completed-stop-idempotent-"));
  const previousEnv = Object.fromEntries(
    ["STATUS_DOC_DIR", "STATUS_JSON_PATH", "STATUS_HTML_PATH", "STATUS_MD_PATH", "PROFILE_ID"]
      .map((key) => [key, process.env[key]]),
  );
  const archiveCalls = {
    instances: 0,
    commit: 0,
  };
  const startTime = 1_800_000_000_000;
  const activeTime = 1_800_000_000_125;
  const expectedRunId = createTeamOrderRunId({
    profileId: "main",
    uid: "uid-main",
    startTime,
  });
  const syncValue = {
    orderTeamTot: {
      orderTeam: {
        status: 2,
        startTime,
        activeTime,
        orderNum: 161,
        flowerId: 23_001,
      },
    },
    $usrTot: {
      data: {
        id: "uid-main",
        bag: {},
      },
    },
  };
  try {
    process.env.STATUS_DOC_DIR = dir;
    process.env.STATUS_JSON_PATH = path.join(dir, "garden-status.json");
    process.env.STATUS_HTML_PATH = path.join(dir, "garden-status.html");
    process.env.STATUS_MD_PATH = path.join(dir, "garden-status.md");
    process.env.PROFILE_ID = "main";
    const runtime = automation.createTeamOrderSessionRuntime(syncValue, {
      profileId: "main",
      statusDir: dir,
      teamOrderConfig: {
        durationSeconds: 50,
        maxOrderNum: 160,
        refreshPerSecond: 4,
        orders: new Map(),
      },
      createTeamOrderArchive(options) {
        archiveCalls.instances++;
        const archive = createTeamOrderArchive(options);
        return {
          commit(value) {
            archiveCalls.commit++;
            return archive.commit(value);
          },
        };
      },
    });

    const completed = await runtime.handle(syncValue, {
      trigger: "cycle",
      config: runtime.config,
      capability: { ready: true },
      experienceGuard: { blocked: false },
    });
    assert.equal(completed.finalReason, "order-max-reached");
    const callsAfterCompletion = { ...archiveCalls };

    await automation.finalizeUserStopped(syncValue, runtime, { cycle: 7 });

    assert.deepEqual(archiveCalls, callsAfterCompletion);
    assert.deepEqual(callsAfterCompletion, {
      instances: 1,
      commit: 1,
    });
    const archiveDir = path.join(dir, "team-orders");
    const archiveNames = (await fs.readdir(archiveDir)).filter((name) => name.endsWith(".json"));
    assert.deepEqual(archiveNames, [`${expectedRunId}.json`]);
    const ledger = JSON.parse(await fs.readFile(path.join(archiveDir, archiveNames[0]), "utf8"));
    assert.equal(ledger.runId, expectedRunId);
    assert.equal(ledger.finalStatus, "completed");
    assert.equal(ledger.events.some((event) => event.reason === "user-stopped"), false);
  } finally {
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value == null) delete process.env[key];
      else process.env[key] = value;
    }
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("finalizer retries a failed one-shot commit on the same wrapper", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "automation-stop-finish-retry-"));
  const previousEnv = Object.fromEntries(
    ["STATUS_DOC_DIR", "STATUS_JSON_PATH", "STATUS_HTML_PATH", "STATUS_MD_PATH", "PROFILE_ID"]
      .map((key) => [key, process.env[key]]),
  );
  const archiveCalls = {
    instances: 0,
    commit: 0,
  };
  const expectedRunId = createTeamOrderRunId({
    profileId: "main",
    uid: "uid-main",
    startTime: 1_800_000_000_000,
  });
  const syncValue = {
    orderTeamTot: {
      orderTeam: {
        status: 2,
        startTime: 1_800_000_000_000,
        activeTime: 1_800_000_000_125,
        orderNum: 1,
        flowerId: 23_001,
      },
    },
    $usrTot: {
      data: {
        id: "uid-main",
        bag: { 23_001: 15 },
      },
    },
  };
  try {
    process.env.STATUS_DOC_DIR = dir;
    process.env.STATUS_JSON_PATH = path.join(dir, "garden-status.json");
    process.env.STATUS_HTML_PATH = path.join(dir, "garden-status.html");
    process.env.STATUS_MD_PATH = path.join(dir, "garden-status.md");
    process.env.PROFILE_ID = "main";
    const runtime = automation.createTeamOrderSessionRuntime(syncValue, {
      profileId: "main",
      statusDir: dir,
      teamOrderConfig: {
        durationSeconds: 50,
        maxOrderNum: 160,
        refreshPerSecond: 4,
        orders: new Map([[1, { orderNum: 1, flowerNum: 15 }]]),
      },
      createTeamOrderArchive(options) {
        archiveCalls.instances++;
        const archive = createTeamOrderArchive(options);
        return {
          commit(value) {
            archiveCalls.commit++;
            if (archiveCalls.commit === 1) {
              throw new Error("controlled first commit failure");
            }
            return archive.commit(value);
          },
        };
      },
    });

    runtime.requestStop("user-stop");
    const stopped = await runtime.handle(syncValue, {
      trigger: "cycle",
      config: runtime.config,
      capability: { ready: true },
      experienceGuard: { blocked: false },
    });
    assert.equal(stopped.finalReason, "user-stop");
    assert.deepEqual(archiveCalls, {
      instances: 1,
      commit: 1,
    });

    await automation.finalizeUserStopped(syncValue, runtime, { cycle: 7 });

    assert.deepEqual(archiveCalls, {
      instances: 1,
      commit: 2,
    });
    const archiveDir = path.join(dir, "team-orders");
    const archiveNames = (await fs.readdir(archiveDir)).filter((name) => name.endsWith(".json"));
    assert.deepEqual(archiveNames, [`${expectedRunId}.json`]);
    const ledger = JSON.parse(await fs.readFile(path.join(archiveDir, archiveNames[0]), "utf8"));
    assert.equal(ledger.runId, expectedRunId);
    assert.equal(ledger.finalStatus, "user-stopped");
    assert.equal(ledger.events.filter((event) => event.reason === "user-stopped").length, 1);
  } finally {
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value == null) delete process.env[key];
      else process.env[key] = value;
    }
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("stored-order-only identity remains idempotent after stop finalization", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "automation-stored-stop-idempotent-"));
  const previousEnv = Object.fromEntries(
    ["STATUS_DOC_DIR", "STATUS_JSON_PATH", "STATUS_HTML_PATH", "STATUS_MD_PATH", "PROFILE_ID"]
      .map((key) => [key, process.env[key]]),
  );
  const archiveCalls = {
    instances: 0,
    commit: 0,
  };
  const expectedRunId = createTeamOrderRunId({
    profileId: "main",
    uid: "uid-main",
    startTime: 1_800_000_000_000,
  });
  const syncValue = {
    orderTeamTot: {
      orderTeam: {
        status: 0,
        storedOrders: [{
          npcId: 1,
          expireTime: 1_900_000_000_000,
          startTime: 1_800_000_000_000,
          activeTime: 1_800_000_000_125,
        }],
      },
    },
    $usrTot: {
      data: {
        id: "uid-main",
        bag: {},
      },
    },
  };
  try {
    process.env.STATUS_DOC_DIR = dir;
    process.env.STATUS_JSON_PATH = path.join(dir, "garden-status.json");
    process.env.STATUS_HTML_PATH = path.join(dir, "garden-status.html");
    process.env.STATUS_MD_PATH = path.join(dir, "garden-status.md");
    process.env.PROFILE_ID = "main";
    const runtime = automation.createTeamOrderSessionRuntime(syncValue, {
      profileId: "main",
      statusDir: dir,
      teamOrderConfig: {
        durationSeconds: 50,
        maxOrderNum: 160,
        refreshPerSecond: 4,
        orders: new Map(),
      },
      createTeamOrderArchive(options) {
        archiveCalls.instances++;
        const archive = createTeamOrderArchive(options);
        return {
          commit(value) {
            archiveCalls.commit++;
            return archive.commit(value);
          },
        };
      },
    });

    runtime.requestStop("user-stop");
    const stopped = await runtime.handle(syncValue, {
      trigger: "cycle",
      config: runtime.config,
      capability: { ready: true },
      experienceGuard: { blocked: false },
    });
    assert.equal(stopped.finalReason, "user-stop");

    await automation.finalizeUserStopped(syncValue, runtime, { cycle: 7 });

    assert.deepEqual(archiveCalls, {
      instances: 1,
      commit: 1,
    });
    const archiveDir = path.join(dir, "team-orders");
    const archiveNames = (await fs.readdir(archiveDir)).filter((name) => name.endsWith(".json"));
    assert.deepEqual(archiveNames, [`${expectedRunId}.json`]);
    const ledger = JSON.parse(await fs.readFile(path.join(archiveDir, archiveNames[0]), "utf8"));
    assert.equal(ledger.runId, expectedRunId);
    assert.equal(ledger.finalStatus, "user-stopped");
    assert.equal(ledger.events.filter((event) => event.reason === "user-stopped").length, 1);
  } finally {
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value == null) delete process.env[key];
      else process.env[key] = value;
    }
    await fs.rm(dir, { recursive: true, force: true });
  }
});
