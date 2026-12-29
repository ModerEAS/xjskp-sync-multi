// 同日本地日重启/部分 shareTot 回包回退后的额度护栏回归（离线、桩请求，不连网）。
// 先红后绿：work/video-share-usage-ledger.mjs 与 shareTot 专并尚不存在时本文件会失败。
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { createAutomationState } from "./automation-state.mjs";
import { cShareRowsCache } from "./automation-config-cache.mjs";
import { mergeGameSync } from "./garden-state.mjs";
import { getConfirmedShareUsage, isShareQuotaExhausted, mergeShareTot, parseShareTot, readShareDailyLimit } from "./share-quota.mjs";
import { claimConfiguredVideoShares, claimVideoShareWithThrottle } from "./video-share-line.mjs";

const ROWS = [
  { id: 9, limit: 6, limitType: 1 },
  { id: 10, limit: 2, limitType: 1 },
  { id: 11, limit: 999, limitType: 1 },
  { id: 13, limit: 3, limitType: 1 },
  { id: 14, limit: 1, limitType: 1 },
];
const CACHE_KEY = "__share-usage-restart-test-cache__";
const ENV_KEYS = ["STATIC_CONFIG_PATH", "AUTO_CLAIM_SHARE_INTERVAL_MS", "AUTO_CLAIM_VIDEO_SHARE", "AUTO_CLAIM_SHARE_IDS", "AUTO_CLAIM_SHARE_EXT_ID", "VIDEO_SHARE_CONFIRMED_USAGE_DIR", "PROFILE_SETTINGS_PATH", "PROFILE_ID"];
const PEARL_ONLY = { resolved: {}, enabled: { claimPearlVideoReward: true } };
const WHEEL_ONLY = { resolved: {}, enabled: { claimWaterwheelVideoReward: true } };
const PEARL_AND_WHEEL = { resolved: {}, enabled: { claimPearlVideoReward: true, claimWaterwheelVideoReward: true } };

function localMs(y, m, d, h, min, s) { return new Date(y, m - 1, d, h, min, s, 0).getTime(); }

function acceptingRequest() {
  const calls = [];
  return {
    calls,
    async request(iface, args) {
      calls.push({ iface, args });
      return { v: { value: {} }, d: null, m: null };
    },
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
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "share-usage-restart-"));
  const usageDir = path.join(root, "usage");
  const runtime = { nowMs: startMs, root, usageDir };
  Date.now = () => runtime.nowMs;
  process.env.STATIC_CONFIG_PATH = CACHE_KEY;
  process.env.AUTO_CLAIM_SHARE_INTERVAL_MS = "60000";
  process.env.VIDEO_SHARE_CONFIRMED_USAGE_DIR = usageDir;
  delete process.env.AUTO_CLAIM_VIDEO_SHARE;
  delete process.env.AUTO_CLAIM_SHARE_IDS;
  delete process.env.AUTO_CLAIM_SHARE_EXT_ID;
  delete process.env.PROFILE_SETTINGS_PATH;
  delete process.env.PROFILE_ID;
  cShareRowsCache.set(CACHE_KEY, ROWS);
  t.after(() => {
    Date.now = savedNow;
    for (const [key, value] of savedEnv) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    cShareRowsCache.delete(CACHE_KEY);
    fs.rmSync(root, { recursive: true, force: true });
  });
  return runtime;
}

async function captureLogs(fn) {
  const logs = [];
  const original = console.log;
  console.log = (...args) => {
    for (const arg of args) {
      try { logs.push(JSON.parse(arg)); } catch { /* 只收 JSON 事件 */ }
    }
  };
  try { await fn(); } finally { console.log = original; }
  return logs;
}

function persistedUsage(runtime, shareId) {
  return JSON.parse(fs.readFileSync(path.join(runtime.usageDir, `share-${shareId}.json`), "utf8"));
}

test("同日重启：前两次成功已落盘，新 state 的 share10 第三次 0 请求；跨本地日恢复可领", async (t) => {
  const runtime = setupRuntime(t, localMs(2026, 12, 29, 0, 44, 0));
  const first = createAutomationState();
  const ws1 = acceptingRequest();
  const options = { videoRewardSettings: PEARL_ONLY, syncValue: undefined };
  await captureLogs(() => claimConfiguredVideoShares(ws1, "token", 1, options, first));
  assert.equal(ws1.calls.length, 1);
  runtime.nowMs += 61_000;
  await captureLogs(() => claimConfiguredVideoShares(ws1, "token", 2, options, first));
  assert.equal(ws1.calls.length, 2, "前两次由服务端明确接受");
  const saved = persistedUsage(runtime, 10);
  assert.deepEqual([saved.shareId, saved.confirmedCount, saved.pending], [10, 2, false], "成功确认必须在发后即落盘，且不带空 attempt");
  assert.equal(saved.dayStartMs, localMs(2026, 12, 29, 0, 0, 0));

  const restarted = createAutomationState();
  const ws2 = acceptingRequest();
  runtime.nowMs += 61_000;
  const logs = await captureLogs(() => claimConfiguredVideoShares(ws2, "token", 3, options, restarted));
  assert.equal(ws2.calls.length, 0, "重启后必须从持久账本恢复已确认 2 次，不能发出第3次");
  assert.equal(getConfirmedShareUsage(restarted.videoShareConfirmedUsage, 10, runtime.nowMs), 2);
  const blocked = logs.find((o) => o.step === "videoShareQuotaExhausted" && o.shareId === 10);
  assert.ok(blocked);
  assert.deepEqual([blocked.usedCount, blocked.usedSource, blocked.confirmedUsedCount], [2, "confirmed-success", 2]);

  runtime.nowMs = localMs(2026, 12, 30, 0, 0, 2);
  const ws3 = acceptingRequest();
  await captureLogs(() => claimConfiguredVideoShares(ws3, "token", 4, options, restarted));
  assert.equal(ws3.calls.length, 1, "跨本地日后旧日确认数不计入，新日第一次可领");
  const nextDaySaved = persistedUsage(runtime, 10);
  assert.deepEqual([nextDaySaved.dayStartMs, nextDaySaved.confirmedCount], [localMs(2026, 12, 30, 0, 0, 0), 1]);
  assert.equal(getConfirmedShareUsage(restarted.videoShareConfirmedUsage, 10, new Date(2026, 11, 29, 12).getTime()), 2, "旧日历史值不改写");
});

test("shareTot 专并：别的 share、空回包、稀疏字段、同日更小计数都不让 share10 用量倒退", () => {
  const today = localMs(2026, 12, 29, 0, 0, 0);
  const at = localMs(2026, 12, 29, 12, 0, 0);
  const base = { shareTot: { map: {
    9: { tmpId: 9, shareCnt: 2, recvCnt: 1, uTime: today },
    10: { tmpId: 10, shareCnt: 2, recvCnt: 2, uTime: today },
  } } };
  const original = JSON.stringify(base);
  const variants = [
    { shareTot: {} },
    { shareTot: { map: {} } },
    { shareTot: { map: { 5: { tmpId: 5, shareCnt: 1, recvCnt: 1, uTime: today } } } },
    { shareTot: { map: { 10: { tmpId: 10, shareCnt: 1, recvCnt: 1, uTime: today } } } },
    { shareTot: { map: { 10: { tmpId: 10, uTime: today } } } },
  ];
  for (const update of variants) {
    const merged = mergeGameSync(base, update);
    const parsed = parseShareTot(merged.shareTot);
    assert.equal(parsed.byShareId.get(10)?.recvCnt, 2, "share10 recvCnt 不得被部分/更小回包替换");
    assert.equal(parsed.byShareId.get(10)?.shareCnt, 2, "share10 shareCnt 不得倒退");
    assert.equal(parsed.byShareId.get(9)?.recvCnt, 1, "无关 share9 记录必须保留");
    const quota = isShareQuotaExhausted(10, { shareTot: parsed, limitInfo: readShareDailyLimit(10, { configRows: ROWS }), nowMs: at, confirmedUsage: new Map() });
    assert.deepEqual([quota.exhausted, quota.usedCount, quota.reason], [true, 2, "quota-exhausted"], "即使确认表为空，快照也不能被回退到可发状态");
  }
  assert.equal(JSON.stringify(base), original, "专并不得原地修改 base");

  const unknownBase = { shareTot: { map: { 10: { tmpId: 10, recvCnt: 2 } } } };
  const unknownMerged = mergeGameSync(unknownBase, { shareTot: { map: { 10: { tmpId: 10, recvCnt: 1 } } } });
  assert.equal(parseShareTot(unknownMerged.shareTot).byShareId.get(10)?.recvCnt, 2, "时间未知时也不倒退计数");

  const yesterday = localMs(2026, 12, 28, 12, 0, 0);
  const todayRec = { tmpId: 10, shareCnt: 1, recvCnt: 1, uTime: today };
  const newDayBase = { shareTot: { map: { 10: { tmpId: 10, shareCnt: 2, recvCnt: 2, uTime: yesterday } } } };
  const newDay = mergeGameSync(newDayBase, { shareTot: { map: { 10: todayRec } } });
  const newDayParsed = parseShareTot(newDay.shareTot);
  assert.deepEqual([newDayParsed.byShareId.get(10).recvCnt, newDayParsed.byShareId.get(10).shareCnt], [1, 1], "明确跨日时按新日回包重置，不沿用昨日 2 次");
  const nextQuota = isShareQuotaExhausted(10, { shareTot: newDayParsed, limitInfo: readShareDailyLimit(10, { configRows: ROWS }), nowMs: at, confirmedUsage: new Map() });
  assert.deepEqual([nextQuota.exhausted, nextQuota.usedCount, nextQuota.crossDayReset], [false, 1, false]);

  const staleUpdate = mergeGameSync({ shareTot: { map: { 10: todayRec } } }, { shareTot: { map: { 10: { tmpId: 10, shareCnt: 2, recvCnt: 2, uTime: yesterday } } } });
  assert.equal(parseShareTot(staleUpdate.shareTot).byShareId.get(10).recvCnt, 1, "较旧日期的迟到回包不得抬高/回退今日计数");
  assert.deepEqual(mergeGameSync({}, { shareTot: {} }).shareTot, {}, "无旧 shareTot 时空回包仍保留原形状");
  const flat = mergeShareTot({ 10: { tmpId: 10, recvCnt: 2, shareCnt: 2, uTime: today } }, { 10: { tmpId: 10, recvCnt: 1, uTime: today } });
  assert.equal(parseShareTot(flat).byShareId.get(10).recvCnt, 2, "扁平数字键容器同样不倒退");
});

test("损坏的 share10 账本只停 share10，share9 仍可正常发；share10 重启后仍停", async (t) => {
  const runtime = setupRuntime(t, localMs(2026, 12, 29, 12, 0, 0));
  fs.mkdirSync(runtime.usageDir, { recursive: true });
  fs.writeFileSync(path.join(runtime.usageDir, "share-10.json"), "{broken", "utf8");
  const state = createAutomationState();
  const ws = acceptingRequest();
  const logs = await captureLogs(() => claimConfiguredVideoShares(ws, "token", 1, { videoRewardSettings: PEARL_AND_WHEEL, syncValue: undefined }, state));
  assert.equal(ws.calls.length, 1, "坏账本只能拦对应 shareId，不能把 share9 一起停掉");
  assert.equal(ws.calls[0].args.shareId, 9);
  const block = logs.find((o) => o.step === "videoShareConfirmedUsageBlocked" && o.shareId === 10);
  assert.ok(block);
  assert.equal(block.reason, "ledger-invalid");

  runtime.nowMs += 61_000;
  const restarted = createAutomationState();
  const ws2 = acceptingRequest();
  await captureLogs(() => claimConfiguredVideoShares(ws2, "token", 2, { videoRewardSettings: PEARL_ONLY, syncValue: undefined }, restarted));
  assert.equal(ws2.calls.length, 0, "坏账本跨进程仍 fail-closed，不重发 share10");
});

test("发请求前落盘失败：share10 0 请求、不产生成功计数，share9 不受影响", async (t) => {
  const runtime = setupRuntime(t, localMs(2026, 12, 29, 12, 0, 0));
  const originalWrite = fs.writeFileSync;
  fs.writeFileSync = function patchedWrite(file, ...rest) {
    if (String(file).includes("share-10.json")) { const error = new Error("disk full"); error.code = "ENOSPC"; throw error; }
    return originalWrite.call(this, file, ...rest);
  };
  t.after(() => { fs.writeFileSync = originalWrite; });
  const state = createAutomationState();
  const ws = acceptingRequest();
  const logs = await captureLogs(() => claimConfiguredVideoShares(ws, "token", 1, { videoRewardSettings: PEARL_AND_WHEEL, syncValue: undefined }, state));
  assert.equal(ws.calls.length, 1, "同一轮已有的允许目标里只有 share9 可发");
  assert.equal(ws.calls[0].args.shareId, 9);
  const block = logs.find((o) => o.step === "videoShareConfirmedUsageBlocked" && o.shareId === 10);
  assert.ok(block);
  assert.equal(block.reason, "ledger-write-failed");
  assert.equal(getConfirmedShareUsage(state.videoShareConfirmedUsage, 10, runtime.nowMs), 0, "落盘失败不能记成功");
});

test("成功后确认落盘失败：成功回显仍正常、不发失败冷却；同进程停发，重启凭 pending 不重发", async (t) => {
  const runtime = setupRuntime(t, localMs(2026, 12, 29, 12, 0, 0));
  const originalWrite = fs.writeFileSync;
  let share10Writes = 0;
  fs.writeFileSync = function patchedWrite(file, ...rest) {
    if (String(file).includes("share-10.json")) {
      share10Writes += 1;
      if (share10Writes >= 2) { const error = new Error("disk full"); error.code = "ENOSPC"; throw error; }
    }
    return originalWrite.call(this, file, ...rest);
  };
  t.after(() => { fs.writeFileSync = originalWrite; });
  const state = createAutomationState();
  const ws = acceptingRequest();
  const result = await claimVideoShareWithThrottle(ws, "token", 10, 1, state, {}, { clock: () => runtime.nowMs });
  assert.equal(ws.calls.length, 1);
  assert.equal(result.ok, true);
  assert.equal(result.failure, null, "正常成功回显不能因确认落盘失败被当成失败");
  assert.equal(result.values.length, 1);
  assert.equal(getConfirmedShareUsage(state.videoShareConfirmedUsage, 10, runtime.nowMs), 1, "内存仍计本次已确认成功");
  assert.equal(state.videoShareClaimCooldownUntil.get(10), undefined, "不回写失败冷却");
  assert.deepEqual([persistedUsage(runtime, 10).pending, persistedUsage(runtime, 10).confirmedCount], [true, 0], "成功落盘失败后磁盘保留发前 pending，旧确认数不改");

  runtime.nowMs += 61_000;
  const ws2 = acceptingRequest();
  const logs = await captureLogs(() => claimVideoShareWithThrottle(ws2, "token", 10, 2, state, {}, { clock: () => runtime.nowMs }));
  assert.equal(ws2.calls.length, 0, "同进程后续必须停发该 shareId");
  assert.equal(logs.some((o) => o.step === "videoShareConfirmedUsageBlocked" && o.shareId === 10 && o.reason === "ledger-write-failed"), true);

  const restarted = createAutomationState();
  const ws3 = acceptingRequest();
  const logs3 = await captureLogs(() => claimVideoShareWithThrottle(ws3, "token", 10, 3, restarted, {}, { clock: () => runtime.nowMs }));
  assert.equal(ws3.calls.length, 0, "重启后磁盘仍为 pending，宁可漏一次绝不重发");
  assert.equal(logs3.some((o) => o.step === "videoShareConfirmedUsageBlocked" && o.shareId === 10 && o.reason === "pending-attempt"), true);
});

test("失败/未知应答不记确认成功，也不落成功数；新进程仍可按原语义继续", async (t) => {
  const runtime = setupRuntime(t, localMs(2026, 12, 29, 12, 0, 0));
  const state = createAutomationState();
  const reject = rejectingRequest('{"code":"weird","args":[]}');
  const failed = await claimVideoShareWithThrottle(reject, "token", 10, 1, state, {}, { clock: () => runtime.nowMs });
  assert.equal(reject.calls.length, 1);
  assert.ok(failed.failure);
  assert.equal(state.videoShareConfirmedUsage.size, 0, "失败/未知不增加确认计数");
  assert.deepEqual([persistedUsage(runtime, 10).pending, persistedUsage(runtime, 10).confirmedCount], [false, 0]);
  runtime.nowMs += 11 * 60 * 1000;
  const fresh = createAutomationState();
  const ws = acceptingRequest();
  await claimVideoShareWithThrottle(ws, "token", 10, 2, fresh, {}, { clock: () => runtime.nowMs });
  assert.equal(ws.calls.length, 1, "失败不落成功数，10 分钟冷却后新进程可继续");
  assert.equal(persistedUsage(runtime, 10).confirmedCount, 1);
});

test("多 shareId 通用：share9 六次成功落盘，新 state 第7次 0 请求（A/A+共用入口）", async (t) => {
  const runtime = setupRuntime(t, localMs(2026, 12, 29, 12, 0, 0));
  const state = createAutomationState();
  const ws = acceptingRequest();
  for (let i = 0; i < 6; i += 1) {
    runtime.nowMs += 61_000;
    const r = await claimVideoShareWithThrottle(ws, "token", 9, i + 1, state, { bucketNo: i + 1 }, { clock: () => runtime.nowMs });
    assert.equal(r.ok, true);
  }
  assert.equal(ws.calls.length, 6);
  assert.equal(persistedUsage(runtime, 9).confirmedCount, 6);
  const restarted = createAutomationState();
  const ws2 = acceptingRequest();
  runtime.nowMs += 61_000;
  const logs = await captureLogs(() => claimVideoShareWithThrottle(ws2, "token", 9, 7, restarted, {}, { clock: () => runtime.nowMs }));
  assert.equal(ws2.calls.length, 0, "share9 达到 limit=6 后重启也不得发第7次");
  assert.equal(getConfirmedShareUsage(restarted.videoShareConfirmedUsage, 9, runtime.nowMs), 6);
  assert.equal(logs.some((o) => o.step === "videoShareQuotaExhausted" && o.shareId === 9 && o.usedSource === "confirmed-success"), true);
});
