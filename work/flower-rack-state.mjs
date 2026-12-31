import { getDoubleGoldStatus } from "./garden-state.mjs";
import { formatDateTime, formatDuration } from "./status-format.mjs";

import {
  FLOWER_RACK_DOUBLE_GOLD_MIN_REMAINING_MS,
  FLOWER_RACK_IFACES,
  FLOWER_RACK_SELL_SECONDS_PER_ITEM,
} from "./flower-rack-constants.mjs";
import {
  getFlowerRackGoldAddRate,
  getFlowerRackMap,
  isAdCardActive,
  isEmptyRack,
  safeLoadFlowerLevelConfig,
  toNumber,
  toTimeMs,
} from "./flower-rack-helpers.mjs";
import { getTargetArt } from "./flower-rack-art-config.mjs";

export {
  FLOWER_RACK_ALLOWED_TARGET_ART_IDS,
  FLOWER_RACK_ART_PRESETS,
  FLOWER_RACK_DOUBLE_GOLD_MIN_REMAINING_MS,
  FLOWER_RACK_GOLD_ITEM_ID,
  FLOWER_RACK_GROUP_SIZE,
  FLOWER_RACK_IFACES,
  FLOWER_RACK_RECOMMENDATION_LIMIT,
  FLOWER_RACK_REQUIRED_ART_COUNT,
  FLOWER_RACK_SELL_SECONDS_PER_ITEM,
  FLOWER_RACK_TARGET_GROUPS,
  TARGET_FLOWER_RACK_ART_ID,
  TARGET_FLOWER_RACK_ART_NAME,
} from "./flower-rack-constants.mjs";
export {
  isAllowedFlowerRackTargetArtId,
  normalizeFlowerRackTargetArtId,
} from "./flower-rack-helpers.mjs";
export {
  attachFlowerRackRecommendations,
  calculateFlowerRackArtGold,
  summarizeFlowerRackRecommendations,
} from "./flower-rack-art-config.mjs";

// 花架状态汇总：行快照与整轮动作计划。
export function summarizeFlowerRackRows(sync, options = {}) {
  const nowMs = options.nowMs ?? Date.now();
  const sellSecondsPerItem = toNumber(options.sellSecondsPerItem, FLOWER_RACK_SELL_SECONDS_PER_ITEM);
  const rackMap = getFlowerRackMap(sync);

  return Object.entries(rackMap)
    .map(([rackIdKey, rack]) => {
      const rackId = toNumber(rack?.rackId ?? rackIdKey, null);
      const artId = toNumber(rack?.iid ?? rack?.itemId, 0);
      const num = toNumber(rack?.num, 0);
      const sellStartMs = toTimeMs(rack?.sellStartTime);
      const sellDurationMs = Math.max(0, num * sellSecondsPerItem * 1000);
      const elapsedMs = sellStartMs ? Math.max(0, nowMs - sellStartMs) : 0;
      const remainingMs = sellStartMs ? Math.max(0, sellDurationMs - elapsedMs) : null;
      const empty = isEmptyRack(rack);
      const collectable = !empty && remainingMs === 0;
      const selling = !empty && !collectable;
      const state = empty ? "empty" : collectable ? "collectable" : "selling";
      const statusText = empty ? "空位" : collectable ? "金币可收" : "售卖中";

      return {
        rackId,
        artId: artId || null,
        num,
        sellStartTime: rack?.sellStartTime || null,
        sellStartTimeText: formatDateTime(rack?.sellStartTime),
        sellDurationMs,
        elapsedMs,
        remainingMs,
        remainingText: empty ? "-" : formatDuration(remainingMs),
        empty,
        selling,
        collectable,
        state,
        statusText,
      };
    })
    .filter((row) => row.rackId != null)
    .sort((a, b) => a.rackId - b.rackId);
}

export function summarizeFlowerRackStatus(sync, options = {}) {
  const nowMs = options.nowMs ?? Date.now();
  const doubleGold = options.doubleGold || getDoubleGoldStatus(sync, nowMs);
  const minRemainingMs = toNumber(options.doubleGoldMinRemainingMs, FLOWER_RACK_DOUBLE_GOLD_MIN_REMAINING_MS);
  const doubleGoldReady = Boolean(doubleGold.active && doubleGold.remainingMs > minRemainingMs);
  const doubleGoldGate = {
    active: Boolean(doubleGold.active),
    ready: doubleGoldReady,
    remainingMs: doubleGold.remainingMs ?? 0,
    remainingText: doubleGold.active ? formatDuration(doubleGold.remainingMs ?? 0) : "未开启",
    eTime: doubleGold.eTime ?? null,
    eTimeText: formatDateTime(doubleGold.eTime),
    minRemainingMs,
    reasonText: doubleGoldReady
      ? "双倍金币剩余大于1分钟"
      : !doubleGold.active
        ? "双倍金币未开启"
        : "双倍金币剩余不足1分钟",
  };
  const rackRows = summarizeFlowerRackRows(sync, options);
  const collectableRows = rackRows.filter((row) => row.collectable);
  // r128：双倍金币未生效或余量不足时，到期花架不能收；也不能把它当空位安排上架。
  // 只有「本来为空」的架子还能继续准备（制作/上架不产生金币结算）。
  const emptyOrCollectedRows = rackRows.filter((row) => row.empty || (doubleGoldReady && row.collectable));
  const targetArt = getTargetArt(sync, options);
  const groupSize = targetArt.groupSize;
  const targetGroups = targetArt.targetGroups;
  const requiredArtCount = targetArt.need;
  const targetText = targetArt.enabled
    ? `${targetArt.name}(${targetArt.artId})`
    : targetArt.name;

  // r128：用户明确要求花艺（花架）也只在双倍金币有效且余量足够时结算，双倍不再只影响展示金额。
  //
  // 【事实 1·结算口径】客户端 getGldAdd()（game.js @8291286）= isAdCard() || videoDoubleCtrl.isExist()。
  //   花架行只有 iid/num/sellStartTime，没有任何「已存金额」字段 ⇒ 金币是 recvSellMoney 那一刻按当时倍率结算。
  //   ⇒ 双倍未生效/余量不足时收会按 1 倍（或免广告卡 2 倍），本轮按用户要求双倍金币未 ready 一律不收。
  //   注：免广告卡也能让 getFlowerRackGoldAddRate 为 2 倍，但用户点名的是双倍金币 buff；闸门只看 getDoubleGoldStatus。
  //
  // 【事实 2·售卖是定额售罄，不是等买家】客户端唯一上架入口 _fillSellData（game.js @2054153）只把
  //   getRackState()==0 的花架放进 sellMap；getRackState 是纯本地时间推算：elapsed >= num × $sellTime
  //   才是 2=已售待收，否则 1=售卖中；不接受玩家购买事件，也不存在卖不掉状态。上架不产生金币结算，只是准备。
  //
  // 【事实 3·一批 48 分钟】c_flowerRack: $sellNum=12、$sellTime=240、$lockTime=240 ⇒ 一批 = 48min。
  //   （历史实测见 2026-12-23 resource-maximization 文档与旧日志；旧实现为不挂起 48 分钟/批产能而「能收就立刻收」，
  //   该机会成本策略现已按用户新的双倍金币要求让位于等待有效窗口。）
  //
  // 【准备动作】制作只消耗花材/花瓶，上架不花货币也不结算金币；等待期间只要存在真正空位，两者继续生成。
  //   被门拦住的 collectable 花架仍装着待收金币，不能进入 sellPlanRows/emptyOrCollectedRows。
  //
  // 【顺序保证】share(11) 由 dryrun 每轮开头 claim（claimConfiguredVideoShares 早于 autoHandleFlowerRack）
  //   ⇒ 同一轮计划看到的是已更新的 videoDouble；若仍不 ready，本轮不生成收取动作。
  const collectGoldAddRate = getFlowerRackGoldAddRate(sync, safeLoadFlowerLevelConfig(options), options);
  const collectGoldMultiplier = 1 + Math.max(0, collectGoldAddRate);
  const adCardActive = isAdCardActive(sync, nowMs);
  const collectRateNote = doubleGoldReady
    ? `（${adCardActive ? "免广告卡" : "双倍金币"}生效中，收取按 ${collectGoldMultiplier} 倍结算）`
    : `（${doubleGoldGate.reasonText}，等待双倍金币，到期花架暂不收取）`;
  let sellPlanRows = [];
  let reasonText = "";
  if (!targetArt.enabled) {
    reasonText = collectableRows.length
      ? (doubleGoldReady
        ? "当前账号未设置上架花艺，只收取到期花架金币"
        : "当前账号未设置上架花艺，等待双倍金币再收取到期花架金币")
      : "当前账号未设置上架花艺，不自动制作或上架花艺";
  } else if (!emptyOrCollectedRows.length) {
    reasonText = !doubleGoldReady && collectableRows.length
      ? `等待双倍金币：${collectableRows.length}个到期花架暂不收取，没有可上架空位`
      : "没有空花架或到期金币可收";
  } else {
    // 【B7】按整组推进：库存+可制作凑满的整组一律上架（再受空花架数量限制），凑不满一组的余数不动。
    const maxGroupsByStock = Math.floor(targetArt.availableAfterMake / groupSize);
    const sellCount = Math.min(targetGroups, maxGroupsByStock, emptyOrCollectedRows.length);
    sellPlanRows = emptyOrCollectedRows.slice(0, sellCount);
    if (sellPlanRows.length) {
      const makeText = targetArt.makeNeededCount > 0
        ? `，先制作${targetArt.makeNeededCount}件`
        : "";
      const shortfallText = targetArt.availableAfterMake < requiredArtCount
        ? `（目标${requiredArtCount}件：库存${targetArt.have}件+可制作${targetArt.craftableCount}件，本轮先上架能凑满的整组）`
        : "";
      reasonText = `计划上架${targetText} ${sellPlanRows.length}组，每组${groupSize}个${makeText}${shortfallText}`;
    } else if (!targetArt.recipe.exists) {
      reasonText = `${targetText}缺少制作配方且库存凑不满一组（库存${targetArt.have}/${groupSize}），只收花架金币，不重新上架`;
    } else {
      reasonText = `${targetText}库存+可制作凑不满一组：库存${targetArt.have}，可制作${targetArt.craftableCount}，每组${groupSize}个，只收花架金币，不重新上架`;
    }
  }
  if (targetArt.targetArtSource === "auto" && targetArt.autoSelectReason) {
    // 状态页要能一眼看出「这是自动选的、因为什么」，而不是用户手动选的。
    reasonText += `（自动选择上架花艺：${targetArt.autoSelectReason}）`;
  }
  reasonText += collectRateNote;

  // r128：先过全局双倍门——仅当 doubleGoldGate.ready（有效且剩余 > 既有 60s 余量）才生成收取；
  // 未生效/将到期时一条 recvSellMoney 都不生成，避免 1 倍或临界点结算（这里的统一拦住是有意的）。
  // 门 ready 后按花架逐件生成独立动作：一件不可收或一次收取失败只影响它自己，不连累其它花架。
  const collectActions = doubleGoldReady
    ? collectableRows.map((row) => ({
      type: "recvSellMoney",
      iface: FLOWER_RACK_IFACES.recvSellMoney,
      args: { rackId: row.rackId },
      rackId: row.rackId,
      goldMultiplier: collectGoldMultiplier,
      outcomeText: `收取花架${row.rackId}金币（${collectGoldMultiplier} 倍）`,
    }))
    : [];
  const blockedCollectableCount = collectableRows.length - collectActions.length;
  // 制作/上架不产生金币结算，不受双倍门直接阻塞；只有真正可用的空位（empty 或本可收且已 ready）
  // 才进入 sellPlanRows。等待期间实际空位仍可制作/上架，被拦的 collectable 不再进 sellMap。
  const makeActions = targetArt.enabled && sellPlanRows.length && targetArt.makeNeededCount > 0
    ? [{
      type: "makeFlowerArt",
      iface: FLOWER_RACK_IFACES.makeFlowerArt,
      args: {
        vaseId: targetArt.vaseId,
        flowersIds: targetArt.flowerIds,
        num: targetArt.makeNeededCount,
      },
      artId: targetArt.artId,
      artName: targetArt.name,
      num: targetArt.makeNeededCount,
      outcomeText: `制作${targetText} x${targetArt.makeNeededCount}`,
    }]
    : [];
  const sellActions = targetArt.enabled && sellPlanRows.length
    ? (() => {
      // 一键上架：用 gs.flowerRack.sellOneKey 一次把所有空位/可收槽位上架，
      // 所有槽位同时开始售卖（结束时间一致），且不因个别槽位仍在售卖而降组。
      // sellMap 值为官方格式 [iid, count]（见 game.js _fillSellData: a[y]=[l.iid,v]）。
      const sellMap = {};
      for (const row of sellPlanRows) {
        sellMap[row.rackId] = [targetArt.artId, groupSize];
      }
      return [{
        type: "sell",
        iface: FLOWER_RACK_IFACES.sellOneKey,
        args: { sellMap },
        rackId: null,
        artId: targetArt.artId,
        artName: targetArt.name,
        num: sellPlanRows.length * groupSize,
        outcomeText: `一键上架${targetArt.name}(${targetArt.artId}) x${sellPlanRows.length * groupSize} 到 ${sellPlanRows.length} 个花架`,
      }];
    })()
    : [];
  const actions = [...collectActions, ...makeActions, ...sellActions];

  return {
    exists: rackRows.length > 0,
    rows: rackRows,
    doubleGoldGate,
    // 本次收取的到手倍率（客户端 getGldAdd()+1：免广告卡或双倍金币 buff ⇒ 2 倍，否则 1 倍）
    collectGoldMultiplier,
    collectGoldAddRate,
    targetArt,
    recommendedArts: Array.isArray(options.recommendedArts)
      ? options.recommendedArts
      : Array.isArray(sync?.$flowerRackRecommendations)
        ? sync.$flowerRackRecommendations
        : [],
    collectableCount: collectableRows.length,
    blockedCollectableCount,
    emptyCount: rackRows.filter((row) => row.empty).length,
    sellingCount: rackRows.filter((row) => row.selling).length,
    sellPlanCount: sellPlanRows.length,
    actionCount: actions.length,
    receivedCount: collectActions.length,
    makeActionCount: makeActions.length,
    madeCount: makeActions.reduce((sum, action) => sum + toNumber(action.num), 0),
    shelvedCount: sellPlanRows.length,
    reasonText,
    actions,
  };
}
