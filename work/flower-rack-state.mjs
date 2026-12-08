import fs from "node:fs";

import {
  getDoubleGoldStatus,
  getItemCount,
} from "./garden-state.mjs";
import {
  formatDateTime,
  formatDuration,
  flowerName,
} from "./status-format.mjs";
import {
  loadFlowerArtConfig,
  loadItemNameMap,
  summarizeFlowerArtInventory,
} from "./order-state.mjs";
import {
  getFlowerAdvanceSkillExt,
  loadFlowerLevelConfig,
} from "./flower-level-config.mjs";
import {
  buildFlowerRackTargetArtCandidates,
  collectFlowerRackOrderPressure,
  loadFlowerRackCycleConfig,
  pickDefaultTargetArtId,
} from "./flower-rack-target-art.mjs";

export const FLOWER_RACK_IFACES = {
  sell: "gs.flowerRack.sell",
  sellOneKey: "gs.flowerRack.sellOneKey",
  recvSellMoney: "gs.flowerRack.recvSellMoney",
  recvOneKey: "gs.flowerRack.recvOneKey",
  makeFlowerArt: "gs.flowerArt.makeFlowerArt",
};

export const TARGET_FLOWER_RACK_ART_ID = 301722;
export const TARGET_FLOWER_RACK_ART_NAME = "丹青瓷瓶：轻紫大花葱 + 蓝叶苏铁 + 粉鹤芋";
export const FLOWER_RACK_GROUP_SIZE = 12;
export const FLOWER_RACK_TARGET_GROUPS = 6;
export const FLOWER_RACK_REQUIRED_ART_COUNT = FLOWER_RACK_GROUP_SIZE * FLOWER_RACK_TARGET_GROUPS;
export const FLOWER_RACK_DOUBLE_GOLD_MIN_REMAINING_MS = 60 * 1000;
export const FLOWER_RACK_SELL_SECONDS_PER_ITEM = 240;
export const FLOWER_RACK_RECOMMENDATION_LIMIT = 5;
export const FLOWER_RACK_GOLD_ITEM_ID = 11;

export const FLOWER_RACK_ART_PRESETS = Object.freeze({
  305101: {
    artId: 305101,
    name: "藤韵花篮：棉花小熊 + 轮生冬青 + 粉红木槿花",
  },
  301722: {
    artId: 301722,
    name: TARGET_FLOWER_RACK_ART_NAME,
  },
  302003: {
    artId: 302003,
    name: "幽木流芳：星河映蕊 + 粉樱月见草 + 金白德鸢",
  },
  302009: {
    artId: 302009,
    name: "幽木流芳：星河映蕊 + 蜜合月见草 + 金白德鸢",
  },
});
export const FLOWER_RACK_ALLOWED_TARGET_ART_IDS = Object.freeze(
  Object.keys(FLOWER_RACK_ART_PRESETS).map((value) => Number(value)),
);

export function normalizeFlowerRackTargetArtId(value, options = {}) {
  if (value == null || value === "") return null;
  const artId = Number(value);
  if (!Number.isSafeInteger(artId) || artId <= 0) return null;
  const flowerArtConfig = safeLoadFlowerArtConfig(options);
  return flowerArtConfig.arts?.[artId] || flowerArtConfig.arts?.[String(artId)]
    ? artId
    : null;
}

export function isAllowedFlowerRackTargetArtId(value, options = {}) {
  if (value == null || value === "") return true;
  return normalizeFlowerRackTargetArtId(value, options) != null;
}

function toNumber(value, fallback = 0) {
  if (value == null || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function pickPositiveNumber(values, fallback) {
  for (const value of values) {
    const n = toNumber(value, null);
    if (n != null && n > 0) return n;
  }
  return fallback;
}

function toTimeMs(value) {
  if (value == null || value === "") return 0;
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function getFlowerRackMap(sync) {
  const rackTot = sync?.flowerRackTot || {};
  return rackTot.flowerRackMap
    || rackTot.flowerRack?.flowerRackMap
    || sync?.flowerRackMap
    || {};
}

function isEmptyRack(row) {
  if (!row || typeof row !== "object") return true;
  return !toNumber(row.iid ?? row.itemId, 0) || !toTimeMs(row.sellStartTime);
}

function safeLoadFlowerArtConfig(options = {}) {
  if (Object.hasOwn(options, "flowerArtConfig")) return options.flowerArtConfig || {};
  try {
    return loadFlowerArtConfig(options.flowerArtConfigPath);
  } catch {
    return {};
  }
}

function safeLoadItemNameMap(options = {}) {
  if (Object.hasOwn(options, "itemNameMap")) return options.itemNameMap || {};
  try {
    return loadItemNameMap(options.itemNameMapPath);
  } catch {
    return {};
  }
}

function itemName(itemId, itemNameMap = {}) {
  if (!itemId) return "-";
  return itemNameMap[itemId] || itemNameMap[String(itemId)] || `物品-${itemId}`;
}

function safeLoadFlowerLevelConfig(options = {}) {
  if (Object.hasOwn(options, "flowerLevelConfig")) return options.flowerLevelConfig || {};
  try {
    return loadFlowerLevelConfig(options.flowerArtConfigPath);
  } catch {
    return {};
  }
}

function normalizeItemCountPair(value) {
  if (Array.isArray(value)) {
    const pair = Array.isArray(value[0]) ? value[0] : value;
    return {
      itemId: toNumber(pair[0], null),
      count: toNumber(pair[1], 0),
    };
  }
  if (value && typeof value === "object") {
    return {
      itemId: toNumber(value.iid ?? value.itemId ?? value.id, null),
      count: toNumber(value.num ?? value.count ?? value.value, 0),
    };
  }
  return { itemId: null, count: 0 };
}

function getCultivatedFlowerIds(sync, options = {}) {
  if (options.cultivatedFlowerIds) {
    return new Set(
      [...options.cultivatedFlowerIds]
        .map((value) => toNumber(value, null))
        .filter(Boolean),
    );
  }
  const cultivateMap = sync?.cultivateTot?.cultivateMap
    || sync?.cultivate?.cultivateMap
    || sync?.cultivateMap
    || {};
  return new Set(
    Object.entries(cultivateMap)
      .map(([key, row]) => ({
        flowerId: toNumber(row?.flowerId ?? key, null),
        lvl: toNumber(row?.rawLvl ?? row?.lvl, 0),
        cultivated: row?.cultivated === true,
      }))
      .filter((row) => row.flowerId && (row.cultivated || row.lvl > 1))
      .map((row) => row.flowerId),
  );
}

function getCultivateMap(sync) {
  return sync?.cultivateTot?.cultivateMap
    || sync?.cultivate?.cultivateMap
    || sync?.cultivateMap
    || {};
}

function isAdCardActive(sync, nowMs) {
  const cardMap = sync?.rchgTot?.cardMap
    || sync?.rchg?.cardMap
    || sync?.cardMap
    || {};
  const card = cardMap[6] || cardMap["6"];
  if (!card) return false;
  if (card.isMain) return true;
  return toTimeMs(card.invalidTime) > nowMs;
}

function getFlowerRackGoldAddRate(sync, flowerLevelConfig, options = {}) {
  if (Object.hasOwn(options, "goldAddRate")) {
    return Math.max(0, toNumber(options.goldAddRate, 0));
  }
  const nowMs = options.nowMs ?? Date.now();
  const hasGoldAdd = isAdCardActive(sync, nowMs)
    || getDoubleGoldStatus(sync, nowMs).active;
  return hasGoldAdd
    ? Math.max(0, toNumber(flowerLevelConfig?.videoGoldAddRate, 0))
    : 0;
}

function getRecommendationGoldAddRate(flowerLevelConfig, options = {}) {
  if (Object.hasOwn(options, "recommendationGoldAddRate")) {
    return Math.max(0, toNumber(options.recommendationGoldAddRate, 0));
  }
  return Math.max(0, toNumber(flowerLevelConfig?.videoGoldAddRate, 0));
}

function formatGoldCount(value) {
  const amount = Math.max(0, Math.round(toNumber(value, 0)));
  if (amount < 10000) return String(amount);
  const yi = Math.floor(amount / 100000000);
  const belowYi = amount % 100000000;
  const wan = Math.floor(belowYi / 10000);
  const belowWan = belowYi % 10000;
  let text = yi > 0 ? `${yi}亿` : "";
  const appendZero = () => {
    if (text && !text.endsWith("零")) text += "零";
  };
  if (yi > 0 && belowYi > 0 && belowYi < 10000000) appendZero();
  if (wan > 0) text += `${wan}万`;
  if (belowWan > 0) {
    if ((yi > 0 || wan > 0) && belowWan < 1000) appendZero();
    text += belowWan;
  }
  return text || "0";
}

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

function getTargetArtAutoSelection(sync, options = {}, shelfConfig = {}) {
  // 与 getShelfConfig 同口径：fail-closed，只有显式 true 才算开启（默认关闭）。
  const autoSelect = shelfConfig.autoSelectTargetArt === true;
  const inventory = normalizeAutoSelectInventory(options.inventory ?? autoSelectInventoryFromSync(sync));
  const flowerArtConfig = safeLoadFlowerArtConfig(options);
  const flowerLevelConfig = safeLoadFlowerLevelConfig(options);
  const cycleOptions = getAutoSelectCycleOptions(options, shelfConfig);
  const candidates = buildFlowerRackTargetArtCandidates({
    flowerArtConfig,
    flowerLevelConfig,
    inventory,
    ...cycleOptions,
  });
  const orderPressure = Object.hasOwn(options, "orderPressure")
    ? options.orderPressure || {}
    : collectFlowerRackOrderPressure(sync, { bag: inventory, flowerArtConfig });
  const picked = pickDefaultTargetArtId(candidates, inventory, {
    configuredArtId: null,
    autoSelect,
    orderPressure,
    ...cycleOptions,
    minSustainableGroups: options.minSustainableGroups,
  });
  return {
    ...picked,
    candidates,
    orderPressure,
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

function emptyTargetArt({ groupSize, targetGroups, requiredArtCount, autoSelectReason = "", targetArtSource = "none" }) {
  return {
    enabled: false,
    artId: null,
    targetArtSource,
    autoSelectReason,
    autoSelectAlternatives: [],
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

function getTargetArt(sync, options = {}) {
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
    });
  }
  const have = getItemCount(sync, artId);
  const inventoryRows = options.flowerArtInventory || summarizeFlowerArtInventory(sync, options);
  const inventoryRow = inventoryRows.find((row) => row.artId === artId) || null;
  const flowerArtConfig = safeLoadFlowerArtConfig(options);
  const artConfig = flowerArtConfig.arts?.[artId] || flowerArtConfig.arts?.[String(artId)] || null;
  const recipe = getRecipe(sync, artConfig, options);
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

export function summarizeFlowerRackRows(sync, options = {}) {
  const nowMs = options.nowMs ?? Date.now();
  const sellSecondsPerItem = toNumber(options.sellSecondsPerItem, FLOWER_RACK_SELL_SECONDS_PER_ITEM);
  const rackMap = getFlowerRackMap(sync);

  return Object.entries(rackMap)
    .map(([rackIdKey, rack]) => {
      const rackId = toNumber(rack?.rackId ?? rackIdKey, null);
      const artId = toNumber(rack?.iid ?? rack?.itemId, 0);
      const num = toNumber(rack?.num, 0);
      const sellStartMs = toTimeMs(rack?.sellStartTime);
      const sellDurationMs = Math.max(0, num * sellSecondsPerItem * 1000);
      const elapsedMs = sellStartMs ? Math.max(0, nowMs - sellStartMs) : 0;
      const remainingMs = sellStartMs ? Math.max(0, sellDurationMs - elapsedMs) : null;
      const empty = isEmptyRack(rack);
      const collectable = !empty && remainingMs === 0;
      const selling = !empty && !collectable;
      const state = empty ? "empty" : collectable ? "collectable" : "selling";
      const statusText = empty ? "空位" : collectable ? "金币可收" : "售卖中";

      return {
        rackId,
        artId: artId || null,
        num,
        sellStartTime: rack?.sellStartTime || null,
        sellStartTimeText: formatDateTime(rack?.sellStartTime),
        sellDurationMs,
        elapsedMs,
        remainingMs,
        remainingText: empty ? "-" : formatDuration(remainingMs),
        empty,
        selling,
        collectable,
        state,
        statusText,
      };
    })
    .filter((row) => row.rackId != null)
    .sort((a, b) => a.rackId - b.rackId);
}

export function summarizeFlowerRackStatus(sync, options = {}) {
  const nowMs = options.nowMs ?? Date.now();
  const doubleGold = options.doubleGold || getDoubleGoldStatus(sync, nowMs);
  const minRemainingMs = toNumber(options.doubleGoldMinRemainingMs, FLOWER_RACK_DOUBLE_GOLD_MIN_REMAINING_MS);
  const doubleGoldReady = Boolean(doubleGold.active && doubleGold.remainingMs > minRemainingMs);
  const doubleGoldGate = {
    active: Boolean(doubleGold.active),
    ready: doubleGoldReady,
    remainingMs: doubleGold.remainingMs ?? 0,
    remainingText: doubleGold.active ? formatDuration(doubleGold.remainingMs ?? 0) : "未开启",
    eTime: doubleGold.eTime ?? null,
    eTimeText: formatDateTime(doubleGold.eTime),
    minRemainingMs,
    reasonText: doubleGoldReady
      ? "双倍金币剩余大于1分钟"
      : !doubleGold.active
        ? "双倍金币未开启"
        : "双倍金币剩余不足1分钟",
  };
  const rackRows = summarizeFlowerRackRows(sync, options);
  const collectableRows = rackRows.filter((row) => row.collectable);
  const emptyOrCollectedRows = rackRows.filter((row) => row.empty || row.collectable);
  const targetArt = getTargetArt(sync, options);
  const groupSize = targetArt.groupSize;
  const targetGroups = targetArt.targetGroups;
  const requiredArtCount = targetArt.need;
  const targetText = targetArt.enabled
    ? `${targetArt.name}(${targetArt.artId})`
    : targetArt.name;

  // 「2 倍优先」——双倍金币只决定「金币到手多少」，不是「该不该收/该不该上架」的开关。
  //
  // 【事实 1·结算口径】客户端 getGldAdd()（game.js @8291286）= isAdCard() || videoDoubleCtrl.isExist()。
  //   花架行只有 iid/num/sellStartTime，没有任何「已存金额」字段 ⇒ 金币是「收」的那一刻才按当时倍率结算。
  //   ⇒ 双倍窗口内收 = 自动 2 倍；窗口外收 = 1 倍；晚点收也不会更多（金额只跟收取时刻的倍率有关）。
  //
  // 【事实 2·售卖是定额售罄，不是等买家】客户端唯一上架入口 _fillSellData（game.js @2054153）只把
  //   getRackState()==0 的花架放进 sellMap；getRackState 是纯本地时间推算：elapsed >= num × $sellTime
  //   才是 2=已售待收，否则 1=售卖中；它不接受任何「玩家购买」事件，也不存在「卖不掉」状态。
  //
  // 【事实 3·一批 48 分钟】c_flowerRack: $sellNum=12（每格单次最多 12 件）、$sellTime=240（每件 240s）、
  //   $lockTime=240（仅限制 cancelSell，不影响收款）⇒ 一批 = 12×240s = 48min。
  //   实测：runtime/status/2088452519744405 快照里 elapsed+remaining 恒等于 2880000ms；
  //   runtime/logs 里 20261203-231907 上架 → 20261204-001500 全部 collectable（57min，含轮询开销）；
  //   全量日志 recvSellMoney 成功 26 / 失败 0，sellOneKey 成功 5 / 失败 0。
  //
  // 【推论·为什么不「挂着等双倍」】待收金币的格子（state==2）不会进上架池 ⇒ 金币躺在格子上期间该格
  //   无法开始下一批，等于把 48 分钟/批的产能挂起（机会成本，不是金币会消失）。因此能收就立刻收；
  //   双倍窗口在时（share 11 或免广告卡）收，自然拿 2 倍。
  //
  // 【顺序保证】share(11) 由 dryrun 每轮开头 claim（inspect-garden-dryrun.mjs runGardenCycle：
  //   claimConfiguredVideoShares 早于 autoHandleFlowerRack）⇒ 同一轮收取时窗口已在，仍是 2 倍。
  const collectGoldAddRate = getFlowerRackGoldAddRate(sync, safeLoadFlowerLevelConfig(options), options);
  const collectGoldMultiplier = 1 + Math.max(0, collectGoldAddRate);
  const adCardActive = isAdCardActive(sync, nowMs);
  const collectRateNote = collectGoldMultiplier > 1
    ? `（${adCardActive ? "免广告卡" : "双倍金币"}生效中，收取按 ${collectGoldMultiplier} 倍结算）`
    : `（${doubleGoldGate.reasonText}，按 1 倍收取）`;
  let sellPlanRows = [];
  let reasonText = "";
  if (!targetArt.enabled) {
    reasonText = collectableRows.length
      ? "当前账号未设置上架花艺，只收取到期花架金币"
      : "当前账号未设置上架花艺，不自动制作或上架花艺";
  } else if (!emptyOrCollectedRows.length) {
    reasonText = "没有空花架或到期金币可收";
  } else {
    // 【B7】按整组推进：库存+可制作凑满的整组一律上架（再受空花架数量限制），凑不满一组的余数不动。
    const maxGroupsByStock = Math.floor(targetArt.availableAfterMake / groupSize);
    const sellCount = Math.min(targetGroups, maxGroupsByStock, emptyOrCollectedRows.length);
    sellPlanRows = emptyOrCollectedRows.slice(0, sellCount);
    if (sellPlanRows.length) {
      const makeText = targetArt.makeNeededCount > 0
        ? `，先制作${targetArt.makeNeededCount}件`
        : "";
      const shortfallText = targetArt.availableAfterMake < requiredArtCount
        ? `（目标${requiredArtCount}件：库存${targetArt.have}件+可制作${targetArt.craftableCount}件，本轮先上架能凑满的整组）`
        : "";
      reasonText = `计划上架${targetText} ${sellPlanRows.length}组，每组${groupSize}个${makeText}${shortfallText}`;
    } else if (!targetArt.recipe.exists) {
      reasonText = `${targetText}缺少制作配方且库存凑不满一组（库存${targetArt.have}/${groupSize}），只收花架金币，不重新上架`;
    } else {
      reasonText = `${targetText}库存+可制作凑不满一组：库存${targetArt.have}，可制作${targetArt.craftableCount}，每组${groupSize}个，只收花架金币，不重新上架`;
    }
  }
  if (targetArt.targetArtSource === "auto" && targetArt.autoSelectReason) {
    // 状态页要能一眼看出「这是自动选的、因为什么」，而不是用户手动选的。
    reasonText += `（自动选择上架花艺：${targetArt.autoSelectReason}）`;
  }
  reasonText += collectRateNote;

  // 收取花架金币：逐件判定，每个到期花架各自一条动作。
  // 这里不做任何「整批放行/整批放弃」聚合（旧写法 collectActions = doubleGoldReady ? rows.map(...) : []
  // 就是审计里的「全有全无放大器」）：一件不可收或一件收取失败只影响它自己，不连累其它花架。
  const collectActions = collectableRows.map((row) => ({
    type: "recvSellMoney",
    iface: FLOWER_RACK_IFACES.recvSellMoney,
    args: { rackId: row.rackId },
    rackId: row.rackId,
    goldMultiplier: collectGoldMultiplier,
    outcomeText: `收取花架${row.rackId}金币（${collectGoldMultiplier} 倍）`,
  }));
  // 制作/上架同样不阻塞在双倍金币上：制作只消耗花材/花瓶，上架不花任何货币，
  // 只是让花艺开始 240s/件 售卖；等双倍窗口 = 等一个默认不会自己出现的 buff，
  // 收益从「当前倍率 × 62784 金币/轮」变成 0（审计 B5/A6）。双倍窗口真出现时，
  // 收取仍按当时的倍率结算，不会因为提前上架而少拿。
  const makeActions = targetArt.enabled && sellPlanRows.length && targetArt.makeNeededCount > 0
    ? [{
      type: "makeFlowerArt",
      iface: FLOWER_RACK_IFACES.makeFlowerArt,
      args: {
        vaseId: targetArt.vaseId,
        flowersIds: targetArt.flowerIds,
        num: targetArt.makeNeededCount,
      },
      artId: targetArt.artId,
      artName: targetArt.name,
      num: targetArt.makeNeededCount,
      outcomeText: `制作${targetText} x${targetArt.makeNeededCount}`,
    }]
    : [];
  const sellActions = targetArt.enabled && sellPlanRows.length
    ? (() => {
      // 一键上架：用 gs.flowerRack.sellOneKey 一次把所有空位/可收槽位上架，
      // 所有槽位同时开始售卖（结束时间一致），且不因个别槽位仍在售卖而降组。
      // sellMap 值为官方格式 [iid, count]（见 game.js _fillSellData: a[y]=[l.iid,v]）。
      const sellMap = {};
      for (const row of sellPlanRows) {
        sellMap[row.rackId] = [targetArt.artId, groupSize];
      }
      return [{
        type: "sell",
        iface: FLOWER_RACK_IFACES.sellOneKey,
        args: { sellMap },
        rackId: null,
        artId: targetArt.artId,
        artName: targetArt.name,
        num: sellPlanRows.length * groupSize,
        outcomeText: `一键上架${targetArt.name}(${targetArt.artId}) x${sellPlanRows.length * groupSize} 到 ${sellPlanRows.length} 个花架`,
      }];
    })()
    : [];
  const actions = [...collectActions, ...makeActions, ...sellActions];

  return {
    exists: rackRows.length > 0,
    rows: rackRows,
    doubleGoldGate,
    // 本次收取的到手倍率（客户端 getGldAdd()+1：免广告卡或双倍金币 buff ⇒ 2 倍，否则 1 倍）
    collectGoldMultiplier,
    collectGoldAddRate,
    targetArt,
    recommendedArts: Array.isArray(options.recommendedArts)
      ? options.recommendedArts
      : Array.isArray(sync?.$flowerRackRecommendations)
        ? sync.$flowerRackRecommendations
        : [],
    collectableCount: collectableRows.length,
    emptyCount: rackRows.filter((row) => row.empty).length,
    sellingCount: rackRows.filter((row) => row.selling).length,
    sellPlanCount: sellPlanRows.length,
    actionCount: actions.length,
    receivedCount: collectActions.length,
    makeActionCount: makeActions.length,
    madeCount: makeActions.reduce((sum, action) => sum + toNumber(action.num), 0),
    shelvedCount: sellPlanRows.length,
    reasonText,
    actions,
  };
}
