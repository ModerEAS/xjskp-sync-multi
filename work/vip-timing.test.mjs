import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  VIP_TIMING_DEFAULT_ENABLED,
  VIP_TIMING_REAL_MACHINE_VERIFIED,
  buildVipTimingStatus,
  createEmptyVipTimingState,
  extractVipLedger,
  finishVipTimingAttempt,
  isVipTimingEnabled,
  isWithinVipUseWindow,
  localDayKey,
  planVipCardUse,
  planVipDailyGift,
  recoverVipTimingPending,
  resolveVipTimingUseWindow,
  saveVipTimingState,
} from "./vip-timing-state.mjs";
import { maybeVipTimingAction } from "./vip-timing-line.mjs";

const ENV_ON = { AUTO_VIP_TIMING: "1" };
const atLocal = (h, m, s = 0, day = 21) => new Date(2026, 11, day, h, m, s, 0).getTime();
const IN_WIND = atLocal(20, 30);
const CARD_SYNC = { $usrTot: { data: { bag: { 1008: 1 } } }, rchgTot: { cardMap: {} } };
const ACTIVE_SYNC = { $usrTot: { data: { bag: {} } }, rchgTot: { cardMap: { 1: { isMain: true, receiveTime: 0 } } } };

function tempState(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vip-timing-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "vip-timing.json");
}

function harness(t, { env = ENV_ON, nowMs = IN_WIND } = {}) {
  const statePath = tempState(t);
  const calls = [];
  let clock = nowMs;
  const outcome = { calls, statePath, get nowMs() { return clock; }, set nowMs(v) { clock = v; } };
  outcome.run = async (sync, { request, env: runEnv = env, enabled, cycle = 1 } = {}) => {
    const req = request || (async (iface, args) => { calls.push({ iface, args }); return { value: {} }; });
    return maybeVipTimingAction(null, null, sync, cycle, outcome.automationState || null, {
      env: runEnv, enabled, nowMs: clock, statePath, request: req,
    });
  };
  outcome.readState = () => JSON.parse(fs.readFileSync(statePath, "utf8"));
  return outcome;
}

function seedState(statePath, state) {
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, JSON.stringify(state));
}

test("默认关闭：无 env 时零请求、不落盘，状态如实显示默认关/未实机", async (t) => {
  assert.equal(VIP_TIMING_DEFAULT_ENABLED, false);
  assert.equal(VIP_TIMING_REAL_MACHINE_VERIFIED, false);
  assert.equal(isVipTimingEnabled({}), false);
  for (const raw of ["0", "false", "", "off"]) assert.equal(isVipTimingEnabled({ AUTO_VIP_TIMING: raw }), false);
  for (const raw of ["1", "true", "on", "yes"]) assert.equal(isVipTimingEnabled({ AUTO_VIP_TIMING: raw }), true);
  const h = harness(t, { env: {} });
  const out = await h.run(CARD_SYNC);
  assert.equal(h.calls.length, 0);
  assert.equal(out.result.action, "skip");
  assert.equal(out.result.reason, "disabled");
  assert.equal(fs.existsSync(h.statePath), false);
  const status = buildVipTimingStatus({ env: {}, state: null, nowMs: IN_WIND });
  assert.equal(status.enabled, false);
  assert.equal(status.envDisabled, true);
  assert.equal(status.defaultEnabled, false);
  assert.equal(status.realMachineVerified, false);
  const onStatus = buildVipTimingStatus({ env: ENV_ON, state: null, nowMs: IN_WIND });
  assert.equal(onStatus.enabled, true);
  assert.equal(onStatus.envDisabled, false);
  assert.equal(onStatus.defaultEnabled, false);
  assert.equal(onStatus.realMachineVerified, false);
});

test("窗口边界与配置：默认本地 20:00 含、23:00 不含；可配环境窗口，非法配置 fail-closed", () => {
  const win = resolveVipTimingUseWindow({});
  assert.equal(win.valid, true);
  assert.equal(win.startMinute, 1200);
  assert.equal(win.endMinute, 1380);
  assert.equal(isWithinVipUseWindow(atLocal(19, 59, 59), win), false);
  assert.equal(isWithinVipUseWindow(atLocal(20, 0, 0), win), true);
  assert.equal(isWithinVipUseWindow(atLocal(22, 59, 59), win), true);
  assert.equal(isWithinVipUseWindow(atLocal(23, 0, 0), win), false);
  const custom = resolveVipTimingUseWindow({ AUTO_VIP_TIMING_USE_START_MINUTE: "600", AUTO_VIP_TIMING_USE_END_MINUTE: "660" });
  assert.equal(custom.valid, true);
  assert.equal(isWithinVipUseWindow(atLocal(9, 59, 59), custom), false);
  assert.equal(isWithinVipUseWindow(atLocal(10, 0, 0), custom), true);
  assert.equal(isWithinVipUseWindow(atLocal(11, 0, 0), custom), false);
  for (const bad of [
    { AUTO_VIP_TIMING_USE_START_MINUTE: "abc", AUTO_VIP_TIMING_USE_END_MINUTE: "660" },
    { AUTO_VIP_TIMING_USE_START_MINUTE: "700", AUTO_VIP_TIMING_USE_END_MINUTE: "600" },
    { AUTO_VIP_TIMING_USE_START_MINUTE: "-1", AUTO_VIP_TIMING_USE_END_MINUTE: "600" },
    { AUTO_VIP_TIMING_USE_START_MINUTE: "600", AUTO_VIP_TIMING_USE_END_MINUTE: "1441" },
  ]) {
    assert.equal(resolveVipTimingUseWindow(bad).valid, false);
    const plan = planVipCardUse({ sync: CARD_SYNC, state: null, nowMs: IN_WIND, enabled: true, window: resolveVipTimingUseWindow(bad) });
    assert.equal(plan.action, "skip");
    assert.equal(plan.reason, "window-config-invalid");
  }
});

test("开启但无卡/背包未知/非窗口：零请求", async (t) => {
  const h = harness(t);
  const noCard = { $usrTot: { data: { bag: {} } }, rchgTot: { cardMap: {} } };
  assert.equal((await h.run(noCard)).result.reason, "no-card");
  assert.equal((await h.run({ rchgTot: { cardMap: {} } })).result.reason, "bag-unknown");
  assert.equal((await h.run({ $usrTot: { data: { bag: { 1008: "bad" } } }, rchgTot: { cardMap: {} } })).result.reason, "bag-unknown");
  h.nowMs = atLocal(19, 59, 59);
  assert.equal((await h.run(CARD_SYNC)).result.reason, "out-of-window");
  h.nowMs = atLocal(23, 0, 0);
  assert.equal((await h.run(CARD_SYNC)).result.reason, "out-of-window");
  assert.equal(h.calls.length, 0);
  assert.equal(fs.existsSync(h.statePath), false);
});

test("有卡且无生效 VIP：窗口内只发一次 gs.bag.use {iid:1008,num:1}，当日不重复", async (t) => {
  const h = harness(t);
  const out = await h.run(CARD_SYNC);
  assert.equal(out.result.action, "use");
  assert.equal(out.result.reason, "accepted");
  assert.equal(out.result.accepted, true);
  assert.deepEqual(h.calls, [{ iface: "gs.bag.use", args: { iid: 1008, num: 1 } }]);
  const saved = h.readState();
  assert.equal(saved.pending, null);
  assert.equal(saved.use.lastSuccessDay, localDayKey(IN_WIND));
  assert.equal(saved.use.attempts.length, 1);
  assert.equal(saved.use.attempts[0].outcome, "success");
  const again = await h.run(CARD_SYNC);
  assert.equal(again.result.reason, "duplicate-today");
  assert.equal(h.calls.length, 1);
});

test("有卡但 VIP 字段未知/生效/过期语义保守", async (t) => {
  const h = harness(t);
  for (const sync of [
    { $usrTot: { data: { bag: { 1008: 1 } } } },
    { $usrTot: { data: { bag: { 1008: 1 } } }, rchgTot: { cardMap: { 1: { isMain: false, invalidTime: "not-a-date" } } } },
    { $usrTot: { data: { bag: { 1008: 1 } } }, rchgTot: { cardMap: { 1: "bad" } } },
    { $usrTot: { data: { bag: { 1008: 1 } } }, rchgTot: { cardMap: {} }, $nobleState: "unknown" },
  ]) {
    const out = await h.run(sync);
    assert.equal(out.result.reason, "vip-unknown");
  }
  const claimedToday = new Date(IN_WIND - 60000).toISOString();
  const activeMain = { $usrTot: { data: { bag: { 1008: 1 } } }, rchgTot: { cardMap: { 1: { isMain: true, receiveTime: claimedToday } } } };
  assert.equal((await h.run(activeMain)).result.reason, "vip-active");
  const activeFuture = { $usrTot: { data: { bag: { 1008: 1 } } }, rchgTot: { cardMap: { 1: { isMain: false, invalidTime: new Date(IN_WIND + 60000).toISOString(), receiveTime: claimedToday } } } };
  assert.equal((await h.run(activeFuture)).result.reason, "vip-active");
  assert.equal(h.calls.length, 0);
  assert.equal(fs.existsSync(h.statePath), false);
  // 过期（<= now）按无生效 VIP 处理；字段缺失（invalidTime 空）同样不算生效。
  const expired = { $usrTot: { data: { bag: { 1008: 1 } } }, rchgTot: { cardMap: { 1: { isMain: false, invalidTime: new Date(IN_WIND - 1000).toISOString() } } } };
  assert.equal(planVipCardUse({ sync: expired, state: null, nowMs: IN_WIND, enabled: true }).action, "use");
  const noValidUntil = { $usrTot: { data: { bag: { 1008: 1 } } }, rchgTot: { cardMap: { 1: { isMain: false } } } };
  assert.equal(planVipCardUse({ sync: noValidUntil, state: null, nowMs: IN_WIND, enabled: true }).action, "use");
});

test("pending 崩溃恢复：发前落盘、恢复后不重发且记为 unknown", async (t) => {
  const h = harness(t);
  const seeded = createEmptyVipTimingState("p1");
  seeded.pending = { action: "use", at: new Date(IN_WIND).toISOString(), atMs: IN_WIND, day: localDayKey(IN_WIND) };
  seedState(h.statePath, seeded);
  const out = await h.run(CARD_SYNC);
  assert.equal(out.result.action, "recover");
  assert.equal(out.result.reason, "pending-recovered");
  assert.equal(h.calls.length, 0);
  const saved = h.readState();
  assert.equal(saved.pending, null);
  assert.equal(saved.use.attempts.length, 1);
  assert.equal(saved.use.attempts[0].outcome, "unknown");
  assert.equal(saved.use.cooldownUntil, IN_WIND + 30 * 60 * 1000);
  const again = await h.run(CARD_SYNC);
  assert.equal(h.calls.length, 0);
  assert.ok(["duplicate-today", "cooldown"].includes(again.result.reason));
});

test("请求失败进冷却，冷却后可再试；单轮失败只发一次", async (t) => {
  const h = harness(t);
  let n = 0;
  const failing = async (iface, args) => { n += 1; h.calls.push({ iface, args }); throw new Error("boom"); };
  const first = await h.run(CARD_SYNC, { request: failing });
  assert.equal(first.result.action, "use");
  assert.equal(first.result.accepted, false);
  assert.equal(first.result.reason, "request-failed");
  assert.equal(first.result.error, "boom");
  assert.equal(h.calls.length, 1);
  const saved = h.readState();
  assert.equal(saved.use.attempts[0].outcome, "failed");
  assert.equal(saved.use.cooldownUntil, IN_WIND + 30 * 60 * 1000);
  h.nowMs = IN_WIND + 60 * 1000;
  assert.equal((await h.run(CARD_SYNC, { request: failing })).result.reason, "cooldown");
  assert.equal(h.calls.length, 1);
  h.nowMs = IN_WIND + 31 * 60 * 1000;
  const third = await h.run(CARD_SYNC, { request: async (iface, args) => { h.calls.push({ iface, args }); return { value: { ok: true } }; } });
  assert.equal(third.result.reason, "accepted");
  assert.equal(h.calls.length, 2);
  assert.equal(h.readState().use.attempts.length, 2);
});

test("每日 VIP 礼包：仅有效 VIP 且当日未领时发一次 gs.rchgCard.recv {type:1}", async (t) => {
  const h = harness(t);
  const out = await h.run(ACTIVE_SYNC);
  assert.equal(out.result.action, "gift");
  assert.equal(out.result.accepted, true);
  assert.deepEqual(h.calls, [{ iface: "gs.rchgCard.recv", args: { type: 1 } }]);
  const saved = h.readState();
  assert.equal(saved.gift.lastSuccessDay, localDayKey(IN_WIND));
  assert.equal(saved.gift.attempts.length, 1);
  assert.equal((await h.run(ACTIVE_SYNC)).result.reason, "duplicate-today");
  assert.equal(h.calls.length, 1);
});

test("每日礼包账本保守：未知/未生效/今日已领/非法时间均零请求；昨日已领可领", async (t) => {
  const h = harness(t);
  const inactive = { $usrTot: { data: { bag: {} } }, rchgTot: { cardMap: {} } };
  const unknown = { $usrTot: { data: { bag: {} } } };
  const expired = { $usrTot: { data: { bag: { 1008: 1 } } }, rchgTot: { cardMap: { 1: { isMain: false, invalidTime: new Date(IN_WIND - 1000).toISOString() } } } };
  const claimed = { $usrTot: { data: { bag: {} } }, rchgTot: { cardMap: { 1: { isMain: true, receiveTime: new Date(IN_WIND - 60 * 1000).toISOString() } } } };
  const badTime = { $usrTot: { data: { bag: {} } }, rchgTot: { cardMap: { 1: { isMain: true, receiveTime: "garbage" } } } };
  const expiredBad = { $usrTot: { data: { bag: { 1008: 1 } } }, rchgTot: { cardMap: { 1: { isMain: false, invalidTime: new Date(IN_WIND - 1000).toISOString(), receiveTime: new Date(IN_WIND - 60 * 1000).toISOString() } } } };
  const giftReason = (sync) => planVipDailyGift({ sync, state: null, nowMs: IN_WIND, enabled: true }).reason;
  assert.equal(giftReason(inactive), "vip-inactive");
  assert.equal(giftReason(unknown), "vip-unknown");
  assert.equal(giftReason(expired), "vip-inactive");
  assert.equal(giftReason(claimed), "claimed-today");
  assert.equal(giftReason(badTime), "gift-ledger-unknown");
  assert.equal(giftReason(expiredBad), "vip-inactive");
  for (const sync of [inactive, unknown, claimed, badTime]) await h.run(sync);
  assert.equal(h.calls.length, 0);
  const yesterday = new Date(2026, 11, 20, 21, 0, 0).toISOString();
  const oldClaim = { $usrTot: { data: { bag: {} } }, rchgTot: { cardMap: { 1: { isMain: true, receiveTime: yesterday } } } };
  const out = await h.run(oldClaim);
  assert.equal(out.result.action, "gift");
  assert.equal(h.calls.length, 1);
});

test("用卡成功回包带来生效 VIP 后，同轮不发礼包，下一轮才领且每轮至多 1 次请求", async (t) => {
  const h = harness(t);
  const requests = [];
  const responseForUse = { value: { rchgTot: { cardMap: { 1: { isMain: false, receiveTime: 0, invalidTime: new Date(IN_WIND + 24 * 3600 * 1000).toISOString() } } } } };
  const req = async (iface, args) => { requests.push({ iface, args }); return iface === "gs.bag.use" ? responseForUse : { value: {} }; };
  const first = await h.run(CARD_SYNC, { request: req });
  assert.equal(first.result.action, "use");
  assert.equal(requests.length, 1);
  const snapshot = first.syncValue;
  assert.equal(extractVipLedger(snapshot, { nowMs: IN_WIND }).vipActive, true);
  const second = await h.run(snapshot, { request: req });
  assert.equal(second.result.action, "gift");
  assert.equal(requests.length, 2);
  assert.deepEqual(requests.map((r) => r.iface), ["gs.bag.use", "gs.rchgCard.recv"]);
  const third = await h.run(snapshot, { request: req });
  assert.equal(requests.length, 2);
});

test("状态损坏 fail-closed；礼包 pending 恢复不重发；只发两个允许接口", async (t) => {
  const h = harness(t);
  fs.mkdirSync(path.dirname(h.statePath), { recursive: true });
  fs.writeFileSync(h.statePath, "{broken");
  const broken = await h.run(CARD_SYNC);
  assert.equal(broken.result.reason, "state-corrupted");
  assert.equal(h.calls.length, 0);
  const h2 = harness(t);
  const seeded = createEmptyVipTimingState("p2");
  seeded.pending = { action: "gift", at: new Date(IN_WIND).toISOString(), atMs: IN_WIND, day: localDayKey(IN_WIND) };
  seedState(h2.statePath, seeded);
  const recovered = await h2.run(ACTIVE_SYNC);
  assert.equal(recovered.result.action, "recover");
  assert.equal(h2.calls.length, 0);
  assert.equal(h2.readState().gift.attempts[0].outcome, "unknown");
  assert.equal(planVipDailyGift({ sync: ACTIVE_SYNC, state: createEmptyVipTimingState(), nowMs: IN_WIND, enabled: false }).reason, "disabled");
  assert.equal(finishVipTimingAttempt(createEmptyVipTimingState(), { action: "use", at: "x", atMs: IN_WIND, accepted: null }).use.attempts[0].outcome, "unknown");
  assert.equal(recoverVipTimingPending(createEmptyVipTimingState(), { atMs: IN_WIND }).recovered, null);
  // 状态阻断/未启用路径不得出现买卖、充值等其它接口。
  assert.ok(h.calls.every((c) => ["gs.bag.use", "gs.rchgCard.recv"].includes(c.iface)));
  assert.equal(typeof saveVipTimingState, "function");
});

test("状态摘要与状态文档字段脱敏、只含最近结果与账本布尔/计数", async (t) => {
  const h = harness(t);
  await h.run(CARD_SYNC);
  const saved = h.readState();
  const status = buildVipTimingStatus({ env: ENV_ON, state: saved, lastRound: { action: "use", accepted: true, at: "x", responseValue: { secret: "must-not-leak" } }, nowMs: IN_WIND });
  assert.equal(status.enabled, true);
  assert.equal(status.defaultEnabled, false);
  assert.equal(status.realMachineVerified, false);
  assert.equal(status.window.startMinute, 1200);
  assert.equal(status.window.endMinute, 1380);
  assert.equal(status.state.use.lastOutcome, "success");
  assert.equal(status.lastRound.responseValue, undefined);
  assert.equal(JSON.stringify(status).includes("must-not-leak"), false);
  const disabled = buildVipTimingStatus({ env: {}, state: null, nowMs: IN_WIND });
  assert.equal(disabled.envDisabled, true);
  assert.equal(disabled.realMachineVerified, false);
  assert.equal(disabled.defaultEnabled, false);
});
