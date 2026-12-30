import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs/promises";
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  buildAutomationEnv,
  createAutomationRunner,
  detectLegacyAutomationProcesses,
  getActionForMode,
  getMaxParallelTasks,
} from "./system/process-manager.mjs";
import {
  readActiveTask,
  readActiveTasks,
  readLastTaskExit,
  readLastTaskExits,
  writeActiveTask,
} from "./system/runtime-lock.mjs";
import {
  readAutomationStopRequest,
  writeAutomationStopRequest,
} from "./automation-stop.mjs";
import { createTeamOrderRunId } from "./team-order-archive.mjs";
import {
  createTeamOrderSessionRuntime,
  finalizeUserStopped,
} from "./inspect-garden-dryrun.mjs";
import { readStopReport } from "./system/process-manager-helpers.mjs";
import { parseAutomationProgressLine } from "./system/automation-progress.mjs";
import {
  createDesiredRunStore,
  shouldAutoRecover,
} from "./system/automation-recovery.mjs";

import { createCleanupFailureProcessRunner, createCleanupFailureWorkerRunner, createConcurrentWorkerRunner, createControlledWorkerRunner, createRecoveryRunnerFixture, makeProfile, waitForLastTaskExit, waitForLogText } from "./system-process-manager-test-fixtures.mjs";

async function removeTempDir(dir) {
  // 子进程/线程退出后日志写入可能仍在收尾；临时目录清理偶发 ENOTEMPTY，做有界重试。
  let lastError = null;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      await rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
      return;
    } catch (error) {
      if (error?.code === "ENOENT") return;
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  throw lastError;
}

test("detectLegacyAutomationProcesses ignores self and known managed child but reports old loops", () => {
  const rootDir = "E:\\00__company_code\\Codex\\xjskp";
  const nodeScriptPath = path.join(rootDir, "work", "inspect-garden-dryrun.mjs");
  const runScriptPath = path.join(rootDir, "work", "run-auto-plant.ps1");
  const processes = [
    { ProcessId: 100, Name: "powershell.exe", CommandLine: `powershell -File "${runScriptPath}" -Loop` },
    { ProcessId: 101, Name: "node.exe", CommandLine: `"C:\\node\\node.exe" "${nodeScriptPath}"` },
    { ProcessId: 102, Name: "node.exe", CommandLine: `"C:\\node\\node.exe" "${nodeScriptPath}"` },
    { ProcessId: 103, Name: "powershell.exe", CommandLine: "powershell -File unrelated.ps1" },
  ];

  const legacy = detectLegacyAutomationProcesses({
    processes,
    selfPid: 100,
    managedPids: new Set([102]),
    nodeScriptPath,
    runScriptPath,
  });

  assert.deepEqual(legacy.map((item) => item.pid), [101]);
  assert.equal(legacy[0].name, "node.exe");
});

test("buildAutomationEnv routes one profile into isolated runtime paths", () => {
  const env = buildAutomationEnv({
    profileEnv: {
      CTOKEN: "ct",
      PC_USER_ID: "2088",
      PC_TOKEN: "pc",
      BABI_TOKEN: "babi",
      OPEN_ID: "open",
      STATIC_CONFIG_PATH: "E:\\unsafe-profile-override.text",
    },
    mode: "orders",
    statusDir: "runtime/status/main",
    logPath: "runtime/logs/main/auto.log",
    profileId: "main",
    settingsPath: "runtime/settings/main.json",
    runtimeDir: "runtime",
    baseEnv: { PATH: "C:\\node", STATIC_CONFIG_PATH: "E:\\unsafe-parent-override.text" },
  });

  assert.equal(env.ACTION, "orders-status");
  assert.equal(env.SUMMARY_ONLY, "1");
  assert.equal(env.STATUS_DOC_DIR, "runtime/status/main");
  assert.equal(env.STATUS_JSON_PATH, path.join("runtime/status/main", "garden-status.json"));
  assert.equal(env.ORDER_STATUS_JSON_PATH, path.join("runtime/status/main", "order-status.json"));
  assert.equal(env.TEAM_ORDER_STOP_PATH, path.join("runtime/status/main", "team-order-stop.json"));
  assert.equal(env.AUTO_PLANT_LOG_PATH, undefined);
  assert.equal(env.STATIC_CONFIG_PATH, undefined);
  assert.equal(env.XJSKP_MANAGED_LOGGING, "1");
  assert.equal(env.PROFILE_ID, "main");
  assert.equal(env.PROFILE_SETTINGS_PATH, "runtime/settings/main.json");
  assert.equal(env.FLOWER_RACK_SETTINGS_PATH, "runtime/settings/main.json");
  assert.equal(
    env.EXPERIENCE_GUARD_STATE_PATH,
    path.join("runtime", "system", "experience-guards", "main.json"),
  );
  assert.equal(
    env.EXPERIENCE_GUARD_REARM_PATH,
    path.join("runtime", "system", "experience-guards", "main.rearm.json"),
  );
  assert.equal(env.PC_USER_ID, "2088");
  assert.equal(env.PATH, "C:\\node");
});

test("parallel admission is unlimited unless explicitly configured", () => {
  assert.equal(getMaxParallelTasks({}), null);
  assert.equal(getMaxParallelTasks({ XJSKP_MAX_PARALLEL_TASKS: "4" }), 4);
  assert.equal(getMaxParallelTasks({ XJSKP_MAX_PARALLEL_TASKS: "invalid" }), null);
});

test("system data-sync admission blocks every managed start before creating a worker", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-system-gate-"));
  try {
    let workerCreations = 0;
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir: path.join(dir, "runtime"),
      processProvider: async () => [],
      workerFactory: () => {
        workerCreations += 1;
        throw new Error("worker must not be created");
      },
      systemOperationCoordinator: {
        async reserveRuntimeTransition() {
          const error = new Error("syncing");
          error.statusCode = 409;
          error.code = "GAME_DATA_SYNC_IN_PROGRESS";
          throw error;
        },
      },
    });

    await assert.rejects(
      runner.startLoop(makeProfile("main")),
      (error) => error.code === "GAME_DATA_SYNC_IN_PROGRESS",
    );
    await assert.rejects(
      runner.beginRunOnce(makeProfile("main"), "orders"),
      (error) => error.code === "GAME_DATA_SYNC_IN_PROGRESS",
    );
    assert.equal(workerCreations, 0);
  } finally {
    await removeTempDir(dir);
  }
});

test("createAutomationRunner clears a stale profile stop request before worker start", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-stale-stop-"));
  try {
    const runtimeDir = path.join(dir, "runtime");
    const stopPath = path.join(runtimeDir, "status", "main", "team-order-stop.json");
    await writeAutomationStopRequest(stopPath, "user-stop");
    const worker = new EventEmitter();
    worker.threadId = 23;
    worker.pid = process.pid;
    worker.terminate = async () => {
      setImmediate(() => worker.emit("exit", 1));
      return 1;
    };
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      workerFactory: () => worker,
      processProvider: async () => [],
    });

    await runner.startLoop(makeProfile("main"));

    assert.equal(await readAutomationStopRequest(stopPath), null);
    worker.emit("exit", 0);
    await waitForLastTaskExit(runtimeDir);
    await runner.runtime();
  } finally {
    await removeTempDir(dir);
  }
});

test("createAutomationRunner marks and messages a worker before graceful stop without terminate", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-graceful-stop-"));
  try {
    const runtimeDir = path.join(dir, "runtime");
    const worker = new EventEmitter();
    worker.threadId = 24;
    worker.pid = process.pid;
    worker.terminateCalls = 0;
    worker.messages = [];
    worker.postMessage = (message) => {
      worker.messages.push(message);
      setImmediate(() => worker.emit("exit", 0));
    };
    worker.terminate = async () => {
      worker.terminateCalls++;
      worker.emit("exit", 1);
      return 1;
    };
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      workerFactory: () => worker,
      processProvider: async () => [],
      gracefulStopMs: 20,
      now: () => new Date("2026-07-26T00:00:00.000Z"),
    });

    await runner.startLoop(makeProfile("main"));
    const stopped = await runner.stop("main");
    const marker = await readAutomationStopRequest(
      path.join(runtimeDir, "status", "main", "team-order-stop.json"),
    );

    assert.deepEqual(worker.messages, [{ type: "stop", reason: "user-stop", mode: "hard" }]);
    assert.equal(worker.terminateCalls, 0);
    assert.equal(marker.reason, "user-stop");
    assert.equal(stopped.reason, "user-stopped");
    assert.equal(await readActiveTask(runtimeDir, "main"), null);
  } finally {
    await removeTempDir(dir);
  }
});

test("createAutomationRunner force-terminates an unresponsive active worker only once after grace", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-active-stop-timeout-"));
  try {
    const runtimeDir = path.join(dir, "runtime");
    const worker = new EventEmitter();
    worker.threadId = 25;
    worker.pid = process.pid;
    worker.messages = [];
    worker.terminateCalls = 0;
    worker.postMessage = (message) => worker.messages.push(message);
    worker.terminate = async () => {
      worker.terminateCalls++;
      setImmediate(() => worker.emit("exit", 1));
      return 1;
    };
    let killCalls = 0;
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      gracefulStopMs: 5,
      workerFactory: () => worker,
      processProvider: async () => [],
      killProcessFn: async () => {
        killCalls++;
      },
    });

    await runner.startLoop(makeProfile("main"));
    await runner.stop("main");

    assert.deepEqual(worker.messages, [{ type: "stop", reason: "user-stop", mode: "hard" }]);
    assert.equal(worker.terminateCalls, 1);
    assert.equal(killCalls, 0);
    assert.equal(await readActiveTask(runtimeDir, "main"), null);
  } finally {
    await removeTempDir(dir);
  }
});

test("persisted stop writes the account marker, waits grace, and kills only once", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-persisted-stop-"));
  try {
    const runtimeDir = path.join(dir, "runtime");
    const statusDir = path.join(runtimeDir, "status", "main");
    await mkdir(statusDir, { recursive: true });
    await writeActiveTask(runtimeDir, {
      profileId: "main",
      mode: "loop",
      runtimeMode: "process",
      pid: 8825,
      rootDir: dir,
      statusDir,
      logDir: path.join(runtimeDir, "logs", "main"),
      logPath: path.join(runtimeDir, "logs", "main", "auto.log"),
      startedAt: "2026-07-26T00:00:00.000Z",
    });
    const processes = [{
      ProcessId: 8825,
      Name: "node.exe",
      CommandLine: `"C:\\node\\node.exe" "${path.join(dir, "work", "inspect-garden-dryrun.mjs")}"`,
    }];
    let killCalls = 0;
    let markerAtKill = null;
    const startedAt = Date.now();
    let killedAt = null;
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      gracefulStopMs: 20,
      processProvider: async () => processes,
      killProcessFn: async () => {
        killCalls++;
        killedAt = Date.now();
        markerAtKill = await readAutomationStopRequest(
          path.join(statusDir, "team-order-stop.json"),
        );
      },
    });

    const stopped = await runner.stop("main");

    assert.equal(markerAtKill?.reason, "user-stop");
    assert.ok(killedAt - startedAt >= 15);
    assert.equal(killCalls, 1);
    assert.equal(stopped.reason, "user-stopped");
    assert.equal(stopped.category, "operator");
    // 持久化任务没有可发信号的控制通道：软停 → 直接强杀（没有 hard 阶段）。
    assert.deepEqual(
      stopped.stopPhases.map((phase) => phase.phase),
      ["graceful", "killed"],
    );
    assert.equal(await readActiveTask(runtimeDir, "main"), null);
    assert.equal((await readLastTaskExit(runtimeDir, "main")).reason, "user-stopped");

    const report = await readStopReport(runtimeDir);
    assert.equal(report.trigger, "user");
    assert.equal(report.forced, true);
    assert.deepEqual(
      report.profiles[0].stopPhases.map((phase) => phase.phase),
      ["graceful", "killed"],
    );
  } finally {
    await removeTempDir(dir);
  }
});

test("active worker stop flushes real user-stopped artifacts before releasing its lock", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-real-stop-artifacts-"));
  const previousEnv = Object.fromEntries(
    ["STATUS_DOC_DIR", "STATUS_JSON_PATH", "STATUS_HTML_PATH", "STATUS_MD_PATH", "PROFILE_ID"]
      .map((key) => [key, process.env[key]]),
  );
  try {
    const runtimeDir = path.join(dir, "runtime");
    const statusDir = path.join(runtimeDir, "status", "main");
    process.env.STATUS_DOC_DIR = statusDir;
    process.env.STATUS_JSON_PATH = path.join(statusDir, "garden-status.json");
    process.env.STATUS_HTML_PATH = path.join(statusDir, "garden-status.html");
    process.env.STATUS_MD_PATH = path.join(statusDir, "garden-status.md");
    process.env.PROFILE_ID = "main";
    const worker = new EventEmitter();
    worker.threadId = 26;
    worker.pid = process.pid;
    worker.terminateCalls = 0;
    let finalizePromise = null;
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
      $usrTot: { data: { id: "uid-main", bag: { 23_001: 15 } } },
    };
    const teamOrderRuntime = createTeamOrderSessionRuntime(syncValue, {
      profileId: "main",
      statusDir,
      teamOrderConfig: {
        durationSeconds: 50,
        maxOrderNum: 160,
        refreshPerSecond: 4,
        orders: new Map([[1, { orderNum: 1, flowerNum: 15 }]]),
      },
    });
    worker.postMessage = (message) => {
      finalizePromise = finalizeUserStopped(
        syncValue,
        teamOrderRuntime,
        { cycle: 9, statusDir, profileId: "main" },
      ).then(() => {
        worker.emit("exit", 0);
      });
    };
    worker.terminate = async () => {
      worker.terminateCalls++;
      worker.emit("exit", 1);
      return 1;
    };
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      workerFactory: () => worker,
      processProvider: async () => [],
    });

    await runner.startLoop(makeProfile("main"));
    await runner.stop("main");
    await finalizePromise;

    const statusJson = JSON.parse(await readFile(process.env.STATUS_JSON_PATH, "utf8"));
    const statusHtml = await readFile(process.env.STATUS_HTML_PATH, "utf8");
    assert.equal(statusJson.summary.automationStopped.reason, "user-stopped");
    assert.match(statusHtml, /用户停止/);
    const expectedRunId = createTeamOrderRunId({
      profileId: "main",
      uid: "uid-main",
      startTime,
      activeTime,
    });
    const archiveDir = path.join(statusDir, "team-orders");
    const archiveNames = await readdir(archiveDir);
    assert.deepEqual(
      archiveNames.filter((name) => name.endsWith(".json")),
      [`${expectedRunId}.json`],
    );
    const ledger = JSON.parse(
      await readFile(path.join(archiveDir, `${expectedRunId}.json`), "utf8"),
    );
    assert.equal(ledger.runId, expectedRunId);
    assert.equal(ledger.finalStatus, "user-stopped");
    assert.equal(ledger.stopReason, "用户停止");
    assert.equal(worker.terminateCalls, 0);
    assert.equal(await readActiveTask(runtimeDir, "main"), null);
  } finally {
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value == null) delete process.env[key];
      else process.env[key] = value;
    }
    await removeTempDir(dir);
  }
});

test("createAutomationRunner defaults to worker runtime and sends logs through the parent writer", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-worker-runner-"));
  try {
    const runtimeDir = path.join(dir, "runtime");
    const worker = new EventEmitter();
    worker.threadId = 12;
    worker.pid = 6120;
    worker.terminate = async () => {
      setImmediate(() => worker.emit("exit", 1));
      return 1;
    };
    let workerData = null;
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      workerFactory: (data) => {
        workerData = data;
        return worker;
      },
      processProvider: async () => [
        {
          ProcessId: 6120,
          Name: "node.exe",
          CommandLine: `"C:\\node\\node.exe" "${path.join(dir, "work", "system", "server.mjs")}"`,
        },
      ],
      now: () => new Date("2026-07-07T00:00:00.000Z"),
    });

    const started = await runner.startLoop(makeProfile("main"));

    assert.equal(started.runtimeMode, "worker");
    assert.equal(workerData.env.XJSKP_MANAGED_LOGGING, "1");
    assert.equal(workerData.env.AUTO_PLANT_LOG_PATH, undefined);
    assert.equal(workerData.env.PROFILE_ID, "main");

    worker.emit("message", { type: "log", text: "worker diagnostic\n" });
    worker.emit("exit", 0);

    const exit = await waitForLastTaskExit(runtimeDir);
    const logText = await waitForLogText(started.logPath, "worker diagnostic");

    assert.equal(exit.reason, "completed");
    assert.match(logText, /worker diagnostic/);
  } finally {
    await removeTempDir(dir);
  }
});

test("automation worker closes its parent port after flushing status so one-shot runs can exit", async () => {
  const source = await readFile("work/system/automation-worker.mjs", "utf8");
  const finallyBlock = source.match(/finally\s*\{([\s\S]*?)\n\}/)?.[1] || "";
  const flushIndex = finallyBlock.indexOf("await statusWriter.flush()");
  const closeIndex = finallyBlock.indexOf("parentPort?.close()");

  assert.ok(flushIndex >= 0, "worker must flush pending status artifacts");
  assert.ok(closeIndex > flushIndex, "worker must close the parent port after the final flush");
});

test("createAutomationRunner can explicitly use process fallback mode", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-process-runner-"));
  try {
    const runtimeDir = path.join(dir, "runtime");
    const child = new EventEmitter();
    child.pid = 7777;
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    let spawnedOptions = null;
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      runtimeMode: "process",
      nodeExe: "C:\\node\\node.exe",
      nodeScriptPath: path.join(dir, "work", "inspect-garden-dryrun.mjs"),
      processProvider: async () => [
        {
          ProcessId: 7777,
          Name: "node.exe",
          CommandLine: `"C:\\node\\node.exe" "${path.join(dir, "work", "inspect-garden-dryrun.mjs")}"`,
        },
      ],
      spawnFn: (_nodeExe, _args, options) => {
        spawnedOptions = options;
        return child;
      },
      now: () => new Date("2026-07-07T01:00:00.000Z"),
    });

    const started = await runner.startLoop(makeProfile("main"));

    assert.equal(started.runtimeMode, "process");
    assert.equal(spawnedOptions.env.XJSKP_MANAGED_LOGGING, "1");
    assert.equal(spawnedOptions.env.AUTO_PLANT_LOG_PATH, undefined);
    child.emit("exit", 0, null);
    const exit = await waitForLastTaskExit(runtimeDir);
    assert.equal(exit.reason, "completed");
  } finally {
    await removeTempDir(dir);
  }
});

test("getActionForMode maps system commands to existing automation actions", () => {
  assert.equal(getActionForMode("loop"), "auto-loop");
  assert.equal(getActionForMode("once"), "auto-loop");
  assert.equal(getActionForMode("orders"), "orders-status");
  assert.throws(() => getActionForMode("parallel"), /Unsupported automation mode/);
});

test("buildAutomationEnv runs one-shot mode as one safe automation cycle", () => {
  const env = buildAutomationEnv({
    profileEnv: {},
    mode: "once",
    statusDir: "runtime/status/main",
    logPath: "runtime/logs/main/auto.log",
    baseEnv: {},
  });

  assert.equal(env.ACTION, "auto-loop");
  assert.equal(env.MAX_CYCLES, "1");
});

test("createAutomationRunner writes active-task lock and excludes managed child from legacy detection", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-"));
  try {
    const runtimeDir = path.join(dir, "runtime");
    const child = new EventEmitter();
    child.pid = 7777;
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = () => setImmediate(() => child.emit("exit", 0, null));
    let spawned = false;
    let spawnedOptions = null;
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      nodeExe: "C:\\node\\node.exe",
      nodeScriptPath: path.join(dir, "work", "inspect-garden-dryrun.mjs"),
      runScriptPath: path.join(dir, "work", "run-auto-plant.ps1"),
      processProvider: async () => spawned ? [
        {
          ProcessId: 7777,
          Name: "node.exe",
          CommandLine: `"C:\\node\\node.exe" "${path.join(dir, "work", "inspect-garden-dryrun.mjs")}"`,
        },
      ] : [],
      spawnFn: (_nodeExe, _args, options) => {
        spawned = true;
        spawnedOptions = options;
        return child;
      },
      killProcessFn: async () => setImmediate(() => child.emit("exit", 0, null)),
      now: () => new Date("2026-06-29T12:00:00.000Z"),
    });

    const started = await runner.startLoop({
      id: "main",
      env: {
        CTOKEN: "ct",
        PC_USER_ID: "2088",
        PC_TOKEN: "pc",
        BABI_TOKEN: "babi",
        OPEN_ID: "open",
      },
      settings: {
        autoSubmitOrdinaryResidentOrdersForLevelUp: true,
        flowerRackTargetArtId: 302003,
      },
    });

    assert.equal(started.pid, 7777);
    assert.equal((await readActiveTask(runtimeDir)).profileId, "main");
    const settingsPath = path.join(runtimeDir, "settings", "main.json");
    assert.equal(spawnedOptions.env.PROFILE_SETTINGS_PATH, settingsPath);
    assert.equal(spawnedOptions.env.FLOWER_RACK_SETTINGS_PATH, settingsPath);
    assert.equal(spawnedOptions.env.PROFILE_ID, "main");
    assert.deepEqual(JSON.parse(await readFile(settingsPath, "utf8")), {
      autoReceiveWaterwheelBuckets: true,
      skipWaterwheelVideoBuckets: false,
      autoSubmitOrdinaryResidentOrdersForLevelUp: true,
      autoSubmitOrdinaryResidentOrders: true,
      autoSubmitCyclicStoryOrders: false,
      autoHandleCyclicNote: false,
      autoCompleteCyclicNoteHighestRewardTask: false,
      customerOrderFlowerCurrencyRewardReleaseMask: 7,
      cyclicStoryOnlyHighestExperienceOrder: false,
      experienceGuardThresholdPercent: 0.5,
      // 等级布防模式（protect/follow）：canonical 键，全量快照必须齐全。
      experienceGuardMode: "protect",
      flowerRackTargetArtId: 302003,
      flowerRackAutoSelectTargetArt: false,
      businessRejectionBreakerEnabled: false,
      materialShopMidnightRefreshEnabled: false,
      materialShopRefreshWindowStart: "23:50",
      materialShopRefreshMaxCostYuanbao: 4,
      pearlHireItemReserveCount: 5,
      teamOrderTriggerProtectionEnabled: true,
      teamOrderPaidRenewProtectionEnabled: true,
      teamOrderGuardMultiplier: 2,
      residentOrderDailyTarget: 200,
      claimShopGiftbagYuanbaoVideo: true,
      claimShopGiftbagWaterVideo: true,
      claimWaterwheelVideoReward: true,
      claimPearlVideoReward: true,
      claimDoubleGoldVideo: true,
      claimWaterSupplementVideo: true,
      claimGuildVideoReward: true,
      claimLevelSysReward: false,
      claimRoadGrowReward: false,
      claimMailRewards: true,
      claimYzCallDailyRewards: true,
      mailClaimRespectExperienceGuard: true,
      claimLevelUpShareReward: true,
      // 花艺首单分享奖励（其它代理新增）+ 本次新增的 5 个「到达型奖励」开关
      // （默认关闭，待实机验证）：全量快照必须逐字齐全。
      claimFlowerArtFirstShareReward: true,
      claimCultivationShareReward: true,
      claimCollectionTierReward: true,
      claimDailySignReward: true,
      claimSignGradeReward: true,
      claimTaskWeekReward: true,
      claimRoadGrowBoxReward: true,
    });
    const runtime = await runner.runtime();
    assert.equal(runtime.active.profileId, "main");
    assert.deepEqual(runtime.legacyProcesses, []);
    await runner.stop("main");
  } finally {
    await removeTempDir(dir);
  }
});
