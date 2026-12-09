import {
  actionResponseConfirmed,
  eventFields,
  getOrder,
  responseHasTeamState,
  safeErrorSummary,
  stateSignature,
  TEAM_ORDER_LIMITS,
} from "./team-order-runner-support.mjs";

export function createTeamOrderRequestOps({ S, O, api, result, context, config, profileId, uid, request, refreshTruth, mergeSync }) {
  function recordStop(reason, before = null) {
    api.append({
      action: "stop",
      status: reason === "experience-guard" ? "experience-guard" : "stopped",
      reason,
      ...eventFields(before),
    });
  }

  async function refreshTruthOnce(action, before) {
    const stop = await api.externalStopReason();
    if (stop) return { kind: "stop", reason: stop };
    const operation = api.beginTransport("refreshTruth", (options) => refreshTruth(
      S.currentSync,
      `team-order:${action}:confirm`,
      options,
    ));
    const transported = await api.waitForTransport(operation, api.deadlineState);
    if (transported.kind === "blocked" || transported.kind === "pending") {
      return { kind: "stop", reason: transported.reason };
    }
    if (transported.kind === "error") {
      api.append({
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
      S.currentSync = refreshed;
      result.syncValue = S.currentSync;
      api.adoptChallengeSafety(S.currentSync);
      const after = api.summarize(S.currentSync, config, context);
      api.observeServerDeadline(after);
      api.ensureArchive();
    }
    return { kind: "refreshed", syncValue: S.currentSync };
  }

  async function resyncAfterUnknown(action, before, error) {
    O.resultInDoubt = {
      action,
      before,
      syncValue: S.currentSync,
      safety: S.safety,
    };
    const recordUnknownResult = () => {
      api.append({
        action,
        status: "timeout",
        reason: "request-result-unknown",
        ...eventFields(before),
      });
      api.append({
        action: "failure",
        status: "timeout",
        reason: action,
        error: safeErrorSummary(error),
        ...eventFields(before),
      });
    };
    const stop = await api.externalStopReason();
    if (stop) {
      recordUnknownResult();
      return { kind: "stop", reason: stop, syncValue: S.currentSync };
    }
    const refreshed = await refreshTruthOnce(action, before);
    if (refreshed.kind === "stop") {
      return refreshed;
    }
    if (refreshed.kind === "refresh-error") {
      recordUnknownResult();
      O.resultInDoubt.syncValue = S.currentSync;
      O.resultInDoubt.safety = S.safety;
      return {
        kind: "in-doubt",
        reason: "result-in-doubt",
        syncValue: S.currentSync,
      };
    }
    O.resultInDoubt = null;
    const after = api.summarize(S.currentSync, config, context);
    const stateChanged =
      stateSignature(after) !== stateSignature(before);
    if (!stateChanged) {
      recordUnknownResult();
      S.safety.unknownStateCount += 1;
      if (
        S.safety.unknownStateCount
        >= TEAM_ORDER_LIMITS.maxUnknownState
      ) {
        return {
          kind: "limit",
          reason: "unknown-state-limit",
          syncValue: S.currentSync,
        };
      }
    } else {
      S.safety.unknownStateCount = 0;
      api.append({
        action,
        status: "success",
        reason: "truth-confirmed",
        ...eventFields(before, after),
        ...(action === "submit"
          ? { flowerConsumed: before?.need ?? null }
          : {}),
      });
    }
    const limitReason = api.activeLimitReason(after);
    if (limitReason) {
      return {
        kind: "limit",
        reason: limitReason,
        syncValue: S.currentSync,
      };
    }
    return {
      kind: "resynced",
      reason: "request-timeout-resynced",
      syncValue: S.currentSync,
      stateChanged,
    };
  }

  async function requestOnce(action, iface, args) {
    const stop = await api.externalStopReason();
    if (stop) return { kind: "stop", reason: stop };
    await api.waitForBusinessEvents();
    const stoppedAfterArchive = await api.externalStopReason();
    if (stoppedAfterArchive) {
      return { kind: "stop", reason: stoppedAfterArchive };
    }
    const isSettlement = action === "settle";
    const deadline = isSettlement
      ? { reason: null, remainingMs: Number.POSITIVE_INFINITY }
      : api.deadlineState();
    if (deadline.reason) {
      return { kind: "limit", reason: deadline.reason };
    }
    if (
      S.safety.unknownStateCount
      >= TEAM_ORDER_LIMITS.maxUnknownState
    ) {
      return { kind: "limit", reason: "unknown-state-limit" };
    }
    if (S.safety.requestCount >= TEAM_ORDER_LIMITS.maxRequests) {
      return { kind: "limit", reason: "request-limit" };
    }

    if (action === "store") S.safety.storeAttempted = true;
    const existingSettlement =
      isSettlement && O.settlementLane && !O.settlementLane.consumed
        ? O.settlementLane
        : null;
    if (!existingSettlement) {
      S.safety.requestCount += 1;
      result.actionCount += 1;
    }
    const operation = existingSettlement || api.beginTransport(
      "request",
      (options) => request(
        iface,
        args,
        `team-order:${action}`,
        options,
      ),
      isSettlement ? "settlement" : "primary",
    );
    const transported = await api.waitForTransport(
      operation,
      ["submit", "refresh"].includes(action)
        ? api.activeMutationDeadlineState
        : api.deadlineState,
      { yieldIfPending: isSettlement },
    );
    if (
      isSettlement
      && operation
      && !["blocked", "pending"].includes(transported.kind)
    ) {
      operation.consumed = true;
      if (O.settlementLane === operation) O.settlementLane = null;
    }
    if (transported.kind === "blocked" || transported.kind === "pending") {
      return { kind: "stop", reason: transported.reason };
    }
    if (transported.kind === "error") {
      const stoppedAfterError = await api.externalStopReason();
      if (stoppedAfterError) {
        return { kind: "stop", reason: stoppedAfterError };
      }
      return { kind: "error", error: transported.error };
    }
    return { kind: "response", response: transported.value };
  }

  async function mergeActionResponse(action, before, response) {
    const beforeOrder = { ...(getOrder(S.currentSync) || {}) };
    S.currentSync = mergeSync(S.currentSync, response.value);
    result.syncValue = S.currentSync;
    if (S.safety.identityKey == null) {
      api.adoptChallengeSafety(S.currentSync);
    }
    let after = api.applyServerDeadline(
      api.summarize(S.currentSync, config, context),
    );
    api.ensureArchive();
    const afterOrder = getOrder(S.currentSync);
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
    if (
      action === "submit"
      && changed
      && stateSignature(after) !== stateSignature(before)
    ) {
      api.applyConfirmedSubmitInventoryFallback(before, response.value);
      after = api.applyServerDeadline(
        api.summarize(S.currentSync, config, context),
      );
    }
    api.append({
      action,
      status: changed ? "success" : "unchanged",
      ...eventFields(before, after),
      ...(action === "submit" && changed
        ? { flowerConsumed: before?.need ?? null }
        : {}),
    });
    return {
      kind: "response",
      changed,
      before,
      after,
      syncValue: S.currentSync,
    };
  }

  return { recordStop, refreshTruthOnce, resyncAfterUnknown, requestOnce, mergeActionResponse };
}
