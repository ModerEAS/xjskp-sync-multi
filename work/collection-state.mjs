import fs from "node:fs";

import { decodeConfigRows, findConfigTable } from "./flower-level-config.mjs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";

// 花艺三线「达档即领」奖励（纯到达型：经验随正常玩法自动累积，玩家只需要点领取）。
// 取证：docs/specs/2026-12-09-gameplay-handbook/growth-and-social.md §3.1~§3.3 / §7.2，
//       docs/specs/2026-12-08-interface-line-inventory/spec.md §2.2 #25、§3.2；
//       共享文件改动清单见 runtime/tmp/shared-patch/collection-impl.md。
//   配置表：c_flowerCollect，type 11 花农线 / 12 收藏线 / 13 花艺创作线，各 53 行（lvl 0..52）。
//     lvl 0 是占位档无奖励，真正可领的是后面 52 档；奖励道具集合（三线实解）=
//     {1 元宝, 1001 加速卡, 7 水滴, 11 金币, 7002..7055 / 7021..7058 / 7041..7147 称号}，
//     **不含经验道具 2**，所以到达型奖励不需要过经验布防。
//   接口：gs.collectRwd.recv，IArg = {type}（不是 {id}）。客户端证据：G.CollectRwdMgr.recv(type)
//     -> request2("gs.collectRwd.recv",{type:t})；IArg：G.GS.collectRwdIface.IArg_recv {type:0}。
//   服务端账本：sync.collectRwdTot.rwdMap[type] = ICollectRwd
//     { uid, type, lvl, exp, recvIds, uTime, cTime, artCreateRwdList }（G.ICollectRwd）。
//   可领判定复刻客户端红点 G.Red_album.checkRwd：exp >= 本档 exp && 本档 exp > 0 && 本档 id 不在 recvIds。
//     客户端 isCanRecv 用的是 exp > 下一档门槛（严格大于），红点用 >=；本模块按红点口径，偏保守。
//
// 失败关闭（fail-closed）：账本里没有该 type 或 recvIds 不是数组 => known=false => 整轮 0 动作。
// 请求纪律：每个 type 每轮最多 DEFAULT_COLLECTION_MAX_CLAIMS_PER_ROUND 个动作；失败 10 分钟冷却；
// 领取成功后立刻用返回的同步包核对账本——核对不出结果就不再重试该 type（宁可漏一轮也不重发）。
export const COLLECTION_RWD_IFACES = Object.freeze({
  recv: "gs.collectRwd.recv",
});

export const COLLECTION_RWD_TABLE = "c_flowerCollect";
export const DEFAULT_COLLECTION_TYPES = Object.freeze([11, 12, 13]);
export const DEFAULT_COLLECTION_MAX_CLAIMS_PER_ROUND = 5;
export const COLLECTION_CLAIM_FAILURE_COOLDOWN_MS = 10 * 60 * 1000;

// 同步包里账本可能出现的位置（^ 前缀是 dollar 兜底，与 benefit-box-state.mjs 的 STATE_PATHS 写法一致）。
const STATE_PATHS = Object.freeze([
  ["collectRwdTot", "rwdMap"],
  ["$collectRwdTot", "rwdMap"],
  ["rwdMap"],
]);

// 仅用于日志/状态展示；奖励组成始终来自配置表，不参与任何发放判断。
const ITEM_LABELS = Object.freeze({
  1: "元宝", 2: "经验", 7: "水滴", 11: "金币", 957: "随机培育材料", 1001: "加速卡", 1002: "花坊币",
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

export function describeCollectionItems(items) {
  return (Array.isArray(items) ? items : [])
    .map(([itemId, count]) => {
      const label = ITEM_LABELS[itemId];
      if (label) return `${label}×${count}`;
      if (itemId >= 7000 && itemId < 8000) return `称号${itemId}×${count}`;
      return `道具${itemId}×${count}`;
    })
    .join("+");
}

/** 汇总一组档位的道具总量：{itemId: count}。用于收益核对（三线元宝合计 7110）。 */
export function sumCollectionItems(tiers) {
  const totals = {};
  for (const tier of Array.isArray(tiers) ? tiers : []) {
    for (const [itemId, count] of tier?.items || []) {
      totals[itemId] = (totals[itemId] || 0) + count;
    }
  }
  return totals;
}

/**
 * 用「已解码的行」构造配置（测试可直接构造行，不必落地 g-data 文件）。
 * 保留 lvl 0 行（无奖励）以便跟配置表行数对齐：真实表每型 53 行、其中 52 行有奖。
 */
export function createCollectionConfig({ rows = [], sourcePath = null } = {}) {
  const byType = new Map();
  for (const row of rows) {
    if (!isPlainObject(row)) continue;
    const type = toNumber(row.type, null);
    const lvl = toNumber(row.lvl, null);
    const id = toNumber(row.id, null);
    if (type == null || type <= 0 || lvl == null || id == null) continue;
    const tier = { id, type, lvl, exp: toNumber(row.exp, 0), items: normalizeItems(row.rewards), name: row.name ?? null };
    if (!byType.has(type)) byType.set(type, []);
    byType.get(type).push(tier);
  }
  const types = [];
  const tierDefsByType = new Map();
  for (const type of [...byType.keys()].sort((left, right) => left - right)) {
    const tierDefs = byType.get(type).sort((left, right) => left.lvl - right.lvl || left.id - right.id);
    tierDefsByType.set(type, tierDefs);
    types.push({ type, tierDefs, claimableTierCount: tierDefs.filter((tier) => tier.exp > 0).length });
  }
  return {
    available: types.length > 0,
    sourcePath,
    types,
    tierDefsByType,
    reasons: types.length ? [] : ["flower-collect-tiers-missing"],
  };
}

export function loadCollectionConfig(configPath = getDefaultStaticConfigPath()) {
  const key = configPath || getDefaultStaticConfigPath();
  if (configCache.has(key)) return configCache.get(key);
  const empty = createCollectionConfig({ sourcePath: null });
  if (!fs.existsSync(key)) {
    configCache.set(key, empty);
    return empty;
  }
  let config = empty;
  try {
    const raw = JSON.parse(fs.readFileSync(key, "utf8"));
    const table = findConfigTable(raw, COLLECTION_RWD_TABLE);
    config = createCollectionConfig({
      rows: table ? decodeConfigRows(table, COLLECTION_RWD_TABLE) : [],
      sourcePath: `${key}: ${COLLECTION_RWD_TABLE}`,
    });
  } catch {
    config = empty;
  }
  configCache.set(key, config);
  return config;
}

/**
 * 开关默认关闭（待实机验证）：只有账号设置里显式 true 才开启（fail-closed）。
 * gs.collectRwd.recv 从未实机跑过——「一次 recv 只升一档」还是「一次发该线全部可领档」
 * 只有客户端/配置证据（§7.2 记的是 isCanRecv 逐档循环，但协议本身没写）。
 * 9905 实机验证通过后再改回 !== false 并配合独立迁移标记。
 */
export function resolveCollectionSettings(settings = {}) {
  return {
    claimCollectionTierReward: settings?.claimCollectionTierReward === true,
  };
}

function pickLedger(sync) {
  for (const path of STATE_PATHS) {
    let cursor = sync;
    for (const key of path) {
      if (!isPlainObject(cursor)) {
        cursor = null;
        break;
      }
      cursor = cursor[key];
      if (cursor == null) break;
    }
    if (isPlainObject(cursor)) return { rwdMap: cursor, sourcePath: path.join(".") };
  }
  return { rwdMap: null, sourcePath: null };
}

/**
 * 读单条线的账本。已知的条件（缺一不可）：
 *   - rwdMap 存在且 rwdMap[type] 是对象
 *   - rwdMap[type].recvIds 是数组（客户端 `o.recvIds || []`，非数组说明结构不对）
 *   - rwdMap[type].exp 是有限数字（否则无法判断到没到档）
 * 其余一律 known=false => 调用方必须保守跳过（一个动作都不排）。
 */
export function getCollectionLedger(sync, type) {
  const ledger = pickLedger(sync);
  const unknown = { known: false, entry: null, sourcePath: ledger.sourcePath };
  if (!ledger.rwdMap) return unknown;
  const entry = mapValue(ledger.rwdMap, type);
  const exp = isPlainObject(entry) ? toNumber(entry.exp, null) : null;
  if (exp == null || !Array.isArray(entry.recvIds)) return unknown;
  const claimedTierIds = entry.recvIds
    .map((value) => toNumber(value, null))
    .filter((value) => value != null);
  return {
    known: true,
    entry,
    sourcePath: ledger.sourcePath,
    exp,
    lvl: toNumber(entry.lvl, null),
    claimedTierIds,
    claimedIds: new Set(claimedTierIds),
  };
}

// 复刻客户端红点逻辑 G.Red_album.checkRwd：exp > 0 && 账本 exp >= 档位 exp && 档位 id 不在 recvIds。
function isTierClaimable(tier, ledger) {
  return ledger.known
    && tier.exp > 0
    && ledger.exp >= tier.exp
    && !ledger.claimedIds.has(tier.id);
}

function readCooldownUntil(type, options, nowMs) {
  const actionKey = `${COLLECTION_RWD_IFACES.recv}:${type}`;
  let until = null;
  const direct = options.cooldownUntilMs;
  if (direct instanceof Map) until = toNumber(direct.get(type), null);
  else if (isPlainObject(direct)) until = toNumber(mapValue(direct, type), null);
  if (until == null && options.tracker?.cooldownUntil instanceof Map) {
    until = toNumber(options.tracker.cooldownUntil.get(actionKey), null);
  }
  return until != null && until > nowMs ? until : null;
}

function toCollectionAction(type, tier) {
  return {
    kind: "collectionRwd",
    iface: COLLECTION_RWD_IFACES.recv,
    args: { type },
    key: `${COLLECTION_RWD_IFACES.recv}:${type}`,
    type,
    tierId: tier.id,
    tierLvl: tier.lvl,
    exp: tier.exp,
    items: tier.items,
    itemsText: describeCollectionItems(tier.items),
    reason: "collection-tier-unclaimed",
  };
}

function buildTypeEntry(config, type, ledger, options, nowMs) {
  const tierDefs = config?.tierDefsByType?.get(type) || [];
  const claimableTiers = ledger.known ? tierDefs.filter((tier) => isTierClaimable(tier, ledger)) : [];
  const cooldownUntilMs = readCooldownUntil(type, options, nowMs);
  const blocked = cooldownUntilMs != null;
  return {
    type,
    known: ledger.known,
    exp: ledger.known ? ledger.exp : null,
    lvl: ledger.known ? ledger.lvl : null,
    claimedTierIds: ledger.known ? ledger.claimedTierIds : [],
    claimableTierIds: claimableTiers.map((tier) => tier.id),
    claimableTiers,
    tierCount: tierDefs.length,
    cooldownUntilMs,
    cooldownRemainingMs: blocked ? cooldownUntilMs - nowMs : 0,
    blocked,
    sourcePath: ledger.sourcePath,
    reason: !ledger.known ? "ledger-unknown" : blocked ? "type-cooling" : "ready",
  };
}

function resolveCollectionTypes(config, options) {
  if (Array.isArray(options.types) && options.types.length) {
    return options.types.map((type) => toNumber(type, null)).filter((type) => type != null);
  }
  // 只处理本模块负责的三条线（11 花农 / 12 收藏 / 13 花艺创作）；
  // 14 初积跬步、15 品牌打卡是别的玩法，即使表里有行也不在这里碰。
  return DEFAULT_COLLECTION_TYPES.filter((type) => config?.tierDefsByType?.has(type));
}

/**
 * 纯函数：只看配置 + 同步包账本，给出每条线「到档但没领」的完整清单（不做上限截断）。
 * fail-closed 口径：三条线的账本必须**全部**已知；只要有一条线读不出来（rwdMap 缺该 type、
 * recvIds 不是数组、exp 不是数字），整轮 candidateCount 归零 —— 宁可不领，也不拿不完整的账本去猜。
 */
export function summarizeCollectionStatus(sync, options = {}) {
  const config = options.config || loadCollectionConfig(options.configPath);
  const settings = resolveCollectionSettings(options.settings);
  const nowMs = toNumber(options.nowMs, Date.now());
  const types = resolveCollectionTypes(config, options).map((type) => buildTypeEntry(
    config,
    type,
    getCollectionLedger(sync, type),
    options,
    nowMs,
  ));
  const ledgerKnown = types.every((entry) => entry.known);
  const candidates = !ledgerKnown ? [] : types.flatMap((entry) => (entry.blocked ? [] : entry.claimableTiers)
    .map((tier) => toCollectionAction(entry.type, tier)));
  const [status, statusText] = resolveStatusText(config, ledgerKnown, candidates.length);
  return {
    configAvailable: config.available,
    configSourcePath: config.sourcePath,
    settings,
    types,
    candidates,
    candidateCount: candidates.length,
    ledgerKnown,
    status,
    statusText,
  };
}

function resolveStatusText(config, ledgerKnown, candidateCount) {
  if (!config.available) return ["unavailable", "缺少花艺达档配置"];
  if (!ledgerKnown) return ["unknown", "花艺达档账本未知，保守不领"];
  if (candidateCount) return ["ready", `可领 ${candidateCount} 档`];
  return ["idle", "暂无可领档位"];
}

/**
 * 纯函数：算「本轮领取清单」。
 * 上限按 type 分别截断（每个 type 最多 maxPerRound 个动作），避免一条线挤掉其它线。
 * 开关关闭 / 配置缺失 / 账本未知 => 0 动作。
 */
export function planCollectionClaims(sync, options = {}) {
  const config = options.config || loadCollectionConfig(options.configPath);
  const settings = resolveCollectionSettings(options.settings ?? { claimCollectionTierReward: options.enabled });
  const nowMs = toNumber(options.nowMs, Date.now());
  const maxActions = toNumber(options.maxPerRound, DEFAULT_COLLECTION_MAX_CLAIMS_PER_ROUND);
  const status = summarizeCollectionStatus(sync, {
    config,
    settings,
    nowMs,
    cooldownUntilMs: options.cooldownUntilMs,
    tracker: options.tracker,
    types: options.types,
  });
  const enabled = settings.claimCollectionTierReward && config.available;
  const actions = enabled ? capActionsPerType(status.candidates, maxActions) : [];
  let statusCode = status.status;
  let statusText = status.statusText;
  if (!config.available) {
    statusCode = "unavailable";
  } else if (!settings.claimCollectionTierReward) {
    statusCode = "disabled";
    statusText = "花艺达档领取已关闭（默认关闭，待实机验证）";
  } else if (actions.length) {
    statusCode = "ready";
    statusText = `本轮计划领取 ${actions.length} 档`;
  } else if (statusCode === "ready") {
    statusCode = "idle";
    statusText = "暂无可领档位";
  }
  return {
    ...status,
    enabled: settings.claimCollectionTierReward,
    status: statusCode,
    statusText,
    actions,
    planCount: actions.length,
    pendingCount: actions.length,
    candidateCount: enabled ? status.candidateCount : 0,
  };
}

// 上限是「每个 type 各自最多 N 个」，避免一条线（比如 52 档的花农线）挤掉其它两条线。
function capActionsPerType(candidates, maxActions) {
  const limit = maxActions != null && maxActions >= 0 ? Math.floor(maxActions) : Number.POSITIVE_INFINITY;
  const usedPerType = new Map();
  const actions = [];
  for (const action of candidates) {
    const used = usedPerType.get(action.type) || 0;
    if (used >= limit) continue;
    usedPerType.set(action.type, used + 1);
    actions.push(action);
  }
  return actions;
}

export function createCollectionClaimTracker() {
  return { cooldownUntil: new Map() };
}

/** 只发一次领取请求；失败返回 {ok:false,error}，不抛（与 video-reward 的注入式 helper 一致）。 */
export async function claimCollectionTierAction({ action, request } = {}) {
  if (typeof request !== "function") throw new Error("request function is required");
  if (!action?.iface) throw new Error("collection reward action iface is required");
  try {
    const result = await request(action.iface, action.args || {}, `${action.iface} failed`);
    return { ok: true, action, result, value: result?.value ?? null };
  } catch (error) {
    return { ok: false, action, error };
  }
}

function buildPlanLog(plan, cycle, disabled) {
  return {
    step: "collectionPlan",
    cycle,
    status: disabled ? "disabled" : plan.status,
    statusText: disabled ? "花艺达档领取已关闭（默认关闭，待实机验证）" : plan.statusText,
    ledgerKnown: plan.ledgerKnown,
    types: plan.types.map((entry) => ({
      type: entry.type,
      known: entry.known,
      exp: entry.exp,
      lvl: entry.lvl,
      claimableTierIds: disabled ? [] : entry.claimableTierIds,
      cooldownRemainingMs: entry.cooldownRemainingMs,
      sourcePath: entry.sourcePath,
    })),
    candidateCount: disabled ? 0 : plan.candidateCount,
    planCount: disabled ? 0 : plan.planCount,
    claimCollectionTierReward: !disabled,
    candidates: disabled ? [] : plan.actions.map((action) => ({
      type: action.type,
      tierId: action.tierId,
      tierLvl: action.tierLvl,
      iface: action.iface,
      args: action.args,
      items: action.itemsText,
    })),
  };
}

function buildActionLog(step, action, cycle, extra) {
  return {
    step,
    cycle,
    type: action.type,
    tierId: action.tierId,
    tierLvl: action.tierLvl,
    iface: action.iface,
    args: action.args,
    ...extra,
  };
}

// 单轮领取：计划 -> 逐条请求 -> 成功记账/失败进入 10 分钟冷却。关键点是每次成功后立刻核对账本：
//   已无可领档 => 该线剩余动作跳过（不重发）；返回体核对不出（null/非对象/账本结构不对）=> 同样跳过
//   （宁可漏一轮也不重发）；请求抛错 => 该线本轮剩余动作跳过 + 10 分钟冷却。
// request/log/tracker/mergeSync 全部注入，dryrun 接线与单测（mock request）复用同一实现。
export async function runCollectionClaimRound(options = {}) {
  const { request, log } = options;
  const emit = typeof log === "function" ? log : () => {};
  const nowMs = toNumber(options.nowMs, Date.now());
  const tracker = options.tracker || createCollectionClaimTracker();
  const mergeSync = typeof options.mergeSync === "function" ? options.mergeSync : null;
  const config = options.config || loadCollectionConfig(options.configPath);
  let sync = options.sync ?? null;
  const plan = planCollectionClaims(sync, { ...options, config, tracker, nowMs });
  const settings = plan.settings;
  if (!settings.claimCollectionTierReward) {
    // 开关关闭时必须**一个请求都不发**（含不订阅 sync），只留一行诊断日志。
    emit(buildPlanLog(plan, options.cycle ?? null, true));
    return {
      status: { ...plan, status: "disabled", candidates: [], actions: [], pendingCount: 0, planCount: 0 },
      syncValue: sync,
      claimed: [],
      failed: [],
      skipped: [],
      claimedCount: 0,
      failedCount: 0,
      disabled: true,
    };
  }
  emit(buildPlanLog(plan, options.cycle ?? null, false));
  const claimed = [];
  const failed = [];
  const skipped = [];
  const typeStates = new Map();
  const stateOf = (type) => {
    if (!typeStates.has(type)) {
      typeStates.set(type, { failed: false, unverified: false, stillClaimable: null });
    }
    return typeStates.get(type);
  };
  for (const action of plan.actions) {
    const state = stateOf(action.type);
    const skipReason = state.failed
      ? "type-failed-this-round"
      : state.unverified
        ? "ledger-unverified"
        : state.stillClaimable && !state.stillClaimable.has(action.tierId)
          ? "ledger-no-longer-claimable"
          : null;
    if (skipReason) {
      skipped.push({ action, reason: skipReason });
      continue;
    }
    const outcome = await claimCollectionTierAction({ action, request });
    if (!outcome.ok) {
      failed.push(action);
      state.failed = true;
      tracker.cooldownUntil.set(action.key, nowMs + COLLECTION_CLAIM_FAILURE_COOLDOWN_MS);
      emit(buildActionLog("collectionClaimFailed", action, options.cycle ?? null, {
        cooldownMs: COLLECTION_CLAIM_FAILURE_COOLDOWN_MS,
        message: String(outcome.error?.message || outcome.error),
      }));
      continue;
    }
    claimed.push(action);
    tracker.cooldownUntil.delete(action.key);
    emit(buildActionLog("collectionClaim", action, options.cycle ?? null, {
      items: action.itemsText,
      dsName: outcome.result?.dsName ?? null,
      err: null,
    }));
    if (!mergeSync || !isPlainObject(outcome.value)) {
      state.unverified = true;
      continue;
    }
    sync = mergeSync(sync, outcome.value);
    const ledger = getCollectionLedger(sync, action.type);
    if (!ledger.known) {
      state.unverified = true;
      continue;
    }
    const tierDefs = config?.tierDefsByType?.get(action.type) || [];
    state.stillClaimable = new Set(
      tierDefs.filter((tier) => isTierClaimable(tier, ledger)).map((tier) => tier.id),
    );
  }
  return {
    status: plan,
    syncValue: sync,
    claimed,
    failed,
    skipped,
    claimedCount: claimed.length,
    failedCount: failed.length,
    disabled: false,
  };
}
