// work/video-order.test.mjs — order-state 测试拆分：video-order 场景
// 每条测试原样搬自 work/order-state.test.mjs（断言未改）。

import test from "node:test";
import assert from "node:assert/strict";
import {
  ORDER_FLOWER_IFACES,
  getAutoSubmitOrderActions,
  getAutoSubmitVideoOrderActions,
  summarizeOrderFlowerStatus,
} from "./order-state.mjs";
import { NOW } from "./order-state-test-helpers.mjs";

test("video resident orders without flowers stay claimable through gs.usr.share", () => {
  // 视频单不下发 flowers，旧逻辑会判成 invalid。实测 gs.usr.share 不需要广告 token，
  // 所以这里必须识别成 videoClaimable 并生成分享动作。
  const status = summarizeOrderFlowerStatus({
    $usrTot: { data: { bag: {} }, cntMap: { 109: { type: 109, tdyCnt: 3 }, 116: { type: 116, tdyCnt: 3 } } },
    orderFlowerTot: {
      orderFlower: {
        orderMap: {
          401: {
            npcId: 8,
            dialogId: 1,
            isVideo: 1,
            videoRwd: { 1: 4 },
            cTime: "2026-06-16T01:00:00.000Z",
            cdTime: "2026-06-16T01:00:00.000Z",
          },
        },
      },
    },
  }, { nowMs: NOW, nameMap: {} });

  const order = status.ordinary.orders[0];
  assert.equal(order.isVideo, true);
  assert.equal(order.status, "video");
  assert.equal(order.canFinish, false);
  assert.equal(order.videoClaimable, true);
  assert.equal(order.videoShareId, 5);
  assert.deepEqual(order.videoRwd, { 1: 4 });

  const actions = getAutoSubmitOrderActions(status, { autoSubmitEnabled: true });
  assert.deepEqual(actions.map((action) => ({
    iface: action.iface,
    args: action.args,
    reason: action.reason,
    isVideoAction: action.isVideoAction,
  })), [{
    iface: ORDER_FLOWER_IFACES.shareReward,
    args: { shareId: 5, ext: { opType: 1, id: 401 } },
    reason: "video-claimable",
    isVideoAction: true,
  }]);
});

test("video order actions survive an unknown resident board count", () => {
  // 无 cntMap[105]/[109]/[116] 且无 statisticsTot 时居民板计数未知；
  // 旧逻辑 getAutoSubmitOrderActions 直接 return []，把不依赖本机计数的视频单一起丢掉
  //（元宝 2~4 / 绸缎 1~5 / 建材 3~5，三类各 5 单/日）。
  const status = summarizeOrderFlowerStatus({
    $usrTot: { data: { bag: {} } },
    orderFlowerTot: {
      orderFlower: {
        orderMap: {
          601: { isVideo: 1, cdTime: "2026-06-16T01:00:00.000Z", cTime: "2026-06-16T00:30:00.000Z" },
          602: { isVideo: 1, cdTime: "2026-06-16T01:00:00.000Z", cTime: "2026-06-16T00:30:00.000Z" },
        },
      },
    },
  }, { nowMs: NOW });
  assert.equal(status.residentBoard.completedCount, null);

  // 视频动作生成器本身不看计数，未知时按每轮上限与服务端 c_share.limit 处理。
  assert.deepEqual(
    getAutoSubmitVideoOrderActions(status, { videoMaxCount: 3 }).map((action) => action.boxId),
    [601, 602],
  );

  const actions = getAutoSubmitOrderActions(status, { autoSubmitEnabled: true });
  assert.deepEqual(
    actions.map((action) => [action.boxId, action.isVideoAction]),
    [[601, true], [602, true]],
  );
  // 计数未知时无法给出板数推进轨迹，按既有日目标已满分支的口径落 null，绝不伪造 0。
  assert.deepEqual(actions.map((action) => action.residentBoardTotalBefore), [null, null]);
  assert.deepEqual(actions.map((action) => action.residentBoardTotalAfter), [null, null]);
});

test("video special orders use their own shareId and no boxId argument", () => {
  const status = summarizeOrderFlowerStatus({
    $usrTot: { data: { bag: { 23014: 9 } }, cntMap: { 109: { type: 109, tdyCnt: 3 }, 116: { type: 116, tdyCnt: 3 } } },
    orderFlowerTot: {
      orderFlower: {
        orderDecorate: {
          npcId: 8,
          dialogId: 1,
          flowers: [[23014, 5]],
          finishCnt: 11,
          isVideo: 1,
          videoRwd: { 1340: 4 },
          cTime: "2026-06-16T01:00:00.000Z",
          cdTime: "2026-06-16T01:00:00.000Z",
        },
      },
    },
  }, { nowMs: NOW, nameMap: { 23014: "蓝雪花" } });

  assert.equal(status.decorate.videoClaimable, true);
  assert.equal(status.decorate.videoShareId, 34);

  const actions = getAutoSubmitOrderActions(status, { autoSubmitEnabled: true });
  assert.deepEqual(actions.map((action) => [action.kind, action.args]), [
    ["decorate", { shareId: 34, ext: { opType: 1 } }],
  ]);
});

test("video orders stay unclaimable while cooling down or after the daily limit", () => {
  const cooling = summarizeOrderFlowerStatus({
    $usrTot: { data: { bag: {} }, cntMap: { 109: { type: 109, tdyCnt: 3 }, 116: { type: 116, tdyCnt: 3 } } },
    orderFlowerTot: {
      orderFlower: {
        orderMap: {
          501: {
            isVideo: 1,
            cdTime: "2026-06-16T05:00:00.000Z",
            cTime: "2026-06-16T04:00:00.000Z",
          },
        },
      },
    },
  }, { nowMs: NOW });
  assert.equal(cooling.ordinary.orders[0].status, "cooldown");
  assert.equal(cooling.ordinary.orders[0].videoClaimable, false);
  assert.deepEqual(getAutoSubmitOrderActions(cooling, { autoSubmitEnabled: true }), []);

  const capped = summarizeOrderFlowerStatus({
    $usrTot: { data: { bag: {} }, cntMap: { 109: { type: 109, tdyCnt: 3 }, 116: { type: 116, tdyCnt: 3 } } },
    orderFlowerTot: {
      orderFlower: {
        orderMap: {
          502: {
            isVideo: 1,
            cdTime: "2026-06-16T01:00:00.000Z",
            cTime: "2026-06-16T00:30:00.000Z",
          },
        },
      },
    },
  }, { nowMs: NOW });
  assert.equal(capped.ordinary.orders[0].videoClaimable, true);
  assert.equal(capped.ordinary.orders[0].status, "video");
});

test("video order actions are capped per round and respect the disable switch", () => {
  const status = summarizeOrderFlowerStatus({
    $usrTot: { data: { bag: {} }, cntMap: { 109: { type: 109, tdyCnt: 3 }, 116: { type: 116, tdyCnt: 3 } } },
    orderFlowerTot: {
      orderFlower: {
        orderMap: {
          601: { isVideo: 1, cdTime: "2026-06-16T01:00:00.000Z", cTime: "2026-06-16T00:30:00.000Z" },
          602: { isVideo: 1, cdTime: "2026-06-16T01:00:00.000Z", cTime: "2026-06-16T00:30:00.000Z" },
          603: { isVideo: 1, cdTime: "2026-06-16T01:00:00.000Z", cTime: "2026-06-16T00:30:00.000Z" },
          604: { isVideo: 1, cdTime: "2026-06-16T01:00:00.000Z", cTime: "2026-06-16T00:30:00.000Z" },
          605: { isVideo: 1, cdTime: "2026-06-16T01:00:00.000Z", cTime: "2026-06-16T00:30:00.000Z" },
        },
      },
    },
  }, { nowMs: NOW });

  // 默认上限是 3：5 张可领视频单本轮恰好只领前 3 张。
  const actions = getAutoSubmitOrderActions(status, { autoSubmitEnabled: true });
  assert.equal(actions.filter((action) => action.isVideoAction).length, 3);
  assert.deepEqual(actions.map((action) => action.boxId), [601, 602, 603]);

  // 显式上限仍然是可配置的。
  const limited = getAutoSubmitOrderActions(status, { autoSubmitEnabled: true, videoMaxCount: 1 });
  assert.equal(limited.filter((action) => action.isVideoAction).length, 1);
  assert.equal(limited[0].boxId, 601);

  assert.deepEqual(
    getAutoSubmitOrderActions(status, { autoSubmitEnabled: true, videoAutoSubmitEnabled: false }),
    [],
  );
});

test("video order actions never cross the 49/99 team-trigger stop in one round", () => {
  const videoOrderMap = {
    601: { isVideo: 1, cdTime: "2026-06-16T01:00:00.000Z", cTime: "2026-06-16T00:30:00.000Z" },
    602: { isVideo: 1, cdTime: "2026-06-16T01:00:00.000Z", cTime: "2026-06-16T00:30:00.000Z" },
    603: { isVideo: 1, cdTime: "2026-06-16T01:00:00.000Z", cTime: "2026-06-16T00:30:00.000Z" },
  };
  const syncAtTotal = (total) => ({
    $usrTot: {
      data: { bag: {} },
      cntMap: {
        105: { type: 105, tdyCnt: total - 7, rTime: "2026-06-16T01:00:00.000Z" },
        109: { type: 109, tdyCnt: 4, rTime: "2026-06-16T01:00:00.000Z" },
        116: { type: 116, tdyCnt: 5, rTime: "2026-06-16T01:00:00.000Z" },
      },
    },
    orderFlowerTot: { orderFlower: { orderMap: videoOrderMap } },
  });

  for (const total of [48, 98]) {
    const status = summarizeOrderFlowerStatus(syncAtTotal(total), { nowMs: NOW });
    assert.equal(status.residentBoard.completedCount, total);
    assert.equal(status.residentBoard.pauseSpecialOrders, false);

    // 3 张可领视频单，距停止点只剩 1 张的余量：本轮只允许产出 1 张。
    const actions = getAutoSubmitOrderActions(status, { autoSubmitEnabled: true });
    assert.equal(actions.length, 1);
    assert.equal(actions[0].isVideoAction, true);
    assert.equal(actions[0].residentBoardTotalBefore, total);
    assert.equal(actions[0].residentBoardTotalAfter, total + 1);

    // 直接调用视频动作生成器也必须遵守同一余量，不能靠外层 cap 兜底。
    assert.deepEqual(
      getAutoSubmitVideoOrderActions(status, { videoMaxCount: 3 }).map((action) => action.boxId),
      [601],
    );
  }

  // 已经停在 49/99（pauseSpecialOrders）时一张视频单也不产出。
  const stopped = summarizeOrderFlowerStatus(syncAtTotal(49), { nowMs: NOW });
  assert.equal(stopped.residentBoard.completedCount, 49);
  assert.equal(stopped.residentBoard.pauseSpecialOrders, true);
  assert.deepEqual(getAutoSubmitVideoOrderActions(stopped, { videoMaxCount: 3 }), []);
  assert.deepEqual(getAutoSubmitOrderActions(stopped, { autoSubmitEnabled: true }), []);

  // 已授权的跨点动作仍然可以由视频单承担：外层 evaluateTrigger 放行时允许 49→50。
  const crossingStatus = {
    ...stopped,
    residentBoard: {
      ...stopped.residentBoard,
      pauseSpecialOrders: false,
      teamOrderTriggerDecisionReady: true,
      teamOrderReady: false,
    },
  };
  assert.deepEqual(
    getAutoSubmitVideoOrderActions(crossingStatus, { videoMaxCount: 3 }).map((action) => action.boxId),
    [601],
  );
  const crossingActions = getAutoSubmitOrderActions(crossingStatus, {
    autoSubmitEnabled: true,
    teamOrderCapability: {
      requiresExperienceTriggerDecision: true,
      evaluateTrigger: () => ({ blocked: false, reason: "cold-start-user-authorized" }),
    },
  });
  assert.equal(crossingActions.length, 1);
  assert.equal(crossingActions[0].isVideoAction, true);
  assert.equal(crossingActions[0].residentBoardTotalBefore, 49);
  assert.equal(crossingActions[0].residentBoardTotalAfter, 50);

  // 视频单不占居民板 200 单日目标额度：198/200 时仍可领 3 张（只受每轮上限约束）。
  const nearDailyTarget = summarizeOrderFlowerStatus(syncAtTotal(198), { nowMs: NOW });
  assert.equal(nearDailyTarget.residentBoard.dailyTarget.remaining, 2);
  assert.equal(nearDailyTarget.residentBoard.dailyTarget.reached, false);
  assert.equal(
    getAutoSubmitVideoOrderActions(nearDailyTarget, { videoMaxCount: 3 }).length,
    3,
  );
});

test("video order actions stay claimable after the resident daily target is reached", () => {
  // 实机证据：居民板 211/200、dailyTarget.remaining=0 时，两单视频单白放着领不了。
  // 用户口径是「可以提交，但所有的奖励都要领完」，视频单不占 200 单额度。
  const sync = {
    $usrTot: {
      data: { bag: {} },
      cntMap: {
        105: { type: 105, tdyCnt: 204, rTime: "2026-06-16T01:00:00.000Z" },
        109: { type: 109, tdyCnt: 4, rTime: "2026-06-16T01:00:00.000Z" },
        116: { type: 116, tdyCnt: 5, rTime: "2026-06-16T01:00:00.000Z" },
      },
    },
    orderFlowerTot: {
      orderFlower: {
        orderMap: {
          601: { isVideo: 1, cdTime: "2026-06-16T01:00:00.000Z", cTime: "2026-06-16T00:30:00.000Z" },
          602: { isVideo: 1, cdTime: "2026-06-16T01:00:00.000Z", cTime: "2026-06-16T00:30:00.000Z" },
          603: { isVideo: 1, cdTime: "2026-06-16T01:00:00.000Z", cTime: "2026-06-16T00:30:00.000Z" },
        },
      },
    },
  };
  const status = summarizeOrderFlowerStatus(sync, { nowMs: NOW });
  assert.equal(status.residentBoard.completedCount, 211);
  assert.equal(status.residentBoard.dailyTarget.reached, true);
  assert.equal(status.residentBoard.dailyTarget.remaining, 0);
  assert.match(status.residentBoard.dailyTarget.reasonText, /视频单奖励仍领取/);

  const actions = getAutoSubmitOrderActions(status, { autoSubmitEnabled: true });
  assert.equal(actions.length, 3);
  assert.equal(actions.every((action) => action.isVideoAction), true);
  assert.deepEqual(actions.map((action) => action.boxId), [601, 602, 603]);

  // 交花单（普通/丝绸/建材）仍然被 200 单封顶挡住。
  assert.equal(actions.some((action) => !action.isVideoAction), false);
});

test("video order actions still respect the 49/99 stop after the daily target is reached", () => {
  // 日目标 45、板数 48：日目标已满，但 49 停止点仍然只允许 1 张视频单。
  const sync = {
    $usrTot: {
      data: { bag: {} },
      cntMap: {
        105: { type: 105, tdyCnt: 41, rTime: "2026-06-16T01:00:00.000Z" },
        109: { type: 109, tdyCnt: 4, rTime: "2026-06-16T01:00:00.000Z" },
        116: { type: 116, tdyCnt: 5, rTime: "2026-06-16T01:00:00.000Z" },
      },
    },
    orderFlowerTot: {
      orderFlower: {
        orderMap: {
          601: { isVideo: 1, cdTime: "2026-06-16T01:00:00.000Z", cTime: "2026-06-16T00:30:00.000Z" },
          602: { isVideo: 1, cdTime: "2026-06-16T01:00:00.000Z", cTime: "2026-06-16T00:30:00.000Z" },
          603: { isVideo: 1, cdTime: "2026-06-16T01:00:00.000Z", cTime: "2026-06-16T00:30:00.000Z" },
        },
      },
    },
  };
  const status = summarizeOrderFlowerStatus(sync, {
    nowMs: NOW,
    residentOrderDailyTarget: 45,
  });
  assert.equal(status.residentBoard.completedCount, 48);
  assert.equal(status.residentBoard.dailyTarget.reached, true);
  assert.equal(status.residentBoard.pauseSpecialOrders, false);

  const actions = getAutoSubmitOrderActions(status, { autoSubmitEnabled: true });
  assert.equal(actions.length, 1);
  assert.equal(actions[0].isVideoAction, true);
  assert.equal(actions[0].residentBoardTotalAfter, 49);
});
