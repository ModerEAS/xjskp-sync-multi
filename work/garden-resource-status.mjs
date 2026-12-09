// 花园资源状态：把同步包折算成「土地 / 水滴 / 双倍金币 / 账号资料」四类状态。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（P1 底座拆分第 3 步），**逻辑零改动**。
// 为什么单独成模块：这 6 个对外函数只做「同步包只读投影」，被浇水/种植/水车/订单/材料商店共用；
//   连同它必需的 7 个水滴权威内部辅助一起搬，避免和业务域互相 import。
// 依赖：./garden-state.mjs（纯只读投影）、./garden-action-time.mjs（时钟换算）、./garden-item-utils.mjs（toFiniteNumber）。

import {
  getDoubleGoldStatus as getBaseDoubleGoldStatus,
  getState as getBaseState,
  getWaterDropStatus as getBaseWaterDropStatus,
} from "./garden-state.mjs";
import { resolveGardenNowMs } from "./garden-action-time.mjs";
import { toFiniteNumber } from "./garden-item-utils.mjs";

// 以下声明逐字搬自 work/inspect-garden-dryrun.mjs（仅补 export 关键字，逻辑零改动）。
export const WATER_DROP_AUTHORITY_FIELD = "__xjskpWaterDropAuthority";

export function getState(syncValue, timeInput) {
  return getBaseState(syncValue, resolveGardenNowMs(syncValue, timeInput));
}

export function getWaterDropStatus(syncValue, timeInput) {
  return getBaseWaterDropStatus(syncValue, resolveGardenNowMs(syncValue, timeInput));
}

export function getDoubleGoldStatus(syncValue, timeInput) {
  return getBaseDoubleGoldStatus(syncValue, resolveGardenNowMs(syncValue, timeInput));
}

export function getAccountUserData(syncValue) {
  return syncValue?.$usrTot?.data
    || syncValue?.$usrTot?.usr
    || syncValue?.usrTot?.data
    || syncValue?.usrTot?.usr
    || syncValue?.usr
    || {};
}

export function normalizeWaterDropAuthority(authority = {}) {
  const trust = authority.trust === "authoritative"
    ? "authoritative"
    : authority.trust === "unknown"
      ? "unknown"
      : "partial";
  const serverWaterDropCount = authority.serverWaterDropCount == null
    ? null
    : Math.max(0, Math.floor(Number(authority.serverWaterDropCount) || 0));
  return {
    trust,
    serverWaterDropCount: trust === "authoritative" ? serverWaterDropCount : null,
    serverWaterDropReason: authority.serverWaterDropReason || (
      trust === "authoritative" ? "authoritative-water-drop" : trust === "unknown" ? "missing-authoritative-water-drop" : "partial-or-merged-water-drop"
    ),
    sourcePath: authority.sourcePath || null,
    label: authority.label || null,
    atMs: authority.atMs || Date.now(),
  };
}

export function getWaterDropAuthority(syncValue) {
  return normalizeWaterDropAuthority(syncValue?.[WATER_DROP_AUTHORITY_FIELD] || { trust: "partial" });
}

export function isRawServerWaterDropSourcePath(sourcePath) {
  return /^(lazySync|usrLandRefresh|gsLogin|gsReconnectLogin|waterwheelReceive|freeWaterReceive)\./.test(String(sourcePath || ""));
}

export function isClientComputedServerBaselineSourcePath(sourcePath) {
  const normalized = String(sourcePath || "");
  return normalized.includes("$usrTot.")
    && /\b(bag|itemMap)\[7\]/.test(normalized)
    && /\bitemExt(Map)?\[7\]/.test(normalized);
}

export function isActionableWaterDropAuthority(authority) {
  const normalized = normalizeWaterDropAuthority(authority || { trust: "partial" });
  if (normalized.trust !== "authoritative") return false;
  if (normalized.serverWaterDropCount == null) return false;
  const reason = String(normalized.serverWaterDropReason || "");
  if (reason === "action-sync-authoritative-snapshot") return false;
  if (reason === "client-computed-server-baseline") {
    return isClientComputedServerBaselineSourcePath(normalized.sourcePath);
  }
  return isRawServerWaterDropSourcePath(normalized.sourcePath);
}

export function isActionablePlantWaterRefill(plantWaterRefill) {
  return isActionableWaterDropAuthority({
    trust: plantWaterRefill?.waterDropTrust,
    serverWaterDropCount: plantWaterRefill?.serverWaterDropCount,
    serverWaterDropReason: plantWaterRefill?.serverWaterDropReason,
    sourcePath: plantWaterRefill?.serverWaterDropSourcePath,
    label: plantWaterRefill?.waterDropAuthorityLabel,
  });
}

export function getAuthoritativeWaterDropCount(plantWaterRefill) {
  if (!isActionablePlantWaterRefill(plantWaterRefill)) return null;
  const count = Number(plantWaterRefill.serverWaterDropCount);
  return Number.isFinite(count) ? count : null;
}

export function buildWaterDecision(plantWaterRefill, extra = {}) {
  const authoritativeWaterDropCount = getAuthoritativeWaterDropCount(plantWaterRefill);
  const refillNeeded = Boolean(
    plantWaterRefill?.needsPlanting
    && authoritativeWaterDropCount != null
    && authoritativeWaterDropCount < Number(plantWaterRefill.threshold),
  );
  return {
    ...(plantWaterRefill || {}),
    refillNeeded,
    canReceiveWater: refillNeeded && !extra.blockedReason,
    blockedReason: extra.blockedReason || null,
    blockedReasonText: extra.blockedReasonText || null,
    trusted: plantWaterRefill?.waterDropTrust === "authoritative" && !extra.blockedReason,
  };
}
