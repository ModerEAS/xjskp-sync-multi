// work/customer-order.mjs — 顾客订单状态汇总（花艺激活/配方/库存/每日生成上限）
// 由 work/order-state.mjs 按功能拆分而来（纯搬迁，逻辑与文案未改）。

import { getBag } from "./garden-state.mjs";
import { formatDateTime, formatFlowerLabel, flowerName } from "./status-format.mjs";
import { customerDoubleGoldGate, getCultivateMap, getUsrCountInfo, itemName, toNumber } from "./order-shared.mjs";
import { CUSTOMER_ORDER_DAILY_COUNT_TYPE, CUSTOMER_ORDER_FLOWER_CURRENCY_REWARD_VALUES, FLOWER_ART_MAKE_LIST_PATHS, FLOWER_CURRENCY_ITEM_ID, ORDER_CUSTOMER_KIND_TEXT } from "./order-constants.mjs";
import { safeLoadFlowerArtConfig, safeLoadItemNameMap, safeLoadOrderCustomerNpcConfig } from "./order-config.mjs";
import { applyFlowerCurrencySelection, getCustomerOrderFlowerCurrencyReward } from "./customer-order-reward.mjs";
import { assessFlowerRackVaseAvailability, resolveFlowerRackVaseOwnership } from "./flower-rack-target-art-cycle.mjs";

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
  // 用户 2027-01-01 明确给定当前有效顾客单日上限 352（高于静态基础值 350）。
  // 仅接受显式正整数覆盖；未设/非法时继续读官方静态配置，不能把未知或0当上限。
  const overriddenDailyLimit = toNumber(process.env.CUSTOMER_ORDER_DAILY_LIMIT, null);
  const dailyLimit = Number.isInteger(overriddenDailyLimit) && overriddenDailyLimit > 0
    ? overriddenDailyLimit
    : toNumber(config.npcMaxDay, null);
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

function getCustomerOrderMap(sync) {
  return sync?.orderCustomerTot?.orderCustomer?.orderMap || sync?.orderCustomer?.orderMap || {};
}

// 花瓶拥有判定复用花架口径（2026-12-21 用户批准）：花瓶是永久解锁、不消耗，看 vaseTot.vaseMap，不看背包 bag[vaseId]。
// 显式 ownership 参数优先于同步数据；同步数据缺 vaseTot.vaseMap 时由花架 helper fail-closed。
function resolveCustomerOrderVaseOwnership(sync, options = {}) {
  for (const key of ["vaseOwnership", "ownedVaseIds", "vaseTot", "vaseMap"]) {
    if (Object.hasOwn(options, key)) return resolveFlowerRackVaseOwnership({ [key]: options[key] });
  }
  return resolveFlowerRackVaseOwnership({ sync });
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

function normalizeCustomerOrder(entry, npcId, options = {}) {
  const nameMap = options.nameMap || {};
  const bag = options.bag || {};
  const gate = options.doubleGoldGate || {};
  const cultivateMap = options.cultivateMap || {};
  const flowerArtConfig = options.flowerArtConfig || {};
  const flowerArtActivation = options.flowerArtActivation || { known: false, activeArtIds: new Set(), sourcePath: null };
  const bagSnapshotKnown = options.bagSnapshotKnown === true;
  const vaseOwnership = options.vaseOwnership || null;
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
  const vaseAvailability = hasRecipe
    ? assessFlowerRackVaseAvailability(artConfig.vaseId, vaseOwnership ?? { known: false, ownedVaseIds: new Set() })
    : null;
  const vaseOwnershipKnown = vaseAvailability ? vaseAvailability.known === true : null;
  const vaseOwned = vaseAvailability ? vaseAvailability.owned === true : null;
  // 花瓶永久拥有 1 个即可，不按缺件数重复需要；未知拥有状态按未拥有 fail-closed。
  const needVase = hasRecipe && missingArt > 0 ? 1 : 0;
  const haveVase = hasRecipe ? (vaseOwned ? 1 : 0) : null;
  const missingVase = hasRecipe ? Math.max(0, needVase - haveVase) : null;
  const hasEnoughFlowers = missingArt === 0 || (hasRecipe && flowerRequirements.every((item) => item.enough));
  const hasEnoughVase = missingArt === 0 || (hasRecipe && vaseOwnershipKnown === true && vaseOwned === true);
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
  } else if (hasEnoughArt && gate.ready === true) {
    status = "ready";
    statusText = "可提交";
    actionText = "会提交";
    canFinish = true;
  } else if (hasEnoughArt) {
    // r128：有花艺库存可以完成，但双倍金币未生效或余量不足时不提交（只等，不丢单）。
    // 制作花艺（make-art-ready）不走此分支，等待期间仍允许制作。
    status = "waiting-double-gold";
    statusText = "等待双倍金币";
    actionText = `跳过：${gate.reasonText || "等待双倍金币"}`;
    canFinish = false;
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
    vaseOwned,
    vaseOwnershipKnown,
    vaseOwnershipSource: hasRecipe ? (vaseOwnership?.source ?? null) : null,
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
  const vaseOwnership = resolveCustomerOrderVaseOwnership(sync, options);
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
      vaseOwnership,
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
    waitingDoubleGoldCount: orders.filter((order) => order.status === "waiting-double-gold").length,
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
