import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  consumeWaterwheelBucket,
  createWaterwheelBucketState,
  getWaterwheelBucketDayKey,
  isValidWaterwheelBucketState,
  recordWaterwheelReceiveFailure,
  saveWaterwheelBucketState,
} from "./waterwheel-bucket-state.mjs";
import { getAutoWaterwheelActions, summarizeWaterwheelStatus } from "./waterwheel-state.mjs";

const NOW_MS = Date.parse("2026-12-25T18:55:00.000Z");
const CONFIG = { bucketCreateCd: 30, bucketExistMax: 8, bucketGetMax: 60 };
function sync() { return { $usrTot: { data: { bag: { 7: 0 } } }, waterwheel: { count: 0, advList: [] } }; }
function withTempState(callback) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "waterwheel-failure-backoff-"));
  try { return callback(path.join(dir, "account-a.json")); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
function seedState(statePath) {
  const state = {
    ...createWaterwheelBucketState({ profileId: "account-a", nowMs: NOW_MS, config: CONFIG }),
    storedBucketCount: 3, nextGenerationAtMs: null, lastObservedAtMs: NOW_MS,
    updatedAt: new Date(NOW_MS).toISOString(),
  };
  saveWaterwheelBucketState({ statePath, state, nowMs: NOW_MS });
}
function options(statePath, nowMs) {
  return { profileId: "account-a", bucketStatePath: statePath, config: CONFIG, nowMs, waterDropThreshold: 16 };
}

test("a business receive failure blocks only that bucket for a bounded first cooldown", () => {
  withTempState((statePath) => {
    seedState(statePath);
    const failure = recordWaterwheelReceiveFailure(sync(), { ...options(statePath, NOW_MS), bucketNo: 1 });
    assert.equal(failure.recorded, true);
    assert.equal(failure.persisted, true);
    assert.equal(failure.count, 1);
    assert.equal(failure.exhausted, false);
    assert.equal(failure.retryAfterMs, NOW_MS + 60_000);
    assert.equal(isValidWaterwheelBucketState(failure.state, { profileId: "account-a" }), true);
    const blocked = summarizeWaterwheelStatus(sync(), options(statePath, NOW_MS + 59_999));
    assert.equal(blocked.reason, "receive-failure-cooldown");
    assert.equal(blocked.canReceive, false);
    assert.equal(blocked.receiveFailurePending, true);
    assert.equal(blocked.receiveFailureCount, 1);
    assert.equal(blocked.nextBucketNo, 1);
    assert.deepEqual(getAutoWaterwheelActions(blocked), []);
    const allowed = summarizeWaterwheelStatus(sync(), options(statePath, NOW_MS + 60_000));
    assert.equal(allowed.receiveFailurePending, false);
    assert.equal(allowed.canReceive, true);
    assert.equal(getAutoWaterwheelActions(allowed)[0].nextBucketNo, 1);
  });
});

test("the same bucket backs off once more then is blocked for the rest of the local day", () => {
  withTempState((statePath) => {
    seedState(statePath);
    recordWaterwheelReceiveFailure(sync(), { ...options(statePath, NOW_MS), bucketNo: 1 });
    const secondAt = NOW_MS + 60_000;
    const second = recordWaterwheelReceiveFailure(sync(), { ...options(statePath, secondAt), bucketNo: 1 });
    assert.equal(second.count, 2);
    assert.equal(second.exhausted, false);
    assert.equal(second.retryAfterMs, secondAt + 120_000);
    const blockedAtBoundary = summarizeWaterwheelStatus(sync(), options(statePath, secondAt + 120_000 - 1));
    assert.equal(blockedAtBoundary.reason, "receive-failure-cooldown");
    const thirdAt = second.retryAfterMs;
    const third = recordWaterwheelReceiveFailure(sync(), { ...options(statePath, thirdAt), bucketNo: 1 });
    assert.equal(third.count, 3);
    assert.equal(third.exhausted, true);
    assert.equal(third.retryAfterMs, null);
    const exhausted = summarizeWaterwheelStatus(sync(), options(statePath, thirdAt + 60_000_000));
    assert.equal(exhausted.reason, "receive-failure-blocked-today");
    assert.equal(exhausted.receiveFailureExhausted, true);
    assert.equal(exhausted.canReceive, false);
    assert.deepEqual(getAutoWaterwheelActions(exhausted), []);
    const tomorrow = new Date(thirdAt);
    tomorrow.setHours(24, 0, 1, 0);
    const nextDay = summarizeWaterwheelStatus(sync(), options(statePath, tomorrow.getTime()));
    assert.equal(nextDay.receiveFailurePending, false);
    assert.equal(nextDay.canReceive, true);
    assert.equal(nextDay.nextBucketNo, 1);
    assert.notEqual(getWaterwheelBucketDayKey(tomorrow.getTime()), getWaterwheelBucketDayKey(thirdAt));
    const nextDayFailure = recordWaterwheelReceiveFailure(sync(), { ...options(statePath, tomorrow.getTime()), bucketNo: 1 });
    assert.equal(nextDayFailure.count, 1);
    assert.equal(nextDayFailure.exhausted, false);
  });
});

test("failure of another bucket does not block the current one, and confirmed consumption clears failure state", () => {
  withTempState((statePath) => {
    seedState(statePath);
    recordWaterwheelReceiveFailure(sync(), { ...options(statePath, NOW_MS), bucketNo: 2 });
    const unaffected = summarizeWaterwheelStatus(sync(), options(statePath, NOW_MS + 1_000));
    assert.equal(unaffected.receiveFailurePending, false);
    assert.equal(unaffected.canReceive, true);
    assert.equal(unaffected.nextBucketNo, 1);
    const consumed = consumeWaterwheelBucket(sync(), options(statePath, NOW_MS + 2_000));
    assert.equal(consumed.persisted, true);
    assert.equal(consumed.state.receiveFailureCount, undefined);
    assert.equal(consumed.state.receiveFailureDayKey, undefined);
    assert.equal(consumed.state.receiveFailureBucketNo, undefined);
    assert.equal(consumed.state.receiveFailureRetryAfterMs, undefined);
    const afterSuccess = summarizeWaterwheelStatus(sync(), options(statePath, NOW_MS + 2_000));
    assert.equal(afterSuccess.receiveFailurePending, false);
    assert.equal(afterSuccess.canReceive, true);
    assert.equal(afterSuccess.nextBucketNo, 2);
  });
});
