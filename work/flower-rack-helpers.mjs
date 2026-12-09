import { getDoubleGoldStatus } from "./garden-state.mjs";
import { loadFlowerArtConfig, loadItemNameMap } from "./order-state.mjs";
import { loadFlowerLevelConfig } from "./flower-level-config.mjs";

// 花架状态的读取辅助：数值归一化、sync 结构读取与配置容错加载。
export function normalizeFlowerRackTargetArtId(value, options = {}) {
  if (value == null || value === "") return null;
  const artId = Number(value);
  if (!Number.isSafeInteger(artId) || artId <= 0) return null;
  const flowerArtConfig = safeLoadFlowerArtConfig(options);
  return flowerArtConfig.arts?.[artId] || flowerArtConfig.arts?.[String(artId)]
    ? artId
    : null;
}

export function isAllowedFlowerRackTargetArtId(value, options = {}) {
  if (value == null || value === "") return true;
  return normalizeFlowerRackTargetArtId(value, options) != null;
}

export function toNumber(value, fallback = 0) {
  if (value == null || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function pickPositiveNumber(values, fallback) {
  for (const value of values) {
    const n = toNumber(value, null);
    if (n != null && n > 0) return n;
  }
  return fallback;
}

export function toTimeMs(value) {
  if (value == null || value === "") return 0;
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function getFlowerRackMap(sync) {
  const rackTot = sync?.flowerRackTot || {};
  return rackTot.flowerRackMap
    || rackTot.flowerRack?.flowerRackMap
    || sync?.flowerRackMap
    || {};
}

export function isEmptyRack(row) {
  if (!row || typeof row !== "object") return true;
  return !toNumber(row.iid ?? row.itemId, 0) || !toTimeMs(row.sellStartTime);
}

export function safeLoadFlowerArtConfig(options = {}) {
  if (Object.hasOwn(options, "flowerArtConfig")) return options.flowerArtConfig || {};
  try {
    return loadFlowerArtConfig(options.flowerArtConfigPath);
  } catch {
    return {};
  }
}

export function safeLoadItemNameMap(options = {}) {
  if (Object.hasOwn(options, "itemNameMap")) return options.itemNameMap || {};
  try {
    return loadItemNameMap(options.itemNameMapPath);
  } catch {
    return {};
  }
}

export function itemName(itemId, itemNameMap = {}) {
  if (!itemId) return "-";
  return itemNameMap[itemId] || itemNameMap[String(itemId)] || `物品-${itemId}`;
}

export function safeLoadFlowerLevelConfig(options = {}) {
  if (Object.hasOwn(options, "flowerLevelConfig")) return options.flowerLevelConfig || {};
  try {
    return loadFlowerLevelConfig(options.flowerArtConfigPath);
  } catch {
    return {};
  }
}

export function normalizeItemCountPair(value) {
  if (Array.isArray(value)) {
    const pair = Array.isArray(value[0]) ? value[0] : value;
    return {
      itemId: toNumber(pair[0], null),
      count: toNumber(pair[1], 0),
    };
  }
  if (value && typeof value === "object") {
    return {
      itemId: toNumber(value.iid ?? value.itemId ?? value.id, null),
      count: toNumber(value.num ?? value.count ?? value.value, 0),
    };
  }
  return { itemId: null, count: 0 };
}

export function getCultivatedFlowerIds(sync, options = {}) {
  if (options.cultivatedFlowerIds) {
    return new Set(
      [...options.cultivatedFlowerIds]
        .map((value) => toNumber(value, null))
        .filter(Boolean),
    );
  }
  const cultivateMap = sync?.cultivateTot?.cultivateMap
    || sync?.cultivate?.cultivateMap
    || sync?.cultivateMap
    || {};
  return new Set(
    Object.entries(cultivateMap)
      .map(([key, row]) => ({
        flowerId: toNumber(row?.flowerId ?? key, null),
        lvl: toNumber(row?.rawLvl ?? row?.lvl, 0),
        cultivated: row?.cultivated === true,
      }))
      .filter((row) => row.flowerId && (row.cultivated || row.lvl > 1))
      .map((row) => row.flowerId),
  );
}

export function getCultivateMap(sync) {
  return sync?.cultivateTot?.cultivateMap
    || sync?.cultivate?.cultivateMap
    || sync?.cultivateMap
    || {};
}

export function isAdCardActive(sync, nowMs) {
  const cardMap = sync?.rchgTot?.cardMap
    || sync?.rchg?.cardMap
    || sync?.cardMap
    || {};
  const card = cardMap[6] || cardMap["6"];
  if (!card) return false;
  if (card.isMain) return true;
  return toTimeMs(card.invalidTime) > nowMs;
}

export function getFlowerRackGoldAddRate(sync, flowerLevelConfig, options = {}) {
  if (Object.hasOwn(options, "goldAddRate")) {
    return Math.max(0, toNumber(options.goldAddRate, 0));
  }
  const nowMs = options.nowMs ?? Date.now();
  const hasGoldAdd = isAdCardActive(sync, nowMs)
    || getDoubleGoldStatus(sync, nowMs).active;
  return hasGoldAdd
    ? Math.max(0, toNumber(flowerLevelConfig?.videoGoldAddRate, 0))
    : 0;
}

export function getRecommendationGoldAddRate(flowerLevelConfig, options = {}) {
  if (Object.hasOwn(options, "recommendationGoldAddRate")) {
    return Math.max(0, toNumber(options.recommendationGoldAddRate, 0));
  }
  return Math.max(0, toNumber(flowerLevelConfig?.videoGoldAddRate, 0));
}

export function formatGoldCount(value) {
  const amount = Math.max(0, Math.round(toNumber(value, 0)));
  if (amount < 10000) return String(amount);
  const yi = Math.floor(amount / 100000000);
  const belowYi = amount % 100000000;
  const wan = Math.floor(belowYi / 10000);
  const belowWan = belowYi % 10000;
  let text = yi > 0 ? `${yi}亿` : "";
  const appendZero = () => {
    if (text && !text.endsWith("零")) text += "零";
  };
  if (yi > 0 && belowYi > 0 && belowYi < 10000000) appendZero();
  if (wan > 0) text += `${wan}万`;
  if (belowWan > 0) {
    if ((yi > 0 || wan > 0) && belowWan < 1000) appendZero();
    text += belowWan;
  }
  return text || "0";
}
