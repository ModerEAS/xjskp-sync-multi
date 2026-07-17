import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { readClientInput, ClientAnalysisInputError } from "../src/input.mjs";
import {
  publishClientVersion,
  ClientAnalysisVersionConflictError
} from "../src/publish.mjs";

async function createFixtureRoot({ appVersion = "1.2.3", source = "const a=1;" } = {}) {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "xjskp-client-analysis-"));
  await fs.mkdir(path.join(rootDir, "work", "game-pkg-latest", "tar"), { recursive: true });
  await fs.writeFile(
    path.join(rootDir, "work", "latest-game-info.json"),
    JSON.stringify({ data: { appVersion } })
  );
  await fs.writeFile(path.join(rootDir, "work", "game-pkg-latest", "tar", "game.js"), source);
  return rootDir;
}

async function withTempDir(callback) {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "xjskp-client-analysis-test-"));
  try {
    return await callback(rootDir);
  } finally {
    await fs.rm(rootDir, { recursive: true, force: true });
  }
}

async function buildFixture({ tempDir }) {
  const generatedDir = path.join(tempDir, "generated");
  await fs.mkdir(generatedDir, { recursive: true });
  await fs.writeFile(path.join(generatedDir, "fixture.txt"), "generated");
}

test("rejects missing client version and game source with typed input errors", async () => {
  await withTempDir(async (rootDir) => {
    await fs.mkdir(path.join(rootDir, "work", "game-pkg-latest", "tar"), { recursive: true });
    await fs.writeFile(path.join(rootDir, "work", "latest-game-info.json"), JSON.stringify({ data: {} }));

    await assert.rejects(
      readClientInput({ rootDir }),
      (error) => error instanceof ClientAnalysisInputError
        && error.code === "CLIENT_ANALYSIS_INPUT_INVALID"
        && error.path.endsWith("latest-game-info.json")
    );

    await fs.writeFile(
      path.join(rootDir, "work", "latest-game-info.json"),
      JSON.stringify({ data: { appVersion: "1.2.3" } })
    );
    await assert.rejects(
      readClientInput({ rootDir }),
      (error) => error instanceof ClientAnalysisInputError
        && error.code === "CLIENT_ANALYSIS_INPUT_MISSING"
        && error.path.endsWith("game.js")
    );
  });
});

test("publishes a fixture version and returns the existing result for the same input", async () => {
  const fixtureRoot = await createFixtureRoot();
  await withTempDir(async (analysisRoot) => {
    try {
      const input = await readClientInput({ rootDir: fixtureRoot });
      const result = await publishClientVersion({
        analysisRoot,
        input,
        toolVersion: "1.0.0",
        build: buildFixture
      });

      assert.equal(result.status, "published");
      assert.equal(result.versionDir, path.join(analysisRoot, "versions", "1.2.3"));
      assert.equal(result.manifest.sourceSha256, createHash("sha256").update("const a=1;").digest("hex"));
      assert.equal(result.manifest.sourceSize, Buffer.byteLength("const a=1;"));
      assert.equal((await fs.stat(path.join(result.versionDir, "generated"))).isDirectory(), true);

      const latest = JSON.parse(await fs.readFile(path.join(analysisRoot, "latest.json"), "utf8"));
      assert.deepEqual(latest, {
        appVersion: "1.2.3",
        sourceSha256: input.sourceSha256,
        sourceSize: input.sourceSize,
        versionDir: "versions/1.2.3"
      });

      const existing = await publishClientVersion({
        analysisRoot,
        input,
        toolVersion: "1.0.0",
        build: buildFixture
      });
      assert.equal(existing.status, "existing");
      assert.equal(existing.versionDir, result.versionDir);
    } finally {
      await fs.rm(fixtureRoot, { recursive: true, force: true });
    }
  });
});

test("rejects a conflicting version without replacing latest", async () => {
  const firstRoot = await createFixtureRoot({ source: "const a=1;" });
  const secondRoot = await createFixtureRoot({ source: "const b=2;" });
  await withTempDir(async (analysisRoot) => {
    try {
      const firstInput = await readClientInput({ rootDir: firstRoot });
      const secondInput = await readClientInput({ rootDir: secondRoot });
      await publishClientVersion({ analysisRoot, input: firstInput, toolVersion: "1.0.0", build: buildFixture });
      const latestBefore = await fs.readFile(path.join(analysisRoot, "latest.json"), "utf8");

      await assert.rejects(
        publishClientVersion({ analysisRoot, input: secondInput, toolVersion: "1.0.0", build: buildFixture }),
        (error) => error instanceof ClientAnalysisVersionConflictError
          && error.code === "CLIENT_ANALYSIS_VERSION_CONFLICT"
      );
      assert.equal(await fs.readFile(path.join(analysisRoot, "latest.json"), "utf8"), latestBefore);
    } finally {
      await Promise.all([
        fs.rm(firstRoot, { recursive: true, force: true }),
        fs.rm(secondRoot, { recursive: true, force: true })
      ]);
    }
  });
});

test("does not publish a version or latest when build fails", async () => {
  const fixtureRoot = await createFixtureRoot();
  await withTempDir(async (analysisRoot) => {
    try {
      const input = await readClientInput({ rootDir: fixtureRoot });
      await assert.rejects(
        publishClientVersion({
          analysisRoot,
          input,
          toolVersion: "1.0.0",
          build: async () => { throw new Error("fixture build failure"); }
        }),
        /fixture build failure/
      );
      await assert.rejects(fs.stat(path.join(analysisRoot, "versions", "1.2.3")), { code: "ENOENT" });
      await assert.rejects(fs.stat(path.join(analysisRoot, "latest.json")), { code: "ENOENT" });
      const entries = await fs.readdir(path.join(analysisRoot, "versions"));
      assert.deepEqual(entries, []);
    } finally {
      await fs.rm(fixtureRoot, { recursive: true, force: true });
    }
  });
});
