// 第79轮：shareId=10 成功应答已达 limit 后，不再把可预见的第3次拒绝发出去。
// 背景与实机证据见 docs/specs/2026-12-29-video-share-quota-r79/findings.md；本文件只走桩 request，不连网。
import assert from "node:assert/strict";
import test from "node:test";

import { createAutomationState } from "./automation-state.mjs";
import { cShareRowsCache, checkVideoShareQuota } from "./automation-config-cache.mjs";
import { buildShareQuotaPlan, parseShareTot, readShareDailyLimit } from "./share-quota.mjs";
import { shouldClaimDoubleGoldVideo } from "./automation-settings-readers.mjs";
import { isShareQuotaExhausted } from "./video-reward.mjs";
import { claimConfiguredVideoShares, claimVideoShareWithThrottle } from "./video-share-line.mjs";

const ROWS = [
  { id: 9, limit: 6, limitType: 1 },
  { id: 10, limit: 2, limitType: 1 },
  { id: 11, limit: 999, limitType: 1 },
  { id: 13, limit: 3, limitType: 1 },
  { id: 14, limit: 1, limitType: 1 },
];
const CACHE_KEY = "__r79-confirmed-quota-test-cache__";
const ENV_KEYS = ["STATIC_CONFIG_PATH", "AUTO_CLAIM_SHARE_INTERVAL_MS", "AUTO_CLAIM_VIDEO_SHARE", "AUTO_CLAIM_SHARE_IDS", "AUTO_CLAIM_SHARE_EXT_ID"];
const PEARL_ONLY = { resolved: {}, enabled: { claimPearlVideoReward: true } };
const WHEEL_ONLY = { resolved: {}, enabled: { claimWaterwheelVideoReward: true } };
const DOUBLE_GOLD_ONLY = {
  resolved: { claimDoubleGoldVideo: { source: "profile-setting" } },
  enabled: { claimDoubleGoldVideo: true },
};

function localMs(y, m, d, h, min, s) { return new Date(y, m - 1, d, h, min, s, 0).getTime(); }

function acceptingRequest() {
  const calls = [];
  return {
    calls,
    async request(iface, args) {
      calls.push({ iface, args });
      return { v: { value: {} }, d: null, m: null };
    },
    async reject(message) { throw new Error(message); },
  };
}

function rejectingRequest(message) {
  const calls = [];
  return {
    calls,
    async request(iface, args) {
      calls.push({ iface, args });
      throw new Error("share reward claim failed: " + message);
    },
  };
}

function setupRuntime(t, startMs) {
  const savedNow = Date.now;
  const savedEnv = new Map(ENV_KEYS.map((key) => [key, process.env[key]]));
  const runtime = { nowMs: startMs };
  Date.now = () => runtime.nowMs;
  process.env.STATIC_CONFIG_PATH = CACHE_KEY;
  process.env.AUTO_CLAIM_SHARE_INTERVAL_MS = "60000";
  delete process.env.AUTO_CLAIM_VIDEO_SHARE;
  delete process.env.AUTO_CLAIM_SHARE_IDS;
  delete process.env.AUTO_CLAIM_SHARE_EXT_ID;
  cShareRowsCache.set(CACHE_KEY, ROWS);
  t.after(() => {
    Date.now = savedNow;
    for (const [key, value] of savedEnv) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    cShareRowsCache.delete(CACHE_KEY);
  });
  return runtime;
}

async function captureLogs(fn) {
  const logs = [];
  const original = console.log;
  console.log = (...args) => {
    for (const arg of args) {
      try { logs.push(JSON.parse(arg)); } catch { /* 只收本模块JSON事件 */ }
    }
  };
  try { await fn(); } finally { console.log = original; }
  return logs;
}

test("A路径 share10 两次确认成功后，第三轮被确认计数挡住且0请求", async (t) => {
  const runtime = setupRuntime(t, localMs(2026, 12, 29, 0, 44, 0));
  const state = createAutomationState();
  assert.ok(state.videoShareConfirmedUsage instanceof Map, "factory 必须给出独立的内存确认计数表");
  const ws = acceptingRequest();
  const options = { videoRewardSettings: PEARL_ONLY, syncValue: undefined };
  await captureLogs(() => claimConfiguredVideoShares(ws, "token", 1, options, state));
  assert.equal(ws.calls.length, 1);
  assert.deepEqual([...state.videoShareConfirmedUsage.values()], [1]);
  runtime.nowMs += 61_000;
  await captureLogs(() => claimConfiguredVideoShares(ws, "token", 2, options, state));
  assert.equal(ws.calls.length, 2, "limit=2，前两次都应由服务端明确接受");
  assert.deepEqual([...state.videoShareConfirmedUsage.values()], [2]);
  runtime.nowMs += 61_000;
  const logs3 = await captureLogs(() => claimConfiguredVideoShares(ws, "token", 3, options, state));
  assert.equal(ws.calls.length, 2, "确认计数已达limit=2后第三轮不得再发请求");
  const blocked3 = logs3.find((o) => o.step === "videoShareQuotaExhausted" && o.shareId === 10);
  assert.ok(blocked3, "必须留下额度已尽的显式跳过日志");
  assert.equal(blocked3.usedCount, 2);
  assert.equal(blocked3.usedSource, "confirmed-success");
  assert.equal(blocked3.limit, 2);
  runtime.nowMs += 61_000;
  const logs4 = await captureLogs(() => claimConfiguredVideoShares(ws, "token", 4, options, state));
  assert.equal(ws.calls.length, 2, "下一轮仍然0请求");
  assert.deepEqual([...state.videoShareConfirmedUsage.values()], [2]);
  assert.ok(logs4.some((o) => o.step === "videoShareQuotaExhausted" && o.shareId === 10 && o.cycle === 4));
  assert.equal(logs4.some((o) => o.step === "videoShareClaim"), false, "跳过轮不得出现成功/已尝试日志");
});

test("shareTot 缺失或脏时仍用确认计数：1次可继续，2次必须拦", async (t) => {
  const runtime = setupRuntime(t, localMs(2026, 12, 29, 12, 0, 0));
  const state = createAutomationState();
  assert.ok(state.videoShareConfirmedUsage instanceof Map);
  const ws = acceptingRequest();
  await captureLogs(() => claimConfiguredVideoShares(ws, "token", 1, { videoRewardSettings: PEARL_ONLY, syncValue: { shareTot: "{bad-json" } }, state));
  assert.equal(ws.calls.length, 1);
  const dirty = { shareTot: "{bad-json" };
  const afterOne = checkVideoShareQuota(10, dirty, Date.now(), state.videoShareConfirmedUsage);
  assert.equal(afterOne.exhausted, false);
  assert.equal(afterOne.usageKnown, true);
  assert.equal(afterOne.usedCount, 1);
  assert.equal(afterOne.usedSource, "confirmed-success");
  assert.equal(afterOne.remaining, 1);
  // 第二轮：脏 sync 不变，确认计数1 → 仍放行并成功，累计2。
  runtime.nowMs += 61_000;
  await captureLogs(() => claimConfiguredVideoShares(ws, "token", 2, { videoRewardSettings: PEARL_ONLY, syncValue: dirty }, state));
  assert.equal(ws.calls.length, 2);
  const afterTwo = checkVideoShareQuota(10, dirty, Date.now(), state.videoShareConfirmedUsage);
  assert.equal(afterTwo.exhausted, true);
  assert.equal(afterTwo.reason, "quota-exhausted");
  assert.equal(afterTwo.usedCount, 2);
  assert.equal(afterTwo.usedSource, "confirmed-success");
});

test("确认计数与sync用量取较大值，旧日记录归零后跨本地日才重新计", async (t) => {
  const runtime = setupRuntime(t, localMs(2026, 12, 29, 23, 58, 0));
  const state = createAutomationState();
  assert.ok(state.videoShareConfirmedUsage instanceof Map);
  const ws = acceptingRequest();
  const options = { videoRewardSettings: PEARL_ONLY, syncValue: undefined };
  await captureLogs(() => claimConfiguredVideoShares(ws, "token", 1, options, state));
  const dayOneDone = runtime.nowMs;
  runtime.nowMs += 61_000;
  await captureLogs(() => claimConfiguredVideoShares(ws, "token", 2, options, state));
  assert.equal(ws.calls.length, 2, "同日本地日23:59仍只应两天内的前2次请求");
  const sameDaySync = parseShareTot({ shareTot: { map: { 10: { tmpId: 10, recvCnt: 1, shareCnt: 1, uTime: dayOneDone } } } });
  const maxed = isShareQuotaExhausted(10, { shareTot: sameDaySync, limitInfo: readShareDailyLimit(10, { configRows: ROWS }), nowMs: runtime.nowMs, confirmedUsage: state.videoShareConfirmedUsage });
  assert.equal(maxed.usedCount, 2, "sync说1、确认说2，取2");
  assert.equal(maxed.usedSource, "confirmed-success");
  assert.equal(maxed.exhausted, true);
  runtime.nowMs += 61_000; // 次日00:00:02本地时间
  await captureLogs(() => claimConfiguredVideoShares(ws, "token", 3, options, state));
  assert.equal(ws.calls.length, 3, "跨本地日后计数从0开始，limit=2允许新日首次");
  assert.deepEqual([...state.videoShareConfirmedUsage.values()], [2, 1]);
  const fresh = checkVideoShareQuota(10, undefined, runtime.nowMs, state.videoShareConfirmedUsage);
  assert.deepEqual([fresh.exhausted, fresh.usedCount, fresh.usedSource, fresh.remaining], [false, 1, "confirmed-success", 1]);
});

test("失败/未知应答不增加确认用量；code12仍落当天冷却兜底", async () => {
  const nowMs = localMs(2026, 12, 29, 12, 0, 0);
  for (const message of ['{"code":12,"args":[]}', '{"code":"freeWater_tips1","msg":"水滴已领取","args":[]}', '{"code":"weird","args":[]}']) {
    const state = createAutomationState();
    assert.ok(state.videoShareConfirmedUsage instanceof Map);
    const stub = rejectingRequest(message);
    const first = await claimVideoShareWithThrottle(stub, "token", 10, 1, state, {}, { clock: () => nowMs });
    assert.equal(first.ok, true, "外层ok仍只是已尝试，不是成功或到账");
    assert.equal(stub.calls.length, 1);
    assert.equal(state.videoShareConfirmedUsage.size, 0, "任何失败都不能冒充确认成功");
    assert.ok(state.videoShareClaimCooldownUntil.get(10) > nowMs);
    const second = await claimVideoShareWithThrottle(stub, "token", 10, 2, state, {}, { clock: () => nowMs + 61_000 });
    assert.equal(second.cooldown, true, "code12仍按claimed在当天冷却");
    assert.equal(second.skipped, true);
    assert.equal(stub.calls.length, 1, "冷却兜底不因新增计数的失败分支而失效");
  }
});

test("A与A+共用确认计数：A确认后A+额度读到；A+确认后累计，达limit后A下一轮停发", async (t) => {
  const runtime = setupRuntime(t, localMs(2026, 12, 29, 13, 0, 0));
  const state = createAutomationState();
  assert.ok(state.videoShareConfirmedUsage instanceof Map);
  const ws = acceptingRequest();
  await captureLogs(() => claimConfiguredVideoShares(ws, "token", 1, { videoRewardSettings: WHEEL_ONLY, syncValue: undefined }, state));
  assert.equal(ws.calls.length, 1);
  const fromA = checkVideoShareQuota(9, undefined, runtime.nowMs, state.videoShareConfirmedUsage);
  assert.deepEqual([fromA.exhausted, fromA.usedCount, fromA.usedSource, fromA.remaining], [false, 1, "confirmed-success", 5], "A+的checkVideoShareQuota必须看到A路径确认计数");
  for (let i = 0; i < 5; i += 1) {
    runtime.nowMs += 61_000;
    const r = await claimVideoShareWithThrottle(ws, "token", 9, i + 2, state, { bucketNo: i + 1 });
    assert.equal(r.ok, true);
  }
  assert.equal(ws.calls.length, 6, "A一次+A+五次，共达到share9的limit=6");
  const full = checkVideoShareQuota(9, undefined, runtime.nowMs, state.videoShareConfirmedUsage);
  assert.deepEqual([full.exhausted, full.usedCount, full.remaining, full.usedSource], [true, 6, 0, "confirmed-success"]);
  runtime.nowMs += 61_000;
  const logs = await captureLogs(() => claimConfiguredVideoShares(ws, "token", 8, { videoRewardSettings: WHEEL_ONLY, syncValue: undefined }, state));
  assert.equal(ws.calls.length, 6, "A下一轮看到A/A+共享的确认计数已满，不得再发第7次");
  const blocked = logs.find((o) => o.step === "videoShareQuotaExhausted" && o.shareId === 9);
  assert.ok(blocked);
  assert.equal(blocked.usedCount, 6);
  assert.equal(blocked.usedSource, "confirmed-success");
});

test("确认计数只写本进程内存表，不改旧同步对象，也不覆写更大的sync用量", async () => {
  const nowMs = localMs(2026, 12, 29, 14, 0, 0);
  const state = createAutomationState();
  assert.ok(state.videoShareConfirmedUsage instanceof Map);
  const ws = acceptingRequest();
  const syncValue = { shareTot: { map: { 10: { tmpId: 10, recvCnt: 2, shareCnt: 2, uTime: nowMs } } } };
  const originalShareTot = JSON.stringify(syncValue.shareTot);
  const planBefore = buildShareQuotaPlan([{ shareId: 10, settingKey: "claimPearlVideoReward" }], { syncValue, configRows: ROWS, nowMs, confirmedUsage: state.videoShareConfirmedUsage });
  assert.equal(planBefore.blocked.length, 1, "同步已报2次时原门控照常拦");
  assert.deepEqual([planBefore.blocked[0].quota.usedCount, planBefore.blocked[0].quota.usedSource], [2, "recvCnt"]);
  const cleanState = createAutomationState();
  assert.notEqual(cleanState.videoShareConfirmedUsage, state.videoShareConfirmedUsage, "不同进程状态不共用Map");
  const promoted = buildShareQuotaPlan([{ shareId: 10 }], { syncValue: undefined, configRows: ROWS, nowMs, confirmedUsage: new Map() });
  assert.equal(promoted.allowed.length, 1, "无确认成功时仍保留原fail-open，不凭空Map编造用量");
  assert.equal(promoted.allowed[0].quota.usageKnown, false);
  assert.equal(promoted.allowed[0].quota.reason, "unknown-usage");
  assert.equal(JSON.stringify(syncValue.shareTot), originalShareTot, "门控只读，不得改调用方同步数据");
});


test("双倍金币续期门控：仍有效（即使旧20分钟窗内）不续，到期/未知才允许", () => {
  const nowMs = Date.parse("2026-12-29T05:00:00.000Z");
  const at = (deltaMs) => ({ videoDouble: { eTime: new Date(nowMs + deltaMs).toISOString() } });
  assert.equal(shouldClaimDoubleGoldVideo(at(3 * 60 * 60 * 1000), nowMs), false, "剩3小时仍active不续");
  assert.equal(shouldClaimDoubleGoldVideo(at(5 * 60 * 1000), nowMs), false, "旧20分钟窗内也要等自然到期");
  assert.equal(shouldClaimDoubleGoldVideo(at(1), nowMs), false, "剩1ms仍active不续");
  assert.equal(shouldClaimDoubleGoldVideo(at(0), nowMs), true, "到期边界允许续");
  assert.equal(shouldClaimDoubleGoldVideo(at(-1), nowMs), true, "已到期允许续");
  assert.equal(shouldClaimDoubleGoldVideo(undefined, nowMs), true, "缺同步状态保留有界自愈尝试");
  assert.equal(shouldClaimDoubleGoldVideo({}, nowMs), true, "无videoDouble字段仍视为未知而不是active");
});

test("A路径双倍金币active：即使只剩5分钟也0请求，skip原文不再声称提前量续期", async (t) => {
  const startMs = localMs(2026, 12, 29, 5, 0, 0);
  setupRuntime(t, startMs);
  const state = createAutomationState();
  const ws = acceptingRequest();
  const syncValue = { videoDouble: { eTime: new Date(startMs + 5 * 60 * 1000).toISOString() } };
  const logs = await captureLogs(() => claimConfiguredVideoShares(ws, "token", 218, {
    videoRewardSettings: DOUBLE_GOLD_ONLY,
    syncValue,
  }, state));
  assert.equal(ws.calls.length, 0, "active期间不再发必被$dataErr拒绝的提前续期");
  const skipped = logs.find((entry) => entry.step === "videoShareDoubleGoldSkipped");
  assert.ok(skipped, "仍应留下可观察的skip日志");
  assert.equal(skipped.cycle, 218);
  assert.equal(skipped.remainingMs, 5 * 60 * 1000);
  assert.equal(skipped.reason, "buff-active-wait-expiry");
  assert.equal(Object.hasOwn(skipped, "renewLeadMs"), false, "旧20分钟提前量字段必须删除");
});

test("A路径双倍金币到期后：允许发一次share11，响应保持原分享参数", async (t) => {
  const startMs = localMs(2026, 12, 29, 5, 0, 0);
  setupRuntime(t, startMs);
  const state = createAutomationState();
  const ws = acceptingRequest();
  const syncValue = { videoDouble: { eTime: new Date(startMs - 1000).toISOString() } };
  const logs = await captureLogs(() => claimConfiguredVideoShares(ws, "token", 248, {
    videoRewardSettings: DOUBLE_GOLD_ONLY,
    syncValue,
  }, state));
  assert.equal(ws.calls.length, 1, "已到期应恢复正常续期");
  assert.equal(ws.calls[0].iface, "gs.usr.share");
  assert.deepEqual(ws.calls[0].args, { shareId: 11, ext: { opType: 1 } });
  assert.equal(logs.some((entry) => entry.step === "videoShareClaim" && entry.shareId === 11 && entry.ok === true), true);
  assert.equal(logs.some((entry) => entry.step === "videoShareDoubleGoldSkipped"), false);
});

test("unknown状态仍有界：失败只打一次，10分钟冷却内零请求，冷却后才允许下一次", async (t) => {
  const startMs = localMs(2026, 12, 29, 12, 0, 0);
  const runtime = setupRuntime(t, startMs);
  const state = createAutomationState();
  const ws = rejectingRequest('{"code":"$dataErr","msg":"数据有误","args":[]}');
  const options = { videoRewardSettings: DOUBLE_GOLD_ONLY, syncValue: undefined };
  const logs1 = await captureLogs(() => claimConfiguredVideoShares(ws, "token", 301, options, state));
  assert.equal(ws.calls.length, 1, "未知buff状态不能永久不续，允许一次首探");
  assert.equal(logs1.some((entry) => entry.step === "videoShareClaimFailed" && entry.shareId === 11), true);
  const until = state.videoShareClaimCooldownUntil.get(11);
  assert.equal(until, startMs + 10 * 60 * 1000, "unknown失败仍归600000ms冷却");
  runtime.nowMs += 61_000;
  const logs2 = await captureLogs(() => claimConfiguredVideoShares(ws, "token", 302, options, state));
  assert.equal(ws.calls.length, 1, "超过60秒最小间隔但仍在冷却：不发");
  assert.equal(logs2.some((entry) => entry.step === "videoShareCooldownSkip" && entry.shareId === 11), true);
  runtime.nowMs = until + 1;
  await captureLogs(() => claimConfiguredVideoShares(ws, "token", 303, options, state));
  assert.equal(ws.calls.length, 2, "冷却解除后最多再试一次，不能每轮无限重撞");
  assert.ok(state.videoShareClaimCooldownUntil.get(11) > until, "再次失败重新进入600秒冷却");
});
