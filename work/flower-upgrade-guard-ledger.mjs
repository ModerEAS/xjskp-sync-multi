// 花朵升级安全闸门的日账本与两阶段 pending 落盘（2026-12-24）。
//
// 文件：runtime/system/flower-upgrade-guard/<profileId>.json
//   { version, profileId, dayKey, attemptsToday, goldSpentToday, pending, updatedAt }
// pending：{ flowerId, lvl, gldCost, eliteId, eliteCost, fingerprint, at, phase, attemptId, settledAt, error }
// 规则（upgrade-guard-plan.md §4.4）：
//   - 发起请求前先原子写 pending（含 attemptsToday+1、goldSpentToday+gldCost），再写 in-flight；
//   - 成功回包后 pending.phase=confirmed；业务拒绝=failed；异常/断线=unknown；
//   - 任何非 confirmed 的 pending 当天阻塞后续尝试（跨上海自然日才清零）；
//   - 读文件失败/字段非法一律 ok:false，由调用方拒绝（绝不当成空账本）。

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { flowerUpgradeGuardDayKey } from "./flower-upgrade-guard.mjs";

export const FLOWER_UPGRADE_GUARD_STATE_DIR_NAME = "flower-upgrade-guard";
export const FLOWER_UPGRADE_GUARD_STATE_VERSION = 1;
export const FLOWER_UPGRADE_GUARD_PHASES = Object.freeze({
  PENDING: "pending",
  IN_FLIGHT: "in-flight",
  CONFIRMED: "confirmed",
  FAILED: "failed",
  UNKNOWN: "unknown",
});
const PROFILE_ID_PATTERN = /^[A-Za-z0-9._-]+$/;
const DAY_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const VALID_PHASES = new Set(Object.values(FLOWER_UPGRADE_GUARD_PHASES));
const BLOCKING_PHASES = new Set([FLOWER_UPGRADE_GUARD_PHASES.PENDING, FLOWER_UPGRADE_GUARD_PHASES.IN_FLIGHT, FLOWER_UPGRADE_GUARD_PHASES.FAILED, FLOWER_UPGRADE_GUARD_PHASES.UNKNOWN]);

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isNonNegativeSafeInteger(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isPositiveSafeInteger(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

/** 独立状态文件：runtime/system/flower-upgrade-guard/<profileId>.json。 */
export function resolveFlowerUpgradeGuardStatePath({ statePath, settingsPath, profileId } = {}) {
  if (statePath) return path.resolve(String(statePath));
  if (!settingsPath) return null;
  const normalizedProfileId = String(profileId || "default").trim();
  if (!normalizedProfileId || !PROFILE_ID_PATTERN.test(normalizedProfileId)) {
    throw new TypeError("Invalid flower upgrade guard profile id");
  }
  const runtimeDir = path.dirname(path.dirname(path.resolve(String(settingsPath))));
  return path.join(
    runtimeDir,
    "system",
    FLOWER_UPGRADE_GUARD_STATE_DIR_NAME,
    normalizedProfileId + ".json",
  );
}

export function createEmptyFlowerUpgradeGuardLedger({ profileId = null, nowMs = Date.now() } = {}) {
  return {
    version: FLOWER_UPGRADE_GUARD_STATE_VERSION,
    profileId: profileId ? String(profileId) : null,
    dayKey: flowerUpgradeGuardDayKey(nowMs),
    attemptsToday: 0,
    goldSpentToday: 0,
    pending: null,
    updatedAt: null,
  };
}

function pendingIsValid(pending) {
  if (pending == null) return true;
  if (!isPlainObject(pending)) return false;
  if (!VALID_PHASES.has(pending.phase)) return false;
  if (!isPositiveSafeInteger(pending.flowerId)) return false;
  if (!isPositiveSafeInteger(pending.lvl)) return false;
  if (!isNonNegativeSafeInteger(pending.gldCost)) return false;
  if (!isPositiveSafeInteger(pending.eliteId)) return false;
  if (!isNonNegativeSafeInteger(pending.eliteCost)) return false;
  if (typeof pending.fingerprint !== "string") return false;
  if (typeof pending.at !== "string") return false;
  if (pending.settledAt != null && typeof pending.settledAt !== "string") return false;
  if (pending.error != null && typeof pending.error !== "string") return false;
  return true;
}

function invalid(exists, error) {
  return { ok: false, exists, state: null, error, rolledOver: false };
}

/** 读账本：不存在→空账本；损坏/字段非法→ok:false；跨日→清零后的空账本。 */
export function readFlowerUpgradeGuardLedger(statePath, { nowMs = Date.now(), profileId = null } = {}) {
  if (!statePath) return invalid(false, "state-path-unavailable");
  let text;
  let exists = false;
  try {
    exists = fs.existsSync(statePath);
    if (!exists) {
      return { ok: true, exists: false, state: createEmptyFlowerUpgradeGuardLedger({ profileId, nowMs }), error: null, rolledOver: false };
    }
    text = fs.readFileSync(statePath, "utf8");
  } catch {
    return invalid(true, "state-read-failed");
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return invalid(true, "state-json-invalid");
  }
  if (!isPlainObject(parsed)) return invalid(true, "state-shape-invalid");
  if (parsed.version !== FLOWER_UPGRADE_GUARD_STATE_VERSION) return invalid(true, "state-version-invalid");
  if (typeof parsed.dayKey !== "string" || !DAY_KEY_PATTERN.test(parsed.dayKey)) return invalid(true, "state-day-invalid");
  const today = flowerUpgradeGuardDayKey(nowMs);
  if (parsed.dayKey !== today) {
    return {
      ok: true,
      exists: true,
      state: createEmptyFlowerUpgradeGuardLedger({ profileId, nowMs }),
      error: null,
      rolledOver: true,
    };
  }
  if (!isNonNegativeSafeInteger(parsed.attemptsToday)) return invalid(true, "state-attempts-invalid");
  if (!isNonNegativeSafeInteger(parsed.goldSpentToday)) return invalid(true, "state-gold-invalid");
  if (!pendingIsValid(parsed.pending)) return invalid(true, "state-pending-invalid");
  return {
    ok: true,
    exists: true,
    state: {
      version: FLOWER_UPGRADE_GUARD_STATE_VERSION,
      profileId: parsed.profileId ?? (profileId ? String(profileId) : null),
      dayKey: parsed.dayKey,
      attemptsToday: parsed.attemptsToday,
      goldSpentToday: parsed.goldSpentToday,
      pending: parsed.pending ?? null,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : null,
    },
    error: null,
    rolledOver: false,
  };
}

// 原子写：先写临时文件并 fsync，再 rename。写失败直接抛出，由调用方阻止发送。
function atomicWriteJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporaryPath = filePath + "." + process.pid + "." + Date.now() + "." + crypto.randomBytes(6).toString("hex") + ".tmp";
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

export function writeFlowerUpgradeGuardLedger(statePath, state) {
  if (!statePath) return { ok: false, error: "state-path-unavailable" };
  try {
    atomicWriteJson(statePath, state);
    return { ok: true, error: null };
  } catch {
    return { ok: false, error: "state-write-failed" };
  }
}

/** 请求前两阶段落盘：pending → in-flight（每次尝试无论成败都先占额度）。 */
export function prepareFlowerUpgradeGuardAttempt({ statePath, state, decision, nowMs = Date.now(), attemptId = null } = {}) {
  if (!statePath || !state || !decision) return { ok: false, error: "attempt-input-invalid", state: null };
  if (typeof state.dayKey !== "string" || state.dayKey !== flowerUpgradeGuardDayKey(nowMs)) {
    return { ok: false, error: "state-day-mismatch", state: null };
  }
  if (!isNonNegativeSafeInteger(state.attemptsToday) || !isNonNegativeSafeInteger(state.goldSpentToday)) {
    return { ok: false, error: "state-invalid", state: null };
  }
  const at = new Date(nowMs).toISOString();
  const pending = {
    flowerId: decision.flowerId,
    lvl: decision.lvl,
    gldCost: decision.gldCost,
    eliteId: decision.eliteId,
    eliteCost: decision.eliteCost,
    fingerprint: decision.fingerprint,
    at,
    phase: FLOWER_UPGRADE_GUARD_PHASES.PENDING,
    attemptId: attemptId || ("flower-upgrade-" + nowMs),
    settledAt: null,
    error: null,
  };
  const pendingState = {
    ...state,
    version: FLOWER_UPGRADE_GUARD_STATE_VERSION,
    attemptsToday: state.attemptsToday + 1,
    goldSpentToday: state.goldSpentToday + decision.gldCost,
    pending,
    updatedAt: at,
  };
  const pendingWritten = writeFlowerUpgradeGuardLedger(statePath, pendingState);
  if (!pendingWritten.ok) return { ok: false, error: pendingWritten.error || "state-pending-write-failed", state: null };
  const inFlightState = {
    ...pendingState,
    pending: { ...pending, phase: FLOWER_UPGRADE_GUARD_PHASES.IN_FLIGHT },
    updatedAt: new Date(nowMs).toISOString(),
  };
  const inFlightWritten = writeFlowerUpgradeGuardLedger(statePath, inFlightState);
  if (!inFlightWritten.ok) return { ok: false, error: inFlightWritten.error || "state-inflight-write-failed", state: pendingState };
  return { ok: true, error: null, state: inFlightState, pending: inFlightState.pending };
}

/** 回包后结账：confirmed / failed / unknown；失败与未知同样保留 pending 阻塞当天重试。 */
export function settleFlowerUpgradeGuardAttempt({ statePath, state, outcome = "unknown", nowMs = Date.now(), error = null } = {}) {
  if (!statePath || !state || !state.pending) return { ok: false, error: "settle-input-invalid", state: null };
  let phase = FLOWER_UPGRADE_GUARD_PHASES.UNKNOWN;
  if (outcome === "confirmed") phase = FLOWER_UPGRADE_GUARD_PHASES.CONFIRMED;
  else if (outcome === "failed") phase = FLOWER_UPGRADE_GUARD_PHASES.FAILED;
  const settledAt = new Date(nowMs).toISOString();
  const nextState = {
    ...state,
    pending: {
      ...state.pending,
      phase,
      settledAt,
      error: error == null ? null : String(error).slice(0, 80),
    },
    updatedAt: settledAt,
  };
  const written = writeFlowerUpgradeGuardLedger(statePath, nextState);
  if (!written.ok) return { ok: false, error: written.error || "state-settle-write-failed", state: null };
  return { ok: true, error: null, state: nextState };
}

/** 是否仍被当天未确认的 pending 阻塞（已 confirmed 不算残留）。 */
export function hasBlockingFlowerUpgradeGuardPending(ledger) {
  return Boolean(ledger && ledger.pending && BLOCKING_PHASES.has(ledger.pending.phase));
}
