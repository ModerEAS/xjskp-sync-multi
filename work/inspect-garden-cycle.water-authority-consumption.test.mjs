import assert from "node:assert/strict";
import test from "node:test";

import { buildWaterDropTimingProbe } from "./garden-waterdrop-authority.mjs";
import { createTimeAuthority } from "./time-authority.mjs";

const LOCAL_NOW_MS = 1_800_000_000_000;
const WATER_ITEM_ID = 7;

function trustedTimeAuthority(localNowMs, offsetMs = 1_447) {
  const authority = createTimeAuthority({ maxAgeMs: 60_000, nowFn: () => localNowMs });
  const requestStartedAtMs = localNowMs - 1_000;
  authority.beginHeartbeat(requestStartedAtMs);
  const responseAtMs = requestStartedAtMs + 400;
  const state = authority.recordHeartbeat({
    serverMs: responseAtMs + offsetMs - 200,
    responseAtMs,
  });
  assert.equal(state.trusted, true);
  return state;
}

function waterResponse({ count = 0, lems, extKey = "itemExtMap", lemsKey = "lems" } = {}) {
  const data = { bag: { [WATER_ITEM_ID]: count } };
  if (extKey) {
    const ext = { cd: 120_000, resetNum: 130, restoreNum: 1 };
    if (lemsKey) ext[lemsKey] = lems;
    data[extKey] = { [WATER_ITEM_ID]: ext };
  }
  return { $usrTot: { data } };
}

function buildProbe(overrides = {}) {
  return buildWaterDropTimingProbe({
    waterCountBefore: 4,
    waterCountAfter: 0,
    authority: {
      trust: "authoritative",
      serverWaterDropCount: 0,
      serverWaterDropReason: "client-computed-server-baseline",
    },
    timeAuthority: trustedTimeAuthority(LOCAL_NOW_MS),
    localNowMs: LOCAL_NOW_MS,
    anchorSource: "local-consumed-at",
    anchorMs: LOCAL_NOW_MS - 50,
    responseSource: "current-attempt",
    ...overrides,
  });
}

function assertPrimitiveWhitelist(probe) {
  for (const [key, value] of Object.entries(probe)) {
    assert.ok(["number", "boolean", "string"].includes(typeof value), key);
    assert.ok(Number.isFinite(value) || typeof value !== "number", key);
  }
}

test("water timing probe records old response lems age and local anchor without adopting it", () => {
  const oldLemsMs = LOCAL_NOW_MS - 300_000;
  const probe = buildProbe({
    responseValue: waterResponse({ count: 0, lems: oldLemsMs }),
  });
  assertPrimitiveWhitelist(probe);
  assert.equal(probe.waterCountBefore, 4);
  assert.equal(probe.waterCountAfter, 0);
  assert.equal(probe.authorityWaterDropCountKnown, true);
  assert.equal(probe.authorityWaterDropCount, 0);
  assert.equal(probe.waterDropTrust, "authoritative");
  assert.equal(probe.waterDropReason, "client-computed-server-baseline");
  assert.equal(probe.usesCorrectedClock, true);
  assert.equal(probe.clockOffsetMs, 1_447);
  assert.equal(probe.responseHasBag7, true);
  assert.equal(probe.responseHasItemExt7, true);
  assert.equal(probe.responseExtForm, "itemExtMap");
  assert.equal(probe.responseHasLems, true);
  assert.equal(probe.responseLemsKeyCase, "lowercase");
  assert.equal(probe.responseLemsValueForm, "number");
  assert.equal(probe.responseLemsAgeKnown, true);
  assert.equal(probe.responseLemsAgeMs, 301_447);
  assert.equal(probe.responseExplicitCountKnown, true);
  assert.equal(probe.responseExplicitWaterDropCount, 0);
  assert.equal(probe.anchorSource, "local-consumed-at");
  assert.equal(probe.anchorOffsetKnown, true);
  assert.equal(probe.anchorOffsetFromCorrectedNowMs, -1_497);
  assert.equal(probe.responseLemsAdopted, false);
});

test("water timing probe distinguishes fresh lems and detects response anchor adoption", () => {
  const freshLemsMs = LOCAL_NOW_MS - 500;
  const probe = buildProbe({
    responseValue: waterResponse({ count: 1, lems: freshLemsMs }),
    anchorSource: "response-ext-lems",
    anchorMs: freshLemsMs,
  });
  assert.equal(probe.responseLemsAgeKnown, true);
  assert.equal(probe.responseLemsAgeMs, 1_947);
  assert.equal(probe.anchorSource, "response-ext-lems");
  assert.equal(probe.anchorOffsetFromCorrectedNowMs, -1_947);
  assert.equal(probe.responseLemsAdopted, true);
});

test("water timing probe marks missing ext and keeps explicit bag count", () => {
  const probe = buildProbe({
    responseValue: waterResponse({ count: 2, extKey: null }),
    anchorSource: "response-ext-lems",
    anchorMs: LOCAL_NOW_MS,
  });
  assert.equal(probe.responseHasBag7, true);
  assert.equal(probe.responseHasItemExt7, false);
  assert.equal(probe.responseExtForm, "none");
  assert.equal(probe.responseHasLems, false);
  assert.equal(probe.responseLemsKeyCase, "missing");
  assert.equal(probe.responseLemsValueForm, "missing");
  assert.equal(probe.responseLemsAgeKnown, false);
  assert.equal(probe.responseLemsAgeMs, 0);
  assert.equal(probe.responseExplicitCountKnown, true);
  assert.equal(probe.responseExplicitWaterDropCount, 2);
  assert.equal(probe.responseLemsAdopted, false);
});

test("water timing probe does not claim corrected age or offset without a trusted clock", () => {
  const lemsMs = LOCAL_NOW_MS - 240_000;
  const probe = buildProbe({
    responseValue: waterResponse({ count: 1, lems: lemsMs }),
    timeAuthority: null,
  });
  assert.equal(probe.usesCorrectedClock, false);
  assert.equal(probe.clockOffsetMs, 0);
  assert.equal(probe.responseHasLems, true);
  assert.equal(probe.responseLemsAgeKnown, false);
  assert.equal(probe.responseLemsAgeMs, 0);
  assert.equal(probe.anchorOffsetKnown, false);
  assert.equal(probe.anchorOffsetFromCorrectedNowMs, 0);
});

test("water timing probe reports ext key spelling and case variants without raw values", () => {
  const lemsMs = LOCAL_NOW_MS - 10_000;
  const singular = buildProbe({
    responseValue: waterResponse({ count: 0, lems: lemsMs, extKey: "itemExt", lemsKey: "Lems" }),
  });
  assert.equal(singular.responseHasItemExt7, true);
  assert.equal(singular.responseExtForm, "itemExt");
  assert.equal(singular.responseHasLems, false);
  assert.equal(singular.responseLemsKeyCase, "otherCase");
  assert.equal(singular.responseLemsValueForm, "missing");
  assert.equal(singular.responseLemsAgeKnown, false);
  const lowercase = buildProbe({
    responseValue: waterResponse({
      count: 0,
      lems: new Date(lemsMs).toISOString(),
      extKey: "itemextmap",
    }),
  });
  assert.equal(lowercase.responseExtForm, "lowercaseVariant");
  assert.equal(lowercase.responseHasLems, true);
  assert.equal(lowercase.responseLemsValueForm, "dateString");
  assert.equal(lowercase.responseLemsAgeMs, 11_447);
});

test("water timing probe distinguishes missing authority count from authoritative zero", () => {
  const probe = buildProbe({
    authority: { trust: "unknown", serverWaterDropCount: 9, serverWaterDropReason: "missing-authoritative-water-drop" },
    responseValue: waterResponse({ count: 3, extKey: null }),
  });
  assert.equal(probe.waterDropTrust, "unknown");
  assert.equal(probe.authorityWaterDropCountKnown, false);
  assert.equal(probe.authorityWaterDropCount, 0);
  assert.equal(probe.responseExplicitWaterDropCount, 3);
});

