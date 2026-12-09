import fs from "node:fs";

import { decodeConfigRows, findConfigTable } from "./flower-level-config.mjs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";

// 周期故事活动的静态配置常量与加载归一化。
export const CYCLIC_STORY_IFACES = {
  enter: "gs.actCyclicStory.enter",
  recvOrderRwd: "gs.actCyclicStory.recvOrderRwd",
};
export const CYCLIC_STORY_ACTIVITY_TYPE = 4003;
export const CYCLIC_STORY_SCORE_ITEM_ID = 1108;
export const CYCLIC_STORY_MAX_SUBMIT_PER_CYCLE = 3;

export const CYCLIC_STORY_PHASE_ACTIVE = 2;
const DEFAULT_STATIC_CONFIG_PATH = getDefaultStaticConfigPath();
const CYCLIC_STORY_CONFIG_CACHE = new Map();

export function toFiniteNumber(value, fallback = null) {
  if (value == null || value === "") return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

// 「订单经验」额度：官方 expOrderNum / expOrderMax 是「还能给经验的订单次数」，
// 达到上限后订单仍可提交，但不再发放经验。额度耗尽时停止自动提交，避免白耗花材。
export function getRemainingExperienceOrderBudget(status) {
  const max = toFiniteNumber(status?.expOrderMax, null);
  if (max == null || max <= 0) return null;
  return Math.max(0, max - toNonNegativeInteger(status?.expOrderNum));
}

export function toNonNegativeInteger(value, fallback = 0) {
  const number = toFiniteNumber(value, fallback);
  return number != null && number >= 0 ? Math.floor(number) : fallback;
}

export function toTimeMs(value) {
  if (value == null || value === "") return null;
  const number = Number(value);
  if (Number.isFinite(number)) return number > 0 && number < 1e12 ? number * 1000 : number;
  const parsed = Date.parse(String(value));
  return Number.isNaN(parsed) ? null : parsed;
}

export function getMapValue(map, key) {
  if (map instanceof Map) return map.get(key) ?? map.get(String(key)) ?? null;
  return map?.[key] ?? map?.[String(key)] ?? null;
}

function normalizeRowMap(value) {
  if (value instanceof Map) return new Map(value);
  if (Array.isArray(value)) {
    return new Map(value
      .map((row) => {
        const id = toFiniteNumber(row?.id);
        return id == null ? null : [id, row];
      })
      .filter(Boolean));
  }
  if (value && typeof value === "object") {
    return new Map(Object.entries(value).map(([key, row]) => [
      toFiniteNumber(row?.id) ?? toFiniteNumber(key) ?? key,
      row,
    ]));
  }
  return new Map();
}

function normalizeNumberMap(value) {
  if (value instanceof Map) {
    return new Map([...value.entries()].map(([key, number]) => [Number(key), toFiniteNumber(number, 1)]));
  }
  if (Array.isArray(value)) {
    return new Map(value
      .filter((pair) => Array.isArray(pair) && toFiniteNumber(pair[0]) != null)
      .map((pair) => [Number(pair[0]), toFiniteNumber(pair[1], 1)]));
  }
  if (value && typeof value === "object") {
    return new Map(Object.entries(value).map(([key, number]) => [Number(key), toFiniteNumber(number, 1)]));
  }
  return new Map();
}

function normalizeItemNames(value) {
  if (value instanceof Map) {
    return Object.fromEntries([...value.entries()].map(([key, rowOrName]) => [
      String(key),
      typeof rowOrName === "string" ? rowOrName : rowOrName?.name,
    ]));
  }
  if (Array.isArray(value)) {
    return Object.fromEntries(value
      .filter((row) => toFiniteNumber(row?.id) != null)
      .map((row) => [String(row.id), row.name || `物品-${row.id}`]));
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, rowOrName]) => [
      String(rowOrName?.id ?? key),
      typeof rowOrName === "string" ? rowOrName : rowOrName?.name || `物品-${key}`,
    ]));
  }
  return {};
}

function normalizeFlowers(value) {
  const rows = normalizeRowMap(value);
  return new Map([...rows.entries()].map(([id, row]) => [id, {
    ...row,
    id: toFiniteNumber(row?.id) ?? toFiniteNumber(id),
    name: row?.name || `花朵-${id}`,
    exp: toFiniteNumber(row?.exp),
  }]));
}

function normalizeOrders(value) {
  const rows = normalizeRowMap(value);
  return new Map([...rows.entries()]
    .filter(([id]) => Number(id) > 0)
    .map(([id, row]) => [Number(id), {
      ...row,
      id: Number(id),
      cost: toFiniteNumber(row?.cost),
      items: Array.isArray(row?.items) ? row.items : [],
    }]));
}

export function normalizeCyclicStoryConfig(config = {}) {
  const globalsSource = config.globals || config.global || {};
  const items = normalizeRowMap(config.items || config.cItem);
  const itemNames = normalizeItemNames(config.itemNames || items);
  const flowers = normalizeFlowers(config.flowers || config.cFlower);
  for (const [flowerId, flower] of flowers.entries()) {
    if (!flower.name || flower.name === `花朵-${flowerId}`) {
      flower.name = itemNames[flowerId] || itemNames[String(flowerId)] || `花朵-${flowerId}`;
    }
  }
  return {
    orders: normalizeOrders(config.orders || config.actCyclicStory || config.rows),
    globals: {
      expOrderMax: toFiniteNumber(
        globalsSource.expOrderMax ?? globalsSource.$expValueMax ?? config.expOrderMax,
      ),
      expValue: toFiniteNumber(
        globalsSource.expValue ?? config.expValue,
        toFiniteNumber(globalsSource.$expValue, 0) / 10_000,
      ),
      goldValue: toFiniteNumber(
        globalsSource.goldValue ?? config.goldValue,
        toFiniteNumber(globalsSource.$goldValue, 0) / 10_000,
      ),
      qualityValue: normalizeNumberMap(
        globalsSource.qualityValue ?? globalsSource.$qualityValue ?? config.qualityValue,
      ),
    },
    flowers,
    items,
    itemNames,
    sourcePath: config.sourcePath || null,
  };
}

export function loadCyclicStoryConfig(configPath = DEFAULT_STATIC_CONFIG_PATH) {
  const cacheKey = String(configPath);
  if (CYCLIC_STORY_CONFIG_CACHE.has(cacheKey)) return CYCLIC_STORY_CONFIG_CACHE.get(cacheKey);
  if (!fs.existsSync(configPath)) {
    const empty = normalizeCyclicStoryConfig({ sourcePath: configPath });
    CYCLIC_STORY_CONFIG_CACHE.set(cacheKey, empty);
    return empty;
  }

  const raw = JSON.parse(fs.readFileSync(configPath, "utf8"));
  const storyRows = decodeConfigRows(findConfigTable(raw, "c_actCyclicStory"), "c_actCyclicStory");
  const flowerRows = decodeConfigRows(findConfigTable(raw, "c_flower"), "c_flower");
  const itemRows = decodeConfigRows(findConfigTable(raw, "c_item"), "c_item");
  const globalRow = storyRows.find((row) => Number(row?.id) === -1) || {};
  const loaded = normalizeCyclicStoryConfig({
    orders: storyRows.filter((row) => Number(row?.id) > 0),
    globals: globalRow,
    flowers: flowerRows,
    items: itemRows,
    itemNames: itemRows,
    sourcePath: configPath,
  });
  CYCLIC_STORY_CONFIG_CACHE.set(cacheKey, loaded);
  return loaded;
}

export function safeLoadConfig(options = {}) {
  if (Object.hasOwn(options, "cyclicStoryConfig")) {
    return normalizeCyclicStoryConfig(options.cyclicStoryConfig);
  }
  try {
    return loadCyclicStoryConfig(options.configPath || DEFAULT_STATIC_CONFIG_PATH);
  } catch {
    return normalizeCyclicStoryConfig();
  }
}
