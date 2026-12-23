import { toNumber, toTimeMs, cloneMap, hasObjectKeys, sameLocalDayMs, hasOwn } from "./garden-state-shared.mjs";
import { itemDeltaMaps, itemIdsInMaps, applyAbsoluteUserItem, applyDeltaUserItem } from "./garden-state-items.mjs";

export function mergeUsrTot(baseUsr = {}, updateUsr = {}) {
  const mergedUsr = { ...baseUsr, ...updateUsr };
  const dataKey = updateUsr.data || baseUsr.data ? "data" : updateUsr.usr || baseUsr.usr ? "usr" : "data";
  const baseData = baseUsr.data || baseUsr.usr || {};
  const updateData = updateUsr.data || updateUsr.usr || {};
  const mergedData = { ...baseData, ...updateData };
  const baseBag = baseData.bag || baseData.itemMap || baseUsr.bag || baseUsr.itemMap || {};
  const updateBag = updateData.bag || updateData.itemMap || updateUsr.bag || updateUsr.itemMap || null;
  const bag = cloneMap(baseBag);

  if (updateBag) {
    for (const [id, count] of Object.entries(updateBag)) {
      applyAbsoluteUserItem(mergedData, bag, id, count);
    }
  }

  const oiItemIds = itemIdsInMaps(updateUsr.oi?.bd, updateUsr.oi?.bi, updateUsr.oi?.bo);
  const oiBdItemIds = itemIdsInMaps(updateUsr.oi?.bd);
  const itemAddChgItemMapIds = itemIdsInMaps(updateUsr.itemAddChg?.itemMap);
  let itemAddChgMapIndex = 0;
  for (const deltaMap of itemDeltaMaps(updateUsr.itemAddChg)) {
    for (const [id, delta] of Object.entries(deltaMap)) {
      if (oiItemIds.has(String(id))) continue;
      if (itemAddChgMapIndex > 0 && itemAddChgItemMapIds.has(String(id))) continue;
      applyDeltaUserItem(mergedData, bag, baseBag, id, delta, updateBag, { skipWaterDropBagDelta: true });
    }
    itemAddChgMapIndex += 1;
  }

  if (updateUsr.oi?.bd && typeof updateUsr.oi.bd === "object") {
    for (const [id, count] of Object.entries(updateUsr.oi.bd)) {
      applyAbsoluteUserItem(mergedData, bag, id, count);
    }
  }

  for (const deltaMap of [updateUsr.oi?.bi, updateUsr.oi?.bo]) {
    if (!deltaMap || typeof deltaMap !== "object") continue;
    for (const [id, delta] of Object.entries(deltaMap)) {
      // 官方客户端只把 oi.bd 绝对值写回背包；bi/bo 是展示变化，同一物品已有 bd 时不再叠加。
      if (oiBdItemIds.has(String(id))) continue;
      applyDeltaUserItem(mergedData, bag, baseBag, id, delta, updateBag, { skipWaterDropBagDelta: true });
    }
  }

  if (Object.keys(bag).length) mergedData.bag = bag;
  mergedUsr[dataKey] = mergedData;
  if (baseUsr.cntMap || updateUsr.cntMap) {
    mergedUsr.cntMap = mergeCntMap(baseUsr.cntMap || {}, updateUsr.cntMap || {});
  }
  return mergedUsr;
}

function mergeCntInfo(baseInfo, updateInfo) {
  if (updateInfo == null) return baseInfo;
  if (!baseInfo || typeof baseInfo !== "object" || typeof updateInfo !== "object") return updateInfo;

  const merged = { ...baseInfo, ...updateInfo };
  const baseTdy = toNumber(baseInfo.tdyCnt, null);
  const updateTdy = toNumber(updateInfo.tdyCnt, null);
  const baseRTimeMs = toTimeMs(baseInfo.rTime);
  const updateRTimeMs = toTimeMs(updateInfo.rTime);

  if (
    baseTdy != null
    && updateTdy != null
    && updateTdy < baseTdy
    && sameLocalDayMs(baseRTimeMs, updateRTimeMs || baseRTimeMs)
  ) {
    merged.tdyCnt = baseInfo.tdyCnt;
    if (baseInfo.totCnt != null && updateInfo.totCnt != null) {
      merged.totCnt = Math.max(toNumber(baseInfo.totCnt), toNumber(updateInfo.totCnt));
    }
    if (!updateRTimeMs || (baseRTimeMs && baseRTimeMs > updateRTimeMs)) {
      merged.rTime = baseInfo.rTime;
    }
  }

  return merged;
}

function mergeCntMap(baseMap = {}, updateMap = {}) {
  const out = { ...baseMap, ...updateMap };
  const keys = new Set([...Object.keys(baseMap || {}), ...Object.keys(updateMap || {})]);
  for (const key of keys) {
    out[key] = mergeCntInfo(baseMap?.[key], updateMap?.[key]);
  }
  return out;
}

export function mergeUsrLandTot(baseLandTot = {}, updateLandTot = {}) {
  const out = { ...baseLandTot, ...updateLandTot };
  const baseUsrLand = baseLandTot.usrLand || {};
  const updateUsrLand = updateLandTot.usrLand || {};
  const baseLandMap = baseUsrLand.landMap || {};
  const updateLandMap = updateUsrLand.landMap || {};
  const chgLandMap = updateLandTot.chgLandMap || {};

  if (baseLandTot.usrLand || updateLandTot.usrLand || updateLandTot.chgLandMap) {
    out.usrLand = {
      ...baseUsrLand,
      ...updateUsrLand,
      landMap: {
        ...baseLandMap,
        ...updateLandMap,
        ...chgLandMap,
      },
    };
  }

  return out;
}

function mergeSpecialOrder(baseOrder, updateOrder) {
  if (updateOrder == null) return baseOrder;
  if (!hasObjectKeys(updateOrder) && hasObjectKeys(baseOrder)) return baseOrder;
  if (baseOrder && typeof baseOrder === "object" && updateOrder && typeof updateOrder === "object") {
    return { ...baseOrder, ...updateOrder };
  }
  return updateOrder;
}

export function mergeOrderFlowerTot(baseOrderTot = {}, updateOrderTot = {}) {
  const out = { ...baseOrderTot, ...updateOrderTot };
  if (!Object.hasOwn(updateOrderTot, "orderFlower")) return out;

  // Official 412.0.10 OrderFlowerCtrl only calls setData when orderFlower is
  // truthy. Its setData updates the fields that are actually present, so an
  // explicit orderSatin/orderDecorate/orderMap (including null or {}) replaces
  // that field, while absent fields retain the controller's prior value.
  const updateOrderFlower = updateOrderTot.orderFlower;
  if (!updateOrderFlower || typeof updateOrderFlower !== "object") {
    if (Object.hasOwn(baseOrderTot, "orderFlower")) {
      out.orderFlower = baseOrderTot.orderFlower;
    } else {
      delete out.orderFlower;
    }
    return out;
  }

  out.orderFlower = {
    ...(baseOrderTot.orderFlower || {}),
    ...updateOrderFlower,
  };

  return out;
}

export function mergeOrderTeam(baseOrder = {}, updateOrder = {}) {
  const out = { ...baseOrder, ...updateOrder };

  for (const key of ["rwd", "highCntMap"]) {
    if (baseOrder[key] || updateOrder[key]) {
      out[key] = {
        ...(baseOrder[key] || {}),
        ...(updateOrder[key] || {}),
      };
    }
  }

  if (!Array.isArray(updateOrder.storedOrders) && hasOwn(baseOrder, "storedOrders")) {
    out.storedOrders = baseOrder.storedOrders;
  } else if (!Array.isArray(updateOrder.storedOrders)) {
    delete out.storedOrders;
  }

  return out;
}

export function mergeOrderTeamTot(baseTot = {}, updateTot = {}) {
  const out = { ...baseTot, ...updateTot };
  if (baseTot.orderTeam || updateTot.orderTeam) {
    out.orderTeam = mergeOrderTeam(baseTot.orderTeam || {}, updateTot.orderTeam || {});
  }
  return out;
}

export function mergeOrderCustomerTot(baseOrderTot = {}, updateOrderTot = {}) {
  const out = { ...baseOrderTot, ...updateOrderTot };
  const baseOrderCustomer = baseOrderTot.orderCustomer || {};
  const updateOrderCustomer = updateOrderTot.orderCustomer || {};

  if (baseOrderTot.orderCustomer || updateOrderTot.orderCustomer) {
    out.orderCustomer = {
      ...baseOrderCustomer,
      ...updateOrderCustomer,
    };

    if (hasOwn(updateOrderCustomer, "orderMap") && !hasObjectKeys(updateOrderCustomer.orderMap)) {
      out.orderCustomer.orderMap = {};
    } else if (baseOrderCustomer.orderMap || updateOrderCustomer.orderMap) {
      out.orderCustomer.orderMap = {
        ...(baseOrderCustomer.orderMap || {}),
        ...(updateOrderCustomer.orderMap || {}),
      };
    }
  }

  return out;
}

export function mergeOrderPalaceTot(baseOrderTot = {}, updateOrderTot = {}) {
  const out = { ...baseOrderTot, ...updateOrderTot };
  const baseOrderPalace = baseOrderTot.orderPalace || {};
  const updateOrderPalace = updateOrderTot.orderPalace || {};

  if (baseOrderTot.orderPalace || updateOrderTot.orderPalace) {
    out.orderPalace = mergeSpecialOrder(baseOrderPalace, updateOrderPalace);

    if (baseOrderPalace.orderMap || updateOrderPalace.orderMap) {
      out.orderPalace.orderMap = {
        ...(baseOrderPalace.orderMap || {}),
        ...(updateOrderPalace.orderMap || {}),
      };
    }
  }

  return out;
}

export function mergeFlowerArtTot(baseFlowerArtTot = {}, updateFlowerArtTot = {}) {
  const out = { ...baseFlowerArtTot, ...updateFlowerArtTot };
  const baseFlowerArt = baseFlowerArtTot.flowerArt || {};
  const updateFlowerArt = updateFlowerArtTot.flowerArt || {};

  if (baseFlowerArtTot.flowerArt || updateFlowerArtTot.flowerArt) {
    out.flowerArt = {
      ...baseFlowerArt,
      ...updateFlowerArt,
    };

    for (const key of ["makeList", "sRecvList"]) {
      if (hasOwn(updateFlowerArt, key)) {
        out.flowerArt[key] = updateFlowerArt[key] || [];
      } else if (hasOwn(baseFlowerArt, key)) {
        out.flowerArt[key] = baseFlowerArt[key] || [];
      }
    }
  }

  return out;
}

export function mergePlainObject(baseValue = {}, updateValue = {}) {
  return { ...(baseValue || {}), ...(updateValue || {}) };
}

