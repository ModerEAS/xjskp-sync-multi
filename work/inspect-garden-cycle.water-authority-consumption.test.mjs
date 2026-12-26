import assert from "node:assert/strict";
import test from "node:test";

import { waterSeededLandGroup } from "./garden-land-plant-line.mjs";
import { getPlantWaterRefillContext } from "./garden-plant-context.mjs";
import {
  getWaterDropAuthority,
  getWaterDropStatus,
  isActionableWaterDropAuthority,
} from "./garden-resource-status.mjs";
import { setWaterDropAuthority } from "./garden-waterdrop-authority.mjs";
import { makeLandEntries, makeSync } from "./fixtures/cycle-test-helpers.mjs";

const RESTORE_MS = 120_000;
const OFFSET_MS = 1_400;
const RTT_MS = 52;

function authorityFor(baseMs, offsetMs = OFFSET_MS) {
  return {
    lastAcceptedSample: {
      serverMs: baseMs + offsetMs,
      correctedServerMs: baseMs + offsetMs,
      requestStartedAtMs: baseMs,
      responseAtMs: baseMs + RTT_MS,
      rttMs: RTT_MS,
      serverOffsetMs: offsetMs,
      acceptedAtMs: baseMs,
      lastValidatedAtMs: baseMs,
      source: "server-heartbeat-corrected",
      decision: "accepted",
    },
    rttMs: RTT_MS,
    serverOffsetMs: offsetMs,
    sampleMaxAgeMs: 600_000,
  };
}

function syncWithWater({ baseMs, water = 2, clock = true, extLems = baseMs }) {
  const sync = makeSync(Object.fromEntries(makeLandEntries(1001, 2, {})), 0);
  sync.$usrTot.data.bag[7] = water;
  sync.$usrTot.data.itemExtMap = {
    7: { lems: extLems, resetNum: 130, cd: RESTORE_MS, restoreNum: 1, limit: 130 },
  };
  if (clock) sync.$timeAuthority = authorityFor(baseMs);
  return setWaterDropAuthority(sync, {
    trust: "authoritative",
    serverWaterDropCount: water,
    serverWaterDropReason: "client-computed-server-baseline",
    sourcePath: "$usrTot.data.bag[7] + $usrTot.data.itemExtMap[7]",
    label: "lazySync",
    atMs: baseMs,
  });
}

function fakeWaterWs(onWater) {
  const requests = [];
  return {
    requests,
    ws: {
      async request(iface) {
        requests.push(iface);
        if (iface === "gs.usr.lazySync") return { v: { $usrTot: { data: {} } } };
        if (iface === "gs.usrLand.water") return onWater();
        return { v: {} };
      },
    },
  };
}

const GROUP = { seededLandIds: [1001, 1002], requiredWaterCount: 2 };
async function quietly(run) {
  const oldLog = console.log;
  const oldError = console.error;
  console.log = () => {};
  console.error = () => {};
  try { return await run(); } finally { console.log = oldLog; console.error = oldError; }
}

test("server-corrected ack anchor keeps restored water unavailable until server elapsed tick (offset 1.4s)", async () => {
  const base = Date.now();
  const ta = authorityFor(base);
  const sync = syncWithWater({ baseMs: base, clock: true });
  let ackAt = 0;
  const fake = fakeWaterWs(() => { ackAt = Date.now(); return { v: {} }; });
  const result = await quietly(() => waterSeededLandGroup(fake.ws, "test-token", sync, GROUP, { phase: "red-offset" }));
  assert.equal(result.wateredCount, 2);
  assert.equal(result.waterDropTargetCount, 0);
  assert.equal(getPlantWaterRefillContext(result.syncValue).decisionWaterDropCount, 0);
  assert.ok(result.waterDropConsumedAtMs >= ackAt + OFFSET_MS, `returned anchor must be server-corrected ack time: ${result.waterDropConsumedAtMs - ackAt}`);
  const early = getWaterDropStatus(result.syncValue, { nowMs: base + 119_000, timeAuthority: ta });
  assert.equal(early.count, 0, "must not predict restored water before the server-clock tick");
  const later = getWaterDropStatus(result.syncValue, { nowMs: base + 121_000, timeAuthority: ta });
  assert.equal(later.count, 1);
});

test("301 shortage clears to zero and re-anchors at the server-corrected error ack rather than the local start time", async () => {
  const base = Date.now();
  const ta = authorityFor(base);
  const sync = syncWithWater({ baseMs: base, clock: true });
  let errorAt = 0;
  const fake = fakeWaterWs(() => { errorAt = Date.now(); return { v: {}, m: { code: 301, param: { iid: 7 } } }; });
  const result = await quietly(() => waterSeededLandGroup(fake.ws, "test-token", sync, GROUP, { phase: "red-301" }));
  assert.equal(result.wateredCount, 0);
  assert.equal(result.waterDropTargetCount, 0);
  assert.equal(result.stopped, true);
  const afterShortage = getPlantWaterRefillContext(result.syncValue);
  assert.equal(afterShortage.serverWaterDropCount, 0);
  assert.equal(afterShortage.decisionWaterDropCount, 0);
  assert.ok(result.waterDropConsumedAtMs >= errorAt + OFFSET_MS, `301 anchor must be the corrected error ack time: ${result.waterDropConsumedAtMs - errorAt}`);
  const early = getWaterDropStatus(result.syncValue, { nowMs: errorAt + 119_000, timeAuthority: ta });
  assert.equal(early.count, 0, "301 must not leave a local-clock recovery tick ready immediately/early");
  const later = getWaterDropStatus(result.syncValue, { nowMs: errorAt + 121_000, timeAuthority: ta });
  assert.equal(later.count, 1);
});

test("explicit server bag count wins even when it is higher than the locally decremented target", async () => {
  const base = Date.now();
  const sync = syncWithWater({ baseMs: base, clock: true });
  const fake = fakeWaterWs(() => ({
    v: {
      $usrTot: {
        data: {
          bag: { 7: 5 },
          itemExtMap: { 7: { lems: base + OFFSET_MS - 100, resetNum: 130, cd: RESTORE_MS, restoreNum: 1, limit: 130 } },
        },
      },
    },
  }));
  const result = await quietly(() => waterSeededLandGroup(fake.ws, "test-token", sync, GROUP, { phase: "red-explicit" }));
  assert.equal(result.wateredCount, 2);
  assert.equal(result.waterDropTargetCount, 5);
  assert.equal(getWaterDropStatus(result.syncValue).count, 5);
  assert.equal(getPlantWaterRefillContext(result.syncValue).serverWaterDropCount, 5);
});

test("response-supplied server lems is preferred over a locally computed ack anchor", async () => {
  const base = Date.now();
  const sync = syncWithWater({ baseMs: base, clock: true });
  const serverLems = base + OFFSET_MS - 100;
  const fake = fakeWaterWs(() => ({
    v: {
      $usrTot: {
        data: {
          itemExtMap: { 7: { lems: serverLems, resetNum: 130, cd: RESTORE_MS, restoreNum: 1, limit: 130 } },
        },
      },
    },
  }));
  const result = await quietly(() => waterSeededLandGroup(fake.ws, "test-token", sync, GROUP, { phase: "red-response-lems" }));
  assert.equal(result.wateredCount, 2);
  assert.equal(result.waterDropConsumedAtMs, serverLems);
  assert.equal(getWaterDropStatus(result.syncValue).restoreStartMs, serverLems);
});

test("without a trusted server clock, success without an explicit count is not promoted to authoritative", async () => {
  const base = Date.now();
  const sync = syncWithWater({ baseMs: base, clock: false });
  const fake = fakeWaterWs(() => ({ v: {} }));
  const result = await quietly(() => waterSeededLandGroup(fake.ws, "test-token", sync, GROUP, { phase: "red-clock-untrusted" }));
  assert.equal(result.wateredCount, 2);
  const authority = getWaterDropAuthority(result.syncValue);
  assert.equal(authority.trust, "unknown");
  assert.equal(isActionableWaterDropAuthority(authority), false);
});
