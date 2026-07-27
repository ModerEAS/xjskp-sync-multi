import { spawn, spawnSync } from "node:child_process";
import fsp from "node:fs/promises";
import path from "node:path";
import { Worker } from "node:worker_threads";
import {
  clearLastTaskExit,
  clearActiveTask,
  evaluateActiveTask,
  readActiveTask,
  readActiveTasks,
  readLastTaskExit,
  readLastTaskExits,
  writeLastTaskExit,
  writeActiveTask,
} from "./runtime-lock.mjs";
import { createRotatingLogWriter } from "./status-store.mjs";
import { createStartAdmission } from "./start-admission.mjs";
import { createRuntimeSettingsStore } from "./runtime-settings-store.mjs";
import {
  clearAutomationStopRequest,
  writeAutomationStopRequest,
} from "../automation-stop.mjs";

const SESSION_EXPIRED_EXIT_CODE = 42;
const EXPERIENCE_GUARD_EXIT_CODE = 43;
const SESSION_EXPIRED_STOP_MESSAGE = "检测到账号在其他设备登录或会话已失效，自动化循环已自动停止。";
const EXPERIENCE_GUARD_STOP_MESSAGE = "经验保护已停止收益任务。";
const DEFAULT_MAX_PARALLEL_TASKS = 3;
const DEFAULT_STARTUP_CONFIRM_MS = 0;
const STARTUP_NOT_READY_MESSAGE = "启动失败：worker 未完成启动确认，请稍后刷新状态。";

export function getActionForMode(mode) {
  if (mode === "loop") return "auto-loop";
  if (mode === "once") return "auto-loop";
  if (mode === "orders") return "orders-status";
  throw new Error(`Unsupported automation mode: ${mode}`);
}

export function getMaxParallelTasks(env = process.env) {
  return normalizeMaxParallelTasks(env.XJSKP_MAX_PARALLEL_TASKS);
}

export function buildAutomationEnv({
  profileEnv,
  profileId,
  settingsPath,
  mode,
  statusDir,
  logPath,
  baseEnv = process.env,
  loopMinIntervalSeconds = 30,
  loopMaxIntervalSeconds = 58,
}) {
  const action = getActionForMode(mode);
  const env = {
    ...baseEnv,
    ...profileEnv,
    ACTION: action,
    SUMMARY_ONLY: "1",
    XJSKP_MANAGED_LOGGING: "1",
    STATUS_DOC_DIR: statusDir,
    STATUS_HTML_PATH: path.join(statusDir, "garden-status.html"),
    STATUS_MD_PATH: pathDirJoin(statusDir, "garden-status.md"),
    STATUS_JSON_PATH: path.join(statusDir, "garden-status.json"),
    ORDER_STATUS_JSON_PATH: path.join(statusDir, "order-status.json"),
    TEAM_ORDER_STOP_PATH: path.join(statusDir, "team-order-stop.json"),
    ...(profileId ? { PROFILE_ID: profileId } : {}),
    ...(settingsPath ? { PROFILE_SETTINGS_PATH: settingsPath, FLOWER_RACK_SETTINGS_PATH: settingsPath } : {}),
    LOOP_INTERVAL_MIN_SECONDS: String(loopMinIntervalSeconds),
    LOOP_INTERVAL_MAX_SECONDS: String(loopMaxIntervalSeconds),
    ...(mode === "once" ? { MAX_CYCLES: "1" } : {}),
  };
  delete env.AUTO_PLANT_LOG_PATH;
  return env;
}

function pathDirJoin(...parts) {
  return path.join(...parts);
}

export function detectLegacyAutomationProcesses({
  processes,
  selfPid = process.pid,
  managedPids = new Set(),
  nodeScriptPath,
  runScriptPath,
}) {
  const nodeNeedle = normalizeForMatch(nodeScriptPath);
  const runNeedle = normalizeForMatch(runScriptPath);
  return processes
    .filter((item) => {
      const pid = Number(item.ProcessId ?? item.pid);
      if (!pid || pid === selfPid || managedPids.has(pid)) return false;
      const commandLine = normalizeForMatch(item.CommandLine ?? item.commandLine ?? "");
      if (!commandLine) return false;
      const isLoopScript = commandLine.includes(runNeedle) && /(^|\s)-loop(\s|$)/i.test(commandLine);
      const isNodeAutomation = commandLine.includes(nodeNeedle);
      return isLoopScript || isNodeAutomation;
    })
    .map((item) => ({
      pid: Number(item.ProcessId ?? item.pid),
      name: item.Name ?? item.name ?? "",
      commandLine: item.CommandLine ?? item.commandLine ?? "",
    }));
}

export async function getWindowsProcessSnapshot() {
  const result = spawnSync("powershell", [
    "-NoProfile",
    "-ExecutionPolicy",
    "Bypass",
    "-Command",
    "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine | ConvertTo-Json -Depth 3",
  ], {
    encoding: "utf8",
    windowsHide: true,
  });
  if (result.status !== 0) {
    throw new Error((result.stderr || result.stdout || "Unable to inspect Windows processes").trim());
  }
  const text = String(result.stdout || "").trim();
  if (!text) return [];
  const json = JSON.parse(text);
  return Array.isArray(json) ? json : [json];
}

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
  const maxParallelTasks = normalizeMaxParallelTasks(options.maxParallelTasks ?? process.env.XJSKP_MAX_PARALLEL_TASKS);
  const startAdmission = createStartAdmission({ maxParallelTasks });
  const activeRuns = new Map();
  const recentExits = new Map();
  const pendingExits = new Map();
  const runtimeSettingsStore = options.runtimeSettingsStore || createRuntimeSettingsStore({ runtimeDir });
  const gracefulStopMs = normalizeNonNegativeInteger(options.gracefulStopMs, 2_000);

  async function runtime() {
    await settlePendingExits();
    const processes = await processProvider();
    await reconcileSessionExpiredActiveRuns();
    const statuses = await getPersistedActiveStatuses(processes);
    const reconciledStatuses = [];
    for (const status of statuses) {
      let nextStatus = await reconcileSessionExpiredPersistedTask(status);
      nextStatus = await reconcileDeadPersistedTask(nextStatus);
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
    const activeByProfile = Object.fromEntries(activeTasks.map((task) => [task.profileId, task]));
    const managedPids = getManagedPids(activeStatuses, processes);
    const legacyProcesses = detectLegacy(processes, managedPids);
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
    };
  }

  async function startLoop(profile) {
    const processes = await processProvider();
    const reservation = await reserveStart(profile.id, processes);
    try {
      const stoppedLegacyProcesses = await stopLegacyProcesses(processes);
      const run = await spawnAutomation(profile, "loop");
      const confirmed = await confirmStartup(run);
      return {
        ...confirmed,
        ...(stoppedLegacyProcesses.length ? { stoppedLegacyProcesses } : {}),
      };
    } finally {
      reservation.release();
    }
  }

  async function snapshot() {
    const processes = await processProvider();
    const statuses = await getPersistedActiveStatuses(processes);
    const observedStatuses = [];
    for (const status of statuses) observedStatuses.push(await observePersistedTask(status));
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
      legacyProcesses: detectLegacy(processes, getManagedPids(activeStatuses, processes)),
    };
  }

  async function runOnce(profile, mode) {
    const begun = await beginRunOnce(profile, mode);
    return await begun.waitForExit();
  }

  async function beginRunOnce(profile, mode) {
    const processes = await processProvider();
    const reservation = await reserveStart(profile.id, processes);
    try {
      await stopLegacyProcesses(processes);
      const run = await spawnAutomation(profile, mode);
      return { waitForExit: () => waitForExit(run) };
    } finally {
      reservation.release();
    }
  }

  async function stop(profileId = null) {
    if (profileId == null) {
      const statuses = await getPersistedActiveStatuses(await processProvider());
      const ids = new Set([
        ...Array.from(activeRuns.keys()),
        ...statuses.filter((status) => status.exists && status.task?.profileId).map((status) => status.task.profileId),
      ]);
      const stoppedTasks = [];
      for (const id of ids) {
        const result = await stopOne(id);
        if (result.stopped) stoppedTasks.push(result);
      }
      return {
        stopped: stoppedTasks.length > 0,
        count: stoppedTasks.length,
        stoppedTasks,
      };
    }
    return await stopOne(profileId);
  }

  async function stopLegacy() {
    const processes = await processProvider();
    const stoppedProcesses = await stopLegacyProcesses(processes);
    return {
      stopped: stoppedProcesses.length > 0,
      count: stoppedProcesses.length,
      stoppedProcesses,
    };
  }

  async function stopLegacyProcesses(processes) {
    const statuses = await getPersistedActiveStatuses(processes);
    const legacyProcesses = detectLegacy(processes, getManagedPids(statuses, processes));
    const stoppedProcesses = [];
    for (const item of legacyProcesses) {
      await killProcessFn(item.pid);
      stoppedProcesses.push(item);
    }
    return stoppedProcesses;
  }

  async function confirmStartup(run) {
    if (!startupConfirmMs) return summarizeActive(run);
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

    await settlePendingExits();
    if (result === "ready" || run.readyAt) return summarizeActive(run);
    if (result === "exit" || run.finalized || run.exitCode != null || run.signal) {
      const exit = run.exitRecord || recentExits.get(run.profileId) || await readLastTaskExit(runtimeDir, run.profileId);
      throw buildAutomationStartError(run.profileId, exit || buildLastTaskExit(run));
    }

    const status = await getPersistedActive(await processProvider(), run.profileId);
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

  async function stopOne(profileId) {
    const run = activeRuns.get(profileId);
    if (run) {
      const stopped = buildOperatorStop(now());
      run.stopOverride = stopped;
      const wait = waitForExit(run);
      await stopActiveRun(run, stopped);
      const result = await wait;
      activeRuns.delete(profileId);
      await safeClearActiveTask(profileId, run);
      return { stopped: true, ...result };
    }

    const persisted = await getPersistedActive(await processProvider(), profileId);
    if (!persisted.exists) return { stopped: false, reason: "not-running", profileId };
    const stopped = buildOperatorStop(now());
    if (persisted.healthy) {
      const statusDir = persisted.task.statusDir
        || path.join(runtimeDir, "status", profileId);
      await writeAutomationStopRequest(
        path.join(statusDir, "team-order-stop.json"),
        "user-stop",
      );
      await delay(gracefulStopMs);
      const afterGrace = await getPersistedActive(await processProvider(), profileId);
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
    await safeWriteLastTaskExit(exit, persisted.task);
    await safeClearActiveTask(profileId, persisted.task);
    return { stopped: true, ...summarizePersistedTask(persisted), ...stopped };
  }

  async function spawnAutomation(profile, mode) {
    const profileId = profile.id;
    const statusDir = path.join(runtimeDir, "status", profileId);
    const logDir = path.join(runtimeDir, "logs", profileId);
    await fsp.mkdir(statusDir, { recursive: true });
    await fsp.mkdir(logDir, { recursive: true });
    const timestamp = formatTimestamp(now());
    const logPath = path.join(logDir, `auto-plant-${timestamp}.log`);
    const settingsPath = runtimeSettingsStore.settingsPath(profileId);
    await runtimeSettingsStore.write(profileId, profile.settings);
    await runtimeSettingsStore.drain(profileId);
    const env = buildAutomationEnv({
      profileEnv: profile.env,
      profileId,
      settingsPath,
      mode,
      statusDir,
      logPath,
      baseEnv: process.env,
    });
    await clearAutomationStopRequest(env.TEAM_ORDER_STOP_PATH);
    recentExits.delete(profileId);
    await clearLastTaskExit(runtimeDir, profileId);
    await fsp.writeFile(logPath, "", "utf8");
    const logWriter = createRotatingLogWriter(logPath);
    const run = runtimeMode === "process"
      ? startProcessAutomation({ profileId, mode, statusDir, logDir, logPath, env, logWriter })
      : startWorkerAutomation({ profileId, mode, statusDir, logDir, logPath, env, logWriter });
    activeRuns.set(profileId, run);
    try {
      await writeActiveTaskFn(runtimeDir, buildActiveTaskRecord(run));
    } catch (err) {
      run.stopOverride = {
        reason: "startup-persistence-failed",
        category: "runtime",
        message: "启动任务登记失败，已停止未登记的执行实例。",
      };
      try {
        await stopActiveRun(run, run.stopOverride);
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

  function startProcessAutomation({ profileId, mode, statusDir, logDir, logPath, env, logWriter }) {
    const child = spawnFn(nodeExe, [nodeScriptPath], {
      cwd: rootDir,
      env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let run = null;
    const parseReady = createAutomationReadyParser((payload) => markAutomationReady(run, payload));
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
      startedAt: now().toISOString(),
      handle: child,
      child,
      logWriter,
    };
    attachRunReadyState(run);
    child.once("exit", (exitCode, signal) => {
      const forcedStop = run.forcedStop || null;
      const stopped = run.stopOverride || forcedStop;
      run.exitPromise = finalizeRunExit(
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

  function startWorkerAutomation({ profileId, mode, statusDir, logDir, logPath, env, logWriter }) {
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
      startedAt: now().toISOString(),
      handle: worker,
      worker,
      logWriter,
    };
    attachRunReadyState(run);
    const parseReady = createAutomationReadyParser((payload) => markAutomationReady(run, payload));
    worker.on("message", (message) => {
      if (message?.type === "log") {
        logWriter.write(message.text || "");
        parseReady(message.text || "");
      }
      if (message?.type === "automationReady") {
        markAutomationReady(run, message);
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
      run.exitPromise = finalizeRunExit(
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

  async function finalizeRunExit(run, exitCode, signal, stopped = null) {
    if (run.finalized) return run.exitRecord || null;
    run.finalized = true;
    run.exitCode = exitCode;
    run.signal = signal;
    run.exitedAt = now().toISOString();
    await run.logWriter?.settle();
    activeRuns.delete(run.profileId);
    const statusStopped = stopped || await readAutomationStopped(run.statusDir);
    const exit = buildLastTaskExit(run, statusStopped);
    run.exitRecord = exit;
    recentExits.set(run.profileId, exit);
    await safeWriteLastTaskExit(exit, run);
    await safeClearActiveTask(run.profileId, run);
    return exit;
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

  async function reserveStart(profileId, processes) {
    return await startAdmission.reserve(profileId, async () => {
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
      if (!stopped) continue;
      run.forcedStop = stopped;
      try {
        await stopActiveRun(run);
      } catch {}
      await finalizeRunExit(run, SESSION_EXPIRED_EXIT_CODE, null, stopped);
    }
  }

  async function reconcileSessionExpiredPersistedTask(activeTask) {
    if (!activeTask?.exists || !activeTask.task) return activeTask;
    const stopped = await readSessionExpiredStop(activeTask.task.statusDir);
    if (!stopped) return activeTask;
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
    return { exists: false, healthy: false, reason: "session-expired", task: activeTask.task };
  }

  async function observePersistedTask(activeTask) {
    if (!activeTask?.exists || !activeTask.task) return activeTask;
    const stopped = await readSessionExpiredStop(activeTask.task.statusDir);
    return stopped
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
    return { exists: false, healthy: false, reason: "pid-not-found", task: activeTask.task };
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

  function attachRunReadyState(run) {
    run.startupState = "starting";
    run.readyPromise = new Promise((resolve) => {
      run.resolveReady = resolve;
    });
  }

  async function markAutomationReady(run, payload = {}) {
    if (!run || run.finalized) return;
    let shouldResolve = false;
    if (!run.readyAt) {
      run.readyAt = payload.readyAt || now().toISOString();
      run.readyStep = payload.step || "automationReady";
      run.startupState = "ready";
      shouldResolve = true;
    }
    await writeActiveTask(runtimeDir, buildActiveTaskRecord(run)).catch((err) => (
      reportRuntimePersistenceWarning("write active task ready", run.profileId, err, run)
    ));
    if (shouldResolve) run.resolveReady?.();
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
      startedAt: run.startedAt,
      startupState: run.startupState || "starting",
      readyAt: run.readyAt || undefined,
      readyStep: run.readyStep || undefined,
    };
  }

  async function stopActiveRun(run, stopped = null) {
    if (stopped) run.stopOverride = stopped;
    if (stopped?.reason === "user-stopped") {
      const stopPath = path.join(run.statusDir, "team-order-stop.json");
      await writeAutomationStopRequest(stopPath, "user-stop");
      if (run.runtimeMode === "worker" && run.worker?.postMessage) {
        run.worker.postMessage({ type: "stop", reason: "user-stop" });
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

  return {
    runtime,
    snapshot,
    startLoop,
    beginRunOnce,
    runOnce,
    stop,
    stopLegacy,
  };
}

function normalizeNonNegativeInteger(value, fallback) {
  if (value === null || value === undefined || value === "") return fallback;
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(0, Math.floor(number));
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitForExit(run) {
  if (run.exitPromise || run.exitCode != null || run.signal) {
    return Promise.resolve(run.exitPromise).then(() => summarizeActive(run));
  }
  return new Promise((resolve) => {
    run.handle.once("exit", () => {
      Promise.resolve(run.exitPromise).then(() => resolve(summarizeActive(run)));
    });
  });
}

async function waitForGracefulExit(run, timeoutMs) {
  if (run.finalized || run.exitCode != null || run.signal) return true;
  if (timeoutMs <= 0) return false;
  return await new Promise((resolve) => {
    const onExit = () => {
      clearTimeout(timeout);
      resolve(true);
    };
    const timeout = setTimeout(() => {
      run.handle.off?.("exit", onExit);
      resolve(false);
    }, timeoutMs);
    run.handle.once("exit", onExit);
  });
}

function summarizeActive(run) {
  const exit = run.exitRecord || null;
  return {
    profileId: run.profileId,
    mode: run.mode,
    runtimeMode: run.runtimeMode || "process",
    pid: run.pid,
    threadId: run.threadId ?? null,
    statusDir: run.statusDir,
    logDir: run.logDir,
    logPath: run.logPath,
    startedAt: run.startedAt,
    startupState: run.startupState || (run.readyAt ? "ready" : undefined),
    readyAt: run.readyAt || null,
    readyStep: run.readyStep || null,
    teamOrderStatus: run.teamOrderStatus || null,
    exitedAt: run.exitedAt || null,
    exitCode: run.exitCode ?? null,
    signal: run.signal || null,
    ...(exit?.reason ? { reason: exit.reason } : {}),
    ...(exit?.category ? { category: exit.category } : {}),
    ...(exit?.message ? { message: exit.message } : {}),
    ...(exit?.stoppedAt ? { stoppedAt: exit.stoppedAt } : {}),
  };
}

function summarizePersistedTask(status) {
  const task = status.task || {};
  return {
    profileId: task.profileId,
    mode: task.mode,
    runtimeMode: task.runtimeMode || "process",
    pid: task.pid,
    threadId: task.threadId ?? null,
    statusDir: task.statusDir,
    logDir: task.logDir,
    logPath: task.logPath,
    startedAt: task.startedAt,
    startupState: task.startupState || (task.readyAt ? "ready" : undefined),
    readyAt: task.readyAt || null,
    readyStep: task.readyStep || null,
    exitedAt: null,
    exitCode: null,
    signal: null,
    lockStatus: status.reason,
  };
}

function summarizeUnpersistedManagedRun(run) {
  return {
    ...summarizeActive(run),
    lockStatus: "not-persisted",
    registrationStatus: run.registrationStatus,
    registrationError: summarizeRuntimeError(run.registrationError),
    cleanupError: summarizeRuntimeError(run.cleanupError),
  };
}

function summarizeMemoryManagedTask(task) {
  return {
    exists: true,
    healthy: true,
    reason: task.registrationStatus,
    task,
  };
}

function summarizeRuntimeError(err) {
  if (!err) return null;
  return {
    code: err.code || null,
    message: err.message || String(err),
  };
}

function buildLastTaskExit(run, stopped = null) {
  const classified = classifyTaskExit(run.exitCode, run.signal);
  return {
    profileId: run.profileId,
    mode: run.mode,
    runtimeMode: run.runtimeMode || "process",
    pid: run.pid,
    threadId: run.threadId ?? null,
    statusDir: run.statusDir,
    logDir: run.logDir,
    logPath: run.logPath,
    startedAt: run.startedAt,
    startupState: run.startupState || (run.readyAt ? "ready" : undefined),
    readyAt: run.readyAt || null,
    readyStep: run.readyStep || null,
    exitedAt: run.exitedAt || null,
    exitCode: run.exitCode ?? null,
    signal: run.signal || null,
    ...classified,
    ...(stopped?.message ? { message: stopped.message } : {}),
    ...(stopped?.category ? { category: stopped.category } : {}),
    ...(stopped?.reason ? { reason: stopped.reason } : {}),
    ...(stopped?.stoppedAt ? { stoppedAt: stopped.stoppedAt } : {}),
    ...(stopped?.cycle != null ? { cycle: stopped.cycle } : {}),
    ...(stopped?.step ? { step: stopped.step } : {}),
    ...(stopped?.experienceGuard ? { experienceGuard: stopped.experienceGuard } : {}),
  };
}

function buildAutomationStartError(profileId, exit = null) {
  const reason = exit?.reason || "start-failed";
  const message = reason === "session-expired"
    ? "账号会话失效，请先验证账号。"
    : (exit?.message || "启动失败：未检测到运行中的任务。");
  const err = new Error(message);
  err.code = "AUTOMATION_START_FAILED";
  err.statusCode = reason === "session-expired" ? 422 : 409;
  err.profileId = profileId;
  err.reason = reason;
  err.category = exit?.category || "runtime";
  err.exitCode = exit?.exitCode ?? null;
  err.lastExit = exit || null;
  return err;
}

function buildStartupPersistenceCleanupError(persistenceError, cleanupError, run) {
  const persistenceMessage = persistenceError?.message || String(persistenceError);
  const cleanupMessage = cleanupError?.message || String(cleanupError);
  const err = new Error(
    `启动任务登记失败，且未能停止执行实例：${persistenceMessage}; 清理失败：${cleanupMessage}`,
    { cause: persistenceError },
  );
  err.code = persistenceError?.code || "ACTIVE_TASK_PERSISTENCE_FAILED";
  err.profileId = run.profileId;
  err.runtimeMode = run.runtimeMode;
  err.persistenceError = persistenceError;
  err.cleanupError = cleanupError;
  return err;
}

function buildOperatorStop(now) {
  return {
    reason: "user-stopped",
    category: "operator",
    message: "用户停止。",
    stoppedAt: formatDateTime(now),
  };
}

function createAutomationReadyParser(onReady) {
  let buffer = "";
  return (chunk) => {
    buffer += String(chunk || "");
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || "";
    for (const line of lines) {
      const payload = parseAutomationReadyLine(line);
      if (payload) onReady(payload);
    }
  };
}

function parseAutomationReadyLine(line) {
  const text = String(line || "").trim();
  if (!text || !text.startsWith("{")) return null;
  try {
    const payload = JSON.parse(text);
    return payload?.step === "automationReady" ? payload : null;
  } catch {
    return null;
  }
}

function classifyTaskExit(exitCode, signal) {
  if (Number(exitCode) === SESSION_EXPIRED_EXIT_CODE) {
    return {
      reason: "session-expired",
      category: "login-state",
      message: SESSION_EXPIRED_STOP_MESSAGE,
    };
  }
  if (Number(exitCode) === EXPERIENCE_GUARD_EXIT_CODE) {
    return {
      reason: "experience-guard",
      category: "experience-guard",
      message: EXPERIENCE_GUARD_STOP_MESSAGE,
    };
  }
  if (signal) {
    return {
      reason: "stopped",
      category: "operator",
      message: "任务已停止。",
    };
  }
  if (Number(exitCode || 0) === 0) {
    return {
      reason: "completed",
      category: "normal",
      message: "任务已完成。",
    };
  }
  return {
    reason: "error",
    category: "runtime",
    message: `任务异常退出，退出码 ${exitCode ?? "-"}`,
  };
}

function mostRecentExit(lastTaskExits = {}) {
  return Object.values(lastTaskExits)
    .sort((a, b) => String(b.updatedAt || b.exitedAt || "").localeCompare(String(a.updatedAt || a.exitedAt || "")))[0] || null;
}

function normalizeMaxParallelTasks(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 1) return DEFAULT_MAX_PARALLEL_TASKS;
  return Math.floor(number);
}

function normalizeRuntimeMode(value) {
  return value === "process" ? "process" : "worker";
}

function normalizeForMatch(value) {
  return String(value ?? "").replace(/\//g, "\\").toLowerCase();
}

function addDescendantPids(managedPids, processes = []) {
  if (!managedPids?.size || !Array.isArray(processes) || !processes.length) return managedPids;
  const childrenByParent = new Map();
  for (const item of processes) {
    const pid = Number(item.ProcessId ?? item.pid);
    const parentPid = Number(item.ParentProcessId ?? item.parentProcessId ?? item.ppid);
    if (!pid || !parentPid) continue;
    if (!childrenByParent.has(parentPid)) childrenByParent.set(parentPid, []);
    childrenByParent.get(parentPid).push(pid);
  }

  const queue = Array.from(managedPids);
  for (let index = 0; index < queue.length; index++) {
    const parentPid = queue[index];
    for (const childPid of childrenByParent.get(parentPid) || []) {
      if (managedPids.has(childPid)) continue;
      managedPids.add(childPid);
      queue.push(childPid);
    }
  }
  return managedPids;
}

function formatTimestamp(date) {
  const d = date instanceof Date ? date : new Date(date);
  const pad = (n) => String(n).padStart(2, "0");
  return [
    d.getFullYear(),
    pad(d.getMonth() + 1),
    pad(d.getDate()),
    "-",
    pad(d.getHours()),
    pad(d.getMinutes()),
    pad(d.getSeconds()),
  ].join("");
}

function formatDateTime(date) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

async function defaultKillProcess(pid) {
  if (!pid) return;
  if (process.platform === "win32") {
    const result = spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], {
      encoding: "utf8",
      windowsHide: true,
    });
    if (result.status === 0) return;
  }
  try {
    process.kill(pid);
  } catch (err) {
    if (err.code !== "ESRCH") throw err;
  }
}

function defaultWarn(message) {
  console.warn(message);
}

async function readSessionExpiredStop(statusDir) {
  return readAutomationStopped(statusDir, "session-expired");
}

async function readAutomationStopped(statusDir, expectedReason = null) {
  if (!statusDir) return null;
  try {
    const statusPath = path.join(statusDir, "garden-status.json");
    const json = JSON.parse(await fsp.readFile(statusPath, "utf8"));
    const stopped = json?.summary?.automationStopped || json?.automationStopped || null;
    if (!stopped?.reason) return null;
    if (expectedReason && stopped.reason !== expectedReason) return null;
    return stopped;
  } catch (err) {
    if (err.code === "ENOENT") return null;
    return null;
  }
}
