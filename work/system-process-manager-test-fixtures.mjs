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

export async function waitForLastTaskExit(runtimeDir) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const exit = await readLastTaskExit(runtimeDir);
    if (exit) return exit;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  return await readLastTaskExit(runtimeDir);
}

export async function waitForLogText(logPath, expectedText) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const text = await readFile(logPath, "utf8");
    if (text.includes(expectedText)) return text;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  return await readFile(logPath, "utf8");
}

export function makeProfile(id) {
  return {
    id,
    env: {
      CTOKEN: `ct-${id}`,
      PC_USER_ID: `2088-${id}`,
      PC_TOKEN: `pc-${id}`,
      BABI_TOKEN: `babi-${id}`,
      OPEN_ID: `open-${id}`,
    },
    settings: {},
  };
}

export async function createConcurrentWorkerRunner(options = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-race-"));
  const workers = [];
  class FakeWorker extends EventEmitter {
    constructor() {
      super();
      this.threadId = workers.length + 1;
      this.pid = process.pid;
      this.terminated = false;
    }

    async terminate() {
      if (this.terminated) return 1;
      this.terminated = true;
      setImmediate(() => this.emit("exit", 1));
      return 1;
    }
  }
  const runner = createAutomationRunner({
    rootDir: dir,
    runtimeDir: path.join(dir, "runtime"),
    startupConfirmMs: 0,
    maxParallelTasks: options.maxParallelTasks ?? 3,
    processProvider: async () => [],
    writeActiveTaskFn: options.writeActiveTaskFn,
    workerFactory: () => {
      const worker = new FakeWorker();
      workers.push(worker);
      return worker;
    },
  });
  return {
    runner,
    workers,
    async close() {
      await runner.stop(null).catch(() => {});
      for (const worker of workers) await worker.terminate();
      await new Promise((resolve) => setImmediate(resolve));
      await runner.runtime().catch(() => {});
      await rm(dir, { recursive: true, force: true });
    },
  };
}

export async function createCleanupFailureWorkerRunner() {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-cleanup-worker-"));
  const worker = new EventEmitter();
  worker.threadId = 1;
  worker.pid = process.pid;
  worker.terminateCalls = 0;
  worker.terminate = async () => {
    worker.terminateCalls++;
    if (worker.terminateCalls === 1) {
      throw Object.assign(new Error("worker cleanup failed"), { code: "EWORKERSTOP" });
    }
    setImmediate(() => worker.emit("exit", 1));
    return 1;
  };
  const runner = createAutomationRunner({
    rootDir: dir,
    runtimeDir: path.join(dir, "runtime"),
    startupConfirmMs: 0,
    maxParallelTasks: 1,
    processProvider: async () => [],
    workerFactory: () => worker,
    writeActiveTaskFn: async () => {
      throw Object.assign(new Error("lock write failed"), { code: "EIO" });
    },
  });
  return {
    runner,
    worker,
    async close() {
      worker.emit("exit", 1);
      await new Promise((resolve) => setImmediate(resolve));
      await runner.runtime().catch(() => {});
      await rm(dir, { recursive: true, force: true });
    },
  };
}

export async function createCleanupFailureProcessRunner() {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-cleanup-process-"));
  const child = new EventEmitter();
  child.pid = 8912;
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  let killCalls = 0;
  const runner = createAutomationRunner({
    rootDir: dir,
    runtimeDir: path.join(dir, "runtime"),
    runtimeMode: "process",
    startupConfirmMs: 0,
    maxParallelTasks: 1,
    processProvider: async () => [],
    spawnFn: () => child,
    killProcessFn: async () => {
      killCalls++;
      if (killCalls === 1) {
        throw Object.assign(new Error("process cleanup failed"), { code: "EPROCESSSTOP" });
      }
      setImmediate(() => child.emit("exit", 1, null));
    },
    writeActiveTaskFn: async () => {
      throw Object.assign(new Error("lock write failed"), { code: "EIO" });
    },
  });
  return {
    runner,
    get killCalls() {
      return killCalls;
    },
    async close() {
      child.emit("exit", 1, null);
      await new Promise((resolve) => setImmediate(resolve));
      await runner.runtime().catch(() => {});
      await rm(dir, { recursive: true, force: true });
    },
  };
}

export async function createControlledWorkerRunner(options = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-once-"));
  const workers = [];
  const workerWaiters = [];
  class ControlledWorker extends EventEmitter {
    constructor() {
      super();
      this.threadId = workers.length + 1;
      this.pid = process.pid;
      this.exited = false;
    }

    exit(code = 0) {
      if (this.exited) return;
      this.exited = true;
      this.emit("exit", code);
    }

    async terminate() {
      this.exit(1);
      return 1;
    }
  }
  const runner = createAutomationRunner({
    rootDir: dir,
    runtimeDir: path.join(dir, "runtime"),
    startupConfirmMs: 0,
    maxParallelTasks: options.maxParallelTasks ?? 3,
    processProvider: options.processProvider || (async () => []),
    writeActiveTaskFn: options.writeActiveTaskFn,
    workerFactory: () => {
      const worker = new ControlledWorker();
      const index = workers.push(worker) - 1;
      workerWaiters[index]?.(worker);
      return worker;
    },
  });
  return {
    runner,
    waitForWorker(index) {
      return workers[index]
        ? Promise.resolve(workers[index])
        : new Promise((resolve) => {
          workerWaiters[index] = resolve;
        });
    },
    async close() {
      for (const worker of workers) worker.exit(1);
      await new Promise((resolve) => setImmediate(resolve));
      await runner.runtime().catch(() => {});
      await rm(dir, { recursive: true, force: true });
    },
  };
}

export async function createRecoveryRunnerFixture(options = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-recovery-"));
  const runtimeDir = path.join(dir, "runtime");
  const store = createDesiredRunStore({ runtimeDir });
  const workers = [];
  const timers = [];

  class RecoveryWorker extends EventEmitter {
    constructor(data) {
      super();
      this.threadId = workers.length + 80;
      this.pid = process.pid;
      this.profileId = data.profileId;
      this.runId = data.env.XJSKP_AUTOMATION_RUN_ID;
      this.exited = false;
      this.messages = [];
    }

    exit(code = 0) {
      if (this.exited) return;
      this.exited = true;
      this.emit("exit", code);
    }

    async terminate() {
      this.exit(1);
      return 1;
    }

    postMessage(message) {
      this.messages.push(message);
    }
  }

  const setRecoveryTimerFn = (callback, delayMs) => {
    const timer = {
      callback,
      delayMs,
      cancelled: false,
      ran: false,
      unref() {},
      async run() {
        if (this.cancelled || this.ran) return;
        this.ran = true;
        await this.callback();
      },
    };
    timers.push(timer);
    return timer;
  };
  const runner = createAutomationRunner({
    rootDir: dir,
    runtimeDir,
    startupConfirmMs: 0,
    maxParallelTasks: options.maxParallelTasks ?? 3,
    desiredRunStore: store,
    profileLoader: async (profileId) => makeProfile(profileId),
    setRecoveryTimerFn,
    clearRecoveryTimerFn: (timer) => {
      timer.cancelled = true;
    },
    watchdogIntervalMs: 0,
    watchdogStaleMs: options.watchdogStaleMs,
    now: options.now,
    warnFn: options.warnFn,
    processProvider: async () => [{
      ProcessId: process.pid,
      Name: "node.exe",
      CommandLine: `"node" "${path.join(dir, "work", "system", "server.mjs")}"`,
    }],
    workerFactory: (data) => {
      const worker = new RecoveryWorker(data);
      workers.push(worker);
      return worker;
    },
  });

  return {
    dir,
    runtimeDir,
    runner,
    store,
    workers,
    timers,
    pendingTimers: () => timers.filter((timer) => !timer.cancelled && !timer.ran),
    nextTimer() {
      const timer = timers.find((item) => !item.cancelled && !item.ran);
      assert.ok(timer, "expected a pending recovery timer");
      return timer;
    },
    async close() {
      await runner.stop(null).catch(() => {});
      for (const worker of workers) worker.exit(1);
      await new Promise((resolve) => setImmediate(resolve));
      await runner.runtime().catch(() => {});
      await rm(dir, { recursive: true, force: true });
    },
  };
}
