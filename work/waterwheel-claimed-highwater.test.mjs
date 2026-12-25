import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  consumeWaterwheelBucket,
  createWaterwheelBucketState,
  readAndAdvanceWaterwheelBucketState,
  saveWaterwheelBucketState,
} from "./waterwheel-bucket-state.mjs";
import { getAutoWaterwheelActions, summarizeWaterwheelStatus } from "./waterwheel-state.mjs";

const NOW_MS = Date.parse("2026-12-25T18:24:00.000Z");
const CONFIG = { bucketCreateCd: 30, bucketExistMax: 8, bucketGetMax: 60 };
function sync({ water = 0, count = 0, advList = [3] } = {}) {
  return { $usrTot: { data: { bag: { 7: water } } }, waterwheel: { count, advList } };
}
function withTempState(callback) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "waterwheel-claimed-highwater-"));
  try { return callback(path.join(dir, "account-a.json")); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
function seedState(statePath) {
  const state = {
    ...createWaterwheelBucketState({ profileId: "account-a", nowMs: NOW_MS, config: CONFIG }),
    storedBucketCount: 6,
    nextGenerationAtMs: null,
    lastObservedAtMs: NOW_MS,
    updatedAt: new Date(NOW_MS).toISOString(),
  };
  saveWaterwheelBucketState({ statePath, state, nowMs: NOW_MS });
}
function options(statePath, nowMs = NOW_MS) {
  return { profileId: "account-a", bucketStatePath: statePath, config: CONFIG, nowMs };
}

test("successful receipts keep local daily highwater when server count returns to zero", () => {
  withTempState((statePath) => {
    seedState(statePath);
    const first = consumeWaterwheelBucket(sync(), options(statePath));
    assert.equal(first.persisted, true);
    assert.equal(first.state.claimedBucketCount, 1);
    const second = consumeWaterwheelBucket(sync(), options(statePath));
    assert.equal(second.persisted, true);
    assert.equal(second.state.claimedBucketCount, 2);

    const status = summarizeWaterwheelStatus(sync({ advList: [3] }), {
      ...options(statePath, NOW_MS + 60_000),
      waterDropThreshold: 16,
    });
    assert.equal(status.claimedBucketCount, 2);
    assert.equal(status.remainingDailyBucketCount, 58);
    assert.equal(status.storedBucketCount, 6);
    assert.equal(status.nextBucketNo, 3);
    assert.equal(status.nextBucketIsVideo, true);
    assert.equal(status.canReceive, false);
    assert.equal(status.reason, "next-bucket-video-retained");
    assert.deepEqual(getAutoWaterwheelActions(status), []);

    const saved = readAndAdvanceWaterwheelBucketState(sync(), options(statePath, NOW_MS + 60_000));
    assert.equal(saved.state.claimedBucketCount, 2);
    assert.equal(saved.claimedBucketCount, 2);
  });
});

test("same-day highwater reaches video bucket 3 and reset next local day restores bucket 1", () => {
  withTempState((statePath) => {
    seedState(statePath);
    consumeWaterwheelBucket(sync(), options(statePath));
    consumeWaterwheelBucket(sync(), options(statePath));
    const skip = summarizeWaterwheelStatus(sync({ advList: [3] }), {
      ...options(statePath, NOW_MS + 60_000),
      waterDropThreshold: 16,
      skipVideoBuckets: true,
    });
    assert.equal(skip.nextBucketNo, 3);
    assert.equal(skip.reason, "ready-video-base");
    assert.equal(getAutoWaterwheelActions(skip)[0].nextBucketNo, 3);

    const nextDay = new Date(NOW_MS);
    nextDay.setHours(24, 0, 1, 0);
    const reset = summarizeWaterwheelStatus(sync({ advList: [3] }), {
      ...options(statePath, nextDay.getTime()),
      waterDropThreshold: 16,
    });
    assert.equal(reset.claimedBucketCount, 0);
    assert.equal(reset.remainingDailyBucketCount, 60);
    assert.equal(reset.nextBucketNo, 1);
    assert.equal(reset.nextBucketIsVideo, false);
    assert.equal(reset.canReceive, true);
    assert.equal(getAutoWaterwheelActions(reset)[0].nextBucketNo, 1);
  });
});

test("server higher claimed count overrides local highwater without regressing it", () => {
  withTempState((statePath) => {
    seedState(statePath);
    consumeWaterwheelBucket(sync(), options(statePath));
    const higher = readAndAdvanceWaterwheelBucketState(sync({ count: 5 }), options(statePath));
    assert.equal(higher.claimedBucketCount, 5);
    assert.equal(higher.state.claimedBucketCount, 5);
    assert.equal(higher.remainingDailyBucketCount, 55);
    const backToZero = readAndAdvanceWaterwheelBucketState(sync({ count: 0 }), options(statePath));
    assert.equal(backToZero.claimedBucketCount, 5);
  });
});
