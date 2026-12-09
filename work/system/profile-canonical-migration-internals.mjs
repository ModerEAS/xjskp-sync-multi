import { createHash, randomUUID } from "node:crypto";
import path from "node:path";

import { sanitizeProfileId } from "./profile-store.mjs";
import {
  PROFILE_SETTINGS_CANONICAL_KEYS,
  isCanonicalProfileSettingsId,
  isProfileSettingsEpoch,
  isProfileSettingsRevision,
  normalizeCanonicalProfileSettings,
} from "./profile-settings-protocol.mjs";

export const COLLISION_CODE = "PROFILE_ID_CANONICAL_COLLISION";
export const ACTIVE_ALIAS_CODE = "PROFILE_ID_CANONICAL_ALIAS_ACTIVE";
const RUNTIME_SOURCE_KEYS = new Set([
  ...PROFILE_SETTINGS_CANONICAL_KEYS,
  "autoSubmitOrdinaryResidentOrders",
  "_meta",
  "profileId",
]);
const DESIRED_SOURCE_KEYS = new Set([
  "version",
  "profileId",
  "mode",
  "settingsEpoch",
  "desiredState",
  "restartAttempt",
  "recoveryStatus",
  "nextRetryAt",
  "lastReason",
  "updatedAt",
]);


export async function inventoryContext(fs, context, canonicalId) {
  let entries;
  try {
    entries = await fs.readdir(context.directory, { withFileTypes: true });
  } catch (error) {
    if (error?.code === "ENOENT") return [];
    throw error;
  }
  const targetName = path.basename(context.targetPath);
  const sources = [];
  for (const entry of entries) {
    if (!entry.name.toLowerCase().endsWith(".json")) continue;
    const filePath = path.join(context.directory, entry.name);
    const rawBase = entry.name.slice(0, -5);
    let sourceId = rawBase;
    let decodeInvalid = false;
    try {
      sourceId = decodeURIComponent(rawBase);
    } catch {
      decodeInvalid = true;
    }
    const fileCanonicalId = canonicalizeHistoricalId(sourceId);
    if (!entry.isFile()) {
      if (fileCanonicalId === canonicalId) {
        sources.push({
          kind: context.kind,
          sourceId,
          fileName: entry.name,
          filePath,
          targetPath: context.targetPath,
          targetName,
          fileCanonicalId,
          recordProfileId: null,
          recordCanonicalId: null,
          rawText: "",
          contentHash: hashText(""),
          invalidReason: "unsupported-directory-entry",
          semanticHash: null,
          canonicalValue: null,
        });
      }
      continue;
    }
    let rawText;
    let parsed;
    let parseInvalid = false;
    try {
      rawText = await fs.readFile(filePath, "utf8");
      parsed = JSON.parse(rawText);
    } catch {
      parseInvalid = true;
      rawText = rawText ?? "";
    }
    const recordProfileId = isPlainRecord(parsed) && Object.hasOwn(parsed, "profileId")
      ? String(parsed.profileId ?? "")
      : null;
    const recordCanonicalId = recordProfileId
      ? canonicalizeHistoricalId(recordProfileId)
      : null;
    if (fileCanonicalId !== canonicalId && recordCanonicalId !== canonicalId) continue;

    const evaluated = parseInvalid
      ? { invalidReason: "invalid-json" }
      : evaluateParsedSource(context.kind, canonicalId, parsed);
    sources.push({
      kind: context.kind,
      sourceId,
      fileName: entry.name,
      filePath,
      targetPath: context.targetPath,
      targetName,
      fileCanonicalId,
      recordProfileId,
      recordCanonicalId,
      rawText,
      contentHash: hashText(rawText),
      invalidReason: decodeInvalid ? "invalid-filename" : evaluated.invalidReason,
      semanticHash: evaluated.semanticHash,
      canonicalValue: evaluated.canonicalValue,
    });
  }
  return sources;
}

export function evaluateSource(kind, canonicalId, rawText) {
  try {
    return evaluateParsedSource(kind, canonicalId, JSON.parse(rawText));
  } catch {
    return { invalidReason: "invalid-json" };
  }
}

function evaluateParsedSource(kind, canonicalId, parsed) {
  if (!isPlainRecord(parsed)) return { invalidReason: "not-an-object" };
  return kind === "runtime"
    ? evaluateRuntimeSource(parsed)
    : evaluateDesiredSource(parsed, canonicalId);
}

function evaluateRuntimeSource(parsed) {
  if (Object.keys(parsed).some((key) => !RUNTIME_SOURCE_KEYS.has(key))) {
    return { invalidReason: "unknown-runtime-field" };
  }
  if (Object.hasOwn(parsed, "profileId") && typeof parsed.profileId !== "string") {
    return { invalidReason: "invalid-runtime-owner" };
  }
  let settings;
  try {
    settings = normalizeCanonicalProfileSettings(parsed);
  } catch {
    return { invalidReason: "invalid-runtime-settings" };
  }
  const metadata = parsed._meta;
  let settingsEpoch;
  let settingsRevision;
  if (metadata !== undefined) {
    if (!isPlainRecord(metadata)) return { invalidReason: "invalid-runtime-metadata" };
    if (Object.keys(metadata).some((key) => !["settingsEpoch", "settingsRevision"].includes(key))) {
      return { invalidReason: "unknown-runtime-metadata-field" };
    }
    const hasEpoch = Object.hasOwn(metadata, "settingsEpoch");
    const hasRevision = Object.hasOwn(metadata, "settingsRevision");
    if (hasEpoch !== hasRevision) return { invalidReason: "partial-runtime-metadata" };
    if (hasEpoch) {
      if (!isProfileSettingsEpoch(metadata.settingsEpoch)) {
        return { invalidReason: "invalid-runtime-epoch" };
      }
      if (!isProfileSettingsRevision(metadata.settingsRevision)) {
        return { invalidReason: "invalid-runtime-revision" };
      }
      settingsEpoch = metadata.settingsEpoch;
      settingsRevision = metadata.settingsRevision;
    }
  }
  const signature = [
    PROFILE_SETTINGS_CANONICAL_KEYS.map((key) => settings[key]),
    settingsEpoch ?? null,
    settingsRevision ?? null,
  ];
  return {
    semanticHash: hashText(JSON.stringify(signature)),
    recordProfileId: Object.hasOwn(parsed, "profileId") ? parsed.profileId : null,
    canonicalValue: {
      ...settings,
      ...(settingsEpoch
        ? { _meta: { settingsEpoch, settingsRevision } }
        : {}),
    },
  };
}

function evaluateDesiredSource(parsed, canonicalId) {
  if (Object.keys(parsed).some((key) => !DESIRED_SOURCE_KEYS.has(key))) {
    return { invalidReason: "unknown-desired-field" };
  }
  if (parsed.version !== undefined && parsed.version !== 1) {
    return { invalidReason: "invalid-desired-version" };
  }
  const rawProfileId = typeof parsed.profileId === "string" ? parsed.profileId : "";
  const profileId = rawProfileId.trim();
  if (!profileId) return { invalidReason: "invalid-desired-owner" };
  if (parsed.mode !== undefined && parsed.mode !== "loop") return { invalidReason: "invalid-desired-mode" };
  if (!['running', 'stopped'].includes(parsed.desiredState)) {
    return { invalidReason: "invalid-desired-state" };
  }
  if (!Number.isSafeInteger(parsed.restartAttempt) || parsed.restartAttempt < 0) {
    return { invalidReason: "invalid-restart-attempt" };
  }
  for (const key of ["recoveryStatus", "nextRetryAt", "lastReason", "updatedAt"]) {
    if (parsed[key] !== undefined && parsed[key] !== null && typeof parsed[key] !== "string") {
      return { invalidReason: `invalid-${key}` };
    }
  }
  if (Object.hasOwn(parsed, "settingsEpoch") && !isProfileSettingsEpoch(parsed.settingsEpoch)) {
    return { invalidReason: "invalid-desired-epoch" };
  }
  const semantic = [
    Object.hasOwn(parsed, "settingsEpoch") ? parsed.settingsEpoch : null,
    parsed.desiredState,
    "loop",
    parsed.restartAttempt,
    normalizeDesiredNullable(parsed.recoveryStatus),
    normalizeDesiredNullable(parsed.nextRetryAt),
    normalizeDesiredNullable(parsed.lastReason),
  ];
  return {
    semanticHash: hashText(JSON.stringify(semantic)),
    recordProfileId: rawProfileId,
    canonicalValue: {
      version: 1,
      profileId: canonicalId,
      mode: "loop",
      desiredState: parsed.desiredState,
      restartAttempt: parsed.restartAttempt,
      recoveryStatus: normalizeDesiredNullable(parsed.recoveryStatus),
      nextRetryAt: normalizeDesiredNullable(parsed.nextRetryAt),
      lastReason: normalizeDesiredNullable(parsed.lastReason),
      updatedAt: normalizeDesiredNullable(parsed.updatedAt),
      ...(Object.hasOwn(parsed, "settingsEpoch")
        ? { settingsEpoch: parsed.settingsEpoch }
        : {}),
    },
  };
}

function normalizeDesiredNullable(value) {
  return value === undefined || value === null || value === "" ? null : value;
}

export function prepareGroupPlan(context, canonicalId, sources) {
  if (sources.length === 0) return { plan: null };
  const hashes = new Set(sources.map((source) => source.semanticHash));
  if (hashes.size !== 1) return { collision: "semantic-conflict" };

  const exactTarget = sources.find((source) => source.fileName === path.basename(context.targetPath));
  const selected = exactTarget || [...sources].sort(compareSourceNames)[0];
  const selectedNeedsRewrite = Boolean(
    exactTarget
    && exactTarget.recordProfileId != null
    && exactTarget.recordProfileId !== canonicalId
  );
  const aliases = sources.filter((source) => source !== exactTarget || selectedNeedsRewrite);
  if (aliases.length === 0) return { plan: null };

  const hasCaseOnlySource = !exactTarget && aliases.some((source) => (
    source.filePath.toLowerCase() === context.targetPath.toLowerCase()
    && source.filePath !== context.targetPath
  ));
  return {
    plan: {
      kind: context.kind,
      canonicalId,
      targetPath: context.targetPath,
      exactTarget,
      selected,
      canonicalText: `${JSON.stringify(selected.canonicalValue, null, 2)}\n`,
      semanticHash: selected.semanticHash,
      backupSources: aliases,
      special: selectedNeedsRewrite || hasCaseOnlySource,
      stagePath: null,
      targetVerified: false,
      createdNormalTarget: false,
    },
  };
}

export function buildJournal({ migrationId, canonicalId, plans, createdAt, runtimeDir }) {
  return {
    version: 1,
    migrationId,
    canonicalId,
    status: "prepared",
    createdAt,
    targets: plans.map((plan) => ({
      kind: plan.kind,
      target: relativeSafe(plan.targetPath, runtimeDir),
      stage: plan.stagePath
        ? relativeSafe(plan.stagePath, runtimeDir)
        : null,
      semanticHash: plan.semanticHash,
      special: plan.special,
    })),
    sources: plans.flatMap((plan) => plan.backupSources.map((source) => ({
      kind: source.kind,
      sourceId: source.sourceId,
      ...(source.recordProfileId ? { recordProfileId: source.recordProfileId } : {}),
      source: relativeSafe(source.filePath, runtimeDir),
      backup: relativeSafe(source.backupPath, runtimeDir),
      contentHash: source.contentHash,
    }))),
  };
}

export function pendingJournalPath(backupDir, canonicalId) {
  return path.join(backupDir, "journals", `${encodeURIComponent(canonicalId)}.pending.json`);
}

export function backupPathFor(backupDir, canonicalId, source) {
  const nameHash = hashText(`${source.kind}\0${source.fileName}`).slice(0, 16);
  return path.join(
    backupDir,
    source.kind,
    encodeURIComponent(canonicalId),
    `${nameHash}-${encodeURIComponent(source.fileName)}`,
  );
}

export function collision(canonicalId, reason, sources) {
  return {
    status: "collision",
    code: COLLISION_CODE,
    reason,
    canonicalId,
    sources,
  };
}

export function toPublicSource(source) {
  return {
    kind: source.kind,
    sourceId: source.sourceId,
    fileName: source.fileName,
    ...(source.recordProfileId ? { recordProfileId: source.recordProfileId } : {}),
  };
}

export function isAliasSource(source, canonicalId) {
  return source.sourceId !== canonicalId
    || (source.recordProfileId != null && source.recordProfileId !== canonicalId)
    || source.fileName !== path.basename(source.targetPath);
}

export function canonicalizeHistoricalId(value) {
  const id = String(value ?? "").trim();
  return id ? sanitizeProfileId(id) : null;
}

export function assertCanonicalId(canonicalId) {
  if (!isCanonicalProfileSettingsId(canonicalId)) {
    const error = new Error("Profile ID must already be canonical");
    error.code = "INVALID_PROFILE_ID_CANONICAL_FORM";
    throw error;
  }
}

export function sortSources(sources) {
  return [...sources].sort((left, right) => (
    left.kind.localeCompare(right.kind) || compareSourceNames(left, right)
  ));
}

function compareSourceNames(left, right) {
  return left.fileName < right.fileName ? -1 : left.fileName > right.fileName ? 1 : 0;
}

export function hashText(value) {
  return createHash("sha256").update(value).digest("hex");
}

export async function writeJsonAtomic(fs, filePath, value) {
  await writeTextAtomic(fs, filePath, `${JSON.stringify(value, null, 2)}\n`);
}

export async function writeTextAtomic(fs, filePath, text) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.${process.pid}.${Date.now()}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporaryPath, text, "utf8");
    await fs.rename(temporaryPath, filePath);
  } finally {
    await fs.rm(temporaryPath, { force: true }).catch(() => {});
  }
}

export async function readJsonStrict(fs, filePath, code) {
  try {
    return JSON.parse(await fs.readFile(filePath, "utf8"));
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw migrationError(code, "Canonical migration JSON is invalid");
    }
    throw error;
  }
}

export async function existsExact(fs, filePath) {
  try {
    const names = await fs.readdir(path.dirname(filePath));
    return names.includes(path.basename(filePath));
  } catch (error) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }
}

export async function removeExact(fs, filePath) {
  if (!await existsExact(fs, filePath)) return;
  await fs.rm(filePath, { force: true });
}

export function safeResolve(root, relativePath) {
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(root, relativePath);
  if (resolved !== resolvedRoot && !resolved.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw migrationError("PROFILE_CANONICAL_MIGRATION_JOURNAL_INVALID", "Migration path escapes runtimeDir");
  }
  return resolved;
}

function relativeSafe(filePath, root) {
  const relative = path.relative(root, filePath);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw migrationError("PROFILE_CANONICAL_MIGRATION_PATH_INVALID", "Migration path is outside runtimeDir");
  }
  return relative;
}

export function migrationError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

export function isPlainRecord(value) {
  if (value == null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
