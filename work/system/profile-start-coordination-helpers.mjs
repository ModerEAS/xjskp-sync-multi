export function errorReason(error) {
  return error?.reason || error?.code || "start-failed";
}

export function failedRecovery(profileId, error) {
  return {
    status: "failed",
    profileId,
    reason: errorReason(error),
    ...(error?.code ? { code: error.code } : {}),
  };
}

export function retryRecovery(profileId, error, expectedDesired, fallbackToken) {
  return {
    status: "retry",
    profileId,
    reason: errorReason(error),
    category: error?.category || "runtime",
    ...(error?.code ? { code: error.code } : {}),
    ...((expectedDesired || fallbackToken)
      ? {
        coordinationToken: expectedDesired
          ? toCoordinationToken(expectedDesired)
          : fallbackToken,
      }
      : {}),
  };
}

export function missingCoordinationToken(profileId) {
  return {
    status: "failed",
    profileId,
    reason: "recovery-coordination-token-required",
    code: "RECOVERY_COORDINATION_TOKEN_REQUIRED",
  };
}

export function toCoordinationToken(record) {
  return Object.freeze({
    profileId: record.profileId,
    settingsEpoch: record.settingsEpoch,
    updatedAt: record.updatedAt,
    desiredState: record.desiredState,
    recoveryStatus: record.recoveryStatus,
    restartAttempt: record.restartAttempt,
    nextRetryAt: record.nextRetryAt,
  });
}

export function matchesCoordinationToken(record, token) {
  return [
    "profileId",
    "settingsEpoch",
    "updatedAt",
    "desiredState",
    "recoveryStatus",
    "restartAttempt",
    "nextRetryAt",
  ].every((key) => Object.is(record?.[key], token?.[key]));
}

export function isRetryableRecoveryError(error) {
  return error?.code === "MAX_PARALLEL_TASKS_REACHED"
    || error?.code === "GAME_DATA_SYNC_IN_PROGRESS"
    || ["EBUSY", "EMFILE", "ENFILE"].includes(error?.code)
    || error?.category === "network"
    || error?.category === "stalled";
}

export function assertFunction(value, name) {
  if (typeof value !== "function") throw new TypeError(`${name} is required`);
}

export function assertMethod(value, name) {
  if (!value || typeof value[name] !== "function") {
    throw new TypeError(`${name} is required`);
  }
}
