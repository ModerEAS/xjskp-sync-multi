import assert from "node:assert/strict";
import test from "node:test";

import { writeStatusArtifacts } from "./status-artifact-writer.mjs";

test("writeStatusArtifacts retries transient EPERM rename failures and succeeds", () => {
  const files = new Map();
  let renameAttempts = 0;
  const fsModule = {
    mkdirSync() {},
    writeFileSync(targetPath, content) {
      files.set(targetPath, content);
    },
    renameSync(fromPath, toPath) {
      renameAttempts++;
      if (renameAttempts < 3) {
        const err = new Error(`EPERM: operation not permitted, rename '${fromPath}' -> '${toPath}'`);
        err.code = "EPERM";
        throw err;
      }
      files.set(toPath, files.get(fromPath));
      files.delete(fromPath);
    },
  };

  const results = writeStatusArtifacts([
    { path: "outputs/garden-status.html", content: "<html></html>" },
  ], {
    fsModule,
    maxRetries: 3,
    retryDelayMs: 0,
  });

  assert.equal(renameAttempts, 3);
  assert.deepEqual(results, [
    {
      path: "outputs/garden-status.html",
      ok: true,
      attempts: 3,
    },
  ]);
  assert.equal(files.get("outputs/garden-status.html"), "<html></html>");
});

test("writeStatusArtifacts keeps later status files updating when one target stays locked", () => {
  const files = new Map();
  const fsModule = {
    mkdirSync() {},
    writeFileSync(targetPath, content) {
      files.set(targetPath, content);
    },
    renameSync(fromPath, toPath) {
      if (toPath.endsWith("garden-status.html")) {
        const err = new Error(`EPERM: operation not permitted, rename '${fromPath}' -> '${toPath}'`);
        err.code = "EPERM";
        throw err;
      }
      files.set(toPath, files.get(fromPath));
      files.delete(fromPath);
    },
  };

  const results = writeStatusArtifacts([
    { path: "outputs/garden-status.html", content: "<html></html>" },
    { path: "outputs/garden-status.md", content: "# ok" },
    { path: "outputs/garden-status.json", content: "{}\n" },
  ], {
    fsModule,
    maxRetries: 2,
    retryDelayMs: 0,
  });

  assert.equal(results[0].ok, false);
  assert.equal(results[0].path, "outputs/garden-status.html");
  assert.equal(results[0].attempts, 2);
  assert.equal(results[0].errorCode, "EPERM");
  assert.equal(results[1].ok, true);
  assert.equal(results[2].ok, true);
  assert.equal(files.get("outputs/garden-status.md"), "# ok");
  assert.equal(files.get("outputs/garden-status.json"), "{}\n");
});

test("writeStatusArtifacts does not retry non-transient rename failures", () => {
  let renameAttempts = 0;
  const fsModule = {
    mkdirSync() {},
    writeFileSync() {},
    renameSync() {
      renameAttempts++;
      const err = new Error("EINVAL: invalid argument");
      err.code = "EINVAL";
      throw err;
    },
  };

  const results = writeStatusArtifacts([
    { path: "outputs/garden-status.json", content: "{}\n" },
  ], {
    fsModule,
    maxRetries: 5,
    retryDelayMs: 0,
  });

  assert.equal(renameAttempts, 1);
  assert.deepEqual(results, [{
    path: "outputs/garden-status.json",
    ok: false,
    attempts: 1,
    errorCode: "EINVAL",
    errorMessage: "EINVAL: invalid argument",
  }]);
});
