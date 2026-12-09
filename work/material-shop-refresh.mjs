import { getGardenResourceStatus, ITEM_IDS } from "./garden-state.mjs";
import { formatDateTime, formatDuration } from "./status-format.mjs";
import { DEFAULT_MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO, HARD_MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO, toNumber, getExplicitYuanbaoCount, calculateMaterialShopRefreshCost, getRefreshWindowStatus, parseTimeMs, safeLoadMaterialShopConfig } from "./material-shop-config.mjs";

export function getMaterialShopMidnightRefreshPlan(sync, options = {}) {
  const enabled = options.enabled === true;
  const config = safeLoadMaterialShopConfig(options);
  const shopState = sync?.shopCultivate || {};
  const manualRefreshCount = Math.max(0, Math.floor(toNumber(shopState.mrCount, 0)));
  const freeRefreshTimes = Math.max(0, Math.floor(toNumber(config.freeRefreshTimes, 0)));
  const remainingFreeRefreshTimes = Math.max(0, freeRefreshTimes - manualRefreshCount);
  const nextRefreshCostYuanbao = calculateMaterialShopRefreshCost(manualRefreshCount);
  const maxCostYuanbaoRaw = toNumber(
    options.maxCostYuanbao,
    DEFAULT_MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO,
  );
  const maxCostYuanbao = Number.isFinite(maxCostYuanbaoRaw) && maxCostYuanbaoRaw >= 0
    ? Math.min(maxCostYuanbaoRaw, HARD_MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO)
    : DEFAULT_MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO;
  const yuanbaoCount = getGardenResourceStatus(sync).yuanbao.count;
  const window = getRefreshWindowStatus(options);
  const refreshKind = remainingFreeRefreshTimes > 0 ? "free" : "paid";

  let reason = "ready";
  if (!enabled) reason = "disabled";
  else if (!sync?.shopCultivate) reason = "shop-state-missing";
  else if (!window.valid) reason = "invalid-window";
  else if (!window.withinWindow) reason = "outside-window";
  else if (nextRefreshCostYuanbao > maxCostYuanbao) reason = "refresh-cost-limit-reached";
  else if (nextRefreshCostYuanbao > 0 && yuanbaoCount < nextRefreshCostYuanbao) reason = "yuanbao-insufficient";

  return {
    enabled,
    shouldRefresh: reason === "ready",
    reason,
    refreshKind,
    manualRefreshCount,
    freeRefreshTimes,
    remainingFreeRefreshTimes,
    nextRefreshCostYuanbao,
    maxCostYuanbao,
    yuanbaoCount,
    ...window,
  };
}

export function verifyMaterialShopRefreshOutcome({
  beforeSync,
  afterSync,
  refreshValue,
  enterValue,
  expectedCostYuanbao,
} = {}) {
  const beforeManualRefreshCount = Math.max(
    0,
    Math.floor(toNumber(beforeSync?.shopCultivate?.mrCount, 0)),
  );
  const afterManualRefreshCount = Math.max(
    0,
    Math.floor(toNumber(afterSync?.shopCultivate?.mrCount, 0)),
  );
  const beforeYuanbao = getGardenResourceStatus(beforeSync).yuanbao.count;
  const afterYuanbao = getGardenResourceStatus(afterSync).yuanbao.count;
  const expectedCost = Math.max(0, toNumber(expectedCostYuanbao, 0));
  const explicitAfterYuanbao = getExplicitYuanbaoCount(enterValue)
    ?? getExplicitYuanbaoCount(refreshValue);
  const actualSpentYuanbao = beforeYuanbao - afterYuanbao;
  const base = {
    confirmed: false,
    reason: null,
    beforeManualRefreshCount,
    afterManualRefreshCount,
    beforeYuanbao,
    afterYuanbao,
    actualSpentYuanbao,
    charged: actualSpentYuanbao > 0,
  };

  if (afterManualRefreshCount !== beforeManualRefreshCount + 1) {
    return { ...base, reason: "manual-refresh-count-not-confirmed" };
  }
  if (expectedCost > 0 && explicitAfterYuanbao == null) {
    return { ...base, reason: "paid-balance-not-confirmed" };
  }
  if (actualSpentYuanbao < 0) {
    return { ...base, reason: "yuanbao-delta-invalid" };
  }
  if (actualSpentYuanbao !== 0 && actualSpentYuanbao !== expectedCost) {
    return { ...base, reason: "yuanbao-cost-mismatch" };
  }
  return {
    ...base,
    confirmed: true,
    reason: actualSpentYuanbao > 0
      ? "paid-refresh-confirmed"
      : expectedCost > 0
        ? "extra-free-refresh-confirmed"
        : "free-refresh-confirmed",
  };
}

// ⚠️ EXPERIMENTAL（2026-12-08，B8 结论待实机确认）：**不要把本函数接到 dryrun 的刷新判定上。**
//
// 假设与风险：客户端 gs.shopCultivate.refresh 不带参数、回调只重拉列表（无"保留/追加"逻辑），
// 而 bRecord（已购计数）不随刷新重置、bLimit 是每轮限购 —— 若服务端刷新后不按行重置 bRecord，
// 那么刷新 = **丢弃整篮未买商品**（不可逆）。旧实现「非金币行没买完就不刷新」是保守保护。
// 在确认刷新语义（是否会丢弃未买商品）之前，dryrun 保持旧判定；本函数仅供实验/分析使用。
//
// 现状补充：当前线上 c_shop_cultivate 63 行全部是金币（priceItemId=11），bLimit 1~2，
// 非金币行几乎不出现 ⇒ 即使按本函数放宽，现实收益也接近 0，不值得承担不可逆风险。
//
// 语义：只看"金币行是否买完"，本篮里的非金币行不参与判定（它们不会被买）。
// 注意：调用方仍需自行 AND "本批购买没有失败"（dryrun 里的 failedCount 检查）。
export function getMaterialShopRefreshGate(status = {}) {
  const goldRowsRemaining = Math.max(0, toNumber(status?.buyableCount, 0));
  const nonGoldRowsRemaining = Math.max(0, toNumber(status?.blockedCurrencyCount, 0));
  return {
    safeForRefresh: goldRowsRemaining === 0,
    reason: goldRowsRemaining === 0 ? "gold-rows-cleared" : "gold-material-remaining",
    goldRowsRemaining,
    nonGoldRowsRemaining,
  };
}

export function getRefreshStatus(shopState = {}, config = {}, nowMs = Date.now()) {
  const lastRefreshMs = parseTimeMs(shopState.larTime);
  const intervalMs = toNumber(config.autoRefreshSeconds, 0) * 1000;
  const nextRefreshMs = lastRefreshMs && intervalMs ? lastRefreshMs + intervalMs : 0;
  const remainingMs = nextRefreshMs ? Math.max(0, nextRefreshMs - nowMs) : null;
  const manualRefreshCount = Math.max(0, Math.floor(toNumber(shopState.mrCount, 0)));
  const freeRefreshTimes = Math.max(0, Math.floor(toNumber(config.freeRefreshTimes, 0)));
  return {
    lastRefreshTime: shopState.larTime || null,
    lastRefreshTimeText: formatDateTime(shopState.larTime),
    nextRefreshAtMs: nextRefreshMs || null,
    nextRefreshAt: nextRefreshMs ? new Date(nextRefreshMs).toISOString() : null,
    nextRefreshText: nextRefreshMs ? formatDateTime(nextRefreshMs) : "-",
    remainingMs,
    remainingText: remainingMs == null ? "-" : formatDuration(remainingMs),
    manualRefreshCount,
    freeRefreshTimes,
    remainingFreeRefreshTimes: Math.max(0, freeRefreshTimes - manualRefreshCount),
    nextRefreshCostYuanbao: calculateMaterialShopRefreshCost(manualRefreshCount),
  };
}
