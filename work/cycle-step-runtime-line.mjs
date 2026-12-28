// 周期步骤执行器：只负责一次步骤结果的采纳、健康记账顺序、顾客订单到期事件与错误边界。
// syncValue 仍归主循环所有，本模块只经 getSyncValue/setSyncValue 读写同一个绑定。

export function createCycleStepRuntime({
  cycle,
  moduleHealth,
  loopMeasurements,
  recordCycleError,
  processCustomerOrderDueEvent,
  getSyncValue,
  setSyncValue,
}) {
  const isCycleSyncValue = (value) => Boolean(
    value
    && typeof value === "object"
    && (
      Object.hasOwn(value, "$usrTot")
      || Object.hasOwn(value, "usrLandTot")
      || Object.hasOwn(value, "orderCustomerTot")
      || Object.hasOwn(value, "orderFlowerTot")
    )
  );
  const adoptCycleStepSync = (result) => {
    const candidate = result?.syncValue || (isCycleSyncValue(result) ? result : null);
    if (candidate) {
      setSyncValue(candidate);
      // 实测记账：每个步骤采纳新同步后只做本地比较（卡获得/观察日），不发请求。
      loopMeasurements.observe(candidate, { cycle, source: "cycle-step" });
    }
    return candidate;
  };
  const runCycleStep = async (errorStep, fallback, fn, stepOptions = {}) => {
    const manageHealth = stepOptions.manageHealth !== false;
    if (manageHealth) moduleHealth?.begin?.(errorStep, { cycle });
    try {
      let result = await fn();
      adoptCycleStepSync(result);
      if (manageHealth) moduleHealth?.success?.(errorStep, { cycle });
      if (errorStep !== "customerOrderSubmitError") {
        const syncBeforeCustomerOrderEvent = getSyncValue();
        try {
          await processCustomerOrderDueEvent(errorStep);
        } catch (err) {
          recordCycleError("customerOrderSchedulerEventError", err);
        }
        if (getSyncValue() !== syncBeforeCustomerOrderEvent) {
          result = result && typeof result === "object" && Object.hasOwn(result, "syncValue")
            ? { ...result, syncValue: getSyncValue() }
            : isCycleSyncValue(result)
              ? getSyncValue()
              : result;
          loopMeasurements.observe(getSyncValue(), { cycle, source: "cycle-step", step: "customerOrderDueEvent" });
        }
      }
      return result;
    } catch (err) {
      recordCycleError(errorStep, err);
      return fallback;
    }
  };
  return { runCycleStep };
}
