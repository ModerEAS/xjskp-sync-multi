// work/customer-order-vase-ownership.test.mjs — 顾客订单花瓶拥有判定回归测试
// 2026-12-21 用户批准：花瓶是永久解锁、不消耗，看 vaseTot.vaseMap 是否拥有；不看背包 bag[vaseId] 库存。
// 缺拥有数据时 fail-closed（按未拥有处理）。

import test from "node:test";
import assert from "node:assert/strict";
import { summarizeOrderCustomerStatus } from "./order-state.mjs";
import { NOW } from "./order-state-test-helpers.mjs";

const ART_ID = 300101;
const VASE_ID = 3061;
const FLOWER_IDS = [23057, 23058, 23059];

function customerArtConfig() {
  return {
    arts: {
      [ART_ID]: { id: ART_ID, vaseId: VASE_ID, flowerIds: FLOWER_IDS, cPrice: [[1002, 1]] },
    },
  };
}

function orderSync({ bag = {}, vaseTot, orderNum = 3 } = {}) {
  const sync = {
    $usrTot: {
      data: {
        bag: {
          [ART_ID]: 0,
          [VASE_ID]: 0,
          23057: 5,
          23058: 5,
          23059: 5,
          ...bag,
        },
      },
    },
    videoDouble: {
      eTime: "2026-06-16T02:05:00.000Z",
    },
    orderCustomerTot: {
      orderCustomer: {
        orderMap: {
          8: { artId: ART_ID, num: orderNum, cTime: "2026-06-16T01:50:00.000Z" },
        },
      },
    },
  };
  if (vaseTot !== undefined) sync.vaseTot = vaseTot;
  return sync;
}

function summarize(sync, options = {}) {
  return summarizeOrderCustomerStatus(sync, {
    nowMs: NOW,
    customerOrderFlowerCurrencyRewardReleaseMask: 2,
    flowerArtConfig: customerArtConfig(),
    ...options,
  });
}

test("customer order vase ownership: owns vase via vaseTot.vaseMap even when bag stock is 0 (not per-item)", () => {
  const status = summarize(orderSync({
    vaseTot: { vaseMap: { [VASE_ID]: { vaseId: VASE_ID } } },
    orderNum: 3,
  }));
  const order = status.orders[0];

  assert.equal(order.vaseId, VASE_ID);
  assert.equal(order.needVase, 1);
  assert.equal(order.haveVase, 1);
  assert.equal(order.missingVase, 0);
  assert.equal(order.hasEnoughVase, true);
  assert.equal(order.vaseOwned, true);
  assert.equal(order.vaseOwnershipKnown, true);
  assert.equal(order.vaseOwnershipSource, "vaseTot.vaseMap");
});

test("customer order vase ownership: bag vase stock does not count when vaseTot.vaseMap lacks the vase", () => {
  const status = summarize(orderSync({
    bag: { [VASE_ID]: 3 },
    vaseTot: { vaseMap: { 3001: { vaseId: 3001 } } },
  }));
  const order = status.orders[0];

  assert.equal(order.needVase, 1);
  assert.equal(order.haveVase, 0);
  assert.equal(order.missingVase, 1);
  assert.equal(order.hasEnoughVase, false);
  assert.equal(order.vaseOwned, false);
  assert.equal(order.vaseOwnershipKnown, true);
});

test("customer order vase ownership: missing vaseTot.vaseMap fails closed even when bag has stock", () => {
  const status = summarize(orderSync({ bag: { [VASE_ID]: 3 } }));
  const order = status.orders[0];

  assert.equal(order.haveVase, 0);
  assert.equal(order.needVase, 1);
  assert.equal(order.missingVase, 1);
  assert.equal(order.hasEnoughVase, false);
  assert.equal(order.vaseOwned, false);
  assert.equal(order.vaseOwnershipKnown, false);
  assert.equal(order.vaseOwnershipSource, "vaseTot.vaseMap-missing");
});

test("customer order vase ownership: no missing art keeps needVase 0 and hasEnoughVase true", () => {
  const status = summarize(orderSync({
    bag: { [ART_ID]: 2 },
    vaseTot: { vaseMap: { [VASE_ID]: { vaseId: VASE_ID } } },
    orderNum: 2,
  }));
  const order = status.orders[0];

  assert.equal(order.missingArt, 0);
  assert.equal(order.needVase, 0);
  assert.equal(order.haveVase, 1);
  assert.equal(order.missingVase, 0);
  assert.equal(order.hasEnoughVase, true);
  assert.equal(order.vaseOwned, true);
});

test("customer order vase ownership: recipe without valid vaseId keeps vase fields null", () => {
  const status = summarize(orderSync({ orderNum: 2 }), {
    flowerArtConfig: { arts: { [ART_ID]: { id: ART_ID, vaseId: null, flowerIds: [] } } },
  });
  const order = status.orders[0];

  assert.equal(order.needVase, 0);
  assert.equal(order.haveVase, null);
  assert.equal(order.missingVase, null);
  assert.equal(order.hasEnoughVase, false);
  assert.equal(order.vaseOwned, null);
  assert.equal(order.vaseOwnershipKnown, null);
  assert.equal(order.vaseOwnershipSource, null);
});

test("customer order vase ownership: explicit ownedVaseIds option overrides sync", () => {
  const status = summarize(
    orderSync({ vaseTot: { vaseMap: { 3001: { vaseId: 3001 } } } }),
    { ownedVaseIds: [VASE_ID] },
  );
  const order = status.orders[0];

  assert.equal(order.vaseOwned, true);
  assert.equal(order.vaseOwnershipKnown, true);
  assert.equal(order.vaseOwnershipSource, "ownedVaseIds");
  assert.equal(order.hasEnoughVase, true);
  assert.equal(order.missingVase, 0);
});

test("customer order vase ownership: Map vaseMap with mixed-case entry resolves through flower rack helper", () => {
  const status = summarize(orderSync({
    vaseTot: { vaseMap: new Map([["3061", { VaseId: VASE_ID }]]) },
  }));
  const order = status.orders[0];

  assert.equal(order.vaseOwned, true);
  assert.equal(order.hasEnoughVase, true);
});
