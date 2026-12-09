export const FLOWER_RACK_TARGET_ART_GROUP_SIZE_DEFAULT = 12;

export const FLOWER_RACK_TARGET_ART_SELL_SECONDS_DEFAULT = 240;

export const FLOWER_RACK_TARGET_ART_AUTO_MIN_GROUPS = 3;

export const FLOWER_RACK_TARGET_ART_ORDER_DISCOUNT_RATE = 0.5;

export const FLOWER_RACK_TARGET_ART_SELL_GLD_RATE_DEFAULT = 0.45;

export const FLOWER_RACK_TARGET_ART_GOLD_ITEM_ID = 11;

export const FLOWER_RACK_TARGET_ART_ALTERNATIVE_LIMIT = 5;

export const MINUTES_PER_HOUR = 60;

export function toNumber(value, fallback = null) {
  if (value == null || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function toPositiveInt(value, fallback) {
  const n = toNumber(value, null);
  return n != null && n > 0 ? Math.floor(n) : fallback;
}

export function getBagFromSync(sync) {
  const usrTot = sync?.$usrTot || {};
  const usrData = usrTot.data || usrTot.usr || usrTot || {};
  return usrData.bag || usrData.itemMap || usrTot.bag || usrTot.itemMap || {};
}

export function normalizeFlowerRackInventory(inventory) {
  if (inventory == null) return {};
  if (inventory instanceof Map) return Object.fromEntries(inventory);
  if (typeof inventory === "object" && !Array.isArray(inventory)) return inventory;
  return {};
}

export function getFlowerRackInventoryCount(inventory, itemId) {
  const bag = normalizeFlowerRackInventory(inventory);
  return Math.max(0, toNumber(bag[itemId] ?? bag[String(itemId)], 0));
}

export function summarizeFlowerNeeds(flowerIds) {
  const counts = new Map();
  for (const idRaw of flowerIds || []) {
    const id = toNumber(idRaw, null);
    if (!id) continue;
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  return [...counts.entries()].map(([flowerId, need]) => ({ flowerId, need }));
}

export function getFlowerCostPerUnit(flowerLevelConfig, flowerId, sellGldRate) {
  const flower = flowerLevelConfig?.flowerById?.get?.(String(flowerId))
    || flowerLevelConfig?.flowerById?.get?.(flowerId)
    || null;
  const gld = toNumber(flower?.gld, null);
  if (gld == null || gld < 0) return null;
  // 客户端 _chgPrice = Math.ceil(c_flower.gld × $sellGld/1e4)
  return Math.ceil(gld * sellGldRate);
}

// 花材直售倍率优先级：显式 rate > 显式 $sellGld > 显式 flowerRackConfig(配置行) > 模块默认值。
// 显式值必须先于配置行，否则调用方传进来的倍率会被静态配置覆盖（写测试时踩过）。
export function getFlowerRackTargetArtSellGldRate(options = {}) {
  const configured = toNumber(options.sellGldRate, null);
  if (configured != null && configured >= 0) return configured;
  const sellGld = toNumber(options.sellGld, null);
  if (sellGld != null && sellGld >= 0) return sellGld / 10000;
  const rackConfigRate = toNumber(options.flowerRackConfig?.sellGldRate, null);
  if (rackConfigRate != null && rackConfigRate >= 0) return rackConfigRate;
  return FLOWER_RACK_TARGET_ART_SELL_GLD_RATE_DEFAULT;
}
