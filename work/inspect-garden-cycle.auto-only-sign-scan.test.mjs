import { AUTO_ONLY_EARLY_ROUTE_GATES } from "./auto-only-route-dispatch-line.mjs";
// AUTO_ONLY=sign-scan 只读签到扫描隔离门聚焦测试（合成假 fixture）。
// 覆盖：精确 once 元组/未知值/普通轮拒绝；签到路由仅登录后运行且零业务请求/零写；
// 白名单输出与脱敏；缺账本/畸形不伪报 known/exists 且数值为 null；打包清单含新模块。
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  assertAutoOnlyValueKnown,
  assertRegularGardenCycleAllowed,
  resolveCollectionScanAutoLoop,
  resolveRoadGrowScanAutoLoop,
  resolveSignScanAutoLoop,
} from "./automation-settings-readers.mjs";
import {
  VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
  assignCycleEnv,
  cycleTestSettingsPath,
  makeSync,
} from "./fixtures/cycle-test-helpers.mjs";

const FIXED_NOW_MS = Date.parse("2026-12-25T12:00:00+08:00");
const DAY_MS = 24 * 60 * 60 * 1000;
const TEST_PROFILE_ID = "cycle-test-account";
let importSeq = 0;

function configureSignScanEnv(outDir, { env = {} } = {}) {
  const settingsPath = cycleTestSettingsPath(outDir);
  fs.writeFileSync(settingsPath, JSON.stringify({
    ...VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
    experienceGuardThresholdPercent: 0,
  }), "utf8");
  delete process.env.TEAM_ORDER_STOP_PATH;
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    PROFILE_ID: TEST_PROFILE_ID,
    AUTO_ONLY: "sign-scan",
    ACTION: "auto-loop",
    MAX_CYCLES: "1",
    ...env,
  });
  return settingsPath;
}

async function withIsolatedSignScanTest(fn) {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "auto-only-sign-scan-"));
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
  return import("./inspect-garden-dryrun.mjs?auto-only-sign-scan-" + tag + "=" + importSeq);
}

async function captureConsoleLog(fn) {
  const logs = [];
  const originalLog = console.log;
  console.log = (...args) => {
    logs.push(args.map((value) => (typeof value === "string" ? value : String(value))).join(" "));
  };
  try {
    const result = await fn();
    return { result, logs };
  } finally {
    console.log = originalLog;
  }
}

function makeSignSync(base, overrides = {}) {
  return {
    ...base,
    $usrTot: {
      ...base.$usrTot,
      data: {
        ...base.$usrTot.data,
        id: "UID_MARKER_NOT_LEAK",
        nickname: "NICK_MARKER_NOT_LEAK",
      },
      sign: {
        doneCount: 2,
        patches: [],
        lTime: FIXED_NOW_MS,
        gradeRecord: [],
        ...overrides,
      },
    },
    $other: { token: "TOKEN_MARKER_NOT_LEAK" },
  };
}

test("sign-scan resolver enables only the exact once tuple; other gates, unknown values and regular cycle stay rejected", () => {
  const disabled = { requested: false, enabled: false, reason: null };
  assert.deepEqual(resolveSignScanAutoLoop({}), disabled);
  assert.deepEqual(resolveSignScanAutoLoop({
    AUTO_ONLY: "sign-scan", ACTION: "auto-loop", MAX_CYCLES: "1",
  }), { requested: true, enabled: true, reason: "sign-scan-single-cycle" });
  for (const value of [
    "pearl", "flower-rack", "roadgrow", "roadgrow-scan", "collection-scan",
    "sign_scan", "sign-scan ", "SIGN-SCAN", "sign",
  ]) {
    assert.deepEqual(resolveSignScanAutoLoop({
      AUTO_ONLY: value, ACTION: "auto-loop", MAX_CYCLES: "1",
    }), disabled, value);
  }
  for (const resolver of [resolveCollectionScanAutoLoop, resolveRoadGrowScanAutoLoop]) {
    assert.deepEqual(resolver({
      AUTO_ONLY: "sign-scan", ACTION: "auto-loop", MAX_CYCLES: "1",
    }), disabled, resolver.name);
  }
  for (const env of [
    { AUTO_ONLY: "sign-scan", ACTION: "auto-loop", MAX_CYCLES: "2" },
    { AUTO_ONLY: "sign-scan", ACTION: "auto-loop", MAX_CYCLES: "0" },
    { AUTO_ONLY: "sign-scan", ACTION: "auto-loop" },
    { AUTO_ONLY: "sign-scan", MAX_CYCLES: "1" },
    { AUTO_ONLY: "sign-scan", ACTION: "loop", MAX_CYCLES: "1" },
    { AUTO_ONLY: "sign-scan", ACTION: "watch", MAX_CYCLES: "1" },
    { AUTO_ONLY: "sign-scan", ACTION: "once", MAX_CYCLES: "1" },
    { AUTO_ONLY: "sign-scan", ACTION: "orders-status", MAX_CYCLES: "1" },
  ]) {
    assert.throws(
      () => resolveSignScanAutoLoop(env),
      (error) => error.code === "AUTO_ONLY_SIGN_SCAN_UNSAFE" && error.reasons.length > 0,
      JSON.stringify(env),
    );
  }
  const assertKnown = (env) => assert.doesNotThrow(() => assertAutoOnlyValueKnown(env));
  assertKnown({});
  assertKnown({ AUTO_ONLY: "" });
  assertKnown({ AUTO_ONLY: "sign-scan" });
  for (const value of ["sign_scan", "sign-scan ", "sign-scanx", "signscan", "sign", "SIGN-SCAN"]) {
    assert.throws(
      () => assertAutoOnlyValueKnown({ AUTO_ONLY: value }),
      (error) => error.code === "AUTO_ONLY_UNKNOWN",
      value,
    );
  }
  assert.throws(
    () => assertRegularGardenCycleAllowed({ AUTO_ONLY: "sign-scan" }),
    (error) => error.code === "AUTO_ONLY_SIGN_SCAN_REGULAR_CYCLE_FORBIDDEN",
  );
  assert.throws(
    () => assertRegularGardenCycleAllowed({ AUTO_ONLY: "collection-scan" }),
    (error) => error.code === "AUTO_ONLY_COLLECTION_SCAN_REGULAR_CYCLE_FORBIDDEN",
  );
});

test("AUTO_ONLY=sign-scan non-once fails before login, regular cycle is forbidden, unknown AUTO_ONLY is rejected", async () => {
  await withIsolatedSignScanTest(async (outDir) => {
    configureSignScanEnv(outDir);
    const mod = await loadMainModule("guard");
    process.env.AUTO_ONLY = "sign_scan";
    await assert.rejects(
      () => mod.runAutomationSession({}),
      (error) => error.code === "AUTO_ONLY_UNKNOWN",
    );
    process.env.AUTO_ONLY = "sign-scan";
    for (const patch of [
      { ACTION: "auto-loop", MAX_CYCLES: "2" },
      { ACTION: "auto-loop", MAX_CYCLES: "0" },
      { ACTION: "auto-loop" },
      { ACTION: "loop", MAX_CYCLES: "1" },
      { ACTION: "watch", MAX_CYCLES: "1" },
      { ACTION: "once", MAX_CYCLES: "1" },
      { ACTION: "orders-status", MAX_CYCLES: "1" },
    ]) {
      assignCycleEnv(patch);
      await assert.rejects(
        () => mod.runAutomationSession({}),
        (error) => error.code === "AUTO_ONLY_SIGN_SCAN_UNSAFE" && error.reasons.length > 0,
        JSON.stringify(patch),
      );
    }
    assignCycleEnv({ ACTION: "auto-loop", MAX_CYCLES: "1" });
    const requestLog = [];
    const ws = {
      async request(iface) {
        requestLog.push(iface);
        throw new Error("sign-scan must not request");
      },
    };
    for (const value of ["roadgrow", "collection-scan"]) {
      process.env.AUTO_ONLY = value;
      await assert.rejects(
        () => mod.runSignScanAutoLoop(ws, "test-token", makeSync({}, 0), {}),
        (error) => error.code === "AUTO_ONLY_SIGN_SCAN_GATE_REQUIRED",
        value,
      );
    }
    assert.deepEqual(requestLog, []);
    process.env.AUTO_ONLY = "sign-scan";
    await assert.rejects(
      () => mod.runGardenCycle(ws, "test-token", makeSync({}, 0), 1),
      (error) => error.code === "AUTO_ONLY_SIGN_SCAN_REGULAR_CYCLE_FORBIDDEN",
    );
    assert.deepEqual(requestLog, []);
    assert.equal(typeof mod.resolveSignScanAutoLoop, "function");
    assert.equal(typeof mod.runSignScanAutoLoop, "function");
  });
});

test("AUTO_ONLY=sign-scan route logs a whitelist summary with zero requests, zero writes and no raw leaks", async () => {
  await withIsolatedSignScanTest(async (outDir) => {
    const settingsPath = configureSignScanEnv(outDir);
    const settingsBefore = fs.readFileSync(settingsPath, "utf8");
    const filesBefore = fs.readdirSync(outDir).sort();
    const mod = await loadMainModule("route");
    const base = makeSync({}, 0);
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        throw new Error("sign-scan must not request");
      },
    };
    const cases = [
      { label: "signed-today", overrides: {}, expect: { signedToday: true, dailySignPending: false, pendingActionCount: 0 } },
      { label: "not-signed-today", overrides: { doneCount: 1, lTime: FIXED_NOW_MS - DAY_MS }, expect: { signedToday: false, dailySignPending: true, pendingActionCount: 1 } },
      { label: "grades", overrides: { doneCount: 27, patches: [1, 2, 3], gradeRecord: [0, 1] }, expect: { signedToday: true, gradeClaimedCount: 2, gradeUnclaimedCount: 2, gradeClaimableCount: 2, pendingActionCount: 2 } },
    ];
    for (const entry of cases) {
      const sync = makeSignSync(base, entry.overrides);
      const { result, logs } = await captureConsoleLog(
        () => mod.runSignScanAutoLoop(ws, "test-token", sync, {}),
      );
      assert.equal(result.step, "signOnlyScan", entry.label);
      assert.equal(result.autoOnly, "sign-scan", entry.label);
      assert.equal(result.scanOnly, true, entry.label);
      assert.equal(result.phase, "scan-observed", entry.label);
      assert.equal(result.known, true, entry.label);
      assert.equal(result.exists, true, entry.label);
      assert.equal(result.signLedgerPresent, true, entry.label);
      assert.equal(result.ledgerSource, "$usrTot.sign", entry.label);
      assert.equal(result.requestAttempted, false, entry.label);
      assert.equal(result.loginRequestCount, 1, entry.label);
      assert.equal(result.readonlySyncRequestCount, 0, entry.label);
      assert.equal(result.businessRequestCount, 0, entry.label);
      assert.equal(result.claimRequestCount, 0, entry.label);
      assert.equal(result.configAvailable, true, entry.label);
      for (const [key, value] of Object.entries(entry.expect)) {
        assert.equal(result[key], value, entry.label + ":" + key);
      }
      assert.equal(logs.length, 1, entry.label);
      assert.deepEqual(JSON.parse(logs[0]), result, entry.label);
      for (const marker of ["UID_MARKER_NOT_LEAK", "NICK_MARKER_NOT_LEAK", "TOKEN_MARKER_NOT_LEAK"]) {
        assert.equal(logs[0].includes(marker), false, entry.label + ":" + marker);
      }
    }
    assert.deepEqual(requestLog, []);
    assert.deepEqual(fs.readdirSync(outDir).sort(), filesBefore);
    assert.equal(fs.readFileSync(settingsPath, "utf8"), settingsBefore);
  });
});

test("AUTO_ONLY=sign-scan missing or malformed ledger reports unknown with nulls, zero requests and no fake zero", async () => {
  await withIsolatedSignScanTest(async (outDir) => {
    configureSignScanEnv(outDir);
    const mod = await loadMainModule("missing-ledger");
    const base = makeSync({}, 0);
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        throw new Error("sign-scan must not request");
      },
    };
    const missingSync = { ...base, $usrTot: { ...base.$usrTot, data: { ...base.$usrTot.data } } };
    delete missingSync.$usrTot.sign;
    const cases = [
      ["missing", missingSync],
      ["invalid-array", { ...base, $usrTot: { ...base.$usrTot, sign: [] } }],
      ["incomplete", makeSignSync(base, { doneCount: undefined, patches: undefined, gradeRecord: undefined, lTime: undefined })],
      ["bad-lTime", makeSignSync(base, { lTime: "not-a-date" })],
    ];
    for (const [label, sync] of cases) {
      const { result, logs } = await captureConsoleLog(
        () => mod.runSignScanAutoLoop(ws, "test-token", sync, {}),
      );
      assert.equal(result.phase, "scan-blocked", label);
      assert.equal(result.autoOnly, "sign-scan", label);
      assert.equal(result.scanOnly, true, label);
      assert.equal(result.known, false, label);
      assert.equal(result.exists, false, label);
      assert.equal(result.signedToday, null, label);
      assert.equal(result.doneCount, null, label);
      assert.equal(result.patchCount, null, label);
      assert.equal(result.signDay, null, label);
      assert.equal(result.totalSignDays, null, label);
      assert.equal(result.dailySignPending, null, label);
      assert.equal(result.pendingActionCount, null, label);
      assert.equal(result.gradeThresholdCount, null, label);
      assert.equal(result.gradeClaimedCount, null, label);
      assert.equal(result.gradeUnclaimedCount, null, label);
      assert.equal(result.gradeClaimableCount, null, label);
      assert.equal(result.requestAttempted, false, label);
      assert.equal(result.loginRequestCount, 1, label);
      assert.equal(result.businessRequestCount, 0, label);
      assert.equal(result.claimRequestCount, 0, label);
      assert.ok(result.reasons.length > 0, label);
      assert.equal(logs.length, 1, label);
      assert.deepEqual(JSON.parse(logs[0]), result, label);
    }
    assert.deepEqual(requestLog, []);
  });
});

test("sign-scan route sits after login and before any business request; package-green lists the new module", () => {
  const mainPath = new URL("./inspect-garden-dryrun.mjs", import.meta.url);
  const mainSource = fs.readFileSync(mainPath, "utf8");
  const loginIndex = mainSource.indexOf("await openGameWsSession(");
  const resolverIndex = mainSource.indexOf("const signScanRoute = resolveSignScanAutoLoop();");
  const routeIndex = mainSource.indexOf("dispatchAutoOnlyGates(AUTO_ONLY_EARLY_ROUTE_GATES");
  const lazyIndex = mainSource.indexOf('const lazyRaw = await rawRequest(ws, gsToken, "gs.usr.lazySync");');
  assert.ok(loginIndex > 0);
  assert.ok(resolverIndex > 0);
  assert.ok(routeIndex > loginIndex);
  assert.ok(lazyIndex > routeIndex);
  const afterLogin = mainSource.slice(loginIndex);
  const routeInAfterLogin = afterLogin.indexOf("dispatchAutoOnlyGates(AUTO_ONLY_EARLY_ROUTE_GATES");
  const firstRawRequest = afterLogin.indexOf("rawRequest(");
  const firstRequestSync = afterLogin.indexOf("requestSync(");
  assert.ok(firstRawRequest > routeInAfterLogin);
  assert.ok(firstRequestSync === -1 || firstRequestSync > routeInAfterLogin);
  const gate = AUTO_ONLY_EARLY_ROUTE_GATES.find((entry) => entry.route === "signScanRoute");
  assert.equal(gate?.runner, "runSignScanAutoLoop");
  const gateIndex = AUTO_ONLY_EARLY_ROUTE_GATES.indexOf(gate);
  assert.equal(gateIndex, 0);
  assert.equal(gateIndex + 1, AUTO_ONLY_EARLY_ROUTE_GATES.findIndex((entry) => entry.route === "collectionScanRoute"));
  const dispatchEnd = mainSource.indexOf(")) return;", routeIndex);
  assert.ok(dispatchEnd > routeIndex);
  const branch = mainSource.slice(routeIndex, dispatchEnd);
  assert.doesNotMatch(branch, /rawRequest|requestSync|ws\.request|\.request\(|writeStatus|writeFile/);
  assert.match(mainSource, /\bresolveSignScanAutoLoop,/);
  assert.match(mainSource, /\brunSignScanAutoLoop,/);
  const packageGreenSource = fs.readFileSync(new URL("./system/package-green.mjs", import.meta.url), "utf8");
  assert.match(packageGreenSource, /"sign-scan\.mjs",/);
});
