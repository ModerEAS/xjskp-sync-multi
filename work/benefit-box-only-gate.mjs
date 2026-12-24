// AUTO_ONLY=benefit-box：福利宝箱单功能隔离门（默认关，仅 once 路径）。
//
// 背景：普通线的福利宝箱默认开启，且按可用箱数循环（单轮最多 8 次）。
// 这里只提供受控首验入口：AUTO_ONLY=benefit-box + ACTION=auto-loop + MAX_CYCLES=1。
//   - 先读登录/启动同步得到的账本；canReceive 或 availableCount 为 0/未知/缺账本 → 零 draw。
//   - 不调用 autoReceiveBenefitBox（它按 availableCount 循环且读 BENEFIT_BOX_MAX_ACTIONS_PER_CYCLE），
//     本门固定封顶每轮 1 次 gs.benefitBox.draw {}，并拒绝任何多动作/带参数计划。
//   - 发送前把 pending / in-flight 两阶段写入 runtime/system/benefit-box-gate/<profileId>.json；
//     写入失败或状态损坏则零请求。
//   - 回包成功（requestSync 未抛错）后才发恰好 1 次配对 gs.usr.lazySync 核验账本：
//     drawCnt 或 availableCount 相对基线下降 → confirmed；否则 verification-unknown。
//   - 业务拒绝 → rejected；传输/超时等未知 → delivery-unknown；同步失败 → verification-unknown。
//     任何非 confirmed 记录都会阻断之后的 draw（绝不重试）；confirmed 后下一轮可再来一箱，
//     但每次运行仍最多 1 箱。
//   - 状态文件只记录数字/短码/阶段，不写原始回包、不写 token/昵称等账号内容。
//   - 本模块没有模块级可变状态。

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { refreshLazySync } from "./automation-sync-refresh.mjs";
import { BENEFIT_BOX_IFACES, summarizeBenefitBoxStatus } from "./benefit-box-state.mjs";
import { requestSync } from "./game-protocol-gateway.mjs";
import { mergeGameSync } from "./garden-state.mjs";
import { getActiveRequestQueue } from "./request-queue.mjs";

export const BENEFIT_BOX_ONLY_IFACE = BENEFIT_BOX_IFACES.draw;
export const BENEFIT_BOX_ONLY_PAIRED_SYNC_IFACE = "gs.usr.lazySync";
export const BENEFIT_BOX_ONLY_ALLOWED_IFACES = Object.freeze([
  BENEFIT_BOX_ONLY_IFACE,
  BENEFIT_BOX_ONLY_PAIRED_SYNC_IFACE,
]);
export const BENEFIT_BOX_ONLY_MAX_DRAWS_PER_RUN = 1;
export const BENEFIT_BOX_ONLY_STATE_VERSION = 1;
export const BENEFIT_BOX_ONLY_STATE_DIR_NAME = "benefit-box-gate";
export const BENEFIT_BOX_ONLY_STATE_FILE_SUFFIX = ".json";

export const BENEFIT_BOX_ONLY_PHASES = Object.freeze({
  PENDING: "pending",
  IN_FLIGHT: "in-flight",
  CONFIRMED: "confirmed",
  REJECTED: "rejected",
  DELIVERY_UNKNOWN: "delivery-unknown",
  VERIFICATION_UNKNOWN: "verification-unknown",
});

const ATTEMPT_PHASE_VALUES = new Set(Object.values(BENEFIT_BOX_ONLY_PHASES));
const PROFILE_ID_PATTERN = /^[A-Za-z0-9._-]+$/;
const PAIRED_SYNC_LABEL = "benefitBoxOnlyPairedLazySync";

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function gateError(code, message, reasons) {
  const error = new Error(message);
  error.code = code;
  if (Array.isArray(reasons)) error.reasons = reasons;
  return error;
}

/** 独立状态文件：runtime/system/benefit-box-gate/<profileId>.json（与 status 文档、设置文件分开）。 */
export function resolveBenefitBoxOnlyStatePath({ statePath, settingsPath, profileId } = {}) {
  if (statePath) return path.resolve(String(statePath));
  if (!settingsPath) return null;
  const normalizedProfileId = String(profileId || "default").trim();
  if (!normalizedProfileId || !PROFILE_ID_PATTERN.test(normalizedProfileId)) {
    throw new TypeError("Invalid benefit-box-only profile id");
  }
  const runtimeDir = path.dirname(path.dirname(path.resolve(String(settingsPath))));
  return path.join(
    runtimeDir,
    "system",
    BENEFIT_BOX_ONLY_STATE_DIR_NAME,
    normalizedProfileId + BENEFIT_BOX_ONLY_STATE_FILE_SUFFIX,
  );
}

export function createEmptyBenefitBoxOnlyState(profileId = null) {
  return {
    version: BENEFIT_BOX_ONLY_STATE_VERSION,
    profileId: profileId ? String(profileId) : null,
    // 每次尝试一条记录（pending → in-flight → confirmed / rejected / delivery-unknown /
    // verification-unknown）。任何非 confirmed 记录都阻断后续 draw。
    attempts: [],
    lastObservation: null,
    updatedAt: null,
  };
}

function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function isBenefitBoxOnlyAttempt(entry) {
  if (!isPlainObject(entry)) return false;
  if (typeof entry.attemptId !== "string" || !entry.attemptId) return false;
  if (!ATTEMPT_PHASE_VALUES.has(entry.phase)) return false;
  if (entry.iface !== BENEFIT_BOX_ONLY_IFACE) return false;
  if (!isPlainObject(entry.args) || Object.keys(entry.args).length !== 0) return false;
  if (entry.maxDraws !== BENEFIT_BOX_ONLY_MAX_DRAWS_PER_RUN) return false;
  const baseline = entry.baseline;
  if (!isPlainObject(baseline)) return false;
  if (!isFiniteNumber(baseline.drawCnt) || !isFiniteNumber(baseline.availableCount)
    || !isFiniteNumber(baseline.boxMax) || !isFiniteNumber(baseline.boxCdSeconds)) return false;
  if (entry.verification != null) {
    if (!isPlainObject(entry.verification)) return false;
    if (entry.verification.pairedIface !== BENEFIT_BOX_ONLY_PAIRED_SYNC_IFACE) return false;
    if (typeof entry.verification.confirmed !== "boolean") return false;
  }
  if (entry.error != null && !isPlainObject(entry.error)) return false;
  if (typeof entry.createdAt !== "string" || typeof entry.updatedAt !== "string") return false;
  return true;
}

/** 读取状态：不存在 → ok + exists=false；损坏/版本不对/记录不合法 → ok=false（调用方零请求）。 */
export function readBenefitBoxOnlyState(statePath) {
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
  if (!isPlainObject(parsed) || parsed.version !== BENEFIT_BOX_ONLY_STATE_VERSION) {
    return { ok: false, exists: true, state: null, error: "state-version-unsupported" };
  }
  if (!Array.isArray(parsed.attempts)) {
    return { ok: false, exists: true, state: null, error: "state-attempts-invalid" };
  }
  if (!parsed.attempts.every(isBenefitBoxOnlyAttempt)) {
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

export function writeBenefitBoxOnlyObservation(statePath, profileId, observation, log) {
  if (!statePath) return false;
  try {
    const loaded = readBenefitBoxOnlyState(statePath);
    if (!loaded.ok) return false;
    const state = loaded.exists ? loaded.state : createEmptyBenefitBoxOnlyState(profileId);
    state.lastObservation = observation;
    state.updatedAt = observation.at;
    atomicWriteJson(statePath, state);
    return true;
  } catch {
    log?.({ step: "benefitBoxOnlyStateWarn", warn: "observation-write-failed" });
    return false;
  }
}

/**
 * 纯判定：是否允许为这次运行发出唯一一次 gs.benefitBox.draw。
 * 只依赖同步包里的福利宝箱账本（benefitBoxTot.benefitBox 等既有别名）与现有配置表。
 * 返回的 baseline 只含数字，便于状态文件与日志脱敏。
 */
export function planBenefitBoxOnlyClaim(syncValue, { nowMs = Date.now(), config = undefined, env = process.env } = {}) {
  const status = summarizeBenefitBoxStatus(syncValue, {
    nowMs,
    ...(config !== undefined ? { config } : {}),
  });
  const baseline = {
    known: status.known === true,
    drawCnt: isFiniteNumber(status.drawCnt) ? status.drawCnt : null,
    availableCount: isFiniteNumber(status.availableCount) ? status.availableCount : 0,
    boxMax: isFiniteNumber(status.boxMax) ? status.boxMax : null,
    boxCdSeconds: isFiniteNumber(status.boxCdSeconds) ? status.boxCdSeconds : null,
  };
  const reasons = [];
  if (env?.AUTO_BENEFIT_BOX === "0") reasons.push("benefit-box-setting-disabled");
  if (!baseline.known) {
    reasons.push("benefit-box-ledger-unknown");
  } else if (status.canReceive !== true || !(baseline.availableCount > 0)) {
    reasons.push("benefit-box-no-available");
  }
  const canReceive = status.canReceive === true && baseline.known && baseline.availableCount > 0;
  let phase = "ready";
  if (reasons.length > 0) {
    if (reasons.includes("benefit-box-setting-disabled")) phase = "setting-disabled";
    else if (!baseline.known) phase = "ledger-unknown";
    else phase = "no-available";
  }
  const action = phase === "ready" ? {
    kind: "benefitBox",
    iface: BENEFIT_BOX_ONLY_IFACE,
    args: {},
    seq: 1,
    reason: "benefit-box-available",
    maxDraws: BENEFIT_BOX_ONLY_MAX_DRAWS_PER_RUN,
  } : null;
  return {
    phase,
    reasons,
    action,
    actions: action ? [action] : [],
    baseline,
    canReceive,
    status: status.status ?? null,
  };
}

/**
 * 拒绝不安全计划：多于 1 个动作、非 gs.benefitBox.draw、非空参数、maxDraws 不为 1 都直接抛错。
 * 返回通过校验（且封顶后）的动作数组。
 */
export function assertBenefitBoxOnlyDrawActions(actions) {
  const reasons = [];
  if (!Array.isArray(actions)) {
    reasons.push("actions must be an array");
  } else {
    if (actions.length > BENEFIT_BOX_ONLY_MAX_DRAWS_PER_RUN) {
      reasons.push("at most " + BENEFIT_BOX_ONLY_MAX_DRAWS_PER_RUN + " draw per run");
    }
    actions.forEach((action, index) => {
      if (!isPlainObject(action)) {
        reasons.push("action " + index + " must be an object");
        return;
      }
      if (action.iface !== BENEFIT_BOX_ONLY_IFACE) {
        reasons.push("action " + index + " iface must be gs.benefitBox.draw");
      }
      if (!isPlainObject(action.args) || Object.keys(action.args).length !== 0) {
        reasons.push("action " + index + " args must be {}");
      }
      if (action.maxDraws !== BENEFIT_BOX_ONLY_MAX_DRAWS_PER_RUN) {
        reasons.push("action " + index + " maxDraws must be 1");
      }
    });
  }
  if (reasons.length > 0) {
    throw gateError(
      "AUTO_ONLY_BENEFIT_BOX_PLAN_UNSAFE",
      "Unsafe AUTO_ONLY=benefit-box plan: " + reasons.join("; "),
      reasons,
    );
  }
  return actions.slice(0, BENEFIT_BOX_ONLY_MAX_DRAWS_PER_RUN);
}

// 业务失败只记错误类别和数字/短码，不把原始消息写进状态或日志。
function summarizeBenefitBoxOnlyError(err) {
  const category = err?.automationClassification?.category;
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
 * 账本确认口径：只使用 afterStatus 中实际存在的有限数值；缺失/非法值保持 null，绝不默认成 0。
 * known=true 但没有任何可比下降（含两字段都缺失）→ confirmed=false，调用方落 verification-unknown 阻断。
 */
export function evaluateBenefitBoxDrawVerification(baseline, afterStatus) {
  const known = afterStatus?.known === true;
  const drawCntAfter = isFiniteNumber(afterStatus?.drawCnt) ? afterStatus.drawCnt : null;
  const availableCountAfter = isFiniteNumber(afterStatus?.availableCount)
    ? afterStatus.availableCount
    : null;
  const baselineDrawCnt = isFiniteNumber(baseline?.drawCnt) ? baseline.drawCnt : null;
  const baselineAvailable = isFiniteNumber(baseline?.availableCount) ? baseline.availableCount : null;
  const drawCntDecreased = known && drawCntAfter != null && baselineDrawCnt != null
    && drawCntAfter < baselineDrawCnt;
  const availableCountDecreased = known && availableCountAfter != null && baselineAvailable != null
    && availableCountAfter < baselineAvailable;
  return {
    confirmed: drawCntDecreased || availableCountDecreased,
    drawCntAfter,
    availableCountAfter,
  };
}

function baseEntry(plan) {
  return {
    step: "benefitBoxOnlyClaim",
    autoOnly: "benefit-box",
    phase: plan.phase,
    reasons: [...plan.reasons],
    canReceive: plan.canReceive,
    availableBefore: plan.baseline.availableCount,
    drawCntBefore: plan.baseline.drawCnt,
    availableAfter: plan.baseline.availableCount,
    drawCntAfter: plan.baseline.drawCnt,
    attemptId: null,
    attemptPhase: null,
    drawRequests: 0,
    pairedSyncRequests: 0,
    confirmed: false,
  };
}

function finishEntry(entry, syncValue, log) {
  log(entry);
  return { ...entry, syncValue };
}

function observationFor(plan, at) {
  return {
    phase: plan.phase,
    reasons: [...plan.reasons],
    canReceive: plan.canReceive,
    availableCount: plan.baseline.availableCount,
    drawCnt: plan.baseline.drawCnt,
    at,
  };
}

function markAttemptState(state, attempt, phase, at) {
  attempt.phase = phase;
  attempt.updatedAt = at;
  state.updatedAt = at;
}

/**
 * 执行一次 AUTO_ONLY=benefit-box 单箱路径：计划 → 发前落盘（pending / in-flight）→ 唯一一次 draw
 * → 成功后唯一一次配对 gs.usr.lazySync 核验。任何失败/未知都不重试，状态留在终态阻断下次。
 * 返回脱敏摘要并附最终 syncValue（仅内存返回，不进日志/状态文件）。
 */
export async function runBenefitBoxOnlyClaim({
  ws,
  gsToken,
  syncValue,
  statePath = null,
  profileId = null,
  nowMs = Date.now(),
  config = undefined,
  log = (entry) => console.log(JSON.stringify(entry)),
} = {}) {
  const at = new Date(nowMs).toISOString();
  const plan = planBenefitBoxOnlyClaim(syncValue, { nowMs, config });
  const entry = baseEntry(plan);
  if (!plan.action) {
    writeBenefitBoxOnlyObservation(statePath, profileId, observationFor(plan, at), log);
    return finishEntry(entry, syncValue, log);
  }
  if (!statePath) {
    entry.phase = "state-blocked";
    entry.reasons = [...plan.reasons, "state-path-unavailable"];
    return finishEntry(entry, syncValue, log);
  }
  const loaded = readBenefitBoxOnlyState(statePath);
  if (!loaded.ok) {
    entry.phase = "state-blocked";
    entry.reasons = [...plan.reasons, loaded.error || "state-invalid"];
    return finishEntry(entry, syncValue, log);
  }
  const priorAttempts = loaded.exists ? loaded.state.attempts : [];
  const blocking = priorAttempts.find(
    (attempt) => attempt.phase !== BENEFIT_BOX_ONLY_PHASES.CONFIRMED,
  );
  if (blocking) {
    entry.phase = "state-blocked";
    entry.reasons = [...plan.reasons, "prior-unresolved-attempt"];
    entry.attemptPhase = blocking.phase;
    entry.attemptId = blocking.attemptId;
    return finishEntry(entry, syncValue, log);
  }
  // 队列预算预检：一次成功需要 draw + 配对 sync 两个名额（启动同步已先计入 queue 计数）。
  // activeQueue 存在时必须 max>0 且计数合法、剩余名额 >=2；max=0（不限量）也不得放行本门。
  // 名额不足时在发送前拒绝且不写 attempt（调整预算后还能重试）。
  const activeQueue = getActiveRequestQueue();
  if (activeQueue) {
    const snapshot = activeQueue.snapshot();
    const maxRequests = snapshot?.maxRequestsPerCycle;
    const sentCount = snapshot?.cycleSentCount;
    if (!Number.isSafeInteger(maxRequests) || maxRequests <= 0
      || !Number.isSafeInteger(sentCount) || sentCount < 0
      || sentCount + 2 > maxRequests) {
      entry.phase = "queue-budget-blocked";
      entry.reasons = [...plan.reasons, "request-queue-budget-insufficient"];
      return finishEntry(entry, syncValue, log);
    }
  }
  try {
    assertBenefitBoxOnlyDrawActions(plan.actions);
  } catch (err) {
    entry.phase = "plan-unsafe";
    entry.reasons = [...plan.reasons, ...(Array.isArray(err.reasons) ? err.reasons : ["plan-unsafe"])];
    return finishEntry(entry, syncValue, log);
  }

  const state = loaded.exists ? loaded.state : createEmptyBenefitBoxOnlyState(profileId);
  const attemptId = "benefit-box-" + nowMs + "-" + crypto.randomBytes(6).toString("hex");
  const attempt = {
    attemptId,
    phase: BENEFIT_BOX_ONLY_PHASES.PENDING,
    iface: BENEFIT_BOX_ONLY_IFACE,
    args: {},
    maxDraws: BENEFIT_BOX_ONLY_MAX_DRAWS_PER_RUN,
    baseline: {
      drawCnt: plan.baseline.drawCnt,
      availableCount: plan.baseline.availableCount,
      boxMax: plan.baseline.boxMax,
      boxCdSeconds: plan.baseline.boxCdSeconds,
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

  // 第一阶段：pending 先落盘。失败则一个 draw 都不发。
  try {
    atomicWriteJson(statePath, state);
  } catch {
    entry.phase = "state-write-failed";
    entry.reasons = [...plan.reasons, "pending-write-failed"];
    return finishEntry(entry, syncValue, log);
  }
  // 第二阶段：in-flight 再落盘（发前状态的最后一道记录）。失败同样不发。
  markAttemptState(state, attempt, BENEFIT_BOX_ONLY_PHASES.IN_FLIGHT, at);
  entry.attemptPhase = attempt.phase;
  try {
    atomicWriteJson(statePath, state);
  } catch {
    entry.phase = "state-write-failed";
    entry.reasons = [...plan.reasons, "inflight-write-failed"];
    return finishEntry(entry, syncValue, log);
  }

  entry.drawRequests = 1;
  let response;
  try {
    response = await requestSync(ws, gsToken, BENEFIT_BOX_ONLY_IFACE, {}, "benefitBoxOnlyDraw");
  } catch (err) {
    const summary = summarizeBenefitBoxOnlyError(err);
    const rejected = summary.category === "business-rejected";
    markAttemptState(
      state,
      attempt,
      rejected ? BENEFIT_BOX_ONLY_PHASES.REJECTED : BENEFIT_BOX_ONLY_PHASES.DELIVERY_UNKNOWN,
      at,
    );
    attempt.error = { category: summary.category, code: summary.code, stage: "draw" };
    let persisted = true;
    try { atomicWriteJson(statePath, state); } catch { persisted = false; }
    entry.phase = attempt.phase;
    entry.attemptPhase = attempt.phase;
    entry.reasons = [...plan.reasons, rejected ? "draw-rejected" : "draw-outcome-unknown"];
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
    const summary = summarizeBenefitBoxOnlyError(err);
    markAttemptState(state, attempt, BENEFIT_BOX_ONLY_PHASES.VERIFICATION_UNKNOWN, at);
    attempt.error = { category: summary.category, code: summary.code, stage: "paired-sync" };
    attempt.verification = {
      pairedIface: BENEFIT_BOX_ONLY_PAIRED_SYNC_IFACE,
      confirmed: false,
      drawCntAfter: null,
      availableCountAfter: null,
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

  const afterStatus = summarizeBenefitBoxStatus(refreshed, {
    nowMs,
    ...(config !== undefined ? { config } : {}),
  });
  const verification = evaluateBenefitBoxDrawVerification(plan.baseline, afterStatus);
  const { confirmed, drawCntAfter, availableCountAfter: availableAfter } = verification;
  attempt.verification = {
    pairedIface: BENEFIT_BOX_ONLY_PAIRED_SYNC_IFACE,
    confirmed,
    drawCntAfter,
    availableCountAfter: availableAfter,
  };
  markAttemptState(
    state,
    attempt,
    confirmed ? BENEFIT_BOX_ONLY_PHASES.CONFIRMED : BENEFIT_BOX_ONLY_PHASES.VERIFICATION_UNKNOWN,
    at,
  );
  let persisted = true;
  try { atomicWriteJson(statePath, state); } catch { persisted = false; }
  entry.phase = attempt.phase;
  entry.attemptPhase = attempt.phase;
  entry.pairedSyncRequests = 1;
  entry.availableAfter = availableAfter;
  entry.drawCntAfter = drawCntAfter;
  entry.confirmed = confirmed;
  entry.reasons = [...plan.reasons, ...(confirmed ? [] : ["ledger-not-confirmed"])];
  entry.statePersisted = persisted;
  return finishEntry(entry, refreshed, log);
}
