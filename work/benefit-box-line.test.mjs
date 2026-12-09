// DI-1 专项用例：福利宝箱领取线的状态注入行为。
// 目的：证明「状态由调用方注入」后，冷却、冷却解除、实例隔离、漏传必炸四条口径都成立。
// 这些用例是**新增**的，不改任何既有断言（见 docs/specs/2026-12-09-dryrun-state-di/spec.md §4.2）。

import assert from "node:assert/strict";
import test from "node:test";

import { BENEFIT_BOX_FAILURE_COOLDOWN_MS } from "./automation-settings-defaults.mjs";
import { autoReceiveBenefitBox } from "./benefit-box-line.mjs";
import { BENEFIT_BOX_IFACES } from "./benefit-box-state.mjs";
import { createAutomationState } from "./automation-state.mjs";

const NOW = Date.parse("2026-12-03T23:30:00+08:00");
const TOKEN = "test-token";

/** 同步包：drawCnt=2 且刚重置 ⇒ 有 2 个可领宝箱，但不会随时间继续增长。 */
function makeSyncWithBoxes() {
  return {
    benefitBoxTot: {
      benefitBox: { drawCnt: 2, resetCntTime: new Date(NOW).toISOString() },
    },
  };
}

/** 同步包：领完之后 drawCnt 归零，避免同一轮里无限继续领。 */
// 注意：假 ws 必须回协议原始形状 { v: ... }（washResponse 读的是 raw.v，不是 raw.value）。
function makeEmptySync() {
  return {
    benefitBoxTot: {
      benefitBox: { drawCnt: 0, resetCntTime: new Date(NOW).toISOString() },
    },
  };
}

/** 记录请求序列的假 ws；responder 决定每次请求成功还是失败。 */
function makeWs(responder) {
  const calls = [];
  return {
    calls,
    async request(iface, arg) {
      calls.push({ iface, arg });
      return responder(iface, arg, calls.length);
    },
  };
}

function drawCalls(ws) {
  return ws.calls.filter((call) => call.iface === BENEFIT_BOX_IFACES.draw).length;
}

test("benefit box: a failed draw writes a cooldown into the injected state", async () => {
  const state = createAutomationState();
  const ws = makeWs(() => {
    throw new Error("business reject");
  });
  const result = await autoReceiveBenefitBox(ws, TOKEN, makeSyncWithBoxes(), 1, { nowMs: NOW }, state);

  assert.equal(drawCalls(ws), 1);
  assert.equal(result.failedActions.length, 1);
  assert.equal(state.benefitBoxFailureUntil.size, 1);
  const blockedUntil = state.benefitBoxFailureUntil.get(BENEFIT_BOX_IFACES.draw);
  assert.equal(typeof blockedUntil, "number");
  assert.ok(blockedUntil >= Date.now() + BENEFIT_BOX_FAILURE_COOLDOWN_MS - 1000);
});

test("benefit box: a cooldown in the injected state suppresses the next call entirely", async () => {
  const state = createAutomationState();
  const failingWs = makeWs(() => {
    throw new Error("business reject");
  });
  await autoReceiveBenefitBox(failingWs, TOKEN, makeSyncWithBoxes(), 1, { nowMs: NOW }, state);
  assert.equal(drawCalls(failingWs), 1);

  // 同一份 state 立刻再跑一轮：冷却未过期 ⇒ 一个请求都不许发。
  const secondWs = makeWs(() => ({ v: makeEmptySync() }));
  const second = await autoReceiveBenefitBox(secondWs, TOKEN, makeSyncWithBoxes(), 2, { nowMs: NOW }, state);

  assert.equal(secondWs.calls.length, 0);
  assert.equal(second.receivedCount, 0);
  assert.equal(second.failedActions.length, 0);
  assert.equal(second.benefitBoxStatus.status, "ready");
});

test("benefit box: expiring the cooldown lets the next call request again", async () => {
  const state = createAutomationState();
  const failingWs = makeWs(() => {
    throw new Error("business reject");
  });
  await autoReceiveBenefitBox(failingWs, TOKEN, makeSyncWithBoxes(), 1, { nowMs: NOW }, state);

  // 把冷却时间改到过去，模拟「冷却已过期」。
  state.benefitBoxFailureUntil.set(BENEFIT_BOX_IFACES.draw, Date.now() - 1);

  const secondWs = makeWs(() => ({ v: makeEmptySync() }));
  const second = await autoReceiveBenefitBox(secondWs, TOKEN, makeSyncWithBoxes(), 2, { nowMs: NOW }, state);

  assert.equal(drawCalls(secondWs), 1);
  assert.equal(second.receivedCount, 1);
  assert.equal(second.failedActions.length, 0);
});

test("benefit box: a successful draw clears the cooldown it previously recorded", async () => {
  const state = createAutomationState();
  // 先人为放一条未来的冷却，再让它成功一次 ⇒ 成功路径应把该条删掉。
  state.benefitBoxFailureUntil.set(BENEFIT_BOX_IFACES.draw, Date.now() - 1);
  const ws = makeWs(() => ({ v: makeEmptySync() }));

  const result = await autoReceiveBenefitBox(ws, TOKEN, makeSyncWithBoxes(), 1, { nowMs: NOW }, state);

  assert.equal(drawCalls(ws), 1);
  assert.equal(result.receivedCount, 1);
  assert.equal(state.benefitBoxFailureUntil.size, 0);
});

test("benefit box: two different cycle states do not share any cooldown", async () => {
  const firstState = createAutomationState();
  const failingWs = makeWs(() => {
    throw new Error("business reject");
  });
  await autoReceiveBenefitBox(failingWs, TOKEN, makeSyncWithBoxes(), 1, { nowMs: NOW }, firstState);
  assert.equal(firstState.benefitBoxFailureUntil.size, 1);

  // 另一份 state 必须看不到上一份写入的冷却（证明状态没有被做成模块级单例）。
  const secondState = createAutomationState();
  assert.equal(secondState.benefitBoxFailureUntil.size, 0);
  const secondWs = makeWs(() => ({ v: makeEmptySync() }));
  const second = await autoReceiveBenefitBox(secondWs, TOKEN, makeSyncWithBoxes(), 1, { nowMs: NOW }, secondState);

  assert.equal(drawCalls(secondWs), 1);
  assert.equal(second.receivedCount, 1);
});

test("benefit box: a missing state throws instead of silently creating a fresh one", async () => {
  const ws = makeWs(() => ({ v: makeEmptySync() }));

  await assert.rejects(
    () => autoReceiveBenefitBox(ws, TOKEN, makeSyncWithBoxes(), 1, { nowMs: NOW }, undefined),
    (error) => error instanceof TypeError,
  );
  // 关键：抛错必须发生在发请求之前，否则就成了「请求已发出、冷却没记上」。
  assert.equal(ws.calls.length, 0);
});
