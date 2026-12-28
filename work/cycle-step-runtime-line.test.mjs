import assert from "node:assert/strict";
import test from "node:test";

import { createCycleStepRuntime } from "./cycle-step-runtime-line.mjs";

const CYCLE = 7;

function makeHarness({ initialSync, onBegin, onSuccess, onDue, onObserve, onRecord } = {}) {
  const events = [];
  let currentSync = initialSync;
  let getCount = 0;
  const moduleHealth = {
    begin(step, meta) {
      events.push(["health.begin", step, meta]);
      return onBegin?.(step, meta);
    },
    success(step, meta) {
      events.push(["health.success", step, meta]);
      return onSuccess?.(step, meta);
    },
  };
  const loopMeasurements = {
    observe(value, meta) {
      events.push(["observe", value, meta]);
      return onObserve?.(value, meta);
    },
  };
  const recordCycleError = (step, error) => {
    events.push(["record", step, error]);
    return onRecord?.(step, error);
  };
  const processCustomerOrderDueEvent = async (trigger) => {
    events.push(["due", trigger]);
    return onDue?.(trigger);
  };
  const { runCycleStep } = createCycleStepRuntime({
    cycle: CYCLE,
    moduleHealth,
    loopMeasurements,
    recordCycleError,
    processCustomerOrderDueEvent,
    getSyncValue: () => { getCount += 1; return currentSync; },
    setSyncValue: (value) => { events.push(["set", value]); currentSync = value; },
  });
  return {
    runCycleStep,
    events,
    get count() { return getCount; },
    current: () => currentSync,
    setCurrent: (value) => { currentSync = value; },
  };
}

test("正常生命周期按 begin→fn→adopt→success→due 顺序，并返回原结果引用", async () => {
  const s0 = { marker: "s0" };
  const s1 = { marker: "s1" };
  const original = { syncValue: s1, extra: 1 };
  const fallback = { syncValue: s0, fallback: true };
  const h = makeHarness({ initialSync: s0 });
  const fn = async (...args) => { h.events.push(["fn", args.length]); return original; };
  const stepOptions = { tag: "opts" };
  const result = await h.runCycleStep("normalStep", fallback, fn, stepOptions);
  assert.equal(result, original);
  assert.deepEqual(h.events.map((event) => event[0]), ["health.begin", "fn", "set", "observe", "health.success", "due"]);
  assert.deepEqual(h.events[0], ["health.begin", "normalStep", { cycle: CYCLE }]);
  assert.deepEqual(h.events[1], ["fn", 0]);
  assert.equal(h.events[2][1], s1);
  assert.deepEqual(h.events[3], ["observe", s1, { cycle: CYCLE, source: "cycle-step" }]);
  assert.deepEqual(h.events[4], ["health.success", "normalStep", { cycle: CYCLE }]);
  assert.deepEqual(h.events[5], ["due", "normalStep"]);
});

test("manageHealth:false 跳过全部健康调用但照样采纳、触发 due 和观察", async () => {
  const s0 = { marker: "s0" };
  const s1 = { marker: "s1" };
  const original = { syncValue: s1 };
  const h = makeHarness({ initialSync: s0 });
  const fn = async () => { h.events.push(["fn"]); return original; };
  assert.equal(await h.runCycleStep("s", null, fn, { manageHealth: false }), original);
  assert.deepEqual(h.events.map((event) => event[0]), ["fn", "set", "observe", "due"]);
});

test("结果本身是周期同步形状（$usrTot 自有属性）时可直接采纳为原引用", async () => {
  const s0 = { marker: "s0" };
  const s1 = { $usrTot: { data: {} } };
  const h = makeHarness({ initialSync: s0 });
  const result = await h.runCycleStep("shapeStep", null, async () => s1);
  assert.equal(result, s1);
  assert.equal(h.current(), s1);
  assert.deepEqual(h.events.filter((event) => event[0] === "set").map((event) => event[1]), [s1]);
  assert.deepEqual(h.events.filter((event) => event[0] === "observe"), [["observe", s1, { cycle: CYCLE, source: "cycle-step" }]]);
});

test("普通结果无 syncValue 也不含同步键时既不 set 也不 observe，原引用返回", async () => {
  const h = makeHarness({ initialSync: { marker: "s0" } });
  const original = { ok: true };
  const result = await h.runCycleStep("ordinaryStep", null, async () => original);
  assert.equal(result, original);
  assert.deepEqual(h.events.map((event) => event[0]), ["health.begin", "health.success", "due"]);
});

test("due 改了同步：带自有 syncValue 的结果返回新对象，不改原 result", async () => {
  const s0 = { marker: "s0" };
  const s1 = { marker: "s1" };
  const s2 = { marker: "s2" };
  let h;
  h = makeHarness({ initialSync: s0, onDue: () => { h.setCurrent(s2); } });
  const original = { syncValue: s1, keep: true };
  const result = await h.runCycleStep("dueStep", null, async () => original);
  assert.notEqual(result, original);
  assert.deepEqual(result, { syncValue: s2, keep: true });
  assert.equal(original.syncValue, s1);
  // due 回调直接改的是主循环的同一个绑定，不经过 runtime 的 setter；runtime 只在 adopt 时 set。
  assert.deepEqual(h.events.filter((event) => event[0] === "set").map((event) => event[1]), [s1]);
  assert.deepEqual(h.events.filter((event) => event[0] === "observe"), [
    ["observe", s1, { cycle: CYCLE, source: "cycle-step" }],
    ["observe", s2, { cycle: CYCLE, source: "cycle-step", step: "customerOrderDueEvent" }],
  ]);
});

test("due 改了同步：原 result 是同步形状时返回最新同步对象", async () => {
  const s0 = { marker: "s0" };
  const s1 = { $usrTot: { data: { v: 1 } } };
  const s2 = { $usrTot: { data: { v: 2 } } };
  let h;
  h = makeHarness({ initialSync: s0, onDue: () => { h.setCurrent(s2); } });
  const result = await h.runCycleStep("shapeDueStep", null, async () => s1);
  assert.equal(result, s2);
  assert.equal(h.events.filter((event) => event[0] === "observe").length, 2);
});

test("due 改了同步但 result 既无 syncValue 也非同步形状：仍 observe 新同步但原 result 不变", async () => {
  const s0 = { marker: "s0" };
  const s1 = { marker: "s1" };
  let h;
  h = makeHarness({ initialSync: s0, onDue: () => { h.setCurrent(s1); } });
  const original = { ok: true };
  const result = await h.runCycleStep("plainDueStep", null, async () => original);
  assert.equal(result, original);
  assert.deepEqual(h.events.filter((event) => event[0] === "observe"), [
    ["observe", s1, { cycle: CYCLE, source: "cycle-step", step: "customerOrderDueEvent" }],
  ]);
});

test("due 未改变同步时不追加 sync 写回/observe", async () => {
  const s0 = { marker: "s0" };
  const s1 = { marker: "s1" };
  const h = makeHarness({ initialSync: s0 });
  const original = { syncValue: s1 };
  const result = await h.runCycleStep("sameSyncStep", null, async () => original);
  assert.equal(result, original);
  assert.equal(h.current(), s1);
  assert.deepEqual(h.events.filter((event) => event[0] === "observe"), [["observe", s1, { cycle: CYCLE, source: "cycle-step" }]]);
});

test("due 把同步改成 undefined 仍按 !== 判断并返回新对象/observe undefined", async () => {
  const s0 = { marker: "s0" };
  const s1 = { marker: "s1" };
  let h;
  h = makeHarness({ initialSync: s0, onDue: () => { h.setCurrent(undefined); } });
  const original = { syncValue: s1 };
  const result = await h.runCycleStep("undefinedSyncStep", null, async () => original);
  assert.notEqual(result, original);
  assert.equal(Object.hasOwn(result, "syncValue"), true);
  assert.equal(result.syncValue, undefined);
  assert.equal(h.current(), undefined);
  assert.deepEqual(h.events.filter((event) => event[0] === "observe").at(-1), ["observe", undefined, { cycle: CYCLE, source: "cycle-step", step: "customerOrderDueEvent" }]);
});

test("due 抛普通错误：记录 customerOrderSchedulerEventError 一次后仍返回结果", async () => {
  const boom = new Error("due failed");
  const original = { syncValue: { marker: "s1" } };
  const h = makeHarness({ onDue: () => { throw boom; } });
  const result = await h.runCycleStep("dueThrowStep", null, async () => original);
  assert.equal(result, original);
  assert.deepEqual(h.events.filter((event) => event[0] === "record"), [["record", "customerOrderSchedulerEventError", boom]]);
  assert.equal(h.events.some((event) => event[0] === "health.failure"), false);
});

test("due 改同步后抛错：仍记账、仍按新同步归整结果并 observe", async () => {
  const boom = new Error("due changed then failed");
  const s0 = { marker: "s0" };
  const s1 = { marker: "s1" };
  const s2 = { marker: "s2" };
  let h;
  h = makeHarness({ initialSync: s0, onDue: () => { h.setCurrent(s2); throw boom; } });
  const original = { syncValue: s1 };
  const result = await h.runCycleStep("dueChangedThrowStep", null, async () => original);
  assert.deepEqual(result, { syncValue: s2 });
  assert.deepEqual(h.events.filter((event) => event[0] === "record"), [["record", "customerOrderSchedulerEventError", boom]]);
  assert.equal(h.events.filter((event) => event[0] === "observe").length, 2);
});

test("fn 拒绝：记录原 errorStep/error 一次，返回同一 fallback，无 success/due/observe", async () => {
  const boom = new Error("fn failed");
  const fallback = { fallback: true };
  const h = makeHarness({ initialSync: { marker: "s0" } });
  const fn = async () => { h.events.push(["fn"]); throw boom; };
  const result = await h.runCycleStep("fnFailStep", fallback, fn);
  assert.equal(result, fallback);
  assert.deepEqual(h.events.map((event) => event[0]), ["health.begin", "fn", "record"]);
  assert.deepEqual(h.events[2], ["record", "fnFailStep", boom]);
});

test("成功后 moduleHealth.success 抛错：外层 catch 以 errorStep 记账并返回 fallback，不触发 due", async () => {
  const boom = new Error("success hook failed");
  const fallback = { fallback: true };
  const s0 = { marker: "s0" };
  const s1 = { marker: "s1" };
  const h = makeHarness({ initialSync: s0, onSuccess: () => { throw boom; } });
  const result = await h.runCycleStep("successThrowStep", fallback, async () => ({ syncValue: s1 }));
  assert.equal(result, fallback);
  assert.deepEqual(h.events.filter((event) => event[0] === "record"), [["record", "successThrowStep", boom]]);
  assert.equal(h.events.some((event) => event[0] === "due"), false);
  assert.equal(h.events.some((event) => event[0] === "health.failure"), false);
});

test("moduleHealth.begin 在 try 外：抛错原样拒绝，不记账、不调用 fn", async () => {
  const boom = new Error("begin failed");
  let fnCalled = 0;
  const h = makeHarness({ onBegin: () => { throw boom; } });
  await assert.rejects(h.runCycleStep("beginThrowStep", null, async () => { fnCalled += 1; }), (error) => error === boom);
  assert.equal(fnCalled, 0);
  assert.deepEqual(h.events.map((event) => event[0]), ["health.begin"]);
});

test("recordCycleError 自身抛 fatal/sentinel 时原样拒绝，不转成 fallback", async () => {
  const boom = new Error("fn failed");
  const fatal = new Error("record fatal");
  const h = makeHarness({ onRecord: () => { throw fatal; } });
  await assert.rejects(h.runCycleStep("fatalRecordStep", { fallback: true }, async () => { throw boom; }), (error) => error === fatal);
  assert.deepEqual(h.events.filter((event) => event[0] === "record"), [["record", "fatalRecordStep", boom]]);
});

test("adopt 的 loopMeasurements.observe 抛错：try 内普通错记账后返回 fallback，不 success/due", async () => {
  const boom = new Error("observe failed");
  const fallback = { fallback: true };
  const s0 = { marker: "s0" };
  const s1 = { marker: "s1" };
  const h = makeHarness({ initialSync: s0, onObserve: () => { throw boom; } });
  const result = await h.runCycleStep("observeThrowStep", fallback, async () => ({ syncValue: s1 }));
  assert.equal(result, fallback);
  assert.equal(h.current(), s1);
  assert.deepEqual(h.events.filter((event) => event[0] === "record"), [["record", "observeThrowStep", boom]]);
  assert.equal(h.events.some((event) => event[0] === "health.success" || event[0] === "due"), false);
});

test("errorStep 为 customerOrderSubmitError 时跳过 due，其它流程照常", async () => {
  const s1 = { marker: "s1" };
  const original = { syncValue: s1 };
  const h = makeHarness({ initialSync: { marker: "s0" } });
  const result = await h.runCycleStep("customerOrderSubmitError", null, async () => original);
  assert.equal(result, original);
  assert.equal(h.events.some((event) => event[0] === "due"), false);
  assert.deepEqual(h.events.map((event) => event[0]), ["health.begin", "set", "observe", "health.success"]);
});

test("同步形状必须自有 $usrTot 键：继承属性不算，不采纳", async () => {
  const inherited = Object.create({ $usrTot: {} });
  const h = makeHarness({ initialSync: { marker: "s0" } });
  const result = await h.runCycleStep("inheritedStep", null, async () => inherited);
  assert.equal(result, inherited);
  assert.equal(h.events.some((event) => event[0] === "set" || event[0] === "observe"), false);
});
