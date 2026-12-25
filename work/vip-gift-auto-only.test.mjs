// AUTO_ONLY=vip-gift 隔离门聚焦测试：只读/单次礼包，绝不调 bag.use。
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  assertAutoOnlyValueKnown,
  assertRegularGardenCycleAllowed,
  resolveVipGiftOnlyAutoLoop,
} from "./automation-settings-readers.mjs";
import {
  beginVipTimingAttempt,
  createEmptyVipTimingState,
  finishVipTimingAttempt,
  localDayKey,
  saveVipTimingState,
} from "./vip-timing-state.mjs";
import { maybeVipTimingAction } from "./vip-timing-line.mjs";

const DAY0 = new Date(2026, 11, 25, 20, 30, 0, 0).getTime();
const DAY1 = DAY0 + 24 * 60 * 60 * 1000;
const ENV_OK = {
  AUTO_ONLY: "vip-gift",
  AUTO_VIP_TIMING: "1",
  ACTION: "auto-loop",
  MAX_CYCLES: "1",
  AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "3000",
  AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "6",
};
const ACTIVE_SYNC = {
  $usrTot: { data: { bag: { 1008: 1 } } },
  rchgTot: { cardMap: { 1: { isMain: true, receiveTime: 0 } } },
};
const syncedGiftSync = (nowMs) => ({
  $usrTot: { data: { bag: {} } },
  rchgTot: { cardMap: { 1: { isMain: true, receiveTime: new Date(nowMs).toISOString() } } },
});

function tempState(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vip-gift-auto-only-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "vip-timing.json");
}

function makeHarness(t) {
  const statePath = tempState(t);
  const calls = [];
  const h = { statePath, calls };
  h.run = async (sync, { nowMs = DAY0, request, env = { AUTO_VIP_TIMING: "1" }, enabled } = {}) => {
    const req = request || (async (iface, args) => {
      calls.push({ iface, args });
      return { value: syncedGiftSync(nowMs) };
    });
    return maybeVipTimingAction(null, null, sync, 1, null, {
      giftOnly: true, enabled, env, nowMs, statePath, request: req,
    });
  };
  h.state = () => JSON.parse(fs.readFileSync(statePath, "utf8"));
  return h;
}

test("vip-gift resolver 只接受精确 once 元组、AUTO_VIP_TIMING 与显式安全队列预算", () => {
  const disabled = { requested: false, enabled: false, reason: null };
  assert.deepEqual(resolveVipGiftOnlyAutoLoop({}), disabled);
  for (const value of [undefined, "", "sign-scan", "daily-task", "vip-gift-x", "VIP-GIFT"]) {
    assert.deepEqual(resolveVipGiftOnlyAutoLoop({ ...ENV_OK, AUTO_ONLY: value }), disabled, String(value));
  }
  assert.equal(resolveVipGiftOnlyAutoLoop(ENV_OK).enabled, true);
  for (const max of ["5", "6", "7", "8"]) {
    assert.equal(resolveVipGiftOnlyAutoLoop({ ...ENV_OK, AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: max }).enabled, true, max);
  }
  for (const bad of [
    { ...ENV_OK, ACTION: "once" },
    { ...ENV_OK, MAX_CYCLES: "2" },
    { ...ENV_OK, AUTO_VIP_TIMING: undefined },
    { ...ENV_OK, AUTO_VIP_TIMING: "0" },
    { ...ENV_OK, AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: undefined },
    { ...ENV_OK, AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "2999" },
    { ...ENV_OK, AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "3000.5" },
    { ...ENV_OK, AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: undefined },
    { ...ENV_OK, AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "0" },
    { ...ENV_OK, AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "4" },
    { ...ENV_OK, AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "9" },
    { ...ENV_OK, AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "6.5" },
    { ...ENV_OK, AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "9999999999" },
  ]) {
    assert.throws(() => resolveVipGiftOnlyAutoLoop(bad), (error) => error.code === "AUTO_ONLY_VIP_GIFT_UNSAFE" && Array.isArray(error.reasons));
  }
});

test("vip-gift 白名单与普通轮守卫：unknown 值拒绝，vip-gift 禁止退回普通整轮", () => {
  assert.doesNotThrow(() => assertAutoOnlyValueKnown({ AUTO_ONLY: "vip-gift" }));
  assert.throws(() => assertAutoOnlyValueKnown({ AUTO_ONLY: "vip-giftt" }), (error) => error.code === "AUTO_ONLY_UNKNOWN");
  assert.throws(() => assertRegularGardenCycleAllowed(ENV_OK), (error) => error.code === "AUTO_ONLY_VIP_GIFT_REGULAR_CYCLE_FORBIDDEN");
  assert.throws(() => assertRegularGardenCycleAllowed({ AUTO_ONLY: "vip-gift" }), (error) => error.code === "AUTO_ONLY_VIP_GIFT_REGULAR_CYCLE_FORBIDDEN");
});

test("vip-gift 正例：仅 1 次 gs.rchgCard.recv{type:1}；回包账本 receiveTime=今天才 confirmed；同日零业务、跨日可再领", async (t) => {
  const h = makeHarness(t);
  const out = await h.run(ACTIVE_SYNC);
  assert.equal(out.result.confirmed, true);
  assert.equal(out.result.accepted, true);
  assert.equal(out.result.reason, "confirmed");
  assert.deepEqual(h.calls, [{ iface: "gs.rchgCard.recv", args: { type: 1 } }]);
  assert.ok(!h.calls.some((c) => c.iface === "gs.bag.use"));
  let saved = h.state();
  assert.equal(saved.gift.lastSuccessDay, localDayKey(DAY0));
  assert.equal(saved.gift.attempts.length, 1);
  assert.equal(saved.gift.attempts[0].outcome, "success");
  const again = await h.run(ACTIVE_SYNC, { nowMs: DAY0 + 60 * 60 * 1000 });
  assert.equal(again.result.reason, "duplicate-today");
  assert.equal(h.calls.length, 1);
  const next = await h.run(ACTIVE_SYNC, { nowMs: DAY1 });
  assert.equal(next.result.confirmed, true);
  assert.equal(h.calls.length, 2);
});

test("vip-gift 保守：vipActive=false/unknown、giftClaimedToday=true/unknown 均零业务，绝不发 gs.bag.use", async (t) => {
  const h = makeHarness(t);
  const inactive = { $usrTot: { data: { bag: { 1008: 1 } } }, rchgTot: { cardMap: { 1: { isMain: false, invalidTime: new Date(DAY0 - 1000).toISOString() } } } };
  const unknown = { $usrTot: { data: { bag: { 1008: 1 } } }, rchgTot: {} };
  const claimed = { $usrTot: { data: { bag: {} } }, rchgTot: { cardMap: { 1: { isMain: true, receiveTime: new Date(DAY0).toISOString() } } } };
  const badTime = { $usrTot: { data: { bag: {} } }, rchgTot: { cardMap: { 1: { isMain: true, receiveTime: "garbage" } } } };
  for (const sync of [inactive, unknown, claimed, badTime]) {
    const out = await h.run(sync);
    assert.equal(out.result.action, "skip", out.result.reason);
  }
  assert.equal(h.calls.length, 0);
  assert.equal(fs.existsSync(h.statePath), false);
});

test("vip-gift 纪律：缺 enabled 零业务；pending/unknown/failed 不重发；回包无账本确认按 unknown 阻断", async (t) => {
  const disabled = makeHarness(t);
  const off = await disabled.run(ACTIVE_SYNC, { enabled: false });
  assert.equal(off.result.reason, "disabled");
  assert.equal(disabled.calls.length, 0);

  const pending = makeHarness(t);
  let ps = createEmptyVipTimingState();
  ps = beginVipTimingAttempt(ps, { action: "gift", at: new Date(DAY0).toISOString(), atMs: DAY0, day: localDayKey(DAY0) });
  saveVipTimingState({ statePath: pending.statePath, state: ps });
  const po = await pending.run(ACTIVE_SYNC);
  assert.equal(po.result.reason, "pending-recovered");
  assert.equal(pending.calls.length, 0);
  assert.equal(pending.state().gift.attempts.at(-1).outcome, "unknown");
  assert.equal(pending.state().gift.pending, null);

  const failed = makeHarness(t);
  let fsState = createEmptyVipTimingState();
  fsState = beginVipTimingAttempt(fsState, { action: "gift", at: new Date(DAY0).toISOString(), atMs: DAY0, day: localDayKey(DAY0) });
  fsState = finishVipTimingAttempt(fsState, { action: "gift", at: new Date(DAY0).toISOString(), atMs: DAY0, accepted: false, error: "failed" });
  saveVipTimingState({ statePath: failed.statePath, state: fsState });
  const fo = await failed.run(ACTIVE_SYNC);
  assert.equal(fo.result.reason, "failed-today-no-retry");
  assert.equal(failed.calls.length, 0);
  const afterCooldown = await failed.run(ACTIVE_SYNC, { nowMs: DAY0 + 31 * 60 * 1000 });
  assert.equal(afterCooldown.result.reason, "failed-today-no-retry");
  assert.equal(failed.calls.length, 0);

  const noLedger = makeHarness(t);
  const request = async (iface, args) => { noLedger.calls.push({ iface, args }); return { value: {} }; };
  const un = await noLedger.run(ACTIVE_SYNC, { request });
  assert.equal(un.result.confirmed, false);
  assert.equal(un.result.accepted, true);
  assert.equal(un.result.reason, "unconfirmed");
  assert.equal(noLedger.calls.length, 1);
  assert.equal(noLedger.state().gift.attempts[0].outcome, "unknown");
  const un2 = await noLedger.run(ACTIVE_SYNC, { request });
  assert.equal(un2.result.reason, "duplicate-today");
  assert.equal(noLedger.calls.length, 1);
});

test("vip-gift 失败：仅 1 次尝试即 failed+冷却，下一次零业务", async (t) => {
  const h = makeHarness(t);
  let n = 0;
  const req = async (iface, args) => { h.calls.push({ iface, args }); n += 1; throw new Error("boom"); };
  const out = await h.run(ACTIVE_SYNC, { request: req });
  assert.equal(out.result.reason, "request-failed");
  assert.equal(out.result.accepted, false);
  assert.equal(h.calls.length, 1);
  const saved = h.state();
  assert.equal(saved.gift.attempts[0].outcome, "failed");
  assert.equal(saved.gift.pending, null);
  const again = await h.run(ACTIVE_SYNC, { request: req });
  assert.equal(again.result.reason, "failed-today-no-retry");
  assert.equal(h.calls.length, 1);
  const later = await h.run(ACTIVE_SYNC, { request: req, nowMs: DAY0 + 31 * 60 * 1000 });
  assert.equal(later.result.reason, "failed-today-no-retry");
  assert.equal(h.calls.length, 1);
});
