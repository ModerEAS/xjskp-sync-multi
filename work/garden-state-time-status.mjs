import { toNumber, resolveNowMs, toTimeMs, ITEM_IDS, DEFAULT_WATER_DROP_RESTORE } from "./garden-state-shared.mjs";
import { getUsrData, getItemCount, getItemExt, positiveNumber } from "./garden-state-items.mjs";

export function getWaterDropStatus(sync, nowMs = Date.now()) {
  const resolvedNowMs = resolveNowMs(nowMs);
  const itemId = ITEM_IDS.WATER_DROP;
  const usrData = getUsrData(sync);
  const ext = getItemExt(sync, itemId);
  const baseCount = getItemCount(sync, itemId);
  const displayLimit = positiveNumber(
    ext?.resetNum,
    DEFAULT_WATER_DROP_RESTORE.displayLimit,
  );
  const restoreIntervalMs = positiveNumber(
    ext?.cd,
    DEFAULT_WATER_DROP_RESTORE.restoreIntervalMs,
  );
  const restoreAmount = positiveNumber(
    ext?.restoreNum,
    DEFAULT_WATER_DROP_RESTORE.restoreAmount,
  );
  const itemLimit = positiveNumber(ext?.limit, 0);

  let restoreStartMs = toTimeMs(ext?.lems);
  const resetMs = toTimeMs(ext?.lrms);
  const createMs = toTimeMs(usrData.cTime);
  if (restoreStartMs && resetMs && restoreStartMs < resetMs) restoreStartMs = resetMs;
  if (!restoreStartMs) restoreStartMs = resetMs || createMs;
  if (restoreStartMs && createMs && restoreStartMs < createMs) restoreStartMs = createMs;

  let restoreTicks = 0;
  let restoredCount = 0;
  if (ext && restoreStartMs > 0 && restoreIntervalMs > 0 && resolvedNowMs > restoreStartMs) {
    restoreTicks = Math.floor((resolvedNowMs - restoreStartMs) / restoreIntervalMs);
    const restoreCapacity = displayLimit > 0 ? Math.max(0, displayLimit - baseCount) : Infinity;
    restoredCount = Math.min(restoreTicks * restoreAmount, restoreCapacity);
  }

  let count = baseCount + Math.max(0, restoredCount);
  if (itemLimit > 0) count = Math.min(count, itemLimit);

  let nextRestoreInSeconds = null;
  let nextRestoreAtMs = null;
  if (ext && count < displayLimit && restoreStartMs > 0 && restoreIntervalMs > 0) {
    const elapsedMs = Math.max(0, resolvedNowMs - restoreStartMs);
    nextRestoreAtMs = restoreStartMs + (Math.floor(elapsedMs / restoreIntervalMs) + 1) * restoreIntervalMs;
    nextRestoreInSeconds = Math.max(0, Math.ceil((nextRestoreAtMs - resolvedNowMs) / 1000));
  }

  return {
    itemId,
    sourcePath: "$usrTot.data.bag[7] + $usrTot.data.itemExtMap[7]",
    baseCount,
    count,
    restoredCount,
    restoreTicks,
    displayLimit,
    itemLimit: itemLimit || null,
    restoreAmount,
    restoreIntervalMs,
    restoreIntervalSeconds: Math.floor(restoreIntervalMs / 1000),
    restoreStartMs: restoreStartMs || null,
    restoreStartTime: restoreStartMs ? new Date(restoreStartMs).toISOString() : null,
    nextRestoreAtMs,
    nextRestoreAt: nextRestoreAtMs ? new Date(nextRestoreAtMs).toISOString() : null,
    nextRestoreInSeconds,
    hasRestoreExt: Boolean(ext),
  };
}

export function getWaterDropCount(sync, nowMs = Date.now()) {
  return getWaterDropStatus(sync, nowMs).count;
}

export function setWaterDropCount(sync, count, nowMs = Date.now()) {
  const resolvedNowMs = resolveNowMs(nowMs);
  const current = getWaterDropStatus(sync, resolvedNowMs);
  const target = Math.max(0, Math.floor(toNumber(count, current.count)));
  const out = { ...sync };
  const usrTot = { ...(out.$usrTot || {}) };
  const dataKey = usrTot.data ? "data" : usrTot.usr ? "usr" : "data";
  const data = { ...(usrTot[dataKey] || {}) };
  const bag = { ...(data.bag || data.itemMap || usrTot.bag || usrTot.itemMap || {}) };
  bag[ITEM_IDS.WATER_DROP] = target;
  data.bag = bag;

  const itemExtMap = { ...(data.itemExtMap || usrTot.itemExtMap || {}) };
  const ext = itemExtMap[ITEM_IDS.WATER_DROP] || itemExtMap[String(ITEM_IDS.WATER_DROP)];
  if (ext) {
    itemExtMap[ITEM_IDS.WATER_DROP] = { ...ext, lems: resolvedNowMs };
    data.itemExtMap = itemExtMap;
  }

  usrTot[dataKey] = data;
  out.$usrTot = usrTot;
  return out;
}

export function clampWaterDropCount(sync, maxCount, nowMs = Date.now()) {
  const resolvedNowMs = resolveNowMs(nowMs);
  const current = getWaterDropStatus(sync, resolvedNowMs);
  const target = Math.max(0, Math.floor(toNumber(maxCount, current.count)));
  if (current.count <= target) return sync;
  return setWaterDropCount(sync, target, resolvedNowMs);
}

export function getDoubleGoldStatus(sync, nowMs = Date.now()) {
  const resolvedNowMs = resolveNowMs(nowMs);
  const videoDouble = sync?.videoDouble || {};
  const eTimeMs = toTimeMs(videoDouble.eTime);
  const remainingMs = eTimeMs ? Math.max(0, eTimeMs - resolvedNowMs) : 0;
  return {
    sourcePath: "videoDouble.eTime",
    exists: Boolean(sync?.videoDouble),
    active: remainingMs > 0,
    videoCnt: videoDouble.videoCnt ?? null,
    eTime: videoDouble.eTime ?? null,
    eTimeMs: eTimeMs || null,
    remainingMs,
  };
}

