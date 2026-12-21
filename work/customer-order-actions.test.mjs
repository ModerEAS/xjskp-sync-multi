// work/customer-order-actions.test.mjs — order-state 测试拆分：customer-order-actions 场景
// 每条测试原样搬自 work/order-state.test.mjs（断言未改）。

import test from "node:test";
import assert from "node:assert/strict";
import {
  getAutoSubmitCustomerOrderActions,
  summarizeOrderCustomerStatus,
} from "./order-state.mjs";
import { NOW } from "./order-state-test-helpers.mjs";

test("getAutoSubmitCustomerOrderActions rejects inactive customer art when recipe flower stock is zero", () => {
  const sync = {
    $usrTot: {
      data: {
        bag: {
          300101: 0,
          3061: 2,
          23057: 2,
          23058: 0,
          23059: 2,
        },
      },
    },
    flowerArtTot: {
      flowerArt: {
        makeList: [300102],
      },
    },
    videoDouble: {
      eTime: "2026-06-16T01:59:00.000Z",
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
    nameMap: { 23058: "明黄矮牵牛" },
    flowerArtConfig: {
      arts: {
        300101: { id: 300101, vaseId: 3061, flowerIds: [23057, 23058, 23059], cPrice: [[1002, 1]] },
      },
    },
  });

  assert.equal(status.doubleGoldGate.ready, false);
  assert.equal(status.orders[0].status, "temporary-out-of-stock");
  assert.equal(status.orders[0].statusText, "暂时没货");
  assert.match(status.orders[0].actionText, /花艺未激活且制作所需花朵库存不足/);
  assert.deepEqual(getAutoSubmitCustomerOrderActions(status).map((action) => [action.npcId, action.steps[0].type]), [
    [8, "rejectCustomerOrder"],
  ]);
});

test("getAutoSubmitCustomerOrderActions directly submits customer order when art stock is enough", () => {
  const sync = {
    $usrTot: {
      data: { bag: { 300101: 2 } },
    },
    videoDouble: {
      eTime: "2026-06-16T02:05:00.000Z",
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
    nameMap: { 23057: "风梨花" },
    flowerArtConfig: {
      arts: {
        300101: { id: 300101, vaseId: 3061, flowerIds: [23057, 23058, 23059], cPrice: [[1002, 1]] },
      },
    },
  });

  assert.equal(status.doubleGoldGate.ready, true);
  assert.equal(status.orders[0].status, "ready");
  assert.equal(status.orders[0].statusText, "可提交");
  assert.equal(status.orders[0].canFinish, true);
  assert.equal(status.orders[0].actionText, "会提交");
  assert.deepEqual(getAutoSubmitCustomerOrderActions(status), [
    {
      kind: "customer",
      npcId: 8,
      artId: 300101,
      reason: "customer-art-stock-ready",
      steps: [
        {
          type: "finishCustomerOrder",
          iface: "gs.orderCustomer.finishOrder",
          args: { npcId: 8 },
        },
      ],
    },
  ]);
});

test("getAutoSubmitCustomerOrderActions submits customer order when double gold has exactly one minute left", () => {
  const sync = {
    $usrTot: {
      data: { bag: { 300101: 2 } },
    },
    videoDouble: {
      eTime: "2026-06-16T02:01:00.000Z",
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

  assert.equal(status.doubleGoldGate.remainingMs, 60000);
  assert.equal(status.doubleGoldGate.ready, true);
  assert.equal(status.orders[0].status, "ready");
  assert.deepEqual(getAutoSubmitCustomerOrderActions(status), [
    {
      kind: "customer",
      npcId: 8,
      artId: 300101,
      reason: "customer-art-stock-ready",
      steps: [
        {
          type: "finishCustomerOrder",
          iface: "gs.orderCustomer.finishOrder",
          args: { npcId: 8 },
        },
      ],
    },
  ]);
});

test("getAutoSubmitCustomerOrderActions only makes flower art and waits before customer submit when flowers are enough", () => {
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
      eTime: "2026-06-16T02:05:00.000Z",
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

  assert.equal(status.orders[0].status, "make-art-ready");
  assert.equal(status.orders[0].missingArt, 2);
  assert.equal(status.orders[0].canMakeArt, true);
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

test("getAutoSubmitCustomerOrderActions waits for confirmed customer art sync after local make marker", () => {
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
      eTime: "2026-06-16T02:05:00.000Z",
    },
    orderCustomerTot: {
      orderCustomer: {
        orderMap: {
          8: {
            artId: 300101,
            num: 2,
            cTime: "2026-06-16T01:50:00.000Z",
            automationPendingArtSync: {
              artId: 300101,
              reason: "make-flower-art-unconfirmed",
            },
          },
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

  assert.equal(status.orders[0].status, "waiting-art-sync");
  assert.equal(status.orders[0].statusText, "等待花艺库存同步");
  assert.equal(status.orders[0].actionText, "跳过：等待花艺库存同步");
  assert.equal(status.orders[0].canFinish, false);
  assert.equal(status.pendingWaitCount, 1);
  assert.deepEqual(getAutoSubmitCustomerOrderActions(status), []);

  const confirmedStatus = summarizeOrderCustomerStatus({
    ...sync,
    $usrTot: {
      data: {
        bag: {
          ...sync.$usrTot.data.bag,
          300101: 2,
        },
      },
    },
  }, {
    nowMs: NOW,
    customerOrderFlowerCurrencyRewardReleaseMask: 2,
    flowerArtConfig: {
      arts: {
        300101: { id: 300101, vaseId: 3061, flowerIds: [23057, 23058, 23059], cPrice: [[1002, 1]] },
      },
    },
  });

  assert.equal(confirmedStatus.orders[0].status, "ready");
  assert.deepEqual(getAutoSubmitCustomerOrderActions(confirmedStatus), [
    {
      kind: "customer",
      npcId: 8,
      artId: 300101,
      reason: "customer-art-stock-ready",
      steps: [
        {
          type: "finishCustomerOrder",
          iface: "gs.orderCustomer.finishOrder",
          args: { npcId: 8 },
        },
      ],
    },
  ]);
});

// 2026-12-21 用户批准口径修正：花瓶是永久解锁、不消耗，看 vaseTot.vaseMap 是否拥有，不看背包 bag[vaseId] 库存。
// 原用例按旧库存口径断言 hasEnoughVase=false、missingVase=2；现改为同一场景显式给出拥有证据（vaseMap 含 3061，bag[3061] 仍为 0），
// 断言拥有即足够（not a relaxation：未拥有/未知的 fail-closed 反例见 work/customer-order-vase-ownership.test.mjs）。
test("getAutoSubmitCustomerOrderActions makes flower art when flowers are enough and vase is owned via vaseTot.vaseMap even if bag stock is 0", () => {
  const sync = {
    $usrTot: {
      data: {
        bag: {
          300101: 0,
          3061: 0,
          23057: 2,
          23058: 2,
          23059: 2,
        },
      },
    },
    videoDouble: {
      eTime: "2026-06-16T02:05:00.000Z",
    },
    vaseTot: {
      vaseMap: {
        3061: { vaseId: 3061 },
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

  assert.equal(status.orders[0].status, "make-art-ready");
  assert.equal(status.orders[0].statusText, "可制作并提交");
  assert.equal(status.orders[0].hasEnoughFlowers, true);
  assert.equal(status.orders[0].needVase, 1);
  assert.equal(status.orders[0].haveVase, 1);
  assert.equal(status.orders[0].hasEnoughVase, true);
  assert.equal(status.orders[0].missingVase, 0);
  assert.equal(status.orders[0].vaseOwned, true);
  assert.equal(status.orders[0].vaseOwnershipKnown, true);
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

test("getAutoSubmitCustomerOrderActions rejects inactive customer art even when flowers are enough", () => {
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
    flowerArtTot: {
      flowerArt: {
        makeList: [300102],
      },
    },
    videoDouble: {
      eTime: "2026-06-16T02:05:00.000Z",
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

  assert.equal(status.orders[0].status, "temporary-out-of-stock");
  assert.equal(status.orders[0].statusText, "暂时没货");
  assert.match(status.orders[0].actionText, /花艺未激活/);
  assert.equal(status.orders[0].artActivated, false);
  assert.equal(status.orders[0].canMakeArt, false);
  assert.equal(status.orders[0].canFinish, false);
  assert.deepEqual(getAutoSubmitCustomerOrderActions(status).map((action) => [action.npcId, action.steps[0].type]), [
    [8, "rejectCustomerOrder"],
  ]);
});

test("getAutoSubmitCustomerOrderActions rejects inactive customer art when stock is short", () => {
  const sync = {
    $usrTot: {
      data: {
        bag: {
          300101: 0,
          23057: 2,
          23058: 1,
          23059: 2,
        },
      },
    },
    flowerArtTot: {
      flowerArt: {
        makeList: [],
      },
    },
    videoDouble: {
      eTime: "2026-06-16T02:05:00.000Z",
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

  assert.equal(status.orders[0].status, "temporary-out-of-stock");
  assert.equal(status.orders[0].statusText, "暂时没货");
  assert.match(status.orders[0].actionText, /花艺未激活且制作所需花朵库存不足/);
  assert.equal(status.orders[0].artActivated, false);
  assert.equal(status.temporaryOutOfStockCount, 1);
  assert.equal(status.pendingWaitCount, 0);
  assert.deepEqual(getAutoSubmitCustomerOrderActions(status).map((action) => [action.npcId, action.steps[0].type]), [
    [8, "rejectCustomerOrder"],
  ]);
});

test("getAutoSubmitCustomerOrderActions rejects customer order when required flowers are missing from plantable list", () => {
  const sync = {
    $usrTot: {
      data: {
        bag: {
          300101: 0,
          23057: 2,
          23058: 0,
          23059: 2,
        },
      },
    },
    cultivateTot: {
      cultivateMap: {
        23057: { flowerId: 23057, lvl: 2 },
        23058: { flowerId: 23058, lvl: 1 },
      },
    },
    flowerArtTot: {
      flowerArt: {
        makeList: [300101],
      },
    },
    videoDouble: {
      eTime: "2026-06-16T02:05:00.000Z",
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
    nameMap: { 23058: "明黄矮牵牛", 23059: "未培育花" },
    flowerArtConfig: {
      arts: {
        300101: { id: 300101, vaseId: 3061, flowerIds: [23057, 23058, 23059], cPrice: [[1002, 1]] },
      },
    },
  });

  assert.equal(status.orders[0].status, "temporary-out-of-stock");
  assert.equal(status.orders[0].statusText, "暂时没货");
  assert.equal(status.orders[0].cultivateKnown, true);
  assert.equal(status.orders[0].uncultivatedFlowerCount, 1);
  assert.deepEqual(status.orders[0].uncultivatedFlowers.map((item) => item.flowerId), [23058]);
  assert.deepEqual(status.orders[0].uncultivatedFlowers.map((item) => item.have), [0]);
  assert.deepEqual(status.orders[0].uncultivatedFlowers.map((item) => item.plantable), [false]);
  assert.equal(status.temporaryOutOfStockCount, 1);
  assert.equal(status.inactiveArtCount, 0);
  assert.deepEqual(getAutoSubmitCustomerOrderActions(status).map((action) => [action.npcId, action.steps[0].type]), [
    [8, "rejectCustomerOrder"],
  ]);
});

test("getAutoSubmitCustomerOrderActions rejects temporary out-of-stock customer order", () => {
  const sync = {
    $usrTot: {
      data: {
        bag: {
          300101: 0,
          23057: 2,
          23058: 1,
          23059: 2,
        },
      },
    },
    videoDouble: {
      eTime: "2026-06-16T02:05:00.000Z",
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
    nameMap: { 23058: "明黄矮牵牛" },
    flowerArtConfig: {
      arts: {
        300101: { id: 300101, vaseId: 3061, flowerIds: [23057, 23058, 23059], cPrice: [[1002, 1]] },
      },
    },
  });

  assert.equal(status.orders[0].status, "temporary-out-of-stock");
  assert.equal(status.orders[0].statusText, "暂时没货");
  assert.equal(status.orders[0].canFinish, false);
  assert.equal(status.orders[0].flowerRequirements[1].name, "明黄矮牵牛");
  assert.equal(status.orders[0].flowerRequirements[1].missing, 1);
  assert.deepEqual(getAutoSubmitCustomerOrderActions(status).map((action) => [action.npcId, action.steps[0].type]), [
    [8, "rejectCustomerOrder"],
  ]);
});
