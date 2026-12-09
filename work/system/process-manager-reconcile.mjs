import path from "node:path";
import { shouldAutoRecover } from "./automation-recovery.mjs";
import { SESSION_EXPIRED_EXIT_CODE, detectLegacyAutomationProcesses } from "./process-manager-env.mjs";
import { addDescendantPids, buildLastTaskExit, buildRecoveryCoordinationFailure, matchesAutomationStoppedRun, readAutomationStopped, readSessionExpiredStop, recoveryIntentFromToken } from "./process-manager-helpers.mjs";
import { evaluateActiveTask, readActiveTask, readActiveTasks, readLastTaskExit } from "./runtime-lock.mjs";

export function createReconcile(ctx) {
  const {
    rootDir,
    runtimeDir,
    nodeScriptPath,
    runScriptPath,
    killProcessFn,
    writeLastTaskExitFn,
    clearActiveTaskFn,
    warnFn,
    now,
    startAdmission,
    systemOperationCoordinator,
    activeRuns,
    recentExits,
    pendingExits,
    recoveryJobs,
    runningRecoveryJobs,
    desiredRunStore,
    recoveryCoordinator,
    recoveryHealthyResetMs,
  } = ctx;

  async function restoreDesiredLoops() {
    ctx.recoveryPaused = false;
    const inspection = recoveryCoordinator
      ? await ctx.coordinateRecoveryPhase({ phase: "restore-inspect" })
      : null;
    const records = recoveryCoordinator
      ? (inspection?.status === "inspected" && Array.isArray(inspection.records)
        ? inspection.records
        : [])
      : await desiredRunStore.list();
    const desiredRuns = records
      .filter((record) => record.desiredState === "running" && record.mode === "loop");
    let scheduled = 0;
    for (const desired of desiredRuns) {
      try {
        if (activeRuns.has(desired.profileId) || recoveryJobs.has(desired.profileId)) continue;
        const statusStopped = await readAutomationStopped(
          path.join(runtimeDir, "status", desired.profileId),
        );
        const lastExit = await readLastTaskExit(runtimeDir, desired.profileId);
        const terminalExit = lastExit?.reason
          ? lastExit
          : (statusStopped?.reason ? { mode: "loop", ...statusStopped } : null);
        if (
          terminalExit
          && !shouldAutoRecover({ mode: "loop", ...terminalExit }, desired)
          && !["completed", "system-shutdown"].includes(terminalExit.reason)
        ) {
          if (recoveryCoordinator) {
            await ctx.coordinateRecoveryPhase({
              phase: "terminal",
              profileId: desired.profileId,
              cause: terminalExit,
              coordinationToken: desired.coordinationToken,
            });
          } else {
            await ctx.blockDesiredRecovery(
              desired.profileId,
              terminalExit.reason || terminalExit.category || "not-recoverable",
            );
          }
          continue;
        }
        const recovery = await ctx.scheduleRecovery(
          desired.profileId,
          { reason: "server-restart", category: "worker" },
          { delayMs: 0, coordinationToken: desired.coordinationToken },
        );
        if (recovery && (!recoveryCoordinator || recovery.status === "scheduled")) scheduled += 1;
      } catch (error) {
        ctx.warnRecoveryCoordinationFailure(buildRecoveryCoordinationFailure({
          phase: "restore-profile",
          profileId: desired.profileId,
          error,
        }));
      }
    }
    return {
      desired: desiredRuns.length,
      scheduled,
    };
  }

  function didRunStayHealthy(run) {
    if (!recoveryHealthyResetMs) return true;
    const startedAtMs = Date.parse(run.startedAt || "");
    const exitedAtMs = Date.parse(run.exitedAt || "");
    return Number.isFinite(startedAtMs)
      && Number.isFinite(exitedAtMs)
      && exitedAtMs - startedAtMs >= recoveryHealthyResetMs;
  }

  async function getRecoverySnapshot() {
    const records = await desiredRunStore.list();
    const byProfile = Object.fromEntries(records.map((record) => [
      record.profileId,
      {
        ...record,
        recoveryPending: recoveryJobs.has(record.profileId)
          || runningRecoveryJobs.has(record.profileId),
      },
    ]));
    return { records: Object.values(byProfile), byProfile };
  }

  function applyRecoverySnapshot(tasks, byProfile) {
    for (const task of tasks) {
      const recovery = byProfile[task.profileId];
      if (!recovery) continue;
      task.desiredState = recovery.desiredState;
      task.recoveryStatus = recovery.recoveryStatus;
      task.restartAttempt = recovery.restartAttempt;
      task.nextRetryAt = recovery.nextRetryAt;
    }
  }

  function detectLegacy(processes, managedPids = getManagedPids([], processes)) {
    return detectLegacyAutomationProcesses({
      processes,
      selfPid: process.pid,
      managedPids,
      nodeScriptPath,
      runScriptPath,
    });
  }

  async function reserveStart(profileId, processes, kind = "start") {
    const systemReservation = systemOperationCoordinator?.reserveRuntimeTransition
      ? await systemOperationCoordinator.reserveRuntimeTransition(profileId, kind)
      : null;
    try {
      const profileReservation = await startAdmission.reserve(profileId, async () => {
        const statuses = await getPersistedActiveStatuses(processes);
        const sameProfile = statuses.find((status) => status.task?.profileId === profileId);
        if (sameProfile?.exists && !sameProfile.healthy) {
          await safeClearActiveTask(profileId, sameProfile.task);
        }
        const runningProfiles = new Set(
          statuses.filter((status) => status.healthy).map((status) => status.task.profileId),
        );
        for (const id of activeRuns.keys()) runningProfiles.add(id);
        return runningProfiles;
      });
      let released = false;
      return {
        release() {
          if (released) return;
          released = true;
          profileReservation.release();
          systemReservation?.release();
        },
      };
    } catch (error) {
      systemReservation?.release();
      throw error;
    }
  }

  async function getPersistedActive(processes, profileId) {
    const task = await readActiveTask(runtimeDir, profileId);
    return evaluateRunnerActiveTask(task, processes);
  }

  async function getPersistedActiveStatuses(processes) {
    const tasks = await readActiveTasks(runtimeDir);
    return tasks.map((task) => evaluateRunnerActiveTask(task, processes));
  }

  function evaluateRunnerActiveTask(task, processes) {
    const status = evaluateActiveTask(task, { processes, rootDir });
    if (
      task?.runtimeMode === "worker"
      && task.profileId
      && !activeRuns.has(task.profileId)
      && status.exists
      && status.healthy
    ) {
      return { ...status, healthy: false, reason: "worker-handle-not-found" };
    }
    return status;
  }

  async function reconcileSessionExpiredActiveRuns() {
    for (const run of Array.from(activeRuns.values())) {
      const stopped = await readSessionExpiredStop(run.statusDir);
      if (!matchesAutomationStoppedRun(stopped, run)) continue;
      run.forcedStop = stopped;
      try {
        await ctx.stopActiveRun(run);
      } catch {}
      await ctx.finalizeRunExit(run, SESSION_EXPIRED_EXIT_CODE, null, stopped);
    }
  }

  async function reconcileSessionExpiredPersistedTask(activeTask) {
    if (!activeTask?.exists || !activeTask.task) return activeTask;
    const stopped = await readSessionExpiredStop(activeTask.task.statusDir);
    if (!matchesAutomationStoppedRun(stopped, activeTask.task)) return activeTask;
    if (activeTask.healthy && activeTask.task.pid) {
      await killProcessFn(Number(activeTask.task.pid));
    }
    const exit = buildLastTaskExit({
      ...activeTask.task,
      exitCode: SESSION_EXPIRED_EXIT_CODE,
      signal: null,
      exitedAt: now().toISOString(),
    }, stopped);
    recentExits.set(activeTask.task.profileId, exit);
    await safeWriteLastTaskExit(exit, activeTask.task);
    await safeClearActiveTask(activeTask.task.profileId, activeTask.task);
    if (activeTask.task.mode === "loop") {
      await handlePersistedExitRecovery(exit);
    }
    return { exists: false, healthy: false, reason: "session-expired", task: activeTask.task };
  }

  async function observePersistedTask(activeTask) {
    if (!activeTask?.exists || !activeTask.task) return activeTask;
    const stopped = await readSessionExpiredStop(activeTask.task.statusDir);
    return matchesAutomationStoppedRun(stopped, activeTask.task)
      ? { ...activeTask, healthy: false, reason: "session-expired" }
      : activeTask;
  }

  async function reconcileDeadPersistedTask(activeTask) {
    if (!activeTask?.exists || activeTask.healthy || !activeTask.task) return activeTask;
    if (!["pid-not-found", "worker-handle-not-found"].includes(activeTask.reason)) return activeTask;
    const stopped = activeTask.reason === "worker-handle-not-found"
      ? {
        reason: "worker-handle-not-found",
        category: "worker",
        message: "托管自动化 worker 已不存在，已自动清理运行锁。",
      }
      : {
        reason: "pid-not-found",
        category: "process",
        message: "托管自动化进程已不存在，已自动清理运行锁。",
      };
    const exit = buildLastTaskExit({
      ...activeTask.task,
      exitCode: null,
      signal: null,
      exitedAt: now().toISOString(),
    }, stopped);
    recentExits.set(activeTask.task.profileId, exit);
    await safeWriteLastTaskExit(exit, activeTask.task);
    await safeClearActiveTask(activeTask.task.profileId, activeTask.task);
    await handlePersistedExitRecovery(exit);
    return { exists: false, healthy: false, reason: "pid-not-found", task: activeTask.task };
  }

  async function handlePersistedExitRecovery(exit) {
    if (exit.mode !== "loop") return;
    if (recoveryCoordinator) {
      if (shouldAutoRecover(exit, recoveryIntentFromToken(exit.coordinationToken))) {
        await ctx.scheduleRecovery(exit.profileId, exit, {
          coordinationToken: exit.coordinationToken,
        });
      } else {
        await ctx.coordinateRecoveryPhase({
          phase: "terminal",
          profileId: exit.profileId,
          cause: exit,
          coordinationToken: exit.coordinationToken,
        });
      }
      return;
    }
    const desired = await desiredRunStore.read(exit.profileId);
    if (shouldAutoRecover(exit, desired || {})) {
      await ctx.scheduleRecovery(exit.profileId, exit);
      return;
    }
    if (desired?.desiredState === "running") {
      await ctx.blockDesiredRecovery(
        exit.profileId,
        exit.reason || exit.category || "not-recoverable",
      );
    }
  }

  async function safeWriteLastTaskExit(exit, run = {}) {
    try {
      await writeLastTaskExitFn(runtimeDir, exit);
    } catch (err) {
      await reportRuntimePersistenceWarning("write last task exit", exit.profileId, err, run);
    }
  }

  async function safeClearActiveTask(profileId, run = {}) {
    try {
      await clearActiveTaskFn(runtimeDir, profileId);
    } catch (err) {
      await reportRuntimePersistenceWarning("clear active task", profileId, err, run);
    }
  }

  async function reportRuntimePersistenceWarning(action, profileId, err, run = {}) {
    const message = `[runtime-warning] ${action} failed for profile ${profileId || "-"}: ${err?.code || ""} ${err?.message || err}`;
    warnFn(message);
    if (!run?.logPath) return;
    try {
      await run.logWriter?.write?.(`${JSON.stringify({
        step: "runtimePersistenceWarning",
        action,
        profileId,
        code: err?.code || null,
        message: err?.message || String(err),
      })}\n`);
    } catch {}
  }

  function getManagedPids(statuses = [], processes = []) {
    const managedPids = new Set();
    for (const run of activeRuns.values()) {
      if (run.pid) managedPids.add(Number(run.pid));
    }
    for (const status of statuses) {
      if (status?.healthy && status.task?.pid) managedPids.add(Number(status.task.pid));
    }
    addDescendantPids(managedPids, processes);
    return managedPids;
  }

  async function settlePendingExits() {
    if (!pendingExits.size) return;
    await Promise.allSettled(Array.from(pendingExits.values()));
  }

  async function settleProgressWrites() {
    await Promise.allSettled(
      Array.from(activeRuns.values())
        .map((run) => run.progressWritePromise)
        .filter(Boolean),
    );
  }

  return { restoreDesiredLoops, didRunStayHealthy, getRecoverySnapshot, applyRecoverySnapshot, detectLegacy, reserveStart, getPersistedActive, getPersistedActiveStatuses, evaluateRunnerActiveTask, reconcileSessionExpiredActiveRuns, reconcileSessionExpiredPersistedTask, observePersistedTask, reconcileDeadPersistedTask, handlePersistedExitRecovery, safeWriteLastTaskExit, safeClearActiveTask, reportRuntimePersistenceWarning, getManagedPids, settlePendingExits, settleProgressWrites };
}
