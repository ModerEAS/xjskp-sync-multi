import { EXPERIENCE_GUARD_STATE_VERSION, EXPERIENCE_GUARD_REARM_VERSION, EXPERIENCE_GUARD_SETTLEMENT_RECOVERY_VERSION, SETTLEMENT_RECOVERY_MODE_LEGACY_UNVERIFIED, positiveLevel, nonNegativeNumber, timestamp, normalizeSettlementRecoveryMode, normalizeSettlementOperatorReason } from "./experience-guard-common.mjs";

export function validateState(value, profileId) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  if (value.version !== EXPERIENCE_GUARD_STATE_VERSION) return false;
  if (String(value.profileId) !== profileId) return false;
  if (!Number.isInteger(value.stateRevision) || value.stateRevision < 1) return false;
  if (value.armedLevel != null && positiveLevel(value.armedLevel) == null) return false;
  if (value.ceilingLevel != null && positiveLevel(value.ceilingLevel) == null) return false;
  if (typeof value.breached !== "boolean") return false;
  if (!Number.isInteger(value.rearmCount) || value.rearmCount < 0) return false;
  if (value.accountUid != null && typeof value.accountUid !== "string") return false;
  if (value.serverIdx != null && nonNegativeNumber(value.serverIdx) == null) return false;
  if (
    value.ceilingLevel != null
    && value.lastAuthoritativeLevel != null
    && Number(value.lastAuthoritativeLevel) > Number(value.ceilingLevel)
    && value.breached !== true
  ) return false;
  return true;
}

export function validateRearmRequest(value, profileId) {
  return Boolean(
    value
    && typeof value === "object"
    && !Array.isArray(value)
    && value.version === EXPERIENCE_GUARD_REARM_VERSION
    && String(value.profileId) === profileId
    && typeof value.requestId === "string"
    && value.requestId.length > 0
    && Number.isInteger(value.expectedStateRevision)
    && value.expectedStateRevision >= 1
    && Number.isInteger(value.expectedRearmCount)
    && value.expectedRearmCount >= 0
    && value.confirmed === true,
  );
}

export function validateSettlementRecoveryRequest(value, profileId) {
  const recoveryMode = normalizeSettlementRecoveryMode(value?.recoveryMode);
  const operatorReason = normalizeSettlementOperatorReason(value?.operatorReason);
  return Boolean(
    value
    && typeof value === "object"
    && !Array.isArray(value)
    && value.version === EXPERIENCE_GUARD_SETTLEMENT_RECOVERY_VERSION
    && String(value.profileId) === profileId
    && typeof value.requestId === "string"
    && value.requestId.length > 0
    && typeof value.pendingRequestId === "string"
    && value.pendingRequestId.length > 0
    && Number.isInteger(value.expectedStateRevision)
    && value.expectedStateRevision >= 1
    && value.confirmed === true
    && recoveryMode != null
    && (
      recoveryMode !== SETTLEMENT_RECOVERY_MODE_LEGACY_UNVERIFIED
      || operatorReason != null
    ),
  );
}

export function invalidState(profileId, reason, nowFn, previous = null) {
  const observedAt = timestamp(nowFn);
  return {
    ...(previous && typeof previous === "object" ? previous : {}),
    version: EXPERIENCE_GUARD_STATE_VERSION,
    profileId,
    stateRevision: Math.max(1, Number(previous?.stateRevision) || 1),
    armedLevel: previous?.armedLevel ?? null,
    ceilingLevel: previous?.ceilingLevel ?? null,
    breached: previous?.breached === true,
    invalid: true,
    invalidReason: reason,
    lastAuthoritativeLevel: previous?.lastAuthoritativeLevel ?? null,
    lastAuthoritativeExp: previous?.lastAuthoritativeExp ?? null,
    lastRequiredExp: previous?.lastRequiredExp ?? null,
    breachEvidence: previous?.breachEvidence ?? {
      source: "experience-guard-state",
      reason,
      observedAt,
    },
    accountUid: previous?.accountUid ?? null,
    serverIdx: previous?.serverIdx ?? null,
    rearmCount: Math.max(0, Number(previous?.rearmCount) || 0),
    updatedAt: observedAt,
  };
}

