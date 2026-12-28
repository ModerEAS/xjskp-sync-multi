import assert from "node:assert/strict";
import test from "node:test";

import {
  createPostWaterGrowthTracker,
  recordFillWaterGrowth,
  recordPostWaterGrowth,
} from "./post-water-growth-line.mjs";

const ZERO = (syncValue) => ({ syncValue, speedUp: false, harvestedCount: 0 });
const legacyRunner = (state, growth) => ({
  syncValue: growth.syncValue,
  speedUp: state.speedUp || growth.speedUp,
  harvestedCount: state.harvestedCount + (growth.harvestedCount || 0),
});
const legacyFill = (state, fill) => ({
  syncValue: fill.syncValue,
  speedUp: state.speedUp || Boolean(fill.speedUp),
  harvestedCount: (state.harvestedCount || 0) + (fill.harvestedCount || 0),
});

test("createPostWaterGrowthTracker 每轮返回独立初态，不复用上一轮累计", () => {
  const base = { id: "base" };
  const first = createPostWaterGrowthTracker(base);
  const second = createPostWaterGrowthTracker(base);
  assert.deepEqual(first, ZERO(base));
  assert.notEqual(first, second);
  assert.equal(first.syncValue, base);
  first.speedUp = true;
  first.harvestedCount = 7;
  assert.deepEqual(second, ZERO(base));
  assert.deepEqual(createPostWaterGrowthTracker(base), ZERO(base));
});

test("recordPostWaterGrowth 的 speedUp 具有粘性并按原式合计 harvestedCount", () => {
  const base = { id: "base" };
  const sync1 = { id: "sync1" };
  const sync2 = { id: "sync2" };
  const sync3 = { id: "sync3" };
  const initial = createPostWaterGrowthTracker(base);
  const step1 = recordPostWaterGrowth(initial, { syncValue: sync1, speedUp: false, harvestedCount: 2 });
  assert.deepEqual(step1, { syncValue: sync1, speedUp: false, harvestedCount: 2 });
  const step2 = recordPostWaterGrowth(step1, { syncValue: sync2, speedUp: true, harvestedCount: undefined });
  assert.deepEqual(step2, { syncValue: sync2, speedUp: true, harvestedCount: 2 });
  const step3 = recordPostWaterGrowth(step2, { syncValue: sync3, speedUp: false, harvestedCount: 3 });
  assert.deepEqual(step3, { syncValue: sync3, speedUp: true, harvestedCount: 5 });
  assert.deepEqual(initial, ZERO(base));
  assert.deepEqual(step1, { syncValue: sync1, speedUp: false, harvestedCount: 2 });
});

test("recordPostWaterGrowth 保持 runner 原值语义，不把 truthy speedUp 强转布尔", () => {
  const base = { id: "base" };
  const numeric = recordPostWaterGrowth(createPostWaterGrowthTracker(base), {
    syncValue: { id: "n1" }, speedUp: 1, harvestedCount: 0,
  });
  assert.strictEqual(numeric.speedUp, 1);
  const stringValue = recordPostWaterGrowth(createPostWaterGrowthTracker(base), {
    syncValue: { id: "n2" }, speedUp: "yes", harvestedCount: 0,
  });
  assert.strictEqual(stringValue.speedUp, "yes");
  const retained = recordPostWaterGrowth(numeric, { syncValue: { id: "n3" }, speedUp: false, harvestedCount: 1 });
  assert.strictEqual(retained.speedUp, 1);
  assert.equal(retained.harvestedCount, 1);
});

test("recordFillWaterGrowth 保留 Boolean(fill.speedUp) 与旧 harvest 累加规则", () => {
  const base = { id: "base" };
  const sync1 = { id: "fill1" };
  const truthy = recordFillWaterGrowth(createPostWaterGrowthTracker(base), {
    syncValue: sync1, speedUp: 1, harvestedCount: 2,
  });
  assert.strictEqual(truthy.speedUp, true);
  assert.deepEqual(truthy, { syncValue: sync1, speedUp: true, harvestedCount: 2 });
  const falsy = recordFillWaterGrowth(createPostWaterGrowthTracker(base), {
    syncValue: { id: "fill2" }, speedUp: 0, harvestedCount: undefined,
  });
  assert.deepEqual(falsy, { syncValue: { id: "fill2" }, speedUp: false, harvestedCount: 0 });
  const retained = recordFillWaterGrowth(truthy, {
    syncValue: { id: "fill3" }, speedUp: "", harvestedCount: null,
  });
  assert.deepEqual(retained, { syncValue: { id: "fill3" }, speedUp: true, harvestedCount: 2 });
});

test("recordPostWaterGrowth 对连续 runner 序列与旧 mergePostWaterGrowth 写值 oracle 相同", () => {
  const base = { id: "base" };
  let actual = createPostWaterGrowthTracker(base);
  let expected = ZERO(base);
  const cases = [
    { syncValue: { id: "r1" }, speedUp: 0, harvestedCount: 0 },
    { syncValue: { id: "r2" }, speedUp: true, harvestedCount: 2 },
    { syncValue: { id: "r3" }, speedUp: "", harvestedCount: undefined },
    { syncValue: { id: "r4" }, speedUp: "runner-truthy", harvestedCount: null },
    { syncValue: { id: "r5" }, speedUp: null, harvestedCount: 4 },
  ];
  for (const growth of cases) {
    actual = recordPostWaterGrowth(actual, growth);
    expected = legacyRunner(expected, growth);
    assert.deepEqual(actual, expected);
  }
  assert.equal(actual.harvestedCount, 6);
});

test("recordFillWaterGrowth 对连续 fill 序列与旧直改赋值 oracle 相同", () => {
  const base = { id: "base" };
  let actual = createPostWaterGrowthTracker(base);
  let expected = ZERO(base);
  const cases = [
    { syncValue: { id: "f1" }, speedUp: 0, harvestedCount: 1 },
    { syncValue: { id: "f2" }, speedUp: "fill-truthy", harvestedCount: undefined },
    { syncValue: { id: "f3" }, speedUp: "", harvestedCount: 2 },
    { syncValue: { id: "f4" }, speedUp: null, harvestedCount: null },
    { syncValue: { id: "f5" }, speedUp: 1, harvestedCount: 3 },
  ];
  for (const fill of cases) {
    actual = recordFillWaterGrowth(actual, fill);
    expected = legacyFill(expected, fill);
    assert.deepEqual(actual, expected);
  }
  assert.strictEqual(actual.speedUp, true);
  assert.equal(actual.harvestedCount, 6);
});

test("runner 与 fill 交错序列仍等价于旧两个状态表达式，且两实例互不串扰", () => {
  const base = { id: "base" };
  let actual = createPostWaterGrowthTracker(base);
  let expected = ZERO(base);
  const other = createPostWaterGrowthTracker(base);
  const ops = [
    ["runner", { syncValue: { id: "m1" }, speedUp: 1, harvestedCount: 1 }],
    ["fill", { syncValue: { id: "m2" }, speedUp: 0, harvestedCount: 2 }],
    ["runner", { syncValue: { id: "m3" }, speedUp: 0, harvestedCount: undefined }],
    ["fill", { syncValue: { id: "m4" }, speedUp: "yes", harvestedCount: 3 }],
    ["runner", { syncValue: { id: "m5" }, speedUp: false, harvestedCount: 4 }],
    ["fill", { syncValue: { id: "m6" }, speedUp: 0, harvestedCount: 5 }],
  ];
  for (const [kind, payload] of ops) {
    if (kind === "runner") {
      actual = recordPostWaterGrowth(actual, payload);
      expected = legacyRunner(expected, payload);
    } else {
      actual = recordFillWaterGrowth(actual, payload);
      expected = legacyFill(expected, payload);
    }
    assert.deepEqual(actual, expected);
  }
  assert.equal(actual.harvestedCount, 15);
  assert.equal(actual.speedUp, 1);
  assert.deepEqual(other, ZERO(base));
  assert.equal(other.harvestedCount, 0);
});

test("三个 reducer 都返回新状态、不修改旧状态或输入对象", () => {
  const base = { id: "base" };
  const growth = Object.freeze({ syncValue: Object.freeze({ id: "growth" }), speedUp: true, harvestedCount: 2 });
  const fill = Object.freeze({ syncValue: Object.freeze({ id: "fill" }), speedUp: 1, harvestedCount: 3 });
  const state = createPostWaterGrowthTracker(base);
  const snapshot = structuredClone(state);
  const afterRunner = recordPostWaterGrowth(state, growth);
  assert.notEqual(afterRunner, state);
  assert.deepEqual(state, snapshot);
  assert.equal(afterRunner.syncValue, growth.syncValue);
  const afterFill = recordFillWaterGrowth(afterRunner, fill);
  assert.notEqual(afterFill, afterRunner);
  assert.notEqual(afterFill, growth);
  assert.deepEqual(afterRunner, { syncValue: growth.syncValue, speedUp: true, harvestedCount: 2 });
  assert.deepEqual(afterFill, { syncValue: fill.syncValue, speedUp: true, harvestedCount: 5 });
  assert.deepEqual(growth, { syncValue: { id: "growth" }, speedUp: true, harvestedCount: 2 });
  assert.deepEqual(fill, { syncValue: { id: "fill" }, speedUp: 1, harvestedCount: 3 });
});
