import fs from "node:fs";
import {
  decodeConfigRows as decodeStaticConfigRows,
  findConfigTable as findStaticConfigTable,
} from "./flower-level-config.mjs";
import { getBag, getDoubleGoldStatus } from "./garden-state.mjs";
import {
  flowerName,
  formatDateTime,
  formatDuration,
  formatFlowerLabel,
} from "./status-format.mjs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";

export const SPECIAL_ORDER_DEFS = {
  satin: {
    label: "丝绸订单",
    iface: "gs.orderFlower.finishSatinOrder",
    sourcePath: "orderFlowerTot.orderFlower.orderSatin",
    videoShareId: 19,
  },
  decorate: {
    label: "建材订单",
    iface: "gs.orderFlower.finishDecorateOrder",
    sourcePath: "orderFlowerTot.orderFlower.orderDecorate",
    videoShareId: 34,
  },
};

export const ORDER_FLOWER_IFACES = {
  finishOrder: "gs.orderFlower.finishOrder",
  // 视频单（isVideo=1）不是交花订单：客户端 _tap_btn_ad 走 UT.share(shareId)，
  // 最终调用 gs.usr.share。PC 端激励广告拉不起来（909007），但服务端不校验
  // ext.token，直接提交即可完成并发放 videoRwd。
  shareReward: "gs.usr.share",
  // 居民订单里程碑：客户端 orderFlowerCtrl.recvOrderRwd(target)，
  // target=1..4 对应 c_orderRwd.$targetNum 的 15/30/45/60 档位。
  recvOrderRwd: "gs.orderFlower.recvOrderRwd",
};

// 客户端 _tap_btn_ad 的 shareId 映射：普通居民单 5、丝绸 19、建材 34。
export const ORDER_VIDEO_SHARE_IDS = {
  ordinary: 5,
  satin: 19,
  decorate: 34,
};

// 居民订单里程碑的当日完成数口径：客户端 _init 写死
// getOrderTdyNum(1) + getOrderTdyNum(7) + getOrderTdyNum(8)。
// 注意与居民订单板的 105/109/116 口径不同，不能混用。
export const ORDER_MILESTONE_COUNT_TYPES = Object.freeze([1, 7, 8]);
// 每轮默认允许提交的视频单数量；服务端会立刻补新视频单，1 个/轮吞吐过低。
export const ORDER_VIDEO_MAX_PER_CYCLE_DEFAULT = 3;
const ORDER_MILESTONE_CONFIG_TABLE = "c_orderRwd";
const orderMilestoneConfigCache = new Map();

export const ORDER_CUSTOMER_IFACES = {
  genOrder: "gs.orderCustomer.genOrder",
  makeFlowerArt: "gs.flowerArt.makeFlowerArt",
  finishOrder: "gs.orderCustomer.finishOrder",
  rejectOrder: "gs.orderCustomer.rejectOrder",
};

// Official 411.0.10 c_item identifies 1002 as 花坊币. This is the reward
// identity only; the maximum reward is always calculated from cPrice * order num.
export const FLOWER_CURRENCY_ITEM_ID = 1002;
// Official game.js calls usrCtrl.getTdyCount(107) for customer-order completion.
export const CUSTOMER_ORDER_DAILY_COUNT_TYPE = 107;
export const CUSTOMER_ORDER_FLOWER_CURRENCY_REWARD_VALUES = Object.freeze([1, 2, 3]);
// 默认全部放行（1/2/3）。c_flowerArt 748 行 1002 基数恒为 1（收益 = 1 × order.num，
// $cusNeedNum=[1,3]），拒掉收益 1/2 的单不会提高单位收益率，只会浪费生成额度
//（$createCd=180~300s）：旧默认 4（只放行 3）等于白丢 2/3 的顾客订单。
export const DEFAULT_CUSTOMER_ORDER_FLOWER_CURRENCY_REWARD_RELEASE_MASK = 7;

export const ORDER_PALACE_IFACES = {
  enter: "gs.orderPalace.enter",
  finishOrder: "gs.orderPalace.finishOrder",
  refreshOrder: "gs.orderPalace.refreshOrder",
};

const DEFAULT_GAME_CONFIG_PATH = getDefaultStaticConfigPath();
const ORDER_CUSTOMER_KIND_TEXT = "顾客订单";
const CUSTOMER_DOUBLE_GOLD_MIN_REMAINING_MS = 60_000;
const ORDER_PALACE_KIND_TEXT = "宫廷订单";
const PALACE_DOUBLE_GOLD_MIN_REMAINING_MS = 60_000;
const RESIDENT_BOARD_COUNT_TYPE = 105;
const RESIDENT_BOARD_TEAM_TRIGGER_COUNTS = [50, 100];
const RESIDENT_BOARD_SPECIAL_ORDER_STOP_COUNTS = RESIDENT_BOARD_TEAM_TRIGGER_COUNTS.map((count) => count - 1);
const TEAM_ORDER_DOUBLE_GOLD_MIN_REMAINING_MS = 180_000;
const SPECIAL_ORDER_COUNT_TYPES = {
  satin: 109,
  decorate: 116,
};
const SPECIAL_ORDER_DAILY_LIMITS = {
  satin: 120,
  decorate: 120,
};
const SPECIAL_ORDER_STAT_FIELDS = {
  satin: "orderSatinFinishNum",
  decorate: "orderDecorateFinishNum",
};
// 每日居民订单目标：达到后当天不再提交交花单（普通/丝绸/建材）。
// 视频单（gs.usr.share 领取 videoRwd）不占这个 200 单额度，日目标已满时仍要领取奖励。
// 默认按“居民订单板总数”计算（普通 + 丝绸 + 建材），与游戏内「完成 N 次居民订单」
// 的计数口径一致（实测 = cntMap[105] + 109 + 116 的当日完成数）；
// RESIDENT_ORDER_DAILY_TARGET_SCOPE=ordinary 时只按普通居民订单（cntMap[105].tdyCnt）计算；
// RESIDENT_ORDER_DAILY_TARGET=0 关闭该上限。
export const RESIDENT_ORDER_DAILY_TARGET_DEFAULT = 200;
// 账号设置「每日居民订单目标」的可配置范围（0 表示关闭上限，其余 1..1000）。
// 控制器侧 work/system/profile-store.mjs 与 worker 侧设置归一化都引用这里，避免两处写死。
export const RESIDENT_ORDER_DAILY_TARGET_MAX = 1000;
const ORDINARY_ORDER_STAT_FIELD = "orderFlowerFinishNum";
const FLOWER_ART_MAKE_LIST_PATHS = [
  ["flowerArtTot", "flowerArt", "makeList"],
  ["flowerArtTot", "makeList"],
  ["flowerArt", "makeList"],
];
const flowerArtConfigCache = new Map();
const itemNameMapCache = new Map();
const orderCustomerNpcConfigCache = new Map();
const orderFlowerConfigCache = new Map();
const DEFAULT_ITEM_NAMES = {
  1: "元宝",
  11: "金币",
  1002: "花坊币",
  1006: "珍珠",
};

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

export function getSpecialOrderCompletionCounts(sync, options = {}) {
  const nowMs = options.nowMs ?? Date.now();
  const statistics = getTodayStatistics(sync, nowMs);
  const doubleGold = options.doubleGold || getDoubleGoldStatus(sync, nowMs);
  const teamOrderDoubleGoldRemainingMs = Number(doubleGold.remainingMs) || 0;
  const teamOrderDoubleGoldReady =
    doubleGold.active === true
    && teamOrderDoubleGoldRemainingMs > TEAM_ORDER_DOUBLE_GOLD_MIN_REMAINING_MS;
  const teamOrderDoubleGoldRemainingText = doubleGold.active
    ? formatDuration(teamOrderDoubleGoldRemainingMs)
    : "未开启或已结束";
  const out = {
    sourceRule: "home-popup cntMap count first, business-statistics fallback only; never fallback to order finishCnt and never self-increment",
    homePopupSourcePath: "$usrTot.cntMap[105].tdyCnt + max($usrTot.cntMap[109].tdyCnt - 1, 0) + max($usrTot.cntMap[116].tdyCnt - 1, 0)",
    businessStatsSourcePath: "statisticsTot.statisticsMap[today].orderFlowerFinishNum/orderSatinFinishNum/orderDecorateFinishNum",
    statisticsDayId: statistics?.dayId ?? null,
    statisticsDayText: statistics?.dayText ?? "-",
  };

  for (const kind of ["satin", "decorate"]) {
    const userCount = getOfficialOrderBoardCountInfo(sync, SPECIAL_ORDER_COUNT_TYPES[kind], nowMs);
    const homePopupCompletedCount = userCount.countKnown && userCount.tdyCnt != null
      ? Math.max(0, userCount.tdyCnt - 1)
      : null;
    const statField = SPECIAL_ORDER_STAT_FIELDS[kind];
    const businessStatsCompletedCount = statistics?.row
      ? toNumber(statistics.row[statField], null)
      : null;
    const completedCount = homePopupCompletedCount ?? businessStatsCompletedCount ?? null;
    const completedCountSource = homePopupCompletedCount != null
      ? "home-popup"
      : businessStatsCompletedCount != null
        ? "business-statistics"
        : "panel-missing";

    out[kind] = {
      completedCount,
      completedCountSource,
      completedCountSourceText: completedCountSource === "home-popup"
          ? "右下角弹窗"
          : completedCountSource === "business-statistics"
            ? "经营状况"
            : "等待面板数据",
      countType: SPECIAL_ORDER_COUNT_TYPES[kind],
      statField,
      homePopupCompletedCount,
      businessStatsCompletedCount,
      userCount,
    };
  }

  const flowerOrderUserCount = getOfficialOrderBoardCountInfo(sync, RESIDENT_BOARD_COUNT_TYPE, nowMs);
  const homePopupFlowerOrderCount = flowerOrderUserCount.countKnown
    && flowerOrderUserCount.tdyCnt != null
      ? flowerOrderUserCount.tdyCnt
    : null;
  const businessStatsFlowerOrderCount = statistics?.row
    ? toNumber(statistics.row[ORDINARY_ORDER_STAT_FIELD], null)
    : null;
  const ordinaryCompletedCount = homePopupFlowerOrderCount ?? businessStatsFlowerOrderCount ?? null;
  const ordinaryCompletedCountSource = homePopupFlowerOrderCount != null
    ? "home-popup"
    : businessStatsFlowerOrderCount != null
      ? "business-statistics"
      : "panel-missing";
  out.ordinary = {
    completedCount: ordinaryCompletedCount,
    completedCountSource: ordinaryCompletedCountSource,
    completedCountSourceText: ordinaryCompletedCountSource === "home-popup"
      ? "右下角弹窗"
      : ordinaryCompletedCountSource === "business-statistics"
        ? "经营状况"
        : "等待面板数据",
    countType: RESIDENT_BOARD_COUNT_TYPE,
    statField: ORDINARY_ORDER_STAT_FIELD,
    homePopupCompletedCount: homePopupFlowerOrderCount,
    businessStatsCompletedCount: businessStatsFlowerOrderCount,
    userCount: flowerOrderUserCount,
  };
  const homePopupResidentBoardCount = homePopupFlowerOrderCount != null
    && out.satin.homePopupCompletedCount != null
    && out.decorate.homePopupCompletedCount != null
      ? homePopupFlowerOrderCount + out.satin.homePopupCompletedCount + out.decorate.homePopupCompletedCount
      : null;
  const businessStatsResidentBoardCount = businessStatsFlowerOrderCount != null
    && out.satin.businessStatsCompletedCount != null
    && out.decorate.businessStatsCompletedCount != null
      ? businessStatsFlowerOrderCount + out.satin.businessStatsCompletedCount + out.decorate.businessStatsCompletedCount
      : null;
  const residentBoardCompletedCount = homePopupResidentBoardCount ?? businessStatsResidentBoardCount ?? null;
  const residentBoardCompletedCountSource = homePopupResidentBoardCount != null
    ? "home-popup"
    : businessStatsResidentBoardCount != null
      ? "business-statistics"
      : "panel-missing";
  const teamOrderOfflineReady = options.teamOrderCapability?.ready === true;
  const teamOrderRealValidated =
    options.teamOrderCapability?.realValidated === true;
  const teamOrderTriggerProtectionEnabled =
    options.teamOrderCapability
      ?.teamOrderTriggerProtectionEnabled !== false;
  const teamOrderRequiresExperienceTriggerDecision =
    options.teamOrderCapability
      ?.requiresExperienceTriggerDecision === true;
  const teamOrderTriggerDecisionReady =
    teamOrderOfflineReady
    && !teamOrderTriggerProtectionEnabled
    && teamOrderRequiresExperienceTriggerDecision
    && teamOrderDoubleGoldReady;
  const teamOrderReady =
    teamOrderOfflineReady
    && !teamOrderTriggerProtectionEnabled
    && !teamOrderRequiresExperienceTriggerDecision
    && teamOrderDoubleGoldReady;
  const teamOrderEffectiveProtectionEnabled =
    !teamOrderReady;
  const pauseSpecialOrders = !teamOrderReady
    && !teamOrderTriggerDecisionReady
    && residentBoardCompletedCount != null
    && RESIDENT_BOARD_SPECIAL_ORDER_STOP_COUNTS.includes(residentBoardCompletedCount);
  let pauseReasonText = null;
  if (pauseSpecialOrders) {
    if (!teamOrderOfflineReady) {
      pauseReasonText = `居民订单板总数 ${residentBoardCompletedCount}，组团运行能力未就绪，停在 49/99`;
    } else if (!teamOrderDoubleGoldReady) {
      pauseReasonText = `居民订单板总数 ${residentBoardCompletedCount}，双倍金币剩余 ${teamOrderDoubleGoldRemainingText}，必须超过3分钟才允许跨过 49/99`;
    } else {
      pauseReasonText = `居民订单板总数 ${residentBoardCompletedCount}，49/99 组团触发保护已开启`;
    }
  }
  const dailyTarget = buildResidentOrderDailyTarget(options, {
    boardCount: residentBoardCompletedCount,
    ordinaryCount: out.ordinary?.completedCount ?? null,
  });
  out.residentBoard = {
    completedCount: residentBoardCompletedCount,
    completedCountSource: residentBoardCompletedCountSource,
    completedCountSourceText: residentBoardCompletedCountSource === "home-popup"
      ? "右下角弹窗"
      : residentBoardCompletedCountSource === "business-statistics"
        ? "经营状况"
        : "等待面板数据",
    homePopupCompletedCount: homePopupResidentBoardCount,
    businessStatsCompletedCount: businessStatsResidentBoardCount,
    flowerOrderCount: homePopupFlowerOrderCount ?? businessStatsFlowerOrderCount ?? null,
    flowerOrderHomePopupCount: homePopupFlowerOrderCount,
    flowerOrderBusinessStatsCount: businessStatsFlowerOrderCount,
    flowerOrderUserCount,
    stopCounts: RESIDENT_BOARD_SPECIAL_ORDER_STOP_COUNTS,
    teamOrderOfflineReady,
    teamOrderRealValidated,
    teamOrderTriggerProtectionEnabled,
    teamOrderRequiresExperienceTriggerDecision,
    teamOrderGuardMultiplier:
      options.teamOrderCapability?.teamOrderGuardMultiplier ?? null,
    teamOrderGuardExp:
      options.teamOrderCapability?.teamOrderGuardExp ?? null,
    accountHistoricalMaxTeamExp:
      options.teamOrderCapability?.accountHistoricalMaxTeamExp ?? null,
    teamOrderTriggerDecisionReady,
    teamOrderEffectiveProtectionEnabled,
    teamOrderDoubleGoldReady,
    teamOrderDoubleGoldMinRemainingMs: TEAM_ORDER_DOUBLE_GOLD_MIN_REMAINING_MS,
    teamOrderDoubleGoldRemainingMs,
    teamOrderDoubleGoldRemainingText,
    teamOrderDoubleGoldReasonText: teamOrderDoubleGoldReady
      ? "双倍金币剩余超过3分钟"
      : "双倍金币必须剩余超过3分钟",
    teamOrderReady,
    pauseSpecialOrders,
    pauseReasonText,
    dailyTarget,
  };

  return out;
}

function resolveResidentOrderDailyTarget(options = {}) {
  const rawOption = options.residentOrderDailyTarget;
  const rawEnv = process.env.RESIDENT_ORDER_DAILY_TARGET;
  const raw = rawOption != null && rawOption !== "" ? rawOption : rawEnv;
  const hasExplicit = rawOption != null && rawOption !== "";
  const parsed = raw == null || raw === "" ? RESIDENT_ORDER_DAILY_TARGET_DEFAULT : Number(raw);
  const target = Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : null;
  const rawScope = options.residentOrderDailyTargetScope
    ?? process.env.RESIDENT_ORDER_DAILY_TARGET_SCOPE
    ?? "board";
  const scope = String(rawScope).toLowerCase() === "ordinary" ? "ordinary" : "board";
  return {
    scope,
    scopeText: scope === "board"
      ? "居民订单板总数（普通 + 丝绸 + 建材）"
      : "普通居民订单（cntMap[105].tdyCnt）",
    target,
    enabled: target != null,
    source: hasExplicit ? "option" : rawEnv != null && rawEnv !== "" ? "env" : "default",
    sourcePath: hasExplicit
      ? "options.residentOrderDailyTarget"
      : "env RESIDENT_ORDER_DAILY_TARGET / default 200",
  };
}

function buildResidentOrderDailyTarget(options, counts = {}) {
  const base = resolveResidentOrderDailyTarget(options);
  const rawCurrent = base.scope === "board" ? counts.boardCount : counts.ordinaryCount;
  const current = Number.isFinite(Number(rawCurrent)) ? Number(rawCurrent) : null;
  const reached = base.enabled && current != null && current >= base.target;
  return {
    ...base,
    currentCount: current,
    reached,
    remaining: base.enabled && current != null ? Math.max(0, base.target - current) : null,
    reasonText: !base.enabled
      ? "每日居民订单上限已关闭"
      : reached
        ? `今日${base.scope === "board" ? "居民订单板" : "普通居民订单"}已达 ${current}/${base.target}，当天不再提交交花单（视频单奖励仍领取）`
        : `今日${base.scope === "board" ? "居民订单板" : "普通居民订单"} ${current ?? "-"}/${base.target}，还可提交 ${Math.max(0, base.target - (current ?? 0))} 单`,
  };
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

export function getCustomerOrderFlowerCurrencyReward(artConfig, orderQuantity, options = {}) {
  const itemId = toNumber(options.itemId ?? FLOWER_CURRENCY_ITEM_ID, FLOWER_CURRENCY_ITEM_ID);
  const quantity = toNumber(orderQuantity, null);
  const cPrice = artConfig?.cPrice;
  if (!Array.isArray(cPrice) || !Number.isFinite(quantity) || quantity <= 0) {
    return {
      itemId,
      itemName: options.itemName || DEFAULT_ITEM_NAMES[itemId] || `物品-${itemId}`,
      baseReward: null,
      quantity,
      reward: null,
      known: false,
      reason: "missing-cPrice-or-order-quantity",
      sourcePath: "c_flowerArt[artId].cPrice",
    };
  }

  const matches = cPrice
    .map(normalizeCountPair)
    .filter((pair) => pair.itemId === itemId);
  if (matches.length !== 1) {
    return {
      itemId,
      itemName: options.itemName || DEFAULT_ITEM_NAMES[itemId] || `物品-${itemId}`,
      baseReward: null,
      quantity,
      reward: null,
      known: false,
      reason: matches.length === 0
        ? "flower-currency-pair-missing"
        : "flower-currency-pair-ambiguous",
      sourcePath: "c_flowerArt[artId].cPrice",
    };
  }

  const baseReward = matches[0].count;
  if (!Number.isFinite(baseReward) || baseReward <= 0) {
    return {
      itemId,
      itemName: options.itemName || DEFAULT_ITEM_NAMES[itemId] || `物品-${itemId}`,
      baseReward: null,
      quantity,
      reward: null,
      known: false,
      reason: "flower-currency-amount-invalid",
      sourcePath: "c_flowerArt[artId].cPrice",
    };
  }

  return {
    itemId,
    itemName: options.itemName || DEFAULT_ITEM_NAMES[itemId] || `物品-${itemId}`,
    baseReward,
    quantity,
    reward: baseReward * quantity,
    known: true,
    reason: "official-cPrice-times-order-num",
    sourcePath: "c_flowerArt[artId].cPrice",
  };
}

export function loadFlowerArtConfig(filePath = DEFAULT_GAME_CONFIG_PATH) {
  const cacheKey = filePath;
  if (flowerArtConfigCache.has(cacheKey)) return flowerArtConfigCache.get(cacheKey);

  const config = JSON.parse(fs.readFileSync(filePath, "utf8"));
  const table = findStaticConfigTable(config, "c_flowerArt");
  const rows = decodeStaticConfigRows(table, "c_flowerArt");
  const arts = {};
  let globals = {};

  for (const row of rows) {
    const artId = toNumber(row.id, null);
    if (artId > 0) {
      arts[artId] = {
        id: artId,
        lvl: toNumber(row.lvl, null),
        cOrder: toNumber(row.cOrder, null),
        wgt: toNumber(row.wgt, null),
        vaseId: toNumber(row.vase, null),
        flowerIds: Array.isArray(row.flowers)
          ? row.flowers.map((id) => toNumber(id, null)).filter(Boolean)
          : [],
        sPrice: row.sPrice || null,
        cPrice: row.cPrice || null,
        createRwd: row.createRwd || null,
        artExpAdd: toNumber(row.artExpAdd, null),
      };
    } else if (artId === -1) {
      globals = row;
    }
  }

  const loaded = {
    sourcePath: filePath,
    arts,
    customerNeedNum: toNumber(globals.$cusNeedNum, null),
    customerMax: toNumber(globals.$cusMax, null),
    customerCreateCd: toNumber(globals.$cusCreateCd, null),
    customerCreateNum: toNumber(globals.$cusCreateNum, null),
  };

  flowerArtConfigCache.set(cacheKey, loaded);
  return loaded;
}

export function loadItemNameMap(filePath = DEFAULT_GAME_CONFIG_PATH) {
  const cacheKey = filePath;
  if (itemNameMapCache.has(cacheKey)) return itemNameMapCache.get(cacheKey);

  const config = JSON.parse(fs.readFileSync(filePath, "utf8"));
  const table = findStaticConfigTable(config, "c_item");
  const rows = decodeStaticConfigRows(table, "c_item");
  const names = {};
  for (const row of rows) {
    const itemId = toNumber(row.id, null);
    if (itemId > 0 && row.name) names[itemId] = row.name;
  }

  itemNameMapCache.set(cacheKey, names);
  return names;
}

export function loadOrderCustomerNpcConfig(filePath = DEFAULT_GAME_CONFIG_PATH) {
  const cacheKey = filePath;
  if (orderCustomerNpcConfigCache.has(cacheKey)) return orderCustomerNpcConfigCache.get(cacheKey);

  const config = JSON.parse(fs.readFileSync(filePath, "utf8"));
  const table = findStaticConfigTable(config, "c_orderCustomerNpc");
  const rows = decodeStaticConfigRows(table, "c_orderCustomerNpc");
  const npcs = {};
  let globals = {};

  for (const row of rows) {
    const npcId = toNumber(row.id, null);
    if (npcId > 0) {
      npcs[npcId] = {
        id: npcId,
        name: row.name || null,
        maintaskId: toNumber(row.maintaskId, null),
        pathId: toNumber(row.pathId, null),
        raw: row,
      };
    } else if (npcId === -1) {
      globals = row;
    }
  }

  const loaded = {
    sourcePath: `${filePath}: c_orderCustomerNpc`,
    npcs,
    npcIds: Array.isArray(globals.$npcId)
      ? globals.$npcId.map((id) => toNumber(id, null)).filter((id) => id != null)
      : Object.keys(npcs).map((id) => Number(id)).filter((id) => Number.isFinite(id)),
    createCdSeconds: Array.isArray(globals.$createCd) ? globals.$createCd : null,
    createNum: Array.isArray(globals.$createNum) ? globals.$createNum : null,
    npcMax: toNumber(globals.$npcMax, null),
    npcMaxDay: toNumber(globals.$npcMaxDay, null),
    firstNpcId: toNumber(globals.$firstNPC, null),
    globals,
  };

  orderCustomerNpcConfigCache.set(cacheKey, loaded);
  return loaded;
}

function safeLoadOrderCustomerNpcConfig(options = {}) {
  if (Object.hasOwn(options, "orderCustomerNpcConfig")) {
    return options.orderCustomerNpcConfig || {};
  }
  try {
    return loadOrderCustomerNpcConfig(options.orderCustomerNpcConfigPath || DEFAULT_GAME_CONFIG_PATH);
  } catch {
    return {};
  }
}

export function getCustomerOrderDailyLimitStatus(sync, options = {}) {
  const nowMs = options.nowMs ?? Date.now();
  const config = safeLoadOrderCustomerNpcConfig(options);
  const orderMap = getCustomerOrderMap(sync);
  const pendingOrderCount = Object.entries(orderMap || {})
    .filter(([, order]) => order && typeof order === "object" && Object.keys(order).length > 0)
    .length;
  const userCount = getUsrCountInfo(sync, CUSTOMER_ORDER_DAILY_COUNT_TYPE, nowMs, {
    officialRefreshZero: true,
  });
  const dailyLimit = toNumber(config.npcMaxDay, null);
  const dailyCountKnown = userCount.countKnown === true && userCount.tdyCnt != null;
  const clientGenerationLimitReached = dailyLimit != null
    && dailyCountKnown
    && userCount.tdyCnt + pendingOrderCount >= dailyLimit;

  return {
    countType: CUSTOMER_ORDER_DAILY_COUNT_TYPE,
    countSourcePath: `$usrTot.cntMap[${CUSTOMER_ORDER_DAILY_COUNT_TYPE}].tdyCnt`,
    countSourceText: "官方客户端 usrCtrl.getTdyCount(107)",
    configSourcePath: config.sourcePath || null,
    dailyLimit,
    tdyCompletedCount: dailyCountKnown ? userCount.tdyCnt : null,
    pendingOrderCount,
    dailyCountKnown,
    clientGenerationLimitReached,
    finishSubmissionLimitKnown: false,
    behaviorBoundary: "generation-only-client-evidence",
    userCount,
  };
}

export function loadOrderFlowerConfig(filePath = DEFAULT_GAME_CONFIG_PATH) {
  const cacheKey = filePath;
  if (orderFlowerConfigCache.has(cacheKey)) return orderFlowerConfigCache.get(cacheKey);

  const config = JSON.parse(fs.readFileSync(filePath, "utf8"));
  const table = findStaticConfigTable(config, "c_orderFlower");
  const rows = decodeStaticConfigRows(table, "c_orderFlower");
  const globals = rows.find((row) => toNumber(row.id, null) === -1) || {};
  const loaded = {
    sourcePath: `${filePath}: c_orderFlower`,
    orderMax: toNumber(globals.$orderMax, null),
    orderCdSeconds: toNumber(globals.$orderCd, null),
    dailyMax: toNumber(globals.$dailyMax, null),
    globals,
  };

  orderFlowerConfigCache.set(cacheKey, loaded);
  return loaded;
}

// c_orderRwd 的档位门槛在全局行（id=-1）的 $targetNum，默认 [15,30,45,60]。
// 客户端 _init 用 o.$targetNum[i-1] 作为第 i 档的门槛。
export function loadOrderMilestoneConfig(filePath = DEFAULT_GAME_CONFIG_PATH) {
  const cacheKey = filePath;
  if (orderMilestoneConfigCache.has(cacheKey)) return orderMilestoneConfigCache.get(cacheKey);

  const config = JSON.parse(fs.readFileSync(filePath, "utf8"));
  const table = findStaticConfigTable(config, ORDER_MILESTONE_CONFIG_TABLE);
  const rows = decodeStaticConfigRows(table, ORDER_MILESTONE_CONFIG_TABLE);
  const globals = rows.find((row) => toNumber(row.id, null) === -1) || {};
  const rawTargets = Array.isArray(globals.$targetNum) ? globals.$targetNum : [];
  const targets = rawTargets
    .map((need) => toNumber(need, null))
    .filter((need) => Number.isSafeInteger(need) && need > 0);
  const loaded = {
    sourcePath: `${filePath}: ${ORDER_MILESTONE_CONFIG_TABLE}.$targetNum`,
    targets,
    known: targets.length > 0,
  };

  orderMilestoneConfigCache.set(cacheKey, loaded);
  return loaded;
}

export function markOrdinaryResidentOrderRefill(syncValue, boxId, options = {}) {
  if (!syncValue || typeof syncValue !== "object" || boxId == null) return syncValue;
  const normalizedBoxId = toNumber(boxId, null);
  if (normalizedBoxId == null) return syncValue;
  const nowMs = options.nowMs ?? Date.now();
  const cooldownSeconds = toNumber(options.cooldownSeconds, null);
  const refillAtMs = cooldownSeconds == null
    ? null
    : nowMs + Math.max(0, cooldownSeconds) * 1000;
  const marker = {
    boxId: normalizedBoxId,
    __refillPending: true,
    refillCooldownSeconds: cooldownSeconds,
    refillSource: "ordinary-resident-order-submitted",
    cTime: new Date(nowMs).toISOString(),
    cdTime: refillAtMs == null ? null : new Date(refillAtMs).toISOString(),
  };
  const markOrderFlower = (orderFlower) => {
    if (!orderFlower || typeof orderFlower !== "object") return orderFlower;
    const currentOrderMap = orderFlower.orderMap instanceof Map
      ? Object.fromEntries(orderFlower.orderMap)
      : orderFlower.orderMap || {};
    const existingOrder = currentOrderMap[normalizedBoxId] || {};
    return {
      ...orderFlower,
      orderMap: {
        ...currentOrderMap,
        // 保留原订单字段（npcId/flowers 等），只叠加补位标记，
        // 避免提交后把订单整体替换成纯标记导致本地数据丢失。
        [normalizedBoxId]: {
          ...(existingOrder && typeof existingOrder === "object" ? existingOrder : {}),
          ...marker,
        },
      },
    };
  };
  let out = syncValue;
  if (syncValue.orderFlowerTot?.orderFlower) {
    out = {
      ...out,
      orderFlowerTot: {
        ...out.orderFlowerTot,
        orderFlower: markOrderFlower(out.orderFlowerTot.orderFlower),
      },
    };
  }
  if (syncValue.orderFlower) {
    out = {
      ...out,
      orderFlower: markOrderFlower(out.orderFlower),
    };
  }
  return out;
}

function safeLoadFlowerArtConfig(options = {}) {
  if (Object.hasOwn(options, "flowerArtConfig")) return options.flowerArtConfig || {};
  try {
    return loadFlowerArtConfig(options.flowerArtConfigPath || DEFAULT_GAME_CONFIG_PATH);
  } catch {
    return {};
  }
}

function safeLoadItemNameMap(options = {}) {
  if (Object.hasOwn(options, "itemNameMap")) return options.itemNameMap || {};
  try {
    return loadItemNameMap(options.itemNameMapPath || DEFAULT_GAME_CONFIG_PATH);
  } catch {
    return {};
  }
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

function summarizeFlowerIdCounts(flowerIds = []) {
  const counts = new Map();
  for (const flowerIdRaw of flowerIds || []) {
    const flowerId = toNumber(flowerIdRaw, null);
    if (!flowerId) continue;
    counts.set(flowerId, (counts.get(flowerId) || 0) + 1);
  }
  return [...counts.entries()].map(([flowerId, need]) => ({ flowerId, need }));
}

function composeFlowerArtName({ artId, vaseId, itemNameMap = {}, vaseName = "", flowers = [] } = {}) {
  const rawArtName = itemName(artId, itemNameMap);
  const rawVaseName = vaseName || itemName(vaseId, itemNameMap);
  if (rawArtName && rawArtName !== rawVaseName && rawArtName !== `${rawVaseName}花艺品`) {
    return rawArtName;
  }

  const flowerPart = flowers
    .map((item) => item.need > 1 ? `${item.flowerName}x${item.need}` : item.flowerName)
    .filter(Boolean)
    .join(" + ");
  return flowerPart ? `${rawVaseName}：${flowerPart}` : rawArtName;
}

export function summarizeFlowerArtInventory(sync, options = {}) {
  const bag = options.bag || getBag(sync);
  const cultivateMap = options.cultivateMap || getCultivateMap(sync);
  const flowerArtConfig = safeLoadFlowerArtConfig(options);
  const itemNameMap = safeLoadItemNameMap(options);
  const nameMap = options.nameMap || {};

  return Object.values(flowerArtConfig.arts || {})
    .map((art) => {
      const artId = toNumber(art?.id, null);
      const artCount = artId ? toNumber(bag[artId] ?? bag[String(artId)]) : 0;
      if (!artId || artCount <= 0) return null;

      const sale = normalizeCountPair(art.sPrice);
      const vaseId = toNumber(art.vaseId, null);
      const flowers = summarizeFlowerIdCounts(art.flowerIds).map((item) => ({
        ...item,
        flowerName: flowerName(item.flowerId, nameMap),
        flowerLabel: formatFlowerLabel(item.flowerId, nameMap),
      }));
      const salePriceItemId = sale.itemId;
      const salePrice = sale.count;
      const vaseName = itemName(vaseId, itemNameMap);
      const artName = composeFlowerArtName({ artId, vaseId, itemNameMap, vaseName, flowers });

      return {
        artId,
        artName,
        artLabel: formatItemLabel(artId, itemNameMap),
        artCount,
        vaseId,
        vaseName,
        vaseLabel: formatItemLabel(vaseId, itemNameMap),
        vaseNeed: vaseId ? 1 : 0,
        vaseText: vaseId ? `${formatItemLabel(vaseId, itemNameMap)} x1` : "-",
        flowers,
        flowersText: flowers.length
          ? flowers.map((item) => `${item.flowerLabel} x${item.need}`).join("；")
          : "-",
        salePriceItemId,
        salePriceCurrencyName: itemName(salePriceItemId, itemNameMap),
        salePrice,
        salePriceText: salePriceItemId ? `${salePrice} ${itemName(salePriceItemId, itemNameMap)}` : "-",
        sourcePath: `flowerArtTot/c_flowerArt + $usrTot.data.bag[${artId}]`,
      };
    })
    .filter(Boolean)
    .sort((a, b) => (b.salePrice - a.salePrice) || (a.artId - b.artId));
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

function getSpecialOrder(sync, kind) {
  const orderFlower = sync?.orderFlowerTot?.orderFlower || sync?.orderFlower || {};
  if (kind === "satin") return orderFlower.orderSatin || null;
  if (kind === "decorate") return orderFlower.orderDecorate || null;
  return null;
}

function specialOrderFingerprint(order) {
  if (isEmptyObject(order)) return null;
  const requirements = (order.flowers || [])
    .map(normalizeFlowerRequirement)
    .filter((item) => item.itemId && item.need)
    .map((item) => [item.itemId, item.need])
    .sort((left, right) => left[0] - right[0] || left[1] - right[1]);
  return JSON.stringify({
    requirements,
    npcId: order.npcId ?? null,
    dialogId: order.dialogId ?? null,
    finishCnt: order.finishCnt ?? null,
    cTime: order.cTime ?? null,
  });
}

export function markSpecialOrderStockRejection(sync, kind, itemId, options = {}) {
  if (!sync || typeof sync !== "object" || !SPECIAL_ORDER_DEFS[kind]) return sync;
  const normalizedItemId = toNumber(itemId, null);
  if (normalizedItemId == null || normalizedItemId <= 0) return sync;
  const order = getSpecialOrder(sync, kind);
  const orderFingerprint = specialOrderFingerprint(order);
  if (!orderFingerprint) return sync;
  const requirement = (order.flowers || [])
    .map(normalizeFlowerRequirement)
    .find((item) => item.itemId === normalizedItemId);
  if (!requirement) return sync;
  const bag = getBag(sync);
  const observedHave = toNumber(bag[normalizedItemId] ?? bag[String(normalizedItemId)]);
  const nowMs = options.nowMs ?? Date.now();
  return {
    ...sync,
    $specialOrderStockRejections: {
      ...(sync.$specialOrderStockRejections || {}),
      [kind]: {
        code: toNumber(options.code, 301),
        itemId: normalizedItemId,
        need: requirement.need,
        observedHave,
        confirmedAt: new Date(nowMs).toISOString(),
        orderFingerprint,
      },
    },
  };
}

function resolveSpecialOrderStockRejection(order, requirements, rejection) {
  if (!rejection || rejection.orderFingerprint !== specialOrderFingerprint(order)) return null;
  const requirement = requirements.find((item) => item.itemId === Number(rejection.itemId));
  if (!requirement) return null;
  const observedHave = toNumber(rejection.observedHave, null);
  if (observedHave == null || requirement.have > observedHave) return null;
  return {
    code: toNumber(rejection.code, 301),
    itemId: requirement.itemId,
    need: requirement.need,
    observedHave,
    currentHave: requirement.have,
    confirmedAt: rejection.confirmedAt || null,
    exactHaveKnown: requirement.have < requirement.need,
    reason: "server-confirmed-out-of-stock",
  };
}

function summarizeSpecialOrder(order, kind, options = {}) {
  const nowMs = options.nowMs ?? Date.now();
  const nameMap = options.nameMap || {};
  const bag = options.bag || {};
  const completion = options.completion || {};
  const residentBoard = options.residentBoard || {};
  const dailyLimit = SPECIAL_ORDER_DAILY_LIMITS[kind] ?? null;
  const dailyLimitReached = dailyLimit != null
    && completion.completedCount != null
    && completion.completedCount >= dailyLimit;
  const residentBoardStop = Boolean(residentBoard.pauseSpecialOrders);

  if (isEmptyObject(order)) {
    return {
      kind,
      kindText: SPECIAL_ORDER_DEFS[kind]?.label || kind,
      exists: false,
      status: "missing",
      statusText: "未生成/未开启",
      canFinish: false,
      isVideo: false,
      videoShareId: null,
      videoClaimable: false,
      npcId: null,
      dialogId: null,
      finishCnt: null,
      dailyLimit,
      dailyLimitReached,
      completedCount: completion.completedCount ?? null,
      completedCountSource: completion.completedCountSource || "panel-missing",
      completedCountSourceText: completion.completedCountSourceText || "等待面板数据",
      homePopupCompletedCount: completion.homePopupCompletedCount ?? null,
      businessStatsCompletedCount: completion.businessStatsCompletedCount ?? null,
      userCount: completion.userCount || null,
      residentBoardTotalCount: residentBoard.completedCount ?? null,
      residentBoardPauseSpecialOrders: residentBoardStop,
      residentBoardStopCounts: residentBoard.stopCounts || RESIDENT_BOARD_SPECIAL_ORDER_STOP_COUNTS,
      cdTime: null,
      cdTimeText: "-",
      remainingMs: null,
      remainingText: "-",
      cTime: null,
      cTimeText: "-",
      requirements: [],
      videoRwd: {},
      serverConfirmedOutOfStock: false,
      stockRejection: null,
    };
  }

  const authority = validateResidentOrderAuthority(order);
  const cdMs = authority.cdTimeMs ?? 0;
  const remainingMs = cdMs > nowMs ? cdMs - nowMs : 0;
  const requirements = (order.flowers || [])
    .map(normalizeFlowerRequirement)
    .filter((item) => item.itemId && item.need)
    .map((item) => {
      const have = toNumber(bag[item.itemId] ?? bag[String(item.itemId)]);
      return {
        itemId: item.itemId,
        name: flowerName(item.itemId, nameMap),
        label: formatFlowerLabel(item.itemId, nameMap),
        need: item.need,
        have,
        missing: Math.max(0, item.need - have),
        enough: have >= item.need,
      };
    });
  const isVideo = authority.isVideo === 1;
  const videoShareId = isVideo ? (ORDER_VIDEO_SHARE_IDS[kind] ?? null) : null;
  // 视频单不交花，只需等 cdTime 结束即可通过 gs.usr.share 领取 videoRwd。
  const videoClaimable = Boolean(
    isVideo
    && authority.known
    && remainingMs <= 0
    && !dailyLimitReached
    && !residentBoardStop,
  );
  const hasEnoughItems = requirements.length > 0 && requirements.every((item) => item.enough);
  const stockRejection = resolveSpecialOrderStockRejection(
    order,
    requirements,
    options.stockRejection,
  );

  let status = "ready";
  let statusText = "可完成";
  let canFinish = authority.known && hasEnoughItems && !isVideo && remainingMs <= 0;

  if (!authority.known) {
    status = "invalid";
    statusText = "订单状态不完整";
    canFinish = false;
  } else if (isVideo) {
    status = "video";
    statusText = "视频订单";
    canFinish = false;
  } else if (dailyLimitReached) {
    status = "daily-limit";
    statusText = "已达上限";
    canFinish = false;
  } else if (residentBoardStop) {
    status = "resident-board-stop";
    statusText = "居民订单板停单";
    canFinish = false;
  } else if (remainingMs > 0) {
    status = "cooldown";
    statusText = "冷却中";
    canFinish = false;
  } else if (!hasEnoughItems) {
    status = "missing-items";
    statusText = "缺少材料";
    canFinish = false;
  } else if (stockRejection) {
    status = "server-confirmed-out-of-stock";
    statusText = "服务端确认缺货";
    canFinish = false;
  }

  return {
    kind,
    kindText: SPECIAL_ORDER_DEFS[kind]?.label || kind,
    exists: true,
    status,
    statusText,
    canFinish,
    isVideo,
    videoShareId,
    videoClaimable,
    npcId: order.npcId ?? null,
    dialogId: order.dialogId ?? null,
    finishCnt: order.finishCnt ?? null,
    stateKnown: authority.known,
    stateReason: authority.reason ?? null,
    dailyLimit,
    dailyLimitReached,
    completedCount: completion.completedCount ?? null,
    completedCountSource: completion.completedCountSource || "panel-missing",
    completedCountSourceText: completion.completedCountSourceText || "等待面板数据",
    homePopupCompletedCount: completion.homePopupCompletedCount ?? null,
    businessStatsCompletedCount: completion.businessStatsCompletedCount ?? null,
    userCount: completion.userCount || null,
    residentBoardTotalCount: residentBoard.completedCount ?? null,
    residentBoardPauseSpecialOrders: residentBoardStop,
    residentBoardStopCounts: residentBoard.stopCounts || RESIDENT_BOARD_SPECIAL_ORDER_STOP_COUNTS,
    cdTime: order.cdTime ?? null,
    cdTimeText: formatDateTime(order.cdTime),
    remainingMs,
    remainingText: formatDuration(remainingMs),
    cTime: order.cTime ?? null,
    cTimeText: formatDateTime(order.cTime),
    requirements,
    videoRwd: order.videoRwd || {},
    serverConfirmedOutOfStock: Boolean(stockRejection),
    stockRejection,
  };
}

function collectOrdinaryResidentOrders(orderMap) {
  if (!orderMap || typeof orderMap !== "object") return [];
  const entries = orderMap instanceof Map
    ? [...orderMap.entries()]
    : Array.isArray(orderMap)
      ? orderMap.map((order, index) => [index, order])
      : Object.entries(orderMap);

  return entries
    .map(([key, order]) => {
      if (!order || typeof order !== "object") return null;
      return {
        boxId: toNumber(order.boxId ?? order.box ?? order.id ?? key, null),
        sourceKey: key,
        order,
      };
    })
    .filter(Boolean)
    .sort((a, b) => (a.boxId ?? Number.MAX_SAFE_INTEGER) - (b.boxId ?? Number.MAX_SAFE_INTEGER));
}

function summarizeOrdinaryResidentOrder(entry, options = {}) {
  const nowMs = options.nowMs ?? Date.now();
  const nameMap = options.nameMap || {};
  const bag = options.bag || {};
  const order = entry.order || {};
  const authority = validateResidentOrderAuthority(order, { allowMissingFinishCnt: true });
  const cdMs = parseTimeMs(order.cdTime);
  const remainingMs = cdMs > nowMs ? cdMs - nowMs : 0;
  const requirements = (order.flowers || [])
    .map(normalizeFlowerRequirement)
    .filter((item) => item.itemId && item.need)
    .map((item) => {
      const have = toNumber(bag[item.itemId] ?? bag[String(item.itemId)]);
      return {
        itemId: item.itemId,
        name: flowerName(item.itemId, nameMap),
        label: formatFlowerLabel(item.itemId, nameMap),
        need: item.need,
        have,
        missing: Math.max(0, item.need - have),
        enough: have >= item.need,
      };
    });
  const isVideo = toNumber(order.isVideo) !== 0;
  const videoShareId = isVideo ? ORDER_VIDEO_SHARE_IDS.ordinary : null;
  const refillPending = order.__refillPending === true;
  const refillCooldownActive = refillPending && remainingMs > 0;
  const hasEnoughItems = requirements.length > 0 && requirements.every((item) => item.enough);
  let status = "ready";
  let statusText = "可完成";
  let canFinish = Boolean(entry.boxId) && hasEnoughItems && !isVideo && remainingMs <= 0;
  // 视频单不下发 flowers，但仍然是有效订单：只要 boxId 存在且过了 cdTime，
  // 就能通过 gs.usr.share 领取 videoRwd。
  const videoClaimable = Boolean(isVideo && entry.boxId && remainingMs <= 0);

  if (refillCooldownActive) {
    // 提交后的冷却期（cdTime 未到）：等待服务端补位，禁止重复提交。
    status = "refill-cooldown";
    statusText = "等待服务端补位";
    canFinish = false;
  } else if (!entry.boxId || (!requirements.length && !isVideo)) {
    status = "invalid";
    statusText = "数据不完整";
    canFinish = false;
  } else if (remainingMs > 0) {
    status = "cooldown";
    statusText = "冷却中";
    canFinish = false;
  } else if (isVideo) {
    status = "video";
    statusText = "视频订单";
    canFinish = false;
  } else if (!hasEnoughItems) {
    status = "missing-items";
    statusText = "缺少材料";
    canFinish = false;
  }
  // 冷却结束后（remainingMs <= 0）refillPending 标记失效：
  // 服务端未在该 boxId 补位时，该槽位恢复为按订单数据判断（空位/可交付），
  // 不再永久"等待服务端补位"阻塞。

  return {
    kind: "ordinary",
    kindText: "普通居民订单",
    exists: true,
    boxId: entry.boxId,
    sourceKey: entry.sourceKey,
    status,
    statusText,
    canFinish,
    isVideo,
    videoShareId,
    videoClaimable,
    stateKnown: authority.known,
    stateReason: authority.reason ?? null,
    refillPending,
    refillCooldownSeconds: order.refillCooldownSeconds ?? null,
    refillSource: order.refillSource ?? null,
    npcId: order.npcId ?? null,
    dialogId: order.dialogId ?? null,
    finishCnt: order.finishCnt ?? null,
    cdTime: order.cdTime ?? null,
    cdTimeText: formatDateTime(order.cdTime),
    remainingMs,
    remainingText: formatDuration(remainingMs),
    cTime: order.cTime ?? null,
    cTimeText: formatDateTime(order.cTime),
    requirements,
    videoRwd: order.videoRwd || {},
  };
}

function summarizeOrdinaryResidentOrders(orderMap, options = {}) {
  const orders = collectOrdinaryResidentOrders(orderMap)
    .map((entry) => summarizeOrdinaryResidentOrder(entry, options));
  const readyOrders = orders.filter((order) => order.canFinish && !order.isVideo);
  const completion = options.completion || {};
  return {
    kind: "ordinary",
    kindText: "普通居民订单",
    sourcePath: "orderFlowerTot.orderFlower.orderMap",
    exists: orders.length > 0,
    total: orders.length,
    readyCount: readyOrders.length,
    blockedCount: orders.length - readyOrders.length,
    completedCount: completion.completedCount ?? null,
    completedCountSource: completion.completedCountSource ?? "panel-missing",
    completedCountSourceText: completion.completedCountSourceText ?? "等待面板数据",
    homePopupCompletedCount: completion.homePopupCompletedCount ?? null,
    businessStatsCompletedCount: completion.businessStatsCompletedCount ?? null,
    countType: completion.countType ?? RESIDENT_BOARD_COUNT_TYPE,
    statField: completion.statField ?? ORDINARY_ORDER_STAT_FIELD,
    orders,
  };
}

export function summarizeOrderFlowerStatus(sync, options = {}) {
  const orderFlower = sync?.orderFlowerTot?.orderFlower || sync?.orderFlower || {};
  const bag = options.bag || getBag(sync);
  const shared = { ...options, bag };
  const completionCounts = getSpecialOrderCompletionCounts(sync, options);

  return {
    sourcePath: "orderFlowerTot.orderFlower",
    completionCounts,
    residentBoard: completionCounts.residentBoard,
    satin: summarizeSpecialOrder(orderFlower.orderSatin, "satin", {
      ...shared,
      completion: completionCounts.satin,
      residentBoard: completionCounts.residentBoard,
      stockRejection: sync?.$specialOrderStockRejections?.satin,
    }),
    decorate: summarizeSpecialOrder(orderFlower.orderDecorate, "decorate", {
      ...shared,
      completion: completionCounts.decorate,
      residentBoard: completionCounts.residentBoard,
      stockRejection: sync?.$specialOrderStockRejections?.decorate,
    }),
    ordinary: summarizeOrdinaryResidentOrders(orderFlower.orderMap, {
      ...shared,
      completion: completionCounts.ordinary,
    }),
  };
}

function firstPositiveNumber(values) {
  for (const value of values) {
    const n = toNumber(value, null);
    if (n != null && n > 0) return n;
  }
  return null;
}

function getPalaceOrderFlowerId(row) {
  return firstPositiveNumber([
    row?.flowerId,
    row?.flwId,
    row?.itemId,
    row?.id,
  ]);
}

function getPalaceOrderNeed(row) {
  return firstPositiveNumber([
    row?.num,
    row?.need,
    row?.needNum,
    row?.flowerNum,
    row?.targetNum,
    row?.orderNum,
    row?.total,
  ]);
}

function isPalaceOrderFinished(row) {
  return row?.isFinish === true
    || row?.isFinish === 1
    || row?.isFinish === "1"
    || row?.isFinish === "true"
    || row?.finished === true
    || row?.finish === true
    || row?.isFinished === true;
}

function collectPalaceOrderEntries(sync) {
  const roots = [
    { value: sync?.orderPalaceTot?.orderPalace, sourcePath: "orderPalaceTot.orderPalace" },
    { value: sync?.orderPalaceTot?.orderPalace?.orderMap, sourcePath: "orderPalaceTot.orderPalace.orderMap" },
    { value: sync?.orderPalace, sourcePath: "orderPalace" },
    { value: sync?.orderPalace?.orderMap, sourcePath: "orderPalace.orderMap" },
  ];
  const entries = [];
  const seen = new Set();

  function addRow(row, sourcePath) {
    if (!row || typeof row !== "object" || seen.has(row)) return;
    if (!getPalaceOrderFlowerId(row) || !getPalaceOrderNeed(row)) return;
    seen.add(row);
    entries.push({ row, sourcePath });
  }

  function visitContainer(container, sourcePath) {
    if (!container || typeof container !== "object") return;
    if (Array.isArray(container)) {
      container.forEach((item, index) => addRow(item, `${sourcePath}[${index}]`));
      return;
    }

    addRow(container, sourcePath);
    for (const key of ["orderMap", "map", "orderList", "orders", "list"]) {
      const child = container[key];
      if (!child || child === container) continue;
      visitContainer(child, `${sourcePath}.${key}`);
    }

    for (const [key, value] of Object.entries(container)) {
      if (!value || typeof value !== "object") continue;
      if (Array.isArray(value)) {
        visitContainer(value, `${sourcePath}.${key}`);
      } else {
        addRow(value, `${sourcePath}.${key}`);
      }
    }
  }

  for (const root of roots) visitContainer(root.value, root.sourcePath);
  return entries;
}

export function summarizeOrderPalaceStatus(sync, options = {}) {
  const nowMs = options.nowMs ?? Date.now();
  const nameMap = options.nameMap || {};
  const bag = options.bag || getBag(sync);
  // 默认不等双倍金币：宫廷订单每天只有固定几次，等到双倍往往就作废了。
  // 需要恢复旧行为时设 PALACE_ORDER_REQUIRE_DOUBLE_GOLD=1，由调用方传 ignoreDoubleGold:false。
  const ignoreDoubleGold = options.ignoreDoubleGold !== false;
  const doubleGoldGate = {
    ...customerDoubleGoldGate(sync, {
      ...options,
      nowMs,
      doubleGoldMinRemainingMs: PALACE_DOUBLE_GOLD_MIN_REMAINING_MS,
    }),
    enforced: !ignoreDoubleGold,
  };
  const entries = collectPalaceOrderEntries(sync);
  const unfinishedEntries = entries.filter((entry) => !isPalaceOrderFinished(entry.row));
  const entry = unfinishedEntries[0] || entries[0] || null;
  const base = {
    kind: "palace",
    kindText: ORDER_PALACE_KIND_TEXT,
    sourcePath: entry?.sourcePath || "orderPalaceTot.orderPalace",
    exists: Boolean(entry),
    total: entries.length,
    unfinishedCount: unfinishedEntries.length,
    doubleGoldGate,
  };

  if (!entry) {
    return {
      ...base,
      status: "missing-order",
      statusText: "暂无宫廷订单",
      actionText: "跳过：暂无宫廷订单",
      canFinish: false,
      flowerId: null,
      flowerName: "-",
      flowerLabel: "-",
      need: null,
      have: null,
      missing: null,
      cTime: null,
      cTimeText: "-",
    };
  }

  const row = entry.row;
  const flowerId = getPalaceOrderFlowerId(row);
  const need = getPalaceOrderNeed(row);
  const have = flowerId != null ? toNumber(bag[flowerId] ?? bag[String(flowerId)], 0) : null;
  const missing = need != null && have != null ? Math.max(0, need - have) : null;
  const finished = isPalaceOrderFinished(row);
  let status = "ready";
  let statusText = "可提交";
  let actionText = "会提交";
  let canFinish = true;

  if (!flowerId || !need) {
    status = "invalid";
    statusText = "数据不完整";
    actionText = "跳过：宫廷订单数据不完整";
    canFinish = false;
  } else if (finished) {
    status = "completed";
    statusText = "已完成";
    actionText = "跳过：宫廷订单已完成";
    canFinish = false;
  } else if (missing > 0) {
    status = "missing-flowers";
    statusText = "缺少花朵";
    actionText = "跳过：花朵库存不足";
    canFinish = false;
  } else if (!doubleGoldGate.ready && ignoreDoubleGold !== true) {
    status = "waiting-double-gold";
    statusText = "等待双倍金币";
    actionText = `跳过：${doubleGoldGate.reasonText}`;
    canFinish = false;
  } else if (ignoreDoubleGold === true && !doubleGoldGate.ready) {
    // 宫廷订单按日限量，错过就作废；默认不等双倍金币，凑齐花就交。
    actionText = "会提交（不等双倍金币）";
  }

  return {
    ...base,
    status,
    statusText,
    actionText,
    canFinish,
    flowerId,
    flowerName: flowerName(flowerId, nameMap),
    flowerLabel: formatFlowerLabel(flowerId, nameMap),
    need,
    have,
    missing,
    finished,
    cTime: row?.cTime ?? null,
    cTimeText: formatDateTime(row?.cTime),
    raw: row,
  };
}

export function getAutoSubmitPalaceOrderActions(palaceStatus) {
  if (!palaceStatus?.canFinish) return [];
  return [
    {
      kind: "palace",
      iface: ORDER_PALACE_IFACES.finishOrder,
      args: {},
      reason: "double-gold-flower-stock-ready",
      flowerId: palaceStatus.flowerId,
      need: palaceStatus.need,
      have: palaceStatus.have,
    },
  ];
}

// 宫廷订单未完成期间，把它还缺的花从「可被其他订单消耗」的库存里扣掉，
// 保证别的订单不会把攒给宫廷的花先吃掉。
// 只保留「还差多少」，不整份冻结：库存超过宫廷需求的部分仍可自由使用。
export function getPalaceReservedFlowerBag(sync, bag = getBag(sync)) {
  const out = { ...bag };
  for (const entry of collectPalaceOrderEntries(sync)) {
    if (isPalaceOrderFinished(entry.row)) continue;
    const flowerId = getPalaceOrderFlowerId(entry.row);
    const need = getPalaceOrderNeed(entry.row);
    if (flowerId == null || need == null) continue;
    const have = toNumber(out[flowerId] ?? out[String(flowerId)], 0);
    const reserved = Math.min(have, need);
    const left = Math.max(0, have - reserved);
    out[flowerId] = left;
    out[String(flowerId)] = left;
  }
  return out;
}

function getCustomerOrderMap(sync) {
  return sync?.orderCustomerTot?.orderCustomer?.orderMap || sync?.orderCustomer?.orderMap || {};
}

function hasBagSnapshot(sync) {
  const usrTot = sync?.$usrTot;
  const roots = [usrTot?.data, usrTot?.usr, usrTot];
  return roots.some((root) => (
    root
    && typeof root === "object"
    && (Object.hasOwn(root, "bag") || Object.hasOwn(root, "itemMap"))
  ));
}

function getCultivateMap(sync) {
  return sync?.cultivateTot?.cultivateMap
    || sync?.cultivate?.cultivateMap
    || sync?.cultivateMap
    || {};
}

function getCultivateLevel(cultivateMap, flowerId) {
  const row = cultivateMap?.[flowerId] || cultivateMap?.[String(flowerId)];
  return toNumber(row?.lvl ?? row?.level ?? row?.lv, 0);
}

function getPlantableFlowerIds(cultivateMap) {
  const out = new Set();
  for (const [key, row] of Object.entries(cultivateMap || {})) {
    const flowerId = toNumber(row?.flowerId ?? key, null);
    if (flowerId == null) continue;
    if (toNumber(row?.lvl ?? row?.level ?? row?.lv, 0) >= 2) out.add(flowerId);
  }
  return out;
}

function readOwnedPath(root, path) {
  let current = root;
  for (const segment of path) {
    if (!current || typeof current !== "object" || !Object.hasOwn(current, segment)) {
      return { exists: false, value: null };
    }
    current = current[segment];
  }
  return { exists: true, value: current };
}

function normalizeIdSet(value) {
  const out = new Set();
  const add = (id) => {
    const n = toNumber(id, null);
    if (n != null) out.add(n);
  };

  if (value == null) return out;
  if (Array.isArray(value)) {
    for (const id of value) add(id);
    return out;
  }
  if (value instanceof Set) {
    for (const id of value) add(id);
    return out;
  }
  if (typeof value === "object") {
    for (const [key, row] of Object.entries(value)) {
      if (row === false || row == null || row === 0) continue;
      if (row && typeof row === "object") add(row.artId ?? row.id ?? key);
      else add(key);
    }
    return out;
  }

  add(value);
  return out;
}

function getFlowerArtActivation(sync) {
  for (const path of FLOWER_ART_MAKE_LIST_PATHS) {
    const found = readOwnedPath(sync, path);
    if (!found.exists) continue;
    const activeArtIds = normalizeIdSet(found.value);
    return {
      known: true,
      sourcePath: path.join("."),
      activeArtIds,
      activeCount: activeArtIds.size,
    };
  }

  return {
    known: false,
    sourcePath: null,
    activeArtIds: new Set(),
    activeCount: null,
  };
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

function normalizeCustomerOrder(entry, npcId, options = {}) {
  const nameMap = options.nameMap || {};
  const bag = options.bag || {};
  const gate = options.doubleGoldGate || {};
  const cultivateMap = options.cultivateMap || {};
  const flowerArtConfig = options.flowerArtConfig || {};
  const flowerArtActivation = options.flowerArtActivation || { known: false, activeArtIds: new Set(), sourcePath: null };
  const bagSnapshotKnown = options.bagSnapshotKnown === true;
  const npcIdNum = toNumber(npcId, null);
  const artId = toNumber(entry?.artId, null);
  const needArt = toNumber(entry?.num, null);
  const haveArt = artId != null ? toNumber(bag[artId] ?? bag[String(artId)]) : null;
  const missingArt = needArt != null && haveArt != null ? Math.max(0, needArt - haveArt) : null;
  const pendingArtSync = entry?.automationPendingArtSync || null;
  const pendingArtSyncArtId = toNumber(pendingArtSync?.artId, null);
  const artConfig = artId != null ? flowerArtConfig.arts?.[artId] || flowerArtConfig.arts?.[String(artId)] : null;
  const flowerCurrencyReward = getCustomerOrderFlowerCurrencyReward(artConfig, needArt, {
    itemId: FLOWER_CURRENCY_ITEM_ID,
    itemName: itemName(FLOWER_CURRENCY_ITEM_ID, options.itemNameMap || {}),
  });
  const artActivationKnown = Boolean(flowerArtActivation.known && artId != null);
  const artActivated = artActivationKnown ? flowerArtActivation.activeArtIds.has(artId) : true;
  const flowerRequirements = missingArt && artConfig?.flowerIds?.length
    ? artConfig.flowerIds.map((flowerId) => {
      const have = toNumber(bag[flowerId] ?? bag[String(flowerId)]);
      const need = missingArt;
      return {
        itemId: flowerId,
        flowerId,
        name: flowerName(flowerId, nameMap),
        label: formatFlowerLabel(flowerId, nameMap),
        need,
        have,
        missing: Math.max(0, need - have),
        enough: have >= need,
      };
    })
    : [];
  const hasEnoughArt = needArt != null && haveArt != null && haveArt >= needArt;
  const hasRecipe = Boolean(artConfig?.flowerIds?.length && artConfig?.vaseId != null);
  const needVase = hasRecipe && missingArt > 0 ? missingArt : 0;
  const haveVase = hasRecipe ? toNumber(bag[artConfig.vaseId] ?? bag[String(artConfig.vaseId)], 0) : null;
  const missingVase = haveVase != null ? Math.max(0, needVase - haveVase) : null;
  const hasEnoughFlowers = missingArt === 0 || (hasRecipe && flowerRequirements.every((item) => item.enough));
  const hasEnoughVase = missingArt === 0 || (hasRecipe && haveVase >= needVase);
  const orderDataKnown = Number.isSafeInteger(npcIdNum)
    && Number.isSafeInteger(artId)
    && Number.isSafeInteger(needArt)
    && needArt > 0;
  const cultivateKnown = Object.keys(cultivateMap || {}).length > 0;
  const plantableFlowerIds = cultivateKnown ? getPlantableFlowerIds(cultivateMap) : new Set();
  const uncultivatedFlowers = cultivateKnown && hasRecipe && missingArt > 0
    ? [...new Set(artConfig.flowerIds || [])]
      .map((flowerId) => {
        const lvl = getCultivateLevel(cultivateMap, flowerId);
        const have = toNumber(bag[flowerId] ?? bag[String(flowerId)], 0);
        return {
          flowerId,
          name: flowerName(flowerId, nameMap),
          label: formatFlowerLabel(flowerId, nameMap),
          lvl,
          have,
          plantable: plantableFlowerIds.has(flowerId),
        };
      })
      .filter((item) => item.have === 0 && !item.plantable)
    : [];
  const hasUncultivatedFlowers = uncultivatedFlowers.length > 0;
  const flowerStockShortageConfirmed = Boolean(
    orderDataKnown
      && bagSnapshotKnown
      && hasRecipe
      && missingArt > 0
      && flowerRequirements.length > 0
      && flowerRequirements.some((item) => item.missing > 0),
  );
  const inactiveArtConfirmed = Boolean(
    orderDataKnown
      && hasRecipe
      && artActivationKnown
      && !artActivated,
  );
  const customerOrderPriorityRejectReason = inactiveArtConfirmed && flowerStockShortageConfirmed
    ? "inactive-art-and-flower-stock-insufficient"
    : inactiveArtConfirmed
      ? "inactive-art"
      : flowerStockShortageConfirmed
        ? "flower-stock-insufficient"
        : null;
  const customerOrderPriorityRejectReasonText = customerOrderPriorityRejectReason === "inactive-art-and-flower-stock-insufficient"
    ? "花艺未激活且制作所需花朵库存不足"
    : customerOrderPriorityRejectReason === "inactive-art"
      ? "花艺未激活"
      : customerOrderPriorityRejectReason === "flower-stock-insufficient"
        ? "制作所需花朵库存不足"
        : null;
  const customerOrderPriorityReject = Boolean(
    flowerCurrencyReward.known && customerOrderPriorityRejectReason,
  );
  const canMakeArt = artActivated && !hasEnoughArt && missingArt > 0 && hasRecipe && hasEnoughFlowers;
  const waitingForArtSync = Boolean(
    pendingArtSync
      && artId != null
      && pendingArtSyncArtId === artId
      && !hasEnoughArt,
  );

  let status = "ready";
  let statusText = "可提交";
  let actionText = "会提交";
  let canFinish = hasEnoughArt;

  if (artId == null || needArt == null) {
    status = "invalid";
    statusText = "数据不完整";
    actionText = "跳过：订单数据不完整";
    canFinish = false;
  } else if (inactiveArtConfirmed) {
    status = "temporary-out-of-stock";
    statusText = "暂时没货";
    actionText = `会执行暂时没货：${customerOrderPriorityRejectReasonText}`;
    canFinish = false;
  } else if (!artActivated) {
    status = "inactive-art";
    statusText = "花艺未激活";
    actionText = "跳过：花艺未激活";
    canFinish = false;
  } else if (hasEnoughArt) {
    status = "ready";
    statusText = "可提交";
    actionText = "会提交";
    canFinish = true;
  } else if (waitingForArtSync) {
    status = "waiting-art-sync";
    statusText = "等待花艺库存同步";
    actionText = "跳过：等待花艺库存同步";
    canFinish = false;
  } else if (flowerStockShortageConfirmed) {
    status = "temporary-out-of-stock";
    statusText = "暂时没货";
    actionText = "会执行暂时没货：制作所需花朵库存不足";
    canFinish = false;
  } else if (hasUncultivatedFlowers) {
    status = "temporary-out-of-stock";
    statusText = "暂时没货";
    actionText = "会执行暂时没货：所需花朵未培育";
    canFinish = false;
  } else if (!hasRecipe) {
    status = "missing-recipe";
    statusText = "未知花艺配方";
    actionText = "跳过：未知花艺配方";
    canFinish = false;
  } else if (!hasEnoughFlowers) {
    status = "temporary-out-of-stock";
    statusText = "暂时没货";
    actionText = "会执行暂时没货";
    canFinish = false;
  } else if (canMakeArt) {
    status = "make-art-ready";
    statusText = "可制作并提交";
    actionText = "会先制作花艺再完成订单";
    canFinish = true;
  } else {
    status = "temporary-out-of-stock";
    statusText = "暂时没货";
    actionText = "会执行暂时没货";
    canFinish = false;
  }

  return {
    kind: "customer",
    kindText: ORDER_CUSTOMER_KIND_TEXT,
    npcId: npcIdNum,
    dialogId: entry?.dialogId ?? null,
    pathId: entry?.pathId ?? null,
    artId,
    artLabel: artId != null ? `花艺-${artId}` : "-",
    needArt,
    haveArt,
    missingArt,
    vaseId: artConfig?.vaseId ?? null,
    needVase,
    haveVase,
    missingVase,
    artActivated,
    artActivationKnown,
    artActivationSource: flowerArtActivation.sourcePath || null,
    flowerCurrencyItemId: flowerCurrencyReward.itemId,
    flowerCurrencyItemName: flowerCurrencyReward.itemName,
    flowerCurrencyBaseReward: flowerCurrencyReward.baseReward,
    flowerCurrencyQuantity: flowerCurrencyReward.quantity,
    flowerCurrencyReward: flowerCurrencyReward.reward,
    flowerCurrencyRewardKnown: flowerCurrencyReward.known,
    flowerCurrencyRewardReason: flowerCurrencyReward.reason,
    flowerCurrencyRewardSourcePath: flowerCurrencyReward.sourcePath,
    flowerStockShortageConfirmed,
    inactiveArtConfirmed,
    customerOrderPriorityReject,
    customerOrderPriorityRejectReason,
    customerOrderPriorityRejectReasonText,
    automationPendingArtSync: pendingArtSync,
    flowerIds: artConfig?.flowerIds || [],
    status,
    statusText,
    actionText,
    canFinish,
    hasEnoughArt,
    canMakeArt,
    hasEnoughFlowers,
    hasEnoughVase,
    cultivateKnown,
    hasUncultivatedFlowers,
    uncultivatedFlowerCount: uncultivatedFlowers.length,
    uncultivatedFlowers,
    cTime: entry?.cTime ?? null,
    cTimeText: formatDateTime(entry?.cTime),
    flowerRequirements,
  };
}

export function normalizeCustomerOrderFlowerCurrencyRewardReleaseMask(
  value,
  fallback = DEFAULT_CUSTOMER_ORDER_FLOWER_CURRENCY_REWARD_RELEASE_MASK,
) {
  return typeof value === "number"
    && Number.isSafeInteger(value)
    && value >= 0
    && value <= 7
    ? value
    : fallback;
}

export function getCustomerOrderFlowerCurrencyRewardReleaseRewards(mask) {
  const normalizedMask = normalizeCustomerOrderFlowerCurrencyRewardReleaseMask(mask);
  return CUSTOMER_ORDER_FLOWER_CURRENCY_REWARD_VALUES.filter(
    (reward) => (normalizedMask & (1 << (reward - 1))) !== 0,
  );
}

function applyFlowerCurrencySelection(orders, options = {}) {
  const suppliedHistory = options.customerOrderFlowerCurrencyHistory;
  const history = suppliedHistory
    ? {
      available: suppliedHistory.available !== false,
      accountId: suppliedHistory.accountId ?? null,
      historicalMaxReward: toNumber(suppliedHistory.historicalMaxReward, null),
      sourceStatus: suppliedHistory.sourceStatus || "unknown",
      recordStatus: suppliedHistory.recordStatus || "unknown",
      historyPath: suppliedHistory.historyPath || null,
    }
    : options.requireCustomerOrderFlowerCurrencyHistory === true
      ? {
        available: false,
        accountId: null,
        historicalMaxReward: null,
        sourceStatus: "unavailable",
        recordStatus: "history-unavailable",
        historyPath: null,
      }
      : {
        available: true,
        accountId: null,
        historicalMaxReward: null,
        sourceStatus: "not-loaded",
        recordStatus: "not-loaded",
        historyPath: null,
      };
  const releaseMask = normalizeCustomerOrderFlowerCurrencyRewardReleaseMask(
    options.customerOrderFlowerCurrencyRewardReleaseMask,
  );
  const releaseRewards = getCustomerOrderFlowerCurrencyRewardReleaseRewards(releaseMask);
  const selection = {
    itemId: FLOWER_CURRENCY_ITEM_ID,
    itemName: itemName(FLOWER_CURRENCY_ITEM_ID, options.itemNameMap || {}),
    sourcePath: "c_item[1002].id + c_flowerArt[artId].cPrice * order.num",
    releaseMask,
    releaseRewards,
    releaseValues: [...CUSTOMER_ORDER_FLOWER_CURRENCY_REWARD_VALUES],
    historicalMaxReward: history.historicalMaxReward,
    historyAvailable: history.available,
    historyEnforced: false,
    historyUsedForDecision: false,
    historySourceStatus: history.sourceStatus,
    historyRecordStatus: history.recordStatus,
    historyAccountId: history.accountId,
    historyPath: history.historyPath,
    maxReward: null,
    highestRewardOrderCount: 0,
    unknownRewardOrderCount: 0,
    unknownRewardNpcIds: [],
    eligibleOrderCount: 0,
    eligibleNpcIds: [],
    priorityRejectNpcIds: [],
    priorityRejectSuppressedReason: null,
    selectedNpcId: null,
    status: orders.length ? "unknown" : "no-orders",
    reason: orders.length ? "flower-currency-selection-not-ready" : "no-customer-orders",
  };

  const setDecision = (order, decision, decisionText) => {
    order.flowerCurrencyDecision = decision;
    order.flowerCurrencyDecisionText = decisionText;
  };

  if (!orders.length) return selection;

  const unknownOrders = orders.filter((order) => (
    order.flowerCurrencyRewardKnown !== true
    || !Number.isFinite(Number(order.flowerCurrencyReward))
  ));
  // 收益未知只跳过「这一单」，不再整批放弃：实测 c_flowerArt 有 81 行 cOrder=1 却缺 1002 配对
  //（lvl 30 ×54、lvl 56~60 ×27），抽到任一未知单就让当天全部顾客订单停摆，会白丢收益。
  for (const order of unknownOrders) {
    setDecision(order, "fail-closed-unknown-reward", "跳过：花坊币收益未知，保持待处理");
    order.actionText = "跳过：花坊币收益未知，保持待处理";
    order.canFinish = false;
    order.canMakeArt = false;
  }
  selection.unknownRewardOrderCount = unknownOrders.length;
  selection.unknownRewardNpcIds = unknownOrders.map((order) => order.npcId);
  const knownOrders = unknownOrders.length
    ? orders.filter((order) => !unknownOrders.includes(order))
    : orders;
  if (!knownOrders.length) {
    // 整批都算不出收益时保持原有 fail-closed：一单都不提交。
    selection.status = "unknown";
    selection.reason = "flower-currency-reward-unknown";
    return selection;
  }

  const knownRewards = knownOrders.map((order) => Number(order.flowerCurrencyReward));
  selection.maxReward = Math.max(...knownRewards);
  selection.highestRewardOrderCount = knownRewards.filter(
    (reward) => reward === selection.maxReward,
  ).length;
  if (releaseMask === 0) {
    selection.status = "release-disabled";
    selection.reason = "customer-order-flower-currency-release-disabled";
    for (const order of knownOrders) {
      setDecision(order, "fail-closed-release-disabled", "跳过：顾客订单花坊币收益放行列表为空，保持待处理");
      order.actionText = "跳过：顾客订单花坊币收益放行列表为空，保持待处理";
      order.canFinish = false;
      order.canMakeArt = false;
    }
    return selection;
  }

  const selectedOrders = knownOrders.filter((order) => (
    releaseRewards.includes(Number(order.flowerCurrencyReward))
  ));
  const unselectedOrders = knownOrders.filter((order) => !selectedOrders.includes(order));
  const selectionDataUnknown = (order) => (
    ["invalid", "waiting-art-sync", "missing-recipe"].includes(order.status)
    || (order.status === "inactive-art" && order.artActivationKnown !== true)
  );
  const unselectedDataUnknownOrders = unselectedOrders.filter(selectionDataUnknown);
  const rejectableUnselectedOrders = unselectedOrders.filter(
    (order) => !selectionDataUnknown(order),
  );
  selection.status = "ready";
  selection.reason = "customer-order-flower-currency-release-list";
  selection.eligibleOrderCount = selectedOrders.length;
  selection.eligibleNpcIds = selectedOrders.map((order) => order.npcId);
  selection.selectedNpcId = selectedOrders[0]?.npcId ?? null;

  for (const order of selectedOrders) {
    setDecision(
      order,
      "selected-reward",
      `花坊币收益 ${order.flowerCurrencyReward} 在当前放行列表（${releaseRewards.join("、")}）中，按既有库存/制作规则处理`,
    );
  }
  for (const order of unselectedDataUnknownOrders) {
    setDecision(order, "fail-closed-order-data-unknown", "跳过：顾客订单数据或花艺配置不足，保持待处理");
    order.actionText = "跳过：顾客订单数据或花艺配置不足，保持待处理";
    order.canFinish = false;
    order.canMakeArt = false;
  }
  for (const order of rejectableUnselectedOrders) {
    order.flowerCurrencyOriginalStatus = order.status;
    order.flowerCurrencyOriginalStatusText = order.statusText;
    order.status = "temporary-out-of-stock";
    order.statusText = "暂时没货";
    order.actionText = `暂时没货：收益 ${order.flowerCurrencyReward} 未在当前放行列表（1/2/3）中，按官方按钮拒绝顾客订单`;
    order.canFinish = false;
    order.canMakeArt = false;
    setDecision(order, "not-selected-reward", "收益未在当前放行列表中，暂时没货：按官方按钮拒绝顾客订单");
  }

  const priorityOrders = selectedOrders.filter(
    (order) => order.customerOrderPriorityReject === true,
  );
  selection.priorityRejectNpcIds = priorityOrders.map((order) => order.npcId);
  for (const order of priorityOrders) {
    order.flowerCurrencyOriginalStatus = order.status;
    order.flowerCurrencyOriginalStatusText = order.statusText;
    order.status = "temporary-out-of-stock";
    order.statusText = "暂时没货";
    order.actionText = `暂时没货：${order.customerOrderPriorityRejectReasonText}，按官方按钮拒绝顾客订单`;
    order.canFinish = false;
    order.canMakeArt = false;
    setDecision(order, "temporary-out-of-stock", `${order.customerOrderPriorityRejectReasonText}，暂时没货：按官方按钮拒绝顾客订单`);
  }
  return selection;
}

export function summarizeOrderCustomerStatus(sync, options = {}) {
  const nowMs = options.nowMs ?? Date.now();
  const nameMap = options.nameMap || {};
  const itemNameMap = safeLoadItemNameMap(options);
  const bag = Object.hasOwn(options, "bag") ? options.bag || {} : getBag(sync);
  const bagSnapshotKnown = options.bagSnapshotKnown
    ?? (Object.hasOwn(options, "bag") || hasBagSnapshot(sync));
  const cultivateMap = options.cultivateMap || getCultivateMap(sync);
  const flowerArtConfig = safeLoadFlowerArtConfig(options);
  const orderMap = getCustomerOrderMap(sync);
  const doubleGoldGate = customerDoubleGoldGate(sync, { ...options, nowMs });
  const flowerArtActivation = getFlowerArtActivation(sync);
  const normalizedOrders = Object.entries(orderMap || {})
    .filter(([, order]) => order && typeof order === "object" && Object.keys(order).length > 0)
    .map(([npcId, order]) => normalizeCustomerOrder(order, npcId, {
      nameMap,
      itemNameMap,
      bag,
      bagSnapshotKnown,
      cultivateMap,
      flowerArtConfig,
      flowerArtActivation,
      doubleGoldGate,
    }));
  const flowerCurrencySelection = applyFlowerCurrencySelection(normalizedOrders, {
    itemNameMap,
    customerOrderFlowerCurrencyRewardReleaseMask:
      options.customerOrderFlowerCurrencyRewardReleaseMask,
    customerOrderFlowerCurrencyHistory: options.customerOrderFlowerCurrencyHistory,
    requireCustomerOrderFlowerCurrencyHistory: options.requireCustomerOrderFlowerCurrencyHistory,
  });
  const dailyLimit = getCustomerOrderDailyLimitStatus(sync, {
    ...options,
    nowMs,
    orderCustomerNpcConfig: safeLoadOrderCustomerNpcConfig(options),
  });
  const orders = normalizedOrders
    .sort((a, b) => {
      const priority = {
        ready: 1,
        "make-art-ready": 2,
        "temporary-out-of-stock": 3,
        "waiting-art-sync": 4,
        "inactive-art": 5,
        "waiting-double-gold": 6,
      };
      return (priority[a.status] || 9) - (priority[b.status] || 9) || a.npcId - b.npcId;
    });
  const actionableStatuses = new Set(["ready", "make-art-ready", "temporary-out-of-stock"]);
  const pendingWaitCount = orders.filter((order) => !actionableStatuses.has(order.status)).length;

  return {
    kind: "customer",
    kindText: ORDER_CUSTOMER_KIND_TEXT,
    sourcePath: "orderCustomerTot.orderCustomer.orderMap",
    exists: orders.length > 0,
    doubleGoldGate,
    dailyLimit,
    flowerCurrencySelection,
    customerOrderFlowerCurrencyHistory: options.customerOrderFlowerCurrencyHistory || null,
    total: orders.length,
    readyCount: orders.filter((order) => order.status === "ready").length,
    makeArtReadyCount: orders.filter((order) => order.status === "make-art-ready").length,
    waitingArtSyncCount: orders.filter((order) => order.status === "waiting-art-sync").length,
    temporaryOutOfStockCount: orders.filter((order) => order.status === "temporary-out-of-stock").length,
    inactiveArtCount: orders.filter((order) => order.status === "inactive-art").length,
    pendingWaitCount,
    skippedCount: orders.filter((order) => !order.canFinish).length,
    config: {
      sourcePath: flowerArtConfig.sourcePath || null,
      customerNeedNum: flowerArtConfig.customerNeedNum ?? null,
      customerMax: flowerArtConfig.customerMax ?? null,
      customerCreateCd: flowerArtConfig.customerCreateCd ?? null,
      customerCreateNum: flowerArtConfig.customerCreateNum ?? null,
      flowerCurrencyItemId: FLOWER_CURRENCY_ITEM_ID,
      flowerCurrencyItemName: itemName(FLOWER_CURRENCY_ITEM_ID, itemNameMap),
      flowerCurrencySourcePath: "c_item[1002].id + c_flowerArt[artId].cPrice * order.num",
      flowerCurrencyRewardValues: [...CUSTOMER_ORDER_FLOWER_CURRENCY_REWARD_VALUES],
      flowerCurrencyRewardReleaseMask: flowerCurrencySelection.releaseMask,
      flowerCurrencyRewardReleaseValues: flowerCurrencySelection.releaseRewards,
      artActivationKnown: flowerArtActivation.known,
      artActivationSource: flowerArtActivation.sourcePath,
      activeArtCount: flowerArtActivation.activeCount,
    },
    orders,
  };
}

export function summarizeOrderMilestoneStatus(sync, options = {}) {
  const nowMs = options.nowMs ?? Date.now();
  const node = sync?.orderFlowerTot?.orderFlower
    ?? sync?.$orderFlowerTot?.orderFlower
    ?? sync?.orderFlower
    ?? null;
  // 服务端可能省略空数组；客户端读取时是 (recvIds || [])，这里保持一致。
  const recvIdsKnown = node != null;
  const recvIds = Array.isArray(node?.recvIds)
    ? node.recvIds.map((id) => toNumber(id, null)).filter((id) => id != null)
    : [];
  let config;
  try {
    config = options.orderMilestoneConfig || loadOrderMilestoneConfig(options.configPath);
  } catch {
    config = { sourcePath: null, targets: [], known: false };
  }
  const counts = ORDER_MILESTONE_COUNT_TYPES.map((type) => ({
    type,
    ...getUsrCountInfo(sync, type, nowMs, { officialRefreshZero: true }),
  }));
  // 空 cntMap（{}）更像"尚未同步"，不能当成"今天 0 单"，否则会误判可领。
  const rawCntMap = sync?.$usrTot?.cntMap ?? sync?.usrTot?.cntMap ?? null;
  const cntMapHasEntries = Boolean(rawCntMap)
    && typeof rawCntMap === "object"
    && !Array.isArray(rawCntMap)
    && Object.keys(rawCntMap).length > 0;
  // 服务端今天不下发 cntMap[1]/[7]/[8] 时 getUsrCountInfo 会按"官方缺失记录"补 0；
  // 那不是真实的 0 单（实机：居民板已完成 211 单，但 1/7/8 记录缺失）。
  // 缺失必须视为计数未知，不能伪造成 0，否则 todayCount 恒 0、永远不领取。
  const countRecordKnown = (info) => info.countKnown === true
    && info.tdyCnt != null
    && info.countSource !== "official-missing-record";
  const missingCountTypes = counts
    .filter((info) => !countRecordKnown(info))
    .map((info) => info.type);
  const todayCountKnown = cntMapHasEntries && missingCountTypes.length === 0;
  const todayCount = todayCountKnown
    ? counts.reduce((sum, info) => sum + info.tdyCnt, 0)
    : null;

  const tiers = (config.targets || []).map((need, index) => {
    const target = index + 1;
    const claimed = recvIds.includes(target);
    return {
      target,
      need,
      claimed,
      claimable: todayCountKnown && !claimed && todayCount >= need,
    };
  });
  const claimableTargets = tiers.filter((tier) => tier.claimable).map((tier) => tier.target);
  // 仅用于诊断：居民订单板口径（105 + max(109-1,0) + max(116-1,0)）。
  // 里程碑判定仍严格用客户端 1/7/8 公式，绝不拿这个值去领奖。
  const boardCount = RESIDENT_BOARD_COUNT_TYPE;
  const boardInfo = getOfficialOrderBoardCountInfo(sync, boardCount, nowMs);
  const satinInfo = getOfficialOrderBoardCountInfo(sync, SPECIAL_ORDER_COUNT_TYPES.satin, nowMs);
  const decorateInfo = getOfficialOrderBoardCountInfo(sync, SPECIAL_ORDER_COUNT_TYPES.decorate, nowMs);
  const boardCountForDiagnostics = boardInfo.countKnown
    && satinInfo.countKnown
    && decorateInfo.countKnown
    ? (boardInfo.tdyCnt ?? 0)
      + Math.max(0, (satinInfo.tdyCnt ?? 0) - 1)
      + Math.max(0, (decorateInfo.tdyCnt ?? 0) - 1)
    : null;
  const known = Boolean(config.known && recvIdsKnown && todayCountKnown);
  const reasonText = !config.known
    ? "里程碑配置缺失（c_orderRwd.$targetNum），暂不领取"
    : !recvIdsKnown
      ? "里程碑领取记录缺失（orderFlower.recvIds），暂不领取"
      : !todayCountKnown
        ? `居民订单计数缺失（cntMap[${ORDER_MILESTONE_COUNT_TYPES.join("/")}]），暂不领取`
        : claimableTargets.length > 0
          ? `可领取 ${claimableTargets.length} 档里程碑（今日完成 ${todayCount}）`
          : `今日完成 ${todayCount}，暂无可领取档位`;
  return {
    kind: "orderMilestone",
    sourcePath: "orderFlowerTot.orderFlower.recvIds",
    configSourcePath: config.sourcePath,
    known,
    configKnown: Boolean(config.known),
    recvIdsKnown,
    todayCount,
    todayCountKnown,
    missingCountTypes,
    reasonText,
    boardCountForDiagnostics,
    countsByType: counts.map((info) => ({
      type: info.type,
      tdyCnt: info.tdyCnt,
      countKnown: info.countKnown,
      countSource: info.countSource,
    })),
    recvIds,
    tiers,
    claimableCount: claimableTargets.length,
    claimableTargets,
  };
}

export function getAutoReceiveOrderMilestoneActions(status, options = {}) {
  if (options.orderMilestoneEnabled === false) return [];
  if (!status?.known || !status.claimableCount) return [];
  const tiers = (status.tiers || [])
    .filter((tier) => tier.claimable)
    .sort((left, right) => left.target - right.target);
  const maxCount = Number.isSafeInteger(options.orderMilestoneMaxCount)
    && options.orderMilestoneMaxCount > 0
    ? options.orderMilestoneMaxCount
    : tiers.length;
  return tiers.slice(0, maxCount).map((tier) => ({
    kind: "orderMilestone",
    kindText: `居民订单里程碑 ${tier.target} 档`,
    iface: ORDER_FLOWER_IFACES.recvOrderRwd,
    args: { target: tier.target },
    reason: "milestone-claimable",
    target: tier.target,
    need: tier.need,
    todayCount: status.todayCount,
  }));
}

// 视频单同样推进居民订单板总数，所以每轮可领数量必须受 49/99 停止点余量约束，
// 否则每轮 3 张视频单可能在板数 48/98 时一轮跨过停止点。
// 注意：视频单不受居民订单板 200 单日目标限制（那是交花单的封顶，视频单奖励要照常领完）。
function resolveVideoOrderAllowedCount(orderStatus, maxCount) {
  const residentBoard = orderStatus?.residentBoard;
  if (!residentBoard) return maxCount;
  if (residentBoard.pauseSpecialOrders === true) return 0;
  let allowedCount = maxCount;
  const boardCount = residentBoard.completedCount != null
    ? Number(residentBoard.completedCount)
    : null;
  if (Number.isSafeInteger(boardCount) && boardCount >= 0) {
    const stopCounts = (Array.isArray(residentBoard.stopCounts) && residentBoard.stopCounts.length
      ? residentBoard.stopCounts
      : RESIDENT_BOARD_SPECIAL_ORDER_STOP_COUNTS)
      .map((count) => Number(count))
      .filter((count) => Number.isSafeInteger(count) && count >= 0)
      .sort((left, right) => left - right);
    const nextStopCount = stopCounts.find((count) => count >= boardCount);
    // teamOrderReady 表示团队单能力已就绪、本轮本来就要跨过 49/99，不在这里限流。
    if (nextStopCount != null && residentBoard.teamOrderReady !== true) {
      let headroom = Math.max(0, nextStopCount - boardCount);
      // 49/99 的跨点提交由外层 cap 和 teamOrderTriggerDecision 逐动作授权；
      // 这里给授权决策保留 1 张候选，避免视频单永远无法参与已授权的跨点动作。
      if (residentBoard.teamOrderTriggerDecisionReady === true) {
        headroom = Math.max(1, headroom);
      }
      allowedCount = Math.min(allowedCount, headroom);
    }
  }
  return allowedCount;
}

export function getAutoSubmitVideoOrderActions(orderStatus, options = {}) {
  // 视频单是独立的领取动作，默认跟随自动处理开启；显式传 false 才关闭。
  if (options.autoSubmitEnabled === false || options.videoAutoSubmitEnabled === false) return [];
  const excludeKinds = new Set(options.excludeKinds || []);
  // 服务端会立刻补新视频单且 gs.usr.share 关闭了接口间隔限制，默认每轮可领多单；
  // 同一个 shareId 的每日次数上限（c_share.limit=5）由服务端把关。
  const maxCount = Number.isSafeInteger(options.videoMaxCount) && options.videoMaxCount > 0
    ? options.videoMaxCount
    : ORDER_VIDEO_MAX_PER_CYCLE_DEFAULT;
  const allowedCount = resolveVideoOrderAllowedCount(orderStatus, maxCount);
  if (allowedCount <= 0) return [];
  const actions = [];
  const push = (status, kind) => {
    if (!status || status.videoClaimable !== true) return;
    if (excludeKinds.has(kind)) return;
    const shareId = Number(status.videoShareId);
    if (!Number.isInteger(shareId) || shareId <= 0) return;
    // 客户端 _tap_btn_ad：普通居民单带 id=boxId，丝绸/建材订单不带参数。
    const ext = kind === "ordinary"
      ? { opType: 1, id: Number(status.boxId) }
      : { opType: 1 };
    actions.push({
      kind,
      kindText: `${status.kindText || kind}（视频）`,
      iface: ORDER_FLOWER_IFACES.shareReward,
      args: { shareId, ext },
      reason: "video-claimable",
      isVideoAction: true,
      videoShareId: shareId,
      videoRwd: status.videoRwd || {},
      boxId: status.boxId ?? null,
    });
  };
  push(orderStatus?.satin, "satin");
  push(orderStatus?.decorate, "decorate");
  for (const order of orderStatus?.ordinary?.orders || []) push(order, "ordinary");
  return actions.slice(0, allowedCount);
}

export function getAutoSubmitOrderActions(orderStatus, options = {}) {
  const excludeKinds = new Set(options.excludeKinds || []);
  const videoActions = getAutoSubmitVideoOrderActions(orderStatus, options);
  // 每日居民订单目标只限制交花单（普通/丝绸/建材）；视频单不占 200 单额度，
  // 用户口径是“可以提交，但所有的奖励都要领完”，所以日目标已满时视频单照常领取。
  if (orderStatus?.residentBoard?.dailyTarget?.reached === true) {
    const completedCount = orderStatus?.residentBoard?.completedCount;
    const baseCount = completedCount != null ? Number(completedCount) : null;
    const knownBaseCount = Number.isSafeInteger(baseCount) && baseCount >= 0 ? baseCount : null;
    return videoActions.map((action, index) => ({
      ...action,
      residentBoardTotalBefore: knownBaseCount == null ? null : knownBaseCount + index,
      residentBoardTotalAfter: knownBaseCount == null ? null : knownBaseCount + index + 1,
    }));
  }
  const teamOrderReady =
    orderStatus?.residentBoard?.teamOrderReady === true;
  const teamOrderTriggerDecisionReady =
    orderStatus?.residentBoard?.teamOrderTriggerDecisionReady === true;
  const readyActions = ["satin", "decorate"]
    .filter((kind) => !excludeKinds.has(kind))
    .map((kind) => {
      const status = orderStatus?.[kind];
      const def = SPECIAL_ORDER_DEFS[kind];
      if (!status?.canFinish || status.isVideo || !def?.iface) return null;
      return {
        kind,
        iface: def.iface,
        reason: "ready-non-video",
      };
    })
    .filter(Boolean);
  const ordinaryActions = getAutoSubmitOrdinaryResidentOrderActions(
    orderStatus,
    options.mainTaskStatus,
    options,
  );

  const residentBoardCount = orderStatus?.residentBoard?.completedCount;
  const currentCount = typeof residentBoardCount === "number"
    ? residentBoardCount
    : typeof residentBoardCount === "string" && residentBoardCount.trim() !== ""
      ? Number(residentBoardCount)
      : null;
  if (currentCount == null || !Number.isFinite(currentCount)) {
    // 居民板计数未知只影响需要计数的动作（49/99 停点余量、里程碑、板数推进轨迹），
    // 视频单不依赖本机计数（每轮上限 + 服务端 c_share.limit 把关）。
    // 旧逻辑直接 return [] 会把三类视频单（元宝 2~4 / 绸缎 1~5 / 建材 3~5，各 5 单/日）一起丢掉。
    // 轨迹字段按「日目标已满」分支的既有口径落 null，绝不伪造 0。
    return videoActions.map((action) => ({
      ...action,
      residentBoardTotalBefore: null,
      residentBoardTotalAfter: null,
    }));
  }

  if (!Number.isSafeInteger(currentCount) || currentCount < 0) return [];
  const nextTriggerCount = RESIDENT_BOARD_TEAM_TRIGGER_COUNTS.find((count) => currentCount < count);
  if (nextTriggerCount == null) {
    return [
      ...videoActions,
      ...readyActions.map((action, index) => ({
      ...action,
      residentBoardTotalBefore: currentCount + index,
      residentBoardTotalAfter: currentCount + index + 1,
      residentBoardNextTeamTriggerCount: null,
      teamTriggerAvoided: false,
      })),
      ...ordinaryActions,
    ];
  }

  const allowedCount = Math.max(0, nextTriggerCount - currentCount - 1);
  const candidateActions = [...videoActions, ...readyActions, ...ordinaryActions];
  if (
    allowedCount === 0
    && nextTriggerCount === currentCount + 1
    && (teamOrderTriggerDecisionReady || teamOrderReady)
    && typeof options.teamOrderCapability?.evaluateTrigger === "function"
  ) {
    for (const action of candidateActions) {
      let decision;
      try {
        decision = options.teamOrderCapability.evaluateTrigger(action);
      } catch (error) {
        decision = {
          blocked: true,
          forceTriggerProtectionEnabled: true,
          reason: "team-trigger-evaluation-failed",
          message: error?.message || String(error),
        };
      }
      if (decision?.blocked === false) {
        return [{
          ...action,
          residentBoardTotalBefore: currentCount,
          residentBoardTotalAfter: nextTriggerCount,
          residentBoardNextTeamTriggerCount: nextTriggerCount,
          teamTriggerAvoided: false,
          teamTriggerDecision: decision,
        }];
      }
    }
    return [];
  }
  if (teamOrderReady) {
    return [
      ...videoActions,
      ...readyActions.map((action, index) => ({
        ...action,
        residentBoardTotalBefore: currentCount + index,
        residentBoardTotalAfter: currentCount + index + 1,
        residentBoardNextTeamTriggerCount: nextTriggerCount,
        teamTriggerAvoided: false,
      })),
      ...ordinaryActions,
    ];
  }
  const cappedActions = candidateActions.slice(0, allowedCount);
  const teamTriggerAvoided = candidateActions.length > cappedActions.length;
  return cappedActions.map((action, index) => ({
    ...action,
    residentBoardTotalBefore: currentCount + index,
    residentBoardTotalAfter: currentCount + index + 1,
    residentBoardNextTeamTriggerCount: nextTriggerCount,
    teamTriggerAvoided,
  }));
}

export function isSpecialOrderActionable(order) {
  if (!order) return false;
  if (order.dailyLimitReached === true) return false;
  if (order.isVideo === true) return false;
  // 没拿到 canFinish 时按“可能还能做”保守处理，维持先做特殊订单的原优先级。
  return order.canFinish !== false;
}

export function hasActionableSpecialOrder(orderStatus) {
  return isSpecialOrderActionable(orderStatus?.satin)
    || isSpecialOrderActionable(orderStatus?.decorate);
}

export function getAutoSubmitOrdinaryResidentOrderActions(orderStatus, _mainTaskStatus, options = {}) {
  const autoSubmitEnabled = options.autoSubmitEnabled === true
    || options.ordinaryAutoSubmitEnabled === true;
  if (!autoSubmitEnabled) return [];
  if (orderStatus?.residentBoard?.dailyTarget?.reached === true) return [];
  // 旧规则要求绸缎/装饰的每日上限（120/120）都打满才做居民单。这两类订单会不断刷新，
  // 实际跑起来居民单可能一整天都被压住（前端只看到“顾客处理”，居民单 0 单、元宝不涨）。
  // 现在不再独占：本轮仍由 getAutoSubmitOrderActions 把特殊单排在前面，居民单跟随提交，
  // 库存不足或视频单由 canFinish/isVideo 各自过滤。

  const readyOrders = (orderStatus?.ordinary?.orders || [])
    .filter((order) => order.canFinish && !order.isVideo && order.boxId);
  return readyOrders.map((order) => ({
    kind: "ordinary",
    kindText: "普通居民订单",
    iface: ORDER_FLOWER_IFACES.finishOrder,
    args: { boxId: order.boxId },
    reason: "ordinary-resident-order-ready-non-video",
    boxId: order.boxId,
  }));
}

export function getAutoSubmitCustomerOrderActions(customerStatus, options = {}) {
  const selection = customerStatus?.flowerCurrencySelection;
  if (!selection) return [];
  if (selection.status === "release-disabled" || selection.status === "unknown" || selection.status === "no-orders") {
    return [];
  }
  const standardRejectAllowed = selection.status === "ready";
  const rejectActions = (customerStatus?.orders || [])
    .filter((order) => {
      if (order.status === "waiting-art-sync") return false;
      if (!order.flowerCurrencyRewardKnown) return false;
      const priorityReject = standardRejectAllowed && order.customerOrderPriorityReject === true;
      const standardReject = standardRejectAllowed
        && order.flowerCurrencyDecision === "not-selected-reward";
      return priorityReject || standardReject;
    })
    .map((order) => {
      const priorityReject = standardRejectAllowed && order.customerOrderPriorityReject === true;
      const action = {
        kind: "customer",
        npcId: order.npcId,
        artId: order.artId,
        reason: priorityReject
          ? `customer-order-confirmed-${order.customerOrderPriorityRejectReason}`
          : "customer-order-flower-currency-reward-not-selected",
        reasonText: order.actionText,
        finalizesOrder: true,
        steps: [
          {
            type: "rejectCustomerOrder",
            iface: ORDER_CUSTOMER_IFACES.rejectOrder,
            args: { npcId: order.npcId },
          },
        ],
      };
      if (priorityReject) {
        action.customerOrderPriorityReject = true;
        action.customerOrderPriorityRejectReason = order.customerOrderPriorityRejectReason;
      }
      return action;
    });
  if (selection.status !== "ready") return rejectActions;
  const eligibleNpcIds = new Set(
    Array.isArray(selection.eligibleNpcIds) && selection.eligibleNpcIds.length
      ? selection.eligibleNpcIds.map((npcId) => Number(npcId))
      : [selection.selectedNpcId].filter((npcId) => npcId != null).map((npcId) => Number(npcId)),
  );
  const selectedActions = (customerStatus?.orders || [])
    .filter((order) => (
      eligibleNpcIds.has(Number(order.npcId))
      && order.flowerCurrencyDecision === "selected-reward"
      && order.flowerCurrencyRewardKnown
      && order.canFinish
    ))
    .map((order) => {
      const steps = [];
      if (order.status === "make-art-ready") {
        return {
          kind: "customer",
          npcId: order.npcId,
          artId: order.artId,
          reason: "customer-flowers-ready-make-art",
          finalizesOrder: false,
          steps: [
            {
              type: "makeFlowerArt",
              iface: ORDER_CUSTOMER_IFACES.makeFlowerArt,
              args: {
                vaseId: order.vaseId,
                flowersIds: order.flowerIds,
                num: order.missingArt,
              },
            },
          ],
        };
      }
      steps.push({
        type: "finishCustomerOrder",
        iface: ORDER_CUSTOMER_IFACES.finishOrder,
        args: { npcId: order.npcId },
      });
      return {
        kind: "customer",
        npcId: order.npcId,
        artId: order.artId,
        reason: order.status === "make-art-ready"
          ? "customer-flowers-ready-make-art"
          : "customer-art-stock-ready",
        steps,
      };
    });
  return [...rejectActions, ...selectedActions];
}
