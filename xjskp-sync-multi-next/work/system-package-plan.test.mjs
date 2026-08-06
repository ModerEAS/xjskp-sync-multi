import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { buildPackagePlan, createGreenPackage } from "./system/package-green.mjs";

const repoRoot = path.resolve(import.meta.dirname, "..");

test("buildPackagePlan defaults to the canonical release package directory", () => {
  const rootDir = repoRoot;
  const plan = buildPackagePlan({ rootDir, nodeExe: "C:\\node\\node.exe" });

  assert.equal(
    path.normalize(plan.outputDir),
    path.join(rootDir, "release", "xjskp-sync-multi-next"),
  );
});

test("buildPackagePlan keeps the portable package focused on runtime files", () => {
  const rootDir = repoRoot;
  const outputDir = path.join(rootDir, "release", "xjskp-sync-multi-next");
  const plan = buildPackagePlan({ rootDir, outputDir, nodeExe: "C:\\node\\node.exe" });
  const destinations = plan.entries.map((entry) => entry.to.replace(/\\/g, "/"));

  assert(destinations.includes("package.json"));
  assert(destinations.includes("启动系统.cmd"));
  assert(destinations.includes("查询最新游戏版本.cmd"));
  assert(destinations.includes("work/system/server.mjs"));
  assert(destinations.includes("work/package-system.ps1"));
  assert(destinations.includes("work/inspect-garden-dryrun.mjs"));
  assert(destinations.includes("work/automation-stop.mjs"));
  assert(destinations.includes("work/official-game-info.mjs"));
  assert(destinations.includes("work/query-official-game-version.mjs"));
  assert(destinations.includes("work/cyclic-note-state.mjs"));
  assert(destinations.includes("work/cyclic-story-state.mjs"));
  assert(destinations.includes("work/team-order-state.mjs"));
  assert(destinations.includes("work/team-order-runner.mjs"));
  assert(destinations.includes("work/team-order-archive.mjs"));
  assert(destinations.includes("work/experience-settlement.mjs"));
  assert(destinations.includes("work/team-order-experience-history.mjs"));
  assert(destinations.includes("work/g-data.fe15e.text"));
  assert(destinations.includes("work/game-pkg-latest/Manifest.xml"));
  assert(destinations.includes("work/game-pkg-latest/tar/game.js"));
  assert(destinations.includes("work/game-pkg-latest/tar/modules.json"));
  assert(destinations.includes("bin/node/node.exe"));

  assert.equal(destinations.some((item) => item.startsWith("outputs/")), false);
  assert.equal(destinations.some((item) => item.includes("site-inspect/")), false);
  assert.equal(destinations.some((item) => item.endsWith(".test.mjs")), false);
  assert.equal(destinations.some((item) => item.includes("generate-flower")), false);
});

test("createGreenPackage writes a portable marker and readable Chinese run guide", async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "xjskp-package-"));
  const outputDir = path.join(tempRoot, "release", "xjskp-sync-multi-next");
  const nodeExe = path.join(tempRoot, "node.exe");
  const legacyTimestampFile = path.join(tempRoot, "work", "game-pkg", "tar", "_fileList");
  await fs.writeFile(path.join(tempRoot, "package.json"), "{}\n", "utf8");
  await fs.writeFile(path.join(tempRoot, "启动系统.cmd"), "@echo off\n", "utf8");
  await fs.mkdir(path.dirname(legacyTimestampFile), { recursive: true });
  await fs.writeFile(legacyTimestampFile, "legacy package file list\n", "utf8");
  const legacyDate = new Date("1970-01-01T00:00:00.000Z");
  await fs.utimes(legacyTimestampFile, legacyDate, legacyDate);
  await fs.writeFile(nodeExe, "fake node\n", "utf8");

  await createGreenPackage({ rootDir: tempRoot, outputDir, nodeExe });

  const marker = await fs.readFile(path.join(outputDir, "PORTABLE-RUNTIME.txt"), "utf8");
  const readme = await fs.readFile(path.join(outputDir, "README-RUN.txt"), "utf8");

  assert.match(marker, /xjskp-sync-multi-next/);
  assert.match(readme, /鲜花小镇自动化控制台/);
  assert.match(readme, /多账号并行/);
  assert.match(readme, /默认最多 3 个账号/);
  assert.match(readme, /run-auto-plant\.cmd.*单账号/);
  const packagedLegacyTimestampFile = await fs.stat(path.join(outputDir, "work", "game-pkg", "tar", "_fileList"));
  assert.equal(packagedLegacyTimestampFile.mtime.getFullYear(), 1980);
  await assert.doesNotReject(() => fs.access(path.join(outputDir, "runtime", "accounts")));
});

test("createGreenPackage preserves runtime settings and desired loops when overwriting an existing package", async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "xjskp-package-"));
  const outputDir = path.join(tempRoot, "release", "xjskp-sync-multi-next");
  const nodeExe = path.join(tempRoot, "node.exe");
  const settingsPath = path.join(outputDir, "runtime", "settings", "main.json");
  const desiredPath = path.join(outputDir, "runtime", "system", "desired-runs", "main.json");
  await fs.mkdir(path.dirname(settingsPath), { recursive: true });
  await fs.mkdir(path.dirname(desiredPath), { recursive: true });
  await fs.writeFile(path.join(tempRoot, "package.json"), "{}\n", "utf8");
  await fs.writeFile(path.join(tempRoot, "鍚姩绯荤粺.cmd"), "@echo off\n", "utf8");
  await fs.writeFile(nodeExe, "fake node\n", "utf8");
  await fs.writeFile(settingsPath, JSON.stringify({ flowerRackTargetArtId: 305101 }), "utf8");
  await fs.writeFile(desiredPath, JSON.stringify({
    profileId: "main",
    desiredState: "running",
  }), "utf8");

  await createGreenPackage({ rootDir: tempRoot, outputDir, nodeExe });

  assert.deepEqual(JSON.parse(await fs.readFile(settingsPath, "utf8")), {
    flowerRackTargetArtId: 305101,
  });
  assert.equal(
    JSON.parse(await fs.readFile(desiredPath, "utf8")).desiredState,
    "running",
  );
});

test("createGreenPackage merges canonical runtime accounts into custom output packages", async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "xjskp-package-"));
  const canonicalOutputDir = path.join(tempRoot, "release", "xjskp-sync-multi-next");
  const outputDir = path.join(tempRoot, "release", "custom-package");
  const nodeExe = path.join(tempRoot, "node.exe");
  await fs.writeFile(path.join(tempRoot, "package.json"), "{}\n", "utf8");
  await fs.writeFile(nodeExe, "fake node\n", "utf8");

  const oldDate = new Date("2026-01-01T00:00:00.000Z");
  const newDate = new Date("2026-02-01T00:00:00.000Z");
  await writeRuntimeFile(path.join(tempRoot, "runtime"), "accounts/root-only.json", "root", oldDate);
  await writeRuntimeFile(path.join(canonicalOutputDir, "runtime"), "accounts/canonical-only.json", "canonical", oldDate);
  await writeRuntimeFile(path.join(canonicalOutputDir, "runtime"), "accounts/shared.json", "canonical-new", newDate);
  await writeRuntimeFile(path.join(outputDir, "runtime"), "accounts/custom-only.json", "custom", oldDate);
  await writeRuntimeFile(path.join(outputDir, "runtime"), "accounts/shared.json", "custom-old", oldDate);

  await createGreenPackage({ rootDir: tempRoot, outputDir, nodeExe });

  const accountDir = path.join(outputDir, "runtime", "accounts");
  await assert.rejects(() => fs.access(path.join(accountDir, "root-only.json")));
  assert.equal(await fs.readFile(path.join(accountDir, "canonical-only.json"), "utf8"), "canonical");
  assert.equal(await fs.readFile(path.join(accountDir, "custom-only.json"), "utf8"), "custom");
  assert.equal(await fs.readFile(path.join(accountDir, "shared.json"), "utf8"), "canonical-new");
});

async function writeRuntimeFile(runtimeDir, relativePath, content, mtime) {
  const filePath = path.join(runtimeDir, relativePath);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content, "utf8");
  await fs.utimes(filePath, mtime, mtime);
}
