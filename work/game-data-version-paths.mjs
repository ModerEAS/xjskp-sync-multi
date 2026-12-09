import crypto from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";

export const ACTIVE_POINTER_SCHEMA_VERSION = 1;

export const BUNDLE_SCHEMA_VERSION = 1;

export const DATA_VERSION_PATTERN = /^[0-9a-f]+$/i;

export const COMPATIBLE_STATUS = "compatible";

export const DEFAULT_RENAME_RETRY_DELAYS_MS = Object.freeze([0, 25, 100, 250]);

export function resolveBundle({ rootDir, dataVersion, fsModule }) {
  const token = normalizeDataVersion(dataVersion, false);
  if (!token) return null;
  const gameDataRoot = path.join(rootDir, "runtime", "game-data");
  const versionsRoot = path.join(gameDataRoot, "versions");
  const versionDir = path.join(versionsRoot, token);
  const manifestPath = path.join(versionDir, "manifest.json");
  const compatibilityReportPath = path.join(versionDir, "compatibility-report.json");
  let manifest;
  let report;
  try {
    if (!isContainedRealPath(rootDir, gameDataRoot, fsModule)) return null;
    if (!isContainedRealPath(gameDataRoot, versionDir, fsModule)) return null;
    manifest = readJson(manifestPath, fsModule);
    report = readJson(compatibilityReportPath, fsModule);
  } catch {
    return null;
  }
  if (
    manifest?.schemaVersion !== BUNDLE_SCHEMA_VERSION
    || manifest?.dataVersion !== token
    || manifest?.compatibilityStatus !== COMPATIBLE_STATUS
    || report?.schemaVersion !== BUNDLE_SCHEMA_VERSION
    || report?.dataVersion !== token
    || report?.status !== COMPATIBLE_STATUS
  ) return null;

  const expected = {
    configFile: `g-data.${token}.text`,
    flowerNamesFile: "flower-names.json",
    compatibilityReportFile: "compatibility-report.json",
  };
  if (Object.entries(expected).some(([key, value]) => manifest[key] !== value)) return null;
  const staticConfigPath = path.join(versionDir, expected.configFile);
  const flowerNamesPath = path.join(versionDir, expected.flowerNamesFile);
  try {
    for (const filePath of [manifestPath, compatibilityReportPath, staticConfigPath, flowerNamesPath]) {
      if (!isContainedRealPath(gameDataRoot, filePath, fsModule)) return null;
      if (!fsModule.statSync(filePath).isFile()) return null;
    }
    if (!matchesFileEvidence(staticConfigPath, manifest.files?.[expected.configFile], fsModule)) return null;
    if (!matchesFileEvidence(flowerNamesPath, manifest.files?.[expected.flowerNamesFile], fsModule)) return null;
    if (!matchesFileEvidence(
      compatibilityReportPath,
      manifest.files?.[expected.compatibilityReportFile],
      fsModule,
    )) return null;
  } catch {
    return null;
  }
  return {
    dataVersion: token,
    sourceCodeVersion: normalizeOptionalText(manifest.sourceCodeVersion),
    versionDir,
    staticConfigPath,
    flowerNamesPath,
    manifestPath,
    compatibilityReportPath,
  };
}

export function matchesFileEvidence(filePath, evidence, fsModule) {
  if (
    !evidence
    || !Number.isInteger(evidence.bytes)
    || evidence.bytes <= 0
    || !/^[0-9a-f]{64}$/i.test(evidence.sha256 || "")
  ) return false;
  const buffer = fsModule.readFileSync(filePath);
  return buffer.length === evidence.bytes
    && crypto.createHash("sha256").update(buffer).digest("hex") === evidence.sha256.toLowerCase();
}

export function validateStagedBundle(rootDir, stageDir, dataVersion, fsModule) {
  try {
    if (!isContainedRealPath(rootDir, stageDir, fsModule)) return false;
    const manifestPath = path.join(stageDir, "manifest.json");
    const reportPath = path.join(stageDir, "compatibility-report.json");
    const manifest = readJson(manifestPath, fsModule);
    const report = readJson(reportPath, fsModule);
    if (
      manifest?.schemaVersion !== BUNDLE_SCHEMA_VERSION
      || manifest?.dataVersion !== dataVersion
      || manifest?.compatibilityStatus !== COMPATIBLE_STATUS
      || report?.schemaVersion !== BUNDLE_SCHEMA_VERSION
      || report?.dataVersion !== dataVersion
      || report?.status !== COMPATIBLE_STATUS
    ) return false;
    const names = [
      `g-data.${dataVersion}.text`,
      "flower-names.json",
      "compatibility-report.json",
    ];
    for (const name of names) {
      const filePath = path.join(stageDir, name);
      if (!isContainedRealPath(rootDir, filePath, fsModule)) return false;
      if (!matchesFileEvidence(filePath, manifest.files?.[name], fsModule)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function isContainedRealPath(rootPath, targetPath, fsModule) {
  const realRoot = fsModule.realpathSync(rootPath);
  const realTarget = fsModule.realpathSync(targetPath);
  return isContainedPath(realRoot, realTarget);
}

export function isContainedPath(rootPath, targetPath) {
  const relative = path.relative(rootPath, targetPath);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

export async function writeJsonAtomic(filePath, value, options) {
  const fileSystem = options.fileSystem || fsp;
  const retryDelaysMs = options.retryDelaysMs || DEFAULT_RENAME_RETRY_DELAYS_MS;
  const wait = options.wait || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.${crypto.randomUUID()}.tmp`;
  let renamed = false;
  await fileSystem.mkdir(path.dirname(filePath), { recursive: true });
  if (options.allowedRoot) {
    await assertRealPathWithinRoot(options.allowedRoot, path.dirname(filePath), fileSystem);
  }
  try {
    await fileSystem.writeFile(tempPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
    for (let index = 0; index < retryDelaysMs.length; index += 1) {
      if (index > 0 && retryDelaysMs[index] > 0) await wait(retryDelaysMs[index]);
      try {
        await fileSystem.rename(tempPath, filePath);
        renamed = true;
        return;
      } catch (error) {
        if (!isRetryableRenameError(error) || index === retryDelaysMs.length - 1) throw error;
      }
    }
  } finally {
    if (!renamed) await fileSystem.rm(tempPath, { force: true }).catch(() => {});
  }
}

export function activePointerPath(rootDir) {
  return path.join(rootDir, "runtime", "status", "game-data-active.json");
}

export function readJson(filePath, fsModule) {
  return JSON.parse(fsModule.readFileSync(filePath, "utf8"));
}

export function normalizeDataVersion(value, shouldThrow = true) {
  const text = typeof value === "string" ? value.trim() : "";
  if (text && DATA_VERSION_PATTERN.test(text)) return text.toLowerCase();
  if (!shouldThrow) return null;
  throw gameDataError("GAME_DATA_VERSION_INVALID", "Game data version is invalid");
}

export function dataVersionFromConfigPath(filePath) {
  return /^g-data\.([0-9a-f]+)\.text$/i.exec(path.basename(filePath))?.[1]?.toLowerCase() || null;
}

export function normalizeDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw gameDataError("GAME_DATA_DATE_INVALID", "Game data date is invalid");
  return date.toISOString();
}

export function normalizeOptionalText(value) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text && text.length <= 256 && !/[\r\n]/.test(text) ? text : null;
}

export function fileEvidence(buffer) {
  return {
    bytes: buffer.length,
    sha256: crypto.createHash("sha256").update(buffer).digest("hex"),
  };
}

export async function assertRealPathWithinRoot(rootPath, targetPath, fileSystem) {
  const [realRoot, realTarget] = await Promise.all([
    fileSystem.realpath(rootPath),
    fileSystem.realpath(targetPath),
  ]);
  if (!isContainedPath(realRoot, realTarget)) {
    throw gameDataError("GAME_DATA_PATH_OUTSIDE_ROOT", "Game data path escapes the application root");
  }
}

export function normalizeFlowerNames(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw gameDataError("GAME_DATA_FLOWER_NAMES_INVALID", "Flower names must be an object");
  }
  const entries = Object.entries(value)
    .map(([id, name]) => [String(id), String(name ?? "").trim()])
    .filter(([id, name]) => /^\d+$/.test(id) && Number(id) > 0 && name && name !== "0")
    .sort(([left], [right]) => Number(left) - Number(right));
  if (entries.length === 0) throw gameDataError("GAME_DATA_FLOWER_NAMES_INVALID", "Flower names are empty");
  return Object.fromEntries(entries);
}

export function sameFileEvidence(manifestPath, expectedManifest, fsModule) {
  try {
    const actual = readJson(manifestPath, fsModule);
    return JSON.stringify(actual?.files || {}) === JSON.stringify(expectedManifest.files || {});
  } catch {
    return false;
  }
}

export function isRetryableRenameError(error) {
  return ["EACCES", "EBUSY", "EEXIST", "EPERM"].includes(error?.code);
}

export function gameDataError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}
