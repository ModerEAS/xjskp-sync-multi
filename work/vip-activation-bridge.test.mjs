import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { planVipActivationBridge, runVipActivationBridge } from "./vip-activation-bridge.mjs";
import { runMonthFlowerAutoCycle } from "./month-flower-auto.mjs";
import { readMonthFlowerState } from "./month-flower-gate.mjs";
import { readRoadGrowBoxState } from "./roadgrow-box-gate.mjs";
import { readRoadGrowBox60State } from "./roadgrow-box60-gate.mjs";
import { makeSync } from "./fixtures/cycle-test-helpers.mjs";

const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;
const OLD_ID = 21700;
const OLD_START_MS = Date.parse("2026-11-26T00:00:00.000+08:00");
const OLD_END_MS = Date.parse("2026-12-26T00:00:00.000+08:00");
const NOW = Date.parse("2026-12-25T20:30:00.000+08:00");
const PROFILE_ID = "vip-activation-bridge-test";
const CONFIG = {
  available: true,
  gradeThresholds: [10, 25, 60, 100],
  gradeRewards: [[11, 10000], [1008, 1], [1008, 1], [21282, 1]],
};

function makeBridgeSync({ vipActive = false, score = 25, gradeRecord = [0] } = {}) {
  const sync = makeSync({}, 0);
  sync.monthFlower = { flowerId: OLD_ID, buyCount: 0 };
  sync.$usrTot.data.dmd = 500;
  sync.$usrTot.openMap = {
    shop_item_5: { ext: { [String(OLD_ID)]: ["1,168", Math.floor(OLD_START_MS / 1000), Math.floor(OLD_END_MS / 1000)] } },
  };
  sync.roadGrow = { score, gradeRecord };
  if (vipActive) sync.rchgTot.cardMap = { 1: { type: 1, isMain: true } };
  return sync;
}

function makePaths() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vip-activation-bridge-"));
  return {
    dir,
    monthFlowerStatePath: path.join(dir, "month-flower.json"),
    boxStatePath: path.join(dir, "box.json"),
    box60StatePath: path.join(dir, "box60.json"),
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

function makeRequest(responder = "box1-confirmed") {
  const calls = [];
  const request = async (iface, args, message) => {
    calls.push({ iface, args, message });
    if (responder === "throw") throw new Error("network-down");
    if (responder === "box1-confirmed") return { value: { roadGrow: { score: 25, gradeRecord: [0, 1] } } };
    if (responder === "box2-confirmed") return { value: { roadGrow: { score: 60, gradeRecord: [0, 1, 2] } } };
    return { value: {} };
  };
  return { calls, request };
}

function stateWithActivation(windowEndMs, phase = "confirmed") {
  return { claims: [], vipActivation: { windowEndMs, boxIndex: 1, phase, attemptAtMs: NOW } };
}

test("bridge planner acts only in vip-activation-window and picks idx1 then idx2 eligible 1008 boxes", () => {
  const inWindow = planVipActivationBridge({
    syncValue: makeBridgeSync(), nowMs: NOW, config: CONFIG, snapshotFresh: true,
    monthFlowerState: { claims: [] }, box1HasProbe: false, box60HasProbe: false,
  });
  assert.equal(inWindow.phase, "ready-to-claim");
  assert.equal(inWindow.action, "recvBox");
  assert.equal(inWindow.boxIndex, 1);
  assert.equal(inWindow.boxKind, "box25");

  const box60 = planVipActivationBridge({
    syncValue: makeBridgeSync({ score: 60, gradeRecord: [0, 1] }), nowMs: NOW, config: CONFIG,
    snapshotFresh: true, monthFlowerState: { claims: [] },
    box1HasProbe: false, box60HasProbe: false,
  });
  assert.equal(box60.action, "recvBox");
  assert.equal(box60.boxIndex, 2);
  assert.equal(box60.boxKind, "box60");

  const skipBox1 = planVipActivationBridge({
    syncValue: makeBridgeSync({ score: 60, gradeRecord: [0, 1] }), nowMs: NOW, config: CONFIG,
    snapshotFresh: true, monthFlowerState: { claims: [] },
    box1HasProbe: true, box60HasProbe: false,
  });
  assert.equal(skipBox1.action, "recvBox");
  assert.equal(skipBox1.boxIndex, 2);

  const bothProbed = planVipActivationBridge({
    syncValue: makeBridgeSync({ score: 60, gradeRecord: [0, 1] }), nowMs: NOW, config: CONFIG,
    snapshotFresh: true, monthFlowerState: { claims: [] },
    box1HasProbe: true, box60HasProbe: true,
  });
  assert.equal(bothProbed.action, "none");
  assert.equal(bothProbed.phase, "no-eligible-vip-box");

  const early = planVipActivationBridge({
    syncValue: makeBridgeSync(), nowMs: Date.parse("2026-12-24T20:00:00.000+08:00"), config: CONFIG,
    snapshotFresh: true, monthFlowerState: { claims: [] },
  });
  assert.equal(early.action, "none");

  const active = planVipActivationBridge({
    syncValue: makeBridgeSync({ vipActive: true }), nowMs: NOW, config: CONFIG, snapshotFresh: true,
    monthFlowerState: { claims: [] },
  });
  assert.equal(active.action, "none");

  const stale = planVipActivationBridge({
    syncValue: makeBridgeSync(), nowMs: NOW, config: CONFIG, snapshotFresh: false,
    monthFlowerState: { claims: [] },
  });
  assert.equal(stale.phase, "waiting-fresh-sync");
  assert.equal(stale.action, "none");

  const below = planVipActivationBridge({
    syncValue: makeBridgeSync({ score: 24 }), nowMs: NOW, config: CONFIG, snapshotFresh: true,
    monthFlowerState: { claims: [] },
  });
  assert.equal(below.action, "none");
  assert.equal(below.phase, "no-eligible-vip-box");
});

test("bridge planner blocks same-window retry after any activation attempt, but allows a later window", () => {
  const same = planVipActivationBridge({
    syncValue: makeBridgeSync(), nowMs: NOW, config: CONFIG, snapshotFresh: true,
    monthFlowerState: stateWithActivation(OLD_END_MS - 30 * MINUTE),
  });
  assert.equal(same.action, "none");
  assert.equal(same.phase, "already-attempted-this-window");
  assert.equal(same.reasons.includes("vip-activation-already-attempted"), true);

  const oldWindow = planVipActivationBridge({
    syncValue: makeBridgeSync(), nowMs: NOW, config: CONFIG, snapshotFresh: true,
    monthFlowerState: stateWithActivation(OLD_END_MS - 30 * MINUTE - 31 * 24 * HOUR),
  });
  assert.equal(oldWindow.action, "recvBox");

  const pendingBuy = planVipActivationBridge({
    syncValue: makeBridgeSync(), nowMs: NOW, config: CONFIG, snapshotFresh: true,
    monthFlowerState: { claims: [{ phase: "pending", flowerId: OLD_ID }] },
  });
  assert.equal(pendingBuy.action, "none");
  assert.notEqual(pendingBuy.monthFlowerPhase, "vip-activation-window");
});

test("bridge wrapper claims box25 once on fresh window snapshot, records ledger, then resumes buy-current only on next fresh vip-active snapshot", async () => {
  const p = makePaths();
  try {
    fs.writeFileSync(p.monthFlowerStatePath, JSON.stringify({
      version: 1, profileId: PROFILE_ID, budgetPerFlower: 1, claims: [],
      autoPlan: { phase: "vip-activation-window", sentinel: "keep" }, lastObservation: null, updatedAt: null,
    }));
    const { calls, request } = makeRequest("box1-confirmed");
    const first = await runVipActivationBridge({
      syncValue: makeBridgeSync(), snapshotFresh: true, nowMs: NOW, request, config: CONFIG,
      profileId: PROFILE_ID, monthFlowerStatePath: p.monthFlowerStatePath,
      boxStatePath: p.boxStatePath, box60StatePath: p.box60StatePath,
      env: { MONTH_FLOWER_AUTO_ENABLED: "1" }, log: () => {},
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].iface, "gs.roadGrow.recvBox");
    assert.deepEqual(calls[0].args, { idx: 1 });
    assert.equal(first.requestAttempted, true);
    assert.equal(first.outcome.phase, "confirmed");
    const loaded = readMonthFlowerState(p.monthFlowerStatePath);
    assert.equal(loaded.ok, true);
    assert.equal(loaded.state.vipActivation.windowEndMs, OLD_END_MS - 30 * MINUTE);
    assert.equal(loaded.state.vipActivation.boxIndex, 1);
    assert.equal(loaded.state.vipActivation.phase, "confirmed");
    assert.equal(loaded.state.claims.length, 0);
    assert.equal(loaded.state.autoPlan.phase, "vip-activation-window");
    assert.equal(loaded.state.autoPlan.sentinel, "keep");
    assert.equal(readRoadGrowBoxState(p.boxStatePath).state.probe.phase, "confirmed");

    const second = await runVipActivationBridge({
      syncValue: makeBridgeSync(), snapshotFresh: true, nowMs: NOW + 1000, request, config: CONFIG,
      profileId: PROFILE_ID, monthFlowerStatePath: p.monthFlowerStatePath,
      boxStatePath: p.boxStatePath, box60StatePath: p.box60StatePath,
      env: { MONTH_FLOWER_AUTO_ENABLED: "1" }, log: () => {},
    });
    assert.equal(calls.length, 1);
    assert.equal(second.phase, "already-attempted-this-window");
    assert.equal(second.action, "none");

    const buyAfter = makeRequest("box1-confirmed");
    const buyResult = await runMonthFlowerAutoCycle({
      syncValue: makeBridgeSync({ vipActive: true, score: 25, gradeRecord: [0, 1] }),
      snapshotFresh: true, nowMs: NOW + 2000, request: buyAfter.request,
      profileId: PROFILE_ID, statePath: p.monthFlowerStatePath,
      env: { MONTH_FLOWER_AUTO_ENABLED: "1" }, log: () => {},
    });
    assert.equal(buyResult.action, "buy");
    assert.equal(buyResult.phase, "buy-current");
    assert.equal(buyAfter.calls.length, 1);
    assert.equal(buyAfter.calls[0].iface, "gs.monthFlower.buy");
    assert.deepEqual(buyAfter.calls[0].args, {});
  } finally { p.cleanup(); }
});

test("bridge wrapper uses box60 when 25 is already claimed and stays zero-request on failure/retry", async () => {
  const p = makePaths();
  try {
    const { calls, request } = makeRequest("box2-confirmed");
    const result = await runVipActivationBridge({
      syncValue: makeBridgeSync({ score: 60, gradeRecord: [0, 1] }), snapshotFresh: true, nowMs: NOW,
      request, config: CONFIG, profileId: PROFILE_ID, monthFlowerStatePath: p.monthFlowerStatePath,
      boxStatePath: p.boxStatePath, box60StatePath: p.box60StatePath,
      env: { MONTH_FLOWER_AUTO_ENABLED: "1" }, log: () => {},
    });
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].args, { idx: 2 });
    assert.equal(result.outcome.phase, "confirmed");
    assert.equal(readRoadGrowBox60State(p.box60StatePath).state.probe.phase, "confirmed");
    assert.equal(readMonthFlowerState(p.monthFlowerStatePath).state.vipActivation.boxIndex, 2);

    const failPaths = makePaths();
    try {
      const failCalls = makeRequest("throw");
      const fail = await runVipActivationBridge({
        syncValue: makeBridgeSync(), snapshotFresh: true, nowMs: NOW, request: failCalls.request,
        config: CONFIG, profileId: PROFILE_ID, monthFlowerStatePath: failPaths.monthFlowerStatePath,
        boxStatePath: failPaths.boxStatePath, box60StatePath: failPaths.box60StatePath,
        env: { MONTH_FLOWER_AUTO_ENABLED: "1" }, log: () => {},
      });
      assert.equal(failCalls.calls.length, 1);
      assert.equal(fail.requestAttempted, true);
      assert.equal(fail.outcome.phase, "delivery-unknown");
      const retry = await runVipActivationBridge({
        syncValue: makeBridgeSync(), snapshotFresh: true, nowMs: NOW + 1000, request: failCalls.request,
        config: CONFIG, profileId: PROFILE_ID, monthFlowerStatePath: failPaths.monthFlowerStatePath,
        boxStatePath: failPaths.boxStatePath, box60StatePath: failPaths.box60StatePath,
        env: { MONTH_FLOWER_AUTO_ENABLED: "1" }, log: () => {},
      });
      assert.equal(failCalls.calls.length, 1);
      assert.equal(retry.action, "none");
    } finally { failPaths.cleanup(); }
  } finally { p.cleanup(); }
});

test("bridge wrapper serializes concurrent calls on shared month-flower ledger lock and sends only one recvBox", async () => {
  const p = makePaths();
  try {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const calls = [];
    const delayed = async (iface, args) => {
      calls.push({ iface, args });
      await gate;
      return { value: { roadGrow: { score: 25, gradeRecord: [0, 1] } } };
    };
    const firstPromise = runVipActivationBridge({
      syncValue: makeBridgeSync(), snapshotFresh: true, nowMs: NOW, request: delayed, config: CONFIG,
      profileId: PROFILE_ID, monthFlowerStatePath: p.monthFlowerStatePath,
      boxStatePath: p.boxStatePath, box60StatePath: p.box60StatePath,
      env: { MONTH_FLOWER_AUTO_ENABLED: "1" }, log: () => {},
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    const second = await runVipActivationBridge({
      syncValue: makeBridgeSync(), snapshotFresh: true, nowMs: NOW + 1, request: delayed, config: CONFIG,
      profileId: PROFILE_ID, monthFlowerStatePath: p.monthFlowerStatePath,
      boxStatePath: p.boxStatePath, box60StatePath: p.box60StatePath,
      env: { MONTH_FLOWER_AUTO_ENABLED: "1" }, log: () => {},
    });
    release();
    const first = await firstPromise;
    assert.equal(calls.length, 1);
    assert.equal(first.requestAttempted, true);
    assert.equal(first.outcome.phase, "confirmed");
    assert.equal(second.action, "none");
    assert.equal(second.requestAttempted, false);
    assert.equal(second.phase, "state-blocked");
    assert.equal(second.reasons.includes("gate-busy"), true);
  } finally { p.cleanup(); }
});

test("bridge wrapper verification switch off is zero IO and zero request", async () => {
  const p = makePaths();
  try {
    const { calls, request } = makeRequest();
    const result = await runVipActivationBridge({
      syncValue: makeBridgeSync(), snapshotFresh: true, nowMs: NOW, request, config: CONFIG,
      profileId: PROFILE_ID, monthFlowerStatePath: p.monthFlowerStatePath,
      boxStatePath: p.boxStatePath, box60StatePath: p.box60StatePath, env: {}, log: () => {},
    });
    assert.equal(result.phase, "verification-gate-closed");
    assert.equal(calls.length, 0);
    assert.equal(fs.existsSync(p.monthFlowerStatePath), false);
    assert.equal(fs.existsSync(p.boxStatePath), false);
  } finally { p.cleanup(); }
});
