import fs from "node:fs";
import {
  decodeConfigRows,
  findConfigTable,
} from "./flower-level-config.mjs";
import { getWaterDropStatus } from "./garden-state.mjs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";

export const WATERWHEEL_IFACES = {
  enter: "gs.waterwheel.enter",
  recv: "gs.waterwheel.recv",
  skip: "gs.waterwheel.skip",
};

export const DEFAULT_WATERWHEEL_THRESHOLD = 16;

const DEFAULT_STATIC_CONFIG_PATH = getDefaultStaticConfigPath();
const WATERWHEEL_CFG_TABLE = "c_waterwheel";
const DEFAULT_WATERWHEEL_CONFIG = {
  bucketCreateCd: 30,
  bucketExistMax: 8,
  bucketGetMax: 60,
  bucketWaterRangeText: "3-7",
  bucketWaterMin: 3,
  bucketWaterMax: 7,
  bucketShareId: 9,
};

const configCache = new Map();

function toNumber(value, fallback = 0) {
  if (value == null || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeNumberList(value) {
  return (Array.isArray(value) ? value : [])
    .map((item) => toNumber(item, null))
    .filter((item) => item != null);
}

function loadWaterwheelMeta(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const config = JSON.parse(fs.readFileSync(filePath, "utf8"));
  const table = findConfigTable(config, WATERWHEEL_CFG_TABLE);
  const rows = decodeConfigRows(table, WATERWHEEL_CFG_TABLE);
  return rows.find((row) => toNumber(row.id, 0) < 0) || rows[0] || {};
}

function normalizeWaterReward(bucketWaterNum) {
  const values = (Array.isArray(bucketWaterNum) ? bucketWaterNum : [])
    .map((row) => Array.isArray(row) ? toNumber(row[1], null) : null)
    .filter((item) => item != null);
  if (!values.length) {
    return {
      bucketWaterMin: DEFAULT_WATERWHEEL_CONFIG.bucketWaterMin,
      bucketWaterMax: DEFAULT_WATERWHEEL_CONFIG.bucketWaterMax,
      bucketWaterRangeText: DEFAULT_WATERWHEEL_CONFIG.bucketWaterRangeText,
    };
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  return {
    bucketWaterMin: min,
    bucketWaterMax: max,
    bucketWaterRangeText: `${min}-${max}`,
  };
}

export function loadWaterwheelConfig(filePath = DEFAULT_STATIC_CONFIG_PATH) {
  if (configCache.has(filePath)) return configCache.get(filePath);

  const meta = loadWaterwheelMeta(filePath);
  const reward = normalizeWaterReward(meta.$bucketWaterNum);
  const loaded = {
    sourcePath: filePath,
    tableName: WATERWHEEL_CFG_TABLE,
    bucketCreateCd: toNumber(meta.$bucketCreateCd, DEFAULT_WATERWHEEL_CONFIG.bucketCreateCd),
    bucketExistMax: toNumber(meta.$bucketExistMax, DEFAULT_WATERWHEEL_CONFIG.bucketExistMax),
    bucketGetMax: toNumber(meta.$bucketGetMax, DEFAULT_WATERWHEEL_CONFIG.bucketGetMax),
    bucketWaterRangeText: reward.bucketWaterRangeText,
    bucketWaterMin: reward.bucketWaterMin,
    bucketWaterMax: reward.bucketWaterMax,
    bucketShareId: toNumber(meta.$bucketShareId, DEFAULT_WATERWHEEL_CONFIG.bucketShareId),
  };
  configCache.set(filePath, loaded);
  return loaded;
}

function safeLoadWaterwheelConfig(options = {}) {
  if (Object.hasOwn(options, "config")) {
    const config = options.config || {};
    const reward = config.bucketWaterNum
      ? normalizeWaterReward(config.bucketWaterNum)
      : {
          bucketWaterMin: toNumber(config.bucketWaterMin, DEFAULT_WATERWHEEL_CONFIG.bucketWaterMin),
          bucketWaterMax: toNumber(config.bucketWaterMax, DEFAULT_WATERWHEEL_CONFIG.bucketWaterMax),
          bucketWaterRangeText: config.bucketWaterRangeText || DEFAULT_WATERWHEEL_CONFIG.bucketWaterRangeText,
        };
    return { ...DEFAULT_WATERWHEEL_CONFIG, ...config, ...reward };
  }
  try {
    return loadWaterwheelConfig(options.configPath || DEFAULT_STATIC_CONFIG_PATH);
  } catch {
    return DEFAULT_WATERWHEEL_CONFIG;
  }
}

export function getWaterwheelState(sync) {
  return sync?.waterwheel || sync?.waterwheelTot?.waterwheel || {};
}

export function summarizeWaterwheelStatus(sync, options = {}) {
  const config = safeLoadWaterwheelConfig(options);
  const nowMs = options.nowMs ?? Date.now();
  const autoReceiveEnabled = options.autoReceiveEnabled !== false;
  const configuredSkipVideoBucketsEnabled = options.skipVideoBuckets === true;
  const skipVideoBucketsEnabled = autoReceiveEnabled && configuredSkipVideoBucketsEnabled;
  const state = getWaterwheelState(sync);
  const exists = Boolean(state && Object.keys(state).length);
  const waterDrop = getWaterDropStatus(sync, nowMs);
  const threshold = Math.max(0, toNumber(options.waterDropThreshold, DEFAULT_WATERWHEEL_THRESHOLD));
  const plantWaterRefill = options.plantWaterRefill || null;
  const requiresPlantWaterRefill = Boolean(plantWaterRefill);
  const hasPlantWaterNeed = !requiresPlantWaterRefill || Boolean(plantWaterRefill.needsPlanting);
  const claimedBucketCount = Math.max(0, toNumber(state.count, 0));
  const maxBucketCount = Math.max(0, toNumber(config.bucketGetMax, DEFAULT_WATERWHEEL_CONFIG.bucketGetMax));
  const remainingBucketCount = Math.max(0, maxBucketCount - claimedBucketCount);
  const nextBucketNo = remainingBucketCount > 0 ? claimedBucketCount + 1 : null;
  const videoBucketList = normalizeNumberList(state.advList);
  const nextBucketIsVideo = nextBucketNo != null && videoBucketList.includes(nextBucketNo);
  const waterDropLow = hasPlantWaterNeed && waterDrop.count < threshold;

  let reason = "ready";
  let reasonText = "可领取普通水桶";
  if (!exists) {
    reason = "no-waterwheel-state";
    reasonText = "暂无水车状态";
  } else if (!autoReceiveEnabled) {
    reason = options.autoReceiveDisabledReason || "profile-setting-disabled";
    reasonText = options.autoReceiveDisabledReasonText || "账号已关闭领取水车水桶";
  } else if (!hasPlantWaterNeed) {
    reason = plantWaterRefill?.reason || "no-planting-need";
    reasonText = plantWaterRefill?.reasonText || "当前没有需要种植的土地组";
  } else if (!waterDropLow) {
    reason = "water-drop-not-low";
    reasonText = `当前水滴 ${waterDrop.count} >= ${threshold}`;
  } else if (remainingBucketCount <= 0) {
    reason = "no-bucket-remaining";
    reasonText = "今日水桶已到上限";
  } else if (nextBucketIsVideo && !skipVideoBucketsEnabled) {
    reason = "next-bucket-video-retained";
    reasonText = "下一桶是视频桶，保留不领取";
  } else if (nextBucketIsVideo) {
    reason = "ready-video-base";
    reasonText = "可跳过视频并领取当前桶基础水滴";
  }

  const canReceive = reason === "ready" || reason === "ready-video-base";
  const pendingActions = canReceive
    ? [nextBucketIsVideo
      ? {
          type: "receiveWaterwheelVideoBucketBase",
          nextBucketNo,
          steps: [
            {
              stage: "skip-video-requirement",
              iface: WATERWHEEL_IFACES.skip,
              args: {},
            },
            {
              stage: "receive-base-reward",
              iface: WATERWHEEL_IFACES.recv,
              args: {},
            },
          ],
        }
      : {
          type: "recvWaterwheelBucket",
          iface: WATERWHEEL_IFACES.recv,
          args: {},
          nextBucketNo,
        }]
    : [];

  return {
    exists,
    state,
    waterDrop,
    waterDropCount: waterDrop.count,
    waterDropText: `${waterDrop.count}/${waterDrop.displayLimit}`,
    threshold,
    waterDropLow,
    autoReceiveEnabled,
    configuredSkipVideoBucketsEnabled,
    skipVideoBucketsEnabled,
    claimedBucketCount,
    maxBucketCount,
    remainingBucketCount,
    nextBucketNo,
    nextBucketIsVideo,
    nextBucketVideoText: nextBucketNo == null ? "-" : nextBucketIsVideo ? "是" : "否",
    videoBucketList,
    plantWaterRefill,
    bucketWaterRangeText: config.bucketWaterRangeText,
    bucketWaterMin: config.bucketWaterMin,
    bucketWaterMax: config.bucketWaterMax,
    bucketExistMax: config.bucketExistMax,
    bucketCreateCd: config.bucketCreateCd,
    bucketShareId: config.bucketShareId,
    canReceive,
    pendingActions,
    reason,
    reasonText,
  };
}

export function getAutoWaterwheelActions(status) {
  return status?.canReceive ? [...(status.pendingActions || [])] : [];
}

export function getWaterwheelReceiveSyncState(beforeStatus, afterStatus) {
  const beforeWater = toNumber(beforeStatus?.waterDropCount, 0);
  const afterWater = toNumber(afterStatus?.waterDropCount, 0);
  if (afterWater > beforeWater) {
    return "synced";
  }

  const beforeClaimed = toNumber(beforeStatus?.claimedBucketCount, 0);
  const afterClaimed = toNumber(afterStatus?.claimedBucketCount, 0);
  const beforeRemaining = toNumber(beforeStatus?.remainingBucketCount, 0);
  const afterRemaining = toNumber(afterStatus?.remainingBucketCount, 0);
  if (afterClaimed > beforeClaimed || afterRemaining < beforeRemaining) {
    return "pending-water-sync";
  }

  return "unchanged";
}

export function isWaterwheelDeltaOutOfExpectedRange(beforeStatus, afterStatus) {
  const beforeWater = toNumber(beforeStatus?.waterDropCount, 0);
  const afterWater = toNumber(afterStatus?.waterDropCount, 0);
  const delta = afterWater - beforeWater;
  if (delta <= 0) return false;

  const bucketWaterMax = toNumber(beforeStatus?.bucketWaterMax ?? afterStatus?.bucketWaterMax, 0);
  return bucketWaterMax > 0 && delta > bucketWaterMax;
}
