import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_WATERWHEEL_THRESHOLD,
  WATERWHEEL_IFACES,
  getWaterwheelReceiveSyncState,
  isWaterwheelDeltaOutOfExpectedRange,
  getAutoWaterwheelActions,
  summarizeWaterwheelStatus,
} from "./waterwheel-state.mjs";
import { mergeGameSync } from "./garden-state.mjs";

function sync({ water = 9, count = 0, advList = [] } = {}) {
  return {
    $usrTot: {
      data: {
        bag: { 7: water },
      },
    },
    waterwheel: {
      count,
      advList,
    },
  };
}

test("summarizes next waterwheel bucket as non-video and creates recv action below threshold", () => {
  const status = summarizeWaterwheelStatus(sync({ water: 15, count: 2, advList: [4] }), {
    config: { bucketGetMax: 60 },
  });

  assert.equal(status.threshold, DEFAULT_WATERWHEEL_THRESHOLD);
  assert.equal(status.exists, true);
  assert.equal(status.waterDropCount, 15);
  assert.equal(status.claimedBucketCount, 2);
  assert.equal(status.remainingBucketCount, 58);
  assert.equal(status.nextBucketNo, 3);
  assert.equal(status.nextBucketIsVideo, false);
  assert.equal(status.canReceive, true);
  assert.deepEqual(getAutoWaterwheelActions(status), [
    {
      type: "recvWaterwheelBucket",
      iface: WATERWHEEL_IFACES.recv,
      args: {},
      nextBucketNo: 3,
    },
  ]);
});

test("does not touch video bucket below threshold", () => {
  const status = summarizeWaterwheelStatus(sync({ water: 8, count: 2, advList: [3] }), {
    config: { bucketGetMax: 60 },
  });

  assert.equal(status.nextBucketNo, 3);
  assert.equal(status.nextBucketIsVideo, true);
  assert.equal(status.canReceive, false);
  assert.equal(status.reason, "next-bucket-video");
  assert.equal(status.reasonText, "下一桶是视频桶，保留不领取");
  assert.deepEqual(getAutoWaterwheelActions(status), []);
});

test("does not receive waterwheel bucket when water drop is at threshold", () => {
  const status = summarizeWaterwheelStatus(sync({ water: 16, count: 2, advList: [] }), {
    config: { bucketGetMax: 60 },
  });

  assert.equal(status.waterDropLow, false);
  assert.equal(status.canReceive, false);
  assert.equal(status.reason, "water-drop-not-low");
  assert.deepEqual(getAutoWaterwheelActions(status), []);
});

test("mergeGameSync preserves and updates waterwheel state", () => {
  const merged = mergeGameSync(
    sync({ water: 9, count: 2, advList: [3, 7] }),
    { waterwheel: { count: 3 } },
  );

  assert.deepEqual(merged.waterwheel, {
    count: 3,
    advList: [3, 7],
  });
});

test("detects pending water sync when bucket advances before water drop updates", () => {
  assert.equal(
    getWaterwheelReceiveSyncState(
      { waterDropCount: 0, claimedBucketCount: 27, remainingBucketCount: 33 },
      { waterDropCount: 0, claimedBucketCount: 28, remainingBucketCount: 32 },
    ),
    "pending-water-sync",
  );
});

test("detects synced waterwheel receive when water drop count increases", () => {
  assert.equal(
    getWaterwheelReceiveSyncState(
      { waterDropCount: 0, claimedBucketCount: 27, remainingBucketCount: 33 },
      { waterDropCount: 7, claimedBucketCount: 28, remainingBucketCount: 32 },
    ),
    "synced",
  );
});

test("treats over-range waterwheel server snapshot delta as synced with a diagnostic flag", () => {
  const beforeStatus = {
    waterDropCount: 15,
    claimedBucketCount: 0,
    remainingBucketCount: 60,
    bucketWaterMax: 7,
  };
  const afterStatus = {
    waterDropCount: 29,
    claimedBucketCount: 1,
    remainingBucketCount: 59,
    bucketWaterMax: 7,
  };

  assert.equal(getWaterwheelReceiveSyncState(beforeStatus, afterStatus), "synced");
  assert.equal(isWaterwheelDeltaOutOfExpectedRange(beforeStatus, afterStatus), true);
});

test("summarizes minimum normal bucket reward for conservative water credit", () => {
  const status = summarizeWaterwheelStatus(sync({ water: 8, count: 2, advList: [] }), {
    config: {
      bucketGetMax: 60,
      bucketWaterMin: 3,
      bucketWaterMax: 7,
      bucketWaterRangeText: "3-7",
    },
  });

  assert.equal(status.bucketWaterMin, 3);
  assert.equal(status.bucketWaterMax, 7);
  assert.equal(status.bucketWaterRangeText, "3-7");
});
