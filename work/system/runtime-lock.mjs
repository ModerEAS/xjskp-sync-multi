import fs from "node:fs/promises";
import path from "node:path";

const SYSTEM_DIR = "system";
const SERVER_LOCK_FILE = "server.lock.json";
const ACTIVE_TASK_FILE = "active-task.json";
const LAST_TASK_EXIT_FILE = "last-task-exit.json";

export function systemRuntimeDir(runtimeDir) {
  return path.join(runtimeDir, SYSTEM_DIR);
}

export function serverLockPath(runtimeDir) {
  return path.join(systemRuntimeDir(runtimeDir), SERVER_LOCK_FILE);
}

export function activeTaskPath(runtimeDir) {
  return path.join(systemRuntimeDir(runtimeDir), ACTIVE_TASK_FILE);
}

export function lastTaskExitPath(runtimeDir) {
  return path.join(systemRuntimeDir(runtimeDir), LAST_TASK_EXIT_FILE);
}

export async function writeServerLock({
  runtimeDir,
  rootDir,
  port,
  pid = process.pid,
  now = () => new Date(),
}) {
  const record = {
    version: 1,
    pid,
    port,
    rootDir,
    startedAt: now().toISOString(),
  };
  await writeJsonAtomic(serverLockPath(runtimeDir), record);
  return record;
}

export async function readServerLock(runtimeDir) {
  return await readJsonOrNull(serverLockPath(runtimeDir));
}

export async function clearServerLock(runtimeDir) {
  await fs.rm(serverLockPath(runtimeDir), { force: true });
}

export function evaluateServerLock(lock, { processes = [] } = {}) {
  if (!lock) {
    return { exists: false, healthy: false, reason: "not-found", lock: null };
  }
  const pid = Number(lock.pid);
  const process = processes.find((item) => Number(item.ProcessId ?? item.pid) === pid);
  if (!process) {
    return { exists: true, healthy: false, reason: "pid-not-found", lock };
  }
  const commandLine = normalizeForMatch(process.CommandLine ?? process.commandLine ?? "");
  const rootDir = normalizeForMatch(lock.rootDir ?? "");
  const looksRelated = !rootDir || commandLine.includes(rootDir) || commandLine.includes("server.mjs");
  return {
    exists: true,
    healthy: looksRelated,
    reason: looksRelated ? "running" : "pid-reused",
    lock,
    process: {
      pid,
      name: process.Name ?? process.name ?? "",
      commandLine: process.CommandLine ?? process.commandLine ?? "",
    },
  };
}

export async function writeActiveTask(runtimeDir, task) {
  const record = {
    version: 1,
    updatedAt: new Date().toISOString(),
    ...task,
  };
  await writeJsonAtomic(activeTaskPath(runtimeDir), record);
  return record;
}

export async function readActiveTask(runtimeDir) {
  return await readJsonOrNull(activeTaskPath(runtimeDir));
}

export async function clearActiveTask(runtimeDir) {
  await fs.rm(activeTaskPath(runtimeDir), { force: true });
}

export async function writeLastTaskExit(runtimeDir, exit) {
  const record = {
    version: 1,
    updatedAt: new Date().toISOString(),
    ...exit,
  };
  await writeJsonAtomic(lastTaskExitPath(runtimeDir), record);
  return record;
}

export async function readLastTaskExit(runtimeDir) {
  return await readJsonOrNull(lastTaskExitPath(runtimeDir));
}

export async function clearLastTaskExit(runtimeDir) {
  await fs.rm(lastTaskExitPath(runtimeDir), { force: true });
}

export function evaluateActiveTask(task, { processes = [], rootDir = "" } = {}) {
  if (!task) {
    return { exists: false, healthy: false, reason: "not-found", task: null };
  }
  const pid = Number(task.pid);
  const process = processes.find((item) => Number(item.ProcessId ?? item.pid) === pid);
  if (!process) {
    return { exists: true, healthy: false, reason: "pid-not-found", task };
  }
  const commandLine = normalizeForMatch(process.CommandLine ?? process.commandLine ?? "");
  const expectedRoot = normalizeForMatch(task.rootDir || rootDir);
  const looksRelated = !expectedRoot || commandLine.includes(expectedRoot) || commandLine.includes("inspect-garden-dryrun.mjs");
  return {
    exists: true,
    healthy: looksRelated,
    reason: looksRelated ? "running" : "pid-reused",
    task,
    process: {
      pid,
      name: process.Name ?? process.name ?? "",
      commandLine: process.CommandLine ?? process.commandLine ?? "",
    },
  };
}

async function readJsonOrNull(filePath) {
  try {
    return JSON.parse(await fs.readFile(filePath, "utf8"));
  } catch (err) {
    if (err.code === "ENOENT") return null;
    throw err;
  }
}

async function writeJsonAtomic(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  await fs.writeFile(tmpPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  await fs.rename(tmpPath, filePath);
}

function normalizeForMatch(value) {
  return String(value ?? "").replace(/\//g, "\\").toLowerCase();
}
