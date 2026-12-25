// 领取类请求「确定已领」终态的本地去重账本（数据层，无请求逻辑）。
//
// 用途：服务端明确返回已领取（例如邮件 $mail_hasPicked、周任务 taskMission_1已领取）后，
// 同一稳定键不应在 10 分钟冷却到期或进程重启后再次发送。这里只保存 SHA-256 哈希，
// 不保存 mailKey / taskId 等原始 ID；文件按既有 runtime/system/<dir>/<profileId>.json 约定放置。
//
// 约束：
//   - 账本缺失 = 首次运行，视为空集合；损坏/不可读 = 回退原冷却行为（不阻断其他领取、不覆盖损坏文件）。
//   - 写入失败返回 ok:false，调用方不得把它当成已持久化；本进程仍可由调用方用内存终态兜底。
//   - 不做删除/过期：周任务把周起始时间编进哈希原键，日期变化后旧条目自然失效。

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const CLAIM_TERMINAL_LEDGER_VERSION = 1;
const HASH_PATTERN = /^[0-9a-f]{64}$/;
const PROFILE_ID_PATTERN = /^[A-Za-z0-9._-]+$/;

/** 把领域内稳定键（已含作用域）变成只可去重、不可还原的存储键。 */
export function hashClaimTerminalKey(rawKey) {
  return crypto.createHash("sha256").update(String(rawKey), "utf8").digest("hex");
}

/** 状态文件路径：优先显式 statePath；其次由 PROFILE_SETTINGS_PATH 推导 runtime/system/<dirName>。 */
export function resolveClaimTerminalStatePath({ statePath, settingsPath, profileId, dirName } = {}) {
  if (statePath) return path.resolve(String(statePath));
  if (!settingsPath || !dirName) return null;
  const normalizedProfileId = String(profileId || "default").trim();
  if (!normalizedProfileId || !PROFILE_ID_PATTERN.test(normalizedProfileId)) {
    throw new TypeError("Invalid terminal claim profile id");
  }
  const runtimeDir = path.dirname(path.dirname(path.resolve(String(settingsPath))));
  return path.join(runtimeDir, "system", String(dirName), `${normalizedProfileId}.json`);
}

function invalidLedger(error = "invalid") {
  return { ok: false, enabled: true, exists: true, hashes: new Set(), error };
}

/** 读取账本：缺失=空；结构非法/不可读=ok:false（不回写、不阻断原流程）。 */
export function loadClaimTerminalLedger(statePath) {
  if (!statePath) return { ok: true, enabled: false, exists: false, hashes: new Set(), error: null };
  let text;
  try {
    text = fs.readFileSync(statePath, "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") {
      return { ok: true, enabled: true, exists: false, hashes: new Set(), error: null };
    }
    return invalidLedger("read-failed");
  }
  try {
    const parsed = JSON.parse(text);
    if (!parsed || parsed.version !== CLAIM_TERMINAL_LEDGER_VERSION || !Array.isArray(parsed.entries)) {
      return invalidLedger("invalid");
    }
    const hashes = new Set();
    for (const entry of parsed.entries) {
      if (typeof entry !== "string" || !HASH_PATTERN.test(entry)) return invalidLedger("invalid");
      hashes.add(entry);
    }
    return { ok: true, enabled: true, exists: true, hashes, error: null };
  } catch {
    return invalidLedger("invalid");
  }
}

/** 原子写账本（临时文件 + rename）；只写 version/entries/updatedAt，不写原始 ID。 */
export function saveClaimTerminalLedger(statePath, hashes, { nowMs = Date.now() } = {}) {
  if (!statePath) return { ok: false, error: "no-path" };
  const entries = [...hashes].filter((entry) => typeof entry === "string" && HASH_PATTERN.test(entry)).sort();
  const payload = JSON.stringify({
    version: CLAIM_TERMINAL_LEDGER_VERSION,
    entries,
    updatedAt: new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString(),
  }, null, 2) + "\n";
  const tempPath = `${statePath}.${process.pid}.${Date.now()}.${crypto.randomBytes(3).toString("hex")}.tmp`;
  try {
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(tempPath, payload, "utf8");
    fs.renameSync(tempPath, statePath);
    return { ok: true, error: null };
  } catch (error) {
    try { fs.rmSync(tempPath, { force: true }); } catch {}
    return { ok: false, error: String(error?.code || "write-failed") };
  }
}

/** 重新读盘合并一条哈希后再原子写；损坏账本绝不覆盖。 */
export function appendClaimTerminalHash(statePath, hash, { nowMs = Date.now() } = {}) {
  if (!statePath) return { ok: false, error: "no-path" };
  if (typeof hash !== "string" || !HASH_PATTERN.test(hash)) return { ok: false, error: "invalid-hash" };
  const loaded = loadClaimTerminalLedger(statePath);
  if (!loaded.ok) return { ok: false, error: loaded.error || "invalid" };
  const hashes = new Set(loaded.hashes);
  hashes.add(hash);
  return saveClaimTerminalLedger(statePath, hashes, { nowMs });
}

/**
 * 每次领取前打开的终态去重存储视图。
 * - status: ready（可读可写）/ disabled（无路径）/ invalid / unreadable / path-invalid
 * - has(rawKey)：只读已落盘哈希；record(rawKey)：落盘成功后加入本视图，失败不伪装成功。
 */
export function createTerminalClaimStore({
  statePath,
  settingsPath,
  profileId,
  dirName,
  env = process.env,
} = {}) {
  let resolved = null;
  let status = "disabled";
  let error = null;
  let hashes = new Set();
  let recordNowMs = Date.now();
  try {
    if (statePath !== undefined) {
      resolved = statePath ? path.resolve(String(statePath)) : null;
    } else {
      resolved = resolveClaimTerminalStatePath({
        settingsPath: settingsPath ?? env.PROFILE_SETTINGS_PATH ?? null,
        profileId: profileId ?? env.PROFILE_ID ?? null,
        dirName,
      });
    }
  } catch {
    status = "path-invalid";
    error = "path-invalid";
  }
  if (status !== "path-invalid" && resolved) {
    const loaded = loadClaimTerminalLedger(resolved);
    if (loaded.ok) {
      status = "ready";
      hashes = new Set(loaded.hashes);
    } else {
      status = loaded.error === "invalid" ? "invalid" : "unreadable";
      error = loaded.error || "invalid";
    }
  }
  return {
    get enabled() { return Boolean(resolved); },
    get status() { return status; },
    get error() { return error; },
    get path() { return resolved; },
    get size() { return hashes.size; },
    has(rawKey) { return hashes.has(hashClaimTerminalKey(rawKey)); },
    hasHash(hash) { return hashes.has(hash); },
    record(rawKey, { nowMs } = {}) {
      const hash = hashClaimTerminalKey(rawKey);
      if (status !== "ready") return { ok: false, hash, error: error || status };
      const saved = appendClaimTerminalHash(resolved, hash, { nowMs: nowMs ?? recordNowMs });
      if (saved.ok) hashes.add(hash);
      return { ok: saved.ok, hash, error: saved.error || null };
    },
    snapshotHashes() { return [...hashes]; },
  };
}
