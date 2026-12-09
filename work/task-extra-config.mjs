import fs from "node:fs";
import { decodeConfigRows, findConfigTable } from "./flower-level-config.mjs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";
import { runTaskExtraClaimRound } from "./task-extra-state.mjs";

// 任务成长线的两个「到了就能领」入口（研究结论见
// docs/specs/2026-12-09-gameplay-handbook/growth-and-social.md §5.1 / §5.5）：
//
//   1) 周活跃任务 c_task_week（5 行：30260001..30260005，门槛 100/200/350/500/650）
//      - 客户端：G.TaskCtrl_week.getTaskList() 用 taskTot.week.progress[type] 当当前活跃度
//        （type=3026），recvMap[taskId] 当已领标记；界面按钮 _tap_btn_get@2797004。
//      - 接口：gs.taskWeek.recv({ id })；IArg 证据 mo.DS.setSingle("G.GS.taskWeekIface.IArg_recv",{id:0})。
//      - 每周一 0 点重置：客户端 _getTaskInfo() 用 UT.isWeekRefresh(uTime) 判断，跨周时
//        progress/recvMap 整体清空。本模块据此判断「周账本是否已过期」。
//      - 奖励：元宝合计 70/周 + 水滴/雇佣书/加速卡/花坊币（实解 5 行，见配置断言测试）。
//
//   2) 成长之路宝箱 c_task_roadGrow meta（$grade=[10,25,60,100]，$gradeReward 4 档）
//      - 客户端：PRoadGrowRewardItem._tap_itemIcon@4166217 -> roadGrowCtrl.recvBox(idx)；
//        红点逻辑 Red_roadGrow.logic_rwdBox：score >= $grade[idx] 且 gradeRecord 里没有 idx。
//      - 接口：gs.roadGrow.recvBox({ idx })；IArg 证据
//        mo.DS.setSingle("G.GS.roadGrowIface.IArg_recvBox",{idx:0})。
//      - 账本：roadGrow.score（成长积分）+ roadGrow.gradeRecord（已领下标数组）。
//      - **idx 是 $grade 的下标 0..3，不是门槛值 10/25/60/100**。
//
// 顺序要求：宝箱必须**在本轮任务领取之后**再算（任务/节点领奖会抬成长积分 score），
// 因此 runTaskExtraClaimRound 是两阶段：先领周活跃，重新读账本，再领宝箱。
// 成长之路**节点**领取（roadGrow.recv {id}）已由 work/level-reward-state.mjs 负责，本模块不重复。
//
// 两个账本都随登录同步包下发，不需要额外查询（客户端 schema，game.js@7939055）：
//   G.ISyncData = { ..., taskTot:"22:ITaskTot", roadGrow:"119:IRoadGrow" }
//   G.ITaskTot  = { ..., week:"100:ITaskWeek" }  ->  progress[type] / recvMap / uTime
//   G.IRoadGrow = { progress, recordMap, recvMap, score:4, gradeRecord:5, uTime, cTime }
//
// 两张表的奖励列都**不含经验道具(2)**（实解 14 条奖励条目 0 命中），所以两个接口
// 都属于「无经验结算点」，不参与经验保护闸。
export const TASK_EXTRA_IFACES = Object.freeze({
  taskWeekRecv: "gs.taskWeek.recv",
  roadGrowRecvBox: "gs.roadGrow.recvBox",
});

export const TASK_EXTRA_TABLES = Object.freeze({
  taskWeek: "c_task_week",
  roadGrow: "c_task_roadGrow",
});

export const DEFAULT_TASK_WEEK_PROGRESS_TYPE = 3026;

export const DAY_MS = 24 * 60 * 60 * 1000;

export const WEEK_MS = 7 * DAY_MS;

// 仅用于日志/状态展示；奖励组成始终来自配置表，不参与任何发放判断。
export const ITEM_LABELS = Object.freeze({
  1: "元宝",
  7: "水滴",
  11: "金币",
  956: "随机土壤",
  1001: "加速卡",
  1002: "花坊币",
  1003: "雇佣书",
  1008: "VIP特权卡(1天)",
  21282: "粉红木槿花",
});

export const configCache = new Map();

export function toNumber(value, fallback = null) {
  if (value == null || value === "") return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export function isPlainObject(value) {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

export function mapValue(map, key) {
  if (!isPlainObject(map)) return null;
  if (Object.hasOwn(map, key)) return map[key];
  return Object.hasOwn(map, String(key)) ? map[String(key)] : null;
}

export function firstObject(root, keys) {
  for (const key of keys) {
    const value = root?.[key];
    if (isPlainObject(value)) return value;
  }
  return null;
}

/** 服务端 uTime 可能是毫秒数、秒数或日期字符串；无法解析时返回 null。 */
export function parseTimeMs(value) {
  if (value == null || value === "") return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    return value < 1_000_000_000_000 ? value * 1000 : value;
  }
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/** 本地时区「本周一 00:00」的毫秒数（与客户端 UT.isWeekRefresh 的周起点一致）。 */
export function getLocalWeekStartMs(nowMs = Date.now()) {
  const date = new Date(nowMs);
  const offset = (date.getDay() + 6) % 7; // 周一 = 0
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - offset).getTime();
}

/** true/false = 落在本周/不在本周；null = 时间未知（调用方须保守处理）。 */
export function isSameLocalWeek(timeValue, nowMs = Date.now()) {
  const ms = parseTimeMs(timeValue);
  if (ms == null) return null;
  const start = getLocalWeekStartMs(nowMs);
  return ms >= start && ms < start + WEEK_MS;
}

/** 把配置里的道具数组统一成 [[itemId, count], ...]，非法项直接丢弃。 */
export function normalizeItems(value) {
  const rows = Array.isArray(value) ? value : [];
  const items = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 2) continue;
    const itemId = toNumber(row[0], null);
    const count = toNumber(row[1], null);
    if (itemId == null || count == null || itemId <= 0 || count <= 0) continue;
    items.push([itemId, count]);
  }
  return items;
}

/**
 * 宝箱奖励归一化：实解 c_task_roadGrow.$gradeReward 的每一档是**单个** [itemId, count]
 * （如 [[11,10000],[1008,1],[1008,1],[21282,1]] 表示 4 档各一种奖励），
 * 同时兼容 [[itemId, count], ...] 的写法，两种都归一成 [[itemId, count], ...]。
 */
export function normalizeBoxItems(value) {
  if (!Array.isArray(value) || !value.length) return [];
  return normalizeItems(Array.isArray(value[0]) ? value : [value]);
}

export function describeTaskExtraItems(items) {
  return (Array.isArray(items) ? items : [])
    .map(([itemId, count]) => {
      const label = ITEM_LABELS[itemId];
      return label ? label + "×" + count : "道具" + itemId + "×" + count;
    })
    .join("+");
}

export function readMetaRow(rows) {
  return (Array.isArray(rows) ? rows : [])
    .find((row) => isPlainObject(row) && Object.keys(row).some((key) => key.startsWith("$"))) || null;
}

export function readThreshold(row) {
  const raw = Array.isArray(row?.value) ? row.value[0] : row?.value;
  return toNumber(raw, null);
}

/**
 * 用「已解码的行」构造配置（测试可直接构造行，不必落地 g-data 文件）。
 * - week.tiers：c_task_week 的 5 档（按门槛升序），progressType 取行的 type 列。
 * - boxes：c_task_roadGrow meta 的 $grade/$gradeReward，idx 是数组下标 0..3。
 */
export function createTaskExtraConfig({
  taskWeekRows = [],
  roadGrowRows = [],
  sourcePath = null,
} = {}) {
  const tiers = [];
  let progressType = DEFAULT_TASK_WEEK_PROGRESS_TYPE;
  for (const row of taskWeekRows) {
    if (!isPlainObject(row)) continue;
    const id = toNumber(row.id, null);
    if (id == null || id <= 0) continue;
    const threshold = readThreshold(row);
    if (threshold == null || threshold <= 0) continue;
    const type = toNumber(row.type, null);
    if (type != null && type > 0) progressType = type;
    const items = normalizeItems(row.rewards);
    tiers.push({
      id,
      idx: toNumber(row.idx, null),
      threshold,
      items,
      itemsText: describeTaskExtraItems(items),
      desc: typeof row.desc === "string" ? row.desc : null,
    });
  }
  tiers.sort((left, right) => left.threshold - right.threshold || left.id - right.id);

  const meta = readMetaRow(roadGrowRows);
  const gradeList = Array.isArray(meta?.$grade) ? meta.$grade : [];
  const gradeRewards = Array.isArray(meta?.$gradeReward) ? meta.$gradeReward : [];
  const boxes = [];
  gradeList.forEach((rawThreshold, idx) => {
    const threshold = toNumber(rawThreshold, null);
    if (threshold == null || threshold <= 0) return;
    const items = normalizeBoxItems(gradeRewards[idx]);
    boxes.push({ idx, threshold, items, itemsText: describeTaskExtraItems(items) });
  });

  const reasons = [];
  if (!tiers.length) reasons.push("task-week-tiers-missing");
  if (!boxes.length) reasons.push("road-grow-boxes-missing");
  return {
    available: tiers.length > 0 || boxes.length > 0,
    sourcePath,
    week: { progressType, tiers },
    boxes,
    reasons: tiers.length || boxes.length ? [] : reasons,
  };
}

export function loadTaskExtraConfig(configPath = getDefaultStaticConfigPath()) {
  const key = configPath || getDefaultStaticConfigPath();
  if (configCache.has(key)) return configCache.get(key);
  const empty = createTaskExtraConfig({ sourcePath: null });
  if (!fs.existsSync(key)) {
    configCache.set(key, empty);
    return empty;
  }
  let config = empty;
  try {
    const raw = JSON.parse(fs.readFileSync(key, "utf8"));
    const weekTable = findConfigTable(raw, TASK_EXTRA_TABLES.taskWeek);
    const roadTable = findConfigTable(raw, TASK_EXTRA_TABLES.roadGrow);
    config = createTaskExtraConfig({
      taskWeekRows: weekTable ? decodeConfigRows(weekTable, TASK_EXTRA_TABLES.taskWeek) : [],
      roadGrowRows: roadTable ? decodeConfigRows(roadTable, TASK_EXTRA_TABLES.roadGrow) : [],
      sourcePath: key + ": " + TASK_EXTRA_TABLES.taskWeek + "/" + TASK_EXTRA_TABLES.roadGrow,
    });
  } catch {
    config = empty;
  }
  configCache.set(key, config);
  return config;
}
