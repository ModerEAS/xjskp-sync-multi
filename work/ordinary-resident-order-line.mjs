// 普通居民订单线：判定可提交的普通订单、提交、失败冷却与状态刷新。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（DI-4a 批），逻辑零改动。
// ⚠️ 本模块不含模块级可变状态，但**要用到 state**：它调用的 logOrderStatusParsed 需要同一份
//    runHistory（见 docs/specs/2026-12-09-dryrun-state-di/spec.md）。state 不给默认值，漏传当场 TypeError。

import {
  isExperienceActionBlockedError,
  isExperienceGuardError,
  isSessionExpiredError,
  isWsRequestTimeoutError,
} from "./automation-errors.mjs";
import {
  ordinaryResidentOrderAuthorityIdentity,
  requestResidentOrderAction,
} from "./automation-order-authority.mjs";
import {
  getCyclicNoteOrdinaryResidentAutoSubmitSetting,
  getOrdinaryResidentAutoSubmitSetting,
  getResidentOrderDailyTarget,
} from "./automation-settings-readers.mjs";
import { refreshLazySync } from "./automation-sync-refresh.mjs";
import { resolveResourceActionTime } from "./garden-action-time.mjs";
import { refreshSpecialOrdersWhenRequired } from "./garden-special-order-refresh.mjs";
import { mergeGameSync as mergeLandSync } from "./garden-state.mjs";
import { handleTeamOrderCheckpoint } from "./garden-team-order-runtime.mjs";
import { summarizeMainTaskStatus } from "./main-task-state.mjs";
import {
  getAutoSubmitOrderActions,
  loadOrderFlowerConfig,
  markOrdinaryResidentOrderRefill,
  summarizeOrderFlowerStatus,
} from "./order-state.mjs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";
import { loadFlowerNameMap } from "./status-format.mjs";
import { logOrderStatusParsed } from "./order-status-log.mjs";

export function getOrdinaryResidentPreflightActions(
  orderStatus,
  mainTaskStatus,
  teamOrderCapability,
  autoSubmitSetting,
  nowMs = Date.now(),
) {
  return getAutoSubmitOrderActions(orderStatus, {
    mainTaskStatus,
    teamOrderCapability,
    autoSubmitEnabled: autoSubmitSetting?.ordinaryAutoSubmitEnabled === true,
    bypassSpecialOrderDailyLimit:
      autoSubmitSetting?.bypassSpecialOrderDailyLimit === true,
  }).filter((action) => action.kind === "ordinary").map((action) => {
    const order = orderStatus?.ordinary?.orders?.find(
      (candidate) => Number(candidate.boxId) === Number(action.boxId),
    );
    const identity = ordinaryResidentOrderAuthorityIdentity(order);
    return {
      ...action,
      ordinaryOrderExpectation: identity ? {
        boxId: Number(action.boxId),
        identity,
        nowMs,
      } : null,
    };
  }).filter((action) => action.ordinaryOrderExpectation != null);
}

export function getOrdinaryResidentOrderGateReason(orderStatus, actions, autoSubmitSetting) {
  if (autoSubmitSetting?.ordinaryAutoSubmitEnabled !== true) return "ordinary-auto-submit-disabled";
  if (orderStatus?.residentBoard?.dailyTarget?.reached === true) return "resident-order-daily-target-reached";
  if (actions.length > 0) return "ordinary-order-ready";
  if (orderStatus?.residentBoard?.pauseSpecialOrders) return "resident-board-team-trigger-protection";
  if ((orderStatus?.ordinary?.readyCount || 0) > 0) return "ordinary-order-conditions-blocked";
  return "ordinary-no-ready-order";
}

export async function autoSubmitOrdinaryResidentOrders(
  ws,
  gsToken,
  syncValue,
  cycle = null,
  teamOrderRuntime = null,
  recordCycleError = null,
  options = {},
  state,
) {
  const flowerNames = options.flowerNames || loadFlowerNameMap();
  const residentOrderDailyTarget = Number.isFinite(options.residentOrderDailyTarget)
    ? options.residentOrderDailyTarget
    : getResidentOrderDailyTarget();
  const autoSubmitSetting = options.cyclicNoteTargetOnly
    ? getCyclicNoteOrdinaryResidentAutoSubmitSetting()
    : getOrdinaryResidentAutoSubmitSetting();
  const initialActionTime = resolveResourceActionTime(syncValue, options);
  let next = syncValue;
  let mainTaskStatus = summarizeMainTaskStatus(next);
  const mainTaskStatusBefore = mainTaskStatus;
  if (autoSubmitSetting.ordinaryAutoSubmitEnabled !== true) {
    console.log(JSON.stringify({
      step: "ordinaryResidentOrderSubmitSkip",
      reason: autoSubmitSetting.reason || "ordinary-auto-submit-disabled",
      taskId: mainTaskStatus.taskId,
      taskType: mainTaskStatus.taskType,
      status: mainTaskStatus.status,
      progressText: mainTaskStatus.progressText,
      gateReason: "ordinary-auto-submit-disabled",
    }));
    return {
      syncValue: next,
      submittedCount: 0,
      submittedActions: [],
      failedActions: [],
      autoSubmitEnabled: false,
      ordinaryAutoSubmitEnabled: false,
      levelUpAutoSubmitEnabled: autoSubmitSetting.levelUpEnabled,
      mainTaskStatusBefore,
      mainTaskStatusAfter: mainTaskStatus,
      orderStatus: summarizeOrderFlowerStatus(next, {
        nameMap: flowerNames,
        nowMs: initialActionTime.nowMs,
        residentOrderDailyTarget,
      }),
    };
  }

  next = await refreshSpecialOrdersWhenRequired(
    ws,
    gsToken,
    next,
    "ordinaryResidentOrderRefreshBeforeSubmit",
    options,
  );
  const actionTime = resolveResourceActionTime(next, options);
  const orderTimeOptions = { nowMs: actionTime.nowMs, residentOrderDailyTarget };
  let teamOrderCapability = teamOrderRuntime?.capability(next) || {
    ready: false,
    teamOrderTriggerProtectionEnabled: true,
  };
  let orderStatus = logOrderStatusParsed(next, {
    cycle,
    mode: process.env.ACTION || "once",
    phase: "ordinaryResidentBeforeSubmit",
    teamOrderCapability,
    flowerNames,
    ...orderTimeOptions,
  }, state);
  mainTaskStatus = summarizeMainTaskStatus(next);
  const submittedActions = [];
  const failedActions = [];
  const maxSteps = Math.max(1, Number(process.env.ORDINARY_RESIDENT_ORDER_MAX_STEPS_PER_CYCLE || 20));

  for (let stepIndex = 1; stepIndex <= maxSteps; stepIndex++) {
    teamOrderCapability = teamOrderRuntime?.capability(next) || {
      ready: false,
      teamOrderTriggerProtectionEnabled: true,
    };
    orderStatus = summarizeOrderFlowerStatus(next, {
      nameMap: flowerNames,
      teamOrderCapability,
      ...orderTimeOptions,
    });
    const actions = getOrdinaryResidentPreflightActions(
      orderStatus,
      mainTaskStatus,
      teamOrderCapability,
      autoSubmitSetting,
      orderTimeOptions.nowMs,
    );
    console.log(JSON.stringify({
      step: "ordinaryResidentOrderSubmitPlan",
      cycle,
      ordinaryResidentStep: stepIndex,
      rule: autoSubmitSetting.singleSampleValidationEnabled
        ? "single-sample validation: one auto-loop cycle, one ordinary resident step, special/customer/palace/main-task/team and other configured handlers disabled; special daily-limit automation gate is explicitly bypassed"
        : "when the ordinary resident order auto-submit switch is enabled, submit ready non-video orders independent of main-task type, progress, and receive status; satin/decorate daily limits must both be reached",
      gateReason: getOrdinaryResidentOrderGateReason(orderStatus, actions, autoSubmitSetting),
      ordinaryAutoSubmitEnabled: autoSubmitSetting.ordinaryAutoSubmitEnabled,
      levelUpAutoSubmitEnabled: autoSubmitSetting.levelUpEnabled,
      singleSampleValidationEnabled:
        autoSubmitSetting.singleSampleValidationEnabled === true,
      specialDailyLimitBypassed:
        autoSubmitSetting.bypassSpecialOrderDailyLimit === true,
      mainTask: {
        taskId: mainTaskStatus.taskId,
        taskType: mainTaskStatus.taskType,
        status: mainTaskStatus.status,
        progressText: mainTaskStatus.progressText,
        remainingValue: mainTaskStatus.remainingValue,
        canProgressResidentOrderMainTask: mainTaskStatus.canProgressResidentOrderMainTask,
        canProgressLevelUpMainTask: mainTaskStatus.canProgressLevelUpMainTask,
        canSubmitOrdinaryResidentOrderForMainTask: mainTaskStatus.canSubmitOrdinaryResidentOrderForMainTask,
        legacyMainTaskOrderGateReason: mainTaskStatus.ordinaryResidentOrderGateReason,
      },
      satinDailyLimitReached: orderStatus.satin?.dailyLimitReached ?? false,
      decorateDailyLimitReached: orderStatus.decorate?.dailyLimitReached ?? false,
      readyOrdinaryCount: orderStatus.ordinary?.readyCount ?? 0,
      actions,
    }, null, 2));

    if (!actions.length) break;
    const action = actions[0];
    let residentOrderRequestSucceeded = false;
    try {
      const rsp = await requestResidentOrderAction(
        ws,
        gsToken,
        action,
        `${action.iface} failed`,
      );
      residentOrderRequestSucceeded = true;
      next = mergeLandSync(next, rsp.value);
      const orderFlowerConfig = loadOrderFlowerConfig(
        process.env.STATIC_CONFIG_PATH || getDefaultStaticConfigPath(),
      );
      next = markOrdinaryResidentOrderRefill(next, action.boxId, {
        ...orderTimeOptions,
        cooldownSeconds: orderFlowerConfig.orderCdSeconds,
      });
      const checkpoint = await handleTeamOrderCheckpoint(ws, gsToken, next, {
        cycle,
        trigger: "ordinary-resident-order-submitted",
        sourceKind: action.kind,
        teamOrderRuntime,
        recordCycleError,
        flowerNames,
      });
      next = checkpoint.syncValue;
      submittedActions.push(action);
      console.log(JSON.stringify({
        step: "ordinaryResidentOrderSubmitted",
        cycle,
        ordinaryResidentStep: stepIndex,
        iface: action.iface,
        args: action.args || {},
        boxId: action.boxId,
        taskId: action.taskId,
        reason: action.reason,
        gateReason: getOrdinaryResidentOrderGateReason(orderStatus, actions, autoSubmitSetting),
        dsName: rsp.dsName,
        err: null,
      }));
      next = await refreshLazySync(ws, gsToken, next, "ordinaryResidentOrderLazySyncAfterSubmit");
      teamOrderCapability = teamOrderRuntime?.capability(next) || {
        ready: false,
        teamOrderTriggerProtectionEnabled: true,
      };
      orderStatus = logOrderStatusParsed(next, {
        cycle,
        mode: process.env.ACTION || "once",
        phase: "ordinaryResidentAfterSubmit",
        ordinaryResidentStep: stepIndex,
        lastOrdinaryResidentAction: action,
        teamOrderCapability,
        flowerNames,
        ...orderTimeOptions,
      }, state);
      mainTaskStatus = summarizeMainTaskStatus(next);
    } catch (err) {
      if (!residentOrderRequestSucceeded) {
        teamOrderRuntime?.cancelTriggerReservation?.(
          action,
          "resident-order-request-failed",
        );
      }
      if (isSessionExpiredError(err) || isWsRequestTimeoutError(err) || isExperienceGuardError(err)) throw err;
      if (isExperienceActionBlockedError(err)) break;
      failedActions.push({ ...action, message: err.message });
      console.log(JSON.stringify({
        step: "ordinaryResidentOrderSubmitFailed",
        cycle,
        ordinaryResidentStep: stepIndex,
        iface: action.iface,
        boxId: action.boxId,
        message: err.message,
      }));
      break;
    }
  }

  if (submittedActions.length >= maxSteps) {
    console.log(JSON.stringify({
      step: "ordinaryResidentOrderSubmitLimitReached",
      cycle,
      maxSteps,
      submittedCount: submittedActions.length,
    }));
  }

  return {
    syncValue: next,
    submittedCount: submittedActions.length,
    submittedActions,
    failedActions,
    autoSubmitEnabled: autoSubmitSetting.ordinaryAutoSubmitEnabled === true,
    ordinaryAutoSubmitEnabled: autoSubmitSetting.ordinaryAutoSubmitEnabled === true,
    levelUpAutoSubmitEnabled: autoSubmitSetting.levelUpEnabled,
    orderStatus,
    mainTaskStatusBefore,
    mainTaskStatusAfter: mainTaskStatus,
  };
}
