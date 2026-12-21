import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  ORDER_MILESTONE_TEST_CONFIG,
  makeOrderMilestoneSync,
  makeUpgradeLevelConfig,
  makeUpgradeSync,
  raw,
} from "./fixtures/cycle-test-helpers.mjs";

import { createAutomationState } from "./automation-state.mjs";

// P2-②：autoUpgradeFlowers 现在从调用方收 state（读 activeAutomationModuleHealth），不再读模块级 automationState。
// DI-2 起 autoReceiveOrderMilestones 的状态由调用方注入（见 docs/specs/2026-12-09-dryrun-state-di/spec.md）。
// 每个用例各自造一份新状态，保证冷却不跨用例串味；断言一律未改。

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：花朵升级与订单里程碑领取。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("autoUpgradeFlowers requests upgrade for upgradable flowers in level order", async () => {
  const upgradeLog = [];
  const ws = {
    async request(iface, args, token) {
      if (iface === "gs.cultivate.upgrade") {
        upgradeLog.push({ args, token });
        return raw({});
      }
      throw new Error(`unexpected iface ${iface}`);
    },
  };
  const { autoUpgradeFlowers } = await import(
    `./inspect-garden-dryrun.mjs?flower-upgrade-call=${Date.now()}`
  );
  const result = await autoUpgradeFlowers(ws, "test-token", makeUpgradeSync(), {
    cycle: 1,
    flowerLevelConfig: makeUpgradeLevelConfig(),
  }, createAutomationState());
  assert.deepEqual(upgradeLog.map((entry) => entry.args), [
    { flowerId: 23001 },
    { flowerId: 23002 },
  ]);
  assert.equal(upgradeLog.every((entry) => entry.token === "test-token"), true);
  assert.equal(result.upgradedCount, 2);
});

test("autoUpgradeFlowers skips when AUTO_HANDLE_FLOWER_UPGRADE is disabled", async () => {
  const oldEnv = { ...process.env };
  const oldLog = console.log;
  const logs = [];
  console.log = (line = "") => { logs.push(String(line)); };
  process.env.AUTO_HANDLE_FLOWER_UPGRADE = "0";
  try {
    const ws = {
      async request() {
        throw new Error("unexpected request");
      },
    };
    const { autoUpgradeFlowers } = await import(
      `./inspect-garden-dryrun.mjs?flower-upgrade-skip=${Date.now()}`
    );
    const result = await autoUpgradeFlowers(ws, "test-token", makeUpgradeSync(), {
      cycle: 1,
      flowerLevelConfig: makeUpgradeLevelConfig(),
    }, createAutomationState());
    assert.equal(result.upgradedCount, 0);
    const parsedLogs = logs.map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    }).filter(Boolean);
    const skip = parsedLogs.find((entry) => entry.step === "flowerUpgradeSkip");
    assert.equal(skip?.reason, "disabled");
  } finally {
    console.log = oldLog;
    process.env = oldEnv;
  }
});

test("autoUpgradeFlowers logs errMsg and continues with the next candidate", async () => {
  const oldLog = console.log;
  const logs = [];
  console.log = (line = "") => { logs.push(String(line)); };
  const upgradeLog = [];
  const ws = {
    async request(iface, args) {
      if (iface === "gs.cultivate.upgrade") {
        upgradeLog.push(args.flowerId);
        if (args.flowerId === 23001) return { m: "upgrade blocked" };
        return raw({ cultivateTot: { cultivateMap: { 23002: { lvl: 20 } } } });
      }
      throw new Error(`unexpected iface ${iface}`);
    },
  };
  try {
    const { autoUpgradeFlowers } = await import(
      `./inspect-garden-dryrun.mjs?flower-upgrade-errmsg=${Date.now()}`
    );
    const result = await autoUpgradeFlowers(ws, "test-token", makeUpgradeSync(), {
      cycle: 1,
      flowerLevelConfig: makeUpgradeLevelConfig(),
    }, createAutomationState());
    assert.deepEqual(upgradeLog, [23001, 23002]);
    assert.equal(result.upgradedCount, 1);
    const parsedLogs = logs.map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    }).filter(Boolean);
    const errorEntry = parsedLogs.find((entry) => entry.step === "flowerUpgradeError");
    assert.equal(errorEntry?.flowerId, 23001);
    assert.equal(errorEntry?.err, "upgrade blocked");
  } finally {
    console.log = oldLog;
  }
});

test("autoUpgradeFlowers tries the same flower only once per cycle", async () => {
  const syncValue = {
    $usrTot: { data: { gld: 1000, bag: { 22001: 10 } } },
    cultivateTot: { cultivateMap: { 23001: { flowerId: 23001, lvl: 1 } } },
  };
  let upgradeRequests = 0;
  const ws = {
    async request(iface) {
      if (iface === "gs.cultivate.upgrade") {
        upgradeRequests += 1;
        return raw({});
      }
      throw new Error(`unexpected iface ${iface}`);
    },
  };
  const { autoUpgradeFlowers } = await import(
    `./inspect-garden-dryrun.mjs?flower-upgrade-once=${Date.now()}`
  );
  const result = await autoUpgradeFlowers(ws, "test-token", syncValue, {
    cycle: 1,
    flowerLevelConfig: makeUpgradeLevelConfig(),
  }, createAutomationState());
  assert.equal(upgradeRequests, 1);
  assert.equal(result.upgradedCount, 1);
});

test("autoUpgradeFlowers recomputes candidates after a successful upgrade", async () => {
  const upgradeLog = [];
  const ws = {
    async request(iface, args) {
      if (iface === "gs.cultivate.upgrade") {
        upgradeLog.push(args.flowerId);
        if (args.flowerId === 23001) {
          return raw({
            cultivateTot: { cultivateMap: { 23001: { lvl: 20 } } },
            $usrTot: { data: { gld: 900, bag: { 22001: 9 } } },
          });
        }
        return raw({
          cultivateTot: { cultivateMap: { 23002: { lvl: 20 } } },
          $usrTot: { data: { gld: 800, bag: { 22002: 9 } } },
        });
      }
      throw new Error(`unexpected iface ${iface}`);
    },
  };
  const { autoUpgradeFlowers } = await import(
    `./inspect-garden-dryrun.mjs?flower-upgrade-recompute=${Date.now()}`
  );
  const result = await autoUpgradeFlowers(ws, "test-token", makeUpgradeSync(), {
    cycle: 1,
    flowerLevelConfig: makeUpgradeLevelConfig(),
  }, createAutomationState());
  assert.deepEqual(upgradeLog, [23001, 23002]);
  assert.equal(result.upgradedCount, 2);
  assert.equal(result.syncValue.cultivateTot.cultivateMap["23001"].lvl, 20);
  assert.equal(result.syncValue.cultivateTot.cultivateMap["23002"].lvl, 20);
  assert.equal(result.syncValue.$usrTot.data.gld, 800);
});

test("orderMilestone enters the panel and receives each claimable tier once in ascending order", async () => {
  const oldEnv = { ...process.env };
  const oldLog = console.log;
  const logs = [];
  console.log = (line = "") => { logs.push(String(line)); };
  process.env.AUTO_ORDER_MILESTONE = "1";
  // 非数字环境变量曾让 Math.max(1, NaN) 变成 NaN，整段领取循环一次都不跑。
  process.env.ORDER_MILESTONE_MAX_ACTIONS_PER_CYCLE = "not-a-number";
  try {
    const { autoReceiveOrderMilestones } = await import(
      `./inspect-garden-dryrun.mjs?order-milestone-receive=${Date.now()}`
    );
    const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
    // 当日完成数 20+20+10=50：15/30/45 三档可领，60 档未达。
    const sync = makeOrderMilestoneSync([20, 20, 10]);
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.orderFlower.enter") return raw({});
        // 故意不回 recvIds：验证成功档位本地标记后不会再重复请求。
        if (iface === "gs.orderFlower.recvOrderRwd") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await autoReceiveOrderMilestones(ws, "test-token", sync, 1, {
      nowMs,
      orderMilestoneConfig: ORDER_MILESTONE_TEST_CONFIG,
    }, createAutomationState());

    assert.equal(result.entered, true);
    assert.equal(requestLog[0].iface, "gs.orderFlower.enter");
    assert.equal(logs.some((line) => line.includes('"step":"orderMilestoneEnter"')), true);
    assert.deepEqual(
      requestLog
        .filter((entry) => entry.iface === "gs.orderFlower.recvOrderRwd")
        .map((entry) => entry.args),
      [{ target: 1 }, { target: 2 }, { target: 3 }],
    );
    assert.equal(result.receivedCount, 3);
    assert.deepEqual(result.orderMilestoneStatus.recvIds, [1, 2, 3]);
    assert.deepEqual(result.orderMilestoneStatus.claimableTargets, []);
  } finally {
    console.log = oldLog;
    process.env = oldEnv;
  }
});

test("orderMilestone failure is blocked by the ten-minute cooldown on the next round", async () => {
  const oldEnv = { ...process.env };
  const oldLog = console.log;
  console.log = () => {};
  process.env.AUTO_ORDER_MILESTONE = "1";
  process.env.ORDER_MILESTONE_MAX_ACTIONS_PER_CYCLE = "4";
  try {
    const { autoReceiveOrderMilestones } = await import(
      `./inspect-garden-dryrun.mjs?order-milestone-cooldown=${Date.now()}`
    );
    const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
    // 当日完成数 10+5+5=20：只有 15 档可领，失败后下一轮没有其它档位可代替。
    const sync = makeOrderMilestoneSync([10, 5, 5]);
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.orderFlower.enter") return raw({});
        if (iface === "gs.orderFlower.recvOrderRwd") {
          throw new Error("orderFlower.recvOrderRwd failed: 未进入居民订单面板");
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };
    const options = {
      nowMs,
      orderMilestoneConfig: ORDER_MILESTONE_TEST_CONFIG,
    };

    // 同一份 state 贯穿两轮，第二轮才能看到第一轮写入的冷却（原断言要求零重复请求）。
    const milestoneState = createAutomationState();
    const first = await autoReceiveOrderMilestones(ws, "test-token", sync, 1, options, milestoneState);
    assert.equal(first.receivedCount, 0);
    assert.equal(first.failedActions.length, 1);
    assert.equal(first.failedActions[0].target, 1);
    assert.equal(
      requestLog.filter((entry) => entry.iface === "gs.orderFlower.recvOrderRwd").length,
      1,
    );

    const second = await autoReceiveOrderMilestones(ws, "test-token", first.syncValue, 2, options, milestoneState);
    assert.equal(second.entered, true);
    assert.equal(second.receivedCount, 0);
    assert.equal(second.failedActions.length, 0);
    // 冷却期内不再重复请求同一档位。
    assert.equal(
      requestLog.filter((entry) => entry.iface === "gs.orderFlower.recvOrderRwd").length,
      1,
    );

    // 进入面板失败时不尝试领取，避免领取失败再给档位打一次 10 分钟冷却。
    const enterFailedLog = [];
    const enterFailedWs = {
      async request(iface) {
        enterFailedLog.push(iface);
        if (iface === "gs.orderFlower.enter") throw new Error("gs.orderFlower.enter failed: 面板不可用");
        throw new Error(`unexpected iface ${iface}`);
      },
    };
    // 35 单：1/2 两档可领，且 2 档没有失败冷却，可验证"没进入就不领取"。
    const enterFailed = await autoReceiveOrderMilestones(
      enterFailedWs,
      "test-token",
      makeOrderMilestoneSync([20, 10, 5]),
      3,
      options,
      createAutomationState(),
    );
    assert.equal(enterFailed.entered, false);
    assert.equal(enterFailed.receivedCount, 0);
    assert.deepEqual(enterFailedLog, ["gs.orderFlower.enter"]);
  } finally {
    console.log = oldLog;
    process.env = oldEnv;
  }
});

test("orderMilestone reads official cntMap 105/109/116 and claims all four tiers in one cycle", async () => {
  const oldEnv = { ...process.env };
  const oldLog = console.log;
  const logs = [];
  console.log = (line = "") => { logs.push(String(line)); };
  process.env.AUTO_ORDER_MILESTONE = "1";
  process.env.ORDER_MILESTONE_MAX_ACTIONS_PER_CYCLE = "4";
  try {
    const { autoReceiveOrderMilestones } = await import(
      `./inspect-garden-dryrun.mjs?order-milestone-official-count=${Date.now()}`
    );
    const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
    // 2026-12-21 测试号同型数据：204 + max(4-1,0) + max(5-1,0) = 211 单。
    // 客户端 getOrderTdyNum(1/7/8) 实际读 cntMap 105/109/116。
    const sync = {
      $usrTot: {
        data: { lvl: 40, lvlExp: 1000000, nextExp: 10000000, bag: {} },
        cntMap: {
          105: { type: 105, tdyCnt: 204, rTime: "2026-06-16T01:00:00.000Z" },
          109: { type: 109, tdyCnt: 4, rTime: "2026-06-16T01:00:00.000Z" },
          116: { type: 116, tdyCnt: 5, rTime: "2026-06-16T01:00:00.000Z" },
        },
      },
      orderFlowerTot: { orderFlower: { recvIds: [] } },
    };
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.orderFlower.enter") return raw({});
        if (iface === "gs.orderFlower.recvOrderRwd") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await autoReceiveOrderMilestones(ws, "test-token", sync, 1, {
      nowMs,
      orderMilestoneConfig: ORDER_MILESTONE_TEST_CONFIG,
    }, createAutomationState());

    assert.equal(result.orderMilestoneStatus.todayCountKnown, true);
    assert.equal(result.orderMilestoneStatus.todayCount, 211);
    assert.equal(result.orderMilestoneStatus.known, true);
    assert.deepEqual(result.orderMilestoneStatus.missingCountTypes, []);
    // 四档已在本轮全部领完：本地账本标记 recvIds，claimable 归零。
    assert.deepEqual(result.orderMilestoneStatus.recvIds, [1, 2, 3, 4]);
    assert.deepEqual(result.orderMilestoneStatus.claimableTargets, []);
    assert.deepEqual(
      result.orderMilestoneStatus.tiers.map((tier) => [tier.target, tier.claimed, tier.claimable]),
      [[1, true, false], [2, true, false], [3, true, false], [4, true, false]],
    );
    assert.equal(result.receivedCount, 4);
    assert.equal(result.failedActions.length, 0);
    assert.deepEqual(requestLog.map((entry) => entry.iface), [
      "gs.orderFlower.enter",
      "gs.orderFlower.recvOrderRwd",
      "gs.orderFlower.recvOrderRwd",
      "gs.orderFlower.recvOrderRwd",
      "gs.orderFlower.recvOrderRwd",
    ]);
    assert.deepEqual(
      requestLog
        .filter((entry) => entry.iface === "gs.orderFlower.recvOrderRwd")
        .map((entry) => entry.args),
      [{ target: 1 }, { target: 2 }, { target: 3 }, { target: 4 }],
    );
    assert.equal(
      logs.some((line) => line.includes('"step":"orderMilestoneReceived"')),
      true,
    );
  } finally {
    console.log = oldLog;
    process.env = oldEnv;
  }
});

test("orderMilestone fails closed when cntMap is unsynced or count record is malformed", async () => {
  const oldEnv = { ...process.env };
  const oldLog = console.log;
  const logs = [];
  console.log = (line = "") => { logs.push(String(line)); };
  process.env.AUTO_ORDER_MILESTONE = "1";
  try {
    const { autoReceiveOrderMilestones } = await import(
      `./inspect-garden-dryrun.mjs?order-milestone-count-unknown=${Date.now()}`
    );
    const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.orderFlower.enter") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };
    // cntMap 未同步（空对象）：不能当成"今天 0 单"，也不发领取请求。
    const unsynced = await autoReceiveOrderMilestones(ws, "test-token", {
      $usrTot: { data: { lvl: 40, lvlExp: 1000000, nextExp: 10000000, bag: {} }, cntMap: {} },
      orderFlowerTot: { orderFlower: { recvIds: [] } },
    }, 1, { nowMs, orderMilestoneConfig: ORDER_MILESTONE_TEST_CONFIG }, createAutomationState());
    assert.equal(unsynced.orderMilestoneStatus.todayCountKnown, false);
    assert.equal(unsynced.orderMilestoneStatus.todayCount, null);
    assert.equal(unsynced.orderMilestoneStatus.known, false);
    assert.equal(unsynced.receivedCount, 0);
    assert.deepEqual(requestLog.map((entry) => entry.iface), ["gs.orderFlower.enter"]);
    assert.equal(logs.some((line) => line.includes('"reason":"milestone-count-missing"')), true);

    // 109 记录 rTime 不可解析：无法判断是否当日，判未知并停手。
    requestLog.length = 0;
    const malformed = await autoReceiveOrderMilestones(ws, "test-token", {
      $usrTot: {
        data: { lvl: 40, lvlExp: 1000000, nextExp: 10000000, bag: {} },
        cntMap: {
          105: { type: 105, tdyCnt: 204, rTime: "2026-06-16T01:00:00.000Z" },
          109: { type: 109, tdyCnt: 4, rTime: "not-a-date" },
        },
      },
      orderFlowerTot: { orderFlower: { recvIds: [] } },
    }, 2, { nowMs, orderMilestoneConfig: ORDER_MILESTONE_TEST_CONFIG }, createAutomationState());
    assert.equal(malformed.orderMilestoneStatus.todayCountKnown, false);
    assert.equal(malformed.orderMilestoneStatus.todayCount, null);
    assert.equal(malformed.receivedCount, 0);
    assert.deepEqual(requestLog.map((entry) => entry.iface), ["gs.orderFlower.enter"]);
  } finally {
    console.log = oldLog;
    process.env = oldEnv;
  }
});
