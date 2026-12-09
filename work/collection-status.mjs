import { COLLECTION_RWD_IFACES, DEFAULT_COLLECTION_TYPES, STATE_PATHS, toNumber, isPlainObject, mapValue, describeCollectionItems, loadCollectionConfig } from "./collection-config.mjs";

/**
 * 开关默认关闭（待实机验证）：只有账号设置里显式 true 才开启（fail-closed）。
 * gs.collectRwd.recv 从未实机跑过——「一次 recv 只升一档」还是「一次发该线全部可领档」
 * 只有客户端/配置证据（§7.2 记的是 isCanRecv 逐档循环，但协议本身没写）。
 * 9905 实机验证通过后再改回 !== false 并配合独立迁移标记。
 */
export function resolveCollectionSettings(settings = {}) {
  return {
    claimCollectionTierReward: settings?.claimCollectionTierReward === true,
  };
}

export function pickLedger(sync) {
  for (const path of STATE_PATHS) {
    let cursor = sync;
    for (const key of path) {
      if (!isPlainObject(cursor)) {
        cursor = null;
        break;
      }
      cursor = cursor[key];
      if (cursor == null) break;
    }
    if (isPlainObject(cursor)) return { rwdMap: cursor, sourcePath: path.join(".") };
  }
  return { rwdMap: null, sourcePath: null };
}

/**
 * 读单条线的账本。已知的条件（缺一不可）：
 *   - rwdMap 存在且 rwdMap[type] 是对象
 *   - rwdMap[type].recvIds 是数组（客户端 `o.recvIds || []`，非数组说明结构不对）
 *   - rwdMap[type].exp 是有限数字（否则无法判断到没到档）
 * 其余一律 known=false => 调用方必须保守跳过（一个动作都不排）。
 */
export function getCollectionLedger(sync, type) {
  const ledger = pickLedger(sync);
  const unknown = { known: false, entry: null, sourcePath: ledger.sourcePath };
  if (!ledger.rwdMap) return unknown;
  const entry = mapValue(ledger.rwdMap, type);
  const exp = isPlainObject(entry) ? toNumber(entry.exp, null) : null;
  if (exp == null || !Array.isArray(entry.recvIds)) return unknown;
  const claimedTierIds = entry.recvIds
    .map((value) => toNumber(value, null))
    .filter((value) => value != null);
  return {
    known: true,
    entry,
    sourcePath: ledger.sourcePath,
    exp,
    lvl: toNumber(entry.lvl, null),
    claimedTierIds,
    claimedIds: new Set(claimedTierIds),
  };
}

// 复刻客户端红点逻辑 G.Red_album.checkRwd：exp > 0 && 账本 exp >= 档位 exp && 档位 id 不在 recvIds。
export function isTierClaimable(tier, ledger) {
  return ledger.known
    && tier.exp > 0
    && ledger.exp >= tier.exp
    && !ledger.claimedIds.has(tier.id);
}

export function readCooldownUntil(type, options, nowMs) {
  const actionKey = `${COLLECTION_RWD_IFACES.recv}:${type}`;
  let until = null;
  const direct = options.cooldownUntilMs;
  if (direct instanceof Map) until = toNumber(direct.get(type), null);
  else if (isPlainObject(direct)) until = toNumber(mapValue(direct, type), null);
  if (until == null && options.tracker?.cooldownUntil instanceof Map) {
    until = toNumber(options.tracker.cooldownUntil.get(actionKey), null);
  }
  return until != null && until > nowMs ? until : null;
}

export function toCollectionAction(type, tier) {
  return {
    kind: "collectionRwd",
    iface: COLLECTION_RWD_IFACES.recv,
    args: { type },
    key: `${COLLECTION_RWD_IFACES.recv}:${type}`,
    type,
    tierId: tier.id,
    tierLvl: tier.lvl,
    exp: tier.exp,
    items: tier.items,
    itemsText: describeCollectionItems(tier.items),
    reason: "collection-tier-unclaimed",
  };
}

export function buildTypeEntry(config, type, ledger, options, nowMs) {
  const tierDefs = config?.tierDefsByType?.get(type) || [];
  const claimableTiers = ledger.known ? tierDefs.filter((tier) => isTierClaimable(tier, ledger)) : [];
  const cooldownUntilMs = readCooldownUntil(type, options, nowMs);
  const blocked = cooldownUntilMs != null;
  return {
    type,
    known: ledger.known,
    exp: ledger.known ? ledger.exp : null,
    lvl: ledger.known ? ledger.lvl : null,
    claimedTierIds: ledger.known ? ledger.claimedTierIds : [],
    claimableTierIds: claimableTiers.map((tier) => tier.id),
    claimableTiers,
    tierCount: tierDefs.length,
    cooldownUntilMs,
    cooldownRemainingMs: blocked ? cooldownUntilMs - nowMs : 0,
    blocked,
    sourcePath: ledger.sourcePath,
    reason: !ledger.known ? "ledger-unknown" : blocked ? "type-cooling" : "ready",
  };
}

export function resolveCollectionTypes(config, options) {
  if (Array.isArray(options.types) && options.types.length) {
    return options.types.map((type) => toNumber(type, null)).filter((type) => type != null);
  }
  // 只处理本模块负责的三条线（11 花农 / 12 收藏 / 13 花艺创作）；
  // 14 初积跬步、15 品牌打卡是别的玩法，即使表里有行也不在这里碰。
  return DEFAULT_COLLECTION_TYPES.filter((type) => config?.tierDefsByType?.has(type));
}

/**
 * 纯函数：只看配置 + 同步包账本，给出每条线「到档但没领」的完整清单（不做上限截断）。
 * fail-closed 口径：三条线的账本必须**全部**已知；只要有一条线读不出来（rwdMap 缺该 type、
 * recvIds 不是数组、exp 不是数字），整轮 candidateCount 归零 —— 宁可不领，也不拿不完整的账本去猜。
 */
export function summarizeCollectionStatus(sync, options = {}) {
  const config = options.config || loadCollectionConfig(options.configPath);
  const settings = resolveCollectionSettings(options.settings);
  const nowMs = toNumber(options.nowMs, Date.now());
  const types = resolveCollectionTypes(config, options).map((type) => buildTypeEntry(
    config,
    type,
    getCollectionLedger(sync, type),
    options,
    nowMs,
  ));
  const ledgerKnown = types.every((entry) => entry.known);
  const candidates = !ledgerKnown ? [] : types.flatMap((entry) => (entry.blocked ? [] : entry.claimableTiers)
    .map((tier) => toCollectionAction(entry.type, tier)));
  const [status, statusText] = resolveStatusText(config, ledgerKnown, candidates.length);
  return {
    configAvailable: config.available,
    configSourcePath: config.sourcePath,
    settings,
    types,
    candidates,
    candidateCount: candidates.length,
    ledgerKnown,
    status,
    statusText,
  };
}

export function resolveStatusText(config, ledgerKnown, candidateCount) {
  if (!config.available) return ["unavailable", "缺少花艺达档配置"];
  if (!ledgerKnown) return ["unknown", "花艺达档账本未知，保守不领"];
  if (candidateCount) return ["ready", `可领 ${candidateCount} 档`];
  return ["idle", "暂无可领档位"];
}
