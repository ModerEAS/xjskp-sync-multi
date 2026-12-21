// 六项材料/资源决策仿真：真实配置与实测状态读取（只读，不发任何游戏请求）。
// 口径：c_gameCfg / c_flower / c_flowerLvl / c_flowerArt / c_flowerRack / c_shop_cultivate /
// c_orderFlower / c_orderRwd / c_lvl / c_task_main / c_fmlBld / c_shop_fml；客户端字段与实测见 docs/specs/2026-12-21-benefit-simulation/plan.md。

import fs from "node:fs";
import path from "node:path";
import { findConfigTable, listConfigTables, decodeConfigRows } from "./flower-level-config.mjs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";

export const CULTIVATED_FLOWERS = Object.freeze([23001, 23002, 23003, 23004, 23005, 23006]);
export const CULTIVATION_LINE = Object.freeze([23007, 23008, 23009, 23010, 23011, 23012, 23013, 23014]);
export const RACK_GOLD_ITEM_ID = 11;

const toNumber = (value, fallback = null) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

function readRows(raw, name) {
  const table = findConfigTable(raw, name);
  if (!table) throw new Error("缺少配置表 " + name);
  return decodeConfigRows(table, name);
}

// 从 g-data 读出仿真需要的最小事实集（全部来自当前 version 的真实配置）。
export function loadBenefitSimConfig(configPath = getDefaultStaticConfigPath()) {
  const raw = JSON.parse(fs.readFileSync(configPath, "utf8"));
  const tableNames = listConfigTables(raw).map((t) => t.name);
  if (!tableNames.includes("c_shop_cultivate")) throw new Error("不支持的配置版本：缺 c_shop_cultivate");

  const itemRows = readRows(raw, "c_item");
  const itemName = new Map(itemRows.map((r) => [toNumber(r.id), String(r.name ?? r.id)]));
  const itemDesc = new Map(itemRows.map((r) => [toNumber(r.id), String(r.desc ?? "")]));

  const flowerRows = readRows(raw, "c_flower");
  const levelRows = readRows(raw, "c_flowerLvl");
  const flowers = new Map();
  for (const r of flowerRows) {
    const id = toNumber(r.id);
    if (!id) continue;
    flowers.set(id, {
      id,
      gld: toNumber(r.gld, 0),
      exp: toNumber(r.exp, 0),
      culTimeSeconds: toNumber(r.culTime, 0),
      culCost: (r.culCost || []).map(([itemId, qty]) => ({ itemId: toNumber(itemId), qty: toNumber(qty, 0), name: itemName.get(toNumber(itemId)) ?? String(itemId) })),
      eliteId: toNumber(r.eliteId),
      seedId: toNumber(r.seedId),
      cultivatePrereq: toNumber(r.cultivate),
      sPriceFlower: null,
    });
  }
  const levels = new Map();
  for (const r of levelRows) {
    const id = toNumber(r.id);
    const flowerId = Math.floor(id / 100);
    if (!flowers.has(flowerId)) continue;
    const fLvl = toNumber(r.fLvl);
    if (!levels.has(flowerId)) levels.set(flowerId, []);
    levels.get(flowerId).push({
      lvl: fLvl,
      cropGets: toNumber(r.cropGets, 0),
      frequencys: toNumber(r.frequencys, 1),
      cdSeconds: toNumber(r.cd, 60),
      harvestExp: toNumber(r.harvestExp, 0),
      essenceItemId: toNumber(r.lvlUpCost?.[0]),
      essenceCost: toNumber(r.lvlUpCost?.[1], 0),
      goldCost: toNumber(r.gldCost, 0),
      seedGets: toNumber(r.seedGets, 0),
      seedWgt: toNumber(r.seedWgt, 0),
      left: toNumber(r.left, 0),
    });
  }
  for (const list of levels.values()) list.sort((a, b) => a.lvl - b.lvl);

  const cfgRow = readRows(raw, "c_gameCfg")[0] ?? {};
  const water = {
    initWater: toNumber(cfgRow.$initWater, 65),
    naturalRestoreSeconds: toNumber(cfgRow.$waterRestoreTime, 120),
    naturalCap: toNumber(cfgRow.$initWaterMax, 65),
    plantWaterCost: toNumber(cfgRow.$plantWaterCost, 1),
    freeWaterAmount: toNumber(cfgRow.$freeWaterNum?.[1], 30),
    freeWaterWindows: cfgRow.$freeWaterTime || [[11, 14], [17, 21]],
    freeWaterPatchYuanbao: toNumber(cfgRow.$freeWaterDmd?.[1], 5),
    videoDoubleGoldSeconds: toNumber(cfgRow.$videoDoubleTime, 14400),
    videoGoldAdd: toNumber(cfgRow.$videoGldAdd, 10000) / 10000,
    freeSpeedUpDistanceSeconds: toNumber(cfgRow.$freeSpeedUp, 60),
  };
  const waterwheelRows = readRows(raw, "c_waterwheel");
  const ww = waterwheelRows.find((r) => r.$bucketCreateCd != null) || waterwheelRows[0] || {};
  const bucketWaterNum = ww.$bucketWaterNum || [];
  const bucketWaterMean = bucketWaterNum.length
    ? bucketWaterNum.reduce((sum, row) => sum + toNumber(row?.[1], 0) * toNumber(row?.[2], 0), 0) / bucketWaterNum.reduce((sum, row) => sum + toNumber(row?.[2], 0), 0)
    : 5;
  water.wheel = {
    bucketEverySeconds: toNumber(ww.$bucketCreateCd, 30),
    storedMax: toNumber(ww.$bucketExistMax, 8),
    dailyClaimMax: toNumber(ww.$bucketGetMax, 60),
    bucketWaterMean,
    videoBucketRate: toNumber(ww.$bucketAdvRate, 0) / 10000,
    videoShareId: toNumber(ww.$bucketShareId, 9),
    videoBucketDrops: toNumber(bucketWaterNum[0]?.[1], 30),
  };
  // 每日水滴上限（按可信来源拆开；base 假设水车 60 桶/日可领满 + 免费水 2 次 + 水车视频桶不领）
  water.dailyWheelDrops = water.wheel.dailyClaimMax * water.wheel.bucketWaterMean;
  water.dailyFreeDrops = water.freeWaterAmount * 2;

  const rackRows = readRows(raw, "c_flowerRack").filter((r) => toNumber(r.id) > 0).sort((a, b) => toNumber(a.id) - toNumber(b.id));
  const rackMeta = readRows(raw, "c_flowerRack").find((r) => toNumber(r.id) < 0) || {};
  const racks = {
    initRacks: rackRows.find((r) => !r.unlockCost)?.rack?.length ?? 2,
    unlockTiers: rackRows.filter((r) => r.unlockCost).map((r) => ({
      id: toNumber(r.id),
      rackIds: r.rack || [],
      unlockLvl: toNumber(r.unlockLvl, 0),
      goldCost: toNumber(r.unlockCost?.[1], 0),
      costItemId: toNumber(r.unlockCost?.[0]),
    })),
    groupSize: toNumber(rackMeta.$sellNum, 12),
    sellSecondsPerItem: toNumber(rackMeta.$sellTime, 240),
    targetGroups: 6,
    maxRacks: rackRows.reduce((n, r) => n + (r.rack?.length ?? 0), 0),
  };
  racks.groupMinutes = (racks.groupSize * racks.sellSecondsPerItem) / 60;
  racks.groupsPerDay = Math.floor((24 * 60) / racks.groupMinutes);

  const taskRows = readRows(raw, "c_task_main");
  const tasks = taskRows.map((r) => ({
    id: toNumber(r.id),
    index: toNumber(r.index),
    type: toNumber(r.type),
    desc: String(r.desc ?? ""),
    value: toNumber(r.value, 0),
    rewards: r.rewards || [],
  }));
  const lvlRows = readRows(raw, "c_lvl").filter((r) => toNumber(r.id) > 0).sort((a, b) => toNumber(a.id) - toNumber(b.id));
  const playerLevels = lvlRows.map((r) => ({
    lvl: toNumber(r.id),
    exp: toNumber(r.exp, 0),
    flowerSeedId: toNumber(r.flower),
    vaseId: toNumber(r.vase),
    items: r.items || [],
  }));

  const artRows = readRows(raw, "c_flowerArt").filter((r) => toNumber(r.id) > 0);
  const arts = artRows.map((r) => ({
    id: toNumber(r.id),
    lvl: toNumber(r.lvl, 1),
    vaseId: toNumber(r.vase),
    flowers: (r.flowers || []).map((f) => toNumber(f)),
    sPrice: toNumber(r.sPrice?.[1], null),
    sPriceItemId: toNumber(r.sPrice?.[0]),
    cPrice: Object.fromEntries((r.cPrice || []).map(([itemId, qty]) => [String(toNumber(itemId)), toNumber(qty, 0)])),
  })).filter((a) => a.flowers.length === 3 && a.sPriceItemId === RACK_GOLD_ITEM_ID);

  // 材料商店：64 行，每轮抽 8 行；价格 0.8~1.2 基准、均值 1.0；数量 1 或 2；权重 fWeight。
  const shopRows = readRows(raw, "c_shop_cultivate").filter((r) => toNumber(r.id) > 0);
  const shopMeta = readRows(raw, "c_shop_cultivate").find((r) => r.$autoRefreshCd != null) || {};
  const shopItems = shopRows.map((r) => {
    const itemId = toNumber(r.items?.[0]?.[0]);
    const qty = toNumber(r.items?.[0]?.[1], 1);
    return {
      shopId: toNumber(r.id),
      itemId,
      name: itemName.get(itemId) ?? String(itemId),
      qty,
      baseCost: toNumber(r.costs?.[1], 0),
      unlockLvl: toNumber(r.unlock_lvl, 1),
      weight: toNumber(r.fWeight, 0),
      sort: toNumber(r.sort, 0),
    };
  });
  const totalWeight = shopItems.reduce((s, r) => s + r.weight, 0);
  const unitsPerRoundByItem = new Map();
  const costPerRoundByItem = new Map();
  for (const row of shopItems) {
    unitsPerRoundByItem.set(row.itemId, (unitsPerRoundByItem.get(row.itemId) || 0) + 8 * (row.weight * row.qty) / totalWeight);
    costPerRoundByItem.set(row.itemId, (costPerRoundByItem.get(row.itemId) || 0) + 8 * (row.weight * row.baseCost) / totalWeight);
  }
  const materialShop = {
    rows: shopItems,
    totalWeight,
    rowsPerRound: 8,
    autoRefreshSeconds: toNumber(shopMeta.$autoRefreshCd, 9000),
    autoRoundsPerDay: 86400 / toNumber(shopMeta.$autoRefreshCd, 9000),
    freeRefreshesPerDay: 3,
    priceMin: 0.8,
    priceMax: 1.2,
    priceMean: 1.0,
    basketCostPerRound: 8 * shopItems.reduce((s, r) => s + (r.weight * r.baseCost) / totalWeight, 0),
    unitsPerRoundByItem,
    costPerRoundByItem,
    baseCostByItem: new Map(shopItems.map((r) => [r.itemId, r.baseCost / Math.max(1, r.qty)])),
    nameByItem: new Map(shopItems.map((r) => [r.itemId, r.name])),
    allMaterialIds: [...new Set(shopItems.map((r) => r.itemId))].sort((a, b) => a - b),
  };

  const orderMeta = readRows(raw, "c_orderFlower").find((r) => r.$orderMax != null) || {};
  const orderRwdRows = readRows(raw, "c_orderRwd").filter((r) => toNumber(r.target) >= 0);
  const rawTargets = orderRwdRows.find((r) => r.$targetNum)?.$targetNum || [15, 30, 45, 60];
  const targetList = Array.isArray(rawTargets[0]) ? rawTargets[0] : rawTargets;
  const milestones = targetList.map((target, idx) => {
    const tier = idx + 1;
    const row = orderRwdRows.find((r) => toNumber(r.target) === tier && Array.isArray(r.lvl) && r.lvl.includes(15));
    return {
      target,
      tier,
      typeNum: toNumber(row?.typeNum, 0),
      itemNum: toNumber(row?.itemNum, 0),
      items: (row?.items || []).map((id) => toNumber(id)),
    };
  });
  const orderGoldItemIds = orderRwdRows.flatMap((r) => (r.items || []).map((id) => toNumber(id)));
  const orderObtainableMaterialIds = [...new Set(orderGoldItemIds)].filter((id) => materialShop.baseCostByItem.has(id));

  const orders = {
    resident: {
      orderMax: toNumber(orderMeta.$orderMax, 6),
      cooldownSeconds: toNumber(orderMeta.$orderCd, 42),
      flowersPerOrder: 6,
      flowerTypeMin: toNumber(orderMeta.$flowerTypeNum?.[0], 1),
      flowerTypeMax: toNumber(orderMeta.$flowerTypeNum?.[1], 3),
      dailyMax: toNumber(orderMeta.$dailyMax, 1200),
      videoDailyMax: toNumber(orderMeta.$videoOrder?.[1], 120),
      defaultAutomationTarget: 200,
      slotsPerHour: 3600 / toNumber(orderMeta.$orderCd, 42) * toNumber(orderMeta.$orderMax, 6),
    },
    customer: {
      perDayCap: 350,
      concurrentMax: 3,
      createCdSeconds: [180, 300],
      genOrdersPerRound: [1, 3],
      itemsPerOrder: [1, 3],
      expectedItemsPerOrder: 2,
      expectedGeneratedPerDay: 350,
      poolRule: "已拥有花瓶对应的配方且配方 lvl <= 角色等级",
    },
    milestones,
    milestoneClaimable: true,
    milestoneNote: "2026-12-21 口径更正：getOrderTdyNum(1/7/8) 实际读 getTdyCount(105)、max(getTdyCount(109)-1,0)、max(getTdyCount(116)-1,0)，不是 cntMap[1/7/8]；9905 今日居民订单板 201 单 → 15/30/45/60 四档均可领。每档奖励按 c_orderRwd：lvl15 下 typeNum×itemNum 件随机农场材料（4+6+9+9=28 件/日上限，22 种材料池）；此前“拿不到”的结论已撤回。",
    obtainableMaterialIds: orderObtainableMaterialIds,
  };

  const fmlBldRows = readRows(raw, "c_fmlBld").filter((r) => toNumber(r.id) > 0);
  const guild = {
    unlock: { sysOpenCndMainTask: 1150001, handbookNote: "公会解锁 = 主线到 115（等级 13 级）后，任务 116 创建或加入公会" },
    build: fmlBldRows.map((r) => ({
      id: toNumber(r.id),
      name: String(r.name ?? ""),
      type: toNumber(r.type),
      dailyCount: toNumber(r.dailyCount, 0),
      shareId: toNumber(r.shareId),
      items: r.items || [],
      ctb: toNumber(r.ctb, 0),
      wealth: toNumber(r.wealth, 0),
      rwds: r.rwds || [],
      exp: toNumber(r.exp, 0),
      score: toNumber(r.score, 0),
    })),
    donorNote: "9905 无公会；主号已有公会（15 块公会田，12-07 快照）。",
  };

  return {
    configPath,
    flowers,
    levels,
    water,
    racks,
    materialShop,
    orders,
    arts,
    playerLevels,
    tasks,
    guild,
    itemName,
    itemDesc,
    tables: tableNames.length,
  };
}

// 当前等级下已拥有花瓶：c_lvl 奖励里 3001~3135 的 vase 字段（升级即得）。
export function vasesOwnedAtLevel(config, level) {
  const set = new Set();
  for (const row of config.playerLevels) {
    if (row.lvl <= level && row.vaseId) set.add(row.vaseId);
  }
  return [...set].sort((a, b) => a - b);
}

// 某朵花从 fromLvl 升到 toLvl 的累计成本（当前等级行语义：row.fLvl 行 = 从该级升到下一级）。
export function computeUpgradeCost(config, flowerId, fromLvl, toLvl) {
  const rows = config.levels.get(flowerId) || [];
  let essence = 0;
  let gold = 0;
  const steps = [];
  for (let lvl = fromLvl; lvl < toLvl; lvl += 1) {
    const row = rows.find((r) => r.lvl === lvl);
    if (!row) throw new Error("缺少等级行 " + flowerId + " lvl " + lvl);
    essence += row.essenceCost;
    gold += row.goldCost;
    steps.push({ from: lvl, to: lvl + 1, essence: row.essenceCost, gold: row.goldCost });
  }
  return { flowerId, fromLvl, toLvl, essence, gold, steps };
}

// 花的当日产出/耗水/经验/精华（按等级行）。
export function flowerDailyStats(config, flowerId, lvl) {
  const base = config.flowers.get(flowerId);
  const row = (config.levels.get(flowerId) || []).find((r) => r.lvl === lvl);
  if (!base || !row) throw new Error("缺少花配置 " + flowerId + " lvl " + lvl);
  const harvestsPerDay = 86400 / row.cdSeconds;
  const flowersPerDay = harvestsPerDay * row.cropGets;
  const waterPerDay = 86400 / (row.cdSeconds * row.frequencys);
  return {
    harvestsPerDay,
    flowersPerDay,
    waterPerDay,
    goldOrderPerDay: flowersPerDay * base.gld,
    harvestExpPerDay: flowersPerDay * row.harvestExp,
    goldPerDrop: row.frequencys * row.cropGets * base.gld,
    flowersPerDrop: row.frequencys * row.cropGets,
    goldPerDropWater: base.gld * row.frequencys * row.cropGets,
    waterPerPlotDay: waterPerDay,
    gld: base.gld,
    exp: base.exp,
    harvestExp: row.harvestExp,
    cd: row.cdSeconds,
    crop: row.cropGets,
    freq: row.frequencys,
  };
}

// 培育缺料：按当前背包库存算每朵新花还缺哪些材料（与 status 缺失清单同口径）。
export function computeCultivationNeeds(config, materialsBag, baselineMaterials = null) {
  const bag = { ...materialsBag };
  const needs = [];
  for (const flowerId of CULTIVATION_LINE) {
    const flower = config.flowers.get(flowerId);
    const missing = {};
    for (const cost of flower.culCost) {
      const have = toNumber(bag[cost.itemId], 0);
      if (have < cost.qty) missing[cost.itemId] = cost.qty - have;
    }
    needs.push({
      flowerId,
      culTimeSeconds: flower.culTimeSeconds,
      culCost: flower.culCost,
      missing,
      missingBaseGold: Object.entries(missing).reduce((s, [id, qty]) => s + qty * (config.materialShop.baseCostByItem.get(Number(id)) || 0), 0),
      alreadyInBag: baselineMaterials ? Object.entries(missing).filter(([id]) => (bag[id] || 0) > 0) : undefined,
    });
  }
  return needs;
}

// 从 9905 garden-status.json 抽出的去敏基线（不保存账号、路径、原始请求）。
export function loadBaselineState(statusPath, config) {
  const status = JSON.parse(fs.readFileSync(statusPath, "utf8"));
  const lr = status.measurements?.lastRound || {};
  const startEss = lr.start?.essences || {};
  const endEss = lr.end?.essences || startEss;
  const endMats = lr.end?.materials || lr.start?.materials || {};
  const flowers = {};
  for (const row of status.inventorySorted || []) {
    if (!row.flowerId) continue;
    flowers[row.flowerId] = { lvl: toNumber(row.lvl, 1), count: toNumber(row.count, 0) };
  }
  const essences = {};
  for (const flowerId of CULTIVATION_LINE) {
    const eliteId = config.flowers.get(flowerId)?.eliteId;
    if (eliteId) essences[String(eliteId)] = toNumber(endEss[String(eliteId)], 0);
  }
  const essencesByFlower = {};
  for (const id of CULTIVATED_FLOWERS) {
    const eliteId = config.flowers.get(id)?.eliteId;
    essencesByFlower[id] = toNumber(endEss[String(eliteId)], 0);
  }
  const materials = {};
  for (const id of config.materialShop.allMaterialIds) materials[id] = toNumber(endMats[String(id)], 0);
  const level = toNumber(status.accountLevel?.level, 15);
  const exp = toNumber(status.accountLevel?.currentExp, 0);
  const updatedAtMs = Date.parse(String(status.updatedAt || "").replace(" ", "T") + "+08:00");
  let doubleGoldUntilMs = null;
  const eTimeMs = Number(status.resources?.doubleGold?.eTimeMs);
  const gateTimeMs = Date.parse(String(status.flowerRack?.doubleGoldGate?.eTime || ""));
  const gateRemainingMs = Number(status.flowerRack?.doubleGoldGate?.remainingMs);
  if (Number.isFinite(eTimeMs) && eTimeMs > 0) doubleGoldUntilMs = eTimeMs;
  else if (Number.isFinite(gateTimeMs) && gateTimeMs > 0) doubleGoldUntilMs = gateTimeMs;
  else if (Number.isFinite(gateRemainingMs) && gateRemainingMs >= 0) doubleGoldUntilMs = updatedAtMs + gateRemainingMs;
  const racksOwned = (status.flowerRack?.rows || []).length || 2;
  const landRows = status.landRows || [];
  // 测量：每花每次收获的精华实测掉率（4 天累计量 / 收获次数）。
  const dropRateByFlower = {};
  for (const row of status.measurements?.byFlower || []) {
    const fid = toNumber(row.flowerId);
    if (!fid) continue;
    const prev = dropRateByFlower[fid] || { amount: 0, harvests: 0 };
    prev.amount += toNumber(row.essenceDropAmount, 0);
    prev.harvests += toNumber(row.harvestCount, 0);
    dropRateByFlower[fid] = prev;
  }
  const essenceDropPerHarvest = {};
  for (const [fid, v] of Object.entries(dropRateByFlower)) {
    essenceDropPerHarvest[Number(fid)] = v.harvests > 0 ? v.amount / v.harvests : null;
  }
  return {
    sourceUpdatedAt: status.updatedAt,
    updatedAtMs,
    doubleGoldUntilMs: Number.isFinite(doubleGoldUntilMs) ? doubleGoldUntilMs : null,
    accountLevel: level,
    exp,
    gold: toNumber(status.resources?.goldCount, 0),
    yuanbao: toNumber(status.resources?.yuanbaoCount, 0),
    water: toNumber(status.resources?.waterDropCount, 0),
    waterCap: config.water.naturalCap,
    flowerCoin: toNumber(status.resources?.flowerShopCoinCount, 0),
    pearl: toNumber(status.resources?.pearlCount, 0),
    flowers,
    essencesByFlower,
    essences,
    materials,
    totalPlots: landRows.length || 20,
    racksOwned,
    rackRows: (status.flowerRack?.rows || []).map((r) => ({ rackId: r.rackId, state: r.state, artId: r.artId, num: r.num })),
    artInventory: Object.fromEntries((status.flowerArtInventory?.rows || []).map((r) => [String(r.artId), toNumber(r.artCount, 0)])),
    mainTask: {
      taskId: status.mainTasks?.taskId ?? null,
      curValue: status.mainTasks?.curValue ?? null,
      targetValue: status.mainTasks?.targetValue ?? null,
      desc: status.mainTasks?.desc ?? null,
    },
    daily: {
      residentDone: toNumber(status.ordinaryResidentOrders?.completedCount ?? status.ordinaryResidentOrders?.todayCount, 0),
      residentTarget: toNumber(status.ordinaryResidentOrders?.dailyTarget, 200),
      customerDone: toNumber(status.customerOrders?.todayCompletedCount ?? status.customerOrders?.completedCount ?? 4, 4),
    },
    essenceDropPerHarvest,
    measurements: {
      harvestActions: toNumber(status.measurements?.totals?.harvestActions, 0),
      observationDays: toNumber(status.measurements?.observation?.days, 0),
      essenceDropAmount: Object.fromEntries(Object.entries(status.measurements?.totals?.essenceDrops || {}).map(([k, v]) => [k, toNumber(v.amount, 0)])),
    },
    vault: { essenceDropRaw: dropRateByFlower },
  };
}

export function resolveEffectiveEssenceDropRates(baseline, config, fallback = {}) {
  const out = {};
  for (const id of [...CULTIVATED_FLOWERS, ...CULTIVATION_LINE]) {
    const measured = baseline.essenceDropPerHarvest?.[id];
    if (measured != null && measured > 0) out[id] = measured;
    else if (fallback[id] != null) out[id] = fallback[id];
    else out[id] = 0.6; // 未测得的新花：按已培育花均值 0.6 作为假设，敏感性 ±50%
  }
  return out;
}
