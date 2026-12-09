import fs from "node:fs";
import path from "node:path";

import { decodeConfigRows, findConfigTable } from "./flower-level-config.mjs";
import { loadAccountLevelConfig } from "./account-level-config.mjs";
import { loadCyclicNoteConfig } from "./cyclic-note-state.mjs";
import { loadCyclicStoryConfig } from "./cyclic-story-state.mjs";
import { loadExperienceSettlementConfig } from "./experience-settlement.mjs";
import { loadFlowerLevelConfig } from "./flower-level-config.mjs";
import { loadFlowerSourceConfig } from "./flower-source-state.mjs";
import { loadFmlLandLevelConfig } from "./fml-land-state.mjs";
import { loadFreeWaterConfig } from "./free-water-state.mjs";
import { loadMainTaskConfig } from "./main-task-state.mjs";
import { loadMaterialShopConfig } from "./material-shop-state.mjs";
import {
  loadFlowerArtConfig,
  loadItemNameMap,
  loadOrderCustomerNpcConfig,
  loadOrderFlowerConfig,
} from "./order-state.mjs";
import { loadPearlConfig } from "./pearl-state.mjs";
import { loadTeamOrderConfig } from "./team-order-state.mjs";
import { loadWaterwheelConfig } from "./waterwheel-state.mjs";
import { sha256 } from "./sync-static-config-codec.mjs";

// 兼容性审计：自动化接口引用、业务配置加载器、静态表与游戏接口审计。
function expectedInterfaceAudit(src) {
  const interfaces = [
    "gs.usrLand.refresh",
    "gs.usrLand.plant",
    "gs.usrLand.plantBatch",
    "gs.usrLand.water",
    "gs.usrLand.waterBatch",
    "gs.waterwheel.enter",
    "gs.waterwheel.recv",
    "gs.freeWater.recv",
  ];
  return Object.fromEntries(interfaces.map((iface) => [iface, src.includes(iface)]));
}

const AUTOMATION_SCAN_EXCLUDED_DIRECTORIES = new Set([
  "game-pkg",
  "game-pkg-latest",
  "node_modules",
  "outputs",
  "runtime",
]);

const AUTOMATION_INTERFACE_LITERAL_PATTERN = /(["'`])(gs\.[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+)\1/g;

export function collectAutomationInterfaceReferences({ sourceDir = "work" } = {}) {
  const interfaces = new Set();

  function visit(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!AUTOMATION_SCAN_EXCLUDED_DIRECTORIES.has(entry.name)) {
          visit(path.join(directory, entry.name));
        }
        continue;
      }
      if (!entry.isFile() || !/\.(?:mjs|js)$/i.test(entry.name)) continue;
      if (/\.test\.(?:mjs|js)$/i.test(entry.name)) continue;
      if (entry.name === "sync-latest-static-config.mjs") continue;
      const source = fs.readFileSync(path.join(directory, entry.name), "utf8");
      for (const match of source.matchAll(AUTOMATION_INTERFACE_LITERAL_PATTERN)) {
        interfaces.add(match[2]);
      }
    }
  }

  visit(sourceDir);
  return [...interfaces].sort();
}

export function compareAutomationInterfaceCompatibility({
  interfaces = [],
  baselineGameJsSource = "",
  latestGameJsSource = "",
} = {}) {
  const result = {
    referencedCount: interfaces.length,
    preservedInLatest: [],
    removedFromLatest: [],
    addedInLatest: [],
    unverified: [],
  };
  for (const iface of interfaces) {
    const inBaseline = baselineGameJsSource.includes(iface);
    const inLatest = latestGameJsSource.includes(iface);
    if (inBaseline && inLatest) result.preservedInLatest.push(iface);
    else if (inBaseline) result.removedFromLatest.push(iface);
    else if (inLatest) result.addedInLatest.push(iface);
    else result.unverified.push(iface);
  }
  return {
    ...result,
    compatible: result.removedFromLatest.length === 0,
  };
}

function mapHasRows(value, key) {
  return value?.[key] instanceof Map && value[key].size > 0;
}

function objectHasRows(value, key) {
  return value?.[key] && typeof value[key] === "object" && Object.keys(value[key]).length > 0;
}

const DEFAULT_BUSINESS_CONFIG_LOADERS = Object.freeze([
  {
    name: "accountLevel",
    load: loadAccountLevelConfig,
    validate: (value) => mapHasRows(value, "levels") ? [] : ["account-level-table-empty"],
  },
  {
    name: "flowerLevel",
    load: loadFlowerLevelConfig,
    validate: (value) => mapHasRows(value, "flowerLvlById") && mapHasRows(value, "flowerLvlCfgByLvl")
      ? [] : ["flower-level-tables-empty"],
  },
  {
    name: "flowerSource",
    load: loadFlowerSourceConfig,
    validate: (value) => mapHasRows(value, "flowerById") && mapHasRows(value, "itemById")
      ? [] : ["flower-source-tables-empty"],
  },
  { name: "experienceSettlement", load: loadExperienceSettlementConfig },
  {
    name: "freeWater",
    load: loadFreeWaterConfig,
    validate: (value) => Array.isArray(value?.timePeriods) && value.timePeriods.length > 0 && Number(value?.itemId) > 0
      ? [] : ["free-water-contract-invalid"],
  },
  {
    name: "waterwheel",
    load: loadWaterwheelConfig,
    validate: (value) => Number(value?.bucketGetMax) > 0 && Number(value?.bucketWaterMax) >= Number(value?.bucketWaterMin)
      ? [] : ["waterwheel-contract-invalid"],
  },
  {
    name: "familyLand",
    load: loadFmlLandLevelConfig,
    validate: (value) => mapHasRows(value, "fmlLandLvlById") ? [] : ["family-land-levels-empty"],
  },
  {
    name: "pearl",
    load: loadPearlConfig,
    validate: (value) => Number(value?.pearlItemId) > 0 && objectHasRows(value, "places")
      ? [] : ["pearl-contract-invalid"],
  },
  {
    name: "materialShop",
    load: loadMaterialShopConfig,
    validate: (value) => Array.isArray(value?.rows) && value.rows.length > 0 && Number(value?.autoRefreshSeconds) > 0
      ? [] : ["material-shop-contract-invalid"],
  },
  {
    name: "mainTask",
    load: loadMainTaskConfig,
    validate: (value) => mapHasRows(value, "tasks") ? [] : ["main-task-table-empty"],
  },
  {
    name: "cyclicNote",
    load: loadCyclicNoteConfig,
    validate: (value) => mapHasRows(value, "actCyclicNote") && mapHasRows(value, "taskType")
      ? [] : ["cyclic-note-tables-empty"],
  },
  {
    name: "cyclicStory",
    load: loadCyclicStoryConfig,
    validate: (value) => mapHasRows(value, "orders")
      && Number(value?.globals?.expOrderMax) > 0
      && Number(value?.globals?.expValue) >= 0
      && mapHasRows(value, "flowers")
      && objectHasRows(value, "itemNames")
      ? [] : ["cyclic-story-contract-invalid"],
  },
  {
    name: "flowerArt",
    load: loadFlowerArtConfig,
    validate: (value) => objectHasRows(value, "arts") ? [] : ["flower-art-table-empty"],
  },
  {
    name: "itemNames",
    load: loadItemNameMap,
    validate: (value) => value && Object.keys(value).length > 0 ? [] : ["item-name-table-empty"],
  },
  {
    name: "residentOrderNpc",
    load: loadOrderCustomerNpcConfig,
    validate: (value) => Array.isArray(value?.npcIds)
      && value.npcIds.length > 0
      && (value.npcMaxDay == null || (Number.isInteger(value.npcMaxDay) && value.npcMaxDay > 0))
      ? [] : ["resident-order-npc-table-empty"],
  },
  {
    name: "residentOrder",
    load: loadOrderFlowerConfig,
    validate: (value) => Number(value?.orderMax) > 0 && Number(value?.dailyMax) > 0
      ? [] : ["resident-order-contract-invalid"],
  },
  {
    name: "teamOrder",
    load: loadTeamOrderConfig,
    validate: (value) => mapHasRows(value, "orders") && Number(value?.maxOrderNum) > 0 && Array.isArray(value?.rewardBase)
      ? [] : ["team-order-contract-invalid"],
  },
]);

export function auditBusinessConfigLoaders(configPath, loaders = DEFAULT_BUSINESS_CONFIG_LOADERS) {
  const results = loaders.map(({ name, load, validate }) => {
    try {
      const loaded = load(configPath);
      const reasons = [
        ...(loaded?.compatible === false
          ? (Array.isArray(loaded.reasons) && loaded.reasons.length > 0
            ? loaded.reasons.map(String)
            : ["loader-reported-incompatible"])
          : []),
        ...(typeof validate === "function" ? (validate(loaded) || []).map(String) : []),
      ];
      return { name, compatible: reasons.length === 0, reasons };
    } catch (error) {
      return {
        name,
        compatible: false,
        reasons: [error?.message || String(error)],
      };
    }
  });
  return {
    compatible: results.every((result) => result.compatible),
    loaderCount: results.length,
    results,
  };
}

export function assertSyncCompatibility({ automationInterfaces, businessConfig } = {}) {
  const problems = [];
  if (automationInterfaces?.compatible !== true) {
    const removed = automationInterfaces?.removedFromLatest || [];
    problems.push(`removed interfaces: ${removed.join(", ") || "unknown"}`);
  }
  if (businessConfig?.compatible !== true) {
    const failed = (businessConfig?.results || [])
      .filter((result) => !result.compatible)
      .map((result) => `${result.name} (${(result.reasons || []).join(", ")})`);
    problems.push(`business config: ${failed.join("; ") || "unknown"}`);
  }
  if (problems.length === 0) return;
  const error = new Error(`Game version compatibility check failed: ${problems.join(" | ")}`);
  error.code = "SYNC_COMPATIBILITY_FAILED";
  throw error;
}

function buildStaticConfigAudit(configPath) {
  const audit = {
    configPath,
    waterDropItemId: 7,
    tables: {},
  };
  try {
    const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
    const waterwheelTable = findConfigTable(config, "c_waterwheel");
    const waterwheelRows = waterwheelTable ? decodeConfigRows(waterwheelTable, "c_waterwheel") : [];
    const waterwheel = waterwheelRows[0] || {};
    audit.tables.c_waterwheel = {
      present: Boolean(waterwheelTable),
      rowCount: waterwheelRows.length,
      hasBucketGetMax: waterwheel.$bucketGetMax != null,
      bucketGetMax: waterwheel.$bucketGetMax ?? null,
      hasBucketWaterNum: Array.isArray(waterwheel.$bucketWaterNum),
      bucketWaterNumRangeCount: Array.isArray(waterwheel.$bucketWaterNum) ? waterwheel.$bucketWaterNum.length : 0,
      hasBucketAdvRate: waterwheel.$bucketAdvRate != null,
    };

    const gameCfgTable = findConfigTable(config, "c_gameCfg");
    const gameCfgRows = gameCfgTable ? decodeConfigRows(gameCfgTable, "c_gameCfg") : [];
    const gameCfg = gameCfgRows[0] || {};
    audit.tables.c_gameCfg = {
      present: Boolean(gameCfgTable),
      rowCount: gameCfgRows.length,
      hasInitWaterMax: gameCfg.$initWaterMax != null,
      initWaterMax: gameCfg.$initWaterMax ?? null,
      hasPlantWaterCost: gameCfg.$plantWaterCost != null,
      plantWaterCost: gameCfg.$plantWaterCost ?? null,
      hasFreeWaterNum: Array.isArray(gameCfg.$freeWaterNum),
      freeWaterNum: gameCfg.$freeWaterNum ?? null,
      hasFreeWaterTime: Array.isArray(gameCfg.$freeWaterTime),
      freeWaterSlotCount: Array.isArray(gameCfg.$freeWaterTime) ? gameCfg.$freeWaterTime.length : 0,
    };
  } catch (err) {
    audit.error = err.message;
  }
  return audit;
}

const STATIC_TABLE_COUNT_NAMES = ["c_flower", "c_flowerArt", "c_flowerVase", "c_item"];

export function summarizeStaticConfigTables(config, tableNames = STATIC_TABLE_COUNT_NAMES) {
  const out = {};
  for (const tableName of tableNames) {
    const table = findConfigTable(config, tableName);
    const rows = table ? decodeConfigRows(table, tableName) : [];
    out[tableName] = {
      present: Boolean(table),
      rowCount: rows.length,
      effectiveRowCount: rows.filter((row) => {
        const id = Number(row?.id);
        return !Number.isFinite(id) || id >= 0;
      }).length,
    };
  }
  return out;
}

export function summarizeStaticConfigTableFile(configPath) {
  try {
    const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
    return summarizeStaticConfigTables(config);
  } catch (err) {
    return { error: err.message };
  }
}

export function diffStaticConfigTableCounts(previous, current) {
  if (!previous || previous.error || !current || current.error) return null;
  const out = {};
  for (const tableName of new Set([...Object.keys(previous), ...Object.keys(current)])) {
    const before = previous[tableName] || {};
    const after = current[tableName] || {};
    out[tableName] = {
      rowCountDelta: (after.rowCount ?? 0) - (before.rowCount ?? 0),
      effectiveRowCountDelta: (after.effectiveRowCount ?? 0) - (before.effectiveRowCount ?? 0),
    };
  }
  return out;
}

export function readJsonIfExists(filePath) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

export function buildGameInterfaceAudit({ gameJsPath, staticConfigPath }) {
  const src = fs.readFileSync(gameJsPath, "utf8");
  const expectedInterfaces = expectedInterfaceAudit(src);
  return {
    gameJsPath,
    gameJsSha256: sha256(Buffer.from(src, "utf8")),
    expectedInterfaces,
    allExpectedInterfacesPresent: Object.values(expectedInterfaces).every(Boolean),
    staticConfig: buildStaticConfigAudit(staticConfigPath),
    syncAssumptions: {
      waterDropItemId: 7,
      waterwheelStateFields: ["advList", "count"],
      freeWaterStateFields: ["recvIdx", "rTime"],
      videoBucketPolicy: "do-not-call-gs.waterwheel.skip; keep video buckets unclaimed",
    },
  };
}
