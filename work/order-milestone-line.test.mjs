// DI-2 里程碑专项用例：居民订单里程碑档位冷却表的状态注入行为。
// 目的：证明「档位冷却由调用方注入」后，冷却生效、冷却解除、实例隔离、漏传必炸四条口径都成立。
// 这些用例是**新增**的，不改任何既有断言（见 docs/specs/2026-12-09-dryrun-state-di/spec.md §4.2）。

import assert from "node:assert/strict";
import test from "node:test";

import { createAutomationState } from "./automation-state.mjs";
import {
  ORDER_MILESTONE_TEST_CONFIG,
  makeOrderMilestoneSync,
  raw,
} from "./fixtures/cycle-test-helpers.mjs";
import { autoReceiveOrderMilestones } from "./order-milestone-line.mjs";

const NOW = Date.parse("2026-06-16T02:00:00.000Z");
const TOKEN = "test-token";

/** 当日完成 20 单：只有 15 档可领，失败后没有别的档位可替代。 */
function syncWithOnlyFirstTier() {
  return makeOrderMilestoneSync([20, 0, 0]);
}

/** 记录请求序列的假 ws；recvOrderRwd 按 responder 决定成功或失败。 */
function makeWs(responder) {
  const calls = [];
  return {
    calls,
    async request(iface, args) {
      calls.push({ iface, args });
      if (iface === "gs.orderFlower.enter") return raw({});
      if (iface === "gs.orderFlower.recvOrderRwd") return responder(iface, args);
      throw new Error(`unexpected iface ${iface}`);
    },
  };
}

function rewardCalls(ws) {
  return ws.calls.filter((call) => call.iface === "gs.orderFlower.recvOrderRwd").length;
}

const OPTIONS = { nowMs: NOW, orderMilestoneConfig: ORDER_MILESTONE_TEST_CONFIG };

test("order milestone: a failed tier writes a cooldown into the injected state", async () => {
  const state = createAutomationState();
  const ws = makeWs(() => {
    throw new Error("orderFlower.recvOrderRwd failed: 未进入居民订单面板");
  });
  const result = await autoReceiveOrderMilestones(ws, TOKEN, syncWithOnlyFirstTier(), 1, OPTIONS, state);

  assert.equal(rewardCalls(ws), 1);
  assert.equal(result.failedActions.length, 1);
  assert.equal(state.orderMilestoneFailureUntil.size, 1);
  assert.equal(typeof state.orderMilestoneFailureUntil.get(1), "number");
});

test("order milestone: a cooldown in the injected state suppresses the next round entirely", async () => {
  const state = createAutomationState();
  const failingWs = makeWs(() => {
    throw new Error("orderFlower.recvOrderRwd failed: 未进入居民订单面板");
  });
  await autoReceiveOrderMilestones(failingWs, TOKEN, syncWithOnlyFirstTier(), 1, OPTIONS, state);
  assert.equal(rewardCalls(failingWs), 1);

  // 同一份 state 立刻再跑一轮：冷却未过期 ⇒ 一个领取请求都不许发。
  const secondWs = makeWs(() => raw({}));
  const second = await autoReceiveOrderMilestones(secondWs, TOKEN, syncWithOnlyFirstTier(), 2, OPTIONS, state);

  assert.equal(rewardCalls(secondWs), 0);
  assert.equal(second.receivedCount, 0);
  assert.equal(second.failedActions.length, 0);
});

test("order milestone: expiring the cooldown lets the next round request again", async () => {
  const state = createAutomationState();
  const failingWs = makeWs(() => {
    throw new Error("orderFlower.recvOrderRwd failed: 未进入居民订单面板");
  });
  await autoReceiveOrderMilestones(failingWs, TOKEN, syncWithOnlyFirstTier(), 1, OPTIONS, state);

  // 把冷却时间改到过去，模拟「冷却已过期」。
  state.orderMilestoneFailureUntil.set(1, Date.now() - 1);

  const secondWs = makeWs(() => raw({}));
  const second = await autoReceiveOrderMilestones(secondWs, TOKEN, syncWithOnlyFirstTier(), 2, OPTIONS, state);

  assert.equal(rewardCalls(secondWs), 1);
  assert.equal(second.receivedCount, 1);
  assert.equal(second.failedActions.length, 0);
});

test("order milestone: two different states do not share any cooldown", async () => {
  const firstState = createAutomationState();
  const failingWs = makeWs(() => {
    throw new Error("orderFlower.recvOrderRwd failed: 未进入居民订单面板");
  });
  await autoReceiveOrderMilestones(failingWs, TOKEN, syncWithOnlyFirstTier(), 1, OPTIONS, firstState);
  assert.equal(firstState.orderMilestoneFailureUntil.size, 1);

  // 另一份 state 必须看不到上一份写入的冷却（证明状态没有被做成模块级单例）。
  const secondState = createAutomationState();
  assert.equal(secondState.orderMilestoneFailureUntil.size, 0);
  assert.equal(secondState.benefitBoxFailureUntil.size, 0);
  const secondWs = makeWs(() => raw({}));
  const second = await autoReceiveOrderMilestones(secondWs, TOKEN, syncWithOnlyFirstTier(), 1, OPTIONS, secondState);

  assert.equal(rewardCalls(secondWs), 1);
  assert.equal(second.receivedCount, 1);
});

test("order milestone: a missing state throws before any request is sent", async () => {
  const ws = makeWs(() => raw({}));

  await assert.rejects(
    () => autoReceiveOrderMilestones(ws, TOKEN, syncWithOnlyFirstTier(), 1, OPTIONS, undefined),
    (error) => error instanceof TypeError,
  );
  // 关键：抛错必须发生在发请求之前，否则就成了「请求已发出、冷却没记上」。
  assert.equal(ws.calls.length, 0);
});
