import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { ITEM_IDS } from "./garden-state.mjs";

import {
  assignCycleEnv,
  getCyclicNoteTasksForTest,
  makeCyclicNoteRequestFixture,
  makeCyclicNoteSync,
  makeSync,
  makeTrustedTimeAuthority,
  raw,
  withDefaultExperienceLazySync,
  writeCycleTestSettings,
  cycleTestSettingsPath,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：周期笔记时间权威与经验边界。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle closes cyclic-note receive and natural routes when time authority is expired", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-cyclic-note-expired-authority-"));
  const settingsPath = cycleTestSettingsPath(outDir);
  const oldEnv = { ...process.env };
  fs.writeFileSync(settingsPath, JSON.stringify({
    autoHandleCyclicNote: true,
    autoCompleteCyclicNoteHighestRewardTask: true,
  }), "utf8");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_HANDLE_CYCLIC_NOTE: "1",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_SUBMIT_MAIN_TASKS: "0",
  });
  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?cyclic-note-expired-authority=${Date.now()}`);
    const [readyTask, fillerOne, fillerTwo] = getCyclicNoteTasksForTest(3);
    const nowMs = Date.now();
    const initialSync = {
      ...makeSync({}, 0),
      ...makeCyclicNoteSync({
        batchId: 88009,
        bms: nowMs - 60_000,
        ems: nowMs + 60_000,
        taskList: [readyTask.id, fillerOne.id, fillerTwo.id],
        progress: { [readyTask.id]: readyTask.value, [fillerOne.id]: 0, [fillerTwo.id]: 0 },
        recvMap: {},
        timeAuthority: makeTrustedTimeAuthority(nowMs - 300_000),
      }),
    };
    const { requestLog, ws } = makeCyclicNoteRequestFixture({ refreshSync: initialSync });

    const result = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", initialSync, 1);

    assert.equal(requestLog.some((entry) => entry.iface.startsWith("gs.actCyclicNote.")), false);
    assert.equal(requestLog.some((entry) => entry.iface === "gs.usrLand.harvest"), false);
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.cyclicNote.timeTrusted, false);
    assert.equal(statusJson.cyclicNote.executionSafe, false);
    assert.deepEqual(statusJson.cyclicNote.pendingReceiveActions, []);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle allows configured zero-exp cyclic note reward one point below the 0.5 percent boundary", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-cyclic-note-experience-guard-"));
  const oldEnv = { ...process.env };
  const settingsPath = writeCycleTestSettings(outDir, { autoHandleCyclicNote: true });
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_SUBMIT_MAIN_TASKS: "0",
  });

  try {
    const { runGardenCycle } = await import(
      `./inspect-garden-dryrun.mjs?cyclic-note-experience-guard-cycle-test=${Date.now()}`
    );
    const [readyTask, fillerOne, fillerTwo] = getCyclicNoteTasksForTest(3);
    const initialSync = {
      ...makeSync({}, 0),
      ...makeCyclicNoteSync({
        batchId: 88006,
          taskList: [readyTask.id, fillerOne.id, fillerTwo.id],
          progress: { [readyTask.id]: readyTask.value, [fillerOne.id]: 0, [fillerTwo.id]: 0 },
        recvMap: {},
      }),
    };
    initialSync.$usrTot.data.lvlExp = 9949999;
    initialSync.$usrTot.data.nextExp = 10000000;
    const { requestLog, ws } = makeCyclicNoteRequestFixture({
      refreshSync: initialSync,
      enterResponses: [initialSync],
      lazySyncResponses: [{}],
    });

    await runGardenCycle(
      withDefaultExperienceLazySync(ws, { allowUnknownExperience: true }),
      "test-token",
      initialSync,
      1,
    );

    assert.equal(requestLog.some((entry) => entry.iface === "gs.usr.lazySync"), true);
    assert.equal(requestLog.some((entry) => entry.iface === "gs.actCyclicNote.recvTaskRwd"), true);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle skips boundary-reaching harvest and continues a later non-experience action", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-experience-guard-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-06-16T12:00:00.000Z");
  Date.now = () => nowMs;
  const oldLog = console.log;
  const logs = [];
  console.log = (line = "") => {
    logs.push(String(line));
  };
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_SUBMIT_MAIN_TASKS: "0",
    AUTO_HANDLE_MATERIAL_SHOP: "0",
    AUTO_HANDLE_FML_LAND: "0",
    AUTO_HANDLE_WATERWHEEL: "0",
    AUTO_HANDLE_FREE_WATER: "1",
  });

  try {
    const { runGardenCycle } = await import(
      `./inspect-garden-dryrun.mjs?experience-guard-cycle-test=${Date.now()}`
    );
    const landMap = Object.fromEntries([
      [1001, {
        landId: 1001,
        flowerId: 23001,
        state: 3,
        harvestCnt: 1,
        nextTime: "2026-06-16T01:00:00.000Z",
      }],
      ...Array.from({ length: 16 }, (_, index) => [1002 + index, {}]),
    ]);
    const currentSync = {
      ...makeSync(landMap, 0),
      $usrTot: {
        data: {
          lvl: 40,
          lvlExp: 9949990,
          nextExp: 10000000,
          bag: {
            7: 0,
            23001: 99,
          },
        },
      },
      freeWater: {
        recvIdx: [],
        rTime: "2026-06-16T12:00:00.000Z",
      },
    };
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        assert.notEqual(iface, "gs.usrLand.harvest", "harvest should be blocked at the strict boundary");
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.freeWater.recv") {
          return raw({
            $usrTot: {
              itemAddChg: {
                itemMap: {
                  [ITEM_IDS.WATER_DROP]: 30,
                },
              },
            },
            freeWater: {
              recvIdx: [args.idx],
              rTime: "2026-06-16T12:00:00.000Z",
            },
          });
        }
        if (iface === "gs.usrLand.plant" || iface === "gs.usrLand.water") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(
      withDefaultExperienceLazySync(ws, { allowUnknownExperience: true }),
      "test-token",
      currentSync,
      1,
    );

    assert.equal(requestLog.some((entry) => entry.iface === "gs.usr.lazySync"), true);
    assert.equal(requestLog.some((entry) => entry.iface === "gs.usrLand.harvest"), false);
    assert.equal(
      requestLog.some((entry) => entry.iface === "gs.freeWater.recv"),
      true,
      "a later non-experience business action should still run",
    );
    const parsedLogs = logs.map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    }).filter(Boolean);
    const skip = parsedLogs.find((entry) => entry.step === "experienceGuardActionSkip");
    assert.equal(skip?.reason, "experience-protection-boundary");
    const statusJson = JSON.parse(
      fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"),
    );
    assert.equal(statusJson.summary?.automationStopped, null);
  } finally {
    console.log = oldLog;
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle skips an experience action with unknown account experience without stopping the cycle", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-experience-unknown-"));
  const oldEnv = { ...process.env };
  const oldLog = console.log;
  const logs = [];
  console.log = (line = "") => {
    logs.push(String(line));
  };
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_SUBMIT_MAIN_TASKS: "0",
    AUTO_HANDLE_MATERIAL_SHOP: "0",
    AUTO_HANDLE_FML_LAND: "0",
    AUTO_HANDLE_WATERWHEEL: "0",
    AUTO_HANDLE_FREE_WATER: "0",
  });

  try {
    const { runGardenCycle } = await import(
      `./inspect-garden-dryrun.mjs?experience-unknown-cycle-test=${Date.now()}`
    );
    const currentSync = makeSync({
      1001: {
        landId: 1001,
        flowerId: 23001,
        state: 3,
        harvestCnt: 1,
        nextTime: "2026-06-16T01:00:00.000Z",
      },
    }, 99);
    delete currentSync.$usrTot.data.lvl;
    delete currentSync.$usrTot.data.lvlExp;
    delete currentSync.$usrTot.data.nextExp;
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        assert.notEqual(iface, "gs.usrLand.harvest", "harvest must be skipped when experience is unknown");
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(
      withDefaultExperienceLazySync(ws, { allowUnknownExperience: true }),
      "test-token",
      currentSync,
      1,
    );

    assert.equal(requestLog.some((entry) => entry.iface === "gs.usr.lazySync"), true);
    assert.equal(requestLog.some((entry) => entry.iface === "gs.usrLand.harvest"), false);
    const parsedLogs = logs.map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    }).filter(Boolean);
    const skip = parsedLogs.find((entry) => entry.step === "experienceGuardActionSkip");
    assert.equal(skip?.reason, "account-experience-unknown");
  } finally {
    console.log = oldLog;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("experience action blocking is visible in cycle errors and module health", async (t) => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-experience-blocked-status-"));
  const oldEnv = { ...process.env };
  const oldLog = console.log;
  console.log = () => {};
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_ORDINARY_RESIDENT_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_SUBMIT_PALACE_ORDERS: "0",
    AUTO_SUBMIT_MAIN_TASKS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_HANDLE_FML_LAND: "0",
    AUTO_HANDLE_FREE_WATER: "0",
    AUTO_HANDLE_WATERWHEEL: "0",
    AUTO_HANDLE_MATERIAL_SHOP: "0",
    AUTO_SPEEDUP_FREE: "0",
    AUTO_WATER: "0",
  });

  try {
    const [garden, { createPersistentExperienceLevelGuard }, { createAutomationModuleHealthRegistry }] = await Promise.all([
      import(`./inspect-garden-dryrun.mjs?experience-blocked-status=${Date.now()}`),
      import("./experience-guard-state.mjs"),
      import("./automation-module-health.mjs"),
    ]);
    const currentSync = makeSync({
      1001: {
        landId: 1001,
        flowerId: 23001,
        state: 3,
        harvestCnt: 1,
        nextTime: "2026-06-16T01:00:00.000Z",
      },
    }, 99);
    const statePath = path.join(outDir, "experience-guard.json");
    const guard = createPersistentExperienceLevelGuard({ profileId: "main", statePath });
    guard.observeAuthoritative({ level: 40, currentExp: 100, requiredExp: 10_000, enabled: true });
    guard.beginProtectedAction({ requestId: "unknown-harvest", iface: "gs.usrLand.harvest", actionArgs: { landId: 1001 } });
    guard.markProtectedActionUncertain({ requestId: "unknown-harvest", category: "settlement-unknown", reason: "ws-timeout" });
    const requestLog = [];
    const ws = {
      async request(iface) {
        requestLog.push(iface);
        if (iface === "gs.usrLand.refresh") return { v: currentSync };
        if (iface === "gs.usr.heartTick" || iface === "gs.usr.lazySync") return { v: currentSync };
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await garden.runGardenCycle(ws, "token", currentSync, 1, {
      profileId: "main",
      experienceLevelGuard: guard,
      getExperienceGuardThresholdPercent: () => 1,
      moduleHealth: createAutomationModuleHealthRegistry(),
    });

    assert.equal(requestLog.includes("gs.usrLand.harvest"), false);
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.cycleErrorCount > 0, true);
    assert.equal(statusJson.summary.cycleErrors.some((entry) => (
      entry.category === "action-blocked"
      && entry.reason === "experience-guard-settlement-unresolved"
    )), true);
    assert.equal(statusJson.summary.moduleHealth.status, "degraded");
  } finally {
    console.log = oldLog;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
