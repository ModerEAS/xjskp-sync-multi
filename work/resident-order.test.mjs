// work/resident-order.test.mjs — order-state 测试拆分：resident-order 场景
// 每条测试原样搬自 work/order-state.test.mjs（断言未改）。

import test from "node:test";
import assert from "node:assert/strict";
import {
  loadOrderFlowerConfig,
  markOrdinaryResidentOrderRefill,
  summarizeOrderFlowerStatus,
} from "./order-state.mjs";
import { NOW } from "./order-state-test-helpers.mjs";

test("summarizeOrderFlowerStatus reports satin and decorate orders from orderFlowerTot", () => {
  const sync = {
    $usrTot: {
      data: {
        bag: {
          23001: 12,
          23002: 1,
          23003: 8,
          23004: 0,
        },
      },
    },
    orderFlowerTot: {
      orderFlower: {
        orderSatin: {
          flowers: [[23001, 10], [23002, 2]],
          npcId: 101,
          dialogId: 201,
          finishCnt: 3,
          isVideo: 0,
          cdTime: "2026-06-16T01:59:00.000Z",
          cTime: "2026-06-16T01:10:00.000Z",
        },
        orderDecorate: {
          flowers: [[23003, 5]],
          npcId: 102,
          dialogId: 202,
          finishCnt: 1,
          isVideo: 0,
          cdTime: "2026-06-16T02:05:00.000Z",
          cTime: "2026-06-16T01:20:00.000Z",
        },
      },
    },
  };

  const status = summarizeOrderFlowerStatus(sync, {
    nowMs: NOW,
    nameMap: {
      23001: "白百合",
      23002: "康乃馨",
      23003: "铃兰",
    },
  });

  assert.equal(status.satin.exists, true);
  assert.equal(status.satin.status, "missing-items");
  assert.equal(status.satin.statusText, "缺少材料");
  assert.equal(status.satin.canFinish, false);
  assert.equal(status.satin.requirements[0].name, "白百合");
  assert.equal(status.satin.requirements[1].missing, 1);
  assert.equal(status.satin.completedCount, null);
  assert.equal(status.satin.completedCountSource, "panel-missing");
  assert.equal(status.satin.finishCnt, 3);

  assert.equal(status.decorate.exists, true);
  assert.equal(status.decorate.status, "cooldown");
  assert.equal(status.decorate.statusText, "冷却中");
  assert.equal(status.decorate.remainingMs, 300000);
  assert.equal(status.decorate.requirements[0].enough, true);
  assert.equal(status.decorate.completedCount, null);
  assert.equal(status.decorate.completedCountSource, "panel-missing");
  assert.equal(status.decorate.finishCnt, 1);
});

test("summarizeOrderFlowerStatus reports finishable and video orders", () => {
  const sync = {
    $usrTot: {
      data: {
        bag: { 23001: 99 },
      },
    },
    orderFlowerTot: {
      orderFlower: {
        orderSatin: {
          flowers: [[23001, 3]],
          npcId: 101,
          dialogId: 201,
          finishCnt: 0,
          isVideo: 0,
          cdTime: "2026-06-16T01:00:00.000Z",
          cTime: "2026-06-16T01:00:00.000Z",
        },
        orderDecorate: {
          flowers: [[23001, 3]],
          npcId: 102,
          dialogId: 202,
          finishCnt: 0,
          isVideo: 1,
          videoRwd: { 1001: 2 },
          cdTime: "2026-06-16T01:00:00.000Z",
          cTime: "2026-06-16T01:00:00.000Z",
        },
      },
    },
  };

  const status = summarizeOrderFlowerStatus(sync, { nowMs: NOW, nameMap: { 23001: "白百合" } });

  assert.equal(status.satin.status, "ready");
  assert.equal(status.satin.statusText, "可完成");
  assert.equal(status.satin.canFinish, true);
  assert.equal(status.decorate.status, "video");
  assert.equal(status.decorate.statusText, "视频订单");
  assert.equal(status.decorate.isVideo, true);
});

test("ordinary resident submission keeps a config-backed refill countdown placeholder", () => {
  const config = loadOrderFlowerConfig();
  const sync = {
    orderFlowerTot: {
      orderFlower: {
        orderMap: {
          1: {
            boxId: 1,
            flowers: [[23001, 2]],
            isVideo: 0,
            cdTime: "2026-06-16T01:00:00.000Z",
          },
          2: {
            boxId: 2,
            flowers: [],
            isVideo: 1,
            cdTime: "2026-06-16T01:00:00.000Z",
          },
        },
      },
    },
  };

  const marked = markOrdinaryResidentOrderRefill(sync, 1, {
    nowMs: NOW,
    cooldownSeconds: config.orderCdSeconds,
  });
  const status = summarizeOrderFlowerStatus(marked, { nowMs: NOW + 2_000 });
  const refill = status.ordinary.orders.find((order) => order.boxId === 1);

  assert.equal(config.orderCdSeconds, 42);
  assert.equal(status.ordinary.total, 2);
  assert.equal(refill.refillPending, true);
  assert.equal(refill.status, "refill-cooldown");
  assert.equal(refill.statusText, "等待服务端补位");
  assert.equal(refill.remainingMs, 40_000);
  assert.equal(refill.remainingText, "0分40秒");
  assert.equal(refill.canFinish, false);
  assert.equal(marked.orderFlowerTot.orderFlower.orderMap[2].isVideo, 1);
  assert.equal(sync.orderFlowerTot.orderFlower.orderMap[1].__refillPending, undefined);
});

test("ordinary resident refill marker expires after its countdown when the server has not refilled", () => {
  const marked = markOrdinaryResidentOrderRefill({
    videoDouble: { eTime: new Date(NOW + 3 * 60 * 1000).toISOString() },
    orderFlower: {
      orderMap: {
        1: { boxId: 1, npcId: 3, flowers: [[23001, 2]] },
      },
    },
    $usrTot: {
      data: {
        bag: { 23001: 99 },
      },
    },
  }, 1, {
    nowMs: NOW,
    cooldownSeconds: 42,
  });

  // 冷却期（cdTime 未到）：等待服务端补位，禁止重复提交
  const during = summarizeOrderFlowerStatus(marked, { nowMs: NOW + 2_000 });
  assert.equal(during.ordinary.orders[0].status, "refill-cooldown");
  assert.equal(during.ordinary.orders[0].remainingMs, 40_000);
  assert.equal(during.ordinary.orders[0].canFinish, false);

  // 冷却结束后：补位标记失效，不再永久"等待服务端补位"；
  // 恢复为按订单数据判断（此例 npcId=3、flowers 齐备 → 可完成）
  const after = summarizeOrderFlowerStatus(marked, { nowMs: NOW + 43_000 });
  assert.equal(after.ordinary.orders[0].status, "ready");
  assert.equal(after.ordinary.orders[0].canFinish, true);
  assert.equal(after.ordinary.orders[0].refillPending, true);
});

test("summarizeOrderFlowerStatus uses home popup daily counts before order finishCnt", () => {
  const sync = {
    $usrTot: {
      data: {
        bag: { 23001: 99 },
      },
      cntMap: {
        105: { type: 105, tdyCnt: 27, totCnt: 300, rTime: "2026-06-16T01:00:00.000Z" },
        109: { type: 109, tdyCnt: 12, totCnt: 120, rTime: "2026-06-16T01:00:00.000Z" },
        116: { type: 116, tdyCnt: 4, totCnt: 80, rTime: "2026-06-16T01:00:00.000Z" },
      },
    },
    statisticsTot: {
      statisticsMap: {
        [Date.parse("2026-06-16T00:00:00.000Z")]: {
          dayId: Date.parse("2026-06-16T00:00:00.000Z"),
          orderSatinFinishNum: 99,
          orderDecorateFinishNum: 88,
          orderFlowerFinishNum: 66,
        },
      },
    },
    orderFlowerTot: {
      orderFlower: {
        orderSatin: {
          flowers: [[23001, 3]],
          finishCnt: 9,
          isVideo: 0,
          cdTime: "2026-06-16T01:00:00.000Z",
        },
        orderDecorate: {
          flowers: [[23001, 3]],
          finishCnt: 7,
          isVideo: 0,
          cdTime: "2026-06-16T01:00:00.000Z",
        },
      },
    },
  };

  const status = summarizeOrderFlowerStatus(sync, { nowMs: NOW, nameMap: { 23001: "白百合" } });

  assert.equal(status.satin.completedCount, 11);
  assert.equal(status.satin.completedCountSource, "home-popup");
  assert.equal(status.satin.homePopupCompletedCount, 11);
  assert.equal(status.satin.businessStatsCompletedCount, 99);
  assert.equal(status.satin.finishCnt, 9);

  assert.equal(status.decorate.completedCount, 3);
  assert.equal(status.decorate.completedCountSource, "home-popup");
  assert.equal(status.decorate.homePopupCompletedCount, 3);
  assert.equal(status.decorate.businessStatsCompletedCount, 88);
  assert.equal(status.decorate.finishCnt, 7);

  assert.equal(status.ordinary.completedCount, 27);
  assert.equal(status.ordinary.completedCountSource, "home-popup");
  assert.equal(status.ordinary.completedCountSourceText, "右下角弹窗");
  assert.equal(status.ordinary.homePopupCompletedCount, 27);
  assert.equal(status.ordinary.businessStatsCompletedCount, 66);
  assert.equal(status.ordinary.countType, 105);
  assert.equal(status.ordinary.statField, "orderFlowerFinishNum");
});

test("summarizeOrderFlowerStatus falls back to business statistics when daily counts are missing", () => {
  const dayId = Date.parse("2026-06-16T00:00:00.000Z");
  const sync = {
    $usrTot: {
      data: { bag: { 23001: 99 } },
    },
    statisticsTot: {
      statisticsMap: {
        [dayId]: {
          dayId,
          orderSatinFinishNum: 21,
          orderDecorateFinishNum: 34,
          orderFlowerFinishNum: 56,
        },
      },
    },
    orderFlowerTot: {
      orderFlower: {
        orderSatin: { flowers: [[23001, 3]], finishCnt: 9, isVideo: 0, cTime: "2026-06-16T01:00:00.000Z", cdTime: "2026-06-16T01:00:00.000Z" },
        orderDecorate: { flowers: [[23001, 3]], finishCnt: 7, isVideo: 0, cTime: "2026-06-16T01:00:00.000Z", cdTime: "2026-06-16T01:00:00.000Z" },
      },
    },
  };

  const status = summarizeOrderFlowerStatus(sync, { nowMs: NOW, nameMap: { 23001: "白百合" } });

  assert.equal(status.satin.completedCount, 21);
  assert.equal(status.satin.completedCountSource, "business-statistics");
  assert.equal(status.decorate.completedCount, 34);
  assert.equal(status.decorate.completedCountSource, "business-statistics");
  assert.equal(status.ordinary.completedCount, 56);
  assert.equal(status.ordinary.completedCountSource, "business-statistics");
  assert.equal(status.ordinary.completedCountSourceText, "经营状况");
  assert.equal(status.ordinary.homePopupCompletedCount, null);
  assert.equal(status.ordinary.businessStatsCompletedCount, 56);
});

test("summarizeOrderFlowerStatus handles missing orders", () => {
  const status = summarizeOrderFlowerStatus({ orderFlowerTot: { orderFlower: {} } }, { nowMs: NOW });

  assert.equal(status.satin.exists, false);
  assert.equal(status.satin.statusText, "未生成/未开启");
  assert.equal(status.decorate.exists, false);
  assert.equal(status.decorate.statusText, "未生成/未开启");
});

test("summarizeOrderFlowerStatus parses ordinary resident orderMap entries", () => {
  const status = summarizeOrderFlowerStatus({
    videoDouble: { eTime: new Date(NOW + 5 * 60 * 1000).toISOString() },
    $usrTot: {
      data: {
        bag: {
          23001: 4,
          23002: 1,
        },
      },
    },
    orderFlowerTot: {
      orderFlower: {
        orderMap: {
          101: {
            boxId: 101,
            flowers: [[23001, 3]],
            isVideo: 0,
            cdTime: "2026-06-16T01:00:00.000Z",
          },
          102: {
            boxId: 102,
            flowers: [[23001, 1]],
            isVideo: 1,
            cdTime: "2026-06-16T01:00:00.000Z",
          },
          103: {
            boxId: 103,
            flowers: [[23001, 1]],
            isVideo: 0,
            cdTime: "2026-06-16T03:00:00.000Z",
          },
          104: {
            boxId: 104,
            flowers: [[23002, 2]],
            isVideo: 0,
            cdTime: "2026-06-16T01:00:00.000Z",
          },
        },
      },
    },
  }, { nowMs: NOW, nameMap: { 23001: "白百合", 23002: "粉玫瑰" } });

  assert.equal(status.ordinary.total, 4);
  assert.deepEqual(status.ordinary.orders.map((order) => [order.boxId, order.status, order.canFinish]), [
    [101, "ready", true],
    [102, "video", false],
    [103, "cooldown", false],
    [104, "missing-items", false],
  ]);
  assert.deepEqual(status.ordinary.orders[0].requirements, [
    {
      itemId: 23001,
      name: "白百合",
      label: "白百合 (23001)",
      need: 3,
      have: 4,
      missing: 0,
      enough: true,
    },
  ]);
});

test("ordinary resident orders without finishCnt stay trustworthy", () => {
  // 该区服的 orderMap 整份都不带 finishCnt：缺失要按 0 处理，否则所有居民单都会被判
  // stateKnown=false，动作被过滤掉，表现为居民单永不提交。
  const status = summarizeOrderFlowerStatus({
    videoDouble: { eTime: new Date(NOW + 5 * 60 * 1000).toISOString() },
    $usrTot: { data: { bag: { 23001: 9 } } },
    orderFlowerTot: {
      orderFlower: {
        orderMap: {
          301: {
            boxId: 301,
            flowers: [[23001, 2]],
            isVideo: 0,
            cTime: "2026-06-16T01:00:00.000Z",
            cdTime: "2026-06-16T01:00:00.000Z",
          },
          302: {
            boxId: 302,
            flowers: [[23001, 1]],
            isVideo: 0,
            finishCnt: "oops",
            cTime: "2026-06-16T01:00:00.000Z",
            cdTime: "2026-06-16T01:00:00.000Z",
          },
        },
      },
    },
  }, { nowMs: NOW, nameMap: { 23001: "白百合" } });

  const [missing, invalid] = status.ordinary.orders;
  assert.equal(missing.boxId, 301);
  assert.equal(missing.stateKnown, true);
  assert.equal(missing.finishCnt, null);
  assert.equal(missing.canFinish, true);

  assert.equal(invalid.boxId, 302);
  assert.equal(invalid.stateKnown, false);
  assert.equal(invalid.stateReason, "finishCnt-invalid");
});
