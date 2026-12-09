import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { mergeGameSync } from "./garden-state.mjs";
import {
  createTeamOrderArchive,
  createTeamOrderRunId,
} from "./team-order-archive.mjs";
import {
  TEAM_ORDER_IFACES,
} from "./team-order-state.mjs";
import {
  createTeamOrderRunner,
  TEAM_ORDER_LIMITS,
  TEAM_ORDER_UI_TIMINGS,
} from "./team-order-runner.mjs";
import {
  activeOrder,
  createFixtureRunner,
  createRecordingArchive,
  createRecordingOneShotArchive,
  fixtureRunnerConfig,
  response,
  settleWithin,
  syncWithTeam,
  withTempDir,
} from "./team-order-runner-test-fixtures.mjs";

test("confirmed unchanged submit response never refreshes truth or locally increments orderNum", async () => {
  let requestCount = 0;
  let refreshCount = 0;
  const unchanged = activeOrder();
  const { runner } = createFixtureRunner({
    request: async () => {
      requestCount += 1;
      return response(unchanged);
    },
    refreshTruth: async () => {
      refreshCount += 1;
      return unchanged;
    },
    shouldStop: async () => (
      requestCount >= 1 ? { reason: "user-stop" } : null
    ),
  });

  const result = await runner.handle(unchanged, {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });

  assert.equal(requestCount, 1);
  assert.equal(refreshCount, 0);
  assert.equal(result.submittedCount, 1);
  assert.equal(result.syncValue.orderTeamTot.orderTeam.orderNum, 1);
  assert.equal(result.finalReason, "user-stop");
});

test("a timed-out submit refreshes truth once and is never blindly retried", async () => {
  let requestCount = 0;
  let refreshCount = 0;
  const requestedIfaces = [];
  const timeout = Object.assign(new Error("socket timeout original"), {
    code: "ETIMEDOUT",
    token: "must-not-be-copied",
  });
  const { runner, archive } = createFixtureRunner({
    request: async (iface) => {
      requestCount += 1;
      requestedIfaces.push(iface);
      if (requestCount === 1) throw timeout;
      return response(syncWithTeam({ status: 0 }));
    },
    refreshTruth: async () => {
      refreshCount += 1;
      return activeOrder({
        orderNum: 2,
        flowerId: 23_002,
        bag: { 23_002: 0 },
      });
    },
  });

  const result = await runner.handle(activeOrder(), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });

  assert.equal(requestCount, 2);
  assert.equal(refreshCount, 1);
  assert.deepEqual(requestedIfaces, [
    TEAM_ORDER_IFACES.submitOrder,
    TEAM_ORDER_IFACES.refreshOrder,
  ]);
  assert.equal(result.finalReason, "server-ended");
  assert.equal(result.syncValue.orderTeamTot.orderTeam.orderNum, 2);
  const submit = archive.append.find((event) => event.action === "submit");
  assert.equal(submit.status, "success");
  assert.equal(submit.reason, "truth-confirmed");
  assert.equal(
    archive.append.some((event) => event.action === "failure"),
    false,
  );
});

test("a never-settling final submit yields at 50 seconds, settles rewards, and never overlaps truth refresh", async () => {
  const clock = { epochMs: 10_000, monotonicMs: 0, sleeps: [] };
  let settleRequest;
  let requestCount = 0;
  let refreshCount = 0;
  let requestSignal = null;
  const fixture = createFixtureRunner({
    clock,
    request: async (_iface, _args, _label, options) => {
      requestCount += 1;
      requestSignal = options?.signal || null;
      if (requestCount > 1) return response(syncWithTeam({ status: 0 }));
      return await new Promise((resolve) => {
        settleRequest = resolve;
      });
    },
    refreshTruth: async () => {
      refreshCount += 1;
      return syncWithTeam({ status: 0 });
    },
  });

  const first = await settleWithin(
    fixture.runner.handle(activeOrder(), {
      trigger: "startup",
      config: fixtureRunnerConfig(),
    }),
    "never-settling request server window",
  );
  await settleWithin(fixture.runner.flush(), "flush after server window");

  assert.equal(first.finalReason, "server-ended");
  assert.equal(requestCount, 2);
  assert.equal(refreshCount, 0);
  assert.equal(requestSignal?.aborted, false);

  const quarantined = await settleWithin(
    fixture.runner.handle(syncWithTeam({ status: 1 }), {
      trigger: "resident-order",
      config: fixtureRunnerConfig(),
    }),
    "quarantined follow-up",
  );
  assert.equal(quarantined.finalReason, "transport-in-doubt");
  assert.equal(requestCount, 2);
  assert.equal(refreshCount, 0);

  settleRequest(response(syncWithTeam({ status: 0 })));
  await Promise.resolve();
  await Promise.resolve();
  const afterSettle = await fixture.runner.handle(activeOrder({
    startTime: 2_000_000,
    activeTime: 2_000_125,
  }), {
    trigger: "new-challenge",
    config: fixtureRunnerConfig(),
  });
  assert.equal(afterSettle.finalReason, "server-ended");
  assert.equal(requestCount, 3);
});

test("a submit still pending at the real 50 second edge cannot block reward settlement", async () => {
  const archiveFixture = createRecordingOneShotArchive();
  const clock = { epochMs: 59_500, monotonicMs: 0, sleeps: [] };
  const requests = [];
  let settleSubmit;
  const { runner, archive } = createFixtureRunner({
    archiveFixture,
    clock,
    request: async (iface) => {
      requests.push(iface);
      if (iface === TEAM_ORDER_IFACES.submitOrder) {
        return await new Promise((resolve) => {
          settleSubmit = resolve;
        });
      }
      assert.equal(iface, TEAM_ORDER_IFACES.recvRwd);
      return response(syncWithTeam({ status: 0 }));
    },
  });

  const result = await settleWithin(
    runner.handle(activeOrder(), {
      trigger: "last-submit-pending",
      config: fixtureRunnerConfig(),
    }),
    "settlement after a pending final submit",
  );

  assert.equal(result.finalReason, "server-ended");
  assert.deepEqual(requests, [
    TEAM_ORDER_IFACES.submitOrder,
    TEAM_ORDER_IFACES.recvRwd,
  ]);
  assert.equal(archive.commit.length, 1);
  assert.deepEqual(
    archive.commit[0].events.map(({ action, status }) => [action, status]),
    [["submit", "pending"], ["settle", "success"]],
  );

  settleSubmit(response(activeOrder({ status: 3, orderNum: 2 })));
  await Promise.resolve();
  const idle = await runner.handle(syncWithTeam({ status: 0 }), {
    trigger: "after-late-submit",
    config: fixtureRunnerConfig(),
  });
  assert.equal(idle.finalReason, "idle");
  assert.equal(requests.length, 2);
  assert.equal(archive.commit.length, 1);
});

test("a final submit response changing orderNum restarts the reward animation before collection", async () => {
  const archiveFixture = createRecordingOneShotArchive();
  const clock = { epochMs: 59_500, monotonicMs: 0, sleeps: [] };
  let settleSubmit;
  let rewardRequestedAt = null;
  const { runner, archive } = createFixtureRunner({
    archiveFixture,
    clock,
    uiTimings: TEAM_ORDER_UI_TIMINGS,
    sleep: async (milliseconds) => {
      clock.sleeps.push(milliseconds);
      clock.monotonicMs += milliseconds;
      if (milliseconds === TEAM_ORDER_UI_TIMINGS.rewardReadyMs) {
        settleSubmit(response(activeOrder({
          status: 3,
          orderNum: 12,
          rwd: { 11: 1_000 },
        })));
        await Promise.resolve();
      }
    },
    request: async (iface) => {
      if (iface === TEAM_ORDER_IFACES.submitOrder) {
        return await new Promise((resolve) => {
          settleSubmit = resolve;
        });
      }
      assert.equal(iface, TEAM_ORDER_IFACES.recvRwd);
      rewardRequestedAt = clock.monotonicMs;
      return response(syncWithTeam({ status: 0 }));
    },
  });

  const result = await settleWithin(
    runner.handle(activeOrder(), {
      trigger: "late-submit-before-reward",
      config: fixtureRunnerConfig(),
    }),
    "late submit merge before reward",
  );

  assert.equal(result.finalReason, "server-ended");
  assert.equal(result.submittedCount, 1);
  assert.equal(archive.commit.length, 1);
  assert.equal(archive.commit[0].result.finalOrderNum, 12);
  assert.equal(archive.commit[0].result.multiplier, 1.2);
  assert.deepEqual(archive.commit[0].result.reward.raw, { 11: 1_000 });
  assert.equal(
    clock.sleeps.filter(
      (milliseconds) => milliseconds === TEAM_ORDER_UI_TIMINGS.rewardReadyMs,
    ).length,
    2,
  );
  assert.equal(rewardRequestedAt, 3_100);
  assert.deepEqual(
    archive.commit[0].events.map(({ action, status }) => [action, status]),
    [["submit", "pending"], ["submit", "success"], ["settle", "success"]],
  );
});

test("a pending reward request yields the loop and is consumed later without duplicate collection", async () => {
  const archiveFixture = createRecordingOneShotArchive();
  const requests = [];
  let settleReward;
  const { runner, archive } = createFixtureRunner({
    archiveFixture,
    request: async (iface) => {
      requests.push(iface);
      assert.equal(iface, TEAM_ORDER_IFACES.recvRwd);
      return await new Promise((resolve) => {
        settleReward = resolve;
      });
    },
  });
  const challenge = activeOrder({ status: 3, rwd: { 11: 75 } });

  const first = await settleWithin(
    runner.handle(challenge, {
      trigger: "reward-pending",
      config: fixtureRunnerConfig(),
    }),
    "first pending reward checkpoint",
  );
  assert.equal(first.finalReason, "settlement-pending");
  assert.equal(requests.length, 1);
  assert.equal(archive.commit.length, 0);

  const second = await settleWithin(
    runner.handle(challenge, {
      trigger: "reward-still-pending",
      config: fixtureRunnerConfig(),
    }),
    "second pending reward checkpoint",
  );
  assert.equal(second.finalReason, "settlement-pending");
  assert.equal(requests.length, 1);
  assert.equal(archive.commit.length, 0);

  settleReward(response(syncWithTeam({ status: 0 })));
  await Promise.resolve();
  await Promise.resolve();
  const completed = await settleWithin(
    runner.handle(challenge, {
      trigger: "reward-response-arrived",
      config: fixtureRunnerConfig(),
    }),
    "completed reward checkpoint",
  );

  assert.equal(completed.finalReason, "server-ended");
  assert.equal(requests.length, 1);
  assert.equal(archive.commit.length, 1);
  assert.deepEqual(
    archive.commit[0].events.map(({ action, status }) => [action, status]),
    [["settle", "pending"], ["settle", "success"]],
  );
});

test("events collected before a server archive time appears survive the pending reward handoff", async () => {
  const archiveFixture = createRecordingOneShotArchive();
  const requests = [];
  let settleReward;
  const { runner, archive, archiveIdentities } = createFixtureRunner({
    archiveFixture,
    request: async (iface) => {
      requests.push(iface);
      if (iface === TEAM_ORDER_IFACES.takeOrder) {
        return response(syncWithTeam({
          status: 2,
          orderNum: 1,
          flowerId: 23_001,
        }, { 23_001: 15 }));
      }
      if (iface === TEAM_ORDER_IFACES.submitOrder) {
        return response(syncWithTeam({
          status: 2,
          orderNum: 2,
          flowerId: 23_002,
        }, { 23_002: 0 }));
      }
      if (iface === TEAM_ORDER_IFACES.refreshOrder) {
        return response(syncWithTeam({
          status: 3,
          orderNum: 2,
          flowerId: 23_003,
          rwd: { 2: 310_135, 11: 222_930 },
        }));
      }
      assert.equal(iface, TEAM_ORDER_IFACES.recvRwd);
      return await new Promise((resolve) => {
        settleReward = resolve;
      });
    },
  });

  const pending = await settleWithin(
    runner.handle(syncWithTeam({ status: 1 }), {
      trigger: "resident-order",
      config: fixtureRunnerConfig(),
      nobleExpAdd: 0,
    }),
    "pending reward without archive identity",
  );
  assert.equal(pending.finalReason, "settlement-pending");
  assert.equal(archive.commit.length, 0);
  assert.deepEqual(archiveIdentities, []);

  settleReward(response(syncWithTeam({ status: 0 })));
  await Promise.resolve();
  await Promise.resolve();
  const completed = await settleWithin(
    runner.handle(syncWithTeam({
      status: 3,
      orderNum: 2,
      flowerId: 23_003,
      cTime: "2026-07-27T10:31:05.747Z",
      rwd: { 2: 310_135, 11: 222_930 },
    }), {
      trigger: "reward-response-arrived",
      config: fixtureRunnerConfig(),
      nobleExpAdd: 0,
    }),
    "completed reward after archive identity appeared",
  );

  assert.equal(completed.finalReason, "server-ended");
  assert.deepEqual(requests, [
    TEAM_ORDER_IFACES.takeOrder,
    TEAM_ORDER_IFACES.submitOrder,
    TEAM_ORDER_IFACES.refreshOrder,
    TEAM_ORDER_IFACES.recvRwd,
  ]);
  assert.equal(archive.commit.length, 1);
  assert.equal(archive.commit[0].initial.trigger, "resident-order");
  assert.equal(archive.commit[0].initial.initialOrderNum, 1);
  assert.deepEqual(
    archive.commit[0].events.map(({ action, status }) => [action, status]),
    [
      ["accept", "success"],
      ["submit", "success"],
      ["inventory-shortage", "failure"],
      ["refresh", "success"],
      ["settle", "pending"],
      ["settle", "success"],
    ],
  );
});

test("archive events survive when the same challenge upgrades from cTime to startTime", async () => {
  const archiveFixture = createRecordingOneShotArchive();
  const requests = [];
  let settleReward;
  const cTime = "2026-07-28T01:48:07.633Z";
  const startTime = "2026-07-28T01:48:08.000Z";
  const { runner, archive, archiveIdentities } = createFixtureRunner({
    archiveFixture,
    request: async (iface) => {
      requests.push(iface);
      if (iface === TEAM_ORDER_IFACES.takeOrder) {
        return response(syncWithTeam({
          status: 2,
          orderNum: 1,
          flowerId: 23_001,
          cTime,
        }, { 23_001: 15 }));
      }
      if (iface === TEAM_ORDER_IFACES.submitOrder) {
        return response(syncWithTeam({
          status: 2,
          orderNum: 2,
          flowerId: 23_002,
          cTime,
        }, { 23_002: 0 }));
      }
      if (iface === TEAM_ORDER_IFACES.refreshOrder) {
        return response(syncWithTeam({
          status: 3,
          orderNum: 2,
          flowerId: 23_003,
          cTime,
          rwd: { 2: 310_135, 11: 222_930 },
        }));
      }
      assert.equal(iface, TEAM_ORDER_IFACES.recvRwd);
      return await new Promise((resolve) => {
        settleReward = resolve;
      });
    },
  });

  const pending = await settleWithin(
    runner.handle(syncWithTeam({ status: 1 }), {
      trigger: "resident-order",
      config: fixtureRunnerConfig(),
      nobleExpAdd: 0,
    }),
    "pending reward with fallback archive identity",
  );
  assert.equal(pending.finalReason, "settlement-pending");
  assert.equal(archive.commit.length, 0);
  assert.equal(archiveIdentities.length, 1);
  assert.equal(archiveIdentities[0].startTime, cTime);

  settleReward(response(syncWithTeam({ status: 0 })));
  await Promise.resolve();
  await Promise.resolve();
  const completed = await settleWithin(
    runner.handle(syncWithTeam({
      status: 3,
      orderNum: 2,
      flowerId: 23_003,
      startTime,
      cTime,
      rwd: { 2: 310_135, 11: 222_930 },
    }), {
      trigger: "reward-response-arrived",
      config: fixtureRunnerConfig(),
      nobleExpAdd: 0,
    }),
    "completed reward after archive identity upgrade",
  );

  assert.equal(completed.finalReason, "server-ended");
  assert.equal(archiveIdentities.length, 1);
  assert.equal(archive.commit.length, 1);
  assert.equal(archive.commit[0].initial.trigger, "resident-order");
  assert.equal(archive.commit[0].initial.initialOrderNum, 1);
  assert.deepEqual(
    archive.commit[0].events.map(({ action, status }) => [action, status]),
    [
      ["accept", "success"],
      ["submit", "success"],
      ["inventory-shortage", "failure"],
      ["refresh", "success"],
      ["settle", "pending"],
      ["settle", "success"],
    ],
  );
});

test("authoritative terminal sync finalizes a pending reward request without waiting or retrying", async () => {
  const archiveFixture = createRecordingOneShotArchive();
  const requests = [];
  let settleReward;
  const { runner, archive } = createFixtureRunner({
    archiveFixture,
    request: async (iface) => {
      requests.push(iface);
      assert.equal(iface, TEAM_ORDER_IFACES.recvRwd);
      return await new Promise((resolve) => {
        settleReward = resolve;
      });
    },
  });
  const challenge = activeOrder({ status: 3, rwd: { 11: 75 } });

  const pending = await settleWithin(
    runner.handle(challenge, {
      trigger: "reward-pending",
      config: fixtureRunnerConfig(),
    }),
    "pending reward before authoritative sync",
  );
  assert.equal(pending.finalReason, "settlement-pending");

  const completed = await settleWithin(
    runner.handle(syncWithTeam({ status: 0 }), {
      trigger: "authoritative-terminal-sync",
      config: fixtureRunnerConfig(),
    }),
    "terminal sync finalization",
  );

  assert.equal(completed.finalReason, "server-ended");
  assert.equal(requests.length, 1);
  assert.equal(archive.commit.length, 1);
  assert.deepEqual(
    archive.commit[0].events.map(({ action, status, reason }) => [
      action,
      status,
      reason ?? null,
    ]),
    [
      ["settle", "pending", "request-pending"],
      ["settle", "success", "truth-confirmed"],
    ],
  );

  settleReward(response(syncWithTeam({ status: 0 })));
  await Promise.resolve();
  const idle = await runner.handle(syncWithTeam({ status: 0 }), {
    trigger: "late-reward-response",
    config: fixtureRunnerConfig(),
  });
  assert.equal(idle.finalReason, "idle");
  assert.equal(requests.length, 1);
});

test("requestStop aborts a never-settling request and lets handle plus flush finish", async () => {
  const clock = { epochMs: 10_000, monotonicMs: 0, sleeps: [] };
  let notifyStarted;
  let releaseFirstPoll;
  const started = new Promise((resolve) => {
    notifyStarted = resolve;
  });
  const firstPoll = new Promise((resolve) => {
    releaseFirstPoll = resolve;
  });
  let requestCount = 0;
  let requestSignal = null;
  let sleepCount = 0;
  const { runner } = createFixtureRunner({
    clock,
    request: async (_iface, _args, _label, options) => {
      requestCount += 1;
      requestSignal = options?.signal || null;
      notifyStarted();
      return await new Promise(() => {});
    },
    sleep: async (milliseconds) => {
      clock.sleeps.push(milliseconds);
      clock.monotonicMs += milliseconds;
      sleepCount += 1;
      if (sleepCount === 1) await firstPoll;
    },
  });

  const handling = runner.handle(activeOrder(), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });
  await started;
  runner.requestStop("manual-stop");
  releaseFirstPoll();
  const [result] = await Promise.all([
    settleWithin(handling, "stopped never-settling request"),
    settleWithin(runner.flush(), "flush after requestStop"),
  ]);

  assert.equal(result.finalReason, "manual-stop");
  assert.equal(requestCount, 1);
  assert.equal(requestSignal?.aborted, true);
});

test("a truth refresh interrupted by WebSocket close remains in doubt without a client timeout", async () => {
  let requestCount = 0;
  let refreshCount = 0;
  const { runner } = createFixtureRunner({
    request: async () => {
      requestCount += 1;
      throw Object.assign(new Error("socket timeout"), { code: "ETIMEDOUT" });
    },
    refreshTruth: async () => {
      refreshCount += 1;
      throw new Error("WS closed while waiting for gs.usr.lazySync");
    },
  });

  const result = await runner.handle(activeOrder(), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });
  await runner.flush();

  assert.equal(result.finalReason, "result-in-doubt");
  assert.equal(requestCount, 1);
  assert.equal(refreshCount, 1);
});

