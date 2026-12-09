import fs from "node:fs";
import path from "node:path";
import { readActiveGameDataBundle } from "./game-data-version.mjs";
import { readActiveGameRelease } from "./game-release-version.mjs";

export const STATIC_CONFIG_DIR = "work";
export const STATIC_CONFIG_BASENAME = "g-data.69b61.text";

const STATIC_CONFIG_PATTERN = /^g-data\.([0-9a-f]+)\.text$/i;
const RESOURCES_MODULE_PATTERN = /assets\/resources\/index\.([0-9a-f]+)\.js$/i;
const STATIC_CONFIG_RESOURCE_PATH = "mo/zh/data/g-data";

export function parseStaticConfigVersion(filePath) {
  const match = STATIC_CONFIG_PATTERN.exec(path.basename(String(filePath ?? "")));
  if (!match) return null;
  const raw = match[1];
  const base = /[a-f]/i.test(raw) ? 16 : 10;
  const version = Number.parseInt(raw, base);
  return Number.isFinite(version) ? version : null;
}

// 解析"当前游戏包引用的那份 g-data"，把"文件存在/缺失/无法推导"三种状态分开。
// 之前只有"存在"和"null"两态，缺失时调用方会静默退回按 token 取最大，把陈旧数据当成基线
// （2026-12-09 巡检的 fe15e 假失败即此因，见 docs/specs/2026-12-09-static-config-baseline-strict）。
export function describePackageReferencedStaticConfig(dir = STATIC_CONFIG_DIR, fsModule = fs) {
  const resourcesHash = findCurrentResourcesHash(dir, fsModule);
  if (!resourcesHash) return { status: "unknown" };

  let resourcesConfig;
  try {
    resourcesConfig = readJsonFile(path.join(dir, `resources-config-${resourcesHash}.json`), fsModule);
  } catch {
    return { status: "unknown" };
  }

  const resourceId = findResourcePathId(resourcesConfig, STATIC_CONFIG_RESOURCE_PATH);
  const version = findNativeResourceVersion(resourcesConfig, resourceId);
  if (!version) return { status: "unknown" };

  const fileName = `g-data.${version}.text`;
  let exists = false;
  try {
    exists = fsModule.existsSync(path.join(dir, fileName));
  } catch {
    exists = false;
  }
  return exists ? { status: "resolved", fileName } : { status: "missing", fileName };
}

// 严格解析：包引用可解析但文件缺失时必须失败并说明缺哪份，禁止用其它 g-data 顶替。
// 无法从包推导引用时（无 modules.json / 无 resources-config）仍走既有 token 兜底。
export function requirePackageReferencedStaticConfigFile(dir = STATIC_CONFIG_DIR, fsModule = fs) {
  const described = describePackageReferencedStaticConfig(dir, fsModule);
  if (described.status === "resolved") return described.fileName;
  if (described.status === "missing") {
    throw Object.assign(
      new Error(
        `包引用的数据基线缺失：${described.fileName}（目录 ${path.resolve(dir)}）。`
        + "请补齐该文件；不要用其它 g-data 顶替基线，否则兼容性审计会拿陈旧数据比对。",
      ),
      {
        code: "STATIC_CONFIG_PACKAGE_REFERENCE_MISSING",
        fileName: described.fileName,
        dir: path.resolve(dir),
      },
    );
  }
  return findLatestStaticConfigFile(dir, fsModule);
}

export function findLatestStaticConfigFile(dir = STATIC_CONFIG_DIR, fsModule = fs) {
  const packageReferenced = findPackageReferencedStaticConfigFile(dir, fsModule);
  if (packageReferenced) return packageReferenced;

  let best = null;

  try {
    for (const name of fsModule.readdirSync(dir)) {
      const version = parseStaticConfigVersion(name);
      if (version == null) continue;
      if (!best || version > best.version) best = { name, version };
    }
  } catch (err) {
    if (err?.code !== "ENOENT") throw err;
  }

  return best?.name || STATIC_CONFIG_BASENAME;
}

function readJsonFile(filePath, fsModule) {
  return JSON.parse(fsModule.readFileSync(filePath, "utf8"));
}

function collectStrings(value, out = []) {
  if (typeof value === "string") {
    out.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out);
  } else if (value && typeof value === "object") {
    for (const item of Object.values(value)) collectStrings(item, out);
  }
  return out;
}

function findCurrentResourcesHash(dir, fsModule) {
  const modulesPath = path.join(dir, "game-pkg-latest", "tar", "modules.json");
  let modules;
  try {
    modules = readJsonFile(modulesPath, fsModule);
  } catch (err) {
    if (err?.code !== "ENOENT") return null;
    return null;
  }

  for (const entry of collectStrings(modules)) {
    const match = RESOURCES_MODULE_PATTERN.exec(entry.replaceAll("\\", "/"));
    if (match) return match[1];
  }
  return null;
}

function findResourcePathId(resourcesConfig, resourcePath) {
  for (const [id, value] of Object.entries(resourcesConfig?.paths || {})) {
    const pathValue = Array.isArray(value) ? value[0] : value;
    if (pathValue === resourcePath) return Number(id);
  }
  return null;
}

function findNativeResourceVersion(resourcesConfig, resourceId) {
  const nativeVersions = resourcesConfig?.versions?.native;
  if (!Array.isArray(nativeVersions) || resourceId == null) return null;

  for (let index = 0; index < nativeVersions.length - 1; index += 2) {
    if (Number(nativeVersions[index]) === resourceId) {
      const version = String(nativeVersions[index + 1] || "");
      return version || null;
    }
  }
  return null;
}

function findPackageReferencedStaticConfigFile(dir, fsModule) {
  const described = describePackageReferencedStaticConfig(dir, fsModule);
  return described.status === "resolved" ? described.fileName : null;
}

export function findLatestStaticConfigPath(options = {}) {
  const dir = options.dir || STATIC_CONFIG_DIR;
  const fsModule = options.fsModule || fs;
  const rootDir = path.resolve(options.rootDir || process.cwd());
  const shouldReadActive = options.rootDir || path.resolve(dir) === path.join(rootDir, STATIC_CONFIG_DIR);
  const release = shouldReadActive ? readActiveGameRelease({ rootDir, fsModule }) : null;
  if (release) return release.data.staticConfigPath;
  const active = shouldReadActive ? readActiveGameDataBundle({ rootDir, fsModule }) : null;
  if (active) return active.staticConfigPath;
  // strictPackageReference：数据基线/审计链路用。包引用的那份缺失时直接失败，
  // 不再退回"按 token 取最大"把陈旧数据冒充基线；无法从包推导引用时仍走兜底。
  return path.join(
    dir,
    options.strictPackageReference
      ? requirePackageReferencedStaticConfigFile(dir, fsModule)
      : findLatestStaticConfigFile(dir, fsModule),
  );
}

export function getDefaultStaticConfigPath() {
  return findLatestStaticConfigPath({ rootDir: process.cwd() });
}
