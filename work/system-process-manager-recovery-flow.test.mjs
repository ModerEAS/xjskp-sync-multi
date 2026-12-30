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
  writeLastTaskExit,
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

test("createAutomationRunner turns a stalled watchdog exit into scheduled recovery", async () => {
  let currentTime = new Date("2026-07-30T03:00:00.000Z");
  const fixture = await createRecoveryRunnerFixture({
    now: () => currentTime,
    watchdogStaleMs: 180_000,
  });
  try {
    await fixture.runner.startLoop(makeProfile("stalled"));
    currentTime = new Date("2026-07-30T03:03:01.000Z");
    const stalled = await fixture.runner.checkWatchdogs();
    await new Promise((resolve) => setImmediate(resolve));
    await fixture.runner.runtime();

    assert.deepEqual(stalled.map((item) => item.profileId), ["stalled"]);
    assert.equal(fixture.nextTimer().delayMs, 2_000);
    assert.equal((await fixture.store.read("stalled")).recoveryStatus, "scheduled");
  } finally {
    await fixture.close();
  }
});

test("createAutomationRunner schedules exactly one fresh-worker relogin after session expiry", async () => {
  let currentTime = new Date("2026-07-30T03:00:00.000Z");
  const fixture = await createRecoveryRunnerFixture({
    now: () => currentTime,
    watchdogStaleMs: 180_000,
  });
  try {
    await fixture.runner.startLoop(makeProfile("expired-stale"));
    fixture.workers[0].emit("message", {
      type: "automationExit",
      classification: {
        reason: "session-expired",
        category: "login-state",
        message: "session expired",
        exitCode: 42,
      },
    });
    currentTime = new Date("2026-07-30T03:03:01.000Z");

    await fixture.runner.checkWatchdogs();
    await new Promise((resolve) => setImmediate(resolve));
    await fixture.runner.runtime();

    assert.equal((await readLastTaskExit(fixture.runtimeDir, "expired-stale")).reason, "session-expired");
    const scheduled = fixture.nextTimer();
    assert.equal(scheduled.delayMs, 2_000);
    assert.equal((await fixture.store.read("expired-stale")).restartAttempt, 1);
    await scheduled.run();
    assert.equal(fixture.workers.length, 2);
    assert.equal(fixture.workers[1].profileId, "expired-stale");
    assert.deepEqual(fixture.workers[0].messages, []);
    assert.deepEqual(fixture.workers[1].messages, []);
    assert.equal(fixture.pendingTimers().length, 0);
  } finally {
    await fixture.close();
  }
});

test("createAutomationRunner ignores an old session-expired status after relogin and stops only the matching generation", async () => {
  const fixture = await createRecoveryRunnerFixture();
  try {
    await fixture.runner.startLoop(makeProfile("expired-generation"));
    const statusDir = path.join(fixture.runtimeDir, "status", "expired-generation");
    fixture.workers[0].emit("message", {
      type: "automationExit",
      classification: {
        reason: "session-expired",
        category: "login-state",
        message: "first generation session expired",
        exitCode: 42,
      },
    });
    fixture.workers[0].exit(42);
    await fixture.runner.runtime();
    await writeFile(path.join(statusDir, "garden-status.json"), JSON.stringify({
      automationRunId: fixture.workers[0].runId,
      summary: {
        automationStopped: {
          stopped: true,
          reason: "session-expired",
          category: "login-state",
          exitCode: 42,
          runId: fixture.workers[0].runId,
        },
      },
    }), "utf8");

    await fixture.nextTimer().run();
    assert.equal(fixture.workers.length, 2);
    assert.notEqual(fixture.workers[1].runId, fixture.workers[0].runId);

    await fixture.runner.runtime();
    assert.equal(fixture.workers[1].exited, false);
    fixture.workers[1].emit("message", { type: "automationReady", step: "ready" });
    await fixture.runner.runtime();
    assert.equal(fixture.workers[1].exited, false);

    await writeFile(path.join(statusDir, "garden-status.json"), JSON.stringify({
      automationRunId: fixture.workers[1].runId,
      summary: {
        automationStopped: {
          stopped: true,
          reason: "session-expired",
          category: "login-state",
          exitCode: 42,
          runId: fixture.workers[1].runId,
        },
      },
    }), "utf8");
    fixture.workers[1].exit(1);
    await fixture.runner.runtime();
    const desired = await fixture.store.read("expired-generation");
    assert.equal(desired.desiredState, "stopped");
    assert.equal(desired.recoveryStatus, "blocked");
    assert.equal(fixture.pendingTimers().length, 0);
  } finally {
    await fixture.close();
  }
});

test("createAutomationRunner blocks a second session expiry before the health-reset window", async () => {
  const fixture = await createRecoveryRunnerFixture();
  try {
    await fixture.runner.startLoop(makeProfile("expired-twice"));
    fixture.workers[0].emit("message", {
      type: "automationExit",
      classification: {
        reason: "session-expired",
        category: "login-state",
        message: "session expired",
        exitCode: 42,
      },
    });
    fixture.workers[0].exit(42);
    await fixture.runner.runtime();
    await fixture.nextTimer().run();

    fixture.workers[1].emit("message", {
      type: "automationExit",
      classification: {
        reason: "session-expired",
        category: "login-state",
        message: "session expired again",
        exitCode: 42,
      },
    });
    fixture.workers[1].exit(42);
    await fixture.runner.runtime();

    const desired = await fixture.store.read("expired-twice");
    assert.equal(desired.desiredState, "stopped");
    assert.equal(desired.recoveryStatus, "blocked");
    assert.equal(desired.lastReason, "session-expired");
    assert.equal(fixture.pendingTimers().length, 0);
  } finally {
    await fixture.close();
  }
});

test("createAutomationRunner resets the session-expiry allowance only after healthy progress", async () => {
  let currentTime = new Date("2026-07-30T03:00:00.000Z");
  const fixture = await createRecoveryRunnerFixture({ now: () => currentTime });
  try {
    await fixture.runner.startLoop(makeProfile("expired-healthy"));
    fixture.workers[0].emit("message", {
      type: "automationExit",
      classification: { reason: "session-expired", category: "login-state", message: "expired", exitCode: 42 },
    });
    fixture.workers[0].exit(42);
    await fixture.runner.runtime();
    await fixture.nextTimer().run();

    currentTime = new Date("2026-07-30T03:10:00.001Z");
    fixture.workers[1].emit("message", {
      type: "automationProgress",
      at: currentTime.toISOString(),
      step: "authoritative-sync",
    });
    await fixture.runner.runtime();
    assert.equal((await fixture.store.read("expired-healthy")).restartAttempt, 0);

    fixture.workers[1].emit("message", {
      type: "automationExit",
      classification: { reason: "session-expired", category: "login-state", message: "expired", exitCode: 42 },
    });
    fixture.workers[1].exit(42);
    await fixture.runner.runtime();
    assert.equal(fixture.nextTimer().delayMs, 2_000);
    assert.equal((await fixture.store.read("expired-healthy")).restartAttempt, 1);
  } finally {
    await fixture.close();
  }
});

test("createAutomationRunner still stops the active worker when desired-state persistence fails", async () => {
  const warnings = [];
  const fixture = await createRecoveryRunnerFixture({
    warnFn: (message) => warnings.push(String(message)),
  });
  try {
    await fixture.runner.startLoop(makeProfile("stop-write-failure"));
    const originalWrite = fixture.store.write;
    fixture.store.write = async (profileId, patch) => {
      if (patch?.desiredState === "stopped") {
        const error = new Error("simulated desired state EPERM");
        error.code = "EPERM";
        throw error;
      }
      return await originalWrite(profileId, patch);
    };
    const stopped = await fixture.runner.stop("stop-write-failure");
    await fixture.runner.runtime();

    assert.equal(stopped.stopped, true);
    assert.equal(stopped.reason, "user-stopped");
    assert.equal(stopped.persistenceWarning?.code, "EPERM");
    assert.equal(fixture.workers[0].exited, true);
    assert.equal((await readLastTaskExit(fixture.runtimeDir, "stop-write-failure")).reason, "user-stopped");
    assert.equal(fixture.pendingTimers().length, 0);
    assert.match(warnings.join("\n"), /desired state|EPERM/i);
  } finally {
    await fixture.close();
  }
});

test("createAutomationRunner distinguishes user stop, session expiry, and control shutdown intent", async () => {
  const fixture = await createRecoveryRunnerFixture();
  try {
    await fixture.runner.startLoop(makeProfile("manual-stop"));
    await fixture.runner.stop("manual-stop");
    assert.equal((await fixture.store.read("manual-stop")).desiredState, "stopped");
    assert.equal(fixture.pendingTimers().length, 0);

    await fixture.runner.startLoop(makeProfile("expired"));
    fixture.workers[1].emit("message", {
      type: "automationExit",
      classification: {
        reason: "session-expired",
        category: "login-state",
        message: "session expired",
        exitCode: 42,
      },
    });
    fixture.workers[1].exit(42);
    await fixture.runner.runtime();
    assert.equal((await fixture.store.read("expired")).desiredState, "running");
    assert.equal(fixture.nextTimer().delayMs, 2_000);

    await fixture.runner.startLoop(makeProfile("shutdown"));
    await fixture.runner.shutdown();
    assert.equal((await fixture.store.read("shutdown")).desiredState, "running");
    assert.equal((await readLastTaskExit(fixture.runtimeDir, "shutdown")).category, "shutdown");
    assert.equal(fixture.pendingTimers().length, 0);
    const restored = await fixture.runner.restoreDesiredLoops();
    assert.equal(restored.scheduled, 1);
    assert.equal(fixture.nextTimer().delayMs, 0);
  } finally {
    await fixture.close();
  }
});

test("createAutomationRunner restores desired loops through single-instance and concurrency admission", async () => {
  const fixture = await createRecoveryRunnerFixture({ maxParallelTasks: 3 });
  try {
    for (const id of ["p1", "p2", "p3", "p4"]) {
      await fixture.store.write(id, { desiredState: "running" });
    }

    const restored = await fixture.runner.restoreDesiredLoops();
    assert.equal(restored.scheduled, 4);
    const initial = fixture.pendingTimers();
    assert.equal(initial.length, 4);
    for (const timer of initial) await timer.run();

    assert.equal(fixture.workers.length, 3);
    assert.equal((await fixture.runner.runtime()).runningCount, 3);
    const retry = fixture.pendingTimers();
    assert.equal(retry.length, 1);
    assert.equal(retry[0].delayMs, 5_000);
    assert.equal(new Set(fixture.workers.map((worker) => worker.profileId)).size, 3);
  } finally {
    await fixture.close();
  }
});

test("createAutomationRunner rejects startLoop when startup readiness times out", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-start-timeout-"));
  try {
    const runtimeDir = path.join(dir, "runtime");
    const worker = new EventEmitter();
    worker.threadId = 46;
    worker.pid = 9460;
    worker.terminate = async () => 1;
    let spawned = false;
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      startupConfirmMs: 20,
      workerFactory: () => {
        spawned = true;
        return worker;
      },
      processProvider: async () => spawned ? [
        {
          ProcessId: 9460,
          Name: "node.exe",
          CommandLine: `"C:\\node\\node.exe" "${path.join(dir, "work", "system", "server.mjs")}"`,
        },
      ] : [],
      now: () => new Date("2026-07-07T04:13:00.000Z"),
    });

    await assert.rejects(
      () => runner.startLoop(makeProfile("main")),
      (err) => err.code === "AUTOMATION_START_FAILED"
        && err.reason === "startup-not-ready"
        && /未完成启动确认/.test(err.message),
    );

    const runtime = await runner.runtime();
    assert.equal(runtime.runningCount, 1);
    assert.equal(runtime.activeByProfile.main.pid, 9460);
    assert.equal(runtime.lastTaskExits.main, undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("createAutomationRunner records operator stop instead of runtime error when terminating a worker", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-worker-stop-"));
  try {
    const runtimeDir = path.join(dir, "runtime");
    const worker = new EventEmitter();
    worker.threadId = 47;
    worker.pid = 9470;
    worker.terminate = async () => {
      setImmediate(() => worker.emit("exit", 1));
      return 1;
    };
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      workerFactory: () => worker,
      processProvider: async () => [
        {
          ProcessId: 9470,
          Name: "node.exe",
          CommandLine: `"C:\\node\\node.exe" "${path.join(dir, "work", "system", "server.mjs")}"`,
        },
      ],
      now: () => new Date("2026-07-07T04:14:00.000Z"),
    });

    await runner.startLoop(makeProfile("main"));
    const stopped = await runner.stop("main");

    assert.equal(stopped.stopped, true);
    assert.equal(stopped.reason, "user-stopped");
    assert.equal(stopped.category, "operator");
    const exit = await readLastTaskExit(runtimeDir, "main");
    assert.equal(exit.reason, "user-stopped");
    assert.equal(exit.category, "operator");
    assert.notStrictEqual(exit.reason, "error");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("createAutomationRunner clears a session-expired active task even when exit summary write fails", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-exit-write-fail-"));
  try {
    const runtimeDir = path.join(dir, "runtime");
    const child = new EventEmitter();
    child.pid = 6262;
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    const warnings = [];
    let spawned = false;
    let writeCalls = 0;
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      nodeExe: "C:\\node\\node.exe",
      nodeScriptPath: path.join(dir, "work", "inspect-garden-dryrun.mjs"),
      processProvider: async () => spawned ? [
        {
          ProcessId: 6262,
          Name: "node.exe",
          CommandLine: `"C:\\node\\node.exe" "${path.join(dir, "work", "inspect-garden-dryrun.mjs")}"`,
        },
      ] : [],
      spawnFn: () => {
        spawned = true;
        return child;
      },
      writeLastTaskExitFn: async () => {
        writeCalls++;
        const err = new Error("simulated EPERM");
        err.code = "EPERM";
        throw err;
      },
      warnFn: (message) => warnings.push(String(message)),
      now: () => new Date("2026-07-04T06:38:05.000Z"),
    });

    await runner.startLoop(makeProfile("main"));
    spawned = false;
    child.emit("exit", 42, null);

    const runtime = await runner.runtime();

    assert.equal(writeCalls, 1);
    assert.equal(runtime.runningCount, 0);
    assert.equal(runtime.activeByProfile.main, undefined);
    assert.equal(await readActiveTask(runtimeDir, "main"), null);
    assert.match(warnings.join("\n"), /last task exit|EPERM/i);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("createAutomationRunner appends child stdout and stderr to the profile log", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-"));
  try {
    const runtimeDir = path.join(dir, "runtime");
    const child = new EventEmitter();
    child.pid = 5252;
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    let spawned = false;
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      nodeExe: "C:\\node\\node.exe",
      nodeScriptPath: path.join(dir, "work", "inspect-garden-dryrun.mjs"),
      processProvider: async () => spawned ? [
        {
          ProcessId: 5252,
          Name: "node.exe",
          CommandLine: `"C:\\node\\node.exe" "${path.join(dir, "work", "inspect-garden-dryrun.mjs")}"`,
        },
      ] : [],
      spawnFn: () => {
        spawned = true;
        return child;
      },
      now: () => new Date("2026-07-04T05:32:24.000Z"),
    });

    const started = await runner.startLoop(makeProfile("main"));

    child.stdout.emit("data", Buffer.from("stdout diagnostic\n"));
    child.stderr.emit("data", Buffer.from("stderr stack\n"));
    child.emit("exit", 1, null);

    const exit = await waitForLastTaskExit(runtimeDir);
    const logText = await waitForLogText(started.logPath, "stderr stack");
    const exits = await readLastTaskExits(runtimeDir);

    assert.match(logText, /stdout diagnostic/);
    assert.match(logText, /stderr stack/);
    assert.equal(exit.profileId, "main");
    assert.equal(exit.exitCode, 1);
    assert.equal(exit.reason, "error");
    assert.equal(exits.main.profileId, "main");
    assert.equal(exits.main.reason, "error");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("createAutomationRunner snapshot observes session-expired locks without reconciliation side effects", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-snapshot-session-expired-"));
  const killed = [];
  const writes = [];
  const clears = [];
  try {
    const runtimeDir = path.join(dir, "runtime");
    const statusDir = path.join(runtimeDir, "status", "main");
    await mkdir(statusDir, { recursive: true });
    await writeActiveTask(runtimeDir, {
      profileId: "main", mode: "loop", pid: 8888, rootDir: dir, statusDir,
      logDir: path.join(runtimeDir, "logs", "main"), logPath: path.join(runtimeDir, "logs", "main", "auto.log"),
      startedAt: "2026-07-20T00:00:00.000Z",
    });
    await writeFile(path.join(statusDir, "garden-status.json"), JSON.stringify({
      summary: { automationStopped: { stopped: true, reason: "session-expired", category: "login-state", exitCode: 42 } },
    }), "utf8");
    const runner = createAutomationRunner({
      rootDir: dir, runtimeDir,
      processProvider: async () => [{ ProcessId: 8888, Name: "node.exe", CommandLine: `node ${path.join(dir, "work", "inspect-garden-dryrun.mjs")}` }],
      killProcessFn: async (pid) => killed.push(pid),
      writeLastTaskExitFn: async (...args) => writes.push(args),
      clearActiveTaskFn: async (...args) => clears.push(args),
    });

    const snapshot = await runner.snapshot();

    assert.equal(snapshot.active, null);
    assert.equal(snapshot.activeTask.reason, "session-expired");
    assert.deepEqual(killed, []);
    assert.deepEqual(writes, []);
    assert.deepEqual(clears, []);
    assert.equal((await readActiveTask(runtimeDir)).profileId, "main");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("createAutomationRunner admits only one concurrent start for the same profile", async () => {
  const fixture = await createConcurrentWorkerRunner({ maxParallelTasks: 3 });
  try {
    const results = await Promise.allSettled([
      fixture.runner.startLoop(makeProfile("main")),
      fixture.runner.startLoop(makeProfile("main")),
    ]);
    assert.equal(results.filter((item) => item.status === "fulfilled").length, 1);
    assert.equal(results.filter((item) => item.status === "rejected").length, 1);
    assert.equal(fixture.workers.length, 1);
  } finally {
    await fixture.close();
  }
});

test("createAutomationRunner enforces maxParallelTasks across concurrent starts", async () => {
  const fixture = await createConcurrentWorkerRunner({ maxParallelTasks: 1 });
  try {
    const results = await Promise.allSettled([
      fixture.runner.startLoop(makeProfile("main")),
      fixture.runner.startLoop(makeProfile("alt")),
    ]);
    assert.equal(results.filter((item) => item.status === "fulfilled").length, 1);
    assert.equal(results.filter((item) => item.status === "rejected").length, 1);
    assert.equal(fixture.workers.length, 1);
  } finally {
    await fixture.close();
  }
});

test("createAutomationRunner terminates an execution handle when active-task persistence fails", async () => {
  const fixture = await createConcurrentWorkerRunner({
    writeActiveTaskFn: async () => {
      throw Object.assign(new Error("lock write failed"), { code: "EIO" });
    },
  });
  try {
    await assert.rejects(() => fixture.runner.startLoop(makeProfile("main")), /lock write failed/);
    assert.equal(fixture.workers.length, 1);
    assert.equal(fixture.workers[0].terminated, true);
  } finally {
    await fixture.close();
  }
});

test("createAutomationRunner keeps a worker managed when active-task persistence and cleanup both fail", async () => {
  const fixture = await createCleanupFailureWorkerRunner();
  try {
    await assert.rejects(
      () => fixture.runner.startLoop(makeProfile("main")),
      (err) => err.code === "EIO"
        && err.cause?.code === "EIO"
        && err.cleanupError?.code === "EWORKERSTOP",
    );
    assert.equal(fixture.worker.terminateCalls, 1);
    await assert.rejects(
      () => fixture.runner.startLoop(makeProfile("main")),
      (err) => err.code === "ACTIVE_AUTOMATION_RUNNING",
    );
    await assert.rejects(
      () => fixture.runner.startLoop(makeProfile("alt")),
      (err) => err.code === "MAX_PARALLEL_TASKS_REACHED",
    );
    const runtime = await fixture.runner.runtime();
    assert.equal(runtime.runningCount, 1);
    assert.equal(runtime.active?.profileId, "main");
    assert.equal(runtime.activeByProfile.main?.profileId, "main");
    assert.equal(runtime.activeTask.reason, "startup-persistence-failed-pending-cleanup");
    assert.equal(runtime.activeTask.task?.profileId, "main");
    assert.equal(runtime.active?.registrationStatus, "startup-persistence-failed-pending-cleanup");
    assert.equal(runtime.active?.lockStatus, "not-persisted");
    assert.equal(runtime.active?.registrationError?.code, "EIO");
    assert.equal(runtime.active?.cleanupError?.code, "EWORKERSTOP");

    const stopped = await fixture.runner.stop("main");
    assert.equal(stopped.stopped, true);
    const afterStop = await fixture.runner.runtime();
    assert.equal(afterStop.runningCount, 0);
    assert.equal(afterStop.active, null);
    assert.equal(afterStop.activeByProfile.main, undefined);
  } finally {
    await fixture.close();
  }
});

test("createAutomationRunner keeps a process fallback managed when active-task persistence and cleanup both fail", async () => {
  const fixture = await createCleanupFailureProcessRunner();
  try {
    await assert.rejects(
      () => fixture.runner.startLoop(makeProfile("main")),
      (err) => err.code === "EIO"
        && err.cause?.code === "EIO"
        && err.cleanupError?.code === "EPROCESSSTOP",
    );
    assert.equal(fixture.killCalls, 1);
    await assert.rejects(
      () => fixture.runner.startLoop(makeProfile("main")),
      (err) => err.code === "ACTIVE_AUTOMATION_RUNNING",
    );
    await assert.rejects(
      () => fixture.runner.startLoop(makeProfile("alt")),
      (err) => err.code === "MAX_PARALLEL_TASKS_REACHED",
    );
    const runtime = await fixture.runner.runtime();
    assert.equal(runtime.runningCount, 1);
    assert.equal(runtime.activeByProfile.main?.registrationStatus, "startup-persistence-failed-pending-cleanup");
    assert.equal(runtime.activeByProfile.main?.lockStatus, "not-persisted");

    const stopped = await fixture.runner.stop(null);
    assert.equal(stopped.stopped, true);
    const afterStop = await fixture.runner.runtime();
    assert.equal(afterStop.runningCount, 0);
  } finally {
    await fixture.close();
  }
});

test("confirmFreshLogin 仅清除目标账号的旧 session-expired 内存与持久退出", async () => {
  const fixture = await createRecoveryRunnerFixture();
  try {
    const target = "fresh-login-target";
    await fixture.runner.startLoop(makeProfile(target));
    fixture.workers[0].emit("message", {
      type: "automationExit",
      classification: {
        reason: "session-expired",
        category: "login-state",
        message: "session expired",
        exitCode: 42,
      },
    });
    fixture.workers[0].exit(42);
    await fixture.runner.runtime();
    await writeLastTaskExit(fixture.runtimeDir, {
      profileId: "other-expired",
      mode: "loop",
      reason: "session-expired",
      category: "login-state",
      exitCode: 42,
    });
    await writeLastTaskExit(fixture.runtimeDir, {
      profileId: "worker-failed",
      mode: "loop",
      reason: "worker-error",
      category: "worker",
      exitCode: 1,
    });

    const before = await fixture.runner.runtime();
    assert.equal(before.lastTaskExits[target]?.reason, "session-expired");
    assert.equal(before.lastTaskExits["other-expired"]?.reason, "session-expired");
    assert.equal((await readLastTaskExit(fixture.runtimeDir, target))?.reason, "session-expired");

    assert.equal(await fixture.runner.confirmFreshLogin(target), true);

    const after = await fixture.runner.runtime();
    assert.equal(after.lastTaskExits[target], undefined);
    assert.notEqual(after.lastExit?.profileId, target);
    assert.equal(after.lastTaskExits["other-expired"]?.reason, "session-expired");
    assert.equal(after.lastTaskExits["worker-failed"]?.reason, "worker-error");
    assert.equal(await readLastTaskExit(fixture.runtimeDir, target), null);
    assert.equal((await readLastTaskExits(fixture.runtimeDir))[target], undefined);
    assert.equal((await readLastTaskExits(fixture.runtimeDir))["other-expired"]?.reason, "session-expired");

    assert.equal(await fixture.runner.confirmFreshLogin(target), false);
    assert.equal(await fixture.runner.confirmFreshLogin("worker-failed"), false);
    assert.equal((await fixture.runner.runtime()).lastTaskExits["worker-failed"]?.reason, "worker-error");
  } finally {
    await fixture.close();
  }
});
