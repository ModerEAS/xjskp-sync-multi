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

// 浇水后生长累计器：状态实例归当轮 runGardenCycle 所有，这里只定义形状与纯 transition。
export function createPostWaterGrowthTracker(syncValue) {
  return { syncValue, speedUp: false, harvestedCount: 0 };
}

// 原 mergePostWaterGrowth 的 runner 路径：speedUp 保持原值语义（不 Boolean 化）。
export function recordPostWaterGrowth(state, growth) {
  return {
    syncValue: growth.syncValue,
    speedUp: state.speedUp || growth.speedUp,
    harvestedCount: state.harvestedCount + (growth.harvestedCount || 0),
  };
}

// 原 fill 路径直改：保留 Boolean(fill.speedUp) 的归一化差异。
export function recordFillWaterGrowth(state, fillWatered) {
  return {
    syncValue: fillWatered.syncValue,
    speedUp: state.speedUp || Boolean(fillWatered.speedUp),
    harvestedCount: (state.harvestedCount || 0) + (fillWatered.harvestedCount || 0),
  };
}
