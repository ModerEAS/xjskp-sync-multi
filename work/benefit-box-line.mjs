// 福利宝箱领取线：按服务端账本惰性结算可领宝箱，逐个领取并记失败冷却。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（DI-1 批），逻辑零改动。
// ⚠️ 本模块不含模块级可变状态：失败冷却表由调用方通过 state 参数注入
//    （见 docs/specs/2026-12-09-dryrun-state-di/spec.md）。state 不给默认值，漏传当场 TypeError。
// ⚠️ 命名注意：这里的 state 指 work/automation-state.mjs 的 createAutomationState() 产物，
//    与主文件里那个叫 refreshCycleState 的「刷新同步数据」局部函数无关。

import {
  getAutoReceiveBenefitBoxActions,
  summarizeBenefitBoxStatus,
} from "./benefit-box-state.mjs";
import { runActionLoop } from "./action-executor.mjs";
import { BENEFIT_BOX_FAILURE_COOLDOWN_MS } from "./automation-settings-defaults.mjs";
import {
  isExperienceActionBlockedError,
  isExperienceGuardError,
  isSessionExpiredError,
  isWsRequestTimeoutError,
} from "./automation-errors.mjs";
import { refreshLazySync } from "./automation-sync-refresh.mjs";
import { requestSync } from "./game-protocol-gateway.mjs";
import { mergeGameSync as mergeLandSync } from "./garden-state.mjs";

export async function autoReceiveBenefitBox(ws, gsToken, syncValue, cycle = null, options = {}, state) {
  const { benefitBoxFailureUntil } = state;
  const empty = {
    syncValue,
    receivedCount: 0,
    receivedActions: [],
    failedActions: [],
    benefitBoxStatus: null,
  };
  if (process.env.AUTO_BENEFIT_BOX === "0") {
    console.log(JSON.stringify({ step: "benefitBoxSkip", reason: "disabled" }));
    return empty;
  }

  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  let next = syncValue;
  let status = summarizeBenefitBoxStatus(next, { nowMs });
  const maxActions = Math.max(1, Number(process.env.BENEFIT_BOX_MAX_ACTIONS_PER_CYCLE || 8));
  // 动态循环：每领一个宝箱都要 lazySync 后重算账本，所以动作是「每步现算」而不是一次算好。
  const loop = await runActionLoop({
    maxSteps: maxActions,
    // 冷却按 iface 记：失败的那个口本轮不再出现，其它口不受影响。
    nextAction: () => getAutoReceiveBenefitBoxActions(status).find((candidate) => {
      const blockedUntil = benefitBoxFailureUntil.get(candidate.iface);
      return !(blockedUntil && blockedUntil > Date.now());
    }) || null,
    request: (iface, args, message) => requestSync(ws, gsToken, iface, args, message),
    sync: next,
    mergeSync: mergeLandSync,
    ledger: state.actionLedger,
    ledgerContext: { cycle, feature: "benefitBox" },
    cooldownMap: benefitBoxFailureUntil,
    cooldownMs: BENEFIT_BOX_FAILURE_COOLDOWN_MS,
    cooldownKey: (action) => action.iface,
    shouldRethrow: (err) => isSessionExpiredError(err)
      || isWsRequestTimeoutError(err)
      || isExperienceGuardError(err),
    // 经验被拦不是「这个动作坏了」，只是本轮不能再涨经验：中断本轮、不记冷却。
    isStopError: (err) => isExperienceActionBlockedError(err),
    onPlan: (action, stepIndex) => console.log(JSON.stringify({
      step: "benefitBoxActionPlan",
      cycle,
      benefitBoxStep: stepIndex,
      iface: action.iface,
      args: action.args || {},
      availableText: status.availableText,
      reason: action.reason,
    })),
    onSuccess: async (action, outcome, stepIndex, mergedSync) => {
      console.log(JSON.stringify({
        step: "benefitBoxReceived",
        cycle,
        benefitBoxStep: stepIndex,
        iface: action.iface,
        dsName: outcome.result?.dsName,
        err: null,
      }));
      // 领取后补一次 lazySync，让下一轮循环看到最新账本（宝箱可能解锁下一个）。
      const refreshed = await refreshLazySync(ws, gsToken, mergedSync, "benefitBoxLazySyncAfterDraw");
      status = summarizeBenefitBoxStatus(refreshed, { nowMs });
      return refreshed;
    },
    onFailure: (action, error, stepIndex) => console.log(JSON.stringify({
      step: "benefitBoxActionFailed",
      cycle,
      benefitBoxStep: stepIndex,
      iface: action.iface,
      cooldownMs: BENEFIT_BOX_FAILURE_COOLDOWN_MS,
      message: error.message,
    })),
    failedEntry: (action, error) => ({ ...action, message: error.message }),
  });
  next = loop.syncValue;
  const receivedActions = loop.received;
  const failedActions = loop.failed;

  if (!receivedActions.length && !failedActions.length) {
    console.log(JSON.stringify({
      step: "benefitBoxStatus",
      cycle,
      status: status.status,
      statusText: status.statusText,
      availableText: status.availableText,
      boxCdText: status.boxCdText,
      nextBoxAtText: status.nextBoxAtText,
      reasonText: status.reasonText,
    }));
  }

  return {
    syncValue: next,
    receivedCount: receivedActions.length,
    receivedActions,
    failedActions,
    benefitBoxStatus: status,
  };
}
