import fsp from "node:fs/promises";
import path from "node:path";
import { shouldAutoRecover } from "./automation-recovery.mjs";
import { EXPERIENCE_GUARD_EXIT_CODE, EXPERIENCE_GUARD_STOP_MESSAGE, SESSION_EXPIRED_EXIT_CODE, SESSION_EXPIRED_STOP_MESSAGE } from "./process-manager-env.mjs";
import { spawnSync } from "node:child_process";

export function normalizeNonNegativeInteger(value, fallback) {
  if (value === null || value === undefined || value === "") return fallback;
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(0, Math.floor(number));
}

export function isScheduledRecoveryResult(result) {
  return Boolean(
    result
    && Number.isSafeInteger(result.attempt)
    && result.attempt > 0
    && Number.isSafeInteger(result.delayMs)
    && result.delayMs >= 0
    && typeof result.nextRetryAt === "string"
    && Number.isFinite(Date.parse(result.nextRetryAt)),
  );
}

export function recoveryIntentFromToken(token) {
  return {
    desiredState: "running",
    restartAttempt: token?.restartAttempt ?? 0,
  };
}

export function isInitialCoordinatedStartupSessionExpiry(run, exit) {
  return Boolean(
    run?.coordinationToken
    && !run.startupConfirmed
    && exit?.reason === "session-expired"
    && exit?.category === "login-state"
    && shouldAutoRecover(exit, recoveryIntentFromToken(run.coordinationToken)),
  );
}

export function buildRecoveryCoordinationFailure({ phase, profileId, attempt, error, reason }) {
  return {
    status: "failed",
    phase,
    profileId,
    ...(attempt == null ? {} : { attempt }),
    reason: reason || error?.reason || error?.code || "recovery-coordination-failed",
    code: error?.code || null,
    message: error?.message || (error ? String(error) : null),
  };
}

export function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function waitForExit(run) {
  if (run.exitPromise || run.exitCode != null || run.signal) {
    return Promise.resolve(run.exitPromise).then(() => summarizeActive(run));
  }
  return new Promise((resolve) => {
    run.handle.once("exit", () => {
      Promise.resolve(run.exitPromise).then(() => resolve(summarizeActive(run)));
    });
  });
}

export async function waitForGracefulExit(run, timeoutMs) {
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

// 分阶段优雅停止的第一阶段（软停排空）：
// - 基础期 baseMs 内等「已退出 / 已不健康」；
// - 基础期到了以后，只有探测到**新鲜的在途请求记录**才继续等，总时长不超过 drainMs；
//   这样「已经停了」和「测试里的假 worker」不会被无谓地拖到 30 秒；
// - 返回 { exited, waitedMs, extended }，extended=true 表示因为还有动作在途而延长过等待。
// probe / isInflightFresh 都是注入的异步探测函数，便于单测与复用（活动 run 与持久化进程两种路径）。
export async function waitForDrain(options = {}) {
  const probe = options.probe || (async () => false);
  const isInflightFresh = options.isInflightFresh || (async () => false);
  const baseMs = Math.max(0, Number(options.baseMs) || 0);
  const drainMs = Math.max(baseMs, Number(options.drainMs ?? baseMs) || 0);
  const pollMs = Math.max(1, Number(options.pollMs) || 50);
  const now = options.now || Date.now;
  const sleep = options.sleep || delay;
  const startedAt = now();
  let extended = false;
  while (true) {
    if (await probe()) return { exited: true, waitedMs: now() - startedAt, extended };
    const at = now();
    if (at - startedAt >= baseMs) {
      if (at - startedAt >= drainMs) return { exited: false, waitedMs: at - startedAt, extended };
      if (await isInflightFresh()) {
        extended = true;
      } else {
        return { exited: false, waitedMs: now() - startedAt, extended };
      }
    }
    const untilBase = Math.max(0, startedAt + baseMs - now());
    const sleepMs = untilBase > 0 ? Math.min(pollMs, untilBase) : Math.min(pollMs, 100);
    await sleep(sleepMs);
  }
}

// 停止报告：写在 runtime/system/last-stop.json，作为「上次怎么停的」可复核证据。
// 阶段轨迹（graceful/hard/killed）由 process-manager-stop.mjs 收集后传入。
export function stopReportPath(runtimeDir) {
  return path.join(runtimeDir, "system", "last-stop.json");
}

export async function writeStopReport(runtimeDir, report) {
  const filePath = stopReportPath(runtimeDir);
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(temporaryPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  try {
    await fsp.rename(temporaryPath, filePath);
  } catch (error) {
    await fsp.rm(temporaryPath, { force: true }).catch(() => {});
    throw error;
  }
  return report;
}

export async function readStopReport(runtimeDir) {
  try {
    return JSON.parse(await fsp.readFile(stopReportPath(runtimeDir), "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    return null;
  }
}

export function buildStopReport({
  scope = "all",
  trigger = "user",
  results = [],
  timedOut = false,
  pendingProfiles = [],
  now = () => new Date(),
}) {
  const profiles = results
    .filter(Boolean)
    .map((result) => ({
      profileId: result.profileId ?? null,
      stopped: result.stopped === true,
      reason: result.reason ?? null,
      stopPhases: Array.isArray(result.stopPhases) ? result.stopPhases : [],
    }));
  return {
    version: 1,
    at: now().toISOString(),
    scope,
    trigger,
    timedOut: Boolean(timedOut),
    forced: profiles.some((profile) => profile.stopPhases.some((phase) => phase.phase === "killed")),
    pendingProfiles,
    profiles,
  };
}

export function summarizeActive(run) {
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
    lastProgressAt: run.lastProgressAt || null,
    lastProgressStep: run.lastProgressStep || null,
    lastProgressCycle: run.lastProgressCycle ?? null,
    teamOrderStatus: run.teamOrderStatus || null,
    exitedAt: run.exitedAt || null,
    exitCode: run.exitCode ?? null,
    signal: run.signal || null,
    ...(exit?.reason ? { reason: exit.reason } : {}),
    ...(exit?.category ? { category: exit.category } : {}),
    ...(exit?.message ? { message: exit.message } : {}),
    ...(exit?.stoppedAt ? { stoppedAt: exit.stoppedAt } : {}),
      ...(run.coordinationToken !== undefined ? { coordinationToken: run.coordinationToken } : {}),
      ...(run.artifactCompletion && Object.keys(run.artifactCompletion).length
        ? { artifactCompletion: run.artifactCompletion }
        : {}),
      ...(run.startupNotReadyReason ? { startupNotReadyReason: run.startupNotReadyReason } : {}),
    };
}

export function summarizePersistedTask(status) {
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
    lastProgressAt: task.lastProgressAt || null,
    lastProgressStep: task.lastProgressStep || null,
    lastProgressCycle: task.lastProgressCycle ?? null,
    exitedAt: null,
    exitCode: null,
    signal: null,
    lockStatus: status.reason,
    ...(task.coordinationToken !== undefined ? { coordinationToken: task.coordinationToken } : {}),
    ...(task.artifactCompletion ? { artifactCompletion: task.artifactCompletion } : {}),
    ...(task.startupNotReadyReason ? { startupNotReadyReason: task.startupNotReadyReason } : {}),
  };
}

export function summarizeUnpersistedManagedRun(run) {
  return {
    ...summarizeActive(run),
    lockStatus: "not-persisted",
    registrationStatus: run.registrationStatus,
    registrationError: summarizeRuntimeError(run.registrationError),
    cleanupError: summarizeRuntimeError(run.cleanupError),
  };
}

export function summarizeMemoryManagedTask(task) {
  return {
    exists: true,
    healthy: true,
    reason: task.registrationStatus,
    task,
  };
}

export function summarizeRuntimeError(err) {
  if (!err) return null;
  return {
    code: err.code || null,
    message: err.message || String(err),
  };
}

export function buildLastTaskExit(run, stopped = null) {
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
    ...(run.coordinationToken !== undefined ? { coordinationToken: run.coordinationToken } : {}),
  };
}

export function buildAutomationStartError(profileId, exit = null) {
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

export function buildStartupPersistenceCleanupError(persistenceError, cleanupError, run) {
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

export function buildOperatorStop(now) {
  return {
    reason: "user-stopped",
    category: "operator",
    message: "用户停止。",
    stoppedAt: formatDateTime(now),
  };
}

export function summarizePersistenceWarning(error) {
  return {
    code: error?.code || null,
    message: error?.message || String(error),
  };
}

export function buildShutdownStop(now) {
  return {
    reason: "system-shutdown",
    category: "shutdown",
    message: "控制端关闭，保留循环任务恢复意图。",
    stoppedAt: formatDateTime(now),
  };
}

export function sanitizeExitClassification(value = {}) {
  return {
    reason: String(value.reason || "error"),
    category: String(value.category || "runtime"),
    message: String(value.message || "任务异常退出。"),
    ...(value.rawMessage ? { rawMessage: String(value.rawMessage) } : {}),
  };
}

export function isTransientRecoveryStartError(err) {
  if (err?.category === "network" || err?.category === "stalled") return true;
  return ["EBUSY", "EMFILE", "ENFILE"].includes(err?.code);
}

export function createAutomationReadyParser(onReady) {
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

export function parseAutomationReadyLine(line) {
  const text = String(line || "").trim();
  if (!text || !text.startsWith("{")) return null;
  try {
    const payload = JSON.parse(text);
    return payload?.step === "automationReady" ? payload : null;
  } catch {
    return null;
  }
}

export function classifyTaskExit(exitCode, signal) {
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

export function mostRecentExit(lastTaskExits = {}) {
  return Object.values(lastTaskExits)
    .sort((a, b) => String(b.updatedAt || b.exitedAt || "").localeCompare(String(a.updatedAt || a.exitedAt || "")))[0] || null;
}

export function normalizeRuntimeMode(value) {
  return value === "process" ? "process" : "worker";
}

export function normalizeForMatch(value) {
  return String(value ?? "").replace(/\//g, "\\").toLowerCase();
}

export function addDescendantPids(managedPids, processes = []) {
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

export function formatTimestamp(date) {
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

export function formatDateTime(date) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export async function defaultKillProcess(pid) {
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

export function defaultWarn(message) {
  console.warn(message);
}

export async function readSessionExpiredStop(statusDir) {
  return readAutomationStopped(statusDir, "session-expired");
}

export async function readAutomationStoppedForRun(statusDir, run) {
  const stopped = await readAutomationStopped(statusDir);
  return matchesAutomationStoppedRun(stopped, run) ? stopped : null;
}

export function matchesAutomationStoppedRun(stopped, run) {
  if (!stopped?.reason || !run) return false;
  const expectedRunId = normalizeAutomationRunId(run.runId);
  const observedRunId = normalizeAutomationRunId(stopped.runId);
  return expectedRunId ? observedRunId === expectedRunId : !observedRunId;
}

export function normalizeAutomationRunId(value) {
  const runId = String(value || "").trim();
  return runId || null;
}

export async function readAutomationStopped(statusDir, expectedReason = null) {
  if (!statusDir) return null;
  try {
    const statusPath = path.join(statusDir, "garden-status.json");
    const json = JSON.parse(await fsp.readFile(statusPath, "utf8"));
    const stopped = json?.summary?.automationStopped || json?.automationStopped || null;
    if (!stopped?.reason) return null;
    if (expectedReason && stopped.reason !== expectedReason) return null;
    return {
      ...stopped,
      runId: normalizeAutomationRunId(stopped.runId || json?.automationRunId || json?.runId),
    };
  } catch (err) {
    if (err.code === "ENOENT") return null;
    return null;
  }
}
