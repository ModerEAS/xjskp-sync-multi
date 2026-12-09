import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { createAutomationRunner } from "./system/process-manager.mjs";
import { writeActiveTask } from "./system/runtime-lock.mjs";

export async function createFixture(options = {}) {
  const tempRoot = await mkdtemp(path.join(tmpdir(), "xjskp-t4-runner-seam-"));
  const runtimeDir = path.join(tempRoot, "runtime");
  const workers = [];
  const activeWrites = [];
  const runtimeWrites = [];
  const runtimeDrains = [];
  const recoveryTimers = [];
  const warnings = [];
  const desiredRunStore = createMemoryDesiredRunStore(options.desiredRecords || []);
  let nextThreadId = 100;

  const runner = createAutomationRunner({
    rootDir: tempRoot,
    runtimeDir,
    runtimeMode: "worker",
    processProvider: options.processProvider || (async () => []),
    workerFactory: () => {
      const worker = new EventEmitter();
      worker.threadId = nextThreadId++;
      worker.pid = process.pid;
      worker.postMessage = () => {};
      worker.terminate = async () => {
        setImmediate(() => worker.emit("exit", 1));
        return 1;
      };
      workers.push(worker);
      return worker;
    },
    runtimeSettingsStore: {
      settingsPath: (profileId) => path.join(runtimeDir, "settings", `${profileId}.json`),
      write: async (profileId, settings) => runtimeWrites.push({ profileId, settings }),
      drain: async (profileId) => runtimeDrains.push(profileId),
    },
    desiredRunStore,
    profileLoader: options.profileLoader,
    recoveryCoordinator: options.recoveryCoordinator,
    writeActiveTaskFn: async (_runtimeDir, record) => activeWrites.push(record),
    clearActiveTaskFn: options.clearActiveTaskFn || (async () => {}),
    writeLastTaskExitFn: async () => {},
    setRecoveryTimerFn: (callback, delayMs) => {
      const timer = { callback, delayMs, unref() {} };
      recoveryTimers.push(timer);
      return timer;
    },
    clearRecoveryTimerFn: () => {},
    warnFn: (message) => warnings.push(message),
    startupConfirmMs: options.startupConfirmMs ?? 1_000,
    gracefulStopMs: options.gracefulStopMs,
    recoveryHealthyResetMs: options.recoveryHealthyResetMs,
    watchdogIntervalMs: 0,
    now: () => new Date("2026-08-10T00:00:00.000Z"),
  });

  return {
    tempRoot,
    runtimeDir,
    runner,
    workers,
    activeWrites,
    runtimeWrites,
    runtimeDrains,
    desiredWrites: desiredRunStore.writes,
    desiredReads: desiredRunStore.reads,
    desiredLists: desiredRunStore.lists,
    desiredRunStore,
    recoveryTimers,
    warnings,
    cleanup: async () => {
      for (const worker of workers) {
        if (worker.listenerCount("exit") > 0) worker.emit("exit", 0);
      }
      await rm(tempRoot, { recursive: true, force: true });
    },
  };
}

export function createMemoryDesiredRunStore(initialRecords) {
  const records = new Map(initialRecords.map((record) => [record.profileId, { ...record }]));
  const writes = [];
  const reads = [];
  const lists = [];
  return {
    writes,
    reads,
    lists,
    async read(profileId) {
      reads.push(profileId);
      const record = records.get(profileId);
      return record ? { ...record } : null;
    },
    async list() {
      lists.push(true);
      return Array.from(records.values(), (record) => ({ ...record }));
    },
    async write(profileId, patch) {
      writes.push({ profileId, patch: { ...patch } });
      const previous = records.get(profileId) || makeDesiredRun(profileId);
      const next = { ...previous, ...patch, profileId };
      records.set(profileId, next);
      return { ...next };
    },
  };
}

export function makeProfile(id) {
  return {
    id,
    env: {
      CTOKEN: `ct-${id}`,
      PC_USER_ID: `pc-user-${id}`,
      PC_TOKEN: `pc-${id}`,
      BABI_TOKEN: `babi-${id}`,
      OPEN_ID: `open-${id}`,
    },
    settings: { forceLoop: true },
  };
}

export function makeDesiredRun(profileId) {
  return {
    profileId,
    mode: "loop",
    desiredState: "running",
    restartAttempt: 0,
    recoveryStatus: "running",
    nextRetryAt: null,
    lastReason: null,
  };
}

export function scheduledRecovery(request, attempt) {
  const delayMs = request.delayMs ?? 2_000;
  return {
    status: "scheduled",
    attempt,
    delayMs,
    nextRetryAt: new Date(Date.parse("2026-08-10T00:00:00.000Z") + delayMs).toISOString(),
  };
}
