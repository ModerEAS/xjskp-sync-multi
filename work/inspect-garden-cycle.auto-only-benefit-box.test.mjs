import { AUTO_ONLY_LATE_ROUTE_GATES } from "./auto-only-route-dispatch-line.mjs";
// AUTO_ONLY=benefit-box 单功能隔离门聚焦测试（默认关，仅 once）。
// 覆盖：resolver/白名单/普通轮拒绝、零可领或账本缺失零请求、正常 1 箱只发 draw + 配对 lazySync
// 并确认账本、pending/未知/损坏状态阻断、发前落盘（draw 发出时状态已是 in-flight）、
// 失败不重试、confirmed 后可继续但每轮仍最多 1 箱、状态文件不含原始回包/凭据。
import assert from "node:assert/strict";
import fs from "node:fs";
import { readDryrunSourceBundle } from "./fixtures/dryrun-source-bundle.mjs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { AUTOMATION_GAME_CONTRACT } from "./automation-game-contract.mjs";
import { classifyExperienceInterface } from "./experience-settlement.mjs";
import { createRequestQueue, runWithRequestQueue } from "./request-queue.mjs";
import { BENEFIT_BOX_IFACES } from "./benefit-box-state.mjs";
import {
  BENEFIT_BOX_ONLY_ALLOWED_IFACES,
  BENEFIT_BOX_ONLY_IFACE,
  BENEFIT_BOX_ONLY_MAX_DRAWS_PER_RUN,
  BENEFIT_BOX_ONLY_PAIRED_SYNC_IFACE,
  BENEFIT_BOX_ONLY_PHASES,
  BENEFIT_BOX_ONLY_STATE_DIR_NAME,
  BENEFIT_BOX_ONLY_STATE_VERSION,
  BENEFIT_BOX_ONLY_STATE_FILE_SUFFIX,
  assertBenefitBoxOnlyDrawActions,
  planBenefitBoxOnlyClaim,
  readBenefitBoxOnlyState,
  resolveBenefitBoxOnlyStatePath,
} from "./benefit-box-only-gate.mjs";
import {
  VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
  assignCycleEnv,
  cycleTestSettingsPath,
  makeSync,
  raw,
} from "./fixtures/cycle-test-helpers.mjs";

const FIXED_NOW_MS = Date.parse("2026-12-25T06:00:00.000Z");
const TEST_PROFILE_ID = "benefit-box-gate-test";
const TEST_TOKEN = "test-token";
const ALLOWED_TUPLE = {
  AUTO_ONLY: "benefit-box",
  ACTION: "auto-loop",
  MAX_CYCLES: "1",
  AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "3000",
  AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "5",
};
let importSeq = 0;

function benefitBoxSync({ drawCnt = 3, resetCntTime = new Date(FIXED_NOW_MS).toISOString(), box = true } = {}) {
  const sync = makeSync({}, 0);
  if (box) sync.benefitBoxTot = { benefitBox: { drawCnt, resetCntTime } };
  return sync;
}

function configureBenefitBoxEnv(outDir, { env = {}, settings = {} } = {}) {
  const settingsPath = cycleTestSettingsPath(outDir);
  fs.writeFileSync(settingsPath, JSON.stringify({
    ...VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
    experienceGuardThresholdPercent: 0,
    ...settings,
  }), "utf8");
  delete process.env.TEAM_ORDER_STOP_PATH;
  delete process.env.AUTO_BENEFIT_BOX;
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    PROFILE_ID: TEST_PROFILE_ID,
    ...ALLOWED_TUPLE,
    ...env,
  });
  return settingsPath;
}

async function withIsolatedBenefitBoxTest(fn) {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "auto-only-benefit-box-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  Date.now = () => FIXED_NOW_MS;
  try {
    await fn(outDir);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
}

async function loadMainModule(tag) {
  importSeq += 1;
  return import("./inspect-garden-dryrun.mjs?auto-only-benefit-box-" + tag + "=" + importSeq);
}

async function loadBenefitBoxRunner() {
  const mod = await loadMainModule("runner");
  return mod.runBenefitBoxOnlyAutoLoop;
}

function readSummary(outDir) {
  return JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8")).summary;
}

function attemptRecord(phase, overrides = {}) {
  return {
    attemptId: "benefit-box-test-attempt",
    phase,
    iface: "gs.benefitBox.draw",
    args: {},
    maxDraws: 1,
    baseline: { drawCnt: 3, availableCount: 3, boxMax: 8, boxCdSeconds: 3600 },
    verification: null,
    createdAt: new Date(FIXED_NOW_MS).toISOString(),
    updatedAt: new Date(FIXED_NOW_MS).toISOString(),
    ...overrides,
  };
}

function stateWithAttempts(attempts) {
  return {
    version: BENEFIT_BOX_ONLY_STATE_VERSION,
    profileId: TEST_PROFILE_ID,
    attempts,
    lastObservation: null,
    updatedAt: null,
  };
}

function writeState(statePath, value) {
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, JSON.stringify(value), "utf8");
}

test("benefit-box resolver enables only the exact once tuple; other gates, unknown values and the regular cycle stay rejected", async () => {
  const {
    assertAutoOnlyValueKnown,
    assertRegularGardenCycleAllowed,
    resolveBenefitBoxOnlyAutoLoop,
    resolveFlowerRackOnlyAutoLoop,
    resolveFlowerUpgradeOnlyAutoLoop,
    resolveMonthFlowerBuyAutoLoop,
    resolveMonthFlowerScanAutoLoop,
    resolvePearlOnlyAutoLoop,
    resolveRoadGrowBox60AutoLoop,
    resolveRoadGrowBoxAutoLoop,
    resolveRoadGrowClaimAutoLoop,
    resolveRoadGrowOnlyAutoLoop,
    resolveRoadGrowScanAutoLoop,
  } = await import("./automation-settings-readers.mjs");
  const disabled = { requested: false, enabled: false, reason: null };
  assert.deepEqual(resolveBenefitBoxOnlyAutoLoop({}), disabled);
  for (const value of ["pearl", "flower-rack", "roadgrow", "roadgrow-scan", "roadgrow-box", "roadgrow-box60", "roadgrow-claim", "month-flower-scan", "month-flower-buy", "flower-upgrade"]) {
    assert.deepEqual(resolveBenefitBoxOnlyAutoLoop({ AUTO_ONLY: value, ACTION: "auto-loop", MAX_CYCLES: "1" }), disabled, value);
  }
  for (const resolver of [
    resolvePearlOnlyAutoLoop,
    resolveFlowerRackOnlyAutoLoop,
    resolveRoadGrowOnlyAutoLoop,
    resolveRoadGrowScanAutoLoop,
    resolveRoadGrowBoxAutoLoop,
    resolveRoadGrowBox60AutoLoop,
    resolveRoadGrowClaimAutoLoop,
    resolveMonthFlowerScanAutoLoop,
    resolveMonthFlowerBuyAutoLoop,
    resolveFlowerUpgradeOnlyAutoLoop,
  ]) {
    assert.deepEqual(resolver({ AUTO_ONLY: "benefit-box", ACTION: "auto-loop", MAX_CYCLES: "1" }), disabled);
  }
  assert.deepEqual(resolveBenefitBoxOnlyAutoLoop({ ...ALLOWED_TUPLE }), {
    requested: true,
    enabled: true,
    reason: "benefit-box-only-single-cycle",
  });
  for (const env of [
    { ACTION: "auto-loop", MAX_CYCLES: "2" },
    { ACTION: "auto-loop", MAX_CYCLES: "0" },
    { ACTION: "auto-loop", MAX_CYCLES: "" },
    { ACTION: "loop", MAX_CYCLES: "1" },
    { ACTION: "watch", MAX_CYCLES: "1" },
    { ACTION: "auto-loop", MAX_CYCLES: "1", AUTO_BENEFIT_BOX: "0" },
  ]) {
    assert.throws(
      () => resolveBenefitBoxOnlyAutoLoop({ ...ALLOWED_TUPLE, ...env }),
      (error) => error.code === "AUTO_ONLY_BENEFIT_BOX_UNSAFE" && error.reasons.length > 0,
    );
  }
  assert.doesNotThrow(() => assertAutoOnlyValueKnown({ AUTO_ONLY: "benefit-box" }));
  for (const value of ["benefit_box", "benefitbox", "benefit-box ", "BENEFIT-BOX", "benefit-box-extra"]) {
    assert.throws(() => assertAutoOnlyValueKnown({ AUTO_ONLY: value }), (error) => error.code === "AUTO_ONLY_UNKNOWN");
  }
  assert.doesNotThrow(() => assertRegularGardenCycleAllowed({}));
  assert.throws(
    () => assertRegularGardenCycleAllowed({ AUTO_ONLY: "benefit-box" }),
    (error) => error.code === "AUTO_ONLY_BENEFIT_BOX_REGULAR_CYCLE_FORBIDDEN",
  );
});

test("benefit-box resolver requires explicit queue throttle >=3000ms and only budget 5 or 6", async () => {
  const { resolveBenefitBoxOnlyAutoLoop } = await import("./automation-settings-readers.mjs");
  const enabled = { requested: true, enabled: true, reason: "benefit-box-only-single-cycle" };
  for (const max of ["5", "6"]) {
    assert.deepEqual(
      resolveBenefitBoxOnlyAutoLoop({ ...ALLOWED_TUPLE, AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: max }),
      enabled,
      max,
    );
  }
  assert.doesNotThrow(
    () => resolveBenefitBoxOnlyAutoLoop({ ...ALLOWED_TUPLE, AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "3001" }),
  );
  const unsafePatches = [
    { AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: undefined },
    { AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "" },
    { AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "0" },
    { AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "2500" },
    { AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "abc" },
    { AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "NaN" },
    { AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: undefined },
    { AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "" },
    { AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "0" },
    { AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "2" },
    { AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "4" },
    { AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "7" },
    { AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "6.5" },
    { AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "abc" },
    { AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "Infinity" },
  ];
  for (const patch of unsafePatches) {
    assert.throws(
      () => resolveBenefitBoxOnlyAutoLoop({ ...ALLOWED_TUPLE, ...patch }),
      (error) => error.code === "AUTO_ONLY_BENEFIT_BOX_UNSAFE"
        && error.reasons.some((reason) => reason.includes("AUTO_REQUEST_QUEUE_")),
      JSON.stringify(patch),
    );
  }
});

test("benefit-box runner refuses when the gate is off or the existing AUTO_BENEFIT_BOX switch is 0, with zero requests", async () => {
  await withIsolatedBenefitBoxTest(async (outDir) => {
    configureBenefitBoxEnv(outDir);
    delete process.env.AUTO_ONLY;
    const runner = await loadBenefitBoxRunner();
    const calls = [];
    const ws = { async request(iface) { calls.push(iface); return raw({}); } };
    await assert.rejects(
      () => runner(ws, TEST_TOKEN, benefitBoxSync(), {}),
      (error) => error.code === "AUTO_ONLY_BENEFIT_BOX_GATE_REQUIRED",
    );
    assert.deepEqual(calls, []);
    process.env.AUTO_ONLY = "benefit-box";
    process.env.AUTO_BENEFIT_BOX = "0";
    await assert.rejects(
      () => runner(ws, TEST_TOKEN, benefitBoxSync(), {}),
      (error) => error.code === "AUTO_ONLY_BENEFIT_BOX_UNSAFE" && error.reasons.length > 0,
    );
    assert.deepEqual(calls, []);
    const plan = planBenefitBoxOnlyClaim(benefitBoxSync(), { nowMs: FIXED_NOW_MS, env: { AUTO_BENEFIT_BOX: "0" } });
    assert.equal(plan.action, null);
    assert.equal(plan.phase, "setting-disabled");
  });
});

test("AUTO_ONLY=benefit-box non-once fails before login and unknown AUTO_ONLY values stay rejected", async () => {
  await withIsolatedBenefitBoxTest(async (outDir) => {
    configureBenefitBoxEnv(outDir);
    const { runAutomationSession } = await loadMainModule("main-guard");
    for (const patch of [
      { ACTION: "auto-loop", MAX_CYCLES: "2" },
      { ACTION: "auto-loop", MAX_CYCLES: "0" },
      { ACTION: "loop", MAX_CYCLES: "1" },
      { ACTION: "watch", MAX_CYCLES: "1" },
    ]) {
      Object.assign(process.env, patch);
      await assert.rejects(
        () => runAutomationSession({}),
        (error) => error.code === "AUTO_ONLY_BENEFIT_BOX_UNSAFE" && error.reasons.length > 0,
      );
    }
    delete process.env.AUTO_REQUEST_QUEUE_MAX_PER_CYCLE;
    Object.assign(process.env, { ACTION: "auto-loop", MAX_CYCLES: "1", AUTO_ONLY: "benefit-box" });
    await assert.rejects(
      () => runAutomationSession({}),
      (error) => error.code === "AUTO_ONLY_BENEFIT_BOX_UNSAFE"
        && error.reasons.some((reason) => reason.includes("AUTO_REQUEST_QUEUE_MAX_PER_CYCLE")),
    );
    Object.assign(process.env, {
      AUTO_ONLY: "benefit-box-typo",
      AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "5",
    });
    await assert.rejects(() => runAutomationSession({}), (error) => error.code === "AUTO_ONLY_UNKNOWN");
  });
});

test("runGardenCycle fails closed whenever AUTO_ONLY=benefit-box is set", async () => {
  await withIsolatedBenefitBoxTest(async (outDir) => {
    configureBenefitBoxEnv(outDir);
    const { runGardenCycle } = await loadMainModule("cycle-guard");
    for (const patch of [{}, { MAX_CYCLES: "2" }, { ACTION: "loop", MAX_CYCLES: "1" }]) {
      Object.assign(process.env, patch);
      const requestLog = [];
      await assert.rejects(
        () => runGardenCycle({
          async request(iface) {
            requestLog.push(iface);
            throw new Error("unexpected request");
          },
        }, TEST_TOKEN, benefitBoxSync(), 1),
        (error) => error.code === "AUTO_ONLY_BENEFIT_BOX_REGULAR_CYCLE_FORBIDDEN",
      );
      assert.deepEqual(requestLog, []);
    }
  });
});

test("benefit-box gate sends zero draw when no box, ledger is missing or the state path is unavailable", async () => {
  await withIsolatedBenefitBoxTest(async (outDir) => {
    configureBenefitBoxEnv(outDir);
    const runner = await loadBenefitBoxRunner();
    const calls = [];
    const ws = { async request(iface) { calls.push(iface); return raw({}); } };
    const zeroSync = benefitBoxSync({
      drawCnt: 0,
      resetCntTime: new Date(FIXED_NOW_MS - 10 * 60 * 1000).toISOString(),
    });
    const zero = await runner(ws, TEST_TOKEN, zeroSync, {});
    assert.deepEqual(calls, []);
    assert.equal(zero.phase, "no-available");
    assert.equal(zero.drawRequests, 0);
    assert.equal(zero.pairedSyncRequests, 0);
    const plan = planBenefitBoxOnlyClaim(zeroSync, { nowMs: FIXED_NOW_MS });
    assert.equal(plan.action, null);
    assert.deepEqual(plan.actions, []);
    assert.equal(plan.canReceive, false);
    assert.equal(plan.reasons.includes("benefit-box-no-available"), true);

    const unknown = await runner(ws, TEST_TOKEN, benefitBoxSync({ box: false }), {});
    assert.deepEqual(calls, []);
    assert.equal(unknown.phase, "ledger-unknown");
    assert.equal(unknown.drawRequests, 0);

    delete process.env.PROFILE_SETTINGS_PATH;
    const noState = await runner(ws, TEST_TOKEN, benefitBoxSync(), {});
    assert.deepEqual(calls, []);
    assert.equal(noState.phase, "state-blocked");
    assert.equal(noState.reasons.includes("state-path-unavailable"), true);
    assert.equal(noState.drawRequests, 0);
  });
});

test("benefit-box gate draws exactly once then verifies with one paired lazySync and confirms the ledger", async () => {
  await withIsolatedBenefitBoxTest(async (outDir) => {
    const settingsPath = configureBenefitBoxEnv(outDir, { env: { BENEFIT_BOX_MAX_ACTIONS_PER_CYCLE: "8" } });
    const runner = await loadBenefitBoxRunner();
    const statePath = resolveBenefitBoxOnlyStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    assert.equal(
      statePath,
      path.join(outDir, "runtime", "system", BENEFIT_BOX_ONLY_STATE_DIR_NAME, TEST_PROFILE_ID + BENEFIT_BOX_ONLY_STATE_FILE_SUFFIX),
    );
    assert.equal(statePath.startsWith(path.join(outDir, "runtime", "system")), true);
    assert.equal(statePath.startsWith(path.join(outDir, "runtime", "status")), false);

    const calls = [];
    let phaseSeenDuringDraw = null;
    const ws = {
      async request(iface, args) {
        calls.push({ iface, args });
        if (iface === BENEFIT_BOX_ONLY_IFACE) {
          const loaded = readBenefitBoxOnlyState(statePath);
          phaseSeenDuringDraw = loaded.ok && loaded.state
            ? loaded.state.attempts.at(-1).phase
            : null;
          return raw({
            benefitBoxTot: { benefitBox: { drawCnt: 7, resetCntTime: new Date(FIXED_NOW_MS).toISOString() } },
            secretRawSentinel: "raw-response-sentinel-must-not-be-stored",
          });
        }
        if (iface === BENEFIT_BOX_ONLY_PAIRED_SYNC_IFACE) {
          return raw({
            benefitBoxTot: { benefitBox: { drawCnt: 7, resetCntTime: new Date(FIXED_NOW_MS).toISOString() } },
          });
        }
        throw new Error("unexpected interface");
      },
    };
    const result = await runner(ws, TEST_TOKEN, benefitBoxSync({ drawCnt: 8 }), {});
    assert.deepEqual(calls.map((call) => call.iface), ["gs.benefitBox.draw", "gs.usr.lazySync"]);
    assert.deepEqual(calls.map((call) => call.args), [{}, {}]);
    assert.equal(calls.length, 2);
    assert.equal(phaseSeenDuringDraw, "in-flight");
    assert.equal(result.phase, "confirmed");
    assert.equal(result.drawRequests, 1);
    assert.equal(result.pairedSyncRequests, 1);
    assert.equal(result.availableBefore, 8);
    assert.equal(result.availableAfter, 7);
    assert.equal(result.drawCntBefore, 8);
    assert.equal(result.drawCntAfter, 7);

    const state = JSON.parse(fs.readFileSync(statePath, "utf8"));
    assert.equal(state.version, BENEFIT_BOX_ONLY_STATE_VERSION);
    assert.equal(state.attempts.length, 1);
    assert.equal(state.attempts[0].phase, "confirmed");
    assert.equal(state.attempts[0].iface, "gs.benefitBox.draw");
    assert.deepEqual(state.attempts[0].args, {});
    assert.equal(state.attempts[0].maxDraws, 1);
    assert.equal(state.attempts[0].baseline.drawCnt, 8);
    assert.equal(state.attempts[0].baseline.availableCount, 8);
    assert.equal(state.attempts[0].verification.confirmed, true);
    assert.equal(state.attempts[0].verification.pairedIface, "gs.usr.lazySync");
    assert.equal(state.attempts[0].verification.drawCntAfter, 7);
    assert.deepEqual(Object.keys(state.attempts[0]).sort(), [
      "args", "attemptId", "baseline", "createdAt", "iface", "maxDraws", "phase", "updatedAt", "verification",
    ]);
    assert.deepEqual(Object.keys(state.attempts[0].verification).sort(), [
      "availableCountAfter", "confirmed", "drawCntAfter", "pairedIface",
    ]);
    const rawStateText = fs.readFileSync(statePath, "utf8");
    assert.equal(rawStateText.includes(TEST_TOKEN), false);
    assert.equal(rawStateText.includes("raw-response-sentinel"), false);
    assert.equal(rawStateText.includes("nickname"), false);

    const summary = readSummary(outDir);
    assert.equal(summary.autoOnly, "benefit-box");
  });
});

test("pending, unknown, failed or corrupt benefit-box state blocks every later draw and stays untouched", async () => {
  await withIsolatedBenefitBoxTest(async (outDir) => {
    const settingsPath = configureBenefitBoxEnv(outDir);
    const runner = await loadBenefitBoxRunner();
    const statePath = resolveBenefitBoxOnlyStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    for (const phase of ["pending", "in-flight", "rejected", "delivery-unknown", "verification-unknown"]) {
      writeState(statePath, stateWithAttempts([attemptRecord(phase)]));
      const before = fs.readFileSync(statePath, "utf8");
      const calls = [];
      const ws = { async request(iface) { calls.push(iface); return raw({}); } };
      const result = await runner(ws, TEST_TOKEN, benefitBoxSync(), {});
      assert.deepEqual(calls, [], phase);
      assert.equal(result.phase, "state-blocked", phase);
      assert.equal(result.attemptPhase, phase, phase);
      assert.equal(result.reasons.includes("prior-unresolved-attempt"), true, phase);
      assert.equal(result.drawRequests, 0, phase);
      assert.equal(result.pairedSyncRequests, 0, phase);
      assert.equal(fs.readFileSync(statePath, "utf8"), before, phase);
    }
    const badStates = [
      "{not-json",
      JSON.stringify({ version: 99, profileId: TEST_PROFILE_ID, attempts: [] }),
      JSON.stringify({ version: BENEFIT_BOX_ONLY_STATE_VERSION, profileId: TEST_PROFILE_ID, attempts: "nope" }),
      JSON.stringify(stateWithAttempts([attemptRecord("in-flight", { iface: "gs.other" })])),
      JSON.stringify(stateWithAttempts([attemptRecord("mystery-phase")])),
      JSON.stringify(stateWithAttempts([attemptRecord("in-flight", { maxDraws: 2 })])),
      JSON.stringify(stateWithAttempts([attemptRecord("in-flight", { args: { count: 2 } })])),
    ];
    for (const text of badStates) {
      fs.writeFileSync(statePath, text, "utf8");
      const calls = [];
      const ws = { async request(iface) { calls.push(iface); return raw({}); } };
      const result = await runner(ws, TEST_TOKEN, benefitBoxSync(), {});
      assert.deepEqual(calls, []);
      assert.equal(result.phase, "state-blocked");
      assert.equal(result.drawRequests, 0);
      assert.equal(result.pairedSyncRequests, 0);
    }
  });
});

test("confirmed state lets a later run draw again, but each run stays capped at one box", async () => {
  await withIsolatedBenefitBoxTest(async (outDir) => {
    const settingsPath = configureBenefitBoxEnv(outDir);
    const runner = await loadBenefitBoxRunner();
    const statePath = resolveBenefitBoxOnlyStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    writeState(statePath, stateWithAttempts([attemptRecord("confirmed", {
      verification: {
        pairedIface: "gs.usr.lazySync",
        confirmed: true,
        drawCntAfter: 2,
        availableCountAfter: 2,
      },
    })]));

    for (const beforeCount of [3, 2, 1]) {
      const calls = [];
      let afterCount = null;
      const ws = {
        async request(iface) {
          calls.push(iface);
          if (iface === BENEFIT_BOX_ONLY_IFACE) {
            afterCount = beforeCount - 1;
            return raw({});
          }
          if (iface === BENEFIT_BOX_ONLY_PAIRED_SYNC_IFACE) {
            return raw({
              benefitBoxTot: {
                benefitBox: { drawCnt: afterCount, resetCntTime: new Date(FIXED_NOW_MS).toISOString() },
              },
            });
          }
          throw new Error("unexpected interface");
        },
      };
      const result = await runner(ws, TEST_TOKEN, benefitBoxSync({ drawCnt: beforeCount }), {});
      assert.deepEqual(calls, ["gs.benefitBox.draw", "gs.usr.lazySync"]);
      assert.equal(result.phase, "confirmed");
      assert.equal(result.drawRequests, 1);
      assert.equal(result.availableAfter, beforeCount - 1);
    }
    const state = JSON.parse(fs.readFileSync(statePath, "utf8"));
    assert.equal(state.attempts.length, 4);
    assert.deepEqual(state.attempts.map((attempt) => attempt.phase), ["confirmed", "confirmed", "confirmed", "confirmed"]);

    const calls = [];
    const empty = await runner({
      async request(iface) { calls.push(iface); return raw({}); },
    }, TEST_TOKEN, benefitBoxSync({ drawCnt: 0 }), {});
    assert.deepEqual(calls, []);
    assert.equal(empty.phase, "no-available");
    assert.equal(JSON.parse(fs.readFileSync(statePath, "utf8")).attempts.length, 4);
  });
});

test("a rejected draw stops at one request, records rejected and blocks any retry", async () => {
  await withIsolatedBenefitBoxTest(async (outDir) => {
    const settingsPath = configureBenefitBoxEnv(outDir);
    const runner = await loadBenefitBoxRunner();
    const statePath = resolveBenefitBoxOnlyStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    const calls = [];
    const ws = {
      async request(iface) {
        calls.push(iface);
        return { m: { code: 40001, msg: "fixture-rejection" } };
      },
    };
    const result = await runner(ws, TEST_TOKEN, benefitBoxSync(), {});
    assert.deepEqual(calls, ["gs.benefitBox.draw"]);
    assert.equal(result.phase, "rejected");
    assert.equal(result.drawRequests, 1);
    assert.equal(result.pairedSyncRequests, 0);
    const state = JSON.parse(fs.readFileSync(statePath, "utf8"));
    assert.equal(state.attempts.length, 1);
    assert.equal(state.attempts[0].phase, "rejected");
    assert.equal(state.attempts[0].error.category, "business-rejected");
    const text = fs.readFileSync(statePath, "utf8");
    assert.equal(text.includes("fixture-rejection"), false);

    const secondCalls = [];
    const second = await runner({
      async request(iface) { secondCalls.push(iface); return raw({}); },
    }, TEST_TOKEN, benefitBoxSync(), {});
    assert.deepEqual(secondCalls, []);
    assert.equal(second.phase, "state-blocked");
    assert.equal(second.attemptPhase, "rejected");
  });
});

test("a draw transport error is recorded as delivery-unknown and never retried", async () => {
  await withIsolatedBenefitBoxTest(async (outDir) => {
    const settingsPath = configureBenefitBoxEnv(outDir);
    const runner = await loadBenefitBoxRunner();
    const statePath = resolveBenefitBoxOnlyStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    const calls = [];
    const ws = {
      async request(iface) {
        calls.push(iface);
        throw new Error("socket closed before reply");
      },
    };
    const result = await runner(ws, TEST_TOKEN, benefitBoxSync(), {});
    assert.deepEqual(calls, ["gs.benefitBox.draw"]);
    assert.equal(result.phase, "delivery-unknown");
    assert.equal(result.drawRequests, 1);
    assert.equal(result.pairedSyncRequests, 0);
    const state = JSON.parse(fs.readFileSync(statePath, "utf8"));
    assert.equal(state.attempts.length, 1);
    assert.equal(state.attempts[0].phase, "delivery-unknown");

    const secondCalls = [];
    const second = await runner({
      async request(iface) { secondCalls.push(iface); return raw({}); },
    }, TEST_TOKEN, benefitBoxSync(), {});
    assert.deepEqual(secondCalls, []);
    assert.equal(second.phase, "state-blocked");
    assert.equal(second.attemptPhase, "delivery-unknown");
  });
});

test("a successful draw with failed or non-confirming paired sync becomes verification-unknown and blocks retry", async () => {
  await withIsolatedBenefitBoxTest(async (outDir) => {
    const settingsPath = configureBenefitBoxEnv(outDir);
    const runner = await loadBenefitBoxRunner();
    const statePath = resolveBenefitBoxOnlyStatePath({ settingsPath, profileId: TEST_PROFILE_ID });

    const calls = [];
    const ws = {
      async request(iface) {
        calls.push(iface);
        if (iface === BENEFIT_BOX_ONLY_IFACE) return raw({});
        throw new Error("sync transport failed");
      },
    };
    const failed = await runner(ws, TEST_TOKEN, benefitBoxSync(), {});
    assert.deepEqual(calls, ["gs.benefitBox.draw", "gs.usr.lazySync"]);
    assert.equal(failed.phase, "verification-unknown");
    assert.equal(failed.drawRequests, 1);
    assert.equal(failed.pairedSyncRequests, 1);
    assert.equal(JSON.parse(fs.readFileSync(statePath, "utf8")).attempts[0].phase, "verification-unknown");

    const blockedCalls = [];
    const blocked = await runner({
      async request(iface) { blockedCalls.push(iface); return raw({}); },
    }, TEST_TOKEN, benefitBoxSync(), {});
    assert.deepEqual(blockedCalls, []);
    assert.equal(blocked.phase, "state-blocked");
    assert.equal(blocked.attemptPhase, "verification-unknown");

    fs.rmSync(statePath);
    const unchangedCalls = [];
    const unchanged = await runner({
      async request(iface) {
        unchangedCalls.push(iface);
        if (iface === BENEFIT_BOX_ONLY_IFACE) return raw({});
        return raw({
          benefitBoxTot: { benefitBox: { drawCnt: 3, resetCntTime: new Date(FIXED_NOW_MS).toISOString() } },
        });
      },
    }, TEST_TOKEN, benefitBoxSync({ drawCnt: 3 }), {});
    assert.deepEqual(unchangedCalls, ["gs.benefitBox.draw", "gs.usr.lazySync"]);
    assert.equal(unchanged.phase, "verification-unknown");
    assert.equal(unchanged.availableBefore, 3);
    assert.equal(unchanged.availableAfter, 3);
    const state = JSON.parse(fs.readFileSync(statePath, "utf8"));
    assert.equal(state.attempts.length, 1);
    assert.equal(state.attempts[0].phase, "verification-unknown");
    assert.equal(state.attempts[0].verification.confirmed, false);
    assert.equal(state.attempts[0].verification.drawCntAfter, 3);
  });
});

test("ledger confirmation never treats a missing after field as zero and requires a real decrease", async () => {
  const { evaluateBenefitBoxDrawVerification } = await import("./benefit-box-only-gate.mjs");
  const baseline = { drawCnt: 8, availableCount: 8 };
  // known=true 但两字段都缺失：不可比，不得 confirmed。
  const bothMissing = evaluateBenefitBoxDrawVerification(baseline, { known: true });
  assert.equal(bothMissing.confirmed, false);
  assert.equal(bothMissing.drawCntAfter, null);
  assert.equal(bothMissing.availableCountAfter, null);
  // availableCount 缺失 + drawCnt 未降（8 与 8）：旧逻辑把 availableAfter 默认成 0 会误判 confirmed。
  const availableMissing = evaluateBenefitBoxDrawVerification(baseline, { known: true, drawCnt: 8 });
  assert.equal(availableMissing.confirmed, false);
  assert.equal(availableMissing.drawCntAfter, 8);
  assert.equal(availableMissing.availableCountAfter, null);
  // 仅 drawCnt 下降 → confirmed（缺失字段不做比较）。
  const drawOnly = evaluateBenefitBoxDrawVerification(baseline, { known: true, drawCnt: 7 });
  assert.equal(drawOnly.confirmed, true);
  assert.equal(drawOnly.availableCountAfter, null);
  // 仅 availableCount 下降 → confirmed。
  const availableOnly = evaluateBenefitBoxDrawVerification(baseline, { known: true, availableCount: 7 });
  assert.equal(availableOnly.confirmed, true);
  assert.equal(availableOnly.drawCntAfter, null);
  // 两字段都未下降或更高 → 不得 confirmed。
  assert.equal(evaluateBenefitBoxDrawVerification(baseline, { known: true, drawCnt: 8, availableCount: 8 }).confirmed, false);
  assert.equal(evaluateBenefitBoxDrawVerification(baseline, { known: true, drawCnt: 9, availableCount: 9 }).confirmed, false);
  // known=false 时即使数值下降也不算 confirmed。
  assert.equal(evaluateBenefitBoxDrawVerification(baseline, { known: false, drawCnt: 7, availableCount: 7 }).confirmed, false);
  // 非有限数值/字符串按缺失处理，绝不当 0。
  const weird = evaluateBenefitBoxDrawVerification(baseline, { known: true, drawCnt: "7", availableCount: Number.NaN });
  assert.equal(weird.confirmed, false);
  assert.equal(weird.drawCntAfter, null);
  assert.equal(weird.availableCountAfter, null);
});

test("benefit-box plan caps an 8-box ledger at one draw and the assertion rejects unsafe multi-draw plans", () => {
  assert.deepEqual(BENEFIT_BOX_ONLY_ALLOWED_IFACES, ["gs.benefitBox.draw", "gs.usr.lazySync"]);
  assert.equal(BENEFIT_BOX_ONLY_IFACE, BENEFIT_BOX_IFACES.draw);
  assert.equal(BENEFIT_BOX_ONLY_MAX_DRAWS_PER_RUN, 1);
  assert.equal(Object.keys(BENEFIT_BOX_ONLY_PHASES).length, 6);
  const plan = planBenefitBoxOnlyClaim(benefitBoxSync({ drawCnt: 8 }), { nowMs: FIXED_NOW_MS });
  assert.equal(plan.phase, "ready");
  assert.equal(plan.actions.length, 1);
  assert.equal(plan.actions[0].iface, "gs.benefitBox.draw");
  assert.deepEqual(plan.actions[0].args, {});
  assert.equal(plan.actions[0].maxDraws, 1);
  const action = plan.actions[0];
  assert.equal(assertBenefitBoxOnlyDrawActions([action]).length, 1);
  assert.throws(
    () => assertBenefitBoxOnlyDrawActions([action, action]),
    (error) => error.code === "AUTO_ONLY_BENEFIT_BOX_PLAN_UNSAFE" && error.reasons.length > 0,
  );
  assert.throws(
    () => assertBenefitBoxOnlyDrawActions([{ ...action, args: { count: 2 } }]),
    (error) => error.code === "AUTO_ONLY_BENEFIT_BOX_PLAN_UNSAFE",
  );
  assert.throws(
    () => assertBenefitBoxOnlyDrawActions([{ ...action, iface: "gs.taskDly.enter" }]),
    (error) => error.code === "AUTO_ONLY_BENEFIT_BOX_PLAN_UNSAFE",
  );
});

test("benefit-box gate refuses before draw when the active request queue budget cannot cover draw plus paired sync", async () => {
  await withIsolatedBenefitBoxTest(async (outDir) => {
    const settingsPath = configureBenefitBoxEnv(outDir);
    const runner = await loadBenefitBoxRunner();
    const statePath = resolveBenefitBoxOnlyStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    const calls = [];
    const queue = createRequestQueue({
      maxRequestsPerCycle: 2,
      send: async (iface) => { calls.push(iface); return { value: {} }; },
    });
    // 模拟启动同步已用掉 1 个名额（真实链路为 lazySync / usrLand.refresh / 经验保护 lazySync 共 3 个）。
    await runWithRequestQueue(queue, () => queue.send("gs.usr.lazySync", {}));
    const result = await runWithRequestQueue(queue, () => runner({
      async request(iface) { calls.push(iface); return raw({}); },
    }, TEST_TOKEN, benefitBoxSync(), {}));
    assert.deepEqual(calls, ["gs.usr.lazySync"]);
    assert.equal(result.phase, "queue-budget-blocked");
    assert.equal(result.reasons.includes("request-queue-budget-insufficient"), true);
    assert.equal(result.drawRequests, 0);
    assert.equal(fs.existsSync(statePath), false);
  });
});

test("benefit-box gate never runs when the active queue is unlimited (max=0) or missing a safe budget", async () => {
  await withIsolatedBenefitBoxTest(async (outDir) => {
    configureBenefitBoxEnv(outDir);
    const runner = await loadBenefitBoxRunner();
    const unlimitedCalls = [];
    const unlimitedQueue = createRequestQueue({
      maxRequestsPerCycle: 0,
      send: async (iface) => { unlimitedCalls.push(iface); return { value: {} }; },
    });
    const unlimitedResult = await runWithRequestQueue(unlimitedQueue, () => runner({
      async request(iface) { unlimitedCalls.push(iface); return raw({}); },
    }, TEST_TOKEN, benefitBoxSync(), {}));
    assert.deepEqual(unlimitedCalls, []);
    assert.equal(unlimitedResult.phase, "queue-budget-blocked");
    assert.equal(unlimitedResult.reasons.includes("request-queue-budget-insufficient"), true);
    assert.equal(unlimitedResult.drawRequests, 0);
    assert.equal(unlimitedResult.pairedSyncRequests, 0);
  });
});

test("benefit-box gate fits exactly in queue budget 5 after three startup syncs and confirms the ledger", async () => {
  await withIsolatedBenefitBoxTest(async (outDir) => {
    const settingsPath = configureBenefitBoxEnv(outDir, {
      env: { AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "5" },
    });
    const runner = await loadBenefitBoxRunner();
    const statePath = resolveBenefitBoxOnlyStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    const sent = [];
    let ledger = 8;
    const queue = createRequestQueue({
      minIntervalMs: 3000,
      maxRequestsPerCycle: 5,
      now: () => FIXED_NOW_MS,
      wait: async () => {},
      send: async (iface) => {
        sent.push(iface);
        if (iface === "gs.usr.lazySync") {
          return raw({
            benefitBoxTot: {
              benefitBox: { drawCnt: ledger, resetCntTime: new Date(FIXED_NOW_MS).toISOString() },
            },
          });
        }
        if (iface === "gs.usrLand.refresh") return raw({});
        if (iface === "gs.benefitBox.draw") {
          ledger -= 1;
          return {
            value: {
              benefitBoxTot: {
                benefitBox: { drawCnt: ledger, resetCntTime: new Date(FIXED_NOW_MS).toISOString() },
              },
            },
          };
        }
        throw new Error("unexpected queue interface: " + iface);
      },
    });
    const result = await runWithRequestQueue(queue, async () => {
      // 启动同步实需 3 次：gs.usr.lazySync ×2 + gs.usrLand.refresh ×1。
      await queue.send("gs.usr.lazySync", {});
      await queue.send("gs.usr.lazySync", {});
      await queue.send("gs.usrLand.refresh", {});
      return runner({
        async request() { throw new Error("active queue should handle every request"); },
      }, TEST_TOKEN, benefitBoxSync({ drawCnt: 8 }), {});
    });
    assert.deepEqual(sent, [
      "gs.usr.lazySync", "gs.usr.lazySync", "gs.usrLand.refresh",
      "gs.benefitBox.draw", "gs.usr.lazySync",
    ]);
    assert.equal(queue.snapshot().cycleSentCount, 5);
    assert.equal(result.phase, "confirmed");
    assert.equal(result.drawRequests, 1);
    assert.equal(result.pairedSyncRequests, 1);
    assert.equal(result.availableAfter, 7);
    assert.equal(JSON.parse(fs.readFileSync(statePath, "utf8")).attempts[0].phase, "confirmed");
  });
});

test("benefit-box gate reuses the frozen contract entry, package-green lists the module, and the dryrun route sits after startup sync before the regular cycle", () => {
  const entry = AUTOMATION_GAME_CONTRACT.interfaces.find(
    (candidate) => candidate.iface === "gs.benefitBox.draw",
  );
  assert.ok(entry);
  assert.equal(entry.domain, "benefit-box");
  assert.equal(entry.evidence, "literal");
  assert.equal(entry.argKeys, undefined);
  assert.equal(classifyExperienceInterface("gs.benefitBox.draw").kind, "none");

  const gateSource = fs.readFileSync(new URL("./benefit-box-only-gate.mjs", import.meta.url), "utf8");
  const code = gateSource.split("\n").filter((line) => !line.trim().startsWith("//")).join("\n");
  const ifaces = code.match(/gs\.[A-Za-z]+(?:\.[A-Za-z]+)+/g) || [];
  for (const iface of new Set(ifaces)) {
    assert.equal(BENEFIT_BOX_ONLY_ALLOWED_IFACES.includes(iface), true, iface);
  }
  assert.equal(code.includes("autoReceiveBenefitBox"), false);
  assert.equal(code.includes("getAutoReceiveBenefitBoxActions"), false);
  assert.equal(code.includes("BENEFIT_BOX_MAX_ACTIONS_PER_CYCLE"), false);

  const packageGreen = fs.readFileSync(new URL("./system/package-green.mjs", import.meta.url), "utf8");
  assert.equal(packageGreen.includes('"benefit-box-only-gate.mjs"'), true);

  const mainSource = fs.readFileSync(new URL("./inspect-garden-dryrun.mjs", import.meta.url), "utf8");
  const loginIndex = mainSource.indexOf("await openGameWsSession(");
  const routeIndex = mainSource.indexOf("dispatchAutoOnlyGates(AUTO_ONLY_LATE_ROUTE_GATES");
  const startupSyncIndex = mainSource.indexOf("const startupRefresh = await refreshExperienceGuardSync(");
  const lazyIndex = mainSource.indexOf('const lazyRaw = await rawRequest(ws, gsToken, "gs.usr.lazySync");');
  const landIndex = mainSource.indexOf('const refreshRaw = await rawRequest(ws, gsToken, "gs.usrLand.refresh");');
  const bundle = readDryrunSourceBundle();
  const driverModuleIndex = bundle.indexOf("export async function runRegularAutoLoopDriver(");
  const cycleIndex = bundle.indexOf("syncValue = await runGardenCycle(");
  const driverCallIndex = mainSource.indexOf("await runRegularAutoLoopDriver(");
  assert.ok(loginIndex > 0);
  assert.ok(routeIndex > loginIndex);
  assert.ok(routeIndex > lazyIndex);
  assert.ok(routeIndex > landIndex);
  assert.ok(routeIndex > startupSyncIndex);
  assert.ok(driverCallIndex > routeIndex, "regular loop driver call must follow the late dispatch");
  assert.ok(driverModuleIndex > 0 && cycleIndex > driverModuleIndex, "regular driver module must contain the runGardenCycle call");
  const gate = AUTO_ONLY_LATE_ROUTE_GATES.find((entry) => entry.route === "benefitBoxOnlyRoute");
  assert.equal(gate?.runner, "runBenefitBoxOnlyAutoLoop");
  assert.match(mainSource, /const benefitBoxOnlyRoute = resolveBenefitBoxOnlyAutoLoop\(\);/);
});
