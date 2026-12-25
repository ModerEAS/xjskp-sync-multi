// AUTO_ONLY=sign-claim：每日签到单次隔离门（独立状态、默认关、仅 once 路径）。
//
// 目标：测试号实机扫描确认「今天尚未签到」后，仅允许发 1 次免费普通签到
//   gs.sign.sign { patchDay: null }（参数形状与 sign-state.mjs / automation-game-contract.mjs 一致）。
// 约束：
//   - 只复用 sign-scan.mjs 的白名单判定（内部复用 sign-state.summarizeSignStatus）；
//   - 绝不发 paid patchDay>0 补签、累计档 recvGradeRwd、sign_seven、渠道/祈愿或任何其它奖励；
//   - 已登记接口：gs.sign.sign 与成功后至多 1 次配对 gs.usr.lazySync；不调用旧 sign-line / sign-claim / runGardenCycle；
//   - 发前 pending → in-flight 两阶段落盘到独立 runtime/system/sign-claim-gate/<profileId>.json；
//   - 任何非 confirmed / 损坏 / 未解决状态阻断后续，绝不重发；
//   - 状态只写白名单计数/短码/阶段，不写原始回包、token、昵称或路径；
//   - 本模块没有模块级可变状态。
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import {
  isExperienceActionBlockedError,
  isExperienceGuardError,
} from "./automation-errors.mjs";
import { refreshLazySync } from "./automation-sync-refresh.mjs";
import { mergeGameSync } from "./garden-state.mjs";
import { requestSync } from "./game-protocol-gateway.mjs";
import { getActiveRequestQueue } from "./request-queue.mjs";
import { buildSignScanReport } from "./sign-scan.mjs";

export const SIGN_CLAIM_ONLY_AUTO_ONLY = "sign-claim";
export const SIGN_CLAIM_ONLY_IFACE = "gs.sign.sign";
export const SIGN_CLAIM_ONLY_ARGS = Object.freeze({ patchDay: null });
export const SIGN_CLAIM_ONLY_PAIRED_SYNC_IFACE = "gs.usr.lazySync";
export const SIGN_CLAIM_ONLY_ALLOWED_IFACES = Object.freeze([
  SIGN_CLAIM_ONLY_IFACE,
  SIGN_CLAIM_ONLY_PAIRED_SYNC_IFACE,
]);
export const SIGN_CLAIM_ONLY_PHASES = Object.freeze({
  PENDING: "pending",
  IN_FLIGHT: "in-flight",
  CONFIRMED: "confirmed",
  REJECTED: "rejected",
  DELIVERY_UNKNOWN: "delivery-unknown",
  VERIFICATION_UNKNOWN: "verification-unknown",
});
export const SIGN_CLAIM_ONLY_STATE_VERSION = 1;
const SIGN_CLAIM_ONLY_STATE_DIR_NAME = "sign-claim-gate";
const PROFILE_ID_PATTERN = /^[A-Za-z0-9._-]+$/;
const ATTEMPT_PHASES = new Set(Object.values(SIGN_CLAIM_ONLY_PHASES));
const PAIRED_SYNC_LABEL = "signOnlyPairedLazySync";

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function addReason(result, reason) {
  if (typeof reason === "string" && reason && !result.reasons.includes(reason)) {
    result.reasons.push(reason);
  }
}

function gateError(code, message, reasons) {
  const error = new Error(message);
  error.code = code;
  if (Array.isArray(reasons)) error.reasons = reasons;
  return error;
}

/** 独立状态文件：runtime/system/sign-claim-gate/<profileId>.json（与 scan 状态、status 文档、设置文件分开）。 */
export function resolveSignClaimOnlyStatePath({ statePath, settingsPath, profileId } = {}) {
  if (statePath) return path.resolve(String(statePath));
  if (!settingsPath) return null;
  const normalizedProfileId = String(profileId || "default").trim();
  if (!normalizedProfileId || !PROFILE_ID_PATTERN.test(normalizedProfileId)) {
    throw new TypeError("Invalid sign-claim-only profile id");
  }
  const runtimeDir = path.dirname(path.dirname(path.resolve(String(settingsPath))));
  return path.join(
    runtimeDir,
    "system",
    SIGN_CLAIM_ONLY_STATE_DIR_NAME,
    normalizedProfileId + ".json",
  );
}

export function createEmptySignClaimOnlyState(profileId = null) {
  return {
    version: SIGN_CLAIM_ONLY_STATE_VERSION,
    profileId: profileId ? String(profileId) : null,
    attempts: [],
    updatedAt: null,
  };
}

function isSignClaimOnlyAttempt(entry) {
  if (!isPlainObject(entry)) return false;
  if (typeof entry.attemptId !== "string" || !entry.attemptId) return false;
  if (!ATTEMPT_PHASES.has(entry.phase)) return false;
  if (entry.iface !== SIGN_CLAIM_ONLY_IFACE) return false;
  if (!isPlainObject(entry.args) || Object.keys(entry.args).length !== 1) return false;
  if (!Object.hasOwn(entry.args, "patchDay") || entry.args.patchDay !== null) return false;
  if (!isPlainObject(entry.baseline) || entry.baseline.signedToday !== false) return false;
  return true;
}

export function readSignClaimOnlyState(statePath) {
  let raw;
  try {
    raw = fs.readFileSync(statePath, "utf8");
  } catch (err) {
    if (err?.code === "ENOENT") {
      return { ok: true, exists: false, state: createEmptySignClaimOnlyState(null) };
    }
    return { ok: false, exists: false, state: null, error: "state-read-failed" };
  }
  let parsed;
  try { parsed = JSON.parse(raw); } catch { parsed = null; }
  if (!isPlainObject(parsed) || parsed.version !== SIGN_CLAIM_ONLY_STATE_VERSION
    || !Array.isArray(parsed.attempts) || !parsed.attempts.every(isSignClaimOnlyAttempt)) {
    return { ok: false, exists: true, state: null, error: "state-invalid" };
  }
  return { ok: true, exists: true, state: parsed };
}

function atomicWriteJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = filePath + ".tmp-" + process.pid + "-" + crypto.randomBytes(4).toString("hex");
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(value, null, 2) + "\n", "utf8");
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try { fs.rmSync(tmpPath, { force: true }); } catch {}
    throw err;
  }
}

function baselineFromReport(report) {
  return {
    signedToday: false,
    doneCount: report.doneCount,
    patchCount: report.patchCount,
    signDay: report.signDay,
    totalSignDays: report.totalSignDays,
    pendingActionCount: report.pendingActionCount,
    gradeThresholdCount: report.gradeThresholdCount,
    gradeClaimedCount: report.gradeClaimedCount,
    gradeUnclaimedCount: report.gradeUnclaimedCount,
    gradeClaimableCount: report.gradeClaimableCount,
  };
}

/** 纯函数：读取启动同步后的真实签到账本，只有「今日未签 + 配置可得 + 每日签到待办」才给出唯一免费签到动作。 */
export function planSignClaimOnly(syncValue, { nowMs = Date.now(), configPath = undefined } = {}) {
  const report = buildSignScanReport(syncValue, {
    nowMs,
    ...(configPath !== undefined ? { configPath } : {}),
  });
  const reasons = [...report.reasons];
  const known = report.syncValid === true && report.known === true && report.exists === true;
  const pendingKnown = typeof report.pendingActionCount === "number" && report.pendingActionCount >= 1;
  const eligible = known && report.configAvailable === true && report.signedToday === false
    && report.dailySignPending === true && pendingKnown;
  const addPlanReason = (reason) => { if (!reasons.includes(reason)) reasons.push(reason); };
  if (!known) addPlanReason("sign-ledger-unknown");
  if (report.signedToday === true) addPlanReason("already-signed-today");
  if (report.signedToday === null) addPlanReason("signed-today-unknown");
  if (report.signedToday === false && report.dailySignPending !== true) addPlanReason("daily-sign-not-pending");
  if (known && !pendingKnown) addPlanReason("pending-actions-unknown");
  if (!report.configAvailable) addPlanReason("config-unavailable");
  return {
    eligible,
    reasons,
    action: eligible ? {
      kind: "dailySign",
      iface: SIGN_CLAIM_ONLY_IFACE,
      args: { patchDay: null },
      reason: "not-signed-today",
    } : null,
    baseline: baselineFromReport(report),
    report,
  };
}

/** 动作白名单：恰好一个每日签到动作，iface/args 必须严格等价 gs.sign.sign { patchDay: null }。 */
export function assertSignClaimOnlyAction(action) {
  const reasons = [];
  if (!isPlainObject(action)) {
    reasons.push("action-not-object");
  } else {
    if (action.iface !== SIGN_CLAIM_ONLY_IFACE) reasons.push("iface-not-allowed");
    if (action.kind !== "dailySign") reasons.push("kind-not-allowed");
    if (!isPlainObject(action.args)) {
      reasons.push("args-not-object");
    } else {
      const keys = Object.keys(action.args);
      if (keys.length !== 1 || !Object.hasOwn(action.args, "patchDay")
        || action.args.patchDay !== null) {
        reasons.push("args-not-free-daily-sign");
      }
    }
  }
  if (reasons.length) {
    throw gateError("SIGN_CLAIM_ONLY_ACTION_UNSAFE", "Unsafe sign-claim-only action", reasons);
  }
  return true;
}

export function assertSignClaimOnlyActions(actions) {
  if (!Array.isArray(actions) || actions.length !== 1) {
    throw gateError(
      "SIGN_CLAIM_ONLY_ACTION_UNSAFE",
      "Unsafe sign-claim-only action list",
      ["action-count-not-one"],
    );
  }
  assertSignClaimOnlyAction(actions[0]);
  return true;
}

export function isSafeSignClaimOnlyQueueSnapshot(snapshot) {
  if (!isPlainObject(snapshot)) return false;
  const max = snapshot.maxRequestsPerCycle;
  const min = snapshot.minIntervalMs;
  const sent = snapshot.cycleSentCount;
  if (!Number.isSafeInteger(max) || max < 5 || max > 8) return false;
  if (!Number.isSafeInteger(min) || min < 3000) return false;
  if (!Number.isSafeInteger(sent) || sent < 0) return false;
  return sent + 2 <= max;
}

function summarizeSignClaimOnlyError(err) {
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

/** 验证：只认 after 账本中 signedToday===true（且基线为 false）；缺失保持未知，不默认已签。 */
export function evaluateSignClaimOnlyVerification(baseline, afterSyncValue, { nowMs = Date.now(), configPath = undefined } = {}) {
  const after = buildSignScanReport(afterSyncValue, {
    nowMs,
    ...(configPath !== undefined ? { configPath } : {}),
  });
  const confirmed = baseline?.signedToday === false && after.known === true
    && after.exists === true && after.signedToday === true;
  const progressed = (baseline?.doneCount != null && after.doneCount != null
      && after.doneCount > baseline.doneCount)
    || (baseline?.signDay != null && after.signDay != null && after.signDay > baseline.signDay)
    || (baseline?.totalSignDays != null && after.totalSignDays != null
      && after.totalSignDays > baseline.totalSignDays);
  return {
    confirmed,
    progressed,
    afterKnown: after.known,
    signedTodayAfter: after.signedToday,
    dailySignPendingAfter: after.dailySignPending,
    signDayAfter: after.signDay,
    doneCountAfter: after.doneCount,
    totalSignDaysAfter: after.totalSignDays,
    patchCountAfter: after.patchCount,
    gradeClaimedCountAfter: after.gradeClaimedCount,
    gradeClaimableCountAfter: after.gradeClaimableCount,
    gradeThresholdCountAfter: after.gradeThresholdCount,
  };
}

function baseResult(plan) {
  const r = plan.report;
  return {
    step: "signClaimOnlyResult",
    autoOnly: SIGN_CLAIM_ONLY_AUTO_ONLY,
    scanOnly: false,
    claimOnly: true,
    phase: "blocked",
    reasons: [...plan.reasons],
    iface: null,
    args: null,
    requestAttempted: false,
    claimRequests: 0,
    pairedSyncRequests: 0,
    attemptPhase: null,
    confirmed: false,
    statePersisted: null,
    errorCategory: null,
    beforeKnown: r.known,
    beforeExists: r.exists,
    beforeSignedToday: r.signedToday,
    beforeSignDay: r.signDay,
    beforeDoneCount: r.doneCount,
    beforePatchCount: r.patchCount,
    beforeTotalSignDays: r.totalSignDays,
    beforeDailySignPending: r.dailySignPending,
    beforePendingActionCount: r.pendingActionCount,
    beforeGradeThresholdCount: r.gradeThresholdCount,
    beforeGradeClaimedCount: r.gradeClaimedCount,
    beforeGradeUnclaimedCount: r.gradeUnclaimedCount,
    beforeGradeClaimableCount: r.gradeClaimableCount,
    beforeConfigAvailable: r.configAvailable,
    afterKnown: null,
    afterSignedToday: null,
    afterSignDay: null,
    afterDoneCount: null,
    afterTotalSignDays: null,
    afterDailySignPending: null,
    afterGradeClaimedCount: null,
    afterGradeClaimableCount: null,
    afterGradeThresholdCount: null,
  };
}

function applyAfterResult(result, verification) {
  result.afterKnown = verification.afterKnown;
  result.afterSignedToday = verification.signedTodayAfter;
  result.afterSignDay = verification.signDayAfter;
  result.afterDoneCount = verification.doneCountAfter;
  result.afterTotalSignDays = verification.totalSignDaysAfter;
  result.afterDailySignPending = verification.dailySignPendingAfter;
  result.afterGradeClaimedCount = verification.gradeClaimedCountAfter;
  result.afterGradeClaimableCount = verification.gradeClaimableCountAfter;
  result.afterGradeThresholdCount = verification.gradeThresholdCountAfter;
}

function persistState(statePath, state, result) {
  let persisted = true;
  try { atomicWriteJson(statePath, state); } catch { persisted = false; }
  result.statePersisted = persisted;
  return persisted;
}

/** 隔离领取入口：严格门控 + 独立两阶段状态 + 仅一次普通签到与至多一次配对 sync。 */
export async function runSignClaimOnly({
  ws,
  gsToken,
  syncValue,
  statePath = null,
  settingsPath = null,
  profileId = null,
  nowMs = Date.now(),
  configPath = undefined,
  log = (entry) => console.log(JSON.stringify(entry)),
} = {}) {
  const plan = planSignClaimOnly(syncValue, {
    nowMs,
    ...(configPath !== undefined ? { configPath } : {}),
  });
  const result = baseResult(plan);
  const finish = () => { log(result); return result; };
  let resolvedStatePath = null;
  try {
    resolvedStatePath = resolveSignClaimOnlyStatePath({ statePath, settingsPath, profileId });
  } catch {
    result.phase = "state-blocked";
    addReason(result, "invalid-profile-id");
    return finish();
  }
  let loaded = { ok: true, exists: false, state: createEmptySignClaimOnlyState(profileId) };
  if (resolvedStatePath) {
    loaded = readSignClaimOnlyState(resolvedStatePath);
    if (!loaded.ok) {
      result.phase = "state-blocked";
      addReason(result, loaded.error || "state-invalid");
      return finish();
    }
    const blocking = loaded.exists
      ? loaded.state.attempts.find((attempt) => attempt.phase !== SIGN_CLAIM_ONLY_PHASES.CONFIRMED)
      : null;
    if (blocking) {
      result.phase = "state-blocked";
      result.attemptPhase = blocking.phase;
      addReason(result, "prior-unresolved-attempt");
      return finish();
    }
  }
  if (!plan.eligible) {
    result.phase = plan.report.known === true && plan.report.exists === true
      && plan.report.signedToday === true ? "skipped" : "blocked";
    return finish();
  }
  if (!resolvedStatePath) {
    result.phase = "state-blocked";
    addReason(result, "state-path-unavailable");
    return finish();
  }
  const activeQueue = getActiveRequestQueue();
  if (activeQueue && !isSafeSignClaimOnlyQueueSnapshot(activeQueue.snapshot())) {
    result.phase = "queue-budget-blocked";
    addReason(result, "request-queue-budget-insufficient");
    return finish();
  }
  try {
    assertSignClaimOnlyActions([plan.action]);
  } catch (err) {
    result.phase = "plan-unsafe";
    for (const reason of Array.isArray(err.reasons) ? err.reasons : ["plan-unsafe"]) {
      addReason(result, reason);
    }
    return finish();
  }
  result.iface = plan.action.iface;
  result.args = { patchDay: null };
  const state = loaded.exists ? loaded.state : createEmptySignClaimOnlyState(profileId);
  const at = new Date(nowMs).toISOString();
  const attempt = {
    attemptId: "sign-claim-" + nowMs + "-" + crypto.randomBytes(6).toString("hex"),
    phase: SIGN_CLAIM_ONLY_PHASES.PENDING,
    iface: SIGN_CLAIM_ONLY_IFACE,
    args: { patchDay: null },
    baseline: { ...plan.baseline },
    verification: null,
    createdAt: at,
    updatedAt: at,
  };
  state.attempts.push(attempt);
  state.updatedAt = at;
  result.attemptPhase = attempt.phase;
  if (!persistState(resolvedStatePath, state, result)) {
    result.phase = "state-write-failed";
    addReason(result, "pending-write-failed");
    return finish();
  }
  attempt.phase = SIGN_CLAIM_ONLY_PHASES.IN_FLIGHT;
  attempt.updatedAt = at;
  state.updatedAt = at;
  result.attemptPhase = attempt.phase;
  if (!persistState(resolvedStatePath, state, result)) {
    result.phase = "state-write-failed";
    addReason(result, "inflight-write-failed");
    return finish();
  }
  result.requestAttempted = true;
  result.claimRequests = 1;
  let response;
  try {
    response = await requestSync(ws, gsToken, SIGN_CLAIM_ONLY_IFACE,
      { patchDay: null }, "signOnlyClaim");
  } catch (err) {
    const summary = summarizeSignClaimOnlyError(err);
    const guardBlocked = summary.category === "experience-guard-blocked";
    const rejected = summary.category === "business-rejected" || guardBlocked;
    const nextPhase = rejected
      ? SIGN_CLAIM_ONLY_PHASES.REJECTED
      : SIGN_CLAIM_ONLY_PHASES.DELIVERY_UNKNOWN;
    attempt.phase = nextPhase;
    attempt.updatedAt = at;
    attempt.error = { category: summary.category, code: summary.code, stage: "claim" };
    state.updatedAt = at;
    persistState(resolvedStatePath, state, result);
    result.phase = nextPhase;
    result.attemptPhase = nextPhase;
    result.errorCategory = summary.category;
    addReason(result, guardBlocked ? "claim-blocked-by-experience-guard"
      : rejected ? "claim-rejected" : "claim-outcome-unknown");
    return finish();
  }
  const merged = isPlainObject(response?.value) ? mergeGameSync(syncValue, response.value) : syncValue;
  let verification = evaluateSignClaimOnlyVerification(plan.baseline, merged, {
    nowMs,
    ...(configPath !== undefined ? { configPath } : {}),
  });
  applyAfterResult(result, verification);
  let evaluationSync = merged;
  if (!verification.confirmed) {
    result.pairedSyncRequests = 1;
    let refreshed;
    try {
      refreshed = await refreshLazySync(ws, gsToken, merged, PAIRED_SYNC_LABEL, { log: false });
    } catch (err) {
      const summary = summarizeSignClaimOnlyError(err);
      attempt.phase = SIGN_CLAIM_ONLY_PHASES.VERIFICATION_UNKNOWN;
      attempt.updatedAt = at;
      attempt.error = { category: summary.category, code: summary.code, stage: "paired-sync" };
      attempt.verification = {
        pairedIface: SIGN_CLAIM_ONLY_PAIRED_SYNC_IFACE,
        confirmed: false,
        afterKnown: verification.afterKnown,
        signedTodayAfter: verification.signedTodayAfter,
        signDayAfter: verification.signDayAfter,
        doneCountAfter: verification.doneCountAfter,
      };
      state.updatedAt = at;
      persistState(resolvedStatePath, state, result);
      result.phase = SIGN_CLAIM_ONLY_PHASES.VERIFICATION_UNKNOWN;
      result.attemptPhase = attempt.phase;
      result.errorCategory = summary.category;
      addReason(result, "paired-sync-failed");
      return finish();
    }
    evaluationSync = refreshed;
    verification = evaluateSignClaimOnlyVerification(plan.baseline, evaluationSync, {
      nowMs,
      ...(configPath !== undefined ? { configPath } : {}),
    });
    applyAfterResult(result, verification);
  }
  const confirmed = verification.confirmed === true;
  attempt.phase = confirmed
    ? SIGN_CLAIM_ONLY_PHASES.CONFIRMED
    : SIGN_CLAIM_ONLY_PHASES.VERIFICATION_UNKNOWN;
  attempt.updatedAt = at;
  attempt.verification = {
    pairedIface: result.pairedSyncRequests ? SIGN_CLAIM_ONLY_PAIRED_SYNC_IFACE : null,
    confirmed,
    progressed: verification.progressed,
    afterKnown: verification.afterKnown,
    signedTodayAfter: verification.signedTodayAfter,
    signDayAfter: verification.signDayAfter,
    doneCountAfter: verification.doneCountAfter,
    totalSignDaysAfter: verification.totalSignDaysAfter,
  };
  state.updatedAt = at;
  persistState(resolvedStatePath, state, result);
  result.phase = attempt.phase;
  result.attemptPhase = attempt.phase;
  result.confirmed = confirmed;
  addReason(result, confirmed ? "claim-confirmed" : "verification-unknown");
  return finish();
}
