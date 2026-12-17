import { FLOWER_RACK_TARGET_ART_GROUP_SIZE_DEFAULT, FLOWER_RACK_TARGET_ART_SELL_SECONDS_DEFAULT, FLOWER_RACK_TARGET_ART_AUTO_MIN_GROUPS, FLOWER_RACK_TARGET_ART_ORDER_DISCOUNT_RATE, FLOWER_RACK_TARGET_ART_GOLD_ITEM_ID, FLOWER_RACK_TARGET_ART_ALTERNATIVE_LIMIT, MINUTES_PER_HOUR, toNumber, toPositiveInt, getBagFromSync, normalizeFlowerRackInventory, getFlowerRackInventoryCount, summarizeFlowerNeeds, getFlowerCostPerUnit, getFlowerRackTargetArtSellGldRate } from "./flower-rack-target-art-inventory.mjs";

// ── 花瓶拥有判定（同步数据顶层 vaseTot.vaseMap）────────────────────────────────
// 游戏里花瓶是永久解锁（vaseTot.vaseMap 有记录即拥有，制作不扣、不在 bag）。
// 自动选艺只看「配方要求的花瓶是否拥有」；缺字段无法确认拥有时 fail-closed（一律不选）。
// 兼容：普通对象 / Map / 数组；同步键与字段名大小写；数字键与字符串键；值里的 vaseId/id 字段。
const FLOWER_RACK_TARGET_ART_EXCLUDED_REASON_LIMIT = 20;
const VASE_TOT_FIELD_NAMES = ["vaseTot"];
const VASE_MAP_FIELD_NAMES = ["vaseMap"];
const VASE_OWNED_FLAG_FIELD_NAMES = ["owned", "isOwned", "own", "has", "unlocked"];
const VASE_COUNT_FIELD_NAMES = ["count", "num", "quantity", "qty", "stock"];
const VASE_ID_FIELD_NAMES = ["vaseId", "vaseid", "vase_id", "vase", "itemId", "itemid", "id"];

function getCaseInsensitiveField(container, names) {
  if (container == null || typeof container !== "object") return undefined;
  if (container instanceof Map) {
    for (const name of names) {
      if (container.has(name)) return container.get(name);
    }
    const loweredNames = new Set(names.map((name) => name.toLowerCase()));
    for (const [key, value] of container.entries()) {
      if (typeof key === "string" && loweredNames.has(key.toLowerCase())) return value;
    }
    return undefined;
  }
  if (Array.isArray(container)) return undefined;
  for (const name of names) {
    if (Object.hasOwn(container, name)) return container[name];
  }
  const loweredNames = new Set(names.map((name) => name.toLowerCase()));
  for (const key of Object.keys(container)) {
    if (loweredNames.has(key.toLowerCase())) return container[key];
  }
  return undefined;
}

function parseFlowerRackVaseId(value) {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function isVaseEntryOwned(value) {
  if (value === false || value === null || value === undefined) return false;
  if (typeof value === "number") return Number.isFinite(value) && value > 0;
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const lowered = value.trim().toLowerCase();
    return Boolean(lowered) && lowered !== "0" && lowered !== "false" && lowered !== "no";
  }
  if (typeof value === "object") {
    const flag = getCaseInsensitiveField(value, VASE_OWNED_FLAG_FIELD_NAMES);
    if (flag !== undefined) {
      if (flag === false || flag === 0) return false;
      if (typeof flag === "string") {
        const lowered = flag.trim().toLowerCase();
        return Boolean(lowered) && lowered !== "0" && lowered !== "false" && lowered !== "no";
      }
      return Boolean(flag);
    }
    const count = getCaseInsensitiveField(value, VASE_COUNT_FIELD_NAMES);
    if (count !== undefined) {
      const parsedCount = Number(count);
      if (Number.isFinite(parsedCount)) return parsedCount > 0;
    }
    return true;
  }
  return false;
}

function extractVaseIdFromEntry(entry) {
  if (entry == null) return null;
  if (typeof entry === "number" || typeof entry === "string") return parseFlowerRackVaseId(entry);
  if (typeof entry === "object") {
    return parseFlowerRackVaseId(getCaseInsensitiveField(entry, VASE_ID_FIELD_NAMES));
  }
  return null;
}

function addVaseMapEntry(ids, rawKey, rawValue) {
  if (!isVaseEntryOwned(rawValue)) return;
  const keyId = parseFlowerRackVaseId(rawKey);
  if (keyId != null) ids.add(keyId);
  const valueId = extractVaseIdFromEntry(rawValue);
  if (valueId != null) ids.add(valueId);
}

function addVaseCollectionEntry(ids, entry) {
  if (entry == null) return;
  if (Array.isArray(entry) && entry.length >= 1) {
    addVaseMapEntry(ids, entry[0], entry.length >= 2 ? entry[1] : true);
    return;
  }
  if (typeof entry === "object" && !(entry instanceof Map) && !(entry instanceof Set)) {
    addVaseMapEntry(ids, extractVaseIdFromEntry(entry), entry);
    return;
  }
  addVaseMapEntry(ids, entry, true);
}

function collectOwnedVaseIds(rawVaseMap) {
  const ids = new Set();
  if (rawVaseMap == null) return ids;
  if (rawVaseMap instanceof Map) {
    for (const [key, value] of rawVaseMap.entries()) addVaseMapEntry(ids, key, value);
    return ids;
  }
  if (rawVaseMap instanceof Set) {
    for (const entry of rawVaseMap.values()) addVaseCollectionEntry(ids, entry);
    return ids;
  }
  if (Array.isArray(rawVaseMap)) {
    for (const entry of rawVaseMap) addVaseCollectionEntry(ids, entry);
    return ids;
  }
  if (typeof rawVaseMap === "object") {
    for (const [key, value] of Object.entries(rawVaseMap)) addVaseMapEntry(ids, key, value);
  }
  return ids;
}

function makeVaseOwnership(ids, source = "vaseTot.vaseMap") {
  const ownedVaseIdList = [...ids].sort((a, b) => a - b);
  return {
    known: true,
    ownedVaseIds: new Set(ownedVaseIdList),
    ownedVaseIdList,
    source,
  };
}

function makeUnknownVaseOwnership(source = "vaseTot.vaseMap-missing") {
  return {
    known: false,
    ownedVaseIds: new Set(),
    ownedVaseIdList: [],
    source,
  };
}

function normalizeVaseOwnershipDescriptor(value) {
  if (value == null) return makeUnknownVaseOwnership("descriptor-missing");
  const knownField = getCaseInsensitiveField(value, ["known"]);
  const ownedField = getCaseInsensitiveField(value, ["ownedVaseIds", "ownedVaseIdList", "vaseIds"]);
  if (knownField !== undefined || ownedField !== undefined) {
    if (knownField !== true) return makeUnknownVaseOwnership("descriptor-unknown");
    return makeVaseOwnership(collectOwnedVaseIds(ownedField), "descriptor");
  }
  return makeVaseOwnership(collectOwnedVaseIds(value), "collection");
}

function findVaseMapInSync(sync) {
  const directVaseTot = getCaseInsensitiveField(sync, VASE_TOT_FIELD_NAMES);
  if (directVaseTot !== undefined) {
    return getCaseInsensitiveField(directVaseTot, VASE_MAP_FIELD_NAMES);
  }
  const usrTot = getCaseInsensitiveField(sync, ["$usrTot", "usrTot"]);
  if (usrTot === undefined) return undefined;
  const nestedVaseTot = getCaseInsensitiveField(usrTot, VASE_TOT_FIELD_NAMES);
  if (nestedVaseTot !== undefined) {
    return getCaseInsensitiveField(nestedVaseTot, VASE_MAP_FIELD_NAMES);
  }
  const usrData = getCaseInsensitiveField(usrTot, ["data", "usr"]);
  if (usrData === undefined) return undefined;
  const dataVaseTot = getCaseInsensitiveField(usrData, VASE_TOT_FIELD_NAMES);
  if (dataVaseTot !== undefined) {
    return getCaseInsensitiveField(dataVaseTot, VASE_MAP_FIELD_NAMES);
  }
  return undefined;
}

function looksLikeSyncContainer(value) {
  if (value == null || typeof value !== "object" || Array.isArray(value)) return false;
  return ["$usrTot", "usrTot", "flowerRackTot", "vaseTot", "flowerArtTot", "videoDouble", "cultivateTot"]
    .some((field) => getCaseInsensitiveField(value, [field]) !== undefined);
}

/**
 * 从同步数据 / 选项解析「已拥有花瓶」集合。
 * 支持 options.sync、options.vaseTot、options.vaseMap、options.vaseOwnership、options.ownedVaseIds，
 * 或直接传入 sync 形状的对象；缺 vaseTot.vaseMap 或格式无法识别时 known=false（fail-closed）。
 * @returns {{ known: boolean, ownedVaseIds: Set<number>, ownedVaseIdList: number[], source: string }}
 */
export function resolveFlowerRackVaseOwnership(options = {}) {
  const input = options && typeof options === "object" ? options : {};
  if (Object.hasOwn(input, "vaseOwnership")) {
    return normalizeVaseOwnershipDescriptor(input.vaseOwnership);
  }
  if (Object.hasOwn(input, "ownedVaseIds")) {
    return makeVaseOwnership(collectOwnedVaseIds(input.ownedVaseIds), "ownedVaseIds");
  }
  if (Object.hasOwn(input, "ownedVaseIdList")) {
    return makeVaseOwnership(collectOwnedVaseIds(input.ownedVaseIdList), "ownedVaseIdList");
  }
  let rawVaseMap;
  let source = "vaseTot.vaseMap";
  if (Object.hasOwn(input, "vaseMap")) {
    rawVaseMap = input.vaseMap;
    source = "options.vaseMap";
  } else if (Object.hasOwn(input, "vaseTot")) {
    rawVaseMap = getCaseInsensitiveField(input.vaseTot, VASE_MAP_FIELD_NAMES);
    source = "options.vaseTot.vaseMap";
  } else if (Object.hasOwn(input, "sync")) {
    rawVaseMap = findVaseMapInSync(input.sync);
  } else if (looksLikeSyncContainer(input)) {
    rawVaseMap = findVaseMapInSync(input);
  }
  if (rawVaseMap === undefined || rawVaseMap === null) return makeUnknownVaseOwnership();
  return makeVaseOwnership(collectOwnedVaseIds(rawVaseMap), source);
}

/**
 * 判定某个配方花瓶 id 的拥有状态。ownership 可传 resolveFlowerRackVaseOwnership 的返回值或选项。
 * @returns {{ known: boolean, owned: boolean, vaseId: number | null, code: string, reason: string }}
 */
export function assessFlowerRackVaseAvailability(vaseId, ownershipOrOptions = {}) {
  const ownership = ownershipOrOptions
    && typeof ownershipOrOptions === "object"
    && ownershipOrOptions.known === true
    && ownershipOrOptions.ownedVaseIds instanceof Set
    ? ownershipOrOptions
    : resolveFlowerRackVaseOwnership({ vaseOwnership: ownershipOrOptions });
  const normalizedVaseId = parseFlowerRackVaseId(vaseId);
  if (!ownership.known) {
    return {
      known: false,
      owned: false,
      vaseId: normalizedVaseId,
      code: "vase-ownership-unknown",
      reason: "无法确认花瓶是否拥有（同步数据缺少 vaseTot.vaseMap），按未拥有处理",
    };
  }
  if (normalizedVaseId == null) {
    return {
      known: true,
      owned: false,
      vaseId: null,
      code: "vase-missing",
      reason: "配方未配置有效花瓶 id，无法确认拥有",
    };
  }
  if (!ownership.ownedVaseIds.has(normalizedVaseId)) {
    return {
      known: true,
      owned: false,
      vaseId: normalizedVaseId,
      code: "vase-not-owned",
      reason: `配方所需花瓶 ${normalizedVaseId} 未拥有（vaseTot.vaseMap 无记录）`,
    };
  }
  return {
    known: true,
    owned: true,
    vaseId: normalizedVaseId,
    code: "owned",
    reason: "",
  };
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

function compareFlowerRackCandidateRows(a, b) {
  return (b.salePrice - a.salePrice) || (a.artId - b.artId);
}

function buildFlowerRackTargetArtBaseRow(art, { cycle, flowerLevelConfig, sellGldRate, inventory }) {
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
}

function splitFlowerRackRowsByVaseOwnership(allRows, vaseOwnership) {
  const candidates = [];
  const excludedCandidates = [];
  for (const row of allRows) {
    const vaseCheck = assessFlowerRackVaseAvailability(row.vaseId, vaseOwnership);
    if (vaseCheck.owned) {
      candidates.push({ ...row, vaseOwned: true, vaseOwnershipKnown: vaseCheck.known });
    } else {
      excludedCandidates.push({
        ...row,
        vaseOwned: false,
        vaseOwnershipKnown: vaseCheck.known,
        excludedCode: vaseCheck.code,
        excludedReason: vaseCheck.reason,
      });
    }
  }
  candidates.sort(compareFlowerRackCandidateRows);
  excludedCandidates.sort(compareFlowerRackCandidateRows);
  return { candidates, excludedCandidates };
}

function summarizeFlowerRackVaseExclusions(vaseOwnership, allRows, candidates, excludedCandidates) {
  // 只为「本来能凑满 1 组」的被排除配方给出明细，避免把全配置上千个无关配方塞进状态文档。
  const craftableExcluded = excludedCandidates.filter((row) => row.sustainableGroups >= 1);
  const excludedReasons = craftableExcluded
    .slice(0, FLOWER_RACK_TARGET_ART_EXCLUDED_REASON_LIMIT)
    .map((row) => ({
      artId: row.artId,
      vaseId: row.vaseId,
      code: row.excludedCode,
      reason: row.excludedReason,
      sustainableGroups: row.sustainableGroups,
    }));
  const missingVaseIds = [...new Set(excludedCandidates
    .map((row) => parseFlowerRackVaseId(row.vaseId))
    .filter((id) => id != null))].sort((a, b) => a - b);
  return {
    excludedReasons,
    availability: {
      vaseOwnershipKnown: vaseOwnership.known,
      ownedVaseIds: vaseOwnership.known ? vaseOwnership.ownedVaseIdList : null,
      ownedVaseCount: vaseOwnership.known ? vaseOwnership.ownedVaseIds.size : null,
      candidateCount: allRows.length,
      selectableCandidateCount: candidates.length,
      excludedByVaseCount: excludedCandidates.length,
      craftableExcludedByVaseCount: craftableExcluded.length,
      missingVaseIds,
    },
  };
}

/**
 * 建候选池：先按原有口径过滤（金币可售、有配方、有正售价），再排除「花瓶未拥有/无法确认拥有」的配方。
 * 花瓶拥有以同步数据顶层 vaseTot.vaseMap 为准；缺字段时 fail-closed（候选为空）。
 * 返回 selectable candidates、被花瓶排除的全部候选，以及状态页/日志用的 excludedReasons / availability 摘要。
 */
export function buildFlowerRackTargetArtCandidatePool(options = {}) {
  const flowerArtConfig = options.flowerArtConfig || {};
  const flowerLevelConfig = options.flowerLevelConfig || {};
  const cycle = getFlowerRackTargetArtCycle(options);
  const rowContext = {
    cycle,
    flowerLevelConfig,
    sellGldRate: getFlowerRackTargetArtSellGldRate(options),
    inventory: normalizeFlowerRackInventory(options.inventory ?? getBagFromSync(options.sync)),
  };
  const vaseOwnership = resolveFlowerRackVaseOwnership(options);
  const allRows = Object.values(flowerArtConfig.arts || {})
    .map((art) => buildFlowerRackTargetArtBaseRow(art, rowContext))
    .filter(Boolean);
  const { candidates, excludedCandidates } = splitFlowerRackRowsByVaseOwnership(allRows, vaseOwnership);
  const { excludedReasons, availability } = summarizeFlowerRackVaseExclusions(
    vaseOwnership,
    allRows,
    candidates,
    excludedCandidates,
  );
  return {
    candidates,
    excludedCandidates,
    excludedReasons,
    availability,
    vaseOwnership: {
      known: vaseOwnership.known,
      ownedVaseIds: [...vaseOwnership.ownedVaseIds],
      ownedVaseIdList: vaseOwnership.ownedVaseIdList,
    },
  };
}

/**
 * 建候选表：所有「金币可售（sPrice 币种 = 11）+ 有配方 + 配方花瓶已拥有」的花艺。
 * 输入 inventory 只用于报告（库存/可持续组数）；选择时 pickDefaultTargetArtId 会按传入库存重算。
 * 需要排除原因/拥有状态摘要时用 buildFlowerRackTargetArtCandidatePool。
 */
export function buildFlowerRackTargetArtCandidates(options = {}) {
  return buildFlowerRackTargetArtCandidatePool(options).candidates;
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
    excludedReasons: [],
    availability: null,
    ...extra,
  };
}

function normalizeExcludedReasonList(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry) => entry && typeof entry === "object")
    .map((entry) => ({
      artId: toNumber(entry.artId, null),
      vaseId: toNumber(entry.vaseId, null),
      code: typeof entry.code === "string" ? entry.code : "vase-excluded",
      reason: typeof entry.reason === "string" ? entry.reason : "",
      sustainableGroups: toNumber(entry.sustainableGroups, 0),
    }));
}

function mergeExcludedReasonLists(base, extra) {
  const merged = [];
  const seen = new Set();
  for (const entry of [...normalizeExcludedReasonList(base), ...normalizeExcludedReasonList(extra)]) {
    const key = `${entry.artId ?? ""}:${entry.vaseId ?? ""}:${entry.code}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(entry);
  }
  return merged;
}

function assessRowVaseAvailability(row, ownership) {
  if (row?.vaseOwned === true) {
    return { known: row.vaseOwnershipKnown !== false, owned: true, code: "owned", reason: "" };
  }
  if (row?.vaseOwned === false || row?.vaseOwnershipKnown === false) {
    const known = row?.vaseOwnershipKnown === true
      ? true
      : row?.vaseOwnershipKnown === false
        ? false
        : ownership.known;
    if (!known) {
      return {
        known: false,
        owned: false,
        code: "vase-ownership-unknown",
        reason: "无法确认花瓶是否拥有（同步数据缺少 vaseTot.vaseMap），按未拥有处理",
      };
    }
    const vaseId = toNumber(row?.vaseId, null);
    return {
      known: true,
      owned: false,
      code: typeof row?.excludedCode === "string" ? row.excludedCode : "vase-not-owned",
      reason: typeof row?.excludedReason === "string" && row.excludedReason
        ? row.excludedReason
        : `配方所需花瓶 ${vaseId ?? "?"} 未拥有（vaseTot.vaseMap 无记录）`,
    };
  }
  return assessFlowerRackVaseAvailability(row?.vaseId, ownership);
}

function describeVaseExcludedCandidates(excludedReasons) {
  const details = normalizeExcludedReasonList(excludedReasons);
  if (!details.length) return "";
  const shown = details.slice(0, 5).map((entry) => (
    entry.vaseId != null ? `${entry.artId}(花瓶${entry.vaseId})` : String(entry.artId)
  ));
  const more = details.length > 5 ? ` 等${details.length}个` : "";
  return `${shown.join("、")}${more}`;
}

function describeVaseSkipNote(excludedReasons, availability) {
  const details = normalizeExcludedReasonList(excludedReasons);
  if (details.length) {
    const unknown = details.some((entry) => entry.code === "vase-ownership-unknown");
    return `；已跳过${unknown ? "无法确认花瓶拥有" : "花瓶未拥有"}的候选 ${describeVaseExcludedCandidates(details)}`;
  }
  const count = toNumber(availability?.excludedByVaseCount, 0);
  if (count > 0) {
    const unknown = availability?.vaseOwnershipKnown === false;
    return `；已跳过 ${count} 个${unknown ? "无法确认花瓶拥有" : "花瓶未拥有"}的候选`;
  }
  return "";
}

function buildPickAvailability(base, ownership, rowVaseExcluded, excludedReasons, rowCount, eligibleCount) {
  const missingVaseIds = [...new Set(rowVaseExcluded
    .map((entry) => toNumber(entry.vaseId, null))
    .filter((id) => id != null))].sort((a, b) => a - b);
  if (base && typeof base === "object") {
    if (!rowVaseExcluded.length) return { ...base };
    return {
      ...base,
      selectableCandidateCount: eligibleCount,
      excludedByVaseCount: Math.max(toNumber(base.excludedByVaseCount, 0), rowVaseExcluded.length),
      craftableExcludedByVaseCount: Math.max(toNumber(base.craftableExcludedByVaseCount, 0), excludedReasons.length),
      missingVaseIds: [...new Set([
        ...(Array.isArray(base.missingVaseIds) ? base.missingVaseIds : []),
        ...missingVaseIds,
      ])].sort((a, b) => a - b),
    };
  }
  return {
    vaseOwnershipKnown: ownership.known,
    ownedVaseIds: ownership.known ? ownership.ownedVaseIdList : null,
    ownedVaseCount: ownership.known ? ownership.ownedVaseIds.size : null,
    candidateCount: rowCount,
    selectableCandidateCount: eligibleCount,
    excludedByVaseCount: rowVaseExcluded.length,
    craftableExcludedByVaseCount: excludedReasons.length,
    missingVaseIds,
  };
}

function enrichFlowerRackPickRows(rows, inventory, cycle, orderPressure) {
  const normalizedInventory = normalizeFlowerRackInventory(inventory);
  return rows.map((raw) => {
    const row = withInventory(raw, normalizedInventory, cycle);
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
}

// 防御式复核：候选行若带 vaseOwned=false / 缺拥有信息，自动选择一律不采用（fail-closed）。
function buildPickVaseFilterContext(rows, options = {}) {
  const baseAvailability = options.availability && typeof options.availability === "object"
    ? options.availability
    : null;
  const passedExcludedReasons = normalizeExcludedReasonList(options.excludedReasons);
  const ownership = resolveFlowerRackVaseOwnership(options);
  const vaseEligibleRows = [];
  const rowVaseExcluded = [];
  for (const row of rows) {
    const vaseCheck = assessRowVaseAvailability(row, ownership);
    if (vaseCheck.owned) {
      vaseEligibleRows.push(row);
      continue;
    }
    rowVaseExcluded.push({
      artId: toNumber(row?.artId, null),
      vaseId: toNumber(row?.vaseId, null),
      code: vaseCheck.code,
      reason: vaseCheck.reason,
      sustainableGroups: toNumber(row?.sustainableGroups, 0),
    });
  }
  const excludedReasons = mergeExcludedReasonLists(
    passedExcludedReasons,
    rowVaseExcluded.filter((entry) => entry.sustainableGroups >= 1),
  );
  const availability = buildPickAvailability(
    baseAvailability,
    ownership,
    rowVaseExcluded,
    excludedReasons,
    rows.length,
    vaseEligibleRows.length,
  );
  const missingVaseIds = [...new Set([
    ...(Array.isArray(availability?.missingVaseIds) ? availability.missingVaseIds : []),
    ...excludedReasons.map((entry) => entry.vaseId).filter((id) => id != null),
    ...rowVaseExcluded.map((entry) => entry.vaseId).filter((id) => id != null),
  ])].sort((a, b) => a - b);
  const vaseExcludedCount = Math.max(
    toNumber(availability?.excludedByVaseCount, 0),
    excludedReasons.length,
    rowVaseExcluded.length,
  );
  const craftableVaseExcludedCount = Math.max(
    toNumber(availability?.craftableExcludedByVaseCount, 0),
    excludedReasons.length,
  );
  const unknownVaseOwnership = ownership.known === false
    || availability?.vaseOwnershipKnown === false
    || excludedReasons.some((entry) => entry.code === "vase-ownership-unknown")
    || rowVaseExcluded.some((entry) => entry.code === "vase-ownership-unknown");
  return {
    vaseEligibleRows,
    rowVaseExcluded,
    excludedReasons,
    availability,
    missingVaseIds,
    vaseExcludedCount,
    craftableVaseExcludedCount,
    unknownVaseOwnership,
  };
}

function buildNoPickReason({
  allConflicted,
  allLost,
  unknownCostOnly,
  craftableRowCount,
  vaseEligibleCount,
  vaseExcludedCount,
  unknownVaseOwnership,
  craftableVaseExcludedCount,
  missingVaseIds,
  excludedReasons,
}) {
  if (allConflicted) return "净收益最高的候选会把花材做成花艺后饿死未完成订单，且没有无冲突候选 ⇒ 本轮不上架";
  if (allLost) return "所有能做出整组的候选都是亏本制作（售价 ≤ 花材机会成本）⇒ 不制作、不上架";
  if (unknownCostOnly) return "候选花材成本未知（缺 c_flower.gld），无法证明是赚的 ⇒ 不自动选择";
  if (vaseEligibleCount === 0 && vaseExcludedCount > 0 && (unknownVaseOwnership || craftableVaseExcludedCount > 0)) {
    return unknownVaseOwnership
      ? "无法确认花瓶是否拥有（同步数据缺少 vaseTot.vaseMap），候选按未拥有处理 ⇒ 本轮不自动选择"
      : `候选花艺所需花瓶均未拥有（缺少 ${missingVaseIds.join("/") || "配方花瓶"}）⇒ 本轮不自动选择`;
  }
  if (craftableRowCount === 0 && craftableVaseExcludedCount > 0) {
    const detailsText = describeVaseExcludedCandidates(excludedReasons) || `${craftableVaseExcludedCount} 个`;
    return `能做整组的候选因${unknownVaseOwnership ? "无法确认花瓶拥有" : "花瓶未拥有"}被跳过（${detailsText}），其余候选用现有花材凑不满一组 ⇒ 本轮不自动上架`;
  }
  return "现有花材一件都做不出（凑不满一组 12 件）⇒ 不制作、不上架";
}

function buildConfiguredTargetArtPick(rows, configuredArtId, excludedReasons, availability) {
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
    excludedReasons,
    availability,
  };
}


function buildPickReason({ picked, matchedRule, minGroups, conflictedArtIds, excludedReasons, availability }) {
  const orderNote = picked.orderPressure > 0
    ? `；与订单轻微冲突，净收益已按订单占用 ${Math.round(picked.orderPressure * 100)}% 打折`
    : "";
  const skipNote = conflictedArtIds.length
    ? `；已跳过与订单严重冲突的 ${conflictedArtIds.join("/")}`
    : "";
  const vaseSkipNote = describeVaseSkipNote(excludedReasons, availability);
  const costNote = picked.costUnknown
    ? "；花材成本未知，未做减法"
    : `；每件花材机会成本 ${picked.costPerArt} 金币，净 ${picked.netGoldPerHour}/小时`;
  if (matchedRule === "sustainable") {
    return `库存够 ${picked.sustainableGroups} 组（≥${minGroups} 组）且净收益最高：售价 ${picked.salePrice}/件，${picked.groupSize} 件×${picked.cycleMinutes}分钟/组${costNote}${orderNote}${skipNote}${vaseSkipNote}`;
  }
  return `库存不足 ${minGroups} 组（只有 ${picked.sustainableGroups} 组），退而选净收益最高且能做出 ≥1 组的：售价 ${picked.salePrice}/件${costNote}${orderNote}${skipNote}${vaseSkipNote}`;
}

/**
 * 选默认目标花艺。优先级（可调，见 options）：
 *   0) autoSelect === false ⇒ null；configuredArtId 非空 ⇒ 完全尊重用户选择（不覆盖，也不做花瓶拥有拦截）；
 *   1) 过滤：花瓶未拥有/无法确认拥有（fail-closed，除非显式 configuredArtId）、做不出一组（sustainableGroups < 1）、
 *      亏本（netGoldPerHour <= 0）、成本未知（除非 allowUnknownCost）、与订单严重冲突 ⇒ 不参与主选；
 *   2) 第一优先：库存够支撑 minSustainableGroups(=3) 组里净收益最高；
 *   3) 第二优先：不够 3 组时，净收益最高且能做出 ≥1 组；
 *   4) 都不行 ⇒ null（不亏本制作，保持现状不上架）。
 * @returns {{artId:number|null, targetArtSource:"profile"|"auto"|"none", reason:string, excludedReasons:Array, availability:object|null, ...}}
 */
export function pickDefaultTargetArtId(candidates, inventory, options = {}) {
  const rows = Array.isArray(candidates) ? candidates : [];
  const cycle = getFlowerRackTargetArtCycle(options);
  const minGroups = toPositiveInt(options.minSustainableGroups, FLOWER_RACK_TARGET_ART_AUTO_MIN_GROUPS);
  const baseAvailability = options.availability && typeof options.availability === "object"
    ? options.availability
    : null;
  const passedExcludedReasons = normalizeExcludedReasonList(options.excludedReasons);

  if (options.autoSelect === false) {
    return emptyPick("自动选择已关闭（flowerRackAutoSelectTargetArt=false），保持不上架", "disabled", {
      excludedReasons: passedExcludedReasons,
      availability: baseAvailability,
    });
  }

  const configuredArtId = toNumber(options.configuredArtId ?? options.targetArtId, null);
  if (configuredArtId != null && configuredArtId > 0) {
    return buildConfiguredTargetArtPick(rows, configuredArtId, passedExcludedReasons, baseAvailability);
  }

  const vaseContext = buildPickVaseFilterContext(rows, options);
  const enriched = enrichFlowerRackPickRows(
    vaseContext.vaseEligibleRows,
    inventory,
    cycle,
    options.orderPressure || {},
  );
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
    const reason = buildNoPickReason({
      allConflicted,
      allLost,
      unknownCostOnly,
      craftableRowCount: craftableRows.length,
      vaseEligibleCount: vaseContext.vaseEligibleRows.length,
      vaseExcludedCount: vaseContext.vaseExcludedCount,
      unknownVaseOwnership: vaseContext.unknownVaseOwnership,
      craftableVaseExcludedCount: vaseContext.craftableVaseExcludedCount,
      missingVaseIds: vaseContext.missingVaseIds,
      excludedReasons: vaseContext.excludedReasons,
    });
    return emptyPick(reason, "none", {
      conflictedArtIds,
      excludedReasons: vaseContext.excludedReasons,
      availability: vaseContext.availability,
    });
  }

  const matchedRule = picked.sustainableGroups >= minGroups ? "sustainable" : "best-effort";
  const reason = buildPickReason({
    picked,
    matchedRule,
    minGroups,
    conflictedArtIds,
    excludedReasons: vaseContext.excludedReasons,
    availability: vaseContext.availability,
  });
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
    excludedReasons: vaseContext.excludedReasons,
    availability: vaseContext.availability,
    alternatives: ranked
      .filter((row) => row.artId !== picked.artId)
      .slice(0, FLOWER_RACK_TARGET_ART_ALTERNATIVE_LIMIT)
      .map(toAlternative),
  };
}
