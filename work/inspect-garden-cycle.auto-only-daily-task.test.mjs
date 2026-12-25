// AUTO_ONLY=daily-task 单条受控领取门聚焦测试（默认关，仅 once）。
// 覆盖：resolver/白名单/普通轮保护/缺队列 env 拒绝；纯账本零业务分支；1 条合格 →
// 恰好 1 次 gs.taskDly.recv {id} + 恰好 1 次配对 lazySync → confirmed；拒绝/未知/损坏状态阻断；
// confirmed 后可续领但每轮仍最多 1 条且不选已领；确认缺失字段保守；iface/args 严格断言；
// 运行期队列预算不足拒绝；状态文件不含原始回包/凭据。
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  DAILY_TASK_ONLY_ALLOWED_IFACES,
  DAILY_TASK_ONLY_IFACE,
  DAILY_TASK_ONLY_MAX_CLAIMS_PER_RUN,
  DAILY_TASK_ONLY_PAIRED_SYNC_IFACE,
  DAILY_TASK_ONLY_PHASES,
  DAILY_TASK_ONLY_STATE_DIR_NAME,
  DAILY_TASK_ONLY_STATE_VERSION,
  assertDailyTaskOnlyClaimActions,
  createEmptyDailyTaskOnlyState,
  evaluateDailyTaskOnlyVerification,
  planDailyTaskOnlyClaim,
  readDailyTaskOnlyState,
  resolveDailyTaskOnlyStatePath,
  runDailyTaskOnlyClaim,
} from "./daily-task-only-gate.mjs";
import { createRequestQueue, runWithRequestQueue } from "./request-queue.mjs";
import {
  VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
  assignCycleEnv,
  cycleTestSettingsPath,
  makeSync,
  raw,
} from "./fixtures/cycle-test-helpers.mjs";

const FIXED_NOW_MS = Date.parse("2026-12-25T08:00:00.000Z");
const TEST_PROFILE_ID = "daily-task-gate-test";
const TEST_TOKEN = "test-token";
const ALLOWED_TUPLE = {
  AUTO_ONLY: "daily-task",
  ACTION: "auto-loop",
  MAX_CYCLES: "1",
  AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "3000",
  AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "6",
};
let importSeq = 0;

function dailySync({
  taskMap = { 30150001: { targetCnt: 40 } },
  progress = { 3015: 40 },
  recvMap = {},
  score = 65,
  uTime = new Date(FIXED_NOW_MS - 3600000).toISOString(),
  boxes = {},
} = {}) {
  const sync = makeSync({}, 0);
  sync.taskTot = { dly: { uTime, score, taskMap, progress, recvMap, boxes } };
  return sync;
}

function configureDailyTaskEnv(outDir, { env = {}, settings = {} } = {}) {
  const settingsPath = cycleTestSettingsPath(outDir);
  fs.writeFileSync(settingsPath, JSON.stringify({
    ...VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
    experienceGuardThresholdPercent: 0,
    ...settings,
  }), "utf8");
  delete process.env.TEAM_ORDER_STOP_PATH;
  delete process.env.AUTO_DAILY_TASKS;
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    PROFILE_ID: TEST_PROFILE_ID,
    ...ALLOWED_TUPLE,
    ...env,
  });
  return settingsPath;
}

async function withIsolated(fn) {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "auto-only-daily-task-"));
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
  return import("./inspect-garden-dryrun.mjs?auto-only-daily-task-" + tag + "=" + importSeq);
}

async function loadRunner() {
  const mod = await loadMainModule("runner");
  return mod.runDailyTaskOnlyAutoLoop;
}

function makeRecordingWs(calls, { recv, lazy, failIface = null } = {}) {
  return {
    async request(iface, args) {
      calls.push({ iface, args: args ? { ...args } : {} });
      if (failIface === iface) throw new Error("socket reset by fixture");
      if (iface === DAILY_TASK_ONLY_IFACE) return raw(recv ?? {});
      if (iface === DAILY_TASK_ONLY_PAIRED_SYNC_IFACE) return raw(lazy ?? {});
      return raw({});
    },
  };
}

function attemptRecord(phase, overrides = {}) {
  return {
    attemptId: "daily-task-test-attempt",
    phase,
    iface: "gs.taskDly.recv",
    args: { id: 30150001 },
    taskId: 30150001,
    taskType: 3015,
    baseline: {
      taskId: 30150001,
      taskType: 3015,
      targetValue: 40,
      curValue: 40,
      score: 15,
      stateScore: 65,
      receivedCount: 0,
    },
    verification: null,
    createdAt: new Date(FIXED_NOW_MS).toISOString(),
    updatedAt: new Date(FIXED_NOW_MS).toISOString(),
    ...overrides,
  };
}

function stateWithAttempts(attempts) {
  return {
    version: DAILY_TASK_ONLY_STATE_VERSION,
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

test("daily-task resolver enables only its exact once tuple; other gates, unknown values and the regular cycle stay rejected", async () => {
  const {
    assertAutoOnlyValueKnown,
    assertRegularGardenCycleAllowed,
    resolveBenefitBoxOnlyAutoLoop,
    resolveCollectionScanAutoLoop,
    resolveDailyTaskOnlyAutoLoop,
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
  assert.deepEqual(resolveDailyTaskOnlyAutoLoop({}), disabled);
  for (const value of ["pearl", "flower-rack", "roadgrow", "roadgrow-scan", "roadgrow-box",
    "roadgrow-box60", "roadgrow-claim", "month-flower-scan", "month-flower-buy",
    "flower-upgrade", "benefit-box", "collection-scan", "dailyTasks", "daily-task-x"]) {
    assert.deepEqual(resolveDailyTaskOnlyAutoLoop({ AUTO_ONLY: value, ACTION: "auto-loop", MAX_CYCLES: "1" }), disabled, value);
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
    resolveBenefitBoxOnlyAutoLoop,
    resolveCollectionScanAutoLoop,
  ]) {
    assert.deepEqual(resolver({ ...ALLOWED_TUPLE }), disabled);
  }
  assert.deepEqual(resolveDailyTaskOnlyAutoLoop({ ...ALLOWED_TUPLE }), {
    requested: true,
    enabled: true,
    reason: "daily-task-only-single-cycle",
  });
  assert.deepEqual(resolveDailyTaskOnlyAutoLoop({ ...ALLOWED_TUPLE, AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "6" }).enabled, true);
  assert.throws(
    () => resolveDailyTaskOnlyAutoLoop({ ...ALLOWED_TUPLE, AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "5" }),
    (error) => error.code === "AUTO_ONLY_DAILY_TASK_UNSAFE",
  );

  const invalidVariants = [
    { ACTION: "loop" },
    { ACTION: "watch" },
    { MAX_CYCLES: "2" },
    { MAX_CYCLES: "0" },
    { MAX_CYCLES: "" },
    { AUTO_DAILY_TASKS: "0" },
    { AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: undefined },
    { AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "" },
    { AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "2999" },
    { AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "abc" },
    { AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: undefined },
    { AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "" },
    { AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "4" },
    { AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "5" },
    { AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "7" },
    { AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "5.5" },
    { AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "abc" },
  ];
  for (const override of invalidVariants) {
    const env = { ...ALLOWED_TUPLE, ...override };
    if (override.AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS === undefined
      && Object.hasOwn(override, "AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS")) {
      delete env.AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS;
    }
    if (override.AUTO_REQUEST_QUEUE_MAX_PER_CYCLE === undefined
      && Object.hasOwn(override, "AUTO_REQUEST_QUEUE_MAX_PER_CYCLE")) {
      delete env.AUTO_REQUEST_QUEUE_MAX_PER_CYCLE;
    }
    assert.throws(() => resolveDailyTaskOnlyAutoLoop(env), (error) => {
      assert.equal(error.code, "AUTO_ONLY_DAILY_TASK_UNSAFE");
      assert.equal(Array.isArray(error.reasons) && error.reasons.length > 0, true);
      return true;
    }, JSON.stringify(override));
  }

  assert.doesNotThrow(() => assertAutoOnlyValueKnown({ AUTO_ONLY: "daily-task" }));
  assert.throws(() => assertAutoOnlyValueKnown({ AUTO_ONLY: "dailyTasks" }), (error) => error.code === "AUTO_ONLY_UNKNOWN");
  assert.throws(() => assertRegularGardenCycleAllowed({ AUTO_ONLY: "daily-task" }),
    (error) => error.code === "AUTO_ONLY_DAILY_TASK_REGULAR_CYCLE_FORBIDDEN");
  assert.doesNotThrow(() => assertRegularGardenCycleAllowed({}));
});

test("blocked ledger shapes never plan or send a daily-task request", async () => {
  const now = FIXED_NOW_MS;
  const blockedCases = [
    ["missing-ledger", makeSync({}, 0), "daily-task-ledger-missing"],
    ["missing-taskMap", dailySync({ taskMap: null }), "daily-task-ledger-incomplete"],
    ["missing-progress", dailySync({ progress: null }), "daily-task-ledger-incomplete"],
    ["missing-recvMap", dailySync({ recvMap: null }), "daily-task-ledger-incomplete"],
    ["stale-day", dailySync({ uTime: "2026-12-24T01:00:00.000Z" }), "daily-task-ledger-stale-or-unknown-day"],
    ["progress-below-target", dailySync({ progress: { 3015: 39 } }), "no-claimable-daily-task"],
    ["already-received", dailySync({ recvMap: { 3015: 1 } }), "no-claimable-daily-task"],
    ["missing-targetCnt", dailySync({ taskMap: { 30150001: {} } }), "no-claimable-daily-task"],
    ["missing-progress-type", dailySync({ progress: {} }), "no-claimable-daily-task"],
    ["raw-status-2", dailySync({ taskMap: { 30150001: { targetCnt: 40, status: 2 } } }), "no-claimable-daily-task"],
    ["raw-status-3", dailySync({ taskMap: { 30150001: { targetCnt: 40, status: 3 } } }), "no-claimable-daily-task"],
    ["unknown-task-type", dailySync({ taskMap: { 99999999: { targetCnt: 1 } }, progress: { 9999: 1 } }), "no-claimable-daily-task"],
  ];
  for (const [name, sync, reason] of blockedCases) {
    const plan = planDailyTaskOnlyClaim(sync, { nowMs: now });
    assert.equal(plan.phase, "blocked", name);
    assert.equal(plan.action, null, name);
    assert.deepEqual(plan.actions, [], name);
    assert.equal(plan.reasons.includes(reason), true, name + ":" + plan.reasons.join(","));
    const calls = [];
    const out = await runDailyTaskOnlyClaim({
      ws: makeRecordingWs(calls),
      gsToken: TEST_TOKEN,
      syncValue: sync,
      nowMs: now,
      log: () => {},
    });
    assert.deepEqual(calls, [], name);
    assert.equal(out.claimRequests, 0, name);
  }

  const disabledPlan = planDailyTaskOnlyClaim(dailySync(), {
    nowMs: now,
    env: { AUTO_DAILY_TASKS: "0" },
  });
  assert.equal(disabledPlan.action, null);
  assert.equal(disabledPlan.reasons.includes("daily-task-setting-disabled"), true);
});

test("only a box is claimable: no task candidate means zero business and no recvBox", async () => {
  const sync = dailySync({ progress: { 3015: 39 }, score: 100, boxes: {} });
  const plan = planDailyTaskOnlyClaim(sync, { nowMs: FIXED_NOW_MS });
  assert.equal(plan.action, null);
  assert.deepEqual(plan.actions, []);
  assert.equal(plan.reasons.includes("no-claimable-daily-task"), true);
  const calls = [];
  const out = await runDailyTaskOnlyClaim({
    ws: makeRecordingWs(calls),
    gsToken: TEST_TOKEN,
    syncValue: sync,
    nowMs: FIXED_NOW_MS,
    log: () => {},
  });
  assert.deepEqual(calls, []);
  assert.equal(out.phase, "blocked");
});

test("exactly one eligible daily task: one recv + one paired lazySync confirms and updates the ledger", async () => {
  await withIsolated(async (outDir) => {
    const settingsPath = configureDailyTaskEnv(outDir);
    const runner = await loadRunner();
    const statePath = resolveDailyTaskOnlyStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    assert.equal(statePath.includes(DAILY_TASK_ONLY_STATE_DIR_NAME), true);
    const calls = [];
    const ws = makeRecordingWs(calls, {
      recv: {},
      lazy: { taskTot: { dly: { recvMap: { 3015: 1 }, score: 80 } } },
    });
    const result = await runner(ws, TEST_TOKEN, dailySync(), {});
    assert.equal(result.phase, "confirmed");
    assert.equal(result.confirmed, true);
    assert.equal(result.candidateId, 30150001);
    assert.equal(result.candidateType, 3015);
    assert.equal(result.claimRequests, 1);
    assert.equal(result.pairedSyncRequests, 1);
    assert.equal(result.taskReceivedAfter, true);
    assert.equal(result.stateScoreAfter, 80);
    assert.equal(result.recvCountAfter, 1);

    assert.deepEqual(calls, [
      { iface: "gs.taskDly.recv", args: { id: 30150001 } },
      { iface: "gs.usr.lazySync", args: {} },
    ]);
    assert.equal(calls.filter((call) => call.iface === "gs.taskDly.recv").length, 1);
    assert.equal(calls.filter((call) => call.iface === "gs.usr.lazySync").length, 1);
    for (const call of calls) {
      assert.equal(DAILY_TASK_ONLY_ALLOWED_IFACES.includes(call.iface), true);
      assert.equal(call.iface === "gs.taskDly.recvBox", false);
      assert.equal(call.iface === "gs.taskDly.enter", false);
    }
    assert.deepEqual(JSON.parse(JSON.stringify(calls[0].args)), { id: 30150001 });

    const state = JSON.parse(fs.readFileSync(statePath, "utf8"));
    assert.equal(state.version, DAILY_TASK_ONLY_STATE_VERSION);
    assert.equal(state.attempts.length, 1);
    assert.equal(state.attempts[0].phase, DAILY_TASK_ONLY_PHASES.CONFIRMED);
    assert.equal(state.attempts[0].iface, DAILY_TASK_ONLY_IFACE);
    assert.deepEqual(state.attempts[0].args, { id: 30150001 });
    assert.equal(state.attempts[0].taskId, 30150001);
    assert.equal(state.attempts[0].taskType, 3015);
    assert.equal(state.attempts[0].verification.confirmed, true);
    assert.equal(state.attempts[0].verification.pairedIface, DAILY_TASK_ONLY_PAIRED_SYNC_IFACE);
    assert.equal(state.attempts[0].verification.taskReceivedAfter, true);
    assert.equal(state.attempts[0].verification.stateScoreAfter, 80);
    assert.equal(state.attempts[0].verification.recvCountAfter, 1);
    assert.deepEqual(Object.keys(state.attempts[0]).sort(), [
      "args", "attemptId", "baseline", "createdAt", "iface", "phase", "taskId",
      "taskType", "updatedAt", "verification",
    ]);
    const rawStateText = fs.readFileSync(statePath, "utf8");
    assert.equal(rawStateText.includes(TEST_TOKEN), false);
    assert.equal(rawStateText.includes("raw-response-sentinel"), false);
    assert.equal(rawStateText.includes("nickname"), false);

    const summary = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8")).summary;
    assert.equal(summary.autoOnly, "daily-task");
  });
});

test("with two eligible tasks the lowest task id is claimed; a second confirmed run claims the remaining one and never repeats", async () => {
  await withIsolated(async (outDir) => {
    configureDailyTaskEnv(outDir);
    const runner = await loadRunner();
    const twoTasks = dailySync({
      taskMap: {
        30150001: { targetCnt: 40 },
        30060001: { targetCnt: 30 },
      },
      progress: { 3015: 40, 3006: 30 },
      recvMap: {},
    });
    const firstCalls = [];
    const first = await runner(
      makeRecordingWs(firstCalls, {
        recv: {},
        lazy: { taskTot: { dly: { recvMap: { 3006: 1 }, score: 80 } } },
      }),
      TEST_TOKEN,
      twoTasks,
      {},
    );
    assert.equal(first.phase, "confirmed");
    assert.equal(first.candidateId, 30060001);
    assert.deepEqual(firstCalls, [
      { iface: "gs.taskDly.recv", args: { id: 30060001 } },
      { iface: "gs.usr.lazySync", args: {} },
    ]);

    const secondCalls = [];
    const second = await runner(
      makeRecordingWs(secondCalls, {
        recv: {},
        lazy: { taskTot: { dly: { recvMap: { 3006: 1, 3015: 1 }, score: 95 } } },
      }),
      TEST_TOKEN,
      first.syncValue,
      {},
    );
    assert.equal(second.phase, "confirmed");
    assert.equal(second.candidateId, 30150001);
    assert.deepEqual(secondCalls, [
      { iface: "gs.taskDly.recv", args: { id: 30150001 } },
      { iface: "gs.usr.lazySync", args: {} },
    ]);

    const thirdCalls = [];
    const third = await runner(
      makeRecordingWs(thirdCalls),
      TEST_TOKEN,
      second.syncValue,
      {},
    );
    assert.deepEqual(thirdCalls, []);
    assert.equal(third.phase, "blocked");
    assert.equal(third.claimRequests, 0);

    const state = JSON.parse(fs.readFileSync(
      resolveDailyTaskOnlyStatePath({ settingsPath: cycleTestSettingsPath(outDir), profileId: TEST_PROFILE_ID }),
      "utf8",
    ));
    assert.equal(state.attempts.length, 2);
    assert.deepEqual(state.attempts.map((attempt) => attempt.args.id), [30060001, 30150001]);
    assert.deepEqual(state.attempts.map((attempt) => attempt.phase), ["confirmed", "confirmed"]);
  });
});

test("pending, in-flight, rejected, delivery-unknown, verification-unknown or corrupt state blocks every later claim untouched", async () => {
  await withIsolated(async (outDir) => {
    const settingsPath = configureDailyTaskEnv(outDir);
    const runner = await loadRunner();
    const statePath = resolveDailyTaskOnlyStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    for (const phase of ["pending", "in-flight", "rejected", "delivery-unknown", "verification-unknown"]) {
      writeState(statePath, stateWithAttempts([attemptRecord(phase)]));
      const before = fs.readFileSync(statePath, "utf8");
      const calls = [];
      const result = await runner(makeRecordingWs(calls), TEST_TOKEN, dailySync(), {});
      assert.deepEqual(calls, [], phase);
      assert.equal(result.phase, "state-blocked", phase);
      assert.equal(result.attemptPhase, phase, phase);
      assert.equal(result.reasons.includes("prior-unresolved-attempt"), true, phase);
      assert.equal(result.claimRequests, 0, phase);
      assert.equal(result.pairedSyncRequests, 0, phase);
      assert.equal(fs.readFileSync(statePath, "utf8"), before, phase);
    }
    const badStates = [
      "{not-json",
      JSON.stringify({ version: 99, profileId: TEST_PROFILE_ID, attempts: [] }),
      JSON.stringify({ version: DAILY_TASK_ONLY_STATE_VERSION, profileId: TEST_PROFILE_ID, attempts: "nope" }),
      JSON.stringify(stateWithAttempts([attemptRecord("in-flight", { iface: "gs.taskDly.recvBox" })])),
      JSON.stringify(stateWithAttempts([attemptRecord("mystery-phase")])),
      JSON.stringify(stateWithAttempts([attemptRecord("in-flight", { args: { id: 30150001, extra: 1 } })])),
      JSON.stringify(stateWithAttempts([attemptRecord("in-flight", { taskId: 30060001 })])),
      JSON.stringify(stateWithAttempts([attemptRecord("in-flight", { baseline: { taskId: 30150001 } })])),
      JSON.stringify(stateWithAttempts([attemptRecord("in-flight", { verification: { pairedIface: "gs.other", confirmed: true } })])),
    ];
    for (const text of badStates) {
      fs.writeFileSync(statePath, text, "utf8");
      const calls = [];
      const result = await runner(makeRecordingWs(calls), TEST_TOKEN, dailySync(), {});
      assert.deepEqual(calls, [], text.slice(0, 30));
      assert.equal(result.phase, "state-blocked");
      assert.equal(result.claimRequests, 0);
    }
  });
});

test("a business rejection stops after one recv, records rejected and never retries", async () => {
  await withIsolated(async (outDir) => {
    configureDailyTaskEnv(outDir);
    const runner = await loadRunner();
    const calls = [];
    const ws = {
      async request(iface) {
        calls.push(iface);
        return { m: { code: 40001, msg: "fixture-rejection" } };
      },
    };
    const result = await runner(ws, TEST_TOKEN, dailySync(), {});
    assert.deepEqual(calls, ["gs.taskDly.recv"]);
    assert.equal(result.phase, "rejected");
    assert.equal(result.claimRequests, 1);
    assert.equal(result.pairedSyncRequests, 0);
    const statePath = resolveDailyTaskOnlyStatePath({
      settingsPath: cycleTestSettingsPath(outDir), profileId: TEST_PROFILE_ID,
    });
    const state = JSON.parse(fs.readFileSync(statePath, "utf8"));
    assert.equal(state.attempts.length, 1);
    assert.equal(state.attempts[0].phase, "rejected");
    assert.equal(state.attempts[0].error.category, "business-rejected");
    assert.equal(fs.readFileSync(statePath, "utf8").includes("fixture-rejection"), false);

    const secondCalls = [];
    const second = await runner(makeRecordingWs(secondCalls), TEST_TOKEN, dailySync(), {});
    assert.deepEqual(secondCalls, []);
    assert.equal(second.phase, "state-blocked");
    assert.equal(second.attemptPhase, "rejected");
  });
});

test("a transport error is recorded as delivery-unknown and never retried", async () => {
  await withIsolated(async (outDir) => {
    configureDailyTaskEnv(outDir);
    const runner = await loadRunner();
    const calls = [];
    const result = await runner(
      makeRecordingWs(calls, { failIface: DAILY_TASK_ONLY_IFACE }),
      TEST_TOKEN,
      dailySync(),
      {},
    );
    assert.deepEqual(calls, [{ iface: "gs.taskDly.recv", args: { id: 30150001 } }]);
    assert.equal(result.phase, "delivery-unknown");
    assert.equal(result.claimRequests, 1);
    assert.equal(result.pairedSyncRequests, 0);
    const statePath = resolveDailyTaskOnlyStatePath({
      settingsPath: cycleTestSettingsPath(outDir), profileId: TEST_PROFILE_ID,
    });
    assert.equal(JSON.parse(fs.readFileSync(statePath, "utf8")).attempts[0].phase, "delivery-unknown");

    const secondCalls = [];
    const second = await runner(makeRecordingWs(secondCalls), TEST_TOKEN, dailySync(), {});
    assert.deepEqual(secondCalls, []);
    assert.equal(second.phase, "state-blocked");
    assert.equal(second.attemptPhase, "delivery-unknown");
  });
});

test("a successful recv with failed or non-confirming paired sync becomes verification-unknown and blocks retry", async () => {
  await withIsolated(async (outDir) => {
    configureDailyTaskEnv(outDir);
    const runner = await loadRunner();
    const statePath = resolveDailyTaskOnlyStatePath({
      settingsPath: cycleTestSettingsPath(outDir), profileId: TEST_PROFILE_ID,
    });
    fs.rmSync(statePath, { force: true });

    const calls = [];
    const failed = await runner(
      makeRecordingWs(calls, { recv: {}, failIface: DAILY_TASK_ONLY_PAIRED_SYNC_IFACE }),
      TEST_TOKEN,
      dailySync(),
      {},
    );
    assert.deepEqual(calls, [
      { iface: "gs.taskDly.recv", args: { id: 30150001 } },
      { iface: "gs.usr.lazySync", args: {} },
    ]);
    assert.equal(failed.phase, "verification-unknown");
    assert.equal(failed.pairedSyncRequests, 1);
    assert.equal(JSON.parse(fs.readFileSync(statePath, "utf8")).attempts[0].phase, "verification-unknown");

    const blockedCalls = [];
    const blocked = await runner(makeRecordingWs(blockedCalls), TEST_TOKEN, dailySync(), {});
    assert.deepEqual(blockedCalls, []);
    assert.equal(blocked.phase, "state-blocked");
    assert.equal(blocked.attemptPhase, "verification-unknown");

    fs.rmSync(statePath, { force: true });
    const unchangedCalls = [];
    const unchanged = await runner(
      makeRecordingWs(unchangedCalls, { recv: {}, lazy: {} }),
      TEST_TOKEN,
      dailySync(),
      {},
    );
    assert.equal(unchanged.phase, "verification-unknown");
    assert.equal(unchanged.confirmed, false);
    assert.equal(unchanged.stateScoreAfter, 65);
    const state = JSON.parse(fs.readFileSync(statePath, "utf8"));
    assert.equal(state.attempts[0].phase, "verification-unknown");
    assert.equal(state.attempts[0].verification.confirmed, false);
  });
});

test("experience guard block is recorded as rejected (no retry, no bypass)", async () => {
  await withIsolated(async (outDir) => {
    configureDailyTaskEnv(outDir);
    const runner = await loadRunner();
    const guardedError = new Error("experience guard blocked");
    guardedError.reason = "experience-action-blocked";
    guardedError.category = "experience-guard";
    guardedError.skipped = true;
    const calls = [];
    const ws = {
      async request(iface) {
        calls.push(iface);
        if (iface === "gs.taskDly.recv") throw guardedError;
        return raw({});
      },
    };
    const result = await runner(ws, TEST_TOKEN, dailySync(), {});
    assert.deepEqual(calls, ["gs.taskDly.recv"]);
    assert.equal(result.phase, "rejected");
    assert.equal(result.errorCategory, "experience-guard-blocked");
    assert.equal(result.pairedSyncRequests, 0);
    const statePath = resolveDailyTaskOnlyStatePath({
      settingsPath: cycleTestSettingsPath(outDir), profileId: TEST_PROFILE_ID,
    });
    const state = JSON.parse(fs.readFileSync(statePath, "utf8"));
    assert.equal(state.attempts[0].phase, "rejected");
    assert.equal(state.attempts[0].error.category, "experience-guard-blocked");
    const secondCalls = [];
    const second = await runner(makeRecordingWs(secondCalls), TEST_TOKEN, dailySync(), {});
    assert.deepEqual(secondCalls, []);
    assert.equal(second.phase, "state-blocked");
  });
});

test("verification is conservative: missing/non-numeric fields stay null and never confirm from defaults", () => {
  const baseline = { taskId: 30150001, taskType: 3015, stateScore: 65, receivedCount: 0 };
  const missingAll = evaluateDailyTaskOnlyVerification(baseline, {});
  assert.equal(missingAll.confirmed, false);
  assert.equal(missingAll.taskReceivedAfter, null);
  assert.equal(missingAll.stateScoreAfter, null);
  assert.equal(missingAll.recvCountAfter, null);

  const missingRecvMap = evaluateDailyTaskOnlyVerification(baseline, {
    taskTot: { dly: { score: 65 } },
  });
  assert.equal(missingRecvMap.confirmed, false);
  assert.equal(missingRecvMap.taskReceivedAfter, null);
  assert.equal(missingRecvMap.recvCountAfter, null);

  const nonNumericScore = evaluateDailyTaskOnlyVerification(
    { ...baseline, stateScore: null },
    { taskTot: { dly: { recvMap: {}, score: "80" } } },
  );
  assert.equal(nonNumericScore.confirmed, false);
  assert.equal(nonNumericScore.stateScoreAfter, null);

  const unchanged = evaluateDailyTaskOnlyVerification(baseline, {
    taskTot: { dly: { recvMap: {}, score: 65 } },
  });
  assert.equal(unchanged.confirmed, false);
  assert.equal(unchanged.taskReceivedAfter, false);
  assert.equal(unchanged.stateScoreAfter, 65);
  assert.equal(unchanged.recvCountAfter, 0);

  const claimed = evaluateDailyTaskOnlyVerification(baseline, {
    taskTot: { dly: { recvMap: { 3015: 1 }, score: 65 } },
  });
  assert.equal(claimed.confirmed, true);
  assert.equal(claimed.taskReceivedAfter, true);

  const scoreUp = evaluateDailyTaskOnlyVerification(baseline, {
    taskTot: { dly: { recvMap: {}, score: 80 } },
  });
  assert.equal(scoreUp.confirmed, true);
  assert.equal(scoreUp.stateScoreAfter, 80);

  const baselineMissing = evaluateDailyTaskOnlyVerification(
    { taskId: 30150001, taskType: 3015, stateScore: null, receivedCount: null },
    { taskTot: { dly: { recvMap: {}, score: 80 } } },
  );
  assert.equal(baselineMissing.confirmed, false);
});

test("plan assertions require exactly one gs.taskDly.recv action with arguments exactly {id:<candidate>}", () => {
  const good = [{ iface: "gs.taskDly.recv", args: { id: 30150001 }, taskId: 30150001 }];
  assert.equal(assertDailyTaskOnlyClaimActions(good, 30150001), good);
  const badActions = [
    null,
    "nope",
    [],
    [...good, ...good],
    [{ iface: "gs.taskDly.recvBox", args: { idx: 0 } }],
    [{ iface: "gs.taskDly.enter", args: {} }],
    [{ iface: "gs.other", args: { id: 30150001 } }],
    [{ iface: "gs.taskDly.recv", args: {} }],
    [{ iface: "gs.taskDly.recv", args: { id: 30150001, extra: 1 } }],
    [{ iface: "gs.taskDly.recv", args: { idx: 0 } }],
    [{ iface: "gs.taskDly.recv", args: { id: "30150001" } }],
    [{ iface: "gs.taskDly.recv", args: { id: 0 } }],
    [{ iface: "gs.taskDly.recv", args: { id: 30060001 } }],
  ];
  for (const actions of badActions) {
    assert.throws(() => assertDailyTaskOnlyClaimActions(actions, 30150001),
      (error) => error.code === "AUTO_ONLY_DAILY_TASK_PLAN_UNSAFE");
  }
  const plan = planDailyTaskOnlyClaim(dailySync(), { nowMs: FIXED_NOW_MS });
  assert.equal(plan.actions.length, DAILY_TASK_ONLY_MAX_CLAIMS_PER_RUN);
  assert.equal(plan.actions[0].iface, DAILY_TASK_ONLY_IFACE);
  assert.deepEqual(plan.actions[0].args, { id: 30150001 });
  assert.equal(plan.actions[0].taskId, 30150001);
  assert.equal(JSON.stringify(plan.actions[0]).includes("recvBox"), false);
});

test("runtime active queue budget: max must be 6 and three slots must remain before any request", async () => {
  const queueTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "auto-only-daily-task-queue-"));
  let stateSeq = 0;
  const freshStatePath = () => path.join(queueTmpDir, "state-" + (++stateSeq) + ".json");
  const makeQueue = ({ minIntervalMs = 3000, maxRequestsPerCycle = 6, simulateGuardSync = false } = {}) => {
    let fakeNow = 0;
    const sent = [];
    const queue = createRequestQueue({
      minIntervalMs,
      maxRequestsPerCycle,
      now: () => fakeNow,
      wait: async (ms) => { fakeNow += ms; },
      send: async (iface, args) => {
        sent.push({ iface, args });
        if (iface === DAILY_TASK_ONLY_IFACE) {
          if (simulateGuardSync) {
            // 经验保护在 recv 成功后自动补 1 条 lazySync（实机首验第 5 条），随后才轮到本门配对 sync。
            await queue.send("gs.usr.lazySync", {}, {});
          }
          return raw({});
        }
        if (iface === DAILY_TASK_ONLY_PAIRED_SYNC_IFACE) {
          return raw({ taskTot: { dly: { recvMap: { 3015: 1 }, score: 80 } } });
        }
        return raw({});
      },
      log: () => {},
    });
    return { queue, sent };
  };
  const startupSends = async (queue, count) => {
    for (let i = 0; i < count; i++) await queue.send("gs.usr.lazySync", {}, {});
  };

  // 实机首验用的 5 名额：运行时 precheck 必须拒绝，零业务且不落 attempt。
  {
    const { queue, sent } = makeQueue({ maxRequestsPerCycle: 5 });
    await startupSends(queue, 3);
    assert.equal(queue.snapshot().cycleSentCount, 3);
    const statePath = freshStatePath();
    const calls = [];
    const out = await runWithRequestQueue(queue, () => runDailyTaskOnlyClaim({
      ws: { async request() { calls.push("ws"); return raw({}); } },
      gsToken: TEST_TOKEN,
      syncValue: dailySync(),
      statePath,
      nowMs: FIXED_NOW_MS,
      log: () => {},
    }));
    assert.equal(out.phase, "queue-budget-blocked");
    assert.equal(out.reasons.includes("request-queue-budget-insufficient"), true);
    assert.deepEqual(calls, []);
    assert.equal(sent.length, 3);
    assert.equal(queue.snapshot().cycleSentCount, 3);
    assert.equal(fs.existsSync(statePath), false);
  }
  // max=6 但启动后已发 4 条（只剩 2 个名额）→ 必须在发送前拒绝且不落 attempt。
  {
    const { queue, sent } = makeQueue({ maxRequestsPerCycle: 6 });
    await startupSends(queue, 4);
    const statePath = freshStatePath();
    const calls = [];
    const out = await runWithRequestQueue(queue, () => runDailyTaskOnlyClaim({
      ws: { async request() { calls.push("ws"); return raw({}); } },
      gsToken: TEST_TOKEN,
      syncValue: dailySync(),
      statePath,
      nowMs: FIXED_NOW_MS,
      log: () => {},
    }));
    assert.equal(out.phase, "queue-budget-blocked");
    assert.equal(out.reasons.includes("request-queue-budget-insufficient"), true);
    assert.deepEqual(calls, []);
    assert.equal(sent.length, 4);
    assert.equal(fs.existsSync(statePath), false);
  }
  // min 只有 1000ms → 运行时也拒绝。
  {
    const { queue, sent } = makeQueue({ minIntervalMs: 1000, maxRequestsPerCycle: 6 });
    const statePath = freshStatePath();
    const calls = [];
    const out = await runWithRequestQueue(queue, () => runDailyTaskOnlyClaim({
      ws: { async request() { calls.push("ws"); return raw({}); } },
      gsToken: TEST_TOKEN,
      syncValue: dailySync(),
      statePath,
      nowMs: FIXED_NOW_MS,
      log: () => {},
    }));
    assert.equal(out.phase, "queue-budget-blocked");
    assert.deepEqual(calls, []);
    assert.equal(sent.length, 0);
    assert.equal(fs.existsSync(statePath), false);
  }
  // max=6 + 启动同步 3 条 → 恰好剩 3 个名额（recv + 保护自动 lazySync + 本门配对 sync）= 放行。
  {
    const { queue, sent } = makeQueue({ maxRequestsPerCycle: 6, simulateGuardSync: true });
    await startupSends(queue, 3);
    assert.equal(queue.snapshot().cycleSentCount, 3);
    const statePath = freshStatePath();
    const out = await runWithRequestQueue(queue, () => runDailyTaskOnlyClaim({
      ws: { async request() { return raw({}); } },
      gsToken: TEST_TOKEN,
      syncValue: dailySync(),
      statePath,
      nowMs: FIXED_NOW_MS,
      log: () => {},
    }));
    assert.equal(out.phase, "confirmed");
    assert.equal(out.claimRequests, 1);
    assert.equal(out.pairedSyncRequests, 1);
    assert.deepEqual(sent.slice(3).map((call) => call.iface), [
      "gs.taskDly.recv", "gs.usr.lazySync", "gs.usr.lazySync",
    ]);
    assert.equal(queue.snapshot().cycleSentCount, 6);
    const state = JSON.parse(fs.readFileSync(statePath, "utf8"));
    assert.equal(state.attempts[0].phase, "confirmed");
    assert.equal(state.attempts[0].verification.confirmed, true);
  }
  fs.rmSync(queueTmpDir, { recursive: true, force: true });
});

test("defaults stay closed and the state path keeps the documented runtime layout", () => {
  const state = createEmptyDailyTaskOnlyState(TEST_PROFILE_ID);
  assert.equal(state.version, DAILY_TASK_ONLY_STATE_VERSION);
  assert.deepEqual(state.attempts, []);
  assert.equal(state.lastObservation, null);
  const statePath = resolveDailyTaskOnlyStatePath({
    settingsPath: "runtime/settings/profile-settings.json",
    profileId: TEST_PROFILE_ID,
  });
  assert.equal(statePath.endsWith(path.join("system", DAILY_TASK_ONLY_STATE_DIR_NAME, TEST_PROFILE_ID + ".json")), true);
  assert.equal(resolveDailyTaskOnlyStatePath({ settingsPath: null, profileId: TEST_PROFILE_ID }), null);
  assert.equal(readDailyTaskOnlyState(null).ok, false);
  const plan = planDailyTaskOnlyClaim(dailySync(), { nowMs: FIXED_NOW_MS });
  assert.equal(plan.action.iface, DAILY_TASK_ONLY_IFACE);
  assert.equal(DAILY_TASK_ONLY_ALLOWED_IFACES.length, 2);
  assert.equal(DAILY_TASK_ONLY_ALLOWED_IFACES.includes("gs.taskDly.recvBox"), false);
  assert.equal(DAILY_TASK_ONLY_ALLOWED_IFACES.includes("gs.taskDly.enter"), false);
});
