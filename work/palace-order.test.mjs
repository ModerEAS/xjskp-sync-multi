// work/palace-order.test.mjs — order-state 测试拆分：palace-order 场景
// 每条测试原样搬自 work/order-state.test.mjs（断言未改）。

import test from "node:test";
import assert from "node:assert/strict";
import {
  getAutoSubmitPalaceOrderActions,
  getPalaceReservedFlowerBag,
  summarizeOrderPalaceStatus,
} from "./order-state.mjs";
import { NOW } from "./order-state-test-helpers.mjs";

test("summarizeOrderPalaceStatus submits when double gold and flower stock are enough", () => {
  const sync = {
    $usrTot: {
      data: {
        bag: {
          23002: 45,
        },
      },
    },
    videoDouble: {
      eTime: "2026-06-16T02:05:00.000Z",
    },
    orderPalaceTot: {
      orderPalace: {
        flowerId: 23002,
        num: 40,
        isFinish: false,
        cTime: "2026-06-16T01:50:00.000Z",
      },
    },
  };

  const status = summarizeOrderPalaceStatus(sync, {
    nowMs: NOW,
    nameMap: { 23002: "Palace Flower" },
  });

  assert.equal(status.exists, true);
  assert.equal(status.status, "ready");
  assert.equal(status.canFinish, true);
  assert.equal(status.have, 45);
  assert.equal(status.need, 40);
  assert.deepEqual(getAutoSubmitPalaceOrderActions(status), [
    {
      kind: "palace",
      iface: "gs.orderPalace.finishOrder",
      args: {},
      reason: "double-gold-flower-stock-ready",
      flowerId: 23002,
      need: 40,
      have: 45,
    },
  ]);
});

test("summarizeOrderPalaceStatus waits for double gold by default", () => {
  const sync = {
    $usrTot: {
      data: {
        bag: {
          23002: 45,
        },
      },
    },
    videoDouble: {
      eTime: "2026-06-16T02:00:30.000Z",
    },
    orderPalaceTot: {
      orderPalace: {
        flowerId: 23002,
        num: 40,
      },
    },
  };

  const status = summarizeOrderPalaceStatus(sync, {
    nowMs: NOW,
    nameMap: { 23002: "Palace Flower" },
  });

  // r128：用户明确要求宫廷订单也做双倍金币；默认不再忽略，剩余 30s < 60s 余量必须等。
  assert.equal(status.status, "waiting-double-gold");
  assert.equal(status.canFinish, false);
  assert.equal(status.doubleGoldGate.enforced, true);
  assert.equal(getAutoSubmitPalaceOrderActions(status).length, 0);
});

test("summarizeOrderPalaceStatus keeps the double gold gate when explicitly required", () => {
  const sync = {
    $usrTot: { data: { bag: { 23002: 45 } } },
    videoDouble: { eTime: "2026-06-16T02:00:30.000Z" },
    orderPalaceTot: { orderPalace: { flowerId: 23002, num: 40 } },
  };

  const status = summarizeOrderPalaceStatus(sync, {
    nowMs: NOW,
    nameMap: { 23002: "Palace Flower" },
    ignoreDoubleGold: false,
  });

  assert.equal(status.status, "waiting-double-gold");
  assert.equal(status.canFinish, false);
  assert.equal(status.doubleGoldGate.enforced, true);
  assert.deepEqual(getAutoSubmitPalaceOrderActions(status), []);
});

test("summarizeOrderPalaceStatus waits when palace flower stock is not enough", () => {
  const sync = {
    $usrTot: {
      data: {
        bag: {
          23002: 15,
        },
      },
    },
    videoDouble: {
      eTime: "2026-06-16T02:05:00.000Z",
    },
    orderPalaceTot: {
      orderPalace: {
        flowerId: 23002,
        num: 40,
      },
    },
  };

  const status = summarizeOrderPalaceStatus(sync, {
    nowMs: NOW,
    nameMap: { 23002: "Palace Flower" },
  });

  assert.equal(status.status, "missing-flowers");
  assert.equal(status.canFinish, false);
  assert.equal(status.missing, 25);
  assert.deepEqual(getAutoSubmitPalaceOrderActions(status), []);
});

test("getPalaceReservedFlowerBag holds back only the palace shortage", () => {
  const sync = {
    $usrTot: { data: { bag: { 23002: 600, 23003: 80 } } },
    orderPalaceTot: { orderPalace: { flowerId: 23002, num: 500 } },
  };
  const bag = getPalaceReservedFlowerBag(sync);
  // 600 里 500 留给宫廷，剩 100 才允许别的订单使用
  assert.equal(Number(bag[23002]), 100);
  assert.equal(Number(bag[23003]), 80);
});

test("getPalaceReservedFlowerBag locks the whole palace flower when stock is short", () => {
  const sync = {
    $usrTot: { data: { bag: { 23002: 179 } } },
    orderPalaceTot: { orderPalace: { flowerId: 23002, num: 500 } },
  };
  const bag = getPalaceReservedFlowerBag(sync);
  assert.equal(Number(bag[23002]), 0);
});

test("getPalaceReservedFlowerBag stops reserving once the palace order is finished", () => {
  const sync = {
    $usrTot: { data: { bag: { 23002: 600 } } },
    orderPalaceTot: { orderPalace: { flowerId: 23002, num: 500, isFinish: true } },
  };
  const bag = getPalaceReservedFlowerBag(sync);
  assert.equal(Number(bag[23002]), 600);
});
