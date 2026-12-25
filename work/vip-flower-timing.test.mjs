import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import {
  VIP_FLOWER_ACTIVATION_DURATION_MS,
  VIP_FLOWER_MIN_POST_SWITCH_MS,
  VIP_FLOWER_REWARD_ITEM_ID,
  VIP_FLOWER_WINDOW_BEFORE_END_MS,
  evaluateVipFlowerTimingGate,
  resolveMonthFlowerEndTime,
} from "./vip-flower-timing.mjs";

const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const END_MS = Date.parse("2026-12-26T00:00:00.000+08:00");
const START_MS = Date.parse("2026-11-26T00:00:00.000+08:00");
const SAFE_START_MS = END_MS - 4 * HOUR_MS;
const SAFE_END_MS = END_MS - 30 * MINUTE_MS;
const FLOWER_ID = 21700;

function makeTimingSync(overrides = {}) {
  const {
    flowerId = FLOWER_ID,
    startSec = Math.floor(START_MS / 1000),
    endSec = Math.floor(END_MS / 1000),
    ext,
    vip = "inactive",
    omitMonthFlower = false,
    omitOpenMap = false,
    vipNowMs = SAFE_START_MS,
  } = overrides;
  const sync = {
    monthFlower: { flowerId, buyCount: 0 },
    $usrTot: {
      openMap: {
        shop_item_5: {
          ext: ext === undefined
            ? { [String(flowerId)]: ["1,168", startSec, endSec] }
            : ext,
        },
      },
    },
    rchgTot: { cardMap: {} },
  };
  if (omitMonthFlower) delete sync.monthFlower;
  if (omitOpenMap) delete sync.$usrTot.openMap;
  if (vip === "active") {
    sync.rchgTot.cardMap = {
      1: { type: 1, isMain: false, invalidTime: new Date(vipNowMs + HOUR_MS).toISOString() },
    };
  } else if (vip === "active-main") {
    sync.rchgTot.cardMap = { 1: { type: 1, isMain: true } };
  } else if (vip === "expired") {
    sync.rchgTot.cardMap = {
      1: { type: 1, isMain: false, invalidTime: new Date(vipNowMs - HOUR_MS).toISOString() },
    };
  } else if (vip === "unknown-missing-map") {
    delete sync.rchgTot.cardMap;
  } else if (vip === "unknown-invalid-entry") {
    sync.rchgTot.cardMap = { 1: { type: 1, isMain: false, invalidTime: "not-a-date" } };
  }
  return sync;
}

function evalAt(sync, nowMs, extra = {}) {
  return evaluateVipFlowerTimingGate(sync, { nowMs, rewardItemId: 1008, ...extra });
}

test("timing constants pin the 1008 24h activation window to [end-4h, end-30m]", () => {
  assert.equal(VIP_FLOWER_REWARD_ITEM_ID, 1008);
  assert.equal(VIP_FLOWER_ACTIVATION_DURATION_MS, 24 * HOUR_MS);
  assert.equal(VIP_FLOWER_WINDOW_BEFORE_END_MS, 4 * HOUR_MS);
  assert.equal(VIP_FLOWER_MIN_POST_SWITCH_MS, 30 * MINUTE_MS);
});

test("resolveMonthFlowerEndTime reads only the current flowerId offer end seconds", () => {
  const ok = resolveMonthFlowerEndTime(makeTimingSync());
  assert.equal(ok.ok, true);
  assert.equal(ok.flowerId, FLOWER_ID);
  assert.equal(ok.endAtMs, END_MS);
  assert.equal(ok.startAtMs, START_MS);
});

test("safe window admits exactly end-4h through end-30m with VIP known inactive", () => {
  const sync = makeTimingSync();
  const atStart = evalAt(sync, SAFE_START_MS);
  assert.equal(atStart.allowed, true);
  assert.equal(atStart.reason, null);
  assert.equal(atStart.applies, true);
  assert.equal(atStart.windowStartMs, SAFE_START_MS);
  assert.equal(atStart.windowEndMs, SAFE_END_MS);
  assert.equal(atStart.requiredCoverageUntilMs, END_MS + VIP_FLOWER_MIN_POST_SWITCH_MS);
  assert.equal(atStart.coverageUntilMs, SAFE_START_MS + VIP_FLOWER_ACTIVATION_DURATION_MS);
  assert.equal(evalAt(sync, END_MS - 2 * HOUR_MS).allowed, true);
  assert.equal(evalAt(sync, SAFE_END_MS).allowed, true);
  assert.equal(evalAt(makeTimingSync({ vip: "expired" }), SAFE_START_MS).allowed, true);
});

test("before-window and post-window times are refused (2026-12-24 can never pass)", () => {
  const sync = makeTimingSync();
  const before = evalAt(sync, SAFE_START_MS - 1);
  assert.equal(before.allowed, false);
  assert.equal(before.reason, "before-safe-window");
  const xmasEve = evalAt(sync, Date.parse("2026-12-24T20:00:00.000+08:00"));
  assert.equal(xmasEve.allowed, false);
  assert.equal(xmasEve.reason, "before-safe-window");
  const late = evalAt(sync, SAFE_END_MS + 1);
  assert.equal(late.allowed, false);
  assert.equal(late.reason, "after-safe-window");
  const expired = evalAt(sync, END_MS);
  assert.equal(expired.allowed, false);
  assert.equal(expired.reason, "offer-expired");
  const notYetStarted = evalAt(
    makeTimingSync({ startSec: Math.floor((SAFE_END_MS - 60 * 1000) / 1000) }),
    SAFE_START_MS,
  );
  assert.equal(notYetStarted.allowed, false);
  assert.equal(notYetStarted.reason, "offer-not-started");
});

test("VIP known active or unknown is always refused inside the window", () => {
  const active = evalAt(makeTimingSync({ vip: "active" }), SAFE_START_MS);
  assert.equal(active.allowed, false);
  assert.equal(active.vipKnown, true);
  assert.equal(active.vipActive, true);
  assert.equal(active.reason, "vip-already-active");
  const activeMain = evalAt(makeTimingSync({ vip: "active-main" }), SAFE_START_MS);
  assert.equal(activeMain.allowed, false);
  assert.equal(activeMain.reason, "vip-already-active");
  const unknownMissing = evalAt(makeTimingSync({ vip: "unknown-missing-map" }), SAFE_START_MS);
  assert.equal(unknownMissing.allowed, false);
  assert.equal(unknownMissing.vipKnown, false);
  assert.equal(unknownMissing.reason, "vip-unknown");
  const unknownBad = evalAt(makeTimingSync({ vip: "unknown-invalid-entry" }), SAFE_START_MS);
  assert.equal(unknownBad.allowed, false);
  assert.equal(unknownBad.reason, "vip-unknown");
});

test("missing, non-finite, malformed or expired month flower endTime fails closed", () => {
  const badSyncs = [
    null,
    {},
    makeTimingSync({ omitMonthFlower: true }),
    makeTimingSync({ flowerId: "21700" }),
    makeTimingSync({ flowerId: 0 }),
    makeTimingSync({ omitOpenMap: true }),
    { ...makeTimingSync(), $usrTot: { openMap: {} } },
    { ...makeTimingSync(), $usrTot: { openMap: { shop_item_5: {} } } },
    makeTimingSync({ ext: {} }),
    makeTimingSync({ ext: { [String(FLOWER_ID)]: ["1,168", 1] } }),
    makeTimingSync({ ext: { [String(FLOWER_ID)]: ["1,168", Math.floor(START_MS / 1000), String(Math.floor(END_MS / 1000))] } }),
    makeTimingSync({ endSec: NaN }),
    makeTimingSync({ endSec: Infinity }),
    makeTimingSync({ startSec: 0 }),
    makeTimingSync({ endSec: Math.floor(START_MS / 1000) }),
    makeTimingSync({ endSec: 1.5 }),
  ];
  for (const [index, sync] of badSyncs.entries()) {
    const ended = evaluateVipFlowerTimingGate(sync, { nowMs: SAFE_START_MS, rewardItemId: 1008 });
    assert.equal(ended.allowed, false, `bad sync #${index} must fail closed`);
    assert.equal(typeof ended.reason, "string", `bad sync #${index} needs a reason`);
  }
});

test("non-finite nowMs, invalid reward id and insufficient duration are refused", () => {
  const sync = makeTimingSync();
  for (const nowMs of [undefined, null, NaN, Infinity, -1, 0, "1798000000000"]) {
    const result = evaluateVipFlowerTimingGate(sync, { nowMs, rewardItemId: 1008 });
    assert.equal(result.allowed, false);
    assert.equal(result.reason, "now-invalid");
  }
  const nonVip = evaluateVipFlowerTimingGate(sync, { nowMs: SAFE_START_MS, rewardItemId: 11 });
  assert.equal(nonVip.applies, false);
  assert.equal(nonVip.allowed, false);
  assert.equal(nonVip.reason, "reward-not-immediate-vip");
  const shortDuration = evaluateVipFlowerTimingGate(sync, {
    nowMs: SAFE_END_MS,
    rewardItemId: 1008,
    durationMs: 30 * MINUTE_MS - 1,
  });
  assert.equal(shortDuration.allowed, false);
  assert.equal(shortDuration.reason, "post-switch-buffer-uncovered");
  const enoughDuration = evaluateVipFlowerTimingGate(sync, {
    nowMs: SAFE_END_MS,
    rewardItemId: 1008,
    durationMs: 60 * MINUTE_MS,
  });
  assert.equal(enoughDuration.allowed, true);
});

test("green package lists the pure timing module", () => {
  const packageSource = fs.readFileSync(
    new URL("./system/package-green.mjs", import.meta.url),
    "utf8",
  );
  assert.match(packageSource, /"vip-flower-timing\.mjs"/);
});
