// DI-4b 视频单失败冷却专项用例：冷却表 videoOrderFailureUntil 由 automationState 持有并通过 state 注入。
//
// 守四件事：① 冷却键怎么拼（boxId 优先、没有就用 kind）；② 只在窗口内算「冷却中」，过期立刻放行；
// ③ 每份 state 各一张表，不是模块级单例（这是 DI 的立身之本）；
// ④ state 不给默认值 —— 漏传必须当场 TypeError，不能静默新建一张表（否则冷却全失效 ⇒ 每轮重发请求）。

import assert from "node:assert/strict";
import test from "node:test";

import { createAutomationState } from "./automation-state.mjs";
import {
  isVideoActionCoolingDown,
  videoOrderCooldownKey,
} from "./special-order-submit-line.mjs";

const MINUTE = 60 * 1000;

test("冷却键：有 boxId 用 boxId，没有就用 kind", () => {
  assert.equal(videoOrderCooldownKey({ videoShareId: 5, boxId: 12, kind: "orderFlower_tips1" }), "video:5:12");
  assert.equal(videoOrderCooldownKey({ videoShareId: 5, boxId: null, kind: "orderFlower_tips1" }), "video:5:orderFlower_tips1");
  assert.equal(videoOrderCooldownKey({ videoShareId: 5, kind: "orderFlower_share" }), "video:5:orderFlower_share");
});

test("冷却窗口内为真、过期立刻放行", () => {
  const state = createAutomationState();
  const action = { isVideoAction: true, videoShareId: 7, boxId: 3, kind: "orderFlower_tips1" };
  const t0 = 1_700_000_000_000;
  assert.equal(isVideoActionCoolingDown(action, state, t0), false, "没失败过就应该是放行");
  state.videoOrderFailureUntil.set(videoOrderCooldownKey(action), t0 + 5 * MINUTE);
  assert.equal(isVideoActionCoolingDown(action, state, t0 + 4 * MINUTE), true, "窗口内应该挡");
  assert.equal(isVideoActionCoolingDown(action, state, t0 + 5 * MINUTE - 1), true, "差 1ms 到期仍挡");
  assert.equal(isVideoActionCoolingDown(action, state, t0 + 5 * MINUTE), false, "到点即放行");
  assert.equal(isVideoActionCoolingDown(action, state, t0 + 6 * MINUTE), false, "过期后一直放行");
});

test("非视频动作永远不查冷却表，也就不可能被挡", () => {
  const state = createAutomationState();
  const now = 1_700_000_000_000;
  state.videoOrderFailureUntil.set("video:7:3", now + 10 * MINUTE);
  assert.equal(isVideoActionCoolingDown({ isVideoAction: false, videoShareId: 7, boxId: 3 }, state, now), false);
  assert.equal(isVideoActionCoolingDown(null, state, now), false);
  assert.equal(isVideoActionCoolingDown(undefined, state, now), false);
});

test("每份 state 各一张冷却表，互不影响", () => {
  const first = createAutomationState();
  const second = createAutomationState();
  assert.ok(first.videoOrderFailureUntil instanceof Map);
  assert.notStrictEqual(first.videoOrderFailureUntil, second.videoOrderFailureUntil, "不能共用同一只 Map");
  const action = { isVideoAction: true, videoShareId: 9, boxId: 1 };
  const now = 1_700_000_000_000;
  first.videoOrderFailureUntil.set(videoOrderCooldownKey(action), now + 5 * MINUTE);
  assert.equal(isVideoActionCoolingDown(action, first, now), true);
  assert.equal(isVideoActionCoolingDown(action, second, now), false, "第一份失败不该拖累第二份");
  assert.equal(first.videoOrderFailureUntil.size, 1);
  assert.equal(second.videoOrderFailureUntil.size, 0);
});

test("漏传 state 当场 TypeError，不会静默新建一张表", () => {
  const action = { isVideoAction: true, videoShareId: 1, boxId: 2 };
  assert.throws(() => isVideoActionCoolingDown(action), TypeError);
  assert.throws(() => isVideoActionCoolingDown(action, undefined), TypeError);
  assert.throws(() => isVideoActionCoolingDown(action, {}), TypeError, "字段名写错也要报，不能返回「未冷却」");
});
