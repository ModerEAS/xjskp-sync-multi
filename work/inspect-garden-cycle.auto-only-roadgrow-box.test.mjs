import { AUTO_ONLY_EARLY_ROUTE_GATES } from "./auto-only-route-dispatch-line.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { AUTOMATION_GAME_CONTRACT } from "./automation-game-contract.mjs";
import { classifyExperienceInterface } from "./experience-settlement.mjs";
import {
  ROADGROW_BOX_IFACE,
  ROADGROW_BOX_TARGET_INDEX,
  planRoadGrowBoxClaim,
  resolveRoadGrowBoxStatePath,
  runRoadGrowBoxOnlyClaim,
} from "./roadgrow-box-gate.mjs";
import {
  VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
  assignCycleEnv,
  cycleTestSettingsPath,
  makeSync,
  raw,
} from "./fixtures/cycle-test-helpers.mjs";

// 安全窗口内：2026-12-25 20:30 Asia/Shanghai（endTime=2026-12-26 00:00，窗口 20:00~23:30）。
const FIXED_NOW_MS = Date.parse("2026-12-25T12:30:00.000Z");
const MONTH_FLOWER_ID = 21700;
const MONTH_FLOWER_START_SEC = Math.floor(Date.parse("2026-11-26T00:00:00.000+08:00") / 1000);
const MONTH_FLOWER_END_SEC = Math.floor(Date.parse("2026-12-26T00:00:00.000+08:00") / 1000);
const TEST_PROFILE_ID = "cycle-test-account";
const BOX_CONFIG = {
  available: true,
  gradeThresholds: [10, 25, 60, 100],
  gradeRewards: [[11, 10000], [1008, 1], [1008, 1], [21282, 1]],
};
let importSeq = 0;

function roadGrowSync(roadGrow = undefined) {
  const sync = makeSync({}, 0);
  sync.monthFlower = { flowerId: MONTH_FLOWER_ID, buyCount: 0 };
  sync.$usrTot.openMap = {
    shop_item_5: {
      ext: {
        [String(MONTH_FLOWER_ID)]: ["1,168", MONTH_FLOWER_START_SEC, MONTH_FLOWER_END_SEC],
      },
    },
  };
  if (roadGrow !== undefined) sync.roadGrow = roadGrow;
  return sync;
}

function readySync() {
  return roadGrowSync({ score: 34, gradeRecord: [0] });
}

function configureRoadGrowBoxEnv(outDir, { env = {} } = {}) {
  const settingsPath = cycleTestSettingsPath(outDir);
  fs.writeFileSync(settingsPath, JSON.stringify({
    ...VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
    experienceGuardThresholdPercent: 0,
  }), "utf8");
  delete process.env.TEAM_ORDER_STOP_PATH;
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_ONLY: "roadgrow-box",
    ACTION: "auto-loop",
    MAX_CYCLES: "1",
    ...env,
  });
  return settingsPath;
}

async function withIsolatedRoadGrowBoxTest(fn) {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "auto-only-roadgrow-box-"));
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
  return import(
    `./inspect-garden-dryrun.mjs?auto-only-roadgrow-box-${tag}=${importSeq}`
  );
}

function readState(statePath) {
  return JSON.parse(fs.readFileSync(statePath, "utf8"));
}

test("roadgrow-box resolver enables only the exact once tuple; unset keeps old gates off; whitelist adds box", async () => {
  const {
    assertAutoOnlyValueKnown,
    assertRegularGardenCycleAllowed,
    resolveFlowerRackOnlyAutoLoop,
    resolvePearlOnlyAutoLoop,
    resolveRoadGrowBoxAutoLoop,
    resolveRoadGrowOnlyAutoLoop,
    resolveRoadGrowScanAutoLoop,
  } = await import("./automation-settings-readers.mjs");

  const disabled = { requested: false, enabled: false, reason: null };
  assert.deepEqual(resolveRoadGrowBoxAutoLoop({}), disabled);
  assert.deepEqual(resolveRoadGrowBoxAutoLoop({
    AUTO_ONLY: "roadgrow", ACTION: "auto-loop", MAX_CYCLES: "1",
  }), disabled);
  assert.deepEqual(resolveRoadGrowOnlyAutoLoop({
    AUTO_ONLY: "roadgrow-box", ACTION: "auto-loop", MAX_CYCLES: "1",
  }), disabled);
  assert.deepEqual(resolveRoadGrowScanAutoLoop({
    AUTO_ONLY: "roadgrow-box", ACTION: "auto-loop", MAX_CYCLES: "1",
  }), disabled);
  assert.equal(resolvePearlOnlyAutoLoop({
    AUTO_ONLY: "roadgrow-box", ACTION: "auto-loop", MAX_CYCLES: "1",
  }).enabled, false);
  assert.equal(resolveFlowerRackOnlyAutoLoop({
    AUTO_ONLY: "roadgrow-box", ACTION: "auto-loop", MAX_CYCLES: "1",
  }).enabled, false);
  assert.deepEqual(resolveRoadGrowBoxAutoLoop({
    AUTO_ONLY: "roadgrow-box", ACTION: "auto-loop", MAX_CYCLES: "1",
  }), {
    requested: true,
    enabled: true,
    reason: "roadgrow-box-single-cycle",
  });
  for (const unsafeEnv of [
    { AUTO_ONLY: "roadgrow-box", MAX_CYCLES: "1" },
    { AUTO_ONLY: "roadgrow-box", ACTION: "auto-loop" },
    { AUTO_ONLY: "roadgrow-box", ACTION: "auto-loop", MAX_CYCLES: "0" },
    { AUTO_ONLY: "roadgrow-box", ACTION: "auto-loop", MAX_CYCLES: "2" },
    { AUTO_ONLY: "roadgrow-box", ACTION: "loop", MAX_CYCLES: "1" },
    { AUTO_ONLY: "roadgrow-box", ACTION: "watch", MAX_CYCLES: "1" },
    { AUTO_ONLY: "roadgrow-box", ACTION: "orders-status", MAX_CYCLES: "1" },
  ]) {
    assert.throws(
      () => resolveRoadGrowBoxAutoLoop(unsafeEnv),
      (error) => error.code === "AUTO_ONLY_ROADGROW_BOX_UNSAFE" && error.reasons.length > 0,
      JSON.stringify(unsafeEnv),
    );
  }

  for (const resolver of [
    resolveRoadGrowBoxAutoLoop,
    resolveRoadGrowOnlyAutoLoop,
    resolveRoadGrowScanAutoLoop,
    resolvePearlOnlyAutoLoop,
    resolveFlowerRackOnlyAutoLoop,
  ]) {
    assert.equal(resolver({}).enabled, false);
    assert.equal(resolver({ ACTION: "auto-loop", MAX_CYCLES: "1" }).enabled, false);
  }
  assert.doesNotThrow(() => assertRegularGardenCycleAllowed({}));
  assert.throws(
    () => assertRegularGardenCycleAllowed({ AUTO_ONLY: "roadgrow-box" }),
    (error) => error.code === "AUTO_ONLY_ROADGROW_BOX_REGULAR_CYCLE_FORBIDDEN",
  );
  assert.throws(
    () => assertRegularGardenCycleAllowed({ AUTO_ONLY: "roadgrow-scan" }),
    (error) => error.code === "AUTO_ONLY_ROADGROW_SCAN_REGULAR_CYCLE_FORBIDDEN",
  );

  const assertKnown = (env) => assert.doesNotThrow(() => assertAutoOnlyValueKnown(env));
  assertKnown({});
  assertKnown({ AUTO_ONLY: "" });
  assertKnown({ AUTO_ONLY: "pearl" });
  assertKnown({ AUTO_ONLY: "flower-rack" });
  assertKnown({ AUTO_ONLY: "roadgrow" });
  assertKnown({ AUTO_ONLY: "roadgrow-scan" });
  assertKnown({ AUTO_ONLY: "roadgrow-box" });
  for (const value of ["roadgrow_box", "roadgrow-box ", "roadgrow-boxes", "RoadGrow-Box"]) {
    assert.throws(
      () => assertAutoOnlyValueKnown({ AUTO_ONLY: value }),
      (error) => error.code === "AUTO_ONLY_UNKNOWN",
      value,
    );
  }
});

test("AUTO_ONLY=roadgrow-box non-once fails before login and the regular cycle is forbidden", async () => {
  await withIsolatedRoadGrowBoxTest(async (outDir) => {
    configureRoadGrowBoxEnv(outDir);
    const mod = await loadMainModule("guard");
    for (const patch of [
      { ACTION: "auto-loop", MAX_CYCLES: "2" },
      { ACTION: "auto-loop", MAX_CYCLES: "0" },
      { ACTION: "loop", MAX_CYCLES: "1" },
      { ACTION: "watch", MAX_CYCLES: "1" },
      { ACTION: "orders-status", MAX_CYCLES: "1" },
    ]) {
      Object.assign(process.env, patch);
      await assert.rejects(
        () => mod.runAutomationSession({}),
        (error) => error.code === "AUTO_ONLY_ROADGROW_BOX_UNSAFE" && error.reasons.length > 0,
        JSON.stringify(patch),
      );
    }

    Object.assign(process.env, { ACTION: "auto-loop", MAX_CYCLES: "1" });
    process.env.AUTO_ONLY = "roadgrow";
    const requestLog = [];
    const ws = {
      async request(iface) {
        requestLog.push(iface);
        throw new Error("unexpected request");
      },
    };
    await assert.rejects(
      () => mod.runRoadGrowBoxAutoLoop(ws, "test-token", readySync(), {}),
      (error) => error.code === "AUTO_ONLY_ROADGROW_BOX_GATE_REQUIRED",
    );
    assert.deepEqual(requestLog, []);

    process.env.AUTO_ONLY = "roadgrow-box";
    await assert.rejects(
      () => mod.runGardenCycle(ws, "test-token", readySync(), 1),
      (error) => error.code === "AUTO_ONLY_ROADGROW_BOX_REGULAR_CYCLE_FORBIDDEN",
    );
    assert.deepEqual(requestLog, []);
  });
});

test("box planner strictly requires numeric score, explicit numeric gradeRecord without 1, and 25 to 1008x1 config", () => {
  const eligible = planRoadGrowBoxClaim(readySync(), BOX_CONFIG, FIXED_NOW_MS);
  assert.equal(eligible.action, "recvBox");
  assert.equal(eligible.phase, "eligible");
  assert.equal(eligible.score, 34);
  assert.equal(eligible.scoreKnown, true);
  assert.equal(eligible.gradeRecordKnown, true);
  assert.equal(eligible.targetClaimed, false);
  assert.equal(eligible.threshold, 25);
  assert.equal(eligible.rewardItemId, 1008);
  assert.equal(eligible.rewardCount, 1);

  const blockedCases = [
    ["sync null", null, "sync-not-object"],
    ["roadgrow missing", makeSync({}, 0), "roadgrow-missing"],
    ["conflict", { ...makeSync({}, 0), roadGrow: { score: 34, gradeRecord: [0] }, $roadGrow: { score: 34, gradeRecord: [1] } }, "roadgrow-conflict"],
    ["score missing", roadGrowSync({ gradeRecord: [0] }), "score-unknown"],
    ["score string", roadGrowSync({ score: "34", gradeRecord: [0] }), "score-unknown"],
    ["score null", roadGrowSync({ score: null, gradeRecord: [0] }), "score-unknown"],
    ["below threshold", roadGrowSync({ score: 24, gradeRecord: [0] }), "score-below-threshold"],
    ["gradeRecord missing", roadGrowSync({ score: 34 }), "grade-record-unknown"],
    ["gradeRecord not array", roadGrowSync({ score: 34, gradeRecord: 1 }), "grade-record-unknown"],
    ["gradeRecord bad member", roadGrowSync({ score: 34, gradeRecord: [0, "1"] }), "grade-record-unknown"],
  ];
  for (const [label, sync, reason] of blockedCases) {
    const decision = planRoadGrowBoxClaim(sync, BOX_CONFIG, FIXED_NOW_MS);
    assert.equal(decision.action, "none", label);
    assert.equal(decision.phase, "preflight-blocked", label);
    assert.equal(decision.reasons.includes(reason), true, `${label}: ${decision.reasons.join(",")}`);
  }

  for (const score of [34, 24, 0]) {
    const decision = planRoadGrowBoxClaim(roadGrowSync({ score, gradeRecord: [0, 1] }), BOX_CONFIG, FIXED_NOW_MS);
    assert.equal(decision.action, "none");
    assert.equal(decision.phase, "already-claimed");
    assert.equal(decision.targetClaimed, true);
    assert.equal(decision.reasons.includes("box-already-claimed"), true);
  }

  const configCases = [
    ["config unavailable", null, "box-config-unavailable"],
    ["threshold mismatch", { ...BOX_CONFIG, gradeThresholds: [10, 30, 60, 100] }, "box-threshold-mismatch"],
    ["reward count mismatch", { ...BOX_CONFIG, gradeRewards: [[11, 10000], [1008, 2], [1008, 1], [21282, 1]] }, "box-reward-mismatch"],
    ["reward item mismatch", { ...BOX_CONFIG, gradeRewards: [[11, 10000], [11, 10000], [1008, 1], [21282, 1]] }, "box-reward-mismatch"],
  ];
  for (const [label, config, reason] of configCases) {
    const decision = planRoadGrowBoxClaim(readySync(), config, FIXED_NOW_MS);
    assert.equal(decision.action, "none", label);
    assert.equal(decision.reasons.includes(reason), true, `${label}: ${decision.reasons.join(",")}`);
  }

  const syncThresholdMismatch = planRoadGrowBoxClaim(
    roadGrowSync({ score: 34, gradeRecord: [0], gradeThresholds: [10, 30, 60, 100] }),
    BOX_CONFIG,
    FIXED_NOW_MS,
  );
  assert.equal(syncThresholdMismatch.action, "none");
  assert.equal(syncThresholdMismatch.reasons.includes("sync-grade-threshold-mismatch"), true);
  const syncRewardMismatch = planRoadGrowBoxClaim(
    roadGrowSync({ score: 34, gradeRecord: [0], gradeReward: [[11, 10000], [1008, 2]] }),
    BOX_CONFIG,
    FIXED_NOW_MS,
  );
  assert.equal(syncRewardMismatch.action, "none");
  assert.equal(syncRewardMismatch.reasons.includes("sync-grade-reward-mismatch"), true);
  const matchingSyncFields = planRoadGrowBoxClaim(
    roadGrowSync({
      score: 34,
      gradeRecord: [0],
      gradeThresholds: [10, 25, 60, 100],
      gradeReward: [[11, 10000], [1008, 1], [1008, 1], [21282, 1]],
    }),
    BOX_CONFIG,
    FIXED_NOW_MS,
  );
  assert.equal(matchingSyncFields.action, "recvBox");
});

test("box timing hard gate waits inside safe window boundaries and refuses early/active/unknown with zero requests", async () => {
  const CONFIG = BOX_CONFIG;
  const early = planRoadGrowBoxClaim(readySync(), CONFIG, Date.parse("2026-12-24T12:00:00.000Z"));
  assert.equal(early.action, "none");
  assert.equal(early.phase, "preflight-blocked");
  assert.equal(early.reasons.includes("waiting-safe-window"), true);
  assert.equal(early.vipTiming.reason, "before-safe-window");

  const windowStart = planRoadGrowBoxClaim(readySync(), CONFIG, Date.parse("2026-12-25T12:00:00.000Z"));
  assert.equal(windowStart.action, "recvBox");
  const windowEnd = planRoadGrowBoxClaim(readySync(), CONFIG, Date.parse("2026-12-25T15:30:00.000Z"));
  assert.equal(windowEnd.action, "recvBox");
  const afterEnd = planRoadGrowBoxClaim(readySync(), CONFIG, Date.parse("2026-12-25T15:30:00.001Z"));
  assert.equal(afterEnd.action, "none");
  assert.equal(afterEnd.reasons.includes("waiting-safe-window"), true);

  const activeSync = readySync();
  activeSync.rchgTot.cardMap = {
    1: { type: 1, isMain: false, invalidTime: new Date(FIXED_NOW_MS + 60 * 60 * 1000).toISOString() },
  };
  const active = planRoadGrowBoxClaim(activeSync, CONFIG, FIXED_NOW_MS);
  assert.equal(active.action, "none");
  assert.equal(active.reasons.includes("waiting-safe-window"), true);
  assert.equal(active.vipTiming.reason, "vip-already-active");

  const unknownVip = readySync();
  delete unknownVip.rchgTot.cardMap;
  const vipUnknown = planRoadGrowBoxClaim(unknownVip, CONFIG, FIXED_NOW_MS);
  assert.equal(vipUnknown.action, "none");
  assert.equal(vipUnknown.reasons.includes("waiting-safe-window"), true);
  assert.equal(vipUnknown.vipTiming.reason, "vip-unknown");

  const missingEnd = readySync();
  delete missingEnd.monthFlower;
  const noEnd = planRoadGrowBoxClaim(missingEnd, CONFIG, FIXED_NOW_MS);
  assert.equal(noEnd.action, "none");
  assert.equal(noEnd.reasons.includes("waiting-safe-window"), true);

  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "auto-only-roadgrow-box-timing-"));
  try {
    const statePath = path.join(outDir, "box.json");
    const requestLog = [];
    const result = await runRoadGrowBoxOnlyClaim({
      syncValue: readySync(),
      statePath,
      profileId: TEST_PROFILE_ID,
      nowMs: Date.parse("2026-12-24T12:00:00.000Z"),
      config: CONFIG,
      request: async (iface, args) => {
        requestLog.push({ iface, args });
        return raw({});
      },
      log: () => {},
    });
    assert.equal(result.phase, "preflight-blocked");
    assert.equal(result.reasons.includes("waiting-safe-window"), true);
    assert.equal(requestLog.length, 0);
    const saved = readState(statePath);
    assert.equal(saved.probe ?? null, null);
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("eligible box sends exactly one recvBox {idx:1} after pending, confirms, and never repeats; old roadgrow confirmed is independent", async () => {
  await withIsolatedRoadGrowBoxTest(async (outDir) => {
    const settingsPath = configureRoadGrowBoxEnv(outDir);
    const statePath = resolveRoadGrowBoxStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    assert.equal(
      statePath,
      path.join(outDir, "runtime", "system", "roadgrow-gate", `${TEST_PROFILE_ID}.box.json`),
    );
    const oldGateStatePath = path.join(path.dirname(statePath), `${TEST_PROFILE_ID}.json`);
    const oldGateState = {
      version: 1,
      profileId: TEST_PROFILE_ID,
      probe: {
        probeId: "old-confirmed-probe",
        phase: "confirmed",
        iface: "gs.roadGrow.recv",
        args: { id: 10000001 },
        budget: 1,
      },
      lastObservation: null,
      updatedAt: null,
    };
    fs.mkdirSync(path.dirname(oldGateStatePath), { recursive: true });
    fs.writeFileSync(oldGateStatePath, JSON.stringify(oldGateState), "utf8");
    assert.equal(fs.existsSync(statePath), false);

    const mod = await loadMainModule("success");
    const requestLog = [];
    let stateAtRequest = null;
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        stateAtRequest = readState(statePath);
        return raw({ roadGrow: { score: 34, gradeRecord: [0, 1] } });
      },
    };
    const result = await mod.runRoadGrowBoxAutoLoop(ws, "test-token", readySync(), {});
    assert.deepEqual(requestLog, [{ iface: ROADGROW_BOX_IFACE, args: { idx: ROADGROW_BOX_TARGET_INDEX } }]);
    assert.equal(requestLog.some((entry) => entry.iface === "gs.roadGrow.recv"), false);
    assert.equal(stateAtRequest.probe.phase, "in-flight");
    assert.equal(stateAtRequest.probe.iface, ROADGROW_BOX_IFACE);
    assert.deepEqual(stateAtRequest.probe.args, { idx: ROADGROW_BOX_TARGET_INDEX });
    assert.equal(stateAtRequest.probe.budget, 1);
    assert.equal(result.phase, "confirmed");
    assert.equal(result.requestAttempted, true);
    const saved = readState(statePath);
    assert.equal(saved.probe.phase, "confirmed");
    assert.equal(saved.probe.targetClaimed, true);
    assert.equal(saved.probe.responseTargetClaimed, true);
    assert.equal(saved.probe.probeId, stateAtRequest.probe.probeId);
    assert.deepEqual(readState(oldGateStatePath), oldGateState);

    let secondCalls = 0;
    const second = await mod.runRoadGrowBoxAutoLoop({
      async request() {
        secondCalls += 1;
        return raw({ roadGrow: { score: 34, gradeRecord: [0, 1] } });
      },
    }, "test-token", readySync(), {});
    assert.equal(secondCalls, 0);
    assert.equal(second.phase, "state-blocked");
    assert.equal(second.attemptPhase, "confirmed");
    assert.equal(second.requestAttempted, false);
  });
});

test("blocked planner cases send zero requests through the runner and write only an observation", async () => {
  await withIsolatedRoadGrowBoxTest(async (outDir) => {
    const settingsPath = configureRoadGrowBoxEnv(outDir);
    const statePath = resolveRoadGrowBoxStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    const mod = await loadMainModule("zero-request");
    const cases = [
      ["no score", roadGrowSync({ gradeRecord: [0] }), "preflight-blocked"],
      ["unknown ledger", roadGrowSync({ score: 34 }), "preflight-blocked"],
      ["below threshold", roadGrowSync({ score: 24, gradeRecord: [0] }), "preflight-blocked"],
      ["already claimed", roadGrowSync({ score: 34, gradeRecord: [0, 1] }), "already-claimed"],
      ["roadgrow missing", makeSync({}, 0), "preflight-blocked"],
    ];
    for (const [label, sync, expectedPhase] of cases) {
      const requestLog = [];
      const ws = {
        async request(iface, args) {
          requestLog.push({ iface, args });
          throw new Error("must not send");
        },
      };
      const result = await mod.runRoadGrowBoxAutoLoop(ws, "test-token", sync, {});
      assert.deepEqual(requestLog, [], label);
      assert.equal(result.phase, expectedPhase, label);
      assert.equal(result.requestAttempted, false, label);
      assert.equal(result.attemptPhase, null, label);
      assert.equal(readState(statePath).probe, null, label);
    }
  });
});

test("business rejection marks rejected and never retries", async () => {
  await withIsolatedRoadGrowBoxTest(async (outDir) => {
    const settingsPath = configureRoadGrowBoxEnv(outDir);
    const statePath = resolveRoadGrowBoxStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    const mod = await loadMainModule("rejected");
    let calls = 0;
    const ws = {
      async request(iface, args) {
        calls += 1;
        assert.equal(iface, ROADGROW_BOX_IFACE);
        assert.deepEqual(args, { idx: 1 });
        const error = new Error("simulated box rejection");
        error.errMsg = { code: 4321, msg: "redacted-in-test" };
        error.automationClassification = { category: "business-rejected" };
        throw error;
      },
    };
    const first = await mod.runRoadGrowBoxAutoLoop(ws, "test-token", readySync(), {});
    assert.equal(calls, 1);
    assert.equal(first.phase, "rejected");
    assert.equal(first.requestAttempted, true);
    assert.equal(readState(statePath).probe.phase, "rejected");
    let secondCalls = 0;
    const second = await mod.runRoadGrowBoxAutoLoop({
      async request() {
        secondCalls += 1;
        return raw({ roadGrow: { score: 34, gradeRecord: [0, 1] } });
      },
    }, "test-token", readySync(), {});
    assert.equal(secondCalls, 0);
    assert.equal(second.phase, "state-blocked");
    assert.equal(second.attemptPhase, "rejected");
  });
});

test("transport/unknown outcome and unconfirmed success mark delivery-unknown and never retry", async () => {
  await withIsolatedRoadGrowBoxTest(async (outDir) => {
    const settingsPath = configureRoadGrowBoxEnv(outDir);
    const statePath = resolveRoadGrowBoxStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    const mod = await loadMainModule("unknown");
    let calls = 0;
    const first = await mod.runRoadGrowBoxAutoLoop({
      async request() {
        calls += 1;
        throw new Error("simulated timeout after dispatch");
      },
    }, "test-token", readySync(), {});
    assert.equal(calls, 1);
    assert.equal(first.phase, "delivery-unknown");
    assert.equal(readState(statePath).probe.phase, "delivery-unknown");
    let secondCalls = 0;
    const second = await mod.runRoadGrowBoxAutoLoop({
      async request() { secondCalls += 1; return raw({}); },
    }, "test-token", readySync(), {});
    assert.equal(secondCalls, 0);
    assert.equal(second.phase, "state-blocked");
    assert.equal(second.attemptPhase, "delivery-unknown");
  });

  await withIsolatedRoadGrowBoxTest(async (outDir) => {
    const settingsPath = configureRoadGrowBoxEnv(outDir);
    const statePath = resolveRoadGrowBoxStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    const mod = await loadMainModule("unconfirmed");
    let calls = 0;
    const first = await mod.runRoadGrowBoxAutoLoop({
      async request() { calls += 1; return raw({ roadGrow: { score: 34, gradeRecord: [0] } }); },
    }, "test-token", readySync(), {});
    assert.equal(calls, 1);
    assert.equal(first.phase, "delivery-unknown");
    assert.equal(first.responseUnconfirmed, true);
    assert.equal(readState(statePath).probe.phase, "delivery-unknown");
    let secondCalls = 0;
    const second = await mod.runRoadGrowBoxAutoLoop({
      async request() { secondCalls += 1; return raw({}); },
    }, "test-token", readySync(), {});
    assert.equal(secondCalls, 0);
    assert.equal(second.phase, "state-blocked");
  });
});

test("pending crash residue, corrupt box state and missing state path all block without request", async () => {
  await withIsolatedRoadGrowBoxTest(async (outDir) => {
    const settingsPath = configureRoadGrowBoxEnv(outDir);
    const statePath = resolveRoadGrowBoxStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(statePath, JSON.stringify({
      version: 1,
      profileId: TEST_PROFILE_ID,
      probe: {
        probeId: "old-box-probe",
        phase: "prepared",
        iface: ROADGROW_BOX_IFACE,
        args: { idx: 1 },
        budget: 1,
      },
      lastObservation: null,
      updatedAt: null,
    }), "utf8");
    const mod = await loadMainModule("residue");
    let calls = 0;
    const ws = {
      async request() { calls += 1; return raw({ roadGrow: { score: 34, gradeRecord: [0, 1] } }); },
    };
    const first = await mod.runRoadGrowBoxAutoLoop(ws, "test-token", readySync(), {});
    assert.equal(calls, 0);
    assert.equal(first.phase, "state-blocked");
    assert.equal(first.attemptPhase, "prepared");

    fs.writeFileSync(statePath, "{not-json", "utf8");
    const second = await mod.runRoadGrowBoxAutoLoop(ws, "test-token", readySync(), {});
    assert.equal(calls, 0);
    assert.equal(second.phase, "state-blocked");
    assert.equal(second.requestAttempted, false);

    let directCalls = 0;
    const direct = await runRoadGrowBoxOnlyClaim({
      syncValue: readySync(),
      statePath: null,
      config: BOX_CONFIG,
      request: async () => { directCalls += 1; return { value: {} }; },
      log: () => {},
    });
    assert.equal(directCalls, 0);
    assert.equal(direct.phase, "preflight-blocked");
    assert.equal(direct.reasons.includes("state-path-unavailable"), true);
  });
});

test("recvBox is already in the frozen contract and no-experience classification; box module only targets recvBox idx 1", () => {
  const entry = AUTOMATION_GAME_CONTRACT.interfaces.find(
    (candidate) => candidate.iface === ROADGROW_BOX_IFACE,
  );
  assert.ok(entry);
  assert.equal(entry.domain, "level-reward");
  assert.deepEqual(entry.argKeys, ["idx"]);
  assert.equal(classifyExperienceInterface(ROADGROW_BOX_IFACE).kind, "none");
  const source = fs.readFileSync(new URL("./roadgrow-box-gate.mjs", import.meta.url), "utf8");
  const code = source.split("\n").filter((line) => !line.trim().startsWith("//")).join("\n");
  assert.equal(/\brequestSync\s*\(/.test(code), false);
  assert.equal(code.includes("10000001"), false);
  const ifaces = code.match(/gs\.roadGrow\.[A-Za-z]+/g) || [];
  assert.deepEqual([...new Set(ifaces)], ["gs.roadGrow.recvBox"]);
  assert.equal(ROADGROW_BOX_TARGET_INDEX, 1);
});

test("dryrun roadgrow-box route sits after gs.index.login and before first lazySync", () => {
  const mainSource = fs.readFileSync(new URL("./inspect-garden-dryrun.mjs", import.meta.url), "utf8");
  const loginIndex = mainSource.indexOf("await openGameWsSession(");
  const routeIndex = mainSource.indexOf("dispatchAutoOnlyGates(AUTO_ONLY_EARLY_ROUTE_GATES");
  const lazyIndex = mainSource.indexOf('const lazyRaw = await rawRequest(ws, gsToken, "gs.usr.lazySync");');
  assert.ok(loginIndex > 0);
  assert.ok(routeIndex > loginIndex);
  assert.ok(lazyIndex > routeIndex);
  const gate = AUTO_ONLY_EARLY_ROUTE_GATES.find((entry) => entry.route === "roadGrowBoxRoute");
  assert.equal(gate?.runner, "runRoadGrowBoxAutoLoop");
});
