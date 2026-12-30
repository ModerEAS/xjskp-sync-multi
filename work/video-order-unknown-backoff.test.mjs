// r102 离线回归：视频订单分享的 gs.usr.share 结构化未知码（如 5201）复用
// per-shareId 持久退避；真实 autoSubmitSpecialOrders 调用点 + 假 ws，不发真实请求。
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { createAutomationState } from "./automation-state.mjs";
import { getSpecialOrderRefreshDateKey } from "./garden-special-order-refresh.mjs";
import { autoSubmitSpecialOrders, isVideoActionCoolingDown } from "./special-order-submit-line.mjs";
import {
  VIDEO_SHARE_UNKNOWN_BACKOFF_DELAYS_MS,
  VIDEO_SHARE_UNKNOWN_BACKOFF_VERSION,
  hydrateUnknownShareBackoff,
} from "./video-share-unknown-backoff.mjs";
import { claimVideoShareWithThrottle } from "./video-share-line.mjs";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const BASE = Date.parse("2026-12-20T04:00:00.000Z");
const ENV_KEYS = [
  "STATUS_DOC_DIR",
  "ORDER_STATUS_JSON_PATH",
  "AUTO_SUBMIT_VIDEO_ORDERS",
  "AUTO_SUBMIT_SPECIAL_ORDERS",
  "VIDEO_ORDER_MAX_PER_CYCLE",
  "VIDEO_SHARE_UNKNOWN_BACKOFF_DIR",
];

function setupHarness(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "r102-order-backoff-"));
  const statusDir = path.join(root, "status");
  const backoffDir = path.join(root, "backoff");
  const savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  const originalLog = console.log;
  const originalWarn = console.warn;
  process.env.STATUS_DOC_DIR = statusDir;
  process.env.ORDER_STATUS_JSON_PATH = path.join(statusDir, "order-status.json");
  process.env.AUTO_SUBMIT_VIDEO_ORDERS = "1";
  process.env.AUTO_SUBMIT_SPECIAL_ORDERS = "0";
  process.env.VIDEO_ORDER_MAX_PER_CYCLE = "3";
  delete process.env.VIDEO_SHARE_UNKNOWN_BACKOFF_DIR;
  console.log = () => {};
  console.warn = () => {};
  t.after(() => {
    console.log = originalLog;
    console.warn = originalWarn;
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    fs.rmSync(root, { recursive: true, force: true });
  });
  return { root, statusDir, backoffDir };
}

function syncAt(now, boxes = [401]) {
  const iso = new Date(now - 60 * 1000).toISOString();
  const orderMap = {};
  for (const [index, boxId] of boxes.entries()) {
    orderMap[boxId] = {
      npcId: 8,
      dialogId: index + 1,
      isVideo: 1,
      videoRwd: { 1: 4 },
      cTime: iso,
      cdTime: iso,
    };
  }
  return {
    $usrTot: {
      data: { bag: {} },
      cntMap: {
        105: { type: 105, tdyCnt: 0, rTime: iso },
        109: { type: 109, tdyCnt: 0, rTime: iso },
        116: { type: 116, tdyCnt: 0, rTime: iso },
      },
    },
    orderFlowerTot: { orderFlower: { orderMap } },
  };
}

function makeWs(handler) {
  const calls = [];
  return {
    calls,
    async request(iface, args) {
      calls.push({ iface, args });
      return handler({ iface, args, calls });
    },
  };
}

const reject5201 = () => ({ m: { code: 5201, args: [] } });
const rejectTerminal12 = () => ({ m: { code: 12, args: [] } });
const accept = () => ({ v: {} });

function passiveRuntime() {
  return {
    bind() {},
    capability() {
      return { ready: false, enabled: false };
    },
    cancelTriggerReservation() {},
  };
}

async function submit(h, ws, state, now, options = {}) {
  const {
    boxes = [401],
    runtime = passiveRuntime(),
    unknownBackoffDir = h.backoffDir,
  } = options;
  const dateKey = getSpecialOrderRefreshDateKey(now);
  // 旧实现用 Date.now 写 5 分钟表；冻结到同一动作时钟，让保留旧行为的回归在实现前也应是绿。
  const originalDateNow = Date.now;
  Date.now = () => now;
  try {
    return await autoSubmitSpecialOrders(
      ws,
      "offline-fixture-token",
      syncAt(now, boxes),
      1,
      runtime,
      null,
      {
        flowerNames: {},
        nowMs: now,
        residentOrderDailyTarget: 1,
        specialOrderRefreshState: { observedDateKey: dateKey, refreshedDateKey: dateKey },
        unknownBackoffDir,
      },
      state,
    );
  } finally {
    Date.now = originalDateNow;
  }
}

function backoffFile(h) {
  return path.join(h.backoffDir, "share-5.json");
}

function assertNoQuotaWrites(state) {
  assert.equal(state.videoShareConfirmedUsage.size, 0, "不得写视频确认成功用量（额度账）");
  assert.equal(state.videoShareConfirmedUsageGuard.size, 0);
  assert.equal(state.videoShareClaimCache.size, 0, "不得写普通分享最小间隔/去重缓存");
  assert.equal(state.videoShareClaimCooldownUntil.size, 0, "不得写普通分享冷却表");
}

test("5201：首次写 shareId5 持久退避，限制内停发、到期一次，同码升到 24h 封顶且跨重启续档", async (t) => {
  const h = setupHarness(t);
  const state = createAutomationState();
  const ws = makeWs(reject5201);
  const t0 = BASE;

  await submit(h, ws, state, t0);
  assert.equal(ws.calls.length, 1);
  assert.equal(ws.calls[0].iface, "gs.usr.share");
  assert.deepEqual(ws.calls[0].args, { shareId: 5, ext: { opType: 1, id: 401 } });
  assert.deepEqual(state.videoShareUnknownBackoff.get(5), {
    code: "5201", count: 1, untilMs: t0 + 10 * MINUTE,
  });
  assert.equal(state.videoOrderFailureUntil.size, 0, "结构化未知码不再只写旧动作级 5 分钟表");
  assert.equal(fs.existsSync(backoffFile(h)), true);
  assert.deepEqual(fs.readdirSync(h.backoffDir), ["share-5.json"]);
  assertNoQuotaWrites(state);

  const firstExpiry = state.videoShareUnknownBackoff.get(5).untilMs;
  const restarted = createAutomationState();
  await submit(h, ws, restarted, firstExpiry - 1);
  assert.equal(ws.calls.length, 1, "重启后从同一持久账本读到退避，窗口内不发请求");
  assert.deepEqual(restarted.videoShareUnknownBackoff.get(5), {
    code: "5201", count: 1, untilMs: firstExpiry,
  });

  let record = restarted.videoShareUnknownBackoff.get(5);
  let expectedCalls = 1;
  for (let nextCount = 2; nextCount <= 5; nextCount += 1) {
    const expiry = record.untilMs;
    await submit(h, ws, restarted, expiry - 1);
    assert.equal(ws.calls.length, expectedCalls, "未到期仍停发");
    await submit(h, ws, restarted, expiry);
    expectedCalls += 1;
    assert.equal(ws.calls.length, expectedCalls, "恰好到期只恢复一次尝试");
    record = restarted.videoShareUnknownBackoff.get(5);
    const delay = VIDEO_SHARE_UNKNOWN_BACKOFF_DELAYS_MS[
      Math.min(nextCount - 1, VIDEO_SHARE_UNKNOWN_BACKOFF_DELAYS_MS.length - 1)
    ];
    assert.deepEqual(record, { code: "5201", count: nextCount, untilMs: expiry + delay });
  }
  assert.equal(record.count, 5);
  const persisted = JSON.parse(fs.readFileSync(backoffFile(h), "utf8"));
  assert.deepEqual(persisted, {
    version: VIDEO_SHARE_UNKNOWN_BACKOFF_VERSION, shareId: 5, ...record,
  });
  assert.equal(ws.calls.every((call) => call.iface === "gs.usr.share"
    && call.args.shareId === 5 && call.args.ext.id === 401), true);
  assert.equal(restarted.videoOrderFailureUntil.size, 0);
  assertNoQuotaWrites(restarted);
});

test("成功：checkpoint 完成前共享退避仍在，完成后清内存/磁盘且不记成功额度", async (t) => {
  const h = setupHarness(t);
  const state = createAutomationState();
  let succeed = false;
  const ws = makeWs(() => (succeed ? accept() : reject5201()));
  await submit(h, ws, state, BASE);
  const expiry = state.videoShareUnknownBackoff.get(5).untilMs;
  assert.equal(fs.existsSync(backoffFile(h)), true);

  succeed = true;
  let fileExistedAtCheckpoint = false;
  const runtime = {
    bind() {
      fileExistedAtCheckpoint = fs.existsSync(backoffFile(h));
    },
    capability() {
      return { ready: false, enabled: false };
    },
    cancelTriggerReservation() {},
  };
  const result = await submit(h, ws, state, expiry, { runtime });
  assert.equal(ws.calls.length, 2);
  assert.equal(fileExistedAtCheckpoint, true, "checkpoint 前不得提前清掉持久退避");
  assert.equal(result.submittedCount, 1);
  assert.equal(result.failedActions.length, 0);
  assert.equal(state.videoShareUnknownBackoff.has(5), false);
  assert.equal(fs.existsSync(backoffFile(h)), false);
  assert.equal(state.videoOrderFailureUntil.size, 0);
  assertNoQuotaWrites(state);

  const fresh = createAutomationState();
  const hydrated = hydrateUnknownShareBackoff({
    map: fresh.videoShareUnknownBackoff, shareId: 5, backoffDir: h.backoffDir, nowMs: expiry,
  });
  assert.equal(hydrated.status, "missing");
  assert.equal(hydrated.record, null);
});

test("checkpoint 抛错：不清共享退避，仍落旧动作级 5 分钟冷却，不算提交成功", async (t) => {
  const h = setupHarness(t);
  const state = createAutomationState();
  let succeed = false;
  const ws = makeWs(() => (succeed ? accept() : reject5201()));
  await submit(h, ws, state, BASE);
  const expiry = state.videoShareUnknownBackoff.get(5).untilMs;

  succeed = true;
  let bound = false;
  let thrown = false;
  const runtime = {
    bind() {
      bound = true;
    },
    capability() {
      if (bound && !thrown) {
        thrown = true;
        throw new Error("checkpoint failed after share reply");
      }
      return { ready: false, enabled: false };
    },
    cancelTriggerReservation() {},
  };
  const result = await submit(h, ws, state, expiry, { runtime });
  assert.equal(ws.calls.length, 2);
  assert.equal(result.submittedCount, 0);
  assert.equal(result.failedActions.length, 1);
  assert.deepEqual(state.videoShareUnknownBackoff.get(5), {
    code: "5201", count: 1, untilMs: expiry,
  });
  assert.equal(fs.existsSync(backoffFile(h)), true);
  assert.equal(state.videoOrderFailureUntil.get("video:5:401"), expiry + 5 * MINUTE);
  assertNoQuotaWrites(state);
});

test("明确终态：清共享未知 streak，但该失败本身仍走旧动作级 5 分钟冷却", async (t) => {
  const h = setupHarness(t);
  const state = createAutomationState();
  let mode = "5201";
  const ws = makeWs(() => {
    if (mode === "5201") return reject5201();
    if (mode === "terminal") return rejectTerminal12();
    return accept();
  });
  await submit(h, ws, state, BASE);
  const expiry = state.videoShareUnknownBackoff.get(5).untilMs;
  assert.equal(fs.existsSync(backoffFile(h)), true);

  mode = "terminal";
  const terminal = await submit(h, ws, state, expiry);
  assert.equal(ws.calls.length, 2);
  assert.equal(terminal.submittedCount, 0);
  assert.equal(terminal.failedActions.length, 1);
  assert.equal(state.videoShareUnknownBackoff.has(5), false);
  assert.equal(fs.existsSync(backoffFile(h)), false);
  assert.equal(state.videoOrderFailureUntil.get("video:5:401"), expiry + 5 * MINUTE);
  assertNoQuotaWrites(state);

  await submit(h, ws, state, expiry + 5 * MINUTE - 1);
  assert.equal(ws.calls.length, 2, "终态后的旧冷却窗口内不重试");
  mode = "ok";
  const recovered = await submit(h, ws, state, expiry + 5 * MINUTE);
  assert.equal(ws.calls.length, 3);
  assert.equal(recovered.submittedCount, 1);
  assert.equal(state.videoOrderFailureUntil.size, 0);
  assert.equal(state.videoShareUnknownBackoff.size, 0);
});

test("旧内存冷却按订单动作隔离：401 的普通失败不误伤同 shareId5 的 402", async (t) => {
  const h = setupHarness(t);
  const state = createAutomationState();
  let fail401 = true;
  const ws = makeWs(({ args }) => {
    if (args?.ext?.id === 401 && fail401) throw new Error("temporary transport hiccup");
    return accept();
  });
  const first = await submit(h, ws, state, BASE);
  assert.deepEqual(ws.calls.map((call) => call.args.ext.id), [401]);
  assert.equal(first.submittedCount, 0);
  assert.equal(first.failedActions.length, 1);
  assert.deepEqual([...state.videoOrderFailureUntil], [["video:5:401", BASE + 5 * MINUTE]]);
  assert.equal(state.videoShareUnknownBackoff.size, 0);
  assert.equal(fs.existsSync(h.backoffDir), false);

  const otherAction = await submit(h, ws, state, BASE + MINUTE, { boxes: [402] });
  assert.deepEqual(ws.calls.map((call) => call.args.ext.id), [401, 402]);
  assert.equal(otherAction.submittedCount, 1, "401 的冷却不应挡住另一个订单动作 402");
  assert.deepEqual([...state.videoOrderFailureUntil], [["video:5:401", BASE + 5 * MINUTE]]);

  await submit(h, ws, state, BASE + MINUTE);
  assert.equal(ws.calls.length, 2, "401 自己的旧冷却窗口内仍不重试");

  fail401 = false;
  await submit(h, ws, state, BASE + 5 * MINUTE);
  assert.deepEqual(ws.calls.map((call) => call.args.ext.id), [401, 402, 401]);
  assert.equal(state.videoOrderFailureUntil.size, 0);
});

test("5201 按 shareId 级退避：同 shareId5 的 402 不绕过，其他 shareId 不受影响，到期可恢复", async (t) => {
  const h = setupHarness(t);
  const state = createAutomationState();
  let succeed = false;
  const ws = makeWs(() => (succeed ? accept() : reject5201()));
  const first = await submit(h, ws, state, BASE);
  assert.deepEqual(ws.calls.map((call) => call.args.ext.id), [401]);
  assert.equal(first.submittedCount, 0);
  assert.equal(first.failedActions.length, 1);
  assert.deepEqual(state.videoShareUnknownBackoff.get(5), {
    code: "5201", count: 1, untilMs: BASE + 10 * MINUTE,
  });
  assert.equal(state.videoOrderFailureUntil.size, 0);
  assert.equal(isVideoActionCoolingDown(
    { isVideoAction: true, videoShareId: 19, boxId: null, kind: "satin" }, state, BASE + MINUTE,
  ), false, "其他 shareId 的动作不误伤");

  const blockedOtherAction = await submit(h, ws, state, BASE + MINUTE, { boxes: [402] });
  assert.equal(ws.calls.length, 1, "同 shareId5 的另一个订单动作 402 也必须停发，不能绕过");
  assert.equal(blockedOtherAction.submittedCount, 0);
  assert.equal(blockedOtherAction.failedActions.length, 0);

  succeed = true;
  const recovered402 = await submit(h, ws, state, BASE + 10 * MINUTE, { boxes: [402] });
  assert.deepEqual(ws.calls.map((call) => call.args.ext.id), [401, 402]);
  assert.equal(recovered402.submittedCount, 1);
  assert.equal(state.videoShareUnknownBackoff.size, 0);
  assert.equal(fs.existsSync(backoffFile(h)), false);
  assert.equal(state.videoOrderFailureUntil.size, 0);
  const recovered401 = await submit(h, ws, state, BASE + 10 * MINUTE);
  assert.deepEqual(ws.calls.map((call) => call.args.ext.id), [401, 402, 401]);
  assert.equal(recovered401.submittedCount, 1);
});

test("普通分享入口共享 shareId5：订单路径写的 5201 退避会被普通路径跨状态读到并停发", async (t) => {
  const h = setupHarness(t);
  const orderState = createAutomationState();
  const orderWs = makeWs(reject5201);
  await submit(h, orderWs, orderState, BASE);
  assert.equal(orderWs.calls.length, 1);

  const shareState = createAutomationState();
  const shareWs = makeWs(accept);
  const result = await claimVideoShareWithThrottle(
    shareWs, "offline-fixture-token", 5, 1, shareState, {},
    { clock: () => BASE + MINUTE, env: {}, unknownBackoffDir: h.backoffDir },
  );
  assert.equal(shareWs.calls.length, 0);
  assert.equal(result.skipped, true);
  assert.equal(result.cooldown, true);
  assert.equal(result.cooldownUntil, BASE + 10 * MINUTE);
  assert.deepEqual(shareState.videoShareUnknownBackoff.get(5), {
    code: "5201", count: 1, untilMs: BASE + 10 * MINUTE,
  });
});

test("普通分享入口写 shareId5 5201 后，订单路径初轮及新状态读取都不绕过冷却", async (t) => {
  const h = setupHarness(t);
  const shareState = createAutomationState();
  const shareWs = makeWs(reject5201);
  await claimVideoShareWithThrottle(
    shareWs, "offline-fixture-token", 5, 1, shareState, {},
    { clock: () => BASE, env: {}, unknownBackoffDir: h.backoffDir },
  );
  assert.equal(shareWs.calls.length, 1);
  assert.deepEqual(shareState.videoShareUnknownBackoff.get(5), {
    code: "5201", count: 1, untilMs: BASE + 10 * MINUTE,
  });

  const orderState = createAutomationState();
  const orderWs = makeWs(reject5201);
  const blocked = await submit(h, orderWs, orderState, BASE + MINUTE);
  assert.equal(orderWs.calls.length, 0);
  assert.equal(blocked.submittedCount, 0);
  assert.equal(blocked.failedActions.length, 0);
  assert.deepEqual(orderState.videoShareUnknownBackoff.get(5), {
    code: "5201", count: 1, untilMs: BASE + 10 * MINUTE,
  });
  assert.equal(orderState.videoOrderFailureUntil.size, 0);

  await submit(h, orderWs, orderState, BASE + 10 * MINUTE);
  assert.equal(orderWs.calls.length, 1);
  assert.deepEqual(orderState.videoShareUnknownBackoff.get(5), {
    code: "5201", count: 2, untilMs: BASE + 70 * MINUTE,
  });
});

test("普通未归类超时文案仍只走旧动作级 5 分钟内存冷却", async (t) => {
  const h = setupHarness(t);
  const state = createAutomationState();
  const ws = makeWs(() => {
    throw new Error("request timed out");
  });
  const first = await submit(h, ws, state, BASE);
  assert.equal(ws.calls.length, 1);
  assert.equal(first.failedActions.length, 1);
  assert.deepEqual([...state.videoOrderFailureUntil], [["video:5:401", BASE + 5 * MINUTE]]);
  assert.equal(state.videoShareUnknownBackoff.size, 0);
  assert.equal(fs.existsSync(h.backoffDir), false);
  assertNoQuotaWrites(state);

  await submit(h, ws, state, BASE + 5 * MINUTE - 1);
  assert.equal(ws.calls.length, 1);
  await submit(h, ws, state, BASE + 5 * MINUTE);
  assert.equal(ws.calls.length, 2);
  assert.equal(state.videoShareUnknownBackoff.size, 0);
  assert.equal(state.videoOrderFailureUntil.get("video:5:401"), BASE + 10 * MINUTE);
});

test("非结构化网关文本失败仍只走旧动作级 5 分钟内存冷却", async (t) => {
  const h = setupHarness(t);
  const state = createAutomationState();
  const ws = makeWs(() => ({ m: "backend temporarily unavailable" }));
  await submit(h, ws, state, BASE);
  assert.equal(ws.calls.length, 1);
  assert.deepEqual([...state.videoOrderFailureUntil], [["video:5:401", BASE + 5 * MINUTE]]);
  assert.equal(state.videoShareUnknownBackoff.size, 0);
  assert.equal(fs.existsSync(h.backoffDir), false);
  assertNoQuotaWrites(state);

  await submit(h, ws, state, BASE + 5 * MINUTE - 1);
  assert.equal(ws.calls.length, 1);
  await submit(h, ws, state, BASE + 5 * MINUTE);
  assert.equal(ws.calls.length, 2);
});

test("已识别的 WS request timeout 仍按旧分支直接抛出，不落入任何冷却也不写退避", async (t) => {
  const h = setupHarness(t);
  const state = createAutomationState();
  const ws = makeWs(() => {
    throw new Error("WS request timeout waiting for gs.usr.share");
  });
  await assert.rejects(() => submit(h, ws, state, BASE), /WS request timeout/);
  assert.equal(ws.calls.length, 1);
  assert.equal(state.videoOrderFailureUntil.size, 0);
  assert.equal(state.videoShareUnknownBackoff.size, 0);
  assert.equal(fs.existsSync(h.backoffDir), false);
});
