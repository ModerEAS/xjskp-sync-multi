// 特价订单 + 视频订单提交线：判定可提交动作、逐单提交、失败冷却、状态刷新。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（DI-4b 批），逻辑零改动。
// ⚠️ 本模块不含模块级可变状态：视频单失败冷却表由调用方通过 state 参数注入
//    （见 docs/specs/2026-12-09-dryrun-state-di/spec.md）。state 不给默认值，漏传当场 TypeError。
//    冷却表由 isVideoActionCoolingDown 读、由 autoSubmitSpecialOrders 写，两者都从同一份 state 取，
//    所以「同一槽位 5 分钟内不重试」的口径不受搬家影响。
//
// 原文件注释（原样保留）：
// 视频单失败冷却：服务端拒绝（如 orderFlower_tips1 频率限制、每日分享次数用尽）后
// 同一槽位/分享组合 5 分钟内不再重试，避免每轮刷失败日志，同时不影响其它动作。

import {
  isExperienceActionBlockedError,
  isExperienceGuardError,
  isSessionExpiredError,
  isWsRequestTimeoutError,
} from "./automation-errors.mjs";
import {
  requestResidentOrderAction,
  specialOrderAuthorityIdentity,
} from "./automation-order-authority.mjs";
import {
  getResidentOrderDailyTarget,
  getVideoOrderMaxPerCycle,
} from "./automation-settings-readers.mjs";
import { resolveResourceActionTime } from "./garden-action-time.mjs";
import { getItemShortageError } from "./garden-item-utils.mjs";
import {
  refreshSpecialOrderStockTruth,
  refreshSpecialOrdersWhenRequired,
} from "./garden-special-order-refresh.mjs";
import { mergeGameSync as mergeLandSync } from "./garden-state.mjs";
import { handleTeamOrderCheckpoint } from "./garden-team-order-runtime.mjs";
import {
  getAutoSubmitOrderActions,
  markSpecialOrderStockRejection,
  summarizeOrderFlowerStatus,
} from "./order-state.mjs";
import { logOrderStatusParsed } from "./order-status-log.mjs";
import { loadFlowerNameMap } from "./status-format.mjs";

const VIDEO_ORDER_FAILURE_COOLDOWN_MS = 5 * 60 * 1000;

export function videoOrderCooldownKey(action) {
  return `video:${action.videoShareId}:${action.boxId ?? action.kind}`;
}

export function isVideoActionCoolingDown(action, state, nowMs = Date.now()) {
  const { videoOrderFailureUntil } = state;
  if (!action?.isVideoAction) return false;
  const until = videoOrderFailureUntil.get(videoOrderCooldownKey(action));
  return Boolean(until && until > nowMs);
}

export async function autoSubmitSpecialOrders(
  ws,
  gsToken,
  syncValue,
  cycle = null,
  teamOrderRuntime = null,
  recordCycleError = null,
  options = {},
  state,
) {
  const { videoOrderFailureUntil } = state;
  // 视频单（isVideo）走 gs.usr.share，与交花单互不影响，用独立开关控制。
  // PC 端激励广告拉不起来，但服务端不校验 ext.token，可直接领取 videoRwd。
  const videoOrdersEnabled = process.env.AUTO_SUBMIT_VIDEO_ORDERS !== "0";
  const specialOrdersEnabled = process.env.AUTO_SUBMIT_SPECIAL_ORDERS !== "0";
  if (!specialOrdersEnabled && !videoOrdersEnabled) {
    console.log(JSON.stringify({ step: "specialOrderSubmitSkip", reason: "disabled" }));
    return { syncValue, submittedCount: 0, submittedActions: [], failedActions: [] };
  }

  const flowerNames = options.flowerNames || loadFlowerNameMap();
  let next = await refreshSpecialOrdersWhenRequired(
    ws,
    gsToken,
    syncValue,
    "specialOrderRefreshBeforeSubmit",
    options,
  );
  const actionTime = resolveResourceActionTime(next, options);
  const residentOrderDailyTarget = Number.isFinite(options.residentOrderDailyTarget)
    ? options.residentOrderDailyTarget
    : getResidentOrderDailyTarget();
  const orderTimeOptions = { nowMs: actionTime.nowMs, residentOrderDailyTarget };
  const teamOrderCapability = teamOrderRuntime?.capability(next) || {
    ready: false,
    teamOrderTriggerProtectionEnabled: true,
  };
  let orderStatus = logOrderStatusParsed(next, {
    cycle,
    mode: process.env.ACTION || "once",
    phase: "beforeSubmit",
    teamOrderCapability,
    flowerNames,
    ...orderTimeOptions,
  }, state);
  const actions = getAutoSubmitOrderActions(orderStatus, {
    teamOrderCapability,
    videoMaxCount: getVideoOrderMaxPerCycle(),
  }).filter((action) => (action.isVideoAction ? videoOrdersEnabled : specialOrdersEnabled))
    .filter((action) => !isVideoActionCoolingDown(action, state));
  console.log(JSON.stringify({
    step: "specialOrderSubmitPlan",
    cycle,
    rule: "submit only ready non-video/non-ad satin and decorate orders without advancing resident board total to 50/100",
    actions,
    skipped: ["satin", "decorate"]
      .filter((kind) => !actions.some((action) => action.kind === kind))
      .map((kind) => ({
        kind,
        status: orderStatus[kind]?.status,
        statusText: orderStatus[kind]?.statusText,
        completedCount: orderStatus[kind]?.completedCount,
        dailyLimit: orderStatus[kind]?.dailyLimit,
        dailyLimitReached: orderStatus[kind]?.dailyLimitReached,
        isVideo: orderStatus[kind]?.isVideo,
        canFinish: orderStatus[kind]?.canFinish,
      })),
  }, null, 2));

  const submittedActions = [];
  const failedActions = [];
  const attemptedKinds = new Set();
  const withSpecialOrderIdentity = (actions, status) => actions.map((action) => {
    if (action.isVideoAction) {
      // 视频单不交花，身份校验改用 videoOrderExpectation（订单仍是 isVideo + shareId 匹配）。
      return {
        ...action,
        specialOrderIdentity: null,
        videoOrderExpectation: {
          kind: action.kind,
          boxId: action.boxId ?? null,
          shareId: action.videoShareId,
          nowMs: orderTimeOptions.nowMs,
        },
      };
    }
    const order = status?.[action.kind];
    const identity = specialOrderAuthorityIdentity(order);
    if (!identity) {
      return { ...action, specialOrderIdentity: null };
    }
    return {
      ...action,
      specialOrderIdentity: identity,
      specialOrderExpectation: {
        kind: action.kind,
        iface: action.iface,
        identity,
        nowMs: orderTimeOptions.nowMs,
      },
    };
  });
  const actionQueue = [...actions];
  const currentActionPlan = (excludeKinds = []) => {
    const capability = teamOrderRuntime?.capability(next) || teamOrderCapability;
    const status = summarizeOrderFlowerStatus(next, {
      nameMap: flowerNames,
      teamOrderCapability: capability,
      ...orderTimeOptions,
    });
    return {
      capability,
      status,
      actions: withSpecialOrderIdentity(
        getAutoSubmitOrderActions(status, {
          teamOrderCapability: capability,
          excludeKinds,
          videoMaxCount: getVideoOrderMaxPerCycle(),
        }).filter((candidate) => (
          candidate.isVideoAction ? videoOrdersEnabled : specialOrdersEnabled
        )).filter((candidate) => !isVideoActionCoolingDown(candidate, state)),
        status,
      ),
    };
  };
  for (let index = 0; index < actionQueue.length; index++) {
    actionQueue[index] = withSpecialOrderIdentity([actionQueue[index]], orderStatus)[0];
  }
  for (let idx = 0; idx < actionQueue.length; idx++) {
    let action = actionQueue[idx];
    const preflight = currentActionPlan([...attemptedKinds]);
    const currentAction = preflight.actions.find(
      (candidate) => candidate.kind === action.kind
        && Boolean(candidate.isVideoAction) === Boolean(action.isVideoAction),
    );
    if (!currentAction) {
      teamOrderRuntime?.cancelTriggerReservation?.(
        action,
        "preflight-plan-changed",
      );
      console.log(JSON.stringify({
        step: "specialOrderSubmitSkip",
        cycle,
        kind: action.kind,
        reason: "preflight-plan-changed",
        teamOrderTriggerProtectionEnabled:
          preflight.capability.teamOrderTriggerProtectionEnabled !== false,
        teamOrderReady: preflight.status.residentBoard?.teamOrderReady === true,
      }));
      continue;
    }
    if (!action.isVideoAction) {
      if (!action.specialOrderIdentity || !currentAction.specialOrderIdentity) {
        teamOrderRuntime?.cancelTriggerReservation?.(
          action,
          "preflight-authority-unproven",
        );
        console.log(JSON.stringify({
          step: "specialOrderSubmitSkip",
          cycle,
          kind: action.kind,
          reason: "preflight-authority-unproven",
        }));
        continue;
      }
      if (currentAction.specialOrderIdentity !== action.specialOrderIdentity) {
        teamOrderRuntime?.cancelTriggerReservation?.(
          action,
          "preflight-task-identity-changed",
        );
        console.log(JSON.stringify({
          step: "specialOrderSubmitSkip",
          cycle,
          kind: action.kind,
          reason: "preflight-task-identity-changed",
        }));
        continue;
      }
    }
    action = currentAction;
    // 视频单不能把整个 kind 排除掉（普通单同 kind 还有交花动作），
    // 且每轮最多执行一次，不会重复提交。
    if (!action.isVideoAction) attemptedKinds.add(action.kind);
    let residentOrderRequestSucceeded = false;
    try {
      const rsp = await requestResidentOrderAction(
        ws,
        gsToken,
        action,
        `${action.kind} order submit failed`,
      );
      residentOrderRequestSucceeded = true;
      next = mergeLandSync(next, rsp.value);
      const checkpoint = await handleTeamOrderCheckpoint(ws, gsToken, next, {
        cycle,
        trigger: "special-order-submitted",
        sourceKind: action.kind,
        teamOrderRuntime,
        recordCycleError,
        flowerNames,
      });
      next = checkpoint.syncValue;
      submittedActions.push(action);
      if (action.isVideoAction) videoOrderFailureUntil.delete(videoOrderCooldownKey(action));
      console.log(JSON.stringify({
        step: "specialOrderSubmitted",
        cycle,
        kind: action.kind,
        iface: action.iface,
        dsName: rsp.dsName,
        err: null,
      }));
    } catch (err) {
      if (err?.code === "ACTION_AUTHORITY_REJECTED") {
        next = ws.getSyncValue?.() || next;
        teamOrderRuntime?.cancelTriggerReservation?.(
          action,
          err.authorityValidation?.reason || "final-authority-rejected",
        );
        console.log(JSON.stringify({
          step: "specialOrderSubmitSkip",
          cycle,
          kind: action.kind,
          reason: err.authorityValidation?.reason || "final-authority-rejected",
        }));
        continue;
      }
      if (!residentOrderRequestSucceeded) {
        teamOrderRuntime?.cancelTriggerReservation?.(
          action,
          "resident-order-request-failed",
        );
      }
      if (isSessionExpiredError(err) || isWsRequestTimeoutError(err) || isExperienceGuardError(err)) throw err;
      if (isExperienceActionBlockedError(err)) break;
      let failedAction = { ...action, error: err.message };
      const shortage = getItemShortageError(err);
      if (shortage) {
        const marked = markSpecialOrderStockRejection(
          next,
          action.kind,
          shortage.itemId,
          { code: shortage.code, ...orderTimeOptions },
        );
        if (marked !== next) {
          next = marked;
          const refreshed = await refreshSpecialOrderStockTruth(
            ws,
            gsToken,
            next,
            recordCycleError,
          );
          next = refreshed.syncValue;
          const rejectedStatus = summarizeOrderFlowerStatus(next, {
            nameMap: flowerNames,
            teamOrderCapability: teamOrderRuntime?.capability(next) || teamOrderCapability,
            ...orderTimeOptions,
          })[action.kind];
          failedAction = {
            ...failedAction,
            stockRejection: rejectedStatus?.stockRejection || {
              code: shortage.code,
              itemId: shortage.itemId,
            },
          };
          console.log(JSON.stringify({
            step: "specialOrderStockRejected",
            cycle,
            kind: action.kind,
            iface: action.iface,
            code: shortage.code,
            itemId: shortage.itemId,
            status: rejectedStatus?.status || null,
            statusText: rejectedStatus?.statusText || null,
            canFinish: rejectedStatus?.canFinish === true,
            stockRejection: rejectedStatus?.stockRejection || null,
            refreshError: refreshed.refreshError,
          }));
          orderStatus = logOrderStatusParsed(next, {
            cycle,
            mode: process.env.ACTION || "once",
            phase: "afterStockRejection",
            teamOrderCapability: teamOrderRuntime?.capability(next) || teamOrderCapability,
            flowerNames,
            ...orderTimeOptions,
          }, state);
        }
      }
      failedActions.push(failedAction);
      if (action.isVideoAction) {
        videoOrderFailureUntil.set(
          videoOrderCooldownKey(action),
          Date.now() + VIDEO_ORDER_FAILURE_COOLDOWN_MS,
        );
      }
      console.log(JSON.stringify({
        step: "specialOrderSubmitFailed",
        cycle,
        kind: action.kind,
        iface: action.iface,
        message: err.message,
        ...(action.isVideoAction
          ? { videoShareId: action.videoShareId, cooldownMs: VIDEO_ORDER_FAILURE_COOLDOWN_MS }
          : {}),
      }));
      if (!submittedActions.length) {
        const fallbackActions = currentActionPlan([...attemptedKinds]).actions
          .filter((candidate) => !actionQueue.slice(idx + 1).some((queued) => queued.kind === candidate.kind));
        if (fallbackActions.length) {
          actionQueue.push(fallbackActions[0]);
          console.log(JSON.stringify({
            step: "specialOrderSubmitFallbackPlan",
            cycle,
            failedKind: action.kind,
            fallbackKind: fallbackActions[0].kind,
            residentBoardTotalBefore: fallbackActions[0].residentBoardTotalBefore ?? null,
            residentBoardTotalAfter: fallbackActions[0].residentBoardTotalAfter ?? null,
            reason: "previous-special-order-failed-no-count-increase",
          }));
        }
      }
    }
  }

  if (submittedActions.length) {
    orderStatus = logOrderStatusParsed(next, {
      cycle,
      mode: process.env.ACTION || "once",
      phase: "afterSubmit",
      teamOrderCapability: teamOrderRuntime?.capability(next) || teamOrderCapability,
      flowerNames,
      ...orderTimeOptions,
    }, state);
  }

  return {
    syncValue: next,
    submittedCount: submittedActions.length,
    submittedActions,
    failedActions,
    orderStatus,
  };
}
