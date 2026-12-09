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

test("sparse submit response reselects the next mutation from refreshed truth", async () => {
  const requests = [];
  const requestTimes = [];
  let refreshCount = 0;
  const fixture = createFixtureRunner({
    createArchive: () => null,
    request: async (iface) => {
      requests.push(iface);
      requestTimes.push(fixture.clock.monotonicMs);
      if (requests.length === 1) {
        return response({
          orderTeamTot: { orderTeam: {} },
          $usrTot: { data: { bag: { 23_001: 0 } } },
        });
      }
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
    uiTimings: {
      dialogReadyMs: 0,
      nextActionMs: 300,
      rewardReadyMs: 0,
    },
  });

  const result = await fixture.runner.handle(activeOrder(), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });

  assert.deepEqual(requests, [
    TEAM_ORDER_IFACES.submitOrder,
    TEAM_ORDER_IFACES.refreshOrder,
  ]);
  assert.deepEqual(requestTimes, [0, 300]);
  assert.equal(refreshCount, 1);
  assert.equal(result.finalReason, "server-ended");
  assert.equal(result.syncValue.orderTeamTot.orderTeam.orderNum, 2);
});

test("truth-confirmed sparse submit archives success without a timeout failure", async () => {
  const archiveFixture = createRecordingOneShotArchive();
  const { runner, archive } = createFixtureRunner({
    archiveFixture,
    request: async (iface) => {
      assert.equal(iface, TEAM_ORDER_IFACES.submitOrder);
      return response({
        orderTeamTot: { orderTeam: {} },
        $usrTot: { data: { bag: { 23_001: 0 } } },
      });
    },
    refreshTruth: async () => syncWithTeam({ status: 0 }),
    uiTimings: {
      dialogReadyMs: 0,
      nextActionMs: 0,
      rewardReadyMs: 0,
    },
  });

  const result = await runner.handle(activeOrder(), {
    trigger: "sparse-submit-telemetry",
    config: fixtureRunnerConfig(),
  });

  const events = archive.commit[0].events;
  assert.equal(result.finalReason, "server-ended");
  assert.equal(result.submittedCount, 1);
  assert.deepEqual(
    events
      .filter((event) => event.action === "submit")
      .map(({ status, reason = null }) => ({ status, reason })),
    [{ status: "success", reason: "truth-confirmed" }],
  );
  assert.equal(events.some((event) => event.action === "failure"), false);
});

test("sparse refresh response reselects the next mutation from refreshed truth", async () => {
  const requests = [];
  const requestTimes = [];
  let refreshCount = 0;
  const fixture = createFixtureRunner({
    createArchive: () => null,
    request: async (iface) => {
      requests.push(iface);
      requestTimes.push(fixture.clock.monotonicMs);
      if (requests.length === 1) {
        return response({
          orderTeamTot: { orderTeam: {} },
          $usrTot: { data: { bag: { 23_001: 1 } } },
        });
      }
      return response(syncWithTeam({ status: 0 }));
    },
    refreshTruth: async () => {
      refreshCount += 1;
      return activeOrder({
        orderNum: 1,
        flowerId: 23_002,
        bag: { 23_002: 0 },
      });
    },
    uiTimings: {
      dialogReadyMs: 0,
      nextActionMs: 300,
      rewardReadyMs: 0,
    },
  });

  const result = await fixture.runner.handle(activeOrder({ bag: {} }), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });

  assert.deepEqual(requests, [
    TEAM_ORDER_IFACES.refreshOrder,
    TEAM_ORDER_IFACES.refreshOrder,
  ]);
  assert.deepEqual(requestTimes, [0, 300]);
  assert.equal(refreshCount, 1);
  assert.equal(result.finalReason, "server-ended");
  assert.equal(result.syncValue.orderTeamTot.orderTeam.flowerId, 23_002);
});

test("cross-handle refresh limiter keeps at most four refreshes in one rolling second", async () => {
  const refreshTimes = [];
  const fixture = createFixtureRunner({
    createArchive: () => null,
    request: async (iface) => {
      assert.equal(iface, TEAM_ORDER_IFACES.refreshOrder);
      refreshTimes.push(fixture.clock.monotonicMs);
      return { value: null, dsName: null, errMsg: null };
    },
    refreshTruth: async () => activeOrder({ bag: {} }),
  });

  for (let index = 0; index < 5; index += 1) {
    const result = await fixture.runner.handle(activeOrder({ bag: {} }), {
      trigger: `checkpoint-${index}`,
      config: fixtureRunnerConfig(),
    });
    assert.equal(result.finalReason, "request-timeout-resynced");
  }

  assert.deepEqual(refreshTimes.slice(0, 4), [0, 0, 0, 0]);
  assert.ok(refreshTimes[4] >= 1_000);
});

test("cross-handle request budget stops the same challenge at 400 total mutations", async () => {
  let requestCount = 0;
  let mutationsThisHandle = 0;
  const { runner } = createFixtureRunner({
    createArchive: () => null,
    request: async () => {
      requestCount += 1;
      mutationsThisHandle += 1;
      return response(activeOrder({
        orderNum: 2,
        flowerId: 23_002,
        bag: { 23_002: 15 },
      }));
    },
    shouldStop: async () => (
      mutationsThisHandle > 0 ? { reason: "checkpoint-deferred" } : null
    ),
  });

  let result = null;
  for (let index = 0; index <= TEAM_ORDER_LIMITS.maxRequests; index += 1) {
    mutationsThisHandle = 0;
    result = await runner.handle(activeOrder(), {
      trigger: `checkpoint-${index}`,
      config: fixtureRunnerConfig(),
    });
  }

  assert.equal(requestCount, TEAM_ORDER_LIMITS.maxRequests);
  assert.equal(result.finalReason, "request-limit");
});

test("cross-handle unknown-result budget stops after eight unchanged truth refreshes", async () => {
  let requestCount = 0;
  const { runner } = createFixtureRunner({
    createArchive: () => null,
    request: async () => {
      requestCount += 1;
      throw Object.assign(new Error("result unknown"), {
        code: "ETIMEDOUT",
      });
    },
    refreshTruth: async () => activeOrder(),
  });

  let result = null;
  for (let index = 0; index < TEAM_ORDER_LIMITS.maxUnknownState; index += 1) {
    result = await runner.handle(activeOrder(), {
      trigger: `checkpoint-${index}`,
      config: fixtureRunnerConfig(),
    });
  }

  assert.equal(requestCount, TEAM_ORDER_LIMITS.maxUnknownState);
  assert.equal(result.finalReason, "unknown-state-limit");

  const afterLimit = await runner.handle(activeOrder(), {
    trigger: "checkpoint-after-limit",
    config: fixtureRunnerConfig(),
  });

  assert.equal(requestCount, TEAM_ORDER_LIMITS.maxUnknownState);
  assert.equal(afterLimit.finalReason, "unknown-state-limit");
});

test("confirmed unchanged pending responses do not consume the unknown-result budget", async () => {
  let requestCount = 0;
  const pendingChallenge = syncWithTeam({ status: 1 });
  const { runner } = createFixtureRunner({
    createArchive: () => null,
    request: async () => {
      requestCount += 1;
      return response(pendingChallenge);
    },
  });

  let result = null;
  for (let index = 0; index <= TEAM_ORDER_LIMITS.maxUnknownState; index += 1) {
    result = await runner.handle(pendingChallenge, {
      trigger: `pending-checkpoint-${index}`,
      config: fixtureRunnerConfig(),
    });
  }

  assert.equal(requestCount, TEAM_ORDER_LIMITS.maxUnknownState + 1);
  assert.equal(result.finalReason, "accept-unconfirmed");
});

test("no-time stored challenge is not stopped by an invented elapsed-time deadline", async () => {
  const clock = { epochMs: 10_000, monotonicMs: 0, sleeps: [] };
  let requestCount = 0;
  const storedChallenge = syncWithTeam({
    status: 0,
    storedOrders: [{ npcId: 999, expireTime: 120_000 }],
  });
  const { runner } = createFixtureRunner({
    clock,
    createArchive: () => null,
    request: async () => {
      requestCount += 1;
      return response(storedChallenge);
    },
  });

  const first = await runner.handle(storedChallenge, {
    trigger: "stored-startup",
    config: fixtureRunnerConfig(),
  });
  assert.equal(first.finalReason, "server-ended");

  clock.monotonicMs = 55_000;
  const second = await runner.handle(storedChallenge, {
    trigger: "stored-after-deadline",
    config: fixtureRunnerConfig(),
  });

  assert.equal(requestCount, 2);
  assert.equal(second.finalReason, "server-ended");
});

test("confirmed unchanged stored restores do not consume the unknown-result budget", async () => {
  let requestCount = 0;
  const storedChallenge = syncWithTeam({
    status: 0,
    storedOrders: [{ npcId: 999, expireTime: 120_000 }],
  });
  const { runner } = createFixtureRunner({
    createArchive: () => null,
    request: async () => {
      requestCount += 1;
      return response(storedChallenge);
    },
  });

  let result = null;
  for (let index = 0; index <= TEAM_ORDER_LIMITS.maxUnknownState; index += 1) {
    result = await runner.handle(storedChallenge, {
      trigger: `stored-checkpoint-${index}`,
      config: fixtureRunnerConfig(),
    });
  }

  assert.equal(requestCount, TEAM_ORDER_LIMITS.maxUnknownState + 1);
  assert.equal(result.finalReason, "server-ended");
});

test("cross-handle challenge continues after 55 seconds when the server deadline is still open", async () => {
  const clock = { epochMs: 10_000, monotonicMs: 0, sleeps: [] };
  let requestCount = 0;
  let mutationsThisHandle = 0;
  const { runner } = createFixtureRunner({
    clock,
    createArchive: () => null,
    request: async () => {
      requestCount += 1;
      mutationsThisHandle += 1;
      if (requestCount === 1) {
        return response(activeOrder({
          startTime: 1_000_000,
          orderNum: 2,
          flowerId: 23_002,
          bag: { 23_002: 15 },
        }));
      }
      return response(syncWithTeam({ status: 0 }));
    },
    shouldStop: async () => (
      mutationsThisHandle > 0 ? { reason: "checkpoint-deferred" } : null
    ),
  });

  const first = await runner.handle(activeOrder({ startTime: 1_000_000 }), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });
  assert.equal(first.finalReason, "checkpoint-deferred");

  mutationsThisHandle = 0;
  clock.monotonicMs = 55_000;
  const second = await runner.handle(first.syncValue, {
    trigger: "ordinary-order",
    config: fixtureRunnerConfig(),
  });

  assert.equal(requestCount, 2);
  assert.equal(second.finalReason, "checkpoint-deferred");
});

test("result-in-doubt retries truth refresh after 55 seconds without inventing a terminal timeout", async () => {
  const clock = { epochMs: 10_000, monotonicMs: 0, sleeps: [] };
  let requestCount = 0;
  let refreshCount = 0;
  const timeout = Object.assign(new Error("submit result unknown"), {
    code: "ETIMEDOUT",
  });
  const { runner } = createFixtureRunner({
    clock,
    createArchive: () => null,
    request: async () => {
      requestCount += 1;
      throw timeout;
    },
    refreshTruth: async () => {
      refreshCount += 1;
      throw Object.assign(new Error("truth unavailable"), {
        code: "ETIMEDOUT",
      });
    },
  });

  const first = await runner.handle(activeOrder(), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });
  assert.equal(first.finalReason, "result-in-doubt");

  clock.monotonicMs = 55_000;
  const second = await runner.handle(activeOrder(), {
    trigger: "after-deadline",
    config: fixtureRunnerConfig(),
  });

  assert.equal(requestCount, 1);
  assert.equal(refreshCount, 2);
  assert.equal(second.finalReason, "result-in-doubt");
});

test("unresolved result-in-doubt yields to a proven new stable challenge", async () => {
  const clock = { epochMs: 10_000, monotonicMs: 0, sleeps: [] };
  let requestCount = 0;
  let refreshCount = 0;
  const timeout = Object.assign(new Error("submit result unknown"), {
    code: "ETIMEDOUT",
  });
  const { runner } = createFixtureRunner({
    clock,
    createArchive: () => null,
    request: async () => {
      requestCount += 1;
      if (requestCount === 1) throw timeout;
      return response(syncWithTeam({ status: 0 }));
    },
    refreshTruth: async () => {
      refreshCount += 1;
      throw Object.assign(new Error("truth unavailable"), {
        code: "ETIMEDOUT",
      });
    },
  });

  const oldChallenge = activeOrder({
    startTime: 10_000,
    activeTime: 10_125,
  });
  const first = await runner.handle(oldChallenge, {
    trigger: "old-startup",
    config: fixtureRunnerConfig(),
  });
  assert.equal(first.finalReason, "result-in-doubt");

  const newChallenge = activeOrder({
    startTime: 2_000_000,
    activeTime: 2_000_125,
  });
  const recovered = await runner.handle(newChallenge, {
    trigger: "new-challenge",
    config: fixtureRunnerConfig(),
  });

  assert.equal(recovered.finalReason, "server-ended");
  assert.equal(requestCount, 2);
  assert.equal(refreshCount, 1);
});

test("unresolved result-in-doubt yields to a genuine terminal input", async () => {
  const clock = { epochMs: 10_000, monotonicMs: 0, sleeps: [] };
  let requestCount = 0;
  let refreshCount = 0;
  const timeout = Object.assign(new Error("submit result unknown"), {
    code: "ETIMEDOUT",
  });
  const { runner } = createFixtureRunner({
    clock,
    createArchive: () => null,
    request: async () => {
      requestCount += 1;
      throw timeout;
    },
    refreshTruth: async () => {
      refreshCount += 1;
      throw Object.assign(new Error("truth unavailable"), {
        code: "ETIMEDOUT",
      });
    },
  });

  const oldChallenge = activeOrder();
  const first = await runner.handle(oldChallenge, {
    trigger: "old-startup",
    config: fixtureRunnerConfig(),
  });
  assert.equal(first.finalReason, "result-in-doubt");

  const terminal = await runner.handle(syncWithTeam({ status: 0 }), {
    trigger: "terminal",
    config: fixtureRunnerConfig(),
  });

  assert.equal(terminal.handled, false);
  assert.equal(terminal.finalReason, "idle");
  assert.equal(requestCount, 1);
  assert.equal(refreshCount, 1);
});

test("failed truth refresh keeps the challenge in doubt until a later truth refresh succeeds", async () => {
  let requestCount = 0;
  let refreshCount = 0;
  const timeout = Object.assign(new Error("submit result unknown"), {
    code: "ETIMEDOUT",
  });
  const { runner } = createFixtureRunner({
    createArchive: () => null,
    request: async () => {
      requestCount += 1;
      if (requestCount === 1) throw timeout;
      return response(syncWithTeam({ status: 0 }));
    },
    refreshTruth: async () => {
      refreshCount += 1;
      if (refreshCount <= 2) {
        throw Object.assign(new Error("truth unavailable"), {
          code: "ETIMEDOUT",
        });
      }
      return activeOrder({
        orderNum: 2,
        flowerId: 23_002,
        bag: { 23_002: 15 },
      });
    },
  });

  const first = await runner.handle(activeOrder(), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });
  assert.equal(first.finalReason, "result-in-doubt");

  const second = await runner.handle(activeOrder(), {
    trigger: "special-order",
    config: fixtureRunnerConfig(),
  });
  assert.equal(second.finalReason, "result-in-doubt");
  assert.equal(requestCount, 1);
  assert.equal(refreshCount, 2);

  const third = await runner.handle(activeOrder(), {
    trigger: "ordinary-order",
    config: fixtureRunnerConfig(),
  });
  assert.equal(refreshCount, 3);
  assert.equal(requestCount, 2);
  assert.equal(third.finalReason, "server-ended");
});

test("result-in-doubt recovery reselects the next action from refreshed truth", async () => {
  const requests = [];
  let refreshCount = 0;
  const timeout = Object.assign(new Error("submit result unknown"), {
    code: "ETIMEDOUT",
  });
  const { runner } = createFixtureRunner({
    createArchive: () => null,
    request: async (iface, args) => {
      requests.push({ iface, args });
      if (requests.length === 1) throw timeout;
      return response(syncWithTeam({ status: 0 }));
    },
    refreshTruth: async () => {
      refreshCount += 1;
      if (refreshCount === 1) {
        throw Object.assign(new Error("truth unavailable"), {
          code: "ETIMEDOUT",
        });
      }
      return activeOrder({
        orderNum: 2,
        flowerId: 23_002,
        bag: { 23_002: 15 },
      });
    },
  });

  const first = await runner.handle(activeOrder(), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });
  assert.equal(first.finalReason, "result-in-doubt");

  const staleStoredInput = syncWithTeam({
    status: 0,
    storedOrders: [{ npcId: 999, expireTime: 120_000 }],
  });
  const second = await runner.handle(staleStoredInput, {
    trigger: "recovery",
    config: fixtureRunnerConfig(),
  });

  assert.equal(second.finalReason, "server-ended");
  assert.deepEqual(requests.map(({ iface }) => iface), [
    TEAM_ORDER_IFACES.submitOrder,
    TEAM_ORDER_IFACES.submitOrder,
  ]);
  assert.equal(
    requests.some(({ iface, args }) => (
      iface === TEAM_ORDER_IFACES.takeStoredOrder
      && args?.npcId === 999
    )),
    false,
  );
});

test("confirmed unchanged settlements do not consume the unknown-result budget", async () => {
  let requestCount = 0;
  const settlementChallenge = activeOrder({ status: 3 });
  const { runner } = createFixtureRunner({
    createArchive: () => null,
    request: async (iface) => {
      assert.equal(iface, TEAM_ORDER_IFACES.recvRwd);
      requestCount += 1;
      return response(settlementChallenge);
    },
  });

  let result = null;
  for (let index = 0; index <= TEAM_ORDER_LIMITS.maxUnknownState; index += 1) {
    result = await runner.handle(settlementChallenge, {
      trigger: `settlement-checkpoint-${index}`,
      config: fixtureRunnerConfig(),
    });
  }

  assert.equal(requestCount, TEAM_ORDER_LIMITS.maxUnknownState + 1);
  assert.equal(result.finalReason, "settlement-unconfirmed");
});

