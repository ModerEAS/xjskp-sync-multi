// work/resident-board.mjs — 居民订单板计数（右下角弹窗/经营状况）与每日居民订单目标
// 由 work/order-state.mjs 按功能拆分而来（纯搬迁，逻辑与文案未改）。

import { getDoubleGoldStatus } from "./garden-state.mjs";
import { formatDuration } from "./status-format.mjs";
import { getOfficialOrderBoardCountInfo, getTodayStatistics, toNumber } from "./order-shared.mjs";
import { ORDINARY_ORDER_STAT_FIELD, RESIDENT_BOARD_COUNT_TYPE, RESIDENT_BOARD_SPECIAL_ORDER_STOP_COUNTS, RESIDENT_ORDER_DAILY_TARGET_DEFAULT, SPECIAL_ORDER_COUNT_TYPES, SPECIAL_ORDER_STAT_FIELDS, TEAM_ORDER_DOUBLE_GOLD_MIN_REMAINING_MS } from "./order-constants.mjs";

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
