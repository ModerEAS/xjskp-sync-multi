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

test("mergeGameSync applies harvested itemAddChg into the user bag", () => {  const base = {
    $usrTot: {
      data: {
        bag: {
          23001: 0,
          23002: 5,
        },
      },
    },
    usrLandTot: {
      usrLand: {
        landMap: {
          1001: { state: 3, flowerId: 23001 },
        },
      },
    },
  };
  const update = {
    $usrTot: {
      itemAddChg: {
        itemMap: {
          23001: 52,
        },
      },
    },
    usrLandTot: {
      chgLandMap: {
        1001: {},
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.equal(getBag(merged)[23001], 52);
  assert.equal(getBag(merged)[23002], 5);
  assert.deepEqual(merged.usrLandTot.usrLand.landMap[1001], {});
});

test("mergeGameSync also applies itemAddChg itemAddRcdList item maps", () => {
  const base = {
    $usrTot: {
      data: {
        bag: {
          23001: 2,
          23002: 3,
        },
      },
    },
  };
  const update = {
    $usrTot: {
      itemAddChg: {
        itemAddRcdList: [
          { itemMap: { 23001: 4 } },
          { itemMap: { 23002: -1, 23003: 6 } },
        ],
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.equal(getBag(merged)[23001], 6);
  assert.equal(getBag(merged)[23002], 2);
  assert.equal(getBag(merged)[23003], 6);
});

test("mergeGameSync does not double apply the same item from itemAddChg itemMap and itemAddRcdList", () => {
  const base = {
    $usrTot: {
      data: {
        bag: {
          300703: 0,
        },
      },
    },
  };
  const update = {
    $usrTot: {
      itemAddChg: {
        itemMap: {
          300703: 1,
        },
        itemAddRcdList: [
          { itemMap: { 300703: 1 } },
        ],
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.equal(getBag(merged)[300703], 1);
});

test("mergeGameSync does not double add an item when itemAddChg and oi.bi both report it", () => {
  const base = {
    $usrTot: {
      data: {
        bag: {
          300808: 0,
        },
      },
    },
  };
  const update = {
    $usrTot: {
      itemAddChg: {
        itemAddRcdList: [
          { itemMap: { 300808: 1 } },
        ],
      },
      oi: {
        bi: {
          300808: 1,
        },
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.equal(getBag(merged)[300808], 1);
});

test("mergeGameSync does not double deduct an item when itemAddChg and oi.bo both report it", () => {
  const base = {
    $usrTot: {
      data: {
        bag: {
          300808: 2,
        },
      },
    },
  };
  const update = {
    $usrTot: {
      itemAddChg: {
        itemMap: {
          300808: -1,
        },
      },
      oi: {
        bo: {
          300808: -1,
        },
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.equal(getBag(merged)[300808], 1);
});

test("mergeGameSync applies a root itemAddChg deduction down to zero", () => {
  const base = {
    $usrTot: {
      data: {
        bag: {
          23015: 1,
        },
      },
    },
  };
  const update = {
    itemAddChg: {
      itemMap: {
        23015: -1,
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.equal(getBag(merged)[23015], 0);
});

test("mergeGameSync applies a root oi deduction to the current flower count", () => {
  const base = {
    $usrTot: {
      data: {
        bag: {
          23015: 5,
        },
      },
    },
  };
  const update = {
    oi: {
      bo: {
        23015: -2,
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.equal(getBag(merged)[23015], 3);
});

test("mergeGameSync applies duplicate root and $usrTot item changes only once", () => {
  const base = {
    $usrTot: {
      data: {
        bag: {
          23015: 2,
          23016: 4,
        },
      },
    },
  };
  const update = {
    itemAddChg: {
      itemMap: {
        23015: -1,
        23016: -2,
      },
    },
    $usrTot: {
      oi: {
        bo: {
          23015: -1,
        },
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.equal(getBag(merged)[23015], 1);
  assert.equal(getBag(merged)[23016], 2);
});

test("mergeGameSync does not apply water itemAddChg when an update bag still contains the old count", () => {
  const base = {
    $usrTot: {
      data: {
        bag: {
          [ITEM_IDS.WATER_DROP]: 1,
          23001: 2,
        },
      },
    },
  };
  const update = {
    $usrTot: {
      data: {
        bag: {
          [ITEM_IDS.WATER_DROP]: 1,
          23001: 2,
        },
      },
      itemAddChg: {
        itemAddRcdList: [
          { itemMap: { [ITEM_IDS.WATER_DROP]: 5 } },
        ],
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.equal(getBag(merged)[ITEM_IDS.WATER_DROP], 1);
  assert.equal(getBag(merged)[23001], 2);
});

test("mergeGameSync does not double apply itemAddChg when an update bag already has the new count", () => {
  const base = {
    $usrTot: {
      data: {
        bag: {
          [ITEM_IDS.WATER_DROP]: 1,
        },
      },
    },
  };
  const update = {
    $usrTot: {
      data: {
        bag: {
          [ITEM_IDS.WATER_DROP]: 6,
        },
      },
      itemAddChg: {
        itemAddRcdList: [
          { itemMap: { [ITEM_IDS.WATER_DROP]: 5 } },
        ],
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.equal(getBag(merged)[ITEM_IDS.WATER_DROP], 6);
});

test("mergeGameSync applies oi.bd water as an absolute bag count", () => {
  const base = {
    $usrTot: {
      data: {
        bag: {
          [ITEM_IDS.WATER_DROP]: 9,
        },
      },
    },
  };
  const update = {
    $usrTot: {
      oi: {
        bd: {
          [ITEM_IDS.WATER_DROP]: 10,
        },
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.equal(getBag(merged)[ITEM_IDS.WATER_DROP], 10);
});

test("mergeGameSync does not add oi.bi display delta on top of the same item's oi.bd absolute count", () => {
  const base = {
    $usrTot: {
      data: {
        bag: {
          [ITEM_IDS.PEARL]: 7700,
        },
      },
    },
  };
  const update = {
    $usrTot: {
      oi: {
        bd: {
          [ITEM_IDS.PEARL]: 7940,
        },
        bi: {
          [ITEM_IDS.PEARL]: 240,
        },
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.equal(getBag(merged)[ITEM_IDS.PEARL], 7940);
});

test("mergeGameSync does not subtract oi.bo display delta on top of the same item's oi.bd absolute count", () => {
  const base = {
    $usrTot: {
      data: {
        bag: {
          300808: 2,
        },
      },
    },
  };
  const update = {
    $usrTot: {
      oi: {
        bd: {
          300808: 1,
        },
        bo: {
          300808: -1,
        },
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.equal(getBag(merged)[300808], 1);
});

test("mergeGameSync deduplicates root oi.bd with nested $usrTot.oi.bi for the same item", () => {
  const base = {
    $usrTot: {
      data: {
        bag: {
          [ITEM_IDS.PEARL]: 7700,
        },
      },
    },
  };
  const update = {
    oi: {
      bd: {
        [ITEM_IDS.PEARL]: 7940,
      },
    },
    $usrTot: {
      oi: {
        bi: {
          [ITEM_IDS.PEARL]: 240,
        },
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.equal(getBag(merged)[ITEM_IDS.PEARL], 7940);
});

test("mergeGameSync keeps applying bi-only deltas for other items when oi.bd covers one item", () => {
  const base = {
    $usrTot: {
      data: {
        bag: {
          [ITEM_IDS.PEARL]: 7700,
          23015: 5,
        },
      },
    },
  };
  const update = {
    $usrTot: {
      oi: {
        bd: {
          [ITEM_IDS.PEARL]: 7940,
        },
        bi: {
          [ITEM_IDS.PEARL]: 240,
          23015: 2,
        },
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.equal(getBag(merged)[ITEM_IDS.PEARL], 7940);
  assert.equal(getBag(merged)[23015], 7);
});

test("mergeGameSync still applies a bi-only delta when oi.bd is absent", () => {
  const base = {
    $usrTot: {
      data: {
        bag: {
          [ITEM_IDS.PEARL]: 7700,
        },
      },
    },
  };
  const update = {
    $usrTot: {
      oi: {
        bi: {
          [ITEM_IDS.PEARL]: 240,
        },
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.equal(getBag(merged)[ITEM_IDS.PEARL], 7940);
});

test("mergeGameSync still applies a bd-only absolute count without a display delta", () => {
  const base = {
    $usrTot: {
      data: {
        bag: {
          [ITEM_IDS.PEARL]: 7700,
        },
      },
    },
  };
  const update = {
    $usrTot: {
      oi: {
        bd: {
          [ITEM_IDS.PEARL]: 7940,
        },
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.equal(getBag(merged)[ITEM_IDS.PEARL], 7940);
});

test("mergeGameSync follows the current client and does not apply display-only experience deltas", () => {
  const base = {
    $usrTot: {
      data: {
        lvl: 40,
        lvlExp: 9800000,
        bag: {
          [ITEM_IDS.WATER_DROP]: 1,
        },
      },
    },
  };

  const fromItemAddChg = mergeGameSync(base, {
    $usrTot: {
      itemAddChg: {
        itemMap: {
          [ITEM_IDS.EXPERIENCE]: 50000,
        },
      },
    },
  });
  assert.equal(fromItemAddChg.$usrTot.data.lvlExp, 9800000);
  assert.equal(getBag(fromItemAddChg)[ITEM_IDS.EXPERIENCE], undefined);

  const fromOutInDelta = mergeGameSync(fromItemAddChg, {
    $usrTot: {
      oi: {
        bi: {
          [ITEM_IDS.EXPERIENCE]: 40000,
        },
      },
    },
  });
  assert.equal(fromOutInDelta.$usrTot.data.lvlExp, 9800000);

  const fromOutInSet = mergeGameSync(fromOutInDelta, {
    $usrTot: {
      oi: {
        bd: {
          [ITEM_IDS.EXPERIENCE]: 9900000,
        },
      },
    },
  });
  assert.equal(fromOutInSet.$usrTot.data.lvlExp, 9900000);
});

test("experience evidence treats data as state and deduplicates client display containers", () => {
  const base = {
    $usrTot: {
      data: {
        lvl: 40,
        lvlExp: 100,
      },
    },
  };
  const response = {
    $usrTot: {
      data: {
        lvl: 40,
        lvlExp: 110,
      },
      itemAddChg: {
        itemMap: {
          [ITEM_IDS.EXPERIENCE]: 10,
        },
        itemAddRcdList: [
          {
            itemMap: {
              [ITEM_IDS.EXPERIENCE]: 10,
            },
          },
        ],
      },
      oi: {
        bi: {
          [ITEM_IDS.EXPERIENCE]: 10,
        },
      },
    },
  };

  const evidence = parseExperienceSettlementEvidence(base, response);

  assert.deepEqual(evidence.absoluteCandidates, [
    { source: "$usrTot.data.lvlExp", value: 110 },
  ]);
  assert.deepEqual(evidence.deltaCandidates, [
    { source: "$usrTot.itemAddChg.itemMap[2]", value: 10 },
    { source: "$usrTot.itemAddChg.itemAddRcdList[0].itemMap[2]", value: 10 },
    { source: "$usrTot.oi.bi[2]", value: 10 },
  ]);
  assert.equal(evidence.deduplicatedDelta, 10);
  assert.equal(evidence.resolvedLevel, 40);
  assert.equal(evidence.resolvedExp, 110);
  assert.equal(evidence.actualExpDelta, 10);
  assert.equal(evidence.resolution, "authoritative-absolute");
  assert.equal(evidence.conflict, false);
  assert.equal(mergeGameSync(base, response).$usrTot.data.lvlExp, 110);
});

test("experience evidence reports an absolute and display delta mismatch", () => {
  const evidence = parseExperienceSettlementEvidence(
    {
      $usrTot: {
        data: {
          lvl: 40,
          lvlExp: 100,
        },
      },
    },
    {
      $usrTot: {
        data: {
          lvl: 40,
          lvlExp: 110,
        },
        oi: {
          bi: {
            [ITEM_IDS.EXPERIENCE]: 20,
          },
        },
      },
    },
  );

  assert.equal(evidence.resolvedExp, 110);
  assert.equal(evidence.actualExpDelta, 10);
  assert.equal(evidence.conflict, true);
  assert.equal(evidence.conflictReason, "absolute-delta-mismatch");
});

test("experience snapshot reconciliation does not reapply a response merged by wrapper and caller", () => {
  const base = {
    $usrTot: {
      data: {
        lvl: 40,
        lvlExp: 100,
      },
    },
  };
  const response = {
    $usrTot: {
      data: {
        lvl: 40,
        lvlExp: 110,
      },
      oi: {
        bi: {
          [ITEM_IDS.EXPERIENCE]: 10,
        },
      },
    },
  };

  const wrapperSnapshot = mergeGameSync(base, response);
  const callerSnapshot = mergeGameSync(base, response);
  const reconciled = mergeExperienceSync(callerSnapshot, wrapperSnapshot);

  assert.equal(wrapperSnapshot.$usrTot.data.lvlExp, 110);
  assert.equal(callerSnapshot.$usrTot.data.lvlExp, 110);
  assert.equal(reconciled.$usrTot.data.lvlExp, 110);
});

test("experience evidence fails closed on same-level regression and preserves the upper snapshot", () => {
  const base = {
    $usrTot: {
      data: {
        lvl: 40,
        lvlExp: 100,
      },
    },
  };
  const response = {
    $usrTot: {
      data: {
        lvl: 40,
        lvlExp: 90,
      },
    },
  };

  const evidence = parseExperienceSettlementEvidence(base, response);
  const merged = mergeGameSync(base, response);

  assert.equal(evidence.regression, true);
  assert.equal(evidence.conflict, true);
  assert.equal(evidence.conflictReason, "same-level-experience-regression");
  assert.equal(evidence.resolvedLevel, 40);
  assert.equal(evidence.resolvedExp, 100);
  assert.equal(merged.$usrTot.data.lvlExp, 100);
});

test("experience evidence accepts an explicit level-up with an absolute reset", () => {
  const evidence = parseExperienceSettlementEvidence(
    {
      $usrTot: {
        data: {
          lvl: 49,
          lvlExp: 990,
        },
      },
    },
    {
      $usrTot: {
        data: {
          lvl: 50,
          lvlExp: 10,
        },
        oi: {
          bi: {
            [ITEM_IDS.EXPERIENCE]: 20,
          },
        },
      },
    },
  );

  assert.equal(evidence.responseLevel, 50);
  assert.equal(evidence.resolvedLevel, 50);
  assert.equal(evidence.resolvedExp, 10);
  assert.equal(evidence.actualExpDelta, 20);
  assert.equal(evidence.resolution, "authoritative-level-up");
  assert.equal(evidence.conflict, false);
});

test("experience evidence preserves the snapshot when a response has no experience fields", () => {
  const evidence = parseExperienceSettlementEvidence(
    {
      $usrTot: {
        data: {
          lvl: 40,
          lvlExp: 100,
        },
      },
    },
    {
      usrLandTot: {
        usrLand: {
          landMap: {},
        },
      },
    },
  );

  assert.equal(evidence.resolvedLevel, 40);
  assert.equal(evidence.resolvedExp, 100);
  assert.equal(evidence.actualExpDelta, 0);
  assert.equal(evidence.resolution, "no-experience-evidence");
  assert.equal(evidence.conflict, false);
});

test("mergeExperienceSync refreshes experience without overwriting stale bag snapshots", () => {
  const base = {
    $usrTot: {
      data: {
        lvl: 40,
        lvlExp: 9800000,
        bag: {
          [ITEM_IDS.WATER_DROP]: 25,
          23001: 7,
        },
      },
    },
  };

  const update = {
    $usrTot: {
      data: {
        lvl: 40,
        bag: {
          [ITEM_IDS.WATER_DROP]: 1,
          23001: 0,
        },
      },
      oi: {
        bd: {
          [ITEM_IDS.EXPERIENCE]: 9900000,
        },
      },
    },
  };

  const merged = mergeExperienceSync(base, update);

  assert.equal(merged.$usrTot.data.lvlExp, 9900000);
  assert.equal(merged.$usrTot.data.lvl, 40);
  assert.equal(getBag(merged)[ITEM_IDS.WATER_DROP], 25);
  assert.equal(getBag(merged)[23001], 7);
});

