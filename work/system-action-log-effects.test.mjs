import test from "node:test";
import assert from "node:assert/strict";

import { buildActionLogEntries } from "./system/action-log-describe.mjs";

const BASE_MS = Date.UTC(2026, 11, 8, 9, 0, 0);

function entriesFor(values) {
  const blocks = values.map((value, index) => ({ index, value }));
  const timestamps = blocks.map((block) => BASE_MS + block.index * 1000);
  return buildActionLogEntries({
    blocks,
    timestamps,
    flowerNames: {},
    file: "auto-plant-20261208-170000.log",
  });
}

function finishOrder(cycle, customerStep) {
  return {
    step: "customerOrderActionResponse",
    cycle,
    customerStep,
    type: "finishCustomerOrder",
    iface: "gs.orderCustomer.finishOrder",
    success: true,
    failureCategory: null,
    dsName: "G.ISyncData",
    err: null,
  };
}

function historyUpdated(cycle, customerStep, reward) {
  return {
    step: "customerOrderFlowerCurrencyHistoryUpdated",
    cycle,
    customerStep,
    reward,
    updated: true,
    reason: "new-max",
    historicalMaxReward: reward,
  };
}

function assertSingleFlowerEffect(entry, reward) {
  const flower = entry.effects.find((effect) => effect.label === "花坊币");
  assert.deepEqual(flower, {
    label: "花坊币",
    from: null,
    to: null,
    delta: reward,
    text: "花坊币 +" + reward,
  });
  assert.equal(entry.effects.filter((effect) => effect.label === "花坊币").length, 1);
}

test("顾客订单完成：花坊币奖励 1/2/3 只附到对应的成功完成条目一次", () => {
  for (const reward of [1, 2, 3]) {
    const entries = entriesFor([
      finishOrder(5, 1),
      historyUpdated(5, 1, reward),
      historyUpdated(5, 1, reward === 3 ? 1 : 3),
    ]);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].label, "完成顾客订单");
    assert.equal(entries[0].status, "ok");
    assert.equal(entries[0].check, false);
    assert.equal(entries[0].effectsText, "花坊币 +" + reward);
    assertSingleFlowerEffect(entries[0], reward);
    assert.doesNotMatch(entries[0].effectsText, /npc|customerStep|\.mjs|account/i);
  }
});

test("顾客订单连续完成：各笔花坊币只挂到各自 cycle/customerStep 的条目", () => {
  const entries = entriesFor([
    finishOrder(5, 1),
    historyUpdated(5, 1, 1),
    finishOrder(5, 2),
    historyUpdated(5, 2, 3),
  ]);
  assert.equal(entries.length, 2);
  assertSingleFlowerEffect(entries[0], 1);
  assertSingleFlowerEffect(entries[1], 3);
  assert.equal(entries[0].effectsText, "花坊币 +1");
  assert.equal(entries[1].effectsText, "花坊币 +3");
});

test("顾客订单花坊币低于历史最高价时（updated=false）仍按本次已完成奖励显示", () => {
  const entries = entriesFor([
    finishOrder(5, 4),
    { ...historyUpdated(5, 4, 1), updated: false, reason: "not-new-high" },
  ]);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].effectsText, "花坊币 +1");
});

test("顾客订单成功拒绝：显示无资源变化且不被后续 history 更新加正面奖励", () => {
  const entries = entriesFor([
    {
      step: "customerOrderActionResponse",
      cycle: 6,
      customerStep: 1,
      type: "rejectCustomerOrder",
      iface: "gs.orderCustomer.rejectOrder",
      success: true,
      failureCategory: null,
      dsName: "G.ISyncData",
      err: null,
    },
    {
      step: "customerOrderActionStepDone",
      cycle: 6,
      customerStep: 1,
      type: "rejectCustomerOrder",
      outcomeText: "已拒绝",
    },
    historyUpdated(6, 1, 2),
  ]);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].status, "ok");
  assert.equal(entries[0].effectsText, "无资源变化");
  assert.deepEqual(entries[0].effects, []);
});

test("顾客订单制作花艺并终结订单：stepDone 合并后仍把花坊币接到同一笔成功条目", () => {
  const entries = entriesFor([
    {
      ...finishOrder(6, 3),
      type: "makeFlowerArt",
      iface: "gs.orderCustomer.makeFlowerArt",
    },
    {
      step: "customerOrderActionStepDone",
      cycle: 6,
      customerStep: 3,
      type: "makeFlowerArt",
      outcomeText: "制作完成，订单已提交",
    },
    historyUpdated(6, 3, 2),
  ]);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].label, "为顾客制作花艺（制作完成，订单已提交）");
  assert.equal(entries[0].effectsText, "花坊币 +2");
  assertSingleFlowerEffect(entries[0], 2);
});

test("顾客订单失败、未发奖或缺少对应成功条目时，不附花坊币正面奖励", () => {
  const failed = entriesFor([
    {
      step: "customerOrderActionResponse",
      cycle: 7,
      customerStep: 1,
      type: "finishCustomerOrder",
      iface: "gs.orderCustomer.finishOrder",
      success: false,
      failureCategory: "business-rejected",
      warn: "order failed",
    },
    historyUpdated(7, 1, 2),
  ]);
  assert.equal(failed.length, 1);
  assert.equal(failed[0].status, "error");
  assert.equal(failed[0].effects.some((effect) => effect.label === "花坊币"), false);
  assert.equal(failed[0].effectsText, "资源变化未记录");

  const noUpdate = entriesFor([finishOrder(7, 1)]);
  assert.equal(noUpdate.length, 1);
  assert.deepEqual(noUpdate[0].effects, []);
  assert.equal(noUpdate[0].effectsText, "资源变化未记录");

  const orphanUpdate = entriesFor([historyUpdated(7, 1, 3)]);
  assert.equal(orphanUpdate.length, 0);
});

test("顾客订单：history 更新的 cycle/customerStep 不匹配或 reward 非法时不猜、不挂", () => {
  const mismatchStep = entriesFor([
    finishOrder(8, 1),
    historyUpdated(8, 2, 2),
  ]);
  assert.equal(mismatchStep.length, 1);
  assert.equal(mismatchStep[0].effects.some((effect) => effect.label === "花坊币"), false);
  assert.equal(mismatchStep[0].effectsText, "资源变化未记录");

  const mismatchCycle = entriesFor([
    finishOrder(8, 1),
    historyUpdated(9, 1, 2),
  ]);
  assert.equal(mismatchCycle.length, 1);
  assert.equal(mismatchCycle[0].effects.some((effect) => effect.label === "花坊币"), false);

  for (const reward of [0, -1, 1.5, "abc", null, undefined]) {
    const invalid = entriesFor([finishOrder(8, 1), historyUpdated(8, 1, reward)]);
    assert.equal(invalid.length, 1);
    assert.equal(invalid[0].effects.some((effect) => effect.label === "花坊币"), false, "invalid reward " + String(reward));
  }
});

test("顾客订单：花坊币不抢走紧随其后的经验审计，经验仍然只挂到完成动作", () => {
  const entries = entriesFor([
    {
      step: "experienceSettlementAudit",
      cycle: 10,
      iface: "gs.orderCustomer.finishOrder",
      actualExpDelta: 831,
      beforeExp: 1000,
      resolvedExp: 1831,
    },
    finishOrder(10, 1),
    historyUpdated(10, 1, 2),
  ]);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].effectsText, "经验 +831，花坊币 +2");
  assert.deepEqual(entries[0].effects.map((effect) => effect.label), ["经验", "花坊币"]);
});

function upgradeEvidence(overrides = {}) {
  return {
    step: "flowerUpgradeGuardEvidence",
    cycle: 12,
    flowerId: 101,
    lvl: 5,
    readbackOk: true,
    confirmed: true,
    beforeGold: 10000,
    afterGold: 8500,
    goldSpent: 1500,
    beforeEssence: 20,
    afterEssence: 18,
    essenceSpent: 2,
    ...overrides,
  };
}

function upgradeDone(overrides = {}) {
  return {
    step: "flowerUpgrade",
    cycle: 12,
    guard: true,
    upgradedCount: 1,
    failedCount: 0,
    skippedBackoffCount: 0,
    flowerId: 101,
    lvl: 5,
    ...overrides,
  };
}

test("花朵升级：只把 confirmed 实测金币/花精华前后差值附到成功的升级条目", () => {
  const entries = entriesFor([upgradeEvidence(), upgradeDone()]);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].label, "升级花朵 1 次");
  assert.equal(entries[0].effectsText, "金币 10000→8500（-1500），花精华 20→18（-2）");
  assert.deepEqual(entries[0].effects[0], {
    label: "金币",
    from: 10000,
    to: 8500,
    delta: -1500,
    text: "金币 10000→8500（-1500）",
  });
  assert.deepEqual(entries[0].effects[1], {
    label: "花精华",
    from: 20,
    to: 18,
    delta: -2,
    text: "花精华 20→18（-2）",
  });
});

test("花朵升级：字段缺失、未确认或不匹配时不猜，也不冒充实际差值", () => {
  const noEvidence = entriesFor([upgradeDone()]);
  assert.equal(noEvidence[0].effectsText, "资源变化未记录");
  assert.deepEqual(noEvidence[0].effects, []);

  const unconfirmed = entriesFor([upgradeEvidence({ confirmed: false }), upgradeDone()]);
  assert.equal(unconfirmed.length, 1);
  assert.equal(unconfirmed[0].effectsText, "资源变化未记录");

  const noFields = entriesFor([
    upgradeEvidence({
      beforeGold: null, afterGold: null, goldSpent: null,
      beforeEssence: null, afterEssence: null, essenceSpent: null,
    }),
    upgradeDone(),
  ]);
  assert.equal(noFields[0].effectsText, "资源变化未记录");

  const goldOnly = entriesFor([
    upgradeEvidence({ beforeEssence: null, afterEssence: null, essenceSpent: null }),
    upgradeDone(),
  ]);
  assert.equal(goldOnly[0].effectsText, "金币 10000→8500（-1500）");

  const wrongFlower = entriesFor([upgradeEvidence({ flowerId: 102 }), upgradeDone()]);
  assert.equal(wrongFlower[0].effectsText, "资源变化未记录");

  const wrongCycle = entriesFor([upgradeEvidence({ cycle: 11 }), upgradeDone()]);
  assert.equal(wrongCycle[0].effectsText, "资源变化未记录");

  const wrongLevel = entriesFor([upgradeEvidence({ lvl: 4 }), upgradeDone()]);
  assert.equal(wrongLevel[0].effectsText, "资源变化未记录");
});

test("花朵升级：未成功时证据不产生正面或负面资源效果", () => {
  const entries = entriesFor([
    upgradeEvidence({ confirmed: false, beforeGold: 10000, afterGold: 10000, goldSpent: 0 }),
    { step: "flowerUpgradeError", cycle: 12, guard: true, flowerId: 101, lvl: 5, err: "boom" },
  ]);
  assert.equal(entries.length, 1);
  assert.equal(entries.some((entry) => entry.effects.some((effect) => effect.label === "金币" || effect.label === "花精华")), false);
});

test("免费水滴：只有已同步的前后数值才显示水滴变化", () => {
  const synced = entriesFor([{
    step: "freeWaterReceive",
    cycle: 3,
    idx: 1,
    receiveNo: 1,
    beforeWaterDropCount: 5,
    afterWaterDropCount: 8,
    receivedWaterDropCount: 3,
    syncState: "synced",
  }]);
  assert.equal(synced.length, 1);
  assert.equal(synced[0].kind, "water");
  assert.equal(synced[0].status, "ok");
  assert.equal(synced[0].check, false);
  assert.equal(synced[0].label, "领取免费水滴");
  assert.equal(synced[0].effectsText, "水滴 5→8（+3）");
  assert.deepEqual(synced[0].effects[0], {
    label: "水滴", from: 5, to: 8, delta: 3, text: "水滴 5→8（+3）",
  });

  const legacyFields = entriesFor([{
    step: "freeWaterReceive",
    cycle: 3,
    beforeWaterDropCount: 10,
    afterWaterDropCount: 12,
    receivedWaterDropCount: 2,
  }]);
  assert.equal(legacyFields.length, 1);
  assert.equal(legacyFields[0].effectsText, "水滴 10→12（+2）");
});

test("免费水滴：待同步不附数值，未生效折叠为跳过，缺字段保持未知", () => {
  const pending = entriesFor([{
    step: "freeWaterReceive",
    cycle: 4,
    beforeWaterDropCount: 5,
    afterWaterDropCount: 5,
    receivedWaterDropCount: 0,
    syncState: "pending-water-sync",
  }]);
  assert.equal(pending.length, 1);
  assert.equal(pending[0].status, "ok");
  assert.equal(pending[0].check, false);
  assert.equal(pending[0].label, "领取免费水滴（水滴结果等待同步确认）");
  assert.deepEqual(pending[0].effects, []);
  assert.equal(pending[0].effectsText, "资源变化未记录");

  const unchanged = entriesFor([{
    step: "freeWaterReceive",
    cycle: 4,
    beforeWaterDropCount: 5,
    afterWaterDropCount: 5,
    receivedWaterDropCount: 0,
    syncState: "unchanged",
  }]);
  assert.equal(unchanged.length, 1);
  assert.equal(unchanged[0].status, "skipped");
  assert.equal(unchanged[0].check, true);

  const missing = entriesFor([{ step: "freeWaterReceive", cycle: 4 }]);
  assert.equal(missing.length, 1);
  assert.equal(missing[0].effectsText, "资源变化未记录");
  assert.equal(missing[0].check, false);
});

test("兜底文案：无可靠记录写资源变化未记录，确认无资源变化才写无资源变化", () => {
  const unknown = entriesFor([
    { step: "dailyTaskReceived", cycle: 2, iface: "gs.taskDly.recv", taskId: 30160001, err: null },
    { step: "pearlRecvOneKey", cycle: 2, iface: "gs.pearlPlace.recvOneKey", receivedCount: 2, dsName: "G.ISyncData" },
    {
      step: "flowerRackActionStepDone", cycle: 2, rackId: 42, type: "recvSellMoney",
      iface: "gs.flowerRack.recvSellMoney", args: { rackId: 42 },
      outcomeText: "收取花架42金币（2 倍）", dsName: "G.ISyncData", err: null,
    },
  ]);
  assert.equal(unknown.length, 3);
  for (const entry of unknown) {
    assert.equal(entry.effectsText, "资源变化未记录");
    assert.equal(entry.check, false);
  }
  assert.doesNotMatch(unknown[2].effectsText, /金币 \+|\+?\d+ 金币|2 倍/);

  const knownNoChange = entriesFor([
    { step: "speedUpFree", cycle: 2, nearCount: 3 },
    {
      step: "customerOrderActionResponse", cycle: 2, customerStep: 1,
      type: "rejectCustomerOrder", iface: "gs.orderCustomer.rejectOrder",
      success: true, failureCategory: null, err: null,
    },
  ]);
  assert.equal(knownNoChange.length, 2);
  assert.equal(knownNoChange[0].effectsText, "无资源变化");
  assert.equal(knownNoChange[1].effectsText, "无资源变化");
});
