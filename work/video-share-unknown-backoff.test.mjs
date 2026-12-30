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

test("share13 同一invocation两个ext都5201只增加一次连续次数", async (t) => {
  const dir = tempDir(t);
  const clock = makeClock();
  const firstStub = reject5201();
  const state1 = createAutomationState();
  await claimVideoShareWithThrottle(firstStub, "token", 13, 1, state1, {}, { clock, unknownBackoffDir: dir, env: {} });
  assert.equal(firstStub.calls.length, 2, "原有两档位尝试保留");
  assert.deepEqual(state1.videoShareUnknownBackoff.get(13), { code: "5201", count: 1, untilMs: BASE + 10 * MINUTE });
  assert.deepEqual(payload(dir, 13), { version: 1, shareId: 13, code: "5201", count: 1, untilMs: BASE + 10 * MINUTE });
  assert.equal(confirmedTotal(state1), 0);
  clock.set(BASE + 10 * MINUTE);
  const secondStub = reject5201();
  const state2 = createAutomationState();
  await claimVideoShareWithThrottle(secondStub, "token", 13, 2, state2, {}, { clock, unknownBackoffDir: dir, env: {} });
  assert.equal(secondStub.calls.length, 2);
  assert.deepEqual(state2.videoShareUnknownBackoff.get(13), { code: "5201", count: 2, untilMs: BASE + 10 * MINUTE + HOUR });
  const after = reject5201();
  clock.set(BASE + 10 * MINUTE + HOUR - 1);
  const skipped = await claimVideoShareWithThrottle(after, "token", 13, 3, createAutomationState(), {}, { clock, unknownBackoffDir: dir, env: {} });
  assert.equal(after.calls.length, 0);
  assert.equal(skipped.cooldown, true);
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

test("礼包8实走失败：现有shop冷却作下限并持久，重启在10分钟时仍不再撞share8（仅enter继续）", async (t) => {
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
  assert.equal(giftEnterCalls(stubSame).length, 1, "enter原逻辑保留：冷却中仍只发enter");

  const stubRestart = giftStub();
  await claimFreeGiftbagsOnce(null, "token", 3, giftOptions(dir, clock, stubRestart.requestSync), createAutomationState());
  assert.equal(giftShareCalls(stubRestart).length, 0, "模拟重启的新state被持久退避拦截");
  assert.equal(giftEnterCalls(stubRestart).length, 1);

  clock.set(firstUntil);
  const stub2 = giftStub();
  const state2 = createAutomationState();
  await claimFreeGiftbagsOnce(null, "token", 4, giftOptions(dir, clock, stub2.requestSync), state2);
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
  const restarted = giftStub({ raw: "socket timeout" });
  await claimFreeGiftbagsOnce(null, "token", 3, giftOptions(dir, clock, restarted.requestSync), createAutomationState());
  assert.equal(giftShareCalls(restarted).length, 1, "非结构化unknown不新增跨进程持久语义");
  assert.equal(fs.existsSync(dir), false);
});
