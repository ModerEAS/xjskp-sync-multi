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
  const receivedActions = [];
  const failedActions = [];

  for (let stepIndex = 1; stepIndex <= maxActions; stepIndex += 1) {
    const nowLimit = Date.now();
    const action = getAutoReceiveBenefitBoxActions(status)
      .find((candidate) => {
        const blockedUntil = benefitBoxFailureUntil.get(candidate.iface);
        return !(blockedUntil && blockedUntil > nowLimit);
      });
    if (!action) break;
    console.log(JSON.stringify({
      step: "benefitBoxActionPlan",
      cycle,
      benefitBoxStep: stepIndex,
      iface: action.iface,
      args: action.args || {},
      availableText: status.availableText,
      reason: action.reason,
    }));
    try {
      const rsp = await requestSync(ws, gsToken, action.iface, action.args || {}, `${action.iface} failed`);
      next = mergeLandSync(next, rsp.value);
      benefitBoxFailureUntil.delete(action.iface);
      receivedActions.push(action);
      console.log(JSON.stringify({
        step: "benefitBoxReceived",
        cycle,
        benefitBoxStep: stepIndex,
        iface: action.iface,
        dsName: rsp.dsName,
        err: null,
      }));
      next = await refreshLazySync(ws, gsToken, next, "benefitBoxLazySyncAfterDraw");
      status = summarizeBenefitBoxStatus(next, { nowMs });
    } catch (err) {
      if (isSessionExpiredError(err) || isWsRequestTimeoutError(err) || isExperienceGuardError(err)) throw err;
      if (isExperienceActionBlockedError(err)) break;
      failedActions.push({ ...action, message: err.message });
      benefitBoxFailureUntil.set(action.iface, Date.now() + BENEFIT_BOX_FAILURE_COOLDOWN_MS);
      console.log(JSON.stringify({
        step: "benefitBoxActionFailed",
        cycle,
        benefitBoxStep: stepIndex,
        iface: action.iface,
        cooldownMs: BENEFIT_BOX_FAILURE_COOLDOWN_MS,
        message: err.message,
      }));
    }
  }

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
