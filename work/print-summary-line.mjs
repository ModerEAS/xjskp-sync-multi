// 周期汇总线：把一轮周期的结果整理成 summary 并委托状态文档线落盘。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（DI-6 批），逻辑零改动。
// 依赖：status-document-store.mjs 的 writeStatusDocuments（单向，无循环）。
// ⚠️ 本模块不含模块级可变状态；但它要调 writeStatusDocuments，所以 state 必须原样透传。
//
// 改名说明：函数体内的局部变量 state（getState 的结果）已改为 gardenSnapshot，避免与 state 形参同名。

import { logStructured } from "./automation-session-ws.mjs";
import { getTrustedGardenNowMs } from "./garden-action-time.mjs";
import {
  getPlantingBlockersFromSummary,
  getPlantingRuleStatus,
} from "./garden-land-plant-line.mjs";
import {
  getDoubleGoldStatus,
  getState,
  getWaterDropStatus,
} from "./garden-resource-status.mjs";
import { getGardenResourceStatus } from "./garden-state.mjs";
import {
  decorateDoubleGoldStatus,
  getNextMatureInSeconds,
  getNextMatureTime,
} from "./status-document-format.mjs";
import { writeStatusDocuments } from "./status-document-store.mjs";
import {
  flowerName,
  formatDateTime,
  formatFlowerLabel,
  loadFlowerNameMap,
} from "./status-format.mjs";
import { decorateWaterDropStatus } from "./water-drop-status.mjs";

export function printSummary(step, cycle, syncValue, extra = {}, state) {
  const { flowerNames: providedFlowerNames, ...summaryExtra } = extra;
  const localNowMs = Date.now();
  const nowMs = getTrustedGardenNowMs(syncValue?.$timeAuthority, localNowMs);
  const gardenSnapshot = getState(syncValue, nowMs);
  const waterDrop = decorateWaterDropStatus(getWaterDropStatus(syncValue, nowMs));
  const doubleGold = decorateDoubleGoldStatus(getDoubleGoldStatus(syncValue, nowMs));
  const resourceItems = getGardenResourceStatus(syncValue);
  const flowerNames = providedFlowerNames || loadFlowerNameMap();
  const plantingRule = getPlantingRuleStatus();
  const plantingBlockers = getPlantingBlockersFromSummary(summaryExtra);
  const decorateCandidate = (item) => item ? {
    ...item,
    flowerName: flowerName(item.flowerId, flowerNames),
    flowerLabel: formatFlowerLabel(item.flowerId, flowerNames),
    cTimeText: formatDateTime(item.cTime),
  } : null;
  const summary = {
    step,
    cycle,
    land: {
      total: gardenSnapshot.land.total,
      emptyCount: gardenSnapshot.land.empty.length,
      growingCount: gardenSnapshot.land.growing.length,
      matureCount: gardenSnapshot.land.mature.length,
      seededCount: gardenSnapshot.land.rows.filter((row) => row.state === 1).length,
      nextMatureTime: formatDateTime(getNextMatureTime(gardenSnapshot.land)),
      nextMatureInSeconds: getNextMatureInSeconds(gardenSnapshot.land),
    },
    recommendation: {
      plantFlower: decorateCandidate(gardenSnapshot.recommendation.plantFlower),
      candidateTop5: gardenSnapshot.recommendation.candidateTop5.map(decorateCandidate),
    },
    plantingRule,
    plantingBlockers,
    plantingBlockerCount: plantingBlockers.length,
    resources: {
      waterDropCount: waterDrop.count,
      waterDrop,
      items: resourceItems,
      doubleGold,
    },
    ...summaryExtra,
  };
  logStructured(summary, {
    step,
    cycle,
    cycleErrorCount: extra.cycleErrors?.length ?? 0,
    land: summary.land,
    recommendation: {
      plantFlower: summary.recommendation.plantFlower ? {
        flowerId: summary.recommendation.plantFlower.flowerId,
        flowerName: summary.recommendation.plantFlower.flowerName,
        flowerLabel: summary.recommendation.plantFlower.flowerLabel,
        count: summary.recommendation.plantFlower.count,
        lvl: summary.recommendation.plantFlower.lvl,
        cTimeText: summary.recommendation.plantFlower.cTimeText,
      } : null,
    },
    waterDropText: waterDrop.displayText,
    waterDropFormulaText: waterDrop.formulaText,
    waterDropNextRestoreText: waterDrop.nextRestoreText,
    waterDropFlowText: extra.waterDropFlow?.flowText ?? null,
    plantingBlockerCount: plantingBlockers.length,
    plantingBlockers,
    waterDecision: extra.waterDecision || null,
    waterRefillBlockedReason: extra.waterRefillBlockedReason || null,
    waterwheelActionCount: extra.waterwheelActionCount ?? 0,
    waterwheelReceivedCount: extra.waterwheelReceivedCount ?? 0,
    waterwheelNormalReceivedCount: extra.waterwheelNormalReceivedCount ?? 0,
    waterwheelVideoBaseReceivedCount: extra.waterwheelVideoBaseReceivedCount ?? 0,
    freeWaterActionCount: extra.freeWaterActionCount ?? 0,
    freeWaterReceivedCount: extra.freeWaterReceivedCount ?? 0,
    doubleGoldRemainingText: doubleGold.remainingText,
    doubleGoldEndTimeText: doubleGold.eTimeText,
    plantedCount: extra.plantedCount ?? 0,
    wateredCount: extra.wateredCount ?? 0,
    harvestedCount: extra.harvestedCount ?? 0,
    specialOrderSubmittedCount: extra.specialOrderSubmittedCount ?? 0,
    ordinaryResidentOrderSubmittedCount: extra.ordinaryResidentOrderSubmittedCount ?? 0,
    palaceOrderSubmittedCount: extra.palaceOrderSubmittedCount ?? 0,
    mainTaskSubmittedCount: extra.mainTaskSubmittedCount ?? 0,
    cyclicStoryActionCount: extra.cyclicStoryActionCount ?? 0,
    cyclicStorySubmittedCount: extra.cyclicStorySubmittedCount ?? 0,
    cyclicStoryFailedCount: extra.cyclicStoryFailedCount ?? 0,
    orderMilestoneReceivedCount: extra.orderMilestoneReceivedCount ?? 0,
    orderMilestoneClaimableCount: extra.orderMilestoneStatus?.claimableCount ?? 0,
    orderMilestoneTodayCount: extra.orderMilestoneStatus?.todayCount ?? null,
    cyclicStoryActions: extra.cyclicStoryActions ?? [],
    cyclicStoryFailedActions: extra.cyclicStoryFailedActions ?? [],
    cyclicNoteActionCount: extra.cyclicNoteActionCount ?? 0,
    cyclicNoteReceivedCount: extra.cyclicNoteReceivedCount ?? 0,
    cyclicNoteFailedCount: extra.cyclicNoteFailedCount ?? 0,
    cyclicNoteActions: extra.cyclicNoteActions ?? [],
    cyclicNoteFailedActions: extra.cyclicNoteFailedActions ?? [],
    customerOrderActionCount: extra.customerOrderActionCount ?? 0,
    flowerRackActionCount: extra.flowerRackActionCount ?? 0,
    flowerRackGoldReceivedCount: extra.flowerRackGoldReceivedCount ?? 0,
    flowerRackMakeActionCount: extra.flowerRackMakeActionCount ?? 0,
    flowerRackMadeCount: extra.flowerRackMadeCount ?? 0,
    flowerRackShelvedCount: extra.flowerRackShelvedCount ?? 0,
    flowerRackFailedCount: extra.flowerRackFailedCount ?? 0,
    pearlActionCount: extra.pearlActionCount ?? 0,
    pearlReceivedCount: extra.pearlReceivedCount ?? 0,
    pearlHireCount: extra.pearlHireCount ?? 0,
    pearlDailyFreeCount: extra.pearlDailyFreeCount ?? 0,
    fmlLandScanned: extra.fmlLandScanned ?? false,
    fmlLandActionCount: extra.fmlLandActionCount ?? 0,
    fmlLandHarvestedCount: extra.fmlLandHarvestedCount ?? 0,
    fmlLandFailedCount: extra.fmlLandFailedCount ?? 0,
    materialShopActionCount: extra.materialShopActionCount ?? 0,
    materialShopBoughtCount: extra.materialShopBoughtCount ?? 0,
    materialShopSpentGold: extra.materialShopSpentGold ?? 0,
    materialShopFailedCount: extra.materialShopFailedCount ?? 0,
    materialShopRefreshCount: extra.materialShopRefreshCount ?? 0,
    materialShopFreeRefreshCount: extra.materialShopFreeRefreshCount ?? 0,
    materialShopPaidRefreshCount: extra.materialShopPaidRefreshCount ?? 0,
    materialShopSpentYuanbao: extra.materialShopSpentYuanbao ?? 0,
    materialShopRefreshFailedCount: extra.materialShopRefreshFailedCount ?? 0,
    materialShopRefreshStopReason: extra.materialShopRefreshStopReason ?? null,
    speedUpFree: extra.speedUpFree ?? false,
    postWaterSpeedUpFree: extra.postWaterSpeedUpFree ?? false,
  });
  writeStatusDocuments(syncValue, {
    step,
    cycle,
    summary,
    flowerNames,
    nowMs: localNowMs,
    ...(Object.hasOwn(summaryExtra, "customerOrderFlowerCurrencyRewardReleaseMask")
      ? {
        customerOrderFlowerCurrencyRewardReleaseMask:
          summaryExtra.customerOrderFlowerCurrencyRewardReleaseMask,
      }
      : {}),
    customerOrderScheduler: summaryExtra.customerOrderScheduler ?? null,
  }, state);
}
