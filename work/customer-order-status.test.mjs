// work/customer-order-status.test.mjs — order-state 测试拆分：customer-order-status 场景
// 每条测试原样搬自 work/order-state.test.mjs（断言未改）。

import test from "node:test";
import assert from "node:assert/strict";
import {
  getAutoSubmitCustomerOrderActions,
  summarizeOrderCustomerStatus,
} from "./order-state.mjs";
import { NOW, customerArt, historicalCustomerOrderHistory } from "./order-state-test-helpers.mjs";

test("summarizeOrderCustomerStatus waits with stocked customer art below the double gold margin", () => {
  const sync = {
    $usrTot: {
      data: { bag: { 300101: 1 } },
    },
    videoDouble: {
      eTime: "2026-06-16T02:00:59.000Z",
    },
    orderCustomerTot: {
      orderCustomer: {
        orderMap: {
          8: { artId: 300101, num: 1, cTime: "2026-06-16T01:50:00.000Z" },
        },
      },
    },
  };

  const status = summarizeOrderCustomerStatus(sync, {
    nowMs: NOW,
    customerOrderFlowerCurrencyRewardReleaseMask: 1,
    flowerArtConfig: {
      arts: {
        300101: { id: 300101, vaseId: 3061, flowerIds: [23057, 23058, 23059], cPrice: [[1002, 1]] },
      },
    },
  });

  assert.equal(status.doubleGoldGate.ready, false);
  assert.equal(status.orders[0].status, "waiting-double-gold");
  assert.equal(status.orders[0].statusText, "等待双倍金币");
  assert.equal(status.orders[0].actionText, "跳过：双倍金币剩余不足1分钟");
  assert.equal(status.orders[0].canFinish, false);
  assert.equal(status.waitingDoubleGoldCount, 1);
  assert.deepEqual(getAutoSubmitCustomerOrderActions(status), []);
});

test("summarizeOrderCustomerStatus makes customer art without double gold gate when flowers are enough", () => {
  const sync = {
    $usrTot: {
      data: {
        bag: {
          300101: 0,
          3061: 2,
          23057: 2,
          23058: 2,
          23059: 2,
        },
      },
    },
    videoDouble: {
      eTime: "2026-06-16T01:59:00.000Z",
    },
    flowerArtTot: {
      flowerArt: {
        makeList: [300101],
      },
    },
    orderCustomerTot: {
      orderCustomer: {
        orderMap: {
          8: { artId: 300101, num: 2, cTime: "2026-06-16T01:50:00.000Z" },
        },
      },
    },
  };

  const status = summarizeOrderCustomerStatus(sync, {
    nowMs: NOW,
    customerOrderFlowerCurrencyRewardReleaseMask: 2,
    flowerArtConfig: {
      arts: {
        300101: { id: 300101, vaseId: 3061, flowerIds: [23057, 23058, 23059], cPrice: [[1002, 1]] },
      },
    },
  });

  assert.equal(status.doubleGoldGate.ready, false);
  assert.equal(status.inactiveArtCount, 0);
  assert.equal(status.orders[0].status, "make-art-ready");
  assert.equal(status.orders[0].statusText, "可制作并提交");
  assert.equal(status.orders[0].actionText, "会先制作花艺再完成订单");
  assert.equal(status.orders[0].canFinish, true);
  assert.deepEqual(getAutoSubmitCustomerOrderActions(status), [
    {
      kind: "customer",
      npcId: 8,
      artId: 300101,
      reason: "customer-flowers-ready-make-art",
      finalizesOrder: false,
      steps: [
        {
          type: "makeFlowerArt",
          iface: "gs.flowerArt.makeFlowerArt",
          args: { vaseId: 3061, flowersIds: [23057, 23058, 23059], num: 2 },
        },
      ],
    },
  ]);
});

test("summarizeOrderCustomerStatus counts only script-waiting customer orders as pending wait", () => {
  const sync = {
    $usrTot: {
      data: {
        bag: {
          300101: 1,
          300102: 0,
          300103: 0,
          23057: 2,
          23058: 2,
        },
      },
    },
    flowerArtTot: {
      flowerArt: {
        makeList: [300101, 300103],
      },
    },
    cultivateTot: {
      cultivateMap: {
        23057: { flowerId: 23057, lvl: 2 },
        23058: { flowerId: 23058, lvl: 2 },
      },
    },
    videoDouble: {
      eTime: "2026-06-16T02:00:30.000Z",
    },
    orderCustomerTot: {
      orderCustomer: {
        orderMap: {
          8: { artId: 300101, num: 1, cTime: "2026-06-16T01:50:00.000Z" },
          9: { artId: 300102, num: 1, cTime: "2026-06-16T01:51:00.000Z" },
          10: { artId: 300103, num: 3, cTime: "2026-06-16T01:52:00.000Z" },
        },
      },
    },
  };

  const status = summarizeOrderCustomerStatus(sync, {
    nowMs: NOW,
    flowerArtConfig: {
      arts: {
        300101: { id: 300101, vaseId: 3061, flowerIds: [23057], cPrice: [[1002, 1]] },
        300102: { id: 300102, vaseId: 3061, flowerIds: [23057], cPrice: [[1002, 1]] },
        300103: { id: 300103, vaseId: 3061, flowerIds: [23058], cPrice: [[1002, 1]] },
      },
    },
    // 显式 mask=4：本用例的 fixture 口径是「收益 1/1/3 时只有 3 被放行」，
    // 与「仅统计脚本等待中的顾客单」这个主题无关（默认值已改为 7 全放行）。
    customerOrderFlowerCurrencyRewardReleaseMask: 4,
  });

  assert.equal(status.total, 3);
  assert.equal(status.readyCount, 0);
  assert.equal(status.temporaryOutOfStockCount, 3);
  assert.equal(status.inactiveArtCount, 0);
  assert.equal(status.pendingWaitCount, 0);
  assert.deepEqual(
    status.orders.map((order) => [order.npcId, order.status]),
    [
      [8, "temporary-out-of-stock"],
      [9, "temporary-out-of-stock"],
      [10, "temporary-out-of-stock"],
    ],
  );
  assert.equal(status.flowerCurrencySelection.maxReward, 3);
  assert.deepEqual(getAutoSubmitCustomerOrderActions(status).map((action) => [action.npcId, action.steps[0].type]), [
    [8, "rejectCustomerOrder"],
    [9, "rejectCustomerOrder"],
    [10, "rejectCustomerOrder"],
  ]);
});

test("customer order priority rejects a non-highest order with confirmed flower shortage", () => {
  const status = summarizeOrderCustomerStatus({
    $usrTot: {
      data: {
        bag: {
          3001: 2,
          300101: 0,
          300102: 1,
          23001: 0,
        },
      },
    },
    videoDouble: { eTime: new Date(NOW + 5 * 60 * 1000).toISOString() },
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
    customerOrderFlowerCurrencyRewardReleaseMask: 6,
    requireCustomerOrderFlowerCurrencyHistory: true,
    customerOrderFlowerCurrencyHistory: historicalCustomerOrderHistory("account-a", 3),
    flowerArtConfig: {
      arts: {
        300101: customerArt(300101, 3, { vaseId: 3001, flowerIds: [23001] }),
        300102: customerArt(300102, 2, { vaseId: 3001, flowerIds: [23001] }),
      },
    },
  });

  const shortage = status.orders.find((order) => order.npcId === 8);
  assert.equal(shortage.flowerCurrencyReward, 3);
  assert.equal(shortage.flowerStockShortageConfirmed, true);
  assert.equal(shortage.customerOrderPriorityReject, true);
  assert.equal(shortage.flowerCurrencyDecision, "temporary-out-of-stock");
  assert.match(shortage.actionText, /制作所需花朵库存不足/);
  assert.deepEqual(
    getAutoSubmitCustomerOrderActions(status).map((action) => [action.npcId, action.steps[0].type]),
    [[8, "rejectCustomerOrder"], [9, "finishCustomerOrder"]],
  );
});

test("customer order priority rejects a non-highest inactive art before making or submitting", () => {
  const status = summarizeOrderCustomerStatus({
    $usrTot: {
      data: {
        bag: {
          3001: 2,
          300101: 0,
          300102: 1,
          23001: 2,
        },
      },
    },
    videoDouble: { eTime: new Date(NOW + 5 * 60 * 1000).toISOString() },
    flowerArtTot: { flowerArt: { makeList: [300102] } },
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
    customerOrderFlowerCurrencyRewardReleaseMask: 6,
    requireCustomerOrderFlowerCurrencyHistory: true,
    customerOrderFlowerCurrencyHistory: historicalCustomerOrderHistory("account-a", 3),
    flowerArtConfig: {
      arts: {
        300101: customerArt(300101, 3, { vaseId: 3001, flowerIds: [23001] }),
        300102: customerArt(300102, 2, { vaseId: 3001, flowerIds: [23001] }),
      },
    },
  });

  const inactive = status.orders.find((order) => order.npcId === 8);
  assert.equal(inactive.artActivated, false);
  assert.equal(inactive.inactiveArtConfirmed, true);
  assert.equal(inactive.customerOrderPriorityReject, true);
  assert.equal(inactive.status, "temporary-out-of-stock");
  assert.match(inactive.actionText, /花艺未激活/);
  assert.deepEqual(
    getAutoSubmitCustomerOrderActions(status).map((action) => [action.npcId, action.steps[0].type]),
    [[8, "rejectCustomerOrder"], [9, "finishCustomerOrder"]],
  );
});

test("customer order priority preserves selected actions and fails closed for unknown data", () => {
  const readyStatus = summarizeOrderCustomerStatus({
    $usrTot: { data: { bag: { 300101: 2, 300102: 1 } } },
    videoDouble: { eTime: new Date(NOW + 5 * 60 * 1000).toISOString() },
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
    customerOrderFlowerCurrencyRewardReleaseMask: 6,
    requireCustomerOrderFlowerCurrencyHistory: true,
    customerOrderFlowerCurrencyHistory: historicalCustomerOrderHistory("account-a", 3),
    flowerArtConfig: {
      arts: {
        300101: customerArt(300101, 3, { vaseId: 3001, flowerIds: [23001] }),
        300102: customerArt(300102, 2, { vaseId: 3001, flowerIds: [23001] }),
      },
    },
  });
  assert.deepEqual(
    getAutoSubmitCustomerOrderActions(readyStatus).map((action) => [action.npcId, action.steps[0].type]),
    [[8, "finishCustomerOrder"], [9, "finishCustomerOrder"]],
  );
  assert.equal(getAutoSubmitCustomerOrderActions(readyStatus).some((action) => action.steps[0].type === "rejectCustomerOrder"), false);

  const unknownRecipeStatus = summarizeOrderCustomerStatus({
    $usrTot: { data: { bag: { 300101: 0 } } },
    flowerArtTot: { flowerArt: { makeList: [300101] } },
    orderCustomerTot: { orderCustomer: { orderMap: { 8: { artId: 300101, num: 2 } } } },
  }, {
    nowMs: NOW,
    customerOrderFlowerCurrencyRewardReleaseMask: 6,
    requireCustomerOrderFlowerCurrencyHistory: true,
    customerOrderFlowerCurrencyHistory: historicalCustomerOrderHistory("account-a", 3),
    flowerArtConfig: { arts: { 300101: customerArt(300101, 3, { vaseId: null, flowerIds: [] }) } },
  });
  assert.equal(unknownRecipeStatus.orders[0].customerOrderPriorityReject, false);
  assert.deepEqual(getAutoSubmitCustomerOrderActions(unknownRecipeStatus), []);

  const unknownRewardStatus = summarizeOrderCustomerStatus({
    $usrTot: { data: { bag: { 300101: 0, 23001: 0 } } },
    flowerArtTot: { flowerArt: { makeList: [300101] } },
    orderCustomerTot: { orderCustomer: { orderMap: { 8: { artId: 300101, num: 2 } } } },
  }, {
    nowMs: NOW,
    customerOrderFlowerCurrencyRewardReleaseMask: 6,
    requireCustomerOrderFlowerCurrencyHistory: true,
    customerOrderFlowerCurrencyHistory: historicalCustomerOrderHistory("account-a", 3),
    flowerArtConfig: {
      arts: { 300101: customerArt(300101, 3, { vaseId: 3001, flowerIds: [23001], cPrice: [[11, 1]] }) },
    },
  });
  assert.equal(unknownRewardStatus.orders[0].flowerStockShortageConfirmed, true);
  assert.equal(unknownRewardStatus.orders[0].flowerCurrencyRewardKnown, false);
  assert.deepEqual(getAutoSubmitCustomerOrderActions(unknownRewardStatus), []);

  const tiedStatus = summarizeOrderCustomerStatus({
    $usrTot: { data: { bag: { 300101: 1, 300102: 1, 3001: 2, 23001: 0 } } },
    videoDouble: { eTime: new Date(NOW + 5 * 60 * 1000).toISOString() },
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
    customerOrderFlowerCurrencyRewardReleaseMask: 4,
    flowerArtConfig: {
      arts: {
        300101: customerArt(300101, 3, { vaseId: 3001, flowerIds: [23001] }),
        300102: customerArt(300102, 3, { vaseId: 3001, flowerIds: [23001] }),
      },
    },
  });
  assert.equal(tiedStatus.flowerCurrencySelection.status, "ready");
  assert.deepEqual(
    getAutoSubmitCustomerOrderActions(tiedStatus).map((action) => action.steps[0].type),
    ["finishCustomerOrder", "finishCustomerOrder"],
  );
});
