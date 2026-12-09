import { toNumber } from "./garden-state-shared.mjs";
import { getBag } from "./garden-state-items.mjs";

function firstPositiveNumber(values) {
  for (const value of values) {
    const n = Number(value);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 0;
}

function getPalaceOrderFlowerId(row) {
  const direct = firstPositiveNumber([
    row?.flowerId,
    row?.flwId,
    row?.flowerID,
    row?.flower_id,
  ]);
  if (direct) return direct;

  const itemId = firstPositiveNumber([row?.itemId, row?.iid]);
  return itemId >= 23000 && itemId < 24000 ? itemId : 0;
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

function isFinishedFlag(value) {
  return value === true || value === 1 || value === "1" || value === "true";
}

function isFinishedPalaceOrder(row) {
  return isFinishedFlag(row?.isFinish)
    || isFinishedFlag(row?.finished)
    || isFinishedFlag(row?.finish)
    || isFinishedFlag(row?.isFinished);
}

function collectPalaceOrderRows(sync) {
  const roots = [
    sync?.orderPalaceTot?.orderPalace,
    sync?.orderPalaceTot?.orderPalace?.orderMap,
    sync?.orderPalace,
    sync?.orderPalace?.orderMap,
  ];
  const rows = [];
  const seen = new Set();

  function addRow(row) {
    if (!row || typeof row !== "object" || seen.has(row)) return;
    if (!getPalaceOrderFlowerId(row) || !getPalaceOrderNeed(row)) return;
    seen.add(row);
    rows.push(row);
  }

  function visitContainer(container) {
    if (!container || typeof container !== "object") return;
    if (Array.isArray(container)) {
      for (const item of container) addRow(item);
      return;
    }

    addRow(container);
    for (const key of ["orderMap", "map", "orderList", "orders", "list"]) {
      const child = container[key];
      if (!child || child === container) continue;
      visitContainer(child);
    }

    for (const value of Object.values(container)) {
      if (!value || typeof value !== "object") continue;
      if (Array.isArray(value)) {
        visitContainer(value);
      } else {
        addRow(value);
      }
    }
  }

  for (const root of roots) visitContainer(root);
  return rows;
}

export function getPalaceOrderFlowerNeeds(sync) {
  const bag = getBag(sync);
  const needsByFlowerId = new Map();
  for (const row of collectPalaceOrderRows(sync)) {
    if (isFinishedPalaceOrder(row)) continue;
    const flowerId = getPalaceOrderFlowerId(row);
    const need = getPalaceOrderNeed(row);
    if (!flowerId || !need) continue;
    const current = needsByFlowerId.get(flowerId) || 0;
    needsByFlowerId.set(flowerId, current + need);
  }

  const out = new Map();
  for (const [flowerId, need] of needsByFlowerId.entries()) {
    const have = toNumber(bag[flowerId] ?? bag[String(flowerId)]);
    const missing = Math.max(0, need - have);
    if (missing > 0) out.set(flowerId, { need, have, missing });
  }
  return out;
}

