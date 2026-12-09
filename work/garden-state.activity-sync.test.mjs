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

test("mergeGameSync merges activity map batches and nested cyclic story fields", () => {
  const base = {
    actTot: {
      map: {
        90001: {
          batchId: 90001,
          tmpType: 4003,
          score: 1,
          ext: { cyclicStory: { expOrderNum: 1 } },
        },
        80001: { batchId: 80001, tmpType: 4002 },
      },
    },
  };
  const update = {
    actTot: {
      map: {
        90001: {
          batchId: 90001,
          tmpType: 4003,
          ext: {
            cyclicStory: {
              orderInfo: {
                0: { orderId: 1, flowerId: 23001 },
              },
            },
          },
        },
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.equal(merged.actTot.map[80001].tmpType, 4002);
  assert.equal(merged.actTot.map[90001].score, 1);
  assert.equal(merged.actTot.map[90001].ext.cyclicStory.expOrderNum, 1);
  assert.equal(merged.actTot.map[90001].ext.cyclicStory.orderInfo[0].flowerId, 23001);
});

test("mergeGameSync sparsely merges activity taskRcdMap records by key and field", () => {
  const base = {
    actTot: {
      taskRcdMap: {
        "329|0": { batchId: 329, idx: 0, progress: { 1001: 1, 1002: 2 }, recvMap: {} },
        "401|0": { batchId: 401, idx: 0, progress: { 2001: 2 }, recvMap: { 2001: 1 } },
      },
    },
  };
  const recvOnlyUpdate = {
    actTot: {
      taskRcdMap: {
        "329|0": { recvMap: { 1001: 1 } },
      },
    },
  };

  const mergedAfterRecv = mergeGameSync(base, recvOnlyUpdate);
  const merged = mergeGameSync(mergedAfterRecv, {
    actTot: {
      taskRcdMap: {
        "329|0": { progress: { 1001: 80 } },
      },
    },
  });

  assert.deepEqual(merged.actTot.taskRcdMap["401|0"], base.actTot.taskRcdMap["401|0"]);
  assert.deepEqual(
    mergedAfterRecv.actTot.taskRcdMap["329|0"].progress,
    base.actTot.taskRcdMap["329|0"].progress,
  );
  assert.deepEqual(mergedAfterRecv.actTot.taskRcdMap["329|0"].recvMap, { 1001: 1 });
  assert.equal(merged.actTot.taskRcdMap["329|0"].batchId, 329);
  assert.equal(merged.actTot.taskRcdMap["329|0"].idx, 0);
  assert.deepEqual(merged.actTot.taskRcdMap["329|0"].progress, { 1001: 80 });
  assert.deepEqual(merged.actTot.taskRcdMap["329|0"].recvMap, { 1001: 1 });
});

test("mergeGameSync replaces cyclic note taskList with explicit list from update", () => {
  const base = {
    actTot: {
      map: {
        90001: {
          batchId: 90001,
          tmpType: 4003,
          ext: {
            cyclicNote: {
              taskList: [1001, 1002, 1003],
              phase: "waiting",
            },
          },
        },
      },
    },
  };
  const update = {
    actTot: {
      map: {
        90001: {
          batchId: 90001,
          tmpType: 4003,
          ext: {
            cyclicNote: {
              taskList: [2001, 2002, 2003],
              phase: "ready",
            },
          },
        },
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.deepEqual(merged.actTot.map[90001].ext.cyclicNote.taskList, [2001, 2002, 2003]);
});

test("mergeGameSync clears cyclic note taskList when update sends an empty list", () => {
  const base = {
    actTot: {
      map: {
        90001: {
          batchId: 90001,
          tmpType: 4003,
          ext: {
            cyclicNote: {
              taskList: [1001, 1002, 1003],
              phase: "waiting",
            },
          },
        },
      },
    },
  };
  const update = {
    actTot: {
      map: {
        90001: {
          batchId: 90001,
          tmpType: 4003,
          ext: {
            cyclicNote: {
              taskList: [],
            },
          },
        },
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.deepEqual(merged.actTot.map[90001].ext.cyclicNote.taskList, []);
});

test("mergeGameSync preserves cyclic note taskList when update omits it and merges other cyclic note fields", () => {
  const base = {
    actTot: {
      map: {
        90001: {
          batchId: 90001,
          tmpType: 4003,
          ext: {
            cyclicNote: {
              taskList: [1001, 1002, 1003],
              phase: "waiting",
              lastUpdated: "old",
            },
          },
        },
      },
    },
  };
  const update = {
    actTot: {
      map: {
        90001: {
          batchId: 90001,
          tmpType: 4003,
          ext: {
            cyclicNote: {
              phase: "ready",
              cycleCount: 2,
            },
          },
        },
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.deepEqual(merged.actTot.map[90001].ext.cyclicNote.taskList, [1001, 1002, 1003]);
  assert.equal(merged.actTot.map[90001].ext.cyclicNote.phase, "ready");
  assert.equal(merged.actTot.map[90001].ext.cyclicNote.cycleCount, 2);
});

test("mergeGameSync clears cyclic story orders when update explicitly sends empty orderInfo", () => {
  const base = {
    actTot: {
      map: {
        90001: {
          batchId: 90001,
          tmpType: 4003,
          ext: {
            cyclicStory: {
              expOrderNum: 1,
              orderInfo: {
                0: { orderId: 1, flowerId: 23001 },
              },
            },
          },
        },
      },
    },
  };
  const update = {
    actTot: {
      map: {
        90001: {
          batchId: 90001,
          tmpType: 4003,
          ext: {
            cyclicStory: {
              orderInfo: {},
            },
          },
        },
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.deepEqual(merged.actTot.map[90001].ext.cyclicStory.orderInfo, {});
  assert.equal(merged.actTot.map[90001].ext.cyclicStory.expOrderNum, 1);
});

test("mergeGameSync merges pearl place and recommendation maps without dropping existing places", () => {
  const base = {
    pearlTot: {
      pearl: {
        recvDailyDate: "2026-06-15T00:00:00.000Z",
      },
      placeMap: {
        1: {
          placeId: 1,
          laborUid: 7001,
          laborEndTime: "2026-06-16T03:00:00.000Z",
        },
      },
      otherHireMap: {
        7002: "2026-06-16T02:00:00.000Z",
      },
      recommendUserMap: {
        7001: { nickName: "小花匠" },
      },
      recommendList: [7001, 7002],
    },
  };
  const update = {
    pearlTot: {
      placeMap: {
        2: {
          placeId: 2,
        },
      },
      otherHireMap: {
        7003: "2026-06-16T04:00:00.000Z",
      },
      recommendUserMap: {
        7003: { nickName: "采珠人" },
      },
      recommendList: [7003],
    },
  };

  const merged = mergeGameSync(base, update);

  assert.deepEqual(Object.keys(merged.pearlTot.placeMap).sort(), ["1", "2"]);
  assert.equal(merged.pearlTot.pearl.recvDailyDate, "2026-06-15T00:00:00.000Z");
  assert.deepEqual(merged.pearlTot.otherHireMap, {
    7002: "2026-06-16T02:00:00.000Z",
    7003: "2026-06-16T04:00:00.000Z",
  });
  assert.deepEqual(merged.pearlTot.recommendUserMap, {
    7001: { nickName: "小花匠" },
    7003: { nickName: "采珠人" },
  });
  assert.deepEqual(merged.pearlTot.recommendList, [7003]);
});

test("mergeGameSync keeps active pearl labor fields when sparse place sync arrives", () => {
  const base = {
    pearlTot: {
      placeMap: {
        3: {
          placeId: 3,
          laborUid: 7003,
          laborEndTime: "2026-06-17T06:06:54.568Z",
          everyMakeNum: 3,
          recvCnt: 0,
          surplusRecvNum: 0,
        },
      },
    },
  };
  const update = {
    pearlTot: {
      placeMap: {
        3: {
          placeId: 3,
          laborUid: 0,
          laborEndTime: null,
          recvCnt: 4,
          surplusRecvNum: 12,
        },
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.equal(merged.pearlTot.placeMap[3].laborUid, 7003);
  assert.equal(merged.pearlTot.placeMap[3].laborEndTime, "2026-06-17T06:06:54.568Z");
  assert.equal(merged.pearlTot.placeMap[3].everyMakeNum, 3);
  assert.equal(merged.pearlTot.placeMap[3].recvCnt, 4);
  assert.equal(merged.pearlTot.placeMap[3].surplusRecvNum, 12);
});

test("mergeGameSync clears pearl labor fields when sync marks a completed place empty", () => {
  const base = {
    pearlTot: {
      placeMap: {
        1: {
          placeId: 1,
          laborUid: 7001,
          laborEndTime: "2026-06-17T06:06:54.568Z",
          everyMakeNum: 5,
          recvCnt: 38,
          surplusRecvNum: 0,
          eventId: 2,
        },
      },
    },
  };
  const update = {
    pearlTot: {
      placeMap: {
        1: {
          placeId: 1,
          laborUid: 0,
          laborEndTime: null,
          everyMakeNum: 0,
          recvCnt: 0,
          surplusRecvNum: 0,
          eventId: 0,
        },
      },
    },
  };

  const merged = mergeGameSync(base, update);

  assert.equal(merged.pearlTot.placeMap[1].laborUid, 0);
  assert.equal(merged.pearlTot.placeMap[1].laborEndTime, null);
  assert.equal(merged.pearlTot.placeMap[1].everyMakeNum, 0);
  assert.equal(merged.pearlTot.placeMap[1].eventId, 0);
});

test("mergeGameSync replaces visible material shop rows and purchase records from shopCultivate sync", () => {
  const base = {
    shopCultivate: {
      infoMap: {
        10001: [11, 3200],
        10002: [11, 4200],
      },
      bRecord: {
        10001: 1,
      },
      larTime: "2026-06-17T00:00:00.000Z",
    },
  };
  const refresh = mergeGameSync(base, {
    shopCultivate: {
      infoMap: {
        10003: [11, 5000],
      },
      bRecord: {},
      larTime: "2026-06-17T01:00:00.000Z",
    },
  });

  assert.deepEqual(refresh.shopCultivate.infoMap, {
    10003: [11, 5000],
  });
  assert.deepEqual(refresh.shopCultivate.bRecord, {});
  assert.equal(refresh.shopCultivate.larTime, "2026-06-17T01:00:00.000Z");
});

