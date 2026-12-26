// 水滴权威（waterDrop authority）：判断「这个水滴数量能不能信」。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（第三步第 5 批），逻辑零改动。
// 为什么单独成模块：同步包里水滴字段有五六种来源（服务端快照 / 客户端推算 / 合并残留 / 领奖回包），
//   判定规则很长且相互耦合，和「怎么收水桶」分开才能单测。
// ⚠️ 不含模块级可变状态（见 progress.md 第 3 批）。

import { requestSync } from "./game-protocol-gateway.mjs";
import { setLocalBagItemCount } from "./garden-item-utils.mjs";
import {
  getWaterDropAuthority,
  getWaterDropStatus,
  isActionableWaterDropAuthority,
  isClientComputedServerBaselineSourcePath,
  normalizeWaterDropAuthority,
  WATER_DROP_AUTHORITY_FIELD,
} from "./garden-resource-status.mjs";
import { ITEM_IDS, mergeGameSync as mergeLandSync } from "./garden-state.mjs";

export function setWaterDropAuthority(syncValue, authority) {
  if (!syncValue || typeof syncValue !== "object") return syncValue;
  return {
    ...syncValue,
    [WATER_DROP_AUTHORITY_FIELD]: normalizeWaterDropAuthority(authority),
  };
}

export const LOCAL_WATER_DROP_CONSUMED_REASON = "local-water-drop-consumed-needs-server-refresh";

// 本地已收到浇水成功回包但不能从回包得到服务端水数：旧权威基线已失效，
// 本地推算出的自然恢复也不能冒充服务端快照。只能由后续真正的服务端 water 字段恢复。
export function markLocalWaterDropConsumed(syncValue, label = "local-water-drop-consumed") {
  return setWaterDropAuthority(syncValue, {
    trust: "unknown",
    serverWaterDropReason: LOCAL_WATER_DROP_CONSUMED_REASON,
    label,
  });
}

export function qualifyWaterDropSourcePath(sourcePath, prefix = "") {
  return prefix ? `${prefix}.${sourcePath}` : sourcePath;
}

export function extractAuthoritativeWaterDropFromSync(value, options = {}) {
  const waterItemId = ITEM_IDS.WATER_DROP;
  const usrTot = value?.$usrTot || {};
  const data = usrTot.data || {};
  const usr = usrTot.usr || {};
  const sourcePrefix = options.sourcePrefix || "";
  const reason = options.reason || "authoritative-water-drop";
  const candidates = [
    { map: data.bag, sourcePath: "$usrTot.data.bag[7]" },
    { map: data.itemMap, sourcePath: "$usrTot.data.itemMap[7]" },
    { map: usr.bag, sourcePath: "$usrTot.usr.bag[7]" },
    { map: usr.itemMap, sourcePath: "$usrTot.usr.itemMap[7]" },
    { map: usrTot.bag, sourcePath: "$usrTot.bag[7]" },
    { map: usrTot.itemMap, sourcePath: "$usrTot.itemMap[7]" },
    { map: usrTot.oi?.bd, sourcePath: "$usrTot.oi.bd[7]" },
    { map: value?.oi?.bd, sourcePath: "oi.bd[7]" },
  ];

  for (const candidate of candidates) {
    const count = readOwnItemValue(candidate.map, waterItemId);
    if (count != null) {
      return {
        count: Math.max(0, Math.floor(count)),
        sourcePath: qualifyWaterDropSourcePath(candidate.sourcePath, sourcePrefix),
        reason,
      };
    }
  }

  return null;
}

export function extractWaterDropRestoreSourcePathFromSync(value, options = {}) {
  const waterItemId = ITEM_IDS.WATER_DROP;
  const usrTot = value?.$usrTot || {};
  const data = usrTot.data || {};
  const usr = usrTot.usr || {};
  const sourcePrefix = options.sourcePrefix || "";
  const candidates = [
    { map: data.itemExtMap, sourcePath: "$usrTot.data.itemExtMap[7]" },
    { map: data.itemExt, sourcePath: "$usrTot.data.itemExt[7]" },
    { map: usr.itemExtMap, sourcePath: "$usrTot.usr.itemExtMap[7]" },
    { map: usr.itemExt, sourcePath: "$usrTot.usr.itemExt[7]" },
    { map: usrTot.itemExtMap, sourcePath: "$usrTot.itemExtMap[7]" },
    { map: usrTot.itemExt, sourcePath: "$usrTot.itemExt[7]" },
  ];

  for (const candidate of candidates) {
    if (hasOwnItemValue(candidate.map, waterItemId)) {
      return qualifyWaterDropSourcePath(candidate.sourcePath, sourcePrefix);
    }
  }

  return null;
}

export function hasWaterDropDeltaFromSync(value) {
  const waterItemId = ITEM_IDS.WATER_DROP;
  const usrTot = value?.$usrTot || {};
  const candidates = [
    usrTot.itemAddChg?.itemMap,
    usrTot.itemAddChg?.items,
    usrTot.itemAddChg,
    usrTot.oi?.bi,
    usrTot.oi?.bo,
    value?.itemAddChg?.itemMap,
    value?.itemAddChg?.items,
    value?.itemAddChg,
    value?.oi?.bi,
    value?.oi?.bo,
  ];
  for (const record of usrTot.itemAddChg?.itemAddRcdList || []) {
    candidates.push(record?.itemMap);
  }
  return candidates.some((map) => hasOwnItemValue(map, waterItemId));
}

export function logWaterDropBaselineEvent(step, label, authority) {
  console.log(JSON.stringify({
    step,
    label,
    waterDropTrust: authority.trust,
    serverWaterDropCount: authority.serverWaterDropCount,
    serverWaterDropReason: authority.serverWaterDropReason,
    serverWaterDropSourcePath: authority.sourcePath,
  }));
}

export function invalidateWaterDropAuthorityAfterWaterSourceDelta(syncValue, updateValue, label) {
  const authoritative = extractServerSnapshotWaterDropFromSync(updateValue, {
    sourcePrefix: label,
    reason: "authoritative-water-drop",
  });
  if (authoritative) {
    const nextAuthority = normalizeWaterDropAuthority({
      trust: "authoritative",
      serverWaterDropCount: authoritative.count,
      serverWaterDropReason: authoritative.reason,
      sourcePath: authoritative.sourcePath,
      label,
    });
    logWaterDropBaselineEvent("waterDropBaselineEstablished", label, nextAuthority);
    return setWaterDropAuthority(syncValue, nextAuthority);
  }
  if (!hasWaterDropDeltaFromSync(updateValue)) return syncValue;
  return setWaterDropAuthority(syncValue, {
    trust: "unknown",
    serverWaterDropReason: "post-refill-water-delta-needs-server-refresh",
    label,
  });
}

export function joinWaterDropSnapshotSourcePath(baseSourcePath, restoreSourcePath) {
  return restoreSourcePath ? `${baseSourcePath} + ${restoreSourcePath}` : baseSourcePath;
}

export function extractServerSnapshotWaterDropFromSync(value, options = {}) {
  const authoritative = extractAuthoritativeWaterDropFromSync(value, options);
  if (!authoritative) return null;

  const snapshotValue = setLocalBagItemCount(value || {}, ITEM_IDS.WATER_DROP, authoritative.count);
  const waterDrop = getWaterDropStatus(snapshotValue);
  const restoreSourcePath = extractWaterDropRestoreSourcePathFromSync(snapshotValue, options);
  return {
    count: Math.max(0, Math.floor(Number(waterDrop.count) || 0)),
    baseCount: authoritative.count,
    sourcePath: joinWaterDropSnapshotSourcePath(authoritative.sourcePath, restoreSourcePath),
    restoreSourcePath,
    reason: authoritative.reason,
  };
}

export function extractClientComputedWaterDropBaselineFromSync(value, options = {}) {
  const restoreSourcePath = extractWaterDropRestoreSourcePathFromSync(value, options);
  if (!restoreSourcePath) return null;
  const sourcePrefix = options.sourcePrefix || "";
  const waterDrop = getWaterDropStatus(value);
  return {
    count: Math.max(0, Math.floor(Number(waterDrop.count) || 0)),
    baseCount: Math.max(0, Math.floor(Number(waterDrop.baseCount) || 0)),
    sourcePath: joinWaterDropSnapshotSourcePath(
      qualifyWaterDropSourcePath("$usrTot.data.bag[7]", sourcePrefix),
      restoreSourcePath,
    ),
    restoreSourcePath,
    reason: "client-computed-server-baseline",
  };
}

export function isFreshWaterwheelPostReceiveServerSnapshot(authority) {
  return isActionableWaterDropAuthority(authority)
    && String(authority?.serverWaterDropReason || "") === "authoritative-water-drop"
    && /^(lazySync|usrLandRefresh|waterwheelReceive|freeWaterReceive)\./.test(String(authority?.sourcePath || ""));
}

export function isUsablePostRefillWaterDropAuthority(authority) {
  return isFreshWaterwheelPostReceiveServerSnapshot(authority)
    || (
      isActionableWaterDropAuthority(authority)
      && String(authority?.serverWaterDropReason || "") === "client-computed-server-baseline"
    )
    || (
      isActionableWaterDropAuthority(authority)
      && String(authority?.serverWaterDropReason || "") === "merged-authoritative-snapshot"
      && /^(waterwheelReceive|freeWaterReceive)\./.test(String(authority?.sourcePath || ""))
    );
}

export function canRecoverMergedWaterDropAuthority(previousAuthority, mergedAuthoritative, options = {}) {
  if (options.allowMergedAuthoritativeSnapshotFromPrevious === false) return false;
  if (!isActionableWaterDropAuthority(previousAuthority)) return false;
  return Boolean(mergedAuthoritative?.restoreSourcePath);
}

export function isUntrustedPostRefillWaterDropReason(reason) {
  const normalized = String(reason || "");
  return normalized === "post-refill-water-delta-needs-server-refresh"
    || normalized === "missing-post-refill-server-water-drop-snapshot"
    || normalized === "waterwheel-water-sync-untrusted"
    || normalized === LOCAL_WATER_DROP_CONSUMED_REASON;
}

export function canPromoteMergedClientWaterDropBaseline(previousAuthority, mergedAuthoritative, options = {}) {
  if (options.allowMergedAuthoritativeSnapshotFromPrevious === false) return false;
  if (!mergedAuthoritative?.restoreSourcePath) return false;
  if (!isClientComputedServerBaselineSourcePath(mergedAuthoritative.sourcePath)) return false;
  const previousReason = String(previousAuthority?.serverWaterDropReason || "");
  if (isUntrustedPostRefillWaterDropReason(previousReason)) return false;
  return true;
}

export function mergeAuthoritativeWaterDropSync(syncValue, updateValue, label = "authoritativeWaterDropRefresh", options = {}) {
  const merged = updateValue ? mergeLandSync(syncValue, updateValue) : syncValue;
  const previousAuthority = getWaterDropAuthority(syncValue);
  const authoritative = extractServerSnapshotWaterDropFromSync(updateValue, {
    sourcePrefix: options.rawSourcePrefix || "lazySync",
    reason: "authoritative-water-drop",
  });
  if (!authoritative) {
    const hasWaterDropDelta = hasWaterDropDeltaFromSync(updateValue);
    const mergedAuthoritative = extractServerSnapshotWaterDropFromSync(merged, {
      sourcePrefix: options.mergedSourcePrefix || "merged",
      reason: "merged-authoritative-snapshot",
    }) || extractClientComputedWaterDropBaselineFromSync(merged, {
      sourcePrefix: options.mergedSourcePrefix || "merged",
    });
    const canRecoverPreviousAuthority = canRecoverMergedWaterDropAuthority(previousAuthority, mergedAuthoritative, options);
    const canPromoteClientBaseline = canPromoteMergedClientWaterDropBaseline(previousAuthority, mergedAuthoritative, options);
    if (!hasWaterDropDelta && mergedAuthoritative && (canRecoverPreviousAuthority || canPromoteClientBaseline)) {
      const nextAuthority = normalizeWaterDropAuthority({
        trust: "authoritative",
        serverWaterDropCount: mergedAuthoritative.count,
        serverWaterDropReason: previousAuthority.serverWaterDropReason === "client-computed-server-baseline" || mergedAuthoritative.reason === "client-computed-server-baseline" || canPromoteClientBaseline
          ? "client-computed-server-baseline"
          : mergedAuthoritative.reason,
        sourcePath: canRecoverPreviousAuthority && previousAuthority.sourcePath
          ? previousAuthority.sourcePath
          : mergedAuthoritative.sourcePath,
        label,
      });
      if (previousAuthority.trust !== "authoritative") {
        logWaterDropBaselineEvent("waterDropBaselineEstablished", label, nextAuthority);
      }
      return setWaterDropAuthority(merged, {
        ...nextAuthority,
      });
    }
    const previousReason = String(previousAuthority?.serverWaterDropReason || "");
    return setWaterDropAuthority(merged, {
      trust: "unknown",
      serverWaterDropReason: isUntrustedPostRefillWaterDropReason(previousReason)
        ? previousReason
        : "missing-authoritative-water-drop",
      label,
    });
  }

  const nextAuthority = normalizeWaterDropAuthority({
    trust: "authoritative",
    serverWaterDropCount: authoritative.count,
    serverWaterDropReason: authoritative.reason,
    sourcePath: authoritative.sourcePath,
    label,
  });
  if (previousAuthority.trust !== "authoritative") {
    logWaterDropBaselineEvent("waterDropBaselineEstablished", label, nextAuthority);
  }
  return setWaterDropAuthority(merged, {
    ...nextAuthority,
  });
}

export async function refreshAuthoritativeWaterDrop(ws, gsToken, syncValue, label = "authoritativeWaterDropRefresh", options = {}) {
  const beforeWaterDrop = getWaterDropStatus(syncValue);
  const lazy = await requestSync(ws, gsToken, "gs.usr.lazySync", {}, `${label} failed`);
  const next = mergeAuthoritativeWaterDropSync(syncValue, lazy.value, label, options);
  const afterWaterDrop = getWaterDropStatus(next);
  const authority = getWaterDropAuthority(next);
  if (options.log !== false) {
    console.log(JSON.stringify({
      step: label,
      iface: "gs.usr.lazySync",
      dsName: lazy.dsName,
      waterDropTrust: authority.trust,
      serverWaterDropCount: authority.serverWaterDropCount,
      serverWaterDropReason: authority.serverWaterDropReason,
      serverWaterDropSourcePath: authority.sourcePath,
      beforeLocalWaterDropCount: beforeWaterDrop.count,
      afterLocalWaterDropCount: afterWaterDrop.count,
      beforeWaterDropText: `${beforeWaterDrop.count}/${beforeWaterDrop.displayLimit}`,
      afterWaterDropText: `${afterWaterDrop.count}/${afterWaterDrop.displayLimit}`,
      err: null,
    }));
  }
  return next;
}

export function hasOwnItemValue(map, itemId) {
  if (!map || typeof map !== "object") return false;
  return Object.prototype.hasOwnProperty.call(map, itemId)
    || Object.prototype.hasOwnProperty.call(map, String(itemId));
}

export function readOwnItemValue(map, itemId) {
  if (!hasOwnItemValue(map, itemId)) return null;
  const raw = Object.prototype.hasOwnProperty.call(map, itemId) ? map[itemId] : map[String(itemId)];
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}
