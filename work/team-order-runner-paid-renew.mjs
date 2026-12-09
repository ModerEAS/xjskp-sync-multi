import { TEAM_ORDER_IFACES } from "./team-order-state.mjs";
import {
  eventFields,
  getOrder,
  normalizePaidRenewCost,
  paidRenewBalance,
  responseHasTeamState,
  safeErrorSummary,
  safeServerErrorSummary,
  stableChallengeIdentityKey,
} from "./team-order-runner-support.mjs";

export function createTeamOrderPaidRenew({ S, O, api, result, context, config, capability, profileId, uid, nowMs, mergeSync }) {
  function appendPaidRenewSkip(reason, description, extra = {}) {
    if (result.paidRenewSkipped) return;
    result.paidRenewSkipped = true;
    api.append({
      action: "paid-renew-skipped",
      status: "skipped",
      reason,
      description,
      serverConfirmed: false,
      ...extra,
    });
  }

  S.paidRenewProtectionReadError = null;

  async function readPaidRenewProtectionEnabled() {
    try {
      if (typeof context.getPaidRenewProtectionEnabled === "function") {
        return (await context.getPaidRenewProtectionEnabled()) !== false;
      }
      return capability.teamOrderPaidRenewProtectionEnabled !== false;
    } catch (error) {
      S.paidRenewProtectionReadError = safeErrorSummary(error);
      return true;
    }
  }

  async function readPaidRenewExperienceGuard() {
    try {
      if (typeof context.getPaidRenewExperienceGuard === "function") {
        return await context.getPaidRenewExperienceGuard(S.currentSync);
      }
      return context.experienceGuard || { blocked: false };
    } catch (error) {
      return {
        blocked: true,
        reason: "experience-guard-read-failed",
        error: safeErrorSummary(error),
      };
    }
  }

  function resetSafetyForPaidChallenge(after) {
    const identityKey = stableChallengeIdentityKey(
      S.currentSync,
      null,
      { profileId, uid },
    );
    const nextSafety = api.createChallengeSafety(identityKey);
    nextSafety.finishCantBuy = true;
    nextSafety.paidRenewAttempted = true;
    nextSafety.paidRenewConfirmed = true;
    O.challengeSafety = nextSafety;
    S.safety = nextSafety;
    api.observeServerDeadline(after);
  }

  function lockPaidRenewAfterUnknownResult() {
    const identityKey = stableChallengeIdentityKey(
      S.currentSync,
      null,
      { profileId, uid },
    );
    const lockedSafety = identityKey
      ? api.createChallengeSafety(identityKey)
      : S.safety;
    lockedSafety.finishCantBuy = true;
    lockedSafety.paidRenewAttempted = true;
    lockedSafety.paidRenewConfirmed = false;
    O.challengeSafety = lockedSafety;
    S.safety = lockedSafety;
    api.observeServerDeadline(api.summarize(S.currentSync, config, context));
  }

  function paidRenewConfirmation(
    after,
    cost,
    remainingNumBefore,
    balanceBefore,
  ) {
    if (![2, 3].includes(Number(after?.effectiveStatus))) return null;
    const remainingNumAfter = Number(getOrder(S.currentSync)?.remainingNum);
    const balanceAfter = paidRenewBalance(S.currentSync, cost.itemId);
    const confirmationEvidence = [];
    if (
      Number.isFinite(remainingNumBefore)
      && Number.isFinite(remainingNumAfter)
      && remainingNumAfter >= 0
      && remainingNumAfter < remainingNumBefore
    ) {
      confirmationEvidence.push("remaining-num-decreased");
    }
    if (balanceBefore - balanceAfter === cost.amount) {
      confirmationEvidence.push("yuanbao-cost-debited");
    }
    if (confirmationEvidence.length === 0) return null;
    return {
      balanceAfter,
      remainingNumAfter: Number.isFinite(remainingNumAfter)
        ? remainingNumAfter
        : null,
      confirmationEvidence,
    };
  }

  function recordPaidRenewSuccess(
    before,
    after,
    cost,
    remainingNumBefore,
    balanceBefore,
    confirmation,
  ) {
    const timestampMs = nowMs();
    const paidRenewEvent = {
      action: "paid-renew",
      status: "success",
      reason: "server-confirmed",
      description: `服务端已确认消耗 ${cost.amount} 元宝续开组团次数`,
      costItemId: cost.itemId,
      costAmount: cost.amount,
      balanceBefore,
      balanceAfter: confirmation.balanceAfter,
      remainingNumBefore,
      remainingNumAfter: confirmation.remainingNumAfter,
      confirmationEvidence: confirmation.confirmationEvidence,
      serverConfirmed: true,
      ...eventFields(before, after),
      timestampMs,
      timestamp: Number.isFinite(timestampMs)
        ? new Date(timestampMs).toISOString()
        : null,
    };
    O.paidRenewArchiveHandoff = {
      events: [paidRenewEvent],
      paidRenewState: {
        available: true,
        skipped: false,
        purchasedCount: 1,
        confirmedCost: cost.amount,
      },
    };
    resetSafetyForPaidChallenge(after);
    return { kind: "rollover" };
  }

  async function confirmPaidRenewTruth(
    before,
    cost,
    remainingNumBefore,
    balanceBefore,
    error,
  ) {
    const refreshed = await api.refreshTruthOnce("paid-renew", before);
    if (refreshed.kind === "refreshed") {
      const after = api.applyServerDeadline(
        api.summarize(S.currentSync, config, context),
      );
      const confirmation = paidRenewConfirmation(
        after,
        cost,
        remainingNumBefore,
        balanceBefore,
      );
      if (confirmation) {
        return recordPaidRenewSuccess(
          before,
          after,
          cost,
          remainingNumBefore,
          balanceBefore,
          confirmation,
        );
      }
    }
    const remainingNumAfter = Number(getOrder(S.currentSync)?.remainingNum);
    lockPaidRenewAfterUnknownResult();
    api.append({
      action: "paid-renew",
      status: "timeout",
      reason: "paid-renew-result-unknown",
      description: "付费续开结果无法由服务端权威状态确认，已停止且不会盲目重试",
      error: safeErrorSummary(error),
      costItemId: cost.itemId,
      costAmount: cost.amount,
      balanceBefore,
      balanceAfter: paidRenewBalance(S.currentSync, cost.itemId),
      remainingNumBefore,
      remainingNumAfter: Number.isFinite(remainingNumAfter)
        ? remainingNumAfter
        : null,
      confirmationEvidence: [],
      serverConfirmed: false,
      ...eventFields(before),
    });
    return {
      kind: "finish",
      reason: refreshed.kind === "stop"
        ? refreshed.reason
        : "paid-renew-result-unknown",
    };
  }

  async function declinePaidRenew(reason, description, extra = {}) {
    S.safety.paidRenewAttempted = true;
    const requested = await api.requestOnce(
      "paid-renew-decline",
      TEAM_ORDER_IFACES.takeOrder,
      { isAgree: false, isCost: true },
    );
    if (requested.kind === "stop" || requested.kind === "limit") {
      return { kind: "finish", reason: requested.reason, stopped: true };
    }

    const responseError = requested.kind === "response"
      && requested.response?.errMsg
        ? safeServerErrorSummary(requested.response)
        : null;
    const requestError = requested.kind === "error"
      ? safeErrorSummary(requested.error)
      : responseError;
    const serverConfirmed = requestError == null;
    appendPaidRenewSkip(
      reason,
      serverConfirmed
        ? `${description}，已按官方协议拒绝本次付费续开`
        : `${description}；拒绝通知未确认，已停止且不会重试`,
      {
        ...extra,
        serverConfirmed,
        ...(requestError ? { error: requestError } : {}),
      },
    );
    return undefined;
  }

  async function handlePaidRenewAfterSettlement() {
    if (S.safety.finishCantBuy) return;
    const remainingNum = Number(getOrder(S.currentSync)?.remainingNum);
    if (!Number.isFinite(remainingNum) || remainingNum <= 0) return;
    result.paidRenewAvailable = true;
    if (S.safety.paidRenewAttempted) return;

    if (await readPaidRenewProtectionEnabled()) {
      return declinePaidRenew(
        S.paidRenewProtectionReadError
          ? "paid-renew-protection-read-failed"
          : "paid-renew-protection-enabled",
        S.paidRenewProtectionReadError
          ? "元宝续次数保护读取失败，已按保护开启处理"
          : `检测到 ${remainingNum} 次付费续开机会，元宝续次数保护已开启`,
        {
          remainingNumBefore: remainingNum,
          ...(S.paidRenewProtectionReadError
            ? { error: S.paidRenewProtectionReadError }
            : {}),
        },
      );
    }
    const experienceGuard = await readPaidRenewExperienceGuard();
    if (experienceGuard?.blocked === true) {
      return declinePaidRenew(
        "experience-guard",
        "经验保护已阻止本次元宝续开",
        {
          remainingNumBefore: remainingNum,
          error: experienceGuard.error,
        },
      );
    }
    const cost = normalizePaidRenewCost(config);
    if (!cost) {
      return declinePaidRenew(
        "invalid-paid-renew-config",
        "付费续开配置不是合法的元宝正整数成本，已停止购买",
        { remainingNumBefore: remainingNum },
      );
    }
    const balance = paidRenewBalance(S.currentSync, cost.itemId);
    if (balance < cost.amount) {
      return declinePaidRenew(
        "insufficient-yuanbao",
        `元宝余额 ${balance} 不足以支付 ${cost.amount}，已停止购买`,
        {
          costItemId: cost.itemId,
          costAmount: cost.amount,
          balanceBefore: balance,
          remainingNumBefore: remainingNum,
        },
      );
    }

    const stop = await api.externalStopReason();
    if (stop) return { kind: "finish", reason: stop, stopped: true };
    S.safety.paidRenewAttempted = true;
    const before = api.applyServerDeadline(api.summarize(S.currentSync, config, context));
    const requested = await api.requestOnce(
      "paid-renew",
      TEAM_ORDER_IFACES.takeOrder,
      { isAgree: true, isCost: true },
    );
    if (requested.kind === "stop" || requested.kind === "limit") {
      return { kind: "finish", reason: requested.reason, stopped: true };
    }
    if (requested.kind === "error") {
      return confirmPaidRenewTruth(
        before,
        cost,
        remainingNum,
        balance,
        requested.error,
      );
    }
    const response = requested.response;
    if (response?.errMsg) {
      api.append({
        action: "paid-renew",
        status: "server-rejected",
        reason: "paid-renew-server-rejected",
        description: "服务端拒绝付费续开，已停止且不会重试",
        error: safeServerErrorSummary(response),
        costItemId: cost.itemId,
        costAmount: cost.amount,
        remainingNumBefore: remainingNum,
        remainingNumAfter: remainingNum,
        serverConfirmed: false,
        ...eventFields(before),
      });
      return { kind: "finish", reason: "paid-renew-server-rejected" };
    }
    if (!responseHasTeamState(response)) {
      return confirmPaidRenewTruth(
        before,
        cost,
        remainingNum,
        balance,
        new Error("Paid renewal response state is unknown"),
      );
    }

    S.currentSync = mergeSync(S.currentSync, response.value);
    result.syncValue = S.currentSync;
    const after = api.applyServerDeadline(
      api.summarize(S.currentSync, config, context),
    );
    const confirmation = paidRenewConfirmation(
      after,
      cost,
      remainingNum,
      balance,
    );
    if (!confirmation) {
      return confirmPaidRenewTruth(
        before,
        cost,
        remainingNum,
        balance,
        new Error("Paid renewal was not confirmed by an active challenge"),
      );
    }
    return recordPaidRenewSuccess(
      before,
      after,
      cost,
      remainingNum,
      balance,
      confirmation,
    );
  }

  return { appendPaidRenewSkip, readPaidRenewProtectionEnabled, readPaidRenewExperienceGuard, resetSafetyForPaidChallenge, lockPaidRenewAfterUnknownResult, paidRenewConfirmation, recordPaidRenewSuccess, confirmPaidRenewTruth, declinePaidRenew, handlePaidRenewAfterSettlement };
}
