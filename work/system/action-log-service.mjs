/**
 * 账号操作日志服务：读取 runtime/logs/<profileId>/auto-plant-*.log 最近若干文件，
 * 解析成“给人看的执行动作时间线”，供 GET /api/profiles/:id/action-log 使用。
 *
 * 接口契约（阶段 2 由 server.mjs 暴露）：
 *   GET /api/profiles/:id/action-log?limit=200&includeChecks=0
 *   → {
 *       profileId, generatedAt, includeChecks, limit,
 *       entries: [{
 *         key, at, atText, timeText, cycle, kind, kindText,
 *         label, target, status: "ok"|"error"|"skipped", statusText,
 *         check, effects, effectsText, error, raw, rawTruncated,
 *       }],
 *       truncated, totalEntries, files: [{ name, size, updatedAt }], revision,
 *     }
 *
 * 约束：只读、无写入；按文件 stamp 做条目级缓存，避免每 5 秒轮询都重解析整份日志。
 */
import fs from "node:fs/promises";
import path from "node:path";

import { buildActionLogEntries } from "./action-log-describe.mjs";
import { inferBlockTimestamps, parseLogBlocks, parseLogFileNameMs } from "./action-log-parse.mjs";
import { createPrivacyRedactor, maskUid } from "./privacy-redaction.mjs";

const DEFAULT_LIMIT = 200;
const MAX_LIMIT = 500;
const DEFAULT_FILE_LIMIT = 2;
const MAX_FILE_LIMIT = 4;
const MAX_BYTES_PER_FILE = 4 * 1024 * 1024;
const RAW_TEXT_PAYLOAD_MAX = 1200;
const ENTRY_CACHE_MAX_FILES = 8;
const LOG_NAME_PATTERN = /^auto-plant-.*\.log$/i;

const entryCache = new Map();

/** 列出账号日志文件（按最后写入时间倒序，最新在前）。 */
export async function listActionLogFiles(logDir, options = {}) {
  const limit = clampInteger(options.limit, 1, MAX_FILE_LIMIT, DEFAULT_FILE_LIMIT);
  let entries;
  try {
    entries = await fs.readdir(logDir, { withFileTypes: true });
  } catch (err) {
    if (err?.code === "ENOENT" || err?.code === "ENOTDIR") return [];
    throw err;
  }
  const files = [];
  for (const entry of entries) {
    if (!entry.isFile() || !LOG_NAME_PATTERN.test(entry.name)) continue;
    const filePath = path.join(logDir, entry.name);
    let stat;
    try {
      stat = await fs.stat(filePath);
    } catch {
      continue;
    }
    files.push({
      name: entry.name,
      path: filePath,
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      birthtimeMs: stat.birthtimeMs || 0,
      updatedAt: stat.mtime.toISOString(),
    });
  }
  files.sort((left, right) => right.mtimeMs - left.mtimeMs);
  return files.slice(0, limit);
}

/**
 * 主入口：返回某账号最近的操作日志时间线（新→旧）。
 */
export async function readProfileActionLog(options = {}) {
  const profileId = options.profileId == null ? "" : String(options.profileId);
  const logDir = options.logDir;
  const limit = clampInteger(options.limit, 1, MAX_LIMIT, DEFAULT_LIMIT);
  const fileLimit = clampInteger(options.fileLimit, 1, MAX_FILE_LIMIT, DEFAULT_FILE_LIMIT);
  const includeChecks = options.includeChecks === true
    || options.includeChecks === "1"
    || options.includeChecks === "true";
  const flowerNames = options.flowerNames && typeof options.flowerNames === "object" ? options.flowerNames : {};
  const generatedAt = typeof options.now === "function"
    ? new Date(options.now()).toISOString()
    : new Date().toISOString();
  const files = await listActionLogFiles(logDir, { limit: fileLimit });
  const contentRedactor = createPrivacyRedactor();
  if (profileId) contentRedactor.rememberSecret(profileId, maskUid(profileId));
  const entries = [];
  for (const file of [...files].reverse()) {
    const fileEntries = await loadFileEntries(file, { flowerNames });
    for (const entry of fileEntries) {
      if (entry.check && !includeChecks) continue;
      entries.push(toPayloadEntry(entry, contentRedactor));
    }
  }
  entries.sort(compareEntries);
  const totalEntries = entries.length;
  return {
    profileId,
    generatedAt,
    includeChecks,
    limit,
    entries: entries.slice(0, limit),
    truncated: totalEntries > limit,
    totalEntries,
    files: files.map((file) => ({ name: file.name, size: file.size, updatedAt: file.updatedAt })),
    revision: [
      ...files.map((file) => file.name + ":" + file.size + ":" + Math.round(file.mtimeMs)),
      "limit=" + limit,
      "includeChecks=" + (includeChecks ? 1 : 0),
    ].join("|"),
  };
}

async function loadFileEntries(file, { flowerNames }) {
  const cacheKey = [
    file.path,
    file.size,
    Math.round(file.mtimeMs),
    Math.round(file.birthtimeMs || 0),
    nameMapKey(flowerNames),
  ].join("|");
  const cached = entryCache.get(cacheKey);
  if (cached) {
    entryCache.delete(cacheKey);
    entryCache.set(cacheKey, cached);
    return cached;
  }
  const text = await readLogTail(file.path, file.size, MAX_BYTES_PER_FILE);
  const blocks = parseLogBlocks(text);
  // 复制/迁移出来的日志 birthtime 会晚于 mtime，此时以文件名为准。
  const birthtimeMs = file.birthtimeMs > 0 && file.birthtimeMs <= file.mtimeMs
    ? file.birthtimeMs
    : null;
  const startedAtMs = birthtimeMs ?? parseLogFileNameMs(file.name);
  const timestamps = inferBlockTimestamps(blocks, {
    startedAtMs,
    finishedAtMs: file.mtimeMs,
  });
  const built = buildActionLogEntries({
    blocks,
    timestamps,
    flowerNames,
    file: file.name,
  });
  rememberEntryCache(cacheKey, built);
  return built;
}

async function readLogTail(filePath, size, maxBytes) {
  const start = Math.max(0, size - maxBytes);
  const handle = await fs.open(filePath, "r");
  try {
    const length = size - start;
    const buffer = Buffer.alloc(Math.max(0, length));
    if (length > 0) await handle.read(buffer, 0, length, start);
    let text = buffer.toString("utf8");
    if (start > 0) {
      const firstBreak = text.indexOf("\n");
      text = firstBreak >= 0 ? text.slice(firstBreak + 1) : "";
    }
    return text;
  } finally {
    await handle.close();
  }
}

function rememberEntryCache(key, entries) {
  entryCache.set(key, entries);
  while (entryCache.size > ENTRY_CACHE_MAX_FILES) {
    const oldestKey = entryCache.keys().next().value;
    if (oldestKey === undefined) break;
    entryCache.delete(oldestKey);
  }
}

function toPayloadEntry(entry, contentRedactor) {
  const raw = typeof entry.raw === "string" ? entry.raw : "";
  const safeRaw = contentRedactor ? contentRedactor.redactContentText(raw, "text") : raw;
  const rawText = safeRaw.length > RAW_TEXT_PAYLOAD_MAX
    ? safeRaw.slice(0, RAW_TEXT_PAYLOAD_MAX) + "\n…（已截断）"
    : safeRaw;
  return {
    ...entry,
    raw: rawText,
    rawTruncated: entry.rawTruncated === true || rawText !== safeRaw,
  };
}

function compareEntries(left, right) {
  const leftTime = Number.isFinite(left.atMs) ? left.atMs : -Infinity;
  const rightTime = Number.isFinite(right.atMs) ? right.atMs : -Infinity;
  if (leftTime !== rightTime) return rightTime - leftTime;
  if (left.file !== right.file) return String(right.file).localeCompare(String(left.file));
  return right.index - left.index;
}

function nameMapKey(flowerNames) {
  const keys = Object.keys(flowerNames || {});
  return keys.length ? keys.length + ":" + keys[0] : "0";
}

function clampInteger(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  const integer = Math.floor(number);
  if (integer < min) return min;
  if (integer > max) return max;
  return integer;
}

/** 供测试使用：清空条目缓存。 */
export function clearActionLogCache() {
  entryCache.clear();
}
