import {
  calculateTeamOrderReward,
  selectEarliestStoredOrder,
  shouldRefreshProtectedTeamOrderFlower,
  TEAM_ORDER_IFACES,
} from "./team-order-state.mjs";
import {
  buildRewardDetails,
  completedCountFromServerOrderNum,
  eventFields,
  finalStatusFor,
  getOrder,
  safeErrorSummary,
  safeServerErrorSummary,
  shouldFinishArchive,
  storedOrdersOf,
} from "./team-order-runner-support.mjs";

export function createTeamOrderPhases({ S, O, api, result, context, config, initialSummary, terminalSettlementConfirmed, nowMs, monotonicMs, archiveMonotonicMs, archiveCallTimeoutMs }) {
  async function finishWith(reason) {
    result.finalReason = reason;
    result.syncValue = S.currentSync;
    return result;
  }


  async function run() {
    try {
      result.handled = true;
      api.ensureArchive();
      api.publishActiveStatus(initialSummary);

      if (terminalSettlementConfirmed) {
        O.settlementLane.consumed = true;
        O.settlementLane = null;
        O.pendingMutation = null;
        api.append({
          action: "settle",
          status: "success",
          reason: "truth-confirmed",
          ...eventFields(initialSummary),
        });
        const renewal = await api.handlePaidRenewAfterSettlement();
        if (renewal?.kind === "rollover") {
          return finishWith("paid-renew-continued");
        }
        if (renewal?.kind !== "continue") {
          if (renewal?.stopped) {
            api.recordStop(renewal.reason, initialSummary);
          }
          return finishWith(renewal?.reason || "server-ended");
        }
      }

      if (O.resultInDoubt) {
        const pending = O.resultInDoubt;
        S.currentSync = pending.syncValue || S.currentSync;
        result.syncValue = S.currentSync;
        S.safety = pending.safety || S.safety;
        const pendingLimit = api.activeLimitReason(
          api.summarize(S.currentSync, config, context),
        );
        if (pendingLimit) {
          api.recordStop(pendingLimit, pending.before);
          return finishWith(pendingLimit);
        }
        const refreshed = await api.refreshTruthOnce(
          pending.action,
          pending.before,
        );
        if (refreshed.kind === "stop") {
          api.recordStop(refreshed.reason, pending.before);
          return finishWith(refreshed.reason);
        }
        if (refreshed.kind === "refresh-error") {
          O.resultInDoubt.syncValue = S.currentSync;
          O.resultInDoubt.safety = S.safety;
          return finishWith("result-in-doubt");
        }
        O.resultInDoubt = null;
        const refreshedSummary = api.summarize(S.currentSync, config, context);
        S.storedOrder = refreshedSummary.effectiveStatus === 0
          ? selectEarliestStoredOrder(storedOrdersOf(S.currentSync), nowMs())
          : null;
      }

      if (S.storedOrder) {
        const before = api.applyServerDeadline(
          api.summarize(S.currentSync, config, context),
        );
        const restored = await api.executeAction(
          "restore",
          TEAM_ORDER_IFACES.takeStoredOrder,
          { npcId: S.storedOrder.npcId },
          before,
        );
        if (restored.kind === "stop" || restored.kind === "limit") {
          api.recordStop(restored.reason, before);
          return finishWith(restored.reason);
        }
        if (restored.kind === "in-doubt") {
          return finishWith(restored.reason);
        }
        if (restored.kind === "resynced" && !restored.stateChanged) {
          return finishWith(restored.reason);
        }
        if (restored.kind === "failed") {
          return finishWith(restored.reason);
        }
        const restoredLimit = api.accountConfirmedState(
          restored.before,
          restored.after,
        );
        if (restoredLimit) {
          api.recordStop(restoredLimit, restored.after);
          return finishWith(restoredLimit);
        }
        if (restored.changed) {
          const uiStop = await api.ensureDialogReady();
          if (uiStop) {
            api.recordStop(uiStop, restored.after);
            return finishWith(uiStop);
          }
        }
      }

      while (true) {
        const stop = await api.externalStopReason();
        const before = api.applyServerDeadline(
          api.summarize(S.currentSync, config, context),
        );
        if (stop) {
          api.recordStop(stop, before);
          return finishWith(stop);
        }

        if (before.effectiveStatus === 0) {
          return finishWith(result.actionCount > 0 ? "server-ended" : "idle");
        }

        if (before.effectiveStatus === 1) {
          const accepted = await api.executeAction(
            "accept",
            TEAM_ORDER_IFACES.takeOrder,
            { isAgree: true, isCost: false },
            before,
          );
          if (accepted.kind === "stop" || accepted.kind === "limit") {
            api.recordStop(accepted.reason, before);
            return finishWith(accepted.reason);
          }
          if (accepted.kind === "resynced" && accepted.stateChanged) {
            continue;
          }
          if (
            accepted.kind === "resynced"
            || accepted.kind === "in-doubt"
            || accepted.kind === "failed"
          ) {
            return finishWith(accepted.reason);
          }
          const acceptedLimit = api.accountConfirmedState(
            accepted.before,
            accepted.after,
          );
          if (acceptedLimit) {
            api.recordStop(acceptedLimit, accepted.after);
            return finishWith(acceptedLimit);
          }
          if (!accepted.changed) {
            return finishWith("accept-unconfirmed");
          }
          const uiStop = await api.ensureDialogReady();
          if (uiStop) {
            api.recordStop(uiStop, accepted.after);
            return finishWith(uiStop);
          }
          continue;
        }

        if (before.effectiveStatus === 3) {
          const uiStop = await api.ensureRewardReady();
          if (uiStop) {
            api.recordStop(uiStop, before);
            return finishWith(uiStop);
          }
          await api.consumePendingMutationIfSettled();
          const lateMutationUiStop = await api.ensureRewardReady();
          if (lateMutationUiStop) {
            api.recordStop(lateMutationUiStop, before);
            return finishWith(lateMutationUiStop);
          }
          S.settlementOrderSnapshot = {
            ...(getOrder(S.currentSync) || {}),
            rwd: { ...(getOrder(S.currentSync)?.rwd || {}) },
          };
          const settled = await api.executeSettlement(before);
          if (settled.kind === "stop" || settled.kind === "limit") {
            if (settled.reason === "settlement-pending") {
              return finishWith(settled.reason);
            }
            api.recordStop(settled.reason, before);
            return finishWith(settled.reason);
          }
          if (
            ["response", "settlement"].includes(settled.kind)
            && settled.after
          ) {
            const settledLimit = api.accountConfirmedState(
              before,
              settled.after,
            );
            if (settledLimit) {
              api.recordStop(settledLimit, settled.after);
              return finishWith(settledLimit);
            }
          }
          if (
            settled.kind === "settlement"
            || settled.kind === "in-doubt"
            || settled.kind === "failed"
          ) {
            if (settled.reason === "server-ended") {
              const renewal = await api.handlePaidRenewAfterSettlement();
              if (renewal?.kind === "rollover") {
                return finishWith("paid-renew-continued");
              }
              if (renewal?.kind === "continue") continue;
              if (renewal?.stopped) api.recordStop(renewal.reason, settled.after);
              return finishWith(renewal?.reason || settled.reason);
            }
            return finishWith(settled.reason);
          }
          if (settled.after.effectiveStatus !== 3) {
            const renewal = await api.handlePaidRenewAfterSettlement();
            if (renewal?.kind === "rollover") {
              return finishWith("paid-renew-continued");
            }
            if (renewal?.kind === "continue") continue;
            if (renewal?.stopped) api.recordStop(renewal.reason, settled.after);
            return finishWith(renewal?.reason || "server-ended");
          }
          return finishWith(
            settled.after.effectiveStatus === 3
              ? "settlement-unconfirmed"
              : "server-ended",
          );
        }

        if (before.effectiveStatus !== 2) {
          api.append({
            action: "failure",
            status: "failure",
            reason: "unknown-status",
            ...eventFields(before),
          });
          return finishWith("unknown-status");
        }

        const limitReason = api.activeLimitReason(before);
        if (limitReason) {
          api.recordStop(limitReason, before);
          return finishWith(limitReason);
        }
        if (!config.orders.get(before.orderNum)) {
          api.append({
            action: "failure",
            status: "failure",
            reason: "missing-order-config",
            ...eventFields(before),
          });
          return finishWith("missing-order-config");
        }
        const dialogStop = await api.ensureDialogReady();
        if (dialogStop) {
          api.recordStop(dialogStop, before);
          return finishWith(dialogStop);
        }

        let action;
        let iface;
        const protectedFlowerRefresh =
          shouldRefreshProtectedTeamOrderFlower(before.flowerName);
        if (!protectedFlowerRefresh && before.canSubmit) {
          action = "submit";
          iface = TEAM_ORDER_IFACES.submitOrder;
        } else {
          if (protectedFlowerRefresh) {
            api.append({
              action: "protected-flower",
              status: "skipped",
              reason: "protected-flower-refresh",
              protectedFlower: true,
              ...eventFields(before),
            });
          } else {
            api.append({
              action: "inventory-shortage",
              status: "failure",
              reason: "insufficient-inventory",
              inventoryShortage: true,
              ...eventFields(before),
            });
          }
          const limiterStop = await api.refreshLimiter.acquire();
          if (limiterStop) {
            api.recordStop(limiterStop, before);
            return finishWith(limiterStop);
          }
          const afterWait = api.applyServerDeadline(
            api.summarize(S.currentSync, config, context),
          );
          if (afterWait.effectiveStatus === 3) continue;
          const afterWaitLimit = api.activeLimitReason(afterWait);
          if (afterWaitLimit) {
            api.recordStop(afterWaitLimit, afterWait);
            return finishWith(afterWaitLimit);
          }
          action = "refresh";
          iface = TEAM_ORDER_IFACES.refreshOrder;
        }

        const outcome = await api.executeAction(action, iface, {}, before);
        if (outcome.kind === "window-ended") {
          continue;
        }
        if (outcome.kind === "stop" || outcome.kind === "limit") {
          api.recordStop(outcome.reason, before);
          return finishWith(outcome.reason);
        }
        if (outcome.kind === "resynced") {
          if (outcome.stateChanged) {
            if (action === "submit") result.submittedCount += 1;
            if (action === "refresh") result.refreshedCount += 1;
            continue;
          }
          return finishWith(outcome.reason);
        }
        if (outcome.kind === "in-doubt") {
          return finishWith(outcome.reason);
        }
        if (outcome.kind === "retry") continue;
        if (outcome.kind === "failed") {
          return finishWith(outcome.reason);
        }

        const outcomeLimit = api.accountConfirmedState(
          outcome.before,
          outcome.after,
        );
        if (outcomeLimit) {
          api.recordStop(outcomeLimit, outcome.after);
          return finishWith(outcomeLimit);
        }
        if (action === "submit") result.submittedCount += 1;
        if (action === "refresh") result.refreshedCount += 1;
        const uiStop = await api.waitForNextAction(outcome.after, action);
        if (uiStop) {
          api.recordStop(uiStop, outcome.after);
          return finishWith(uiStop);
        }
      }
    } catch (error) {
      api.append({
        action: "failure",
        status: "failure",
        reason: "runner-error",
        error: safeErrorSummary(error),
        ...eventFields(api.summarize(S.currentSync, config, context)),
      });
      return finishWith("runner-error");
    } finally {
      if (!S.archiveStarted && !S.archiveQuarantined) {
        api.ensureArchive();
      }
      if (S.archive && !S.archiveQuarantined) {
        const finalSummary = api.summarize(S.currentSync, config, context);
        const rewardOrder =
          S.settlementOrderSnapshot || getOrder(S.currentSync) || null;
        const calculatedReward = calculateTeamOrderReward(
          rewardOrder,
          config,
          { nobleExpAdd: context.nobleExpAdd },
        );
        const serverOrderNum = result.finalReason === "paid-renew-continued"
          ? rewardOrder?.orderNum ?? finalSummary.orderNum ?? null
          : finalSummary.orderNum ?? rewardOrder?.orderNum ?? null;
        const completedOrderCount =
          completedCountFromServerOrderNum(serverOrderNum);
        const rewardDetails = buildRewardDetails(
          rewardOrder?.rwd,
          calculatedReward,
          context.rewardItemNames,
        );
        S.archiveFinishValue = shouldFinishArchive(result.finalReason)
          ? {
              finalStatus: finalStatusFor(result.finalReason),
              finalOrderNum: serverOrderNum,
              serverOrderNum,
              completedOrderCount,
              multiplier: calculatedReward.multiplier,
              reward: {
                raw: rewardOrder?.rwd ?? null,
                calculated: calculatedReward,
                ...rewardDetails,
              },
              stopReason: result.finalReason,
              paidRenewAvailable: result.paidRenewAvailable,
              paidRenewSkipped: result.paidRenewSkipped,
              paidRenewPurchasedCount: result.paidRenewPurchasedCount,
              paidRenewConfirmedCost: result.paidRenewConfirmedCost,
            }
          : null;
        if (S.oneShotArchive) {
          if (S.archiveFinishValue != null) {
            S.archiveCloseDeadlineMs =
              archiveMonotonicMs() + archiveCallTimeoutMs;
            await api.archiveCall("commit", {
              initial: S.archiveInitial,
              events: S.pendingArchiveEvents,
              result: S.archiveFinishValue,
            });
            if (O.oneShotArchiveSession?.archive === S.archive) {
              O.oneShotArchiveSession = null;
            }
            if (O.provisionalArchiveSession?.events === S.pendingArchiveEvents) {
              O.provisionalArchiveSession = null;
            }
          }
        } else {
          S.archiveCloseRequested = true;
          S.archiveCloseDeadlineMs =
            archiveMonotonicMs() + archiveCallTimeoutMs;
          api.queueArchiveWork();
          await api.waitForArchiveClose();
        }
      }
      if (
        !O.resultInDoubt
        && result.finalReason === "server-ended"
        && api.summarize(S.currentSync, config, context).effectiveStatus === 0
        && !selectEarliestStoredOrder(storedOrdersOf(S.currentSync), nowMs())
      ) {
        O.challengeSafety = null;
      }
      if (
        !S.archive
        && shouldFinishArchive(result.finalReason)
        && result.finalReason !== "settlement-pending"
      ) {
        O.provisionalArchiveSession = null;
      }
      const finalSummary = api.summarize(S.currentSync, config, context);
      if (
        shouldFinishArchive(result.finalReason)
        || (
          finalSummary.effectiveStatus === 0
          && !selectEarliestStoredOrder(storedOrdersOf(S.currentSync), nowMs())
        )
      ) {
        api.publishStatus(null);
      } else {
        api.publishActiveStatus(finalSummary);
      }
    }
  }

  return { run, finishWith };
}
