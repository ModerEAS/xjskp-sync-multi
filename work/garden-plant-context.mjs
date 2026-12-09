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
import {
  getCultivatedFlowerInventory,
  summarizePlantCandidates,
} from "./garden-state.mjs";
import { toFiniteNumber } from "./garden-item-utils.mjs";

// 以下声明逐字搬自 work/inspect-garden-dryrun.mjs（仅补 export 关键字，逻辑零改动）。
export function getPlantWaterRefillThreshold() {
  return Math.max(
    1,
    Math.floor(toFiniteNumber(process.env.PLANT_WATER_REFILL_THRESHOLD, 16)),
  );
}

export const PLANT_FILL_EMPTY_IMMEDIATE_DEFAULT = true;

export const PLANT_FILL_SELECTION_RULE_TEXT = "plant any empty land immediately, own seed inventory ascending, then flowerId ascending";

export function isImmediateFillPlantingEnabled(env = process.env) {
  const raw = env?.PLANT_FILL_EMPTY_IMMEDIATE;
  if (raw == null || String(raw).trim() === "") return PLANT_FILL_EMPTY_IMMEDIATE_DEFAULT;
  return !/^(0|false|off|no|disabled)$/i.test(String(raw).trim());
}

export function getPlantSeedCandidatesByInventory(syncValue, options = {}) {
  const forcedFlowerId = Number(options.forcedFlowerId ?? process.env.FLOWER_ID) || 0;
  const ordered = summarizePlantCandidates(syncValue)
    .map((item) => ({
      flowerId: Number(item.flowerId) || 0,
      lvl: item.lvl,
      inventory: Math.max(0, Math.floor(Number(item.count) || 0)),
      palaceOrderMissing: Number(item.palaceOrderMissing) || 0,
    }))
    .filter((item) => item.flowerId > 0 && item.inventory > 0)
    .sort((a, b) => a.inventory - b.inventory || a.flowerId - b.flowerId);
  return forcedFlowerId
    ? ordered.filter((item) => item.flowerId === forcedFlowerId)
    : ordered;
}

export function planImmediatePlantFill(syncValue, options = {}) {
  const emptyLandIds = (Array.isArray(options.emptyLandIds)
    ? options.emptyLandIds
    : getState(syncValue).recommendation.emptyLandIds)
    .map((id) => Number(id))
    .filter((id) => Number.isFinite(id))
    .sort((a, b) => a - b);
  const rawWaterCount = Number(options.waterDropCount);
  const waterLimit = Number.isFinite(rawWaterCount)
    ? Math.max(0, Math.floor(rawWaterCount))
    : emptyLandIds.length;
  const rawMaxPlantCount = Number(options.maxPlantCount);
  const maxPlantCount = Number.isFinite(rawMaxPlantCount)
    ? Math.max(0, Math.floor(rawMaxPlantCount))
    : emptyLandIds.length;
  const limit = Math.max(0, Math.min(emptyLandIds.length, waterLimit, maxPlantCount));
  const candidates = getPlantSeedCandidatesByInventory(syncValue, options);
  const assignments = [];
  for (const candidate of candidates) {
    for (let i = 0; i < candidate.inventory && assignments.length < limit; i += 1) {
      assignments.push({
        landId: emptyLandIds[assignments.length],
        flowerId: candidate.flowerId,
        seedInventory: candidate.inventory,
      });
    }
    if (assignments.length >= limit) break;
  }
  const groups = [];
  for (const assignment of assignments) {
    const last = groups[groups.length - 1];
    if (last && last.flowerId === assignment.flowerId) last.landIds.push(assignment.landId);
    else groups.push({ flowerId: assignment.flowerId, seedInventory: assignment.seedInventory, landIds: [assignment.landId] });
  }
  return {
    emptyLandIds,
    emptyLandCount: emptyLandIds.length,
    waterDropCount: Number.isFinite(rawWaterCount) ? Math.max(0, Math.floor(rawWaterCount)) : null,
    limit,
    assignments,
    groups,
    unplantedLandCount: Math.max(0, emptyLandIds.length - assignments.length),
    inventoryShortfallCount: Math.max(0, limit - assignments.length),
    candidateFlowers: candidates.map((item) => ({ flowerId: item.flowerId, inventory: item.inventory })),
    selectionRule: PLANT_FILL_SELECTION_RULE_TEXT,
  };
}

export const PLANT_LAND_GROUP_SIZE = 16;

export const PLANT_LAND_GROUP_BASE_ID = 1001;

export const PLANT_LAND_GROUP_WINDOW_MS = 60 * 1000;
export const PLANT_LAND_GROUP_WINDOW_SECONDS = Math.floor(PLANT_LAND_GROUP_WINDOW_MS / 1000);

export const PLANT_LAND_GROUP_WINDOW_BLOCK_REASONS = new Set([
  "existing-land-group-mature-window-exceeded",
  "predicted-land-group-mature-window-exceeded",
]);

export function plantingBlockerReasonText(reason) {
  if (PLANT_LAND_GROUP_WINDOW_BLOCK_REASONS.has(reason)) return "保留同组同熟窗口导致跳过补种";
  if (reason === "no-water-for-plant") return "水滴为 0，等待补水后再补种";
  if (reason === "waiting-water-for-fill") return "水滴不足（需预留浇水），等待补水后再补种";
  if (reason === "no-seed-inventory-for-fill") return "没有可种植的花种库存";
  if (reason === "waiting-water-for-land-group") return "水滴不足，等待补水后再补种";
  if (reason === "waiting-empty-for-land-group") return "同组土地未全部空出，等待整组空出后再种植";
  if (reason === "cycle-land-group-window-exceeded") return "本轮同组补种耗时超过窗口，停止继续补种";
  if (reason === "mixed-land-group-flower") return "同组已有不同目标花，跳过补种";
  return reason || "-";
}

export function getPlantLandGroup(syncValue, landId) {
  const targetLandId = Number(landId);
  const rows = getState(syncValue).land.rows
    .map((row) => ({ ...row, landId: Number(row.landId), flowerId: Number(row.flowerId) || 0 }))
    .sort((a, b) => a.landId - b.landId);
  const index = rows.findIndex((row) => row.landId === targetLandId);
  if (index < 0) {
    return {
      groupIndex: null,
      groupKey: `land:${targetLandId}`,
      groupLandIds: [targetLandId],
      groupRows: [],
    };
  }

  const fixedRange = targetLandId >= PLANT_LAND_GROUP_BASE_ID;
  const groupIndex = fixedRange
    ? Math.floor((targetLandId - PLANT_LAND_GROUP_BASE_ID) / PLANT_LAND_GROUP_SIZE)
    : Math.floor(index / PLANT_LAND_GROUP_SIZE);
  const groupStartId = fixedRange
    ? PLANT_LAND_GROUP_BASE_ID + groupIndex * PLANT_LAND_GROUP_SIZE
    : rows[groupIndex * PLANT_LAND_GROUP_SIZE]?.landId ?? targetLandId;
  const groupEndId = fixedRange
    ? groupStartId + PLANT_LAND_GROUP_SIZE - 1
    : rows[Math.min(rows.length - 1, groupIndex * PLANT_LAND_GROUP_SIZE + PLANT_LAND_GROUP_SIZE - 1)]?.landId ?? groupStartId;
  const groupRows = fixedRange
    ? rows.filter((row) => row.landId >= groupStartId && row.landId <= groupEndId)
    : rows.slice(groupIndex * PLANT_LAND_GROUP_SIZE, groupIndex * PLANT_LAND_GROUP_SIZE + PLANT_LAND_GROUP_SIZE);
  const groupLandIds = groupRows.map((row) => row.landId);
  return {
    groupIndex,
    groupStartId,
    groupEndId,
    groupKey: `${groupStartId}-${groupEndId}`,
    groupLandIds,
    groupRows,
  };
}

export function chooseExistingGroupFlowerId(groupRows) {
  const stats = new Map();
  for (const [index, row] of groupRows.entries()) {
    const flowerId = Number(row.flowerId) || 0;
    if (!flowerId || row.empty) continue;
    const current = stats.get(flowerId) || { flowerId, count: 0, firstIndex: index };
    current.count += 1;
    stats.set(flowerId, current);
  }
  return [...stats.values()]
    .sort((a, b) => b.count - a.count || a.firstIndex - b.firstIndex || a.flowerId - b.flowerId)[0]?.flowerId || 0;
}

export function nonEmptyGroupFlowerIds(groupRows) {
  return [...new Set(groupRows
    .filter((row) => !row.empty)
    .map((row) => Number(row.flowerId) || 0)
    .filter(Boolean))];
}

export function getSortedPlantLandGroups(syncValue) {
  const groups = new Map();
  const rows = getState(syncValue).land.rows
    .map((row) => ({ ...row, landId: Number(row.landId) }))
    .filter((row) => Number.isFinite(row.landId))
    .sort((a, b) => a.landId - b.landId);
  for (const row of rows) {
    const group = getPlantLandGroup(syncValue, row.landId);
    if (!groups.has(group.groupKey)) groups.set(group.groupKey, group);
  }
  return [...groups.values()].sort((a, b) => {
    const ai = Number.isFinite(a.groupIndex) ? a.groupIndex : Number.MAX_SAFE_INTEGER;
    const bi = Number.isFinite(b.groupIndex) ? b.groupIndex : Number.MAX_SAFE_INTEGER;
    const as = Number.isFinite(a.groupStartId) ? a.groupStartId : (a.groupLandIds?.[0] ?? Number.MAX_SAFE_INTEGER);
    const bs = Number.isFinite(b.groupStartId) ? b.groupStartId : (b.groupLandIds?.[0] ?? Number.MAX_SAFE_INTEGER);
    return as - bs || ai - bi;
  });
}

export function getPlantLandGroupSortIndex(sortedGroups, groupSelection) {
  const directIndex = sortedGroups.findIndex((group) => group.groupKey === groupSelection.groupKey);
  if (directIndex >= 0) return directIndex;
  const groupIndex = Number(groupSelection.groupIndex);
  return Number.isFinite(groupIndex) && groupIndex >= 0 ? groupIndex : 0;
}

export function resolvePlantLandGroupFlower(syncValue, groupSelection, fallbackFlowerId, groupTargets, options = {}) {
  const forcedFlowerId = Number(options.forcedFlowerId) || 0;
  if (forcedFlowerId) {
    groupTargets.set(groupSelection.groupKey, forcedFlowerId);
    return { flowerId: forcedFlowerId, source: "forced-flower-id" };
  }

  const existingFlowerId = chooseExistingGroupFlowerId(groupSelection.groupRows);
  if (existingFlowerId) {
    groupTargets.set(groupSelection.groupKey, existingFlowerId);
    return { flowerId: existingFlowerId, source: "existing-land-group" };
  }

  const cachedFlowerId = Number(groupTargets.get(groupSelection.groupKey)) || 0;
  if (cachedFlowerId) return { flowerId: cachedFlowerId, source: "cached-land-group" };

  const plantCandidates = Array.isArray(options.plantCandidates)
    ? options.plantCandidates
    : summarizePlantCandidates(syncValue);
  const sortedGroups = Array.isArray(options.sortedGroups)
    ? options.sortedGroups
    : getSortedPlantLandGroups(syncValue);
  const groupSortIndex = getPlantLandGroupSortIndex(sortedGroups, groupSelection);
  const mappedFlowerId = Number(plantCandidates[groupSortIndex]?.flowerId) || 0;
  if (mappedFlowerId) {
    groupTargets.set(groupSelection.groupKey, mappedFlowerId);
    return { flowerId: mappedFlowerId, source: "sorted-land-group-candidate" };
  }

  const flowerId = Number(fallbackFlowerId) || 0;
  if (flowerId) groupTargets.set(groupSelection.groupKey, flowerId);
  return { flowerId, source: "recommended-land-group" };
}

export function getPlantGroupEmptyLandIds(groupRows) {
  return groupRows
    .filter((row) => row.empty)
    .map((row) => Number(row.landId))
    .filter((id) => Number.isFinite(id))
    .sort((a, b) => a - b);
}

export function getSeededLandGroup(syncValue, landId) {
  const groupSelection = getPlantLandGroup(syncValue, landId);
  const seededLandIds = groupSelection.groupRows
    .filter((row) => Number(row.state) === 1)
    .map((row) => Number(row.landId))
    .filter((id) => Number.isFinite(id))
    .sort((a, b) => a - b);
  return {
    ...groupSelection,
    seededLandIds,
    requiredWaterCount: seededLandIds.length,
    actualGroupSize: groupSelection.groupLandIds.length || seededLandIds.length,
  };
}

export function getFirstSeededLandGroup(syncValue) {
  const seeded = getState(syncValue).land.rows.find((row) => row.state === 1);
  return seeded ? getSeededLandGroup(syncValue, seeded.landId) : null;
}

export function getPlantLandGroupCandidates(syncValue, fallbackFlowerId, groupTargets, options = {}) {
  const forcedFlowerId = Number(options.forcedFlowerId) || 0;
  const emptyLandIds = getState(syncValue).recommendation.emptyLandIds
    .map((id) => Number(id))
    .filter((id) => Number.isFinite(id))
    .sort((a, b) => a - b);
  const seenGroupKeys = new Set();
  const candidates = [];
  for (const landId of emptyLandIds) {
    const groupSelection = getPlantLandGroup(syncValue, landId);
    if (seenGroupKeys.has(groupSelection.groupKey)) continue;
    seenGroupKeys.add(groupSelection.groupKey);
    const emptyGroupLandIds = getPlantGroupEmptyLandIds(groupSelection.groupRows);
    if (!emptyGroupLandIds.length) continue;
    const actualGroupSize = groupSelection.groupLandIds.length || emptyGroupLandIds.length;
    candidates.push({
      ...groupSelection,
      startLandId: emptyGroupLandIds[0],
      emptyLandIds: emptyGroupLandIds,
      actualGroupSize,
      wholeGroupEmpty: emptyGroupLandIds.length === actualGroupSize,
      requiredWaterCount: actualGroupSize,
    });
  }
  const sortedCandidates = candidates.sort((a, b) => {
    const ai = Number.isFinite(a.groupIndex) ? a.groupIndex : Number.MAX_SAFE_INTEGER;
    const bi = Number.isFinite(b.groupIndex) ? b.groupIndex : Number.MAX_SAFE_INTEGER;
    return ai - bi || a.startLandId - b.startLandId;
  });
  const plantCandidates = summarizePlantCandidates(syncValue);
  const sortedGroups = getSortedPlantLandGroups(syncValue);
  return sortedCandidates.map((candidate) => {
    const resolved = resolvePlantLandGroupFlower(
      syncValue,
      candidate,
      fallbackFlowerId,
      groupTargets,
      { forcedFlowerId, plantCandidates, sortedGroups },
    );
    return {
      ...candidate,
      flowerId: resolved.flowerId,
      source: resolved.source,
    };
  });
}

export function getFlowerMaturityMs(syncValue, flowerId) {
  const targetFlowerId = Number(flowerId) || 0;
  if (!targetFlowerId) return null;
  const item = getCultivatedFlowerInventory(syncValue).find((row) => Number(row.flowerId) === targetFlowerId);
  const seconds = Number(item?.maturitySeconds);
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null;
}

export function groupNextTimeStats(groupRows, flowerId, nowMs = Date.now()) {
  const targetFlowerId = Number(flowerId) || 0;
  const times = groupRows
    .filter((row) => !row.empty)
    .filter((row) => !targetFlowerId || Number(row.flowerId) === targetFlowerId)
    .map((row) => row.nextTime ? Date.parse(row.nextTime) : 0)
    .filter((time) => Number.isFinite(time) && time > nowMs)
    .sort((a, b) => a - b);
  if (!times.length) return { count: 0, minMs: null, maxMs: null, spanMs: 0 };
  const minMs = times[0];
  const maxMs = times[times.length - 1];
  return { count: times.length, minMs, maxMs, spanMs: maxMs - minMs };
}

export function getPlantLandGroupWindowDecision(syncValue, groupSelection, groupStartedAtMs, options = {}) {
  const nowMs = options.nowMs ?? Date.now();
  const flowerId = Number(groupSelection?.flowerId) || 0;
  if (!flowerId) return { ok: false, reason: "no-flower-id" };

  const existingFlowerIds = nonEmptyGroupFlowerIds(groupSelection.groupRows);
  if (existingFlowerIds.length === 1 && existingFlowerIds[0] !== flowerId) {
    return {
      ok: false,
      reason: "existing-land-group-flower-mismatch",
      existingFlowerIds,
      flowerId,
    };
  }

  if (groupStartedAtMs && nowMs - groupStartedAtMs > PLANT_LAND_GROUP_WINDOW_MS) {
    return {
      ok: false,
      reason: "cycle-land-group-window-exceeded",
      elapsedMs: nowMs - groupStartedAtMs,
      windowMs: PLANT_LAND_GROUP_WINDOW_MS,
    };
  }

  const nextTimeStats = groupNextTimeStats(groupSelection.groupRows, flowerId, nowMs);
  if (nextTimeStats.spanMs > PLANT_LAND_GROUP_WINDOW_MS) {
    return {
      ok: false,
      reason: "existing-land-group-mature-window-exceeded",
      ...nextTimeStats,
      windowMs: PLANT_LAND_GROUP_WINDOW_MS,
    };
  }

  const maturityMs = getFlowerMaturityMs(syncValue, flowerId);
  if (!groupStartedAtMs && nextTimeStats.count && maturityMs) {
    const predictedNextTimeMs = nowMs + maturityMs;
    const minMs = Math.min(nextTimeStats.minMs, predictedNextTimeMs);
    const maxMs = Math.max(nextTimeStats.maxMs, predictedNextTimeMs);
    const predictedSpanMs = maxMs - minMs;
    if (predictedSpanMs > PLANT_LAND_GROUP_WINDOW_MS) {
      return {
        ok: false,
        reason: "predicted-land-group-mature-window-exceeded",
        ...nextTimeStats,
        predictedNextTimeMs,
        predictedSpanMs,
        maturityMs,
        windowMs: PLANT_LAND_GROUP_WINDOW_MS,
      };
    }
  }

  return {
    ok: true,
    reason: existingFlowerIds.length > 1 ? "mixed-existing-land-group-healing" : "within-land-group-window",
    existingFlowerIds,
    ...nextTimeStats,
    maturityMs,
    windowMs: PLANT_LAND_GROUP_WINDOW_MS,
  };
}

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
