// work/garden-land-plant-line.mjs — 土地种植线：播种、浇水、催熟、收获、种植受阻说明（自 inspect-garden-dryrun.mjs 逐字搬出）
// 纯搬迁：函数体与文案一字未改，只补 import。

import { isExperienceActionBlockedError, isSessionExpiredPayload } from "./automation-errors.mjs";
import { stableSettlementSnapshot } from "./automation-experience-guard-ws.mjs";
import { durationTextOrNull } from "./automation-session-ws.mjs";
import { PLANT_SELECTION_RULE_TEXT } from "./automation-settings-defaults.mjs";
import { getFreeSpeedUpThresholdMs, getImmediateFillPlantBudget } from "./automation-settings-readers.mjs";
import { unknown } from "./experience-settlement-common.mjs";
import { washResponse } from "./game-protocol-codec.mjs";
import { rawRequest, requestSync } from "./game-protocol-gateway.mjs";
import { getResourceActionNowMs, resolveResourceActionTime } from "./garden-action-time.mjs";
import { refreshLand, refreshLandForPotentialWaterAuthority } from "./garden-land-refresh-line.mjs";
import {
  PLANT_FILL_SELECTION_RULE_TEXT,
  PLANT_LAND_GROUP_BASE_ID,
  PLANT_LAND_GROUP_SIZE,
  PLANT_LAND_GROUP_WINDOW_BLOCK_REASONS,
  PLANT_LAND_GROUP_WINDOW_MS,
  PLANT_LAND_GROUP_WINDOW_SECONDS,
  chooseExistingGroupFlowerId,
  getPlantLandGroup,
  getPlantWaterRefillContext,
  isImmediateFillPlantingEnabled,
  planImmediatePlantFill,
  plantingBlockerReasonText,
} from "./garden-plant-context.mjs";
import { getAuthoritativeWaterDropCount, getState, getWaterDropAuthority, getWaterDropStatus } from "./garden-resource-status.mjs";
import { getItemCount } from "./garden-state-items.mjs";
import { ITEM_IDS } from "./garden-state-shared.mjs";
import { clampWaterDropCount, setWaterDropCount } from "./garden-state-time-status.mjs";
import { buildWaterDropTimingProbe, hasOwnItemValue, readOwnItemValue, refreshAuthoritativeWaterDrop } from "./garden-waterdrop-authority.mjs";
import { mergeGameSync as mergeLandSync } from "./garden-state.mjs";

export function isPlantWaterEnoughForRefill(plantWaterRefill) {
  const authoritativeWaterDropCount = getAuthoritativeWaterDropCount(plantWaterRefill);
  const requiredWaterCount = Math.max(
    1,
    Number(plantWaterRefill?.requiredWaterCount ?? plantWaterRefill?.threshold) || 1,
  );
  return Boolean(
    plantWaterRefill?.needsPlanting
    && authoritativeWaterDropCount != null
    && authoritativeWaterDropCount >= requiredWaterCount,
  );
}

export function logWaterRefillSkip(source, cycle, reason, reasonText, plantWaterRefill, status = null) {
  console.log(JSON.stringify({
    step: "waterRefillSkip",
    source,
    cycle,
    reason,
    reasonText,
    waterDropTrust: plantWaterRefill?.waterDropTrust || "partial",
    serverWaterDropCount: plantWaterRefill?.serverWaterDropCount ?? null,
    serverWaterDropReason: plantWaterRefill?.serverWaterDropReason || null,
    localWaterDropCount: plantWaterRefill?.waterDropCount ?? status?.waterDropCount ?? null,
    waterDropText: status?.waterDropText || plantWaterRefill?.waterDropText || null,
    threshold: plantWaterRefill?.threshold ?? status?.threshold ?? null,
    requiredWaterCount: plantWaterRefill?.requiredWaterCount || plantWaterRefill?.threshold || status?.threshold || null,
    refillTarget: plantWaterRefill?.refillTarget || null,
    groupKey: plantWaterRefill?.groupKey ?? null,
    groupIndex: plantWaterRefill?.groupIndex ?? null,
    groupStartId: plantWaterRefill?.groupStartId ?? null,
    groupEndId: plantWaterRefill?.groupEndId ?? null,
    emptyLandIds: plantWaterRefill?.emptyLandIds || [],
    seededLandIds: plantWaterRefill?.seededLandIds || [],
  }));
}

export function logWaterEnoughNoReceive(source, cycle, status, plantWaterRefill) {
  if (!isPlantWaterEnoughForRefill(plantWaterRefill)) return;
  console.log(JSON.stringify({
    step: "waterEnoughNoReceive",
    source,
    cycle,
    reason: plantWaterRefill.reason,
    reasonText: plantWaterRefill.reasonText,
    waterDropCount: plantWaterRefill.waterDropCount,
    waterDropText: status?.waterDropText || plantWaterRefill.waterDropText,
    threshold: plantWaterRefill.threshold,
    requiredWaterCount: plantWaterRefill.requiredWaterCount || plantWaterRefill.threshold,
    emptyLandCount: plantWaterRefill.emptyLandCount,
    groupIndex: plantWaterRefill.groupIndex ?? null,
    nextBucketNo: status?.nextBucketNo ?? null,
    nextBucketIsVideo: status?.nextBucketIsVideo ?? null,
  }));
}

export async function plantEmptyLands(ws, gsToken, syncValue, recommendation, options = {}) {
  const emptyLandIds = recommendation.emptyLandIds;
  const flowerId = Number(process.env.FLOWER_ID || recommendation.plantFlower?.flowerId);
  if (!emptyLandIds.length) {
    console.log(JSON.stringify({ step: "plantEmptySkip", reason: "no-empty-land" }));
    return { syncValue, plantedCount: 0, flowerId: flowerId || null };
  }
  if (!flowerId) throw new Error("No plant candidate available for plant-empty");

  const maxPlantCount = options.maxPlantCount == null
    ? emptyLandIds.length
    : Math.max(0, Math.floor(Number(options.maxPlantCount) || 0));
  if (maxPlantCount <= 0) {
    console.log(JSON.stringify({
      step: "plantEmptySkip",
      reason: options.skipReason || "no-water-for-plant",
      emptyLandCount: emptyLandIds.length,
      waterDropCount: options.waterDropCount ?? null,
      seededBacklogCount: options.seededBacklogCount ?? null,
    }));
    return { syncValue, plantedCount: 0, flowerId };
  }
  const landIds = emptyLandIds.slice(0, maxPlantCount);
  console.log(JSON.stringify({ step: "plantEmptyPlan", landCount: landIds.length, flowerId, firstLandId: landIds[0], lastLandId: landIds[landIds.length - 1] }));
  let next = syncValue;
  let plantedBy = "plantBatch";
  if (options.preferSingle === true) {
    plantedBy = "plant";
    for (const landId of landIds) {
      const one = await requestSync(ws, gsToken, "gs.usrLand.plant", { landId, flowerId }, `Plant failed on land ${landId}`);
      next = mergeLandSync(next, one.value);
    }
  } else {
    let plantRaw = await rawRequest(ws, gsToken, "gs.usrLand.plantBatch", { landIds, flowerId });
    let plant = washResponse(plantRaw);
    if (plant.errMsg && options.noFallback !== true && process.env.NO_PLANT_FALLBACK !== "1") {
      plantedBy = "plant";
      for (const landId of landIds) {
        const one = await requestSync(ws, gsToken, "gs.usrLand.plant", { landId, flowerId }, `Plant failed on land ${landId}`);
        next = mergeLandSync(next, one.value);
      }
    } else {
      if (plant.errMsg) throw new Error(`Plant batch failed: ${JSON.stringify(plant.errMsg)}`);
      next = mergeLandSync(next, plant.value);
    }
  }
  console.log(JSON.stringify({ step: "plantEmpty", plantedBy, landCount: landIds.length, flowerId }));
  return { syncValue: next, plantedCount: landIds.length, flowerId };
}

export async function plantOneLand(ws, gsToken, syncValue, landId, flowerId) {
  if (!landId) return { syncValue, plantedCount: 0, flowerId: flowerId || null, landId: null };
  if (!flowerId) throw new Error("No plant candidate available for plant-one");

  console.log(JSON.stringify({ step: "plantOnePlan", landId, flowerId }));
  const planted = await requestSync(ws, gsToken, "gs.usrLand.plant", { landId, flowerId }, `Plant failed on land ${landId}`);
  const next = mergeLandSync(syncValue, planted.value);
  console.log(JSON.stringify({ step: "plantOne", plantedBy: "plant", landId, flowerId }));
  return { syncValue: next, plantedCount: 1, flowerId, landId };
}

export function resolvePlantSelectionRuleText() {
  return isImmediateFillPlantingEnabled() ? PLANT_FILL_SELECTION_RULE_TEXT : PLANT_SELECTION_RULE_TEXT;
}

export async function plantEmptyLandsImmediateFill(ws, gsToken, syncValue, options = {}) {
  const forcedFlowerId = Number(options.forcedFlowerId ?? process.env.FLOWER_ID) || 0;
  const maxPasses = Math.max(1, Math.floor(Number(options.maxPasses) || 2));
  let next = syncValue;
  let plantedCount = 0;
  let firstFlowerId = null;
  const filledByFlower = new Map();
  for (let pass = 1; pass <= maxPasses; pass += 1) {
    const state = getState(next);
    const emptyLandIds = state.recommendation.emptyLandIds;
    if (!emptyLandIds.length) {
      console.log(JSON.stringify({
        step: "plantEmptySkip",
        reason: "no-empty-land",
        emptyLandCount: 0,
        waterDropCount: getWaterDropStatus(next).count,
        fillEmptyImmediate: true,
      }));
      break;
    }
    const waterRefill = getPlantWaterRefillContext(next);
    const authoritativeWaterDropCount = getAuthoritativeWaterDropCount(waterRefill);
    const waterDropCount = authoritativeWaterDropCount == null
      ? getWaterDropStatus(next).count
      : authoritativeWaterDropCount;
    if (!(waterDropCount > 0)) {
      console.log(JSON.stringify({
        step: "plantEmptySkip",
        reason: "no-water-for-plant",
        reasonText: plantingBlockerReasonText("no-water-for-plant"),
        emptyLandCount: emptyLandIds.length,
        waterDropCount,
        fillEmptyImmediate: true,
      }));
      break;
    }
    const plantBudget = getImmediateFillPlantBudget(waterDropCount);
    if (plantBudget <= 0) {
      console.log(JSON.stringify({
        step: "plantEmptySkip",
        reason: "waiting-water-for-fill",
        reasonText: plantingBlockerReasonText("waiting-water-for-fill"),
        emptyLandCount: emptyLandIds.length,
        waterDropCount,
        fillEmptyImmediate: true,
      }));
      break;
    }
    const plan = planImmediatePlantFill(next, {
      emptyLandIds,
      waterDropCount,
      forcedFlowerId,
      maxPlantCount: plantBudget,
    });
    if (!plan.assignments.length) {
      console.log(JSON.stringify({
        step: "plantEmptySkip",
        reason: "no-seed-inventory-for-fill",
        reasonText: "没有可种植的花种库存",
        emptyLandCount: emptyLandIds.length,
        waterDropCount,
        fillEmptyImmediate: true,
      }));
      break;
    }
    console.log(JSON.stringify({
      step: "plantFillPlan",
      pass,
      emptyLandCount: emptyLandIds.length,
      waterDropCount,
      plantBudget,
      plantCount: plan.assignments.length,
      unplantedLandCount: plan.unplantedLandCount,
      inventoryShortfallCount: plan.inventoryShortfallCount,
      flowerBreakdown: plan.groups.map((group) => ({
        flowerId: group.flowerId,
        landCount: group.landIds.length,
        seedInventory: group.seedInventory,
      })),
      landIds: plan.assignments.map((item) => item.landId),
      selectionRule: PLANT_FILL_SELECTION_RULE_TEXT,
    }));
    let passPlantedCount = 0;
    const passFlowerBreakdown = [];
    const passFailedFlowers = [];
    for (const group of plan.groups) {
      try {
        const plantedGroup = await plantEmptyLands(
          ws,
          gsToken,
          next,
          { emptyLandIds: group.landIds, plantFlower: { flowerId: group.flowerId } },
          { maxPlantCount: group.landIds.length, preferSingle: true, noFallback: true },
        );
        next = plantedGroup.syncValue;
        const groupPlantedCount = Number(plantedGroup.plantedCount) || 0;
        if (!groupPlantedCount) continue;
        passPlantedCount += groupPlantedCount;
        filledByFlower.set(group.flowerId, (filledByFlower.get(group.flowerId) || 0) + groupPlantedCount);
        if (!firstFlowerId) firstFlowerId = group.flowerId;
        passFlowerBreakdown.push({ flowerId: group.flowerId, landCount: groupPlantedCount });
      } catch (err) {
        passFailedFlowers.push({ flowerId: group.flowerId, landCount: group.landIds.length, message: err?.message || String(err) });
        console.log(JSON.stringify({
          step: "plantFillFlowerError",
          pass,
          flowerId: group.flowerId,
          landIds: group.landIds,
          message: err?.message || String(err),
        }));
      }
    }
    plantedCount += passPlantedCount;
    console.log(JSON.stringify({
      step: "plantFillEmpty",
      pass,
      plantedCount: passPlantedCount,
      totalPlantedCount: plantedCount,
      flowerBreakdown: passFlowerBreakdown,
      failedFlowers: passFailedFlowers,
      waterDropCount: getWaterDropStatus(next).count,
      fillEmptyImmediate: true,
    }));
    if (!passPlantedCount) break;
  }
  return {
    syncValue: next,
    plantedCount,
    flowerId: firstFlowerId,
    filledByFlower: [...filledByFlower].map(([flowerId, landCount]) => ({ flowerId, landCount })),
  };
}

export function getPlantingRuleStatus() {
  const fillEmptyImmediately = isImmediateFillPlantingEnabled();
  return {
    fillEmptyImmediately,
    fillSelectionRule: fillEmptyImmediately ? PLANT_FILL_SELECTION_RULE_TEXT : null,
    keepGroupMatureWindow: !fillEmptyImmediately,
    groupSize: PLANT_LAND_GROUP_SIZE,
    groupBaseLandId: PLANT_LAND_GROUP_BASE_ID,
    groupMatureWindowMs: PLANT_LAND_GROUP_WINDOW_MS,
    groupMatureWindowSeconds: PLANT_LAND_GROUP_WINDOW_SECONDS,
    ruleText: fillEmptyImmediately
      ? "有空地立即补种（不等整组空出）：按持有花种库存从少到多依次种满空地，一种花种用完再换下一种。"
      : "保留同组同熟窗口：同一 16 块地分组的当前或预测成熟跨度超过 60 秒时，即使水滴足够也跳过补种。",
  };
}

export function decoratePlantingBlocker(blocker) {
  const reason = blocker?.reason || "unknown";
  const emptyLandIds = Array.isArray(blocker?.emptyLandIds) ? blocker.emptyLandIds : [];
  return {
    type: "land-group",
    reason,
    reasonText: plantingBlockerReasonText(reason),
    keptByGroupMatureWindowRule: PLANT_LAND_GROUP_WINDOW_BLOCK_REASONS.has(reason),
    groupKey: blocker?.groupKey ?? null,
    groupIndex: blocker?.groupIndex ?? null,
    groupStartId: blocker?.groupStartId ?? null,
    groupEndId: blocker?.groupEndId ?? null,
    actualGroupSize: blocker?.actualGroupSize ?? null,
    maxGroupSize: blocker?.maxGroupSize ?? PLANT_LAND_GROUP_SIZE,
    source: blocker?.source ?? null,
    flowerId: blocker?.flowerId ?? null,
    existingFlowerIds: blocker?.existingFlowerIds || [],
    emptyLandIds,
    emptyLandCount: emptyLandIds.length,
    requiredWaterCount: blocker?.requiredWaterCount ?? null,
    waterDropCount: blocker?.waterDropCount ?? null,
    elapsedMs: blocker?.elapsedMs ?? null,
    elapsedText: durationTextOrNull(blocker?.elapsedMs),
    currentMatureSpanMs: blocker?.currentMatureSpanMs ?? null,
    currentMatureSpanText: durationTextOrNull(blocker?.currentMatureSpanMs),
    predictedMatureSpanMs: blocker?.predictedMatureSpanMs ?? null,
    predictedMatureSpanText: durationTextOrNull(blocker?.predictedMatureSpanMs),
    groupMatureWindowMs: PLANT_LAND_GROUP_WINDOW_MS,
    groupMatureWindowSeconds: PLANT_LAND_GROUP_WINDOW_SECONDS,
  };
}

export function getPlantingBlockersFromSummary(summary = {}) {
  const groups = [
    ...(Array.isArray(summary.blockedPlantGroups) ? summary.blockedPlantGroups : []),
    ...(Array.isArray(summary.waterBlockedPlantGroups) ? summary.waterBlockedPlantGroups : []),
  ];
  return groups.map(decoratePlantingBlocker);
}

export function formatPlantingBlockerStatus(blockers = []) {
  if (!blockers.length) {
    return isImmediateFillPlantingEnabled() ? "暂无补种阻断（有空地即种）" : "暂无同熟窗口阻断";
  }
  const first = blockers[0];
  const emptyLandCount = blockers.reduce((sum, item) => sum + (Number(item.emptyLandCount) || 0), 0);
  return `${first.reasonText}：空地 ${emptyLandCount}，水滴 ${first.waterDropCount ?? "-"}，组 ${first.groupIndex ?? first.groupKey ?? "-"}，目标花 ${first.flowerId ?? "-"}，当前成熟跨度 ${first.currentMatureSpanText ?? first.currentMatureSpanMs ?? "-"}，预测成熟跨度 ${first.predictedMatureSpanText ?? first.predictedMatureSpanMs ?? "-"}`;
}

export function selectPlantLandGroupFlower(syncValue, landId, fallbackFlowerId, groupTargets, options = {}) {
  const group = getPlantLandGroup(syncValue, landId);
  const forcedFlowerId = Number(options.forcedFlowerId) || 0;
  if (forcedFlowerId) {
    groupTargets.set(group.groupKey, forcedFlowerId);
    return { ...group, flowerId: forcedFlowerId, source: "forced-flower-id" };
  }

  const existingFlowerId = chooseExistingGroupFlowerId(group.groupRows);
  if (existingFlowerId) {
    groupTargets.set(group.groupKey, existingFlowerId);
    return { ...group, flowerId: existingFlowerId, source: "existing-land-group" };
  }

  const cachedFlowerId = Number(groupTargets.get(group.groupKey)) || 0;
  if (cachedFlowerId) {
    return { ...group, flowerId: cachedFlowerId, source: "cached-land-group" };
  }

  const flowerId = Number(fallbackFlowerId) || 0;
  if (flowerId) groupTargets.set(group.groupKey, flowerId);
  return { ...group, flowerId, source: "recommended-land-group" };
}

export function isWaterDropShortageError(err) {
  if (!err || typeof err !== "object") return false;
  return Number(err.code) === 301 && Number(err.param?.iid) === 7;
}

export function countActuallyWateredLands(beforeSync, afterSync, targetLandIds) {
  const beforeRows = new Map(getState(beforeSync).land.rows.map((row) => [Number(row.landId), row]));
  const afterRows = new Map(getState(afterSync).land.rows.map((row) => [Number(row.landId), row]));
  return targetLandIds.reduce((count, landId) => {
    const before = beforeRows.get(Number(landId));
    const after = afterRows.get(Number(landId));
    if (before?.state === 1 && after && after.state !== 1) return count + 1;
    return count;
  }, 0);
}

export function getExplicitWaterDropCountFromResponse(value) {
  const usrTot = value?.$usrTot || {};
  const data = usrTot.data || usrTot.usr || {};
  const waterItemId = ITEM_IDS.WATER_DROP;
  let explicitBaseCount = null;
  for (const map of [data.bag, data.itemMap, usrTot.bag, usrTot.itemMap]) {
    const count = readOwnItemValue(map, waterItemId);
    if (count != null) {
      explicitBaseCount = Math.max(0, Math.floor(count));
      break;
    }
  }
  if (explicitBaseCount == null) return null;

  const hasRestoreExt = hasOwnItemValue(data.itemExtMap, waterItemId)
    || hasOwnItemValue(data.itemExt, waterItemId)
    || hasOwnItemValue(usrTot.itemExtMap, waterItemId)
    || hasOwnItemValue(usrTot.itemExt, waterItemId);
  if (hasRestoreExt) return getWaterDropStatus(value).count;
  return explicitBaseCount;
}

export async function waterSeededLands(ws, gsToken, syncValue) {
  const state = getState(syncValue);
  const landIds = state.land.rows.filter((row) => row.state === 1).map((row) => row.landId);
  if (!landIds.length || process.env.AUTO_WATER === "0") {
    console.log(JSON.stringify({ step: "waterSeededSkip", reason: landIds.length ? "disabled" : "no-seeded-land", seededCount: landIds.length }));
    return { syncValue, wateredCount: 0 };
  }

  const waterBefore = getWaterDropStatus(syncValue);
  if (waterBefore.count <= 0) {
    console.log(JSON.stringify({ step: "waterSeededSkip", reason: "no-water-drop", seededCount: landIds.length, waterDropCount: waterBefore.count }));
    return { syncValue, wateredCount: 0, waterDropTargetCount: 0, waterDropConsumedAtMs: Date.now() };
  }
  const targetLandIds = landIds.slice(0, waterBefore.count);
  const consumedAtMs = Date.now();
  const clampAfterWater = (nextSync, wateredCount) => {
    const count = Number(wateredCount) || 0;
    if (!count) return nextSync;
    return setWaterDropCount(nextSync, Math.max(0, waterBefore.count - count), consumedAtMs);
  };
  let next = syncValue;
  let wateredBy = "waterBatch";
  const raw = await rawRequest(ws, gsToken, "gs.usrLand.waterBatch", { landIds: targetLandIds });
  const rsp = washResponse(raw);
  if (rsp.errMsg && isSessionExpiredPayload(rsp.errMsg)) {
    throw new Error(`Water batch failed: ${JSON.stringify(rsp.errMsg)}`);
  }
  if (rsp.errMsg && isWaterDropShortageError(rsp.errMsg)) {
    const clamped = clampWaterDropCount(next, 0, consumedAtMs);
    console.log(JSON.stringify({ step: "waterSeededError", requestedCount: targetLandIds.length, err: rsp.errMsg, reason: "water-drop-shortage" }));
    return { syncValue: clamped, wateredCount: 0, waterDropTargetCount: 0, waterDropConsumedAtMs: consumedAtMs };
  }
  if (rsp.errMsg && process.env.NO_WATER_FALLBACK !== "1") {
    wateredBy = "water";
    let count = 0;
    let shortage = false;
    for (const landId of targetLandIds) {
      const oneRaw = await rawRequest(ws, gsToken, "gs.usrLand.water", { landId });
      const one = washResponse(oneRaw);
      if (one.errMsg) {
        if (isSessionExpiredPayload(one.errMsg)) {
          throw new Error(`Water land ${landId} failed: ${JSON.stringify(one.errMsg)}`);
        }
        console.log(JSON.stringify({ step: "waterSeededLandError", landId, err: one.errMsg }));
        if (isWaterDropShortageError(one.errMsg)) {
          shortage = true;
          break;
        }
        continue;
      }
      count++;
      next = mergeLandSync(next, one.value);
    }
    const targetCount = shortage ? 0 : Math.max(0, waterBefore.count - count);
    next = shortage ? clampWaterDropCount(next, 0, consumedAtMs) : clampAfterWater(next, count);
    console.log(JSON.stringify({ step: "waterSeeded", wateredBy, requestedCount: targetLandIds.length, wateredCount: count, stoppedReason: shortage ? "water-drop-shortage" : null }));
    return {
      syncValue: next,
      wateredCount: count,
      waterDropTargetCount: targetCount,
      waterDropConsumedAtMs: consumedAtMs,
    };
  }
  if (rsp.errMsg) {
    console.log(JSON.stringify({ step: "waterSeededError", requestedCount: landIds.length, err: rsp.errMsg }));
    return { syncValue, wateredCount: 0 };
  }
  next = mergeLandSync(next, rsp.value);
  let actualWateredCount = countActuallyWateredLands(syncValue, next, targetLandIds);
  if (actualWateredCount !== targetLandIds.length) {
    const verified = await refreshLand(ws, gsToken, next, "waterSeededVerifyRefresh");
    next = verified;
    actualWateredCount = countActuallyWateredLands(syncValue, next, targetLandIds);
  }
  next = clampAfterWater(next, actualWateredCount);
  console.log(JSON.stringify({
    step: "waterSeeded",
    wateredBy,
    requestedCount: targetLandIds.length,
    wateredCount: actualWateredCount,
    partial: actualWateredCount !== targetLandIds.length,
  }));
  return {
    syncValue: next,
    wateredCount: actualWateredCount,
    waterDropTargetCount: Math.max(0, waterBefore.count - actualWateredCount),
    waterDropConsumedAtMs: consumedAtMs,
  };
}

export async function waterSeededLandGroup(ws, gsToken, syncValue, seededGroup, options = {}) {
  const allTargetLandIds = Array.isArray(seededGroup?.seededLandIds)
    ? seededGroup.seededLandIds.map((id) => Number(id)).filter((id) => Number.isFinite(id))
    : [];
  const targetLandIds = options.maxWaterCount == null
    ? allTargetLandIds
    : allTargetLandIds.slice(0, Math.max(0, Math.floor(Number(options.maxWaterCount) || 0)));
  const phase = options.phase || "waterSeededGroup";
  if (!targetLandIds.length || process.env.AUTO_WATER === "0") {
    console.log(JSON.stringify({
      step: "waterSeededGroupSkip",
      phase,
      reason: targetLandIds.length ? "disabled" : "no-seeded-land",
      seededLandCount: targetLandIds.length,
      groupKey: seededGroup?.groupKey ?? null,
    }));
    return { syncValue, wateredCount: 0, waterDropTargetCount: getWaterDropStatus(syncValue).count, waterDropConsumedAtMs: Date.now(), stopped: true };
  }

  let next = await refreshAuthoritativeWaterDrop(ws, gsToken, syncValue, `${phase}AuthoritativeWaterDropBeforeWater`);
  let waterBefore = getWaterDropStatus(next);
  let plantWaterRefill = getPlantWaterRefillContext(next);
  const consumedAtMs = Date.now();
  const requiredWaterCount = Math.max(1, Number(seededGroup?.requiredWaterCount) || targetLandIds.length);
  if (plantWaterRefill.waterDropTrust !== "authoritative") {
    const refreshed = await refreshLandForPotentialWaterAuthority(
      ws,
      gsToken,
      next,
      plantWaterRefill,
      `${phase}AuthoritativeLandRefreshBeforeWater`,
    );
    next = refreshed.syncValue;
    waterBefore = getWaterDropStatus(next);
    plantWaterRefill = refreshed.plantWaterRefill;
  }
  const refreshedAuthoritativeWaterDropCount = getAuthoritativeWaterDropCount(plantWaterRefill);
  if (plantWaterRefill.waterDropTrust !== "authoritative") {
    console.log(JSON.stringify({
      step: "waterSeededGroupSkip",
      phase,
      reason: "waiting-authoritative-water-drop-before-water-seeded",
      reasonText: "waiting authoritative water drop before watering seeded land group",
      groupKey: seededGroup?.groupKey ?? null,
      groupIndex: seededGroup?.groupIndex ?? null,
      groupStartId: seededGroup?.groupStartId ?? null,
      groupEndId: seededGroup?.groupEndId ?? null,
      actualGroupSize: seededGroup?.actualGroupSize ?? null,
      maxGroupSize: PLANT_LAND_GROUP_SIZE,
      seededLandIds: targetLandIds,
      seededLandCount: targetLandIds.length,
      requiredWaterCount,
      waterDropTrust: plantWaterRefill.waterDropTrust,
      serverWaterDropCount: plantWaterRefill.serverWaterDropCount,
      serverWaterDropReason: plantWaterRefill.serverWaterDropReason,
      waterDropCount: waterBefore.count,
    }));
    return { syncValue: next, wateredCount: 0, waterDropTargetCount: waterBefore.count, waterDropConsumedAtMs: consumedAtMs, stopped: true };
  }
  if (refreshedAuthoritativeWaterDropCount < requiredWaterCount) {
    console.log(JSON.stringify({
      step: "waterSeededGroupSkip",
      phase,
      reason: "waiting-water-for-seeded-land-group",
      reasonText: "水滴不足，等待足够浇完整组已种土地后再继续",
      groupKey: seededGroup?.groupKey ?? null,
      groupIndex: seededGroup?.groupIndex ?? null,
      groupStartId: seededGroup?.groupStartId ?? null,
      groupEndId: seededGroup?.groupEndId ?? null,
      actualGroupSize: seededGroup?.actualGroupSize ?? null,
      maxGroupSize: PLANT_LAND_GROUP_SIZE,
      seededLandIds: targetLandIds,
      seededLandCount: targetLandIds.length,
      requiredWaterCount,
      waterDropCount: waterBefore.count,
      decisionWaterDropCount: refreshedAuthoritativeWaterDropCount,
      serverWaterDropCount: plantWaterRefill.serverWaterDropCount,
      serverWaterDropReason: plantWaterRefill.serverWaterDropReason,
      serverWaterDropSourcePath: plantWaterRefill.serverWaterDropSourcePath,
    }));
    return { syncValue: next, wateredCount: 0, waterDropTargetCount: refreshedAuthoritativeWaterDropCount, waterDropConsumedAtMs: consumedAtMs, stopped: true };
  }

  let actualWateredCount = 0;
  let waterDropTargetCount = refreshedAuthoritativeWaterDropCount;
  let lastServerWaterDropCount = null;
  let usedServerWaterDropCount = false;
  let waterDropAttemptCount = 0;
  let lastWaterDropResponseAttempt = 0;
  let lastWaterDropResponseValue = null;
  for (const landId of targetLandIds) {
    waterDropAttemptCount += 1;
    const oneRaw = await rawRequest(ws, gsToken, "gs.usrLand.water", { landId });
    const one = washResponse(oneRaw);
    if (one.errMsg && isSessionExpiredPayload(one.errMsg)) {
      throw new Error(`Water land ${landId} failed: ${JSON.stringify(one.errMsg)}`);
    }
    if (one.errMsg && isWaterDropShortageError(one.errMsg)) {
      const clamped = clampWaterDropCount(next, 0, consumedAtMs);
      const probeFromCurrentAttempt = one.value != null;
      const waterDropTimingProbe = buildWaterDropTimingProbe({
        waterCountBefore: waterBefore.count,
        waterCountAfter: getWaterDropStatus(clamped).count,
        authority: getWaterDropAuthority(clamped),
        responseValue: probeFromCurrentAttempt ? one.value : lastWaterDropResponseValue,
        responseSource: probeFromCurrentAttempt ? "current-attempt" : lastWaterDropResponseAttempt > 0 ? "earlier-success-attempt" : "none",
        timeAuthority: clamped?.$timeAuthority || next?.$timeAuthority || null,
        localNowMs: Date.now(),
        anchorSource: "local-consumed-at",
        anchorMs: consumedAtMs,
      });
      console.log(JSON.stringify({
        step: "waterSeededGroupError",
        phase,
        reason: "water-drop-shortage",
        groupKey: seededGroup?.groupKey ?? null,
        groupIndex: seededGroup?.groupIndex ?? null,
        groupStartId: seededGroup?.groupStartId ?? null,
        groupEndId: seededGroup?.groupEndId ?? null,
        seededLandIds: targetLandIds,
        requestedCount: targetLandIds.length,
        wateredCount: actualWateredCount,
        beforeWaterDropCount: waterBefore.count,
        waterDropTargetCount,
        requiredWaterCount,
        err: one.errMsg,
        waterDropTimingProbe,
      }));
      return { syncValue: clamped, wateredCount: actualWateredCount, waterDropTargetCount: 0, waterDropConsumedAtMs: consumedAtMs, stopped: true };
    }
    if (one.errMsg) {
      console.log(JSON.stringify({
        step: "waterSeededGroupError",
        phase,
        groupKey: seededGroup?.groupKey ?? null,
        groupIndex: seededGroup?.groupIndex ?? null,
        groupStartId: seededGroup?.groupStartId ?? null,
        groupEndId: seededGroup?.groupEndId ?? null,
        landId,
        requestedCount: targetLandIds.length,
        wateredCount: actualWateredCount,
        beforeWaterDropCount: waterBefore.count,
        waterDropTargetCount,
        requiredWaterCount,
        err: one.errMsg,
      }));
      return {
        syncValue: next,
        wateredCount: actualWateredCount,
        waterDropTargetCount,
        waterDropConsumedAtMs: consumedAtMs,
        stopped: true,
      };
    }
    if (one.value != null) {
      lastWaterDropResponseAttempt = waterDropAttemptCount;
      lastWaterDropResponseValue = one.value;
    }
    const beforeOne = next;
    next = mergeLandSync(next, one.value);
    const changedCount = countActuallyWateredLands(beforeOne, next, [landId]);
    const wateredIncrement = changedCount || 1;
    actualWateredCount += wateredIncrement;
    const responseWaterDropCount = getExplicitWaterDropCountFromResponse(one.value);
    if (responseWaterDropCount != null && responseWaterDropCount < waterDropTargetCount) {
      waterDropTargetCount = responseWaterDropCount;
      lastServerWaterDropCount = responseWaterDropCount;
      usedServerWaterDropCount = true;
    } else {
      waterDropTargetCount = Math.max(0, waterDropTargetCount - wateredIncrement);
    }
    next = setWaterDropCount(next, waterDropTargetCount, consumedAtMs);
  }
  next = setWaterDropCount(next, waterDropTargetCount, consumedAtMs);
  const waterDropTimingProbe = buildWaterDropTimingProbe({
    waterCountBefore: waterBefore.count,
    waterCountAfter: getWaterDropStatus(next).count,
    authority: getWaterDropAuthority(next),
    responseValue: lastWaterDropResponseValue,
    responseSource: lastWaterDropResponseAttempt === waterDropAttemptCount ? "current-attempt" : lastWaterDropResponseAttempt > 0 ? "earlier-success-attempt" : "none",
    timeAuthority: next?.$timeAuthority || syncValue?.$timeAuthority || null,
    localNowMs: Date.now(),
    anchorSource: "local-consumed-at",
    anchorMs: consumedAtMs,
  });
  console.log(JSON.stringify({
    step: "waterSeededGroup",
    phase,
    wateredBy: "water",
    groupKey: seededGroup?.groupKey ?? null,
    groupIndex: seededGroup?.groupIndex ?? null,
    groupStartId: seededGroup?.groupStartId ?? null,
    groupEndId: seededGroup?.groupEndId ?? null,
    requestedLandIds: targetLandIds,
    requestedCount: targetLandIds.length,
    wateredCount: actualWateredCount,
    partial: actualWateredCount !== targetLandIds.length,
    beforeWaterDropCount: waterBefore.count,
    waterDropTargetCount,
    serverWaterDropCount: lastServerWaterDropCount,
    usedServerWaterDropCount,
    waterDropTimingProbe,
  }));
  return {
    syncValue: next,
    wateredCount: actualWateredCount,
    waterDropTargetCount,
    waterDropConsumedAtMs: consumedAtMs,
    stopped: actualWateredCount !== targetLandIds.length,
  };
}

export async function waterOneSeededLand(ws, gsToken, syncValue, landId) {
  if (process.env.AUTO_WATER === "0") {
    console.log(JSON.stringify({ step: "waterSeededOneSkip", reason: "disabled", landId }));
    return { syncValue, wateredCount: 0, waterDropTargetCount: getWaterDropStatus(syncValue).count, waterDropConsumedAtMs: Date.now(), stopped: true };
  }

  const state = getState(syncValue);
  const row = state.land.rows.find((item) => Number(item.landId) === Number(landId));
  if (!row || row.state !== 1) {
    console.log(JSON.stringify({ step: "waterSeededOneSkip", reason: "not-seeded-land", landId, state: row?.state ?? null }));
    return { syncValue, wateredCount: 0, waterDropTargetCount: getWaterDropStatus(syncValue).count, waterDropConsumedAtMs: Date.now(), stopped: true };
  }

  const waterBefore = getWaterDropStatus(syncValue);
  const consumedAtMs = Date.now();
  if (waterBefore.count <= 0) {
    console.log(JSON.stringify({ step: "waterSeededOneSkip", reason: "no-water-drop", landId, waterDropCount: waterBefore.count }));
    return { syncValue, wateredCount: 0, waterDropTargetCount: 0, waterDropConsumedAtMs: consumedAtMs, stopped: true };
  }

  const raw = await rawRequest(ws, gsToken, "gs.usrLand.water", { landId });
  const rsp = washResponse(raw);
  if (rsp.errMsg && isSessionExpiredPayload(rsp.errMsg)) {
    throw new Error(`Water land ${landId} failed: ${JSON.stringify(rsp.errMsg)}`);
  }
  if (rsp.errMsg && isWaterDropShortageError(rsp.errMsg)) {
    const clamped = clampWaterDropCount(syncValue, 0, consumedAtMs);
    console.log(JSON.stringify({ step: "waterSeededOneError", landId, err: rsp.errMsg, reason: "water-drop-shortage" }));
    return { syncValue: clamped, wateredCount: 0, waterDropTargetCount: 0, waterDropConsumedAtMs: consumedAtMs, stopped: true };
  }
  if (rsp.errMsg) {
    console.log(JSON.stringify({ step: "waterSeededOneError", landId, err: rsp.errMsg }));
    return { syncValue, wateredCount: 0, waterDropTargetCount: waterBefore.count, waterDropConsumedAtMs: consumedAtMs, stopped: true };
  }

  let next = mergeLandSync(syncValue, rsp.value);
  let actualWateredCount = countActuallyWateredLands(syncValue, next, [landId]);
  if (actualWateredCount !== 1) {
    next = await refreshLand(ws, gsToken, next, "waterSeededOneVerifyRefresh");
    actualWateredCount = countActuallyWateredLands(syncValue, next, [landId]);
  }
  const targetCount = Math.max(0, waterBefore.count - actualWateredCount);
  next = actualWateredCount ? setWaterDropCount(next, targetCount, consumedAtMs) : next;
  console.log(JSON.stringify({
    step: "waterSeededOne",
    wateredBy: "water",
    landId,
    wateredCount: actualWateredCount,
    partial: actualWateredCount !== 1,
  }));
  return {
    syncValue: next,
    wateredCount: actualWateredCount,
    waterDropTargetCount: targetCount,
    waterDropConsumedAtMs: consumedAtMs,
    stopped: actualWateredCount !== 1,
  };
}

export function isNearMatureLandRow(row, now, thresholdMs) {
  const nextMs = row.nextTime ? Date.parse(row.nextTime) : 0;
  return row.state === 2 && nextMs > now && nextMs - now <= thresholdMs;
}

export function getNearMatureLandRows(
  syncValue,
  now = getResourceActionNowMs(syncValue),
  thresholdMs = getFreeSpeedUpThresholdMs(),
) {
  return getState(syncValue, now).land.rows.filter((row) => isNearMatureLandRow(row, now, thresholdMs));
}

export function shouldRunFinalGrowthCheck(syncValue, options = {}) {
  const now = getResourceActionNowMs(syncValue, options);
  const state = getState(syncValue, now);
  if (state.land.mature.length) return true;
  if (process.env.AUTO_SPEEDUP_FREE === "0") return false;

  const thresholdMs = getFreeSpeedUpThresholdMs();
  return state.land.rows.some((row) => isNearMatureLandRow(row, now, thresholdMs));
}

export async function speedUpNearMature(ws, gsToken, syncValue, options = {}) {
  if (process.env.AUTO_SPEEDUP_FREE === "0") return { syncValue, speedUp: false };
  const thresholdMs = getFreeSpeedUpThresholdMs();
  const now = getResourceActionNowMs(syncValue, options);
  const near = getNearMatureLandRows(syncValue, now, thresholdMs);
  if (!near.length) {
    console.log(JSON.stringify({ step: "speedUpFreeSkip", reason: "no-near-mature-land", thresholdSeconds: Math.floor(thresholdMs / 1000) }));
    return { syncValue, speedUp: false };
  }

  const rsp = await requestSync(ws, gsToken, "gs.usrLand.speedUpFree", {}, "Free speed-up failed");
  const next = mergeLandSync(syncValue, rsp.value);
  console.log(JSON.stringify({ step: "speedUpFree", nearCount: near.length, thresholdSeconds: Math.floor(thresholdMs / 1000) }));
  return { syncValue: next, speedUp: true };
}

export async function harvestMatureLands(ws, gsToken, syncValue, options = {}) {
  const state = getState(syncValue, getResourceActionNowMs(syncValue, options));
  const allMatureLandIds = state.recommendation.harvestLandIds;
  const matureLandIds = options.maxHarvestCount == null
    ? allMatureLandIds
    : allMatureLandIds.slice(0, Math.max(0, Math.floor(Number(options.maxHarvestCount) || 0)));
  if (!matureLandIds.length) {
    console.log(JSON.stringify({ step: "harvestMatureSkip", reason: "no-mature-land" }));
    return { syncValue, harvestedCount: 0 };
  }

  let next = syncValue;
  let harvestedCount = 0;
  let experienceBlocked = false;
  let blockedError = null;
  for (const landId of matureLandIds) {
    let raw;
    const landMap = next?.usrLandTot?.usrLand?.landMap || {};
    const landBefore = landMap[String(landId)] ?? landMap[landId] ?? null;
    const beforeHarvestSync = next;
    try {
      raw = await rawRequest(ws, gsToken, "gs.usrLand.harvest", { landId }, {
        requestContext: {
          experienceActionEvidence: {
            land: {
              landId,
              snapshot: landBefore == null
                ? null
                : stableSettlementSnapshot(landBefore),
            },
          },
        },
      });
    } catch (err) {
      if (!isExperienceActionBlockedError(err)) throw err;
      experienceBlocked = true;
      console.log(JSON.stringify({
        step: "harvestMature",
        requestedCount: matureLandIds.length,
        harvestedCount,
        experienceBlocked,
        blockedReason: err.experienceGuard?.reason || err.reason || "experience-action-blocked",
      }));
      blockedError = err;
      break;
    }
    const rsp = washResponse(raw);
    if (rsp.errMsg) {
      console.log(JSON.stringify({ step: "harvestMatureLandError", landId, err: rsp.errMsg }));
      continue;
    }
    harvestedCount++;
    next = mergeLandSync(next, rsp.value);
    // 实测记账（只本地累计，不发请求）：成功收获后用合并前后快照记录本次增量；回包无同步数据时只计次数。
    options.loopMeasurements?.recordHarvestAction?.({
      source: "land",
      iface: "gs.usrLand.harvest",
      cycle: options.cycle ?? options.loopMeasurements?.currentRound?.cycle ?? null,
      targets: [{ landId, flowerId: landBefore?.flowerId ?? null, level: landBefore?.lvl ?? null }],
      beforeSync: beforeHarvestSync,
      afterSync: next,
      observed: Boolean(rsp.value),
    });
  }
  console.log(JSON.stringify({
    step: "harvestMature",
    requestedCount: matureLandIds.length,
    harvestedCount,
    experienceBlocked,
  }));
  return { syncValue: next, harvestedCount, experienceBlocked, blockedError };
}

export function getFlowerUpgradeFingerprint(syncValue, candidate) {
  const eliteCount = getItemCount(syncValue, candidate.eliteId) ?? 0;
  return [
    candidate.flowerId,
    candidate.lvl,
    candidate.gldCost,
    candidate.eliteId,
    candidate.eliteCost,
    eliteCount,
  ].join(":");
}

export async function handleTimeCriticalGrowth(
  ws,
  gsToken,
  syncValue,
  label = "timeCriticalGrowth",
  options = {},
) {
  let next = syncValue;
  let speedUpFree = false;
  let harvestedCount = 0;
  const actionTimeOptions = {
    actionTime: resolveResourceActionTime(syncValue, options),
    ...(options.loopMeasurements ? { loopMeasurements: options.loopMeasurements } : {}),
  };

  if (process.env.AUTO_SPEEDUP_FREE !== "0" && getNearMatureLandRows(next, actionTimeOptions.actionTime.nowMs).length) {
    const speed = await speedUpNearMature(ws, gsToken, next, actionTimeOptions);
    next = speed.syncValue;
    speedUpFree = speed.speedUp;
    if (speed.speedUp) {
      next = await refreshLand(ws, gsToken, next, `${label}RefreshAfterSpeedUp`, { log: false });
    }
  }

  if (getState(next, actionTimeOptions.actionTime.nowMs).land.mature.length) {
    const harvested = await harvestMatureLands(ws, gsToken, next, actionTimeOptions);
    next = harvested.syncValue;
    harvestedCount = harvested.harvestedCount;
    if (harvested.harvestedCount) {
      next = await refreshLand(ws, gsToken, next, `${label}RefreshAfterHarvest`, { log: false });
    }
  }

  if (speedUpFree || harvestedCount) {
    console.log(JSON.stringify({
      step: label,
      speedUpFree,
      harvestedCount,
    }));
  }

  return {
    syncValue: next,
    speedUpFree,
    harvestedCount,
  };
}
