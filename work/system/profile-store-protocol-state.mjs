import { getMissingCredentialFields } from "./credentials.mjs";
import {
  PROFILE_SETTINGS_CANONICAL_KEYS,
  PROFILE_SETTINGS_EPOCH_PATTERN,
  PROFILE_SETTINGS_LEGACY_REVISION_KEYS,
  isPlainRecord,
  jsonScalarEqual,
  migrateVideoRewardDefaults,
  profileSettingsStoreError,
} from "./profile-settings-defaults.mjs";
import { normalizeProfileSettings, sanitizeProfileId } from "./profile-settings-merge.mjs";

export const SENSITIVE_FIELDS = ["CTOKEN", "PC_TOKEN", "BABI_TOKEN", "OPEN_ID"];

export function prepareProfileSettingsProtocolState(record, canonicalId, createSettingsEpoch) {
  const nextRecord = { ...record };
  let persisted = false;
  let settingsEpoch = record.settingsEpoch;
  if (!Object.hasOwn(record, "settingsEpoch")) {
    settingsEpoch = createSettingsEpoch();
    if (!isProtocolSettingsEpoch(settingsEpoch)) {
      throw profileSettingsStoreError(
        "PROFILE_SETTINGS_EPOCH_INVALID",
        "Settings epoch generator returned an invalid UUID v4",
      );
    }
    nextRecord.settingsEpoch = settingsEpoch;
    persisted = true;
  } else if (!isProtocolSettingsEpoch(settingsEpoch)) {
    throw profileSettingsStoreError(
      "PROFILE_SETTINGS_EPOCH_INVALID",
      "Profile settings epoch is invalid",
    );
  }

  const hasRevision = Object.hasOwn(record, "settingsRevision");
  const hasKeyRevisions = Object.hasOwn(record, "settingsKeyRevisions");
  let settingsRevision = 0;
  let settingsKeyRevisions = Object.fromEntries(
    PROFILE_SETTINGS_CANONICAL_KEYS.map((key) => [key, 0]),
  );
  if (!hasRevision && hasKeyRevisions) {
    throw profileSettingsStoreError(
      "PROFILE_SETTINGS_REVISION_INVALID",
      "Profile has key revisions without a profile settings revision",
    );
  }
  if (hasRevision) {
    if (!isProtocolSettingsRevision(record.settingsRevision)) {
      throw profileSettingsStoreError(
        "PROFILE_SETTINGS_REVISION_INVALID",
        "Profile settings revision is invalid",
      );
    }
    settingsRevision = Object.is(record.settingsRevision, -0)
      ? 0
      : record.settingsRevision;
    if (!hasKeyRevisions) {
      settingsKeyRevisions = Object.fromEntries(
        PROFILE_SETTINGS_CANONICAL_KEYS.map((key) => [key, settingsRevision]),
      );
      nextRecord.settingsKeyRevisions = settingsKeyRevisions;
      persisted = true;
    } else {
      if (!isPlainRecord(record.settingsKeyRevisions)) {
        throw profileSettingsStoreError(
          "PROFILE_SETTINGS_REVISION_INVALID",
          "Profile settings key revisions must be an object",
        );
      }
      const allowedKeys = new Set([
        ...PROFILE_SETTINGS_CANONICAL_KEYS,
        ...PROFILE_SETTINGS_LEGACY_REVISION_KEYS,
      ]);
      if (Object.keys(record.settingsKeyRevisions).some((key) => !allowedKeys.has(key))) {
        throw profileSettingsStoreError(
          "PROFILE_SETTINGS_REVISION_INVALID",
          "Profile settings key revisions contain an unknown key",
        );
      }
      settingsKeyRevisions = {};
      for (const key of PROFILE_SETTINGS_CANONICAL_KEYS) {
        const value = record.settingsKeyRevisions[key];
        if (isProtocolSettingsRevision(value) && value > settingsRevision) {
          throw profileSettingsStoreError(
            "PROFILE_SETTINGS_REVISION_INVALID",
            "A profile settings key revision exceeds the profile revision",
          );
        }
        settingsKeyRevisions[key] = isProtocolSettingsRevision(value)
          ? (Object.is(value, -0) ? 0 : value)
          : settingsRevision;
      }
      if (
        !protocolKeyRevisionsEqual(record.settingsKeyRevisions, settingsKeyRevisions)
        || Object.keys(record.settingsKeyRevisions).some(
          (key) => PROFILE_SETTINGS_LEGACY_REVISION_KEYS.has(key),
        )
      ) {
        nextRecord.settingsKeyRevisions = settingsKeyRevisions;
        persisted = true;
      }
    }
    if (Object.is(record.settingsRevision, -0)) {
      nextRecord.settingsRevision = 0;
      persisted = true;
    }
  }

  // 「看视频奖励默认开启」一次性迁移：在这里只是**投影到快照**，不设置 persisted ——
  // 协议层有「无变更不写 profile」的强约束（system-profile-settings-service.test.mjs 覆盖）。
  // 迁移值会在第一次真实写入（updateProfileSettings / 协议 patch 落盘）时随 merged 一起持久化。
  const migratedVideoRewards = migrateVideoRewardDefaults(record);
  if (migratedVideoRewards.changed) {
    // 只在内存里带上迁移结果：这样任何一次真实写入（协议 patch / rollback / updateProfileSettings）
    // 都会顺带把 true 值与迁移标记一起落盘，而"纯读"仍然一个字节都不写。
    nextRecord.settings = migratedVideoRewards.settings;
    nextRecord.settingsMigrations = migratedVideoRewards.settingsMigrations;
  }
  const settings = normalizeCanonicalSettings(nextRecord.settings);
  if (nextRecord.id !== canonicalId) {
    nextRecord.id = canonicalId;
    persisted = true;
  }
  return {
    record: nextRecord,
    persisted,
    snapshot: buildProtocolSnapshot(nextRecord, {
      settings,
      settingsEpoch,
      settingsRevision,
      settingsKeyRevisions,
    }),
  };
}

export function hasProfileSettingsProtocolMarker(record) {
  return Boolean(
    record
    && [
      "settingsEpoch",
      "settingsRevision",
      "settingsKeyRevisions",
    ].some((key) => Object.hasOwn(record, key)),
  );
}

export function copyProfileSettingsProtocolMarkers(record) {
  if (!record) return {};
  const markers = {};
  for (const key of [
    "settingsEpoch",
    "settingsRevision",
    "settingsKeyRevisions",
    "settingsMigrations",
  ]) {
    if (Object.hasOwn(record, key)) {
      markers[key] = (key === "settingsKeyRevisions" || key === "settingsMigrations")
        && isPlainRecord(record[key])
        ? { ...record[key] }
        : record[key];
    }
  }
  return markers;
}

export function buildProtocolStoreResult(record, snapshot, persisted) {
  return {
    profile: toProfileSummary(record),
    snapshot: cloneProtocolSnapshot(snapshot),
    persisted,
  };
}

export function buildProtocolSnapshot(record, snapshot) {
  return {
    settings: { ...snapshot.settings },
    settingsEpoch: snapshot.settingsEpoch,
    settingsRevision: snapshot.settingsRevision,
    settingsKeyRevisions: { ...snapshot.settingsKeyRevisions },
    profileUpdatedAt: record.updatedAt || null,
  };
}

export function cloneProtocolSnapshot(snapshot) {
  return {
    settings: { ...snapshot.settings },
    settingsEpoch: snapshot.settingsEpoch,
    settingsRevision: snapshot.settingsRevision,
    settingsKeyRevisions: { ...snapshot.settingsKeyRevisions },
    profileUpdatedAt: snapshot.profileUpdatedAt || null,
  };
}

export function normalizeCanonicalSettings(settings = {}) {
  const normalized = normalizeProfileSettings(settings);
  return Object.fromEntries(
    PROFILE_SETTINGS_CANONICAL_KEYS.map((key) => [key, normalized[key]]),
  );
}

export function protocolSnapshotsEqual(left, right) {
  return Boolean(
    left
    && right
    && left.settingsEpoch === right.settingsEpoch
    && left.settingsRevision === right.settingsRevision
    && PROFILE_SETTINGS_CANONICAL_KEYS.every(
      (key) => (
        jsonScalarEqual(left.settings?.[key], right.settings?.[key])
        && left.settingsKeyRevisions?.[key] === right.settingsKeyRevisions?.[key]
      ),
    )
  );
}

function protocolKeyRevisionsEqual(left, right) {
  return (
    isPlainRecord(left)
    && Object.keys(left).length === PROFILE_SETTINGS_CANONICAL_KEYS.length
    && PROFILE_SETTINGS_CANONICAL_KEYS.every(
      (key) => left[key] === right[key],
    )
  );
}

export function assertCompleteProtocolSnapshot(snapshot) {
  let normalizedSettings = null;
  try {
    normalizedSettings = snapshot?.settings
      ? normalizeCanonicalSettings(snapshot.settings)
      : null;
  } catch {
    normalizedSettings = null;
  }
  const valid = Boolean(
    snapshot
    && isPlainRecord(snapshot.settings)
    && Object.keys(snapshot.settings).length === PROFILE_SETTINGS_CANONICAL_KEYS.length
    && isProtocolSettingsEpoch(snapshot.settingsEpoch)
    && isProtocolSettingsRevision(snapshot.settingsRevision)
    && isPlainRecord(snapshot.settingsKeyRevisions)
    && Object.keys(snapshot.settingsKeyRevisions).length === PROFILE_SETTINGS_CANONICAL_KEYS.length
    && PROFILE_SETTINGS_CANONICAL_KEYS.every(
      (key) => (
        Object.hasOwn(snapshot.settings, key)
        && jsonScalarEqual(snapshot.settings[key], normalizedSettings?.[key])
        && Object.hasOwn(snapshot.settingsKeyRevisions, key)
        && isProtocolSettingsRevision(snapshot.settingsKeyRevisions[key])
        && snapshot.settingsKeyRevisions[key] <= snapshot.settingsRevision
      ),
    )
  );
  if (!valid) {
    throw new TypeError("A complete settings protocol snapshot is required");
  }
}

export function assertCanonicalProtocolProfileId(id) {
  if (typeof id !== "string" || !id || sanitizeProfileId(id) !== id) {
    throw profileSettingsStoreError(
      "INVALID_PROFILE_ID_CANONICAL_FORM",
      "Profile ID must already be canonical",
    );
  }
}

function isProtocolSettingsEpoch(value) {
  return typeof value === "string" && PROFILE_SETTINGS_EPOCH_PATTERN.test(value);
}

function isProtocolSettingsRevision(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

export function normalizeServerIdx(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

export function formatServerText(value) {
  const serverIdx = normalizeServerIdx(value);
  return serverIdx == null ? null : `区服 ${serverIdx}`;
}

export function toProfileSummary(record, explicitCredentials = null) {
  const credentials = explicitCredentials || {
    PC_USER_ID: record.pcUserId || "",
    ...Object.fromEntries(SENSITIVE_FIELDS.map((field) => [field, record.secrets?.[field] ? "__protected__" : ""])),
  };
  const missingFields = getMissingCredentialFields(credentials);
  return {
    id: record.id,
    label: record.label || record.id,
    pcUserId: record.pcUserId || "",
    createdAt: record.createdAt || null,
    updatedAt: record.updatedAt || null,
    lastValidatedAt: record.lastValidatedAt || null,
    serverIdx: normalizeServerIdx(record.serverIdx ?? record.lastGsIdx),
    serverText: record.serverText || formatServerText(record.serverIdx ?? record.lastGsIdx),
    hasCredentials: missingFields.length === 0,
    missingFields,
    // 尚未落盘的迁移也要体现在投影里：老账号一打开控制台就看到"默认开启"的开关状态。
    settings: normalizeProfileSettings(migrateVideoRewardDefaults(record).settings),
  };
}
