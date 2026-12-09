// DI-3b 订单侧视频奖励 path B 专项用例：**只打一次说明日志**的标志由调用方注入。
// 这条线的语义不是冷却、也不是限次，而是「别重复刷屏」；所以用例守的是
// 「同一个状态只打一次」这条口径没有被改成「每调用一次打一次」。

import assert from "node:assert/strict";
import test from "node:test";

import { createAutomationState } from "./automation-state.mjs";
import { claimVideoOrderRewards } from "./video-order-line.mjs";

const TOKEN = "test-token";

function makeWs() {
  const calls = [];
  return {
    calls,
    async request(iface) {
      calls.push(iface);
      throw new Error(`path B 永不发请求，却发了 ${iface}`);
    },
  };
}

/** 抓一段 console.log，返回「打了几条」与还原函数。 */
function captureLogs() {
  const original = console.log;
  const lines = [];
  console.log = (entry) => { lines.push(entry); };
  return { lines, restore: () => { console.log = original; } };
}

test("video order path B: one state logs the explanation only once", async () => {
  const state = createAutomationState();
  const ws = makeWs();
  const cap = captureLogs();
  try {
    await claimVideoOrderRewards(ws, TOKEN, {}, 1, state);
    await claimVideoOrderRewards(ws, TOKEN, {}, 2, state);
    await claimVideoOrderRewards(ws, TOKEN, {}, 3, state);
  } finally {
    cap.restore();
  }

  // 「全局只打一次」的口径：三次调用只出一行日志。
  const notWired = cap.lines
    .map((line) => { try { return JSON.parse(line); } catch { return null; } })
    .filter((entry) => entry && entry.step === "videoOrderPathBNotWired");
  assert.equal(notWired.length, 1);
  assert.equal(notWired[0].cycle, 1);
  assert.equal(state.videoOrderPathBWarned.value, true);
  assert.equal(ws.calls.length, 0);
});

test("video order path B: each state has its own warning flag", async () => {
  const firstState = createAutomationState();
  const secondState = createAutomationState();
  const ws = makeWs();
  const cap = captureLogs();
  try {
    await claimVideoOrderRewards(ws, TOKEN, {}, 1, firstState);
    await claimVideoOrderRewards(ws, TOKEN, {}, 2, secondState);
  } finally {
    cap.restore();
  }

  // 两份额外状态各打一行 —— 这与改前一致：主文件被 ?cache-bust 成多份时，每份本来各有一个标志，
  // 每份各打一次；生产里只有一份 dryrun，所以宏观上仍然是「全局只打一次」。
  const notWired = cap.lines
    .map((line) => { try { return JSON.parse(line); } catch { return null; } })
    .filter((entry) => entry && entry.step === "videoOrderPathBNotWired");
  assert.equal(notWired.length, 2);
  assert.equal(firstState.videoOrderPathBWarned.value, true);
  assert.equal(secondState.videoOrderPathBWarned.value, true);
  assert.equal(ws.calls.length, 0);
});

test("video order path B: a missing state throws before logging anything", async () => {
  const ws = makeWs();
  const cap = captureLogs();
  let error = null;
  try {
    await claimVideoOrderRewards(ws, TOKEN, {}, 1, undefined);
  } catch (caught) {
    error = caught;
  } finally {
    cap.restore();
  }

  assert.ok(error instanceof TypeError);
  assert.equal(cap.lines.length, 0);
  assert.equal(ws.calls.length, 0);
});
