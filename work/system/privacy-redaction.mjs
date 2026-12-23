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

function isAlreadyMaskedValue(value) {
  return /\*\*\*\*|\[已脱敏\]|本机目录/.test(String(value ?? ""));
}

function isOpaqueContentHandle(value) {
  return /^p-[a-f0-9]{16,}$/i.test(String(value ?? ""));
}

function looksLikeAbsPath(value) {
  const text = String(value ?? "");
  return /^[A-Za-z]:[\\/]/.test(text)
    || /^\\\\/.test(text)
    || /^(?:\/(?:Users|home|root|tmp|var|private|opt|mnt|Volumes|workspace|srv|etc)\/)/.test(text)
    || /^file:\/\//i.test(text);
}

function maskPlayerText(value) {
  const text = String(value ?? "").trim();
  if (!text || text === "-" || isAlreadyMaskedValue(text)) return text;
  const tailMatch = /(\d{5,})\s*[)）]?\s*$/.exec(text);
  return tailMatch ? "玩家****" + tailMatch[1].slice(-4) : "玩家****";
}

function escapeForMarkup(text, mode) {
  if (mode !== "html" && mode !== "markdown") return String(text);
  return String(text).replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function safeMaskedText(value, masker, mode) {
  const text = String(value ?? "");
  if (isAlreadyMaskedValue(text)) return text;
  return escapeForMarkup(masker(text), mode);
}

function scrubStructuredText(value, mode = "text") {
  let text = String(value ?? "");
  if (!text) return text;
  text = text.replace(/("(?:nickname|laborNickname|laborDisplayText|playerName|roleName|accountName|characterName|customerName|displayName)"\s*:\s*")([^"]*)(")/gi,
    (m, a, v, c) => a + safeMaskedText(v, /displaytext|nickname/i.test(a) ? maskPlayerText : maskPersonalString, mode) + c);
  text = text.replace(/("(?:uid|guid|userId|accountId|historyAccountId|flowerCurrencyHistoryAccountId|laborUid|playerUid|targetUid|friendUid|ownerUid|memberUid|gameUid|roleId|openId|unionId|pcUserId|profileId)"\s*:\s*"?)([^",};]+)("?)/gi,
    (m, a, v, c) => {
      const cleaned = String(v).trim();
      if (!cleaned || cleaned === "-" || cleaned === "0" || isAlreadyMaskedValue(cleaned) || isOpaqueContentHandle(cleaned)) return m;
      if (/profileid/i.test(a) && !/^[0-9]/.test(cleaned)) return m;
      return a + safeMaskedText(cleaned, maskUid, mode) + c;
    });
  text = text.replace(/("(?:[A-Za-z0-9_]*(?:Path|Dir|Directory|Folder))"\s*:\s*")((?:[^"\\]|\\.)*)(")/gi,
    (m, a, v, c) => a + (looksLikeAbsPath(v) ? safeMaskedText(v, maskPath, mode) : v) + c);
  text = text.replace(/("(?:[A-Za-z0-9_]*(?:token|secret|cookie|password|passwd|credential|authorization|privateKey)[A-Za-z0-9_]*)"\s*:\s*")([^"]+)(")/gi,
    (m, a, v, c) => a + (isAlreadyMaskedValue(v) ? v : HIDDEN_VALUE_TEXT) + c);
  text = text.replace(/\b(uid|account_id|accountId|historyAccountId|flowerCurrencyHistoryAccountId|laborUid|pcUserId|openId|unionId|profileId)\b(\s*[:=]\s*["']?)([0-9A-Za-z_-]{5,})/gi,
    (m, k, sep, v) => (isAlreadyMaskedValue(v) || isOpaqueContentHandle(v)) ? m : k + sep + maskUid(v));
  text = text.replace(/\b(nickname|laborNickname|laborDisplayText|playerName|accountName|displayName)\b(\s*[:=]\s*["']?)([^\s"',;}]+)/gi,
    (m, k, sep, v) => isAlreadyMaskedValue(v) ? m : k + sep + safeMaskedText(v, /displaytext|nickname/i.test(k) ? maskPlayerText : maskPersonalString, mode));
  text = text.replace(/\b(token|cookie|authorization|password|passwd|secret)\b(\s*[:=]\s*["']?)([^\s"',;}]+)/gi,
    (m, k, sep, v) => isAlreadyMaskedValue(v) ? m : k + sep + HIDDEN_VALUE_TEXT);
  return text;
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
const CONTENT_ID_KEY_PATTERN = /^(uid|guid|userid|accountid|historyaccountid|flowercurrencyhistoryaccountid|laboruid|playeruid|targetuid|frienduid|owneruid|memberuid|gameuid|roleid|openid|unionid|pcuserid|profileid)$/i;
const CONTENT_NAME_KEY_PATTERN = /^(nickname|labornickname|labordisplaytext|playername|rolename|accountname|charactername|customername|friendname|ownername|membername|realname|displayname)$/i;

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


  function rememberSecret(secret, replacement = HIDDEN_VALUE_TEXT) {
    if (typeof secret !== "string" || secret.length < 2) return;
    rememberReplacement(secret, replacement);
  }

  function collectContentSecrets(value, options = {}) {
    const handleProfileIds = options.handleProfileIds !== false;
    const visit = (node, depth) => {
      if (node == null || typeof node !== "object" || depth > 16) return;
      if (Array.isArray(node)) {
        for (const item of node) visit(item, depth + 1);
        return;
      }
      for (const [entryKey, entryValue] of Object.entries(node)) {
        if (typeof entryValue === "string" || typeof entryValue === "number") {
          const text = String(entryValue);
          const lower = entryKey.toLowerCase();
          if (text && text !== "-" && text !== "0" && !isAlreadyMaskedValue(text)) {
            if (SECRET_KEY_PATTERN.test(entryKey)) {
              rememberReplacement(text, HIDDEN_VALUE_TEXT);
            } else if (PATH_KEY_PATTERN.test(entryKey)) {
              if (looksLikeAbsPath(text)) rememberReplacement(text, maskPath(text));
            } else if (CONTENT_NAME_KEY_PATTERN.test(lower)) {
              const masked = /labordisplaytext|labornickname/i.test(entryKey) ? maskPlayerText(text) : maskPersonalString(text);
              rememberReplacement(text, masked);
              const nicknameOnly = text.replace(/\s*[（(]\s*\d+\s*[)）]\s*$/, "").trim();
              if (nicknameOnly && nicknameOnly !== text && nicknameOnly.length >= 2) {
                rememberReplacement(nicknameOnly, maskPersonalString(nicknameOnly));
              }
            } else if (CONTENT_ID_KEY_PATTERN.test(entryKey)) {
              if (lower === "profileid") {
                if (handleProfileIds) rememberReplacement(text, handleFor(text));
                else if (text.length >= 6) rememberReplacement(text, maskUid(text));
              } else if (text.length >= 6) {
                rememberReplacement(text, maskUid(text));
              }
            }
          }
        }
        visit(entryValue, depth + 1);
      }
    };
    visit(value, 0);
  }

  function redactContentJson(value, key = "", depth = 0) {
    if (value === null || value === undefined || depth > 24) return value;
    if (typeof value === "string") {
      if (key && SECRET_KEY_PATTERN.test(key)) return value ? HIDDEN_VALUE_TEXT : value;
      if (key && PATH_KEY_PATTERN.test(key)) {
        if (!value || value === "-" || isAlreadyMaskedValue(value)) return value;
        return looksLikeAbsPath(value) ? maskPath(value) : scrubString(value);
      }
      if (key && CONTENT_NAME_KEY_PATTERN.test(key)) {
        if (!value || value === "-" || isAlreadyMaskedValue(value)) return value;
        return /labordisplaytext|labornickname/i.test(key) ? maskPlayerText(value) : maskPersonalString(value);
      }
      if (key && CONTENT_ID_KEY_PATTERN.test(key)) {
        if (!value || value === "-" || value === "0" || isAlreadyMaskedValue(value)) return value;
        if (key.toLowerCase() === "profileid") return replacements.get(value) || maskUid(value);
        return maskUid(value);
      }
      return scrubString(value);
    }
    if (typeof value === "number") {
      if (key && SECRET_KEY_PATTERN.test(key)) return HIDDEN_VALUE_TEXT;
      if (key && CONTENT_ID_KEY_PATTERN.test(key)) return value === 0 ? 0 : maskUid(String(value));
      return value;
    }
    if (typeof value !== "object") return value;
    if (Array.isArray(value)) return value.map((item) => redactContentJson(item, key, depth + 1));
    const out = {};
    for (const [entryKey, entryValue] of Object.entries(value)) {
      out[entryKey] = redactContentJson(entryValue, entryKey, depth + 1);
    }
    return out;
  }

  function redactContentText(value, mode = "text") {
    let text = scrubString(String(value ?? ""));
    text = scrubStructuredText(text, mode);
    if (mode === "html" || mode === "markdown") {
      text = text.split("<本机目录>").join("&lt;本机目录&gt;");
    }
    return text;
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
    rememberSecret,
    collectContentSecrets,
    redactContentJson,
    redactContentText,
    scrubString,
    maskPath,
    maskUid,
    maskPersonalString,
  };
}

export function redactStatusDocumentContents({ json, html, md, extraSecrets = [] }) {
  const redactor = createPrivacyRedactor();
  for (const secret of extraSecrets) {
    if (typeof secret === "string" && secret.trim()) redactor.rememberSecret(secret, maskUid(secret));
  }
  redactor.collectContentSecrets(json, { handleProfileIds: false });
  return {
    json: redactor.redactContentJson(json),
    html: redactor.redactContentText(html, "html"),
    md: redactor.redactContentText(md, "markdown"),
  };
}

export function redactPlainTextContent(value, mode = "text") {
  return createPrivacyRedactor().redactContentText(value, mode);
}

// 写盘日志脱敏：在原有响应脱敏规则之上，补齐日志里常见的展开对象、请求头、URL 参数与转义 JSON。
// 只替换敏感值，保留键名、普通字段、行数与换行；不读取历史日志。
const LOG_ID_ALIASES = new Set([
  "uid", "guid", "userid", "accountid", "accountnumber", "accid", "aid",
  "historyaccountid", "flowercurrencyhistoryaccountid", "laboruid", "playeruid",
  "targetuid", "frienduid", "owneruid", "memberuid", "gameuid", "roleid",
  "openid", "unionid", "pcuserid", "profileid",
]);
const LOG_NAME_ALIASES = new Set([
  "nickname", "nick", "labornickname", "laborname", "labordisplaytext",
  "playername", "playernickname", "playernick", "rolename", "rolenickname",
  "accountname", "charactername", "customername", "friendname", "friendnickname",
  "ownername", "ownernickname", "membername", "membernickname", "realname",
  "fullname", "displayname", "contactname", "contactperson", "legalname",
]);
const LOG_PHONE_ALIASES = new Set([
  "phone", "mobile", "telephone", "tel", "phonenumber", "mobilephone", "contactphone", "cellphone",
]);
const LOG_SECRET_COUNTER_SUFFIX = /(?:len|length|count|size|ttl|present|valid|type|scheme|kind|expires|expiry|expiresat|expiresin|expiredat)$/i;
const LOG_HIDDEN_QUOTED_KV = /(\\*")([A-Za-z_][A-Za-z0-9_-]*)\1(\s*:\s*)/g;
const LOG_BARE_KV = /(^|[\s,{[(;?&])([A-Za-z_][A-Za-z0-9_-]*)(\s*[:=]\s*)/g;

function classifyLogKey(key) {
  const lower = String(key || "").toLowerCase();
  const normalized = lower.replace(/[_-]/g, "");
  if (!normalized) return "";
  if (LOG_ID_ALIASES.has(normalized) || ID_KEY_PATTERN.test(normalized)) return "id";
  if (LOG_NAME_ALIASES.has(normalized) || NAME_KEY_PATTERN.test(normalized)) return "name";
  if (LOG_PHONE_ALIASES.has(normalized) || PHONE_KEY_PATTERN.test(normalized)) return "phone";
  if ((SECRET_KEY_PATTERN.test(lower) || /(?:ticket|passphrase|sessionid|sessionkey|jsessionid|csrf)/i.test(normalized))
    && !LOG_SECRET_COUNTER_SUFFIX.test(normalized)) return "secret";
  if (PATH_KEY_PATTERN.test(lower)) return "path";
  if (normalized === "id") return "generic-id";
  return "";
}

function maskLogValue(kind, rawValue, key) {
  const raw = String(rawValue ?? "");
  if (!raw || raw === "-" || isAlreadyMaskedValue(raw)) return rawValue;
  if (kind === "generic-id") return /^\d{8,}$/.test(raw) ? maskUid(raw) : rawValue;
  if (kind === "secret") {
    if (/^(?:true|false|null|undefined)$/i.test(raw)) return rawValue;
    return HIDDEN_VALUE_TEXT;
  }
  if (kind === "id") {
    if (isOpaqueContentHandle(raw) || raw === "0") return rawValue;
    return maskUid(raw);
  }
  if (kind === "name") {
    return /nickname|displaytext|playername|rolename|charactername/i.test(String(key || ""))
      ? maskPlayerText(raw)
      : maskPersonalString(raw);
  }
  if (kind === "phone") return /^\d{6,}$/.test(raw) ? maskUid(raw) : maskPersonalString(raw);
  if (kind === "path") return looksLikeAbsPath(raw) ? maskPath(raw) : rawValue;
  return rawValue;
}

function findLogQuotedEnd(text, contentStart, quotePrefix) {
  if (quotePrefix.length === 1) {
    let index = contentStart;
    while (index < text.length) {
      const ch = text[index];
      if (ch === "\\") { index += 2; continue; }
      if (ch === "\"") return { valueEnd: index, closeEnd: index + 1 };
      index += 1;
    }
    return null;
  }
  let index = text.indexOf(quotePrefix, contentStart);
  while (index !== -1) {
    if (index === 0 || text[index - 1] !== "\\") {
      return { valueEnd: index, closeEnd: index + quotePrefix.length };
    }
    index = text.indexOf(quotePrefix, index + 1);
  }
  return null;
}

function redactLogQuotedPairs(text) {
  const re = new RegExp(LOG_HIDDEN_QUOTED_KV.source, "g");
  let out = "";
  let cursor = 0;
  let match;
  while ((match = re.exec(text))) {
    const kind = classifyLogKey(match[2]);
    if (!kind) continue;
    const quote = match[1];
    const valueStart = re.lastIndex;
    let end = -1;
    let rawValue = "";
    let replacement = null;
    if (text.startsWith(quote, valueStart)) {
      const close = findLogQuotedEnd(text, valueStart + quote.length, quote);
      if (!close) continue;
      rawValue = text.slice(valueStart + quote.length, close.valueEnd);
      end = close.closeEnd;
      const masked = maskLogValue(kind, rawValue, match[2]);
      if (String(masked) !== rawValue) replacement = quote + masked + quote;
    }
    else {
      const numberMatch = /^(?:-?\d+(?:\.\d+)?)/.exec(text.slice(valueStart));
      if (!numberMatch) continue;
      rawValue = numberMatch[0];
      end = valueStart + rawValue.length;
      const masked = maskLogValue(kind, rawValue, match[2]);
      if (String(masked) !== rawValue) replacement = quote + masked + quote;
    }
    if (replacement == null) continue;
    out += text.slice(cursor, valueStart) + replacement;
    cursor = end;
    re.lastIndex = end;
  }
  if (!cursor) return text;
  return out + text.slice(cursor);
}

function redactLogHeaders(text) {
  let result = text.replace(
    /\b((?:proxy-)?authorization)\b(\s*[:=]\s*)(Bearer|Basic|Digest|Token)\s+([^\s"'`,;}\\\]]+)/gi,
    (match, key, sep) => key + sep + HIDDEN_VALUE_TEXT,
  );
  result = result.replace(
    /\b(set-cookie|cookie)\b(\s*[:=]\s*)(?!\s*["'\[])([^\r\n]+)/gi,
    (match, key, sep) => key + sep + HIDDEN_VALUE_TEXT,
  );
  result = result.replace(
    /\b(Bearer|Basic)\s+([A-Za-z0-9._~+\/=-]{8,})/g,
    (match, scheme) => scheme + " " + HIDDEN_VALUE_TEXT,
  );
  return result;
}

function redactLogQueryParams(text) {
  return text.replace(/([?&]([A-Za-z0-9_.-]+)=)([^&#\s"'<>\\]+)/g, (match, prefix, key, value) => {
    const kind = classifyLogKey(key);
    if (!kind || kind === "generic-id" || kind === "path") return match;
    if (isAlreadyMaskedValue(value)) return match;
    return prefix + maskLogValue(kind, value, key);
  });
}

function redactLogBarePairs(text) {
  const re = new RegExp(LOG_BARE_KV.source, "g");
  let out = "";
  let cursor = 0;
  let match;
  while ((match = re.exec(text))) {
    const kind = classifyLogKey(match[2]);
    if (!kind) continue;
    const valueStart = re.lastIndex;
    if (text[valueStart] === "/" || text[valueStart] === "[") continue;
    let rawValue = "";
    let end = -1;
    let quoteChar = "";
    const first = text[valueStart];
    if (first === "'" || first === "\"") {
      quoteChar = first;
      let index = valueStart + 1;
      while (index < text.length) {
        if (text[index] === "\\") { index += 2; continue; }
        if (text[index] === quoteChar) break;
        index += 1;
      }
      if (index >= text.length) continue;
      rawValue = text.slice(valueStart + 1, index);
      end = index + 1;
    }
    else {
      const tokenMatch = /^[^\s,;)}\]&]+/.exec(text.slice(valueStart));
      if (!tokenMatch) continue;
      rawValue = tokenMatch[0];
      end = valueStart + rawValue.length;
    }
    const masked = maskLogValue(kind, rawValue, match[2]);
    if (String(masked) === rawValue) continue;
    const render = quoteChar ? quoteChar + masked + quoteChar : masked;
    out += text.slice(cursor, valueStart) + render;
    cursor = end;
    re.lastIndex = end;
  }
  if (!cursor) return text;
  return out + text.slice(cursor);
}

function redactLogPhoneNumbers(text) {
  return text.replace(/(?<!\d)(1[3-9]\d{9})(?!\d)/g, (match) => maskUid(match));
}

function redactLogSpacedUserPaths(text) {
  let result = text.replace(
    /([A-Za-z]:[\\/]+(?:Users|Documents and Settings)[\\/]+)([^\\/"'<>|,;\r\n]*[ \t][^\\/"'<>|,;\r\n]*)/g,
    () => HIDDEN_PATH_TEXT,
  );
  result = result.replace(
    /(^|[\s"'(`=])\/(?:Users|home|root)\/[^\/"'<>|,;\r\n]*[ \t][^\/"'<>|,;\r\n]*/g,
    (match, prefix) => prefix + HIDDEN_PATH_TEXT,
  );
  return result;
}

export function redactLogText(value) {
  let text = String(value ?? "");
  if (!text) return text;
  text = redactLogSpacedUserPaths(text);
  text = redactLogQuotedPairs(text);
  text = redactLogHeaders(text);
  text = redactLogQueryParams(text);
  text = redactLogBarePairs(text);
  text = redactLogPhoneNumbers(text);
  text = createPrivacyRedactor().scrubString(text);
  return text;
}

// 供流式日志写入端使用：按行缓冲，避免敏感值恰好跨两个 chunk 时漏脱敏；flush 用于落盘未带换行的尾行。
export function createLogTextRedactor() {
  let pendingLine = "";
  return {
    push(chunk) {
      const text = pendingLine + String(chunk ?? "");
      const lastNewline = text.lastIndexOf("\n");
      if (lastNewline < 0) {
        pendingLine = text;
        return "";
      }
      pendingLine = text.slice(lastNewline + 1);
      return redactLogText(text.slice(0, lastNewline + 1));
    },
    flush() {
      if (!pendingLine) return "";
      const text = redactLogText(pendingLine);
      pendingLine = "";
      return text;
    },
  };
}

export function getActivePrivacyRedactor() {
  return privacyStorage.getStore()?.redactor || null;
}

export function getActivePrivacyPathname() {
  return privacyStorage.getStore()?.pathname || "";
}
