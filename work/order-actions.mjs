// work/order-actions.mjs — 订单自动提交动作生成（视频单/特殊单/普通居民单/顾客单）
// 由 work/order-state.mjs 按功能拆分而来（纯搬迁，逻辑与文案未改）。

import { ORDER_CUSTOMER_IFACES, ORDER_FLOWER_IFACES, ORDER_VIDEO_MAX_PER_CYCLE_DEFAULT, RESIDENT_BOARD_SPECIAL_ORDER_STOP_COUNTS, RESIDENT_BOARD_TEAM_TRIGGER_COUNTS, SPECIAL_ORDER_DEFS } from "./order-constants.mjs";

// 视频单同样推进居民订单板总数，所以每轮可领数量必须受 49/99 停止点余量约束，
// 否则每轮 3 张视频单可能在板数 48/98 时一轮跨过停止点。
// 注意：视频单不受居民订单板 200 单日目标限制（那是交花单的封顶，视频单奖励要照常领完）。
function resolveVideoOrderAllowedCount(orderStatus, maxCount) {
  const residentBoard = orderStatus?.residentBoard;
  if (!residentBoard) return maxCount;
  if (residentBoard.pauseSpecialOrders === true) return 0;
  let allowedCount = maxCount;
  const boardCount = residentBoard.completedCount != null
    ? Number(residentBoard.completedCount)
    : null;
  if (Number.isSafeInteger(boardCount) && boardCount >= 0) {
    const stopCounts = (Array.isArray(residentBoard.stopCounts) && residentBoard.stopCounts.length
      ? residentBoard.stopCounts
      : RESIDENT_BOARD_SPECIAL_ORDER_STOP_COUNTS)
      .map((count) => Number(count))
      .filter((count) => Number.isSafeInteger(count) && count >= 0)
      .sort((left, right) => left - right);
    const nextStopCount = stopCounts.find((count) => count >= boardCount);
    // teamOrderReady 表示团队单能力已就绪、本轮本来就要跨过 49/99，不在这里限流。
    if (nextStopCount != null && residentBoard.teamOrderReady !== true) {
      let headroom = Math.max(0, nextStopCount - boardCount);
      // 49/99 的跨点提交由外层 cap 和 teamOrderTriggerDecision 逐动作授权；
      // 这里给授权决策保留 1 张候选，避免视频单永远无法参与已授权的跨点动作。
      if (residentBoard.teamOrderTriggerDecisionReady === true) {
        headroom = Math.max(1, headroom);
      }
      allowedCount = Math.min(allowedCount, headroom);
    }
  }
  return allowedCount;
}

export function getAutoSubmitVideoOrderActions(orderStatus, options = {}) {
  // 视频单是独立的领取动作，默认跟随自动处理开启；显式传 false 才关闭。
  if (options.autoSubmitEnabled === false || options.videoAutoSubmitEnabled === false) return [];
  const excludeKinds = new Set(options.excludeKinds || []);
  // 服务端会立刻补新视频单且 gs.usr.share 关闭了接口间隔限制，默认每轮可领多单；
  // 同一个 shareId 的每日次数上限（c_share.limit=5）由服务端把关。
  const maxCount = Number.isSafeInteger(options.videoMaxCount) && options.videoMaxCount > 0
    ? options.videoMaxCount
    : ORDER_VIDEO_MAX_PER_CYCLE_DEFAULT;
  const allowedCount = resolveVideoOrderAllowedCount(orderStatus, maxCount);
  if (allowedCount <= 0) return [];
  const actions = [];
  const push = (status, kind) => {
    if (!status || status.videoClaimable !== true) return;
    if (excludeKinds.has(kind)) return;
    const shareId = Number(status.videoShareId);
    if (!Number.isInteger(shareId) || shareId <= 0) return;
    // 客户端 _tap_btn_ad：普通居民单带 id=boxId，丝绸/建材订单不带参数。
    const ext = kind === "ordinary"
      ? { opType: 1, id: Number(status.boxId) }
      : { opType: 1 };
    actions.push({
      kind,
      kindText: `${status.kindText || kind}（视频）`,
      iface: ORDER_FLOWER_IFACES.shareReward,
      args: { shareId, ext },
      reason: "video-claimable",
      isVideoAction: true,
      videoShareId: shareId,
      videoRwd: status.videoRwd || {},
      boxId: status.boxId ?? null,
    });
  };
  push(orderStatus?.satin, "satin");
  push(orderStatus?.decorate, "decorate");
  for (const order of orderStatus?.ordinary?.orders || []) push(order, "ordinary");
  return actions.slice(0, allowedCount);
}

export function getAutoSubmitOrderActions(orderStatus, options = {}) {
  const excludeKinds = new Set(options.excludeKinds || []);
  const videoActions = getAutoSubmitVideoOrderActions(orderStatus, options);
  // 每日居民订单目标只限制交花单（普通/丝绸/建材）；视频单不占 200 单额度，
  // 用户口径是“可以提交，但所有的奖励都要领完”，所以日目标已满时视频单照常领取。
  if (orderStatus?.residentBoard?.dailyTarget?.reached === true) {
    const completedCount = orderStatus?.residentBoard?.completedCount;
    const baseCount = completedCount != null ? Number(completedCount) : null;
    const knownBaseCount = Number.isSafeInteger(baseCount) && baseCount >= 0 ? baseCount : null;
    return videoActions.map((action, index) => ({
      ...action,
      residentBoardTotalBefore: knownBaseCount == null ? null : knownBaseCount + index,
      residentBoardTotalAfter: knownBaseCount == null ? null : knownBaseCount + index + 1,
    }));
  }
  const teamOrderReady =
    orderStatus?.residentBoard?.teamOrderReady === true;
  const teamOrderTriggerDecisionReady =
    orderStatus?.residentBoard?.teamOrderTriggerDecisionReady === true;
  const readyActions = ["satin", "decorate"]
    .filter((kind) => !excludeKinds.has(kind))
    .map((kind) => {
      const status = orderStatus?.[kind];
      const def = SPECIAL_ORDER_DEFS[kind];
      if (!status?.canFinish || status.isVideo || !def?.iface) return null;
      return {
        kind,
        iface: def.iface,
        reason: "ready-non-video",
      };
    })
    .filter(Boolean);
  const ordinaryActions = getAutoSubmitOrdinaryResidentOrderActions(
    orderStatus,
    options.mainTaskStatus,
    options,
  );

  const residentBoardCount = orderStatus?.residentBoard?.completedCount;
  const currentCount = typeof residentBoardCount === "number"
    ? residentBoardCount
    : typeof residentBoardCount === "string" && residentBoardCount.trim() !== ""
      ? Number(residentBoardCount)
      : null;
  if (currentCount == null || !Number.isFinite(currentCount)) {
    // 居民板计数未知只影响需要计数的动作（49/99 停点余量、里程碑、板数推进轨迹），
    // 视频单不依赖本机计数（每轮上限 + 服务端 c_share.limit 把关）。
    // 旧逻辑直接 return [] 会把三类视频单（元宝 2~4 / 绸缎 1~5 / 建材 3~5，各 5 单/日）一起丢掉。
    // 轨迹字段按「日目标已满」分支的既有口径落 null，绝不伪造 0。
    return videoActions.map((action) => ({
      ...action,
      residentBoardTotalBefore: null,
      residentBoardTotalAfter: null,
    }));
  }

  if (!Number.isSafeInteger(currentCount) || currentCount < 0) return [];
  const nextTriggerCount = RESIDENT_BOARD_TEAM_TRIGGER_COUNTS.find((count) => currentCount < count);
  if (nextTriggerCount == null) {
    return [
      ...videoActions,
      ...readyActions.map((action, index) => ({
      ...action,
      residentBoardTotalBefore: currentCount + index,
      residentBoardTotalAfter: currentCount + index + 1,
      residentBoardNextTeamTriggerCount: null,
      teamTriggerAvoided: false,
      })),
      ...ordinaryActions,
    ];
  }

  const allowedCount = Math.max(0, nextTriggerCount - currentCount - 1);
  const candidateActions = [...videoActions, ...readyActions, ...ordinaryActions];
  if (
    allowedCount === 0
    && nextTriggerCount === currentCount + 1
    && (teamOrderTriggerDecisionReady || teamOrderReady)
    && typeof options.teamOrderCapability?.evaluateTrigger === "function"
  ) {
    for (const action of candidateActions) {
      let decision;
      try {
        decision = options.teamOrderCapability.evaluateTrigger(action);
      } catch (error) {
        decision = {
          blocked: true,
          forceTriggerProtectionEnabled: true,
          reason: "team-trigger-evaluation-failed",
          message: error?.message || String(error),
        };
      }
      if (decision?.blocked === false) {
        return [{
          ...action,
          residentBoardTotalBefore: currentCount,
          residentBoardTotalAfter: nextTriggerCount,
          residentBoardNextTeamTriggerCount: nextTriggerCount,
          teamTriggerAvoided: false,
          teamTriggerDecision: decision,
        }];
      }
    }
    return [];
  }
  if (teamOrderReady) {
    return [
      ...videoActions,
      ...readyActions.map((action, index) => ({
        ...action,
        residentBoardTotalBefore: currentCount + index,
        residentBoardTotalAfter: currentCount + index + 1,
        residentBoardNextTeamTriggerCount: nextTriggerCount,
        teamTriggerAvoided: false,
      })),
      ...ordinaryActions,
    ];
  }
  const cappedActions = candidateActions.slice(0, allowedCount);
  const teamTriggerAvoided = candidateActions.length > cappedActions.length;
  return cappedActions.map((action, index) => ({
    ...action,
    residentBoardTotalBefore: currentCount + index,
    residentBoardTotalAfter: currentCount + index + 1,
    residentBoardNextTeamTriggerCount: nextTriggerCount,
    teamTriggerAvoided,
  }));
}

export function getAutoSubmitOrdinaryResidentOrderActions(orderStatus, _mainTaskStatus, options = {}) {
  const autoSubmitEnabled = options.autoSubmitEnabled === true
    || options.ordinaryAutoSubmitEnabled === true;
  if (!autoSubmitEnabled) return [];
  if (orderStatus?.residentBoard?.dailyTarget?.reached === true) return [];
  // 旧规则要求绸缎/装饰的每日上限（120/120）都打满才做居民单。这两类订单会不断刷新，
  // 实际跑起来居民单可能一整天都被压住（前端只看到“顾客处理”，居民单 0 单、元宝不涨）。
  // 现在不再独占：本轮仍由 getAutoSubmitOrderActions 把特殊单排在前面，居民单跟随提交，
  // 库存不足或视频单由 canFinish/isVideo 各自过滤。

  const readyOrders = (orderStatus?.ordinary?.orders || [])
    .filter((order) => order.canFinish && !order.isVideo && order.boxId);
  return readyOrders.map((order) => ({
    kind: "ordinary",
    kindText: "普通居民订单",
    iface: ORDER_FLOWER_IFACES.finishOrder,
    args: { boxId: order.boxId },
    reason: "ordinary-resident-order-ready-non-video",
    boxId: order.boxId,
  }));
}

export function getAutoSubmitCustomerOrderActions(customerStatus, options = {}) {
  const selection = customerStatus?.flowerCurrencySelection;
  if (!selection) return [];
  if (selection.status === "release-disabled" || selection.status === "unknown" || selection.status === "no-orders") {
    return [];
  }
  const standardRejectAllowed = selection.status === "ready";
  const rejectActions = (customerStatus?.orders || [])
    .filter((order) => {
      if (order.status === "waiting-art-sync") return false;
      if (!order.flowerCurrencyRewardKnown) return false;
      const priorityReject = standardRejectAllowed && order.customerOrderPriorityReject === true;
      const standardReject = standardRejectAllowed
        && order.flowerCurrencyDecision === "not-selected-reward";
      return priorityReject || standardReject;
    })
    .map((order) => {
      const priorityReject = standardRejectAllowed && order.customerOrderPriorityReject === true;
      const action = {
        kind: "customer",
        npcId: order.npcId,
        artId: order.artId,
        reason: priorityReject
          ? `customer-order-confirmed-${order.customerOrderPriorityRejectReason}`
          : "customer-order-flower-currency-reward-not-selected",
        reasonText: order.actionText,
        finalizesOrder: true,
        steps: [
          {
            type: "rejectCustomerOrder",
            iface: ORDER_CUSTOMER_IFACES.rejectOrder,
            args: { npcId: order.npcId },
          },
        ],
      };
      if (priorityReject) {
        action.customerOrderPriorityReject = true;
        action.customerOrderPriorityRejectReason = order.customerOrderPriorityRejectReason;
      }
      return action;
    });
  if (selection.status !== "ready") return rejectActions;
  const eligibleNpcIds = new Set(
    Array.isArray(selection.eligibleNpcIds) && selection.eligibleNpcIds.length
      ? selection.eligibleNpcIds.map((npcId) => Number(npcId))
      : [selection.selectedNpcId].filter((npcId) => npcId != null).map((npcId) => Number(npcId)),
  );
  const selectedActions = (customerStatus?.orders || [])
    .filter((order) => (
      eligibleNpcIds.has(Number(order.npcId))
      && order.flowerCurrencyDecision === "selected-reward"
      && order.flowerCurrencyRewardKnown
      && order.canFinish
    ))
    .map((order) => {
      const steps = [];
      if (order.status === "make-art-ready") {
        return {
          kind: "customer",
          npcId: order.npcId,
          artId: order.artId,
          reason: "customer-flowers-ready-make-art",
          finalizesOrder: false,
          steps: [
            {
              type: "makeFlowerArt",
              iface: ORDER_CUSTOMER_IFACES.makeFlowerArt,
              args: {
                vaseId: order.vaseId,
                flowersIds: order.flowerIds,
                num: order.missingArt,
              },
            },
          ],
        };
      }
      steps.push({
        type: "finishCustomerOrder",
        iface: ORDER_CUSTOMER_IFACES.finishOrder,
        args: { npcId: order.npcId },
      });
      return {
        kind: "customer",
        npcId: order.npcId,
        artId: order.artId,
        reason: order.status === "make-art-ready"
          ? "customer-flowers-ready-make-art"
          : "customer-art-stock-ready",
        steps,
      };
    });
  return [...rejectActions, ...selectedActions];
}
