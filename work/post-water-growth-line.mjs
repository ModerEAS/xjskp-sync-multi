// 浇水后的催熟/收获步骤编排：从 inspect-garden-dryrun.mjs 原 runGrowthAfterWater 整块搬出。
// 只注入当轮依赖，不持模块级可变状态；runner 仍在主循环原声明位置每轮创建。
export function createPostWaterGrowthRunner({
  ws,
  gsToken,
  options,
  runCycleStep,
  refreshCycleState,
  speedUpNearMature,
  harvestMatureLands,
  refreshLand,
}) {
  return async (phase, startSync) => {
    let next = startSync;
    let speedResult = await runCycleStep(
      `${phase}SpeedUpFreeError`,
      { syncValue: next, speedUp: false },
      () => speedUpNearMature(ws, gsToken, next, options),
    );
    next = speedResult.syncValue;
    if (speedResult.speedUp) {
      next = await refreshCycleState(
        `${phase}RefreshAfterSpeedUpError`,
        next,
        () => refreshLand(ws, gsToken, next, `${phase}RefreshAfterSpeedUp`),
      );
    }

    let harvestResult = await runCycleStep(
      `${phase}HarvestMatureError`,
      { syncValue: next, harvestedCount: 0 },
      () => harvestMatureLands(ws, gsToken, next, options),
    );
    next = harvestResult.syncValue;
    if (harvestResult.harvestedCount) {
      next = await refreshCycleState(
        `${phase}RefreshAfterHarvestError`,
        next,
        () => refreshLand(ws, gsToken, next, `${phase}RefreshAfterHarvest`),
      );
    }
    return { syncValue: next, speedUp: speedResult.speedUp, harvestedCount: harvestResult.harvestedCount };
  };
}
