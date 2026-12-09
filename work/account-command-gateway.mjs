import { createRateLimitGuard } from "./rate-limit-guard.mjs";
import { UNINTERRUPTIBLE_TEAM_ORDER_IFACES } from "./account-command-gateway-protocol.mjs";
import { createExperienceGuardRuntime } from "./account-command-gateway-guard-runtime.mjs";
import { createExperienceSettlementPipeline } from "./account-command-gateway-settlement-pipeline.mjs";

export {
  createAccountCommandGateway,
  isAccountCommandGateway,
} from "./account-command-gateway-core.mjs";

export function createExperienceCommandClient(
  ws,
  gsToken,
  syncRef,
  options = {},
  dependencies = {},
) {
  const {
    ExperienceActionBlockedError,
    buildExperienceSettlementAudit,
    classifyAutomationExperienceInterface,
    estimateExperienceAction,
    evaluateExperienceAction,
    formatExperienceGuardThresholdPercent,
    isAuthorizedTeamColdStartRequest,
    loadExperienceSettlementConfig,
    logExperienceGuardActionSkip,
    parseExperienceSettlementEvidence,
    refreshExperienceGuardSync,
    summarizeAccountLevel,
    summarizeExperienceGuard,
  } = dependencies;

  const experienceConfig = options.experienceConfig || loadExperienceSettlementConfig();
  const experienceLevelGuard = options.experienceLevelGuard || null;
  const rateLimitGuard = options.rateLimitGuard || createRateLimitGuard({});

  const onRateLimited = typeof options.onRateLimited === "function"
    ? options.onRateLimited
    : null;

  let experienceQueue = Promise.resolve();

  const guardRuntime = createExperienceGuardRuntime({
    options,
    syncRef,
    experienceLevelGuard,
    dependencies,
  });
  const {
    emitSettlementAudit,
    nextRequestId,
    observePersistentAuthority,
    readGuardMode,
    readThresholdPercent,
    throwInvalidPendingRearm,
    throwPersistentLevelBreach,
  } = guardRuntime;

  const settlementPipeline = createExperienceSettlementPipeline({
    ws,
    syncRef,
    options,
    experienceConfig,
    experienceLevelGuard,
    dependencies,
    nextRequestId,
    isGuardActive: guardRuntime.isGuardActive,
    readThresholdPercent,
    isKnownBusinessRejection: guardRuntime.isKnownBusinessRejection,
    isSessionExpired: guardRuntime.isSessionExpired,
    isTransportUnknown: guardRuntime.isTransportUnknown,
    isUserStopped: guardRuntime.isUserStopped,
    annotateAutomationClassification: guardRuntime.annotateAutomationClassification,
    observePersistentAuthority,
    emitSettlementAudit,
    emitFlowerOrderSyncTrace: guardRuntime.emitFlowerOrderSyncTrace,
    waitForTeamOrderActionLock: guardRuntime.waitForTeamOrderActionLock,
  });
  const {
    requestAndMerge,
    setUnexpectedSettlement,
    throwUnexpectedSettlement,
  } = settlementPipeline;

  const runExperienceExclusive = (operation) => {
    const run = experienceQueue.then(operation, operation);
    experienceQueue = run.catch(() => {});
    return run;
  };

  observePersistentAuthority(
    "account-session-start",
    null,
    null,
    options.initialAuthorityEligibleRearmRequestId ?? null,
  );

  return {
    ...ws,
    observeAuthoritativeSync(syncValue, source = "gateway-observe-sync", evidence = null) {
      syncRef.current = syncValue;
      return observePersistentAuthority(source, evidence);
    },
    async request(iface, arg, token = gsToken, requestContext = {}) {
      const classification = classifyAutomationExperienceInterface(iface);
      const uninterruptibleTeamOrder = UNINTERRUPTIBLE_TEAM_ORDER_IFACES.has(iface);
      const initialThresholdPercent = readThresholdPercent();
      const initialPendingRearm = experienceLevelGuard?.getPendingRearm?.() ?? null;
      if (!uninterruptibleTeamOrder) {
        throwInvalidPendingRearm(
          iface,
          classification,
          initialPendingRearm,
          initialThresholdPercent,
        );
      }
      const hasActionablePendingRearm = Boolean(
        initialPendingRearm
        && !initialPendingRearm.invalid
        && initialPendingRearm.requestId,
      );
      if (!uninterruptibleTeamOrder && !hasActionablePendingRearm) {
        throwPersistentLevelBreach(iface, classification, initialThresholdPercent);
      }
      if (uninterruptibleTeamOrder) {
        return requestAndMerge(iface, arg, token, classification, null, requestContext);
      }
      const activeTeamOrderReward =
        iface === "gs.orderTeam.recvRwd"
        && Number(syncRef.current?.orderTeamTot?.orderTeam?.status) === 3;
      if (classification.kind === "none") {
        return requestAndMerge(iface, arg, token, classification, null, requestContext);
      }
      if (classification.kind === "pending" && !hasActionablePendingRearm) {
        throwUnexpectedSettlement(iface, arg, initialThresholdPercent);
        return requestAndMerge(iface, arg, token, classification, null, requestContext);
      }

      return runExperienceExclusive(async () => {
        const thresholdPercent = readThresholdPercent();
        const thresholdPercentText = formatExperienceGuardThresholdPercent(thresholdPercent);
        const thresholdLabel = readGuardMode() === "follow"
          ? "等级自动跟进，不设门槛"
          : thresholdPercent > 0
            ? `${thresholdPercentText}%门槛`
            : "不设门槛";
        if (!activeTeamOrderReward) {
          throwUnexpectedSettlement(iface, arg, thresholdPercent);
        }
        let refreshResult;
        const refreshRequestId = nextRequestId();
        const refreshEligibleRearmRequestId = experienceLevelGuard
          ?.getPendingRearm?.()?.requestId ?? null;
        try {
          refreshResult = await refreshExperienceGuardSync(
            ws,
            token,
            syncRef.current,
            "experienceGuardRefreshBeforeAction",
            options.cycle ?? null,
            {
              requestId: refreshRequestId,
              onAudit: emitSettlementAudit,
              returnEvidence: true,
              thresholdPercent,
            },
          );
          syncRef.current = refreshResult.syncValue;
          if (
            refreshResult.evidence.responseLevel != null
            || refreshEligibleRearmRequestId
          ) {
            observePersistentAuthority(
              refreshResult.evidence.responseLevel != null
                ? "gs.usr.lazySync"
                : "gs.usr.lazySync-no-change-confirmed",
              refreshResult.evidence,
              refreshRequestId,
              refreshEligibleRearmRequestId,
            );
          }
        } catch (err) {
          const experienceGuard = {
            ...summarizeExperienceGuard(syncRef.current, { thresholdPercent }),
            blocked: true,
            reason: "authority-refresh-failed",
            reasonText: `权威经验刷新失败，已暂缓 ${iface}；未判定为经验保护线命中`,
          };
          const blockedEstimate = estimateExperienceAction({
            iface,
            arg,
            syncValue: syncRef.current,
            config: experienceConfig,
          });
          emitSettlementAudit(buildExperienceSettlementAudit({
            cycle: options.cycle ?? null,
            requestId: nextRequestId(),
            iface,
            settlementKind: classification.kind,
            estimate: blockedEstimate,
            evidence: parseExperienceSettlementEvidence(
              syncRef.current,
              null,
            ),
            experienceSource: "blocked-refresh-failed",
            conflict: false,
            conflictReason: null,
          }));
          logExperienceGuardActionSkip({
            cycle: options.cycle ?? null,
            action: options.action || "reward-action",
            iface,
            experienceGuard,
            error: err?.message || String(err),
          });
          const skip = new ExperienceActionBlockedError(experienceGuard);
          skip.iface = iface;
          skip.cause = err;
          throw skip;
        }
        throwPersistentLevelBreach(iface, classification, thresholdPercent, true);
        if (typeof options.validateActionAfterAuthorityRefresh === "function") {
          const validation = await options.validateActionAfterAuthorityRefresh({
            iface,
            arg,
            syncValue: syncRef.current,
            requestContext,
            cycle: options.cycle ?? null,
          });
          if (validation?.ok === false) {
            const rejected = new Error(
              validation.reasonText || validation.reason || "Action no longer matches the final authority snapshot",
            );
            rejected.code = "ACTION_AUTHORITY_REJECTED";
            rejected.iface = iface;
            rejected.authorityValidation = validation;
            // This is an authority/identity rejection before the protected
            // request starts; it must not be reported as an experience-guard
            // block or an unexpected settlement.
            throw rejected;
          }
        }
        if (classification.kind === "pending") {
          return requestAndMerge(iface, arg, token, classification, null, requestContext);
        }
        if (refreshResult.evidence.conflict && !activeTeamOrderReward) {
          const blockedEstimate = estimateExperienceAction({
            iface,
            arg,
            syncValue: syncRef.current,
            config: experienceConfig,
          });
          setUnexpectedSettlement({
            requestId: refreshRequestId,
            iface: "gs.usr.lazySync",
            settlementKind: "authority-refresh",
            actualExpDelta: refreshResult.evidence.actualExpDelta,
            predictedMaxExp: null,
            reason: refreshResult.evidence.regression
              ? "experience-snapshot-regression"
              : "experience-evidence-conflict",
            conflict: true,
            conflictReason: refreshResult.evidence.conflictReason,
          });
          emitSettlementAudit(buildExperienceSettlementAudit({
            cycle: options.cycle ?? null,
            requestId: nextRequestId(),
            iface,
            settlementKind: classification.kind,
            estimate: blockedEstimate,
            evidence: refreshResult.evidence,
            experienceSource: "blocked-evidence-conflict",
            conflict: true,
            conflictReason: refreshResult.evidence.conflictReason,
          }));
          const experienceGuard = {
            ...summarizeExperienceGuard(syncRef.current, { thresholdPercent }),
            blocked: true,
            reason: refreshResult.evidence.regression
              ? "experience-snapshot-regression"
              : "experience-evidence-conflict",
            reasonText: refreshResult.evidence.regression
              ? `${iface} 执行前权威刷新出现同等级经验回退，已保留保护上界并跳过当前有经验动作`
              : `${iface} 执行前权威刷新出现经验响应冲突，已保留保护上界并跳过当前有经验动作`,
          };
          throw new ExperienceActionBlockedError(experienceGuard);
        }

        const estimate = estimateExperienceAction({
          iface,
          arg,
          syncValue: syncRef.current,
          config: experienceConfig,
        });
        if (activeTeamOrderReward) {
          return requestAndMerge(
            iface,
            arg,
            token,
            classification,
            estimate,
            requestContext,
          );
        }
        if (isAuthorizedTeamColdStartRequest(iface, requestContext)) {
          console.log(JSON.stringify({
            step: "teamOrderColdStartExperienceBypass",
            cycle: options.cycle ?? null,
            iface,
            reason: requestContext.teamTriggerDecision.reason,
            teamOrderReservationId:
              requestContext.teamTriggerDecision.teamOrderReservationId,
            predictedMaxExp: estimate.maxExp ?? null,
          }));
          return requestAndMerge(
            iface,
            arg,
            token,
            classification,
            estimate,
            requestContext,
          );
        }
        const accountLevel = summarizeAccountLevel(syncRef.current);
        const decision = evaluateExperienceAction({
          account: {
            known: accountLevel.currentExp != null && accountLevel.requiredExp != null,
            currentExp: accountLevel.currentExp,
            requiredExp: accountLevel.requiredExp,
          },
          estimate,
          thresholdPercent,
        });
        const summarizedGuard = summarizeExperienceGuard(syncRef.current, {
          stopped: decision.blocked,
          thresholdPercent,
        });
        const guard = {
          ...summarizedGuard,
          blocked: decision.blocked,
          reason: decision.reason,
          settlementKind: classification.kind,
          predictedMinExp: estimate.minExp,
          predictedMaxExp: estimate.maxExp,
          predictionSource: estimate.source,
          projectedExp: decision.projectedExp ?? null,
          thresholdPercent: decision.thresholdPercent ?? summarizedGuard.thresholdPercent,
          thresholdRemainingExp:
            decision.thresholdRemainingExp ?? summarizedGuard.thresholdRemainingExp,
          protectionLimitExp:
            decision.protectionLimitExp ?? summarizedGuard.protectionLimitExp,
          remainingToProtectionExp:
            decision.remainingToProtectionExp ?? summarizedGuard.remainingToProtectionExp,
          reasonText: decision.blocked
            ? `经验保护（${thresholdLabel}）：${iface} 预测经验上界 ${estimate.maxExp ?? "未知"}，距保护线 ${decision.remainingToProtectionExp ?? summarizedGuard.remainingToProtectionExp ?? "未知"}，已跳过当前有经验动作，无经验动作继续`
            : `经验保护（${thresholdLabel}）：${iface} 预测经验上界 ${estimate.maxExp}，距保护线 ${decision.remainingToProtectionExp ?? summarizedGuard.remainingToProtectionExp ?? "未知"}，经验空间充足`,
        };
        if (decision.blocked) {
          emitSettlementAudit(buildExperienceSettlementAudit({
            cycle: options.cycle ?? null,
            requestId: nextRequestId(),
            iface,
            settlementKind: classification.kind,
            estimate,
            evidence: parseExperienceSettlementEvidence(
              syncRef.current,
              null,
            ),
            experienceSource: "blocked-before-request",
            conflict: false,
            conflictReason: null,
          }));
          logExperienceGuardActionSkip({
            cycle: options.cycle ?? null,
            action: options.action || "reward-action",
            iface,
            experienceGuard: guard,
          });
          throw new ExperienceActionBlockedError(guard);
        }

        return requestAndMerge(iface, arg, token, classification, estimate, requestContext);
      });
    },
    getRateLimitState() {
      return rateLimitGuard.snapshot();
    },
    close() {
      return ws.close?.();
    },
  };
}
