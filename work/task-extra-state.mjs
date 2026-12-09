import fs from "node:fs";

import { decodeConfigRows, findConfigTable } from "./flower-level-config.mjs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";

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
export const DEFAULT_MAX_CLAIMS_PER_ROUND = 5;
export const TASK_EXTRA_FAILURE_COOLDOWN_MS = 10 * 60 * 1000;

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;
// 仅用于日志/状态展示；奖励组成始终来自配置表，不参与任何发放判断。
const ITEM_LABELS = Object.freeze({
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

/** 服务端 uTime 可能是毫秒数、秒数或日期字符串；无法解析时返回 null。 */
function parseTimeMs(value) {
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

/**
 * 宝箱奖励归一化：实解 c_task_roadGrow.$gradeReward 的每一档是**单个** [itemId, count]
 * （如 [[11,10000],[1008,1],[1008,1],[21282,1]] 表示 4 档各一种奖励），
 * 同时兼容 [[itemId, count], ...] 的写法，两种都归一成 [[itemId, count], ...]。
 */
function normalizeBoxItems(value) {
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

function readMetaRow(rows) {
  return (Array.isArray(rows) ? rows : [])
    .find((row) => isPlainObject(row) && Object.keys(row).some((key) => key.startsWith("$"))) || null;
}

function readThreshold(row) {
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

function claimedNumberSet(map) {
  const out = new Set();
  if (!isPlainObject(map)) return out;
  for (const [key, value] of Object.entries(map)) {
    if (!value) continue;
    const number = toNumber(key, null);
    if (number != null) out.add(number);
  }
  return out;
}

function claimedIndexSet(list) {
  const out = new Set();
  for (const value of Array.isArray(list) ? list : []) {
    const number = toNumber(value, null);
    if (number != null) out.add(number);
  }
  return out;
}

/**
 * 从登录同步包里读账本（不需要额外请求）：
 *   taskTot.week.progress[3026] -> 本周活跃度；taskTot.week.recvMap -> 已领档位；
 *   taskTot.week.uTime          -> 跨周判定（不在本周 => 客户端已重置 => 进度/已领清零）
 *   roadGrow.score              -> 成长积分；roadGrow.gradeRecord -> 已领宝箱下标
 * 账本缺失 => known=false，调用方必须保守跳过（不领）。
 */
export function getTaskExtraProgress(sync, options = {}) {
  const nowMs = toNumber(options.nowMs, Date.now());
  const progressType = toNumber(options.progressType, DEFAULT_TASK_WEEK_PROGRESS_TYPE);
  const taskTot = firstObject(sync, ["taskTot", "$taskTot"]);
  const week = firstObject(taskTot, ["week", "$week"]);
  const weekKnown = isPlainObject(week);
  const progressMap = isPlainObject(week?.progress) ? week.progress : null;
  const recvMap = isPlainObject(week?.recvMap) ? week.recvMap : null;
  const sameWeek = isSameLocalWeek(week?.uTime, nowMs);
  const resetByWeek = weekKnown && sameWeek === false;
  const rawActivity = progressMap ? toNumber(mapValue(progressMap, progressType), null) : null;
  const roadGrow = firstObject(sync, ["roadGrow", "$roadGrow"]);
  const boxKnown = isPlainObject(roadGrow);
  const score = toNumber(roadGrow?.score, null);
  const gradeRecord = Array.isArray(roadGrow?.gradeRecord) ? roadGrow.gradeRecord : null;
  return {
    week: {
      known: weekKnown,
      resetByWeek,
      // 跨周 => 客户端已把 progress 清零，这里按 0 处理（不是"未知"）。
      activity: resetByWeek ? 0 : rawActivity,
      activityKnown: resetByWeek || rawActivity != null,
      claimedIds: resetByWeek ? new Set() : claimedNumberSet(recvMap),
      // 防御：schema 声明 recvMap 键是 type，客户端代码按 taskId 索引。两种写法都当已领，
      // 只会导致少领，不会重发（请求纪律优先）。
      claimedCountByType: resetByWeek ? null : toNumber(mapValue(recvMap, progressType), null),
      uTimeMs: parseTimeMs(week?.uTime),
      sourcePath: weekKnown ? "taskTot.week" : null,
    },
    roadGrow: {
      known: boxKnown,
      score,
      scoreKnown: score != null,
      claimedIdx: claimedIndexSet(gradeRecord),
      recordKnown: gradeRecord != null,
      sourcePath: boxKnown ? "roadGrow" : null,
    },
  };
}


function buildWeekEntries(config, progress, settings) {
  const week = progress.week;
  return config.week.tiers.map((tier) => {
    const claimed = week.known && (week.claimedIds.has(tier.id)
      || (tier.idx != null && week.claimedCountByType != null
        && tier.idx <= week.claimedCountByType));
    const reached = week.activityKnown ? week.activity >= tier.threshold : null;
    const claimable = week.known && week.activityKnown && settings.claimTaskWeekReward
      && !claimed && reached === true;
    return {
      taskId: tier.id,
      idx: tier.idx,
      threshold: tier.threshold,
      desc: tier.desc,
      items: tier.items,
      itemsText: tier.itemsText,
      claimed,
      reached,
      activity: week.activity,
      claimable,
      reason: !week.known
        ? "progress-unknown"
        : !week.activityKnown
          ? "activity-unknown"
          : claimed
            ? "already-claimed"
            : reached === false
              ? "activity-not-reached"
              : settings.claimTaskWeekReward ? "ready" : "setting-disabled",
    };
  });
}

function buildBoxEntries(config, progress, settings) {
  const roadGrow = progress.roadGrow;
  return config.boxes.map((box) => {
    const claimed = roadGrow.known && roadGrow.claimedIdx.has(box.idx);
    const reached = roadGrow.scoreKnown ? roadGrow.score >= box.threshold : null;
    const claimable = roadGrow.known && roadGrow.scoreKnown && roadGrow.recordKnown
      && settings.claimRoadGrowBoxReward && !claimed && reached === true;
    return {
      boxIdx: box.idx,
      threshold: box.threshold,
      items: box.items,
      itemsText: box.itemsText,
      claimed,
      reached,
      score: roadGrow.score,
      claimable,
      reason: !roadGrow.known
        ? "progress-unknown"
        : !roadGrow.scoreKnown
          ? "score-unknown"
          : !roadGrow.recordKnown
            ? "record-unknown"
            : claimed
              ? "already-claimed"
              : reached === false
                ? "score-not-reached"
                : settings.claimRoadGrowBoxReward ? "ready" : "setting-disabled",
    };
  });
}

function toWeekAction(entry) {
  return {
    kind: "taskWeek",
    iface: TASK_EXTRA_IFACES.taskWeekRecv,
    args: { id: entry.taskId },
    key: "taskWeek:" + entry.taskId,
    taskId: entry.taskId,
    threshold: entry.threshold,
    items: entry.items,
    itemsText: entry.itemsText,
    reason: "task-week-tier-unclaimed",
  };
}

function toBoxAction(entry) {
  return {
    kind: "roadGrowBox",
    iface: TASK_EXTRA_IFACES.roadGrowRecvBox,
    args: { idx: entry.boxIdx },
    key: "roadGrowBox:" + entry.boxIdx,
    boxIdx: entry.boxIdx,
    threshold: entry.threshold,
    items: entry.items,
    itemsText: entry.itemsText,
    reason: "road-grow-box-unclaimed",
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
