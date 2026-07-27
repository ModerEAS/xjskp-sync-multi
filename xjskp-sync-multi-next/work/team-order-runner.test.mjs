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

function createFixtureRunner({
  useProductionArchiveClock = false,
  ...overrides
} = {}) {
  const clock = overrides.clock || {
    epochMs: 10_000,
    monotonicMs: 0,
    sleeps: [],
  };
  const archiveClock = overrides.archiveClock || {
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
    ...(!useProductionArchiveClock ? {
      archiveMonotonicMs: () => archiveClock.monotonicMs,
    } : {}),
    archiveSleep: async (milliseconds) => {
      archiveClock.sleeps.push(milliseconds);
      archiveClock.monotonicMs += milliseconds;
      await new Promise((resolve) => setImmediate(resolve));
    },
    signal: null,
    shouldStop: async () => null,
    ...overrides,
  });
  return {
    runner,
    clock,
    archiveClock,
    archive: archiveFixture.calls,
    archiveIdentities,
  };
}

function activeOrder({
  status = 2,
  startTime = 10_000,
  activeTime = startTime + 125,
  orderNum = 1,
  flowerId = 23_001,
  bag = { 23_001: 15 },
  ...orderFields
} = {}) {
  return syncWithTeam(
    {
      status,
      startTime,
      activeTime,
      orderNum,
      flowerId,
      ...orderFields,
    },
    bag,
  );
}

async function settleWithin(promise, label, timeoutMs = 250) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Timed out waiting for ${label}`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function withTempDir(prefix, run) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  try {
    return await run(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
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
  const fixture = createFixtureRunner({
    request: async (iface, args) => {
      requests.push({ iface, args });
      return response(syncWithTeam({
        status: 0,
        startTime: 8_000,
        activeTime: 8_125,
      }));
    },
  });

  const result = await fixture.runner.handle(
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
    fixture.archive.append.filter((event) => event.action === "restore").length,
    1,
  );
  assert.equal(fixture.archiveIdentities[0].startTime, 8_000);
  assert.equal(fixture.archiveIdentities[0].activeTime, 8_125);
});

test("stored restore without confirmed server times never creates an empty-time archive", async () => {
  const fixture = createFixtureRunner({
    request: async () => response(syncWithTeam({ status: 0 })),
  });

  const result = await fixture.runner.handle(syncWithTeam({
    status: 0,
    storedOrders: [{ npcId: 1, expireTime: 20_000 }],
  }), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });

  assert.equal(result.finalReason, "server-ended");
  assert.deepEqual(fixture.archiveIdentities, []);
  assert.equal(fixture.archive.start.length, 0);
  assert.equal(fixture.archive.finish.length, 0);
  assert.equal(fixture.archive.flush, 0);
});

test("stored restore buffers its action until truth refresh confirms stable server times", async () => {
  const fixture = createFixtureRunner({
    request: async () => ({ value: null, dsName: null, errMsg: null }),
    refreshTruth: async () => activeOrder({
      startTime: 9_000,
      activeTime: 9_125,
    }),
  });

  const result = await fixture.runner.handle(syncWithTeam({
    status: 0,
    storedOrders: [{ npcId: 1, expireTime: 20_000 }],
  }), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });

  assert.equal(result.finalReason, "request-timeout-resynced");
  assert.equal(fixture.archiveIdentities[0].startTime, 9_000);
  assert.equal(
    fixture.archive.append.filter((event) => event.action === "restore").length,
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

test("status 1 waits for stable server identity before archiving the accepted challenge", async () => {
  const fixture = createFixtureRunner({
    request: async () => response(activeOrder({
      startTime: 20_000,
      activeTime: 20_125,
    })),
  });

  const result = await fixture.runner.handle(syncWithTeam({ status: 1 }), {
    trigger: "resident-order",
    config: fixtureRunnerConfig(),
  });

  assert.equal(result.finalReason, "request-timeout-resynced");
  assert.deepEqual(fixture.archiveIdentities, [{
    profileId: "p1",
    uid: "u1",
    startTime: 20_000,
    activeTime: 20_125,
    createdTime: null,
    trigger: "resident-order",
  }]);
  assert.equal(fixture.archive.start.length, 1);
  assert.equal(fixture.archive.append[0].action, "accept");
});

test("status 1 without stable server identity never creates an empty-time archive", async () => {
  const fixture = createFixtureRunner({
    request: async () => response(syncWithTeam({ status: 1 })),
  });

  const result = await fixture.runner.handle(syncWithTeam({ status: 1 }), {
    trigger: "resident-order",
    config: fixtureRunnerConfig(),
  });

  assert.equal(result.finalReason, "accept-unconfirmed");
  assert.deepEqual(fixture.archiveIdentities, []);
  assert.equal(fixture.archive.start.length, 0);
  assert.equal(fixture.archive.finish.length, 0);
  assert.equal(fixture.archive.flush, 0);
});

test("status 1 buffers accept until truth refresh confirms stable server times", async () => {
  const fixture = createFixtureRunner({
    request: async () => ({ value: null, dsName: null, errMsg: null }),
    refreshTruth: async () => activeOrder({
      startTime: 21_000,
      activeTime: 21_125,
    }),
  });

  const result = await fixture.runner.handle(syncWithTeam({ status: 1 }), {
    trigger: "resident-order",
    config: fixtureRunnerConfig(),
  });

  assert.equal(result.finalReason, "request-timeout-resynced");
  assert.equal(fixture.archiveIdentities[0].startTime, 21_000);
  assert.equal(
    fixture.archive.append.filter((event) => event.action === "accept").length,
    1,
  );
});

test("separate status 1 challenges derive different archives from confirmed server times", async () => {
  const identities = [];
  for (const [startTime, activeTime] of [[20_000, 20_125], [30_000, 30_125]]) {
    const fixture = createFixtureRunner({
      request: async () => response(activeOrder({
        status: 3,
        startTime,
        activeTime,
      })),
    });
    await fixture.runner.handle(syncWithTeam({ status: 1 }), {
      trigger: "resident-order",
      config: fixtureRunnerConfig(),
    });
    identities.push(fixture.archiveIdentities[0]);
  }

  assert.notDeepEqual(identities[0], identities[1]);
  assert.deepEqual(
    identities.map((identity) => [identity.startTime, identity.activeTime]),
    [[20_000, 20_125], [30_000, 30_125]],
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
      return response(syncWithTeam({
        status: 1,
        startTime: 7_000,
        activeTime: 7_125,
      }));
    },
  });

  const result = await runner.handle(syncWithTeam({
    status: 1,
    startTime: 7_000,
    activeTime: 7_125,
  }), {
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

test("experience guard stores at most once across handles for the same challenge", async () => {
  const requests = [];
  const pendingChallenge = syncWithTeam({
    status: 1,
    startTime: 7_000,
    activeTime: 7_125,
  });
  const { runner } = createFixtureRunner({
    createArchive: () => null,
    getExperienceGuard: () => ({
      blocked: true,
      reasonText: "experience threshold",
    }),
    request: async (iface, args) => {
      requests.push({ iface, args });
      return response(pendingChallenge);
    },
  });

  const first = await runner.handle(pendingChallenge, {
    trigger: "resident-order",
    config: fixtureRunnerConfig(),
  });
  const second = await runner.handle(pendingChallenge, {
    trigger: "ordinary-order",
    config: fixtureRunnerConfig(),
  });

  assert.equal(first.finalReason, "experience-guard");
  assert.equal(second.finalReason, "experience-guard");
  assert.deepEqual(requests, [{
    iface: TEAM_ORDER_IFACES.storeOrder,
    args: {},
  }]);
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
  assert.equal(result.finalReason, "server-ended");
  assert.equal(result.syncValue.orderTeamTot.orderTeam.status, 0);
});

test("status 3 treats already-received errors as idempotent only after one truth refresh", async () => {
  for (const errMsg of ["already received", "奖励已领取"]) {
    let requestCount = 0;
    let refreshCount = 0;
    const { runner } = createFixtureRunner({
      request: async () => {
        requestCount += 1;
        return { value: null, dsName: "ORDER_DONE", errMsg };
      },
      refreshTruth: async () => {
        refreshCount += 1;
        return syncWithTeam({ status: 0 });
      },
    });

    const result = await runner.handle(syncWithTeam({ status: 3 }), {
      trigger: "startup",
      config: fixtureRunnerConfig(),
    });

    assert.equal(requestCount, 1);
    assert.equal(refreshCount, 1);
    assert.equal(result.finalReason, "server-ended");
  }
});

test("status 3 keeps unknown and already-received settlement unconfirmed when truth remains pending", async () => {
  for (const mode of ["unknown", "already-received"]) {
    let requestCount = 0;
    let refreshCount = 0;
    const { runner } = createFixtureRunner({
      request: async () => {
        requestCount += 1;
        return mode === "unknown"
          ? { value: null, dsName: null, errMsg: null }
          : { value: null, dsName: "ORDER_DONE", errMsg: "already received" };
      },
      refreshTruth: async () => {
        refreshCount += 1;
        return syncWithTeam({ status: 3 });
      },
    });

    const result = await runner.handle(syncWithTeam({ status: 3 }), {
      trigger: "startup",
      config: fixtureRunnerConfig(),
    });

    assert.equal(requestCount, 1);
    assert.equal(refreshCount, 1);
    assert.equal(
      result.finalReason,
      mode === "unknown" ? "settlement-unconfirmed" : "server-rejected",
    );
  }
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

test("unchanged submit response refreshes truth and never locally increments orderNum", async () => {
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
  });

  const result = await runner.handle(unchanged, {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });

  assert.equal(requestCount, 1);
  assert.equal(refreshCount, 1);
  assert.equal(result.submittedCount, 0);
  assert.equal(result.syncValue.orderTeamTot.orderTeam.orderNum, 1);
  assert.equal(result.finalReason, "request-timeout-resynced");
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

test("a never-settling request hard-times out, aborts, quarantines, and never overlaps truth refresh", async () => {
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
    "never-settling request hard timeout",
  );
  await settleWithin(fixture.runner.flush(), "flush after hard timeout");

  assert.equal(first.finalReason, "hard-timeout");
  assert.equal(requestCount, 1);
  assert.equal(refreshCount, 0);
  assert.equal(requestSignal?.aborted, true);

  const quarantined = await settleWithin(
    fixture.runner.handle(syncWithTeam({ status: 1 }), {
      trigger: "resident-order",
      config: fixtureRunnerConfig(),
    }),
    "quarantined follow-up",
  );
  assert.equal(quarantined.finalReason, "transport-in-doubt");
  assert.equal(requestCount, 1);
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
  assert.equal(requestCount, 2);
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

test("a never-settling truth refresh hard-times out inside the shared transport lane", async () => {
  const clock = { epochMs: 10_000, monotonicMs: 0, sleeps: [] };
  let settleRefresh;
  let requestCount = 0;
  let refreshCount = 0;
  let refreshSignal = null;
  const { runner } = createFixtureRunner({
    clock,
    request: async () => {
      requestCount += 1;
      throw Object.assign(new Error("socket timeout"), { code: "ETIMEDOUT" });
    },
    refreshTruth: async (_syncValue, _label, options) => {
      refreshCount += 1;
      refreshSignal = options?.signal || null;
      return await new Promise((resolve) => {
        settleRefresh = resolve;
      });
    },
  });

  const result = await settleWithin(
    runner.handle(activeOrder(), {
      trigger: "startup",
      config: fixtureRunnerConfig(),
    }),
    "never-settling truth refresh hard timeout",
  );
  await settleWithin(runner.flush(), "flush after truth refresh timeout");

  assert.equal(result.finalReason, "hard-timeout");
  assert.equal(requestCount, 1);
  assert.equal(refreshCount, 1);
  assert.equal(refreshSignal?.aborted, true);

  const quarantined = await runner.handle(syncWithTeam({ status: 3 }), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });
  assert.equal(quarantined.finalReason, "transport-in-doubt");
  assert.equal(requestCount, 1);
  assert.equal(refreshCount, 1);

  settleRefresh(syncWithTeam({ status: 0 }));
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

test("server deadline is converted once to monotonic time and wall-clock rollback cannot extend it", async () => {
  const clock = { epochMs: 10_000, monotonicMs: 0, sleeps: [] };
  let wallClockMs = 10_000;
  let requestCount = 0;
  const { runner } = createFixtureRunner({
    clock,
    nowMs: () => wallClockMs,
    request: async () => {
      requestCount += 1;
      clock.monotonicMs = 48_500;
      wallClockMs = 0;
      return response(activeOrder({
        startTime: 30_000,
        orderNum: 2,
        flowerId: 23_002,
        bag: { 23_002: 15 },
      }));
    },
  });

  const result = await runner.handle(activeOrder({ startTime: 10_000 }), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });

  assert.equal(requestCount, 1);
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
        remainingNum: even ? 0 : 1,
      }));
    },
  });

  const result = await runner.handle(activeOrder({
    bag: { 23_001: 15, 23_002: 15 },
    remainingNum: 0,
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

  const result = await runner.handle(syncWithTeam({
    status: 99,
    startTime: 6_000,
    activeTime: 6_125,
  }), {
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

  const result = await runner.handle(syncWithTeam({
    status: 1,
    startTime: 5_000,
    activeTime: 5_125,
  }), {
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

test("archive finish and flush failures never block completed business", async () => {
  for (const failedMethod of ["finish", "flush"]) {
    const archiveFixture = createRecordingArchive({
      [failedMethod]: async () => {
        throw new Error(`${failedMethod} failed`);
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

    const result = await runner.handle(syncWithTeam({
      status: 1,
      startTime: 5_000,
      activeTime: 5_125,
    }), {
      trigger: "startup",
      config: fixtureRunnerConfig(),
    });

    assert.equal(requestCount, 1, failedMethod);
    assert.equal(result.handled, true, failedMethod);
    assert.equal(result.finalReason, "server-ended", failedMethod);
    assert.equal(archive.start.length, 1, failedMethod);
    assert.ok(archive.append.length >= 1, failedMethod);
    assert.equal(archive.finish.length, 1, failedMethod);
    assert.equal(archive.flush, 1, failedMethod);
  }
});

test("production archive deadline ignores a backward-moving Date.now clock", async () => {
  const oldNow = Date.now;
  let dateNowCalls = 0;
  Date.now = () => {
    dateNowCalls += 1;
    return 10_000 - (dateNowCalls * 1_000);
  };

  try {
    const { runner, archive } = createFixtureRunner({
      useProductionArchiveClock: true,
      request: async () => response(syncWithTeam({ status: 0 })),
    });

    const result = await runner.handle(syncWithTeam({
      status: 1,
      startTime: 5_000,
      activeTime: 5_125,
    }), {
      trigger: "startup",
      config: fixtureRunnerConfig(),
    });

    assert.equal(result.finalReason, "server-ended");
    assert.equal(archive.start.length, 1);
    assert.equal(archive.finish.length, 1);
    assert.equal(archive.flush, 1);
    assert.equal(dateNowCalls, 0);
  } finally {
    Date.now = oldNow;
  }
});

test("archive start or append pending cannot consume the final submit window", async () => {
  async function runScenario(pendingMethod = null) {
    let activeArchiveCalls = 0;
    let maximumActiveArchiveCalls = 0;
    let rejectPending;
    const pending = new Promise((_, reject) => {
      rejectPending = reject;
    });
    const archiveFixture = createRecordingArchive(
      Object.fromEntries(
        ["start", "append", "finish", "flush"].map((method) => [
          method,
          async () => {
            activeArchiveCalls += 1;
            maximumActiveArchiveCalls = Math.max(
              maximumActiveArchiveCalls,
              activeArchiveCalls,
            );
            try {
              if (method === pendingMethod) await pending;
            } finally {
              activeArchiveCalls -= 1;
            }
          },
        ]),
      ),
    );
    const requests = [];
    const fixture = createFixtureRunner({
      archiveFixture,
      clock: { epochMs: 47_500, monotonicMs: 0, sleeps: [] },
      request: async (iface, args) => {
        requests.push({ iface, args });
        return response(syncWithTeam({ status: 0 }));
      },
    });

    const result = await settleWithin(
      fixture.runner.handle(activeOrder({
        startTime: 0,
        activeTime: 125,
      }), {
        trigger: "startup",
        config: fixtureRunnerConfig(),
      }),
      `business with ${pendingMethod || "normal"} archive`,
    );
    await settleWithin(
      fixture.runner.flush(),
      `flush with ${pendingMethod || "normal"} archive`,
    );

    if (pendingMethod) {
      rejectPending(new Error(`late ${pendingMethod} rejection`));
      await new Promise((resolve) => setImmediate(resolve));
    }

    return {
      result,
      requests,
      archiveCalls: archiveFixture.calls,
      maximumActiveArchiveCalls,
      activeArchiveCalls,
    };
  }

  const normal = await runScenario();
  const pendingStart = await runScenario("start");
  const pendingAppend = await runScenario("append");
  const expectedRequest = [{
    iface: TEAM_ORDER_IFACES.submitOrder,
    args: {},
  }];

  assert.deepEqual(normal.requests, expectedRequest);
  assert.equal(normal.result.finalReason, "server-ended");
  assert.equal(normal.archiveCalls.finish.length, 1);
  assert.equal(normal.archiveCalls.flush, 1);

  for (const pending of [pendingStart, pendingAppend]) {
    assert.deepEqual(pending.requests, normal.requests);
    assert.equal(pending.result.finalReason, normal.result.finalReason);
    assert.equal(pending.maximumActiveArchiveCalls, 1);
    assert.equal(pending.activeArchiveCalls, 0);
  }
});

for (const pendingMethod of ["start", "append", "finish", "flush"]) {
  test(`a never-settling archive ${pendingMethod} call is bounded and quarantines later archive calls`, async () => {
    let activeArchiveCalls = 0;
    let maximumActiveArchiveCalls = 0;
    const overrides = {};
    for (const method of ["start", "append", "finish", "flush"]) {
      overrides[method] = async () => {
        activeArchiveCalls += 1;
        maximumActiveArchiveCalls = Math.max(
          maximumActiveArchiveCalls,
          activeArchiveCalls,
        );
        if (method === pendingMethod) {
          return await new Promise(() => {});
        }
        activeArchiveCalls -= 1;
      };
    }
    const archiveFixture = createRecordingArchive(overrides);
    let requestCount = 0;
    const fixture = createFixtureRunner({
      archiveFixture,
      request: async () => {
        requestCount += 1;
        return response(syncWithTeam({ status: 0 }));
      },
    });

    const result = await settleWithin(
      fixture.runner.handle(syncWithTeam({
        status: 1,
        startTime: 5_000,
        activeTime: 5_125,
      }), {
        trigger: "startup",
        config: fixtureRunnerConfig(),
      }),
      `pending archive ${pendingMethod}`,
    );
    await settleWithin(
      fixture.runner.flush(),
      `flush after pending archive ${pendingMethod}`,
    );

    const expectedCalls = {
      start: { start: 1, append: 0, finish: 0, flush: 0 },
      append: { start: 1, append: 1, finish: 0, flush: 0 },
      finish: { start: 1, append: 1, finish: 1, flush: 0 },
      flush: { start: 1, append: 1, finish: 1, flush: 1 },
    }[pendingMethod];
    assert.equal(requestCount, 1);
    assert.equal(result.finalReason, "server-ended");
    assert.equal(archiveFixture.calls.start.length, expectedCalls.start);
    assert.equal(archiveFixture.calls.append.length, expectedCalls.append);
    assert.equal(archiveFixture.calls.finish.length, expectedCalls.finish);
    assert.equal(archiveFixture.calls.flush, expectedCalls.flush);
    assert.equal(maximumActiveArchiveCalls, 1);
  });
}

test("a transient archive start failure retries and persists buffered events through the real Task 3 archive", async () => {
  await withTempDir("team-order-runner-start-retry-", async (statusDir) => {
    let failNextJsonRename = true;
    let jsonRenameAttempts = 0;
    const identity = {
      profileId: "p1",
      uid: "u1",
      startTime: 5_000,
      activeTime: 5_125,
    };
    const runId = createTeamOrderRunId(identity);
    const jsonPath = path.join(statusDir, "team-orders", `${runId}.json`);
    const fileSystem = {
      ...fs,
      async rename(fromPath, toPath) {
        if (toPath.endsWith(".json")) {
          jsonRenameAttempts += 1;
          if (failNextJsonRename) {
            failNextJsonRename = false;
            throw Object.assign(new Error("simulated transient start failure"), {
              code: "EBUSY",
            });
          }
        }
        return fs.rename(fromPath, toPath);
      },
    };
    const clock = { epochMs: 10_000, monotonicMs: 0, sleeps: [] };
    const archiveClock = { monotonicMs: 0, sleeps: [] };
    const { runner } = createFixtureRunner({
      clock,
      archiveClock,
      createArchive(archiveIdentity) {
        return createTeamOrderArchive({
          statusDir,
          ...archiveIdentity,
          label: "测试账号",
          serverIdx: 1,
          runId: createTeamOrderRunId(archiveIdentity),
          fileSystem,
        });
      },
      request: async () => response(syncWithTeam({ status: 0 })),
      sleep: async (milliseconds) => {
        clock.sleeps.push(milliseconds);
        clock.monotonicMs += milliseconds;
        await new Promise((resolve) => setTimeout(resolve, 1));
      },
      archiveSleep: async (milliseconds) => {
        archiveClock.sleeps.push(milliseconds);
        archiveClock.monotonicMs += 1;
        await new Promise((resolve) => setTimeout(resolve, 1));
      },
    });

    const result = await runner.handle(syncWithTeam({
      status: 1,
      ...identity,
    }), {
      trigger: "startup",
      config: fixtureRunnerConfig(),
    });
    await runner.flush();

    assert.ok(jsonRenameAttempts >= 2);
    const ledger = JSON.parse(await fs.readFile(jsonPath, "utf8"));
    assert.deepEqual(
      ledger.events.map(({ action }) => action),
      ["accept"],
    );
    assert.equal(ledger.finalStatus, "completed");
    assert.equal(ledger.stopReason, "server-ended");
    assert.equal(result.finalReason, "server-ended");
  });
});

test("blank and invalid server times never create an archive identity", async () => {
  const invalidTimes = [
    null,
    undefined,
    "",
    "   ",
    Number.NaN,
    new Date(Number.NaN),
    "not-a-server-time",
  ];
  for (const invalidTime of invalidTimes) {
    for (const order of [
      { status: 99, startTime: invalidTime, activeTime: 1_000 },
      { status: 99, startTime: 1_000, activeTime: invalidTime },
    ]) {
      const fixture = createFixtureRunner();
      await fixture.runner.handle(syncWithTeam(order), {
        trigger: "startup",
        config: fixtureRunnerConfig(),
      });
      assert.deepEqual(
        fixture.archiveIdentities,
        [],
        `unexpected archive identity for ${String(invalidTime)}`,
      );
    }
  }
});

test("zero, Date, ISO, second, and millisecond server times remain valid archive identity values", async () => {
  const validTimePairs = [
    [0, 0],
    [new Date("2026-07-24T00:00:00.000Z"), new Date("2026-07-24T00:00:01.000Z")],
    ["2026-07-24T00:00:00.000Z", "2026-07-24T00:00:01.000Z"],
    [1_721_779_200, 1_721_779_201],
    [1_721_779_200_000, 1_721_779_201_000],
  ];
  for (const [startTime, activeTime] of validTimePairs) {
    const fixture = createFixtureRunner();
    await fixture.runner.handle(syncWithTeam({
      status: 99,
      startTime,
      activeTime,
    }), {
      trigger: "startup",
      config: fixtureRunnerConfig(),
    });
    assert.equal(fixture.archiveIdentities.length, 1);
    assert.equal(fixture.archiveIdentities[0].startTime, startTime);
    assert.equal(fixture.archiveIdentities[0].activeTime, activeTime);
  }
});

test("sparse submit response with only a bag delta requires truth refresh before another mutation", async () => {
  const requests = [];
  let refreshCount = 0;
  const { runner } = createFixtureRunner({
    createArchive: () => null,
    request: async (iface) => {
      requests.push(iface);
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
  });

  const result = await runner.handle(activeOrder(), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });

  assert.deepEqual(requests, [TEAM_ORDER_IFACES.submitOrder]);
  assert.equal(refreshCount, 1);
  assert.equal(result.finalReason, "request-timeout-resynced");
  assert.equal(result.syncValue.orderTeamTot.orderTeam.orderNum, 2);
});

test("sparse refresh response with only a bag delta requires truth refresh before another mutation", async () => {
  const requests = [];
  let refreshCount = 0;
  const { runner } = createFixtureRunner({
    createArchive: () => null,
    request: async (iface) => {
      requests.push(iface);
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
  });

  const result = await runner.handle(activeOrder({ bag: {} }), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });

  assert.deepEqual(requests, [TEAM_ORDER_IFACES.refreshOrder]);
  assert.equal(refreshCount, 1);
  assert.equal(result.finalReason, "request-timeout-resynced");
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

test("cross-handle identical-state budget stops after eight unchanged truth refreshes", async () => {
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
  for (let index = 0; index < TEAM_ORDER_LIMITS.maxSameState; index += 1) {
    result = await runner.handle(activeOrder(), {
      trigger: `checkpoint-${index}`,
      config: fixtureRunnerConfig(),
    });
  }

  assert.equal(requestCount, TEAM_ORDER_LIMITS.maxSameState);
  assert.equal(result.finalReason, "same-state-limit");

  const afterLimit = await runner.handle(activeOrder(), {
    trigger: "checkpoint-after-limit",
    config: fixtureRunnerConfig(),
  });

  assert.equal(requestCount, TEAM_ORDER_LIMITS.maxSameState);
  assert.equal(afterLimit.finalReason, "same-state-limit");
});

test("no-time pending challenge keeps the same-state budget across handles", async () => {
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
  for (let index = 0; index <= TEAM_ORDER_LIMITS.maxSameState; index += 1) {
    result = await runner.handle(pendingChallenge, {
      trigger: `pending-checkpoint-${index}`,
      config: fixtureRunnerConfig(),
    });
  }

  assert.equal(requestCount, TEAM_ORDER_LIMITS.maxSameState);
  assert.equal(result.finalReason, "same-state-limit");
});

test("no-time stored challenge keeps the original hard deadline across handles", async () => {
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

  clock.monotonicMs = TEAM_ORDER_LIMITS.hardTimeoutMs;
  const second = await runner.handle(storedChallenge, {
    trigger: "stored-after-deadline",
    config: fixtureRunnerConfig(),
  });

  assert.equal(requestCount, 1);
  assert.equal(second.finalReason, "hard-timeout");
});

test("no-time stored restore stops after eight confirmed unchanged responses", async () => {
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
  for (let index = 0; index <= TEAM_ORDER_LIMITS.maxSameState; index += 1) {
    result = await runner.handle(storedChallenge, {
      trigger: `stored-checkpoint-${index}`,
      config: fixtureRunnerConfig(),
    });
  }

  assert.equal(requestCount, TEAM_ORDER_LIMITS.maxSameState);
  assert.equal(result.finalReason, "same-state-limit");
});

test("cross-handle hard timeout keeps the original monotonic deadline", async () => {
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
  clock.monotonicMs = TEAM_ORDER_LIMITS.hardTimeoutMs;
  const second = await runner.handle(first.syncValue, {
    trigger: "ordinary-order",
    config: fixtureRunnerConfig(),
  });

  assert.equal(requestCount, 1);
  assert.equal(second.finalReason, "hard-timeout");
});

test("result-in-doubt checks the original hard deadline before another truth refresh", async () => {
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

  clock.monotonicMs = TEAM_ORDER_LIMITS.hardTimeoutMs;
  const second = await runner.handle(activeOrder(), {
    trigger: "after-deadline",
    config: fixtureRunnerConfig(),
  });

  assert.equal(requestCount, 1);
  assert.equal(refreshCount, 1);
  assert.equal(second.finalReason, "hard-timeout");
});

test("exhausted result-in-doubt yields to a proven new stable challenge", async () => {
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

  clock.monotonicMs = TEAM_ORDER_LIMITS.hardTimeoutMs;
  const exhausted = await runner.handle(oldChallenge, {
    trigger: "old-timeout",
    config: fixtureRunnerConfig(),
  });
  assert.equal(exhausted.finalReason, "hard-timeout");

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

test("exhausted result-in-doubt yields to a genuine terminal input", async () => {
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

  clock.monotonicMs = TEAM_ORDER_LIMITS.hardTimeoutMs;
  const exhausted = await runner.handle(oldChallenge, {
    trigger: "old-timeout",
    config: fixtureRunnerConfig(),
  });
  assert.equal(exhausted.finalReason, "hard-timeout");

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

test("settlement stops after eight confirmed unchanged responses", async () => {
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
  for (let index = 0; index <= TEAM_ORDER_LIMITS.maxSameState; index += 1) {
    result = await runner.handle(settlementChallenge, {
      trigger: `settlement-checkpoint-${index}`,
      config: fixtureRunnerConfig(),
    });
  }

  assert.equal(requestCount, TEAM_ORDER_LIMITS.maxSameState);
  assert.equal(result.finalReason, "same-state-limit");
});

test("recoverable protected rejected and window-deferred handles keep the same-run archive unfinished", async () => {
  for (const mode of ["protected", "rejected", "window-deferred"]) {
    let phase = "first";
    const clock = {
      epochMs: mode === "window-deferred" ? 58_600 : 10_000,
      monotonicMs: 0,
      sleeps: [],
    };
    const fixture = createFixtureRunner({
      clock,
      getExperienceGuard: () => ({
        blocked: mode === "protected" && phase === "first",
        reasonText: "test protection",
      }),
      request: async (iface) => {
        if (phase === "first" && mode === "rejected") {
          return {
            value: null,
            dsName: "TEAM_REJECTED",
            errMsg: "team rejected",
          };
        }
        assert.equal(iface, TEAM_ORDER_IFACES.recvRwd);
        return response(syncWithTeam({ status: 0 }));
      },
    });
    const identity = {
      startTime: 10_000,
      activeTime: 10_125,
    };

    const first = await fixture.runner.handle(activeOrder(identity), {
      trigger: "startup",
      config: fixtureRunnerConfig(),
    });
    assert.equal(
      first.finalReason,
      {
        protected: "experience-guard",
        rejected: "server-rejected",
        "window-deferred": "server-window-ended",
      }[mode],
    );
    assert.equal(fixture.archive.finish.length, 0, mode);

    phase = "second";
    const second = await fixture.runner.handle(activeOrder({
      ...identity,
      status: 3,
      orderNum: 2,
      rwd: { gold: 88 },
    }), {
      trigger: "later-checkpoint",
      config: fixtureRunnerConfig(),
    });

    assert.equal(second.finalReason, "server-ended", mode);
    assert.equal(fixture.archive.finish.length, 1, mode);
    assert.equal(fixture.archive.finish[0].finalOrderNum, 2, mode);
    assert.deepEqual(fixture.archive.finish[0].reward, { gold: 88 }, mode);
  }
});

test("persisted recoverable ledger stays unfinished and later user stop becomes top-level user-stopped", async () => {
  await withTempDir("team-order-runner-recoverable-stop-", async (statusDir) => {
    const identity = {
      profileId: "p1",
      uid: "u1",
      startTime: 5_000,
      activeTime: 5_125,
    };
    const runId = createTeamOrderRunId(identity);
    let blocked = true;
    const { runner } = createFixtureRunner({
      useProductionArchiveClock: true,
      getExperienceGuard: () => ({
        blocked,
        reasonText: "test protection",
      }),
      createArchive(archiveIdentity) {
        return createTeamOrderArchive({
          statusDir,
          ...archiveIdentity,
          runId: createTeamOrderRunId(archiveIdentity),
          label: "测试账号",
          serverIdx: 1,
        });
      },
    });
    const syncValue = activeOrder({
      startTime: identity.startTime,
      activeTime: identity.activeTime,
    });

    const first = await runner.handle(syncValue, {
      trigger: "startup",
      config: fixtureRunnerConfig(),
    });
    await runner.flush();
    assert.equal(first.finalReason, "experience-guard");

    const jsonPath = path.join(statusDir, "team-orders", `${runId}.json`);
    const unfinished = JSON.parse(await fs.readFile(jsonPath, "utf8"));
    assert.equal(unfinished.finishedAt, null);
    assert.equal(unfinished.finalStatus, "running");

    blocked = false;
    runner.requestStop("user-stop");
    const stopped = await runner.handle(syncValue, {
      trigger: "stop",
      config: fixtureRunnerConfig(),
    });
    await runner.flush();

    assert.equal(stopped.finalReason, "user-stop");
    const ledger = JSON.parse(await fs.readFile(jsonPath, "utf8"));
    assert.ok(ledger.finishedAt);
    assert.equal(ledger.finalStatus, "user-stopped");
  });
});

test("next mutation waits for the preceding business event JSON append", async () => {
  let releaseAppend;
  let notifyAppendStarted;
  const appendStarted = new Promise((resolve) => {
    notifyAppendStarted = resolve;
  });
  const appendGate = new Promise((resolve) => {
    releaseAppend = resolve;
  });
  const archiveFixture = createRecordingArchive({
    append: async () => {
      notifyAppendStarted();
      await appendGate;
    },
  });
  let requestCount = 0;
  const { runner } = createFixtureRunner({
    archiveFixture,
    request: async () => {
      requestCount += 1;
      return requestCount === 1
        ? response(activeOrder({
            orderNum: 2,
            flowerId: 23_002,
            bag: { 23_002: 15 },
          }))
        : response(syncWithTeam({ status: 0 }));
    },
  });

  const handling = runner.handle(activeOrder(), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });
  await appendStarted;
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(requestCount, 1);

  releaseAppend();
  const result = await handling;
  assert.equal(requestCount, 2);
  assert.equal(result.finalReason, "server-ended");
});

test("persistent archive start failure is bounded and isolated before the next mutation", async () => {
  const archiveFixture = createRecordingArchive({
    start: async () => {
      throw new Error("disk start failed");
    },
  });
  const startAttemptsBeforeRequest = [];
  const { runner } = createFixtureRunner({
    archiveFixture,
    request: async () => {
      startAttemptsBeforeRequest.push(archiveFixture.calls.start.length);
      return startAttemptsBeforeRequest.length === 1
        ? response(activeOrder({
            orderNum: 2,
            flowerId: 23_002,
            bag: { 23_002: 15 },
          }))
        : response(syncWithTeam({ status: 0 }));
    },
  });

  const result = await runner.handle(activeOrder(), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });

  assert.equal(startAttemptsBeforeRequest.length, 2);
  assert.ok(startAttemptsBeforeRequest[1] >= 2);
  assert.deepEqual(result.archiveErrors, [{
    method: "start",
    kind: "error",
    message: "disk start failed",
  }]);
  assert.equal(result.finalReason, "server-ended");
});

test("archive append failure isolates the archive, records the path, and lets business continue", async () => {
  const archiveFixture = createRecordingArchive({
    append: async () => {
      throw new Error("disk append failed");
    },
  });
  let requestCount = 0;
  const { runner } = createFixtureRunner({
    archiveFixture,
    request: async () => {
      requestCount += 1;
      return requestCount === 1
        ? response(activeOrder({
            orderNum: 2,
            flowerId: 23_002,
            bag: { 23_002: 15 },
          }))
        : response(syncWithTeam({ status: 0 }));
    },
  });

  const result = await runner.handle(activeOrder(), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });

  assert.equal(requestCount, 2);
  assert.deepEqual(result.archiveErrors, [{
    method: "append",
    kind: "error",
    message: "disk append failed",
  }]);
});

test("archive append timeout uses the injected bound before isolating and continuing business", async () => {
  const archiveFixture = createRecordingArchive({
    append: async () => await new Promise(() => {}),
  });
  const requestArchiveTimes = [];
  const fixture = createFixtureRunner({
    archiveFixture,
    archiveCallTimeoutMs: 25,
    request: async () => {
      requestArchiveTimes.push(fixture.archiveClock.monotonicMs);
      return requestArchiveTimes.length === 1
        ? response(activeOrder({
            orderNum: 2,
            flowerId: 23_002,
            bag: { 23_002: 15 },
          }))
        : response(syncWithTeam({ status: 0 }));
    },
  });

  const result = await fixture.runner.handle(activeOrder(), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });

  assert.equal(requestArchiveTimes.length, 2);
  assert.ok(requestArchiveTimes[1] >= 25);
  assert.deepEqual(result.archiveErrors, [{
    method: "append",
    kind: "timeout",
    message: "archive append timed out after 25ms",
  }]);
});
