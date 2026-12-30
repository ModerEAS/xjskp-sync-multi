import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

import {
  getMissingCredentialFields,
  normalizeCredentials,
  parseCredentialInput,
} from "./credentials.mjs";
import { protectValue, unprotectValue } from "./dpapi.mjs";
import {
  DEFAULT_PROFILE_SETTINGS,
  PROFILE_SETTINGS_CANONICAL_KEYS,
  isPlainRecord,
  jsonScalarEqual,
  migrateVideoRewardDefaults,
  profileSettingsStoreError,
} from "./profile-settings-defaults.mjs";
import { mergeProfileSettings, normalizeProfileSettings, sanitizeProfileId } from "./profile-settings-merge.mjs";
import {
  SENSITIVE_FIELDS,
  assertCanonicalProtocolProfileId,
  assertCompleteProtocolSnapshot,
  buildProtocolSnapshot,
  buildProtocolStoreResult,
  cloneProtocolSnapshot,
  copyProfileSettingsProtocolMarkers,
  formatServerText,
  hasProfileSettingsProtocolMarker,
  normalizeCanonicalSettings,
  normalizeServerIdx,
  prepareProfileSettingsProtocolState,
  protocolSnapshotsEqual,
  toProfileSummary,
} from "./profile-store-protocol-state.mjs";

const CREDENTIAL_FIELDS = new Set(["CTOKEN", "PC_USER_ID", "PC_TOKEN", "BABI_TOKEN", "OPEN_ID"]);
// Windows 上杀毒/索引等短暂占用目标文件时，覆盖已有档案的 rename 可能返回这些错误；只做有界重试。
const TRANSIENT_RENAME_ERROR_CODES = new Set(["EACCES", "EBUSY", "EPERM"]);
const RENAME_RETRY_DELAYS_MS = Object.freeze([0, 25, 100, 250]);

export function createProfileStore(options = {}) {
  const accountsDir = options.accountsDir || path.join(process.cwd(), "runtime", "accounts");
  const protect = options.protect || protectValue;
  const unprotect = options.unprotect || unprotectValue;
  const now = options.now || (() => new Date());
  const fileSystem = options.fs || fs;
  const createSettingsEpoch = options.createSettingsEpoch || randomUUID;
  const profileWriteQueues = new Map();

  async function importProfile(input = {}) {
    const parsed = parseCredentialInput(input.credentialText || "");
    const credentials = normalizeCredentials({
      ...parsed,
      ...(input.credentials || {}),
    });
    const id = sanitizeProfileId(input.id || credentials.PC_USER_ID || input.label || `profile-${Date.now()}`);
    return enqueueProfileWrite(id, async () => {
      await fileSystem.mkdir(accountsDir, { recursive: true });
      const existing = await readProfileFile(id).catch(() => null);
      const hasProtocolState = hasProfileSettingsProtocolMarker(existing);
      if (hasProtocolState && Object.hasOwn(input, "settings")) {
        const error = new Error("Settings cannot be imported into a protocol profile");
        error.code = "PROFILE_SETTINGS_IMPORT_NOT_SUPPORTED";
        error.statusCode = 400;
        throw error;
      }
      const timestamp = now().toISOString();
      const record = {
        version: 1,
        id,
        label: String(input.label || existing?.label || id),
        pcUserId: credentials.PC_USER_ID || existing?.pcUserId || "",
        createdAt: existing?.createdAt || timestamp,
        updatedAt: timestamp,
        lastValidatedAt: existing?.lastValidatedAt || null,
        serverIdx: normalizeServerIdx(existing?.serverIdx ?? existing?.lastGsIdx),
        serverText: formatServerText(existing?.serverIdx ?? existing?.lastGsIdx),
        settings: hasProtocolState
          ? existing.settings
          : mergeProfileSettings(existing?.settings, input.settings),
        ...copyProfileSettingsProtocolMarkers(existing),
        secrets: {
          ...(existing?.secrets || {}),
        },
      };

      for (const field of SENSITIVE_FIELDS) {
        if (credentials[field]) {
          record.secrets[field] = protect(credentials[field]);
        }
      }

      await writeJsonAtomic(profilePath(id), record);
      return toProfileSummary(record, credentials);
    });
  }

  async function listProfiles() {
    await fileSystem.mkdir(accountsDir, { recursive: true });
    const entries = await fileSystem.readdir(accountsDir, { withFileTypes: true });
    const profiles = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
      try {
        profiles.push(toProfileSummary(await readProfileFile(path.basename(entry.name, ".json"))));
      } catch {
        // Ignore damaged account files; the UI still loads the healthy profiles.
      }
    }
    return profiles.sort((a, b) => a.label.localeCompare(b.label, "zh-CN") || a.id.localeCompare(b.id));
  }

  async function getProfile(id) {
    return toProfileSummary(await readProfileFile(id));
  }

  // 迁移是纯投影：读路径不改写 profile 文件（与「只读设置不落盘」的既有约束一致）。
  // 真正落盘发生在下面 updateProfileSettings / 协议写入路径，那时本来就要写文件。
  async function getProfileSettings(id) {
    const record = await readProfileFile(id);
    return normalizeProfileSettings(migrateVideoRewardDefaults(record).settings);
  }

  async function updateProfileSettings(id, settings = {}) {
    return enqueueProfileWrite(id, async () => {
      const record = await readProfileFile(id);
      if (hasProfileSettingsProtocolMarker(record)) {
        const error = new Error("Profile settings protocol precondition is required");
        error.code = "PROFILE_SETTINGS_PRECONDITION_REQUIRED";
        error.statusCode = 428;
        throw error;
      }
      const migrated = migrateVideoRewardDefaults(record);
      if (migrated.changed) record.settingsMigrations = migrated.settingsMigrations;
      record.settings = mergeProfileSettings(migrated.settings, settings);
      record.updatedAt = now().toISOString();
      await writeJsonAtomic(profilePath(id), record);
      return toProfileSummary(record);
    });
  }

  async function loadProfileEnv(id) {
    const record = await readProfileFile(id);
    const credentials = {
      PC_USER_ID: record.pcUserId || "",
    };
    for (const field of SENSITIVE_FIELDS) {
      if (record.secrets?.[field]) {
        credentials[field] = unprotect(record.secrets[field]);
      }
    }
    const normalized = normalizeCredentials(credentials);
    const missing = getMissingCredentialFields(normalized);
    if (missing.length) {
      throw new Error(`Profile ${id} is missing credentials: ${missing.join(", ")}`);
    }
    return normalized;
  }

  async function readSettingsStateForProtocol(id) {
    assertCanonicalProtocolProfileId(id);
    return enqueueProfileWrite(id, async () => {
      const record = await readProfileFile(id);
      const prepared = prepareProfileSettingsProtocolState(
        record,
        id,
        createSettingsEpoch,
      );
      if (prepared.persisted) {
        await writeJsonAtomic(profilePath(id), prepared.record);
      }
      return buildProtocolStoreResult(
        prepared.record,
        prepared.snapshot,
        prepared.persisted,
      );
    });
  }

  async function compareAndWriteTentativeSettingsForProtocol(id, options = {}) {
    assertCanonicalProtocolProfileId(id);
    return enqueueProfileWrite(id, async () => {
      const record = await readProfileFile(id);
      const prepared = prepareProfileSettingsProtocolState(
        record,
        id,
        createSettingsEpoch,
      );
      assertCompleteProtocolSnapshot(options.expectedSnapshot);
      if (!protocolSnapshotsEqual(prepared.snapshot, options.expectedSnapshot)) {
        if (prepared.persisted) {
          await writeJsonAtomic(profilePath(id), prepared.record);
        }
        return {
          ...buildProtocolStoreResult(
            prepared.record,
            prepared.snapshot,
            prepared.persisted,
          ),
          matched: false,
          applied: false,
        };
      }

      const patch = options.patch;
      if (
        !isPlainRecord(patch)
        || Object.keys(patch).length === 0
        || Object.keys(patch).some((key) => !Object.hasOwn(DEFAULT_PROFILE_SETTINGS, key))
      ) {
        throw profileSettingsStoreError(
          "INVALID_PROFILE_SETTINGS",
          "Protocol patch must contain canonical profile setting keys",
        );
      }
      const merged = normalizeCanonicalSettings(
        mergeProfileSettings(prepared.snapshot.settings, patch),
      );
      const changedKeys = PROFILE_SETTINGS_CANONICAL_KEYS.filter(
        (key) => !jsonScalarEqual(merged[key], prepared.snapshot.settings[key]),
      );
      if (changedKeys.length === 0) {
        if (prepared.persisted) {
          await writeJsonAtomic(profilePath(id), prepared.record);
        }
        return {
          ...buildProtocolStoreResult(
            prepared.record,
            prepared.snapshot,
            prepared.persisted,
          ),
          matched: true,
          applied: false,
          previousSnapshot: cloneProtocolSnapshot(prepared.snapshot),
        };
      }
      if (prepared.snapshot.settingsRevision === Number.MAX_SAFE_INTEGER) {
        throw profileSettingsStoreError(
          "PROFILE_SETTINGS_REVISION_INVALID",
          "Profile settings revision cannot be incremented safely",
        );
      }

      const nextRevision = prepared.snapshot.settingsRevision + 1;
      const nextKeyRevisions = {
        ...prepared.snapshot.settingsKeyRevisions,
      };
      for (const key of changedKeys) nextKeyRevisions[key] = nextRevision;
      const nextRecord = {
        ...prepared.record,
        settings: merged,
        settingsEpoch: prepared.snapshot.settingsEpoch,
        settingsRevision: nextRevision,
        settingsKeyRevisions: nextKeyRevisions,
        updatedAt: now().toISOString(),
      };
      const nextSnapshot = buildProtocolSnapshot(nextRecord, {
        settings: merged,
        settingsEpoch: prepared.snapshot.settingsEpoch,
        settingsRevision: nextRevision,
        settingsKeyRevisions: nextKeyRevisions,
      });
      const tentativeResult = {
        ...buildProtocolStoreResult(nextRecord, nextSnapshot, true),
        matched: true,
        applied: true,
        changedKeys,
        previousSnapshot: cloneProtocolSnapshot(prepared.snapshot),
      };
      try {
        await writeJsonAtomic(profilePath(id), nextRecord);
      } catch (cause) {
        const error = new Error("Tentative profile settings write result is unknown", {
          cause,
        });
        error.code = "PROFILE_SETTINGS_TENTATIVE_WRITE_UNKNOWN";
        error.tentativeResult = tentativeResult;
        throw error;
      }
      return tentativeResult;
    });
  }

  async function conditionalRollbackSettingsForProtocol(id, options = {}) {
    assertCanonicalProtocolProfileId(id);
    return enqueueProfileWrite(id, async () => {
      assertCompleteProtocolSnapshot(options.tentativeSnapshot);
      assertCompleteProtocolSnapshot(options.previousSnapshot);
      const record = await readProfileFile(id);
      const prepared = prepareProfileSettingsProtocolState(
        record,
        id,
        createSettingsEpoch,
      );
      if (!protocolSnapshotsEqual(prepared.snapshot, options.tentativeSnapshot)) {
        return {
          ...buildProtocolStoreResult(
            prepared.record,
            prepared.snapshot,
            false,
          ),
          rolledBack: false,
        };
      }
      if (
        options.previousSnapshot.settingsEpoch
        !== options.tentativeSnapshot.settingsEpoch
      ) {
        throw profileSettingsStoreError(
          "PROFILE_SETTINGS_EPOCH_INVALID",
          "Conditional rollback cannot change the settings epoch",
        );
      }
      const rollbackRecord = {
        ...prepared.record,
        settings: { ...options.previousSnapshot.settings },
        settingsEpoch: options.previousSnapshot.settingsEpoch,
        settingsRevision: options.previousSnapshot.settingsRevision,
        settingsKeyRevisions: {
          ...options.previousSnapshot.settingsKeyRevisions,
        },
      };
      const rollbackSnapshot = buildProtocolSnapshot(
        rollbackRecord,
        options.previousSnapshot,
      );
      await writeJsonAtomic(profilePath(id), rollbackRecord);
      return {
        ...buildProtocolStoreResult(rollbackRecord, rollbackSnapshot, true),
        rolledBack: true,
      };
    });
  }

  async function loadProfileCredentialFields(id, fields = []) {
    const requested = Array.from(new Set(fields));
    for (const field of requested) {
      if (!CREDENTIAL_FIELDS.has(field)) {
        const error = new Error(`Unsupported credential field: ${field}`);
        error.code = "UNSUPPORTED_CREDENTIAL_FIELD";
        throw error;
      }
    }
    const record = await readProfileFile(id);
    return Object.fromEntries(requested.map((field) => {
      if (field === "PC_USER_ID") return [field, record.pcUserId || ""];
      return [field, record.secrets?.[field] ? unprotect(record.secrets[field]) : ""];
    }));
  }

  async function markValidated(id, date = now(), details = {}) {
    return enqueueProfileWrite(id, async () => {
      const record = await readProfileFile(id);
      record.lastValidatedAt = date.toISOString();
      record.updatedAt = date.toISOString();
      if (Object.hasOwn(details || {}, "serverIdx")) {
        record.serverIdx = normalizeServerIdx(details.serverIdx);
        record.serverText = formatServerText(record.serverIdx);
      }
      await writeJsonAtomic(profilePath(id), record);
      return toProfileSummary(record);
    });
  }

  async function resetCredentials(id) {
    return enqueueProfileWrite(id, async () => {
      const record = await readProfileFile(id);
      record.secrets = {};
      record.lastValidatedAt = null;
      record.serverIdx = null;
      record.serverText = null;
      record.updatedAt = now().toISOString();
      await writeJsonAtomic(profilePath(id), record);
      return toProfileSummary(record);
    });
  }

  async function deleteProfile(id) {
    return enqueueProfileWrite(id, async () => {
      const record = await readProfileFile(id);
      await fileSystem.rm(profilePath(id), { force: true });
      return toProfileSummary(record);
    });
  }

  async function readProfileFile(id) {
    const raw = await fileSystem.readFile(profilePath(id), "utf8");
    return JSON.parse(raw);
  }

  function profilePath(id) {
    return path.join(accountsDir, `${sanitizeProfileId(id)}.json`);
  }

  function enqueueProfileWrite(id, operation) {
    const key = sanitizeProfileId(id);
    const previous = profileWriteQueues.get(key) || Promise.resolve();
    const current = previous.catch(() => {}).then(operation);
    let tracked;
    tracked = current.finally(() => {
      if (profileWriteQueues.get(key) === tracked) profileWriteQueues.delete(key);
    });
    profileWriteQueues.set(key, tracked);
    return tracked;
  }

  async function renameWithTransientRetry(fromPath, toPath) {
    for (let attempt = 0; ; attempt += 1) {
      try {
        await fileSystem.rename(fromPath, toPath);
        return;
      } catch (error) {
        if (!TRANSIENT_RENAME_ERROR_CODES.has(error?.code) || attempt >= RENAME_RETRY_DELAYS_MS.length) {
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, RENAME_RETRY_DELAYS_MS[attempt]));
      }
    }
  }

  async function writeJsonAtomic(filePath, value) {
    await fileSystem.mkdir(path.dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
    try {
      await fileSystem.writeFile(tmpPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
      await renameWithTransientRetry(tmpPath, filePath);
    } finally {
      await fileSystem.rm(tmpPath, { force: true }).catch(() => {});
    }
  }

  return {
    accountsDir,
    importProfile,
    listProfiles,
    getProfile,
    getProfileSettings,
    updateProfileSettings,
    readSettingsStateForProtocol,
    compareAndWriteTentativeSettingsForProtocol,
    conditionalRollbackSettingsForProtocol,
    loadProfileCredentialFields,
    loadProfileEnv,
    markValidated,
    resetCredentials,
    deleteProfile,
  };
}

export {
  COLLECTION_REWARD_SETTING_KEYS, DEFAULT_PROFILE_SETTINGS, LEVEL_REWARD_SETTING_KEYS,
  MAIL_CLAIM_SETTING_KEYS, MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO_OPTIONS,
  PROFILE_SETTING_INPUT_KEYS, RESIDENT_ORDER_DAILY_TARGET_MAX, SIGN_CLAIM_SETTING_KEYS,
  TASK_EXTRA_SETTING_KEYS, VIDEO_REWARD_DEFAULT_ON_KEYS, VIDEO_REWARD_DEFAULT_ON_MIGRATION,
  VIDEO_REWARD_SETTING_KEYS, migrateVideoRewardDefaults,
  normalizeCustomerOrderFlowerCurrencyRewardReleaseMask,
  normalizeMaterialShopRefreshMaxCostYuanbao, normalizeMaterialShopRefreshWindowStart,
  normalizePearlHireItemReserveCount, normalizeResidentOrderDailyTarget,
} from "./profile-settings-defaults.mjs";
export { mergeProfileSettings, normalizeProfileSettings, sanitizeProfileId } from "./profile-settings-merge.mjs";
export { formatServerText, normalizeServerIdx } from "./profile-store-protocol-state.mjs";
