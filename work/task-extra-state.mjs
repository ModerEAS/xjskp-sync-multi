import { createActionTracker, runActions } from "./action-executor.mjs";
import { toNumber, isPlainObject, loadTaskExtraConfig, getLocalWeekStartMs } from "./task-extra-config.mjs";
import { getTaskExtraProgress, buildWeekEntries, buildBoxEntries, toWeekAction, toBoxAction } from "./task-extra-progress.mjs";
import { hashClaimTerminalKey } from "./claim-terminal-ledger.mjs";
export { TASK_EXTRA_IFACES, TASK_EXTRA_TABLES, DEFAULT_TASK_WEEK_PROGRESS_TYPE, getLocalWeekStartMs, isSameLocalWeek, describeTaskExtraItems, createTaskExtraConfig, loadTaskExtraConfig } from "./task-extra-config.mjs";
export { getTaskExtraProgress } from "./task-extra-progress.mjs";

export const DEFAULT_MAX_CLAIMS_PER_ROUND = 5;
export const TASK_EXTRA_FAILURE_COOLDOWN_MS = 10 * 60 * 1000;
export const TASK_WEEK_TERMINAL_LEDGER_DIR = "task-week-terminal-claims";
const TASK_MISSION_ALREADY_CLAIMED_PATTERN = /taskMission_\d+\s*已领取/;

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
  return { ...createActionTracker(), terminalHashes: new Set() };
}

function collectTaskWeekErrorText(error) {
  const parts = [];
  if (typeof error?.message === "string") parts.push(error.message);
  if (typeof error?.errMsg === "string") parts.push(error.errMsg);
  else if (error?.errMsg && typeof error.errMsg === "object") {
    try { parts.push(JSON.stringify(error.errMsg)); } catch {}
  }
  return parts.join("\n");
}

// 只认服务器明确的周任务已领取终态（taskMission_<n>已领取）；网络/未知/泛化失败一律不算。
export function isTaskWeekAlreadyClaimedError(error) {
  return TASK_MISSION_ALREADY_CLAIMED_PATTERN.test(collectTaskWeekErrorText(error));
}

// 周任务终态按「本地周起点」分代：跨周后旧哈希自然失效，不会把同一档位永久静音。
export function taskWeekTerminalRawKey(action, nowMs = Date.now()) {
  if (!action || action.kind !== "taskWeek") return null;
  const taskId = action.taskId ?? action.args?.id;
  if (taskId == null || !Number.isFinite(Number(taskId))) return null;
  return `taskWeek:${Number(taskId)}@${getLocalWeekStartMs(nowMs)}`;
}

export function taskWeekTerminalHash(action, nowMs = Date.now()) {
  const rawKey = taskWeekTerminalRawKey(action, nowMs);
  return rawKey ? hashClaimTerminalKey(rawKey) : null;
}

function rememberTerminalHash(tracker, hash) {
  if (!tracker || !hash) return;
  if (!(tracker.terminalHashes instanceof Set)) tracker.terminalHashes = new Set();
  tracker.terminalHashes.add(hash);
}

function isActionBlocked(action, tracker, nowMs, terminalStore = null) {
  if (!tracker) return false;
  if (tracker.claimed?.has(action.key)) return true;
  const until = tracker.cooldownUntil?.get(action.key);
  if (Number.isFinite(until) && until > nowMs) return true;
  const terminalHash = taskWeekTerminalHash(action, nowMs);
  if (!terminalHash) return false;
  return tracker.terminalHashes?.has?.(terminalHash) === true
    || terminalStore?.hasHash?.(terminalHash) === true;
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
  const terminalStore = options.terminalStore || null;
  const taskWeek = buildWeekEntries(config, progress, settings);
  const roadGrowBox = buildBoxEntries(config, progress, settings);
  const weekCandidates = taskWeek.filter((entry) => entry.claimable)
    .map((entry) => toWeekAction(entry))
    .filter((action) => !isActionBlocked(action, tracker, nowMs, terminalStore));
  const boxCandidates = roadGrowBox.filter((entry) => entry.claimable)
    .map((entry) => toBoxAction(entry))
    .filter((action) => !isActionBlocked(action, tracker, nowMs, terminalStore));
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


/**
 * 单轮领取：算计划 -> 领周活跃 -> 重新读账本算宝箱 -> 领宝箱。
 * request / log / mergeSync / tracker 全部注入，便于 dryrun 接线与单测复用同一实现。
 * shouldThrow 用于把「会话过期 / 请求超时」这类致命错误上抛给主循环，避免被当成普通失败吞掉。
 */
export async function runTaskExtraClaimRound(options = {}) {
  const emit = typeof options.log === "function" ? options.log : () => {};
  const nowMs = toNumber(options.nowMs, Date.now());
  const tracker = options.tracker || createTaskExtraClaimTracker();
  const terminalStore = options.terminalStore || null;
  const syncValue = options.sync ?? null;
  const planOptions = {
    config: options.config,
    configPath: options.configPath,
    settings: options.settings,
    maxPerRound: options.maxPerRound,
    tracker,
    nowMs,
    terminalStore,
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
  // 会话过期 / 请求超时这类致命错误不能被当成普通失败吞掉（否则主循环不会重连）。
  const shouldRethrow = typeof options.shouldThrow === "function" ? options.shouldThrow : null;
  const mergeSync = typeof options.mergeSync === "function" ? options.mergeSync : null;
  // 两个阶段共用同一套执行参数：只换动作清单与起始同步包。
  const claimWeekAction = async (action) => {
    const outcome = await claimTaskExtraAction({ action, request: options.request });
    if (!outcome.ok && isTaskWeekAlreadyClaimedError(outcome.error)) {
      // 确认已领：落盘哈希并记本进程哈希（写失败也用它兜底），日志如实写 persisted。
      const rawKey = taskWeekTerminalRawKey(action, nowMs);
      const recorded = rawKey && terminalStore ? terminalStore.record(rawKey, { nowMs }) : { ok: false, error: "no-store" };
      rememberTerminalHash(tracker, taskWeekTerminalHash(action, nowMs));
      outcome.terminal = true;
      outcome.terminalPersisted = recorded.ok === true;
      emit({
        step: "taskWeekTerminalClaim",
        cycle: options.cycle ?? null,
        taskId: action.taskId ?? null,
        persisted: outcome.terminalPersisted,
        reason: recorded.ok ? null : (recorded.error || "unknown"),
      });
    }
    return outcome;
  };
  const runPhase = (actions, sync, { weekTerminal = false } = {}) => runActions({
    actions,
    claim: weekTerminal
      ? claimWeekAction
      : (action) => claimTaskExtraAction({ action, request: options.request }),
    tracker,
    cooldownMs: TASK_EXTRA_FAILURE_COOLDOWN_MS,
    nowMs,
    sync,
    mergeSync,
    shouldRethrow,
    ledger: options.ledger,
    ledgerContext: options.ledgerContext,
    onSuccess: (action, outcome) => emit({
      step: "taskExtraClaim",
      cycle: options.cycle ?? null,
      ...toActionLog(action, { dsName: outcome.result?.dsName ?? null, err: null }),
    }),
    onFailure: (action, outcome) => emit({
      step: "taskExtraClaimFailed",
      cycle: options.cycle ?? null,
      ...toActionLog(action, {
        cooldownMs: TASK_EXTRA_FAILURE_COOLDOWN_MS,
        message: String(outcome.error?.message || outcome.error),
        ...(outcome.terminal === true
          ? { terminal: true, terminalPersisted: outcome.terminalPersisted === true }
          : {}),
      }),
    }),
  });
  // 第一阶段：周活跃任务（先领任务，后领宝箱 —— 任务奖励可能抬高成长积分）。
  const weekRun = await runPhase(status.weekActions, syncValue, { weekTerminal: true });
  const weekClaimedCount = weekRun.claimedCount;
  // 第二阶段：重新读账本（含刚合并的回包）后再算宝箱，保证「宝箱严格在任务之后」。
  const refreshed = summarizeTaskExtraStatus(weekRun.syncValue, planOptions);
  emit({
    step: "taskExtraBoxPlan",
    cycle: options.cycle ?? null,
    boxProgressKnown: refreshed.boxProgressKnown,
    boxScoreKnown: refreshed.boxScoreKnown,
    boxRecordKnown: refreshed.boxRecordKnown,
    boxScore: refreshed.boxScore,
    boxCandidateCount: refreshed.boxCandidateCount,
    planCount: refreshed.boxActions.length,
  });
  const boxRun = await runPhase(refreshed.boxActions, weekRun.syncValue);
  const claimed = [...weekRun.claimed, ...boxRun.claimed];
  const failed = [...weekRun.failed, ...boxRun.failed];
  return {
    status,
    syncValue: boxRun.syncValue,
    claimed,
    failed,
    claimedCount: claimed.length,
    failedCount: failed.length,
    weekClaimedCount,
    boxClaimedCount: boxRun.claimedCount,
    disabled: false,
  };
}
