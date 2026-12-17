import fs from "node:fs";

import { getItemCount } from "./garden-state.mjs";
import { flowerName } from "./status-format.mjs";
import { getFlowerAdvanceSkillExt } from "./flower-level-config.mjs";
import { summarizeFlowerArtInventory } from "./order-state.mjs";
import {
  collectFlowerRackOrderPressure,
  loadFlowerRackCycleConfig,
  pickDefaultTargetArtId,
} from "./flower-rack-target-art.mjs";
import {
  assessFlowerRackVaseAvailability,
  buildFlowerRackTargetArtCandidatePool,
  resolveFlowerRackVaseOwnership,
} from "./flower-rack-target-art-cycle.mjs";
import {
  FLOWER_RACK_ART_PRESETS,
  FLOWER_RACK_GOLD_ITEM_ID,
  FLOWER_RACK_GROUP_SIZE,
  FLOWER_RACK_RECOMMENDATION_LIMIT,
  FLOWER_RACK_REQUIRED_ART_COUNT,
  FLOWER_RACK_SELL_SECONDS_PER_ITEM,
  FLOWER_RACK_TARGET_GROUPS,
  TARGET_FLOWER_RACK_ART_ID,
  TARGET_FLOWER_RACK_ART_NAME,
} from "./flower-rack-constants.mjs";
import {
  formatGoldCount,
  getCultivateMap,
  getCultivatedFlowerIds,
  getFlowerRackGoldAddRate,
  getRecommendationGoldAddRate,
  itemName,
  normalizeFlowerRackTargetArtId,
  normalizeItemCountPair,
  pickPositiveNumber,
  safeLoadFlowerArtConfig,
  safeLoadFlowerLevelConfig,
  safeLoadItemNameMap,
  toNumber,
} from "./flower-rack-helpers.mjs";

// 花架花艺收益估算与目标花艺选择（含上架推荐与自动选品）。
export function calculateFlowerRackArtGold(sync, art, options = {}) {
  if (!art || !Array.isArray(art.flowerIds) || art.flowerIds.length === 0) return null;
  const flowerLevelConfig = safeLoadFlowerLevelConfig(options);
  const configuredSale = normalizeItemCountPair(art.sPrice);
  if (configuredSale.itemId != null && configuredSale.itemId !== FLOWER_RACK_GOLD_ITEM_ID) {
    return null;
  }

  let flowerGoldTotal = 0;
  let skillBonus = 0;
  const cultivateMap = getCultivateMap(sync);
  const goldAddRate = getFlowerRackGoldAddRate(sync, flowerLevelConfig, options);
  for (const flowerIdRaw of art.flowerIds) {
    const flowerId = toNumber(flowerIdRaw, null);
    const flowerConfig = flowerLevelConfig?.flowerById?.get?.(String(flowerId));
    const flowerGold = toNumber(flowerConfig?.gld, 0);
    flowerGoldTotal += flowerGold;
    const cultivate = cultivateMap[flowerId] || cultivateMap[String(flowerId)] || {};
    const effects = getFlowerAdvanceSkillExt(cultivate, flowerLevelConfig).effects || {};
    const rackGoldEffect = Math.max(0, toNumber(effects[1], 0));
    if (flowerGold > 0 && rackGoldEffect > 0) {
      skillBonus += Math.max(
        Math.round((flowerGold * rackGoldEffect * 2.3) / (1 + goldAddRate)),
        1,
      );
    }
  }

  const baseSalePrice = configuredSale.itemId === FLOWER_RACK_GOLD_ITEM_ID
    && configuredSale.count > 0
    ? configuredSale.count
    : Math.round(2.3 * flowerGoldTotal);
  if (!(baseSalePrice > 0)) return null;
  return {
    baseSalePrice,
    skillBonus,
    salePrice: baseSalePrice + skillBonus,
    goldAddRate,
  };
}

export function summarizeFlowerRackRecommendations(sync, options = {}) {
  const flowerArtConfig = safeLoadFlowerArtConfig(options);
  const flowerLevelConfig = safeLoadFlowerLevelConfig(options);
  const itemNameMap = safeLoadItemNameMap(options);
  const flowerNameMap = options.nameMap || itemNameMap;
  const cultivatedFlowerIds = getCultivatedFlowerIds(sync, options);
  const limit = Math.max(0, toNumber(options.limit, FLOWER_RACK_RECOMMENDATION_LIMIT));
  const groupSize = pickPositiveNumber(
    [options.groupSize, process.env.FLOWER_RACK_GROUP_SIZE],
    FLOWER_RACK_GROUP_SIZE,
  );
  const goldAddRate = getRecommendationGoldAddRate(flowerLevelConfig, options);

  return Object.values(flowerArtConfig.arts || {})
    .map((art) => {
      const artId = toNumber(art?.id, null);
      const vaseId = toNumber(art?.vaseId, null);
      const gold = calculateFlowerRackArtGold(sync, art, {
        ...options,
        flowerLevelConfig,
        goldAddRate,
      });
      const flowers = summarizeIdCounts(art?.flowerIds).map((flower) => ({
        flowerId: flower.itemId,
        flowerName: flowerName(flower.itemId, flowerNameMap),
        need: flower.needPerArt,
      }));
      if (
        !artId
        || !vaseId
        || !gold
        || flowers.length === 0
        || flowers.some((flower) => !cultivatedFlowerIds.has(flower.flowerId))
      ) {
        return null;
      }
      const vaseName = itemName(vaseId, itemNameMap);
      const flowerText = flowers
        .map((flower) => (
          flower.need > 1
            ? `${flower.flowerName}x${flower.need}`
            : flower.flowerName
        ))
        .join("+");
      const rackGold = gold.salePrice * groupSize * (1 + goldAddRate);
      return {
        artId,
        label: `${artId}【双倍每架${formatGoldCount(rackGold)}金币】(${vaseName}+${flowerText})`,
        vaseId,
        vaseName,
        flowerIds: Array.isArray(art.flowerIds) ? [...art.flowerIds] : [],
        flowers,
        baseSalePrice: gold.baseSalePrice,
        skillBonus: gold.skillBonus,
        salePrice: gold.salePrice,
        groupSize,
        goldMultiplier: 1 + goldAddRate,
        rackGold,
      };
    })
    .filter(Boolean)
    .sort((a, b) => (b.rackGold - a.rackGold) || (a.artId - b.artId))
    .slice(0, limit);
}

export function attachFlowerRackRecommendations(sync, options = {}) {
  if (Array.isArray(sync?.$flowerRackRecommendations)) return sync;
  return {
    ...(sync || {}),
    $flowerRackRecommendations: summarizeFlowerRackRecommendations(sync, options),
  };
}

function getShelfConfig(options = {}) {
  const settings = getFlowerRackSettings(options);
  const configuredArtId = Object.hasOwn(options, "targetArtId")
    ? normalizeFlowerRackTargetArtId(options.targetArtId)
    : normalizeFlowerRackTargetArtId(settings.flowerRackTargetArtId);
  // 默认关闭（未实机验证，不进生产）：只有显式 true 才自动选；缺键一律按关闭处理。
  const autoSelectTargetArt = Object.hasOwn(options, "autoSelectTargetArt")
    ? options.autoSelectTargetArt === true
    : settings.flowerRackAutoSelectTargetArt === true;
  const groupSize = pickPositiveNumber(
    [options.groupSize, process.env.FLOWER_RACK_GROUP_SIZE],
    FLOWER_RACK_GROUP_SIZE,
  );
  const targetGroups = pickPositiveNumber(
    [options.targetGroups, process.env.FLOWER_RACK_TARGET_GROUPS],
    FLOWER_RACK_TARGET_GROUPS,
  );
  const requiredArtCount = pickPositiveNumber(
    [options.requiredArtCount, process.env.FLOWER_RACK_REQUIRED_ART_COUNT],
    groupSize * targetGroups,
  );
  return {
    artId: configuredArtId,
    enabled: configuredArtId != null,
    autoSelectTargetArt,
    groupSize,
    targetGroups,
    requiredArtCount,
  };
}

// 读账号设置里的花架两项：flowerRackTargetArtId（用户显式选择）与
// flowerRackAutoSelectTargetArt（是否允许自动选，**默认 false**；只有显式 true 才开启）。
// 显式传入 options.settings 时直接用（测试/一次性调用），否则读 FLOWER_RACK_SETTINGS_PATH。
function getFlowerRackSettings(options = {}) {
  if (options.settings && typeof options.settings === "object") return options.settings;
  const settingsPath = options.flowerRackSettingsPath
    || options.settingsPath
    || process.env.FLOWER_RACK_SETTINGS_PATH
    || process.env.PROFILE_SETTINGS_PATH;
  if (!settingsPath) return {};
  try {
    return JSON.parse(fs.readFileSync(settingsPath, "utf8")) || {};
  } catch {
    return {};
  }
}

function summarizeIdCounts(ids = []) {
  const counts = new Map();
  for (const idRaw of ids || []) {
    const id = toNumber(idRaw, null);
    if (!id) continue;
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  return [...counts.entries()].map(([itemId, needPerArt]) => ({ itemId, needPerArt }));
}

function getRecipe(sync, artConfig, options = {}) {
  if (!artConfig) {
    return {
      exists: false,
      vaseId: null,
      flowerIds: [],
      materials: [],
      craftableCount: 0,
    };
  }

  const itemNameMap = safeLoadItemNameMap(options);
  const nameMap = options.nameMap || {};
  const vaseId = toNumber(artConfig.vaseId, null);
  const flowerIds = Array.isArray(artConfig.flowerIds)
    ? artConfig.flowerIds.map((id) => toNumber(id, null)).filter(Boolean)
    : [];
  const materials = [];

  if (vaseId) {
    const have = getItemCount(sync, vaseId);
    materials.push({
      kind: "vase",
      itemId: vaseId,
      itemName: itemName(vaseId, itemNameMap),
      needPerArt: 1,
      have,
      stockRequired: false,
      craftableCount: null,
      missingForOne: 0,
    });
  }

  for (const flower of summarizeIdCounts(flowerIds)) {
    const have = getItemCount(sync, flower.itemId);
    materials.push({
      kind: "flower",
      itemId: flower.itemId,
      itemName: flowerName(flower.itemId, nameMap),
      needPerArt: flower.needPerArt,
      have,
      stockRequired: true,
      craftableCount: Math.floor(have / flower.needPerArt),
      missingForOne: Math.max(0, flower.needPerArt - have),
    });
  }
  const stockMaterials = materials.filter((item) => item.stockRequired);

  return {
    exists: true,
    vaseId,
    flowerIds,
    materials,
    craftableCount: stockMaterials.length
      ? Math.min(...stockMaterials.map((item) => item.craftableCount))
      : 0,
  };
}

// 自动选艺的花瓶拥有状态：优先用调用方显式传入的 vaseOwnership/ownedVaseIds/vaseTot/vaseMap，
// 否则读同步数据顶层 vaseTot.vaseMap；缺字段时 fail-closed（known=false ⇒ 候选全部排除）。
function resolveAutoSelectVaseOwnership(sync, options = {}) {
  for (const key of ["vaseOwnership", "ownedVaseIds", "vaseTot", "vaseMap"]) {
    if (Object.hasOwn(options, key)) {
      return resolveFlowerRackVaseOwnership({ [key]: options[key] });
    }
  }
  return resolveFlowerRackVaseOwnership({ sync });
}

function getTargetArtAutoSelection(sync, options = {}, shelfConfig = {}) {
  // 与 getShelfConfig 同口径：fail-closed，只有显式 true 才算开启（默认关闭）。
  const autoSelect = shelfConfig.autoSelectTargetArt === true;
  const inventory = normalizeAutoSelectInventory(options.inventory ?? autoSelectInventoryFromSync(sync));
  const flowerArtConfig = safeLoadFlowerArtConfig(options);
  const flowerLevelConfig = safeLoadFlowerLevelConfig(options);
  const cycleOptions = getAutoSelectCycleOptions(options, shelfConfig);
  const vaseOwnership = resolveAutoSelectVaseOwnership(sync, options);
  const pool = buildFlowerRackTargetArtCandidatePool({
    flowerArtConfig,
    flowerLevelConfig,
    inventory,
    ...cycleOptions,
    vaseOwnership,
  });
  const candidates = pool.candidates;
  const orderPressure = Object.hasOwn(options, "orderPressure")
    ? options.orderPressure || {}
    : collectFlowerRackOrderPressure(sync, { bag: inventory, flowerArtConfig });
  const picked = pickDefaultTargetArtId(candidates, inventory, {
    configuredArtId: null,
    autoSelect,
    orderPressure,
    ...cycleOptions,
    minSustainableGroups: options.minSustainableGroups,
    vaseOwnership: pool.vaseOwnership,
    excludedReasons: pool.excludedReasons,
    availability: pool.availability,
  });
  return {
    ...picked,
    candidates,
    orderPressure,
    excludedReasons: picked.excludedReasons || pool.excludedReasons,
    availability: picked.availability || pool.availability,
    targetArtSource: autoSelect ? picked.targetArtSource : "none",
  };
}

function normalizeAutoSelectInventory(inventory) {
  if (inventory instanceof Map) return Object.fromEntries(inventory);
  return inventory && typeof inventory === "object" ? inventory : {};
}

// 库存口径与 garden-state.getBag 一致：$usrTot.data.bag / itemMap。
function autoSelectInventoryFromSync(sync) {
  const usrTot = sync?.$usrTot || {};
  const usrData = usrTot.data || usrTot.usr || usrTot || {};
  return usrData.bag || usrData.itemMap || usrTot.bag || usrTot.itemMap || {};
}

// 周期口径从 c_flowerRack 全局行取（$sellNum/$sellTime），缺配置时用模块默认 12×240s。
function getAutoSelectCycleOptions(options = {}, shelfConfig = {}) {
  const rackConfig = safeLoadFlowerRackConfig(options);
  return {
    groupSize: shelfConfig.groupSize,
    sellSeconds: pickPositiveNumber(
      [options.sellSeconds, rackConfig.sellTime, process.env.FLOWER_RACK_SELL_TIME],
      FLOWER_RACK_SELL_SECONDS_PER_ITEM,
    ),
    // 花材机会成本倍率：配置里的 c_flower.$sellGld/1e4（实测 0.45），缺配置时用模块默认值。
    sellGldRate: options.sellGldRate ?? rackConfig.sellGldRate ?? undefined,
  };
}

// 花架周期参数来自静态配置 c_flowerRack 全局行（$sellNum=12 / $sellTime=240）。
// 读失败就用模块默认值，不让状态页因为配置缺失而整体失败。
function safeLoadFlowerRackConfig(options = {}) {
  if (Object.hasOwn(options, "flowerRackConfig")) return options.flowerRackConfig || {};
  try {
    return loadFlowerRackCycleConfig(options.flowerArtConfigPath);
  } catch {
    return {};
  }
}

function emptyTargetArt({
  groupSize,
  targetGroups,
  requiredArtCount,
  autoSelectReason = "",
  targetArtSource = "none",
  excludedReasons = [],
  availability = null,
}) {
  return {
    enabled: false,
    artId: null,
    targetArtSource,
    autoSelectReason,
    autoSelectAlternatives: [],
    excludedReasons,
    availability,
    vaseOwned: false,
    vaseOwnershipKnown: availability?.vaseOwnershipKnown ?? false,
    netGoldPerHour: null,
    sustainableGroups: 0,
    name: "不自动上架",
    label: "不自动上架",
    salePrice: null,
    have: 0,
    need: requiredArtCount,
    groupSize,
    targetGroups,
    missingForTarget: 0,
    craftableCount: 0,
    sellableGroups: 0,
    makeNeededCount: 0,
    availableAfterMake: 0,
    canMakeEnough: false,
    recipe: { exists: false, vaseId: null, flowerIds: [], materials: [], craftableCount: 0 },
    vaseId: null,
    flowerIds: [],
    inventoryRow: null,
  };
}

export function getTargetArt(sync, options = {}) {
  const shelfConfig = getShelfConfig(options);
  const { artId: configuredArtId, enabled, groupSize, targetGroups, requiredArtCount, autoSelectTargetArt } = shelfConfig;
  // 未显式设置（flowerRackTargetArtId 为 null）+ 允许自动选 ⇒ 用候选表自动挑一个。
  // 用户显式设置则完全尊重，绝不自动覆盖。
  let artId = configuredArtId;
  let autoSelection = null;
  if (artId == null && autoSelectTargetArt) {
    autoSelection = getTargetArtAutoSelection(sync, options, shelfConfig);
    artId = autoSelection.artId;
  }
  if (artId == null) {
    return emptyTargetArt({
      groupSize,
      targetGroups,
      requiredArtCount,
      targetArtSource: "none",
      autoSelectReason: autoSelectTargetArt
        ? (autoSelection?.reason || "现有花材做不出一组，本轮不自动上架")
        : "账号设置已关闭自动选择上架花艺（flowerRackAutoSelectTargetArt=false）",
      excludedReasons: autoSelection?.excludedReasons || [],
      availability: autoSelection?.availability || null,
    });
  }
  const have = getItemCount(sync, artId);
  const inventoryRows = options.flowerArtInventory || summarizeFlowerArtInventory(sync, options);
  const inventoryRow = inventoryRows.find((row) => row.artId === artId) || null;
  const flowerArtConfig = safeLoadFlowerArtConfig(options);
  const artConfig = flowerArtConfig.arts?.[artId] || flowerArtConfig.arts?.[String(artId)] || null;
  const recipe = getRecipe(sync, artConfig, options);
  // 花瓶拥有状态只用于展示/状态页；显式选择不做拦截（行为不变），自动选择的拦截在候选表阶段完成。
  const vaseOwnership = resolveAutoSelectVaseOwnership(sync, options);
  const vaseAvailability = assessFlowerRackVaseAvailability(recipe.vaseId, vaseOwnership);
  const flowerLevelConfig = safeLoadFlowerLevelConfig(options);
  const recommendationGoldAddRate = getRecommendationGoldAddRate(flowerLevelConfig, options);
  const gold = calculateFlowerRackArtGold(sync, artConfig, {
    ...options,
    flowerLevelConfig,
    goldAddRate: recommendationGoldAddRate,
  });
  const salePrice = gold?.salePrice ?? null;
  const rackGold = salePrice == null
    ? null
    : salePrice * groupSize * (1 + recommendationGoldAddRate);
  const missingForTarget = Math.max(0, requiredArtCount - have);
  const craftableCount = recipe.craftableCount;
  // 【B7 修复】旧逻辑要求「库存 + 可制作 ≥ 目标件数(72)」才肯制作，否则制作 0 件 ⇒ 连已经凑满的整组
  // 也不上架（"全有全无"放大器，与审计 A2 同型）：库存 60 + 可制作 11 时老逻辑制作 0、上架 0 组、0 金币，
  // 而实际已能凑满 5 个整组（71/12）可卖。
  // 客户端依据（证明原设计只是保守、不是硬限制）：一键上架的 sellMap 每格数量 = min(剩余花艺, getSellNumMax())，
  //   getSellNumMax() = c_flowerRack.$sellNum(=12) + 居民加成；_fillSellData 只判 getRackState()==0，
  //   没有任何「必须凑满一组/满格」判断（game.js _fillSellData / _onCellClick_art / _setBtnSellOne 只按 sellMap 是否为空置灰）。
  // 新口径（2026-12-08 lead 批准）：
  //   1) 制作 min(可制作, 目标缺口) 件（dont overshoot 目标）；
  //   2) 但只在这批制作能让「库存+制作」凑满至少 1 个整组时才做，否则 0 件 —— 保留「不做亏本制作」
  //      （做出来却凑不满一组的余数只会白占花材/花瓶）；
  //   3) 能凑满几组就上架几组（再受空花架数量限制，见 summarizeFlowerRackStatus）。
  const wantCraftCount = Math.min(craftableCount, missingForTarget);
  const makeNeededCount = have + wantCraftCount >= groupSize ? wantCraftCount : 0;
  const availableAfterMake = have + makeNeededCount;
  const sellableGroups = Math.min(
    targetGroups,
    Math.floor(Math.min(availableAfterMake, requiredArtCount) / groupSize),
  );
  const canMakeEnough = missingForTarget > 0 && craftableCount >= missingForTarget;
  const itemNameMap = safeLoadItemNameMap(options);
  const configuredName = options.targetArtName
    || process.env.FLOWER_RACK_TARGET_ART_NAME
    || FLOWER_RACK_ART_PRESETS[artId]?.name
    || (artId === TARGET_FLOWER_RACK_ART_ID ? TARGET_FLOWER_RACK_ART_NAME : null);
  const name = configuredName || inventoryRow?.artName || itemName(artId, itemNameMap);

  // 来源：用户设置 / 自动选择 / 都没选上（none）。
  const targetArtSource = configuredArtId != null ? "profile" : "auto";
  return {
    artId,
    enabled: true,
    targetArtSource,
    autoSelectReason: autoSelection?.reason || (targetArtSource === "profile"
      ? "用户已显式设置上架花艺"
      : ""),
    autoSelectAlternatives: autoSelection?.alternatives || [],
    excludedReasons: autoSelection?.excludedReasons || [],
    availability: autoSelection?.availability || null,
    vaseOwned: vaseAvailability.owned,
    vaseOwnershipKnown: vaseAvailability.known,
    netGoldPerHour: autoSelection?.netGoldPerHour ?? null,
    sustainableGroups: autoSelection?.sustainableGroups ?? 0,
    name,
    label: inventoryRow?.artLabel || `${name} (${artId})`,
    baseSalePrice: gold?.baseSalePrice ?? null,
    skillBonus: gold?.skillBonus ?? 0,
    salePrice,
    goldMultiplier: 1 + recommendationGoldAddRate,
    rackGold,
    have,
    need: requiredArtCount,
    groupSize,
    targetGroups,
    missingForTarget,
    craftableCount,
    sellableGroups,
    makeNeededCount,
    availableAfterMake,
    canMakeEnough,
    recipe,
    vaseId: recipe.vaseId,
    flowerIds: recipe.flowerIds,
    inventoryRow,
  };
}
