export const TIME_AUTHORITY_STATE_VERSION = 1;

// Official heartbeat boundary: RTT must be strictly below 1200 ms and the
// corrected sample must differ from the current business clock by at least
// 1000 ms before it replaces that clock.
export const OFFICIAL_HEART_SYNC_RTT_MAX_MS = 1_200;

export const OFFICIAL_HEART_SYNC_MIN_DELTA_MS = 1_000;

// The official bundle does not define sample expiry. The platform keeps the
// existing baseline for a bounded period and then falls back to local time.
export const DEFAULT_TIME_AUTHORITY_SAMPLE_MAX_AGE_MS = 2 * 60 * 1000;

export const TIME_AUTHORITY_STATE_KEY = "$timeAuthority";

export const CLOCK_SOURCE_HARD_SYNC = "server-hard-sync";

export const CLOCK_SOURCE_HEARTBEAT = "server-heartbeat-corrected";

// A low-delta heartbeat on a fresh authority proves that the local clock is
// already close enough to the server clock. It is deliberately distinct from
// an applied server-clock correction.
export const CLOCK_SOURCE_HEARTBEAT_LOCAL_VALIDATED = "server-heartbeat-local-validated";

export const CLOCK_SOURCE_RETAINED = "retained-server-baseline";

export const CLOCK_SOURCE_LOCAL = "local-fallback";

export function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

export function isValidServerTime(value) {
  return isFiniteNumber(value) && value > 0;
}

export function resolveMaxAgeMs(value) {
  return isFiniteNumber(value) && value >= 0
    ? value
    : DEFAULT_TIME_AUTHORITY_SAMPLE_MAX_AGE_MS;
}

export function normalizeSampleSource(source) {
  return source === CLOCK_SOURCE_HARD_SYNC
    ? CLOCK_SOURCE_HARD_SYNC
    : source === CLOCK_SOURCE_HEARTBEAT_LOCAL_VALIDATED
      ? CLOCK_SOURCE_HEARTBEAT_LOCAL_VALIDATED
      : CLOCK_SOURCE_HEARTBEAT;
}

export function cloneAcceptedSample(sample) {
  if (!sample || typeof sample !== "object") return null;
  const fields = [
    "serverMs",
    "correctedServerMs",
    "requestStartedAtMs",
    "responseAtMs",
    "rttMs",
    "serverOffsetMs",
    "acceptedAtMs",
  ];
  if (!fields.every((field) => isFiniteNumber(sample[field]))) return null;
  if (sample.serverMs <= 0 || sample.rttMs < 0) return null;
  return {
    ...Object.fromEntries(fields.map((field) => [field, sample[field]])),
    source: normalizeSampleSource(sample.source),
    deltaMs: isFiniteNumber(sample.deltaMs) ? sample.deltaMs : null,
    // Low-delta heartbeats validate the retained official baseline without
    // applying their candidate server time as a new business-clock offset.
    lastValidatedAtMs: isFiniteNumber(sample.lastValidatedAtMs)
      ? sample.lastValidatedAtMs
      : sample.acceptedAtMs,
  };
}

export function cloneLastAttempt(attempt) {
  if (!attempt || typeof attempt !== "object") return null;
  return {
    requestStartedAtMs: isFiniteNumber(attempt.requestStartedAtMs)
      ? attempt.requestStartedAtMs
      : null,
    responseAtMs: isFiniteNumber(attempt.responseAtMs) ? attempt.responseAtMs : null,
    rttMs: isFiniteNumber(attempt.rttMs) ? attempt.rttMs : null,
    serverMs: isValidServerTime(attempt.serverMs) ? attempt.serverMs : null,
    correctedServerMs: isFiniteNumber(attempt.correctedServerMs) ? attempt.correctedServerMs : null,
    referenceNowMs: isFiniteNumber(attempt.referenceNowMs) ? attempt.referenceNowMs : null,
    deltaMs: isFiniteNumber(attempt.deltaMs) ? attempt.deltaMs : null,
    source: typeof attempt.source === "string" ? attempt.source : null,
    decision: typeof attempt.decision === "string" ? attempt.decision : null,
    reason: typeof attempt.reason === "string" ? attempt.reason : null,
  };
}

export function normalizeState(state, maxAgeMs) {
  const lastAcceptedSample = cloneAcceptedSample(state?.lastAcceptedSample);
  const serverOffsetMs = lastAcceptedSample?.serverOffsetMs ?? null;
  const rttMs = lastAcceptedSample?.rttMs ?? null;
  return {
    version: TIME_AUTHORITY_STATE_VERSION,
    lastAcceptedSample,
    lastAttempt: cloneLastAttempt(state?.lastAttempt),
    rttMs,
    serverOffsetMs,
    correctedNowMs: null,
    trusted: false,
    clockSource: CLOCK_SOURCE_LOCAL,
    rejectionReason: typeof state?.rejectionReason === "string"
      ? state.rejectionReason
      : (lastAcceptedSample ? null : "no-sample"),
    sampleAgeMs: null,
    sampleExpiresAtMs: null,
    sampleMaxAgeMs: maxAgeMs,
  };
}

export function getActiveClockSource(state) {
  const source = normalizeSampleSource(state.lastAcceptedSample?.source);
  if (source === CLOCK_SOURCE_HEARTBEAT_LOCAL_VALIDATED) {
    return CLOCK_SOURCE_HEARTBEAT_LOCAL_VALIDATED;
  }
  const decision = state.lastAttempt?.decision;
  if (decision && decision !== "accepted" && decision !== "hard-sync-accepted") {
    return CLOCK_SOURCE_RETAINED;
  }
  return source;
}

export function snapshotState(state, nowMs, maxAgeMs) {
  const sample = state.lastAcceptedSample;
  const hasValidNow = isFiniteNumber(nowMs);
  const validatedAtMs = sample?.lastValidatedAtMs ?? sample?.acceptedAtMs;
  const sampleAgeMs = sample && hasValidNow ? nowMs - validatedAtMs : null;
  const clockBeforeSample = sampleAgeMs != null && sampleAgeMs < 0;
  const expired = Boolean(
    sample
    && maxAgeMs != null
    && isFiniteNumber(sampleAgeMs)
    && sampleAgeMs >= maxAgeMs,
  );
  const trusted = Boolean(sample && hasValidNow && !clockBeforeSample && !expired);
  let rejectionReason = state.rejectionReason;
  if (!sample && !rejectionReason) rejectionReason = "no-sample";
  if (clockBeforeSample || !hasValidNow) rejectionReason = "invalid-clock";
  else if (expired) rejectionReason = "sample-expired";

  return {
    ...state,
    correctedNowMs: trusted ? nowMs + state.serverOffsetMs : null,
    trusted,
    clockSource: trusted ? getActiveClockSource(state) : CLOCK_SOURCE_LOCAL,
    rejectionReason,
    sampleAgeMs,
    sampleExpiresAtMs: sample && maxAgeMs != null
      ? validatedAtMs + maxAgeMs
      : null,
    sampleMaxAgeMs: maxAgeMs,
  };
}

export function safeErrorReason(error) {
  return "heartbeat-failed";
}

export function createAttempt({
  attempt,
  responseAtMs,
  serverMs = null,
  correctedServerMs = null,
  referenceNowMs = null,
  deltaMs = null,
  source = null,
  decision,
  reason,
}) {
  return {
    requestStartedAtMs: attempt?.requestStartedAtMs ?? null,
    responseAtMs: isFiniteNumber(responseAtMs) ? responseAtMs : null,
    rttMs: attempt && isFiniteNumber(responseAtMs)
      ? responseAtMs - attempt.requestStartedAtMs
      : null,
    serverMs: isValidServerTime(serverMs) ? serverMs : null,
    correctedServerMs: isFiniteNumber(correctedServerMs) ? correctedServerMs : null,
    referenceNowMs: isFiniteNumber(referenceNowMs) ? referenceNowMs : null,
    deltaMs: isFiniteNumber(deltaMs) ? deltaMs : null,
    source,
    decision,
    reason,
  };
}
