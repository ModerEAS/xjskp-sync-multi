// 特殊订单刷新线：订单花进入、自然日跨天补刷、库存真值刷新。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（第三步第 11 批），逻辑零改动。
// ⚠️ 不含模块级可变状态（见 progress.md 第 3 批）。

import {
  isExperienceGuardError,
  isSessionExpiredError,
  isUserStoppedError,
  isWsRequestTimeoutError,
} from "./automation-errors.mjs";
import { refreshLazySync } from "./automation-sync-refresh.mjs";
import { washResponse } from "./game-protocol-codec.mjs";
import { rawRequest } from "./game-protocol-gateway.mjs";
import { resolveResourceActionTime } from "./garden-action-time.mjs";
import { mergeGameSync as mergeLandSync } from "./garden-state.mjs";

export async function refreshSpecialOrders(ws, gsToken, syncValue, label = "orderFlowerEnter") {
  const orderRaw = await rawRequest(ws, gsToken, "gs.orderFlower.enter");
  const orderRsp = washResponse(orderRaw);
  if (orderRsp.errMsg) throw new Error(`${label} failed: ${JSON.stringify(orderRsp.errMsg)}`);
  const next = orderRsp.value
    ? mergeLandSync(syncValue, orderRsp.value)
    : syncValue;
  console.log(JSON.stringify({ step: label, iface: "gs.orderFlower.enter", dsName: orderRsp.dsName, err: null }));
  return next;
}

export const SPECIAL_ORDER_REFRESH_DATE_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function getSpecialOrderRefreshDateKey(nowMs) {
  if (!Number.isFinite(nowMs)) return null;
  const parts = Object.fromEntries(
    SPECIAL_ORDER_REFRESH_DATE_FORMATTER
      .formatToParts(new Date(nowMs))
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function createSpecialOrderRefreshState() {
  return {
    observedDateKey: null,
    refreshedDateKey: null,
  };
}

export function getSpecialOrderRefreshReason(syncValue, refreshState, nowMs) {
  const dateKey = getSpecialOrderRefreshDateKey(nowMs);
  const orderFlower = syncValue?.orderFlowerTot?.orderFlower;
  const missingOrderTime = ["orderSatin", "orderDecorate"].some((key) => (
    !orderFlower?.[key]?.cTime
  ));
  const naturalDayChanged = Boolean(
    dateKey
    && refreshState.observedDateKey
    && refreshState.observedDateKey !== dateKey
  );
  if (dateKey) refreshState.observedDateKey = dateKey;
  if (!dateKey || refreshState.refreshedDateKey === dateKey) return null;
  if (naturalDayChanged) return "natural-day-rollover";
  return missingOrderTime ? "special-order-time-missing" : null;
}

export async function refreshSpecialOrdersWhenRequired(
  ws,
  gsToken,
  syncValue,
  label,
  options = {},
) {
  const refreshState = options.specialOrderRefreshState
    || createSpecialOrderRefreshState();
  const actionTime = resolveResourceActionTime(syncValue, options);
  const reason = getSpecialOrderRefreshReason(syncValue, refreshState, actionTime.nowMs);
  if (!reason) return syncValue;
  const next = await refreshSpecialOrders(ws, gsToken, syncValue, label);
  refreshState.refreshedDateKey = getSpecialOrderRefreshDateKey(actionTime.nowMs);
  console.log(JSON.stringify({
    step: "specialOrderRefreshRequired",
    label,
    reason,
    dateKey: refreshState.refreshedDateKey,
  }));
  return next;
}

export async function refreshSpecialOrderStockTruth(
  ws,
  gsToken,
  syncValue,
  recordCycleError = null,
) {
  let next = syncValue;
  const refreshErrors = [];
  const steps = [
    {
      errorStep: "specialOrderStockLazySyncError",
      run: () => refreshLazySync(
        ws,
        gsToken,
        next,
        "specialOrderStockLazySyncAfterRejected",
      ),
    },
    {
      errorStep: "specialOrderStockOrderRefreshError",
      run: () => refreshSpecialOrders(
        ws,
        gsToken,
        next,
        "specialOrderStockRefreshAfterRejected",
      ),
    },
  ];
  for (const step of steps) {
    try {
      next = await step.run();
    } catch (error) {
      if (
        isSessionExpiredError(error)
        || isWsRequestTimeoutError(error)
        || isExperienceGuardError(error)
        || isUserStoppedError(error)
      ) {
        throw error;
      }
      refreshErrors.push(error?.message || String(error));
      recordCycleError?.(step.errorStep, error);
    }
  }
  return {
    syncValue: next,
    refreshError: refreshErrors.length ? refreshErrors.join("; ") : null,
  };
}
