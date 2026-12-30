// 持续结构化业务拒绝的第一层熔断（只基于已收到的响应，不发探测请求）。
// 语义是“同轮 >=3 个模块、同一业务码签名累计 >=5 次”；不把业务拒绝冒称会话过期。
// 状态一旦打开即跨进程保持：不因心跳成功、进程重启、任务健康或时长自动清除。
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const REPEATED_BUSINESS_REJECTION_BREAKER_VERSION = 1;
export const REPEATED_BUSINESS_REJECTION_MIN_MODULES = 3;
export const REPEATED_BUSINESS_REJECTION_MIN_COUNT = 5;
export const REPEATED_BUSINESS_REJECTION_HEARTBEAT_MAX_AGE_MS = 120000;
export const REPEATED_BUSINESS_REJECTION_REASON = "repeated-business-rejected";
export const REPEATED_BUSINESS_REJECTION_CIRCUIT_OPEN_REASON = "repeated-business-rejection-circuit-open";
export const REPEATED_BUSINESS_REJECTION_BLOCKED_MESSAGE = "业务请求已暂停：收到跨多个模块的重复结构化业务拒绝。";
const DEFAULT_ELIGIBLE_CODES = Object.freeze([5000]);
const PROFILE_ID_PATTERN = /^[A-Za-z0-9._-]+$/;

export class RepeatedBusinessRejectionCircuitOpenError extends Error {
  constructor(iface = null) {
    super(REPEATED_BUSINESS_REJECTION_BLOCKED_MESSAGE);
    this.name = "RepeatedBusinessRejectionCircuitOpenError";
    this.reason = REPEATED_BUSINESS_REJECTION_CIRCUIT_OPEN_REASON;
    this.category = "business-rejection-circuit-open";
    this.circuitOpen = true;
    this.iface = iface || null;
  }
}

export function isRepeatedBusinessRejectionCircuitOpenError(value) {
  return value instanceof RepeatedBusinessRejectionCircuitOpenError
    || (value?.reason === REPEATED_BUSINESS_REJECTION_CIRCUIT_OPEN_REASON && value?.circuitOpen === true);
}

export function isRepeatedBusinessRejectionBreakerEnabled(env = process.env) {
  const raw = env?.AUTO_BUSINESS_REJECTION_BREAKER;
  if (typeof raw !== "string") return false;
  const value = raw.trim().toLowerCase();
  return value === "1" || value === "true";
}

function normalizedCode(error, eligibleCodes) {
  try {
    const classification = error?.automationClassification?.category;
    if (classification != null && classification !== "business-rejected") return null;
    if (error?.category === "experience-guard" || error?.reason === "experience-guard" || error?.reason === "experience-action-blocked") return null;
    const payload = error?.errMsg;
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
    const rawCode = payload.code;
    const isNumeric = (typeof rawCode === "number" && Number.isFinite(rawCode))
      || (typeof rawCode === "string" && /^\d+$/.test(rawCode));
    if (!isNumeric) return null;
    const code = Number(rawCode);
    return eligibleCodes.includes(code) ? code : null;
  } catch {
    return null;
  }
}

/** 只从结构化 errMsg.code 生成不可逆短签；不接触/保存 message、args、token 或 ID。 */
export function getRepeatedBusinessRejectionSignature(error, { eligibleCodes = DEFAULT_ELIGIBLE_CODES } = {}) {
  const code = normalizedCode(error, eligibleCodes);
  if (code == null) return null;
  return crypto.createHash("sha256")
    .update("structured-business-rejection:v1:" + String(code), "utf8")
    .digest("hex")
    .slice(0, 12);
}

/** 只返回分类事实和时长，不含心跳消息或账号数据。 */
export function evaluateHeartbeatCorroboration(timeAuthority, nowMs, { invalidSinceMs = null } = {}) {
  const safe = {
    status: "unknown",
    trusted: false,
    missingServerTime: false,
    corroborated: false,
    sampleAgeMs: null,
    sampleMaxAgeMs: null,
    invalidForMs: null,
  };
  if (!timeAuthority || typeof timeAuthority !== "object" || !Number.isFinite(nowMs)) return safe;
  const sample = timeAuthority.lastAcceptedSample && typeof timeAuthority.lastAcceptedSample === "object"
    ? timeAuthority.lastAcceptedSample
    : null;
  const attempt = timeAuthority.lastAttempt && typeof timeAuthority.lastAttempt === "object"
    ? timeAuthority.lastAttempt
    : null;
  const maxAgeMs = Number.isFinite(timeAuthority.sampleMaxAgeMs) && timeAuthority.sampleMaxAgeMs >= 0
    ? timeAuthority.sampleMaxAgeMs
    : REPEATED_BUSINESS_REJECTION_HEARTBEAT_MAX_AGE_MS;
  const validatedAtMs = Number.isFinite(sample?.lastValidatedAtMs)
    ? sample.lastValidatedAtMs
    : (Number.isFinite(sample?.acceptedAtMs) ? sample.acceptedAtMs : null);
  const sampleAgeMs = sample && validatedAtMs != null ? nowMs - validatedAtMs : null;
  const expired = sampleAgeMs != null && sampleAgeMs >= maxAgeMs;
  const trusted = Boolean(sample && Number.isFinite(sampleAgeMs) && sampleAgeMs >= 0 && !expired);
  const decision = typeof attempt?.decision === "string" ? attempt.decision : "";
  const missingServerTime = decision === "missing-server-time"
    || (decision === "" && attempt?.serverMs == null && attempt?.reason === "missing-server-time");
  let inferredInvalidSinceMs = null;
  if (expired && validatedAtMs != null) inferredInvalidSinceMs = validatedAtMs + maxAgeMs;
  else if (missingServerTime) inferredInvalidSinceMs = Number.isFinite(attempt?.responseAtMs) ? attempt.responseAtMs : nowMs;
  else if (!trusted && Number.isFinite(attempt?.responseAtMs)) inferredInvalidSinceMs = attempt.responseAtMs;
  const since = Number.isFinite(invalidSinceMs) ? invalidSinceMs : inferredInvalidSinceMs;
  const invalidForMs = since != null && Number.isFinite(since) ? Math.max(0, nowMs - since) : null;
  let status;
  if (expired) status = "sample-expired";
  else if (missingServerTime) status = "missing-server-time";
  else if (trusted) status = "trusted";
  else if (sample) status = "untrusted";
  else status = "no-trusted-sample";
  const corroborated = status === "sample-expired"
    || (status !== "trusted" && invalidForMs != null && invalidForMs >= maxAgeMs);
  return { status, trusted, missingServerTime, corroborated, sampleAgeMs, sampleMaxAgeMs: maxAgeMs, invalidForMs };
}

export function resolveRepeatedBusinessRejectionBreakerStatePath({ statePath, settingsPath, profileId } = {}) {
  if (statePath) return path.resolve(String(statePath));
  if (!settingsPath) return null;
  const normalizedProfileId = String(profileId || "default").trim();
  if (!normalizedProfileId || !PROFILE_ID_PATTERN.test(normalizedProfileId)) return null;
  const runtimeDir = path.dirname(path.dirname(path.resolve(String(settingsPath))));
  const profileKey = crypto.createHash("sha256").update(normalizedProfileId, "utf8").digest("hex").slice(0, 24);
  return path.join(runtimeDir, "system", "business-rejection-breakers", profileKey + ".json");
}

function cloneHeartbeat(value) {
  if (!value || typeof value !== "object") return null;
  return {
    status: typeof value.status === "string" ? value.status : "unknown",
    trusted: value.trusted === true,
    missingServerTime: value.missingServerTime === true,
    corroborated: value.corroborated === true,
    sampleAgeMs: Number.isFinite(value.sampleAgeMs) ? value.sampleAgeMs : null,
    sampleMaxAgeMs: Number.isFinite(value.sampleMaxAgeMs) ? value.sampleMaxAgeMs : null,
    invalidForMs: Number.isFinite(value.invalidForMs) ? value.invalidForMs : null,
  };
}

function copyOpenState(state) {
  if (!state) return null;
  return {
    status: "open",
    reason: state.reason,
    openedAtMs: state.openedAtMs ?? null,
    openedCycle: state.openedCycle ?? null,
    signature: state.signature ?? null,
    count: state.count ?? 0,
    moduleCount: Array.isArray(state.modules) ? state.modules.length : 0,
    modules: Array.isArray(state.modules) ? [...state.modules] : [],
    heartbeat: cloneHeartbeat(state.heartbeat),
    persisted: state.persisted === true,
    persistenceFailed: state.persistenceFailed === true,
  };
}

function failedClosed(reason) {
  return {
    status: "open", reason, openedAtMs: null, openedCycle: null, signature: null,
    count: 0, modules: [], heartbeat: null, persisted: false, persistenceFailed: false,
  };
}

function parseOpenState(text) {
  let parsed;
  try { parsed = JSON.parse(text); } catch { return null; }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  if (parsed.version !== REPEATED_BUSINESS_REJECTION_BREAKER_VERSION || parsed.status !== "open") return null;
  if (parsed.reason !== REPEATED_BUSINESS_REJECTION_REASON) return null;
  if (!Number.isFinite(parsed.openedAtMs) || !Number.isFinite(parsed.openedCycle)) return null;
  if (typeof parsed.signature !== "string" || !/^[0-9a-f]{12}$/.test(parsed.signature)) return null;
  if (!Number.isInteger(parsed.count) || parsed.count < REPEATED_BUSINESS_REJECTION_MIN_COUNT) return null;
  if (!Array.isArray(parsed.modules) || parsed.modules.length < REPEATED_BUSINESS_REJECTION_MIN_MODULES) return null;
  if (parsed.modules.some((name) => typeof name !== "string" || !name)) return null;
  return {
    status: "open", reason: parsed.reason, openedAtMs: parsed.openedAtMs, openedCycle: parsed.openedCycle,
    signature: parsed.signature, count: parsed.count, modules: [...parsed.modules],
    heartbeat: cloneHeartbeat(parsed.heartbeat), persisted: true, persistenceFailed: false,
  };
}

function readOpenState(statePath, fileSystem) {
  if (!statePath) return null;
  let text;
  try { text = fileSystem.readFileSync(statePath, "utf8"); }
  catch (error) {
    if (error?.code === "ENOENT") return null;
    return failedClosed("guard-state-unreadable");
  }
  return parseOpenState(text) || failedClosed("guard-state-invalid");
}

function writeOpenState(statePath, value, fileSystem) {
  if (!statePath) return false;
  let temporaryPath = null;
  try {
    fileSystem.mkdirSync(path.dirname(statePath), { recursive: true });
    temporaryPath = statePath + "." + process.pid + "." + crypto.randomBytes(6).toString("hex") + ".tmp";
    fileSystem.writeFileSync(temporaryPath, JSON.stringify(value, null, 2) + "\n", "utf8");
    fileSystem.renameSync(temporaryPath, statePath);
    temporaryPath = null;
    return true;
  } catch {
    return false;
  } finally {
    if (temporaryPath) {
      try { fileSystem.rmSync(temporaryPath, { force: true }); } catch {}
    }
  }
}

export function resetRepeatedBusinessRejectionBreaker({ statePath, fileSystem = fs } = {}) {
  if (!statePath) return { ok: false, changed: false, reason: "state-path-unavailable" };
  try {
    fileSystem.unlinkSync(path.resolve(String(statePath)));
    return { ok: true, changed: true };
  } catch (error) {
    if (error?.code === "ENOENT") return { ok: true, changed: false };
    return { ok: false, changed: false, reason: "manual-reset-failed" };
  }
}

export function createRepeatedBusinessRejectionBreaker({
  enabled = false,
  statePath = null,
  now = Date.now,
  fileSystem = fs,
  eligibleCodes = DEFAULT_ELIGIBLE_CODES,
} = {}) {
  const resolvedStatePath = statePath ? path.resolve(String(statePath)) : null;
  const allowedCodes = [...eligibleCodes];
  let openState = resolvedStatePath ? readOpenState(resolvedStatePath, fileSystem) : null;
  if (enabled && !resolvedStatePath) openState = failedClosed("guard-state-path-unavailable");
  let round = null;

  function resetRound(cycle) {
    round = { cycle, totalCount: 0, modules: new Set(), signatures: new Map(), heartbeatInvalidSinceMs: null };
  }

  function snapshot() {
    if (openState) return { ...copyOpenState(openState), enabled: enabled === true };
    const modules = round ? [...round.modules].sort() : [];
    return {
      status: "closed", enabled: enabled === true, reason: null, count: round?.totalCount || 0,
      moduleCount: modules.length, modules,
      openedAtMs: null, openedCycle: null, signature: null, heartbeat: null,
      persisted: false, persistenceFailed: false,
    };
  }

  function beginCycle(cycle) {
    if (!openState && (!round || round.cycle !== cycle)) resetRound(cycle);
    return snapshot();
  }

  function observeBusinessRejection({ cycle, module, error, timeAuthority = null, nowMs = now() } = {}) {
    if (openState) return { counted: false, opened: false, alreadyOpen: true, snapshot: snapshot() };
    if (!enabled) return { counted: false, opened: false, disabled: true };
    if (!round || round.cycle !== cycle) resetRound(cycle);
    const signature = getRepeatedBusinessRejectionSignature(error, { eligibleCodes: allowedCodes });
    if (!signature || typeof module !== "string" || !module.trim()) {
      return { counted: false, opened: false, snapshot: snapshot() };
    }
    const existing = round.signatures.get(signature) || { count: 0, modules: new Set() };
    existing.count += 1;
    existing.modules.add(module.trim());
    round.signatures.set(signature, existing);
    round.totalCount += 1;
    for (const name of existing.modules) round.modules.add(name);

    const heartbeat = evaluateHeartbeatCorroboration(timeAuthority, nowMs, { invalidSinceMs: round.heartbeatInvalidSinceMs });
    if (heartbeat.status === "trusted") round.heartbeatInvalidSinceMs = null;
    else if (round.heartbeatInvalidSinceMs == null && heartbeat.invalidForMs != null) round.heartbeatInvalidSinceMs = nowMs - heartbeat.invalidForMs;

    if (existing.count < REPEATED_BUSINESS_REJECTION_MIN_COUNT || existing.modules.size < REPEATED_BUSINESS_REJECTION_MIN_MODULES) {
      return { counted: true, opened: false, signature, count: existing.count, moduleCount: existing.modules.size, snapshot: snapshot() };
    }
    const modules = [...existing.modules].sort();
    const persistedState = {
      version: REPEATED_BUSINESS_REJECTION_BREAKER_VERSION,
      status: "open",
      reason: REPEATED_BUSINESS_REJECTION_REASON,
      openedAtMs: nowMs,
      openedCycle: cycle,
      signature,
      count: existing.count,
      modules,
      heartbeat,
    };
    const persisted = writeOpenState(resolvedStatePath, persistedState, fileSystem);
    openState = { ...persistedState, persisted, persistenceFailed: !persisted };
    return { counted: true, opened: true, signature, count: existing.count, moduleCount: modules.length, snapshot: snapshot() };
  }

  function assertCanSend(iface = null) {
    if (!openState) return;
    throw new RepeatedBusinessRejectionCircuitOpenError(iface);
  }

  return { isOpen: () => Boolean(openState), snapshot, beginCycle, observeBusinessRejection, assertCanSend };
}
