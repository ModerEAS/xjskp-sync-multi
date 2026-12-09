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

test("createAutomationRunner runOnce admits only one concurrent start for the same profile", async () => {
  const fixture = await createControlledWorkerRunner({ maxParallelTasks: 3 });
  try {
    const first = fixture.runner.runOnce(makeProfile("main"), "once");
    const worker = await fixture.waitForWorker(0);
    await assert.rejects(
      () => fixture.runner.runOnce(makeProfile("main"), "once"),
      (err) => err.code === "ACTIVE_AUTOMATION_RUNNING",
    );
    worker.exit(0);
    await first;
  } finally {
    await fixture.close();
  }
});

test("createAutomationRunner beginRunOnce keeps the task managed while its completion is awaited separately", async () => {
  const fixture = await createControlledWorkerRunner({
    maxParallelTasks: 3,
    processProvider: async () => [{
      ProcessId: process.pid,
      Name: "node.exe",
      CommandLine: "node work/system/server.mjs",
    }],
  });
  try {
    const begun = await fixture.runner.beginRunOnce(makeProfile("main"), "once");
    const worker = await fixture.waitForWorker(0);
    const runtime = await fixture.runner.runtime();

    assert.equal(runtime.runningCount, 1);
    assert.equal(runtime.activeByProfile.main?.mode, "once");
    assert.equal(typeof begun.waitForExit, "function");
    worker.exit(0);
    assert.equal((await begun.waitForExit()).exitCode, 0);
  } finally {
    await fixture.close();
  }
});

test("createAutomationRunner beginRunOnce can stop a pending one-shot task", async () => {
  const fixture = await createControlledWorkerRunner();
  try {
    const begun = await fixture.runner.beginRunOnce(makeProfile("main"), "orders");
    await fixture.waitForWorker(0);
    const stopped = await fixture.runner.stop("main");

    assert.equal(stopped.stopped, true);
    assert.equal((await begun.waitForExit()).profileId, "main");
  } finally {
    await fixture.close();
  }
});

test("createAutomationRunner runOnce enforces maxParallelTasks across concurrent starts", async () => {
  const fixture = await createControlledWorkerRunner({ maxParallelTasks: 1 });
  try {
    const first = fixture.runner.runOnce(makeProfile("main"), "once");
    const worker = await fixture.waitForWorker(0);
    await assert.rejects(
      () => fixture.runner.runOnce(makeProfile("alt"), "once"),
      (err) => err.code === "MAX_PARALLEL_TASKS_REACHED",
    );
    worker.exit(0);
    await first;
  } finally {
    await fixture.close();
  }
});

test("createAutomationRunner beginRunOnce releases admission after startup failure so the profile can retry", async () => {
  let writeCalls = 0;
  const fixture = await createControlledWorkerRunner({
    writeActiveTaskFn: async (runtimeDir, task) => {
      writeCalls++;
      if (writeCalls === 1) throw Object.assign(new Error("first lock write failed"), { code: "EIO" });
      await writeActiveTask(runtimeDir, task);
    },
  });
  try {
    const failedStart = fixture.runner.beginRunOnce(makeProfile("main"), "once");
    await fixture.waitForWorker(0);
    await assert.rejects(failedStart, /first lock write failed/);

    const retry = await fixture.runner.beginRunOnce(makeProfile("main"), "once");
    const retryWorker = await fixture.waitForWorker(1);
    retryWorker.exit(0);
    await retry.waitForExit();
    assert.equal(writeCalls, 2);
  } finally {
    await fixture.close();
  }
});
