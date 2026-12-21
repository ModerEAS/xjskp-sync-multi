// 顾客订单线：每轮刷新顾客订单、自动制作与提交、记录运行历史。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（DI-4c 批，单函数 806 行，是本系列最大的一块），逻辑零改动。
// ⚠️ 本模块不含模块级可变状态：运行历史 runHistory 由调用方通过 state 参数注入
//    （见 docs/specs/2026-12-09-dryrun-state-di/spec.md）。state 不给默认值，漏传当场 TypeError。
//    runHistory 只在这里追加（recordCustomerOrderCheck / recordCustomerOrderSubmission），
//    读者是主文件的状态文档渲染（DI-6 才搬），两边拿的是同一只对象。
//
// 参数顺序：state 放在最后，这样 work/dryrun-callsite-arity.test.mjs 的自维护口径能自动覆盖本函数。
// 但 waitWithOnlineHeartTick 里是「先取函数引用（options.customerOrderProcessor || autoSubmitCustomerOrders）
// 再调用」，扫描器看到的是 customerOrderProcessor 的调用处而不是本函数名，所以那个间接调用点由该测试的第 5 条断言单独守着。

import {
  isExperienceActionBlockedError,
  isExperienceGuardError,
} from "./automation-errors.mjs";
import { getCustomerOrderGenerationDuringWaitRetryIntervalMs } from "./automation-settings-readers.mjs";
import { refreshLazySync } from "./automation-sync-refresh.mjs";
import {
  loadCustomerOrderRejectFailureCooldowns,
  recordCustomerOrderRejectFailure,
  updateCustomerOrderFlowerCurrencyHistory,
} from "./customer-order-flower-currency-history.mjs";
import {
  buildCustomerOrderRejectFailureCooldown,
  CUSTOMER_ORDER_REJECT_FAILURE_COOLDOWN_MS,
  describeCustomerOrderRejectFailure,
  filterCustomerOrderRejectCooldownActions,
} from "./customer-order-reject-cooldown.mjs";
import { refreshCustomerOrders } from "./customer-order-refresh.mjs";
import {
  createCustomerOrderScheduler,
  CUSTOMER_ORDER_HEALTH_CHECK_INTERVAL_MS,
} from "./customer-order-scheduler.mjs";
import {
  customerOrderActionFailureCategory,
  customerOrderActionStepLocalDeltas,
  getCustomerOrderAccountId,
  getCustomerOrderFlowerCurrencyRewardReleaseSetting,
  getCustomerOrderNextGenTimeMs,
  getCustomerOrderQueueSnapshot,
  getCustomerOrderRequestClockFn,
  getCustomerOrderRequestStartAtMs,
  getCustomerOrderTimeContext,
  loadCustomerOrderFlowerCurrencyHistoryContext,
  markCustomerOrderPendingArtSync,
  normalizeExplicitCustomerOrderFlowerCurrencyRewardReleaseMask,
  resolveCustomerOrderArtAuthority,
} from "./customer-order-state.mjs";
import { requestSync } from "./game-protocol-gateway.mjs";
import { resolveResourceActionTime } from "./garden-action-time.mjs";
import { refreshFlowerArtActivation } from "./garden-cyclic-story-line.mjs";
import {
  applyLocalItemDeltaPatchesForUnchanged,
  applyLocalItemDeltasForUnchanged,
  parseCustomerOrderItemShortageError,
  setLocalItemCount,
} from "./garden-item-utils.mjs";
import {
  getItemCount,
  mergeGameSync as mergeLandSync,
  removeCustomerOrder,
} from "./garden-state.mjs";
import {
  CUSTOMER_ORDER_FLOWER_CURRENCY_REWARD_VALUES,
  getAutoSubmitCustomerOrderActions,
  ORDER_CUSTOMER_IFACES,
  summarizeOrderCustomerStatus,
} from "./order-state.mjs";
import { logOrderStatusParsed } from "./order-status-log.mjs";
import {
  describeCustomerOrderAction,
  recordCustomerOrderCheck,
  recordCustomerOrderSubmission,
} from "./run-history.mjs";
import { CUSTOMER_ORDER_ACTION_RULE_TEXT } from "./status-document-format.mjs";
import { loadFlowerNameMap } from "./status-format.mjs";

export async function autoSubmitCustomerOrders(
  ws,
  gsToken,
  syncValue,
  cycle = null,
  teamOrderRuntime = null,
  options = {},
  state,
) {
  const { runHistory } = state;
  if (process.env.AUTO_SUBMIT_CUSTOMER_ORDERS === "0") {
    console.log(JSON.stringify({ step: "customerOrderSubmitSkip", reason: "disabled" }));
    return { syncValue, actionCount: 0, actions: [] };
  }

  const maxSteps = Math.max(1, Number(process.env.CUSTOMER_ORDER_MAX_STEPS_PER_CYCLE || 20));
  const flowerNames = options.flowerNames || loadFlowerNameMap();
  const customerOrderScheduler = options.customerOrderScheduler || createCustomerOrderScheduler({
    nowFn: options.nowFn || Date.now,
    retryIntervalMs: getCustomerOrderGenerationDuringWaitRetryIntervalMs(),
    healthCheckIntervalMs: CUSTOMER_ORDER_HEALTH_CHECK_INTERVAL_MS,
  });
  let next = await refreshFlowerArtActivation(
    ws,
    gsToken,
    syncValue,
    "customerFlowerArtActivationRefreshBeforeAction",
    { ...options, flowerNames },
  );
  const actionTime = resolveResourceActionTime(next, options);
  const orderTimeOptions = { nowMs: actionTime.nowMs };
  let customerOrderFlowerCurrencyHistory = options.customerOrderFlowerCurrencyHistory
    || loadCustomerOrderFlowerCurrencyHistoryContext(next, options);
  const rejectCooldownHistoryPath = customerOrderFlowerCurrencyHistory?.historyPath
    || options.customerOrderFlowerCurrencyHistoryPath
    || process.env.CUSTOMER_ORDER_FLOWER_CURRENCY_HISTORY_PATH
    || null;
  const rejectCooldownAccountId = customerOrderFlowerCurrencyHistory?.accountId
    || getCustomerOrderAccountId(next, options);
  let rejectFailureCooldowns = loadCustomerOrderRejectFailureCooldowns({
    historyPath: rejectCooldownHistoryPath,
    accountId: rejectCooldownAccountId,
  });
  const customerOrderRewardReleaseContext = Object.hasOwn(
    options,
    "customerOrderFlowerCurrencyRewardReleaseMask",
  )
    ? {
      customerOrderFlowerCurrencyRewardReleaseMask:
        options.customerOrderFlowerCurrencyRewardReleaseMask,
    }
    : {};
  const rewardReleaseMask = Object.hasOwn(
    options,
    "customerOrderFlowerCurrencyRewardReleaseMask",
  )
    ? normalizeExplicitCustomerOrderFlowerCurrencyRewardReleaseMask(
      options.customerOrderFlowerCurrencyRewardReleaseMask,
    )
    : getCustomerOrderFlowerCurrencyRewardReleaseSetting().mask;
  const customerOrderStatusConfig = {
    ...(Object.hasOwn(options, "flowerArtConfig")
      ? { flowerArtConfig: options.flowerArtConfig }
      : {}),
    ...(Object.hasOwn(options, "orderCustomerNpcConfig")
      ? { orderCustomerNpcConfig: options.orderCustomerNpcConfig }
      : {}),
  };
  const generationRefresh = await refreshCustomerOrders(
    ws,
    gsToken,
    next,
    "customerOrderGenBeforeAction",
    {
      ...options,
      flowerNames,
      actionTime,
      customerOrderFlowerCurrencyHistory,
      customerOrderScheduler,
      returnGenerationResult: true,
    },
  );
  next = generationRefresh.syncValue;
  if (generationRefresh.generated) {
    console.log(JSON.stringify({
      step: "customerOrderGenerationReadyForAction",
      cycle,
      generatedOrderCount: generationRefresh.generatedOrderCount,
      generationAtMs: generationRefresh.generationAtMs,
      customerOrderScheduler: customerOrderScheduler.snapshot(),
    }));
  }
  let orderStatus = logOrderStatusParsed(next, {
    cycle,
    mode: process.env.ACTION || "once",
    phase: "customerBeforeAction",
    teamOrderCapability: teamOrderRuntime?.capability(next),
    customerOrderFlowerCurrencyHistory,
    ...customerOrderRewardReleaseContext,
    ...customerOrderStatusConfig,
    flowerNames,
    ...orderTimeOptions,
  }, state);
  const handledActions = [];
  const skippedCustomerNpcIds = new Set();
  const reportedRejectCooldownNpcIds = new Set();

  for (let stepIndex = 1; stepIndex <= maxSteps; stepIndex++) {
    const customerStatus = orderStatus.customer;
    const plannedCustomerOrderActions = getAutoSubmitCustomerOrderActions(customerStatus)
      .filter((action) => !skippedCustomerNpcIds.has(Number(action.npcId)));
    const { actions, skipped: cooldownSkippedRejectActions } = filterCustomerOrderRejectCooldownActions(
      plannedCustomerOrderActions,
      rejectFailureCooldowns,
      actionTime.nowMs,
    );
    for (const skippedAction of cooldownSkippedRejectActions) {
      if (reportedRejectCooldownNpcIds.has(skippedAction.npcId)) continue;
      reportedRejectCooldownNpcIds.add(skippedAction.npcId);
      console.log(JSON.stringify({
        step: "customerOrderRejectCooldownSkip",
        cycle,
        customerStep: stepIndex,
        npcId: skippedAction.npcId,
        failureReason: skippedAction.cooldown.failureReason,
        failedAtMs: skippedAction.cooldown.failedAtMs,
        retryAfterMs: skippedAction.cooldown.retryAfterMs,
        remainingMs: Math.max(0, skippedAction.cooldown.retryAfterMs - actionTime.nowMs),
        cooldownMs: skippedAction.cooldown.cooldownMs,
        orderRetained: true,
      }));
    }
    console.log(JSON.stringify({
      step: "customerOrderActionPlan",
      cycle,
      customerStep: stepIndex,
      rule: CUSTOMER_ORDER_ACTION_RULE_TEXT,
      customerOrderFlowerCurrencyHistory,
      flowerCurrencySelection: customerStatus?.flowerCurrencySelection || null,
      dailyLimit: customerStatus?.dailyLimit || null,
      doubleGoldGate: customerStatus?.doubleGoldGate || null,
      customerOrderQueue: getCustomerOrderQueueSnapshot(customerStatus, actions),
      parsedCustomerOrders: (customerStatus?.orders || []).map((order) => ({
        npcId: order.npcId,
        artId: order.artId,
        needArt: order.needArt,
        haveArt: order.haveArt,
        missingArt: order.missingArt,
        status: order.status,
        statusText: order.statusText,
        actionText: order.actionText,
        artActivated: order.artActivated,
        artActivationKnown: order.artActivationKnown,
        artActivationSource: order.artActivationSource,
        flowerCurrencyItemId: order.flowerCurrencyItemId,
        flowerCurrencyBaseReward: order.flowerCurrencyBaseReward,
        flowerCurrencyQuantity: order.flowerCurrencyQuantity,
        flowerCurrencyReward: order.flowerCurrencyReward,
        flowerCurrencyRewardKnown: order.flowerCurrencyRewardKnown,
        flowerCurrencyRewardReason: order.flowerCurrencyRewardReason,
        flowerCurrencyDecision: order.flowerCurrencyDecision,
        flowerCurrencyDecisionText: order.flowerCurrencyDecisionText,
        flowerRequirements: order.flowerRequirements,
      })),
      actions: actions.map((action) => ({
        ...action,
        ...describeCustomerOrderAction(action),
      })),
    }, null, 2));
    const checkEntry = recordCustomerOrderCheck(runHistory, {
      cycle,
      customerStep: stepIndex,
      customerStatus,
      actions,
    });
    console.log(JSON.stringify({
      step: "customerOrderCheckRecorded",
      cycle,
      customerStep: stepIndex,
      checkEntry,
    }, null, 2));

    if (!actions.length) {
      return { syncValue: next, actionCount: handledActions.length, actions: handledActions, orderStatus };
    }

    const action = actions[0];
    const actionOutcome = describeCustomerOrderAction(action);
    const orderBeforeAction = (customerStatus?.orders || []).find((order) => order.npcId === action.npcId);
    const localDeltaPatches = [];
    const authoritativeActionPayloads = [];
    let makeBeforeArtCount = null;
    let actionFailed = false;
    let actionTiming = null;
    for (const actionStep of action.steps || []) {
      const beforeActionSync = next;
      const requestStartedAtMs = getCustomerOrderRequestStartAtMs(options);
      const requestSequence = customerOrderScheduler.snapshot().actionSequence + 1;
      actionTiming = customerOrderScheduler.recordAction({
        nowMs: requestStartedAtMs ?? getCustomerOrderTimeContext(next, options).nowMs,
        requestStartedAtMs,
        requestSequence,
        type: actionStep.type,
        npcId: action.npcId,
      });
      console.log(JSON.stringify({
        step: "customerOrderActionRequestStart",
        cycle,
        customerStep: stepIndex,
        npcId: action.npcId,
        artId: action.artId,
        type: actionStep.type,
        iface: actionStep.iface,
        args: actionStep.args || {},
        reason: action.reason,
        requestStartedAtMs: actionTiming.requestStartAtMs,
        requestSequence: actionTiming.requestSequence,
        generationToFirstActionRequestStartMs: actionTiming.generationToFirstActionMs
          ?? customerOrderScheduler.snapshot().generationToFirstActionMs,
        makeToFinishRequestStartDelayMs: actionTiming.makeToFinishDelayMs,
        latencyMetricBasis: actionTiming.latencyMetricBasis,
        queue: getCustomerOrderQueueSnapshot(customerStatus, actions, {
          processingNpcIds: [action.npcId],
        }),
      }));
      let rsp;
      try {
        rsp = await requestSync(
          ws,
          gsToken,
          actionStep.iface,
          actionStep.args || {},
          `${actionStep.iface} failed`,
          {
            requestStartedAtMs,
            timeAuthorityNowFn: getCustomerOrderRequestClockFn(options),
            timeAuthorityMaxAgeMs: options.timeAuthorityMaxAgeMs,
          },
        );
      } catch (err) {
        const failureCategory = customerOrderActionFailureCategory(err, actionStep);
        console.log(JSON.stringify({
          step: "customerOrderActionResponse",
          cycle,
          customerStep: stepIndex,
          npcId: action.npcId,
          artId: action.artId,
          type: actionStep.type,
          iface: actionStep.iface,
          args: actionStep.args || {},
          requestStartedAtMs: actionTiming.requestStartAtMs,
          responseAtMs: err.responseAtMs ?? null,
          requestSequence: actionTiming.requestSequence,
          success: false,
          failureCategory,
          experienceEstimateSource: err.experienceGuard?.predictionSource ?? null,
          warn: err.message,
        }));
        if (isExperienceActionBlockedError(err)) {
          if (actionStep.type !== "finishCustomerOrder") throw err;
          options.recordCycleError?.("customerOrderSubmitError", err);
          skippedCustomerNpcIds.add(Number(action.npcId));
          const blockedAction = {
            ...action,
            ...actionOutcome,
            outcome: "skipped",
            outcomeText: "经验保护跳过本单，订单保留且不写成功历史；继续检查后续安全动作",
            customerOrderActionType: "finishCustomerOrder",
            customerOrderFlowerCurrencyHistoryUpdate: "finish-blocked-no-history-update",
            customerOrderHistoricalMaxRewardAfter: customerOrderFlowerCurrencyHistory.historicalMaxReward ?? null,
            requestStartedAtMs: actionTiming.requestStartAtMs,
            responseAtMs: err.responseAtMs ?? null,
            requestSequence: actionTiming.requestSequence,
            failureCategory,
            experienceEstimateSource: err.experienceGuard?.predictionSource ?? null,
            error: err.message,
          };
          handledActions.push(blockedAction);
          const historyEntry = recordCustomerOrderSubmission(runHistory, {
            cycle,
            action: blockedAction,
            order: orderBeforeAction,
          });
          console.log(JSON.stringify({
            step: "customerOrderFinishExperienceBlocked",
            cycle,
            customerStep: stepIndex,
            npcId: action.npcId,
            iface: actionStep.iface,
            args: actionStep.args || {},
            reason: action.reason,
            orderRetained: true,
            historyUpdate: blockedAction.customerOrderFlowerCurrencyHistoryUpdate,
            historyEntry,
            continueCustomerOrderActions: true,
            requestStartedAtMs: actionTiming.requestStartAtMs,
            responseAtMs: err.responseAtMs ?? null,
            requestSequence: actionTiming.requestSequence,
            failureCategory,
            experienceEstimateSource: err.experienceGuard?.predictionSource ?? null,
            warn: err.message,
          }));
          orderStatus = logOrderStatusParsed(next, {
            cycle,
            mode: process.env.ACTION || "once",
            phase: "customerAfterActionBlocked",
            customerStep: stepIndex,
            lastCustomerAction: blockedAction,
            teamOrderCapability: teamOrderRuntime?.capability(next),
            customerOrderFlowerCurrencyHistory,
            ...customerOrderRewardReleaseContext,
            ...customerOrderStatusConfig,
            flowerNames,
            ...orderTimeOptions,
          }, state);
          actionFailed = true;
          break;
        }
        if (isExperienceGuardError(err)) throw err;
        if (actionStep.type === "rejectCustomerOrder") {
          skippedCustomerNpcIds.add(Number(action.npcId));
          const rejectFailureAtMs = Number.isFinite(Number(actionTime?.nowMs))
            ? Number(actionTime.nowMs)
            : (Number.isFinite(Number(err.responseAtMs)) ? Number(err.responseAtMs) : Date.now());
          const rejectFailureInfo = describeCustomerOrderRejectFailure(err, failureCategory);
          let rejectCooldownRecordResult;
          if (rejectCooldownHistoryPath) {
            try {
              rejectCooldownRecordResult = await recordCustomerOrderRejectFailure({
                historyPath: rejectCooldownHistoryPath,
                accountId: rejectCooldownAccountId,
                npcId: action.npcId,
                failedAtMs: rejectFailureAtMs,
                cooldownMs: CUSTOMER_ORDER_REJECT_FAILURE_COOLDOWN_MS,
                failureReason: rejectFailureInfo.failureReason,
                failureMessage: rejectFailureInfo.failureMessage,
              });
            } catch (cooldownError) {
              rejectCooldownRecordResult = { updated: false, reason: "record-failed", cooldown: null };
              console.log(JSON.stringify({
                step: "customerOrderRejectCooldownRecordFailed",
                cycle,
                customerStep: stepIndex,
                npcId: action.npcId,
                reason: "record-failed",
                error: cooldownError?.message || String(cooldownError),
              }));
            }
          } else {
            rejectCooldownRecordResult = { updated: false, reason: "history-path-missing", cooldown: null };
          }
          const rejectFailureCooldown = rejectCooldownRecordResult?.cooldown
            || buildCustomerOrderRejectFailureCooldown({
              npcId: action.npcId,
              failedAtMs: rejectFailureAtMs,
              cooldownMs: CUSTOMER_ORDER_REJECT_FAILURE_COOLDOWN_MS,
              failureReason: rejectFailureInfo.failureReason,
              failureMessage: rejectFailureInfo.failureMessage,
            });
          const rejectCooldownPersisted = rejectCooldownRecordResult?.updated === true;
          if (rejectFailureCooldown) {
            rejectFailureCooldowns = {
              ...rejectFailureCooldowns,
              [String(rejectFailureCooldown.npcId)]: rejectFailureCooldown,
            };
          }
          const failedAction = {
            ...action,
            ...actionOutcome,
            outcome: "failed",
            outcomeText: "暂时没货拒绝失败，订单保留且不更新历史审计记录",
            customerOrderActionType: "rejectCustomerOrder",
            customerOrderRejectReasonText: action.reasonText || orderBeforeAction?.actionText || null,
            customerOrderFlowerCurrencyHistoryUpdate: "reject-failed-no-history-update",
            customerOrderHistoricalMaxRewardAfter: customerOrderFlowerCurrencyHistory.historicalMaxReward ?? null,
            requestStartedAtMs: actionTiming.requestStartAtMs,
            responseAtMs: err.responseAtMs ?? null,
            requestSequence: actionTiming.requestSequence,
            failureCategory,
            customerOrderRejectFailureReason: rejectFailureInfo.failureReason,
            customerOrderRejectFailureAtMs: rejectFailureCooldown?.failedAtMs ?? rejectFailureAtMs,
            customerOrderRejectCooldownUntilMs: rejectFailureCooldown?.retryAfterMs ?? null,
            customerOrderRejectCooldownMs:
              rejectFailureCooldown?.cooldownMs ?? CUSTOMER_ORDER_REJECT_FAILURE_COOLDOWN_MS,
            customerOrderRejectCooldownPersisted: rejectCooldownPersisted,
            customerOrderRejectCooldownReason: rejectCooldownRecordResult?.reason ?? null,
            error: err.message,
          };
          handledActions.push(failedAction);
          const historyEntry = recordCustomerOrderSubmission(runHistory, {
            cycle,
            action: failedAction,
            order: orderBeforeAction,
          });
          console.log(JSON.stringify({
            step: "customerOrderRejectFailed",
            cycle,
            customerStep: stepIndex,
            npcId: action.npcId,
            iface: actionStep.iface,
            args: actionStep.args || {},
            reason: action.reason,
            reasonText: failedAction.customerOrderRejectReasonText,
            historyUpdate: failedAction.customerOrderFlowerCurrencyHistoryUpdate,
            orderRetained: true,
            requestStartedAtMs: actionTiming.requestStartAtMs,
            responseAtMs: err.responseAtMs ?? null,
            requestSequence: actionTiming.requestSequence,
            failureCategory,
            failureReason: rejectFailureInfo.failureReason,
            failureMessage: rejectFailureInfo.failureMessage,
            rejectFailureAtMs: rejectFailureCooldown?.failedAtMs ?? rejectFailureAtMs,
            nextRejectRetryAtMs: rejectFailureCooldown?.retryAfterMs ?? null,
            rejectCooldownMs:
              rejectFailureCooldown?.cooldownMs ?? CUSTOMER_ORDER_REJECT_FAILURE_COOLDOWN_MS,
            rejectCooldownPersisted,
            rejectCooldownReason: rejectCooldownRecordResult?.reason ?? null,
            historyEntry,
            warn: err.message,
          }));
          orderStatus = logOrderStatusParsed(next, {
            cycle,
            mode: process.env.ACTION || "once",
            phase: "customerAfterActionFailure",
            customerStep: stepIndex,
            lastCustomerAction: failedAction,
            teamOrderCapability: teamOrderRuntime?.capability(next),
            customerOrderFlowerCurrencyHistory,
            ...customerOrderRewardReleaseContext,
            ...customerOrderStatusConfig,
            flowerNames,
            ...orderTimeOptions,
          }, state);
          actionFailed = true;
          break;
        }
        const shortage = actionStep.type === "finishCustomerOrder"
          ? parseCustomerOrderItemShortageError(err)
          : null;
        if (!shortage) throw err;

        next = setLocalItemCount(next, shortage.itemId, 0);
        skippedCustomerNpcIds.add(Number(action.npcId));
        const failedAction = {
          ...action,
          ...actionOutcome,
          outcome: "failed",
          outcomeText: "提交失败，跳过本单继续处理其他顾客订单",
          code: shortage.code,
          itemId: shortage.itemId,
          requestStartedAtMs: actionTiming.requestStartAtMs,
          responseAtMs: err.responseAtMs ?? null,
          requestSequence: actionTiming.requestSequence,
          failureCategory,
        };
        handledActions.push(failedAction);
        console.log(JSON.stringify({
          step: "customerOrderActionStepFailed",
          cycle,
          customerStep: stepIndex,
          npcId: action.npcId,
          artId: action.artId,
          type: actionStep.type,
          iface: actionStep.iface,
          args: actionStep.args || {},
          reason: action.reason,
          code: shortage.code,
          itemId: shortage.itemId,
          skippedThisCycle: true,
          requestStartedAtMs: actionTiming.requestStartAtMs,
          responseAtMs: err.responseAtMs ?? null,
          requestSequence: actionTiming.requestSequence,
          failureCategory,
          err: shortage.payload,
          warn: err.message,
        }));
        orderStatus = logOrderStatusParsed(next, {
          cycle,
          mode: process.env.ACTION || "once",
          phase: "customerAfterActionFailure",
          customerStep: stepIndex,
          lastCustomerAction: failedAction,
          teamOrderCapability: teamOrderRuntime?.capability(next),
          customerOrderFlowerCurrencyHistory,
          ...customerOrderRewardReleaseContext,
          ...customerOrderStatusConfig,
          flowerNames,
          ...orderTimeOptions,
        }, state);
        actionFailed = true;
        break;
      }
      actionTiming = {
        ...actionTiming,
        responseAtMs: rsp.responseAtMs ?? null,
      };
      if (actionStep.type === "makeFlowerArt") {
        if (makeBeforeArtCount == null) makeBeforeArtCount = getItemCount(beforeActionSync, action.artId);
        authoritativeActionPayloads.push({
          source: "makeFlowerArt.response",
          value: rsp.value,
        });
      }
      next = mergeLandSync(next, rsp.value);
      const localDeltas = customerOrderActionStepLocalDeltas(action, actionStep, orderBeforeAction);
      next = applyLocalItemDeltasForUnchanged(
        beforeActionSync,
        next,
        localDeltas,
      );
      if (localDeltas.length) {
        localDeltaPatches.push({
          beforeSync: beforeActionSync,
          deltas: localDeltas,
        });
      }
      console.log(JSON.stringify({
        step: "customerOrderActionResponse",
        cycle,
        customerStep: stepIndex,
        npcId: action.npcId,
        artId: action.artId,
        type: actionStep.type,
        iface: actionStep.iface,
        args: actionStep.args || {},
        requestStartedAtMs: rsp.requestStartedAtMs ?? actionTiming.requestStartAtMs,
        responseAtMs: rsp.responseAtMs ?? null,
        requestSequence: actionTiming.requestSequence,
        success: true,
        failureCategory: null,
        dsName: rsp.dsName,
      }));
      console.log(JSON.stringify({
        step: "customerOrderActionStepDone",
        cycle,
        customerStep: stepIndex,
        npcId: action.npcId,
        artId: action.artId,
        type: actionStep.type,
        iface: actionStep.iface,
        args: actionStep.args || {},
        reason: action.reason,
        outcome: actionOutcome.outcome,
        outcomeText: actionOutcome.outcomeText,
        generationToFirstActionMs: actionTiming.generationToFirstActionMs
          ?? customerOrderScheduler.snapshot().generationToFirstActionMs,
        makeToFinishDelayMs: actionTiming.makeToFinishDelayMs,
        generationToFirstActionRequestStartMs: actionTiming.generationToFirstActionMs
          ?? customerOrderScheduler.snapshot().generationToFirstActionMs,
        makeToFinishRequestStartDelayMs: actionTiming.makeToFinishDelayMs,
        requestStartedAtMs: rsp.requestStartedAtMs ?? actionTiming.requestStartAtMs,
        responseAtMs: rsp.responseAtMs ?? null,
        requestSequence: actionTiming.requestSequence,
        latencyMetricBasis: actionTiming.latencyMetricBasis
          ?? customerOrderScheduler.snapshot().latencyMetricBasis,
        dsName: rsp.dsName,
        err: null,
      }));
    }

    if (actionFailed) {
      continue;
    }

    const successfulReward = Number(orderBeforeAction?.flowerCurrencyReward);
    const finalizesOrder = action.finalizesOrder !== false;
    const isRejectAction = (action.steps || []).some((step) => step.type === "rejectCustomerOrder");
    let historyUpdate = null;
    let historyUpdateReason = "not-finalized";
    if (finalizesOrder && !isRejectAction) {
      if (!Number.isSafeInteger(successfulReward)
        || !CUSTOMER_ORDER_FLOWER_CURRENCY_REWARD_VALUES.includes(successfulReward)) {
        throw new Error("customer order completed without a known selected reward value");
      }
      try {
        historyUpdate = await updateCustomerOrderFlowerCurrencyHistory({
          historyPath: customerOrderFlowerCurrencyHistory.historyPath,
          accountId: customerOrderFlowerCurrencyHistory.accountId,
          reward: successfulReward,
          completed: true,
          settlementStatus: "completed",
          now: actionTime.nowMs,
        });
        customerOrderFlowerCurrencyHistory = historyUpdate.account;
        console.log(JSON.stringify({
          step: "customerOrderFlowerCurrencyHistoryUpdated",
          cycle,
          customerStep: stepIndex,
          npcId: action.npcId,
          reward: successfulReward,
          updated: historyUpdate.updated,
          reason: historyUpdate.reason,
          historicalMaxReward: historyUpdate.account.historicalMaxReward,
          accountId: historyUpdate.account.accountId,
          historyPath: historyUpdate.filePath,
        }));
      } catch (err) {
        console.log(JSON.stringify({
          step: "customerOrderFlowerCurrencyHistoryUpdateFailed",
          cycle,
          customerStep: stepIndex,
          npcId: action.npcId,
          reward: successfulReward,
          accountId: customerOrderFlowerCurrencyHistory.accountId,
          historyPath: customerOrderFlowerCurrencyHistory.historyPath,
          warn: err.message,
        }));
        throw err;
      }
      historyUpdateReason = historyUpdate?.reason || "not-updated";
      next = removeCustomerOrder(next, action.npcId);
      console.log(JSON.stringify({
        step: "customerOrderLocalCleared",
        cycle,
        customerStep: stepIndex,
        npcId: action.npcId,
        reason: action.reason,
        outcome: actionOutcome.outcome,
        outcomeText: actionOutcome.outcomeText,
      }));
    } else if (finalizesOrder && isRejectAction) {
      historyUpdateReason = "reject-no-history-update";
      next = removeCustomerOrder(next, action.npcId);
      console.log(JSON.stringify({
        step: "customerOrderRejectCompleted",
        cycle,
        customerStep: stepIndex,
        npcId: action.npcId,
        iface: ORDER_CUSTOMER_IFACES.rejectOrder,
        reason: action.reason,
        reasonText: action.reasonText || orderBeforeAction?.actionText || null,
        outcome: actionOutcome.outcome,
        outcomeText: actionOutcome.outcomeText,
        historyUpdate: historyUpdateReason,
      }));
    } else {
      console.log(JSON.stringify({
        step: "customerOrderLocalKept",
        cycle,
        customerStep: stepIndex,
        npcId: action.npcId,
        reason: action.reason,
        outcome: actionOutcome.outcome,
        outcomeText: actionOutcome.outcomeText,
      }));
    }

    const handledAction = {
      ...action,
      ...actionOutcome,
      generationToFirstActionMs: customerOrderScheduler.snapshot().generationToFirstActionMs,
      makeToFinishDelayMs: actionTiming?.makeToFinishDelayMs
        ?? customerOrderScheduler.snapshot().lastMakeToFinishDelayMs,
      generationToFirstActionRequestStartMs: customerOrderScheduler.snapshot().generationToFirstActionMs,
      makeToFinishRequestStartDelayMs: actionTiming?.makeToFinishDelayMs
        ?? customerOrderScheduler.snapshot().lastMakeToFinishDelayMs,
      latencyMetricBasis: customerOrderScheduler.snapshot().latencyMetricBasis,
      requestStartedAtMs: actionTiming?.requestStartAtMs ?? null,
      responseAtMs: actionTiming?.responseAtMs ?? null,
      requestSequence: actionTiming?.requestSequence ?? null,
      failureCategory: actionOutcome.outcome === "completed" ? null : "action-outcome",
      customerOrderActionType: isRejectAction
        ? "rejectCustomerOrder"
        : action.steps?.some((step) => step.type === "makeFlowerArt")
          ? "makeFlowerArt"
          : "finishCustomerOrder",
      customerOrderRejectReasonText: isRejectAction
        ? action.reasonText || orderBeforeAction?.actionText || null
        : null,
      customerOrderFlowerCurrencyHistoryUpdate: historyUpdateReason,
      customerOrderHistoricalMaxRewardAfter:
        historyUpdate?.account?.historicalMaxReward
        ?? customerOrderFlowerCurrencyHistory.historicalMaxReward
        ?? null,
    };
    handledActions.push(handledAction);
    const historyEntry = recordCustomerOrderSubmission(runHistory, {
      cycle,
      action: handledAction,
      order: orderBeforeAction,
    });
    console.log(JSON.stringify({
      step: "customerOrderHistoryRecorded",
      cycle,
      historyEntry,
    }, null, 2));
    const isMakeAction = action.steps?.some((step) => step.type === "makeFlowerArt");
    const lazySyncAfterAction = await refreshLazySync(
      ws,
      gsToken,
      next,
      "customerOrderLazySyncAfterAction",
      isMakeAction
        ? {
          returnDetails: true,
          timeAuthorityNowFn: getCustomerOrderRequestClockFn(options),
          timeAuthorityMaxAgeMs: options.timeAuthorityMaxAgeMs,
        }
        : {},
    );
    next = isMakeAction ? lazySyncAfterAction.syncValue : lazySyncAfterAction;
    if (isMakeAction) {
      authoritativeActionPayloads.push({
        source: "customerOrderLazySyncAfterMake",
        value: lazySyncAfterAction.authoritativePayload,
      });
    }
    ws.observeSync?.(next, { cycle, customerOrderScheduler: customerOrderScheduler.snapshot() });
    const afterLazySyncPatch = applyLocalItemDeltaPatchesForUnchanged(next, localDeltaPatches);
    next = afterLazySyncPatch.syncValue;
    const postActionGenerationTime = getCustomerOrderTimeContext(next, options);
    const schedulerBeforeLazySync = customerOrderScheduler.snapshot();
    const postActionNextGenTimeMs = getCustomerOrderNextGenTimeMs(next);
    customerOrderScheduler.observeSync({
      nextGenTimeMs: Number.isFinite(postActionNextGenTimeMs) ? postActionNextGenTimeMs : null,
      nextGenTimeInvalid: Number.isNaN(postActionNextGenTimeMs),
      nowMs: postActionGenerationTime.nowMs,
    });
    const schedulerAfterLazySync = customerOrderScheduler.snapshot();
    if (schedulerAfterLazySync.nextGenTimeMs !== schedulerBeforeLazySync.nextGenTimeMs) {
      console.log(JSON.stringify({
        step: "customerOrderGenerationScheduleUpdated",
        cycle,
        customerStep: stepIndex,
        source: "customer-order-lazy-sync-after-action",
        nextGenTimeMs: schedulerAfterLazySync.nextGenTimeMs,
        dueAtMs: schedulerAfterLazySync.dueAtMs,
        timeTrusted: postActionGenerationTime.timeTrusted,
        timeAuthorityReason: postActionGenerationTime.timeAuthorityReason,
        customerOrderScheduler: schedulerAfterLazySync,
      }));
    }
    if (afterLazySyncPatch.appliedPatchCount > 0) {
      console.log(JSON.stringify({
        step: "customerOrderLocalDeltasPreservedAfterLazySync",
        cycle,
        customerStep: stepIndex,
        npcId: action.npcId,
        artId: action.artId,
        appliedPatchCount: afterLazySyncPatch.appliedPatchCount,
      }));
    }
    if (!finalizesOrder && isMakeAction) {
      const madeArtCount = (action.steps || [])
        .filter((step) => step.type === "makeFlowerArt")
        .reduce((sum, step) => sum + Math.max(0, Math.floor(Number(step.args?.num || 0))), 0);
      const beforeArtCount = Math.max(0, Math.floor(Number(
        makeBeforeArtCount ?? orderBeforeAction?.haveArt ?? 0,
      )));
      const maxArtCountAfterMake = beforeArtCount + madeArtCount;
      const expectedCount = Number(orderBeforeAction?.needArt || maxArtCountAfterMake || action.steps?.[0]?.args?.num || 0);
      const authority = resolveCustomerOrderArtAuthority({
        payloads: authoritativeActionPayloads,
        itemId: action.artId,
        baselineCount: beforeArtCount,
        expectedCount,
      });
      const mergedArtCount = getItemCount(next, action.artId);
      const confirmedArtCount = authority.confirmedArtCount;
      if (authority.confirmed && confirmedArtCount != null) {
        next = setLocalItemCount(next, action.artId, confirmedArtCount);
      } else {
        next = setLocalItemCount(next, action.artId, beforeArtCount);
        skippedCustomerNpcIds.add(Number(action.npcId));
      }
      console.log(JSON.stringify({
        step: "customerOrderAuthoritativeSyncAfterMake",
        cycle,
        customerStep: stepIndex,
        npcId: action.npcId,
        artId: action.artId,
        expectedCount,
        confirmedArtCount,
        mergedArtCount,
        confirmed: authority.confirmed,
        confirmationKnown: authority.confirmationKnown,
        syncSource: authority.syncSource,
        authorityEvidence: authority.authorityEvidence,
        failureCategory: authority.failureCategory,
      }));
      if (!authority.confirmed) {
        const pendingArtSync = {
          artId: action.artId,
          expectedCount,
          reason: "make-flower-art-unconfirmed",
        };
        next = markCustomerOrderPendingArtSync(next, action.npcId, pendingArtSync);
        console.log(JSON.stringify({
          step: "customerOrderArtSyncPending",
          cycle,
          customerStep: stepIndex,
          npcId: action.npcId,
          artId: action.artId,
          expectedCount,
          confirmedArtCount,
          confirmationKnown: authority.confirmationKnown,
          failureCategory: authority.failureCategory,
          reason: pendingArtSync.reason,
        }));
      }
    }
    orderStatus = logOrderStatusParsed(next, {
      cycle,
      mode: process.env.ACTION || "once",
      phase: "customerAfterAction",
      customerStep: stepIndex,
      lastCustomerAction: handledAction,
      teamOrderCapability: teamOrderRuntime?.capability(next),
      customerOrderFlowerCurrencyHistory,
      ...customerOrderRewardReleaseContext,
      ...customerOrderStatusConfig,
      flowerNames,
      ...orderTimeOptions,
    }, state);
    if (finalizesOrder) {
      const postActionRefresh = await refreshCustomerOrders(
        ws,
        gsToken,
        next,
        isRejectAction ? "customerOrderGenAfterReject" : "customerOrderGenAfterFinish",
        {
          ...options,
          flowerNames,
          actionTime: getCustomerOrderTimeContext(next, options),
          customerOrderFlowerCurrencyHistory,
          customerOrderScheduler,
          returnGenerationResult: true,
        },
      );
      next = postActionRefresh.syncValue;
      const reassessmentStatus = summarizeOrderCustomerStatus(next, {
        nameMap: flowerNames,
        customerOrderFlowerCurrencyRewardReleaseMask: rewardReleaseMask,
        customerOrderFlowerCurrencyHistory,
        nowMs: getCustomerOrderTimeContext(next, options).nowMs,
        ...(Object.hasOwn(options, "orderCustomerNpcConfig")
          ? { orderCustomerNpcConfig: options.orderCustomerNpcConfig }
          : {}),
        ...(Object.hasOwn(options, "flowerArtConfig")
          ? { flowerArtConfig: options.flowerArtConfig }
          : {}),
      });
      console.log(JSON.stringify({
        step: "customerOrderGenerationReassessment",
        cycle,
        customerStep: stepIndex,
        npcId: action.npcId,
        finalizationType: isRejectAction ? "reject" : "finish",
        reassessmentDepth: 0,
        attempted: postActionRefresh.attempted === true,
        requestSucceeded: postActionRefresh.requestSucceeded === true,
        generated: postActionRefresh.generated === true,
        generatedOrderCount: postActionRefresh.generatedOrderCount ?? 0,
        decision: postActionRefresh.reason || null,
        requestStartedAtMs: postActionRefresh.requestStartedAtMs ?? null,
        responseAtMs: postActionRefresh.responseAtMs ?? null,
        newOrderNpcIds: postActionRefresh.newOrderNpcIds || [],
        duplicateOrderNpcIds: postActionRefresh.duplicateOrderNpcIds || [],
        dedupeResult: postActionRefresh.dedupeResult || null,
        queue: getCustomerOrderQueueSnapshot(
          reassessmentStatus,
          filterCustomerOrderRejectCooldownActions(
            getAutoSubmitCustomerOrderActions(reassessmentStatus),
            rejectFailureCooldowns,
            getCustomerOrderTimeContext(next, options).nowMs,
          ).actions,
        ),
        customerOrderScheduler: customerOrderScheduler.snapshot(),
      }));
      if (postActionRefresh.generated) {
        console.log(JSON.stringify({
          step: "customerOrderGenerationAfterFinalization",
          cycle,
          npcId: action.npcId,
          finalizationType: isRejectAction ? "reject" : "finish",
          generatedOrderCount: postActionRefresh.generatedOrderCount,
          generationAtMs: postActionRefresh.generationAtMs,
          customerOrderScheduler: customerOrderScheduler.snapshot(),
        }));
      }
      orderStatus = logOrderStatusParsed(next, {
        cycle,
        mode: process.env.ACTION || "once",
        phase: "customerAfterFinalizationGenerationCheck",
        customerStep: stepIndex,
        lastCustomerAction: handledAction,
        teamOrderCapability: teamOrderRuntime?.capability(next),
        customerOrderFlowerCurrencyHistory,
        ...customerOrderRewardReleaseContext,
        ...customerOrderStatusConfig,
        flowerNames,
        ...orderTimeOptions,
      }, state);
    }
  }

  console.log(JSON.stringify({
    step: "customerOrderActionLimitReached",
    cycle,
    maxSteps,
    actionCount: handledActions.length,
  }));
  return { syncValue: next, actionCount: handledActions.length, actions: handledActions, orderStatus };
}
