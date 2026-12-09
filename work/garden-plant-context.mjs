import { getPlantWaterRefillThreshold, PLANT_FILL_SELECTION_RULE_TEXT, isImmediateFillPlantingEnabled, planImmediatePlantFill } from "./garden-plant-fill.mjs";
import { PLANT_LAND_GROUP_SIZE, plantingBlockerReasonText, getFirstSeededLandGroup, getPlantLandGroupCandidates, getPlantLandGroupWindowDecision } from "./garden-plant-land-group.mjs";
export { getPlantWaterRefillThreshold, PLANT_FILL_EMPTY_IMMEDIATE_DEFAULT, PLANT_FILL_SELECTION_RULE_TEXT, isImmediateFillPlantingEnabled, getPlantSeedCandidatesByInventory, planImmediatePlantFill } from "./garden-plant-fill.mjs";
export { PLANT_LAND_GROUP_SIZE, PLANT_LAND_GROUP_BASE_ID, PLANT_LAND_GROUP_WINDOW_MS, PLANT_LAND_GROUP_WINDOW_SECONDS, PLANT_LAND_GROUP_WINDOW_BLOCK_REASONS, plantingBlockerReasonText, getPlantLandGroup, chooseExistingGroupFlowerId, nonEmptyGroupFlowerIds, getSortedPlantLandGroups, getPlantLandGroupSortIndex, resolvePlantLandGroupFlower, getPlantGroupEmptyLandIds, getSeededLandGroup, getFirstSeededLandGroup, getPlantLandGroupCandidates, getFlowerMaturityMs, groupNextTimeStats, getPlantLandGroupWindowDecision } from "./garden-plant-land-group.mjs";

// 花园种植上下文：把同步包折算成「这轮该不该种 / 该浇哪一组 / 缺多少水」的决策对象。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（P1 底座拆分第 4 步），逻辑零改动。
// 为什么单独成模块（而不是塞进 garden-resource-status）：
//   getPlantWaterRefillContext 既依赖资源状态（水滴/双倍金币）又依赖种植域配置（土地组/补种计划）；
//   塞进 resource-status 会让「资源层」反向依赖「种植业务概念」，且 P2 的 6 个业务域会从种植域反向 import 成环。
//   独立成文件后依赖方向是单向的：plant-context → resource-status → garden-state。
// 依赖：./garden-resource-status.mjs、./garden-item-utils.mjs。

import {
  getState,
  getWaterDropAuthority,
  getWaterDropStatus,
  isActionableWaterDropAuthority,
} from "./garden-resource-status.mjs";

export function getPlantWaterRefillContext(syncValue) {
  const threshold = getPlantWaterRefillThreshold();
  const waterDrop = getWaterDropStatus(syncValue);
  const authority = getWaterDropAuthority(syncValue);
  const waterDropActionable = isActionableWaterDropAuthority(authority);
  const state = getState(syncValue);
  const waterDropCount = waterDrop.count;
  const serverWaterDropCount = waterDropActionable ? authority.serverWaterDropCount : null;
  const decisionWaterDropCount = serverWaterDropCount ?? waterDropCount;
  const waterDropTrust = waterDropActionable
    ? "authoritative"
    : authority.trust === "unknown"
      ? "unknown"
      : "partial";
  const seededBacklogCount = state.land.rows.filter((row) => row.state === 1).length;
  const emptyLandCount = state.recommendation.emptyLandIds.length;

  const base = {
    threshold,
    waterDropCount,
    decisionWaterDropCount,
    waterDropText: `${waterDrop.count}/${waterDrop.displayLimit}`,
    waterDropLow: decisionWaterDropCount < threshold,
    waterDropTrust,
    waterDropAuthoritative: waterDropActionable,
    waterDropActionable,
    serverWaterDropCount,
    serverWaterDropReason: authority.serverWaterDropReason,
    serverWaterDropSourcePath: authority.sourcePath,
    waterDropAuthorityTrust: authority.trust,
    waterDropAuthorityLabel: authority.label,
    seededBacklogCount,
    emptyLandCount,
    needsPlanting: false,
  };

  if (seededBacklogCount) {
    const seededGroup = getFirstSeededLandGroup(syncValue);
    const seededThreshold = Math.max(1, Number(seededGroup?.requiredWaterCount) || seededBacklogCount);
    const waterKnown = waterDropActionable;
    const seededDecisionWaterDropCount = waterKnown ? Number(serverWaterDropCount) : waterDropCount;
    const waterEnough = waterKnown && seededDecisionWaterDropCount >= seededThreshold;
    return {
      ...base,
      threshold: seededThreshold,
      decisionWaterDropCount: seededDecisionWaterDropCount,
      waterDropLow: seededDecisionWaterDropCount < seededThreshold,
      needsPlanting: true,
      needsWater: !waterEnough,
      refillTarget: "seeded-land-group",
      reason: !waterKnown ? "waiting-authoritative-water-drop" : waterEnough ? "seeded-water-enough" : "seeded-water-refill-needed",
      reasonText: waterEnough
        ? `已种未浇土地组水滴足够，先浇完整组 ${seededDecisionWaterDropCount} >= ${seededThreshold}`
        : `已种未浇土地组需要补水，当前权威水滴 ${seededDecisionWaterDropCount} < ${seededThreshold}`,
      groupKey: seededGroup?.groupKey ?? null,
      groupIndex: seededGroup?.groupIndex ?? null,
      groupStartId: seededGroup?.groupStartId ?? null,
      groupEndId: seededGroup?.groupEndId ?? null,
      actualGroupSize: seededGroup?.actualGroupSize ?? seededBacklogCount,
      maxGroupSize: PLANT_LAND_GROUP_SIZE,
      requiredWaterCount: seededThreshold,
      seededLandIds: seededGroup?.seededLandIds || [],
      seededLandCount: seededGroup?.seededLandIds?.length ?? seededBacklogCount,
    };
  }

  if (seededBacklogCount) {
    return {
      ...base,
      reason: "seeded-backlog-before-plant",
      reasonText: "存在已种未浇水土地，先处理已种土地，不领取补水",
    };
  }

  if (!emptyLandCount) {
    return {
      ...base,
      reason: "no-empty-land",
      reasonText: "当前没有空地需要种植",
    };
  }

  if (isImmediateFillPlantingEnabled()) {
    const immediatePlan = planImmediatePlantFill(syncValue, {
      emptyLandIds: state.recommendation.emptyLandIds,
      forcedFlowerId: Number(process.env.FLOWER_ID) || 0,
    });
    const immediateRequiredWaterCount = 1;
    return {
      ...base,
      needsPlanting: true,
      fillEmptyImmediately: true,
      reason: !waterDropActionable
        ? "waiting-authoritative-water-drop"
        : decisionWaterDropCount < immediateRequiredWaterCount
          ? "plant-water-refill-needed"
          : "plant-water-enough",
      reasonText: !waterDropActionable
        ? "waiting authoritative water drop before planting"
        : decisionWaterDropCount < immediateRequiredWaterCount
          ? `plant fill needs water: ${decisionWaterDropCount} < ${immediateRequiredWaterCount}`
          : `plant fill water ready: ${decisionWaterDropCount} >= ${immediateRequiredWaterCount}`,
      requiredWaterCount: immediateRequiredWaterCount,
      waterDropLow: decisionWaterDropCount < threshold,
      emptyLandIds: state.recommendation.emptyLandIds,
      emptyLandCount,
      plannedPlantCount: immediatePlan.assignments.length,
      plannedFlowerBreakdown: immediatePlan.groups.map((group) => ({
        flowerId: group.flowerId,
        landCount: group.landIds.length,
        seedInventory: group.seedInventory,
      })),
      flowerId: immediatePlan.assignments[0]?.flowerId ?? null,
      flowerSource: "inventory-ascending",
      selectionRule: PLANT_FILL_SELECTION_RULE_TEXT,
    };
  }

  const forcedFlowerId = Number(process.env.FLOWER_ID) || 0;
  const fallbackFlowerId = forcedFlowerId || state.recommendation.plantFlower?.flowerId;
  const candidates = getPlantLandGroupCandidates(
    syncValue,
    fallbackFlowerId,
    new Map(),
    { forcedFlowerId },
  );
  const blockedGroups = [];

  for (const candidate of candidates) {
    const candidateThreshold = Math.max(1, Number(candidate.requiredWaterCount) || threshold);
    if (!candidate.wholeGroupEmpty) {
      blockedGroups.push({
        groupKey: candidate.groupKey,
        groupIndex: candidate.groupIndex,
        groupStartId: candidate.groupStartId,
        groupEndId: candidate.groupEndId,
        actualGroupSize: candidate.actualGroupSize ?? candidate.groupLandIds.length,
        maxGroupSize: PLANT_LAND_GROUP_SIZE,
        reason: "waiting-empty-for-land-group",
        flowerId: candidate.flowerId,
        emptyLandIds: candidate.emptyLandIds,
        requiredWaterCount: candidateThreshold,
        waterDropCount,
      });
      continue;
    }

    const groupWindow = getPlantLandGroupWindowDecision(syncValue, candidate, null);
    if (!groupWindow.ok) {
      blockedGroups.push({
        groupKey: candidate.groupKey,
        groupIndex: candidate.groupIndex,
        groupStartId: candidate.groupStartId,
        groupEndId: candidate.groupEndId,
        actualGroupSize: candidate.actualGroupSize ?? candidate.groupLandIds.length,
        maxGroupSize: PLANT_LAND_GROUP_SIZE,
        reason: groupWindow.reason,
        flowerId: candidate.flowerId,
        emptyLandIds: candidate.emptyLandIds,
        requiredWaterCount: candidateThreshold,
        waterDropCount,
      });
      continue;
    }

    return {
      ...base,
      threshold: candidateThreshold,
      waterDropLow: decisionWaterDropCount < candidateThreshold,
      needsPlanting: true,
      reason: !waterDropActionable
        ? "waiting-authoritative-water-drop"
        : decisionWaterDropCount < candidateThreshold ? "plant-water-refill-needed" : "plant-water-enough",
      reasonText: !waterDropActionable
        ? "waiting authoritative water drop before planting"
        : decisionWaterDropCount < candidateThreshold
          ? `plant group needs water: ${decisionWaterDropCount} < ${candidateThreshold}`
          : `plant group water ready: ${decisionWaterDropCount} >= ${candidateThreshold}`,
      groupKey: candidate.groupKey,
      groupIndex: candidate.groupIndex,
      groupStartId: candidate.groupStartId,
      groupEndId: candidate.groupEndId,
      actualGroupSize: candidate.actualGroupSize ?? candidate.groupLandIds.length,
      maxGroupSize: PLANT_LAND_GROUP_SIZE,
      requiredWaterCount: candidateThreshold,
      emptyLandIds: candidate.emptyLandIds,
      flowerId: candidate.flowerId,
      flowerSource: candidate.source,
    };
  }

  return {
    ...base,
    reason: blockedGroups.some((group) => group.reason === "waiting-empty-for-land-group")
      ? "waiting-empty-for-land-group"
      : candidates.length
        ? "no-eligible-empty-land"
        : "no-plant-candidate",
    reasonText: blockedGroups.some((group) => group.reason === "waiting-empty-for-land-group")
      ? plantingBlockerReasonText("waiting-empty-for-land-group")
      : candidates.length
        ? "当前空地组暂不满足同组种植窗口"
        : "当前没有可种植的土地组",
    blockedGroups,
  };
}
