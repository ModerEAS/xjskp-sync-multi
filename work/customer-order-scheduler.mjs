import { CUSTOMER_ORDER_GENERATION_DELAY_MS, CUSTOMER_ORDER_HEALTH_CHECK_INTERVAL_MS, CUSTOMER_ORDER_LATENCY_METRIC_BASIS, finite, nonNegative, nonNegativeInteger, normalizeTime, normalizePreconditions, preconditionReason, initialState, copySnapshot, resolveActionTime, isInvalidNextGenTime } from "./customer-order-scheduler-helpers.mjs";
export { CUSTOMER_ORDER_GENERATION_DELAY_MS, CUSTOMER_ORDER_HEALTH_CHECK_INTERVAL_MS, CUSTOMER_ORDER_SCHEDULER_VERSION, CUSTOMER_ORDER_LATENCY_METRIC_BASIS } from "./customer-order-scheduler-helpers.mjs";

export function createCustomerOrderScheduler({
  nowFn = Date.now,
  retryIntervalMs = CUSTOMER_ORDER_HEALTH_CHECK_INTERVAL_MS,
  healthCheckIntervalMs = CUSTOMER_ORDER_HEALTH_CHECK_INTERVAL_MS,
} = {}) {
  if (typeof nowFn !== "function") throw new TypeError("CustomerOrderScheduler requires nowFn");
  const retryMs = Math.max(1, nonNegative(retryIntervalMs, CUSTOMER_ORDER_HEALTH_CHECK_INTERVAL_MS));
  const healthMs = Math.max(1, nonNegative(healthCheckIntervalMs, CUSTOMER_ORDER_HEALTH_CHECK_INTERVAL_MS));
  const state = initialState();
  const readNow = (value) => value === undefined
    ? finite(nowFn(), null)
    : finite(value, null);

  const setHealthCheck = (nowMs) => {
    const atMs = readNow(nowMs);
    if (atMs == null) return null;
    state.healthCheckAtMs = atMs + healthMs;
    return state.healthCheckAtMs;
  };

  const observeSync = (input = {}) => {
    const source = input && typeof input === "object" ? input : {};
    const rawNext = Object.hasOwn(source, "nextGenTimeMs") ? source.nextGenTimeMs : null;
    const invalid = isInvalidNextGenTime(source, rawNext);
    const next = invalid ? null : normalizeTime(rawNext);
    if (invalid) {
      state.nextGenTimeInvalid = true;
      state.nextGenTimeMs = null;
      state.dueAtMs = null;
      state.retryAtMs = null;
      state.healthCheckAtMs = null;
      state.awaitingNextGenTime = false;
      state.lastReason = "next-generation-time-invalid";
      if (source.nowMs !== undefined) state.lastObservedAtMs = readNow(source.nowMs);
      return copySnapshot(state);
    }
    if (
      state.awaitingNextGenTime
      && (next == null || (state.lastGenerationAtMs != null && next <= state.lastGenerationAtMs))
    ) {
      state.lastReason = "next-generation-time-unknown";
      if (source.nowMs !== undefined) state.lastObservedAtMs = readNow(source.nowMs);
      return copySnapshot(state);
    }
    if (
      next != null
      && state.nextGenTimeMs != null
      && next < state.nextGenTimeMs
    ) {
      state.lastReason = "next-generation-time-stale";
      if (source.nowMs !== undefined) state.lastObservedAtMs = readNow(source.nowMs);
      return copySnapshot(state);
    }
    if (next !== state.nextGenTimeMs || state.nextGenTimeInvalid) {
      state.nextGenTimeInvalid = false;
      state.nextGenTimeMs = next;
      state.dueAtMs = next == null ? null : next + CUSTOMER_ORDER_GENERATION_DELAY_MS;
      state.retryAtMs = null;
      state.healthCheckAtMs = null;
      state.awaitingNextGenTime = false;
      state.lastReason = next == null ? "next-generation-time-missing" : "next-generation-time-updated";
    }
    if (source.nowMs !== undefined) state.lastObservedAtMs = readNow(source.nowMs);
    return copySnapshot(state);
  };

  const evaluate = ({
    nowMs,
    actionTime = null,
    clockSource = null,
    enabled = true,
    timeTrusted = true,
    allowInitialGeneration = true,
    preconditions = null,
  } = {}) => {
    const timing = resolveActionTime({ nowMs, actionTime, clockSource }, readNow);
    const atMs = timing.atMs;
    const normalized = normalizePreconditions(preconditions);
    let reason = null;
    let due = false;
    if (!enabled) reason = "disabled";
    else if (state.generationInFlight) reason = "generation-in-flight";
    else if (atMs == null) reason = "invalid-clock";
    else if (state.nextGenTimeInvalid) reason = "next-generation-time-invalid";
    else if (state.awaitingNextGenTime) reason = "next-generation-time-unknown";
    else reason = preconditionReason(normalized);

    if (!reason && state.retryAtMs != null && atMs < state.retryAtMs) {
      reason = "generation-retry-backoff";
    }
    if (!reason && state.nextGenTimeMs != null && atMs < state.dueAtMs) {
      reason = "next-generation-cooldown";
    }
    if (!reason && state.nextGenTimeMs == null && !allowInitialGeneration) {
      reason = "initial-generation-disabled";
    }
    if (!reason) {
      due = true;
      reason = state.nextGenTimeMs == null ? "initial-generation-due" : "next-generation-due";
    }

    if (!due && [
      "invalid-clock",
      "next-generation-time-invalid",
      "next-generation-time-unknown",
      "daily-generation-state-unknown",
      "pending-order-state-unknown",
      "customer-max-state-unknown",
      "customer-max-reached",
      "daily-generation-limit-reached",
      "available-npc-state-unknown",
      "no-available-npcs",
    ].includes(reason)) {
      setHealthCheck(atMs);
    }
    state.lastClockSource = timing.clockSource;
    state.lastSkipReason = due ? null : reason;
    state.lastReason = reason;
    return {
      due,
      reason,
      dailyLimitKnown: normalized.dailyLimit != null,
      nowMs: atMs,
      clockSource: timing.clockSource,
      timeTrusted,
      dueAtMs: state.dueAtMs,
      retryAtMs: state.retryAtMs,
      healthCheckAtMs: state.healthCheckAtMs,
      snapshot: copySnapshot(state),
    };
  };

  const dueInMs = ({
    nowMs,
    actionTime = null,
    clockSource = null,
    enabled = true,
    timeTrusted = true,
    allowInitialGeneration = true,
    preconditions = null,
  } = {}) => {
    const timing = resolveActionTime({ nowMs, actionTime, clockSource }, readNow);
    const atMs = timing.atMs;
    state.lastClockSource = timing.clockSource;
    if (!enabled || state.generationInFlight || atMs == null) return Infinity;
    const hasPreconditions = preconditions != null;
    const blocked = state.nextGenTimeInvalid
      ? "next-generation-time-invalid"
      : state.awaitingNextGenTime
        ? "next-generation-time-unknown"
        : hasPreconditions
          ? preconditionReason(preconditions)
          : null;
    if (blocked) {
      if (state.healthCheckAtMs == null || state.healthCheckAtMs <= atMs) setHealthCheck(atMs);
      return state.healthCheckAtMs == null ? Infinity : Math.max(0, state.healthCheckAtMs - atMs);
    }
    if (state.retryAtMs != null && atMs < state.retryAtMs) {
      return state.retryAtMs - atMs;
    }
    if (state.healthCheckAtMs != null && atMs < state.healthCheckAtMs) {
      return state.healthCheckAtMs - atMs;
    }
    if (state.nextGenTimeMs != null) return Math.max(0, state.dueAtMs - atMs);
    return allowInitialGeneration ? 0 : Infinity;
  };

  const beginGeneration = ({
    nowMs,
    actionTime = null,
    clockSource = null,
    decision = null,
    timeTrusted = true,
    requestStartedAtMs = null,
  } = {}) => {
    const timing = resolveActionTime({ nowMs, actionTime, clockSource }, readNow);
    const atMs = timing.atMs;
    state.lastClockSource = timing.clockSource;
    if (state.generationInFlight) {
      state.lastSkipReason = "generation-in-flight";
      return false;
    }
    if (atMs == null) {
      state.lastSkipReason = "invalid-clock";
      return false;
    }
    if (state.nextGenTimeInvalid) {
      state.lastSkipReason = "next-generation-time-invalid";
      return false;
    }
    if (decision && decision.due !== true) {
      state.lastSkipReason = decision.reason || "not-due";
      return false;
    }
    if (!decision) {
      const due = state.nextGenTimeMs == null
        ? true
        : atMs >= state.dueAtMs && (state.retryAtMs == null || atMs >= state.retryAtMs);
      if (!due) {
        state.lastSkipReason = "not-due";
        return false;
      }
    }
    state.generationInFlight = true;
    state.generationSequence += 1;
    state.lastAttemptAtMs = atMs;
    state.lastGenerationDecisionAtMs = atMs;
    state.lastGenerationRequestStartAtMs = finite(requestStartedAtMs, null);
    state.lastDueToRequestMs = state.dueAtMs == null
      ? null
      : Math.max(0, (state.lastGenerationRequestStartAtMs ?? atMs) - state.dueAtMs);
    state.lastOutcome = "in-flight";
    state.lastReason = "generation-request";
    state.lastSkipReason = null;
    return true;
  };

  const completeGeneration = ({
    nowMs,
    requestStartedAtMs = null,
    responseAtMs = null,
    nextGenTimeMs = null,
    nextGenTimeInvalid = false,
    generatedOrderCount = 0,
  } = {}) => {
    const atMs = readNow(nowMs);
    const requestStartMs = finite(requestStartedAtMs, null)
      ?? state.lastGenerationRequestStartAtMs
      ?? atMs;
    const responseMs = finite(responseAtMs, null) ?? atMs;
    state.generationInFlight = false;
    state.generationCount += 1;
    state.generatedOrderCount = Math.max(0, Math.floor(finite(generatedOrderCount, 0)));
    state.lastGenerationDecisionAtMs = state.lastGenerationDecisionAtMs ?? atMs;
    state.lastGenerationRequestStartAtMs = requestStartMs;
    state.lastGenerationResponseAtMs = responseMs;
    state.lastGenerationAtMs = requestStartMs;
    state.lastOutcome = "success";
    state.lastReason = "generation-success";
    state.lastFailureCategory = null;
    state.retryAtMs = null;
    state.healthCheckAtMs = null;
    state.hasGenerated = true;
    state.firstActionAtMs = null;
    state.generationToFirstActionMs = null;
    state.lastMakeToFinishDelayMs = null;
    state.makeAtByNpcId.clear();
    const invalid = nextGenTimeInvalid || (
      nextGenTimeMs != null
      && nextGenTimeMs !== ""
      && normalizeTime(nextGenTimeMs) == null
    );
    state.nextGenTimeInvalid = invalid;
    const next = invalid ? null : normalizeTime(nextGenTimeMs);
    state.nextGenTimeMs = next;
    state.dueAtMs = next == null ? null : next + CUSTOMER_ORDER_GENERATION_DELAY_MS;
    state.awaitingNextGenTime = !invalid && next == null;
    if (invalid) {
      state.lastReason = "next-generation-time-invalid";
      setHealthCheck(atMs);
    } else if (state.generatedOrderCount === 0) {
      state.retryAtMs = (requestStartMs ?? responseMs ?? atMs) + retryMs;
      state.lastReason = "generation-success-no-new-orders";
      if (next == null) setHealthCheck(atMs);
    } else if (next == null) {
      setHealthCheck(atMs);
    }
    return copySnapshot(state);
  };

  const failGeneration = ({ nowMs, reason = "generation-failed", category = "unknown" } = {}) => {
    const atMs = readNow(nowMs);
    state.generationInFlight = false;
    state.lastOutcome = "failure";
    state.lastReason = reason;
    state.lastFailureCategory = category;
    state.retryAtMs = atMs == null ? null : atMs + retryMs;
    state.healthCheckAtMs = null;
    return copySnapshot(state);
  };

  const recordAction = ({
    nowMs,
    requestStartedAtMs = null,
    requestSequence = null,
    type,
    npcId = null,
  } = {}) => {
    const atMs = readNow(nowMs);
    const requestStartMs = finite(requestStartedAtMs, null) ?? atMs;
    const explicitSequence = nonNegativeInteger(requestSequence);
    const sequence = explicitSequence ?? (state.actionSequence + 1);
    state.actionSequence = Math.max(state.actionSequence, sequence ?? 0);
    const actionType = String(type || "unknown");
    let generationToFirstActionMs = null;
    let makeToFinishDelayMs = null;
    if (state.firstActionAtMs == null) {
      state.firstActionAtMs = requestStartMs;
      generationToFirstActionMs = state.lastGenerationAtMs == null || requestStartMs == null
        ? null
        : Math.max(0, requestStartMs - state.lastGenerationAtMs);
      state.generationToFirstActionMs = generationToFirstActionMs;
    }
    const key = npcId == null ? null : String(npcId);
    if (actionType === "makeFlowerArt" && key != null) state.makeAtByNpcId.set(key, requestStartMs);
    if (actionType === "finishCustomerOrder" && key != null && state.makeAtByNpcId.has(key)) {
      makeToFinishDelayMs = requestStartMs == null
        ? null
        : Math.max(0, requestStartMs - state.makeAtByNpcId.get(key));
      state.lastMakeToFinishDelayMs = makeToFinishDelayMs;
      state.makeAtByNpcId.delete(key);
    }
    state.lastActionAtMs = requestStartMs;
    state.lastActionRequestStartAtMs = requestStartMs;
    state.lastActionRequestSequence = sequence;
    state.lastActionType = actionType;
    state.lastActionNpcId = npcId;
    return {
      latencyMetricBasis: CUSTOMER_ORDER_LATENCY_METRIC_BASIS,
      requestStartAtMs: requestStartMs,
      requestSequence: sequence,
      generationToFirstActionMs,
      makeToFinishDelayMs,
      snapshot: copySnapshot(state),
    };
  };

  return Object.freeze({
    observeSync,
    evaluate,
    dueInMs,
    beginGeneration,
    completeGeneration,
    failGeneration,
    recordAction,
    snapshot() {
      return copySnapshot(state);
    },
  });
}
