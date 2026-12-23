// work/order-milestone.mjs — 居民订单里程碑（c_orderRwd）状态与领取动作
// 由 work/order-state.mjs 按功能拆分而来；2026-12-21 修正计数读取：
// 客户端 getOrderTdyNum(1/7/8) 实际读 cntMap[105/109/116]（109/116 减 1 后下限 0），
// 不是 cntMap[1/7/8]；详见 docs/specs/2026-12-21-order-milestone-count/plan.md。

import { getOfficialOrderBoardCountInfo, toNumber } from "./order-shared.mjs";
import { ORDER_FLOWER_IFACES, ORDER_MILESTONE_COUNT_SOURCES, ORDER_MILESTONE_COUNT_TYPES } from "./order-constants.mjs";
import { loadOrderMilestoneConfig } from "./order-config.mjs";

function parseServerResetMs(value) {
  if (value == null || value === "") return 0;
  const ms = typeof value === "number" ? value : Date.parse(value);
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

function formatLocalDayKey(ms) {
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return null;
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * 服务端日键：取订单计数记录 rTime（服务端下发的今日重置时间）的本地日历日，
 * 且必须与当前判定「今日」的 nowMs 同一本地日；拿不到就返回 null（调用方不得用旧日缓存否定今天）。
 */
export function resolveOrderMilestoneServerDayKey(sync, nowMs = Date.now()) {
  const cntMap = sync?.$usrTot?.cntMap ?? sync?.usrTot?.cntMap ?? null;
  if (!cntMap || typeof cntMap !== "object" || Array.isArray(cntMap)) return null;
  const now = new Date(Number(nowMs));
  if (Number.isNaN(now.getTime())) return null;
  for (const countType of ORDER_MILESTONE_COUNT_TYPES) {
    const info = cntMap[countType] ?? cntMap[String(countType)];
    if (!info || typeof info !== "object" || Array.isArray(info)) continue;
    const rTimeMs = parseServerResetMs(info.rTime);
    if (!rTimeMs) continue;
    const reset = new Date(rTimeMs);
    const sameLocalDay = reset.getFullYear() === now.getFullYear()
      && reset.getMonth() === now.getMonth()
      && reset.getDate() === now.getDate();
    if (sameLocalDay) return formatLocalDayKey(rTimeMs);
  }
  return null;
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

  // 与订单板同一个读取函数：记录缺失/过期为 0（客户端 getTdyCount 语义），格式无效为未知。
  // 官方口径：105（普通）+ max(109 - 1, 0)（丝绸）+ max(116 - 1, 0)（建材）。
  const counts = ORDER_MILESTONE_COUNT_SOURCES.map((source) => {
    const info = getOfficialOrderBoardCountInfo(sync, source.countType, nowMs);
    const countedTdyCnt = info.countKnown === true && info.tdyCnt != null
      ? Math.max(0, info.tdyCnt - source.subtract)
      : null;
    return {
      ...info,
      orderType: source.orderType,
      kind: source.kind,
      subtract: source.subtract,
      countedTdyCnt,
    };
  });
  const rawCntMap = sync?.$usrTot?.cntMap ?? sync?.usrTot?.cntMap ?? null;
  const cntMapHasEntries = Boolean(rawCntMap)
    && typeof rawCntMap === "object"
    && !Array.isArray(rawCntMap)
    && Object.keys(rawCntMap).length > 0;
  // missingCountTypes 仅作诊断：记录缺失按客户端 getTdyCount 返回 0，不能因此永久判未知
  // （测试号 2026-12-21 实况：109/116 当天没做丝绸/建材单，服务端就不下发这两条记录）。
  const missingCountTypes = counts
    .filter((info) => info.exists !== true)
    .map((info) => info.type);
  const unknownRecordTypes = counts
    .filter((info) => info.countKnown !== true || info.countedTdyCnt == null)
    .map((info) => info.type);
  const allCountsKnown = unknownRecordTypes.length === 0;
  const computedTodayCount = allCountsKnown
    ? counts.reduce((sum, info) => sum + info.countedTdyCnt, 0)
    : null;
  // 空 cntMap（{}）更像"尚未同步"，不能当成"今天 0 单"；
  // 非空 cntMap 下缺失的 105/109/116 记录按 0 计（与客户端一致）。
  const todayCountKnown = cntMapHasEntries && allCountsKnown;
  const todayCount = todayCountKnown ? computedTodayCount : null;
  // 诊断语义：导致 todayCount 未知的类型。cntMap 未同步/为空时三类都算未知；
  // cntMap 非空时只有记录格式无效的类型算未知（缺失记录按 0 计）。
  const unknownCountTypes = cntMapHasEntries
    ? unknownRecordTypes
    : counts.map((info) => info.type);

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
  const boardCountForDiagnostics = computedTodayCount;
  const serverDayKey = resolveOrderMilestoneServerDayKey(sync, nowMs);
  const known = Boolean(config.known && recvIdsKnown && todayCountKnown);
  const reasonText = !config.known
    ? "里程碑配置缺失（c_orderRwd.$targetNum），暂不领取"
    : !recvIdsKnown
      ? "里程碑领取记录缺失（orderFlower.recvIds），暂不领取"
      : !todayCountKnown
        ? `居民订单计数不可用（cntMap[${ORDER_MILESTONE_COUNT_TYPES.join("/")}] 未同步或记录无效），暂不领取`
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
    unknownCountTypes,
    reasonText,
    boardCountForDiagnostics,
    // 服务端重置日键（cntMap.rTime 的日历日）；null=不可判定，不得用旧日缓存拦截。
    serverDayKey,
    countsByType: counts.map((info) => ({
      type: info.type,
      orderType: info.orderType,
      kind: info.kind,
      rawTdyCnt: info.rawTdyCnt,
      tdyCnt: info.countedTdyCnt,
      subtract: info.subtract,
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
