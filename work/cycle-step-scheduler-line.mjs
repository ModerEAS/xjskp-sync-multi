// 调度步骤包装器：提取 runScheduledCycleStep 原块，行为与原文件逐字一致。
// 无模块级状态；accountScheduler/runCycleStep 由本轮主循环在创建时按原引用传入。

export function createScheduledCycleStepRunner({ accountScheduler, runCycleStep }) {
  return async (
    moduleName,
    intervalMs,
    errorStep,
    fallback,
    fn,
    stepOptions = {},
  ) => {
    if (!accountScheduler) return runCycleStep(errorStep, fallback, fn, stepOptions);
    const scheduled = await accountScheduler.runDue(moduleName, {
      intervalMs,
      task: () => runCycleStep(errorStep, fallback, fn, stepOptions),
    });
    if (scheduled.ran) return scheduled.value;
    return fallback;
  };
}
