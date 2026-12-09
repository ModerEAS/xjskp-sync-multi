import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { DEFAULT_PROFILE_SETTINGS, createProfileStore } from "../system/profile-store.mjs";
import { createProfileOperationCoordinator } from "../system/profile-operation-coordinator.mjs";
import { createRuntimeSettingsStore } from "../system/runtime-settings-store.mjs";
import {
  createProfileSettingsKernel,
  createProfileSettingsService,
} from "../system/profile-settings-service.mjs";

export const EPOCH_A = "11111111-1111-4111-8111-111111111111";
export const EPOCH_B = "22222222-2222-4222-8222-222222222222";
export const TX_A = "txn_aaaaaaaaaaaaaaaa";
export const TX_B = "txn_bbbbbbbbbbbbbbbb";

export function keyRevisions(revision = 0) {
  return Object.fromEntries(
    Object.keys(DEFAULT_PROFILE_SETTINGS).map((key) => [key, revision]),
  );
}

export function makeSnapshot(overrides = {}) {
  return {
    settings: { ...DEFAULT_PROFILE_SETTINGS },
    settingsEpoch: EPOCH_A,
    settingsRevision: 0,
    settingsKeyRevisions: keyRevisions(0),
    ...overrides,
  };
}

export async function createFixture(t, options = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "xjskp-settings-t3-service-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const accountsDir = path.join(root, "accounts");
  const runtimeDir = path.join(root, "runtime");
  await fs.mkdir(accountsDir, { recursive: true });
  const profileStore = createProfileStore({
    accountsDir,
    fs: options.profileFs || fs,
    createSettingsEpoch: options.createSettingsEpoch || (() => EPOCH_A),
    now: options.now || (() => new Date("2026-08-10T00:00:00.000Z")),
    protect: (value) => `protected:${value}`,
    unprotect: (value) => value.replace(/^protected:/, ""),
  });
  const runtimeSettingsStore = createRuntimeSettingsStore({
    runtimeDir,
    fs: options.runtimeFs || fs,
  });
  const kernel = createProfileSettingsKernel({
    profileStore,
    runtimeSettingsStore,
    inspectCanonicalSources: options.inspectCanonicalSources || (async () => ({ status: "clear" })),
  });
  const coordinator = createProfileOperationCoordinator();
  let coordinatedCalls = 0;
  const runCoordinated = options.runCoordinated || ((profileId, operation) => {
    coordinatedCalls += 1;
    return coordinator.run(profileId, operation);
  });
  const service = createProfileSettingsService({ kernel, runCoordinated });
  return {
    root,
    accountsDir,
    runtimeDir,
    profileStore,
    runtimeSettingsStore,
    kernel,
    service,
    getCoordinatedCalls: () => coordinatedCalls,
  };
}

export async function seedProfile(accountsDir, profileId = "p1", overrides = {}) {
  const record = {
    version: 1,
    id: profileId,
    label: profileId,
    createdAt: "2026-08-09T00:00:00.000Z",
    updatedAt: "2026-08-09T00:00:00.000Z",
    settings: { ...DEFAULT_PROFILE_SETTINGS },
    settingsEpoch: EPOCH_A,
    settingsRevision: 0,
    settingsKeyRevisions: keyRevisions(0),
    secrets: { CTOKEN: "protected" },
    ...overrides,
  };
  await fs.writeFile(
    path.join(accountsDir, `${profileId}.json`),
    `${JSON.stringify(record, null, 2)}\n`,
    "utf8",
  );
  return record;
}

export async function seedRuntime(runtimeDir, profileId = "p1", snapshot = makeSnapshot()) {
  const filePath = path.join(runtimeDir, "settings", `${profileId}.json`);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(
    filePath,
    `${JSON.stringify({
      ...snapshot.settings,
      _meta: {
        settingsEpoch: snapshot.settingsEpoch,
        settingsRevision: snapshot.settingsRevision,
      },
    }, null, 2)}\n`,
    "utf8",
  );
}

export async function readProfile(accountsDir, profileId = "p1") {
  return JSON.parse(await fs.readFile(path.join(accountsDir, `${profileId}.json`), "utf8"));
}

export function mutation(overrides = {}) {
  return {
    profileId: "p1",
    ifMatch: `"${EPOCH_A}:0"`,
    transactionId: TX_A,
    body: { pearlHireItemReserveCount: 77 },
    ...overrides,
  };
}
