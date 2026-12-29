// 视频分享「已确认成功用量」的持久账本（本地日 + shareId；数据层，不发请求）。
//
// 动机（2026-12-30 重启后额度回归）：recordConfirmedShareUsage 原来只写内存 Map，进程重启即空；
// 同日后续成功回包若带稀疏 shareTot 又把同步快照的 recvCnt 抹小，额度门就会放行第 3 次请求。
// 这里只持久化「claim.ok && result.value」的确认成功次数：
//   - 每次真正发 share 请求前先原子写 pending（两阶段）；写不成则不发送该 shareId。
//   - 请求成功回来后把 confirmedCount 加一并立刻落盘 pending=false；失败/未知只清 pending，绝不加数。
//   - 账本缺失=首次运行（空）；损坏/不可读/残留 pending=只对对应 shareId 停发；其它 shareId 独立文件互不影响。
//   - 文件按 shareId 分文件，路径 runtime/system/video-share-confirmed-usage/<profileId>/share-<id>.json
//     （可用 VIDEO_SHARE_CONFIRMED_USAGE_DIR 覆盖目录）；不保存任何账号标识或回包原文。
//   - 跨本地日：旧日的 dayStartMs 记录忽略；新日首次请求会写入新日键，计数从 0 起。

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import {
  confirmedShareUsageKey,
  getConfirmedShareUsage,
  recordConfirmedShareUsage,
  startOfLocalDay,
} from "./share-quota.mjs";

export const VIDEO_SHARE_CONFIRMED_USAGE_VERSION = 1;
export const VIDEO_SHARE_CONFIRMED_USAGE_ENV_KEY = "VIDEO_SHARE_CONFIRMED_USAGE_DIR";
const VIDEO_SHARE_CONFIRMED_USAGE_DIR = "video-share-confirmed-usage";
const PROFILE_ID_PATTERN = /^[A-Za-z0-9._-]+$/;

function isPositiveInteger(value) {
  return Number.isInteger(value) && value > 0;
}

/** 目录解析：显式目录 > env 覆盖目录 > 由 PROFILE_SETTINGS_PATH + PROFILE_ID 推导。都没有=未配置。 */
export function resolveVideoShareUsageDir({ usageDir, env = {} } = {}) {
  const explicit = usageDir !== undefined ? usageDir : env?.[VIDEO_SHARE_CONFIRMED_USAGE_ENV_KEY];
  if (typeof explicit === "string" && explicit.trim()) return path.resolve(explicit.trim());
  const settingsPath = env?.PROFILE_SETTINGS_PATH;
  const profileId = env?.PROFILE_ID;
  if (typeof settingsPath !== "string" || !settingsPath.trim()) return null;
  if (typeof profileId !== "string" || !profileId.trim() || !PROFILE_ID_PATTERN.test(profileId.trim())) return null;
  const runtimeDir = path.dirname(path.dirname(path.resolve(settingsPath)));
  return path.join(runtimeDir, "system", VIDEO_SHARE_CONFIRMED_USAGE_DIR, profileId.trim());
}

function usageFilePath(dir, shareId) {
  return path.join(dir, `share-${shareId}.json`);
}

function requireStateMaps(state) {
  if (!(state?.videoShareConfirmedUsage instanceof Map)) {
    throw new TypeError("state.videoShareConfirmedUsage Map is required");
  }
  if (!(state?.videoShareConfirmedUsageGuard instanceof Map)) {
    throw new TypeError("state.videoShareConfirmedUsageGuard Map is required");
  }
}

function readPersistedUsage(filePath, shareId, nowMs) {
  let text;
  try {
    text = fs.readFileSync(filePath, "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") return { status: "missing" };
    return { status: "unreadable" };
  }
  let data;
  try { data = JSON.parse(text); } catch { return { status: "invalid" }; }
  if (!data || typeof data !== "object" || Array.isArray(data)
    || data.version !== VIDEO_SHARE_CONFIRMED_USAGE_VERSION
    || data.shareId !== shareId
    || !Number.isSafeInteger(data.dayStartMs) || data.dayStartMs <= 0
    || !Number.isSafeInteger(data.confirmedCount) || data.confirmedCount < 0
    || typeof data.pending !== "boolean") return { status: "invalid" };
  const today = startOfLocalDay(nowMs);
  if (data.dayStartMs !== today) return { status: "stale" };
  return { status: "ready", record: data };
}

function usagePayload({ shareId, nowMs, confirmedCount, pending }) {
  return {
    version: VIDEO_SHARE_CONFIRMED_USAGE_VERSION,
    shareId,
    dayStartMs: startOfLocalDay(nowMs),
    confirmedCount,
    pending,
    updatedAt: new Date(nowMs).toISOString(),
  };
}

/** 原子写同目录临时文件再 rename；失败返回 ok:false，调用方决定停发边界。 */
function writeUsageFile(filePath, payload) {
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.${crypto.randomBytes(3).toString("hex")}.tmp`;
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(tempPath, JSON.stringify(payload, null, 2) + "\n", "utf8");
    fs.renameSync(tempPath, filePath);
    return { ok: true };
  } catch (error) {
    try { if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath); } catch { /* 临时文件清理失败不掩盖写失败 */ }
    return { ok: false, error: String(error?.code || "write-failed") };
  }
}

function guardReason(state, shareId, nowMs) {
  return state.videoShareConfirmedUsageGuard.get(confirmedShareUsageKey(shareId, nowMs));
}

function markGuard(state, shareId, nowMs, reason) {
  state.videoShareConfirmedUsageGuard.set(confirmedShareUsageKey(shareId, nowMs), reason);
}

function hydrateOne(state, shareId, nowMs, env) {
  const existingGuard = guardReason(state, shareId, nowMs);
  if (existingGuard !== undefined) return { blocked: true, reason: existingGuard, configured: true };
  const dir = resolveVideoShareUsageDir({ env });
  if (!dir) return { blocked: false, configured: false };
  const filePath = usageFilePath(dir, shareId);
  const read = readPersistedUsage(filePath, shareId, nowMs);
  if (read.status === "missing" || read.status === "stale") {
    return { blocked: false, configured: true, filePath };
  }
  if (read.status !== "ready") {
    const reason = read.status === "unreadable" ? "ledger-unreadable" : "ledger-invalid";
    markGuard(state, shareId, nowMs, reason);
    return { blocked: true, reason, configured: true, filePath };
  }
  const current = getConfirmedShareUsage(state.videoShareConfirmedUsage, shareId, nowMs);
  if (read.record.confirmedCount > current) {
    state.videoShareConfirmedUsage.set(confirmedShareUsageKey(shareId, nowMs), read.record.confirmedCount);
  }
  if (read.record.pending) {
    const reason = "pending-attempt";
    markGuard(state, shareId, nowMs, reason);
    return { blocked: true, reason, configured: true, filePath };
  }
  return { blocked: false, configured: true, filePath };
}

/** 额度门前调用：从持久账本恢复当日确认数；坏账本/pending 只把对应 shareId 标成停发。 */
export function prepareConfirmedShareUsage(state, shareIds, nowMs, { env = process.env } = {}) {
  requireStateMaps(state);
  const blocked = new Map();
  let configured = false;
  const ids = Array.isArray(shareIds) ? shareIds : [shareIds];
  for (const raw of ids) {
    const shareId = Number(raw);
    if (!isPositiveInteger(shareId)) continue;
    const result = hydrateOne(state, shareId, nowMs, env);
    if (result.configured) configured = true;
    if (result.blocked) blocked.set(shareId, result.reason);
  }
  return { blocked, configured };
}

/** 当前进程内该 shareId 是否被账本护栏停发（按本地日键，跨日自动失效）。 */
export function isConfirmedShareUsageBlocked(state, shareId, nowMs) {
  if (!(state?.videoShareConfirmedUsageGuard instanceof Map)) return { blocked: false, reason: null };
  const id = Number(shareId);
  if (!isPositiveInteger(id) || !Number.isFinite(nowMs)) return { blocked: false, reason: null };
  const reason = guardReason(state, id, nowMs);
  return { blocked: reason !== undefined, reason: reason ?? null };
}

/**
 * 真正发请求前调用：先恢复/检查 guard，再原子写 pending=true（只写 attempt，不加成功数）。
 * @returns {{allowed:boolean, configured:boolean, blocked?:boolean, reason?:string}}
 */
export function beginConfirmedShareAttempt(state, shareId, nowMs, { env = process.env } = {}) {
  requireStateMaps(state);
  const id = Number(shareId);
  if (!isPositiveInteger(id)) throw new RangeError("shareId must be a positive integer");
  if (!Number.isFinite(nowMs)) throw new RangeError("nowMs must be finite");
  const prepared = hydrateOne(state, id, nowMs, env);
  if (prepared.blocked) return { allowed: false, configured: prepared.configured, blocked: true, reason: prepared.reason };
  if (!prepared.configured) return { allowed: true, configured: false, persistent: false };
  const payload = usagePayload({
    shareId: id, nowMs,
    confirmedCount: getConfirmedShareUsage(state.videoShareConfirmedUsage, id, nowMs),
    pending: true,
  });
  const saved = writeUsageFile(prepared.filePath, payload);
  if (!saved.ok) {
    markGuard(state, id, nowMs, "ledger-write-failed");
    return { allowed: false, configured: true, blocked: true, reason: "ledger-write-failed" };
  }
  return { allowed: true, configured: true, persistent: true };
}

/**
 * 请求回来后调用：只有 success===true 才 recordConfirmedShareUsage(+1) 并立即落盘；
 * 失败/未知只清 pending（不写成功数）；写失败只设 guard，由调用方保留本次正常成功回显并按停发处理。
 */
export function finishConfirmedShareAttempt(state, shareId, nowMs, { success = false, env = process.env } = {}) {
  requireStateMaps(state);
  const id = Number(shareId);
  if (!isPositiveInteger(id)) throw new RangeError("shareId must be a positive integer");
  if (!Number.isFinite(nowMs)) throw new RangeError("nowMs must be finite");
  const dir = resolveVideoShareUsageDir({ env });
  const count = success
    ? recordConfirmedShareUsage(state.videoShareConfirmedUsage, id, nowMs)
    : getConfirmedShareUsage(state.videoShareConfirmedUsage, id, nowMs);
  if (!dir) return { ok: true, configured: false, persisted: false, count };
  const saved = writeUsageFile(
    usageFilePath(dir, id),
    usagePayload({ shareId: id, nowMs, confirmedCount: count, pending: false }),
  );
  if (!saved.ok) {
    markGuard(state, id, nowMs, "ledger-write-failed");
    return { ok: false, configured: true, persisted: false, count, reason: "ledger-write-failed" };
  }
  return { ok: true, configured: true, persisted: true, count };
}
