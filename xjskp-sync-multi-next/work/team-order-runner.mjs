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

function stateSignature(summary) {
  return JSON.stringify([
    summary.status,
    summary.effectiveStatus,
    summary.startTime,
    summary.orderNum,
    summary.flowerId,
    summary.need,
    summary.have,
  ]);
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
    reason === "aborted"
    || reason === "user-stop"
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
}) {
  const timestamps = [];
  const windowMs = 1_000;

  return {
    async acquire() {
      while (true) {
        const stop = await beforeWait();
        if (stop) return stop;
        const current = monotonicMs();
        while (
          timestamps.length > 0
          && current - timestamps[0] >= windowMs
        ) {
          timestamps.shift();
        }
        if (timestamps.length < maximum) {
          timestamps.push(current);
          return null;
        }
        const waitMs = Math.max(1, windowMs - (current - timestamps[0]));
        await sleep(waitMs);
      }
    },
  };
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
    signal = null,
    shouldStop,
  } = deps;

  let inFlight = null;
  let stopReason = null;

  async function externalStopReason() {
    if (stopReason) return stopReason;
    if (signal?.aborted) return "aborted";
    try {
      return normalizeStopReason(await shouldStop?.());
    } catch (error) {
      return `stop-check-failed:${safeText(error?.message || error)}`;
    }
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
    };
    let currentSync = syncValue;
    let requestCount = 0;
    let sameStateCount = 0;
    const runStartedMonotonicMs = monotonicMs();
    let archive = null;
    let archiveStarted = false;

    const initialSummary = summarize(currentSync, config, context);
    const storedOrder = initialSummary.effectiveStatus === 0
      ? selectEarliestStoredOrder(storedOrdersOf(currentSync), nowMs())
      : null;
    if (initialSummary.effectiveStatus === 0 && !storedOrder) {
      return result;
    }

    try {
      archive = createArchive?.({
        profileId,
        uid,
        startTime: getOrder(currentSync)?.startTime ?? storedOrder?.startTime ?? null,
        activeTime: getOrder(currentSync)?.activeTime ?? storedOrder?.activeTime ?? null,
        createdTime:
          getOrder(currentSync)?.createTime
          ?? getOrder(currentSync)?.createdTime
          ?? storedOrder?.createTime
          ?? storedOrder?.createdTime
          ?? null,
        trigger: context.trigger || "unknown",
      }) || null;
    } catch {
      archive = null;
    }

    async function archiveCall(method, value) {
      if (!archive || typeof archive[method] !== "function") return;
      try {
        await archive[method](value);
      } catch {
        // Archive failures are deliberately isolated from the business runner.
      }
    }

    async function append(event) {
      await archiveCall("append", event);
    }

    async function recordStop(reason, before = null) {
      await append({
        action: "stop",
        status: reason === "experience-guard" ? "experience-guard" : "stopped",
        reason,
        ...eventFields(before),
      });
    }

    async function resyncAfterUnknown(action, before, error) {
      await append({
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
      try {
        const refreshed = await refreshTruth(
          currentSync,
          `team-order:${action}:confirm`,
        );
        if (refreshed && typeof refreshed === "object") {
          currentSync = refreshed;
          result.syncValue = currentSync;
        }
      } catch (refreshError) {
        await append({
          action: "failure",
          status: "failure",
          reason: `${action}-truth-refresh`,
          error: safeErrorSummary(refreshError),
          ...eventFields(before),
        });
      }
      return {
        kind: "resynced",
        reason: "request-timeout-resynced",
        syncValue: currentSync,
      };
    }

    async function executeAction(action, iface, args, before) {
      const stop = await externalStopReason();
      if (stop) return { kind: "stop", reason: stop };
      if (requestCount >= TEAM_ORDER_LIMITS.maxRequests) {
        return { kind: "limit", reason: "request-limit" };
      }

      requestCount += 1;
      result.actionCount += 1;
      let response;
      try {
        response = await request(iface, args, `team-order:${action}`);
      } catch (error) {
        return resyncAfterUnknown(action, before, error);
      }

      if (response?.errMsg) {
        await append({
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

      currentSync = mergeSync(currentSync, response.value);
      result.syncValue = currentSync;
      const after = summarize(currentSync, config, context);
      const changed = stateSignature(after) !== stateSignature(before);
      await append({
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

    function activeLimitReason(before) {
      if (monotonicMs() - runStartedMonotonicMs >= TEAM_ORDER_LIMITS.hardTimeoutMs) {
        return "hard-timeout";
      }
      if (
        before.expiresAtMs != null
        && nowMs() >= before.expiresAtMs - TEAM_ORDER_LIMITS.safetyMarginMs
      ) {
        return "server-window-ended";
      }
      if (
        before.orderNum != null
        && before.orderNum > config.maxOrderNum
      ) {
        return "order-max-reached";
      }
      if (requestCount >= TEAM_ORDER_LIMITS.maxRequests) {
        return "request-limit";
      }
      return null;
    }

    const refreshLimiter = createRefreshLimiter({
      maximum: Math.max(1, Number(config.refreshPerSecond) || 1),
      monotonicMs,
      sleep,
      beforeWait: externalStopReason,
    });

    async function finishWith(reason) {
      result.finalReason = reason;
      result.syncValue = currentSync;
      return result;
    }

    try {
      await archiveCall("start", {
        trigger: context.trigger || "unknown",
        initialOrderNum: initialSummary.orderNum,
      });
      archiveStarted = true;
      result.handled = true;

      if (storedOrder) {
        const before = summarize(currentSync, config, context);
        const restored = await executeAction(
          "restore",
          TEAM_ORDER_IFACES.takeStoredOrder,
          { npcId: storedOrder.npcId },
          before,
        );
        if (restored.kind === "stop" || restored.kind === "limit") {
          await recordStop(restored.reason, before);
          return finishWith(restored.reason);
        }
        if (restored.kind === "resynced") {
          return finishWith(restored.reason);
        }
        if (restored.kind === "failed") {
          return finishWith(restored.reason);
        }
      }

      while (true) {
        const stop = await externalStopReason();
        const before = summarize(currentSync, config, context);
        if (stop) {
          await recordStop(stop, before);
          return finishWith(stop);
        }

        if (before.effectiveStatus === 0) {
          return finishWith(result.actionCount > 0 ? "server-ended" : "idle");
        }

        if (before.effectiveStatus === 1) {
          const guard = experienceGuard(currentSync);
          if (guard.blocked) {
            const stored = await executeAction(
              "store",
              TEAM_ORDER_IFACES.storeOrder,
              {},
              before,
            );
            if (stored.kind === "stop" || stored.kind === "limit") {
              await recordStop(stored.reason, before);
              return finishWith(stored.reason);
            }
            await recordStop("experience-guard", before);
            return finishWith("experience-guard");
          }

          const accepted = await executeAction(
            "accept",
            TEAM_ORDER_IFACES.takeOrder,
            { isAgree: true, isCost: false },
            before,
          );
          if (accepted.kind === "stop" || accepted.kind === "limit") {
            await recordStop(accepted.reason, before);
            return finishWith(accepted.reason);
          }
          if (accepted.kind === "resynced" || accepted.kind === "failed") {
            return finishWith(accepted.reason);
          }
          if (!accepted.changed) {
            sameStateCount += 1;
            return finishWith("accept-unconfirmed");
          }
          sameStateCount = 0;
          continue;
        }

        if (before.effectiveStatus === 3) {
          const guard = experienceGuard(currentSync);
          if (guard.blocked) {
            await recordStop("experience-guard", before);
            return finishWith("experience-guard");
          }
          const settled = await executeAction(
            "settle",
            TEAM_ORDER_IFACES.recvRwd,
            {},
            before,
          );
          if (settled.kind === "stop" || settled.kind === "limit") {
            await recordStop(settled.reason, before);
            return finishWith(settled.reason);
          }
          if (settled.kind === "resynced" || settled.kind === "failed") {
            return finishWith(settled.reason);
          }
          return finishWith(
            settled.after.effectiveStatus === 3
              ? "settlement-unconfirmed"
              : "server-ended",
          );
        }

        if (before.effectiveStatus !== 2) {
          await append({
            action: "failure",
            status: "failure",
            reason: "unknown-status",
            ...eventFields(before),
          });
          return finishWith("unknown-status");
        }

        const limitReason = activeLimitReason(before);
        if (limitReason) {
          await recordStop(limitReason, before);
          return finishWith(limitReason);
        }
        if (!config.orders.get(before.orderNum)) {
          await append({
            action: "failure",
            status: "failure",
            reason: "missing-order-config",
            ...eventFields(before),
          });
          return finishWith("missing-order-config");
        }
        const guard = experienceGuard(currentSync);
        if (guard.blocked) {
          await recordStop("experience-guard", before);
          return finishWith("experience-guard");
        }

        let action;
        let iface;
        if (before.canSubmit) {
          action = "submit";
          iface = TEAM_ORDER_IFACES.submitOrder;
        } else {
          await append({
            action: "inventory-shortage",
            status: "failure",
            reason: "insufficient-inventory",
            inventoryShortage: true,
            ...eventFields(before),
          });
          const limiterStop = await refreshLimiter.acquire();
          if (limiterStop) {
            await recordStop(limiterStop, before);
            return finishWith(limiterStop);
          }
          const afterWait = summarize(currentSync, config, context);
          const afterWaitLimit = activeLimitReason(afterWait);
          if (afterWaitLimit) {
            await recordStop(afterWaitLimit, afterWait);
            return finishWith(afterWaitLimit);
          }
          action = "refresh";
          iface = TEAM_ORDER_IFACES.refreshOrder;
        }

        const outcome = await executeAction(action, iface, {}, before);
        if (outcome.kind === "stop" || outcome.kind === "limit") {
          await recordStop(outcome.reason, before);
          return finishWith(outcome.reason);
        }
        if (outcome.kind === "resynced") {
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

        if (outcome.changed) {
          sameStateCount = 0;
          if (action === "submit") result.submittedCount += 1;
          if (action === "refresh") result.refreshedCount += 1;
        } else {
          sameStateCount += 1;
          if (sameStateCount >= TEAM_ORDER_LIMITS.maxSameState) {
            await recordStop("same-state-limit", outcome.after);
            return finishWith("same-state-limit");
          }
        }
      }
    } catch (error) {
      await append({
        action: "failure",
        status: "failure",
        reason: "runner-error",
        error: safeErrorSummary(error),
        ...eventFields(summarize(currentSync, config, context)),
      });
      return finishWith("runner-error");
    } finally {
      if (archiveStarted) {
        const finalSummary = summarize(currentSync, config, context);
        await archiveCall("finish", {
          finalStatus: finalStatusFor(result.finalReason),
          finalOrderNum: finalSummary.orderNum,
          multiplier:
            getOrder(currentSync)?.magnification
            ?? getOrder(currentSync)?.multiplier
            ?? null,
          reward: getOrder(currentSync)?.rwd ?? null,
          stopReason: result.finalReason,
        });
        await archiveCall("flush");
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
    },
    async flush() {
      await inFlight?.catch(() => {});
    },
  };
}
