import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

export class ClientAnalysisVersionConflictError extends Error {
  constructor({ appVersion, expectedSha256, actualSha256 }) {
    super(`Client analysis version ${appVersion} already has a different source SHA256`);
    this.name = "ClientAnalysisVersionConflictError";
    this.code = "CLIENT_ANALYSIS_VERSION_CONFLICT";
    this.appVersion = appVersion;
    this.expectedSha256 = expectedSha256;
    this.actualSha256 = actualSha256;
  }
}

async function readJsonIfExists(filePath) {
  try {
    return JSON.parse(await readFile(filePath, "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}

function createTempPath(parentDir, label) {
  return path.join(parentDir, `.${label}.tmp-${process.pid}-${randomUUID()}`);
}

async function requireGeneratedDirectory(tempDir) {
  const generatedPath = path.join(tempDir, "generated");
  const generatedStats = await stat(generatedPath);
  if (!generatedStats.isDirectory()) {
    throw new Error(`Client analysis build did not create generated directory: ${generatedPath}`);
  }
}

export async function publishClientVersion({ analysisRoot, input, toolVersion, build }) {
  const versionsRoot = path.join(analysisRoot, "versions");
  const versionDir = path.join(versionsRoot, input.appVersion);
  const manifestPath = path.join(versionDir, "manifest.json");
  const existingManifest = await readJsonIfExists(manifestPath);

  if (existingManifest) {
    if (existingManifest.sourceSha256 !== input.sourceSha256) {
      throw new ClientAnalysisVersionConflictError({
        appVersion: input.appVersion,
        expectedSha256: existingManifest.sourceSha256,
        actualSha256: input.sourceSha256
      });
    }
    return {
      status: "existing",
      versionDir,
      manifest: existingManifest,
      latest: await readJsonIfExists(path.join(analysisRoot, "latest.json"))
    };
  }

  await mkdir(versionsRoot, { recursive: true });
  const tempDir = createTempPath(versionsRoot, input.appVersion);
  const latestPath = path.join(analysisRoot, "latest.json");

  try {
    await mkdir(tempDir);
    await build({ tempDir, input });
    await requireGeneratedDirectory(tempDir);

    const manifest = {
      appVersion: input.appVersion,
      sourceSha256: input.sourceSha256,
      sourceSize: input.sourceSize,
      toolVersion,
      generatedAtUtc: new Date().toISOString()
    };
    await writeFile(path.join(tempDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    await rename(tempDir, versionDir);

    const latest = {
      appVersion: input.appVersion,
      sourceSha256: input.sourceSha256,
      sourceSize: input.sourceSize,
      versionDir: `versions/${input.appVersion}`
    };
    const latestTempPath = createTempPath(analysisRoot, "latest.json");
    await writeFile(latestTempPath, `${JSON.stringify(latest, null, 2)}\n`);
    await rename(latestTempPath, latestPath);

    return { status: "published", versionDir, manifest, latest };
  } catch (error) {
    await rm(tempDir, { recursive: true, force: true });
    throw error;
  }
}
