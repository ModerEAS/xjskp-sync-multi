// 为紫打call 每日领取线：开关、活动定位、当天一次、跨天再领、失败当天停、致命错误上抛。

import assert from "node:assert/strict";
import test from "node:test";

import {
  YZ_CALL_DAILY_RECV_IFACE,
  autoClaimYzCallDaily,
  findYzCallActivity,
  localDayKey,
} from "./act-yz-call-line.mjs";

// 2026-12-16 11:00 +08
const NOW = Date.UTC(2026, 11, 16, 3, 0, 0);

function syncWithYzCall(overrides = {}) {
  return {
    actTot: {
      map: {
        122: {
          batchId: 122,
          tmpId: 58010001,
          tmpType: 5801,
          status: 1,
          bms: NOW - 86400_000,
          ems: NOW + 86400_000 * 59,
          ...overrides,
        },
        999: { batchId: 999, tmpType: 4301, bms: NOW - 1000, ems: NOW + 1000 },
      },
    },
  };
}

function makeState() {
  return { yzCallDailyLedger: new Map() };
}

function makeWs(calls, handler) {
  return {
    async request(iface, args) {
      calls.push({ iface, args });
      if (handler) return handler();
      return { v: { ok: 1 } };
    },
  };
}

const ON = { claimYzCallDailyRewards: true };

test("开关没显式打开时零请求（默认关 / fail-closed）", async () => {
  const calls = [];
  const result = await autoClaimYzCallDaily(
    makeWs(calls), "tok", syncWithYzCall(), 1, { settings: {} }, makeState(),
  );
  assert.equal(calls.length, 0);
  assert.equal(result.claimed, false);
  assert.equal(result.reason, "setting-disabled");
});

test("从 actTot.map 找得到在期活动：tmpType 5801 → batchId 122", () => {
  const activity = findYzCallActivity(syncWithYzCall(), NOW);
  assert.equal(activity.batchId, 122);
  assert.equal(activity.tmpId, 58010001);
});

test("活动已结束 → 不发请求（不靠本地时间猜）", async () => {
  const calls = [];
  const ended = syncWithYzCall({ bms: NOW - 86400_000 * 90, ems: NOW - 1000 });
  const result = await autoClaimYzCallDaily(
    makeWs(calls), "tok", ended, 1, { settings: ON, nowMs: NOW, ledgerPath: null }, makeState(),
  );
  assert.equal(calls.length, 0);
  assert.equal(result.reason, "no-active-activity");
});

test("同步包没有 actTot → 不发请求", async () => {
  const calls = [];
  const result = await autoClaimYzCallDaily(
    makeWs(calls), "tok", {}, 1, { settings: ON, nowMs: NOW, ledgerPath: null }, makeState(),
  );
  assert.equal(calls.length, 0);
  assert.equal(result.reason, "no-active-activity");
});

test("开场时发一次 dailyRecv，参数只有 batchId", async () => {
  const calls = [];
  const result = await autoClaimYzCallDaily(
    makeWs(calls), "tok", syncWithYzCall(), 3, { settings: ON, nowMs: NOW, ledgerPath: null }, makeState(),
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0].iface, YZ_CALL_DAILY_RECV_IFACE);
  assert.deepEqual(calls[0].args, { batchId: 122 });
  assert.equal(result.claimed, true);
  assert.equal(result.batchId, 122);
});

test("同一天第二次直接跳过，不再发请求", async () => {
  const calls = [];
  const state = makeState();
  const opts = { settings: ON, nowMs: NOW, ledgerPath: null };
  await autoClaimYzCallDaily(makeWs(calls), "tok", syncWithYzCall(), 1, opts, state);
  const second = await autoClaimYzCallDaily(makeWs(calls), "tok", syncWithYzCall(), 2, opts, state);
  assert.equal(calls.length, 1, "同一天最多一次请求");
  assert.equal(second.reason, "already-claimed-today");
});

test("跨天可以再领一次", async () => {
  const calls = [];
  const state = makeState();
  await autoClaimYzCallDaily(makeWs(calls), "tok", syncWithYzCall(), 1, { settings: ON, nowMs: NOW, ledgerPath: null }, state);
  await autoClaimYzCallDaily(makeWs(calls), "tok", syncWithYzCall(), 1, { settings: ON, nowMs: NOW + 86400_000 }, state);
  assert.equal(calls.length, 2);
});

test("服务端拒绝（例如今天已领）→ 当天不再重撞", async () => {
  const calls = [];
  const ws = makeWs(calls, () => {
    const error = new Error("YzCall dailyRecv failed: {\"code\":12}");
    error.errMsg = { code: 12 };
    throw error;
  });
  const state = makeState();
  const opts = { settings: ON, nowMs: NOW, ledgerPath: null };
  const first = await autoClaimYzCallDaily(ws, "tok", syncWithYzCall(), 1, opts, state);
  const second = await autoClaimYzCallDaily(makeWs(calls), "tok", syncWithYzCall(), 2, opts, state);
  assert.equal(first.claimed, false);
  assert.equal(first.reason, "failed");
  assert.equal(calls.length, 1, "失败也当天停，不能每轮重撞");
  assert.equal(second.reason, "already-attempted-today");
});

test("会话过期必须上抛，不能吞", async () => {
  const ws = makeWs([], () => {
    // 与真实回包一致的形态：错误消息里带「会话已过期」
    const error = new Error("gs.usr.lazySync: 会话已过期，请重新登录");
    throw error;
  });
  await assert.rejects(
    () => autoClaimYzCallDaily(ws, "tok", syncWithYzCall(), 1, { settings: ON, nowMs: NOW, ledgerPath: null }, makeState()),
    /会话已过期/,
  );
});

test("自然日键按上海时区划分", () => {
  // 2026-12-16 00:30 +08 → 2026-12-16
  assert.equal(localDayKey(Date.UTC(2026, 11, 15, 16, 30, 0)), "2026-12-16");
  // 2026-12-15 23:30 +08 → 2026-12-15
  assert.equal(localDayKey(Date.UTC(2026, 11, 15, 15, 30, 0)), "2026-12-15");
});

test("跨进程账本落盘：同一天新进程也不再发请求", async () => {
  const fs = await import("node:fs/promises");
  const os = await import("node:os");
  const path = await import("node:path");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "yzcall-"));
  const ledgerPath = path.join(dir, "yz-call-daily.json");
  const calls = [];
  const opts = { settings: ON, nowMs: NOW, ledgerPath };
  const first = await autoClaimYzCallDaily(makeWs(calls), "tok", syncWithYzCall(), 1, opts, makeState());
  assert.equal(first.claimed, true);
  // 模拟新进程：全新的 state（空 Map），只有落盘账本还在
  const second = await autoClaimYzCallDaily(makeWs(calls), "tok", syncWithYzCall(), 1, opts, makeState());
  assert.equal(calls.length, 1, "落盘账本必须阻止同一天第二次请求");
  assert.equal(second.reason, "already-claimed-today");
  await fs.rm(dir, { recursive: true, force: true });
});

test("跨进程账本落盘：失败也当天停（新进程不再撞）", async () => {
  const fs = await import("node:fs/promises");
  const os = await import("node:os");
  const path = await import("node:path");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "yzcall-"));
  const ledgerPath = path.join(dir, "yz-call-daily.json");
  const calls = [];
  const failing = makeWs(calls, () => {
    const error = new Error("YzCall dailyRecv failed: {\"code\":12}");
    error.errMsg = { code: 12 };
    throw error;
  });
  const opts = { settings: ON, nowMs: NOW, ledgerPath };
  const first = await autoClaimYzCallDaily(failing, "tok", syncWithYzCall(), 1, opts, makeState());
  assert.equal(first.reason, "failed");
  const second = await autoClaimYzCallDaily(makeWs(calls), "tok", syncWithYzCall(), 1, opts, makeState());
  assert.equal(calls.length, 1, "失败写盘后，新进程当天也不能再撞");
  assert.equal(second.reason, "already-attempted-today");
  await fs.rm(dir, { recursive: true, force: true });
});
