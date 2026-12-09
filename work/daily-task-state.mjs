import { formatDateTime } from "./status-format.mjs";
import { DAILY_TASK_IFACES, parseTimeMs, sameLocalDay, estimateDailyTaskScore, safeLoadDailyTaskConfig } from "./daily-task-config.mjs";
import { getDailyTaskState, readScore, readClaimedBoxIdx, buildTasks } from "./daily-task-state-snapshot.mjs";
export { DAILY_TASK_IFACES, DAILY_TASK_TABLE, estimateDailyTaskScore, loadDailyTaskConfig } from "./daily-task-config.mjs";
export { getDailyTaskState } from "./daily-task-state-snapshot.mjs";

export function summarizeDailyTaskStatus(sync, options = {}) {
  const config = safeLoadDailyTaskConfig(options);
  const nowMs = options.nowMs ?? Date.now();
  const { state, sourcePath } = getDailyTaskState(sync);
  const base = {
    sourcePath,
    configSourcePath: config.sourcePath,
    configAvailable: config.available,
    nowMs,
    stateScore: null,
    estimatedScore: null,
    scoreSource: "unknown",
  };
  if (!state) {
    return {
      ...base,
      exists: false,
      status: "missing",
      statusText: "暂无每日任务状态",
      actionText: "不处理",
      needsEnter: true,
      refreshReason: "state-missing",
      score: null,
      uTimeText: "-",
      refreshAtText: "-",
      assignedTaskIds: [],
      tasks: [],
      boxes: config.boxes.map((box) => ({ ...box, claimed: false, claimable: false })),
      pendingReceiveIds: [],
      claimableBoxIdx: [],
      pendingActions: [],
      pendingCount: 0,
      remainingTaskCount: 0,
      receivedTaskCount: 0,
      completeTaskCount: 0,
      readyTaskCount: 0,
      scoreText: "-",
      boxText: config.boxes.length ? `0/${config.boxes.length}` : "-",
      reasonText: "尚未加载每日任务数据（需要 gs.taskDly.enter）",
    };
  }

  const { tasks, assigned, assignedTaskIds } = buildTasks(state, config);
  const claimedBoxIdx = readClaimedBoxIdx(state);
  const uTimeMs = parseTimeMs(state.uTime);
  const staleByDay = uTimeMs == null || !sameLocalDay(uTimeMs, nowMs);
  const stateScore = readScore(state);
  // 活跃分缺失时不要立刻放弃宝箱：已领取任务的 c_task_dly.score 之和就是活跃分下限。
  // 跨天（staleByDay）时 recvMap 还是昨天的，不能拿来估算，只有这种情况才保持保守。
  const estimatedScore = stateScore == null && !staleByDay
    ? estimateDailyTaskScore(tasks)
    : null;
  const score = stateScore ?? estimatedScore;
  const scoreSource = stateScore != null
    ? "state"
    : estimatedScore != null
      ? "estimated"
      : "unknown";
  const boxes = config.boxes.map((box) => {
    const claimed = claimedBoxIdx.has(box.idx);
    const claimable = !claimed && score != null && score >= box.target;
    return {
      ...box,
      claimed,
      claimable,
      reason: claimed
        ? "already-claimed"
        : score == null
          ? "score-unknown"
          : claimable
            ? "ready"
            : "score-not-enough",
    };
  });
  const canReceive = tasks.filter((task) => task.canReceive);
  const claimableBoxes = boxes.filter((box) => box.claimable);
  const pendingActions = [
    ...canReceive.map((task) => ({
      type: "recvDailyTask",
      kind: "dailyTask",
      iface: DAILY_TASK_IFACES.recv,
      args: { id: task.id },
      taskId: task.id,
      taskType: task.type,
      desc: task.desc,
      progressText: task.progressText,
      score: task.score,
      reason: "daily-task-complete",
    })),
    ...claimableBoxes.map((box) => ({
      type: "recvDailyBox",
      kind: "dailyTaskBox",
      iface: DAILY_TASK_IFACES.recvBox,
      args: { idx: box.idx },
      boxIdx: box.idx,
      target: box.target,
      giftId: box.giftId,
      reason: "daily-task-score-enough",
    })),
  ];
  const receivedTaskCount = tasks.filter((task) => task.received).length;
  const completeTaskCount = tasks.filter((task) => task.complete).length;
  const claimedBoxCount = boxes.filter((box) => box.claimed).length;

  let status = "in-progress";
  let statusText = "进行中";
  if (!assigned) {
    status = "not-assigned";
    statusText = "今日任务未下发";
  } else if (pendingActions.length) {
    status = "ready";
    statusText = `可领取 ${pendingActions.length} 项`;
  } else if (tasks.length && receivedTaskCount >= tasks.length && claimedBoxCount >= boxes.length) {
    status = "done";
    statusText = "每日任务已全部领取";
  }

  let reasonText = statusText;
  if (!config.available) {
    reasonText = "缺少 c_task_dly 配置，宝箱档位未知，仅领取任务奖励";
  } else if (score == null) {
    reasonText = "活跃分未知，宝箱暂不领取";
  } else if (!pendingActions.length) {
    const pendingTask = tasks.find((task) => !task.received && !task.complete);
    reasonText = pendingTask
      ? `等待任务进度 ${pendingTask.descText || pendingTask.desc || pendingTask.id}（${pendingTask.progressText}）`
      : "暂无可领取项";
  } else {
    reasonText = canReceive.length
      ? `可领取任务 ${canReceive.length} 项`
      : `可领取宝箱 ${claimableBoxes.length} 个`;
  }
  if (scoreSource === "estimated") {
    reasonText += `（活跃分按已领取任务自算下限 ${score}）`;
  }

  return {
    ...base,
    exists: true,
    status,
    statusText,
    actionText: pendingActions.length ? "会领取" : "不处理",
    needsEnter: staleByDay,
    refreshReason: staleByDay ? "day-refresh" : null,
    uTime: state.uTime ?? null,
    uTimeText: formatDateTime(state.uTime),
    refreshAtText: "每日 0 点",
    score,
    stateScore,
    estimatedScore,
    scoreSource,
    scoreText: score == null
      ? "-"
      : scoreSource === "estimated"
        ? `${score}(自算下限)`
        : String(score),
    boxText: boxes.length ? `${claimedBoxCount}/${boxes.length}` : "-",
    assignedTaskIds,
    tasks,
    boxes,
    pendingReceiveIds: canReceive.map((task) => task.id),
    claimableBoxIdx: claimableBoxes.map((box) => box.idx),
    pendingActions,
    pendingCount: pendingActions.length,
    remainingTaskCount: tasks.filter((task) => !task.received && !task.complete).length,
    receivedTaskCount,
    completeTaskCount,
    readyTaskCount: canReceive.length,
    reasonText,
  };
}

export function getAutoSubmitDailyTaskActions(status) {
  if (!Array.isArray(status?.pendingActions)) return [];
  return status.pendingActions.map((action) => ({ ...action }));
}

export function getDailyTaskEnterAction(status) {
  if (!status?.needsEnter) return null;
  return {
    type: "enterDailyTask",
    kind: "dailyTaskEnter",
    iface: DAILY_TASK_IFACES.enter,
    args: {},
    reason: status.refreshReason || "state-missing",
  };
}
