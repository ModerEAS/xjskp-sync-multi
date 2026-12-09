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

test("exports the frozen deterministic safety limits", () => {
  assert.deepEqual(TEAM_ORDER_LIMITS, {
    safetyMarginMs: 0,
    maxRequests: 400,
    maxUnknownState: 8,
  });
  assert.deepEqual(TEAM_ORDER_UI_TIMINGS, {
    dialogReadyMs: 200,
    nextActionMs: 300,
    maxCompleteMs: 600,
    rewardReadyMs: 1_300,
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

test("a missing order object is the client's idle status and sends no request", async () => {
  const requests = [];
  const { runner } = createFixtureRunner({
    request: async (...args) => {
      requests.push(args);
      return response({});
    },
  });

  const result = await runner.handle(
    {
      orderTeamTot: {},
      $usrTot: { data: { bag: {} } },
    },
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
  let requestCount = 0;
  const fixture = createFixtureRunner({
    request: async () => {
      requestCount += 1;
      if (requestCount === 1) {
        return response(activeOrder({
          startTime: 20_000,
          activeTime: 20_125,
        }));
      }
      return { value: null, dsName: null, errMsg: null };
    },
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

test("an admitted team order ignores the legacy experience guard and completes", async () => {
  const requests = [];
  const { runner, archive } = createFixtureRunner({
    getExperienceGuard: () => ({
      blocked: true,
      reasonText: "experience threshold",
    }),
    request: async (iface, args) => {
      requests.push({ iface, args });
      if (iface === TEAM_ORDER_IFACES.takeOrder) {
        return response(activeOrder({
          status: 3,
          startTime: 7_000,
          activeTime: 7_125,
        }));
      }
      assert.equal(iface, TEAM_ORDER_IFACES.recvRwd);
      return response(syncWithTeam({ status: 0 }));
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

  assert.deepEqual(requests.map(({ iface }) => iface), [
    TEAM_ORDER_IFACES.takeOrder,
    TEAM_ORDER_IFACES.recvRwd,
  ]);
  assert.equal(result.finalReason, "server-ended");
  assert.equal(
    archive.append.filter((event) => event.action === "store").length,
    0,
  );
});

test("legacy experience guard never stores or interrupts the same admitted challenge", async () => {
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

  assert.equal(first.finalReason, "accept-unconfirmed");
  assert.equal(second.finalReason, "accept-unconfirmed");
  assert.deepEqual(requests.map(({ iface }) => iface), [
    TEAM_ORDER_IFACES.takeOrder,
    TEAM_ORDER_IFACES.takeOrder,
  ]);
  assert.equal(requests.some(({ iface }) => iface === TEAM_ORDER_IFACES.storeOrder), false);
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

test("protected flowers refresh instead of submit even with enough stock", async () => {
  const cases = [
    { flowerId: 23_001, flowerName: "曼珠沙华" },
    { flowerId: 23_002, flowerName: "伯利恒之星" },
  ];

  for (const { flowerId, flowerName } of cases) {
    const calls = [];
    const fixture = createFixtureRunner({
      request: async (iface) => {
        calls.push(iface);
        if (
          iface === TEAM_ORDER_IFACES.refreshOrder
          || iface === TEAM_ORDER_IFACES.submitOrder
        ) {
          return response(activeOrder({
            status: 3,
            flowerId,
            bag: { [flowerId]: 15 },
          }));
        }
        return response(syncWithTeam({ status: 0 }));
      },
    });

    const result = await fixture.runner.handle(activeOrder({
      flowerId,
      bag: { [flowerId]: 15 },
    }), {
      trigger: "protected-flower",
      config: fixtureRunnerConfig(),
      flowerNames: { [flowerId]: flowerName },
    });

    assert.deepEqual(calls, [
      TEAM_ORDER_IFACES.refreshOrder,
      TEAM_ORDER_IFACES.recvRwd,
    ], flowerName);
    assert.equal(result.submittedCount, 0, flowerName);
    assert.equal(result.refreshedCount, 1, flowerName);
    assert.equal(
      fixture.archive.append.some((event) => (
        event.action === "protected-flower"
        && event.status === "skipped"
        && event.flowerName === flowerName
      )),
      true,
      flowerName,
    );
    assert.equal(
      fixture.archive.append.some((event) => event.action === "inventory-shortage"),
      false,
      flowerName,
    );
  }
});

test("consecutive protected flowers keep refreshing without inventory-shortage telemetry", async () => {
  const calls = [];
  let refreshCount = 0;
  const fixture = createFixtureRunner({
    request: async (iface) => {
      calls.push(iface);
      if (iface === TEAM_ORDER_IFACES.refreshOrder) {
        refreshCount += 1;
        return response(activeOrder({
          status: refreshCount === 2 ? 3 : 2,
          flowerId: 23_002,
          bag: { 23_002: 15 },
        }));
      }
      if (iface === TEAM_ORDER_IFACES.submitOrder) {
        return response(activeOrder({ status: 3, flowerId: 23_002 }));
      }
      return response(syncWithTeam({ status: 0 }));
    },
  });

  const result = await fixture.runner.handle(activeOrder({
    flowerId: 23_001,
    bag: { 23_001: 0 },
  }), {
    trigger: "protected-flower-consecutive",
    config: fixtureRunnerConfig(),
    flowerNames: {
      23_001: "曼珠沙华",
      23_002: "伯利恒之星",
    },
  });

  assert.deepEqual(calls, [
    TEAM_ORDER_IFACES.refreshOrder,
    TEAM_ORDER_IFACES.refreshOrder,
    TEAM_ORDER_IFACES.recvRwd,
  ]);
  assert.equal(result.submittedCount, 0);
  assert.equal(result.refreshedCount, 2);
  assert.equal(
    fixture.archive.append.filter(
      (event) => event.action === "protected-flower",
    ).length,
    2,
  );
  assert.equal(
    fixture.archive.append.some((event) => event.action === "inventory-shortage"),
    false,
  );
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

