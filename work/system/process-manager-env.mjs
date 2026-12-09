import path from "node:path";
import { normalizeForMatch } from "./process-manager-helpers.mjs";
import { spawn } from "node:child_process";

export const SESSION_EXPIRED_EXIT_CODE = 42;
export const EXPERIENCE_GUARD_EXIT_CODE = 43;
export const SESSION_EXPIRED_STOP_MESSAGE = "检测到账号在其他设备登录或会话已失效，自动化循环已自动停止。";
export const EXPERIENCE_GUARD_STOP_MESSAGE = "经验保护已停止收益任务。";
export const DEFAULT_MAX_PARALLEL_TASKS = null;
export const DEFAULT_STARTUP_CONFIRM_MS = 0;
export const STARTUP_NOT_READY_MESSAGE = "启动失败：worker 未完成启动确认，请稍后刷新状态。";

export function getActionForMode(mode) {
  if (mode === "loop") return "auto-loop";
  if (mode === "once") return "auto-loop";
  if (mode === "orders") return "orders-status";
  throw new Error(`Unsupported automation mode: ${mode}`);
}

export function getMaxParallelTasks(env = process.env) {
  return normalizeMaxParallelTasks(env.XJSKP_MAX_PARALLEL_TASKS);
}

export function normalizeMaxParallelTasks(value) {
  if (value == null || String(value).trim() === "") return DEFAULT_MAX_PARALLEL_TASKS;
  if (String(value).trim().toLowerCase() === "unlimited") return DEFAULT_MAX_PARALLEL_TASKS;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 1) return DEFAULT_MAX_PARALLEL_TASKS;
  return Math.floor(number);
}

export function buildAutomationEnv({
  profileEnv,
  profileId,
  settingsPath,
  runtimeDir = null,
  mode,
  statusDir,
  logPath,
  baseEnv = process.env,
  loopMinIntervalSeconds = 30,
  loopMaxIntervalSeconds = 58,
  automationRunId = null,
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
    ...(automationRunId ? { XJSKP_AUTOMATION_RUN_ID: automationRunId } : {}),
    ...(settingsPath ? { PROFILE_SETTINGS_PATH: settingsPath, FLOWER_RACK_SETTINGS_PATH: settingsPath } : {}),
    ...(profileId && runtimeDir ? {
      EXPERIENCE_GUARD_STATE_PATH: path.join(
        runtimeDir,
        "system",
        "experience-guards",
        `${profileId}.json`,
      ),
      EXPERIENCE_GUARD_REARM_PATH: path.join(
        runtimeDir,
        "system",
        "experience-guards",
        `${profileId}.rearm.json`,
      ),
    } : {}),
    LOOP_INTERVAL_MIN_SECONDS: String(loopMinIntervalSeconds),
    LOOP_INTERVAL_MAX_SECONDS: String(loopMaxIntervalSeconds),
    ...(mode === "once" ? { MAX_CYCLES: "1" } : {}),
  };
  delete env.AUTO_PLANT_LOG_PATH;
  delete env.STATIC_CONFIG_PATH;
  return env;
}

export function pathDirJoin(...parts) {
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

export async function getWindowsProcessSnapshot(options = {}) {
  const spawnProcess = options.spawnFn || spawn;
  const child = spawnProcess("powershell", [
    "-NoProfile",
    "-ExecutionPolicy",
    "Bypass",
    "-Command",
    "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine | ConvertTo-Json -Depth 3",
  ], {
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout?.setEncoding?.("utf8");
  child.stderr?.setEncoding?.("utf8");
  let stdout = "";
  let stderr = "";
  child.stdout?.on?.("data", (chunk) => { stdout += chunk; });
  child.stderr?.on?.("data", (chunk) => { stderr += chunk; });
  const status = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  if (status !== 0) {
    throw new Error((stderr || stdout || "Unable to inspect Windows processes").trim());
  }
  const text = String(stdout || "").trim();
  if (!text) return [];
  const json = JSON.parse(text);
  return Array.isArray(json) ? json : [json];
}

