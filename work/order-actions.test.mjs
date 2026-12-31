// work/order-actions.test.mjs — order-state 测试拆分：order-actions 场景
// 每条测试原样搬自 work/order-state.test.mjs（断言未改）。

import test from "node:test";
import assert from "node:assert/strict";
import {
  ORDER_FLOWER_IFACES,
  getAutoSubmitOrderActions,
  summarizeOrderFlowerStatus,
} from "./order-state.mjs";
import { NOW, syncAtResidentTotal } from "./order-state-test-helpers.mjs";

test("getAutoSubmitOrderActions caps special orders before team-order trigger totals", () => {
  for (const total of [48, 98]) {
    const sync = {
      $usrTot: {
        data: { bag: { 23001: 99 } },
        cntMap: {
          105: { type: 105, tdyCnt: total - 7, totCnt: 300, rTime: "2026-06-16T01:00:00.000Z" },
          109: { type: 109, tdyCnt: 4, totCnt: 120, rTime: "2026-06-16T01:00:00.000Z" },
          116: { type: 116, tdyCnt: 5, totCnt: 80, rTime: "2026-06-16T01:00:00.000Z" },
        },
      },
      orderFlowerTot: {
        orderFlower: {
          orderSatin: { flowers: [[23001, 3]], finishCnt: 9, isVideo: 0, cTime: "2026-06-16T01:00:00.000Z", cdTime: "2026-06-16T01:00:00.000Z" },
          orderDecorate: { flowers: [[23001, 3]], finishCnt: 7, isVideo: 0, cTime: "2026-06-16T01:00:00.000Z", cdTime: "2026-06-16T01:00:00.000Z" },
        },
      },
    };

    const status = summarizeOrderFlowerStatus(sync, { nowMs: NOW, nameMap: { 23001: "Flower" } });
    const actions = getAutoSubmitOrderActions(status);

    assert.equal(status.residentBoard.completedCount, total);
    assert.deepEqual(actions.map((action) => action.kind), ["satin"]);
    assert.equal(actions[0].residentBoardTotalBefore, total);
    assert.equal(actions[0].residentBoardTotalAfter, total + 1);
    assert.equal(actions[0].teamTriggerAvoided, true);
  }
});

test("getAutoSubmitOrderActions keeps ordinary resident order protections without a main-task gate", () => {
  const status = summarizeOrderFlowerStatus({
    $usrTot: {
      data: {
        bag: {
          23001: 10,
        },
      },
      cntMap: {
        109: { type: 109, tdyCnt: 121, rTime: "2026-06-16T01:00:00.000Z" },
        116: { type: 116, tdyCnt: 121, rTime: "2026-06-16T01:00:00.000Z" },
      },
    },
    orderFlowerTot: {
      orderFlower: {
        orderMap: {
          201: { boxId: 201, flowers: [[23001, 1]], isVideo: 0, cdTime: "2026-06-16T01:00:00.000Z" },
          202: { boxId: 202, flowers: [[23001, 1]], isVideo: 1, cdTime: "2026-06-16T01:00:00.000Z" },
          203: { boxId: 203, flowers: [[23001, 1]], isVideo: 0, cdTime: "2026-06-16T03:00:00.000Z" },
          204: { boxId: 204, flowers: [[23001, 1]], isVideo: 0, cdTime: "2026-06-16T01:00:00.000Z" },
          205: { boxId: 205, flowers: [[23001, 1]], isVideo: 0, cdTime: "2026-06-16T01:00:00.000Z" },
        },
      },
    },
    videoDouble: { eTime: new Date(NOW + 5 * 60 * 1000).toISOString() },
  }, {
    nowMs: NOW,
    nameMap: { 23001: "白百合" },
    // 这两类单被测的是 49/99 组团保护：satin/decorate 各 120 会让“居民订单板总数”远超每日 200 单目标，
    // 因此这里显式关掉每日目标上限，只保留 49/99 语义。
    residentOrderDailyTarget: 0,
  });

  const mainTaskStatus = {
    taskId: 12,
    taskType: 1009,
    isResidentOrderMainTask: true,
    canProgressResidentOrderMainTask: true,
    curValue: 70,
    targetValue: 72,
    remainingValue: 2,
    received: false,
  };

  assert.equal(status.satin.dailyLimitReached, true);
  assert.equal(status.decorate.dailyLimitReached, true);

  const actions49 = getAutoSubmitOrderActions(status, { mainTaskStatus, autoSubmitEnabled: true });
  // 视频单（boxId 202）自己也能领：走 gs.usr.share，排在同轮最前。
  assert.deepEqual(actions49[0], {
    kind: "ordinary",
    kindText: "普通居民订单（视频）",
    iface: ORDER_FLOWER_IFACES.shareReward,
    args: { shareId: 5, ext: { opType: 1, id: 202 } },
    reason: "video-claimable",
    isVideoAction: true,
    videoShareId: 5,
    videoRwd: {},
    boxId: 202,
  });
  assert.deepEqual(
    actions49.filter((action) => !action.isVideoAction)
      .map((action) => [action.boxId, action.reason]),
    [
      [201, "ordinary-resident-order-ready-non-video"],
      [204, "ordinary-resident-order-ready-non-video"],
      [205, "ordinary-resident-order-ready-non-video"],
    ],
  );

  // 特殊订单可做时仍排在最前，但不再独占整轮：居民单跟在后面一起提交
  assert.deepEqual(
    getAutoSubmitOrderActions({
      ...status,
      satin: { ...status.satin, dailyLimitReached: false },
      decorate: {
        ...status.decorate,
        dailyLimitReached: false,
        canFinish: true,
        isVideo: false,
      },
    }, { mainTaskStatus, autoSubmitEnabled: true }).filter((action) => !action.isVideoAction)
      .map((action) => action.kind),
    ["decorate", "ordinary", "ordinary", "ordinary"],
  );

  // 装饰单是视频单时不再永久占位：装饰视频单优先领取，居民单照常提交
  assert.deepEqual(
    getAutoSubmitOrderActions({
      ...status,
      decorate: {
        ...status.decorate,
        dailyLimitReached: false,
        canFinish: false,
        isVideo: true,
      },
    }, { mainTaskStatus, autoSubmitEnabled: true })
      .filter((action) => !action.isVideoAction)
      .map((action) => action.boxId),
    [201, 204, 205],
  );

  assert.deepEqual(
    getAutoSubmitOrderActions(status, {
      mainTaskStatus: {
        ...mainTaskStatus,
        canProgressResidentOrderMainTask: false,
      },
      autoSubmitEnabled: true,
    }).filter((action) => !action.isVideoAction).map((action) => action.boxId),
    [201, 204, 205],
  );

  const protectedStatus = {
    ...status,
    residentBoard: {
      ...status.residentBoard,
      completedCount: 49,
      teamOrderReady: false,
    },
  };
  assert.deepEqual(getAutoSubmitOrderActions(protectedStatus, {
    mainTaskStatus,
    autoSubmitEnabled: true,
    teamOrderCapability: {
      ready: true,
      teamOrderTriggerProtectionEnabled: true,
    },
  }), []);
  assert.equal(getAutoSubmitOrderActions(protectedStatus, {
    mainTaskStatus,
    autoSubmitEnabled: true,
    teamOrderCapability: {
      ready: true,
      teamOrderTriggerProtectionEnabled: false,
    },
  }).filter((action) => action.kind === "ordinary").length, 0);
  assert.equal(getAutoSubmitOrderActions({
    ...protectedStatus,
    residentBoard: {
      ...protectedStatus.residentBoard,
      teamOrderReady: true,
    },
  }, {
    mainTaskStatus,
    autoSubmitEnabled: true,
    teamOrderCapability: {
      ready: true,
      teamOrderTriggerProtectionEnabled: false,
    },
  }).filter((action) => action.kind === "ordinary" && !action.isVideoAction).length, 3);
});

test("historical team experience decision can allow exactly one 49/99 crossing action", () => {
  const orderStatus = {
    residentBoard: {
      completedCount: 49,
      teamOrderReady: false,
      teamOrderTriggerDecisionReady: true,
    },
    satin: {
      canFinish: true,
      isVideo: false,
    },
    decorate: {
      canFinish: true,
      isVideo: false,
    },
    ordinary: {
      orders: [],
    },
  };
  const decisions = [];
  const actions = getAutoSubmitOrderActions(orderStatus, {
    teamOrderCapability: {
      requiresExperienceTriggerDecision: true,
      evaluateTrigger(action) {
        const decision = {
          blocked: false,
          teamOrderGuardExp: 10_000,
          requiredExperienceSpace: 10_500,
          reason: "historical-experience-space-available",
        };
        decisions.push({ action, decision });
        return decision;
      },
    },
  });

  assert.equal(actions.length, 1);
  assert.equal(actions[0].kind, "satin");
  assert.equal(actions[0].residentBoardTotalBefore, 49);
  assert.equal(actions[0].residentBoardTotalAfter, 50);
  assert.equal(actions[0].teamTriggerDecision.blocked, false);
  assert.equal(decisions.length, 1);
});

test("historical team experience decision receives finishable orders from the real status summary", () => {
  for (const total of [49, 99]) {
    const decisions = [];
    const capability = {
      ready: true,
      realValidated: false,
      teamOrderTriggerProtectionEnabled: false,
      requiresExperienceTriggerDecision: true,
      evaluateTrigger(action) {
        decisions.push(action);
        return {
          blocked: false,
          coldStartBypass: false,
          teamOrderGuardExp: 10_000,
          requiredExperienceSpace: 10_500,
          reason: "historical-experience-space-available",
        };
      },
    };
    const status = summarizeOrderFlowerStatus(
      syncAtResidentTotal(total, 180_001),
      {
        nowMs: NOW,
        nameMap: { 23001: "Flower" },
        teamOrderCapability: capability,
      },
    );
    const actions = getAutoSubmitOrderActions(status, {
      teamOrderCapability: capability,
    });

    assert.equal(status.residentBoard.completedCount, total);
    assert.equal(status.residentBoard.teamOrderReady, false);
    assert.equal(status.residentBoard.pauseSpecialOrders, false);
    assert.equal(status.satin.canFinish, true);
    assert.equal(status.decorate.canFinish, true);
    assert.equal(actions.length, 1);
    assert.equal(actions[0].residentBoardTotalBefore, total);
    assert.equal(actions[0].residentBoardTotalAfter, total + 1);
    assert.equal(actions[0].teamTriggerDecision.blocked, false);
    assert.equal(decisions.length, 1);
  }
});

test("no-history cold start receives an exact trigger decision from the real status summary", () => {
  const decisions = [];
  const capability = {
    ready: true,
    realValidated: false,
    teamOrderTriggerProtectionEnabled: false,
    requiresExperienceTriggerDecision: false,
    evaluateTrigger(action) {
      decisions.push(action);
      return {
        blocked: false,
        coldStartBypass: true,
        reason: "cold-start-user-authorized",
        teamOrderReservationId: "team-exp-cold-start",
      };
    },
  };
  const status = summarizeOrderFlowerStatus(
    syncAtResidentTotal(49, 180_001),
    {
      nowMs: NOW,
      nameMap: { 23001: "Flower" },
      teamOrderCapability: capability,
    },
  );
  const actions = getAutoSubmitOrderActions(status, {
    teamOrderCapability: capability,
  });

  assert.equal(status.residentBoard.teamOrderReady, true);
  assert.equal(actions.length, 1);
  assert.equal(actions[0].residentBoardTotalBefore, 49);
  assert.equal(actions[0].residentBoardTotalAfter, 50);
  assert.equal(actions[0].teamTriggerDecision.coldStartBypass, true);
  assert.equal(
    actions[0].teamTriggerDecision.teamOrderReservationId,
    "team-exp-cold-start",
  );
  assert.equal(decisions.length, 1);
});

test("historical team experience decision can dynamically keep the real status summary at 49/99", () => {
  let decisionCount = 0;
  const capability = {
    ready: true,
    realValidated: false,
    teamOrderTriggerProtectionEnabled: false,
    requiresExperienceTriggerDecision: true,
    evaluateTrigger() {
      decisionCount += 1;
      return {
        blocked: true,
        forceTriggerProtectionEnabled: true,
        reason: "insufficient-experience-space",
      };
    },
  };
  const status = summarizeOrderFlowerStatus(
    syncAtResidentTotal(99, 180_001),
    {
      nowMs: NOW,
      nameMap: { 23001: "Flower" },
      teamOrderCapability: capability,
    },
  );

  assert.equal(status.residentBoard.pauseSpecialOrders, false);
  assert.equal(status.satin.canFinish, true);
  assert.deepEqual(getAutoSubmitOrderActions(status, {
    teamOrderCapability: capability,
  }), []);
  assert.equal(decisionCount, 2);
});

test("historical team experience decision cannot bypass the three-minute double-gold gate", () => {
  for (const remainingMs of [null, 180_000]) {
    let decisionCount = 0;
    const capability = {
      ready: true,
      realValidated: false,
      teamOrderTriggerProtectionEnabled: false,
      requiresExperienceTriggerDecision: true,
      evaluateTrigger() {
        decisionCount += 1;
        return {
          blocked: false,
          reason: "historical-experience-space-available",
        };
      },
    };
    const status = summarizeOrderFlowerStatus(
      syncAtResidentTotal(99, remainingMs),
      {
        nowMs: NOW,
        nameMap: { 23001: "Flower" },
        teamOrderCapability: capability,
      },
    );

    assert.equal(status.residentBoard.teamOrderDoubleGoldReady, false);
    assert.equal(status.residentBoard.pauseSpecialOrders, true);
    assert.equal(status.satin.canFinish, false);
    assert.deepEqual(getAutoSubmitOrderActions(status, {
      teamOrderCapability: capability,
    }), []);
    assert.equal(decisionCount, 0);
  }
});

test("historical team experience decision forces the 49/99 stop when space is insufficient", () => {
  const orderStatus = {
    residentBoard: {
      completedCount: 99,
      teamOrderReady: false,
      teamOrderTriggerDecisionReady: true,
    },
    satin: {
      canFinish: true,
      isVideo: false,
    },
    decorate: {
      canFinish: false,
      isVideo: false,
    },
    ordinary: {
      orders: [],
    },
  };

  assert.deepEqual(getAutoSubmitOrderActions(orderStatus, {
    teamOrderCapability: {
      requiresExperienceTriggerDecision: true,
      evaluateTrigger: () => ({
        blocked: true,
        forceTriggerProtectionEnabled: true,
        reason: "insufficient-experience-space",
      }),
    },
  }), []);
});

test("getAutoSubmitOrderActions submits ordinary resident orders only when the total switch is enabled", () => {
  const status = summarizeOrderFlowerStatus({
    $usrTot: {
      data: {
        bag: {
          23001: 10,
        },
      },
      cntMap: {
        109: { type: 109, tdyCnt: 121, rTime: "2026-06-16T01:00:00.000Z" },
        116: { type: 116, tdyCnt: 121, rTime: "2026-06-16T01:00:00.000Z" },
      },
    },
    orderFlowerTot: {
      orderFlower: {
        orderMap: {
          201: { boxId: 201, flowers: [[23001, 1]], isVideo: 0, cdTime: "2026-06-16T01:00:00.000Z" },
          202: { boxId: 202, flowers: [[23001, 1]], isVideo: 1, cdTime: "2026-06-16T01:00:00.000Z" },
          203: { boxId: 203, flowers: [[23001, 1]], isVideo: 0, cdTime: "2026-06-16T03:00:00.000Z" },
          204: { boxId: 204, flowers: [[23001, 1]], isVideo: 0, cdTime: "2026-06-16T01:00:00.000Z" },
          205: { boxId: 205, flowers: [[23001, 1]], isVideo: 0, cdTime: "2026-06-16T01:00:00.000Z" },
        },
      },
    },
    videoDouble: { eTime: new Date(NOW + 5 * 60 * 1000).toISOString() },
  }, {
    nowMs: NOW,
    nameMap: { 23001: "白百合" },
    // 同上：satin/decorate 各 120 会触发每日 200 单上限，这里只测主任务门槛。
    residentOrderDailyTarget: 0,
  });

  const mainTaskStatus = {
    taskId: 15,
    taskType: 2,
    isResidentOrderMainTask: false,
    canProgressResidentOrderMainTask: false,
    isLevelUpMainTask: true,
    canProgressLevelUpMainTask: true,
    canSubmitOrdinaryResidentOrderForMainTask: true,
    ordinaryResidentOrderGateReason: "level-up-main-task",
    curValue: 9,
    targetValue: 10,
    remainingValue: 1,
    received: false,
  };

  const videoAction202 = {
    kind: "ordinary",
    kindText: "普通居民订单（视频）",
    iface: ORDER_FLOWER_IFACES.shareReward,
    args: { shareId: 5, ext: { opType: 1, id: 202 } },
    reason: "video-claimable",
    isVideoAction: true,
    videoShareId: 5,
    videoRwd: {},
    boxId: 202,
  };

  assert.deepEqual(getAutoSubmitOrderActions(status, { mainTaskStatus }), [videoAction202]);

  assert.deepEqual(getAutoSubmitOrderActions(status, {
    mainTaskStatus,
    autoSubmitEnabled: true,
  }), [
    videoAction202,
    {
      kind: "ordinary",
      kindText: "普通居民订单",
      iface: ORDER_FLOWER_IFACES.finishOrder,
      args: { boxId: 201 },
       reason: "ordinary-resident-order-ready-non-video",
       boxId: 201,
    },
    {
      kind: "ordinary",
      kindText: "普通居民订单",
      iface: ORDER_FLOWER_IFACES.finishOrder,
      args: { boxId: 204 },
       reason: "ordinary-resident-order-ready-non-video",
       boxId: 204,
    },
    {
      kind: "ordinary",
      kindText: "普通居民订单",
      iface: ORDER_FLOWER_IFACES.finishOrder,
      args: { boxId: 205 },
       reason: "ordinary-resident-order-ready-non-video",
       boxId: 205,
    },
  ]);

  assert.deepEqual(getAutoSubmitOrderActions({
    ...status,
    satin: {
      ...status.satin,
      dailyLimitReached: false,
    },
  }, { mainTaskStatus }), [videoAction202]);

  assert.deepEqual(getAutoSubmitOrderActions({
    ...status,
    satin: {
      ...status.satin,
      dailyLimitReached: false,
    },
    decorate: {
      ...status.decorate,
      dailyLimitReached: false,
    },
  }, {
    mainTaskStatus,
    autoSubmitEnabled: true,
    bypassSpecialOrderDailyLimit: true,
  }).filter((action) => !action.isVideoAction).map((action) => action.boxId), [201, 204, 205]);

  assert.deepEqual(getAutoSubmitOrderActions(status, {
    mainTaskStatus: {
      ...mainTaskStatus,
      canProgressLevelUpMainTask: false,
      canSubmitOrdinaryResidentOrderForMainTask: false,
      ordinaryResidentOrderGateReason: null,
    },
    autoSubmitEnabled: false,
  }), []);
});

test("ordinary resident auto-submit uses its total switch independently of main-task status", () => {
  const orderStatus = {
    residentBoard: { completedCount: 0 },
    satin: { dailyLimitReached: true },
    decorate: { dailyLimitReached: true },
    ordinary: {
      orders: [
        { boxId: 901, canFinish: true, isVideo: false },
        { boxId: 902, canFinish: true, isVideo: true },
        { boxId: 903, canFinish: false, isVideo: false },
      ],
    },
  };
  const mainTaskStatuses = [
    undefined,
    { exists: false, status: "no-current-task" },
    { exists: true, taskType: 1, status: "in-progress" },
    { exists: true, taskType: 2, status: "received" },
  ];

  for (const mainTaskStatus of mainTaskStatuses) {
    assert.deepEqual(
      getAutoSubmitOrderActions(orderStatus, {
        mainTaskStatus,
        autoSubmitEnabled: true,
      }).map((action) => action.boxId),
      [901],
    );
  }
  assert.deepEqual(
    getAutoSubmitOrderActions(orderStatus, { autoSubmitEnabled: false }),
    [],
  );
});

test("ordinary resident total switch preserves stock, video, cooldown, refill, and daily-limit gates", () => {
  const orderStatus = {
    residentBoard: { completedCount: 0 },
    satin: { dailyLimitReached: true },
    decorate: { dailyLimitReached: true },
    ordinary: {
      orders: [
        { boxId: 911, canFinish: false, isVideo: false, status: "out-of-stock" },
        { boxId: 912, canFinish: true, isVideo: true, status: "video" },
        { boxId: 913, canFinish: false, isVideo: false, status: "cooldown" },
        { boxId: 914, canFinish: false, isVideo: false, refillPending: true, status: "refill-pending" },
        { boxId: 915, canFinish: true, isVideo: false, status: "ready" },
      ],
    },
  };

  assert.deepEqual(
    getAutoSubmitOrderActions(orderStatus, { autoSubmitEnabled: true })
      .map((action) => action.boxId),
    [915],
  );
  // 特殊订单每日上限没打满也不再挡住居民单（只影响谁排在前面）
  assert.deepEqual(
    getAutoSubmitOrderActions({
      ...orderStatus,
      satin: { dailyLimitReached: false },
    }, { autoSubmitEnabled: true }).map((action) => action.boxId),
    [915],
  );
  assert.deepEqual(
    getAutoSubmitOrderActions({
      ...orderStatus,
      decorate: { dailyLimitReached: false },
    }, { autoSubmitEnabled: true }).map((action) => action.boxId),
    [915],
  );
});
