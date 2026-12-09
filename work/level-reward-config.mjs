import fs from "node:fs";
import { decodeConfigRows, findConfigTable } from "./flower-level-config.mjs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";

// 到达型等级奖励（历史档位补领）。研究结论见 docs/specs/2026-12-08-level-paid-reward §10.2（方案 C1）。
//   1) 任务系统等级奖励 c_task_sys_lvl.rwdO（列名来自 c_task_sys.$lvlRwdCol[classify]）
//      - 客户端：G.TaskCtrl_sys.getLvlRewardInfo() 取「最小未领档」，$maxLvl[classify] 截断档位。
//      - 已领记录：taskTot.sysMap[classify].lvlRwds（数组，元素是已领档位 id）。
//      - 接口：gs.taskSys.recvLvlRwd({classify, lvl})。
//   2) 成长之路等级节点 c_task_roadGrow 且 type=2
//      - 客户端：G.RoadGrowCtrl.recv(id)；已领标记 roadGrow.recvMap[id]。
//      - 当前等级：roadGrow.progress[2]（客户端用 floor(id/1e4) 作为 type 键），兜底账号等级。
//      - 接口：gs.roadGrow.recv({id})。
// 两条都是「到达即可领、无过期」的一次性奖励，且**不含经验**：
//   c_task_sys_lvl 只有 rwdO 奖励列（旧版 fe15e 是元宝 1，新版 522.0.14 改金币 11），
//   c_task_roadGrow.rewards 只有元宝/随机土壤等道具，两张表都没有经验道具(2)。
// 奖励道具一律按「当前激活配置表」解码后原样发出——代码不写死元宝，也不写死金币。
export const LEVEL_REWARD_IFACES = Object.freeze({
  taskSysLevel: "gs.taskSys.recvLvlRwd",
  roadGrowRecv: "gs.roadGrow.recv",
});

export const LEVEL_REWARD_TABLES = Object.freeze({
  taskSysMeta: "c_task_sys",
  taskSysLevel: "c_task_sys_lvl",
  roadGrow: "c_task_roadGrow",
});

export const DEFAULT_LEVEL_SYS_CLASSIFY = 1;

export const DEFAULT_LEVEL_SYS_REWARD_COLUMN = "rwdO";

// 与客户端 c_task_sys.$maxLvl 的兜底值一致：11/17 级档客户端不可见，按 id<=10 处理。
export const DEFAULT_LEVEL_SYS_MAX_LVL = 10;

export const DEFAULT_ROAD_GROW_LEVEL_TYPE = 2;

// 仅用于日志/状态展示；奖励组成始终来自配置表，不参与任何发放判断。
export const ITEM_LABELS = Object.freeze({ 1: "元宝", 2: "经验", 7: "水滴", 11: "金币", 956: "随机土壤" });

export const NUMERIC_KEY_PATTERN = /^\d+$/;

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

export function describeLevelRewardItems(items) {
  return (Array.isArray(items) ? items : [])
    .map(([itemId, count]) => {
      const label = ITEM_LABELS[itemId];
      return label ? `${label}×${count}` : `道具${itemId}×${count}`;
    })
    .join("+");
}

export function pickClassify(columnMap) {
  if (!isPlainObject(columnMap)) return DEFAULT_LEVEL_SYS_CLASSIFY;
  const keys = Object.keys(columnMap).filter((key) => NUMERIC_KEY_PATTERN.test(key));
  if (!keys.length) return DEFAULT_LEVEL_SYS_CLASSIFY;
  return Math.min(...keys.map((key) => Number(key)));
}

export function readMetaRow(rows) {
  return (Array.isArray(rows) ? rows : [])
    .find((row) => isPlainObject(row) && Object.keys(row).some((key) => key.startsWith("$"))) || null;
}

/**
 * 用「已解码的行」构造配置（测试可直接构造行，不必落地 g-data 文件）。
 * - tiers 保留全部档位（含 > maxLvl 的 11/17 级），由 plan 侧按 maxLvl 截断，便于诊断。
 * - nodes 只保留 type=2（等级里程碑）节点。
 */
export function createLevelRewardConfig({
  taskSysRows = [],
  taskSysLevelRows = [],
  roadGrowRows = [],
  sourcePath = null,
} = {}) {
  const meta = readMetaRow(taskSysRows);
  const columnMap = meta?.$lvlRwdCol;
  const classify = pickClassify(columnMap);
  const rewardColumn = (isPlainObject(columnMap) && columnMap[String(classify)])
    || DEFAULT_LEVEL_SYS_REWARD_COLUMN;
  const maxLvl = toNumber(mapValue(meta?.$maxLvl, classify), DEFAULT_LEVEL_SYS_MAX_LVL);

  const tiers = [];
  for (const row of taskSysLevelRows) {
    if (!isPlainObject(row)) continue;
    const tier = toNumber(row.id, null);
    if (tier == null || tier <= 0) continue;
    const items = normalizeItems(row[rewardColumn]);
    if (!items.length) continue;
    tiers.push({ tier, items, exp: toNumber(row.exp, null) });
  }
  tiers.sort((left, right) => left.tier - right.tier);

  const nodes = [];
  for (const row of roadGrowRows) {
    if (!isPlainObject(row)) continue;
    if (toNumber(row.type, null) !== DEFAULT_ROAD_GROW_LEVEL_TYPE) continue;
    const id = toNumber(row.id, null);
    const level = toNumber(row.value, null);
    const items = normalizeItems(row.rewards);
    if (id == null || level == null || !items.length) continue;
    nodes.push({
      id,
      level,
      items,
      desc: typeof row.desc === "string" ? row.desc : null,
      label: toNumber(row.label, null),
    });
  }
  nodes.sort((left, right) => left.level - right.level || left.id - right.id);

  const reasons = [];
  if (!tiers.length) reasons.push("level-task-sys-tiers-missing");
  if (!nodes.length) reasons.push("road-grow-level-nodes-missing");
  return {
    available: tiers.length > 0 || nodes.length > 0,
    sourcePath,
    classify,
    rewardColumn,
    maxLvl: maxLvl == null || maxLvl <= 0 ? DEFAULT_LEVEL_SYS_MAX_LVL : maxLvl,
    tiers,
    nodes,
    reasons: tiers.length || nodes.length ? [] : reasons,
  };
}

export function loadLevelRewardConfig(configPath = getDefaultStaticConfigPath()) {
  const key = configPath || getDefaultStaticConfigPath();
  if (configCache.has(key)) return configCache.get(key);
  const empty = createLevelRewardConfig({ sourcePath: null });
  if (!fs.existsSync(key)) {
    configCache.set(key, empty);
    return empty;
  }
  let config = empty;
  try {
    const raw = JSON.parse(fs.readFileSync(key, "utf8"));
    const metaTable = findConfigTable(raw, LEVEL_REWARD_TABLES.taskSysMeta);
    const levelTable = findConfigTable(raw, LEVEL_REWARD_TABLES.taskSysLevel);
    const roadTable = findConfigTable(raw, LEVEL_REWARD_TABLES.roadGrow);
    config = createLevelRewardConfig({
      taskSysRows: metaTable ? decodeConfigRows(metaTable, LEVEL_REWARD_TABLES.taskSysMeta) : [],
      taskSysLevelRows: levelTable
        ? decodeConfigRows(levelTable, LEVEL_REWARD_TABLES.taskSysLevel)
        : [],
      roadGrowRows: roadTable ? decodeConfigRows(roadTable, LEVEL_REWARD_TABLES.roadGrow) : [],
      sourcePath: `${key}: ${LEVEL_REWARD_TABLES.taskSysLevel}/${LEVEL_REWARD_TABLES.roadGrow}`,
    });
  } catch {
    config = empty;
  }
  configCache.set(key, config);
  return config;
}
