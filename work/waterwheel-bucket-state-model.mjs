import path from "node:path";

export const WATERWHEEL_BUCKET_STATE_VERSION = 1;
export const WATERWHEEL_RECEIVE_FAILURE_BASE_MS = 60_000;
export const WATERWHEEL_RECEIVE_FAILURE_MAX_MS = 30 * 60_000;
export const WATERWHEEL_RECEIVE_FAILURE_MAX_ATTEMPTS = 3;

export const PROFILE_ID_PATTERN = /^[A-Za-z0-9._-]+$/;

export function finiteNumber(value, fallback = null) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export function safeInteger(value, fallback = null) {
  const number = finiteNumber(value, fallback);
  return Number.isSafeInteger(number) ? number : fallback;
}

export function positiveInteger(value) {
  const number = safeInteger(value, null);
  return number != null && number > 0 ? number : null;
}

export function positiveMilliseconds(value) {
  const seconds = finiteNumber(value, null);
  if (seconds == null || seconds <= 0) return null;
  const milliseconds = seconds * 1000;
  return Number.isSafeInteger(milliseconds) ? milliseconds : null;
}

export function resolveNowMs(value) {
  const nowMs = finiteNumber(value, Date.now());
  return Number.isSafeInteger(nowMs) && nowMs >= 0 ? nowMs : Date.now();
}

export function getWaterwheelBucketDayKey(nowMs = Date.now()) {
  const value = new Date(resolveNowMs(nowMs));
  const pad = (number) => String(number).padStart(2, "0");
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}

export function normalizeAccountUid(value) {
  if (value == null || value === "") return null;
  if (typeof value !== "string" && typeof value !== "number" && typeof value !== "bigint") {
    return null;
  }
  const normalized = String(value).trim();
  return normalized || null;
}

export function normalizeWaterwheelProfileId(profileId = "default") {
  const normalized = String(profileId || "default").trim();
  if (!normalized || !PROFILE_ID_PATTERN.test(normalized)) {
    throw new TypeError("Invalid waterwheel bucket profile id");
  }
  return normalized;
}

export function getWaterwheelAccountUid(sync, options = {}) {
  const accountData = sync?.$usrTot?.data
    || sync?.$usrTot?.usr
    || sync?.usrTot?.data
    || sync?.usrTot?.usr
    || {};
  return normalizeAccountUid(
    options.accountUid
      ?? options.uid
      ?? accountData.id
      ?? accountData.uid
      ?? accountData.usrId,
  );
}

export function resolveWaterwheelBucketStatePath({
  statePath,
  settingsPath,
  profileId,
} = {}) {
  if (statePath) return path.resolve(String(statePath));
  if (!settingsPath) return null;
  const normalizedProfileId = normalizeWaterwheelProfileId(profileId);
  const runtimeDir = path.dirname(path.dirname(path.resolve(String(settingsPath))));
  return path.join(
    runtimeDir,
    "system",
    "waterwheel-buckets",
    `${normalizedProfileId}.json`,
  );
}

export function getStorageLimits(config = {}, claimedBucketCount = 0) {
  const storedBucketMax = positiveInteger(config.bucketExistMax);
  const maxBucketCount = positiveInteger(config.bucketGetMax);
  const claimed = Math.max(0, safeInteger(claimedBucketCount, 0));
  const dailyRemaining = maxBucketCount == null
    ? 0
    : Math.max(0, maxBucketCount - claimed);
  const storageCapacity = storedBucketMax == null
    ? 0
    : Math.min(storedBucketMax, dailyRemaining);
  return {
    storedBucketMax: storedBucketMax || 0,
    maxBucketCount: maxBucketCount || 0,
    claimedBucketCount: claimed,
    remainingDailyBucketCount: dailyRemaining,
    storageCapacity,
  };
}

export function initialNextGenerationAt(nowMs, config) {
  const createCdMs = positiveMilliseconds(config?.bucketCreateCd);
  return createCdMs == null ? null : nowMs + createCdMs;
}

export function createWaterwheelBucketState({
  profileId = "default",
  accountUid = null,
  nowMs = Date.now(),
  config = {},
} = {}) {
  const normalizedProfileId = normalizeWaterwheelProfileId(profileId);
  const normalizedNowMs = resolveNowMs(nowMs);
  return {
    version: WATERWHEEL_BUCKET_STATE_VERSION,
    profileId: normalizedProfileId,
    accountUid: normalizeAccountUid(accountUid),
    storedBucketCount: 0,
    nextGenerationAtMs: initialNextGenerationAt(normalizedNowMs, config),
    lastObservedAtMs: normalizedNowMs,
    updatedAt: new Date(normalizedNowMs).toISOString(),
  };
}

export function isValidUpdatedAt(value) {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

export function hasValidReceiveFailureState(value) {
  const fields = ["receiveFailureDayKey", "receiveFailureBucketNo", "receiveFailureCount", "receiveFailureRetryAfterMs"];
  if (fields.every((key) => value[key] == null)) return true;
  return typeof value.receiveFailureDayKey === "string"
    && /^\d{4}-\d{2}-\d{2}$/.test(value.receiveFailureDayKey)
    && Number.isSafeInteger(value.receiveFailureBucketNo)
    && value.receiveFailureBucketNo > 0
    && Number.isSafeInteger(value.receiveFailureCount)
    && value.receiveFailureCount >= 1
    && value.receiveFailureCount <= WATERWHEEL_RECEIVE_FAILURE_MAX_ATTEMPTS
    && (value.receiveFailureCount === WATERWHEEL_RECEIVE_FAILURE_MAX_ATTEMPTS
      ? value.receiveFailureRetryAfterMs == null
      : Number.isSafeInteger(value.receiveFailureRetryAfterMs) && value.receiveFailureRetryAfterMs >= 0);
}

export function isValidWaterwheelBucketState(value, {
  profileId,
  accountUid = null,
} = {}) {
  let normalizedProfileId;
  try {
    normalizedProfileId = normalizeWaterwheelProfileId(profileId);
  } catch {
    return false;
  }
  const normalizedAccountUid = normalizeAccountUid(accountUid);
  return Boolean(
    value
    && typeof value === "object"
    && !Array.isArray(value)
    && value.version === WATERWHEEL_BUCKET_STATE_VERSION
    && value.profileId === normalizedProfileId
    && normalizeAccountUid(value.accountUid) === normalizedAccountUid
    && Number.isSafeInteger(value.storedBucketCount)
    && value.storedBucketCount >= 0
    && (
      value.nextGenerationAtMs == null
      || (Number.isSafeInteger(value.nextGenerationAtMs) && value.nextGenerationAtMs >= 0)
    )
    && Number.isSafeInteger(value.lastObservedAtMs)
    && value.lastObservedAtMs >= 0
    && (
      (value.claimedBucketCount == null && value.claimedBucketDayKey == null)
      || (Number.isSafeInteger(value.claimedBucketCount)
        && value.claimedBucketCount >= 0
        && typeof value.claimedBucketDayKey === "string"
        && /^\d{4}-\d{2}-\d{2}$/.test(value.claimedBucketDayKey))
    )
    && hasValidReceiveFailureState(value)
    && isValidUpdatedAt(value.updatedAt),
  );
}

export function stateNeedsUpdate(before, after) {
  return [
    "profileId",
    "accountUid",
    "storedBucketCount",
    "nextGenerationAtMs",
    "lastObservedAtMs",
    "claimedBucketCount",
    "claimedBucketDayKey",
    "updatedAt",
  ].some((key) => before?.[key] !== after?.[key]);
}

export function safeProjectionWithoutGeneration(state, {
  claimedBucketCount,
  config,
} = {}) {
  const limits = getStorageLimits(config, claimedBucketCount);
  const storedBucketCount = Math.min(
    Math.max(0, safeInteger(state?.storedBucketCount, 0)),
    limits.storageCapacity,
  );
  const createCdMs = positiveMilliseconds(config?.bucketCreateCd);
  const nextGenerationAtMs = storedBucketCount >= limits.storageCapacity || createCdMs == null
    ? null
    : state?.nextGenerationAtMs ?? null;
  const safeState = {
    ...state,
    storedBucketCount,
    nextGenerationAtMs,
  };
  return {
    state: safeState,
    storedBucketCount,
    generatedBucketCount: 0,
    changed: false,
    clockRolledBack: false,
    ...limits,
  };
}

export function advanceWaterwheelBucketState({
  state,
  profileId = "default",
  accountUid = null,
  claimedBucketCount = 0,
  config = {},
  nowMs = Date.now(),
} = {}) {
  const normalizedProfileId = normalizeWaterwheelProfileId(profileId);
  const normalizedAccountUid = normalizeAccountUid(accountUid);
  const normalizedNowMs = resolveNowMs(nowMs);
  const current = isValidWaterwheelBucketState(state, {
    profileId: normalizedProfileId,
    accountUid: normalizedAccountUid,
  })
    ? state
    : createWaterwheelBucketState({
        profileId: normalizedProfileId,
        accountUid: normalizedAccountUid,
        nowMs: normalizedNowMs,
        config,
      });
  const dayKey = getWaterwheelBucketDayKey(normalizedNowMs);
  const previousHighwater = current.claimedBucketDayKey === dayKey
    && Number.isSafeInteger(current.claimedBucketCount)
    ? Math.max(0, current.claimedBucketCount)
    : 0;
  const observedClaimed = Math.max(0, safeInteger(claimedBucketCount, 0));
  const effectiveClaimedBucketCount = Math.max(previousHighwater, observedClaimed);
  const limits = getStorageLimits(config, effectiveClaimedBucketCount);
  const createCdMs = positiveMilliseconds(config.bucketCreateCd);
  const beforeStoredBucketCount = current.storedBucketCount;
  let storedBucketCount = Math.min(beforeStoredBucketCount, limits.storageCapacity);
  let nextGenerationAtMs = current.nextGenerationAtMs;
  let generatedBucketCount = 0;
  const clockRolledBack = normalizedNowMs < current.lastObservedAtMs;

  if (storedBucketCount >= limits.storageCapacity || createCdMs == null) {
    nextGenerationAtMs = null;
  } else if (nextGenerationAtMs == null) {
    nextGenerationAtMs = normalizedNowMs + createCdMs;
  } else if (!clockRolledBack && normalizedNowMs >= nextGenerationAtMs) {
    const dueBucketCount = Math.floor((normalizedNowMs - nextGenerationAtMs) / createCdMs) + 1;
    generatedBucketCount = Math.min(
      dueBucketCount,
      Math.max(0, limits.storageCapacity - storedBucketCount),
    );
    storedBucketCount += generatedBucketCount;
    nextGenerationAtMs = storedBucketCount >= limits.storageCapacity
      ? null
      : nextGenerationAtMs + dueBucketCount * createCdMs;
  }

  const lastObservedAtMs = clockRolledBack || generatedBucketCount === 0
    ? current.lastObservedAtMs
    : Math.max(current.lastObservedAtMs, normalizedNowMs);
  const keepClaimState = effectiveClaimedBucketCount > 0
    || current.claimedBucketCount != null
    || current.claimedBucketDayKey != null;
  const claimedState = keepClaimState
    ? { claimedBucketCount: effectiveClaimedBucketCount, claimedBucketDayKey: dayKey }
    : {};
  const changed = stateNeedsUpdate(current, {
    ...current,
    ...claimedState,
    storedBucketCount,
    nextGenerationAtMs,
    lastObservedAtMs,
  });
  const nextState = {
    ...current,
    version: WATERWHEEL_BUCKET_STATE_VERSION,
    profileId: normalizedProfileId,
    accountUid: normalizedAccountUid,
    ...claimedState,
    storedBucketCount,
    nextGenerationAtMs,
    lastObservedAtMs,
    updatedAt: changed ? new Date(normalizedNowMs).toISOString() : current.updatedAt,
  };

  return {
    state: nextState,
    storedBucketCount,
    generatedBucketCount,
    changed: stateNeedsUpdate(current, nextState),
    clockRolledBack,
    ...limits,
  };
}
