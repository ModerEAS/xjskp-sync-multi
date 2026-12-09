import fs from "node:fs";
import {
  decodeConfigRows,
  findConfigTable,
} from "./flower-level-config.mjs";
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

export const DEFAULT_STATIC_CONFIG_PATH = getDefaultStaticConfigPath();

export const STATE_PATHS = [
  ["taskTot", "dly"],
  ["$taskTot", "dly"],
  ["dailyTaskTot", "dly"],
];

export const configCache = new Map();

export function toNumber(value, fallback = null) {
  if (value == null || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function parseTimeMs(value) {
  if (value == null || value === "") return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    return value < 1_000_000_000_000 ? value * 1000 : value;
  }
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

export function sameLocalDay(aMs, bMs) {
  const a = new Date(aMs);
  const b = new Date(bMs);
  return a.getFullYear() === b.getFullYear()
    && a.getMonth() === b.getMonth()
    && a.getDate() === b.getDate();
}

export function getMapValue(map, key) {
  if (map == null) return null;
  if (map instanceof Map) return map.get(key) ?? map.get(String(key)) ?? null;
  if (typeof map !== "object") return null;
  return map[key] ?? map[String(key)] ?? null;
}

export function hasMapKey(map, key) {
  if (map == null) return false;
  if (map instanceof Map) return map.has(key) || map.has(String(key));
  if (typeof map !== "object") return false;
  return Object.hasOwn(map, key) || Object.hasOwn(map, String(key));
}

export function normalizeScoreBoxes(value) {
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
export function normalizeBoxBonusRewards(value) {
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

export function safeLoadDailyTaskConfig(options = {}) {
  try {
    return loadDailyTaskConfig(
      options.configPath || process.env.STATIC_CONFIG_PATH || DEFAULT_STATIC_CONFIG_PATH,
    );
  } catch {
    return { tasks: new Map(), boxes: [], available: false, sourcePath: null };
  }
}
