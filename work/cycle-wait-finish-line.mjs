// 等待/收尾共享线（2026-12-26 自 inspect-garden-dryrun.mjs 整体搬出）
//
// 内容（4 个生命周期共享函数）：
// - emitAutomationReady：启动就绪日志（同步）
// - writeExperienceGuardStopStatus：经验保护停机状态写入（同步；当前全仓 0 调用，原样保留）
// - waitWithOnlineHeartTick：循环间隔等待 + 在线心跳/资产同步/订单生成（async）
// - finalizeUserStopped：用户停止时的收尾（async；导出）
//
// 搬迁规矩：4 个函数体除 automationState → state 外逐字不变；尾参加 state（字面名、无默认值）；
// 状态实例只由主文件 createAutomationState() 创建一次，主文件同名薄壳把同一个对象传进去。

import path from "node:path";

import { isAccountCommandGateway } from "./account-command-gateway.mjs";
import { createAccountScheduler } from "./account-scheduler.mjs";
import {
  buildAutomationStoppedSummary,
  createUserStoppedError,
  isSessionExpiredError,
  isUserStoppedError,
  isWsRequestTimeoutError,
  throwIfAutomationStopped,
  wait,
} from "./automation-errors.mjs";
import {
  createExperienceGuardStopSummary,
  logExperienceGuardActionSkip,
  summarizeExperienceGuard,
} from "./automation-experience-guard-line.mjs";
import { createAutomationAccountCommandGateway } from "./automation-experience-guard-ws.mjs";
import {
  getAccountSnapshotIntervalMs,
  getAssetSyncIntervalMs,
  getOnlineHeartTickIntervalMs,
  remainingMs,
  rethrowGlobalAutomationError,
  waitForAutomationDelay,
} from "./automation-session-ws.mjs";
import { getCustomerOrderGenerationDuringWaitRetryIntervalMs, isCustomerOrderGenerationDuringWaitEnabled } from "./automation-settings-readers.mjs";
import { autoSubmitCustomerOrders } from "./customer-order-line.mjs";
import { refreshCustomerOrders } from "./customer-order-refresh.mjs";
import { CUSTOMER_ORDER_HEALTH_CHECK_INTERVAL_MS, createCustomerOrderScheduler } from "./customer-order-scheduler.mjs";
import { customerOrderGenerationErrorCategory, getCustomerOrderGenerationStatus } from "./customer-order-state.mjs";
import { mergeAccountGatewaySync } from "./game-protocol-gateway.mjs";
import { handleTimeCriticalGrowth } from "./garden-land-plant-line.mjs";
import { refreshAssetSync, refreshStatusSnapshot } from "./garden-land-refresh-line.mjs";
import { getWaterDropStatus } from "./garden-resource-status.mjs";
import { refreshOnlineState } from "./heartbeat-line.mjs";
import { getOrCreateLoopMeasurementsRuntime } from "./loop-measurements-runtime.mjs";
import { clearStatusDocumentContextCache, writeStatusDocuments } from "./status-document-store.mjs";
import { formatDateTime, loadFlowerNameMap } from "./status-format.mjs";

export function emitAutomationReadyWithState(syncValue, context = {}, state) {
  if (
    state.lastGardenArtifactCompletion
    && !state.lastGardenArtifactCompletion.complete
    && process.env.XJSKP_ASYNC_STATUS_WRITER !== "1"
  ) {
    return false;
  }
  const waterDrop = getWaterDropStatus(syncValue);
  const experienceGuard = summarizeExperienceGuard(syncValue);
  console.log(JSON.stringify({
    step: "automationReady",
    readyAt: new Date().toISOString(),
    action: process.env.ACTION || null,
    profileId: process.env.PROFILE_ID || null,
    statusJsonPath: process.env.STATUS_JSON_PATH || null,
    cycle: context.cycle || "startup",
    statusStep: context.step || "startupReady",
    waterDropCount: waterDrop.count,
    waterDropText: `${waterDrop.count}/${waterDrop.displayLimit}`,
    experienceGuardBlocked: experienceGuard.blocked,
  }));
  return true;
}

export function writeExperienceGuardStopStatusWithState(syncValue, { cycle = null, action = null, iface = null, step = "experienceGuardStop" } = {}, state) {
  const { err, experienceGuard, summary } = createExperienceGuardStopSummary(syncValue, { cycle, step });
  logExperienceGuardActionSkip({ cycle, action, iface, experienceGuard });
  writeStatusDocuments(syncValue, {
    step,
    cycle,
    summary,
  }, state);
  return err;
}

export async function waitWithOnlineHeartTickWithState(ws, gsToken, syncValue, totalMs, options = {}, state) {
  await throwIfAutomationStopped(options);
  if (!isAccountCommandGateway(ws)) {
    ws = createAutomationAccountCommandGateway(ws, gsToken, syncValue, options);
  }
  ws.observeSync(syncValue, {
    ...options,
    cycle: options.cycle ?? null,
  });
  let next = syncValue;
  const nowFn = options.nowFn || Date.now;
  // 实测记账：等待期心跳里的收获也要逐次记录；只挂在本地 options 上，不改变任何判定/默认值/请求。
  const loopMeasurements = getOrCreateLoopMeasurementsRuntime(state, { nowMs: nowFn() });
  options = { ...options, loopMeasurements };
  const waitFn = options.waitFn || wait;
  const statusWriter = options.statusWriter || writeStatusDocuments;
  const statusRefresher = options.statusRefresher || refreshStatusSnapshot;
  const assetSyncRefresher = options.assetSyncRefresher || refreshAssetSync;
  const growthHandler = options.growthHandler || handleTimeCriticalGrowth;
  const customerOrderRefresher = options.customerOrderRefresher || refreshCustomerOrders;
  const customerOrderProcessor = options.customerOrderProcessor || autoSubmitCustomerOrders;
  const flowerNames = options.flowerNames || loadFlowerNameMap();
  const authoritativeSnapshotIntervalMs = options.authoritativeSnapshotIntervalMs
    ?? (options.statusRefreshIntervalMs != null
      ? options.statusRefreshIntervalMs
      : getAccountSnapshotIntervalMs());
  const assetSyncIntervalMs = options.assetSyncIntervalMs ?? getAssetSyncIntervalMs();
  const customerOrderRetryIntervalMs = getCustomerOrderGenerationDuringWaitRetryIntervalMs();
  const scheduler = options.accountScheduler || createAccountScheduler({
    accountId: process.env.PROFILE_ID || null,
    nowFn,
  });
  const customerOrderScheduler = options.customerOrderScheduler || createCustomerOrderScheduler({
    accountId: process.env.PROFILE_ID || null,
    nowFn,
    retryIntervalMs: customerOrderRetryIntervalMs,
    healthCheckIntervalMs: CUSTOMER_ORDER_HEALTH_CHECK_INTERVAL_MS,
  });
  const startMs = nowFn();
  const endMs = startMs + Math.max(0, totalMs);
  if (authoritativeSnapshotIntervalMs > 0 && !scheduler.hasModule("authoritativeSnapshot")) {
    scheduler.defer("authoritativeSnapshot", authoritativeSnapshotIntervalMs, {
      nowMs: startMs,
      intervalMs: authoritativeSnapshotIntervalMs,
    });
  }
  if (assetSyncIntervalMs > 0 && !scheduler.hasModule("assetSync")) {
    scheduler.defer("assetSync", assetSyncIntervalMs, {
      nowMs: startMs,
      intervalMs: assetSyncIntervalMs,
    });
  }
  const onlineHeartTickIntervalMs = getOnlineHeartTickIntervalMs();
  if (!scheduler.hasModule("onlineHeartbeat")) {
    scheduler.defer("onlineHeartbeat", 0, {
      nowMs: startMs,
      intervalMs: onlineHeartTickIntervalMs,
    });
  }
  let lastCustomerOrderGenerationAttemptAtMs = 0;
  // 零延迟兜底（2026-12-09）：记录上一轮循环结束时的时钟，用来识别「这一轮什么都没推进」的空转。
  let lastLoopObservedMs = null;
  while (nowFn() < endMs) {
    await throwIfAutomationStopped(options);
    // 上一轮结束后时钟没有前进（waitMs 恰为 0 且没有任何动作推进时间）时，至少让出 1ms，
    // 否则会无限空转（注入假时钟时是死循环，真实时钟下是白烧 CPU 直到本周期结束）。
    // 第一轮不等待，所以「到期动作发生在 0ms」这类既有顺序与时间戳保持不变。
    if (lastLoopObservedMs != null && nowFn() <= lastLoopObservedMs) {
      await waitForAutomationDelay(1, { ...options, waitFn, delayNowFn: nowFn });
    }
    lastLoopObservedMs = nowFn();
    const nowMs = nowFn();
    const remainingMs = Math.max(0, endMs - nowMs);
    const heartDueInMs = scheduler.dueInMs("onlineHeartbeat", {
      intervalMs: onlineHeartTickIntervalMs,
      nowMs,
    });
    const authorityDueInMs = authoritativeSnapshotIntervalMs > 0
      ? scheduler.dueInMs("authoritativeSnapshot", { intervalMs: authoritativeSnapshotIntervalMs, nowMs })
      : Infinity;
    const assetSyncDueInMs = assetSyncIntervalMs > 0
      ? scheduler.dueInMs("assetSync", { intervalMs: assetSyncIntervalMs, nowMs })
      : Infinity;
    const customerGenerationStatus = getCustomerOrderGenerationStatus(next, {
      nowMs,
      timeAuthority: options.timeAuthority,
    });
    customerOrderScheduler.observeSync({
      nextGenTimeMs: customerGenerationStatus.nextGenTimeMs,
      nextGenTimeInvalid: customerGenerationStatus.nextGenTimeInvalid,
      nowMs: customerGenerationStatus.nowMs,
    });
    const customerOrderDueInMs = isCustomerOrderGenerationDuringWaitEnabled()
      ? customerOrderScheduler.dueInMs({
        actionTime: customerGenerationStatus,
        nowMs: customerGenerationStatus.nowMs,
        clockSource: customerGenerationStatus.clockSource,
        timeTrusted: customerGenerationStatus.timeTrusted,
        allowInitialGeneration: !customerOrderScheduler.snapshot().hasGenerated,
      })
      : Infinity;
    const waitMs = Math.min(
      remainingMs,
      heartDueInMs,
      authorityDueInMs,
      assetSyncDueInMs,
      customerOrderDueInMs,
    );
    if (waitMs > 0 || remainingMs <= 0) {
      await waitForAutomationDelay(waitMs, {
        ...options,
        waitFn,
        delayNowFn: nowFn,
      });
    }
    await throwIfAutomationStopped(options);
    const afterWaitMs = nowFn();
    if (afterWaitMs >= endMs) break;

    if (scheduler.isDue("onlineHeartbeat", {
      intervalMs: onlineHeartTickIntervalMs,
      nowMs: afterWaitMs,
    })) {
      const heart = await scheduler.runDue("onlineHeartbeat", {
        intervalMs: onlineHeartTickIntervalMs,
        nowMs: afterWaitMs,
        task: () => refreshOnlineState(ws, gsToken, next, "loopHeartTick", {
          nowMs: afterWaitMs,
          force: true,
        }, state),
      });
      if (heart.ran) next = heart.value;
    }

    let businessRefreshRan = false;
    const afterWaitGenerationStatus = getCustomerOrderGenerationStatus(next, {
      nowMs: afterWaitMs,
      timeAuthority: options.timeAuthority,
    });
    customerOrderScheduler.observeSync({
      nextGenTimeMs: afterWaitGenerationStatus.nextGenTimeMs,
      nextGenTimeInvalid: afterWaitGenerationStatus.nextGenTimeInvalid,
      nowMs: afterWaitGenerationStatus.nowMs,
    });
    const shouldGenerateCustomerOrderNow = isCustomerOrderGenerationDuringWaitEnabled()
      && customerOrderScheduler.dueInMs({
        actionTime: afterWaitGenerationStatus,
        nowMs: afterWaitGenerationStatus.nowMs,
        clockSource: afterWaitGenerationStatus.clockSource,
        timeTrusted: afterWaitGenerationStatus.timeTrusted,
        allowInitialGeneration: !customerOrderScheduler.snapshot().hasGenerated,
      }) <= 0;
    if (shouldGenerateCustomerOrderNow) {
      lastCustomerOrderGenerationAttemptAtMs = afterWaitMs;
      try {
        const generationResult = await customerOrderRefresher(
          ws,
          gsToken,
          next,
          "customerOrderGenDuringWait",
          {
            flowerNames,
            nowFn,
            customerOrderScheduler,
            returnGenerationResult: true,
            ...(Object.hasOwn(options, "orderCustomerNpcConfig")
              ? { orderCustomerNpcConfig: options.orderCustomerNpcConfig }
              : {}),
            ...(Object.hasOwn(options, "flowerArtConfig")
              ? { flowerArtConfig: options.flowerArtConfig }
              : {}),
          },
        );
        const generatedSync = generationResult?.syncValue || generationResult;
        next = generatedSync;
        businessRefreshRan = true;
        if (generationResult?.generated) {
          const processResult = await customerOrderProcessor(
            ws,
            gsToken,
            next,
            options.cycle ?? null,
            options.teamOrderRuntime || null,
            {
              ...options,
              flowerNames,
              nowFn,
              customerOrderScheduler,
              customerOrderGenerationAtMs: generationResult.generationAtMs,
            },
            state,
          );
          next = processResult?.syncValue || processResult || next;
          ws.observeSync(next, {
            cycle: options.cycle ?? null,
            customerOrderScheduler: customerOrderScheduler.snapshot(),
          });
          console.log(JSON.stringify({
            step: "customerOrderGenerationToAction",
            cycle: options.cycle ?? null,
            generatedOrderCount: generationResult.generatedOrderCount ?? 0,
            generationAtMs: generationResult.generationAtMs ?? null,
            firstActionAtMs: customerOrderScheduler.snapshot().firstActionAtMs,
            generationToFirstActionMs: customerOrderScheduler.snapshot().generationToFirstActionMs,
            generationToFirstActionRequestStartMs: customerOrderScheduler.snapshot().generationToFirstActionMs,
            latencyMetricBasis: customerOrderScheduler.snapshot().latencyMetricBasis,
            actionCount: processResult?.actionCount ?? 0,
            customerOrderScheduler: customerOrderScheduler.snapshot(),
          }));
          console.log(JSON.stringify({
            step: "customerOrderGenerationWaitReturnedEarly",
            cycle: options.cycle ?? null,
            reason: "generated-order-processed",
            returnedAtMs: nowFn(),
            generationAtMs: generationResult.generationAtMs ?? null,
            latencyMetricBasis: customerOrderScheduler.snapshot().latencyMetricBasis,
            customerOrderScheduler: customerOrderScheduler.snapshot(),
          }));
          return next;
        }
      } catch (err) {
        if (isSessionExpiredError(err) || isWsRequestTimeoutError(err) || isUserStoppedError(err)) throw err;
        console.log(JSON.stringify({
          step: "customerOrderGenDuringWaitError",
          cycle: options.cycle ?? null,
          category: customerOrderGenerationErrorCategory(err),
          message: err.message,
        }));
      }
    }

    let authoritativeSnapshotRan = false;
    if (
      authoritativeSnapshotIntervalMs > 0
      && scheduler.isDue("authoritativeSnapshot", {
        intervalMs: authoritativeSnapshotIntervalMs,
        nowMs: afterWaitMs,
      })
    ) {
      try {
        next = await scheduler.getAuthoritativeSnapshot({
          currentValue: next,
          intervalMs: authoritativeSnapshotIntervalMs,
          nowMs: afterWaitMs,
          refresher: (current) => statusRefresher(
            ws,
            gsToken,
            current,
            "loopAuthoritativeSnapshot",
          ),
        });
        authoritativeSnapshotRan = true;
        businessRefreshRan = true;
        ws.observeSync(next, { cycle: options.cycle ?? null });
        const growth = await growthHandler(
          ws,
          gsToken,
          next,
          "loopTimeCriticalGrowth",
          options,
        );
        next = mergeAccountGatewaySync(growth.syncValue, ws.getSyncValue());
      } catch (err) {
        rethrowGlobalAutomationError(err);
        const summary = {
          ...(options.summary || {}),
          accountScheduler: scheduler.snapshot(),
          customerOrderScheduler: customerOrderScheduler.snapshot(),
          loopError: err.message,
          loopErrorAt: formatDateTime(new Date(afterWaitMs)),
        };
        console.log(JSON.stringify({
          step: "loopStatusRefreshError",
          cycle: options.cycle ?? null,
          message: err.message,
        }));
        statusWriter(next, {
          step: "loopStatusRefreshError",
          cycle: options.cycle ?? null,
          summary,
          flowerNames,
          log: false,
        }, state);
      }
    }

    if (
      assetSyncIntervalMs > 0
      && scheduler.isDue("assetSync", { intervalMs: assetSyncIntervalMs, nowMs: afterWaitMs })
    ) {
      if (authoritativeSnapshotRan) {
        scheduler.markRun("assetSync", {
          atMs: afterWaitMs,
          intervalMs: assetSyncIntervalMs,
        });
      } else {
        try {
          const assetSync = await scheduler.runDue("assetSync", {
            intervalMs: assetSyncIntervalMs,
            nowMs: afterWaitMs,
            task: () => assetSyncRefresher(ws, gsToken, next, "assetSync"),
          });
          if (assetSync.ran) {
            next = assetSync.value;
            businessRefreshRan = true;
          }
        } catch (err) {
          if (isSessionExpiredError(err) || isWsRequestTimeoutError(err) || isUserStoppedError(err)) throw err;
          console.log(JSON.stringify({
            step: "assetSyncError",
            cycle: options.cycle ?? null,
            message: err.message,
          }));
        }
      }
    }

    if (businessRefreshRan) {
      try {
        await statusWriter(next, {
          step: authoritativeSnapshotRan ? "loopStatusRefresh" : "loopStatusProjection",
          cycle: options.cycle ?? null,
          statusMode: "loop-refresh",
          summary: {
            ...(options.summary || {}),
            accountScheduler: scheduler.snapshot(),
            customerOrderScheduler: customerOrderScheduler.snapshot(),
          },
          flowerNames,
          log: false,
        }, state);
      } catch (err) {
        rethrowGlobalAutomationError(err);
        const summary = {
          ...(options.summary || {}),
          customerOrderScheduler: customerOrderScheduler.snapshot(),
          loopError: err.message,
          loopErrorAt: formatDateTime(new Date(afterWaitMs)),
        };
        console.log(JSON.stringify({
          step: "loopStatusRefreshError",
          cycle: options.cycle ?? null,
          message: err.message,
        }));
        statusWriter(next, {
          step: "loopStatusRefreshError",
          cycle: options.cycle ?? null,
          summary,
          flowerNames,
          log: false,
        }, state);
      }
    }
  }
  ws.observeSync(next, { cycle: options.cycle ?? null });
  return next;
}

export async function finalizeUserStoppedWithState(syncValue, teamOrderRuntime, options = {}, state) {
  if (typeof teamOrderRuntime?.finalizeUserStop === "function") {
    await teamOrderRuntime.finalizeUserStop(syncValue);
  } else {
    teamOrderRuntime?.requestStop("user-stop");
    await teamOrderRuntime?.flush();
  }
  writeStatusDocuments(syncValue, {
    step: "userStopped",
    cycle: options.cycle ?? null,
    summary: buildAutomationStoppedSummary(createUserStoppedError(), {
      cycle: options.cycle ?? null,
      step: "userStopped",
    }),
  }, state);
  clearStatusDocumentContextCache(process.env.STATUS_JSON_PATH || path.join(
    process.env.STATUS_DOC_DIR || "outputs",
    "garden-status.json",
  ), state);
}
