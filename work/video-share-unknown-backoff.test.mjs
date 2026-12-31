// r100 离线回归：仅结构化未知码的按 shareId 递增有界退避与持久化；不发真实请求。
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { createAutomationState } from "./automation-state.mjs";
import { claimFreeGiftbagsOnce } from "./free-giftbag-line.mjs";
import { SHARE_IFACE, SHOP_GIFTBAG_IFACES } from "./video-reward-interfaces.mjs";
import {
  VIDEO_SHARE_UNKNOWN_BACKOFF_DELAYS_MS,
  VIDEO_SHARE_UNKNOWN_BACKOFF_ENV_KEY,
  advanceUnknownShareBackoff,
  extractStructuredUnknownShareCode,
  resolveVideoShareUnknownBackoffDir,
} from "./video-share-unknown-backoff.mjs";
import { classifyVideoShareFailure, claimVideoShareWithThrottle } from "./video-share-line.mjs";

const BASE = Date.parse("2026-12-08T20:00:00+08:00");
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const failure = (code = 5201) => new Error(`share reward claim failed: {"code":${code},"args":[]}`);
const accepting = () => ({ v: { value: {} }, d: null, m: null });

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "r100-backoff-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function makeClock(start = BASE) {
  let now = start;
  const clock = () => now;
  clock.set = (value) => { now = value; };
  return clock;
}
function stub(handler) {
  const calls = [];
  return { calls, async request(iface, args) { calls.push({ iface, args }); return handler(calls.length); } };
}
const reject5201 = () => stub(() => { throw failure(5201); });
const accept = () => stub(() => accepting());

function confirmedTotal(state) {
  return [...state.videoShareConfirmedUsage.values()].reduce((sum, value) => sum + value, 0);
}
function payload(dir, shareId) {
  return JSON.parse(fs.readFileSync(path.join(dir, `share-${shareId}.json`), "utf8"));
}

const GIFT_ENTER = {
  uid: 1, dRecord: { 1: 0 }, wRecord: {}, mRecord: {}, tRecord: {}, buyTimeRecord: {},
  rTime: "2026-12-08 00:00:00", uTime: "2026-12-08 20:00:00", cTime: "2026-12-01 00:00:00",
};
const GIFT_SHARE_ROWS = [{ id: 8, limit: 20, limitType: 1 }];
const GIFT_ROWS = [{
  type: 1, name: "合成免费礼包", icon: "1", items: [[1, 5]], shareId: 8,
  dLimit: ["4"], cd: 7200, sort: 1, id: 1,
}];
function giftStub(mode = { failCode: 5201 }) {
  const calls = [];
  return {
    calls,
    mode,
    requestSync(_ws, _token, iface, args) {
      calls.push({ iface, args });
      if (iface === SHOP_GIFTBAG_IFACES.enter) return { value: GIFT_ENTER };
      if (iface !== SHARE_IFACE) throw new Error("unexpected iface");
      if (mode.success) return { value: { synthetic: true } };
      if (mode.raw) throw new Error(`free giftbag claim failed: ${mode.raw}`);
      throw new Error(`free giftbag claim failed: {"code":${mode.failCode ?? 5201},"args":[]}`);
    },
  };
}
function giftOptions(dir, clock, requestSync, overrides = {}) {
  return {
    env: {}, clock, requestSync, unknownBackoffDir: dir,
    videoRewardSettings: { resolved: {}, enabled: { claimShopGiftbagYuanbaoVideo: true, claimShopGiftbagWaterVideo: false } },
    shareConfigRows: GIFT_SHARE_ROWS, shopGiftbagConfigRows: GIFT_ROWS, ...overrides,
  };
}
const giftShareCalls = (stubObject) => stubObject.calls.filter((call) => call.iface === SHARE_IFACE);
const giftEnterCalls = (stubObject) => stubObject.calls.filter((call) => call.iface === SHOP_GIFTBAG_IFACES.enter);

test("只从结构化错误文本提取未知码，调度为10分钟→1h→6h→24h封顶且换码重置", (t) => {
  assert.deepEqual(VIDEO_SHARE_UNKNOWN_BACKOFF_DELAYS_MS, [10 * MINUTE, HOUR, 6 * HOUR, DAY]);
  assert.equal(extractStructuredUnknownShareCode(failure(5201)), "5201");
  assert.equal(extractStructuredUnknownShareCode(new Error('share reward claim failed: {"code":"5201","args":[]}')), "5201");
  for (const raw of ["socket hang up", "unknown plain text 5201", '{"code":"waterwheel_tips10"}', '{"code":-1}', '{"code":5201.5}', '{"args":[]}']) {
    assert.equal(extractStructuredUnknownShareCode(new Error(raw)), null, raw);
  }
  const classified = classifyVideoShareFailure(failure(5201), BASE);
  assert.equal(classified.kind, "unknown");
  assert.equal(classified.cooldownMs, 10 * MINUTE, "分类器首次仍保留原10分钟");
  assert.equal(classified.unknownCode, "5201");
  let record = advanceUnknownShareBackoff(undefined, "5201", BASE);
  assert.deepEqual({ count: record.count, cooldownMs: record.untilMs - BASE }, { count: 1, cooldownMs: 10 * MINUTE });
  for (const [count, cooldownMs] of [[2, HOUR], [3, 6 * HOUR], [4, DAY], [5, DAY]]) {
    record = advanceUnknownShareBackoff(record, "5201", BASE + count * MINUTE);
    assert.equal(record.count, count);
    assert.equal(record.untilMs - (BASE + count * MINUTE), cooldownMs);
  }
  const changed = advanceUnknownShareBackoff(record, "5301", BASE + DAY);
  assert.equal(changed.count, 1);
  assert.equal(changed.code, "5301");
  assert.equal(changed.untilMs - (BASE + DAY), 10 * MINUTE);
  const root = tempDir(t);
  const settingsPath = path.join(root, "runtime", "settings", "synthetic-worker.json");
  assert.equal(
    resolveVideoShareUnknownBackoffDir({ env: { PROFILE_SETTINGS_PATH: settingsPath, PROFILE_ID: "synthetic-worker" } }),
    path.join(root, "runtime", "system", "video-share-unknown-backoff", "synthetic-worker"),
  );
  const override = path.join(root, "override-dir");
  assert.equal(resolveVideoShareUnknownBackoffDir({ env: { [VIDEO_SHARE_UNKNOWN_BACKOFF_ENV_KEY]: override } }), path.resolve(override));
  assert.equal(resolveVideoShareUnknownBackoffDir({ env: {} }), null, "没有profile/覆盖时仅内存，不写default");
});

test("share11/14 实走节流：首次5201仍10分钟，之后同码递增且新进程继承，成功清除后可重新从首次开始", async (t) => {
  const dir = tempDir(t);
  for (const shareId of [11, 14]) {
    const file = path.join(dir, `share-${shareId}.json`);
    const clock = makeClock();
    const stub1 = reject5201();
    const state1 = createAutomationState();
    const first = await claimVideoShareWithThrottle(stub1, "token", shareId, 1, state1, {}, { clock, unknownBackoffDir: dir, env: {} });
    assert.equal(stub1.calls.length, 1, `${shareId} 首次只发一次`);
    assert.ok(first.failure instanceof Error);
    assert.equal(state1.videoShareClaimCooldownUntil.get(shareId), BASE + 10 * MINUTE);
    assert.deepEqual(state1.videoShareUnknownBackoff.get(shareId), { code: "5201", count: 1, untilMs: BASE + 10 * MINUTE });
    assert.deepEqual(payload(dir, shareId), { version: 1, shareId, code: "5201", count: 1, untilMs: BASE + 10 * MINUTE });
    assert.equal(fs.readFileSync(file, "utf8").includes("share reward claim failed"), false, "账本不存原文");
    assert.equal(confirmedTotal(state1), 0, "5201 绝不计成功额度");

    clock.set(BASE + 10 * MINUTE - 1);
    const before = reject5201();
    const early = await claimVideoShareWithThrottle(before, "token", shareId, 2, createAutomationState(), {}, { clock, unknownBackoffDir: dir, env: {} });
    assert.equal(before.calls.length, 0, `${shareId} 新进程在持久冷却内也零请求`);
    assert.equal(early.skipped, true);
    assert.equal(early.cooldown, true);
    assert.equal(early.cooldownUntil, BASE + 10 * MINUTE);

    const expected = [[10 * MINUTE, 2, HOUR], [10 * MINUTE + HOUR, 3, 6 * HOUR], [10 * MINUTE + HOUR + 6 * HOUR, 4, DAY], [10 * MINUTE + HOUR + 6 * HOUR + DAY, 5, DAY]];
    for (const [offset, count, delay] of expected) {
      const at = BASE + offset;
      clock.set(at);
      const again = reject5201();
      const state = createAutomationState();
      await claimVideoShareWithThrottle(again, "token", shareId, 10 + count, state, {}, { clock, unknownBackoffDir: dir, env: {} });
      assert.equal(again.calls.length, 1, `${shareId} 第${count}次到点只放行一次`);
      assert.deepEqual(state.videoShareUnknownBackoff.get(shareId), { code: "5201", count, untilMs: at + delay });
      assert.deepEqual(payload(dir, shareId), { version: 1, shareId, code: "5201", count, untilMs: at + delay });
      assert.equal(confirmedTotal(state), 0);
      if (count === 5) {
        clock.set(at + delay);
        const recovered = accept();
        const recoveredState = createAutomationState();
        const ok = await claimVideoShareWithThrottle(recovered, "token", shareId, 30, recoveredState, {}, { clock, unknownBackoffDir: dir, env: {} });
        assert.equal(recovered.calls.length, 1, "封顶24h后仍保留恢复尝试");
        assert.equal(ok.ok, true);
        assert.equal(ok.values.length, 1);
        assert.equal(recoveredState.videoShareUnknownBackoff.has(shareId), false, "成功才清连续次数");
        assert.equal(fs.existsSync(file), false, "成功清除持久退避");
        clock.set(at + delay + MINUTE);
        const freshFail = reject5201();
        const freshState = createAutomationState();
        await claimVideoShareWithThrottle(freshFail, "token", shareId, 31, freshState, {}, { clock, unknownBackoffDir: dir, env: {} });
        assert.equal(freshState.videoShareUnknownBackoff.get(shareId).count, 1, "成功后再遇5201从首次重新计");
      }
    }
  }
});

test("share13 同一invocation首档5201后不再发第二ext，只计一次且冷却内零请求", async (t) => {
  const dir = tempDir(t);
  const clock = makeClock();
  const firstStub = reject5201();
  const state1 = createAutomationState();
  const first = await claimVideoShareWithThrottle(firstStub, "token", 13, 1, state1, {}, { clock, unknownBackoffDir: dir, env: {} });
  assert.equal(firstStub.calls.length, 1, "首档5201已拿到冷却依据，不得再发id1");
  assert.deepEqual(firstStub.calls.map((call) => call.args), [{ shareId: 13, ext: { opType: 1, id: 0 } }]);
  assert.ok(first.failure instanceof Error, "5201 仍是失败事实，不能当成功");
  assert.deepEqual(state1.videoShareUnknownBackoff.get(13), { code: "5201", count: 1, untilMs: BASE + 10 * MINUTE });
  assert.deepEqual(payload(dir, 13), { version: 1, shareId: 13, code: "5201", count: 1, untilMs: BASE + 10 * MINUTE });
  assert.equal(confirmedTotal(state1), 0);

  clock.set(BASE + 2 * MINUTE);
  const early = reject5201();
  const earlyResult = await claimVideoShareWithThrottle(early, "token", 13, 2, state1, {}, { clock, unknownBackoffDir: dir, env: {} });
  assert.equal(early.calls.length, 0, "冷却内后续同shareId调用零请求（已过60秒最小间隔仍挡住）");
  assert.equal(earlyResult.skipped, true);
  assert.equal(earlyResult.cooldown, true);
  assert.equal(state1.videoShareUnknownBackoff.get(13).count, 1, "被挡下的调用不得增加连续次数");

  clock.set(BASE + 10 * MINUTE);
  const secondStub = reject5201();
  const state2 = createAutomationState();
  await claimVideoShareWithThrottle(secondStub, "token", 13, 3, state2, {}, { clock, unknownBackoffDir: dir, env: {} });
  assert.equal(secondStub.calls.length, 1, "到期恢复也只试首档一次");
  assert.deepEqual(secondStub.calls[0].args, { shareId: 13, ext: { opType: 1, id: 0 } });
  assert.deepEqual(state2.videoShareUnknownBackoff.get(13), { code: "5201", count: 2, untilMs: BASE + 10 * MINUTE + HOUR });
  const after = reject5201();
  clock.set(BASE + 10 * MINUTE + HOUR - 1);
  const skipped = await claimVideoShareWithThrottle(after, "token", 13, 4, createAutomationState(), {}, { clock, unknownBackoffDir: dir, env: {} });
  assert.equal(after.calls.length, 0);
  assert.equal(skipped.cooldown, true);
});

test("非5201的结构化未知码同样在首档后停止余下ext并只记一次", async (t) => {
  const dir = tempDir(t);
  const clock = makeClock();
  const state = createAutomationState();
  const stub5301 = stub(() => { throw failure(5301); });
  const result = await claimVideoShareWithThrottle(stub5301, "token", 13, 1, state, {}, { clock, unknownBackoffDir: dir, env: {} });
  assert.equal(stub5301.calls.length, 1, "不依赖5201这个具体数值：任意结构化未知数字码首档后都不得重撞");
  assert.deepEqual(stub5301.calls[0].args, { shareId: 13, ext: { opType: 1, id: 0 } });
  assert.ok(result.failure instanceof Error);
  assert.deepEqual(state.videoShareUnknownBackoff.get(13), { code: "5301", count: 1, untilMs: BASE + 10 * MINUTE });
  assert.deepEqual(payload(dir, 13), { version: 1, shareId: 13, code: "5301", count: 1, untilMs: BASE + 10 * MINUTE });
  assert.equal(confirmedTotal(state), 0);
});

test("不同shareId互不连带：share13首档5201后share11仍仅自身失败一次、share10仍成功一次", async (t) => {
  const dir = tempDir(t);
  const clock = makeClock();
  const state = createAutomationState();
  const s13 = reject5201();
  await claimVideoShareWithThrottle(s13, "token", 13, 1, state, {}, { clock, unknownBackoffDir: dir, env: {} });
  assert.equal(s13.calls.length, 1);
  const s11 = reject5201();
  await claimVideoShareWithThrottle(s11, "token", 11, 1, state, {}, { clock, unknownBackoffDir: dir, env: {} });
  assert.equal(s11.calls.length, 1, "share11 有自己的冷却与计数，不受 share13 影响");
  const s10 = accept();
  const r10 = await claimVideoShareWithThrottle(s10, "token", 10, 1, state, {}, { clock, unknownBackoffDir: dir, env: {} });
  assert.equal(s10.calls.length, 1, "不同 shareId 的成功路径仍可尝试");
  assert.equal(r10.ok, true);
  assert.equal(r10.values.length, 1);

  assert.deepEqual(state.videoShareUnknownBackoff.get(13), { code: "5201", count: 1, untilMs: BASE + 10 * MINUTE });
  assert.deepEqual(state.videoShareUnknownBackoff.get(11), { code: "5201", count: 1, untilMs: BASE + 10 * MINUTE });
  assert.equal(state.videoShareUnknownBackoff.has(10), false, "成功 share10 不留下退避");
  assert.equal(payload(dir, 13).count, 1);
  assert.equal(payload(dir, 11).count, 1);
  assert.equal(fs.existsSync(path.join(dir, "share-10.json")), false);
  assert.equal(confirmedTotal(state), 1, "只有 share10 的确认成功计数，13/11失败绝不增加成功额度");

  clock.set(BASE + 2 * MINUTE);
  const s13again = reject5201();
  await claimVideoShareWithThrottle(s13again, "token", 13, 2, state, {}, { clock, unknownBackoffDir: dir, env: {} });
  assert.equal(s13again.calls.length, 0);
  assert.deepEqual(state.videoShareUnknownBackoff.get(13), { code: "5201", count: 1, untilMs: BASE + 10 * MINUTE });
});

test("A 与 A+ 两入口发前共用冷却：A 路径收到5201后，同轮 A+ 越过最小间隔仍0请求", async (t) => {
  const dir = tempDir(t);
  const clock = makeClock();
  const state = createAutomationState();
  const sharedStub = reject5201();
  const a = await claimVideoShareWithThrottle(sharedStub, "token", 9, 1, state,
    { settingKey: "claimWaterwheelVideoReward", settingSource: "settings" },
    { clock, unknownBackoffDir: dir, env: {} });
  assert.equal(sharedStub.calls.length, 1, "A 路径 share9 首轮只发一次");
  assert.ok(a.failure instanceof Error);
  assert.equal(state.videoShareClaimCooldownUntil.get(9), BASE + 10 * MINUTE);
  assert.equal(state.videoShareUnknownBackoff.get(9).count, 1);

  clock.set(BASE + 2 * MINUTE); // 已越过默认60秒最小间隔，只有共享冷却能挡住
  const aplus = await claimVideoShareWithThrottle(sharedStub, "token", 9, 1, state,
    { bucketNo: 3 }, { clock, unknownBackoffDir: dir, env: {} });
  assert.equal(sharedStub.calls.length, 1, "A+ 水车领桶前入口必须查同一份冷却，不得再发同shareId请求");
  assert.equal(aplus.skipped, true);
  assert.equal(aplus.cooldown, true);
  assert.equal(aplus.cooldownUntil, BASE + 10 * MINUTE);
  assert.equal(state.videoShareUnknownBackoff.get(9).count, 1, "被挡下的 A+ 调用不增加次数");
});

test("同shareId并发第二次调用在首个请求未返回时也不发出；首个5201后不再补发第二ext", async (t) => {
  const dir = tempDir(t);
  const clock = makeClock();
  const state = createAutomationState();
  const calls = [];
  let rejectFirst;
  const pendingStub = {
    calls,
    request(iface, args) {
      calls.push({ iface, args });
      if (calls.length === 1) {
        return new Promise((_resolve, reject) => { rejectFirst = () => reject(failure(5201)); });
      }
      throw failure(5201);
    },
  };
  const pending = claimVideoShareWithThrottle(pendingStub, "token", 13, 1, state, {}, { clock, unknownBackoffDir: dir, env: {} });
  assert.equal(calls.length, 1, "首个请求已发出且尚未返回");
  const overlapping = await claimVideoShareWithThrottle(pendingStub, "token", 13, 1, state, {}, { clock, unknownBackoffDir: dir, env: {} });
  assert.equal(overlapping.skipped, true);
  assert.equal(calls.length, 1, "并发第二调用在发前就被既有占位/最小间隔挡住，未发请求");
  rejectFirst();
  const first = await pending;
  assert.equal(first.values.length, 0);
  assert.ok(first.failure instanceof Error);
  assert.equal(calls.length, 1, "首个结构化未知失败返回后，不得再补发余下ext");
  assert.deepEqual(state.videoShareUnknownBackoff.get(13), { code: "5201", count: 1, untilMs: BASE + 10 * MINUTE });
  assert.equal(confirmedTotal(state), 0);
});

test("礼包同shareId多个候选顺次调用：首店5201落共享退避后，次店发前查到同记录而零请求", async (t) => {
  const dir = path.join(tempDir(t), "backoff");
  const clock = makeClock();
  const state = createAutomationState();
  const rows = [
    { ...GIFT_ROWS[0], id: 1 },
    { ...GIFT_ROWS[0], id: 2 },
  ];
  const st = giftStub();
  await claimFreeGiftbagsOnce(null, "token", 1,
    giftOptions(dir, clock, st.requestSync, { shopGiftbagConfigRows: rows }), state);
  assert.equal(giftEnterCalls(st).length, 1);
  assert.deepEqual(giftShareCalls(st).map((call) => call.args), [{ shareId: 8, ext: { opType: 1, id: 1 } }],
    "同shareId第二家店不应在共享退避记录落盘后再发请求");
  assert.deepEqual(state.videoShareUnknownBackoff.get(8), { code: "5201", count: 1, untilMs: BASE + 2 * HOUR });
  assert.deepEqual(payload(dir, 8), { version: 1, shareId: 8, code: "5201", count: 1, untilMs: BASE + 2 * HOUR });
  assert.equal(state.freeGiftbagCache.has(2), false, "被挡的第二家店不发请求也不写自己的shop缓存");
  assert.equal(confirmedTotal(state), 0);
});

test("不同未知码重置为首次10分钟并覆盖旧账本；非结构化失败保持原10分钟且不落盘", async (t) => {
  const dir = tempDir(t);
  const clock = makeClock();
  await claimVideoShareWithThrottle(reject5201(), "token", 11, 1, createAutomationState(), {}, { clock, unknownBackoffDir: dir, env: {} });
  clock.set(BASE + 10 * MINUTE);
  const stub2 = stub(() => { throw failure(5301); });
  const state2 = createAutomationState();
  await claimVideoShareWithThrottle(stub2, "token", 11, 2, state2, {}, { clock, unknownBackoffDir: dir, env: {} });
  assert.deepEqual(state2.videoShareUnknownBackoff.get(11), { code: "5301", count: 1, untilMs: BASE + 20 * MINUTE });
  assert.deepEqual(payload(dir, 11), { version: 1, shareId: 11, code: "5301", count: 1, untilMs: BASE + 20 * MINUTE });

  const rawDir = path.join(dir, "raw");
  const rawClock = makeClock();
  const raw = stub(() => { throw new Error("socket hang up"); });
  const rawState = createAutomationState();
  await claimVideoShareWithThrottle(raw, "token", 11, 3, rawState, {}, { clock: rawClock, unknownBackoffDir: rawDir, env: {} });
  assert.equal(raw.calls.length, 1);
  assert.equal(rawState.videoShareClaimCooldownUntil.get(11), BASE + 10 * MINUTE);
  assert.equal(rawState.videoShareUnknownBackoff.has(11), false, "非结构化未知不进入增长streak");
  assert.equal(fs.existsSync(rawDir), false, "非结构化未知不创建新账本");
  rawClock.set(BASE + 10 * MINUTE);
  const rawNext = stub(() => { throw new Error("socket timeout"); });
  await claimVideoShareWithThrottle(rawNext, "token", 11, 4, createAutomationState(), {}, { clock: rawClock, unknownBackoffDir: rawDir, env: {} });
  assert.equal(rawNext.calls.length, 1, "旧语义：新state不继承非结构化unknown冷却");
  assert.equal(fs.existsSync(rawDir), false);
});

test("持久退避账本损坏时按封顶24h保守停发、不覆盖坏文件，到点保留一次恢复机会", async (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, "share-11.json");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, "{not-json");
  const clock = makeClock();
  const state = createAutomationState();
  const blocked = reject5201();
  const first = await claimVideoShareWithThrottle(blocked, "token", 11, 1, state, {}, { clock, unknownBackoffDir: dir, env: {} });
  assert.equal(blocked.calls.length, 0);
  assert.equal(first.skipped, true);
  assert.equal(first.cooldown, true);
  assert.equal(first.cooldownUntil, BASE + DAY);
  assert.equal(state.videoShareUnknownBackoff.get(11).degraded, true);
  assert.equal(state.videoShareUnknownBackoff.get(11).untilMs, BASE + DAY);
  assert.equal(fs.readFileSync(file, "utf8"), "{not-json", "坏文件不被覆盖");
  assert.equal(confirmedTotal(state), 0);
  clock.set(BASE + DAY - 1);
  const still = reject5201();
  assert.equal((await claimVideoShareWithThrottle(still, "token", 11, 2, state, {}, { clock, unknownBackoffDir: dir, env: {} })).skipped, true);
  assert.equal(still.calls.length, 0);
  clock.set(BASE + DAY);
  const recovered = accept();
  const ok = await claimVideoShareWithThrottle(recovered, "token", 11, 3, state, {}, { clock, unknownBackoffDir: dir, env: {} });
  assert.equal(recovered.calls.length, 1);
  assert.equal(ok.ok, true);
  assert.equal(fs.existsSync(file), false);
});

test("退避账本写失败时本次内存保守升到24h且带失败标记，后续重启缺失仍不掩盖", async (t) => {
  const root = tempDir(t);
  const blocker = path.join(root, "not-a-directory");
  fs.writeFileSync(blocker, "x");
  const badDir = path.join(blocker, "backoff");
  const clock = makeClock();
  const state = createAutomationState();
  state.videoShareUnknownBackoff.set(11, { code: "5201", count: 1, untilMs: BASE });
  const stub1 = reject5201();
  await claimVideoShareWithThrottle(stub1, "token", 11, 1, state, {}, { clock, unknownBackoffDir: badDir, env: {} });
  assert.equal(stub1.calls.length, 1);
  assert.deepEqual(state.videoShareUnknownBackoff.get(11), { code: "5201", count: 4, untilMs: BASE + DAY, persistenceFailed: true });
  assert.equal(state.videoShareClaimCooldownUntil.get(11), BASE + DAY);
  assert.equal(confirmedTotal(state), 0);
  clock.set(BASE + DAY - 1);
  const denied = reject5201();
  assert.equal((await claimVideoShareWithThrottle(denied, "token", 11, 2, state, {}, { clock, unknownBackoffDir: badDir, env: {} })).skipped, true);
  assert.equal(denied.calls.length, 0);
  assert.equal(fs.existsSync(badDir), false);
});

test("礼包8实走失败：现有shop冷却作下限并持久，活跃未知退避连enter也跳过，到点恢复探测", async (t) => {
  const dir = path.join(tempDir(t), "backoff");
  const clock = makeClock();
  const state1 = createAutomationState();
  const stub1 = giftStub();
  await claimFreeGiftbagsOnce(null, "token", 1, giftOptions(dir, clock, stub1.requestSync), state1);
  assert.equal(giftShareCalls(stub1).length, 1, "礼包8真实claim路径发出一次gs.usr.share");
  assert.equal(giftEnterCalls(stub1).length, 1);
  assert.equal(giftShareCalls(stub1)[0].args.shareId, 8);
  const firstUntil = BASE + 2 * HOUR;
  assert.deepEqual(state1.videoShareUnknownBackoff.get(8), { code: "5201", count: 1, untilMs: firstUntil });
  assert.deepEqual(payload(dir, 8), { version: 1, shareId: 8, code: "5201", count: 1, untilMs: firstUntil });
  assert.equal(confirmedTotal(state1), 0, "礼包5201不计确认成功额度");
  assert.equal(state1.freeGiftbagCache.get(1).lastAt, BASE);

  clock.set(BASE + 10 * MINUTE);
  const stubSame = giftStub();
  await claimFreeGiftbagsOnce(null, "token", 2, giftOptions(dir, clock, stubSame.requestSync), state1);
  assert.equal(giftShareCalls(stubSame).length, 0, "同进程旧shop缓存仍阻止重撞");
  assert.equal(giftEnterCalls(stubSame).length, 0, "新持久未知退避未到期时连enter也不发");

  const stubRestart = giftStub();
  await claimFreeGiftbagsOnce(null, "token", 3, giftOptions(dir, clock, stubRestart.requestSync), createAutomationState());
  assert.equal(giftShareCalls(stubRestart).length, 0, "模拟重启的新state被持久退避拦截");
  assert.equal(giftEnterCalls(stubRestart).length, 0, "重启后活跃退避同样在enter前跳过");

  clock.set(firstUntil);
  const stub2 = giftStub();
  const state2 = createAutomationState();
  await claimFreeGiftbagsOnce(null, "token", 4, giftOptions(dir, clock, stub2.requestSync), state2);
  assert.equal(giftEnterCalls(stub2).length, 1, "退避到期恢复一次enter探测");
  assert.equal(giftShareCalls(stub2).length, 1, "到点允许恢复尝试");
  assert.deepEqual(state2.videoShareUnknownBackoff.get(8), { code: "5201", count: 2, untilMs: firstUntil + 2 * HOUR }, "第二次count增长，原shop cd仍为下限");
  assert.equal(confirmedTotal(state2), 0);
  const thirdAt = firstUntil + 2 * HOUR + MINUTE;
  clock.set(thirdAt);
  const stub3 = giftStub();
  const state3 = createAutomationState();
  await claimFreeGiftbagsOnce(null, "token", 5, giftOptions(dir, clock, stub3.requestSync), state3);
  assert.equal(giftShareCalls(stub3).length, 1);
  assert.deepEqual(state3.videoShareUnknownBackoff.get(8), { code: "5201", count: 3, untilMs: thirdAt + 6 * HOUR }, "第三次起超过原2h shop cd，明显增长到6h");
  const fourthAt = thirdAt + 6 * HOUR + MINUTE;
  clock.set(fourthAt);
  const stub4 = giftStub();
  const state4 = createAutomationState();
  await claimFreeGiftbagsOnce(null, "token", 6, giftOptions(dir, clock, stub4.requestSync), state4);
  assert.equal(giftShareCalls(stub4).length, 1);
  assert.deepEqual(state4.videoShareUnknownBackoff.get(8), { code: "5201", count: 4, untilMs: fourthAt + DAY });
});

test("礼包8的未知码变新重置为首次；成功领取才清共享streak和持久账本", async (t) => {
  const dir = path.join(tempDir(t), "backoff");
  const clock = makeClock();
  const state1 = createAutomationState();
  const fail1 = giftStub();
  await claimFreeGiftbagsOnce(null, "token", 1, giftOptions(dir, clock, fail1.requestSync), state1);
  clock.set(BASE + 2 * HOUR);
  const failOther = giftStub({ failCode: 5301 });
  const state2 = createAutomationState();
  await claimFreeGiftbagsOnce(null, "token", 2, giftOptions(dir, clock, failOther.requestSync), state2);
  assert.deepEqual(state2.videoShareUnknownBackoff.get(8), { code: "5301", count: 1, untilMs: BASE + 4 * HOUR });
  clock.set(BASE + 4 * HOUR);
  const success = giftStub({ success: true });
  const state3 = createAutomationState();
  await claimFreeGiftbagsOnce(null, "token", 3, giftOptions(dir, clock, success.requestSync), state3);
  assert.equal(giftShareCalls(success).length, 1, "到点成功");
  assert.equal(state3.videoShareUnknownBackoff.has(8), false);
  assert.equal(fs.existsSync(path.join(dir, "share-8.json")), false);
  assert.equal(confirmedTotal(state3), 0, "礼包路径本身不写视频确认额度账本");
});

test("礼包8非结构化失败仍只保留原shop内存冷却，不进入共享streak、不写退避账本", async (t) => {
  const dir = path.join(tempDir(t), "backoff");
  const clock = makeClock();
  const state1 = createAutomationState();
  const raw = giftStub({ raw: "socket hang up" });
  await claimFreeGiftbagsOnce(null, "token", 1, giftOptions(dir, clock, raw.requestSync), state1);
  assert.equal(giftShareCalls(raw).length, 1);
  assert.equal(state1.videoShareUnknownBackoff.has(8), false);
  assert.equal(fs.existsSync(dir), false);
  assert.equal(state1.freeGiftbagCache.get(1).lastAt, BASE);
  clock.set(BASE + 10 * MINUTE);
  const same = giftStub({ raw: "socket hang up" });
  await claimFreeGiftbagsOnce(null, "token", 2, giftOptions(dir, clock, same.requestSync), state1);
  assert.equal(giftShareCalls(same).length, 0, "同进程原shop缓存照旧挡住");
  assert.equal(giftEnterCalls(same).length, 1, "普通shop缓存不能作为跳过enter的依据");
  const restarted = giftStub({ raw: "socket timeout" });
  await claimFreeGiftbagsOnce(null, "token", 3, giftOptions(dir, clock, restarted.requestSync), createAutomationState());
  assert.equal(giftShareCalls(restarted).length, 1, "非结构化unknown不新增跨进程持久语义");
  assert.equal(giftEnterCalls(restarted).length, 1, "非结构化unknown新进程仍照旧探测enter");
  assert.equal(fs.existsSync(dir), false);
});

const GIFT_ROWS_BOTH = [
  ...GIFT_ROWS,
  { type: 1, name: "合成免费水滴礼包", icon: "2", items: [[2, 10]], shareId: 15, dLimit: ["4"], cd: 7200, sort: 2, id: 2 },
];
const GIFT_SHARE_ROWS_BOTH = [
  ...GIFT_SHARE_ROWS,
  { id: 15, limit: 10, limitType: 1 },
];
const GIFT_ENABLED_BOTH = {
  resolved: {},
  enabled: { claimShopGiftbagYuanbaoVideo: true, claimShopGiftbagWaterVideo: true },
};
function giftOptionsBoth(dir, clock, requestSync, overrides = {}) {
  return giftOptions(dir, clock, requestSync, {
    videoRewardSettings: GIFT_ENABLED_BOTH,
    shopGiftbagConfigRows: GIFT_ROWS_BOTH,
    shareConfigRows: GIFT_SHARE_ROWS_BOTH,
    ...overrides,
  });
}
async function captureStdout(action) {
  const lines = [];
  const original = console.log;
  console.log = (...args) => lines.push(args.join(" "));
  try { await action(); } finally { console.log = original; }
  return lines;
}

test("礼包enter门控：启用的8/15全部处于未到期结构未知退避时连enter也零请求，只打固定枚举；legacy模式保守照旧探测", async (t) => {
  const dir = path.join(tempDir(t), "backoff");
  const clock = makeClock();
  const state1 = createAutomationState();
  const first = giftStub();
  await claimFreeGiftbagsOnce(null, "token", 1, giftOptionsBoth(dir, clock, first.requestSync), state1);
  assert.equal(giftEnterCalls(first).length, 1, "首次无退避仍探测enter");
  assert.deepEqual(giftShareCalls(first).map((call) => call.args.shareId), [8, 15]);
  const bothUntil = BASE + 2 * HOUR;
  assert.equal(state1.videoShareUnknownBackoff.get(8).untilMs, bothUntil);
  assert.equal(state1.videoShareUnknownBackoff.get(15).untilMs, bothUntil);

  clock.set(BASE + 10 * MINUTE);
  const restartedState = createAutomationState();
  const skipped = giftStub({ success: true });
  const lines = await captureStdout(() => claimFreeGiftbagsOnce(
    null, "token", 2, giftOptionsBoth(dir, clock, skipped.requestSync), restartedState,
  ));
  assert.equal(skipped.calls.length, 0, "全部启用shareId都有未到期退避：enter与share都不发");
  assert.equal(restartedState.freeGiftbagCache.size, 0, "跳过发生在进入shop缓存之前");
  const parsed = lines.map((line) => { try { return JSON.parse(line); } catch { return null; } });
  const skips = parsed.filter((entry) => entry?.step === "freeGiftbagEnterSkipped");
  assert.equal(skips.length, 1);
  assert.deepEqual(skips[0], {
    step: "freeGiftbagEnterSkipped",
    cycle: 2,
    reason: "all-enabled-shares-structured-unknown-backoff",
    shareIds: [8, 15],
    earliestUntilMs: bothUntil,
    remainingMs: bothUntil - (BASE + 10 * MINUTE),
  });
  assert.equal(lines.join("\n").includes("5201"), false, "skip日志不写原始错误码文本/消息/路径");
  assert.equal(restartedState.videoShareUnknownBackoff.get(8).count, 1);
  assert.equal(restartedState.videoShareUnknownBackoff.get(15).count, 1);

  const legacyStub = giftStub({ success: true });
  const legacyState = createAutomationState();
  await claimFreeGiftbagsOnce(null, "token", 3, giftOptionsBoth(dir, clock, legacyStub.requestSync, {
    env: { AUTO_CLAIM_FREE_GIFTBAG: "1" },
  }), legacyState);
  assert.equal(giftEnterCalls(legacyStub).length, 1, "legacy env可扩大候选范围，不能按启用集合推定全部受阻");
  assert.equal(giftShareCalls(legacyStub).length, 0, "enter后各share仍由原逐bag退避守住");
});

test("礼包enter门控：启用集合中只要还有不在退避内的share15，就照常探测并只尝试share15", async (t) => {
  const dir = path.join(tempDir(t), "backoff");
  const clock = makeClock();
  const seed = giftStub();
  await claimFreeGiftbagsOnce(null, "token", 1, giftOptions(dir, clock, seed.requestSync), createAutomationState());
  assert.equal(giftShareCalls(seed).length, 1, "先只让share8留下5201未知退避");
  clock.set(BASE + 10 * MINUTE);
  const stub = giftStub({ success: true });
  const state = createAutomationState();
  await claimFreeGiftbagsOnce(null, "token", 2, giftOptionsBoth(dir, clock, stub.requestSync), state);
  assert.equal(giftEnterCalls(stub).length, 1, "不是所有启用share都受阻，必须保留enter探测");
  assert.deepEqual(giftShareCalls(stub).map((call) => call.args.shareId), [15], "只尝试可行动的15，8仍被持久退避挡住");
  assert.equal(state.videoShareUnknownBackoff.get(8).count, 1);
  assert.equal(state.videoShareUnknownBackoff.has(15), false, "15成功不留下streak");
});

test("礼包enter门控：配额已挡的share15不算剩余启用集合；剩余8全在未知退避才跳过，无未知退避时额度门控本身不阻止为剩余8探测", async (t) => {
  const root = tempDir(t);
  const clock = makeClock();
  const backedDir = path.join(root, "backed");
  const seed = giftStub();
  await claimFreeGiftbagsOnce(null, "token", 1, giftOptions(backedDir, clock, seed.requestSync), createAutomationState());
  assert.equal(giftShareCalls(seed).length, 1);
  clock.set(BASE + 10 * MINUTE);
  const syncValue = { shareTot: { map: { 15: { tmpId: 15, recvCnt: 10, shareCnt: 10, uTime: BASE } } } };
  const skippedStub = giftStub({ success: true });
  const skippedState = createAutomationState();
  await claimFreeGiftbagsOnce(null, "token", 2, giftOptionsBoth(backedDir, clock, skippedStub.requestSync, { syncValue }), skippedState);
  assert.equal(skippedStub.calls.length, 0, "15已被额度门控移出，剩余仅8且8在未到期退避内");
  assert.equal(skippedState.freeGiftbagCache.size, 0);

  const plainDir = path.join(root, "plain");
  const probeStub = giftStub({ success: true });
  const probeState = createAutomationState();
  await claimFreeGiftbagsOnce(null, "token", 3, giftOptionsBoth(plainDir, clock, probeStub.requestSync, { syncValue }), probeState);
  assert.equal(giftEnterCalls(probeStub).length, 1, "普通额度耗尽不是跳过enter的依据");
  assert.deepEqual(giftShareCalls(probeStub).map((call) => call.args.shareId), [8], "15由原额度门控跳过，只为剩余可行动8发请求");
  assert.equal(fs.existsSync(plainDir), false, "没有结构化未知失败不创建退避账本");
});

test("礼包enter门控：坏退避账本按不可用24h保守停发，到期恢复enter与一次重试并修复账本", async (t) => {
  const dir = path.join(tempDir(t), "backoff");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "share-8.json");
  fs.writeFileSync(file, "{broken");
  const clock = makeClock();
  const state = createAutomationState();
  const blocked = giftStub();
  await claimFreeGiftbagsOnce(null, "token", 1, giftOptions(dir, clock, blocked.requestSync), state);
  assert.equal(blocked.calls.length, 0, "不可用退避在enter前就保守停发");
  assert.equal(state.videoShareUnknownBackoff.get(8).degraded, true);
  assert.equal(state.videoShareUnknownBackoff.get(8).untilMs, BASE + DAY);
  assert.equal(fs.readFileSync(file, "utf8"), "{broken", "坏文件不覆盖");
  clock.set(BASE + DAY - 1);
  const before = giftStub();
  await claimFreeGiftbagsOnce(null, "token", 2, giftOptions(dir, clock, before.requestSync), state);
  assert.equal(before.calls.length, 0);
  clock.set(BASE + DAY);
  const retry = giftStub();
  await claimFreeGiftbagsOnce(null, "token", 3, giftOptions(dir, clock, retry.requestSync), state);
  assert.equal(giftEnterCalls(retry).length, 1, "封顶到期恢复enter探测");
  assert.deepEqual(giftShareCalls(retry).map((call) => call.args.shareId), [8], "只为原启用8重试一次");
  assert.deepEqual(payload(dir, 8), { version: 1, shareId: 8, code: "5201", count: 1, untilMs: BASE + DAY + 2 * HOUR });
  assert.equal(state.videoShareUnknownBackoff.get(8).count, 1);
  assert.equal(state.freeGiftbagCache.get(1).lastAt, BASE + DAY);
});

const GIFT_ROWS_WITH_NONCANDIDATE_15 = [
  ...GIFT_ROWS,
  { type: 2, name: "合成付费礼包", icon: "2", items: [[2, 99]], shareId: 15, cd: 7200, sort: 2, id: 2 },
  { type: 1, name: "合成无效礼包", icon: "2", items: [[2, 10]], shareId: 15, dLimit: ["4"], cd: 7200, sort: 3, id: 0 },
];
const GIFT_ROWS_ONLY_FREE_15 = [GIFT_ROWS_BOTH[1]];

test("复现真实默认设置：8/15都启用但实际静态候选仅share8时，8活跃退避应跳过enter；新增真实share15候选才恢复探测", async (t) => {
  const dir = path.join(tempDir(t), "backoff");
  const clock = makeClock();
  const state1 = createAutomationState();
  const first = giftStub();
  // 付费type2/无效id0的share15行不是可领免费礼包候选，不能算作必须可行动的share。
  await claimFreeGiftbagsOnce(null, "token", 1, giftOptionsBoth(dir, clock, first.requestSync, {
    shopGiftbagConfigRows: GIFT_ROWS_WITH_NONCANDIDATE_15,
  }), state1);
  assert.equal(giftEnterCalls(first).length, 1, "首次无退避照常探测");
  assert.deepEqual(giftShareCalls(first).map((call) => call.args.shareId), [8], "实际只发真实候选share8");
  assert.equal(state1.videoShareUnknownBackoff.has(8), true);
  assert.equal(state1.videoShareUnknownBackoff.has(15), false, "从未存在的真实候选15不产生退避记录");

  clock.set(BASE + 10 * MINUTE);
  const skippedStub = giftStub({ success: true });
  const state2 = createAutomationState();
  const lines = await captureStdout(() => claimFreeGiftbagsOnce(
    null, "token", 2, giftOptionsBoth(dir, clock, skippedStub.requestSync, {
      shopGiftbagConfigRows: GIFT_ROWS_WITH_NONCANDIDATE_15,
    }), state2,
  ));
  assert.equal(skippedStub.calls.length, 0, "全部实际候选shareId(仅8)都已活跃退避：enter与share均不发");
  const skips = lines.map((line) => { try { return JSON.parse(line); } catch { return null; } })
    .filter((entry) => entry?.step === "freeGiftbagEnterSkipped");
  assert.equal(skips.length, 1);
  assert.deepEqual(skips[0].shareIds, [8], "判定集合只含真实可领候选，不含从未可领的15");
  assert.equal(skips[0].earliestUntilMs, BASE + 2 * HOUR);
  assert.equal(skips[0].remainingMs, BASE + 2 * HOUR - (BASE + 10 * MINUTE));
  assert.equal(state2.videoShareUnknownBackoff.has(15), false);

  // 不重启、不改8的退避，只在静态配置中新增真实可领share15候选：必须恢复enter并尝试15。
  const fresh = giftStub();
  const state3 = createAutomationState();
  await claimFreeGiftbagsOnce(null, "token", 3, giftOptionsBoth(dir, clock, fresh.requestSync), state3);
  assert.equal(giftEnterCalls(fresh).length, 1, "新增真实候选15后不能继续跳过enter");
  assert.deepEqual(giftShareCalls(fresh).map((call) => call.args.shareId), [15], "8仍被活跃退避挡住，只尝试新增可行动的15");
  assert.equal(state3.videoShareUnknownBackoff.get(8).count, 1, "8未被重复尝试/计数");
  assert.deepEqual(state3.videoShareUnknownBackoff.get(15), {
    code: "5201", count: 1, untilMs: BASE + 10 * MINUTE + 2 * HOUR,
  }, "15真实失败后独立记录自己的退避，原shop cd为下限");
  assert.equal(confirmedTotal(state3), 0);
});

test("enter门控：启用share8有活跃退避但静态已无任何真实启用候选时，不把缺配置当全退避，保留旧enter探测且不发share", async (t) => {
  const dir = path.join(tempDir(t), "backoff");
  const clock = makeClock();
  const seed = giftStub();
  await claimFreeGiftbagsOnce(null, "token", 1, giftOptions(dir, clock, seed.requestSync), createAutomationState());
  assert.equal(giftShareCalls(seed).length, 1);
  clock.set(BASE + 10 * MINUTE);
  const stub = giftStub({ success: true });
  const state = createAutomationState();
  await claimFreeGiftbagsOnce(null, "token", 2, giftOptions(dir, clock, stub.requestSync, {
    shopGiftbagConfigRows: GIFT_ROWS_ONLY_FREE_15, shareConfigRows: GIFT_SHARE_ROWS_BOTH,
  }), state);
  assert.equal(giftEnterCalls(stub).length, 1, "启用8在退避但0个实际启用候选，不满足非空全受阻证明，按旧行为探测");
  assert.equal(giftShareCalls(stub).length, 0, "静态仅有未启用的15，不会越权发share15");
});
