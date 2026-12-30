// 分享奖励的结构化未知错误码退避（数据/调度层，无网络）。
// 只处理能从网关错误文本尾部解析出的结构化 code；5201 等未知码语义未确认，
// 不判成功、不判终态，仅按 shareId 连续同码次数做有界退避并持久化恢复机会。
// 非结构化 unknown/timeout 仍交回 video-share-line 原有的 10 分钟内存冷却语义。
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const VIDEO_SHARE_UNKNOWN_BACKOFF_VERSION = 1;
export const VIDEO_SHARE_UNKNOWN_BACKOFF_ENV_KEY = "VIDEO_SHARE_UNKNOWN_BACKOFF_DIR";
export const VIDEO_SHARE_UNKNOWN_BACKOFF_DELAYS_MS = Object.freeze([
  10 * 60 * 1000,
  60 * 60 * 1000,
  6 * 60 * 60 * 1000,
  24 * 60 * 60 * 1000,
]);
export const VIDEO_SHARE_UNKNOWN_BACKOFF_MAX_MS = VIDEO_SHARE_UNKNOWN_BACKOFF_DELAYS_MS.at(-1);
const BACKOFF_DIR_NAME = "video-share-unknown-backoff";
const PROFILE_ID_PATTERN = /^[A-Za-z0-9._-]+$/;
const STRUCTURED_CODE_PATTERN = /^[1-9][0-9]{0,15}$/;

function safeErrorCode(error) {
  return typeof error?.code === "string" && /^[A-Z0-9_]+$/.test(error.code) ? error.code : "io-failed";
}

/** 仅接受网关拼出的前缀 + JSON 对象中的正整数/纯数字串 code。 */
export function extractStructuredUnknownShareCode(error) {
  const text = String(error?.message || error || "").trim();
  let json;
  if (text.startsWith("{")) json = text;
  else {
    const marker = text.indexOf(": {");
    if (marker < 0) return null;
    json = text.slice(marker + 2).trim();
  }
  let structured;
  try { structured = JSON.parse(json); } catch { return null; }
  if (!structured || typeof structured !== "object" || Array.isArray(structured)) return null;
  const raw = structured.code;
  if (typeof raw === "number") return Number.isSafeInteger(raw) && raw > 0 ? String(raw) : null;
  if (typeof raw === "string" && STRUCTURED_CODE_PATTERN.test(raw)) return raw;
  return null;
}

/** 纯计数：首次10分钟；同码继续 1h→6h→24h封顶；换码从首次重计。minimumUntilMs 只延长、不缩短。 */
export function advanceUnknownShareBackoff(previous, code, nowMs, { minimumUntilMs = 0 } = {}) {
  if (typeof code !== "string" || !STRUCTURED_CODE_PATTERN.test(code)) throw new TypeError("structured unknown share code is required");
  if (!Number.isFinite(nowMs)) throw new TypeError("nowMs must be finite");
  const sameCode = previous && previous.code === code
    && Number.isSafeInteger(previous.count) && previous.count > 0;
  const count = sameCode ? Math.min(previous.count + 1, Number.MAX_SAFE_INTEGER) : 1;
  const delayMs = VIDEO_SHARE_UNKNOWN_BACKOFF_DELAYS_MS[Math.min(count - 1, VIDEO_SHARE_UNKNOWN_BACKOFF_DELAYS_MS.length - 1)];
  const floorMs = Number.isFinite(minimumUntilMs) ? minimumUntilMs : 0;
  return { code, count, untilMs: Math.max(nowMs + delayMs, floorMs) };
}

/** 显式目录 > env 覆盖 > PROFILE_SETTINGS_PATH/PROFILE_ID 推导；都没有则仅内存、不落盘。 */
export function resolveVideoShareUnknownBackoffDir({ backoffDir, env = process.env } = {}) {
  const explicit = backoffDir !== undefined ? backoffDir : env?.[VIDEO_SHARE_UNKNOWN_BACKOFF_ENV_KEY];
  if (typeof explicit === "string" && explicit.trim()) return path.resolve(explicit.trim());
  const settingsPath = env?.PROFILE_SETTINGS_PATH;
  const profileId = env?.PROFILE_ID;
  if (typeof settingsPath !== "string" || !settingsPath.trim()) return null;
  if (typeof profileId !== "string" || !profileId.trim() || !PROFILE_ID_PATTERN.test(profileId.trim())) return null;
  const runtimeDir = path.dirname(path.dirname(path.resolve(settingsPath)));
  return path.join(runtimeDir, "system", BACKOFF_DIR_NAME, profileId.trim());
}

function backoffFilePath(dir, shareId) {
  return path.join(dir, `share-${shareId}.json`);
}

function readBackoff(dir, shareId) {
  if (!dir) return { status: "disabled" };
  let text;
  try { text = fs.readFileSync(backoffFilePath(dir, shareId), "utf8"); } catch (error) {
    if (error?.code === "ENOENT") return { status: "missing" };
    return { status: "unusable", reason: "unreadable", error: safeErrorCode(error) };
  }
  let data;
  try { data = JSON.parse(text); } catch { return { status: "unusable", reason: "invalid" }; }
  const valid = data && typeof data === "object" && !Array.isArray(data)
    && data.version === VIDEO_SHARE_UNKNOWN_BACKOFF_VERSION && data.shareId === shareId
    && typeof data.code === "string" && STRUCTURED_CODE_PATTERN.test(data.code)
    && Number.isSafeInteger(data.count) && data.count > 0
    && Number.isFinite(data.untilMs) && data.untilMs > 0;
  if (!valid) return { status: "unusable", reason: "invalid" };
  return { status: "ready", record: { code: data.code, count: data.count, untilMs: data.untilMs } };
}

function writeBackoff(dir, shareId, record) {
  const target = backoffFilePath(dir, shareId);
  const temp = `${target}.${process.pid}.${Date.now()}.${crypto.randomBytes(3).toString("hex")}.tmp`;
  try {
    fs.mkdirSync(dir, { recursive: true });
    const payload = { version: VIDEO_SHARE_UNKNOWN_BACKOFF_VERSION, shareId, ...record };
    fs.writeFileSync(temp, JSON.stringify(payload, null, 2) + "\n", "utf8");
    fs.renameSync(temp, target);
    return { ok: true };
  } catch (error) {
    try { if (fs.existsSync(temp)) fs.unlinkSync(temp); } catch { /* 清理临时文件失败不掩盖写失败 */ }
    return { ok: false, error: safeErrorCode(error) };
  }
}

export function hydrateUnknownShareBackoff({ map, shareId, backoffDir, nowMs }) {
  if (!(map instanceof Map)) throw new TypeError("state.videoShareUnknownBackoff Map is required");
  if (map.has(shareId)) return { record: map.get(shareId), loaded: false, status: "memory" };
  const read = readBackoff(backoffDir, shareId);
  if (read.status === "disabled" || read.status === "missing") return { record: null, loaded: false, status: read.status };
  if (read.status === "ready") {
    const record = { ...read.record };
    map.set(shareId, record);
    return { record, loaded: true, status: "ready" };
  }
  const record = { code: null, count: VIDEO_SHARE_UNKNOWN_BACKOFF_DELAYS_MS.length, untilMs: nowMs + VIDEO_SHARE_UNKNOWN_BACKOFF_MAX_MS, degraded: true };
  map.set(shareId, record);
  return { record, loaded: true, status: "unusable", reason: read.reason, error: read.error };
}

/** 一次 invocation 的结构化未知结果只调用一次。写失败时本进程按封顶档保守延长并标记。 */
export function recordUnknownShareFailure({ map, shareId, code, nowMs, backoffDir, minimumUntilMs = 0 }) {
  if (!(map instanceof Map)) throw new TypeError("state.videoShareUnknownBackoff Map is required");
  const candidate = advanceUnknownShareBackoff(map.get(shareId), code, nowMs, { minimumUntilMs });
  if (!backoffDir) {
    map.set(shareId, candidate);
    return { record: candidate, persistence: "disabled" };
  }
  const saved = writeBackoff(backoffDir, shareId, candidate);
  if (saved.ok) {
    map.set(shareId, candidate);
    return { record: candidate, persistence: "persisted" };
  }
  const record = {
    code,
    count: Math.max(candidate.count, VIDEO_SHARE_UNKNOWN_BACKOFF_DELAYS_MS.length),
    untilMs: Math.max(nowMs + VIDEO_SHARE_UNKNOWN_BACKOFF_MAX_MS, candidate.untilMs),
    persistenceFailed: true,
  };
  map.set(shareId, record);
  return { record, persistence: "failed", error: saved.error };
}

/** 成功/明确终态才清 streak；删盘失败不回滚已成功的业务结果。 */
export function clearUnknownShareBackoff({ map, shareId, backoffDir }) {
  if (!(map instanceof Map)) throw new TypeError("state.videoShareUnknownBackoff Map is required");
  const hadRecord = map.delete(shareId);
  if (!backoffDir) return { ok: true, persistence: "disabled", hadRecord };
  try {
    fs.rmSync(backoffFilePath(backoffDir, shareId), { force: true });
    return { ok: true, persistence: "cleared", hadRecord };
  } catch (error) {
    return { ok: false, persistence: "failed", hadRecord, error: safeErrorCode(error) };
  }
}
