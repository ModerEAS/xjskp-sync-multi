import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { isCanonicalProfileSettingsId } from "./profile-settings-protocol.mjs";
import { readServerLock } from "./runtime-lock.mjs";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { getActivePrivacyPathname, getActivePrivacyRedactor } from "./privacy-redaction.mjs";

// 服务端通用工具：常量、HTTP 响应、路径校验、单例守卫辅助。
export const DEFAULT_PORT = 43722;
export const DEFAULT_STARTUP_CONFIRM_MS = 10000;
export const DELETE_QUIESCENCE_TIMEOUT_MS = 20000;
export const DELETE_QUIESCENCE_POLL_MS = 250;
// 删除账号期间的单步等待上限。删除操作会占用该 profile 的串行队列，
// 任何一步无限等待都会让 /api/profiles 等共用同一队列的接口一起卡死，
// 因此 stop、静止探测、整体协调都必须有明确超时。
export const DELETE_STOP_TIMEOUT_MS = 15000;
export const DELETE_QUIESCENCE_PROBE_TIMEOUT_MS = 5000;
export const DELETE_OPERATION_TIMEOUT_MS = 60000;
export const SESSION_EXPIRED_EXIT_CODE = 42;
export const VALIDATION_SESSION_EXPIRED_MESSAGE = "验证失败：会话已过期，请重新导入最新凭据。";
export const VALIDATION_MISSING_SERVER_MESSAGE = "验证失败：未能确认账号区服，请重新导入最新凭据。";

// 标记「本次请求未命中该路由」，用于把 handleApi 的 if 链拆成独立处理函数而不改行为。
export const NOT_HANDLED = Symbol("not-handled");

export function positiveTimeoutMs(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : fallback;
}

// 给可能永不 settle 的等待加一个明确上限；超时抛出调用方提供的错误。
export function withTimeout(promise, timeoutMs, createError) {
  if (!(timeoutMs > 0)) return Promise.resolve(promise);
  let timer = null;
  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(createError()), timeoutMs);
    timer.unref?.();
  });
  return Promise.race([Promise.resolve(promise), timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export function sendJson(res, statusCode, data, headers = {}) {
  const redactor = getActivePrivacyRedactor();
  const safeData = redactor ? redactor.redactResponse(data, getActivePrivacyPathname()) : data;
  sendText(res, statusCode, JSON.stringify(safeData), "application/json; charset=utf-8", headers);
}

export function sendProfileSettingsResult(res, result) {
  if (!result || !Number.isInteger(result.statusCode) || !result.body) {
    throw new TypeError("A profile settings service result is required");
  }
  sendJson(res, result.statusCode, result.body);
}

export function withoutProfileSettingsState(profile = {}) {
  const {
    settings,
    settingsEpoch,
    settingsRevision,
    settingsKeyRevisions,
    ...metadata
  } = profile;
  return metadata;
}

export async function isRunnerProfileActive(runner, profileId) {
  const snapshot = await (runner.snapshot ? runner.snapshot() : runner.runtime());
  if (snapshot?.activeByProfile && Object.hasOwn(snapshot.activeByProfile, profileId)) {
    return true;
  }
  return (snapshot?.activeTasks || []).some((task) => task?.profileId === profileId);
}

export function validateSystemSettingsInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw invalidSystemSettings("请求体必须是 JSON 对象");
  }
  if (!Array.isArray(body.allowedHosts)) {
    throw invalidSystemSettings("allowedHosts 必须是数组");
  }
  const allowedHosts = [];
  for (const raw of body.allowedHosts) {
    const value = String(raw ?? "").trim().toLowerCase();
    if (!value) throw invalidSystemSettings("白名单条目不能为空");
    if (value.length > 255) throw invalidSystemSettings("白名单条目过长");
    if (/[\/?#\s]/.test(value) || value.includes("://")) {
      throw invalidSystemSettings("白名单条目格式无法解析");
    }
    const colon = value.lastIndexOf(":");
    let hostName = value;
    if (colon > 0 && /^\d+$/.test(value.slice(colon + 1))) {
      const port = Number(value.slice(colon + 1));
      if (port < 1 || port > 65535) throw invalidSystemSettings("端口超出范围");
      hostName = value.slice(0, colon);
    }
    const ipv4 = hostName.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (ipv4 && ipv4.slice(1).some((part) => Number(part) > 255)) {
      throw invalidSystemSettings("IP 地址超出范围");
    }
    allowedHosts.push(value);
  }
  return { allowedHosts };
}

export function invalidSystemSettings(message) {
  const err = new Error(message);
  err.statusCode = 400;
  err.code = "INVALID_SYSTEM_SETTINGS";
  return err;
}

export function sendText(res, statusCode, text, type, headers = {}) {
  res.writeHead(statusCode, {
    "content-type": type,
    "cache-control": "no-store",
    ...headers,
  });
  res.end(text);
}

export function sendNotModified(res, etag) {
  res.writeHead(304, {
    "cache-control": "no-store",
    etag,
  });
  res.end();
}

export async function buildProfileStatusRevision({ profileId, gardenStatusPath, orderStatusPath }) {
  const [garden, order] = await Promise.all([
    statusFileSignature(gardenStatusPath),
    statusFileSignature(orderStatusPath),
  ]);
  return createHash("sha256")
    .update(JSON.stringify({ profileId, garden, order }))
    .digest("hex");
}

export async function statusFileSignature(filePath) {
  try {
    const stat = await fs.stat(filePath);
    return {
      size: stat.size,
      mtimeMs: stat.mtimeMs,
    };
  } catch (error) {
    if (error?.code === "ENOENT") return { missing: true };
    return { error: error?.code || "STAT_FAILED" };
  }
}

export function requestEtagMatches(header, etag) {
  return String(header || "")
    .split(",")
    .map((value) => value.trim())
    .some((value) => value === etag || value === `W/${etag}` || value === "*");
}

export function sendBuffer(res, statusCode, content, type) {
  res.writeHead(statusCode, {
    "content-type": type,
    "cache-control": "no-store",
  });
  res.end(content);
}

export function contentType(filePath) {
  if (filePath.endsWith(".html")) return "text/html; charset=utf-8";
  if (filePath.endsWith(".css")) return "text/css; charset=utf-8";
  if (filePath.endsWith(".js")) return "text/javascript; charset=utf-8";
  if (filePath.endsWith(".svg")) return "image/svg+xml";
  if (filePath.endsWith(".json")) return "application/json; charset=utf-8";
  if (filePath.endsWith(".log")) return "text/plain; charset=utf-8";
  return "application/octet-stream";
}

export function uniqueProfileIds(profileIds = []) {
  if (!Array.isArray(profileIds)) return [];
  return Array.from(new Set(profileIds.map((id) => validateCanonicalProfileId(id))));
}

export function decodeCanonicalProfileId(value) {
  return validateCanonicalProfileId(
    decodePathComponent(value, "Invalid profile id encoding"),
  );
}

export function validateCanonicalProfileId(value) {
  const profileId = String(value || "");
  if (!isCanonicalProfileSettingsId(profileId)) {
    const error = invalidPathParameter("Profile ID must already be in canonical form");
    error.code = "INVALID_PROFILE_ID_CANONICAL_FORM";
    throw error;
  }
  return profileId;
}

export function decodePathComponent(value, message) {
  try {
    return decodeURIComponent(value);
  } catch {
    throw invalidPathParameter(message);
  }
}

export function resolveWithinRoot(rootDir, ...segments) {
  const root = path.resolve(rootDir);
  const candidate = path.resolve(root, ...segments);
  const relative = path.relative(root, candidate);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw invalidPathParameter("Resolved path escapes its configured root");
  }
  return candidate;
}

export function invalidPathParameter(message) {
  const err = new Error(message);
  err.statusCode = 400;
  err.code = "INVALID_PATH_PARAMETER";
  return err;
}

export function listenWithFallback(server, preferredPort, listenHost = "127.0.0.1") {
  return new Promise((resolve, reject) => {
    let candidate = Number(preferredPort);
    if (!Number.isInteger(candidate) || candidate < 0) candidate = DEFAULT_PORT;
    const maxPort = candidate + 30;
    const tryListen = () => {
      server.once("error", onError);
      // 默认只监听 IPv4 回环（127.0.0.1）；局域网/双栈监听必须由使用方通过 listenHost 显式开启。
      server.listen(candidate, listenHost, () => {
        server.off("error", onError);
        resolve(server.address().port);
      });
    };
    const onError = (err) => {
      server.off("error", onError);
      if (err.code === "EADDRINUSE" && candidate > 0 && candidate < maxPort) {
        candidate += 1;
        tryListen();
        return;
      }
      reject(err);
    };
    tryListen();
  });
}

export async function inspectDiscoveryOwner({ runtimeDir, rootDir, identity, timeoutMs }) {
  const lock = await readServerLock(runtimeDir);
  const discoveryPort = Number(lock?.port);
  if (!lock || !Number.isInteger(discoveryPort) || discoveryPort < 1 || discoveryPort > 65535) {
    return null;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`http://127.0.0.1:${discoveryPort}/api/health`, {
      signal: controller.signal,
      ...(lock.discoveryToken ? { headers: { "x-xjskp-discovery-token": String(lock.discoveryToken) } } : {}),
    });
    if (!response.ok) return null;
    const health = await response.json();
    if (Number(health?.pid) !== Number(lock.pid) || Number(health?.port) !== discoveryPort) {
      return null;
    }

    if (Number(lock.version) === 1) {
      if (!sameConfiguredPath(lock.rootDir, rootDir)) return null;
      if (health.runtimeDir && !sameConfiguredPath(health.runtimeDir, runtimeDir)) return null;
      return {
        status: "legacy",
        healthy: true,
        version: 1,
        pid: Number(lock.pid),
        port: discoveryPort,
        rootDir: lock.rootDir,
      };
    }

    if (Number(lock.version) !== 2 || Number(health?.version) !== 2) return null;
    if (!lock.instanceId || lock.instanceId !== health.instanceId) return null;
    if (lock.canonicalRuntimeDir !== identity.canonicalRuntimeDir) return null;
    if (health.canonicalRuntimeDir !== identity.canonicalRuntimeDir) return null;
    if (lock.guardName !== identity.guardName || health.guardName !== identity.guardName) return null;
    if (lock.lifecycle !== health.lifecycle) return null;
    return {
      status: lock.lifecycle === "ready" ? "ready" : lock.lifecycle,
      healthy: true,
      version: 2,
      instanceId: lock.instanceId,
      pid: Number(lock.pid),
      port: discoveryPort,
      lifecycle: lock.lifecycle,
      canonicalRuntimeDir: lock.canonicalRuntimeDir,
      guardName: lock.guardName,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export function throwIfLegacyOwner(owner) {
  if (owner?.status !== "legacy") return;
  const error = new Error("A legacy server is still running for this runtimeDir; stop it before starting v2");
  error.code = "SYSTEM_SERVER_LEGACY_OWNER_RUNNING";
  error.owner = owner;
  throw error;
}

export function throwIfVerifiedOwner(owner) {
  throwIfLegacyOwner(owner);
  if (owner?.status === "ready" && Number(owner.version) === 2) {
    const error = new Error("A server already owns this runtimeDir");
    error.code = "SYSTEM_SERVER_ALREADY_RUNNING";
    error.owner = owner;
    throw error;
  }
  if (owner?.healthy) {
    const error = new Error("Another server is active but its singleton ownership is unresolved");
    error.code = "SYSTEM_SERVER_SINGLETON_UNRESOLVED";
    error.owner = owner;
    throw error;
  }
}

export function sameConfiguredPath(left, right) {
  if (!left || !right) return false;
  if (process.platform === "win32") {
    return path.win32.normalize(String(left).replaceAll("/", "\\")).toLowerCase()
      === path.win32.normalize(String(right).replaceAll("/", "\\")).toLowerCase();
  }
  return path.resolve(String(left)) === path.resolve(String(right));
}

export function lanAccessUrls(port) {
  const urls = [];
  for (const infos of Object.values(os.networkInterfaces())) {
    for (const info of infos || []) {
      if (info.family === "IPv4" && !info.internal) {
        urls.push(`http://${info.address}:${port}/`);
      }
    }
  }
  return urls;
}

export function openBrowser(url) {
  if (process.platform === "win32") {
    spawn("cmd", ["/c", "start", "", url], {
      detached: true,
      stdio: "ignore",
    }).unref();
  }
}
