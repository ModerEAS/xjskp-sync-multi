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

test("mergeGameSync preserves cultivated flowers when sparse sync sends an empty cultivate map", () => {
  const base = {
    $usrTot: {
      data: {
        bag: {
          23001: 5,
        },
      },
    },
    cultivateTot: {
      cultivateMap: {
        23001: { flowerId: 23001, lvl: 12, cTime: "2026-06-24T01:00:00.000Z" },
      },
    },
  };
  const afterSparseSync = mergeGameSync(base, {
    cultivateTot: {
      cultivateMap: {},
    },
  });

  assert.deepEqual(
    getCultivatedFlowerInventory(afterSparseSync).map((item) => [item.flowerId, item.count, item.lvl]),
    [[23001, 5, 12]],
  );
  assert.equal(summarizePlantCandidates(afterSparseSync)[0].flowerId, 23001);
});

test("mergeGameSync preserves omitted order fields and replaces explicitly empty order fields", () => {
  const base = {
    orderFlowerTot: {
      orderFlower: {
        orderSatin: {
          flowers: [[23001, 1]],
          finishCnt: 10,
          isVideo: 0,
          cTime: "2026-06-16T02:00:00.000Z",
          cdTime: "2026-06-16T02:00:00.000Z",
        },
        orderDecorate: {
          flowers: [[23002, 2]],
          finishCnt: 11,
          isVideo: 1,
          cTime: "2026-06-16T02:35:44.621Z",
          cdTime: "2026-06-16T02:35:44.621Z",
        },
      },
    },
  };
  const update = {
    orderFlowerTot: {
      orderFlower: {
        orderSatin: {
          flowers: [[23003, 3]],
          finishCnt: 11,
          isVideo: 1,
          cTime: "2026-06-16T02:35:44.621Z",
          cdTime: "2026-06-16T02:35:44.621Z",
        },
        orderDecorate: {},
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.deepEqual(merged.orderFlowerTot.orderFlower.orderSatin.flowers, [[23003, 3]]);
  assert.equal(merged.orderFlowerTot.orderFlower.orderSatin.finishCnt, 11);
  assert.deepEqual(merged.orderFlowerTot.orderFlower.orderDecorate, {});
});

test("mergeGameSync projects explicit OrderFlowerCtrl fields and preserves only fields absent from the response", () => {
  const completedSatin = {
    flowers: [[23031, 3]],
    finishCnt: 53,
    isVideo: 0,
    cTime: "2026-09-01T18:53:00.000+08:00",
    cdTime: "2026-09-01T18:54:00.000+08:00",
  };
  const completedDecorate = {
    flowers: [[23041, 2]],
    finishCnt: 52,
    isVideo: 0,
    cTime: "2026-09-01T18:53:00.000+08:00",
    cdTime: "2026-09-01T18:54:00.000+08:00",
  };
  const previous = {
    orderFlowerTot: {
      orderFlower: {
        orderSatin: { ...completedSatin, finishCnt: 52, flowers: [[23030, 1]] },
        orderDecorate: { ...completedDecorate, finishCnt: 51, flowers: [[23040, 1]] },
        orderMap: {
          1: { boxId: 1, npcId: 101, finishCnt: 4 },
        },
      },
    },
  };

  const afterFinish = mergeGameSync(previous, {
    orderFlowerTot: {
      orderFlower: {
        orderSatin: completedSatin,
        orderDecorate: completedDecorate,
      },
    },
  });
  const afterUnrelatedResponse = mergeGameSync(afterFinish, {
    $usrTot: { data: { bag: { 23031: 0 } } },
  });
  assert.equal(afterUnrelatedResponse.orderFlowerTot.orderFlower.orderSatin.finishCnt, 53);
  assert.equal(afterUnrelatedResponse.orderFlowerTot.orderFlower.orderDecorate.finishCnt, 52);
  assert.deepEqual(afterUnrelatedResponse.orderFlowerTot.orderFlower.orderMap, {
    1: { boxId: 1, npcId: 101, finishCnt: 4 },
  });

  const afterExplicitSnapshot = mergeGameSync(afterUnrelatedResponse, {
    orderFlowerTot: {
      orderFlower: {
        orderSatin: { ...completedSatin, finishCnt: 54, flowers: [[23032, 2]] },
        orderDecorate: null,
        orderMap: {},
      },
    },
  });
  assert.deepEqual(afterExplicitSnapshot.orderFlowerTot.orderFlower.orderSatin, {
    ...completedSatin, finishCnt: 54, flowers: [[23032, 2]],
  });
  assert.equal(afterExplicitSnapshot.orderFlowerTot.orderFlower.orderDecorate, null);
  assert.deepEqual(afterExplicitSnapshot.orderFlowerTot.orderFlower.orderMap, {});
});

test("mergeGameSync replaces a special order when its field is explicitly present", () => {
  const oldSatin = {
    flowers: [[23006, 3], [23016, 3]],
    finishCnt: 11,
    isVideo: 0,
    cTime: "2026-09-01T18:50:49.000+08:00",
    cdTime: "2026-09-01T18:51:49.000+08:00",
  };
  const currentSatin = {
    flowers: [[23003, 2], [23122, 3], [23002, 1]],
    finishCnt: 12,
    isVideo: 0,
    cTime: "2026-09-01T18:51:52.000+08:00",
    cdTime: "2026-09-01T18:52:52.000+08:00",
  };
  const mergedCurrent = mergeGameSync(
    { orderFlowerTot: { orderFlower: { orderSatin: oldSatin } } },
    { orderFlowerTot: { orderFlower: { orderSatin: currentSatin } } },
  );
  const afterStaleResponse = mergeGameSync(mergedCurrent, {
    orderFlowerTot: { orderFlower: { orderSatin: oldSatin } },
  });

  assert.deepEqual(afterStaleResponse.orderFlowerTot.orderFlower.orderSatin, oldSatin);
});

test("mergeGameSync projects an explicit special-order snapshot without local time heuristics", () => {
  const base = {
    flowers: [[23001, 1]], finishCnt: 12, isVideo: 0,
    cTime: "2026-09-01T18:51:52.000+08:00",
    cdTime: "2026-09-01T18:52:52.000+08:00",
  };
  const merged = mergeGameSync(
    { orderFlowerTot: { orderFlower: { orderSatin: base } } },
    { orderFlowerTot: { orderFlower: { orderSatin: {
      ...base, finishCnt: 13, cdTime: "not-a-time",
    } } } },
  );
  const satin = merged.orderFlowerTot.orderFlower.orderSatin;
  assert.equal(satin.cdTime, "not-a-time");
  assert.equal(satin.finishCnt, 13);
});

test("mergeGameSync accepts a later-day special order reset and same-task video state", () => {
  const base = {
    flowers: [[23001, 1]],
    finishCnt: 63,
    isVideo: 0,
    cTime: "2026-09-01T23:59:00.000+08:00",
    cdTime: "2026-09-01T23:59:30.000+08:00",
  };
  const dailyReset = {
    flowers: [[23002, 1]],
    finishCnt: 0,
    isVideo: 1,
    cTime: "2026-09-02T00:01:00.000+08:00",
    cdTime: "2026-09-02T00:01:00.000+08:00",
  };
  const afterReset = mergeGameSync(
    { orderFlowerTot: { orderFlower: { orderSatin: base } } },
    { orderFlowerTot: { orderFlower: { orderSatin: dailyReset } } },
  );
  const afterVideoState = mergeGameSync(afterReset, {
    orderFlowerTot: { orderFlower: { orderSatin: { ...dailyReset, isVideo: 0 } } },
  });

  assert.deepEqual(afterReset.orderFlowerTot.orderFlower.orderSatin, dailyReset);
  assert.equal(afterVideoState.orderFlowerTot.orderFlower.orderSatin.isVideo, 0);
  assert.deepEqual(afterVideoState.orderFlowerTot.orderFlower.orderSatin.flowers, [[23002, 1]]);
});

test("mergeGameSync keeps Shanghai business-day special-order resets timezone independent", () => {
  const moduleUrl = new URL("./garden-state.mjs", import.meta.url).href;
  const script = `
    import { mergeGameSync } from ${JSON.stringify(moduleUrl)};
    const base = { orderFlowerTot: { orderFlower: { orderSatin: {
      flowers: [[23001, 1]], finishCnt: 63, isVideo: 0,
      cTime: "2026-09-01T23:59:00.000+08:00", cdTime: "2026-09-01T23:59:30.000+08:00"
    } } } };
    const update = { orderFlowerTot: { orderFlower: { orderSatin: {
      flowers: [[23002, 1]], finishCnt: 0, isVideo: 0,
      cTime: "2026-09-02T00:01:00.000+08:00", cdTime: "2026-09-02T00:01:00.000+08:00"
    } } } };
    process.stdout.write(JSON.stringify(mergeGameSync(base, update).orderFlowerTot.orderFlower.orderSatin));
  `;
  const run = (TZ) => execFileSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: process.cwd(), encoding: "utf8", env: { ...process.env, TZ },
  });
  const utc = run("UTC");
  const shanghai = run("Asia/Shanghai");
  assert.equal(utc, shanghai);
  assert.equal(JSON.parse(utc).finishCnt, 0);
});

test("mergeGameSync preserves sparse team order fields and replaces explicit stored orders", () => {
  const base = {
    orderTeamTot: {
      orderTeam: {
        status: 2,
        startTime: 1_000,
        activeTime: 900,
        orderNum: 7,
        flowerId: 23001,
        rwd: { 2: 100 },
        highCntMap: { 4: 2 },
        storedOrders: [{ npcId: 2, expireTime: 9_000 }],
      },
    },
  };
  const update = {
    orderTeamTot: {
      orderTeam: {
        orderNum: 8,
        rwd: { 11: 200 },
        highCntMap: { 5: 3 },
        storedOrders: [],
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.equal(merged.orderTeamTot.orderTeam.startTime, 1_000);
  assert.equal(merged.orderTeamTot.orderTeam.flowerId, 23001);
  assert.deepEqual(merged.orderTeamTot.orderTeam.rwd, { 2: 100, 11: 200 });
  assert.deepEqual(merged.orderTeamTot.orderTeam.highCntMap, { 4: 2, 5: 3 });
  assert.deepEqual(merged.orderTeamTot.orderTeam.storedOrders, []);
});

test("mergeGameSync preserves stored team orders when update explicitly sends null", () => {
  const base = {
    orderTeamTot: {
      orderTeam: {
        storedOrders: [{ npcId: 2, expireTime: 9_000 }],
      },
    },
  };
  const update = {
    orderTeamTot: {
      orderTeam: {
        storedOrders: null,
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.deepEqual(merged.orderTeamTot.orderTeam.storedOrders, [{ npcId: 2, expireTime: 9_000 }]);
});

test("mergeGameSync applies team order itemAddChg only once", () => {
  const base = {
    $usrTot: {
      data: {
        bag: {
          300808: 2,
        },
      },
    },
    orderTeamTot: {
      orderTeam: {
        status: 2,
        rwd: { 2: 100 },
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
    },
    orderTeamTot: {
      orderTeam: {
        rwd: { 11: 200 },
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.equal(getBag(merged)[300808], 1);
  assert.deepEqual(merged.orderTeamTot.orderTeam.rwd, { 2: 100, 11: 200 });
});

test("mergeGameSync applies positive team order itemAddChg only once", () => {
  const base = {
    $usrTot: {
      data: {
        bag: {
          300808: 2,
        },
      },
    },
    orderTeamTot: {
      orderTeam: {
        rwd: { 2: 100 },
      },
    },
  };
  const update = {
    $usrTot: {
      itemAddChg: {
        itemMap: {
          300808: 1,
        },
      },
    },
    orderTeamTot: {
      orderTeam: {
        rwd: { 11: 200 },
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.equal(getBag(merged)[300808], 3);
  assert.deepEqual(merged.orderTeamTot.orderTeam.rwd, { 2: 100, 11: 200 });
});

test("mergeGameSync preserves higher same-day user counts when later order sync omits or resets them", () => {
  const base = {
    $usrTot: {
      cntMap: {
        109: { type: 109, tdyCnt: 40, totCnt: 3025, rTime: "2026-06-16T05:19:34.280Z" },
        116: { type: 116, tdyCnt: 39, totCnt: 1902, rTime: "2026-06-16T05:19:35.133Z" },
      },
    },
  };

  const omitted = mergeGameSync(base, {
    $usrTot: {
      cntMap: {
        116: { type: 116, tdyCnt: 40, totCnt: 1903, rTime: "2026-06-16T05:24:00.821Z" },
      },
    },
  });

  assert.equal(omitted.$usrTot.cntMap[109].tdyCnt, 40);
  assert.equal(omitted.$usrTot.cntMap[116].tdyCnt, 40);

  const reset = mergeGameSync(omitted, {
    $usrTot: {
      cntMap: {
        109: { type: 109, tdyCnt: 0, totCnt: 3025, rTime: "2026-06-16T05:24:00.770Z" },
      },
    },
  });

  assert.equal(reset.$usrTot.cntMap[109].tdyCnt, 40);
  assert.equal(reset.$usrTot.cntMap[109].totCnt, 3025);
});

test("mergeGameSync merges customer order maps independently from resident orders", () => {
  const base = {
    orderCustomerTot: {
      orderCustomer: {
        orderMap: {
          8: { artId: 300101, num: 1 },
        },
      },
    },
  };
  const update = {
    orderCustomerTot: {
      orderCustomer: {
        orderMap: {
          9: { artId: 300102, num: 2 },
        },
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.deepEqual(merged.orderCustomerTot.orderCustomer.orderMap, {
    8: { artId: 300101, num: 1 },
    9: { artId: 300102, num: 2 },
  });
});

test("mergeGameSync clears customer orders when server sends an empty customer order map", () => {
  const base = {
    orderCustomerTot: {
      orderCustomer: {
        orderMap: {
          6: { artId: 301603, num: 2 },
        },
      },
    },
  };
  const update = {
    orderCustomerTot: {
      orderCustomer: {
        orderMap: {},
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.deepEqual(merged.orderCustomerTot.orderCustomer.orderMap, {});
});

test("removeCustomerOrder drops a handled customer order from local sync state", () => {
  const sync = {
    orderCustomerTot: {
      orderCustomer: {
        orderMap: {
          3: { artId: 300622, num: 3 },
          5: { artId: 302923, num: 3 },
        },
      },
    },
  };

  const next = removeCustomerOrder(sync, 3);

  assert.deepEqual(next.orderCustomerTot.orderCustomer.orderMap, {
    5: { artId: 302923, num: 3 },
  });
  assert.deepEqual(sync.orderCustomerTot.orderCustomer.orderMap, {
    3: { artId: 300622, num: 3 },
    5: { artId: 302923, num: 3 },
  });
});

