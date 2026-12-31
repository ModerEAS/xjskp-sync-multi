// 宫廷订单线：刷新宫廷订单、标记完成、自动提交宫廷订单与主线任务。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（第三步第 11 批），逻辑零改动。
// ⚠️ 不含模块级可变状态（见 progress.md 第 3 批）。

import {
  isExperienceActionBlockedError,
  isExperienceGuardError,
  isSessionExpiredError,
  isWsRequestTimeoutError,
} from "./automation-errors.mjs";
import { refreshLazySync } from "./automation-sync-refresh.mjs";
import { requestSync } from "./game-protocol-gateway.mjs";
import { resolveResourceActionTime } from "./garden-action-time.mjs";
import {
  applyLocalItemDeltasForUnchanged,
  parseItemShortageError,
  setLocalItemCount,
} from "./garden-item-utils.mjs";
import { mergeGameSync as mergeLandSync } from "./garden-state.mjs";
import {
  getAutoSubmitMainTaskActions,
  summarizeMainTaskStatus,
} from "./main-task-state.mjs";
import {
  getAutoSubmitPalaceOrderActions,
  ORDER_PALACE_IFACES,
  summarizeOrderPalaceStatus,
} from "./order-state.mjs";
import { loadFlowerNameMap } from "./status-format.mjs";
import { buildDoubleGoldSkipLog } from "./double-gold-gate-log.mjs";

export async function refreshPalaceOrder(ws, gsToken, syncValue, label = "palaceOrderRefresh") {
  const rsp = await requestSync(ws, gsToken, ORDER_PALACE_IFACES.enter, {}, `${label} failed`);
  const next = mergeLandSync(syncValue, rsp.value);
  console.log(JSON.stringify({ step: label, iface: ORDER_PALACE_IFACES.enter, dsName: rsp.dsName, err: null }));
  return next;
}

export function markPalaceOrderFinished(syncValue) {
  if (!syncValue || typeof syncValue !== "object") return syncValue;
  let out = syncValue;

  if (syncValue.orderPalaceTot?.orderPalace) {
    out = {
      ...out,
      orderPalaceTot: {
        ...out.orderPalaceTot,
        orderPalace: {
          ...out.orderPalaceTot.orderPalace,
          isFinish: true,
        },
      },
    };
  }

  if (syncValue.orderPalace) {
    out = {
      ...out,
      orderPalace: {
        ...out.orderPalace,
        isFinish: true,
      },
    };
  }

  return out;
}

export async function autoSubmitPalaceOrders(ws, gsToken, syncValue, cycle = null, options = {}) {
  if (process.env.AUTO_SUBMIT_PALACE_ORDERS === "0") {
    console.log(JSON.stringify({ step: "palaceOrderSubmitSkip", reason: "disabled" }));
    return { syncValue, submittedCount: 0, submittedActions: [], failedActions: [] };
  }

  const flowerNames = options.flowerNames || loadFlowerNameMap();
  let next = await refreshPalaceOrder(ws, gsToken, syncValue, "palaceOrderRefreshBeforeSubmit");
  const actionTime = resolveResourceActionTime(next, options);
  const orderTimeOptions = { nowMs: actionTime.nowMs };
  // r128：默认只在双倍金币有效且余量至少 1 分钟时提交（用户明确要求）。
  // 旧的「凑齐花就交」仅在显式 PALACE_ORDER_REQUIRE_DOUBLE_GOLD=0 时保留为应急出口；未设/=1 都强制。
  const ignoreDoubleGold = process.env.PALACE_ORDER_REQUIRE_DOUBLE_GOLD === "0";
  let palaceStatus = summarizeOrderPalaceStatus(next, {
    nameMap: flowerNames,
    ignoreDoubleGold,
    ...orderTimeOptions,
  });
  const actions = getAutoSubmitPalaceOrderActions(palaceStatus);
  console.log(JSON.stringify({
    step: "palaceOrderSubmitPlan",
    cycle,
    rule: ignoreDoubleGold
      ? "submit palace order as soon as required flower stock is enough (double gold not required)"
      : "submit palace order only while double gold remaining is at least one minute and required flower stock is enough",
    ignoreDoubleGold,
    status: {
      exists: palaceStatus.exists,
      status: palaceStatus.status,
      statusText: palaceStatus.statusText,
      actionText: palaceStatus.actionText,
      flowerId: palaceStatus.flowerId,
      flowerLabel: palaceStatus.flowerLabel,
      have: palaceStatus.have,
      need: palaceStatus.need,
      missing: palaceStatus.missing,
      doubleGoldGate: palaceStatus.doubleGoldGate,
    },
    actions,
  }, null, 2));
  const doubleGoldSkip = buildDoubleGoldSkipLog("palace", {
    cycle,
    gate: palaceStatus.doubleGoldGate,
    skippedCount: palaceStatus.status === "waiting-double-gold" ? 1 : 0,
  });
  if (doubleGoldSkip) console.log(JSON.stringify(doubleGoldSkip));

  const submittedActions = [];
  const failedActions = [];
  for (const action of actions) {
    const beforeActionSync = next;
    const localDeltas = action.flowerId && action.need
      ? [{ itemId: action.flowerId, delta: -Number(action.need || 0) }]
      : [];
    try {
      const rsp = await requestSync(ws, gsToken, action.iface, action.args || {}, `${action.iface} failed`);
      next = mergeLandSync(next, rsp.value);
      next = applyLocalItemDeltasForUnchanged(beforeActionSync, next, localDeltas);
      next = markPalaceOrderFinished(next);
      submittedActions.push(action);
      console.log(JSON.stringify({
        step: "palaceOrderSubmitted",
        cycle,
        iface: action.iface,
        flowerId: action.flowerId,
        need: action.need,
        haveBefore: action.have,
        dsName: rsp.dsName,
        err: null,
      }));
      next = await refreshLazySync(ws, gsToken, next, "palaceOrderLazySyncAfterSubmit");
      const afterLazySyncPatch = applyLocalItemDeltasForUnchanged(beforeActionSync, next, localDeltas);
      if (afterLazySyncPatch !== next) {
        next = afterLazySyncPatch;
        console.log(JSON.stringify({
          step: "palaceOrderLocalDeltasPreservedAfterLazySync",
          cycle,
          flowerId: action.flowerId,
          need: action.need,
        }));
      }
      next = markPalaceOrderFinished(next);
      palaceStatus = summarizeOrderPalaceStatus(next, {
        nameMap: flowerNames,
        ignoreDoubleGold,
        ...orderTimeOptions,
      });
    } catch (err) {
      if (isSessionExpiredError(err) || isWsRequestTimeoutError(err) || isExperienceGuardError(err)) throw err;
      if (isExperienceActionBlockedError(err)) break;
      const shortage = parseItemShortageError(err);
      if (shortage) {
        next = setLocalItemCount(next, shortage.itemId, 0);
      }
      const failedAction = {
        ...action,
        error: err.message,
        ...(shortage ? { code: shortage.code, itemId: shortage.itemId } : {}),
      };
      failedActions.push(failedAction);
      console.log(JSON.stringify({
        step: "palaceOrderSubmitFailed",
        cycle,
        iface: action.iface,
        flowerId: action.flowerId,
        need: action.need,
        message: err.message,
        code: shortage?.code ?? null,
        itemId: shortage?.itemId ?? null,
        shortageRecovered: Boolean(shortage),
        err: shortage?.payload ?? null,
      }));
      palaceStatus = summarizeOrderPalaceStatus(next, {
        nameMap: flowerNames,
        ignoreDoubleGold,
        ...orderTimeOptions,
      });
    }
  }

  return {
    syncValue: next,
    submittedCount: submittedActions.length,
    submittedActions,
    failedActions,
    palaceStatus,
  };
}

export async function autoSubmitMainTasks(ws, gsToken, syncValue, cycle = null) {
  if (process.env.AUTO_SUBMIT_MAIN_TASKS === "0") {
    console.log(JSON.stringify({ step: "mainTaskSubmitSkip", reason: "disabled" }));
    return { syncValue, submittedCount: 0, submittedActions: [], failedActions: [] };
  }

  const maxSteps = Math.max(1, Number(process.env.MAIN_TASK_MAX_SUBMIT_PER_CYCLE || 10));
  let next = syncValue;
  const submittedActions = [];
  const failedActions = [];
  let mainTaskStatus = summarizeMainTaskStatus(next);

  for (let stepIndex = 1; stepIndex <= maxSteps; stepIndex++) {
    const actions = getAutoSubmitMainTaskActions(mainTaskStatus);
    console.log(JSON.stringify({
      step: "mainTaskActionPlan",
      cycle,
      mainTaskStep: stepIndex,
      status: mainTaskStatus.status,
      statusText: mainTaskStatus.statusText,
      taskId: mainTaskStatus.taskId,
      curValue: mainTaskStatus.curValue,
      targetValue: mainTaskStatus.targetValue,
      progressText: mainTaskStatus.progressText,
      sourcePath: mainTaskStatus.sourcePath,
      actions,
    }));
    if (!actions.length) break;

    const action = actions[0];
    try {
      const rsp = await requestSync(ws, gsToken, action.iface, action.args || {}, `${action.iface} failed`);
      next = mergeLandSync(next, rsp.value);
      submittedActions.push(action);
      console.log(JSON.stringify({
        step: "mainTaskSubmitDone",
        cycle,
        mainTaskStep: stepIndex,
        iface: action.iface,
        args: action.args || {},
        taskId: action.taskId,
        curValue: action.curValue,
        targetValue: action.targetValue,
        reason: action.reason,
        dsName: rsp.dsName,
        err: null,
      }));
      next = await refreshLazySync(ws, gsToken, next, "mainTaskLazySyncAfterSubmit");
      mainTaskStatus = summarizeMainTaskStatus(next);
    } catch (err) {
      if (isSessionExpiredError(err) || isWsRequestTimeoutError(err) || isExperienceGuardError(err)) throw err;
      if (isExperienceActionBlockedError(err)) break;
      failedActions.push({ ...action, message: err.message });
      console.log(JSON.stringify({
        step: "mainTaskSubmitFailed",
        cycle,
        mainTaskStep: stepIndex,
        iface: action.iface,
        taskId: action.taskId,
        message: err.message,
      }));
      break;
    }
  }

  return {
    syncValue: next,
    submittedCount: submittedActions.length,
    submittedActions,
    failedActions,
    mainTaskStatus,
  };
}
