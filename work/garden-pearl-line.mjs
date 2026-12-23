// 珍珠线：雇佣世界推荐玩家、护符拦截、珍珠状态刷新。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（第三步第 8 批），逻辑零改动。
// ⚠️ 不含模块级可变状态（见 progress.md 第 3 批）。

import { isSessionExpiredError } from "./automation-errors.mjs";
import {
  getPearlHireItemReserveCount,
  getPearlMaxHiresPerCycle,
  PEARL_ONLY_RECV_ONLY_STAGE,
} from "./automation-settings-readers.mjs";
import { requestSync } from "./game-protocol-gateway.mjs";
import { refreshLazySync } from "./automation-sync-refresh.mjs";
import { getResourceActionNowMs, resolveResourceActionTime } from "./garden-action-time.mjs";
import {
  getStructuredRequestError,
  isItemShortageError,
  setLocalBagItemCount,
} from "./garden-item-utils.mjs";
import { mergeGameSync as mergeLandSync } from "./garden-state.mjs";
import {
  getAutoPearlActions,
  PEARL_IFACES,
  summarizePearlStatus,
} from "./pearl-state.mjs";

export function serializePearlStatus(status) {
  return {
    ...status,
    unavailableRecommendUids: [...(status?.unavailableRecommendUids || [])],
  };
}

export async function refreshPearlHireItemInventory(ws, gsToken, syncValue, cycle, label, options = {}) {
  try {
    const next = await refreshLazySync(ws, gsToken, syncValue, label, { log: false });
    const status = summarizePearlStatus(next, {
      nowMs: getResourceActionNowMs(next, options),
    });
    console.log(JSON.stringify({
      step: label,
      cycle,
      iface: "gs.usr.lazySync",
      hireItemId: status.hireItemId,
      hireItemCount: status.hireItemCount,
      err: null,
    }));
    return next;
  } catch (err) {
    if (isSessionExpiredError(err)) throw err;
    console.log(JSON.stringify({
      step: `${label}Error`,
      cycle,
      iface: "gs.usr.lazySync",
      warn: err.message,
    }));
    return syncValue;
  }
}

// AUTO_ONLY_PEARL_STAGE=recv-only：只允许一次 gs.pearlPlace.recvOneKey。
// 不调用 refresh / getRecommendList / getHireStateByUids / hire / recvDailyFree，也不进入后面的完整珍珠线。
// 没有状态或 canRecvNum<=0（未成熟/无候选）时不发任何业务请求，直接结束。
// recvOneKey 成功或失败后都立即返回（失败由 requestSync 抛出），绝不落到雇佣。
async function autoHandlePearlRecvOnly(ws, gsToken, syncValue, cycle, options = {}) {
  const actionTime = resolveResourceActionTime(syncValue, options);
  let next = syncValue;
  let status = summarizePearlStatus(next, { nowMs: actionTime.nowMs });
  const actions = [];
  if (!status.exists) {
    console.log(JSON.stringify({ step: "pearlReceiveSkip", cycle, reason: "recv-only-no-pearl-state" }));
    return { syncValue: next, actionCount: 0, actions, receivedCount: 0, hireCount: 0, dailyFreeCount: 0 };
  }
  if (!(status.canRecvNum > 0)) {
    console.log(JSON.stringify({
      step: "pearlReceiveSkip",
      cycle,
      reason: "recv-only-no-recv-candidate",
      canRecvNum: status.canRecvNum,
    }));
    return { syncValue: next, actionCount: 0, actions, receivedCount: 0, hireCount: 0, dailyFreeCount: 0 };
  }

  const beforeCanRecvNum = status.canRecvNum;
  const recv = await requestSync(ws, gsToken, PEARL_IFACES.recvOneKey, {}, "Pearl receive failed");
  next = recv.value ? mergeLandSync(next, recv.value) : next;
  actions.push({
    type: "recvOneKey",
    iface: PEARL_IFACES.recvOneKey,
    args: {},
    receivedCount: beforeCanRecvNum,
    outcome: "received",
    outcomeText: `已收取 ${beforeCanRecvNum} 珍珠`,
  });
  status = summarizePearlStatus(next, { nowMs: actionTime.nowMs });
  console.log(JSON.stringify({
    step: "pearlRecvOneKey",
    cycle,
    iface: PEARL_IFACES.recvOneKey,
    receivedCount: beforeCanRecvNum,
    dsName: recv.dsName,
    err: null,
  }));
  console.log(JSON.stringify({
    step: "pearlRecvOnlyStop",
    cycle,
    stage: PEARL_ONLY_RECV_ONLY_STAGE,
    canRecvNumAfter: status.canRecvNum,
    err: null,
  }));
  return {
    syncValue: next,
    actionCount: 1,
    actions,
    receivedCount: beforeCanRecvNum,
    hireCount: 0,
    dailyFreeCount: 0,
  };
}

export async function autoHandlePearl(ws, gsToken, syncValue, cycle, options = {}) {
  if (options.pearlStage != null && options.pearlStage !== ""
    && options.pearlStage !== PEARL_ONLY_RECV_ONLY_STAGE) {
    const error = new Error(`Unsupported pearl stage: ${JSON.stringify(options.pearlStage)}`);
    error.code = "PEARL_STAGE_UNKNOWN";
    throw error;
  }
  if (process.env.AUTO_HANDLE_PEARL === "0") {
    console.log(JSON.stringify({ step: "pearlHandleSkip", reason: "disabled" }));
    return { syncValue, actionCount: 0, actions: [], receivedCount: 0, hireCount: 0, dailyFreeCount: 0 };
  }
  if (options.pearlStage === PEARL_ONLY_RECV_ONLY_STAGE) {
    return autoHandlePearlRecvOnly(ws, gsToken, syncValue, cycle, options);
  }

  let next = syncValue;
  const actionTime = resolveResourceActionTime(syncValue, options);
  const actionTimeOptions = { actionTime };
  const summarizePearl = (value) => summarizePearlStatus(value, { nowMs: actionTime.nowMs });
  const cyclicNoteTargetOnly = options.cyclicNoteTargetOnly === true;
  const hireItemReserveCount = cyclicNoteTargetOnly
    ? Math.max(0, Number(options.hireItemReserveCount ?? 0) || 0)
    : getPearlHireItemReserveCount();
  let status = summarizePearl(next);
  const actions = [];
  let receivedCount = 0;
  let hireCount = 0;
  let dailyFreeCount = 0;

  if (!status.exists) {
    const refreshWhenMissing = process.env.PEARL_REFRESH_WHEN_MISSING !== "0"
      && process.env.AUTO_HANDLE_PEARL_REFRESH_WHEN_MISSING !== "0";
    if (refreshWhenMissing) {
      const refresh = await requestSync(ws, gsToken, PEARL_IFACES.refresh, {}, "Pearl refresh failed");
      next = refresh.value ? mergeLandSync(next, refresh.value) : next;
      status = summarizePearl(next);
      console.log(JSON.stringify({ step: "pearlRefresh", cycle, iface: PEARL_IFACES.refresh, exists: status.exists, dsName: refresh.dsName, err: null }));
    }
  }

  if (!status.exists) {
    console.log(JSON.stringify({ step: "pearlHandleSkip", cycle, reason: "no-pearl-state" }));
    return { syncValue: next, actionCount: 0, actions, receivedCount, hireCount, dailyFreeCount };
  }

  if (!cyclicNoteTargetOnly && status.canRecvDailyFree) {
    const daily = await requestSync(ws, gsToken, PEARL_IFACES.recvDailyFree, {}, "Pearl daily free failed");
    next = daily.value ? mergeLandSync(next, daily.value) : next;
    next = await refreshPearlHireItemInventory(
      ws,
      gsToken,
      next,
      cycle,
      "pearlDailyFreeInventoryRefresh",
      actionTimeOptions,
    );
    dailyFreeCount = 1;
    actions.push({ type: "recvDailyFree", iface: PEARL_IFACES.recvDailyFree, args: {}, outcome: "received", outcomeText: "已领取每日免费雇佣道具" });
    status = summarizePearl(next);
    console.log(JSON.stringify({
      step: "pearlDailyFreeReceived",
      cycle,
      iface: PEARL_IFACES.recvDailyFree,
      hireItemId: status.hireItemId,
      hireItemCount: status.hireItemCount,
      dsName: daily.dsName,
      err: null,
    }));
  }

  if (!cyclicNoteTargetOnly && status.canRecvNum > 0) {
    const beforeCanRecvNum = status.canRecvNum;
    const recv = await requestSync(ws, gsToken, PEARL_IFACES.recvOneKey, {}, "Pearl receive failed");
    next = recv.value ? mergeLandSync(next, recv.value) : next;
    receivedCount += beforeCanRecvNum;
    actions.push({ type: "recvOneKey", iface: PEARL_IFACES.recvOneKey, args: {}, receivedCount: beforeCanRecvNum, outcome: "received", outcomeText: `已收取 ${beforeCanRecvNum} 珍珠` });
    status = summarizePearl(next);
    console.log(JSON.stringify({
      step: "pearlRecvOneKey",
      cycle,
      iface: PEARL_IFACES.recvOneKey,
      receivedCount: beforeCanRecvNum,
      dsName: recv.dsName,
      err: null,
    }));
  }

  if (!status.freePlaceIds.length) {
    console.log(JSON.stringify({
      step: "pearlHireSkip",
      cycle,
      reason: "no-free-place",
      canRecvNum: status.canRecvNum,
      freePlaceIds: status.freePlaceIds,
    }));
    return { syncValue: next, actionCount: actions.length, actions, receivedCount, hireCount, dailyFreeCount };
  }

  if (status.hireItemCount != null && status.hireItemCount <= hireItemReserveCount) {
    console.log(JSON.stringify({
      step: "pearlHireSkip",
      cycle,
      reason: "hire-item-reserved",
      hireItemId: status.hireItemId,
      hireItemCount: status.hireItemCount,
      reserveCount: hireItemReserveCount,
      freePlaceIds: status.freePlaceIds,
    }));
    return { syncValue: next, actionCount: actions.length, actions, receivedCount, hireCount, dailyFreeCount };
  }

  if (!status.recommendList.length) {
    const recommend = await requestSync(ws, gsToken, PEARL_IFACES.getRecommendList, {}, "Pearl recommend failed");
    next = recommend.value ? mergeLandSync(next, recommend.value) : next;
    status = summarizePearl(next);
    console.log(JSON.stringify({
      step: "pearlRecommendList",
      cycle,
      iface: PEARL_IFACES.getRecommendList,
      source: "worldRecommend",
      recommendCount: status.recommendCount,
      dsName: recommend.dsName,
      err: null,
    }));
  }

  if (status.recommendList.length && process.env.PEARL_CHECK_HIRE_STATE !== "0") {
    const uids = [...status.recommendList];
    const hireState = await requestSync(ws, gsToken, PEARL_IFACES.getHireStateByUids, { uids }, "Pearl hire state failed");
    next = hireState.value ? mergeLandSync(next, hireState.value) : next;
    status = summarizePearl(next);
    console.log(JSON.stringify({
      step: "pearlRecommendHireState",
      cycle,
      iface: PEARL_IFACES.getHireStateByUids,
      source: "worldRecommend",
      uidCount: uids.length,
      unavailableCount: status.unavailableRecommendUids.size,
      dsName: hireState.dsName,
      err: null,
    }));
  }

  const maxHireAttempts = cyclicNoteTargetOnly
    ? Math.max(0, status.recommendList.length)
    : getPearlMaxHiresPerCycle();
  const attemptedCandidateUids = new Set();
  const settledPlaceIds = new Set();
  let hireAttemptCount = 0;

  while (hireAttemptCount < maxHireAttempts) {
    status = summarizePearl(next);
    if (status.hireItemCount != null && status.hireItemCount <= hireItemReserveCount) {
      console.log(JSON.stringify({
        step: "pearlHireSkip",
        cycle,
        reason: "hire-item-reserved-before-hire",
        hireItemId: status.hireItemId,
        hireItemCount: status.hireItemCount,
        reserveCount: hireItemReserveCount,
        hireAttemptCount,
        maxHireAttempts,
      }));
      break;
    }
    const planningStatus = {
      ...status,
      freePlaceIds: status.freePlaceIds.filter((placeId) => !settledPlaceIds.has(Number(placeId))),
      unavailableRecommendUids: new Set([
        ...status.unavailableRecommendUids,
        ...attemptedCandidateUids,
      ]),
    };
    const action = getAutoPearlActions(planningStatus, {
      maxHires: 1,
      hireItemReserveCount,
    }).find((item) => item.type === "hire");
    if (!action) {
      console.log(JSON.stringify({
        step: hireAttemptCount ? "pearlHireRetryStop" : "pearlHireSkip",
        cycle,
        reason: "no-world-recommend-candidate",
        hireItemId: status.hireItemId,
        hireItemCount: status.hireItemCount,
        freePlaceIds: planningStatus.freePlaceIds,
        recommendCount: status.recommendCount,
        unavailableCount: planningStatus.unavailableRecommendUids.size,
        hireAttemptCount,
        maxHireAttempts,
      }));
      break;
    }
    attemptedCandidateUids.add(Number(action.dstUid));
    hireAttemptCount += 1;
    const beforePlace = next.pearlTot?.placeMap?.[action.placeId] || next.pearlTot?.placeMap?.[String(action.placeId)] || {};
    const beforeFailCnt = Number(beforePlace.hireFailCnt || 0);
    let hire;
    try {
      hire = await requestSync(ws, gsToken, action.iface, action.args, "Pearl hire failed");
    } catch (err) {
      if (!isItemShortageError(err, status.hireItemId)) throw err;
      next = await refreshPearlHireItemInventory(
        ws,
        gsToken,
        next,
        cycle,
        "pearlHireItemShortageRefresh",
        actionTimeOptions,
      );
      status = summarizePearl(next);
      if (status.hireItemId && status.hireItemCount > 0) {
        next = setLocalBagItemCount(next, status.hireItemId, 0);
        status = summarizePearl(next);
      }
      const payload = getStructuredRequestError(err);
      actions.push({
        ...action,
        outcome: "skipped",
        outcomeText: "服务端判定雇佣书不足，本轮停止雇佣",
        err: payload || err.message,
        hireItemId: status.hireItemId,
        hireItemCount: status.hireItemCount,
      });
      console.log(JSON.stringify({
        step: "pearlHireSkip",
        cycle,
        reason: "server-hire-item-shortage",
        iface: action.iface,
        source: "worldRecommend",
        placeId: action.placeId,
        dstUid: action.dstUid,
        hireItemId: status.hireItemId,
        hireItemCount: status.hireItemCount,
        err: payload || err.message,
      }));
      break;
    }
    next = hire.value ? mergeLandSync(next, hire.value) : next;
    if (status.hireItemId && status.hireItemCount != null) {
      next = setLocalBagItemCount(next, status.hireItemId, Math.max(0, status.hireItemCount - 1));
    }
    const afterPlace = next.pearlTot?.placeMap?.[action.placeId] || next.pearlTot?.placeMap?.[String(action.placeId)] || {};
    const afterFailCnt = Number(afterPlace.hireFailCnt || 0);
    const hired = Number(afterPlace.laborUid) === Number(action.dstUid) || Boolean(afterPlace.laborUid && afterPlace.laborEndTime);
    const amuletBlocked = afterFailCnt <= beforeFailCnt && Boolean(hire.value?.$ext?.iv);
    const outcome = afterFailCnt > beforeFailCnt
      ? "failed"
      : amuletBlocked
        ? "amulet-blocked"
        : hired
          ? "hired"
          : "submitted";
    const outcomeText = outcome === "failed"
      ? "雇佣失败"
      : outcome === "amulet-blocked"
        ? "对方使用护身符抵挡"
        : outcome === "hired"
          ? "已雇佣"
          : "已请求，等待服务端状态刷新";
    if (outcome === "hired") hireCount += 1;
    if (!amuletBlocked) settledPlaceIds.add(Number(action.placeId));
    const recorded = {
      ...action,
      outcome,
      outcomeText,
      amuletBlocked,
      laborUid: afterPlace.laborUid ?? null,
      laborEndTime: afterPlace.laborEndTime ?? null,
      hireFailCnt: afterPlace.hireFailCnt ?? null,
    };
    actions.push(recorded);
    status = summarizePearl(next);
    console.log(JSON.stringify({
      step: "pearlHireDone",
      cycle,
      iface: action.iface,
      source: "worldRecommend",
      placeId: action.placeId,
      dstUid: action.dstUid,
      outcome,
      outcomeText,
      amuletBlocked,
      hireAttemptCount,
      maxHireAttempts,
      laborUid: afterPlace.laborUid ?? null,
      laborEndTime: afterPlace.laborEndTime ?? null,
      dsName: hire.dsName,
      err: null,
    }));
  }

  return { syncValue: next, actionCount: actions.length, actions, receivedCount, hireCount, dailyFreeCount };
}
