// 常规自动循环 driver（第 29 批，2026-12-26，task-253 rev42）。
//
// 从 work/inspect-garden-dryrun.mjs 的 mainInternal 整段搬出（原 2449–2595，147 行）：
//   ACTION ∈ auto-loop/loop/watch → 建调度器与运行态 → 每轮 ensureMailList → runGardenCycle →
//   错误分支（用户停止/会话或经验停止/WS 超时重连/其它）→ sleep+waitWithOnlineHeartTick → flush。
//   原块 3 个 return; 改为 return true;，末尾补 return false;（ACTION 不命中时主文件继续后续分支）。
//
// 约束：
//   - 逐行搬出；仅 3 处 automationState→state（尾参，字面名、无默认值，不给默认、不建新状态）、3 处 return 布尔化。
//   - ws/gsToken/syncValue 的局部重赋值只在本 driver 内；返回 true 后主文件立即 return，不再使用旧 locals。
//   - 主文件本地依赖（runGardenCycle、waitWithOnlineHeartTick、finalizeUserStopped）经 context 注入，
//     状态仍由主文件薄壳捕获；其余业务/纯函数从各自模块直接 import。

import { createAccountScheduler } from "./account-scheduler.mjs";
import {
  buildAutomationStoppedSummary,
  isExperienceGuardError,
  isSessionExpiredError,
  isUserStoppedError,
  isWsRequestTimeoutError,
} from "./automation-errors.mjs";
import { getCustomerOrderGenerationDuringWaitRetryIntervalMs } from "./automation-settings-readers.mjs";
import { waitForAutomationDelay } from "./automation-session-ws.mjs";
import {
  CUSTOMER_ORDER_HEALTH_CHECK_INTERVAL_MS,
  createCustomerOrderScheduler,
} from "./customer-order-scheduler.mjs";
import { reopenGameWsSessionWithRetry } from "./game-ws-session-line.mjs";
import { createSpecialOrderRefreshState } from "./garden-special-order-refresh.mjs";
import { createTeamOrderSessionRuntime } from "./garden-team-order-runtime.mjs";
import {
  getLoopIntervalConfig,
  getLoopSleepSeconds,
} from "./loop-interval.mjs";
import { ensureMailList } from "./mail-line.mjs";
import { getActiveRequestQueue } from "./request-queue.mjs";
import { formatDateTime } from "./status-format.mjs";
import { writeStatusDocuments } from "./status-document-store.mjs";

export async function runRegularAutoLoopDriver(context, state) {
  let { ws, gsToken, syncValue } = context;
  const {
    options,
    gsInfo,
    gsLoginArg,
    runGardenCycle,
    waitWithOnlineHeartTick,
    finalizeUserStopped,
  } = context;
  const repeatedBusinessRejectionBreaker = context.repeatedBusinessRejectionBreaker || null;
  if (["auto-loop", "loop", "watch"].includes(process.env.ACTION)) {
    const intervalConfig = getLoopIntervalConfig(process.env);
    const maxCycles = Math.max(0, Number(process.env.MAX_CYCLES || 0));
    const teamOrderRuntime = createTeamOrderSessionRuntime(syncValue, options);
    const accountData = syncValue?.$usrTot?.data || syncValue?.$usrTot?.usr || {};
    const accountScheduler = options.accountScheduler || createAccountScheduler({
      accountId: process.env.PROFILE_ID || accountData.id || accountData.uid || null,
      nowFn: options.schedulerNowFn || Date.now,
    });
    const customerOrderScheduler = options.customerOrderScheduler || createCustomerOrderScheduler({
      nowFn: options.schedulerNowFn || Date.now,
      retryIntervalMs: getCustomerOrderGenerationDuringWaitRetryIntervalMs(),
      healthCheckIntervalMs: CUSTOMER_ORDER_HEALTH_CHECK_INTERVAL_MS,
    });
    const specialOrderRefreshState = createSpecialOrderRefreshState();
    let cycle = 0;
    console.log(JSON.stringify({ step: "loopIntervalConfig", ...intervalConfig }));
    try {
      while (!maxCycles || cycle < maxCycles) {
        cycle++;
        // RQ-3：每轮开始清零单轮发送计数/预算（否则跨轮累计）；策略本身默认 0 不改行为。
        getActiveRequestQueue()?.beginCycle();
        const heldBeforeCycle = repeatedBusinessRejectionBreaker?.isOpen?.() === true;
        if (heldBeforeCycle) {
          console.log(JSON.stringify({ step: "businessRejectionBreakerHeld", cycle, ...repeatedBusinessRejectionBreaker.snapshot() }));
        }
        let retryAfterReconnect = false;
        try {
          if (!heldBeforeCycle) {
            // 邮件列表不在登录同步包里：每轮开始前补拉一次（10 分钟最多一次）。
            // 放在周期外，runGardenCycle 本身不多发请求；拉到 mailTot 后周期内只读账本。
            syncValue = await ensureMailList(ws, gsToken, syncValue, cycle, {}, state);
            syncValue = await runGardenCycle(ws, gsToken, syncValue, cycle, {
              teamOrderRuntime,
              accountScheduler,
              customerOrderScheduler,
              specialOrderRefreshState,
            });
          }
        } catch (err) {
          console.log(JSON.stringify({ step: "cycleError", cycle, message: err.message }));
          if (isUserStoppedError(err)) {
            await finalizeUserStopped(syncValue, teamOrderRuntime, { cycle });
            return true;
          }
          const summary = {
            ...(isSessionExpiredError(err) || isExperienceGuardError(err)
              ? buildAutomationStoppedSummary(err, { cycle, step: "cycleError" })
              : {
                  loopError: err.message,
                  loopErrorAt: formatDateTime(new Date()),
                }),
            customerOrderScheduler: customerOrderScheduler.snapshot(),
          };
          writeStatusDocuments(syncValue, {
            step: "cycleError",
            cycle,
            summary,
          }, state);
          if (isSessionExpiredError(err) || isExperienceGuardError(err)) throw err;
          if (isWsRequestTimeoutError(err)) {
            retryAfterReconnect = true;
            const reopened = await reopenGameWsSessionWithRetry({
              ...options,
              ws,
              gsInfo,
              gsLoginArg,
              syncValue,
              cycle,
              reason: err.message,
            });
            const reopenedSyncValue = {
              ...reopened.syncValue,
              $flowerRackRecommendations: syncValue.$flowerRackRecommendations,
            };
            await ws.replaceTransport(reopened.ws, {
              token: reopened.gsToken,
              syncValue: reopenedSyncValue,
              context: { cycle },
            });
            gsToken = reopened.gsToken;
            syncValue = reopenedSyncValue;
          }
        }
        if (maxCycles && cycle >= maxCycles) break;
        if (retryAfterReconnect) {
          console.log(JSON.stringify({ step: "loopReconnectRetry", cycle, seconds: 0 }));
          continue;
        }
        const sleepSeconds = getLoopSleepSeconds(process.env);
        console.log(JSON.stringify({ step: "loopSleep", cycle, seconds: sleepSeconds, intervalMode: intervalConfig.mode }));
        try {
          if (repeatedBusinessRejectionBreaker?.isOpen?.() === true) {
            // 已打开的熔断期间不调用在线心跳/资产刷新：只做既有纯等待，绝不为观察再发探测。
            await waitForAutomationDelay(sleepSeconds * 1000, options);
          } else {
            syncValue = await waitWithOnlineHeartTick(ws, gsToken, syncValue, sleepSeconds * 1000, {
              ...options,
              cycle,
              accountScheduler,
              customerOrderScheduler,
            });
          }
        } catch (err) {
          console.log(JSON.stringify({ step: "loopWaitError", cycle, message: err.message }));
          if (isUserStoppedError(err)) {
            await finalizeUserStopped(syncValue, teamOrderRuntime, { cycle });
            return true;
          }
          const summary = {
            ...(isSessionExpiredError(err) || isExperienceGuardError(err)
              ? buildAutomationStoppedSummary(err, { cycle, step: "loopWaitError" })
              : {
                  loopError: err.message,
                  loopErrorAt: formatDateTime(new Date()),
                }),
            customerOrderScheduler: customerOrderScheduler.snapshot(),
          };
          writeStatusDocuments(syncValue, {
            step: "loopWaitError",
            cycle,
            summary,
          }, state);
          if (isSessionExpiredError(err) || isExperienceGuardError(err)) throw err;
          if (!isWsRequestTimeoutError(err)) throw err;
          const reopened = await reopenGameWsSessionWithRetry({
            ...options,
            ws,
            gsInfo,
            gsLoginArg,
            syncValue,
            cycle,
            reason: err.message,
          });
          const reopenedSyncValue = {
            ...reopened.syncValue,
            $flowerRackRecommendations: syncValue.$flowerRackRecommendations,
          };
          await ws.replaceTransport(reopened.ws, {
            token: reopened.gsToken,
            syncValue: reopenedSyncValue,
            context: { cycle },
          });
          gsToken = reopened.gsToken;
          syncValue = reopenedSyncValue;
          console.log(JSON.stringify({ step: "loopReconnectRetry", cycle, seconds: 0 }));
        }
      }
      await teamOrderRuntime.flush();
      await waitForAutomationDelay(100, options);
    } catch (err) {
      if (!isUserStoppedError(err)) throw err;
      await finalizeUserStopped(syncValue, teamOrderRuntime, { cycle });
    } finally {
      ws.close();
    }
    return true;
  }
  return false;
}
