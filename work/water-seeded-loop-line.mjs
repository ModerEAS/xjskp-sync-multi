// 浇水后已种土地的分组推进：从 inspect-garden-dryrun 原样外搬的步骤编排。

export function createWaterSeededUntilBlockedRunner({
  ws, gsToken, cycle, runCycleStep, refreshCycleState, refreshLand,
  waterSeededLandGroup, setWaterDropCount, runGrowthAfterWater,
  waterStateTrace, getState, getWaterDropStatus, getSeededLandGroup,
  PLANT_LAND_GROUP_SIZE,
}) {
  return async (phase, initialSyncValue) => {
    let next = initialSyncValue;
    let totalWateredCount = 0;
    let speedUp = false;
    let harvestedCount = 0;
    const maxPasses = Math.max(1, getState(next).land.total || 1);
    const attemptedGroupKeys = new Set();
    for (let pass = 1; pass <= maxPasses; pass++) {
      const passState = getState(next);
      const seeded = passState.land.rows.find((row) => {
        if (row.state !== 1) return false;
        const group = getSeededLandGroup(next, row.landId);
        return !attemptedGroupKeys.has(group.groupKey);
      });
      const passWaterDrop = getWaterDropStatus(next);
      if (!seeded) break;
      const seededGroup = getSeededLandGroup(next, seeded.landId);
      if (false && seededGroup.requiredWaterCount > 0 && passWaterDrop.count < seededGroup.requiredWaterCount) {
        console.log(JSON.stringify({
          step: "waterSeededGroupSkip",
          phase,
          reason: "waiting-water-for-seeded-land-group",
          reasonText: "水滴不足，等待足够浇完整组已种土地后再继续",
          landId: Number(seeded.landId),
          groupKey: seededGroup.groupKey,
          groupIndex: seededGroup.groupIndex,
          groupStartId: seededGroup.groupStartId,
          groupEndId: seededGroup.groupEndId,
          actualGroupSize: seededGroup.actualGroupSize,
          maxGroupSize: PLANT_LAND_GROUP_SIZE,
          seededLandIds: seededGroup.seededLandIds,
          seededLandCount: seededGroup.seededLandIds.length,
          requiredWaterCount: seededGroup.requiredWaterCount,
          waterDropCount: passWaterDrop.count,
        }));
        break;
      }
      attemptedGroupKeys.add(seededGroup.groupKey);
      const watered = await runCycleStep(
        `${phase}Error`,
        { syncValue: next, wateredCount: 0, stopped: true },
        () => waterSeededLandGroup(ws, gsToken, next, seededGroup, { phase }),
      );
      waterStateTrace("group-returned", cycle, watered.syncValue);
      next = watered.syncValue;
      waterStateTrace("group-assigned", cycle, next);
      if (!watered.wateredCount) break;
      totalWateredCount += watered.wateredCount;
      next = await refreshCycleState(
        `${phase}RefreshError`,
        next,
        () => refreshLand(ws, gsToken, next, `${phase}Refresh`),
      );
      waterStateTrace("refresh-returned", cycle, next);
      waterStateTrace("before-local-set-water-count", cycle, next);
      next = setWaterDropCount(next, watered.waterDropTargetCount, watered.waterDropConsumedAtMs);
      waterStateTrace("after-local-set-water-count", cycle, next);
      const growth = await runGrowthAfterWater(`${phase}PostWater`, next);
      waterStateTrace("growth-returned", cycle, growth.syncValue);
      next = growth.syncValue;
      waterStateTrace("growth-assigned", cycle, next);
      speedUp = speedUp || growth.speedUp;
      harvestedCount += growth.harvestedCount || 0;
      if (watered.stopped) break;
    }
    return { syncValue: next, wateredCount: totalWateredCount, speedUp, harvestedCount };
  };
}
