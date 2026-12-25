import fs from "node:fs";
import { getWaterwheelBucketDayKey, positiveMilliseconds, resolveNowMs, WATERWHEEL_RECEIVE_FAILURE_BASE_MS, WATERWHEEL_RECEIVE_FAILURE_MAX_MS, WATERWHEEL_RECEIVE_FAILURE_MAX_ATTEMPTS } from "./waterwheel-bucket-state-model.mjs";
import { saveWaterwheelBucketState, readAndAdvanceWaterwheelBucketState } from "./waterwheel-bucket-state-persist.mjs";
export { WATERWHEEL_BUCKET_STATE_VERSION, WATERWHEEL_RECEIVE_FAILURE_BASE_MS, WATERWHEEL_RECEIVE_FAILURE_MAX_MS, WATERWHEEL_RECEIVE_FAILURE_MAX_ATTEMPTS, normalizeWaterwheelProfileId, getWaterwheelAccountUid, getWaterwheelBucketDayKey, resolveWaterwheelBucketStatePath, createWaterwheelBucketState, isValidWaterwheelBucketState, advanceWaterwheelBucketState } from "./waterwheel-bucket-state-model.mjs";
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
  const stateWithoutFailure = { ...projection.state };
  for (const key of ["receiveFailureDayKey", "receiveFailureBucketNo", "receiveFailureCount", "receiveFailureRetryAfterMs"]) {
    delete stateWithoutFailure[key];
  }
  const nextState = {
    ...stateWithoutFailure,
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

export function recordWaterwheelReceiveFailure(sync, {
  bucketNo,
  config = {},
  nowMs = Date.now(),
  bucketState = undefined,
  fileSystem = fs,
  ...options
} = {}) {
  if (!Number.isSafeInteger(bucketNo) || bucketNo <= 0) {
    return { recorded: false, reason: "invalid-bucket-no" };
  }
  const normalizedNowMs = resolveNowMs(nowMs);
  const projection = readAndAdvanceWaterwheelBucketState(sync, {
    config, nowMs: normalizedNowMs, bucketState, fileSystem, ...options,
  });
  const dayKey = getWaterwheelBucketDayKey(normalizedNowMs);
  const previousCount = projection.state.receiveFailureDayKey === dayKey
    && projection.state.receiveFailureBucketNo === bucketNo
    && Number.isSafeInteger(projection.state.receiveFailureCount)
    ? projection.state.receiveFailureCount
    : 0;
  const count = Math.min(WATERWHEEL_RECEIVE_FAILURE_MAX_ATTEMPTS, previousCount + 1);
  const exhausted = count >= WATERWHEEL_RECEIVE_FAILURE_MAX_ATTEMPTS;
  const retryAfterMs = exhausted
    ? null
    : normalizedNowMs + Math.min(
        WATERWHEEL_RECEIVE_FAILURE_BASE_MS * (2 ** (count - 1)),
        WATERWHEEL_RECEIVE_FAILURE_MAX_MS,
      );
  const nextState = {
    ...projection.state,
    receiveFailureDayKey: dayKey,
    receiveFailureBucketNo: bucketNo,
    receiveFailureCount: count,
    receiveFailureRetryAfterMs: retryAfterMs,
    updatedAt: new Date(normalizedNowMs).toISOString(),
  };
  let persisted = bucketState === undefined && Boolean(projection.statePath);
  if (bucketState === undefined && projection.statePath) {
    try {
      saveWaterwheelBucketState({
        statePath: projection.statePath, state: nextState, nowMs: normalizedNowMs, fileSystem,
      });
    } catch {
      persisted = false;
    }
  }
  return { state: nextState, recorded: true, persisted, bucketNo, count, exhausted, retryAfterMs };
}
