// DI-3b 每日签到线专项用例：领取记账本由调用方注入。
// 这一批只证明「记账本确实来自注入的状态」这一件事 —— 冷却/白名单/上限那些判定本身
// 已经在 work/sign-claim.test.mjs 里覆盖过了，那些用例是把 tracker 直接传进 runSignClaimRound。
// 这里补的是搬运新增的三条：漏传必炸、只从 state 取一次、两份状态互不共享。

import assert from "node:assert/strict";
import test from "node:test";

import { createAutomationState } from "./automation-state.mjs";
import { claimDailySignOnce } from "./sign-line.mjs";

const TOKEN = "test-token";

/** 极简同步包：默认设置下签到线不会发请求，这里不需要真实账本。 */
function makeSync() {
  return { $usrTot: { data: { id: 1, lvl: 5 } } };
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

test("sign: a missing state throws before any request is sent", async () => {
  const ws = makeWs();

  await assert.rejects(
    () => claimDailySignOnce(ws, TOKEN, makeSync(), 1, undefined),
    (error) => error instanceof TypeError,
  );
  assert.equal(ws.calls.length, 0);
});

test("sign: the tracker is read from the injected state exactly once", async () => {
  // 用 getter 记「读了几次」：既证明记账本确实从 state 拿，也证明没有在别处另造一份。
  let reads = 0;
  const tracker = { claimed: new Set(), cooldownUntil: new Map() };
  const state = {
    benefitBoxFailureUntil: new Map(),
    orderMilestoneFailureUntil: new Map(),
    dailyTaskEnterAttemptAtMs: 0,
    dailyTaskFailureUntil: new Map(),
    mailFailureCooldown: null,
    get signClaimTracker() { reads += 1; return tracker; },
    videoOrderPathBWarned: { value: false },
  };
  const ws = makeWs();

  await claimDailySignOnce(ws, TOKEN, makeSync(), 1, state);

  assert.equal(reads, 1);
  // 默认设置下签到是关的 ⇒ 一个请求都不该发，记账本也不该被动。
  assert.equal(ws.calls.length, 0);
  assert.equal(tracker.claimed.size, 0);
  assert.equal(tracker.cooldownUntil.size, 0);
});

test("sign: two different states do not share the tracker", () => {
  const first = createAutomationState();
  const second = createAutomationState();

  // 记账本不能被做成模块级单例：两份状态必须是两个不同的对象。
  assert.notEqual(first.signClaimTracker, second.signClaimTracker);
  assert.notEqual(first.signClaimTracker.claimed, second.signClaimTracker.claimed);
  assert.notEqual(first.signClaimTracker.cooldownUntil, second.signClaimTracker.cooldownUntil);
  assert.equal(first.signClaimTracker.claimed.size, 0);
  assert.equal(first.signClaimTracker.cooldownUntil.size, 0);
});

test("sign: the injected tracker is left untouched when the line is disabled", async () => {
  const state = createAutomationState();
  const ws = makeWs();

  const result = await claimDailySignOnce(ws, TOKEN, makeSync(), 1, state);

  // 默认关闭 ⇒ 既不发请求，也不该凭空往记账本里写东西。
  assert.equal(ws.calls.length, 0);
  assert.equal(state.signClaimTracker.claimed.size, 0);
  assert.equal(state.signClaimTracker.cooldownUntil.size, 0);
  assert.ok(result === null || typeof result === "object");
});
