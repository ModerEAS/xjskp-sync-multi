import {
  selectEarliestStoredOrder,
} from "./team-order-state.mjs";
import { getBag } from "./garden-state.mjs";
import {
  createRefreshLimiter,
  getOrder,
  responseHasInventoryEvidence,
  stableChallengeIdentityKey,
  storedOrdersOf,
  TEAM_ORDER_LIMITS,
} from "./team-order-runner-support.mjs";
import { createTeamOrderArchiveOps } from "./team-order-runner-archive-ops.mjs";
import { createTeamOrderInventory } from "./team-order-runner-inventory.mjs";
import { createTeamOrderStatusPublisher } from "./team-order-runner-status.mjs";
import { createTeamOrderUiWaiter } from "./team-order-runner-ui.mjs";
import { createTeamOrderPaidRenew } from "./team-order-runner-paid-renew.mjs";
import { createTeamOrderRequestOps } from "./team-order-runner-request-ops.mjs";
import { createTeamOrderSettlementOps } from "./team-order-runner-settlement-ops.mjs";
import { createTeamOrderSessionBase } from "./team-order-runner-session-base.mjs";
import { createTeamOrderPhases } from "./team-order-runner-phases.mjs";
import { createTeamOrderTransport } from "./team-order-runner-transport.mjs";
export { TEAM_ORDER_LIMITS };

export const TEAM_ORDER_UI_TIMINGS = Object.freeze({
  dialogReadyMs: 200,
  nextActionMs: 300,
  maxCompleteMs: 600,
  rewardReadyMs: 1_300,
});

const ARCHIVE_CALL_TIMEOUT_MS = 2_000;
const MAX_ARCHIVE_START_ATTEMPTS = 2;

export function createTeamOrderRunner(deps = {}) {
  const {
    profileId,
    uid,
    request,
    mergeSync,
    refreshTruth,
    createArchive,
    nowMs,
    monotonicMs,
    sleep,
    archiveMonotonicMs = () => globalThis.performance.now(),
    archiveSleep = (milliseconds) => new Promise(
      (resolve) => setTimeout(resolve, milliseconds),
    ),
    archiveCallTimeoutMs = ARCHIVE_CALL_TIMEOUT_MS,
    uiTimings = TEAM_ORDER_UI_TIMINGS,
    officialTeamOrderActionLockHandled = false,
    signal = null,
    shouldStop,
    onStatus,
  } = deps;

  const O = {
    inFlight: null,
    stopReason: null,
    transportLane: null,
    settlementLane: null,
    pendingMutation: null,
    challengeSafety: null,
    resultInDoubt: null,
    oneShotArchiveSession: null,
    provisionalArchiveSession: null,
    paidRenewArchiveHandoff: null,
    officialActionLockHandled: officialTeamOrderActionLockHandled === true,
  };

  const {
    createChallengeSafety,
    externalStopReason,
    beginTransport,
    waitForTransport,
    summarize,
  } = createTeamOrderTransport({
    O,
    sleep,
    nowMs,
    signal,
    shouldStop,
  });

  async function runLocked(syncValue, context = {}) {
    const config = context.config;
    const capability = context.capability || { ready: true };
    const paidRenewState =
      O.oneShotArchiveSession?.paidRenewState
      || O.paidRenewArchiveHandoff?.paidRenewState
      || null;
    const result = {
      syncValue,
      handled: false,
      actionCount: 0,
      submittedCount: 0,
      refreshedCount: 0,
      finalReason: "idle",
      capability,
      archiveErrors: [],
      paidRenewAvailable: paidRenewState?.available === true,
      paidRenewSkipped: paidRenewState?.skipped === true,
      paidRenewPurchasedCount: Math.max(
        0,
        Number(paidRenewState?.purchasedCount) || 0,
      ),
      paidRenewConfirmedCost: Math.max(
        0,
        Number(paidRenewState?.confirmedCost) || 0,
      ),
    };
    const provisionalSafety = createChallengeSafety();
    const S = {
      currentSync: syncValue,
      safety: O.resultInDoubt?.safety || provisionalSafety,
      archive: null,
      oneShotArchive: false,
      archiveInitial: null,
      archiveStarted: false,
      archiveStartAttempts: 0,
      archiveCreationAttempted: false,
      archiveQuarantined: false,
      archiveOperation: null,
      archiveWorker: null,
      archiveWorkVersion: 0,
      archiveCloseRequested: false,
      archiveCloseDeadlineMs: null,
      archiveFinishValue: null,
      archiveFinishAttempted: false,
      archiveFlushAttempted: false,
      settlementOrderSnapshot: null,
      pendingArchiveEvents:
        O.oneShotArchiveSession?.events
        || O.provisionalArchiveSession?.events
        || O.paidRenewArchiveHandoff?.events
        || [],
    };

    const api = {
      createChallengeSafety,
      externalStopReason,
      beginTransport,
      waitForTransport,
      summarize,
    };

    const {
      adoptChallengeSafety,
      deadlineState,
      activeMutationDeadlineState,
      observeServerDeadline,
      applyServerDeadline,
    } = Object.assign(api, createTeamOrderSessionBase({
      S,
      O,
      api,
      config,
      profileId,
      uid,
      monotonicMs,
      nowMs,
    }));


    const initialSummary = summarize(S.currentSync, config, context);
    if (
      !O.oneShotArchiveSession
      && !O.provisionalArchiveSession
      && O.paidRenewArchiveHandoff?.events === S.pendingArchiveEvents
    ) {
      O.provisionalArchiveSession = {
        initial: {
          trigger: "paid-renew",
          initialOrderNum: initialSummary.orderNum,
        },
        events: S.pendingArchiveEvents,
      };
    }
    S.storedOrder = initialSummary.effectiveStatus === 0
      ? selectEarliestStoredOrder(storedOrdersOf(S.currentSync), nowMs())
      : null;
    const terminalSettlementConfirmed = Boolean(
      initialSummary.effectiveStatus === 0
      && !S.storedOrder
      && O.oneShotArchiveSession
      && O.settlementLane
      && !O.settlementLane.consumed,
    );
    if (O.resultInDoubt) {
      const incomingIdentityKey = stableChallengeIdentityKey(
        S.currentSync,
        S.storedOrder,
        { profileId, uid },
      );
      const pendingIdentityKey = O.resultInDoubt.safety?.identityKey || null;
      const incomingIsTerminal =
        initialSummary.effectiveStatus === 0 && !S.storedOrder;
      const incomingProvesNewIdentity = Boolean(
        pendingIdentityKey
          && incomingIdentityKey
          && pendingIdentityKey !== incomingIdentityKey,
      );
      if (incomingIsTerminal || incomingProvesNewIdentity) {
        O.resultInDoubt = null;
        O.challengeSafety = null;
        S.safety = provisionalSafety;
      }
    }
    if (!O.resultInDoubt) {
      adoptChallengeSafety(S.currentSync, S.storedOrder);
    }
    if (S.safety.finishCantBuy == null) {
      S.safety.finishCantBuy = initialSummary.effectiveStatus === 3;
    }
    observeServerDeadline(initialSummary);
    if (
      !O.resultInDoubt
      && initialSummary.effectiveStatus === 0
      && !S.storedOrder
      && !terminalSettlementConfirmed
    ) {
      O.challengeSafety = null;
      O.provisionalArchiveSession = null;
      return result;
    }

    const {
      recordArchiveFailure,
      archiveCall,
      drainArchiveQueue,
      startArchiveWorker,
      queueArchiveWork,
      ensureArchive,
      waitForBusinessEvents,
      waitForArchiveClose,
      append,
    } = Object.assign(api, createTeamOrderArchiveOps({
      S,
      O,
      api,
      result,
      context,
      initialSummary,
      profileId,
      uid,
      createArchive,
      archiveMonotonicMs,
      archiveSleep,
      archiveCallTimeoutMs,
      maxArchiveStartAttempts: MAX_ARCHIVE_START_ATTEMPTS,
      nowMs,
    }));

    const {
      waitForUi,
      ensureDialogReady,
      waitForNextAction,
      ensureRewardReady,
    } = Object.assign(api, createTeamOrderUiWaiter({
      S,
      O,
      sleep,
      monotonicMs,
      uiTimings,
      externalStopReason,
      config,
      getOrder,
    }));

    const {
      appendPaidRenewSkip,
      readPaidRenewProtectionEnabled,
      readPaidRenewExperienceGuard,
      resetSafetyForPaidChallenge,
      lockPaidRenewAfterUnknownResult,
      paidRenewConfirmation,
      recordPaidRenewSuccess,
      confirmPaidRenewTruth,
      declinePaidRenew,
      handlePaidRenewAfterSettlement,
    } = Object.assign(api, createTeamOrderPaidRenew({
      S,
      O,
      api,
      result,
      context,
      config,
      capability,
      profileId,
      uid,
      nowMs,
      mergeSync,
    }));


    const {
      recordStop,
      refreshTruthOnce,
      resyncAfterUnknown,
      requestOnce,
      mergeActionResponse,
    } = Object.assign(api, createTeamOrderRequestOps({
      S,
      O,
      api,
      result,
      context,
      config,
      profileId,
      uid,
      request,
      refreshTruth,
      mergeSync,
    }));

    const {
      inventoryCount,
      applyInventoryDelta,
      applyConfirmedSubmitInventoryFallback,
      applyRejectedSubmitInventoryCeiling,
      isSubmitInventoryRejection,
    } = Object.assign(api, createTeamOrderInventory({
      S,
      result,
      getBag,
      mergeSync,
      responseHasInventoryEvidence,
    }));

    const {
      waitAfterConfirmedSparseMutation,
      executeAction,
      consumePendingMutationIfSettled,
      confirmSettlementTruth,
      executeSettlement,
      activeLimitReason,
      accountConfirmedState,
    } = Object.assign(api, createTeamOrderSettlementOps({
      S,
      O,
      api,
      result,
      context,
      config,
      profileId,
      uid,
    }));

    const refreshLimiter = createRefreshLimiter({
      maximum: Math.max(1, Number(config.refreshPerSecond) || 1),
      monotonicMs,
      sleep,
      beforeWait: externalStopReason,
      state: S.safety,
    });
    api.refreshLimiter = refreshLimiter;

    const {
      publishStatus,
      publishActiveStatus,
    } = Object.assign(api, createTeamOrderStatusPublisher({
      S,
      api,
      result,
      config,
      context,
      profileId,
      uid,
      onStatus,
      nowMs,
      monotonicMs,
    }));

    const phases = createTeamOrderPhases({
      S,
      O,
      api,
      result,
      context,
      config,
      initialSummary,
      terminalSettlementConfirmed,
      nowMs,
      monotonicMs,
      archiveMonotonicMs,
      archiveCallTimeoutMs,
    });
    return phases.run();
  }

  return {
    handle(syncValue, context = {}) {
      if (O.inFlight) return O.inFlight;
      O.inFlight = runLocked(syncValue, context).finally(() => {
        O.inFlight = null;
      });
      return O.inFlight;
    },
    requestStop(reason = "user-stop") {
      O.stopReason = reason;
      O.transportLane?.controller.abort(reason);
      O.settlementLane?.controller.abort(reason);
    },
    setOfficialTeamOrderActionLockHandled(value) {
      O.officialActionLockHandled = value === true;
    },
    async flush() {
      await O.inFlight?.catch(() => {});
    },
  };
}
