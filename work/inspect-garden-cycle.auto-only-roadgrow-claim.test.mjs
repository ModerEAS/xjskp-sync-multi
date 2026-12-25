import { AUTO_ONLY_EARLY_ROUTE_GATES } from "./auto-only-route-dispatch-line.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { AUTOMATION_GAME_CONTRACT } from "./automation-game-contract.mjs";
import { classifyExperienceInterface } from "./experience-settlement.mjs";
import {
  ROADGROW_CLAIM_IFACE,
  ROADGROW_CLAIM_PHASES,
  ROADGROW_CLAIM_WHITELIST,
  planRoadGrowClaim,
  resolveRoadGrowClaimStatePath,
  runRoadGrowClaimOnly,
  summarizeRoadGrowClaimResponse,
} from "./roadgrow-claim-gate.mjs";
import { loadRoadGrowScanConfig } from "./roadgrow-scan.mjs";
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
const EXPECTED_WHITELIST = [
  10000002, 10000003, 10000004, 10010001, 10060001, 10060002, 10060004, 10080001,
  10090001, 20020001, 20040001, 20050001, 20080001, 20120001, 30060001, 30070001,
  30100001, 30110001, 30150001, 30170001, 30230001, 30240001, 30280001,
];
const THREE_POINT_IDS = new Set([10000002, 10000003, 10000004, 30100001]);
let importSeq = 0;

function scoreOf(id) {
  return THREE_POINT_IDS.has(id) ? 3 : 2;
}

function baseClaimTasks() {
  return ROADGROW_CLAIM_WHITELIST.map((id) => ({
    id,
    bucket: Math.floor(id / 10000),
    type: Math.floor(id / 10000),
    value: 1,
    score: scoreOf(id),
  }));
}

function makeClaimConfig({ overrides = {}, extras = [], available = true } = {}) {
  const tasks = baseClaimTasks().map((task) => ({ ...task, ...(overrides[task.id] || {}) }));
  return { available, tasks: [...tasks, ...extras] };
}

function allReachedProgress() {
  const progress = {};
  for (const id of ROADGROW_CLAIM_WHITELIST) {
    progress[Math.floor(id / 10000)] = 1;
  }
  return progress;
}

function allClaimedRecvMap() {
  return Object.fromEntries(ROADGROW_CLAIM_WHITELIST.map((id) => [id, 1]));
}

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

function eligibleSync({ progress = allReachedProgress(), recvMap = {} } = {}) {
  return roadGrowSync({ progress, recvMap });
}

function configureRoadGrowClaimEnv(outDir, { env = {} } = {}) {
  const settingsPath = cycleTestSettingsPath(outDir);
  fs.writeFileSync(
    settingsPath,
    JSON.stringify({
      ...VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
      experienceGuardThresholdPercent: 0,
    }),
    "utf8",
  );
  delete process.env.TEAM_ORDER_STOP_PATH;
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_ONLY: "roadgrow-claim",
    ACTION: "auto-loop",
    MAX_CYCLES: "1",
    ...env,
  });
  return settingsPath;
}

async function withIsolatedRoadGrowClaimTest(fn) {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "auto-only-roadgrow-claim-"));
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
  return import("./inspect-garden-dryrun.mjs?auto-only-roadgrow-claim-" + tag + "=" + importSeq);
}

function readState(statePath) {
  return JSON.parse(fs.readFileSync(statePath, "utf8"));
}

async function withTempStatePath(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "roadgrow-claim-state-"));
  try {
    await fn(path.join(dir, "claims.json"));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function blockingClaim(phase, taskId = 10000002) {
  return {
    attemptId: "prior-attempt",
    taskId,
    phase,
    iface: ROADGROW_CLAIM_IFACE,
    args: { id: taskId },
    budget: 1,
    createdAt: "2026-12-24T11:00:00.000Z",
    updatedAt: "2026-12-24T11:00:00.000Z",
  };
}

function baseState(claims) {
  return {
    version: 1,
    profileId: TEST_PROFILE_ID,
    claims,
    lastObservation: null,
    updatedAt: null,
  };
}

function buildRealReachedSync() {
  const config = loadRoadGrowScanConfig();
  assert.equal(config.available, true, "bundled c_task_roadGrow must be readable");
  const tasks = ROADGROW_CLAIM_WHITELIST.map((id) => config.tasks.find((task) => task.id === id));
  assert.equal(tasks.every(Boolean), true, "bundled c_task_roadGrow must contain all 23 whitelist ids");
  const progress = {};
  for (const task of tasks) {
    assert.equal(typeof task.value, "number");
    progress[task.bucket] = Math.max(progress[task.bucket] ?? 0, task.value);
  }
  return roadGrowSync({ progress, recvMap: {} });
}

test("roadgrow-claim resolver enables only the exact once tuple; other gates stay off and whitelist adds claim", async () => {
  const {
    assertAutoOnlyValueKnown,
    assertRegularGardenCycleAllowed,
    resolveFlowerRackOnlyAutoLoop,
    resolvePearlOnlyAutoLoop,
    resolveRoadGrowBoxAutoLoop,
    resolveRoadGrowClaimAutoLoop,
    resolveRoadGrowOnlyAutoLoop,
    resolveRoadGrowScanAutoLoop,
  } = await import("./automation-settings-readers.mjs");

  const disabled = { requested: false, enabled: false, reason: null };
  assert.deepEqual(resolveRoadGrowClaimAutoLoop({}), disabled);
  for (const value of ["pearl", "flower-rack", "roadgrow", "roadgrow-scan", "roadgrow-box"]) {
    assert.deepEqual(
      resolveRoadGrowClaimAutoLoop({ AUTO_ONLY: value, ACTION: "auto-loop", MAX_CYCLES: "1" }),
      disabled,
      value,
    );
  }
  for (const resolver of [
    resolveRoadGrowOnlyAutoLoop,
    resolveRoadGrowScanAutoLoop,
    resolveRoadGrowBoxAutoLoop,
    resolvePearlOnlyAutoLoop,
    resolveFlowerRackOnlyAutoLoop,
  ]) {
    assert.equal(
      resolver({ AUTO_ONLY: "roadgrow-claim", ACTION: "auto-loop", MAX_CYCLES: "1" }).enabled,
      false,
    );
  }
  assert.deepEqual(
    resolveRoadGrowClaimAutoLoop({ AUTO_ONLY: "roadgrow-claim", ACTION: "auto-loop", MAX_CYCLES: "1" }),
    { requested: true, enabled: true, reason: "roadgrow-claim-single-cycle" },
  );
  for (const unsafeEnv of [
    { AUTO_ONLY: "roadgrow-claim", MAX_CYCLES: "1" },
    { AUTO_ONLY: "roadgrow-claim", ACTION: "auto-loop" },
    { AUTO_ONLY: "roadgrow-claim", ACTION: "auto-loop", MAX_CYCLES: "0" },
    { AUTO_ONLY: "roadgrow-claim", ACTION: "auto-loop", MAX_CYCLES: "2" },
    { AUTO_ONLY: "roadgrow-claim", ACTION: "loop", MAX_CYCLES: "1" },
    { AUTO_ONLY: "roadgrow-claim", ACTION: "watch", MAX_CYCLES: "1" },
  ]) {
    assert.throws(
      () => resolveRoadGrowClaimAutoLoop(unsafeEnv),
      (error) => error.code === "AUTO_ONLY_ROADGROW_CLAIM_UNSAFE" && error.reasons.length > 0,
      JSON.stringify(unsafeEnv),
    );
  }
  assert.doesNotThrow(() => assertRegularGardenCycleAllowed({}));
  assert.throws(
    () => assertRegularGardenCycleAllowed({ AUTO_ONLY: "roadgrow-claim" }),
    (error) => error.code === "AUTO_ONLY_ROADGROW_CLAIM_REGULAR_CYCLE_FORBIDDEN",
  );
  assert.doesNotThrow(() => assertAutoOnlyValueKnown({ AUTO_ONLY: "roadgrow-claim" }));
  for (const value of ["roadgrow_claim", "roadgrow-claim ", "RoadGrow-Claim", "roadgrow-claims"]) {
    assert.throws(
      () => assertAutoOnlyValueKnown({ AUTO_ONLY: value }),
      (error) => error.code === "AUTO_ONLY_UNKNOWN",
      value,
    );
  }
});

test("AUTO_ONLY=roadgrow-claim non-once fails before login and the regular cycle is forbidden", async () => {
  await withIsolatedRoadGrowClaimTest(async (outDir) => {
    configureRoadGrowClaimEnv(outDir);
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
        (error) => error.code === "AUTO_ONLY_ROADGROW_CLAIM_UNSAFE" && error.reasons.length > 0,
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
      () => mod.runRoadGrowClaimAutoLoop(ws, "test-token", eligibleSync(), {}),
      (error) => error.code === "AUTO_ONLY_ROADGROW_CLAIM_GATE_REQUIRED",
    );
    assert.deepEqual(requestLog, []);

    process.env.AUTO_ONLY = "roadgrow-claim";
    await assert.rejects(
      () => mod.runGardenCycle(ws, "test-token", eligibleSync(), 1),
      (error) => error.code === "AUTO_ONLY_ROADGROW_CLAIM_REGULAR_CYCLE_FORBIDDEN",
    );
    assert.deepEqual(requestLog, []);
  });
});

test("roadgrow-claim planner requires complete config/progress/ledger and picks the highest-score whitelist candidate", () => {
  assert.deepEqual([...ROADGROW_CLAIM_WHITELIST], EXPECTED_WHITELIST);
  assert.equal(ROADGROW_CLAIM_WHITELIST.length, 23);
  assert.equal(ROADGROW_CLAIM_WHITELIST.includes(40001), false);
  const config = makeClaimConfig();
  const decision = planRoadGrowClaim(eligibleSync(), config, FIXED_NOW_MS);
  assert.equal(decision.action, "recv");
  assert.equal(decision.phase, "eligible");
  assert.equal(decision.selectedTaskId, 10000002);
  assert.equal(decision.eligibleCount, 23);
  assert.deepEqual(decision.eligibleTaskIds, [
    10000002, 10000003, 10000004, 30100001, 10010001, 10060001, 10060002,
    10060004, 10080001, 10090001, 20020001, 20040001, 20050001, 20080001,
    20120001, 30060001, 30070001, 30110001, 30150001, 30170001, 30230001,
    30240001, 30280001,
  ]);

  for (const [label, sync, reason] of [
    ["sync null", null, "sync-not-object"],
    ["roadGrow missing", makeSync({}, 0), "roadgrow-missing"],
    ["ledger missing", roadGrowSync({ progress: allReachedProgress() }), "ledger-missing"],
    ["ledger invalid", roadGrowSync({ progress: allReachedProgress(), recvMap: [] }), "ledger-invalid"],
    ["progress missing", roadGrowSync({ recvMap: {} }), "progress-missing"],
    ["progress invalid", roadGrowSync({ progress: [], recvMap: {} }), "progress-invalid"],
  ]) {
    const blocked = planRoadGrowClaim(sync, config);
    assert.equal(blocked.action, "none", label);
    assert.equal(blocked.phase, "preflight-blocked", label);
    assert.equal(blocked.reasons.includes(reason), true, label);
  }
  const conflict = roadGrowSync({ progress: allReachedProgress(), recvMap: {} });
  conflict.$roadGrow = { progress: allReachedProgress(), recvMap: { 10000002: 1 } };
  assert.equal(planRoadGrowClaim(conflict, config).reasons.includes("roadgrow-conflict"), true);

  assert.equal(
    planRoadGrowClaim(eligibleSync(), { available: false, tasks: [] }).reasons.includes("claim-config-unavailable"),
    true,
  );
  const missingTask = baseClaimTasks().filter((task) => task.id !== 10000002);
  assert.equal(
    planRoadGrowClaim(eligibleSync(), { available: true, tasks: missingTask }).reasons.includes("whitelist-config-missing"),
    true,
  );
  const type4 = planRoadGrowClaim(eligibleSync(), makeClaimConfig({ overrides: { 10000002: { type: 4 } } }));
  assert.equal(type4.action, "none");
  assert.equal(type4.reasons.includes("whitelist-config-consumption-task"), true);
  const valueUnknown = planRoadGrowClaim(eligibleSync(), makeClaimConfig({ overrides: { 10000002: { value: null } } }));
  assert.equal(valueUnknown.action, "none");
  assert.equal(valueUnknown.reasons.includes("whitelist-config-value-unknown"), true);

  const missingBucketProgress = allReachedProgress();
  delete missingBucketProgress[1001];
  const unknownProgress = planRoadGrowClaim(eligibleSync({ progress: missingBucketProgress }), config);
  assert.equal(unknownProgress.action, "none");
  assert.equal(unknownProgress.phase, "preflight-blocked");
  assert.equal(unknownProgress.reasons.includes("whitelist-progress-unknown"), true);
  const stringProgress = { ...allReachedProgress(), 1001: "1" };
  assert.equal(planRoadGrowClaim(eligibleSync({ progress: stringProgress }), config).action, "none");

  const zeroProgress = {};
  for (const id of ROADGROW_CLAIM_WHITELIST) zeroProgress[Math.floor(id / 10000)] = 0;
  const empty = planRoadGrowClaim(eligibleSync({ progress: zeroProgress }), config);
  assert.equal(empty.action, "none");
  assert.equal(empty.phase, "no-eligible");
  assert.equal(empty.selectedTaskId, null);
  const claimedAll = planRoadGrowClaim(eligibleSync({ recvMap: allClaimedRecvMap() }), config);
  assert.equal(claimedAll.action, "none");
  assert.equal(claimedAll.phase, "all-claimed");
  assert.equal(claimedAll.whitelistClaimedCount, 23);
});

test("roadgrow-claim planner skips claimed ids to the next candidate and never selects type4 or non-whitelisted tasks", () => {
  const config = makeClaimConfig({
    extras: [
      { id: 10000001, bucket: 1000, type: 1000, value: 1, score: 5 },
      { id: 40001, bucket: 4, type: 4, value: 1, score: 9 },
      { id: 30500001, bucket: 3050, type: 4, value: 1, score: 9 },
    ],
  });
  const progress = { ...allReachedProgress(), 4: 999, 3050: 999, 1000: 999 };
  const all = planRoadGrowClaim(eligibleSync({ progress, recvMap: {} }), config);
  assert.equal(all.action, "recv");
  assert.equal(all.selectedTaskId, 10000002);
  assert.equal(all.eligibleTaskIds.includes(10000001), false);
  assert.equal(all.eligibleTaskIds.includes(40001), false);
  assert.equal(all.eligibleTaskIds.includes(30500001), false);
  assert.equal(all.eligibleTaskIds.every((id) => ROADGROW_CLAIM_WHITELIST.includes(id)), true);
  assert.equal(all.eligibleCount, 23);

  const firstClaimed = planRoadGrowClaim(eligibleSync({ progress, recvMap: { 10000002: 1 } }), config);
  assert.equal(firstClaimed.selectedTaskId, 10000003);
  const threeClaimed = planRoadGrowClaim(
    eligibleSync({ progress, recvMap: { 10000002: 1, 10000003: 1, 10000004: 1 } }),
    config,
  );
  assert.equal(threeClaimed.selectedTaskId, 30100001);
  const fourClaimed = planRoadGrowClaim(
    eligibleSync({ progress, recvMap: { 10000002: 1, 10000003: 1, 10000004: 1, 30100001: 1 } }),
    config,
  );
  assert.equal(fourClaimed.selectedTaskId, 10010001);

  const onlyNonWhitelistLeft = planRoadGrowClaim(eligibleSync({ progress, recvMap: allClaimedRecvMap() }), config);
  assert.equal(onlyNonWhitelistLeft.action, "none");
  assert.equal(onlyNonWhitelistLeft.selectedTaskId, null);
  assert.equal(onlyNonWhitelistLeft.phase, "all-claimed");
});

test("roadgrow-claim whitelist adds scanned candidates 10060004/20040001/20080001 while keeping the old 20 and exclusion rules", () => {
  const oldIds = [
    10000002, 10000003, 10000004, 10010001, 10060001, 10060002, 10080001,
    10090001, 20020001, 20050001, 20120001, 30060001, 30070001, 30100001,
    30110001, 30150001, 30170001, 30230001, 30240001, 30280001,
  ];
  const newIds = [10060004, 20040001, 20080001];
  assert.equal(ROADGROW_CLAIM_WHITELIST.length, 23);
  for (const id of oldIds) assert.equal(ROADGROW_CLAIM_WHITELIST.includes(id), true, "old " + id);
  for (const id of newIds) assert.equal(ROADGROW_CLAIM_WHITELIST.includes(id), true, "new " + id);
  const config = makeClaimConfig();
  const all = planRoadGrowClaim(eligibleSync(), config, FIXED_NOW_MS);
  assert.equal(all.action, "recv");
  assert.equal(all.eligibleCount, 23);
  assert.equal(all.selectedTaskId, 10000002);
  for (const target of newIds) {
    const index = all.eligibleTaskIds.indexOf(target);
    assert.equal(index >= 4, true, "new id ranked after the old three-point candidates: " + target);
    const before = all.eligibleTaskIds.slice(0, index);
    const prefix = Object.fromEntries(before.map((id) => [id, 1]));
    const reachable = planRoadGrowClaim(eligibleSync({ recvMap: prefix }), config, FIXED_NOW_MS);
    assert.equal(reachable.action, "recv", "reachable " + target);
    assert.equal(reachable.selectedTaskId, target);

    const claimed = planRoadGrowClaim(eligibleSync({ recvMap: { ...prefix, [target]: 1 } }), config, FIXED_NOW_MS);
    assert.notEqual(claimed.selectedTaskId, target);
    assert.equal(claimed.eligibleTaskIds.includes(target), false);

    const type4 = planRoadGrowClaim(eligibleSync(), makeClaimConfig({ overrides: { [target]: { type: 4 } } }), FIXED_NOW_MS);
    assert.equal(type4.action, "none");
    assert.equal(type4.reasons.includes("whitelist-config-consumption-task"), true);
    const typeUnknown = planRoadGrowClaim(eligibleSync(), makeClaimConfig({ overrides: { [target]: { type: null } } }), FIXED_NOW_MS);
    assert.equal(typeUnknown.action, "none");
    assert.equal(typeUnknown.reasons.includes("whitelist-config-type-unknown"), true);
    const progress = allReachedProgress();
    delete progress[Math.floor(target / 10000)];
    const progressUnknown = planRoadGrowClaim(eligibleSync({ progress }), config, FIXED_NOW_MS);
    assert.equal(progressUnknown.action, "none");
    assert.equal(progressUnknown.reasons.includes("whitelist-progress-unknown"), true);
  }
});

test("generic roadgrow-claim gates immediate VIP rewardItemId 1008 before eligibility and resumes inside the safe window", async () => {
  const config = makeClaimConfig({ overrides: { 10000002: { rewardItemId: 1008 } } });
  const earlyNow = Date.parse("2026-12-24T12:00:00.000Z");
  const early = planRoadGrowClaim(eligibleSync(), config, earlyNow);
  assert.equal(early.action, "none");
  assert.equal(early.phase, "preflight-blocked");
  assert.equal(early.reasons.includes("waiting-safe-window"), true);
  assert.equal(early.vipTiming.reason, "before-safe-window");
  assert.equal(early.selectedTaskId, null);

  const atWindowStart = planRoadGrowClaim(
    eligibleSync(),
    config,
    Date.parse("2026-12-25T12:00:00.000Z"),
  );
  assert.equal(atWindowStart.action, "recv");
  assert.equal(atWindowStart.phase, "eligible");
  assert.equal(atWindowStart.selectedTaskId, 10000002);
  assert.equal(atWindowStart.vipTiming.allowed, true);

  const atWindowEnd = planRoadGrowClaim(
    eligibleSync(),
    config,
    Date.parse("2026-12-25T15:30:00.000Z"),
  );
  assert.equal(atWindowEnd.action, "recv");

  const late = planRoadGrowClaim(
    eligibleSync(),
    config,
    Date.parse("2026-12-25T15:30:00.001Z"),
  );
  assert.equal(late.action, "none");
  assert.equal(late.reasons.includes("waiting-safe-window"), true);

  const activeSync = eligibleSync();
  activeSync.rchgTot.cardMap = { 1: { type: 1, isMain: true } };
  const vipActive = planRoadGrowClaim(activeSync, config, FIXED_NOW_MS);
  assert.equal(vipActive.action, "none");
  assert.equal(vipActive.reasons.includes("waiting-safe-window"), true);
  assert.equal(vipActive.vipTiming.reason, "vip-already-active");

  const missingEnd = eligibleSync();
  delete missingEnd.monthFlower;
  const unknownEnd = planRoadGrowClaim(missingEnd, config, FIXED_NOW_MS);
  assert.equal(unknownEnd.action, "none");
  assert.equal(unknownEnd.reasons.includes("waiting-safe-window"), true);

  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "auto-only-roadgrow-claim-timing-"));
  try {
    const requestLog = [];
    const result = await runRoadGrowClaimOnly({
      syncValue: eligibleSync(),
      config,
      statePath: path.join(outDir, "claims.json"),
      profileId: TEST_PROFILE_ID,
      nowMs: earlyNow,
      request: async (iface, args) => {
        requestLog.push({ iface, args });
        return raw({});
      },
      log: () => {},
    });
    assert.equal(result.phase, "preflight-blocked");
    assert.equal(result.reasons.includes("waiting-safe-window"), true);
    assert.equal(requestLog.length, 0);
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("claim runner writes pending then in-flight, sends exactly one recv {id}, confirms from response recvMap, and never repeats a confirmed id", async () => {
  await withTempStatePath(async (statePath) => {
    const overrides = {};
    for (const id of ROADGROW_CLAIM_WHITELIST) {
      if (id !== 10000002) overrides[id] = { value: 999 };
    }
    const config = makeClaimConfig({ overrides });
    let calls = 0;
    const requestLog = [];
    let stateAtRequest = null;
    const request = async (iface, args) => {
      calls += 1;
      requestLog.push({ iface, args });
      stateAtRequest = readState(statePath);
      return { value: { roadGrow: { recvMap: { 10000002: 1 } } } };
    };

    const first = await runRoadGrowClaimOnly({
      syncValue: eligibleSync(),
      request,
      statePath,
      profileId: TEST_PROFILE_ID,
      config,
      nowMs: FIXED_NOW_MS,
      log: () => {},
    });
    assert.equal(first.phase, "confirmed");
    assert.equal(first.requestAttempted, true);
    assert.equal(first.requestAttempted === true && first.selectedTaskId, 10000002);
    assert.deepEqual(requestLog, [{ iface: ROADGROW_CLAIM_IFACE, args: { id: 10000002 } }]);
    assert.equal(stateAtRequest.claims.length, 1);
    assert.equal(stateAtRequest.claims[0].phase, "in-flight");
    assert.equal(stateAtRequest.claims[0].taskId, 10000002);
    assert.deepEqual(stateAtRequest.claims[0].args, { id: 10000002 });
    const after = readState(statePath);
    assert.equal(after.claims.length, 1);
    assert.equal(after.claims[0].phase, "confirmed");
    assert.equal(after.claims[0].taskId, 10000002);

    // 旧登录账本仍说 10000002 未领：状态里已 confirmed 的同 ID 不能再次发请求。
    const stale = await runRoadGrowClaimOnly({
      syncValue: eligibleSync(),
      request,
      statePath,
      profileId: TEST_PROFILE_ID,
      config,
      nowMs: FIXED_NOW_MS + 1,
      log: () => {},
    });
    assert.equal(calls, 1);
    assert.equal(stale.phase, "state-blocked");
    assert.equal(stale.requestAttempted, false);

    // 新登录账本把 10000002 标为已领：同样零请求（no-eligible / all-claimed）。
    const refreshed = await runRoadGrowClaimOnly({
      syncValue: eligibleSync({ recvMap: { 10000002: 1 } }),
      request,
      statePath,
      profileId: TEST_PROFILE_ID,
      config,
      nowMs: FIXED_NOW_MS + 2,
      log: () => {},
    });
    assert.equal(calls, 1);
    assert.equal(refreshed.requestAttempted, false);
    assert.equal(refreshed.phase, "no-eligible");
  });
});

test("after a confirmed claim, a later once run may claim the next unclaimed whitelist candidate (max one request per run)", async () => {
  await withTempStatePath(async (statePath) => {
    const config = makeClaimConfig();
    const calls = [];
    const request = async (iface, args) => {
      calls.push({ iface, args });
      return { value: { roadGrow: { recvMap: { [args.id]: 1 } } } };
    };
    const first = await runRoadGrowClaimOnly({
      syncValue: eligibleSync(),
      request,
      statePath,
      profileId: TEST_PROFILE_ID,
      config,
      nowMs: FIXED_NOW_MS,
      log: () => {},
    });
    assert.equal(first.phase, "confirmed");
    assert.deepEqual(calls, [{ iface: ROADGROW_CLAIM_IFACE, args: { id: 10000002 } }]);

    const second = await runRoadGrowClaimOnly({
      syncValue: eligibleSync({ recvMap: { 10000002: 1 } }),
      request,
      statePath,
      profileId: TEST_PROFILE_ID,
      config,
      nowMs: FIXED_NOW_MS + 1,
      log: () => {},
    });
    assert.equal(second.phase, "confirmed");
    assert.deepEqual(calls, [
      { iface: ROADGROW_CLAIM_IFACE, args: { id: 10000002 } },
      { iface: ROADGROW_CLAIM_IFACE, args: { id: 10000003 } },
    ]);
    const state = readState(statePath);
    assert.deepEqual(state.claims.map((claim) => [claim.taskId, claim.phase]), [
      [10000002, "confirmed"],
      [10000003, "confirmed"],
    ]);
  });
});

test("new whitelist ids each get one recv, confirm, and a confirmed ledger entry blocks resend", async () => {
  for (const target of [10060004, 20040001, 20080001]) {
    await withTempStatePath(async (statePath) => {
      const overrides = {};
      for (const id of ROADGROW_CLAIM_WHITELIST) {
        if (id !== target) overrides[id] = { value: 999 };
      }
      const config = makeClaimConfig({ overrides });
      const requestLog = [];
      let stateAtRequest = null;
      const request = async (iface, args) => {
        requestLog.push({ iface, args });
        stateAtRequest = readState(statePath);
        return { value: { roadGrow: { recvMap: { [target]: 1 } } } };
      };
      const first = await runRoadGrowClaimOnly({
        syncValue: eligibleSync(),
        request,
        statePath,
        profileId: TEST_PROFILE_ID,
        config,
        nowMs: FIXED_NOW_MS,
        log: () => {},
      });
      assert.equal(first.phase, "confirmed", "confirm " + target);
      assert.equal(first.requestAttempted, true);
      assert.equal(first.selectedTaskId, target);
      assert.deepEqual(requestLog, [{ iface: ROADGROW_CLAIM_IFACE, args: { id: target } }]);
      assert.equal(stateAtRequest.claims.length, 1);
      assert.equal(stateAtRequest.claims[0].phase, "in-flight");
      assert.equal(stateAtRequest.claims[0].taskId, target);
      assert.deepEqual(stateAtRequest.claims[0].args, { id: target });
      const after = readState(statePath);
      assert.equal(after.claims.length, 1);
      assert.equal(after.claims[0].phase, "confirmed");
      assert.equal(after.claims[0].taskId, target);

      const second = await runRoadGrowClaimOnly({
        syncValue: eligibleSync(),
        request,
        statePath,
        profileId: TEST_PROFILE_ID,
        config,
        nowMs: FIXED_NOW_MS + 1,
        log: () => {},
      });
      assert.equal(second.requestAttempted, false);
      assert.equal(second.phase, "state-blocked");
      assert.equal(second.reasons.includes("state-ledger-conflict"), true);
      assert.equal(requestLog.length, 1);
    });
  }
});

test("pending/in-flight/rejected/delivery-unknown residue and corrupt state block all further requests", async () => {
  await withTempStatePath(async (statePath) => {
    const config = makeClaimConfig();
    for (const phase of ["pending", "in-flight", "rejected", "delivery-unknown"]) {
      let calls = 0;
      fs.writeFileSync(statePath, JSON.stringify(baseState([blockingClaim(phase)])), "utf8");
      const result = await runRoadGrowClaimOnly({
        syncValue: eligibleSync(),
        request: async () => {
          calls += 1;
          return { value: { roadGrow: { recvMap: { 10000002: 1 } } } };
        },
        statePath,
        profileId: TEST_PROFILE_ID,
        config,
        log: () => {},
      });
      assert.equal(calls, 0, phase);
      assert.equal(result.phase, "state-blocked", phase);
      assert.equal(result.requestAttempted, false, phase);
      assert.equal(result.reasons.includes("prior-unresolved-claim"), true, phase);
      assert.equal(result.attemptPhase, phase, phase);
    }

    for (const [label, rawText] of [
      ["bad json", "{not-json"],
      ["wrong version", JSON.stringify({ ...baseState([]), version: 2 })],
      ["claims not array", JSON.stringify({ ...baseState([]), claims: "nope" })],
      ["bad phase", JSON.stringify(baseState([{ ...blockingClaim("confirmed"), phase: "mystery" }]))],
      ["bad taskId", JSON.stringify(baseState([{ ...blockingClaim("confirmed"), taskId: 0, args: { id: 0 } }]))],
      ["bad attempt id", JSON.stringify(baseState([{ ...blockingClaim("confirmed"), attemptId: "" }]))],
    ]) {
      let calls = 0;
      fs.writeFileSync(statePath, rawText, "utf8");
      const result = await runRoadGrowClaimOnly({
        syncValue: eligibleSync(),
        request: async () => {
          calls += 1;
          return { value: {} };
        },
        statePath,
        profileId: TEST_PROFILE_ID,
        config,
        log: () => {},
      });
      assert.equal(calls, 0, label);
      assert.equal(result.phase, "state-blocked", label);
      assert.equal(result.requestAttempted, false, label);
      assert.equal(fs.readFileSync(statePath, "utf8"), rawText, label);
    }

    const noStatePath = await runRoadGrowClaimOnly({
      syncValue: eligibleSync(),
      request: async () => ({ value: {} }),
      statePath: null,
      profileId: TEST_PROFILE_ID,
      config,
      log: () => {},
    });
    assert.equal(noStatePath.phase, "preflight-blocked");
    assert.equal(noStatePath.requestAttempted, false);
    assert.equal(noStatePath.reasons.includes("state-path-unavailable"), true);
  });
});

test("rejected and unconfirmed outcomes are terminal: blocked on rerun, no retry", async () => {
  const config = makeClaimConfig();
  await withTempStatePath(async (statePath) => {
    let calls = 0;
    let result = await runRoadGrowClaimOnly({
      syncValue: eligibleSync(),
      request: async () => {
        calls += 1;
        return { errMsg: "business rejection", value: {} };
      },
      statePath,
      profileId: TEST_PROFILE_ID,
      config,
      log: () => {},
    });
    assert.equal(result.phase, "rejected");
    assert.equal(result.requestAttempted, true);
    assert.equal(readState(statePath).claims[0].phase, "rejected");
    result = await runRoadGrowClaimOnly({
      syncValue: eligibleSync(),
      request: async () => {
        calls += 1;
        return { value: { roadGrow: { recvMap: { 10000002: 1 } } } };
      },
      statePath,
      profileId: TEST_PROFILE_ID,
      config,
      log: () => {},
    });
    assert.equal(calls, 1);
    assert.equal(result.phase, "state-blocked");

    await withTempStatePath(async (unknownStatePath) => {
      let unknownCalls = 0;
      const unknown = await runRoadGrowClaimOnly({
        syncValue: eligibleSync(),
        request: async () => {
          unknownCalls += 1;
          return { value: { roadGrow: { recvMap: { 10000003: 1 } } } };
        },
        statePath: unknownStatePath,
        profileId: TEST_PROFILE_ID,
        config,
        log: () => {},
      });
      assert.equal(unknown.phase, "delivery-unknown");
      assert.equal(unknown.requestAttempted, true);
      assert.equal(readState(unknownStatePath).claims[0].phase, "delivery-unknown");
      const rerun = await runRoadGrowClaimOnly({
        syncValue: eligibleSync(),
        request: async () => {
          unknownCalls += 1;
          return { value: { roadGrow: { recvMap: { 10000002: 1 } } } };
        },
        statePath: unknownStatePath,
        profileId: TEST_PROFILE_ID,
        config,
        log: () => {},
      });
      assert.equal(unknownCalls, 1);
      assert.equal(rerun.phase, "state-blocked");
    });

    await withTempStatePath(async (errorStatePath) => {
      let errorCalls = 0;
      const failed = await runRoadGrowClaimOnly({
        syncValue: eligibleSync(),
        request: async () => {
          errorCalls += 1;
          throw new Error("transport boom");
        },
        statePath: errorStatePath,
        profileId: TEST_PROFILE_ID,
        config,
        log: () => {},
      });
      assert.equal(failed.phase, "delivery-unknown");
      assert.equal(readState(errorStatePath).claims[0].phase, "delivery-unknown");
      const rerun = await runRoadGrowClaimOnly({
        syncValue: eligibleSync(),
        request: async () => {
          errorCalls += 1;
          return { value: { roadGrow: { recvMap: { 10000002: 1 } } } };
        },
        statePath: errorStatePath,
        profileId: TEST_PROFILE_ID,
        config,
        log: () => {},
      });
      assert.equal(errorCalls, 1);
      assert.equal(rerun.phase, "state-blocked");
    });
  });
});

test("response summary only confirms from an explicit recvMap entry for the claimed task id", () => {
  assert.equal(summarizeRoadGrowClaimResponse({ errMsg: "no", value: {} }, 10000002).rejected, true);
  const missing = summarizeRoadGrowClaimResponse({ value: { roadGrow: { recvMap: { 10000003: 1 } } } }, 10000002);
  assert.equal(missing.rejected, false);
  assert.equal(missing.targetClaimed, false);
  assert.equal(missing.recvMapKnown, true);
  const confirmed = summarizeRoadGrowClaimResponse(
    { value: { roadGrow: { recvMap: { 10000002: true } } } },
    10000002,
  );
  assert.equal(confirmed.targetClaimed, true);
  const flat = summarizeRoadGrowClaimResponse({ value: { recvMap: { 10000002: "1" } } }, 10000002);
  assert.equal(flat.targetClaimed, true);
  const empty = summarizeRoadGrowClaimResponse({ value: { roadGrow: { recvMap: {} } } }, 10000002);
  assert.equal(empty.targetClaimed, false);
  const absent = summarizeRoadGrowClaimResponse({ value: {} }, 10000002);
  assert.equal(absent.targetClaimed, null);
  assert.equal(absent.recvMapKnown, false);
});

test("dryrun roadgrow-claim route claims one reached whitelist candidate and never calls lazySync or other interfaces", async () => {
  await withIsolatedRoadGrowClaimTest(async (outDir) => {
    const settingsPath = configureRoadGrowClaimEnv(outDir);
    const statePath = resolveRoadGrowClaimStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    assert.equal(
      statePath,
      path.join(outDir, "runtime", "system", "roadgrow-gate", TEST_PROFILE_ID + ".claims.json"),
    );
    assert.equal(fs.existsSync(statePath), false);
    // 旧 probe / box 状态文件与本门完全独立：即使它们已有 confirmed 记录，也不影响本次 claims 门。
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(
      path.join(path.dirname(statePath), TEST_PROFILE_ID + ".json"),
      JSON.stringify({ version: 1, profileId: TEST_PROFILE_ID, probe: { phase: "confirmed" }, lastObservation: null, updatedAt: null }),
      "utf8",
    );
    fs.writeFileSync(
      path.join(path.dirname(statePath), TEST_PROFILE_ID + ".box.json"),
      JSON.stringify({ version: 1, profileId: TEST_PROFILE_ID, probe: { phase: "confirmed" }, lastObservation: null, updatedAt: null }),
      "utf8",
    );
    const mod = await loadMainModule("success");
    const requestLog = [];
    let stateAtRequest = null;
    let expectedId = null;
    const sync = buildRealReachedSync();
    const config = loadRoadGrowScanConfig();
    const reached = config.tasks
      .filter((task) => ROADGROW_CLAIM_WHITELIST.includes(task.id))
      .sort((left, right) => (
        right.score - left.score
        || ROADGROW_CLAIM_WHITELIST.indexOf(left.id) - ROADGROW_CLAIM_WHITELIST.indexOf(right.id)
      ));
    expectedId = reached[0].id;
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        stateAtRequest = readState(statePath);
        return raw({ roadGrow: { recvMap: { [args.id]: 1 } } });
      },
    };
    const result = await mod.runRoadGrowClaimAutoLoop(ws, "test-token", sync, {});
    assert.equal(result.phase, "confirmed");
    assert.equal(result.requestAttempted, true);
    assert.deepEqual(requestLog, [{ iface: ROADGROW_CLAIM_IFACE, args: { id: expectedId } }]);
    assert.equal(stateAtRequest.claims.length, 1);
    assert.equal(stateAtRequest.claims[0].phase, "in-flight");
    assert.equal(stateAtRequest.claims[0].taskId, expectedId);
    assert.deepEqual(stateAtRequest.claims[0].args, { id: expectedId });
    const after = readState(statePath);
    assert.equal(after.claims.length, 1);
    assert.equal(after.claims[0].phase, "confirmed");
    assert.equal(after.claims[0].taskId, expectedId);
    assert.equal(requestLog.some((entry) => entry.iface !== ROADGROW_CLAIM_IFACE), false);
  });
});

test("dryrun roadgrow-claim with missing ledger sends zero requests and corrupt or in-flight state blocks", async () => {
  await withIsolatedRoadGrowClaimTest(async (outDir) => {
    const settingsPath = configureRoadGrowClaimEnv(outDir);
    const statePath = resolveRoadGrowClaimStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    const mod = await loadMainModule("missing-ledger");
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        return raw({ roadGrow: { recvMap: { [args.id]: 1 } } });
      },
    };
    const sync = buildRealReachedSync();
    delete sync.roadGrow.recvMap;
    const missing = await mod.runRoadGrowClaimAutoLoop(ws, "test-token", sync, {});
    assert.equal(requestLog.length, 0);
    assert.equal(missing.phase, "preflight-blocked");
    assert.equal(missing.reasons.includes("ledger-missing"), true);
    assert.equal(missing.requestAttempted, false);

    fs.writeFileSync(statePath, "{not-json", "utf8");
    const corrupt = await mod.runRoadGrowClaimAutoLoop(ws, "test-token", buildRealReachedSync(), {});
    assert.equal(requestLog.length, 0);
    assert.equal(corrupt.phase, "state-blocked");
    assert.equal(fs.readFileSync(statePath, "utf8"), "{not-json");

    fs.writeFileSync(
      statePath,
      JSON.stringify(baseState([blockingClaim("in-flight", ROADGROW_CLAIM_WHITELIST[0])])),
      "utf8",
    );
    const blocked = await mod.runRoadGrowClaimAutoLoop(ws, "test-token", buildRealReachedSync(), {});
    assert.equal(requestLog.length, 0);
    assert.equal(blocked.phase, "state-blocked");
    assert.equal(blocked.reasons.includes("prior-unresolved-claim"), true);
  });
});

test("claim gate is in the existing contract/experience classification/package-green and the module only targets gs.roadGrow.recv", () => {
  const entry = AUTOMATION_GAME_CONTRACT.interfaces.find(
    (candidate) => candidate.iface === ROADGROW_CLAIM_IFACE,
  );
  assert.ok(entry);
  assert.equal(entry.domain, "level-reward");
  assert.deepEqual(entry.argKeys, ["id"]);
  assert.equal(classifyExperienceInterface(ROADGROW_CLAIM_IFACE).kind, "none");

  const source = fs.readFileSync(new URL("./roadgrow-claim-gate.mjs", import.meta.url), "utf8");
  const code = source.split("\n").filter((line) => !line.trim().startsWith("//")).join("\n");
  assert.equal(/\brequestSync\s*\(/.test(code), false);
  assert.equal(code.includes("10000001"), false);
  const ifaces = code.match(/gs\.roadGrow\.[A-Za-z]+/g) || [];
  assert.deepEqual([...new Set(ifaces)], ["gs.roadGrow.recv"]);
  assert.equal(ROADGROW_CLAIM_IFACE, "gs.roadGrow.recv");
  assert.equal(Object.keys(ROADGROW_CLAIM_PHASES).length, 5);

  const packageGreenPath = new URL("./system/package-green.mjs", import.meta.url);
  const packageGreen = fs.readFileSync(packageGreenPath, "utf8");
  assert.equal(packageGreen.includes('"roadgrow-claim-gate.mjs"'), true);

  const mainSource = fs.readFileSync(new URL("./inspect-garden-dryrun.mjs", import.meta.url), "utf8");
  const loginIndex = mainSource.indexOf("await openGameWsSession(");
  const routeIndex = mainSource.indexOf("dispatchAutoOnlyGates(AUTO_ONLY_EARLY_ROUTE_GATES");
  const lazyIndex = mainSource.indexOf('const lazyRaw = await rawRequest(ws, gsToken, "gs.usr.lazySync");');
  assert.ok(loginIndex > 0);
  assert.ok(routeIndex > loginIndex);
  assert.ok(lazyIndex > routeIndex);
  const gate = AUTO_ONLY_EARLY_ROUTE_GATES.find((entry) => entry.route === "roadGrowClaimRoute");
  assert.equal(gate?.runner, "runRoadGrowClaimAutoLoop");
});

test("resolveRoadGrowClaimStatePath derives an independent claims.json under runtime/system/roadgrow-gate", () => {
  const dir = path.join(os.tmpdir(), "roadgrow-claim-path");
  const settingsPath = path.join(dir, "runtime", "settings", "profile-settings.json");
  assert.equal(
    resolveRoadGrowClaimStatePath({ settingsPath, profileId: TEST_PROFILE_ID }),
    path.join(dir, "runtime", "system", "roadgrow-gate", TEST_PROFILE_ID + ".claims.json"),
  );
  assert.equal(resolveRoadGrowClaimStatePath({}), null);
  assert.equal(resolveRoadGrowClaimStatePath({ statePath: path.join(dir, "custom.json"), settingsPath }), path.join(dir, "custom.json"));
});
