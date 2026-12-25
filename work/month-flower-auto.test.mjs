import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { planMonthFlowerAuto } from "./month-flower-auto-plan.mjs";
import {
  MONTH_FLOWER_AUTO_ENABLED_ENV,
  isMonthFlowerAutoEnabled,
  runMonthFlowerAutoCycle,
} from "./month-flower-auto.mjs";
import { readMonthFlowerState, resolveMonthFlowerStatePath } from "./month-flower-gate.mjs";
import { makeSync } from "./fixtures/cycle-test-helpers.mjs";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const OLD_ID = 21700;
const NEW_ID = 21701;
const OLD_END_MS = Date.parse("2026-12-26T00:00:00.000+08:00");
const OLD_START_MS = Date.parse("2026-11-26T00:00:00.000+08:00");
const NEW_END_MS = Date.parse("2027-01-26T00:00:00.000+08:00");
const WINDOW_START_MS = OLD_END_MS - 4 * HOUR;
const WINDOW_END_MS = OLD_END_MS - 30 * MINUTE;
const NOW_SAFE_MS = Date.parse("2026-12-25T20:30:00.000+08:00");
const PROFILE_ID = "month-flower-auto-test";

function makeAutoSync({
  flowerId = OLD_ID,
  startMs = OLD_START_MS,
  endMs = OLD_END_MS,
  costText = "1,168",
  buyCount = 0,
  vipActive = true,
  vipUnknown = false,
  yuanbao = 500,
} = {}) {
  const sync = makeSync({}, 0);
  sync.monthFlower = { flowerId, buyCount };
  sync.$usrTot.data.dmd = yuanbao;
  sync.$usrTot.openMap = {
    shop_item_5: {
      ext: {
        [String(flowerId)]: [costText, Math.floor(startMs / 1000), Math.floor(endMs / 1000)],
      },
    },
  };
  if (vipActive) sync.rchgTot.cardMap = { 1: { type: 1, isMain: true } };
  if (vipUnknown) delete sync.rchgTot.cardMap;
  return sync;
}

function confirmedState(ids, extra = {}) {
  return {
    claims: ids.map((flowerId) => ({ phase: "confirmed", flowerId })),
    ...extra,
  };
}

function makeTempState() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "month-flower-auto-"));
  return { dir, statePath: path.join(dir, "state.json"), cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

function makeRequest(responseMode = "confirm") {
  const calls = [];
  const request = async (iface, args, message) => {
    calls.push({ iface, args, message });
    if (responseMode === "throw") throw new Error("network-down");
    if (responseMode === "empty") return { value: {} };
    return { value: { monthFlower: { flowerId: OLD_ID, buyCount: 1 } } };
  };
  return { calls, request };
}

test("pure planner waits before safe window, opens VIP activation window, never buys early on 12/24", () => {
  const early = planMonthFlowerAuto({
    syncValue: makeAutoSync({ vipActive: false }),
    nowMs: Date.parse("2026-12-24T20:00:00.000+08:00"),
    state: null,
    snapshotFresh: true,
  });
  assert.equal(early.action, "none");
  assert.equal(early.phase, "waiting-vip-window");
  assert.equal(early.windowStartMs, WINDOW_START_MS);
  assert.equal(early.windowEndMs, WINDOW_END_MS);
  for (const [nowMs, expected] of [
    [WINDOW_START_MS - 1, "waiting-vip-window"],
    [WINDOW_START_MS, "vip-activation-window"],
    [WINDOW_END_MS, "vip-activation-window"],
    [WINDOW_END_MS + 1, "blocked"],
  ]) {
    const plan = planMonthFlowerAuto({
      syncValue: makeAutoSync({ vipActive: false }),
      nowMs,
      state: null,
      snapshotFresh: true,
    });
    assert.equal(plan.phase, expected, new Date(nowMs).toISOString());
    assert.equal(plan.action, "none");
  }
});

test("pure planner buys current once when VIP active inside window, and blocks bad price/balance/fields", () => {
  const ok = planMonthFlowerAuto({
    syncValue: makeAutoSync(),
    nowMs: NOW_SAFE_MS,
    state: { claims: [] },
    snapshotFresh: true,
  });
  assert.equal(ok.phase, "buy-current");
  assert.equal(ok.action, "buy");
  assert.equal(ok.target, "current");
  assert.equal(ok.flowerId, OLD_ID);
  assert.equal(ok.maxPriceYuanbao, 168);
  assert.equal(ok.priceYuanbao, 168);

  const tooExpensive = planMonthFlowerAuto({
    syncValue: makeAutoSync({ costText: "1,169" }),
    nowMs: NOW_SAFE_MS,
    state: null,
    snapshotFresh: true,
  });
  assert.equal(tooExpensive.action, "none");
  assert.equal(tooExpensive.phase, "blocked");
  assert.equal(tooExpensive.reasons.includes("price-exceeds-max"), true);

  const lowerBudget = planMonthFlowerAuto({
    syncValue: makeAutoSync(),
    nowMs: NOW_SAFE_MS,
    state: null,
    snapshotFresh: true,
    maxPriceYuanbao: 167,
  });
  assert.equal(lowerBudget.action, "none");
  assert.equal(lowerBudget.reasons.includes("price-exceeds-max"), true);

  const poor = planMonthFlowerAuto({
    syncValue: makeAutoSync({ yuanbao: 167 }),
    nowMs: NOW_SAFE_MS,
    state: null,
    snapshotFresh: true,
  });
  assert.equal(poor.action, "none");
  assert.equal(poor.reasons.includes("yuanbao-insufficient"), true);

  for (const syncValue of [
    makeAutoSync({ vipUnknown: true }),
    makeAutoSync({ endMs: Number.NaN }),
    null,
  ]) {
    const plan = planMonthFlowerAuto({ syncValue, nowMs: NOW_SAFE_MS, state: null, snapshotFresh: true });
    assert.equal(plan.action, "none");
    assert.equal(plan.phase, "blocked");
  }
});

test("pure planner never trusts stale snapshots and requires fresh login marker", () => {
  const stale = planMonthFlowerAuto({
    syncValue: makeAutoSync(),
    nowMs: NOW_SAFE_MS,
    state: null,
    snapshotFresh: false,
  });
  assert.equal(stale.action, "none");
  assert.equal(stale.phase, "waiting-fresh-sync");
  assert.equal(stale.reasons.includes("fresh-login-snapshot-required"), true);
});

test("pure planner honors existing ledger: confirmed current waits, confirmed old + new snapshot buys new once, both done", () => {
  const currentConfirmed = planMonthFlowerAuto({
    syncValue: makeAutoSync(),
    nowMs: NOW_SAFE_MS,
    state: confirmedState([OLD_ID]),
    snapshotFresh: true,
  });
  assert.equal(currentConfirmed.action, "none");
  assert.equal(currentConfirmed.phase, "waiting-new");

  const expiredOldSnapshot = planMonthFlowerAuto({
    syncValue: makeAutoSync(),
    nowMs: OLD_END_MS + 10 * MINUTE,
    state: confirmedState([OLD_ID]),
    snapshotFresh: true,
  });
  assert.equal(expiredOldSnapshot.action, "none");
  assert.equal(expiredOldSnapshot.phase, "waiting-fresh-sync");

  const newSync = makeAutoSync({
    flowerId: NEW_ID,
    startMs: OLD_END_MS,
    endMs: NEW_END_MS,
  });
  const buyNew = planMonthFlowerAuto({
    syncValue: newSync,
    nowMs: OLD_END_MS + 10 * MINUTE,
    state: confirmedState([OLD_ID]),
    snapshotFresh: true,
  });
  assert.equal(buyNew.action, "buy");
  assert.equal(buyNew.phase, "buy-new");
  assert.equal(buyNew.target, "new");
  assert.equal(buyNew.flowerId, NEW_ID);

  const done = planMonthFlowerAuto({
    syncValue: newSync,
    nowMs: OLD_END_MS + 10 * MINUTE,
    state: confirmedState([OLD_ID, NEW_ID]),
    snapshotFresh: true,
  });
  assert.equal(done.action, "none");
  assert.equal(done.phase, "done");

  const pendingResidue = planMonthFlowerAuto({
    syncValue: makeAutoSync(),
    nowMs: NOW_SAFE_MS,
    state: { claims: [{ phase: "pending", flowerId: OLD_ID }] },
    snapshotFresh: true,
  });
  assert.equal(pendingResidue.action, "none");
  assert.equal(pendingResidue.phase, "state-blocked");

  const boughtServer = planMonthFlowerAuto({
    syncValue: makeAutoSync({ buyCount: 1 }),
    nowMs: NOW_SAFE_MS,
    state: null,
    snapshotFresh: true,
  });
  assert.equal(boughtServer.action, "none");
  assert.equal(boughtServer.reasons.includes("buy-count-not-zero"), true);
});

test("wrapper verification switch defaults closed with zero request and zero state IO", async () => {
  assert.equal(MONTH_FLOWER_AUTO_ENABLED_ENV, "MONTH_FLOWER_AUTO_ENABLED");
  assert.equal(isMonthFlowerAutoEnabled({}), false);
  assert.equal(isMonthFlowerAutoEnabled({ MONTH_FLOWER_AUTO_ENABLED: "true" }), false);
  assert.equal(isMonthFlowerAutoEnabled({ MONTH_FLOWER_AUTO_ENABLED: "1" }), true);
  const tmp = makeTempState();
  try {
    const { calls, request } = makeRequest();
    const result = await runMonthFlowerAutoCycle({
      syncValue: makeAutoSync(), snapshotFresh: true, statePath: tmp.statePath,
      profileId: PROFILE_ID, nowMs: NOW_SAFE_MS, request, env: {}, log: () => {},
    });
    assert.equal(result.action, "none");
    assert.equal(result.requestAttempted, false);
    assert.equal(calls.length, 0);
    assert.equal(fs.existsSync(tmp.statePath), false);
  } finally { tmp.cleanup(); }
});

test("wrapper buys current exactly once through shared ledger, persists plan, and never re-buys confirmed current", async () => {
  const tmp = makeTempState();
  try {
    const { calls, request } = makeRequest();
    const result = await runMonthFlowerAutoCycle({
      syncValue: makeAutoSync(), snapshotFresh: true, statePath: tmp.statePath,
      profileId: PROFILE_ID, nowMs: NOW_SAFE_MS, request,
      env: { MONTH_FLOWER_AUTO_ENABLED: "1" }, log: () => {},
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].iface, "gs.monthFlower.buy");
    assert.deepEqual(calls[0].args, {});
    assert.equal(result.requestAttempted, true);
    assert.equal(result.lastOutcome.phase, "confirmed");
    const loaded = readMonthFlowerState(tmp.statePath);
    assert.equal(loaded.ok, true);
    assert.equal(loaded.state.claims.length, 1);
    assert.equal(loaded.state.claims[0].phase, "confirmed");
    assert.equal(loaded.state.claims[0].flowerId, OLD_ID);
    assert.equal(loaded.state.autoPlan.phase, "buy-current");

    const second = await runMonthFlowerAutoCycle({
      syncValue: makeAutoSync(), snapshotFresh: true, statePath: tmp.statePath,
      profileId: PROFILE_ID, nowMs: NOW_SAFE_MS + 1000, request,
      env: { MONTH_FLOWER_AUTO_ENABLED: "1" }, log: () => {},
    });
    assert.equal(calls.length, 1);
    assert.equal(second.action, "none");
    assert.equal(second.phase, "waiting-new");
    const afterNoBuyWrite = readMonthFlowerState(tmp.statePath);
    assert.equal(afterNoBuyWrite.ok, true);
    assert.equal(afterNoBuyWrite.state.claims.length, 1);
    assert.equal(afterNoBuyWrite.state.claims[0].phase, "confirmed");
    assert.equal(afterNoBuyWrite.state.autoPlan.phase, "waiting-new");
    assert.equal(calls.length, 1);
  } finally { tmp.cleanup(); }
});

test("wrapper reuses manual gate confirmed ledger, blocks stale/residue/unknown and does not call request", async () => {
  const tmp = makeTempState();
  try {
    fs.mkdirSync(path.dirname(tmp.statePath), { recursive: true });
    fs.writeFileSync(tmp.statePath, JSON.stringify({
      version: 1, profileId: PROFILE_ID, budgetPerFlower: 1,
      claims: [{ phase: "confirmed", flowerId: OLD_ID }], lastObservation: null, updatedAt: null,
    }));
    const { calls, request } = makeRequest();
    const manualConfirmed = await runMonthFlowerAutoCycle({
      syncValue: makeAutoSync(), snapshotFresh: true, statePath: tmp.statePath,
      profileId: PROFILE_ID, nowMs: NOW_SAFE_MS, request,
      env: { MONTH_FLOWER_AUTO_ENABLED: "1" }, log: () => {},
    });
    assert.equal(manualConfirmed.action, "none");
    assert.equal(calls.length, 0);

    const tmp2 = makeTempState();
    try {
      const stale = await runMonthFlowerAutoCycle({
        syncValue: makeAutoSync(), snapshotFresh: false, statePath: tmp2.statePath,
        profileId: PROFILE_ID, nowMs: NOW_SAFE_MS, request,
        env: { MONTH_FLOWER_AUTO_ENABLED: "1" }, log: () => {},
      });
      assert.equal(stale.phase, "waiting-fresh-sync");
      const noRequest = await runMonthFlowerAutoCycle({
        syncValue: makeAutoSync(), snapshotFresh: true, statePath: tmp2.statePath,
        profileId: PROFILE_ID, nowMs: NOW_SAFE_MS, request: null,
        env: { MONTH_FLOWER_AUTO_ENABLED: "1" }, log: () => {},
      });
      assert.equal(noRequest.action, "none");
      assert.equal(calls.length, 0);
    } finally { tmp2.cleanup(); }
  } finally { tmp.cleanup(); }
});

test("wrapper concurrent auto/manual buys serialize on the shared ledger lock and only one request fires", async () => {
  const tmp = makeTempState();
  try {
    const first = makeRequest();
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const delayedRequest = async (iface, args, message) => {
      first.calls.push({ iface, args, message });
      await gate;
      return { value: { monthFlower: { flowerId: OLD_ID, buyCount: 1 } } };
    };
    const p1 = runMonthFlowerAutoCycle({
      syncValue: makeAutoSync(), snapshotFresh: true, statePath: tmp.statePath,
      profileId: PROFILE_ID, nowMs: NOW_SAFE_MS, request: delayedRequest,
      env: { MONTH_FLOWER_AUTO_ENABLED: "1" }, log: () => {},
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    const second = await runMonthFlowerAutoCycle({
      syncValue: makeAutoSync(), snapshotFresh: true, statePath: tmp.statePath,
      profileId: PROFILE_ID, nowMs: NOW_SAFE_MS + 1, request: first.request,
      env: { MONTH_FLOWER_AUTO_ENABLED: "1" }, log: () => {},
    });
    release();
    const firstResult = await p1;
    assert.equal(first.calls.length, 1);
    assert.equal(firstResult.requestAttempted, true);
    assert.equal(second.requestAttempted, false);
    assert.equal(second.action, "none");
    assert.equal(second.reasons.includes("gate-busy") || second.reasons.includes("prior-non-confirmed-attempt"), true);
    const loaded = readMonthFlowerState(tmp.statePath);
    assert.equal(loaded.state.claims.filter((claim) => claim.phase === "confirmed").length, 1);
  } finally { tmp.cleanup(); }
});

test("wrapper rejects invalid/missing state path with zero requests", async () => {
  const tmp = makeTempState();
  try {
    fs.writeFileSync(tmp.statePath, "{broken");
    const { calls, request } = makeRequest();
    const result = await runMonthFlowerAutoCycle({
      syncValue: makeAutoSync(), snapshotFresh: true, statePath: tmp.statePath,
      profileId: PROFILE_ID, nowMs: NOW_SAFE_MS, request,
      env: { MONTH_FLOWER_AUTO_ENABLED: "1" }, log: () => {},
    });
    assert.equal(result.action, "none");
    assert.equal(result.phase, "state-blocked");
    assert.equal(calls.length, 0);
  } finally { tmp.cleanup(); }
  const noPath = await runMonthFlowerAutoCycle({
    syncValue: makeAutoSync(), snapshotFresh: true, profileId: PROFILE_ID,
    nowMs: NOW_SAFE_MS, request: async () => { throw new Error("must not call"); },
    env: { MONTH_FLOWER_AUTO_ENABLED: "1" }, log: () => {},
  });
  assert.equal(noPath.action, "none");
  assert.equal(noPath.reasons.includes("state-path-unavailable"), true);
});
