import { cleanupRuntimeArtifactTemps } from "../runtime-artifact-completion.mjs";
import { getRecoveryDelayMs, shouldAutoRecover } from "./automation-recovery.mjs";
import { buildLastTaskExit, buildRecoveryCoordinationFailure, isInitialCoordinatedStartupSessionExpiry, isScheduledRecoveryResult, isTransientRecoveryStartError, readAutomationStoppedForRun, recoveryIntentFromToken, summarizeActive } from "./process-manager-helpers.mjs";

export function createRecovery(ctx) {
  const {
    warnFn,
    now,
    activeRuns,
    recentExits,
    recoveryJobs,
    runningRecoveryJobs,
    recoveryScheduleFlights,
    desiredRunStore,
    profileLoader,
    recoveryCoordinator,
    setRecoveryTimerFn,
    clearRecoveryTimerFn,
  } = ctx;

  async function finalizeRunExit(run, exitCode, signal, stopped = null) {
    if (run.finalized) return run.exitRecord || null;
    run.finalized = true;
    run.exitCode = exitCode;
    run.signal = signal;
    run.exitedAt = now().toISOString();
    await run.progressWritePromise?.catch(() => {});
    await run.coordinationWritePromise?.catch(() => {});
    await run.logWriter?.settle();
    await cleanupRuntimeArtifactTemps(run.statusDir).catch((err) => (
      ctx.reportRuntimePersistenceWarning("clean runtime artifact temp files", run.profileId, err, run)
    ));
    const statusStopped = stopped
      || await readAutomationStoppedForRun(run.statusDir, run)
      || run.exitClassification;
    const exit = buildLastTaskExit(run, statusStopped);
    run.exitRecord = exit;
    recentExits.set(run.profileId, exit);
    await ctx.safeWriteLastTaskExit(exit, run);
    await ctx.safeClearActiveTask(run.profileId, run);
    if (activeRuns.get(run.profileId) === run) activeRuns.delete(run.profileId);
    await handleRunExitRecovery(run, exit);
    return exit;
  }

  async function handleRunExitRecovery(run, exit, recoveryOptions = {}) {
    if (exit.category === "shutdown") return;
    if (run.mode !== "loop") return;
    if (recoveryCoordinator) {
      if (!recoveryOptions.startupOwnershipOverride && !run.startupRecoveryOwnedByProcessManager) {
        if (isInitialCoordinatedStartupSessionExpiry(run, exit)) {
          await scheduleRecovery(run.profileId, exit, {
            resetAttempt: false,
            coordinationToken: run.coordinationToken,
          });
          return;
        }
        run.deferredRecoveryExit = exit;
        return;
      }
      if (shouldAutoRecover(exit, recoveryIntentFromToken(run.coordinationToken))) {
        await scheduleRecovery(run.profileId, exit, {
          resetAttempt: ctx.didRunStayHealthy(run),
          coordinationToken: run.coordinationToken,
        });
      } else {
        await coordinateRecoveryPhase({
          phase: "terminal",
          profileId: run.profileId,
          cause: exit,
          coordinationToken: run.coordinationToken,
        });
      }
      return;
    }
    const desired = await desiredRunStore.read(run.profileId);
    if (shouldAutoRecover(exit, desired || {})) {
      await scheduleRecovery(run.profileId, exit, {
        resetAttempt: ctx.didRunStayHealthy(run),
      });
      return;
    }
    if (desired?.desiredState === "running") {
      cancelRecovery(run.profileId);
      try {
        await desiredRunStore.write(run.profileId, {
          desiredState: "stopped",
          recoveryStatus: exit.category === "operator" ? "stopped" : "blocked",
          nextRetryAt: null,
          lastReason: exit.reason || exit.category || "not-recoverable",
        });
      } catch (err) {
        await ctx.reportRuntimePersistenceWarning("write desired state after terminal exit", run.profileId, err, run);
      }
    }
  }

  async function scheduleRecovery(profileId, cause = {}, scheduleOptions = {}) {
    if (recoveryScheduleFlights.has(profileId)) return await recoveryScheduleFlights.get(profileId);
    const flight = scheduleRecoveryOnce(profileId, cause, scheduleOptions)
      .finally(() => {
        if (recoveryScheduleFlights.get(profileId) === flight) {
          recoveryScheduleFlights.delete(profileId);
        }
      });
    recoveryScheduleFlights.set(profileId, flight);
    return await flight;
  }

  async function scheduleRecoveryOnce(profileId, cause = {}, scheduleOptions = {}) {
    if (ctx.recoveryPaused || recoveryJobs.has(profileId) || activeRuns.has(profileId)) return null;
    let attempt;
    let delayMs;
    let nextRetryAt;
    if (recoveryCoordinator) {
      const result = await coordinateRecoveryPhase({
        phase: "schedule",
        profileId,
        cause,
        coordinationToken: scheduleOptions.coordinationToken,
        resetAttempt: Boolean(scheduleOptions.resetAttempt),
        ...(scheduleOptions.delayMs == null ? {} : { delayMs: scheduleOptions.delayMs }),
      });
      if (result?.status !== "scheduled") return result;
      if (!isScheduledRecoveryResult(result)) {
        const failed = buildRecoveryCoordinationFailure({
          phase: "schedule",
          profileId,
          reason: "invalid-schedule-result",
        });
        warnRecoveryCoordinationFailure(failed);
        return failed;
      }
      ({ attempt, delayMs, nextRetryAt } = result);
      scheduleOptions = {
        ...scheduleOptions,
        coordinationToken: result.coordinationToken ?? scheduleOptions.coordinationToken,
      };
    } else {
      const desired = await desiredRunStore.read(profileId);
      if (desired?.desiredState !== "running") return null;
      const previousAttempt = scheduleOptions.resetAttempt ? 0 : desired.restartAttempt;
      attempt = Math.max(1, previousAttempt + 1);
      delayMs = scheduleOptions.delayMs ?? getRecoveryDelayMs(attempt);
      const scheduledAt = now();
      nextRetryAt = new Date(scheduledAt.getTime() + delayMs).toISOString();
      await desiredRunStore.write(profileId, {
        desiredState: "running",
        restartAttempt: attempt,
        recoveryStatus: "scheduled",
        nextRetryAt,
        lastReason: cause.reason || cause.category || "recovery",
      });
    }

    const job = {
      profileId,
      attempt,
      delayMs,
      cause,
      timer: null,
      promise: null,
      cancelled: false,
      coordinationToken: scheduleOptions.coordinationToken,
    };
    const runRecovery = () => {
      if (job.cancelled) return Promise.resolve(null);
      if (recoveryJobs.get(profileId) === job) recoveryJobs.delete(profileId);
      runningRecoveryJobs.set(profileId, job);
      job.promise = performRecovery(job).finally(() => {
        if (runningRecoveryJobs.get(profileId) === job) {
          runningRecoveryJobs.delete(profileId);
        }
      });
      return job.promise;
    };
    const timerTrampoline = () => Promise.resolve().then(runRecovery).catch((error) => {
      const failed = buildRecoveryCoordinationFailure({
        phase: "attempt",
        profileId,
        attempt,
        error,
      });
      warnRecoveryCoordinationFailure(failed);
      return failed;
    });
    job.timer = setRecoveryTimerFn(timerTrampoline, delayMs);
    job.timer?.unref?.();
    recoveryJobs.set(profileId, job);
    const scheduled = {
      profileId,
      attempt,
      delayMs,
      nextRetryAt,
      ...(job.coordinationToken !== undefined
        ? { coordinationToken: job.coordinationToken }
        : {}),
    };
    return recoveryCoordinator ? { status: "scheduled", ...scheduled } : scheduled;
  }

  async function performRecovery(job) {
    if (recoveryCoordinator) {
      if (ctx.recoveryPaused || job.cancelled) return null;
      if (activeRuns.has(job.profileId)) return summarizeActive(activeRuns.get(job.profileId));
      const result = await coordinateRecoveryPhase({
        phase: "attempt",
        profileId: job.profileId,
        mode: "loop",
        attempt: job.attempt,
        cause: job.cause,
        coordinationToken: job.coordinationToken,
        beginAutomationAlreadyCoordinated: ctx.beginRecoveryAlreadyCoordinated,
      });
      if (result?.status !== "retry") return result;
      return await scheduleRecovery(job.profileId, {
        reason: result.reason || "coordinated-retry",
        category: result.category || "runtime",
      }, {
        ...(result.delayMs == null ? {} : { delayMs: result.delayMs }),
        coordinationToken: result.coordinationToken ?? job.coordinationToken,
      });
    }
    const desired = await desiredRunStore.read(job.profileId);
    if (ctx.recoveryPaused || job.cancelled || desired?.desiredState !== "running") return null;
    if (activeRuns.has(job.profileId)) return summarizeActive(activeRuns.get(job.profileId));
    if (!profileLoader) {
      await blockDesiredRecovery(job.profileId, "profile-loader-unavailable");
      return null;
    }

    try {
      const profile = await profileLoader(job.profileId);
      const latestDesired = await desiredRunStore.read(job.profileId);
      if (
        ctx.recoveryPaused
        || job.cancelled
        || latestDesired?.desiredState !== "running"
      ) {
        return null;
      }
      const started = await ctx.startLoopInternal(profile, { recovery: true });
      await desiredRunStore.write(job.profileId, {
        desiredState: "running",
        recoveryStatus: "running",
        nextRetryAt: null,
        lastReason: null,
      });
      return started;
    } catch (err) {
      if (ctx.recoveryPaused || job.cancelled) return null;
      if (err?.code === "ACTIVE_AUTOMATION_RUNNING") {
        await desiredRunStore.write(job.profileId, {
          desiredState: "running",
          recoveryStatus: "running",
          nextRetryAt: null,
          lastReason: null,
        });
        return null;
      }
      if (recoveryJobs.has(job.profileId)) return null;
      if (err?.code === "MAX_PARALLEL_TASKS_REACHED") {
        return await scheduleRecovery(job.profileId, {
          reason: "max-parallel-tasks",
          category: "runtime",
        });
      }
      if (isTransientRecoveryStartError(err)) {
        return await scheduleRecovery(job.profileId, {
          reason: err.reason || err.code || "transient-runtime",
          category: err.category || "runtime",
        });
      }
      await blockDesiredRecovery(
        job.profileId,
        err?.reason || err?.code || "recovery-start-failed",
      );
      return null;
    }
  }

  async function coordinateRecoveryPhase(request) {
    try {
      return await recoveryCoordinator(request);
    } catch (error) {
      const failed = buildRecoveryCoordinationFailure({
        phase: request.phase,
        profileId: request.profileId,
        attempt: request.attempt,
        error,
      });
      warnRecoveryCoordinationFailure(failed);
      return failed;
    }
  }

  function warnRecoveryCoordinationFailure(failed) {
    try {
      warnFn(
        `[runtime-warning] coordinated recovery ${failed.phase} failed for profile ${failed.profileId || "-"}: ${failed.code || ""} ${failed.message || failed.reason}`,
      );
    } catch {}
  }

  async function blockDesiredRecovery(profileId, reason) {
    cancelRecovery(profileId);
    await desiredRunStore.write(profileId, {
      desiredState: "stopped",
      recoveryStatus: "blocked",
      nextRetryAt: null,
      lastReason: reason,
    });
  }

  function cancelRecovery(profileId) {
    let cancelled = false;
    const scheduledJob = recoveryJobs.get(profileId);
    if (scheduledJob) {
      scheduledJob.cancelled = true;
      if (scheduledJob.timer) clearRecoveryTimerFn(scheduledJob.timer);
      recoveryJobs.delete(profileId);
      cancelled = true;
    }
    const runningJob = runningRecoveryJobs.get(profileId);
    if (runningJob) {
      runningJob.cancelled = true;
      cancelled = true;
    }
    return cancelled;
  }

  async function stopDesiredRun(profileId, stopOptions = {}) {
    cancelRecovery(profileId);
    if (stopOptions.preserveDesiredState) {
      return false;
    }
    if (recoveryCoordinator) {
      const result = await coordinateRecoveryPhase({
        phase: "stop",
        profileId,
        cause: { reason: "user-stopped", category: "operator" },
      });
      return result?.status === "stopped" && result.stopped !== false;
    }
    const previous = await desiredRunStore.read(profileId);
    if (!previous) return false;
    await desiredRunStore.write(profileId, {
      desiredState: "stopped",
      recoveryStatus: "stopped",
      nextRetryAt: null,
      lastReason: "user-stopped",
    });
    return previous.desiredState === "running";
  }

  async function stopDesiredRunSafely(profileId, stopOptions = {}) {
    try {
      return { stopped: await stopDesiredRun(profileId, stopOptions), error: null };
    } catch (err) {
      await ctx.reportRuntimePersistenceWarning(
        "write desired state for user stop",
        profileId,
        err,
        activeRuns.get(profileId) || {},
      );
      return { stopped: false, error: err };
    }
  }

  return { finalizeRunExit, handleRunExitRecovery, scheduleRecovery, scheduleRecoveryOnce, performRecovery, coordinateRecoveryPhase, warnRecoveryCoordinationFailure, blockDesiredRecovery, cancelRecovery, stopDesiredRun, stopDesiredRunSafely };
}
