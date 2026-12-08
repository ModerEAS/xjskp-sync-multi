// 花架「默认目标花艺」自动选择（纯函数，配置驱动，无副作用）。
//
// 背景：默认账号的 flowerRackTargetArtId 是 null ⇒ 不自动上架 ⇒ 花架链收益为 0。
// 本模块在「用户没显式设置」时用配置 + 当前库存算出一张候选表，挑出净收益最高、
// 库存够支撑若干组、且不饿死顾客订单/居民订单的花艺，交给 flower-rack-state.mjs 上架。
//
// ── 已取证口径（不要再重复侦察）─────────────────────────────────────────────
// 【售卖是定额售罄】客户端 getRackState = elapsed >= num × $sellTime*1000 ? 2 : 1
//   （纯本地时间推算，不需要玩家购买）。c_flowerRack 全局行：$sellNum=12、$sellTime=240
//   ⇒ 每组(12 件) × 240s = 48 分钟定额售罄。$lockTime 只限制「取消售卖」，不参与结算。
// 【收取金额】客户端 getGldAdd() = isAdCard() || videoDoubleCtrl.isExist() ⇒ 收取那一刻的
//   倍率；与上架时间无关。所以：上架越早，同样花材能多开几批；双倍窗口只影响收取倍率。
// ⇒ 每小时毛收入 = 售价 × 12 × (60/48) = 售价 × 15（一批 = 一组 = 12 件）。
//
// 【花材机会成本 = 「不打花艺、直接把花卖掉」能换到的金币】
//   客户端 PBagSellFlowerDlg._chgPrice（game.js 花市出售对话框）：
//     price = Math.ceil(c_flower(flowerId).gld × ratio) × (getGldAdd() + 1)
//   其中 ratio = c_flower 全局行的 $sellGld / 1e4，实测 $sellGld = 4500 ⇒ 0.45。
//   ⇒ 每个花材的机会成本 = ceil(gld × 0.45)（金币，与双倍 buff 无关，按 1 倍计）。
//   这套口径与客户端完全同源：花材 gld 是配置里的静态值，不是估算。
//   若某花材缺 gld（配置异常）⇒ costUnknown = true，**不做减法**（netGoldPerHour = null），
//   只在报告里列出，默认也不参与自动选择（无法证明它是赚的）。
//
// 【库存可持续组数】floor(可制作件数 / 每组件数)，可制作件数 = min over 花材 floor(库存/每件消耗)。
//   花架不消耗花瓶（客户端 makeFlowerArt 传 vaseId + flowersIds，花架成品按库存计），
//   与 flower-rack-state.mjs 既有 craftableCount 口径一致。
//
// 【与订单冲突】顾客订单/居民订单/宫廷订单都直接消耗花材（同一份 bag）。若把花材做成花艺上架，
//   订单就缺料。判据（两级）：
//   1) 严重冲突（直接淘汰该候选）：做完「一组」后剩余库存 < 该花材未完成订单需求量
//      ⇔ stock − needPerGroup × groupSize < orderNeed；
//   2) 轻微冲突（保留但打折）：pressure = clamp(orderNeed / stock, 0, 1)，
//      净收益折扣 = 1 − 0.5 × pressure（订单占用越多，越大比例的花材其实另有用途）。
//   orderNeed 由调用方注入（options.orderPressure：{ flowerId: 需求件数 }），
//   默认空表 ⇒ 不冲突；判定与折扣规则都可调，且完整写在返回结构里便于复盘。

import fs from "node:fs";

import { decodeConfigRows, findConfigTable } from "./flower-level-config.mjs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";

export const FLOWER_RACK_TARGET_ART_GROUP_SIZE_DEFAULT = 12;
export const FLOWER_RACK_TARGET_ART_SELL_SECONDS_DEFAULT = 240;
export const FLOWER_RACK_TARGET_ART_AUTO_MIN_GROUPS = 3;
export const FLOWER_RACK_TARGET_ART_ORDER_DISCOUNT_RATE = 0.5;
export const FLOWER_RACK_TARGET_ART_SELL_GLD_RATE_DEFAULT = 0.45;
export const FLOWER_RACK_TARGET_ART_GOLD_ITEM_ID = 11;
const FLOWER_RACK_TARGET_ART_ALTERNATIVE_LIMIT = 5;
const MINUTES_PER_HOUR = 60;

function toNumber(value, fallback = null) {
  if (value == null || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function toPositiveInt(value, fallback) {
  const n = toNumber(value, null);
  return n != null && n > 0 ? Math.floor(n) : fallback;
}

function getBagFromSync(sync) {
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

function summarizeFlowerNeeds(flowerIds) {
  const counts = new Map();
  for (const idRaw of flowerIds || []) {
    const id = toNumber(idRaw, null);
    if (!id) continue;
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  return [...counts.entries()].map(([flowerId, need]) => ({ flowerId, need }));
}

function getFlowerCostPerUnit(flowerLevelConfig, flowerId, sellGldRate) {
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

function clampNumber(value, min, max) {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function withInventory(row, inventory, cycle) {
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

function rankRow(row) {
  return [
    -(row.netGoldPerHour ?? Number.NEGATIVE_INFINITY),
    -(row.sustainableGroups || 0),
    row.artId,
  ];
}

function compareRows(a, b) {
  const left = rankRow(a);
  const right = rankRow(b);
  for (let i = 0; i < left.length; i += 1) {
    if (left[i] !== right[i]) return left[i] - right[i];
  }
  return 0;
}

function toAlternative(row) {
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

function emptyPick(reason, matchedRule, extra = {}) {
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
function normalizeRequirementPair(entry) {
  if (Array.isArray(entry)) {
    return { itemId: toNumber(entry[0], null), need: toNumber(entry[1], 0) };
  }
  if (entry && typeof entry === "object") {
    return {
      itemId: toNumber(entry.itemId ?? entry.iid ?? entry.id ?? entry.flowerId, null),
      need: toNumber(entry.num ?? entry.need ?? entry.count, 0),
    };
  }
  return { itemId: null, need: 0 };
}

// 订单压力 = 该花材未来还要被订单消耗多少件。
// 注意这里累积的是**全额需求**而不是「缺口」：库存够订单时缺口为 0，但把花材拿去做花艺
// 就会把库存压到需求线以下 —— 这正是「饿死订单」的情形，所以必须用全额需求比较。
function addOrderPressure(out, flowerId, need) {
  if (!flowerId || !need) return;
  out[flowerId] = (out[flowerId] || 0) + need;
}

function collectPalacePressure(sync, out) {
  const roots = [
    sync?.orderPalaceTot?.orderPalace,
    sync?.orderPalace,
  ].filter(Boolean);
  const seen = new Set();
  const visit = (node) => {
    if (!node || typeof node !== "object" || seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    const flowerId = toNumber(node.flowerId ?? node.flwId ?? node.itemId ?? node.id, null);
    const need = toNumber(node.num ?? node.need ?? node.total, 0);
    const finished = node.isFinish === true || node.isFinish === 1
      || node.finished === true || node.finish === true;
    if (flowerId && need && !finished) {
      addOrderPressure(out, flowerId, need);
    }
    for (const [key, value] of Object.entries(node)) {
      if (key === "flowers" || key === "flowerIds") continue;
      if (value && typeof value === "object") visit(value);
    }
  };
  for (const root of roots) visit(root);
}

/**
 * 采集「未完成订单还差多少花材」⇒ { flowerId: 缺口件数 }。
 * 用于 pickDefaultTargetArtId 的订单冲突判定（见文件头）。
 *
 * 覆盖三张会直接消耗 bag 里花材的表：
 *   1) 普通居民订单：orderFlowerTot.orderFlower.orderMap[*].flowers = [[flowerId, need], ...]；
 *   2) 顾客订单：orderCustomerTot.orderCustomer.orderMap[*] = { artId, num }，按 c_flowerArt[artId].flowerIds 折算；
 *   3) 宫廷订单：orderPalace(orderTot).orderPalace[*] = { flowerId, num }（跳过已完成）。
 * 缺口 = max(0, need − 当前库存)；视频单没有 flowers，天然不产生压力。
 */
export function collectFlowerRackOrderPressure(sync, options = {}) {
  const bag = normalizeFlowerRackInventory(options.bag ?? getBagFromSync(sync));
  const flowerArtConfig = options.flowerArtConfig || {};
  const out = {};

  const residentMap = sync?.orderFlowerTot?.orderFlower?.orderMap
    || sync?.orderFlower?.orderMap
    || {};
  for (const order of Object.values(residentMap || {})) {
    for (const entry of order?.flowers || []) {
      const { itemId, need } = normalizeRequirementPair(entry);
      addOrderPressure(out, itemId, need);
    }
  }

  const customerMap = sync?.orderCustomerTot?.orderCustomer?.orderMap
    || sync?.orderCustomer?.orderMap
    || {};
  for (const order of Object.values(customerMap || {})) {
    const artId = toNumber(order?.artId, null);
    const needArt = toNumber(order?.num, 0);
    if (!artId || !needArt) continue;
    const art = flowerArtConfig.arts?.[artId] || flowerArtConfig.arts?.[String(artId)] || null;
    const haveArt = Math.max(0, toNumber(bag[artId] ?? bag[String(artId)], 0));
    const missingArt = Math.max(0, needArt - haveArt);
    if (!missingArt) continue;
    for (const flowerId of art?.flowerIds || []) {
      addOrderPressure(out, toNumber(flowerId, null), missingArt);
    }
  }

  collectPalacePressure(sync, out);
  return out;
}
let cachedRackConfigPath = null;
let cachedRackConfig = null;

/**
 * 读取静态配置里的花架周期参数（c_flowerRack 全局行 id = -1）。
 * 官方值：$sellNum=12（每格单次最多 12 件）、$sellTime=240（每件 240s）⇒ 一批 48 分钟。
 * 读不到就返回空对象，由 getFlowerRackTargetArtCycle 回落到模块默认值。
 */
export function loadFlowerRackCycleConfig(configPath) {
  const resolvedPath = configPath || getDefaultStaticConfigPath();
  if (cachedRackConfig && cachedRackConfigPath === resolvedPath) return cachedRackConfig;
  cachedRackConfigPath = resolvedPath;
  const config = JSON.parse(fs.readFileSync(resolvedPath, "utf8"));
  const rows = decodeConfigRows(findConfigTable(config, "c_flowerRack"), "c_flowerRack");
  const globals = rows.find((row) => toNumber(row.id, null) === -1) || {};
  // 花材直售倍率在 c_flower 全局行（不是 c_flowerRack）：$sellGld/1e4 即客户端 _chgPrice 的 ratio。
  const flowerRows = decodeConfigRows(findConfigTable(config, "c_flower"), "c_flower");
  const flowerGlobals = flowerRows.find((row) => toNumber(row.id, null) === -1) || {};
  const sellGld = toNumber(globals.$sellGld, null) ?? toNumber(flowerGlobals.$sellGld, null);
  cachedRackConfig = {
    sellNum: toNumber(globals.$sellNum, null),
    sellTime: toNumber(globals.$sellTime, null),
    lockTime: toNumber(globals.$lockTime, null),
    sellGld,
    sellGldRate: sellGld == null ? null : sellGld / 10000,
  };
  return cachedRackConfig;
}
