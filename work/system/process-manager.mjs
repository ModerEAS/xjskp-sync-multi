import fsp from "node:fs/promises";
import path from "node:path";
import { DEFAULT_STARTUP_CONFIRM_MS, SESSION_EXPIRED_EXIT_CODE, buildAutomationEnv, getWindowsProcessSnapshot, normalizeMaxParallelTasks } from "./process-manager-env.mjs";
import { Worker } from "node:worker_threads";
import { buildStartupPersistenceCleanupError, createAutomationReadyParser, defaultKillProcess, defaultWarn, formatTimestamp, normalizeNonNegativeInteger, normalizeRuntimeMode, sanitizeExitClassification, waitForExit } from "./process-manager-helpers.mjs";
import { clearActiveTask, clearLastTaskExit, readLastTaskExits, writeActiveTask, writeLastTaskExit } from "./runtime-lock.mjs";
import { clearAutomationStopRequest } from "../automation-stop.mjs";
import { createDesiredRunStore } from "./automation-recovery.mjs";
import { createProgress } from "./process-manager-progress.mjs";
import { createReconcile } from "./process-manager-reconcile.mjs";
import { createRecovery } from "./process-manager-recovery.mjs";
import { createRotatingLogWriter } from "./status-store.mjs";
import { createRuntimeSettingsStore } from "./runtime-settings-store.mjs";
import { createStaleWhileRevalidateSnapshot } from "./process-snapshot-cache.mjs";
import { createStartAdmission } from "./start-admission.mjs";
import { createStartup } from "./process-manager-startup.mjs";
import { createStop } from "./process-manager-stop.mjs";
import { detectLegacyAutomationProcesses, getActionForMode, getMaxParallelTasks } from "./process-manager-env.mjs";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";

export { buildAutomationEnv, detectLegacyAutomationProcesses, getActionForMode, getMaxParallelTasks, getWindowsProcessSnapshot, normalizeMaxParallelTasks };

export function createAutomationRunner(options = {}) {
  const rootDir = options.rootDir || process.cwd();
  const runtimeDir = options.runtimeDir || path.join(rootDir, "runtime");
  const nodeExe = options.nodeExe || process.execPath;
  const nodeScriptPath = options.nodeScriptPath || path.join(rootDir, "work", "inspect-garden-dryrun.mjs");
  const runScriptPath = options.runScriptPath || path.join(rootDir, "work", "run-auto-plant.ps1");
  const processProvider = options.processProvider || getWindowsProcessSnapshot;
  const spawnFn = options.spawnFn || spawn;
  const runtimeMode = normalizeRuntimeMode(
    options.runtimeMode ?? process.env.XJSKP_RUNTIME_MODE ?? (options.spawnFn ? "process" : "worker"),
  );
  const workerFactory = options.workerFactory || ((workerData) => new Worker(new URL("./automation-worker.mjs", import.meta.url), {
    workerData,
  }));
  const killProcessFn = options.killProcessFn || defaultKillProcess;
  const writeActiveTaskFn = options.writeActiveTaskFn || writeActiveTask;
  const writeLastTaskExitFn = options.writeLastTaskExitFn || writeLastTaskExit;
  const clearActiveTaskFn = options.clearActiveTaskFn || clearActiveTask;
  const warnFn = options.warnFn || defaultWarn;
  const startupConfirmMs = normalizeNonNegativeInteger(options.startupConfirmMs ?? process.env.XJSKP_STARTUP_CONFIRM_MS, DEFAULT_STARTUP_CONFIRM_MS);
  const now = options.now || (() => new Date());
  const processSnapshotCacheMs = normalizeNonNegativeInteger(
    options.processSnapshotCacheMs ?? process.env.XJSKP_PROCESS_SNAPSHOT_CACHE_MS,
    5_000,
  );
  const processSnapshot = createStaleWhileRevalidateSnapshot({
    load: processProvider,
    maxAgeMs: processSnapshotCacheMs,
    now: () => now().getTime(),
    onError: (err) => warnFn(`[runtime-warning] process snapshot refresh failed: ${err?.message || err}`),
  });
  const loadProcessesFresh = () => processSnapshot.refresh();
  if (!options.processProvider) processSnapshot.prime();
  const configuredMaxParallelTasks = Object.prototype.hasOwnProperty.call(options, "maxParallelTasks")
    ? options.maxParallelTasks
    : process.env.XJSKP_MAX_PARALLEL_TASKS;
  const maxParallelTasks = normalizeMaxParallelTasks(configuredMaxParallelTasks);
  const startAdmission = createStartAdmission({ maxParallelTasks });
  const systemOperationCoordinator = options.systemOperationCoordinator || null;
  const activeRuns = new Map();
  const recentExits = new Map();
  const pendingExits = new Map();
  const recoveryJobs = new Map();
  const runningRecoveryJobs = new Map();
  const recoveryScheduleFlights = new Map();
  let recoveryPaused = false;
  const runtimeSettingsStore = options.runtimeSettingsStore || createRuntimeSettingsStore({ runtimeDir });
  const desiredRunStore = options.desiredRunStore || createDesiredRunStore({ runtimeDir, now });
  const profileLoader = options.profileLoader || null;
  const recoveryCoordinator = typeof options.recoveryCoordinator === "function"
    ? options.recoveryCoordinator
    : null;
  const setRecoveryTimerFn = options.setRecoveryTimerFn || setTimeout;
  const clearRecoveryTimerFn = options.clearRecoveryTimerFn || clearTimeout;
  const recoveryHealthyResetMs = normalizeNonNegativeInteger(
    options.recoveryHealthyResetMs ?? process.env.XJSKP_RECOVERY_HEALTHY_RESET_MS,
    10 * 60 * 1000,
  );
  // 分阶段优雅停止的时长（spec: docs/specs/2026-12-09-graceful-stop/）：
  //   gracefulStopMs      软停基础期，保持老默认值 2000ms（已经停住的场景不被拖慢）；
  //   gracefulStopDrainMs 软停排空总上限，默认 30000ms：只有检测到「新鲜的在途请求记录」才延长等待，
  //                       覆盖一条游戏 WS 请求 20 秒超时 + 结果处理/写盘余量；
  //   gracefulStopHardMs  硬停期，默认 min(5000, 软停基础值)：给 worker 发中断信号后再等这么久。
  const gracefulStopMs = normalizeNonNegativeInteger(options.gracefulStopMs, 2_000);
  const gracefulStopDrainMs = normalizeNonNegativeInteger(
    options.gracefulStopDrainMs ?? process.env.AUTO_GRACEFUL_STOP_MS,
    30_000,
  );
  const gracefulStopHardMs = normalizeNonNegativeInteger(
    options.gracefulStopHardMs ?? process.env.AUTO_GRACEFUL_STOP_HARD_MS,
    Math.min(5_000, gracefulStopMs),
  );
  const stopPhaseLogger = typeof options.stopPhaseLogger === "function"
    ? options.stopPhaseLogger
    : (payload) => console.log(JSON.stringify(payload));
  const watchdogStaleMs = normalizeNonNegativeInteger(
    options.watchdogStaleMs ?? process.env.XJSKP_WATCHDOG_STALE_MS,
    180_000,
  );
  const watchdogIntervalMs = normalizeNonNegativeInteger(
    options.watchdogIntervalMs ?? process.env.XJSKP_WATCHDOG_INTERVAL_MS,
    30_000,
  );
  const watchdogTimer = watchdogIntervalMs > 0
    ? setInterval(() => {
      ctx.checkWatchdogs().catch((err) => warnFn(
        `[runtime-warning] watchdog check failed: ${err?.message || err}`,
      ));
    }, watchdogIntervalMs)
    : null;
  watchdogTimer?.unref?.();
  const ctx = {
    activeRuns,
    clearActiveTaskFn,
    clearRecoveryTimerFn,
    desiredRunStore,
    gracefulStopMs,
    gracefulStopDrainMs,
    gracefulStopHardMs,
    stopPhaseLogger,
    killProcessFn,
    loadProcessesFresh,
    maxParallelTasks,
    nodeScriptPath,
    now,
    pendingExits,
    processSnapshot,
    profileLoader,
    recentExits,
    recoveryCoordinator,
    recoveryHealthyResetMs,
    recoveryJobs,
    recoveryScheduleFlights,
    rootDir,
    runScriptPath,
    runningRecoveryJobs,
    runtimeDir,
    runtimeMode,
    setRecoveryTimerFn,
    startAdmission,
    startupConfirmMs,
    systemOperationCoordinator,
    warnFn,
    watchdogStaleMs,
    writeActiveTaskFn,
    writeLastTaskExitFn,
    get recoveryPaused() { return recoveryPaused; },
    set recoveryPaused(value) { recoveryPaused = value; },
  };
  Object.assign(ctx, createStartup(ctx), createStop(ctx), createRecovery(ctx), createReconcile(ctx), createProgress(ctx));

  // 仅在调用方确认同一账号已成功写回完整的新登录凭据后调用。
  // 只清除旧的会话过期退出记录（内存优先视图 + 持久记录），其他原因或其他账号不动。
  async function confirmFreshLogin(profileId) {
    if (!profileId) return false;
    await ctx.settlePendingExits();
    let cleared = false;
    if (recentExits.get(profileId)?.reason === "session-expired") {
      recentExits.delete(profileId);
      cleared = true;
    }
    const persistedExit = (await readLastTaskExits(runtimeDir))[profileId];
    if (persistedExit?.reason === "session-expired") {
      await clearLastTaskExit(runtimeDir, profileId);
      cleared = true;
    }
    return cleared;
  }

  async function spawnAutomation(profile, mode, spawnOptions = {}) {
    const profileId = profile.id;
    const statusDir = path.join(runtimeDir, "status", profileId);
    const logDir = path.join(runtimeDir, "logs", profileId);
    await fsp.mkdir(statusDir, { recursive: true });
    await fsp.mkdir(logDir, { recursive: true });
    const timestamp = formatTimestamp(now());
    const logPath = path.join(logDir, `auto-plant-${timestamp}.log`);
    const settingsPath = runtimeSettingsStore.settingsPath(profileId);
    if (!spawnOptions.skipRuntimeSettingsWrite) {
      await runtimeSettingsStore.write(profileId, profile.settings);
      await runtimeSettingsStore.drain(profileId);
    }
    const runId = randomUUID();
    const env = buildAutomationEnv({
      profileEnv: profile.env,
      profileId,
      settingsPath,
      runtimeDir,
      mode,
      statusDir,
      logPath,
      automationRunId: runId,
      baseEnv: process.env,
    });
    await clearAutomationStopRequest(env.TEAM_ORDER_STOP_PATH);
    recentExits.delete(profileId);
    await clearLastTaskExit(runtimeDir, profileId);
    await fsp.writeFile(logPath, "", "utf8");
    const logWriter = createRotatingLogWriter(logPath);
    const run = runtimeMode === "process"
      ? startProcessAutomation({ profileId, mode, statusDir, logDir, logPath, env, logWriter, runId })
      : startWorkerAutomation({ profileId, mode, statusDir, logDir, logPath, env, logWriter, runId });
    run.coordinationToken = spawnOptions.coordinationToken;
    run.startupOrigin = spawnOptions.startupOrigin || "legacy";
    run.startupConfirmed = false;
    activeRuns.set(profileId, run);
    try {
      await writeActiveTaskFn(runtimeDir, ctx.buildActiveTaskRecord(run));
    } catch (err) {
      run.stopOverride = {
        reason: "startup-persistence-failed",
        category: "runtime",
        message: "启动任务登记失败，已停止未登记的执行实例。",
      };
      try {
        await ctx.stopActiveRun(run, run.stopOverride);
        await waitForExit(run);
      } catch (cleanupError) {
        run.registrationStatus = "startup-persistence-failed-pending-cleanup";
        run.registrationError = err;
        run.cleanupError = cleanupError;
        throw buildStartupPersistenceCleanupError(err, cleanupError, run);
      }
      await run.logWriter?.settle?.();
      throw err;
    }
    return run;
  }

  function startProcessAutomation({ profileId, mode, statusDir, logDir, logPath, env, logWriter, runId }) {
    const child = spawnFn(nodeExe, [nodeScriptPath], {
      cwd: rootDir,
      env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let run = null;
    const parseReady = createAutomationReadyParser((payload) => ctx.markAutomationReady(run, payload));
    child.stdout?.on("data", (chunk) => {
      logWriter.write(chunk);
      parseReady(chunk);
    });
    child.stderr?.on("data", (chunk) => {
      logWriter.write(chunk);
      parseReady(chunk);
    });
    run = {
      profileId,
      mode,
      runtimeMode: "process",
      pid: child.pid,
      statusDir,
      logDir,
      logPath,
      runId,
      startedAt: now().toISOString(),
      handle: child,
      child,
      logWriter,
      artifactCompletion: {},
    };
    ctx.attachRunReadyState(run);
    child.once("exit", (exitCode, signal) => {
      const forcedStop = run.forcedStop || null;
      const stopped = run.stopOverride || forcedStop;
      run.exitPromise = ctx.finalizeRunExit(
        run,
        forcedStop ? SESSION_EXPIRED_EXIT_CODE : exitCode,
        forcedStop ? null : signal,
        stopped,
      )
        .finally(() => pendingExits.delete(profileId));
      pendingExits.set(profileId, run.exitPromise);
    });
    return run;
  }

  function startWorkerAutomation({ profileId, mode, statusDir, logDir, logPath, env, logWriter, runId }) {
    const workerData = { rootDir, env, profileId, mode };
    const worker = workerFactory(workerData);
    const run = {
      profileId,
      mode,
      runtimeMode: "worker",
      pid: worker.pid || process.pid,
      threadId: worker.threadId ?? null,
      statusDir,
      logDir,
      logPath,
      runId,
      startedAt: now().toISOString(),
      handle: worker,
      worker,
      logWriter,
      artifactCompletion: {},
    };
    ctx.attachRunReadyState(run);
    worker.on("message", (message) => {
      if (message?.type === "log") {
        logWriter.write(message.text || "");
      }
      if (message?.type === "automationReady") {
        ctx.recordAutomationArtifactCompletion(run, message.artifactCompletion);
        ctx.markAutomationReady(run, message);
      }
      if (message?.type === "automationArtifactNotReady") {
        ctx.markAutomationArtifactNotReady(run, message);
      }
      if (message?.type === "artifactCompletion") {
        ctx.recordAutomationArtifactCompletion(run, message);
      }
      if (message?.type === "automationProgress") {
        ctx.queueAutomationProgress(run, message);
      }
      if (message?.type === "automationExit" && message.classification) {
        run.exitClassification = sanitizeExitClassification(message.classification);
      }
      if (
        message?.type === "teamOrderStatus"
        && message.profileId === run.profileId
      ) {
        run.teamOrderStatus = message.status || null;
      }
    });
    worker.once("error", (err) => {
      logWriter.write(`${JSON.stringify({
        step: "workerError",
        profileId,
        message: err?.message || String(err),
      })}\n`);
    });
    worker.once("exit", (exitCode) => {
      const forcedStop = run.forcedStop || null;
      const stopped = run.stopOverride || forcedStop;
      run.exitPromise = ctx.finalizeRunExit(
        run,
        forcedStop ? SESSION_EXPIRED_EXIT_CODE : exitCode,
        null,
        stopped,
      )
        .finally(() => pendingExits.delete(profileId));
      pendingExits.set(profileId, run.exitPromise);
    });
    return run;
  }

  ctx.spawnAutomation = spawnAutomation;
  ctx.startProcessAutomation = startProcessAutomation;
  ctx.startWorkerAutomation = startWorkerAutomation;

  return {
    runtime: ctx.runtime,
    snapshot: ctx.snapshot,
    startLoop: ctx.startLoop,
    beginAutomationAlreadyCoordinated: ctx.beginAutomationAlreadyCoordinated,
    beginRunOnce: ctx.beginRunOnce,
    runOnce: ctx.runOnce,
    stop: ctx.stop,
    stopLegacy: ctx.stopLegacy,
    checkWatchdogs: ctx.checkWatchdogs,
    restoreDesiredLoops: ctx.restoreDesiredLoops,
    shutdown: ctx.shutdown,
    confirmFreshLogin,
  };
}
