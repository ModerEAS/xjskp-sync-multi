import fs from "node:fs";
import path from "node:path";

export const STATIC_CONFIG_DIR = "work";
export const STATIC_CONFIG_BASENAME = "g-data.69b61.text";

const STATIC_CONFIG_PATTERN = /^g-data\.([0-9a-f]+)\.text$/i;

export function parseStaticConfigVersion(filePath) {
  const match = STATIC_CONFIG_PATTERN.exec(path.basename(String(filePath ?? "")));
  if (!match) return null;
  const raw = match[1];
  const base = /[a-f]/i.test(raw) ? 16 : 10;
  const version = Number.parseInt(raw, base);
  return Number.isFinite(version) ? version : null;
}

export function findLatestStaticConfigFile(dir = STATIC_CONFIG_DIR, fsModule = fs) {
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

export function findLatestStaticConfigPath(options = {}) {
  const dir = options.dir || STATIC_CONFIG_DIR;
  const fsModule = options.fsModule || fs;
  return path.join(dir, findLatestStaticConfigFile(dir, fsModule));
}

export function getDefaultStaticConfigPath() {
  return findLatestStaticConfigPath();
}
