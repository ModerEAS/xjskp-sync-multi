// work/customer-order-reward.test.mjs — order-state 测试拆分：customer-order-reward 场景
// 每条测试原样搬自 work/order-state.test.mjs（断言未改）。

import test from "node:test";
import assert from "node:assert/strict";
import {
  FLOWER_CURRENCY_ITEM_ID,
  getAutoSubmitCustomerOrderActions,
  summarizeOrderCustomerStatus as summarizeOrderCustomerStatusBase,
} from "./order-state.mjs";
import { NOW, customerArt, historicalCustomerOrderHistory } from "./order-state-test-helpers.mjs";

// r128：本文件旧用例只测奖励选择/释放名单，不是双倍门控测试；给旧夹具统一补有效双倍，避免
// 「无 buff 只能 waiting」的新规则盖住原测试目标。新门控行为由 double-gold-only-four-flows.test.mjs 覆盖。
function summarizeOrderCustomerStatus(sync, options = {}) {
  return summarizeOrderCustomerStatusBase({
    ...sync,
    videoDouble: sync.videoDouble ?? { eTime: new Date((options.nowMs ?? NOW) + 5 * 60 * 1000).toISOString() },
  }, options);
}

test("customer order reward release mask defaults to all three values and allows exact multi-select", () => {
  const sync = {
    $usrTot: { data: { bag: { 300101: 1, 300102: 1, 300103: 1 } } },
    orderCustomerTot: {
      orderCustomer: {
        orderMap: {
          8: { artId: 300101, num: 1 },
          9: { artId: 300102, num: 1 },
          10: { artId: 300103, num: 1 },
        },
      },
    },
  };
  const arts = {
    300101: customerArt(300101, 1),
    300102: customerArt(300102, 2),
    300103: customerArt(300103, 3),
  };

  // 默认放行全部 1/2/3：单位花艺收益恒为 1 花坊币/件（c_flowerArt 1002 基数全为 1），
  // 拒掉收益 1/2 的单不会提高单位收益率，只会浪费顾客订单生成额度（$createCd=180~300s）。
  const defaultStatus = summarizeOrderCustomerStatus(sync, {
    nowMs: NOW,
    flowerArtConfig: { arts },
  });
  assert.equal(defaultStatus.flowerCurrencySelection.releaseMask, 7);
  assert.deepEqual(defaultStatus.flowerCurrencySelection.releaseRewards, [1, 2, 3]);
  assert.deepEqual(
    getAutoSubmitCustomerOrderActions(defaultStatus).map((action) => [
      action.npcId,
      action.steps[0].type,
    ]),
    [[8, "finishCustomerOrder"], [9, "finishCustomerOrder"], [10, "finishCustomerOrder"]],
  );

  // 老账号显式保存的旧默认值 4（只放行收益 3）仍然按原样精确生效。
  const exactThreeStatus = summarizeOrderCustomerStatus(sync, {
    nowMs: NOW,
    flowerArtConfig: { arts },
    customerOrderFlowerCurrencyRewardReleaseMask: 4,
  });
  assert.equal(exactThreeStatus.flowerCurrencySelection.releaseMask, 4);
  assert.deepEqual(exactThreeStatus.flowerCurrencySelection.releaseRewards, [3]);
  assert.deepEqual(
    getAutoSubmitCustomerOrderActions(exactThreeStatus).map((action) => [
      action.npcId,
      action.steps[0].type,
    ]),
    [[8, "rejectCustomerOrder"], [9, "rejectCustomerOrder"], [10, "finishCustomerOrder"]],
  );

  const multiStatus = summarizeOrderCustomerStatus(sync, {
    nowMs: NOW,
    flowerArtConfig: { arts },
    customerOrderFlowerCurrencyRewardReleaseMask: 5,
  });
  assert.deepEqual(
    multiStatus.flowerCurrencySelection.releaseRewards,
    [1, 3],
  );
  assert.deepEqual(
    getAutoSubmitCustomerOrderActions(multiStatus).map((action) => [
      action.npcId,
      action.steps[0].type,
    ]),
    [[9, "rejectCustomerOrder"], [8, "finishCustomerOrder"], [10, "finishCustomerOrder"]],
  );

  const pausedStatus = summarizeOrderCustomerStatus(sync, {
    nowMs: NOW,
    flowerArtConfig: { arts },
    customerOrderFlowerCurrencyRewardReleaseMask: 0,
  });
  assert.equal(pausedStatus.flowerCurrencySelection.status, "release-disabled");
  assert.deepEqual(getAutoSubmitCustomerOrderActions(pausedStatus), []);
});

test("customer order reward selection ignores historical availability and rejects known future values", () => {
  const baseSync = {
    $usrTot: { data: { bag: { 300101: 1 } } },
    orderCustomerTot: { orderCustomer: { orderMap: { 8: { artId: 300101, num: 1 } } } },
  };
  const unavailableStatus = summarizeOrderCustomerStatus(baseSync, {
    nowMs: NOW,
    customerOrderFlowerCurrencyHistory: {
      available: false,
      accountId: "account-a",
      recordStatus: "history-unavailable",
    },
    requireCustomerOrderFlowerCurrencyHistory: true,
    flowerArtConfig: { arts: { 300101: customerArt(300101, 3) } },
    customerOrderFlowerCurrencyRewardReleaseMask: 4,
  });
  assert.equal(unavailableStatus.flowerCurrencySelection.historyAvailable, false);
  assert.equal(unavailableStatus.flowerCurrencySelection.status, "ready");
  assert.equal(getAutoSubmitCustomerOrderActions(unavailableStatus)[0].steps[0].type, "finishCustomerOrder");

  const futureStatus = summarizeOrderCustomerStatus(baseSync, {
    nowMs: NOW,
    flowerArtConfig: { arts: { 300101: customerArt(300101, 4) } },
    customerOrderFlowerCurrencyRewardReleaseMask: 4,
  });
  assert.equal(futureStatus.orders[0].flowerCurrencyReward, 4);
  assert.equal(futureStatus.orders[0].flowerCurrencyDecision, "not-selected-reward");
  assert.equal(getAutoSubmitCustomerOrderActions(futureStatus)[0].steps[0].type, "rejectCustomerOrder");
});

test("selected customer rewards still use the existing priority rejection for confirmed shortages", () => {
  const status = summarizeOrderCustomerStatus({
    $usrTot: { data: { bag: { 300101: 0 } } },
    orderCustomerTot: { orderCustomer: { orderMap: { 8: { artId: 300101, num: 1 } } } },
    flowerArtTot: { flowerArt: { makeList: [300101] } },
  }, {
    nowMs: NOW,
    bag: { 300101: 0 },
    bagSnapshotKnown: true,
    flowerArtConfig: {
      arts: { 300101: customerArt(300101, 3, { vaseId: 3001, flowerIds: [23001] }) },
    },
    customerOrderFlowerCurrencyRewardReleaseMask: 4,
  });
  assert.equal(status.orders[0].customerOrderPriorityRejectReason, "flower-stock-insufficient");
  assert.equal(getAutoSubmitCustomerOrderActions(status)[0].steps[0].type, "rejectCustomerOrder");
});

test("customer order auto submit uses the exact release list while retaining historical audit data", () => {
  const sync = {
    $usrTot: { data: { bag: { 300101: 2, 300102: 2 } } },
    orderCustomerTot: {
      orderCustomer: {
        orderMap: {
          8: { artId: 300101, num: 1 },
          9: { artId: 300102, num: 2 },
        },
      },
    },
  };
  const status = summarizeOrderCustomerStatus(sync, {
    nowMs: NOW,
    requireCustomerOrderFlowerCurrencyHistory: true,
    customerOrderFlowerCurrencyHistory: historicalCustomerOrderHistory("account-a", 4),
    flowerArtConfig: {
      arts: {
        300101: customerArt(300101, 3),
        300102: customerArt(300102, 1),
      },
    },
    // 显式 mask=4：本用例验证「精确放行列表」的拒绝路径，与默认值无关。
    customerOrderFlowerCurrencyRewardReleaseMask: 4,
  });

  assert.equal(status.config.flowerCurrencyItemId, FLOWER_CURRENCY_ITEM_ID);
  assert.equal(status.flowerCurrencySelection.status, "ready");
  assert.equal(status.flowerCurrencySelection.maxReward, 3);
  assert.equal(status.flowerCurrencySelection.selectedNpcId, 8);
  assert.equal(status.flowerCurrencySelection.historicalMaxReward, 4);
  assert.equal(status.orders.find((order) => order.npcId === 8).flowerCurrencyReward, 3);
  assert.equal(status.orders.find((order) => order.npcId === 9).flowerCurrencyDecision, "not-selected-reward");
  assert.equal(status.orders.find((order) => order.npcId === 9).statusText, "暂时没货");
  assert.match(status.orders.find((order) => order.npcId === 9).actionText, /按官方按钮拒绝顾客订单/);

  const actions = getAutoSubmitCustomerOrderActions(status);
  assert.deepEqual(actions.map((action) => action.npcId), [9, 8]);
  assert.equal(actions.some((action) => action.steps.some((step) => step.type === "rejectCustomerOrder")), true);
  assert.deepEqual(status.flowerCurrencySelection.releaseRewards, [3]);
});

test("customer order auto submit rejects a known reward outside the release list when history has no record", () => {
  const sync = {
    $usrTot: { data: { bag: { 300101: 1 } } },
    orderCustomerTot: {
      orderCustomer: {
        orderMap: { 8: { artId: 300101, num: 1 } },
      },
    },
  };
  const status = summarizeOrderCustomerStatus(sync, {
    nowMs: NOW,
    requireCustomerOrderFlowerCurrencyHistory: true,
    customerOrderFlowerCurrencyHistory: historicalCustomerOrderHistory("account-a"),
    flowerArtConfig: { arts: { 300101: customerArt(300101, 1) } },
    // 显式 mask=4：验证「收益不在放行列表」仍按官方按钮拒绝（默认值已改为 7 全放行）。
    customerOrderFlowerCurrencyRewardReleaseMask: 4,
  });

  assert.equal(status.flowerCurrencySelection.maxReward, 1);
  assert.equal(status.flowerCurrencySelection.status, "ready");
  assert.equal(status.orders[0].status, "temporary-out-of-stock");
  assert.equal(status.orders[0].flowerCurrencyDecision, "not-selected-reward");
  assert.match(status.orders[0].actionText, /按官方按钮拒绝顾客订单/);
  assert.equal(getAutoSubmitCustomerOrderActions(status)[0].steps[0].type, "rejectCustomerOrder");
});

test("customer order auto submit fails closed when flower-shop-coin reward is unknown and allows tied eligible rewards", () => {
  const unknownStatus = summarizeOrderCustomerStatus({
    $usrTot: { data: { bag: { 300101: 1 } } },
    orderCustomerTot: { orderCustomer: { orderMap: { 8: { artId: 300101, num: 1 } } } },
  }, {
    nowMs: NOW,
    requireCustomerOrderFlowerCurrencyHistory: true,
    customerOrderFlowerCurrencyHistory: historicalCustomerOrderHistory("account-a"),
    flowerArtConfig: {
      arts: { 300101: customerArt(300101, 1, { cPrice: [[11, 1]] }) },
    },
  });
  assert.equal(unknownStatus.flowerCurrencySelection.status, "unknown");
  assert.equal(unknownStatus.orders[0].flowerCurrencyRewardKnown, false);
  assert.deepEqual(getAutoSubmitCustomerOrderActions(unknownStatus), []);

  const tiedStatus = summarizeOrderCustomerStatus({
    $usrTot: { data: { bag: { 300101: 1, 300102: 1 } } },
    orderCustomerTot: {
      orderCustomer: {
        orderMap: {
          8: { artId: 300101, num: 1 },
          9: { artId: 300102, num: 1 },
        },
      },
    },
  }, {
    nowMs: NOW,
    requireCustomerOrderFlowerCurrencyHistory: true,
    customerOrderFlowerCurrencyHistory: historicalCustomerOrderHistory("account-a"),
    flowerArtConfig: {
      arts: {
        300101: customerArt(300101, 3),
        300102: customerArt(300102, 3),
      },
    },
  });
  assert.equal(tiedStatus.flowerCurrencySelection.status, "ready");
  assert.deepEqual(tiedStatus.flowerCurrencySelection.eligibleNpcIds, [8, 9]);
  assert.deepEqual(
    tiedStatus.orders.map((order) => [order.npcId, order.flowerCurrencyDecision]),
    [[8, "selected-reward"], [9, "selected-reward"]],
  );
  assert.deepEqual(getAutoSubmitCustomerOrderActions(tiedStatus).map((action) => action.npcId), [8, 9]);
});

test("an unknown flower-currency reward only skips that order instead of the whole batch", () => {
  // 实测 c_flowerArt 有 81 行 cOrder=1 却缺 1002 配对（lvl 30 ×54、lvl 56~60 ×27）：
  // 抽到任一未知收益单就让整批顾客订单停摆，等于当天花坊币 + 经验 + 金币全丢。
  const status = summarizeOrderCustomerStatus({
    $usrTot: { data: { bag: { 300101: 1, 300102: 1 } } },
    flowerArtTot: { flowerArt: { makeList: [300101, 300102] } },
    orderCustomerTot: {
      orderCustomer: {
        orderMap: {
          8: { artId: 300101, num: 1 },
          9: { artId: 300102, num: 1 },
        },
      },
    },
  }, {
    nowMs: NOW,
    flowerArtConfig: {
      arts: {
        300101: customerArt(300101, 3),
        // cPrice 只有 11(元宝)，没有 1002 配对 → 花坊币收益未知。
        300102: customerArt(300102, 1, { cPrice: [[11, 1]] }),
      },
    },
  });

  const known = status.orders.find((order) => order.npcId === 8);
  const unknown = status.orders.find((order) => order.npcId === 9);
  assert.equal(known.flowerCurrencyRewardKnown, true);
  assert.equal(unknown.flowerCurrencyRewardKnown, false);
  // 未知那一单仍然是 fail-closed：保持待处理，不提交、不制作、不拒绝。
  assert.equal(unknown.flowerCurrencyDecision, "fail-closed-unknown-reward");
  assert.equal(unknown.canFinish, false);
  assert.equal(unknown.canMakeArt, false);
  assert.match(unknown.actionText, /花坊币收益未知，保持待处理/);
  // 已知收益单不再被连累：照常按放行列表提交。
  assert.equal(status.flowerCurrencySelection.status, "ready");
  assert.deepEqual(status.flowerCurrencySelection.unknownRewardNpcIds, [9]);
  assert.equal(status.flowerCurrencySelection.unknownRewardOrderCount, 1);
  assert.equal(known.flowerCurrencyDecision, "selected-reward");
  assert.deepEqual(
    getAutoSubmitCustomerOrderActions(status).map((action) => [action.npcId, action.steps[0].type]),
    [[8, "finishCustomerOrder"]],
  );

  // 全批收益都未知时保持原有 fail-closed：一单都不提交。
  const allUnknownStatus = summarizeOrderCustomerStatus({
    $usrTot: { data: { bag: { 300102: 1 } } },
    flowerArtTot: { flowerArt: { makeList: [300102] } },
    orderCustomerTot: {
      orderCustomer: { orderMap: { 8: { artId: 300102, num: 1 } } },
    },
  }, {
    nowMs: NOW,
    flowerArtConfig: { arts: { 300102: customerArt(300102, 1, { cPrice: [[11, 1]] }) } },
  });
  assert.equal(allUnknownStatus.flowerCurrencySelection.status, "unknown");
  assert.deepEqual(getAutoSubmitCustomerOrderActions(allUnknownStatus), []);
});

test("customer order auto submit allows every selected reward and rejects lower unselected rewards", () => {
  const status = summarizeOrderCustomerStatus({
    $usrTot: { data: { bag: { 300104: 1, 300105: 1, 300106: 1 } } },
    orderCustomerTot: {
      orderCustomer: {
        orderMap: {
          4: { artId: 300104, num: 1 },
          5: { artId: 300105, num: 1 },
          8: { artId: 300106, num: 1 },
        },
      },
    },
  }, {
    nowMs: NOW,
    requireCustomerOrderFlowerCurrencyHistory: true,
    customerOrderFlowerCurrencyHistory: historicalCustomerOrderHistory("account-a", 3),
    flowerArtConfig: {
      arts: {
        300104: customerArt(300104, 3),
        300105: customerArt(300105, 3),
        300106: customerArt(300106, 1),
      },
    },
    // 显式 mask=4：验证「低收益未放行单被拒绝，已放行照常提交」（默认值已改为 7 全放行）。
    customerOrderFlowerCurrencyRewardReleaseMask: 4,
  });

  assert.equal(status.flowerCurrencySelection.status, "ready");
  assert.deepEqual(status.flowerCurrencySelection.eligibleNpcIds, [4, 5]);
  assert.equal(status.flowerCurrencySelection.eligibleOrderCount, 2);
  assert.deepEqual(
    status.orders.map((order) => [order.npcId, order.flowerCurrencyDecision, order.status]),
    [
      [4, "selected-reward", "ready"],
      [5, "selected-reward", "ready"],
      [8, "not-selected-reward", "temporary-out-of-stock"],
    ],
  );
  assert.deepEqual(getAutoSubmitCustomerOrderActions(status).map((action) => action.npcId), [8, 4, 5]);
  assert.deepEqual(
    getAutoSubmitCustomerOrderActions(status)
      .filter((action) => action.npcId !== 8)
      .map((action) => action.steps[0].type),
    ["finishCustomerOrder", "finishCustomerOrder"],
  );
});

test("customer order auto submit allows the configured selected rewards when history has no maximum", () => {
  const status = summarizeOrderCustomerStatus({
    $usrTot: { data: { bag: { 300107: 1, 300108: 1, 300109: 1 } } },
    orderCustomerTot: {
      orderCustomer: {
        orderMap: {
          4: { artId: 300107, num: 1 },
          5: { artId: 300108, num: 1 },
          8: { artId: 300109, num: 1 },
        },
      },
    },
  }, {
    nowMs: NOW,
    requireCustomerOrderFlowerCurrencyHistory: true,
    customerOrderFlowerCurrencyHistory: historicalCustomerOrderHistory("account-a"),
    flowerArtConfig: {
      arts: {
        300107: customerArt(300107, 3),
        300108: customerArt(300108, 2),
        300109: customerArt(300109, 1),
      },
    },
    customerOrderFlowerCurrencyRewardReleaseMask: 6,
  });

  assert.equal(status.flowerCurrencySelection.historicalMaxReward, null);
  assert.equal(status.flowerCurrencySelection.threshold, undefined);
  assert.deepEqual(status.flowerCurrencySelection.eligibleNpcIds, [4, 5]);
  assert.deepEqual(status.orders.map((order) => [order.npcId, order.status]), [
    [4, "ready"],
    [5, "ready"],
    [8, "temporary-out-of-stock"],
  ]);
  assert.deepEqual(getAutoSubmitCustomerOrderActions(status).map((action) => action.npcId), [8, 4, 5]);
});

test("customer order release list rejects unselected rewards and allows selected values", () => {
  const lowStatus = summarizeOrderCustomerStatus({
    $usrTot: { data: { bag: { 300101: 1 } } },
    orderCustomerTot: { orderCustomer: { orderMap: { 8: { artId: 300101, num: 1 } } } },
  }, {
    nowMs: NOW,
    requireCustomerOrderFlowerCurrencyHistory: true,
    customerOrderFlowerCurrencyHistory: historicalCustomerOrderHistory("account-a"),
    flowerArtConfig: { arts: { 300101: customerArt(300101, 1) } },
    // 显式 mask=4：验证「不在放行列表的已知收益」仍按官方按钮拒绝（与默认值无关）。
    customerOrderFlowerCurrencyRewardReleaseMask: 4,
  });
  assert.equal(lowStatus.flowerCurrencySelection.threshold, undefined);
  assert.equal(lowStatus.flowerCurrencySelection.historyEnforced, false);
  assert.equal(lowStatus.flowerCurrencySelection.status, "ready");
  assert.equal(lowStatus.orders[0].flowerCurrencyDecision, "not-selected-reward");
  assert.equal(lowStatus.orders[0].status, "temporary-out-of-stock");
  assert.match(lowStatus.orders[0].actionText, /收益 1 未在当前放行列表/);
  assert.match(lowStatus.orders[0].actionText, /按官方按钮拒绝顾客订单/);
  assert.deepEqual(getAutoSubmitCustomerOrderActions(lowStatus), [{
    kind: "customer",
    npcId: 8,
    artId: 300101,
    reason: "customer-order-flower-currency-reward-not-selected",
    reasonText: lowStatus.orders[0].actionText,
    finalizesOrder: true,
    steps: [{
      type: "rejectCustomerOrder",
      iface: "gs.orderCustomer.rejectOrder",
      args: { npcId: 8 },
    }],
  }]);

  const equalStatus = summarizeOrderCustomerStatus({
    $usrTot: { data: { bag: { 300101: 1 } } },
    orderCustomerTot: { orderCustomer: { orderMap: { 8: { artId: 300101, num: 1 } } } },
  }, {
    nowMs: NOW,
    requireCustomerOrderFlowerCurrencyHistory: true,
    customerOrderFlowerCurrencyHistory: historicalCustomerOrderHistory("account-a", 4),
    flowerArtConfig: { arts: { 300101: customerArt(300101, 3) } },
  });
  assert.equal(equalStatus.flowerCurrencySelection.status, "ready");
  assert.equal(equalStatus.flowerCurrencySelection.historicalMaxReward, 4);
  assert.equal(equalStatus.orders[0].flowerCurrencyDecision, "selected-reward");
  assert.equal(getAutoSubmitCustomerOrderActions(equalStatus).length, 1);
  assert.equal(getAutoSubmitCustomerOrderActions(equalStatus)[0].steps[0].type, "finishCustomerOrder");
});

test("customer order history availability does not block the selected release list", () => {
  const aboveStatus = summarizeOrderCustomerStatus({
    $usrTot: { data: { bag: { 300101: 1 } } },
    orderCustomerTot: { orderCustomer: { orderMap: { 8: { artId: 300101, num: 1 } } } },
  }, {
    nowMs: NOW,
    requireCustomerOrderFlowerCurrencyHistory: true,
    customerOrderFlowerCurrencyHistory: historicalCustomerOrderHistory("account-a", 4),
    flowerArtConfig: { arts: { 300101: customerArt(300101, 3) } },
  });
  assert.equal(aboveStatus.flowerCurrencySelection.status, "ready");
  assert.equal(aboveStatus.orders[0].flowerCurrencyReward, 3);
  assert.equal(aboveStatus.orders[0].flowerCurrencyDecision, "selected-reward");
  assert.equal(getAutoSubmitCustomerOrderActions(aboveStatus).length, 1);
  assert.equal(getAutoSubmitCustomerOrderActions(aboveStatus)[0].steps[0].type, "finishCustomerOrder");

  const unavailableStatus = summarizeOrderCustomerStatus({
    $usrTot: { data: { bag: { 300101: 1 } } },
    orderCustomerTot: { orderCustomer: { orderMap: { 8: { artId: 300101, num: 1 } } } },
  }, {
    nowMs: NOW,
    requireCustomerOrderFlowerCurrencyHistory: true,
    customerOrderFlowerCurrencyHistory: {
      available: false,
      accountId: "account-a",
      sourceStatus: "damaged",
      recordStatus: "history-unavailable",
    },
    flowerArtConfig: { arts: { 300101: customerArt(300101, 3) } },
  });
  assert.equal(unavailableStatus.flowerCurrencySelection.historyAvailable, false);
  assert.equal(unavailableStatus.flowerCurrencySelection.status, "ready");
  assert.equal(unavailableStatus.orders[0].flowerCurrencyDecision, "selected-reward");
  assert.equal(getAutoSubmitCustomerOrderActions(unavailableStatus)[0].steps[0].type, "finishCustomerOrder");
});
