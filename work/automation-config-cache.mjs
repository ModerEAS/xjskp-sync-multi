// 静态配置表的**读取与缓存**：c_shop_giftbag / c_share / c_lvl。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（第三步第 2 批），逻辑零改动。
// 为什么单独成模块：这三张表都按「配置路径 → 解码结果」缓存，是纯读取（无网络、无 ws），
//   与业务判断分开后可以脱离主循环单测。
// 纪律：额度上限必须实解静态表，不许估算（AGENTS §18.1）。

import fs from "node:fs";

import { loadAccountLevelConfig } from "./account-level-config.mjs";
import { decodeConfigRows, findConfigTable } from "./flower-level-config.mjs";
import { toFiniteNumber } from "./garden-item-utils.mjs";
import { getAccountUserData } from "./garden-resource-status.mjs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";
import { formatAccountLevelProgress } from "./status-format.mjs";
import {
  isShareQuotaExhausted,
  parseShareTot,
  readShareDailyLimit,
} from "./video-reward.mjs";

export let cachedAccountLevelConfigPath = null;

export let cachedAccountLevelRows = null;

// 免费礼包（路径 C）的清单来源是静态表 c_shop_giftbag，不是 gs.shopGiftbag.enter 的返回体
// （enter 只回 G.IShopGiftbag 的 dRecord/buyTimeRecord 等记录）。这里按配置路径缓存解码结果。
export const cShopGiftbagRowsCache = new Map();

export function loadShopGiftbagConfigRows(configPath = process.env.STATIC_CONFIG_PATH || getDefaultStaticConfigPath()) {
  if (cShopGiftbagRowsCache.has(configPath)) return cShopGiftbagRowsCache.get(configPath);
  let rows = [];
  try {
    if (fs.existsSync(configPath)) {
      const raw = JSON.parse(fs.readFileSync(configPath, "utf8"));
      const table = findConfigTable(raw, "c_shop_giftbag");
      if (table) rows = decodeConfigRows(table, "c_shop_giftbag");
    }
  } catch {
    rows = [];
  }
  cShopGiftbagRowsCache.set(configPath, rows);
  return rows;
}

// 每日额度门控的上限来源：静态表 c_share（88 行）。必须实解，不许估算（AGENTS 18.1）。
// 与 loadShopGiftbagConfigRows 同样是「按配置路径缓存解码结果」。
export const cShareRowsCache = new Map();

export function loadShareConfigRows(configPath = process.env.STATIC_CONFIG_PATH || getDefaultStaticConfigPath()) {
  if (cShareRowsCache.has(configPath)) return cShareRowsCache.get(configPath);
  let rows = [];
  try {
    if (fs.existsSync(configPath)) {
      const raw = JSON.parse(fs.readFileSync(configPath, "utf8"));
      const table = findConfigTable(raw, "c_share");
      if (table) rows = decodeConfigRows(table, "c_share");
    }
  } catch {
    rows = [];
  }
  cShareRowsCache.set(configPath, rows);
  return rows;
}

/**
 * 单入口额度检查：读同步包 shareTot（当日已领次数）+ c_share.limit（当日上限）。
 * 纯计算在 work/video-reward.mjs；这里只负责取配置与取同步包。
 * 上限或已领次数读不到时**不拦**（fail-open，见该文件头注释的论证），只由调用方打日志。
 */
export function checkVideoShareQuota(shareId, syncValue, nowMs = Date.now(), confirmedUsage) {
  return isShareQuotaExhausted(shareId, {
    shareTot: parseShareTot(syncValue),
    limitInfo: readShareDailyLimit(shareId, { configRows: loadShareConfigRows() }),
    nowMs,
    confirmedUsage,
  });
}

export function firstFiniteNumber(source, keys) {
  for (const key of keys) {
    const n = toFiniteNumber(source?.[key], null);
    if (n != null) return n;
  }
  return null;
}

export function loadAccountLevelRows(configPath = process.env.STATIC_CONFIG_PATH || getDefaultStaticConfigPath()) {
  if (cachedAccountLevelRows && cachedAccountLevelConfigPath === configPath) return cachedAccountLevelRows;
  cachedAccountLevelConfigPath = configPath;
  cachedAccountLevelRows = new Map();
  try {
    if (!fs.existsSync(configPath)) return cachedAccountLevelRows;
    cachedAccountLevelRows = loadAccountLevelConfig(configPath).levels;
  } catch {
    cachedAccountLevelRows = new Map();
  }
  return cachedAccountLevelRows;
}

export function summarizeAccountLevel(syncValue, options = {}) {
  const user = getAccountUserData(syncValue);
  const level = firstFiniteNumber(user, ["lvl", "lv", "level", "usrLvl", "usrLevel"]);
  const currentExp = firstFiniteNumber(user, ["lvlExp", "lvExp", "exp", "curExp", "currentExp", "usrExp"]);
  const directRequiredExp = firstFiniteNumber(user, ["nextExp", "needExp", "requiredExp", "maxExp", "upExp", "levelExp"]);
  const levelRow = level == null ? null : loadAccountLevelRows().get(level);
  const requiredExp = directRequiredExp ?? toFiniteNumber(levelRow?.exp, null);
  const serverIdx = toFiniteNumber(options.serverIdx ?? syncValue?.$loginServerIdx ?? syncValue?.serverIdx, null);
  const progressText = formatAccountLevelProgress({ currentExp, requiredExp });
  return {
    level,
    currentExp,
    requiredExp,
    nextLevel: level == null ? null : level + 1,
    progressText,
    serverIdx,
    serverText: serverIdx == null ? null : `区服 ${serverIdx}`,
    source: serverIdx == null ? null : "gwLogin.acc.lastGsIdx",
    lastGsIdx: serverIdx,
    sourcePath: "$usrTot.data + c_lvl",
  };
}

export function roundPercent(value) {
  return Number.isFinite(value) ? Number(value.toFixed(2)) : null;
}
