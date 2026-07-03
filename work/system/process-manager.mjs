import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import {
  clearLastTaskExit,
  clearActiveTask,
  evaluateActiveTask,
  readActiveTask,
  readLastTaskExit,
  writeLastTaskExit,
  writeActiveTask,
} from "./runtime-lock.mjs";
import { normalizeFlowerRackTargetArtId } from "../flower-rack-state.mjs";

const SESSION_EXPIRED_EXIT_CODE = 42;
const SESSION_EXPIRED_STOP_MESSAGE = "检测到账号在其他设备登录或会话已失效，自动化循环已自动停止。";
const DEFAULT_PROFILE_SETTINGS = {
  autoSubmitOrdinaryResidentOrdersForLevelUp: false,
  flowerRackTargetArtId: null,
};

export function getActionForMode(mode) {
  if (mode === "loop") return "auto-loop";
  if (mode === "once") return "plant-empty";
  if (mode === "orders") return "orders-status";
  throw new Error(`Unsupported automation mode: ${mode}`);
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
  return {
    ...baseEnv,
    ...profileEnv,
    ACTION: action,
    SUMMARY_ONLY: "1",
    STATUS_DOC_DIR: statusDir,
    STATUS_HTML_PATH: path.join(statusDir, "garden-status.html"),
    STATUS_MD_PATH: path.join(statusDir, "garden-status.md"),
    STATUS_JSON_PATH: path.join(statusDir, "garden-status.json"),
    ORDER_STATUS_JSON_PATH: path.join(statusDir, "order-status.json"),
    AUTO_PLANT_LOG_PATH: logPath,
    ...(profileId ? { PROFILE_ID: profileId } : {}),
    ...(settingsPath ? { PROFILE_SETTINGS_PATH: settingsPath, FLOWER_RACK_SETTINGS_PATH: settingsPath } : {}),
    LOOP_INTERVAL_MIN_SECONDS: String(loopMinIntervalSeconds),
    LOOP_INTERVAL_MAX_SECONDS: String(loopMaxIntervalSeconds),
  };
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
    "Get-CimInstance Win32_Process | Select-Object ProcessId,Name,CommandLine | ConvertTo-Json -Depth 3",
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
  const killProcessFn = options.killProcessFn || defaultKillProcess;
  const now = options.now || (() => new Date());
  let active = null;
  let recentExit = null;

  async function runtime() {
    const processes = await processProvider();
    await reconcileSessionExpiredActiveRun();
    const persisted = await getPersistedActive(processes);
    let activeTask = recentExit && Number(persisted?.task?.pid) === Number(recentExit.pid)
      ? { exists: false, healthy: false, reason: "exited", task: null }
      : persisted;
    activeTask = await reconcileSessionExpiredPersistedTask(activeTask);
    activeTask = await reconcileDeadPersistedTask(activeTask);
    if (activeTask.reason === "exited") {
      await clearActiveTask(runtimeDir);
    }
    const managedPids = getManagedPids(activeTask);
    const legacyProcesses = detectLegacy(processes, managedPids);
    const lastExit = await readLastTaskExit(runtimeDir) || recentExit;
    return {
      active: active ? summarizeActive(active) : (activeTask.healthy ? summarizePersistedTask(activeTask) : null),
      activeTask,
      lastExit,
      legacyProcesses,
    };
  }

  async function startLoop(profile) {
    const processes = await processProvider();
    await assertNoActive(processes);
    const legacyProcesses = detectLegacy(processes);
    if (legacyProcesses.length) {
      const err = new Error("Existing automation process detected");
      err.code = "LEGACY_PROCESS_RUNNING";
      err.legacyProcesses = legacyProcesses;
      throw err;
    }
    active = await spawnAutomation(profile, "loop");
    return summarizeActive(active);
  }

  async function runOnce(profile, mode) {
    const processes = await processProvider();
    await assertNoActive(processes);
    const legacyProcesses = detectLegacy(processes);
    if (legacyProcesses.length) {
      const err = new Error("Existing automation process detected");
      err.code = "LEGACY_PROCESS_RUNNING";
      err.legacyProcesses = legacyProcesses;
      throw err;
    }
    const run = await spawnAutomation(profile, mode);
    return await waitForExit(run);
  }

  async function stop(profileId = null) {
    if (!active) {
      const persisted = await getPersistedActive(await processProvider());
      if (!persisted.exists) return { stopped: false, reason: "not-running" };
      if (profileId && profileId !== persisted.task.profileId) {
        return { stopped: false, reason: "different-profile", active: summarizePersistedTask(persisted) };
      }
      if (persisted.healthy) {
        await killProcessFn(Number(persisted.task.pid));
      }
      await clearActiveTask(runtimeDir);
      return { stopped: true, ...summarizePersistedTask(persisted) };
    }
    if (profileId && profileId !== active.profileId) {
      return { stopped: false, reason: "different-profile", active: summarizeActive(active) };
    }
    const run = active;
    const wait = waitForExit(run, { stopping: true });
    await killProcessFn(Number(run.pid));
    const result = await wait;
    active = null;
    await clearActiveTask(runtimeDir);
    return { stopped: true, ...result };
  }

  async function stopLegacy() {
    const processes = await processProvider();
    const persisted = await getPersistedActive(processes);
    const legacyProcesses = detectLegacy(processes, getManagedPids(persisted));
    const stoppedProcesses = [];
    for (const item of legacyProcesses) {
      await killProcessFn(item.pid);
      stoppedProcesses.push(item);
    }
    return {
      stopped: stoppedProcesses.length > 0,
      count: stoppedProcesses.length,
      stoppedProcesses,
    };
  }

  async function spawnAutomation(profile, mode) {
    const profileId = profile.id;
    const statusDir = path.join(runtimeDir, "status", profileId);
    const logDir = path.join(runtimeDir, "logs", profileId);
    await fsp.mkdir(statusDir, { recursive: true });
    await fsp.mkdir(logDir, { recursive: true });
    const timestamp = formatTimestamp(now());
    const logPath = path.join(logDir, `auto-plant-${timestamp}.log`);
    const settingsPath = path.join(runtimeDir, "settings", `${profileId}.json`);
    await writeProfileSettingsFile(settingsPath, profile.settings);
    const env = buildAutomationEnv({
      profileEnv: profile.env,
      profileId,
      settingsPath,
      mode,
      statusDir,
      logPath,
      baseEnv: process.env,
    });
    recentExit = null;
    await clearLastTaskExit(runtimeDir);
    await fsp.writeFile(logPath, "", "utf8");
    const child = spawnFn(nodeExe, [nodeScriptPath], {
      cwd: rootDir,
      env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    child.stdout?.on("data", () => {});
    child.stderr?.on("data", () => {});
    const run = {
      profileId,
      mode,
      pid: child.pid,
      statusDir,
      logDir,
      logPath,
      startedAt: now().toISOString(),
      child,
    };
    await writeActiveTask(runtimeDir, {
      profileId,
      mode,
      pid: child.pid,
      rootDir,
      statusDir,
      logDir,
      logPath,
      startedAt: run.startedAt,
    });
    child.once("exit", (exitCode, signal) => {
      run.exitCode = exitCode;
      run.signal = signal;
      run.exitedAt = now().toISOString();
      if (active === run) active = null;
      recentExit = buildLastTaskExit(run);
      writeLastTaskExit(runtimeDir, recentExit).catch(() => {});
      clearActiveTask(runtimeDir).catch(() => {});
    });
    return run;
  }

  function detectLegacy(processes, managedPids = getManagedPids()) {
    return detectLegacyAutomationProcesses({
      processes,
      selfPid: process.pid,
      managedPids,
      nodeScriptPath,
      runScriptPath,
    });
  }

  async function assertNoActive(processes) {
    if (active) {
      const err = new Error(`Automation is already running for ${active.profileId}`);
      err.code = "ACTIVE_AUTOMATION_RUNNING";
      err.active = summarizeActive(active);
      throw err;
    }
    const persisted = await getPersistedActive(processes);
    if (persisted.healthy) {
      const err = new Error(`Automation is already running for ${persisted.task.profileId}`);
      err.code = "ACTIVE_AUTOMATION_RUNNING";
      err.active = summarizePersistedTask(persisted);
      throw err;
    }
    if (persisted.exists && !persisted.healthy) {
      await clearActiveTask(runtimeDir);
    }
  }

  async function getPersistedActive(processes) {
    const task = await readActiveTask(runtimeDir);
    return evaluateActiveTask(task, { processes, rootDir });
  }

  async function reconcileSessionExpiredActiveRun() {
    if (!active) return null;
    const stopped = await readSessionExpiredStop(active.statusDir);
    if (!stopped) return null;
    try {
      await killProcessFn(Number(active.pid));
    } catch {}
    active.exitCode = SESSION_EXPIRED_EXIT_CODE;
    active.signal = null;
    active.exitedAt = now().toISOString();
    const exit = buildLastTaskExit(active, stopped);
    recentExit = exit;
    active = null;
    await writeLastTaskExit(runtimeDir, exit);
    await clearActiveTask(runtimeDir);
    return exit;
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
    recentExit = exit;
    await writeLastTaskExit(runtimeDir, exit);
    await clearActiveTask(runtimeDir);
    return { exists: false, healthy: false, reason: "session-expired", task: null };
  }

  async function reconcileDeadPersistedTask(activeTask) {
    if (!activeTask?.exists || activeTask.healthy || !activeTask.task) return activeTask;
    if (activeTask.reason !== "pid-not-found") return activeTask;
    const exit = buildLastTaskExit({
      ...activeTask.task,
      exitCode: null,
      signal: null,
      exitedAt: now().toISOString(),
    }, {
      reason: "pid-not-found",
      category: "process",
      message: "托管自动化进程已不存在，已自动清理运行锁。",
    });
    recentExit = exit;
    await writeLastTaskExit(runtimeDir, exit);
    await clearActiveTask(runtimeDir);
    return { exists: false, healthy: false, reason: "pid-not-found", task: null };
  }

  function getManagedPids(persisted = null) {
    const managedPids = new Set();
    if (active?.pid) managedPids.add(active.pid);
    if (persisted?.healthy && persisted.task?.pid) managedPids.add(Number(persisted.task.pid));
    return managedPids;
  }

  return {
    runtime,
    startLoop,
    runOnce,
    stop,
    stopLegacy,
  };
}

function normalizeProfileSettings(settings = {}) {
  const hasNewSetting = Object.hasOwn(settings || {}, "autoSubmitOrdinaryResidentOrdersForLevelUp");
  const levelUpEnabled = hasNewSetting
    ? settings.autoSubmitOrdinaryResidentOrdersForLevelUp === true
    : settings?.autoSubmitOrdinaryResidentOrders === true;
  return {
    ...DEFAULT_PROFILE_SETTINGS,
    autoSubmitOrdinaryResidentOrdersForLevelUp: levelUpEnabled,
    autoSubmitOrdinaryResidentOrders: levelUpEnabled,
    flowerRackTargetArtId: normalizeFlowerRackTargetArtId(settings?.flowerRackTargetArtId),
  };
}

async function writeProfileSettingsFile(filePath, settings = {}) {
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  await fsp.writeFile(tmpPath, `${JSON.stringify(normalizeProfileSettings(settings), null, 2)}\n`, "utf8");
  await fsp.rename(tmpPath, filePath);
}

function waitForExit(run) {
  if (run.exitCode != null || run.signal) {
    return Promise.resolve(summarizeActive(run));
  }
  return new Promise((resolve) => {
    run.child.once("exit", () => resolve(summarizeActive(run)));
  });
}

function summarizeActive(run) {
  return {
    profileId: run.profileId,
    mode: run.mode,
    pid: run.pid,
    statusDir: run.statusDir,
    logDir: run.logDir,
    logPath: run.logPath,
    startedAt: run.startedAt,
    exitedAt: run.exitedAt || null,
    exitCode: run.exitCode ?? null,
    signal: run.signal || null,
  };
}

function summarizePersistedTask(status) {
  const task = status.task || {};
  return {
    profileId: task.profileId,
    mode: task.mode,
    pid: task.pid,
    statusDir: task.statusDir,
    logDir: task.logDir,
    logPath: task.logPath,
    startedAt: task.startedAt,
    exitedAt: null,
    exitCode: null,
    signal: null,
    lockStatus: status.reason,
  };
}

function buildLastTaskExit(run, stopped = null) {
  const classified = classifyTaskExit(run.exitCode, run.signal);
  return {
    profileId: run.profileId,
    mode: run.mode,
    pid: run.pid,
    statusDir: run.statusDir,
    logDir: run.logDir,
    logPath: run.logPath,
    startedAt: run.startedAt,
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
  };
}

function classifyTaskExit(exitCode, signal) {
  if (Number(exitCode) === SESSION_EXPIRED_EXIT_CODE) {
    return {
      reason: "session-expired",
      category: "login-state",
      message: SESSION_EXPIRED_STOP_MESSAGE,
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

function normalizeForMatch(value) {
  return String(value ?? "").replace(/\//g, "\\").toLowerCase();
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

async function readSessionExpiredStop(statusDir) {
  if (!statusDir) return null;
  try {
    const statusPath = path.join(statusDir, "garden-status.json");
    const json = JSON.parse(await fsp.readFile(statusPath, "utf8"));
    const stopped = json?.summary?.automationStopped || json?.automationStopped || null;
    if (stopped?.reason !== "session-expired") return null;
    return stopped;
  } catch (err) {
    if (err.code === "ENOENT") return null;
    return null;
  }
}
