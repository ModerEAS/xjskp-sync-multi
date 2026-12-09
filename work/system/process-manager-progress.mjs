import { delay, formatDateTime, waitForExit } from "./process-manager-helpers.mjs";

export function createProgress(ctx) {
  const {
    rootDir,
    runtimeDir,
    runtimeMode,
    writeActiveTaskFn,
    warnFn,
    now,
    activeRuns,
    desiredRunStore,
    recoveryCoordinator,
    recoveryHealthyResetMs,
    gracefulStopMs,
    watchdogStaleMs,
  } = ctx;

  // 启动失败（未就绪、spawn 后报错等）时，必须把已经拉起的执行实例停掉：
  // 否则会留下“desired=stopped/blocked + 实例仍在跑 + 后续启动被 ACTIVE_AUTOMATION_RUNNING 拒绝”。
  async function abortSpawnedRun(run) {
    if (!run || run.finalized) return false;
    // 登记失败 + 清理也失败时，运行实例需要保持“受管可见”，由运维处理，
    // 这里不能盲目再终止一次，否则会丢掉这条需要人工确认的残留实例。
    if (run.registrationStatus === "startup-persistence-failed-pending-cleanup") return false;
    if (!run.stopOverride) {
      run.stopOverride = {
        reason: "start-failed",
        category: "startup",
        message: "启动失败，已停止未完成启动的执行实例。",
        stoppedAt: formatDateTime(now()),
      };
    }
    try {
      await ctx.stopActiveRun(run, run.stopOverride);
      await Promise.race([
        waitForExit(run),
        delay(Math.max(gracefulStopMs, 2_000) * 3),
      ]);
    } catch (err) {
      warnFn(`[runtime-warning] abort failed startup for profile ${run.profileId}: ${err?.code || ""} ${err?.message || err}`);
      return false;
    }
    return true;
  }

  function attachRunReadyState(run) {
    run.startupState = "starting";
    run.lastProgressAt = run.startedAt;
    run.lastProgressStep = "worker-started";
    run.readyPromise = new Promise((resolve) => {
      run.resolveReady = resolve;
    });
  }

  async function markAutomationReady(run, payload = {}) {
    if (!run || run.finalized) return;
    recordAutomationArtifactCompletion(run, payload.artifactCompletion);
    let shouldResolve = false;
    if (!run.readyAt) {
      run.readyAt = payload.readyAt || now().toISOString();
      run.readyStep = payload.step || "automationReady";
      run.startupState = "ready";
      shouldResolve = true;
    }
    applyAutomationProgress(run, {
      at: payload.readyAt || run.readyAt,
      step: payload.step || "automationReady",
      cycle: payload.cycle,
    });
    await writeActiveTaskFn(runtimeDir, buildActiveTaskRecord(run)).catch((err) => (
      ctx.reportRuntimePersistenceWarning("write active task ready", run.profileId, err, run)
    ));
    if (shouldResolve) run.resolveReady?.();
  }

  async function markAutomationArtifactNotReady(run, payload = {}) {
    if (!run || run.finalized) return;
    recordAutomationArtifactCompletion(run, payload);
    run.startupState = "not-ready";
    run.startupNotReadyReason = payload.reason || payload.status || "artifact-incomplete";
    await writeActiveTaskFn(runtimeDir, buildActiveTaskRecord(run)).catch((err) => (
      ctx.reportRuntimePersistenceWarning("write active task artifact not ready", run.profileId, err, run)
    ));
  }

  function recordAutomationArtifactCompletion(run, payload = {}) {
    if (!run || !payload?.chain) return false;
    run.artifactCompletion = {
      ...(run.artifactCompletion || {}),
      [payload.chain]: payload,
    };
    return true;
  }

  function applyAutomationProgress(run, payload = {}) {
    if (!run || run.finalized) return false;
    const candidate = new Date(payload.at || now());
    const progressAt = Number.isNaN(candidate.getTime()) ? now() : candidate;
    const previousMs = Date.parse(run.lastProgressAt || "");
    if (Number.isFinite(previousMs) && progressAt.getTime() < previousMs) return false;
    run.lastProgressAt = progressAt.toISOString();
    run.lastProgressStep = String(payload.step || "worker-progress");
    run.lastProgressCycle = payload.cycle ?? null;
    return true;
  }

  function queueAutomationProgress(run, payload = {}) {
    if (!applyAutomationProgress(run, payload)) return;
    run.progressWritePromise = Promise.resolve(run.progressWritePromise)
      .catch(() => {})
      .then(async () => {
        await writeActiveTaskFn(runtimeDir, buildActiveTaskRecord(run));
        await resetRecoveryAttemptAfterHealthyProgress(run);
      })
      .catch((err) => ctx.reportRuntimePersistenceWarning(
        "write active task progress",
        run.profileId,
        err,
        run,
      ));
  }

  async function resetRecoveryAttemptAfterHealthyProgress(run) {
    if (run.recoveryAttemptReset || !recoveryHealthyResetMs) return;
    const startedAtMs = Date.parse(run.startedAt || "");
    const progressAtMs = Date.parse(run.lastProgressAt || "");
    if (
      !Number.isFinite(startedAtMs)
      || !Number.isFinite(progressAtMs)
      || progressAtMs - startedAtMs < recoveryHealthyResetMs
    ) {
      return;
    }
    if (recoveryCoordinator) {
      const result = await ctx.coordinateRecoveryPhase({
        phase: "healthy-reset",
        profileId: run.profileId,
        coordinationToken: run.coordinationToken,
        cause: {
          startedAt: run.startedAt,
          lastProgressAt: run.lastProgressAt,
          lastProgressStep: run.lastProgressStep,
        },
      });
      if (result?.status !== "failed") {
        run.recoveryAttemptReset = true;
        if (result?.coordinationToken !== undefined) {
          await updateRunCoordinationToken(run, result.coordinationToken);
        }
      }
      return;
    }
    const desired = await desiredRunStore.read(run.profileId);
    if (desired?.desiredState !== "running" || desired.restartAttempt === 0) {
      run.recoveryAttemptReset = true;
      return;
    }
    await desiredRunStore.write(run.profileId, {
      desiredState: "running",
      restartAttempt: 0,
      recoveryStatus: "running",
      nextRetryAt: null,
      lastReason: null,
    });
    run.recoveryAttemptReset = true;
  }

  async function checkWatchdogs(referenceTime = now()) {
    if (watchdogStaleMs <= 0) return [];
    const checkedAt = new Date(referenceTime);
    const checkedAtMs = checkedAt.getTime();
    const stalledRuns = [];
    for (const run of Array.from(activeRuns.values())) {
      if (
        run.mode !== "loop"
        || run.finalized
        || run.watchdogStopping
        || run.stopOverride
      ) {
        continue;
      }
      const lastProgressAtMs = Date.parse(run.lastProgressAt || run.startedAt || "");
      if (!Number.isFinite(lastProgressAtMs)) continue;
      const staleForMs = checkedAtMs - lastProgressAtMs;
      if (staleForMs <= watchdogStaleMs) continue;
      const preservedExit = run.exitClassification || null;
      const stalled = preservedExit
        ? {
            ...preservedExit,
            stoppedAt: formatDateTime(checkedAt),
            step: run.lastProgressStep || null,
          }
        : {
            reason: "stalled",
            category: "stalled",
            message: `worker 超过 ${Math.ceil(watchdogStaleMs / 1000)} 秒无进展，已停止并等待恢复。`,
            stoppedAt: formatDateTime(checkedAt),
            step: run.lastProgressStep || null,
          };
      run.watchdogStopping = true;
      run.stopOverride = stalled;
      stalledRuns.push({
        profileId: run.profileId,
        staleForMs,
        lastProgressAt: run.lastProgressAt,
        lastProgressStep: run.lastProgressStep,
      });
      await run.logWriter?.write?.(`${JSON.stringify({
        step: "workerStalled",
        profileId: run.profileId,
        staleForMs,
        lastProgressAt: run.lastProgressAt,
        lastProgressStep: run.lastProgressStep,
        preservedExitReason: preservedExit?.reason || null,
      })}\n`);
      try {
        await ctx.stopActiveRun(run, stalled);
      } catch (err) {
        run.watchdogStopping = false;
        throw err;
      }
    }
    return stalledRuns;
  }

  function buildActiveTaskRecord(run) {
    return {
      profileId: run.profileId,
      mode: run.mode,
      runtimeMode: run.runtimeMode,
      pid: run.pid,
      threadId: run.threadId ?? undefined,
      rootDir,
      statusDir: run.statusDir,
      logDir: run.logDir,
      logPath: run.logPath,
      runId: run.runId,
      startedAt: run.startedAt,
      startupState: run.startupState || "starting",
      startupOrigin: run.startupOrigin || "legacy",
      startupConfirmed: Boolean(run.startupConfirmed),
      startupRecoveryOwner: run.startupRecoveryOwnedByProcessManager
        ? "process-manager"
        : "confirmation",
      readyAt: run.readyAt || undefined,
      readyStep: run.readyStep || undefined,
      lastProgressAt: run.lastProgressAt || undefined,
      lastProgressStep: run.lastProgressStep || undefined,
      ...(run.lastProgressCycle != null ? { lastProgressCycle: run.lastProgressCycle } : {}),
      ...(run.coordinationToken !== undefined ? { coordinationToken: run.coordinationToken } : {}),
      ...(run.artifactCompletion && Object.keys(run.artifactCompletion).length
        ? { artifactCompletion: run.artifactCompletion }
        : {}),
      ...(run.startupNotReadyReason ? { startupNotReadyReason: run.startupNotReadyReason } : {}),
    };
  }

  function updateRunCoordinationToken(run, coordinationToken) {
    run.coordinationToken = coordinationToken;
    run.startupRecoveryOwnershipRequested = true;
    if (run.startupConfirmed) run.startupRecoveryOwnedByProcessManager = true;
    if (run.finalized) return Promise.resolve(false);
    return queueRunStateWrite(run, "write active task coordination token");
  }

  async function markStartupConfirmed(run) {
    if (run.startupConfirmed) return true;
    run.startupConfirmed = true;
    if (run.startupRecoveryOwnershipRequested) {
      run.startupRecoveryOwnedByProcessManager = true;
    }
    if (run.finalized) {
      await handleDeferredRunExitRecovery(run);
      return false;
    }
    await queueRunStateWrite(run, "write active task startup confirmation");
    return true;
  }

  async function handleDeferredRunExitRecovery(run) {
    if (
      !run.startupRecoveryOwnedByProcessManager
      || !run.deferredRecoveryExit
      || run.deferredRecoveryHandled
    ) {
      return false;
    }
    run.deferredRecoveryHandled = true;
    await ctx.handleRunExitRecovery(run, run.deferredRecoveryExit, {
      startupOwnershipOverride: true,
    });
    return true;
  }

  function queueRunStateWrite(run, operation) {
    run.coordinationWritePromise = Promise.resolve(run.coordinationWritePromise)
      .catch(() => {})
      .then(() => writeActiveTaskFn(runtimeDir, buildActiveTaskRecord(run)))
      .catch((err) => ctx.reportRuntimePersistenceWarning(
        operation,
        run.profileId,
        err,
        run,
      ));
    return run.coordinationWritePromise;
  }

  return { abortSpawnedRun, attachRunReadyState, markAutomationReady, markAutomationArtifactNotReady, recordAutomationArtifactCompletion, applyAutomationProgress, queueAutomationProgress, resetRecoveryAttemptAfterHealthyProgress, checkWatchdogs, buildActiveTaskRecord, updateRunCoordinationToken, markStartupConfirmed, handleDeferredRunExitRecovery, queueRunStateWrite };
}
