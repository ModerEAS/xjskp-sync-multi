// 顾客订单到期事件控制器：拥有每轮 inFlight 单布尔；同步游标仍由主循环通过 get/set 显式提供。
// 本模块不 import 任何业务模块，行为顺序只依赖显式注入的函数/对象。

export function createCustomerOrderDueEventHandler({
  ws,
  gsToken,
  cycle,
  options,
  flowerNames,
  teamOrderRuntime,
  customerOrderScheduler,
  recordCycleError,
  automationState,
  getSyncValue,
  setSyncValue,
  isCustomerOrderGenerationDuringWaitEnabled,
  getCustomerOrderTimeContext,
  getCustomerOrderNextGenTimeMs,
  autoSubmitCustomerOrders,
}) {
  let customerOrderDueEventInFlight = false;
  const processCustomerOrderDueEvent = async (trigger) => {
    if (
      customerOrderDueEventInFlight
      || !isCustomerOrderGenerationDuringWaitEnabled()
    ) return;
    const timeContext = getCustomerOrderTimeContext(getSyncValue(), options);
    const currentNextGenTimeMs = getCustomerOrderNextGenTimeMs(getSyncValue());
    customerOrderScheduler.observeSync({
      nextGenTimeMs: Number.isFinite(currentNextGenTimeMs) ? currentNextGenTimeMs : null,
      nextGenTimeInvalid: Number.isNaN(currentNextGenTimeMs),
      nowMs: timeContext.nowMs,
    });
    const before = customerOrderScheduler.snapshot();
    if (before.nextGenTimeMs == null || before.awaitingNextGenTime) return;
    const dueInMs = customerOrderScheduler.dueInMs({
      actionTime: timeContext,
      nowMs: timeContext.nowMs,
      clockSource: timeContext.clockSource,
      timeTrusted: timeContext.timeTrusted,
      allowInitialGeneration: false,
    });
    if (dueInMs > 0 || dueInMs === Infinity) return;

    customerOrderDueEventInFlight = true;
    try {
      console.log(JSON.stringify({
        step: "customerOrderDueEvent",
        event: "customer-order-next-generation-due",
        trigger,
        dueInMs,
        nowMs: timeContext.nowMs,
        localNowMs: timeContext.localNowMs,
        timeTrusted: timeContext.timeTrusted,
        clockSource: timeContext.clockSource,
        timeAuthorityReason: timeContext.timeAuthorityReason,
        nextGenTimeMs: before.nextGenTimeMs,
        dueAtMs: before.dueAtMs,
        customerOrderScheduler: before,
      }));
      const processed = await autoSubmitCustomerOrders(
        ws,
        gsToken,
        getSyncValue(),
        cycle,
        teamOrderRuntime,
        {
          ...options,
          flowerNames,
          customerOrderScheduler,
          recordCycleError,
        },
        automationState,
      );
      setSyncValue(processed?.syncValue || getSyncValue());
      console.log(JSON.stringify({
        step: "customerOrderDueEventHandled",
        event: "customer-order-next-generation-processed",
        trigger,
        actionCount: processed?.actionCount || 0,
        generationToFirstActionMs: customerOrderScheduler.snapshot().generationToFirstActionMs,
        generationToFirstActionRequestStartMs: customerOrderScheduler.snapshot().generationToFirstActionMs,
        latencyMetricBasis: customerOrderScheduler.snapshot().latencyMetricBasis,
        customerOrderScheduler: customerOrderScheduler.snapshot(),
      }));
    } finally {
      customerOrderDueEventInFlight = false;
    }
  };
  return { processCustomerOrderDueEvent };
}
