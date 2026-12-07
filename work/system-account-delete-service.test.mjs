import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";

import { createAccountDeleteService } from "./system/account-delete-service.mjs";
import { createProfileStore } from "./system/profile-store.mjs";

test("account delete archives runtime artifacts and removes the profile record", async () => {
  const fixture = await createDeleteFixture("complete");
  try {
    const plan = await fixture.service.plan(["main"]);
    const result = await fixture.service.execute(plan, {
      operationId: "delete-complete",
      validateQuiescent: async () => {},
    });

    assert.equal(result.state, "completed");
    assert.equal(result.operationId, "delete-complete");
    assert.equal(result.targets.length, 1);
    assert.equal(result.targets[0].profileId, "main");
    assert.deepEqual(
      [...result.targets[0].archivedKinds].sort(),
      [
        "active-task",
        "desired-run",
        "experience-guard",
        "last-exit",
        "logs",
        "runtime-settings",
        "status",
        "waterwheel-bucket",
      ],
    );
    assert.equal(result.targets[0].archivePath, fixture.archiveDir("delete-complete", "main"));

    await assert.rejects(access(path.join(fixture.runtimeDir, "accounts", "main.json")), /ENOENT/);
    for (const relative of [
      "settings/main.json",
      "system/desired-runs/main.json",
      "system/active-tasks/main.json",
      "status/main",
      "logs/main",
    ]) {
      await assert.rejects(access(path.join(fixture.runtimeDir, ...relative.split("/"))), /ENOENT/);
    }

    await access(path.join(fixture.archiveDir("delete-complete", "main"), "status", "main", "garden-status.json"));
    await access(path.join(fixture.archiveDir("delete-complete", "main"), "logs", "main", "auto.log"));
    await access(path.join(fixture.archiveDir("delete-complete", "main"), "desired-run", "main.json"));
    await assert.rejects(access(path.join(fixture.archiveDir("delete-complete", "main"), "profile")), /ENOENT/);

    const journal = JSON.parse(await readFile(
      path.join(fixture.runtimeDir, "system", "account-delete", "operations", "delete-complete.json"),
      "utf8",
    ));
    assert.equal(journal.version, 1);
    assert.equal(journal.operationId, "delete-complete");
    assert.equal(journal.state, "completed");
    assert.equal(journal.lastError, null);
    assert.deepEqual(journal.targets[0].completedSteps, [
      "artifacts-archived",
      "profile-removed",
      "verified",
    ]);
    assert.equal(JSON.stringify(journal).includes(fixture.rootDir), false);
  } finally {
    await fixture.cleanup();
  }
});

test("account delete plan rejects a profile without an account record", async () => {
  const fixture = await createDeleteFixture("not-found");
  try {
    await assert.rejects(fixture.service.plan(["missing"]), (error) => (
      error?.code === "PROFILE_NOT_FOUND" && error.statusCode === 404
    ));
    await writeJson(path.join(fixture.runtimeDir, "system", "desired-runs", "orphan.json"), {
      profileId: "orphan",
      desiredState: "stopped",
    });
    await assert.rejects(fixture.service.plan(["orphan"]), (error) => (
      error?.code === "PROFILE_NOT_FOUND" && error.statusCode === 404
    ));
  } finally {
    await fixture.cleanup();
  }
});

test("account delete refuses writes when the caller omits quiescence validation", async () => {
  const fixture = await createDeleteFixture("validator-required");
  try {
    const before = await readFile(fixture.accountPath, "utf8");
    await assert.rejects(
      fixture.service.execute(await fixture.service.plan(["main"]), {
        operationId: "delete-no-validator",
      }),
      { code: "ACCOUNT_DELETE_QUIESCENCE_VALIDATOR_REQUIRED" },
    );
    assert.equal(await readFile(fixture.accountPath, "utf8"), before);
    await assert.rejects(access(path.join(
      fixture.runtimeDir,
      "system",
      "account-delete",
      "operations",
      "delete-no-validator.json",
    )), /ENOENT/);
  } finally {
    await fixture.cleanup();
  }
});

test("account delete preserves state when quiescence validation rejects", async () => {
  const fixture = await createDeleteFixture("active-run");
  try {
    const active = new Error("profile is running");
    active.code = "PROFILE_DELETE_REQUIRES_STOP";
    await assert.rejects(
      fixture.service.execute(await fixture.service.plan(["main"]), {
        operationId: "delete-active",
        validateQuiescent: async () => {
          throw active;
        },
      }),
      { code: "PROFILE_DELETE_REQUIRES_STOP" },
    );
    await access(fixture.accountPath);
    await access(path.join(fixture.runtimeDir, "status", "main", "garden-status.json"));
    await assert.rejects(access(path.join(
      fixture.runtimeDir,
      "system",
      "account-delete",
      "operations",
      "delete-active.json",
    )), /ENOENT/);
  } finally {
    await fixture.cleanup();
  }
});

test("account delete marks the operation incomplete when a step fails", async () => {
  const fixture = await createDeleteFixture("incomplete", {
    afterStep({ step }) {
      if (step === "artifacts-archived") throw new Error("controlled delete crash");
    },
  });
  try {
    await assert.rejects(
      fixture.service.execute(await fixture.service.plan(["main"]), {
        operationId: "delete-incomplete",
        validateQuiescent: async () => {},
      }),
      (error) => (
        error?.code === "ACCOUNT_DELETE_INCOMPLETE"
        && error.statusCode === 503
        && error.operationId === "delete-incomplete"
      ),
    );
    await access(fixture.accountPath);
    const journal = JSON.parse(await readFile(
      path.join(fixture.runtimeDir, "system", "account-delete", "operations", "delete-incomplete.json"),
      "utf8",
    ));
    assert.equal(journal.state, "incomplete");
    assert.equal(journal.lastError.code, "ACCOUNT_DELETE_STEP_FAILED");
    assert.deepEqual(journal.targets[0].completedSteps, ["artifacts-archived"]);
  } finally {
    await fixture.cleanup();
  }
});

test("deleteProfile removes the account file exactly once", async () => {
  const fixture = await createDeleteFixture("store-delete");
  try {
    const summary = await fixture.profileStore.deleteProfile("main");
    assert.equal(summary.id, "main");
    assert.equal(summary.label, "Main");
    await assert.rejects(access(fixture.accountPath), /ENOENT/);
    await assert.rejects(
      fixture.profileStore.deleteProfile("main"),
      (error) => error?.code === "ENOENT",
    );
    assert.deepEqual(await fixture.profileStore.listProfiles(), []);
  } finally {
    await fixture.cleanup();
  }
});

async function createDeleteFixture(name, options = {}) {
  const rootDir = await mkdtemp(path.join(tmpdir(), `xjskp-account-delete-${name}-`));
  const runtimeDir = path.join(rootDir, "runtime");
  const profileStore = createProfileStore({
    accountsDir: path.join(runtimeDir, "accounts"),
    protect: (value) => `p:${value}`,
    unprotect: (value) => value.slice(2),
  });
  await profileStore.importProfile({
    id: "main",
    label: "Main",
    credentials: {
      CTOKEN: "ct-secret",
      PC_USER_ID: "main",
      PC_TOKEN: "pc-secret",
      BABI_TOKEN: "babi-secret",
      OPEN_ID: "open-secret",
    },
  });
  const accountPath = path.join(runtimeDir, "accounts", "main.json");
  await writeJson(path.join(runtimeDir, "settings", "main.json"), { autoSubmitCyclicStoryOrders: true });
  await writeJson(path.join(runtimeDir, "system", "desired-runs", "main.json"), {
    version: 1,
    profileId: "main",
    desiredState: "stopped",
  });
  await writeJson(path.join(runtimeDir, "system", "experience-guards", "main.json"), {
    profileId: "main",
    thresholdPercent: 10,
  });
  await writeJson(path.join(runtimeDir, "system", "waterwheel-buckets", "main.json"), {
    profileId: "main",
    claimed: 1,
  });
  await writeJson(path.join(runtimeDir, "system", "active-tasks", "main.json"), {
    profileId: "main",
    pid: 1234,
  });
  await writeJson(path.join(runtimeDir, "system", "last-task-exits", "main.json"), {
    profileId: "main",
    reason: "done",
  });
  await writeJson(path.join(runtimeDir, "status", "main", "garden-status.json"), { ok: true });
  await writeText(path.join(runtimeDir, "logs", "main", "auto.log"), "log\n");
  const service = createAccountDeleteService({
    runtimeDir,
    profileStore,
    afterStep: options.afterStep,
  });
  return {
    rootDir,
    runtimeDir,
    accountPath,
    profileStore,
    service,
    archiveDir(operationId, profileId) {
      return path.join(
        runtimeDir,
        "system",
        "account-delete",
        "archive",
        operationId,
        profileId,
      );
    },
    cleanup: () => rm(rootDir, { recursive: true, force: true }),
  };
}

async function writeJson(filePath, value) {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

async function writeText(filePath, value) {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, value, "utf8");
}
