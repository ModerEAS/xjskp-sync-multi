import assert from "node:assert/strict";
import test from "node:test";

import { createActionLedger, createActionTracker, runActionLoop, runActions } from "./action-executor.mjs";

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

test("动态循环：每步现算下一个动作，返回空即结束，成功按步记日志", async () => {
  const queue = [{ key: "a", iface: "gs.a.recv" }, { key: "b", iface: "gs.b.recv" }];
  const plans = [];
  const successes = [];
  const result = await runActionLoop({
    maxSteps: 10,
    nextAction: () => queue.shift() || null,
    request: async (iface) => ({ value: { done: iface }, dsName: "G.ISyncData" }),
    sync: { base: true },
    mergeSync: (sync, value) => ({ ...sync, ...value }),
    onPlan: (action, stepIndex) => plans.push([action.key, stepIndex]),
    onSuccess: (action, outcome, stepIndex, sync) => {
      successes.push([action.key, stepIndex, sync]);
    },
  });
  assert.deepEqual(plans, [["a", 1], ["b", 2]]);
  assert.equal(result.receivedCount, 2);
  assert.equal(result.failedCount, 0);
  assert.deepEqual(result.syncValue, { base: true, done: "gs.b.recv" });
  assert.equal(successes[1][2].done, "gs.b.recv");
});

test("动态循环：成功钩子返回新同步包时替换（lazySync 场景）", async () => {
  let fired = false;
  const result = await runActionLoop({
    maxSteps: 1,
    nextAction: () => (fired ? null : { iface: "gs.draw" }),
    request: async () => ({ value: { draw: 1 } }),
    sync: { base: 1 },
    mergeSync: (sync, value) => ({ ...sync, ...value }),
    onSuccess: async (action, outcome, stepIndex, sync) => {
      fired = true;
      return { ...sync, lazySynced: true };
    },
  });
  assert.deepEqual(result.syncValue, { base: 1, draw: 1, lazySynced: true });
});

test("动态循环：失败写入指定冷却键；停止错误只中断、不记失败", async () => {
  const cooldown = new Map();
  const failures = [];
  const actions = [
    { iface: "gs.a", args: { id: 1 }, target: 1 },
    { iface: "gs.a", args: { id: 2 }, target: 2 },
    { iface: "gs.a", args: { id: 3 }, target: 3 },
  ];
  const result = await runActionLoop({
    maxSteps: 10,
    nextAction: () => actions.shift() || null,
    request: async (iface, args) => {
      if (args.id === 1) throw new Error("business reject");
      if (args.id === 2) {
        const error = new Error("experience blocked");
        error.code = "EXPERIENCE_BLOCKED";
        throw error;
      }
      return { value: {} };
    },
    cooldownMap: cooldown,
    cooldownMs: 600000,
    cooldownKey: (action) => String(action.target),
    isStopError: (error) => error.code === "EXPERIENCE_BLOCKED",
    failedEntry: (action, error) => ({ ...action, message: error.message }),
    onFailure: (action, error, stepIndex) => failures.push([stepIndex, error.message]),
  });
  assert.equal(result.failedCount, 1);
  assert.equal(result.failed[0].target, 1);
  assert.equal(result.failed[0].message, "business reject");
  assert.equal(cooldown.size, 1);
  assert.ok(cooldown.get("1") > Date.now());
  assert.deepEqual(failures, [[1, "business reject"]]);
  // 第三个动作根本没发：第二个动作的经验拦截直接中断了本轮。
  assert.equal(result.receivedCount, 0);
});

test("动态循环：致命错误按 shouldRethrow 原样上抛", async () => {
  const fatal = new Error("ws timeout");
  await assert.rejects(
    () => runActionLoop({
      maxSteps: 3,
      nextAction: () => ({ iface: "gs.a" }),
      request: async () => { throw fatal; },
      shouldRethrow: (error) => error === fatal,
    }),
    (error) => error === fatal,
  );
});

test("流水账：成功/失败各记一条，带公共上下文与失败文案，超过上限丢最旧", async () => {
  const ledger = createActionLedger({ limit: 2 });
  const { claim } = staticClaim({
    a: { ok: true },
    b: { ok: false, error: new Error("boom") },
  });
  await runActions({
    actions: [action("a"), action("b")],
    claim,
    ledger,
    ledgerContext: { cycle: 7, feature: "test" },
    cooldownMs: 1,
  });
  let entries = ledger.snapshot();
  assert.equal(entries.length, 2);
  assert.equal(entries[0].ok, true);
  assert.equal(entries[0].cycle, 7);
  assert.equal(entries[0].feature, "test");
  assert.equal(entries[0].iface, "gs.test.recv");
  assert.equal(entries[1].ok, false);
  assert.equal(entries[1].message, "boom");

  await runActions({ actions: [action("c")], claim: async () => ({ ok: true }), ledger, ledgerContext: { cycle: 8 } });
  entries = ledger.snapshot();
  assert.equal(entries.length, 2);
  assert.equal(entries[0].key, "b");
  assert.equal(entries[1].key, "c");
  assert.deepEqual(ledger.snapshot(1).map((entry) => entry.key), ["c"]);
});

test("流水账：默认上限内按时间顺序返回副本，clear 清空", async () => {
  const ledger = createActionLedger();
  ledger.record({ ok: true, kind: "a" });
  ledger.record({ ok: false, kind: "b" });
  assert.equal(ledger.size, 2);
  const snapshot = ledger.snapshot();
  assert.deepEqual(snapshot.map((entry) => entry.kind), ["a", "b"]);
  snapshot.push({ ok: true, kind: "c" });
  assert.equal(ledger.size, 2, "snapshot 必须是副本，外部改它不影响流水账");
  ledger.clear();
  assert.equal(ledger.size, 0);
});
