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

test("createAutomationRunner stops legacy automation before starting the selected profile", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-legacy-takeover-"));
  try {
    const runtimeDir = path.join(dir, "runtime");
    const nodeScriptPath = path.join(dir, "work", "inspect-garden-dryrun.mjs");
    const runScriptPath = path.join(dir, "work", "run-auto-plant.ps1");
    const child = new EventEmitter();
    child.pid = 7001;
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    const events = [];
    const killed = [];
    let legacyRunning = true;
    let spawned = false;
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      nodeExe: "C:\\node\\node.exe",
      nodeScriptPath,
      runScriptPath,
      processProvider: async () => {
        const processes = [];
        if (legacyRunning) {
          processes.push({
            ProcessId: 6001,
            Name: "node.exe",
            CommandLine: `"C:\\node\\node.exe" "${nodeScriptPath}"`,
          });
        }
        if (spawned) {
          processes.push({
            ProcessId: 7001,
            Name: "node.exe",
            CommandLine: `"C:\\node\\node.exe" "${nodeScriptPath}"`,
          });
        }
        return processes;
      },
      spawnFn: () => {
        events.push("spawn");
        spawned = true;
        return child;
      },
      killProcessFn: async (pid) => {
        events.push(`kill:${pid}`);
        killed.push(pid);
        if (pid === 6001) legacyRunning = false;
        if (pid === 7001) {
          spawned = false;
          setImmediate(() => child.emit("exit", null, "SIGTERM"));
        }
      },
      now: () => new Date("2026-07-04T07:20:00.000Z"),
    });

    const started = await runner.startLoop(makeProfile("main"));

    assert.equal(started.pid, 7001);
    assert.deepEqual(killed, [6001]);
    assert.deepEqual(events.slice(0, 2), ["kill:6001", "spawn"]);
    assert.equal((await readActiveTask(runtimeDir, "main")).pid, 7001);
    assert.deepEqual((await runner.runtime()).legacyProcesses, []);

    await runner.stop("main");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("createAutomationRunner does not report managed task descendants as legacy automation", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-managed-descendant-"));
  try {
    const runtimeDir = path.join(dir, "runtime");
    const nodeScriptPath = path.join(dir, "work", "inspect-garden-dryrun.mjs");
    await writeActiveTask(runtimeDir, {
      profileId: "main",
      mode: "loop",
      pid: 29816,
      rootDir: dir,
      statusDir: path.join(runtimeDir, "status", "main"),
      logDir: path.join(runtimeDir, "logs", "main"),
      logPath: path.join(runtimeDir, "logs", "main", "auto.log"),
      startedAt: "2026-07-04T07:18:14.016Z",
    });
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      nodeScriptPath,
      processProvider: async () => [
        {
          ProcessId: 29816,
          ParentProcessId: 16556,
          Name: "node.exe",
          CommandLine: `"C:\\node\\node.exe" "${nodeScriptPath}"`,
        },
        {
          ProcessId: 29964,
          ParentProcessId: 29816,
          Name: "node.exe",
          CommandLine: `"C:\\node\\node.exe" "${nodeScriptPath}"`,
        },
      ],
    });

    const runtime = await runner.runtime();

    assert.equal(runtime.runningCount, 1);
    assert.equal(runtime.activeByProfile.main.pid, 29816);
    assert.deepEqual(runtime.legacyProcesses, []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("createAutomationRunner stopLegacy does not kill managed task descendants", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-stop-legacy-descendant-"));
  const killed = [];
  try {
    const runtimeDir = path.join(dir, "runtime");
    const nodeScriptPath = path.join(dir, "work", "inspect-garden-dryrun.mjs");
    await writeActiveTask(runtimeDir, {
      profileId: "main",
      mode: "loop",
      pid: 29816,
      rootDir: dir,
      statusDir: path.join(runtimeDir, "status", "main"),
      logDir: path.join(runtimeDir, "logs", "main"),
      logPath: path.join(runtimeDir, "logs", "main", "auto.log"),
      startedAt: "2026-07-04T07:18:14.016Z",
    });
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      nodeScriptPath,
      processProvider: async () => [
        {
          ProcessId: 29816,
          ParentProcessId: 16556,
          Name: "node.exe",
          CommandLine: `"C:\\node\\node.exe" "${nodeScriptPath}"`,
        },
        {
          ProcessId: 29964,
          ParentProcessId: 29816,
          Name: "node.exe",
          CommandLine: `"C:\\node\\node.exe" "${nodeScriptPath}"`,
        },
      ],
      killProcessFn: async (pid) => killed.push(pid),
    });

    const result = await runner.stopLegacy();

    assert.equal(result.stopped, false);
    assert.equal(result.count, 0);
    assert.deepEqual(killed, []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("createAutomationRunner can run multiple profile loops at the same time", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-"));
  try {
    const runtimeDir = path.join(dir, "runtime");
    const spawnedChildren = new Map();
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      nodeExe: "C:\\node\\node.exe",
      nodeScriptPath: path.join(dir, "work", "inspect-garden-dryrun.mjs"),
      runScriptPath: path.join(dir, "work", "run-auto-plant.ps1"),
      processProvider: async () => Array.from(spawnedChildren.values()).map((child) => ({
        ProcessId: child.pid,
        Name: "node.exe",
        CommandLine: `"C:\\node\\node.exe" "${path.join(dir, "work", "inspect-garden-dryrun.mjs")}"`,
      })),
      spawnFn: () => {
        const child = new EventEmitter();
        child.pid = 8000 + spawnedChildren.size;
        child.stdout = new EventEmitter();
        child.stderr = new EventEmitter();
        spawnedChildren.set(child.pid, child);
        return child;
      },
      killProcessFn: async (pid) => {
        const child = spawnedChildren.get(pid);
        spawnedChildren.delete(pid);
        if (child) setImmediate(() => child.emit("exit", null, "SIGTERM"));
      },
      now: () => new Date("2026-07-04T00:00:00.000Z"),
    });

    await runner.startLoop(makeProfile("main"));
    await runner.startLoop(makeProfile("alt"));

    const runtime = await runner.runtime();
    assert.equal(runtime.runningCount, 2);
    assert.equal(runtime.maxParallelTasks, null);
    assert.deepEqual(Object.keys(runtime.activeByProfile).sort(), ["alt", "main"]);
    assert.deepEqual(runtime.activeTasks.map((task) => task.profileId).sort(), ["alt", "main"]);
    assert.equal((await readActiveTasks(runtimeDir)).length, 2);
    assert.deepEqual(runtime.legacyProcesses, []);

    const stopped = await runner.stop("main");
    assert.equal(stopped.stopped, true);

    const afterStop = await runner.runtime();
    assert.equal(afterStop.runningCount, 1);
    assert.equal(afterStop.activeByProfile.alt.profileId, "alt");
    assert.equal(afterStop.activeByProfile.main, undefined);
    await runner.stop(null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("createAutomationRunner rejects a fourth simultaneous profile when explicitly configured", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-"));
  try {
    const runtimeDir = path.join(dir, "runtime");
    const spawnedChildren = new Map();
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      maxParallelTasks: 3,
      nodeExe: "C:\\node\\node.exe",
      nodeScriptPath: path.join(dir, "work", "inspect-garden-dryrun.mjs"),
      processProvider: async () => Array.from(spawnedChildren.values()).map((child) => ({
        ProcessId: child.pid,
        Name: "node.exe",
        CommandLine: `"C:\\node\\node.exe" "${path.join(dir, "work", "inspect-garden-dryrun.mjs")}"`,
      })),
      spawnFn: () => {
        const child = new EventEmitter();
        child.pid = 8100 + spawnedChildren.size;
        child.stdout = new EventEmitter();
        child.stderr = new EventEmitter();
        spawnedChildren.set(child.pid, child);
        return child;
      },
      killProcessFn: async (pid) => {
        const child = spawnedChildren.get(pid);
        spawnedChildren.delete(pid);
        if (child) setImmediate(() => child.emit("exit", null, "SIGTERM"));
      },
    });

    await runner.startLoop(makeProfile("a"));
    await runner.startLoop(makeProfile("b"));
    await runner.startLoop(makeProfile("c"));

    await assert.rejects(
      () => runner.startLoop(makeProfile("d")),
      (err) => err.code === "MAX_PARALLEL_TASKS_REACHED"
        && err.runningCount === 3
        && err.maxParallelTasks === 3,
    );

    await runner.stop(null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("createAutomationRunner stops an active child through the configured process-tree killer", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-"));
  const killed = [];
  try {
    const runtimeDir = path.join(dir, "runtime");
    const child = new EventEmitter();
    child.pid = 7777;
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = () => {
      throw new Error("child.kill should not be used for managed task shutdown");
    };
    let spawned = false;
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      nodeExe: "C:\\node\\node.exe",
      nodeScriptPath: path.join(dir, "work", "inspect-garden-dryrun.mjs"),
      processProvider: async () => spawned ? [
        {
          ProcessId: 7777,
          Name: "node.exe",
          CommandLine: `"C:\\node\\node.exe" "${path.join(dir, "work", "inspect-garden-dryrun.mjs")}"`,
        },
      ] : [],
      spawnFn: () => {
        spawned = true;
        return child;
      },
      killProcessFn: async (pid) => {
        killed.push(pid);
        setImmediate(() => child.emit("exit", null, "SIGTERM"));
      },
      now: () => new Date("2026-06-29T12:00:00.000Z"),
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

    const result = await runner.stop("main");

    assert.equal(result.stopped, true);
    assert.deepEqual(killed, [7777]);
    assert.equal(await readActiveTask(runtimeDir), null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("createAutomationRunner can stop a persisted active task after server restart", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-"));
  const killed = [];
  try {
    const runtimeDir = path.join(dir, "runtime");
    await writeActiveTask(runtimeDir, {
      profileId: "main",
      mode: "loop",
      pid: 8888,
      rootDir: dir,
      statusDir: path.join(runtimeDir, "status", "main"),
      logDir: path.join(runtimeDir, "logs", "main"),
      logPath: path.join(runtimeDir, "logs", "main", "auto.log"),
      startedAt: "2026-06-29T12:00:00.000Z",
    });
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      processProvider: async () => [
        {
          ProcessId: 8888,
          Name: "node.exe",
          CommandLine: `"C:\\node\\node.exe" "${path.join(dir, "work", "inspect-garden-dryrun.mjs")}"`,
        },
      ],
      killProcessFn: async (pid) => killed.push(pid),
    });

    const result = await runner.stop("main");

    assert.equal(result.stopped, true);
    assert.deepEqual(killed, [8888]);
    assert.equal(await readActiveTask(runtimeDir), null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("createAutomationRunner reconciles session-expired status into a stopped runtime", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-"));
  const killed = [];
  try {
    const runtimeDir = path.join(dir, "runtime");
    const statusDir = path.join(runtimeDir, "status", "main");
    await mkdir(statusDir, { recursive: true });
    await writeActiveTask(runtimeDir, {
      profileId: "main",
      mode: "loop",
      pid: 8888,
      rootDir: dir,
      statusDir,
      logDir: path.join(runtimeDir, "logs", "main"),
      logPath: path.join(runtimeDir, "logs", "main", "auto.log"),
      startedAt: "2026-06-29T12:00:00.000Z",
    });
    await writeFile(path.join(statusDir, "garden-status.json"), JSON.stringify({
      summary: {
        automationStopped: {
          stopped: true,
          reason: "session-expired",
          category: "login-state",
          message: "session expired",
          exitCode: 42,
          stoppedAt: "2026-06-30 16:00:00",
        },
      },
    }), "utf8");

    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      processProvider: async () => [
        {
          ProcessId: 8888,
          Name: "node.exe",
          CommandLine: `"C:\\node\\node.exe" "${path.join(dir, "work", "inspect-garden-dryrun.mjs")}"`,
        },
      ],
      killProcessFn: async (pid) => killed.push(pid),
      now: () => new Date("2026-06-30T08:00:00.000Z"),
    });

    const runtime = await runner.runtime();

    assert.equal(runtime.active, null);
    assert.equal(runtime.activeTask.reason, "session-expired");
    assert.deepEqual(killed, [8888]);
    assert.equal(await readActiveTask(runtimeDir), null);
    assert.equal(runtime.lastExit.reason, "session-expired");
    assert.equal(runtime.lastExit.exitCode, 42);
    assert.equal(runtime.lastExit.profileId, "main");
    assert.equal(runtime.lastExit.exitedAt, "2026-06-30T08:00:00.000Z");
    assert.equal((await readLastTaskExit(runtimeDir)).reason, "session-expired");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("createAutomationRunner reconciles session-expired for one profile without stopping other profiles", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-"));
  const killed = [];
  try {
    const runtimeDir = path.join(dir, "runtime");
    const mainStatusDir = path.join(runtimeDir, "status", "main");
    const altStatusDir = path.join(runtimeDir, "status", "alt");
    await mkdir(mainStatusDir, { recursive: true });
    await mkdir(altStatusDir, { recursive: true });
    await writeActiveTask(runtimeDir, {
      profileId: "main",
      mode: "loop",
      pid: 8888,
      rootDir: dir,
      statusDir: mainStatusDir,
      logDir: path.join(runtimeDir, "logs", "main"),
      logPath: path.join(runtimeDir, "logs", "main", "auto.log"),
      startedAt: "2026-07-04T00:00:00.000Z",
    });
    await writeActiveTask(runtimeDir, {
      profileId: "alt",
      mode: "loop",
      pid: 9999,
      rootDir: dir,
      statusDir: altStatusDir,
      logDir: path.join(runtimeDir, "logs", "alt"),
      logPath: path.join(runtimeDir, "logs", "alt", "auto.log"),
      startedAt: "2026-07-04T00:00:00.000Z",
    });
    await writeFile(path.join(mainStatusDir, "garden-status.json"), JSON.stringify({
      summary: {
        automationStopped: {
          stopped: true,
          reason: "session-expired",
          category: "login-state",
          message: "session expired",
          exitCode: 42,
          stoppedAt: "2026-07-04 08:00:00",
        },
      },
    }), "utf8");

    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      processProvider: async () => [
        {
          ProcessId: 8888,
          Name: "node.exe",
          CommandLine: `"C:\\node\\node.exe" "${path.join(dir, "work", "inspect-garden-dryrun.mjs")}"`,
        },
        {
          ProcessId: 9999,
          Name: "node.exe",
          CommandLine: `"C:\\node\\node.exe" "${path.join(dir, "work", "inspect-garden-dryrun.mjs")}"`,
        },
      ],
      killProcessFn: async (pid) => killed.push(pid),
      now: () => new Date("2026-07-04T00:00:00.000Z"),
    });

    const runtime = await runner.runtime();

    assert.deepEqual(killed, [8888]);
    assert.equal(runtime.runningCount, 1);
    assert.equal(runtime.activeByProfile.alt.profileId, "alt");
    assert.equal(runtime.activeByProfile.main, undefined);
    assert.equal(runtime.lastTaskExits.main.reason, "session-expired");
    assert.equal((await readLastTaskExits(runtimeDir)).main.reason, "session-expired");
    assert.deepEqual((await readActiveTasks(runtimeDir)).map((task) => task.profileId), ["alt"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("createAutomationRunner keeps session-expired classification when killing one active profile emits a later exit", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-active-session-expired-"));
  const killed = [];
  try {
    const runtimeDir = path.join(dir, "runtime");
    const children = new Map();
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      nodeExe: "C:\\node\\node.exe",
      nodeScriptPath: path.join(dir, "work", "inspect-garden-dryrun.mjs"),
      runScriptPath: path.join(dir, "work", "run-auto-plant.ps1"),
      processProvider: async () => Array.from(children.values()).map((child) => ({
        ProcessId: child.pid,
        Name: "node.exe",
        CommandLine: `"C:\\node\\node.exe" "${path.join(dir, "work", "inspect-garden-dryrun.mjs")}"`,
      })),
      spawnFn: () => {
        const child = new EventEmitter();
        child.pid = 9000 + children.size;
        child.stdout = new EventEmitter();
        child.stderr = new EventEmitter();
        children.set(child.pid, child);
        return child;
      },
      killProcessFn: async (pid) => {
        killed.push(pid);
        const child = children.get(pid);
        children.delete(pid);
        if (child) setImmediate(() => child.emit("exit", null, "SIGTERM"));
      },
      now: () => new Date("2026-07-04T06:40:00.000Z"),
    });

    const main = await runner.startLoop(makeProfile("main"));
    const alt = await runner.startLoop(makeProfile("alt"));
    const mainTask = await readActiveTask(runtimeDir, "main");
    await mkdir(main.statusDir, { recursive: true });
    await writeFile(path.join(main.statusDir, "garden-status.json"), JSON.stringify({
      automationRunId: mainTask.runId,
      summary: {
        automationStopped: {
          stopped: true,
          reason: "session-expired",
          category: "login-state",
          message: "session expired",
          exitCode: 42,
          stoppedAt: "2026-07-04 14:40:00",
          runId: mainTask.runId,
        },
      },
    }), "utf8");

    await runner.runtime();
    await new Promise((resolve) => setImmediate(resolve));
    const afterExitEvent = await runner.runtime();

    assert.deepEqual(killed, [main.pid]);
    assert.equal(afterExitEvent.runningCount, 1);
    assert.equal(afterExitEvent.activeByProfile.alt.pid, alt.pid);
    assert.equal(afterExitEvent.activeByProfile.main, undefined);
    assert.equal(afterExitEvent.lastTaskExits.main.reason, "session-expired");
    assert.equal(afterExitEvent.lastTaskExits.main.exitCode, 42);
    assert.equal((await readActiveTask(runtimeDir, "main")), null);
    assert.equal((await readActiveTask(runtimeDir, "alt")).pid, alt.pid);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("createAutomationRunner clears a stale active task when the managed pid is gone", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-"));
  try {
    const runtimeDir = path.join(dir, "runtime");
    await writeActiveTask(runtimeDir, {
      profileId: "main",
      mode: "loop",
      pid: 9999,
      rootDir: dir,
      statusDir: path.join(runtimeDir, "status", "main"),
      logDir: path.join(runtimeDir, "logs", "main"),
      logPath: path.join(runtimeDir, "logs", "main", "auto.log"),
      startedAt: "2026-06-29T12:00:00.000Z",
    });
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      processProvider: async () => [],
      now: () => new Date("2026-06-30T08:00:00.000Z"),
    });

    const runtime = await runner.runtime();

    assert.equal(runtime.active, null);
    assert.equal(runtime.activeTask.reason, "pid-not-found");
    assert.equal(await readActiveTask(runtimeDir), null);
    assert.equal(runtime.lastExit.reason, "pid-not-found");
    assert.equal(runtime.lastExit.profileId, "main");
    assert.equal(runtime.lastExit.exitedAt, "2026-06-30T08:00:00.000Z");
    assert.equal((await readLastTaskExit(runtimeDir)).reason, "pid-not-found");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
