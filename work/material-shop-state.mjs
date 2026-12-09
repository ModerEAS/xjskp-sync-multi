import { getGardenResourceStatus, ITEM_IDS } from "./garden-state.mjs";
import { toNumber, getMapValue, itemName, normalizeCost, safeLoadMaterialShopConfig, safeLoadItemNameMap } from "./material-shop-config.mjs";
import { getMaterialShopRefreshGate, getRefreshStatus } from "./material-shop-refresh.mjs";
export { DEFAULT_MATERIAL_SHOP_REFRESH_WINDOW_START, DEFAULT_MATERIAL_SHOP_REFRESH_WINDOW_END, MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO_OPTIONS, DEFAULT_MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO, HARD_MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO, calculateMaterialShopRefreshCost, loadMaterialShopConfig } from "./material-shop-config.mjs";
export { getMaterialShopMidnightRefreshPlan, verifyMaterialShopRefreshOutcome, getMaterialShopRefreshGate } from "./material-shop-refresh.mjs";

export const MATERIAL_SHOP_IFACES = {
  enter: "gs.shopCultivate.enter",
  refresh: "gs.shopCultivate.refresh",
  buy: "gs.shopCultivate.buy",
  buyOneKey: "gs.shopCultivate.buyOneKey",
};

// 行级 canBuy 本来就足以判"这一行该不该买"，历史实现却用整批 canBuyAll 聚合：
// 一行买不起就让整篮 0 购买，把能买的金币行收益全丢掉。
// 这里改成"按行按余额下单"：能买的照买，买不起的只跳过自己那一行。
export function planMaterialShopPurchases(rows, goldCount) {
  const budget = Math.max(0, Math.floor(toNumber(goldCount, 0)));
  const plannedRows = [];
  const skippedForGoldRows = [];
  let remainingGold = budget;
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row?.canBuy) continue;
    const price = Math.max(0, toNumber(row.priceNum, 0));
    if (price > remainingGold) {
      skippedForGoldRows.push(row);
      continue;
    }
    remainingGold -= price;
    plannedRows.push(row);
  }
  const plannedGoldCost = plannedRows.reduce(
    (sum, row) => sum + Math.max(0, toNumber(row.priceNum, 0)),
    0,
  );
  return {
    budget,
    plannedRows,
    skippedForGoldRows,
    actions: plannedRows.map((row) => row.action).filter(Boolean),
    plannedGoldCost,
    remainingGold,
  };
}

// 本篮是否只含金币行（纯函数）。非金币行本来就不会被自动购买，
// 所以它只影响展示，不应该连累免费刷新：刷新闸门见 getMaterialShopRefreshGate。
export function isMaterialShopBasketGoldOnly(rows) {
  return !(Array.isArray(rows) ? rows : []).some(
    (row) => toNumber(row?.remainingCount, 0) > 0
      && toNumber(row?.priceItemId, null) !== ITEM_IDS.GOLD,
  );
}

function getVisibleInfoMap(shopState = {}) {
  return shopState.infoMap && typeof shopState.infoMap === "object" ? shopState.infoMap : {};
}

function getBoughtCount(shopState = {}, shopId) {
  return toNumber(getMapValue(shopState.bRecord || {}, shopId), 0);
}

export function summarizeMaterialShopStatus(sync, options = {}) {
  const nowMs = options.nowMs ?? Date.now();
  const shopState = sync?.shopCultivate || {};
  const config = safeLoadMaterialShopConfig(options);
  const itemNameMap = safeLoadItemNameMap(options);
  const infoMap = getVisibleInfoMap(shopState);
  const goldCount = getGardenResourceStatus(sync).gold.count;
  const rowOrder = Object.keys(infoMap);
  const rows = rowOrder
    .map((shopIdKey, index) => {
      const shopId = toNumber(shopIdKey, null);
      const cfg = config.byShopId?.[shopId] || {};
      const liveCost = normalizeCost(infoMap[shopIdKey]);
      const priceItemId = toNumber(liveCost[0], cfg.priceItemId ?? ITEM_IDS.GOLD);
      const priceNum = toNumber(liveCost[1], cfg.basePriceNum ?? 0);
      const limitNum = toNumber(cfg.limitNum, 99999);
      const boughtCount = getBoughtCount(shopState, shopId);
      const remainingCount = Math.max(0, limitNum - boughtCount);
      const canBuy = remainingCount > 0 && priceItemId === ITEM_IDS.GOLD && priceNum >= 0;
      const lineCost = canBuy ? priceNum : 0;
      let statusText = "可购买";
      let reasonText = "金币材料，可购买";
      if (remainingCount <= 0) {
        statusText = "已售罄";
        reasonText = "本轮限购已买完";
      } else if (priceItemId !== ITEM_IDS.GOLD) {
        statusText = "非金币";
        reasonText = `价格货币是${itemName(priceItemId, itemNameMap)}，不自动购买`;
      }

      return {
        index: index + 1,
        shopId,
        itemId: cfg.itemId ?? null,
        itemName: itemName(cfg.itemId, itemNameMap),
        itemNum: cfg.itemNum ?? null,
        priceItemId,
        priceItemName: itemName(priceItemId, itemNameMap),
        priceNum,
        priceText: `${priceNum} ${itemName(priceItemId, itemNameMap)}`,
        limitNum,
        boughtCount,
        remainingCount,
        buyCount: canBuy ? 1 : 0,
        lineCost,
        unlockLevel: cfg.unlockLevel ?? null,
        sort: cfg.sort ?? index,
        canBuy,
        statusText,
        reasonText,
        action: canBuy
          ? {
            type: "buyMaterial",
            iface: MATERIAL_SHOP_IFACES.buy,
            args: { shopId },
            shopId,
            itemId: cfg.itemId ?? null,
            itemName: itemName(cfg.itemId, itemNameMap),
            itemNum: cfg.itemNum ?? null,
            priceItemId,
            priceItemName: itemName(priceItemId, itemNameMap),
            priceNum,
            outcomeText: `购买${itemName(cfg.itemId, itemNameMap)} x${cfg.itemNum ?? 1}`,
          }
          : null,
      };
    })
    .filter((row) => row.shopId)
    .sort((a, b) => a.index - b.index);

  const buyableRows = rows.filter((row) => row.canBuy);
  const blockedCurrencyRows = rows.filter((row) => row.remainingCount > 0 && row.priceItemId !== ITEM_IDS.GOLD);
  const totalGoldCost = buyableRows.reduce((sum, row) => sum + row.lineCost, 0);
  // 逐行按余额下单：不再因为"整篮买不起"把可买的行一起丢掉。
  const plan = planMaterialShopPurchases(rows, goldCount);
  const plannedRowSet = new Set(plan.plannedRows);
  for (const row of rows) {
    row.planned = plannedRowSet.has(row);
    row.buyCount = row.planned ? 1 : 0;
    if (row.canBuy && !row.planned) {
      row.statusText = "金币不足";
      row.reasonText = `金币不足：当前${goldCount}金币，需${row.priceNum}金币`;
    }
  }
  const skippedGoldInsufficientCount = plan.skippedForGoldRows.length;
  // canBuyAll 语义：本轮能买下全部"可买金币行"（非金币行本来就不买，不参与判定）。
  const canBuyAll = buyableRows.length > 0 && skippedGoldInsufficientCount === 0;
  let reasonText;
  if (plan.plannedRows.length) {
    reasonText = canBuyAll
      ? `金币足够，计划购买${plan.plannedRows.length}项，总价${plan.plannedGoldCost}金币`
      : `金币不足：先按余额购买${plan.plannedRows.length}项（${plan.plannedGoldCost}金币），另有${skippedGoldInsufficientCount}项金币不足跳过`;
    if (blockedCurrencyRows.length) {
      reasonText += `；另有${blockedCurrencyRows.length}项非金币材料不自动购买`;
    }
  } else if (buyableRows.length) {
    reasonText = `金币不足：需要${totalGoldCost}，当前${goldCount}`;
  } else if (blockedCurrencyRows.length) {
    reasonText = "存在非金币材料，自动购买跳过";
  } else {
    reasonText = "没有可购买材料";
  }

  const actions = plan.actions;
  return {
    exists: Boolean(sync?.shopCultivate),
    sourcePath: "shopCultivate.infoMap + shopCultivate.bRecord + c_shop_cultivate",
    configSourcePath: config.sourcePath || null,
    rowCount: rows.length,
    buyableCount: buyableRows.length,
    blockedCurrencyCount: blockedCurrencyRows.length,
    goldOnlyBasket: isMaterialShopBasketGoldOnly(rows),
    boughtOutCount: rows.filter((row) => row.remainingCount <= 0).length,
    goldCount,
    totalGoldCost,
    plannedBuyCount: plan.plannedRows.length,
    plannedGoldCost: plan.plannedGoldCost,
    skippedGoldInsufficientCount,
    goldRemainingAfterPurchase: plan.remainingGold,
    canBuyAll,
    refreshGate: getMaterialShopRefreshGate({
      buyableCount: buyableRows.length,
      blockedCurrencyCount: blockedCurrencyRows.length,
    }),
    reasonText,
    refresh: getRefreshStatus(shopState, config, nowMs),
    rows,
    actions,
  };
}
