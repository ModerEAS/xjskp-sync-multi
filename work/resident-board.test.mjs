// work/resident-board.test.mjs — order-state 测试拆分：resident-board 场景
// 每条测试原样搬自 work/order-state.test.mjs（断言未改）。

import test from "node:test";
import assert from "node:assert/strict";
import {
  getAutoSubmitOrderActions,
  getCustomerOrderDailyLimitStatus,
  summarizeOrderFlowerStatus,
} from "./order-state.mjs";
import { NOW, syncAtResidentTotal } from "./order-state-test-helpers.mjs";

test("official order-board counts reset cross-day popup records and customer count uses refresh zero", () => {
  const dayId = Date.parse("2026-06-16T00:00:00.000Z");
  const sync = {
    $usrTot: {
      cntMap: {
        105: { type: 105, tdyCnt: 27, rTime: "2026-06-15T01:00:00.000Z" },
        107: { type: 107, tdyCnt: 349, rTime: "2026-06-15T01:00:00.000Z" },
        109: { type: 109, tdyCnt: 12, rTime: "2026-06-15T01:00:00.000Z" },
        116: { type: 116, tdyCnt: 4, rTime: "2026-06-15T01:00:00.000Z" },
      },
    },
    statisticsTot: {
      statisticsMap: {
        [dayId]: {
          dayId,
          orderSatinFinishNum: 21,
          orderDecorateFinishNum: 34,
          orderFlowerFinishNum: 56,
        },
      },
    },
    orderFlowerTot: {
      orderFlower: {
        orderSatin: { flowers: [[23001, 3]], finishCnt: 9, isVideo: 0, cTime: "2026-06-16T01:00:00.000Z", cdTime: "2026-06-16T01:00:00.000Z" },
        orderDecorate: { flowers: [[23001, 3]], finishCnt: 7, isVideo: 0, cTime: "2026-06-16T01:00:00.000Z", cdTime: "2026-06-16T01:00:00.000Z" },
      },
    },
  };

  const status = summarizeOrderFlowerStatus(sync, {
    nowMs: NOW,
    nameMap: { 23001: "白百合" },
  });

  for (const kind of ["satin", "decorate"]) {
    assert.equal(status[kind].userCount.isFreshToday, false);
    assert.equal(status[kind].userCount.countKnown, true);
    assert.equal(status[kind].homePopupCompletedCount, 0);
    assert.equal(status[kind].completedCount, 0);
    assert.equal(status[kind].completedCountSource, "home-popup");
  }
  assert.equal(status.completionCounts.ordinary.userCount.isFreshToday, false);
  assert.equal(status.completionCounts.ordinary.userCount.countKnown, true);
  assert.equal(status.ordinary.homePopupCompletedCount, 0);
  assert.equal(status.ordinary.completedCount, 0);
  assert.equal(status.ordinary.completedCountSource, "home-popup");
  assert.equal(status.residentBoard.completedCount, 0);
  assert.equal(status.residentBoard.completedCountSource, "home-popup");

  const customerStatus = getCustomerOrderDailyLimitStatus(sync, {
    nowMs: NOW,
    orderCustomerNpcConfig: { npcMaxDay: 350 },
  });
  assert.equal(customerStatus.userCount.isFreshToday, false);
  assert.equal(customerStatus.userCount.tdyCnt, 0);
  assert.equal(customerStatus.tdyCompletedCount, 0);
  assert.equal(customerStatus.dailyCountKnown, true);
});

test("official order-board count treats missing 105/109/116 records as zero", () => {
  const status = summarizeOrderFlowerStatus({
    $usrTot: { cntMap: {} },
  }, { nowMs: NOW });

  assert.equal(status.residentBoard.completedCount, 0);
  assert.equal(status.residentBoard.completedCountSource, "home-popup");
  for (const kind of ["ordinary", "satin", "decorate"]) {
    const userCount = kind === "ordinary"
      ? status.completionCounts.ordinary.userCount
      : status[kind].userCount;
    assert.equal(userCount.countKnown, true);
    assert.equal(userCount.countSource, "official-missing-record");
    assert.equal(status[kind].completedCount, 0);
    assert.equal(status[kind].completedCountSource, "home-popup");
  }
});

test("official order-board count treats a missing 105 rTime as refreshed zero", () => {
  const status = summarizeOrderFlowerStatus({
    $usrTot: {
      cntMap: {
        105: { type: 105, tdyCnt: 27 },
      },
    },
  }, { nowMs: NOW });

  assert.equal(status.completionCounts.ordinary.userCount.countSource, "official-refresh-zero");
  assert.equal(status.completionCounts.ordinary.userCount.tdyCnt, 0);
  assert.equal(status.ordinary.completedCount, 0);
  assert.equal(status.residentBoard.completedCount, 0);
});

test("malformed order-board count fails closed without a statistics fallback", () => {
  const sync = {
    $usrTot: {
      data: { bag: { 23001: 99 } },
      cntMap: {
        105: { type: 105, tdyCnt: Number.NaN, rTime: "2026-06-16T01:00:00.000Z" },
        109: { type: 109, tdyCnt: 2, rTime: "2026-06-16T01:00:00.000Z" },
        116: { type: 116, tdyCnt: 2, rTime: "2026-06-16T01:00:00.000Z" },
      },
    },
    orderFlowerTot: {
      orderFlower: {
        orderSatin: { flowers: [[23001, 3]], finishCnt: 9, isVideo: 0, cTime: "2026-06-16T01:00:00.000Z", cdTime: "2026-06-16T01:00:00.000Z" },
        orderDecorate: { flowers: [[23001, 3]], finishCnt: 7, isVideo: 0, cTime: "2026-06-16T01:00:00.000Z", cdTime: "2026-06-16T01:00:00.000Z" },
      },
    },
  };

  const status = summarizeOrderFlowerStatus(sync, { nowMs: NOW });

  assert.equal(status.residentBoard.completedCount, null);
  assert.deepEqual(getAutoSubmitOrderActions(status), []);
});

test("cross-day resident-board count still reaches the experience decision before 99", () => {
  const decisions = [];
  const capability = {
    ready: true,
    realValidated: false,
    teamOrderTriggerProtectionEnabled: false,
    requiresExperienceTriggerDecision: true,
    evaluateTrigger(action) {
      decisions.push(action);
      return {
        blocked: true,
        forceTriggerProtectionEnabled: true,
        reason: "insufficient-experience-space",
      };
    },
  };
  const sync = {
    $usrTot: {
      data: { bag: { 23001: 99 } },
      cntMap: {
        105: { type: 105, tdyCnt: 27, rTime: "2026-06-15T01:00:00.000Z" },
        109: { type: 109, tdyCnt: 51, rTime: "2026-06-16T01:00:00.000Z" },
        116: { type: 116, tdyCnt: 50, rTime: "2026-06-16T01:00:00.000Z" },
      },
    },
    videoDouble: {
      eTime: new Date(NOW + 180_001).toISOString(),
    },
    orderFlowerTot: {
      orderFlower: {
        orderSatin: { flowers: [[23001, 3]], finishCnt: 9, isVideo: 0, cTime: "2026-06-16T01:00:00.000Z", cdTime: "2026-06-16T01:00:00.000Z" },
        orderDecorate: { flowers: [[23001, 3]], finishCnt: 7, isVideo: 0, cTime: "2026-06-16T01:00:00.000Z", cdTime: "2026-06-16T01:00:00.000Z" },
      },
    },
  };

  const status = summarizeOrderFlowerStatus(sync, {
    nowMs: NOW,
    nameMap: { 23001: "Flower" },
    teamOrderCapability: capability,
  });
  const actions = getAutoSubmitOrderActions(status, {
    teamOrderCapability: capability,
  });

  assert.equal(status.residentBoard.completedCount, 99);
  assert.equal(status.satin.canFinish, true);
  assert.equal(status.decorate.canFinish, true);
  assert.equal(decisions.length, 2);
  assert.deepEqual(actions, []);
});

test("default trigger protection keeps the 49 and 99 stops", () => {
  for (const total of [49, 99]) {
    const status = summarizeOrderFlowerStatus(syncAtResidentTotal(total), {
      nowMs: NOW,
      teamOrderCapability: { ready: true },
    });

    assert.equal(status.residentBoard.completedCount, total);
    assert.equal(status.residentBoard.teamOrderReady, false);
    assert.equal(status.residentBoard.teamOrderTriggerProtectionEnabled, true);
    assert.equal(status.residentBoard.pauseSpecialOrders, true);
    assert.deepEqual(getAutoSubmitOrderActions(status), []);
  }
});

test("user-disabled trigger protection removes the 49 and 99 stops only above three double-gold minutes", () => {
  for (const total of [49, 99]) {
    const capability = {
      ready: true,
      realValidated: false,
      teamOrderTriggerProtectionEnabled: false,
    };
    const status = summarizeOrderFlowerStatus(syncAtResidentTotal(total, 180_001), {
      nowMs: NOW,
      teamOrderCapability: capability,
    });

    assert.equal(status.residentBoard.completedCount, total);
    assert.equal(status.residentBoard.teamOrderDoubleGoldReady, true);
    assert.equal(status.residentBoard.teamOrderEffectiveProtectionEnabled, false);
    assert.equal(status.residentBoard.teamOrderReady, true);
    assert.equal(status.residentBoard.pauseSpecialOrders, false);
    assert.equal(getAutoSubmitOrderActions(status, {
      teamOrderCapability: capability,
    }).length, 2);
  }
});

test("three double-gold minutes or less forces the 49 and 99 stops even when protection is disabled", () => {
  for (const total of [49, 99]) {
    for (const remainingMs of [null, 179_999, 180_000]) {
      const capability = {
        ready: true,
        realValidated: false,
        teamOrderTriggerProtectionEnabled: false,
      };
      const status = summarizeOrderFlowerStatus(
        syncAtResidentTotal(total, remainingMs),
        {
          nowMs: NOW,
          teamOrderCapability: capability,
        },
      );

      assert.equal(status.residentBoard.completedCount, total);
      assert.equal(status.residentBoard.teamOrderDoubleGoldReady, false);
      assert.equal(status.residentBoard.teamOrderEffectiveProtectionEnabled, true);
      assert.equal(status.residentBoard.teamOrderReady, false);
      assert.equal(status.residentBoard.pauseSpecialOrders, true);
      assert.match(status.residentBoard.pauseReasonText, /必须超过3分钟/);
      assert.deepEqual(getAutoSubmitOrderActions(status, {
        teamOrderCapability: capability,
      }), []);
    }
  }
});

test("unrelated version and config notices cannot change the user protection setting", () => {
  for (const protectionEnabled of [false, true]) {
    const capability = {
      ready: true,
      realValidated: false,
      teamOrderTriggerProtectionEnabled: protectionEnabled,
    };
    const status = summarizeOrderFlowerStatus(syncAtResidentTotal(49, 180_001), {
      nowMs: NOW,
      teamOrderCapability: capability,
      gameVersionNotice: { updateAvailable: true },
      staticConfigNotice: { updatedTables: ["c_flower"] },
    });

    assert.equal(status.residentBoard.teamOrderReady, !protectionEnabled);
    assert.equal(status.residentBoard.pauseSpecialOrders, protectionEnabled);
    assert.equal(getAutoSubmitOrderActions(status, {
      teamOrderCapability: capability,
      gameVersionNotice: { updateAvailable: true },
      staticConfigNotice: { updatedTables: ["c_flower"] },
    }).length, protectionEnabled ? 0 : 2);
  }
});

test("failed team capability keeps the 49 and 99 stop even when the user disables protection", () => {
  for (const total of [49, 99]) {
    const status = summarizeOrderFlowerStatus(syncAtResidentTotal(total), {
      nowMs: NOW,
      teamOrderCapability: {
        ready: false,
        teamOrderTriggerProtectionEnabled: false,
      },
    });

    assert.equal(status.residentBoard.completedCount, total);
    assert.equal(status.residentBoard.pauseSpecialOrders, true);
    assert.deepEqual(getAutoSubmitOrderActions(status, { teamOrderReady: false }), []);
  }
});

test("resident board exposes team-order guard fields from capability", () => {
  const capability = {
    ready: true,
    teamOrderTriggerProtectionEnabled: false,
    teamOrderGuardMultiplier: 3,
    teamOrderGuardExp: 15_000,
    accountHistoricalMaxTeamExp: 5_000,
  };
  const status = summarizeOrderFlowerStatus(syncAtResidentTotal(1), {
    teamOrderCapability: capability,
  });

  assert.equal(status.residentBoard.teamOrderGuardMultiplier, 3);
  assert.equal(status.residentBoard.teamOrderGuardExp, 15_000);
  assert.equal(status.residentBoard.accountHistoricalMaxTeamExp, 5_000);

  // 无 capability 时回退 null
  const plain = summarizeOrderFlowerStatus(syncAtResidentTotal(1), {});
  assert.equal(plain.residentBoard.teamOrderGuardMultiplier, null);
  assert.equal(plain.residentBoard.teamOrderGuardExp, null);
  assert.equal(plain.residentBoard.accountHistoricalMaxTeamExp, null);
});

test("summarizeOrderFlowerStatus uses business statistics for resident board stop when popup counts are missing", () => {
  const dayId = Date.parse("2026-06-16T00:00:00.000Z");
  const sync = {
    $usrTot: {
      data: { bag: { 23001: 99 } },
    },
    statisticsTot: {
      statisticsMap: {
        [dayId]: {
          dayId,
          orderFlowerFinishNum: 30,
          orderSatinFinishNum: 10,
          orderDecorateFinishNum: 9,
        },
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

  assert.equal(status.residentBoard.completedCount, 49);
  assert.equal(status.residentBoard.completedCountSource, "business-statistics");
  assert.equal(status.residentBoard.pauseSpecialOrders, true);
  assert.equal(status.satin.status, "resident-board-stop");
  assert.equal(status.decorate.status, "resident-board-stop");
  assert.deepEqual(getAutoSubmitOrderActions(status), []);
});

test("resident order daily target stops every order kind once the board reaches the cap", () => {
  const orderStatus = {
    residentBoard: {
      completedCount: 200,
      dailyTarget: { enabled: true, target: 200, reached: true },
    },
    satin: { canFinish: true, isVideo: false },
    decorate: { canFinish: true, isVideo: false },
    ordinary: {
      orders: [{ boxId: 8, canFinish: true, isVideo: false }],
    },
  };
  assert.deepEqual(getAutoSubmitOrderActions(orderStatus, { autoSubmitEnabled: true }), []);
});

test("resident order daily target keeps submitting below the cap", () => {
  const orderStatus = {
    residentBoard: {
      completedCount: 150,
      dailyTarget: { enabled: true, target: 200, reached: false },
    },
    satin: { canFinish: true, isVideo: false },
    decorate: { canFinish: true, isVideo: false },
    ordinary: {
      orders: [{ boxId: 8, canFinish: true, isVideo: false }],
    },
  };
  const actions = getAutoSubmitOrderActions(orderStatus, { autoSubmitEnabled: true });
  assert.equal(actions.filter((action) => action.kind === "ordinary").length, 1);
});

test("summarizeOrderFlowerStatus exposes the 200 per-day resident board target by default", () => {
  delete process.env.RESIDENT_ORDER_DAILY_TARGET;
  delete process.env.RESIDENT_ORDER_DAILY_TARGET_SCOPE;
  const status = summarizeOrderFlowerStatus({
    $usrTot: {
      cntMap: {
        105: { tdyCnt: 181, rTime: "2026-06-16T01:00:00.000Z" },
        109: { type: 109, tdyCnt: 11, rTime: "2026-06-16T01:00:00.000Z" },
        116: { type: 116, tdyCnt: 11, rTime: "2026-06-16T01:00:00.000Z" },
      },
    },
  }, { nowMs: NOW });
  // 普通 181 + 丝绸 10 + 建材 10 = 201，达到 200
  assert.equal(status.residentBoard.completedCount, 201);
  assert.equal(status.residentBoard.dailyTarget.enabled, true);
  assert.equal(status.residentBoard.dailyTarget.target, 200);
  assert.equal(status.residentBoard.dailyTarget.scope, "board");
  assert.equal(status.residentBoard.dailyTarget.reached, true);
  assert.equal(status.residentBoard.dailyTarget.remaining, 0);
});

test("resident order daily target can count only ordinary resident orders", () => {
  delete process.env.RESIDENT_ORDER_DAILY_TARGET;
  const sync = {
    $usrTot: {
      cntMap: {
        105: { tdyCnt: 150, rTime: "2026-06-16T01:00:00.000Z" },
        109: { type: 109, tdyCnt: 31, rTime: "2026-06-16T01:00:00.000Z" },
        116: { type: 116, tdyCnt: 31, rTime: "2026-06-16T01:00:00.000Z" },
      },
    },
  };
  const board = summarizeOrderFlowerStatus(sync, { nowMs: NOW });
  assert.equal(board.residentBoard.completedCount, 210);
  assert.equal(board.residentBoard.dailyTarget.reached, true);

  const ordinary = summarizeOrderFlowerStatus(sync, {
    nowMs: NOW,
    residentOrderDailyTargetScope: "ordinary",
  });
  assert.equal(ordinary.residentBoard.dailyTarget.scope, "ordinary");
  assert.equal(ordinary.residentBoard.dailyTarget.currentCount, 150);
  assert.equal(ordinary.residentBoard.dailyTarget.reached, false);
});

test("resident order daily target can be overridden or disabled", () => {
  const sync = {
    $usrTot: { cntMap: { 105: { tdyCnt: 50, rTime: "2026-06-16T01:00:00.000Z" } } },
  };
  const overridden = summarizeOrderFlowerStatus(sync, { nowMs: NOW, residentOrderDailyTarget: 40 });
  assert.equal(overridden.residentBoard.dailyTarget.target, 40);
  assert.equal(overridden.residentBoard.dailyTarget.reached, true);

  const disabled = summarizeOrderFlowerStatus(sync, { nowMs: NOW, residentOrderDailyTarget: 0 });
  assert.equal(disabled.residentBoard.dailyTarget.enabled, false);
  assert.equal(disabled.residentBoard.dailyTarget.reached, false);
});
