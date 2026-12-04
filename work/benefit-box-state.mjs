import fs from "node:fs";
import {
  decodeConfigRows,
  findConfigTable,
} from "./flower-level-config.mjs";
import { formatDateTime } from "./status-format.mjs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";

// 主屏幕「福利」面板里的福利宝箱。
// 官方客户端：G.BenefitBoxCtrl
//   - 数据：sync.benefitBoxTot.benefitBox = { drawCnt, resetCntTime }
//   - 元数据：c_benefitBox 的 id=-1 行 => { $boxMax, $boxCd, $rwdType }
//   - 生成规则（getBenefitBoxInfo）：drawCnt < $boxMax 且 elapsed >= $boxCd 时，
//     drawCnt += floor(elapsed / $boxCd)，resetCntTime 前进 floor(elapsed / $boxCd) * $boxCd
//   - 接口：benefitBox.draw({}) 领取一个；enterBox({point:[9,bi]}) 仅埋点，不需要调用
export const BENEFIT_BOX_IFACES = {
  draw: "gs.benefitBox.draw",
};

export const BENEFIT_BOX_TABLE = "c_benefitBox";

const DEFAULT_STATIC_CONFIG_PATH = getDefaultStaticConfigPath();
const DEFAULT_BOX_MAX = 8;
const DEFAULT_BOX_CD_SECONDS = 3600;
const STATE_PATHS = [
  ["benefitBoxTot", "benefitBox"],
  ["$benefitBoxTot", "benefitBox"],
  ["benefitBox"],
];
const configCache = new Map();

function toNumber(value, fallback = null) {
  if (value == null || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function parseTimeMs(value) {
  if (value == null || value === "") return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    return value < 1_000_000_000_000 ? value * 1000 : value;
  }
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function pickState(sync) {
  for (const path of STATE_PATHS) {
    let cursor = sync;
    for (const key of path) {
      cursor = cursor?.[key];
      if (cursor == null) break;
    }
    if (cursor && typeof cursor === "object") return cursor;
  }
  return {};
}

export function getBenefitBoxState(sync) {
  return pickState(sync);
}

export function loadBenefitBoxConfig(configPath = DEFAULT_STATIC_CONFIG_PATH) {
  const key = configPath || DEFAULT_STATIC_CONFIG_PATH;
  if (configCache.has(key)) return configCache.get(key);
  const empty = {
    boxMax: DEFAULT_BOX_MAX,
    boxCdSeconds: DEFAULT_BOX_CD_SECONDS,
    rewardTypes: [],
    available: false,
    sourcePath: null,
  };
  if (!fs.existsSync(key)) {
    configCache.set(key, empty);
    return empty;
  }
  try {
    const raw = JSON.parse(fs.readFileSync(key, "utf8"));
    const table = findConfigTable(raw, BENEFIT_BOX_TABLE);
    if (!table) {
      configCache.set(key, empty);
      return empty;
    }
    const rows = decodeConfigRows(table, BENEFIT_BOX_TABLE);
    const meta = rows.find((row) => Array.isArray(row.$rwdType) || row.$boxMax != null) || null;
    const boxMax = toNumber(meta?.$boxMax, null);
    const boxCdSeconds = toNumber(meta?.$boxCd, null);
    const config = {
      boxMax: boxMax != null && boxMax > 0 ? Math.floor(boxMax) : DEFAULT_BOX_MAX,
      boxCdSeconds: boxCdSeconds != null && boxCdSeconds > 0
        ? Math.floor(boxCdSeconds)
        : DEFAULT_BOX_CD_SECONDS,
      rewardTypes: Array.isArray(meta?.$rwdType)
        ? meta.$rwdType.map((value) => toNumber(value, null)).filter((value) => value != null)
        : [],
      available: Boolean(meta),
      sourcePath: `${key}: ${BENEFIT_BOX_TABLE}`,
    };
    configCache.set(key, config);
    return config;
  } catch {
    configCache.set(key, empty);
    return empty;
  }
}

function formatDuration(seconds) {
  const total = Math.max(0, Math.round(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = total % 60;
  if (hours > 0) return `${hours}小时${minutes}分`;
  if (minutes > 0) return `${minutes}分${rest}秒`;
  return `${rest}秒`;
}

/**
 * 复刻客户端 getBenefitBoxInfo：宝箱按 $boxCd 逐小时累积，上限 $boxMax，
 * 读取时惰性结算，不改写服务端数据。
 */
function resolveAvailableBoxes(state, config, nowMs) {
  const rawDrawCnt = toNumber(state?.drawCnt, null);
  const resetAtMs = parseTimeMs(state?.resetCntTime);
  const boxMax = config.boxMax;
  const boxCdSeconds = config.boxCdSeconds;
  if (rawDrawCnt == null) {
    return {
      known: false,
      drawCnt: null,
      availableCount: 0,
      boxMax,
      boxCdSeconds,
      resetAtMs,
      nextBoxAtMs: null,
      secondsToNextBox: null,
      cappedAtMax: false,
    };
  }
  let availableCount = rawDrawCnt;
  let nextResetAtMs = resetAtMs;
  if (resetAtMs != null && rawDrawCnt < boxMax) {
    const elapsedSeconds = Math.max(0, Math.floor((nowMs - resetAtMs) / 1000));
    if (elapsedSeconds >= boxCdSeconds) {
      const gained = Math.floor(elapsedSeconds / boxCdSeconds);
      availableCount = Math.min(rawDrawCnt + gained, boxMax);
      nextResetAtMs = resetAtMs + gained * boxCdSeconds * 1000;
    }
  }
  const cappedAtMax = availableCount >= boxMax;
  const nextBoxAtMs = cappedAtMax || nextResetAtMs == null
    ? null
    : nextResetAtMs + boxCdSeconds * 1000;
  return {
    known: true,
    drawCnt: rawDrawCnt,
    availableCount: Math.max(0, Math.floor(availableCount)),
    boxMax,
    boxCdSeconds,
    resetAtMs,
    nextBoxAtMs,
    secondsToNextBox: nextBoxAtMs == null ? null : Math.max(0, (nextBoxAtMs - nowMs) / 1000),
    cappedAtMax,
  };
}

export function summarizeBenefitBoxStatus(sync, options = {}) {
  const config = options.config || loadBenefitBoxConfig(options.configPath);
  const nowMs = toNumber(options.nowMs, Date.now());
  const state = getBenefitBoxState(sync);
  const boxes = resolveAvailableBoxes(state, config, nowMs);
  const pendingActions = [];
  if (boxes.known) {
    for (let i = 0; i < boxes.availableCount; i += 1) {
      pendingActions.push({
        kind: "benefitBox",
        iface: BENEFIT_BOX_IFACES.draw,
        args: {},
        seq: i + 1,
        reason: "benefit-box-available",
      });
    }
  }
  const availableCount = boxes.availableCount;
  let status = "idle";
  let statusText = "无宝箱";
  let reasonText = "";
  if (!boxes.known) {
    status = "unknown";
    statusText = "数据未知";
    reasonText = "尚无福利宝箱同步数据";
  } else if (availableCount > 0) {
    status = "ready";
    statusText = "可领取";
    reasonText = `福利宝箱可领 ${availableCount} 个（上限 ${boxes.boxMax}）`;
  } else if (boxes.cappedAtMax) {
    status = "full";
    statusText = "已满";
    reasonText = `福利宝箱已满 ${boxes.boxMax} 个，等待领取`;
  } else {
    status = "waiting";
    statusText = "等待生成";
    reasonText = boxes.secondsToNextBox == null
      ? "等待下一个福利宝箱"
      : `下一个宝箱约 ${formatDuration(boxes.secondsToNextBox)}后`;
  }
  return {
    ...boxes,
    state,
    status,
    statusText,
    reasonText,
    configAvailable: config.available,
    configSourcePath: config.sourcePath,
    rewardTypes: config.rewardTypes,
    boxCdText: formatDuration(boxes.boxCdSeconds),
    nextBoxAtText: boxes.nextBoxAtMs == null ? null : formatDateTime(boxes.nextBoxAtMs),
    resetAtText: boxes.resetAtMs == null ? null : formatDateTime(boxes.resetAtMs),
    canReceive: availableCount > 0,
    availableText: boxes.known ? `${availableCount}/${boxes.boxMax}` : "-",
    pendingActions,
    pendingCount: pendingActions.length,
  };
}

export function getAutoReceiveBenefitBoxActions(status, options = {}) {
  if (!status || status.canReceive !== true) return [];
  const maxActions = toNumber(options.maxActions, null);
  const actions = status.pendingActions || [];
  return maxActions != null && maxActions >= 0 ? actions.slice(0, maxActions) : actions;
}
