// work/special-order.mjs — 特殊订单（丝绸/建材）状态汇总与缺货驳回标记
// 由 work/order-state.mjs 按功能拆分而来（纯搬迁，逻辑与文案未改）。

import { getBag } from "./garden-state.mjs";
import { formatDateTime, formatDuration, formatFlowerLabel, flowerName } from "./status-format.mjs";
import { isEmptyObject, normalizeFlowerRequirement, toNumber, validateResidentOrderAuthority } from "./order-shared.mjs";
import { ORDER_VIDEO_SHARE_IDS, RESIDENT_BOARD_SPECIAL_ORDER_STOP_COUNTS, SPECIAL_ORDER_DAILY_LIMITS, SPECIAL_ORDER_DEFS } from "./order-constants.mjs";

function getSpecialOrder(sync, kind) {
  const orderFlower = sync?.orderFlowerTot?.orderFlower || sync?.orderFlower || {};
  if (kind === "satin") return orderFlower.orderSatin || null;
  if (kind === "decorate") return orderFlower.orderDecorate || null;
  return null;
}

function specialOrderFingerprint(order) {
  if (isEmptyObject(order)) return null;
  const requirements = (order.flowers || [])
    .map(normalizeFlowerRequirement)
    .filter((item) => item.itemId && item.need)
    .map((item) => [item.itemId, item.need])
    .sort((left, right) => left[0] - right[0] || left[1] - right[1]);
  return JSON.stringify({
    requirements,
    npcId: order.npcId ?? null,
    dialogId: order.dialogId ?? null,
    finishCnt: order.finishCnt ?? null,
    cTime: order.cTime ?? null,
  });
}

export function markSpecialOrderStockRejection(sync, kind, itemId, options = {}) {
  if (!sync || typeof sync !== "object" || !SPECIAL_ORDER_DEFS[kind]) return sync;
  const normalizedItemId = toNumber(itemId, null);
  if (normalizedItemId == null || normalizedItemId <= 0) return sync;
  const order = getSpecialOrder(sync, kind);
  const orderFingerprint = specialOrderFingerprint(order);
  if (!orderFingerprint) return sync;
  const requirement = (order.flowers || [])
    .map(normalizeFlowerRequirement)
    .find((item) => item.itemId === normalizedItemId);
  if (!requirement) return sync;
  const bag = getBag(sync);
  const observedHave = toNumber(bag[normalizedItemId] ?? bag[String(normalizedItemId)]);
  const nowMs = options.nowMs ?? Date.now();
  return {
    ...sync,
    $specialOrderStockRejections: {
      ...(sync.$specialOrderStockRejections || {}),
      [kind]: {
        code: toNumber(options.code, 301),
        itemId: normalizedItemId,
        need: requirement.need,
        observedHave,
        confirmedAt: new Date(nowMs).toISOString(),
        orderFingerprint,
      },
    },
  };
}

function resolveSpecialOrderStockRejection(order, requirements, rejection) {
  if (!rejection || rejection.orderFingerprint !== specialOrderFingerprint(order)) return null;
  const requirement = requirements.find((item) => item.itemId === Number(rejection.itemId));
  if (!requirement) return null;
  const observedHave = toNumber(rejection.observedHave, null);
  if (observedHave == null || requirement.have > observedHave) return null;
  return {
    code: toNumber(rejection.code, 301),
    itemId: requirement.itemId,
    need: requirement.need,
    observedHave,
    currentHave: requirement.have,
    confirmedAt: rejection.confirmedAt || null,
    exactHaveKnown: requirement.have < requirement.need,
    reason: "server-confirmed-out-of-stock",
  };
}

function summarizeSpecialOrder(order, kind, options = {}) {
  const nowMs = options.nowMs ?? Date.now();
  const nameMap = options.nameMap || {};
  const bag = options.bag || {};
  const completion = options.completion || {};
  const residentBoard = options.residentBoard || {};
  const dailyLimit = SPECIAL_ORDER_DAILY_LIMITS[kind] ?? null;
  const dailyLimitReached = dailyLimit != null
    && completion.completedCount != null
    && completion.completedCount >= dailyLimit;
  const residentBoardStop = Boolean(residentBoard.pauseSpecialOrders);

  if (isEmptyObject(order)) {
    return {
      kind,
      kindText: SPECIAL_ORDER_DEFS[kind]?.label || kind,
      exists: false,
      status: "missing",
      statusText: "未生成/未开启",
      canFinish: false,
      isVideo: false,
      videoShareId: null,
      videoClaimable: false,
      npcId: null,
      dialogId: null,
      finishCnt: null,
      dailyLimit,
      dailyLimitReached,
      completedCount: completion.completedCount ?? null,
      completedCountSource: completion.completedCountSource || "panel-missing",
      completedCountSourceText: completion.completedCountSourceText || "等待面板数据",
      homePopupCompletedCount: completion.homePopupCompletedCount ?? null,
      businessStatsCompletedCount: completion.businessStatsCompletedCount ?? null,
      userCount: completion.userCount || null,
      residentBoardTotalCount: residentBoard.completedCount ?? null,
      residentBoardPauseSpecialOrders: residentBoardStop,
      residentBoardStopCounts: residentBoard.stopCounts || RESIDENT_BOARD_SPECIAL_ORDER_STOP_COUNTS,
      cdTime: null,
      cdTimeText: "-",
      remainingMs: null,
      remainingText: "-",
      cTime: null,
      cTimeText: "-",
      requirements: [],
      videoRwd: {},
      serverConfirmedOutOfStock: false,
      stockRejection: null,
    };
  }

  const authority = validateResidentOrderAuthority(order);
  const cdMs = authority.cdTimeMs ?? 0;
  const remainingMs = cdMs > nowMs ? cdMs - nowMs : 0;
  const requirements = (order.flowers || [])
    .map(normalizeFlowerRequirement)
    .filter((item) => item.itemId && item.need)
    .map((item) => {
      const have = toNumber(bag[item.itemId] ?? bag[String(item.itemId)]);
      return {
        itemId: item.itemId,
        name: flowerName(item.itemId, nameMap),
        label: formatFlowerLabel(item.itemId, nameMap),
        need: item.need,
        have,
        missing: Math.max(0, item.need - have),
        enough: have >= item.need,
      };
    });
  const isVideo = authority.isVideo === 1;
  const videoShareId = isVideo ? (ORDER_VIDEO_SHARE_IDS[kind] ?? null) : null;
  // 视频单不交花，只需等 cdTime 结束即可通过 gs.usr.share 领取 videoRwd。
  const videoClaimable = Boolean(
    isVideo
    && authority.known
    && remainingMs <= 0
    && !dailyLimitReached
    && !residentBoardStop,
  );
  const hasEnoughItems = requirements.length > 0 && requirements.every((item) => item.enough);
  const stockRejection = resolveSpecialOrderStockRejection(
    order,
    requirements,
    options.stockRejection,
  );

  let status = "ready";
  let statusText = "可完成";
  let canFinish = authority.known && hasEnoughItems && !isVideo && remainingMs <= 0;

  if (!authority.known) {
    status = "invalid";
    statusText = "订单状态不完整";
    canFinish = false;
  } else if (isVideo) {
    status = "video";
    statusText = "视频订单";
    canFinish = false;
  } else if (dailyLimitReached) {
    status = "daily-limit";
    statusText = "已达上限";
    canFinish = false;
  } else if (residentBoardStop) {
    status = "resident-board-stop";
    statusText = "居民订单板停单";
    canFinish = false;
  } else if (remainingMs > 0) {
    status = "cooldown";
    statusText = "冷却中";
    canFinish = false;
  } else if (!hasEnoughItems) {
    status = "missing-items";
    statusText = "缺少材料";
    canFinish = false;
  } else if (stockRejection) {
    status = "server-confirmed-out-of-stock";
    statusText = "服务端确认缺货";
    canFinish = false;
  }

  return {
    kind,
    kindText: SPECIAL_ORDER_DEFS[kind]?.label || kind,
    exists: true,
    status,
    statusText,
    canFinish,
    isVideo,
    videoShareId,
    videoClaimable,
    npcId: order.npcId ?? null,
    dialogId: order.dialogId ?? null,
    finishCnt: order.finishCnt ?? null,
    stateKnown: authority.known,
    stateReason: authority.reason ?? null,
    dailyLimit,
    dailyLimitReached,
    completedCount: completion.completedCount ?? null,
    completedCountSource: completion.completedCountSource || "panel-missing",
    completedCountSourceText: completion.completedCountSourceText || "等待面板数据",
    homePopupCompletedCount: completion.homePopupCompletedCount ?? null,
    businessStatsCompletedCount: completion.businessStatsCompletedCount ?? null,
    userCount: completion.userCount || null,
    residentBoardTotalCount: residentBoard.completedCount ?? null,
    residentBoardPauseSpecialOrders: residentBoardStop,
    residentBoardStopCounts: residentBoard.stopCounts || RESIDENT_BOARD_SPECIAL_ORDER_STOP_COUNTS,
    cdTime: order.cdTime ?? null,
    cdTimeText: formatDateTime(order.cdTime),
    remainingMs,
    remainingText: formatDuration(remainingMs),
    cTime: order.cTime ?? null,
    cTimeText: formatDateTime(order.cTime),
    requirements,
    videoRwd: order.videoRwd || {},
    serverConfirmedOutOfStock: Boolean(stockRejection),
    stockRejection,
  };
}

export function isSpecialOrderActionable(order) {
  if (!order) return false;
  if (order.dailyLimitReached === true) return false;
  if (order.isVideo === true) return false;
  // 没拿到 canFinish 时按“可能还能做”保守处理，维持先做特殊订单的原优先级。
  return order.canFinish !== false;
}

export function hasActionableSpecialOrder(orderStatus) {
  return isSpecialOrderActionable(orderStatus?.satin)
    || isSpecialOrderActionable(orderStatus?.decorate);
}

// 跨模块/门面需要，但原文件未 export 的符号（补导出，语义不变）：
export {
  summarizeSpecialOrder,
};
