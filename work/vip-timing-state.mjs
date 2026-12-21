// 一日 VIP 特权卡用卡与每日 VIP 礼包：数据/规则/状态落盘（无请求逻辑）。
//
// 证据与风险详见 docs/specs/2026-12-21-vip-timing/plan.md 与
// docs/specs/2026-12-21-vip-timing-impl/{plan,notes}.md：
//   - 用卡 gs.bag.use {iid:1008,num:1}；仅本地 20:00–23:00（含 20:00、不含 23:00，可 env 改窗口）
//     + 服务端背包 1008 数量 > 0 + 服务端 cardMap 明确无生效 VIP（isMain 或 invalidTime > now 为生效）。
//   - 每日礼包 gs.rchgCard.recv {type:1}；仅服务端 cardMap 明确 VIP 生效 + 当日未领
//     （receiveTime 不在本地今日；字段无法判定则不发）。
//   - 默认关闭：只有 env AUTO_VIP_TIMING=1/true/on/yes 才开启；不新增账号设置键。
//   - 未实机验证（realMachineVerified:false）；服务端计时/每日重置/回包字段均未实测。
//   - 状态文件默认 runtime/system/vip-timing/<profileId>.json；两阶段落盘（请求前 pending，回包后结案）。

import fs from "node:fs";
import path from "node:path";

export const VIP_TIMING_ENV_KEY = "AUTO_VIP_TIMING";
export const VIP_TIMING_STATE_PATH_ENV_KEY = "VIP_TIMING_STATE_PATH";
export const VIP_TIMING_USE_WINDOW_START_ENV_KEY = "AUTO_VIP_TIMING_USE_START_MINUTE";
export const VIP_TIMING_USE_WINDOW_END_ENV_KEY = "AUTO_VIP_TIMING_USE_END_MINUTE";
export const VIP_TIMING_USE_IFACE = "gs.bag.use";
export const VIP_TIMING_GIFT_IFACE = "gs.rchgCard.recv";
export const VIP_TIMING_ITEM_ID = 1008;
export const VIP_TIMING_USE_NUM = 1;
export const VIP_TIMING_GIFT_TYPE = 1;
export const VIP_TIMING_CARD_TYPE = 1;
export const VIP_TIMING_DEFAULT_ENABLED = false;
export const VIP_TIMING_REAL_MACHINE_VERIFIED = false;
export const VIP_TIMING_DEFAULT_WINDOW_START_MINUTE = 20 * 60;
export const VIP_TIMING_DEFAULT_WINDOW_END_MINUTE = 23 * 60;
export const VIP_TIMING_FAILURE_COOLDOWN_MS = 30 * 60 * 1000;
export const VIP_TIMING_STATE_VERSION = 1;
export const VIP_TIMING_MAX_ATTEMPTS_KEPT = 50;
export const VIP_TIMING_STATE_DIR = "vip-timing";
const PROFILE_ID_PATTERN = /^[A-Za-z0-9._-]+$/;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** 开关（只 env，不新增账号设置键）：默认关闭，只有显式真值才开启（fail-closed）。 */
export function isVipTimingEnabled(env = {}) {
  const raw = env?.[VIP_TIMING_ENV_KEY];
  return ["1", "true", "on", "yes"].includes(String(raw ?? "").trim().toLowerCase());
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parseMinuteEnv(raw) {
  const text = String(raw ?? "").trim();
  if (!/^\d+$/.test(text)) return null;
  const minute = Number(text);
  return Number.isInteger(minute) ? minute : null;
}

export function formatWindowMinute(minute) {
  if (!Number.isInteger(minute) || minute < 0 || minute > 1440) return "invalid";
  const h = Math.floor(minute / 60);
  const m = minute % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** 用卡窗口（本地时间，分钟）；env 显式配置非法时 valid:false → 调用方 fail-closed。 */
export function resolveVipTimingUseWindow(env = {}) {
  const startRaw = env?.[VIP_TIMING_USE_WINDOW_START_ENV_KEY];
  const endRaw = env?.[VIP_TIMING_USE_WINDOW_END_ENV_KEY];
  const hasStart = startRaw !== undefined && String(startRaw).trim() !== "";
  const hasEnd = endRaw !== undefined && String(endRaw).trim() !== "";
  const base = {
    defaultStartMinute: VIP_TIMING_DEFAULT_WINDOW_START_MINUTE,
    defaultEndMinute: VIP_TIMING_DEFAULT_WINDOW_END_MINUTE,
    startMinute: VIP_TIMING_DEFAULT_WINDOW_START_MINUTE,
    endMinute: VIP_TIMING_DEFAULT_WINDOW_END_MINUTE,
  };
  if (!hasStart && !hasEnd) return { ...base, valid: true, source: "default", invalidKeys: [] };
  const invalidKeys = [];
  const startMinute = hasStart ? parseMinuteEnv(startRaw) : null;
  const endMinute = hasEnd ? parseMinuteEnv(endRaw) : null;
  if (!hasStart || startMinute == null || startMinute < 0 || startMinute >= 1440) {
    invalidKeys.push(VIP_TIMING_USE_WINDOW_START_ENV_KEY);
  }
  if (!hasEnd || endMinute == null || endMinute <= 0 || endMinute > 1440) {
    invalidKeys.push(VIP_TIMING_USE_WINDOW_END_ENV_KEY);
  }
  if (invalidKeys.length === 0 && startMinute >= endMinute) invalidKeys.push("window-order");
  if (invalidKeys.length > 0) return { ...base, valid: false, source: "env", invalidKeys };
  return { ...base, startMinute, endMinute, valid: true, source: "env", invalidKeys: [] };
}

/** 半开区间 [start, end)：默认 20:00:00 起算，23:00:00 起不再发。 */
export function isWithinVipUseWindow(nowMs, window) {
  const now = Number(nowMs);
  if (!Number.isFinite(now) || !window || window.valid !== true) return false;
  const date = new Date(now);
  const secondsOfDay = date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds() + date.getMilliseconds() / 1000;
  return secondsOfDay >= window.startMinute * 60 && secondsOfDay < window.endMinute * 60;
}

export function localDayKey(nowMs) {
  const date = new Date(Number(nowMs));
  if (Number.isNaN(date.getTime())) return null;
  const y = String(date.getFullYear()).padStart(4, "0");
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** 仅脱敏/截断错误文本：去掉 6 位以上连续数字，避免账号编号等进入状态/文档。 */
export function sanitizeVipError(error) {
  if (error == null || error === "") return null;
  const text = String(error?.message || error);
  return text.replace(/\d{6,}/g, "***").replace(/[\r\n]+/g, " ").slice(0, 200) || null;
}

function parseLedgerTime(value) {
  if (value == null || value === "" || value === 0 || value === "0") return { status: "absent", ms: null };
  if (typeof value === "number" || (typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value.trim()))) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return { status: "invalid", ms: null };
    const ms = n >= 1e11 ? n : n * 1000;
    return Number.isFinite(ms) && ms > 0 ? { status: "valid", ms } : { status: "invalid", ms: null };
  }
  if (typeof value === "string") {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? { status: "valid", ms } : { status: "invalid", ms: null };
  }
  return { status: "invalid", ms: null };
}

function extractBag(sync) {
  const usrTot = sync?.$usrTot;
  if (!isPlainObject(usrTot)) return { known: false, cardCount: null, sourcePath: null };
  const candidates = [];
  if (isPlainObject(usrTot.data)) candidates.push([usrTot.data, "$usrTot.data"]);
  if (isPlainObject(usrTot.usr)) candidates.push([usrTot.usr, "$usrTot.usr"]);
  candidates.push([usrTot, "$usrTot"]);
  for (const [root, prefix] of candidates) {
    for (const prop of ["bag", "itemMap"]) {
      if (!Object.hasOwn(root, prop)) continue;
      const sourcePath = `${prefix}.${prop}`;
      const bag = root[prop];
      if (!isPlainObject(bag)) return { known: false, cardCount: null, sourcePath };
      const raw = bag[VIP_TIMING_ITEM_ID] ?? bag[String(VIP_TIMING_ITEM_ID)];
      if (raw == null || raw === "") return { known: true, cardCount: 0, sourcePath };
      const count = Number(raw);
      if (!Number.isFinite(count) || count < 0) return { known: false, cardCount: null, sourcePath };
      return { known: true, cardCount: count, sourcePath };
    }
  }
  return { known: false, cardCount: null, sourcePath: null };
}

function extractVipCard(sync, nowMs) {
  const unknown = (reason) => ({ known: false, active: null, status: "unknown", giftClaimedToday: null, reason });
  const explicit = sync?.$nobleState;
  if (explicit === "unknown") return unknown("noble-state-unknown");
  const rchgTot = sync?.rchgTot;
  const cardMap = isPlainObject(rchgTot) ? rchgTot.cardMap : undefined;
  if (!isPlainObject(cardMap)) {
    if (explicit === "known-none" && cardMap === undefined) {
      return { known: true, active: false, status: "inactive", giftClaimedToday: false, reason: null };
    }
    return unknown(cardMap === undefined ? "card-map-unknown" : "card-map-invalid");
  }
  const entry = cardMap[String(VIP_TIMING_CARD_TYPE)] ?? cardMap[VIP_TIMING_CARD_TYPE];
  if (entry == null) {
    return { known: true, active: false, status: "inactive", giftClaimedToday: false, reason: null };
  }
  if (!isPlainObject(entry)) return unknown("card-entry-invalid");
  let active = null;
  if (entry.isMain === true || entry.isMain === 1) active = true;
  else if (entry.isMain !== false && entry.isMain !== 0 && entry.isMain !== undefined && entry.isMain !== null) {
    return unknown("is-main-invalid");
  }
  if (active === null) {
    const invalid = parseLedgerTime(entry.invalidTime);
    if (invalid.status === "valid") active = invalid.ms > Number(nowMs);
    else if (invalid.status === "absent") active = false;
    else return unknown("invalid-time-invalid");
  }
  let claimedToday = false;
  const receive = parseLedgerTime(entry.receiveTime);
  if (receive.status === "valid") claimedToday = localDayKey(receive.ms) === localDayKey(nowMs);
  else if (receive.status === "invalid") claimedToday = null;
  return {
    known: true,
    active,
    status: active ? "active" : "inactive",
    giftClaimedToday: claimedToday,
    reason: null,
  };
}

/** 从同步包提取用卡/礼包账本事实；缺字段/非法值一律标未知（调用方不发请求）。 */
export function extractVipLedger(sync, { nowMs = Date.now() } = {}) {
  const now = Number(nowMs);
  const bag = extractBag(sync);
  const vip = extractVipCard(sync, Number.isFinite(now) ? now : Date.now());
  return {
    bagKnown: bag.known,
    bagCardCount: bag.cardCount,
    bagSourcePath: bag.sourcePath,
    vipKnown: vip.known,
    vipActive: vip.active,
    vipStatus: vip.status,
    vipReason: vip.reason,
    giftClaimedToday: vip.giftClaimedToday,
  };
}

/** 状态文件路径：优先显式 statePath，其次由 PROFILE_SETTINGS_PATH 推导 runtime/system/vip-timing。 */
export function resolveVipTimingStatePath({ statePath, settingsPath, profileId } = {}) {
  if (statePath) return path.resolve(String(statePath));
  if (!settingsPath) return null;
  const normalizedProfileId = String(profileId || "default").trim();
  if (!normalizedProfileId || !PROFILE_ID_PATTERN.test(normalizedProfileId)) {
    throw new TypeError("Invalid vip timing profile id");
  }
  const runtimeDir = path.dirname(path.dirname(path.resolve(String(settingsPath))));
  return path.join(runtimeDir, "system", VIP_TIMING_STATE_DIR, `${normalizedProfileId}.json`);
}

export function createEmptyVipTimingState(profileId = null) {
  return {
    version: VIP_TIMING_STATE_VERSION,
    profileId: profileId ? String(profileId) : null,
    pending: null,
    use: { attempts: [], pending: null, lastSuccessDay: null, cooldownUntil: null },
    gift: { attempts: [], pending: null, lastSuccessDay: null, cooldownUntil: null },
    updatedAt: null,
  };
}

function finiteMs(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function normalizeAttempt(entry) {
  if (!isPlainObject(entry)) return null;
  const outcome = ["success", "failed", "unknown"].includes(entry.outcome) ? entry.outcome : null;
  if (!outcome) return null;
  const atMs = finiteMs(entry.atMs);
  const day = typeof entry.day === "string" && DAY_PATTERN.test(entry.day) ? entry.day : localDayKey(atMs);
  return {
    at: typeof entry.at === "string" && entry.at ? entry.at : null,
    atMs,
    day,
    outcome,
    accepted: entry.accepted === true ? true : entry.accepted === false ? false : null,
    error: entry.error ? sanitizeVipError(entry.error) : null,
  };
}

function normalizePending(entry) {
  if (entry == null) return null;
  if (!isPlainObject(entry)) return { action: "invalid", at: null, atMs: null, day: null };
  if (entry.action !== "use" && entry.action !== "gift") {
    return { action: "invalid", at: null, atMs: null, day: null };
  }
  const atMs = finiteMs(entry.atMs);
  return {
    action: entry.action,
    at: typeof entry.at === "string" && entry.at ? entry.at : null,
    atMs,
    day: typeof entry.day === "string" && DAY_PATTERN.test(entry.day) ? entry.day : localDayKey(atMs),
  };
}

function normalizeBucket(raw) {
  const attempts = Array.isArray(raw?.attempts)
    ? raw.attempts.map(normalizeAttempt).filter(Boolean).slice(-VIP_TIMING_MAX_ATTEMPTS_KEPT)
    : [];
  const lastSuccessDay = typeof raw?.lastSuccessDay === "string" && DAY_PATTERN.test(raw.lastSuccessDay) ? raw.lastSuccessDay : null;
  const cooldownUntil = finiteMs(raw?.cooldownUntil);
  return { attempts, pending: null, lastSuccessDay, cooldownUntil };
}

export function normalizeVipTimingState(raw, profileId = null) {
  if (!isPlainObject(raw)) return createEmptyVipTimingState(profileId);
  return {
    version: VIP_TIMING_STATE_VERSION,
    profileId: raw.profileId ? String(raw.profileId) : (profileId ? String(profileId) : null),
    pending: normalizePending(raw.pending),
    use: normalizeBucket(raw.use),
    gift: normalizeBucket(raw.gift),
    updatedAt: typeof raw.updatedAt === "string" && raw.updatedAt ? raw.updatedAt : null,
  };
}

export function loadVipTimingState({ statePath, profileId = null } = {}) {
  const empty = createEmptyVipTimingState(profileId);
  if (!statePath) return { state: empty, corrupted: false, exists: false };
  let text;
  try {
    text = fs.readFileSync(statePath, "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") return { state: empty, corrupted: false, exists: false };
    return { state: empty, corrupted: true, exists: true };
  }
  try {
    const raw = JSON.parse(text);
    if (!isPlainObject(raw)) return { state: empty, corrupted: true, exists: true };
    return { state: normalizeVipTimingState(raw, profileId), corrupted: false, exists: true };
  } catch {
    return { state: empty, corrupted: true, exists: true };
  }
}

/** 两阶段落盘：同步写盘成功返回 true；失败则调用方不得发请求。 */
export function trySaveVipTimingState({ statePath, state, profileId = null } = {}) {
  if (!statePath) return false;
  try {
    const normalized = normalizeVipTimingState(state, profileId ?? state?.profileId ?? null);
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(statePath, JSON.stringify(normalized, null, 2));
    return true;
  } catch {
    return false;
  }
}

export function saveVipTimingState({ statePath, state, profileId = null } = {}) {
  return trySaveVipTimingState({ statePath, state, profileId });
}

export function beginVipTimingAttempt(state, { action, at, atMs, day } = {}) {
  const next = normalizeVipTimingState(state);
  if (action !== "use" && action !== "gift") return next;
  const ms = finiteMs(atMs) ?? Date.now();
  next.pending = { action, at: at || new Date(ms).toISOString(), atMs: ms, day: day || localDayKey(ms) };
  next.updatedAt = next.pending.at;
  return next;
}

export function finishVipTimingAttempt(state, { action, at, atMs, accepted = null, error = null, cooldownMs = VIP_TIMING_FAILURE_COOLDOWN_MS } = {}) {
  const next = normalizeVipTimingState(state);
  if (action !== "use" && action !== "gift") return next;
  const ms = finiteMs(atMs) ?? Date.now();
  const outcome = accepted === true ? "success" : accepted === false ? "failed" : "unknown";
  const bucket = next[action];
  bucket.attempts.push({
    at: at || new Date(ms).toISOString(),
    atMs: ms,
    day: localDayKey(ms),
    outcome,
    accepted: accepted === true ? true : accepted === false ? false : null,
    error: error ? sanitizeVipError(error) : null,
  });
  if (bucket.attempts.length > VIP_TIMING_MAX_ATTEMPTS_KEPT) {
    bucket.attempts = bucket.attempts.slice(-VIP_TIMING_MAX_ATTEMPTS_KEPT);
  }
  if (accepted === true) {
    bucket.lastSuccessDay = localDayKey(ms);
    bucket.cooldownUntil = null;
  } else {
    bucket.cooldownUntil = ms + Number(cooldownMs);
  }
  if (next.pending && next.pending.action === action) next.pending = null;
  next.updatedAt = at || new Date(ms).toISOString();
  return next;
}

/** 崩溃恢复：遗留 pending 表示结果未知，绝不重发；记为 unknown 并进入冷却。 */
export function recoverVipTimingPending(state, { at, atMs = Date.now(), cooldownMs = VIP_TIMING_FAILURE_COOLDOWN_MS } = {}) {
  const next = normalizeVipTimingState(state);
  const pending = next.pending;
  if (!pending || (pending.action !== "use" && pending.action !== "gift")) return { state: next, recovered: null };
  const ms = finiteMs(atMs) ?? Date.now();
  const atText = at || new Date(ms).toISOString();
  const bucket = next[pending.action];
  bucket.attempts.push({
    at: atText,
    atMs: ms,
    day: pending.day || localDayKey(ms),
    outcome: "unknown",
    accepted: null,
    error: "pending-recovered",
  });
  if (bucket.attempts.length > VIP_TIMING_MAX_ATTEMPTS_KEPT) {
    bucket.attempts = bucket.attempts.slice(-VIP_TIMING_MAX_ATTEMPTS_KEPT);
  }
  bucket.cooldownUntil = ms + Number(cooldownMs);
  next.pending = null;
  next.updatedAt = atText;
  return { state: next, recovered: { action: pending.action, at: pending.at || null, atMs: pending.atMs } };
}

function attemptsOnDay(bucket, day) {
  return bucket.attempts.filter((attempt) => attempt.day === day);
}

function hasBlockingAttemptToday(bucket, day) {
  return bucket.lastSuccessDay === day || attemptsOnDay(bucket, day).some((attempt) => attempt.outcome === "success" || attempt.outcome === "unknown");
}

function skipPlan(reason) {
  return { action: "skip", reason };
}

/** 用卡判定纯函数：返回 {action:"use",reason:"ready",iface,args} 或 {action:"skip",reason}。 */
export function planVipCardUse({ sync, state, nowMs = Date.now(), enabled = false, window } = {}) {
  if (enabled !== true) return skipPlan("disabled");
  const win = window ?? resolveVipTimingUseWindow({});
  if (!win || win.valid !== true) return skipPlan("window-config-invalid");
  if (!isWithinVipUseWindow(nowMs, win)) return skipPlan("out-of-window");
  const current = normalizeVipTimingState(state);
  if (current.pending) return skipPlan("pending-unresolved");
  const day = localDayKey(nowMs);
  if (hasBlockingAttemptToday(current.use, day)) return skipPlan("duplicate-today");
  if (current.use.cooldownUntil != null && current.use.cooldownUntil > nowMs) return skipPlan("cooldown");
  const ledger = extractVipLedger(sync, { nowMs });
  if (!ledger.bagKnown) return skipPlan("bag-unknown");
  if (!(ledger.bagCardCount > 0)) return skipPlan("no-card");
  if (!ledger.vipKnown) return skipPlan("vip-unknown");
  if (ledger.vipActive !== false) return skipPlan("vip-active");
  return { action: "use", reason: "ready", iface: VIP_TIMING_USE_IFACE, args: { iid: VIP_TIMING_ITEM_ID, num: VIP_TIMING_USE_NUM } };
}

/** 每日礼包判定纯函数：仅账本明确 VIP 生效且当日未领、无防重/冷却时允许。 */
export function planVipDailyGift({ sync, state, nowMs = Date.now(), enabled = false } = {}) {
  if (enabled !== true) return skipPlan("disabled");
  const current = normalizeVipTimingState(state);
  if (current.pending) return skipPlan("pending-unresolved");
  const day = localDayKey(nowMs);
  if (hasBlockingAttemptToday(current.gift, day)) return skipPlan("duplicate-today");
  if (current.gift.cooldownUntil != null && current.gift.cooldownUntil > nowMs) return skipPlan("cooldown");
  const ledger = extractVipLedger(sync, { nowMs });
  if (!ledger.vipKnown) return skipPlan("vip-unknown");
  if (ledger.vipActive !== true) return skipPlan("vip-inactive");
  if (ledger.giftClaimedToday === null) return skipPlan("gift-ledger-unknown");
  if (ledger.giftClaimedToday === true) return skipPlan("claimed-today");
  return { action: "gift", reason: "ready", iface: VIP_TIMING_GIFT_IFACE, args: { type: VIP_TIMING_GIFT_TYPE } };
}

function summarizeBucket(bucket, nowMs) {
  const counts = { success: 0, failed: 0, unknown: 0 };
  for (const attempt of bucket.attempts) counts[attempt.outcome] += 1;
  const last = bucket.attempts[bucket.attempts.length - 1] || null;
  return {
    attemptCount: bucket.attempts.length,
    successCount: counts.success,
    failedCount: counts.failed,
    unknownCount: counts.unknown,
    lastOutcome: last ? last.outcome : null,
    lastAt: last ? last.at : null,
    lastError: last ? last.error : null,
    lastSuccessDay: bucket.lastSuccessDay,
    cooldownUntil: bucket.cooldownUntil,
    cooldownActive: bucket.cooldownUntil != null && bucket.cooldownUntil > Number(nowMs),
  };
}

export function summarizeVipTimingState(state, { nowMs = Date.now() } = {}) {
  const current = normalizeVipTimingState(state);
  return {
    pending: current.pending ? { action: current.pending.action, at: current.pending.at } : null,
    use: summarizeBucket(current.use, nowMs),
    gift: summarizeBucket(current.gift, nowMs),
    updatedAt: current.updatedAt,
  };
}

function sanitizeLastRound(lastRound) {
  if (!isPlainObject(lastRound)) return null;
  const allowed = ["action", "reason", "iface", "args", "accepted", "error", "responseKeys", "at", "cycle"];
  const out = {};
  for (const key of allowed) {
    if (lastRound[key] !== undefined) out[key] = key === "error" ? sanitizeVipError(lastRound[key]) : lastRound[key];
  }
  if (lastRound.recovered && isPlainObject(lastRound.recovered)) {
    out.recovered = { action: lastRound.recovered.action ?? null, at: lastRound.recovered.at ?? null };
  }
  if (!Array.isArray(out.responseKeys)) delete out.responseKeys;
  return out;
}

/** 状态文档 VIP 时机段：默认开关/未实机、窗口、账本摘要、状态摘要、脱敏最近结果。 */
export function buildVipTimingStatus({ sync = null, env = {}, state = null, lastRound = null, nowMs = Date.now(), enabled } = {}) {
  const effectiveEnabled = enabled === undefined ? isVipTimingEnabled(env) : enabled === true;
  const window = resolveVipTimingUseWindow(env);
  const normalized = normalizeVipTimingState(state);
  const ledger = extractVipLedger(sync, { nowMs });
  const summary = summarizeVipTimingState(normalized, { nowMs });
  return {
    envKey: VIP_TIMING_ENV_KEY,
    enabled: effectiveEnabled,
    defaultEnabled: VIP_TIMING_DEFAULT_ENABLED,
    realMachineVerified: VIP_TIMING_REAL_MACHINE_VERIFIED,
    realMachineVerifiedText: "未实机验证（默认关闭）",
    envDisabled: !effectiveEnabled,
    enableCondition: "仅 env AUTO_VIP_TIMING=1/true/on/yes 时开启；未实机验证前保持默认关，不新增账号设置键",
    window: {
      startMinute: window.startMinute,
      endMinute: window.endMinute,
      start: formatWindowMinute(window.startMinute),
      end: formatWindowMinute(window.endMinute),
      valid: window.valid,
      source: window.source,
      withinWindow: window.valid ? isWithinVipUseWindow(nowMs, window) : false,
      timezoneNote: "按本机本地时间判断；服务器时区/跨时区尚未验证",
    },
    envWindowInvalid: !window.valid,
    ledger: {
      bagKnown: ledger.bagKnown,
      bagCardCount: ledger.bagCardCount,
      bagSourcePath: ledger.bagSourcePath,
      vipKnown: ledger.vipKnown,
      vipActive: ledger.vipActive,
      vipStatus: ledger.vipStatus,
      giftClaimedToday: ledger.giftClaimedToday,
    },
    use: { iface: VIP_TIMING_USE_IFACE, args: { iid: VIP_TIMING_ITEM_ID, num: VIP_TIMING_USE_NUM }, ...summary.use },
    gift: { iface: VIP_TIMING_GIFT_IFACE, args: { type: VIP_TIMING_GIFT_TYPE }, ...summary.gift },
    state: { ...summary },
    lastRound: sanitizeLastRound(lastRound),
  };
}
