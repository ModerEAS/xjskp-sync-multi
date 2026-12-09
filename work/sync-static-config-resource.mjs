import fs from "node:fs";
import path from "node:path";

import {
  BASE64_KEYS,
  HEX,
  RESOURCE_CONFIG_DIR,
  UUID_INDICES,
} from "./sync-static-config-constants.mjs";

// 纯解析层：资源版本令牌、Cocos UUID 与静态配置资源定位。
export function parseResourceVersionToken(value) {
  if (value == null || value === "") return null;
  const text = String(value);
  const base = /[a-f]/i.test(text) ? 16 : 10;
  const parsed = Number.parseInt(text, base);
  return Number.isFinite(parsed) ? parsed : null;
}

export function decodeCocosUuid(value) {
  const text = String(value ?? "");
  if (text.length !== 22) return text;
  const base64Value = {};
  for (let i = 0; i < BASE64_KEYS.length; i += 1) base64Value[BASE64_KEYS[i]] = i;
  const out = "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx".split("");
  out[0] = text[0];
  out[1] = text[1];
  let j = 2;
  for (let i = 2; i < text.length; i += 2) {
    const lhs = base64Value[text[i]];
    const rhs = base64Value[text[i + 1]];
    if (lhs == null || rhs == null) return text;
    out[UUID_INDICES[j++]] = HEX[lhs >> 2];
    out[UUID_INDICES[j++]] = HEX[((lhs & 3) << 2) | (rhs >> 4)];
    out[UUID_INDICES[j++]] = HEX[rhs & 15];
  }
  return out.join("");
}

function findVersion(versions, id) {
  if (!Array.isArray(versions)) return null;
  const idx = versions.findIndex((value) => Number(value) === Number(id));
  return idx >= 0 ? versions[idx + 1] : null;
}

export function resolveStaticConfigResource(resourceConfig, sourcePath = null) {
  for (const [idText, entry] of Object.entries(resourceConfig.paths || {})) {
    const resourcePath = Array.isArray(entry) ? entry[0] : entry;
    if (resourcePath !== "mo/zh/data/g-data") continue;
    const id = Number(idText);
    const compressedUuid = resourceConfig.uuids?.[id];
    const uuid = decodeCocosUuid(compressedUuid);
    const version = findVersion(resourceConfig.versions?.native, id);
    if (!uuid || !version) throw new Error(`Cannot resolve native path for ${sourcePath || "resource config"}`);
    const nativePath = `assets/resources/${resourceConfig.nativeBase || "native"}/${uuid.slice(0, 2)}/${uuid}.${version}.text`;
    return {
      id,
      resourcePath,
      compressedUuid,
      uuid,
      version: String(version),
      versionSort: parseResourceVersionToken(version),
      nativePath,
      sourcePath,
    };
  }
  throw new Error(`Cannot find mo/zh/data/g-data in ${sourcePath || "resource config"}`);
}

export function readLocalResourceConfigCandidates(dir = RESOURCE_CONFIG_DIR) {
  const out = [];
  for (const name of fs.readdirSync(dir)) {
    if (!/^resources-config-[0-9a-f]+\.json$/i.test(name)) continue;
    const file = path.join(dir, name);
    const resourceConfig = JSON.parse(fs.readFileSync(file, "utf8"));
    out.push(resolveStaticConfigResource(resourceConfig, file));
  }
  return out.sort((a, b) => (b.versionSort ?? -1) - (a.versionSort ?? -1));
}

function collectStringValues(value, out = []) {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) {
    for (const item of value) collectStringValues(item, out);
  } else if (value && typeof value === "object") {
    for (const item of Object.values(value)) collectStringValues(item, out);
  }
  return out;
}

export function resolvePackageResourceConfigModule(modulesConfig, sourcePath = null) {
  for (const value of collectStringValues(modulesConfig)) {
    const normalized = value.replace(/\\/g, "/");
    const match = normalized.match(/(^|\/)(assets\/resources\/index\.([0-9a-f]+)\.js)(?:[?#].*)?$/i);
    if (!match) continue;
    const resourceBundleIndexPath = match[2];
    const resourceConfigVersionToken = match[3];
    return {
      sourcePath,
      resourceBundleIndexPath,
      resourceConfigPath: resourceBundleIndexPath.replace(
        /index\.[0-9a-f]+\.js$/i,
        `config.${resourceConfigVersionToken}.json`,
      ),
      resourceConfigVersionToken,
    };
  }
  throw new Error(`Cannot find assets/resources/index.<hash>.js in ${sourcePath || "modules config"}`);
}
