import { getActionForMode } from "./process-manager-env.mjs";
import { mostRecentExit, summarizeActive, summarizeMemoryManagedTask, summarizePersistedTask, summarizeUnpersistedManagedRun, waitForExit } from "./process-manager-helpers.mjs";
import { readLastTaskExit, readLastTaskExits } from "./runtime-lock.mjs";

export function createStartup(ctx) {
  const {
    runtimeDir,
    processSnapshot,
    loadProcessesFresh,
    maxParallelTasks,
    activeRuns,
    recentExits,
    recoveryJobs,
    desiredRunStore,
  } = ctx;

  async function runtime() {
    await ctx.settlePendingExits();
    await ctx.settleProgressWrites();
    const processes = await loadProcessesFresh();
    await ctx.reconcileSessionExpiredActiveRuns();
    const statuses = await ctx.getPersistedActiveStatuses(processes);
    const reconciledStatuses = [];
    for (const status of statuses) {
      let nextStatus = await ctx.reconcileSessionExpiredPersistedTask(status);
      nextStatus = await ctx.reconcileDeadPersistedTask(nextStatus);
      reconciledStatuses.push(nextStatus);
    }
    const activeStatuses = reconciledStatuses.filter((status) => status.healthy);
    const activeTasks = activeStatuses.map((status) => {
      const task = summarizePersistedTask(status);
      const managedRun = activeRuns.get(task.profileId);
      return managedRun
        ? { ...task, teamOrderStatus: managedRun.teamOrderStatus || null }
        : task;
    });
    const activeTaskProfiles = new Set(activeTasks.map((task) => task.profileId));
    const memoryManagedTasks = Array.from(activeRuns.values())
      .filter((run) => run.registrationStatus === "startup-persistence-failed-pending-cleanup")
      .filter((run) => !activeTaskProfiles.has(run.profileId))
      .map(summarizeUnpersistedManagedRun);
    activeTasks.push(...memoryManagedTasks);
    const recoverySnapshot = await ctx.getRecoverySnapshot();
    ctx.applyRecoverySnapshot(activeTasks, recoverySnapshot.byProfile);
    const activeByProfile = Object.fromEntries(activeTasks.map((task) => [task.profileId, task]));
    const managedPids = ctx.getManagedPids(activeStatuses, processes);
    const legacyProcesses = ctx.detectLegacy(processes, managedPids);
    const lastTaskExits = {
      ...(await readLastTaskExits(runtimeDir)),
      ...Object.fromEntries(recentExits),
    };
    const lastExit = mostRecentExit(lastTaskExits) || await readLastTaskExit(runtimeDir);
    return {
      active: activeTasks[0] || null,
      activeTasks,
      activeByProfile,
      activeTask: activeStatuses[0]
        || (memoryManagedTasks[0] ? summarizeMemoryManagedTask(memoryManagedTasks[0]) : null)
        || reconciledStatuses[0]
        || { exists: false, healthy: false, reason: "not-found", task: null },
      lastExit,
      lastTaskExits,
      runningCount: activeTasks.length,
      maxParallelTasks,
      legacyProcesses,
      desiredRuns: recoverySnapshot.records,
      recoveryByProfile: recoverySnapshot.byProfile,
    };
  }

  async function startLoop(profile) {
    return await startLoopInternal(profile, { recovery: false });
  }

  async function startLoopInternal(profile, startOptions = {}) {
    const processes = await loadProcessesFresh();
    const reservation = await ctx.reserveStart(profile.id, processes, startOptions.recovery ? "recovery" : "start");
    let desiredWritten = false;
    try {
      const stoppedLegacyProcesses = await ctx.stopLegacyProcesses(processes);
      if (!startOptions.recovery) {
        ctx.cancelRecovery(profile.id);
        await desiredRunStore.write(profile.id, {
          desiredState: "running",
          restartAttempt: 0,
          recoveryStatus: "starting",
          nextRetryAt: null,
          lastReason: null,
        });
        desiredWritten = true;
      }
      const run = await ctx.spawnAutomation(profile, "loop");
      const confirmed = await ctx.confirmStartup(run);
      await desiredRunStore.write(profile.id, {
        desiredState: "running",
        recoveryStatus: "running",
        nextRetryAt: null,
        lastReason: null,
      });
      return {
        ...confirmed,
        ...(stoppedLegacyProcesses.length ? { stoppedLegacyProcesses } : {}),
      };
    } catch (err) {
      // 启动阶段失败（未就绪 / spawn 后异常）时先停掉已经拉起的实例，避免留下
      // “desired=stopped/blocked + 实例仍在跑”的不一致状态。
      const failedRun = activeRuns.get(profile.id);
      if (failedRun) await ctx.abortSpawnedRun(failedRun);
      if (
        !startOptions.recovery
        && desiredWritten
        && !activeRuns.has(profile.id)
        && !recoveryJobs.has(profile.id)
      ) {
        await desiredRunStore.write(profile.id, {
          desiredState: "stopped",
          recoveryStatus: "blocked",
          nextRetryAt: null,
          lastReason: err?.reason || err?.code || "start-failed",
        });
      }
      throw err;
    } finally {
      reservation.release();
    }
  }

  async function snapshot() {
    await ctx.settleProgressWrites();
    const processes = await processSnapshot.get();
    const statuses = await ctx.getPersistedActiveStatuses(processes);
    const observedStatuses = [];
    for (const status of statuses) observedStatuses.push(await ctx.observePersistedTask(status));
    const activeStatuses = observedStatuses.filter((status) => status.healthy);
    const activeTasks = activeStatuses.map((status) => {
      const task = summarizePersistedTask(status);
      const managedRun = activeRuns.get(task.profileId);
      return managedRun
        ? { ...task, teamOrderStatus: managedRun.teamOrderStatus || null }
        : task;
    });
    const activeTaskProfiles = new Set(activeTasks.map((task) => task.profileId));
    const memoryManagedTasks = Array.from(activeRuns.values())
      .filter((run) => run.registrationStatus === "startup-persistence-failed-pending-cleanup")
      .filter((run) => !activeTaskProfiles.has(run.profileId))
      .map(summarizeUnpersistedManagedRun);
    activeTasks.push(...memoryManagedTasks);
    const recoverySnapshot = await ctx.getRecoverySnapshot();
    ctx.applyRecoverySnapshot(activeTasks, recoverySnapshot.byProfile);
    const activeByProfile = Object.fromEntries(activeTasks.map((task) => [task.profileId, task]));
    const lastTaskExits = { ...(await readLastTaskExits(runtimeDir)), ...Object.fromEntries(recentExits) };
    return {
      active: activeTasks[0] || null,
      activeTasks,
      activeByProfile,
      activeTask: activeStatuses[0]
        || (memoryManagedTasks[0] ? summarizeMemoryManagedTask(memoryManagedTasks[0]) : null)
        || observedStatuses[0]
        || { exists: false, healthy: false, reason: "not-found", task: null },
      lastExit: mostRecentExit(lastTaskExits) || await readLastTaskExit(runtimeDir),
      lastTaskExits,
      runningCount: activeTasks.length,
      maxParallelTasks,
      legacyProcesses: ctx.detectLegacy(processes, ctx.getManagedPids(activeStatuses, processes)),
      desiredRuns: recoverySnapshot.records,
      recoveryByProfile: recoverySnapshot.byProfile,
    };
  }

  async function runOnce(profile, mode) {
    const begun = await beginRunOnce(profile, mode);
    return await begun.waitForExit();
  }

  async function beginRunOnce(profile, mode) {
    const processes = await loadProcessesFresh();
    const reservation = await ctx.reserveStart(profile.id, processes, "start");
    try {
      await ctx.stopLegacyProcesses(processes);
      const run = await ctx.spawnAutomation(profile, mode);
      return { waitForExit: () => waitForExit(run) };
    } finally {
      reservation.release();
    }
  }

  async function beginAutomationAlreadyCoordinated(profile, mode, startOptions = {}) {
    getActionForMode(mode);
    const processes = await loadProcessesFresh();
    const reservation = await ctx.reserveStart(
      profile.id,
      processes,
      startOptions.startupOrigin === "recovery" ? "recovery" : "start",
    );
    try {
      await ctx.stopLegacyProcesses(processes);
      const run = await ctx.spawnAutomation(profile, mode, {
        skipRuntimeSettingsWrite: true,
        coordinationToken: startOptions.coordinationToken,
        startupOrigin: startOptions.startupOrigin || "manual",
      });
      return {
        profileId: run.profileId,
        mode: run.mode,
        active: summarizeActive(run),
        confirmStartup: () => ctx.confirmStartup(run),
        waitForExit: () => waitForExit(run),
        // 供协调层在“启动确认失败”时收尾：不能把启动失败的实例留在后台继续跑。
        abortStart: () => ctx.abortSpawnedRun(run),
        updateCoordinationToken: (coordinationToken) => ctx.updateRunCoordinationToken(run, coordinationToken),
        flushDeferredRecovery: () => ctx.handleDeferredRunExitRecovery(run),
      };
    } finally {
      reservation.release();
    }
  }

  function beginRecoveryAlreadyCoordinated(profile, mode, startOptions = {}) {
    return beginAutomationAlreadyCoordinated(profile, mode, {
      ...startOptions,
      startupOrigin: "recovery",
    });
  }

  return { runtime, startLoop, startLoopInternal, snapshot, runOnce, beginRunOnce, beginAutomationAlreadyCoordinated, beginRecoveryAlreadyCoordinated };
}
