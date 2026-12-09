// work/customer-order-reward.mjs — 顾客订单花坊币收益计算与放行列表选择
// 由 work/order-state.mjs 按功能拆分而来（纯搬迁，逻辑与文案未改）。

import { itemName, normalizeCountPair, toNumber } from "./order-shared.mjs";
import { CUSTOMER_ORDER_FLOWER_CURRENCY_REWARD_VALUES, DEFAULT_CUSTOMER_ORDER_FLOWER_CURRENCY_REWARD_RELEASE_MASK, DEFAULT_ITEM_NAMES, FLOWER_CURRENCY_ITEM_ID } from "./order-constants.mjs";

export function getCustomerOrderFlowerCurrencyReward(artConfig, orderQuantity, options = {}) {
  const itemId = toNumber(options.itemId ?? FLOWER_CURRENCY_ITEM_ID, FLOWER_CURRENCY_ITEM_ID);
  const quantity = toNumber(orderQuantity, null);
  const cPrice = artConfig?.cPrice;
  if (!Array.isArray(cPrice) || !Number.isFinite(quantity) || quantity <= 0) {
    return {
      itemId,
      itemName: options.itemName || DEFAULT_ITEM_NAMES[itemId] || `物品-${itemId}`,
      baseReward: null,
      quantity,
      reward: null,
      known: false,
      reason: "missing-cPrice-or-order-quantity",
      sourcePath: "c_flowerArt[artId].cPrice",
    };
  }

  const matches = cPrice
    .map(normalizeCountPair)
    .filter((pair) => pair.itemId === itemId);
  if (matches.length !== 1) {
    return {
      itemId,
      itemName: options.itemName || DEFAULT_ITEM_NAMES[itemId] || `物品-${itemId}`,
      baseReward: null,
      quantity,
      reward: null,
      known: false,
      reason: matches.length === 0
        ? "flower-currency-pair-missing"
        : "flower-currency-pair-ambiguous",
      sourcePath: "c_flowerArt[artId].cPrice",
    };
  }

  const baseReward = matches[0].count;
  if (!Number.isFinite(baseReward) || baseReward <= 0) {
    return {
      itemId,
      itemName: options.itemName || DEFAULT_ITEM_NAMES[itemId] || `物品-${itemId}`,
      baseReward: null,
      quantity,
      reward: null,
      known: false,
      reason: "flower-currency-amount-invalid",
      sourcePath: "c_flowerArt[artId].cPrice",
    };
  }

  return {
    itemId,
    itemName: options.itemName || DEFAULT_ITEM_NAMES[itemId] || `物品-${itemId}`,
    baseReward,
    quantity,
    reward: baseReward * quantity,
    known: true,
    reason: "official-cPrice-times-order-num",
    sourcePath: "c_flowerArt[artId].cPrice",
  };
}

export function normalizeCustomerOrderFlowerCurrencyRewardReleaseMask(
  value,
  fallback = DEFAULT_CUSTOMER_ORDER_FLOWER_CURRENCY_REWARD_RELEASE_MASK,
) {
  return typeof value === "number"
    && Number.isSafeInteger(value)
    && value >= 0
    && value <= 7
    ? value
    : fallback;
}

export function getCustomerOrderFlowerCurrencyRewardReleaseRewards(mask) {
  const normalizedMask = normalizeCustomerOrderFlowerCurrencyRewardReleaseMask(mask);
  return CUSTOMER_ORDER_FLOWER_CURRENCY_REWARD_VALUES.filter(
    (reward) => (normalizedMask & (1 << (reward - 1))) !== 0,
  );
}

function applyFlowerCurrencySelection(orders, options = {}) {
  const suppliedHistory = options.customerOrderFlowerCurrencyHistory;
  const history = suppliedHistory
    ? {
      available: suppliedHistory.available !== false,
      accountId: suppliedHistory.accountId ?? null,
      historicalMaxReward: toNumber(suppliedHistory.historicalMaxReward, null),
      sourceStatus: suppliedHistory.sourceStatus || "unknown",
      recordStatus: suppliedHistory.recordStatus || "unknown",
      historyPath: suppliedHistory.historyPath || null,
    }
    : options.requireCustomerOrderFlowerCurrencyHistory === true
      ? {
        available: false,
        accountId: null,
        historicalMaxReward: null,
        sourceStatus: "unavailable",
        recordStatus: "history-unavailable",
        historyPath: null,
      }
      : {
        available: true,
        accountId: null,
        historicalMaxReward: null,
        sourceStatus: "not-loaded",
        recordStatus: "not-loaded",
        historyPath: null,
      };
  const releaseMask = normalizeCustomerOrderFlowerCurrencyRewardReleaseMask(
    options.customerOrderFlowerCurrencyRewardReleaseMask,
  );
  const releaseRewards = getCustomerOrderFlowerCurrencyRewardReleaseRewards(releaseMask);
  const selection = {
    itemId: FLOWER_CURRENCY_ITEM_ID,
    itemName: itemName(FLOWER_CURRENCY_ITEM_ID, options.itemNameMap || {}),
    sourcePath: "c_item[1002].id + c_flowerArt[artId].cPrice * order.num",
    releaseMask,
    releaseRewards,
    releaseValues: [...CUSTOMER_ORDER_FLOWER_CURRENCY_REWARD_VALUES],
    historicalMaxReward: history.historicalMaxReward,
    historyAvailable: history.available,
    historyEnforced: false,
    historyUsedForDecision: false,
    historySourceStatus: history.sourceStatus,
    historyRecordStatus: history.recordStatus,
    historyAccountId: history.accountId,
    historyPath: history.historyPath,
    maxReward: null,
    highestRewardOrderCount: 0,
    unknownRewardOrderCount: 0,
    unknownRewardNpcIds: [],
    eligibleOrderCount: 0,
    eligibleNpcIds: [],
    priorityRejectNpcIds: [],
    priorityRejectSuppressedReason: null,
    selectedNpcId: null,
    status: orders.length ? "unknown" : "no-orders",
    reason: orders.length ? "flower-currency-selection-not-ready" : "no-customer-orders",
  };

  const setDecision = (order, decision, decisionText) => {
    order.flowerCurrencyDecision = decision;
    order.flowerCurrencyDecisionText = decisionText;
  };

  if (!orders.length) return selection;

  const unknownOrders = orders.filter((order) => (
    order.flowerCurrencyRewardKnown !== true
    || !Number.isFinite(Number(order.flowerCurrencyReward))
  ));
  // 收益未知只跳过「这一单」，不再整批放弃：实测 c_flowerArt 有 81 行 cOrder=1 却缺 1002 配对
  //（lvl 30 ×54、lvl 56~60 ×27），抽到任一未知单就让当天全部顾客订单停摆，会白丢收益。
  for (const order of unknownOrders) {
    setDecision(order, "fail-closed-unknown-reward", "跳过：花坊币收益未知，保持待处理");
    order.actionText = "跳过：花坊币收益未知，保持待处理";
    order.canFinish = false;
    order.canMakeArt = false;
  }
  selection.unknownRewardOrderCount = unknownOrders.length;
  selection.unknownRewardNpcIds = unknownOrders.map((order) => order.npcId);
  const knownOrders = unknownOrders.length
    ? orders.filter((order) => !unknownOrders.includes(order))
    : orders;
  if (!knownOrders.length) {
    // 整批都算不出收益时保持原有 fail-closed：一单都不提交。
    selection.status = "unknown";
    selection.reason = "flower-currency-reward-unknown";
    return selection;
  }

  const knownRewards = knownOrders.map((order) => Number(order.flowerCurrencyReward));
  selection.maxReward = Math.max(...knownRewards);
  selection.highestRewardOrderCount = knownRewards.filter(
    (reward) => reward === selection.maxReward,
  ).length;
  if (releaseMask === 0) {
    selection.status = "release-disabled";
    selection.reason = "customer-order-flower-currency-release-disabled";
    for (const order of knownOrders) {
      setDecision(order, "fail-closed-release-disabled", "跳过：顾客订单花坊币收益放行列表为空，保持待处理");
      order.actionText = "跳过：顾客订单花坊币收益放行列表为空，保持待处理";
      order.canFinish = false;
      order.canMakeArt = false;
    }
    return selection;
  }

  const selectedOrders = knownOrders.filter((order) => (
    releaseRewards.includes(Number(order.flowerCurrencyReward))
  ));
  const unselectedOrders = knownOrders.filter((order) => !selectedOrders.includes(order));
  const selectionDataUnknown = (order) => (
    ["invalid", "waiting-art-sync", "missing-recipe"].includes(order.status)
    || (order.status === "inactive-art" && order.artActivationKnown !== true)
  );
  const unselectedDataUnknownOrders = unselectedOrders.filter(selectionDataUnknown);
  const rejectableUnselectedOrders = unselectedOrders.filter(
    (order) => !selectionDataUnknown(order),
  );
  selection.status = "ready";
  selection.reason = "customer-order-flower-currency-release-list";
  selection.eligibleOrderCount = selectedOrders.length;
  selection.eligibleNpcIds = selectedOrders.map((order) => order.npcId);
  selection.selectedNpcId = selectedOrders[0]?.npcId ?? null;

  for (const order of selectedOrders) {
    setDecision(
      order,
      "selected-reward",
      `花坊币收益 ${order.flowerCurrencyReward} 在当前放行列表（${releaseRewards.join("、")}）中，按既有库存/制作规则处理`,
    );
  }
  for (const order of unselectedDataUnknownOrders) {
    setDecision(order, "fail-closed-order-data-unknown", "跳过：顾客订单数据或花艺配置不足，保持待处理");
    order.actionText = "跳过：顾客订单数据或花艺配置不足，保持待处理";
    order.canFinish = false;
    order.canMakeArt = false;
  }
  for (const order of rejectableUnselectedOrders) {
    order.flowerCurrencyOriginalStatus = order.status;
    order.flowerCurrencyOriginalStatusText = order.statusText;
    order.status = "temporary-out-of-stock";
    order.statusText = "暂时没货";
    order.actionText = `暂时没货：收益 ${order.flowerCurrencyReward} 未在当前放行列表（1/2/3）中，按官方按钮拒绝顾客订单`;
    order.canFinish = false;
    order.canMakeArt = false;
    setDecision(order, "not-selected-reward", "收益未在当前放行列表中，暂时没货：按官方按钮拒绝顾客订单");
  }

  const priorityOrders = selectedOrders.filter(
    (order) => order.customerOrderPriorityReject === true,
  );
  selection.priorityRejectNpcIds = priorityOrders.map((order) => order.npcId);
  for (const order of priorityOrders) {
    order.flowerCurrencyOriginalStatus = order.status;
    order.flowerCurrencyOriginalStatusText = order.statusText;
    order.status = "temporary-out-of-stock";
    order.statusText = "暂时没货";
    order.actionText = `暂时没货：${order.customerOrderPriorityRejectReasonText}，按官方按钮拒绝顾客订单`;
    order.canFinish = false;
    order.canMakeArt = false;
    setDecision(order, "temporary-out-of-stock", `${order.customerOrderPriorityRejectReasonText}，暂时没货：按官方按钮拒绝顾客订单`);
  }
  return selection;
}

// 跨模块/门面需要，但原文件未 export 的符号（补导出，语义不变）：
export {
  applyFlowerCurrencySelection,
};
