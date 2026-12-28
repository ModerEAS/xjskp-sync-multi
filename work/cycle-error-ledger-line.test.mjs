import assert from "node:assert/strict";
import test from "node:test";

import { createUserStoppedError } from "./automation-errors.mjs";
import { createCycleErrorRecorder } from "./cycle-error-ledger-line.mjs";

const CYCLE = 77;

function captureLog() {
  const oldLog = console.log;
  const lines = [];
  console.log = (...args) => { lines.push(args.map(String).join(" ")); };
  return { lines, restore: () => { console.log = oldLog; } };
}

function makeRecorder(overrides = {}) {
  const cycleErrors = overrides.cycleErrors || [];
  const healthCalls = overrides.healthCalls || [];
  const moduleHealth = Object.hasOwn(overrides, "moduleHealth")
    ? overrides.moduleHealth
    : { failure: (...args) => healthCalls.push(args) };
  return {
    recorder: createCycleErrorRecorder({ cycle: CYCLE, cycleErrors, moduleHealth }),
    cycleErrors, healthCalls,
  };
}

test("普通错误：写同一账本、原样返回 entry、调用同一 health.failure 且 JSON 日志字段一致", () => {
  const { recorder, cycleErrors, healthCalls } = makeRecorder();
  const err = new Error("boom");
  err.iface = "gs.testRead";
  err.experienceGuard = { predictionSource: "legacy-estimate" };
  const log = captureLog();
  try {
    const entry = recorder("harvestMatureError", err);
    assert.equal(cycleErrors.length, 1);
    assert.equal(cycleErrors[0], entry);
    assert.deepEqual(entry, {
      step: "harvestMatureError", message: "boom",
      customerOrderFailureCategory: null, submitErrorCategory: null,
      iface: "gs.testRead", experienceEstimateSource: "legacy-estimate",
    });
    assert.deepEqual(healthCalls, [[ "harvestMatureError", err, { cycle: CYCLE } ]]);
    assert.deepEqual(log.lines.map((line) => JSON.parse(line)), [{
      step: "harvestMatureError", cycle: CYCLE, message: "boom",
      customerOrderFailureCategory: null, submitErrorCategory: null,
      experienceEstimateSource: "legacy-estimate",
    }]);
  } finally { log.restore(); }
});

test("customerOrderSubmitError：普通失败同时填 finish-submit-error 两个分类", () => {
  const { recorder, cycleErrors } = makeRecorder();
  const err = new Error("order rejected");
  const log = captureLog();
  try {
    const entry = recorder("customerOrderSubmitError", err);
    assert.equal(entry.customerOrderFailureCategory, "finish-submit-error");
    assert.equal(entry.submitErrorCategory, "finish-submit-error");
    assert.equal(entry.iface, null);
    assert.equal(entry.experienceEstimateSource, null);
    assert.equal(cycleErrors[0], entry);
    assert.deepEqual(JSON.parse(log.lines[0]), {
      step: "customerOrderSubmitError", cycle: CYCLE, message: "order rejected",
      customerOrderFailureCategory: "finish-submit-error",
      submitErrorCategory: "finish-submit-error",
      experienceEstimateSource: null,
    });
  } finally { log.restore(); }
});

test("experience-action-blocked：写完整条目+health、只记精简日志、不调用普通分类器", () => {
  const { recorder, cycleErrors, healthCalls } = makeRecorder();
  const guard = {
    reason: "estimated-cap", predictionSource: "customer-order-noble-state-unknown",
    blockedIface: "gs.blockedIf", reasonText: "guard text",
  };
  const err = { reason: "experience-action-blocked", message: "skipped", experienceGuard: guard };
  const log = captureLog();
  try {
    const entry = recorder("someStep", err);
    assert.equal(cycleErrors[0], entry);
    assert.deepEqual(entry, {
      step: "someStep", category: "action-blocked",
      customerOrderFailureCategory: null, submitErrorCategory: null,
      skipped: true, reason: "estimated-cap", message: "skipped", iface: "gs.blockedIf",
      experienceEstimateSource: "customer-order-noble-state-unknown",
      customerOrderNobleStateUnknown: true, experienceGuard: guard,
    });
    assert.deepEqual(healthCalls, [[ "someStep", err, { cycle: CYCLE } ]]);
    assert.deepEqual(JSON.parse(log.lines[0]), {
      step: "someStep", cycle: CYCLE, category: "action-blocked",
      customerOrderFailureCategory: null, submitErrorCategory: null,
      experienceEstimateSource: "customer-order-noble-state-unknown",
      reason: "estimated-cap", message: "skipped",
    });
  } finally { log.restore(); }
});

test("action-blocked+customerOrderSubmitError：两个分类都是 experience-guard-blocked，iface 优先取错误自身", () => {
  const { recorder, healthCalls } = makeRecorder();
  const guard = { reason: "guard", predictionSource: "p", blockedIface: "gs.blocked" };
  const err = { reason: "experience-action-blocked", message: "m", iface: "gs.own", experienceGuard: guard };
  const log = captureLog();
  try {
    const entry = recorder("customerOrderSubmitError", err);
    assert.equal(entry.customerOrderFailureCategory, "experience-guard-blocked");
    assert.equal(entry.submitErrorCategory, "experience-guard-blocked");
    assert.equal(entry.iface, "gs.own");
    assert.equal(entry.customerOrderNobleStateUnknown, false);
    assert.equal(healthCalls.length, 1);
    assert.equal(JSON.parse(log.lines[0]).category, "action-blocked");
  } finally { log.restore(); }
});

test("四类致命错误原对象上抛，不写账本/health、不打日志", () => {
  const expired = new Error("会话已过期，请重新登录");
  const timeout = new Error("WS request timeout gs.usrLand.finish");
  const guardStop = Object.assign(new Error("guard stop"), { reason: "experience-guard" });
  const userStop = createUserStoppedError("test");
  for (const err of [expired, timeout, guardStop, userStop]) {
    const { recorder, cycleErrors, healthCalls } = makeRecorder();
    const log = captureLog();
    try {
      assert.throws(() => recorder("fatalStep", err), (thrown) => thrown === err);
      assert.equal(cycleErrors.length, 0);
      assert.equal(healthCalls.length, 0);
      assert.equal(log.lines.length, 0);
    } finally { log.restore(); }
  }
});

test("action-blocked 分支优先于其后致命判定：带 timeout 文案仍记账返回而非 throws", () => {
  const { recorder, cycleErrors, healthCalls } = makeRecorder();
  const err = { reason: "experience-action-blocked", message: "WS request timeout gs.blocked", experienceGuard: { reason: "guard" } };
  const log = captureLog();
  try {
    const entry = recorder("blockedStep", err);
    assert.equal(entry.category, "action-blocked");
    assert.equal(entry.reason, "guard");
    assert.equal(cycleErrors[0], entry);
    assert.equal(healthCalls.length, 1);
    assert.equal(log.lines.length, 1);
  } finally { log.restore(); }
});

test("非 Error 值使用 String 回退，缺省 moduleHealth 可省略，最小字段和日志保持", () => {
  const errors = [];
  const { recorder } = makeRecorder({ moduleHealth: undefined });
  const log = captureLog();
  try {
    const entryNull = recorder("nullValue", null);
    const entryString = recorder("stringValue", "plain failure");
    assert.match(entryNull.message, /null|undefined/);
    assert.equal(entryString.message, "plain failure");
    assert.deepEqual(Object.keys(entryString), [
      "step", "message", "customerOrderFailureCategory",
      "submitErrorCategory", "iface", "experienceEstimateSource",
    ]);
    assert.equal(entryString.customerOrderFailureCategory, null);
    assert.equal(entryString.iface, null);
    assert.equal(entryString.experienceEstimateSource, null);
    for (const line of log.lines) JSON.parse(line);
    assert.equal(log.lines.length, 2);
  } finally { log.restore(); }
  assert.equal(errors.length, 0);
});

test("同 ledger 的多个 recorder 共享追加顺序；各自日志用各自 cycle；旧条目对象不被改写", () => {
  const cycleErrors = [];
  const healthCallsA = [];
  const healthCallsB = [];
  const a = makeRecorder({ cycleErrors, healthCalls: healthCallsA }).recorder;
  const b = makeRecorder({ cycleErrors, healthCalls: healthCallsB }).recorder;
  const firstError = new Error("first");
  const log = captureLog();
  try {
    const first = a("stepA", firstError);
    const before = JSON.stringify(first);
    const second = b("stepB", new Error("second"));
    assert.equal(cycleErrors.length, 2);
    assert.equal(cycleErrors[0], first);
    assert.equal(cycleErrors[1], second);
    assert.equal(JSON.stringify(first), before);
    assert.equal(healthCallsA.length, 1);
    assert.equal(healthCallsB.length, 1);
    assert.equal(JSON.parse(log.lines[0]).cycle, CYCLE);
    assert.equal(JSON.parse(log.lines[1]).cycle, CYCLE);
  } finally { log.restore(); }
});
