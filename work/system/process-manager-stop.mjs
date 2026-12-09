import path from "node:path";
import { writeAutomationStopRequest } from "../automation-stop.mjs";
import { STARTUP_NOT_READY_MESSAGE } from "./process-manager-env.mjs";
import { buildAutomationStartError, buildLastTaskExit, buildOperatorStop, buildShutdownStop, delay, summarizeActive, summarizePersistedTask, summarizePersistenceWarning, waitForExit, waitForGracefulExit } from "./process-manager-helpers.mjs";
import { readLastTaskExit } from "./runtime-lock.mjs";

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
  } = ctx;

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
      return {
        stopped: stoppedTasks.length > 0,
        count: stoppedTasks.length,
        stoppedTasks,
      };
    }
    return await stopProfile(profileId, stopOptions);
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
      await stopActiveRun(run, stopped);
      const result = await wait;
      activeRuns.delete(profileId);
      await ctx.safeClearActiveTask(profileId, run);
      return { stopped: true, ...result };
    }

    const persisted = await ctx.getPersistedActive(await loadProcessesFresh(), profileId);
    if (!persisted.exists) return { stopped: false, reason: "not-running", profileId };
    const stopped = stopOptions.preserveDesiredState
      ? buildShutdownStop(now())
      : buildOperatorStop(now());
    if (persisted.healthy) {
      const statusDir = persisted.task.statusDir
        || path.join(runtimeDir, "status", profileId);
      try {
        await writeAutomationStopRequest(
          path.join(statusDir, "team-order-stop.json"),
          "user-stop",
        );
      } catch (err) {
        await ctx.reportRuntimePersistenceWarning("write automation stop request", profileId, err, persisted.task);
      }
      await delay(gracefulStopMs);
      const afterGrace = await ctx.getPersistedActive(await loadProcessesFresh(), profileId);
      if (afterGrace.healthy) {
        await killProcessFn(Number(persisted.task.pid));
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
    return { stopped: true, ...summarizePersistedTask(persisted), ...stopped };
  }

  async function stopActiveRun(run, stopped = null) {
    if (stopped) run.stopOverride = stopped;
    if (["user-stopped", "system-shutdown"].includes(stopped?.reason)) {
      const stopPath = path.join(run.statusDir, "team-order-stop.json");
      const stopReason = stopped.reason === "system-shutdown" ? "system-shutdown" : "user-stop";
      try {
        await writeAutomationStopRequest(stopPath, stopReason);
      } catch (err) {
        await ctx.reportRuntimePersistenceWarning("write automation stop request", run.profileId, err, run);
      }
      if (run.runtimeMode === "worker" && run.worker?.postMessage) {
        run.worker.postMessage({ type: "stop", reason: stopReason });
      }
      const canRequestGracefulStop = run.runtimeMode !== "worker" || Boolean(run.worker?.postMessage);
      if (canRequestGracefulStop && await waitForGracefulExit(run, gracefulStopMs)) return;
    }
    if (run.runtimeMode === "worker" && run.worker?.terminate) {
      await run.worker.terminate();
      return;
    }
    await killProcessFn(Number(run.pid));
  }

  async function shutdown() {
    ctx.recoveryPaused = true;
    return await stop(null, { preserveDesiredState: true });
  }

  return { stop, stopProfile, stopLegacy, stopLegacyProcesses, confirmStartup, stopOne, stopActiveRun, shutdown };
}
