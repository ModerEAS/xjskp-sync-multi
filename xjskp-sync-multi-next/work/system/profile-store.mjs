import fs from "node:fs/promises";
import path from "node:path";

import {
  REQUIRED_CREDENTIAL_FIELDS,
  getMissingCredentialFields,
  normalizeCredentials,
  parseCredentialInput,
} from "./credentials.mjs";
import { protectValue, unprotectValue } from "./dpapi.mjs";
import {
  isAllowedFlowerRackTargetArtId,
  normalizeFlowerRackTargetArtId,
} from "../flower-rack-state.mjs";
import {
  DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT,
  isValidExperienceGuardThresholdPercent,
  DEFAULT_TEAM_ORDER_GUARD_MULTIPLIER,
  isValidTeamOrderGuardMultiplier,
} from "../experience-settlement.mjs";

const SENSITIVE_FIELDS = ["CTOKEN", "PC_TOKEN", "BABI_TOKEN", "OPEN_ID"];
const CREDENTIAL_FIELDS = new Set(["CTOKEN", "PC_USER_ID", "PC_TOKEN", "BABI_TOKEN", "OPEN_ID"]);
export const DEFAULT_PROFILE_SETTINGS = {
  autoSubmitOrdinaryResidentOrdersForLevelUp: false,
  autoSubmitCyclicStoryOrders: false,
  experienceGuardThresholdPercent: DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT,
  flowerRackTargetArtId: null,
  materialShopMidnightRefreshEnabled: false,
  materialShopRefreshWindowStart: "23:50",
  materialShopRefreshMaxCostYuanbao: 4,
  pearlHireItemReserveCount: 100,
  teamOrderTriggerProtectionEnabled: true,
  teamOrderPaidRenewProtectionEnabled: true,
  teamOrderGuardMultiplier: DEFAULT_TEAM_ORDER_GUARD_MULTIPLIER,
};
export const PROFILE_SETTING_INPUT_KEYS = Object.freeze([
  "autoSubmitOrdinaryResidentOrdersForLevelUp",
  "autoSubmitOrdinaryResidentOrders",
  "autoSubmitCyclicStoryOrders",
  "experienceGuardThresholdPercent",
  "flowerRackTargetArtId",
  "materialShopMidnightRefreshEnabled",
  "materialShopRefreshWindowStart",
  "materialShopRefreshMaxCostYuanbao",
  "pearlHireItemReserveCount",
  "teamOrderTriggerProtectionEnabled",
  "teamOrderPaidRenewProtectionEnabled",
  "teamOrderGuardMultiplier",
]);

export function normalizePearlHireItemReserveCount(value, fallback = 100) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : fallback;
}

export function normalizeMaterialShopRefreshWindowStart(value, fallback = "23:50") {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
    ? value
    : fallback;
}

export const MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO_OPTIONS = Object.freeze([
  0, 1, 2, 4, 8, 12, 16,
]);

export function normalizeMaterialShopRefreshMaxCostYuanbao(value, fallback = 4) {
  return MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO_OPTIONS.includes(value)
    ? value
    : fallback;
}

export function createProfileStore(options = {}) {
  const accountsDir = options.accountsDir || path.join(process.cwd(), "runtime", "accounts");
  const protect = options.protect || protectValue;
  const unprotect = options.unprotect || unprotectValue;
  const now = options.now || (() => new Date());
  const fileSystem = options.fs || fs;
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
        settings: mergeProfileSettings(existing?.settings, input.settings),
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

  async function getProfileSettings(id) {
    const record = await readProfileFile(id);
    return normalizeProfileSettings(record.settings);
  }

  async function updateProfileSettings(id, settings = {}) {
    return enqueueProfileWrite(id, async () => {
      const record = await readProfileFile(id);
      record.settings = mergeProfileSettings(record.settings, settings);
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

  async function writeJsonAtomic(filePath, value) {
    await fileSystem.mkdir(path.dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
    try {
      await fileSystem.writeFile(tmpPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
      await fileSystem.rename(tmpPath, filePath);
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
    loadProfileCredentialFields,
    loadProfileEnv,
    markValidated,
    resetCredentials,
  };
}

export function sanitizeProfileId(value) {
  const slug = String(value ?? "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
  return slug || `profile-${Date.now()}`;
}

export function normalizeProfileSettings(settings = {}) {
  const hasNewSetting = Object.hasOwn(settings || {}, "autoSubmitOrdinaryResidentOrdersForLevelUp");
  const levelUpEnabled = hasNewSetting
    ? settings.autoSubmitOrdinaryResidentOrdersForLevelUp === true
    : settings?.autoSubmitOrdinaryResidentOrders === true;
  return {
    ...DEFAULT_PROFILE_SETTINGS,
    autoSubmitOrdinaryResidentOrdersForLevelUp: levelUpEnabled,
    autoSubmitOrdinaryResidentOrders: levelUpEnabled,
    autoSubmitCyclicStoryOrders: settings?.autoSubmitCyclicStoryOrders === true,
    experienceGuardThresholdPercent: isValidExperienceGuardThresholdPercent(
      settings?.experienceGuardThresholdPercent,
    )
      ? settings.experienceGuardThresholdPercent
      : DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT,
    flowerRackTargetArtId: normalizeFlowerRackTargetArtId(settings?.flowerRackTargetArtId),
    materialShopMidnightRefreshEnabled:
      settings?.materialShopMidnightRefreshEnabled === true,
    materialShopRefreshWindowStart: normalizeMaterialShopRefreshWindowStart(
      settings?.materialShopRefreshWindowStart,
    ),
    materialShopRefreshMaxCostYuanbao: normalizeMaterialShopRefreshMaxCostYuanbao(
      settings?.materialShopRefreshMaxCostYuanbao,
    ),
    pearlHireItemReserveCount: normalizePearlHireItemReserveCount(settings?.pearlHireItemReserveCount),
    teamOrderTriggerProtectionEnabled:
      typeof settings?.teamOrderTriggerProtectionEnabled === "boolean"
        ? settings.teamOrderTriggerProtectionEnabled
        : true,
    teamOrderPaidRenewProtectionEnabled:
      typeof settings?.teamOrderPaidRenewProtectionEnabled === "boolean"
        ? settings.teamOrderPaidRenewProtectionEnabled
        : true,
    teamOrderGuardMultiplier: isValidTeamOrderGuardMultiplier(
      settings?.teamOrderGuardMultiplier,
    )
      ? settings.teamOrderGuardMultiplier
      : DEFAULT_TEAM_ORDER_GUARD_MULTIPLIER,
  };
}

export function mergeProfileSettings(existing = {}, input = {}) {
  const settings = normalizeProfileSettings(existing);
  if (Object.hasOwn(input || {}, "autoSubmitOrdinaryResidentOrdersForLevelUp")) {
    if (typeof input.autoSubmitOrdinaryResidentOrdersForLevelUp !== "boolean") {
      const err = new Error(
        "Invalid autoSubmitOrdinaryResidentOrdersForLevelUp",
      );
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.autoSubmitOrdinaryResidentOrdersForLevelUp =
      input.autoSubmitOrdinaryResidentOrdersForLevelUp;
  } else if (Object.hasOwn(input || {}, "autoSubmitOrdinaryResidentOrders")) {
    if (typeof input.autoSubmitOrdinaryResidentOrders !== "boolean") {
      const err = new Error("Invalid autoSubmitOrdinaryResidentOrders");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.autoSubmitOrdinaryResidentOrdersForLevelUp =
      input.autoSubmitOrdinaryResidentOrders;
  }
  if (Object.hasOwn(input || {}, "autoSubmitCyclicStoryOrders")) {
    if (typeof input.autoSubmitCyclicStoryOrders !== "boolean") {
      const err = new Error("Invalid autoSubmitCyclicStoryOrders");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.autoSubmitCyclicStoryOrders = input.autoSubmitCyclicStoryOrders;
  }
  if (Object.hasOwn(input || {}, "experienceGuardThresholdPercent")) {
    const value = input.experienceGuardThresholdPercent;
    if (!isValidExperienceGuardThresholdPercent(value)) {
      const err = new Error("Invalid experienceGuardThresholdPercent");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.experienceGuardThresholdPercent = value;
  }
  if (Object.hasOwn(input || {}, "flowerRackTargetArtId")) {
    if (!isAllowedFlowerRackTargetArtId(input.flowerRackTargetArtId)) {
      const err = new Error("Invalid flowerRackTargetArtId");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.flowerRackTargetArtId = normalizeFlowerRackTargetArtId(input.flowerRackTargetArtId);
  }
  if (Object.hasOwn(input || {}, "pearlHireItemReserveCount")) {
    const value = input.pearlHireItemReserveCount;
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
      const err = new Error("Invalid pearlHireItemReserveCount");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.pearlHireItemReserveCount = value;
  }
  if (Object.hasOwn(input || {}, "teamOrderTriggerProtectionEnabled")) {
    if (typeof input.teamOrderTriggerProtectionEnabled !== "boolean") {
      const err = new Error(
        "Invalid teamOrderTriggerProtectionEnabled",
      );
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.teamOrderTriggerProtectionEnabled =
      input.teamOrderTriggerProtectionEnabled;
  }
  if (Object.hasOwn(input || {}, "materialShopMidnightRefreshEnabled")) {
    if (typeof input.materialShopMidnightRefreshEnabled !== "boolean") {
      const err = new Error("Invalid materialShopMidnightRefreshEnabled");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.materialShopMidnightRefreshEnabled =
      input.materialShopMidnightRefreshEnabled;
  }
  if (Object.hasOwn(input || {}, "materialShopRefreshWindowStart")) {
    const value = input.materialShopRefreshWindowStart;
    if (normalizeMaterialShopRefreshWindowStart(value, null) == null) {
      const err = new Error("Invalid materialShopRefreshWindowStart");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.materialShopRefreshWindowStart = value;
  }
  if (Object.hasOwn(input || {}, "materialShopRefreshMaxCostYuanbao")) {
    const value = input.materialShopRefreshMaxCostYuanbao;
    if (!MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO_OPTIONS.includes(value)) {
      const err = new Error("Invalid materialShopRefreshMaxCostYuanbao");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.materialShopRefreshMaxCostYuanbao = value;
  }
  if (Object.hasOwn(input || {}, "teamOrderPaidRenewProtectionEnabled")) {
    if (typeof input.teamOrderPaidRenewProtectionEnabled !== "boolean") {
      const err = new Error(
        "Invalid teamOrderPaidRenewProtectionEnabled",
      );
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.teamOrderPaidRenewProtectionEnabled =
      input.teamOrderPaidRenewProtectionEnabled;
  }
  if (Object.hasOwn(input || {}, "teamOrderGuardMultiplier")) {
    const value = input.teamOrderGuardMultiplier;
    if (!isValidTeamOrderGuardMultiplier(value)) {
      const err = new Error("Invalid teamOrderGuardMultiplier");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.teamOrderGuardMultiplier = value;
  }
  settings.autoSubmitOrdinaryResidentOrders = settings.autoSubmitOrdinaryResidentOrdersForLevelUp;
  return settings;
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

function toProfileSummary(record, explicitCredentials = null) {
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
    settings: normalizeProfileSettings(record.settings),
  };
}
