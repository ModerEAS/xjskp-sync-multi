import {
  selectEarliestStoredOrder,
  summarizeTeamOrder,
  TEAM_ORDER_IFACES,
} from "./team-order-state.mjs";

export const TEAM_ORDER_LIMITS = Object.freeze({
  safetyMarginMs: 1_500,
  hardTimeoutMs: 55_000,
  maxRequests: 400,
  maxSameState: 8,
});

const ARCHIVE_CALL_TIMEOUT_MS = 2_000;
const MAX_ARCHIVE_START_ATTEMPTS = 2;
const SENSITIVE_TEXT_PATTERN =
  /\b(?:token|cookie|authorization|password|session(?:id)?|credential|login)\b(?=\s|[:=]|$)/i;

function safeText(value) {
  if (value == null) return value;
  const text = String(value);
  return SENSITIVE_TEXT_PATTERN.test(text) ? "[REDACTED]" : text;
}

function safeErrorSummary(error) {
  if (error == null) return null;
  if (typeof error !== "object") {
    return { message: safeText(error) };
  }
  const summary = {};
  for (const key of [
    "name",
    "message",
    "code",
    "status",
    "statusCode",
    "reason",
  ]) {
    if (!Object.hasOwn(error, key) && !(key in error)) continue;
    const value = error[key];
    if (value == null) continue;
    summary[key] =
      typeof value === "string" ? safeText(value) : value;
  }
  return Object.keys(summary).length > 0
    ? summary
    : { message: safeText(String(error)) };
}

function getOrder(syncValue) {
  return syncValue?.orderTeamTot?.orderTeam || null;
}

function storedOrdersOf(syncValue) {
  return getOrder(syncValue)?.storedOrders || null;
}

function isValidArchiveTime(value) {
  if (value instanceof Date) {
    return Number.isFinite(value.getTime());
  }
  if (typeof value === "number") {
    return Number.isFinite(value);
  }
  if (typeof value === "string") {
    const text = value.trim();
    return text.length > 0 && Number.isFinite(Date.parse(text));
  }
  return false;
}

function firstValidArchiveTime(...values) {
  for (const value of values) {
    if (isValidArchiveTime(value)) return value;
  }
  return null;
}

function archiveIdentityOf(syncValue, storedOrder, {
  profileId,
  uid,
  trigger,
}) {
  const order = getOrder(syncValue);
  const startTime = firstValidArchiveTime(
    order?.startTime,
    storedOrder?.startTime,
  );
  const activeTime = firstValidArchiveTime(
    order?.activeTime,
    storedOrder?.activeTime,
  );
  const createdTime = firstValidArchiveTime(
    order?.createTime,
    order?.createdTime,
    storedOrder?.createTime,
    storedOrder?.createdTime,
  );
  if (startTime == null || (activeTime == null && createdTime == null)) {
    return null;
  }
  return {
    profileId,
    uid,
    startTime,
    activeTime,
    createdTime,
    trigger,
  };
}

function stableChallengeIdentityKey(syncValue, storedOrder, identity) {
  const value = archiveIdentityOf(syncValue, storedOrder, {
    ...identity,
    trigger: null,
  });
  if (!value) return null;
  const stablePart = (part) => {
    if (part instanceof Date) return `date:${part.toISOString()}`;
    return `${typeof part}:${String(part ?? "")}`;
  };
  return JSON.stringify([
    stablePart(value.profileId),
    stablePart(value.uid),
    stablePart(value.startTime),
    stablePart(value.activeTime ?? value.createdTime),
  ]);
}

function isAlreadyReceivedMessage(value) {
  const text = String(value ?? "");
  return /already\s+(?:(?:been\s+)?received|claimed)|已(?:经)?领取|领取过|已领/i.test(text);
}

function stateSignature(summary) {
  return JSON.stringify([
    summary.status,
    summary.effectiveStatus,
    summary.startTime,
    summary.orderNum,
    summary.flowerId,
    summary.need,
  ]);
}

function explicitProgressChanged(beforeOrder, afterOrder) {
  return beforeOrder?.remainingNum != null
    && afterOrder?.remainingNum != null
    && beforeOrder.remainingNum !== afterOrder.remainingNum;
}

function actionResponseConfirmed(
  action,
  before,
  after,
  beforeOrder,
  afterOrder,
) {
  if (!["submit", "refresh"].includes(action)) {
    return stateSignature(after) !== stateSignature(before);
  }
  if (!afterOrder || typeof afterOrder !== "object") return false;
  if (
    (after.status != null && after.status !== before.status)
    || (
      after.effectiveStatus != null
      && after.effectiveStatus !== before.effectiveStatus
    )
    || (after.orderNum != null && after.orderNum !== before.orderNum)
  ) {
    return true;
  }
  if (explicitProgressChanged(beforeOrder, afterOrder)) return true;
  return action === "refresh"
    && after.flowerId != null
    && after.flowerId !== before.flowerId;
}

function eventFields(before, after = null) {
  return {
    orderNumBefore: before?.orderNum ?? null,
    orderNumAfter: after?.orderNum ?? before?.orderNum ?? null,
    flowerId: before?.flowerId ?? after?.flowerId ?? null,
    flowerName: before?.flowerName ?? after?.flowerName ?? null,
    need: before?.need ?? after?.need ?? null,
    inventoryBefore: before?.have ?? null,
    inventoryAfter: after?.have ?? before?.have ?? null,
  };
}

function responseHasTeamState(result) {
  return Boolean(
    result
      && typeof result === "object"
      && result.value
      && typeof result.value === "object"
      && result.value.orderTeamTot
      && typeof result.value.orderTeamTot === "object"
      && Object.hasOwn(result.value.orderTeamTot, "orderTeam"),
  );
}

function finalStatusFor(reason) {
  if (["server-ended", "order-max-reached", "accepted", "restored"].includes(reason)) {
    return "completed";
  }
  if (reason === "experience-guard") return "protected";
  if (
    reason === "user-stop"
  ) {
    return "user-stopped";
  }
  if (
    reason === "aborted"
    || reason.endsWith("-stop")
    || reason.includes("stop")
  ) {
    return "stopped";
  }
  if (reason === "idle") return "idle";
  return "degraded";
}

function createRefreshLimiter({
  maximum,
  monotonicMs,
  sleep,
  beforeWait,
  timestamps,
}) {
  const windowMs = 1_000;

  return {
    async acquire() {
      while (true) {
        const stop = await beforeWait();
        if (stop) return stop;
        const current = monotonicMs();
        const rollingTimestamps = timestamps();
        while (
          rollingTimestamps.length > 0
          && current - rollingTimestamps[0] >= windowMs
        ) {
          rollingTimestamps.shift();
        }
        if (rollingTimestamps.length < maximum) {
          rollingTimestamps.push(current);
          return null;
        }
        const waitMs = Math.max(
          1,
          windowMs - (current - rollingTimestamps[0]),
        );
        await sleep(waitMs);
      }
    },
  };
}

function shouldFinishArchive(reason) {
  return [
    "server-ended",
    "order-max-reached",
    "hard-timeout",
    "request-limit",
    "same-state-limit",
    "unknown-status",
    "missing-order-config",
    "runner-error",
  ].includes(reason)
    || reason === "aborted"
    || reason === "fatal-error"
    || reason === "user-stop"
    || reason.endsWith("-stop");
}

function normalizeStopReason(marker) {
  if (!marker) return null;
  if (typeof marker === "string") return marker;
  return marker.reason || marker.message || "user-stop";
}

export function createTeamOrderRunner(deps = {}) {
  const {
    profileId,
    uid,
    request,
    mergeSync,
    refreshTruth,
    getExperienceGuard,
    createArchive,
    nowMs,
    monotonicMs,
    sleep,
    archiveMonotonicMs = () => globalThis.performance.now(),
    archiveSleep = (milliseconds) => new Promise(
      (resolve) => setTimeout(resolve, milliseconds),
    ),
    archiveCallTimeoutMs = ARCHIVE_CALL_TIMEOUT_MS,
    signal = null,
    shouldStop,
  } = deps;

  let inFlight = null;
  let stopReason = null;
  let transportLane = null;
  let challengeSafety = null;
  let resultInDoubt = null;

  function createChallengeSafety(identityKey = null) {
    const startedMonotonicMs = monotonicMs();
    return {
      identityKey,
      requestCount: 0,
      sameStateCount: 0,
      hardDeadlineMonotonicMs:
        startedMonotonicMs + TEAM_ORDER_LIMITS.hardTimeoutMs,
      serverDeadlineMonotonicMs: null,
      refreshTimestamps: [],
      storeAttempted: false,
    };
  }

  async function externalStopReason() {
    if (stopReason) return stopReason;
    if (signal?.aborted) return "aborted";
    try {
      return normalizeStopReason(await shouldStop?.());
    } catch (error) {
      return `stop-check-failed:${safeText(error?.message || error)}`;
    }
  }

  function beginTransport(kind, invoke) {
    if (transportLane && !transportLane.settled) return null;
    const controller = new AbortController();
    const operation = {
      kind,
      controller,
      settled: false,
      quarantined: false,
      value: undefined,
      error: null,
    };
    transportLane = operation;

    const settle = (field, value) => {
      operation[field] = value;
      operation.settled = true;
      if (transportLane === operation) transportLane = null;
    };

    let source;
    try {
      source = invoke({ signal: controller.signal });
    } catch (error) {
      settle("error", error);
      return operation;
    }
    Promise.resolve(source).then(
      (value) => settle("value", value),
      (error) => settle("error", error),
    );
    return operation;
  }

  async function waitForTransport(operation, deadlineState) {
    if (!operation) {
      return { kind: "blocked", reason: "transport-in-doubt" };
    }

    // Let already-fulfilled Promises publish their result before advancing the
    // injected monotonic clock.
    await Promise.resolve();
    while (!operation.settled) {
      const stop = await externalStopReason();
      if (operation.settled) break;
      const deadline = deadlineState();
      const reason = stop || deadline.reason;
      if (reason) {
        operation.quarantined = true;
        operation.controller.abort(reason);
        return { kind: "pending", reason };
      }
      const waitMs = Math.max(1, Math.min(50, deadline.remainingMs));
      await sleep(waitMs);
    }

    if (operation.error != null) {
      return { kind: "error", error: operation.error };
    }
    return { kind: "response", value: operation.value };
  }

  function stateOptions(config, context) {
    return {
      config,
      nowMs: nowMs(),
      flowerNames: context.flowerNames || context.nameMap || {},
    };
  }

  function summarize(syncValue, config, context) {
    return summarizeTeamOrder(syncValue, stateOptions(config, context));
  }

  function experienceGuard(syncValue) {
    try {
      return getExperienceGuard?.(syncValue) || {
        blocked: false,
        reasonText: null,
      };
    } catch (error) {
      return {
        blocked: true,
        reasonText: `experience-guard-error:${safeText(error?.message || error)}`,
      };
    }
  }

  async function runLocked(syncValue, context = {}) {
    const config = context.config;
    const capability = context.capability || { ready: true };
    const result = {
      syncValue,
      handled: false,
      actionCount: 0,
      submittedCount: 0,
      refreshedCount: 0,
      finalReason: "idle",
      capability,
      archiveErrors: [],
    };
    if (transportLane && !transportLane.settled) {
      result.finalReason = "transport-in-doubt";
      return result;
    }
    let currentSync = syncValue;
    const provisionalSafety = createChallengeSafety();
    let safety = resultInDoubt?.safety || provisionalSafety;
    let archive = null;
    let archiveStarted = false;
    let archiveStartAttempts = 0;
    let archiveCreationAttempted = false;
    let archiveQuarantined = false;
    let archiveOperation = null;
    let archiveWorker = null;
    let archiveWorkVersion = 0;
    let archiveCloseRequested = false;
    let archiveCloseDeadlineMs = null;
    let archiveFinishValue = null;
    let archiveFinishAttempted = false;
    let archiveFlushAttempted = false;
    const pendingArchiveEvents = [];

    function adoptChallengeSafety(candidateSync, candidateStoredOrder = null) {
      const identityKey = stableChallengeIdentityKey(
        candidateSync,
        candidateStoredOrder,
        { profileId, uid },
      );
      if (!identityKey) {
        if (challengeSafety) {
          safety = challengeSafety;
        } else {
          challengeSafety = safety;
        }
        return safety;
      }
      if (challengeSafety?.identityKey === identityKey) {
        safety = challengeSafety;
        return safety;
      }

      const nextSafety = safety.identityKey == null
        ? {
            ...safety,
            identityKey,
          }
        : createChallengeSafety(identityKey);
      challengeSafety = nextSafety;
      safety = nextSafety;
      return safety;
    }

    function deadlineState() {
      const remainingMs =
        safety.hardDeadlineMonotonicMs - monotonicMs();
      return {
        reason: remainingMs <= 0 ? "hard-timeout" : null,
        remainingMs: Math.max(0, remainingMs),
      };
    }

    function observeServerDeadline(summary) {
      if (summary?.startTimeMs == null) return;
      const durationMs = Math.max(0, Number(config?.durationSeconds) * 1_000);
      if (!Number.isFinite(durationMs) || durationMs <= 0) return;
      const remainingEpochMs =
        summary.startTimeMs
        + durationMs
        - TEAM_ORDER_LIMITS.safetyMarginMs
        - nowMs();
      const candidate =
        monotonicMs() + remainingEpochMs;
      safety.serverDeadlineMonotonicMs =
        safety.serverDeadlineMonotonicMs == null
          ? candidate
          : Math.min(safety.serverDeadlineMonotonicMs, candidate);
    }

    const initialSummary = summarize(currentSync, config, context);
    let storedOrder = initialSummary.effectiveStatus === 0
      ? selectEarliestStoredOrder(storedOrdersOf(currentSync), nowMs())
      : null;
    if (resultInDoubt) {
      const incomingIdentityKey = stableChallengeIdentityKey(
        currentSync,
        storedOrder,
        { profileId, uid },
      );
      const pendingIdentityKey = resultInDoubt.safety?.identityKey || null;
      const incomingIsTerminal =
        initialSummary.effectiveStatus === 0 && !storedOrder;
      const incomingProvesNewIdentity = Boolean(
        pendingIdentityKey
          && incomingIdentityKey
          && pendingIdentityKey !== incomingIdentityKey,
      );
      if (incomingIsTerminal || incomingProvesNewIdentity) {
        resultInDoubt = null;
        challengeSafety = null;
        safety = provisionalSafety;
      }
    }
    if (!resultInDoubt) {
      adoptChallengeSafety(currentSync, storedOrder);
    }
    observeServerDeadline(initialSummary);
    if (
      !resultInDoubt
      && initialSummary.effectiveStatus === 0
      && !storedOrder
    ) {
      challengeSafety = null;
      return result;
    }

    function recordArchiveFailure(method, kind, error = null) {
      const message = kind === "timeout"
        ? `archive ${method} timed out after ${archiveCallTimeoutMs}ms`
        : safeText(error?.message || error || `archive ${method} failed`);
      result.archiveErrors.push({ method, kind, message });
    }

    async function archiveCall(method, value) {
      if (
        archiveQuarantined
        || !archive
        || typeof archive[method] !== "function"
      ) {
        return { kind: "skipped" };
      }
      if (archiveOperation && !archiveOperation.settled) {
        archiveQuarantined = true;
        return { kind: "pending" };
      }

      const operation = {
        settled: false,
        error: null,
      };
      archiveOperation = operation;
      const settle = (error = null) => {
        operation.error = error;
        operation.settled = true;
        if (archiveOperation === operation) archiveOperation = null;
      };

      try {
        const source = archive[method](value);
        Promise.resolve(source).then(
          () => settle(),
          (error) => settle(error),
        );
      } catch (error) {
        settle(error);
      }

      await Promise.resolve();
      const deadline =
        archiveMonotonicMs() + archiveCallTimeoutMs;
      while (!operation.settled) {
        const effectiveDeadline = archiveCloseDeadlineMs == null
          ? deadline
          : Math.min(deadline, archiveCloseDeadlineMs);
        const remainingMs = effectiveDeadline - archiveMonotonicMs();
        if (remainingMs <= 0) {
          archiveQuarantined = true;
          recordArchiveFailure(method, "timeout");
          return { kind: "pending" };
        }
        await archiveSleep(Math.max(1, Math.min(50, remainingMs)));
      }
      if (operation.error == null) return { kind: "success" };
      if (method === "append") {
        archiveQuarantined = true;
        recordArchiveFailure(method, "error", operation.error);
      }
      return { kind: "error", error: operation.error };
    }

    async function drainArchiveQueue() {
      if (archiveQuarantined || !archive) return;

      if (!archiveStarted) {
        archiveStartAttempts += 1;
        const started = await archiveCall("start", {
          trigger: context.trigger || "unknown",
          initialOrderNum: initialSummary.orderNum,
        });
        if (started.kind !== "success") {
          if (
            started.kind === "error"
            && archiveStartAttempts >= MAX_ARCHIVE_START_ATTEMPTS
          ) {
            archiveQuarantined = true;
            recordArchiveFailure("start", "error", started.error);
          }
          return;
        }
        archiveStarted = true;
      }

      while (!archiveQuarantined && pendingArchiveEvents.length > 0) {
        const appended = await archiveCall(
          "append",
          pendingArchiveEvents[0],
        );
        if (appended.kind === "pending") return;
        pendingArchiveEvents.shift();
        if (appended.kind === "error") return;
      }

      if (!archiveCloseRequested || archiveQuarantined) return;
      if (archiveFinishValue != null && !archiveFinishAttempted) {
        archiveFinishAttempted = true;
        const finished = await archiveCall("finish", archiveFinishValue);
        if (finished.kind === "pending") return;
      }
      if (!archiveFlushAttempted && !archiveQuarantined) {
        archiveFlushAttempted = true;
        await archiveCall("flush");
      }
    }

    function startArchiveWorker() {
      if (archiveWorker || archiveQuarantined || !archive) return;
      const workVersion = archiveWorkVersion;
      let worker;
      worker = Promise.resolve()
        .then(() => drainArchiveQueue())
        .catch(() => {
          archiveQuarantined = true;
        })
        .finally(() => {
          if (archiveWorker === worker) archiveWorker = null;
          if (
            !archiveQuarantined
            && archiveWorkVersion > workVersion
          ) {
            startArchiveWorker();
          }
        });
      archiveWorker = worker;
    }

    function queueArchiveWork() {
      archiveWorkVersion += 1;
      startArchiveWorker();
    }

    function ensureArchive() {
      if (archiveQuarantined) return false;
      if (!archive) {
        if (archiveCreationAttempted) return false;
        const identity = archiveIdentityOf(currentSync, storedOrder, {
          profileId,
          uid,
          trigger: context.trigger || "unknown",
        });
        if (!identity) return false;
        archiveCreationAttempted = true;
        try {
          archive = createArchive?.(identity) || null;
        } catch {
          archive = null;
        }
        if (!archive) return false;
      }
      queueArchiveWork();
      return true;
    }

    function append(event) {
      pendingArchiveEvents.push(event);
      ensureArchive();
    }

    async function waitForBusinessEvents() {
      if (
        archiveQuarantined
        || pendingArchiveEvents.length === 0
      ) {
        return;
      }
      while (
        !archiveQuarantined
        && pendingArchiveEvents.length > 0
      ) {
        queueArchiveWork();
        const worker = archiveWorker;
        if (!worker) return;
        await worker.catch(() => {});
      }
    }

    async function waitForArchiveClose() {
      await Promise.resolve();
      while (archiveWorker && !archiveQuarantined) {
        const remainingMs =
          archiveCloseDeadlineMs - archiveMonotonicMs();
        if (remainingMs <= 0) {
          archiveQuarantined = true;
          break;
        }
        await archiveSleep(Math.max(1, Math.min(50, remainingMs)));
        await Promise.resolve();
      }
    }

    function recordStop(reason, before = null) {
      append({
        action: "stop",
        status: reason === "experience-guard" ? "experience-guard" : "stopped",
        reason,
        ...eventFields(before),
      });
    }

    async function refreshTruthOnce(action, before) {
      const stop = await externalStopReason();
      if (stop) return { kind: "stop", reason: stop };
      const operation = beginTransport("refreshTruth", (options) => refreshTruth(
        currentSync,
        `team-order:${action}:confirm`,
        options,
      ));
      const transported = await waitForTransport(operation, deadlineState);
      if (transported.kind === "blocked" || transported.kind === "pending") {
        return { kind: "stop", reason: transported.reason };
      }
      if (transported.kind === "error") {
        append({
          action: "failure",
          status: "failure",
          reason: `${action}-truth-refresh`,
          error: safeErrorSummary(transported.error),
          ...eventFields(before),
        });
        return { kind: "refresh-error", error: transported.error };
      }
      const refreshed = transported.value;
      if (refreshed && typeof refreshed === "object") {
        currentSync = refreshed;
        result.syncValue = currentSync;
        adoptChallengeSafety(currentSync);
        const after = summarize(currentSync, config, context);
        observeServerDeadline(after);
        ensureArchive();
      }
      return { kind: "refreshed", syncValue: currentSync };
    }

    async function resyncAfterUnknown(action, before, error) {
      resultInDoubt = {
        action,
        before,
        syncValue: currentSync,
        safety,
      };
      append({
        action,
        status: "timeout",
        reason: "request-result-unknown",
        ...eventFields(before),
      });
      append({
        action: "failure",
        status: "timeout",
        reason: action,
        error: safeErrorSummary(error),
        ...eventFields(before),
      });
      const stop = await externalStopReason();
      if (stop) {
        return { kind: "stop", reason: stop, syncValue: currentSync };
      }
      const refreshed = await refreshTruthOnce(action, before);
      if (refreshed.kind === "stop") {
        return refreshed;
      }
      if (refreshed.kind === "refresh-error") {
        resultInDoubt.syncValue = currentSync;
        resultInDoubt.safety = safety;
        return {
          kind: "in-doubt",
          reason: "result-in-doubt",
          syncValue: currentSync,
        };
      }
      resultInDoubt = null;
      const after = summarize(currentSync, config, context);
      const limitReason = activeLimitReason(after);
      if (limitReason) {
        return {
          kind: "limit",
          reason: limitReason,
          syncValue: currentSync,
        };
      }
      if (stateSignature(after) === stateSignature(before)) {
        safety.sameStateCount += 1;
        if (safety.sameStateCount >= TEAM_ORDER_LIMITS.maxSameState) {
          return {
            kind: "limit",
            reason: "same-state-limit",
            syncValue: currentSync,
          };
        }
      } else {
        safety.sameStateCount = 0;
      }
      return {
        kind: "resynced",
        reason: "request-timeout-resynced",
        syncValue: currentSync,
      };
    }

    async function requestOnce(action, iface, args) {
      const stop = await externalStopReason();
      if (stop) return { kind: "stop", reason: stop };
      await waitForBusinessEvents();
      const stoppedAfterArchive = await externalStopReason();
      if (stoppedAfterArchive) {
        return { kind: "stop", reason: stoppedAfterArchive };
      }
      const deadline = deadlineState();
      if (deadline.reason) {
        return { kind: "limit", reason: deadline.reason };
      }
      if (safety.sameStateCount >= TEAM_ORDER_LIMITS.maxSameState) {
        return { kind: "limit", reason: "same-state-limit" };
      }
      if (safety.requestCount >= TEAM_ORDER_LIMITS.maxRequests) {
        return { kind: "limit", reason: "request-limit" };
      }

      if (action === "store") safety.storeAttempted = true;
      safety.requestCount += 1;
      result.actionCount += 1;
      const operation = beginTransport("request", (options) => request(
        iface,
        args,
        `team-order:${action}`,
        options,
      ));
      const transported = await waitForTransport(operation, deadlineState);
      if (transported.kind === "blocked" || transported.kind === "pending") {
        return { kind: "stop", reason: transported.reason };
      }
      if (transported.kind === "error") {
        const stoppedAfterError = await externalStopReason();
        if (stoppedAfterError) {
          return { kind: "stop", reason: stoppedAfterError };
        }
        return { kind: "error", error: transported.error };
      }
      return { kind: "response", response: transported.value };
    }

    async function mergeActionResponse(action, before, response) {
      const beforeOrder = { ...(getOrder(currentSync) || {}) };
      currentSync = mergeSync(currentSync, response.value);
      result.syncValue = currentSync;
      if (safety.identityKey == null) {
        adoptChallengeSafety(currentSync);
      }
      const after = summarize(currentSync, config, context);
      observeServerDeadline(after);
      ensureArchive();
      const afterOrder = getOrder(currentSync);
      const changed = actionResponseConfirmed(
        action,
        before,
        after,
        beforeOrder,
        afterOrder,
      );
      if (["submit", "refresh"].includes(action) && !changed) {
        return resyncAfterUnknown(
          action,
          before,
          new Error(`Team order ${action} response was not confirmed`),
        );
      }
      append({
        action,
        status: changed ? "success" : "unchanged",
        ...eventFields(before, after),
      });
      return {
        kind: "response",
        changed,
        before,
        after,
        syncValue: currentSync,
      };
    }

    async function executeAction(action, iface, args, before) {
      const requested = await requestOnce(action, iface, args);
      if (requested.kind === "stop" || requested.kind === "limit") {
        return requested;
      }
      if (requested.kind === "error") {
        return resyncAfterUnknown(action, before, requested.error);
      }
      const response = requested.response;
      if (response?.errMsg) {
        append({
          action: "failure",
          status: "server-rejected",
          reason: action,
          error: safeErrorSummary({
            message: response.errMsg,
            code: response.dsName || undefined,
          }),
          ...eventFields(before),
        });
        return { kind: "failed", reason: "server-rejected" };
      }
      if (!responseHasTeamState(response)) {
        return resyncAfterUnknown(
          action,
          before,
          new Error("Team order response state is unknown"),
        );
      }

      return mergeActionResponse(action, before, response);
    }

    async function confirmSettlementTruth(before, error, rejected) {
      resultInDoubt = {
        action: "settle",
        before,
        syncValue: currentSync,
        safety,
      };
      append({
        action: "failure",
        status: rejected ? "server-rejected" : "timeout",
        reason: "settle",
        error: safeErrorSummary(error),
        ...eventFields(before),
      });
      const refreshed = await refreshTruthOnce("settle", before);
      if (refreshed.kind === "stop") return refreshed;
      if (refreshed.kind === "refresh-error") {
        resultInDoubt.syncValue = currentSync;
        resultInDoubt.safety = safety;
        return { kind: "in-doubt", reason: "result-in-doubt" };
      }
      resultInDoubt = null;
      const after = summarize(currentSync, config, context);
      if (after.effectiveStatus !== 3) {
        append({
          action: "settle",
          status: "success",
          reason: "idempotent-confirmed",
          ...eventFields(before, after),
        });
        return { kind: "settlement", reason: "server-ended", after };
      }
      return {
        kind: "settlement",
        reason: rejected ? "server-rejected" : "settlement-unconfirmed",
        after,
      };
    }

    async function executeSettlement(before) {
      const requested = await requestOnce(
        "settle",
        TEAM_ORDER_IFACES.recvRwd,
        {},
      );
      if (requested.kind === "stop" || requested.kind === "limit") {
        return requested;
      }
      if (requested.kind === "error") {
        return confirmSettlementTruth(before, requested.error, false);
      }
      const response = requested.response;
      if (response?.errMsg) {
        if (isAlreadyReceivedMessage(response.errMsg)) {
          return confirmSettlementTruth(
            before,
            {
              message: response.errMsg,
              code: response.dsName || undefined,
            },
            true,
          );
        }
        append({
          action: "failure",
          status: "server-rejected",
          reason: "settle",
          error: safeErrorSummary({
            message: response.errMsg,
            code: response.dsName || undefined,
          }),
          ...eventFields(before),
        });
        return { kind: "failed", reason: "server-rejected" };
      }
      if (!responseHasTeamState(response)) {
        return confirmSettlementTruth(
          before,
          new Error("Team order response state is unknown"),
          false,
        );
      }
      return mergeActionResponse("settle", before, response);
    }

    function activeLimitReason(before) {
      observeServerDeadline(before);
      const currentMonotonicMs = monotonicMs();
      if (currentMonotonicMs >= safety.hardDeadlineMonotonicMs) {
        return "hard-timeout";
      }
      if (
        safety.serverDeadlineMonotonicMs != null
        && currentMonotonicMs >= safety.serverDeadlineMonotonicMs
      ) {
        return "server-window-ended";
      }
      if (
        before.orderNum != null
        && before.orderNum > config.maxOrderNum
      ) {
        return "order-max-reached";
      }
      if (safety.requestCount >= TEAM_ORDER_LIMITS.maxRequests) {
        return "request-limit";
      }
      if (safety.sameStateCount >= TEAM_ORDER_LIMITS.maxSameState) {
        return "same-state-limit";
      }
      return null;
    }

    function accountConfirmedState(before, after) {
      if (stateSignature(after) !== stateSignature(before)) {
        safety.sameStateCount = 0;
        return null;
      }
      safety.sameStateCount += 1;
      return safety.sameStateCount >= TEAM_ORDER_LIMITS.maxSameState
        ? "same-state-limit"
        : null;
    }

    const refreshLimiter = createRefreshLimiter({
      maximum: Math.max(1, Number(config.refreshPerSecond) || 1),
      monotonicMs,
      sleep,
      beforeWait: externalStopReason,
      timestamps: () => safety.refreshTimestamps,
    });

    async function finishWith(reason) {
      result.finalReason = reason;
      result.syncValue = currentSync;
      return result;
    }

    try {
      result.handled = true;
      ensureArchive();

      if (resultInDoubt) {
        const pending = resultInDoubt;
        currentSync = pending.syncValue || currentSync;
        result.syncValue = currentSync;
        safety = pending.safety || safety;
        const pendingLimit = activeLimitReason(
          summarize(currentSync, config, context),
        );
        if (pendingLimit) {
          recordStop(pendingLimit, pending.before);
          return finishWith(pendingLimit);
        }
        const refreshed = await refreshTruthOnce(
          pending.action,
          pending.before,
        );
        if (refreshed.kind === "stop") {
          recordStop(refreshed.reason, pending.before);
          return finishWith(refreshed.reason);
        }
        if (refreshed.kind === "refresh-error") {
          resultInDoubt.syncValue = currentSync;
          resultInDoubt.safety = safety;
          return finishWith("result-in-doubt");
        }
        resultInDoubt = null;
        const refreshedSummary = summarize(currentSync, config, context);
        storedOrder = refreshedSummary.effectiveStatus === 0
          ? selectEarliestStoredOrder(storedOrdersOf(currentSync), nowMs())
          : null;
      }

      if (storedOrder) {
        const before = summarize(currentSync, config, context);
        const restored = await executeAction(
          "restore",
          TEAM_ORDER_IFACES.takeStoredOrder,
          { npcId: storedOrder.npcId },
          before,
        );
        if (restored.kind === "stop" || restored.kind === "limit") {
          recordStop(restored.reason, before);
          return finishWith(restored.reason);
        }
        if (restored.kind === "resynced" || restored.kind === "in-doubt") {
          return finishWith(restored.reason);
        }
        if (restored.kind === "failed") {
          return finishWith(restored.reason);
        }
        const restoredLimit = accountConfirmedState(
          restored.before,
          restored.after,
        );
        if (restoredLimit) {
          recordStop(restoredLimit, restored.after);
          return finishWith(restoredLimit);
        }
      }

      while (true) {
        const stop = await externalStopReason();
        const before = summarize(currentSync, config, context);
        if (stop) {
          recordStop(stop, before);
          return finishWith(stop);
        }

        if (before.effectiveStatus === 0) {
          return finishWith(result.actionCount > 0 ? "server-ended" : "idle");
        }

        if (before.effectiveStatus === 1) {
          const guard = experienceGuard(currentSync);
          if (guard.blocked) {
            if (!safety.storeAttempted) {
              const stored = await executeAction(
                "store",
                TEAM_ORDER_IFACES.storeOrder,
                {},
                before,
              );
              if (stored.kind === "stop" || stored.kind === "limit") {
                recordStop(stored.reason, before);
                return finishWith(stored.reason);
              }
              if (stored.kind === "response") {
                const storedLimit = accountConfirmedState(
                  stored.before,
                  stored.after,
                );
                if (storedLimit) {
                  recordStop(storedLimit, stored.after);
                  return finishWith(storedLimit);
                }
              }
            }
            recordStop("experience-guard", before);
            return finishWith("experience-guard");
          }

          const accepted = await executeAction(
            "accept",
            TEAM_ORDER_IFACES.takeOrder,
            { isAgree: true, isCost: false },
            before,
          );
          if (accepted.kind === "stop" || accepted.kind === "limit") {
            recordStop(accepted.reason, before);
            return finishWith(accepted.reason);
          }
          if (
            accepted.kind === "resynced"
            || accepted.kind === "in-doubt"
            || accepted.kind === "failed"
          ) {
            return finishWith(accepted.reason);
          }
          const acceptedLimit = accountConfirmedState(
            accepted.before,
            accepted.after,
          );
          if (acceptedLimit) {
            recordStop(acceptedLimit, accepted.after);
            return finishWith(acceptedLimit);
          }
          if (!accepted.changed) {
            return finishWith("accept-unconfirmed");
          }
          continue;
        }

        if (before.effectiveStatus === 3) {
          const guard = experienceGuard(currentSync);
          if (guard.blocked) {
            recordStop("experience-guard", before);
            return finishWith("experience-guard");
          }
          const settled = await executeSettlement(before);
          if (settled.kind === "stop" || settled.kind === "limit") {
            recordStop(settled.reason, before);
            return finishWith(settled.reason);
          }
          if (
            ["response", "settlement"].includes(settled.kind)
            && settled.after
          ) {
            const settledLimit = accountConfirmedState(
              before,
              settled.after,
            );
            if (settledLimit) {
              recordStop(settledLimit, settled.after);
              return finishWith(settledLimit);
            }
          }
          if (
            settled.kind === "settlement"
            || settled.kind === "in-doubt"
            || settled.kind === "failed"
          ) {
            return finishWith(settled.reason);
          }
          return finishWith(
            settled.after.effectiveStatus === 3
              ? "settlement-unconfirmed"
              : "server-ended",
          );
        }

        if (before.effectiveStatus !== 2) {
          append({
            action: "failure",
            status: "failure",
            reason: "unknown-status",
            ...eventFields(before),
          });
          return finishWith("unknown-status");
        }

        const limitReason = activeLimitReason(before);
        if (limitReason) {
          recordStop(limitReason, before);
          return finishWith(limitReason);
        }
        if (!config.orders.get(before.orderNum)) {
          append({
            action: "failure",
            status: "failure",
            reason: "missing-order-config",
            ...eventFields(before),
          });
          return finishWith("missing-order-config");
        }
        const guard = experienceGuard(currentSync);
        if (guard.blocked) {
          recordStop("experience-guard", before);
          return finishWith("experience-guard");
        }

        let action;
        let iface;
        if (before.canSubmit) {
          action = "submit";
          iface = TEAM_ORDER_IFACES.submitOrder;
        } else {
          append({
            action: "inventory-shortage",
            status: "failure",
            reason: "insufficient-inventory",
            inventoryShortage: true,
            ...eventFields(before),
          });
          const limiterStop = await refreshLimiter.acquire();
          if (limiterStop) {
            recordStop(limiterStop, before);
            return finishWith(limiterStop);
          }
          const afterWait = summarize(currentSync, config, context);
          const afterWaitLimit = activeLimitReason(afterWait);
          if (afterWaitLimit) {
            recordStop(afterWaitLimit, afterWait);
            return finishWith(afterWaitLimit);
          }
          action = "refresh";
          iface = TEAM_ORDER_IFACES.refreshOrder;
        }

        const outcome = await executeAction(action, iface, {}, before);
        if (outcome.kind === "stop" || outcome.kind === "limit") {
          recordStop(outcome.reason, before);
          return finishWith(outcome.reason);
        }
        if (outcome.kind === "resynced" || outcome.kind === "in-doubt") {
          const afterResync = summarize(currentSync, config, context);
          if (stateSignature(afterResync) !== stateSignature(before)) {
            if (action === "submit") result.submittedCount += 1;
            if (action === "refresh") result.refreshedCount += 1;
          }
          return finishWith(outcome.reason);
        }
        if (outcome.kind === "failed") {
          return finishWith(outcome.reason);
        }

        const outcomeLimit = accountConfirmedState(
          outcome.before,
          outcome.after,
        );
        if (outcomeLimit) {
          recordStop(outcomeLimit, outcome.after);
          return finishWith(outcomeLimit);
        }
        if (outcome.changed) {
          if (action === "submit") result.submittedCount += 1;
          if (action === "refresh") result.refreshedCount += 1;
        }
      }
    } catch (error) {
      append({
        action: "failure",
        status: "failure",
        reason: "runner-error",
        error: safeErrorSummary(error),
        ...eventFields(summarize(currentSync, config, context)),
      });
      return finishWith("runner-error");
    } finally {
      if (!archiveStarted && !archiveQuarantined) {
        ensureArchive();
      }
      if (archive && !archiveQuarantined) {
        const finalSummary = summarize(currentSync, config, context);
        archiveFinishValue = shouldFinishArchive(result.finalReason)
          ? {
              finalStatus: finalStatusFor(result.finalReason),
              finalOrderNum: finalSummary.orderNum,
              multiplier:
                getOrder(currentSync)?.magnification
                ?? getOrder(currentSync)?.multiplier
                ?? null,
              reward: getOrder(currentSync)?.rwd ?? null,
              stopReason: result.finalReason,
            }
          : null;
        archiveCloseRequested = true;
        archiveCloseDeadlineMs =
          archiveMonotonicMs() + archiveCallTimeoutMs;
        queueArchiveWork();
        await waitForArchiveClose();
      }
      if (
        !resultInDoubt
        && result.finalReason === "server-ended"
        && summarize(currentSync, config, context).effectiveStatus === 0
        && !selectEarliestStoredOrder(storedOrdersOf(currentSync), nowMs())
      ) {
        challengeSafety = null;
      }
    }
  }

  return {
    handle(syncValue, context = {}) {
      if (inFlight) return inFlight;
      inFlight = runLocked(syncValue, context).finally(() => {
        inFlight = null;
      });
      return inFlight;
    },
    requestStop(reason = "user-stop") {
      stopReason = reason;
      transportLane?.controller.abort(reason);
    },
    async flush() {
      await inFlight?.catch(() => {});
    },
  };
}
