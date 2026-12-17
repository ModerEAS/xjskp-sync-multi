// 日常循环实测记账：口径与纯聚合（本模块无模块级可变状态；只读静态配置用既有缓存加载器）。
//
// 背景：花精华 22xxx 掉率、收获经验 harvestExp 实际到账、培育卡 1038 来源等配置里查不到，
// 只能在真实循环里逐次记录前后快照（见 docs/specs/2026-12-17-loop-stats/plan.md）。
// 约定：
//   · 本模块只做本地计算与聚合，不发任何游戏请求；
//   · 每次收获动作的增量来自同一轮同步包合并前后快照，未观测到同步时标 observed:false、不伪造增量；
//   · 「本轮净变化」= 轮末快照 − 轮初快照，包含本轮全部来源，不归因到具体动作；
//   · 全量累计常驻；明细只留最近 N 天 / N 轮 / N 次收获 / N 条卡获得（控制文件大小）。

import { loadAccountLevelRows } from "./automation-config-cache.mjs";
import { loadFlowerLevelConfig } from "./flower-level-config.mjs";
import { getGardenResourceStatus } from "./garden-state.mjs";
import { getAccountUserData } from "./garden-resource-status.mjs";

export const LOOP_MEASUREMENTS_SCHEMA_VERSION = 1;
export const LOOP_MEASUREMENTS_KIND = "loop-measurements";
export const LOOP_MEASUREMENTS_LIMITS = Object.freeze({
  recentDays: 7,
  recentRounds: 20,
  recentHarvests: 100,
  recentCardGains: 50,
});
// 顺序固定为数字升序：1001 加速卡 → 1038 培育卡；获得事件与状态视图都按此顺序输出。
export const TRACKED_CARD_ITEM_IDS = Object.freeze([1001, 1038]);
export const TRACKED_KEY_ITEM_IDS = Object.freeze({
  YUANBAO: 1,
  GOLD: 11,
  WATER_DROP: 7,
  FLOWER_SHOP_COIN: 1002,
  PEARL: 1006,
  CARD_1038: 1038,
  CARD_1001: 1001,
  GUILD_COIN: 53,
});

const ROUND_NET_NOTE = "本轮净变化 = 轮末快照 − 轮初快照，包含本轮全部来源（收获/订单/商店/心跳/邮件等），不归因到具体动作。";
const HARVEST_UNOBSERVED_NOTE = "本次收获请求成功但回包未提供可用同步数据，只计次数、不计算增量。";

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function finiteNumber(value, fallback = null) {
  if (value == null || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function finiteOrZero(value) {
  return finiteNumber(value, 0);
}

function isoOrNull(ms) {
  const n = finiteNumber(ms, null);
  return n == null ? null : new Date(n).toISOString();
}

function roundTo4(value) {
  return Number.isFinite(value) ? Number(value.toFixed(4)) : null;
}

/** 上海自然日键（YYYY-MM-DD），与游戏每日重置口径一致。 */
export function localDayKey(nowMs) {
  const n = finiteNumber(nowMs, null);
  if (n == null) return "unknown";
  const shifted = new Date(n + 8 * 60 * 60 * 1000);
  if (Number.isNaN(shifted.getTime())) return "unknown";
  return shifted.toISOString().slice(0, 10);
}

function sortedNumericEntries(entries, { nonzeroOnly = false } = {}) {
  return entries
    .filter(([id, value]) => Number.isFinite(Number(id)) && Number.isFinite(value))
    .map(([id, value]) => [String(Number(id)), value])
    .filter(([, value]) => !nonzeroOnly || value !== 0)
    .sort((a, b) => Number(a[0]) - Number(b[0]));
}

function bagSnapshot(syncValue) {
  const usrTot = syncValue?.$usrTot || syncValue?.usrTot || {};
  const data = usrTot.data || usrTot.usr || {};
  const candidates = [data.bag, data.itemMap, usrTot.bag, usrTot.itemMap];
  const bag = candidates.find((item) => isPlainObject(item)) || null;
  return { bag, bagObserved: Boolean(bag) };
}

function collectBagRange(bag, minId, maxId) {
  if (!bag) return {};
  const entries = [];
  for (const [key, raw] of Object.entries(bag)) {
    const id = Number(key);
    if (!Number.isFinite(id) || id < minId || id > maxId) continue;
    const count = finiteNumber(raw, null);
    if (count == null) continue;
    entries.push([id, count]);
  }
  return Object.fromEntries(sortedNumericEntries(entries));
}

function collectVaseMap(syncValue) {
  const vaseMap = syncValue?.vaseTot?.vaseMap;
  if (!isPlainObject(vaseMap)) return {};
  const entries = [];
  for (const [key, value] of Object.entries(vaseMap)) {
    if (!isPlainObject(value) && finiteNumber(value, null) == null) continue;
    const count = isPlainObject(value)
      ? finiteNumber(value.count ?? value.num ?? 1, 1)
      : finiteNumber(value, 0);
    if (count == null || count <= 0) continue;
    entries.push([key, count]);
  }
  return Object.fromEntries(sortedNumericEntries(entries));
}

function firstFiniteField(source, keys) {
  for (const key of keys) {
    const value = finiteNumber(source?.[key], null);
    if (value != null) return value;
  }
  return null;
}

/**
 * 从同步包提取关键资源快照。只读字段，不发请求。
 * 资源字段口径与状态文档一致：元宝/金币取 data.dmd/data.gld（缺省回退 bag[1]/bag[11]）。
 */
export function captureResourceSnapshot(syncValue, { nowMs = Date.now() } = {}) {
  const { bag, bagObserved } = bagSnapshot(syncValue);
  let resources = {};
  try {
    resources = getGardenResourceStatus(syncValue) || {};
  } catch {
    resources = {};
  }
  const userData = getAccountUserData(syncValue) || {};
  const bagValue = (id) => {
    if (!bag) return 0;
    return finiteOrZero(bag[id] ?? bag[String(id)]);
  };
  const yuanbao = finiteNumber(resources?.yuanbao?.count, null) ?? bagValue(TRACKED_KEY_ITEM_IDS.YUANBAO);
  const gold = finiteNumber(resources?.gold?.count, null) ?? bagValue(TRACKED_KEY_ITEM_IDS.GOLD);
  return {
    capturedAtMs: nowMs,
    bagObserved,
    yuanbao,
    gold,
    waterDrop: bagValue(TRACKED_KEY_ITEM_IDS.WATER_DROP),
    flowerShopCoin: finiteNumber(resources?.flowerShopCoin?.count, null) ?? bagValue(TRACKED_KEY_ITEM_IDS.FLOWER_SHOP_COIN),
    pearl: finiteNumber(resources?.pearl?.count, null) ?? bagValue(TRACKED_KEY_ITEM_IDS.PEARL),
    cards: {
      1001: bagValue(1001),
      1038: bagValue(1038),
      53: bagValue(53),
    },
    materials: collectBagRange(bag, 1400, 1499),
    essences: collectBagRange(bag, 22000, 22999),
    flowers: collectBagRange(bag, 23000, 24999),
    vases: collectVaseMap(syncValue),
    level: firstFiniteField(userData, ["lvl", "lv", "level", "usrLvl", "usrLevel"]),
    lvlExp: firstFiniteField(userData, ["lvlExp", "lvExp", "exp", "curExp", "currentExp", "usrExp"]),
    nextExp: firstFiniteField(userData, ["nextExp", "needExp", "requiredExp", "maxExp", "upExp", "levelExp"]),
  };
}

function diffNumberMaps(beforeMap, afterMap) {
  const ids = new Set([
    ...Object.keys(beforeMap || {}),
    ...Object.keys(afterMap || {}),
  ]);
  const entries = [];
  for (const id of ids) {
    const before = finiteOrZero(beforeMap?.[id]);
    const after = finiteOrZero(afterMap?.[id]);
    const delta = after - before;
    if (delta !== 0) entries.push([id, delta]);
  }
  return Object.fromEntries(sortedNumericEntries(entries));
}

function rawExperiencePoints(level, lvlExp) {
  const lvl = finiteNumber(level, null);
  const exp = finiteNumber(lvlExp, null);
  if (lvl == null || exp == null || lvl < 1) return null;
  return { level: lvl, lvlExp: exp };
}

function resolveLevelRows(levelRows) {
  if (levelRows != null) return levelRows;
  try {
    return loadAccountLevelRows();
  } catch {
    return null;
  }
}

function cumulativeExpAtLevel(level, rows) {
  if (!rows || typeof rows.get !== "function") return null;
  let total = 0;
  for (let k = 1; k < level; k += 1) {
    const threshold = finiteNumber(rows.get(k)?.exp ?? rows.get(String(k))?.exp, null);
    if (threshold == null || threshold < 0) return null;
    total += threshold;
  }
  return total;
}

/**
 * 经验增量换算：
 *   · 同级：lvlExp 直接相减，精确；
 *   · 跨级：按 c_lvl[k].exp 为各级阈值做前缀和，totalExp = Σ_{k=1}^{level-1} c_lvl[k].exp + lvlExp；
 *   · 缺少阈值或等级下降：返回 delta:null、exact:false，保留原始前后值（method 标 raw-only / level-decreased）。
 * 注意：若服务端升级时丢弃溢出经验，跨级增量会偏小；原始前后值保留以便复核。
 */
export function computeExperienceDelta(before, after, levelRows = null) {
  const beforeRaw = rawExperiencePoints(before?.level, before?.lvlExp);
  const afterRaw = rawExperiencePoints(after?.level, after?.lvlExp);
  const rawBefore = beforeRaw ? { ...beforeRaw } : { level: finiteNumber(before?.level, null), lvlExp: finiteNumber(before?.lvlExp, null) };
  const rawAfter = afterRaw ? { ...afterRaw } : { level: finiteNumber(after?.level, null), lvlExp: finiteNumber(after?.lvlExp, null) };
  if (!beforeRaw || !afterRaw) {
    return {
      before: rawBefore,
      after: rawAfter,
      delta: null,
      exact: false,
      method: "raw-only",
      note: "缺少前后等级或经验原始值，无法换算；仅保留原始前后值。",
    };
  }
  if (beforeRaw.level === afterRaw.level) {
    return {
      before: rawBefore,
      after: rawAfter,
      delta: afterRaw.lvlExp - beforeRaw.lvlExp,
      exact: true,
      method: "same-level-lvlExp-diff",
      levelUps: 0,
    };
  }
  if (afterRaw.level < beforeRaw.level) {
    return {
      before: rawBefore,
      after: rawAfter,
      delta: null,
      exact: false,
      method: "level-decreased",
      note: "等级下降，无法按阈值换算；仅保留原始前后值。",
    };
  }
  const rows = resolveLevelRows(levelRows);
  const beforeBase = cumulativeExpAtLevel(beforeRaw.level, rows);
  const afterBase = cumulativeExpAtLevel(afterRaw.level, rows);
  if (beforeBase == null || afterBase == null) {
    return {
      before: rawBefore,
      after: rawAfter,
      delta: null,
      exact: false,
      method: "raw-only",
      note: "c_lvl 缺少跨级所需级别阈值，无法精确换算；仅保留原始前后值。",
    };
  }
  return {
    before: rawBefore,
    after: rawAfter,
    delta: (afterBase + afterRaw.lvlExp) - (beforeBase + beforeRaw.lvlExp),
    exact: true,
    method: "c_lvl-threshold-sum",
    levelUps: afterRaw.level - beforeRaw.level,
    note: "按 c_lvl 各级阈值前缀和换算；若服务端升级丢弃溢出经验，则为下限（原始前后值已保留）。",
  };
}

function resolveEliteId(flowerId, flowerConfig) {
  if (flowerId == null) return null;
  try {
    const config = flowerConfig || loadFlowerLevelConfig();
    const row = config?.flowerById?.get?.(String(flowerId));
    const eliteId = finiteNumber(row?.eliteId, null);
    return eliteId;
  } catch {
    return null;
  }
}

function normalizeTargets(input) {
  const rawTargets = Array.isArray(input.targets) ? input.targets : [];
  const landIds = Array.isArray(input.landIds) ? input.landIds : [];
  let targets = rawTargets.map((item) => ({
    landId: finiteNumber(item?.landId, null),
    flowerId: finiteNumber(item?.flowerId, null),
    level: finiteNumber(item?.level, null),
  }));
  if (!targets.length && landIds.length) {
    targets = landIds.map((landId) => ({
      landId: finiteNumber(landId, null),
      flowerId: finiteNumber(input.flowerId, null),
      level: finiteNumber(input.level, null),
    }));
  }
  if (!targets.length && input.landId != null) {
    targets = [{
      landId: finiteNumber(input.landId, null),
      flowerId: finiteNumber(input.flowerId, null),
      level: finiteNumber(input.level, null),
    }];
  }
  return targets;
}

function groupTargets(targets) {
  const map = new Map();
  for (const target of targets) {
    const key = `${target.flowerId ?? "unknown"}:${target.level ?? "unknown"}`;
    let group = map.get(key);
    if (!group) {
      group = {
        flowerId: target.flowerId ?? null,
        level: target.level ?? null,
        landCount: 0,
        landIds: [],
      };
      map.set(key, group);
    }
    group.landCount += 1;
    if (target.landId != null) group.landIds.push(target.landId);
  }
  return [...map.values()].sort((a, b) => {
    const leftFlower = a.flowerId ?? Number.MAX_SAFE_INTEGER;
    const rightFlower = b.flowerId ?? Number.MAX_SAFE_INTEGER;
    if (leftFlower !== rightFlower) return leftFlower - rightFlower;
    const leftLevel = a.level ?? Number.MAX_SAFE_INTEGER;
    const rightLevel = b.level ?? Number.MAX_SAFE_INTEGER;
    return leftLevel - rightLevel;
  });
}

function unobservedExperience(before, after) {
  return {
    before: {
      level: finiteNumber(before?.level, null),
      lvlExp: finiteNumber(before?.lvlExp, null),
      nextExp: finiteNumber(before?.nextExp, null),
    },
    after: {
      level: finiteNumber(after?.level, null),
      lvlExp: finiteNumber(after?.lvlExp, null),
      nextExp: finiteNumber(after?.nextExp, null),
    },
    delta: null,
    exact: false,
    method: "unobserved",
    note: HARVEST_UNOBSERVED_NOTE,
  };
}

function buildTargetGroups({ groups, before, after, observed, flowerDeltas, essenceDeltas, goldDelta, expDelta, expExact, flowerConfig }) {
  const flowerGroupCount = new Map();
  for (const group of groups) {
    if (group.flowerId == null) continue;
    flowerGroupCount.set(group.flowerId, (flowerGroupCount.get(group.flowerId) || 0) + 1);
  }
  const essenceGroupCount = new Map();
  const essenceIds = groups.map((group) => resolveEliteId(group.flowerId, flowerConfig));
  for (const essenceId of essenceIds) {
    if (essenceId == null) continue;
    essenceGroupCount.set(essenceId, (essenceGroupCount.get(essenceId) || 0) + 1);
  }
  const singleTargetGroup = groups.length === 1;
  return groups.map((group, index) => {
    const flowerId = group.flowerId;
    const flowerAmbiguous = flowerId != null && (flowerGroupCount.get(flowerId) || 0) > 1;
    const beforeFlower = flowerId == null ? null : finiteOrZero(before?.flowers?.[flowerId]);
    const afterFlower = flowerId == null ? null : finiteOrZero(after?.flowers?.[flowerId]);
    const flowerDelta = !observed || flowerId == null || flowerAmbiguous
      ? null
      : finiteOrZero(flowerDeltas?.[flowerId]);
    const essenceId = essenceIds[index];
    const essenceAmbiguous = essenceId != null && (essenceGroupCount.get(essenceId) || 0) > 1;
    const beforeEssence = essenceId == null ? null : finiteOrZero(before?.essences?.[essenceId]);
    const afterEssence = essenceId == null ? null : finiteOrZero(after?.essences?.[essenceId]);
    const essenceDelta = !observed || essenceId == null || essenceAmbiguous
      ? null
      : finiteOrZero(essenceDeltas?.[essenceId]);
    return {
      flowerId,
      level: group.level,
      landCount: group.landCount,
      landIds: [...group.landIds],
      before: observed && flowerId != null ? beforeFlower : null,
      after: observed && flowerId != null ? afterFlower : null,
      delta: flowerDelta,
      deltaExact: observed && flowerId != null && !flowerAmbiguous,
      flowerDeltaAmbiguous: flowerAmbiguous,
      essence: {
        essenceId,
        before: observed && essenceId != null ? beforeEssence : null,
        after: observed && essenceId != null ? afterEssence : null,
        delta: essenceDelta,
        ambiguous: essenceAmbiguous,
      },
      goldDelta: singleTargetGroup && observed ? goldDelta : null,
      experienceDelta: singleTargetGroup && observed ? expDelta : null,
      experienceExact: singleTargetGroup && observed ? expExact : null,
    };
  });
}

/**
 * 纯函数：用合并前后快照构造一次收获动作明细。
 * before/after 为 captureResourceSnapshot 的结果；observed=false 或快照缺 bag 时不算增量。
 */
export function buildHarvestRecord(input = {}) {
  const nowMs = finiteNumber(input.nowMs, Date.now());
  const before = input.before || null;
  const after = input.after || null;
  const observed = input.observed !== false
    && Boolean(before && after)
    && before.bagObserved !== false
    && after.bagObserved !== false;
  const targets = normalizeTargets(input);
  const groups = groupTargets(targets);
  const flowerDeltas = observed ? diffNumberMaps(before.flowers, after.flowers) : {};
  const essenceDeltas = observed ? diffNumberMaps(before.essences, after.essences) : {};
  const materialDeltas = observed ? diffNumberMaps(before.materials, after.materials) : {};
  // 1038 培育卡 / 1001 加速卡；53 公会币不是卡，不混进 cardBagDelta（另记 guildCoin）。
  const cardDeltas = observed
    ? diffNumberMaps(
      {
        1001: before.cards?.[1001] ?? before.cards?.["1001"],
        1038: before.cards?.[1038] ?? before.cards?.["1038"],
      },
      {
        1001: after.cards?.[1001] ?? after.cards?.["1001"],
        1038: after.cards?.[1038] ?? after.cards?.["1038"],
      },
    )
    : {};
  const vaseDeltas = observed ? diffNumberMaps(before.vases, after.vases) : {};
  const gold = observed
    ? { before: before.gold, after: after.gold, delta: after.gold - before.gold }
    : { before: null, after: null, delta: null };
  const experience = observed
    ? (() => {
      const computed = computeExperienceDelta(
        { level: before.level, lvlExp: before.lvlExp },
        { level: after.level, lvlExp: after.lvlExp },
        input.levelRows ?? null,
      );
      return {
        before: { level: before.level, lvlExp: before.lvlExp, nextExp: before.nextExp ?? null },
        after: { level: after.level, lvlExp: after.lvlExp, nextExp: after.nextExp ?? null },
        delta: computed.delta,
        exact: computed.exact,
        method: computed.method,
        ...(computed.levelUps != null ? { levelUps: computed.levelUps } : {}),
        ...(computed.note ? { note: computed.note } : {}),
      };
    })()
    : unobservedExperience(before, after);
  const targetFlowers = buildTargetGroups({
    groups,
    before,
    after,
    observed,
    flowerDeltas,
    essenceDeltas,
    goldDelta: gold.delta,
    expDelta: experience.delta,
    expExact: experience.exact,
    flowerConfig: input.flowerConfig,
  });
  const scalar = (key) => (observed
    ? { before: before[key] ?? null, after: after[key] ?? null, delta: (after[key] ?? 0) - (before[key] ?? 0) }
    : { before: null, after: null, delta: null });
  return {
    kind: "harvest",
    source: input.source || "land",
    iface: input.iface || null,
    cycle: finiteNumber(input.cycle, null),
    atMs: nowMs,
    at: isoOrNull(nowMs),
    dayKey: localDayKey(nowMs),
    observed,
    targets,
    singleTargetGroup: groups.length === 1,
    gold,
    experience,
    targetFlowers,
    targetEssences: targetFlowers
      .filter((group) => group.essence.essenceId != null)
      .map((group) => ({
        flowerId: group.flowerId,
        level: group.level,
        ...group.essence,
      })),
    flowerBagDelta: flowerDeltas,
    essenceBagDelta: essenceDeltas,
    materialBagDelta: materialDeltas,
    cardBagDelta: cardDeltas,
    vaseBagDelta: vaseDeltas,
    guildCoin: observed
      ? {
        before: finiteOrZero(before.cards?.[53] ?? before.cards?.["53"]),
        after: finiteOrZero(after.cards?.[53] ?? after.cards?.["53"]),
        delta: finiteOrZero(after.cards?.[53] ?? after.cards?.["53"]) - finiteOrZero(before.cards?.[53] ?? before.cards?.["53"]),
      }
      : { before: null, after: null, delta: null },
    waterDrop: scalar("waterDrop"),
    yuanbao: scalar("yuanbao"),
    flowerShopCoin: scalar("flowerShopCoin"),
    pearl: scalar("pearl"),
    ...(observed ? {} : { note: HARVEST_UNOBSERVED_NOTE }),
  };
}

function ensureDayBucket(stats, dayKey, atMs) {
  const key = dayKey || "unknown";
  if (!stats.recentDays[key]) {
    stats.recentDays[key] = {
      dayKey: key,
      firstAtMs: null,
      lastAtMs: null,
      harvestActions: 0,
      harvestLandCount: 0,
      goldDelta: 0,
      experienceDelta: 0,
      experienceExactCount: 0,
      experienceUnknownCount: 0,
      essenceDrops: {},
      cardGains: {},
      rounds: 0,
    };
  }
  const bucket = stats.recentDays[key];
  const at = finiteNumber(atMs, null);
  if (at != null) {
    if (bucket.firstAtMs == null || at < bucket.firstAtMs) bucket.firstAtMs = at;
    if (bucket.lastAtMs == null || at > bucket.lastAtMs) bucket.lastAtMs = at;
  }
  return bucket;
}

function ensureByFlowerRow(stats, key, flowerId, level, atMs, essenceId = null) {
  if (!stats.byFlower[key]) {
    stats.byFlower[key] = {
      flowerId: finiteNumber(flowerId, null),
      level: finiteNumber(level, null),
      harvestCount: 0,
      actionCount: 0,
      landCount: 0,
      flowerDelta: 0,
      flowerDeltaAttributedActions: 0,
      flowerDeltaUnattributedActions: 0,
      essenceId: finiteNumber(essenceId, null),
      essenceDelta: 0,
      essenceDropAmount: 0,
      essenceDropCount: 0,
      essenceObservedActions: 0,
      essenceAmbiguousActions: 0,
      goldDelta: 0,
      goldAttributedActions: 0,
      expDelta: 0,
      expAttributedActions: 0,
      expExactActions: 0,
      expUnknownActions: 0,
      firstAtMs: finiteNumber(atMs, null),
      lastAtMs: finiteNumber(atMs, null),
    };
  }
  return stats.byFlower[key];
}

function ensureEssenceDrop(stats, essenceId, atMs) {
  const key = String(essenceId);
  if (!stats.totals.essenceDrops[key]) {
    stats.totals.essenceDrops[key] = {
      dropCount: 0,
      amount: 0,
      netDelta: 0,
      firstAtMs: finiteNumber(atMs, null),
      lastAtMs: finiteNumber(atMs, null),
    };
  }
  return stats.totals.essenceDrops[key];
}

function ensureCardGainEntry(stats, itemId, atMs, source) {
  const key = String(itemId);
  if (!stats.totals.cardGains[key]) {
    stats.totals.cardGains[key] = {
      gains: 0,
      amount: 0,
      firstAtMs: finiteNumber(atMs, null),
      lastAtMs: finiteNumber(atMs, null),
      lastSource: source || null,
    };
  }
  return stats.totals.cardGains[key];
}

function touchStats(stats, atMs) {
  const at = finiteNumber(atMs, null);
  if (at != null) {
    const current = stats.updatedAt ? Date.parse(stats.updatedAt) : NaN;
    if (!Number.isFinite(current) || at >= current) stats.updatedAt = new Date(at).toISOString();
  }
  return stats;
}

export function createEmptyLoopMeasurements({ nowMs = Date.now() } = {}) {
  const iso = isoOrNull(nowMs);
  return {
    schemaVersion: LOOP_MEASUREMENTS_SCHEMA_VERSION,
    kind: LOOP_MEASUREMENTS_KIND,
    createdAt: iso,
    updatedAt: iso,
    firstObservedAtMs: 0,
    lastObservedAtMs: 0,
    observedDayKeys: [],
    lastObservedCards: {},
    totals: {
      harvestActions: 0,
      harvestLandCount: 0,
      harvestBySource: { land: 0, fmlLand: 0 },
      harvestTargetUnknownActions: 0,
      goldDelta: 0,
      experienceDelta: 0,
      experienceExactCount: 0,
      experienceUnknownCount: 0,
      essenceDrops: {},
      cardGains: {},
      roundsObserved: 0,
      observationDays: 0,
    },
    byFlower: {},
    recentDays: {},
    recentRounds: [],
    recentHarvests: [],
    recentCardGains: [],
  };
}

function ensureStatsShape(stats) {
  if (!isPlainObject(stats)) return createEmptyLoopMeasurements();
  const empty = createEmptyLoopMeasurements({ nowMs: Date.now() });
  stats.schemaVersion = LOOP_MEASUREMENTS_SCHEMA_VERSION;
  stats.kind = LOOP_MEASUREMENTS_KIND;
  stats.createdAt ||= empty.createdAt;
  stats.updatedAt ||= empty.updatedAt;
  stats.firstObservedAtMs = finiteOrZero(stats.firstObservedAtMs);
  stats.lastObservedAtMs = finiteOrZero(stats.lastObservedAtMs);
  if (!Array.isArray(stats.observedDayKeys)) stats.observedDayKeys = [];
  if (!isPlainObject(stats.lastObservedCards)) stats.lastObservedCards = {};
  if (!isPlainObject(stats.totals)) stats.totals = {};
  const t = stats.totals;
  t.harvestActions = finiteOrZero(t.harvestActions);
  t.harvestLandCount = finiteOrZero(t.harvestLandCount);
  if (!isPlainObject(t.harvestBySource)) t.harvestBySource = {};
  t.harvestBySource.land = finiteOrZero(t.harvestBySource.land);
  t.harvestBySource.fmlLand = finiteOrZero(t.harvestBySource.fmlLand);
  t.harvestTargetUnknownActions = finiteOrZero(t.harvestTargetUnknownActions);
  t.goldDelta = finiteOrZero(t.goldDelta);
  t.experienceDelta = finiteOrZero(t.experienceDelta);
  t.experienceExactCount = finiteOrZero(t.experienceExactCount);
  t.experienceUnknownCount = finiteOrZero(t.experienceUnknownCount);
  if (!isPlainObject(t.essenceDrops)) t.essenceDrops = {};
  if (!isPlainObject(t.cardGains)) t.cardGains = {};
  t.roundsObserved = finiteOrZero(t.roundsObserved);
  t.observationDays = Math.max(finiteOrZero(t.observationDays), stats.observedDayKeys.length);
  if (!isPlainObject(stats.byFlower)) stats.byFlower = {};
  if (!isPlainObject(stats.recentDays)) stats.recentDays = {};
  if (!Array.isArray(stats.recentRounds)) stats.recentRounds = [];
  if (!Array.isArray(stats.recentHarvests)) stats.recentHarvests = [];
  if (!Array.isArray(stats.recentCardGains)) stats.recentCardGains = [];
  return stats;
}

export function pruneLoopMeasurements(stats, limits = LOOP_MEASUREMENTS_LIMITS) {
  const effective = { ...LOOP_MEASUREMENTS_LIMITS, ...(limits || {}) };
  if (!isPlainObject(stats)) return stats;
  const dayKeys = Object.keys(stats.recentDays || {}).sort();
  const keepDays = new Set(dayKeys.slice(-Math.max(0, effective.recentDays)));
  for (const key of dayKeys) {
    if (!keepDays.has(key)) delete stats.recentDays[key];
  }
  if (Array.isArray(stats.recentRounds)) {
    stats.recentRounds = stats.recentRounds.slice(-Math.max(0, effective.recentRounds));
  }
  if (Array.isArray(stats.recentHarvests)) {
    stats.recentHarvests = stats.recentHarvests.slice(-Math.max(0, effective.recentHarvests));
  }
  if (Array.isArray(stats.recentCardGains)) {
    stats.recentCardGains = stats.recentCardGains.slice(-Math.max(0, effective.recentCardGains));
  }
  return stats;
}

/** 把一次收获明细累加进全量统计与最近明细。返回同一个 stats。 */
export function applyHarvestRecord(stats, record, { limits = LOOP_MEASUREMENTS_LIMITS } = {}) {
  ensureStatsShape(stats);
  const t = stats.totals;
  const observed = record?.observed === true;
  const atMs = finiteNumber(record?.atMs, Date.now());
  const targets = Array.isArray(record?.targets) ? record.targets : [];
  const landCount = Math.max(1, targets.length);
  const dayKey = record?.dayKey || localDayKey(atMs);
  const bucket = ensureDayBucket(stats, dayKey, atMs);
  t.harvestActions += 1;
  t.harvestLandCount += landCount;
  const source = record?.source || "land";
  t.harvestBySource[source] = finiteOrZero(t.harvestBySource[source]) + 1;
  if (!targets.length || targets.some((item) => item?.flowerId == null)) {
    t.harvestTargetUnknownActions += 1;
  }
  bucket.harvestActions += 1;
  bucket.harvestLandCount += landCount;

  if (observed) {
    const goldDelta = finiteNumber(record.gold?.delta, 0);
    t.goldDelta += goldDelta;
    bucket.goldDelta += goldDelta;
    if (record.experience?.exact === true && finiteNumber(record.experience.delta, null) != null) {
      const expDelta = finiteNumber(record.experience.delta, 0);
      t.experienceDelta += expDelta;
      t.experienceExactCount += 1;
      bucket.experienceDelta += expDelta;
      bucket.experienceExactCount += 1;
    } else {
      t.experienceUnknownCount += 1;
      bucket.experienceUnknownCount += 1;
    }
    for (const [essenceId, rawDelta] of Object.entries(record.essenceBagDelta || {})) {
      const delta = finiteNumber(rawDelta, 0);
      if (delta === 0) continue;
      const entry = ensureEssenceDrop(stats, essenceId, atMs);
      entry.netDelta += delta;
      entry.lastAtMs = atMs;
      if (delta > 0) {
        entry.dropCount += 1;
        entry.amount += delta;
        if (!isPlainObject(bucket.essenceDrops[essenceId])) {
          bucket.essenceDrops[essenceId] = { amount: 0, dropCount: 0 };
        }
        bucket.essenceDrops[essenceId].amount += delta;
        bucket.essenceDrops[essenceId].dropCount += 1;
      }
    }
  } else {
    // 回包没有可用同步数据：经验实际到账未知，计入 unknown 样本（不伪造增量）。
    t.experienceUnknownCount += 1;
    bucket.experienceUnknownCount += 1;
  }

  const groups = Array.isArray(record?.targetFlowers) ? record.targetFlowers : [];
  for (const group of groups) {
    const key = `${group.flowerId ?? "unknown"}:${group.level ?? "unknown"}`;
    const essenceId = finiteNumber(group.essence?.essenceId, null);
    const row = ensureByFlowerRow(stats, key, group.flowerId, group.level, atMs, essenceId);
    if (essenceId != null && row.essenceId == null) row.essenceId = essenceId;
    row.actionCount += 1;
    row.harvestCount += finiteOrZero(group.landCount);
    row.landCount += finiteOrZero(group.landCount);
    if (atMs < finiteOrZero(row.firstAtMs) || row.firstAtMs == null) row.firstAtMs = atMs;
    if (atMs > finiteOrZero(row.lastAtMs) || row.lastAtMs == null) row.lastAtMs = atMs;
    if (!observed) continue;
    if (finiteNumber(group.delta, null) != null) {
      row.flowerDelta += finiteNumber(group.delta, 0);
      row.flowerDeltaAttributedActions += 1;
    } else if (group.flowerId != null) {
      row.flowerDeltaUnattributedActions += 1;
    }
    if (essenceId != null) {
      if (group.essence?.ambiguous === true) row.essenceAmbiguousActions += 1;
      if (finiteNumber(group.essence?.delta, null) != null) {
        const essenceDelta = finiteNumber(group.essence.delta, 0);
        row.essenceObservedActions += 1;
        row.essenceDelta += essenceDelta;
        if (essenceDelta > 0) {
          row.essenceDropCount += 1;
          row.essenceDropAmount += essenceDelta;
        }
      }
    }
    if (finiteNumber(group.goldDelta, null) != null) {
      row.goldDelta += finiteNumber(group.goldDelta, 0);
      row.goldAttributedActions += 1;
    }
    if (finiteNumber(group.experienceDelta, null) != null) {
      row.expDelta += finiteNumber(group.experienceDelta, 0);
      row.expAttributedActions += 1;
      if (group.experienceExact === true) row.expExactActions += 1;
      else row.expUnknownActions += 1;
    } else if (record?.singleTargetGroup === true && group.goldDelta != null) {
      row.expUnknownActions += 1;
    }
  }

  stats.recentHarvests.push(record);
  pruneLoopMeasurements(stats, limits);
  touchStats(stats, atMs);
  return record;
}

/**
 * 一次完整收获记账：优先用传入的 before/after 快照；否则用 beforeSync/afterSync 现取快照；
 * 累积到 stats、更新卡获得基线、裁剪明细。返回收获记录。
 */
export function recordHarvestMeasurement(stats, input = {}, options = {}) {
  const limits = options.limits || input.limits || LOOP_MEASUREMENTS_LIMITS;
  const nowMs = finiteNumber(input.nowMs ?? options.nowMs, Date.now());
  let before = input.before || null;
  let after = input.after || null;
  if ((!before || !after) && input.beforeSync != null) {
    before = captureResourceSnapshot(input.beforeSync, { nowMs });
  }
  if ((!after) && input.afterSync != null) {
    after = captureResourceSnapshot(input.afterSync, { nowMs });
  }
  const observed = input.observed !== false;
  const record = buildHarvestRecord({
    ...input,
    before,
    after,
    observed,
    nowMs,
    limits,
  });
  applyHarvestRecord(stats, record, { limits });
  if (after) {
    observeLoopSnapshot(stats, after, {
      nowMs,
      cycle: record.cycle,
      source: "harvest",
      step: record.source,
      limits,
    });
  }
  return record;
}

/**
 * 观测一次同步快照：记录观察日、检测 1038/1001 数量增加（基线首次只建立、减少只更新基线）。
 * 返回 { cardGains, dayKey, newDay, changed }。
 */
export function observeLoopSnapshot(stats, snapshot, meta = {}) {
  ensureStatsShape(stats);
  const limits = meta.limits || LOOP_MEASUREMENTS_LIMITS;
  const atMs = finiteNumber(meta.nowMs, Date.now());
  const dayKey = localDayKey(atMs);
  const cardGains = [];
  const wasFirstObserved = stats.firstObservedAtMs === 0;
  let newDay = false;
  let changed = wasFirstObserved;
  if (dayKey !== "unknown" && !stats.observedDayKeys.includes(dayKey)) {
    stats.observedDayKeys.push(dayKey);
    newDay = true;
    changed = true;
  }
  stats.totals.observationDays = stats.observedDayKeys.length;
  if (wasFirstObserved || atMs < stats.firstObservedAtMs) stats.firstObservedAtMs = atMs;
  if (atMs > stats.lastObservedAtMs) stats.lastObservedAtMs = atMs;
  const bucket = ensureDayBucket(stats, dayKey, atMs);
  if (newDay) bucket.firstAtMs = bucket.firstAtMs ?? atMs;
  bucket.lastAtMs = atMs;

  const cards = snapshot?.cards;
  const cardsUsable = snapshot?.bagObserved !== false && isPlainObject(cards);
  if (cardsUsable) {
    for (const itemId of TRACKED_CARD_ITEM_IDS) {
      const key = String(itemId);
      const current = finiteNumber(cards[key] ?? cards[itemId], null);
      if (current == null) continue;
      const previous = finiteNumber(stats.lastObservedCards[key], null);
      if (previous == null) {
        stats.lastObservedCards[key] = current;
        changed = true;
        continue;
      }
      if (current > previous) {
        const delta = current - previous;
        const event = {
          atMs,
          at: isoOrNull(atMs),
          dayKey,
          itemId,
          delta,
          before: previous,
          after: current,
          source: meta.source || "observation",
          cycle: finiteNumber(meta.cycle, null),
          step: meta.step || null,
        };
        cardGains.push(event);
        stats.recentCardGains.push(event);
        const entry = ensureCardGainEntry(stats, itemId, atMs, meta.source || "observation");
        entry.gains += 1;
        entry.amount += delta;
        entry.lastAtMs = atMs;
        entry.lastSource = meta.source || "observation";
        bucket.cardGains[key] = finiteOrZero(bucket.cardGains[key]) + delta;
        stats.lastObservedCards[key] = current;
        changed = true;
      } else if (current < previous) {
        stats.lastObservedCards[key] = current;
        changed = true;
      } else if (stats.lastObservedCards[key] !== current) {
        stats.lastObservedCards[key] = current;
        changed = true;
      }
    }
  }
  pruneLoopMeasurements(stats, limits);
  touchStats(stats, atMs);
  return { cardGains, dayKey, newDay, changed };
}

/** 构造一轮的净变化记录（轮初/轮末快照 + 净变化；不归因到单一动作）。 */
export function buildRoundRecord({ start, end, cycle = null, startedAtMs = null, endedAtMs = null, levelRows = null } = {}) {
  const startMs = finiteNumber(startedAtMs, finiteNumber(end?.capturedAtMs, Date.now()));
  const endMs = finiteNumber(endedAtMs, finiteNumber(end?.capturedAtMs, startMs));
  const scalarDelta = (key) => finiteOrZero(end?.[key]) - finiteOrZero(start?.[key]);
  const experience = computeExperienceDelta(
    { level: start?.level, lvlExp: start?.lvlExp },
    { level: end?.level, lvlExp: end?.lvlExp },
    levelRows,
  );
  return {
    kind: "round",
    cycle: finiteNumber(cycle, null),
    startedAtMs: startMs,
    endedAtMs: endMs,
    durationMs: Math.max(0, endMs - startMs),
    dayKey: localDayKey(endMs),
    start,
    end,
    net: {
      yuanbao: scalarDelta("yuanbao"),
      gold: scalarDelta("gold"),
      waterDrop: scalarDelta("waterDrop"),
      flowerShopCoin: scalarDelta("flowerShopCoin"),
      pearl: scalarDelta("pearl"),
      cards: {
        1001: finiteOrZero(end?.cards?.[1001] ?? end?.cards?.["1001"]) - finiteOrZero(start?.cards?.[1001] ?? start?.cards?.["1001"]),
        1038: finiteOrZero(end?.cards?.[1038] ?? end?.cards?.["1038"]) - finiteOrZero(start?.cards?.[1038] ?? start?.cards?.["1038"]),
        53: finiteOrZero(end?.cards?.[53] ?? end?.cards?.["53"]) - finiteOrZero(start?.cards?.[53] ?? start?.cards?.["53"]),
      },
      materials: diffNumberMaps(start?.materials, end?.materials),
      essences: diffNumberMaps(start?.essences, end?.essences),
      flowers: diffNumberMaps(start?.flowers, end?.flowers),
      vases: diffNumberMaps(start?.vases, end?.vases),
      level: { before: finiteNumber(start?.level, null), after: finiteNumber(end?.level, null) },
      lvlExp: { before: finiteNumber(start?.lvlExp, null), after: finiteNumber(end?.lvlExp, null) },
      experience: {
        before: {
          level: finiteNumber(start?.level, null),
          lvlExp: finiteNumber(start?.lvlExp, null),
          nextExp: finiteNumber(start?.nextExp, null),
        },
        after: {
          level: finiteNumber(end?.level, null),
          lvlExp: finiteNumber(end?.lvlExp, null),
          nextExp: finiteNumber(end?.nextExp, null),
        },
        delta: experience.delta,
        exact: experience.exact,
        method: experience.method,
        ...(experience.levelUps != null ? { levelUps: experience.levelUps } : {}),
        ...(experience.note ? { note: experience.note } : {}),
      },
    },
    note: ROUND_NET_NOTE,
  };
}

export function appendLoopRound(stats, round, { limits = LOOP_MEASUREMENTS_LIMITS } = {}) {
  ensureStatsShape(stats);
  const atMs = finiteNumber(round?.endedAtMs, Date.now());
  stats.recentRounds.push(round);
  stats.totals.roundsObserved += 1;
  const bucket = ensureDayBucket(stats, round?.dayKey || localDayKey(atMs), atMs);
  bucket.rounds += 1;
  pruneLoopMeasurements(stats, limits);
  touchStats(stats, atMs);
  return round;
}

function normalizeEssenceDropEntry(value) {
  const source = isPlainObject(value) ? value : {};
  return {
    dropCount: finiteOrZero(source.dropCount),
    amount: finiteOrZero(source.amount),
    netDelta: finiteOrZero(source.netDelta),
    firstAtMs: finiteNumber(source.firstAtMs, null),
    lastAtMs: finiteNumber(source.lastAtMs, null),
  };
}

function normalizeCardGainEntry(value) {
  const source = isPlainObject(value) ? value : {};
  return {
    gains: finiteOrZero(source.gains),
    amount: finiteOrZero(source.amount),
    firstAtMs: finiteNumber(source.firstAtMs, null),
    lastAtMs: finiteNumber(source.lastAtMs, null),
    lastSource: source.lastSource ?? null,
  };
}

function normalizeByFlowerRow(key, value) {
  const source = isPlainObject(value) ? value : {};
  const [keyFlower, keyLevel] = String(key || "").split(":");
  const flowerId = finiteNumber(source.flowerId, finiteNumber(keyFlower, null));
  const level = finiteNumber(source.level, finiteNumber(keyLevel, null));
  return {
    flowerId,
    level,
    harvestCount: finiteOrZero(source.harvestCount),
    actionCount: finiteOrZero(source.actionCount),
    landCount: finiteOrZero(source.landCount),
    flowerDelta: finiteOrZero(source.flowerDelta),
    flowerDeltaAttributedActions: finiteOrZero(source.flowerDeltaAttributedActions),
    flowerDeltaUnattributedActions: finiteOrZero(source.flowerDeltaUnattributedActions),
    essenceId: finiteNumber(source.essenceId, null),
    essenceDelta: finiteOrZero(source.essenceDelta),
    essenceDropAmount: finiteOrZero(source.essenceDropAmount),
    essenceDropCount: finiteOrZero(source.essenceDropCount),
    essenceObservedActions: finiteOrZero(source.essenceObservedActions),
    essenceAmbiguousActions: finiteOrZero(source.essenceAmbiguousActions),
    goldDelta: finiteOrZero(source.goldDelta),
    goldAttributedActions: finiteOrZero(source.goldAttributedActions),
    expDelta: finiteOrZero(source.expDelta),
    expAttributedActions: finiteOrZero(source.expAttributedActions),
    expExactActions: finiteOrZero(source.expExactActions),
    expUnknownActions: finiteOrZero(source.expUnknownActions),
    firstAtMs: finiteNumber(source.firstAtMs, null),
    lastAtMs: finiteNumber(source.lastAtMs, null),
  };
}

function normalizeDayBucket(key, value) {
  const source = isPlainObject(value) ? value : {};
  const dayKey = source.dayKey || key || "unknown";
  const bucket = {
    dayKey,
    firstAtMs: finiteNumber(source.firstAtMs, null),
    lastAtMs: finiteNumber(source.lastAtMs, null),
    harvestActions: finiteOrZero(source.harvestActions),
    harvestLandCount: finiteOrZero(source.harvestLandCount),
    goldDelta: finiteOrZero(source.goldDelta),
    experienceDelta: finiteOrZero(source.experienceDelta),
    experienceExactCount: finiteOrZero(source.experienceExactCount),
    experienceUnknownCount: finiteOrZero(source.experienceUnknownCount),
    essenceDrops: {},
    cardGains: {},
    rounds: finiteOrZero(source.rounds),
  };
  for (const [id, entry] of Object.entries(isPlainObject(source.essenceDrops) ? source.essenceDrops : {})) {
    bucket.essenceDrops[id] = {
      amount: finiteOrZero(entry?.amount),
      dropCount: finiteOrZero(entry?.dropCount),
    };
  }
  for (const [id, amount] of Object.entries(isPlainObject(source.cardGains) ? source.cardGains : {})) {
    bucket.cardGains[id] = finiteOrZero(amount);
  }
  return bucket;
}

/** 把磁盘/旧版本数据归一成当前结构；损坏输入降级为空统计；保留可识别的累计数值。 */
export function normalizeLoopMeasurements(raw, { nowMs = Date.now() } = {}) {
  const stats = createEmptyLoopMeasurements({ nowMs });
  if (!isPlainObject(raw)) return stats;
  stats.createdAt = typeof raw.createdAt === "string" && raw.createdAt ? raw.createdAt : stats.createdAt;
  stats.updatedAt = typeof raw.updatedAt === "string" && raw.updatedAt ? raw.updatedAt : stats.updatedAt;
  stats.firstObservedAtMs = finiteOrZero(raw.firstObservedAtMs);
  stats.lastObservedAtMs = finiteOrZero(raw.lastObservedAtMs);
  stats.observedDayKeys = Array.isArray(raw.observedDayKeys)
    ? [...new Set(raw.observedDayKeys.filter((item) => typeof item === "string" && item))]
    : [];
  if (isPlainObject(raw.lastObservedCards)) {
    for (const [id, value] of Object.entries(raw.lastObservedCards)) {
      const n = finiteNumber(value, null);
      if (n != null) stats.lastObservedCards[id] = n;
    }
  }
  const rawTotals = isPlainObject(raw.totals) ? raw.totals : {};
  const t = stats.totals;
  t.harvestActions = finiteOrZero(rawTotals.harvestActions);
  t.harvestLandCount = finiteOrZero(rawTotals.harvestLandCount);
  if (isPlainObject(rawTotals.harvestBySource)) {
    t.harvestBySource.land = finiteOrZero(rawTotals.harvestBySource.land);
    t.harvestBySource.fmlLand = finiteOrZero(rawTotals.harvestBySource.fmlLand);
  }
  t.harvestTargetUnknownActions = finiteOrZero(rawTotals.harvestTargetUnknownActions);
  t.goldDelta = finiteOrZero(rawTotals.goldDelta);
  t.experienceDelta = finiteOrZero(rawTotals.experienceDelta);
  t.experienceExactCount = finiteOrZero(rawTotals.experienceExactCount);
  t.experienceUnknownCount = finiteOrZero(rawTotals.experienceUnknownCount);
  t.roundsObserved = finiteOrZero(rawTotals.roundsObserved);
  for (const [id, value] of Object.entries(isPlainObject(rawTotals.essenceDrops) ? rawTotals.essenceDrops : {})) {
    if (isPlainObject(value)) t.essenceDrops[id] = normalizeEssenceDropEntry(value);
  }
  for (const [id, value] of Object.entries(isPlainObject(rawTotals.cardGains) ? rawTotals.cardGains : {})) {
    if (isPlainObject(value)) t.cardGains[id] = normalizeCardGainEntry(value);
  }
  t.observationDays = Math.max(finiteOrZero(rawTotals.observationDays), stats.observedDayKeys.length);
  const rawByFlower = raw.byFlower;
  if (Array.isArray(rawByFlower)) {
    for (const row of rawByFlower) {
      if (!isPlainObject(row)) continue;
      const key = `${row.flowerId ?? "unknown"}:${row.level ?? "unknown"}`;
      stats.byFlower[key] = normalizeByFlowerRow(key, row);
    }
  } else if (isPlainObject(rawByFlower)) {
    for (const [key, row] of Object.entries(rawByFlower)) {
      stats.byFlower[key] = normalizeByFlowerRow(key, row);
    }
  }
  const rawDays = raw.recentDays;
  if (Array.isArray(rawDays)) {
    for (const bucket of rawDays) {
      if (!isPlainObject(bucket)) continue;
      const key = bucket.dayKey || "unknown";
      stats.recentDays[key] = normalizeDayBucket(key, bucket);
    }
  } else if (isPlainObject(rawDays)) {
    for (const [key, bucket] of Object.entries(rawDays)) {
      stats.recentDays[key] = normalizeDayBucket(key, bucket);
    }
  }
  stats.recentRounds = Array.isArray(raw.recentRounds) ? raw.recentRounds.filter(isPlainObject) : [];
  stats.recentHarvests = Array.isArray(raw.recentHarvests) ? raw.recentHarvests.filter(isPlainObject) : [];
  stats.recentCardGains = Array.isArray(raw.recentCardGains) ? raw.recentCardGains.filter(isPlainObject) : [];
  pruneLoopMeasurements(stats, LOOP_MEASUREMENTS_LIMITS);
  return stats;
}

function average(value, count) {
  const n = finiteNumber(count, 0);
  if (!(n > 0)) return null;
  return roundTo4(finiteNumber(value, 0) / n);
}

function buildByFlowerView(stats) {
  return Object.values(stats.byFlower || {})
    .map((row) => ({
      flowerId: row.flowerId,
      level: row.level,
      harvestCount: row.harvestCount,
      actionCount: row.actionCount,
      landCount: row.landCount,
      flowerDelta: row.flowerDelta,
      flowerDeltaAttributedActions: row.flowerDeltaAttributedActions,
      flowerDeltaUnattributedActions: row.flowerDeltaUnattributedActions,
      flowerDeltaPerHarvest: row.flowerDeltaAttributedActions > 0 || row.flowerDeltaUnattributedActions === 0
        ? average(row.flowerDelta, row.harvestCount)
        : null,
      essenceId: row.essenceId,
      essenceDelta: row.essenceDelta,
      essenceDropAmount: row.essenceDropAmount,
      essenceDropCount: row.essenceDropCount,
      essenceDropPerHarvest: average(row.essenceDropAmount, row.harvestCount),
      essenceDropPerDrop: average(row.essenceDropAmount, row.essenceDropCount),
      essenceObservedActions: row.essenceObservedActions,
      essenceAmbiguousActions: row.essenceAmbiguousActions,
      goldDelta: row.goldDelta,
      goldAttributedActions: row.goldAttributedActions,
      goldDeltaPerHarvest: row.goldAttributedActions > 0 ? average(row.goldDelta, row.harvestCount) : null,
      expDelta: row.expDelta,
      expAttributedActions: row.expAttributedActions,
      expExactActions: row.expExactActions,
      expUnknownActions: row.expUnknownActions,
      expDeltaPerHarvest: row.expAttributedActions > 0 ? average(row.expDelta, row.harvestCount) : null,
      firstAtMs: row.firstAtMs,
      lastAtMs: row.lastAtMs,
    }))
    .sort((a, b) => {
      const leftFlower = a.flowerId ?? Number.MAX_SAFE_INTEGER;
      const rightFlower = b.flowerId ?? Number.MAX_SAFE_INTEGER;
      if (leftFlower !== rightFlower) return leftFlower - rightFlower;
      const leftLevel = a.level ?? Number.MAX_SAFE_INTEGER;
      const rightLevel = b.level ?? Number.MAX_SAFE_INTEGER;
      return leftLevel - rightLevel;
    });
}

/** 状态文档与 runtime 文件共用的紧凑视图（不含绝对路径；完整明细在 runtime 文件）。 */
export function buildLoopMeasurementsStatusView(stats, { limits = LOOP_MEASUREMENTS_LIMITS, storage = null } = {}) {
  const effectiveLimits = { ...LOOP_MEASUREMENTS_LIMITS, ...(limits || {}) };
  const source = isPlainObject(stats) ? stats : createEmptyLoopMeasurements({ nowMs: Date.now() });
  const t = source.totals || {};
  const recentDays = Object.values(source.recentDays || {})
    .map((bucket) => ({
      dayKey: bucket.dayKey,
      firstAtMs: bucket.firstAtMs,
      lastAtMs: bucket.lastAtMs,
      harvestActions: boundaryNumber(bucket.harvestActions),
      harvestLandCount: boundaryNumber(bucket.harvestLandCount),
      goldDelta: boundaryNumber(bucket.goldDelta),
      experienceDelta: boundaryNumber(bucket.experienceDelta),
      experienceExactCount: boundaryNumber(bucket.experienceExactCount),
      experienceUnknownCount: boundaryNumber(bucket.experienceUnknownCount),
      essenceDrops: { ...(bucket.essenceDrops || {}) },
      cardGains: { ...(bucket.cardGains || {}) },
      rounds: boundaryNumber(bucket.rounds),
    }))
    .sort((a, b) => String(a.dayKey).localeCompare(String(b.dayKey)));
  const cardGains = {
    1001: normalizeCardGainEntry(t.cardGains?.["1001"]),
    1038: normalizeCardGainEntry(t.cardGains?.["1038"]),
  };
  const essenceDrops = {};
  for (const [id, entry] of Object.entries(t.essenceDrops || {})) {
    essenceDrops[id] = normalizeEssenceDropEntry(entry);
  }
  const rounds = Array.isArray(source.recentRounds) ? source.recentRounds : [];
  const lastRound = rounds.length ? rounds[rounds.length - 1] : null;
  const recentRounds = rounds.slice(-5).map((round) => ({
    cycle: round.cycle ?? null,
    startedAtMs: round.startedAtMs ?? null,
    endedAtMs: round.endedAtMs ?? null,
    durationMs: round.durationMs ?? null,
    dayKey: round.dayKey ?? null,
    net: round.net || null,
  }));
  const observedDayKeys = Array.isArray(source.observedDayKeys) ? source.observedDayKeys : [];
  return {
    schemaVersion: LOOP_MEASUREMENTS_SCHEMA_VERSION,
    updatedAt: source.updatedAt || null,
    note: ROUND_NET_NOTE,
    limits: effectiveLimits,
    storage: storage || { status: "runtime-not-initialized", file: null, kind: "unconfigured" },
    observation: {
      days: observedDayKeys.length,
      firstDayKey: observedDayKeys[0] ?? null,
      lastDayKey: observedDayKeys[observedDayKeys.length - 1] ?? null,
      firstObservedAtMs: source.firstObservedAtMs ?? 0,
      lastObservedAtMs: source.lastObservedAtMs ?? 0,
      roundsObserved: boundaryNumber(t.roundsObserved),
    },
    totals: {
      harvestActions: boundaryNumber(t.harvestActions),
      harvestLandCount: boundaryNumber(t.harvestLandCount),
      harvestBySource: {
        land: boundaryNumber(t.harvestBySource?.land),
        fmlLand: boundaryNumber(t.harvestBySource?.fmlLand),
      },
      harvestTargetUnknownActions: boundaryNumber(t.harvestTargetUnknownActions),
      goldDelta: boundaryNumber(t.goldDelta),
      experienceDelta: boundaryNumber(t.experienceDelta),
      experienceExactCount: boundaryNumber(t.experienceExactCount),
      experienceUnknownCount: boundaryNumber(t.experienceUnknownCount),
      essenceDrops,
      cardGains,
      roundsObserved: boundaryNumber(t.roundsObserved),
      observationDays: Math.max(boundaryNumber(t.observationDays), observedDayKeys.length),
    },
    byFlower: buildByFlowerView(source),
    recentDays,
    lastRound,
    recentRounds,
    recentCardGains: (Array.isArray(source.recentCardGains) ? source.recentCardGains : []).slice(-10),
    recentHarvests: (Array.isArray(source.recentHarvests) ? source.recentHarvests : []).slice(-5),
  };
}

function boundaryNumber(value) {
  return finiteOrZero(value);
}