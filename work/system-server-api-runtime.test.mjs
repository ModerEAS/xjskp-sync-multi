import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { readFileSync } from "node:fs";
import * as fsPromises from "node:fs/promises";
import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { EventEmitter } from "node:events";
import { tmpdir } from "node:os";
import path from "node:path";

import { createProfileStore } from "./system/profile-store.mjs";
import { createProfileOperationCoordinator } from "./system/profile-operation-coordinator.mjs";
import { writeActiveTask } from "./system/runtime-lock.mjs";
import { createSystemServer } from "./system/server.mjs";
import { getSettingAvailability } from "./system/setting-availability.mjs";
import {
  createPersistentExperienceLevelGuard,
} from "./experience-guard-state.mjs";

import { assertOneShotSettingsCanSaveBeforeExit, buildProfileSettingsTestHeaders, createGuardedServerFixture, createTestCoordinatedRunner, instrumentProfileOperationCoordinator, postJson, postJsonResponse, profileSettingsTransactionSequence, rawGet, withDeadline, writeRuntimeSettingsWithFixedTmp } from "./system-server-test-fixtures.mjs";

test("system start reloads settings updated after its old profile snapshot and before spawn", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-api-runtime-settings-reverse-"));
  let releaseOldSnapshot;
  const oldSnapshotGate = new Promise((resolve) => {
    releaseOldSnapshot = resolve;
  });
  let notifyOldSnapshot;
  const oldSnapshotCaptured = new Promise((resolve) => {
    notifyOldSnapshot = resolve;
  });
  const worker = new EventEmitter();
  worker.threadId = 92;
  worker.pid = 9002;
  worker.terminate = async () => {
    setImmediate(() => worker.emit("exit", 0));
    return 0;
  };
  let oldSnapshotPending = true;
  let workerData = null;
  let workerVisibleSettings = null;
  try {
    const baseProfileStore = createProfileStore({
      accountsDir: path.join(dir, "runtime", "accounts"),
      protect: (value) => `p:${value}`,
      unprotect: (value) => value.slice(2),
    });
    await baseProfileStore.importProfile({
      id: "main",
      credentials: {
        CTOKEN: "ct",
        PC_USER_ID: "main",
        PC_TOKEN: "pc",
        BABI_TOKEN: "babi",
        OPEN_ID: "open",
      },
    });
    await baseProfileStore.markValidated("main", undefined, { serverIdx: 726 });
    const profileStore = {
      ...baseProfileStore,
      async getProfile(profileId) {
        const profile = await baseProfileStore.getProfile(profileId);
        if (oldSnapshotPending) {
          oldSnapshotPending = false;
          assert.equal(profile.settings.pearlHireItemReserveCount, 5);
          notifyOldSnapshot();
          await oldSnapshotGate;
        }
        return profile;
      },
    };
    const server = createSystemServer({
      profileStore,
      rootDir: dir,
      localRequestToken: "test-local-token",
      startupConfirmMs: 0,
      runnerOptions: {
        processProvider: async () => [],
        workerFactory(data) {
          workerData = data;
          workerVisibleSettings = JSON.parse(readFileSync(data.env.PROFILE_SETTINGS_PATH, "utf8"));
          return worker;
        },
      },
    });
    await server.listen(0);
    try {
      const base = `http://127.0.0.1:${server.port}`;
      const start = postJsonResponse(`${base}/api/profiles/main/start`, {});
      await oldSnapshotCaptured;
      const save = await postJsonResponse(`${base}/api/profiles/main/settings`, { pearlHireItemReserveCount: 20 });
      assert.equal(save.status, 200);
      assert.equal(save.json.settings.pearlHireItemReserveCount, 20);
      releaseOldSnapshot();
      const started = await start;

      assert.equal(started.status, 200);
      const settingsPath = workerData.env.PROFILE_SETTINGS_PATH;
      assert.equal(JSON.parse(await fsPromises.readFile(settingsPath, "utf8")).pearlHireItemReserveCount, 20);
      assert.equal(workerVisibleSettings.pearlHireItemReserveCount, 20);
    } finally {
      releaseOldSnapshot();
      await server.close();
    }
  } finally {
    releaseOldSnapshot();
    await rm(dir, { recursive: true, force: true });
  }
});

test("system once releases the profile settings coordinator after spawning", { timeout: 1500 }, async (t) => {
  await assertOneShotSettingsCanSaveBeforeExit(t, "once");
});

test("system orders releases the profile settings coordinator after spawning", { timeout: 1500 }, async (t) => {
  await assertOneShotSettingsCanSaveBeforeExit(t, "orders");
});

test("system validate releases the profile settings coordinator after spawning", { timeout: 1500 }, async (t) => {
  await assertOneShotSettingsCanSaveBeforeExit(t, "validate");
});

test("system one-shot completion failures do not poison later profile settings operations", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-one-shot-completion-failure-"));
  let beginCalls = 0;
  let server = null;
  try {
    const profileStore = createProfileStore({
      accountsDir: path.join(dir, "runtime", "accounts"),
      protect: (value) => `p:${value}`,
      unprotect: (value) => value.slice(2),
    });
    await profileStore.importProfile({
      id: "main",
      credentials: {
        CTOKEN: "ct",
        PC_USER_ID: "main",
        PC_TOKEN: "pc",
        BABI_TOKEN: "babi",
        OPEN_ID: "open",
      },
    });
    await profileStore.markValidated("main", undefined, { serverIdx: 726 });
    const runner = {
      runtime: async () => ({ activeTasks: [], activeByProfile: {}, runningCount: 0, legacyProcesses: [] }),
      startLoop: async () => ({ profileId: "main" }),
      beginRunOnce: async () => {
        beginCalls++;
        return { waitForExit: async () => { throw new Error("one-shot completion failed"); } };
      },
      runOnce: async () => ({ exitCode: 0 }),
      stop: async () => ({ stopped: false }),
    };
    server = createSystemServer({ profileStore, runner, coordinatedRunner: createTestCoordinatedRunner(runner), rootDir: dir, localRequestToken: "test-local-token" });
    await server.listen(0);
    const base = `http://127.0.0.1:${server.port}`;

    const first = await postJsonResponse(`${base}/api/profiles/main/once`, {});
    assert.equal(first.status, 500);
    const settings = await postJsonResponse(`${base}/api/profiles/main/settings`, { pearlHireItemReserveCount: 20 });
    assert.equal(settings.status, 200);
    const second = await postJsonResponse(`${base}/api/profiles/main/orders`, {});
    assert.equal(second.status, 500);
    assert.equal(beginCalls, 2);
  } finally {
    await server?.close().catch(() => {});
    await rm(dir, { recursive: true, force: true });
  }
});

test("system API stop endpoint stops the runner before closing the local console", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-api-"));
  const calls = [];
  let server = null;
  try {
    const profileStore = createProfileStore({
      accountsDir: path.join(dir, "accounts"),
      protect: (value) => `p:${value}`,
      unprotect: (value) => value.slice(2),
    });
    const runner = {
      runtime: async () => ({ active: { profileId: "main", pid: 9001 }, legacyProcesses: [] }),
      startLoop: async () => ({ pid: 9001 }),
      stop: async (profileId = null) => {
        calls.push(["stop", profileId]);
        return { stopped: true };
      },
      runOnce: async () => ({ exitCode: 0 }),
    };

    server = createSystemServer({ profileStore, runner, coordinatedRunner: createTestCoordinatedRunner(runner), rootDir: dir, localRequestToken: "test-local-token" });
    await server.listen(0);
    const base = `http://127.0.0.1:${server.port}`;

    const stopped = await postJson(`${base}/api/system/stop`, {});

    assert.equal(stopped.stopped, true);
    assert.deepEqual(calls, [["stop", null]]);
  } finally {
    await server?.close().catch(() => {});
    await rm(dir, { recursive: true, force: true });
  }
});

test("system API supports selected-profile bulk start and stop with multi-account runtime shape", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-api-"));
  const calls = [];
  const active = new Map();
  let concurrentStarts = 0;
  let maxConcurrentStarts = 0;
  let nextPid = 9000;
  const expectedStartLoops = 4;
  let arrivedStartLoops = 0;
  let releaseStartLoops;
  const allStartLoopsArrived = new Promise((resolve) => {
    releaseStartLoops = resolve;
  });
  try {
    const profileStore = createProfileStore({
      accountsDir: path.join(dir, "accounts"),
      protect: (value) => `p:${value}`,
      unprotect: (value) => value.slice(2),
      now: () => new Date("2026-07-04T00:00:00.000Z"),
    });
    for (const id of ["main", "alt", "third", "fourth"]) {
      await profileStore.importProfile({
        id,
        label: id,
        credentialText: `CTOKEN=ct-${id}\nPC_USER_ID=${id}\nPC_TOKEN=pc-${id}\nBABI_TOKEN=babi-${id}\nOPEN_ID=open-${id}`,
      });
      await profileStore.markValidated(id, undefined, { serverIdx: 726 });
    }
    const runner = {
      runtime: async () => {
        const activeTasks = Array.from(active.values());
        return {
          active: activeTasks[0] || null,
          activeTasks,
          activeByProfile: Object.fromEntries(activeTasks.map((task) => [task.profileId, task])),
          lastTaskExits: {},
          runningCount: activeTasks.length,
          maxParallelTasks: null,
          legacyProcesses: [],
        };
      },
      startLoop: async (profile) => {
        calls.push(["startLoop", profile.id]);
        concurrentStarts += 1;
        maxConcurrentStarts = Math.max(maxConcurrentStarts, concurrentStarts);
        arrivedStartLoops += 1;
        if (arrivedStartLoops >= expectedStartLoops) releaseStartLoops();
        try {
          // 四个账号的启动包含独立的异步文件操作，固定 10ms 不能证明四路都已到达。
          // 等四路真正进入 startLoop 再一起放行；超时只防回归时无限挂起，不参与成功判定。
          await withDeadline(allStartLoopsArrived, 5_000, "批量启动并发屏障");
          const task = { pid: nextPid++, profileId: profile.id, mode: "loop" };
          active.set(profile.id, task);
          return task;
        } finally {
          concurrentStarts -= 1;
        }
      },
      stop: async (profileId = null) => {
        calls.push(["stop", profileId]);
        if (profileId == null) {
          const count = active.size;
          active.clear();
          return { stopped: count > 0, count };
        }
        const task = active.get(profileId);
        active.delete(profileId);
        return { stopped: Boolean(task), ...(task || { profileId }) };
      },
      runOnce: async () => ({ exitCode: 0 }),
    };

    const server = createSystemServer({ profileStore, runner, coordinatedRunner: createTestCoordinatedRunner(runner), rootDir: dir, localRequestToken: "test-local-token" });
    await server.listen(0);
    try {
      const base = `http://127.0.0.1:${server.port}`;

      const started = await postJson(`${base}/api/profiles/bulk/start`, {
        profileIds: ["main", "alt", "third", "fourth"],
      });
      assert.deepEqual(started.started.map((task) => task.profileId).sort(), ["alt", "fourth", "main", "third"]);
      assert.deepEqual(started.skipped, []);
      assert.equal(started.runningCount, 4);
      assert.equal(started.maxParallelTasks, null);
      assert.equal(maxConcurrentStarts, 4);

      const runtime = await (await fetch(`${base}/api/runtime`)).json();
      assert.equal(runtime.runningCount, 4);
      assert.equal(runtime.maxParallelTasks, null);
      assert.ok(["alt", "fourth", "main", "third"].includes(runtime.active?.profileId));
      assert.deepEqual(Object.keys(runtime.activeByProfile).sort(), ["alt", "fourth", "main", "third"]);
      assert.deepEqual(runtime.activeTasks.map((task) => task.profileId).sort(), ["alt", "fourth", "main", "third"]);

      const stopped = await postJson(`${base}/api/profiles/bulk/stop`, {
        profileIds: ["alt"],
      });
      assert.deepEqual(stopped.stopped.map((task) => task.profileId), ["alt"]);
      assert.equal(stopped.runningCount, 3);
      assert.equal(active.has("main"), true);
      assert.equal(active.has("alt"), false);

      const stoppedAll = await postJson(`${base}/api/profiles/bulk/stop`, {});
      assert.equal(stoppedAll.stopped.length, 3);
      assert.equal(stoppedAll.runningCount, 0);
      assert.deepEqual(
        calls.filter(([action]) => action === "startLoop").map(([, profileId]) => profileId).sort(),
        ["alt", "fourth", "main", "third"],
      );
      assert.deepEqual(calls.filter(([action, profileId]) => action === "stop" && profileId === "alt"), [["stop", "alt"]]);
      assert.ok(calls.some(([action, profileId]) => action === "stop" && profileId === null));
    } finally {
      await server.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("system server close stops the runner before clearing the local console lock", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-api-"));
  const calls = [];
  let server = null;
  try {
    const profileStore = createProfileStore({
      accountsDir: path.join(dir, "accounts"),
      protect: (value) => `p:${value}`,
      unprotect: (value) => value.slice(2),
    });
    const runner = {
      runtime: async () => ({ active: { profileId: "main", pid: 9001 }, legacyProcesses: [] }),
      startLoop: async () => ({ pid: 9001 }),
      stop: async (profileId = null) => {
        calls.push(["stop", profileId]);
        return { stopped: true };
      },
      runOnce: async () => ({ exitCode: 0 }),
    };

    server = createSystemServer({ profileStore, runner, coordinatedRunner: createTestCoordinatedRunner(runner), rootDir: dir, localRequestToken: "test-local-token" });
    await server.listen(0);

    await server.close();
    server = null;

    assert.deepEqual(calls, [["stop", null]]);
  } finally {
    await server?.close().catch(() => {});
    await rm(dir, { recursive: true, force: true });
  }
});

test("system API migrates legacy game-secrets and validates a profile with read-only orders", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-api-"));
  const calls = [];
  try {
    await mkdir(path.join(dir, "work"), { recursive: true });
    await writeFile(path.join(dir, "work", "game-secrets.json"), JSON.stringify({
      CTOKEN: "old:ctoken-secret",
      PC_USER_ID: "2088123456789012",
      PC_TOKEN: "old:pc-token-secret",
      BABI_TOKEN: "old:babi-token-secret",
      OPEN_ID: "old:open-id-secret",
    }), "utf8");

    const profileStore = createProfileStore({
      accountsDir: path.join(dir, "runtime", "accounts"),
      protect: (value) => `new:${value}`,
      unprotect: (value) => value.slice("new:".length),
      now: () => new Date("2026-06-30T05:00:00.000Z"),
    });
    const runner = {
      runtime: async () => ({ active: null, legacyProcesses: [] }),
      startLoop: async () => ({ pid: 9001 }),
      stop: async () => ({ stopped: true }),
      runOnce: async (profile, mode) => {
        calls.push(["runOnce", profile.id, mode, profile.env.PC_USER_ID]);
        const statusDir = path.join(dir, "runtime", "status", profile.id);
        await mkdir(statusDir, { recursive: true });
        await writeFile(path.join(statusDir, "garden-status.json"), JSON.stringify({
          summary: {
            accountLevel: {
              level: 35,
              currentExp: 99,
              requiredExp: 100,
              serverIdx: 726,
              serverText: "区服 726",
            },
          },
          automationQueue: { rows: [] },
        }), "utf8");
        return { exitCode: 0, logPath: path.join(dir, "orders.log") };
      },
    };

    const server = createSystemServer({
      profileStore,
      runner,
      coordinatedRunner: createTestCoordinatedRunner(runner),
      rootDir: dir,
      localRequestToken: "test-local-token",
      legacyUnprotect: (value) => value.slice("old:".length),
    });
    await server.listen(0);
    try {
      const base = `http://127.0.0.1:${server.port}`;

      const legacyStatusRsp = await fetch(`${base}/api/migration/legacy-credentials`);
      const legacyStatusText = await legacyStatusRsp.text();
      const legacyStatus = JSON.parse(legacyStatusText);
      assert.equal(legacyStatus.exists, true);
      assert.equal(legacyStatus.complete, true);
      // 隐私加固：16 位账号档案 id 只下发不透明句柄，不再在响应中返回原值。
      assert.match(legacyStatus.profileId, /^p-[a-f0-9]+$/);
      assert.equal(legacyStatusText.includes("2088123456789012"), false);
      const legacyHandle = legacyStatus.profileId;
      assert.equal(JSON.stringify(legacyStatus).includes("ctoken-secret"), false);

      const profilesBeforeMigration = await (await fetch(`${base}/api/profiles`)).json();
      assert.equal(profilesBeforeMigration.profiles.length, 0);
      assert.equal(profilesBeforeMigration.legacyMigration.attempted, false);
      assert.equal(profilesBeforeMigration.legacyMigration.migrated, false);
      assert.equal(profilesBeforeMigration.legacyMigration.status.complete, true);

      const migrated = await postJson(`${base}/api/migration/legacy-credentials`, {});
      assert.equal(migrated.profile.hasCredentials, true);
      assert.equal(migrated.profile.id, legacyHandle);

      const validated = await postJson(`${base}/api/profiles/${encodeURIComponent(legacyHandle)}/validate`, {});
      assert.equal(validated.profile.id, legacyHandle);
      assert.equal(validated.result.exitCode, 0);
      assert.equal(validated.profile.lastValidatedAt, "2026-06-30T05:00:00.000Z");
      assert.equal(validated.profile.serverIdx, 726);
      assert.equal(validated.profile.serverText, "区服 726");
      assert.deepEqual(calls, [["runOnce", "2088123456789012", "orders", "2088123456789012"]]);
    } finally {
      await server.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("system API rejects single-profile run actions after a session-expired exit but still allows validation", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-api-session-expired-"));
  const calls = [];
  try {
    const profileStore = createProfileStore({
      accountsDir: path.join(dir, "accounts"),
      protect: (value) => `p:${value}`,
      unprotect: (value) => value.slice(2),
      now: () => new Date("2026-07-07T04:00:00.000Z"),
    });
    await profileStore.importProfile({
      label: "主号",
      credentialText: "CTOKEN=ct\nPC_USER_ID=2088\nPC_TOKEN=pc\nBABI_TOKEN=babi\nOPEN_ID=open",
    });
    await profileStore.markValidated("2088", undefined, { serverIdx: 726 });

    const runner = {
      runtime: async () => ({
        active: null,
        activeTasks: [],
        activeByProfile: {},
        lastTaskExits: {
          2088: {
            profileId: "2088",
            reason: "session-expired",
            exitCode: 42,
            message: "检测到账号在其他设备登录或会话已失效，自动化循环已自动停止。",
          },
        },
        legacyProcesses: [],
      }),
      startLoop: async (profile) => {
        calls.push(["startLoop", profile.id]);
        return { pid: 9001, profileId: profile.id, mode: "loop" };
      },
      stop: async () => ({ stopped: false }),
      runOnce: async (profile, mode) => {
        calls.push(["runOnce", profile.id, mode]);
        const statusDir = path.join(dir, "runtime", "status", profile.id);
        await mkdir(statusDir, { recursive: true });
        await writeFile(path.join(statusDir, "garden-status.json"), JSON.stringify({
          summary: {
            accountLevel: {
              level: 41,
              currentExp: 100,
              requiredExp: 1000,
              serverIdx: 726,
              serverText: "区服 726",
            },
          },
          automationQueue: { rows: [] },
        }), "utf8");
        return { exitCode: 0, logPath: path.join(dir, "orders.log") };
      },
    };

    const server = createSystemServer({ profileStore, runner, coordinatedRunner: createTestCoordinatedRunner(runner), rootDir: dir, localRequestToken: "test-local-token" });
    await server.listen(0);
    try {
      const base = `http://127.0.0.1:${server.port}`;

      const start = await postJsonResponse(`${base}/api/profiles/2088/start`, {});
      assert.equal(start.status, 422);
      assert.equal(start.json.reason, "session-expired");
      assert.match(start.json.message, /请先验证账号/);

      const orders = await postJsonResponse(`${base}/api/profiles/2088/orders`, {});
      assert.equal(orders.status, 422);
      assert.equal(orders.json.reason, "session-expired");

      const once = await postJsonResponse(`${base}/api/profiles/2088/once`, {});
      assert.equal(once.status, 422);
      assert.equal(once.json.reason, "session-expired");

      const validated = await postJsonResponse(`${base}/api/profiles/2088/validate`, {});
      assert.equal(validated.status, 200);
      assert.deepEqual(calls, [["runOnce", "2088", "orders"]]);
    } finally {
      await server.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("system API validate reports session-expired instead of missing server", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-api-validate-session-expired-"));
  try {
    const profileStore = createProfileStore({
      accountsDir: path.join(dir, "accounts"),
      protect: (value) => `p:${value}`,
      unprotect: (value) => value.slice(2),
      now: () => new Date("2026-07-07T08:00:00.000Z"),
    });
    await profileStore.importProfile({
      id: "2088",
      label: "言若",
      credentialText: "CTOKEN=ct\nPC_USER_ID=2088\nPC_TOKEN=pc\nBABI_TOKEN=babi\nOPEN_ID=open",
    });

    const runner = {
      runtime: async () => ({
        active: null,
        activeTasks: [],
        activeByProfile: {},
        lastExit: {
          profileId: "2088",
          reason: "session-expired",
          exitCode: 42,
          category: "login-state",
          message: "检测到账号在其他设备登录或会话已失效，自动化循环已自动停止。",
        },
        lastTaskExits: {
          2088: {
            profileId: "2088",
            reason: "session-expired",
            exitCode: 42,
            category: "login-state",
            message: "检测到账号在其他设备登录或会话已失效，自动化循环已自动停止。",
          },
        },
        legacyProcesses: [],
      }),
      startLoop: async () => ({ pid: 9001 }),
      stop: async () => ({ stopped: false }),
      runOnce: async () => ({ exitCode: 42, logPath: path.join(dir, "orders.log") }),
    };

    const server = createSystemServer({ profileStore, runner, coordinatedRunner: createTestCoordinatedRunner(runner), rootDir: dir, localRequestToken: "test-local-token" });
    await server.listen(0);
    try {
      const base = `http://127.0.0.1:${server.port}`;
      const validated = await postJsonResponse(`${base}/api/profiles/2088/validate`, {});

      assert.equal(validated.status, 422);
      assert.equal(validated.json.valid, false);
      assert.equal(validated.json.error, "SESSION_EXPIRED");
      assert.equal(validated.json.reason, "session-expired");
      assert.equal(validated.json.exitCode, 42);
      assert.equal(validated.json.message, "验证失败：会话已过期，请重新导入最新凭据。");
      assert.notEqual(validated.json.error, "MISSING_ACCOUNT_SERVER");
    } finally {
      await server.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("system API validate reports missing server only after a successful orders check", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-api-validate-missing-server-"));
  try {
    const profileStore = createProfileStore({
      accountsDir: path.join(dir, "accounts"),
      protect: (value) => `p:${value}`,
      unprotect: (value) => value.slice(2),
      now: () => new Date("2026-07-07T08:00:00.000Z"),
    });
    await profileStore.importProfile({
      id: "2088",
      label: "言若",
      credentialText: "CTOKEN=ct\nPC_USER_ID=2088\nPC_TOKEN=pc\nBABI_TOKEN=babi\nOPEN_ID=open",
    });

    const runner = {
      runtime: async () => ({
        active: null,
        activeTasks: [],
        activeByProfile: {},
        lastTaskExits: {},
        legacyProcesses: [],
      }),
      startLoop: async () => ({ pid: 9001 }),
      stop: async () => ({ stopped: false }),
      runOnce: async (profile) => {
        const statusDir = path.join(dir, "runtime", "status", profile.id);
        await mkdir(statusDir, { recursive: true });
        await writeFile(path.join(statusDir, "garden-status.json"), JSON.stringify({
          summary: {
            accountLevel: {
              level: 41,
              currentExp: 100,
              requiredExp: 1000,
            },
          },
        }), "utf8");
        return { exitCode: 0, logPath: path.join(dir, "orders.log") };
      },
    };

    const server = createSystemServer({ profileStore, runner, coordinatedRunner: createTestCoordinatedRunner(runner), rootDir: dir, localRequestToken: "test-local-token" });
    await server.listen(0);
    try {
      const base = `http://127.0.0.1:${server.port}`;
      const validated = await postJsonResponse(`${base}/api/profiles/2088/validate`, {});

      assert.equal(validated.status, 422);
      assert.equal(validated.json.valid, false);
      assert.equal(validated.json.error, "MISSING_ACCOUNT_SERVER");
      assert.equal(validated.json.message, "验证失败：未能确认账号区服，请重新导入最新凭据。");
    } finally {
      await server.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
