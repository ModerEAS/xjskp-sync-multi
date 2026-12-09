import { OFFICIAL_HEART_SYNC_RTT_MAX_MS, OFFICIAL_HEART_SYNC_MIN_DELTA_MS, DEFAULT_TIME_AUTHORITY_SAMPLE_MAX_AGE_MS, TIME_AUTHORITY_STATE_KEY, CLOCK_SOURCE_HARD_SYNC, CLOCK_SOURCE_HEARTBEAT, CLOCK_SOURCE_HEARTBEAT_LOCAL_VALIDATED, isFiniteNumber, isValidServerTime, resolveMaxAgeMs, normalizeState, snapshotState, safeErrorReason, createAttempt } from "./time-authority-state.mjs";
export { OFFICIAL_HEART_SYNC_RTT_MAX_MS, OFFICIAL_HEART_SYNC_MIN_DELTA_MS, DEFAULT_TIME_AUTHORITY_SAMPLE_MAX_AGE_MS, TIME_AUTHORITY_STATE_KEY } from "./time-authority-state.mjs";

export function createTimeAuthority({
  state = null,
  nowFn = Date.now,
  maxAgeMs: configuredMaxAgeMs = DEFAULT_TIME_AUTHORITY_SAMPLE_MAX_AGE_MS,
} = {}) {
  if (typeof nowFn !== "function") throw new TypeError("TimeAuthority requires nowFn");
  const maxAgeMs = resolveMaxAgeMs(configuredMaxAgeMs);
  const readNow = () => nowFn();
  let current = normalizeState(state, maxAgeMs);
  let pendingRequest = null;

  const rejectAttempt = (
    attempt,
    responseAtMs,
    decision,
    reason = decision,
    serverMs = null,
    extra = {},
  ) => {
    current = {
      ...current,
      lastAttempt: createAttempt({
        attempt,
        responseAtMs,
        serverMs,
        decision,
        reason,
        ...extra,
      }),
      rejectionReason: reason,
    };
    return snapshotState(current, responseAtMs, maxAgeMs);
  };

  return {
    beginHeartbeat(requestStartedAtMs = readNow()) {
      pendingRequest = isFiniteNumber(requestStartedAtMs)
        ? { requestStartedAtMs }
        : null;
      if (!pendingRequest) {
        current = {
          ...current,
          lastAttempt: createAttempt({
            attempt: null,
            responseAtMs: null,
            decision: "heartbeat-failed",
            reason: "invalid-request-time",
          }),
          rejectionReason: "invalid-request-time",
        };
      }
      return pendingRequest ? { ...pendingRequest } : null;
    },

    recordHeartbeat({ serverMs, responseAtMs = readNow() } = {}) {
      const attempt = pendingRequest;
      pendingRequest = null;
      if (!attempt) return rejectAttempt(null, responseAtMs, "heartbeat-failed", "no-pending-request", serverMs);
      if (!isFiniteNumber(responseAtMs)) {
        return rejectAttempt(attempt, responseAtMs, "heartbeat-failed", "invalid-response-time", serverMs);
      }

      const rttMs = responseAtMs - attempt.requestStartedAtMs;
      if (!isFiniteNumber(rttMs) || rttMs < 0) {
        return rejectAttempt(attempt, responseAtMs, "heartbeat-failed", "invalid-rtt", serverMs);
      }
      if (serverMs == null || serverMs === "") {
        return rejectAttempt(attempt, responseAtMs, "missing-server-time", "missing-server-time");
      }
      if (!isValidServerTime(serverMs)) {
        return rejectAttempt(attempt, responseAtMs, "heartbeat-failed", "invalid-server-time", serverMs);
      }
      if (rttMs >= OFFICIAL_HEART_SYNC_RTT_MAX_MS) {
        return rejectAttempt(attempt, responseAtMs, "rtt-too-high", "rtt-too-high", serverMs);
      }

      const correctedServerMs = serverMs + (rttMs / 2);
      const previousSnapshot = snapshotState(current, responseAtMs, maxAgeMs);
      const referenceNowMs = previousSnapshot.trusted
        ? previousSnapshot.correctedNowMs
        : responseAtMs;
      const deltaMs = Math.abs(correctedServerMs - referenceNowMs);
      if (!isFiniteNumber(correctedServerMs) || !isFiniteNumber(deltaMs)) {
        return rejectAttempt(attempt, responseAtMs, "heartbeat-failed", "invalid-server-time", serverMs, {
          correctedServerMs,
          referenceNowMs,
          deltaMs,
        });
      }
      if (deltaMs < OFFICIAL_HEART_SYNC_MIN_DELTA_MS) {
        const revalidateTrustedBaseline = previousSnapshot.trusted && current.lastAcceptedSample;
        const refreshFromExpiredBaseline = !revalidateTrustedBaseline && current.lastAcceptedSample;
        // The official client leaves its current clock untouched for a small
        // delta. With no historical sample, that same verified observation
        // establishes an auditable local-clock baseline with a zero offset.
        const serverOffsetMs = refreshFromExpiredBaseline
          ? correctedServerMs - responseAtMs
          : 0;
        const sampleSource = refreshFromExpiredBaseline
          ? CLOCK_SOURCE_HEARTBEAT
          : CLOCK_SOURCE_HEARTBEAT_LOCAL_VALIDATED;
        const attemptSource = revalidateTrustedBaseline
          ? CLOCK_SOURCE_HEARTBEAT
          : sampleSource;
        current = {
          ...current,
          // A small difference only means an already trusted clock needs no
          // correction. Once that baseline has expired, it cannot revive an
          // arbitrary historical offset: anchor a fresh sample to the current
          // server observation instead.
          lastAcceptedSample: revalidateTrustedBaseline
            ? {
              ...current.lastAcceptedSample,
              lastValidatedAtMs: responseAtMs,
            }
            : refreshFromExpiredBaseline
              ? {
              serverMs,
              correctedServerMs,
              requestStartedAtMs: attempt.requestStartedAtMs,
              responseAtMs,
              rttMs,
              serverOffsetMs,
              acceptedAtMs: responseAtMs,
              lastValidatedAtMs: responseAtMs,
              source: sampleSource,
              deltaMs,
              }
              : {
                serverMs,
                correctedServerMs,
                requestStartedAtMs: attempt.requestStartedAtMs,
                responseAtMs,
                rttMs,
                serverOffsetMs,
                acceptedAtMs: responseAtMs,
                lastValidatedAtMs: responseAtMs,
                source: sampleSource,
                deltaMs,
              },
          lastAttempt: createAttempt({
            attempt,
            responseAtMs,
            serverMs,
            correctedServerMs,
            referenceNowMs,
            deltaMs,
            source: attemptSource,
            decision: "no-correction-needed",
            reason: "no-correction-needed",
          }),
          rttMs,
          serverOffsetMs: revalidateTrustedBaseline
            ? current.serverOffsetMs
            : serverOffsetMs,
          rejectionReason: "no-correction-needed",
        };
        return snapshotState(current, responseAtMs, maxAgeMs);
      }

      const serverOffsetMs = correctedServerMs - responseAtMs;
      current = {
        ...current,
        lastAcceptedSample: {
          serverMs,
          correctedServerMs,
          requestStartedAtMs: attempt.requestStartedAtMs,
          responseAtMs,
          rttMs,
          serverOffsetMs,
          acceptedAtMs: responseAtMs,
          lastValidatedAtMs: responseAtMs,
          source: CLOCK_SOURCE_HEARTBEAT,
          deltaMs,
        },
        lastAttempt: createAttempt({
          attempt,
          responseAtMs,
          serverMs,
          correctedServerMs,
          referenceNowMs,
          deltaMs,
          source: CLOCK_SOURCE_HEARTBEAT,
          decision: "accepted",
          reason: null,
        }),
        rttMs,
        serverOffsetMs,
        rejectionReason: null,
      };
      return snapshotState(current, responseAtMs, maxAgeMs);
    },

    hardSync({ serverMs, requestStartedAtMs = readNow(), responseAtMs = readNow() } = {}) {
      if (!isFiniteNumber(responseAtMs)) {
        return rejectAttempt(
          isFiniteNumber(requestStartedAtMs) ? { requestStartedAtMs } : null,
          responseAtMs,
          "hard-sync-failed",
          "invalid-response-time",
          serverMs,
        );
      }
      if (!isValidServerTime(serverMs)) {
        return rejectAttempt(
          isFiniteNumber(requestStartedAtMs) ? { requestStartedAtMs } : null,
          responseAtMs,
          "hard-sync-failed",
          "invalid-server-time",
          serverMs,
        );
      }
      const startedAtMs = isFiniteNumber(requestStartedAtMs) ? requestStartedAtMs : responseAtMs;
      const rttMs = responseAtMs - startedAtMs;
      if (!isFiniteNumber(rttMs) || rttMs < 0) {
        return rejectAttempt(
          { requestStartedAtMs: startedAtMs },
          responseAtMs,
          "hard-sync-failed",
          "invalid-rtt",
          serverMs,
        );
      }
      const serverOffsetMs = serverMs - responseAtMs;
      current = {
        ...current,
        lastAcceptedSample: {
          serverMs,
          correctedServerMs: serverMs,
          requestStartedAtMs: startedAtMs,
          responseAtMs,
          rttMs,
          serverOffsetMs,
          acceptedAtMs: responseAtMs,
          lastValidatedAtMs: responseAtMs,
          source: CLOCK_SOURCE_HARD_SYNC,
          deltaMs: null,
        },
        lastAttempt: createAttempt({
          attempt: { requestStartedAtMs: startedAtMs },
          responseAtMs,
          serverMs,
          correctedServerMs: serverMs,
          source: CLOCK_SOURCE_HARD_SYNC,
          decision: "hard-sync-accepted",
          reason: null,
        }),
        rttMs,
        serverOffsetMs,
        rejectionReason: null,
      };
      return snapshotState(current, responseAtMs, maxAgeMs);
    },

    failHeartbeat(error = null, responseAtMs = readNow()) {
      const attempt = pendingRequest;
      pendingRequest = null;
      const reason = safeErrorReason(error);
      current = {
        ...current,
        lastAttempt: createAttempt({
          attempt,
          responseAtMs,
          decision: "heartbeat-failed",
          reason,
        }),
        rejectionReason: reason,
      };
      return snapshotState(current, responseAtMs, maxAgeMs);
    },

    snapshot(nowMs = readNow()) {
      return snapshotState(current, nowMs, maxAgeMs);
    },

    getState() {
      return snapshotState(current, readNow(), maxAgeMs);
    },
  };
}

export function getTimeAuthoritySnapshot(
  state,
  {
    nowMs = Date.now(),
    maxAgeMs = state?.sampleMaxAgeMs ?? DEFAULT_TIME_AUTHORITY_SAMPLE_MAX_AGE_MS,
  } = {},
) {
  const authority = createTimeAuthority({
    state,
    nowFn: () => nowMs,
    maxAgeMs,
  });
  return authority.snapshot(nowMs);
}

export function attachTimeAuthorityState(syncValue, state) {
  if (!syncValue || typeof syncValue !== "object") return syncValue;
  return {
    ...syncValue,
    [TIME_AUTHORITY_STATE_KEY]: state,
  };
}

export function attachHardSyncState(
  syncValue,
  {
    serverMs,
    requestStartedAtMs,
    responseAtMs = Date.now(),
    maxAgeMs = syncValue?.[TIME_AUTHORITY_STATE_KEY]?.sampleMaxAgeMs
      ?? DEFAULT_TIME_AUTHORITY_SAMPLE_MAX_AGE_MS,
  } = {},
) {
  if (!syncValue || typeof syncValue !== "object") return syncValue;
  const authority = createTimeAuthority({
    state: syncValue[TIME_AUTHORITY_STATE_KEY],
    nowFn: () => responseAtMs,
    maxAgeMs,
  });
  const state = authority.hardSync({
    serverMs,
    requestStartedAtMs,
    responseAtMs,
  });
  return state.lastAcceptedSample?.source === CLOCK_SOURCE_HARD_SYNC
    ? attachTimeAuthorityState(syncValue, state)
    : syncValue;
}
