import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { createDesiredRunStore } from "../system/automation-recovery.mjs";
import { createProfileCanonicalMigration } from "../system/profile-canonical-migration.mjs";
import { DEFAULT_PROFILE_SETTINGS } from "../system/profile-store.mjs";
import { createRuntimeSettingsStore } from "../system/runtime-settings-store.mjs";

export const EPOCH_A = "11111111-1111-4111-8111-111111111111";
export const EPOCH_B = "22222222-2222-4222-8222-222222222222";

export async function createFixture(t, options = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), "xjskp-t4-canonical-"));
  const runtimeDir = path.join(root, "runtime");
  const runtime = createRuntimeSettingsStore({ runtimeDir });
  let clock = 0;
  const desired = createDesiredRunStore({
    runtimeDir,
    now: options.now || (() => new Date(Date.UTC(2026, 7, 10, 0, 0, clock++))),
  });
  const backupDir = path.join(runtimeDir, "system", "canonical-migration-backups");
  const migration = createProfileCanonicalMigration({
    runtimeSettingsStore: runtime,
    desiredRunStore: desired,
    runtimeDir,
    backupDir,
    isAliasActive: options.isAliasActive || (async () => false),
    beforeMigrationStep: options.beforeMigrationStep,
    onMigrationStep: options.onMigrationStep,
  });
  t.after(() => rm(root, { recursive: true, force: true }));
  return { root, runtimeDir, runtime, desired, migration, backupDir };
}

export function runtimeSnapshot(options = {}) {
  return {
    ...DEFAULT_PROFILE_SETTINGS,
    _meta: {
      settingsEpoch: options.epoch || EPOCH_A,
      settingsRevision: options.revision ?? 1,
    },
  };
}

export function desiredRecord(profileId, options = {}) {
  return {
    version: 1,
    profileId,
    mode: "loop",
    desiredState: options.desiredState || "running",
    restartAttempt: options.restartAttempt ?? 0,
    recoveryStatus: options.recoveryStatus || "scheduled",
    nextRetryAt: options.nextRetryAt ?? null,
    lastReason: options.lastReason ?? "network",
    updatedAt: options.updatedAt || "2026-08-10T00:00:00.000Z",
    ...(Object.hasOwn(options, "settingsEpoch")
      ? { settingsEpoch: options.settingsEpoch }
      : {}),
  };
}

export async function writeRuntimeSource(fixture, sourceId, value, spaces = 2) {
  const filePath = fixture.runtime.settingsPath(sourceId);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(value, null, spaces)}\n`, "utf8");
}

export async function writeDesiredSource(fixture, sourceId, value, spaces = 2) {
  await mkdir(fixture.desired.dir, { recursive: true });
  await writeFile(fixture.desired.filePath(sourceId), `${JSON.stringify(value, null, spaces)}\n`, "utf8");
}

export async function readJson(filePath) {
  return JSON.parse(await readFile(filePath, "utf8"));
}

export async function exactEntryExists(directory, name) {
  try {
    return (await readdir(directory)).includes(name);
  } catch (error) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }
}

export async function listFilesRecursive(root, relative = "") {
  let entries;
  try {
    entries = await readdir(path.join(root, relative), { withFileTypes: true });
  } catch (error) {
    if (error?.code === "ENOENT") return [];
    throw error;
  }
  const files = [];
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    const next = path.join(relative, entry.name);
    if (entry.isDirectory()) files.push(...await listFilesRecursive(root, next));
    else files.push(next);
  }
  return files;
}

export async function fixtureTree(root) {
  const files = await listFilesRecursive(root);
  return await Promise.all(files.map(async (name) => [
    name,
    await readFile(path.join(root, name), "utf8"),
  ]));
}
