import fs from "node:fs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";
import { decodeConfigRows, findConfigTable } from "./flower-level-config.mjs";

import { EXPERIENCE_ITEM_ID, toFiniteNumber, toPositiveInteger, unknown, known } from "./experience-settlement-common.mjs";

const configCache = new Map();

export function itemAmount(source, itemId = EXPERIENCE_ITEM_ID) {
  if (Array.isArray(source)) {
    if (
      source.length >= 2
      && !Array.isArray(source[0])
      && (typeof source[0] !== "object" || source[0] == null)
    ) {
      return Number(source[0]) === Number(itemId)
        ? toFiniteNumber(source[1], 0)
        : 0;
    }
    return source.reduce((total, entry) => total + itemAmount(entry, itemId), 0);
  }
  if (!source || typeof source !== "object") return 0;
  return toFiniteNumber(source[itemId] ?? source[String(itemId)], 0);
}

function hasItemAmount(source, itemId = EXPERIENCE_ITEM_ID) {
  if (Array.isArray(source)) {
    if (
      source.length >= 2
      && !Array.isArray(source[0])
      && (typeof source[0] !== "object" || source[0] == null)
    ) {
      return Number(source[0]) === Number(itemId);
    }
    return source.some((entry) => hasItemAmount(entry, itemId));
  }
  if (!source || typeof source !== "object") return false;
  return Object.hasOwn(source, itemId) || Object.hasOwn(source, String(itemId));
}

function requiredTable(raw, name, reasons) {
  const table = findConfigTable(raw, name);
  if (!table) {
    reasons.push(`missing-table:${name}`);
    return [];
  }
  try {
    const rows = decodeConfigRows(table, name);
    if (!rows.length) reasons.push(`empty-table:${name}`);
    return rows;
  } catch (error) {
    reasons.push(`decode-failed:${name}:${error?.message || String(error)}`);
    return [];
  }
}

function mapByNumericId(rows, mapper) {
  return new Map(
    rows
      .map((row) => {
        const id = toFiniteNumber(row?.id, null);
        return id == null ? null : [id, mapper(row, id)];
      })
      .filter(Boolean),
  );
}

function buildConfig(filePath, raw) {
  const reasons = [];
  const flowerRows = requiredTable(raw, "c_flower", reasons);
  const flowerLevelRows = requiredTable(raw, "c_flowerLvl", reasons);
  const flowerLevelCfgRows = requiredTable(raw, "c_flowerLvlCfg", reasons);
  const flowerArtRows = requiredTable(raw, "c_flowerArt", reasons);
  const monthCardRows = requiredTable(raw, "c_monthCard", reasons);
  const teamOrderRows = requiredTable(raw, "c_orderTeam", reasons);
  const mainTaskRows = requiredTable(raw, "c_task_main", reasons);
  const cyclicNoteRows = requiredTable(raw, "c_actCyclicNote", reasons);
  const cyclicStoryRows = requiredTable(raw, "c_actCyclicStory", reasons);
  const advanceSkillRows = requiredTable(raw, "c_flowerAdvanceSkill", reasons);
  const fashionSuitRows = requiredTable(raw, "c_fashionSuit", reasons);

  const monthCardGlobals = monthCardRows.find((row) => Number(row.id) === -1) || null;
  const teamOrderGlobals = teamOrderRows.find((row) => Number(row.id) === -1) || null;
  if (!monthCardGlobals || toFiniteNumber(monthCardGlobals.$expAdd, null) == null) {
    reasons.push("missing-field:c_monthCard.$expAdd");
  }
  if (!teamOrderGlobals || itemAmount(teamOrderGlobals.$orderRwdBase) <= 0) {
    reasons.push("missing-field:c_orderTeam.$orderRwdBase[2]");
  }

  const flowers = mapByNumericId(flowerRows, (row, id) => ({
    id,
    experience: toFiniteNumber(row.exp, null),
  }));
  const flowerLevelExact = new Map(
    flowerLevelRows
      .map((row) => {
        const id = String(row?.id ?? "");
        return id
          ? [id, {
              id,
              harvestExp: toFiniteNumber(row.harvestExp, null),
            }]
          : null;
      })
      .filter(Boolean),
  );
  const flowerLevelCfg = mapByNumericId(flowerLevelCfgRows, (row, id) => ({
    id,
    harvestExp: toFiniteNumber(row.harvestExp, null),
  }));
  const flowerArts = mapByNumericId(flowerArtRows, (row, id) => ({
    id,
    experiencePrice: itemAmount(row.cPrice),
    experiencePriceKnown: hasItemAmount(row.cPrice),
    flowerIds: Array.isArray(row.flowers)
      ? row.flowers.map((value) => toPositiveInteger(value)).filter(Boolean)
      : [],
  }));
  const mainTasks = mapByNumericId(mainTaskRows, (row, id) => ({
    id,
    experienceReward: itemAmount(row.rewards),
  }));
  const cyclicNotes = mapByNumericId(cyclicNoteRows, (row, id) => ({
    id,
    experienceReward: itemAmount(row.reward),
  }));
  const cyclicStoryGlobals = cyclicStoryRows.find((row) => Number(row.id) === -1) || null;
  const cyclicStories = mapByNumericId(
    cyclicStoryRows.filter((row) => Number(row.id) > 0),
    (row, id) => ({
      id,
      cost: toFiniteNumber(row.cost, null),
    }),
  );
  const cyclicStoryExpOrderMax = toFiniteNumber(cyclicStoryGlobals?.$expValueMax, null);
  const cyclicStoryExpValueRaw = toFiniteNumber(cyclicStoryGlobals?.$expValue, null);
  if (cyclicStoryExpOrderMax == null || cyclicStoryExpValueRaw == null) {
    reasons.push("missing-field:c_actCyclicStory.$expValueMax/$expValue");
  }
  const teamOrders = mapByNumericId(
    teamOrderRows.filter((row) => Number(row.id) > 0),
    (row, id) => ({
      id,
      magnification: toFiniteNumber(row.magnification, null),
    }),
  );
  const flowerAdvanceSkillById = new Map(
    advanceSkillRows
      .map((row) => [String(row.id), row]),
  );
  const fashionSuits = mapByNumericId(fashionSuitRows, (row, id) => ({
    id,
    unitIds: Array.isArray(row.unitId)
      ? row.unitId.map((value) => toPositiveInteger(value)).filter(Boolean)
      : [],
    triggerAttributeId: toPositiveInteger(row.attrExt?.[0]?.[0]),
    triggerLimit: toPositiveInteger(row.attrExt?.[0]?.[1]),
    experienceAdd: toFiniteNumber(row.specialValue?.[0], null) == null
      ? null
      : toFiniteNumber(row.specialValue[0], 0) / 10_000,
  }));

  for (const [name, map, field] of [
    ["c_flower", flowers, "experience"],
    ["c_flowerLvlCfg", flowerLevelCfg, "harvestExp"],
    ["c_flowerArt", flowerArts, "experiencePrice"],
  ]) {
    if (![...map.values()].some((row) => toFiniteNumber(row[field], null) != null)) {
      reasons.push(`missing-experience-field:${name}.${field}`);
    }
  }

  // The local static config can lag the server: orders may reference flowers that
  // only exist in a newer c_flower. `c_item` ships those ids earlier (with a
  // placeholder name), so its colour grade gives a data-derived per-flower
  // experience ceiling instead of an unanswerable "unknown".
  const itemColorById = new Map();
  try {
    const itemTable = findConfigTable(raw, "c_item");
    if (itemTable) {
      for (const row of decodeConfigRows(itemTable, "c_item")) {
        const id = toFiniteNumber(row?.id, null);
        const color = toFiniteNumber(row?.color, null);
        if (id != null && color != null) itemColorById.set(id, color);
      }
    }
  } catch {
    // Optional table: the ceiling simply falls back to the global maximum.
  }
  const flowerExpCeilingByColor = new Map();
  let maxFlowerExperience = 0;
  for (const flower of flowers.values()) {
    const exp = toFiniteNumber(flower.experience, null);
    if (exp == null || exp <= 0) continue;
    if (exp > maxFlowerExperience) maxFlowerExperience = exp;
    const color = itemColorById.get(flower.id);
    if (color == null) continue;
    if (exp > (flowerExpCeilingByColor.get(color) || 0)) {
      flowerExpCeilingByColor.set(color, exp);
    }
  }

  return {
    compatible: reasons.length === 0,
    reasons,
    sourcePath: filePath,
    monthCardExpAdd: toFiniteNumber(monthCardGlobals?.$expAdd, 0) / 10_000,
    flowers,
    flowerExpCeilingByColor,
    maxFlowerExperience,
    itemColorById,
    flowerLevelExact,
    flowerLevelCfg,
    flowerArts,
    mainTasks,
    cyclicNotes,
    cyclicStories,
    cyclicStory: {
      expOrderMax: cyclicStoryExpOrderMax,
      expValue: cyclicStoryExpValueRaw == null ? null : cyclicStoryExpValueRaw / 10_000,
    },
    flowerAdvanceSkillById,
    fashionSuits,
    teamOrder: {
      rewardBaseExperience: itemAmount(teamOrderGlobals?.$orderRwdBase),
      orders: teamOrders,
    },
  };
}

export function loadExperienceSettlementConfig(filePath = getDefaultStaticConfigPath()) {
  const cacheKey = String(filePath);
  if (configCache.has(cacheKey)) return configCache.get(cacheKey);
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
    const config = buildConfig(filePath, raw);
    configCache.set(cacheKey, config);
    return config;
  } catch (error) {
    const config = {
      compatible: false,
      reasons: [`config-read-failed:${error?.message || String(error)}`],
      sourcePath: filePath,
      monthCardExpAdd: 0,
      flowers: new Map(),
      flowerLevelExact: new Map(),
      flowerLevelCfg: new Map(),
      flowerArts: new Map(),
      mainTasks: new Map(),
      cyclicNotes: new Map(),
      cyclicStories: new Map(),
      cyclicStory: {
        expOrderMax: null,
        expValue: null,
      },
      flowerAdvanceSkillById: new Map(),
      fashionSuits: new Map(),
      teamOrder: {
        rewardBaseExperience: null,
        orders: new Map(),
      },
    };
    configCache.set(cacheKey, config);
    return config;
  }
}

