// 轮回剧情线：轮回便签刷新、花艺激活、轮回剧情状态与自动提交。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（第三步第 11 批），逻辑零改动。
// ⚠️ 不含模块级可变状态（见 progress.md 第 3 批）。

import {
  isExperienceActionBlockedError,
  isExperienceGuardError,
  isSessionExpiredError,
  isWsRequestTimeoutError,
} from "./automation-errors.mjs";
import { summarizeCyclicNoteWithResourceActionTime } from "./automation-experience-guard-line.mjs";
import {
  CYCLIC_NOTE_ENTER_IFACE,
  CYCLIC_STORY_ENTER_IFACE,
} from "./automation-session-ws.mjs";
import {
  getCyclicStoryAutoSubmitSetting,
  getCyclicStoryOnlyHighestExperienceSetting,
} from "./automation-settings-readers.mjs";
import {
  CYCLIC_STORY_MAX_SUBMIT_PER_CYCLE,
  getAutoSubmitCyclicStoryActions,
  summarizeCyclicStoryStatus,
} from "./cyclic-story-state.mjs";
import { washResponse } from "./game-protocol-codec.mjs";
import { rawRequest, requestSync } from "./game-protocol-gateway.mjs";
import { mergeGameSync as mergeLandSync } from "./garden-state.mjs";
import { summarizeOrderCustomerStatus } from "./order-state.mjs";
import { loadFlowerNameMap } from "./status-format.mjs";
import { attachHardSyncState } from "./time-authority.mjs";

export function isSafePositiveCyclicNoteBatchId(value) {
  return Number.isSafeInteger(value) && value > 0;
}

export async function refreshCyclicNoteStatus(
  ws,
  gsToken,
  syncValue,
  batchId,
  cycle = null,
  step = "cyclicNoteStatusRefresh",
  options = {},
) {
  // Every enter is independently guarded with the current clock and the
  // current snapshot's authority; a previously trusted actionTime is never
  // reused for a later request.
  const preEnterStatus = summarizeCyclicNoteWithResourceActionTime(syncValue, options, {
    forceCurrentTime: true,
  });
  const missingAuthoritativeRecord = [
    "missing-authoritative-task-record",
    "missing-authoritative-task-progress",
    "missing-authoritative-task-recv-map",
  ].includes(preEnterStatus.snapshotError);
  const canEnterToReadAuthoritativeRecord = missingAuthoritativeRecord
    && preEnterStatus.active === true
    && preEnterStatus.timeTrusted === true;
  const skipReason = preEnterStatus.executionSafe !== true && !canEnterToReadAuthoritativeRecord
    ? (preEnterStatus.snapshotError || "cyclic-note-execution-unsafe")
    : !isSafePositiveCyclicNoteBatchId(batchId)
      ? "invalid-batch-id"
      : preEnterStatus.batchId !== batchId
        ? "batch-drift"
        : null;
  if (skipReason) {
    const diagnostic = {
      reason: skipReason,
      snapshotError: preEnterStatus.snapshotError,
      timeTrusted: preEnterStatus.timeTrusted,
      timeAuthorityReason: preEnterStatus.timeAuthorityReason,
      clockSource: preEnterStatus.clockSource,
      currentBatchId: preEnterStatus.batchId,
    };
    console.log(JSON.stringify({
      step: "cyclicNoteEnterSkipped",
      cycle,
      iface: CYCLIC_NOTE_ENTER_IFACE,
      batchId,
      reason: skipReason,
      phase: preEnterStatus.phase,
      timeTrusted: preEnterStatus.timeTrusted,
      timeAuthorityReason: preEnterStatus.timeAuthorityReason,
      clockSource: preEnterStatus.clockSource,
      err: null,
    }));
    return {
      syncValue,
      status: preEnterStatus,
      skipped: true,
      skipReason,
      diagnostic,
    };
  }
  const enter = await requestSync(
    ws,
    gsToken,
    CYCLIC_NOTE_ENTER_IFACE,
    { batchId },
    "Cyclic note enter failed",
  );
  // The official client feeds the enter response through G.ISyncData, whose
  // controller listeners update only the fields carried by that payload.  An
  // enter response is therefore an incremental sync, not a replacement for
  // the earlier complete activity snapshot.
  const next = enter.value ? mergeLandSync(syncValue, enter.value) : syncValue;
  const status = summarizeCyclicNoteWithResourceActionTime(next, options, {
    forceCurrentTime: true,
  });
  console.log(JSON.stringify({
    step,
    cycle,
    iface: CYCLIC_NOTE_ENTER_IFACE,
    batchId,
    status: status.reason,
    active: status.active,
    phase: status.phase,
    dsName: enter.dsName,
    err: null,
  }));
  return { syncValue: next, status, skipped: false, skipReason: null };
}

export async function refreshFlowerArtActivation(
  ws,
  gsToken,
  syncValue,
  label = "flowerArtActivationRefresh",
  options = {},
) {
  const flowerNames = options.flowerNames || loadFlowerNameMap();
  const before = summarizeOrderCustomerStatus(syncValue, { nameMap: flowerNames }).config;
  const timeAuthorityNowFn = typeof options.timeAuthorityNowFn === "function"
    ? options.timeAuthorityNowFn
    : Date.now;
  const requestStartedAtMs = timeAuthorityNowFn();
  const lazyRaw = await rawRequest(ws, gsToken, "gs.usr.lazySync");
  const lazy = washResponse(lazyRaw);
  if (lazy.errMsg) throw new Error(`${label} failed: ${JSON.stringify(lazy.errMsg)}`);
  const hardSyncedValue = lazy.value
    ? attachHardSyncState(lazy.value, {
      serverMs: lazy.value?.$other?.ms,
      requestStartedAtMs,
      responseAtMs: timeAuthorityNowFn(),
      maxAgeMs: options.timeAuthorityMaxAgeMs,
    })
    : lazy.value;
  const next = hardSyncedValue ? mergeLandSync(syncValue, hardSyncedValue) : syncValue;
  const after = summarizeOrderCustomerStatus(next, { nameMap: flowerNames }).config;
  console.log(JSON.stringify({
    step: label,
    iface: "gs.usr.lazySync",
    sourcePath: after.artActivationSource || before.artActivationSource || "flowerArtTot.flowerArt.makeList",
    artActivationKnown: after.artActivationKnown,
    beforeActiveArtCount: before.activeArtCount,
    afterActiveArtCount: after.activeArtCount,
    dsName: lazy.dsName,
    err: null,
  }));
  return next;
}

export async function refreshCyclicStoryStatus(
  ws,
  gsToken,
  syncValue,
  batchId,
  cycle = null,
  step = "cyclicStoryStatusRefresh",
) {
  const enter = await requestSync(
    ws,
    gsToken,
    CYCLIC_STORY_ENTER_IFACE,
    { batchId },
    "Cyclic story enter failed",
  );
  const next = enter.value ? mergeLandSync(syncValue, enter.value) : syncValue;
  const status = summarizeCyclicStoryStatus(next);
  console.log(JSON.stringify({
    step,
    cycle,
    iface: CYCLIC_STORY_ENTER_IFACE,
    batchId,
    status: status.reason,
    active: status.active,
    phase: status.phase,
    readyCount: status.pendingAutoSubmitActions?.length ?? 0,
    dsName: enter.dsName,
    err: null,
  }));
  return next;
}

export async function autoSubmitCyclicStoryOrders(ws, gsToken, syncValue, cycle = null) {
  const autoSubmitSetting = getCyclicStoryAutoSubmitSetting();
  const onlyHighestExperienceSetting = getCyclicStoryOnlyHighestExperienceSetting();
  const onlyHighestExperienceOrder = onlyHighestExperienceSetting.enabled;
  const initialStatus = summarizeCyclicStoryStatus(syncValue, {
    autoSubmitEnabled: autoSubmitSetting.enabled,
    onlyHighestExperienceOrder,
  });
  const emptyResult = (status = initialStatus) => ({
    syncValue,
    actionCount: 0,
    submittedCount: 0,
    failedCount: 0,
    actions: [],
    failedActions: [],
    status,
  });
  if (!autoSubmitSetting.enabled) {
    console.log(JSON.stringify({
      step: "cyclicStorySkip",
      cycle,
      reason: "auto-submit-disabled",
      reasonText: "自动提交莳花纪闻订单已关闭",
      phase: initialStatus.phase,
      batchId: initialStatus.batchId,
    }));
    return emptyResult();
  }
  if (!initialStatus.exists || initialStatus.reason === "unknown") {
    console.log(JSON.stringify({
      step: "cyclicStorySkip",
      cycle,
      reason: initialStatus.reason || "unknown",
      reasonText: initialStatus.reasonText,
      phase: initialStatus.phase,
      batchId: initialStatus.batchId,
    }));
    return emptyResult();
  }
  if (!initialStatus.active) {
    console.log(JSON.stringify({
      step: "cyclicStorySkip",
      cycle,
      reason: "inactive",
      reasonText: initialStatus.reasonText,
      phase: initialStatus.phase,
      batchId: initialStatus.batchId,
    }));
    return emptyResult();
  }
  if (!initialStatus.batchId) {
    console.log(JSON.stringify({
      step: "cyclicStorySkip",
      cycle,
      reason: "missing-batch-id",
      phase: initialStatus.phase,
      batchId: initialStatus.batchId,
    }));
    return emptyResult();
  }

  let next = await refreshCyclicStoryStatus(
    ws,
    gsToken,
    syncValue,
    initialStatus.batchId,
    cycle,
  );
  let status = summarizeCyclicStoryStatus(next, {
    autoSubmitEnabled: autoSubmitSetting.enabled,
    onlyHighestExperienceOrder,
  });
  const submittedActions = [];
  const failedActions = [];
  const attemptedOrderKeys = new Set();
  let actionCount = 0;

  const maxSubmitPerCycle = onlyHighestExperienceOrder ? 1 : CYCLIC_STORY_MAX_SUBMIT_PER_CYCLE;
  for (let stepIndex = 1; stepIndex <= maxSubmitPerCycle; stepIndex += 1) {
    const action = getAutoSubmitCyclicStoryActions(status, {
      onlyHighestExperienceOrder,
    })
      .find((candidate) => !attemptedOrderKeys.has(`${candidate.batchId}:${candidate.orderIdx}`));
    if (!action) break;
    actionCount += 1;
    attemptedOrderKeys.add(`${action.batchId}:${action.orderIdx}`);
    console.log(JSON.stringify({
      step: "cyclicStoryActionPlan",
      cycle,
      storyStep: stepIndex,
      batchId: action.batchId,
      orderIdx: action.orderIdx,
      flowerId: action.flowerId,
      cost: action.cost,
      have: action.have,
      expectedExperience: action.expectedExperience,
      iface: action.iface,
    }));

    try {
      const rsp = await requestSync(
        ws,
        gsToken,
        action.iface,
        action.args,
        "Cyclic story order submit failed",
      );
      next = rsp.value ? mergeLandSync(next, rsp.value) : next;
      submittedActions.push(action);
      console.log(JSON.stringify({
        step: "cyclicStoryOrderSubmitted",
        cycle,
        storyStep: stepIndex,
        batchId: action.batchId,
        orderIdx: action.orderIdx,
        orderId: action.orderId,
        flowerId: action.flowerId,
        cost: action.cost,
        expectedExperience: action.expectedExperience,
        iface: action.iface,
        dsName: rsp.dsName,
        err: null,
      }));
      next = await refreshCyclicStoryStatus(
        ws,
        gsToken,
        next,
        action.batchId,
        cycle,
        "cyclicStoryEnterAfterSubmit",
      );
      status = summarizeCyclicStoryStatus(next, {
        autoSubmitEnabled: autoSubmitSetting.enabled,
        onlyHighestExperienceOrder,
      });
      if (!status.active || status.batchId !== action.batchId) break;
    } catch (err) {
      if (isSessionExpiredError(err) || isWsRequestTimeoutError(err) || isExperienceGuardError(err)) throw err;
      if (isExperienceActionBlockedError(err)) break;
      const failedAction = {
        ...action,
        reason: "recv-order-rwd-failed",
        message: err.message,
      };
      failedActions.push(failedAction);
      console.log(JSON.stringify({
        step: "cyclicStoryOrderSubmitFailed",
        cycle,
        batchId: action.batchId,
        orderIdx: action.orderIdx,
        flowerId: action.flowerId,
        iface: action.iface,
        reason: failedAction.reason,
        message: failedAction.message,
      }));
      break;
    }
  }

  return {
    syncValue: next,
    actionCount,
    submittedCount: submittedActions.length,
    failedCount: failedActions.length,
    actions: submittedActions,
    failedActions,
    status,
  };
}
