// 等级布防模式（protect / follow）的枚举与归一化放在 experience-guard-state.mjs
// （布防状态机所在模块，只依赖 node 内置模块，无环）。这里再导出给账号设置层与 UI 层用。
import {
  DEFAULT_EXPERIENCE_GUARD_MODE,
  EXPERIENCE_GUARD_MODES,
  isValidExperienceGuardMode,
  normalizeExperienceGuardMode,
} from "./experience-guard-state.mjs";

export {
  DEFAULT_EXPERIENCE_GUARD_MODE,
  EXPERIENCE_GUARD_MODES,
  isValidExperienceGuardMode,
  normalizeExperienceGuardMode,
};
import { toFiniteNumber, unknown, known } from "./experience-settlement-common.mjs";
import { classifyExperienceInterface } from "./experience-settlement-iface.mjs";
import { DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT, calculateExperienceGuardThreshold } from "./experience-settlement-threshold.mjs";
import { loadExperienceSettlementConfig } from "./experience-settlement-config.mjs";
import { estimateResidentOrder, estimateCustomerOrder, estimatePalaceOrder } from "./experience-settlement-estimators-order.mjs";
import { estimateHarvest, estimateTeamOrderReward, currentMainTaskId, currentCyclicNoteTaskId, estimateDailyTaskReward, estimateCyclicStoryOrder } from "./experience-settlement-estimators-task.mjs";
import { estimateMailPick, estimateMailPickOneKey } from "./experience-settlement-estimators-mail.mjs";
export { DIRECT_EXPERIENCE_IFACES, CONDITIONAL_EXPERIENCE_IFACES, PENDING_EXPERIENCE_IFACES, NO_DIRECT_EXPERIENCE_IFACES } from "./experience-settlement-iface.mjs";
export { classifyExperienceInterface };
export { MIN_EXPERIENCE_GUARD_THRESHOLD_PERCENT, EXPERIENCE_GUARD_REMAINING_RATE, DEFAULT_TEAM_ORDER_GUARD_MULTIPLIER, MIN_TEAM_ORDER_GUARD_MULTIPLIER, MAX_TEAM_ORDER_GUARD_MULTIPLIER, isValidTeamOrderGuardMultiplier, isValidExperienceGuardThresholdPercent, resolveExperienceGuardThresholdPercent, isExperienceGuardActive } from "./experience-settlement-threshold.mjs";
export { DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT, calculateExperienceGuardThreshold };
export { loadExperienceSettlementConfig };
export { NOBLE_SESSION_STATE_FIELD, NOBLE_SESSION_STATES, getNobleSessionState, markNobleSessionState, mergeNobleSessionState, mergeNobleSessionFields } from "./experience-settlement-noble.mjs";
export { UNKNOWN_FLOWER_EXP_FACTOR_DEFAULT } from "./experience-settlement-estimators-order.mjs";
export { DAILY_TASK_EXP_ALLOWANCE_DEFAULT } from "./experience-settlement-estimators-task.mjs";

export function estimateExperienceAction({
  iface,
  arg = {},
  syncValue,
  config = loadExperienceSettlementConfig(),
  nowMs = Date.now(),
} = {}) {
  const classification = classifyExperienceInterface(iface);
  if (!config?.compatible) {
    return unknown("experience-config-incompatible", {
      reasons: config?.reasons || ["missing-config"],
    });
  }
  if (classification.kind === "none") return known(0, "no-direct-experience", { iface });
  if (classification.kind === "pending") {
    return unknown("team-order-atomic-pending", { iface }, { pending: true });
  }
  if (iface === "gs.usrLand.harvestOneKey") {
    return unknown(
      "harvest-one-key-requires-per-land",
      {},
      { requiresPerLand: true },
    );
  }
  if (iface === "gs.usrLand.harvest") {
    return estimateHarvest(arg, syncValue, config, nowMs);
  }
  if ([
    "gs.orderFlower.finishOrder",
    "gs.orderFlower.finishSatinOrder",
    "gs.orderFlower.finishDecorateOrder",
  ].includes(iface)) {
    return estimateResidentOrder(iface, arg, syncValue, config, nowMs);
  }
  if (iface === "gs.orderCustomer.finishOrder") {
    return estimateCustomerOrder(arg, syncValue, config, nowMs);
  }
  if (iface === "gs.orderPalace.finishOrder") {
    return estimatePalaceOrder(arg, syncValue, config, nowMs);
  }
  if (iface === "gs.orderTeam.recvRwd") {
    return estimateTeamOrderReward(syncValue, config, nowMs);
  }
  if (iface === "gs.taskMain.recv") {
    const taskId = currentMainTaskId(syncValue, arg);
    const task = config.mainTasks.get(taskId);
    return task
      ? known(task.experienceReward, "main-task-config", { taskId })
      : unknown("main-task-config-missing", { taskId: taskId ?? null });
  }
  if (iface === "gs.actCyclicNote.recvTaskRwd") {
    const taskId = currentCyclicNoteTaskId(syncValue, arg);
    const task = config.cyclicNotes.get(taskId);
    return task
      ? known(task.experienceReward, "cyclic-note-config", { taskId })
      : unknown("cyclic-note-config-missing", { taskId: taskId ?? null });
  }
  if (iface === "gs.actCyclicStory.recvOrderRwd") {
    return estimateCyclicStoryOrder(arg, syncValue, config);
  }
  if (iface === "gs.taskDly.recv" || iface === "gs.taskDly.recvBox") {
    return estimateDailyTaskReward(iface, arg, syncValue);
  }
  // 邮件附件领取：上界 = max(服务端 items 的经验和, c_rwd 该模板分组的经验和)。
  // pickOneKey 一次性领全部邮件，本工程不实现一键领取（无法逐封预估），
  // 但契约里登记了字面量，这里按"全部可领邮件的经验和"给上界，保守兜底。
  if (iface === "gs.mail.pick") {
    return estimateMailPick(arg, syncValue);
  }
  if (iface === "gs.mail.pickOneKey") {
    return estimateMailPickOneKey(syncValue);
  }
  return unknown("unsupported-experience-interface", { iface });
}

export function evaluateExperienceAction({
  account,
  estimate,
  thresholdPercent = DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT,
} = {}) {
  const currentExp = toFiniteNumber(account?.currentExp, null);
  const requiredExp = toFiniteNumber(account?.requiredExp, null);
  const maxExp = toFiniteNumber(estimate?.maxExp, null);
  const accountKnown = account?.known !== false
    && currentExp != null
    && requiredExp != null
    && requiredExp > 0;
  if (!accountKnown) {
    return {
      blocked: true,
      reason: "account-experience-unknown",
      currentExp,
      requiredExp,
      maxExp,
    };
  }
  if (estimate?.known !== true || maxExp == null || maxExp < 0) {
    return {
      blocked: true,
      reason: "experience-estimate-unknown",
      currentExp,
      requiredExp,
      maxExp,
    };
  }
  const projectedExp = currentExp + maxExp;
  const threshold = calculateExperienceGuardThreshold(requiredExp, thresholdPercent);
  const blocked = thresholdPercent > 0
    && maxExp > 0
    && projectedExp >= threshold.protectionLimitExp;
  return {
    blocked,
    reason: blocked
      ? "experience-protection-boundary"
      : "experience-space-available",
    currentExp,
    requiredExp,
    remainingExp: Math.max(0, requiredExp - currentExp),
    remainingToProtectionExp: Math.max(
      0,
      threshold.protectionLimitExp - currentExp,
    ),
    ...threshold,
    maxExp,
    projectedExp,
  };
}
