import { AUTO_ONLY_EARLY_ROUTE_GATES } from "./auto-only-route-dispatch-line.mjs";
// AUTO_ONLY=collection-scan 只读隔离扫描门聚焦测试。
// 覆盖：AUTO_ONLY 白名单/精确 once 门/常规轮拒绝、未知值继续拒绝、
// 只读路由零业务请求且仅登录一次、缺账本不伪报 known、白名单输出与脱敏、
// 路由位于登录之后且在首个业务请求之前、默认值/打包/契约/经验归类不变。
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { AUTOMATION_GAME_CONTRACT } from "./automation-game-contract.mjs";
import {
  assertAutoOnlyValueKnown,
  assertRegularGardenCycleAllowed,
  resolveBenefitBoxOnlyAutoLoop,
  resolveCollectionScanAutoLoop,
  resolveFlowerRackOnlyAutoLoop,
  resolveMonthFlowerScanAutoLoop,
  resolvePearlOnlyAutoLoop,
  resolveRoadGrowOnlyAutoLoop,
  resolveRoadGrowScanAutoLoop,
} from "./automation-settings-readers.mjs";
import {
  COLLECTION_RWD_IFACES,
  COLLECTION_RWD_TABLE,
  DEFAULT_COLLECTION_MAX_CLAIMS_PER_ROUND,
  DEFAULT_COLLECTION_TYPES,
} from "./collection-config.mjs";
import { resolveCollectionSettings } from "./collection-status.mjs";
import { classifyExperienceInterface } from "./experience-settlement.mjs";
import {
  VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
  assignCycleEnv,
  cycleTestSettingsPath,
  makeSync,
} from "./fixtures/cycle-test-helpers.mjs";

const FIXED_NOW_MS = Date.parse("2026-12-25T06:00:00.000Z");
const TEST_PROFILE_ID = "cycle-test-account";
let importSeq = 0;

function configureCollectionScanEnv(outDir, { env = {} } = {}) {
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
    AUTO_ONLY: "collection-scan",
    ACTION: "auto-loop",
    MAX_CYCLES: "1",
    ...env,
  });
  return settingsPath;
}

async function withIsolatedCollectionScanTest(fn) {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "auto-only-collection-scan-"));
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
    "./inspect-garden-dryrun.mjs?auto-only-collection-scan-" + tag + "=" + importSeq
  );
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

test("collection-scan resolver enables only the exact once tuple; other gates, unknown values and regular cycle stay rejected", () => {
  const disabled = { requested: false, enabled: false, reason: null };
  assert.deepEqual(resolveCollectionScanAutoLoop({}), disabled);
  assert.deepEqual(resolveCollectionScanAutoLoop({
    AUTO_ONLY: "collection-scan", ACTION: "auto-loop", MAX_CYCLES: "1",
  }), { requested: true, enabled: true, reason: "collection-scan-single-cycle" });
  for (const value of [
    "pearl", "flower-rack", "roadgrow", "roadgrow-scan", "roadgrow-box",
    "roadgrow-box60", "roadgrow-claim", "month-flower-scan", "month-flower-buy",
    "flower-upgrade", "benefit-box", "collection_scan", "collection-scan ",
  ]) {
    assert.deepEqual(resolveCollectionScanAutoLoop({
      AUTO_ONLY: value, ACTION: "auto-loop", MAX_CYCLES: "1",
    }), disabled, value);
  }
  for (const resolver of [
    resolvePearlOnlyAutoLoop,
    resolveFlowerRackOnlyAutoLoop,
    resolveRoadGrowOnlyAutoLoop,
    resolveRoadGrowScanAutoLoop,
    resolveMonthFlowerScanAutoLoop,
    resolveBenefitBoxOnlyAutoLoop,
  ]) {
    assert.deepEqual(resolver({
      AUTO_ONLY: "collection-scan", ACTION: "auto-loop", MAX_CYCLES: "1",
    }), disabled, resolver.name);
  }
  for (const env of [
    { AUTO_ONLY: "collection-scan", ACTION: "auto-loop", MAX_CYCLES: "2" },
    { AUTO_ONLY: "collection-scan", ACTION: "auto-loop", MAX_CYCLES: "0" },
    { AUTO_ONLY: "collection-scan", ACTION: "auto-loop" },
    { AUTO_ONLY: "collection-scan", ACTION: "loop", MAX_CYCLES: "1" },
    { AUTO_ONLY: "collection-scan", ACTION: "watch", MAX_CYCLES: "1" },
    { AUTO_ONLY: "collection-scan", ACTION: "once", MAX_CYCLES: "1" },
    { AUTO_ONLY: "collection-scan", ACTION: "orders-status", MAX_CYCLES: "1" },
  ]) {
    assert.throws(
      () => resolveCollectionScanAutoLoop(env),
      (error) => error.code === "AUTO_ONLY_COLLECTION_SCAN_UNSAFE" && error.reasons.length > 0,
      JSON.stringify(env),
    );
  }

  const assertKnown = (env) => assert.doesNotThrow(() => assertAutoOnlyValueKnown(env));
  assertKnown({});
  assertKnown({ AUTO_ONLY: "" });
  assertKnown({ AUTO_ONLY: "collection-scan" });
  for (const value of ["collection_scan", "collection-scan ", "collection-scanx", "collectionscan", "collection"]) {
    assert.throws(
      () => assertAutoOnlyValueKnown({ AUTO_ONLY: value }),
      (error) => error.code === "AUTO_ONLY_UNKNOWN",
      value,
    );
  }
  assert.throws(
    () => assertRegularGardenCycleAllowed({ AUTO_ONLY: "collection-scan" }),
    (error) => error.code === "AUTO_ONLY_COLLECTION_SCAN_REGULAR_CYCLE_FORBIDDEN",
  );
  assert.throws(
    () => assertRegularGardenCycleAllowed({ AUTO_ONLY: "roadgrow-scan" }),
    (error) => error.code === "AUTO_ONLY_ROADGROW_SCAN_REGULAR_CYCLE_FORBIDDEN",
  );
});

test("AUTO_ONLY=collection-scan non-once fails before login, regular cycle is forbidden, unknown AUTO_ONLY is rejected", async () => {
  await withIsolatedCollectionScanTest(async (outDir) => {
    configureCollectionScanEnv(outDir);
    const mod = await loadMainModule("guard");
    process.env.AUTO_ONLY = "collection_scan";
    await assert.rejects(
      () => mod.runAutomationSession({}),
      (error) => error.code === "AUTO_ONLY_UNKNOWN",
    );
    process.env.AUTO_ONLY = "collection-scan";
    for (const patch of [
      { ACTION: "auto-loop", MAX_CYCLES: "2" },
      { ACTION: "auto-loop", MAX_CYCLES: "0" },
      { ACTION: "loop", MAX_CYCLES: "1" },
      { ACTION: "watch", MAX_CYCLES: "1" },
      { ACTION: "once", MAX_CYCLES: "1" },
      { ACTION: "orders-status", MAX_CYCLES: "1" },
    ]) {
      Object.assign(process.env, patch);
      await assert.rejects(
        () => mod.runAutomationSession({}),
        (error) => error.code === "AUTO_ONLY_COLLECTION_SCAN_UNSAFE" && error.reasons.length > 0,
        JSON.stringify(patch),
      );
    }

    Object.assign(process.env, { ACTION: "auto-loop", MAX_CYCLES: "1" });
    const requestLog = [];
    const ws = {
      async request(iface) {
        requestLog.push(iface);
        throw new Error("unexpected request");
      },
    };
    process.env.AUTO_ONLY = "roadgrow";
    await assert.rejects(
      () => mod.runCollectionScanAutoLoop(ws, "test-token", makeSync({}, 0), {}),
      (error) => error.code === "AUTO_ONLY_COLLECTION_SCAN_GATE_REQUIRED",
    );
    assert.deepEqual(requestLog, []);

    process.env.AUTO_ONLY = "collection-scan";
    await assert.rejects(
      () => mod.runGardenCycle(ws, "test-token", makeSync({}, 0), 1),
      (error) => error.code === "AUTO_ONLY_COLLECTION_SCAN_REGULAR_CYCLE_FORBIDDEN",
    );
    assert.deepEqual(requestLog, []);
    assert.equal(typeof mod.resolveCollectionScanAutoLoop, "function");
    assert.equal(typeof mod.runCollectionScanAutoLoop, "function");
  });
});

test("AUTO_ONLY=collection-scan route logs a whitelist summary with zero requests and never leaks raw fields", async () => {
  await withIsolatedCollectionScanTest(async (outDir) => {
    configureCollectionScanEnv(outDir);
    const mod = await loadMainModule("readonly");
    const base = makeSync({}, 0);
    const sync = {
      ...base,
      $usrTot: {
        ...base.$usrTot,
        data: {
          ...base.$usrTot.data,
          id: "UID_MARKER_NOT_LEAK",
          nickname: "NICK_MARKER_NOT_LEAK",
        },
      },
      collectRwdTot: {
        rwdMap: {
          11: {
            uid: "UID_MARKER_NOT_LEAK",
            type: 11,
            lvl: 1,
            exp: 0,
            recvIds: [],
            uTime: 123,
            cTime: 123,
            artCreateRwdList: ["SECRET_MARKER_NOT_LEAK"],
          },
        },
      },
    };
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        throw new Error("collection-scan must not request");
      },
    };
    const { result, logs } = await captureConsoleLog(
      () => mod.runCollectionScanAutoLoop(ws, "test-token", sync, {}),
    );
    assert.deepEqual(requestLog, []);
    assert.equal(result.step, "collectionOnlyScan");
    assert.equal(result.autoOnly, "collection-scan");
    assert.equal(result.scanOnly, true);
    assert.equal(result.phase, "scan-observed");
    assert.equal(result.collectRwdTotPresent, true);
    assert.equal(result.rwdMapPresent, true);
    assert.equal(result.ledgerSource, "collectRwdTot.rwdMap");
    assert.deepEqual(result.rwdMapKeys, [11]);
    assert.equal(result.rwdMapKeyCount, 1);
    assert.equal(result.rwdMapNonNumericKeyCount, 0);
    assert.equal(result.type14Present, false);
    assert.equal(result.type15Present, false);
    assert.equal(result.type16Present, false);
    assert.equal(result.requestAttempted, false);
    assert.equal(result.loginRequestCount, 1);
    assert.equal(result.readonlySyncRequestCount, 0);
    assert.equal(result.businessRequestCount, 0);
    assert.equal(result.recvRequestCount, 0);
    assert.deepEqual(result.types.map((row) => row.type), [11, 12, 13]);
    const t11 = result.types.find((row) => row.type === 11);
    assert.equal(t11.known, true);
    assert.equal(t11.lvl, 1);
    assert.equal(t11.exp, 0);
    assert.equal(t11.recvIdsCount, 0);
    assert.equal(t11.tierConfigAvailable, true);
    assert.equal(t11.eligiblePendingCount, 0);
    assert.deepEqual(t11.eligiblePendingIds, []);
    for (const type of [12, 13]) {
      const row = result.types.find((entry) => entry.type === type);
      assert.equal(row.known, false);
      assert.equal(row.lvl, null);
      assert.equal(row.exp, null);
      assert.equal(row.recvIdsCount, null);
      assert.equal(row.eligiblePendingCount, null);
      assert.deepEqual(row.eligiblePendingIds, []);
      assert.equal(row.nextThresholdExp, null);
      assert.equal(row.missingExp, null);
    }
    assert.equal(result.knownTypeCount, 1);
    assert.equal(result.allTypesKnown, false);
    assert.equal(result.totalEligiblePendingCount, null);
    assert.equal(logs.length, 1);
    const logged = JSON.parse(logs[0]);
    assert.deepEqual(logged, result);
    const serialized = JSON.stringify(result) + logs[0];
    for (const marker of [
      "UID_MARKER_NOT_LEAK",
      "NICK_MARKER_NOT_LEAK",
      "SECRET_MARKER_NOT_LEAK",
      "artCreateRwdList",
      "uTime",
      "cycle-test-account",
    ]) {
      assert.equal(serialized.includes(marker), false, marker);
    }
  });
});

test("AUTO_ONLY=collection-scan missing or invalid ledger reports unknown with zero requests and no fake zero-claimable", async () => {
  await withIsolatedCollectionScanTest(async (outDir) => {
    configureCollectionScanEnv(outDir);
    const mod = await loadMainModule("missing-ledger");
    const base = makeSync({}, 0);
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        throw new Error("collection-scan must not request");
      },
    };
    for (const [label, sync, expectedPhase] of [
      ["missing", base, "scan-blocked"],
      ["invalid-rwdMap", { ...base, collectRwdTot: { rwdMap: [] } }, "scan-blocked"],
      ["invalid-recvIds", { ...base, collectRwdTot: { rwdMap: { 11: { lvl: 1, exp: 100, recvIds: "bad" } } } }, "scan-observed"],
    ]) {
      const { result, logs } = await captureConsoleLog(
        () => mod.runCollectionScanAutoLoop(ws, "test-token", sync, {}),
      );
      assert.equal(result.phase, expectedPhase, label);
      assert.equal(result.autoOnly, "collection-scan", label);
      assert.equal(result.scanOnly, true, label);
      assert.equal(result.requestAttempted, false, label);
      assert.equal(result.loginRequestCount, 1, label);
      assert.equal(result.readonlySyncRequestCount, 0, label);
      assert.equal(result.businessRequestCount, 0, label);
      assert.equal(result.recvRequestCount, 0, label);
      assert.equal(result.totalEligiblePendingCount, null, label);
      assert.equal(result.allTypesKnown, false, label);
      for (const type of [11, 12, 13]) {
        const row = result.types.find((entry) => entry.type === type);
        assert.equal(row.known, false, label + ":" + type);
        assert.equal(row.lvl, null, label + ":" + type);
        assert.equal(row.exp, null, label + ":" + type);
        assert.equal(row.recvIdsCount, null, label + ":" + type);
        assert.equal(row.eligiblePendingCount, null, label + ":" + type);
        assert.deepEqual(row.eligiblePendingIds, [], label + ":" + type);
        assert.equal(row.nextThresholdExp, null, label + ":" + type);
        assert.equal(row.missingExp, null, label + ":" + type);
      }
      assert.equal(logs.length, 1, label);
      assert.deepEqual(JSON.parse(logs[0]), result, label);
    }
    assert.deepEqual(requestLog, []);
  });
});

test("collection-scan route sits after login and before any business request; source contains no request or interface literal", () => {
  const mainSource = fs.readFileSync(new URL("./inspect-garden-dryrun.mjs", import.meta.url), "utf8");
  const loginIndex = mainSource.indexOf("await openGameWsSession(");
  const routeIndex = mainSource.indexOf("dispatchAutoOnlyGates(AUTO_ONLY_EARLY_ROUTE_GATES");
  const lazyIndex = mainSource.indexOf('const lazyRaw = await rawRequest(ws, gsToken, "gs.usr.lazySync");');
  assert.ok(loginIndex > 0);
  assert.ok(routeIndex > loginIndex);
  assert.ok(lazyIndex > routeIndex);
  const afterLogin = mainSource.slice(loginIndex);
  const routeInAfterLogin = afterLogin.indexOf("dispatchAutoOnlyGates(AUTO_ONLY_EARLY_ROUTE_GATES");
  const firstRawRequest = afterLogin.indexOf("rawRequest(");
  const firstRequestSync = afterLogin.indexOf("requestSync(");
  assert.ok(firstRawRequest > routeInAfterLogin);
  assert.ok(firstRequestSync === -1 || firstRequestSync > routeInAfterLogin);
  const gate = AUTO_ONLY_EARLY_ROUTE_GATES.find((entry) => entry.route === "collectionScanRoute");
  assert.equal(gate?.runner, "runCollectionScanAutoLoop");
  const gateIndex = AUTO_ONLY_EARLY_ROUTE_GATES.indexOf(gate);
  assert.equal(gateIndex + 1, AUTO_ONLY_EARLY_ROUTE_GATES.findIndex((entry) => entry.route === "roadGrowOnlyRoute"));
  const dispatchEnd = mainSource.indexOf(")) return;", routeIndex);
  assert.ok(dispatchEnd > routeIndex);
  const branch = mainSource.slice(routeIndex, dispatchEnd);
  for (const forbidden of ["runGardenCycle", "claimCollectionTiersOnce", "requestSync", "rawRequest", "gs.collectRwd"]) {
    assert.equal(branch.includes(forbidden), false, forbidden);
  }
  const scanSource = fs.readFileSync(new URL("./collection-scan.mjs", import.meta.url), "utf8");
  const scanCode = scanSource.split("\n").filter((line) => !line.trim().startsWith("//")).join("\n");
  assert.equal(/\brequestSync\b/.test(scanCode), false);
  assert.equal(scanCode.includes("gs."), false);
  assert.equal(/\.request\s*\(/.test(scanCode), false);
  assert.equal(scanCode.includes("fetch("), false);
  assert.equal(scanCode.includes("claimCollectionTiersOnce"), false);
  assert.equal(scanCode.includes("runGardenCycle"), false);
});

test("collection-scan keeps collection defaults, is packaged, and adds no request contract or experience entry", () => {
  assert.deepEqual([...DEFAULT_COLLECTION_TYPES], [11, 12, 13]);
  assert.equal(COLLECTION_RWD_TABLE, "c_flowerCollect");
  assert.equal(COLLECTION_RWD_IFACES.recv, "gs.collectRwd.recv");
  assert.equal(DEFAULT_COLLECTION_MAX_CLAIMS_PER_ROUND, 5);
  assert.equal(resolveCollectionSettings({}).claimCollectionTierReward, false);
  const extended = resolveCollectionSettings({ claimCollectionTierReward: undefined });
  assert.equal(extended.claimCollectionTierReward, false);
  const recv = AUTOMATION_GAME_CONTRACT.interfaces.find((entry) => entry.iface === COLLECTION_RWD_IFACES.recv);
  assert.ok(recv);
  assert.equal(recv.domain, "collection");
  assert.deepEqual(recv.argKeys, ["type"]);
  assert.equal(classifyExperienceInterface(COLLECTION_RWD_IFACES.recv).kind, "none");
  const packageSource = fs.readFileSync(new URL("./system/package-green.mjs", import.meta.url), "utf8");
  assert.ok(packageSource.includes('"collection-scan.mjs"'), "package-green WORK_FILES should include collection-scan.mjs");
});
