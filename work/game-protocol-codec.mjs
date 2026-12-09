// 游戏协议编解码：请求参数签名、同步包 schema 反解、响应清洗。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（P1 底座拆分第二批第 2 步），逻辑零改动。
// 为什么单独成模块：这一层是**纯编解码、零 IO 语义**（只读本地 game.js 与 Manifest），
//   却被 dryrun 的 48 处 requestSync 与 23 处 washResponse 共同依赖；
//   与「有 IO 的网关」（requestSync / 网关 / 经验网关）分开，才能脱离 ws 单独单测编解码。
// 依赖：node 内置 + ./game-release-version.mjs（读当前激活包版本）。

import crypto from "node:crypto";
import fs from "node:fs";
import { readActiveGameRelease } from "./game-release-version.mjs";

// 以下声明逐字搬自 work/inspect-garden-dryrun.mjs（仅补 export 关键字，逻辑零改动）。
export const DEFAULT_APP_VERSION = "351.0.2";

export const DEFAULT_PACKAGE_ID = 520;

export const PACKAGE_MANIFEST_CANDIDATES = [
  new URL("./game-pkg-latest/Manifest.xml", import.meta.url),
  new URL("./game-pkg/Manifest.xml", import.meta.url),
];

export const GAME_JS_CANDIDATES = [
  "work/game-pkg-latest/tar/game.js",
  "work/game-pkg/tar/game.js",
];

export const CRYPTO_KEY = "smallaitt";

export function xorAll(code, key = CRYPTO_KEY) {
  for (let i = 0; i < key.length; i++) code ^= key.charCodeAt(i);
  return code;
}

export function xorRev(code, key = CRYPTO_KEY) {
  for (let i = key.length - 1; i >= 0; i--) code ^= key.charCodeAt(i);
  return code;
}

export function en(text, key = CRYPTO_KEY) {
  return JSON.stringify(Array.from(text, (ch) => xorAll(ch.charCodeAt(0), key)));
}

export function de(text, key = CRYPTO_KEY) {
  return JSON.parse(text).map((n) => String.fromCharCode(xorRev(n, key))).join("");
}

export function md5(text) {
  return crypto.createHash("md5").update(text).digest("hex");
}

export function findExistingPackageFile(candidates) {
  return candidates.find((file) => fs.existsSync(file));
}

export function readPackageAppVersionFromManifest(manifestPath = null, fallback = DEFAULT_APP_VERSION) {
  const activeRelease = manifestPath ? null : readActiveGameRelease({ rootDir: process.cwd() });
  const candidates = manifestPath ? [manifestPath] : [activeRelease?.code?.packageManifestPath, ...PACKAGE_MANIFEST_CANDIDATES].filter(Boolean);
  for (const candidate of candidates) {
    try {
      const xml = fs.readFileSync(candidate, "utf8");
      const appVersion = xml.match(/<appVersion>\s*([^<\s]+)\s*<\/appVersion>/i)?.[1]?.trim();
      if (appVersion) return appVersion;
    } catch {
      // Try the next package manifest candidate.
    }
  }
  return fallback;
}

export function getLoginPackageInfo(up = {}, options = {}) {
  const manifestAppVersion = readPackageAppVersionFromManifest(options.manifestPath || null, null);
  const appVersion = manifestAppVersion || up?.appVersion || DEFAULT_APP_VERSION;
  return {
    appVersion,
    appVersionSource: manifestAppVersion ? "local-manifest" : up?.appVersion ? "pack-userParams" : "default",
    manifestAppVersion,
    packageId: Number(up?.packageId || DEFAULT_PACKAGE_ID),
    zoneCode: up?.zoneCode || "my",
  };
}

export function gameParam(iface, arg, token = null) {
  const action = iface.slice(iface.indexOf(".") + 1);
  const a = en(JSON.stringify([action, arg || {}, token]));
  return { sign: md5(a + CRYPTO_KEY), a };
}

export let schemaGameJsPath = null;

export function getRuntimeGameJsPath() {
  const activeRelease = readActiveGameRelease({ rootDir: process.cwd() });
  if (activeRelease?.code?.gameJsPath) return activeRelease.code.gameJsPath;
  const gameJsPath = findExistingPackageFile(GAME_JS_CANDIDATES);
  if (!gameJsPath) throw new Error("Cannot find game.js under work/game-pkg-latest or work/game-pkg");
  return gameJsPath;
}

export function extractSchemas() {
  schemaGameJsPath = getRuntimeGameJsPath();
  const src = fs.readFileSync(schemaGameJsPath, "utf8");
  const schemas = {};
  let pos = 0;
  const needle = 'mo.DS.setSingle("';
  while ((pos = src.indexOf(needle, pos)) >= 0) {
    const nameStart = pos + needle.length;
    const nameEnd = src.indexOf('"', nameStart);
    const name = src.slice(nameStart, nameEnd);
    let objStart = src.indexOf("{", nameEnd);
    if (objStart < 0) {
      pos = nameEnd + 1;
      continue;
    }
    let depth = 0;
    let quote = null;
    let escaped = false;
    let objEnd = -1;
    for (let i = objStart; i < src.length; i++) {
      const ch = src[i];
      if (quote) {
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        continue;
      }
      if (ch === "{") depth++;
      if (ch === "}") {
        depth--;
        if (depth === 0) {
          objEnd = i;
          break;
        }
      }
    }
    if (objEnd > objStart) {
      const literal = src.slice(objStart, objEnd + 1);
      try {
        schemas[name] = Function(`"use strict"; return (${literal});`)();
      } catch {
        // Ignore rare schema literals that are not standalone.
      }
    }
    pos = objEnd > 0 ? objEnd + 1 : nameEnd + 1;
  }
  return schemas;
}

export const schemas = extractSchemas();

export function resolveType(type, ns = "G") {
  if (!type || ["number", "string", "boolean", "any"].includes(type)) return type;
  if (type === "Date" || type === "INumMap") return type;
  if (type.startsWith("{") && type.endsWith("}")) return type;
  if (type.endsWith("[]")) return `${resolveType(type.slice(0, -2), ns)}[]`;
  if (type.includes(".")) return type;
  return `${ns}.${type}`;
}

export function parseField(spec, ns = "G") {
  if (typeof spec === "number") return { miniKey: String(spec), type: null };
  if (typeof spec !== "string") return { miniKey: String(spec), type: null };
  const idx = spec.indexOf(":");
  if (idx < 0) return { miniKey: spec, type: null };
  return { miniKey: spec.slice(0, idx), type: resolveType(spec.slice(idx + 1).trim(), ns) };
}

export function decodeValue(value, type, ns = "G") {
  if (value == null || !type) return value;
  if (type === "Date") return typeof value === "number" ? new Date(value).toISOString() : value;
  if (type === "INumMap") return value;
  if (type.endsWith("[]")) {
    const inner = type.slice(0, -2);
    return Array.isArray(value) ? value.map((item) => decodeValue(item, inner, ns)) : value;
  }
  const mapMatch = type.match(/^\{\[[^\]]+\]:(.+)\}$/);
  if (mapMatch) {
    const innerRaw = mapMatch[1].trim();
    if (innerRaw.startsWith("{")) return value;
    const inner = resolveType(innerRaw, ns);
    if (typeof value !== "object") return value;
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = decodeValue(v, inner, ns);
    return out;
  }
  const schema = schemas[type];
  if (!schema || typeof value !== "object") return value;
  const out = {};
  const nextNs = type.includes(".") ? type.slice(0, type.lastIndexOf(".")) : ns;
  for (const [field, spec] of Object.entries(schema)) {
    const { miniKey, type: fieldType } = parseField(spec, nextNs);
    if (Object.prototype.hasOwnProperty.call(value, miniKey)) {
      out[field] = decodeValue(value[miniKey], fieldType, nextNs);
    }
  }
  return out;
}

export function washResponse(raw) {
  if (!raw || typeof raw !== "object") return { value: raw, dsName: null, errMsg: null };
  let value = raw.v;
  let dsName = null;
  if (raw.d && value != null) {
    dsName = de(raw.d);
    value = decodeValue(value, dsName);
  }
  return { value, dsName, errMsg: raw.m || null, receivedMs: raw.r, rspMs: raw.t };
}
