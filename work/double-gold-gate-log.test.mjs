import test from "node:test";
import assert from "node:assert/strict";
import { DOUBLE_GOLD_SKIP_STEPS, buildDoubleGoldSkipLog } from "./double-gold-gate-log.mjs";

const ALLOWED_KEYS = ["step", "cycle", "reason", "gateActive", "remainingMs", "minRemainingMs", "skippedCount"];
const GATE = { ready: false, active: true, remainingMs: 59_999, minRemainingMs: 60_000 };

test("double gold skip steps are the four fixed, testable names", () => {
  assert.deepEqual(DOUBLE_GOLD_SKIP_STEPS, {
    customer: "customerOrderDoubleGoldSkip",
    ordinaryResident: "ordinaryResidentOrderDoubleGoldSkip",
    palace: "palaceOrderDoubleGoldSkip",
    flowerRack: "flowerRackDoubleGoldSkip",
  });
});

test("double gold skip log has a strict bounded field whitelist and never copies balances or raw payloads", () => {
  const log = buildDoubleGoldSkipLog("customer", {
    cycle: 9,
    gate: { ...GATE, gold: 999999, balance: "secret", eTime: "raw-etime", message: "raw-error", accountId: "secret-account" },
    skippedCount: 3,
    extra: { phase: "customerBeforeAction", waitingCount: 2, gold: 1, balance: 2, accountId: "x" },
  });
  assert.deepEqual(Object.keys(log).sort(), [...ALLOWED_KEYS, "phase", "waitingCount"].sort());
  assert.equal(log.step, "customerOrderDoubleGoldSkip");
  assert.equal(log.cycle, 9);
  assert.equal(log.reason, "double-gold-not-ready");
  assert.equal(log.gateActive, true);
  assert.equal(log.remainingMs, 59_999);
  assert.equal(log.minRemainingMs, 60_000);
  assert.equal(log.skippedCount, 3);
  assert.equal(log.phase, "customerBeforeAction");
  assert.equal(log.waitingCount, 2);
  const text = JSON.stringify(log);
  assert.doesNotMatch(text, /secret|raw-etime|raw-error|999999/);
  assert.equal(Object.keys(log).some((key) => /gold|balance|account/i.test(key)), false);
});

test("double gold skip log is bounded: no log when ready, nothing skipped, or flow unknown; malformed numbers are neutral", () => {
  assert.equal(buildDoubleGoldSkipLog("palace", { cycle: 1, gate: { ...GATE, ready: true }, skippedCount: 1 }), null);
  assert.equal(buildDoubleGoldSkipLog("palace", { cycle: 1, gate: GATE, skippedCount: 0 }), null);
  assert.equal(buildDoubleGoldSkipLog("unknown", { cycle: 1, gate: GATE, skippedCount: 1 }), null);
  const log = buildDoubleGoldSkipLog("flowerRack", { case: "junk", cycle: "not-number", gate: { ready: false, active: false, remainingMs: "NaN", minRemainingMs: undefined }, skippedCount: 2.9 });
  assert.equal(log.cycle, null);
  assert.equal(log.gateActive, false);
  assert.equal(log.remainingMs, 0);
  assert.equal(log.minRemainingMs, null);
  assert.equal(log.skippedCount, 2);
  assert.equal(log.phase, undefined);
  assert.equal(log.waitingCount, undefined);
});
