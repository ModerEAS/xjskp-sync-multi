import crypto from "node:crypto";
import * as defaultFs from "node:fs/promises";
import path from "node:path";

import { inventoryAccountRuntimeTargets } from "./account-runtime-artifacts.mjs";

const OPERATION_VERSION = 1;
const STEP_ORDER = Object.freeze([
  "artifacts-archived",
  "profile-removed",
  "verified",
]);

export function createAccountDeleteService(options = {}) {
  const runtimeDir = path.resolve(options.runtimeDir || path.join(process.cwd(), "runtime"));
  const profileStore = options.profileStore;
  const fs = options.fs || defaultFs;
  const now = options.now || (() => new Date());
  const randomUUIDFn = options.randomUUIDFn || crypto.randomUUID;
  const afterStep = options.afterStep || (() => {});
  const operationsDir = path.join(runtimeDir, "system", "account-delete", "operations");
  const archiveRoot = path.join(runtimeDir, "system", "account-delete", "archive");

  async function plan(requestedProfileIds) {
    const requested = normalizeRequestedIds(requestedProfileIds);
    const inventory = await inventoryAccountRuntimeTargets({ runtimeDir, fs });
    const targets = requested.map((profileId) => {
      const target = inventory.targets.find((candidate) => candidate.profileId === profileId);
      if (!target?.profilePresent) {
        throw deleteError("PROFILE_NOT_FOUND", `Profile not found: ${profileId}`, {
          statusCode: 404,
        });
      }
      if (target.collision) {
        throw deleteError(
          "PROFILE_ID_CANONICAL_COLLISION",
          `Canonical profile collision: ${profileId}`,
          { statusCode: 409, collisions: inventory.collisions },
        );
      }
      return cloneTarget(target);
    });
    return { version: 1, runtimeDir, targets };
  }

  async function execute(deletePlan, executeOptions = {}) {
    assertPlan(deletePlan, runtimeDir);
    await validateQuiescent(executeOptions, deletePlan);
    const operationId = normalizeOperationId(executeOptions.operationId || randomUUIDFn());
    if (await pathExists(operationPath(operationId))) {
      throw deleteError(
        "ACCOUNT_DELETE_OPERATION_EXISTS",
        `Delete operation already exists: ${operationId}`,
      );
    }
    const operation = createOperation(operationId, deletePlan.targets);
    await writeOperation(operation);
    return runOperation(operation);
  }

  async function runOperation(operation) {
    operation.state = "in-progress";
    operation.updatedAt = now().toISOString();
    operation.lastError = null;
    await writeOperation(operation);
    try {
      for (const target of operation.targets) {
        for (const step of STEP_ORDER) {
          if (target.completedSteps.includes(step)) continue;
          if (step === "artifacts-archived") await archiveArtifacts(target, operation);
          if (step === "profile-removed") await removeProfile(target);
          if (step === "verified") await verifyTarget(target, operation);
          target.completedSteps.push(step);
          operation.updatedAt = now().toISOString();
          await writeOperation(operation);
          await afterStep({ operationId: operation.operationId, profileId: target.profileId, step });
        }
      }
      operation.state = "completed";
      operation.completedAt = now().toISOString();
      operation.updatedAt = operation.completedAt;
      operation.lastError = null;
      await writeOperation(operation);
      return summarizeOperation(operation);
    } catch (error) {
      operation.state = "incomplete";
      operation.updatedAt = now().toISOString();
      operation.lastError = {
        code: String(error?.code || "ACCOUNT_DELETE_STEP_FAILED"),
        message: String(error?.message || error).slice(0, 500),
        at: operation.updatedAt,
      };
      await writeOperation(operation).catch(() => {});
      throw deleteError(
        "ACCOUNT_DELETE_INCOMPLETE",
        `Account deletion is incomplete; resume operation ${operation.operationId}: ${error?.message || error}`,
        {
          statusCode: 503,
          operationId: operation.operationId,
          completedSteps: operation.targets.map((target) => ({
            profileId: target.profileId,
            completedSteps: [...target.completedSteps],
          })),
          cause: error,
        },
      );
    }
  }

  async function validateQuiescent(executeOptions, deletePlan) {
    if (typeof executeOptions.validateQuiescent !== "function") {
      throw deleteError(
        "ACCOUNT_DELETE_QUIESCENCE_VALIDATOR_REQUIRED",
        "Account deletion requires an explicit quiescence validator",
      );
    }
    await executeOptions.validateQuiescent(deletePlan);
  }

  async function archiveArtifacts(target, operation) {
    const archiveDir = targetArchivePath(operation.operationId, target.profileId);
    await fs.mkdir(archiveDir, { recursive: true });
    for (const artifact of target.artifacts) {
      if (artifact.kind === "profile") continue;
      const destination = path.join(
        archiveDir,
        artifact.kind,
        path.basename(artifact.path),
      );
      await movePathIdempotent(artifact.path, destination);
      if (!target.archivedKinds.includes(artifact.kind)) target.archivedKinds.push(artifact.kind);
    }
  }

  async function removeProfile(target) {
    if (!profileStore?.deleteProfile) {
      throw deleteError(
        "ACCOUNT_DELETE_NOT_SUPPORTED",
        "Profile store does not support account deletion",
      );
    }
    try {
      await profileStore.deleteProfile(target.profileId);
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
  }

  async function verifyTarget(target, operation) {
    for (const artifact of target.artifacts) {
      if (await pathExists(artifact.path)) {
        throw deleteError(
          "ACCOUNT_DELETE_VERIFY_FAILED",
          `Artifact remains after account deletion: ${artifact.relativePath}`,
        );
      }
    }
    if (!(await pathExists(targetArchivePath(operation.operationId, target.profileId)))) {
      throw deleteError(
        "ACCOUNT_DELETE_VERIFY_FAILED",
        `Archive directory missing after account deletion: ${target.profileId}`,
      );
    }
  }

  function createOperation(operationId, targets) {
    const createdAt = now().toISOString();
    return {
      version: OPERATION_VERSION,
      operationId,
      state: "planned",
      createdAt,
      updatedAt: createdAt,
      completedAt: null,
      lastError: null,
      targets: targets.map((target) => ({
        profileId: target.profileId,
        profilePresent: target.profilePresent,
        rawIds: [...target.rawIds],
        artifacts: target.artifacts.map((artifact) => ({
          kind: artifact.kind,
          path: artifact.path,
          relativePath: artifact.relativePath,
          rawProfileId: artifact.rawProfileId,
          source: artifact.source,
        })),
        completedSteps: [],
        archivedKinds: [],
      })),
    };
  }

  async function writeOperation(operation) {
    const serializable = {
      ...operation,
      targets: operation.targets.map((target) => ({
        profileId: target.profileId,
        profilePresent: target.profilePresent,
        rawIds: target.rawIds,
        artifacts: target.artifacts.map(({ path: _path, ...artifact }) => artifact),
        completedSteps: target.completedSteps,
        archivedKinds: target.archivedKinds,
      })),
    };
    await writeJsonAtomic(operationPath(operation.operationId), serializable);
  }

  function summarizeOperation(operation) {
    return {
      operationId: operation.operationId,
      state: operation.state,
      targets: operation.targets.map((target) => ({
        profileId: target.profileId,
        archivePath: targetArchivePath(operation.operationId, target.profileId),
        archivedKinds: [...target.archivedKinds],
      })),
      completedAt: operation.completedAt || null,
    };
  }

  function targetArchivePath(operationId, profileId) {
    return path.join(archiveRoot, operationId, profileId);
  }

  function operationPath(operationId) {
    return path.join(operationsDir, `${operationId}.json`);
  }

  async function writeJsonAtomic(filePath, value) {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const tempPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
    await fs.writeFile(tempPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
    try {
      await fs.rename(tempPath, filePath);
    } finally {
      await fs.rm(tempPath, { force: true }).catch(() => {});
    }
  }

  async function movePathIdempotent(source, destination) {
    const sourceExists = await pathExists(source);
    const destinationExists = await pathExists(destination);
    if (!sourceExists && destinationExists) return;
    if (!sourceExists) return;
    if (destinationExists) {
      throw deleteError(
        "ACCOUNT_DELETE_ARCHIVE_COLLISION",
        `Archive destination already exists: ${destination}`,
      );
    }
    await fs.mkdir(path.dirname(destination), { recursive: true });
    await fs.rename(source, destination);
  }

  async function pathExists(filePath) {
    try {
      await fs.access(filePath);
      return true;
    } catch (error) {
      if (error?.code === "ENOENT") return false;
      throw error;
    }
  }

  return {
    plan,
    execute,
    operationsDir,
    archiveRoot,
  };
}

function normalizeRequestedIds(requestedProfileIds) {
  const raw = Array.isArray(requestedProfileIds)
    ? requestedProfileIds
    : [requestedProfileIds];
  return [...new Set(raw.map(canonicalizeRequestedId))];
}

function canonicalizeRequestedId(value) {
  const id = String(value || "").trim();
  if (!id || !/^[a-z0-9_-]+$/.test(id)) {
    throw deleteError("INVALID_PROFILE_ID", `Invalid canonical profileId: ${id || "<empty>"}`);
  }
  return id;
}

function normalizeOperationId(value) {
  const operationId = String(value || "").trim();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(operationId)) {
    throw deleteError("INVALID_ACCOUNT_DELETE_OPERATION_ID", "Invalid account delete operationId");
  }
  return operationId;
}

function assertPlan(deletePlan, runtimeDir) {
  if (
    !deletePlan
    || deletePlan.version !== 1
    || path.resolve(deletePlan.runtimeDir) !== runtimeDir
    || !Array.isArray(deletePlan.targets)
  ) {
    throw deleteError("ACCOUNT_DELETE_PLAN_INVALID", "Invalid account delete plan");
  }
}

function cloneTarget(target) {
  return {
    profileId: target.profileId,
    profilePresent: target.profilePresent,
    rawIds: [...target.rawIds],
    collision: Boolean(target.collision),
    archivedKinds: [],
    artifacts: target.artifacts.map((artifact) => ({ ...artifact })),
  };
}

function deleteError(code, message, details = {}) {
  const error = new Error(message);
  error.code = code;
  Object.assign(error, details);
  return error;
}
