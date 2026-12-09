// work/special-order.test.mjs — order-state 测试拆分：special-order 场景
// 每条测试原样搬自 work/order-state.test.mjs（断言未改）。

import test from "node:test";
import assert from "node:assert/strict";
import {
  getAutoSubmitOrderActions,
  markSpecialOrderStockRejection,
  summarizeOrderFlowerStatus,
} from "./order-state.mjs";
import { NOW } from "./order-state-test-helpers.mjs";

test("special order stock rejection fails closed until stock increases or the order changes", () => {
  const sync = {
    $usrTot: {
      data: {
        bag: {
          23001: 80,
          23002: 3,
        },
      },
    },
    orderFlowerTot: {
      orderFlower: {
        orderSatin: {
          flowers: [[23001, 1]],
          finishCnt: 63,
          isVideo: 0,
          cdTime: "2026-06-16T01:00:00.000Z",
          cTime: "2026-06-16T00:30:00.000Z",
        },
      },
    },
  };
  const marked = markSpecialOrderStockRejection(sync, "satin", 23001, {
    nowMs: NOW,
    code: 301,
  });

  const blocked = summarizeOrderFlowerStatus(marked, { nowMs: NOW }).satin;
  assert.equal(blocked.status, "server-confirmed-out-of-stock");
  assert.equal(blocked.statusText, "服务端确认缺货");
  assert.equal(blocked.canFinish, false);
  assert.equal(blocked.serverConfirmedOutOfStock, true);
  assert.deepEqual(blocked.stockRejection, {
    code: 301,
    itemId: 23001,
    need: 1,
    observedHave: 80,
    currentHave: 80,
    confirmedAt: new Date(NOW).toISOString(),
    exactHaveKnown: false,
    reason: "server-confirmed-out-of-stock",
  });
  assert.deepEqual(getAutoSubmitOrderActions(summarizeOrderFlowerStatus(marked, { nowMs: NOW })), []);

  const exactShortage = summarizeOrderFlowerStatus({
    ...marked,
    $usrTot: {
      ...marked.$usrTot,
      data: {
        ...marked.$usrTot.data,
        bag: { ...marked.$usrTot.data.bag, 23001: 0 },
      },
    },
  }, { nowMs: NOW }).satin;
  assert.equal(exactShortage.status, "missing-items");
  assert.equal(exactShortage.requirements[0].have, 0);
  assert.equal(exactShortage.stockRejection.exactHaveKnown, true);

  const replenished = summarizeOrderFlowerStatus({
    ...marked,
    $usrTot: {
      ...marked.$usrTot,
      data: {
        ...marked.$usrTot.data,
        bag: { ...marked.$usrTot.data.bag, 23001: 81 },
      },
    },
  }, { nowMs: NOW }).satin;
  assert.equal(replenished.status, "ready");
  assert.equal(replenished.canFinish, true);
  assert.equal(replenished.stockRejection, null);

  const nextOrder = summarizeOrderFlowerStatus({
    ...marked,
    orderFlowerTot: {
      orderFlower: {
        orderSatin: {
          flowers: [[23002, 1]],
          finishCnt: 64,
          isVideo: 0,
          cdTime: "2026-06-16T01:00:00.000Z",
          cTime: "2026-06-16T01:30:00.000Z",
        },
      },
    },
  }, { nowMs: NOW }).satin;
  assert.equal(nextOrder.status, "ready");
  assert.equal(nextOrder.canFinish, true);
  assert.equal(nextOrder.stockRejection, null);
});

test("summarizeOrderFlowerStatus blocks satin and decorate orders at the daily limit", () => {
  const dayId = Date.parse("2026-06-16T00:00:00.000Z");
  const sync = {
    $usrTot: {
      data: { bag: { 23001: 99 } },
      cntMap: {
        109: { type: 109, tdyCnt: 121, totCnt: 220, rTime: "2026-06-16T01:00:00.000Z" },
        116: { type: 116, tdyCnt: 121, totCnt: 220, rTime: "2026-06-16T01:00:00.000Z" },
      },
    },
    statisticsTot: {
      statisticsMap: {
        [dayId]: {
          dayId,
          orderDecorateFinishNum: 120,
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

  const status = summarizeOrderFlowerStatus(sync, { nowMs: NOW, nameMap: { 23001: "白百合" } });

  assert.equal(status.satin.completedCount, 120);
  assert.equal(status.satin.dailyLimit, 120);
  assert.equal(status.satin.status, "daily-limit");
  assert.equal(status.satin.statusText, "已达上限");
  assert.equal(status.satin.canFinish, false);

  assert.equal(status.decorate.completedCount, 120);
  assert.equal(status.decorate.dailyLimit, 120);
  assert.equal(status.decorate.status, "daily-limit");
  assert.equal(status.decorate.statusText, "已达上限");
  assert.equal(status.decorate.canFinish, false);

  assert.deepEqual(getAutoSubmitOrderActions(status), []);
});

test("summarizeOrderFlowerStatus pauses satin and decorate at resident board trigger totals", () => {
  for (const total of [49, 99]) {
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

    assert.equal(status.residentBoard.completedCount, total);
    assert.equal(status.residentBoard.pauseSpecialOrders, true);
    assert.equal(status.satin.status, "resident-board-stop");
    assert.equal(status.satin.canFinish, false);
    assert.equal(status.decorate.status, "resident-board-stop");
    assert.equal(status.decorate.canFinish, false);
    assert.deepEqual(getAutoSubmitOrderActions(status), []);
  }
});

test("summarizeOrderFlowerStatus reports video orders before resident board stop reasons", () => {
  const sync = {
    $usrTot: {
      data: { bag: { 23001: 99 } },
      cntMap: {
        105: { type: 105, tdyCnt: 42, rTime: "2026-06-16T01:00:00.000Z" },
        109: { type: 109, tdyCnt: 4, rTime: "2026-06-16T01:00:00.000Z" },
        116: { type: 116, tdyCnt: 5, rTime: "2026-06-16T01:00:00.000Z" },
      },
    },
    orderFlowerTot: {
      orderFlower: {
        orderSatin: {
          flowers: [[23001, 3]],
          finishCnt: 0,
          isVideo: 1,
          cTime: "2026-06-16T01:00:00.000Z",
          cdTime: "2026-06-16T01:00:00.000Z",
        },
        orderDecorate: {
          flowers: [[23001, 3]],
          finishCnt: 0,
          isVideo: 1,
          cTime: "2026-06-16T01:00:00.000Z",
          cdTime: "2026-06-16T01:00:00.000Z",
        },
      },
    },
  };

  const status = summarizeOrderFlowerStatus(sync, { nowMs: NOW });

  assert.equal(status.residentBoard.completedCount, 49);
  assert.equal(status.residentBoard.pauseSpecialOrders, true);
  assert.equal(status.satin.status, "video");
  assert.equal(status.satin.statusText, "视频订单");
  assert.equal(status.decorate.status, "video");
  assert.equal(status.decorate.statusText, "视频订单");
});

test("getAutoSubmitOrderActions submits only ready non-video special orders", () => {
  const actions = getAutoSubmitOrderActions({
    residentBoard: { completedCount: 0 },
    satin: {
      kind: "satin",
      status: "ready",
      canFinish: true,
      isVideo: false,
    },
    decorate: {
      kind: "decorate",
      status: "video",
      canFinish: false,
      isVideo: true,
    },
  });

  assert.deepEqual(actions, [
    {
      kind: "satin",
      iface: "gs.orderFlower.finishSatinOrder",
      reason: "ready-non-video",
      residentBoardTotalBefore: 0,
      residentBoardTotalAfter: 1,
      residentBoardNextTeamTriggerCount: 50,
      teamTriggerAvoided: false,
    },
  ]);
});

test("summarizeOrderFlowerStatus fails closed for incomplete special-order authority fields", () => {
  const base = {
    $usrTot: { data: { bag: { 23001: 3 } } },
    orderFlowerTot: { orderFlower: { orderSatin: {
      flowers: [[23001, 3]], finishCnt: 1, isVideo: 0,
      cTime: "2026-06-16T01:00:00.000Z", cdTime: "2026-06-16T01:00:00.000Z",
    } } },
  };
  for (const [field, value] of [
    ["finishCnt", null], ["isVideo", " "], ["cTime", "invalid"], ["cdTime", Number.NaN],
  ]) {
    const status = summarizeOrderFlowerStatus({
      ...base,
      orderFlowerTot: { orderFlower: { orderSatin: {
        ...base.orderFlowerTot.orderFlower.orderSatin,
        [field]: value,
      } } },
    }, { nowMs: NOW });
    assert.equal(status.satin.status, "invalid");
    assert.equal(status.satin.canFinish, false);
  }
});
