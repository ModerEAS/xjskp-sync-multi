import { getTimeAuthoritySnapshot } from "./time-authority.mjs";

export function pick(obj, keys) {
  const out = {};
  for (const key of keys) out[key] = obj?.[key];
  return out;
}

export function toNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function resolveNowMs(timeInput, fallbackNowMs = Date.now()) {
  if (typeof timeInput === "number") {
    return Number.isFinite(timeInput) ? timeInput : fallbackNowMs;
  }

  if (timeInput && typeof timeInput === "object") {
    const timeAuthority = timeInput.timeAuthority && typeof timeInput.timeAuthority === "object"
      ? timeInput.timeAuthority
      : timeInput;
    const localNowMs = Number.isFinite(timeInput.nowMs) ? timeInput.nowMs : fallbackNowMs;
    const snapshot = getTimeAuthoritySnapshot(timeAuthority, { nowMs: localNowMs });
    if (snapshot.trusted && Number.isFinite(snapshot.correctedNowMs)) {
      return snapshot.correctedNowMs;
    }
    if (!Object.hasOwn(timeAuthority || {}, "lastAcceptedSample")
      && timeAuthority.trusted === true
      && Number.isFinite(timeAuthority.correctedNowMs)) {
      return timeAuthority.correctedNowMs;
    }
    if (Number.isFinite(timeInput.nowMs)) return timeInput.nowMs;
  }

  return fallbackNowMs;
}

export function toTimeMs(value) {
  if (value == null || value === "") return 0;
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const n = Date.parse(value);
  return Number.isFinite(n) ? n : 0;
}

export function cloneMap(map) {
  return map && typeof map === "object" ? { ...map } : {};
}

export function hasObjectKeys(value) {
  return value && typeof value === "object" && Object.keys(value).length > 0;
}

export function sameLocalDayMs(leftMs, rightMs) {
  if (!leftMs || !rightMs) return false;
  const left = new Date(leftMs);
  const right = new Date(rightMs);
  return left.getFullYear() === right.getFullYear()
    && left.getMonth() === right.getMonth()
    && left.getDate() === right.getDate();
}

export const ITEM_IDS = {
  EXPERIENCE: 2,
  WATER_DROP: 7,
  YUANBAO: 1,
  GOLD: 11,
  FLOWER_SHOP_COIN: 1002,
  PEARL: 1006,
  SATIN_SILK: 1106,
  BUILDING_MATERIAL: 1340,
};

export const USER_ITEM_PROP_BY_ID = {
  [ITEM_IDS.EXPERIENCE]: "lvlExp",
};

export const GARDEN_RESOURCE_DEFS = [
  { key: "pearl", label: "珍珠", itemId: ITEM_IDS.PEARL },
  { key: "flowerShopCoin", label: "花坊币", itemId: ITEM_IDS.FLOWER_SHOP_COIN },
  { key: "satinSilk", label: "丝绸/绸缎", itemId: ITEM_IDS.SATIN_SILK },
  { key: "buildingMaterial", label: "建材", itemId: ITEM_IDS.BUILDING_MATERIAL },
  { key: "yuanbao", label: "元宝", itemId: ITEM_IDS.YUANBAO, propName: "dmd" },
  { key: "gold", label: "金币", itemId: ITEM_IDS.GOLD, propName: "gld" },
];

export const DEFAULT_WATER_DROP_RESTORE = {
  displayLimit: 65,
  restoreAmount: 1,
  restoreIntervalMs: 120 * 1000,
};

export function hasOwn(value, key) {
  return Object.prototype.hasOwnProperty.call(value || {}, key);
}

