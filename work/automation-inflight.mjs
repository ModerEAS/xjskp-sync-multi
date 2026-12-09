// 在途请求记录：让「请求已经发出去、结果还不知道」这件事有据可查。
//
// 为什么需要：停止 / 崩溃 / 强杀可能正好发生在「请求已发给服务端、回包还没处理完」之间。
// 服务端可能已经执行（发了奖励、提交了订单），而本地账本还没记上。下次启动必须知道
// 「上次有个请求可能没记全」，并且按「已尝试、结果未知、绝不重发」处理——宁可漏一次，
// 不能被服务端当成异常重复请求。
//
// 安全约束：本模块只写接口名 + 参数指纹（sha256）与时间/进程号，
//   **绝不写 token、绝不写请求参数原文**，避免把凭据落到磁盘上。
//
// 位置约定（沿用 runtime/system 目录，见 work/system/runtime-lock.mjs:24-26）：
//   进行中：<runtimeDir>/system/inflight/<profileId>.json
//   归档：  <runtimeDir>/system/inflight/recovered/<profileId>-<归档时间>.json

import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export const INFLIGHT_VERSION = 1;

// 超过这个年龄的「sent」记录不再算「有动作在途」：防止上次崩溃留下的旧文件让停止永远等满。
export const INFLIGHT_FRESH_MS = 120_000;

const INFLIGHT_DIR_NAME = "inflight";
const RECOVERED_DIR_NAME = "recovered";

export function inflightDir(runtimeDir) {
  return path.join(runtimeDir, "system", INFLIGHT_DIR_NAME);
}

export function inflightHistoryDir(runtimeDir) {
  return path.join(inflightDir(runtimeDir), RECOVERED_DIR_NAME);
}

export function safeProfileFileName(profileId) {
  const safe = String(profileId ?? "").replace(/[^A-Za-z0-9._-]/g, "_");
  return safe || "default";
}

export function inflightPath(runtimeDir, profileId) {
  return path.join(inflightDir(runtimeDir), `${safeProfileFileName(profileId)}.json`);
}

// 从停止标记文件反推 runtimeDir：<runtimeDir>/status/<profileId>/team-order-stop.json
// 自动化子进程拿不到 runtimeDir，但有 TEAM_ORDER_STOP_PATH，用这个函数在补丁里换算。
export function inflightRuntimeDirFromStopPath(stopPath) {
  if (!stopPath) return null;
  const statusDir = path.dirname(path.resolve(String(stopPath)));
  return path.dirname(path.dirname(statusDir));
}

// 参数指纹：只用于「同一次调用是不是同一条请求」的对账，不可反推出参数。
export function fingerprintInflightArgs(value) {
  try {
    const text = stableStringify(value);
    return `sha256:${crypto.createHash("sha256").update(text).digest("hex")}`;
  } catch {
    return "sha256:unavailable";
  }
}

function stableStringify(value, depth = 0) {
  if (depth > 8) return '"[depth-limit]"';
  if (value === undefined) return '"[undefined]"';
  if (value === null || typeof value === "number" || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (typeof value === "string") {
    return JSON.stringify(value.length > 200 ? `${value.slice(0, 40)}…${value.length}` : value);
  }
  if (value instanceof Error) return JSON.stringify({ error: value.message });
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item, depth + 1)).join(",")}]`;
  }
  if (typeof value === "object") {
    const keys = Object.keys(value).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key], depth + 1)}`).join(",")}}`;
  }
  return '"[unserializable]"';
}

export async function beginInflight(filePath, options = {}) {
  const now = options.now || (() => new Date());
  const record = {
    version: INFLIGHT_VERSION,
    profileId: String(options.profileId ?? ""),
    iface: String(options.iface ?? ""),
    argFingerprint: fingerprintInflightArgs(options.arg),
    pid: Number(options.pid) || process.pid,
    startedAt: now().toISOString(),
    phase: "sent",
  };
  await writeJsonAtomic(filePath, record);
  return record;
}

export async function settleInflight(filePath, options = {}) {
  const now = options.now || (() => new Date());
  const current = await readInflight(filePath);
  if (!current || current.invalid) return false;
  const record = {
    ...current,
    phase: "settled",
    settledAt: now().toISOString(),
    ok: options.ok !== false,
  };
  await writeJsonAtomic(filePath, record);
  return true;
}

export async function clearInflight(filePath) {
  await fs.rm(filePath, { force: true });
}

export async function readInflight(filePath) {
  let text;
  try {
    text = await fs.readFile(filePath, "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
  let record;
  try {
    record = JSON.parse(text);
  } catch {
    return { invalid: true, reason: "malformed-json" };
  }
  if (!isValidInflightRecord(record)) return { invalid: true, reason: "invalid-contract" };
  return record;
}

function isValidInflightRecord(record) {
  return Boolean(
    record
    && typeof record === "object"
    && Number(record.version) === INFLIGHT_VERSION
    && typeof record.profileId === "string"
    && record.profileId
    && typeof record.iface === "string"
    && record.iface
    && typeof record.startedAt === "string"
    && Number.isFinite(Date.parse(record.startedAt))
    && (record.phase === "sent" || record.phase === "settled"),
  );
}

export async function readInflightFreshness(filePath, options = {}) {
  const now = options.now || (() => new Date());
  const freshMs = Number(options.freshMs ?? INFLIGHT_FRESH_MS);
  const record = await readInflight(filePath);
  if (!record) return { exists: false, fresh: false, record: null };
  if (record.invalid) return { exists: true, fresh: false, record: null };
  const startedMs = Date.parse(record.startedAt);
  const ageMs = now().getTime() - startedMs;
  const fresh = record.phase === "sent" && Number.isFinite(ageMs) && ageMs <= freshMs;
  return { exists: true, fresh, record };
}

// 下次启动时调用：把上次残留的「结果未知」记录归档并返回，原文件删除（只提示一次）。
// 绝不补发、绝不改任何账本；各领取模块仍以服务端账本为准（见 task-54 的分工）。
export async function recoverInflight(options = {}) {
  const runtimeDir = options.runtimeDir;
  const profileId = options.profileId;
  const now = options.now || (() => new Date());
  if (!runtimeDir || !profileId) return null;
  const filePath = inflightPath(runtimeDir, profileId);
  const record = await readInflight(filePath);
  if (!record) return null;

  const nowDate = now();
  const archivedAt = nowDate.toISOString();
  const historyDir = inflightHistoryDir(runtimeDir);
  const archivedPath = path.join(
    historyDir,
    `${safeProfileFileName(profileId)}-${archiveStamp(nowDate)}.json`,
  );
  let archivedTo = null;
  let archiveError = null;
  try {
    await fs.mkdir(historyDir, { recursive: true });
    await fs.copyFile(filePath, archivedPath);
    archivedTo = archivedPath;
  } catch (error) {
    archiveError = error?.message || String(error);
  }
  await fs.rm(filePath, { force: true }).catch(() => {});

  if (record.invalid) {
    return {
      invalid: true,
      profileId,
      reason: record.reason || "invalid-contract",
      archivedAt,
      archivedTo,
      archiveError,
      ageMs: null,
    };
  }
  const startedMs = Date.parse(record.startedAt);
  return {
    ...record,
    profileId: record.profileId || profileId,
    archivedAt,
    archivedTo,
    archiveError,
    ageMs: Number.isFinite(startedMs) ? nowDate.getTime() - startedMs : null,
  };
}

export async function summarizeInflightRecovery(runtimeDir, options = {}) {
  const dir = inflightHistoryDir(runtimeDir);
  const limit = Math.max(1, Number(options.limit) || 5);
  let names = [];
  try {
    names = (await fs.readdir(dir)).filter((name) => name.endsWith(".json")).sort();
  } catch (error) {
    if (error?.code === "ENOENT") return { count: 0, last: null, dir };
    throw error;
  }
  if (!names.length) return { count: 0, last: null, dir };
  const latestName = names[names.length - 1];
  const latestPath = path.join(dir, latestName);
  let last = null;
  try {
    const [text, stat] = await Promise.all([
      fs.readFile(latestPath, "utf8"),
      fs.stat(latestPath),
    ]);
    const record = JSON.parse(text);
    last = {
      profileId: record?.profileId ?? null,
      iface: record?.iface ?? null,
      phase: record?.phase ?? null,
      startedAt: record?.startedAt ?? null,
      ok: record?.ok ?? null,
      archivedAt: stat.mtime.toISOString(),
      file: latestName,
    };
  } catch {
    last = { profileId: null, iface: null, phase: null, startedAt: null, ok: null, archivedAt: null, file: latestName };
  }
  return { count: names.length, last, dir };
}

function archiveStamp(date) {
  return date.toISOString().replaceAll(":", "-").replaceAll(".", "-");
}

async function writeJsonAtomic(filePath, record) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
  await fs.writeFile(temporaryPath, `${JSON.stringify(record, null, 2)}\n`, "utf8");
  try {
    await fs.rename(temporaryPath, filePath);
  } catch (error) {
    await fs.rm(temporaryPath, { force: true }).catch(() => {});
    throw error;
  }
}
