// work/customer-order-refresh.mjs — 顾客订单刷新（生成请求 + 调度器记账 + 本地增量合并），自 inspect-garden-dryrun.mjs 逐字搬出
// 纯搬迁：函数体与文案一字未改，只补 import。

import { isSessionExpiredError, isUserStoppedError, isWsRequestTimeoutError } from "./automation-errors.mjs";
import { remainingMs } from "./automation-session-ws.mjs";
import { getCustomerOrderGenerationDuringWaitRetryIntervalMs } from "./automation-settings-readers.mjs";
import { CUSTOMER_ORDER_HEALTH_CHECK_INTERVAL_MS } from "./customer-order-scheduler-helpers.mjs";
import { createCustomerOrderScheduler } from "./customer-order-scheduler.mjs";
import { summarizeOrderCustomerStatus } from "./customer-order.mjs";
import { requestSync } from "./game-protocol-gateway.mjs";
import { hasOwn } from "./garden-state-shared.mjs";
import { ORDER_CUSTOMER_IFACES } from "./order-constants.mjs";
import { formatDateTime, loadFlowerNameMap } from "./status-format.mjs";
import {
  normalizeExplicitCustomerOrderFlowerCurrencyRewardReleaseMask,
  getCustomerOrderFlowerCurrencyRewardReleaseSetting,
  loadCustomerOrderFlowerCurrencyHistoryContext,
  getCustomerOrderRequestClockFn,
  getCustomerOrderRequestStartAtMs,
  getCustomerOrderQueueSnapshot,
  getCustomerOrderNextGenTimeMs,
  getCustomerOrderGenerationStatus,
  getCustomerOrderNpcPlan,
  customerOrderRefreshResult,
  countCustomerOrders,
  customerOrderGenerationErrorCategory,
  getExistingCustomerNpcIdSet,
} from "./customer-order-state.mjs";
import { mergeGameSync as mergeLandSync } from "./garden-state.mjs";

export async function refreshCustomerOrders(ws, gsToken, syncValue, label = "customerOrderGen", options = {}) {
  if (process.env.CUSTOMER_ORDER_GEN_BEFORE_ACTION === "0") {
    console.log(JSON.stringify({
      step: label,
      iface: ORDER_CUSTOMER_IFACES.genOrder,
      skipped: true,
      reason: "disabled",
      decision: "disabled",
      failureCategory: "disabled",
    }));
    return customerOrderRefreshResult(syncValue, {
      attempted: false,
      requestSucceeded: false,
      generated: false,
      reason: "disabled",
    }, options);
  }

  const flowerNames = options.flowerNames || loadFlowerNameMap();
  const generationStatus = getCustomerOrderGenerationStatus(syncValue, options);
  const rewardReleaseMask = Object.hasOwn(
    options,
    "customerOrderFlowerCurrencyRewardReleaseMask",
  )
    ? normalizeExplicitCustomerOrderFlowerCurrencyRewardReleaseMask(
      options.customerOrderFlowerCurrencyRewardReleaseMask,
    )
    : getCustomerOrderFlowerCurrencyRewardReleaseSetting().mask;
  const beforeStatus = summarizeOrderCustomerStatus(syncValue, {
    nameMap: flowerNames,
    customerOrderFlowerCurrencyRewardReleaseMask: rewardReleaseMask,
    customerOrderFlowerCurrencyHistory: options.customerOrderFlowerCurrencyHistory
      || loadCustomerOrderFlowerCurrencyHistoryContext(syncValue, options),
    nowMs: generationStatus.nowMs,
    ...(Object.hasOwn(options, "orderCustomerNpcConfig")
      ? { orderCustomerNpcConfig: options.orderCustomerNpcConfig }
      : {}),
    ...(Object.hasOwn(options, "flowerArtConfig")
      ? { flowerArtConfig: options.flowerArtConfig }
      : {}),
  });
  const customerOrderScheduler = options.customerOrderScheduler || createCustomerOrderScheduler({
    nowFn: options.nowFn || Date.now,
    retryIntervalMs: getCustomerOrderGenerationDuringWaitRetryIntervalMs(),
    healthCheckIntervalMs: CUSTOMER_ORDER_HEALTH_CHECK_INTERVAL_MS,
  });
  const nextGenTimeMs = generationStatus.nextGenTimeMs;
  const nowMs = generationStatus.nowMs;
  customerOrderScheduler.observeSync({
    nextGenTimeMs,
    nextGenTimeInvalid: generationStatus.nextGenTimeInvalid,
    nowMs,
  });
  const guestNpcPlan = getCustomerOrderNpcPlan(syncValue, beforeStatus, options);
  const preconditions = {
    dailyCountKnown: beforeStatus.dailyLimit?.dailyCountKnown,
    tdyCompletedCount: beforeStatus.dailyLimit?.tdyCompletedCount,
    dailyLimit: beforeStatus.dailyLimit?.dailyLimit,
    pendingOrderCount: beforeStatus.total,
    customerMax: beforeStatus.config?.customerMax,
    guestNpcIds: guestNpcPlan.guestNpcIds,
    availableNpcIds: guestNpcPlan.availableNpcIds,
    availableNpcCount: guestNpcPlan.availableNpcCount,
    availableNpcSourceKnown: guestNpcPlan.availableNpcSourceKnown,
  };
  const decision = customerOrderScheduler.evaluate({
    actionTime: generationStatus,
    nowMs,
    clockSource: generationStatus.clockSource,
    timeTrusted: generationStatus.timeTrusted,
    allowInitialGeneration: !customerOrderScheduler.snapshot().hasGenerated,
    preconditions,
  });
  if (!decision.due) {
    console.log(JSON.stringify({
      step: label,
      iface: ORDER_CUSTOMER_IFACES.genOrder,
      skipped: true,
      reason: decision.reason === "next-generation-cooldown"
        ? "customer-order-generation-cooldown"
        : decision.reason,
      schedulerReason: decision.reason,
      dailyLimitKnown: decision.dailyLimitKnown,
      beforeTotal: beforeStatus.total,
      nextGenTime: nextGenTimeMs ? new Date(nextGenTimeMs).toISOString() : null,
      nextGenTimeText: formatDateTime(nextGenTimeMs),
      nowMs,
      localNowMs: generationStatus.localNowMs,
      timeTrusted: generationStatus.timeTrusted,
      clockSource: generationStatus.clockSource,
      timeAuthorityReason: generationStatus.timeAuthorityReason,
      remainingMs: generationStatus.remainingMs,
      remainingText: generationStatus.remainingText,
      guestNpcPlan,
      dailyLimit: beforeStatus.dailyLimit || null,
      customerOrderScheduler: customerOrderScheduler.snapshot(),
      queue: getCustomerOrderQueueSnapshot(beforeStatus),
    }));
    return customerOrderRefreshResult(syncValue, {
      attempted: false,
      requestSucceeded: false,
      generated: false,
      reason: decision.reason,
      customerNpcPlan: guestNpcPlan,
    }, options);
  }

  const { guestNpcIdList } = guestNpcPlan;
  const requestStartedAtMs = getCustomerOrderRequestStartAtMs(options);
  if (!customerOrderScheduler.beginGeneration({
    actionTime: generationStatus,
    nowMs,
    clockSource: generationStatus.clockSource,
    decision,
    timeTrusted: generationStatus.timeTrusted,
    requestStartedAtMs,
  })) {
    console.log(JSON.stringify({
      step: label,
      iface: ORDER_CUSTOMER_IFACES.genOrder,
      skipped: true,
      reason: "generation-request-deduplicated",
      schedulerReason: customerOrderScheduler.snapshot().lastSkipReason,
      beforeTotal: beforeStatus.total,
      guestNpcPlan,
      clockSource: generationStatus.clockSource,
      customerOrderScheduler: customerOrderScheduler.snapshot(),
    }));
    return customerOrderRefreshResult(syncValue, {
      attempted: false,
      requestSucceeded: false,
      generated: false,
      reason: "generation-request-deduplicated",
      customerNpcPlan: guestNpcPlan,
    }, options);
  }

  const beforeTotal = countCustomerOrders(syncValue);
  const beforeNpcIds = [...getExistingCustomerNpcIdSet(syncValue)].sort((a, b) => a - b);
  const schedulerAtRequestStart = customerOrderScheduler.snapshot();
  console.log(JSON.stringify({
    step: "customerOrderGenerationRequestStart",
    cycle: options.cycle ?? null,
    label,
    iface: ORDER_CUSTOMER_IFACES.genOrder,
    requestStartedAtMs: schedulerAtRequestStart.lastGenerationRequestStartAtMs
      ?? requestStartedAtMs,
    decisionAtMs: schedulerAtRequestStart.lastGenerationDecisionAtMs,
    nextGenTimeMs,
    dueAtMs: schedulerAtRequestStart.dueAtMs,
    dueToRequestMs: schedulerAtRequestStart.dueToRequestMs,
    guestNpcIdList,
    guestNpcIds: guestNpcPlan.guestNpcIds,
    guestNpcIdSource: guestNpcPlan.guestNpcIdSource,
    guestNpcIdsKnown: guestNpcPlan.guestNpcIdsKnown,
    existingOrderNpcIds: guestNpcPlan.existingOrderNpcIds,
    existingOrderNpcIdsKnown: guestNpcPlan.existingOrderNpcIdsKnown,
    existingOrderNpcIdsSource: guestNpcPlan.existingOrderNpcIdsSource,
    availableNpcIds: guestNpcPlan.availableNpcIds,
    availableNpcIdsKnown: guestNpcPlan.availableNpcIdsKnown,
    availableNpcSource: guestNpcPlan.availableNpcSource,
    availableNpcSourceKnown: guestNpcPlan.availableNpcSourceKnown,
    queue: getCustomerOrderQueueSnapshot(beforeStatus),
    dedupeResult: "in-flight-accepted",
    customerOrderScheduler: schedulerAtRequestStart,
  }));
  try {
    const rsp = await requestSync(
      ws,
      gsToken,
      ORDER_CUSTOMER_IFACES.genOrder,
      { guestNpcIdList },
      `${label} failed`,
      {
        requestStartedAtMs,
        timeAuthorityNowFn: getCustomerOrderRequestClockFn(options),
        timeAuthorityMaxAgeMs: options.timeAuthorityMaxAgeMs,
      },
    );
    const next = mergeLandSync(syncValue, rsp.value);
    const afterTotal = countCustomerOrders(next);
    const afterNpcIds = [...getExistingCustomerNpcIdSet(next)].sort((a, b) => a - b);
    const beforeNpcSet = new Set(beforeNpcIds);
    const newOrderNpcIds = afterNpcIds.filter((npcId) => !beforeNpcSet.has(npcId));
    const duplicateOrderNpcIds = afterNpcIds.filter((npcId) => beforeNpcSet.has(npcId));
    const responseNextGenTimeMs = getCustomerOrderNextGenTimeMs(rsp.value);
    const hasResponseNextGenTime = responseNextGenTimeMs !== null;
    const scheduledNextGenTimeMs = hasResponseNextGenTime
      && Number.isFinite(responseNextGenTimeMs)
      && responseNextGenTimeMs > 0
      ? responseNextGenTimeMs
      : null;
    const nextGenTimeInvalid = hasResponseNextGenTime && Number.isNaN(responseNextGenTimeMs);
    const generatedOrderCount = newOrderNpcIds.length;
    const responseAtMs = rsp.responseAtMs ?? nowMs;
    customerOrderScheduler.completeGeneration({
      nowMs: responseAtMs,
      requestStartedAtMs: rsp.requestStartedAtMs ?? requestStartedAtMs,
      responseAtMs,
      nextGenTimeMs: scheduledNextGenTimeMs,
      nextGenTimeInvalid,
      generatedOrderCount,
    });
    ws.observeSync?.(next, { customerOrderScheduler: customerOrderScheduler.snapshot() });
    const afterStatus = summarizeOrderCustomerStatus(next, {
      nameMap: flowerNames,
      customerOrderFlowerCurrencyRewardReleaseMask: rewardReleaseMask,
      customerOrderFlowerCurrencyHistory: options.customerOrderFlowerCurrencyHistory
        || loadCustomerOrderFlowerCurrencyHistoryContext(next, options),
      nowMs: responseAtMs,
      ...(Object.hasOwn(options, "orderCustomerNpcConfig")
        ? { orderCustomerNpcConfig: options.orderCustomerNpcConfig }
        : {}),
      ...(Object.hasOwn(options, "flowerArtConfig")
        ? { flowerArtConfig: options.flowerArtConfig }
        : {}),
    });
    const schedulerAfterResponse = customerOrderScheduler.snapshot();
    console.log(JSON.stringify({
      step: "customerOrderGenerationResponse",
      cycle: options.cycle ?? null,
      label,
      iface: ORDER_CUSTOMER_IFACES.genOrder,
      success: true,
      requestSucceeded: true,
      attempted: true,
      generated: generatedOrderCount > 0,
      requestStartedAtMs: rsp.requestStartedAtMs ?? requestStartedAtMs,
      responseAtMs,
      responseDurationMs: rsp.requestStartedAtMs == null || rsp.responseAtMs == null
        ? null
        : Math.max(0, rsp.responseAtMs - rsp.requestStartedAtMs),
      beforeTotal,
      afterTotal,
      generatedOrderCount,
      newOrderNpcIds,
      duplicateOrderNpcIds,
      dedupeResult: newOrderNpcIds.length ? "new-orders" : "no-new-orders",
      nextGenTimeMs: scheduledNextGenTimeMs,
      failureCategory: null,
      customerOrderScheduler: schedulerAfterResponse,
    }));
    const generated = generatedOrderCount > 0;
    console.log(JSON.stringify({
      step: label,
      iface: ORDER_CUSTOMER_IFACES.genOrder,
      event: "customer-order-generation-request-success",
      requestSucceeded: true,
      attempted: true,
      generated,
      guestNpcIdList,
      guestNpcIdSource: guestNpcPlan.guestNpcIdSource,
      guestNpcPlan,
      beforeTotal: beforeStatus.total,
      afterTotal: afterStatus.total,
      generatedOrderCount,
      newOrderNpcIds,
      duplicateOrderNpcIds,
      dedupeResult: newOrderNpcIds.length ? "new-orders" : "no-new-orders",
      requestStartedAtMs: rsp.requestStartedAtMs ?? requestStartedAtMs,
      responseAtMs,
      nowMs,
      localNowMs: generationStatus.localNowMs,
      timeTrusted: generationStatus.timeTrusted,
      clockSource: generationStatus.clockSource,
      dueToRequestMs: customerOrderScheduler.snapshot().dueToRequestMs,
      nextGenTimeMs: scheduledNextGenTimeMs,
      dsName: rsp.dsName,
      err: null,
      customerOrderScheduler: schedulerAfterResponse,
    }, null, 2));
    return customerOrderRefreshResult(next, {
      attempted: true,
      requestSucceeded: true,
      generated,
      generatedOrderCount,
      generationAtMs: rsp.requestStartedAtMs ?? requestStartedAtMs ?? nowMs,
      nextGenTimeMs: scheduledNextGenTimeMs,
      reason: generated ? "generation-success" : "generation-success-no-new-orders",
      customerNpcPlan: guestNpcPlan,
      requestStartedAtMs: rsp.requestStartedAtMs ?? requestStartedAtMs,
      responseAtMs,
      newOrderNpcIds,
      duplicateOrderNpcIds,
      dedupeResult: newOrderNpcIds.length ? "new-orders" : "no-new-orders",
      queueBefore: getCustomerOrderQueueSnapshot(beforeStatus),
      queueAfter: getCustomerOrderQueueSnapshot(afterStatus),
    }, options);
  } catch (err) {
    const category = customerOrderGenerationErrorCategory(err);
    customerOrderScheduler.failGeneration({
      nowMs,
      reason: "generation-request-failed",
      category,
    });
    console.log(JSON.stringify({
      step: label,
      iface: ORDER_CUSTOMER_IFACES.genOrder,
      event: "customer-order-generation-request-failure",
      guestNpcIdList,
      guestNpcIdSource: guestNpcPlan.guestNpcIdSource,
      guestNpcPlan,
      beforeTotal: beforeStatus.total,
      category,
      failureCategory: category,
      requestStartedAtMs,
      responseAtMs: err.responseAtMs ?? null,
      nowMs,
      localNowMs: generationStatus.localNowMs,
      clockSource: generationStatus.clockSource,
      timeAuthorityReason: generationStatus.timeAuthorityReason,
      dueToRequestMs: customerOrderScheduler.snapshot().dueToRequestMs,
      retryAtMs: customerOrderScheduler.snapshot().retryAtMs,
      customerOrderScheduler: customerOrderScheduler.snapshot(),
      queue: getCustomerOrderQueueSnapshot(beforeStatus),
      warn: err.message,
    }));
    if (isSessionExpiredError(err) || isWsRequestTimeoutError(err) || isUserStoppedError(err)) {
      throw err;
    }
    return customerOrderRefreshResult(syncValue, {
      attempted: true,
      requestSucceeded: false,
      generated: false,
      reason: "generation-request-failed",
      category,
      error: err.message,
      customerNpcPlan: guestNpcPlan,
      failureCategory: category,
      requestStartedAtMs,
      responseAtMs: err.responseAtMs ?? null,
      queue: getCustomerOrderQueueSnapshot(beforeStatus),
    }, options);
  }
}
