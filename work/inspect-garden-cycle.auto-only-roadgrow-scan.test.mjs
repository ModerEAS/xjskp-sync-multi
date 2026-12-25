import { AUTO_ONLY_EARLY_ROUTE_GATES } from "./auto-only-route-dispatch-line.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  ROADGROW_ONLY_IFACE,
  ROADGROW_ONLY_TARGET_ID,
  planRoadGrowOnlyProbe,
  resolveRoadGrowOnlyStatePath,
} from "./roadgrow-only-gate.mjs";
import {
  buildRoadGrowScanReport,
  createRoadGrowScanConfig,
  loadRoadGrowScanConfig,
  runRoadGrowOnlyScan,
} from "./roadgrow-scan.mjs";
import {
  VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
  assignCycleEnv,
  cycleTestSettingsPath,
  makeSync,
} from "./fixtures/cycle-test-helpers.mjs";

const FIXED_NOW_MS = Date.parse("2026-12-24T11:00:00.000Z");
const TEST_PROFILE_ID = "cycle-test-account";
let importSeq = 0;

function roadGrowSync(roadGrow = undefined) {
  const sync = makeSync({}, 0);
  if (roadGrow !== undefined) sync.roadGrow = roadGrow;
  return sync;
}

function configureRoadGrowScanEnv(outDir, { env = {} } = {}) {
  const settingsPath = cycleTestSettingsPath(outDir);
  fs.writeFileSync(settingsPath, JSON.stringify({
    ...VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
    experienceGuardThresholdPercent: 0,
  }), "utf8");
  delete process.env.TEAM_ORDER_STOP_PATH;
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_ONLY: "roadgrow-scan",
    ACTION: "auto-loop",
    MAX_CYCLES: "1",
    ...env,
  });
  return settingsPath;
}

async function withIsolatedRoadGrowScanTest(fn) {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "auto-only-roadgrow-scan-"));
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
    `./inspect-garden-dryrun.mjs?auto-only-roadgrow-scan-${tag}=${importSeq}`
  );
}

function readState(statePath) {
  return JSON.parse(fs.readFileSync(statePath, "utf8"));
}

function scanConfigRows() {
  return [
    {
      $grade: [10, 25, 60, 100],
      $gradeReward: [[11, 10000], [1008, 1], [1008, 1], [21282, 1]],
      $classifications: [2, 4, 1000, 3050, 3051, 3524],
      $refreshTime: [0],
    },
    { id: 20001, type: 2, value: 6, score: 2 },
    { id: 20002, type: 2, value: 9, score: 2 },
    { id: 20003, type: 2, value: 20, score: 2 },
    { id: 10000001, type: 1000, value: 1, score: 3 },
    { id: 10000002, type: 1000, value: 2, score: 3 },
    { id: 40001, type: 4, value: 100, score: 2 },
    { id: 30500001, type: 4, value: 100, score: 2 },
    { id: 30510001, type: 3051, value: 1, score: 2 },
    { id: 35240001, type: 3024, value: 20, score: 2 },
    { id: 30520001, type: 3052, value: 1, score: 2 },
    { id: 12340001, value: 1, score: 2 },
  ];
}

function syntheticScanSync() {
  const base = makeSync({}, 0);
  return {
    ...base,
    $usrTot: {
      ...base.$usrTot,
      data: {
        ...base.$usrTot.data,
        id: "UID_MARKER_SHOULD_NOT_LEAK",
        nickname: "NICK_MARKER_SHOULD_NOT_LEAK",
      },
    },
    roadGrow: {
      progress: { 2: 10, 1000: 24, 4: 999, 3050: 100, 3051: 1, 3524: 20, 7777: 8 },
      recvMap: { 20002: 1, 10000001: 1, 20001: 0, SENSITIVE_RECV_KEY: 1 },
      score: 22,
      gradeRecord: [0],
    },
  };
}

test("roadgrow-scan resolver only enables exact once tuple and old gates stay unchanged when unset", async () => {
  const {
    assertAutoOnlyValueKnown,
    assertRegularGardenCycleAllowed,
    resolveFlowerRackOnlyAutoLoop,
    resolvePearlOnlyAutoLoop,
    resolveRoadGrowOnlyAutoLoop,
    resolveRoadGrowScanAutoLoop,
  } = await import("./automation-settings-readers.mjs");

  const disabled = { requested: false, enabled: false, reason: null };
  assert.deepEqual(resolveRoadGrowScanAutoLoop({}), disabled);
  assert.deepEqual(resolveRoadGrowScanAutoLoop({
    AUTO_ONLY: "roadgrow", ACTION: "auto-loop", MAX_CYCLES: "1",
  }), disabled);
  assert.deepEqual(resolveRoadGrowOnlyAutoLoop({
    AUTO_ONLY: "roadgrow-scan", ACTION: "auto-loop", MAX_CYCLES: "1",
  }), disabled);
  assert.equal(resolvePearlOnlyAutoLoop({
    AUTO_ONLY: "roadgrow-scan", ACTION: "auto-loop", MAX_CYCLES: "1",
  }).enabled, false);
  assert.equal(resolveFlowerRackOnlyAutoLoop({
    AUTO_ONLY: "roadgrow-scan", ACTION: "auto-loop", MAX_CYCLES: "1",
  }).enabled, false);
  assert.deepEqual(resolveRoadGrowScanAutoLoop({
    AUTO_ONLY: "roadgrow-scan", ACTION: "auto-loop", MAX_CYCLES: "1",
  }), {
    requested: true,
    enabled: true,
    reason: "roadgrow-scan-single-cycle",
  });
  for (const unsafeEnv of [
    { AUTO_ONLY: "roadgrow-scan", MAX_CYCLES: "1" },
    { AUTO_ONLY: "roadgrow-scan", ACTION: "auto-loop" },
    { AUTO_ONLY: "roadgrow-scan", ACTION: "auto-loop", MAX_CYCLES: "0" },
    { AUTO_ONLY: "roadgrow-scan", ACTION: "auto-loop", MAX_CYCLES: "2" },
    { AUTO_ONLY: "roadgrow-scan", ACTION: "loop", MAX_CYCLES: "1" },
    { AUTO_ONLY: "roadgrow-scan", ACTION: "watch", MAX_CYCLES: "1" },
  ]) {
    assert.throws(
      () => resolveRoadGrowScanAutoLoop(unsafeEnv),
      (error) => error.code === "AUTO_ONLY_ROADGROW_SCAN_UNSAFE" && error.reasons.length > 0,
      JSON.stringify(unsafeEnv),
    );
  }

  // 未设置 AUTO_ONLY：全部隔离门都未启用，常规整轮不被任何门反向拒绝。
  assert.doesNotThrow(() => assertRegularGardenCycleAllowed({}));
  for (const resolver of [
    resolveRoadGrowOnlyAutoLoop,
    resolveRoadGrowScanAutoLoop,
    resolvePearlOnlyAutoLoop,
    resolveFlowerRackOnlyAutoLoop,
  ]) {
    assert.equal(resolver({}).enabled, false);
  }

  const assertKnown = (env) => assert.doesNotThrow(() => assertAutoOnlyValueKnown(env));
  assertKnown({});
  assertKnown({ AUTO_ONLY: "" });
  assertKnown({ AUTO_ONLY: "pearl" });
  assertKnown({ AUTO_ONLY: "flower-rack" });
  assertKnown({ AUTO_ONLY: "roadgrow" });
  assertKnown({ AUTO_ONLY: "roadgrow-scan" });
  for (const value of ["roadgrow_scan", "roadgrow-scan ", "roadgrow-scanx", "roadgrowscan"]) {
    assert.throws(
      () => assertAutoOnlyValueKnown({ AUTO_ONLY: value }),
      (error) => error.code === "AUTO_ONLY_UNKNOWN",
      value,
    );
  }
  assert.throws(
    () => assertRegularGardenCycleAllowed({ AUTO_ONLY: "roadgrow-scan" }),
    (error) => error.code === "AUTO_ONLY_ROADGROW_SCAN_REGULAR_CYCLE_FORBIDDEN",
  );
  assert.throws(
    () => assertRegularGardenCycleAllowed({ AUTO_ONLY: "roadgrow" }),
    (error) => error.code === "AUTO_ONLY_ROADGROW_REGULAR_CYCLE_FORBIDDEN",
  );
});

test("AUTO_ONLY=roadgrow-scan non-once fails before login and the regular cycle is forbidden", async () => {
  await withIsolatedRoadGrowScanTest(async (outDir) => {
    configureRoadGrowScanEnv(outDir);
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
        (error) => error.code === "AUTO_ONLY_ROADGROW_SCAN_UNSAFE" && error.reasons.length > 0,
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
      () => mod.runRoadGrowScanAutoLoop(
        ws, "test-token", roadGrowSync({ progress: { 1000: 24 }, recvMap: {} }), {},
      ),
      (error) => error.code === "AUTO_ONLY_ROADGROW_SCAN_GATE_REQUIRED",
    );
    assert.deepEqual(requestLog, []);

    process.env.AUTO_ONLY = "roadgrow-scan";
    await assert.rejects(
      () => mod.runGardenCycle(
        ws,
        "test-token",
        roadGrowSync({ progress: { 1000: 24 }, recvMap: {} }),
        1,
      ),
      (error) => error.code === "AUTO_ONLY_ROADGROW_SCAN_REGULAR_CYCLE_FORBIDDEN",
    );
    assert.deepEqual(requestLog, []);
  });
});

test("AUTO_ONLY=roadgrow-scan sends zero business requests and writes safe lastObservation", async () => {
  await withIsolatedRoadGrowScanTest(async (outDir) => {
    const settingsPath = configureRoadGrowScanEnv(outDir);
    const statePath = resolveRoadGrowOnlyStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    assert.equal(
      statePath,
      path.join(outDir, "runtime", "system", "roadgrow-gate", `${TEST_PROFILE_ID}.json`),
    );
    const mod = await loadMainModule("readonly");
    const base = makeSync({}, 0);
    const sync = {
      ...base,
      $usrTot: {
        ...base.$usrTot,
        data: { ...base.$usrTot.data, id: "UID_MARKER_NOT_LEAK", nickname: "NICK_MARKER_NOT_LEAK" },
      },
      roadGrow: {
        progress: { 1000: 24 },
        recvMap: { 10000001: 1 },
        score: 20,
        gradeRecord: [],
      },
    };
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        throw new Error("scan must not request");
      },
    };
    const result = await mod.runRoadGrowScanAutoLoop(ws, "test-token", sync, {});
    assert.deepEqual(requestLog, []);
    assert.equal(result.step, "roadGrowOnlyScan");
    assert.equal(result.autoOnly, "roadgrow-scan");
    assert.equal(result.phase, "scan-observed");
    assert.equal(result.stateWritten, true);
    assert.equal(result.requestAttempted, false);
    assert.equal(result.configuredTaskCount, 64);
    assert.equal(result.configuredConsumptionTaskCount, 3);
    assert.deepEqual(result.gradeThresholds, [10, 25, 60, 100]);
    assert.equal(result.progressBuckets["1000"], 24);
    assert.equal(result.recvMapKeyCount, 1);
    assert.equal(result.claimedKeyCount, 1);
    assert.equal(result.unclaimedKeyCount, 0);
    assert.equal(result.candidateTaskIds.includes(10000001), false);
    assert.equal(result.candidateTaskIds.includes(10000002), true);
    assert.equal(result.candidateTaskIds.includes(40001), false);
    assert.equal(result.candidateTaskIds.includes(30500001), false);
    assert.equal(result.candidateCount, 6);
    assert.equal(result.candidateScoreSum, 18);
    assert.equal(result.vipCard.threshold, 25);
    assert.equal(result.vipCard.gradeIndex, 1);
    assert.equal(result.vipCard.alreadyClaimed, false);
    assert.equal(result.vipCard.reachableNow, false);
    assert.equal(result.vipCard.shortfallNow, 5);
    assert.equal(result.vipCard.reachableAfterCandidateClaims, true);

    const saved = readState(statePath);
    assert.equal(saved.probe, null);
    assert.equal(saved.lastObservation.phase, "scan-observed");
    assert.deepEqual(saved.lastObservation.candidateTaskIds, result.candidateTaskIds);
    assert.equal(saved.lastObservation.progressBuckets["1000"], 24);
    assert.equal(saved.lastObservation.vipCard.threshold, 25);
    const serialized = JSON.stringify({ result, saved });
    assert.equal(serialized.includes("UID_MARKER_NOT_LEAK"), false);
    assert.equal(serialized.includes("NICK_MARKER_NOT_LEAK"), false);
  });
});

test("confirmed probe stays confirmed after scan and can never be re-claimed", async () => {
  await withIsolatedRoadGrowScanTest(async (outDir) => {
    const settingsPath = configureRoadGrowScanEnv(outDir);
    const statePath = resolveRoadGrowOnlyStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    const seededProbe = {
      probeId: "probe-confirmed-1",
      phase: "confirmed",
      iface: ROADGROW_ONLY_IFACE,
      args: { id: ROADGROW_ONLY_TARGET_ID },
      budget: 1,
      createdAt: "2026-12-24T10:00:00.000Z",
      updatedAt: "2026-12-24T10:00:05.000Z",
      targetClaimed: true,
    };
    fs.writeFileSync(statePath, JSON.stringify({
      version: 1,
      profileId: TEST_PROFILE_ID,
      probe: seededProbe,
      lastObservation: null,
      updatedAt: seededProbe.updatedAt,
    }), "utf8");
    const scanSync = roadGrowSync({ progress: { 1000: 24 }, recvMap: {}, score: 20, gradeRecord: [] });
    assert.equal(planRoadGrowOnlyProbe(scanSync).action, "recv");
    const mod = await loadMainModule("confirmed");
    let scanRequestCalls = 0;
    const result = await mod.runRoadGrowScanAutoLoop({
      async request() {
        scanRequestCalls += 1;
        throw new Error("scan must not request");
      },
    }, "test-token", scanSync, {});
    assert.equal(scanRequestCalls, 0);
    assert.equal(result.phase, "scan-observed");
    assert.equal(result.candidateTaskIds.includes(10000001), true);
    const afterScan = readState(statePath);
    assert.deepEqual(afterScan.probe, seededProbe);
    assert.equal(afterScan.lastObservation.phase, "scan-observed");

    process.env.AUTO_ONLY = "roadgrow";
    const probeRequestLog = [];
    const blocked = await mod.runRoadGrowOnlyAutoLoop({
      async request(iface, args) {
        probeRequestLog.push({ iface, args });
        throw new Error("confirmed probe must not re-claim");
      },
    }, "test-token", scanSync, {});
    assert.deepEqual(probeRequestLog, []);
    assert.equal(blocked.phase, "state-blocked");
    assert.equal(blocked.attemptPhase, "confirmed");
    assert.equal(blocked.requestAttempted, false);
  });
});

test("scan report: reached unclaimed non-consumption candidates only; type=4 excluded; unknown skipped", () => {
  const config = createRoadGrowScanConfig(scanConfigRows());
  assert.equal(config.available, true);
  assert.equal(config.vipGradeIndex, 1);
  const report = buildRoadGrowScanReport(syntheticScanSync(), config);

  assert.equal(report.phase, "scan-observed");
  assert.equal(report.roadGrowStatus, "ok");
  assert.deepEqual(report.reasons, []);
  assert.deepEqual(report.progressBuckets, {
    2: 10, 4: 999, 1000: 24, 3050: 100, 3051: 1, 3524: 20,
  });
  assert.equal(report.progressBucketCount, 6);
  assert.equal(report.progressRawKeyCount, 7);
  assert.equal(report.unknownProgressBucketCount, 1);
  assert.equal(report.nonNumericProgressBucketCount, 0);
  assert.equal(report.recvMapKeyCount, 4);
  assert.equal(report.claimedKeyCount, 3);
  assert.equal(report.unclaimedKeyCount, 1);
  assert.equal(report.unknownRecvMapKeyCount, 1);
  assert.equal(report.configuredTaskCount, 11);
  assert.equal(report.configuredConsumptionTaskCount, 2);
  assert.equal(report.configuredClaimedTaskCount, 2);
  assert.equal(report.unclaimedConfiguredTaskCount, 9);
  assert.equal(report.reachedConfiguredTaskCount, 6);
  assert.equal(report.reachedClaimedTaskCount, 2);
  assert.equal(report.excludedConsumptionReachedCount, 2);
  assert.equal(report.unknownTypeTaskCount, 1);
  assert.equal(report.unknownProgressTaskCount, 1);
  assert.equal(report.invalidTaskConfigCount, 0);
  assert.deepEqual(report.candidateTaskIds, [20001, 10000002, 30510001, 35240001]);
  assert.equal(report.candidateCount, 4);
  assert.equal(report.candidateScoreKnown, true);
  assert.equal(report.candidateScoreSum, 9);
  assert.equal(report.score, 22);
  assert.equal(report.scoreKnown, true);
  assert.deepEqual(report.gradeRecord, [0]);
  assert.equal(report.gradeRecordKnown, true);
  assert.deepEqual(report.claimedGradeIndexes, [0]);
  assert.deepEqual(report.gradeThresholds, [10, 25, 60, 100]);
  assert.equal(report.configuredTotalScore, 24);
  assert.equal(report.configuredNonConsumptionScore, 20);
  assert.deepEqual(report.vipCard, {
    itemId: 1008,
    gradeIndex: 1,
    threshold: 25,
    rewardCount: 1,
    scoreKnown: true,
    gradeRecordKnown: true,
    alreadyClaimed: false,
    reachableNow: false,
    projectedScoreAfterCandidateClaims: 31,
    reachableAfterCandidateClaims: true,
    shortfallNow: 3,
    shortfallAfterCandidateClaims: 0,
  });

  const serialized = JSON.stringify(report);
  assert.equal(serialized.includes("UID_MARKER_SHOULD_NOT_LEAK"), false);
  assert.equal(serialized.includes("NICK_MARKER_SHOULD_NOT_LEAK"), false);
  assert.equal(serialized.includes("SENSITIVE_RECV_KEY"), false);
});

test("unknown ledger / progress / conflict yields zero candidates and old probe stays zero-request", () => {
  const config = createRoadGrowScanConfig(scanConfigRows());
  const conflictSync = {
    ...makeSync({}, 0),
    roadGrow: { progress: { 1000: 24 }, recvMap: {} },
    $roadGrow: { progress: { 1000: 0 }, recvMap: {} },
  };
  const cases = [
    ["sync null", null, "sync-not-object"],
    ["roadgrow missing", makeSync({}, 0), "roadgrow-missing"],
    ["roadgrow conflict", conflictSync, "roadgrow-conflict"],
    ["ledger missing", roadGrowSync({ progress: { 1000: 24 }, score: 20, gradeRecord: [] }), "ledger-missing"],
    ["ledger invalid", roadGrowSync({ progress: { 1000: 24 }, recvMap: [] }), "ledger-invalid"],
    ["progress missing", roadGrowSync({ recvMap: {} }), "progress-missing"],
    ["progress invalid", roadGrowSync({ progress: [], recvMap: {} }), "progress-invalid"],
  ];
  for (const [label, sync, reason] of cases) {
    const report = buildRoadGrowScanReport(sync, config);
    assert.equal(report.phase, "scan-blocked", label);
    assert.deepEqual(report.candidateTaskIds, [], label);
    assert.equal(report.candidateCount, 0, label);
    assert.equal(report.reasons.includes(reason), true, `${label}: ${report.reasons.join(",")}`);
    if (sync != null) {
      assert.equal(planRoadGrowOnlyProbe(sync).action, "none", label);
    }
  }

  const validSync = roadGrowSync({ progress: { 1000: 24 }, recvMap: {}, score: 20, gradeRecord: [] });
  const noConfig = buildRoadGrowScanReport(validSync, null);
  assert.equal(noConfig.phase, "scan-blocked");
  assert.deepEqual(noConfig.candidateTaskIds, []);
  assert.equal(noConfig.reasons.includes("config-unavailable"), true);
});

test("runRoadGrowOnlyScan persists observation without requiring state path and reports stateWritten", () => {
  const config = createRoadGrowScanConfig(scanConfigRows());
  const logs = [];
  const result = runRoadGrowOnlyScan({
    syncValue: syntheticScanSync(),
    config,
    nowMs: FIXED_NOW_MS,
    log: (entry) => logs.push(entry),
  });
  assert.equal(result.stateWritten, false);
  assert.equal(result.step, "roadGrowOnlyScan");
  assert.equal(result.autoOnly, "roadgrow-scan");
  assert.equal(logs.length, 1);
  assert.equal(logs[0].step, "roadGrowOnlyScan");
  assert.equal(logs[0].candidateCount, 4);
  assert.equal(logs[0].at, new Date(FIXED_NOW_MS).toISOString());
});

test("active roadGrow config loader matches the recon: 64 tasks, 39 buckets, 3 type-4, 25-point VIP card", () => {
  const config = loadRoadGrowScanConfig();
  assert.equal(config.available, true);
  assert.equal(config.tasks.length, 64);
  assert.equal(config.buckets.length, 39);
  assert.deepEqual(config.gradeThresholds, [10, 25, 60, 100]);
  assert.equal(config.vipGradeIndex, 1);
  assert.equal(config.gradeThresholds[config.vipGradeIndex], 25);
  assert.deepEqual(config.gradeRewards[config.vipGradeIndex], [1008, 1]);
  assert.deepEqual(
    config.tasks.filter((task) => task.type === 4).map((task) => task.id).sort((a, b) => a - b),
    [40001, 40002, 30500001],
  );
  assert.equal(config.configuredTotalScore, 136);
  assert.equal(config.configuredNonConsumptionScore, 130);
});

test("roadgrow scan route sits after gs.index.login and before first lazySync; scan source has no request code", () => {
  const mainSource = fs.readFileSync(new URL("./inspect-garden-dryrun.mjs", import.meta.url), "utf8");
  const loginIndex = mainSource.indexOf("await openGameWsSession(");
  const routeIndex = mainSource.indexOf("dispatchAutoOnlyGates(AUTO_ONLY_EARLY_ROUTE_GATES");
  const lazyIndex = mainSource.indexOf('const lazyRaw = await rawRequest(ws, gsToken, "gs.usr.lazySync");');
  assert.ok(loginIndex > 0);
  assert.ok(routeIndex > loginIndex);
  assert.ok(lazyIndex > routeIndex);
  const gate = AUTO_ONLY_EARLY_ROUTE_GATES.find((entry) => entry.route === "roadGrowScanRoute");
  assert.equal(gate?.runner, "runRoadGrowScanAutoLoop");
  const scanSource = fs.readFileSync(new URL("./roadgrow-scan.mjs", import.meta.url), "utf8");
  const scanCode = scanSource.split("\n").filter((line) => !line.trim().startsWith("//")).join("\n");
  assert.equal(/\brequestSync\b/.test(scanCode), false);
  assert.equal(scanCode.includes("gs.roadGrow.recv"), false);
});
