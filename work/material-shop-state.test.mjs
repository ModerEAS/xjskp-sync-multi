import assert from "node:assert/strict";
import test from "node:test";

import {
  MATERIAL_SHOP_IFACES,
  calculateMaterialShopRefreshCost,
  getMaterialShopMidnightRefreshPlan,
  getMaterialShopRefreshGate,
  isMaterialShopBasketGoldOnly,
  planMaterialShopPurchases,
  summarizeMaterialShopStatus,
  verifyMaterialShopRefreshOutcome,
} from "./material-shop-state.mjs";

function makeConfig() {
  return {
    sourcePath: "test-config",
    byShopId: {
      10001: {
        shopId: 10001,
        itemId: 1401,
        itemNum: 1,
        priceItemId: 11,
        basePriceNum: 3200,
        limitNum: 1,
        unlockLevel: 1,
        sort: 1,
      },
      10002: {
        shopId: 10002,
        itemId: 1402,
        itemNum: 1,
        priceItemId: 11,
        basePriceNum: 4200,
        limitNum: 1,
        unlockLevel: 1,
        sort: 2,
      },
      10003: {
        shopId: 10003,
        itemId: 1403,
        itemNum: 1,
        priceItemId: 1,
        basePriceNum: 5,
        limitNum: 1,
        unlockLevel: 5,
        sort: 3,
      },
    },
    autoRefreshSeconds: 9000,
    freeRefreshTimes: 3,
  };
}

const itemNameMap = {
  1: "元宝",
  11: "金币",
  1401: "杀虫剂",
  1402: "抑菌剂",
  1403: "除螨液",
};

test("material shop refresh cost follows the official mrCount formula", () => {
  assert.deepEqual(
    Array.from({ length: 11 }, (_, mrCount) => calculateMaterialShopRefreshCost(mrCount)),
    [0, 0, 0, 1, 2, 4, 8, 12, 16, 20, 20],
  );
});

test("material shop midnight refresh plan enforces the local window and inclusive cost threshold", () => {
  const makeSync = (mrCount, dmd = 100) => ({
    $usrTot: { data: { dmd, gld: 999999, bag: {} } },
    shopCultivate: { mrCount, infoMap: {}, bRecord: {} },
  });
  const baseOptions = {
    enabled: true,
    materialShopConfig: makeConfig(),
    windowStart: "23:50",
    windowEnd: "24:00",
    maxCostYuanbao: 4,
  };

  assert.equal(getMaterialShopMidnightRefreshPlan(makeSync(0), {
    ...baseOptions,
    now: new Date(2026, 7, 3, 23, 49, 59),
  }).shouldRefresh, false);

  const free = getMaterialShopMidnightRefreshPlan(makeSync(0), {
    ...baseOptions,
    now: new Date(2026, 7, 3, 23, 50, 0),
  });
  assert.equal(free.shouldRefresh, true);
  assert.equal(free.refreshKind, "free");
  assert.equal(free.remainingFreeRefreshTimes, 3);
  assert.equal(free.nextRefreshCostYuanbao, 0);

  const paid = getMaterialShopMidnightRefreshPlan(makeSync(5), {
    ...baseOptions,
    now: new Date(2026, 7, 3, 23, 55, 0),
  });
  assert.equal(paid.shouldRefresh, true);
  assert.equal(paid.refreshKind, "paid");
  assert.equal(paid.nextRefreshCostYuanbao, 4);

  const capped = getMaterialShopMidnightRefreshPlan(makeSync(6), {
    ...baseOptions,
    now: new Date(2026, 7, 3, 23, 55, 0),
  });
  assert.equal(capped.shouldRefresh, false);
  assert.equal(capped.nextRefreshCostYuanbao, 8);
  assert.equal(capped.reason, "refresh-cost-limit-reached");

  const inclusiveEight = getMaterialShopMidnightRefreshPlan(makeSync(6), {
    ...baseOptions,
    maxCostYuanbao: 8,
    now: new Date(2026, 7, 3, 23, 55, 0),
  });
  assert.equal(inclusiveEight.shouldRefresh, true);
  assert.equal(inclusiveEight.maxCostYuanbao, 8);

  const inclusiveSixteen = getMaterialShopMidnightRefreshPlan(makeSync(8), {
    ...baseOptions,
    maxCostYuanbao: 16,
    now: new Date(2026, 7, 3, 23, 55, 0),
  });
  assert.equal(inclusiveSixteen.shouldRefresh, true);
  assert.equal(inclusiveSixteen.nextRefreshCostYuanbao, 16);

  const hardCapped = getMaterialShopMidnightRefreshPlan(makeSync(9), {
    ...baseOptions,
    maxCostYuanbao: 100,
    now: new Date(2026, 7, 3, 23, 55, 0),
  });
  assert.equal(hardCapped.shouldRefresh, false);
  assert.equal(hardCapped.maxCostYuanbao, 16);
  assert.equal(hardCapped.reason, "refresh-cost-limit-reached");

  const freeOnly = getMaterialShopMidnightRefreshPlan(makeSync(3), {
    ...baseOptions,
    maxCostYuanbao: 0,
    now: new Date(2026, 7, 3, 23, 55, 0),
  });
  assert.equal(freeOnly.shouldRefresh, false);
  assert.equal(freeOnly.maxCostYuanbao, 0);
  assert.equal(freeOnly.reason, "refresh-cost-limit-reached");

  const insufficient = getMaterialShopMidnightRefreshPlan(makeSync(5, 3), {
    ...baseOptions,
    now: new Date(2026, 7, 3, 23, 55, 0),
  });
  assert.equal(insufficient.shouldRefresh, false);
  assert.equal(insufficient.reason, "yuanbao-insufficient");
});

test("paid material shop refresh requires an explicit balance and exact safe outcome", () => {
  const beforeSync = {
    $usrTot: { data: { dmd: 100, gld: 999999, bag: {} } },
    shopCultivate: { mrCount: 3, infoMap: {}, bRecord: {} },
  };
  const afterSync = {
    $usrTot: { data: { dmd: 99, gld: 999999, bag: {} } },
    shopCultivate: { mrCount: 4, infoMap: {}, bRecord: {} },
  };

  assert.deepEqual(
    verifyMaterialShopRefreshOutcome({
      beforeSync,
      afterSync,
      refreshValue: { $usrTot: { data: { dmd: 99 } }, shopCultivate: { mrCount: 4 } },
      enterValue: null,
      expectedCostYuanbao: 1,
    }),
    {
      confirmed: true,
      reason: "paid-refresh-confirmed",
      beforeManualRefreshCount: 3,
      afterManualRefreshCount: 4,
      beforeYuanbao: 100,
      afterYuanbao: 99,
      actualSpentYuanbao: 1,
      charged: true,
    },
  );

  const missingBalance = verifyMaterialShopRefreshOutcome({
    beforeSync,
    afterSync: { ...afterSync, $usrTot: beforeSync.$usrTot },
    refreshValue: { shopCultivate: { mrCount: 4 } },
    enterValue: { shopCultivate: { mrCount: 4 } },
    expectedCostYuanbao: 1,
  });
  assert.equal(missingBalance.confirmed, false);
  assert.equal(missingBalance.reason, "paid-balance-not-confirmed");
});

test("summarizeMaterialShopStatus lists visible material rows and buys all when gold is enough", () => {
  const sync = {
    $usrTot: {
      data: {
        gld: 7400,
        bag: {},
      },
    },
    shopCultivate: {
      infoMap: {
        10001: [11, 3200],
        10002: [11, 4200],
      },
      bRecord: {},
      larTime: "2026-06-17T00:00:00.000Z",
    },
  };

  const status = summarizeMaterialShopStatus(sync, {
    materialShopConfig: makeConfig(),
    itemNameMap,
    nowMs: Date.parse("2026-06-17T01:00:00.000Z"),
  });

  assert.equal(status.goldCount, 7400);
  assert.equal(status.totalGoldCost, 7400);
  assert.equal(status.canBuyAll, true);
  assert.equal(status.actions.length, 2);
  assert.deepEqual(status.actions.map((action) => action.iface), [
    MATERIAL_SHOP_IFACES.buy,
    MATERIAL_SHOP_IFACES.buy,
  ]);
  assert.deepEqual(status.actions.map((action) => action.args), [
    { shopId: 10001 },
    { shopId: 10002 },
  ]);
  assert.equal(status.rows[0].itemName, "杀虫剂");
  assert.equal(status.rows[0].priceText, "3200 金币");
  assert.equal(status.refresh.remainingMs, 5400 * 1000);
  assert.equal(status.refresh.remainingFreeRefreshTimes, 3);
  assert.equal(status.refresh.nextRefreshCostYuanbao, 0);
});

test("summarizeMaterialShopStatus buys the affordable rows instead of skipping the whole basket when gold is short", () => {
  const sync = {
    $usrTot: {
      data: {
        gld: 7399,
        bag: {},
      },
    },
    shopCultivate: {
      infoMap: {
        10001: [11, 3200],
        10002: [11, 4200],
      },
      bRecord: {},
    },
  };

  const status = summarizeMaterialShopStatus(sync, {
    materialShopConfig: makeConfig(),
    itemNameMap,
  });

  assert.equal(status.totalGoldCost, 7400);
  assert.equal(status.canBuyAll, false);
  assert.deepEqual(status.actions.map((action) => action.args), [{ shopId: 10001 }]);
  assert.equal(status.plannedBuyCount, 1);
  assert.equal(status.plannedGoldCost, 3200);
  assert.equal(status.skippedGoldInsufficientCount, 1);
  assert.equal(status.goldRemainingAfterPurchase, 7399 - 3200);
  assert.equal(status.rows[0].statusText, "可购买");
  assert.equal(status.rows[0].planned, true);
  assert.equal(status.rows[1].statusText, "金币不足");
  assert.equal(status.rows[1].planned, false);
  assert.match(status.reasonText, /金币不足/);
});

test("summarizeMaterialShopStatus does not auto-buy non-gold rows or sold-out rows", () => {
  const sync = {
    $usrTot: {
      data: {
        gld: 999999,
        bag: {},
      },
    },
    shopCultivate: {
      infoMap: {
        10001: [11, 3200],
        10002: [11, 4200],
        10003: [1, 5],
      },
      bRecord: {
        10002: 1,
      },
    },
  };

  const status = summarizeMaterialShopStatus(sync, {
    materialShopConfig: makeConfig(),
    itemNameMap,
  });

  assert.equal(status.blockedCurrencyCount, 1);
  assert.equal(status.boughtOutCount, 1);
  assert.equal(status.goldOnlyBasket, false);
  assert.equal(status.canBuyAll, true);
  assert.deepEqual(status.actions.map((action) => action.args), [{ shopId: 10001 }]);
  assert.deepEqual(status.rows.map((row) => [row.shopId, row.statusText]), [
    [10001, "可购买"],
    [10002, "已售罄"],
    [10003, "非金币"],
  ]);
});

test("planMaterialShopPurchases buys affordable rows one at a time", () => {
  const rows = [
    { shopId: 10001, canBuy: true, priceNum: 3200, action: { args: { shopId: 10001 } } },
    { shopId: 10002, canBuy: true, priceNum: 4200, action: { args: { shopId: 10002 } } },
    { shopId: 10003, canBuy: false, priceNum: 5, action: null },
  ];

  const plan = planMaterialShopPurchases(rows, 5000);

  assert.deepEqual(plan.actions, [{ args: { shopId: 10001 } }]);
  assert.deepEqual(plan.plannedRows.map((row) => row.shopId), [10001]);
  assert.deepEqual(plan.skippedForGoldRows.map((row) => row.shopId), [10002]);
  assert.equal(plan.plannedGoldCost, 3200);
  assert.equal(plan.remainingGold, 1800);
});

test("planMaterialShopPurchases keeps buying later rows after skipping an unaffordable one", () => {
  const rows = [
    { shopId: 1, canBuy: true, priceNum: 5000, action: { args: { shopId: 1 } } },
    { shopId: 2, canBuy: true, priceNum: 3200, action: { args: { shopId: 2 } } },
  ];

  const plan = planMaterialShopPurchases(rows, 4500);

  assert.deepEqual(plan.plannedRows.map((row) => row.shopId), [2]);
  assert.deepEqual(plan.skippedForGoldRows.map((row) => row.shopId), [1]);
  assert.equal(plan.plannedGoldCost, 3200);
  assert.equal(plan.remainingGold, 1300);
});

test("isMaterialShopBasketGoldOnly only counts in-stock non-gold rows", () => {
  assert.equal(isMaterialShopBasketGoldOnly([]), true);
  assert.equal(isMaterialShopBasketGoldOnly([
    { remainingCount: 1, priceItemId: 11 },
    { remainingCount: 0, priceItemId: 1 },
  ]), true);
  assert.equal(isMaterialShopBasketGoldOnly([
    { remainingCount: 1, priceItemId: 11 },
    { remainingCount: 2, priceItemId: 1 },
  ]), false);
});

test("getMaterialShopRefreshGate ignores non-gold rows and only looks at gold rows", () => {
  assert.deepEqual(getMaterialShopRefreshGate({ buyableCount: 0, blockedCurrencyCount: 2 }), {
    safeForRefresh: true,
    reason: "gold-rows-cleared",
    goldRowsRemaining: 0,
    nonGoldRowsRemaining: 2,
  });
  assert.deepEqual(getMaterialShopRefreshGate({ buyableCount: 1, blockedCurrencyCount: 0 }), {
    safeForRefresh: false,
    reason: "gold-material-remaining",
    goldRowsRemaining: 1,
    nonGoldRowsRemaining: 0,
  });
});

test("summarizeMaterialShopStatus reports a refresh gate that only waits for gold rows", () => {
  const sync = {
    $usrTot: {
      data: {
        gld: 999999,
        bag: {},
      },
    },
    shopCultivate: {
      infoMap: {
        10002: [11, 4200],
        10003: [1, 5],
      },
      bRecord: {
        10002: 1,
      },
    },
  };

  const status = summarizeMaterialShopStatus(sync, {
    materialShopConfig: makeConfig(),
    itemNameMap,
  });

  assert.equal(status.buyableCount, 0);
  assert.equal(status.blockedCurrencyCount, 1);
  assert.equal(status.goldOnlyBasket, false);
  assert.deepEqual(status.refreshGate, {
    safeForRefresh: true,
    reason: "gold-rows-cleared",
    goldRowsRemaining: 0,
    nonGoldRowsRemaining: 1,
  });
});
