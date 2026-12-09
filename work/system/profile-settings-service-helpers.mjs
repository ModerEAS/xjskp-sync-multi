import {
  PROFILE_SETTINGS_CANONICAL_KEYS,
  buildProfileSettingsServiceResult,
  canonicalizeProfileSettingsPatch,
  isProfileSettingsEpoch,
  isProfileSettingsRevision,
} from "./profile-settings-protocol.mjs";
export function mapMutationReadError(error, transactionId) {
  if (error?.code === "ENOENT" || error?.code === "PROFILE_NOT_FOUND") {
    return buildProfileSettingsServiceResult("missing", { transactionId });
  }
  if (
    error?.code === "PROFILE_SETTINGS_EPOCH_INVALID"
    || error?.code === "PROFILE_SETTINGS_REVISION_INVALID"
  ) {
    return buildProfileSettingsServiceResult("state-invalid", {
      transactionId,
      error: error.code,
    });
  }
  if (error?.code === "INVALID_PROFILE_SETTINGS") {
    return buildProfileSettingsServiceResult("invalid-settings", {
      transactionId,
      message: error?.message,
    });
  }
  return buildProfileSettingsServiceResult("runtime-degraded", {
    transactionId,
    commitState: "not-applied",
    exposeSnapshot: false,
  });
}

export function mapReadError(error) {
  if (error?.code === "ENOENT" || error?.code === "PROFILE_NOT_FOUND") {
    return buildProfileSettingsServiceResult("read-missing");
  }
  if (
    error?.code === "PROFILE_SETTINGS_EPOCH_INVALID"
    || error?.code === "PROFILE_SETTINGS_REVISION_INVALID"
  ) {
    return buildProfileSettingsServiceResult("state-invalid", {
      error: error.code,
    });
  }
  return buildProfileSettingsServiceResult("read-degraded");
}

export function unknownResult(transactionId) {
  return buildProfileSettingsServiceResult("runtime-degraded", {
    transactionId,
    commitState: "unknown",
    exposeSnapshot: false,
  });
}

export function snapshotsEqual(left, right) {
  return Boolean(
    left
    && right
    && left.settingsEpoch === right.settingsEpoch
    && left.settingsRevision === right.settingsRevision
    && PROFILE_SETTINGS_CANONICAL_KEYS.every(
      (key) => (
        left.settings?.[key] === right.settings?.[key]
        && left.settingsKeyRevisions?.[key] === right.settingsKeyRevisions?.[key]
      ),
    )
  );
}

export function sanitizeCollisionSources(sources) {
  if (!Array.isArray(sources)) return [];
  return sources.map((source) => ({
    kind: typeof source?.kind === "string" ? source.kind : "unknown",
    profileId: typeof source?.profileId === "string" ? source.profileId : null,
    active: source?.active === true,
  }));
}

export function isPreparedPrecondition(value) {
  return Boolean(
    value
    && isProfileSettingsEpoch(value.settingsEpoch)
    && isProfileSettingsRevision(value.settingsRevision)
  );
}

export function isPreparedPatch(value) {
  try {
    const canonical = canonicalizeProfileSettingsPatch(value);
    const keys = Object.keys(value);
    return keys.length === Object.keys(canonical).length
      && keys.every(
        (key) => PROFILE_SETTINGS_CANONICAL_KEYS.includes(key)
          && Object.is(value[key], canonical[key]),
      );
  } catch {
    return false;
  }
}

export function assertMethod(value, method) {
  if (!value || typeof value[method] !== "function") {
    throw new TypeError(`${method} is required`);
  }
}
