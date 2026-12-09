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
