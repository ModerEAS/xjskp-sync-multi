// work/order-shared.mjs — 订单模块共享的取值/校验工具、修炼/背包读取与双倍金币闸门（从 order-state.mjs 原样搬出）
// 由 work/order-state.mjs 按功能拆分而来（纯搬迁，逻辑与文案未改）。

import { getDoubleGoldStatus } from "./garden-state.mjs";
import { formatDateTime, formatDuration } from "./status-format.mjs";
import { CUSTOMER_DOUBLE_GOLD_MIN_REMAINING_MS, DEFAULT_ITEM_NAMES } from "./order-constants.mjs";

function toNumber(value, fallback = 0) {
  if (value == null || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function isEmptyObject(value) {
  return !value || typeof value !== "object" || Object.keys(value).length === 0;
}

function parseTimeMs(value) {
  if (value == null || value === "") return 0;
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : 0;
}

function strictNonNegativeInteger(value) {
  return value != null
    && (typeof value !== "string" || value.trim() !== "")
    && Number.isSafeInteger(Number(value))
    && Number(value) >= 0
    ? Number(value)
    : null;
}

function strictBinaryFlag(value) {
  if (value == null || (typeof value === "string" && value.trim() === "")) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && (parsed === 0 || parsed === 1)
    ? parsed
    : null;
}

function strictTimeMs(value) {
  if (value == null || (typeof value === "string" && value.trim() === "")) return null;
  const parsed = parseTimeMs(value);
  return parsed > 0 ? parsed : null;
}

function validateResidentOrderAuthority(order, { requireBoxId = false, allowMissingFinishCnt = false } = {}) {
  if (!order || typeof order !== "object") return { known: false, reason: "order-missing" };
  if (order.__specialOrderAuthorityInvalid) {
    return { known: false, reason: String(order.__specialOrderAuthorityInvalid) };
  }
  // 部分区服的居民单根本不下发 finishCnt（整份 orderMap 都没有这个字段），
  // 旧逻辑按“值非法”处理，导致所有居民单 stateKnown=false、动作被全部过滤，
  // 表现为居民单永远不提交。居民单允许缺失（按 0 处理），特殊单仍要求字段完整。
  const finishCntMissing = order.finishCnt == null
    || (typeof order.finishCnt === "string" && order.finishCnt.trim() === "");
  const finishCnt = finishCntMissing && allowMissingFinishCnt
    ? 0
    : strictNonNegativeInteger(order.finishCnt);
  if (finishCnt == null) return { known: false, reason: "finishCnt-invalid" };
  const isVideo = strictBinaryFlag(order.isVideo);
  if (isVideo == null) return { known: false, reason: "isVideo-invalid" };
  const cTimeMs = strictTimeMs(order.cTime);
  if (cTimeMs == null) return { known: false, reason: "cTime-invalid" };
  const cdTimeMs = strictTimeMs(order.cdTime);
  if (cdTimeMs == null) return { known: false, reason: "cdTime-invalid" };
  if (requireBoxId && strictNonNegativeInteger(order.boxId ?? order.box ?? order.id) == null) {
    return { known: false, reason: "boxId-invalid" };
  }
  return { known: true, finishCnt, isVideo, cTimeMs, cdTimeMs };
}

function sameLocalDay(leftMs, rightMs) {
  if (!leftMs || !rightMs) return false;
  const left = new Date(leftMs);
  const right = new Date(rightMs);
  return left.getFullYear() === right.getFullYear()
    && left.getMonth() === right.getMonth()
    && left.getDate() === right.getDate();
}

function getMapValue(map, key) {
  return map?.[key] ?? map?.[String(key)] ?? null;
}

function getUsrCountInfo(sync, countType, nowMs = Date.now(), options = {}) {
  const cntMap = sync?.$usrTot?.cntMap ?? sync?.usrTot?.cntMap ?? null;
  const hasCountMap = Boolean(cntMap)
    && typeof cntMap === "object"
    && !Array.isArray(cntMap);
  const hasRecord = hasCountMap
    && (Object.hasOwn(cntMap, countType) || Object.hasOwn(cntMap, String(countType)));
  const info = getMapValue(cntMap, countType);
  const validInfo = Boolean(info) && typeof info === "object" && !Array.isArray(info);
  const rTimeMs = parseTimeMs(validInfo ? info.rTime : null);
  const rawTdyCnt = validInfo ? info.tdyCnt ?? null : null;
  const parsedTdyCnt = toNumber(rawTdyCnt, null);
  const validTdyCnt = parsedTdyCnt != null
    && Number.isSafeInteger(parsedTdyCnt)
    && parsedTdyCnt >= 0;
  const validRTime = rTimeMs > 0;
  const isFreshToday = validInfo
    && validTdyCnt
    && validRTime
    && sameLocalDay(rTimeMs, nowMs);
  const isOfficialRefresh = options.officialRefreshZero === true
    && validInfo
    && validRTime
    && !sameLocalDay(rTimeMs, nowMs);
  const isOfficialMissingRecord = options.officialRefreshZero === true
    && hasCountMap
    && !hasRecord;
  const countKnown = isFreshToday || isOfficialRefresh || isOfficialMissingRecord;
  return {
    type: countType,
    exists: Boolean(info),
    rawTdyCnt,
    tdyCnt: countKnown ? (isFreshToday ? parsedTdyCnt : 0) : null,
    totalCount: validInfo ? toNumber(info.totCnt) : null,
    rTime: validInfo ? info.rTime ?? null : null,
    rTimeText: formatDateTime(validInfo ? info.rTime : null),
    isFreshToday,
    countKnown,
    countSource: isOfficialMissingRecord
      ? "official-missing-record"
      : isOfficialRefresh
        ? "official-refresh-zero"
        : isFreshToday
          ? "official-today-count"
          : hasCountMap
            ? "panel-invalid"
            : "panel-missing",
  };
}

function getOfficialOrderBoardCountInfo(sync, countType, nowMs = Date.now()) {
  const cntMap = sync?.$usrTot?.cntMap ?? sync?.usrTot?.cntMap ?? null;
  const base = {
    type: countType,
    exists: false,
    rawTdyCnt: null,
    tdyCnt: null,
    totalCount: null,
    rTime: null,
    rTimeText: "-",
    isFreshToday: false,
    countKnown: false,
    countSource: "panel-missing",
  };
  if (!cntMap || typeof cntMap !== "object" || Array.isArray(cntMap)) {
    return base;
  }

  const info = getMapValue(cntMap, countType);
  if (info == null) {
    return {
      ...base,
      tdyCnt: 0,
      countKnown: true,
      countSource: "official-missing-record",
    };
  }
  if (typeof info !== "object" || Array.isArray(info)) {
    return {
      ...base,
      exists: true,
      countSource: "panel-invalid",
    };
  }

  const rawRTime = info.rTime ?? null;
  const rTimeMs = parseTimeMs(rawRTime);
  const common = {
    ...base,
    exists: true,
    rawTdyCnt: info.tdyCnt ?? null,
    totalCount: toNumber(info.totCnt),
    rTime: rawRTime,
    rTimeText: formatDateTime(rawRTime),
  };
  if (!rawRTime) {
    return {
      ...common,
      tdyCnt: 0,
      countKnown: true,
      countSource: "official-refresh-zero",
    };
  }
  if (!rTimeMs) {
    return {
      ...common,
      countSource: "panel-invalid",
    };
  }
  if (rTimeMs && !sameLocalDay(rTimeMs, nowMs)) {
    return {
      ...common,
      tdyCnt: 0,
      countKnown: true,
      countSource: "official-refresh-zero",
    };
  }

  const rawTdyCnt = info.tdyCnt;
  const defaultZero = rawTdyCnt == null || rawTdyCnt === "" || rawTdyCnt === 0 || rawTdyCnt === false;
  const parsedTdyCnt = defaultZero
    ? 0
    : typeof rawTdyCnt === "number" || typeof rawTdyCnt === "string"
      ? toNumber(rawTdyCnt, null)
      : null;
  if (parsedTdyCnt == null || parsedTdyCnt < 0) {
    return {
      ...common,
      countSource: "panel-invalid",
    };
  }
  return {
    ...common,
    tdyCnt: parsedTdyCnt,
    isFreshToday: true,
    countKnown: true,
    countSource: "official-today-count",
  };
}

function getTodayStatistics(sync, nowMs = Date.now()) {
  const statisticsMap = sync?.statisticsTot?.statisticsMap || sync?.statisticsMap || {};
  const rows = Object.entries(statisticsMap)
    .map(([key, row]) => {
      const dayId = toNumber(row?.dayId ?? key, null);
      return {
        key,
        dayId,
        dayText: dayId ? formatDateTime(dayId) : "-",
        sameDay: dayId ? sameLocalDay(dayId, nowMs) : false,
        row,
      };
    })
    .filter((entry) => entry.row && typeof entry.row === "object")
    .sort((a, b) => (b.dayId || 0) - (a.dayId || 0));
  return rows.find((entry) => entry.sameDay) || rows[0] || null;
}

function normalizeCountPair(value) {
  if (Array.isArray(value)) {
    return {
      itemId: toNumber(value[0], null),
      count: toNumber(value[1]),
      raw: value,
    };
  }
  if (value && typeof value === "object") {
    return {
      itemId: toNumber(value.itemId ?? value.iid ?? value.id, null),
      count: toNumber(value.count ?? value.num),
      raw: value,
    };
  }
  return { itemId: null, count: 0, raw: value ?? null };
}

function itemName(itemId, itemNameMap = {}) {
  if (!itemId) return "-";
  const key = String(itemId);
  return itemNameMap[key] || itemNameMap[itemId] || DEFAULT_ITEM_NAMES[itemId] || `物品-${key}`;
}

function formatItemLabel(itemId, itemNameMap = {}) {
  if (!itemId) return "-";
  return `${itemName(itemId, itemNameMap)} (${itemId})`;
}

function normalizeFlowerRequirement(entry) {
  if (Array.isArray(entry)) {
    return {
      itemId: Number(entry[0]),
      need: toNumber(entry[1]),
    };
  }
  if (entry && typeof entry === "object") {
    return {
      itemId: Number(entry.itemId ?? entry.iid ?? entry.id ?? entry.flowerId),
      need: toNumber(entry.num ?? entry.need ?? entry.count),
    };
  }
  return { itemId: 0, need: 0 };
}

function getCultivateMap(sync) {
  return sync?.cultivateTot?.cultivateMap
    || sync?.cultivate?.cultivateMap
    || sync?.cultivateMap
    || {};
}

function customerDoubleGoldGate(sync, options = {}) {
  const minRemainingMs = options.doubleGoldMinRemainingMs ?? CUSTOMER_DOUBLE_GOLD_MIN_REMAINING_MS;
  const doubleGold = options.doubleGold || getDoubleGoldStatus(sync, options.nowMs ?? Date.now());
  const ready = Boolean(doubleGold.active && doubleGold.remainingMs >= minRemainingMs);
  let reasonText = "双倍金币有效";
  if (!doubleGold.active) reasonText = "双倍金币未开启";
  else if (doubleGold.remainingMs < minRemainingMs) reasonText = "双倍金币剩余不足1分钟";

  return {
    minRemainingMs,
    ready,
    reasonText,
    active: Boolean(doubleGold.active),
    remainingMs: doubleGold.remainingMs ?? 0,
    remainingText: formatDuration(doubleGold.remainingMs ?? 0),
    eTime: doubleGold.eTime ?? null,
    eTimeText: formatDateTime(doubleGold.eTime),
    sourcePath: doubleGold.sourcePath || "videoDouble.eTime",
  };
}

// 跨模块/门面需要，但原文件未 export 的符号（补导出，语义不变）：
export {
  customerDoubleGoldGate,
  formatItemLabel,
  getCultivateMap,
  getOfficialOrderBoardCountInfo,
  getTodayStatistics,
  getUsrCountInfo,
  isEmptyObject,
  itemName,
  normalizeCountPair,
  normalizeFlowerRequirement,
  parseTimeMs,
  toNumber,
  validateResidentOrderAuthority,
};
