import fs from "node:fs";
import {
  decodeConfigRows,
  findConfigTable,
} from "./flower-level-config.mjs";
import { formatDateTime } from "./status-format.mjs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";

// 每日任务（c_task_dly）与顶部分数宝箱。
// 官方客户端：G.TaskCtrl_dly_pro
//   - 任务列表：taskTot.dly.taskMap（taskId -> { targetCnt, ... }）
//   - 进度：taskTot.dly.progress（按 c_task_dly.type 计数）
//   - 已领取：taskTot.dly.recvMap（按 c_task_dly.type 打勾）
//   - 活跃分：taskTot.dly.score
//   - 宝箱：taskTot.dly.boxes（idx -> 已领），档位取自 c_task_dly.$boxes = [[score, giftId], ...]
//   - 刷新：taskTot.dly.uTime 跨天（$refreshTime=[0]，即 0 点）
// 接口：gs.taskDly.enter / gs.taskDly.recv({id}) / gs.taskDly.recvBox({idx})
export const DAILY_TASK_IFACES = {
  enter: "gs.taskDly.enter",
  recv: "gs.taskDly.recv",
  recvBox: "gs.taskDly.recvBox",
};

export const DAILY_TASK_TABLE = "c_task_dly";

const DEFAULT_STATIC_CONFIG_PATH = getDefaultStaticConfigPath();
const STATE_PATHS = [
  ["taskTot", "dly"],
  ["$taskTot", "dly"],
  ["dailyTaskTot", "dly"],
];
const configCache = new Map();

function toNumber(value, fallback = null) {
  if (value == null || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function parseTimeMs(value) {
  if (value == null || value === "") return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    return value < 1_000_000_000_000 ? value * 1000 : value;
  }
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function sameLocalDay(aMs, bMs) {
  const a = new Date(aMs);
  const b = new Date(bMs);
  return a.getFullYear() === b.getFullYear()
    && a.getMonth() === b.getMonth()
    && a.getDate() === b.getDate();
}

function getMapValue(map, key) {
  if (map == null) return null;
  if (map instanceof Map) return map.get(key) ?? map.get(String(key)) ?? null;
  if (typeof map !== "object") return null;
  return map[key] ?? map[String(key)] ?? null;
}

function hasMapKey(map, key) {
  if (map == null) return false;
  if (map instanceof Map) return map.has(key) || map.has(String(key));
  if (typeof map !== "object") return false;
  return Object.hasOwn(map, key) || Object.hasOwn(map, String(key));
}

function normalizeScoreBoxes(value) {
  const rows = Array.isArray(value) ? value : [];
  const boxes = [];
  for (const [idx, row] of rows.entries()) {
    if (!Array.isArray(row) || row.length < 2) continue;
    const target = toNumber(row[0], null);
    const giftId = toNumber(row[1], null);
    if (target == null || target <= 0) continue;
    boxes.push({ idx, target, giftId });
  }
  return boxes.sort((a, b) => a.target - b.target || a.idx - b.idx);
}

// $boxes2 = [[目标活跃分, 道具id, 数量?], ...]。客户端只在"活动 5501 处于第 2 阶段"时
// 把它追加到对应宝箱档位的奖励预览里（game.js @2795668 / @2798610），它本身不是独立档位：
// recvBox 的 idx 只对应 $boxes 的下标，没有第二个领取入口。
// 所以这里只解析成"该档位的附加展示奖励"，绝不生成额外领取动作。
function normalizeBoxBonusRewards(value) {
  const rows = Array.isArray(value) ? value : [];
  const bonuses = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 2) continue;
    const target = toNumber(row[0], null);
    const itemId = toNumber(row[1], null);
    if (target == null || target <= 0 || itemId == null) continue;
    bonuses.push({ target, itemId, count: toNumber(row[2], null) });
  }
  return bonuses.sort((a, b) => a.target - b.target);
}

// 活跃分（c_item[17]）的可信下限：每个任务在 c_task_dly.score 里自带分值，
// 领取任务奖励时按 {iid:17, count:score} 入账（game.js @2796574），
// 所以"已领取任务的 score 之和"是当前活跃分必然达到的下限。
// 只算 recvMap 已确认领取的任务，避免把还没入账的分当成已有。
export function estimateDailyTaskScore(tasks) {
  let estimated = 0;
  let counted = 0;
  for (const task of Array.isArray(tasks) ? tasks : []) {
    if (!task?.received) continue;
    const score = toNumber(task.score, null);
    if (score == null || score < 0) continue;
    estimated += score;
    counted += 1;
  }
  return counted > 0 ? estimated : null;
}

export function loadDailyTaskConfig(configPath = DEFAULT_STATIC_CONFIG_PATH) {
  const key = configPath || DEFAULT_STATIC_CONFIG_PATH;
  if (configCache.has(key)) return configCache.get(key);
  const empty = {
    tasks: new Map(),
    boxes: [],
    bonusRewards: [],
    available: false,
    sourcePath: null,
  };
  if (!fs.existsSync(key)) {
    configCache.set(key, empty);
    return empty;
  }
  try {
    const raw = JSON.parse(fs.readFileSync(key, "utf8"));
    const table = findConfigTable(raw, DAILY_TASK_TABLE);
    if (!table) {
      configCache.set(key, empty);
      return empty;
    }
    const rows = decodeConfigRows(table, DAILY_TASK_TABLE);
    const tasks = new Map();
    let boxes = [];
    let bonusRewards = [];
    for (const row of rows) {
      const id = toNumber(row.id, null);
      if (id != null && id > 0) {
        tasks.set(String(id), row);
      }
      if (Array.isArray(row.$boxes) && row.$boxes.length > boxes.length) {
        boxes = normalizeScoreBoxes(row.$boxes);
      }
      if (Array.isArray(row.$boxes2) && row.$boxes2.length > bonusRewards.length) {
        bonusRewards = normalizeBoxBonusRewards(row.$boxes2);
      }
    }
    boxes = boxes.map((box) => ({
      ...box,
      bonusItems: bonusRewards
        .filter((bonus) => bonus.target === box.target)
        .map((bonus) => ({ itemId: bonus.itemId, count: bonus.count })),
    }));
    const config = {
      tasks,
      boxes,
      bonusRewards,
      available: true,
      sourcePath: `${key}: ${DAILY_TASK_TABLE}`,
    };
    configCache.set(key, config);
    return config;
  } catch {
    configCache.set(key, empty);
    return empty;
  }
}

function safeLoadDailyTaskConfig(options = {}) {
  try {
    return loadDailyTaskConfig(
      options.configPath || process.env.STATIC_CONFIG_PATH || DEFAULT_STATIC_CONFIG_PATH,
    );
  } catch {
    return { tasks: new Map(), boxes: [], available: false, sourcePath: null };
  }
}

export function getDailyTaskState(sync) {
  for (const path of STATE_PATHS) {
    let cur = sync;
    let ok = true;
    for (const key of path) {
      if (!cur || typeof cur !== "object") {
        ok = false;
        break;
      }
      cur = cur[key];
    }
    if (ok && cur && typeof cur === "object") {
      return { state: cur, sourcePath: path.join(".") };
    }
  }
  return { state: null, sourcePath: null };
}

function readScore(state) {
  const score = toNumber(state?.score, null);
  return score == null || score < 0 ? null : score;
}

function readClaimedBoxIdx(state) {
  const boxes = state?.boxes;
  const claimed = new Set();
  if (Array.isArray(boxes)) {
    boxes.forEach((value, index) => {
      if (value) claimed.add(index);
    });
    return claimed;
  }
  if (boxes && typeof boxes === "object") {
    for (const [key, value] of Object.entries(boxes)) {
      const idx = toNumber(key, null);
      if (idx == null) continue;
      if (value === false || value == null) continue;
      claimed.add(idx);
    }
  }
  return claimed;
}

function buildTasks(state, config) {
  const taskMap = state?.taskMap && typeof state.taskMap === "object" ? state.taskMap : null;
  const progress = state?.progress && typeof state.progress === "object" ? state.progress : {};
  const recvMap = state?.recvMap && typeof state.recvMap === "object" ? state.recvMap : {};
  if (!taskMap) {
    return {
      tasks: [],
      assigned: false,
      assignedTaskIds: [],
      progress,
      recvMap,
    };
  }
  const tasks = [];
  for (const [rawId, entry] of Object.entries(taskMap)) {
    const id = toNumber(rawId, null);
    if (id == null) continue;
    const cfg = config.tasks.get(String(id)) || null;
    const type = toNumber(cfg?.type, null);
    const targetValue = toNumber(entry?.targetCnt, null)
      ?? (Array.isArray(cfg?.value) ? toNumber(cfg.value[0], null) : null);
    const curValue = type != null ? toNumber(getMapValue(progress, type), 0) : 0;
    const received = type != null
      ? hasMapKey(recvMap, type) || hasMapKey(recvMap, id)
      : hasMapKey(recvMap, id);
    const known = Boolean(cfg) && type != null && targetValue != null && targetValue > 0;
    const complete = known && curValue >= targetValue;
    const desc = cfg?.desc || "";
    tasks.push({
      id,
      type,
      desc,
      descText: desc.replace(/\$\{value\}/g, targetValue == null ? "-" : String(targetValue)),
      targetValue,
      curValue,
      remainingValue: known ? Math.max(0, targetValue - curValue) : null,
      progressText: known ? `${Math.min(curValue, targetValue)}/${targetValue}` : "-",
      score: toNumber(cfg?.score, null),
      rewards: cfg?.rewards || [],
      known,
      received,
      complete,
      canReceive: known && complete && !received,
      reason: !known
        ? "config-missing"
        : received
          ? "already-received"
          : complete
            ? "ready"
            : "in-progress",
    });
  }
  tasks.sort((a, b) => {
    if (a.canReceive !== b.canReceive) return a.canReceive ? -1 : 1;
    const idxA = toNumber(config.tasks.get(String(a.id))?.idx, 999);
    const idxB = toNumber(config.tasks.get(String(b.id))?.idx, 999);
    return idxA - idxB;
  });
  return {
    tasks,
    assigned: true,
    assignedTaskIds: tasks.map((task) => task.id),
    progress,
    recvMap,
  };
}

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
