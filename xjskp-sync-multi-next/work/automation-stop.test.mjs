import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  clearAutomationStopRequest,
  readAutomationStopRequest,
  writeAutomationStopRequest,
} from "./automation-stop.mjs";
import { runGardenCycle } from "./inspect-garden-dryrun.mjs";

test("stop request is profile scoped and cleared before the next start", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "automation-stop-"));
  try {
    const p1Path = path.join(dir, "p1-stop.json");
    const p2Path = path.join(dir, "p2-stop.json");
    await writeAutomationStopRequest(p1Path, "user-stop");
    assert.equal((await readAutomationStopRequest(p1Path)).reason, "user-stop");
    assert.equal(await readAutomationStopRequest(p2Path), null);
    await clearAutomationStopRequest(p1Path);
    assert.equal(await readAutomationStopRequest(p1Path), null);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("stop request persists only the stop contract and malformed data fails closed", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "automation-stop-invalid-"));
  const stopPath = path.join(dir, "main", "team-order-stop.json");
  const originalConsoleError = console.error;
  const errors = [];
  console.error = (...args) => errors.push(args.join(" "));
  try {
    await writeAutomationStopRequest(stopPath, "user-stop");
    const raw = JSON.parse(await fs.readFile(stopPath, "utf8"));
    assert.deepEqual(Object.keys(raw).sort(), ["profileId", "reason", "requestedAt"]);
    assert.equal(raw.profileId, "main");
    assert.equal(typeof raw.requestedAt, "string");

    await fs.writeFile(stopPath, "{broken", "utf8");
    const malformed = await readAutomationStopRequest(stopPath);
    assert.equal(malformed.reason, "invalid-stop-request");
    assert.equal(malformed.profileId, "main");
    assert.equal(errors.length, 1);
  } finally {
    console.error = originalConsoleError;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("an aborted garden cycle rejects before issuing another request", async () => {
  const controller = new AbortController();
  controller.abort("user-stop");
  let requestCount = 0;
  const ws = {
    async request() {
      requestCount++;
      return { d: {}, n: "test" };
    },
  };

  await assert.rejects(
    () => runGardenCycle(ws, "gs-token", {}, 1, { signal: controller.signal }),
    (error) => error?.reason === "user-stopped" && /用户停止/.test(error.message),
  );
  assert.equal(requestCount, 0);
});
