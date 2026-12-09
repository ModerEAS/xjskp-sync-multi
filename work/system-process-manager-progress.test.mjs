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
import { parseAutomationProgressLine } from "./system/automation-progress.mjs";
import {
  createDesiredRunStore,
  shouldAutoRecover,
} from "./system/automation-recovery.mjs";

import { createCleanupFailureProcessRunner, createCleanupFailureWorkerRunner, createConcurrentWorkerRunner, createControlledWorkerRunner, createRecoveryRunnerFixture, makeProfile, waitForLastTaskExit, waitForLogText } from "./system-process-manager-test-fixtures.mjs";

test("createAutomationRunner clears a stale worker task when only the server pid remains", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-stale-worker-"));
  try {
    const runtimeDir = path.join(dir, "runtime");
    await writeActiveTask(runtimeDir, {
      profileId: "main",
      mode: "loop",
      runtimeMode: "worker",
      pid: 4321,
      threadId: 1,
      rootDir: dir,
      statusDir: path.join(runtimeDir, "status", "main"),
      logDir: path.join(runtimeDir, "logs", "main"),
      logPath: path.join(runtimeDir, "logs", "main", "auto.log"),
      startedAt: "2026-07-07T02:52:46.610Z",
    });
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      processProvider: async () => [
        {
          ProcessId: 4321,
          Name: "node.exe",
          CommandLine: `"C:\\node\\node.exe" "${path.join(dir, "work", "system", "server.mjs")}"`,
        },
      ],
      now: () => new Date("2026-07-07T03:20:00.000Z"),
    });

    const runtime = await runner.runtime();

    assert.equal(runtime.runningCount, 0);
    assert.equal(runtime.activeByProfile.main, undefined);
    assert.equal(await readActiveTask(runtimeDir, "main"), null);
    assert.equal(runtime.lastTaskExits.main.reason, "worker-handle-not-found");
    assert.equal(runtime.lastTaskExits.main.category, "worker");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("createAutomationRunner records session-expired task exits for runtime display", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-"));
  try {
    const runtimeDir = path.join(dir, "runtime");
    const child = new EventEmitter();
    child.pid = 4242;
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = () => {};
    let spawned = false;
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      nodeExe: "C:\\node\\node.exe",
      nodeScriptPath: path.join(dir, "work", "inspect-garden-dryrun.mjs"),
      runScriptPath: path.join(dir, "work", "run-auto-plant.ps1"),
      processProvider: async () => spawned ? [
        {
          ProcessId: 4242,
          Name: "node.exe",
          CommandLine: `"C:\\node\\node.exe" "${path.join(dir, "work", "inspect-garden-dryrun.mjs")}"`,
        },
      ] : [],
      spawnFn: () => {
        spawned = true;
        return child;
      },
      now: () => new Date("2026-06-30T08:00:00.000Z"),
    });

    await runner.startLoop({
      id: "main",
      env: {
        CTOKEN: "ct",
        PC_USER_ID: "2088",
        PC_TOKEN: "pc",
        BABI_TOKEN: "babi",
        OPEN_ID: "open",
      },
    });

    child.emit("exit", 42, null);

    const runtime = await runner.runtime();
    assert.equal(runtime.active, null);
    assert.equal(runtime.lastExit.reason, "session-expired");

    const exit = await waitForLastTaskExit(runtimeDir);
    assert.equal(exit.profileId, "main");
    assert.equal(exit.mode, "loop");
    assert.equal(exit.pid, 4242);
    assert.equal(exit.exitCode, 42);
    assert.equal(exit.reason, "session-expired");
    assert.equal(exit.category, "login-state");
    assert.match(exit.message, /其他设备登录|会话已失效/);
    assert.equal(exit.exitedAt, "2026-06-30T08:00:00.000Z");

    assert.equal(await readActiveTask(runtimeDir), null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("createAutomationRunner rejects startLoop when the worker exits during startup confirmation", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-start-confirm-"));
  try {
    const runtimeDir = path.join(dir, "runtime");
    const worker = new EventEmitter();
    worker.threadId = 44;
    worker.pid = 9440;
    worker.terminate = async () => 42;
    let spawned = false;
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      startupConfirmMs: 20,
      workerFactory: () => {
        spawned = true;
        setImmediate(() => worker.emit("exit", 42));
        return worker;
      },
      processProvider: async () => spawned ? [
        {
          ProcessId: 9440,
          Name: "node.exe",
          CommandLine: `"C:\\node\\node.exe" "${path.join(dir, "work", "system", "server.mjs")}"`,
        },
      ] : [],
      now: () => new Date("2026-07-07T04:10:00.000Z"),
    });

    await assert.rejects(
      () => runner.startLoop(makeProfile("main")),
      (err) => err.code === "AUTOMATION_START_FAILED"
        && err.reason === "session-expired"
        && err.exitCode === 42
        && /会话.*失效|其他设备登录/.test(err.message),
    );

    const runtime = await runner.runtime();
    assert.equal(runtime.runningCount, 0);
    assert.equal(runtime.lastTaskExits.main.reason, "session-expired");
    assert.equal(await readActiveTask(runtimeDir, "main"), null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("createAutomationRunner waits for worker automationReady before confirming startLoop", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-start-ready-"));
  try {
    const runtimeDir = path.join(dir, "runtime");
    const worker = new EventEmitter();
    worker.threadId = 45;
    worker.pid = 9450;
    worker.terminate = async () => 1;
    let spawned = false;
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      startupConfirmMs: 100,
      workerFactory: () => {
        spawned = true;
        return worker;
      },
      processProvider: async () => spawned ? [
        {
          ProcessId: 9450,
          Name: "node.exe",
          CommandLine: `"C:\\node\\node.exe" "${path.join(dir, "work", "system", "server.mjs")}"`,
        },
      ] : [],
      now: () => new Date("2026-07-07T04:12:00.000Z"),
    });

    const startedPromise = runner.startLoop(makeProfile("main"));
    while (!spawned) await new Promise((resolve) => setImmediate(resolve));
    await assert.doesNotReject(() => Promise.race([
      startedPromise.then(() => {
        throw new Error("startLoop resolved before automationReady");
      }),
      new Promise((resolve) => setTimeout(resolve, 20)),
    ]));

    worker.emit("message", {
      type: "automationReady",
      readyAt: "2026-07-07T04:12:03.000Z",
      step: "startupReady",
    });

    const started = await startedPromise;
    assert.equal(started.readyAt, "2026-07-07T04:12:03.000Z");
    assert.equal(started.startupState, "ready");
    assert.equal((await readActiveTask(runtimeDir, "main")).readyAt, "2026-07-07T04:12:03.000Z");

    const teamOrderStatus = {
      active: true,
      profileId: "main",
      flowerName: "白玫瑰",
      need: 15,
      remainingMs: 31_000,
    };
    worker.emit("message", {
      type: "teamOrderStatus",
      profileId: "main",
      status: teamOrderStatus,
    });
    assert.deepEqual(
      (await runner.runtime()).activeByProfile.main.teamOrderStatus,
      teamOrderStatus,
    );

    worker.emit("message", {
      type: "teamOrderStatus",
      profileId: "main",
      status: null,
    });
    assert.equal(
      (await runner.runtime()).activeByProfile.main.teamOrderStatus,
      null,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("createAutomationRunner records incomplete artifact state without promoting worker to ready", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-artifact-not-ready-"));
  try {
    const runtimeDir = path.join(dir, "runtime");
    const worker = new EventEmitter();
    worker.threadId = 91;
    worker.pid = process.pid;
    worker.terminate = async () => {
      worker.emit("exit", 1);
      return 1;
    };
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      startupConfirmMs: 0,
      processProvider: async () => [],
      workerFactory: () => worker,
    });

    await runner.startLoop(makeProfile("main"));
    worker.emit("message", {
      type: "automationArtifactNotReady",
      chain: "garden",
      status: "incomplete",
      complete: false,
      reason: "rename-failed",
    });
    await new Promise((resolve) => setTimeout(resolve, 50));

    const active = await readActiveTask(runtimeDir);
    assert.equal(active.startupState, "not-ready");
    assert.equal(active.readyAt, undefined);
    assert.equal(active.artifactCompletion.garden.status, "incomplete");
    assert.equal(active.startupNotReadyReason, "rename-failed");

    await runner.stop("main");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("process fallback removes only known runtime artifact temps after exit", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-process-artifact-temps-"));
  try {
    const child = new EventEmitter();
    child.pid = 9901;
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir: path.join(dir, "runtime"),
      runtimeMode: "process",
      startupConfirmMs: 0,
      processProvider: async () => [],
      spawnFn: () => child,
    });

    const started = await runner.startLoop(makeProfile("main"));
    await Promise.all([
      fs.writeFile(path.join(started.statusDir, "garden-status.json.9901.1.tmp"), "late"),
      fs.writeFile(path.join(started.statusDir, "unrelated.tmp"), "keep"),
    ]);
    child.emit("exit", 0, null);
    await waitForLastTaskExit(path.join(dir, "runtime"));

    await assert.rejects(
      () => fs.stat(path.join(started.statusDir, "garden-status.json.9901.1.tmp")),
      (error) => error.code === "ENOENT",
    );
    assert.equal((await fs.stat(path.join(started.statusDir, "unrelated.tmp"))).isFile(), true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("automation progress parser forwards successful structured worker steps", () => {
  const progress = parseAutomationProgressLine(
    JSON.stringify({ step: "cycleSummary", cycle: 12, err: null }),
    () => new Date("2026-07-30T03:01:00.000Z"),
  );

  assert.deepEqual(progress, {
    step: "cycleSummary",
    cycle: 12,
    at: "2026-07-30T03:01:00.000Z",
  });
  assert.equal(parseAutomationProgressLine("plain text"), null);
  assert.equal(parseAutomationProgressLine(JSON.stringify({
    step: "cycleStatusError",
    warn: "temporary failure",
  })), null);
});

test("createAutomationRunner persists worker progress time and step", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-progress-"));
  try {
    const runtimeDir = path.join(dir, "runtime");
    const worker = new EventEmitter();
    worker.threadId = 48;
    worker.pid = process.pid;
    worker.terminate = async () => {
      setImmediate(() => worker.emit("exit", 1));
      return 1;
    };
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      workerFactory: () => worker,
      processProvider: async () => [{
        ProcessId: process.pid,
        Name: "node.exe",
        CommandLine: `"node" "${path.join(dir, "work", "system", "server.mjs")}"`,
      }],
      now: () => new Date("2026-07-30T03:00:00.000Z"),
      watchdogIntervalMs: 0,
    });

    await runner.startLoop(makeProfile("main"));
    worker.emit("message", {
      type: "automationProgress",
      step: "cycleSummary",
      cycle: 12,
      at: "2026-07-30T03:01:00.000Z",
    });
    await new Promise((resolve) => setImmediate(resolve));

    const active = (await runner.runtime()).activeByProfile.main;
    const task = await readActiveTask(runtimeDir, "main");
    assert.equal(task.lastProgressAt, "2026-07-30T03:01:00.000Z");
    assert.equal(task.lastProgressStep, "cycleSummary");
    assert.equal(task.lastProgressCycle, 12);
    assert.equal(active.lastProgressAt, "2026-07-30T03:01:00.000Z");
    await runner.stop("main");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("createAutomationRunner watchdog stops a stale loop as stalled but ignores one-shot runs", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-watchdog-"));
  try {
    const runtimeDir = path.join(dir, "runtime");
    let currentTime = new Date("2026-07-30T03:00:00.000Z");
    const workers = [];
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      workerFactory: () => {
        const worker = new EventEmitter();
        worker.threadId = workers.length + 60;
        worker.pid = process.pid;
        worker.terminateCalls = 0;
        worker.terminate = async () => {
          worker.terminateCalls += 1;
          setImmediate(() => worker.emit("exit", 1));
          return 1;
        };
        workers.push(worker);
        return worker;
      },
      processProvider: async () => [{
        ProcessId: process.pid,
        Name: "node.exe",
        CommandLine: `"node" "${path.join(dir, "work", "system", "server.mjs")}"`,
      }],
      now: () => currentTime,
      watchdogIntervalMs: 0,
      watchdogStaleMs: 180_000,
    });

    await runner.startLoop(makeProfile("loop-profile"));
    const once = await runner.beginRunOnce(makeProfile("once-profile"), "once");
    currentTime = new Date("2026-07-30T03:03:01.000Z");
    const stalled = await runner.checkWatchdogs();
    await new Promise((resolve) => setImmediate(resolve));
    await runner.runtime();

    assert.deepEqual(stalled.map((item) => item.profileId), ["loop-profile"]);
    assert.equal(workers[0].terminateCalls, 1);
    assert.equal(workers[1].terminateCalls, 0);
    assert.equal((await readLastTaskExit(runtimeDir, "loop-profile")).reason, "stalled");
    assert.equal(await readActiveTask(runtimeDir, "loop-profile"), null);

    workers[1].emit("exit", 0);
    await once.waitForExit();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("desired run store persists only recovery metadata without profile credentials", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-desired-run-store-"));
  try {
    const runtimeDir = path.join(dir, "runtime");
    const store = createDesiredRunStore({
      runtimeDir,
      now: () => new Date("2026-07-30T03:00:00.000Z"),
    });
    await store.write("main", {
      desiredState: "running",
      restartAttempt: 2,
      recoveryStatus: "scheduled",
      nextRetryAt: "2026-07-30T03:00:15.000Z",
      env: { PC_TOKEN: "must-not-be-written" },
      token: "must-not-be-written",
    });

    const record = await store.read("main");
    assert.deepEqual(record, {
      version: 1,
      profileId: "main",
      mode: "loop",
      desiredState: "running",
      restartAttempt: 2,
      recoveryStatus: "scheduled",
      nextRetryAt: "2026-07-30T03:00:15.000Z",
      lastReason: null,
      updatedAt: "2026-07-30T03:00:00.000Z",
    });
    const raw = await readFile(store.filePath("main"), "utf8");
    assert.doesNotMatch(raw, /PC_TOKEN|must-not-be-written|token/i);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("desired run store preserves the optional profile settings epoch", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-desired-run-epoch-"));
  try {
    const store = createDesiredRunStore({ runtimeDir: path.join(dir, "runtime") });
    await store.write("main", {
      desiredState: "stopped",
      recoveryStatus: "stopped",
      settingsEpoch: "epoch-main",
    });

    assert.equal((await store.read("main")).settingsEpoch, "epoch-main");
    await store.write("main", { lastReason: "credentials-reset" });
    assert.equal((await store.read("main")).settingsEpoch, "epoch-main");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("desired run store retries transient Windows rename locks and cleans its temp file", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-desired-run-store-eperm-"));
  try {
    const runtimeDir = path.join(dir, "runtime");
    let renameCalls = 0;
    const store = createDesiredRunStore({
      runtimeDir,
      retryDelayMs: 0,
      fs: {
        mkdir,
        readFile,
        readdir,
        rename: async (...args) => {
          renameCalls++;
          if (renameCalls < 3) {
            const error = new Error("simulated Windows file lock");
            error.code = "EPERM";
            throw error;
          }
          return await rename(...args);
        },
        rm,
        writeFile,
      },
    });

    await store.write("main", {
      desiredState: "stopped",
      recoveryStatus: "stopped",
      lastReason: "user-stopped",
    });

    assert.equal(renameCalls, 3);
    assert.equal((await store.read("main")).desiredState, "stopped");
    assert.deepEqual(
      (await readdir(path.dirname(store.filePath("main"))))
        .filter((name) => name.endsWith(".tmp")),
      [],
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("desired run store serializes concurrent patches for the same profile", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-desired-run-store-queue-"));
  try {
    const store = createDesiredRunStore({ runtimeDir: path.join(dir, "runtime") });

    await Promise.all([
      store.write("main", {
        desiredState: "running",
        restartAttempt: 1,
      }),
      store.write("main", {
        recoveryStatus: "scheduled",
        nextRetryAt: "2026-08-04T03:00:00.000Z",
      }),
    ]);

    const record = await store.read("main");
    assert.equal(record.desiredState, "running");
    assert.equal(record.restartAttempt, 1);
    assert.equal(record.recoveryStatus, "scheduled");
    assert.equal(record.nextRetryAt, "2026-08-04T03:00:00.000Z");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("desired run store removes its temp file after rename retries are exhausted", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-desired-run-store-eperm-final-"));
  try {
    const runtimeDir = path.join(dir, "runtime");
    const store = createDesiredRunStore({
      runtimeDir,
      maxWriteAttempts: 2,
      retryDelayMs: 0,
      fs: {
        mkdir,
        readFile,
        readdir,
        rename: async () => {
          const error = new Error("simulated persistent Windows file lock");
          error.code = "EPERM";
          throw error;
        },
        rm,
        writeFile,
      },
    });

    await assert.rejects(
      () => store.write("main", { desiredState: "stopped" }),
      (error) => error?.code === "EPERM",
    );
    assert.deepEqual(
      (await readdir(path.dirname(store.filePath("main"))))
        .filter((name) => name.endsWith(".tmp")),
      [],
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("recovery policy allows one session-expired relogin but rejects a second before the health reset", () => {
  for (const exit of [
    { mode: "loop", category: "network", reason: "ws-timeout" },
    { mode: "loop", category: "stalled", reason: "stalled" },
    { mode: "loop", category: "worker", reason: "worker-handle-not-found" },
  ]) {
    assert.equal(shouldAutoRecover(exit, { desiredState: "running" }), true);
  }
  const sessionExpired = { mode: "loop", category: "login-state", reason: "session-expired" };
  assert.equal(shouldAutoRecover(sessionExpired, { desiredState: "running", restartAttempt: 0 }), true);
  assert.equal(shouldAutoRecover(sessionExpired, { desiredState: "running", restartAttempt: 1 }), false);
  for (const exit of [
    { mode: "loop", category: "operator", reason: "user-stopped" },
    { mode: "loop", category: "experience-guard", reason: "experience-guard" },
    { mode: "loop", category: "runtime", reason: "missing-account-server" },
    { mode: "once", category: "network", reason: "ws-timeout" },
  ]) {
    assert.equal(shouldAutoRecover(exit, { desiredState: "running" }), false);
  }
});

test("createAutomationRunner restarts a desired loop after a structured network exit", async () => {
  const fixture = await createRecoveryRunnerFixture();
  try {
    await fixture.runner.startLoop(makeProfile("main"));
    fixture.workers[0].emit("message", {
      type: "automationExit",
      classification: {
        reason: "ws-timeout",
        category: "network",
        message: "WS request timeout gs.usrLand.refresh",
        exitCode: 1,
      },
    });
    fixture.workers[0].exit(1);
    await fixture.runner.runtime();

    const scheduled = fixture.nextTimer();
    assert.equal(scheduled.delayMs, 2_000);
    await scheduled.run();
    assert.equal(fixture.workers.length, 2);
    assert.equal((await fixture.store.read("main")).desiredState, "running");
    assert.equal((await fixture.runner.runtime()).activeByProfile.main.profileId, "main");
  } finally {
    await fixture.close();
  }
});
