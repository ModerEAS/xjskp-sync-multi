import { formatWanNumber } from "./status-format.mjs";

import { pick, toNumber, resolveNowMs, ITEM_IDS, USER_ITEM_PROP_BY_ID, GARDEN_RESOURCE_DEFS, hasOwn } from "./garden-state-shared.mjs";

export function getUsrData(sync) {
  const usrTot = sync?.$usrTot || {};
  return usrTot.data || usrTot.usr || usrTot || {};
}

function getUsrDataEntry(sync) {
  const usrTot = sync?.$usrTot || {};
  if (usrTot.data && typeof usrTot.data === "object") return { data: usrTot.data, path: "$usrTot.data" };
  if (usrTot.usr && typeof usrTot.usr === "object") return { data: usrTot.usr, path: "$usrTot.usr" };
  return { data: usrTot, path: "$usrTot" };
}

export function itemDeltaMaps(itemAddChg) {
  if (!itemAddChg || typeof itemAddChg !== "object") return [];
  const maps = [];
  if (itemAddChg.itemMap && typeof itemAddChg.itemMap === "object") {
    maps.push(itemAddChg.itemMap);
  }
  for (const record of itemAddChg.itemAddRcdList || []) {
    if (record?.itemMap && typeof record.itemMap === "object") maps.push(record.itemMap);
  }
  return maps;
}

function collapseItemAddChg(itemAddChg) {
  const itemMap = {};
  const directItemIds = itemIdsInMaps(itemAddChg?.itemMap);
  let mapIndex = 0;
  for (const deltaMap of itemDeltaMaps(itemAddChg)) {
    for (const [itemId, delta] of Object.entries(deltaMap)) {
      if (mapIndex > 0 && directItemIds.has(String(itemId))) continue;
      itemMap[itemId] = toNumber(itemMap[itemId]) + toNumber(delta);
    }
    mapIndex += 1;
  }
  return itemMap;
}

function mergeItemAddChgContainers(rootValue, nestedValue) {
  if (!rootValue || typeof rootValue !== "object") return nestedValue;
  if (!nestedValue || typeof nestedValue !== "object") return rootValue;
  return {
    ...rootValue,
    ...nestedValue,
    itemMap: {
      ...collapseItemAddChg(rootValue),
      ...collapseItemAddChg(nestedValue),
    },
    itemAddRcdList: [],
  };
}

function mergeOiContainers(rootValue, nestedValue) {
  if (!rootValue || typeof rootValue !== "object") return nestedValue;
  if (!nestedValue || typeof nestedValue !== "object") return rootValue;
  const merged = { ...rootValue, ...nestedValue };
  for (const key of ["bd", "bi", "bo"]) {
    const map = { ...(rootValue[key] || {}), ...(nestedValue[key] || {}) };
    if (Object.keys(map).length) merged[key] = map;
  }
  return merged;
}

export function getUsrMergeUpdate(update) {
  const nested = update?.$usrTot || {};
  const itemAddChg = mergeItemAddChgContainers(update?.itemAddChg, nested.itemAddChg);
  const oi = mergeOiContainers(update?.oi, nested.oi);
  return {
    ...nested,
    ...(itemAddChg ? { itemAddChg } : {}),
    ...(oi ? { oi } : {}),
  };
}

export function itemIdsInMaps(...maps) {
  const itemIds = new Set();
  for (const map of maps) {
    if (!map || typeof map !== "object") continue;
    for (const itemId of Object.keys(map)) {
      itemIds.add(String(itemId));
    }
  }
  return itemIds;
}

function userItemPropName(itemId) {
  return USER_ITEM_PROP_BY_ID[String(itemId)] || USER_ITEM_PROP_BY_ID[Number(itemId)] || null;
}

export function applyAbsoluteUserItem(data, bag, itemId, count) {
  const propName = userItemPropName(itemId);
  if (propName) {
    data[propName] = toNumber(count);
    return;
  }
  bag[itemId] = count;
}

export function applyDeltaUserItem(data, bag, baseBag, itemId, delta, updateBag = null, options = {}) {
  const propName = userItemPropName(itemId);
  const deltaCount = toNumber(delta);
  if (propName) {
    data[propName] = toNumber(data[propName]) + deltaCount;
    return;
  }

  if (options.skipWaterDropBagDelta && Number(itemId) === ITEM_IDS.WATER_DROP) {
    return;
  }

  const baseCount = toNumber(baseBag[itemId]);
  if (updateBag && hasOwn(updateBag, itemId)) {
    const updateCount = toNumber(updateBag[itemId]);
    const expectedCount = baseCount + deltaCount;
    if (updateCount === baseCount && updateCount !== expectedCount) {
      bag[itemId] = expectedCount;
    }
  } else {
    bag[itemId] = toNumber(bag[itemId]) + deltaCount;
  }
}

export function summarizeLand(sync, nowMs = Date.now()) {
  const landMap = sync?.usrLandTot?.usrLand?.landMap || {};
  const resolvedNowMs = resolveNowMs(nowMs);
  const rows = Object.entries(landMap)
    .map(([landId, land]) => {
      const nextMs = land?.nextTime ? Date.parse(land.nextTime) : 0;
      const mature = land?.state === 3 || (land?.state === 2 && nextMs && nextMs <= resolvedNowMs);
      const empty = !land || Object.keys(land).length === 0 || land.state == null || land.state === 0;
      return {
        landId: Number(landId),
        flowerId: land?.flowerId || 0,
        state: land?.state ?? null,
        lvl: land?.lvl ?? null,
        harvestCnt: land?.harvestCnt ?? null,
        nextTime: land?.nextTime || null,
        mature,
        empty,
      };
    })
    .sort((a, b) => a.landId - b.landId);
  return {
    total: rows.length,
    empty: rows.filter((r) => r.empty).map((r) => r.landId),
    mature: rows.filter((r) => r.mature).map((r) => pick(r, ["landId", "flowerId", "state", "lvl", "harvestCnt", "nextTime"])),
    growing: rows.filter((r) => !r.empty && !r.mature).map((r) => pick(r, ["landId", "flowerId", "state", "lvl", "harvestCnt", "nextTime"])),
    rows,
  };
}

export function getBag(sync) {
  const usrTot = sync?.$usrTot || {};
  const usrData = getUsrData(sync);
  return usrData.bag || usrData.itemMap || usrTot.bag || usrTot.itemMap || {};
}

export function getItemCount(sync, itemId) {
  const bag = getBag(sync);
  return toNumber(bag[itemId] ?? bag[String(itemId)]);
}

function getResourceCount(sync, def) {
  if (def.propName) {
    const { data, path } = getUsrDataEntry(sync);
    if (hasOwn(data, def.propName) && data[def.propName] != null && data[def.propName] !== "") {
      return {
        count: toNumber(data[def.propName]),
        sourcePath: `${path}.${def.propName}`,
      };
    }
  }

  return {
    count: getItemCount(sync, def.itemId),
    sourcePath: `$usrTot.data.bag[${def.itemId}]`,
  };
}

export function getGardenResourceStatus(sync, resourceDefs = GARDEN_RESOURCE_DEFS) {
  return Object.fromEntries(resourceDefs.map((def) => {
    const { count, sourcePath } = getResourceCount(sync, def);
    return [def.key, {
      ...def,
      count,
      displayText: def.key === "gold" ? formatWanNumber(count) : String(count),
      sourcePath,
    }];
  }));
}

export function getItemExt(sync, itemId) {
  const usrTot = sync?.$usrTot || {};
  const usrData = getUsrData(sync);
  const itemExtMap = usrData.itemExtMap || usrTot.itemExtMap || {};
  return itemExtMap[itemId] || itemExtMap[String(itemId)] || null;
}

export function positiveNumber(value, fallback = 0) {
  const n = toNumber(value, fallback);
  return n > 0 ? n : fallback;
}

