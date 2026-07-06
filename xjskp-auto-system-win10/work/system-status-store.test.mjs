import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { listLogFiles, readJsonFileSafe } from "./system/status-store.mjs";

test("readJsonFileSafe returns invalid-json instead of throwing for partial status files", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-status-"));
  try {
    const file = path.join(dir, "garden-status.json");
    await writeFile(file, "{\"updatedAt\":", "utf8");

    const result = await readJsonFileSafe(file);

    assert.equal(result.ok, false);
    assert.equal(result.errorType, "invalid-json");
    assert.equal(result.path, file);
  }
  finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("listLogFiles returns newest automation logs first", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-logs-"));
  try {
    await writeFile(path.join(dir, "auto-plant-20260629-100000.log"), "old", "utf8");
    await writeFile(path.join(dir, "auto-plant-20260629-110000.log"), "new", "utf8");
    await writeFile(path.join(dir, "notes.txt"), "skip", "utf8");

    const logs = await listLogFiles(dir);

    assert.deepEqual(logs.map((item) => item.name), [
      "auto-plant-20260629-110000.log",
      "auto-plant-20260629-100000.log",
    ]);
  }
  finally {
    await rm(dir, { recursive: true, force: true });
  }
});
