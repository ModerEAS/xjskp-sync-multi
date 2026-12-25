// AUTO_ONLY=pearl-daily-free 单次受控领取门聚焦测试（默认关，仅 once）。
// 覆盖：独立 resolver/队列 env/普通轮反向保护/登录前零网络；纯账本零业务；恰好一次
// gs.pearl.recvDailyFree {} + 配对 gs.usr.lazySync；状态机/失败阻断/次日再领；确认只取实际回包；
// 队列余量（含模拟经验保护自动附加 sync）；接口与参数白名单；状态不含原始响应或账号内容。
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  PEARL_DAILY_FREE_ONLY_ALLOWED_IFACES,
  PEARL_DAILY_FREE_ONLY_IFACE,
  PEARL_DAILY_FREE_ONLY_MAX_CLAIMS_PER_RUN,
  PEARL_DAILY_FREE_ONLY_PAIRED_SYNC_IFACE,
  PEARL_DAILY_FREE_ONLY_PHASES,
  PEARL_DAILY_FREE_ONLY_STATE_DIR_NAME,
  PEARL_DAILY_FREE_ONLY_STATE_VERSION,
  assertPearlDailyFreeClaimActions,
  createEmptyPearlDailyFreeState,
  evaluatePearlDailyFreeVerification,
  planPearlDailyFreeClaim,
  readPearlDailyFreeState,
  resolvePearlDailyFreeStatePath,
  runPearlDailyFreeClaim,
} from "./pearl-daily-free-gate.mjs";
import { createRequestQueue, runWithRequestQueue } from "./request-queue.mjs";
import {
  VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
  assignCycleEnv,
  cycleTestSettingsPath,
  makeSync,
  raw,
} from "./fixtures/cycle-test-helpers.mjs";

const FIXED_NOW_MS = new Date(2026, 11, 25, 12, 0, 0).getTime();
const NEXT_DAY_MS = FIXED_NOW_MS + 24 * 60 * 60 * 1000;
const TODAY_ISO = new Date(FIXED_NOW_MS - 60 * 1000).toISOString();
const YESTERDAY_ISO = new Date(FIXED_NOW_MS - 24 * 60 * 60 * 1000).toISOString();
const NEXT_DAY_TODAY_ISO = new Date(NEXT_DAY_MS - 60 * 1000).toISOString();
const TEST_PROFILE_ID = "pearl-daily-free-test";
const TEST_TOKEN = "fixture-token-not-real";
const TEST_PEARL_CONFIG = Object.freeze({
  sourcePath: "fixture:c_pearl",
  hireItemId: 1003,
  dailyFree: [1003, 2],
  places: {},
});
const ALLOWED_TUPLE = {
  AUTO_ONLY: "pearl-daily-free",
  ACTION: "auto-loop",
  MAX_CYCLES: "1",
  AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "3000",
  AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "7",
};
let importSeq = 0;

function localDayKey(ms) {
  const date = new Date(ms);
  return date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
}

function pearlDailySync({
  recvDailyDate = YESTERDAY_ISO,
  bagCount = 80,
  itemId = 1003,
  includeLedger = true,
  includeBag = true,
  placeMap = null,
} = {}) {
  const sync = makeSync({}, 0);
  if (includeBag) sync.$usrTot.data.bag[itemId] = bagCount;
  sync.pearlTot = {};
  if (includeLedger) sync.pearlTot.pearl = { recvDailyDate };
  if (placeMap) sync.pearlTot.placeMap = placeMap;
  return sync;
}

function postPayload({
  recvDailyDate = TODAY_ISO,
  bagCount = 82,
  includeLedger = true,
  includeBag = true,
  marker = "fixture-post-marker",
} = {}) {
  const payload = {};
  if (includeLedger) payload.pearlTot = { pearl: { recvDailyDate } };
  if (includeBag) payload.$usrTot = { data: { bag: { 1003: bagCount } } };
  if (marker) payload.fixtureMarker = marker;
  return payload;
}

function configureEnv(outDir, { env = {}, settings = {} } = {}) {
  const settingsPath = cycleTestSettingsPath(outDir);
  fs.writeFileSync(settingsPath, JSON.stringify({
    ...VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
    experienceGuardThresholdPercent: 0,
    ...settings,
  }), "utf8");
  delete process.env.TEAM_ORDER_STOP_PATH;
  delete process.env.AUTO_ONLY_PEARL_STAGE;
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
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "auto-only-pearl-daily-free-"));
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
  return import("./inspect-garden-dryrun.mjs?auto-only-pearl-daily-free-" + tag + "=" + importSeq);
}

function makeRecordingWs(calls, {
  recvResponse = raw({}),
  post = postPayload(),
  failRecv = null,
  failLazy = null,
  businessReject = false,
} = {}) {
  return {
    async request(iface, args) {
      calls.push({ iface, args: args ? { ...args } : {} });
      if (iface === PEARL_DAILY_FREE_ONLY_IFACE) {
        if (failRecv) throw failRecv;
        if (businessReject) return { m: { code: 40001, msg: "fixture-business-rejection" } };
        return recvResponse;
      }
      if (iface === PEARL_DAILY_FREE_ONLY_PAIRED_SYNC_IFACE) {
        if (failLazy) throw failLazy;
        return raw(post);
      }
      throw new Error("unexpected fixture iface: " + iface);
    },
  };
}

function baselineFixture(overrides = {}) {
  return {
    recvDailyDateMs: Date.parse(YESTERDAY_ISO),
    hireItemId: 1003,
    hireItemCountBefore: 80,
    rewardItemId: 1003,
    rewardItemCountBefore: 80,
    expectedRewardCount: 2,
    ...overrides,
  };
}

function confirmationFixture(confirmed, overrides = {}) {
  return {
    pairedIface: PEARL_DAILY_FREE_ONLY_PAIRED_SYNC_IFACE,
    confirmed,
    canRecvDailyFreeAfter: confirmed ? false : null,
    receivedTodayAfter: confirmed ? true : null,
    recvDailyDateAfterMs: confirmed ? Date.parse(TODAY_ISO) : null,
    rewardItemId: 1003,
    rewardItemCountAfter: confirmed ? 82 : null,
    rewardDelta: confirmed ? 2 : null,
    ...overrides,
  };
}

function attemptRecord(phase, overrides = {}) {
  const base = {
    attemptSeq: 1,
    phase,
    iface: PEARL_DAILY_FREE_ONLY_IFACE,
    args: {},
    dayKey: localDayKey(FIXED_NOW_MS),
    baseline: baselineFixture(),
    verification: null,
    error: null,
    createdAtMs: FIXED_NOW_MS,
    updatedAtMs: FIXED_NOW_MS,
  };
  if (phase === PEARL_DAILY_FREE_ONLY_PHASES.CONFIRMED) {
    base.verification = confirmationFixture(true);
  } else if (phase === PEARL_DAILY_FREE_ONLY_PHASES.VERIFICATION_UNKNOWN) {
    base.verification = confirmationFixture(false);
  } else if (phase === PEARL_DAILY_FREE_ONLY_PHASES.REJECTED) {
    base.error = { category: "business-rejected", code: "40001", stage: "claim" };
  } else if (phase === PEARL_DAILY_FREE_ONLY_PHASES.DELIVERY_UNKNOWN) {
    base.error = { category: "transport-or-unknown", code: null, stage: "claim" };
  }
  return { ...base, ...overrides };
}

function stateWithAttempts(attempts) {
  return {
    version: PEARL_DAILY_FREE_ONLY_STATE_VERSION,
    attempts,
    updatedAtMs: attempts.length ? attempts[attempts.length - 1].updatedAtMs : null,
  };
}

function writeState(statePath, value) {
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, typeof value === "string" ? value : JSON.stringify(value), "utf8");
}

test("resolver accepts only the exact once tuple with explicit queue policy; old pearl and allowlist stay intact", async () => {
  const {
    assertAutoOnlyValueKnown,
    assertRegularGardenCycleAllowed,
    resolvePearlOnlyAutoLoop,
    resolvePearlDailyFreeOnlyAutoLoop,
  } = await import("./automation-settings-readers.mjs");
  const disabled = { requested: false, enabled: false, reason: null };
  const enabled = { requested: true, enabled: true, reason: "pearl-daily-free-only-single-cycle" };
  assert.deepEqual(resolvePearlDailyFreeOnlyAutoLoop({}), disabled);
  for (const AUTO_ONLY of [
    "pearl", "flower-rack", "daily-task", "benefit-box", "pearl-daily", "pearl_daily_free",
    "pearl-daily-free ", "PEARL-DAILY-FREE", "pearl-daily-free-x",
  ]) {
    assert.deepEqual(resolvePearlDailyFreeOnlyAutoLoop({
      AUTO_ONLY, ACTION: "auto-loop", MAX_CYCLES: "1",
      AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "3000", AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "7",
    }), disabled, AUTO_ONLY);
  }
  for (const max of ["7", "8"]) {
    assert.deepEqual(resolvePearlDailyFreeOnlyAutoLoop({
      ...ALLOWED_TUPLE, AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: max,
    }), enabled, max);
  }
  assert.deepEqual(resolvePearlDailyFreeOnlyAutoLoop({
    ...ALLOWED_TUPLE, AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "3001",
  }), enabled);
  for (const patch of [
    { ACTION: "loop", MAX_CYCLES: "1" },
    { ACTION: "watch", MAX_CYCLES: "1" },
    { ACTION: "", MAX_CYCLES: "1" },
    { ACTION: "auto-loop", MAX_CYCLES: "0" },
    { ACTION: "auto-loop", MAX_CYCLES: "2" },
    { ACTION: "auto-loop", MAX_CYCLES: "" },
    { ACTION: "auto-loop", MAX_CYCLES: "1", AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: undefined },
    { ACTION: "auto-loop", MAX_CYCLES: "1", AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "" },
    { ACTION: "auto-loop", MAX_CYCLES: "1", AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "2999" },
    { ACTION: "auto-loop", MAX_CYCLES: "1", AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "3000.5" },
    { ACTION: "auto-loop", MAX_CYCLES: "1", AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "abc" },
    { ACTION: "auto-loop", MAX_CYCLES: "1", AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: undefined },
    { ACTION: "auto-loop", MAX_CYCLES: "1", AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "" },
    { ACTION: "auto-loop", MAX_CYCLES: "1", AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "0" },
    { ACTION: "auto-loop", MAX_CYCLES: "1", AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "5" },
    { ACTION: "auto-loop", MAX_CYCLES: "1", AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "6" },
    { ACTION: "auto-loop", MAX_CYCLES: "1", AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "9" },
    { ACTION: "auto-loop", MAX_CYCLES: "1", AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "7.5" },
    { ACTION: "auto-loop", MAX_CYCLES: "1", AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "Infinity" },
  ]) {
    assert.throws(
      () => resolvePearlDailyFreeOnlyAutoLoop({ ...ALLOWED_TUPLE, ...patch }),
      (error) => error.code === "AUTO_ONLY_PEARL_DAILY_FREE_UNSAFE" && error.reasons.length > 0,
      JSON.stringify(patch),
    );
  }
  assert.doesNotThrow(() => assertAutoOnlyValueKnown({ AUTO_ONLY: "pearl-daily-free" }));
  for (const value of ["pearl_daily_free", "pearl-daily-free ", "PEARL-DAILY-FREE", "pearl-daily-free-x"]) {
    assert.throws(() => assertAutoOnlyValueKnown({ AUTO_ONLY: value }), (error) => error.code === "AUTO_ONLY_UNKNOWN");
  }
  assert.doesNotThrow(() => assertRegularGardenCycleAllowed({}));
  assert.throws(
    () => assertRegularGardenCycleAllowed({ AUTO_ONLY: "pearl-daily-free" }),
    (error) => error.code === "AUTO_ONLY_PEARL_DAILY_FREE_REGULAR_CYCLE_FORBIDDEN",
  );
  const oldBase = { AUTO_ONLY: "pearl", ACTION: "auto-loop", MAX_CYCLES: "1" };
  assert.deepEqual(resolvePearlOnlyAutoLoop(oldBase), {
    requested: true, enabled: true, reason: "pearl-only-single-cycle",
  });
  assert.deepEqual(resolvePearlOnlyAutoLoop({ ...oldBase, AUTO_ONLY_PEARL_STAGE: "recv-only" }), {
    requested: true, enabled: true, reason: "pearl-only-single-cycle", stage: "recv-only",
  });
  assert.deepEqual(resolvePearlOnlyAutoLoop({ ...ALLOWED_TUPLE }), disabled);
});

test("unknown mode, non-once and missing/invalid queue env reject before login with zero network; regular cycle is forbidden", async () => {
  await withIsolated(async (outDir) => {
    configureEnv(outDir);
    const mod = await loadMainModule("main-preflight");
    const oldFetch = globalThis.fetch;
    let fetchCalls = 0;
    globalThis.fetch = async () => {
      fetchCalls += 1;
      throw new Error("fixture network must not be reached");
    };
    try {
      const rejectCases = [
        [{ AUTO_ONLY: "pearl-daily-fre" }, "AUTO_ONLY_UNKNOWN"],
        [{ ACTION: "loop", MAX_CYCLES: "1" }, "AUTO_ONLY_PEARL_DAILY_FREE_UNSAFE"],
        [{ ACTION: "auto-loop", MAX_CYCLES: "2" }, "AUTO_ONLY_PEARL_DAILY_FREE_UNSAFE"],
        [{ AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: undefined }, "AUTO_ONLY_PEARL_DAILY_FREE_UNSAFE"],
        [{ AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "6" }, "AUTO_ONLY_PEARL_DAILY_FREE_UNSAFE"],
        [{ AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "2999" }, "AUTO_ONLY_PEARL_DAILY_FREE_UNSAFE"],
        [{ AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "abc" }, "AUTO_ONLY_PEARL_DAILY_FREE_UNSAFE"],
      ];
      for (const [patch, code] of rejectCases) {
        configureEnv(outDir, { env: patch });
        await assert.rejects(
          () => mod.runAutomationSession({}),
          (error) => error.code === code,
          JSON.stringify(patch),
        );
      }
      assert.equal(fetchCalls, 0);
    } finally {
      globalThis.fetch = oldFetch;
    }
    configureEnv(outDir);
    const cycleRequests = [];
    await assert.rejects(
      () => mod.runGardenCycle({
        async request(iface) {
          cycleRequests.push(iface);
          throw new Error("unexpected cycle request");
        },
      }, TEST_TOKEN, pearlDailySync(), 1),
      (error) => error.code === "AUTO_ONLY_PEARL_DAILY_FREE_REGULAR_CYCLE_FORBIDDEN",
    );
    assert.deepEqual(cycleRequests, []);
  });
});

test("missing, unknown, unavailable or already-received ledgers produce no plan and zero requests/state", async () => {
  await withIsolated(async (outDir) => {
    configureEnv(outDir);
    const settingsPath = cycleTestSettingsPath(outDir);
    const statePath = resolvePearlDailyFreeStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    const runner = await loadMainModule("ledger-zero");
    const blocked = [
      ["missing sync", null, "pearl-daily-free-ledger-missing"],
      ["missing ledger but placeMap exists", (() => {
        const sync = makeSync({}, 0);
        sync.pearlTot = { placeMap: { 1: { canRecvNum: 3 } } };
        return sync;
      })(), "pearl-daily-free-ledger-missing"],
      ["missing date", pearlDailySync({ recvDailyDate: null }), "pearl-daily-free-ledger-date-unknown"],
      ["empty date", pearlDailySync({ recvDailyDate: "" }), "pearl-daily-free-ledger-date-unknown"],
      ["invalid date", pearlDailySync({ recvDailyDate: "fixture-not-a-date" }), "pearl-daily-free-ledger-date-unknown"],
      ["numeric date sentinel 0", pearlDailySync({ recvDailyDate: 0 }), "pearl-daily-free-ledger-date-unknown"],
      ["already received today (canRecvDailyFree=false)", pearlDailySync({ recvDailyDate: TODAY_ISO }), "pearl-daily-free-already-received-today"],
    ];
    for (const [name, sync, reason] of blocked) {
      const plan = planPearlDailyFreeClaim(sync, { nowMs: FIXED_NOW_MS, pearlConfig: TEST_PEARL_CONFIG });
      assert.equal(plan.phase, "plan-blocked", name);
      assert.deepEqual(plan.actions, [], name);
      assert.equal(plan.reasons.includes(reason), true, name);
      const calls = [];
      const result = await runner.runPearlDailyFreeOnlyAutoLoop(
        makeRecordingWs(calls), TEST_TOKEN, sync, { pearlConfig: TEST_PEARL_CONFIG },
      );
      assert.deepEqual(calls, [], name);
      assert.equal(result.phase, "plan-blocked", name);
      assert.equal(result.claimRequests, 0, name);
      assert.equal(result.pairedSyncRequests, 0, name);
      assert.equal(fs.existsSync(statePath), false, name);
    }
  });
});

test("one eligible server ledger sends exactly one recvDailyFree{} + one paired lazySync, confirms the +2 bag delta, and persists only whitelisted values", async () => {
  await withIsolated(async (outDir) => {
    const settingsPath = configureEnv(outDir);
    const mod = await loadMainModule("primary-success");
    const statePath = resolvePearlDailyFreeStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    assert.equal(path.basename(statePath), TEST_PROFILE_ID + ".json");
    assert.equal(path.basename(path.dirname(statePath)), PEARL_DAILY_FREE_ONLY_STATE_DIR_NAME);
    assert.equal(statePath.split(path.sep).includes("system"), true);
    const calls = [];
    const ws = makeRecordingWs(calls, { post: postPayload({ marker: "raw-fixture-secret-marker" }) });
    const result = await mod.runPearlDailyFreeOnlyAutoLoop(
      ws, TEST_TOKEN, pearlDailySync(), { pearlConfig: TEST_PEARL_CONFIG },
    );
    assert.deepEqual(calls, [
      { iface: "gs.pearl.recvDailyFree", args: {} },
      { iface: "gs.usr.lazySync", args: {} },
    ]);
    assert.equal(PEARL_DAILY_FREE_ONLY_ALLOWED_IFACES.includes("gs.pearl.recvDailyFree"), true);
    assert.equal(PEARL_DAILY_FREE_ONLY_ALLOWED_IFACES.includes("gs.usr.lazySync"), true);
    assert.equal(PEARL_DAILY_FREE_ONLY_ALLOWED_IFACES.length, 2);
    assert.equal(PEARL_DAILY_FREE_ONLY_MAX_CLAIMS_PER_RUN, 1);
    assert.equal(calls.some((call) => call.iface === "gs.pearlPlace.recvOneKey"), false);
    assert.equal(calls.some((call) => call.iface === "gs.pearl.refresh"), false);
    assert.equal(result.phase, "confirmed");
    assert.equal(result.autoOnly, "pearl-daily-free");
    assert.equal(result.confirmed, true);
    assert.equal(result.claimRequests, 1);
    assert.equal(result.pairedSyncRequests, 1);
    assert.equal(result.canRecvDailyFreeAfter, false);
    assert.equal(result.receivedTodayAfter, true);
    assert.equal(result.recvDailyDateAfterMs, Date.parse(TODAY_ISO));
    assert.equal(result.rewardItemId, 1003);
    assert.equal(result.rewardItemCountBefore, 80);
    assert.equal(result.rewardItemCountAfter, 82);
    assert.equal(result.rewardDelta, 2);
    assert.equal(result.syncValue.$usrTot.data.bag[1003], 82);
    assert.equal(result.syncValue.pearlTot.pearl.recvDailyDate, TODAY_ISO);

    const stateText = fs.readFileSync(statePath, "utf8");
    const state = JSON.parse(stateText);
    assert.deepEqual(Object.keys(state), ["version", "attempts", "updatedAtMs"]);
    assert.equal(state.version, 1);
    assert.equal(state.attempts.length, 1);
    assert.equal(state.attempts[0].attemptSeq, 1);
    assert.equal(state.attempts[0].phase, "confirmed");
    assert.equal(state.attempts[0].iface, "gs.pearl.recvDailyFree");
    assert.deepEqual(state.attempts[0].args, {});
    assert.deepEqual(state.attempts[0].baseline, {
      recvDailyDateMs: Date.parse(YESTERDAY_ISO),
      hireItemId: 1003,
      hireItemCountBefore: 80,
      rewardItemId: 1003,
      rewardItemCountBefore: 80,
      expectedRewardCount: 2,
    });
    assert.equal(state.attempts[0].verification.confirmed, true);
    assert.equal(state.attempts[0].verification.receivedTodayAfter, true);
    assert.equal(state.attempts[0].verification.rewardDelta, 2);
    for (const forbidden of [
      TEST_TOKEN, TEST_PROFILE_ID, "raw-fixture-secret-marker", "fixture-post-marker",
      YESTERDAY_ISO, TODAY_ISO, "pearlTot", "$usrTot", "profileId", "statePath",
    ]) {
      assert.equal(stateText.includes(forbidden), false, forbidden);
    }
    const loaded = readPearlDailyFreeState(statePath);
    assert.equal(loaded.ok, true);
    assert.equal(loaded.state.attempts[0].phase, "confirmed");
  });
});

test("pending then in-flight are on disk before the business request; pending/in-flight write failures send nothing and leave a blocking state", async () => {
  await withIsolated(async (outDir) => {
    configureEnv(outDir);
    const statePath = path.join(outDir, "write-order.json");
    const originalRename = fs.renameSync;
    const persistedPhases = [];
    const phasesDuringBusinessRequest = [];
    fs.renameSync = function (from, to) {
      if (path.resolve(String(to)) === path.resolve(statePath)) {
        const snapshot = JSON.parse(fs.readFileSync(String(from), "utf8"));
        persistedPhases.push(snapshot.attempts.at(-1).phase);
      }
      return originalRename(from, to);
    };
    try {
      const result = await runPearlDailyFreeClaim({
        ws: {
          async request(iface) {
            if (iface === PEARL_DAILY_FREE_ONLY_IFACE) {
              phasesDuringBusinessRequest.push(
                JSON.parse(fs.readFileSync(statePath, "utf8")).attempts.at(-1).phase,
              );
              return raw({});
            }
            if (iface === PEARL_DAILY_FREE_ONLY_PAIRED_SYNC_IFACE) return raw(postPayload());
            throw new Error("unexpected fixture iface");
          },
        },
        gsToken: TEST_TOKEN,
        syncValue: pearlDailySync(),
        statePath,
        nowMs: FIXED_NOW_MS,
        pearlConfig: TEST_PEARL_CONFIG,
        log: () => {},
      });
      assert.equal(result.phase, "confirmed");
      assert.deepEqual(persistedPhases, ["pending", "in-flight", "confirmed"]);
      assert.deepEqual(phasesDuringBusinessRequest, ["in-flight"]);
    } finally {
      fs.renameSync = originalRename;
    }

    const firstFailurePath = path.join(outDir, "pending-write-failure.json");
    const firstCalls = [];
    let firstAttemptedWrites = 0;
    fs.renameSync = function (from, to) {
      if (path.resolve(String(to)) === path.resolve(firstFailurePath)) {
        firstAttemptedWrites += 1;
        throw new Error("fixture pending write failed");
      }
      return originalRename(from, to);
    };
    try {
      const result = await runPearlDailyFreeClaim({
        ws: makeRecordingWs(firstCalls), gsToken: TEST_TOKEN, syncValue: pearlDailySync(),
        statePath: firstFailurePath, nowMs: FIXED_NOW_MS, pearlConfig: TEST_PEARL_CONFIG, log: () => {},
      });
      assert.equal(result.phase, "state-write-failed");
      assert.equal(result.claimRequests, 0);
      assert.equal(result.statePersisted, false);
      assert.deepEqual(firstCalls, []);
      assert.equal(firstAttemptedWrites, 1);
      assert.equal(fs.existsSync(firstFailurePath), false);
    } finally {
      fs.renameSync = originalRename;
    }

    const secondFailurePath = path.join(outDir, "inflight-write-failure.json");
    const secondCalls = [];
    let secondWrites = 0;
    fs.renameSync = function (from, to) {
      if (path.resolve(String(to)) === path.resolve(secondFailurePath)) {
        secondWrites += 1;
        if (secondWrites === 2) throw new Error("fixture in-flight write failed");
      }
      return originalRename(from, to);
    };
    try {
      const result = await runPearlDailyFreeClaim({
        ws: makeRecordingWs(secondCalls), gsToken: TEST_TOKEN, syncValue: pearlDailySync(),
        statePath: secondFailurePath, nowMs: FIXED_NOW_MS, pearlConfig: TEST_PEARL_CONFIG, log: () => {},
      });
      assert.equal(result.phase, "state-write-failed");
      assert.equal(result.claimRequests, 0);
      assert.equal(result.statePersisted, false);
      assert.deepEqual(secondCalls, []);
      assert.equal(secondWrites, 2);
      assert.equal(readPearlDailyFreeState(secondFailurePath).state.attempts[0].phase, "pending");
    } finally {
      fs.renameSync = originalRename;
    }
    const retryCalls = [];
    const retry = await runPearlDailyFreeClaim({
      ws: makeRecordingWs(retryCalls), gsToken: TEST_TOKEN, syncValue: pearlDailySync(),
      statePath: secondFailurePath, nowMs: FIXED_NOW_MS, pearlConfig: TEST_PEARL_CONFIG, log: () => {},
    });
    assert.deepEqual(retryCalls, []);
    assert.equal(retry.phase, "state-blocked");
    assert.equal(retry.attemptPhase, "pending");
  });
});

test("confirmation uses the complete merged refresh when the paired lazySync raw payload is only a partial delta or completely lacks ledger fields", async () => {
  await withIsolated(async (outDir) => {
    configureEnv(outDir);
    const baseline = planPearlDailyFreeClaim(pearlDailySync(), {
      nowMs: FIXED_NOW_MS, pearlConfig: TEST_PEARL_CONFIG,
    }).baseline;
    const scenarios = [
      ["partial-delta-only", {
        // 配对懒同步只带背包增量；今日已领账本更新来自业务回包，须由完整 merged/refreshed 合并。
        recvResponse: raw({ pearlTot: { pearl: { recvDailyDate: TODAY_ISO } } }),
        pairedRawPayload: { $other: { ms: FIXED_NOW_MS }, itemAddChg: { itemMap: { 1003: 2 } } },
      }],
      ["empty-raw-payload", {
        recvResponse: raw({
          $usrTot: { data: { bag: { 1003: 82 } } },
          pearlTot: { pearl: { recvDailyDate: TODAY_ISO } },
        }),
        pairedRawPayload: {},
      }],
    ];
    for (const [name, { recvResponse, pairedRawPayload }] of scenarios) {
      // 原始 lazySync 增量本身不足以确认；真实可核验账本在完整 merged/refreshed 中。
      const rawOnly = evaluatePearlDailyFreeVerification(baseline, pairedRawPayload, {
        nowMs: FIXED_NOW_MS, pearlConfig: TEST_PEARL_CONFIG,
      });
      assert.equal(rawOnly.confirmed, false, name);
      assert.equal(rawOnly.canRecvDailyFreeAfter, null, name);
      assert.equal(rawOnly.receivedTodayAfter, null, name);
      assert.equal(rawOnly.rewardItemCountAfter, null, name);

      const statePath = path.join(outDir, "merged-refresh-" + name + ".json");
      const calls = [];
      const result = await runPearlDailyFreeClaim({
        ws: makeRecordingWs(calls, { recvResponse, post: pairedRawPayload }),
        gsToken: TEST_TOKEN,
        syncValue: pearlDailySync(),
        statePath,
        nowMs: FIXED_NOW_MS,
        pearlConfig: TEST_PEARL_CONFIG,
        log: () => {},
      });
      assert.deepEqual(calls.map((call) => call.iface), [
        "gs.pearl.recvDailyFree", "gs.usr.lazySync",
      ], name);
      assert.equal(result.phase, "confirmed", name);
      assert.equal(result.confirmed, true, name);
      assert.equal(result.canRecvDailyFreeAfter, false, name);
      assert.equal(result.receivedTodayAfter, true, name);
      assert.equal(result.recvDailyDateAfterMs, Date.parse(TODAY_ISO), name);
      assert.equal(result.rewardItemId, 1003, name);
      assert.equal(result.rewardItemCountAfter, 82, name);
      assert.equal(result.rewardDelta, 2, name);
      assert.equal(result.syncValue.$usrTot.data.bag[1003], 82, name);
      assert.equal(result.syncValue.pearlTot.pearl.recvDailyDate, TODAY_ISO, name);
      const state = readPearlDailyFreeState(statePath).state;
      assert.equal(state.attempts[0].phase, "confirmed", name);
      assert.equal(state.attempts[0].verification.confirmed, true, name);
      assert.equal(state.attempts[0].verification.canRecvDailyFreeAfter, false, name);
      assert.equal(state.attempts[0].verification.receivedTodayAfter, true, name);
      assert.equal(state.attempts[0].verification.recvDailyDateAfterMs, Date.parse(TODAY_ISO), name);
      assert.equal(state.attempts[0].verification.rewardItemId, 1003, name);
      assert.equal(state.attempts[0].verification.rewardItemCountAfter, 82, name);
      assert.equal(state.attempts[0].verification.rewardDelta, 2, name);
    }
  });
});


test("verification uses explicit fields in a complete refreshed snapshot: date-today or configured reward delta can confirm; missing snapshot stays unknown; reward id/count are not hardcoded", () => {
  const plan = planPearlDailyFreeClaim(pearlDailySync({ bagCount: 10, itemId: 9003 }), {
    nowMs: FIXED_NOW_MS,
    pearlConfig: { ...TEST_PEARL_CONFIG, hireItemId: 9001, dailyFree: [9003, 3] },
  });
  assert.equal(plan.actions.length, 1);
  assert.equal(plan.baseline.rewardItemId, 9003);
  assert.equal(plan.baseline.expectedRewardCount, 3);
  const dynamicConfig = { ...TEST_PEARL_CONFIG, hireItemId: 9001, dailyFree: [9003, 3] };
  const byDelta = evaluatePearlDailyFreeVerification(
    plan.baseline,
    { $usrTot: { data: { bag: { 9003: 13 } } } },
    { nowMs: FIXED_NOW_MS, pearlConfig: dynamicConfig },
  );
  assert.equal(byDelta.confirmed, true);
  assert.equal(byDelta.receivedTodayAfter, null);
  assert.equal(byDelta.rewardItemId, 9003);
  assert.equal(byDelta.rewardItemCountAfter, 13);
  assert.equal(byDelta.rewardDelta, 3);

  const baseline = planPearlDailyFreeClaim(pearlDailySync(), {
    nowMs: FIXED_NOW_MS, pearlConfig: TEST_PEARL_CONFIG,
  }).baseline;
  const byToday = evaluatePearlDailyFreeVerification(
    baseline,
    { pearlTot: { pearl: { recvDailyDate: TODAY_ISO } } },
    { nowMs: FIXED_NOW_MS, pearlConfig: TEST_PEARL_CONFIG },
  );
  assert.equal(byToday.confirmed, true);
  assert.equal(byToday.receivedTodayAfter, true);
  assert.equal(byToday.canRecvDailyFreeAfter, false);
  assert.equal(byToday.rewardItemCountAfter, null);
  assert.equal(byToday.rewardDelta, null);

  const missing = evaluatePearlDailyFreeVerification(
    baseline,
    {},
    { nowMs: FIXED_NOW_MS, pearlConfig: TEST_PEARL_CONFIG },
  );
  assert.equal(missing.confirmed, false);
  assert.equal(missing.canRecvDailyFreeAfter, null);
  assert.equal(missing.receivedTodayAfter, null);
  assert.equal(missing.recvDailyDateAfterMs, null);
  assert.equal(missing.rewardItemCountAfter, null);
  assert.equal(missing.rewardDelta, null);
});

test("paired-sync failure or missing/unchanged/non-confirming post-sync payload becomes verification-unknown and blocks retry", async () => {
  await withIsolated(async (outDir) => {
    configureEnv(outDir);
    const freshPath = (name) => path.join(outDir, "verification-" + name + ".json");
    const scenarios = [
      ["sync-failure", { failLazy: new Error("fixture lazy transport message") }, "paired-sync-failed", "transport-or-unknown"],
      ["unchanged", { post: postPayload({ recvDailyDate: YESTERDAY_ISO, bagCount: 80 }) }, "ledger-not-confirmed"],
      ["empty-paired-delta-keeps-pre-ledger", { post: {} }, "ledger-not-confirmed"],
      ["missing-reward-count", { post: { pearlTot: { pearl: { recvDailyDate: YESTERDAY_ISO } }, $usrTot: { data: { bag: {} } } } }, "ledger-not-confirmed"],
      ["invalid-post-date-same-count", { post: { pearlTot: { pearl: { recvDailyDate: "fixture-not-date" } }, $usrTot: { data: { bag: { 1003: 80 } } } } }, "ledger-not-confirmed"],
      ["only-plus-one", { post: postPayload({ recvDailyDate: YESTERDAY_ISO, bagCount: 81 }) }, "ledger-not-confirmed"],
    ];
    for (const [name, wsOptions, reason] of scenarios) {
      const statePath = freshPath(name);
      const calls = [];
      const result = await runPearlDailyFreeClaim({
        ws: makeRecordingWs(calls, wsOptions),
        gsToken: TEST_TOKEN,
        syncValue: pearlDailySync(),
        statePath,
        nowMs: FIXED_NOW_MS,
        pearlConfig: TEST_PEARL_CONFIG,
        log: () => {},
      });
      assert.deepEqual(calls.map((call) => call.iface), [
        "gs.pearl.recvDailyFree", "gs.usr.lazySync",
      ], name);
      assert.equal(result.phase, "verification-unknown", name);
      assert.equal(result.confirmed, false, name);
      assert.equal(result.claimRequests, 1, name);
      assert.equal(result.pairedSyncRequests, 1, name);
      assert.equal(result.reasons.includes(reason), true, name);
      const state = readPearlDailyFreeState(statePath);
      assert.equal(state.ok, true, name);
      assert.equal(state.state.attempts[0].phase, "verification-unknown", name);
      assert.equal(state.state.attempts[0].verification.confirmed, false, name);
      if (name === "sync-failure") {
        assert.equal(state.state.attempts[0].error.stage, "paired-sync", name);
        assert.equal(fs.readFileSync(statePath, "utf8").includes("fixture lazy transport message"), false);
      }
      if (name === "empty-paired-delta-keeps-pre-ledger") {
        // 完整 refreshed 仍忠实反映发前未变账本：非 null，但也不满足任何确认条件。
        assert.equal(state.state.attempts[0].verification.rewardItemCountAfter, 80, name);
        assert.equal(state.state.attempts[0].verification.rewardDelta, 0, name);
        assert.equal(state.state.attempts[0].verification.canRecvDailyFreeAfter, true, name);
        assert.equal(state.state.attempts[0].verification.receivedTodayAfter, false, name);
      }
      const secondCalls = [];
      const second = await runPearlDailyFreeClaim({
        ws: makeRecordingWs(secondCalls), gsToken: TEST_TOKEN,
        syncValue: pearlDailySync(), statePath, nowMs: FIXED_NOW_MS,
        pearlConfig: TEST_PEARL_CONFIG, log: () => {},
      });
      assert.deepEqual(secondCalls, [], name);
      assert.equal(second.phase, "state-blocked", name);
      assert.equal(second.attemptPhase, "verification-unknown", name);
    }
  });
});

test("business rejection, experience guard block and transport failure stop with the right terminal state and never retry", async () => {
  await withIsolated(async (outDir) => {
    configureEnv(outDir);
    const run = (statePath, ws) => runPearlDailyFreeClaim({
      ws, gsToken: TEST_TOKEN, syncValue: pearlDailySync(), statePath,
      nowMs: FIXED_NOW_MS, pearlConfig: TEST_PEARL_CONFIG, log: () => {},
    });

    const rejectionPath = path.join(outDir, "business-rejected.json");
    const rejectionCalls = [];
    const rejected = await run(rejectionPath, makeRecordingWs(rejectionCalls, { businessReject: true }));
    assert.deepEqual(rejectionCalls.map((call) => call.iface), ["gs.pearl.recvDailyFree"]);
    assert.equal(rejected.phase, "rejected");
    assert.equal(rejected.pairedSyncRequests, 0);
    assert.equal(rejected.errorCategory, "business-rejected");
    const rejectionText = fs.readFileSync(rejectionPath, "utf8");
    assert.equal(rejectionText.includes("fixture-business-rejection"), false);
    assert.equal(JSON.parse(rejectionText).attempts[0].error.code, "40001");
    const rejectedCalls2 = [];
    const rejected2 = await run(rejectionPath, makeRecordingWs(rejectedCalls2));
    assert.deepEqual(rejectedCalls2, []);
    assert.equal(rejected2.phase, "state-blocked");
    assert.equal(rejected2.attemptPhase, "rejected");

    const guardPath = path.join(outDir, "guard-rejected.json");
    const guardError = new Error("fixture guard text");
    guardError.reason = "experience-action-blocked";
    guardError.category = "experience-guard";
    guardError.skipped = true;
    const guardCalls = [];
    const guarded = await run(guardPath, makeRecordingWs(guardCalls, { failRecv: guardError }));
    assert.equal(guarded.phase, "rejected");
    assert.equal(guarded.errorCategory, "experience-guard-blocked");
    assert.equal(JSON.parse(fs.readFileSync(guardPath, "utf8")).attempts[0].error.category, "experience-guard-blocked");

    const transportPath = path.join(outDir, "delivery-unknown.json");
    const transportCalls = [];
    const unknown = await run(
      transportPath,
      makeRecordingWs(transportCalls, { failRecv: new Error("fixture socket reset raw message") }),
    );
    assert.equal(unknown.phase, "delivery-unknown");
    assert.equal(unknown.confirmed, false);
    assert.equal(unknown.errorCategory, "transport-or-unknown");
    assert.deepEqual(transportCalls.map((call) => call.iface), ["gs.pearl.recvDailyFree"]);
    assert.equal(unknown.pairedSyncRequests, 0);
    const transportText = fs.readFileSync(transportPath, "utf8");
    assert.equal(transportText.includes("fixture socket reset raw message"), false);
    assert.equal(JSON.parse(transportText).attempts[0].phase, "delivery-unknown");
    const transportCalls2 = [];
    const unknown2 = await run(transportPath, makeRecordingWs(transportCalls2));
    assert.deepEqual(transportCalls2, []);
    assert.equal(unknown2.phase, "state-blocked");
    assert.equal(unknown2.attemptPhase, "delivery-unknown");
  });
});

test("every unresolved phase and every corrupt or unsupported state blocks with zero requests and no rewrite", async () => {
  await withIsolated(async (outDir) => {
    configureEnv(outDir);
    for (const phase of ["pending", "in-flight", "rejected", "delivery-unknown", "verification-unknown"]) {
      const statePath = path.join(outDir, "blocked-" + phase + ".json");
      writeState(statePath, stateWithAttempts([attemptRecord(phase)]));
      const before = fs.readFileSync(statePath, "utf8");
      const calls = [];
      const result = await runPearlDailyFreeClaim({
        ws: makeRecordingWs(calls), gsToken: TEST_TOKEN, syncValue: pearlDailySync(),
        statePath, nowMs: FIXED_NOW_MS, pearlConfig: TEST_PEARL_CONFIG, log: () => {},
      });
      assert.deepEqual(calls, [], phase);
      assert.equal(result.phase, "state-blocked", phase);
      assert.equal(result.attemptPhase, phase, phase);
      assert.equal(result.claimRequests, 0, phase);
      assert.equal(fs.readFileSync(statePath, "utf8"), before, phase);
    }
    const corruptCases = [
      ["invalid-json", "{not-json"],
      ["wrong-version", JSON.stringify({ ...stateWithAttempts([]), version: 999 })],
      ["attempts-not-array", JSON.stringify({ version: 1, attempts: {}, updatedAtMs: null })],
      ["extra-profile-field", JSON.stringify({ ...stateWithAttempts([]), profileId: "leak" })],
      ["unknown-phase", JSON.stringify(stateWithAttempts([attemptRecord("pending", { phase: "weird" })]))],
      ["bad-iface", JSON.stringify(stateWithAttempts([attemptRecord("pending", { iface: "gs.pearl.refresh" })]))],
      ["bad-args", JSON.stringify(stateWithAttempts([attemptRecord("pending", { args: { count: 1 } })]))],
      ["bad-verification", JSON.stringify(stateWithAttempts([attemptRecord("confirmed", {
        verification: confirmationFixture(false),
      })]))],
    ];
    for (const [name, text] of corruptCases) {
      const statePath = path.join(outDir, "corrupt-" + name + ".json");
      writeState(statePath, text);
      const before = fs.readFileSync(statePath, "utf8");
      const calls = [];
      const result = await runPearlDailyFreeClaim({
        ws: makeRecordingWs(calls), gsToken: TEST_TOKEN, syncValue: pearlDailySync(),
        statePath, nowMs: FIXED_NOW_MS, pearlConfig: TEST_PEARL_CONFIG, log: () => {},
      });
      assert.deepEqual(calls, [], name);
      assert.equal(result.phase, "state-blocked", name);
      assert.equal(result.claimRequests, 0, name);
      assert.equal(result.attemptPhase, null, name);
      assert.equal(fs.readFileSync(statePath, "utf8"), before, name);
      const read = readPearlDailyFreeState(statePath);
      assert.equal(read.ok, false, name);
    }
  });
});

test("confirmed blocks a second same-day run even with stale ledger, then allows exactly one claim on the next natural day", async () => {
  await withIsolated(async (outDir) => {
    configureEnv(outDir);
    const statePath = path.join(outDir, "next-day.json");
    const firstCalls = [];
    const first = await runPearlDailyFreeClaim({
      ws: makeRecordingWs(firstCalls, { post: postPayload() }),
      gsToken: TEST_TOKEN, syncValue: pearlDailySync(), statePath,
      nowMs: FIXED_NOW_MS, pearlConfig: TEST_PEARL_CONFIG, log: () => {},
    });
    assert.equal(first.phase, "confirmed");
    assert.equal(firstCalls.length, 2);

    const sameDayCalls = [];
    const sameDay = await runPearlDailyFreeClaim({
      ws: makeRecordingWs(sameDayCalls), gsToken: TEST_TOKEN,
      syncValue: pearlDailySync({ recvDailyDate: YESTERDAY_ISO, bagCount: 80 }),
      statePath, nowMs: FIXED_NOW_MS, pearlConfig: TEST_PEARL_CONFIG, log: () => {},
    });
    assert.deepEqual(sameDayCalls, []);
    assert.equal(sameDay.phase, "already-confirmed-today");
    assert.equal(sameDay.claimRequests, 0);
    assert.equal(readPearlDailyFreeState(statePath).state.attempts.length, 1);

    const nextDayCalls = [];
    const nextDay = await runPearlDailyFreeClaim({
      ws: makeRecordingWs(nextDayCalls, {
        post: {
          pearlTot: { pearl: { recvDailyDate: NEXT_DAY_TODAY_ISO } },
          $usrTot: { data: { bag: { 1003: 84 } } },
        },
      }),
      gsToken: TEST_TOKEN,
      syncValue: pearlDailySync({ recvDailyDate: TODAY_ISO, bagCount: 82 }),
      statePath, nowMs: NEXT_DAY_MS, pearlConfig: TEST_PEARL_CONFIG, log: () => {},
    });
    assert.deepEqual(nextDayCalls.map((call) => call.iface), [
      "gs.pearl.recvDailyFree", "gs.usr.lazySync",
    ]);
    assert.equal(nextDay.phase, "confirmed");
    assert.equal(nextDay.claimRequests, 1);
    assert.equal(nextDay.rewardItemCountBefore, 82);
    assert.equal(nextDay.rewardItemCountAfter, 84);
    assert.equal(nextDay.rewardDelta, 2);
    const finalState = readPearlDailyFreeState(statePath).state;
    assert.equal(finalState.attempts.length, 2);
    assert.deepEqual(finalState.attempts.map((attempt) => attempt.attemptSeq), [1, 2]);
    assert.deepEqual(finalState.attempts.map((attempt) => attempt.phase), ["confirmed", "confirmed"]);

    const thirdCalls = [];
    const third = await runPearlDailyFreeClaim({
      ws: makeRecordingWs(thirdCalls), gsToken: TEST_TOKEN,
      syncValue: pearlDailySync({ recvDailyDate: TODAY_ISO, bagCount: 82 }),
      statePath, nowMs: NEXT_DAY_MS, pearlConfig: TEST_PEARL_CONFIG, log: () => {},
    });
    assert.deepEqual(thirdCalls, []);
    assert.equal(third.phase, "already-confirmed-today");
    assert.equal(readPearlDailyFreeState(statePath).state.attempts.length, 2);
  });
});

test("action assertion allows only one recvDailyFree action with exactly empty arguments", () => {
  const allowed = { type: "recvDailyFree", iface: "gs.pearl.recvDailyFree", args: {} };
  assert.doesNotThrow(() => assertPearlDailyFreeClaimActions([allowed]));
  const plan = planPearlDailyFreeClaim(pearlDailySync(), {
    nowMs: FIXED_NOW_MS, pearlConfig: TEST_PEARL_CONFIG,
  });
  assert.deepEqual(plan.actions, [allowed]);
  assert.equal(plan.actions.length, 1);
  const invalid = [
    [],
    [allowed, { ...allowed }],
    [{ ...allowed, iface: "gs.pearlPlace.recvOneKey" }],
    [{ ...allowed, iface: "gs.pearl.refresh" }],
    [{ ...allowed, iface: "gs.pearl.getRecommendList" }],
    [{ ...allowed, iface: "gs.pearl.getHireStateByUids" }],
    [{ ...allowed, iface: "gs.pearlPlace.hire" }],
    [{ ...allowed, args: { count: 1 } }],
    [{ ...allowed, args: null }],
    [{ ...allowed, args: [] }],
    [{ ...allowed, extra: true }],
    [{ ...allowed, type: "recvOneKey" }],
    [null],
  ];
  for (const actions of invalid) {
    assert.throws(
      () => assertPearlDailyFreeClaimActions(actions),
      (error) => error.code === "PEARL_DAILY_FREE_ONLY_ACTION_UNSAFE",
      JSON.stringify(actions),
    );
  }
});

test("runtime active queue requires max 7/8, min>=3000 and sentCount+4<=max; the extra guard sync and reserve fit", async () => {
  await withIsolated(async (outDir) => {
    let seq = 0;
    const freshStatePath = () => path.join(outDir, "queue-state-" + (++seq) + ".json");
    const makeQueue = ({
      minIntervalMs = 3000,
      maxRequestsPerCycle = 7,
      simulateGuardSync = false,
      post = postPayload(),
    } = {}) => {
      let fakeNow = 0;
      const sent = [];
      const queue = createRequestQueue({
        minIntervalMs,
        maxRequestsPerCycle,
        now: () => fakeNow,
        wait: async (ms) => { fakeNow += ms; },
        send: async (iface, args) => {
          sent.push({ iface, args });
          if (iface === PEARL_DAILY_FREE_ONLY_IFACE) {
            if (simulateGuardSync) {
              await queue.send(PEARL_DAILY_FREE_ONLY_PAIRED_SYNC_IFACE, {}, {});
            }
            return raw({});
          }
          if (iface === PEARL_DAILY_FREE_ONLY_PAIRED_SYNC_IFACE) return raw(post);
          return raw({});
        },
        log: () => {},
      });
      return { queue, sent };
    };
    const startupSends = async (queue, count) => {
      for (let i = 0; i < count; i++) {
        await queue.send(PEARL_DAILY_FREE_ONLY_PAIRED_SYNC_IFACE, {}, {});
      }
    };
    const invoke = (queue, statePath, ws) => runWithRequestQueue(queue, () => runPearlDailyFreeClaim({
      ws: ws || { async request() { throw new Error("ws must not be called under queue fixture"); } },
      gsToken: TEST_TOKEN,
      syncValue: pearlDailySync(),
      statePath,
      nowMs: FIXED_NOW_MS,
      pearlConfig: TEST_PEARL_CONFIG,
      log: () => {},
    }));

    for (const scenario of [
      { name: "too-small-max-6", maxRequestsPerCycle: 6, startup: 3 },
      { name: "max-7-fewer-than-4-slots", maxRequestsPerCycle: 7, startup: 4 },
      { name: "max-8-fewer-than-4-slots", maxRequestsPerCycle: 8, startup: 5 },
      { name: "unlimited-max-0", maxRequestsPerCycle: 0, startup: 0 },
      { name: "interval-too-small", minIntervalMs: 2999, maxRequestsPerCycle: 7, startup: 3 },
    ]) {
      const { queue, sent } = makeQueue({
        minIntervalMs: scenario.minIntervalMs ?? 3000,
        maxRequestsPerCycle: scenario.maxRequestsPerCycle,
      });
      await startupSends(queue, scenario.startup);
      const statePath = freshStatePath();
      const result = await invoke(queue, statePath);
      assert.equal(result.phase, "queue-budget-blocked", scenario.name);
      assert.equal(result.reasons.includes("request-queue-budget-insufficient"), true, scenario.name);
      assert.equal(sent.length, scenario.startup, scenario.name);
      assert.equal(queue.snapshot().cycleSentCount, scenario.startup, scenario.name);
      assert.equal(fs.existsSync(statePath), false, scenario.name);
    }

    {
      const { queue, sent } = makeQueue({ maxRequestsPerCycle: 7, simulateGuardSync: true });
      await startupSends(queue, 3);
      assert.equal(queue.snapshot().cycleSentCount, 3);
      const statePath = freshStatePath();
      const result = await invoke(queue, statePath);
      assert.equal(result.phase, "confirmed");
      assert.equal(result.confirmed, true);
      assert.deepEqual(sent.slice(3).map((call) => call.iface), [
        "gs.pearl.recvDailyFree", "gs.usr.lazySync", "gs.usr.lazySync",
      ]);
      assert.deepEqual(sent.slice(3).map((call) => call.args), [{}, {}, {}]);
      assert.equal(queue.snapshot().cycleSentCount, 6);
      assert.equal(queue.snapshot().maxRequestsPerCycle, 7);
      assert.equal(queue.snapshot().minIntervalMs, 3000);
      assert.equal(readPearlDailyFreeState(statePath).state.attempts[0].phase, "confirmed");
      assert.equal(result.rewardDelta, 2);
    }
    {
      const { queue, sent } = makeQueue({ maxRequestsPerCycle: 8, simulateGuardSync: true });
      await startupSends(queue, 4);
      const statePath = freshStatePath();
      const result = await invoke(queue, statePath);
      assert.equal(result.phase, "confirmed");
      assert.equal(sent.length, 7);
      assert.equal(queue.snapshot().cycleSentCount, 7);
      assert.equal(readPearlDailyFreeState(statePath).state.attempts[0].phase, "confirmed");
    }
  });
});

test("state path is isolated per profile without storing the profile id, and invalid profile ids are rejected", async () => {
  await withIsolated(async (outDir) => {
    const settingsPath = configureEnv(outDir);
    const a = resolvePearlDailyFreeStatePath({ settingsPath, profileId: "fixture-a" });
    const b = resolvePearlDailyFreeStatePath({ settingsPath, profileId: "fixture-b" });
    assert.notEqual(a, b);
    assert.equal(path.basename(path.dirname(a)), PEARL_DAILY_FREE_ONLY_STATE_DIR_NAME);
    assert.equal(path.basename(a), "fixture-a.json");
    for (const profileId of ["../escape", "a/b", "a b", "", "x".repeat(256)]) {
      assert.throws(
        () => resolvePearlDailyFreeStatePath({ settingsPath, profileId }),
        /Invalid pearl-daily-free profile id/,
      );
    }
    assert.equal(resolvePearlDailyFreeStatePath({}), null);
    const empty = createEmptyPearlDailyFreeState();
    assert.deepEqual(empty, { version: 1, attempts: [], updatedAtMs: null });
    assert.equal(Object.hasOwn(empty, "profileId"), false);
  });
});
