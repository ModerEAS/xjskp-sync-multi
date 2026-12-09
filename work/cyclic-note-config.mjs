import fs from "node:fs";

import { decodeConfigRows, findConfigTable } from "./flower-level-config.mjs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";

// 周期笔记活动的常量、配置加载与底层取值/归一化辅助。
export const CYCLIC_NOTE_IFACES = {
  enter: "gs.actCyclicNote.enter",
  recvTaskRwd: "gs.actCyclicNote.recvTaskRwd",
};
export const CYCLIC_NOTE_ACTIVITY_TYPE = 4002;
export const CYCLIC_NOTE_SCORE_ITEM_ID = 1107;
export const CYCLIC_NOTE_MAX_TASK_SLOTS = 3;

const DEFAULT_STATIC_CONFIG_PATH = getDefaultStaticConfigPath();
const CYCLIC_NOTE_CONFIG_CACHE = new Map();
export const CYCLIC_NOTE_PHASE_ACTIVE = 2;

export function toNumber(value, fallback = 0) {
  if (value == null || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function toFiniteNumberOrNull(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function isSafeNonNegativeInteger(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

export function isSafePositiveInteger(value) {
  return Number.isSafeInteger(value) && value > 0;
}

export function getMapValue(map, key) {
  if (map instanceof Map) return map.get(key) ?? map.get(String(key)) ?? null;
  return map?.[key] ?? map?.[String(key)] ?? null;
}

export function getOwnMapEntry(map, key) {
  if (map instanceof Map) {
    if (map.has(key)) return { exists: true, value: map.get(key) };
    const stringKey = String(key);
    if (map.has(stringKey)) return { exists: true, value: map.get(stringKey) };
    return { exists: false, value: null };
  }
  if (!map || typeof map !== "object") return { exists: false, value: null };
  const stringKey = String(key);
  return Object.hasOwn(map, stringKey)
    ? { exists: true, value: map[stringKey] }
    : { exists: false, value: null };
}

export function readOwnedPath(root, path) {
  let current = root;
  for (const segment of path) {
    if (!current || typeof current !== "object" || !Object.hasOwn(current, segment)) {
      return { exists: false, value: null };
    }
    current = current[segment];
  }
  return { exists: true, value: current };
}

export function itemName(itemId, itemNameMap = {}) {
  if (!itemId) return `物品-${itemId}`;
  return itemNameMap[itemId] || itemNameMap[String(itemId)] || `物品-${itemId}`;
}

export function normalizeRowMap(value) {
  if (value instanceof Map) {
    return new Map(
      [...value.entries()]
        .map(([key, row]) => {
          const normalizedKey = toFiniteNumberOrNull(key) ?? key;
          return [normalizedKey, row];
        }),
    );
  }

  if (Array.isArray(value)) {
    return new Map(
      value
        .map((row) => {
          const rowId = toFiniteNumberOrNull(row?.id);
          return rowId != null ? [rowId, row] : null;
        })
        .filter(Boolean),
    );
  }

  if (value && typeof value === "object") {
    return new Map(
      Object.entries(value).map(([key, row]) => {
        const rowId = toFiniteNumberOrNull(row?.id) ?? toFiniteNumberOrNull(key) ?? key;
        return [rowId, row];
      }),
    );
  }

  return new Map();
}

export function normalizeItemNames(value) {
  if (value instanceof Map) {
    return Object.fromEntries([...value.entries()].map(([key, name]) => [String(key), name]));
  }
  if (Array.isArray(value)) {
    return Object.fromEntries(
      value
        .map((row) => {
          const itemId = toFiniteNumberOrNull(row?.id);
          return itemId != null && row?.name ? [String(itemId), row.name] : null;
        })
        .filter(Boolean),
    );
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, rowOrName]) => {
        if (rowOrName && typeof rowOrName === "object") {
          const itemId = toFiniteNumberOrNull(rowOrName.id) ?? toFiniteNumberOrNull(key) ?? key;
          return [String(itemId), rowOrName.name || `物品-${itemId}`];
        }
        return [String(key), rowOrName];
      }),
    );
  }
  return {};
}

export function normalizeCyclicNoteConfig(config) {
  if (!config) {
    return {
      actCyclicNote: new Map(),
      taskType: new Map(),
      itemNames: {},
      sourcePath: null,
    };
  }

  if (config.actCyclicNote instanceof Map && config.taskType instanceof Map) {
    return {
      actCyclicNote: config.actCyclicNote,
      taskType: config.taskType,
      itemNames: normalizeItemNames(config.itemNames),
      sourcePath: config.sourcePath || null,
    };
  }

  return {
    actCyclicNote: normalizeRowMap(config.actCyclicNote || config.tasks || config.rows),
    taskType: normalizeRowMap(config.taskType || config.taskTypes),
    itemNames: normalizeItemNames(config.itemNames || config.items || config.cItem),
    sourcePath: config.sourcePath || null,
  };
}

export function loadCyclicNoteConfig(configPath = DEFAULT_STATIC_CONFIG_PATH) {
  const cacheKey = configPath;
  if (CYCLIC_NOTE_CONFIG_CACHE.has(cacheKey)) return CYCLIC_NOTE_CONFIG_CACHE.get(cacheKey);

  if (!fs.existsSync(configPath)) {
    const empty = normalizeCyclicNoteConfig({ sourcePath: configPath });
    CYCLIC_NOTE_CONFIG_CACHE.set(cacheKey, empty);
    return empty;
  }

  const raw = JSON.parse(fs.readFileSync(configPath, "utf8"));
  const actRows = decodeConfigRows(findConfigTable(raw, "c_actCyclicNote"), "c_actCyclicNote");
  const taskTypeRows = decodeConfigRows(findConfigTable(raw, "c_task_type"), "c_task_type");
  const itemRows = decodeConfigRows(findConfigTable(raw, "c_item"), "c_item");
  const loaded = normalizeCyclicNoteConfig({
    actCyclicNote: actRows,
    taskType: taskTypeRows,
    itemNames: itemRows,
    sourcePath: configPath,
  });
  CYCLIC_NOTE_CONFIG_CACHE.set(cacheKey, loaded);
  return loaded;
}

export function safeLoadCyclicNoteConfig(options = {}) {
  if (Object.hasOwn(options, "cyclicNoteConfig")) {
    return normalizeCyclicNoteConfig(options.cyclicNoteConfig);
  }
  try {
    return loadCyclicNoteConfig(options.configPath || DEFAULT_STATIC_CONFIG_PATH);
  } catch {
    return normalizeCyclicNoteConfig();
  }
}

export function safeLoadItemNameMap(options = {}, cyclicNoteConfig = normalizeCyclicNoteConfig()) {
  if (Object.hasOwn(options, "itemNameMap")) return normalizeItemNames(options.itemNameMap);
  return cyclicNoteConfig.itemNames || {};
}
