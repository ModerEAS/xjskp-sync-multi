import fs from "node:fs";

import {
  getDoubleGoldStatus,
  getItemCount,
} from "./garden-state.mjs";
import {
  formatDateTime,
  formatDuration,
  flowerName,
} from "./status-format.mjs";
import {
  loadFlowerArtConfig,
  loadItemNameMap,
  summarizeFlowerArtInventory,
} from "./order-state.mjs";

export const FLOWER_RACK_IFACES = {
  sell: "gs.flowerRack.sell",
  recvSellMoney: "gs.flowerRack.recvSellMoney",
  recvOneKey: "gs.flowerRack.recvOneKey",
  makeFlowerArt: "gs.flowerArt.makeFlowerArt",
};

export const TARGET_FLOWER_RACK_ART_ID = 301722;
export const TARGET_FLOWER_RACK_ART_NAME = "丹青瓷瓶：轻紫大花葱 + 蓝叶苏铁 + 粉鹤芋";
export const FLOWER_RACK_GROUP_SIZE = 12;
export const FLOWER_RACK_TARGET_GROUPS = 6;
export const FLOWER_RACK_REQUIRED_ART_COUNT = FLOWER_RACK_GROUP_SIZE * FLOWER_RACK_TARGET_GROUPS;
export const FLOWER_RACK_DOUBLE_GOLD_MIN_REMAINING_MS = 60 * 1000;
export const FLOWER_RACK_SELL_SECONDS_PER_ITEM = 240;

export const FLOWER_RACK_ART_PRESETS = Object.freeze({
  305101: {
    artId: 305101,
    name: "藤韵花篮：棉花小熊 + 轮生冬青 + 粉红木槿花",
  },
  301722: {
    artId: 301722,
    name: TARGET_FLOWER_RACK_ART_NAME,
  },
  302003: {
    artId: 302003,
    name: "幽木流芳：星河映蕊 + 粉樱月见草 + 金白德鸢",
  },
  302009: {
    artId: 302009,
    name: "幽木流芳：星河映蕊 + 蜜合月见草 + 金白德鸢",
  },
});
export const FLOWER_RACK_ALLOWED_TARGET_ART_IDS = Object.freeze(
  Object.keys(FLOWER_RACK_ART_PRESETS).map((value) => Number(value)),
);

export function normalizeFlowerRackTargetArtId(value) {
  if (value == null || value === "") return null;
  const artId = Number(value);
  return FLOWER_RACK_ALLOWED_TARGET_ART_IDS.includes(artId) ? artId : null;
}

export function isAllowedFlowerRackTargetArtId(value) {
  if (value == null || value === "") return true;
  return FLOWER_RACK_ALLOWED_TARGET_ART_IDS.includes(Number(value));
}

function toNumber(value, fallback = 0) {
  if (value == null || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function pickPositiveNumber(values, fallback) {
  for (const value of values) {
    const n = toNumber(value, null);
    if (n != null && n > 0) return n;
  }
  return fallback;
}

function toTimeMs(value) {
  if (value == null || value === "") return 0;
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function getFlowerRackMap(sync) {
  const rackTot = sync?.flowerRackTot || {};
  return rackTot.flowerRackMap
    || rackTot.flowerRack?.flowerRackMap
    || sync?.flowerRackMap
    || {};
}

function isEmptyRack(row) {
  if (!row || typeof row !== "object") return true;
  return !toNumber(row.iid ?? row.itemId, 0) || !toTimeMs(row.sellStartTime);
}

function safeLoadFlowerArtConfig(options = {}) {
  if (Object.hasOwn(options, "flowerArtConfig")) return options.flowerArtConfig || {};
  try {
    return loadFlowerArtConfig(options.flowerArtConfigPath);
  } catch {
    return {};
  }
}

function safeLoadItemNameMap(options = {}) {
  if (Object.hasOwn(options, "itemNameMap")) return options.itemNameMap || {};
  try {
    return loadItemNameMap(options.itemNameMapPath);
  } catch {
    return {};
  }
}

function itemName(itemId, itemNameMap = {}) {
  if (!itemId) return "-";
  return itemNameMap[itemId] || itemNameMap[String(itemId)] || `物品-${itemId}`;
}

function getShelfConfig(options = {}) {
  const configuredArtId = getConfiguredTargetArtId(options);
  const groupSize = pickPositiveNumber(
    [options.groupSize, process.env.FLOWER_RACK_GROUP_SIZE],
    FLOWER_RACK_GROUP_SIZE,
  );
  const targetGroups = pickPositiveNumber(
    [options.targetGroups, process.env.FLOWER_RACK_TARGET_GROUPS],
    FLOWER_RACK_TARGET_GROUPS,
  );
  const requiredArtCount = pickPositiveNumber(
    [options.requiredArtCount, process.env.FLOWER_RACK_REQUIRED_ART_COUNT],
    groupSize * targetGroups,
  );
  return {
    artId: configuredArtId,
    enabled: configuredArtId != null,
    groupSize,
    targetGroups,
    requiredArtCount,
  };
}

function getConfiguredTargetArtId(options = {}) {
  if (Object.hasOwn(options, "targetArtId")) {
    if (options.targetArtId == null || options.targetArtId === "") return null;
    const artId = Number(options.targetArtId);
    return Number.isFinite(artId) ? artId : null;
  }
  const settingsPath = options.flowerRackSettingsPath
    || options.settingsPath
    || process.env.FLOWER_RACK_SETTINGS_PATH
    || process.env.PROFILE_SETTINGS_PATH;
  if (settingsPath) {
    try {
      const parsed = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
      if (Object.hasOwn(parsed || {}, "flowerRackTargetArtId")) {
        return normalizeFlowerRackTargetArtId(parsed.flowerRackTargetArtId);
      }
    } catch {
      return null;
    }
  }
  return null;
}

function summarizeIdCounts(ids = []) {
  const counts = new Map();
  for (const idRaw of ids || []) {
    const id = toNumber(idRaw, null);
    if (!id) continue;
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  return [...counts.entries()].map(([itemId, needPerArt]) => ({ itemId, needPerArt }));
}

function getRecipe(sync, artConfig, options = {}) {
  if (!artConfig) {
    return {
      exists: false,
      vaseId: null,
      flowerIds: [],
      materials: [],
      craftableCount: 0,
    };
  }

  const itemNameMap = safeLoadItemNameMap(options);
  const nameMap = options.nameMap || {};
  const vaseId = toNumber(artConfig.vaseId, null);
  const flowerIds = Array.isArray(artConfig.flowerIds)
    ? artConfig.flowerIds.map((id) => toNumber(id, null)).filter(Boolean)
    : [];
  const materials = [];

  if (vaseId) {
    const have = getItemCount(sync, vaseId);
    materials.push({
      kind: "vase",
      itemId: vaseId,
      itemName: itemName(vaseId, itemNameMap),
      needPerArt: 1,
      have,
      stockRequired: false,
      craftableCount: null,
      missingForOne: 0,
    });
  }

  for (const flower of summarizeIdCounts(flowerIds)) {
    const have = getItemCount(sync, flower.itemId);
    materials.push({
      kind: "flower",
      itemId: flower.itemId,
      itemName: flowerName(flower.itemId, nameMap),
      needPerArt: flower.needPerArt,
      have,
      stockRequired: true,
      craftableCount: Math.floor(have / flower.needPerArt),
      missingForOne: Math.max(0, flower.needPerArt - have),
    });
  }
  const stockMaterials = materials.filter((item) => item.stockRequired);

  return {
    exists: true,
    vaseId,
    flowerIds,
    materials,
    craftableCount: stockMaterials.length
      ? Math.min(...stockMaterials.map((item) => item.craftableCount))
      : 0,
  };
}

function getTargetArt(sync, options = {}) {
  const shelfConfig = getShelfConfig(options);
  const { artId, enabled, groupSize, targetGroups, requiredArtCount } = shelfConfig;
  if (!enabled) {
    return {
      enabled: false,
      artId: null,
      name: "不自动上架",
      label: "不自动上架",
      have: 0,
      need: requiredArtCount,
      groupSize,
      targetGroups,
      missingForTarget: 0,
      craftableCount: 0,
      makeNeededCount: 0,
      availableAfterMake: 0,
      canMakeEnough: false,
      recipe: { exists: false, vaseId: null, flowerIds: [], materials: [], craftableCount: 0 },
      vaseId: null,
      flowerIds: [],
      inventoryRow: null,
    };
  }
  const have = getItemCount(sync, artId);
  const inventoryRows = options.flowerArtInventory || summarizeFlowerArtInventory(sync, options);
  const inventoryRow = inventoryRows.find((row) => row.artId === artId) || null;
  const flowerArtConfig = safeLoadFlowerArtConfig(options);
  const artConfig = flowerArtConfig.arts?.[artId] || flowerArtConfig.arts?.[String(artId)] || null;
  const recipe = getRecipe(sync, artConfig, options);
  const missingForTarget = Math.max(0, requiredArtCount - have);
  const canMakeEnough = missingForTarget > 0
    && recipe.exists
    && recipe.craftableCount >= missingForTarget;
  const makeNeededCount = canMakeEnough ? missingForTarget : 0;
  const itemNameMap = safeLoadItemNameMap(options);
  const configuredName = options.targetArtName
    || process.env.FLOWER_RACK_TARGET_ART_NAME
    || FLOWER_RACK_ART_PRESETS[artId]?.name
    || (artId === TARGET_FLOWER_RACK_ART_ID ? TARGET_FLOWER_RACK_ART_NAME : null);
  const name = configuredName || inventoryRow?.artName || itemName(artId, itemNameMap);

  return {
    artId,
    enabled: true,
    name,
    label: inventoryRow?.artLabel || `${name} (${artId})`,
    have,
    need: requiredArtCount,
    groupSize,
    targetGroups,
    missingForTarget,
    craftableCount: recipe.craftableCount,
    makeNeededCount,
    availableAfterMake: have + makeNeededCount,
    canMakeEnough,
    recipe,
    vaseId: recipe.vaseId,
    flowerIds: recipe.flowerIds,
    inventoryRow,
  };
}

export function summarizeFlowerRackRows(sync, options = {}) {
  const nowMs = options.nowMs ?? Date.now();
  const sellSecondsPerItem = toNumber(options.sellSecondsPerItem, FLOWER_RACK_SELL_SECONDS_PER_ITEM);
  const rackMap = getFlowerRackMap(sync);

  return Object.entries(rackMap)
    .map(([rackIdKey, rack]) => {
      const rackId = toNumber(rack?.rackId ?? rackIdKey, null);
      const artId = toNumber(rack?.iid ?? rack?.itemId, 0);
      const num = toNumber(rack?.num, 0);
      const sellStartMs = toTimeMs(rack?.sellStartTime);
      const sellDurationMs = Math.max(0, num * sellSecondsPerItem * 1000);
      const elapsedMs = sellStartMs ? Math.max(0, nowMs - sellStartMs) : 0;
      const remainingMs = sellStartMs ? Math.max(0, sellDurationMs - elapsedMs) : null;
      const empty = isEmptyRack(rack);
      const collectable = !empty && remainingMs === 0;
      const selling = !empty && !collectable;
      const state = empty ? "empty" : collectable ? "collectable" : "selling";
      const statusText = empty ? "空位" : collectable ? "金币可收" : "售卖中";

      return {
        rackId,
        artId: artId || null,
        num,
        sellStartTime: rack?.sellStartTime || null,
        sellStartTimeText: formatDateTime(rack?.sellStartTime),
        sellDurationMs,
        elapsedMs,
        remainingMs,
        remainingText: empty ? "-" : formatDuration(remainingMs),
        empty,
        selling,
        collectable,
        state,
        statusText,
      };
    })
    .filter((row) => row.rackId != null)
    .sort((a, b) => a.rackId - b.rackId);
}

export function summarizeFlowerRackStatus(sync, options = {}) {
  const nowMs = options.nowMs ?? Date.now();
  const doubleGold = options.doubleGold || getDoubleGoldStatus(sync, nowMs);
  const minRemainingMs = toNumber(options.doubleGoldMinRemainingMs, FLOWER_RACK_DOUBLE_GOLD_MIN_REMAINING_MS);
  const doubleGoldReady = Boolean(doubleGold.active && doubleGold.remainingMs > minRemainingMs);
  const doubleGoldGate = {
    active: Boolean(doubleGold.active),
    ready: doubleGoldReady,
    remainingMs: doubleGold.remainingMs ?? 0,
    remainingText: doubleGold.active ? formatDuration(doubleGold.remainingMs ?? 0) : "未开启",
    eTime: doubleGold.eTime ?? null,
    eTimeText: formatDateTime(doubleGold.eTime),
    minRemainingMs,
    reasonText: doubleGoldReady
      ? "双倍金币剩余大于1分钟"
      : !doubleGold.active
        ? "双倍金币未开启"
        : "双倍金币剩余不足1分钟",
  };
  const rackRows = summarizeFlowerRackRows(sync, options);
  const collectableRows = rackRows.filter((row) => row.collectable);
  const emptyOrCollectedRows = rackRows.filter((row) => row.empty || row.collectable);
  const targetArt = getTargetArt(sync, options);
  const groupSize = targetArt.groupSize;
  const targetGroups = targetArt.targetGroups;
  const requiredArtCount = targetArt.need;
  const targetText = targetArt.enabled
    ? `${targetArt.name}(${targetArt.artId})`
    : targetArt.name;

  let sellPlanRows = [];
  let reasonText = doubleGoldGate.reasonText;
  if (doubleGoldReady) {
    if (!targetArt.enabled) {
      reasonText = collectableRows.length
        ? "当前账号未设置上架花艺，只收取到期花架金币"
        : "当前账号未设置上架花艺，不自动制作或上架花艺";
    } else if (!emptyOrCollectedRows.length) {
      reasonText = "没有空花架或到期金币可收";
    } else if (targetArt.have < requiredArtCount && !targetArt.recipe.exists) {
      reasonText = `${targetText}库存不足且缺少制作配方：库存${targetArt.have}/${requiredArtCount}，只收花架金币，不重新上架`;
    } else if (targetArt.have < requiredArtCount && !targetArt.canMakeEnough) {
      reasonText = `${targetText}库存+可制作不足：库存${targetArt.have}，可制作${targetArt.craftableCount}，需要${requiredArtCount}，只收花架金币，不重新上架`;
    } else {
      const maxGroupsByStock = Math.floor(targetArt.availableAfterMake / groupSize);
      const sellCount = Math.min(targetGroups, maxGroupsByStock, emptyOrCollectedRows.length);
      sellPlanRows = emptyOrCollectedRows.slice(0, sellCount);
      reasonText = sellPlanRows.length
        ? `计划上架${targetText} ${sellPlanRows.length}组，每组${groupSize}个`
        : "没有可用花架空位";
    }
  }

  const collectActions = doubleGoldReady
    ? collectableRows.map((row) => ({
      type: "recvSellMoney",
      iface: FLOWER_RACK_IFACES.recvSellMoney,
      args: { rackId: row.rackId },
      rackId: row.rackId,
      outcomeText: `收取花架${row.rackId}金币`,
    }))
    : [];
  const makeActions = doubleGoldReady && targetArt.enabled && sellPlanRows.length && targetArt.makeNeededCount > 0
    ? [{
      type: "makeFlowerArt",
      iface: FLOWER_RACK_IFACES.makeFlowerArt,
      args: {
        vaseId: targetArt.vaseId,
        flowersIds: targetArt.flowerIds,
        num: targetArt.makeNeededCount,
      },
      artId: targetArt.artId,
      artName: targetArt.name,
      num: targetArt.makeNeededCount,
      outcomeText: `制作${targetText} x${targetArt.makeNeededCount}`,
    }]
    : [];
  const sellActions = doubleGoldReady && targetArt.enabled
    ? sellPlanRows.map((row) => ({
      type: "sell",
      iface: FLOWER_RACK_IFACES.sell,
      args: { rackId: row.rackId, iid: targetArt.artId, num: groupSize },
      rackId: row.rackId,
      artId: targetArt.artId,
      artName: targetArt.name,
      num: groupSize,
      outcomeText: `花架${row.rackId}上架${targetArt.name}(${targetArt.artId}) x${groupSize}`,
    }))
    : [];
  const actions = [...collectActions, ...makeActions, ...sellActions];

  return {
    exists: rackRows.length > 0,
    rows: rackRows,
    doubleGoldGate,
    targetArt,
    collectableCount: collectableRows.length,
    emptyCount: rackRows.filter((row) => row.empty).length,
    sellingCount: rackRows.filter((row) => row.selling).length,
    sellPlanCount: sellActions.length,
    actionCount: actions.length,
    receivedCount: collectActions.length,
    makeActionCount: makeActions.length,
    madeCount: makeActions.reduce((sum, action) => sum + toNumber(action.num), 0),
    shelvedCount: sellActions.length,
    reasonText,
    actions,
  };
}
