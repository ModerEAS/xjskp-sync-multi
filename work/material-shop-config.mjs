import fs from "node:fs";
import {
  decodeConfigRows as decodeStaticConfigRows,
  findConfigTable as findStaticConfigTable,
} from "./flower-level-config.mjs";
import { getGardenResourceStatus, ITEM_IDS } from "./garden-state.mjs";
import { loadItemNameMap } from "./order-state.mjs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";

export const DEFAULT_STATIC_CONFIG_PATH = getDefaultStaticConfigPath();

export const MATERIAL_SHOP_TABLE = "c_shop_cultivate";

export const DEFAULT_MATERIAL_SHOP_REFRESH_WINDOW_START = "23:50";

export const DEFAULT_MATERIAL_SHOP_REFRESH_WINDOW_END = "24:00";

export const MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO_OPTIONS = Object.freeze([
  0, 1, 2, 4, 8, 12, 16,
]);

export const DEFAULT_MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO = 4;

export const HARD_MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO = 16;

export const materialShopConfigCache = new Map();

export function toNumber(value, fallback = 0) {
  if (value == null || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function hasOwn(source, key) {
  return source != null && Object.prototype.hasOwnProperty.call(source, key);
}

export function getExplicitYuanbaoCount(source) {
  const roots = [
    source?.$usrTot?.data,
    source?.$usrTot?.usr,
    source?.usrTot?.data,
    source?.usrTot?.usr,
    source?.usr,
  ];
  for (const root of roots) {
    if (!root || typeof root !== "object") continue;
    if (hasOwn(root, "dmd")) return toNumber(root.dmd, null);
    for (const bag of [root.bag, root.oi?.bd]) {
      if (hasOwn(bag, ITEM_IDS.YUANBAO)) {
        return toNumber(bag[ITEM_IDS.YUANBAO], null);
      }
      if (hasOwn(bag, String(ITEM_IDS.YUANBAO))) {
        return toNumber(bag[String(ITEM_IDS.YUANBAO)], null);
      }
    }
  }
  return null;
}

export function calculateMaterialShopRefreshCost(manualRefreshCount) {
  const count = Math.max(0, Math.floor(toNumber(manualRefreshCount, 0)));
  if (count < 3) return 0;
  if (count < 7) return 2 ** (count - 3);
  return Math.min(4 * count - 16, 20);
}

export function parseClockMinute(value, { allowEndOfDay = false } = {}) {
  const text = String(value ?? "").trim();
  const match = /^(\d{1,2}):(\d{2})$/.exec(text);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (allowEndOfDay && hour === 24 && minute === 0) return 24 * 60;
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return hour * 60 + minute;
}

export function getRefreshWindowStatus(options = {}) {
  const now = options.now instanceof Date
    ? options.now
    : new Date(options.nowMs ?? Date.now());
  const windowStart = options.windowStart ?? DEFAULT_MATERIAL_SHOP_REFRESH_WINDOW_START;
  const windowEnd = options.windowEnd ?? DEFAULT_MATERIAL_SHOP_REFRESH_WINDOW_END;
  const startMinute = parseClockMinute(windowStart);
  const endMinute = parseClockMinute(windowEnd, { allowEndOfDay: true });
  const valid = startMinute != null
    && endMinute != null
    && startMinute < endMinute
    && endMinute <= 24 * 60;
  const currentMinute = now.getHours()
    * 60
    + now.getMinutes()
    + now.getSeconds() / 60
    + now.getMilliseconds() / 60_000;
  return {
    valid,
    withinWindow: valid && currentMinute >= startMinute && currentMinute < endMinute,
    windowStart: String(windowStart),
    windowEnd: String(windowEnd),
    currentMinute,
  };
}

export function getMapValue(map, key) {
  return map?.[key] ?? map?.[String(key)];
}

export function itemName(itemId, itemNameMap = {}) {
  if (!itemId) return "-";
  return itemNameMap[itemId] || itemNameMap[String(itemId)] || `物品-${itemId}`;
}

export function firstPair(value) {
  return Array.isArray(value) && Array.isArray(value[0]) ? value[0] : [];
}

export function normalizeCost(value) {
  if (!Array.isArray(value)) return [];
  if (Array.isArray(value[0])) return value[0];
  return value;
}

export function parseTimeMs(value) {
  if (value == null || value === "") return 0;
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : 0;
}

export function loadStaticRows(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const config = JSON.parse(fs.readFileSync(filePath, "utf8"));
  const table = findStaticConfigTable(config, MATERIAL_SHOP_TABLE);
  return decodeStaticConfigRows(table, MATERIAL_SHOP_TABLE);
}

export function loadMaterialShopConfig(filePath = DEFAULT_STATIC_CONFIG_PATH) {
  const cacheKey = filePath;
  if (materialShopConfigCache.has(cacheKey)) return materialShopConfigCache.get(cacheKey);

  const rows = loadStaticRows(filePath);
  const meta = rows.find((row) => toNumber(row.id, 0) < 0) || {};
  const shopItems = rows
    .filter((row) => toNumber(row.id, 0) > 0)
    .map((row) => {
      const reward = firstPair(row.items);
      const cost = normalizeCost(row.costs);
      return {
        ...row,
        shopId: toNumber(row.id, null),
        itemId: toNumber(reward[0], null),
        itemNum: toNumber(reward[1], 0),
        priceItemId: toNumber(cost[0], null),
        basePriceNum: toNumber(cost[1], 0),
        limitNum: toNumber(row.bLimit?.[0], 99999),
        unlockLevel: toNumber(row.unlock_lvl, null),
        sort: toNumber(row.sort, 0),
      };
    })
    .filter((row) => row.shopId && row.itemId);
  const loaded = {
    sourcePath: filePath,
    tableName: MATERIAL_SHOP_TABLE,
    rows: shopItems,
    byShopId: Object.fromEntries(shopItems.map((row) => [row.shopId, row])),
    autoRefreshSeconds: toNumber(meta.$autoRefreshCd, 0),
    freeRefreshTimes: toNumber(meta.$frTimes, 0),
    freeRefreshResults: meta.$frResults || [],
    normalRefreshResults: meta.$nrResults || [],
  };
  materialShopConfigCache.set(cacheKey, loaded);
  return loaded;
}

export function safeLoadMaterialShopConfig(options = {}) {
  if (Object.hasOwn(options, "materialShopConfig")) return options.materialShopConfig || {};
  try {
    return loadMaterialShopConfig(options.materialShopConfigPath || DEFAULT_STATIC_CONFIG_PATH);
  } catch {
    return {};
  }
}

export function safeLoadItemNameMap(options = {}) {
  if (Object.hasOwn(options, "itemNameMap")) return options.itemNameMap || {};
  try {
    return loadItemNameMap(options.itemNameMapPath || DEFAULT_STATIC_CONFIG_PATH);
  } catch {
    return {};
  }
}
