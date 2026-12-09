// 水车状态刷新：把同步包里的水车数据归一成「能直接判断」的状态 + 保守入账。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（第三步第 5 批），逻辑零改动。
// ⚠️ 不含模块级可变状态（见 progress.md 第 3 批）。

import {
  isSessionExpiredError,
  isWsRequestTimeoutError,
  wait,
} from "./automation-errors.mjs";
import { rethrowGlobalAutomationError } from "./automation-session-ws.mjs";
import { getWaterwheelAutomationSetting } from "./automation-settings-readers.mjs";
import { requestSync } from "./game-protocol-gateway.mjs";
import { getResourceActionNowMs, resolveResourceActionTime } from "./garden-action-time.mjs";
import { toFiniteNumber } from "./garden-item-utils.mjs";
import { getPlantWaterRefillContext, getPlantWaterRefillThreshold } from "./garden-plant-context.mjs";
import { getWaterDropAuthority } from "./garden-resource-status.mjs";
import { ITEM_IDS, mergeGameSync as mergeLandSync, setWaterDropCount } from "./garden-state.mjs";
import { mergeAuthoritativeWaterDropSync } from "./garden-waterdrop-authority.mjs";
import {
  getWaterwheelReceiveSyncState,
  summarizeWaterwheelStatus,
  WATERWHEEL_IFACES,
} from "./waterwheel-state.mjs";

export function getWaterwheelSyncPollConfig() {
  return {
    attempts: Math.max(0, Math.floor(toFiniteNumber(process.env.WATERWHEEL_SYNC_POLL_ATTEMPTS, 5))),
    intervalMs: Math.max(0, Math.floor(toFiniteNumber(process.env.WATERWHEEL_SYNC_POLL_INTERVAL_MS, 1000))),
  };
}

export function getWaterwheelInventorySyncPollConfig() {
  return {
    attempts: Math.max(0, Math.floor(toFiniteNumber(process.env.WATERWHEEL_INVENTORY_SYNC_POLL_ATTEMPTS, 2))),
    intervalMs: Math.max(0, Math.floor(toFiniteNumber(process.env.WATERWHEEL_INVENTORY_SYNC_POLL_INTERVAL_MS, 500))),
  };
}

export function summarizeCurrentWaterwheel(
  syncValue,
  plantWaterRefill = getPlantWaterRefillContext(syncValue),
  automationSetting = getWaterwheelAutomationSetting(),
  options = {},
) {
  return summarizeWaterwheelStatus(syncValue, {
    ...options,
    nowMs: getResourceActionNowMs(syncValue, options),
    waterDropThreshold: plantWaterRefill?.threshold ?? getPlantWaterRefillThreshold(),
    plantWaterRefill,
    autoReceiveEnabled: automationSetting.effectiveAutoReceiveEnabled,
    autoReceiveDisabledReason: automationSetting.reason,
    autoReceiveDisabledReasonText: automationSetting.reasonText,
    skipVideoBuckets: automationSetting.configuredSkipVideoBucketsEnabled,
  });
}

export async function refreshWaterwheelState(ws, gsToken, syncValue, label = "waterwheelEnter", options = {}) {
  const enter = await requestSync(ws, gsToken, WATERWHEEL_IFACES.enter, {}, "Waterwheel enter failed");
  const next = enter.value ? mergeLandSync(syncValue, enter.value) : syncValue;
  const plantWaterRefill = Object.hasOwn(options, "plantWaterRefill")
    ? options.plantWaterRefill
    : getPlantWaterRefillContext(next);
  const status = summarizeCurrentWaterwheel(next, plantWaterRefill, undefined, options);
  console.log(JSON.stringify({
    step: label,
    iface: WATERWHEEL_IFACES.enter,
    waterDropText: status.waterDropText,
    threshold: status.threshold,
    plantWaterRefill,
    claimedBucketCount: status.claimedBucketCount,
    remainingBucketCount: status.remainingBucketCount,
    remainingDailyBucketCount: status.remainingDailyBucketCount,
    storedBucketCount: status.storedBucketCount,
    storedBucketMax: status.storedBucketMax,
    nextBucketGenerationAt: status.nextBucketGenerationAt,
    nextBucketGenerationInSeconds: status.nextBucketGenerationInSeconds,
    maxBucketCount: status.maxBucketCount,
    nextBucketNo: status.nextBucketNo,
    nextBucketIsVideo: status.nextBucketIsVideo,
    reason: status.reason,
    reasonText: status.reasonText,
    dsName: enter.dsName,
    err: null,
  }));
  return next;
}

export async function refreshWaterwheelInventoryState(ws, gsToken, syncValue, label = "waterwheelInventorySync", options = {}) {
  const beforeStatus = summarizeCurrentWaterwheel(syncValue, options.plantWaterRefill, undefined, options);
  const lazy = await requestSync(ws, gsToken, "gs.usr.lazySync", {}, "Waterwheel inventory sync failed");
  const next = mergeAuthoritativeWaterDropSync(syncValue, lazy.value, label);
  const plantWaterRefill = getPlantWaterRefillContext(next);
  const status = summarizeCurrentWaterwheel(next, plantWaterRefill, undefined, options);
  const authority = getWaterDropAuthority(next);
  console.log(JSON.stringify({
    step: label,
    iface: "gs.usr.lazySync",
    dsName: lazy.dsName,
    beforeWaterDropCount: beforeStatus.waterDropCount,
    afterWaterDropCount: status.waterDropCount,
    waterDropTrust: authority.trust,
    serverWaterDropCount: authority.serverWaterDropCount,
    serverWaterDropReason: authority.serverWaterDropReason,
    serverWaterDropSourcePath: authority.sourcePath,
    threshold: status.threshold,
    err: null,
  }));
  return next;
}

export function getWaterwheelConservativeCreditCount(status) {
  return Math.max(0, Math.floor(Number(status?.bucketWaterMin) || 0));
}

export function isUsableWaterwheelReceiveSyncState(syncState) {
  return syncState === "synced";
}

export function isAppliedWaterwheelReceiveSyncState(syncState) {
  return syncState === "synced" || syncState === "pending-water-sync";
}

export function applyWaterwheelConservativeCredit(
  syncValue,
  beforeStatus,
  afterStatus,
  cycle,
  bucketNo,
  options = {},
) {
  const creditedWaterDropCount = getWaterwheelConservativeCreditCount(afterStatus || beforeStatus);
  if (creditedWaterDropCount <= 0) return null;

  const actionTimeOptions = {
    ...options,
    actionTime: resolveResourceActionTime(syncValue, options),
  };
  const creditedAtMs = actionTimeOptions.actionTime.localNowMs;
  const targetWaterDropCount = Math.max(0, Number(afterStatus?.waterDropCount) || 0) + creditedWaterDropCount;
  const next = setWaterDropCount(syncValue, targetWaterDropCount, creditedAtMs);
  const plantWaterRefill = getPlantWaterRefillContext(next);
  const status = summarizeCurrentWaterwheel(next, plantWaterRefill, undefined, actionTimeOptions);

  console.log(JSON.stringify({
    step: "waterwheelConservativeCredit",
    cycle,
    bucketNo,
    creditSource: "estimated-min",
    creditedWaterDropCount,
    beforeWaterDropCount: beforeStatus?.waterDropCount ?? null,
    staleAfterWaterDropCount: afterStatus?.waterDropCount ?? null,
    creditedAfterWaterDropCount: status.waterDropCount,
    bucketWaterRangeText: status.bucketWaterRangeText,
    bucketWaterMin: status.bucketWaterMin,
    beforeRemainingBucketCount: beforeStatus?.remainingBucketCount ?? null,
    afterRemainingBucketCount: afterStatus?.remainingBucketCount ?? null,
  }));

  return {
    syncValue: next,
    status,
    creditedWaterDropCount,
    creditedAtMs,
    localItemDeltaPatch: {
      beforeSync: syncValue,
      deltas: [{ itemId: ITEM_IDS.WATER_DROP, delta: creditedWaterDropCount }],
    },
  };
}

export async function refreshWaterwheelStatusSnapshot(
  ws,
  gsToken,
  syncValue,
  label = "waterwheelStatusRefresh",
  options = {},
) {
  if (process.env.AUTO_HANDLE_WATERWHEEL === "0") return syncValue;

  try {
    return await refreshWaterwheelState(ws, gsToken, syncValue, label, options);
  } catch (err) {
    rethrowGlobalAutomationError(err);
    console.log(JSON.stringify({
      step: `${label}Error`,
      iface: WATERWHEEL_IFACES.enter,
      warn: err.message,
    }));
    return syncValue;
  }
}

export async function waitForWaterwheelReceiveSync(
  ws,
  gsToken,
  syncValue,
  beforeStatus,
  cycle,
  bucketNo,
  options = {},
) {
  const { attempts, intervalMs } = getWaterwheelSyncPollConfig();
  let next = syncValue;
  let plantWaterRefill = getPlantWaterRefillContext(next);
  let status = summarizeCurrentWaterwheel(next, plantWaterRefill, undefined, options);
  let syncState = getWaterwheelReceiveSyncState(beforeStatus, status);

  for (let attempt = 1; attempt <= attempts && syncState === "pending-water-sync"; attempt++) {
    if (intervalMs) await wait(intervalMs);
    try {
      next = await refreshWaterwheelState(
        ws,
        gsToken,
        next,
        "waterwheelReceiveSyncPoll",
        { plantWaterRefill, ...options },
      );
      plantWaterRefill = getPlantWaterRefillContext(next);
      status = summarizeCurrentWaterwheel(next, plantWaterRefill, undefined, options);
      syncState = getWaterwheelReceiveSyncState(beforeStatus, status);
      console.log(JSON.stringify({
        step: "waterwheelReceiveSyncPollResult",
        cycle,
        bucketNo,
        attempt,
        syncState,
        beforeWaterDropCount: beforeStatus.waterDropCount,
        afterWaterDropCount: status.waterDropCount,
        afterRemainingBucketCount: status.remainingBucketCount,
        threshold: status.threshold,
      }));
    } catch (err) {
      if (isSessionExpiredError(err) || isWsRequestTimeoutError(err)) throw err;
      console.log(JSON.stringify({
        step: "waterwheelReceiveSyncPollError",
        cycle,
        bucketNo,
        attempt,
        message: err.message,
      }));
    }
  }

  const inventoryPoll = getWaterwheelInventorySyncPollConfig();
  for (let attempt = 1; attempt <= inventoryPoll.attempts && syncState === "pending-water-sync"; attempt++) {
    if (inventoryPoll.intervalMs) await wait(inventoryPoll.intervalMs);
    try {
      next = await refreshWaterwheelInventoryState(
        ws,
        gsToken,
        next,
        "waterwheelReceiveInventorySync",
        { plantWaterRefill, ...options },
      );
      plantWaterRefill = getPlantWaterRefillContext(next);
      status = summarizeCurrentWaterwheel(next, plantWaterRefill, undefined, options);
      syncState = getWaterwheelReceiveSyncState(beforeStatus, status);
      console.log(JSON.stringify({
        step: "waterwheelReceiveInventorySyncResult",
        cycle,
        bucketNo,
        attempt,
        syncState,
        beforeWaterDropCount: beforeStatus.waterDropCount,
        afterWaterDropCount: status.waterDropCount,
        afterRemainingBucketCount: status.remainingBucketCount,
        threshold: status.threshold,
      }));
    } catch (err) {
      if (isSessionExpiredError(err) || isWsRequestTimeoutError(err)) throw err;
      console.log(JSON.stringify({
        step: "waterwheelReceiveInventorySyncError",
        cycle,
        bucketNo,
        attempt,
        message: err.message,
      }));
    }
  }

  return { syncValue: next, status, syncState };
}

export function getFreeWaterReceiveSyncState(beforeStatus, afterStatus, planned) {
  const beforeWater = Number(beforeStatus?.waterDropCount) || 0;
  const afterWater = Number(afterStatus?.waterDropCount) || 0;
  if (afterWater > beforeWater) return "synced";

  const beforeRecv = new Set((beforeStatus?.recvIdx || []).map((item) => Number(item)));
  const afterRecv = new Set((afterStatus?.recvIdx || []).map((item) => Number(item)));
  const plannedIdx = Number(planned?.idx);
  if (Number.isFinite(plannedIdx) && !beforeRecv.has(plannedIdx) && afterRecv.has(plannedIdx)) {
    return "pending-water-sync";
  }

  return "unchanged";
}
