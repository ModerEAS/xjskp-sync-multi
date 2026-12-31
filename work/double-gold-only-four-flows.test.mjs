// r128 四类金币流程：只在双倍金币有效且余量充足时完成/收取；准备动作仍可继续。
import test from "node:test";
import assert from "node:assert/strict";

import {
  getAutoSubmitCustomerOrderActions,
  getAutoSubmitOrderActions,
  getAutoSubmitPalaceOrderActions,
  summarizeOrderCustomerStatus,
  summarizeOrderFlowerStatus,
  summarizeOrderPalaceStatus,
} from "./order-state.mjs";
import { FLOWER_RACK_IFACES, summarizeFlowerRackStatus } from "./flower-rack-state.mjs";
import { NOW } from "./order-state-test-helpers.mjs";
import {
  EXPECTED_DEFAULT_RACK_ART_ID,
  makeNonDoubleGoldSync,
  makeSync,
  matureRackMap,
} from "./flower-rack-state-test-support.mjs";

const FLOWER_ART_CONFIG = {
  arts: {
    300101: { id: 300101, vaseId: 3061, flowerIds: [23057, 23058, 23059], cPrice: [[1002, 1]] },
  },
};

function customerSync({ remainingMs, stock = 1 } = {}) {
  const sync = {
    $usrTot: { data: { bag: { 300101: stock, 3061: 2, 23057: 2, 23058: 2, 23059: 2 } } },
    orderCustomerTot: {
      orderCustomer: {
        orderMap: { 8: { artId: 300101, num: stock === 0 ? 2 : 1, cTime: "2026-06-16T01:50:00.000Z" } },
      },
    },
  };
  if (remainingMs != null) sync.videoDouble = { eTime: new Date(NOW + remainingMs).toISOString() };
  return sync;
}

function customerStatus(sync, mask = 1) {
  return summarizeOrderCustomerStatus(sync, {
    nowMs: NOW,
    customerOrderFlowerCurrencyRewardReleaseMask: mask,
    flowerArtConfig: FLOWER_ART_CONFIG,
  });
}

function residentSync({ remainingMs, extra = {} } = {}) {
  const sync = {
    $usrTot: {
      data: { bag: { 23001: 10 } },
      cntMap: { 105: { type: 105, tdyCnt: 1, rTime: "2026-06-16T01:00:00.000Z" } },
    },
    orderFlowerTot: {
      orderFlower: {
        orderMap: {
          201: { boxId: 201, flowers: [[23001, 1]], isVideo: 0, cdTime: "2026-06-16T01:00:00.000Z" },
          ...extra,
        },
      },
    },
  };
  if (remainingMs != null) sync.videoDouble = { eTime: new Date(NOW + remainingMs).toISOString() };
  return sync;
}

function residentStatus(sync) {
  return summarizeOrderFlowerStatus(sync, {
    nowMs: NOW,
    nameMap: { 23001: "白百合" },
    residentOrderDailyTarget: 0,
  });
}

function palaceSync({ remainingMs } = {}) {
  const sync = {
    $usrTot: { data: { bag: { 23002: 45 } } },
    orderPalaceTot: {
      orderPalace: {
        flowerId: 23002,
        num: 40,
        isFinish: false,
        cTime: "2026-06-16T01:50:00.000Z",
      },
    },
  };
  if (remainingMs != null) sync.videoDouble = { eTime: new Date(NOW + remainingMs).toISOString() };
  return sync;
}

const RACK_TARGET_CONFIG = {
  arts: {
    [EXPECTED_DEFAULT_RACK_ART_ID]: {
      id: EXPECTED_DEFAULT_RACK_ART_ID,
      vaseId: 5001,
      flowerIds: [23001],
      sPrice: [11, 872],
    },
  },
};

// ---------- 顾客订单 ----------
test("customer order: no buff or below 60s margin yields waiting-double-gold and zero finish/reject-free actions", () => {
  for (const remainingMs of [null, 59_999]) {
    const status = customerStatus(customerSync({ remainingMs }));
    assert.equal(status.doubleGoldGate.ready, false);
    assert.equal(status.orders[0].status, "waiting-double-gold");
    assert.equal(status.orders[0].statusText, "等待双倍金币");
    assert.equal(status.orders[0].canFinish, false);
    assert.deepEqual(getAutoSubmitCustomerOrderActions(status), []);
    assert.equal(status.waitingDoubleGoldCount, 1);
  }
});

test("customer order: exactly 60s remaining is allowed; one ms later the same sync is blocked", () => {
  const sync = customerSync({ remainingMs: 60_000 });
  const allowed = customerStatus(sync);
  assert.equal(allowed.doubleGoldGate.ready, true);
  assert.equal(allowed.orders[0].status, "ready");
  assert.equal(allowed.orders[0].canFinish, true);
  const actions = getAutoSubmitCustomerOrderActions(allowed);
  assert.deepEqual(actions.map((action) => action.steps[0].type), ["finishCustomerOrder"]);
  const later = summarizeOrderCustomerStatus(sync, {
    nowMs: NOW + 1,
    customerOrderFlowerCurrencyRewardReleaseMask: 1,
    flowerArtConfig: FLOWER_ART_CONFIG,
  });
  assert.equal(later.doubleGoldGate.remainingMs, 59_999);
  assert.equal(later.orders[0].status, "waiting-double-gold");
  assert.deepEqual(getAutoSubmitCustomerOrderActions(later), []);
});

test("customer order: refreshed eTime extends the allowed window after an earlier action", () => {
  const sync = customerSync({ remainingMs: 60_000 });
  sync.videoDouble = { eTime: new Date(NOW + 240_000).toISOString() };
  const refreshed = customerStatus(sync);
  assert.equal(refreshed.doubleGoldGate.remainingMs, 240_000);
  assert.equal(refreshed.doubleGoldGate.ready, true);
  assert.equal(refreshed.orders[0].status, "ready");
  assert.equal(getAutoSubmitCustomerOrderActions(refreshed).length, 1);
});

test("customer order: making flower art is still planned while waiting for double gold", () => {
  const status = customerStatus(customerSync({ remainingMs: null, stock: 0 }), 2);
  assert.equal(status.doubleGoldGate.ready, false);
  assert.equal(status.orders[0].status, "make-art-ready");
  const actions = getAutoSubmitCustomerOrderActions(status);
  assert.equal(actions.length, 1);
  assert.equal(actions[0].finalizesOrder, false);
  assert.deepEqual(actions[0].steps.map((step) => step.type), ["makeFlowerArt"]);
});

// ---------- 居民普通订单 ----------
test("ordinary resident order: no buff or below 60s margin yields no ordinary finish action", () => {
  for (const remainingMs of [null, 59_999]) {
    const status = residentStatus(residentSync({ remainingMs }));
    assert.equal(status.doubleGoldGate.ready, false);
    const order = status.ordinary.orders.find((row) => row.boxId === 201);
    assert.equal(order.status, "waiting-double-gold");
    assert.equal(order.canFinish, false);
    assert.equal(status.ordinary.waitingDoubleGoldCount, 1);
    const actions = getAutoSubmitOrderActions(status, { autoSubmitEnabled: true });
    assert.deepEqual(actions.filter((a) => a.kind === "ordinary"), []);
  }
});

test("ordinary resident order: allowed at exactly 60s and blocked after time advances", () => {
  const sync = residentSync({ remainingMs: 60_000 });
  const allowed = residentStatus(sync);
  assert.equal(allowed.doubleGoldGate.ready, true);
  const order = allowed.ordinary.orders.find((row) => row.boxId === 201);
  assert.equal(order.status, "ready");
  assert.equal(order.canFinish, true);
  const actions = getAutoSubmitOrderActions(allowed, { autoSubmitEnabled: true });
  assert.deepEqual(actions.map((a) => [a.kind, a.boxId]), [["ordinary", 201]]);
  const later = summarizeOrderFlowerStatus(sync, { nowMs: NOW + 1, nameMap: { 23001: "白百合" }, residentOrderDailyTarget: 0 });
  assert.equal(later.doubleGoldGate.remainingMs, 59_999);
  assert.equal(later.ordinary.orders.find((row) => row.boxId === 201).status, "waiting-double-gold");
  assert.deepEqual(getAutoSubmitOrderActions(later, { autoSubmitEnabled: true }), []);
});

test("ordinary resident order gate does not block special orders in the same status", () => {
  const sync = residentSync({ remainingMs: null });
  sync.orderFlowerTot.orderFlower.orderSatin = {
    flowers: [[23001, 3]], finishCnt: 9, isVideo: 0,
    cTime: "2026-06-16T01:00:00.000Z", cdTime: "2026-06-16T01:00:00.000Z",
  };
  const status = residentStatus(sync);
  const ordinary = status.ordinary.orders.find((row) => row.boxId === 201);
  assert.equal(ordinary.status, "waiting-double-gold");
  assert.equal(status.satin.canFinish, true);
  const actions = getAutoSubmitOrderActions(status, { autoSubmitEnabled: true });
  assert.ok(actions.some((a) => a.kind === "satin"));
  assert.ok(!actions.some((a) => a.kind === "ordinary"));
});

// ---------- 宫廷订单 ----------
test("palace order: default now waits without buff; below margin waits too; no finish action", () => {
  for (const remainingMs of [null, 59_999]) {
    const status = summarizeOrderPalaceStatus(palaceSync({ remainingMs }), { nowMs: NOW, nameMap: { 23002: "宫花" } });
    assert.equal(status.doubleGoldGate.ready, false);
    assert.equal(status.doubleGoldGate.enforced, true);
    assert.equal(status.status, "waiting-double-gold");
    assert.equal(status.canFinish, false);
    assert.deepEqual(getAutoSubmitPalaceOrderActions(status), []);
  }
});

test("palace order: exactly 60s allowed, one ms later blocked, explicit ignore still restores old escape", () => {
  const sync = palaceSync({ remainingMs: 60_000 });
  const allowed = summarizeOrderPalaceStatus(sync, { nowMs: NOW, nameMap: { 23002: "宫花" } });
  assert.equal(allowed.doubleGoldGate.ready, true);
  assert.equal(allowed.status, "ready");
  assert.equal(getAutoSubmitPalaceOrderActions(allowed).length, 1);
  const later = summarizeOrderPalaceStatus(sync, { nowMs: NOW + 1, nameMap: { 23002: "宫花" } });
  assert.equal(later.status, "waiting-double-gold");
  assert.equal(getAutoSubmitPalaceOrderActions(later).length, 0);
  const escaped = summarizeOrderPalaceStatus(palaceSync({ remainingMs: null }), { nowMs: NOW, ignoreDoubleGold: true });
  assert.equal(escaped.doubleGoldGate.enforced, false);
  assert.equal(escaped.status, "ready");
  assert.equal(getAutoSubmitPalaceOrderActions(escaped).length, 1);
});

// ---------- 花艺 / 花架 ----------
function rackStatus(sync, extra = {}) {
  return summarizeFlowerRackStatus(sync, {
    nowMs: NOW,
    targetArtId: EXPECTED_DEFAULT_RACK_ART_ID,
    flowerArtConfig: RACK_TARGET_CONFIG,
    ...extra,
  });
}

test("flower rack: no buff or exactly 60s remaining blocks every recvSellMoney and keeps racks out of sellMap", () => {
  for (const options of [null, { doubleGoldRemainingMs: 60_000 }]) {
    const sync = options == null
      ? makeNonDoubleGoldSync({ targetArtCount: 72, rackMap: matureRackMap(NOW, 6) })
      : makeSync({ nowMs: NOW, doubleGoldRemainingMs: options.doubleGoldRemainingMs, targetArtCount: 72, rackMap: matureRackMap(NOW, 6) });
    const status = rackStatus(sync);
    assert.equal(status.doubleGoldGate.ready, false);
    assert.equal(status.collectableCount, 6);
    assert.equal(status.blockedCollectableCount, 6);
    assert.equal(status.receivedCount, 0);
    assert.equal(status.actions.filter((a) => a.type === "recvSellMoney").length, 0);
    assert.equal(status.sellPlanCount, 0);
    assert.equal(status.actions.some((a) => a.type === "sell"), false);
    assert.equal(status.actions.some((a) => a.iface === FLOWER_RACK_IFACES.recvSellMoney), false);
  }
});

test("flower rack: 60_001ms remaining allows per-rack collection; after 2ms the same sync is blocked", () => {
  const sync = makeSync({ nowMs: NOW, doubleGoldRemainingMs: 60_001, targetArtCount: 72, rackMap: matureRackMap(NOW, 2) });
  const allowed = rackStatus(sync);
  assert.equal(allowed.doubleGoldGate.ready, true);
  assert.equal(allowed.blockedCollectableCount, 0);
  assert.equal(allowed.receivedCount, 2);
  assert.deepEqual(allowed.actions.filter((a) => a.type === "recvSellMoney").map((a) => a.args.rackId), [1, 2]);
  const later = summarizeFlowerRackStatus(sync, { nowMs: NOW + 2, targetArtId: EXPECTED_DEFAULT_RACK_ART_ID, flowerArtConfig: RACK_TARGET_CONFIG });
  assert.equal(later.doubleGoldGate.remainingMs, 59_999);
  assert.equal(later.receivedCount, 0);
  assert.equal(later.blockedCollectableCount, 2);
});

test("flower rack: with no buff real empty racks still get makeFlowerArt and sellOneKey; only blocked collectable racks are excluded", () => {
  const nowMs = NOW;
  const sync = {
    $usrTot: { data: { bag: { 300101: 60, 3001: 12, 23001: 12, 23002: 12, 23003: 12 } } },
    flowerRackTot: { flowerRackMap: { 1: { rackId: 1 }, 7: matureRackMap(nowMs, 1)[1] } },
  };
  const status = summarizeFlowerRackStatus(sync, {
    nowMs,
    targetArtId: 300101,
    flowerArtConfig: { arts: { 300101: { id: 300101, vaseId: 3001, flowerIds: [23001, 23002, 23003], sPrice: [11, 321] } } },
  });
  assert.equal(status.doubleGoldGate.ready, false);
  assert.equal(status.blockedCollectableCount, 1);
  assert.equal(status.receivedCount, 0);
  assert.equal(status.sellPlanCount, 1);
  assert.deepEqual(status.actions.map((a) => a.type), ["makeFlowerArt", "sell"]);
  const sell = status.actions.find((a) => a.type === "sell");
  assert.equal(sell.iface, FLOWER_RACK_IFACES.sellOneKey);
  assert.deepEqual(Object.keys(sell.args.sellMap).map(Number), [1]);
});
