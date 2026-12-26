import assert from "node:assert/strict";
import fs from "node:fs";
import { readDryrunSourceBundle } from "./fixtures/dryrun-source-bundle.mjs";
import test from "node:test";

import {
  AUTO_ONLY_EARLY_ROUTE_GATES,
  AUTO_ONLY_LATE_ROUTE_GATES,
  AUTO_ONLY_STATELESS_RUNNERS,
  dispatchAutoOnlyGates,
} from "./auto-only-route-dispatch-line.mjs";

const EARLY_ROUTES = [
  "signScanRoute", "collectionScanRoute", "roadGrowOnlyRoute", "roadGrowScanRoute", "roadGrowBoxRoute",
  "roadGrowBox60Route", "roadGrowClaimRoute", "monthFlowerScanRoute", "monthFlowerBuyRoute", "flowerUpgradeOnlyRoute",
  "achievementScanRoute", "achievementClaimRoute",
];
const LATE_ROUTES = [
  "flowerRackOnlyRoute", "benefitBoxOnlyRoute", "dailyTaskOnlyRoute", "signClaimOnlyRoute",
  "vipGiftOnlyRoute", "pearlOnlyRoute", "pearlDailyFreeOnlyRoute",
];
const STATELESS_RUNNERS = [
  "runSignScanAutoLoop", "runCollectionScanAutoLoop", "runRoadGrowOnlyAutoLoop", "runRoadGrowScanAutoLoop",
  "runRoadGrowBoxAutoLoop", "runRoadGrowBox60AutoLoop", "runRoadGrowClaimAutoLoop", "runMonthFlowerScanAutoLoop",
  "runMonthFlowerBuyAutoLoop", "runFlowerUpgradeOnlyAutoLoop", "runSignClaimOnlyAutoLoop",
  "runAchievementScanAutoLoop", "runAchievementClaimAutoLoop",
];
const STATEFUL_RUNNERS = [
  "runFlowerRackOnlyAutoLoop", "runBenefitBoxOnlyAutoLoop", "runDailyTaskOnlyAutoLoop",
  "runVipGiftOnlyAutoLoop", "runPearlOnlyAutoLoop", "runPearlDailyFreeOnlyAutoLoop",
];
const ALL_GATES = [...AUTO_ONLY_EARLY_ROUTE_GATES, ...AUTO_ONLY_LATE_ROUTE_GATES];

function captureClose() {
  const state = { count: 0 };
  return { state, ws: { close() { state.count += 1; } } };
}

test("AUTO_ONLY dispatch tables keep the exact early/late order and runner mapping", async () => {
  assert.deepEqual(AUTO_ONLY_EARLY_ROUTE_GATES.map((gate) => gate.route), EARLY_ROUTES);
  assert.deepEqual(AUTO_ONLY_LATE_ROUTE_GATES.map((gate) => gate.route), LATE_ROUTES);
  assert.equal(ALL_GATES.length, 19);
  assert.equal(new Set(ALL_GATES.map((gate) => gate.route)).size, 19);
  assert.equal(Object.isFrozen(AUTO_ONLY_EARLY_ROUTE_GATES), true);
  assert.equal(Object.isFrozen(AUTO_ONLY_LATE_ROUTE_GATES), true);
  for (const gate of ALL_GATES) {
    assert.equal(Object.isFrozen(gate), true, gate.route);
    assert.equal(typeof gate.runner, "string", gate.route);
  }
  const entry = await import("./auto-only-entry-line.mjs");
  assert.deepEqual(Object.keys(AUTO_ONLY_STATELESS_RUNNERS).sort(), [...STATELESS_RUNNERS].sort());
  for (const name of STATELESS_RUNNERS) {
    assert.equal(AUTO_ONLY_STATELESS_RUNNERS[name], entry[name], name);
    assert.equal(typeof AUTO_ONLY_STATELESS_RUNNERS[name], "function", name);
  }
  for (const name of STATEFUL_RUNNERS) {
    assert.equal(name in AUTO_ONLY_STATELESS_RUNNERS, false, name);
    assert.equal(typeof entry[name + "WithState"], "function", name);
  }
  assert.deepEqual(ALL_GATES.map((gate) => gate.runner).sort(),
    [...STATELESS_RUNNERS, ...STATEFUL_RUNNERS].sort());
  assert.deepEqual(
    ALL_GATES.filter((gate) => STATEFUL_RUNNERS.includes(gate.runner)).map((gate) => gate.route),
    ["flowerRackOnlyRoute", "benefitBoxOnlyRoute", "dailyTaskOnlyRoute", "vipGiftOnlyRoute", "pearlOnlyRoute", "pearlDailyFreeOnlyRoute"],
  );
});

test("dispatchAutoOnlyGates executes only the first enabled gate in table order, forwards args, and closes once", async () => {
  for (const gates of [AUTO_ONLY_EARLY_ROUTE_GATES, AUTO_ONLY_LATE_ROUTE_GATES]) {
    for (let i = 0; i < gates.length; i += 1) {
      const calls = [];
      const { state: closeState, ws } = captureClose();
      const token = { t: "gs-token" };
      const syncValue = { s: 1 };
      const options = { o: 1 };
      const routes = Object.fromEntries(gates.map((gate, j) => [gate.route, { enabled: j >= i }]));
      const runnerOverrides = Object.fromEntries(gates.map((gate) => [gate.runner, async (...args) => {
        calls.push({ runner: gate.runner, args });
      }]));
      const result = await dispatchAutoOnlyGates(gates, routes, ws, token, syncValue, options, runnerOverrides);
      assert.equal(result, true);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].runner, gates[i].runner);
      assert.deepEqual(calls[0].args, [ws, token, syncValue, options]);
      assert.equal(closeState.count, 1);
    }
    const { state: closeState, ws } = captureClose();
    const routes = Object.fromEntries(gates.map((gate) => [gate.route, { enabled: false }]));
    const called = [];
    const runnerOverrides = Object.fromEntries(gates.map((gate) => [gate.runner, async () => { called.push(gate.runner); }]));
    assert.equal(await dispatchAutoOnlyGates(gates, routes, ws, "t", {}, {}, runnerOverrides), false);
    assert.deepEqual(called, []);
    assert.equal(closeState.count, 0);
  }
});

test("dispatchAutoOnlyGates closes the socket once and rethrows on runner failure without trying later gates", async () => {
  const boom = new Error("dispatch boom");
  const { state: closeState, ws } = captureClose();
  let laterCalls = 0;
  const gates = [{ route: "firstRoute", runner: "firstRunner" }, { route: "secondRoute", runner: "secondRunner" }];
  const routes = { firstRoute: { enabled: true }, secondRoute: { enabled: true } };
  const runnerOverrides = {
    firstRunner: async () => { throw boom; },
    secondRunner: async () => { laterCalls += 1; },
  };
  let caught = null;
  try {
    await dispatchAutoOnlyGates(gates, routes, ws, "t", {}, {}, runnerOverrides);
  } catch (err) {
    caught = err;
  }
  assert.equal(caught, boom);
  assert.equal(closeState.count, 1);
  assert.equal(laterCalls, 0);
});

test("mainInternal uses exactly two dispatch calls at the original early/late positions and has no legacy gate branches", () => {
  const source = fs.readFileSync(new URL("./inspect-garden-dryrun.mjs", import.meta.url), "utf8");
  const mainStart = source.indexOf("async function mainInternal(");
  assert.ok(mainStart > 0);
  const mainSource = source.slice(mainStart);
  assert.equal(mainSource.split("await dispatchAutoOnlyGates(").length - 1, 2);
  assert.equal(/\n  if \([A-Za-z0-9]+Route\.enabled\) \{/.test(mainSource), false);
  const earlyAnchor = "AUTO_ONLY_EARLY_ROUTE_GATES,";
  const lateAnchor = "AUTO_ONLY_LATE_ROUTE_GATES,";
  const earlyIndex = mainSource.indexOf(earlyAnchor);
  const lateIndex = mainSource.indexOf(lateAnchor);
  const loginIndex = mainSource.indexOf("await openGameWsSession(");
  const lazyIndex = mainSource.indexOf('const lazyRaw = await rawRequest(ws, gsToken, "gs.usr.lazySync");');
  const ordersIndex = mainSource.indexOf('if (process.env.ACTION === "orders-status") {');
  const bundle = readDryrunSourceBundle();
  const driverModuleIndex = bundle.indexOf("export async function runRegularAutoLoopDriver(");
  const cycleIndex = bundle.indexOf("syncValue = await runGardenCycle(");
  const driverCallIndex = mainSource.indexOf("await runRegularAutoLoopDriver(");
  assert.ok(earlyIndex > loginIndex && earlyIndex < lazyIndex, "early dispatch must sit between login and first lazySync");
  assert.ok(lateIndex > lazyIndex && lateIndex < ordersIndex, "late dispatch must sit after startup sync and before orders-status");
  assert.ok(driverCallIndex > lateIndex, "regular loop driver call must follow the late dispatch");
  assert.ok(driverModuleIndex > 0 && cycleIndex > driverModuleIndex, "regular driver module must contain the runGardenCycle call");
  for (const [anchor, gates, endMarker] of [[earlyAnchor, AUTO_ONLY_EARLY_ROUTE_GATES], [lateAnchor, AUTO_ONLY_LATE_ROUTE_GATES]]) {
    const start = mainSource.indexOf(anchor);
    const end = mainSource.indexOf(")) return;", start);
    assert.ok(end > start, anchor);
    const block = mainSource.slice(start, end);
    for (const gate of gates) {
      assert.match(block, new RegExp(`\\b${gate.route}\\b`), `${anchor} must pass ${gate.route}`);
    }
    assert.match(block, /autoOnlyStatefulRunners/);
  }
});
