// work/garden-land-refresh-line.mjs — 土地/资产/状态快照刷新线（自 inspect-garden-dryrun.mjs 逐字搬出）
// 纯搬迁：函数体与文案一字未改，只补 import。

import { isSessionExpiredError, isWsRequestTimeoutError } from "./automation-errors.mjs";
import { rethrowGlobalAutomationError } from "./automation-session-ws.mjs";
import { refreshLazySync } from "./automation-sync-refresh.mjs";
import { itemName } from "./cyclic-note-config.mjs";
import { FML_LAND_IFACES, summarizeFmlLandStatus } from "./fml-land-state.mjs";
import { requestSync } from "./game-protocol-gateway.mjs";
import { getResourceActionNowMs } from "./garden-action-time.mjs";
import { getPlantWaterRefillContext } from "./garden-plant-context.mjs";
import { getWaterDropAuthority, getWaterDropStatus, isActionablePlantWaterRefill } from "./garden-resource-status.mjs";
import { getBag } from "./garden-state-items.mjs";
import { mergeAuthoritativeWaterDropSync } from "./garden-waterdrop-authority.mjs";
import { refreshWaterwheelStatusSnapshot } from "./garden-waterwheel-state.mjs";
import { mergeGameSync as mergeLandSync } from "./garden-state.mjs";

export async function refreshLand(ws, gsToken, syncValue, label = "usrLandRefresh", options = {}) {
  const beforeWaterDrop = getWaterDropStatus(syncValue);
  const refresh = await requestSync(ws, gsToken, "gs.usrLand.refresh", {}, "Land refresh failed");
  const next = mergeAuthoritativeWaterDropSync(syncValue, refresh.value, label, {
    rawSourcePrefix: "usrLandRefresh",
    mergedSourcePrefix: "merged",
    allowMergedAuthoritativeSnapshotFromPrevious: options.allowMergedAuthoritativeSnapshotFromPrevious,
  });
  const afterWaterDrop = getWaterDropStatus(next);
  const authority = getWaterDropAuthority(next);
  if (options.log !== false) {
    console.log(JSON.stringify({
      step: label,
      iface: "gs.usrLand.refresh",
      dsName: refresh.dsName,
      waterDropTrust: authority.trust,
      serverWaterDropCount: authority.serverWaterDropCount,
      serverWaterDropReason: authority.serverWaterDropReason,
      serverWaterDropSourcePath: authority.sourcePath,
      beforeLocalWaterDropCount: beforeWaterDrop.count,
      afterLocalWaterDropCount: afterWaterDrop.count,
      beforeWaterDropText: `${beforeWaterDrop.count}/${beforeWaterDrop.displayLimit}`,
      afterWaterDropText: `${afterWaterDrop.count}/${afterWaterDrop.displayLimit}`,
      err: null,
    }));
  }
  return next;
}

export function shouldRefreshLandForPotentialWaterAuthority(plantWaterRefill) {
  if (!plantWaterRefill?.needsPlanting) return false;
  return !isActionablePlantWaterRefill(plantWaterRefill);
}

export async function refreshLandForPotentialWaterAuthority(ws, gsToken, syncValue, plantWaterRefill, label) {
  if (!shouldRefreshLandForPotentialWaterAuthority(plantWaterRefill)) {
    return { syncValue, plantWaterRefill, refreshed: false };
  }
  const next = await refreshLand(ws, gsToken, syncValue, label);
  return {
    syncValue: next,
    plantWaterRefill: getPlantWaterRefillContext(next),
    refreshed: true,
  };
}

export async function refreshInventoryBeforePlant(ws, gsToken, syncValue, label = "inventoryRefreshBeforePlant") {
  const beforeBag = getBag(syncValue);
  const beforeFlowerCount = Object.keys(beforeBag).filter((id) => Number(id) >= 23000 && Number(id) < 24000).length;
  const beforeWaterDrop = getWaterDropStatus(syncValue);
  const lazy = await requestSync(ws, gsToken, "gs.usr.lazySync", {}, "Inventory refresh before plant failed");
  const next = mergeAuthoritativeWaterDropSync(syncValue, lazy.value, label, {
    allowMergedAuthoritativeSnapshotFromUnknown: true,
  });
  const afterBag = getBag(next);
  const afterFlowerCount = Object.keys(afterBag).filter((id) => Number(id) >= 23000 && Number(id) < 24000).length;
  const afterWaterDrop = getWaterDropStatus(next);
  const authority = getWaterDropAuthority(next);
  console.log(JSON.stringify({
    step: label,
    iface: "gs.usr.lazySync",
    dsName: lazy.dsName,
    bagPath: "$usrTot.data.bag",
    beforeFlowerItemCount: beforeFlowerCount,
    afterFlowerItemCount: afterFlowerCount,
    beforeWaterDropCount: beforeWaterDrop.count,
    afterWaterDropCount: afterWaterDrop.count,
    beforeWaterDropText: `${beforeWaterDrop.count}/${beforeWaterDrop.displayLimit}`,
    afterWaterDropText: `${afterWaterDrop.count}/${afterWaterDrop.displayLimit}`,
    waterDropTrust: authority.trust,
    serverWaterDropCount: authority.serverWaterDropCount,
    serverWaterDropReason: authority.serverWaterDropReason,
    serverWaterDropSourcePath: authority.sourcePath,
    waterDropCountSource: authority.trust === "authoritative"
      ? authority.serverWaterDropReason === "merged-authoritative-snapshot"
        ? "merged-authoritative-snapshot"
        : "lazySync-authoritative"
      : afterWaterDrop.count < beforeWaterDrop.count ? "lazySync-lower" : "lazySync",
  }));
  return next;
}

export function buildMissingCultivationCostInfo(cultivationCost, bag = {}) {
  const missingCosts = (cultivationCost?.costs || [])
    .map((cost) => {
      const have = Number(bag[cost.itemId] ?? bag[String(cost.itemId)] ?? 0);
      const missing = Math.max(0, cost.count - have);
      if (missing <= 0) return null;
      return {
        itemId: cost.itemId,
        itemName: cost.itemName,
        need: cost.count,
        have,
        missing,
        text: `${cost.itemName} (${cost.itemId}) x${missing}`,
      };
    })
    .filter(Boolean);

  return {
    costs: missingCosts,
    costText: missingCosts.map((cost) => cost.text).join("；") || "-",
  };
}

export async function refreshStatusSnapshot(ws, gsToken, syncValue, label = "statusSnapshotRefresh") {
  let next = syncValue;
  try {
    next = await refreshLazySync(ws, gsToken, next, `${label}LazySync`, { log: false });
  } catch (err) {
    console.log(JSON.stringify({
      step: `${label}LazySyncError`,
      iface: "gs.usr.lazySync",
      warn: err.message,
    }));
    rethrowGlobalAutomationError(err);
  }

  try {
    next = await refreshLand(ws, gsToken, next, `${label}LandRefresh`, { log: false });
  } catch (err) {
    console.log(JSON.stringify({
      step: `${label}LandRefreshError`,
      iface: "gs.usrLand.refresh",
      warn: err.message,
    }));
    rethrowGlobalAutomationError(err);
  }

  next = await refreshFmlLandStatusSnapshot(ws, gsToken, next);
  next = await refreshWaterwheelStatusSnapshot(ws, gsToken, next);

  return next;
}

export async function refreshAssetSync(ws, gsToken, syncValue, label = "assetSync") {
  let next = syncValue;
  console.log(JSON.stringify({ step: "assetSyncStart", label, iface: "gs.usr.lazySync" }));
  try {
    next = await refreshLazySync(ws, gsToken, next, `${label}LazySync`, { log: false });
  } catch (err) {
    if (isSessionExpiredError(err) || isWsRequestTimeoutError(err)) throw err;
    console.log(JSON.stringify({
      step: "assetSyncError",
      label,
      iface: "gs.usr.lazySync",
      message: err.message,
    }));
  }

  let authority = getWaterDropAuthority(next);
  if (authority.trust !== "authoritative") {
    try {
      next = await refreshLand(ws, gsToken, next, `${label}LandRefresh`, { log: false });
      authority = getWaterDropAuthority(next);
    } catch (err) {
      if (isSessionExpiredError(err) || isWsRequestTimeoutError(err)) throw err;
      console.log(JSON.stringify({
        step: "assetSyncError",
        label,
        iface: "gs.usrLand.refresh",
        message: err.message,
      }));
    }
  }

  const waterDrop = getWaterDropStatus(next);
  authority = getWaterDropAuthority(next);
  console.log(JSON.stringify({
    step: "waterDropClientComputed",
    label,
    waterDropCount: waterDrop.count,
    waterDropText: `${waterDrop.count}/${waterDrop.displayLimit}`,
    baseCount: waterDrop.baseCount,
    restoredCount: waterDrop.restoredCount,
    nextRestoreInSeconds: waterDrop.nextRestoreInSeconds,
    waterDropTrust: authority.trust,
    serverWaterDropReason: authority.serverWaterDropReason,
    serverWaterDropSourcePath: authority.sourcePath,
  }));
  console.log(JSON.stringify({
    step: "assetSyncResult",
    label,
    waterDropCount: waterDrop.count,
    waterDropText: `${waterDrop.count}/${waterDrop.displayLimit}`,
    waterDropTrust: authority.trust,
    serverWaterDropReason: authority.serverWaterDropReason,
    serverWaterDropSourcePath: authority.sourcePath,
  }));
  return next;
}

export function compactFmlLandRows(status) {
  return (status?.rows || []).map((row) => ({
    landId: row.landId,
    flowerId: row.flowerId,
    lvl: row.lvl,
    matureFlwCnt: row.matureFlwCnt,
    estimatedMatureFlwCnt: row.estimatedMatureFlwCnt,
    displayMatureFlwCnt: row.displayMatureFlwCnt,
    stock: row.stock,
    canHarvest: row.canHarvest,
    matureSource: row.matureSource,
    statusText: row.statusText,
  }));
}

export async function refreshFmlLandStatusSnapshot(
  ws,
  gsToken,
  syncValue,
  label = "fmlLandStatusRefresh",
  options = {},
) {
  if (process.env.AUTO_HANDLE_FML_LAND === "0") return syncValue;

  try {
    const enter = await requestSync(ws, gsToken, FML_LAND_IFACES.enter, {}, "Guild fml enter failed");
    const next = enter.value ? mergeLandSync(syncValue, enter.value) : syncValue;
    const status = summarizeFmlLandStatus(next, {
      nowMs: getResourceActionNowMs(next, options),
    });
    console.log(JSON.stringify({
      step: label,
      iface: FML_LAND_IFACES.enter,
      total: status.total,
      harvestableCount: status.harvestableCount,
      harvestableLandIds: status.harvestableLandIds,
      rows: compactFmlLandRows(status),
      dsName: enter.dsName,
      err: null,
    }));
    return next;
  } catch (err) {
    rethrowGlobalAutomationError(err);
    console.log(JSON.stringify({
      step: `${label}Error`,
      iface: FML_LAND_IFACES.enter,
      warn: err.message,
    }));
    return syncValue;
  }
}

export function preserveWaterDropCountAfterRefillSync(beforeSync, afterSync) {
  const beforeWater = getWaterDropStatus(beforeSync);
  const afterWater = getWaterDropStatus(afterSync);
  return {
    syncValue: afterSync,
    preserved: false,
    beforeWaterDropCount: beforeWater.count,
    afterWaterDropCount: afterWater.count,
    lowerAfterWaterDropCount: afterWater.count < beforeWater.count ? afterWater.count : null,
  };
}
