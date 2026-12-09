import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { resolveNowMs, normalizeWaterwheelProfileId, getWaterwheelAccountUid, resolveWaterwheelBucketStatePath, createWaterwheelBucketState, isValidWaterwheelBucketState, safeProjectionWithoutGeneration, advanceWaterwheelBucketState } from "./waterwheel-bucket-state-model.mjs";

export function atomicWriteJson(fileSystem, filePath, value, nowMs) {
  const temporaryPath = `${filePath}.${process.pid}.${nowMs}.${crypto.randomBytes(6).toString("hex")}.tmp`;
  fileSystem.mkdirSync(path.dirname(filePath), { recursive: true });
  try {
    fileSystem.writeFileSync(`${temporaryPath}`, `${JSON.stringify(value, null, 2)}\n`, "utf8");
    fileSystem.renameSync(temporaryPath, filePath);
  } finally {
    try {
      fileSystem.rmSync(temporaryPath, { force: true });
    } catch {}
  }
}

export function saveWaterwheelBucketState({
  statePath,
  state,
  nowMs = Date.now(),
  fileSystem = fs,
} = {}) {
  if (!statePath) return false;
  atomicWriteJson(fileSystem, path.resolve(String(statePath)), state, resolveNowMs(nowMs));
  return true;
}

export function loadPersistedState({
  statePath,
  profileId,
  accountUid,
  nowMs,
  config,
  fileSystem,
}) {
  const initialState = createWaterwheelBucketState({ profileId, accountUid, nowMs, config });
  if (!statePath) {
    return {
      state: initialState,
      valid: false,
      needsWrite: false,
      persistenceStatus: "unconfigured",
      invalidReason: "state-path-unconfigured",
    };
  }
  const resolvedPath = path.resolve(String(statePath));
  if (!fileSystem.existsSync(resolvedPath)) {
    return {
      state: initialState,
      valid: false,
      needsWrite: true,
      persistenceStatus: "missing",
      invalidReason: null,
    };
  }
  let value;
  try {
    value = JSON.parse(fileSystem.readFileSync(resolvedPath, "utf8"));
  } catch {
    return {
      state: initialState,
      valid: false,
      needsWrite: true,
      persistenceStatus: "invalid",
      invalidReason: "state-read-or-parse-failed",
    };
  }
  if (!isValidWaterwheelBucketState(value, { profileId, accountUid })) {
    return {
      state: initialState,
      valid: false,
      needsWrite: true,
      persistenceStatus: "invalid",
      invalidReason: "state-validation-failed",
    };
  }
  return {
    state: value,
    valid: true,
    needsWrite: false,
    persistenceStatus: "loaded",
    invalidReason: null,
  };
}

export function getIdentity(sync, options) {
  const profileId = normalizeWaterwheelProfileId(
    options.profileId || process.env.PROFILE_ID || "default",
  );
  const accountUid = getWaterwheelAccountUid(sync, options);
  const statePath = resolveWaterwheelBucketStatePath({
    statePath: options.bucketStatePath
      || options.waterwheelBucketStatePath
      || process.env.WATERWHEEL_BUCKET_STATE_PATH,
    settingsPath: options.profileSettingsPath
      || options.settingsPath
      || process.env.PROFILE_SETTINGS_PATH,
    profileId,
  });
  return { profileId, accountUid, statePath };
}

export function unconfiguredProjection({ profileId, accountUid, nowMs, config }) {
  const state = {
    ...createWaterwheelBucketState({ profileId, accountUid, nowMs, config }),
    nextGenerationAtMs: null,
  };
  return {
    state,
    generatedBucketCount: 0,
    changed: false,
    clockRolledBack: false,
    storedBucketCount: 0,
    storedBucketMax: 0,
    maxBucketCount: 0,
    claimedBucketCount: 0,
    remainingDailyBucketCount: 0,
    storageCapacity: 0,
    statePath: null,
    profileId,
    accountUid,
    persistenceStatus: "unconfigured",
    invalidReason: "state-path-unconfigured",
  };
}

export function readAndAdvanceWaterwheelBucketState(sync, {
  config = {},
  claimedBucketCount = sync?.waterwheel?.count ?? sync?.waterwheelTot?.waterwheel?.count ?? 0,
  nowMs = Date.now(),
  bucketState = undefined,
  fileSystem = fs,
  ...options
} = {}) {
  const normalizedNowMs = resolveNowMs(nowMs);
  const identity = getIdentity(sync, options);
  if (bucketState === undefined && !identity.statePath) {
    return unconfiguredProjection({
      ...identity,
      nowMs: normalizedNowMs,
      config,
    });
  }

  const loaded = bucketState === undefined
    ? loadPersistedState({
        ...identity,
        nowMs: normalizedNowMs,
        config,
        fileSystem,
        statePath: identity.statePath,
      })
    : {
        state: bucketState,
        valid: isValidWaterwheelBucketState(bucketState, identity),
        needsWrite: false,
        persistenceStatus: "in-memory",
        invalidReason: null,
      };
  const advanced = advanceWaterwheelBucketState({
    state: loaded.valid ? loaded.state : createWaterwheelBucketState({
      ...identity,
      nowMs: normalizedNowMs,
      config,
    }),
    ...identity,
    claimedBucketCount,
    config,
    nowMs: normalizedNowMs,
  });
  const shouldPersist = bucketState === undefined && identity.statePath && (loaded.needsWrite || advanced.changed);
  if (shouldPersist) {
    try {
      saveWaterwheelBucketState({
        statePath: identity.statePath,
        state: advanced.state,
        nowMs: normalizedNowMs,
        fileSystem,
      });
    } catch {
      const fallback = loaded.valid
        ? safeProjectionWithoutGeneration(loaded.state, { claimedBucketCount, config })
        : safeProjectionWithoutGeneration(
            createWaterwheelBucketState({
              ...identity,
              nowMs: normalizedNowMs,
              config,
            }),
            { claimedBucketCount, config },
          );
      return {
        ...fallback,
        statePath: identity.statePath,
        profileId: identity.profileId,
        accountUid: identity.accountUid,
        persistenceStatus: "write-failed",
        invalidReason: loaded.invalidReason,
        generatedBucketCount: 0,
      };
    }
  }
  return {
    ...advanced,
    statePath: identity.statePath,
    profileId: identity.profileId,
    accountUid: identity.accountUid,
    persistenceStatus: bucketState === undefined
      ? (shouldPersist ? "saved" : loaded.persistenceStatus)
      : "in-memory",
    invalidReason: loaded.invalidReason,
  };
}
