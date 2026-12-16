import assert from "node:assert/strict";
import test from "node:test";

import { createActionTracker, runActions } from "./action-executor.mjs";

// 执行器的行为清单：失败不抛、成功记账、失败冷却、回包合并、跳过与致命错误穿透。
// 这些行为以前在四个领取域里各写一遍；测试集中在这里，业务域测试继续盯各自的判定与日志。

function action(key, iface = "gs.test.recv") {
  return { key, iface, args: { id: key } };
}

function staticClaim(outcomes) {
  const calls = [];
  const claim = async (entry) => {
    calls.push(entry);
    const outcome = outcomes[entry.key];
    if (typeof outcome === "function") return outcome(entry);
    return outcome ?? { ok: true, value: { merged: entry.key } };
  };
  return { claim, calls };
}

test("成功：记账、清冷却、合并回包，成功钩子拿到合并后的同步包", async () => {
  const tracker = createActionTracker();
  tracker.cooldownUntil.set("a", 123);
  const { claim, calls } = staticClaim({ a: { ok: true, value: { merged: "a" } } });
  const merges = [];
  const successes = [];
  const result = await runActions({
    actions: [action("a")],
    claim,
    tracker,
    sync: { base: true },
    mergeSync: (sync, value) => {
      merges.push({ sync, value });
      return { ...sync, ...value };
    },
    onSuccess: (entry, outcome, merge) => successes.push({ entry, outcome, merge }),
  });
  assert.equal(calls.length, 1);
  assert.equal(tracker.claimed.has("a"), true);
  assert.equal(tracker.cooldownUntil.has("a"), false);
  assert.deepEqual(merges, [{ sync: { base: true }, value: { merged: "a" } }]);
  assert.deepEqual(result.syncValue, { base: true, merged: "a" });
  assert.equal(successes.length, 1);
  assert.deepEqual(successes[0].merge, { sync: { base: true, merged: "a" }, merged: true });
  assert.deepEqual(result.claimed.map((entry) => entry.key), ["a"]);
  assert.equal(result.claimedCount, 1);
});

test("成功但回包不是普通对象：不调合并函数，merged 为 false", async () => {
  const { claim } = staticClaim({ a: { ok: true, value: "not-an-object" } });
  const merges = [];
  let mergeFlag = null;
  const result = await runActions({
    actions: [action("a")],
    claim,
    sync: { base: true },
    mergeSync: (sync, value) => { merges.push(value); return sync; },
    onSuccess: (entry, outcome, merge) => { mergeFlag = merge.merged; },
  });
  assert.equal(merges.length, 0);
  assert.equal(mergeFlag, false);
  assert.deepEqual(result.syncValue, { base: true });
  assert.equal(result.claimedCount, 1);
});

test("失败：不抛，按 nowMs + cooldownMs 进冷却，失败钩子收到原始错误", async () => {
  const tracker = createActionTracker();
  const error = new Error("boom");
  const { claim } = staticClaim({ a: { ok: false, error } });
  const failures = [];
  const result = await runActions({
    actions: [action("a")],
    claim,
    tracker,
    cooldownMs: 600000,
    nowMs: 1000,
    onFailure: (entry, outcome) => failures.push({ entry, outcome }),
  });
  assert.equal(tracker.cooldownUntil.get("a"), 601000);
  assert.equal(result.failedCount, 1);
  assert.equal(result.failed[0].key, "a");
  assert.equal(failures.length, 1);
  assert.equal(failures[0].outcome.error, error);
});

test("失败记录形状可由 toFailedEntry 定制（签到域要带 message）", async () => {
  const { claim } = staticClaim({ a: { ok: false, error: new Error("nope") } });
  const result = await runActions({
    actions: [action("a")],
    claim,
    cooldownMs: 1,
    toFailedEntry: (entry, outcome) => ({
      ...entry,
      message: String(outcome.error?.message || outcome.error),
    }),
  });
  assert.equal(result.failed[0].key, "a");
  assert.equal(result.failed[0].message, "nope");
});

test("致命错误：shouldRethrow 命中时原样抛出，该动作不进失败、不进冷却，后续动作不发", async () => {
  const tracker = createActionTracker();
  const fatal = new Error("session-expired");
  const { claim, calls } = staticClaim({
    a: { ok: false, error: fatal },
    b: { ok: true },
  });
  await assert.rejects(
    () => runActions({
      actions: [action("a"), action("b")],
      claim,
      tracker,
      cooldownMs: 600000,
      shouldRethrow: (error) => error === fatal,
    }),
    (error) => error === fatal,
  );
  assert.deepEqual(calls.map((entry) => entry.key), ["a"]);
  assert.equal(tracker.cooldownUntil.has("a"), false);
});

test("跳过：skipReason 返回原因时不发请求，计入 skipped，后续动作照常执行", async () => {
  const { claim, calls } = staticClaim({ b: { ok: true } });
  const result = await runActions({
    actions: [action("a"), action("b")],
    claim,
    skipReason: (entry) => (entry.key === "a" ? "type-failed-this-round" : null),
  });
  assert.deepEqual(calls.map((entry) => entry.key), ["b"]);
  assert.equal(result.skippedCount, 1);
  assert.equal(result.skipped[0].action.key, "a");
  assert.equal(result.skipped[0].reason, "type-failed-this-round");
  assert.equal(result.claimedCount, 1);
});

test("记账本只有 cooldownUntil（花艺域形状）也能跑；不传 cooldownMs 就不写冷却", async () => {
  const tracker = { cooldownUntil: new Map() };
  const { claim } = staticClaim({
    a: { ok: false, error: new Error("soft") },
    b: { ok: true },
  });
  const result = await runActions({ actions: [action("a"), action("b")], claim, tracker });
  assert.equal(result.failedCount, 1);
  assert.equal(result.claimedCount, 1);
  assert.equal(tracker.cooldownUntil.size, 0);
});

test("空清单：不要求 claim，原样返回 sync，计数全 0", async () => {
  const result = await runActions({ actions: [], sync: { base: 1 } });
  assert.deepEqual(result.syncValue, { base: 1 });
  assert.deepEqual([result.claimedCount, result.failedCount, result.skippedCount], [0, 0, 0]);
});

test("清单非空但没给 claim：当场报错，不静默空跑", async () => {
  await assert.rejects(
    () => runActions({ actions: [action("a")] }),
    /claim function is required/,
  );
});
