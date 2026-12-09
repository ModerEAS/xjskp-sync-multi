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

test("mergeGameSync preserves main task state when sparse taskTot update omits main", () => {
  const base = {
    taskTot: {
      main: {
        curTaskId: 3440001,
        curValue: 72,
        recvMap: {},
      },
    },
  };
  const update = {
    taskTot: {
      dly: {
        score: 10,
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.deepEqual(merged.taskTot.main, base.taskTot.main);
  assert.equal(merged.taskTot.dly.score, 10);
});

test("mergeGameSync merges sparse main task updates without dropping current task id", () => {
  const base = {
    taskTot: {
      main: {
        curTaskId: 3440001,
        curValue: 72,
        recvMap: { 3430001: 1 },
      },
    },
  };
  const update = {
    taskTot: {
      main: {
        curValue: 80,
        uTime: "2026-06-22T06:39:13.674Z",
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.deepEqual(merged.taskTot.main, {
    curTaskId: 3440001,
    curValue: 80,
    recvMap: { 3430001: 1 },
    uTime: "2026-06-22T06:39:13.674Z",
  });
});

test("mergeGameSync merges sparse palace order updates without dropping order detail", () => {
  const base = {
    $usrTot: {
      data: {
        bag: {
          23070: 197,
        },
      },
    },
    videoDouble: {
      eTime: "2026-06-22T08:00:00.000Z",
    },
    orderPalaceTot: {
      orderPalace: {
        flowerId: 23070,
        num: 500,
        isFinish: false,
        cTime: "2026-05-21T23:58:32.444Z",
      },
    },
  };
  const update = {
    orderPalaceTot: {
      orderPalace: {
        isFinish: 1,
        uTime: "2026-06-22T06:04:46.854Z",
      },
    },
  };

  const merged = mergeGameSync(base, update);
  const status = summarizeOrderPalaceStatus(merged, {
    nowMs: Date.parse("2026-06-22T07:00:00.000Z"),
    nameMap: { 23070: "浅橘乒乓菊" },
  });

  assert.equal(merged.orderPalaceTot.orderPalace.flowerId, 23070);
  assert.equal(merged.orderPalaceTot.orderPalace.num, 500);
  assert.equal(status.status, "completed");
  assert.equal(status.flowerLabel, "浅橘乒乓菊 (23070)");
  assert.equal(status.need, 500);
  assert.equal(status.have, 197);
});

test("mergeGameSync replaces flower rack rows and applies rack item deltas", () => {
  const base = {
    $usrTot: {
      data: {
        bag: {
          305101: 72,
        },
      },
    },
    flowerRackTot: {
      flowerRackMap: {
        1: {
          rackId: 1,
          iid: 300101,
          num: 12,
          sellStartTime: "2026-06-16T00:00:00.000Z",
        },
        2: {
          rackId: 2,
          iid: 300102,
          num: 12,
          sellStartTime: "2026-06-16T00:00:00.000Z",
        },
        3: {
          rackId: 3,
          iid: 300103,
          num: 12,
          sellStartTime: "2026-06-16T01:00:00.000Z",
        },
      },
    },
  };
  const update = {
    $usrTot: {
      itemAddChg: {
        itemMap: {
          305101: -12,
        },
      },
    },
    flowerRackTot: {
      flowerRackMap: {
        1: {
          rackId: 1,
        },
        2: {
          rackId: 2,
          iid: 305101,
          num: 12,
          sellStartTime: "2026-06-16T02:00:00.000Z",
        },
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.deepEqual(merged.flowerRackTot.flowerRackMap[1], { rackId: 1 });
  assert.deepEqual(merged.flowerRackTot.flowerRackMap[2], {
    rackId: 2,
    iid: 305101,
    num: 12,
    sellStartTime: "2026-06-16T02:00:00.000Z",
  });
  assert.deepEqual(merged.flowerRackTot.flowerRackMap[3], {
    rackId: 3,
    iid: 300103,
    num: 12,
    sellStartTime: "2026-06-16T01:00:00.000Z",
  });
  assert.equal(getBag(merged)[305101], 60);
});

test("mergeGameSync merges guild land rows without dropping unchanged guild lands", () => {
  const base = {
    fmlTot: {
      fmlLand: {
        landMap: {
          501: { flwId: 23001, lvl: 2, matureFlwCnt: 2 },
          502: { flwId: 23002, lvl: 2, matureFlwCnt: 0 },
        },
      },
    },
  };
  const update = {
    fmlTot: {
      fmlLand: {
        landMap: {
          501: { flwId: 23001, lvl: 2, matureFlwCnt: 0 },
        },
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.deepEqual(merged.fmlTot.fmlLand.landMap[501], { flwId: 23001, lvl: 2, matureFlwCnt: 0 });
  assert.deepEqual(merged.fmlTot.fmlLand.landMap[502], { flwId: 23002, lvl: 2, matureFlwCnt: 0 });
});

