import { AUTO_ONLY_LATE_ROUTE_GATES } from "./auto-only-route-dispatch-line.mjs";
// AUTO_ONLY=sign-claim 每日签到单次隔离门聚焦测试（合成假 fixture，不含真实账号数据）。
// 覆盖：精确门/未知值/普通轮拒绝；缺账本或已签零请求；正例仅 1 次 gs.sign.sign {patchDay:null}
// （回包含完整新账本可省配对 sync）；未证/拒绝/传输未知/损坏/pending/in-flight 阻断；同日与跨日。
import assert from "node:assert/strict";
import fs from "node:fs";
import { readDryrunSourceBundle } from "./fixtures/dryrun-source-bundle.mjs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  assertAutoOnlyValueKnown,
  assertRegularGardenCycleAllowed,
  resolveSignClaimOnlyAutoLoop,
} from "./automation-settings-readers.mjs";
import { makeSync, raw } from "./fixtures/cycle-test-helpers.mjs";
import {
  SIGN_CLAIM_ONLY_ARGS,
  SIGN_CLAIM_ONLY_IFACE,
  SIGN_CLAIM_ONLY_PHASES,
  assertSignClaimOnlyAction,
  assertSignClaimOnlyActions,
  createEmptySignClaimOnlyState,
  evaluateSignClaimOnlyVerification,
  isSafeSignClaimOnlyQueueSnapshot,
  planSignClaimOnly,
  readSignClaimOnlyState,
  resolveSignClaimOnlyStatePath,
  runSignClaimOnly,
} from "./sign-claim-gate.mjs";

const NOW = Date.parse("2026-12-25T12:00:00+08:00");
const DAY_MS = 24 * 60 * 60 * 1000;
const PROFILE = "sign-claim-test";
const VALID_ENV = {
  AUTO_ONLY: "sign-claim",
  ACTION: "auto-loop",
  MAX_CYCLES: "1",
  AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "3000",
  AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "7",
};

function signLedger(overrides = {}) {
  return { doneCount: 8, patches: [], lTime: NOW - DAY_MS, gradeRecord: [0], ...overrides };
}

function syncWithSign(sign, now = NOW) {
  const sync = makeSync({}, 0);
  return {
    ...sync,
    $usrTot: { ...sync.$usrTot, data: { ...sync.$usrTot.data, uid: "UID_MARKER_NOT_LEAK", nickname: "NICK_MARKER_NOT_LEAK" }, sign },
  };
}
function afterSigned(overrides = {}) {
  return signLedger({ doneCount: 9, lTime: NOW, ...overrides });
}
function afterNextDay(overrides = {}) {
  return signLedger({ doneCount: 10, lTime: NOW + DAY_MS, ...overrides });
}

function makeRecordingWs(handler) {
  const calls = [];
  return {
    calls,
    async request(iface, args, gsToken, meta) {
      calls.push({ iface, args, gsToken, meta });
      if (!handler) throw new Error("unexpected request " + iface);
      return handler(iface, args, calls.length);
    },
  };
}

function withTempState(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sign-claim-gate-test-"));
  try { return fn(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
async function withTempStateAsync(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sign-claim-gate-test-"));
  try { return await fn(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

function writeAttemptState(statePath, phase, extra = {}) {
  const state = createEmptySignClaimOnlyState(PROFILE);
  state.attempts.push({
    attemptId: "prior-attempt",
    phase,
    iface: SIGN_CLAIM_ONLY_IFACE,
    args: { ...SIGN_CLAIM_ONLY_ARGS },
    baseline: { signedToday: false },
    createdAt: "2026-12-25T00:00:00.000Z",
    updatedAt: "2026-12-25T00:00:00.000Z",
    ...extra,
  });
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, JSON.stringify(state), "utf8");
}

test("sign-claim resolver enables only exact once tuple with explicit safe queue env; typo/unknown/regular cycle rejected", () => {
  const disabled = { requested: false, enabled: false, reason: null };
  assert.deepEqual(resolveSignClaimOnlyAutoLoop({}), disabled);
  assert.deepEqual(resolveSignClaimOnlyAutoLoop(VALID_ENV), {
    requested: true, enabled: true, reason: "sign-claim-only-single-cycle",
  });
  for (const max of ["5", "6", "7", "8"]) {
    assert.equal(resolveSignClaimOnlyAutoLoop({
      ...VALID_ENV, AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: max, AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "3500",
    }).enabled, true, max);
  }
  for (const value of ["collection-scan", "sign-scan", "vip-gift", "sign_claim", "sign-claim ", "SIGN-CLAIM", "", undefined]) {
    assert.deepEqual(resolveSignClaimOnlyAutoLoop({ ...VALID_ENV, AUTO_ONLY: value }), disabled, String(value));
  }
  for (const bad of [
    { ACTION: "loop" }, { ACTION: "once" }, { ACTION: "orders-status" }, { ACTION: undefined },
    { MAX_CYCLES: "0" }, { MAX_CYCLES: "2" }, { MAX_CYCLES: undefined },
    { AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: undefined },
    { AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "" },
    { AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "2999" },
    { AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "3000.5" },
    { AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "abc" },
    { AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: undefined },
    { AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "" },
    { AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "0" },
    { AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "4" },
    { AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "9" },
    { AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "6.5" },
    { AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "abc" },
  ]) {
    assert.throws(
      () => resolveSignClaimOnlyAutoLoop({ ...VALID_ENV, ...bad }),
      (error) => error.code === "AUTO_ONLY_SIGN_CLAIM_UNSAFE" && error.reasons.length > 0,
      JSON.stringify(bad),
    );
  }
  assert.doesNotThrow(() => assertAutoOnlyValueKnown({ AUTO_ONLY: "sign-claim" }));
  for (const value of ["sign_claim", "sign-claim ", "SIGN-CLAIM", "sign", "sign-claim-only"]) {
    assert.throws(
      () => assertAutoOnlyValueKnown({ AUTO_ONLY: value }),
      (error) => error.code === "AUTO_ONLY_UNKNOWN",
      value,
    );
  }
  assert.throws(
    () => assertRegularGardenCycleAllowed({ AUTO_ONLY: "sign-claim" }),
    (error) => error.code === "AUTO_ONLY_SIGN_CLAIM_REGULAR_CYCLE_FORBIDDEN",
  );
});

test("action whitelist accepts only exact gs.sign.sign {patchDay:null}; paid patch/grade/extra/multi rejected", () => {
  const valid = { kind: "dailySign", iface: "gs.sign.sign", args: { patchDay: null } };
  assert.equal(assertSignClaimOnlyAction(valid), true);
  assert.equal(assertSignClaimOnlyActions([valid]), true);
  const badActions = [
    [null, "action-not-object"],
    [{ ...valid, iface: "gs.sign.recvGradeRwd" }, "iface-not-allowed"],
    [{ ...valid, iface: "gs.sign.sign_seven" }, "iface-not-allowed"],
    [{ ...valid, kind: "gradeReward" }, "kind-not-allowed"],
    [{ ...valid, args: { patchDay: 1 } }, "args-not-free-daily-sign"],
    [{ ...valid, args: { patchDay: 0 } }, "args-not-free-daily-sign"],
    [{ ...valid, args: { patchDay: null, extra: true } }, "args-not-free-daily-sign"],
    [{ ...valid, args: {} }, "args-not-free-daily-sign"],
    [{ ...valid, args: null }, "args-not-object"],
  ];
  for (const [action, reason] of badActions) {
    assert.throws(
      () => assertSignClaimOnlyAction(action),
      (error) => error.code === "SIGN_CLAIM_ONLY_ACTION_UNSAFE" && error.reasons.includes(reason),
      JSON.stringify(action),
    );
  }
  for (const list of [[], [valid, valid]]) {
    assert.throws(
      () => assertSignClaimOnlyActions(list),
      (error) => error.code === "SIGN_CLAIM_ONLY_ACTION_UNSAFE" && error.reasons.includes("action-count-not-one"),
    );
  }
});

test("queue snapshot guard accepts only explicit safe budget and leaves 2 slots for sign + paired sync", () => {
  const base = { maxRequestsPerCycle: 7, minIntervalMs: 3000, cycleSentCount: 3 };
  assert.equal(isSafeSignClaimOnlyQueueSnapshot(base), true);
  assert.equal(isSafeSignClaimOnlyQueueSnapshot({ ...base, cycleSentCount: 5 }), true);
  assert.equal(isSafeSignClaimOnlyQueueSnapshot({ ...base, cycleSentCount: 6 }), false);
  for (const bad of [
    { ...base, maxRequestsPerCycle: 0 }, { ...base, maxRequestsPerCycle: 4 },
    { ...base, maxRequestsPerCycle: 9 }, { ...base, maxRequestsPerCycle: 6.5 },
    { ...base, minIntervalMs: 2999 }, { ...base, minIntervalMs: 3000.5 },
    { ...base, cycleSentCount: -1 }, { ...base, cycleSentCount: 2.5 },
  ]) assert.equal(isSafeSignClaimOnlyQueueSnapshot(bad), false, JSON.stringify(bad));
  assert.equal(isSafeSignClaimOnlyQueueSnapshot(null), false);
});

test("missing, malformed, already-signed, unknown-today or config-unavailable ledgers make zero requests", async () => {
  await withTempStateAsync(async (dir) => {
    const statePath = path.join(dir, "gate.json");
    const sync = syncWithSign(signLedger());
    const missing = { ...makeSync({}, 0), $usrTot: { data: {} } };
    const cases = [
      ["missing-ledger", missing, {}, "blocked"],
      ["incomplete-ledger", syncWithSign({}), {}, "blocked"],
      ["bad-lTime", syncWithSign(signLedger({ lTime: "not-a-date" })), {}, "blocked"],
      ["already-signed", syncWithSign(afterSigned()), {}, "skipped"],
      ["config-unavailable", sync, { configPath: path.join(dir, "missing-config.text") }, "blocked"],
    ];
    for (const [label, ledgerSync, opts, phase] of cases) {
      const ws = makeRecordingWs();
      const result = await runSignClaimOnly({
        ws, gsToken: "test-token", syncValue: ledgerSync, statePath, profileId: PROFILE,
        nowMs: NOW, configPath: opts.configPath, log: () => {},
      });
      assert.equal(result.phase, phase, label);
      assert.equal(result.claimRequests, 0, label);
      assert.equal(result.requestAttempted, false, label);
      assert.equal(ws.calls.length, 0, label);
      assert.equal(fs.existsSync(statePath), false, label);
    }
    const plan = planSignClaimOnly(sync, { nowMs: NOW });
    assert.equal(plan.eligible, true);
    assert.equal(plan.action.iface, SIGN_CLAIM_ONLY_IFACE);
    assert.deepEqual(plan.action.args, { patchDay: null });
    assert.equal(plan.baseline.signedToday, false);
    assert.equal(plan.baseline.doneCount, 8);
    assert.equal(plan.baseline.signDay, 9);
    assert.equal(plan.baseline.totalSignDays, 8);
    assert.equal(plan.baseline.pendingActionCount, 1);
    assert.equal(plan.baseline.gradeThresholdCount, 4);
    assert.equal(plan.baseline.gradeClaimedCount, 1);
    assert.equal(plan.baseline.gradeUnclaimedCount, 3);
    assert.equal(plan.baseline.gradeClaimableCount, 0);
  });
});

test("positive path: exact once gs.sign.sign {patchDay:null} with complete response ledger confirms in 1 request and persists state", async () => {
  await withTempStateAsync(async (dir) => {
    const statePath = path.join(dir, "gate.json");
    const ws = makeRecordingWs((iface) => {
      assert.equal(iface, "gs.sign.sign");
      return raw({ $usrTot: { sign: afterSigned() } });
    });
    const result = await runSignClaimOnly({
      ws, gsToken: "test-token", syncValue: syncWithSign(signLedger()), statePath, profileId: PROFILE,
      nowMs: NOW, log: () => {},
    });
    assert.deepEqual(ws.calls.map((call) => call.iface), ["gs.sign.sign"]);
    assert.deepEqual(ws.calls[0].args, { patchDay: null });
    assert.equal(result.phase, "confirmed");
    assert.equal(result.confirmed, true);
    assert.equal(result.claimRequests, 1);
    assert.equal(result.pairedSyncRequests, 0);
    assert.equal(result.requestAttempted, true);
    assert.equal(result.attemptPhase, "confirmed");
    assert.equal(result.statePersisted, true);
    assert.equal(result.afterKnown, true);
    assert.equal(result.afterSignedToday, true);
    assert.equal(result.afterSignDay, 10);
    assert.equal(result.afterDoneCount, 9);
    assert.equal(result.afterTotalSignDays, 9);
    const saved = readSignClaimOnlyState(statePath);
    assert.equal(saved.ok, true);
    assert.equal(saved.state.attempts.length, 1);
    assert.equal(saved.state.attempts[0].phase, "confirmed");
    assert.equal(saved.state.attempts[0].iface, "gs.sign.sign");
    assert.deepEqual(saved.state.attempts[0].args, { patchDay: null });
    assert.equal(saved.state.attempts[0].verification.confirmed, true);
    assert.equal(JSON.stringify(saved).includes("UID_MARKER_NOT_LEAK"), false);
    const serialized = JSON.stringify(result);
    assert.equal(serialized.includes("UID_MARKER_NOT_LEAK"), false);
    assert.equal(serialized.includes("NICK_MARKER_NOT_LEAK"), false);
    assert.equal(serialized.includes(statePath), false);
  });
});

test("paired sync path: response alone unproven -> exactly one gs.usr.lazySync; never sends paid patch or grade", async () => {
  await withTempStateAsync(async (dir) => {
    const statePath = path.join(dir, "gate.json");
    const ws = makeRecordingWs((iface) => {
      if (iface === "gs.sign.sign") return raw({});
      if (iface === "gs.usr.lazySync") return raw({ $usrTot: { sign: afterSigned() } });
      throw new Error("unexpected iface " + iface);
    });
    const result = await runSignClaimOnly({
      ws, gsToken: "test-token", syncValue: syncWithSign(signLedger()), statePath, profileId: PROFILE,
      nowMs: NOW, log: () => {},
    });
    assert.deepEqual(ws.calls.map((call) => call.iface), ["gs.sign.sign", "gs.usr.lazySync"]);
    assert.deepEqual(ws.calls[0].args, { patchDay: null });
    assert.equal(result.phase, "confirmed");
    assert.equal(result.confirmed, true);
    assert.equal(result.claimRequests, 1);
    assert.equal(result.pairedSyncRequests, 1);
    assert.equal(result.afterSignedToday, true);
    const saved = readSignClaimOnlyState(statePath);
    assert.equal(saved.state.attempts[0].phase, "confirmed");
    assert.equal(saved.state.attempts[0].verification.pairedIface, "gs.usr.lazySync");
    assert.equal(ws.calls.some((call) => /recvGradeRwd|sign_seven|signType|enterSign/.test(call.iface)), false);
  });
});

test("accepted response but unconfirmed ledger -> verification-unknown, persisted and blocks any resend", async () => {
  await withTempStateAsync(async (dir) => {
    const statePath = path.join(dir, "gate.json");
    const ws = makeRecordingWs((iface) => {
      if (iface === "gs.sign.sign") return raw({});
      if (iface === "gs.usr.lazySync") return raw({ $usrTot: { sign: signLedger() } });
      throw new Error("unexpected iface " + iface);
    });
    const result = await runSignClaimOnly({
      ws, gsToken: "test-token", syncValue: syncWithSign(signLedger()), statePath, profileId: PROFILE,
      nowMs: NOW, log: () => {},
    });
    assert.deepEqual(ws.calls.map((call) => call.iface), ["gs.sign.sign", "gs.usr.lazySync"]);
    assert.equal(result.phase, "verification-unknown");
    assert.equal(result.confirmed, false);
    assert.equal(result.attemptPhase, "verification-unknown");
    assert.ok(result.reasons.includes("verification-unknown"));
    assert.equal(readSignClaimOnlyState(statePath).state.attempts[0].phase, "verification-unknown");
    const ws2 = makeRecordingWs();
    const blocked = await runSignClaimOnly({
      ws: ws2, gsToken: "test-token", syncValue: syncWithSign(signLedger()), statePath, profileId: PROFILE,
      nowMs: NOW, log: () => {},
    });
    assert.equal(blocked.phase, "state-blocked");
    assert.ok(blocked.reasons.includes("prior-unresolved-attempt"));
    assert.equal(blocked.attemptPhase, "verification-unknown");
    assert.equal(ws2.calls.length, 0);
    assert.equal(blocked.claimRequests, 0);
  });
});

test("rejected and delivery-unknown outcomes persist blocking state with zero retry; unproven after ledger nulls", async () => {
  await withTempStateAsync(async (dir) => {
    for (const [label, error, expectedPhase, reason] of [
      ["business-rejected", Object.assign(new Error("sign rejected"), { errMsg: { code: 501 } }), "rejected", "claim-rejected"],
      ["transport-unknown", new Error("socket closed"), "delivery-unknown", "claim-outcome-unknown"],
    ]) {
      const statePath = path.join(dir, label + ".json");
      const ws = makeRecordingWs(() => { throw error; });
      const result = await runSignClaimOnly({
        ws, gsToken: "test-token", syncValue: syncWithSign(signLedger()), statePath, profileId: PROFILE,
        nowMs: NOW, log: () => {},
      });
      assert.deepEqual(ws.calls.map((call) => call.iface), ["gs.sign.sign"], label);
      assert.deepEqual(ws.calls[0].args, { patchDay: null }, label);
      assert.equal(result.phase, expectedPhase, label);
      assert.equal(result.confirmed, false, label);
      assert.equal(result.claimRequests, 1, label);
      assert.equal(result.pairedSyncRequests, 0, label);
      assert.ok(result.reasons.includes(reason), label);
      const saved = readSignClaimOnlyState(statePath);
      assert.equal(saved.state.attempts[0].phase, expectedPhase, label);
      const ws2 = makeRecordingWs();
      const blocked = await runSignClaimOnly({
        ws: ws2, gsToken: "test-token", syncValue: syncWithSign(signLedger()), statePath, profileId: PROFILE,
        nowMs: NOW, log: () => {},
      });
      assert.equal(blocked.phase, "state-blocked", label);
      assert.equal(blocked.attemptPhase, expectedPhase, label);
      assert.equal(ws2.calls.length, 0, label);
    }
  });
});

test("prior pending/in-flight/rejected/delivery-unknown/verification-unknown or corrupt state blocks before request", async () => {
  await withTempStateAsync(async (dir) => {
    for (const phase of [
      SIGN_CLAIM_ONLY_PHASES.PENDING, SIGN_CLAIM_ONLY_PHASES.IN_FLIGHT, SIGN_CLAIM_ONLY_PHASES.REJECTED,
      SIGN_CLAIM_ONLY_PHASES.DELIVERY_UNKNOWN, SIGN_CLAIM_ONLY_PHASES.VERIFICATION_UNKNOWN,
    ]) {
      const statePath = path.join(dir, phase + ".json");
      writeAttemptState(statePath, phase);
      const ws = makeRecordingWs();
      const result = await runSignClaimOnly({
        ws, gsToken: "test-token", syncValue: syncWithSign(signLedger()), statePath, profileId: PROFILE,
        nowMs: NOW, log: () => {},
      });
      assert.equal(result.phase, "state-blocked", phase);
      assert.ok(result.reasons.includes("prior-unresolved-attempt"), phase);
      assert.equal(result.attemptPhase, phase, phase);
      assert.equal(ws.calls.length, 0, phase);
    }
    const corrupts = [
      ["bad-json", "{not-json"],
      ["bad-version", JSON.stringify({ version: 99, attempts: [] })],
      ["bad-attempts", JSON.stringify({ version: 1, attempts: "bad" })],
      ["paid-args", JSON.stringify({ version: 1, attempts: [{ attemptId: "a", phase: "pending", iface: "gs.sign.sign", args: { patchDay: 3 }, baseline: { signedToday: false } }] })],
      ["wrong-iface", JSON.stringify({ version: 1, attempts: [{ attemptId: "a", phase: "confirmed", iface: "gs.sign.recvGradeRwd", args: { patchDay: null }, baseline: { signedToday: false } }] })],
    ];
    for (const [label, body] of corrupts) {
      const statePath = path.join(dir, label + ".json");
      fs.writeFileSync(statePath, body, "utf8");
      const ws = makeRecordingWs();
      const result = await runSignClaimOnly({
        ws, gsToken: "test-token", syncValue: syncWithSign(signLedger()), statePath, profileId: PROFILE,
        nowMs: NOW, log: () => {},
      });
      assert.equal(result.phase, "state-blocked", label);
      assert.equal(ws.calls.length, 0, label);
      assert.equal(result.claimRequests, 0, label);
    }
  });
});

test("same-day confirmed repeat makes zero requests; cross-day uses actual ledger and allows one new confirmed attempt", async () => {
  await withTempStateAsync(async (dir) => {
    const statePath = path.join(dir, "gate.json");
    const ws = makeRecordingWs(() => raw({ $usrTot: { sign: afterSigned() } }));
    const first = await runSignClaimOnly({
      ws, gsToken: "test-token", syncValue: syncWithSign(signLedger()), statePath, profileId: PROFILE,
      nowMs: NOW, log: () => {},
    });
    assert.equal(first.phase, "confirmed");
    assert.equal(ws.calls.length, 1);
    const wsSame = makeRecordingWs();
    const same = await runSignClaimOnly({
      ws: wsSame, gsToken: "test-token", syncValue: syncWithSign(afterSigned()), statePath, profileId: PROFILE,
      nowMs: NOW, log: () => {},
    });
    assert.equal(same.phase, "skipped");
    assert.equal(same.claimRequests, 0);
    assert.equal(wsSame.calls.length, 0);
    assert.equal(readSignClaimOnlyState(statePath).state.attempts.length, 1);
    const nextNow = NOW + DAY_MS;
    const wsNext = makeRecordingWs(() => raw({ $usrTot: { sign: afterNextDay() } }));
    const nextSync = syncWithSign(signLedger({ doneCount: 9, lTime: NOW }));
    const next = await runSignClaimOnly({
      ws: wsNext, gsToken: "test-token", syncValue: nextSync, statePath, profileId: PROFILE,
      nowMs: nextNow, log: () => {},
    });
    assert.deepEqual(wsNext.calls.map((call) => call.iface), ["gs.sign.sign"]);
    assert.deepEqual(wsNext.calls[0].args, { patchDay: null });
    assert.equal(next.phase, "confirmed");
    assert.equal(next.beforeSignedToday, false);
    assert.equal(next.beforeSignDay, 10);
    assert.equal(next.beforeDoneCount, 9);
    assert.equal(next.afterSignedToday, true);
    assert.equal(next.afterDoneCount, 10);
    assert.equal(readSignClaimOnlyState(statePath).state.attempts.length, 2);
    assert.equal(readSignClaimOnlyState(statePath).state.attempts[1].phase, "confirmed");
  });
});

test("verification pure function: only after signedToday===true confirms; missing/unknown stays false with nulls", () => {
  const baseline = planSignClaimOnly(syncWithSign(signLedger()), { nowMs: NOW }).baseline;
  const ok = evaluateSignClaimOnlyVerification(baseline, syncWithSign(afterSigned()), { nowMs: NOW });
  assert.equal(ok.confirmed, true);
  assert.equal(ok.progressed, true);
  assert.equal(ok.afterKnown, true);
  assert.equal(ok.signedTodayAfter, true);
  const missing = evaluateSignClaimOnlyVerification(baseline, { $usrTot: {} }, { nowMs: NOW });
  assert.equal(missing.confirmed, false);
  assert.equal(missing.afterKnown, false);
  assert.equal(missing.signedTodayAfter, null);
  assert.equal(missing.doneCountAfter, null);
  assert.equal(missing.signDayAfter, null);
  assert.equal(missing.totalSignDaysAfter, null);
  assert.equal(missing.gradeClaimedCountAfter, null);
  const notYet = evaluateSignClaimOnlyVerification(baseline, syncWithSign(signLedger()), { nowMs: NOW });
  assert.equal(notYet.confirmed, false);
  assert.equal(notYet.signedTodayAfter, false);
  const badBaseline = evaluateSignClaimOnlyVerification({ signedToday: true }, syncWithSign(afterSigned()), { nowMs: NOW });
  assert.equal(badBaseline.confirmed, false);
});

test("state path is isolated under runtime/system/sign-claim-gate and rejects unsafe profile id", () => {
  const settingsPath = path.join(os.tmpdir(), "rt", "settings", "settings.json");
  const resolved = resolveSignClaimOnlyStatePath({ settingsPath, profileId: "p-1" });
  assert.equal(resolved, path.join(os.tmpdir(), "rt", "system", "sign-claim-gate", "p-1.json"));
  assert.equal(resolveSignClaimOnlyStatePath({ statePath: path.join(os.tmpdir(), "x.json") }), path.resolve(os.tmpdir(), "x.json"));
  assert.equal(resolveSignClaimOnlyStatePath({ settingsPath: null, profileId: "p" }), null);
  assert.throws(() => resolveSignClaimOnlyStatePath({ settingsPath, profileId: "../bad" }), TypeError);
  const empty = createEmptySignClaimOnlyState("p");
  assert.equal(empty.version, 1);
  assert.deepEqual(empty.attempts, []);
  assert.equal(SIGN_CLAIM_ONLY_ARGS.patchDay, null);
});

test("route sits after startup sync and before regular cycle; package-green lists sign-claim-gate", () => {
  const mainSource = fs.readFileSync(new URL("./inspect-garden-dryrun.mjs", import.meta.url), "utf8");
  const routeDecl = mainSource.indexOf("const signClaimOnlyRoute = resolveSignClaimOnlyAutoLoop();");
  const routeIndex = mainSource.indexOf("dispatchAutoOnlyGates(AUTO_ONLY_LATE_ROUTE_GATES");
  const lazyIndex = mainSource.indexOf('await rawRequest(ws, gsToken, "gs.usr.lazySync")');
  const bundle = readDryrunSourceBundle();
  const driverModuleIndex = bundle.indexOf("export async function runRegularAutoLoopDriver(");
  const cycleIndex = bundle.indexOf("syncValue = await runGardenCycle(ws, gsToken, syncValue, cycle, {");
  const driverCallIndex = mainSource.indexOf("await runRegularAutoLoopDriver(");
  assert.ok(routeDecl > 0);
  assert.ok(lazyIndex > 0);
  assert.ok(routeIndex > lazyIndex);
  assert.ok(driverCallIndex > routeIndex, "regular loop driver call must follow the late dispatch");
  assert.ok(driverModuleIndex > 0 && cycleIndex > driverModuleIndex, "regular driver module must contain the runGardenCycle call");
  const dispatchEnd = mainSource.indexOf(")) return;", routeIndex);
  assert.ok(dispatchEnd > routeIndex);
  const branch = mainSource.slice(routeIndex, dispatchEnd);
  const gate = AUTO_ONLY_LATE_ROUTE_GATES.find((entry) => entry.route === "signClaimOnlyRoute");
  assert.equal(gate?.runner, "runSignClaimOnlyAutoLoop");
  assert.ok(AUTO_ONLY_LATE_ROUTE_GATES.indexOf(gate) >= 0);
  assert.doesNotMatch(branch, /runGardenCycle|requestSync\(|rawRequest\(|\.request\(/);
  assert.match(mainSource, /export \{[\s\S]*\n  resolveSignClaimOnlyAutoLoop,\n/);
  assert.match(mainSource, /\n  runSignClaimOnlyAutoLoop,\n/);
  const gateSource = fs.readFileSync(new URL("./sign-claim-gate.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(gateSource, /\brunGardenCycle\(|\brunSignClaimRound\(|\bclaimDailySignOnce\(|\brunActions\(/);
  assert.match(gateSource, /requestSync\(ws, gsToken, SIGN_CLAIM_ONLY_IFACE,/);
  assert.match(gateSource, /\{ patchDay: null \}, "signOnlyClaim"\)/s);
  const packageGreenSource = fs.readFileSync(new URL("./system/package-green.mjs", import.meta.url), "utf8");
  assert.match(packageGreenSource, /"sign-claim-gate\.mjs",/);
});
