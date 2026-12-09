import { TEAM_ORDER_IFACES } from "./team-order-state.mjs";
import {
  eventFields,
  isAlreadyReceivedMessage,
  responseHasTeamState,
  safeErrorSummary,
  safeServerErrorSummary,
  TEAM_ORDER_LIMITS,
} from "./team-order-runner-support.mjs";

export function createTeamOrderSettlementOps({ S, O, api, result, context, config, profileId, uid }) {
  async function waitAfterConfirmedSparseMutation(outcome) {
    if (outcome.kind !== "resynced" || !outcome.stateChanged) {
      return outcome;
    }
    const after = api.applyServerDeadline(
      api.summarize(S.currentSync, config, context),
    );
    const uiStop = await api.waitForNextAction(after);
    return uiStop
      ? { kind: "stop", reason: uiStop }
      : outcome;
  }

  async function executeAction(action, iface, args, before) {
    const requested = await api.requestOnce(action, iface, args);
    if (requested.kind === "stop" || requested.kind === "limit") {
      if (
        requested.reason === "server-window-ended"
        && ["submit", "refresh"].includes(action)
      ) {
        O.pendingMutation = {
          action,
          before,
          operation: O.transportLane,
        };
        api.append({
          action,
          status: "pending",
          reason: "server-window-ended",
          ...eventFields(before),
        });
        return { kind: "window-ended", reason: requested.reason };
      }
      return requested;
    }
    if (requested.kind === "error") {
      return api.resyncAfterUnknown(action, before, requested.error);
    }
    const response = requested.response;
    if (response?.errMsg) {
      api.append({
        action: "failure",
        status: "server-rejected",
        reason: action,
        error: safeServerErrorSummary(response),
        ...eventFields(before),
      });
      if (api.isSubmitInventoryRejection(action, before, response)) {
        api.applyRejectedSubmitInventoryCeiling(before);
        return {
          kind: "retry",
          reason: "server-inventory-shortage",
          syncValue: S.currentSync,
        };
      }
      if (["submit", "refresh"].includes(action)) {
        const refreshed = await api.refreshTruthOnce(action, before);
        if (refreshed.kind === "stop") return refreshed;
        if (refreshed.kind === "refresh-error") {
          return { kind: "failed", reason: "server-rejected" };
        }
        const uiStop = await api.waitForNextAction(
          api.summarize(S.currentSync, config, context),
        );
        if (uiStop) return { kind: "stop", reason: uiStop };
        return {
          kind: "retry",
          reason: "server-rejected-recovered",
          syncValue: S.currentSync,
        };
      }
      return { kind: "failed", reason: "server-rejected" };
    }
    if (action === "refresh") api.refreshLimiter.recordSuccess();
    if (!responseHasTeamState(response)) {
      return waitAfterConfirmedSparseMutation(
        await api.resyncAfterUnknown(
          action,
          before,
          new Error("Team order response state is unknown"),
        ),
      );
    }

    return waitAfterConfirmedSparseMutation(
      await api.mergeActionResponse(action, before, response),
    );
  }

  async function consumePendingMutationIfSettled() {
    const pending = O.pendingMutation;
    if (!pending?.operation?.settled) return null;
    O.pendingMutation = null;
    if (pending.operation.error != null) {
      api.append({
        action: "failure",
        status: "failure",
        reason: `${pending.action}-late-response`,
        error: safeErrorSummary(pending.operation.error),
        ...eventFields(pending.before),
      });
      return null;
    }
    const response = pending.operation.value;
    if (response?.errMsg || !responseHasTeamState(response)) {
      api.append({
        action: "failure",
        status: response?.errMsg ? "server-rejected" : "failure",
        reason: `${pending.action}-late-response`,
        error: response?.errMsg
          ? safeServerErrorSummary(response)
          : safeErrorSummary("Team order late response state is unknown"),
        ...eventFields(pending.before),
      });
      return null;
    }
    const outcome = await api.mergeActionResponse(
      pending.action,
      pending.before,
      response,
    );
    if (outcome.changed) {
      if (pending.action === "submit") result.submittedCount += 1;
      if (pending.action === "refresh") {
        result.refreshedCount += 1;
        api.refreshLimiter.recordSuccess();
      }
    }
    return outcome;
  }

  async function confirmSettlementTruth(before, error, rejected) {
    O.resultInDoubt = {
      action: "settle",
      before,
      syncValue: S.currentSync,
      safety: S.safety,
    };
    api.append({
      action: "failure",
      status: rejected ? "server-rejected" : "timeout",
      reason: "settle",
      error: safeErrorSummary(error),
      ...eventFields(before),
    });
    const refreshed = await api.refreshTruthOnce("settle", before);
    if (refreshed.kind === "stop") return refreshed;
    if (refreshed.kind === "refresh-error") {
      O.resultInDoubt.syncValue = S.currentSync;
      O.resultInDoubt.safety = S.safety;
      return { kind: "in-doubt", reason: "result-in-doubt" };
    }
    O.resultInDoubt = null;
    const after = api.applyServerDeadline(
      api.summarize(S.currentSync, config, context),
    );
    if (after.effectiveStatus !== 3) {
      api.append({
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
    const requested = await api.requestOnce(
      "settle",
      TEAM_ORDER_IFACES.recvRwd,
      {},
    );
    if (requested.kind === "stop" || requested.kind === "limit") {
      if (
        requested.reason === "settlement-pending"
        && O.settlementLane
        && !O.settlementLane.pendingRecorded
      ) {
        O.settlementLane.pendingRecorded = true;
        api.append({
          action: "settle",
          status: "pending",
          reason: "request-pending",
          ...eventFields(before),
        });
      }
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
          safeServerErrorSummary(response),
          true,
        );
      }
      api.append({
        action: "failure",
        status: "server-rejected",
        reason: "settle",
        error: safeServerErrorSummary(response),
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
    const outcome = await api.mergeActionResponse("settle", before, response);
    if (outcome.after?.effectiveStatus !== 3) {
      O.pendingMutation = null;
    }
    return outcome;
  }

  function activeLimitReason(before) {
    api.observeServerDeadline(before);
    if (
      before.orderNum != null
      && before.orderNum > config.maxOrderNum
    ) {
      return "order-max-reached";
    }
    if (S.safety.requestCount >= TEAM_ORDER_LIMITS.maxRequests) {
      return "request-limit";
    }
    return null;
  }

  function accountConfirmedState(before, after) {
    return null;
  }

  return { waitAfterConfirmedSparseMutation, executeAction, consumePendingMutationIfSettled, confirmSettlementTruth, executeSettlement, activeLimitReason, accountConfirmedState };
}
