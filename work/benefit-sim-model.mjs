// 六项材料/资源决策：确定性日级仿真 + 模拟退火/贪心局部搜索 + 敏感性。
// 所有价格、产出、时间来自 benefit-sim-config.mjs 读取的真实配置；状态来自 9905 实测快照（去敏）。
// 目标函数：期末「可支配财富 + 进度」加权，权重均可通过 options.weights 覆盖（见 plan.md §4）。

import {
  CULTIVATED_FLOWERS,
  CULTIVATION_LINE,
  flowerDailyStats,
  vasesOwnedAtLevel,
} from "./benefit-sim-config.mjs";

export const UPGRADE_ORDER = Object.freeze([23003, 23004, 23005, 23001, 23002, 23006]);
export const RACK_UNLOCK_CHOICES = Object.freeze([2, 4, 6]);
export const ALLOCATE_CHOICES = Object.freeze(["racks-first", "customer-first", "resident-first"]);
export const MATERIAL_MODE_CHOICES = Object.freeze(["targeted", "all", "none"]);
export const RESIDENT_TARGET_CHOICES = Object.freeze([60, 200, 1200]);

export const DEFAULT_WEIGHTS = Object.freeze({
  gold: 1,
  yuanbao: 100,
  water: 150,
  flowerCoin: 20,
  exp: 0.1,
  essence: 0,
  newFlower: 5000,
  material: 0,
  terminalFlower: 1,
  terminalArt: 1,
});

export const DEFAULT_SCENARIO = Object.freeze({
  priceScale: 1,
  essenceRateScale: 1,
  waterIncomeScale: 1,
  doubleGoldHoursPerDay: 0,
  todayDoubleGoldOff: false,
  residentTarget: null,
  customerGenScale: 1,
  shareReward: false,
  milestoneClaimable: true,
  customerGoldDouble: true,
  miscWaterPerDay: 20,
  freeSpeedUp: true,
});

const HOUR_MS = 3600000;
const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function createRng(seed = 20261221) {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clonePolicy(policy) {
  return {
    upgrades: { ...(policy.upgrades || {}) },
    plots: { ...(policy.plots || {}) },
    rackUnlock: policy.rackUnlock,
    rackArtId: policy.rackArtId ?? null,
    allocate: policy.allocate,
    materialMode: policy.materialMode,
    freeRefresh: policy.freeRefresh,
    residentTarget: policy.residentTarget,
    cultivation: [...(policy.cultivation || [])],
  };
}

export function currentUpgradeTargets(baseline) {
  const out = {};
  for (const id of CULTIVATED_FLOWERS) out[id] = baseline.flowers[id]?.lvl ?? 1;
  return out;
}

export function normalizePolicy(policy, config, baseline) {
  const p = clonePolicy(policy);
  const cur = currentUpgradeTargets(baseline);
  for (const id of CULTIVATED_FLOWERS) {
    const t = Number(p.upgrades[id] ?? cur[id]);
    p.upgrades[id] = [cur[id], 10, 11].includes(t) && t >= cur[id] ? t : cur[id];
  }
  for (const id of CULTIVATED_FLOWERS) p.plots[id] = Math.max(0, Math.floor(Number(p.plots[id] ?? 0)));
  const sum = CULTIVATED_FLOWERS.reduce((s, id) => s + p.plots[id], 0);
  if (sum > baseline.totalPlots) p.plotsInvalid = sum;
  p.rackUnlock = RACK_UNLOCK_CHOICES.includes(Number(p.rackUnlock)) ? Number(p.rackUnlock) : 2;
  p.rackArtId = p.rackArtId == null ? null : Number(p.rackArtId);
  p.allocate = ALLOCATE_CHOICES.includes(p.allocate) ? p.allocate : "racks-first";
  p.materialMode = MATERIAL_MODE_CHOICES.includes(p.materialMode) ? p.materialMode : "targeted";
  p.freeRefresh = clamp(Math.floor(Number(p.freeRefresh ?? 0)), 0, config.materialShop.freeRefreshesPerDay);
  p.residentTarget = RESIDENT_TARGET_CHOICES.includes(Number(p.residentTarget)) ? Number(p.residentTarget) : 200;
  const uniq = [...new Set((p.cultivation || []).map(Number))].filter((id) => CULTIVATION_LINE.includes(id));
  p.cultivation = [...uniq.filter((id) => id === 23007), ...uniq.filter((id) => id !== 23007)];
  return p;
}

export function baselinePolicy(config, baseline) {
  return normalizePolicy({
    upgrades: currentUpgradeTargets(baseline),
    plots: { 23001: 3, 23002: 3, 23003: 4, 23004: 3, 23005: 3, 23006: 4 },
    rackUnlock: 2,
    rackArtId: null,
    allocate: "customer-first",
    materialMode: "all",
    freeRefresh: 0,
    residentTarget: 200,
    cultivation: [],
  }, config, baseline);
}

export function greedyStartPolicy(config, baseline) {
  return normalizePolicy({
    upgrades: { 23001: 10, 23002: 10, 23003: 11, 23004: 11, 23005: 11, 23006: 10 },
    plots: { 23001: 0, 23002: 0, 23003: 4, 23004: 5, 23005: 5, 23006: 6 },
    rackUnlock: 6,
    rackArtId: 300107,
    allocate: "racks-first",
    materialMode: "targeted",
    freeRefresh: 3,
    residentTarget: 1200,
    cultivation: [23007, 23008, 23009, 23010, 23011, 23012, 23013, 23014],
  }, config, baseline);
}

function activeRecipes(config, cultivated, ownedVases, level) {
  const pool = config.arts.filter((a) => ownedVases.has(a.vaseId) && a.lvl <= level);
  const active = pool.filter((a) => a.flowers.every((f) => cultivated.has(f)));
  return { pool, active };
}

function applyUpgrades(config, state, policy) {
  const log = [];
  for (const id of UPGRADE_ORDER) {
    const target = policy.upgrades[id] || state.flowerLvls[id];
    let guard = 0;
    while (state.flowerLvls[id] < target && guard < 20) {
      guard += 1;
      const row = (config.levels.get(id) || []).find((r) => r.lvl === state.flowerLvls[id]);
      if (!row) break;
      if (state.essencesByFlower[id] + 1e-9 < row.essenceCost || state.gold + 1e-9 < row.goldCost) break;
      state.essencesByFlower[id] -= row.essenceCost;
      state.gold -= row.goldCost;
      state.flowerLvls[id] += 1;
      log.push({ flowerId: id, toLvl: state.flowerLvls[id], essence: row.essenceCost, gold: row.goldCost });
    }
  }
  return log;
}

function waterDay(config, state, scenario, consumption, frac) {
  const scale = scenario.waterIncomeScale;
  const misc = scenario.miscWaterPerDay * frac * scale;
  let base = state.water + misc;
  let wheel = 0;
  let free = 0;
  if (base - consumption < 16) {
    wheel = config.water.dailyWheelDrops * frac * scale;
    free = config.water.dailyFreeDrops * frac * scale;
    base += wheel + free;
  }
  let natural = 0;
  if (base - consumption < config.water.naturalCap) {
    natural = Math.min((86400 / config.water.naturalRestoreSeconds) * frac * scale, Math.max(0, config.water.naturalCap - (base - consumption)));
  }
  const available = base + natural;
  const factor = consumption > 0 ? Math.min(1, available / consumption) : 1;
  const used = consumption * factor;
  return { factor, used, end: Math.max(0, available - used), inflow: { misc, wheel, free, natural } };
}

function materialAcquire(config, state, policy, scenario, roundsToday, needsByItem) {
  const shop = config.materialShop;
  if (policy.materialMode === "none") return { goldSpent: 0, units: {}, rounds: 0 };
  if (policy.materialMode === "all") {
    const basket = shop.basketCostPerRound * scenario.priceScale;
    const wantRounds = roundsToday;
    const affordable = basket > 0 ? Math.floor(state.gold / basket) : 0;
    const rounds = Math.max(0, Math.min(Math.floor(wantRounds), affordable));
    state.gold -= rounds * basket;
    const units = {};
    for (const itemId of shop.allMaterialIds) {
      const u = rounds * (shop.unitsPerRoundByItem.get(itemId) || 0);
      if (u > 0) {
        state.materials[itemId] = (state.materials[itemId] || 0) + u;
        units[itemId] = u;
      }
    }
    return { goldSpent: rounds * basket, units, rounds };
  }
  const planNeeds = needsByItem || {};
  let planCost = 0;
  const raw = [];
  for (const [itemIdStr, need] of Object.entries(planNeeds)) {
    const itemId = Number(itemIdStr);
    const have = state.materials[itemId] || 0;
    const missing = Math.max(0, need - have);
    if (missing <= 0) continue;
    const expected = roundsToday * (shop.unitsPerRoundByItem.get(itemId) || 0);
    const units = Math.min(missing, expected);
    if (units <= 0) continue;
    const cost = units * (shop.baseCostByItem.get(itemId) || 0) * scenario.priceScale;
    raw.push({ itemId, units, cost });
    planCost += cost;
  }
  const affordableFactor = planCost > state.gold && planCost > 0 ? state.gold / planCost : 1;
  let goldSpent = 0;
  const units = {};
  for (const item of raw) {
    const u = item.units * affordableFactor;
    const c = item.cost * affordableFactor;
    if (u <= 0) continue;
    state.materials[item.itemId] = (state.materials[item.itemId] || 0) + u;
    units[item.itemId] = u;
    goldSpent += c;
  }
  state.gold -= goldSpent;
  return { goldSpent, units, rounds: roundsToday, affordableFactor };
}

function consumeCultivationMaterials(config, state, flowerId) {
  const flower = config.flowers.get(flowerId);
  for (const cost of flower.culCost) {
    if ((state.materials[cost.itemId] || 0) + 1e-9 < cost.qty) return false;
  }
  for (const cost of flower.culCost) state.materials[cost.itemId] -= cost.qty;
  return true;
}

function planMaterialNeeds(config, state, baseline, policy) {
  const needs = {};
  const bag = { ...state.materials };
  for (const flowerId of policy.cultivation) {
    if (state.cultivated.has(flowerId)) continue;
    if (flowerId === 23007 && baseline.mainTask?.taskId === 420001) continue;
    const flower = config.flowers.get(flowerId);
    for (const cost of flower.culCost) {
      const have = bag[cost.itemId] || 0;
      if (have < cost.qty) {
        const need = cost.qty - have;
        needs[cost.itemId] = (needs[cost.itemId] || 0) + need;
        bag[cost.itemId] = cost.qty;
      }
    }
  }
  return needs;
}

function simulateCore(config, baseline, policyInput, options = {}) {
  const w = { ...DEFAULT_WEIGHTS, ...(options.weights || {}) };
  const sc = { ...DEFAULT_SCENARIO, ...(options.scenario || {}) };
  const days = options.days ?? 7;
  const policy = normalizePolicy(policyInput, config, baseline);
  const log = { days: [], upgrades: [], cultivations: [], materialSpend: 0, rackGold: 0, residentGold: 0, customerGold: 0, residentOrders: 0, customerOrders: 0, rackArts: 0, harvestFlowers: 0, harvestExp: 0, shareRewards: 0 };
  const start = baseline.updatedAtMs;
  const localMidnight = new Date(start + 8 * HOUR_MS);
  const day0End = Date.UTC(localMidnight.getUTCFullYear(), localMidnight.getUTCMonth(), localMidnight.getUTCDate() + 1) - 8 * HOUR_MS;
  const hoursToday = Math.max(0.01, (day0End - start) / HOUR_MS);
  const doubleUntil = sc.todayDoubleGoldOff ? start : (baseline.doubleGoldUntilMs != null && Number.isFinite(baseline.doubleGoldUntilMs) ? Math.max(start, baseline.doubleGoldUntilMs) : start);

  const state = {
    gold: baseline.gold,
    yuanbao: baseline.yuanbao,
    water: baseline.water,
    flowerCoin: baseline.flowerCoin,
    exp: baseline.exp,
    level: baseline.accountLevel,
    totalExpGained: 0,
    flowerLvls: Object.fromEntries(CULTIVATED_FLOWERS.map((id) => [id, baseline.flowers[id]?.lvl ?? 1])),
    flowers: Object.fromEntries(CULTIVATED_FLOWERS.map((id) => [id, baseline.flowers[id]?.count ?? 0])),
    essencesByFlower: Object.fromEntries(CULTIVATED_FLOWERS.map((id) => [id, baseline.essencesByFlower?.[id] ?? 0])),
    newEssencesByFlower: Object.fromEntries(CULTIVATION_LINE.map((id) => [id, baseline.essences?.[String(config.flowers.get(id).eliteId)] ?? 0])),
    materials: { ...baseline.materials },
    cultivated: new Set(CULTIVATED_FLOWERS),
    cultivatedNew: new Set(),
    racksOwned: Math.min(baseline.racksOwned ?? 2, 2),
    rackUnlockPaid: 0,
    waterInflow: { misc: 0, wheel: 0, free: 0, natural: 0 },
    ordersCumulative: 0,
  };
  const dropRates = {};
  for (const id of CULTIVATED_FLOWERS) dropRates[id] = (baseline.essenceDropPerHarvest?.[id] ?? 0.6) * sc.essenceRateScale;
  for (const id of CULTIVATION_LINE) dropRates[id] = 0.6 * sc.essenceRateScale;

  let racks = Math.min(baseline.racksOwned ?? 2, 2);
  if (policy.rackUnlock >= 4 && state.gold >= 2000) { state.gold -= 2000; state.rackUnlockPaid += 2000; racks = 4; }
  if (policy.rackUnlock >= 6 && racks >= 4 && state.gold >= 10000) { state.gold -= 10000; state.rackUnlockPaid += 10000; racks = 6; }
  state.racksOwned = racks;

  let currentCultivation = null;
  let claimedFree23007 = false;
  if (policy.cultivation.includes(23007) && baseline.mainTask?.taskId === 420001) {
    claimedFree23007 = true;
    state.cultivated.add(23007);
    state.cultivatedNew.add(23007);
    log.cultivations.push({ day: 0, flowerId: 23007, freeClaim: true });
  }

  const ownedVases = new Set(vasesOwnedAtLevel(config, baseline.accountLevel));
  if (ownedVases.size === 0) for (const v of [3001, 3002, 3003]) ownedVases.add(v);

  let prevEnd = start;
  for (let day = 0; day < days; day += 1) {
    const dayStartMs = day === 0 ? start : prevEnd;
    const hours = day === 0 ? hoursToday : 24;
    const frac = hours / 24;
    const dayEndMs = dayStartMs + hours * HOUR_MS;
    prevEnd = dayEndMs;
    const dayDoubleHours = day === 0 ? clamp((doubleUntil - dayStartMs) / HOUR_MS, 0, hours) : Math.min(hours, sc.doubleGoldHoursPerDay);
    const dayGoldMult = 1 + clamp(dayDoubleHours / hours, 0, 1);
    const dayLog = { day, hours: round(hours, 2), dayGoldMult: round(dayGoldMult, 3), upgrades: [], material: null, cultivation: [], harvest: null, rack: null, customer: null, resident: null, water: null };

    const ups = applyUpgrades(config, state, policy);
    if (ups.length) { log.upgrades.push(...ups.map((u) => ({ day, ...u }))); dayLog.upgrades = ups; }

    const autoRoundsToday = (config.materialShop.autoRoundsPerDay * hours) / 24;
    const roundsToday = autoRoundsToday + policy.freeRefresh;
    const needs = planMaterialNeeds(config, state, baseline, policy);
    const mat = materialAcquire(config, state, policy, sc, roundsToday, needs);
    log.materialSpend += mat.goldSpent;
    dayLog.material = { mode: policy.materialMode, rounds: round(roundsToday, 2), goldSpent: round(mat.goldSpent, 1), units: Object.fromEntries(Object.entries(mat.units).map(([k, v]) => [k, round(v, 2)])) };

    let availHours = hours;
    let guard = 0;
    while (guard < 20) {
      guard += 1;
      if (!currentCultivation) {
        const nextId = policy.cultivation.find((id) => !state.cultivated.has(id));
        if (!nextId) break;
        if (!consumeCultivationMaterials(config, state, nextId)) break;
        currentCultivation = { flowerId: nextId, remainingSec: config.flowers.get(nextId).culTimeSeconds };
      }
      const needHours = currentCultivation.remainingSec / 3600;
      if (needHours <= availHours + 1e-9) {
        availHours -= needHours;
        const finishedId = currentCultivation.flowerId;
        currentCultivation = null;
        state.cultivated.add(finishedId);
        state.cultivatedNew.add(finishedId);
        if (sc.shareReward) {
          state.gold += 1000;
          state.yuanbao += 5;
          state.newEssencesByFlower[finishedId] = (state.newEssencesByFlower[finishedId] ?? 0) + 1;
          log.shareRewards += 1;
        }
        log.cultivations.push({ day, flowerId: finishedId, atMs: round(dayEndMs - availHours * HOUR_MS, 0) });
        dayLog.cultivation.push({ flowerId: finishedId, remainingHoursAfter: round(availHours, 2) });
      } else {
        currentCultivation.remainingSec -= availHours * 3600;
        break;
      }
    }

    let consumption = 0;
    const pot = {};
    for (const id of CULTIVATED_FLOWERS) {
      const n = policy.plots[id] || 0;
      if (!n) continue;
      const stats = flowerDailyStats(config, id, state.flowerLvls[id]);
      pot[id] = { plots: n, stats, flowers: n * stats.flowersPerDay * frac, exp: n * stats.flowersPerDay * stats.harvestExp * frac, events: n * stats.harvestsPerDay * frac };
      consumption += n * stats.waterPerDay * frac;
    }
    const wb = waterDay(config, state, sc, consumption, frac);
    state.water = wb.end;
    for (const k of Object.keys(state.waterInflow)) state.waterInflow[k] += wb.inflow[k];
    const factor = wb.factor;
    const produced = {};
    for (const id of CULTIVATED_FLOWERS) {
      if (!pot[id]) continue;
      const fl = pot[id].flowers * factor;
      const ev = pot[id].events * factor;
      const ex = pot[id].exp * factor;
      produced[id] = { flowers: fl, events: ev, exp: ex };
      state.flowers[id] = (state.flowers[id] || 0) + fl;
      state.essencesByFlower[id] += ev * dropRates[id];
      state.exp += ex;
      state.totalExpGained += ex;
      log.harvestFlowers += fl;
      log.harvestExp += ex;
    }
    dayLog.water = { consumption: round(consumption, 1), factor: round(factor, 3), end: round(wb.end, 1), inflow: Object.fromEntries(Object.entries(wb.inflow).map(([k, v]) => [k, round(v, 1)])) };
    dayLog.harvest = { flowers: round(Object.values(produced).reduce((s, p) => s + p.flowers, 0), 1), exp: round(Object.values(produced).reduce((s, p) => s + p.exp, 0), 1) };

    const { pool, active } = activeRecipes(config, state.cultivated, ownedVases, state.level);
    const inv = () => state.flowers;
    const applyRacks = () => {
      if (!policy.rackArtId) return { arts: 0, gold: 0 };
      const art = active.find((a) => a.id === policy.rackArtId);
      if (!art || !art.sPrice) return { arts: 0, gold: 0 };
      const groupsPerRack = Math.min(config.racks.groupsPerDay, Math.floor((hours * 60) / config.racks.groupMinutes + 1e-9));
      const totalGroups = groupsPerRack * state.racksOwned;
      const doubleGroups = Math.min(totalGroups, Math.floor((dayDoubleHours * 60) / config.racks.groupMinutes + 1e-9) * state.racksOwned);
      const capacityArts = totalGroups * config.racks.groupSize;
      let arts = capacityArts;
      for (const f of art.flowers) arts = Math.min(arts, Math.floor((inv()[f] || 0) + 1e-9));
      arts = Math.max(0, Math.floor(arts));
      for (const f of art.flowers) inv()[f] -= arts;
      const effMult = totalGroups > 0 ? (doubleGroups * 2 + (totalGroups - doubleGroups)) / totalGroups : 1;
      const gold = arts * art.sPrice * effMult;
      state.gold += gold;
      log.rackGold += gold;
      log.rackArts += arts;
      return { arts, gold: round(gold, 1), effMult: round(effMult, 3), capacityArts, recipe: art.id };
    };
    const applyCustomer = () => {
      if (active.length === 0) return { orders: 0, items: 0, gold: 0, exp: 0, coin: 0 };
      const generated = Math.min(350, 350 * frac * sc.customerGenScale);
      const accepted = Math.min(config.orders.customer.perDayCap, Math.floor(generated * (active.length / Math.max(1, pool.length))));
      const itemsWanted = accepted * config.orders.customer.expectedItemsPerOrder;
      const countByFlower = new Map();
      for (const a of active) for (const f of a.flowers) countByFlower.set(f, (countByFlower.get(f) || 0) + 1);
      let scale = 1;
      for (const [f, count] of countByFlower) {
        const need = itemsWanted * ((3 * count) / active.length);
        if (need > 0) scale = Math.min(scale, (inv()[f] || 0) / need);
      }
      scale = clamp(scale, 0, 1);
      const items = itemsWanted * scale;
      const orders = accepted * scale;
      for (const [f, count] of countByFlower) inv()[f] -= items * ((3 * count) / active.length);
      let unitGold = 0, unitExp = 0, unitCoin = 0;
      for (const a of active) {
        unitGold += (a.cPrice["11"] || 0) / active.length;
        unitExp += (a.cPrice["2"] || 0) / active.length;
        unitCoin += (a.cPrice["1002"] || 0) / active.length;
      }
      const goldMult = sc.customerGoldDouble ? dayGoldMult : 1;
      const gold = items * unitGold * goldMult;
      const exp = items * unitExp;
      const coin = items * unitCoin;
      state.gold += gold; state.exp += exp; state.totalExpGained += exp; state.flowerCoin += coin;
      log.customerGold += gold; log.customerOrders += orders;
      return { orders: round(orders, 2), items: round(items, 2), gold: round(gold, 1), exp: round(exp, 1), coin: round(coin, 1), accepted, activeRecipes: active.length, poolSize: pool.length, scale: round(scale, 3) };
    };
    const applyResident = () => {
      const target = sc.residentTarget ?? policy.residentTarget ?? 200;
      let allowed;
      if (day === 0) allowed = Math.max(0, Math.floor(target - (baseline.daily?.residentDone ?? 0)));
      else allowed = Math.min(target, config.orders.resident.dailyMax);
      allowed = Math.min(allowed, Math.floor(config.orders.resident.slotsPerHour * hours));
      const flowersLeft = CULTIVATED_FLOWERS.reduce((s, id) => s + (inv()[id] || 0), 0);
      const feasible = Math.floor(flowersLeft / config.orders.resident.flowersPerOrder);
      const orders = Math.max(0, Math.min(allowed, feasible));
      let need = orders * config.orders.resident.flowersPerOrder;
      const order = [...CULTIVATED_FLOWERS].sort((a, b) => {
        const va = config.flowers.get(a).gld * dayGoldMult + config.flowers.get(a).exp * w.exp;
        const vb = config.flowers.get(b).gld * dayGoldMult + config.flowers.get(b).exp * w.exp;
        return vb - va;
      });
      let gold = 0, exp = 0, used = 0;
      for (const f of order) {
        if (need <= 0) break;
        const take = Math.min(inv()[f] || 0, need);
        inv()[f] -= take; need -= take; used += take;
        gold += take * config.flowers.get(f).gld * dayGoldMult;
        exp += take * config.flowers.get(f).exp;
      }
      state.gold += gold; state.exp += exp; state.totalExpGained += exp; state.ordersCumulative += orders;
      log.residentGold += gold; log.residentOrders += orders;
      return { orders, used: round(used, 1), gold: round(gold, 1), exp: round(exp, 1), allowed, target };
    };

    if (policy.allocate === "racks-first") { dayLog.rack = applyRacks(); dayLog.customer = applyCustomer(); dayLog.resident = applyResident(); }
    else if (policy.allocate === "customer-first") { dayLog.customer = applyCustomer(); dayLog.rack = applyRacks(); dayLog.resident = applyResident(); }
    else { dayLog.resident = applyResident(); dayLog.customer = applyCustomer(); dayLog.rack = applyRacks(); }

    // 居民单里程碑（2026-12-21 口径更正：可领；每档 typeNum×itemNum 件随机农场材料，22 种材料池按期望均摊）
    if (sc.milestoneClaimable) {
      const todayCount = (day === 0 ? (baseline.daily?.residentDone ?? 0) : 0) + dayLog.resident.orders;
      let units = 0;
      const tiers = [];
      for (const m of config.orders.milestones || []) {
        if (todayCount >= m.target) { units += m.typeNum * m.itemNum; tiers.push(m.target); }
      }
      if (units > 0) {
        const itemPool = [...new Set([...(config.orders.milestones[3]?.items || []), ...(config.orders.milestones[0]?.items || [])])];
        const ids = itemPool.length ? itemPool : config.materialShop.allMaterialIds;
        const perItem = units / ids.length;
        for (const id of ids) state.materials[id] = (state.materials[id] || 0) + perItem;
        log.milestoneUnits = (log.milestoneUnits || 0) + units;
        dayLog.milestones = { todayOrders: round(todayCount, 1), tiers, expectedMaterialUnits: units, perMaterialItem: round(perItem, 3), poolSize: ids.length };
      }
    }

    let guardLvl = 0;
    while (guardLvl < 5) {
      guardLvl += 1;
      const need = config.playerLevels.find((l) => l.lvl === state.level)?.exp;
      if (need == null || state.exp < need) break;
      state.exp -= need;
      state.level += 1;
      dayLog.levelUp = state.level;
    }
    log.days.push(dayLog);
  }

  const essenceTotal = CULTIVATED_FLOWERS.reduce((s, id) => s + state.essencesByFlower[id], 0) + CULTIVATION_LINE.reduce((s, id) => s + (state.newEssencesByFlower[id] || 0), 0);
  const materialTotal = Object.values(state.materials).reduce((s, v) => s + v, 0);
  const leftoverFlowersValue = CULTIVATED_FLOWERS.reduce((s, id) => s + (state.flowers[id] || 0) * config.flowers.get(id).gld, 0);
  const artInventoryValue = Object.entries(baseline.artInventory || {}).reduce((s, [idStr, count]) => {
    const art = config.arts.find((a) => a.id === Number(idStr));
    return s + (art?.sPrice || 0) * count * w.terminalArt;
  }, 0);
  const score = state.gold + w.yuanbao * state.yuanbao + w.water * state.water + w.flowerCoin * state.flowerCoin + w.exp * state.totalExpGained + w.essence * essenceTotal + w.newFlower * state.cultivatedNew.size + w.material * materialTotal + w.terminalFlower * leftoverFlowersValue + artInventoryValue;
  const metrics = {
    score: round(score, 1),
    scoreParts: {
      gold: round(state.gold, 1), yuanbao: round(w.yuanbao * state.yuanbao, 1), water: round(w.water * state.water, 1),
      flowerCoin: round(w.flowerCoin * state.flowerCoin, 1), exp: round(w.exp * state.totalExpGained, 1),
      essence: round(w.essence * essenceTotal, 1), newFlower: round(w.newFlower * state.cultivatedNew.size, 1),
      material: round(w.material * materialTotal, 1), leftoverFlowers: round(w.terminalFlower * leftoverFlowersValue, 1), artInventory: round(artInventoryValue, 1),
    },
    terminal: {
      gold: round(state.gold, 1), yuanbao: round(state.yuanbao, 1), water: round(state.water, 1), flowerCoin: round(state.flowerCoin, 1),
      exp: round(state.exp, 1), level: state.level, totalExpGained: round(state.totalExpGained, 1),
      essencesByFlower: Object.fromEntries(CULTIVATED_FLOWERS.map((id) => [id, round(state.essencesByFlower[id], 2)])),
      leftoverFlowers: Object.fromEntries(CULTIVATED_FLOWERS.map((id) => [id, round(state.flowers[id] || 0, 1)])),
      flowerLvls: { ...state.flowerLvls }, cultivatedNew: [...state.cultivatedNew].sort((a, b) => a - b), cultivatedCount: state.cultivated.size,
      materialsTotal: round(materialTotal, 2), materials: Object.fromEntries(Object.entries(state.materials).filter(([, v]) => v > 0.01).map(([k, v]) => [k, round(v, 2)])),
      racks: state.racksOwned, rackUnlockPaid: state.rackUnlockPaid,
    },
    flows: {
      materialSpend: round(log.materialSpend, 1), rackGold: round(log.rackGold, 1), residentGold: round(log.residentGold, 1), customerGold: round(log.customerGold, 1),
      residentOrders: round(log.residentOrders, 1), customerOrders: round(log.customerOrders, 2), rackArts: log.rackArts, harvestFlowers: round(log.harvestFlowers, 1),
      upgrades: log.upgrades, cultivations: log.cultivations, waterInflow: Object.fromEntries(Object.entries(state.waterInflow).map(([k, v]) => [k, round(v, 1)])),
      shareRewards: log.shareRewards, milestoneUnits: log.milestoneUnits || 0,
    },
    days: log.days,
    policy,
  };
  return metrics;
}

export function simulate(config, baseline, policy, options = {}) {
  return simulateCore(config, baseline, policy, options);
}

function mutatePolicy(policy, config, baseline, rng) {
  const p = clonePolicy(policy);
  const r = rng();
  const plotsSum = () => CULTIVATED_FLOWERS.reduce((s, id) => s + (p.plots[id] || 0), 0);
  if (r < 0.22) {
    const id = CULTIVATED_FLOWERS[Math.floor(rng() * CULTIVATED_FLOWERS.length)];
    const opts = [0, 10, 11];
    p.upgrades[id] = opts[Math.floor(rng() * opts.length)];
  } else if (r < 0.44) {
    const from = rng() < 0.25 ? "idle" : CULTIVATED_FLOWERS[Math.floor(rng() * CULTIVATED_FLOWERS.length)];
    const to = CULTIVATED_FLOWERS[Math.floor(rng() * CULTIVATED_FLOWERS.length)];
    if (from === "idle") {
      if (plotsSum() < baseline.totalPlots) p.plots[to] = (p.plots[to] || 0) + 1;
    } else if ((p.plots[from] || 0) > 0 && from !== to) {
      p.plots[from] -= 1; p.plots[to] = (p.plots[to] || 0) + 1;
    }
  } else if (r < 0.54) {
    p.rackUnlock = RACK_UNLOCK_CHOICES[Math.floor(rng() * RACK_UNLOCK_CHOICES.length)];
  } else if (r < 0.64) {
    const eligible = config.arts.filter((a) => [3001, 3002, 3003].includes(a.vaseId) && a.lvl <= 15);
    p.rackArtId = eligible[Math.floor(rng() * eligible.length)].id;
  } else if (r < 0.72) {
    if (rng() < 0.45) p.residentTarget = RESIDENT_TARGET_CHOICES[Math.floor(rng() * RESIDENT_TARGET_CHOICES.length)];
    else p.allocate = ALLOCATE_CHOICES[Math.floor(rng() * ALLOCATE_CHOICES.length)];
  } else if (r < 0.84) {
    p.materialMode = MATERIAL_MODE_CHOICES[Math.floor(rng() * MATERIAL_MODE_CHOICES.length)];
    p.freeRefresh = Math.floor(rng() * (config.materialShop.freeRefreshesPerDay + 1));
  } else {
    const q = [...p.cultivation];
    const op = rng();
    if (op < 0.35) {
      const id = CULTIVATION_LINE[Math.floor(rng() * CULTIVATION_LINE.length)];
      if (q.includes(id)) q.splice(q.indexOf(id), 1); else q.push(id);
    } else if (op < 0.7 && q.length >= 2) {
      const i = Math.floor(rng() * q.length); const j = Math.floor(rng() * q.length);
      [q[i], q[j]] = [q[j], q[i]];
    } else {
      q.sort(() => rng() - 0.5);
    }
    p.cultivation = [...new Set(q)].sort((a, b) => (a === 23007 ? -1 : b === 23007 ? 1 : a - b));
  }
  return p;
}

export function optimizePolicy(config, baseline, options = {}) {
  const iterations = options.iterations ?? 1400;
  const restarts = options.restarts ?? 2;
  const seed = options.seed ?? 20261221;
  const rng = createRng(seed);
  const startPolicy = options.startPolicy ?? greedyStartPolicy(config, baseline);
  const basePolicy = baselinePolicy(config, baseline);
  const baseMetrics = simulate(config, baseline, basePolicy, options);
  let best = { policy: normalizePolicy(startPolicy, config, baseline), metrics: null };
  best.metrics = simulate(config, baseline, best.policy, options);
  const history = [];
  for (let restart = 0; restart < restarts; restart += 1) {
    let cur = restart === 0 ? clonePolicy(best.policy) : normalizePolicy(mutatePolicy(greedyStartPolicy(config, baseline), config, baseline, rng), config, baseline);
    if (cur.plotsInvalid) cur = normalizePolicy(greedyStartPolicy(config, baseline), config, baseline);
    let curM = simulate(config, baseline, cur, options);
    let localBest = { policy: cur, metrics: curM };
    const t0 = Math.max(2000, Math.abs(curM.score) * 0.03);
    const t1 = 50;
    for (let i = 0; i < iterations; i += 1) {
      const T = t0 * (t1 / t0) ** (i / Math.max(1, iterations - 1));
      let cand = normalizePolicy(mutatePolicy(cur, config, baseline, rng), config, baseline);
      if (cand.plotsInvalid) continue;
      const cm = simulate(config, baseline, cand, options);
      const delta = cm.score - curM.score;
      if (delta >= 0 || rng() < Math.exp(delta / T)) { cur = cand; curM = cm; }
      if (cm.score > localBest.metrics.score) localBest = { policy: cand, metrics: cm };
      if (i % 200 === 0) history.push({ restart, iter: i, bestScore: round(localBest.metrics.score, 1) });
    }
    if (localBest.metrics.score > best.metrics.score) best = { policy: normalizePolicy(localBest.policy, config, baseline), metrics: localBest.metrics };
  }
  return {
    best,
    baseline: baseMetrics,
    start: { policy: normalizePolicy(startPolicy, config, baseline), metrics: simulate(config, baseline, startPolicy, options) },
    history,
    meta: { iterations, restarts, seed, days: options.days ?? 7 },
  };
}

export function ablationAnalysis(config, baseline, bestPolicy, options = {}) {
  const base = simulate(config, baseline, bestPolicy, options);
  const current = currentUpgradeTargets(baseline);
  const cases = [
    { key: "no-upgrade", label: "不升级（保持当前等级）", patch: { upgrades: current } },
    { key: "no-rack-auto", label: "关花架自动选艺（只保留 2 架、不上架）", patch: { rackArtId: null, rackUnlock: 2 } },
    { key: "racks-2-only", label: "只开 2 架（不开 3–6 号架）", patch: { rackUnlock: 2 } },
    { key: "plots-baseline", label: "种地不改（20 块按现状混种）", patch: { plots: baselinePolicy(config, baseline).plots } },
    { key: "no-cultivation", label: "不培育新花（不领 23007、不培育）", patch: { cultivation: [] } },
    { key: "material-all", label: "材料改回买全篮、不免费刷新", patch: { materialMode: "all", freeRefresh: 0 } },
    { key: "material-none", label: "完全不买材料", patch: { materialMode: "none" } },
    { key: "allocate-resident-first", label: "花先交居民单（花架/顾客单靠后）", patch: { allocate: "resident-first" } },
  ];
  const rows = cases.map((c) => {
    const policy = normalizePolicy({ ...bestPolicy, ...c.patch }, config, baseline);
    if (policy.plotsInvalid) return { key: c.key, label: c.label, score: null, delta: null, note: "plotInvariant" };
    const m = simulate(config, baseline, policy, options);
    return { key: c.key, label: c.label, score: m.score, delta: round(m.score - base.score, 1), gold: m.terminal.gold, newFlowers: m.terminal.cultivatedNew.length, rackArts: m.flows.rackArts, materialSpend: m.flows.materialSpend };
  });
  return { baseScore: base.score, rows };
}

export function sensitivityAnalysis(config, baseline, options = {}) {
  const scenarios = [
    { key: "base", label: "基准（实测状态 + 配置上限口径）", scenario: {}, weights: {} },
    { key: "price-high", label: "材料价格 +20%", scenario: { priceScale: 1.2 }, weights: {} },
    { key: "price-low", label: "材料价格 −20%", scenario: { priceScale: 0.8 }, weights: {} },
    { key: "essence-low", label: "精华掉率 −50%", scenario: { essenceRateScale: 0.5 }, weights: {} },
    { key: "essence-high", label: "精华掉率 ×2", scenario: { essenceRateScale: 2 }, weights: {} },
    { key: "water-low", label: "水滴补给只有上限的 50%", scenario: { waterIncomeScale: 0.5 }, weights: {} },
    { key: "water-lazy", label: "水滴补给按懒领取（≈实际 50/日）", scenario: { waterIncomeScale: 0.12 }, weights: {} },
    { key: "double-daily", label: "未来每日有 4 小时双倍金币", scenario: { doubleGoldHoursPerDay: 4 }, weights: {} },
    { key: "no-double-today", label: "今天剩余双倍窗口也不生效", scenario: { todayDoubleGoldOff: true }, weights: {} },
    { key: "resident-1200", label: "居民单日目标放宽到 1,200", scenario: { residentTarget: 1200 }, weights: {} },
    { key: "resident-60", label: "居民单日目标收紧到 60", scenario: { residentTarget: 60 }, weights: {} },
    { key: "milestones-off", label: "里程碑不可领（旧口径，仅对照）", scenario: { milestoneClaimable: false }, weights: {} },
    { key: "customer-half", label: "顾客单命中/生成减半", scenario: { customerGenScale: 0.5 }, weights: {} },
    { key: "share-on", label: "培育分享奖励可用（+5 元宝+1000 金/花）", scenario: { shareReward: true }, weights: {} },
    { key: "w-new-0", label: "图鉴/培育进度权重=0", scenario: {}, weights: { newFlower: 0 } },
    { key: "w-new-15000", label: "图鉴/培育进度权重=15,000", scenario: {}, weights: { newFlower: 15000 } },
    { key: "w-water-0", label: "水不计期末价值", scenario: {}, weights: { water: 0 } },
    { key: "w-water-300", label: "水按 300 金/滴计", scenario: {}, weights: { water: 300 } },
    { key: "w-yuanbao-50", label: "元宝按 50 金计", scenario: {}, weights: { yuanbao: 50 } },
    { key: "w-coin-0", label: "花坊币不计价", scenario: {}, weights: { flowerCoin: 0 } },
    { key: "w-exp-0", label: "经验不计价", scenario: {}, weights: { exp: 0 } },
  ];
  const iters = options.iterations ?? 700;
  const seed = options.seed ?? 20261221;
  const rows = [];
  for (const item of scenarios) {
    const opt = { ...options, scenario: { ...(options.scenario || {}), ...item.scenario }, weights: { ...(options.weights || {}), ...item.weights }, iterations: iters, seed };
    const res = optimizePolicy(config, baseline, opt);
    const p = res.best.policy;
    rows.push({
      key: item.key, label: item.label,
      bestScore: res.best.metrics.score,
      baseScore: res.baseline.score,
      gold: res.best.metrics.terminal.gold,
      newFlowers: res.best.metrics.terminal.cultivatedNew.length,
      upgrades: p.upgrades,
      plots: p.plots,
      plotsUsed: CULTIVATED_FLOWERS.reduce((s, id) => s + p.plots[id], 0),
      rackUnlock: p.rackUnlock,
      rackArtId: p.rackArtId,
      materialMode: p.materialMode,
      freeRefresh: p.freeRefresh,
      residentTarget: p.residentTarget,
      cultivation: p.cultivation,
      allocate: p.allocate,
    });
  }
  return rows;
}

function toNum(v) { const n = Number(v); return Number.isFinite(n) ? n : 0; }

export function guildAnalysis(config, baseline) {
  const tasks = config.tasks.filter((t) => t.index >= 43 && t.index <= 115);
  const cultivationTasks = tasks.filter((t) => /累计培育\d+种花/.test(t.desc));
  const requiredCount = Math.max(14, ...cultivationTasks.map((t) => toNum(t.value)));
  const shop = config.materialShop;
  const bag = { ...baseline.materials };
  const rows = [];
  let cultSeconds = 0;
  let totalMissingBaseGold = 0;
  for (const flowerId of CULTIVATION_LINE) {
    const flower = config.flowers.get(flowerId);
    const missing = {};
    for (const cost of flower.culCost) {
      const have = bag[cost.itemId] || 0;
      if (have < cost.qty) { missing[cost.itemId] = cost.qty - have; bag[cost.itemId] = cost.qty; }
    }
    let missingGold = 0;
    let days = 0;
    for (const [idStr, qty] of Object.entries(missing)) {
      const id = Number(idStr);
      const perDay = (shop.autoRoundsPerDay + shop.freeRefreshesPerDay) * (shop.unitsPerRoundByItem.get(id) || 0);
      missingGold += qty * (shop.baseCostByItem.get(id) || 0);
      if (perDay > 0) days = Math.max(days, qty / perDay);
    }
    totalMissingBaseGold += missingGold;
    if (flowerId !== 23007) cultSeconds += flower.culTimeSeconds;
    rows.push({ flowerId, culTimeHours: round(flower.culTimeSeconds / 3600, 2), missing, missingBaseGold: round(missingGold, 0), materialDaysExpected: round(days, 2) });
  }
  const bucketTasks = tasks.filter((t) => /收\d+个水桶/.test(t.desc)).map((t) => toNum(t.value));
  const bucketsNeeded = bucketTasks.reduce((s, v) => s + v, 0);
  const bucketDays = Math.ceil(bucketsNeeded / config.water.wheel.dailyClaimMax);
  const ordersTasks = tasks.filter((t) => /完成\d+次居民订单/.test(t.desc)).map((t) => toNum(t.value));
  const ordersNeeded = ordersTasks.reduce((s, v) => s + v, 0);
  const upgradeTasks = tasks.filter((t) => /累计升级\d+次鲜花/.test(t.desc)).map((t) => toNum(t.value));
  const cultivationHours = cultSeconds / 3600;
  const materialDaysTotal = rows.reduce((s, r) => Math.max(s, r.materialDaysExpected), 0);
  const earliestDays = Math.max(Math.ceil(cultivationHours / 24 + (materialDaysTotal > 1 ? 0.5 : 0)), 1, bucketDays);
  return {
    summary: "9905 距公会：主线 42/115，需先完成 43–115；其中培育类任务要 14 种花（现有 6 种 → 需新培育 8 种：23007–23014），任务 116 才是创建/加入公会。",
    requiredFlowers: requiredCount,
    requiredNewFlowers: Math.max(0, requiredCount - CULTIVATED_FLOWERS.length),
    currentCultivated: CULTIVATED_FLOWERS.length,
    cultivationTasks: cultivationTasks.map((t) => ({ index: t.index, desc: t.desc, value: t.value })),
    flowers: rows,
    cultivationHours: round(cultivationHours, 2),
    materialDaysExpected: round(materialDaysTotal, 2),
    materialBaseGold: round(totalMissingBaseGold, 0),
    bucketsNeeded, bucketDays,
    ordersNeeded,
    upgradeTaskValues: upgradeTasks,
    earliestDaysEstimate: earliestDays,
    unlockNote: "还需任务 116 创建/加入公会（申请/加入是否需他人批准未验证）；累计类任务按历史计数、非累计类从激活起算（依据 9905 12-19 实测：38 吃历史 37 次，37/39/40 从 0 起算）。",
    guildBenefitPerDay: {
      freeVideoDonateYuanbao: 10,
      freeVideoDonateGuildCoin: 20,
      goldDonateCost: 10000,
      goldDonateGuildCoin: 10,
      yuanbaoDonateCost: 10,
      yuanbaoDonateGuildCoin: 20,
      conclusion: "公会本身在 7 天窗口的确定收益≈免费视频捐 10 元宝/日（按 100 金/元宝≈1,000 金等价/日）；金币/元宝捐与公会商店按既有 docs 为负收益，不做。",
    },
    mainAccount: {
      context: "主号 37 级、已在公会（15 块公会田；12-07 快照，当前状态未取数，不编造）。",
      actions: [
        "每日 1 次免费视频捐（若视频分享可用）：+10 元宝 +20 公会币 +20 财富 +20 积分；当日 1 次、错过不补。",
        "金币捐（10,000 金→10 币）与元宝捐（10 元宝→20 币）不做；公会商店按既有 docs“金币买材料必亏”不买。",
        "公会赛/宝箱按已有 docs（growth-and-social.md §4.5、fmlRace 配置）执行：可领且可确定性拿到的宝箱/任务奖励才领；公会田按现有自动化收获。",
        "主号当前金币/精华/材料/花架/顾客单池未知，不将其代入 9905 的数字；若日后取到状态，可用同一仿真脚本 --status 主号快照重算，只需替换基线。",
      ],
    },
  };
}

export function summarizePolicy(policy) {
  return {
    upgrades: policy.upgrades,
    plots: policy.plots,
    plotsUsed: CULTIVATED_FLOWERS.reduce((s, id) => s + (policy.plots[id] || 0), 0),
    rackUnlock: policy.rackUnlock,
    rackArtId: policy.rackArtId,
    allocate: policy.allocate,
    materialMode: policy.materialMode,
    freeRefresh: policy.freeRefresh,
    residentTarget: policy.residentTarget,
    cultivation: policy.cultivation,
  };
}
