// 居民订单里程碑领取线：进入居民订单面板 → 按档位领 accOrderRwd → 记录失败冷却。
//
// 2026-12-23：新增本地防重账本（order-milestone-ledger.mjs）：请求前落盘 pending、
// 成功后记 claimed、失败记冷却，均跨重启；日键取服务端 cntMap.rTime 的日历日。
// 服务端账本/同步仍是第一依据；本地缓存缺失或损坏时当天 fail-closed（不发任何请求），
// 服务端日键换日后自动忽略旧日缓存与隔离标记。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（DI-2 批）。
// ⚠️ 本模块不含模块级可变状态：档位冷却表由调用方通过 state 参数注入
//    （见 docs/specs/2026-12-09-dryrun-state-di/spec.md）。state 不给默认值，漏传当场 TypeError。

import path from "node:path";
import {
  getAutoReceiveOrderMilestoneActions,
  summarizeOrderMilestoneStatus,
} from "./order-state.mjs";
import { getOrderMilestoneMaxActionsPerCycle } from "./automation-settings-readers.mjs";
import { runActionLoop } from "./action-executor.mjs";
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
import {
  ORDER_MILESTONE_STATE_ENV_KEY,
  alignOrderMilestoneLedgerDay,
  applyOrderMilestoneClaimSuccess,
  applyOrderMilestoneFailure,
  applyServerConfirmedOrderMilestoneClaims,
  beginOrderMilestonePending,
  createEmptyOrderMilestoneLedger,
  getOrderMilestoneLedgerBlockedTargets,
  loadOrderMilestoneLedger,
  quarantineOrderMilestoneLedger,
  resolveOrderMilestoneStatePath,
  trySaveOrderMilestoneLedger,
} from "./order-milestone-ledger.mjs";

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

function suppressLedgerBlockedClaims(status, blockedTargets) {
  if (!blockedTargets.size) return status;
  const tiers = (status?.tiers || []).map((tier) => (
    blockedTargets.has(tier.target) ? { ...tier, claimable: false } : tier
  ));
  const claimableTargets = tiers.filter((tier) => tier.claimable).map((tier) => tier.target);
  return { ...status, tiers, claimableCount: claimableTargets.length, claimableTargets };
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
  const nowIso = new Date(nowMs).toISOString();
  const profileId = options.profileId ?? process.env.PROFILE_ID ?? null;
  let ledgerPath = null;
  try {
    ledgerPath = options.statePath !== undefined
      ? (options.statePath ? path.resolve(String(options.statePath)) : null)
      : resolveOrderMilestoneStatePath({
        statePath: process.env[ORDER_MILESTONE_STATE_ENV_KEY] || undefined,
        settingsPath: process.env.PROFILE_SETTINGS_PATH || null,
        profileId,
      });
  } catch {
    let next = syncValue;
    const status = summarizeOrderMilestoneStatus(next, { ...options, nowMs });
    console.log(JSON.stringify({
      step: "orderMilestoneLedgerBlocked",
      cycle,
      reason: "ledger-path-invalid",
      dayKey: status.serverDayKey,
    }));
    return { ...empty, syncValue: next, entered: false, orderMilestoneStatus: status, ledgerBlocked: true };
  }
  const ledgerEnabled = Boolean(ledgerPath);
  let ledger = createEmptyOrderMilestoneLedger(profileId);
  let next = syncValue;
  let status = summarizeOrderMilestoneStatus(next, { ...options, nowMs });
  const locallyClaimedTargets = new Set();
  const saveLedger = () => {
    if (!ledgerEnabled) return true;
    return trySaveOrderMilestoneLedger({
      statePath: ledgerPath,
      state: ledger,
      warn: (entry) => console.log(JSON.stringify({ step: entry.step, cycle })),
    });
  };
  const logLedgerBlocked = (reason, entered = false) => {
    console.log(JSON.stringify({
      step: "orderMilestoneLedgerBlocked",
      cycle,
      reason,
      dayKey: status.serverDayKey,
      entered,
    }));
    return {
      ...empty,
      syncValue: next,
      entered,
      orderMilestoneStatus: status,
      ledgerBlocked: true,
      ledgerReason: reason,
    };
  };
  // 对齐服务端日键：换日清空旧档位/隔离；隔离账本在日键未知时保持隔离。
  const alignLedgerWithStatus = () => {
    if (!ledgerEnabled) return false;
    const key = status?.serverDayKey || null;
    const previousDayKey = ledger.dayKey;
    if (ledger.blocked && ledger.dayKey == null) {
      if (key) {
        ledger = { ...ledger, dayKey: key, updatedAt: nowIso };
        saveLedger();
      }
      return true;
    }
    if (key) {
      const aligned = alignOrderMilestoneLedgerDay(ledger, { dayKey: key, at: nowIso });
      if (aligned.changed) {
        ledger = aligned.state;
        if (previousDayKey && ledger.dayKey !== previousDayKey) locallyClaimedTargets.clear();
        saveLedger();
      }
    }
    return ledger.blocked;
  };
  const reconcileServerClaims = (targetStatus = status) => {
    if (!ledgerEnabled) return;
    if (!targetStatus?.serverDayKey || ledger.dayKey !== targetStatus.serverDayKey) return;
    const confirmed = applyServerConfirmedOrderMilestoneClaims(ledger, {
      recvIds: targetStatus.recvIds || [],
      dayKey: targetStatus.serverDayKey,
      at: nowIso,
    });
    if (confirmed.changed) {
      ledger = confirmed.state;
      saveLedger();
    }
  };
  const applyLedgerView = () => {
    const blockedTargets = ledgerEnabled
      ? getOrderMilestoneLedgerBlockedTargets(ledger, { dayKey: status?.serverDayKey || null, nowMs })
      : new Set();
    const claimedView = locallyClaimedTargets.size
      ? applyOrderMilestoneLocalClaims(status, locallyClaimedTargets)
      : status;
    return suppressLedgerBlockedClaims(claimedView, blockedTargets);
  };

  if (ledgerEnabled) {
    const loaded = loadOrderMilestoneLedger({ statePath: ledgerPath, profileId });
    if (loaded.corrupted || !loaded.exists) {
      const reason = loaded.corrupted ? "ledger-corrupted" : "ledger-missing";
      ledger = quarantineOrderMilestoneLedger({ profileId, dayKey: status.serverDayKey, at: nowIso });
      saveLedger();
      return logLedgerBlocked(reason);
    }
    ledger = loaded.state;
    if (alignLedgerWithStatus()) return logLedgerBlocked("ledger-blocked");
    reconcileServerClaims();
  }
  status = applyLedgerView();
  let entered = false;
  const maxActions = getOrderMilestoneMaxActionsPerCycle();
  const attemptedTargets = new Set();

  // 与官方面板一致：领取里程碑前必须先进入居民订单面板。refreshSpecialOrdersWhenRequired
  // 大多数轮次不会真正发送 gs.orderFlower.enter（只有缺 cTime 或跨天才会），所以这里显式进入；
  // 另外服务端可能只在进入后才下发 cntMap[105/109/116] 与 recvIds，计数缺失时也要进入后再判断一次。
  if (status.claimableCount > 0 || !status.known) {
    try {
      next = await refreshSpecialOrders(ws, gsToken, next, "orderMilestoneEnter");
      entered = true;
      status = summarizeOrderMilestoneStatus(next, { ...options, nowMs });
      if (ledgerEnabled) {
        if (alignLedgerWithStatus()) return logLedgerBlocked("ledger-blocked", entered);
        reconcileServerClaims();
      }
      status = applyLedgerView();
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

  // 动态循环：每领一档要按回包重算「还差多少单」，所以动作是每步现算的。
  const loop = await runActionLoop({
    maxSteps: maxActions,
    nextAction: () => {
      const nowLimit = Date.now();
      const ledgerBlockedNow = ledgerEnabled
        ? getOrderMilestoneLedgerBlockedTargets(ledger, { dayKey: status?.serverDayKey || null, nowMs })
        : new Set();
      const action = getAutoReceiveOrderMilestoneActions(status).find((candidate) => (
        !attemptedTargets.has(candidate.target)
        && !(orderMilestoneFailureUntil.get(candidate.target) > nowLimit)
        && !ledgerBlockedNow.has(candidate.target)
      ));
      if (!action) return null;
      attemptedTargets.add(action.target);
      if (ledgerEnabled) {
        // 两阶段：发请求前必须先落盘 pending；落盘失败就放弃本次请求。
        ledger = beginOrderMilestonePending(ledger, { target: action.target, at: nowIso });
        if (!saveLedger()) {
          console.log(JSON.stringify({
            step: "orderMilestoneLedgerBlocked",
            cycle,
            reason: "pending-write-failed",
            target: action.target,
            dayKey: status?.serverDayKey || null,
          }));
          return null;
        }
      }
      return action;
    },
    request: (iface, args, message) => requestSync(ws, gsToken, iface, args, message),
    sync: next,
    mergeSync: mergeLandSync,
    ledger: state.actionLedger,
    ledgerContext: { cycle, feature: "orderMilestone" },
    cooldownMap: orderMilestoneFailureUntil,
    cooldownMs: ORDER_MILESTONE_FAILURE_COOLDOWN_MS,
    cooldownKey: (action) => action.target,
    shouldRethrow: (err) => isSessionExpiredError(err)
      || isWsRequestTimeoutError(err)
      || isExperienceGuardError(err),
    // 经验被拦只中断本轮，不记冷却。
    isStopError: (err) => isExperienceActionBlockedError(err),
    onPlan: (action, stepIndex) => console.log(JSON.stringify({
      step: "orderMilestoneActionPlan",
      cycle,
      orderMilestoneStep: stepIndex,
      iface: action.iface,
      args: action.args,
      target: action.target,
      need: action.need,
      todayCount: action.todayCount,
      reason: action.reason,
    })),
    onSuccess: (action, outcome, stepIndex, mergedSync) => {
      console.log(JSON.stringify({
        step: "orderMilestoneReceived",
        cycle,
        orderMilestoneStep: stepIndex,
        iface: action.iface,
        args: action.args,
        target: action.target,
        dsName: outcome.result?.dsName,
        err: null,
      }));
      ledger = applyOrderMilestoneClaimSuccess(ledger, { target: action.target, at: nowIso });
      if (ledgerEnabled) saveLedger();
      // 回包里的 recvIds 未必立刻更新：没进 recvIds 的档位先在本地标成已领，避免同一轮重复发。
      const refreshed = summarizeOrderMilestoneStatus(mergedSync, { ...options, nowMs });
      if (!refreshed.recvIds.includes(action.target)) locallyClaimedTargets.add(action.target);
      if (ledgerEnabled) reconcileServerClaims(refreshed);
      const claimedView = locallyClaimedTargets.size
        ? applyOrderMilestoneLocalClaims(refreshed, locallyClaimedTargets)
        : refreshed;
      const blockedTargets = ledgerEnabled
        ? getOrderMilestoneLedgerBlockedTargets(ledger, { dayKey: refreshed.serverDayKey || null, nowMs })
        : new Set();
      status = suppressLedgerBlockedClaims(claimedView, blockedTargets);
    },
    failedEntry: (action, error) => ({ ...action, message: error.message }),
    onFailure: (action, error, stepIndex) => {
      ledger = applyOrderMilestoneFailure(ledger, {
        target: action.target,
        atMs: nowMs,
        cooldownMs: ORDER_MILESTONE_FAILURE_COOLDOWN_MS,
        error: error.message,
      });
      if (ledgerEnabled) saveLedger();
      console.log(JSON.stringify({
        step: "orderMilestoneActionFailed",
        cycle,
        orderMilestoneStep: stepIndex,
        iface: action.iface,
        args: action.args,
        target: action.target,
        cooldownMs: ORDER_MILESTONE_FAILURE_COOLDOWN_MS,
        message: error.message,
      }));
    },
  });
  next = loop.syncValue;
  const receivedActions = loop.received;
  const failedActions = loop.failed;

  return {
    syncValue: next,
    entered,
    receivedCount: receivedActions.length,
    receivedActions,
    failedActions,
    orderMilestoneStatus: status,
  };
}
