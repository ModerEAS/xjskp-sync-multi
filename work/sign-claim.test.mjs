import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  DEFAULT_MAX_SIGN_CLAIMS_PER_ROUND,
  SIGN_CLAIM_FAILURE_COOLDOWN_MS,
  SIGN_ENTRY_GATE,
  claimSignAction,
  createSignClaimTracker,
  planSignClaimActions,
  resolveSignEntryGate,
  resolveSignSettings,
  runSignClaimRound,
  signActionKey,
} from "./sign-claim.mjs";
import { loadMainTaskConfig } from "./main-task-state.mjs";
import { SIGN_IFACES, summarizeSignStatus } from "./sign-state.mjs";

// 北京时间 2026-12-03 10:00（签到刷新口径 = 本地自然日 0 点）
const NOW = Date.parse("2026-12-03T10:00:00+08:00");
const TODAY_0900 = Date.parse("2026-12-03T09:00:00+08:00");
const YESTERDAY_0900 = Date.parse("2026-12-02T09:00:00+08:00");
const DAY_MS = 24 * 60 * 60 * 1000;

const BOTH_ON = Object.freeze({ claimDailySignReward: true, claimSignGradeReward: true });

// $usrTot.sign 是客户端 G.ISign 实体（game.js @824101）。
function makeSign(overrides = {}) {
  return {
    bTime_cycle: NOW - 3 * DAY_MS,
    cycle: 0,
    doneCount: 2,
    patches: [],
    lTime: YESTERDAY_0900,
    recordIdxOfSeven: 0,
    lTime_seven: YESTERDAY_0900,
    gradeRecord: [],
    ext: { signMap: {} },
    ...overrides,
  };
}

function makeSync(sign, extra = {}) {
  return { $usrTot: { data: { id: 1, lvl: 5 }, sign }, ...extra };
}

function makeRecorder() {
  const calls = [];
  return {
    calls,
    request: async (iface, args) => {
      calls.push({ iface, args });
      return { dsName: "G.ISyncData", value: null };
    },
  };
}

// ---------- 开关（默认关 + fail-closed） ----------

test("默认全部关闭：resolveSignSettings({}) 两项都是 false", () => {
  assert.deepEqual(resolveSignSettings({}), {
    claimDailySignReward: false,
    claimSignGradeReward: false,
  });
  assert.deepEqual(resolveSignSettings(), {
    claimDailySignReward: false,
    claimSignGradeReward: false,
  });
});

test("只有显式 true 才开启（字符串/数字/对象都不算）", () => {
  for (const value of ["true", 1, {}, [], null, undefined, 0, false]) {
    const settings = resolveSignSettings({ claimDailySignReward: value });
    assert.equal(settings.claimDailySignReward, false, String(value));
    assert.equal(settings.claimSignGradeReward, false, String(value));
  }
});

test("主开关打开时累计档默认跟随开启", () => {
  assert.deepEqual(resolveSignSettings({ claimDailySignReward: true }), {
    claimDailySignReward: true,
    claimSignGradeReward: true,
  });
});

test("累计档可以单独关掉，只签每日", () => {
  assert.deepEqual(
    resolveSignSettings({ claimDailySignReward: true, claimSignGradeReward: false }),
    { claimDailySignReward: true, claimSignGradeReward: false },
  );
});

test("主开关关时累计档强制关（fail-closed，不允许绕过主开关）", () => {
  assert.deepEqual(
    resolveSignSettings({ claimDailySignReward: false, claimSignGradeReward: true }),
    { claimDailySignReward: false, claimSignGradeReward: false },
  );
});

// ---------- 主线门槛（c_open.sys_sign.cnd = [["$mainTask","320001"]]） ----------

test("同步包里已经有 sign 账本 -> 入口视为已解锁", () => {
  const gate = resolveSignEntryGate(makeSync(makeSign()));
  assert.equal(gate.unlocked, true);
  assert.equal(gate.reason, "sign-state-present");
});

test("主线没到第 32 步 -> 入口锁定", () => {
  const gate = resolveSignEntryGate({}, { mainTaskIndex: 31 });
  assert.equal(gate.unlocked, false);
  assert.equal(gate.reason, "main-task-not-reached");
  assert.equal(gate.mainTaskIndex, 31);
});

test("主线到达第 32 步（任务 320001）-> 入口解锁", () => {
  const gate = resolveSignEntryGate({}, { mainTaskIndex: SIGN_ENTRY_GATE.mainTaskIndex });
  assert.equal(gate.unlocked, true);
  assert.equal(gate.reason, "main-task-reached");
});

test("主线全部完成时也算解锁", () => {
  const gate = resolveSignEntryGate({}, { mainTaskStatus: { status: "completed-all" } });
  assert.equal(gate.unlocked, true);
  assert.equal(gate.reason, "main-task-completed-all");
});

test("主线进度未知 -> 保守视为锁定，并带上门槛常量", () => {
  const gate = resolveSignEntryGate({});
  assert.equal(gate.unlocked, false);
  assert.equal(gate.reason, "main-task-index-unknown");
  assert.equal(SIGN_ENTRY_GATE.mainTaskId, 320001);
  assert.equal(SIGN_ENTRY_GATE.mainTaskIndex, 32);
  assert.equal(SIGN_ENTRY_GATE.openId, "sys_sign");
  assert.deepEqual(SIGN_ENTRY_GATE.cnd, [["$mainTask", "320001"]]);
});

// 门槛数字必须来自**实解配置**，不许手写估算：
//   c_open 行 id=sys_sign 的 cnd=[["$mainTask","320001"]]；
//   c_task_main 行 id=320001 的 index=32 => 门槛就是「主线第 32 步」。
test("门槛常量与真实配置一致：c_task_main 里 320001 的 index 就是 32", () => {
  const config = loadMainTaskConfig();
  const row = config.tasks.get(SIGN_ENTRY_GATE.mainTaskId);
  assert.equal(Boolean(row), true, "c_task_main 必须存在 320001");
  assert.equal(Number(row.index), SIGN_ENTRY_GATE.mainTaskIndex);
  // 第 31 步（310001）必须严格小于门槛，第 32 步（320001）必须达到门槛
  const before = config.tasks.get(310001);
  assert.equal(Number(before.index), 31);
  const gateBefore = resolveSignEntryGate(
    { taskTot: { main: { curTaskId: 310001, curValue: 5, recvMap: {} } } },
  );
  assert.equal(gateBefore.unlocked, false);
  assert.equal(gateBefore.reason, "main-task-not-reached");
  const gateAt = resolveSignEntryGate(
    { taskTot: { main: { curTaskId: 320001, curValue: 2, recvMap: {} } } },
  );
  assert.equal(gateAt.unlocked, true);
  assert.equal(gateAt.reason, "main-task-reached");
  assert.equal(gateAt.mainTaskIndex, 32);
});

// ---------- 计划筛选 ----------

test("计划：开关关 -> 0 个动作", () => {
  const status = summarizeSignStatus(
    makeSync(makeSign({ doneCount: 28, gradeRecord: [] })), { nowMs: NOW },
  );
  const plan = planSignClaimActions(status, { settings: {}, nowMs: NOW });
  assert.equal(plan.candidateCount, 0);
  assert.deepEqual(plan.actions, []);
});

test("计划：tracker 已领的动作直接跳过", () => {
  const status = summarizeSignStatus(makeSync(makeSign()), { nowMs: NOW });
  const action = status.pendingActions[0];
  const key = signActionKey(action, status);
  const tracker = createSignClaimTracker();
  tracker.claimed.add(key);
  const plan = planSignClaimActions(status, { settings: BOTH_ON, tracker, nowMs: NOW });
  assert.deepEqual(plan.actions, []);
});

test("计划：冷却期内的动作跳过，且不影响其它动作", () => {
  const status = summarizeSignStatus(
    makeSync(makeSign({ doneCount: 7, gradeRecord: [] })), { nowMs: NOW },
  );
  const tracker = createSignClaimTracker();
  const dailyAction = status.pendingActions.find((entry) => entry.kind === "dailySign");
  tracker.cooldownUntil.set(signActionKey(dailyAction, status), NOW + 60_000);
  const plan = planSignClaimActions(status, { settings: BOTH_ON, tracker, nowMs: NOW });
  assert.equal(plan.actions.every((entry) => entry.kind !== "dailySign"), true);
  assert.deepEqual(plan.actions.map((entry) => entry.kind), ["gradeReward"]);
});

test("计划：单轮上限截断（顺序稳定，先每日后累计档）", () => {
  const status = summarizeSignStatus(
    makeSync(makeSign({ doneCount: 28, gradeRecord: [] })), { nowMs: NOW },
  );
  assert.equal(status.pendingActions.length, 5);
  for (const [limit, expected] of [[1, ["dailySign"]], [2, ["dailySign", "gradeReward"]], [5, null]]) {
    const plan = planSignClaimActions(status, { settings: BOTH_ON, maxPerRound: limit, nowMs: NOW });
    assert.equal(plan.actions.length, expected ? expected.length : 5);
    if (expected) assert.deepEqual(plan.actions.map((entry) => entry.kind), expected);
  }
});

test("计划：只认签到白名单（伪造的补签/渠道动作一律丢弃）", () => {
  const fakeStatus = {
    pendingActions: [
      { type: "patchSign", kind: "patchSign", iface: "gs.sign.sign", args: { patchDay: 3 } },
      { type: "channelSign", kind: "channelSign", iface: "gs.signType.recv", args: { type: 2 } },
      { type: "signDaily", kind: "dailySign", iface: SIGN_IFACES.sign, args: { patchDay: null } },
    ],
    signDay: 5,
    cycle: 0,
    nowMs: NOW,
  };
  const plan = planSignClaimActions(fakeStatus, { settings: BOTH_ON, nowMs: NOW });
  assert.deepEqual(plan.actions.map((entry) => entry.kind), ["dailySign"]);
  assert.equal(DEFAULT_MAX_SIGN_CLAIMS_PER_ROUND, 5);
});

// ---------- 领取轮：零请求 & 账本缺失 ----------

test("两个开关都关 -> 一个请求都不发，只留一行 disabled 日志", async () => {
  const logs = [];
  const { calls, request } = makeRecorder();
  const result = await runSignClaimRound({
    sync: makeSync(makeSign({ doneCount: 28 })),
    settings: {},
    request,
    log: (entry) => logs.push(entry),
    maxPerRound: 20,
  });
  assert.equal(calls.length, 0);
  assert.equal(result.disabled, true);
  assert.equal(result.claimedCount, 0);
  assert.equal(result.failedCount, 0);
  assert.deepEqual(logs.map((entry) => entry.step), ["signClaimPlan"]);
  assert.equal(logs[0].status, "disabled");
  assert.equal(logs[0].planCount, 0);
  assert.equal(logs[0].claimDailySignReward, false);
  assert.equal(logs[0].claimSignGradeReward, false);
});

test("账本缺失 -> 0 个动作 0 个请求（不拿 enterSign 试探）", async () => {
  const logs = [];
  const { calls, request } = makeRecorder();
  const result = await runSignClaimRound({
    sync: {},
    settings: BOTH_ON,
    request,
    log: (entry) => logs.push(entry),
  });
  assert.equal(calls.length, 0);
  assert.equal(result.claimedCount, 0);
  assert.equal(result.status.status, "missing");
  assert.equal(logs[0].step, "signClaimPlan");
  assert.equal(logs[0].planCount, 0);
  assert.equal(logs[0].entryGateUnlocked, false);
});

test("账本缺失但主线门槛已满足 -> 依然只读不发（入口未下发就不试探）", async () => {
  const { calls, request } = makeRecorder();
  const result = await runSignClaimRound({
    sync: {},
    settings: BOTH_ON,
    request,
    log: () => {},
    mainTaskIndex: SIGN_ENTRY_GATE.mainTaskIndex,
  });
  assert.equal(calls.length, 0);
  assert.equal(result.claimedCount, 0);
  assert.equal(result.status.entryGate.unlocked, true);
  assert.equal(result.status.entryGate.reason, "main-task-reached");
});

test("今天已签 -> 不再发签到请求", async () => {
  const { calls, request } = makeRecorder();
  const result = await runSignClaimRound({
    sync: makeSync(makeSign({ lTime: TODAY_0900 })),
    settings: BOTH_ON,
    request,
    log: () => {},
    nowMs: NOW,
  });
  assert.equal(calls.length, 0);
  assert.equal(result.claimedCount, 0);
  assert.equal(result.status.signedToday, true);
});

test("累计档单独关掉时只签每日，不发 recvGradeRwd", async () => {
  const { calls, request } = makeRecorder();
  const result = await runSignClaimRound({
    sync: makeSync(makeSign({ doneCount: 28, lTime: YESTERDAY_0900, gradeRecord: [] })),
    settings: { claimDailySignReward: true, claimSignGradeReward: false },
    request,
    log: () => {},
    nowMs: NOW,
  });
  assert.deepEqual(calls.map((call) => call.iface), [SIGN_IFACES.sign]);
  assert.equal(result.claimedCount, 1);
  // 累计档在计划里被过滤掉了
  assert.equal(result.status.candidateCount, 1);
});

test("累计档已经进 gradeRecord -> 不重复领", async () => {
  const { calls, request } = makeRecorder();
  const result = await runSignClaimRound({
    sync: makeSync(makeSign({ doneCount: 28, lTime: TODAY_0900, gradeRecord: [0, 1, 2, 3] })),
    settings: BOTH_ON,
    request,
    log: () => {},
    nowMs: NOW,
  });
  assert.equal(calls.length, 0);
  assert.equal(result.claimedCount, 0);
});

// ---------- 领取轮：正常路径 ----------

test("正常一轮：先签每日（patchDay:null），再领累计档（gradeIdx）", async () => {
  const logs = [];
  const { calls, request } = makeRecorder();
  const nowMs = 1_000_000;
  const result = await runSignClaimRound({
    sync: makeSync(makeSign({ doneCount: 7, lTime: YESTERDAY_0900, gradeRecord: [] })),
    settings: BOTH_ON,
    request,
    tracker: createSignClaimTracker(),
    nowMs,
    cycle: 3,
    log: (entry) => logs.push(entry),
  });
  assert.deepEqual(calls.map((call) => [call.iface, call.args]), [
    [SIGN_IFACES.sign, { patchDay: null }],
    [SIGN_IFACES.recvGradeRwd, { gradeIdx: 0 }],
  ]);
  assert.equal(result.claimedCount, 2);
  assert.equal(result.failedCount, 0);
  assert.deepEqual(logs.map((entry) => entry.step), ["signClaimPlan", "signClaim", "signClaim"]);
  assert.equal(logs[0].cycle, 3);
  assert.equal(logs[0].planCount, 2);
});

test("付费补签不可达：扫 doneCount 0..30，所有 gs.sign.sign 的 patchDay 恒为 null", async () => {
  for (let doneCount = 0; doneCount <= 30; doneCount += 1) {
    const { calls, request } = makeRecorder();
    await runSignClaimRound({
      sync: makeSync(makeSign({ doneCount, lTime: YESTERDAY_0900, gradeRecord: [] })),
      settings: BOTH_ON,
      request,
      tracker: createSignClaimTracker(),
      nowMs: NOW,
      maxPerRound: 10,
      log: () => {},
    });
    const ifaces = new Set(calls.map((call) => call.iface));
    for (const iface of ifaces) {
      assert.equal([SIGN_IFACES.sign, SIGN_IFACES.recvGradeRwd].includes(iface), true, iface);
    }
    for (const call of calls) {
      if (call.iface !== SIGN_IFACES.sign) continue;
      assert.deepEqual(Object.keys(call.args), ["patchDay"]);
      assert.equal(call.args.patchDay, null);
    }
  }
});

test("单轮上限：maxPerRound=1 只发一个请求", async () => {
  const { calls, request } = makeRecorder();
  const result = await runSignClaimRound({
    sync: makeSync(makeSign({ doneCount: 28, gradeRecord: [] })),
    settings: BOTH_ON,
    request,
    log: () => {},
    maxPerRound: 1,
    nowMs: NOW,
  });
  assert.equal(calls.length, 1);
  assert.equal(result.claimedCount, 1);
  assert.equal(result.status.pendingCount, 1);
});

test("单轮上限 0 -> 零请求", async () => {
  const { calls, request } = makeRecorder();
  const result = await runSignClaimRound({
    sync: makeSync(makeSign({ doneCount: 28, gradeRecord: [] })),
    settings: BOTH_ON,
    request,
    log: () => {},
    maxPerRound: 0,
    nowMs: NOW,
  });
  assert.equal(calls.length, 0);
  assert.equal(result.claimedCount, 0);
});

test("成功后记账 + mergeSync 更新本地账本", async () => {
  const tracker = createSignClaimTracker();
  const calls = [];
  const request = async (iface, args) => {
    calls.push({ iface, args });
    return { dsName: "G.ISyncData", value: { $usrTot: { sign: makeSign({ lTime: TODAY_0900, doneCount: 3 }) } } };
  };
  const result = await runSignClaimRound({
    sync: makeSync(makeSign()),
    settings: BOTH_ON,
    request,
    mergeSync: (base, update) => ({ ...base, ...update, merged: true }),
    tracker,
    log: () => {},
    nowMs: NOW,
  });
  assert.equal(calls.length, 1);
  assert.equal(result.syncValue.merged, true);
  assert.equal(result.syncValue.$usrTot.sign.lTime, TODAY_0900);
  for (const action of result.claimed) assert.equal(tracker.claimed.has(action.key), true);
  assert.equal(tracker.cooldownUntil.size, 0);
});

test("失败进入 10 分钟冷却：冷却内不再重发同一个动作", async () => {
  const logs = [];
  const tracker = createSignClaimTracker();
  const calls = [];
  const nowMs = 5_000_000;
  const failing = async (iface, args) => {
    calls.push({ iface, args });
    throw new Error("business reject");
  };
  const first = await runSignClaimRound({
    sync: makeSync(makeSign()),
    settings: BOTH_ON,
    request: failing,
    tracker,
    nowMs,
    log: (entry) => logs.push(entry),
  });
  assert.equal(first.failedCount, 1);
  assert.equal(logs.at(-1).step, "signClaimFailed");
  assert.equal(logs.at(-1).cooldownMs, SIGN_CLAIM_FAILURE_COOLDOWN_MS);
  const key = logs.at(-1).key;
  assert.equal(tracker.cooldownUntil.get(key), nowMs + SIGN_CLAIM_FAILURE_COOLDOWN_MS);

  calls.length = 0;
  const second = await runSignClaimRound({
    sync: makeSync(makeSign()),
    settings: BOTH_ON,
    request: failing,
    tracker,
    nowMs: nowMs + 60_000,
    log: () => {},
  });
  assert.equal(calls.length, 0);
  assert.equal(second.claimedCount, 0);

  calls.length = 0;
  const third = await runSignClaimRound({
    sync: makeSync(makeSign()),
    settings: BOTH_ON,
    request: failing,
    tracker,
    nowMs: nowMs + SIGN_CLAIM_FAILURE_COOLDOWN_MS + 1,
    log: () => {},
  });
  assert.equal(calls.length, 1);
  assert.equal(third.failedCount, 1);
});

test("跨轮复用 tracker：已领过的动作第二轮不再请求", async () => {
  const tracker = createSignClaimTracker();
  const { calls, request } = makeRecorder();
  const first = await runSignClaimRound({
    sync: makeSync(makeSign({ doneCount: 7, gradeRecord: [] })),
    settings: BOTH_ON,
    request,
    tracker,
    nowMs: NOW,
    log: () => {},
  });
  assert.equal(first.claimedCount, 2);
  assert.equal(calls.length, 2);
  calls.length = 0;
  const second = await runSignClaimRound({
    sync: makeSync(makeSign({ doneCount: 7, gradeRecord: [] })),
    settings: BOTH_ON,
    request,
    tracker,
    nowMs: NOW + 60_000,
    log: () => {},
  });
  assert.equal(calls.length, 0);
  assert.equal(second.claimedCount, 0);
});

test("失败默认不冒泡；shouldRethrow 判定为致命时才上抛（会话过期）", async () => {
  const soft = await runSignClaimRound({
    sync: makeSync(makeSign()),
    settings: BOTH_ON,
    request: async () => { throw new Error("transient"); },
    log: () => {},
    nowMs: NOW,
  });
  assert.equal(soft.failedCount, 1);

  const fatal = Object.assign(new Error("session expired"), { code: "SESSION_EXPIRED" });
  await assert.rejects(
    () => runSignClaimRound({
      sync: makeSync(makeSign()),
      settings: BOTH_ON,
      request: async () => { throw fatal; },
      shouldRethrow: (error) => error?.code === "SESSION_EXPIRED",
      log: () => {},
      nowMs: NOW,
    }),
    /session expired/,
  );
});

test("有动作但没注入 request -> 明确报错（不静默吞掉）", async () => {
  await assert.rejects(
    () => runSignClaimRound({ sync: makeSync(makeSign()), settings: BOTH_ON, log: () => {}, nowMs: NOW }),
    /request function is required/,
  );
});

// ---------- claimSignAction 单发 ----------

test("claimSignAction：成功返回 value，失败返回 error，缺 request 抛错", async () => {
  const action = { kind: "dailySign", iface: SIGN_IFACES.sign, args: { patchDay: null } };
  const ok = await claimSignAction({ action, request: async () => ({ dsName: "G.ISyncData", value: 1 }) });
  assert.equal(ok.ok, true);
  assert.equal(ok.value, 1);
  const failed = await claimSignAction({ action, request: async () => { throw new Error("reject"); } });
  assert.equal(failed.ok, false);
  assert.equal(failed.error.message, "reject");
  await assert.rejects(() => claimSignAction({ action }), /request function is required/);
});

// ---------- 账本与配置口径护栏 ----------

test("tracker 的键包含签到天数与周期，跨天/跨周期不会互相污染", () => {
  const tracker = createSignClaimTracker();
  assert.equal(tracker.claimed instanceof Set, true);
  assert.equal(tracker.cooldownUntil instanceof Map, true);
  const dayOne = signActionKey({ kind: "dailySign" }, { signDay: 1, cycle: 0, nowMs: NOW });
  const dayTwo = signActionKey({ kind: "dailySign" }, { signDay: 2, cycle: 0, nowMs: NOW });
  assert.notEqual(dayOne, dayTwo);
  const gradeA = signActionKey({ kind: "gradeReward", gradeIdx: 3 }, { signDay: 2, cycle: 0, nowMs: NOW });
  const gradeB = signActionKey({ kind: "gradeReward", gradeIdx: 3 }, { signDay: 2, cycle: 1, nowMs: NOW });
  assert.notEqual(gradeA, gradeB);
});

test("源码护栏：签到模块里 patchDay 只有 null，没有任何付费补签发送路径", async () => {
  // 允许出现的两种写法：
  //   1) 真正下发用的常量      patchDay: null
  //   2) 只读投影（日志/状态）  patchDay: args.patchDay ?? null
  // 任何 patchDay: <数字|变量> 的新写法都会让这条护栏变红。
  const allowed = [/patchDay:\s*null/, /patchDay:\s*args\.patchDay\s*\?\?\s*null/];
  for (const file of ["work/sign-state.mjs", "work/sign-claim.mjs"]) {
    const source = await readFile(file, "utf8");
    assert.match(source, allowed[0], file);
    // 逐行扫（注释行除外），任何一行带 patchDay: 的代码都必须是上面两种形状之一。
    const lines = source
      .split("\n")
      .filter((line) => line.includes("patchDay:") && !line.trimStart().startsWith("//"));
    assert.equal(lines.length > 0, true, file);
    for (const line of lines) {
      assert.equal(
        allowed.some((pattern) => pattern.test(line)),
        true,
        `${file}: ${line.trim()}`,
      );
    }
    // 付费补签必须只在注释里被提到，代码里不许出现任何补签常量/函数名
    assert.doesNotMatch(source, /signPatch\s*\(/, file);
    assert.doesNotMatch(source, /buyPatch|patchSign\(|SIGN_PATCH_SIGN|recvPatchRwd/, file);
  }
});

test("源码护栏：文案里钉死 c_open 主线门槛（320001 主线第 32 步）与 sys_sign", async () => {
  const source = await readFile("work/sign-claim.mjs", "utf8");
  assert.match(source, /c_open/);
  assert.match(source, /320001/);
  assert.match(source, /sys_sign/);
});

test("冒烟：结果结构稳定，日志动作都带 key/iface/args", async () => {
  const logs = [];
  const { request } = makeRecorder();
  const result = await runSignClaimRound({
    sync: makeSync(makeSign()),
    settings: BOTH_ON,
    request,
    log: (entry) => logs.push(entry),
    nowMs: NOW,
  });
  assert.deepEqual(Object.keys(result).sort(), [
    "claimed", "claimedCount", "disabled", "failed", "failedCount", "plan", "status", "syncValue",
  ]);
  for (const entry of logs) {
    assert.equal(typeof entry.step, "string");
    if (entry.step !== "signClaimPlan") continue;
    for (const candidate of entry.candidates) {
      assert.equal(typeof candidate.key, "string");
      assert.equal(typeof candidate.iface, "string");
      assert.equal(typeof candidate.args, "object");
    }
  }
});
