// work/order-milestone.mjs — 居民订单里程碑（c_orderRwd）状态与领取动作
// 由 work/order-state.mjs 按功能拆分而来（纯搬迁，逻辑与文案未改）。

import { getOfficialOrderBoardCountInfo, getUsrCountInfo, toNumber } from "./order-shared.mjs";
import { ORDER_FLOWER_IFACES, ORDER_MILESTONE_COUNT_TYPES, RESIDENT_BOARD_COUNT_TYPE, SPECIAL_ORDER_COUNT_TYPES } from "./order-constants.mjs";
import { loadOrderMilestoneConfig } from "./order-config.mjs";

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
