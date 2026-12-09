import crypto from "node:crypto";
import path from "node:path";

export const OPERATION_VERSION = 1;
export const STEP_ORDER = Object.freeze([
  "desired-stopped",
  "control-cleared",
  "status-archived",
  "logs-archived",
  "credentials-cleared",
  "verified",
]);


export function profileInvariantDigest(record) {
  const invariant = {
    id: record.id,
    label: record.label,
    createdAt: record.createdAt,
    settings: record.settings,
    settingsEpoch: propertyState(record, "settingsEpoch"),
    settingsRevision: propertyState(record, "settingsRevision"),
    settingsKeyRevisions: propertyState(record, "settingsKeyRevisions"),
  };
  return crypto.createHash("sha256").update(JSON.stringify(invariant), "utf8").digest("hex");
}

export function propertyState(value, key) {
  return Object.hasOwn(value, key) ? { present: true, value: value[key] } : { present: false };
}

export function summarizeOperation(operation) {
  return {
    operationId: operation.operationId,
    state: operation.state,
    targets: operation.targets.map((target) => ({
      profileId: target.profileId,
      profilePresent: target.profilePresent,
      completedSteps: [...target.completedSteps],
    })),
    completedAt: operation.completedAt || null,
  };
}

export function cloneTarget(target) {
  return {
    profileId: target.profileId,
    profilePresent: target.profilePresent,
    rawIds: [...target.rawIds],
    collision: target.collision,
    artifacts: target.artifacts.map((artifact) => ({ ...artifact })),
  };
}

export function canonicalizeRequestedId(value) {
  const id = String(value || "").trim();
  if (!id || !/^[a-z0-9_-]+$/.test(id)) {
    throw resetError("INVALID_PROFILE_ID", `Invalid canonical profileId: ${id || "<empty>"}`);
  }
  return id;
}

export function normalizeOperationId(value) {
  const operationId = String(value || "").trim();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(operationId)) {
    throw resetError("INVALID_ACCOUNT_RESET_OPERATION_ID", "Invalid account reset operationId");
  }
  return operationId;
}

export function assertPlan(plan, runtimeDir) {
  if (!plan || plan.version !== 1 || path.resolve(plan.runtimeDir) !== runtimeDir || !Array.isArray(plan.targets)) {
    throw resetError("ACCOUNT_RESET_PLAN_INVALID", "Invalid account reset plan");
  }
}

export function resetError(code, message, details = {}) {
  const error = new Error(message);
  error.code = code;
  Object.assign(error, details);
  return error;
}
