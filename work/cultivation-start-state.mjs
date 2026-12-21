// 订单驱动新花培育（gs.cultivate.cultivate）的本地状态与常量（数据层，无请求逻辑）。
//
// 事实依据（详见 docs/specs/2026-12-21-order-driven-cultivation/plan.md）：
//   - 客户端 ICultivate.cultivate → request2("gs.cultivate.cultivate", {flowerId: this.d.flowerId})；
//     G.GS.cultivateIface.IArg_cultivate = {flowerId:0}；
//   - 服务端账本 cultivateTot.cultivateMap[flowerId].status：0 未培育（可开种）/ 1 已开种（培育中，culTime 到期后可 recv）/ 2 已领取成果；
//   - 本模块只发开种请求；不发 recv / 不购买材料 / 不加速；
//   - **默认关闭**（未实机验证）：只有 env AUTO_ORDER_CULTIVATION 显式为 1/true/on/yes 才开启；
//     不新增账号设置键（运行中控制台不识别新键，且不能为它重启）；
//   - 状态文件默认 runtime/system/cultivation-starts/<profileId>.json。

import fs from "node:fs";
import path from "node:path";

export const CULTIVATION_START_IFACE = "gs.cultivate.cultivate";
export const CULTIVATION_START_ENV_KEY = "AUTO_ORDER_CULTIVATION";
export const CULTIVATION_START_STATE_VERSION = 1;
/** 单轮最多 1 次（每轮最多开种 1 朵）。 */
export const CULTIVATION_START_MAX_PER_ROUND = 1;
/** 滚动 24 小时内最多 3 次开种请求（失败也计入；重启不清零）。 */
export const CULTIVATION_START_MAX_PER_DAY = 3;
/** 失败/结果未知后的冷却：30 分钟内不再发任何开种请求。 */
export const CULTIVATION_START_FAILURE_COOLDOWN_MS = 30 * 60 * 1000;
/** 未实机验证的新功能默认关闭（AGENTS §18.2）。 */
export const CULTIVATION_START_DEFAULT_ENABLED = false;
export const CULTIVATION_START_REAL_MACHINE_VERIFIED = false;
export const CULTIVATION_START_MAX_KEPT_ATTEMPTS = 300;
/** 刚开种的花在预计成熟时间后再等 2 分钟，才允许现有 recv 模块尝试领取（防抢跑后每花永久跳过）。 */
export const CULTIVATION_START_MATURITY_SAFETY_MARGIN_MS = 2 * 60 * 1000;
export const CULTIVATION_START_DAY_WINDOW_MS = 24 * 60 * 60 * 1000;
const PROFILE_ID_PATTERN = /^[A-Za-z0-9._-]+$/;

/** 状态文件路径：优先显式 statePath，其次由 PROFILE_SETTINGS_PATH 推导 runtime/system/cultivation-starts。 */
export function resolveCultivationStartStatePath({ statePath, settingsPath, profileId } = {}) {
  if (statePath) return path.resolve(String(statePath));
  if (!settingsPath) return null;
  const normalizedProfileId = String(profileId || "default").trim();
  if (!normalizedProfileId || !PROFILE_ID_PATTERN.test(normalizedProfileId)) {
    throw new TypeError("Invalid cultivation start profile id");
  }
  const runtimeDir = path.dirname(path.dirname(path.resolve(String(settingsPath))));
  return path.join(runtimeDir, "system", "cultivation-starts", `${normalizedProfileId}.json`);
}

export function createEmptyCultivationStartState(profileId = null) {
  return {
    version: CULTIVATION_START_STATE_VERSION,
    profileId: profileId ? String(profileId) : null,
    // 两阶段落盘：发请求前写入 pending；请求结束后清空。非 null = 上次请求结果未知。
    pending: null,
    attempts: [],
    cooldownUntil: null,
    updatedAt: null,
  };
}

function finiteFlowerId(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function finiteMs(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function normalizeAttempt(entry) {
  if (!entry || typeof entry !== "object") return null;
  const flowerId = finiteFlowerId(entry.flowerId);
  if (flowerId == null) return null;
  return {
    flowerId,
    at: typeof entry.at === "string" && entry.at ? entry.at : null,
    atMs: finiteMs(entry.atMs),
    accepted: entry.accepted === true ? true : entry.accepted === false ? false : null,
    error: typeof entry.error === "string" && entry.error ? entry.error.slice(0, 300) : null,
    matureAtMs: finiteMs(entry.matureAtMs),
  };
}

function normalizePending(entry) {
  if (!entry || typeof entry !== "object") return null;
  const flowerId = finiteFlowerId(entry.flowerId);
  if (flowerId == null) return null;
  return {
    flowerId,
    at: typeof entry.at === "string" && entry.at ? entry.at : null,
    atMs: finiteMs(entry.atMs),
    matureAtMs: finiteMs(entry.matureAtMs),
  };
}

export function normalizeCultivationStartState(raw, { profileId = null } = {}) {
  const base = createEmptyCultivationStartState(profileId ?? raw?.profileId ?? null);
  if (!raw || typeof raw !== "object") return base;
  const attempts = Array.isArray(raw.attempts)
    ? raw.attempts.map(normalizeAttempt).filter(Boolean).slice(-CULTIVATION_START_MAX_KEPT_ATTEMPTS)
    : [];
  const cooldownNumber = Number(raw.cooldownUntil);
  return {
    ...base,
    pending: normalizePending(raw.pending),
    attempts,
    cooldownUntil: Number.isFinite(cooldownNumber) && cooldownNumber > 0 ? cooldownNumber : null,
    updatedAt: typeof raw.updatedAt === "string" && raw.updatedAt ? raw.updatedAt : null,
  };
}

/** 读取状态文件；不存在返回空状态；内容损坏返回 corrupted=true 与空状态（调用方应告警）。 */
export function loadCultivationStartState({ fileSystem = fs, statePath, profileId = null } = {}) {
  const empty = createEmptyCultivationStartState(profileId);
  if (!statePath) return { state: empty, corrupted: false, exists: false };
  let text;
  try {
    text = fileSystem.readFileSync(statePath, "utf8");
  } catch (err) {
    if (err?.code === "ENOENT") return { state: empty, corrupted: false, exists: false };
    return { state: empty, corrupted: true, exists: false };
  }
  try {
    return { state: normalizeCultivationStartState(JSON.parse(text), { profileId }), corrupted: false, exists: true };
  } catch {
    return { state: empty, corrupted: true, exists: true };
  }
}

export function saveCultivationStartState({ fileSystem = fs, statePath, state } = {}) {
  if (!statePath) return false;
  try {
    fileSystem.mkdirSync(path.dirname(statePath), { recursive: true });
    fileSystem.writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`, "utf8");
    return true;
  } catch {
    return false;
  }
}

export function trySaveCultivationStartState({ fileSystem = fs, statePath, state, warn = () => {} } = {}) {
  const ok = saveCultivationStartState({ fileSystem, statePath, state });
  if (!ok) warn({ step: "cultivationStartStateSaveFailed", statePath: statePath || null });
  return ok;
}

/** 滚动 24 小时窗口内的尝试（atMs 缺失的旧记录不计入，fail-closed 只影响限流不会误放行）。 */
export function countCultivationStartAttemptsInWindow(state, { nowMs = Date.now(), windowMs = CULTIVATION_START_DAY_WINDOW_MS } = {}) {
  const current = normalizeCultivationStartState(state, { profileId: state?.profileId ?? null });
  return current.attempts.filter((entry) => (
    typeof entry.atMs === "number" && entry.atMs > nowMs - windowMs && entry.atMs <= nowMs
  )).length;
}

/** 把本地已开种记录转成现有 recv 模块的「不得早于」时间表（flowerId → ms）。 */
export function buildCultivationStartRecvNotBefore(state, { nowMs = Date.now() } = {}) {
  const current = normalizeCultivationStartState(state, { profileId: state?.profileId ?? null });
  const out = {};
  for (const entry of current.attempts) {
    if (typeof entry.matureAtMs !== "number") continue;
    if (entry.matureAtMs <= nowMs) continue;
    out[entry.flowerId] = entry.matureAtMs;
  }
  if (current.pending && typeof current.pending.matureAtMs === "number" && current.pending.matureAtMs > nowMs) {
    out[current.pending.flowerId] = current.pending.matureAtMs;
  }
  return out;
}

/** 阶段一（请求前落盘）：登记 pending，保证崩溃后不再重发。 */
export function beginCultivationStartAttempt(state, { flowerId, at = new Date().toISOString(), atMs = Date.now(), matureAtMs = null } = {}) {
  const current = normalizeCultivationStartState(state, { profileId: state?.profileId ?? null });
  const id = finiteFlowerId(flowerId);
  if (id == null) throw new TypeError("flowerId must be a positive integer");
  return {
    ...current,
    pending: { flowerId: id, at, atMs: finiteMs(atMs), matureAtMs: finiteMs(matureAtMs) },
    updatedAt: at,
  };
}

/** 阶段二：请求结束后把 pending 转成不可再尝试的 attempts；只有失败/结果未知才设冷却。 */
export function finishCultivationStartAttempt(state, {
  flowerId, at = new Date().toISOString(), atMs = Date.now(), accepted = null, error = null,
  cooldownMs = CULTIVATION_START_FAILURE_COOLDOWN_MS,
} = {}) {
  const current = normalizeCultivationStartState(state, { profileId: state?.profileId ?? null });
  const pending = current.pending;
  const id = finiteFlowerId(flowerId ?? pending?.flowerId);
  if (id == null) throw new TypeError("flowerId must be a positive integer");
  const attempt = {
    flowerId: id,
    at: typeof at === "string" && at ? at : pending?.at ?? null,
    atMs: finiteMs(atMs) ?? pending?.atMs ?? null,
    accepted: accepted === true ? true : accepted === false ? false : null,
    error: typeof error === "string" && error ? error.slice(0, 300) : null,
    matureAtMs: pending?.matureAtMs ?? null,
  };
  const attempts = [...current.attempts, attempt].slice(-CULTIVATION_START_MAX_KEPT_ATTEMPTS);
  const cooldownUntil = accepted === true
    ? null
    : (finiteMs(atMs) ?? pending?.atMs ?? Date.now()) + Math.max(0, Number(cooldownMs) || 0);
  return { ...current, pending: null, attempts, cooldownUntil, updatedAt: attempt.at ?? current.updatedAt };
}

/** 崩溃恢复：pending 说明上次可能已把请求发出去 → 记为已尝试（结果未知）并进入冷却，永不重发。 */
export function recoverCultivationStartPending(state, {
  at = new Date().toISOString(), atMs = Date.now(), cooldownMs = CULTIVATION_START_FAILURE_COOLDOWN_MS,
} = {}) {
  const current = normalizeCultivationStartState(state, { profileId: state?.profileId ?? null });
  const pending = current.pending;
  if (!pending) return { state: current, recovered: null };
  const attempt = {
    flowerId: pending.flowerId,
    at: pending.at ?? at,
    atMs: pending.atMs ?? finiteMs(atMs) ?? null,
    accepted: null,
    error: "pending-recovered",
    matureAtMs: pending.matureAtMs ?? null,
  };
  const attempts = [...current.attempts, attempt].slice(-CULTIVATION_START_MAX_KEPT_ATTEMPTS);
  const base = finiteMs(atMs) ?? pending.atMs ?? Date.now();
  const next = {
    ...current,
    pending: null,
    attempts,
    cooldownUntil: base + Math.max(0, Number(cooldownMs) || 0),
    updatedAt: at,
  };
  return { state: next, recovered: { flowerId: pending.flowerId, at: pending.at, atMs: pending.atMs } };
}

/** 读持久化状态并生成 recv 守卫表（读不到/损坏 → 空表，保持既有 recv 行为不变）。 */
export function loadCultivationStartRecvNotBefore({
  fileSystem = fs, statePath, settingsPath, profileId = null, nowMs = Date.now(),
} = {}) {
  try {
    const resolved = resolveCultivationStartStatePath({ statePath, settingsPath, profileId });
    const { state } = loadCultivationStartState({ fileSystem, statePath: resolved, profileId });
    return buildCultivationStartRecvNotBefore(state, { nowMs });
  } catch {
    return {};
  }
}

export function summarizeCultivationStartState(state, { nowMs = Date.now() } = {}) {
  const current = normalizeCultivationStartState(state, { profileId: state?.profileId ?? null });
  const attemptedFlowerIds = [...new Set(current.attempts.map((a) => a.flowerId))];
  const cooldownUntil = current.cooldownUntil;
  const cooldownActive = typeof cooldownUntil === "number" && cooldownUntil > nowMs;
  let lastAttempt = null;
  for (let i = current.attempts.length - 1; i >= 0; i -= 1) { lastAttempt = current.attempts[i]; break; }
  let lastError = null;
  for (let i = current.attempts.length - 1; i >= 0; i -= 1) {
    if (current.attempts[i].error) { lastError = current.attempts[i].error; break; }
  }
  return {
    attemptedFlowerIds,
    attemptsTotal: current.attempts.length,
    attemptsInWindow: countCultivationStartAttemptsInWindow(current, { nowMs }),
    cooldownUntil: cooldownActive ? cooldownUntil : null,
    cooldownActive,
    pending: current.pending,
    lastAttempt,
    lastError,
    updatedAt: current.updatedAt,
  };
}
