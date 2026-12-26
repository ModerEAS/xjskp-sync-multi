// AUTO_ONLY=achievement-claim：成就严格免费 12 组任务的受控单次领取门（默认关，仅 once）。
// 依据：2026-12-26 实机 achievement-scan known=true；首轮4项已 confirmed 后新达标110001（组11）。
// c_task_ach 实解17组各1项：g4购买/g10视频/g14-16元宝为排除组，其余12组为严格免费白名单。
// excluded [40001,100001,140001,150001,160001] 永不入；只用登录回包 syncValue + 成就扫描纯报告，绝不多发 sync。
// 每独立 once 最多 1 个白名单 id、1 次 gs.taskAch.recv {id}；发前持久 pending→in-flight；
// 只有回包新账本 taskTot.ach.recvMap[group] 明确从 before 增 1 才 confirmed；其余一律占位阻断。
// 独立账本 runtime/system/achievement-claim-gate/<profileId>.claims.json；不改 settings/旧 state。
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import {
  buildAchievementScanReport,
  loadAchievementScanConfig,
} from "./achievement-scan.mjs";

export const ACHIEVEMENT_CLAIM_AUTO_ONLY = "achievement-claim";
export const ACHIEVEMENT_CLAIM_IFACE = "gs.taskAch.recv";
export const ACHIEVEMENT_CLAIM_STATE_VERSION = 1;
export const ACHIEVEMENT_CLAIM_STATE_FILE_SUFFIX = ".claims.json";
export const ACHIEVEMENT_CLAIM_STATE_DIR_NAME = "achievement-claim-gate";
// 仅这 12 个严格免费组任务；排除组（购买g4/视频g10/使用元宝g14,15,16）对应
// [40001,100001,140001,150001,160001] 永不入白名单。
export const ACHIEVEMENT_CLAIM_WHITELIST = Object.freeze([10001, 20001, 30001, 50001, 60001, 70001, 80001, 90001, 110001, 120001, 130001, 170001]);
export const ACHIEVEMENT_CLAIM_PHASES = Object.freeze({
  PENDING: "pending",
  IN_FLIGHT: "in-flight",
  CONFIRMED: "confirmed",
  REJECTED: "rejected",
  DELIVERY_UNKNOWN: "delivery-unknown",
});
const PHASE_VALUES = new Set(Object.values(ACHIEVEMENT_CLAIM_PHASES));
const PROFILE_ID_PATTERN = /^[A-Za-z0-9._-]+$/;

function isPlainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
function isNonNegativeInteger(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
function nowIso(nowMs) { return new Date(nowMs).toISOString(); }
function addReason(decision, reason) { if (!decision.reasons.includes(reason)) decision.reasons.push(reason); }

/** 独立状态文件：runtime/system/achievement-claim-gate/<profileId>.claims.json。 */
export function resolveAchievementClaimStatePath({ statePath, settingsPath, profileId } = {}) {
  if (statePath) return path.resolve(String(statePath));
  if (!settingsPath) return null;
  const normalizedProfileId = String(profileId || "default").trim();
  if (!normalizedProfileId || !PROFILE_ID_PATTERN.test(normalizedProfileId)) {
    throw new TypeError("Invalid achievement claim profile id");
  }
  const runtimeDir = path.dirname(path.dirname(path.resolve(String(settingsPath))));
  return path.join(runtimeDir, "system", ACHIEVEMENT_CLAIM_STATE_DIR_NAME, normalizedProfileId + ACHIEVEMENT_CLAIM_STATE_FILE_SUFFIX);
}

export function createEmptyAchievementClaimState(profileId = null) {
  return { version: ACHIEVEMENT_CLAIM_STATE_VERSION, profileId: profileId ? String(profileId) : null, claims: [], updatedAt: null };
}

function isClaimRecord(entry) {
  if (!isPlainObject(entry)) return false;
  if (typeof entry.attemptId !== "string" || !entry.attemptId) return false;
  if (!Number.isSafeInteger(entry.taskId) || !ACHIEVEMENT_CLAIM_WHITELIST.includes(entry.taskId)) return false;
  if (!PHASE_VALUES.has(entry.phase)) return false;
  if (entry.args != null && !isPlainObject(entry.args)) return false;
  if (isPlainObject(entry.args) && entry.args.id != null && entry.args.id !== entry.taskId) return false;
  if (entry.beforeRecvCount != null && !isNonNegativeInteger(entry.beforeRecvCount)) return false;
  return true;
}

/** 读取状态：不存在→ok exists=false；损坏/version 不符/记录不合法→ok=false（零请求）。 */
export function readAchievementClaimState(statePath) {
  if (!statePath) return { ok: false, exists: false, state: null, error: "state-path-unavailable" };
  let text;
  try { text = fs.readFileSync(statePath, "utf8"); }
  catch (err) {
    if (err?.code === "ENOENT") return { ok: true, exists: false, state: null, error: null };
    return { ok: false, exists: false, state: null, error: "state-read-failed" };
  }
  let parsed;
  try { parsed = JSON.parse(text); } catch { return { ok: false, exists: true, state: null, error: "state-json-invalid" }; }
  if (!isPlainObject(parsed) || parsed.version !== ACHIEVEMENT_CLAIM_STATE_VERSION) {
    return { ok: false, exists: true, state: null, error: "state-version-invalid" };
  }
  if (!Array.isArray(parsed.claims) || !parsed.claims.every(isClaimRecord)) {
    return { ok: false, exists: true, state: null, error: "state-invalid" };
  }
  if (parsed.profileId != null && typeof parsed.profileId !== "string") {
    return { ok: false, exists: true, state: null, error: "state-invalid" };
  }
  return { ok: true, exists: true, state: { version: ACHIEVEMENT_CLAIM_STATE_VERSION, profileId: parsed.profileId ?? null, claims: parsed.claims, updatedAt: parsed.updatedAt ?? null }, error: null };
}

function atomicWriteJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporaryPath = filePath + "." + process.pid + "." + Date.now() + "." + crypto.randomBytes(6).toString("hex") + ".tmp";
  let fd = null;
  try {
    fd = fs.openSync(temporaryPath, "w");
    fs.writeFileSync(fd, JSON.stringify(value, null, 2) + "\n", "utf8");
    try { fs.fsyncSync(fd); } catch {}
    fs.closeSync(fd); fd = null;
    fs.renameSync(temporaryPath, filePath);
  } finally {
    if (fd != null) { try { fs.closeSync(fd); } catch {} }
    try { fs.rmSync(temporaryPath, { force: true }); } catch {}
  }
}

function writeAchievementClaimState(statePath, nextState) {
  if (!statePath) return { ok: false, error: "state-path-unavailable" };
  try { atomicWriteJson(statePath, nextState); return { ok: true, error: null }; }
  catch { return { ok: false, error: "state-write-failed" }; }
}

function recvCountFromSync(syncValue, group) {
  const map = syncValue?.taskTot?.ach?.recvMap;
  if (!isPlainObject(map)) return null;
  if (!Object.hasOwn(map, group)) return 0;
  return isNonNegativeInteger(map[group]) ? map[group] : null;
}

/** 纯判定：复用 achievement-scan 的严格已知报告，白名单交集升序取第一个。 */
export function planAchievementClaim(syncValue, config = null) {
  const report = buildAchievementScanReport(syncValue, config);
  const decision = {
    action: "none", phase: "preflight-blocked", reasons: [...report.reasons], whitelistCount: ACHIEVEMENT_CLAIM_WHITELIST.length,
    scanKnown: report.known === true, eligibleTaskIds: [], eligibleCount: 0, selectedTaskId: null, selectedGroup: null, beforeRecvCount: null,
  };
  if (!report.known) return decision;
  if (!config || !Array.isArray(config.tasks) || !ACHIEVEMENT_CLAIM_WHITELIST.every((id) => config.tasks.some((task) => task.id === id))) {
    addReason(decision, "whitelist-config-missing");
    return decision;
  }
  const intersected = (Array.isArray(report.eligibleTaskIds) ? report.eligibleTaskIds : [])
    .filter((id) => ACHIEVEMENT_CLAIM_WHITELIST.includes(id)).sort((a, b) => a - b);
  // 纵深防御：白名单各组仅 1 层，本门再次显式要求该组 recvMap 计数为 0；>0 已领绝不选。
  const eligible = [];
  for (const id of intersected) {
    const count = recvCountFromSync(syncValue, Math.floor(id / 10000));
    if (count === null) { decision.phase = "preflight-blocked"; addReason(decision, "achievement-claim-before-invalid"); return decision; }
    if (count === 0) eligible.push(id);
  }
  decision.eligibleTaskIds = eligible;
  decision.eligibleCount = eligible.length;
  if (eligible.length === 0) {
    decision.phase = "no-eligible";
    if (intersected.length > 0) addReason(decision, "whitelist-already-claimed");
    return decision;
  }
  const selected = eligible[0];
  const beforeRecvCount = recvCountFromSync(syncValue, Math.floor(selected / 10000));
  if (beforeRecvCount !== 0) { decision.phase = "preflight-blocked"; addReason(decision, "achievement-claim-before-invalid"); return decision; }
  decision.action = "recv";
  decision.phase = "eligible";
  decision.selectedTaskId = selected;
  decision.selectedGroup = Math.floor(selected / 10000);
  decision.beforeRecvCount = beforeRecvCount;
  return decision;
}

/** 只信回包新账本：taskTot.ach.recvMap[group] 必须从 before 恰好 +1。 */
export function summarizeAchievementClaimResponse(response, taskId, beforeRecvCount) {
  const summary = { rejected: false, recvMapKnown: false, afterRecvCount: null, confirmed: false };
  if (isPlainObject(response) && response.errMsg) { summary.rejected = true; return summary; }
  const value = isPlainObject(response) && Object.hasOwn(response, "value") ? response.value : response;
  let map = null;
  if (isPlainObject(value?.taskTot?.ach?.recvMap)) map = value.taskTot.ach.recvMap;
  else if (isPlainObject(response?.taskTot?.ach?.recvMap)) map = response.taskTot.ach.recvMap;
  if (!map) return summary;
  summary.recvMapKnown = true;
  const group = Math.floor(taskId / 10000);
  const after = map[group];
  if (isNonNegativeInteger(after)) summary.afterRecvCount = after;
  summary.confirmed = summary.afterRecvCount !== null && isNonNegativeInteger(beforeRecvCount)
    && summary.afterRecvCount === beforeRecvCount + 1;
  return summary;
}

function baseLogEntry(decision) {
  return {
    step: "achievementClaimOnly", autoOnly: ACHIEVEMENT_CLAIM_AUTO_ONLY,
    whitelistCount: decision.whitelistCount, scanKnown: decision.scanKnown === true,
    reasons: [...decision.reasons], eligibleCount: decision.eligibleCount, eligibleTaskIds: [...decision.eligibleTaskIds],
    selectedTaskId: decision.selectedTaskId, requestAttempted: false,
  };
}

/** 一次受控领取：纯判定→读独立账本→pending→in-flight→恰1次 recv→只信回包新账本结算。 */
export async function runAchievementClaimOnly({
  syncValue, request, statePath = null, profileId = null, nowMs = Date.now(), config = undefined,
  log = (entry) => console.log(JSON.stringify(entry)),
} = {}) {
  const at = nowIso(nowMs);
  const resolvedConfig = config === undefined ? loadAchievementScanConfig() : config;
  const decision = planAchievementClaim(syncValue, resolvedConfig);
  const base = baseLogEntry(decision);
  if (decision.action !== "recv") { const entry = { ...base, phase: decision.phase, attemptPhase: null }; log(entry); return entry; }
  if (!statePath) { const entry = { ...base, phase: "state-blocked", reasons: [...decision.reasons, "state-path-unavailable"], attemptPhase: null }; log(entry); return entry; }
  const loaded = readAchievementClaimState(statePath);
  if (!loaded.ok) { const entry = { ...base, phase: "state-blocked", reasons: [...decision.reasons, loaded.error || "state-invalid"], attemptPhase: null }; log(entry); return entry; }
  const priorClaims = loaded.exists ? loaded.state.claims : [];
  const blocking = priorClaims.find((claim) => claim.phase !== ACHIEVEMENT_CLAIM_PHASES.CONFIRMED);
  if (blocking) { const entry = { ...base, phase: "state-blocked", reasons: [...decision.reasons, "claim-residue-blocking"], attemptPhase: null }; log(entry); return entry; }
  const confirmedIds = new Set(priorClaims.filter((claim) => claim.phase === ACHIEVEMENT_CLAIM_PHASES.CONFIRMED).map((claim) => claim.taskId));
  const remaining = decision.eligibleTaskIds.filter((id) => !confirmedIds.has(id));
  if (remaining.length === 0) { const entry = { ...base, phase: "no-eligible", reasons: [...decision.reasons, "all-eligible-confirmed"], attemptPhase: null }; log(entry); return entry; }
  const selected = remaining[0];
  const group = Math.floor(selected / 10000);
  const beforeRecvCount = recvCountFromSync(syncValue, group);
  if (beforeRecvCount === null) { const entry = { ...base, phase: "preflight-blocked", reasons: [...decision.reasons, "achievement-claim-before-invalid"], attemptPhase: null }; log(entry); return entry; }
  const attemptId = crypto.randomUUID();
  const record = { attemptId, taskId: selected, group, beforeRecvCount, phase: ACHIEVEMENT_CLAIM_PHASES.PENDING, args: { id: selected }, at };
  const stateBase = loaded.exists ? loaded.state : createEmptyAchievementClaimState(profileId);
  const withRecord = { ...stateBase, profileId: stateBase.profileId ?? (profileId ? String(profileId) : null), claims: [...priorClaims, record], updatedAt: at };
  const pendingWrite = writeAchievementClaimState(statePath, withRecord);
  if (!pendingWrite.ok) { const entry = { ...base, phase: "state-blocked", reasons: [...decision.reasons, pendingWrite.error], attemptPhase: null }; log(entry); return entry; }
  const inFlight = { ...withRecord, claims: [...priorClaims, { ...record, phase: ACHIEVEMENT_CLAIM_PHASES.IN_FLIGHT }] };
  const inFlightWrite = writeAchievementClaimState(statePath, inFlight);
  if (!inFlightWrite.ok) { const entry = { ...base, phase: "state-blocked", reasons: [...decision.reasons, inFlightWrite.error], attemptPhase: ACHIEVEMENT_CLAIM_PHASES.PENDING }; log(entry); return entry; }
  let phase = ACHIEVEMENT_CLAIM_PHASES.DELIVERY_UNKNOWN;
  let errorKind = null;
  let evidence = { rejected: false, recvMapKnown: false, afterRecvCount: null, confirmed: false };
  try {
    const rsp = await request(ACHIEVEMENT_CLAIM_IFACE, { id: selected }, ACHIEVEMENT_CLAIM_IFACE);
    if (isPlainObject(rsp) && rsp.errMsg) { phase = ACHIEVEMENT_CLAIM_PHASES.REJECTED; errorKind = "business-rejected"; }
    else {
      evidence = summarizeAchievementClaimResponse(rsp, selected, beforeRecvCount);
      if (evidence.rejected) { phase = ACHIEVEMENT_CLAIM_PHASES.REJECTED; errorKind = "business-rejected"; }
      else if (evidence.confirmed) { phase = ACHIEVEMENT_CLAIM_PHASES.CONFIRMED; errorKind = null; }
      else { phase = ACHIEVEMENT_CLAIM_PHASES.DELIVERY_UNKNOWN; errorKind = "confirmation-inconclusive"; }
    }
  } catch (err) {
    if (err?.errMsg) { phase = ACHIEVEMENT_CLAIM_PHASES.REJECTED; errorKind = "business-rejected"; }
    else { phase = ACHIEVEMENT_CLAIM_PHASES.DELIVERY_UNKNOWN; errorKind = "request-error"; }
  }
  const settledRecord = { ...record, phase, settledAt: nowIso(nowMs), error: errorKind, afterRecvCount: evidence.afterRecvCount };
  const settledState = { ...withRecord, claims: [...priorClaims, settledRecord], updatedAt: nowIso(nowMs) };
  const settledWrite = writeAchievementClaimState(statePath, settledState);
  const entry = { ...base, selectedTaskId: selected, selectedGroup: group, beforeRecvCount, phase, attemptPhase: phase, requestAttempted: true, iface: ACHIEVEMENT_CLAIM_IFACE, args: { id: selected }, attemptId, ledgerSettled: settledWrite.ok, errorKind, evidence };
  log(entry);
  return entry;
}
