import { FLOWER_RACK_TARGET_ART_GROUP_SIZE_DEFAULT, FLOWER_RACK_TARGET_ART_SELL_SECONDS_DEFAULT, FLOWER_RACK_TARGET_ART_AUTO_MIN_GROUPS, FLOWER_RACK_TARGET_ART_ORDER_DISCOUNT_RATE, FLOWER_RACK_TARGET_ART_GOLD_ITEM_ID, FLOWER_RACK_TARGET_ART_ALTERNATIVE_LIMIT, MINUTES_PER_HOUR, toNumber, toPositiveInt, getBagFromSync, normalizeFlowerRackInventory, getFlowerRackInventoryCount, summarizeFlowerNeeds, getFlowerCostPerUnit, getFlowerRackTargetArtSellGldRate } from "./flower-rack-target-art-inventory.mjs";

export function getFlowerRackTargetArtCycle(options = {}) {
  const groupSize = toPositiveInt(
    options.groupSize ?? options.sellNum,
    FLOWER_RACK_TARGET_ART_GROUP_SIZE_DEFAULT,
  );
  const sellSeconds = toPositiveInt(
    options.sellSeconds ?? options.sellTime,
    FLOWER_RACK_TARGET_ART_SELL_SECONDS_DEFAULT,
  );
  const cycleMinutes = (groupSize * sellSeconds) / 60;
  return {
    groupSize,
    sellSeconds,
    cycleMinutes,
    batchesPerHour: cycleMinutes > 0 ? MINUTES_PER_HOUR / cycleMinutes : 0,
  };
}

/**
 * 建候选表：所有「金币可售（sPrice 币种 = 11）+ 有配方」的花艺。
 * 输入 inventory 只用于报告（库存/可持续组数）；选择时 pickDefaultTargetArtId 会按传入库存重算。
 */
export function buildFlowerRackTargetArtCandidates(options = {}) {
  const flowerArtConfig = options.flowerArtConfig || {};
  const flowerLevelConfig = options.flowerLevelConfig || {};
  const cycle = getFlowerRackTargetArtCycle(options);
  const sellGldRate = getFlowerRackTargetArtSellGldRate(options);
  const inventory = normalizeFlowerRackInventory(options.inventory ?? getBagFromSync(options.sync));
  const arts = Object.values(flowerArtConfig.arts || {});

  const rows = arts.map((art) => {
    const artId = toNumber(art?.id, null);
    const sale = Array.isArray(art?.sPrice) ? art.sPrice : null;
    const saleItemId = toNumber(sale?.[0], null);
    const salePrice = toNumber(sale?.[1], null);
    const flowerNeeds = summarizeFlowerNeeds(art?.flowerIds);
    // 只考虑金币可售、有配方、有正售价的花艺（元宝/付费币种不能上架换金币）。
    if (!artId || saleItemId !== FLOWER_RACK_TARGET_ART_GOLD_ITEM_ID) return null;
    if (salePrice == null || salePrice <= 0) return null;
    if (!flowerNeeds.length) return null;

    const flowers = flowerNeeds.map(({ flowerId, need }) => {
      const sellValue = getFlowerCostPerUnit(flowerLevelConfig, flowerId, sellGldRate);
      return {
        flowerId,
        need,
        stock: getFlowerRackInventoryCount(inventory, flowerId),
        sellValue,
      };
    });
    const costUnknown = flowers.some((flower) => flower.sellValue == null);
    const costPerArt = costUnknown
      ? null
      : flowers.reduce((sum, flower) => sum + flower.sellValue * flower.need, 0);

    const craftableCount = Math.min(
      ...flowers.map((flower) => Math.floor(flower.stock / flower.need)),
    );
    // 一批 = 一组 = groupSize 件；每小时 = 售价 × groupSize × 每小时批数
    const perItemGoldPerBatch = salePrice * cycle.groupSize;
    const grossGoldPerHour = salePrice * cycle.groupSize * cycle.batchesPerHour;
    const costFloatGoldPerHour = costUnknown
      ? null
      : costPerArt * cycle.groupSize * cycle.batchesPerHour;

    return {
      artId,
      vaseId: toNumber(art?.vaseId, null),
      salePrice,
      groupSize: cycle.groupSize,
      cycleMinutes: cycle.cycleMinutes,
      perItemGoldPerBatch,
      // 每小时毛收入 = 售价 × 每组件数 × 每小时批数
      grossGoldPerHour: Math.round(grossGoldPerHour),
      costPerArt,
      costUnknown,
      // 每小时花材机会成本 = 每件成本 × 每组件数 × 每小时批数
      costFloatGoldPerHour: costFloatGoldPerHour == null ? null : Math.round(costFloatGoldPerHour),
      netGoldPerHour: costUnknown
        ? null
        : Math.round((salePrice - costPerArt) * cycle.groupSize * cycle.batchesPerHour),
      flowers,
      craftableCount,
      sustainableGroups: Math.floor(craftableCount / cycle.groupSize),
    };
  }).filter(Boolean);

  return rows.sort((a, b) => (b.salePrice - a.salePrice) || (a.artId - b.artId));
}

export function clampNumber(value, min, max) {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function withInventory(row, inventory, cycle) {
  const flowers = (row.flowers || []).map((flower) => ({
    ...flower,
    stock: getFlowerRackInventoryCount(inventory, flower.flowerId),
  }));
  const craftableCount = Math.min(
    ...flowers.map((flower) => Math.floor(flower.stock / flower.need)),
  );
  return {
    ...row,
    flowers,
    craftableCount,
    sustainableGroups: Math.floor(craftableCount / cycle.groupSize),
  };
}

/**
 * 订单冲突评估（详见文件头）。返回 { severe, pressure, discount, orderNeed }。
 */
export function assessFlowerRackTargetArtOrderConflict(row, orderPressure = {}, cycle = getFlowerRackTargetArtCycle()) {
  let severe = false;
  let pressure = 0;
  let conflictFlowerId = null;
  for (const flower of row.flowers || []) {
    const need = Math.max(0, toNumber(orderPressure[flower.flowerId] ?? orderPressure[String(flower.flowerId)], 0));
    if (!need) continue;
    const afterOneGroup = flower.stock - flower.need * cycle.groupSize;
    if (afterOneGroup < need) {
      severe = true;
      conflictFlowerId = flower.flowerId;
    }
    const flowerPressure = flower.stock > 0 ? clampNumber(need / flower.stock, 0, 1) : 1;
    if (flowerPressure > pressure) {
      pressure = flowerPressure;
      conflictFlowerId ??= flower.flowerId;
    }
  }
  return {
    severe,
    pressure,
    discount: 1 - FLOWER_RACK_TARGET_ART_ORDER_DISCOUNT_RATE * pressure,
    conflictFlowerId,
  };
}

export function rankRow(row) {
  return [
    -(row.netGoldPerHour ?? Number.NEGATIVE_INFINITY),
    -(row.sustainableGroups || 0),
    row.artId,
  ];
}

export function compareRows(a, b) {
  const left = rankRow(a);
  const right = rankRow(b);
  for (let i = 0; i < left.length; i += 1) {
    if (left[i] !== right[i]) return left[i] - right[i];
  }
  return 0;
}

export function toAlternative(row) {
  return {
    artId: row.artId,
    salePrice: row.salePrice,
    netGoldPerHour: row.netGoldPerHour,
    grossGoldPerHour: row.grossGoldPerHour,
    sustainableGroups: row.sustainableGroups,
    costUnknown: row.costUnknown,
    orderPressure: row.orderPressure,
    orderDiscount: row.orderDiscount,
    conflicted: row.conflicted,
  };
}

export function emptyPick(reason, matchedRule, extra = {}) {
  return {
    artId: null,
    targetArtSource: "none",
    reason,
    matchedRule,
    netGoldPerHour: null,
    grossGoldPerHour: null,
    sustainableGroups: 0,
    costUnknown: false,
    conflictedArtIds: [],
    alternatives: [],
    ...extra,
  };
}

/**
 * 选默认目标花艺。优先级（可调，见 options）：
 *   0) autoSelect === false ⇒ null；configuredArtId 非空 ⇒ 完全尊重用户选择（不覆盖）；
 *   1) 过滤：做不出一组（sustainableGroups < 1）、亏本（netGoldPerHour <= 0）、
 *      成本未知（除非 allowUnknownCost）、与订单严重冲突 ⇒ 不参与主选；
 *   2) 第一优先：库存够支撑 minSustainableGroups(=3) 组里净收益最高；
 *   3) 第二优先：不够 3 组时，净收益最高且能做出 ≥1 组；
 *   4) 都不行 ⇒ null（不亏本制作，保持现状不上架）。
 * @returns {{artId:number|null, targetArtSource:"profile"|"auto"|"none", reason:string, ...}}
 */
export function pickDefaultTargetArtId(candidates, inventory, options = {}) {
  const rows = Array.isArray(candidates) ? candidates : [];
  const cycle = getFlowerRackTargetArtCycle(options);
  const minGroups = toPositiveInt(options.minSustainableGroups, FLOWER_RACK_TARGET_ART_AUTO_MIN_GROUPS);

  if (options.autoSelect === false) {
    return emptyPick("自动选择已关闭（flowerRackAutoSelectTargetArt=false），保持不上架", "disabled");
  }

  const configuredArtId = toNumber(options.configuredArtId ?? options.targetArtId, null);
  if (configuredArtId != null && configuredArtId > 0) {
    const configured = rows.find((row) => row.artId === configuredArtId) || null;
    return {
      artId: configuredArtId,
      targetArtSource: "profile",
      reason: "用户已显式设置上架花艺，完全按用户选择执行（不自动覆盖）",
      matchedRule: "profile",
      netGoldPerHour: configured?.netGoldPerHour ?? null,
      grossGoldPerHour: configured?.grossGoldPerHour ?? null,
      sustainableGroups: configured?.sustainableGroups ?? 0,
      costUnknown: configured?.costUnknown ?? false,
      conflictedArtIds: [],
      alternatives: rows
        .filter((row) => row.artId !== configuredArtId)
        .sort(compareRows)
        .slice(0, FLOWER_RACK_TARGET_ART_ALTERNATIVE_LIMIT)
        .map(toAlternative),
    };
  }

  const orderPressure = options.orderPressure || {};
  const enriched = rows.map((raw) => {
    const row = withInventory(raw, normalizeFlowerRackInventory(inventory), cycle);
    const conflict = assessFlowerRackTargetArtOrderConflict(row, orderPressure, cycle);
    const rawNet = row.costUnknown
      ? null
      : Math.round((row.salePrice - row.costPerArt) * cycle.groupSize * cycle.batchesPerHour);
    return {
      ...row,
      netGoldPerHourRaw: rawNet,
      netGoldPerHour: rawNet == null || conflict.severe
        ? rawNet
        : Math.round(rawNet * conflict.discount),
      orderPressure: conflict.pressure,
      orderDiscount: conflict.discount,
      conflicted: conflict.severe,
      conflictFlowerId: conflict.conflictFlowerId,
    };
  });

  const conflictedArtIds = enriched.filter((row) => row.conflicted).map((row) => row.artId);
  const craftableRows = enriched.filter((row) => row.sustainableGroups >= 1);
  const profitableRows = craftableRows.filter((row) => row.netGoldPerHour != null && row.netGoldPerHour > 0);
  const eligibleRows = profitableRows.filter((row) => !row.conflicted);
  const selectableRows = options.allowUnknownCost === true
    ? [...eligibleRows, ...craftableRows.filter((row) => row.netGoldPerHour == null && !row.conflicted)]
    : eligibleRows;

  const sustainableRows = selectableRows.filter((row) => row.sustainableGroups >= minGroups);
  const ranked = (sustainableRows.length ? sustainableRows : selectableRows).sort(compareRows);
  const picked = ranked[0] || null;

  if (!picked) {
    const unknownCostOnly = craftableRows.length > 0 && profitableRows.length === 0
      && craftableRows.every((row) => row.netGoldPerHour == null);
    const allLost = craftableRows.length > 0 && profitableRows.length === 0 && !unknownCostOnly;
    const allConflicted = profitableRows.length > 0 && eligibleRows.length === 0;
    const reason = allConflicted
      ? "净收益最高的候选会把花材做成花艺后饿死未完成订单，且没有无冲突候选 ⇒ 本轮不上架"
      : allLost
        ? "所有能做出整组的候选都是亏本制作（售价 ≤ 花材机会成本）⇒ 不制作、不上架"
        : unknownCostOnly
          ? "候选花材成本未知（缺 c_flower.gld），无法证明是赚的 ⇒ 不自动选择"
          : "现有花材一件都做不出（凑不满一组 12 件）⇒ 不制作、不上架";
    return emptyPick(reason, "none", { conflictedArtIds });
  }

  const matchedRule = picked.sustainableGroups >= minGroups ? "sustainable" : "best-effort";
  const orderNote = picked.orderPressure > 0
    ? `；与订单轻微冲突，净收益已按订单占用 ${Math.round(picked.orderPressure * 100)}% 打折`
    : "";
  const skipNote = conflictedArtIds.length
    ? `；已跳过与订单严重冲突的 ${conflictedArtIds.join("/")}`
    : "";
  const costNote = picked.costUnknown
    ? "；花材成本未知，未做减法"
    : `；每件花材机会成本 ${picked.costPerArt} 金币，净 ${picked.netGoldPerHour}/小时`;
  const reason = matchedRule === "sustainable"
    ? `库存够 ${picked.sustainableGroups} 组（≥${minGroups} 组）且净收益最高：售价 ${picked.salePrice}/件，${picked.groupSize} 件×${picked.cycleMinutes}分钟/组${costNote}${orderNote}${skipNote}`
    : `库存不足 ${minGroups} 组（只有 ${picked.sustainableGroups} 组），退而选净收益最高且能做出 ≥1 组的：售价 ${picked.salePrice}/件${costNote}${orderNote}${skipNote}`;

  return {
    artId: picked.artId,
    targetArtSource: "auto",
    reason,
    matchedRule,
    netGoldPerHour: picked.netGoldPerHour,
    netGoldPerHourRaw: picked.netGoldPerHourRaw,
    grossGoldPerHour: picked.grossGoldPerHour,
    costPerArt: picked.costPerArt,
    salePrice: picked.salePrice,
    sustainableGroups: picked.sustainableGroups,
    craftableCount: picked.craftableCount,
    costUnknown: picked.costUnknown,
    orderPressure: picked.orderPressure,
    orderDiscount: picked.orderDiscount,
    conflictedArtIds,
    alternatives: ranked
      .filter((row) => row.artId !== picked.artId)
      .slice(0, FLOWER_RACK_TARGET_ART_ALTERNATIVE_LIMIT)
      .map(toAlternative),
  };
}
