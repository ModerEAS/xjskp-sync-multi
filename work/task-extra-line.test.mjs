// DI-3c 周活跃 + 成长之路宝箱线专项用例：领取记账本由调用方注入。
//
// 这一批只证明「记账本确实来自注入的状态」这一件事 —— 冷却/上限/白名单那些判定本身
// 已经在对应的 *-state.test.mjs 里覆盖过了（那些用例是把 tracker 直接传进 runXxxRound）。
// 这里补的是搬运新增的三条：漏传必炸、只从 state 取一次、两份状态互不共享。

import assert from "node:assert/strict";
import test from "node:test";

import { createAutomationState } from "./automation-state.mjs";
import { claimTaskExtraRewardsOnce } from "./task-extra-line.mjs";

const TOKEN = "test-token";

/** 极简同步包：账本缺失时各条线一律不发请求，这里不需要真实账本。 */
function makeSync() {
  return {};
}

/** 任何请求都算「不该发」：真发了就直接炸，让用例红得有指向。 */
function makeWs() {
  const calls = [];
  return {
    calls,
    async request(iface, args) {
      calls.push({ iface, args });
      throw new Error(`本用例不该发任何请求，却发了 ${iface}`);
    },
  };
}

test("周活跃 + 成长之路宝箱: a missing state throws before any request is sent", async () => {
  const ws = makeWs();

  await assert.rejects(
    () => claimTaskExtraRewardsOnce(ws, TOKEN, makeSync(), 1, undefined),
    (error) => error instanceof TypeError,
  );
  assert.equal(ws.calls.length, 0);
});

test("周活跃 + 成长之路宝箱: the tracker is read from the injected state exactly once", async () => {
  // 用 getter 记「读了几次」：既证明记账本确实从 state 拿，也证明没有在别处另造一份。
  let reads = 0;
  const tracker = {
    claimed: new Set(),
    cooldownUntil: new Map(),
  };
  const state = {
    get taskExtraClaimTracker() { reads += 1; return tracker; },
  };
  const ws = makeWs();

  await claimTaskExtraRewardsOnce(ws, TOKEN, makeSync(), 1, state);

  assert.equal(reads, 1);
  // 两项开关默认关闭 ⇒ 零请求，记账本不该被动。
  assert.equal(ws.calls.length, 0);
  assert.equal(tracker.claimed.size, 0);
  assert.equal(tracker.cooldownUntil.size, 0);
});

test("周活跃 + 成长之路宝箱: two different states do not share the tracker", () => {
  const first = createAutomationState();
  const second = createAutomationState();

  // 记账本不能被做成模块级单例：两份状态必须是两个不同的对象。
  assert.notEqual(first.taskExtraClaimTracker, second.taskExtraClaimTracker);
  assert.notEqual(first.taskExtraClaimTracker.claimed, second.taskExtraClaimTracker.claimed);
  assert.notEqual(first.taskExtraClaimTracker.cooldownUntil, second.taskExtraClaimTracker.cooldownUntil);
  assert.equal(first.taskExtraClaimTracker.claimed.size, 0);
  assert.equal(first.taskExtraClaimTracker.cooldownUntil.size, 0);
});

test("周活跃 + 成长之路宝箱: the injected tracker is left untouched when nothing is claimable", async () => {
  const state = createAutomationState();
  const ws = makeWs();

  const result = await claimTaskExtraRewardsOnce(ws, TOKEN, makeSync(), 1, state);

  // 账本未知 / 开关关闭 ⇒ 既不发请求，也不该凭空往记账本里写东西。
  assert.equal(ws.calls.length, 0);
  assert.equal(state.taskExtraClaimTracker.claimed.size, 0);
  assert.equal(state.taskExtraClaimTracker.cooldownUntil.size, 0);
  assert.ok(result === null || typeof result === "object");
});
