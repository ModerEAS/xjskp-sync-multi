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
      env: { FLOWER_RACK_ONLY_PHASE: "collect", AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "6" },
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
    const sync = flowerRackSync({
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
      env: { FLOWER_RACK_ONLY_PHASE: "collect", AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "6" },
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
        flowerRackSync({ rackMap: collectableRackMap() }),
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
      env: { FLOWER_RACK_ONLY_PHASE: "collect", AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "6" },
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
        flowerRackSync({ rackMap: collectableRackMap() }),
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
