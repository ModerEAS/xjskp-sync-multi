// 水车轮盘收桶线：临期清桶判定、视频桶 skip → recv 严格顺序、权威水滴刷新、失败冷却与日志。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（DI-5 批，单函数 602 行），逻辑零改动。
// ⚠️ 本模块不含模块级可变状态：它自己不持有任何缓存；唯一的跨轮状态是视频分享最小间隔表，
//    那由 video-share-line.mjs 持有、本模块只是把 state 原样透传给它（A+ 路径），
//    这样 A 与 A+ 两条路径拿到的是同一份 Map。
//
// 顺序铁律（勿重排）：视频桶必须先 gs.waterwheel.skip 再 gs.waterwheel.recv；skip 失败绝不 recv。
//    这条由 work/inspect-garden-cycle.waterwheel-video.test.mjs 的 4 条用例守着。

import { checkVideoShareQuota } from "./automation-config-cache.mjs";
import { isSessionExpiredError, isWsRequestTimeoutError } from "./automation-errors.mjs";
import {
  getWaterwheelAutomationSetting,
  getWaterwheelMaxReceivesPerCycle,
} from "./automation-settings-readers.mjs";
import { requestSync } from "./game-protocol-gateway.mjs";
import { getWaterwheelMidnightFlushState, resolveResourceActionTime } from "./garden-action-time.mjs";
import {
  isPlantWaterEnoughForRefill,
  logWaterEnoughNoReceive,
  logWaterRefillSkip,
} from "./garden-land-plant-line.mjs";
import { refreshLand, refreshLandForPotentialWaterAuthority } from "./garden-land-refresh-line.mjs";
import { getPlantWaterRefillContext } from "./garden-plant-context.mjs";
import { buildWaterDecision, getWaterDropAuthority } from "./garden-resource-status.mjs";
import { mergeGameSync as mergeLandSync } from "./garden-state.mjs";
import {
  invalidateWaterDropAuthorityAfterWaterSourceDelta,
  isUsablePostRefillWaterDropAuthority,
  refreshAuthoritativeWaterDrop,
  setWaterDropAuthority,
} from "./garden-waterdrop-authority.mjs";
import {
  isAppliedWaterwheelReceiveSyncState,
  isUsableWaterwheelReceiveSyncState,
  refreshWaterwheelState,
  summarizeCurrentWaterwheel,
  waitForWaterwheelReceiveSync,
} from "./garden-waterwheel-state.mjs";
import { VIDEO_SHARE_IDS } from "./video-reward.mjs";
import { consumeWaterwheelBucket, readAndAdvanceWaterwheelBucketState, recordWaterwheelReceiveFailure } from "./waterwheel-bucket-state.mjs";
import {
  WATERWHEEL_IFACES,
  getAutoWaterwheelActions,
  getWaterwheelReceiveSyncState,
  isWaterwheelDeltaOutOfExpectedRange,
} from "./waterwheel-state.mjs";
import {
  claimVideoShareWithThrottle,
  isWaterwheelVideoRewardEnabledForCycle,
} from "./video-share-line.mjs";

export async function autoReceiveWaterwheelBuckets(ws, gsToken, syncValue, cycle, options = {}, state) {
  // 临期清零状态要在构造 actionTimeOptions 之前算出，好把 forceReceive 透传给状态机
  const flushState = getWaterwheelMidnightFlushState();
  const effectiveOptions = flushState.active ? { ...options, forceReceive: true } : options;
  const actionTimeOptions = {
    ...effectiveOptions,
    actionTime: resolveResourceActionTime(syncValue, effectiveOptions),
  };
  let automationSetting = getWaterwheelAutomationSetting();
  if (!automationSetting.effectiveAutoReceiveEnabled) {
    console.log(JSON.stringify({
      step: "waterwheelReceiveSkip",
      cycle,
      configuredAutoReceiveEnabled: automationSetting.configuredAutoReceiveEnabled,
      effectiveAutoReceiveEnabled: automationSetting.effectiveAutoReceiveEnabled,
      configuredSkipVideoBucketsEnabled: automationSetting.configuredSkipVideoBucketsEnabled,
      effectiveSkipVideoBucketsEnabled: automationSetting.effectiveSkipVideoBucketsEnabled,
      source: automationSetting.source,
      reason: automationSetting.reason,
      reasonText: automationSetting.reasonText,
    }));
    return {
      syncValue,
      actionCount: 0,
      receivedCount: 0,
      normalReceivedCount: 0,
      videoBaseReceivedCount: 0,
      actions: [],
      status: summarizeCurrentWaterwheel(syncValue, undefined, automationSetting, actionTimeOptions),
      automationSetting,
      waterDecision: buildWaterDecision(getPlantWaterRefillContext(syncValue)),
    };
  }

  let next = syncValue;
  let plantWaterRefill = getPlantWaterRefillContext(next);
  if (!plantWaterRefill.needsPlanting && !flushState.active) {
    const status = summarizeCurrentWaterwheel(next, plantWaterRefill, automationSetting, actionTimeOptions);
    logWaterEnoughNoReceive("waterwheel", cycle, status, plantWaterRefill);
    console.log(JSON.stringify({
      step: "waterwheelReceiveSkip",
      cycle,
      reason: status.reason,
      reasonText: status.reasonText,
      waterDropText: status.waterDropText,
      threshold: status.threshold,
      plantWaterRefill,
      remainingBucketCount: status.remainingBucketCount,
      remainingDailyBucketCount: status.remainingDailyBucketCount,
      storedBucketCount: status.storedBucketCount,
      storedBucketMax: status.storedBucketMax,
      nextBucketGenerationAt: status.nextBucketGenerationAt,
      nextBucketGenerationInSeconds: status.nextBucketGenerationInSeconds,
      maxBucketCount: status.maxBucketCount,
      nextBucketNo: status.nextBucketNo,
      nextBucketIsVideo: status.nextBucketIsVideo,
    }));
    return {
      syncValue: next,
      actionCount: 0,
      receivedCount: 0,
      normalReceivedCount: 0,
      videoBaseReceivedCount: 0,
      actions: [],
      status,
      waterDecision: buildWaterDecision(plantWaterRefill),
    };
  }

  next = await refreshAuthoritativeWaterDrop(ws, gsToken, next, "waterwheelAuthoritativeWaterDropBeforeReceive");
  plantWaterRefill = getPlantWaterRefillContext(next);
  if (plantWaterRefill.waterDropTrust !== "authoritative") {
    const refreshed = await refreshLandForPotentialWaterAuthority(
      ws,
      gsToken,
      next,
      plantWaterRefill,
      "waterwheelAuthoritativeLandRefreshBeforeRefill",
    );
    next = refreshed.syncValue;
    plantWaterRefill = refreshed.plantWaterRefill;
  }
  if (plantWaterRefill.waterDropTrust !== "authoritative") {
    const status = summarizeCurrentWaterwheel(next, plantWaterRefill, automationSetting, actionTimeOptions);
    const reason = "waiting-authoritative-water-drop-before-refill";
    const reasonText = "waiting authoritative water drop before waterwheel refill";
    logWaterRefillSkip("waterwheel", cycle, reason, reasonText, plantWaterRefill, status);
    return {
      syncValue: next,
      actionCount: 0,
      receivedCount: 0,
      normalReceivedCount: 0,
      videoBaseReceivedCount: 0,
      actions: [],
      status,
      blockedReason: reason,
      blockedReasonText: reasonText,
      waterDecision: buildWaterDecision(plantWaterRefill, { blockedReason: reason, blockedReasonText: reasonText }),
    };
  }

  if (isPlantWaterEnoughForRefill(plantWaterRefill)) {
    const status = summarizeCurrentWaterwheel(next, plantWaterRefill, automationSetting, actionTimeOptions);
    logWaterEnoughNoReceive("waterwheel", cycle, status, plantWaterRefill);
    console.log(JSON.stringify({
      step: "waterwheelReceiveSkip",
      cycle,
      reason: status.reason,
      reasonText: status.reasonText,
      waterDropText: status.waterDropText,
      threshold: status.threshold,
      plantWaterRefill,
      remainingBucketCount: status.remainingBucketCount,
      remainingDailyBucketCount: status.remainingDailyBucketCount,
      storedBucketCount: status.storedBucketCount,
      storedBucketMax: status.storedBucketMax,
      nextBucketGenerationAt: status.nextBucketGenerationAt,
      nextBucketGenerationInSeconds: status.nextBucketGenerationInSeconds,
      maxBucketCount: status.maxBucketCount,
      nextBucketNo: status.nextBucketNo,
      nextBucketIsVideo: status.nextBucketIsVideo,
    }));
    return {
      syncValue: next,
      actionCount: 0,
      receivedCount: 0,
      normalReceivedCount: 0,
      videoBaseReceivedCount: 0,
      actions: [],
      status,
      waterDecision: buildWaterDecision(plantWaterRefill),
    };
  }

  // 临期清零时不再按每轮上限慢慢领，直接放到日上限，避免跨轮拖到重置
  const maxReceives = flushState.active
    ? Math.max(getWaterwheelMaxReceivesPerCycle(), 60)
    : getWaterwheelMaxReceivesPerCycle();
  next = await refreshWaterwheelState(
    ws,
    gsToken,
    next,
    "waterwheelEnterBeforeReceive",
    { plantWaterRefill, ...actionTimeOptions },
  );
  plantWaterRefill = getPlantWaterRefillContext(next);
  let status = summarizeCurrentWaterwheel(next, plantWaterRefill, automationSetting, actionTimeOptions);
  const actions = [];
  const localItemDeltaPatches = [];
  if (flushState.active) {
    console.log(JSON.stringify({
      step: "waterwheelMidnightFlush",
      cycle,
      reason: "before-daily-reset",
      reasonText: "临近每日重置，无条件领取水桶以免浪费",
      windowMinutes: flushState.windowMinutes,
      minutesUntilReset: flushState.minutesUntilReset,
      remainingBucketCount: status.remainingBucketCount,
      storedBucketCount: status.storedBucketCount,
      waterDropText: status.waterDropText,
      needsPlanting: plantWaterRefill.needsPlanting,
    }));
  }
  if (isPlantWaterEnoughForRefill(plantWaterRefill) && !flushState.active) {
    logWaterEnoughNoReceive("waterwheel", cycle, status, plantWaterRefill);
    console.log(JSON.stringify({
      step: "waterInvariantStop",
      source: "waterwheel",
      cycle,
      reason: "plant-water-enough",
      reasonText: plantWaterRefill.reasonText,
      waterDropCount: plantWaterRefill.waterDropCount,
      threshold: plantWaterRefill.threshold,
    }));
    return {
      syncValue: next,
      actionCount: 0,
      receivedCount: 0,
      normalReceivedCount: 0,
      videoBaseReceivedCount: 0,
      actions,
      status,
      waterDecision: buildWaterDecision(plantWaterRefill),
    };
  }

  while (actions.filter((action) => !action.failed).length < maxReceives) {
    automationSetting = getWaterwheelAutomationSetting();
    plantWaterRefill = getPlantWaterRefillContext(next);
    status = summarizeCurrentWaterwheel(next, plantWaterRefill, automationSetting, actionTimeOptions);
    if (isPlantWaterEnoughForRefill(plantWaterRefill) && !flushState.active) {
      logWaterEnoughNoReceive("waterwheel", cycle, status, plantWaterRefill);
      console.log(JSON.stringify({
        step: "waterInvariantStop",
        source: "waterwheel",
        cycle,
        reason: "plant-water-enough",
        reasonText: plantWaterRefill.reasonText,
        waterDropCount: plantWaterRefill.waterDropCount,
        threshold: plantWaterRefill.threshold,
      }));
      break;
    }
    const planned = getAutoWaterwheelActions(status)[0];
    if (!planned) break;
    const preReceiveBucketState = readAndAdvanceWaterwheelBucketState(next, {
      ...actionTimeOptions,
      config: {
        bucketCreateCd: status.bucketCreateCd,
        bucketExistMax: status.bucketExistMax,
        bucketGetMax: status.maxBucketCount,
      },
      claimedBucketCount: status.claimedBucketCount,
      nowMs: actionTimeOptions.actionTime.nowMs,
    });
    const preReceiveStatusOptions = {
      ...actionTimeOptions,
      bucketState: preReceiveBucketState.state,
    };
    const action = {
      type: planned.type,
      nextBucketNo: planned.nextBucketNo,
      beforeWaterDropCount: status.waterDropCount,
      beforeRemainingBucketCount: status.remainingBucketCount,
      nextBucketWasVideo: status.nextBucketIsVideo,
    };
    let failureStage = planned.type === "receiveWaterwheelVideoBucketBase"
      ? "skip-video-requirement"
      : "receive-bucket";

    try {
      let beforeStatus = status;
      if (planned.type === "receiveWaterwheelVideoBucketBase") {
        // A+：跳视频前先走 gs.usr.share(shareId=水车) 领视频奖励（默认关闭）。
        // 风险：绕过广告违反平台规则，账号可能被风控或封禁；仅限自有账号、低频、显式开启。
        // 说明：这里只“尝试领取”，无论成败都继续原有 skip → recv 链路（不改动原逻辑一行）。
        // 开关：账号设置 claimWaterwheelVideoReward 优先，缺省时回退旧 env AUTO_CLAIM_VIDEO_SHARE。
        if (isWaterwheelVideoRewardEnabledForCycle()) {
          const shareId = Number(status.bucketShareId) || VIDEO_SHARE_IDS.waterwheel;
          // 与 A 路径共用最小间隔缓存，避免同一 shareId 一轮内重复扣额度。
          // 每日额度门控：水车视频奖励每天只有 c_share[9].limit = 6 次（实解值），
          // 用完后不再发请求 —— 旧实现每轮都发，服务端持续回业务错误。
          const quotaNowMs = actionTimeOptions.actionTime.nowMs;
          const quota = checkVideoShareQuota(shareId, next, quotaNowMs, state.videoShareConfirmedUsage);
          if (quota.exhausted) {
            console.log(JSON.stringify({
              step: "videoShareQuotaExhausted",
              cycle,
              shareId,
              source: "waterwheel-video-bucket",
              reason: quota.reason,
              limit: quota.limit,
              usedCount: quota.usedCount,
              usedSource: quota.usedSource,
              remaining: quota.remaining,
              crossDayReset: quota.crossDayReset,
              nowMs: quotaNowMs,
            }));
            action.videoShareQuota = {
              exhausted: true,
              reason: quota.reason,
              usedCount: quota.usedCount,
              limit: quota.limit,
            };
          } else {
            const claim = await claimVideoShareWithThrottle(ws, gsToken, shareId, cycle, state, {
              bucketNo: planned.nextBucketNo,
            });
            action.videoShareClaim = {
              ok: claim.ok,
              skipped: claim.skipped === true,
              shareId,
            };
          }
        }
        const skip = await requestSync(
          ws,
          gsToken,
          WATERWHEEL_IFACES.skip,
          {},
          "Waterwheel video bucket skip failed",
        );
        next = skip.value ? mergeLandSync(next, skip.value) : next;
        plantWaterRefill = getPlantWaterRefillContext(next);
        automationSetting = getWaterwheelAutomationSetting();
        beforeStatus = summarizeCurrentWaterwheel(
          next,
          plantWaterRefill,
          automationSetting,
          preReceiveStatusOptions,
        );
        action.skipApplied = true;
        action.skipDsName = skip.dsName;
        console.log(JSON.stringify({
          step: "waterwheelVideoBucketSkip",
          cycle,
          bucketNo: planned.nextBucketNo,
          iface: WATERWHEEL_IFACES.skip,
          dsName: skip.dsName,
          err: null,
        }));
        failureStage = "receive-base-reward";
        if (!automationSetting.effectiveAutoReceiveEnabled) {
          action.stoppedReason = automationSetting.reason;
          action.stoppedReasonText = automationSetting.reasonText;
          action.stoppedStage = "receive-base-reward";
          actions.push(action);
          status = beforeStatus;
          console.log(JSON.stringify({
            step: "waterwheelReceiveStop",
            cycle,
            bucketNo: planned.nextBucketNo,
            reason: action.stoppedReason,
            reasonText: action.stoppedReasonText,
            stoppedStage: action.stoppedStage,
            skipApplied: true,
          }));
          break;
        }
      }
      const recv = await requestSync(ws, gsToken, WATERWHEEL_IFACES.recv, {}, "Waterwheel receive failed");
      next = recv.value ? mergeLandSync(next, recv.value) : next;
      next = invalidateWaterDropAuthorityAfterWaterSourceDelta(
        next,
        recv.value,
        "waterwheelReceive",
      );
      plantWaterRefill = getPlantWaterRefillContext(next);
      let afterStatus = summarizeCurrentWaterwheel(
        next,
        plantWaterRefill,
        automationSetting,
        preReceiveStatusOptions,
      );
      let syncState = getWaterwheelReceiveSyncState(beforeStatus, afterStatus);
      if (syncState === "pending-water-sync") {
        const waited = await waitForWaterwheelReceiveSync(
          ws,
          gsToken,
          next,
          beforeStatus,
          cycle,
          planned.nextBucketNo,
          preReceiveStatusOptions,
        );
        next = waited.syncValue;
        afterStatus = waited.status;
        syncState = waited.syncState;
        plantWaterRefill = getPlantWaterRefillContext(next);
      }
      next = await refreshAuthoritativeWaterDrop(ws, gsToken, next, "waterwheelAuthoritativeWaterDropAfterReceive", {
        allowMergedAuthoritativeSnapshotFromPrevious: true,
      });
      plantWaterRefill = getPlantWaterRefillContext(next);
      let postReceiveAuthority = getWaterDropAuthority(next);
      if (!isUsablePostRefillWaterDropAuthority(postReceiveAuthority)) {
        try {
          next = await refreshLand(
            ws,
            gsToken,
            next,
            "waterwheelAuthoritativeLandRefreshAfterReceive",
          );
          plantWaterRefill = getPlantWaterRefillContext(next);
          postReceiveAuthority = getWaterDropAuthority(next);
        } catch (err) {
          if (isSessionExpiredError(err) || isWsRequestTimeoutError(err)) throw err;
          console.log(JSON.stringify({
            step: "waterwheelAuthoritativeLandRefreshAfterReceiveError",
            cycle,
            bucketNo: planned.nextBucketNo,
            message: err.message,
          }));
        }
      }
      if (!isUsablePostRefillWaterDropAuthority(postReceiveAuthority)) {
        next = setWaterDropAuthority(next, {
          trust: "unknown",
          serverWaterDropReason: "missing-post-refill-server-water-drop-snapshot",
          label: "waterwheelAuthoritativeWaterDropAfterReceive",
        });
        plantWaterRefill = getPlantWaterRefillContext(next);
        postReceiveAuthority = getWaterDropAuthority(next);
      }
      afterStatus = summarizeCurrentWaterwheel(
        next,
        plantWaterRefill,
        automationSetting,
        preReceiveStatusOptions,
      );
      syncState = getWaterwheelReceiveSyncState(beforeStatus, afterStatus);
      if (!isUsablePostRefillWaterDropAuthority(postReceiveAuthority)) {
        const reason = "waiting-authoritative-water-drop-after-refill";
        const reasonText = "waiting authoritative water drop after waterwheel refill";
        action.stoppedReason = reason;
        action.stoppedReasonText = reasonText;
        logWaterRefillSkip("waterwheel", cycle, reason, reasonText, plantWaterRefill, afterStatus);
      }

      if (isWaterwheelDeltaOutOfExpectedRange(beforeStatus, afterStatus)) {
        console.log(JSON.stringify({
          step: "waterwheelWaterDeltaOutOfExpectedRange",
          cycle,
          bucketNo: planned.nextBucketNo,
          beforeWaterDropCount: beforeStatus.waterDropCount,
          afterWaterDropCount: afterStatus.waterDropCount,
          receivedWaterDropCount: Math.max(0, afterStatus.waterDropCount - beforeStatus.waterDropCount),
          bucketWaterMin: beforeStatus.bucketWaterMin ?? afterStatus.bucketWaterMin ?? null,
          bucketWaterMax: beforeStatus.bucketWaterMax ?? afterStatus.bucketWaterMax ?? null,
          snapshotTrustedForPlanting: isUsablePostRefillWaterDropAuthority(postReceiveAuthority),
          waterDropTrust: plantWaterRefill.waterDropTrust,
          serverWaterDropCount: plantWaterRefill.serverWaterDropCount,
          serverWaterDropReason: plantWaterRefill.serverWaterDropReason,
          serverWaterDropSourcePath: plantWaterRefill.serverWaterDropSourcePath,
        }));
      }
      const serverAfterStatus = afterStatus;
      if (isAppliedWaterwheelReceiveSyncState(syncState)) {
        const bucketConsumption = consumeWaterwheelBucket(next, {
          ...actionTimeOptions,
          config: {
            bucketCreateCd: serverAfterStatus.bucketCreateCd,
            bucketExistMax: serverAfterStatus.bucketExistMax,
            bucketGetMax: serverAfterStatus.maxBucketCount,
          },
          // The server-after claim is used by the next projection. Consumption
          // must only remove the one local bucket that existed before recv.
          claimedBucketCount: beforeStatus.claimedBucketCount,
          nowMs: actionTimeOptions.actionTime.nowMs,
        });
        action.storedBucketConsumed = bucketConsumption.consumed;
        action.storedBucketPersisted = bucketConsumption.persisted;
        action.storedBucketStatePersistenceStatus = bucketConsumption.persistenceStatus;
        action.storedBucketStatePath = bucketConsumption.statePath || null;
        action.storedBucketStateInvalidReason = bucketConsumption.invalidReason || null;
        if (!bucketConsumption.consumed) {
          action.storedBucketConsumeFailed = true;
          if (!action.stoppedReason) {
            action.stoppedReason = "waterwheel-local-bucket-missing-after-receive";
            action.stoppedReasonText = "水车领取已得到服务端变化，但本地已生成水桶库存无法消费，停止本轮领取";
          }
        } else {
          afterStatus = summarizeCurrentWaterwheel(
            next,
            plantWaterRefill,
            automationSetting,
            bucketConsumption.persisted
              ? actionTimeOptions
              : { ...actionTimeOptions, bucketState: bucketConsumption.state },
          );
          if (!bucketConsumption.persisted) {
            action.storedBucketStatePersistenceError = true;
            if (!action.stoppedReason) {
              action.stoppedReason = "waterwheel-local-bucket-state-write-failed";
              action.stoppedReasonText = "水车领取已成功，但本地水桶库存未能持久化，停止本轮领取";
            }
          }
        }
      }
      action.afterWaterDropCount = afterStatus.waterDropCount;
      action.afterRemainingBucketCount = afterStatus.remainingBucketCount;
      action.afterRemainingDailyBucketCount = afterStatus.remainingDailyBucketCount;
      action.afterStoredBucketCount = afterStatus.storedBucketCount;
      action.receivedWaterDropCount = Math.max(0, serverAfterStatus.waterDropCount - beforeStatus.waterDropCount);
      action.afterNextBucketNo = afterStatus.nextBucketNo;
      action.afterNextBucketIsVideo = afterStatus.nextBucketIsVideo;
      action.syncState = syncState;
      if (!action.stoppedReason && !isUsableWaterwheelReceiveSyncState(syncState)) {
        action.stoppedReason = syncState === "pending-water-sync"
          ? "water-drop-sync-pending"
          : "waterwheel-recv-not-applied";
        action.stoppedReasonText = syncState === "pending-water-sync"
          ? "水车领取后桶数已变化但水滴暂未同步，停止本轮水车领取，等待下一轮刷新"
          : "水车领取后桶数和水滴都没有有效变化，停止本轮水车领取";
      }
      if (action.stoppedReason === "water-drop-sync-pending") {
        console.log(JSON.stringify({
          step: "waterDropSyncPending",
          source: "waterwheel",
          cycle,
          bucketNo: planned.nextBucketNo,
          beforeWaterDropCount: beforeStatus.waterDropCount,
          afterWaterDropCount: afterStatus.waterDropCount,
          beforeRemainingBucketCount: beforeStatus.remainingBucketCount,
          afterRemainingBucketCount: afterStatus.remainingBucketCount,
        }));
      }
      actions.push(action);
      console.log(JSON.stringify({
        step: "waterwheelReceive",
        cycle,
        bucketNo: planned.nextBucketNo,
        dsName: recv.dsName,
        syncState,
        beforeWaterDropCount: beforeStatus.waterDropCount,
        afterWaterDropCount: afterStatus.waterDropCount,
        receivedWaterDropCount: action.receivedWaterDropCount,
        beforeRemainingBucketCount: beforeStatus.remainingBucketCount,
        afterRemainingBucketCount: afterStatus.remainingBucketCount,
        beforeStoredBucketCount: beforeStatus.storedBucketCount,
        afterStoredBucketCount: afterStatus.storedBucketCount,
        afterNextBucketNo: afterStatus.nextBucketNo,
        afterNextBucketIsVideo: afterStatus.nextBucketIsVideo,
        threshold: beforeStatus.threshold,
        creditSource: action.creditSource || null,
        creditedWaterDropCount: action.creditedWaterDropCount || 0,
        storedBucketConsumed: action.storedBucketConsumed ?? null,
        storedBucketPersisted: action.storedBucketPersisted ?? null,
        storedBucketStatePersistenceStatus: action.storedBucketStatePersistenceStatus || null,
        storedBucketStatePath: action.storedBucketStatePath,
        storedBucketStateInvalidReason: action.storedBucketStateInvalidReason,
      }));
      status = afterStatus;
      if (action.stoppedReason) {
        console.log(JSON.stringify({
          step: "waterwheelReceiveStop",
          cycle,
          bucketNo: planned.nextBucketNo,
          reason: action.stoppedReason,
          reasonText: action.stoppedReasonText,
          beforeWaterDropCount: action.beforeWaterDropCount,
          afterWaterDropCount: action.afterWaterDropCount,
          threshold: status.threshold,
        }));
        break;
      }
      if (action.stopReceivingReason) {
        console.log(JSON.stringify({
          step: "waterwheelReceiveLimit",
          cycle,
          bucketNo: planned.nextBucketNo,
          reason: action.stopReceivingReason,
          reasonText: action.stopReceivingReasonText,
          afterWaterDropCount: action.afterWaterDropCount,
          threshold: status.threshold,
        }));
        break;
      }
    } catch (err) {
      if (isSessionExpiredError(err) || isWsRequestTimeoutError(err)) throw err;
      action.failed = true;
      action.failureStage = failureStage;
      action.message = err.message;
      let failureCooldown = null;
      try {
        failureCooldown = recordWaterwheelReceiveFailure(next, {
          ...actionTimeOptions,
          nowMs: actionTimeOptions.actionTime.nowMs,
          config: {
            bucketCreateCd: status.bucketCreateCd,
            bucketExistMax: status.storedBucketMax,
            bucketGetMax: status.maxBucketCount,
          },
          bucketNo: planned.nextBucketNo,
        });
        action.failureCount = failureCooldown.count;
        action.failureRetryAfterMs = failureCooldown.retryAfterMs;
        action.failureExhausted = failureCooldown.exhausted;
        action.failureStatePersisted = failureCooldown.persisted === true;
      } catch (recordErr) {
        action.failureStatePersisted = false;
        action.failureStateError = recordErr.message;
      }
      actions.push(action);
      console.log(JSON.stringify({
        step: "waterwheelReceiveError",
        cycle,
        bucketNo: planned.nextBucketNo,
        failureStage,
        failureCount: action.failureCount ?? null,
        failureExhausted: action.failureExhausted === true,
        failureStatePersisted: action.failureStatePersisted === true,
        retryAfterAt: Number.isSafeInteger(action.failureRetryAfterMs)
          ? new Date(action.failureRetryAfterMs).toISOString()
          : null,
        message: err.message,
      }));
      break;
    }
  }

  if (!actions.length || !getAutoWaterwheelActions(status).length) {
    console.log(JSON.stringify({
      step: "waterwheelReceiveSkip",
      cycle,
      reason: status.reason,
      reasonText: status.reasonText,
      waterDropText: status.waterDropText,
      threshold: status.threshold,
      remainingBucketCount: status.remainingBucketCount,
      remainingDailyBucketCount: status.remainingDailyBucketCount,
      storedBucketCount: status.storedBucketCount,
      storedBucketMax: status.storedBucketMax,
      nextBucketGenerationAt: status.nextBucketGenerationAt,
      nextBucketGenerationInSeconds: status.nextBucketGenerationInSeconds,
      maxBucketCount: status.maxBucketCount,
      nextBucketNo: status.nextBucketNo,
      nextBucketIsVideo: status.nextBucketIsVideo,
    }));
  }

  const blockedAction = actions.find((action) => action.stoppedReason);
  const receivedActions = actions.filter((action) => (
    !action.failed
    && !action.stoppedReason
    && isUsableWaterwheelReceiveSyncState(action.syncState)
  ));
  return {
    syncValue: next,
    actionCount: actions.length,
    receivedCount: receivedActions.length,
    normalReceivedCount: receivedActions.filter(
      (action) => action.type === "recvWaterwheelBucket",
    ).length,
    videoBaseReceivedCount: receivedActions.filter(
      (action) => action.type === "receiveWaterwheelVideoBucketBase",
    ).length,
    actions,
    localItemDeltaPatches,
    status,
    blockedReason: blockedAction?.stoppedReason || null,
    blockedReasonText: blockedAction?.stoppedReasonText || null,
    waterDecision: buildWaterDecision(getPlantWaterRefillContext(next), {
      blockedReason: blockedAction?.stoppedReason || null,
      blockedReasonText: blockedAction?.stoppedReasonText || null,
    }),
  };
}
