// AUTO_ONLY=pearl-daily-free：珍珠每日免费单条受控领取门（默认关，仅 once 路径）。
//
// 仅 AUTO_ONLY=pearl-daily-free + ACTION=auto-loop + MAX_CYCLES=1 且显式安全队列 env 才启用。
// 只读服务端同步账本：pearlTot.pearl 存在、summarizePearlStatus 的 canRecvDailyFree===true，
// 且 recvDailyDate 是显式有效日期、不是本地今天，才生成唯一计划 {iface,args:{}}。
// 唯一业务请求 gs.pearl.recvDailyFree {}，成功后最多一次配对 gs.usr.lazySync 核验。
// 确认读配对同步后的完整 refreshed 合并快照（含本次服务端回包与增量合并结果，不能用只含部分字段
// 的原始 lazySync 增量单独判账）：明确今日已领，或配置奖励道具的背包显式计数恰好增加配置数量。
// 缺失字段保持 null，绝不默认 0；旧状态本身不满足确认条件，不会因合并保留旧字段而误判。
// pending/in-flight 发前落盘；非 confirmed 或损坏状态永远阻断，confirmed 同日也阻断。
// 状态只含白名单数字、布尔、短码和阶段，不含 profileId、token、原始回包或错误文本。
// 本模块没有模块级可变状态。
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import {
  isExperienceActionBlockedError,
  isExperienceGuardError,
} from "./automation-errors.mjs";
import { refreshLazySync } from "./automation-sync-refresh.mjs";
import { getBag, mergeGameSync } from "./garden-state.mjs";
import { requestSync } from "./game-protocol-gateway.mjs";
import { PEARL_IFACES, summarizePearlStatus } from "./pearl-state.mjs";
import { getActiveRequestQueue } from "./request-queue.mjs";

export const PEARL_DAILY_FREE_ONLY_IFACE = PEARL_IFACES.recvDailyFree;
export const PEARL_DAILY_FREE_ONLY_PAIRED_SYNC_IFACE = "gs.usr.lazySync";
export const PEARL_DAILY_FREE_ONLY_ALLOWED_IFACES = Object.freeze([
  PEARL_DAILY_FREE_ONLY_IFACE,
  PEARL_DAILY_FREE_ONLY_PAIRED_SYNC_IFACE,
]);
export const PEARL_DAILY_FREE_ONLY_MAX_CLAIMS_PER_RUN = 1;
export const PEARL_DAILY_FREE_ONLY_STATE_VERSION = 1;
export const PEARL_DAILY_FREE_ONLY_STATE_DIR_NAME = "pearl-daily-free-gate";
export const PEARL_DAILY_FREE_ONLY_STATE_FILE_SUFFIX = ".json";
export const PEARL_DAILY_FREE_ONLY_MIN_QUEUE_INTERVAL_MS = 3000;
export const PEARL_DAILY_FREE_ONLY_MIN_QUEUE_MAX = 7;
export const PEARL_DAILY_FREE_ONLY_MAX_QUEUE_MAX = 8;
// 运行期剩余名额 = 领取 1 + 可能自动附加同步预留 1 + 本门配对确认 1 + 额外未分配余量 1。
export const PEARL_DAILY_FREE_ONLY_REQUIRED_REMAINING_SLOTS = 4;

export const PEARL_DAILY_FREE_ONLY_PHASES = Object.freeze({
  PENDING: "pending",
  IN_FLIGHT: "in-flight",
  CONFIRMED: "confirmed",
  REJECTED: "rejected",
  DELIVERY_UNKNOWN: "delivery-unknown",
  VERIFICATION_UNKNOWN: "verification-unknown",
});

const ATTEMPT_PHASE_VALUES = new Set(Object.values(PEARL_DAILY_FREE_ONLY_PHASES));
const PROFILE_ID_PATTERN = /^[A-Za-z0-9._-]+$/;
const SHORT_CATEGORY_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const SHORT_CODE_PATTERN = /^[A-Za-z0-9_.-]{1,40}$/;
const PAIRED_SYNC_LABEL = "pearlDailyFreeOnlyPairedLazySync";
const STATE_ROOT_KEYS = Object.freeze(["version", "attempts", "updatedAtMs"]);
const ATTEMPT_KEYS = Object.freeze([
  "attemptSeq", "phase", "iface", "args", "dayKey", "baseline",
  "verification", "error", "createdAtMs", "updatedAtMs",
]);
const BASELINE_KEYS = Object.freeze([
  "recvDailyDateMs", "hireItemId", "hireItemCountBefore", "rewardItemId",
  "rewardItemCountBefore", "expectedRewardCount",
]);
const VERIFICATION_KEYS = Object.freeze([
  "pairedIface", "confirmed", "canRecvDailyFreeAfter", "receivedTodayAfter",
  "recvDailyDateAfterMs", "rewardItemId", "rewardItemCountAfter", "rewardDelta",
]);
const ERROR_KEYS = Object.freeze(["category", "code", "stage"]);

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function hasExactKeys(value, keys) {
  if (!isPlainObject(value)) return false;
  const actual = Object.keys(value);
  return actual.length === keys.length && keys.every((key) => Object.prototype.hasOwnProperty.call(value, key));
}

function isSafePositiveInteger(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function isNonNegativeSafeInteger(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function gateError(code, message, reasons) {
  const error = new Error(message);
  error.code = code;
  if (Array.isArray(reasons)) error.reasons = reasons;
  return error;
}

function localDayKey(nowMs) {
  const date = new Date(nowMs);
  return date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
}

function sameLocalDayMs(leftMs, rightMs) {
  if (!Number.isFinite(leftMs) || !Number.isFinite(rightMs) || leftMs <= 0 || rightMs <= 0) return false;
  const left = new Date(leftMs);
  const right = new Date(rightMs);
  return left.getFullYear() === right.getFullYear()
    && left.getMonth() === right.getMonth()
    && left.getDate() === right.getDate();
}

function explicitDateMs(value) {
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? Math.trunc(value) : null;
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text || /^[0-9]+$/.test(text)) return null;
  const parsed = Date.parse(text);
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : null;
}

function explicitBagItemCount(sync, itemId) {
  if (!isSafePositiveInteger(itemId)) return null;
  let bag = null;
  try {
    bag = getBag(sync);
  } catch {
    return null;
  }
  if (!isPlainObject(bag)) return null;
  let raw;
  if (Object.prototype.hasOwnProperty.call(bag, itemId)) raw = bag[itemId];
  else if (Object.prototype.hasOwnProperty.call(bag, String(itemId))) raw = bag[String(itemId)];
  else return null;
  if (typeof raw === "number") return isNonNegativeSafeInteger(raw) ? raw : null;
  if (typeof raw === "string" && /^[0-9]+$/.test(raw.trim())) {
    const parsed = Number(raw.trim());
    return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
  }
  return null;
}

function parseDailyFree(value) {
  if (!Array.isArray(value) || value.length < 2) return null;
  const itemId = Number(value[0]);
  const count = Number(value[1]);
  if (!isSafePositiveInteger(itemId) || !isSafePositiveInteger(count)) return null;
  return { itemId, count };
}

function nowMsFrom(options) {
  return Number.isFinite(options?.nowMs) && options.nowMs > 0
    ? Math.trunc(options.nowMs)
    : Date.now();
}

function summarizePearl(sync, nowMs, options) {
  const summaryOptions = { nowMs };
  if (options?.pearlConfig !== undefined) summaryOptions.pearlConfig = options.pearlConfig;
  else if (options?.configPath !== undefined) summaryOptions.configPath = options.configPath;
  return summarizePearlStatus(sync, summaryOptions);
}

/** 独立状态文件：runtime/system/pearl-daily-free-gate/<profileId>.json。 */
export function resolvePearlDailyFreeStatePath({ statePath, settingsPath, profileId } = {}) {
  if (statePath) return path.resolve(String(statePath));
  if (!settingsPath) return null;
  const normalizedProfileId = profileId == null ? "default" : String(profileId).trim();
  if (!normalizedProfileId || normalizedProfileId.length > 128
    || normalizedProfileId === "." || normalizedProfileId === ".."
    || !PROFILE_ID_PATTERN.test(normalizedProfileId)) {
    throw new TypeError("Invalid pearl-daily-free profile id");
  }
  const runtimeDir = path.dirname(path.dirname(path.resolve(String(settingsPath))));
  return path.join(
    runtimeDir,
    "system",
    PEARL_DAILY_FREE_ONLY_STATE_DIR_NAME,
    normalizedProfileId + PEARL_DAILY_FREE_ONLY_STATE_FILE_SUFFIX,
  );
}

export function createEmptyPearlDailyFreeState() {
  return {
    version: PEARL_DAILY_FREE_ONLY_STATE_VERSION,
    attempts: [],
    updatedAtMs: null,
  };
}

function isNullOrSafeNonNegativeInteger(value) {
  return value === null || isNonNegativeSafeInteger(value);
}

function isValidBaseline(baseline) {
  if (!hasExactKeys(baseline, BASELINE_KEYS)) return false;
  if (!Number.isSafeInteger(baseline.recvDailyDateMs) || baseline.recvDailyDateMs <= 0) return false;
  if (baseline.hireItemId !== null && !isSafePositiveInteger(baseline.hireItemId)) return false;
  if (!isNullOrSafeNonNegativeInteger(baseline.hireItemCountBefore)) return false;
  if (baseline.rewardItemId !== null && !isSafePositiveInteger(baseline.rewardItemId)) return false;
  if (!isNullOrSafeNonNegativeInteger(baseline.rewardItemCountBefore)) return false;
  if (baseline.expectedRewardCount !== null && !isSafePositiveInteger(baseline.expectedRewardCount)) return false;
  return true;
}

function isValidVerification(verification, baseline) {
  if (!hasExactKeys(verification, VERIFICATION_KEYS)) return false;
  if (verification.pairedIface !== PEARL_DAILY_FREE_ONLY_PAIRED_SYNC_IFACE) return false;
  if (typeof verification.confirmed !== "boolean") return false;
  if (verification.canRecvDailyFreeAfter !== null && typeof verification.canRecvDailyFreeAfter !== "boolean") return false;
  if (verification.receivedTodayAfter !== null && typeof verification.receivedTodayAfter !== "boolean") return false;
  if (verification.recvDailyDateAfterMs !== null
    && (!Number.isSafeInteger(verification.recvDailyDateAfterMs) || verification.recvDailyDateAfterMs <= 0)) return false;
  if (verification.rewardItemId !== null && !isSafePositiveInteger(verification.rewardItemId)) return false;
  if (!isNullOrSafeNonNegativeInteger(verification.rewardItemCountAfter)) return false;
  if (verification.rewardDelta !== null && !Number.isSafeInteger(verification.rewardDelta)) return false;
  const dateEvidence = verification.receivedTodayAfter === true;
  const rewardEvidence = baseline.rewardItemId !== null
    && verification.rewardItemId === baseline.rewardItemId
    && baseline.rewardItemCountBefore !== null
    && baseline.expectedRewardCount !== null
    && verification.rewardItemCountAfter === baseline.rewardItemCountBefore + baseline.expectedRewardCount
    && verification.rewardDelta === baseline.expectedRewardCount;
  return verification.confirmed === (dateEvidence || rewardEvidence);
}

function isValidErrorRecord(error) {
  if (!hasExactKeys(error, ERROR_KEYS)) return false;
  if (typeof error.category !== "string" || !SHORT_CATEGORY_PATTERN.test(error.category)) return false;
  if (error.code !== null && (typeof error.code !== "string" || !SHORT_CODE_PATTERN.test(error.code))) return false;
  return error.stage === "claim" || error.stage === "paired-sync";
}

function isPearlDailyFreeOnlyAttempt(attempt, index) {
  if (!hasExactKeys(attempt, ATTEMPT_KEYS)) return false;
  if (!isSafePositiveInteger(attempt.attemptSeq) || attempt.attemptSeq !== index + 1) return false;
  if (!ATTEMPT_PHASE_VALUES.has(attempt.phase)) return false;
  if (attempt.iface !== PEARL_DAILY_FREE_ONLY_IFACE) return false;
  if (!hasExactKeys(attempt.args, [])) return false;
  if (!Number.isSafeInteger(attempt.dayKey) || attempt.dayKey < 19000101 || attempt.dayKey > 99991231) return false;
  if (!isValidBaseline(attempt.baseline)) return false;
  if (attempt.verification !== null && !isValidVerification(attempt.verification, attempt.baseline)) return false;
  if (attempt.error !== null && !isValidErrorRecord(attempt.error)) return false;
  if (!isSafePositiveInteger(attempt.createdAtMs) || !isSafePositiveInteger(attempt.updatedAtMs)) return false;
  if (attempt.updatedAtMs < attempt.createdAtMs) return false;

  const phase = attempt.phase;
  if (phase === PEARL_DAILY_FREE_ONLY_PHASES.CONFIRMED) {
    return attempt.verification?.confirmed === true && attempt.error === null;
  }
  if (phase === PEARL_DAILY_FREE_ONLY_PHASES.VERIFICATION_UNKNOWN) {
    return attempt.verification?.confirmed === false && (attempt.error === null || attempt.error.stage === "paired-sync");
  }
  if (phase === PEARL_DAILY_FREE_ONLY_PHASES.REJECTED) {
    return attempt.verification === null && attempt.error?.stage === "claim"
      && (attempt.error.category === "business-rejected" || attempt.error.category === "experience-guard-blocked");
  }
  if (phase === PEARL_DAILY_FREE_ONLY_PHASES.DELIVERY_UNKNOWN) {
    return attempt.verification === null && attempt.error?.stage === "claim";
  }
  return attempt.verification === null && attempt.error === null;
}

/** 读取状态：不存在 → ok+exists=false；损坏/版本不对/记录不合法 → ok=false（调用方零请求）。 */
export function readPearlDailyFreeState(statePath) {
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
  if (!isPlainObject(parsed) || !hasExactKeys(parsed, STATE_ROOT_KEYS)) {
    return { ok: false, exists: true, state: null, error: "state-shape-invalid" };
  }
  if (parsed.version !== PEARL_DAILY_FREE_ONLY_STATE_VERSION) {
    return { ok: false, exists: true, state: null, error: "state-version-unsupported" };
  }
  if (!Array.isArray(parsed.attempts)) {
    return { ok: false, exists: true, state: null, error: "state-attempts-invalid" };
  }
  if (!parsed.attempts.every(isPearlDailyFreeOnlyAttempt)) {
    return { ok: false, exists: true, state: null, error: "state-attempts-invalid" };
  }
  if (parsed.updatedAtMs === null) {
    if (parsed.attempts.length > 0) return { ok: false, exists: true, state: null, error: "state-updated-at-invalid" };
  } else if (!isSafePositiveInteger(parsed.updatedAtMs)
    || (parsed.attempts.length > 0
      && parsed.updatedAtMs < parsed.attempts[parsed.attempts.length - 1].updatedAtMs)) {
    return { ok: false, exists: true, state: null, error: "state-updated-at-invalid" };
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
    fs.writeFileSync(fd, JSON.stringify(value, null, 2), "utf8");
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

function emptyBaseline() {
  return {
    recvDailyDateMs: null,
    hireItemId: null,
    hireItemCountBefore: null,
    rewardItemId: null,
    rewardItemCountBefore: null,
    expectedRewardCount: null,
  };
}

/**
 * 纯账本计划：只有真实 pearl 账本、显式可领且日期非本地今天才生成唯一动作。
 * 其它情况一律 plan-blocked + 空 actions；不写状态、不发请求。
 */
export function planPearlDailyFreeClaim(syncValue, options = {}) {
  const nowMs = nowMsFrom(options);
  const baseline = emptyBaseline();
  const blocked = (reason) => ({
    phase: "plan-blocked",
    reasons: [reason],
    actions: [],
    baseline,
    dayKey: localDayKey(nowMs),
  });
  if (!isPlainObject(syncValue?.pearlTot?.pearl)) return blocked("pearl-daily-free-ledger-missing");
  let status;
  try {
    status = summarizePearl(syncValue, nowMs, options);
  } catch {
    return blocked("pearl-daily-free-status-unknown");
  }
  if (!isPlainObject(status) || status.exists !== true) return blocked("pearl-daily-free-status-unknown");
  const recvDailyDateMs = explicitDateMs(status.recvDailyDate);
  const receivedToday = recvDailyDateMs !== null && sameLocalDayMs(recvDailyDateMs, nowMs);
  if (status.canRecvDailyFree !== true) {
    return blocked(receivedToday ? "pearl-daily-free-already-received-today" : "pearl-daily-free-not-available");
  }
  if (recvDailyDateMs === null) return blocked("pearl-daily-free-ledger-date-unknown");
  if (receivedToday || sameLocalDayMs(recvDailyDateMs, nowMs)) {
    return blocked("pearl-daily-free-already-received-today");
  }

  baseline.recvDailyDateMs = recvDailyDateMs;
  if (isSafePositiveInteger(status.hireItemId)) {
    baseline.hireItemId = status.hireItemId;
    baseline.hireItemCountBefore = explicitBagItemCount(syncValue, status.hireItemId);
  }
  const reward = parseDailyFree(status.dailyFree);
  if (reward) {
    baseline.rewardItemId = reward.itemId;
    baseline.rewardItemCountBefore = explicitBagItemCount(syncValue, reward.itemId);
    baseline.expectedRewardCount = reward.count;
  }
  return {
    phase: "ready",
    reasons: [],
    actions: [{ type: "recvDailyFree", iface: PEARL_DAILY_FREE_ONLY_IFACE, args: {} }],
    baseline,
    dayKey: localDayKey(nowMs),
  };
}

/** 计划断言：必须且只能有一个 recvDailyFree 动作，接口精确，参数严格为空对象。 */
export function assertPearlDailyFreeClaimActions(actions) {
  const reasons = [];
  if (!Array.isArray(actions)) {
    reasons.push("actions must be an array");
  } else {
    if (actions.length !== 1) reasons.push("exactly one action is required");
    const action = actions[0];
    if (!isPlainObject(action) || !hasExactKeys(action, ["type", "iface", "args"])) {
      reasons.push("action must contain exactly type, iface and args");
    } else {
      if (action.type !== "recvDailyFree") reasons.push("action type must be recvDailyFree");
      if (action.iface !== PEARL_DAILY_FREE_ONLY_IFACE) reasons.push("iface must be gs.pearl.recvDailyFree");
      if (!hasExactKeys(action.args, [])) reasons.push("args must be exactly {}");
    }
  }
  if (reasons.length > 0) {
    throw gateError(
      "PEARL_DAILY_FREE_ONLY_ACTION_UNSAFE",
      "Unsafe AUTO_ONLY=pearl-daily-free plan: " + reasons.join("; "),
      reasons,
    );
  }
  return actions;
}

function summarizePearlDailyFreeError(err) {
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

function emptyVerification(baseline) {
  return {
    pairedIface: PEARL_DAILY_FREE_ONLY_PAIRED_SYNC_IFACE,
    confirmed: false,
    canRecvDailyFreeAfter: null,
    receivedTodayAfter: null,
    recvDailyDateAfterMs: null,
    rewardItemId: isSafePositiveInteger(baseline?.rewardItemId) ? baseline.rewardItemId : null,
    rewardItemCountAfter: null,
    rewardDelta: null,
  };
}

/**
 * 确认口径：afterSyncValue 必须是本次业务回包与配对 lazySync 合并后的完整 refreshed 快照。
 * 不直接传仅含变化字段的原始增量；只采信显式有效日期/布尔或显式背包数值，缺失保持 null。
 */
export function evaluatePearlDailyFreeVerification(baseline, afterSyncValue, options = {}) {
  const result = emptyVerification(baseline);
  if (!isPlainObject(baseline) || !isPlainObject(afterSyncValue)) return result;
  const nowMs = nowMsFrom(options);
  let afterStatus = null;
  try {
    afterStatus = summarizePearl(afterSyncValue, nowMs, options);
  } catch {
    return result;
  }
  if (isPlainObject(afterStatus) && afterStatus.exists === true) {
    result.canRecvDailyFreeAfter = typeof afterStatus.canRecvDailyFree === "boolean"
      ? afterStatus.canRecvDailyFree
      : null;
    const afterDateMs = explicitDateMs(afterStatus.recvDailyDate);
    if (afterDateMs !== null) {
      result.recvDailyDateAfterMs = afterDateMs;
      result.receivedTodayAfter = sameLocalDayMs(afterDateMs, nowMs)
        && afterStatus.canRecvDailyFree === false;
    }
  }
  const rewardItemId = isSafePositiveInteger(baseline.rewardItemId) ? baseline.rewardItemId : null;
  result.rewardItemId = rewardItemId;
  const afterRewardCount = rewardItemId === null ? null : explicitBagItemCount(afterSyncValue, rewardItemId);
  if (afterRewardCount !== null) result.rewardItemCountAfter = afterRewardCount;
  if (isNonNegativeSafeInteger(baseline.rewardItemCountBefore) && afterRewardCount !== null) {
    result.rewardDelta = afterRewardCount - baseline.rewardItemCountBefore;
  }
  const dateEvidence = result.receivedTodayAfter === true;
  const rewardEvidence = rewardItemId !== null
    && isNonNegativeSafeInteger(baseline.rewardItemCountBefore)
    && isSafePositiveInteger(baseline.expectedRewardCount)
    && afterRewardCount !== null
    && afterRewardCount === baseline.rewardItemCountBefore + baseline.expectedRewardCount
    && result.rewardDelta === baseline.expectedRewardCount;
  result.confirmed = dateEvidence || rewardEvidence;
  return result;
}

function baseEntry(plan) {
  return {
    step: "pearlDailyFreeOnlyClaim",
    autoOnly: "pearl-daily-free",
    phase: plan.phase,
    reasons: [...plan.reasons],
    attemptSeq: null,
    attemptPhase: null,
    claimRequests: 0,
    pairedSyncRequests: 0,
    confirmed: false,
    canRecvDailyFreeAfter: null,
    receivedTodayAfter: null,
    recvDailyDateAfterMs: null,
    rewardItemId: plan.baseline.rewardItemId,
    rewardItemCountBefore: plan.baseline.rewardItemCountBefore,
    rewardItemCountAfter: null,
    rewardDelta: null,
    errorCategory: null,
    statePersisted: null,
  };
}

function finishEntry(entry, syncValue, log) {
  log(entry);
  return { ...entry, syncValue };
}

function markAttemptState(state, attempt, phase, nowMs) {
  attempt.phase = phase;
  attempt.updatedAtMs = nowMs;
  state.updatedAtMs = nowMs;
}

function queueBudgetInsufficient() {
  const activeQueue = getActiveRequestQueue();
  if (!activeQueue) return false;
  let snapshot = null;
  try {
    snapshot = activeQueue.snapshot?.();
  } catch {
    return true;
  }
  const maxRequests = snapshot?.maxRequestsPerCycle;
  const sentCount = snapshot?.cycleSentCount;
  const minIntervalMs = snapshot?.minIntervalMs;
  return !(Number.isSafeInteger(maxRequests)
    && maxRequests >= PEARL_DAILY_FREE_ONLY_MIN_QUEUE_MAX
    && maxRequests <= PEARL_DAILY_FREE_ONLY_MAX_QUEUE_MAX
    && Number.isFinite(minIntervalMs)
    && minIntervalMs >= PEARL_DAILY_FREE_ONLY_MIN_QUEUE_INTERVAL_MS
    && isNonNegativeSafeInteger(sentCount)
    && sentCount + PEARL_DAILY_FREE_ONLY_REQUIRED_REMAINING_SLOTS <= maxRequests);
}

/**
 * 运行一次单轮受控领取。返回白名单结果对象 + 合并后的 syncValue；绝不返回或落盘原始响应。
 */
export async function runPearlDailyFreeClaim({
  ws,
  gsToken,
  syncValue,
  statePath,
  nowMs: providedNowMs,
  pearlConfig,
  configPath,
  log,
} = {}) {
  const nowMs = nowMsFrom({ nowMs: providedNowMs });
  const options = { nowMs, ...(pearlConfig !== undefined ? { pearlConfig } : {}),
    ...(configPath !== undefined ? { configPath } : {}) };
  const logEntry = typeof log === "function" ? log : () => {};
  const plan = planPearlDailyFreeClaim(syncValue, options);
  const entry = baseEntry(plan);
  if (plan.actions.length === 0) return finishEntry(entry, syncValue, logEntry);
  if (!statePath) {
    entry.phase = "state-blocked";
    entry.reasons = [...plan.reasons, "state-path-unavailable"];
    return finishEntry(entry, syncValue, logEntry);
  }
  const loaded = readPearlDailyFreeState(statePath);
  if (!loaded.ok) {
    entry.phase = "state-blocked";
    entry.reasons = [...plan.reasons, loaded.error || "state-invalid"];
    return finishEntry(entry, syncValue, logEntry);
  }
  const state = loaded.exists ? loaded.state : createEmptyPearlDailyFreeState();
  const blocking = state.attempts.find((attempt) => attempt.phase !== PEARL_DAILY_FREE_ONLY_PHASES.CONFIRMED);
  if (blocking) {
    entry.phase = "state-blocked";
    entry.reasons = [...plan.reasons, "prior-unresolved-attempt"];
    entry.attemptPhase = blocking.phase;
    entry.attemptSeq = blocking.attemptSeq;
    return finishEntry(entry, syncValue, logEntry);
  }
  const confirmedToday = state.attempts.find(
    (attempt) => attempt.phase === PEARL_DAILY_FREE_ONLY_PHASES.CONFIRMED && attempt.dayKey === plan.dayKey,
  );
  if (confirmedToday) {
    entry.phase = "already-confirmed-today";
    entry.reasons = [...plan.reasons, "confirmed-already-recorded-today"];
    entry.attemptPhase = confirmedToday.phase;
    entry.attemptSeq = confirmedToday.attemptSeq;
    return finishEntry(entry, syncValue, logEntry);
  }
  if (queueBudgetInsufficient()) {
    entry.phase = "queue-budget-blocked";
    entry.reasons = [...plan.reasons, "request-queue-budget-insufficient"];
    return finishEntry(entry, syncValue, logEntry);
  }
  try {
    assertPearlDailyFreeClaimActions(plan.actions);
  } catch (err) {
    entry.phase = "plan-unsafe";
    entry.reasons = [...plan.reasons, ...(Array.isArray(err.reasons) ? err.reasons : ["plan-unsafe"])];
    return finishEntry(entry, syncValue, logEntry);
  }

  const attemptSeq = state.attempts.length + 1;
  const attempt = {
    attemptSeq,
    phase: PEARL_DAILY_FREE_ONLY_PHASES.PENDING,
    iface: PEARL_DAILY_FREE_ONLY_IFACE,
    args: {},
    dayKey: plan.dayKey,
    baseline: { ...plan.baseline },
    verification: null,
    error: null,
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
  };
  state.attempts.push(attempt);
  state.updatedAtMs = nowMs;
  entry.attemptSeq = attemptSeq;
  entry.attemptPhase = attempt.phase;

  // 第一阶段：pending 先落盘。失败则一个业务请求都不发。
  try {
    atomicWriteJson(statePath, state);
  } catch {
    entry.phase = "state-write-failed";
    entry.reasons = [...plan.reasons, "pending-write-failed"];
    entry.statePersisted = false;
    return finishEntry(entry, syncValue, logEntry);
  }
  // 第二阶段：in-flight 再落盘，随后才允许发送唯一业务请求。
  markAttemptState(state, attempt, PEARL_DAILY_FREE_ONLY_PHASES.IN_FLIGHT, nowMs);
  entry.attemptPhase = attempt.phase;
  try {
    atomicWriteJson(statePath, state);
  } catch {
    entry.phase = "state-write-failed";
    entry.reasons = [...plan.reasons, "inflight-write-failed"];
    entry.statePersisted = false;
    return finishEntry(entry, syncValue, logEntry);
  }

  entry.claimRequests = 1;
  let response;
  try {
    response = await requestSync(
      ws,
      gsToken,
      PEARL_DAILY_FREE_ONLY_IFACE,
      {},
      "pearlDailyFreeOnlyClaim",
    );
  } catch (err) {
    const summary = summarizePearlDailyFreeError(err);
    const guardBlocked = summary.category === "experience-guard-blocked";
    const rejected = summary.category === "business-rejected" || guardBlocked;
    markAttemptState(
      state,
      attempt,
      rejected ? PEARL_DAILY_FREE_ONLY_PHASES.REJECTED : PEARL_DAILY_FREE_ONLY_PHASES.DELIVERY_UNKNOWN,
      nowMs,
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
    return finishEntry(entry, syncValue, logEntry);
  }

  const merged = isPlainObject(response?.value)
    ? mergeGameSync(syncValue, response.value)
    : syncValue;
  entry.pairedSyncRequests = 1;
  let details;
  try {
    details = await refreshLazySync(ws, gsToken, merged, PAIRED_SYNC_LABEL, {
      returnDetails: true,
      log: false,
    });
  } catch (err) {
    const summary = summarizePearlDailyFreeError(err);
    attempt.error = { category: summary.category, code: summary.code, stage: "paired-sync" };
    attempt.verification = emptyVerification(plan.baseline);
    markAttemptState(state, attempt, PEARL_DAILY_FREE_ONLY_PHASES.VERIFICATION_UNKNOWN, nowMs);
    let persisted = true;
    try { atomicWriteJson(statePath, state); } catch { persisted = false; }
    entry.phase = attempt.phase;
    entry.attemptPhase = attempt.phase;
    entry.reasons = [...plan.reasons, "paired-sync-failed"];
    entry.errorCategory = summary.category;
    entry.statePersisted = persisted;
    return finishEntry(entry, merged, logEntry);
  }

  const refreshed = isPlainObject(details?.syncValue) ? details.syncValue : merged;
  // 实机首验：authoritativePayload 可能只有变化增量，缺 pearlTot/bag 完整结构；
  // refreshed 才含本次服务端回包合并后的完整账本。残缺 raw 只作增量，不单独判账；
  // 若完整 refreshed 仍保留发前旧账本，其 canRecvDailyFree=true/旧日期/旧数量不会满足确认条件。
  const verification = evaluatePearlDailyFreeVerification(plan.baseline, refreshed, options);
  attempt.verification = verification;
  markAttemptState(
    state,
    attempt,
    verification.confirmed
      ? PEARL_DAILY_FREE_ONLY_PHASES.CONFIRMED
      : PEARL_DAILY_FREE_ONLY_PHASES.VERIFICATION_UNKNOWN,
    nowMs,
  );
  let persisted = true;
  try { atomicWriteJson(statePath, state); } catch { persisted = false; }
  entry.phase = attempt.phase;
  entry.attemptPhase = attempt.phase;
  entry.confirmed = verification.confirmed;
  entry.canRecvDailyFreeAfter = verification.canRecvDailyFreeAfter;
  entry.receivedTodayAfter = verification.receivedTodayAfter;
  entry.recvDailyDateAfterMs = verification.recvDailyDateAfterMs;
  entry.rewardItemCountAfter = verification.rewardItemCountAfter;
  entry.rewardDelta = verification.rewardDelta;
  if (!verification.confirmed) entry.reasons = [...plan.reasons, "ledger-not-confirmed"];
  entry.statePersisted = persisted;
  return finishEntry(entry, refreshed, logEntry);
}
