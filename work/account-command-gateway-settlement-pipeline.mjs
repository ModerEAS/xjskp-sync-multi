import { UNINTERRUPTIBLE_TEAM_ORDER_IFACES } from "./account-command-gateway-protocol.mjs";
import { TRANSPORT_REQUEST_STATE } from "./account-command-gateway-protocol.mjs";
import {
  responseExplicitlyIncludesFlowerOrder,
  summarizeFlowerOrderTrace,
} from "./account-command-gateway-protocol.mjs";

// 结算管线：响应合并、待决结算确认、未预期结算阻断与受保护请求执行。
export function createExperienceSettlementPipeline({
  ws,
  syncRef,
  options,
  experienceConfig,
  experienceLevelGuard,
  dependencies,
  nextRequestId,
  isGuardActive,
  readThresholdPercent,
  isKnownBusinessRejection,
  isSessionExpired,
  isTransportUnknown,
  isUserStopped,
  annotateAutomationClassification,
  observePersistentAuthority,
  emitSettlementAudit,
  emitFlowerOrderSyncTrace,
  waitForTeamOrderActionLock,
}) {
  const {
    ExperienceGuardStopError,
    buildExperienceSettlementAudit,
    classifyAutomationExperienceInterface,
    estimateExperienceAction,
    logExperienceGuardActionSkip,
    mergeLandSync,
    parseExperienceSettlementEvidence,
    refreshExperienceGuardSync,
    summarizeExperienceGuard,
    washResponse,
  } = dependencies;

  let unexpectedSettlement = null;
  const setUnexpectedSettlement = (value) => {
    unexpectedSettlement = value;
  };

  const authoritySyncIfaces = new Set([
    "gs.index.login",
    "gs.usr.lazySync",
    "gs.usr.heartTick",
  ]);

  const mergeSuccessfulResponse = (
    iface,
    raw,
    classification,
    estimate = null,
    requestId = null,
    eligibleRearmRequestId = null,
  ) => {
    const rsp = washResponse(raw);
    if (rsp.errMsg || !rsp.value) {
      return {
        raw,
        rsp,
        actualExpDelta: 0,
        businessRejected: Boolean(rsp.errMsg),
      };
    }
    const beforeFlowerOrder = summarizeFlowerOrderTrace(syncRef.current);
    const responseIncludesFlowerOrder = responseExplicitlyIncludesFlowerOrder(rsp.value);
    const responseFlowerOrder = responseIncludesFlowerOrder
      ? summarizeFlowerOrderTrace(rsp.value)
      : null;
    const evidence = parseExperienceSettlementEvidence(syncRef.current, rsp.value);
    syncRef.current = mergeLandSync(syncRef.current, rsp.value);
    if (responseIncludesFlowerOrder) {
      emitFlowerOrderSyncTrace({
        step: "flowerOrderResponseMergeTrace",
        iface,
        requestId,
        before: beforeFlowerOrder,
        response: responseFlowerOrder,
        after: summarizeFlowerOrderTrace(syncRef.current),
      });
    }
    const audit = buildExperienceSettlementAudit({
      cycle: options.cycle ?? null,
      requestId,
      iface,
      settlementKind: classification.kind,
      estimate,
      evidence,
    });
    if (
      evidence.responseLevel != null
      || (authoritySyncIfaces.has(iface) && eligibleRearmRequestId)
    ) {
      observePersistentAuthority(
        evidence.responseLevel != null ? iface : `${iface}-no-change-confirmed`,
        evidence,
        requestId,
        eligibleRearmRequestId,
      );
    }
    emitSettlementAudit(audit);
    if (evidence.regression) {
      emitSettlementAudit({
        ...audit,
        step: "experienceSnapshotRegression",
      });
      console.warn(JSON.stringify({
        ...audit,
        step: "experienceSnapshotRegression",
      }));
    }
    const actualExpDelta = Number.isFinite(Number(evidence.actualExpDelta))
      ? Number(evidence.actualExpDelta)
      : 0;
    const exceedsPrediction = estimate?.known === true
      && Number.isFinite(Number(estimate.maxExp))
      && actualExpDelta > Number(estimate.maxExp);
    const evidenceConflict = audit.conflict;
    const unexpected = !authoritySyncIfaces.has(iface)
      && (
        evidenceConflict
        || (
          actualExpDelta > 0
          && (
            classification.kind === "none"
            || classification.kind === "pending"
            || exceedsPrediction
          )
        )
      );
    if (unexpected) {
      setUnexpectedSettlement({
        requestId,
        iface,
        settlementKind: classification.kind,
        actualExpDelta,
        predictedMaxExp: estimate?.maxExp ?? null,
        reason: evidence.regression
          ? "experience-snapshot-regression"
          : evidenceConflict
            ? "experience-evidence-conflict"
            : exceedsPrediction
              ? "experience-exceeded-prediction"
              : "experience-unexpected-settlement",
        conflict: audit.conflict,
        conflictReason: audit.conflictReason,
      });
      options.onUnexpectedExperienceSettlement?.(unexpectedSettlement);
      console.warn(JSON.stringify({
        step: "experienceUnexpectedSettlement",
        cycle: options.cycle ?? null,
        ...unexpectedSettlement,
      }));
    }
    return { raw, rsp, actualExpDelta, evidence, audit };
  };

  const reconcilePendingSettlement = async ({
    responseIface,
    responseValue,
    requestId,
  }) => {
    if (!experienceLevelGuard || typeof options.resolveProtectedActionSettlement !== "function") {
      return null;
    }
    const pending = experienceLevelGuard.getPendingSettlement?.();
    if (!pending || pending.invalid || pending.requestId === requestId) return null;
    const result = await options.resolveProtectedActionSettlement({
      pending,
      responseIface,
      responseValue,
      syncValue: syncRef.current,
      recoveryRequest: experienceLevelGuard.getPendingSettlementRecovery?.() ?? null,
    });
    if (!result || result.status === "not-applicable") return null;
    if (result.status === "confirmed" || result.status === "rejected") {
      const state = experienceLevelGuard.resolveProtectedAction({
        requestId: pending.requestId,
        outcome: result.status,
        source: result.source || responseIface,
        reason: result.reason || null,
        recoveryRequestId: result.recoveryRequestId || null,
      });
      syncRef.current = {
        ...syncRef.current,
        $experienceGuardState: state,
      };
      observePersistentAuthority(
        `settlement-resolution:${responseIface}`,
        null,
        requestId,
      );
      return result;
    }
    experienceLevelGuard.recordProtectedActionCheck?.({
      requestId: pending.requestId,
      source: result.source || responseIface,
      reason: result.reason || "authority-proof-inconclusive",
    });
    return result;
  };

  const throwUnexpectedSettlement = (iface, arg = {}, thresholdPercent = readThresholdPercent()) => {
    if (!unexpectedSettlement) return;
    const classification = classifyAutomationExperienceInterface(iface);
    const estimate = ["direct", "conditional"].includes(classification.kind)
      ? estimateExperienceAction({
          iface,
          arg,
          syncValue: syncRef.current,
          config: experienceConfig,
        })
      : null;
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
      experienceSource: "blocked-existing-conflict",
      conflict: true,
      conflictReason:
        unexpectedSettlement.conflictReason
        || unexpectedSettlement.reason,
    }));
    const base = summarizeExperienceGuard(syncRef.current, {
      stopped: true,
      thresholdPercent,
    });
    const experienceGuard = {
      ...base,
      blocked: true,
      reason: unexpectedSettlement.reason,
      reasonText: `经验保护：接口 ${unexpectedSettlement.iface} 出现未预期经验 ${unexpectedSettlement.actualExpDelta}，已停止后续收益动作`,
      unexpectedSettlement,
      blockedIface: iface,
    };
    logExperienceGuardActionSkip({
      cycle: options.cycle ?? null,
      action: options.action || "reward-action",
      iface,
      experienceGuard,
    });
    throw new ExperienceGuardStopError(experienceGuard);
  };

  const requestAndMerge = async (
    iface,
    arg,
    token,
    classification,
    estimate = null,
    requestContext = {},
  ) => {
    const requestId = nextRequestId();
    const eligibleRearmRequestId = experienceLevelGuard
      ?.getPendingRearm?.()?.requestId ?? null;
    const persistentIntentRequired = Boolean(
      experienceLevelGuard
      && classification.kind !== "none"
      // 用「布防是否启用」而不是阈值：follow 模式阈值 0 时仍保留结算不确定性保护
      // （未知结算和等级熔断是两件事，放宽等级布防不等于放弃网络异常的 fail-closed）。
      && isGuardActive()
      && !UNINTERRUPTIBLE_TEAM_ORDER_IFACES.has(iface),
    );
    let persistentIntentStarted = false;
    let phase = "before-send";
    try {
      if (persistentIntentRequired) {
        try {
          experienceLevelGuard.beginProtectedAction({
            requestId,
            iface,
            actionArgs: arg,
            actionEvidence: requestContext?.experienceActionEvidence || null,
          });
          persistentIntentStarted = true;
        } catch (error) {
          throw annotateAutomationClassification(error, {
            category: "send-before",
            phase: "before-send",
            settlement: "not-sent",
            reason: "protected-intent-persist-failed",
            iface,
            requestId,
          });
        }
      }
      phase = "request-in-flight";
      const raw = await ws.request(iface, arg, token, requestContext);
      phase = "response-received";
      const merged = mergeSuccessfulResponse(
        iface,
        raw,
        classification,
        estimate,
        requestId,
        eligibleRearmRequestId,
      );
      if (merged?.businessRejected) {
        if (persistentIntentStarted) {
          experienceLevelGuard.completeProtectedAction({ requestId });
          persistentIntentStarted = false;
        }
        return raw;
      }
      await reconcilePendingSettlement({
        responseIface: iface,
        responseValue: merged?.rsp?.value ?? null,
        requestId,
      });
      let postActionVerification = Promise.resolve();
      if (
        persistentIntentStarted
        && merged?.evidence?.responseLevel == null
      ) {
        const verificationRequestId = nextRequestId();
        phase = "post-action-verification";
        postActionVerification = refreshExperienceGuardSync(
          ws,
          token,
          syncRef.current,
          "experienceGuardVerifyAfterAction",
          options.cycle ?? null,
          {
            requestId: verificationRequestId,
            onAudit: emitSettlementAudit,
            returnEvidence: true,
            thresholdPercent: readThresholdPercent(),
          },
        ).then((verification) => {
          syncRef.current = verification.syncValue;
          observePersistentAuthority(
            verification.evidence.responseLevel != null
              ? "post-action-authority-verification"
              : "post-action-authority-no-change-confirmed",
            verification.evidence,
            verificationRequestId,
          );
        });
      }
      // Keep the protocol spacing after the post-action authority refresh.
      // Starting the delay in parallel with lazySync lets the next team-order
      // mutation run immediately after a slow refresh, which can close the
      // socket while its protected settlement intent is still pending.
      await postActionVerification;
      phase = "complete-intent";
      await waitForTeamOrderActionLock(iface);
      if (persistentIntentStarted) {
        experienceLevelGuard.completeProtectedAction({ requestId });
        persistentIntentStarted = false;
      }
      return raw;
    } catch (error) {
      const businessRejected = isKnownBusinessRejection(error);
      if (businessRejected && persistentIntentStarted) {
        try {
          experienceLevelGuard.completeProtectedAction({ requestId });
          persistentIntentStarted = false;
        } catch (completionError) {
          annotateAutomationClassification(completionError, {
            category: "local-error",
            phase: "complete-intent",
            settlement: "unknown",
            reason: "business-rejection-intent-clear-failed",
            iface,
            requestId,
          });
        }
      }
      if (persistentIntentStarted) {
        const sessionExpired = isSessionExpired(error);
        const transportUnknown = isTransportUnknown(error);
        const transportRequestStarted = requestContext?.[TRANSPORT_REQUEST_STATE]?.started === true;
        const userStoppedBeforeSend = isUserStopped(error) && !transportRequestStarted;
        if (userStoppedBeforeSend) {
          try {
            experienceLevelGuard.cancelProtectedActionBeforeSend({
              requestId,
              reason: "user-stopped-before-send",
              message: error?.message || "用户停止",
            });
            persistentIntentStarted = false;
            annotateAutomationClassification(error, {
              category: "operator",
              phase: "before-send",
              settlement: "not-sent",
              reason: "user-stopped-before-send",
              iface,
              requestId,
            });
          } catch (cancellationError) {
            annotateAutomationClassification(error, {
              category: "local-error",
              phase: "cancel-before-send",
              settlement: "unknown",
              reason: "pre-send-cancellation-persist-failed",
              iface,
              requestId,
            });
            error.cancellationError = cancellationError;
          }
        }
        if (!userStoppedBeforeSend && persistentIntentStarted) {
          const category = phase === "post-action-verification"
          ? "post-action-verification-failed"
          : sessionExpired
            ? "session-expired"
            : transportUnknown || phase === "request-in-flight"
              ? "settlement-unknown"
              : "local-error";
          try {
            experienceLevelGuard.markProtectedActionUncertain({
              requestId,
              category,
              reason: category === "settlement-unknown"
                ? "request-settlement-unknown"
                : category,
              message: error?.message || String(error),
              phase,
            });
          } catch (persistenceError) {
            annotateAutomationClassification(persistenceError, {
              category: "local-error",
              phase: "persist-uncertainty",
              settlement: "unknown",
              reason: "uncertainty-persist-failed",
              iface,
              requestId,
            });
          }
          persistentIntentStarted = false;
          annotateAutomationClassification(error, {
            category,
            phase,
            settlement: "unknown",
            reason: category,
            iface,
            requestId,
          });
        }
      } else if (businessRejected) {
        annotateAutomationClassification(error, {
          category: "business-rejected",
          phase,
          settlement: "rejected",
          reason: "explicit-business-rejection",
          iface,
          requestId,
        });
      }
      if (["direct", "conditional"].includes(classification.kind)) {
        emitSettlementAudit(buildExperienceSettlementAudit({
          cycle: options.cycle ?? null,
          requestId,
          iface,
          settlementKind: classification.kind,
          estimate,
          evidence: parseExperienceSettlementEvidence(
            syncRef.current,
            null,
          ),
          experienceSource: "request-failed",
          conflict: false,
          conflictReason: null,
        }));
      }
      throw error;
    }
  };

  return {
    mergeSuccessfulResponse,
    reconcilePendingSettlement,
    requestAndMerge,
    setUnexpectedSettlement,
    throwUnexpectedSettlement,
  };
}
