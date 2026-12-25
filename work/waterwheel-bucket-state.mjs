import fs from "node:fs";
import { getWaterwheelBucketDayKey, positiveMilliseconds, resolveNowMs } from "./waterwheel-bucket-state-model.mjs";
import { saveWaterwheelBucketState, readAndAdvanceWaterwheelBucketState } from "./waterwheel-bucket-state-persist.mjs";
export { WATERWHEEL_BUCKET_STATE_VERSION, normalizeWaterwheelProfileId, getWaterwheelAccountUid, resolveWaterwheelBucketStatePath, createWaterwheelBucketState, isValidWaterwheelBucketState, advanceWaterwheelBucketState } from "./waterwheel-bucket-state-model.mjs";
export { saveWaterwheelBucketState, readAndAdvanceWaterwheelBucketState } from "./waterwheel-bucket-state-persist.mjs";

export function consumeWaterwheelBucket(sync, {
  config = {},
  claimedBucketCount = sync?.waterwheel?.count ?? sync?.waterwheelTot?.waterwheel?.count ?? 0,
  nowMs = Date.now(),
  bucketState = undefined,
  fileSystem = fs,
  ...options
} = {}) {
  const projection = readAndAdvanceWaterwheelBucketState(sync, {
    config,
    claimedBucketCount,
    nowMs,
    bucketState,
    fileSystem,
    ...options,
  });
  if (projection.storedBucketCount <= 0) {
    return { ...projection, consumed: false, persisted: true };
  }

  const normalizedNowMs = resolveNowMs(nowMs);
  const createCdMs = positiveMilliseconds(config.bucketCreateCd);
  const nextStoredBucketCount = projection.storedBucketCount - 1;
  const canKeepScheduledGeneration = createCdMs != null
    && nextStoredBucketCount < projection.storageCapacity
    && Number.isSafeInteger(projection.state?.nextGenerationAtMs)
    && projection.state.nextGenerationAtMs > normalizedNowMs;
  const nextState = {
    ...projection.state,
    storedBucketCount: nextStoredBucketCount,
    claimedBucketCount: Math.max(projection.claimedBucketCount, projection.state?.claimedBucketCount ?? 0) + 1,
    claimedBucketDayKey: getWaterwheelBucketDayKey(normalizedNowMs),
    nextGenerationAtMs: canKeepScheduledGeneration
      ? projection.state.nextGenerationAtMs
      : createCdMs == null || nextStoredBucketCount >= projection.storageCapacity
        ? null
        : normalizedNowMs + createCdMs,
    lastObservedAtMs: Math.max(projection.state.lastObservedAtMs, normalizedNowMs),
    updatedAt: new Date(normalizedNowMs).toISOString(),
  };
  let persisted = true;
  if (bucketState === undefined && projection.statePath) {
    try {
      saveWaterwheelBucketState({
        statePath: projection.statePath,
        state: nextState,
        nowMs: normalizedNowMs,
        fileSystem,
      });
    } catch {
      persisted = false;
    }
  }
  return {
    ...projection,
    state: nextState,
    storedBucketCount: nextStoredBucketCount,
    generatedBucketCount: 0,
    changed: true,
    persistenceStatus: persisted ? "consumed" : "write-failed",
    consumed: true,
    persisted,
  };
}
