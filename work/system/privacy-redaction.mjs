// 响应隐私脱敏：服务端下发前统一做字段白名单、账号/UID/路径遮掩，并给需要路由的档案 id 发不透明句柄。
import crypto from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";

export const privacyStorage = new AsyncLocalStorage();

export const HIDDEN_LOG_TEXT = "[日志原文已隐藏]";
export const HIDDEN_PATH_TEXT = "<本机目录>/…/";
export const HIDDEN_VALUE_TEXT = "[已脱敏]";

export function maskUid(value) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  if (text.length <= 4) return "****";
  return "****" + text.slice(-4);
}

export function maskPersonalString(value) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  if (/^[0-9A-Za-z_-]+$/.test(text) && /\d/.test(text)) return maskUid(text);
  if (text.length <= 2) return "****";
  return "****" + text.slice(-1);
}

export function maskPath(value) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  const parts = text.split(/[\\/]+/).filter(Boolean);
  const rawBase = parts.length ? parts[parts.length - 1] : "";
  const base = String(rawBase)
    .replace(/\d{8,}/g, (digits) => maskUid(digits))
    .replace(/[^A-Za-z0-9_.\-\u4e00-\u9fa5*]/g, "_")
    .slice(0, 80);
  return HIDDEN_PATH_TEXT + (base || "文件");
}

export function maskLogTail(value) {
  return value ? HIDDEN_LOG_TEXT : "";
}

const PROFILE_KEYS = new Set([
  "id", "label", "pcUserId", "createdAt", "updatedAt", "lastValidatedAt",
  "serverIdx", "serverText", "hasCredentials", "missingFields", "settings",
  "settingsEpoch", "settingsRevision", "settingsKeyRevisions",
  "runtimeSyncStatus", "settingsStateError",
]);

const DROP_KEYS = new Set([
  "raw", "logTail", "pageUrl", "stdout", "stderr", "output", "tail", "stack",
  "secrets", "credentials", "credentialText", "env", "envVars", "environment",
  "qrCode", "qrData", "qrPayload", "qrContent", "qrUrl", "commandLine", "args", "discoveryToken",
]);

const PLACEHOLDER_KEYS = new Set(["cwd", "workdir", "workingDirectory"]);

const SECRET_KEY_PATTERN = /(token|secret|cookie|credential|password|passwd|authorization|api[-_]?key|private[-_]?key)/i;
const PATH_KEY_PATTERN = /(path|paths|dir|dirs|directory|folder)$/i;
const ID_KEY_PATTERN = /^(uid|guid|userid|accountid|historyaccountid|flowercurrencyhistoryaccountid|laboruid|playeruid|targetuid|frienduid|owneruid|memberuid|gameuid|roleid|openid|unionid|pcuserid)$/i;
const NAME_KEY_PATTERN = /^(nickname|laborNickname|laborDisplayText|playername|rolename|accountname|charactername|customername|friendname|ownername|membername|realname|displayname)$/i;
const PHONE_KEY_PATTERN = /^(phone|mobile|telephone|tel)$/i;

const ABSOLUTE_PATH_TEXT_PATTERNS = [
  /file:\/\/\/[^\s"'<>]+/gi,
  /(?<![A-Za-z0-9])[A-Za-z]:[\\/][^\s"'<>|,;]+/g,
  /\\\\[^\s"'<>|,;]+/g,
  /(?:^|[\s"'(`=])\/(?:Users|home|root|tmp|var|private|opt|mnt|Volumes|workspace|srv|etc)\/[^\s"'<>|,;)]*/g,
];

export function createPrivacyRedactor(options = {}) {
  const realToHandle = new Map();
  const handleToReal = new Map();
  const replacements = new Map();
  const createHandle = options.createHandle || (() => "p-" + crypto.randomBytes(12).toString("hex"));

  function isOpaqueProfileId(value) {
    return typeof value === "string" && /^\d{8,}$/.test(value);
  }

  function handleFor(profileId) {
    const id = String(profileId ?? "");
    if (!id) return "";
    if (!isOpaqueProfileId(id)) return id;
    if (!realToHandle.has(id)) {
      const handle = createHandle();
      realToHandle.set(id, handle);
      handleToReal.set(handle, id);
    }
    const handle = realToHandle.get(id);
    rememberReplacement(id, handle);
    return handle;
  }

  function resolveProfileId(value) {
    const id = String(value ?? "");
    return handleToReal.get(id) || id;
  }

  function rememberReplacement(secret, replacement) {
    if (typeof secret !== "string" || secret.length < 2) return;
    if (secret === replacement) return;
    if (!replacements.has(secret)) replacements.set(secret, replacement);
  }

  function displayLabelFor(profile) {
    const id = String(profile?.id ?? "");
    const tail = id.replace(/\D/g, "").slice(-4) || String(profile?.pcUserId ?? "").replace(/\D/g, "").slice(-4);
    return "账号****" + (tail || "****");
  }

  function registerProfile(profile) {
    if (!profile || typeof profile !== "object") return;
    if (typeof profile.id !== "string" || !profile.id) return;
    const handle = handleFor(profile.id);
    rememberReplacement(profile.id, handle);
    if (profile.pcUserId && profile.pcUserId !== profile.id) rememberReplacement(profile.pcUserId, maskPersonalString(profile.pcUserId));
    if (profile.label && profile.label !== profile.id) rememberReplacement(profile.label, displayLabelFor(profile));
  }

  function sanitizeProfileObject(profile) {
    registerProfile(profile);
    const out = {};
    for (const key of PROFILE_KEYS) {
      if (!Object.hasOwn(profile, key)) continue;
      const value = profile[key];
      if (key === "id") out.id = handleFor(value);
      else if (key === "label") out.label = displayLabelFor(profile);
      else if (key === "pcUserId") out.pcUserId = maskPersonalString(value);
      else if (key === "settings" && value && typeof value === "object") out.settings = { ...value };
      else out[key] = redactValue(value, key);
    }
    return out;
  }

  function isProfileLike(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    if (typeof value.id !== "string" || !value.id) return false;
    if (Object.hasOwn(value, "hasCredentials") && Object.hasOwn(value, "missingFields")) return true;
    if (typeof value.pcUserId === "string" && Object.hasOwn(value, "label") && Object.hasOwn(value, "settings")) return true;
    return false;
  }

  function scrubString(value) {
    let text = String(value);
    if (!text) return text;
    const secrets = Array.from(replacements.keys()).sort((a, b) => b.length - a.length);
    for (const secret of secrets) {
      if (text.includes(secret)) text = text.split(secret).join(replacements.get(secret));
    }
    for (const pattern of ABSOLUTE_PATH_TEXT_PATTERNS) {
      text = text.replace(pattern, (match) => {
        const prefix = match.startsWith(" ") || match.startsWith("\"") || match.startsWith("'") || match.startsWith("(") || match.startsWith("`") || match.startsWith("=") ? match[0] : "";
        return prefix + maskPath(match);
      });
    }
    text = text.replace(/\b\d{14,16}\b/g, (digits) => maskUid(digits));
    return text;
  }

  function redactStatusEnvelope(value) {
    if (!value || typeof value !== "object") return value;
    const out = { ok: Boolean(value.ok), redacted: true };
    if (typeof value.errorType === "string") out.errorType = value.errorType;
    return out;
  }

  function redactLogs(value, detail) {
    if (detail) {
      if (!value || typeof value !== "object") return value;
      return {
        name: typeof value.name === "string" ? scrubString(value.name) : value.name,
        size: typeof value.size === "number" ? value.size : undefined,
        truncated: Boolean(value.truncated),
        redacted: true,
      };
    }
    if (!Array.isArray(value)) return [];
    return value.map((item) => ({
      name: item && typeof item.name === "string" ? scrubString(item.name) : "",
      size: typeof item?.size === "number" ? item.size : undefined,
      updatedAt: typeof item?.updatedAt === "string" ? item.updatedAt : undefined,
    }));
  }

  function redactValue(value, key = "", context = {}) {
    if (value === null || value === undefined) return value;
    if (typeof value === "string") {
      if (key && PATH_KEY_PATTERN.test(key)) return maskPath(value);
      if (key && PHONE_KEY_PATTERN.test(key)) return maskPersonalString(value);
      return scrubString(value);
    }
    if (typeof value !== "object") return value;
    if (Array.isArray(value)) {
      if (key === "logs") return redactLogs(value, context.logDetail === true);
      return value.map((item) => redactValue(item, key, context));
    }
    if (isProfileLike(value)) return sanitizeProfileObject(value);
    if (key === "log" && (Object.hasOwn(value, "content") || Object.hasOwn(value, "path"))) return redactLogs(value, true);
    if ((key === "gardenStatus" || key === "orderStatus") && (Object.hasOwn(value, "data") || Object.hasOwn(value, "path"))) {
      return redactStatusEnvelope(value);
    }
    const out = {};
    for (const [entryKey, entryValue] of Object.entries(value)) {
      if (DROP_KEYS.has(entryKey)) continue;
      if (entryKey === "raw" || entryKey === "logTail" || entryKey === "pageUrl") continue;
      const mappedKey = redactObjectKey(entryKey);
      if (PLACEHOLDER_KEYS.has(entryKey)) { out[mappedKey] = HIDDEN_VALUE_TEXT; continue; }
      if (SECRET_KEY_PATTERN.test(entryKey) && typeof entryValue === "string") { out[mappedKey] = entryValue ? HIDDEN_VALUE_TEXT : entryValue; continue; }
      if (ID_KEY_PATTERN.test(entryKey)) { out[mappedKey] = entryValue == null || entryValue === "" ? entryValue : maskUid(entryValue); continue; }
      if (NAME_KEY_PATTERN.test(entryKey)) { out[mappedKey] = entryValue == null || entryValue === "" ? entryValue : maskPersonalString(entryValue); continue; }
      if (PROFILE_KEYS.has(entryKey) && key === "profile") { continue; }
      out[mappedKey] = redactValue(entryValue, entryKey, context);
    }
    return out;
  }

  function redactObjectKey(key) {
    if (replacements.has(key)) return replacements.get(key);
    return key;
  }

  function collectSecrets(value, depth = 0) {
    if (!value || typeof value !== "object" || depth > 12) return;
    if (Array.isArray(value)) { for (const item of value) collectSecrets(item, depth + 1); return; }
    if (isProfileLike(value)) registerProfile(value);
    for (const [key, entry] of Object.entries(value)) {
      if (typeof entry === "string" && /^(profileId|pcUserId|accountId|historyAccountId|laborUid)$/.test(key) && /^\d{8,}$/.test(entry)) {
        rememberReplacement(entry, key === "profileId" ? handleFor(entry) : maskUid(entry));
      }
      collectSecrets(entry, depth + 1);
    }
  }

  function registerPathnameProfile(pathname) {
    const match = /^\/api\/profiles\/([^/]+)\//.exec(String(pathname || ""));
    if (!match) return;
    let decoded = match[1];
    try { decoded = decodeURIComponent(decoded); } catch {}
    const realId = resolveProfileId(decoded);
    if (isOpaqueProfileId(realId)) registerProfile({ id: realId });
  }

  function redactResponse(data, pathname = "") {
    if (String(pathname) === "/api/session") return data;
    registerPathnameProfile(pathname);
    collectSecrets(data);
    return redactValue(data, "", { logDetail: false });
  }

  return {
    registerProfile,
    registerProfiles(profiles) { for (const profile of profiles || []) registerProfile(profile); },
    handleFor,
    resolveProfileId,
    displayLabelFor,
    redactResponse,
    maskPath,
    maskUid,
    maskPersonalString,
  };
}

export function getActivePrivacyRedactor() {
  return privacyStorage.getStore()?.redactor || null;
}

export function getActivePrivacyPathname() {
  return privacyStorage.getStore()?.pathname || "";
}
