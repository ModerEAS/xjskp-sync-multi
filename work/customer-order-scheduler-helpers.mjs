export const CUSTOMER_ORDER_GENERATION_DELAY_MS = 1_001;

export const CUSTOMER_ORDER_HEALTH_CHECK_INTERVAL_MS = 30_000;

export const CUSTOMER_ORDER_SCHEDULER_VERSION = 1;

export const CUSTOMER_ORDER_LATENCY_METRIC_BASIS = "request-start";

export function finite(value, fallback = null) {
  if (value == null || value === "") return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export function nonNegative(value, fallback = 0) {
  return Math.max(0, finite(value, fallback));
}

export function nonNegativeInteger(value) {
  const number = finite(value, null);
  return number != null && Number.isSafeInteger(number) && number >= 0 ? number : null;
}

export function normalizeTime(value) {
  const time = finite(value, null);
  return time != null && time > 0 ? time : null;
}

export function normalizeNpcIdList(value) {
  if (!Array.isArray(value)) return null;
  return [...new Set(value
    .map((npcId) => Number(npcId))
    .filter((npcId) => Number.isSafeInteger(npcId) && npcId > 0))];
}

export function normalizePreconditions(value = {}) {
  const source = value && typeof value === "object" ? value : {};
  const availableNpcIds = normalizeNpcIdList(source.availableNpcIds);
  const pendingOrderCount = nonNegativeInteger(source.pendingOrderCount);
  const availableNpcCount = Object.hasOwn(source, "availableNpcCount")
    ? nonNegativeInteger(source.availableNpcCount)
    : availableNpcIds?.length ?? null;
  return {
    dailyCountKnown: source.dailyCountKnown === true,
    tdyCompletedCount: nonNegativeInteger(source.tdyCompletedCount),
    dailyLimit: nonNegativeInteger(source.dailyLimit),
    pendingOrderCount,
    customerMax: nonNegativeInteger(source.customerMax),
    guestNpcIds: normalizeNpcIdList(source.guestNpcIds) || [],
    availableNpcIds,
    availableNpcCount,
    availableNpcSourceKnown: source.availableNpcSourceKnown === true,
  };
}

export function preconditionReason(preconditions) {
  const value = normalizePreconditions(preconditions);
  // 每日上限来自 c_orderCustomerNpc.$npcMaxDay，部分区服的静态配置里没有这一项，
  // 此时 dailyLimit 永远是 null。旧逻辑把“上限未知”直接判成 unknown，会让顾客单
  // 永久不生成（前端只会看到“顾客处理”，订单数一直是 0）。上限是否已达只有服务端
  // 权威，所以这里改成：上限已知时才做客户端拦截，未知时放行并交给服务端裁决。
  const dailyCapKnown = value.dailyLimit != null;
  if (dailyCapKnown && (!value.dailyCountKnown || value.tdyCompletedCount == null)) {
    return "daily-generation-state-unknown";
  }
  if (value.pendingOrderCount == null) return "pending-order-state-unknown";
  if (value.customerMax == null || value.customerMax < 0) return "customer-max-state-unknown";
  if (value.pendingOrderCount >= value.customerMax) {
    return "customer-max-reached";
  }
  if (
    dailyCapKnown
    && value.tdyCompletedCount + value.pendingOrderCount >= value.dailyLimit
  ) {
    return "daily-generation-limit-reached";
  }
  if (
    !value.availableNpcSourceKnown
    || !value.availableNpcIds
    || value.availableNpcCount == null
    || value.availableNpcCount !== value.availableNpcIds.length
  ) return "available-npc-state-unknown";
  if (!value.availableNpcIds.length) return "no-available-npcs";
  return null;
}

export function initialState() {
  return {
    version: CUSTOMER_ORDER_SCHEDULER_VERSION,
    nextGenTimeMs: null,
    nextGenTimeInvalid: false,
    dueAtMs: null,
    retryAtMs: null,
    healthCheckAtMs: null,
    generationInFlight: false,
    generationSequence: 0,
    generationCount: 0,
    generatedOrderCount: 0,
    lastAttemptAtMs: null,
    lastGenerationDecisionAtMs: null,
    lastGenerationRequestStartAtMs: null,
    lastGenerationResponseAtMs: null,
    lastGenerationAtMs: null,
    lastObservedAtMs: null,
    lastOutcome: "pending",
    lastReason: null,
    lastFailureCategory: null,
    lastSkipReason: null,
    lastClockSource: null,
    lastDueToRequestMs: null,
    hasGenerated: false,
    awaitingNextGenTime: false,
    firstActionAtMs: null,
    generationToFirstActionMs: null,
    lastActionAtMs: null,
    lastActionRequestStartAtMs: null,
    lastActionRequestSequence: null,
    actionSequence: 0,
    lastActionType: null,
    lastActionNpcId: null,
    lastMakeToFinishDelayMs: null,
    makeAtByNpcId: new Map(),
  };
}

export function copySnapshot(state) {
  return {
    version: state.version,
    latencyMetricBasis: CUSTOMER_ORDER_LATENCY_METRIC_BASIS,
    nextGenTimeMs: state.nextGenTimeMs,
    nextGenTimeInvalid: state.nextGenTimeInvalid,
    dueAtMs: state.dueAtMs,
    retryAtMs: state.retryAtMs,
    healthCheckAtMs: state.healthCheckAtMs,
    generationInFlight: state.generationInFlight,
    generationSequence: state.generationSequence,
    generationCount: state.generationCount,
    generatedOrderCount: state.generatedOrderCount,
    lastAttemptAtMs: state.lastAttemptAtMs,
    lastGenerationDecisionAtMs: state.lastGenerationDecisionAtMs,
    lastGenerationRequestStartAtMs: state.lastGenerationRequestStartAtMs,
    lastGenerationResponseAtMs: state.lastGenerationResponseAtMs,
    lastGenerationAtMs: state.lastGenerationAtMs,
    lastObservedAtMs: state.lastObservedAtMs,
    lastOutcome: state.lastOutcome,
    lastReason: state.lastReason,
    lastFailureCategory: state.lastFailureCategory,
    lastSkipReason: state.lastSkipReason,
    clockSource: state.lastClockSource,
    dueToRequestMs: state.lastDueToRequestMs,
    hasGenerated: state.hasGenerated,
    awaitingNextGenTime: state.awaitingNextGenTime,
    firstActionAtMs: state.firstActionAtMs,
    generationToFirstActionMs: state.generationToFirstActionMs,
    lastActionAtMs: state.lastActionAtMs,
    lastActionRequestStartAtMs: state.lastActionRequestStartAtMs,
    lastActionRequestSequence: state.lastActionRequestSequence,
    actionSequence: state.actionSequence,
    lastActionType: state.lastActionType,
    lastActionNpcId: state.lastActionNpcId,
    lastMakeToFinishDelayMs: state.lastMakeToFinishDelayMs,
  };
}

export function resolveActionTime({ nowMs, actionTime, clockSource }, readNow) {
  const action = actionTime && typeof actionTime === "object" ? actionTime : null;
  const hasActionNow = action && Object.hasOwn(action, "nowMs");
  const rawNowMs = hasActionNow ? action.nowMs : nowMs;
  const atMs = rawNowMs === undefined ? readNow() : finite(rawNowMs, null);
  return {
    atMs,
    clockSource: action?.clockSource || clockSource || null,
  };
}

export function isInvalidNextGenTime(input, rawValue) {
  if (input?.nextGenTimeInvalid === true) return true;
  if (!Object.hasOwn(input || {}, "nextGenTimeMs")) return false;
  return rawValue != null && rawValue !== "" && normalizeTime(rawValue) == null;
}
