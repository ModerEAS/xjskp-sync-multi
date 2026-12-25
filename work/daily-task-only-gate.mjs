// AUTO_ONLY=daily-task：每日任务单条受控领取门（默认关，仅 once 路径）。
//
// 背景：普通轮的每日任务线默认开启，会按 pendingActions 连续领多条任务并同时领活跃宝箱。
// 这里只提供最小、可审计的首验入口：AUTO_ONLY=daily-task + ACTION=auto-loop + MAX_CYCLES=1。
//   - 仅在本轮启动同步到可得状态后、常规整轮之前路由；不进入 runGardenCycle。
//   - 纯账本判定：只读取同步包 taskTot.dly 的 taskMap / progress / recvMap / uTime；
//     复用 summarizeDailyTaskStatus 的账本计算。只有 canReceive===true、complete===true、
//     received===false，且 taskMap[taskId].targetCnt / progress[type] / recvMap 均有实际
//     数值证据的「已完成未领」普通日常任务才是候选，按 taskId 升序只取一条。
//   - 不调用 autoHandleDailyTasks（它会 enter / 连续 recv / recvBox）。
//   - 仅白名单接口：gs.taskDly.recv {id} 恰好 1 次；成功后恰好 1 次配对 gs.usr.lazySync 核验。
//   - 发前 pending → in-flight 两阶段落盘；任何非 confirmed 记录都阻断后续，绝不重发。
//   - 经验保护拦下（requestSync 抛 ExperienceActionBlockedError）→ rejected，只记类别，不重试。
//   - 状态文件只写白名单数字 / 短码 / 阶段，不写原始回包、token、昵称或路径。
//   - 本模块没有模块级可变状态。
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import {
  isExperienceActionBlockedError,
  isExperienceGuardError,
} from "./automation-errors.mjs";
import { refreshLazySync } from "./automation-sync-refresh.mjs";
import {
  DAILY_TASK_IFACES,
  getMapValue,
  hasMapKey,
  parseTimeMs,
  sameLocalDay,
  toNumber,
} from "./daily-task-config.mjs";
import { getDailyTaskState } from "./daily-task-state-snapshot.mjs";
import { summarizeDailyTaskStatus } from "./daily-task-state.mjs";
import { requestSync } from "./game-protocol-gateway.mjs";
import { mergeGameSync } from "./garden-state.mjs";
import { getActiveRequestQueue } from "./request-queue.mjs";

export const DAILY_TASK_ONLY_IFACE = DAILY_TASK_IFACES.recv;
export const DAILY_TASK_ONLY_PAIRED_SYNC_IFACE = "gs.usr.lazySync";
export const DAILY_TASK_ONLY_ALLOWED_IFACES = Object.freeze([
  DAILY_TASK_ONLY_IFACE,
  DAILY_TASK_ONLY_PAIRED_SYNC_IFACE,
]);
export const DAILY_TASK_ONLY_MAX_CLAIMS_PER_RUN = 1;
export const DAILY_TASK_ONLY_STATE_VERSION = 1;
export const DAILY_TASK_ONLY_STATE_DIR_NAME = "daily-task-gate";
export const DAILY_TASK_ONLY_STATE_FILE_SUFFIX = ".json";

export const DAILY_TASK_ONLY_PHASES = Object.freeze({
  PENDING: "pending",
  IN_FLIGHT: "in-flight",
  CONFIRMED: "confirmed",
  REJECTED: "rejected",
  DELIVERY_UNKNOWN: "delivery-unknown",
  VERIFICATION_UNKNOWN: "verification-unknown",
});

const ATTEMPT_PHASE_VALUES = new Set(Object.values(DAILY_TASK_ONLY_PHASES));
const PROFILE_ID_PATTERN = /^[A-Za-z0-9._-]+$/;
const PAIRED_SYNC_LABEL = "dailyTaskOnlyPairedLazySync";

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function isSafePositiveInteger(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function gateError(code, message, reasons) {
  const error = new Error(message);
  error.code = code;
  if (Array.isArray(reasons)) error.reasons = reasons;
  return error;
}

/** 独立状态文件：runtime/system/daily-task-gate/<profileId>.json（与 status 文档、设置文件分开）。 */
export function resolveDailyTaskOnlyStatePath({ statePath, settingsPath, profileId } = {}) {
  if (statePath) return path.resolve(String(statePath));
  if (!settingsPath) return null;
  const normalizedProfileId = String(profileId || "default").trim();
  if (!normalizedProfileId || !PROFILE_ID_PATTERN.test(normalizedProfileId)) {
    throw new TypeError("Invalid daily-task-only profile id");
  }
  const runtimeDir = path.dirname(path.dirname(path.resolve(String(settingsPath))));
  return path.join(
    runtimeDir,
    "system",
    DAILY_TASK_ONLY_STATE_DIR_NAME,
    normalizedProfileId + DAILY_TASK_ONLY_STATE_FILE_SUFFIX,
  );
}

export function createEmptyDailyTaskOnlyState(profileId = null) {
  return {
    version: DAILY_TASK_ONLY_STATE_VERSION,
    profileId: profileId ? String(profileId) : null,
    // 每次尝试一条记录（pending → in-flight → confirmed / rejected / delivery-unknown /
    // verification-unknown）。任何非 confirmed 记录都阻断后续领取。
    attempts: [],
    lastObservation: null,
    updatedAt: null,
  };
}

function isDailyTaskOnlyAttempt(entry) {
  if (!isPlainObject(entry)) return false;
  if (typeof entry.attemptId !== "string" || !entry.attemptId) return false;
  if (!ATTEMPT_PHASE_VALUES.has(entry.phase)) return false;
  if (entry.iface !== DAILY_TASK_ONLY_IFACE) return false;
  if (!isPlainObject(entry.args)) return false;
  if (Object.keys(entry.args).length !== 1 || !isSafePositiveInteger(entry.args.id)) return false;
  if (!isSafePositiveInteger(entry.taskId) || entry.args.id !== entry.taskId) return false;
  if (!isSafePositiveInteger(entry.taskType)) return false;
  const baseline = entry.baseline;
  if (!isPlainObject(baseline)) return false;
  if (baseline.taskId !== entry.taskId || baseline.taskType !== entry.taskType) return false;
  if (!isFiniteNumber(baseline.targetValue) || baseline.targetValue <= 0) return false;
  if (!isFiniteNumber(baseline.curValue) || baseline.curValue < baseline.targetValue) return false;
  if (!isFiniteNumber(baseline.score) || baseline.score < 0) return false;
  if (baseline.stateScore != null && !isFiniteNumber(baseline.stateScore)) return false;
  if (baseline.receivedCount != null && !(Number.isSafeInteger(baseline.receivedCount) && baseline.receivedCount >= 0)) return false;
  if (entry.verification != null) {
    if (!isPlainObject(entry.verification)) return false;
    if (entry.verification.pairedIface !== DAILY_TASK_ONLY_PAIRED_SYNC_IFACE) return false;
    if (typeof entry.verification.confirmed !== "boolean") return false;
  }
  if (entry.error != null && !isPlainObject(entry.error)) return false;
  if (typeof entry.createdAt !== "string" || typeof entry.updatedAt !== "string") return false;
  return true;
}

/** 读取状态：不存在 → ok + exists=false；损坏/版本不对/记录不合法 → ok=false（调用方零请求）。 */
export function readDailyTaskOnlyState(statePath) {
  if (!statePath) return { ok: false, exists: false, state: null, error: "state-path-unavailable" };
  let text;
  try {
    text = fs.readFileSync(statePath, "utf8");
  } catch (err) {
    if (err?.code === "ENOENT") return { ok: true, exists: false, state: null, error: null };
    return { ok: false, exists: false, state: null, error: "state-read-failed" };
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, exists: true, state: null, error: "state-json-invalid" };
  }
  if (!isPlainObject(parsed) || parsed.version !== DAILY_TASK_ONLY_STATE_VERSION) {
    return { ok: false, exists: true, state: null, error: "state-version-unsupported" };
  }
  if (!Array.isArray(parsed.attempts)) {
    return { ok: false, exists: true, state: null, error: "state-attempts-invalid" };
  }
  if (!parsed.attempts.every(isDailyTaskOnlyAttempt)) {
    return { ok: false, exists: true, state: null, error: "state-attempts-invalid" };
  }
  if (parsed.lastObservation != null && !isPlainObject(parsed.lastObservation)) {
    return { ok: false, exists: true, state: null, error: "state-observation-invalid" };
  }
  return { ok: true, exists: true, state: parsed, error: null };
}

// 原子写：先写临时文件并 fsync，再 rename。写失败直接抛出，由调用方阻止发送。
function atomicWriteJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporaryPath = filePath + "." + process.pid + "." + Date.now() + "."
    + crypto.randomBytes(6).toString("hex") + ".tmp";
  let fd = null;
  try {
    fd = fs.openSync(temporaryPath, "w");
    fs.writeFileSync(fd, JSON.stringify(value, null, 2) + "\n", "utf8");
    try { fs.fsyncSync(fd); } catch {}
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(temporaryPath, filePath);
  } finally {
    if (fd != null) {
      try { fs.closeSync(fd); } catch {}
    }
    try { fs.rmSync(temporaryPath, { force: true }); } catch {}
  }
}

function observationFor(plan, at) {
  return {
    phase: plan.phase,
    reasons: [...plan.reasons],
    readyCount: plan.baseline.readyCount,
    taskId: plan.baseline.taskId,
    taskType: plan.baseline.taskType,
    at,
  };
}

export function writeDailyTaskOnlyObservation(statePath, profileId, observation, log) {
  if (!statePath) return false;
  try {
    const loaded = readDailyTaskOnlyState(statePath);
    if (!loaded.ok) return false;
    const state = loaded.exists ? loaded.state : createEmptyDailyTaskOnlyState(profileId);
    state.lastObservation = observation;
    state.updatedAt = observation.at;
    atomicWriteJson(statePath, state);
    return true;
  } catch {
    log?.({ step: "dailyTaskOnlyStateWarn", warn: "observation-write-failed" });
    return false;
  }
}

/**
 * 纯账本判定：是否允许为这次运行发出唯一一次 gs.taskDly.recv {id}。
 * 只依赖同步包里的 taskTot.dly 账本与现有 c_task_dly 配置；不使用 status 文档或猜测。
 * 返回的 baseline 只含白名单数字，便于状态文件与日志脱敏。
 */
export function planDailyTaskOnlyClaim(syncValue, { nowMs = Date.now(), configPath = undefined, env = process.env } = {}) {
  const baseline = {
    taskId: null,
    taskType: null,
    targetValue: null,
    curValue: null,
    score: null,
    stateScore: null,
    receivedCount: null,
    readyCount: 0,
    completeCount: 0,
    totalCount: 0,
  };
  const reasons = [];
  const blocked = () => ({
    phase: "blocked",
    reasons,
    action: null,
    actions: [],
    baseline,
    canReceive: false,
    status: null,
  });
  if (env?.AUTO_DAILY_TASKS === "0") {
    reasons.push("daily-task-setting-disabled");
    return blocked();
  }

  const ledger = getDailyTaskState(syncValue)?.state ?? null;
  if (!isPlainObject(ledger)) {
    reasons.push("daily-task-ledger-missing");
    return blocked();
  }
  const taskMap = ledger.taskMap;
  const progress = ledger.progress;
  const recvMap = ledger.recvMap;
  if (!isPlainObject(taskMap) || !isPlainObject(progress) || !isPlainObject(recvMap)) {
    reasons.push("daily-task-ledger-incomplete");
    return blocked();
  }
  const uTimeMs = parseTimeMs(ledger.uTime);
  if (uTimeMs == null || !sameLocalDay(uTimeMs, nowMs)) {
    reasons.push("daily-task-ledger-stale-or-unknown-day");
    return blocked();
  }

  const status = summarizeDailyTaskStatus(syncValue, {
    nowMs,
    ...(configPath !== undefined ? { configPath } : {}),
  });
  if (!status || status.exists !== true || !Array.isArray(status.tasks)) {
    reasons.push("daily-task-status-unknown");
    return blocked();
  }
  baseline.stateScore = isFiniteNumber(status.stateScore) ? status.stateScore : null;
  baseline.totalCount = status.tasks.length;
  baseline.completeCount = status.tasks.filter((task) => task?.complete === true).length;
  baseline.receivedCount = Object.keys(recvMap).length;

  const candidates = [];
  for (const task of status.tasks) {
    if (!isPlainObject(task)) continue;
    if (task.canReceive !== true) continue;
    if (task.complete !== true || task.received !== false || task.known !== true) continue;
    const id = toNumber(task.id, null);
    const type = toNumber(task.type, null);
    if (!isSafePositiveInteger(id) || !isSafePositiveInteger(type)) continue;
    if (!isFiniteNumber(task.targetValue) || !isFiniteNumber(task.curValue) || !isFiniteNumber(task.score)) continue;
    if (!(task.targetValue > 0) || !(task.curValue >= task.targetValue) || !(task.score >= 0)) continue;
    const rawEntry = taskMap[String(id)] ?? taskMap[id];
    if (!isPlainObject(rawEntry)) continue;
    const rawTarget = toNumber(rawEntry.targetCnt, null);
    if (!isFiniteNumber(rawTarget) || rawTarget <= 0 || rawTarget !== task.targetValue) continue;
    if (rawEntry.taskId != null && toNumber(rawEntry.taskId, null) !== id) continue;
    // 官方 TaskCtrl_dly_pro 的 status：1=已完成未领、2=进行中、3=已领。
    // 服务端若带了这个标志，必须与账本推算一致（1）才允许；没带则仍由 canReceive + 账本数值判定。
    if (rawEntry.status != null && rawEntry.status !== 1) continue;
    const progressValue = getMapValue(progress, type);
    if (!isFiniteNumber(progressValue) || progressValue < rawTarget) continue;
    if (hasMapKey(recvMap, type) || hasMapKey(recvMap, id)) continue;
    if (!Array.isArray(task.rewards) || task.rewards.length === 0) continue;
    const rewardsValid = task.rewards.every((reward) => Array.isArray(reward)
      && reward.length >= 2 && isFiniteNumber(reward[0]) && isFiniteNumber(reward[1]));
    if (!rewardsValid) continue;
    candidates.push({
      id,
      type,
      targetValue: rawTarget,
      curValue: progressValue,
      score: task.score,
    });
  }
  baseline.readyCount = candidates.length;
  candidates.sort((a, b) => a.id - b.id);
  if (!candidates.length) {
    reasons.push("no-claimable-daily-task");
    return blocked();
  }

  const chosen = candidates[0];
  baseline.taskId = chosen.id;
  baseline.taskType = chosen.type;
  baseline.targetValue = chosen.targetValue;
  baseline.curValue = chosen.curValue;
  baseline.score = chosen.score;
  const action = {
    kind: "dailyTask",
    iface: DAILY_TASK_ONLY_IFACE,
    args: { id: chosen.id },
    seq: 1,
    reason: "daily-task-complete",
    taskId: chosen.id,
    taskType: chosen.type,
  };
  return {
    phase: "ready",
    reasons,
    action,
    actions: [action],
    baseline,
    canReceive: true,
    status: status.status ?? null,
  };
}

/**
 * 拒绝不安全计划：必须恰好 1 个动作、iface 固定为 gs.taskDly.recv、args 只能是 {id:<候选>}，
 * 或把 expectedTaskId 传进来时进一步核对 id。任何不符都抛错（调用方零请求）。
 */
export function assertDailyTaskOnlyClaimActions(actions, expectedTaskId = null) {
  const reasons = [];
  if (!Array.isArray(actions)) {
    reasons.push("actions must be an array");
  } else {
    if (actions.length !== 1) reasons.push("exactly 1 claim action required");
    actions.forEach((action, index) => {
      if (!isPlainObject(action)) {
        reasons.push("action " + index + " must be an object");
        return;
      }
      if (action.iface !== DAILY_TASK_ONLY_IFACE) {
        reasons.push("action " + index + " iface must be gs.taskDly.recv");
      }
      if (!isPlainObject(action.args)) {
        reasons.push("action " + index + " args must be {id}");
      } else {
        const keys = Object.keys(action.args);
        if (keys.length !== 1 || keys[0] !== "id" || !isSafePositiveInteger(action.args.id)) {
          reasons.push("action " + index + " args must be exactly {id:<positive integer>}");
        }
        if (expectedTaskId != null && action.args.id !== expectedTaskId) {
          reasons.push("action " + index + " id must match the selected candidate");
        }
      }
      if (action.taskId != null && action.args?.id !== action.taskId) {
        reasons.push("action " + index + " taskId must match args.id");
      }
    });
  }
  if (reasons.length > 0) {
    throw gateError(
      "AUTO_ONLY_DAILY_TASK_PLAN_UNSAFE",
      "Unsafe AUTO_ONLY=daily-task plan: " + reasons.join("; "),
      reasons,
    );
  }
  return actions;
}

// 业务失败只记错误类别和数字/短码，不把原始消息写进状态或日志。
function summarizeDailyTaskOnlyError(err) {
  let category = err?.automationClassification?.category;
  if (isExperienceActionBlockedError(err) || isExperienceGuardError(err)) {
    category = "experience-guard-blocked";
  }
  const payload = err?.errMsg && typeof err.errMsg === "object" ? err.errMsg : null;
  const rawCode = payload?.code ?? err?.code ?? null;
  const code = rawCode == null
    ? null
    : (String(rawCode).replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 40) || null);
  return {
    category: typeof category === "string" && category
      ? category
      : (err?.errMsg ? "business-rejected" : "transport-or-unknown"),
    code,
  };
}

/**
 * 账本确认口径：只使用 after ledger 中实际存在的有限数值 / 已领集合变化；缺失保持 null，
 * 绝不默认成 0。任一项确认不到 → confirmed=false，调用方落 verification-unknown 阻断。
 */
export function evaluateDailyTaskOnlyVerification(baseline, afterSyncValue) {
  const after = getDailyTaskState(afterSyncValue)?.state ?? null;
  const result = {
    confirmed: false,
    taskReceivedAfter: null,
    stateScoreAfter: null,
    recvCountAfter: null,
  };
  if (!isPlainObject(after)) return result;
  const recvMap = after.recvMap;
  const recvKnown = isPlainObject(recvMap);
  const type = baseline?.taskType;
  const id = baseline?.taskId;
  let receivedAfter = null;
  if (recvKnown) {
    receivedAfter = (isFiniteNumber(type) && hasMapKey(recvMap, type))
      || (isFiniteNumber(id) && hasMapKey(recvMap, id));
  }
  result.taskReceivedAfter = receivedAfter;
  const stateScoreAfter = isFiniteNumber(after.score) ? after.score : null;
  result.stateScoreAfter = isFiniteNumber(stateScoreAfter) ? stateScoreAfter : null;
  const recvCountAfter = recvKnown ? Object.keys(recvMap).length : null;
  result.recvCountAfter = recvCountAfter;

  const baselineStateScore = isFiniteNumber(baseline?.stateScore) ? baseline.stateScore : null;
  const baselineRecvCount = isFiniteNumber(baseline?.receivedCount) ? baseline.receivedCount : null;
  const receivedChanged = receivedAfter === true;
  const scoreIncreased = baselineStateScore != null && result.stateScoreAfter != null
    && result.stateScoreAfter > baselineStateScore;
  const recvCountIncreased = baselineRecvCount != null && recvCountAfter != null
    && recvCountAfter > baselineRecvCount;
  result.confirmed = receivedChanged || scoreIncreased || recvCountIncreased;
  return result;
}

function baseEntry(plan) {
  return {
    step: "dailyTaskOnlyClaim",
    autoOnly: "daily-task",
    phase: plan.phase,
    reasons: [...plan.reasons],
    candidateId: plan.baseline.taskId,
    candidateType: plan.baseline.taskType,
    readyCount: plan.baseline.readyCount,
    attemptId: null,
    attemptPhase: null,
    claimRequests: 0,
    pairedSyncRequests: 0,
    confirmed: false,
    taskReceivedAfter: null,
    stateScoreAfter: null,
    recvCountAfter: null,
    errorCategory: null,
  };
}

function finishEntry(entry, syncValue, log) {
  log(entry);
  return { ...entry, syncValue };
}

function markAttemptState(state, attempt, phase, at) {
  attempt.phase = phase;
  attempt.updatedAt = at;
  state.updatedAt = at;
}

/**
 * 执行一次 AUTO_ONLY=daily-task 单条领取路径：账本规划 → 发前 pending / in-flight 落盘
 * → 恰好 1 次 gs.taskDly.recv {id} → 成功后恰好 1 次配对 gs.usr.lazySync 核验。
 * 任何失败 / 未知都不重试，状态留在终态阻断下次。返回脱敏摘要并附最终 syncValue（仅内存）。
 */
export async function runDailyTaskOnlyClaim({
  ws,
  gsToken,
  syncValue,
  statePath = null,
  profileId = null,
  nowMs = Date.now(),
  configPath = undefined,
  log = (entry) => console.log(JSON.stringify(entry)),
} = {}) {
  const at = new Date(nowMs).toISOString();
  const plan = planDailyTaskOnlyClaim(syncValue, {
    nowMs,
    ...(configPath !== undefined ? { configPath } : {}),
  });
  const entry = baseEntry(plan);
  if (!plan.action) {
    writeDailyTaskOnlyObservation(statePath, profileId, observationFor(plan, at), log);
    return finishEntry(entry, syncValue, log);
  }
  if (!statePath) {
    entry.phase = "state-blocked";
    entry.reasons = [...plan.reasons, "state-path-unavailable"];
    return finishEntry(entry, syncValue, log);
  }
  const loaded = readDailyTaskOnlyState(statePath);
  if (!loaded.ok) {
    entry.phase = "state-blocked";
    entry.reasons = [...plan.reasons, loaded.error || "state-invalid"];
    return finishEntry(entry, syncValue, log);
  }
  const priorAttempts = loaded.exists ? loaded.state.attempts : [];
  const blocking = priorAttempts.find(
    (attempt) => attempt.phase !== DAILY_TASK_ONLY_PHASES.CONFIRMED,
  );
  if (blocking) {
    entry.phase = "state-blocked";
    entry.reasons = [...plan.reasons, "prior-unresolved-attempt"];
    entry.attemptPhase = blocking.phase;
    entry.attemptId = blocking.attemptId;
    return finishEntry(entry, syncValue, log);
  }
  // 队列预算预检：2026-12-25 实机首验发现，经验保护在 recv 成功后会自动再发 1 次 lazySync
  // （account-command-gateway-settlement-pipeline.mjs 的 post-action-verification），会先占掉
  // 1 个名额；因此一次成功需要 recv 1 + 保护自动 lazySync 1 + 本门配对 sync 1 = 3 个剩余名额
  // （启动同步已先计入 queue 计数）。
  // activeQueue 存在时必须 max===6、min>=3000、计数合法、sentCount+3<=6；max=0（不限量）也不得放行。
  // 名额不足时在发送前拒绝且不写 attempt（调整预算后还能重试）。
  const activeQueue = getActiveRequestQueue();
  if (activeQueue) {
    const snapshot = activeQueue.snapshot();
    const maxRequests = snapshot?.maxRequestsPerCycle;
    const sentCount = snapshot?.cycleSentCount;
    const minIntervalMs = snapshot?.minIntervalMs;
    if (maxRequests !== 6
      || !Number.isSafeInteger(sentCount) || sentCount < 0
      || sentCount + 3 > maxRequests
      || !Number.isFinite(minIntervalMs) || minIntervalMs < 3000) {
      entry.phase = "queue-budget-blocked";
      entry.reasons = [...plan.reasons, "request-queue-budget-insufficient"];
      return finishEntry(entry, syncValue, log);
    }
  }
  try {
    assertDailyTaskOnlyClaimActions(plan.actions, plan.baseline.taskId);
  } catch (err) {
    entry.phase = "plan-unsafe";
    entry.reasons = [...plan.reasons, ...(Array.isArray(err.reasons) ? err.reasons : ["plan-unsafe"])];
    return finishEntry(entry, syncValue, log);
  }

  const state = loaded.exists ? loaded.state : createEmptyDailyTaskOnlyState(profileId);
  const attemptId = "daily-task-" + nowMs + "-" + crypto.randomBytes(6).toString("hex");
  const attempt = {
    attemptId,
    phase: DAILY_TASK_ONLY_PHASES.PENDING,
    iface: DAILY_TASK_ONLY_IFACE,
    args: { id: plan.baseline.taskId },
    taskId: plan.baseline.taskId,
    taskType: plan.baseline.taskType,
    baseline: {
      taskId: plan.baseline.taskId,
      taskType: plan.baseline.taskType,
      targetValue: plan.baseline.targetValue,
      curValue: plan.baseline.curValue,
      score: plan.baseline.score,
      stateScore: plan.baseline.stateScore,
      receivedCount: plan.baseline.receivedCount,
    },
    verification: null,
    createdAt: at,
    updatedAt: at,
  };
  state.attempts.push(attempt);
  state.lastObservation = observationFor(plan, at);
  state.updatedAt = at;
  entry.attemptId = attemptId;
  entry.attemptPhase = attempt.phase;

  // 第一阶段：pending 先落盘。失败则一个 recv 都不发。
  try {
    atomicWriteJson(statePath, state);
  } catch {
    entry.phase = "state-write-failed";
    entry.reasons = [...plan.reasons, "pending-write-failed"];
    return finishEntry(entry, syncValue, log);
  }
  // 第二阶段：in-flight 再落盘（发前状态的最后一道记录）。失败同样不发。
  markAttemptState(state, attempt, DAILY_TASK_ONLY_PHASES.IN_FLIGHT, at);
  entry.attemptPhase = attempt.phase;
  try {
    atomicWriteJson(statePath, state);
  } catch {
    entry.phase = "state-write-failed";
    entry.reasons = [...plan.reasons, "inflight-write-failed"];
    return finishEntry(entry, syncValue, log);
  }

  entry.claimRequests = 1;
  let response;
  try {
    response = await requestSync(
      ws,
      gsToken,
      DAILY_TASK_ONLY_IFACE,
      { id: plan.baseline.taskId },
      "dailyTaskOnlyClaim",
    );
  } catch (err) {
    const summary = summarizeDailyTaskOnlyError(err);
    const guardBlocked = summary.category === "experience-guard-blocked";
    const rejected = summary.category === "business-rejected" || guardBlocked;
    markAttemptState(
      state,
      attempt,
      rejected ? DAILY_TASK_ONLY_PHASES.REJECTED : DAILY_TASK_ONLY_PHASES.DELIVERY_UNKNOWN,
      at,
    );
    attempt.error = { category: summary.category, code: summary.code, stage: "claim" };
    let persisted = true;
    try { atomicWriteJson(statePath, state); } catch { persisted = false; }
    entry.phase = attempt.phase;
    entry.attemptPhase = attempt.phase;
    entry.reasons = [...plan.reasons,
      guardBlocked ? "claim-blocked-by-experience-guard"
        : rejected ? "claim-rejected" : "claim-outcome-unknown"];
    entry.errorCategory = summary.category;
    entry.statePersisted = persisted;
    return finishEntry(entry, syncValue, log);
  }

  const merged = isPlainObject(response?.value)
    ? mergeGameSync(syncValue, response.value)
    : syncValue;
  let refreshed;
  try {
    refreshed = await refreshLazySync(ws, gsToken, merged, PAIRED_SYNC_LABEL);
  } catch (err) {
    const summary = summarizeDailyTaskOnlyError(err);
    markAttemptState(state, attempt, DAILY_TASK_ONLY_PHASES.VERIFICATION_UNKNOWN, at);
    attempt.error = { category: summary.category, code: summary.code, stage: "paired-sync" };
    attempt.verification = {
      pairedIface: DAILY_TASK_ONLY_PAIRED_SYNC_IFACE,
      confirmed: false,
      taskReceivedAfter: null,
      stateScoreAfter: null,
      recvCountAfter: null,
    };
    let persisted = true;
    try { atomicWriteJson(statePath, state); } catch { persisted = false; }
    entry.phase = attempt.phase;
    entry.attemptPhase = attempt.phase;
    entry.pairedSyncRequests = 1;
    entry.reasons = [...plan.reasons, "paired-sync-failed"];
    entry.errorCategory = summary.category;
    entry.statePersisted = persisted;
    return finishEntry(entry, merged, log);
  }

  const verification = evaluateDailyTaskOnlyVerification(plan.baseline, refreshed);
  const { confirmed } = verification;
  attempt.verification = {
    pairedIface: DAILY_TASK_ONLY_PAIRED_SYNC_IFACE,
    confirmed,
    taskReceivedAfter: verification.taskReceivedAfter,
    stateScoreAfter: verification.stateScoreAfter,
    recvCountAfter: verification.recvCountAfter,
  };
  markAttemptState(
    state,
    attempt,
    confirmed ? DAILY_TASK_ONLY_PHASES.CONFIRMED : DAILY_TASK_ONLY_PHASES.VERIFICATION_UNKNOWN,
    at,
  );
  let persisted = true;
  try { atomicWriteJson(statePath, state); } catch { persisted = false; }
  entry.phase = attempt.phase;
  entry.attemptPhase = attempt.phase;
  entry.pairedSyncRequests = 1;
  entry.confirmed = confirmed;
  entry.taskReceivedAfter = verification.taskReceivedAfter;
  entry.stateScoreAfter = verification.stateScoreAfter;
  entry.recvCountAfter = verification.recvCountAfter;
  entry.statePersisted = persisted;
  entry.reasons = [...plan.reasons, confirmed ? "claim-confirmed" : "verification-unknown"];
  return finishEntry(entry, refreshed, log);
}
