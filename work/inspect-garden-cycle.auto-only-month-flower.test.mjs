import { AUTO_ONLY_EARLY_ROUTE_GATES } from "./auto-only-route-dispatch-line.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { AUTOMATION_GAME_CONTRACT } from "./automation-game-contract.mjs";
import {
  assertAutoOnlyValueKnown,
  assertRegularGardenCycleAllowed,
  resolveMonthFlowerBuyAutoLoop,
  resolveMonthFlowerScanAutoLoop,
  resolvePearlOnlyAutoLoop,
  resolveRoadGrowBox60AutoLoop,
  resolveRoadGrowClaimAutoLoop,
} from "./automation-settings-readers.mjs";
import { classifyExperienceInterface } from "./experience-settlement.mjs";
import {
  MONTH_FLOWER_BUY_IFACE,
  MONTH_FLOWER_DEFAULT_MAX_PRICE,
  MONTH_FLOWER_ENV_EXPECTED_ID,
  MONTH_FLOWER_ENV_MAX_PRICE,
  MONTH_FLOWER_MAX_PURCHASES,
  confirmMonthFlowerPurchase,
  parseMonthFlowerCost,
  planMonthFlowerBuy,
  planMonthFlowerScan,
  resolveMonthFlowerStatePath,
  runMonthFlowerOnlyScan,
} from "./month-flower-gate.mjs";
import {
  VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
  assignCycleEnv,
  cycleTestSettingsPath,
  makeSync,
  raw,
} from "./fixtures/cycle-test-helpers.mjs";

const FIXED_NOW_MS = Date.parse("2026-12-25T12:30:00.000Z");
const FLOWER_ID = 21700;
const START_SEC = Math.floor(Date.parse("2026-11-26T00:00:00+08:00") / 1000);
const END_SEC = Math.floor(Date.parse("2026-12-26T00:00:00+08:00") / 1000);
const TEST_PROFILE_ID = "cycle-test-account";
let importSeq = 0;

function makeMonthFlowerSync(options = {}) {
  const {
    flowerId = FLOWER_ID,
    buyCount = 0,
    costText = "1,168",
    startSec = START_SEC,
    endSec = END_SEC,
    dmd = 1397,
    bag = undefined,
    vipActive = true,
    vipIsMain = false,
    vipInvalidTime = undefined,
    ext = undefined,
    omitMonthFlower = false,
    omitOpenMap = false,
  } = options;
  const sync = makeSync({}, 0);
  if (!omitMonthFlower) sync.monthFlower = { flowerId, buyCount };
  if (dmd !== undefined) sync.$usrTot.data.dmd = dmd;
  if (bag !== undefined) sync.$usrTot.data.bag = bag;
  if (!omitOpenMap) {
    sync.$usrTot.openMap = {
      shop_item_5: {
        ext: ext === undefined
          ? { [String(flowerId)]: [costText, startSec, endSec] }
          : ext,
      },
    };
  }
  if (vipActive === true) {
    sync.rchgTot.cardMap = {
      1: {
        type: 1,
        isMain: vipIsMain,
        invalidTime: vipInvalidTime ?? new Date(FIXED_NOW_MS + 60 * 60 * 1000).toISOString(),
      },
    };
  } else if (vipActive === null) {
    delete sync.rchgTot.cardMap;
  }
  return sync;
}

function configureMonthFlowerEnv(outDir, { env = {} } = {}) {
  const settingsPath = cycleTestSettingsPath(outDir);
  fs.writeFileSync(settingsPath, JSON.stringify({
    ...VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
    experienceGuardThresholdPercent: 0,
  }), "utf8");
  delete process.env.TEAM_ORDER_STOP_PATH;
  delete process.env[MONTH_FLOWER_ENV_EXPECTED_ID];
  delete process.env[MONTH_FLOWER_ENV_MAX_PRICE];
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_ONLY: "month-flower-buy",
    ACTION: "auto-loop",
    MAX_CYCLES: "1",
    ...env,
  });
  return settingsPath;
}

async function withIsolatedMonthFlowerTest(fn) {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "auto-only-month-flower-"));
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
    "./inspect-garden-dryrun.mjs?auto-only-month-flower-" + tag + "=" + importSeq
  );
}

function readState(statePath) {
  return JSON.parse(fs.readFileSync(statePath, "utf8"));
}

test("month-flower resolvers enable only the exact once tuple; whitelist and regular-cycle guard cover both modes", async () => {
  const disabled = { requested: false, enabled: false, reason: null };
  assert.deepEqual(resolveMonthFlowerScanAutoLoop({}), disabled);
  assert.deepEqual(resolveMonthFlowerBuyAutoLoop({}), disabled);
  assert.deepEqual(resolveMonthFlowerScanAutoLoop({
    AUTO_ONLY: "month-flower-buy", ACTION: "auto-loop", MAX_CYCLES: "1",
  }), disabled);
  assert.deepEqual(resolveMonthFlowerBuyAutoLoop({
    AUTO_ONLY: "month-flower-scan", ACTION: "auto-loop", MAX_CYCLES: "1",
  }), disabled);
  assert.deepEqual(resolveRoadGrowBox60AutoLoop({
    AUTO_ONLY: "month-flower-scan", ACTION: "auto-loop", MAX_CYCLES: "1",
  }), disabled);

  assert.deepEqual(resolveMonthFlowerScanAutoLoop({
    AUTO_ONLY: "month-flower-scan", ACTION: "auto-loop", MAX_CYCLES: "1",
  }), { requested: true, enabled: true, reason: "month-flower-scan-single-cycle" });
  assert.deepEqual(resolveMonthFlowerBuyAutoLoop({
    AUTO_ONLY: "month-flower-buy", ACTION: "auto-loop", MAX_CYCLES: "1",
  }), { requested: true, enabled: true, reason: "month-flower-buy-single-cycle" });

  assert.throws(
    () => resolveMonthFlowerScanAutoLoop({ AUTO_ONLY: "month-flower-scan", ACTION: "once", MAX_CYCLES: "1" }),
    (error) => error.code === "AUTO_ONLY_MONTH_FLOWER_SCAN_UNSAFE"
      && error.reasons.includes("ACTION must be auto-loop"),
  );
  assert.throws(
    () => resolveMonthFlowerBuyAutoLoop({ AUTO_ONLY: "month-flower-buy", ACTION: "auto-loop", MAX_CYCLES: "2" }),
    (error) => error.code === "AUTO_ONLY_MONTH_FLOWER_BUY_UNSAFE"
      && error.reasons.includes("MAX_CYCLES must be 1"),
  );

  assert.doesNotThrow(() => assertAutoOnlyValueKnown({ AUTO_ONLY: "month-flower-scan" }));
  assert.doesNotThrow(() => assertAutoOnlyValueKnown({ AUTO_ONLY: "month-flower-buy" }));
  assert.throws(
    () => assertAutoOnlyValueKnown({ AUTO_ONLY: "month-flower" }),
    (error) => error.code === "AUTO_ONLY_UNKNOWN",
  );
  assert.throws(
    () => assertRegularGardenCycleAllowed({ AUTO_ONLY: "month-flower-scan" }),
    (error) => error.code === "AUTO_ONLY_MONTH_FLOWER_SCAN_REGULAR_CYCLE_FORBIDDEN",
  );
  assert.throws(
    () => assertRegularGardenCycleAllowed({ AUTO_ONLY: "month-flower-buy" }),
    (error) => error.code === "AUTO_ONLY_MONTH_FLOWER_BUY_REGULAR_CYCLE_FORBIDDEN",
  );
  assert.deepEqual(resolvePearlOnlyAutoLoop({ AUTO_ONLY: "month-flower-buy" }), disabled);
  assert.deepEqual(resolveRoadGrowClaimAutoLoop({ AUTO_ONLY: "month-flower-scan" }), disabled);
});

test("parseMonthFlowerCost accepts only exactly one positive currency/amount pair", () => {
  assert.deepEqual(parseMonthFlowerCost("1,168"), { ok: true, currencyId: 1, amount: 168 });
  assert.deepEqual(parseMonthFlowerCost(" 2 , 3880 "), { ok: true, currencyId: 2, amount: 3880 });
  for (const bad of ["", "168", "1;168", "1,168;2,1", "1,168,3", "0,168", "-1,168", "1,0", null, 168]) {
    assert.equal(parseMonthFlowerCost(bad).ok, false, String(bad));
  }
});

test("month-flower-scan reads monthFlower and openMap ext from login sync into a bounded whitelist summary", () => {
  const ext = {
    21610: ["1,168", Math.floor(Date.parse("2026-10-27T00:00:00+08:00") / 1000), START_SEC],
    21700: ["1,168", START_SEC, END_SEC],
    21800: ["1,168", END_SEC, END_SEC + 30 * 86400],
    bad: ["1,168", START_SEC, END_SEC],
  };
  const scan = planMonthFlowerScan(makeMonthFlowerSync({ ext }), { nowMs: FIXED_NOW_MS });

  assert.deepEqual(Object.keys(scan).sort(), [
    "bagCount", "buyCount", "currentOffer", "extKnown", "extOfferCount", "flowerId",
    "invalidOfferCount", "monthFlowerKnown", "nowMs", "nowSource", "observedAt",
    "offersOnSale", "offersOnSaleCount", "offersOnSaleTruncated", "onSale", "phase",
    "reasons", "vipActive", "vipKnown", "yuanbao",
  ]);
  assert.equal(scan.phase, "observed");
  assert.deepEqual(scan.reasons, []);
  assert.equal(scan.monthFlowerKnown, true);
  assert.equal(scan.flowerId, FLOWER_ID);
  assert.equal(scan.buyCount, 0);
  assert.equal(scan.extKnown, true);
  assert.equal(scan.extOfferCount, 4);
  assert.equal(scan.invalidOfferCount, 1);
  assert.equal(scan.offersOnSaleCount, 1);
  assert.deepEqual(scan.offersOnSale.map((offer) => offer.flowerId), [FLOWER_ID]);
  assert.deepEqual(scan.currentOffer, {
    flowerId: FLOWER_ID,
    price: { currencyId: 1, amount: 168 },
    startAtMs: START_SEC * 1000,
    endAtMs: END_SEC * 1000,
    startAt: new Date(START_SEC * 1000).toISOString(),
    endAt: new Date(END_SEC * 1000).toISOString(),
  });
  assert.equal(scan.onSale, true);
  assert.equal(scan.vipKnown, true);
  assert.equal(scan.vipActive, true);
  assert.equal(scan.yuanbao, 1397);
  assert.equal(scan.bagCount, 0);
  assert.equal(scan.nowMs, FIXED_NOW_MS);
  assert.equal(scan.nowSource, "local");
  assert.equal(JSON.stringify(scan).includes('"1,168"'), false);
  assert.equal(/(uid|token|cookie)/.test(JSON.stringify(scan)), false);
});

test("month-flower-scan fails closed on missing/invalid live fields and treats the end boundary as not on sale", () => {
  const missingFlower = makeMonthFlowerSync({ omitMonthFlower: true });
  const missingScan = planMonthFlowerScan(missingFlower, { nowMs: FIXED_NOW_MS });
  assert.equal(missingScan.phase, "blocked");
  assert.equal(missingScan.reasons.includes("month-flower-missing"), true);
  assert.equal(missingScan.flowerId, null);
  assert.equal(missingScan.currentOffer, null);
  assert.equal(missingScan.onSale, null);

  const missingExt = makeMonthFlowerSync({ omitOpenMap: true });
  const missingExtScan = planMonthFlowerScan(missingExt, { nowMs: FIXED_NOW_MS });
  assert.equal(missingExtScan.phase, "blocked");
  assert.equal(missingExtScan.reasons.includes("open-map-missing"), true);
  assert.equal(missingExtScan.currentOffer, null);
  assert.equal(missingExtScan.offersOnSaleCount, 0);

  const invalidBuyCount = makeMonthFlowerSync();
  invalidBuyCount.monthFlower.buyCount = "0";
  const invalidScan = planMonthFlowerScan(invalidBuyCount, { nowMs: FIXED_NOW_MS });
  assert.equal(invalidScan.phase, "blocked");
  assert.equal(invalidScan.reasons.includes("buy-count-invalid"), true);
  assert.equal(invalidScan.monthFlowerKnown, false);

  const nowSec = Math.floor(FIXED_NOW_MS / 1000);
  const atEnd = planMonthFlowerScan(
    makeMonthFlowerSync({ endSec: nowSec }),
    { nowMs: FIXED_NOW_MS },
  );
  assert.equal(atEnd.phase, "observed");
  assert.equal(atEnd.onSale, false);
  assert.equal(atEnd.reasons.includes("offer-not-on-sale"), true);

  const atStart = planMonthFlowerScan(
    makeMonthFlowerSync({ startSec: nowSec }),
    { nowMs: FIXED_NOW_MS },
  );
  assert.equal(atStart.onSale, true);

  const serverTimeSync = makeMonthFlowerSync();
  serverTimeSync.$other = { ms: END_SEC * 1000 + 1000 };
  const serverScan = planMonthFlowerScan(serverTimeSync, { nowMs: FIXED_NOW_MS });
  assert.equal(serverScan.nowSource, "server");
  assert.equal(serverScan.nowMs, END_SEC * 1000 + 1000);
  assert.equal(serverScan.onSale, false);
});

test("month-flower-buy requires every live condition and env bound", () => {
  const env = {
    [MONTH_FLOWER_ENV_EXPECTED_ID]: String(FLOWER_ID),
    [MONTH_FLOWER_ENV_MAX_PRICE]: String(MONTH_FLOWER_DEFAULT_MAX_PRICE),
  };
  const base = planMonthFlowerBuy(makeMonthFlowerSync(), { nowMs: FIXED_NOW_MS, env });
  assert.equal(base.phase, "eligible");
  assert.equal(base.action, "buy");
  assert.deepEqual(base.reasons, []);
  assert.equal(base.expectedId, FLOWER_ID);
  assert.equal(base.maxPrice, 168);
  assert.equal(base.singleAttemptBudget, MONTH_FLOWER_MAX_PURCHASES);

  const defaultEnv = planMonthFlowerBuy(makeMonthFlowerSync(), { nowMs: FIXED_NOW_MS, env: {} });
  assert.equal(defaultEnv.action, "buy");
  assert.equal(defaultEnv.maxPrice, 168);
  assert.equal(defaultEnv.expectedId, null);

  const blocked = (sync, envOverride = env) => {
    const decision = planMonthFlowerBuy(sync, { nowMs: FIXED_NOW_MS, env: envOverride });
    assert.equal(decision.action, "blocked");
    assert.equal(decision.phase, "blocked");
    return decision;
  };

  assert.equal(blocked(makeMonthFlowerSync({ buyCount: 1 })).reasons.includes("buy-count-not-zero"), true);
  assert.equal(blocked(makeMonthFlowerSync({ dmd: 167 })).reasons.includes("yuanbao-insufficient"), true);
  assert.equal(blocked(makeMonthFlowerSync({ dmd: null })).reasons.includes("yuanbao-unknown"), true);
  assert.equal(blocked(makeMonthFlowerSync({ vipActive: false })).reasons.includes("vip-inactive"), true);
  assert.equal(blocked(makeMonthFlowerSync({ vipActive: null })).reasons.includes("vip-unknown"), true);

  const mainVip = planMonthFlowerBuy(makeMonthFlowerSync({ vipIsMain: true }), { nowMs: FIXED_NOW_MS, env });
  assert.equal(mainVip.action, "buy");

  const mismatched = blocked(makeMonthFlowerSync(), { ...env, [MONTH_FLOWER_ENV_EXPECTED_ID]: "21610" });
  assert.equal(mismatched.reasons.includes("expected-id-mismatch"), true);
  const invalidId = blocked(makeMonthFlowerSync(), { ...env, [MONTH_FLOWER_ENV_EXPECTED_ID]: "abc" });
  assert.equal(invalidId.reasons.includes("expected-id-invalid"), true);

  const overCap = blocked(makeMonthFlowerSync(), { ...env, [MONTH_FLOWER_ENV_MAX_PRICE]: "167" });
  assert.equal(overCap.reasons.includes("price-exceeds-max"), true);
  const invalidCap = blocked(makeMonthFlowerSync(), { ...env, [MONTH_FLOWER_ENV_MAX_PRICE]: "abc" });
  assert.equal(invalidCap.reasons.includes("max-price-invalid"), true);
  const raisedCap = planMonthFlowerBuy(makeMonthFlowerSync({ costText: "1,200" }), {
    nowMs: FIXED_NOW_MS,
    env: { ...env, [MONTH_FLOWER_ENV_MAX_PRICE]: "200" },
  });
  assert.equal(raisedCap.action, "buy");
  assert.equal(blocked(makeMonthFlowerSync({ costText: "1,200" })).reasons.includes("price-exceeds-max"), true);

  assert.equal(blocked(makeMonthFlowerSync({ costText: "2,168" })).reasons.includes("price-currency-not-yuanbao"), true);
  assert.equal(blocked(makeMonthFlowerSync({ costText: "1,168;2,1" })).reasons.includes("offer-price-invalid"), true);
  assert.equal(blocked(makeMonthFlowerSync({ endSec: Math.floor(FIXED_NOW_MS / 1000) })).reasons.includes("offer-not-on-sale"), true);
  const futureSec = Math.floor(FIXED_NOW_MS / 1000) + 10;
  assert.equal(blocked(makeMonthFlowerSync({ startSec: futureSec, endSec: futureSec + 1000 })).reasons.includes("offer-not-on-sale"), true);
});

test("confirmMonthFlowerPurchase only accepts buyCount growth or a strict target-seed bag delta", () => {
  assert.deepEqual(
    confirmMonthFlowerPurchase(raw({ monthFlower: { flowerId: FLOWER_ID, buyCount: 1 } }), {
      flowerId: FLOWER_ID,
      buyCountBefore: 0,
      bagCountBefore: 0,
    }),
    { confirmed: true, via: "buyCount", buyCountAfter: 1, bagCountAfter: null, reason: null },
  );
  assert.deepEqual(
    confirmMonthFlowerPurchase({ value: { $usrTot: { data: { bag: { "21700": 1 } } } } }, {
      flowerId: FLOWER_ID,
      buyCountBefore: 0,
      bagCountBefore: 0,
    }),
    { confirmed: true, via: "bag-count", buyCountAfter: null, bagCountAfter: 1, reason: null },
  );
  assert.equal(
    confirmMonthFlowerPurchase(raw({ $usrTot: { data: { bag: { "21700": 2 } } } }), {
      flowerId: FLOWER_ID,
      buyCountBefore: 0,
      bagCountBefore: 2,
    }).confirmed,
    false,
  );
  assert.equal(
    confirmMonthFlowerPurchase(raw({ monthFlower: { flowerId: 21610, buyCount: 1 } }), {
      flowerId: FLOWER_ID,
      buyCountBefore: 0,
      bagCountBefore: 0,
    }).confirmed,
    false,
  );
  assert.equal(confirmMonthFlowerPurchase(raw({}), { flowerId: FLOWER_ID, buyCountBefore: 0, bagCountBefore: 0 }).confirmed, false);
});

test("month-flower-buy success via buyCount walks pending -> in-flight -> confirmed and never retries", async () => {
  await withIsolatedMonthFlowerTest(async (outDir) => {
    const settingsPath = configureMonthFlowerEnv(outDir);
    const statePath = resolveMonthFlowerStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    assert.match(statePath.replaceAll("\\", "/"), /month-flower-gate\/cycle-test-account\.json$/);
    assert.equal(statePath.includes("roadgrow"), false);
    assert.equal(fs.existsSync(statePath), false);

    const mod = await loadMainModule("buyCount");
    const phases = [];
    const originalRename = fs.renameSync;
    let stateAtRequest = null;
    const requestLog = [];
    fs.renameSync = function capturedRename(from, to) {
      if (path.resolve(String(to)) === path.resolve(statePath)) {
        try {
          phases.push(JSON.parse(fs.readFileSync(String(from), "utf8")).claims?.at(-1)?.phase ?? null);
        } catch {}
      }
      return originalRename.call(this, from, to);
    };
    let result;
    try {
      const ws = {
        async request(iface, args) {
          requestLog.push({ iface, args });
          stateAtRequest = readState(statePath);
          return raw({ monthFlower: { flowerId: FLOWER_ID, buyCount: 1 } });
        },
      };
      result = await mod.runMonthFlowerBuyAutoLoop(ws, "test-token", makeMonthFlowerSync(), {});
    } finally {
      fs.renameSync = originalRename;
    }

    assert.deepEqual(requestLog, [{ iface: MONTH_FLOWER_BUY_IFACE, args: {} }]);
    assert.deepEqual(phases, ["pending", "in-flight", "confirmed"]);
    assert.equal(stateAtRequest.claims.length, 1);
    assert.equal(stateAtRequest.claims[0].phase, "in-flight");
    assert.equal(stateAtRequest.claims[0].iface, "gs.monthFlower.buy");
    assert.deepEqual(stateAtRequest.claims[0].args, {});
    assert.equal(stateAtRequest.claims[0].budget, 1);
    assert.equal(stateAtRequest.claims[0].flowerId, FLOWER_ID);
    assert.equal(stateAtRequest.claims[0].target.flowerId, FLOWER_ID);
    assert.deepEqual(stateAtRequest.claims[0].target.price, { currencyId: 1, amount: 168 });
    assert.equal(result.phase, "confirmed");
    assert.equal(result.requestAttempted, true);
    assert.equal(result.confirmation, "buyCount");
    assert.equal(result.buyCountAfter, 1);
    const saved = readState(statePath);
    assert.equal(saved.claims[0].phase, "confirmed");
    assert.equal(saved.claims[0].buyCountAfter, 1);
    assert.equal(saved.lastObservation.flowerId, FLOWER_ID);

    let secondCalls = 0;
    const second = await mod.runMonthFlowerBuyAutoLoop({
      async request() { secondCalls += 1; return raw({ monthFlower: { buyCount: 2 } }); },
    }, "test-token", makeMonthFlowerSync(), {});
    assert.equal(secondCalls, 0);
    assert.equal(second.phase, "state-blocked");
    assert.equal(second.attemptPhase, "confirmed");
    assert.equal(second.reasons.includes("flower-already-confirmed"), true);
  });
});

test("month-flower-buy confirms a strict backpack seed delta and leaves unchanged bag delivery-unknown", async () => {
  await withIsolatedMonthFlowerTest(async (outDir) => {
    const settingsPath = configureMonthFlowerEnv(outDir);
    const statePath = resolveMonthFlowerStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    const mod = await loadMainModule("bagCount");
    const ws = {
      async request() {
        return raw({ $usrTot: { data: { bag: { "21700": 1 } } } });
      },
    };
    const result = await mod.runMonthFlowerBuyAutoLoop(ws, "test-token", makeMonthFlowerSync(), {});
    assert.equal(result.phase, "confirmed");
    assert.equal(result.confirmation, "bag-count");
    assert.equal(result.bagCountAfter, 1);
    assert.equal(readState(statePath).claims[0].phase, "confirmed");
  });

  await withIsolatedMonthFlowerTest(async (outDir) => {
    configureMonthFlowerEnv(outDir);
    const settingsPath = cycleTestSettingsPath(outDir);
    const statePath = resolveMonthFlowerStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    const mod = await loadMainModule("bagUnchanged");
    const ws = {
      async request() {
        return raw({ $usrTot: { data: { bag: { "21700": 2 } } } });
      },
    };
    const result = await mod.runMonthFlowerBuyAutoLoop(ws, "test-token", makeMonthFlowerSync({
      bag: { "21700": 2 },
    }), {});
    assert.equal(result.phase, "delivery-unknown");
    assert.equal(result.responseUnconfirmed, true);
    assert.equal(readState(statePath).claims[0].phase, "delivery-unknown");
  });
});

test("month-flower-buy business rejection, timeout and empty response never retry", async () => {
  const cases = [
    {
      tag: "rejected",
      request: async () => {
        const error = new Error("simulated business rejection");
        error.errMsg = { code: "1000" };
        error.automationClassification = { category: "business-rejected" };
        throw error;
      },
      expected: "rejected",
    },
    { tag: "timeout", request: async () => { throw new Error("simulated timeout after dispatch"); }, expected: "delivery-unknown" },
    { tag: "empty", request: async () => raw({}), expected: "delivery-unknown" },
  ];

  for (const item of cases) {
    await withIsolatedMonthFlowerTest(async (outDir) => {
      configureMonthFlowerEnv(outDir);
      const settingsPath = cycleTestSettingsPath(outDir);
      const statePath = resolveMonthFlowerStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
      const mod = await loadMainModule("failure-" + item.tag);
      let calls = 0;
      const first = await mod.runMonthFlowerBuyAutoLoop({
        async request() { calls += 1; return item.request(); },
      }, "test-token", makeMonthFlowerSync(), {});
      assert.equal(calls, 1);
      assert.equal(first.phase, item.expected);
      assert.equal(first.requestAttempted, true);
      const saved = readState(statePath);
      assert.equal(saved.claims[0].phase, item.expected);
      assert.equal(JSON.stringify(saved).includes("simulated timeout"), false);
      if (item.tag === "rejected") assert.equal(saved.claims[0].error.code, "1000");

      let secondCalls = 0;
      const second = await mod.runMonthFlowerBuyAutoLoop({
        async request() { secondCalls += 1; return raw({ monthFlower: { buyCount: 1 } }); },
      }, "test-token", makeMonthFlowerSync(), {});
      assert.equal(secondCalls, 0);
      assert.equal(second.phase, "state-blocked");
      assert.equal(second.attemptPhase, item.expected);
    });
  }
});

test("month-flower-buy pending residue, corrupt state and missing state path block without request", async () => {
  await withIsolatedMonthFlowerTest(async (outDir) => {
    configureMonthFlowerEnv(outDir);
    const settingsPath = cycleTestSettingsPath(outDir);
    const statePath = resolveMonthFlowerStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(statePath, JSON.stringify({
      version: 1,
      profileId: TEST_PROFILE_ID,
      budgetPerFlower: 1,
      claims: [{
        attemptId: "old-month-flower-pending",
        phase: "pending",
        iface: "gs.monthFlower.buy",
        args: {},
        budget: 1,
        flowerId: FLOWER_ID,
        target: { flowerId: FLOWER_ID },
      }],
      lastObservation: null,
      updatedAt: null,
    }), "utf8");
    const mod = await loadMainModule("pendingResidue");
    let calls = 0;
    const first = await mod.runMonthFlowerBuyAutoLoop({
      async request() { calls += 1; return raw({ monthFlower: { buyCount: 1 } }); },
    }, "test-token", makeMonthFlowerSync(), {});
    assert.equal(calls, 0);
    assert.equal(first.phase, "state-blocked");
    assert.equal(first.attemptPhase, "pending");
  });

  await withIsolatedMonthFlowerTest(async (outDir) => {
    configureMonthFlowerEnv(outDir);
    const settingsPath = cycleTestSettingsPath(outDir);
    const statePath = resolveMonthFlowerStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(statePath, "{not valid json", "utf8");
    const mod = await loadMainModule("corruptState");
    let calls = 0;
    const result = await mod.runMonthFlowerBuyAutoLoop({
      async request() { calls += 1; return raw({}); },
    }, "test-token", makeMonthFlowerSync(), {});
    assert.equal(calls, 0);
    assert.equal(result.phase, "state-blocked");
    assert.equal(result.reasons.includes("state-json-invalid"), true);
  });

  await withIsolatedMonthFlowerTest(async (outDir) => {
    configureMonthFlowerEnv(outDir, { env: { PROFILE_SETTINGS_PATH: "" } });
    const mod = await loadMainModule("missingStatePath");
    let calls = 0;
    const result = await mod.runMonthFlowerBuyAutoLoop({
      async request() { calls += 1; return raw({}); },
    }, "test-token", makeMonthFlowerSync(), {});
    assert.equal(calls, 0);
    assert.equal(result.phase, "preflight-blocked");
    assert.equal(result.reasons.includes("state-path-unavailable"), true);
  });
});

test("month-flower-buy ineligible live sync sends zero requests and creates no claim record", async () => {
  await withIsolatedMonthFlowerTest(async (outDir) => {
    configureMonthFlowerEnv(outDir);
    const settingsPath = cycleTestSettingsPath(outDir);
    const statePath = resolveMonthFlowerStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    const mod = await loadMainModule("ineligible");
    let calls = 0;
    const result = await mod.runMonthFlowerBuyAutoLoop({
      async request() { calls += 1; return raw({ monthFlower: { buyCount: 1 } }); },
    }, "test-token", makeMonthFlowerSync({ buyCount: 1 }), {});
    assert.equal(calls, 0);
    assert.equal(result.phase, "blocked");
    assert.equal(result.requestAttempted, false);
    assert.equal(result.reasons.includes("buy-count-not-zero"), true);
    const saved = readState(statePath);
    assert.deepEqual(saved.claims, []);
    assert.equal(saved.lastObservation.phase, "blocked");
    assert.equal(saved.lastObservation.flowerId, FLOWER_ID);
  });
});

test("month-flower-scan sends zero requests, writes lastObservation and preserves existing claims", async () => {
  await withIsolatedMonthFlowerTest(async (outDir) => {
    configureMonthFlowerEnv(outDir, {
      env: { AUTO_ONLY: "month-flower-scan" },
    });
    const settingsPath = cycleTestSettingsPath(outDir);
    const statePath = resolveMonthFlowerStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    const frozenClaim = {
      attemptId: "existing-confirmed-probe",
      phase: "confirmed",
      iface: "gs.monthFlower.buy",
      args: {},
      budget: 1,
      flowerId: FLOWER_ID,
      target: { flowerId: FLOWER_ID },
    };
    fs.writeFileSync(statePath, JSON.stringify({
      version: 1,
      profileId: TEST_PROFILE_ID,
      budgetPerFlower: 1,
      claims: [frozenClaim],
      lastObservation: null,
      updatedAt: null,
    }), "utf8");
    const mod = await loadMainModule("scan");
    let requestCalls = 0;
    const ws = {
      async request() { requestCalls += 1; throw new Error("scan must not request"); },
    };
    const result = await mod.runMonthFlowerScanAutoLoop(ws, "test-token", makeMonthFlowerSync(), {});
    assert.equal(requestCalls, 0);
    assert.equal(result.requestAttempted, false);
    assert.equal(result.phase, "observed");
    assert.equal(result.flowerId, FLOWER_ID);
    assert.equal(result.currentOffer.price.amount, 168);
    const saved = readState(statePath);
    assert.deepEqual(saved.claims, [frozenClaim]);
    assert.equal(saved.lastObservation.flowerId, FLOWER_ID);
    assert.equal(saved.lastObservation.currentOffer.price.amount, 168);
    assert.equal(saved.lastObservation.at, new Date(FIXED_NOW_MS).toISOString());
    assert.equal(/"uid"|"token"|"cookie"/.test(JSON.stringify(result)), false);

    const logs = [];
    const freshStatePath = path.join(outDir, "runtime", "system", "month-flower-gate", "scan-only.json");
    const direct = runMonthFlowerOnlyScan({
      syncValue: makeMonthFlowerSync(),
      statePath: freshStatePath,
      profileId: TEST_PROFILE_ID,
      nowMs: FIXED_NOW_MS,
      log: (entry) => logs.push(entry),
    });
    assert.equal(logs.length, 1);
    assert.deepEqual(logs[0], direct);
    assert.equal(direct.observationWritten, true);
    assert.deepEqual(readState(freshStatePath).claims, []);
    assert.equal(readState(freshStatePath).lastObservation.flowerId, FLOWER_ID);
  });
});

test("a confirmed flower A stays recorded; next once can buy a different live flower B and never buys A again", async () => {
  await withIsolatedMonthFlowerTest(async (outDir) => {
    const settingsPath = configureMonthFlowerEnv(outDir, {
      env: { [MONTH_FLOWER_ENV_EXPECTED_ID]: String(FLOWER_ID) },
    });
    const statePath = resolveMonthFlowerStatePath({ settingsPath, profileId: TEST_PROFILE_ID });
    const mod = await loadMainModule("crossDay");
    const requestLog = [];
    const wsA = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        return raw({ monthFlower: { flowerId: FLOWER_ID, buyCount: 1 } });
      },
    };
    const first = await mod.runMonthFlowerBuyAutoLoop(wsA, "test-token", makeMonthFlowerSync(), {});
    assert.equal(first.phase, "confirmed");
    assert.equal(requestLog.length, 1);

    const NEXT_NOW_MS = Date.parse("2026-12-26T00:30:00+08:00");
    const NEW_FLOWER_ID = 21800;
    process.env[MONTH_FLOWER_ENV_EXPECTED_ID] = String(NEW_FLOWER_ID);
    const oldNow = Date.now;
    Date.now = () => NEXT_NOW_MS;
    try {
      const nextSync = makeMonthFlowerSync({
        flowerId: NEW_FLOWER_ID,
        startSec: END_SEC,
        endSec: END_SEC + 30 * 86400,
        vipInvalidTime: new Date(NEXT_NOW_MS + 60 * 60 * 1000).toISOString(),
      });
      const wsB = {
        async request(iface, args) {
          requestLog.push({ iface, args });
          return raw({ monthFlower: { flowerId: NEW_FLOWER_ID, buyCount: 1 } });
        },
      };
      const second = await mod.runMonthFlowerBuyAutoLoop(wsB, "test-token", nextSync, {});
      assert.equal(second.phase, "confirmed");
      assert.equal(second.flowerId, NEW_FLOWER_ID);
      const saved = readState(statePath);
      assert.equal(saved.claims.length, 2);
      assert.deepEqual(saved.claims.map((claim) => claim.phase), ["confirmed", "confirmed"]);
      assert.deepEqual(saved.claims.map((claim) => claim.flowerId), [FLOWER_ID, NEW_FLOWER_ID]);
      assert.equal(saved.claims[0].target.flowerId, FLOWER_ID);
      assert.equal(saved.claims[1].target.flowerId, NEW_FLOWER_ID);
      assert.equal(requestLog.length, 2);
      assert.equal(requestLog.every((entry) => entry.iface === "gs.monthFlower.buy" && Object.keys(entry.args).length === 0), true);

      let thirdCalls = 0;
      const third = await mod.runMonthFlowerBuyAutoLoop({
        async request() { thirdCalls += 1; return raw({}); },
      }, "test-token", nextSync, {});
      assert.equal(thirdCalls, 0);
      assert.equal(third.phase, "state-blocked");
      assert.equal(third.attemptPhase, "confirmed");
      assert.equal(third.reasons.includes("flower-already-confirmed"), true);
      assert.equal(requestLog.length, 2);
    } finally {
      Date.now = oldNow;
    }
  });
});

test("gs.monthFlower.buy is registered in the contract, classified none, packaged, and only buy interface appears in the gate", () => {
  const entry = AUTOMATION_GAME_CONTRACT.interfaces.find((candidate) => candidate.iface === "gs.monthFlower.buy");
  assert.ok(entry);
  assert.equal(entry.domain, "month-flower");
  assert.equal(entry.evidence, "schema");
  assert.equal(entry.argSchema, "G.GS.monthFlowerIface.IArg_buy");
  assert.deepEqual(entry.argKeys, []);
  assert.equal(classifyExperienceInterface("gs.monthFlower.buy").kind, "none");

  const source = fs.readFileSync(new URL("./month-flower-gate.mjs", import.meta.url), "utf8");
  const code = source.split("\n").filter((line) => !line.trim().startsWith("//")).join("\n");
  const ifaces = [...new Set(code.match(/gs\.[A-Za-z0-9_$]+\.[A-Za-z0-9_$]+/g) || [])];
  assert.deepEqual(ifaces, ["gs.monthFlower.buy"]);
  assert.equal(/\brequestSync\s*\(/.test(code), false);

  const green = fs.readFileSync(new URL("./system/package-green.mjs", import.meta.url), "utf8");
  assert.match(green, /"month-flower-gate\.mjs"/);

  const mainSource = fs.readFileSync(new URL("./inspect-garden-dryrun.mjs", import.meta.url), "utf8");
  const loginIndex = mainSource.indexOf("await openGameWsSession(");
  const earlyCallIndex = mainSource.indexOf("dispatchAutoOnlyGates(AUTO_ONLY_EARLY_ROUTE_GATES");
  const lazyIndex = mainSource.indexOf('const lazyRaw = await rawRequest(ws, gsToken, "gs.usr.lazySync");');
  assert.ok(loginIndex > 0);
  assert.ok(earlyCallIndex > loginIndex);
  assert.ok(lazyIndex > earlyCallIndex);
  const scanIndex = AUTO_ONLY_EARLY_ROUTE_GATES.findIndex((gate) => gate.route === "monthFlowerScanRoute");
  const buyIndex = AUTO_ONLY_EARLY_ROUTE_GATES.findIndex((gate) => gate.route === "monthFlowerBuyRoute");
  assert.ok(scanIndex >= 0);
  assert.equal(buyIndex, scanIndex + 1);
  assert.equal(AUTO_ONLY_EARLY_ROUTE_GATES[scanIndex].runner, "runMonthFlowerScanAutoLoop");
  assert.equal(AUTO_ONLY_EARLY_ROUTE_GATES[buyIndex].runner, "runMonthFlowerBuyAutoLoop");
  assert.equal(resolveMonthFlowerScanAutoLoop({
    AUTO_ONLY: "month-flower-scan", ACTION: "auto-loop", MAX_CYCLES: "1",
  }).enabled, true);
  assert.equal(resolveMonthFlowerBuyAutoLoop({
    AUTO_ONLY: "month-flower-buy", ACTION: "auto-loop", MAX_CYCLES: "1",
  }).enabled, true);
});
