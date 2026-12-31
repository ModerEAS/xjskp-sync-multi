// work/resident-order.mjs — 普通居民订单状态汇总、补位标记与订单总状态聚合
// 由 work/order-state.mjs 按功能拆分而来（纯搬迁，逻辑与文案未改）。

import { getBag } from "./garden-state.mjs";
import { formatDateTime, formatDuration, formatFlowerLabel, flowerName } from "./status-format.mjs";
import { customerDoubleGoldGate, normalizeFlowerRequirement, parseTimeMs, toNumber, validateResidentOrderAuthority } from "./order-shared.mjs";
import { ORDINARY_ORDER_STAT_FIELD, ORDER_VIDEO_SHARE_IDS, RESIDENT_BOARD_COUNT_TYPE } from "./order-constants.mjs";
import { getSpecialOrderCompletionCounts } from "./resident-board.mjs";
import { summarizeSpecialOrder } from "./special-order.mjs";

export function markOrdinaryResidentOrderRefill(syncValue, boxId, options = {}) {
  if (!syncValue || typeof syncValue !== "object" || boxId == null) return syncValue;
  const normalizedBoxId = toNumber(boxId, null);
  if (normalizedBoxId == null) return syncValue;
  const nowMs = options.nowMs ?? Date.now();
  const cooldownSeconds = toNumber(options.cooldownSeconds, null);
  const refillAtMs = cooldownSeconds == null
    ? null
    : nowMs + Math.max(0, cooldownSeconds) * 1000;
  const marker = {
    boxId: normalizedBoxId,
    __refillPending: true,
    refillCooldownSeconds: cooldownSeconds,
    refillSource: "ordinary-resident-order-submitted",
    cTime: new Date(nowMs).toISOString(),
    cdTime: refillAtMs == null ? null : new Date(refillAtMs).toISOString(),
  };
  const markOrderFlower = (orderFlower) => {
    if (!orderFlower || typeof orderFlower !== "object") return orderFlower;
    const currentOrderMap = orderFlower.orderMap instanceof Map
      ? Object.fromEntries(orderFlower.orderMap)
      : orderFlower.orderMap || {};
    const existingOrder = currentOrderMap[normalizedBoxId] || {};
    return {
      ...orderFlower,
      orderMap: {
        ...currentOrderMap,
        // 保留原订单字段（npcId/flowers 等），只叠加补位标记，
        // 避免提交后把订单整体替换成纯标记导致本地数据丢失。
        [normalizedBoxId]: {
          ...(existingOrder && typeof existingOrder === "object" ? existingOrder : {}),
          ...marker,
        },
      },
    };
  };
  let out = syncValue;
  if (syncValue.orderFlowerTot?.orderFlower) {
    out = {
      ...out,
      orderFlowerTot: {
        ...out.orderFlowerTot,
        orderFlower: markOrderFlower(out.orderFlowerTot.orderFlower),
      },
    };
  }
  if (syncValue.orderFlower) {
    out = {
      ...out,
      orderFlower: markOrderFlower(out.orderFlower),
    };
  }
  return out;
}

function collectOrdinaryResidentOrders(orderMap) {
  if (!orderMap || typeof orderMap !== "object") return [];
  const entries = orderMap instanceof Map
    ? [...orderMap.entries()]
    : Array.isArray(orderMap)
      ? orderMap.map((order, index) => [index, order])
      : Object.entries(orderMap);

  return entries
    .map(([key, order]) => {
      if (!order || typeof order !== "object") return null;
      return {
        boxId: toNumber(order.boxId ?? order.box ?? order.id ?? key, null),
        sourceKey: key,
        order,
      };
    })
    .filter(Boolean)
    .sort((a, b) => (a.boxId ?? Number.MAX_SAFE_INTEGER) - (b.boxId ?? Number.MAX_SAFE_INTEGER));
}

function summarizeOrdinaryResidentOrder(entry, options = {}) {
  const nowMs = options.nowMs ?? Date.now();
  const nameMap = options.nameMap || {};
  const bag = options.bag || {};
  const order = entry.order || {};
  const authority = validateResidentOrderAuthority(order, { allowMissingFinishCnt: true });
  const cdMs = parseTimeMs(order.cdTime);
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
  const isVideo = toNumber(order.isVideo) !== 0;
  const videoShareId = isVideo ? ORDER_VIDEO_SHARE_IDS.ordinary : null;
  const refillPending = order.__refillPending === true;
  const refillCooldownActive = refillPending && remainingMs > 0;
  const hasEnoughItems = requirements.length > 0 && requirements.every((item) => item.enough);
  let status = "ready";
  let statusText = "可完成";
  let canFinish = Boolean(entry.boxId) && hasEnoughItems && !isVideo && remainingMs <= 0;
  // 视频单不下发 flowers，但仍然是有效订单：只要 boxId 存在且过了 cdTime，
  // 就能通过 gs.usr.share 领取 videoRwd。
  const videoClaimable = Boolean(isVideo && entry.boxId && remainingMs <= 0);

  if (refillCooldownActive) {
    // 提交后的冷却期（cdTime 未到）：等待服务端补位，禁止重复提交。
    status = "refill-cooldown";
    statusText = "等待服务端补位";
    canFinish = false;
  } else if (!entry.boxId || (!requirements.length && !isVideo)) {
    status = "invalid";
    statusText = "数据不完整";
    canFinish = false;
  } else if (remainingMs > 0) {
    status = "cooldown";
    statusText = "冷却中";
    canFinish = false;
  } else if (isVideo) {
    status = "video";
    statusText = "视频订单";
    canFinish = false;
  } else if (!hasEnoughItems) {
    status = "missing-items";
    statusText = "缺少材料";
    canFinish = false;
  } else if (options.doubleGoldGate?.ready !== true) {
    // r128：条件都够，但双倍金币未生效或余量不足；订单保留，等有效窗口再交。
    status = "waiting-double-gold";
    statusText = "等待双倍金币";
    canFinish = false;
  }
  // 冷却结束后（remainingMs <= 0）refillPending 标记失效：
  // 服务端未在该 boxId 补位时，该槽位恢复为按订单数据判断（空位/可交付），
  // 不再永久"等待服务端补位"阻塞。

  return {
    kind: "ordinary",
    kindText: "普通居民订单",
    exists: true,
    boxId: entry.boxId,
    sourceKey: entry.sourceKey,
    status,
    statusText,
    canFinish,
    isVideo,
    videoShareId,
    videoClaimable,
    stateKnown: authority.known,
    stateReason: authority.reason ?? null,
    refillPending,
    refillCooldownSeconds: order.refillCooldownSeconds ?? null,
    refillSource: order.refillSource ?? null,
    npcId: order.npcId ?? null,
    dialogId: order.dialogId ?? null,
    finishCnt: order.finishCnt ?? null,
    cdTime: order.cdTime ?? null,
    cdTimeText: formatDateTime(order.cdTime),
    remainingMs,
    remainingText: formatDuration(remainingMs),
    cTime: order.cTime ?? null,
    cTimeText: formatDateTime(order.cTime),
    requirements,
    videoRwd: order.videoRwd || {},
  };
}

function summarizeOrdinaryResidentOrders(orderMap, options = {}) {
  const orders = collectOrdinaryResidentOrders(orderMap)
    .map((entry) => summarizeOrdinaryResidentOrder(entry, options));
  const readyOrders = orders.filter((order) => order.canFinish && !order.isVideo);
  const completion = options.completion || {};
  return {
    kind: "ordinary",
    kindText: "普通居民订单",
    sourcePath: "orderFlowerTot.orderFlower.orderMap",
    exists: orders.length > 0,
    total: orders.length,
    readyCount: readyOrders.length,
    waitingDoubleGoldCount: orders.filter((order) => order.status === "waiting-double-gold").length,
    blockedCount: orders.length - readyOrders.length,
    completedCount: completion.completedCount ?? null,
    completedCountSource: completion.completedCountSource ?? "panel-missing",
    completedCountSourceText: completion.completedCountSourceText ?? "等待面板数据",
    homePopupCompletedCount: completion.homePopupCompletedCount ?? null,
    businessStatsCompletedCount: completion.businessStatsCompletedCount ?? null,
    countType: completion.countType ?? RESIDENT_BOARD_COUNT_TYPE,
    statField: completion.statField ?? ORDINARY_ORDER_STAT_FIELD,
    orders,
  };
}

export function summarizeOrderFlowerStatus(sync, options = {}) {
  const orderFlower = sync?.orderFlowerTot?.orderFlower || sync?.orderFlower || {};
  const bag = options.bag || getBag(sync);
  const nowMs = options.nowMs ?? Date.now();
  // r128：与顾客/宫廷复用同一闸门与 60s 阈值；只用于普通非视频居民订单，特殊单/视频单语义不变。
  const doubleGoldGate = customerDoubleGoldGate(sync, { ...options, nowMs });
  const shared = { ...options, bag, nowMs, doubleGoldGate };
  const completionCounts = getSpecialOrderCompletionCounts(sync, shared);

  return {
    sourcePath: "orderFlowerTot.orderFlower",
    doubleGoldGate,
    completionCounts,
    residentBoard: completionCounts.residentBoard,
    satin: summarizeSpecialOrder(orderFlower.orderSatin, "satin", {
      ...shared,
      completion: completionCounts.satin,
      residentBoard: completionCounts.residentBoard,
      stockRejection: sync?.$specialOrderStockRejections?.satin,
    }),
    decorate: summarizeSpecialOrder(orderFlower.orderDecorate, "decorate", {
      ...shared,
      completion: completionCounts.decorate,
      residentBoard: completionCounts.residentBoard,
      stockRejection: sync?.$specialOrderStockRejections?.decorate,
    }),
    ordinary: summarizeOrdinaryResidentOrders(orderFlower.orderMap, {
      ...shared,
      completion: completionCounts.ordinary,
    }),
  };
}
