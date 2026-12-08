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
export const DEFAULT_MAX_CLAIMS_PER_ROUND = 5;
export const LEVEL_REWARD_FAILURE_COOLDOWN_MS = 10 * 60 * 1000;

// 仅用于日志/状态展示；奖励组成始终来自配置表，不参与任何发放判断。
const ITEM_LABELS = Object.freeze({ 1: "元宝", 2: "经验", 7: "水滴", 11: "金币", 956: "随机土壤" });
const NUMERIC_KEY_PATTERN = /^\d+$/;
const configCache = new Map();

function toNumber(value, fallback = null) {
  if (value == null || value === "") return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function isPlainObject(value) {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function mapValue(map, key) {
  if (!isPlainObject(map)) return null;
  if (Object.hasOwn(map, key)) return map[key];
  return Object.hasOwn(map, String(key)) ? map[String(key)] : null;
}

function firstObject(root, keys) {
  for (const key of keys) {
    const value = root?.[key];
    if (isPlainObject(value)) return value;
  }
  return null;
}

/** 把配置里的道具数组统一成 [[itemId, count], ...]，非法项直接丢弃。 */
function normalizeItems(value) {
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

function pickClassify(columnMap) {
  if (!isPlainObject(columnMap)) return DEFAULT_LEVEL_SYS_CLASSIFY;
  const keys = Object.keys(columnMap).filter((key) => NUMERIC_KEY_PATTERN.test(key));
  if (!keys.length) return DEFAULT_LEVEL_SYS_CLASSIFY;
  return Math.min(...keys.map((key) => Number(key)));
}

function readMetaRow(rows) {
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

/**
 * 两个开关**默认关闭（待实机验证）**：只有账号设置里显式 true 才开启。
 * 语义上这是「已经获得、只是没领」的到达型奖励（补领不产生新收益、无支付风险），
 * 但 gs.taskSys.<混淆方法> / gs.roadGrow.recv 两个接口**从未实机验证**
 * （返回体结构、幂等语义、$maxLvl 截断行为都只有客户端/配置证据）。
 * 按用户 2026-12-09 指令「没有测试完的不要进入生产环境」，默认必须关；
 * 9905 实机验证通过后再改回 `!== false` 并配合一次性迁移翻 true。
 */
export function resolveLevelRewardSettings(settings = {}) {
  return {
    claimLevelSysReward: settings?.claimLevelSysReward === true,
    claimRoadGrowReward: settings?.claimRoadGrowReward === true,
  };
}

function readAccountLevel(sync) {
  const usrTot = firstObject(sync, ["$usrTot", "usrTot"]);
  const data = firstObject(usrTot, ["data", "usr"]) || usrTot || {};
  return toNumber(data?.lvl ?? data?.level ?? data?.lv, null);
}

function claimedNumberSet(list) {
  const out = new Set();
  for (const value of Array.isArray(list) ? list : []) {
    const number = toNumber(value, null);
    if (number != null) out.add(number);
  }
  return out;
}

function claimedKeySet(map) {
  const out = new Set();
  if (!isPlainObject(map)) return out;
  for (const [key, value] of Object.entries(map)) {
    if (!value) continue;
    const number = toNumber(key, null);
    if (number != null) out.add(number);
  }
  return out;
}

/**
 * 从登录同步包里读进度（不需要额外请求）：
 *   taskTot.sysMap[classify].lvlRwds -> 已领等级档位；.lvl -> 任务系统当前等级
 *   roadGrow.recvMap -> 已领节点；roadGrow.progress[2] -> 当前账号等级
 * lvlRwds / recvMap 缺失 => known=false，调用方必须保守跳过（不领）。
 */
export function getLevelRewardProgress(sync, options = {}) {
  const classify = toNumber(options.classify, DEFAULT_LEVEL_SYS_CLASSIFY);
  const taskTot = firstObject(sync, ["taskTot", "$taskTot"]);
  const sysMap = firstObject(taskTot, ["sysMap", "$sysMap"]);
  const sysEntry = mapValue(sysMap, classify);
  const lvlRwds = Array.isArray(sysEntry?.lvlRwds) ? sysEntry.lvlRwds : null;
  const roadGrow = firstObject(sync, ["roadGrow", "$roadGrow"]);
  const recvMap = isPlainObject(roadGrow?.recvMap) ? roadGrow.recvMap : null;
  const progressMap = firstObject(roadGrow, ["progress"]);
  const roadLevel = toNumber(
    mapValue(progressMap, DEFAULT_ROAD_GROW_LEVEL_TYPE),
    null,
  );
  const accountLevel = toNumber(options.accountLevel, null) ?? readAccountLevel(sync);
  const currentLevel = roadLevel ?? accountLevel;
  return {
    sys: {
      known: Boolean(lvlRwds),
      claimedTiers: claimedNumberSet(lvlRwds),
      level: toNumber(sysEntry?.lvl, null),
      sourcePath: lvlRwds ? `taskTot.sysMap[${classify}].lvlRwds` : null,
    },
    roadGrow: {
      known: Boolean(recvMap),
      claimedNodeIds: claimedKeySet(recvMap),
      currentLevel,
      levelSource: roadLevel != null
        ? `roadGrow.progress[${DEFAULT_ROAD_GROW_LEVEL_TYPE}]`
        : accountLevel != null ? "account-level" : null,
      sourcePath: recvMap ? "roadGrow.recvMap" : null,
    },
    currentLevel,
    accountLevel,
  };
}

function buildSysEntries(config, progress, settings) {
  // 任务系统当前等级未知时，只试「最小未领档」——与客户端 getLvlRewardInfo 的
  // { tar: 最小未领 lvl } 语义一致，避免一次发出多个注定被服务端拒绝的请求。
  const firstUnclaimedIndex = config.tiers.findIndex((tierDef) => (
    tierDef.tier <= config.maxLvl && !progress.sys.claimedTiers.has(tierDef.tier)
  ));
  return config.tiers.map((tierDef, index) => {
    const claimed = progress.sys.known && progress.sys.claimedTiers.has(tierDef.tier);
    const withinMaxLvl = tierDef.tier <= config.maxLvl;
    const levelKnown = progress.sys.level != null;
    const reached = levelKnown ? tierDef.tier <= progress.sys.level : null;
    const levelUnknownBlocked = !levelKnown && index !== firstUnclaimedIndex;
    const claimable = progress.sys.known
      && settings.claimLevelSysReward
      && withinMaxLvl
      && !claimed
      && reached !== false
      && !levelUnknownBlocked;
    return {
      tier: tierDef.tier,
      items: tierDef.items,
      itemsText: describeLevelRewardItems(tierDef.items),
      claimed,
      withinMaxLvl,
      reached,
      claimable,
      reason: !progress.sys.known
        ? "progress-unknown"
        : !withinMaxLvl
          ? "beyond-client-max-lvl"
          : claimed
            ? "already-claimed"
            : reached === false
              ? "level-not-reached"
              : levelUnknownBlocked
                ? "level-unknown-single-tier-only"
                : settings.claimLevelSysReward ? "ready" : "setting-disabled",
    };
  });
}

function buildRoadEntries(config, progress, settings) {
  return config.nodes.map((node) => {
    const claimed = progress.roadGrow.known && progress.roadGrow.claimedNodeIds.has(node.id);
    const reached = progress.roadGrow.currentLevel == null
      ? null
      : node.level <= progress.roadGrow.currentLevel;
    const claimable = progress.roadGrow.known
      && settings.claimRoadGrowReward
      && !claimed
      && reached === true;
    return {
      id: node.id,
      level: node.level,
      desc: node.desc,
      items: node.items,
      itemsText: describeLevelRewardItems(node.items),
      claimed,
      reached,
      claimable,
      reason: !progress.roadGrow.known
        ? "progress-unknown"
        : claimed
          ? "already-claimed"
          : reached == null
            ? "level-unknown"
            : !reached
              ? "level-not-reached"
              : settings.claimRoadGrowReward ? "ready" : "setting-disabled",
    };
  });
}

function toSysAction(config, entry) {
  return {
    kind: "levelTaskSys",
    iface: LEVEL_REWARD_IFACES.taskSysLevel,
    args: { classify: config.classify, lvl: entry.tier },
    key: `levelTaskSys:${entry.tier}`,
    tier: entry.tier,
    items: entry.items,
    itemsText: entry.itemsText,
    reason: "level-task-tier-unclaimed",
  };
}

function toRoadAction(entry) {
  return {
    kind: "roadGrow",
    iface: LEVEL_REWARD_IFACES.roadGrowRecv,
    args: { id: entry.id },
    key: `roadGrow:${entry.id}`,
    tier: entry.level,
    nodeId: entry.id,
    desc: entry.desc,
    items: entry.items,
    itemsText: entry.itemsText,
    reason: "road-grow-node-unclaimed",
  };
}

export function createLevelRewardClaimTracker() {
  return { claimed: new Set(), cooldownUntil: new Map() };
}

function isActionBlocked(action, tracker, nowMs) {
  if (!tracker) return false;
  if (tracker.claimed?.has(action.key)) return true;
  const until = tracker.cooldownUntil?.get(action.key);
  return Number.isFinite(until) && until > nowMs;
}

/**
 * 纯函数：算「本轮可补领清单」。
 * 已领判定：lvlRwds/recvMap 缺失 => unknown => 一律不领；存在但为空 => 视为全部未领。
 */
export function summarizeLevelRewardStatus(sync, options = {}) {
  const config = options.config || loadLevelRewardConfig(options.configPath);
  const settings = resolveLevelRewardSettings(options.settings);
  const nowMs = toNumber(options.nowMs, Date.now());
  const tracker = options.tracker || null;
  const maxActions = toNumber(options.maxPerRound, DEFAULT_MAX_CLAIMS_PER_ROUND);
  const progress = getLevelRewardProgress(sync, { classify: config.classify });
  const levelSys = buildSysEntries(config, progress, settings);
  const roadGrow = buildRoadEntries(config, progress, settings);
  const candidates = [
    ...levelSys.filter((entry) => entry.claimable).map((entry) => toSysAction(config, entry)),
    ...roadGrow.filter((entry) => entry.claimable).map((entry) => toRoadAction(entry)),
  ];
  const actions = candidates.filter((action) => !isActionBlocked(action, tracker, nowMs));
  const limited = maxActions != null && maxActions >= 0
    ? actions.slice(0, Math.floor(maxActions))
    : actions;
  const sysProgressKnown = progress.sys.known;
  const roadProgressKnown = progress.roadGrow.known;
  let status = "idle";
  let statusText = "暂无可补领档位";
  if (!config.available) {
    status = "unavailable";
    statusText = "缺少等级奖励配置";
  } else if (!sysProgressKnown && !roadProgressKnown) {
    status = "unknown";
    statusText = "等级奖励进度未知，保守不领";
  } else if (limited.length) {
    status = "ready";
    statusText = `可补领 ${limited.length} 项`;
  }
  return {
    configAvailable: config.available,
    configSourcePath: config.sourcePath,
    maxLvl: config.maxLvl,
    classify: config.classify,
    settings,
    levelSys,
    roadGrow,
    candidates,
    actions: limited,
    pendingCount: limited.length,
    candidateCount: candidates.length,
    sysProgressKnown,
    roadProgressKnown,
    sysLevel: progress.sys.level,
    currentLevel: progress.roadGrow.currentLevel,
    currentLevelSource: progress.roadGrow.levelSource,
    status,
    statusText,
  };
}

export function getAutoClaimLevelRewardActions(status, options = {}) {
  if (!Array.isArray(status?.actions)) return [];
  const maxActions = toNumber(options.maxActions, null);
  const actions = status.actions.map((action) => ({ ...action }));
  return maxActions != null && maxActions >= 0 ? actions.slice(0, Math.floor(maxActions)) : actions;
}

/** 只发一次领取请求；失败返回 {ok:false,error}，不抛（与 video-reward 的注入式 helper 一致）。 */
export async function claimLevelRewardAction({ action, request } = {}) {
  if (typeof request !== "function") throw new Error("request function is required");
  if (!action?.iface) throw new Error("level reward action iface is required");
  try {
    const result = await request(action.iface, action.args || {}, `${action.iface} failed`);
    return { ok: true, action, result, value: result?.value ?? null };
  } catch (error) {
    return { ok: false, action, error };
  }
}

/**
 * 单轮补领：计划 -> 逐条请求 -> 成功记账/失败进入 10 分钟冷却。
 * request/log/tracker 全部注入，便于 dryrun 接线与单测（mock request）复用同一实现。
 */
export async function runLevelRewardClaimRound(options = {}) {
  const { request, log } = options;
  const emit = typeof log === "function" ? log : () => {};
  const nowMs = toNumber(options.nowMs, Date.now());
  const tracker = options.tracker || createLevelRewardClaimTracker();
  const mergeSync = typeof options.mergeSync === "function" ? options.mergeSync : null;
  let sync = options.sync ?? null;
  const status = summarizeLevelRewardStatus(sync, {
    config: options.config,
    configPath: options.configPath,
    settings: options.settings,
    maxPerRound: options.maxPerRound,
    tracker,
    nowMs,
  });
  const bothDisabled = !status.settings.claimLevelSysReward
    && !status.settings.claimRoadGrowReward;
  if (bothDisabled) {
    // 两个开关都关时必须**一个请求都不发**（含不订阅 sync），只留一行诊断日志。
    // 这条与 video-reward 的历史教训直接相关：状态文档显示「关」但代码照发。
    emit({
      step: "levelRewardPlan",
      cycle: options.cycle ?? null,
      status: "disabled",
      statusText: "等级奖励补领已关闭（默认关闭，待实机验证）",
      sysProgressKnown: status.sysProgressKnown,
      roadProgressKnown: status.roadProgressKnown,
      sysLevel: status.sysLevel,
      currentLevel: status.currentLevel,
      maxLvl: status.maxLvl,
      candidateCount: 0,
      planCount: 0,
      claimLevelSysReward: false,
      claimRoadGrowReward: false,
      candidates: [],
    });
    return {
      status: { ...status, status: "disabled", statusText: "等级奖励补领已关闭（默认关闭，待实机验证）", candidates: [], actions: [], pendingCount: 0 },
      syncValue: sync,
      claimed: [],
      failed: [],
      claimedCount: 0,
      failedCount: 0,
      disabled: true,
    };
  }
  emit({
    step: "levelRewardPlan",
    cycle: options.cycle ?? null,
    status: status.status,
    statusText: status.statusText,
    sysProgressKnown: status.sysProgressKnown,
    roadProgressKnown: status.roadProgressKnown,
    sysLevel: status.sysLevel,
    currentLevel: status.currentLevel,
    maxLvl: status.maxLvl,
    candidateCount: status.candidateCount,
    planCount: status.pendingCount,
    claimLevelSysReward: status.settings.claimLevelSysReward,
    claimRoadGrowReward: status.settings.claimRoadGrowReward,
    candidates: status.candidates.map((action) => ({
      kind: action.kind,
      tier: action.tier,
      nodeId: action.nodeId ?? null,
      iface: action.iface,
      args: action.args,
      items: action.itemsText,
    })),
  });
  const claimed = [];
  const failed = [];
  for (const action of status.actions) {
    const outcome = await claimLevelRewardAction({ action, request });
    if (outcome.ok) {
      claimed.push(action);
      tracker.claimed.add(action.key);
      tracker.cooldownUntil.delete(action.key);
      if (mergeSync && isPlainObject(outcome.value)) sync = mergeSync(sync, outcome.value);
      emit({
        step: "levelRewardClaim",
        cycle: options.cycle ?? null,
        kind: action.kind,
        tier: action.tier,
        nodeId: action.nodeId ?? null,
        iface: action.iface,
        args: action.args,
        items: action.itemsText,
        dsName: outcome.result?.dsName ?? null,
        err: null,
      });
      continue;
    }
    failed.push(action);
    tracker.cooldownUntil.set(action.key, nowMs + LEVEL_REWARD_FAILURE_COOLDOWN_MS);
    emit({
      step: "levelRewardClaimFailed",
      cycle: options.cycle ?? null,
      kind: action.kind,
      tier: action.tier,
      nodeId: action.nodeId ?? null,
      iface: action.iface,
      args: action.args,
      cooldownMs: LEVEL_REWARD_FAILURE_COOLDOWN_MS,
      message: String(outcome.error?.message || outcome.error),
    });
  }
  return {
    status,
    syncValue: sync,
    claimed,
    failed,
    claimedCount: claimed.length,
    failedCount: failed.length,
  };
}
