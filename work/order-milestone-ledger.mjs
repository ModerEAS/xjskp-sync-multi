// 居民订单里程碑（gs.orderFlower.recvOrderRwd）的本地防重账本（数据层，无请求逻辑）。
// 服务端账本/同步仍是第一依据：本文件只保存「服务端回包/同步尚未反映」期间需要的
// pending / claimed / failed+cooldown，以及按服务端 cntMap.rTime 推导出的日键。
//
// 文件位置：runtime/system/order-milestone-rewards/<profileId>.json
// （可用 ORDER_MILESTONE_STATE_PATH 或调用方 statePath 覆盖）。
// 设计约束：
//   - 请求前同步落盘 pending；pending 跨重启继续挡住该档位，绝不重发。
//   - 成功回包后记 claimed；失败记 failed + cooldownUntil（跨重启冷却）。
//   - dayKey 来自服务端订单计数的 rTime 日历日，不使用本地 Date.now() 拍脑袋。
//   - 文件缺失/损坏时 fail-closed：写入当天 quarantine 标记并跳过请求；
//     服务端日键变化（新的一天）自动清空旧日记录与 quarantine。

import fs from "node:fs";
import path from "node:path";

export const ORDER_MILESTONE_LEDGER_STATE_VERSION = 1;
export const ORDER_MILESTONE_STATE_ENV_KEY = "ORDER_MILESTONE_STATE_PATH";
const PROFILE_ID_PATTERN = /^[A-Za-z0-9._-]+$/;
const DAY_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIER_STATUSES = new Set(["pending", "claimed", "failed"]);

function isPlainObject(value) {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function finiteTarget(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

/** 状态文件路径：优先显式 statePath，其次由 PROFILE_SETTINGS_PATH 推导 runtime/system/order-milestone-rewards。 */
export function resolveOrderMilestoneStatePath({ statePath, settingsPath, profileId } = {}) {
  if (statePath) return path.resolve(String(statePath));
  if (!settingsPath) return null;
  const normalizedProfileId = String(profileId || "default").trim();
  if (!normalizedProfileId || !PROFILE_ID_PATTERN.test(normalizedProfileId)) {
    throw new TypeError("Invalid order milestone reward profile id");
  }
  const runtimeDir = path.dirname(path.dirname(path.resolve(String(settingsPath))));
  return path.join(runtimeDir, "system", "order-milestone-rewards", `${normalizedProfileId}.json`);
}

export function createEmptyOrderMilestoneLedger(profileId = null) {
  return {
    version: ORDER_MILESTONE_LEDGER_STATE_VERSION,
    profileId: profileId ? String(profileId) : null,
    dayKey: null,
    blocked: false,
    tiers: {},
    updatedAt: null,
  };
}

function normalizeTierEntry(raw) {
  if (!isPlainObject(raw) || !TIER_STATUSES.has(raw.status)) return null;
  const cooldownNumber = Number(raw.cooldownUntil);
  return {
    status: raw.status,
    at: typeof raw.at === "string" && raw.at ? raw.at : null,
    cooldownUntil: Number.isFinite(cooldownNumber) && cooldownNumber > 0 ? cooldownNumber : null,
    error: typeof raw.error === "string" && raw.error ? raw.error.slice(0, 300) : null,
  };
}

/** 规范化并校验账本；结构非法返回 null（调用方按损坏 fail-closed 处理）。 */
export function normalizeOrderMilestoneLedger(raw, { profileId = null } = {}) {
  if (!isPlainObject(raw)) return null;
  if (raw.version !== ORDER_MILESTONE_LEDGER_STATE_VERSION) return null;
  if (raw.dayKey != null && (typeof raw.dayKey !== "string" || !DAY_KEY_PATTERN.test(raw.dayKey))) return null;
  if (!isPlainObject(raw.tiers)) return null;
  const tiers = {};
  for (const [key, value] of Object.entries(raw.tiers)) {
    const target = finiteTarget(key);
    const entry = normalizeTierEntry(value);
    if (target == null || !entry) return null;
    tiers[String(target)] = entry;
  }
  const normalizedProfileId = profileId != null ? String(profileId) : (raw.profileId != null ? String(raw.profileId) : null);
  return {
    version: ORDER_MILESTONE_LEDGER_STATE_VERSION,
    profileId: normalizedProfileId,
    dayKey: raw.dayKey ?? null,
    blocked: raw.blocked === true,
    tiers,
    updatedAt: typeof raw.updatedAt === "string" && raw.updatedAt ? raw.updatedAt : null,
  };
}

/** 读取账本；不存在 exists=false；读取失败或内容非法 corrupted=true（状态为空，由调用方 fail-closed）。 */
export function loadOrderMilestoneLedger({ fileSystem = fs, statePath, profileId = null } = {}) {
  const empty = createEmptyOrderMilestoneLedger(profileId);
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
    const normalized = normalizeOrderMilestoneLedger(parsed, { profileId: profileId ?? parsed?.profileId ?? null });
    if (!normalized) return { state: empty, corrupted: true, exists: true };
    return { state: normalized, corrupted: false, exists: true };
  } catch {
    return { state: empty, corrupted: true, exists: true };
  }
}

/** 原子写账本（tmp + rename）；返回是否成功。 */
export function saveOrderMilestoneLedger({ fileSystem = fs, statePath, state } = {}) {
  if (!statePath) return false;
  const normalized = normalizeOrderMilestoneLedger(state);
  if (!normalized) return false;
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

export function trySaveOrderMilestoneLedger({ fileSystem = fs, statePath, state, warn = () => {} } = {}) {
  const ok = saveOrderMilestoneLedger({ fileSystem, statePath, state });
  if (!ok) warn({ step: "orderMilestoneLedgerSaveFailed", statePath: statePath || null });
  return ok;
}

/** 当天不可信账本的隔离标记：当天不再发任何请求，直到服务端日键进入下一天。 */
export function quarantineOrderMilestoneLedger({ profileId = null, dayKey = null, at = null } = {}) {
  return {
    ...createEmptyOrderMilestoneLedger(profileId),
    dayKey: dayKey || null,
    blocked: true,
    updatedAt: typeof at === "string" ? at : null,
  };
}

/** 对齐服务端日键：换日清空旧日档位与隔离；dayKey 未知时保持原样（调用方不得用旧日缓存否定今天）。 */
export function alignOrderMilestoneLedgerDay(ledger, { dayKey, at = null } = {}) {
  const current = normalizeOrderMilestoneLedger(ledger) || createEmptyOrderMilestoneLedger();
  if (!dayKey || !DAY_KEY_PATTERN.test(String(dayKey))) return { state: current, changed: false };
  if (current.dayKey === dayKey) return { state: current, changed: false };
  return {
    state: {
      ...current,
      dayKey,
      blocked: false,
      tiers: {},
      updatedAt: typeof at === "string" ? at : current.updatedAt,
    },
    changed: true,
  };
}

export function beginOrderMilestonePending(ledger, { target, at = null } = {}) {
  const current = normalizeOrderMilestoneLedger(ledger) || createEmptyOrderMilestoneLedger();
  const normalizedTarget = finiteTarget(target);
  if (normalizedTarget == null) return current;
  return {
    ...current,
    tiers: {
      ...current.tiers,
      [String(normalizedTarget)]: { status: "pending", at: typeof at === "string" ? at : null, cooldownUntil: null, error: null },
    },
    updatedAt: typeof at === "string" ? at : current.updatedAt,
  };
}

export function applyOrderMilestoneClaimSuccess(ledger, { target, at = null } = {}) {
  const current = normalizeOrderMilestoneLedger(ledger) || createEmptyOrderMilestoneLedger();
  const normalizedTarget = finiteTarget(target);
  if (normalizedTarget == null) return current;
  return {
    ...current,
    tiers: {
      ...current.tiers,
      [String(normalizedTarget)]: { status: "claimed", at: typeof at === "string" ? at : null, cooldownUntil: null, error: null },
    },
    updatedAt: typeof at === "string" ? at : current.updatedAt,
  };
}

export function applyOrderMilestoneFailure(ledger, { target, atMs = Date.now(), cooldownMs = 0, error = null } = {}) {
  const current = normalizeOrderMilestoneLedger(ledger) || createEmptyOrderMilestoneLedger();
  const normalizedTarget = finiteTarget(target);
  if (normalizedTarget == null) return current;
  const at = Number.isFinite(atMs) ? atMs : Date.now();
  const cooldown = Number.isFinite(cooldownMs) && cooldownMs > 0 ? cooldownMs : 0;
  return {
    ...current,
    tiers: {
      ...current.tiers,
      [String(normalizedTarget)]: {
        status: "failed",
        at: new Date(at).toISOString(),
        cooldownUntil: cooldown > 0 ? at + cooldown : null,
        error: typeof error === "string" && error ? error.slice(0, 300) : null,
      },
    },
    updatedAt: new Date(at).toISOString(),
  };
}

/** 服务端 recvIds 是权威：已列出的档位写入 claimed（清掉旧 pending/failed 冷却）。 */
export function applyServerConfirmedOrderMilestoneClaims(ledger, { recvIds = [], dayKey = null, at = null } = {}) {
  const current = normalizeOrderMilestoneLedger(ledger) || createEmptyOrderMilestoneLedger();
  if (!dayKey || current.dayKey !== dayKey) return { state: current, changed: false };
  const confirmed = new Set((Array.isArray(recvIds) ? recvIds : []).map(finiteTarget).filter((id) => id != null));
  let changed = false;
  const tiers = { ...current.tiers };
  for (const target of confirmed) {
    const existing = tiers[String(target)];
    if (existing?.status === "claimed") continue;
    tiers[String(target)] = { status: "claimed", at: typeof at === "string" ? at : existing?.at ?? null, cooldownUntil: null, error: null };
    changed = true;
  }
  if (!changed) return { state: current, changed: false };
  return { state: { ...current, tiers, updatedAt: typeof at === "string" ? at : current.updatedAt }, changed: true };
}

/** 当前服务端日下被本地账本挡住（不发请求）的档位：claimed/pending 或失败冷却未到期。 */
export function getOrderMilestoneLedgerBlockedTargets(ledger, { dayKey = null, nowMs = Date.now() } = {}) {
  const blocked = new Set();
  const current = normalizeOrderMilestoneLedger(ledger);
  if (!current || !dayKey || current.dayKey !== dayKey || current.blocked) return blocked;
  for (const [target, entry] of Object.entries(current.tiers)) {
    const targetNumber = finiteTarget(target);
    if (targetNumber == null) continue;
    if (entry.status === "claimed" || entry.status === "pending") {
      blocked.add(targetNumber);
      continue;
    }
    if (entry.status === "failed" && (entry.cooldownUntil == null || entry.cooldownUntil > nowMs)) {
      blocked.add(targetNumber);
    }
  }
  return blocked;
}
