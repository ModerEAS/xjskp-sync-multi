import fs from "node:fs";

import {
  CRYPTO_KEY,
  DEFAULT_APP_VERSION,
  DEFAULT_PACKAGE_ID,
  SPLIT,
  cfg,
} from "./sync-static-config-constants.mjs";
import { de, en, md5 } from "./sync-static-config-codec.mjs";

// 网关协议层：参数签名、schema 解码、HTTP 请求与会话 socket。
let schemas = null;

function gameParam(iface, arg, token = null) {
  const action = iface.slice(iface.indexOf(".") + 1);
  const a = en(JSON.stringify([action, arg || {}, token]));
  return { sign: md5(a + CRYPTO_KEY), a };
}

function findExistingFile(candidates) {
  return candidates.find((file) => fs.existsSync(file));
}

export function readPackageAppVersionFromManifest(fallback = DEFAULT_APP_VERSION) {
  const manifestPath = findExistingFile([
    "work/game-pkg-latest/Manifest.xml",
    "work/game-pkg/Manifest.xml",
  ]);
  if (!manifestPath) return fallback;
  try {
    const xml = fs.readFileSync(manifestPath, "utf8");
    return xml.match(/<appVersion>\s*([^<\s]+)\s*<\/appVersion>/i)?.[1]?.trim() || fallback;
  } catch {
    return fallback;
  }
}

export function getLoginPackageInfo(up = {}) {
  const manifestAppVersion = readPackageAppVersionFromManifest(null);
  const appVersion = manifestAppVersion || up?.appVersion || DEFAULT_APP_VERSION;
  return {
    appVersion,
    appVersionSource: manifestAppVersion ? "local-manifest" : up?.appVersion ? "pack-userParams" : "default",
    manifestAppVersion,
    packageId: Number(up?.packageId || DEFAULT_PACKAGE_ID),
    zoneCode: up?.zoneCode || "my",
  };
}

export function getGameJsPath() {
  const gameJsPath = findExistingFile([
    "work/game-pkg-latest/tar/game.js",
    "work/game-pkg/tar/game.js",
  ]);
  if (!gameJsPath) throw new Error("Cannot find latest game.js under work/game-pkg-latest or work/game-pkg");
  return gameJsPath;
}

function extractSchemas() {
  const src = fs.readFileSync(getGameJsPath(), "utf8");
  const out = {};
  let pos = 0;
  const needle = 'mo.DS.setSingle("';
  while ((pos = src.indexOf(needle, pos)) >= 0) {
    const nameStart = pos + needle.length;
    const nameEnd = src.indexOf('"', nameStart);
    const name = src.slice(nameStart, nameEnd);
    const objStart = src.indexOf("{", nameEnd);
    if (objStart < 0) {
      pos = nameEnd + 1;
      continue;
    }
    let depth = 0;
    let quote = null;
    let escaped = false;
    let objEnd = -1;
    for (let i = objStart; i < src.length; i += 1) {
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
      if (ch === "{") depth += 1;
      if (ch === "}") {
        depth -= 1;
        if (depth === 0) {
          objEnd = i;
          break;
        }
      }
    }
    if (objEnd > objStart) {
      const literal = src.slice(objStart, objEnd + 1);
      try {
        out[name] = Function(`"use strict"; return (${literal});`)();
      } catch {
        // Ignore schema literals that are not standalone.
      }
    }
    pos = objEnd > 0 ? objEnd + 1 : nameEnd + 1;
  }
  return out;
}

function getSchemas() {
  if (!schemas) schemas = extractSchemas();
  return schemas;
}

function resolveType(type, ns = "G") {
  if (!type || ["number", "string", "boolean", "any"].includes(type)) return type;
  if (type === "Date" || type === "INumMap") return type;
  if (type.startsWith("{") && type.endsWith("}")) return type;
  if (type.endsWith("[]")) return `${resolveType(type.slice(0, -2), ns)}[]`;
  if (type.includes(".")) return type;
  return `${ns}.${type}`;
}

function parseField(spec, ns = "G") {
  if (typeof spec === "number") return { miniKey: String(spec), type: null };
  if (typeof spec !== "string") return { miniKey: String(spec), type: null };
  const idx = spec.indexOf(":");
  if (idx < 0) return { miniKey: spec, type: null };
  return { miniKey: spec.slice(0, idx), type: resolveType(spec.slice(idx + 1).trim(), ns) };
}

function decodeValue(value, type, ns = "G") {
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
  const schema = getSchemas()[type];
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

export async function postJson(url, body, headers = {}) {
  const rsp = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const text = await rsp.text();
  if (!rsp.ok) throw new Error(`${rsp.status} ${url}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

export async function postForm(url, form, headers = {}) {
  const rsp = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", ...headers },
    body: new URLSearchParams(form),
  });
  const text = await rsp.text();
  if (!rsp.ok) throw new Error(`${rsp.status} ${url}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

export async function webgw(service, action, station, body) {
  return postJson(
    `https://webgwmobiler.alipay.com/gamecenterhome/${service}/${action}/${station}?ctoken=${encodeURIComponent(cfg.ctoken)}`,
    body,
    {
      "x-game-token-pcweb": cfg.pcToken,
      "x-game-uid-pcweb": cfg.pcUserId,
      "x-webgw-appId": "180020010001270314",
      "x-webgw-version": "2.0",
      origin: "https://www.wanyiwan.top",
      referer: "https://www.wanyiwan.top/game/xjskp",
    },
  );
}

export async function gwRequest(iface, arg, token = null) {
  const rsp = await fetch(cfg.gwHost, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(gameParam(iface, arg, token)),
  });
  const text = await rsp.text();
  if (!rsp.ok) throw new Error(`${rsp.status} GW: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

export class GameWs {
  constructor(url) {
    this.url = url;
    this.seq = 1;
    this.pending = new Map();
  }

  async connect() {
    this.ws = new WebSocket(this.url);
    this.ws.addEventListener("message", (event) => {
      this.onMessage(event.data).catch((err) => console.error(JSON.stringify({ step: "wsMessage", warn: err.message })));
    });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`WS connect timeout ${this.url}`)), 15000);
      this.ws.addEventListener("open", () => {
        clearTimeout(timer);
        resolve();
      }, { once: true });
      this.ws.addEventListener("error", (event) => {
        clearTimeout(timer);
        reject(new Error(`WS error ${this.url}: ${event.message || "unknown"}`));
      }, { once: true });
    });
  }

  async onMessage(data) {
    let text;
    if (typeof data === "string") text = data;
    else if (data instanceof Blob) text = await data.text();
    else if (data instanceof ArrayBuffer) text = Buffer.from(data).toString("utf8");
    else text = Buffer.from(data).toString("utf8");
    const chunks = text.startsWith(SPLIT) ? text.slice(SPLIT.length).split(SPLIT) : text.split(SPLIT);
    for (const chunk of chunks) {
      if (!chunk) continue;
      let msg;
      try {
        msg = JSON.parse(chunk);
      } catch {
        continue;
      }
      if (msg.e === "response" && msg.d && this.pending.has(msg.d.k)) {
        const { resolve } = this.pending.get(msg.d.k);
        this.pending.delete(msg.d.k);
        resolve(msg.d);
      }
    }
  }

  request(iface, arg, token = null) {
    const k = String(this.seq++);
    const d = {
      r: iface.slice(0, iface.indexOf(".")),
      p: gameParam(iface, arg, token),
      k,
    };
    this.ws.send(SPLIT + JSON.stringify({ e: "request", d }));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(k);
        reject(new Error(`WS request timeout ${iface}`));
      }, 20000);
      this.pending.set(k, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
      });
    });
  }

  close() {
    this.ws?.close();
  }
}
