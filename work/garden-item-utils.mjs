// 花园物品工具：从服务端回包/错误里读出物品增减，以及本地影子账本读写。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（P1 底座拆分第 2 步），**逻辑零改动**。
// 为什么单独成模块：这 7 个（+3 个内部辅助）函数只做「物品数量」的纯计算与同步包影子写入，
//   不碰 ws、不碰设置、不发请求，被订单/花架/材料商店/种植四处共用。
// 依赖：仅 ./garden-state.mjs 的 ITEM_IDS 与 parseExperienceSettlementEvidence（同样是纯函数）。

import {
  getItemCount,
  ITEM_IDS,
  parseExperienceSettlementEvidence,
} from "./garden-state.mjs";

// 以下函数逐字搬自 work/inspect-garden-dryrun.mjs（仅补 export 关键字，逻辑零改动）。
export function extractResponseItemDelta(value, itemId) {
  if (Number(itemId) === ITEM_IDS.EXPERIENCE) {
    return parseExperienceSettlementEvidence(null, value).deduplicatedDelta;
  }
  const key = String(itemId);
  const sumMaps = (maps) => {
    let found = false;
    let total = 0;
    for (const map of maps) {
      if (!map || typeof map !== "object" || !Object.hasOwn(map, key)) continue;
      const delta = Number(map[key]);
      if (!Number.isFinite(delta)) continue;
      found = true;
      total += delta;
    }
    return found ? total : null;
  };
  const usrTot = value?.$usrTot || {};
  const oiDelta = sumMaps([
    usrTot.oi?.bi,
    usrTot.oi?.bo,
    value?.oi?.bi,
    value?.oi?.bo,
  ]);
  if (oiDelta != null) return oiDelta;

  const itemAddChg = usrTot.itemAddChg || value?.itemAddChg || {};
  const directDelta = sumMaps([itemAddChg.itemMap]);
  if (directDelta != null) return directDelta;
  return sumMaps(
    (itemAddChg.itemAddRcdList || []).map((record) => record?.itemMap),
  );
}

export function getStructuredRequestError(err) {
  if (err?.errMsg && typeof err.errMsg === "object") return err.errMsg;
  const message = err?.message || String(err || "");
  const start = message.indexOf("{");
  if (start < 0) return null;
  try {
    return JSON.parse(message.slice(start));
  } catch {
    return null;
  }
}

export function isItemShortageError(err, itemId) {
  const shortage = getItemShortageError(err);
  return shortage?.itemId === Number(itemId);
}

export function getItemShortageError(err) {
  const payload = getStructuredRequestError(err);
  const code = Number(payload?.code);
  const itemId = Number(payload?.param?.iid);
  if (code !== 301 || !Number.isFinite(itemId) || itemId <= 0) return null;
  return { code, itemId };
}

export function setLocalBagItemCount(syncValue, itemId, count) {
  if (!itemId) return syncValue;
  const out = { ...syncValue };
  const usrTot = { ...(out.$usrTot || {}) };
  const dataKey = usrTot.data ? "data" : usrTot.usr ? "usr" : "data";
  const data = { ...(usrTot[dataKey] || {}) };
  const bag = { ...(data.bag || data.itemMap || usrTot.bag || usrTot.itemMap || {}) };
  bag[itemId] = Math.max(0, Math.floor(Number(count) || 0));
  data.bag = bag;
  usrTot[dataKey] = data;
  out.$usrTot = usrTot;
  return out;
}

export function setLocalItemCount(sync, itemId, count) {
  const out = { ...sync };
  const usrTot = { ...(out.$usrTot || {}) };
  const dataKey = usrTot.data ? "data" : usrTot.usr ? "usr" : "data";
  const data = { ...(usrTot[dataKey] || {}) };
  const bag = { ...(data.bag || data.itemMap || usrTot.bag || usrTot.itemMap || {}) };
  bag[itemId] = Math.max(0, Math.floor(Number(count) || 0));
  data.bag = bag;
  usrTot[dataKey] = data;
  out.$usrTot = usrTot;
  return out;
}

export function parseJsonFromErrorMessage(message) {
  const text = String(message || "");
  const start = text.indexOf("{");
  if (start < 0) return null;
  try {
    return JSON.parse(text.slice(start));
  } catch {
    return null;
  }
}

export function parseItemShortageError(err) {
  const payload = err?.errMsg || parseJsonFromErrorMessage(err?.message);
  const code = Number(payload?.code ?? payload?.type);
  const itemId = Number(
    payload?.param?.iid
      ?? payload?.param?.itemId
      ?? payload?.iid
      ?? payload?.itemId,
  );
  if (code !== 301 || !Number.isFinite(itemId) || itemId <= 0) return null;
  return { code, itemId, payload };
}

export function parseCustomerOrderItemShortageError(err) {
  return parseItemShortageError(err);
}

export function toFiniteNumber(value, fallback = null) {
  if (value == null || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/** 回包里没体现、但本地应该补上的道具增量（例如花架制作/珍珠雇佣的本地影子账本）。 */
export function applyLocalItemDeltasForUnchanged(beforeSync, afterSync, deltas = []) {
  let out = afterSync;
  for (const { itemId, delta } of deltas) {
    const beforeCount = getItemCount(beforeSync, itemId);
    const afterCount = getItemCount(out, itemId);
    if (afterCount === beforeCount) {
      out = setLocalItemCount(out, itemId, beforeCount + delta);
    }
  }
  return out;
}

export function applyLocalItemDeltaPatchesForUnchanged(syncValue, patches = []) {
  let out = syncValue;
  let appliedPatchCount = 0;
  for (const patch of patches) {
    const beforePatch = out;
    out = applyLocalItemDeltasForUnchanged(patch.beforeSync, out, patch.deltas);
    if (out !== beforePatch) appliedPatchCount += 1;
  }
  return { syncValue: out, appliedPatchCount };
}
