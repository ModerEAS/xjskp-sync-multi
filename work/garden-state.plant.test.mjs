import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";

import {
  getCultivatedFlowerInventory,
  getBag,
  getDoubleGoldStatus,
  getFlowerInventory,
  getGardenResourceStatus,
  getWaterDropCount,
  getWaterDropStatus,
  ITEM_IDS,
  mergeExperienceSync,
  mergeGameSync,
  parseExperienceSettlementEvidence,
  removeCustomerOrder,
  summarizeLand,
  summarizePlantCandidates,
} from "./garden-state.mjs";
import { createFlowerLevelConfig } from "./flower-level-config.mjs";
import { summarizeOrderPalaceStatus } from "./order-state.mjs";

test("summarizePlantCandidates chooses flowers by owned inventory count first", () => {
  const sync = {
    $usrTot: {
      data: {
        bag: {
          23001: 52,
          23002: 1,
          23003: 0,
        },
      },
    },
    cultivateTot: {
      cultivateMap: {
        23001: { flowerId: 23001, lvl: 11, cTime: "2026-01-01T00:00:00.000Z" },
        23002: { flowerId: 23002, lvl: 12, cTime: "2026-01-02T00:00:00.000Z" },
        23003: { flowerId: 23003, lvl: 12, cTime: "2026-01-03T00:00:00.000Z" },
      },
    },
  };

  assert.deepEqual(
    summarizePlantCandidates(sync).map((item) => item.flowerId),
    [23003, 23002, 23001],
  );
});

test("summarizePlantCandidates prioritizes palace order flower shortages", () => {
  const sync = {
    $usrTot: {
      data: {
        bag: {
          23001: 0,
          23002: 20,
          23003: 5,
        },
      },
    },
    cultivateTot: {
      cultivateMap: {
        23001: { flowerId: 23001, lvl: 11, cTime: "2026-01-01T00:00:00.000Z" },
        23002: { flowerId: 23002, lvl: 12, cTime: "2026-01-02T00:00:00.000Z" },
        23003: { flowerId: 23003, lvl: 12, cTime: "2026-01-03T00:00:00.000Z" },
      },
    },
    orderPalaceTot: {
      orderPalace: {
        orderMap: {
          1: { flowerId: 23002, num: 40, isFinish: false },
          2: { flowerId: 23003, num: 3, isFinish: false },
        },
      },
    },
  };

  const candidates = summarizePlantCandidates(sync);

  assert.deepEqual(
    candidates.map((item) => item.flowerId),
    [23002, 23001, 23003],
  );
  assert.equal(candidates[0].palaceOrderNeed, 40);
  assert.equal(candidates[0].palaceOrderHave, 20);
  assert.equal(candidates[0].palaceOrderMissing, 20);
  assert.equal(candidates[0].plantPriorityReason, "palace-order-shortage");
  assert.equal(candidates[1].plantPriorityReason, "inventory-low");
});

test("summarizePlantCandidates tie-breaks by flowerId, not cultivate time", () => {
  const sync = {
    $usrTot: {
      data: {
        bag: {
          23001: 10,
          23002: 10,
          23003: 10,
        },
      },
    },
    cultivateTot: {
      cultivateMap: {
        23003: { flowerId: 23003, lvl: 12, cTime: "2026-01-01T00:00:00.000Z" },
        23001: { flowerId: 23001, lvl: 12, cTime: "2026-01-03T00:00:00.000Z" },
        23002: { flowerId: 23002, lvl: 12, cTime: "2026-01-02T00:00:00.000Z" },
      },
    },
  };

  assert.deepEqual(
    summarizePlantCandidates(sync).map((item) => item.flowerId),
    [23001, 23002, 23003],
  );
});

test("bag-only and level-one flowers are visible in inventory but not plant candidates", () => {
  const flowerLevelConfig = createFlowerLevelConfig({
    flowerLvlRows: [
      { id: 23002, cd: 840 },
      { id: 2300303, cd: 333 },
    ],
    flowerLvlCfgRows: [
      { id: 1, cd: 84 },
      { id: 2, cd: 85 },
      { id: 3, cd: 100 },
    ],
  });
  const sync = {
    $usrTot: {
      data: {
        bag: {
          23001: 0,
          23002: 1,
          23003: 2,
          23333: 0,
        },
      },
    },
    cultivateTot: {
      cultivateMap: {
        23001: { flowerId: 23001, lvl: 1, cTime: "2026-01-01T00:00:00.000Z" },
        23002: { flowerId: 23002, lvl: 2, cTime: "2026-01-02T00:00:00.000Z" },
        23003: { flowerId: 23003, lvl: 3, cTime: "2026-01-03T00:00:00.000Z" },
      },
    },
  };

  assert.deepEqual(
    getFlowerInventory(sync, flowerLevelConfig).slice(0, 4).map((item) => [item.flowerId, item.count, item.lvl]),
    [
      [23001, 0, 1],
      [23333, 0, ""],
      [23002, 1, 2],
      [23003, 2, 3],
    ],
  );
  assert.deepEqual(
    getCultivatedFlowerInventory(sync, flowerLevelConfig).map((item) => [item.flowerId, item.count, item.lvl]),
    [
      [23002, 1, 2],
      [23003, 2, 3],
    ],
  );
  assert.deepEqual(
    getCultivatedFlowerInventory(sync, flowerLevelConfig).map((item) => [
      item.flowerId,
      item.maturitySeconds,
      item.maturityRawCd,
      item.maturityTimeStep,
      item.maturitySource,
    ]),
    [
      [23002, 850, 850, 1, "formula"],
      [23003, 333, 333, 1, "exact"],
    ],
  );
  assert.deepEqual(
    getFlowerInventory(sync, flowerLevelConfig)
      .filter((item) => item.flowerId === 23333)
      .map((item) => [item.maturitySeconds, item.maturityRawCd, item.maturityTimeStep, item.maturitySource]),
    [[null, null, null, "missing"]],
  );
  assert.deepEqual(
    summarizePlantCandidates(sync).map((item) => item.flowerId),
    [23002, 23003],
  );
});

test("getFlowerInventory subtracts harvest interval reduction from advance slots", () => {
  const flowerLevelConfig = createFlowerLevelConfig({
    flowerLvlRows: [
      { id: 2300111, cd: 104 },
    ],
    flowerAdvanceSkillRows: [
      { id: 5001, skillType: 5, valueType: 1, value1: 63, value2: 64, value3: 65 },
    ],
  });
  const sync = {
    $usrTot: {
      data: {
        bag: {
          23001: 10,
        },
      },
    },
    cultivateTot: {
      cultivateMap: {
        23001: {
          flowerId: 23001,
          lvl: 11,
          cTime: "2026-01-01T00:00:00.000Z",
          advanceSlotMap: {
            1: { slotId: 1, skillId: 5001 },
          },
        },
      },
    },
  };

  const [item] = getCultivatedFlowerInventory(sync, flowerLevelConfig);

  assert.equal(item.maturitySeconds, 41);
  assert.equal(item.maturityRawCd, 104);
  assert.equal(item.advanceHarvestIntervalReductionSeconds, 63);
  assert.equal(item.advanceEffects[5], 63);
  assert.deepEqual(item.advanceSlots.map((slot) => [slot.slotId, slot.skillId, slot.skillType, slot.effectValue]), [
    [1, 5001, 5, 63],
  ]);
});

test("mergeGameSync uses lazySync bag values before choosing candidates", () => {
  const base = {
    $usrTot: {
      data: {
        bag: {
          23001: 100,
          23002: 1,
        },
      },
    },
    cultivateTot: {
      cultivateMap: {
        23001: { flowerId: 23001, lvl: 12 },
        23002: { flowerId: 23002, lvl: 12 },
      },
    },
  };
  const afterLazySync = mergeGameSync(base, {
    $usrTot: {
      data: {
        bag: {
          23001: 0,
          23002: 50,
        },
      },
    },
  });

  assert.equal(summarizePlantCandidates(afterLazySync)[0].flowerId, 23001);
});

test("summarizeLand separates empty, mature, and growing land", () => {
  const past = new Date(Date.now() - 1000).toISOString();
  const future = new Date(Date.now() + 100000).toISOString();
  const land = summarizeLand({
    usrLandTot: {
      usrLand: {
        landMap: {
          1001: {},
          1002: { state: 2, flowerId: 23001, nextTime: past },
          1003: { state: 2, flowerId: 23002, nextTime: future },
          1004: { state: 3, flowerId: 23003 },
        },
      },
    },
  });

  assert.deepEqual(land.empty, [1001]);
  assert.deepEqual(land.mature.map((item) => item.landId), [1002, 1004]);
  assert.deepEqual(land.growing.map((item) => item.landId), [1003]);
});

test("harvested flower is not repeatedly selected after its inventory increases", () => {
  const base = {
    $usrTot: {
      data: {
        bag: {
          23001: 0,
          23002: 0,
        },
      },
    },
    cultivateTot: {
      cultivateMap: {
        23001: { flowerId: 23001, lvl: 11, cTime: "2026-01-01T00:00:00.000Z" },
        23002: { flowerId: 23002, lvl: 12, cTime: "2026-01-02T00:00:00.000Z" },
      },
    },
  };
  const afterHarvest = mergeGameSync(base, {
    $usrTot: {
      itemAddChg: {
        itemMap: {
          23001: 52,
        },
      },
    },
  });

  assert.equal(summarizePlantCandidates(afterHarvest)[0].flowerId, 23002);
});

test("mergeGameSync replaces orderMap when the server explicitly supplies it", () => {
  // Official OrderFlowerCtrl.setData receives orderMap as one controller field.
  // An explicit map is therefore a replacement snapshot, not a per-box patch.
  const base = {
    orderFlowerTot: {
      orderFlower: {
        orderMap: {
          1: { npcId: 8, isVideo: 1, cdTime: "2026-08-19T08:16:34.755Z" },
          2: { npcId: 3, flowers: [{ iid: 23001, num: 5 }], __refillPending: true, refillSource: "ordinary-resident-order-submitted", refillCooldownSeconds: 42 },
          3: { npcId: 8, isVideo: 1, cdTime: "2026-08-19T08:39:55.316Z" },
        },
      },
    },
  };
  // 服务端快照只含 1、3，boxId 2 已不在该次快照。
  const update = {
    orderFlowerTot: {
      orderFlower: {
        orderMap: {
          1: { npcId: 8, isVideo: 1, cdTime: "2026-08-19T08:16:34.755Z" },
          3: { npcId: 8, isVideo: 1, cdTime: "2026-08-19T08:39:55.316Z" },
        },
      },
    },
  };

  const merged = mergeGameSync(base, update);

  const orderMap = merged.orderFlowerTot.orderFlower.orderMap;
  assert.equal(orderMap[2], undefined, "显式服务器快照不得残留旧 boxId 2");
  assert.equal(orderMap[1].npcId, 8);
  assert.equal(orderMap[3].npcId, 8);
});

test("mergeGameSync lets the server order override a local refill marker on the same boxId", () => {
  // 服务端在 boxId 1 下发了新订单：服务端数据覆盖本地（含清除本地残留标记）。
  const base = {
    orderFlowerTot: {
      orderFlower: {
        orderMap: {
          1: { npcId: 1, isVideo: 0, __refillPending: true },
        },
      },
    },
  };
  const update = {
    orderFlowerTot: {
      orderFlower: {
        orderMap: {
          1: { npcId: 9, isVideo: 0 },
        },
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.deepEqual(merged.orderFlowerTot.orderFlower.orderMap, {
    1: { npcId: 9, isVideo: 0 },
  });
});
