import assert from "node:assert/strict";
import test from "node:test";

import { estimateExperienceAction } from "./experience-settlement.mjs";
import {
  createGateway,
  createHarvestExperienceConfig,
} from "./account-command-gateway-test-support.mjs";

test("gateway traces an explicit flower-order response without changing its return or merge", async () => {
  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?flower-order-response-trace=${Date.now()}`,
  );
  const traces = [];
  const initial = {
    orderFlowerTot: {
      orderFlower: {
        orderSatin: { finishCnt: 6, cTime: "old-satin", isVideo: 0 },
        orderDecorate: { finishCnt: 5, cTime: "old-decorate", isVideo: 1 },
      },
    },
  };
  const response = { v: {
    orderFlowerTot: {
      orderFlower: {
        orderSatin: { finishCnt: 7, cTime: "new-satin", isVideo: 1 },
        orderDecorate: { finishCnt: 6, isVideo: 0 },
      },
    },
  } };
  const gateway = createAutomationAccountCommandGateway({
    async request() {
      return response;
    },
  }, "token", initial, {
    cycle: 42,
    getExperienceGuardThresholdPercent: () => 0,
    onFlowerOrderSyncTrace: (entry) => traces.push(entry),
  });

  const returned = await gateway.request("gs.usr.lazySync", {});

  assert.strictEqual(returned, response);
  assert.equal(gateway.getSyncValue().orderFlowerTot.orderFlower.orderSatin.finishCnt, 7);
  assert.equal(gateway.getSyncValue().orderFlowerTot.orderFlower.orderDecorate.finishCnt, 6);
  assert.deepEqual(traces, [{
    step: "flowerOrderResponseMergeTrace",
    iface: "gs.usr.lazySync",
    requestId: "exp-42-1",
    before: {
      present: true,
      satin: { present: true, finishCnt: 6, cTime: "old-satin", isVideo: 0, missing: [] },
      decorate: { present: true, finishCnt: 5, cTime: "old-decorate", isVideo: 1, missing: [] },
    },
    response: {
      present: true,
      satin: { present: true, finishCnt: 7, cTime: "new-satin", isVideo: 1, missing: [] },
      decorate: { present: true, finishCnt: 6, isVideo: 0, missing: ["cTime"] },
    },
    after: {
      present: true,
      satin: { present: true, finishCnt: 7, cTime: "new-satin", isVideo: 1, missing: [] },
      decorate: { present: true, finishCnt: 6, isVideo: 0, missing: ["cTime"] },
    },
  }]);
});

test("gateway does not trace a response that omits orderFlowerTot.orderFlower", async () => {
  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?flower-order-response-omitted=${Date.now()}`,
  );
  const traces = [];
  const initial = {
    orderFlowerTot: {
      orderFlower: { orderSatin: { finishCnt: 6, cTime: "satin", isVideo: 0 } },
    },
  };
  const response = { v: { taskTot: { main: { curTaskId: 9 } } } };
  const gateway = createAutomationAccountCommandGateway({
    async request() {
      return response;
    },
  }, "token", initial, {
    getExperienceGuardThresholdPercent: () => 0,
    onFlowerOrderSyncTrace: (entry) => traces.push(entry),
  });

  const returned = await gateway.request("gs.usr.lazySync", {});

  assert.strictEqual(returned, response);
  assert.equal(gateway.getSyncValue().orderFlowerTot.orderFlower.orderSatin.finishCnt, 6);
  assert.deepEqual(traces, []);
});

test("gateway ignores a flower-order trace callback failure", async () => {
  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?flower-order-trace-failure=${Date.now()}`,
  );
  const response = { v: {
    orderFlowerTot: {
      orderFlower: { orderSatin: { finishCnt: 7, cTime: "new", isVideo: 1 } },
    },
  } };
  const gateway = createAutomationAccountCommandGateway({
    async request() {
      return response;
    },
  }, "token", {
    orderFlowerTot: {
      orderFlower: { orderSatin: { finishCnt: 6, cTime: "old", isVideo: 0 } },
    },
  }, {
    getExperienceGuardThresholdPercent: () => 0,
    onFlowerOrderSyncTrace() {
      throw new Error("trace sink unavailable");
    },
  });

  assert.strictEqual(await gateway.request("gs.usr.lazySync", {}), response);
  assert.equal(gateway.getSyncValue().orderFlowerTot.orderFlower.orderSatin.finishCnt, 7);
});

test("gateway traces observeSync flower-order changes without changing the assigned sync", () => {
  const traces = [];
  const syncRef = {
    current: {
      orderFlowerTot: {
        orderFlower: { orderSatin: { finishCnt: 6, cTime: "old", isVideo: 0 } },
      },
    },
  };
  const gateway = createGateway({
    async request() {
      return { v: {} };
    },
  }, {
    syncRef,
    onFlowerOrderSyncTrace: (entry) => traces.push(entry),
  });
  const next = {
    orderFlowerTot: {
      orderFlower: { orderSatin: { finishCnt: 7, cTime: "new", isVideo: 1 } },
    },
  };

  assert.strictEqual(gateway.observeSync(next, {
    cycle: 9,
    source: "test-authority",
    step: "lazySync",
  }), next);
  assert.strictEqual(gateway.getSyncValue(), next);
  assert.deepEqual(traces, [{
    step: "flowerOrderObserveSyncTrace",
    context: { cycle: 9, source: "test-authority", step: "lazySync" },
    before: {
      present: true,
      satin: { present: true, finishCnt: 6, cTime: "old", isVideo: 0, missing: [] },
      decorate: { present: false, missing: ["finishCnt", "cTime", "isVideo"] },
    },
    after: {
      present: true,
      satin: { present: true, finishCnt: 7, cTime: "new", isVideo: 1, missing: [] },
      decorate: { present: false, missing: ["finishCnt", "cTime", "isVideo"] },
    },
  }]);
});

test("automation gateway forwards its flower-order trace sink to observeSync", async () => {
  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?flower-order-observe-sync-trace=${Date.now()}`,
  );
  const traces = [];
  const gateway = createAutomationAccountCommandGateway({
    async request() {
      return { v: {} };
    },
  }, "token", {
    orderFlowerTot: {
      orderFlower: { orderSatin: { finishCnt: 6, cTime: "old", isVideo: 0 } },
    },
  }, {
    cycle: 10,
    onFlowerOrderSyncTrace: (entry) => traces.push(entry),
  });

  gateway.observeSync({
    orderFlowerTot: {
      orderFlower: { orderSatin: { finishCnt: 7, cTime: "new", isVideo: 1 } },
    },
  }, {
    cycle: 11,
    source: "test-wrapper",
    step: "lazySync",
  });

  assert.equal(traces.length, 1);
  assert.equal(traces[0].step, "flowerOrderObserveSyncTrace");
  assert.deepEqual(traces[0].context, {
    cycle: 11,
    source: "test-wrapper",
    step: "lazySync",
  });
  assert.equal(traces[0].before.satin.finishCnt, 6);
  assert.equal(traces[0].after.satin.finishCnt, 7);
});

test("gateway rejects a resident-order send when lazySync changes the final authority snapshot", async () => {
  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?resident-final-authority=${Date.now()}`,
  );
  const calls = [];
  const oldSatin = {
    flowers: [[23001, 1]], finishCnt: 1, isVideo: 0,
    cTime: "2026-09-01T18:50:00.000+08:00",
    cdTime: "2026-09-01T18:51:00.000+08:00",
  };
  const refreshedSatin = {
    flowers: [[23002, 2]], finishCnt: 2, isVideo: 0,
    cTime: "2026-09-01T18:52:00.000+08:00",
    cdTime: "2026-09-01T18:52:00.000+08:00",
  };
  const experienceConfig = {
    ...createHarvestExperienceConfig(),
    flowers: new Map([
      [23001, { id: 23001, experience: 10 }],
      [23002, { id: 23002, experience: 20 }],
    ]),
  };
  const gateway = createAutomationAccountCommandGateway({
    async request(iface) {
      calls.push(iface);
      if (iface === "gs.usr.lazySync") return { v: {
        $usrTot: { data: { lvl: 19, lvlExp: 1, nextExp: 100_000, bag: { 23002: 2 } } },
        orderFlowerTot: { orderFlower: { orderSatin: refreshedSatin } },
      } };
      throw new Error(`unexpected send: ${iface}`);
    },
  }, "token", {
    $usrTot: { data: { lvl: 19, lvlExp: 1, nextExp: 100_000, bag: { 23001: 1 } } },
    orderFlowerTot: { orderFlower: { orderSatin: oldSatin } },
  }, {
    experienceConfig,
    getExperienceGuardThresholdPercent: () => 0,
  });

  await assert.rejects(
    gateway.request("gs.orderFlower.finishSatinOrder", {}, "token", {
      specialOrderExpectation: {
        kind: "satin",
        iface: "gs.orderFlower.finishSatinOrder",
        identity: JSON.stringify({
          requirements: [[23001, 1]], npcId: null, dialogId: null, finishCnt: 1,
          isVideo: 0, cTime: oldSatin.cTime, cdTime: oldSatin.cdTime,
        }),
        nowMs: Date.parse("2026-09-01T18:53:00.000+08:00"),
      },
    }),
    (error) => error?.code === "ACTION_AUTHORITY_REJECTED"
      && error?.authorityValidation?.reason === "resident-order-final-task-identity-changed",
  );
  assert.deepEqual(calls, ["gs.usr.lazySync"]);
  assert.deepEqual(
    gateway.getSyncValue().orderFlowerTot.orderFlower.orderSatin.flowers,
    [[23002, 2]],
  );
  assert.equal(estimateExperienceAction({
    iface: "gs.orderFlower.finishSatinOrder",
    arg: {},
    syncValue: gateway.getSyncValue(),
    config: experienceConfig,
  }).maxExp, 40);
});

test("gateway lets an authorized 49→50 crossing pass the final authority check when the resident order is unchanged and protection is released", async () => {
  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?resident-crossing-released=${Date.now()}`,
  );
  const nowMs = Date.parse("2026-09-02T12:00:00.000+08:00");
  const rTime = "2026-09-02T10:00:00.000+08:00";
  const satin = {
    flowers: [[23001, 1]],
    finishCnt: 1,
    isVideo: 0,
    cTime: "2026-09-02T09:00:00.000+08:00",
    cdTime: "2026-09-02T09:05:00.000+08:00",
  };
  // Resident board total is 49: ordinary 0 + satin 23 + decorate 26.
  const base = {
    $usrTot: {
      data: { lvl: 19, lvlExp: 1, nextExp: 100_000, bag: { 23001: 5 } },
      cntMap: {
        105: { tdyCnt: 0, rTime },
        109: { tdyCnt: 24, rTime },
        116: { tdyCnt: 27, rTime },
      },
    },
    videoDouble: { eTime: "2026-09-02T20:00:00.000+08:00" },
    orderFlowerTot: { orderFlower: { orderSatin: satin } },
  };
  const calls = [];
  const gateway = createAutomationAccountCommandGateway({
    async request(iface) {
      calls.push(iface);
      if (iface === "gs.usr.lazySync") {
        // The authoritative refresh returns the same unchanged resident order.
        return { v: { orderFlowerTot: { orderFlower: { orderSatin: satin } } } };
      }
      if (iface === "gs.orderFlower.finishSatinOrder") {
        return { v: { $usrTot: { data: { lvl: 19, lvlExp: 11, nextExp: 100_000 } } } };
      }
      throw new Error(`unexpected send: ${iface}`);
    },
  }, "token", base, {
    experienceConfig: {
      ...createHarvestExperienceConfig(),
      flowers: new Map([[23001, { id: 23001, experience: 10 }]]),
    },
    getExperienceGuardThresholdPercent: () => 0,
  });

  // Mirrors the real requestResidentOrderAction context: the release evidence
  // for an authorized crossing rides on teamTriggerDecision, and the plan-time
  // specialOrderExpectation carries only kind/iface/identity/nowMs.
  await gateway.request("gs.orderFlower.finishSatinOrder", {}, "token", {
    teamTriggerDecision: {
      blocked: false,
      coldStartBypass: false,
      reason: "historical-experience-space-available",
      teamOrderReservationId: "team-exp-test-crossing",
    },
    residentBoardTotalBefore: 49,
    residentBoardTotalAfter: 50,
    specialOrderExpectation: {
      kind: "satin",
      iface: "gs.orderFlower.finishSatinOrder",
      identity: JSON.stringify({
        requirements: [[23001, 1]], npcId: null, dialogId: null, finishCnt: 1,
        isVideo: 0, cTime: satin.cTime, cdTime: satin.cdTime,
      }),
      nowMs,
    },
  });

  assert.deepEqual(calls, ["gs.usr.lazySync", "gs.orderFlower.finishSatinOrder"]);
});

test("gateway still blocks an unreserved 49 crossing when no release evidence is attached to the request", async () => {
  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?resident-crossing-unreleased=${Date.now()}`,
  );
  const nowMs = Date.parse("2026-09-02T12:00:00.000+08:00");
  const rTime = "2026-09-02T10:00:00.000+08:00";
  const satin = {
    flowers: [[23001, 1]],
    finishCnt: 1,
    isVideo: 0,
    cTime: "2026-09-02T09:00:00.000+08:00",
    cdTime: "2026-09-02T09:05:00.000+08:00",
  };
  const base = {
    $usrTot: {
      data: { lvl: 19, lvlExp: 1, nextExp: 100_000, bag: { 23001: 5 } },
      cntMap: {
        105: { tdyCnt: 0, rTime },
        109: { tdyCnt: 24, rTime },
        116: { tdyCnt: 27, rTime },
      },
    },
    videoDouble: { eTime: "2026-09-02T20:00:00.000+08:00" },
    orderFlowerTot: { orderFlower: { orderSatin: satin } },
  };
  const calls = [];
  const gateway = createAutomationAccountCommandGateway({
    async request(iface) {
      calls.push(iface);
      if (iface === "gs.usr.lazySync") {
        return { v: { orderFlowerTot: { orderFlower: { orderSatin: satin } } } };
      }
      throw new Error(`unexpected send: ${iface}`);
    },
  }, "token", base, {
    experienceConfig: {
      ...createHarvestExperienceConfig(),
      flowers: new Map([[23001, { id: 23001, experience: 10 }]]),
    },
    getExperienceGuardThresholdPercent: () => 0,
  });

  await assert.rejects(
    gateway.request("gs.orderFlower.finishSatinOrder", {}, "token", {
      residentBoardTotalBefore: 49,
      residentBoardTotalAfter: 50,
      specialOrderExpectation: {
        kind: "satin",
        iface: "gs.orderFlower.finishSatinOrder",
        identity: JSON.stringify({
          requirements: [[23001, 1]], npcId: null, dialogId: null, finishCnt: 1,
          isVideo: 0, cTime: satin.cTime, cdTime: satin.cdTime,
        }),
        nowMs,
      },
    }),
    (error) => error?.code === "ACTION_AUTHORITY_REJECTED"
      && error?.authorityValidation?.reason === "resident-order-final-authority-unproven",
  );
  assert.deepEqual(calls, ["gs.usr.lazySync"]);
});

test("gateway validates ordinary resident orders after lazySync without a ReferenceError", async () => {
  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?ordinary-final-authority=${Date.now()}`,
  );
  const order = {
    boxId: 8, flowers: [[23001, 1]], finishCnt: 3, isVideo: 0,
    cTime: "2026-09-01T18:50:00.000+08:00",
    cdTime: "2026-09-01T18:51:00.000+08:00",
  };
  const calls = [];
  const gateway = createAutomationAccountCommandGateway({
    async request(iface) {
      calls.push(iface);
      if (iface === "gs.usr.lazySync") return { v: {} };
      if (iface === "gs.orderFlower.finishOrder") return { v: {} };
      throw new Error(`unexpected send: ${iface}`);
    },
  }, "token", {
    $usrTot: { data: { lvl: 19, lvlExp: 1, nextExp: 100_000, bag: { 23001: 1 } } },
    // r128：该用例验 lazySync 后的权威校验，不代表无 buff 也要放行；补一个覆盖 nowMs 的有效双倍。
    videoDouble: { eTime: "2026-09-01T18:58:00.000+08:00" },
    orderFlowerTot: { orderFlower: { orderMap: { 8: order } } },
  }, {
    experienceConfig: {
      ...createHarvestExperienceConfig(),
      flowers: new Map([[23001, { id: 23001, experience: 10 }]]),
    },
    getExperienceGuardThresholdPercent: () => 0,
  });

  await gateway.request("gs.orderFlower.finishOrder", { boxId: 8 }, "token", {
    ordinaryOrderExpectation: {
      boxId: 8,
      identity: JSON.stringify({
        boxId: 8, requirements: [[23001, 1]], finishCnt: 3, isVideo: 0,
        cTime: order.cTime, cdTime: order.cdTime,
      }),
      nowMs: Date.parse("2026-09-01T18:53:00.000+08:00"),
    },
  });
  assert.deepEqual(calls, ["gs.usr.lazySync", "gs.orderFlower.finishOrder"]);
});

test("gateway response projection retains completed order fields through a later response that omits orderFlower", async () => {
  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?order-flower-central-projection=${Date.now()}`,
  );
  const calls = [];
  const completed = {
    orderSatin: { finishCnt: 53, flowers: [[23031, 1]], isVideo: 1 },
    orderDecorate: { finishCnt: 52, flowers: [[23041, 1]], isVideo: 1 },
    orderMap: {},
  };
  const gateway = createAutomationAccountCommandGateway({
    async request(iface) {
      calls.push(iface);
      if (calls.length === 1) return { v: { orderFlowerTot: { orderFlower: completed } } };
      if (calls.length === 2) return { v: { taskTot: { main: { curTaskId: 9 } } } };
      throw new Error(`unexpected request: ${iface}`);
    },
  }, "token", {
    orderFlowerTot: {
      orderFlower: {
        orderSatin: { finishCnt: 52, flowers: [[23030, 1]], isVideo: 0 },
        orderDecorate: { finishCnt: 51, flowers: [[23040, 1]], isVideo: 0 },
        orderMap: { 8: { boxId: 8, npcId: 1008 } },
      },
    },
  }, {
    getExperienceGuardThresholdPercent: () => 0,
  });

  await gateway.request("gs.usr.lazySync", {});
  await gateway.request("gs.usr.lazySync", {});

  assert.deepEqual(calls, ["gs.usr.lazySync", "gs.usr.lazySync"]);
  assert.deepEqual(gateway.getSyncValue().orderFlowerTot.orderFlower, completed);
  assert.equal(gateway.getSyncValue().orderFlowerTot.orderFlower.orderSatin.finishCnt, 53);
  assert.equal(gateway.getSyncValue().orderFlowerTot.orderFlower.orderDecorate.finishCnt, 52);
});

test("gateway keeps the account-5 8/7 then 9/8 order snapshot across missing fields and never replans the old decorate finish", async () => {
  const [{ createAutomationAccountCommandGateway }, { getAutoSubmitOrderActions, summarizeOrderFlowerStatus }] = await Promise.all([
    import(`./inspect-garden-dryrun.mjs?account-5-order-flower-regression=${Date.now()}`),
    import("./order-state.mjs"),
  ]);
  const calls = [];
  const orderAt8And7 = {
    orderSatin: {
      flowers: [[23081, 1]], finishCnt: 8, isVideo: 1,
      cTime: "2026-09-01T18:00:00.000+08:00", cdTime: "2026-09-01T18:00:00.000+08:00",
    },
    orderDecorate: {
      flowers: [[23071, 1]], finishCnt: 7, isVideo: 1,
      cTime: "2026-09-01T18:00:00.000+08:00", cdTime: "2026-09-01T18:00:00.000+08:00",
    },
  };
  const orderAt9And8 = {
    orderSatin: { ...orderAt8And7.orderSatin, finishCnt: 9 },
    orderDecorate: { ...orderAt8And7.orderDecorate, finishCnt: 8 },
  };
  const gateway = createAutomationAccountCommandGateway({
    async request(iface) {
      calls.push(iface);
      switch (calls.length) {
        case 1: return { v: { orderFlowerTot: { orderFlower: orderAt8And7 } } };
        case 2: return { v: { taskTot: { main: { curTaskId: 5 } } } };
        case 3: return { v: { orderFlowerTot: { orderFlower: orderAt9And8 } } };
        case 4: return { v: { $usrTot: { data: { gld: 1 } } } };
        default: throw new Error(`unexpected request: ${iface}`);
      }
    },
  }, "token", {
    orderFlowerTot: {
      orderFlower: {
        orderSatin: { ...orderAt8And7.orderSatin, finishCnt: 7, isVideo: 0 },
        orderDecorate: { ...orderAt8And7.orderDecorate, finishCnt: 6, isVideo: 0 },
      },
    },
  }, {
    getExperienceGuardThresholdPercent: () => 0,
  });

  await gateway.request("gs.usr.lazySync", {});
  await gateway.request("gs.usr.lazySync", {});
  assert.equal(gateway.getSyncValue().orderFlowerTot.orderFlower.orderSatin.finishCnt, 8);
  assert.equal(gateway.getSyncValue().orderFlowerTot.orderFlower.orderDecorate.finishCnt, 7);

  await gateway.request("gs.usr.lazySync", {});
  await gateway.request("gs.usr.lazySync", {});
  const current = gateway.getSyncValue();
  assert.equal(current.orderFlowerTot.orderFlower.orderSatin.finishCnt, 9);
  assert.equal(current.orderFlowerTot.orderFlower.orderDecorate.finishCnt, 8);
  assert.equal(
    getAutoSubmitOrderActions(summarizeOrderFlowerStatus(current, {
      nowMs: Date.parse("2026-09-01T18:01:00.000+08:00"),
    })).some((action) => action.iface === "gs.orderFlower.finishDecorateOrder"),
    false,
  );
  assert.deepEqual(calls, [
    "gs.usr.lazySync",
    "gs.usr.lazySync",
    "gs.usr.lazySync",
    "gs.usr.lazySync",
  ]);
});
