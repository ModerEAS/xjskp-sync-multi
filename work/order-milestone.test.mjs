// work/order-milestone.test.mjs — order-state 测试拆分：order-milestone 场景
// 2026-12-21 修正：客户端 getOrderTdyNum(1/7/8) 实际读 cntMap 105/109/116，
// 其中 109/116 按 max(tdyCnt-1, 0) 计入；原「读 cntMap[1/7/8]」的断言是误读。

import test from "node:test";
import assert from "node:assert/strict";
import {
  ORDER_FLOWER_IFACES,
  ORDER_MILESTONE_COUNT_TYPES,
  getAutoReceiveOrderMilestoneActions,
  summarizeOrderMilestoneStatus,
} from "./order-state.mjs";
import { NOW } from "./order-state-test-helpers.mjs";

const CONFIG = { targets: [15, 30, 45, 60], known: true, sourcePath: "fixture" };
const R_TIME = "2026-06-16T01:00:00.000Z";
const OPTIONS = { nowMs: NOW, orderMilestoneConfig: CONFIG };

test("order milestones use official cntMap 105/109/116 mapping and claim ascending targets", () => {
  assert.deepEqual(ORDER_MILESTONE_COUNT_TYPES, [105, 109, 116]);
  const sync = {
    $usrTot: {
      cntMap: {
        105: { type: 105, tdyCnt: 12, rTime: R_TIME },
        // 109/116 是原始计数，客户端公式先减 1 再下限 0：6→5、5→4。
        109: { type: 109, tdyCnt: 6, rTime: R_TIME },
        116: { type: 116, tdyCnt: 5, rTime: R_TIME },
        // 旧误读的 key 1/7/8：即使服务端恰好也下发，也不能参与里程碑计算。
        1: { type: 1, tdyCnt: 999, rTime: R_TIME },
        7: { type: 7, tdyCnt: 999, rTime: R_TIME },
        8: { type: 8, tdyCnt: 999, rTime: R_TIME },
      },
    },
    orderFlowerTot: { orderFlower: { recvIds: [1] } },
  };
  const status = summarizeOrderMilestoneStatus(sync, OPTIONS);
  assert.equal(status.known, true);
  assert.equal(status.todayCount, 21);
  assert.equal(status.boardCountForDiagnostics, 21);
  assert.deepEqual(status.missingCountTypes, []);
  assert.deepEqual(status.unknownCountTypes, []);
  assert.deepEqual(status.recvIds, [1]);
  assert.deepEqual(status.countsByType.map((info) => [info.type, info.rawTdyCnt, info.tdyCnt, info.countSource]), [
    [105, 12, 12, "official-today-count"],
    [109, 6, 5, "official-today-count"],
    [116, 5, 4, "official-today-count"],
  ]);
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
        105: { type: 105, tdyCnt: 50, rTime: R_TIME },
        109: { type: 109, tdyCnt: 11, rTime: R_TIME },
        116: { type: 116, tdyCnt: 6, rTime: R_TIME },
      },
    },
  }, OPTIONS);
  assert.equal(reachable.todayCount, 65);
  assert.equal(reachable.boardCountForDiagnostics, 65);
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

test("order milestones fail closed when counts are unsynced, stale or malformed", () => {
  const emptyCounts = summarizeOrderMilestoneStatus({
    $usrTot: { cntMap: {} },
    orderFlowerTot: { orderFlower: { recvIds: [] } },
  }, OPTIONS);
  assert.equal(emptyCounts.todayCountKnown, false);
  assert.equal(emptyCounts.todayCount, null);
  assert.equal(emptyCounts.known, false);
  assert.deepEqual(emptyCounts.missingCountTypes, [105, 109, 116]);
  assert.deepEqual(emptyCounts.unknownCountTypes, [105, 109, 116]);
  assert.deepEqual(getAutoReceiveOrderMilestoneActions(emptyCounts), []);

  const missingNode = summarizeOrderMilestoneStatus({ $usrTot: { cntMap: {} } }, OPTIONS);
  assert.equal(missingNode.recvIdsKnown, false);
  assert.equal(missingNode.known, false);

  // 当日过期的计数：客户端 getTdyCount 视为 0，是"已知 0"而不是未知。
  const stale = summarizeOrderMilestoneStatus({
    $usrTot: {
      cntMap: {
        105: { type: 105, tdyCnt: 30, rTime: "2026-06-15T01:00:00.000Z" },
      },
    },
    orderFlowerTot: { orderFlower: { recvIds: [] } },
  }, OPTIONS);
  assert.equal(stale.todayCountKnown, true);
  assert.equal(stale.todayCount, 0);
  assert.equal(stale.known, true);
  assert.deepEqual(stale.claimableTargets, []);

  // 记录格式无效（rTime 不可解析）：无法确认是否为当日，必须判未知并停手。
  const malformed = summarizeOrderMilestoneStatus({
    $usrTot: {
      cntMap: {
        105: { type: 105, tdyCnt: 30, rTime: R_TIME },
        109: { type: 109, tdyCnt: 5, rTime: "not-a-date" },
      },
    },
    orderFlowerTot: { orderFlower: { recvIds: [] } },
  }, OPTIONS);
  assert.equal(malformed.todayCountKnown, false);
  assert.equal(malformed.todayCount, null);
  assert.equal(malformed.known, false);
  assert.deepEqual(malformed.unknownCountTypes, [109]);
  assert.deepEqual(getAutoReceiveOrderMilestoneActions(malformed), []);
});

test("order milestones treat absent 109/116 records as zero but never read legacy 1/7/8 keys", () => {
  // 2026-12-21 测试号实况：cntMap[105].tdyCnt 持续增长，109/116 因当天没做丝绸/建材单而缺失；
  // 客户端 getTdyCount 缺失返回 0，公式 max(0-1,0)=0。此时必须可领，不能判未知。
  const onlyOrdinary = summarizeOrderMilestoneStatus({
    $usrTot: {
      cntMap: {
        105: { type: 105, tdyCnt: 135, rTime: R_TIME },
      },
    },
    orderFlowerTot: { orderFlower: { recvIds: [] } },
  }, OPTIONS);
  assert.equal(onlyOrdinary.todayCountKnown, true);
  assert.equal(onlyOrdinary.todayCount, 135);
  assert.equal(onlyOrdinary.boardCountForDiagnostics, 135);
  assert.equal(onlyOrdinary.known, true);
  assert.deepEqual(onlyOrdinary.missingCountTypes, [109, 116]);
  assert.deepEqual(onlyOrdinary.unknownCountTypes, []);
  assert.deepEqual(onlyOrdinary.claimableTargets, [1, 2, 3, 4]);
  assert.deepEqual(getAutoReceiveOrderMilestoneActions(onlyOrdinary).map((action) => action.args), [
    { target: 1 }, { target: 2 }, { target: 3 }, { target: 4 },
  ]);
  assert.match(onlyOrdinary.reasonText, /可领取 4 档里程碑（今日完成 135）/);
  assert.deepEqual(onlyOrdinary.countsByType.map((info) => [info.type, info.tdyCnt, info.countSource]), [
    [105, 135, "official-today-count"],
    [109, 0, "official-missing-record"],
    [116, 0, "official-missing-record"],
  ]);

  // 原测试固化的"211 单"场景：204 + max(4-1,0) + max(5-1,0) = 211，四档全可领。
  const full = summarizeOrderMilestoneStatus({
    $usrTot: {
      cntMap: {
        105: { type: 105, tdyCnt: 204, rTime: R_TIME },
        109: { type: 109, tdyCnt: 4, rTime: R_TIME },
        116: { type: 116, tdyCnt: 5, rTime: R_TIME },
      },
    },
    orderFlowerTot: { orderFlower: { recvIds: [] } },
  }, OPTIONS);
  assert.equal(full.todayCount, 211);
  assert.equal(full.boardCountForDiagnostics, 211);
  assert.deepEqual(full.claimableTargets, [1, 2, 3, 4]);

  // 只有旧 key 1/7/8 时，客户端 105/109/116 全为 0：不能把 1/7/8 当成完成数，也不可领取。
  const legacyKeysOnly = summarizeOrderMilestoneStatus({
    $usrTot: {
      cntMap: {
        1: { type: 1, tdyCnt: 30, rTime: R_TIME },
        7: { type: 7, tdyCnt: 20, rTime: R_TIME },
        8: { type: 8, tdyCnt: 15, rTime: R_TIME },
      },
    },
    orderFlowerTot: { orderFlower: { recvIds: [] } },
  }, OPTIONS);
  assert.equal(legacyKeysOnly.todayCountKnown, true);
  assert.equal(legacyKeysOnly.todayCount, 0);
  assert.equal(legacyKeysOnly.known, true);
  assert.deepEqual(legacyKeysOnly.claimableTargets, []);
  assert.deepEqual(getAutoReceiveOrderMilestoneActions(legacyKeysOnly), []);
});
