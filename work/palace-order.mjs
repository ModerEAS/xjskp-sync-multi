// work/palace-order.mjs — 宫廷订单状态汇总、动作生成与灌花预留
// 由 work/order-state.mjs 按功能拆分而来（纯搬迁，逻辑与文案未改）。

import { getBag } from "./garden-state.mjs";
import { formatDateTime, formatFlowerLabel, flowerName } from "./status-format.mjs";
import { customerDoubleGoldGate, toNumber } from "./order-shared.mjs";
import { ORDER_PALACE_IFACES, ORDER_PALACE_KIND_TEXT, PALACE_DOUBLE_GOLD_MIN_REMAINING_MS } from "./order-constants.mjs";

function firstPositiveNumber(values) {
  for (const value of values) {
    const n = toNumber(value, null);
    if (n != null && n > 0) return n;
  }
  return null;
}

function getPalaceOrderFlowerId(row) {
  return firstPositiveNumber([
    row?.flowerId,
    row?.flwId,
    row?.itemId,
    row?.id,
  ]);
}

function getPalaceOrderNeed(row) {
  return firstPositiveNumber([
    row?.num,
    row?.need,
    row?.needNum,
    row?.flowerNum,
    row?.targetNum,
    row?.orderNum,
    row?.total,
  ]);
}

function isPalaceOrderFinished(row) {
  return row?.isFinish === true
    || row?.isFinish === 1
    || row?.isFinish === "1"
    || row?.isFinish === "true"
    || row?.finished === true
    || row?.finish === true
    || row?.isFinished === true;
}

function collectPalaceOrderEntries(sync) {
  const roots = [
    { value: sync?.orderPalaceTot?.orderPalace, sourcePath: "orderPalaceTot.orderPalace" },
    { value: sync?.orderPalaceTot?.orderPalace?.orderMap, sourcePath: "orderPalaceTot.orderPalace.orderMap" },
    { value: sync?.orderPalace, sourcePath: "orderPalace" },
    { value: sync?.orderPalace?.orderMap, sourcePath: "orderPalace.orderMap" },
  ];
  const entries = [];
  const seen = new Set();

  function addRow(row, sourcePath) {
    if (!row || typeof row !== "object" || seen.has(row)) return;
    if (!getPalaceOrderFlowerId(row) || !getPalaceOrderNeed(row)) return;
    seen.add(row);
    entries.push({ row, sourcePath });
  }

  function visitContainer(container, sourcePath) {
    if (!container || typeof container !== "object") return;
    if (Array.isArray(container)) {
      container.forEach((item, index) => addRow(item, `${sourcePath}[${index}]`));
      return;
    }

    addRow(container, sourcePath);
    for (const key of ["orderMap", "map", "orderList", "orders", "list"]) {
      const child = container[key];
      if (!child || child === container) continue;
      visitContainer(child, `${sourcePath}.${key}`);
    }

    for (const [key, value] of Object.entries(container)) {
      if (!value || typeof value !== "object") continue;
      if (Array.isArray(value)) {
        visitContainer(value, `${sourcePath}.${key}`);
      } else {
        addRow(value, `${sourcePath}.${key}`);
      }
    }
  }

  for (const root of roots) visitContainer(root.value, root.sourcePath);
  return entries;
}

export function summarizeOrderPalaceStatus(sync, options = {}) {
  const nowMs = options.nowMs ?? Date.now();
  const nameMap = options.nameMap || {};
  const bag = options.bag || getBag(sync);
  // r128：用户要求宫廷订单也只在双倍金币有效且剩余至少 1 分钟时提交，故默认强制。
  // 旧「凑齐花就交」仅在显式 options.ignoreDoubleGold:true 或调用方设 PALACE_ORDER_REQUIRE_DOUBLE_GOLD=0 时保留。
  const ignoreDoubleGold = options.ignoreDoubleGold === true;
  const doubleGoldGate = {
    ...customerDoubleGoldGate(sync, {
      ...options,
      nowMs,
      doubleGoldMinRemainingMs: PALACE_DOUBLE_GOLD_MIN_REMAINING_MS,
    }),
    enforced: !ignoreDoubleGold,
  };
  const entries = collectPalaceOrderEntries(sync);
  const unfinishedEntries = entries.filter((entry) => !isPalaceOrderFinished(entry.row));
  const entry = unfinishedEntries[0] || entries[0] || null;
  const base = {
    kind: "palace",
    kindText: ORDER_PALACE_KIND_TEXT,
    sourcePath: entry?.sourcePath || "orderPalaceTot.orderPalace",
    exists: Boolean(entry),
    total: entries.length,
    unfinishedCount: unfinishedEntries.length,
    doubleGoldGate,
  };

  if (!entry) {
    return {
      ...base,
      status: "missing-order",
      statusText: "暂无宫廷订单",
      actionText: "跳过：暂无宫廷订单",
      canFinish: false,
      flowerId: null,
      flowerName: "-",
      flowerLabel: "-",
      need: null,
      have: null,
      missing: null,
      cTime: null,
      cTimeText: "-",
    };
  }

  const row = entry.row;
  const flowerId = getPalaceOrderFlowerId(row);
  const need = getPalaceOrderNeed(row);
  const have = flowerId != null ? toNumber(bag[flowerId] ?? bag[String(flowerId)], 0) : null;
  const missing = need != null && have != null ? Math.max(0, need - have) : null;
  const finished = isPalaceOrderFinished(row);
  let status = "ready";
  let statusText = "可提交";
  let actionText = "会提交";
  let canFinish = true;

  if (!flowerId || !need) {
    status = "invalid";
    statusText = "数据不完整";
    actionText = "跳过：宫廷订单数据不完整";
    canFinish = false;
  } else if (finished) {
    status = "completed";
    statusText = "已完成";
    actionText = "跳过：宫廷订单已完成";
    canFinish = false;
  } else if (missing > 0) {
    status = "missing-flowers";
    statusText = "缺少花朵";
    actionText = "跳过：花朵库存不足";
    canFinish = false;
  } else if (!doubleGoldGate.ready && ignoreDoubleGold !== true) {
    status = "waiting-double-gold";
    statusText = "等待双倍金币";
    actionText = `跳过：${doubleGoldGate.reasonText}`;
    canFinish = false;
  } else if (ignoreDoubleGold === true && !doubleGoldGate.ready) {
    // 显式应急出口：仅在调用方明确 ignoreDoubleGold:true（或 env=0）时不等双倍金币。
    actionText = "会提交（不等双倍金币）";
  }

  return {
    ...base,
    status,
    statusText,
    actionText,
    canFinish,
    flowerId,
    flowerName: flowerName(flowerId, nameMap),
    flowerLabel: formatFlowerLabel(flowerId, nameMap),
    need,
    have,
    missing,
    finished,
    cTime: row?.cTime ?? null,
    cTimeText: formatDateTime(row?.cTime),
    raw: row,
  };
}

export function getAutoSubmitPalaceOrderActions(palaceStatus) {
  if (!palaceStatus?.canFinish) return [];
  return [
    {
      kind: "palace",
      iface: ORDER_PALACE_IFACES.finishOrder,
      args: {},
      reason: "double-gold-flower-stock-ready",
      flowerId: palaceStatus.flowerId,
      need: palaceStatus.need,
      have: palaceStatus.have,
    },
  ];
}

// 宫廷订单未完成期间，把它还缺的花从「可被其他订单消耗」的库存里扣掉，
// 保证别的订单不会把攒给宫廷的花先吃掉。
// 只保留「还差多少」，不整份冻结：库存超过宫廷需求的部分仍可自由使用。
export function getPalaceReservedFlowerBag(sync, bag = getBag(sync)) {
  const out = { ...bag };
  for (const entry of collectPalaceOrderEntries(sync)) {
    if (isPalaceOrderFinished(entry.row)) continue;
    const flowerId = getPalaceOrderFlowerId(entry.row);
    const need = getPalaceOrderNeed(entry.row);
    if (flowerId == null || need == null) continue;
    const have = toNumber(out[flowerId] ?? out[String(flowerId)], 0);
    const reserved = Math.min(have, need);
    const left = Math.max(0, have - reserved);
    out[flowerId] = left;
    out[String(flowerId)] = left;
  }
  return out;
}
