// 培育成果自动领取（gs.cultivate.recv）的本地状态与常量（数据层，无请求逻辑）。
//
// 事实依据（详见 docs/specs/2026-12-21-new-flower-reward-auto/plan.md）：
//   - 客户端 PCultivateRewardPanel._tap_btn_get → ICultivate.recv → gs.cultivate.recv {flowerId}；
//   - 服务端账本 cultivateTot.cultivateMap[flowerId].status：0 未培育 / 1 已成熟待领成果 / 2 已领成果；
//   - 本模块只发 recv，不调培育开种接口（cultivate.cultivate；不自动种新花）、不买材料；
//   - 默认开启（用户明确要求自动补领），仅 env AUTO_CULTIVATION_RECV=0 可关；未新增账号设置键；
//   - 已实机验证（REAL_MACHINE_VERIFIED=true，2026-12-21 测试号受控 once：成熟待领花领成果成功，次轮零重复）。
//
// 文件位置：默认 runtime/system/cultivation-recv-rewards/<profileId>.json
// （与 cultivation-share-rewards / level-up-share-rewards 同构）。

import fs from "node:fs";
import path from "node:path";

export const CULTIVATION_RECV_IFACE = "gs.cultivate.recv";
export const CULTIVATION_RECV_ENV_KEY = "AUTO_CULTIVATION_RECV";
export const CULTIVATION_RECV_STATE_VERSION = 1;
/** 单轮最多 1 次（每轮只挑一朵已成熟待领的花发一次 recv）。 */
export const CULTIVATION_RECV_MAX_PER_ROUND = 1;
/** 失败/结果未知后的冷却：30 分钟内不再发任何培育领取请求。 */
export const CULTIVATION_RECV_FAILURE_COOLDOWN_MS = 30 * 60 * 1000;
/** 用户明确要求「自动补领已有的」，属纯到达型领取：默认开启，env AUTO_CULTIVATION_RECV=0 时关闭。 */
export const CULTIVATION_RECV_DEFAULT_ENABLED = true;
/** 2026-12-21：已用测试号受控 once 验证（status1→2、同轮合并真实回包后 share7 成功、次轮零请求）。 */
export const CULTIVATION_RECV_REAL_MACHINE_VERIFIED = true;
export const CULTIVATION_RECV_MAX_KEPT_ATTEMPTS = 300;
const PROFILE_ID_PATTERN = /^[A-Za-z0-9._-]+$/;

/** 状态文件路径：优先显式 statePath，其次由 PROFILE_SETTINGS_PATH 推导 runtime/system/cultivation-recv-rewards。 */
export function resolveCultivationRecvStatePath({ statePath, settingsPath, profileId } = {}) {
  if (statePath) return path.resolve(String(statePath));
  if (!settingsPath) return null;
  const normalizedProfileId = String(profileId || "default").trim();
  if (!normalizedProfileId || !PROFILE_ID_PATTERN.test(normalizedProfileId)) {
    throw new TypeError("Invalid cultivation recv reward profile id");
  }
  const runtimeDir = path.dirname(path.dirname(path.resolve(String(settingsPath))));
  return path.join(runtimeDir, "system", "cultivation-recv-rewards", `${normalizedProfileId}.json`);
}

export function createEmptyCultivationRecvState(profileId = null) {
  return {
    version: CULTIVATION_RECV_STATE_VERSION,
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

function normalizeAttempt(entry) {
  if (!entry || typeof entry !== "object") return null;
  const flowerId = finiteFlowerId(entry.flowerId);
  if (flowerId == null) return null;
  return {
    flowerId,
    at: typeof entry.at === "string" && entry.at ? entry.at : null,
    claimed: entry.claimed === true,
    error: typeof entry.error === "string" && entry.error ? entry.error.slice(0, 300) : null,
  };
}

function normalizePending(entry) {
  if (!entry || typeof entry !== "object") return null;
  const flowerId = finiteFlowerId(entry.flowerId);
  if (flowerId == null) return null;
  return { flowerId, at: typeof entry.at === "string" && entry.at ? entry.at : null };
}

export function normalizeCultivationRecvState(raw, { profileId = null } = {}) {
  const base = createEmptyCultivationRecvState(profileId ?? raw?.profileId ?? null);
  if (!raw || typeof raw !== "object") return base;
  const attempts = Array.isArray(raw.attempts)
    ? raw.attempts.map(normalizeAttempt).filter(Boolean).slice(-CULTIVATION_RECV_MAX_KEPT_ATTEMPTS)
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

/** 读取状态文件；不存在返回空状态；内容损坏返回 corrupted=true 与空状态（调用方应告警，但按零尝试处理）。 */
export function loadCultivationRecvState({ fileSystem = fs, statePath, profileId = null } = {}) {
  const empty = createEmptyCultivationRecvState(profileId);
  if (!statePath) return { state: empty, corrupted: false, exists: false };
  let text;
  try {
    text = fileSystem.readFileSync(statePath, "utf8");
  } catch (error) {
    if (error && error.code === "ENOENT") return { state: empty, corrupted: false, exists: false };
    return { state: empty, corrupted: true, exists: false };
  }
  try {
    const parsed = JSON.parse(text);
    return { state: normalizeCultivationRecvState(parsed, { profileId: profileId ?? parsed?.profileId ?? null }), corrupted: false, exists: true };
  } catch {
    return { state: empty, corrupted: true, exists: true };
  }
}

/** 原子写状态文件（tmp + rename）；返回是否成功。 */
export function saveCultivationRecvState({ fileSystem = fs, statePath, state } = {}) {
  if (!statePath) return false;
  const normalized = normalizeCultivationRecvState(state);
  try {
    fileSystem.mkdirSync(path.dirname(statePath), { recursive: true });
    const tempPath = `${statePath}.tmp-${process.pid}`;
    fileSystem.writeFileSync(tempPath, `${JSON.stringify(normalized, null, 2)}\n`, "utf8");
    fileSystem.renameSync(tempPath, statePath);
    return true;
  } catch {
    return false;
  }
}

export function trySaveCultivationRecvState({ fileSystem = fs, statePath, state, warn = () => {} } = {}) {
  const ok = saveCultivationRecvState({ fileSystem, statePath, state });
  if (!ok) warn({ step: "cultivationRecvStateSaveFailed", statePath: statePath || null });
  return ok;
}
