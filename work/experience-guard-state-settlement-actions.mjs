// 经验等级布防状态机 —— 受保护动作结算。
// 职责：发请求前落盘意向、请求后确认/取消/标记未知、外部权威结算与结算恢复。
// 依赖持久化层（store），本身不直接解析路径规则。
import {
  EXPERIENCE_GUARD_STATE_VERSION,
  SETTLEMENT_RECOVERY_MODE_LEGACY_UNVERIFIED,
  clone,
  timestamp,
  normalizeSettlementRecoveryMode,
  normalizeSettlementOperatorReason,
} from "./experience-guard-common.mjs";
import {
  atomicWriteJson,
} from "./experience-guard-paths.mjs";
import { invalidState } from "./experience-guard-validation.mjs";

export function createExperienceGuardSettlementActions({ ctx, store }) {
  const {
    profileId,
    nowFn,
    fileSystem,
    settlementPendingPath,
    settlementRecoveryPath,
  } = ctx;
  const {
    readDisk,
    writeState,
    readPendingSettlement,
    readPendingSettlementRecovery,
    writePendingSettlement,
  } = store;

  const beginProtectedAction = ({
    requestId,
    iface = null,
    actionArgs = null,
    actionEvidence = null,
  } = {}) => {
    const normalizedRequestId = String(requestId || "").trim();
    if (!normalizedRequestId) {
      throw new TypeError("Protected action requestId is required");
    }
    readDisk();
    if (ctx.state?.invalid) {
      const error = new Error(ctx.state.invalidReason || "Experience guard state is invalid");
      error.code = ctx.state.invalidReason || "EXPERIENCE_GUARD_STATE_INVALID";
      error.experienceGuardState = clone(ctx.state);
      throw error;
    }
    if (!settlementPendingPath) return null;
    if (fileSystem.existsSync(settlementPendingPath)) {
      ctx.state = invalidState(
        profileId,
        "experience-guard-settlement-unresolved",
        nowFn,
        ctx.state,
      );
      const error = new Error("A protected action settlement is already unresolved");
      error.code = "EXPERIENCE_GUARD_SETTLEMENT_UNRESOLVED";
      error.experienceGuardState = clone(ctx.state);
      throw error;
    }
    try {
      atomicWriteJson(fileSystem, settlementPendingPath, {
        version: 1,
        profileId,
        requestId: normalizedRequestId,
        iface: iface == null ? null : String(iface),
        actionArgs: actionArgs == null ? null : clone(actionArgs),
        actionEvidence: actionEvidence == null ? null : clone(actionEvidence),
        status: "in-flight",
        stateRevision: ctx.state?.stateRevision ?? null,
        startedAt: timestamp(nowFn),
      }, nowFn);
      ctx.ownedSettlementRequestId = normalizedRequestId;
      return normalizedRequestId;
    } catch (error) {
      ctx.state = invalidState(
        profileId,
        `experience-guard-settlement-intent-write-failed:${error?.code || error?.message || "unknown"}`,
        nowFn,
        ctx.state,
      );
      const out = new Error("Cannot persist protected action settlement intent");
      out.code = "EXPERIENCE_GUARD_SETTLEMENT_INTENT_WRITE_FAILED";
      out.cause = error;
      out.experienceGuardState = clone(ctx.state);
      throw out;
    }
  };

  const completeProtectedAction = ({ requestId } = {}) => {
    if (!settlementPendingPath) return;
    const normalizedRequestId = String(requestId || "").trim();
    if (ctx.ownedSettlementRequestId !== normalizedRequestId) {
      const error = new Error("Protected action settlement ownership changed");
      error.code = "EXPERIENCE_GUARD_SETTLEMENT_OWNERSHIP_MISMATCH";
      throw error;
    }
    if (ctx.state?.invalid) {
      ctx.ownedSettlementRequestId = null;
      const error = new Error(ctx.state.invalidReason || "Experience guard state is invalid");
      error.code = ctx.state.invalidReason || "EXPERIENCE_GUARD_STATE_INVALID";
      error.experienceGuardState = clone(ctx.state);
      throw error;
    }
    try {
      fileSystem.rmSync(settlementPendingPath, { force: true });
      ctx.ownedSettlementRequestId = null;
    } catch (error) {
      ctx.ownedSettlementRequestId = null;
      ctx.state = invalidState(
        profileId,
        `experience-guard-settlement-intent-clear-failed:${error?.code || error?.message || "unknown"}`,
        nowFn,
        ctx.state,
      );
      const out = new Error("Cannot clear protected action settlement intent");
      out.code = "EXPERIENCE_GUARD_SETTLEMENT_INTENT_CLEAR_FAILED";
      out.cause = error;
      out.experienceGuardState = clone(ctx.state);
      throw out;
    }
  };

  const cancelProtectedActionBeforeSend = ({
    requestId,
    reason = "user-stopped-before-send",
    message = "用户停止",
  } = {}) => {
    if (!settlementPendingPath) return null;
    const normalizedRequestId = String(requestId || "").trim();
    const pending = readPendingSettlement();
    if (
      !pending
      || pending.invalid
      || pending.requestId !== normalizedRequestId
      || pending.status !== "in-flight"
    ) {
      const error = new Error("Only an in-flight protected action can be cancelled before send");
      error.code = "EXPERIENCE_GUARD_SETTLEMENT_CANCEL_BEFORE_SEND_MISMATCH";
      throw error;
    }
    readDisk();
    const cancelledAt = timestamp(nowFn);
    const next = {
      ...(ctx.state || {}),
      version: EXPERIENCE_GUARD_STATE_VERSION,
      profileId,
      stateRevision: Math.max(1, Number(ctx.state?.stateRevision) || 1) + 1,
      invalid: false,
      invalidReason: null,
      settlementResolution: {
        requestId: normalizedRequestId,
        outcome: "cancelled-before-send",
        source: "operator-stop-before-send",
        reason: String(reason || "user-stopped-before-send"),
        message: String(message || "用户停止"),
        resolvedAt: cancelledAt,
      },
      updatedAt: cancelledAt,
    };
    ctx.writeFailure = null;
    writeState(next);
    if (ctx.state?.invalid) {
      const error = new Error("Cannot persist protected action pre-send cancellation");
      error.code = "EXPERIENCE_GUARD_SETTLEMENT_CANCEL_WRITE_FAILED";
      error.experienceGuardState = clone(ctx.state);
      throw error;
    }
    try {
      fileSystem.rmSync(settlementPendingPath, { force: true });
      ctx.ownedSettlementRequestId = null;
    } catch (error) {
      ctx.state = invalidState(
        profileId,
        `experience-guard-settlement-intent-clear-failed:${error?.code || error?.message || "unknown"}`,
        nowFn,
        ctx.state,
      );
      const out = new Error("Cannot clear protected action after pre-send cancellation");
      out.code = "EXPERIENCE_GUARD_SETTLEMENT_CANCEL_CLEAR_FAILED";
      out.cause = error;
      out.experienceGuardState = clone(ctx.state);
      throw out;
    }
    return clone(ctx.state);
  };

  const markProtectedActionUncertain = ({
    requestId,
    category = "settlement-unknown",
    reason = "settlement-unknown",
    message = null,
    phase = "request-in-flight",
  } = {}) => {
    if (!settlementPendingPath) return null;
    const normalizedRequestId = String(requestId || "").trim();
    const pending = readPendingSettlement();
    if (!pending || pending.invalid || pending.requestId !== normalizedRequestId) {
      ctx.state = invalidState(
        profileId,
        "experience-guard-settlement-unresolved",
        nowFn,
        ctx.state,
      );
      return null;
    }
    const nextPending = {
      ...pending,
      status: "unknown",
      failureCategory: String(category || "settlement-unknown"),
      failureReason: String(reason || "settlement-unknown"),
      failureMessage: message == null ? null : String(message),
      failurePhase: String(phase || "request-in-flight"),
      uncertainAt: timestamp(nowFn),
    };
    try {
      writePendingSettlement(nextPending);
      if (ctx.ownedSettlementRequestId === normalizedRequestId) {
        ctx.ownedSettlementRequestId = null;
      }
    } catch (error) {
      ctx.state = invalidState(
        profileId,
        `experience-guard-settlement-uncertain-write-failed:${error?.code || error?.message || "unknown"}`,
        nowFn,
        ctx.state,
      );
      const out = new Error("Cannot persist protected action uncertainty");
      out.code = "EXPERIENCE_GUARD_SETTLEMENT_UNCERTAIN_WRITE_FAILED";
      out.cause = error;
      out.experienceGuardState = clone(ctx.state);
      throw out;
    }
    ctx.state = invalidState(
      profileId,
      "experience-guard-settlement-unresolved",
      nowFn,
      ctx.state,
    );
    return clone(nextPending);
  };

  const recordProtectedActionCheck = ({
    requestId,
    source = "authority-check",
    reason = null,
  } = {}) => {
    if (!settlementPendingPath) return null;
    const pending = readPendingSettlement();
    const normalizedRequestId = String(requestId || "").trim();
    if (!pending || pending.invalid || pending.requestId !== normalizedRequestId) return null;
    const nextPending = {
      ...pending,
      lastCheckedAt: timestamp(nowFn),
      lastCheckSource: String(source || "authority-check"),
      lastCheckReason: reason == null ? null : String(reason),
      checkCount: Math.max(0, Number(pending.checkCount) || 0) + 1,
    };
    try {
      writePendingSettlement(nextPending);
    } catch (error) {
      ctx.state = invalidState(
        profileId,
        `experience-guard-settlement-check-write-failed:${error?.code || error?.message || "unknown"}`,
        nowFn,
        ctx.state,
      );
      throw error;
    }
    ctx.state = invalidState(profileId, "experience-guard-settlement-unresolved", nowFn, ctx.state);
    return clone(nextPending);
  };

  const resolveProtectedAction = ({
    requestId,
    outcome,
    source = "explicit-authority",
    reason = null,
    recoveryRequestId = null,
  } = {}) => {
    if (!settlementPendingPath) return null;
    if (!(["confirmed", "rejected"].includes(String(outcome)))) {
      const error = new Error("An explicit settlement outcome is required before clearing a protected action");
      error.code = "EXPERIENCE_GUARD_SETTLEMENT_OUTCOME_REQUIRED";
      throw error;
    }
    const normalizedRequestId = String(requestId || "").trim();
    const pending = readPendingSettlement();
    if (!pending || pending.invalid || pending.requestId !== normalizedRequestId) {
      const error = new Error("Protected action settlement resolution ownership mismatch");
      error.code = "EXPERIENCE_GUARD_SETTLEMENT_RESOLUTION_MISMATCH";
      throw error;
    }
    const normalizedOutcome = String(outcome);
    let recovery = null;
    if (normalizedOutcome === "rejected") {
      recovery = readPendingSettlementRecovery();
      if (
        !recovery
        || recovery.invalid
        || recovery.requestId !== String(recoveryRequestId || "").trim()
        || recovery.pendingRequestId !== normalizedRequestId
      ) {
        const error = new Error("A confirmed settlement recovery request is required to reject an unresolved action");
        error.code = "EXPERIENCE_GUARD_SETTLEMENT_RECOVERY_REQUIRED";
        throw error;
      }
    }
    const recoveryMode = normalizedOutcome === "rejected"
      ? normalizeSettlementRecoveryMode(recovery?.recoveryMode)
      : null;
    const operatorReason = recoveryMode === SETTLEMENT_RECOVERY_MODE_LEGACY_UNVERIFIED
      ? normalizeSettlementOperatorReason(recovery?.operatorReason)
      : null;
    readDisk();
    const resolvedAt = timestamp(nowFn);
    const next = {
      ...(ctx.state || {}),
      version: EXPERIENCE_GUARD_STATE_VERSION,
      profileId,
      stateRevision: Math.max(1, Number(ctx.state?.stateRevision) || 1) + 1,
      invalid: false,
      invalidReason: null,
      settlementResolution: {
        requestId: normalizedRequestId,
        outcome: normalizedOutcome,
        source: String(source || "explicit-authority"),
        reason: reason == null ? null : String(reason),
        recoveryMode,
        operatorReason,
        resolvedAt,
      },
      updatedAt: resolvedAt,
    };
    ctx.writeFailure = null;
    writeState(next);
    if (ctx.state?.invalid) {
      const error = new Error("Cannot persist protected action settlement resolution");
      error.code = "EXPERIENCE_GUARD_SETTLEMENT_RESOLUTION_WRITE_FAILED";
      error.experienceGuardState = clone(ctx.state);
      throw error;
    }
    let settlementPendingCleared = false;
    try {
      fileSystem.rmSync(settlementPendingPath, { force: true });
      settlementPendingCleared = true;
      if (settlementRecoveryPath) {
        fileSystem.rmSync(settlementRecoveryPath, { force: true });
      }
      ctx.ownedSettlementRequestId = null;
    } catch (error) {
      if (settlementPendingCleared && !fileSystem.existsSync(settlementPendingPath)) {
        try {
          writePendingSettlement(pending);
        } catch {
          // Keep the invalid state below as the fail-closed fallback if restoration also fails.
        }
      }
      ctx.state = invalidState(
        profileId,
        `experience-guard-settlement-intent-clear-failed:${error?.code || error?.message || "unknown"}`,
        nowFn,
        ctx.state,
      );
      const out = new Error("Cannot clear protected action settlement after authority resolution");
      out.code = "EXPERIENCE_GUARD_SETTLEMENT_INTENT_CLEAR_FAILED";
      out.cause = error;
      out.experienceGuardState = clone(ctx.state);
      throw out;
    }
    return clone(ctx.state);
  };

  return {
    beginProtectedAction,
    completeProtectedAction,
    cancelProtectedActionBeforeSend,
    markProtectedActionUncertain,
    recordProtectedActionCheck,
    resolveProtectedAction,
  };
}
