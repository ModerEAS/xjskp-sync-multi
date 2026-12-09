// work/order-milestone.test.mjs — order-state 测试拆分：order-milestone 场景
// 每条测试原样搬自 work/order-state.test.mjs（断言未改）。

import test from "node:test";
import assert from "node:assert/strict";
import {
  ORDER_FLOWER_IFACES,
  getAutoReceiveOrderMilestoneActions,
  summarizeOrderMilestoneStatus,
} from "./order-state.mjs";
import { NOW } from "./order-state-test-helpers.mjs";

test("order milestones sum cntMap 1/7/8 and claim ascending targets", () => {
  const sync = {
    $usrTot: {
      cntMap: {
        1: { type: 1, tdyCnt: 12, rTime: "2026-06-16T01:00:00.000Z" },
        7: { type: 7, tdyCnt: 5, rTime: "2026-06-16T01:00:00.000Z" },
        8: { type: 8, tdyCnt: 4, rTime: "2026-06-16T01:00:00.000Z" },
        // 105/109/116 是居民订单板口径，不参与里程碑计算。
        105: { type: 105, tdyCnt: 300, rTime: "2026-06-16T01:00:00.000Z" },
      },
    },
    orderFlowerTot: { orderFlower: { recvIds: [1] } },
  };
  const status = summarizeOrderMilestoneStatus(sync, {
    nowMs: NOW,
    orderMilestoneConfig: { targets: [15, 30, 45, 60], known: true, sourcePath: "fixture" },
  });
  assert.equal(status.known, true);
  assert.equal(status.todayCount, 21);
  assert.deepEqual(status.recvIds, [1]);
  assert.deepEqual(status.tiers.map((tier) => [tier.target, tier.need, tier.claimed, tier.claimable]), [
    [1, 15, true, false],
    [2, 30, false, false],
    [3, 45, false, false],
    [4, 60, false, false],
  ]);
  assert.deepEqual(status.claimableTargets, []);

  const reachable = summarizeOrderMilestoneStatus({
    ...sync,
    orderFlowerTot: { orderFlower: { recvIds: [1, 3] } },
    $usrTot: {
      cntMap: {
        1: { type: 1, tdyCnt: 30, rTime: "2026-06-16T01:00:00.000Z" },
        7: { type: 7, tdyCnt: 20, rTime: "2026-06-16T01:00:00.000Z" },
        8: { type: 8, tdyCnt: 15, rTime: "2026-06-16T01:00:00.000Z" },
      },
    },
  }, {
    nowMs: NOW,
    orderMilestoneConfig: { targets: [15, 30, 45, 60], known: true, sourcePath: "fixture" },
  });
  assert.equal(reachable.todayCount, 65);
  assert.deepEqual(reachable.claimableTargets, [2, 4]);
  assert.deepEqual(getAutoReceiveOrderMilestoneActions(reachable).map((action) => ({
    iface: action.iface,
    args: action.args,
    reason: action.reason,
  })), [{
    iface: ORDER_FLOWER_IFACES.recvOrderRwd,
    args: { target: 2 },
    reason: "milestone-claimable",
  }, {
    iface: ORDER_FLOWER_IFACES.recvOrderRwd,
    args: { target: 4 },
    reason: "milestone-claimable",
  }]);
});

test("order milestones fail closed when counts or order data are unknown", () => {
  const missingCounts = summarizeOrderMilestoneStatus({
    $usrTot: { cntMap: {} },
    orderFlowerTot: { orderFlower: { recvIds: [] } },
  }, {
    nowMs: NOW,
    orderMilestoneConfig: { targets: [15, 30, 45, 60], known: true, sourcePath: "fixture" },
  });
  assert.equal(missingCounts.todayCountKnown, false);
  assert.equal(missingCounts.todayCount, null);
  assert.equal(missingCounts.known, false);
  assert.deepEqual(getAutoReceiveOrderMilestoneActions(missingCounts), []);

  const missingNode = summarizeOrderMilestoneStatus({ $usrTot: { cntMap: {} } }, {
    nowMs: NOW,
    orderMilestoneConfig: { targets: [15, 30, 45, 60], known: true, sourcePath: "fixture" },
  });
  assert.equal(missingNode.recvIdsKnown, false);
  assert.equal(missingNode.known, false);

  // 服务端省略空 recvIds 时按客户端 (recvIds||[]) 处理。
  const omittedRecvIds = summarizeOrderMilestoneStatus({
    $usrTot: {
      cntMap: {
        1: { type: 1, tdyCnt: 16, rTime: "2026-06-16T01:00:00.000Z" },
        7: { type: 7, tdyCnt: 0, rTime: "2026-06-16T01:00:00.000Z" },
        8: { type: 8, tdyCnt: 0, rTime: "2026-06-16T01:00:00.000Z" },
      },
    },
    orderFlowerTot: { orderFlower: {} },
  }, {
    nowMs: NOW,
    orderMilestoneConfig: { targets: [15, 30, 45, 60], known: true, sourcePath: "fixture" },
  });
  assert.equal(omittedRecvIds.known, true);
  assert.deepEqual(omittedRecvIds.recvIds, []);
  assert.deepEqual(omittedRecvIds.claimableTargets, [1]);
});

test("order milestones treat missing cntMap 1/7/8 records as unknown instead of zero", () => {
  // 实机证据：居民板已完成 211 单，但服务端今天不下发 cntMap[1]/[7]/[8]
  //（countSource=official-missing-record、tdyCnt=0），不能伪造成"今日 0 单"。
  const status = summarizeOrderMilestoneStatus({
    $usrTot: {
      cntMap: {
        105: { type: 105, tdyCnt: 204, rTime: "2026-06-16T01:00:00.000Z" },
        109: { type: 109, tdyCnt: 4, rTime: "2026-06-16T01:00:00.000Z" },
        116: { type: 116, tdyCnt: 5, rTime: "2026-06-16T01:00:00.000Z" },
      },
    },
    orderFlowerTot: { orderFlower: { recvIds: [] } },
  }, {
    nowMs: NOW,
    orderMilestoneConfig: { targets: [15, 30, 45, 60], known: true, sourcePath: "fixture" },
  });
  assert.equal(status.todayCountKnown, false);
  assert.equal(status.todayCount, null);
  assert.equal(status.known, false);
  assert.deepEqual(status.missingCountTypes, [1, 7, 8]);
  assert.match(status.reasonText, /计数缺失/);
  assert.deepEqual(status.tiers.map((tier) => tier.claimable), [false, false, false, false]);
  assert.deepEqual(getAutoReceiveOrderMilestoneActions(status), []);

  // 真实下发且当日为 0 的记录仍然是"已知 0 单"，不能一起判成缺失。
  const realZero = summarizeOrderMilestoneStatus({
    $usrTot: {
      cntMap: {
        1: { type: 1, tdyCnt: 0, rTime: "2026-06-16T01:00:00.000Z" },
        7: { type: 7, tdyCnt: 0, rTime: "2026-06-16T01:00:00.000Z" },
        8: { type: 8, tdyCnt: 0, rTime: "2026-06-16T01:00:00.000Z" },
      },
    },
    orderFlowerTot: { orderFlower: { recvIds: [] } },
  }, {
    nowMs: NOW,
    orderMilestoneConfig: { targets: [15, 30, 45, 60], known: true, sourcePath: "fixture" },
  });
  assert.equal(realZero.todayCountKnown, true);
  assert.equal(realZero.todayCount, 0);
  assert.equal(realZero.known, true);
  assert.deepEqual(realZero.missingCountTypes, []);
  assert.match(realZero.reasonText, /暂无可领取档位/);
});
