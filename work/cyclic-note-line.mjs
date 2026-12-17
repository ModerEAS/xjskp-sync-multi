// 循环便签线：有开启「自然完成」时按权威记录领任务奖励，必要时派发一次自然任务路由。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（P2-① 批），逻辑零改动。
// ⚠️ 本模块不含模块级可变状态：runCyclicNoteTaskHandler 里两处下游调用（普通居民订单 / 顾客订单）
//    要收 automationState，由调用方通过 state 注入（见 docs/specs/2026-12-09-dryrun-state-di/spec.md）。
//    state 不给默认值，漏传当场 TypeError。
//
// 本批唯一的「改动面」：
//   · runCyclicNoteTaskHandler 末尾加 state 形参（尾参字面叫 state，自动纳入调用点实参断言）
//   · 它内部两处 automationState → state（向下透传给 autoSubmitOrdinaryResidentOrders / autoSubmitCustomerOrders）
//   · autoHandleCyclicNote 末尾加 state 形参，并在调用路由处理器时补一个 state 实参
//   · 函数体其余部分逐字未改。

import {
  isExperienceActionBlockedError,
  isExperienceGuardError,
  isSessionExpiredError,
  isWsRequestTimeoutError,
} from "./automation-errors.mjs";
import { summarizeCyclicNoteWithResourceActionTime } from "./automation-experience-guard-line.mjs";
import { getCyclicNoteNaturalCompletionSetting } from "./automation-settings-readers.mjs";
import { autoSubmitCustomerOrders } from "./customer-order-line.mjs";
import {
  getCyclicNoteNaturalRoutePolicy,
  planCyclicNoteNaturalCompletion,
} from "./cyclic-note-natural-completion.mjs";
import { CYCLIC_NOTE_IFACES } from "./cyclic-note-state.mjs";
import { requestSync } from "./game-protocol-gateway.mjs";
import {
  isSafePositiveCyclicNoteBatchId,
  refreshCyclicNoteStatus,
} from "./garden-cyclic-story-line.mjs";
import { autoHandleFlowerRack } from "./garden-flower-rack-line.mjs";
import {
  harvestMatureLands,
  plantEmptyLands,
  waterSeededLandGroup,
} from "./garden-land-plant-line.mjs";
import { autoHandlePearl } from "./garden-pearl-line.mjs";
import {
  getFirstSeededLandGroup,
  getPlantWaterRefillContext,
  planImmediatePlantFill,
} from "./garden-plant-context.mjs";
import { getAuthoritativeWaterDropCount } from "./garden-resource-status.mjs";
import { mergeGameSync as mergeLandSync } from "./garden-state.mjs";
import { autoSubmitOrdinaryResidentOrders } from "./ordinary-resident-order-line.mjs";

export async function runCyclicNoteTaskHandler(ws, gsToken, syncValue, cycle, target, route, options = {}, state) {  const selectedRoute = route || target?.route;
  const targetWithRoute = target?.route === selectedRoute ? target : { ...target, route: selectedRoute };
  const customHandler = options.cyclicNoteTaskHandlers?.[selectedRoute]
    || options.cyclicNoteTaskHandler;
  if (typeof customHandler === "function") {
    return customHandler({ ws, gsToken, syncValue, cycle, target: targetWithRoute, options });
  }

  const remainingProgress = target?.target - target?.current;
  if (!Number.isSafeInteger(remainingProgress) || remainingProgress <= 0) {
    return { syncValue, actionCount: 0, reason: "invalid-remaining-progress" };
  }
  const routePolicy = getCyclicNoteNaturalRoutePolicy(selectedRoute);
  const handlerOptions = {
    ...options,
    ...(routePolicy || {}),
    cyclicNoteTargetOnly: true,
  };

  if (selectedRoute === "resident-order") {
    return autoSubmitOrdinaryResidentOrders(ws, gsToken, syncValue, cycle, null, null, handlerOptions, state);
  }
  if (selectedRoute === "pearl-hire") {
    return autoHandlePearl(ws, gsToken, syncValue, cycle, handlerOptions);
  }
  if (selectedRoute === "plant") {
    const water = getPlantWaterRefillContext(syncValue);
    const authoritativeWater = getAuthoritativeWaterDropCount(water);
    if (authoritativeWater == null || authoritativeWater < 1) {
      return { syncValue, actionCount: 0, reason: "plant-target-blocked" };
    }
    const plan = planImmediatePlantFill(syncValue, {
      waterDropCount: authoritativeWater,
      maxPlantCount: 1,
    });
    const assignment = plan.assignments[0];
    if (!assignment) {
      return { syncValue, actionCount: 0, reason: "plant-target-blocked" };
    }
    return plantEmptyLands(
      ws,
      gsToken,
      syncValue,
      { emptyLandIds: [assignment.landId], plantFlower: { flowerId: assignment.flowerId } },
      { maxPlantCount: 1, preferSingle: true, noFallback: true },
    );
  }
  if (selectedRoute === "harvest") {
    // 实测记账（只透传 runtime，不改其它选项/时间口径）：花笺自然完成里的收获也逐次记账。
    return harvestMatureLands(
      ws,
      gsToken,
      syncValue,
      options.loopMeasurements ? { loopMeasurements: options.loopMeasurements } : {},
    );
  }
  if (selectedRoute === "water") {
    const seededGroup = getFirstSeededLandGroup(syncValue);
    if (!seededGroup) {
      return { syncValue, actionCount: 0, reason: "water-target-blocked" };
    }
    return waterSeededLandGroup(ws, gsToken, syncValue, seededGroup, {
      phase: "cyclicNoteNaturalWater",
    });
  }
  if (selectedRoute === "flower-rack-sell") {
    return autoHandleFlowerRack(ws, gsToken, syncValue, cycle, handlerOptions);
  }
  if (selectedRoute === "customer-order") {
    return autoSubmitCustomerOrders(ws, gsToken, syncValue, cycle, null, handlerOptions, state);
  }
  return { syncValue, actionCount: 0, reason: "unsupported-natural-route" };
}

export async function autoHandleCyclicNote(ws, gsToken, syncValue, cycle = null, options = {}, state) {
  const naturalCompletion = getCyclicNoteNaturalCompletionSetting();
  const emptyResult = (status, currentSyncValue = syncValue) => ({
    syncValue: currentSyncValue,
    actionCount: 0,
    receivedCount: 0,
    failedCount: 0,
    actions: [],
    failedActions: [],
    status,
  });
  const initialStatus = summarizeCyclicNoteWithResourceActionTime(syncValue, options);
  if (!naturalCompletion.enabled) {
    console.log(JSON.stringify({
      step: "cyclicNoteSkip",
      cycle,
      reason: naturalCompletion.reason,
      phase: initialStatus.phase,
      batchId: initialStatus.batchId,
      timeTrusted: initialStatus.timeTrusted,
    }));
    return emptyResult(initialStatus);
  }
  const missingAuthoritativeRecord = [
    "missing-authoritative-task-record",
    "missing-authoritative-task-progress",
    "missing-authoritative-task-recv-map",
  ].includes(initialStatus.snapshotError);
  const canEnterToReadAuthoritativeRecord = missingAuthoritativeRecord
    && initialStatus.active === true
    && initialStatus.timeTrusted === true
    && isSafePositiveCyclicNoteBatchId(initialStatus.batchId);

  if (
    !initialStatus.exists
    || !initialStatus.active
    || initialStatus.timeTrusted !== true
    || !isSafePositiveCyclicNoteBatchId(initialStatus.batchId)
    || (initialStatus.executionSafe !== true && !canEnterToReadAuthoritativeRecord)
  ) {
    console.log(JSON.stringify({
      step: "cyclicNoteSkip",
      cycle,
      reason: initialStatus.snapshotError || initialStatus.reason || "cyclic-note-not-ready",
      reasonText: initialStatus.reasonText,
      phase: initialStatus.phase,
      batchId: initialStatus.batchId,
      timeTrusted: initialStatus.timeTrusted,
    }));
    return emptyResult(initialStatus);
  }

  let refreshed = await refreshCyclicNoteStatus(
    ws,
    gsToken,
    syncValue,
    initialStatus.batchId,
    cycle,
    "cyclicNoteStatusRefresh",
    options,
  );
  let next = refreshed.syncValue;
  let status = refreshed.status;
  if (refreshed.skipped) return emptyResult(status, next);

  const plan = planCyclicNoteNaturalCompletion(status, {
    onlyHighestRewardTask: naturalCompletion.onlyHighestRewardTask,
  });
  const plannedReceives = plan.kind === "receive" ? plan.receives : [];
  const actions = plannedReceives;
  const sentActions = [];
  const sentReceiveKeys = new Set();
  const receivedActions = [];
  const failedActions = [];

  console.log(JSON.stringify({
    step: "cyclicNoteActionPlan",
    cycle,
    batchId: status.batchId,
    actionCount: actions.length,
    taskIds: actions.map((action) => action.taskId),
    naturalCompletion,
    naturalPlan: {
      kind: plan.kind,
      reason: plan.reason,
      route: plan.route,
      targetTaskId: plan.target?.taskId ?? null,
      targetSlotIndex: plan.target?.slotIndex ?? null,
      targetTaskIds: plan.targets?.map((target) => target.taskId) || [],
      receiveTaskIds: plannedReceives.map((action) => action.taskId),
    },
  }));

  for (const action of actions) {
    const receiveKey = `${action.batchId}:${action.taskId}`;
    if (sentReceiveKeys.has(receiveKey)) continue;
    sentReceiveKeys.add(receiveKey);
    sentActions.push(action);
    try {
      const rsp = await requestSync(
        ws,
        gsToken,
        CYCLIC_NOTE_IFACES.recvTaskRwd,
        { batchId: action.batchId, taskId: action.taskId },
        "Cyclic note task reward failed",
      );
      next = rsp.value ? mergeLandSync(next, rsp.value) : next;
      console.log(JSON.stringify({
        step: "cyclicNoteRecvTaskRwdSent",
        cycle,
        batchId: action.batchId,
        taskId: action.taskId,
        slotIndex: action.slotIndex,
        iface: CYCLIC_NOTE_IFACES.recvTaskRwd,
        dsName: rsp.dsName,
        err: null,
      }));
      refreshed = await refreshCyclicNoteStatus(
        ws,
        gsToken,
        next,
        action.batchId,
        cycle,
        "cyclicNoteEnterAfterReceive",
        options,
      );
      next = refreshed.syncValue;
      status = refreshed.status;
      const receiptConfirmed = status.taskSlots.some((slot) => (
        Number(slot.taskId) === Number(action.taskId) && slot.received === true
      ));
      if (!receiptConfirmed) {
        failedActions.push({
          ...action,
          iface: CYCLIC_NOTE_IFACES.recvTaskRwd,
          reason: "recv-task-rwd-unconfirmed",
          message: "authoritative-enter-did-not-confirm-recv-map",
        });
        console.log(JSON.stringify({
          step: "cyclicNoteRecvTaskRwdUnconfirmed",
          cycle,
          batchId: action.batchId,
          taskId: action.taskId,
          slotIndex: action.slotIndex,
          iface: CYCLIC_NOTE_IFACES.recvTaskRwd,
          reason: "authoritative-enter-did-not-confirm-recv-map",
        }));
        break;
      }
      receivedActions.push(action);
      console.log(JSON.stringify({
        step: "cyclicNoteRecvTaskRwdDone",
        cycle,
        batchId: action.batchId,
        taskId: action.taskId,
        slotIndex: action.slotIndex,
        iface: CYCLIC_NOTE_IFACES.recvTaskRwd,
        err: null,
      }));
    } catch (err) {
      if (isSessionExpiredError(err) || isWsRequestTimeoutError(err) || isExperienceGuardError(err)) throw err;
      if (isExperienceActionBlockedError(err)) break;
      failedActions.push({
        ...action,
        iface: CYCLIC_NOTE_IFACES.recvTaskRwd,
        reason: "recv-task-rwd-failed",
        message: err.message,
      });
      console.log(JSON.stringify({
        step: "cyclicNoteRecvTaskRwdFailed",
        cycle,
        batchId: action.batchId,
        taskId: action.taskId,
        slotIndex: action.slotIndex,
        iface: CYCLIC_NOTE_IFACES.recvTaskRwd,
        reason: "recv-task-rwd-failed",
        message: err.message,
      }));
      break;
    }
  }

  if (sentActions.length) {
    return {
      ...emptyResult(status),
      syncValue: next,
      actionCount: sentActions.length,
      receivedCount: receivedActions.length,
      actions: receivedActions,
      failedCount: failedActions.length,
      failedActions,
    };
  }

  if (plan.kind === "action") {
    let result = null;
    for (const target of plan.targets || [plan.target]) {
      if (!target) continue;
      result = await runCyclicNoteTaskHandler(
        ws,
        gsToken,
        next,
        cycle,
        target,
        target.route,
        options,
        state,
      );
      next = result?.syncValue || next;
      const actionCount = Number(
        result?.actionCount
        || result?.submittedCount
        || result?.hireCount
        || result?.plantedCount
        || result?.harvestedCount
        || result?.wateredCount
        || result?.shelvedCount
        || 0,
      );
      if (actionCount > 0 || result?.failedActions?.length) break;
    }
    refreshed = await refreshCyclicNoteStatus(
      ws,
      gsToken,
      next,
      status.batchId,
      cycle,
      "cyclicNoteEnterAfterNaturalAction",
      options,
    );
    next = refreshed.syncValue;
    status = refreshed.status;
    return {
      ...emptyResult(status),
      syncValue: next,
      actionCount: Number(result?.actionCount || result?.submittedCount || result?.hireCount || result?.plantedCount || result?.harvestedCount || result?.wateredCount || result?.shelvedCount || 0),
      actions: result?.actions || result?.submittedActions || [],
      failedCount: result?.failedActions?.length || 0,
      failedActions: result?.failedActions || [],
    };
  }

  return emptyResult(status, next);
}
