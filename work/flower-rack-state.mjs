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
  const emptyOrCollectedRows = rackRows.filter((row) => row.empty || row.collectable);
  const targetArt = getTargetArt(sync, options);
  const groupSize = targetArt.groupSize;
  const targetGroups = targetArt.targetGroups;
  const requiredArtCount = targetArt.need;
  const targetText = targetArt.enabled
    ? `${targetArt.name}(${targetArt.artId})`
    : targetArt.name;

  // 「2 倍优先」——双倍金币只决定「金币到手多少」，不是「该不该收/该不该上架」的开关。
  //
  // 【事实 1·结算口径】客户端 getGldAdd()（game.js @8291286）= isAdCard() || videoDoubleCtrl.isExist()。
  //   花架行只有 iid/num/sellStartTime，没有任何「已存金额」字段 ⇒ 金币是「收」的那一刻才按当时倍率结算。
  //   ⇒ 双倍窗口内收 = 自动 2 倍；窗口外收 = 1 倍；晚点收也不会更多（金额只跟收取时刻的倍率有关）。
  //
  // 【事实 2·售卖是定额售罄，不是等买家】客户端唯一上架入口 _fillSellData（game.js @2054153）只把
  //   getRackState()==0 的花架放进 sellMap；getRackState 是纯本地时间推算：elapsed >= num × $sellTime
  //   才是 2=已售待收，否则 1=售卖中；它不接受任何「玩家购买」事件，也不存在「卖不掉」状态。
  //
  // 【事实 3·一批 48 分钟】c_flowerRack: $sellNum=12（每格单次最多 12 件）、$sellTime=240（每件 240s）、
  //   $lockTime=240（仅限制 cancelSell，不影响收款）⇒ 一批 = 12×240s = 48min。
  //   实测：runtime/status/2088452519744405 快照里 elapsed+remaining 恒等于 2880000ms；
  //   runtime/logs 里 20261203-231907 上架 → 20261204-001500 全部 collectable（57min，含轮询开销）；
  //   全量日志 recvSellMoney 成功 26 / 失败 0，sellOneKey 成功 5 / 失败 0。
  //
  // 【推论·为什么不「挂着等双倍」】待收金币的格子（state==2）不会进上架池 ⇒ 金币躺在格子上期间该格
  //   无法开始下一批，等于把 48 分钟/批的产能挂起（机会成本，不是金币会消失）。因此能收就立刻收；
  //   双倍窗口在时（share 11 或免广告卡）收，自然拿 2 倍。
  //
  // 【顺序保证】share(11) 由 dryrun 每轮开头 claim（inspect-garden-dryrun.mjs runGardenCycle：
  //   claimConfiguredVideoShares 早于 autoHandleFlowerRack）⇒ 同一轮收取时窗口已在，仍是 2 倍。
  const collectGoldAddRate = getFlowerRackGoldAddRate(sync, safeLoadFlowerLevelConfig(options), options);
  const collectGoldMultiplier = 1 + Math.max(0, collectGoldAddRate);
  const adCardActive = isAdCardActive(sync, nowMs);
  const collectRateNote = collectGoldMultiplier > 1
    ? `（${adCardActive ? "免广告卡" : "双倍金币"}生效中，收取按 ${collectGoldMultiplier} 倍结算）`
    : `（${doubleGoldGate.reasonText}，按 1 倍收取）`;
  let sellPlanRows = [];
  let reasonText = "";
  if (!targetArt.enabled) {
    reasonText = collectableRows.length
      ? "当前账号未设置上架花艺，只收取到期花架金币"
      : "当前账号未设置上架花艺，不自动制作或上架花艺";
  } else if (!emptyOrCollectedRows.length) {
    reasonText = "没有空花架或到期金币可收";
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

  // 收取花架金币：逐件判定，每个到期花架各自一条动作。
  // 这里不做任何「整批放行/整批放弃」聚合（旧写法 collectActions = doubleGoldReady ? rows.map(...) : []
  // 就是审计里的「全有全无放大器」）：一件不可收或一件收取失败只影响它自己，不连累其它花架。
  const collectActions = collectableRows.map((row) => ({
    type: "recvSellMoney",
    iface: FLOWER_RACK_IFACES.recvSellMoney,
    args: { rackId: row.rackId },
    rackId: row.rackId,
    goldMultiplier: collectGoldMultiplier,
    outcomeText: `收取花架${row.rackId}金币（${collectGoldMultiplier} 倍）`,
  }));
  // 制作/上架同样不阻塞在双倍金币上：制作只消耗花材/花瓶，上架不花任何货币，
  // 只是让花艺开始 240s/件 售卖；等双倍窗口 = 等一个默认不会自己出现的 buff，
  // 收益从「当前倍率 × 62784 金币/轮」变成 0（审计 B5/A6）。双倍窗口真出现时，
  // 收取仍按当时的倍率结算，不会因为提前上架而少拿。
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
