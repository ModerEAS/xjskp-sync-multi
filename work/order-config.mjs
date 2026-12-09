// work/order-config.mjs — 订单相关静态配置解码（c_flowerArt / c_item / c_orderCustomerNpc / c_orderFlower / c_orderRwd）
// 由 work/order-state.mjs 按功能拆分而来（纯搬迁，逻辑与文案未改）。

import fs from "node:fs";
import { decodeConfigRows as decodeStaticConfigRows, findConfigTable as findStaticConfigTable } from "./flower-level-config.mjs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";
import { toNumber } from "./order-shared.mjs";

const ORDER_MILESTONE_CONFIG_TABLE = "c_orderRwd";

const orderMilestoneConfigCache = new Map();

const DEFAULT_GAME_CONFIG_PATH = getDefaultStaticConfigPath();

const flowerArtConfigCache = new Map();

const itemNameMapCache = new Map();

const orderCustomerNpcConfigCache = new Map();

const orderFlowerConfigCache = new Map();

export function loadFlowerArtConfig(filePath = DEFAULT_GAME_CONFIG_PATH) {
  const cacheKey = filePath;
  if (flowerArtConfigCache.has(cacheKey)) return flowerArtConfigCache.get(cacheKey);

  const config = JSON.parse(fs.readFileSync(filePath, "utf8"));
  const table = findStaticConfigTable(config, "c_flowerArt");
  const rows = decodeStaticConfigRows(table, "c_flowerArt");
  const arts = {};
  let globals = {};

  for (const row of rows) {
    const artId = toNumber(row.id, null);
    if (artId > 0) {
      arts[artId] = {
        id: artId,
        lvl: toNumber(row.lvl, null),
        cOrder: toNumber(row.cOrder, null),
        wgt: toNumber(row.wgt, null),
        vaseId: toNumber(row.vase, null),
        flowerIds: Array.isArray(row.flowers)
          ? row.flowers.map((id) => toNumber(id, null)).filter(Boolean)
          : [],
        sPrice: row.sPrice || null,
        cPrice: row.cPrice || null,
        createRwd: row.createRwd || null,
        artExpAdd: toNumber(row.artExpAdd, null),
      };
    } else if (artId === -1) {
      globals = row;
    }
  }

  const loaded = {
    sourcePath: filePath,
    arts,
    customerNeedNum: toNumber(globals.$cusNeedNum, null),
    customerMax: toNumber(globals.$cusMax, null),
    customerCreateCd: toNumber(globals.$cusCreateCd, null),
    customerCreateNum: toNumber(globals.$cusCreateNum, null),
  };

  flowerArtConfigCache.set(cacheKey, loaded);
  return loaded;
}

export function loadItemNameMap(filePath = DEFAULT_GAME_CONFIG_PATH) {
  const cacheKey = filePath;
  if (itemNameMapCache.has(cacheKey)) return itemNameMapCache.get(cacheKey);

  const config = JSON.parse(fs.readFileSync(filePath, "utf8"));
  const table = findStaticConfigTable(config, "c_item");
  const rows = decodeStaticConfigRows(table, "c_item");
  const names = {};
  for (const row of rows) {
    const itemId = toNumber(row.id, null);
    if (itemId > 0 && row.name) names[itemId] = row.name;
  }

  itemNameMapCache.set(cacheKey, names);
  return names;
}

export function loadOrderCustomerNpcConfig(filePath = DEFAULT_GAME_CONFIG_PATH) {
  const cacheKey = filePath;
  if (orderCustomerNpcConfigCache.has(cacheKey)) return orderCustomerNpcConfigCache.get(cacheKey);

  const config = JSON.parse(fs.readFileSync(filePath, "utf8"));
  const table = findStaticConfigTable(config, "c_orderCustomerNpc");
  const rows = decodeStaticConfigRows(table, "c_orderCustomerNpc");
  const npcs = {};
  let globals = {};

  for (const row of rows) {
    const npcId = toNumber(row.id, null);
    if (npcId > 0) {
      npcs[npcId] = {
        id: npcId,
        name: row.name || null,
        maintaskId: toNumber(row.maintaskId, null),
        pathId: toNumber(row.pathId, null),
        raw: row,
      };
    } else if (npcId === -1) {
      globals = row;
    }
  }

  const loaded = {
    sourcePath: `${filePath}: c_orderCustomerNpc`,
    npcs,
    npcIds: Array.isArray(globals.$npcId)
      ? globals.$npcId.map((id) => toNumber(id, null)).filter((id) => id != null)
      : Object.keys(npcs).map((id) => Number(id)).filter((id) => Number.isFinite(id)),
    createCdSeconds: Array.isArray(globals.$createCd) ? globals.$createCd : null,
    createNum: Array.isArray(globals.$createNum) ? globals.$createNum : null,
    npcMax: toNumber(globals.$npcMax, null),
    npcMaxDay: toNumber(globals.$npcMaxDay, null),
    firstNpcId: toNumber(globals.$firstNPC, null),
    globals,
  };

  orderCustomerNpcConfigCache.set(cacheKey, loaded);
  return loaded;
}

function safeLoadOrderCustomerNpcConfig(options = {}) {
  if (Object.hasOwn(options, "orderCustomerNpcConfig")) {
    return options.orderCustomerNpcConfig || {};
  }
  try {
    return loadOrderCustomerNpcConfig(options.orderCustomerNpcConfigPath || DEFAULT_GAME_CONFIG_PATH);
  } catch {
    return {};
  }
}

export function loadOrderFlowerConfig(filePath = DEFAULT_GAME_CONFIG_PATH) {
  const cacheKey = filePath;
  if (orderFlowerConfigCache.has(cacheKey)) return orderFlowerConfigCache.get(cacheKey);

  const config = JSON.parse(fs.readFileSync(filePath, "utf8"));
  const table = findStaticConfigTable(config, "c_orderFlower");
  const rows = decodeStaticConfigRows(table, "c_orderFlower");
  const globals = rows.find((row) => toNumber(row.id, null) === -1) || {};
  const loaded = {
    sourcePath: `${filePath}: c_orderFlower`,
    orderMax: toNumber(globals.$orderMax, null),
    orderCdSeconds: toNumber(globals.$orderCd, null),
    dailyMax: toNumber(globals.$dailyMax, null),
    globals,
  };

  orderFlowerConfigCache.set(cacheKey, loaded);
  return loaded;
}

// c_orderRwd 的档位门槛在全局行（id=-1）的 $targetNum，默认 [15,30,45,60]。
// 客户端 _init 用 o.$targetNum[i-1] 作为第 i 档的门槛。
export function loadOrderMilestoneConfig(filePath = DEFAULT_GAME_CONFIG_PATH) {
  const cacheKey = filePath;
  if (orderMilestoneConfigCache.has(cacheKey)) return orderMilestoneConfigCache.get(cacheKey);

  const config = JSON.parse(fs.readFileSync(filePath, "utf8"));
  const table = findStaticConfigTable(config, ORDER_MILESTONE_CONFIG_TABLE);
  const rows = decodeStaticConfigRows(table, ORDER_MILESTONE_CONFIG_TABLE);
  const globals = rows.find((row) => toNumber(row.id, null) === -1) || {};
  const rawTargets = Array.isArray(globals.$targetNum) ? globals.$targetNum : [];
  const targets = rawTargets
    .map((need) => toNumber(need, null))
    .filter((need) => Number.isSafeInteger(need) && need > 0);
  const loaded = {
    sourcePath: `${filePath}: ${ORDER_MILESTONE_CONFIG_TABLE}.$targetNum`,
    targets,
    known: targets.length > 0,
  };

  orderMilestoneConfigCache.set(cacheKey, loaded);
  return loaded;
}

function safeLoadFlowerArtConfig(options = {}) {
  if (Object.hasOwn(options, "flowerArtConfig")) return options.flowerArtConfig || {};
  try {
    return loadFlowerArtConfig(options.flowerArtConfigPath || DEFAULT_GAME_CONFIG_PATH);
  } catch {
    return {};
  }
}

function safeLoadItemNameMap(options = {}) {
  if (Object.hasOwn(options, "itemNameMap")) return options.itemNameMap || {};
  try {
    return loadItemNameMap(options.itemNameMapPath || DEFAULT_GAME_CONFIG_PATH);
  } catch {
    return {};
  }
}

// 跨模块/门面需要，但原文件未 export 的符号（补导出，语义不变）：
export {
  safeLoadFlowerArtConfig,
  safeLoadItemNameMap,
  safeLoadOrderCustomerNpcConfig,
};
