// work/order-flower-art.test.mjs — order-state 测试拆分：order-flower-art 场景
// 每条测试原样搬自 work/order-state.test.mjs（断言未改）。

import test from "node:test";
import assert from "node:assert/strict";
import {
  summarizeFlowerArtInventory,
} from "./order-state.mjs";

test("summarizeFlowerArtInventory lists owned flower art sorted by unit sell price", () => {
  const sync = {
    $usrTot: {
      data: {
        bag: {
          300101: 2,
          300102: 5,
          300103: 0,
          23001: 20,
          23002: 10,
          23003: 8,
          3001: 7,
        },
      },
    },
  };

  const rows = summarizeFlowerArtInventory(sync, {
    nameMap: {
      23001: "白百合",
      23002: "浅橘乒乓菊",
      23003: "明黄矮牵牛",
    },
    itemNameMap: {
      3001: "白瓷瓶",
      300101: "百合瓷韵",
      300102: "高价花艺",
    },
    flowerArtConfig: {
      arts: {
        300101: {
          id: 300101,
          vaseId: 3001,
          flowerIds: [23001, 23002, 23002],
          sPrice: [11, 131],
        },
        300102: {
          id: 300102,
          vaseId: 3001,
          flowerIds: [23001, 23003],
          sPrice: [11, 143],
        },
        300103: {
          id: 300103,
          vaseId: 3001,
          flowerIds: [23001],
          sPrice: [11, 999],
        },
      },
    },
  });

  assert.deepEqual(rows.map((row) => row.artId), [300102, 300101]);
  assert.equal(rows[0].artName, "高价花艺");
  assert.equal(rows[0].artCount, 5);
  assert.equal(rows[0].salePrice, 143);
  assert.equal(rows[0].salePriceText, "143 金币");
  assert.equal(rows[0].vaseName, "白瓷瓶");
  assert.equal(rows[0].vaseText, "白瓷瓶 (3001) x1");
  assert.equal(rows[0].flowersText, "白百合 (23001) x1；明黄矮牵牛 (23003) x1");
  assert.deepEqual(rows[1].flowers.map((item) => [item.flowerId, item.need]), [
    [23001, 1],
    [23002, 2],
  ]);
});

test("summarizeFlowerArtInventory disambiguates art names when item name matches vase name", () => {
  const sync = {
    $usrTot: {
      data: {
        bag: {
          300101: 2,
        },
      },
    },
  };

  const rows = summarizeFlowerArtInventory(sync, {
    nameMap: {
      23001: "白百合",
      23002: "浅橘乒乓菊",
      23003: "明黄矮牵牛",
    },
    itemNameMap: {
      3001: "百合瓷韵",
      300101: "百合瓷韵",
    },
    flowerArtConfig: {
      arts: {
        300101: {
          id: 300101,
          vaseId: 3001,
          flowerIds: [23001, 23002, 23003],
          sPrice: [11, 131],
        },
      },
    },
  });

  assert.equal(rows[0].vaseName, "百合瓷韵");
  assert.equal(rows[0].artName, "百合瓷韵：白百合 + 浅橘乒乓菊 + 明黄矮牵牛");
});
