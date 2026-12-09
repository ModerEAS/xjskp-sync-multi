import {
  DEFAULT_TEAM_ORDER_ACTION_LOCK_MS,
  TEAM_ORDER_ACTION_LOCK_IFACES,
} from "./account-command-gateway-protocol.mjs";
import { emitFlowerOrderTrace } from "./account-command-gateway-protocol.mjs";

// 经验等级布防运行时：负责等级布防相关的选项解析、动作分类、权威观查与阻断抛出。
export function createExperienceGuardRuntime({
  options,
  syncRef,
  experienceLevelGuard,
  dependencies,
}) {
  const {
    DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT,
    ExperienceActionBlockedError,
    getExperienceGuardThresholdPercent,
    isSessionExpiredError = null,
    isUserStoppedError = null,
    isValidExperienceGuardThresholdPercent,
    isWsRequestTimeoutError = null,
    logExperienceGuardActionSkip,
    summarizeAccountLevel,
    summarizeExperienceGuard,
  } = dependencies;

function defaultTeamOrderActionSleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

  const teamOrderActionLockMs = Number.isFinite(
    Number(options.teamOrderActionLockMs),
  )
    ? Math.max(0, Number(options.teamOrderActionLockMs))
    : DEFAULT_TEAM_ORDER_ACTION_LOCK_MS;
  const teamOrderActionSleep = typeof options.teamOrderActionSleep === "function"
    ? options.teamOrderActionSleep
    : defaultTeamOrderActionSleep;
  const waitForTeamOrderActionLock = (iface) => {
    if (!TEAM_ORDER_ACTION_LOCK_IFACES.has(iface)) return Promise.resolve();
    return Promise.resolve().then(() => (
      teamOrderActionSleep(teamOrderActionLockMs)
    ));
  };

  // 等级布防模式（账号设置 experienceGuardMode）：由运行方通过 options.getExperienceGuardMode
  // 每轮读取（缺省/非法 = protect，保持现状）。网关在等价的 experience-settlement.mjs 里也有
  // resolveExperienceGuardThresholdPercent / isExperienceGuardActive，这里保持同样的口径：
  //   - follow：阈值强制 0（不卡升级），但等级布防这层安全阀继续生效；
  //   - protect：阈值取账号设置，行为与旧版本逐字节一致。
  const readGuardMode = () => {
    const configured = typeof options.getExperienceGuardMode === "function"
      ? options.getExperienceGuardMode()
      : null;
    return configured === "follow" ? "follow" : "protect";
  };
  const readThresholdPercent = () => {
    if (readGuardMode() === "follow") return 0;
    const configured = typeof options.getExperienceGuardThresholdPercent === "function"
      ? options.getExperienceGuardThresholdPercent()
      : getExperienceGuardThresholdPercent();
    return isValidExperienceGuardThresholdPercent(configured)
      ? configured
      : DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT;
  };
  // 等级布防是否启用：follow 模式阈值恒为 0，但熔断/自动跟进必须继续跑，
  // 所以不能再用「thresholdPercent > 0」判断（protect 模式下两者等价）。
  const isGuardActive = () => readGuardMode() === "follow" || readThresholdPercent() > 0;

  let requestSequence = 0;

  const nextRequestId = () => (
    `exp-${options.cycle ?? "na"}-${++requestSequence}`
  );

  const isKnownBusinessRejection = (error) => Boolean(
    error?.errMsg
    || error?.code === 301
    || error?.code === "BUSINESS_REJECTED",
  );

  const isSessionExpired = (error) => (
    typeof isSessionExpiredError === "function"
      ? isSessionExpiredError(error)
      : /session expired|会话已过期|登录失效|未登录/i.test(error?.message || String(error || ""))
  );

  const isTransportUnknown = (error) => (
    typeof isWsRequestTimeoutError === "function"
      ? isWsRequestTimeoutError(error)
      : /ws closed|web socket is not open|timed out|timeout|network/i.test(
          error?.message || String(error || ""),
        )
  );

  const isUserStopped = (error) => (
    typeof isUserStoppedError === "function"
      ? isUserStoppedError(error)
      : error?.reason === "user-stopped"
        || error?.stopReason === "user-stopped"
        || /用户停止|user stopped/i.test(error?.message || String(error || ""))
  );

  const annotateAutomationClassification = (error, classification) => {
    if (error && (typeof error === "object" || typeof error === "function")) {
      error.automationClassification = {
        ...classification,
        iface: classification.iface ?? null,
        requestId: classification.requestId ?? null,
      };
      return error;
    }
    const out = new Error(String(error || "Unknown protected action error"));
    out.cause = error;
    out.automationClassification = {
      ...classification,
      iface: classification.iface ?? null,
      requestId: classification.requestId ?? null,
    };
    return out;
  };

  const observePersistentAuthority = (
    source,
    evidence = null,
    requestId = null,
    eligibleRearmRequestId = null,
  ) => {
    if (!experienceLevelGuard) return null;
    const accountLevel = summarizeAccountLevel(syncRef.current);
    if (accountLevel.level == null) return experienceLevelGuard.getState();
    const accountData = syncRef.current?.$usrTot?.data
      || syncRef.current?.$usrTot?.usr
      || {};
    const state = experienceLevelGuard.observeAuthoritative({
      level: accountLevel.level,
      currentExp: accountLevel.currentExp,
      requiredExp: accountLevel.requiredExp,
      accountUid: accountData.id ?? accountData.uid ?? accountData.usrId ?? null,
      serverIdx: accountLevel.serverIdx,
      enabled: isGuardActive(),
      mode: readGuardMode(),
      source,
      evidence: evidence ? { ...evidence, requestId } : { requestId },
      eligibleRearmRequestId,
    });
    syncRef.current = {
      ...syncRef.current,
      $experienceGuardState: state,
    };
    return state;
  };

  const throwPersistentLevelBreach = (
    iface,
    classification,
    thresholdPercent = readThresholdPercent(),
    requireArmed = false,
  ) => {
    if (!experienceLevelGuard || classification.kind === "none") return;
    const guardActive = isGuardActive();
    const decision = experienceLevelGuard.getDecision({
      enabled: guardActive,
      mode: readGuardMode(),
    });
    syncRef.current = {
      ...syncRef.current,
      $experienceGuardState: decision.state,
    };
    const mustWaitForBaseline = guardActive
      && decision.reason === "experience-level-ceiling-unarmed"
      && (
        requireArmed
        || classification.kind === "pending"
        || iface === "gs.orderTeam.recvRwd"
      );
    if (!decision.blocked && !mustWaitForBaseline) return;
    const state = decision.state || {};
    const blockedReason = mustWaitForBaseline
      ? "experience-level-ceiling-unarmed"
      : decision.reason;
    const settlementUncertain = state.invalid === true
      && decision.reason === "experience-guard-settlement-unresolved";
    const experienceGuard = {
      ...summarizeExperienceGuard(syncRef.current, {
        stopped: true,
        thresholdPercent,
      }),
      blocked: true,
      reason: blockedReason,
      armedLevel: state.armedLevel ?? null,
      ceilingLevel: state.ceilingLevel ?? null,
      breached: state.breached === true,
      breachEvidence: state.breachEvidence ?? null,
      stateRevision: state.stateRevision ?? null,
      blockedIface: iface,
      settlementKind: classification.kind,
      reasonText: mustWaitForBaseline
        ? `经验等级保护尚未取得权威等级基线，已跳过 ${iface}；无经验动作继续`
        : settlementUncertain
        ? `收益请求未确认（网络中断或任务停止），已暂缓 ${iface}；未判定为经验保护线命中`
        : state.invalid
        ? `经验等级保护状态不可用（${decision.reason}），已跳过 ${iface}；无经验动作继续`
        : `经验等级上限已越过：布防等级 ${state.armedLevel ?? "未知"}，上限等级 ${state.ceilingLevel ?? "未知"}，当前权威等级 ${state.lastAuthoritativeLevel ?? "未知"}；请在控制台明确重新布防后恢复收益动作`,
    };
    logExperienceGuardActionSkip({
      cycle: options.cycle ?? null,
      action: options.action || "reward-action",
      iface,
      experienceGuard,
    });
    const error = new ExperienceActionBlockedError(experienceGuard);
    error.iface = iface;
    throw error;
  };

  const throwInvalidPendingRearm = (
    iface,
    classification,
    pending,
    thresholdPercent = readThresholdPercent(),
  ) => {
    if (!pending?.invalid || classification.kind === "none" || !isGuardActive()) return;
    const experienceGuard = {
      ...summarizeExperienceGuard(syncRef.current, {
        stopped: true,
        thresholdPercent,
      }),
      blocked: true,
      reason: pending.reason || "experience-guard-rearm-invalid",
      blockedIface: iface,
      settlementKind: classification.kind,
      reasonText: `经验等级重新布防请求不可用（${pending.reason || "experience-guard-rearm-invalid"}），已跳过 ${iface}；无经验动作继续`,
    };
    logExperienceGuardActionSkip({
      cycle: options.cycle ?? null,
      action: options.action || "reward-action",
      iface,
      experienceGuard,
    });
    const error = new ExperienceActionBlockedError(experienceGuard);
    error.iface = iface;
    throw error;
  };

  const emitSettlementAudit = (entry) => {
    options.onExperienceSettlementAudit?.(entry);
    if (entry.step === "experienceSnapshotRegression") return;
    console.log(JSON.stringify(entry));
  };

  const emitFlowerOrderSyncTrace = (entry) => {
    emitFlowerOrderTrace(options.onFlowerOrderSyncTrace, entry);
  };

  return {
    annotateAutomationClassification,
    emitFlowerOrderSyncTrace,
    emitSettlementAudit,
    isGuardActive,
    isKnownBusinessRejection,
    isSessionExpired,
    isTransportUnknown,
    isUserStopped,
    nextRequestId,
    observePersistentAuthority,
    readGuardMode,
    readThresholdPercent,
    throwInvalidPendingRearm,
    throwPersistentLevelBreach,
    waitForTeamOrderActionLock,
  };
}
