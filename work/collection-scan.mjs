// AUTO_ONLY=collection-scan：花艺三线达档奖励只读扫描（只用登录回包，不发任何业务请求）。
//
// 目标（task-233）：在不发领取请求的前提下，利用登录同步包里的 collectRwdTot.rwdMap 读
// type 11/12/13 的账本（lvl/exp/recvIds），算出已到档且未领的档位候选，并报告 14/15/16 键是否出现。
// 约束：
//   - 只读登录回包，不调用任何同步或领取请求（整个模式预算：仅登录 1 次，业务请求 0）。
//   - 只信任 collectRwdTot.rwdMap / $collectRwdTot.rwdMap；缺失或结构非法一律 known=false，
//     eligiblePendingCount/nextThresholdExp/missingExp 用 null 表示未知，绝不把缺失账本当成 0 可领。
//   - 14/15/16 只报告出现与否，不纳入可领判定；配置默认类型保持 11/12/13。
//   - 输出只含白名单标量与聚合数字，不含账号/昵称/uid/路径/原始账本或回包。
//   - 不写任何文件或 runtime 状态；本模块没有模块级可变状态。

import {
  DEFAULT_COLLECTION_TYPES,
  isPlainObject,
  loadCollectionConfig,
  mapValue,
} from "./collection-config.mjs";
import { getCollectionLedger, isTierClaimable } from "./collection-status.mjs";

export const COLLECTION_SCAN_AUTO_ONLY = "collection-scan";
export const COLLECTION_SCAN_EXTRA_TYPES = Object.freeze([14, 15, 16]);
export const COLLECTION_SCAN_MAX_ELIGIBLE_IDS = 256;

/** 只输出纯数字（安全整数）的 rwdMap key；其它 key 只计数不输出内容。 */
function numericRwdMapKeys(rwdMap) {
  const keys = [];
  let nonNumericKeyCount = 0;
  if (!isPlainObject(rwdMap)) return { keys, nonNumericKeyCount };
  for (const key of Object.keys(rwdMap)) {
    const number = Number(key);
    if (/^(0|[1-9]\d*)$/.test(key) && Number.isSafeInteger(number)) keys.push(number);
    else nonNumericKeyCount += 1;
  }
  keys.sort((left, right) => left - right);
  return { keys, nonNumericKeyCount };
}

function hasRwdMapKey(rwdMap, type) {
  if (!isPlainObject(rwdMap)) return false;
  return Object.hasOwn(rwdMap, type) || Object.hasOwn(rwdMap, String(type));
}

/** 只认 collectRwdTot / $collectRwdTot 根下的 rwdMap；裸顶层 rwdMap 不当作已读账本。 */
function readScanLedger(syncValue) {
  if (!isPlainObject(syncValue)) {
    return { syncValid: false, collectRwdTotPresent: false, rwdMap: null, ledgerSource: null };
  }
  const roots = [
    ["collectRwdTot", syncValue.collectRwdTot],
    ["$collectRwdTot", syncValue.$collectRwdTot],
  ];
  let collectRwdTotPresent = false;
  for (const [root, tot] of roots) {
    if (!isPlainObject(tot)) continue;
    collectRwdTotPresent = true;
    if (isPlainObject(tot.rwdMap)) {
      return {
        syncValid: true,
        collectRwdTotPresent: true,
        rwdMap: tot.rwdMap,
        ledgerSource: `${root}.rwdMap`,
      };
    }
  }
  return { syncValid: true, collectRwdTotPresent, rwdMap: null, ledgerSource: null };
}

/**
 * 纯函数：从登录同步包构建只读扫描摘要。
 * @param {unknown} syncValue
 * @param {{ config?: any, configPath?: string }} [options]
 */
export function buildCollectionScanReport(syncValue, options = {}) {
  const config = options.config !== undefined ? options.config : loadCollectionConfig(options.configPath);
  const reasons = [];
  const ledger = readScanLedger(syncValue);
  const { keys: rwdMapKeys, nonNumericKeyCount: rwdMapNonNumericKeyCount } = numericRwdMapKeys(ledger.rwdMap);
  const rwdMapPresent = Boolean(ledger.rwdMap);
  if (!ledger.syncValid) reasons.push("sync-invalid");
  if (ledger.syncValid && !ledger.collectRwdTotPresent) reasons.push("collect-rwd-tot-missing");
  if (ledger.syncValid && !rwdMapPresent) reasons.push("rwd-map-missing");
  const configAvailable = Boolean(config && config.available === true);
  if (!configAvailable) reasons.push("config-unavailable");
  const tierDefsByType = configAvailable && config.tierDefsByType instanceof Map
    ? config.tierDefsByType
    : null;
  // 只用已验证的 collectRwdTot.rwdMap 构造内部同步包，避免 getCollectionLedger 回退读到裸顶层 rwdMap。
  const isolatedSync = rwdMapPresent ? { collectRwdTot: { rwdMap: ledger.rwdMap } } : null;
  const types = [];
  for (const type of DEFAULT_COLLECTION_TYPES) {
    const ledgerInfo = isolatedSync ? getCollectionLedger(isolatedSync, type) : { known: false };
    const rawEntry = ledger.rwdMap ? mapValue(ledger.rwdMap, type) : null;
    if (!ledgerInfo.known && ledger.rwdMap) {
      reasons.push(rawEntry == null ? `ledger-missing:${type}` : `ledger-invalid:${type}`);
    }
    const tierDefs = tierDefsByType ? tierDefsByType.get(type) : null;
    const tierConfigAvailable = Array.isArray(tierDefs) && tierDefs.length > 0;
    if (ledgerInfo.known && configAvailable && !tierConfigAvailable) {
      reasons.push(`tiers-missing:${type}`);
    }
    const row = {
      type,
      known: Boolean(ledgerInfo.known),
      lvl: null,
      exp: null,
      recvIdsCount: null,
      claimedIdCount: null,
      tierConfigAvailable,
      eligiblePendingCount: null,
      eligiblePendingIds: [],
      eligiblePendingTruncated: false,
      nextThresholdExp: null,
      missingExp: null,
    };
    if (ledgerInfo.known) {
      row.lvl = Number.isFinite(ledgerInfo.lvl) ? ledgerInfo.lvl : null;
      row.exp = ledgerInfo.exp;
      row.recvIdsCount = ledgerInfo.entry.recvIds.length;
      row.claimedIdCount = ledgerInfo.claimedTierIds.length;
      if (tierConfigAvailable) {
        const eligibleIds = tierDefs
          .filter((tier) => isTierClaimable(tier, ledgerInfo))
          .map((tier) => tier.id)
          .filter((id) => Number.isFinite(id));
        row.eligiblePendingCount = eligibleIds.length;
        row.eligiblePendingIds = eligibleIds.slice(0, COLLECTION_SCAN_MAX_ELIGIBLE_IDS);
        row.eligiblePendingTruncated = eligibleIds.length > COLLECTION_SCAN_MAX_ELIGIBLE_IDS;
        const higherUnclaimed = tierDefs
          .filter((tier) => tier.exp > 0 && tier.exp > ledgerInfo.exp && !ledgerInfo.claimedIds.has(tier.id))
          .sort((left, right) => left.exp - right.exp);
        if (higherUnclaimed.length > 0) {
          row.nextThresholdExp = higherUnclaimed[0].exp;
          row.missingExp = higherUnclaimed[0].exp - ledgerInfo.exp;
        }
      }
    }
    types.push(row);
  }
  const knownTypeCount = types.filter((row) => row.known).length;
  const allTypesKnown = knownTypeCount === types.length;
  const eligibilityKnown = types.every((row) => typeof row.eligiblePendingCount === "number");
  const totalEligiblePendingCount = allTypesKnown && eligibilityKnown
    ? types.reduce((sum, row) => sum + row.eligiblePendingCount, 0)
    : null;
  return {
    step: "collectionOnlyScan",
    autoOnly: COLLECTION_SCAN_AUTO_ONLY,
    scanOnly: true,
    phase: rwdMapPresent ? "scan-observed" : "scan-blocked",
    reasons,
    syncValid: ledger.syncValid,
    collectRwdTotPresent: ledger.collectRwdTotPresent,
    rwdMapPresent,
    ledgerSource: ledger.ledgerSource,
    rwdMapKeys,
    rwdMapKeyCount: rwdMapKeys.length,
    rwdMapNonNumericKeyCount,
    type14Present: hasRwdMapKey(ledger.rwdMap, 14),
    type15Present: hasRwdMapKey(ledger.rwdMap, 15),
    type16Present: hasRwdMapKey(ledger.rwdMap, 16),
    configAvailable,
    configuredTypes: [...DEFAULT_COLLECTION_TYPES],
    knownTypeCount,
    allTypesKnown,
    totalEligiblePendingCount,
    types,
    loginRequestCount: 1,
    readonlySyncRequestCount: 0,
    businessRequestCount: 0,
    recvRequestCount: 0,
    requestAttempted: false,
  };
}

/** 扫描入口：只读登录回包，打印并返回白名单摘要；不发任何请求。 */
export function runCollectionOnlyScan({
  syncValue,
  config,
  configPath,
  log = (entry) => console.log(JSON.stringify(entry)),
} = {}) {
  const summary = buildCollectionScanReport(syncValue, { config, configPath });
  log(summary);
  return summary;
}
