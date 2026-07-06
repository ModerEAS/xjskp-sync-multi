import assert from "node:assert/strict";
import test from "node:test";

import {
  MATERIAL_SHOP_IFACES,
  summarizeMaterialShopStatus,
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
});

test("summarizeMaterialShopStatus skips purchases when gold cannot cover every visible material", () => {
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
  assert.equal(status.actions.length, 0);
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
  assert.equal(status.canBuyAll, false);
  assert.equal(status.actions.length, 0);
  assert.deepEqual(status.rows.map((row) => [row.shopId, row.statusText]), [
    [10001, "可购买"],
    [10002, "已售罄"],
    [10003, "非金币"],
  ]);
});
