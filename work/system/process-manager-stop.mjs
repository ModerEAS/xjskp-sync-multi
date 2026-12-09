import path from "node:path";
import { writeAutomationStopRequest } from "../automation-stop.mjs";
import { inflightPath, readInflightFreshness } from "../automation-inflight.mjs";
import { STARTUP_NOT_READY_MESSAGE } from "./process-manager-env.mjs";
import { buildAutomationStartError, buildLastTaskExit, buildOperatorStop, buildShutdownStop, buildStopReport, delay, summarizeActive, summarizePersistedTask, summarizePersistenceWarning, waitForDrain, waitForExit, waitForGracefulExit, writeStopReport } from "./process-manager-helpers.mjs";
import { readLastTaskExit } from "./runtime-lock.mjs";

// 强杀之后等 exit 事件落账的固定宽限（杀完不立刻返回，避免「进程其实还在，账本已清」）。
const KILL_EXIT_WAIT_MS = 500;

// 分阶段优雅停止（2026-12-09 优雅停止，spec: docs/specs/2026-12-09-graceful-stop/）：
//   ① 软停：写停止标记，等子进程做完当前动作、在动作边界自己退出；
//      基础期 gracefulStopMs（默认 2000ms，老默认值不变）；只要还检测到**新鲜的在途请求记录**，
//      就继续等，总时长不超过 gracefulStopDrainMs（默认 30000ms，覆盖一个 20 秒 WS 超时）。
//   ② 硬停：给 worker 发 {type:"stop"}（触发 abort，只打断剩余等待），再等 gracefulStopHardMs。
//      进程模式没有可发的优雅信号，只能干等（记录 signal:"none"）。
//   ③ 强杀：worker.terminate() / killProcessFn()，再等最多 500ms 让 exit 落账。
// 只有「用户停止 / 控制台关闭」走三阶段；看门狗卡死与启动失败清理维持立即终止。
export function createStop(ctx) {
  const {
    runtimeDir,
    runtimeMode,
    killProcessFn,
    startupConfirmMs,
    now,
    loadProcessesFresh,
    systemOperationCoordinator,
    activeRuns,
    recentExits,
    desiredRunStore,
    gracefulStopMs,
    gracefulStopDrainMs,
    gracefulStopHardMs,
    stopPhaseLogger,
    warnFn,
  } = ctx;

  function logStopPhase(payload) {
    try {
      stopPhaseLogger?.({ step: "stopPhase", at: now().toISOString(), ...payload });
    } catch {}
  }

  function triggerOf(stopOptions) {
    return stopOptions?.preserveDesiredState ? "shutdown" : "user";
  }

  function isProfileInflightFresh(profileId) {
    return async () => {
      try {
        const freshness = await readInflightFreshness(
          inflightPath(runtimeDir, profileId),
          { now: () => now() },
        );
        return freshness.fresh === true;
      } catch {
        return false;
      }
    };
  }

  async function writeStopReportSafely(report) {
    try {
      await writeStopReport(runtimeDir, report);
    } catch (err) {
      warnFn?.(JSON.stringify({
        step: "stopReportWriteFailed",
        message: err?.message || String(err),
      }));
    }
  }

  async function stop(profileId = null, stopOptions = {}) {
    if (profileId == null) {
      const statuses = await ctx.getPersistedActiveStatuses(await loadProcessesFresh());
      const desiredRecords = await desiredRunStore.list();
      const ids = new Set([
        ...Array.from(activeRuns.keys()),
        ...statuses.filter((status) => status.exists && status.task?.profileId).map((status) => status.task.profileId),
        ...desiredRecords.map((record) => record.profileId),
      ]);
      const stoppedTasks = [];
      for (const id of ids) {
        const result = await stopProfile(id, stopOptions);
        if (result.stopped) stoppedTasks.push(result);
      }
      await writeStopReportSafely(buildStopReport({
        scope: "all",
        trigger: triggerOf(stopOptions),
        results: stoppedTasks,
        now,
      }));
      return {
        stopped: stoppedTasks.length > 0,
        count: stoppedTasks.length,
        stoppedTasks,
      };
    }
    const singleResult = await stopProfile(profileId, stopOptions);
    await writeStopReportSafely(buildStopReport({
      scope: "profile",
      trigger: triggerOf(stopOptions),
      results: [singleResult],
      now,
    }));
    return singleResult;
  }

  async function stopProfile(profileId, stopOptions = {}) {
    const systemReservation = systemOperationCoordinator?.reserveRuntimeTransition
      ? await systemOperationCoordinator.reserveRuntimeTransition(profileId, "stop")
      : null;
    try {
      ctx.cancelRecovery(profileId);
      let result = null;
      let stopError = null;
      try {
        result = await stopOne(profileId, stopOptions);
      } catch (err) {
        stopError = err;
      }
      const desiredOutcome = await ctx.stopDesiredRunSafely(profileId, stopOptions);
      if (stopError) throw stopError;
      const summary = desiredOutcome.stopped && !result.stopped
        ? {
          stopped: true,
          profileId,
          reason: stopOptions.preserveDesiredState ? "system-shutdown" : "desired-state-stopped",
        }
        : result;
      return desiredOutcome.error
        ? { ...summary, persistenceWarning: summarizePersistenceWarning(desiredOutcome.error) }
        : summary;
    } finally {
      systemReservation?.release();
    }
  }

  async function stopLegacy() {
    const processes = await loadProcessesFresh();
    const stoppedProcesses = await stopLegacyProcesses(processes);
    return {
      stopped: stoppedProcesses.length > 0,
      count: stoppedProcesses.length,
      stoppedProcesses,
    };
  }

  async function stopLegacyProcesses(processes) {
    const statuses = await ctx.getPersistedActiveStatuses(processes);
    const legacyProcesses = ctx.detectLegacy(processes, ctx.getManagedPids(statuses, processes));
    const stoppedProcesses = [];
    for (const item of legacyProcesses) {
      await killProcessFn(item.pid);
      stoppedProcesses.push(item);
    }
    return stoppedProcesses;
  }

  async function confirmStartup(run) {
    if (!startupConfirmMs) {
      await ctx.markStartupConfirmed(run);
      return summarizeActive(run);
    }
    let onExit = null;
    const exitPromise = new Promise((resolve) => {
      if (run.finalized || run.exitCode != null || run.signal) {
        resolve("exit");
        return;
      }
      onExit = () => resolve("exit");
      run.handle.once("exit", onExit);
    });
    const readyPromise = run.readyAt ? Promise.resolve("ready") : run.readyPromise.then(() => "ready");
    const timerPromise = delay(startupConfirmMs).then(() => "timer");
    const result = await Promise.race([readyPromise, exitPromise, timerPromise]);
    if (result !== "exit" && onExit && run.handle.off) run.handle.off("exit", onExit);

    await ctx.settlePendingExits();
    if (result === "ready" || run.readyAt) {
      await ctx.markStartupConfirmed(run);
      return summarizeActive(run);
    }
    if (result === "exit" || run.finalized || run.exitCode != null || run.signal) {
      const exit = run.exitRecord || recentExits.get(run.profileId) || await readLastTaskExit(runtimeDir, run.profileId);
      throw buildAutomationStartError(run.profileId, exit || buildLastTaskExit(run));
    }

    const status = await ctx.getPersistedActive(await loadProcessesFresh(), run.profileId);
    if (!status.healthy) {
      const exit = recentExits.get(run.profileId) || await readLastTaskExit(runtimeDir, run.profileId);
      if (exit?.startedAt === run.startedAt) throw buildAutomationStartError(run.profileId, exit);
      throw buildAutomationStartError(run.profileId, {
        profileId: run.profileId,
        mode: run.mode,
        runtimeMode: run.runtimeMode || "process",
        pid: run.pid,
        threadId: run.threadId ?? null,
        statusDir: run.statusDir,
        logDir: run.logDir,
        logPath: run.logPath,
        startedAt: run.startedAt,
        exitedAt: null,
        exitCode: null,
        signal: null,
        reason: status.reason || "not-running",
        category: "runtime",
        message: "启动失败：未检测到运行中的任务。",
      });
    }
    throw buildAutomationStartError(run.profileId, {
      profileId: run.profileId,
      mode: run.mode,
      runtimeMode: run.runtimeMode || "process",
      pid: run.pid,
      threadId: run.threadId ?? null,
      statusDir: run.statusDir,
      logDir: run.logDir,
      logPath: run.logPath,
      startedAt: run.startedAt,
      exitedAt: null,
      exitCode: null,
      signal: null,
      reason: "startup-not-ready",
      category: "startup",
      message: STARTUP_NOT_READY_MESSAGE,
    });
  }

  async function stopOne(profileId, stopOptions = {}) {
    const run = activeRuns.get(profileId);
    if (run) {
      const stopped = stopOptions.preserveDesiredState
        ? buildShutdownStop(now())
        : buildOperatorStop(now());
      run.stopOverride = stopped;
      const wait = waitForExit(run);
      const stopPhases = await stopActiveRun(run, stopped);
      const result = await wait;
      activeRuns.delete(profileId);
      await ctx.safeClearActiveTask(profileId, run);
      return { stopped: true, ...result, stopPhases };
    }

    const persisted = await ctx.getPersistedActive(await loadProcessesFresh(), profileId);
    if (!persisted.exists) return { stopped: false, reason: "not-running", profileId };
    const stopped = stopOptions.preserveDesiredState
      ? buildShutdownStop(now())
      : buildOperatorStop(now());
    const stopPhases = [];
    if (persisted.healthy) {
      const statusDir = persisted.task.statusDir
        || path.join(runtimeDir, "status", profileId);
      let markerWritten = true;
      try {
        await writeAutomationStopRequest(
          path.join(statusDir, "team-order-stop.json"),
          "user-stop",
        );
      } catch (err) {
        markerWritten = false;
        await ctx.reportRuntimePersistenceWarning("write automation stop request", profileId, err, persisted.task);
      }
      const probe = async () => {
        const status = await ctx.getPersistedActive(await loadProcessesFresh(), profileId);
        return !status.healthy;
      };
      const graceful = await waitForDrain({
        probe,
        isInflightFresh: isProfileInflightFresh(profileId),
        baseMs: gracefulStopMs,
        drainMs: Math.max(gracefulStopDrainMs, gracefulStopMs),
      });
      stopPhases.push({
        phase: "graceful",
        waitedMs: graceful.waitedMs,
        exited: graceful.exited,
        extended: graceful.extended,
        marker: markerWritten,
      });
      logStopPhase({ phase: "graceful", profileId, ...stopPhases[stopPhases.length - 1] });
      if (!graceful.exited) {
        // 持久化任务只有 pid，没有可发信号的控制通道：硬停期无事可做，直接进强杀。
        // （硬停期只对「当前进程里还能 postMessage 的 worker」有意义。）
        const killStartedAt = Date.now();
        await killProcessFn(Number(persisted.task.pid));
        const killed = await waitForDrain({
          probe,
          baseMs: KILL_EXIT_WAIT_MS,
          drainMs: KILL_EXIT_WAIT_MS,
        });
        stopPhases.push({
          phase: "killed",
          waitedMs: Date.now() - killStartedAt,
          exited: killed.exited,
          signal: "none",
        });
        logStopPhase({ phase: "killed", profileId, ...stopPhases[stopPhases.length - 1] });
      }
    }
    const exit = buildLastTaskExit({
      ...persisted.task,
      exitedAt: now().toISOString(),
      exitCode: null,
      signal: null,
    }, stopped);
    await ctx.safeWriteLastTaskExit(exit, persisted.task);
    await ctx.safeClearActiveTask(profileId, persisted.task);
    return { stopped: true, ...summarizePersistedTask(persisted), ...stopped, stopPhases };
  }

  async function stopActiveRun(run, stopped = null) {
    if (stopped) run.stopOverride = stopped;
    const stopPhases = [];
    const isOperatorStop = ["user-stopped", "system-shutdown"].includes(stopped?.reason);
    if (isOperatorStop) {
      const stopPath = path.join(run.statusDir, "team-order-stop.json");
      const stopReason = stopped.reason === "system-shutdown" ? "system-shutdown" : "user-stop";
      let markerWritten = true;
      try {
        await writeAutomationStopRequest(stopPath, stopReason);
      } catch (err) {
        markerWritten = false;
        await ctx.reportRuntimePersistenceWarning("write automation stop request", run.profileId, err, run);
      }
      // worker 若连 postMessage 都没有（测试假 worker / 旧实现），没有可发的优雅信号：
      // 保持旧行为直接进入强杀，不无谓等待。
      const canSignalWorker = run.runtimeMode === "worker" && Boolean(run.worker?.postMessage);
      const canDrain = run.runtimeMode !== "worker" || canSignalWorker;
      if (canDrain) {
        const probe = async () => isRunExited(run);
        const graceful = await waitForDrain({
          probe,
          isInflightFresh: isProfileInflightFresh(run.profileId),
          baseMs: gracefulStopMs,
          drainMs: Math.max(gracefulStopDrainMs, gracefulStopMs),
        });
        stopPhases.push({
          phase: "graceful",
          waitedMs: graceful.waitedMs,
          exited: graceful.exited,
          extended: graceful.extended,
          marker: markerWritten,
        });
        logStopPhase({ phase: "graceful", profileId: run.profileId, ...stopPhases[stopPhases.length - 1] });
        if (!graceful.exited && canSignalWorker) {
          try {
            run.worker.postMessage({ type: "stop", reason: stopReason, mode: "hard" });
          } catch {}
          const hard = await waitForDrain({
            probe,
            baseMs: gracefulStopHardMs,
            drainMs: gracefulStopHardMs,
          });
          stopPhases.push({
            phase: "hard",
            waitedMs: hard.waitedMs,
            exited: hard.exited,
            signal: "postMessage",
          });
          logStopPhase({ phase: "hard", profileId: run.profileId, ...stopPhases[stopPhases.length - 1] });
        }
      }
      if (isRunExited(run)) return stopPhases;
    }
    const killStartedAt = Date.now();
    if (run.runtimeMode === "worker" && run.worker?.terminate) {
      await run.worker.terminate();
    } else {
      await killProcessFn(Number(run.pid));
    }
    // 只有「用户停止 / 控制台关闭」在强杀后等一小段 exit 落账；
    // 看门狗/启动失败清理维持旧行为（打死就返回），避免异常路径被多等拖慢。
    if (isOperatorStop) {
      const exited = await waitForGracefulExit(run, KILL_EXIT_WAIT_MS);
      stopPhases.push({
        phase: "killed",
        waitedMs: Date.now() - killStartedAt,
        exited,
        signal: run.runtimeMode === "worker" ? "terminate" : "kill",
      });
      logStopPhase({ phase: "killed", profileId: run.profileId, ...stopPhases[stopPhases.length - 1] });
    }
    return stopPhases;
  }

  function isRunExited(run) {
    return Boolean(run.finalized || run.exitCode != null || run.signal);
  }

  async function shutdown() {
    ctx.recoveryPaused = true;
    return await stop(null, { preserveDesiredState: true });
  }

  return { stop, stopProfile, stopLegacy, stopLegacyProcesses, confirmStartup, stopOne, stopActiveRun, shutdown };
}
