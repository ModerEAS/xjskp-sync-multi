import fs from "node:fs";
import path from "node:path";

import { APP_ID, LATEST_PACKAGE_EXTRACT_DIR, LATEST_PACKAGE_PATH } from "./sync-static-config-constants.mjs";
import { extractTarBuffer, extractZipBuffer, sha256 } from "./sync-static-config-codec.mjs";

// 游戏数据包 IO：下载、解包、替换目录。
export function readAppVersionFromManifestPath(manifestPath, fallback = null) {
  try {
    const xml = fs.readFileSync(manifestPath, "utf8");
    return xml.match(/<appVersion>\s*([^<\s]+)\s*<\/appVersion>/i)?.[1]?.trim() || fallback;
  } catch {
    return fallback;
  }
}

async function fetchBuffer(url, fetchImpl = fetch) {
  if (!url) throw new Error("Missing packageUrl");
  const rsp = await fetchImpl(url);
  const statusText = rsp?.status ? `${rsp.status} ${url}` : url;
  if (rsp && "ok" in rsp && !rsp.ok) {
    const body = typeof rsp.text === "function" ? await rsp.text() : "";
    throw new Error(`${statusText}: ${body.slice(0, 300)}`);
  }
  if (typeof rsp?.arrayBuffer !== "function") throw new Error(`Package response has no arrayBuffer(): ${url}`);
  return Buffer.from(await rsp.arrayBuffer());
}

function replaceDirectoryWithBackup(sourceDir, targetDir) {
  fs.mkdirSync(path.dirname(targetDir), { recursive: true });
  const backupDir = `${targetDir}.backup-${process.pid}-${Date.now()}`;
  let hasBackup = false;
  if (fs.existsSync(targetDir)) {
    fs.rmSync(backupDir, { recursive: true, force: true });
    fs.renameSync(targetDir, backupDir);
    hasBackup = true;
  }
  try {
    fs.renameSync(sourceDir, targetDir);
    if (hasBackup) fs.rmSync(backupDir, { recursive: true, force: true });
  } catch (err) {
    if (fs.existsSync(targetDir)) fs.rmSync(targetDir, { recursive: true, force: true });
    if (hasBackup && fs.existsSync(backupDir)) fs.renameSync(backupDir, targetDir);
    throw err;
  }
}

export async function downloadAndExtractLatestGamePackage({
  appId = APP_ID,
  packageUrl,
  packagePath = LATEST_PACKAGE_PATH,
  extractDir = LATEST_PACKAGE_EXTRACT_DIR,
  fetchImpl = fetch,
} = {}) {
  const packageBuffer = await fetchBuffer(packageUrl, fetchImpl);
  fs.mkdirSync(path.dirname(packagePath), { recursive: true });
  fs.writeFileSync(packagePath, packageBuffer);

  const tempDir = `${extractDir}.tmp-${process.pid}-${Date.now()}`;
  fs.rmSync(tempDir, { recursive: true, force: true });
  let zipEntries = [];
  let tarEntries = [];
  try {
    zipEntries = extractZipBuffer(packageBuffer, tempDir);
    const preferredTarPath = path.join(tempDir, `${appId}.tar`);
    const tarPath = fs.existsSync(preferredTarPath)
      ? preferredTarPath
      : zipEntries
        .map((entry) => path.join(tempDir, ...entry.replace(/\\/g, "/").split("/")))
        .find((file) => /\.tar$/i.test(file) && fs.existsSync(file));
    if (!tarPath) throw new Error(`Cannot find ${appId}.tar in latest game package`);
    const tarDir = path.join(tempDir, "tar");
    tarEntries = extractTarBuffer(fs.readFileSync(tarPath), tarDir);
    const gameJsPath = path.join(tarDir, "game.js");
    if (!fs.existsSync(gameJsPath)) throw new Error("Cannot find tar/game.js in latest game package");
    replaceDirectoryWithBackup(tempDir, extractDir);
    const finalManifestPath = path.join(extractDir, "Manifest.xml");
    const finalGameJsPath = path.join(extractDir, "tar", "game.js");
    return {
      packageUrl,
      packagePath,
      packageBytes: packageBuffer.length,
      packageSha256: sha256(packageBuffer),
      extractDir,
      zipEntryCount: zipEntries.length,
      tarEntryCount: tarEntries.length,
      manifestPath: finalManifestPath,
      manifestAppVersion: readAppVersionFromManifestPath(finalManifestPath),
      gameJsPath: finalGameJsPath,
      gameJsSha256: sha256(fs.readFileSync(finalGameJsPath)),
    };
  } catch (err) {
    fs.rmSync(tempDir, { recursive: true, force: true });
    throw err;
  }
}
