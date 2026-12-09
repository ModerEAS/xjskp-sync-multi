// 经验等级布防状态机 —— 权威等级观察。
// 职责：接收服务端权威快照，推进布防状态（首次布防 / 越线熔断 / 重新布防 / 结算恢复 / follow 跟进）。
// 依赖持久化层（store）与 follow 跟进层（follow），本身不直接读盘。
import {
  EXPERIENCE_GUARD_STATE_VERSION,
  EXPERIENCE_GUARD_MODES,
  normalizeExperienceGuardMode,
  positiveLevel,
  nonNegativeNumber,
  clone,
  timestamp,
} from "./experience-guard-common.mjs";
import { invalidState } from "./experience-guard-validation.mjs";

export function createExperienceGuardObserve({ ctx, store, follow }) {
  const {
    profileId,
    defaultGuardMode,
    requireIdentity,
    nowFn,
    fileSystem,
    settlementPendingPath,
  } = ctx;
  const {
    readDisk,
    writeState,
    readPendingSettlement,
    readPendingRearm,
    removeAppliedRearm,
  } = store;
  const { applyFollowModeProgress } = follow;

  const observeAuthoritative = ({
    level,
    currentExp = null,
    requiredExp = null,
    accountUid = null,
    serverIdx = null,
    enabled = true,
    source = "authority-sync",
    evidence = null,
    eligibleRearmRequestId = null,
    // 每次观察可覆盖模式（账号设置每轮可能变化）；缺省用工厂默认（默认 protect）。
    mode = null,
  } = {}) => {
    readDisk();
    const guardMode = normalizeExperienceGuardMode(mode ?? defaultGuardMode);
    const observedLevel = positiveLevel(level);
    if (observedLevel == null) return clone(ctx.state);
    const normalizedAccountUid = accountUid == null || accountUid === ""
      ? null
      : String(accountUid);
    const normalizedServerIdx = nonNegativeNumber(serverIdx);
    if (
      requireIdentity
      && !ctx.hadPersistedState
      && (!normalizedAccountUid || normalizedServerIdx == null)
    ) {
      ctx.state = invalidState(
        profileId,
        "experience-guard-authority-identity-required",
        nowFn,
        ctx.state,
      );
      return clone(ctx.state);
    }
    if (
      requireIdentity
      && !ctx.hadPersistedState
      && ctx.state?.invalidReason === "experience-guard-authority-identity-required"
    ) {
      ctx.state = null;
    }
    const observedAt = timestamp(nowFn);
    const previous = ctx.state && !ctx.state.invalid
      ? ctx.state
      : ctx.state?.invalid
        ? ctx.state
        : {
            version: EXPERIENCE_GUARD_STATE_VERSION,
            profileId,
            stateRevision: 0,
            armedLevel: null,
            ceilingLevel: null,
            breached: false,
            invalid: false,
            invalidReason: null,
            breachEvidence: null,
            rearmCount: 0,
          };
    const pending = readPendingRearm();
    const settlementPending = readPendingSettlement();
    if (previous.invalid) {
      const recoverableInvalidState = String(previous.invalidReason || "").startsWith(
        "experience-guard-settlement-",
      ) || String(previous.invalidReason || "").startsWith(
        "experience-guard-state-write-failed:",
      ) || String(previous.invalidReason || "").startsWith(
        "experience-guard-rearm-clear-failed:",
      );
      const recoveryIdentityReason = !previous.accountUid
        || !normalizedAccountUid
        || previous.serverIdx == null
        || normalizedServerIdx == null
        ? "experience-guard-recovery-identity-required"
        : previous.accountUid !== normalizedAccountUid
          ? "experience-guard-account-identity-mismatch"
          : Number(previous.serverIdx) !== normalizedServerIdx
            ? "experience-guard-server-identity-mismatch"
            : null;
      if (settlementPending && recoveryIdentityReason) {
        ctx.state = invalidState(profileId, recoveryIdentityReason, nowFn, previous);
        return clone(ctx.state);
      }
      const alreadyCommittedRecovery = Boolean(
        recoverableInvalidState
        && !settlementPending
        && pending
        && !pending.invalid
        && pending.requestId === eligibleRearmRequestId
        && pending.requestId === previous.lastAppliedRearmRequestId
        && Math.max(0, Number(previous.rearmCount) || 0) === pending.expectedRearmCount + 1
      );
      if (alreadyCommittedRecovery) {
        if (recoveryIdentityReason) {
          ctx.state = invalidState(profileId, recoveryIdentityReason, nowFn, previous);
          return clone(ctx.state);
        }
        try {
          fileSystem.rmSync(settlementPendingPath, { force: true });
          removeAppliedRearm();
          ctx.state = {
            ...previous,
            invalid: false,
            invalidReason: null,
          };
        } catch (error) {
          ctx.state = invalidState(
            profileId,
            `experience-guard-rearm-clear-failed:${error?.code || error?.message || "unknown"}`,
            nowFn,
            previous,
          );
        }
        return clone(ctx.state);
      }
      if (
        recoverableInvalidState
        && !settlementPending
        && pending
        && !pending.invalid
        && pending.requestId === eligibleRearmRequestId
        && pending.expectedStateRevision <= previous.stateRevision
        && pending.expectedRearmCount === Math.max(0, Number(previous.rearmCount) || 0)
      ) {
        if (recoveryIdentityReason) {
          ctx.state = invalidState(profileId, recoveryIdentityReason, nowFn, previous);
          return clone(ctx.state);
        }
        const recoveredAt = timestamp(nowFn);
        ctx.writeFailure = null;
        writeState({
          ...previous,
          stateRevision: previous.stateRevision + 1,
          armedLevel: observedLevel,
          ceilingLevel: observedLevel,
          breached: false,
          invalid: false,
          invalidReason: null,
          lastAuthoritativeLevel: observedLevel,
          lastAuthoritativeExp: nonNegativeNumber(currentExp),
          lastRequiredExp: nonNegativeNumber(requiredExp),
          lastAuthoritySource: String(source || "authority-sync"),
          lastAuthorityEvidence: evidence ? clone(evidence) : null,
          lastObservedAt: recoveredAt,
          breachEvidence: null,
          rearmCount: Math.max(0, Number(previous.rearmCount) || 0) + 1,
          lastAppliedRearmRequestId: pending.requestId,
          lastRearmSource: "user-control-plane-recovery",
          rearmedAt: recoveredAt,
          armedAt: recoveredAt,
          armedBy: "explicit-user-rearm",
          updatedAt: recoveredAt,
        });
        if (!ctx.state?.invalid) {
          try {
            fileSystem.rmSync(settlementPendingPath, { force: true });
            removeAppliedRearm();
          } catch (error) {
            ctx.state = invalidState(
              profileId,
              `experience-guard-rearm-clear-failed:${error?.code || error?.message || "unknown"}`,
              nowFn,
              ctx.state,
            );
          }
        }
      }
      return clone(ctx.state);
    }

    if (
      previous.accountUid
      && (
        !normalizedAccountUid
        || previous.accountUid !== normalizedAccountUid
      )
    ) {
      ctx.state = invalidState(
        profileId,
        "experience-guard-account-identity-mismatch",
        nowFn,
        previous,
      );
      return clone(ctx.state);
    }
    if (
      previous.serverIdx != null
      && (
        normalizedServerIdx == null
        || Number(previous.serverIdx) !== normalizedServerIdx
      )
    ) {
      ctx.state = invalidState(
        profileId,
        "experience-guard-server-identity-mismatch",
        nowFn,
        previous,
      );
      return clone(ctx.state);
    }

    const previousAuthorityLevel = positiveLevel(previous.lastAuthoritativeLevel);
    const authorityRegressed = previousAuthorityLevel != null
      && observedLevel < previousAuthorityLevel;

    const next = {
      ...previous,
      stateRevision: previous.stateRevision + 1,
      accountUid: previous.accountUid || normalizedAccountUid,
      serverIdx: previous.serverIdx ?? normalizedServerIdx,
      lastAuthoritativeLevel: Math.max(
        observedLevel,
        previousAuthorityLevel ?? observedLevel,
      ),
      lastAuthoritativeExp:
        authorityRegressed
          ? previous.lastAuthoritativeExp ?? null
          : previousAuthorityLevel === observedLevel
          ? Math.max(
              nonNegativeNumber(currentExp) ?? 0,
              nonNegativeNumber(previous.lastAuthoritativeExp) ?? 0,
            )
          : nonNegativeNumber(currentExp),
      lastRequiredExp: authorityRegressed
        ? previous.lastRequiredExp ?? null
        : nonNegativeNumber(requiredExp),
      lastAuthoritySource: String(source || "authority-sync"),
      lastAuthorityEvidence: evidence ? clone(evidence) : null,
      lastObservedAt: observedAt,
      updatedAt: observedAt,
      authorityRegression: authorityRegressed
        ? {
            previousLevel: previousAuthorityLevel,
            observedLevel,
            source: String(source || "authority-sync"),
            observedAt,
          }
        : null,
    };
    if (next.armedLevel == null && enabled) {
      next.armedLevel = observedLevel;
      next.ceilingLevel = observedLevel;
      next.armedAt = observedAt;
      next.armedBy = "initial-authoritative";
    }
    if (guardMode === EXPERIENCE_GUARD_MODES.FOLLOW) {
      applyFollowModeProgress(next, previous, {
        observedLevel,
        currentExp,
        requiredExp,
        source,
        evidence,
        observedAt,
      });
    } else if (
      next.ceilingLevel != null
      && observedLevel > Number(next.ceilingLevel)
    ) {
      // protect 模式：与旧版本逐字节一致，等级越过 ceilingLevel 立即熔断。
      next.breached = true;
      next.breachEvidence ||= {
        source: String(source || "authority-sync"),
        observedLevel,
        observedExp: nonNegativeNumber(currentExp),
        requiredExp: nonNegativeNumber(requiredExp),
        ceilingLevel: next.ceilingLevel,
        observedAt,
        evidence: evidence ? clone(evidence) : null,
      };
    }

    if (pending?.invalid) {
      return clone(writeState(invalidState(profileId, pending.reason, nowFn, next)));
    }
    if (pending && pending.requestId === previous.lastAppliedRearmRequestId) {
      removeAppliedRearm();
    } else if (
      pending
      && !authorityRegressed
      && pending.expectedStateRevision <= previous.stateRevision
      && pending.expectedRearmCount === Math.max(0, Number(previous.rearmCount) || 0)
      && pending.requestId === eligibleRearmRequestId
    ) {
      next.armedLevel = observedLevel;
      next.ceilingLevel = observedLevel;
      next.breached = false;
      next.breachEvidence = null;
      next.rearmCount = Math.max(0, Number(previous.rearmCount) || 0) + 1;
      next.lastAppliedRearmRequestId = pending.requestId;
      next.lastRearmSource = "user-control-plane";
      next.rearmedAt = observedAt;
      next.armedAt = observedAt;
      next.armedBy = "explicit-user-rearm";
    }
    writeState(next);
    if (pending && ctx.state?.lastAppliedRearmRequestId === pending.requestId && !ctx.state.invalid) {
      removeAppliedRearm();
    }
    return clone(ctx.state);
  };

  return {
    observeAuthoritative,
  };
}
