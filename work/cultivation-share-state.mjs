// 培育成功分享奖励（c_share[7]）的**本地状态与常量**（数据层，无请求逻辑）。
//
// 事实依据（详见 docs/specs/2026-12-21-cultivation-share/plan.md）：
//   - 分享 7 = 客户端 PCultivateRewardDlg（培育成功弹窗）的分享/看视频按钮；
//   - 说明：2026-12-21 实机验证通过后默认开启，只有账号设置显式 false 才不发请求。
//   - 每朵花一次，服务端账本 = cultivateTot.cultivateMap[flowerId].isRecvShareRwd；
//   - 奖励 = c_flower[flowerId].shareRwd（精华×1 + 元宝×5 + 金币×1000）。
//
// 文件位置：默认 runtime/system/cultivation-share-rewards/<profileId>.json
// （与 level-up-share-rewards / flower-art-first-share-rewards 同构）。

import fs from "node:fs";
import path from "node:path";

export const CULTIVATION_SHARE_IFACE = "gs.usr.share";
export const CULTIVATION_SHARE_ID = 7;
export const CULTIVATION_SHARE_SETTING_KEY = "claimCultivationShareReward";
export const CULTIVATION_SHARE_STATE_VERSION = 1;
/** 本地每日上限：服务端 c_share[7].limit=999 按天重置，但 999 等于不设防；本地上限只防连续重试/异常。 */
export const CULTIVATION_SHARE_DAILY_LIMIT = 3;
/** 单轮最多 1 次（每轮只挑一朵可领的花发一次分享）。 */
export const CULTIVATION_SHARE_MAX_PER_ROUND = 1;
/** 失败/结果未知后的冷却：30 分钟内不再发任何培育分享请求。 */
export const CULTIVATION_SHARE_FAILURE_COOLDOWN_MS = 30 * 60 * 1000;
/** 2026-12-21 实机验证通过后默认开启（同其他分享奖励）；只有账号设置显式 false 才关闭。 */
export const CULTIVATION_SHARE_DEFAULT_ENABLED = true;
/** 2026-12-21 测试号实机验证通过：默认开一轮成功领到 23001 的分享奖励，第二次无重复请求。 */
export const CULTIVATION_SHARE_REAL_MACHINE_VERIFIED = true;
export const CULTIVATION_SHARE_MAX_KEPT_ATTEMPTS = 300;
const PROFILE_ID_PATTERN = /^[A-Za-z0-9._-]+$/;

/** 本地日键（YYYY-MM-DD，本地时区）：attempts 按它统计当日次数。 */
export function localDayKey(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!date || Number.isNaN(date.getTime())) return null;
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/** 状态文件路径：优先显式 statePath，其次由 PROFILE_SETTINGS_PATH 推导 runtime/system/cultivation-share-rewards。 */
export function resolveCultivationShareStatePath({ statePath, settingsPath, profileId } = {}) {
  if (statePath) return path.resolve(String(statePath));
  if (!settingsPath) return null;
  const normalizedProfileId = String(profileId || "default").trim();
  if (!normalizedProfileId || !PROFILE_ID_PATTERN.test(normalizedProfileId)) {
    throw new TypeError("Invalid cultivation share reward profile id");
  }
  const runtimeDir = path.dirname(path.dirname(path.resolve(String(settingsPath))));
  return path.join(runtimeDir, "system", "cultivation-share-rewards", `${normalizedProfileId}.json`);
}

export function createEmptyCultivationShareState(profileId = null) {
  return {
    version: CULTIVATION_SHARE_STATE_VERSION,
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
    awarded: entry.awarded === true,
    error: typeof entry.error === "string" && entry.error ? entry.error.slice(0, 300) : null,
  };
}

function normalizePending(entry) {
  if (!entry || typeof entry !== "object") return null;
  const flowerId = finiteFlowerId(entry.flowerId);
  if (flowerId == null) return null;
  return { flowerId, at: typeof entry.at === "string" && entry.at ? entry.at : null };
}

export function normalizeCultivationShareState(raw, { profileId = null } = {}) {
  const base = createEmptyCultivationShareState(profileId ?? raw?.profileId ?? null);
  if (!raw || typeof raw !== "object") return base;
  const attempts = Array.isArray(raw.attempts)
    ? raw.attempts.map(normalizeAttempt).filter(Boolean).slice(-CULTIVATION_SHARE_MAX_KEPT_ATTEMPTS)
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
export function loadCultivationShareState({ fileSystem = fs, statePath, profileId = null } = {}) {
  const empty = createEmptyCultivationShareState(profileId);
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
    return { state: normalizeCultivationShareState(parsed, { profileId: profileId ?? parsed?.profileId ?? null }), corrupted: false, exists: true };
  } catch {
    return { state: empty, corrupted: true, exists: true };
  }
}

/** 原子写状态文件（tmp + rename）；返回是否成功。 */
export function saveCultivationShareState({ fileSystem = fs, statePath, state } = {}) {
  if (!statePath) return false;
  const normalized = normalizeCultivationShareState(state);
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

export function trySaveCultivationShareState({ fileSystem = fs, statePath, state, warn = () => {} } = {}) {
  const ok = saveCultivationShareState({ fileSystem, statePath, state });
  if (!ok) warn({ step: "cultivationShareStateSaveFailed", statePath: statePath || null });
  return ok;
}
