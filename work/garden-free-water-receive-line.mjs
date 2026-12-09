// 免费水滴领取线：按权威水位判断能否领、领完回写权威与背包状态。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（第三步第 12 批），逻辑零改动。
// ⚠️ 不含模块级可变状态（见 progress.md 第 3 批）。

import {
  isSessionExpiredError,
  isWsRequestTimeoutError,
} from "./automation-errors.mjs";
import { requestSync } from "./game-protocol-gateway.mjs";
import { FREE_WATER_IFACES, summarizeFreeWaterStatus } from "./free-water-state.mjs";
import {
  isPlantWaterEnoughForRefill,
  logWaterEnoughNoReceive,
  logWaterRefillSkip,
} from "./garden-land-plant-line.mjs";
import {
  refreshLand,
  refreshLandForPotentialWaterAuthority,
} from "./garden-land-refresh-line.mjs";
import { getPlantWaterRefillContext } from "./garden-plant-context.mjs";
import { buildWaterDecision, getWaterDropAuthority } from "./garden-resource-status.mjs";
import { mergeGameSync as mergeLandSync } from "./garden-state.mjs";
import {
  invalidateWaterDropAuthorityAfterWaterSourceDelta,
  isUsablePostRefillWaterDropAuthority,
  refreshAuthoritativeWaterDrop,
} from "./garden-waterdrop-authority.mjs";
import { getFreeWaterReceiveSyncState } from "./garden-waterwheel-state.mjs";

export async function autoReceiveFreeWaterDrops(ws, gsToken, syncValue, cycle) {
  if (process.env.AUTO_HANDLE_FREE_WATER === "0") {
    console.log(JSON.stringify({ step: "freeWaterReceiveSkip", cycle, reason: "disabled" }));
    return { syncValue, actionCount: 0, receivedCount: 0, actions: [], waterDecision: buildWaterDecision(getPlantWaterRefillContext(syncValue)) };
  }

  let next = syncValue;
  let plantWaterRefill = getPlantWaterRefillContext(next);
  if (!plantWaterRefill.needsPlanting) {
    const status = summarizeFreeWaterStatus(next, {
      waterDropThreshold: plantWaterRefill.threshold,
      plantWaterRefill,
    });
    logWaterEnoughNoReceive("freeWater", cycle, status, plantWaterRefill);
    console.log(JSON.stringify({
      step: "freeWaterReceiveSkip",
      cycle,
      reason: plantWaterRefill.reason,
      reasonText: status.reasonText,
      waterDropText: status.waterDropText,
      threshold: status.threshold,
      plantWaterRefill,
      receivedCountToday: status.receivedCountToday,
      maxDailyCount: status.maxDailyCount,
    }));
    return { syncValue: next, actionCount: 0, receivedCount: 0, actions: [], status, waterDecision: buildWaterDecision(plantWaterRefill) };
  }

  next = await refreshAuthoritativeWaterDrop(ws, gsToken, next, "freeWaterAuthoritativeWaterDropBeforeReceive");
  plantWaterRefill = getPlantWaterRefillContext(next);
  if (plantWaterRefill.waterDropTrust !== "authoritative") {
    const refreshed = await refreshLandForPotentialWaterAuthority(
      ws,
      gsToken,
      next,
      plantWaterRefill,
      "freeWaterAuthoritativeLandRefreshBeforeRefill",
    );
    next = refreshed.syncValue;
    plantWaterRefill = refreshed.plantWaterRefill;
  }
  if (plantWaterRefill.waterDropTrust !== "authoritative") {
    const status = summarizeFreeWaterStatus(next, {
      waterDropThreshold: plantWaterRefill.threshold,
      plantWaterRefill,
    });
    const reason = "waiting-authoritative-water-drop-before-refill";
    const reasonText = "waiting authoritative water drop before free water refill";
    logWaterRefillSkip("freeWater", cycle, reason, reasonText, plantWaterRefill, status);
    return {
      syncValue: next,
      actionCount: 0,
      receivedCount: 0,
      actions: [],
      status,
      blockedReason: reason,
      blockedReasonText: reasonText,
      waterDecision: buildWaterDecision(plantWaterRefill, { blockedReason: reason, blockedReasonText: reasonText }),
    };
  }

  if (isPlantWaterEnoughForRefill(plantWaterRefill)) {
    const status = summarizeFreeWaterStatus(next, {
      waterDropThreshold: plantWaterRefill.threshold,
      plantWaterRefill,
    });
    logWaterEnoughNoReceive("freeWater", cycle, status, plantWaterRefill);
    console.log(JSON.stringify({
      step: "freeWaterReceiveSkip",
      cycle,
      reason: plantWaterRefill.reason,
      reasonText: status.reasonText,
      waterDropText: status.waterDropText,
      threshold: status.threshold,
      plantWaterRefill,
      receivedCountToday: status.receivedCountToday,
      maxDailyCount: status.maxDailyCount,
    }));
    return { syncValue: next, actionCount: 0, receivedCount: 0, actions: [], status, waterDecision: buildWaterDecision(plantWaterRefill) };
  }

  const threshold = plantWaterRefill.threshold;
  let status = summarizeFreeWaterStatus(next, {
    waterDropThreshold: threshold,
    plantWaterRefill,
  });
  const actions = [];
  const attemptedIdx = new Set();
  while (status.pendingActions.length) {
    plantWaterRefill = getPlantWaterRefillContext(next);
    if (isPlantWaterEnoughForRefill(plantWaterRefill)) {
      status = summarizeFreeWaterStatus(next, {
        waterDropThreshold: plantWaterRefill.threshold,
        plantWaterRefill,
      });
      logWaterEnoughNoReceive("freeWater", cycle, status, plantWaterRefill);
      console.log(JSON.stringify({
        step: "waterInvariantStop",
        source: "freeWater",
        cycle,
        reason: "plant-water-enough",
        reasonText: plantWaterRefill.reasonText,
        waterDropCount: plantWaterRefill.waterDropCount,
        threshold: plantWaterRefill.threshold,
      }));
      break;
    }
    const planned = status.pendingActions.find((item) => !attemptedIdx.has(item.idx));
    if (!planned) break;
    attemptedIdx.add(planned.idx);
    const action = {
      type: planned.type,
      idx: planned.idx,
      receiveNo: planned.receiveNo,
      beforeWaterDropCount: status.waterDropCount,
    };

    try {
      const recv = await requestSync(ws, gsToken, FREE_WATER_IFACES.recv, planned.args, "Free water receive failed");
      next = recv.value ? mergeLandSync(next, recv.value) : next;
      next = invalidateWaterDropAuthorityAfterWaterSourceDelta(
        next,
        recv.value,
        "freeWaterReceive",
      );
      plantWaterRefill = getPlantWaterRefillContext(next);
      let afterStatus = summarizeFreeWaterStatus(next, {
        waterDropThreshold: plantWaterRefill.threshold,
        plantWaterRefill,
      });
      let syncState = getFreeWaterReceiveSyncState(status, afterStatus, planned);
      next = await refreshAuthoritativeWaterDrop(ws, gsToken, next, "freeWaterAuthoritativeWaterDropAfterReceive");
      plantWaterRefill = getPlantWaterRefillContext(next);
      let postReceiveAuthority = getWaterDropAuthority(next);
      if (!isUsablePostRefillWaterDropAuthority(postReceiveAuthority)) {
        try {
          next = await refreshLand(
            ws,
            gsToken,
            next,
            "freeWaterAuthoritativeLandRefreshAfterReceive",
          );
          plantWaterRefill = getPlantWaterRefillContext(next);
          postReceiveAuthority = getWaterDropAuthority(next);
        } catch (err) {
          if (isSessionExpiredError(err) || isWsRequestTimeoutError(err)) throw err;
          console.log(JSON.stringify({
            step: "freeWaterAuthoritativeLandRefreshAfterReceiveError",
            cycle,
            idx: planned.idx,
            receiveNo: planned.receiveNo,
            message: err.message,
          }));
        }
      }
      if (isUsablePostRefillWaterDropAuthority(postReceiveAuthority)) {
        afterStatus = summarizeFreeWaterStatus(next, {
          waterDropThreshold: plantWaterRefill.threshold,
          plantWaterRefill,
        });
        syncState = getFreeWaterReceiveSyncState(status, afterStatus, planned);
      } else {
        const reason = "waiting-authoritative-water-drop-after-refill";
        const reasonText = "waiting authoritative water drop after free water refill";
        afterStatus = summarizeFreeWaterStatus(next, {
          waterDropThreshold: plantWaterRefill.threshold,
          plantWaterRefill,
        });
        action.stoppedReason = reason;
        action.stoppedReasonText = reasonText;
        logWaterRefillSkip("freeWater", cycle, reason, reasonText, plantWaterRefill, afterStatus);
      }
      action.afterWaterDropCount = afterStatus.waterDropCount;
      action.receivedWaterDropCount = Math.max(0, afterStatus.waterDropCount - status.waterDropCount);
      action.syncState = syncState;
      if (!action.stoppedReason && syncState !== "synced") {
        action.stoppedReason = syncState === "pending-water-sync"
          ? "water-drop-sync-pending"
          : "free-water-recv-not-applied";
        action.stoppedReasonText = syncState === "pending-water-sync"
          ? "Free water receive state advanced before water drops synced; stop this cycle."
          : "Free water receive did not change water drops or receive state; stop this cycle.";
      }
      actions.push(action);
      console.log(JSON.stringify({
        step: "freeWaterReceive",
        cycle,
        idx: planned.idx,
        receiveNo: planned.receiveNo,
        dsName: recv.dsName,
        beforeWaterDropCount: status.waterDropCount,
        afterWaterDropCount: afterStatus.waterDropCount,
        receivedWaterDropCount: action.receivedWaterDropCount,
        syncState,
        receivedCountToday: afterStatus.receivedCountToday,
        maxDailyCount: afterStatus.maxDailyCount,
        threshold: afterStatus.threshold,
      }));
      status = afterStatus;
      if (action.stoppedReason) {
        if (action.stoppedReason === "water-drop-sync-pending") {
          console.log(JSON.stringify({
            step: "waterDropSyncPending",
            source: "freeWater",
            cycle,
            idx: planned.idx,
            receiveNo: planned.receiveNo,
            beforeWaterDropCount: action.beforeWaterDropCount,
            afterWaterDropCount: action.afterWaterDropCount,
            receivedCountToday: status.receivedCountToday,
            threshold: status.threshold,
          }));
        }
        console.log(JSON.stringify({
          step: "waterInvariantStop",
          source: "freeWater",
          cycle,
          reason: action.stoppedReason,
          reasonText: action.stoppedReasonText,
          waterDropCount: action.afterWaterDropCount,
          threshold: status.threshold,
        }));
        break;
      }
      if (!status.waterDropLow) break;
    } catch (err) {
      action.failed = true;
      action.message = err.message;
      actions.push(action);
      console.log(JSON.stringify({
        step: "freeWaterReceiveError",
        cycle,
        idx: planned.idx,
        receiveNo: planned.receiveNo,
        message: err.message,
      }));
      break;
    }
  }

  if (!actions.length) {
    console.log(JSON.stringify({
      step: "freeWaterReceiveSkip",
      cycle,
      reason: status.reasonText,
      waterDropText: status.waterDropText,
      threshold: status.threshold,
      plantWaterRefill: status.plantWaterRefill,
      receivedCountToday: status.receivedCountToday,
      maxDailyCount: status.maxDailyCount,
      slots: status.slots.map((slot) => ({
        idx: slot.idx,
        timeWindowText: slot.timeWindowText,
        received: slot.received,
        inTimeWindow: slot.inTimeWindow,
      })),
    }));
  }

  const blockedAction = actions.find((action) => action.stoppedReason);
  const receivedActions = actions.filter((action) => !action.failed && action.syncState === "synced");
  return {
    syncValue: next,
    actionCount: actions.length,
    receivedCount: receivedActions.length,
    actions,
    status,
    blockedReason: blockedAction?.stoppedReason || null,
    blockedReasonText: blockedAction?.stoppedReasonText || null,
    waterDecision: buildWaterDecision(getPlantWaterRefillContext(next), {
      blockedReason: blockedAction?.stoppedReason || null,
      blockedReasonText: blockedAction?.stoppedReasonText || null,
    }),
  };
}
