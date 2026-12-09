import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { EXPERIENCE_GUARD_REARM_VERSION, EXPERIENCE_GUARD_SETTLEMENT_RECOVERY_VERSION, SETTLEMENT_RECOVERY_MODE_FINGERPRINT, SETTLEMENT_RECOVERY_MODE_LEGACY_UNVERIFIED, clone, timestamp, normalizeProfileId, normalizeSettlementOperatorReason } from "./experience-guard-common.mjs";
import { atomicWriteJson, resolveExperienceGuardRearmPath, resolveExperienceGuardSettlementRecoveryPath } from "./experience-guard-paths.mjs";
import { validateState } from "./experience-guard-validation.mjs";
export { EXPERIENCE_GUARD_MODES, DEFAULT_EXPERIENCE_GUARD_MODE, DEFAULT_EXPERIENCE_GUARD_MAX_AUTO_FOLLOW_LEVEL_JUMP, DEFAULT_EXPERIENCE_GUARD_MAX_AUTO_FOLLOW_EXP_MULTIPLIER, isValidExperienceGuardMode, normalizeExperienceGuardMode } from "./experience-guard-common.mjs";
export { resolveExperienceGuardStatePath } from "./experience-guard-paths.mjs";
export { resolveExperienceGuardRearmPath, resolveExperienceGuardSettlementRecoveryPath };
export { createPersistentExperienceLevelGuard } from "./experience-guard-state-machine.mjs";

export function createExperienceGuardRearmRequest({
  profileId: rawProfileId,
  statePath,
  rearmPath,
  expectedStateRevision,
  confirmed = false,
  requestId = crypto.randomUUID(),
  nowFn = Date.now,
  fileSystem = fs,
} = {}) {
  const profileId = normalizeProfileId(rawProfileId);
  if (confirmed !== true) {
    const error = new Error("Explicit experience guard rearm confirmation is required");
    error.code = "EXPERIENCE_GUARD_REARM_CONFIRMATION_REQUIRED";
    throw error;
  }
  const resolvedStatePath = path.resolve(String(statePath));
  const resolvedRearmPath = resolveExperienceGuardRearmPath({
    rearmPath,
    statePath: resolvedStatePath,
    profileId,
  });
  const settlementPendingPath = `${resolvedStatePath}.settlement-pending.json`;
  if (fileSystem.existsSync(settlementPendingPath)) {
    const error = new Error("An unresolved protected settlement requires its dedicated recovery flow");
    error.code = "EXPERIENCE_GUARD_SETTLEMENT_RECOVERY_REQUIRED";
    throw error;
  }
  let state;
  try {
    state = JSON.parse(fileSystem.readFileSync(resolvedStatePath, "utf8"));
  } catch (error) {
    const out = new Error("Experience guard must have a valid authoritative state before rearm");
    out.code = "EXPERIENCE_GUARD_REARM_STATE_REQUIRED";
    out.cause = error;
    throw out;
  }
  if (!validateState(state, profileId) || state.invalid) {
    const error = new Error("Experience guard state is invalid and cannot be rearmed without authority");
    error.code = "EXPERIENCE_GUARD_REARM_STATE_INVALID";
    throw error;
  }
  const expectedRevision = Number(expectedStateRevision);
  if (!Number.isInteger(expectedRevision) || expectedRevision !== state.stateRevision) {
    const error = new Error("Experience guard state revision changed; refresh before rearming");
    error.code = "EXPERIENCE_GUARD_REARM_REVISION_CONFLICT";
    error.currentStateRevision = state.stateRevision;
    throw error;
  }
  if (fileSystem.existsSync(resolvedRearmPath)) {
    const error = new Error("An experience guard rearm request is already pending");
    error.code = "EXPERIENCE_GUARD_REARM_ALREADY_PENDING";
    throw error;
  }
  const requestedAt = timestamp(nowFn);
  const request = {
    version: EXPERIENCE_GUARD_REARM_VERSION,
    profileId,
    requestId: String(requestId),
    expectedStateRevision: expectedRevision,
    expectedRearmCount: Math.max(0, Number(state.rearmCount) || 0),
    confirmed: true,
    requestedAt,
  };
  atomicWriteJson(fileSystem, resolvedRearmPath, request, nowFn);
  return clone(request);
}

export function createExperienceGuardSettlementRecoveryRequest({
  profileId: rawProfileId,
  statePath,
  recoveryPath,
  pendingRequestId,
  expectedStateRevision,
  confirmed = false,
  legacyUnverified = false,
  operatorReason = null,
  requestId = crypto.randomUUID(),
  nowFn = Date.now,
  fileSystem = fs,
} = {}) {
  const profileId = normalizeProfileId(rawProfileId);
  if (confirmed !== true) {
    const error = new Error("Explicit protected settlement recovery confirmation is required");
    error.code = "EXPERIENCE_GUARD_SETTLEMENT_RECOVERY_CONFIRMATION_REQUIRED";
    throw error;
  }
  const recoveryMode = legacyUnverified === true
    ? SETTLEMENT_RECOVERY_MODE_LEGACY_UNVERIFIED
    : SETTLEMENT_RECOVERY_MODE_FINGERPRINT;
  const normalizedOperatorReason = normalizeSettlementOperatorReason(operatorReason);
  if (recoveryMode === SETTLEMENT_RECOVERY_MODE_LEGACY_UNVERIFIED && !normalizedOperatorReason) {
    const error = new Error("Legacy settlement recovery requires an explicit operator reason");
    error.code = "EXPERIENCE_GUARD_SETTLEMENT_LEGACY_OPERATOR_REASON_REQUIRED";
    throw error;
  }
  const resolvedStatePath = path.resolve(String(statePath));
  const resolvedRecoveryPath = resolveExperienceGuardSettlementRecoveryPath({
    recoveryPath,
    statePath: resolvedStatePath,
    profileId,
  });
  const settlementPendingPath = `${resolvedStatePath}.settlement-pending.json`;
  let state;
  try {
    state = JSON.parse(fileSystem.readFileSync(resolvedStatePath, "utf8"));
  } catch (error) {
    const out = new Error("Experience guard must have a valid state before settlement recovery");
    out.code = "EXPERIENCE_GUARD_SETTLEMENT_RECOVERY_STATE_REQUIRED";
    out.cause = error;
    throw out;
  }
  if (
    !validateState(state, profileId)
    || (
      state.invalid === true
      && state.invalidReason !== "experience-guard-settlement-unresolved"
    )
  ) {
    const error = new Error("Experience guard state is not recoverable as a protected settlement");
    error.code = "EXPERIENCE_GUARD_SETTLEMENT_RECOVERY_STATE_INVALID";
    throw error;
  }
  let pending;
  try {
    pending = JSON.parse(fileSystem.readFileSync(settlementPendingPath, "utf8"));
  } catch (error) {
    const out = new Error("A matching unresolved protected settlement is required");
    out.code = "EXPERIENCE_GUARD_SETTLEMENT_RECOVERY_PENDING_REQUIRED";
    out.cause = error;
    throw out;
  }
  const normalizedPendingRequestId = String(pendingRequestId || "").trim();
  if (
    !pending
    || typeof pending !== "object"
    || Array.isArray(pending)
    || String(pending.profileId) !== profileId
    || typeof pending.requestId !== "string"
    || pending.requestId !== normalizedPendingRequestId
  ) {
    const error = new Error("Settlement recovery must name the current account settlement");
    error.code = "EXPERIENCE_GUARD_SETTLEMENT_RECOVERY_PENDING_MISMATCH";
    throw error;
  }
  const expectedRevision = Number(expectedStateRevision);
  if (!Number.isInteger(expectedRevision) || expectedRevision !== state.stateRevision) {
    const error = new Error("Experience guard state revision changed; refresh before settlement recovery");
    error.code = "EXPERIENCE_GUARD_SETTLEMENT_RECOVERY_REVISION_CONFLICT";
    error.currentStateRevision = state.stateRevision;
    throw error;
  }
  if (fileSystem.existsSync(resolvedRecoveryPath)) {
    const error = new Error("A settlement recovery request is already pending");
    error.code = "EXPERIENCE_GUARD_SETTLEMENT_RECOVERY_ALREADY_PENDING";
    throw error;
  }
  const requestedAt = timestamp(nowFn);
  const request = {
    version: EXPERIENCE_GUARD_SETTLEMENT_RECOVERY_VERSION,
    profileId,
    requestId: String(requestId),
    pendingRequestId: normalizedPendingRequestId,
    expectedStateRevision: expectedRevision,
    confirmed: true,
    recoveryMode,
    operatorReason: recoveryMode === SETTLEMENT_RECOVERY_MODE_LEGACY_UNVERIFIED
      ? normalizedOperatorReason
      : null,
    requestedAt,
  };
  atomicWriteJson(fileSystem, resolvedRecoveryPath, request, nowFn);
  return clone(request);
}

