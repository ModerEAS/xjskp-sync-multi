// work/customer-order-reject-cooldown.test.mjs — 自动拒绝失败后的跨轮冷却回归测试。
// 覆盖：首轮拒绝失败→同轮不重试→冷却内下一轮零请求→冷却到期后可重试；成功拒绝不变；
// 不同 NPC/账号互不影响；账本重载（模拟进程重启）后冷却仍生效；失败原因/时间/下次重试可观测。

import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  getAccountCustomerOrderFlowerCurrencyHistory,
  loadCustomerOrderFlowerCurrencyHistory,
  loadCustomerOrderRejectFailureCooldowns,
  recordCustomerOrderRejectFailure,
  updateCustomerOrderFlowerCurrencyHistory,
} from "./customer-order-flower-currency-history.mjs";
import {
  CUSTOMER_ORDER_REJECT_FAILURE_COOLDOWN_MS,
  filterCustomerOrderRejectCooldownActions,
  getActiveCustomerOrderRejectFailureCooldown,
  isCustomerOrderRejectCooldownActive,
} from "./customer-order-reject-cooldown.mjs";

const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?customer-order-reject-cooldown=${Date.now()}`);

const DISABLED_AUTOMATION_ENV = {
  AUTO_SUBMIT_SPECIAL_ORDERS: "0",
  AUTO_SUBMIT_ORDINARY_RESIDENT_ORDERS: "0",
  AUTO_SUBMIT_PALACE_ORDERS: "0",
  AUTO_SUBMIT_MAIN_TASKS: "0",
  AUTO_SUBMIT_CUSTOMER_ORDERS: "1",
  CUSTOMER_ORDER_GEN_BEFORE_ACTION: "0",
  CUSTOMER_ORDER_MAX_STEPS_PER_CYCLE: "5",
  AUTO_HANDLE_TEAM_ORDERS: "0",
  AUTO_HANDLE_GARDEN_LAND: "0",
  AUTO_HANDLE_FLOWER_RACK: "0",
  AUTO_HANDLE_FLOWER_UPGRADE: "0",
  AUTO_HANDLE_PEARL: "0",
  AUTO_HANDLE_FML_LAND: "0",
  AUTO_HANDLE_FREE_WATER: "0",
  AUTO_HANDLE_WATERWHEEL: "0",
  AUTO_HANDLE_MATERIAL_SHOP: "0",
  AUTO_WATER: "0",
  AUTO_SPEEDUP_FREE: "0",
  AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
  AUTO_HANDLE_CYCLIC_NOTE: "0",
};

let runtimeCycleQueue = Promise.resolve();

function makeSync({
  accountId = "runtime-account",
  level = 40,
  currentExp = 1_000_000,
  nextExp = 10_000_000,
  num = 2,
  artCount = 0,
  flowerCount = 0,
  bagOverrides = {},
  orderMap = null,
} = {}) {
  return {
    $usrTot: {
      data: {
        id: accountId,
        lvl: level,
        lvlExp: currentExp,
        nextExp,
        bag: {
          7: 99,
          3001: num,
          300101: artCount,
          23001: flowerCount,
          23002: flowerCount,
          23003: flowerCount,
          ...bagOverrides,
        },
      },
    },
    videoDouble: { eTime: "2099-01-01T00:00:00.000Z" },
    orderCustomerTot: {
      orderCustomer: {
        orderMap: orderMap || {
          8: { artId: 300101, num, cTime: "2026-08-23T00:00:00.000Z" },
        },
      },
    },
    usrLandTot: { usrLand: { landMap: {} } },
    cultivateTot: { cultivateMap: {} },
    rchgTot: { cardMap: {} },
  };
}

function makeRejectDataError(responseAtMs = Date.now()) {
  const error = new Error("gs.orderCustomer.rejectOrder failed: data error");
  error.errMsg = { code: "$dataErr", msg: "数据有误" };
  error.responseAtMs = responseAtMs;
  return error;
}

function makeFakeWs({ rejectError = null, rejectNpcIds = null } = {}) {
  const requestLog = [];
  return {
    requestLog,
    observeSync() {},
    async request(iface, args) {
      requestLog.push({ iface, args });
      if (iface === "gs.orderCustomer.rejectOrder") {
        const target = rejectNpcIds == null || rejectNpcIds.includes(Number(args?.npcId));
        if (target && rejectError) throw rejectError;
      }
      if (
        iface === "gs.usrLand.refresh"
        || iface === "gs.usr.heartTick"
        || iface === "gs.usr.lazySync"
        || iface === "gs.orderCustomer.refreshOrder"
        || iface === "gs.orderCustomer.rejectOrder"
        || iface === "gs.orderCustomer.finishOrder"
        || iface === "gs.flowerArt.makeFlowerArt"
      ) return { v: {} };
      throw new Error(`unexpected fake iface ${iface}`);
    },
  };
}

async function runCustomerCycle(t, {
  sync,
  historyPath,
  ws,
  accountId = "runtime-account",
  runOptions = {},
} = {}) {
  const waitForPrevious = runtimeCycleQueue;
  let release;
  runtimeCycleQueue = new Promise((resolve) => {
    release = resolve;
  });
  await waitForPrevious;
  const outDir = path.dirname(historyPath);
  const oldEnv = { ...process.env };
  const originalLog = console.log;
  Object.assign(process.env, {
    ...DISABLED_AUTOMATION_ENV,
    PROFILE_ID: accountId,
    STATUS_DOC_DIR: outDir,
    CUSTOMER_ORDER_FLOWER_CURRENCY_HISTORY_PATH: historyPath,
  });
  console.log = () => {};
  try {
    return await runGardenCycle(ws, "test-token", sync, 1, {
      profileId: accountId,
      ...runOptions,
    });
  } finally {
    console.log = originalLog;
    process.env = oldEnv;
    release();
  }
}

function countRejectCalls(ws) {
  return ws.requestLog.filter((item) => item.iface === "gs.orderCustomer.rejectOrder").length;
}

test("failed official reject enters cross-round cooldown, stops next-round retry, and resumes after expiry", async (t) => {
  const outDir = await fsp.mkdtemp(path.join(os.tmpdir(), "xjskp-customer-reject-cooldown-"));
  t.after(() => fsp.rm(outDir, { recursive: true, force: true }));
  const historyPath = path.join(outDir, "customer-order-flower-currency-history.json");
  const mask = 4;
  const t0 = Date.now();

  // 第一轮：对 npcId 8 拒绝返回 $dataErr/数据有误，本轮最多 5 步也不得重复发同 NPC 请求。
  const firstWs = makeFakeWs({ rejectError: makeRejectDataError(t0) });
  const first = await runCustomerCycle(t, {
    sync: makeSync({ num: 2 }),
    historyPath,
    ws: firstWs,
    runOptions: { customerOrderFlowerCurrencyRewardReleaseMask: mask, nowMs: t0 },
  });
  assert.equal(countRejectCalls(firstWs), 1);
  assert.equal(first.orderCustomerTot.orderCustomer.orderMap[8].num, 2, "失败后订单保留");

  // 冷却记录持久化到现有账本：原因/失败时间/下次可重试均可观测，且不写历史奖励。
  const loaded = loadCustomerOrderFlowerCurrencyHistory(historyPath);
  const cooldown = loaded.accounts?.["runtime-account"]?.rejectFailureCooldowns?.["8"];
  assert.ok(cooldown, "失败后应写入拒绝失败冷却记录");
  assert.equal(cooldown.npcId, 8);
  assert.equal(cooldown.failureReason, "$dataErr");
  assert.equal(cooldown.failureMessage, "数据有误");
  assert.equal(cooldown.cooldownMs, CUSTOMER_ORDER_REJECT_FAILURE_COOLDOWN_MS);
  assert.equal(cooldown.retryAfterMs, cooldown.failedAtMs + CUSTOMER_ORDER_REJECT_FAILURE_COOLDOWN_MS);
  assert.ok(Number.isFinite(cooldown.failedAtMs) && cooldown.failedAtMs > 0);
  const projection = getAccountCustomerOrderFlowerCurrencyHistory(loaded, "runtime-account");
  assert.equal(projection.historicalMaxReward, null);
  assert.equal(projection.recordStatus, "missing-account");

  // 第二轮（新进程视角：只靠账本文件，无任何内存共享）：冷却内不得再发拒绝请求。
  const secondWs = makeFakeWs();
  const second = await runCustomerCycle(t, {
    sync: makeSync({ num: 2 }),
    historyPath,
    ws: secondWs,
    runOptions: {
      customerOrderFlowerCurrencyRewardReleaseMask: mask,
      nowMs: cooldown.failedAtMs + 60_000,
    },
  });
  assert.equal(countRejectCalls(secondWs), 0, "冷却期内下一轮不得重试拒绝");
  assert.equal(second.orderCustomerTot.orderCustomer.orderMap[8].num, 2, "冷却期内订单保留");

  // 第三轮：到期后恢复尝试并成功拒绝，订单移除。
  const thirdWs = makeFakeWs();
  const third = await runCustomerCycle(t, {
    sync: makeSync({ num: 2 }),
    historyPath,
    ws: thirdWs,
    runOptions: {
      customerOrderFlowerCurrencyRewardReleaseMask: mask,
      nowMs: cooldown.retryAfterMs,
    },
  });
  assert.equal(countRejectCalls(thirdWs), 1, "冷却到期后可重新尝试");
  assert.equal(third.orderCustomerTot.orderCustomer.orderMap[8], undefined, "成功后订单移除");

  // 结束前确认账本文件存在（历史最高奖励仍未写入）。
  assert.equal(fs.existsSync(historyPath), true);
  assert.equal(
    getAccountCustomerOrderFlowerCurrencyHistory(loadCustomerOrderFlowerCurrencyHistory(historyPath), "runtime-account")
      .historicalMaxReward,
    null,
  );
});

test("reject cooldown is isolated per NPC and per account", async (t) => {
  const outDir = await fsp.mkdtemp(path.join(os.tmpdir(), "xjskp-customer-reject-cooldown-isolation-"));
  t.after(() => fsp.rm(outDir, { recursive: true, force: true }));
  const historyPath = path.join(outDir, "customer-order-flower-currency-history.json");
  const mask = 4;
  const t0 = Date.now();
  const orderMap = {
    8: { artId: 300101, num: 2, cTime: "2026-08-23T00:00:00.000Z" },
    9: { artId: 300101, num: 2, cTime: "2026-08-23T00:01:00.000Z" },
  };

  // 账号 A：NPC 8 失败进入冷却；同轮 NPC 9 不失败且正常拒绝成功。
  const firstWs = makeFakeWs({ rejectError: makeRejectDataError(t0), rejectNpcIds: [8] });
  const first = await runCustomerCycle(t, {
    sync: makeSync({ num: 2, orderMap }),
    historyPath,
    ws: firstWs,
    runOptions: { customerOrderFlowerCurrencyRewardReleaseMask: mask, nowMs: t0 },
  });
  assert.equal(countRejectCalls(firstWs), 2, "同轮 NPC 8 一次失败 + NPC 9 一次成功");
  assert.equal(first.orderCustomerTot.orderCustomer.orderMap[8].num, 2, "NPC 8 失败后保留");
  assert.equal(first.orderCustomerTot.orderCustomer.orderMap[9], undefined, "NPC 9 成功拒绝不受影响");

  // 下一轮账号 A 只剩 NPC 8 在冷却：零请求。
  const nextWs = makeFakeWs();
  await runCustomerCycle(t, {
    sync: makeSync({ num: 2, orderMap: { 8: orderMap[8] } }),
    historyPath,
    ws: nextWs,
    runOptions: {
      customerOrderFlowerCurrencyRewardReleaseMask: mask,
      nowMs: t0 + 30_000,
    },
  });
  assert.equal(countRejectCalls(nextWs), 0);

  // 不同账号 B：同一 NPC 8 不在冷却，正常发拒绝并成功。
  const otherWs = makeFakeWs();
  const other = await runCustomerCycle(t, {
    sync: makeSync({ accountId: "other-account", num: 2 }),
    historyPath,
    ws: otherWs,
    accountId: "other-account",
    runOptions: { customerOrderFlowerCurrencyRewardReleaseMask: mask, nowMs: t0 + 30_000 },
  });
  assert.equal(countRejectCalls(otherWs), 1, "不同账号同 NPC 互不影响");
  assert.equal(other.orderCustomerTot.orderCustomer.orderMap[8], undefined);
  const cooldownsA = loadCustomerOrderRejectFailureCooldowns({ historyPath, accountId: "runtime-account" });
  const cooldownsB = loadCustomerOrderRejectFailureCooldowns({ historyPath, accountId: "other-account" });
  assert.ok(cooldownsA["8"]);
  assert.equal(cooldownsB["8"] ?? null, null);
});

test("reject cooldown persistence, reload, expiry boundary and action filtering", async (t) => {
  const outDir = await fsp.mkdtemp(path.join(os.tmpdir(), "xjskp-customer-reject-cooldown-ledger-"));
  t.after(() => fsp.rm(outDir, { recursive: true, force: true }));
  const historyPath = path.join(outDir, "customer-order-flower-currency-history.json");
  const failedAtMs = 1_800_000_000_000;

  const recorded = await recordCustomerOrderRejectFailure({
    historyPath,
    accountId: "acct-a",
    npcId: 8,
    failedAtMs,
    cooldownMs: CUSTOMER_ORDER_REJECT_FAILURE_COOLDOWN_MS,
    failureReason: "$dataErr",
    failureMessage: "数据有误",
  });
  assert.equal(recorded.updated, true);
  assert.equal(recorded.cooldown.retryAfterMs, failedAtMs + CUSTOMER_ORDER_REJECT_FAILURE_COOLDOWN_MS);

  // 重新从文件加载 = 进程重启后的状态恢复。
  const reloaded = loadCustomerOrderFlowerCurrencyHistory(historyPath);
  assert.equal(reloaded.damaged, false);
  const cooldowns = loadCustomerOrderRejectFailureCooldowns({ historyPath, accountId: "acct-a" });
  assert.deepEqual(cooldowns["8"], {
    npcId: 8,
    failureReason: "$dataErr",
    failureMessage: "数据有误",
    failedAtMs,
    retryAfterMs: failedAtMs + CUSTOMER_ORDER_REJECT_FAILURE_COOLDOWN_MS,
    cooldownMs: CUSTOMER_ORDER_REJECT_FAILURE_COOLDOWN_MS,
  });
  assert.deepEqual(loadCustomerOrderRejectFailureCooldowns({ historyPath, accountId: "acct-b" }), {});
  assert.equal(isCustomerOrderRejectCooldownActive(cooldowns, 8, failedAtMs + 1), true);
  assert.equal(isCustomerOrderRejectCooldownActive(cooldowns, 8, failedAtMs + CUSTOMER_ORDER_REJECT_FAILURE_COOLDOWN_MS), false);
  assert.equal(isCustomerOrderRejectCooldownActive(cooldowns, 9, failedAtMs + 1), false);
  assert.equal(getActiveCustomerOrderRejectFailureCooldown(cooldowns, 8, failedAtMs + 60_000)?.failureReason, "$dataErr");
  assert.equal(getActiveCustomerOrderRejectFailureCooldown(cooldowns, 8, failedAtMs + CUSTOMER_ORDER_REJECT_FAILURE_COOLDOWN_MS), null);

  // 动作过滤只去掉冷却中的自动拒绝，保留其它 NPC 的拒绝和非拒绝动作，且不改原数组。
  const actions = [
    { kind: "customer", npcId: 8, steps: [{ type: "rejectCustomerOrder" }] },
    { kind: "customer", npcId: 9, steps: [{ type: "rejectCustomerOrder" }] },
    { kind: "customer", npcId: 8, steps: [{ type: "finishCustomerOrder" }] },
  ];
  const filtered = filterCustomerOrderRejectCooldownActions(actions, cooldowns, failedAtMs + 60_000);
  assert.deepEqual(filtered.actions.map((action) => [action.npcId, action.steps[0].type]), [
    [9, "rejectCustomerOrder"],
    [8, "finishCustomerOrder"],
  ]);
  assert.deepEqual(filtered.skipped.map((entry) => entry.npcId), [8]);
  assert.equal(actions.length, 3, "过滤不得修改调用方数组");
  const afterExpiry = filterCustomerOrderRejectCooldownActions(actions, cooldowns, failedAtMs + CUSTOMER_ORDER_REJECT_FAILURE_COOLDOWN_MS);
  assert.equal(afterExpiry.actions.length, 3);
  assert.equal(afterExpiry.skipped.length, 0);

  // 同一账号写入历史最高奖励时保留冷却记录（现有账本字段不被覆盖）。
  const updated = await updateCustomerOrderFlowerCurrencyHistory({
    historyPath,
    accountId: "acct-a",
    reward: 5,
    completed: true,
    settlementStatus: "completed",
    now: new Date(failedAtMs + 120_000),
  });
  assert.equal(updated.updated, true);
  const afterReward = loadCustomerOrderFlowerCurrencyHistory(historyPath);
  assert.equal(afterReward.accounts["acct-a"].historicalMaxReward, 5);
  assert.equal(afterReward.accounts["acct-a"].rejectFailureCooldowns["8"].retryAfterMs, failedAtMs + CUSTOMER_ORDER_REJECT_FAILURE_COOLDOWN_MS);
  assert.equal(getAccountCustomerOrderFlowerCurrencyHistory(afterReward, "acct-a").recordStatus, "recorded");
});
