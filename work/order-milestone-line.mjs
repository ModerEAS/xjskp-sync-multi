// 居民订单里程碑领取线：进入居民订单面板 → 按档位领 accOrderRwd → 记录失败冷却。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（DI-2 批），逻辑零改动。
// ⚠️ 本模块不含模块级可变状态：档位冷却表由调用方通过 state 参数注入
//    （见 docs/specs/2026-12-09-dryrun-state-di/spec.md）。state 不给默认值，漏传当场 TypeError。

import {
  getAutoReceiveOrderMilestoneActions,
  summarizeOrderMilestoneStatus,
} from "./order-state.mjs";
import { getOrderMilestoneMaxActionsPerCycle } from "./automation-settings-readers.mjs";
import { ORDER_MILESTONE_FAILURE_COOLDOWN_MS } from "./automation-settings-defaults.mjs";
import {
  isExperienceActionBlockedError,
  isExperienceGuardError,
  isSessionExpiredError,
  isWsRequestTimeoutError,
} from "./automation-errors.mjs";
import { refreshLazySync } from "./automation-sync-refresh.mjs";
import { requestSync } from "./game-protocol-gateway.mjs";
import { refreshSpecialOrders } from "./garden-special-order-refresh.mjs";
import { mergeGameSync as mergeLandSync } from "./garden-state.mjs";

export function applyOrderMilestoneLocalClaims(status, claimedTargets) {
  const claimed = claimedTargets instanceof Set
    ? claimedTargets
    : new Set(claimedTargets || []);
  if (!claimed.size) return status;
  const tiers = (status?.tiers || []).map((tier) => (
    claimed.has(tier.target) ? { ...tier, claimed: true, claimable: false } : tier
  ));
  const claimableTargets = tiers.filter((tier) => tier.claimable).map((tier) => tier.target);
  return {
    ...status,
    recvIds: Array.from(new Set([...(status?.recvIds || []), ...claimed]))
      .sort((left, right) => left - right),
    tiers,
    claimableCount: claimableTargets.length,
    claimableTargets,
  };
}

export async function autoReceiveOrderMilestones(ws, gsToken, syncValue, cycle = null, options = {}, state) {
  const { orderMilestoneFailureUntil } = state;
  const empty = {
    syncValue,
    receivedCount: 0,
    receivedActions: [],
    failedActions: [],
    orderMilestoneStatus: summarizeOrderMilestoneStatus(syncValue, options),
  };
  if (process.env.AUTO_ORDER_MILESTONE === "0") {
    console.log(JSON.stringify({ step: "orderMilestoneSkip", reason: "disabled" }));
    return empty;
  }

  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  let next = syncValue;
  let status = summarizeOrderMilestoneStatus(next, { ...options, nowMs });
  const maxActions = getOrderMilestoneMaxActionsPerCycle();
  const receivedActions = [];
  const failedActions = [];
  const attemptedTargets = new Set();
  const locallyClaimedTargets = new Set();
  let entered = false;

  // 与官方面板一致：领取里程碑前必须先进入居民订单面板。refreshSpecialOrdersWhenRequired
  // 大多数轮次不会真正发送 gs.orderFlower.enter（只有缺 cTime 或跨天才会），所以这里显式进入；
  // 另外服务端可能只在进入后才下发 cntMap[1]/[7]/[8] 与 recvIds，计数缺失时也要进入后再判断一次。
  if (status.claimableCount > 0 || !status.known) {
    try {
      next = await refreshSpecialOrders(ws, gsToken, next, "orderMilestoneEnter");
      entered = true;
      status = summarizeOrderMilestoneStatus(next, { ...options, nowMs });
    } catch (err) {
      if (isSessionExpiredError(err) || isWsRequestTimeoutError(err) || isExperienceGuardError(err)) throw err;
      // 进入面板失败时不尝试领取：服务端按"未进入"拒绝的领取失败会给档位打上 10 分钟冷却。
      console.log(JSON.stringify({
        step: "orderMilestoneEnterFailed",
        cycle,
        message: err.message,
      }));
      return {
        ...empty,
        syncValue: next,
        entered: false,
        orderMilestoneStatus: status,
      };
    }
  }

  if (!status.known || !status.claimableCount) {
    console.log(JSON.stringify({
      step: "orderMilestoneStatus",
      cycle,
      known: status.known,
      todayCount: status.todayCount,
      todayCountKnown: status.todayCountKnown,
      missingCountTypes: status.missingCountTypes,
      boardCountForDiagnostics: status.boardCountForDiagnostics,
      recvIds: status.recvIds,
      tiers: status.tiers.map((tier) => `${tier.target}:${tier.need}${tier.claimed ? "已领" : tier.claimable ? "可领" : ""}`),
      reason: status.known
        ? "no-claimable-milestone"
        : status.todayCountKnown === false
          ? "milestone-count-missing"
          : "milestone-status-unknown",
      reasonText: status.reasonText,
    }));
    return { ...empty, syncValue: next, entered, orderMilestoneStatus: status };
  }

  for (let stepIndex = 1; stepIndex <= maxActions; stepIndex += 1) {
    const nowLimit = Date.now();
    const action = getAutoReceiveOrderMilestoneActions(status).find((candidate) => (
      !attemptedTargets.has(candidate.target)
      && !(orderMilestoneFailureUntil.get(candidate.target) > nowLimit)
    ));
    if (!action) break;
    attemptedTargets.add(action.target);
    console.log(JSON.stringify({
      step: "orderMilestoneActionPlan",
      cycle,
      orderMilestoneStep: stepIndex,
      iface: action.iface,
      args: action.args,
      target: action.target,
      need: action.need,
      todayCount: action.todayCount,
      reason: action.reason,
    }));
    try {
      const rsp = await requestSync(ws, gsToken, action.iface, action.args, `${action.iface} failed`);
      next = mergeLandSync(next, rsp.value);
      orderMilestoneFailureUntil.delete(action.target);
      receivedActions.push(action);
      console.log(JSON.stringify({
        step: "orderMilestoneReceived",
        cycle,
        orderMilestoneStep: stepIndex,
        iface: action.iface,
        args: action.args,
        target: action.target,
        dsName: rsp.dsName,
        err: null,
      }));
      const refreshed = summarizeOrderMilestoneStatus(next, { ...options, nowMs });
      if (!refreshed.recvIds.includes(action.target)) locallyClaimedTargets.add(action.target);
      status = applyOrderMilestoneLocalClaims(refreshed, locallyClaimedTargets);
    } catch (err) {
      if (isSessionExpiredError(err) || isWsRequestTimeoutError(err) || isExperienceGuardError(err)) throw err;
      if (isExperienceActionBlockedError(err)) break;
      failedActions.push({ ...action, message: err.message });
      orderMilestoneFailureUntil.set(action.target, Date.now() + ORDER_MILESTONE_FAILURE_COOLDOWN_MS);
      console.log(JSON.stringify({
        step: "orderMilestoneActionFailed",
        cycle,
        orderMilestoneStep: stepIndex,
        iface: action.iface,
        args: action.args,
        target: action.target,
        cooldownMs: ORDER_MILESTONE_FAILURE_COOLDOWN_MS,
        message: err.message,
      }));
    }
  }

  return {
    syncValue: next,
    entered,
    receivedCount: receivedActions.length,
    receivedActions,
    failedActions,
    orderMilestoneStatus: status,
  };
}
