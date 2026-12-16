// 每日任务领取线：进面板 → 领已完成任务奖励 + 顶部分数宝箱，带进入重试与失败冷却。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（DI-2 批），逻辑零改动。
// ⚠️ 本模块不含模块级可变状态：进入重试时间戳与失败冷却表都由调用方通过 state 参数注入
//    （见 docs/specs/2026-12-09-dryrun-state-di/spec.md）。state 不给默认值，漏传当场 TypeError。
//    两者必须放在同一份状态里：进入失败会写失败冷却，冷却又会抑制下一轮进入，单独搬走任一半都会拆散判定。

import {
  getAutoSubmitDailyTaskActions,
  getDailyTaskEnterAction,
  summarizeDailyTaskStatus,
} from "./daily-task-state.mjs";
import { runActionLoop } from "./action-executor.mjs";
import {
  DAILY_TASK_ENTER_RETRY_MS,
  DAILY_TASK_FAILURE_COOLDOWN_MS,
} from "./automation-settings-defaults.mjs";
import {
  isExperienceActionBlockedError,
  isExperienceGuardError,
  isSessionExpiredError,
  isWsRequestTimeoutError,
} from "./automation-errors.mjs";
import { refreshLazySync } from "./automation-sync-refresh.mjs";
import { requestSync } from "./game-protocol-gateway.mjs";
import { mergeGameSync as mergeLandSync } from "./garden-state.mjs";

export async function autoHandleDailyTasks(ws, gsToken, syncValue, cycle = null, options = {}, state) {
  const { dailyTaskFailureUntil } = state;
  const empty = {
    syncValue,
    entered: false,
    receivedCount: 0,
    boxReceivedCount: 0,
    receivedActions: [],
    boxActions: [],
    failedActions: [],
    dailyTaskStatus: null,
  };
  if (process.env.AUTO_DAILY_TASKS === "0") {
    console.log(JSON.stringify({ step: "dailyTaskSkip", reason: "disabled" }));
    return empty;
  }

  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  let next = syncValue;
  let status = summarizeDailyTaskStatus(next, { nowMs });
  let entered = false;

  const enterAction = getDailyTaskEnterAction(status);
  if (enterAction) {
    const now = Date.now();
    if (now - state.dailyTaskEnterAttemptAtMs < DAILY_TASK_ENTER_RETRY_MS) {
      console.log(JSON.stringify({
        step: "dailyTaskEnterSkip",
        cycle,
        reason: "cooldown",
        refreshReason: enterAction.reason,
        cooldownMs: DAILY_TASK_ENTER_RETRY_MS,
      }));
    } else {
      state.dailyTaskEnterAttemptAtMs = now;
      try {
        const rsp = await requestSync(
          ws,
          gsToken,
          enterAction.iface,
          enterAction.args || {},
          `${enterAction.iface} failed`,
        );
        next = mergeLandSync(next, rsp.value);
        entered = true;
        console.log(JSON.stringify({
          step: "dailyTaskEntered",
          cycle,
          iface: enterAction.iface,
          reason: enterAction.reason,
          dsName: rsp.dsName,
          err: null,
        }));
        next = await refreshLazySync(ws, gsToken, next, "dailyTaskLazySyncAfterEnter");
        status = summarizeDailyTaskStatus(next, { nowMs });
      } catch (err) {
        if (isSessionExpiredError(err) || isWsRequestTimeoutError(err) || isExperienceGuardError(err)) throw err;
        console.log(JSON.stringify({
          step: "dailyTaskEnterFailed",
          cycle,
          iface: enterAction.iface,
          message: err.message,
        }));
      }
    }
  }

  const maxSteps = Math.max(1, Number(process.env.DAILY_TASK_MAX_ACTIONS_PER_CYCLE || 12));
  const receivedActions = [];
  const boxActions = [];
  const failedActions = [];
  const attempted = new Set();
  // 动作去重键：同一个「口 + 参数」本轮只试一次（失败冷却按同一把钥匙记）。
  const actionKeyOf = (action) => `${action.iface}#${JSON.stringify(action.args || {})}`;

  // 动态循环：领一个要 lazySync 重算账本（任务进度、分数都会变），所以每步现算下一个动作。
  const loop = await runActionLoop({
    maxSteps,
    nextAction: () => {
      const nowLimit = Date.now();
      const pending = getAutoSubmitDailyTaskActions(status).filter((action) => {
        const key = actionKeyOf(action);
        if (attempted.has(key)) return false;
        const blockedUntil = dailyTaskFailureUntil.get(key);
        return !(blockedUntil && blockedUntil > nowLimit);
      });
      const action = pending[0];
      if (!action) return null;
      attempted.add(actionKeyOf(action));
      return action;
    },
    request: (iface, args, message) => requestSync(ws, gsToken, iface, args, message),
    sync: next,
    mergeSync: mergeLandSync,
    ledger: state.actionLedger,
    ledgerContext: { cycle, feature: "dailyTask" },
    cooldownMap: dailyTaskFailureUntil,
    cooldownMs: DAILY_TASK_FAILURE_COOLDOWN_MS,
    cooldownKey: (action) => actionKeyOf(action),
    shouldRethrow: (err) => isSessionExpiredError(err)
      || isWsRequestTimeoutError(err)
      || isExperienceGuardError(err),
    // 经验被拦只中断本轮，不记冷却（不是这个动作坏了）。
    isStopError: (err) => isExperienceActionBlockedError(err),
    onPlan: (action, stepIndex) => console.log(JSON.stringify({
      step: "dailyTaskActionPlan",
      cycle,
      dailyTaskStep: stepIndex,
      kind: action.kind,
      iface: action.iface,
      args: action.args || {},
      taskId: action.taskId ?? null,
      desc: action.desc ?? null,
      progressText: action.progressText ?? null,
      boxIdx: action.boxIdx ?? null,
      boxTarget: action.target ?? null,
      score: status.score,
      reason: action.reason,
    })),
    onSuccess: async (action, outcome, stepIndex, mergedSync) => {
      if (action.kind === "dailyTaskBox") boxActions.push(action);
      else receivedActions.push(action);
      console.log(JSON.stringify({
        step: action.kind === "dailyTaskBox" ? "dailyTaskBoxReceived" : "dailyTaskReceived",
        cycle,
        dailyTaskStep: stepIndex,
        iface: action.iface,
        args: action.args || {},
        taskId: action.taskId ?? null,
        boxIdx: action.boxIdx ?? null,
        dsName: outcome.result?.dsName,
        err: null,
      }));
      // 领完补一次 lazySync，任务进度与分数可能同时变，后续动作要按新账本算。
      const refreshed = await refreshLazySync(ws, gsToken, mergedSync, "dailyTaskLazySyncAfterAction");
      status = summarizeDailyTaskStatus(refreshed, { nowMs });
      return refreshed;
    },
    failedEntry: (action, error) => {
      const entry = { ...action, message: error.message };
      failedActions.push(entry);
      return entry;
    },
    onFailure: (action, error, stepIndex) => console.log(JSON.stringify({
      step: "dailyTaskActionFailed",
      cycle,
      dailyTaskStep: stepIndex,
      iface: action.iface,
      args: action.args || {},
      cooldownMs: DAILY_TASK_FAILURE_COOLDOWN_MS,
      message: error.message,
    })),
  });
  next = loop.syncValue;

  if (!entered && !receivedActions.length && !boxActions.length && !failedActions.length) {
    console.log(JSON.stringify({
      step: "dailyTaskStatus",
      cycle,
      status: status.status,
      statusText: status.statusText,
      score: status.score,
      boxText: status.boxText,
      taskCount: status.tasks?.length ?? 0,
      readyTaskCount: status.readyTaskCount,
      reasonText: status.reasonText,
    }));
  }

  return {
    syncValue: next,
    entered,
    receivedCount: receivedActions.length,
    boxReceivedCount: boxActions.length,
    receivedActions,
    boxActions,
    failedActions,
    dailyTaskStatus: status,
  };
}
