// work/order-flower-art.mjs — 花艺成品库存汇总（c_flowerArt + 背包）
// 由 work/order-state.mjs 按功能拆分而来（纯搬迁，逻辑与文案未改）。

import { getBag } from "./garden-state.mjs";
import { formatFlowerLabel, flowerName } from "./status-format.mjs";
import { formatItemLabel, getCultivateMap, itemName, normalizeCountPair, toNumber } from "./order-shared.mjs";
import { safeLoadFlowerArtConfig, safeLoadItemNameMap } from "./order-config.mjs";

function summarizeFlowerIdCounts(flowerIds = []) {
  const counts = new Map();
  for (const flowerIdRaw of flowerIds || []) {
    const flowerId = toNumber(flowerIdRaw, null);
    if (!flowerId) continue;
    counts.set(flowerId, (counts.get(flowerId) || 0) + 1);
  }
  return [...counts.entries()].map(([flowerId, need]) => ({ flowerId, need }));
}

function composeFlowerArtName({ artId, vaseId, itemNameMap = {}, vaseName = "", flowers = [] } = {}) {
  const rawArtName = itemName(artId, itemNameMap);
  const rawVaseName = vaseName || itemName(vaseId, itemNameMap);
  if (rawArtName && rawArtName !== rawVaseName && rawArtName !== `${rawVaseName}花艺品`) {
    return rawArtName;
  }

  const flowerPart = flowers
    .map((item) => item.need > 1 ? `${item.flowerName}x${item.need}` : item.flowerName)
    .filter(Boolean)
    .join(" + ");
  return flowerPart ? `${rawVaseName}：${flowerPart}` : rawArtName;
}

export function summarizeFlowerArtInventory(sync, options = {}) {
  const bag = options.bag || getBag(sync);
  const cultivateMap = options.cultivateMap || getCultivateMap(sync);
  const flowerArtConfig = safeLoadFlowerArtConfig(options);
  const itemNameMap = safeLoadItemNameMap(options);
  const nameMap = options.nameMap || {};

  return Object.values(flowerArtConfig.arts || {})
    .map((art) => {
      const artId = toNumber(art?.id, null);
      const artCount = artId ? toNumber(bag[artId] ?? bag[String(artId)]) : 0;
      if (!artId || artCount <= 0) return null;

      const sale = normalizeCountPair(art.sPrice);
      const vaseId = toNumber(art.vaseId, null);
      const flowers = summarizeFlowerIdCounts(art.flowerIds).map((item) => ({
        ...item,
        flowerName: flowerName(item.flowerId, nameMap),
        flowerLabel: formatFlowerLabel(item.flowerId, nameMap),
      }));
      const salePriceItemId = sale.itemId;
      const salePrice = sale.count;
      const vaseName = itemName(vaseId, itemNameMap);
      const artName = composeFlowerArtName({ artId, vaseId, itemNameMap, vaseName, flowers });

      return {
        artId,
        artName,
        artLabel: formatItemLabel(artId, itemNameMap),
        artCount,
        vaseId,
        vaseName,
        vaseLabel: formatItemLabel(vaseId, itemNameMap),
        vaseNeed: vaseId ? 1 : 0,
        vaseText: vaseId ? `${formatItemLabel(vaseId, itemNameMap)} x1` : "-",
        flowers,
        flowersText: flowers.length
          ? flowers.map((item) => `${item.flowerLabel} x${item.need}`).join("；")
          : "-",
        salePriceItemId,
        salePriceCurrencyName: itemName(salePriceItemId, itemNameMap),
        salePrice,
        salePriceText: salePriceItemId ? `${salePrice} ${itemName(salePriceItemId, itemNameMap)}` : "-",
        sourcePath: `flowerArtTot/c_flowerArt + $usrTot.data.bag[${artId}]`,
      };
    })
    .filter(Boolean)
    .sort((a, b) => (b.salePrice - a.salePrice) || (a.artId - b.artId));
}
