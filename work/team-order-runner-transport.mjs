import { summarizeTeamOrder } from "./team-order-state.mjs";
import { normalizeStopReason, safeText } from "./team-order-runner-support.mjs";

export function createTeamOrderTransport({ O, sleep, nowMs, signal, shouldStop }) {
  function createChallengeSafety(identityKey = null) {
    return {
      identityKey,
      requestCount: 0,
      unknownStateCount: 0,
      serverDeadlineMonotonicMs: null,
      refreshWindowStartedMs: null,
      refreshSuccessCount: 0,
      storeAttempted: false,
      dialogReadyWaited: false,
      rewardReadyWaited: false,
      rewardReadyOrderNum: null,
      finishCantBuy: null,
      paidRenewAttempted: false,
      paidRenewConfirmed: false,
    };
  }

  async function externalStopReason() {
    if (O.stopReason) return O.stopReason;
    if (signal?.aborted) return "aborted";
    try {
      return normalizeStopReason(await shouldStop?.());
    } catch (error) {
      return `stop-check-failed:${safeText(error?.message || error)}`;
    }
  }

  function beginTransport(kind, invoke, lane = "primary") {
    const current = lane === "settlement" ? O.settlementLane : O.transportLane;
    if (current && !current.settled) {
      return lane === "settlement" ? current : null;
    }
    const controller = new AbortController();
    const operation = {
      kind,
      lane,
      controller,
      settled: false,
      quarantined: false,
      value: undefined,
      error: null,
    };
    if (lane === "settlement") O.settlementLane = operation;
    else O.transportLane = operation;

    const settle = (field, value) => {
      operation[field] = value;
      operation.settled = true;
      if (lane === "primary" && O.transportLane === operation) {
        O.transportLane = null;
      }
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

  async function waitForTransport(
    operation,
    deadlineState,
    { yieldIfPending = false } = {},
  ) {
    if (!operation) {
      return { kind: "blocked", reason: "transport-in-doubt" };
    }

    // Let already-fulfilled Promises publish their result before advancing the
    // injected monotonic clock.
    await Promise.resolve();
    if (yieldIfPending && !operation.settled) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    while (!operation.settled) {
      const stop = await externalStopReason();
      if (operation.settled) break;
      if (yieldIfPending && !stop) {
        return { kind: "pending", reason: "settlement-pending" };
      }
      const deadline = deadlineState();
      const reason = stop || deadline.reason;
      if (reason) {
        operation.quarantined = true;
        if (reason !== "server-window-ended") {
          operation.controller.abort(reason);
        }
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

  return {
    createChallengeSafety,
    externalStopReason,
    beginTransport,
    waitForTransport,
    stateOptions,
    summarize,
  };
}
