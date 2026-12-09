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
