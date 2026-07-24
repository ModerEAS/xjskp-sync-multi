import assert from "node:assert/strict";
import test from "node:test";

import { mergeGameSync } from "./garden-state.mjs";
import {
  TEAM_ORDER_IFACES,
} from "./team-order-state.mjs";
import {
  createTeamOrderRunner,
  TEAM_ORDER_LIMITS,
} from "./team-order-runner.mjs";

function syncWithTeam(orderTeam, bag = {}) {
  return {
    orderTeamTot: { orderTeam },
    $usrTot: { data: { id: "u1", bag } },
  };
}

function response(value) {
  return { value, dsName: null, errMsg: null };
}

function fixtureRunnerConfig() {
  return {
    durationSeconds: 50,
    maxOrderNum: 160,
    refreshPerSecond: 4,
    orders: new Map(
      Array.from({ length: 160 }, (_, index) => [
        index + 1,
        { orderNum: index + 1, flowerNum: 15 },
      ]),
    ),
  };
}

function createRecordingArchive(overrides = {}) {
  const calls = {
    start: [],
    append: [],
    finish: [],
    flush: 0,
  };
  const archive = {
    async start(value) {
      calls.start.push(value);
      return overrides.start?.(value);
    },
    async append(value) {
      calls.append.push(value);
      return overrides.append?.(value);
    },
    async finish(value) {
      calls.finish.push(value);
      return overrides.finish?.(value);
    },
    async flush() {
      calls.flush += 1;
      return overrides.flush?.();
    },
  };
  return { archive, calls };
}

function createFixtureRunner(overrides = {}) {
  const clock = overrides.clock || {
    epochMs: 10_000,
    monotonicMs: 0,
    sleeps: [],
  };
  const archiveFixture =
    overrides.archiveFixture || createRecordingArchive();
  const archiveIdentities = [];
  const runner = createTeamOrderRunner({
    profileId: "p1",
    uid: "u1",
    request: async () => response({}),
    mergeSync: mergeGameSync,
    refreshTruth: async (syncValue) => syncValue,
    getExperienceGuard: () => ({ blocked: false, reasonText: null }),
    createArchive(identity) {
      archiveIdentities.push(identity);
      return archiveFixture.archive;
    },
    nowMs: () => clock.epochMs + clock.monotonicMs,
    monotonicMs: () => clock.monotonicMs,
    sleep: async (milliseconds) => {
      clock.sleeps.push(milliseconds);
      clock.monotonicMs += milliseconds;
    },
    signal: null,
    shouldStop: async () => null,
    ...overrides,
  });
  return {
    runner,
    clock,
    archive: archiveFixture.calls,
    archiveIdentities,
  };
}

function activeOrder({
  status = 2,
  startTime = 10_000,
  orderNum = 1,
  flowerId = 23_001,
  bag = { 23_001: 15 },
  ...orderFields
} = {}) {
  return syncWithTeam(
    {
      status,
      startTime,
      orderNum,
      flowerId,
      ...orderFields,
    },
    bag,
  );
}

test("exports the frozen deterministic safety limits", () => {
  assert.deepEqual(TEAM_ORDER_LIMITS, {
    safetyMarginMs: 1_500,
    hardTimeoutMs: 55_000,
    maxRequests: 400,
    maxSameState: 8,
  });
});

test("status 0 without a valid stored order sends no request", async () => {
  const requests = [];
  const { runner } = createFixtureRunner({
    request: async (...args) => {
      requests.push(args);
      return response({});
    },
  });

  const result = await runner.handle(
    syncWithTeam({
      status: 0,
      storedOrders: [
        { npcId: 1, expireTime: 9_999 },
        { npcId: 2, expireTime: null },
      ],
    }),
    { trigger: "startup", config: fixtureRunnerConfig() },
  );

  assert.deepEqual(requests, []);
  assert.equal(result.handled, false);
  assert.equal(result.actionCount, 0);
  assert.equal(result.finalReason, "idle");
});

test("status 0 restores only the earliest unexpired stored order", async () => {
  const requests = [];
  const { runner, archive } = createFixtureRunner({
    request: async (iface, args) => {
      requests.push({ iface, args });
      return response(syncWithTeam({ status: 0 }));
    },
  });

  const result = await runner.handle(
    syncWithTeam({
      status: 0,
      storedOrders: [
        { npcId: 3, expireTime: 9_000 },
        { npcId: 2, expireTime: 30_000 },
        { npcId: 1, expireTime: 20_000 },
      ],
    }),
    { trigger: "startup", config: fixtureRunnerConfig() },
  );

  assert.deepEqual(requests, [{
    iface: TEAM_ORDER_IFACES.takeStoredOrder,
    args: { npcId: 1 },
  }]);
  assert.equal(result.handled, true);
  assert.equal(result.actionCount, 1);
  assert.equal(
    archive.append.filter((event) => event.action === "restore").length,
    1,
  );
});

test("status 1 accepts only the free order and never emits a paid request", async () => {
  const requests = [];
  const { runner } = createFixtureRunner({
    request: async (iface, args) => {
      requests.push({ iface, args });
      return response(syncWithTeam({ status: 0 }));
    },
  });

  await runner.handle(syncWithTeam({ status: 1 }), {
    trigger: "resident-order",
    config: fixtureRunnerConfig(),
  });

  assert.deepEqual(requests, [{
    iface: TEAM_ORDER_IFACES.takeOrder,
    args: { isAgree: true, isCost: false },
  }]);
  assert.equal(requests.some((item) => item.args?.isCost === true), false);
  assert.equal(
    requests.some((item) => /buy|purchase/i.test(item.iface)),
    false,
  );
});

test("experience guard stores a pending free order once instead of accepting it", async () => {
  const requests = [];
  const { runner, archive } = createFixtureRunner({
    getExperienceGuard: () => ({
      blocked: true,
      reasonText: "experience threshold",
    }),
    request: async (iface, args) => {
      requests.push({ iface, args });
      return response(syncWithTeam({ status: 1 }));
    },
  });

  const result = await runner.handle(syncWithTeam({ status: 1 }), {
    trigger: "resident-order",
    config: fixtureRunnerConfig(),
  });

  assert.deepEqual(requests, [{
    iface: TEAM_ORDER_IFACES.storeOrder,
    args: {},
  }]);
  assert.equal(result.finalReason, "experience-guard");
  assert.equal(
    archive.append.filter((event) => event.action === "store").length,
    1,
  );
});

test("status 3 settles once and an unknown response is confirmed by refreshTruth", async () => {
  const requests = [];
  const refreshes = [];
  const { runner } = createFixtureRunner({
    request: async (iface, args) => {
      requests.push({ iface, args });
      return { value: null, dsName: null, errMsg: null };
    },
    refreshTruth: async (syncValue, label) => {
      refreshes.push({ syncValue, label });
      return syncWithTeam({ status: 0 });
    },
  });

  const result = await runner.handle(syncWithTeam({ status: 3 }), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });

  assert.deepEqual(requests, [{
    iface: TEAM_ORDER_IFACES.recvRwd,
    args: {},
  }]);
  assert.equal(refreshes.length, 1);
  assert.equal(result.actionCount, 1);
  assert.equal(result.finalReason, "request-timeout-resynced");
  assert.equal(result.syncValue.orderTeamTot.orderTeam.status, 0);
});

test("active challenge submits enough stock, refreshes shortage, and settles serially", async () => {
  const calls = [];
  let activeRequestCount = 0;
  let maximumActiveRequestCount = 0;
  const { runner } = createFixtureRunner({
    request: async (iface) => {
      activeRequestCount += 1;
      maximumActiveRequestCount = Math.max(
        maximumActiveRequestCount,
        activeRequestCount,
      );
      try {
        await Promise.resolve();
        calls.push(iface);
        if (iface === TEAM_ORDER_IFACES.submitOrder) {
          return response(activeOrder({
            orderNum: 2,
            flowerId: 23_002,
            bag: { 23_001: 0, 23_002: 0 },
          }));
        }
        if (iface === TEAM_ORDER_IFACES.refreshOrder) {
          return response(activeOrder({
            status: 3,
            orderNum: 2,
            flowerId: 23_003,
            bag: { 23_002: 0 },
          }));
        }
        return response(syncWithTeam({ status: 0 }));
      } finally {
        activeRequestCount -= 1;
      }
    },
  });

  const result = await runner.handle(activeOrder(), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });

  assert.deepEqual(calls, [
    TEAM_ORDER_IFACES.submitOrder,
    TEAM_ORDER_IFACES.refreshOrder,
    TEAM_ORDER_IFACES.recvRwd,
  ]);
  assert.equal(maximumActiveRequestCount, 1);
  assert.equal(result.submittedCount, 1);
  assert.equal(result.refreshedCount, 1);
});

test("submit success is response-driven and never locally increments orderNum", async () => {
  let requestCount = 0;
  const unchanged = activeOrder();
  const { runner } = createFixtureRunner({
    request: async () => {
      requestCount += 1;
      return response(unchanged);
    },
  });

  const result = await runner.handle(unchanged, {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });

  assert.equal(requestCount, TEAM_ORDER_LIMITS.maxSameState);
  assert.equal(result.submittedCount, 0);
  assert.equal(result.syncValue.orderTeamTot.orderTeam.orderNum, 1);
  assert.equal(result.finalReason, "same-state-limit");
});

test("a timed-out submit refreshes truth once and is never blindly retried", async () => {
  let requestCount = 0;
  let refreshCount = 0;
  const timeout = Object.assign(new Error("socket timeout original"), {
    code: "ETIMEDOUT",
    token: "must-not-be-copied",
  });
  const { runner, archive } = createFixtureRunner({
    request: async () => {
      requestCount += 1;
      throw timeout;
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

  assert.equal(requestCount, 1);
  assert.equal(refreshCount, 1);
  assert.equal(result.finalReason, "request-timeout-resynced");
  assert.equal(result.syncValue.orderTeamTot.orderTeam.orderNum, 2);
  const failure = archive.append.find((event) => event.action === "failure");
  assert.equal(failure.error.message, "socket timeout original");
  assert.equal(failure.error.code, "ETIMEDOUT");
  assert.equal(Object.hasOwn(failure.error, "token"), false);
  assert.equal(Object.hasOwn(failure.error, "stack"), false);
});

test("same runner handle calls share one in-flight promise and flush waits for it", async () => {
  let releaseRequest;
  let notifyStarted;
  const started = new Promise((resolve) => {
    notifyStarted = resolve;
  });
  const requestGate = new Promise((resolve) => {
    releaseRequest = resolve;
  });
  let requestCount = 0;
  const { runner } = createFixtureRunner({
    request: async () => {
      requestCount += 1;
      notifyStarted();
      await requestGate;
      return response(syncWithTeam({ status: 0 }));
    },
  });

  const first = runner.handle(syncWithTeam({ status: 1 }), {
    trigger: "first",
    config: fixtureRunnerConfig(),
  });
  const second = runner.handle(syncWithTeam({ status: 3 }), {
    trigger: "second",
    config: fixtureRunnerConfig(),
  });
  assert.equal(first, second);
  await started;

  let flushFinished = false;
  const flushing = runner.flush().then(() => {
    flushFinished = true;
  });
  await Promise.resolve();
  assert.equal(flushFinished, false);

  releaseRequest();
  await Promise.all([first, flushing]);
  assert.equal(requestCount, 1);
  assert.equal(flushFinished, true);
});

test("requestStop prevents the next request after the current response", async () => {
  let releaseRequest;
  let notifyStarted;
  const started = new Promise((resolve) => {
    notifyStarted = resolve;
  });
  const requestGate = new Promise((resolve) => {
    releaseRequest = resolve;
  });
  let requestCount = 0;
  const { runner, archive } = createFixtureRunner({
    request: async () => {
      requestCount += 1;
      notifyStarted();
      await requestGate;
      return response(activeOrder({
        orderNum: 2,
        flowerId: 23_002,
        bag: { 23_002: 15 },
      }));
    },
  });

  const handling = runner.handle(activeOrder(), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });
  await started;
  runner.requestStop("manual-stop");
  releaseRequest();
  const result = await handling;

  assert.equal(requestCount, 1);
  assert.equal(result.finalReason, "manual-stop");
  assert.equal(
    archive.append.filter((event) => event.action === "stop").length,
    1,
  );
});

test("an already aborted signal prevents every request and archives the stop", async () => {
  const controller = new AbortController();
  controller.abort();
  let requestCount = 0;
  const { runner, archive } = createFixtureRunner({
    signal: controller.signal,
    request: async () => {
      requestCount += 1;
      return response({});
    },
  });

  const result = await runner.handle(activeOrder(), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });

  assert.equal(requestCount, 0);
  assert.equal(result.finalReason, "aborted");
  assert.equal(archive.append.at(-1).action, "stop");
});

test("shouldStop is checked immediately before an action", async () => {
  let stopChecks = 0;
  let requestCount = 0;
  const { runner } = createFixtureRunner({
    shouldStop: async () => {
      stopChecks += 1;
      return { reason: "stop-file" };
    },
    request: async () => {
      requestCount += 1;
      return response({});
    },
  });

  const result = await runner.handle(activeOrder(), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });

  assert.ok(stopChecks >= 1);
  assert.equal(requestCount, 0);
  assert.equal(result.finalReason, "stop-file");
});

test("server deadline safety margin stops requests before the 50 second edge", async () => {
  let requestCount = 0;
  const { runner } = createFixtureRunner({
    clock: { epochMs: 49_500, monotonicMs: 0, sleeps: [] },
    request: async () => {
      requestCount += 1;
      return response({});
    },
  });

  const result = await runner.handle(activeOrder({ startTime: 1_000 }), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });

  assert.equal(requestCount, 0);
  assert.equal(result.finalReason, "server-window-ended");
});

test("55 second monotonic hard timeout stops an otherwise changing challenge", async () => {
  const clock = { epochMs: 10_000, monotonicMs: 0, sleeps: [] };
  let requestCount = 0;
  const { runner } = createFixtureRunner({
    clock,
    request: async () => {
      requestCount += 1;
      clock.monotonicMs += TEAM_ORDER_LIMITS.hardTimeoutMs;
      return response(activeOrder({
        startTime: 1_000_000,
        flowerId: 23_002,
        bag: { 23_002: 15 },
      }));
    },
  });

  const result = await runner.handle(
    activeOrder({ startTime: 1_000_000 }),
    { trigger: "startup", config: fixtureRunnerConfig() },
  );

  assert.equal(requestCount, 1);
  assert.equal(result.finalReason, "hard-timeout");
});

test("the 160th order can complete but an active order beyond 160 stops", async () => {
  let requestCount = 0;
  const { runner } = createFixtureRunner({
    request: async () => {
      requestCount += 1;
      return response(activeOrder({
        orderNum: 161,
        flowerId: 23_002,
        bag: { 23_002: 15 },
      }));
    },
  });

  const result = await runner.handle(activeOrder({
    orderNum: 160,
    bag: { 23_001: 15 },
  }), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });

  assert.equal(requestCount, 1);
  assert.equal(result.submittedCount, 1);
  assert.equal(result.finalReason, "order-max-reached");
});

test("rolling limiter delays the fifth refresh but never overlaps requests", async () => {
  const refreshTimes = [];
  let refreshCount = 0;
  let activeRequests = 0;
  let maximumActiveRequests = 0;
  const fixture = createFixtureRunner({
    request: async (iface) => {
      activeRequests += 1;
      maximumActiveRequests = Math.max(maximumActiveRequests, activeRequests);
      try {
        if (iface === TEAM_ORDER_IFACES.refreshOrder) {
          refreshCount += 1;
          refreshTimes.push(fixture.clock.monotonicMs);
          if (refreshCount === 5) {
            return response(activeOrder({
              status: 3,
              flowerId: 23_006,
              bag: {},
            }));
          }
          return response(activeOrder({
            flowerId: 23_001 + refreshCount,
            bag: {},
          }));
        }
        return response(syncWithTeam({ status: 0 }));
      } finally {
        activeRequests -= 1;
      }
    },
  });

  const result = await fixture.runner.handle(activeOrder({ bag: {} }), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });

  assert.deepEqual(refreshTimes.slice(0, 4), [0, 0, 0, 0]);
  assert.ok(refreshTimes[4] >= 1_000);
  assert.deepEqual(fixture.clock.sleeps, [1_000]);
  assert.equal(maximumActiveRequests, 1);
  assert.equal(result.refreshedCount, 5);
});

test("submit requests are response-driven and are not throttled to four per second", async () => {
  const submitTimes = [];
  const fixture = createFixtureRunner({
    request: async (iface) => {
      if (iface === TEAM_ORDER_IFACES.submitOrder) {
        submitTimes.push(fixture.clock.monotonicMs);
        const nextOrderNum = submitTimes.length + 1;
        if (submitTimes.length === 5) {
          return response(activeOrder({
            status: 3,
            orderNum: 5,
          }));
        }
        return response(activeOrder({
          orderNum: nextOrderNum,
        }));
      }
      return response(syncWithTeam({ status: 0 }));
    },
  });

  const result = await fixture.runner.handle(activeOrder(), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });

  assert.deepEqual(submitTimes, [0, 0, 0, 0, 0]);
  assert.deepEqual(fixture.clock.sleeps, []);
  assert.equal(result.submittedCount, 5);
});

test("request limit stops after exactly 400 serial requests", async () => {
  let requestCount = 0;
  const { runner } = createFixtureRunner({
    request: async () => {
      requestCount += 1;
      const even = requestCount % 2 === 0;
      return response(activeOrder({
        flowerId: even ? 23_001 : 23_002,
        bag: { 23_001: 15, 23_002: 15 },
      }));
    },
  });

  const result = await runner.handle(activeOrder({
    bag: { 23_001: 15, 23_002: 15 },
  }), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });

  assert.equal(requestCount, TEAM_ORDER_LIMITS.maxRequests);
  assert.equal(result.finalReason, "request-limit");
});

test("unknown status degrades only this feature and records a failure", async () => {
  let requestCount = 0;
  const { runner, archive } = createFixtureRunner({
    request: async () => {
      requestCount += 1;
      return response({});
    },
  });

  const result = await runner.handle(syncWithTeam({ status: 99 }), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });

  assert.equal(requestCount, 0);
  assert.equal(result.finalReason, "unknown-status");
  assert.equal(archive.append.at(-1).action, "failure");
});

test("experience guard prevents active submit and pending reward without retry", async () => {
  let requestCount = 0;
  for (const syncValue of [activeOrder(), syncWithTeam({ status: 3 })]) {
    const { runner } = createFixtureRunner({
      getExperienceGuard: () => ({
        blocked: true,
        reasonText: "experience threshold",
      }),
      request: async () => {
        requestCount += 1;
        return response({});
      },
    });
    const result = await runner.handle(syncValue, {
      trigger: "startup",
      config: fixtureRunnerConfig(),
    });
    assert.equal(result.finalReason, "experience-guard");
  }
  assert.equal(requestCount, 0);
});

test("archive receives each business event and always finishes then flushes", async () => {
  let submitCount = 0;
  const { runner, archive } = createFixtureRunner({
    request: async (iface) => {
      if (iface === TEAM_ORDER_IFACES.takeOrder) {
        return response(activeOrder());
      }
      if (iface === TEAM_ORDER_IFACES.submitOrder) {
        submitCount += 1;
        return response(activeOrder({
          orderNum: 2,
          flowerId: 23_002,
          bag: { 23_002: 0 },
        }));
      }
      if (iface === TEAM_ORDER_IFACES.refreshOrder) {
        return response(activeOrder({
          status: 3,
          orderNum: 2,
          flowerId: 23_003,
          bag: {},
        }));
      }
      return response(syncWithTeam({ status: 0 }));
    },
  });

  const result = await runner.handle(syncWithTeam({ status: 1 }), {
    trigger: "resident-order",
    config: fixtureRunnerConfig(),
  });

  assert.equal(submitCount, 1);
  assert.deepEqual(
    archive.append.map((event) => event.action),
    ["accept", "submit", "inventory-shortage", "refresh", "settle"],
  );
  assert.equal(archive.start.length, 1);
  assert.equal(archive.finish.length, 1);
  assert.equal(archive.flush, 1);
  assert.equal(archive.finish[0].finalOrderNum, 2);
  assert.equal(result.actionCount, 4);
  assert.deepEqual(result.capability, { ready: true });
});

test("archive start, append, finish, and flush failures never block business", async () => {
  const archiveFixture = createRecordingArchive({
    start: async () => {
      throw new Error("start failed");
    },
    append: async () => {
      throw new Error("append failed");
    },
    finish: async () => {
      throw new Error("finish failed");
    },
    flush: async () => {
      throw new Error("flush failed");
    },
  });
  let requestCount = 0;
  const { runner, archive } = createFixtureRunner({
    archiveFixture,
    request: async () => {
      requestCount += 1;
      return response(syncWithTeam({ status: 0 }));
    },
  });

  const result = await runner.handle(syncWithTeam({ status: 1 }), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });

  assert.equal(requestCount, 1);
  assert.equal(result.handled, true);
  assert.equal(archive.start.length, 1);
  assert.ok(archive.append.length >= 1);
  assert.equal(archive.finish.length, 1);
  assert.equal(archive.flush, 1);
});
