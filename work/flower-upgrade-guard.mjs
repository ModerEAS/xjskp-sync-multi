// 花朵升级安全闸门的纯函数实现（2026-12-24）：不发请求、不读写状态文件、无模块级可变状态。
//
// 依据：docs/specs/2026-12-23-resource-maximization/upgrade-guard-plan.md §4.2–§4.4。
// 口径：
//   - 只有显式 AUTO_HANDLE_FLOWER_UPGRADE=guard 才进入本模块；未设置维持旧路径，0 全关，
//     其它未知值由调用方 fail-closed（绝不回退旧升级）。
//   - 白名单为空 = 全拒；非法 token / "*" = 全拒。
//   - 首版只认可「单步每滴净花上升」这一条增产证据：next.cropGets*next.frequencys
//     > cur.cropGets*cur.frequencys。仅仅提速（cd 下降）、加 seedGets/seedWgt、多 left 都不算。
//   - 回本双口径都必须 <= maxPaybackDays：
//       单地块日净花 = (86400/cd)*cropGets - 86400/(cd*frequencys)
//       720 滴/日净花 = 720*(cropGets*frequencys - 1)
//       日净金币 = 日净花 * ceil(c_flower.gld * 0.45)
//       回本期 = gldCost / 增量日净金币
//   - 升级后仍需满足金币/精华底线、每轮/每日次数、每日金币花费用量；缺配置/行/进度/精华=拒绝。

import { getBag, getItemCount, getGardenResourceStatus, getUsrData } from "./garden-state-items.mjs";
import { getFlowerUpgradeRequirement } from "./flower-level-config.mjs";

export const FLOWER_UPGRADE_GUARD_MODES = Object.freeze({
  LEGACY: "legacy",
  DISABLED: "disabled",
  GUARD: "guard",
  UNKNOWN: "unknown",
});

export const FLOWER_UPGRADE_GUARD_ENV = Object.freeze({
  SWITCH: "AUTO_HANDLE_FLOWER_UPGRADE",
  WHITELIST: "FLOWER_UPGRADE_GUARD_WHITELIST",
  MIN_GOLD: "FLOWER_UPGRADE_GUARD_MIN_GOLD",
  MIN_ESSENCE: "FLOWER_UPGRADE_GUARD_MIN_ESSENCE",
  MAX_PER_RUN: "FLOWER_UPGRADE_GUARD_MAX_PER_RUN",
  MAX_PER_DAY: "FLOWER_UPGRADE_GUARD_MAX_PER_DAY",
  MAX_GOLD_PER_DAY: "FLOWER_UPGRADE_GUARD_MAX_GOLD_PER_DAY",
  MAX_PAYBACK_DAYS: "FLOWER_UPGRADE_GUARD_MAX_PAYBACK_DAYS",
});

export const FLOWER_UPGRADE_GUARD_DEFAULTS = Object.freeze({
  minGold: 10000,
  minEssence: 10,
  maxPerRun: 1,
  maxPerDay: 1,
  maxGoldPerDay: 10000,
  maxPaybackDays: 3,
  waterDropsPerDay: 720,
  sellPriceRate: 0.45,
});

/** 总开关四态：未设置/空 = 旧路径；"0" = 全关；"guard" = 新闸门；其它 = 未知（fail-closed）。 */
export function classifyFlowerUpgradeGuardMode(env = process.env) {
  const raw = env?.AUTO_HANDLE_FLOWER_UPGRADE;
  if (raw == null || raw === "") return FLOWER_UPGRADE_GUARD_MODES.LEGACY;
  if (raw === "0") return FLOWER_UPGRADE_GUARD_MODES.DISABLED;
  if (raw === "guard") return FLOWER_UPGRADE_GUARD_MODES.GUARD;
  return FLOWER_UPGRADE_GUARD_MODES.UNKNOWN;
}

function finiteNumber(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj || {}, key);
}

/** 解析白名单：逗号分隔正整数花 ID；空 = 全拒；出现非法 token（含 "*"）= 整份拒绝。 */
export function parseFlowerUpgradeGuardWhitelist(raw) {
  if (raw == null) return { ok: true, ids: [] };
  const text = String(raw).trim();
  if (text === "") return { ok: true, ids: [] };
  const ids = [];
  for (const token of text.split(",").map((part) => part.trim())) {
    if (!/^[1-9]\d*$/.test(token)) return { ok: false, ids: [] };
    const id = Number(token);
    if (!Number.isSafeInteger(id)) return { ok: false, ids: [] };
    if (!ids.includes(id)) ids.push(id);
  }
  return { ok: true, ids };
}

function parseIntEnv(env, name, fallback) {
  const raw = env?.[name];
  if (raw == null || String(raw).trim() === "") return { ok: true, value: fallback };
  const text = String(raw).trim();
  if (!/^\d+$/.test(text)) return { ok: false, value: fallback };
  const value = Number(text);
  if (!Number.isSafeInteger(value)) return { ok: false, value: fallback };
  return { ok: true, value };
}

function parseRateEnv(env, name, fallback) {
  const raw = env?.[name];
  if (raw == null || String(raw).trim() === "") return { ok: true, value: fallback };
  const text = String(raw).trim();
  if (!/^\d+(?:\.\d+)?$/.test(text)) return { ok: false, value: fallback };
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0) return { ok: false, value: fallback };
  return { ok: true, value };
}

/** 解析全部闸门参数；任一非法 → ok:false 且 errors 列出字段名（该次全拒，不回退旧逻辑）。 */
export function resolveFlowerUpgradeGuardConfig(env = process.env) {
  const errors = [];
  const whitelist = parseFlowerUpgradeGuardWhitelist(env?.[FLOWER_UPGRADE_GUARD_ENV.WHITELIST]);
  if (!whitelist.ok) errors.push(FLOWER_UPGRADE_GUARD_ENV.WHITELIST);
  const intFields = [
    ["minGold", FLOWER_UPGRADE_GUARD_ENV.MIN_GOLD],
    ["minEssence", FLOWER_UPGRADE_GUARD_ENV.MIN_ESSENCE],
    ["maxPerRun", FLOWER_UPGRADE_GUARD_ENV.MAX_PER_RUN],
    ["maxPerDay", FLOWER_UPGRADE_GUARD_ENV.MAX_PER_DAY],
    ["maxGoldPerDay", FLOWER_UPGRADE_GUARD_ENV.MAX_GOLD_PER_DAY],
  ];
  const limits = {};
  for (const [key, envName] of intFields) {
    const parsed = parseIntEnv(env, envName, FLOWER_UPGRADE_GUARD_DEFAULTS[key]);
    if (!parsed.ok) errors.push(envName);
    limits[key] = parsed.value;
  }
  const payback = parseRateEnv(env, FLOWER_UPGRADE_GUARD_ENV.MAX_PAYBACK_DAYS, FLOWER_UPGRADE_GUARD_DEFAULTS.maxPaybackDays);
  if (!payback.ok) errors.push(FLOWER_UPGRADE_GUARD_ENV.MAX_PAYBACK_DAYS);
  limits.maxPaybackDays = payback.value;
  limits.waterDropsPerDay = FLOWER_UPGRADE_GUARD_DEFAULTS.waterDropsPerDay;
  limits.sellPriceRate = FLOWER_UPGRADE_GUARD_DEFAULTS.sellPriceRate;
  return { ok: errors.length === 0, errors, whitelist, whitelistIds: whitelist.ids.slice(), limits };
}

export function getFlowerUpgradeGuardLevelRow(config, flowerId, lvl) {
  const id = finiteNumber(flowerId);
  const level = finiteNumber(lvl);
  if (id == null || level == null) return null;
  const key = `${id}${String(level).padStart(2, "0")}`;
  return config?.flowerLvlById?.get?.(key) || null;
}

function computeLevelMetrics(row, waterDropsPerDay) {
  const cropGets = finiteNumber(row?.cropGets);
  const frequencys = finiteNumber(row?.frequencys);
  const cd = finiteNumber(row?.cd);
  if (cropGets == null || frequencys == null || cd == null) return null;
  if (cropGets <= 0 || frequencys <= 0 || cd <= 0) return null;
  const perDropNet = cropGets * frequencys - 1;
  const singlePlotNetFlowersPerDay = (86400 / cd) * cropGets - 86400 / (cd * frequencys);
  const waterNetFlowersPerDay = waterDropsPerDay * perDropNet;
  return { cropGets, frequencys, cd, perDropNet, singlePlotNetFlowersPerDay, waterNetFlowersPerDay };
}

/** 当前是否确实种着该花（只看自己的花土地；state 为 0/空 视为没种）。 */
export function isFlowerPlantedInGarden(syncValue, flowerId) {
  const target = finiteNumber(flowerId);
  const landMap = syncValue?.usrLandTot?.usrLand?.landMap;
  if (target == null || !landMap || typeof landMap !== "object") return false;
  for (const land of Object.values(landMap)) {
    if (!land || typeof land !== "object") continue;
    const state = finiteNumber(land.state);
    if (state == null || state === 0) continue;
    const plantedId = finiteNumber(land.flowerId ?? land.flwId ?? land.iid ?? null);
    if (plantedId === target) return true;
  }
  return false;
}

function readCultivateProgress(syncValue, flowerId) {
  const map = syncValue?.cultivateTot?.cultivateMap
    || syncValue?.cultivate?.cultivateMap
    || syncValue?.cultivateMap
    || {};
  for (const [key, row] of Object.entries(map || {})) {
    const id = finiteNumber(row?.flowerId ?? key);
    if (id !== Number(flowerId)) continue;
    const lvl = finiteNumber(row?.lvl ?? row?.level ?? row?.lv);
    if (lvl == null) return null;
    return { lvl };
  }
  return null;
}

function readGoldBalance(syncValue) {
  const data = getUsrData(syncValue) || {};
  const bag = getBag(syncValue) || {};
  const hasRawGold = hasOwn(data, "gld") && data.gld != null && data.gld !== "";
  const hasBagGold = hasOwn(bag, "11") && bag["11"] != null && bag["11"] !== "";
  if (!hasRawGold && !hasBagGold) return { known: false, count: null };
  const count = finiteNumber(getGardenResourceStatus(syncValue).gold?.count);
  if (count == null) return { known: false, count: null };
  return { known: true, count };
}

function readEssenceBalance(syncValue, eliteId) {
  const id = finiteNumber(eliteId);
  if (id == null) return { known: false, count: null };
  const bag = getBag(syncValue) || {};
  const key = String(id);
  if (!hasOwn(bag, key) || bag[key] == null || bag[key] === "") return { known: false, count: null };
  const count = finiteNumber(getItemCount(syncValue, id));
  if (count == null) return { known: false, count: null };
  return { known: true, count };
}

/** 单个候选的完整判定（全部通过才 allow）。输入不读外部状态；缺数据一律拒绝。 */
export function evaluateFlowerUpgradeGuard({
  syncValue,
  config,
  candidate,
  guardConfig,
  ledger,
  nowMs = Date.now(),
  attemptsThisRun = 0,
} = {}) {
  const flowerId = finiteNumber(candidate?.flowerId);
  const lvl = finiteNumber(candidate?.lvl);
  const base = {
    allow: false,
    reason: "unknown",
    flowerId,
    lvl,
    gldCost: null,
    eliteId: null,
    eliteCost: null,
    fingerprint: null,
    metrics: null,
  };
  const deny = (reason, extra = {}) => ({ ...base, ...extra, allow: false, reason });
  if (flowerId == null || lvl == null) return deny("candidate-invalid");
  if (!guardConfig?.ok) return deny("guard-config-invalid");
  const whitelist = guardConfig.whitelist;
  if (!whitelist?.ok) return deny("whitelist-invalid");
  if (!Array.isArray(whitelist.ids) || whitelist.ids.length === 0) return deny("whitelist-empty");
  if (!whitelist.ids.includes(flowerId)) return deny("whitelist-miss");
  const limits = guardConfig.limits || FLOWER_UPGRADE_GUARD_DEFAULTS;
  if (!config?.flowerLvlById?.get || !config?.flowerById?.get) return deny("missing-config");
  const progress = readCultivateProgress(syncValue, flowerId);
  if (!progress) return deny("missing-progress");
  if (progress.lvl !== lvl) return deny("progress-mismatch");
  const maxLvl = finiteNumber(config?.maxLvl) ?? 20;
  if (lvl >= maxLvl) return deny("max-level");
  const currentRow = getFlowerUpgradeGuardLevelRow(config, flowerId, lvl);
  const nextRow = getFlowerUpgradeGuardLevelRow(config, flowerId, lvl + 1);
  if (!currentRow || !nextRow) return deny("missing-level-row");
  const requirement = getFlowerUpgradeRequirement(flowerId, lvl, config);
  const gldCost = finiteNumber(requirement?.gldCost);
  const eliteCost = finiteNumber(requirement?.eliteCost);
  const eliteId = finiteNumber(requirement?.eliteId);
  if (!requirement?.upgradable || gldCost == null || eliteCost == null || eliteId == null
    || gldCost < 0 || eliteCost < 0) {
    return deny("missing-cost");
  }
  const cost = { gldCost, eliteId, eliteCost };
  const stock = finiteNumber(getItemCount(syncValue, flowerId));
  const planted = isFlowerPlantedInGarden(syncValue, flowerId);
  if (lvl === 1) {
    if (stock == null || stock < 1) return deny("stock-insufficient", { ...cost, metrics: { stock, planted } });
  } else if (!(stock != null && stock >= 1) && !planted) {
    return deny("stock-insufficient", { ...cost, metrics: { stock, planted } });
  }
  const flowerRow = config.flowerById.get(String(flowerId));
  const flowerGld = finiteNumber(flowerRow?.gld);
  if (flowerGld == null || flowerGld <= 0) return deny("missing-flower-row", cost);
  const sellPrice = Math.ceil(flowerGld * limits.sellPriceRate);
  const currentMetrics = computeLevelMetrics(currentRow, limits.waterDropsPerDay ?? 720);
  const nextMetrics = computeLevelMetrics(nextRow, limits.waterDropsPerDay ?? 720);
  if (!currentMetrics || !nextMetrics) return deny("missing-level-tier", cost);
  if (!(nextMetrics.perDropNet > currentMetrics.perDropNet)) {
    return deny("no-increment", { ...cost, metrics: { current: currentMetrics, next: nextMetrics, sellPrice } });
  }
  const deltaSingle = nextMetrics.singlePlotNetFlowersPerDay - currentMetrics.singlePlotNetFlowersPerDay;
  const deltaWater = nextMetrics.waterNetFlowersPerDay - currentMetrics.waterNetFlowersPerDay;
  const singleDailyGold = deltaSingle * sellPrice;
  const waterDailyGold = deltaWater * sellPrice;
  if (!(singleDailyGold > 0) || !(waterDailyGold > 0)) {
    return deny("payback-unavailable", { ...cost, metrics: { current: currentMetrics, next: nextMetrics, sellPrice } });
  }
  const singlePlotPaybackDays = gldCost / singleDailyGold;
  const waterPaybackDays = gldCost / waterDailyGold;
  const metrics = {
    stock,
    planted,
    sellPrice,
    current: currentMetrics,
    next: nextMetrics,
    singlePlotPaybackDays,
    waterPaybackDays,
  };
  if (!(singlePlotPaybackDays <= limits.maxPaybackDays) || !(waterPaybackDays <= limits.maxPaybackDays)) {
    return deny("payback-too-slow", { ...cost, metrics });
  }
  const goldBalance = readGoldBalance(syncValue);
  if (!goldBalance.known) return deny("missing-gold", { ...cost, metrics });
  const essenceBalance = readEssenceBalance(syncValue, eliteId);
  if (!essenceBalance.known) return deny("missing-essence", { ...cost, metrics });
  const goldAfter = goldBalance.count - gldCost;
  const essenceAfter = essenceBalance.count - eliteCost;
  metrics.goldBefore = goldBalance.count;
  metrics.goldAfter = goldAfter;
  metrics.essenceBefore = essenceBalance.count;
  metrics.essenceAfter = essenceAfter;
  if (goldAfter < limits.minGold) return deny("gold-floor", { ...cost, metrics });
  if (essenceAfter < limits.minEssence) return deny("essence-floor", { ...cost, metrics });
  if (!ledger || typeof ledger !== "object" || typeof ledger.dayKey !== "string"
    || !Number.isSafeInteger(ledger.attemptsToday) || ledger.attemptsToday < 0
    || !Number.isSafeInteger(ledger.goldSpentToday) || ledger.goldSpentToday < 0) {
    return deny("ledger-invalid", { ...cost, metrics });
  }
  if (ledger.dayKey !== flowerUpgradeGuardDayKey(nowMs)) return deny("ledger-day-mismatch", { ...cost, metrics });
  if (ledger.pending && ledger.pending.phase !== "confirmed") return deny("pending-exists", { ...cost, metrics });
  if (attemptsThisRun >= limits.maxPerRun) return deny("run-limit", { ...cost, metrics });
  if (ledger.attemptsToday >= limits.maxPerDay) return deny("daily-limit", { ...cost, metrics });
  if (ledger.goldSpentToday + gldCost > limits.maxGoldPerDay) return deny("daily-gold-limit", { ...cost, metrics });
  const fingerprint = [flowerId, lvl, gldCost, eliteId, eliteCost, essenceBalance.count].join(":");
  return {
    allow: true,
    reason: "allow",
    flowerId,
    lvl,
    gldCost,
    eliteId,
    eliteCost,
    fingerprint,
    metrics,
  };
}

/** 上海自然日键（YYYY-MM-DD），与游戏每日重置口径一致（同 loop-measurements.localDayKey）。 */
export function flowerUpgradeGuardDayKey(nowMs) {
  const n = Number(nowMs);
  if (!Number.isFinite(n)) return "unknown";
  const shifted = new Date(n + 8 * 60 * 60 * 1000);
  if (Number.isNaN(shifted.getTime())) return "unknown";
  return shifted.toISOString().slice(0, 10);
}

/** 在一批候选里选第一个 allow 的；前置条件（白名单/账本/日限）统一在这里判，便于输出单一原因。 */
export function planFlowerUpgradeGuardAttempt({
  syncValue,
  config,
  guardConfig,
  ledger,
  candidates = [],
  nowMs = Date.now(),
  attemptsThisRun = 0,
} = {}) {
  if (!guardConfig?.ok) return { allow: false, reason: "guard-config-invalid", decision: null, rejections: [] };
  if (!guardConfig.whitelist?.ok) return { allow: false, reason: "whitelist-invalid", decision: null, rejections: [] };
  if (!guardConfig.whitelist.ids?.length) return { allow: false, reason: "whitelist-empty", decision: null, rejections: [] };
  if (!ledger || typeof ledger !== "object" || typeof ledger.dayKey !== "string") {
    return { allow: false, reason: "ledger-invalid", decision: null, rejections: [] };
  }
  if (ledger.dayKey !== flowerUpgradeGuardDayKey(nowMs)) {
    return { allow: false, reason: "ledger-day-mismatch", decision: null, rejections: [] };
  }
  const limits = guardConfig.limits || FLOWER_UPGRADE_GUARD_DEFAULTS;
  if (ledger.pending && ledger.pending.phase !== "confirmed") {
    return { allow: false, reason: "pending-exists", decision: null, rejections: [] };
  }
  if (attemptsThisRun >= limits.maxPerRun) return { allow: false, reason: "run-limit", decision: null, rejections: [] };
  if (ledger.attemptsToday >= limits.maxPerDay) return { allow: false, reason: "daily-limit", decision: null, rejections: [] };
  const list = Array.isArray(candidates) ? candidates : [];
  const rejections = [];
  for (const candidate of list) {
    const decision = evaluateFlowerUpgradeGuard({
      syncValue, config, candidate, guardConfig, ledger, nowMs, attemptsThisRun,
    });
    if (decision.allow) return { allow: true, reason: "allow", decision, rejections };
    rejections.push({ flowerId: decision.flowerId, lvl: decision.lvl, reason: decision.reason });
  }
  return {
    allow: false,
    reason: list.length ? "no-eligible-candidate" : "no-candidates",
    decision: null,
    rejections,
  };
}
