import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { createAutomationRunner } from "./system/process-manager.mjs";
import { writeActiveTask } from "./system/runtime-lock.mjs";

import { createFixture, createMemoryDesiredRunStore, makeDesiredRun, makeProfile, scheduledRecovery } from "./system-process-manager-t4-test-fixtures.mjs";

test("zero-delay confirmation defers exit recovery until running-token ownership transfer", async () => {
  const calls = [];
  const startingToken = { profileId: "zero-delay-handoff", epoch: 17, status: "starting" };
  const runningToken = { profileId: "zero-delay-handoff", epoch: 17, status: "running" };
  const fixture = await createFixture({
    startupConfirmMs: 0,
    recoveryCoordinator: async (request) => {
      calls.push(request);
      return { ...scheduledRecovery(request, 1), coordinationToken: request.coordinationToken };
    },
  });
  try {
    const ticket = await fixture.runner.beginAutomationAlreadyCoordinated(
      makeProfile("zero-delay-handoff"),
      "loop",
      { coordinationToken: startingToken },
    );
    await ticket.confirmStartup();
    const exit = ticket.waitForExit();
    fixture.workers[0].emit("message", {
      type: "automationExit",
      classification: { reason: "network", category: "network", message: "network" },
    });
    fixture.workers[0].emit("exit", 1);
    await exit;

    assert.deepEqual(calls, []);
    assert.equal(fixture.recoveryTimers.length, 0);
    const writesAfterFinalize = fixture.activeWrites.length;

    assert.equal(await ticket.updateCoordinationToken(runningToken), false);
    assert.equal(fixture.activeWrites.length, writesAfterFinalize);
    assert.equal(await ticket.flushDeferredRecovery(), true);
    assert.equal(await ticket.flushDeferredRecovery(), false);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].phase, "schedule");
    assert.deepEqual(calls[0].coordinationToken, runningToken);
    assert.equal(fixture.recoveryTimers.length, 1);
  } finally {
    await fixture.cleanup();
  }
});

test("recovery-origin startup failure returns retry before creating the next recovery timer", async () => {
  const calls = [];
  const token = { profileId: "recovery-startup-exit", epoch: 16, status: "scheduled" };
  let fixture;
  fixture = await createFixture({
    recoveryCoordinator: async (request) => {
      calls.push(request);
      if (request.phase === "restore-inspect") {
        return {
          status: "inspected",
          records: [{ ...makeDesiredRun("recovery-startup-exit"), coordinationToken: token }],
        };
      }
      if (request.phase === "schedule") {
        return { ...scheduledRecovery(request, calls.filter((call) => call.phase === "schedule").length), coordinationToken: token };
      }
      if (request.phase === "attempt") {
        const ticket = await request.beginAutomationAlreadyCoordinated(
          makeProfile(request.profileId),
          "loop",
          { coordinationToken: token },
        );
        const confirmation = ticket.confirmStartup();
        const worker = fixture.workers.at(-1);
        worker.emit("message", {
          type: "automationExit",
          classification: { reason: "network", category: "network", message: "network" },
        });
        worker.emit("exit", 1);
        await assert.rejects(confirmation, (error) => error?.code === "AUTOMATION_START_FAILED");
        return {
          status: "retry",
          reason: "startup-confirmation-failed",
          category: "runtime",
          coordinationToken: token,
        };
      }
      return { status: "settled" };
    },
  });
  try {
    await fixture.runner.restoreDesiredLoops();
    const result = await fixture.recoveryTimers[0].callback();

    assert.equal(result.status, "scheduled");
    const schedules = calls.filter((request) => request.phase === "schedule");
    assert.equal(schedules.length, 2);
    assert.equal(schedules[1].cause.reason, "startup-confirmation-failed");
    assert.equal(fixture.recoveryTimers.length, 2);
  } finally {
    await fixture.cleanup();
  }
});

test("an old finalize keeps same-profile admission closed until its active-task cleanup ends", async () => {
  let releaseClear;
  let markClearStarted;
  const clearGate = new Promise((resolve) => { releaseClear = resolve; });
  const clearStarted = new Promise((resolve) => { markClearStarted = resolve; });
  const fixture = await createFixture({
    clearActiveTaskFn: async () => {
      markClearStarted();
      await clearGate;
    },
    recoveryCoordinator: async (request) => (
      request.phase === "schedule" ? scheduledRecovery(request, 1) : { status: "settled" }
    ),
  });
  try {
    const oldTicket = await fixture.runner.beginAutomationAlreadyCoordinated(
      makeProfile("cleanup-race"),
      "loop",
      { coordinationToken: { profileId: "cleanup-race", epoch: 12 } },
    );
    const oldExit = oldTicket.waitForExit();
    fixture.workers[0].emit("exit", 0);
    await clearStarted;

    await assert.rejects(
      fixture.runner.beginAutomationAlreadyCoordinated(
        makeProfile("cleanup-race"),
        "loop",
        { coordinationToken: { profileId: "cleanup-race", epoch: 13 } },
      ),
      (error) => error?.code === "ACTIVE_AUTOMATION_RUNNING",
    );

    releaseClear();
    await oldExit;
    const newTicket = await fixture.runner.beginAutomationAlreadyCoordinated(
      makeProfile("cleanup-race"),
      "loop",
      { coordinationToken: { profileId: "cleanup-race", epoch: 13 } },
    );
    assert.equal(newTicket.profileId, "cleanup-race");
    assert.deepEqual(fixture.activeWrites.at(-1).coordinationToken, {
      profileId: "cleanup-race",
      epoch: 13,
    });
  } finally {
    releaseClear();
    await fixture.cleanup();
  }
});

test("recovery without an injected coordinator preserves the legacy profileLoader and runtime-write path", async () => {
  const loadedProfiles = [];
  const fixture = await createFixture({
    startupConfirmMs: 0,
    desiredRecords: [makeDesiredRun("legacy-recovery")],
    profileLoader: async (profileId) => {
      loadedProfiles.push(profileId);
      return makeProfile(profileId);
    },
  });
  try {
    assert.deepEqual(await fixture.runner.restoreDesiredLoops(), { desired: 1, scheduled: 1 });
    await fixture.recoveryTimers[0].callback();

    assert.deepEqual(loadedProfiles, ["legacy-recovery"]);
    assert.equal(fixture.workers.length, 1);
    assert.deepEqual(fixture.runtimeWrites.map((item) => item.profileId), ["legacy-recovery"]);
    assert.deepEqual(fixture.runtimeDrains, ["legacy-recovery"]);

    const running = await fixture.desiredRunStore.read("legacy-recovery");
    assert.equal(running.desiredState, "running");
    assert.equal(running.recoveryStatus, "running");

    fixture.workers[0].emit("exit", 0);
    await fixture.runner.shutdown();
  } finally {
    await fixture.cleanup();
  }
});
