import { toNumber, isPlainObject, loadTaskExtraConfig } from "./task-extra-config.mjs";
import { getTaskExtraProgress, buildWeekEntries, buildBoxEntries, toWeekAction, toBoxAction } from "./task-extra-progress.mjs";
export { TASK_EXTRA_IFACES, TASK_EXTRA_TABLES, DEFAULT_TASK_WEEK_PROGRESS_TYPE, getLocalWeekStartMs, isSameLocalWeek, describeTaskExtraItems, createTaskExtraConfig, loadTaskExtraConfig } from "./task-extra-config.mjs";
export { getTaskExtraProgress } from "./task-extra-progress.mjs";

export const DEFAULT_MAX_CLAIMS_PER_ROUND = 5;
export const TASK_EXTRA_FAILURE_COOLDOWN_MS = 10 * 60 * 1000;

/**
 * 两个开关**默认关闭（待实机验证）**：只有账号设置里显式 true 才开启。
 * 语义上这是「已经攒够、只是没点领取」的到达型奖励（不产生新收益、无支付/广告风险），
 * 但 gs.taskWeek.recv / gs.roadGrow.recvBox 两个接口**从未实机验证**
 * （返回体结构、幂等语义、跨周重置时机都只有客户端/配置证据）。
 * 按用户 2026-12-09 指令「没有测试完的不要进入生产环境」，默认必须关；
 * 9905 实机验证通过后再改回 !== false 并配合一次性迁移翻 true。
 */
export function resolveTaskExtraSettings(settings = {}) {
  return {
    claimTaskWeekReward: settings?.claimTaskWeekReward === true,
    claimRoadGrowBoxReward: settings?.claimRoadGrowBoxReward === true,
  };
}

export function createTaskExtraClaimTracker() {
  return { claimed: new Set(), cooldownUntil: new Map() };
}

function isActionBlocked(action, tracker, nowMs) {
  if (!tracker) return false;
  if (tracker.claimed?.has(action.key)) return true;
  const until = tracker.cooldownUntil?.get(action.key);
  return Number.isFinite(until) && until > nowMs;
}

function limitActions(actions, maxActions) {
  return maxActions != null && maxActions >= 0
    ? actions.slice(0, Math.floor(maxActions))
    : actions;
}

/**
 * 纯函数：算「本轮可领取清单」。
 * 顺序固定为「先周活跃任务、后成长之路宝箱」，两个阶段各自受 maxPerRound 限制。
 * 账本缺失/字段缺失 => unknown => 一律不领（fail-closed）。
 */
export function summarizeTaskExtraStatus(sync, options = {}) {
  const config = options.config || loadTaskExtraConfig(options.configPath);
  const settings = resolveTaskExtraSettings(options.settings);
  const nowMs = toNumber(options.nowMs, Date.now());
  const tracker = options.tracker || null;
  const maxPerRound = toNumber(options.maxPerRound, DEFAULT_MAX_CLAIMS_PER_ROUND);
  const progress = getTaskExtraProgress(sync, {
    nowMs,
    progressType: config.week.progressType,
  });
  const taskWeek = buildWeekEntries(config, progress, settings);
  const roadGrowBox = buildBoxEntries(config, progress, settings);
  const weekCandidates = taskWeek.filter((entry) => entry.claimable)
    .map((entry) => toWeekAction(entry))
    .filter((action) => !isActionBlocked(action, tracker, nowMs));
  const boxCandidates = roadGrowBox.filter((entry) => entry.claimable)
    .map((entry) => toBoxAction(entry))
    .filter((action) => !isActionBlocked(action, tracker, nowMs));
  const weekActions = limitActions(weekCandidates, maxPerRound);
  const boxActions = limitActions(boxCandidates, maxPerRound);
  const candidates = [...weekCandidates, ...boxCandidates];
  const actions = [...weekActions, ...boxActions];
  const weekReady = progress.week.known && progress.week.activityKnown;
  const boxReady = progress.roadGrow.known
    && progress.roadGrow.scoreKnown && progress.roadGrow.recordKnown;
  const bothDisabled = !settings.claimTaskWeekReward && !settings.claimRoadGrowBoxReward;
  let status = "idle";
  let statusText = "暂无可领取的周活跃或成长之路宝箱";
  if (!config.available) {
    status = "unavailable";
    statusText = "缺少周活跃任务或成长之路宝箱配置";
  } else if (bothDisabled) {
    status = "disabled";
    statusText = "周活跃任务与成长之路宝箱领取已关闭（默认关闭，待实机验证）";
  } else if (!weekReady && !boxReady) {
    status = "unknown";
    statusText = "任务账本未知，保守不领";
  } else if (actions.length) {
    status = "ready";
    statusText = "可领取 " + actions.length + " 项";
  }
  return {
    configAvailable: config.available,
    configSourcePath: config.sourcePath,
    progressType: config.week.progressType,
    settings,
    taskWeek,
    roadGrowBox,
    candidates,
    actions,
    weekActions,
    boxActions,
    weekCandidateCount: weekCandidates.length,
    boxCandidateCount: boxCandidates.length,
    candidateCount: candidates.length,
    pendingCount: actions.length,
    weekProgressKnown: progress.week.known,
    weekActivityKnown: progress.week.activityKnown,
    weekResetByWeek: progress.week.resetByWeek,
    weekActivity: progress.week.activity,
    boxProgressKnown: progress.roadGrow.known,
    boxScoreKnown: progress.roadGrow.scoreKnown,
    boxRecordKnown: progress.roadGrow.recordKnown,
    boxScore: progress.roadGrow.score,
    status,
    statusText,
  };
}

/** 只发一次领取请求；失败返回 {ok:false,error}，不抛（与 video-reward / level-reward 一致）。 */
export async function claimTaskExtraAction({ action, request } = {}) {
  if (typeof request !== "function") throw new Error("request function is required");
  if (!action?.iface) throw new Error("task extra action iface is required");
  try {
    const result = await request(action.iface, action.args || {}, action.iface + " failed");
    return { ok: true, action, result, value: result?.value ?? null };
  } catch (error) {
    return { ok: false, action, error };
  }
}

function toActionLog(action, extra = {}) {
  return {
    kind: action.kind,
    iface: action.iface,
    args: action.args,
    items: action.itemsText,
    taskId: action.taskId ?? null,
    boxIdx: action.boxIdx ?? null,
    ...extra,
  };
}

async function executeTaskExtraActions(actions, state) {
  for (const action of actions) {
    const outcome = await claimTaskExtraAction({ action, request: state.request });
    if (outcome.ok) {
      state.claimed.push(action);
      state.tracker.claimed.add(action.key);
      state.tracker.cooldownUntil.delete(action.key);
      if (state.mergeSync && isPlainObject(outcome.value)) {
        state.sync = state.mergeSync(state.sync, outcome.value);
      }
      state.emit({
        step: "taskExtraClaim",
        cycle: state.cycle,
        ...toActionLog(action, { dsName: outcome.result?.dsName ?? null, err: null }),
      });
      continue;
    }
    if (state.shouldThrow && state.shouldThrow(outcome.error)) throw outcome.error;
    state.failed.push(action);
    state.tracker.cooldownUntil.set(action.key, state.nowMs + TASK_EXTRA_FAILURE_COOLDOWN_MS);
    state.emit({
      step: "taskExtraClaimFailed",
      cycle: state.cycle,
      ...toActionLog(action, {
        cooldownMs: TASK_EXTRA_FAILURE_COOLDOWN_MS,
        message: String(outcome.error?.message || outcome.error),
      }),
    });
  }
}

/**
 * 单轮领取：算计划 -> 领周活跃 -> 重新读账本算宝箱 -> 领宝箱。
 * request / log / mergeSync / tracker 全部注入，便于 dryrun 接线与单测复用同一实现。
 * shouldThrow 用于把「会话过期 / 请求超时」这类致命错误上抛给主循环，避免被当成普通失败吞掉。
 */
export async function runTaskExtraClaimRound(options = {}) {
  const emit = typeof options.log === "function" ? options.log : () => {};
  const nowMs = toNumber(options.nowMs, Date.now());
  const tracker = options.tracker || createTaskExtraClaimTracker();
  const syncValue = options.sync ?? null;
  const planOptions = {
    config: options.config,
    configPath: options.configPath,
    settings: options.settings,
    maxPerRound: options.maxPerRound,
    tracker,
    nowMs,
  };
  const status = summarizeTaskExtraStatus(syncValue, planOptions);
  const { claimTaskWeekReward, claimRoadGrowBoxReward } = status.settings;
  if (!claimTaskWeekReward && !claimRoadGrowBoxReward) {
    // 两个开关都关时必须**一个请求都不发**（含不订阅 sync / 不调 mergeSync），只留一行诊断日志。
    // 与 video-reward 的历史教训直接相关：状态文档显示「关」但代码照发请求。
    const disabledText = "周活跃任务与成长之路宝箱领取已关闭（默认关闭，待实机验证）";
    emit({
      step: "taskExtraPlan",
      cycle: options.cycle ?? null,
      status: "disabled",
      statusText: disabledText,
      weekProgressKnown: status.weekProgressKnown,
      boxProgressKnown: status.boxProgressKnown,
      candidateCount: 0,
      boxCandidateCount: 0,
      planCount: 0,
      claimTaskWeekReward: false,
      claimRoadGrowBoxReward: false,
      candidates: [],
    });
    return {
      status: {
        ...status,
        status: "disabled",
        statusText: disabledText,
        candidates: [],
        actions: [],
        weekActions: [],
        boxActions: [],
        pendingCount: 0,
      },
      syncValue,
      claimed: [],
      failed: [],
      claimedCount: 0,
      failedCount: 0,
      weekClaimedCount: 0,
      boxClaimedCount: 0,
      disabled: true,
    };
  }
  emit({
    step: "taskExtraPlan",
    cycle: options.cycle ?? null,
    status: status.status,
    statusText: status.statusText,
    weekProgressKnown: status.weekProgressKnown,
    weekActivityKnown: status.weekActivityKnown,
    weekResetByWeek: status.weekResetByWeek,
    weekActivity: status.weekActivity,
    boxProgressKnown: status.boxProgressKnown,
    boxScoreKnown: status.boxScoreKnown,
    boxRecordKnown: status.boxRecordKnown,
    boxScore: status.boxScore,
    candidateCount: status.candidateCount,
    boxCandidateCount: status.boxCandidateCount,
    planCount: status.pendingCount,
    claimTaskWeekReward,
    claimRoadGrowBoxReward,
    candidates: status.candidates.map((action) => ({
      ...toActionLog(action),
      reason: action.reason,
    })),
  });
  const state = {
    request: options.request,
    tracker,
    nowMs,
    cycle: options.cycle ?? null,
    emit,
    mergeSync: typeof options.mergeSync === "function" ? options.mergeSync : null,
    shouldThrow: typeof options.shouldThrow === "function" ? options.shouldThrow : null,
    sync: syncValue,
    claimed: [],
    failed: [],
  };
  // 第一阶段：周活跃任务（先领任务，后领宝箱 —— 任务奖励可能抬高成长积分）。
  await executeTaskExtraActions(status.weekActions, state);
  const weekClaimedCount = state.claimed.length;
  // 第二阶段：重新读账本（含刚合并的回包）后再算宝箱，保证「宝箱严格在任务之后」。
  const refreshed = summarizeTaskExtraStatus(state.sync, planOptions);
  emit({
    step: "taskExtraBoxPlan",
    cycle: state.cycle,
    boxProgressKnown: refreshed.boxProgressKnown,
    boxScoreKnown: refreshed.boxScoreKnown,
    boxRecordKnown: refreshed.boxRecordKnown,
    boxScore: refreshed.boxScore,
    boxCandidateCount: refreshed.boxCandidateCount,
    planCount: refreshed.boxActions.length,
  });
  await executeTaskExtraActions(refreshed.boxActions, state);
  return {
    status,
    syncValue: state.sync,
    claimed: state.claimed,
    failed: state.failed,
    claimedCount: state.claimed.length,
    failedCount: state.failed.length,
    weekClaimedCount,
    boxClaimedCount: state.claimed.length - weekClaimedCount,
    disabled: false,
  };
}
