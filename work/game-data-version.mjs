import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { ACTIVE_POINTER_SCHEMA_VERSION, BUNDLE_SCHEMA_VERSION, COMPATIBLE_STATUS, resolveBundle, validateStagedBundle, isContainedRealPath, isContainedPath, writeJsonAtomic, activePointerPath, readJson, normalizeDataVersion, dataVersionFromConfigPath, normalizeDate, normalizeOptionalText, fileEvidence, assertRealPathWithinRoot, normalizeFlowerNames, sameFileEvidence, gameDataError } from "./game-data-version-paths.mjs";

export function readActiveGameDataBundle(options = {}) {
  const rootDir = path.resolve(options.rootDir || process.cwd());
  const fsModule = options.fsModule || fs;
  const pointerPath = activePointerPath(rootDir);
  let pointer;
  try {
    if (!isContainedRealPath(rootDir, pointerPath, fsModule)) return null;
    pointer = readJson(pointerPath, fsModule);
  } catch {
    return null;
  }
  if (pointer?.schemaVersion !== ACTIVE_POINTER_SCHEMA_VERSION) return null;
  return resolveBundle({ rootDir, dataVersion: pointer?.activeDataVersion, fsModule });
}

export function getDefaultFlowerNamePaths(options = {}) {
  const rootDir = path.resolve(options.rootDir || process.cwd());
  const active = readActiveGameDataBundle({ ...options, rootDir });
  if (active) return [active.flowerNamesPath];
  return [
    path.join(rootDir, "work", "flower-names.json"),
    path.join(rootDir, "outputs", "flower-names.json"),
  ];
}

export function readGameDataBundle(options = {}) {
  const rootDir = path.resolve(options.rootDir || process.cwd());
  return resolveBundle({
    rootDir,
    dataVersion: options.dataVersion,
    fsModule: options.fsModule || fs,
  });
}

export function readActiveGameDataPointerSnapshot(options = {}) {
  const rootDir = path.resolve(options.rootDir || process.cwd());
  try {
    if (!isContainedRealPath(rootDir, activePointerPath(rootDir), options.fsModule || fs)) return null;
    const snapshot = readJson(activePointerPath(rootDir), options.fsModule || fs);
    return snapshot?.schemaVersion === ACTIVE_POINTER_SCHEMA_VERSION ? snapshot : null;
  } catch {
    return null;
  }
}

export async function writeActiveGameDataPointer(options = {}) {
  const rootDir = path.resolve(options.rootDir || process.cwd());
  const dataVersion = normalizeDataVersion(options.dataVersion);
  const bundle = resolveBundle({ rootDir, dataVersion, fsModule: options.fsModule || fs });
  if (!bundle) throw gameDataError("GAME_DATA_BUNDLE_INVALID", `Invalid game data bundle: ${dataVersion}`);
  const value = {
    schemaVersion: ACTIVE_POINTER_SCHEMA_VERSION,
    activeDataVersion: bundle.dataVersion,
    activeDataSourceCodeVersion: bundle.sourceCodeVersion,
    activatedAt: normalizeDate(options.now?.() || new Date()),
  };
  await writeJsonAtomic(activePointerPath(rootDir), value, { ...options, allowedRoot: rootDir });
  return readActiveGameDataBundle({ rootDir, fsModule: options.fsModule || fs });
}

export async function restoreActiveGameDataPointer(snapshot, options = {}) {
  if (!snapshot || snapshot.schemaVersion !== ACTIVE_POINTER_SCHEMA_VERSION) {
    throw gameDataError("GAME_DATA_POINTER_SNAPSHOT_INVALID", "Active data pointer snapshot is invalid");
  }
  const rootDir = path.resolve(options.rootDir || process.cwd());
  const bundle = resolveBundle({
    rootDir,
    dataVersion: snapshot.activeDataVersion,
    fsModule: options.fsModule || fs,
  });
  if (!bundle) throw gameDataError("GAME_DATA_POINTER_SNAPSHOT_INVALID", "Snapshot bundle is unavailable");
  await writeJsonAtomic(activePointerPath(rootDir), snapshot, { ...options, allowedRoot: rootDir });
  return readActiveGameDataBundle({ rootDir, fsModule: options.fsModule || fs });
}

export async function commitCompatibleGameDataBundle(options = {}) {
  const rootDir = path.resolve(options.rootDir || process.cwd());
  const dataVersion = normalizeDataVersion(options.dataVersion);
  if (options.compatibilityReport?.status !== COMPATIBLE_STATUS) {
    throw gameDataError("GAME_DATA_COMPATIBILITY_REQUIRED", "Only compatible candidates can be committed");
  }
  const sourceConfigPath = path.resolve(String(options.configPath || ""));
  const fileSystem = options.fileSystem || fsp;
  const [realRootDir, realSourceConfigPath] = await Promise.all([
    fileSystem.realpath(rootDir),
    fileSystem.realpath(sourceConfigPath),
  ]);
  if (!isContainedPath(realRootDir, realSourceConfigPath)) {
    throw gameDataError("GAME_DATA_CANDIDATE_PATH_OUTSIDE_ROOT", "Candidate config must stay inside the application root");
  }
  const flowerNames = normalizeFlowerNames(options.flowerNames);
  const versionsRoot = path.join(rootDir, "runtime", "game-data", "versions");
  const versionDir = path.join(versionsRoot, dataVersion);
  const stageDir = path.join(
    versionsRoot,
    `.stage-${dataVersion}-${process.pid}-${Date.now()}-${crypto.randomUUID()}`,
  );
  let promoted = false;
  try {
    await fileSystem.mkdir(versionsRoot, { recursive: true });
    await assertRealPathWithinRoot(rootDir, versionsRoot, fileSystem);
    await fileSystem.mkdir(stageDir, { recursive: true });
    const configFile = `g-data.${dataVersion}.text`;
    const flowerNamesFile = "flower-names.json";
    const compatibilityReportFile = "compatibility-report.json";
    await fileSystem.copyFile(sourceConfigPath, path.join(stageDir, configFile));
    await fileSystem.writeFile(
      path.join(stageDir, flowerNamesFile),
      `${JSON.stringify(flowerNames, null, 2)}\n`,
      "utf8",
    );
    const report = {
      ...options.compatibilityReport,
      schemaVersion: BUNDLE_SCHEMA_VERSION,
      dataVersion,
      status: COMPATIBLE_STATUS,
    };
    await fileSystem.writeFile(
      path.join(stageDir, compatibilityReportFile),
      `${JSON.stringify(report, null, 2)}\n`,
      "utf8",
    );
    const evidenceEntries = await Promise.all(
      [configFile, flowerNamesFile, compatibilityReportFile].map(async (name) => [
        name,
        fileEvidence(await fileSystem.readFile(path.join(stageDir, name))),
      ]),
    );
    const manifest = {
      schemaVersion: BUNDLE_SCHEMA_VERSION,
      dataVersion,
      sourceCodeVersion: normalizeOptionalText(options.sourceCodeVersion),
      configFile,
      flowerNamesFile,
      compatibilityReportFile,
      compatibilityStatus: COMPATIBLE_STATUS,
      registeredAt: normalizeDate(options.now?.() || new Date()),
      files: Object.fromEntries(evidenceEntries),
    };
    await fileSystem.writeFile(
      path.join(stageDir, "manifest.json"),
      `${JSON.stringify(manifest, null, 2)}\n`,
      "utf8",
    );
    if (!validateStagedBundle(rootDir, stageDir, dataVersion, options.fsModule || fs)) {
      throw gameDataError("GAME_DATA_BUNDLE_STAGE_INVALID", "Candidate stage failed verification");
    }
    try {
      await fileSystem.rename(stageDir, versionDir);
      promoted = true;
    } catch (error) {
      if (!["EEXIST", "ENOTEMPTY"].includes(error?.code)) throw error;
      const existing = resolveBundle({ rootDir, dataVersion, fsModule: options.fsModule || fs });
      if (!existing || !sameFileEvidence(existing.manifestPath, manifest, options.fsModule || fs)) {
        throw gameDataError("GAME_DATA_VERSION_COLLISION", `Different bundle already exists: ${dataVersion}`);
      }
      return existing;
    }
    const committed = resolveBundle({ rootDir, dataVersion, fsModule: options.fsModule || fs });
    if (!committed) throw gameDataError("GAME_DATA_BUNDLE_COMMIT_INVALID", "Committed bundle failed verification");
    return committed;
  } finally {
    if (!promoted) await fileSystem.rm(stageDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function registerCurrentGameDataBaseline(options = {}) {
  const rootDir = path.resolve(options.rootDir || process.cwd());
  const existing = readActiveGameDataBundle({ rootDir, fsModule: options.fsModule || fs });
  if (existing) return existing;

  const staticConfigPath = path.resolve(String(options.staticConfigPath || ""));
  const flowerNamesPath = path.resolve(String(options.flowerNamesPath || ""));
  const dataVersion = dataVersionFromConfigPath(staticConfigPath);
  if (!dataVersion) {
    throw gameDataError("GAME_DATA_BASELINE_INVALID", "Baseline static config filename is invalid");
  }
  const fileSystem = options.fileSystem || fsp;
  await Promise.all([fileSystem.access(staticConfigPath), fileSystem.access(flowerNamesPath)]);
  const [realRootDir, realStaticConfigPath, realFlowerNamesPath] = await Promise.all([
    fileSystem.realpath(rootDir),
    fileSystem.realpath(staticConfigPath),
    fileSystem.realpath(flowerNamesPath),
  ]);
  if (
    !isContainedPath(realRootDir, realStaticConfigPath)
    || !isContainedPath(realRootDir, realFlowerNamesPath)
  ) {
    throw gameDataError(
      "GAME_DATA_BASELINE_PATH_OUTSIDE_ROOT",
      "Baseline files must stay inside the application root",
    );
  }

  const versionsRoot = path.join(rootDir, "runtime", "game-data", "versions");
  const versionDir = path.join(versionsRoot, dataVersion);
  const stageDir = path.join(
    versionsRoot,
    `.stage-${dataVersion}-${process.pid}-${Date.now()}-${crypto.randomUUID()}`,
  );
  const registeredAt = normalizeDate(options.now?.() || new Date());
  let promoted = false;
  try {
    await fileSystem.mkdir(versionsRoot, { recursive: true });
    await assertRealPathWithinRoot(rootDir, versionsRoot, fileSystem);
    await fileSystem.mkdir(stageDir, { recursive: true });
    const configFile = `g-data.${dataVersion}.text`;
    const flowerNamesFile = "flower-names.json";
    const compatibilityReportFile = "compatibility-report.json";
    await fileSystem.copyFile(staticConfigPath, path.join(stageDir, configFile));
    await fileSystem.copyFile(flowerNamesPath, path.join(stageDir, flowerNamesFile));
    const [configBuffer, flowerNamesBuffer] = await Promise.all([
      fileSystem.readFile(path.join(stageDir, configFile)),
      fileSystem.readFile(path.join(stageDir, flowerNamesFile)),
    ]);
    const report = {
      schemaVersion: BUNDLE_SCHEMA_VERSION,
      dataVersion,
      status: COMPATIBLE_STATUS,
      basis: "registered-current-baseline",
      registeredAt,
    };
    await fileSystem.writeFile(
      path.join(stageDir, compatibilityReportFile),
      `${JSON.stringify(report, null, 2)}\n`,
      "utf8",
    );
    const reportBuffer = await fileSystem.readFile(path.join(stageDir, compatibilityReportFile));
    const manifest = {
      schemaVersion: BUNDLE_SCHEMA_VERSION,
      dataVersion,
      sourceCodeVersion: normalizeOptionalText(options.sourceCodeVersion),
      configFile,
      flowerNamesFile,
      compatibilityReportFile,
      compatibilityStatus: COMPATIBLE_STATUS,
      registeredAt,
      files: {
        [configFile]: fileEvidence(configBuffer),
        [flowerNamesFile]: fileEvidence(flowerNamesBuffer),
        [compatibilityReportFile]: fileEvidence(reportBuffer),
      },
    };
    await fileSystem.writeFile(
      path.join(stageDir, "manifest.json"),
      `${JSON.stringify(manifest, null, 2)}\n`,
      "utf8",
    );

    if (!validateStagedBundle(rootDir, stageDir, dataVersion, options.fsModule || fs)) {
      throw gameDataError("GAME_DATA_BUNDLE_STAGE_INVALID", "Baseline stage failed verification");
    }

    try {
      await fileSystem.rename(stageDir, versionDir);
      promoted = true;
    } catch (error) {
      if (!["EEXIST", "ENOTEMPTY"].includes(error?.code)) throw error;
      const existingBundle = resolveBundle({ rootDir, dataVersion, fsModule: options.fsModule || fs });
      if (!existingBundle) throw gameDataError("GAME_DATA_BASELINE_COLLISION", `Bundle already exists: ${dataVersion}`);
    }
    return await writeActiveGameDataPointer({ ...options, rootDir, dataVersion });
  } finally {
    if (!promoted) await fileSystem.rm(stageDir, { recursive: true, force: true }).catch(() => {});
  }
}
