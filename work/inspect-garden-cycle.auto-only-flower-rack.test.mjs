import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  assertFlowerRackOnlyPlan,
  resolveFlowerRackOnlyStage,
} from "./flower-rack-only-gate.mjs";
import { DEFAULT_PROFILE_SETTINGS as AUTOMATION_DEFAULTS } from "./automation-settings-defaults.mjs";
import { DEFAULT_PROFILE_SETTINGS as SYSTEM_DEFAULTS } from "./system/profile-settings-defaults.mjs";
import { createRequestQueue, runWithRequestQueue } from "./request-queue.mjs";
import { summarizeFlowerRackStatus } from "./flower-rack-state.mjs";
import {
  VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
  assignCycleEnv,
  cycleTestSettingsPath,
  makeSync,
  raw,
} from "./fixtures/cycle-test-helpers.mjs";

const FIXED_NOW_MS = Date.parse("2026-12-24T02:00:00.000Z");
const MAKING_FLOWERS = Object.freeze({
  23006: 484,
  23007: 470,
  23005: 489,
});
const VASE_MAP = Object.freeze({
  3001: { vaseId: 3001 },
  3002: { vaseId: 3002 },
  3003: { vaseId: 3003 },
});
let importSeq = 0;

function emptyRackMap() {
  return { 1: { rackId: 1 }, 2: { rackId: 2 } };
}

function collectableRackMap() {
  return {
    1: { rackId: 1, iid: 300206, num: 12, sellStartTime: "2026-12-23T23:00:00.000Z" },
    2: { rackId: 2, iid: 300206, num: 12, sellStartTime: "2026-12-23T23:00:00.000Z" },
  };
}

function singleCollectableRackMap() {
  return {
    1: { rackId: 1, iid: 300206, num: 12, sellStartTime: "2026-12-23T23:00:00.000Z" },
    2: { rackId: 2 },
  };
}

function flowerRackSync({ bag = MAKING_FLOWERS, rackMap = emptyRackMap() } = {}) {
  const base = makeSync({}, 0);
  return {
    ...base,
    $usrTot: {
      ...base.$usrTot,
      data: {
        ...base.$usrTot.data,
        bag: { ...base.$usrTot.data.bag, ...bag },
      },
    },
    vaseTot: { vaseMap: { ...VASE_MAP } },
    videoDouble: { eTime: "2026-12-23T05:23:25.000Z" },
    flowerRackTot: { flowerRackMap: rackMap },
  };
}

function configureFlowerRackOnlyEnv(outDir, { settings = {}, env = {} } = {}) {
  const settingsPath = cycleTestSettingsPath(outDir);
  const originalSettings = {
    ...VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
    experienceGuardThresholdPercent: 0,
    flowerRackTargetArtId: null,
    flowerRackAutoSelectTargetArt: false,
    ...settings,
  };
  fs.writeFileSync(settingsPath, JSON.stringify(originalSettings), "utf8");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_ONLY: "flower-rack",
    ACTION: "auto-loop",
    MAX_CYCLES: "1",
    FLOWER_RACK_ONLY_PHASE: "make",
    FLOWER_RACK_TARGET_GROUPS: "2",
    FLOWER_RACK_REQUIRED_ART_COUNT: "24",
    AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "3000",
    AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "5",
    ...env,
  });
  return { settingsPath, originalSettings };
}

async function withIsolatedFlowerRackTest(fn) {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "auto-only-flower-rack-"));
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

async function loadFlowerRackRunner() {
  importSeq += 1;
  const mod = await import(
    `./inspect-garden-dryrun.mjs?auto-only-flower-rack-runner=${importSeq}`
  );
  return mod.runFlowerRackOnlyAutoLoop;
}

function readSummary(outDir) {
  return JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8")).summary;
}

function makeStatusForValidatedPlan() {
  return summarizeFlowerRackStatus(flowerRackSync(), {
    nowMs: FIXED_NOW_MS,
    targetGroups: 2,
    requiredArtCount: 24,
    settings: { flowerRackTargetArtId: null, flowerRackAutoSelectTargetArt: true },
  });
}

test("flower-rack resolver enables only the exact once tuple and rejects unsafe env", async () => {
  const {
    resolveFlowerRackOnlyAutoLoop,
    resolvePearlOnlyAutoLoop,
    assertAutoOnlyValueKnown,
  } = await import("./automation-settings-readers.mjs");
  assert.deepEqual(resolveFlowerRackOnlyAutoLoop({}), {
    requested: false,
    enabled: false,
    reason: null,
  });
  assert.deepEqual(resolveFlowerRackOnlyAutoLoop({
    AUTO_ONLY: "pearl",
    ACTION: "auto-loop",
    MAX_CYCLES: "1",
  }), {
    requested: false,
    enabled: false,
    reason: null,
  });
  assert.deepEqual(resolveFlowerRackOnlyAutoLoop({
    AUTO_ONLY: "flower-rack",
    ACTION: "auto-loop",
    MAX_CYCLES: "1",
  }), {
    requested: true,
    enabled: true,
    reason: "flower-rack-only-single-cycle",
  });
  for (const unsafeEnv of [
    { AUTO_ONLY: "flower-rack", MAX_CYCLES: "1" },
    { AUTO_ONLY: "flower-rack", ACTION: "auto-loop" },
    { AUTO_ONLY: "flower-rack", ACTION: "auto-loop", MAX_CYCLES: "0" },
    { AUTO_ONLY: "flower-rack", ACTION: "auto-loop", MAX_CYCLES: "2" },
    { AUTO_ONLY: "flower-rack", ACTION: "loop", MAX_CYCLES: "1" },
    { AUTO_ONLY: "flower-rack", ACTION: "watch", MAX_CYCLES: "1" },
  ]) {
    assert.throws(
      () => resolveFlowerRackOnlyAutoLoop(unsafeEnv),
      (error) => error.code === "AUTO_ONLY_FLOWER_RACK_UNSAFE" && error.reasons.length > 0,
    );
  }

  // 隔离门新安全契约：只有未设置/空值保持旧行为；非空未知值按名字拒绝，不能静默跑整轮。
  const assertKnown = (env) => assert.doesNotThrow(() => assertAutoOnlyValueKnown(env));
  assertKnown({});
  assertKnown({ AUTO_ONLY: "" });
  assertKnown({ AUTO_ONLY: "pearl" });
  assertKnown({ AUTO_ONLY: "flower-rack" });
  for (const value of ["flowerrack", "pearl ", "unsupported-value-must-be-ignored"]) {
    assert.throws(
      () => assertAutoOnlyValueKnown({ AUTO_ONLY: value }),
      (error) => error.code === "AUTO_ONLY_UNKNOWN" && /AUTO_ONLY/.test(error.message),
    );
  }
  assert.equal(resolvePearlOnlyAutoLoop({ AUTO_ONLY: "flower-rack" }).enabled, false);
});

test("flower-rack gate requires explicit stage, 2-group/24-piece thresholds and queue budget", () => {
  const valid = {
    FLOWER_RACK_ONLY_PHASE: "make",
    FLOWER_RACK_TARGET_GROUPS: "2",
    FLOWER_RACK_REQUIRED_ART_COUNT: "24",
    AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "3000",
    AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "5",
  };
  const make = resolveFlowerRackOnlyStage(valid);
  assert.equal(make.phase, "make");
  assert.deepEqual(make.allowedIfaces, ["gs.flowerArt.makeFlowerArt"]);
  assert.equal(make.maxQueueRequests, 5);
  assert.equal(resolveFlowerRackOnlyStage({ ...valid, FLOWER_RACK_ONLY_PHASE: "sell" }).phase, "sell");
  assert.equal(resolveFlowerRackOnlyStage({
    ...valid,
    FLOWER_RACK_ONLY_PHASE: "collect",
    AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "6",
  }).phase, "collect");
  assert.equal(resolveFlowerRackOnlyStage({ ...valid, AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "4" }).phase, "make");
  assert.equal(resolveFlowerRackOnlyStage({
    ...valid,
    AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "60000",
  }).minIntervalMs, 60000);

  const invalidPatches = [
    { FLOWER_RACK_ONLY_PHASE: undefined },
    { FLOWER_RACK_ONLY_PHASE: "inspect" },
    { FLOWER_RACK_TARGET_GROUPS: undefined },
    { FLOWER_RACK_TARGET_GROUPS: "3" },
    { FLOWER_RACK_REQUIRED_ART_COUNT: undefined },
    { FLOWER_RACK_REQUIRED_ART_COUNT: "48" },
    { AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: undefined },
    { AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "2999" },
    { AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: undefined },
    { AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "0" },
    { AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "6" },
    { AUTO_HANDLE_FLOWER_RACK: "0" },
  ];
  for (const patch of invalidPatches) {
    const env = { ...valid, ...patch };
    if (patch.FLOWER_RACK_ONLY_PHASE === undefined && "FLOWER_RACK_ONLY_PHASE" in patch) {
      delete env.FLOWER_RACK_ONLY_PHASE;
    }
    if (patch.FLOWER_RACK_TARGET_GROUPS === undefined && "FLOWER_RACK_TARGET_GROUPS" in patch) {
      delete env.FLOWER_RACK_TARGET_GROUPS;
    }
    if (patch.FLOWER_RACK_REQUIRED_ART_COUNT === undefined && "FLOWER_RACK_REQUIRED_ART_COUNT" in patch) {
      delete env.FLOWER_RACK_REQUIRED_ART_COUNT;
    }
    if (patch.AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS === undefined && "AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS" in patch) {
      delete env.AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS;
    }
    if (patch.AUTO_REQUEST_QUEUE_MAX_PER_CYCLE === undefined && "AUTO_REQUEST_QUEUE_MAX_PER_CYCLE" in patch) {
      delete env.AUTO_REQUEST_QUEUE_MAX_PER_CYCLE;
    }
    assert.throws(
      () => resolveFlowerRackOnlyStage(env),
      (error) => error.code === "AUTO_ONLY_FLOWER_RACK_SETUP_UNSAFE" && error.reasons.length > 0,
      JSON.stringify(patch),
    );
  }
});

test("flower-rack plan assertion allows only the fixed 300206 make/sell/collect actions", () => {
  const status = makeStatusForValidatedPlan();
  const actions = assertFlowerRackOnlyPlan(status, "make");
  assert.equal(actions.length, 1);
  assert.deepEqual(actions[0].args, { vaseId: 3002, flowersIds: [23006, 23007, 23005], num: 24 });

  const tampered = [
    { ...status, targetArt: { ...status.targetArt, artId: 300108 } },
    { ...status, targetArt: { ...status.targetArt, artId: 300205 } },
    { ...status, targetArt: { ...status.targetArt, targetArtSource: "none" } },
    { ...status, targetArt: { ...status.targetArt, targetArtSource: "default" } },
    { ...status, targetArt: { ...status.targetArt, flowerIds: [23007, 23006, 23005] } },
    { ...status, targetArt: { ...status.targetArt, makeNeededCount: 72 } },
    { ...status, targetArt: { ...status.targetArt, enabled: false } },
    { ...status, targetArt: { ...status.targetArt, vaseId: 3001 } },
    {
      ...status,
      targetArt: {
        ...status.targetArt,
        recipe: { ...status.targetArt.recipe, flowerIds: [23006, 23007, 23005, 23005] },
      },
    },
    { ...status, targetArt: { ...status.targetArt, vaseOwned: false } },
    {
      ...status,
      actions: status.actions.map((action) => (
        action.type === "makeFlowerArt"
          ? { ...action, iface: "gs.usr.share" }
          : action
      )),
    },
    {
      ...status,
      actions: status.actions.map((action) => (
        action.type === "makeFlowerArt"
          ? { ...action, args: { ...action.args, num: 12 } }
          : action
      )),
    },
    {
      ...status,
      actions: status.actions.map((action) => (
        action.type === "makeFlowerArt"
          ? { ...action, args: { ...action.args, vaseId: 3001 } }
          : action
      )),
    },
    {
      ...status,
      actions: status.actions.map((action) => (
        action.type === "makeFlowerArt"
          ? { ...action, args: { ...action.args, flowersIds: [23007, 23006, 23005] } }
          : action
      )),
    },
    {
      ...status,
      actions: [
        ...status.actions,
        { type: "recvSellMoney", iface: "gs.flowerRack.recvSellMoney", args: { rackId: 1 }, rackId: 1 },
      ],
    },
    { ...status, actions: status.actions.filter((action) => action.type !== "makeFlowerArt") },
  ];
  for (const candidate of tampered) {
    assert.throws(
      () => assertFlowerRackOnlyPlan(candidate, "make"),
      (error) => error.code === "AUTO_ONLY_FLOWER_RACK_PLAN_UNSAFE" && error.reasons.length > 0,
    );
  }
});

test("flower-rack plan assertion accepts explicit profile-selected 300206 for make and sell", () => {
  const settings = {
    flowerRackTargetArtId: 300206,
    flowerRackAutoSelectTargetArt: false,
  };
  const makeStatus = summarizeFlowerRackStatus(flowerRackSync(), {
    nowMs: FIXED_NOW_MS,
    targetGroups: 2,
    requiredArtCount: 24,
    settings,
  });
  assert.equal(makeStatus.targetArt.enabled, true);
  assert.equal(makeStatus.targetArt.targetArtSource, "profile");
  assert.equal(makeStatus.targetArt.artId, 300206);
  const makeActions = assertFlowerRackOnlyPlan(makeStatus, "make");
  assert.equal(makeActions.length, 1);
  assert.deepEqual(makeActions[0].args, {
    vaseId: 3002,
    flowersIds: [23006, 23007, 23005],
    num: 24,
  });

  const sellStatus = summarizeFlowerRackStatus(
    flowerRackSync({ bag: { ...MAKING_FLOWERS, 300206: 24 } }),
    { nowMs: FIXED_NOW_MS, targetGroups: 2, requiredArtCount: 24, settings },
  );
  assert.equal(sellStatus.targetArt.enabled, true);
  assert.equal(sellStatus.targetArt.targetArtSource, "profile");
  assert.equal(sellStatus.targetArt.artId, 300206);
  const sellActions = assertFlowerRackOnlyPlan(sellStatus, "sell");
  assert.equal(sellActions.length, 1);
  assert.deepEqual(sellActions[0].args, {
    sellMap: { 1: [300206, 12], 2: [300206, 12] },
  });
});

function doubleGoldActiveFlowerRackSync({ bag = MAKING_FLOWERS, rackMap = emptyRackMap() } = {}) {
  return {
    ...flowerRackSync({ bag, rackMap }),
    videoDouble: { eTime: new Date(FIXED_NOW_MS + 60 * 60 * 1000).toISOString() },
  };
}

function makeDoubleGoldActiveStatuses() {
  const fixedSettings = { flowerRackTargetArtId: 300206, flowerRackAutoSelectTargetArt: false };
  const common = { nowMs: FIXED_NOW_MS, settings: fixedSettings };
  const makeStatus = summarizeFlowerRackStatus(doubleGoldActiveFlowerRackSync(), {
    ...common, targetGroups: 2, requiredArtCount: 24,
  });
  const sellStatus = summarizeFlowerRackStatus(
    doubleGoldActiveFlowerRackSync({ bag: { ...MAKING_FLOWERS, 300206: 12 } }),
    { ...common, targetGroups: 1, requiredArtCount: 12 },
  );
  const collectStatus = summarizeFlowerRackStatus(
    doubleGoldActiveFlowerRackSync({
      bag: { ...MAKING_FLOWERS, 300206: 0 },
      rackMap: singleCollectableRackMap(),
    }),
    {
      nowMs: FIXED_NOW_MS, targetGroups: 1, requiredArtCount: 12,
      settings: { flowerRackTargetArtId: null, flowerRackAutoSelectTargetArt: false },
    },
  );
  for (const status of [makeStatus, sellStatus, collectStatus]) {
    assert.equal(status.doubleGoldGate.active, true);
    assert.equal(status.collectGoldMultiplier, 2);
  }
  return { makeStatus, sellStatus, collectStatus };
}

function capturedPlanError(fn) {
  let error = null;
  try {
    fn();
  } catch (caught) {
    error = caught;
  }
  assert.ok(error, "expected AUTO_ONLY flower-rack plan rejection");
  assert.equal(error.code, "AUTO_ONLY_FLOWER_RACK_PLAN_UNSAFE");
  return error;
}

test("flower-rack默认严格：未显式opt-in时active×2仍拒，保持原倍率/active拒绝原因", () => {
  const { makeStatus, sellStatus, collectStatus } = makeDoubleGoldActiveStatuses();
  for (const [status, phase, mode] of [
    [makeStatus, "make", "twoRacks24"],
    [sellStatus, "sell", "oneRack12"],
    [collectStatus, "collect", "oneRack12"],
  ]) {
    for (const env of [{}, { FLOWER_RACK_ALLOW_DOUBLE_GOLD: undefined }, undefined]) {
      const error = capturedPlanError(() => assertFlowerRackOnlyPlan(status, phase, mode, env));
      assert.deepEqual(error.reasons, ["collect gold multiplier must be 1", "double gold must be inactive"]);
    }
  }
});

test("flower-rack显式opt-in=1：接受真实一致的active×2，保留make/sell/collect原计划", () => {
  const { makeStatus, sellStatus, collectStatus } = makeDoubleGoldActiveStatuses();
  const env = { FLOWER_RACK_ALLOW_DOUBLE_GOLD: "1" };
  const makeActions = assertFlowerRackOnlyPlan(makeStatus, "make", "twoRacks24", env);
  assert.equal(makeActions.length, 1);
  assert.equal(makeActions[0].type, "makeFlowerArt");
  const sellActions = assertFlowerRackOnlyPlan(sellStatus, "sell", "oneRack12", env);
  assert.equal(sellActions.length, 1);
  assert.deepEqual(sellActions[0].args.sellMap, { 1: [300206, 12] });
  const collectActions = assertFlowerRackOnlyPlan(collectStatus, "collect", "oneRack12", env);
  assert.equal(collectActions.length, 1);
  assert.equal(collectActions[0].iface, "gs.flowerRack.recvSellMoney");
});

test("flower-rack显式opt-in仍拒不一致/古怪倍率状态，且给出明确原因", () => {
  const env = { FLOWER_RACK_ALLOW_DOUBLE_GOLD: "1" };
  const { makeStatus } = makeDoubleGoldActiveStatuses();
  const activeBase = { ...makeStatus, doubleGoldGate: { ...makeStatus.doubleGoldGate, active: true } };
  const inactiveBase = { ...makeStatus, doubleGoldGate: { ...makeStatus.doubleGoldGate, active: false } };
  for (const multiplier of [1, 0, 3, 1.5, "2", null]) {
    const error = capturedPlanError(() => assertFlowerRackOnlyPlan({ ...activeBase, collectGoldMultiplier: multiplier }, "make", "twoRacks24", env));
    assert.deepEqual(error.reasons, ["double gold active requires collect gold multiplier exactly 2"]);
  }
  for (const multiplier of [2, 0, 3, 1.5, "1", null]) {
    const error = capturedPlanError(() => assertFlowerRackOnlyPlan({ ...inactiveBase, collectGoldMultiplier: multiplier }, "make", "twoRacks24", env));
    assert.deepEqual(error.reasons, ["double gold inactive requires collect gold multiplier exactly 1"]);
  }
  for (const active of [undefined, null, "true", 1, 0]) {
    const error = capturedPlanError(() => assertFlowerRackOnlyPlan({
      ...makeStatus, collectGoldMultiplier: 1, doubleGoldGate: { ...makeStatus.doubleGoldGate, active },
    }, "make", "twoRacks24", env));
    assert.deepEqual(error.reasons, ["doubleGoldGate.active must be an explicit boolean"]);
  }
});

test("flower-rack opt-in非法env值严格默认关，正常inactive×1始终通过", () => {
  const { makeStatus } = makeDoubleGoldActiveStatuses();
  for (const value of [undefined, null, "", "0", "true", "TRUE", "01", " 1", "1 ", "yes", true, 1, ["1"], { value: "1" }]) {
    const error = capturedPlanError(() => assertFlowerRackOnlyPlan(makeStatus, "make", "twoRacks24", { FLOWER_RACK_ALLOW_DOUBLE_GOLD: value }));
    assert.deepEqual(error.reasons, ["collect gold multiplier must be 1", "double gold must be inactive"]);
  }
  const normalStatus = makeStatusForValidatedPlan();
  assert.equal(normalStatus.doubleGoldGate.active, false);
  assert.equal(normalStatus.collectGoldMultiplier, 1);
  assert.equal(assertFlowerRackOnlyPlan(normalStatus, "make", "twoRacks24", {}).length, 1);
  assert.equal(assertFlowerRackOnlyPlan(normalStatus, "make", "twoRacks24", { FLOWER_RACK_ALLOW_DOUBLE_GOLD: "1" }).length, 1);
  const inactiveWithBonus = { ...makeStatus, doubleGoldGate: { ...makeStatus.doubleGoldGate, active: false } };
  const inactiveError = capturedPlanError(() => assertFlowerRackOnlyPlan(inactiveWithBonus, "make", "twoRacks24", { FLOWER_RACK_ALLOW_DOUBLE_GOLD: "1" }));
  assert.deepEqual(inactiveError.reasons, ["double gold inactive requires collect gold multiplier exactly 1"]);
});

test("flower-rack opt-in走官方process.env且仅字符串1生效", () => {
  const { makeStatus } = makeDoubleGoldActiveStatuses();
  const previous = process.env.FLOWER_RACK_ALLOW_DOUBLE_GOLD;
  try {
    process.env.FLOWER_RACK_ALLOW_DOUBLE_GOLD = "1";
    assert.equal(assertFlowerRackOnlyPlan(makeStatus, "make", "twoRacks24").length, 1);
    process.env.FLOWER_RACK_ALLOW_DOUBLE_GOLD = "true";
    capturedPlanError(() => assertFlowerRackOnlyPlan(makeStatus, "make", "twoRacks24"));
    delete process.env.FLOWER_RACK_ALLOW_DOUBLE_GOLD;
    capturedPlanError(() => assertFlowerRackOnlyPlan(makeStatus, "make", "twoRacks24"));
  } finally {
    if (previous === undefined) delete process.env.FLOWER_RACK_ALLOW_DOUBLE_GOLD;
    else process.env.FLOWER_RACK_ALLOW_DOUBLE_GOLD = previous;
  }
});

test("flower-rack sell plan assertion still rejects wrong sell args and non-fixed targets", () => {
  const settings = {
    flowerRackTargetArtId: 300206,
    flowerRackAutoSelectTargetArt: false,
  };
  const status = summarizeFlowerRackStatus(
    flowerRackSync({ bag: { ...MAKING_FLOWERS, 300206: 24 } }),
    { nowMs: FIXED_NOW_MS, targetGroups: 2, requiredArtCount: 24, settings },
  );
  const action = status.actions[0];
  const tampered = [
    { ...status, targetArt: { ...status.targetArt, artId: 300205 } },
    { ...status, targetArt: { ...status.targetArt, targetArtSource: "none" } },
    { ...status, actions: [{ ...action, args: { sellMap: { 1: [300206, 12], 2: [300206, 11] } } }] },
    { ...status, actions: [{ ...action, args: { sellMap: { 1: [300206, 12] } } }] },
    { ...status, actions: [{ ...action, iface: "gs.flowerRack.recvSellMoney" }] },
    { ...status, actions: [...status.actions, status.actions[0]] },
  ];
  for (const candidate of tampered) {
    assert.throws(
      () => assertFlowerRackOnlyPlan(candidate, "sell"),
      (error) => error.code === "AUTO_ONLY_FLOWER_RACK_PLAN_UNSAFE" && error.reasons.length > 0,
    );
  }
});

test("AUTO_ONLY=flower-rack non-once fails before login and never falls back to a regular cycle", async () => {
  await withIsolatedFlowerRackTest(async (outDir) => {
    configureFlowerRackOnlyEnv(outDir);
    delete process.env.TEAM_ORDER_STOP_PATH;
    const { runAutomationSession } = await import(
      `./inspect-garden-dryrun.mjs?auto-only-flower-rack-main-guard=${importSeq += 1}`
    );
    for (const patch of [
      { ACTION: "auto-loop", MAX_CYCLES: "2" },
      { ACTION: "auto-loop", MAX_CYCLES: "0" },
      { ACTION: "loop", MAX_CYCLES: "1" },
      { ACTION: "watch", MAX_CYCLES: "1" },
    ]) {
      Object.assign(process.env, patch);
      await assert.rejects(
        () => runAutomationSession({}),
        (error) => error.code === "AUTO_ONLY_FLOWER_RACK_UNSAFE" && error.reasons.length > 0,
        JSON.stringify(patch),
      );
    }
    Object.assign(process.env, { ACTION: "auto-loop", MAX_CYCLES: "1" });
    delete process.env.FLOWER_RACK_ONLY_PHASE;
    await assert.rejects(
      () => runAutomationSession({}),
      (error) => error.code === "AUTO_ONLY_FLOWER_RACK_SETUP_UNSAFE" && error.reasons.length > 0,
    );
  });
});

test("runGardenCycle fails closed whenever AUTO_ONLY=flower-rack is set", async () => {
  await withIsolatedFlowerRackTest(async (outDir) => {
    configureFlowerRackOnlyEnv(outDir);
    const { runGardenCycle } = await import(
      `./inspect-garden-dryrun.mjs?auto-only-flower-rack-cycle-guard=${importSeq += 1}`
    );
    for (const patch of [{}, { MAX_CYCLES: "2" }, { ACTION: "loop", MAX_CYCLES: "1" }]) {
      Object.assign(process.env, patch);
      const requestLog = [];
      await assert.rejects(
        () => runGardenCycle({
          async request(iface) {
            requestLog.push(iface);
            throw new Error("unexpected request");
          },
        }, "test-token", flowerRackSync(), 1),
        (error) => error.code === "AUTO_ONLY_FLOWER_RACK_REGULAR_CYCLE_FORBIDDEN",
      );
      assert.deepEqual(requestLog, []);
    }
  });
});

test("flower-rack-only runner refuses to run when the gate is not enabled", async () => {
  await withIsolatedFlowerRackTest(async (outDir) => {
    configureFlowerRackOnlyEnv(outDir);
    delete process.env.AUTO_ONLY;
    const runFlowerRackOnlyAutoLoop = await loadFlowerRackRunner();
    const requestLog = [];
    await assert.rejects(
      () => runFlowerRackOnlyAutoLoop({
        async request(iface, args) {
          requestLog.push({ iface, args });
          return raw({});
        },
      }, "test-token", flowerRackSync(), {}),
      (error) => error.code === "AUTO_ONLY_FLOWER_RACK_GATE_REQUIRED",
    );
    assert.deepEqual(requestLog, []);
  });
});

test("default-off flower-rack gate sends zero requests, zero actions and leaves settings untouched", async () => {
  await withIsolatedFlowerRackTest(async (outDir) => {
    const { settingsPath, originalSettings } = configureFlowerRackOnlyEnv(outDir, {
      settings: { flowerRackAutoSelectTargetArt: false },
      env: { AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "4" },
    });
    const before = fs.readFileSync(settingsPath, "utf8");
    const runFlowerRackOnlyAutoLoop = await loadFlowerRackRunner();
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        throw new Error("unexpected business request");
      },
    };
    const result = await runFlowerRackOnlyAutoLoop(ws, "test-token", flowerRackSync(), {});
    assert.deepEqual(requestLog, []);
    assert.deepEqual(result.$usrTot.data.bag, flowerRackSync().$usrTot.data.bag);
    const summary = readSummary(outDir);
    assert.equal(summary.autoOnly, "flower-rack");
    assert.equal(summary.flowerRackActionCount, 0);
    assert.equal(summary.flowerRackMakeActionCount, 0);
    assert.equal(summary.flowerRackMadeCount, 0);
    assert.equal(summary.flowerRackShelvedCount, 0);
    assert.equal(summary.flowerRackGoldReceivedCount, 0);

    assert.equal(fs.readFileSync(settingsPath, "utf8"), before);
    assert.deepEqual(JSON.parse(fs.readFileSync(settingsPath, "utf8")), originalSettings);
    assert.equal(AUTOMATION_DEFAULTS.flowerRackAutoSelectTargetArt, false);
    assert.equal(AUTOMATION_DEFAULTS.flowerRackTargetArtId, null);
    assert.equal(SYSTEM_DEFAULTS.flowerRackAutoSelectTargetArt, false);
    assert.equal(SYSTEM_DEFAULTS.flowerRackTargetArtId, null);
  });
});

test("make phase sends only the fixed makeFlowerArt action and uses local deltas for unchanged stock", async () => {
  await withIsolatedFlowerRackTest(async (outDir) => {
    const { settingsPath } = configureFlowerRackOnlyEnv(outDir, {
      settings: { flowerRackAutoSelectTargetArt: true },
    });
    const beforeSettings = fs.readFileSync(settingsPath, "utf8");
    const runFlowerRackOnlyAutoLoop = await loadFlowerRackRunner();
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.flowerArt.makeFlowerArt") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };
    const next = await runFlowerRackOnlyAutoLoop(ws, "test-token", flowerRackSync(), {});
    assert.deepEqual(requestLog, [{
      iface: "gs.flowerArt.makeFlowerArt",
      args: { vaseId: 3002, flowersIds: [23006, 23007, 23005], num: 24 },
    }]);
    assert.equal(next.$usrTot.data.bag[23006], 460);
    assert.equal(next.$usrTot.data.bag[23007], 446);
    assert.equal(next.$usrTot.data.bag[23005], 465);
    const summary = readSummary(outDir);
    assert.equal(summary.autoOnly, "flower-rack");
    assert.equal(summary.flowerRackActionCount, 1);
    assert.equal(summary.flowerRackMakeActionCount, 1);
    assert.equal(summary.flowerRackMadeCount, 24);
    assert.equal(summary.flowerRackShelvedCount, 0);
    assert.equal(summary.flowerRackGoldReceivedCount, 0);
    assert.equal(fs.readFileSync(settingsPath, "utf8"), beforeSettings);
  });
});

test("profile-fixed 300206 make phase passes the gate and sends only the allowed request", async () => {
  await withIsolatedFlowerRackTest(async (outDir) => {
    const { settingsPath } = configureFlowerRackOnlyEnv(outDir, {
      settings: { flowerRackTargetArtId: 300206, flowerRackAutoSelectTargetArt: false },
    });
    const beforeSettings = fs.readFileSync(settingsPath, "utf8");
    const runFlowerRackOnlyAutoLoop = await loadFlowerRackRunner();
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.flowerArt.makeFlowerArt") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };
    const next = await runFlowerRackOnlyAutoLoop(ws, "test-token", flowerRackSync(), {});
    assert.deepEqual(requestLog, [{
      iface: "gs.flowerArt.makeFlowerArt",
      args: { vaseId: 3002, flowersIds: [23006, 23007, 23005], num: 24 },
    }]);
    assert.equal(next.$usrTot.data.bag[23006], 460);
    const summary = readSummary(outDir);
    assert.equal(summary.autoOnly, "flower-rack");
    assert.equal(summary.flowerRackActionCount, 1);
    assert.equal(summary.flowerRackMakeActionCount, 1);
    assert.equal(summary.flowerRackMadeCount, 24);
    assert.equal(fs.readFileSync(settingsPath, "utf8"), beforeSettings);
  });
});

test("sell phase sends only the fixed sellOneKey for two empty racks with 24 pieces in stock", async () => {
  await withIsolatedFlowerRackTest(async (outDir) => {
    const { settingsPath } = configureFlowerRackOnlyEnv(outDir, {
      settings: { flowerRackAutoSelectTargetArt: true },
      env: { FLOWER_RACK_ONLY_PHASE: "sell" },
    });
    const beforeSettings = fs.readFileSync(settingsPath, "utf8");
    const runFlowerRackOnlyAutoLoop = await loadFlowerRackRunner();
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.flowerRack.sellOneKey") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };
    const sync = flowerRackSync({ bag: { ...MAKING_FLOWERS, 300206: 24 } });
    const next = await runFlowerRackOnlyAutoLoop(ws, "test-token", sync, {});
    assert.deepEqual(requestLog, [{
      iface: "gs.flowerRack.sellOneKey",
      args: { sellMap: { 1: [300206, 12], 2: [300206, 12] } },
    }]);
    assert.equal(next.$usrTot.data.bag[300206], 0);
    const summary = readSummary(outDir);
    assert.equal(summary.autoOnly, "flower-rack");
    assert.equal(summary.flowerRackShelvedCount, 2);
    assert.equal(summary.flowerRackActionCount, 2);
    assert.equal(summary.flowerRackMakeActionCount, 0);
    assert.equal(summary.flowerRackGoldReceivedCount, 0);
    assert.equal(fs.readFileSync(settingsPath, "utf8"), beforeSettings);
  });
});

test("collect phase sends only recvSellMoney for both mature racks with auto-select restored off", async () => {
  await withIsolatedFlowerRackTest(async (outDir) => {
    const { settingsPath } = configureFlowerRackOnlyEnv(outDir, {
      settings: { flowerRackAutoSelectTargetArt: false },
      env: { FLOWER_RACK_ONLY_PHASE: "collect", AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "6", FLOWER_RACK_ALLOW_DOUBLE_GOLD: "1" },
    });
    const beforeSettings = fs.readFileSync(settingsPath, "utf8");
    const runFlowerRackOnlyAutoLoop = await loadFlowerRackRunner();
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.flowerRack.recvSellMoney") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };
    const sync = doubleGoldActiveFlowerRackSync({
      bag: { ...MAKING_FLOWERS, 300206: 0 },
      rackMap: collectableRackMap(),
    });
    await runFlowerRackOnlyAutoLoop(ws, "test-token", sync, {});
    assert.deepEqual(requestLog, [
      { iface: "gs.flowerRack.recvSellMoney", args: { rackId: 1 } },
      { iface: "gs.flowerRack.recvSellMoney", args: { rackId: 2 } },
    ]);
    const summary = readSummary(outDir);
    assert.equal(summary.autoOnly, "flower-rack");
    assert.equal(summary.flowerRackGoldReceivedCount, 2);
    assert.equal(summary.flowerRackActionCount, 2);
    assert.equal(summary.flowerRackMakeActionCount, 0);
    assert.equal(summary.flowerRackShelvedCount, 0);
    assert.equal(fs.readFileSync(settingsPath, "utf8"), beforeSettings);
  });
});

test("collect phase stops on the first error and never sends the second rack request", async () => {
  await withIsolatedFlowerRackTest(async (outDir) => {
    configureFlowerRackOnlyEnv(outDir, {
      settings: { flowerRackAutoSelectTargetArt: false },
      env: { FLOWER_RACK_ONLY_PHASE: "collect", AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "6", FLOWER_RACK_ALLOW_DOUBLE_GOLD: "1" },
    });
    const runFlowerRackOnlyAutoLoop = await loadFlowerRackRunner();
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        throw new Error("simulated timeout after request was sent");
      },
    };
    await assert.rejects(
      () => runFlowerRackOnlyAutoLoop(
        ws,
        "test-token",
        doubleGoldActiveFlowerRackSync({ rackMap: collectableRackMap() }),
        {},
      ),
      /simulated timeout/,
    );
    assert.deepEqual(requestLog, [{
      iface: "gs.flowerRack.recvSellMoney",
      args: { rackId: 1 },
    }]);
  });
});

test("collect phase refuses to send when remaining queue budget cannot cover both requests", async () => {
  await withIsolatedFlowerRackTest(async (outDir) => {
    configureFlowerRackOnlyEnv(outDir, {
      settings: { flowerRackAutoSelectTargetArt: false },
      env: { FLOWER_RACK_ONLY_PHASE: "collect", AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "6", FLOWER_RACK_ALLOW_DOUBLE_GOLD: "1" },
    });
    const runFlowerRackOnlyAutoLoop = await loadFlowerRackRunner();
    const sent = [];
    const queue = createRequestQueue({
      minIntervalMs: 3000,
      maxRequestsPerCycle: 6,
      wait: async () => {},
      send: async (iface) => {
        sent.push(iface);
        return { value: {} };
      },
    });
    for (let i = 0; i < 5; i += 1) await queue.send("gs.usr.lazySync", {});
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        return raw({});
      },
    };
    await assert.rejects(
      () => runWithRequestQueue(queue, () => runFlowerRackOnlyAutoLoop(
        ws,
        "test-token",
        doubleGoldActiveFlowerRackSync({ rackMap: collectableRackMap() }),
        {},
      )),
      (error) => error.code === "REQUEST_QUEUE_BUDGET_EXCEEDED",
    );
    assert.equal(sent.length, 5);
    assert.deepEqual(requestLog, []);
  });
});

test("plan mismatch or stage mismatch sends zero requests (changed target, wrong phase)", async () => {
  await withIsolatedFlowerRackTest(async (outDir) => {
    configureFlowerRackOnlyEnv(outDir, {
      settings: {
        flowerRackTargetArtId: 300108,
        flowerRackAutoSelectTargetArt: true,
      },
    });
    const runFlowerRackOnlyAutoLoop = await loadFlowerRackRunner();
    for (const [label, patch, settings] of [
      ["changed target", {}, null],
      ["wrong phase", { FLOWER_RACK_ONLY_PHASE: "sell" }, { flowerRackTargetArtId: null, flowerRackAutoSelectTargetArt: true }],
    ]) {
      if (settings) {
        fs.writeFileSync(
          process.env.PROFILE_SETTINGS_PATH,
          JSON.stringify({
            ...VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
            experienceGuardThresholdPercent: 0,
            ...settings,
          }),
          "utf8",
        );
      }
      Object.assign(process.env, patch);
      const requestLog = [];
      const ws = {
        async request(iface, args) {
          requestLog.push({ iface, args });
          return raw({});
        },
      };
      await assert.rejects(
        () => runFlowerRackOnlyAutoLoop(ws, "test-token", flowerRackSync(), {}),
        (error) => error.code === "AUTO_ONLY_FLOWER_RACK_PLAN_UNSAFE" && error.reasons.length > 0,
        label,
      );
      assert.deepEqual(requestLog, [], label);
    }
  });
});
test("flower-rack stage resolver allows only exact 1-group/12-piece or 2-group/24-piece thresholds", () => {
  const base = {
    FLOWER_RACK_ONLY_PHASE: "make",
    AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "3000",
    AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "5",
  };
  const two = resolveFlowerRackOnlyStage({
    ...base,
    FLOWER_RACK_TARGET_GROUPS: "2",
    FLOWER_RACK_REQUIRED_ART_COUNT: "24",
  });
  assert.equal(two.mode, "twoRacks24");
  assert.equal(two.targetGroups, 2);
  assert.equal(two.requiredArtCount, 24);
  const single = resolveFlowerRackOnlyStage({
    ...base,
    FLOWER_RACK_TARGET_GROUPS: "1",
    FLOWER_RACK_REQUIRED_ART_COUNT: "12",
  });
  assert.equal(single.mode, "oneRack12");
  assert.equal(single.phase, "make");
  assert.equal(single.targetGroups, 1);
  assert.equal(single.requiredArtCount, 12);
  assert.equal(single.maxBusinessActions, 1);
  assert.equal(single.maxQueueRequests, 5);
  assert.deepEqual(single.allowedIfaces, ["gs.flowerArt.makeFlowerArt"]);
  const singleCollect = resolveFlowerRackOnlyStage({
    ...base,
    FLOWER_RACK_ONLY_PHASE: "collect",
    AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "6",
    FLOWER_RACK_TARGET_GROUPS: "1",
    FLOWER_RACK_REQUIRED_ART_COUNT: "12",
  });
  assert.equal(singleCollect.mode, "oneRack12");
  assert.equal(singleCollect.phase, "collect");
  assert.equal(singleCollect.maxQueueRequests, 6);

  for (const [targetGroups, requiredArtCount] of [
    ["1", "24"],
    ["2", "12"],
    ["3", "24"],
    ["2", "36"],
    ["3", "36"],
    ["0", "0"],
    ["1", "0"],
    ["1.5", "18"],
    ["", "12"],
    ["1", ""],
  ]) {
    assert.throws(
      () => resolveFlowerRackOnlyStage({
        ...base,
        FLOWER_RACK_TARGET_GROUPS: targetGroups,
        FLOWER_RACK_REQUIRED_ART_COUNT: requiredArtCount,
      }),
      (error) => error.code === "AUTO_ONLY_FLOWER_RACK_SETUP_UNSAFE" && error.reasons.length > 0,
      JSON.stringify({ targetGroups, requiredArtCount }),
    );
  }
  assert.throws(
    () => resolveFlowerRackOnlyStage({
      ...base,
      FLOWER_RACK_TARGET_GROUPS: "1",
      FLOWER_RACK_REQUIRED_ART_COUNT: "12",
      AUTO_HANDLE_FLOWER_RACK: "0",
    }),
    (error) => error.code === "AUTO_ONLY_FLOWER_RACK_SETUP_UNSAFE" && error.reasons.length > 0,
  );
});

test("flower-rack plan assertion accepts exact single-rack 1x12 make/sell/collect and default-off noop", () => {
  const mode = "oneRack12";
  const fixedSettings = { flowerRackTargetArtId: 300206, flowerRackAutoSelectTargetArt: false };
  const options = {
    nowMs: FIXED_NOW_MS,
    targetGroups: 1,
    requiredArtCount: 12,
    settings: fixedSettings,
  };
  const makeStatus = summarizeFlowerRackStatus(flowerRackSync(), options);
  assert.equal(makeStatus.targetArt.targetGroups, 1);
  assert.equal(makeStatus.targetArt.need, 12);
  assert.equal(makeStatus.targetArt.makeNeededCount, 12);
  assert.equal(makeStatus.targetArt.availableAfterMake, 12);
  assert.equal(makeStatus.targetArt.sellableGroups, 1);
  const makeActions = assertFlowerRackOnlyPlan(makeStatus, "make", mode);
  assert.equal(makeActions.length, 1);
  assert.deepEqual(makeActions[0].args, {
    vaseId: 3002,
    flowersIds: [23006, 23007, 23005],
    num: 12,
  });
  const previewSell = makeStatus.actions.find((action) => action.type === "sell");
  assert.ok(previewSell);
  assert.deepEqual(previewSell.args.sellMap, { 1: [300206, 12] });

  const sellStatus = summarizeFlowerRackStatus(
    flowerRackSync({ bag: { ...MAKING_FLOWERS, 300206: 12 } }),
    options,
  );
  assert.equal(sellStatus.targetArt.have, 12);
  assert.equal(sellStatus.targetArt.makeNeededCount, 0);
  assert.equal(sellStatus.targetArt.availableAfterMake, 12);
  assert.equal(sellStatus.targetArt.sellableGroups, 1);
  const sellActions = assertFlowerRackOnlyPlan(sellStatus, "sell", mode);
  assert.equal(sellActions.length, 1);
  assert.deepEqual(sellActions[0].args, { sellMap: { 1: [300206, 12] } });
  assert.deepEqual(Object.keys(sellActions[0].args.sellMap), ["1"]);

  const offSettings = { flowerRackTargetArtId: null, flowerRackAutoSelectTargetArt: false };
  const collectOptions = {
    nowMs: FIXED_NOW_MS,
    targetGroups: 1,
    requiredArtCount: 12,
    settings: offSettings,
  };
  const collectOkEnv = { FLOWER_RACK_ALLOW_DOUBLE_GOLD: "1" };
  const oneRackStatus = summarizeFlowerRackStatus(
    doubleGoldActiveFlowerRackSync({
      bag: { ...MAKING_FLOWERS, 300206: 0 },
      rackMap: singleCollectableRackMap(),
    }),
    collectOptions,
  );
  assert.equal(oneRackStatus.rows[0].collectable, true);
  assert.equal(oneRackStatus.rows[1].empty, true);
  const oneRackActions = assertFlowerRackOnlyPlan(oneRackStatus, "collect", mode, collectOkEnv);
  assert.equal(oneRackActions.length, 1);
  assert.equal(oneRackActions[0].iface, "gs.flowerRack.recvSellMoney");
  assert.deepEqual(oneRackActions[0].args, { rackId: 1 });

  const secondRackOnlyStatus = summarizeFlowerRackStatus(
    doubleGoldActiveFlowerRackSync({
      bag: { ...MAKING_FLOWERS, 300206: 0 },
      rackMap: {
        1: { rackId: 1 },
        2: {
          rackId: 2,
          iid: 300206,
          num: 12,
          sellStartTime: "2026-12-23T23:00:00.000Z",
        },
      },
    }),
    collectOptions,
  );
  const secondRackOnlyActions = assertFlowerRackOnlyPlan(secondRackOnlyStatus, "collect", mode, collectOkEnv);
  assert.equal(secondRackOnlyActions.length, 1);
  assert.deepEqual(secondRackOnlyActions[0].args, { rackId: 2 });

  const twoRackStatus = summarizeFlowerRackStatus(
    doubleGoldActiveFlowerRackSync({
      bag: { ...MAKING_FLOWERS, 300206: 0 },
      rackMap: collectableRackMap(),
    }),
    collectOptions,
  );
  const twoRackActions = assertFlowerRackOnlyPlan(twoRackStatus, "collect", mode, collectOkEnv);
  assert.equal(twoRackActions.length, 2);
  assert.deepEqual(
    twoRackActions.map((action) => action.args),
    [{ rackId: 1 }, { rackId: 2 }],
  );

  const offStatus = summarizeFlowerRackStatus(
    flowerRackSync({ bag: { ...MAKING_FLOWERS, 300206: 0 } }),
    collectOptions,
  );
  assert.equal(offStatus.targetArt.enabled, false);
  assert.deepEqual(assertFlowerRackOnlyPlan(offStatus, "make", mode), []);
  assert.throws(
    () => assertFlowerRackOnlyPlan(makeStatus, "make", "unknownMode"),
    (error) => error.code === "AUTO_ONLY_FLOWER_RACK_PLAN_UNSAFE" && error.reasons.length > 0,
  );
});

test("single-rack make plan still rejects wrong counts, art, args, two-rack sell preview and extra actions", () => {
  const mode = "oneRack12";
  const status = summarizeFlowerRackStatus(flowerRackSync(), {
    nowMs: FIXED_NOW_MS,
    targetGroups: 1,
    requiredArtCount: 12,
    settings: { flowerRackTargetArtId: 300206, flowerRackAutoSelectTargetArt: false },
  });
  const makeAction = status.actions.find((action) => action.type === "makeFlowerArt");
  const sellAction = status.actions.find((action) => action.type === "sell");
  assert.ok(makeAction);
  assert.ok(sellAction);
  const withMakeArgs = (args) => ({
    ...status,
    actions: status.actions.map((action) => (
      action.type === "makeFlowerArt"
        ? { ...action, args: { ...action.args, ...args } }
        : action
    )),
  });
  const tampered = [
    { ...status, targetArt: { ...status.targetArt, targetGroups: 2 } },
    { ...status, targetArt: { ...status.targetArt, need: 24 } },
    { ...status, targetArt: { ...status.targetArt, artId: 300205 } },
    { ...status, targetArt: { ...status.targetArt, targetArtSource: "none" } },
    { ...status, targetArt: { ...status.targetArt, makeNeededCount: 24 } },
    withMakeArgs({ num: 24 }),
    withMakeArgs({ vaseId: 3001 }),
    withMakeArgs({ flowersIds: [23007, 23006, 23005] }),
    {
      ...status,
      actions: status.actions.map((action) => (
        action.type === "sell"
          ? { ...action, args: { sellMap: { 1: [300206, 12], 2: [300206, 12] } } }
          : action
      )),
    },
    {
      ...status,
      actions: status.actions.map((action) => (
        action.type === "makeFlowerArt" ? { ...action, iface: "gs.usr.share" } : action
      )),
    },
    { ...status, actions: [...status.actions, { ...sellAction }] },
    {
      ...status,
      actions: [
        ...status.actions,
        {
          type: "recvSellMoney",
          iface: "gs.flowerRack.recvSellMoney",
          args: { rackId: 1 },
          rackId: 1,
        },
      ],
    },
  ];
  for (const candidate of tampered) {
    assert.throws(
      () => assertFlowerRackOnlyPlan(candidate, "make", mode),
      (error) => error.code === "AUTO_ONLY_FLOWER_RACK_PLAN_UNSAFE" && error.reasons.length > 0,
    );
  }
});

test("single-rack sell plan still rejects two-rack or wrong sellMap, wrong iface and missing or extra actions", () => {
  const mode = "oneRack12";
  const status = summarizeFlowerRackStatus(
    flowerRackSync({ bag: { ...MAKING_FLOWERS, 300206: 12 } }),
    {
      nowMs: FIXED_NOW_MS,
      targetGroups: 1,
      requiredArtCount: 12,
      settings: { flowerRackTargetArtId: 300206, flowerRackAutoSelectTargetArt: false },
    },
  );
  const action = status.actions.find((item) => item.type === "sell");
  assert.ok(action);
  const withSellMap = (sellMap) => ({
    ...status,
    actions: [{ ...action, args: { sellMap } }],
  });
  const tampered = [
    withSellMap({ 1: [300206, 12], 2: [300206, 12] }),
    withSellMap({ 2: [300206, 12] }),
    withSellMap({ 1: [300206, 11] }),
    withSellMap({ 1: [300205, 12] }),
    { ...status, actions: [{ ...action, iface: "gs.flowerRack.recvSellMoney" }] },
    { ...status, actions: [...status.actions, { ...action }] },
    { ...status, actions: [] },
    { ...status, targetArt: { ...status.targetArt, artId: 300205 } },
    { ...status, targetArt: { ...status.targetArt, have: 24 } },
    { ...status, targetArt: { ...status.targetArt, sellableGroups: 2 } },
  ];
  for (const candidate of tampered) {
    assert.throws(
      () => assertFlowerRackOnlyPlan(candidate, "sell", mode),
      (error) => error.code === "AUTO_ONLY_FLOWER_RACK_PLAN_UNSAFE" && error.reasons.length > 0,
    );
  }
});

test("single-rack collect plan still rejects wrong rack or iface, bad rows, missing or extra actions", () => {
  const mode = "oneRack12";
  const options = {
    nowMs: FIXED_NOW_MS,
    targetGroups: 1,
    requiredArtCount: 12,
    settings: { flowerRackTargetArtId: null, flowerRackAutoSelectTargetArt: false },
  };
  const oneStatus = summarizeFlowerRackStatus(
    doubleGoldActiveFlowerRackSync({
      bag: { ...MAKING_FLOWERS, 300206: 0 },
      rackMap: singleCollectableRackMap(),
    }),
    options,
  );
  const oneAction = oneStatus.actions.find((item) => item.type === "recvSellMoney");
  assert.ok(oneAction);
  const twoStatus = summarizeFlowerRackStatus(
    doubleGoldActiveFlowerRackSync({
      bag: { ...MAKING_FLOWERS, 300206: 0 },
      rackMap: collectableRackMap(),
    }),
    options,
  );
  assert.equal(twoStatus.actions.length, 2);
  const secondAction = {
    type: "recvSellMoney",
    iface: "gs.flowerRack.recvSellMoney",
    args: { rackId: 2 },
    rackId: 2,
  };
  const tampered = [
    { ...oneStatus, actions: [{ ...oneAction, args: { rackId: 2 } }] },
    { ...oneStatus, actions: [{ ...oneAction, iface: "gs.flowerRack.sellOneKey" }] },
    { ...oneStatus, actions: [...oneStatus.actions, secondAction] },
    { ...oneStatus, actions: [] },
    {
      ...oneStatus,
      rows: oneStatus.rows.map((row, index) => (
        index === 0 ? { ...row, artId: 300205 } : row
      )),
    },
    {
      ...oneStatus,
      rows: oneStatus.rows.map((row, index) => (
        index === 0 ? { ...row, remainingMs: 1 } : row
      )),
    },
    {
      ...oneStatus,
      rows: oneStatus.rows.map((row, index) => (
        index === 1 ? { ...row, empty: false, selling: true, collectable: false } : row
      )),
    },
    { ...twoStatus, actions: [...twoStatus.actions].reverse() },
    { ...twoStatus, actions: [twoStatus.actions[0]] },
  ];
  for (const candidate of tampered) {
    assert.throws(
      () => assertFlowerRackOnlyPlan(candidate, "collect", mode, { FLOWER_RACK_ALLOW_DOUBLE_GOLD: "1" }),
      (error) => error.code === "AUTO_ONLY_FLOWER_RACK_PLAN_UNSAFE" && error.reasons.length > 0,
    );
  }
});
test("single-rack profile-fixed 300206 make phase sends only makeFlowerArt x12", async () => {
  await withIsolatedFlowerRackTest(async (outDir) => {
    const { settingsPath } = configureFlowerRackOnlyEnv(outDir, {
      settings: { flowerRackTargetArtId: 300206, flowerRackAutoSelectTargetArt: false },
      env: {
        FLOWER_RACK_TARGET_GROUPS: "1",
        FLOWER_RACK_REQUIRED_ART_COUNT: "12",
      },
    });
    const beforeSettings = fs.readFileSync(settingsPath, "utf8");
    const runFlowerRackOnlyAutoLoop = await loadFlowerRackRunner();
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.flowerArt.makeFlowerArt") return raw({});
        throw new Error("unexpected iface");
      },
    };
    const next = await runFlowerRackOnlyAutoLoop(ws, "test-token", flowerRackSync(), {});
    assert.deepEqual(requestLog, [{
      iface: "gs.flowerArt.makeFlowerArt",
      args: { vaseId: 3002, flowersIds: [23006, 23007, 23005], num: 12 },
    }]);
    assert.equal(next.$usrTot.data.bag[23006], 472);
    assert.equal(next.$usrTot.data.bag[23007], 458);
    assert.equal(next.$usrTot.data.bag[23005], 477);
    const summary = readSummary(outDir);
    assert.equal(summary.autoOnly, "flower-rack");
    assert.equal(summary.flowerRackActionCount, 1);
    assert.equal(summary.flowerRackMakeActionCount, 1);
    assert.equal(summary.flowerRackMadeCount, 12);
    assert.equal(summary.flowerRackShelvedCount, 0);
    assert.equal(summary.flowerRackGoldReceivedCount, 0);
    assert.equal(fs.readFileSync(settingsPath, "utf8"), beforeSettings);
  });
});

test("single-rack profile-fixed 300206 sell phase sends only one-rack sellMap x12", async () => {
  await withIsolatedFlowerRackTest(async (outDir) => {
    const { settingsPath } = configureFlowerRackOnlyEnv(outDir, {
      settings: { flowerRackTargetArtId: 300206, flowerRackAutoSelectTargetArt: false },
      env: {
        FLOWER_RACK_ONLY_PHASE: "sell",
        FLOWER_RACK_TARGET_GROUPS: "1",
        FLOWER_RACK_REQUIRED_ART_COUNT: "12",
      },
    });
    const beforeSettings = fs.readFileSync(settingsPath, "utf8");
    const runFlowerRackOnlyAutoLoop = await loadFlowerRackRunner();
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.flowerRack.sellOneKey") return raw({});
        throw new Error("unexpected iface");
      },
    };
    const sync = flowerRackSync({ bag: { ...MAKING_FLOWERS, 300206: 12 } });
    const next = await runFlowerRackOnlyAutoLoop(ws, "test-token", sync, {});
    assert.deepEqual(requestLog, [{
      iface: "gs.flowerRack.sellOneKey",
      args: { sellMap: { 1: [300206, 12] } },
    }]);
    assert.equal(next.$usrTot.data.bag[300206], 0);
    const summary = readSummary(outDir);
    assert.equal(summary.autoOnly, "flower-rack");
    assert.equal(summary.flowerRackShelvedCount, 1);
    assert.equal(summary.flowerRackActionCount, 1);
    assert.equal(summary.flowerRackMakeActionCount, 0);
    assert.equal(summary.flowerRackGoldReceivedCount, 0);
    assert.equal(fs.readFileSync(settingsPath, "utf8"), beforeSettings);
  });
});

test("single-rack collect phase sends only recvSellMoney for one actual collectable rack", async () => {
  await withIsolatedFlowerRackTest(async (outDir) => {
    const { settingsPath } = configureFlowerRackOnlyEnv(outDir, {
      settings: { flowerRackAutoSelectTargetArt: false },
      env: {
        FLOWER_RACK_ONLY_PHASE: "collect",
        FLOWER_RACK_TARGET_GROUPS: "1",
        FLOWER_RACK_REQUIRED_ART_COUNT: "12",
        AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "6",
        FLOWER_RACK_ALLOW_DOUBLE_GOLD: "1",
      },
    });
    const beforeSettings = fs.readFileSync(settingsPath, "utf8");
    const runFlowerRackOnlyAutoLoop = await loadFlowerRackRunner();
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.flowerRack.recvSellMoney") return raw({});
        throw new Error("unexpected iface");
      },
    };
    const sync = doubleGoldActiveFlowerRackSync({
      bag: { ...MAKING_FLOWERS, 300206: 0 },
      rackMap: singleCollectableRackMap(),
    });
    await runFlowerRackOnlyAutoLoop(ws, "test-token", sync, {});
    assert.deepEqual(requestLog, [{
      iface: "gs.flowerRack.recvSellMoney",
      args: { rackId: 1 },
    }]);
    const summary = readSummary(outDir);
    assert.equal(summary.autoOnly, "flower-rack");
    assert.equal(summary.flowerRackGoldReceivedCount, 1);
    assert.equal(summary.flowerRackActionCount, 1);
    assert.equal(summary.flowerRackMakeActionCount, 0);
    assert.equal(summary.flowerRackShelvedCount, 0);
    assert.equal(fs.readFileSync(settingsPath, "utf8"), beforeSettings);
  });
});

test("single-rack collect phase sends only recvSellMoney for two actual collectable racks", async () => {
  await withIsolatedFlowerRackTest(async (outDir) => {
    const { settingsPath } = configureFlowerRackOnlyEnv(outDir, {
      settings: { flowerRackAutoSelectTargetArt: false },
      env: {
        FLOWER_RACK_ONLY_PHASE: "collect",
        FLOWER_RACK_TARGET_GROUPS: "1",
        FLOWER_RACK_REQUIRED_ART_COUNT: "12",
        AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "6",
        FLOWER_RACK_ALLOW_DOUBLE_GOLD: "1",
      },
    });
    const beforeSettings = fs.readFileSync(settingsPath, "utf8");
    const runFlowerRackOnlyAutoLoop = await loadFlowerRackRunner();
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.flowerRack.recvSellMoney") return raw({});
        throw new Error("unexpected iface");
      },
    };
    const sync = doubleGoldActiveFlowerRackSync({
      bag: { ...MAKING_FLOWERS, 300206: 0 },
      rackMap: collectableRackMap(),
    });
    await runFlowerRackOnlyAutoLoop(ws, "test-token", sync, {});
    assert.deepEqual(requestLog, [
      { iface: "gs.flowerRack.recvSellMoney", args: { rackId: 1 } },
      { iface: "gs.flowerRack.recvSellMoney", args: { rackId: 2 } },
    ]);
    const summary = readSummary(outDir);
    assert.equal(summary.autoOnly, "flower-rack");
    assert.equal(summary.flowerRackGoldReceivedCount, 2);
    assert.equal(summary.flowerRackActionCount, 2);
    assert.equal(summary.flowerRackMakeActionCount, 0);
    assert.equal(summary.flowerRackShelvedCount, 0);
    assert.equal(fs.readFileSync(settingsPath, "utf8"), beforeSettings);
  });
});

test("single-rack default-off gate sends zero requests and leaves settings untouched", async () => {
  await withIsolatedFlowerRackTest(async (outDir) => {
    const { settingsPath, originalSettings } = configureFlowerRackOnlyEnv(outDir, {
      settings: { flowerRackAutoSelectTargetArt: false },
      env: {
        FLOWER_RACK_TARGET_GROUPS: "1",
        FLOWER_RACK_REQUIRED_ART_COUNT: "12",
      },
    });
    const before = fs.readFileSync(settingsPath, "utf8");
    const runFlowerRackOnlyAutoLoop = await loadFlowerRackRunner();
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        throw new Error("unexpected business request");
      },
    };
    const result = await runFlowerRackOnlyAutoLoop(ws, "test-token", flowerRackSync(), {});
    assert.deepEqual(requestLog, []);
    assert.deepEqual(result.$usrTot.data.bag, flowerRackSync().$usrTot.data.bag);
    const summary = readSummary(outDir);
    assert.equal(summary.autoOnly, "flower-rack");
    assert.equal(summary.flowerRackActionCount, 0);
    assert.equal(summary.flowerRackMakeActionCount, 0);
    assert.equal(summary.flowerRackMadeCount, 0);
    assert.equal(summary.flowerRackShelvedCount, 0);
    assert.equal(summary.flowerRackGoldReceivedCount, 0);
    assert.equal(fs.readFileSync(settingsPath, "utf8"), before);
    assert.deepEqual(JSON.parse(fs.readFileSync(settingsPath, "utf8")), originalSettings);
  });
});
