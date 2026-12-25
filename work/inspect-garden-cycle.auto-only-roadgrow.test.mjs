import { AUTO_ONLY_EARLY_ROUTE_GATES } from "./auto-only-route-dispatch-line.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { AUTOMATION_GAME_CONTRACT } from "./automation-game-contract.mjs";
import { classifyExperienceInterface } from "./experience-settlement.mjs";
import {
  ROADGROW_ONLY_IFACE,
  ROADGROW_ONLY_TARGET_ID,
  planRoadGrowOnlyProbe,
  resolveRoadGrowOnlyStatePath,
  runRoadGrowOnlyProbe,
} from "./roadgrow-only-gate.mjs";
import {
  VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
  assignCycleEnv,
  cycleTestSettingsPath,
  makeSync,
  raw,
} from "./fixtures/cycle-test-helpers.mjs";
import { createRequestQueue, runWithRequestQueue } from "./request-queue.mjs";

const FIXED_NOW_MS = Date.parse("2026-12-24T04:00:00.000Z");
const TEST_PROFILE_ID = "cycle-test-account";
let importSeq = 0;

function roadGrowSync(roadGrow = undefined) {
  const sync = makeSync({}, 0);
  if (roadGrow !== undefined) sync.roadGrow = roadGrow;
  return sync;
}

function configureRoadGrowOnlyEnv(outDir, { env = {} } = {}) {
  const settingsPath = cycleTestSettingsPath(outDir);
  fs.writeFileSync(settingsPath, JSON.stringify({
    ...VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
    experienceGuardThresholdPercent: 0,
  }), "utf8");
  delete process.env.TEAM_ORDER_STOP_PATH;
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_ONLY: "roadgrow",
    ACTION: "auto-loop",
    MAX_CYCLES: "1",
    ...env,
  });
  return settingsPath;
}

async function withIsolatedRoadGrowTest(fn) {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "auto-only-roadgrow-"));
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

async function loadRoadGrowRunner() {
  importSeq += 1;
  const mod = await import(
    `./inspect-garden-dryrun.mjs?auto-only-roadgrow-runner=${importSeq}`
  );
  return mod.runRoadGrowOnlyAutoLoop;
}

function readState(statePath) {
  return JSON.parse(fs.readFileSync(statePath, "utf8"));
}

test("roadgrow gate resolver enables only the exact once tuple; whitelist adds roadgrow (scan covered separately)", async () => {
  const {
    assertAutoOnlyValueKnown,
    assertRegularGardenCycleAllowed,
    resolveFlowerRackOnlyAutoLoop,
    resolvePearlOnlyAutoLoop,
    resolveRoadGrowOnlyAutoLoop,
  } = await import("./automation-settings-readers.mjs");

  const disabled = { requested: false, enabled: false, reason: null };
  assert.deepEqual(resolveRoadGrowOnlyAutoLoop({}), disabled);
  assert.deepEqual(resolveRoadGrowOnlyAutoLoop({
    AUTO_ONLY: "pearl", ACTION: "auto-loop", MAX_CYCLES: "1",
  }), disabled);
  assert.deepEqual(resolveRoadGrowOnlyAutoLoop({
    AUTO_ONLY: "flower-rack", ACTION: "auto-loop", MAX_CYCLES: "1",
  }), disabled);
  assert.deepEqual(resolveRoadGrowOnlyAutoLoop({
    AUTO_ONLY: "roadgrow", ACTION: "auto-loop", MAX_CYCLES: "1",
  }), {
    requested: true,
    enabled: true,
    reason: "roadgrow-only-single-cycle",
  });

  for (const unsafeEnv of [
    { AUTO_ONLY: "roadgrow", MAX_CYCLES: "1" },
    { AUTO_ONLY: "roadgrow", ACTION: "auto-loop" },
    { AUTO_ONLY: "roadgrow", ACTION: "auto-loop", MAX_CYCLES: "0" },
    { AUTO_ONLY: "roadgrow", ACTION: "auto-loop", MAX_CYCLES: "2" },
    { AUTO_ONLY: "roadgrow", ACTION: "loop", MAX_CYCLES: "1" },
    { AUTO_ONLY: "roadgrow", ACTION: "watch", MAX_CYCLES: "1" },
    { AUTO_ONLY: "roadgrow", ACTION: "orders-status", MAX_CYCLES: "1" },
  ]) {
    assert.throws(
      () => resolveRoadGrowOnlyAutoLoop(unsafeEnv),
      (error) => error.code === "AUTO_ONLY_ROADGROW_UNSAFE" && error.reasons.length > 0,
      JSON.stringify(unsafeEnv),
    );
  }

  // 旧门行为不变：其它 AUTO_ONLY 值仍返回未启用，不被 roadgrow 抢路由。
  assert.equal(resolvePearlOnlyAutoLoop({
    AUTO_ONLY: "roadgrow", ACTION: "auto-loop", MAX_CYCLES: "1",
  }).enabled, false);
  assert.equal(resolveFlowerRackOnlyAutoLoop({
    AUTO_ONLY: "roadgrow", ACTION: "auto-loop", MAX_CYCLES: "1",
  }).enabled, false);

  // 未知 AUTO_ONLY 启动前拒绝的白名单新增 roadgrow；roadgrow-scan 的独立白名单在 scan 测试覆盖。
  const assertKnown = (env) => assert.doesNotThrow(() => assertAutoOnlyValueKnown(env));
  assertKnown({});
  assertKnown({ AUTO_ONLY: "" });
  assertKnown({ AUTO_ONLY: "pearl" });
  assertKnown({ AUTO_ONLY: "flower-rack" });
  assertKnown({ AUTO_ONLY: "roadgrow" });
  for (const value of ["road-grow", "RoadGrow", "roadgrow ", "unsupported-value-must-be-ignored"]) {
    assert.throws(
      () => assertAutoOnlyValueKnown({ AUTO_ONLY: value }),
      (error) => error.code === "AUTO_ONLY_UNKNOWN" && /AUTO_ONLY/.test(error.message),
      value,
    );
  }

  assert.doesNotThrow(() => assertRegularGardenCycleAllowed({}));
  assert.throws(
    () => assertRegularGardenCycleAllowed({ AUTO_ONLY: "roadgrow" }),
    (error) => error.code === "AUTO_ONLY_ROADGROW_REGULAR_CYCLE_FORBIDDEN",
  );
  assert.throws(
    () => assertRegularGardenCycleAllowed({ AUTO_ONLY: "pearl" }),
    (error) => error.code === "AUTO_ONLY_PEARL_REGULAR_CYCLE_FORBIDDEN",
  );
  assert.throws(
    () => assertRegularGardenCycleAllowed({ AUTO_ONLY: "flower-rack" }),
    (error) => error.code === "AUTO_ONLY_FLOWER_RACK_REGULAR_CYCLE_FORBIDDEN",
  );
});

test("without AUTO_ONLY all five gates stay off and the regular cycle guard is unchanged", async () => {
  const {
    assertRegularGardenCycleAllowed,
    resolveFlowerRackOnlyAutoLoop,
    resolvePearlOnlyAutoLoop,
    resolveRoadGrowBoxAutoLoop,
    resolveRoadGrowOnlyAutoLoop,
    resolveRoadGrowScanAutoLoop,
  } = await import("./automation-settings-readers.mjs");
  const env = { ACTION: "auto-loop", MAX_CYCLES: "1" };
  const disabled = { requested: false, enabled: false, reason: null };
  assert.deepEqual(resolveRoadGrowOnlyAutoLoop(env), disabled);
  assert.deepEqual(resolveRoadGrowScanAutoLoop(env), disabled);
  assert.deepEqual(resolveRoadGrowBoxAutoLoop(env), disabled);
  assert.deepEqual(resolvePearlOnlyAutoLoop(env), disabled);
  assert.deepEqual(resolveFlowerRackOnlyAutoLoop(env), disabled);
  assert.doesNotThrow(() => assertRegularGardenCycleAllowed(env));
  // 旧契约：AUTO_ONLY 为空字符串与未设置同义。
  assert.deepEqual(resolveRoadGrowOnlyAutoLoop({ ...env, AUTO_ONLY: "" }), disabled);
  assert.deepEqual(resolveRoadGrowScanAutoLoop({ ...env, AUTO_ONLY: "" }), disabled);
  assert.deepEqual(resolveRoadGrowBoxAutoLoop({ ...env, AUTO_ONLY: "" }), disabled);
});

test("AUTO_ONLY=roadgrow non-once fails before login and never falls back to a regular cycle", async () => {
  await withIsolatedRoadGrowTest(async (outDir) => {
    configureRoadGrowOnlyEnv(outDir);
    importSeq += 1;
    const { runAutomationSession } = await import(
      `./inspect-garden-dryrun.mjs?auto-only-roadgrow-main-guard=${importSeq}`
    );
    for (const patch of [
      { ACTION: "auto-loop", MAX_CYCLES: "2" },
      { ACTION: "auto-loop", MAX_CYCLES: "0" },
      { ACTION: "loop", MAX_CYCLES: "1" },
      { ACTION: "watch", MAX_CYCLES: "1" },
      { ACTION: "orders-status", MAX_CYCLES: "1" },
      { ACTION: "auto-loop", MAX_CYCLES: "" },
    ]) {
      Object.assign(process.env, patch);
      await assert.rejects(
        () => runAutomationSession({}),
        (error) => error.code === "AUTO_ONLY_ROADGROW_UNSAFE" && error.reasons.length > 0,
        JSON.stringify(patch),
      );
    }
    Object.assign(process.env, { ACTION: "auto-loop", MAX_CYCLES: "1" });
  });
});

test("runGardenCycle fails closed whenever AUTO_ONLY=roadgrow is set", async () => {
  await withIsolatedRoadGrowTest(async (outDir) => {
    configureRoadGrowOnlyEnv(outDir);
    importSeq += 1;
    const { runGardenCycle } = await import(
      `./inspect-garden-dryrun.mjs?auto-only-roadgrow-cycle-guard=${importSeq}`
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
        }, "test-token", roadGrowSync({ progress: { 1000: 1 }, recvMap: {} }), 1),
        (error) => error.code === "AUTO_ONLY_ROADGROW_REGULAR_CYCLE_FORBIDDEN",
      );
      assert.deepEqual(requestLog, []);
    }
  });
});

test("roadgrow-only runner refuses to run when the gate is not enabled", async () => {
  await withIsolatedRoadGrowTest(async (outDir) => {
    configureRoadGrowOnlyEnv(outDir);
    delete process.env.AUTO_ONLY;
    const runRoadGrowOnlyAutoLoop = await loadRoadGrowRunner();
    const requestLog = [];
    await assert.rejects(
      () => runRoadGrowOnlyAutoLoop({
        async request(iface, args) {
          requestLog.push({ iface, args });
          return raw({});
        },
      }, "test-token", roadGrowSync({ progress: { 1000: 1 }, recvMap: {} }), {}),
      (error) => error.code === "AUTO_ONLY_ROADGROW_GATE_REQUIRED",
    );
    assert.deepEqual(requestLog, []);
  });
});

test("planner: only confirmed progress + known unclaimed ledger is eligible; unknown is blocked", () => {
  const eligibleCases = [
    [{ progress: { 1000: 1 }, recvMap: {} }, "threshold exactly 1 / empty ledger"],
    [{ progress: { 1000: 7 }, recvMap: { 10000001: 0 } }, "explicit falsy target"],
    [{ progress: { 1000: 7 }, recvMap: { 10000001: false, 10000002: 1 } }, "other task claimed only"],
    [{ progress: { 1000: 3 }, recvMap: { 10000002: 1 } }, "target key absent"],
  ];
  for (const [roadGrow, label] of eligibleCases) {
    const decision = planRoadGrowOnlyProbe(roadGrowSync(roadGrow));
    assert.equal(decision.action, "recv", label);
    assert.equal(decision.phase, "eligible", label);
    assert.equal(decision.progressReached, true, label);
    assert.equal(decision.targetClaimed, false, label);
    assert.deepEqual(decision.reasons, [], label);
  }

  const conflictSync = {
    ...makeSync({}, 0),
    roadGrow: { progress: { 1000: 1 }, recvMap: {} },
    $roadGrow: { progress: { 1000: 2 }, recvMap: {} },
  };
  const blockedCases = [
    ["sync null", null, "sync-not-object"],
    ["roadgrow missing", makeSync({}, 0), "roadgrow-missing"],
    ["roadgrow invalid", { ...makeSync({}, 0), roadGrow: [] }, "roadgrow-invalid"],
    ["conflicting aliases", conflictSync, "roadgrow-conflict"],
    ["ledger missing", roadGrowSync({ progress: { 1000: 1 } }), "ledger-missing"],
    ["ledger invalid", roadGrowSync({ progress: { 1000: 1 }, recvMap: [] }), "ledger-invalid"],
    ["progress missing", roadGrowSync({ recvMap: {} }), "progress-missing"],
    ["progress invalid", roadGrowSync({ progress: [], recvMap: {} }), "progress-invalid"],
    ["progress bucket missing", roadGrowSync({ progress: { 1001: 1 }, recvMap: {} }), "progress-bucket-unknown"],
    ["progress bucket string", roadGrowSync({ progress: { 1000: "1" }, recvMap: {} }), "progress-bucket-unknown"],
    ["below threshold", roadGrowSync({ progress: { 1000: 0 }, recvMap: {} }), "progress-below-threshold"],
    ["negative progress", roadGrowSync({ progress: { 1000: -3 }, recvMap: {} }), "progress-below-threshold"],
  ];
  for (const [label, sync, reason] of blockedCases) {
    const decision = planRoadGrowOnlyProbe(sync);
    assert.equal(decision.action, "none", label);
    assert.equal(decision.phase, "preflight-blocked", label);
    assert.equal(decision.reasons.includes(reason), true, `${label}: ${decision.reasons.join(",")}`);
  }

  for (const recvMap of [{ 10000001: 1 }, { 10000001: true }, { 10000001: "1" }]) {
    const decision = planRoadGrowOnlyProbe(roadGrowSync({ progress: { 1000: 3 }, recvMap }));
    assert.equal(decision.action, "none");
    assert.equal(decision.phase, "already-claimed");
    assert.equal(decision.targetClaimed, true);
  }

  // 别名 $roadGrow 与两个别名内容一致时仍可判定，不是冲突。
  const aliasSync = { ...makeSync({}, 0), $roadGrow: { progress: { 1000: 1 }, recvMap: {} } };
  assert.equal(planRoadGrowOnlyProbe(aliasSync).phase, "eligible");
  const equalAliasSync = {
    ...makeSync({}, 0),
    roadGrow: { progress: { 1000: 1 }, recvMap: {} },
    $roadGrow: { progress: { 1000: 1 }, recvMap: {} },
  };
  assert.equal(planRoadGrowOnlyProbe(equalAliasSync).phase, "eligible");
});

test("no ledger, unknown progress, conflict and already-claimed all send zero requests", async () => {
  await withIsolatedRoadGrowTest(async (outDir) => {
    const settingsPath = configureRoadGrowOnlyEnv(outDir);
    const statePath = resolveRoadGrowOnlyStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    const runRoadGrowOnlyAutoLoop = await loadRoadGrowRunner();
    const cases = [
      ["no ledger", roadGrowSync({ progress: { 1000: 3 } }), "preflight-blocked"],
      ["no progress", roadGrowSync({ recvMap: {} }), "preflight-blocked"],
      ["below progress", roadGrowSync({ progress: { 1000: 0 }, recvMap: {} }), "preflight-blocked"],
      ["conflict", { ...makeSync({}, 0), roadGrow: { progress: { 1000: 1 }, recvMap: {} }, $roadGrow: { progress: { 1000: 2 }, recvMap: {} } }, "preflight-blocked"],
      ["already claimed", roadGrowSync({ progress: { 1000: 5 }, recvMap: { 10000001: 1 } }), "already-claimed"],
    ];
    for (const [label, sync, expectedPhase] of cases) {
      const requestLog = [];
      const ws = {
        async request(iface, args) {
          requestLog.push({ iface, args });
          throw new Error("must not send");
        },
      };
      const result = await runRoadGrowOnlyAutoLoop(ws, "test-token", sync, {});
      assert.deepEqual(requestLog, [], label);
      assert.equal(result.phase, expectedPhase, label);
      assert.equal(result.requestAttempted, false, label);
      assert.equal(result.attemptPhase, null, label);
      const state = readState(statePath);
      assert.equal(state.probe, null, label);
    }
  });
});

test("eligible unclaimed target sends exactly one recv after pending write, then never again", async () => {
  await withIsolatedRoadGrowTest(async (outDir) => {
    const settingsPath = configureRoadGrowOnlyEnv(outDir);
    const statePath = resolveRoadGrowOnlyStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    assert.equal(
      statePath,
      path.join(outDir, "runtime", "system", "roadgrow-gate", `${TEST_PROFILE_ID}.json`),
    );
    const runRoadGrowOnlyAutoLoop = await loadRoadGrowRunner();
    const requestLog = [];
    let stateSeenAtRequest = null;
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        stateSeenAtRequest = readState(statePath);
        return raw({ roadGrow: { progress: { 1000: 1 }, recvMap: { 10000001: 1 } } });
      },
    };
    const result = await runRoadGrowOnlyAutoLoop(
      ws, "test-token", roadGrowSync({ progress: { 1000: 1 }, recvMap: {} }), {},
    );
    assert.deepEqual(requestLog, [{ iface: ROADGROW_ONLY_IFACE, args: { id: ROADGROW_ONLY_TARGET_ID } }]);
    assert.equal(stateSeenAtRequest.probe.phase, "in-flight");
    assert.equal(stateSeenAtRequest.probe.iface, ROADGROW_ONLY_IFACE);
    assert.deepEqual(stateSeenAtRequest.probe.args, { id: ROADGROW_ONLY_TARGET_ID });
    assert.equal(stateSeenAtRequest.probe.budget, 1);
    assert.equal(typeof stateSeenAtRequest.probe.probeId, "string");
    assert.equal(result.phase, "confirmed");
    assert.equal(result.requestAttempted, true);
    const saved = readState(statePath);
    assert.equal(saved.probe.phase, "confirmed");
    assert.equal(saved.probe.probeId, stateSeenAtRequest.probe.probeId);
    assert.equal(saved.probe.targetClaimed, true);

    const secondRequestLog = [];
    const second = await runRoadGrowOnlyAutoLoop({
      async request(iface, args) {
        secondRequestLog.push({ iface, args });
        throw new Error("must not resend");
      },
    }, "test-token", roadGrowSync({ progress: { 1000: 1 }, recvMap: {} }), {});
    assert.deepEqual(secondRequestLog, []);
    assert.equal(second.phase, "state-blocked");
    assert.equal(second.attemptPhase, "confirmed");
    assert.equal(second.requestAttempted, false);
  });
});

test("business rejection marks rejected and never retries", async () => {
  await withIsolatedRoadGrowTest(async (outDir) => {
    const settingsPath = configureRoadGrowOnlyEnv(outDir);
    const statePath = resolveRoadGrowOnlyStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    const runRoadGrowOnlyAutoLoop = await loadRoadGrowRunner();
    let calls = 0;
    const ws = {
      async request(iface, args) {
        calls += 1;
        assert.equal(iface, ROADGROW_ONLY_IFACE);
        assert.deepEqual(args, { id: ROADGROW_ONLY_TARGET_ID });
        const error = new Error("simulated business rejection");
        error.errMsg = { code: 1234, msg: "redacted-in-test" };
        error.automationClassification = { category: "business-rejected" };
        throw error;
      },
    };
    const first = await runRoadGrowOnlyAutoLoop(
      ws, "test-token", roadGrowSync({ progress: { 1000: 1 }, recvMap: {} }), {},
    );
    assert.equal(calls, 1);
    assert.equal(first.phase, "rejected");
    assert.equal(first.requestAttempted, true);
    const saved = readState(statePath);
    assert.equal(saved.probe.phase, "rejected");
    let secondCalls = 0;
    const second = await runRoadGrowOnlyAutoLoop({
      async request() {
        secondCalls += 1;
        return raw({ roadGrow: { progress: { 1000: 1 }, recvMap: { 10000001: 1 } } });
      },
    }, "test-token", roadGrowSync({ progress: { 1000: 1 }, recvMap: {} }), {});
    assert.equal(secondCalls, 0);
    assert.equal(second.phase, "state-blocked");
    assert.equal(second.attemptPhase, "rejected");
  });
});

test("transport/unknown outcome marks delivery-unknown and never retries", async () => {
  await withIsolatedRoadGrowTest(async (outDir) => {
    const settingsPath = configureRoadGrowOnlyEnv(outDir);
    const statePath = resolveRoadGrowOnlyStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    const runRoadGrowOnlyAutoLoop = await loadRoadGrowRunner();
    let calls = 0;
    const first = await runRoadGrowOnlyAutoLoop({
      async request() {
        calls += 1;
        throw new Error("simulated timeout after dispatch");
      },
    }, "test-token", roadGrowSync({ progress: { 1000: 1 }, recvMap: {} }), {});
    assert.equal(calls, 1);
    assert.equal(first.phase, "delivery-unknown");
    assert.equal(readState(statePath).probe.phase, "delivery-unknown");
    let secondCalls = 0;
    const second = await runRoadGrowOnlyAutoLoop({
      async request() { secondCalls += 1; return raw({}); },
    }, "test-token", roadGrowSync({ progress: { 1000: 1 }, recvMap: {} }), {});
    assert.equal(secondCalls, 0);
    assert.equal(second.phase, "state-blocked");
    assert.equal(second.attemptPhase, "delivery-unknown");
  });
});

test("success response without recvMap confirmation is treated as unknown and never retried", async () => {
  await withIsolatedRoadGrowTest(async (outDir) => {
    const settingsPath = configureRoadGrowOnlyEnv(outDir);
    const statePath = resolveRoadGrowOnlyStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    const runRoadGrowOnlyAutoLoop = await loadRoadGrowRunner();
    let calls = 0;
    const first = await runRoadGrowOnlyAutoLoop({
      async request() { calls += 1; return raw({}); },
    }, "test-token", roadGrowSync({ progress: { 1000: 1 }, recvMap: {} }), {});
    assert.equal(calls, 1);
    assert.equal(first.phase, "delivery-unknown");
    assert.equal(first.requestAttempted, true);
    const saved = readState(statePath);
    assert.equal(saved.probe.phase, "delivery-unknown");
    let secondCalls = 0;
    const second = await runRoadGrowOnlyAutoLoop({
      async request() { secondCalls += 1; return raw({}); },
    }, "test-token", roadGrowSync({ progress: { 1000: 1 }, recvMap: {} }), {});
    assert.equal(secondCalls, 0);
    assert.equal(second.phase, "state-blocked");
  });
});

test("pending crash residue and corrupt state both block any request", async () => {
  await withIsolatedRoadGrowTest(async (outDir) => {
    const settingsPath = configureRoadGrowOnlyEnv(outDir);
    const statePath = resolveRoadGrowOnlyStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(statePath, JSON.stringify({
      version: 1,
      profileId: TEST_PROFILE_ID,
      probe: {
        probeId: "old-probe",
        phase: "prepared",
        iface: ROADGROW_ONLY_IFACE,
        args: { id: ROADGROW_ONLY_TARGET_ID },
        budget: 1,
      },
      lastObservation: null,
      updatedAt: null,
    }), "utf8");
    const runRoadGrowOnlyAutoLoop = await loadRoadGrowRunner();
    let calls = 0;
    const ws = {
      async request() { calls += 1; return raw({ roadGrow: { progress: { 1000: 1 }, recvMap: { 10000001: 1 } } }); },
    };
    const first = await runRoadGrowOnlyAutoLoop(
      ws, "test-token", roadGrowSync({ progress: { 1000: 1 }, recvMap: {} }), {},
    );
    assert.equal(calls, 0);
    assert.equal(first.phase, "state-blocked");
    assert.equal(first.attemptPhase, "prepared");

    fs.writeFileSync(statePath, "{not-json", "utf8");
    const second = await runRoadGrowOnlyAutoLoop(
      ws, "test-token", roadGrowSync({ progress: { 1000: 1 }, recvMap: {} }), {},
    );
    assert.equal(calls, 0);
    assert.equal(second.phase, "state-blocked");
    assert.equal(second.requestAttempted, false);
  });
});

test("probe refuses to send when no state path can be resolved", async () => {
  let calls = 0;
  const result = await runRoadGrowOnlyProbe({
    syncValue: roadGrowSync({ progress: { 1000: 1 }, recvMap: {} }),
    statePath: null,
    request: async () => { calls += 1; return { value: {} }; },
    log: () => {},
  });
  assert.equal(calls, 0);
  assert.equal(result.phase, "preflight-blocked");
  assert.equal(result.reasons.includes("state-path-unavailable"), true);
});

test("gs.roadGrow.recv is already in the frozen contract and no-experience classification", () => {
  const entry = AUTOMATION_GAME_CONTRACT.interfaces.find(
    (candidate) => candidate.iface === ROADGROW_ONLY_IFACE,
  );
  assert.ok(entry);
  assert.deepEqual(entry.argKeys, ["id"]);
  assert.equal(classifyExperienceInterface(ROADGROW_ONLY_IFACE).kind, "none");
});

test("roadgrow probe goes through the active request queue and cannot bypass its budget", async () => {
  await withIsolatedRoadGrowTest(async (outDir) => {
    const settingsPath = configureRoadGrowOnlyEnv(outDir);
    const statePath = resolveRoadGrowOnlyStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    const runRoadGrowOnlyAutoLoop = await loadRoadGrowRunner();
    const ws = { async request() { throw new Error("ws.request must not be reached"); } };
    const queue = createRequestQueue({
      minIntervalMs: 0,
      maxRequestsPerCycle: 1,
      wait: async () => {},
      send: async () => ({ value: {} }),
    });
    await queue.send("gs.usr.lazySync", {});
    const result = await runWithRequestQueue(queue, () => runRoadGrowOnlyAutoLoop(
      ws, "test-token", roadGrowSync({ progress: { 1000: 1 }, recvMap: {} }), {},
    ));
    assert.equal(result.phase, "delivery-unknown");
    assert.equal(result.errorCode, "REQUEST_QUEUE_BUDGET_EXCEEDED");
    assert.equal(readState(statePath).probe.phase, "delivery-unknown");
  });

  await withIsolatedRoadGrowTest(async (outDir) => {
    configureRoadGrowOnlyEnv(outDir);
    const runRoadGrowOnlyAutoLoop = await loadRoadGrowRunner();
    const queued = [];
    const queue = createRequestQueue({
      minIntervalMs: 0,
      maxRequestsPerCycle: 5,
      wait: async () => {},
      send: async (iface, args) => {
        queued.push({ iface, args });
        return { value: { roadGrow: { progress: { 1000: 1 }, recvMap: { 10000001: 1 } } } };
      },
    });
    const result = await runWithRequestQueue(queue, () => runRoadGrowOnlyAutoLoop(
      { async request() { throw new Error("ws.request must not be reached"); } },
      "test-token",
      roadGrowSync({ progress: { 1000: 1 }, recvMap: {} }),
      {},
    ));
    assert.deepEqual(queued, [{ iface: ROADGROW_ONLY_IFACE, args: { id: ROADGROW_ONLY_TARGET_ID } }]);
    assert.equal(result.phase, "confirmed");
  });
});

test("probe does not send when the pending state cannot be persisted", async () => {
  await withIsolatedRoadGrowTest(async (outDir) => {
    const blocker = path.join(outDir, "blocker-file");
    fs.writeFileSync(blocker, "not a directory", "utf8");
    let calls = 0;
    const result = await runRoadGrowOnlyProbe({
      syncValue: roadGrowSync({ progress: { 1000: 1 }, recvMap: {} }),
      statePath: path.join(blocker, "state.json"),
      request: async () => { calls += 1; return { value: {} }; },
      log: () => {},
    });
    assert.equal(calls, 0);
    assert.equal(result.phase, "state-write-failed");
    assert.equal(result.requestAttempted, false);
  });
});

test("dryrun routes roadgrow only after gs.index.login and before the first lazySync", () => {
  const source = fs.readFileSync(new URL("./inspect-garden-dryrun.mjs", import.meta.url), "utf8");
  const loginIndex = source.indexOf("await openGameWsSession(");
  const routeIndex = source.indexOf("dispatchAutoOnlyGates(AUTO_ONLY_EARLY_ROUTE_GATES");
  const lazyIndex = source.indexOf('const lazyRaw = await rawRequest(ws, gsToken, "gs.usr.lazySync");');
  assert.ok(loginIndex > 0);
  assert.ok(routeIndex > loginIndex);
  assert.ok(lazyIndex > routeIndex);
  const gate = AUTO_ONLY_EARLY_ROUTE_GATES.find((entry) => entry.route === "roadGrowOnlyRoute");
  assert.equal(gate?.runner, "runRoadGrowOnlyAutoLoop");
});
