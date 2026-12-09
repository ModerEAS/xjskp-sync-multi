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

test("the client-compatible runner keeps submitting until the real 50 second edge", async () => {
  const requests = [];
  const { runner } = createFixtureRunner({
    clock: { epochMs: 49_500, monotonicMs: 0, sleeps: [] },
    request: async (iface) => {
      requests.push(iface);
      return iface === TEAM_ORDER_IFACES.submitOrder
        ? response(activeOrder({
            status: 3,
            startTime: 1_000,
            orderNum: 2,
            bag: { 23_001: 0 },
          }))
        : response(syncWithTeam({ status: 0 }));
    },
  });

  const result = await runner.handle(activeOrder({ startTime: 1_000 }), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });

  assert.deepEqual(requests, [
    TEAM_ORDER_IFACES.submitOrder,
    TEAM_ORDER_IFACES.recvRwd,
  ]);
  assert.equal(result.finalReason, "server-ended");
});

test("runner publishes account-scoped live status in memory and clears it after final archive", async () => {
  const liveStatuses = [];
  const { runner } = createFixtureRunner({
    onStatus(status) {
      liveStatuses.push(status);
    },
    request: async (iface) => (
      iface === TEAM_ORDER_IFACES.submitOrder
        ? response(activeOrder({
            status: 3,
            orderNum: 2,
            flowerId: 23_002,
            bag: { 23_002: 0 },
          }))
        : response(syncWithTeam({ status: 0 }))
    ),
  });

  const result = await runner.handle(activeOrder(), {
    trigger: "resident-order-submitted",
    config: fixtureRunnerConfig(),
  });

  assert.equal(result.finalReason, "server-ended");
  const active = liveStatuses.find((status) => (
    status?.active === true
    && status.submittedCount === 1
  ));
  assert.deepEqual({
    profileId: active?.profileId,
    uid: active?.uid,
    serverOrderNum: active?.serverOrderNum,
    completedOrderCount: active?.completedOrderCount,
    flowerId: active?.flowerId,
    need: active?.need,
    submittedCount: active?.submittedCount,
    refreshedCount: active?.refreshedCount,
    errorCount: active?.errorCount,
  }, {
    profileId: "p1",
    uid: "u1",
    serverOrderNum: 2,
    completedOrderCount: 1,
    flowerId: 23_002,
    need: 15,
    submittedCount: 1,
    refreshedCount: 0,
    errorCount: 0,
  });
  assert.equal(liveStatuses.at(-1), null);
});

test("inventory shortage increments refresh telemetry without becoming an error", async () => {
  const liveStatuses = [];
  const { runner } = createFixtureRunner({
    archiveFixture: createRecordingOneShotArchive(),
    onStatus(status) {
      liveStatuses.push(status);
    },
    request: async (iface) => (
      iface === TEAM_ORDER_IFACES.refreshOrder
        ? response(activeOrder({
            status: 3,
            orderNum: 1,
            flowerId: 23_002,
            bag: { 23_002: 0 },
          }))
        : response(syncWithTeam({ status: 0 }))
    ),
  });

  const result = await runner.handle(activeOrder({
    bag: { 23_001: 0 },
  }), {
    trigger: "inventory-shortage",
    config: fixtureRunnerConfig(),
  });

  assert.equal(result.finalReason, "server-ended");
  const refreshed = liveStatuses.find((status) => (
    status?.active === true
    && status.refreshedCount === 1
  ));
  assert.deepEqual({
    refreshedCount: refreshed?.refreshedCount,
    inventoryShortageCount: refreshed?.inventoryShortageCount,
    errorCount: refreshed?.errorCount,
    lastError: refreshed?.lastError,
  }, {
    refreshedCount: 1,
    inventoryShortageCount: 1,
    errorCount: 0,
    lastError: null,
  });
});

test("runner does not report zero completed orders when the server order number is unknown", async () => {
  const liveStatuses = [];
  const { runner } = createFixtureRunner({
    onStatus(status) {
      liveStatuses.push(status);
    },
    request: async () => response(syncWithTeam({ status: 0 })),
  });

  await runner.handle(activeOrder({
    status: 1,
    orderNum: null,
  }), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });

  const active = liveStatuses.find((status) => status?.active === true);
  assert.equal(active?.serverOrderNum, null);
  assert.equal(active?.completedOrderCount, null);
});

test("server deadline is converted once to monotonic time and wall-clock rollback cannot extend it", async () => {
  const clock = { epochMs: 10_000, monotonicMs: 0, sleeps: [] };
  let wallClockMs = 10_000;
  let requestCount = 0;
  const { runner } = createFixtureRunner({
    clock,
    nowMs: () => wallClockMs,
    request: async (iface) => {
      requestCount += 1;
      if (iface === TEAM_ORDER_IFACES.recvRwd) {
        return response(syncWithTeam({ status: 0 }));
      }
      clock.monotonicMs = 50_000;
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

  assert.equal(requestCount, 2);
  assert.equal(result.finalReason, "server-ended");
});

test("elapsed time beyond 55 seconds does not stop a challenge before its server deadline", async () => {
  const clock = { epochMs: 10_000, monotonicMs: 0, sleeps: [] };
  let requestCount = 0;
  const { runner } = createFixtureRunner({
    clock,
    request: async () => {
      requestCount += 1;
      if (requestCount === 1) {
        clock.monotonicMs += 55_000;
        return response(activeOrder({
          startTime: 1_000_000,
          orderNum: 2,
          flowerId: 23_002,
          bag: { 23_002: 15 },
        }));
      }
      return response(syncWithTeam({ status: 0 }));
    },
  });

  const result = await runner.handle(
    activeOrder({ startTime: 1_000_000 }),
    { trigger: "startup", config: fixtureRunnerConfig() },
  );

  assert.equal(requestCount, 2);
  assert.equal(result.finalReason, "server-ended");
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

test("active team submit and pending reward ignore ordinary experience guard", async () => {
  let requestCount = 0;
  let guardChecks = 0;
  for (const syncValue of [activeOrder(), syncWithTeam({ status: 3 })]) {
    const { runner } = createFixtureRunner({
      getExperienceGuard: () => {
        guardChecks += 1;
        return {
          blocked: true,
          reasonText: "experience threshold",
        };
      },
      request: async () => {
        requestCount += 1;
        return response(syncWithTeam({ status: 0 }));
      },
    });
    const result = await runner.handle(syncValue, {
      trigger: "startup",
      config: fixtureRunnerConfig(),
    });
    assert.notEqual(result.finalReason, "experience-guard");
  }
  assert.equal(requestCount, 2);
  assert.equal(guardChecks, 0);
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
  assert.equal(
    archive.append.find((event) => event.action === "submit")?.flowerConsumed,
    15,
  );
  assert.equal(archive.start.length, 1);
  assert.equal(archive.finish.length, 1);
  assert.equal(archive.flush, 1);
  assert.equal(archive.finish[0].finalOrderNum, 2);
  assert.equal(result.actionCount, 4);
  assert.deepEqual(result.capability, { ready: true });
});

test("submit and reward settlement follow the real UI interaction delays", async () => {
  const requests = [];
  const { runner, clock } = createFixtureRunner({
    uiTimings: TEAM_ORDER_UI_TIMINGS,
    request: async (iface) => {
      requests.push(iface);
      if (iface === TEAM_ORDER_IFACES.submitOrder) {
        return response(activeOrder({
          status: 3,
          orderNum: 2,
          bag: { 23_001: 0 },
        }));
      }
      assert.equal(iface, TEAM_ORDER_IFACES.recvRwd);
      return response(syncWithTeam({ status: 0 }));
    },
  });

  const result = await runner.handle(activeOrder(), {
    trigger: "ui-timing",
    config: fixtureRunnerConfig(),
  });

  assert.equal(result.finalReason, "server-ended");
  assert.deepEqual(requests, [
    TEAM_ORDER_IFACES.submitOrder,
    TEAM_ORDER_IFACES.recvRwd,
  ]);
  assert.deepEqual(clock.sleeps, [200, 300, 1_300]);
});

