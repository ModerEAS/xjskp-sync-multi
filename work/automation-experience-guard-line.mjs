// 经验保护线（判定层）：等级布防阈值、结算证据、动作拦截判定。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（第三步第 4 批），逻辑零改动。
// ⚠️ 不含模块级可变状态（ESM 单例会让状态跨用例泄漏，见 progress.md 第 3 批）。

import { roundPercent, summarizeAccountLevel } from "./automation-config-cache.mjs";
import { buildAutomationStoppedSummary, ExperienceGuardStopError } from "./automation-errors.mjs";
import {
  formatExperienceGuardThresholdPercent,
  getExperienceGuardMode,
  getExperienceGuardThresholdPercent,
} from "./automation-settings-readers.mjs";
import { summarizeCyclicNoteStatus } from "./cyclic-note-state.mjs";
import {
  calculateExperienceGuardThreshold,
  classifyExperienceInterface,
  DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT,
  isExperienceGuardActive,
  isValidExperienceGuardThresholdPercent,
  normalizeExperienceGuardMode,
} from "./experience-settlement.mjs";
import { resolveGardenNowMs, resolveResourceActionTime } from "./garden-action-time.mjs";
import { toFiniteNumber } from "./garden-item-utils.mjs";
import {
  mergeGameSync as mergeLandSync,
  parseExperienceSettlementEvidence,
  summarizeLand as summarizeBaseLand,
} from "./garden-state.mjs";
import { LEVEL_REWARD_IFACES } from "./level-reward-state.mjs";
import { ORDER_FLOWER_IFACES } from "./order-state.mjs";
import { requestSync } from "./game-protocol-gateway.mjs";
import { formatWanNumber } from "./status-format.mjs";
import { SHOP_GIFTBAG_IFACES } from "./video-reward.mjs";
import { WATERWHEEL_IFACES } from "./waterwheel-state.mjs";

export function summarizeLand(syncValue, timeInput) {
  return summarizeBaseLand(syncValue, resolveGardenNowMs(syncValue, timeInput));
}

export function summarizeCyclicNoteWithResourceActionTime(syncValue, options = {}, { forceCurrentTime = false } = {}) {
  const actionTime = resolveResourceActionTime(syncValue, forceCurrentTime
    ? { ...options, actionTime: null, timeAuthority: syncValue?.$timeAuthority || null }
    : options);
  return summarizeCyclicNoteStatus(syncValue, {
    nowMs: actionTime.nowMs,
    timeTrusted: actionTime.timeTrusted === true,
    clockSource: actionTime.clockSource,
    timeAuthorityReason: actionTime.timeAuthorityReason
      || (actionTime.timeTrusted === true ? null : "no-trusted-time-authority"),
    ...(options.cyclicNoteConfig ? { cyclicNoteConfig: options.cyclicNoteConfig } : {}),
    ...(options.itemNameMap ? { itemNameMap: options.itemNameMap } : {}),
  });
}

export function summarizeExperienceGuard(syncValue, options = {}) {
  const accountLevel = options.accountLevel || summarizeAccountLevel(syncValue, options);
  const guardMode = normalizeExperienceGuardMode(
    options.experienceGuardMode === undefined
      ? getExperienceGuardMode()
      : options.experienceGuardMode,
  );
  const thresholdPercent = isValidExperienceGuardThresholdPercent(options.thresholdPercent)
    ? options.thresholdPercent
    : getExperienceGuardThresholdPercent();
  // follow 模式下阈值恒为 0，但等级布防安全阀仍然启用：不能再用 thresholdPercent > 0
  // 判断"布防是否在保护"，否则异常跳跃熔断会在 UI/状态文档里显示成正常。
  // 注意这里必须用**解析后**的阈值：protect 模式下多数调用方不传 options.thresholdPercent，
  // 若用原始入参判断会把 protect 的越级熔断整段关掉。
  const guardActive = isExperienceGuardActive(guardMode, thresholdPercent);
  const thresholdPercentText = formatExperienceGuardThresholdPercent(thresholdPercent);
  const thresholdLabel = thresholdPercent > 0
    ? `${thresholdPercentText}%门槛`
    : "不设门槛";
  const currentExp = toFiniteNumber(accountLevel.currentExp, null);
  const requiredExp = toFiniteNumber(accountLevel.requiredExp, null);
  const known = currentExp != null && requiredExp != null && requiredExp > 0;
  const progressPercentRaw = known ? (currentExp / requiredExp) * 100 : null;
  const progressPercent = progressPercentRaw == null ? null : roundPercent(progressPercentRaw);
  const remainingExp = known ? Math.max(0, requiredExp - currentExp) : null;
  const threshold = calculateExperienceGuardThreshold(requiredExp, thresholdPercent);
  const thresholdReached =
    thresholdPercent > 0
    && known
    && remainingExp <= threshold.thresholdRemainingExp;
  const persistentState = syncValue?.$experienceGuardState || null;
  const settlementUncertain = persistentState?.invalid === true
    && persistentState?.invalidReason === "experience-guard-settlement-unresolved";
  const persistentBlocked = guardActive && (
    persistentState?.breached === true
    || persistentState?.invalid === true
  );
  const remainingToProtectionExp = known
    ? Math.max(0, remainingExp - threshold.thresholdRemainingExp)
    : null;
  const blocked = options.stopped === true || thresholdReached || persistentBlocked;
  const reason = persistentState?.invalid && guardActive
    ? persistentState.invalidReason || "experience-guard-state-invalid"
    : persistentState?.breached && guardActive
      ? "experience-level-ceiling-breached"
      : !known
    ? "unknown"
    : thresholdReached
      ? "experience-protection-boundary"
    : blocked
      ? "experience-action-blocked"
      : "action-level-check";
  const progressText = progressPercent == null ? "-" : `${progressPercent.toFixed(1)}%`;
  const remainingText = remainingExp == null ? "-" : formatWanNumber(remainingExp);
  const remainingToProtectionText =
    remainingToProtectionExp == null ? "-" : formatWanNumber(remainingToProtectionExp);
  const blockedText = blocked
    ? (thresholdPercent > 0
        ? `已到${thresholdPercentText}%保护线，有经验动作暂停，无经验动作继续`
        : "检测到异常经验，已停止后续收益动作")
    : (thresholdPercent > 0
        ? "收益动作正常，执行前按预测经验上界复核"
        : guardMode === "follow"
          ? "follow 模式：阈值已忽略，等级上涨自动跟进；异常跳跃仍会熔断"
          : "有经验动作正常执行");
  return {
    ...threshold,
    armedLevel: persistentState?.armedLevel ?? null,
    ceilingLevel: persistentState?.ceilingLevel ?? null,
    breached: persistentState?.breached === true,
    breachEvidence: persistentState?.breachEvidence ?? null,
    stateRevision: persistentState?.stateRevision ?? null,
    settlementUncertain,
    // 等级布防模式与自动跟进统计（状态文档/UI 展示用）。
    experienceGuardMode: guardMode,
    thresholdIgnored: guardMode === "follow",
    autoFollowCount: Math.max(0, Number(persistentState?.autoFollowCount) || 0),
    lastAutoFollowAt: persistentState?.lastAutoFollowAt ?? null,
    lastAutoFollow: persistentState?.lastAutoFollow ?? null,
    autoFollowAnomaly: persistentState?.breachEvidence?.autoFollowAnomaly === true,
    experienceProtectionBlocked: guardActive && (
      thresholdReached || persistentState?.breached === true
    ),
    thresholdReached,
    legacyThresholdReached: thresholdReached,
    remainingToProtectionExp,
    known,
    blocked,
    level: accountLevel.level ?? null,
    currentExp,
    requiredExp,
    remainingExp,
    progressPercent,
    reason,
    reasonText: persistentBlocked
      ? (settlementUncertain
          ? "收益请求未确认（网络中断或任务停止），当前仅等待权威核对；未判定为经验保护线命中"
          : persistentState.invalid
            ? `经验等级保护状态不可用（${persistentState.invalidReason || "状态损坏"}），有经验动作暂停，无经验动作继续`
            : `经验等级上限已越过：布防等级 ${persistentState.armedLevel ?? "未知"}，上限等级 ${persistentState.ceilingLevel ?? "未知"}，当前权威等级 ${persistentState.lastAuthoritativeLevel ?? "未知"}；需明确重新布防后恢复收益动作`)
      : known
      ? `经验保护（${thresholdLabel}）：当前 ${progressText}，距离升级 ${remainingText}，距保护线 ${remainingToProtectionText}，${blockedText}`
      : `经验保护（${thresholdLabel}）：经验值未知，等待刷新后判定`,
  };
}

export const TEAM_TRIGGER_RESIDENT_ORDER_IFACES = new Set([
  "gs.orderFlower.finishOrder",
  "gs.orderFlower.finishSatinOrder",
  "gs.orderFlower.finishDecorateOrder",
]);

export function isAuthorizedTeamColdStartRequest(iface, requestContext = {}) {
  const decision = requestContext?.teamTriggerDecision;
  const before = Number(requestContext?.residentBoardTotalBefore);
  const after = Number(requestContext?.residentBoardTotalAfter);
  return TEAM_TRIGGER_RESIDENT_ORDER_IFACES.has(iface)
    && [49, 99].includes(before)
    && after === before + 1
    && decision?.blocked === false
    && decision?.coldStartBypass === true
    && decision?.reason === "cold-start-user-authorized"
    && typeof decision?.teamOrderReservationId === "string"
    && decision.teamOrderReservationId.length > 0;
}

export function classifyAutomationExperienceInterface(iface) {
  if (iface === WATERWHEEL_IFACES.skip) {
    return {
      kind: "none",
      source: "official-waterwheel-skip-no-reward",
    };
  }
  // 视频单领取（gs.usr.share）只发 videoRwd（元宝/装饰币），不产生经验。
  // 若不显式归类，会被判成“经验上界未知”而永久跳过。
  if (iface === ORDER_FLOWER_IFACES.shareReward) {
    return {
      kind: "none",
      source: "order-video-share-no-experience",
    };
  }
  // 商城礼包列表（gs.shopGiftbag.enter）只读拉列表，本身不发奖励；真正领取走 gs.usr.share
  // （已被上面的 shareReward 归类覆盖）。不显式归类会被判成“经验上界未知”而永久跳过。
  if (iface === SHOP_GIFTBAG_IFACES.enter) {
    return {
      kind: "none",
      source: "shop-giftbag-enter-readonly-no-experience",
    };
  }
  // 到达型等级奖励补领：c_task_sys_lvl 只有 rwdO 奖励列（旧版元宝/新版金币），
  // c_task_roadGrow.rewards 只有元宝或随机土壤，两张表都没有经验道具(2)。
  // 不显式归类会被判成「经验上界未知」而永久跳过（经验保护 fail-closed）。
  if (
    iface === LEVEL_REWARD_IFACES.taskSysLevel
    || iface === LEVEL_REWARD_IFACES.roadGrowRecv
  ) {
    return {
      kind: "none",
      source: "level-reward-no-experience",
    };
  }
  return classifyExperienceInterface(iface);
}

export function isExperienceRewardIface(iface) {
  return classifyAutomationExperienceInterface(iface).kind !== "none";
}

export function experienceEvidenceSource(evidence) {
  const canonicalAbsolute = (evidence?.absoluteCandidates || []).some(
    (candidate) => (
      candidate.source === "$usrTot.data.lvlExp"
      || candidate.source === "$usrTot.oi.bd[2]"
    ),
  );
  if (canonicalAbsolute && evidence?.responseLevel != null) {
    return "authoritative-absolute";
  }
  if (canonicalAbsolute) return "absolute-experience-without-level";
  if (
    !(evidence?.absoluteCandidates || []).length
    && !(evidence?.deltaCandidates || []).length
  ) {
    return "no-experience-evidence";
  }
  return "unverified-experience-evidence";
}

export function buildExperienceSettlementAudit({
  step = "experienceSettlementAudit",
  cycle = null,
  requestId = null,
  iface = null,
  settlementKind = null,
  estimate = null,
  evidence,
  experienceSource = experienceEvidenceSource(evidence),
  conflict = evidence?.conflict ?? false,
  conflictReason = evidence?.conflictReason ?? null,
} = {}) {
  return {
    step,
    cycle,
    requestId,
    iface,
    settlementKind,
    predictionSource: estimate?.source ?? null,
    predictedMinExp: estimate?.minExp ?? null,
    predictedMaxExp: estimate?.maxExp ?? null,
    predictionDetails: estimate?.details ?? null,
    beforeLevel: evidence?.beforeLevel ?? null,
    beforeExp: evidence?.beforeExp ?? null,
    responseLevel: evidence?.responseLevel ?? null,
    absoluteCandidates: evidence?.absoluteCandidates || [],
    deltaCandidates: evidence?.deltaCandidates || [],
    deduplicatedDelta: evidence?.deduplicatedDelta ?? null,
    resolvedLevel: evidence?.resolvedLevel ?? null,
    resolvedExp: evidence?.resolvedExp ?? null,
    actualExpDelta: evidence?.actualExpDelta ?? null,
    resolution: evidence?.resolution || null,
    experienceSource,
    conflict,
    conflictReason,
  };
}

export function logExperienceGuardActionSkip({ cycle = null, action = null, iface = null, experienceGuard = null, error = null } = {}) {
  console.log(JSON.stringify({
    step: "experienceGuardActionSkip",
    cycle,
    action,
    iface,
    thresholdPercent:
      experienceGuard?.thresholdPercent ?? DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT,
    thresholdRemainingExp: experienceGuard?.thresholdRemainingExp ?? null,
    protectionLimitExp: experienceGuard?.protectionLimitExp ?? null,
    remainingToProtectionExp: experienceGuard?.remainingToProtectionExp ?? null,
    level: experienceGuard?.level ?? null,
    currentExp: experienceGuard?.currentExp ?? null,
    requiredExp: experienceGuard?.requiredExp ?? null,
    progressPercent: experienceGuard?.progressPercent ?? null,
    remainingExp: experienceGuard?.remainingExp ?? null,
    reason: experienceGuard?.reason || "experience-protection-boundary",
    reasonText: experienceGuard?.reasonText || null,
    experienceGuardCategory: experienceGuard?.reason || "experience-protection-boundary",
    experienceEstimateSource: experienceGuard?.predictionSource || null,
    customerOrderNobleStateUnknown:
      experienceGuard?.predictionSource === "customer-order-noble-state-unknown",
    blocked: true,
    error,
  }));
}

export async function refreshExperienceGuardSync(
  ws,
  gsToken,
  syncValue,
  label = "experienceGuardLazySync",
  cycle = null,
  options = {},
) {
  const guard = summarizeExperienceGuard(syncValue, {
    thresholdPercent: options.thresholdPercent,
  });
  const lazy = await requestSync(ws, gsToken, "gs.usr.lazySync", {}, "Experience guard lazySync failed");
  const evidence = parseExperienceSettlementEvidence(syncValue, lazy.value);
  const next = lazy.value ? mergeLandSync(syncValue, lazy.value) : syncValue;
  const refreshedGuard = summarizeExperienceGuard(next, {
    thresholdPercent: options.thresholdPercent,
  });
  const audit = buildExperienceSettlementAudit({
    cycle,
    requestId: options.requestId ?? null,
    iface: "gs.usr.lazySync",
    settlementKind: "authority-refresh",
    evidence,
  });
  options.onAudit?.(audit);
  console.log(JSON.stringify({
    step: label,
    cycle,
    iface: "gs.usr.lazySync",
    dsName: lazy.dsName,
    err: null,
    beforeProgressPercent: guard.progressPercent,
    afterProgressPercent: refreshedGuard.progressPercent,
    beforeCurrentExp: guard.currentExp,
    afterCurrentExp: refreshedGuard.currentExp,
    remainingExp: refreshedGuard.remainingExp,
    blocked: refreshedGuard.blocked,
    experienceSource: audit.experienceSource,
    resolution: evidence.resolution,
    conflict: evidence.conflict,
    conflictReason: evidence.conflictReason,
  }));
  if (evidence.regression) {
    options.onAudit?.({
      ...audit,
      step: "experienceSnapshotRegression",
    });
    console.warn(JSON.stringify({
      ...audit,
      step: "experienceSnapshotRegression",
    }));
  }
  return options.returnEvidence
    ? {
        syncValue: next,
        evidence,
        experienceSource: audit.experienceSource,
      }
    : next;
}

export function createExperienceGuardStopSummary(syncValue, options = {}) {
  const experienceGuard = summarizeExperienceGuard(syncValue, { stopped: true });
  const err = new ExperienceGuardStopError(experienceGuard);
  return {
    err,
    experienceGuard,
    summary: buildAutomationStoppedSummary(err, options),
  };
}
