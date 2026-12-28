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
import {
  createTeamOrderArchive,
  createTeamOrderRunId,
} from "./team-order-archive.mjs";
import { runGardenCycle } from "./inspect-garden-dryrun.mjs";
import * as automation from "./inspect-garden-dryrun.mjs";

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
  const sentinelDir = "SENTINEL_ACCOUNT_DIR_7f3a";
  const stopPath = path.join(dir, sentinelDir, "SENTINEL_STOP_FILE.json");
  const originalConsoleError = console.error;
  const errors = [];
  console.error = (...args) => errors.push(args.join(" "));
  try {
    await writeAutomationStopRequest(stopPath, "user-stop");
    const raw = JSON.parse(await fs.readFile(stopPath, "utf8"));
    assert.deepEqual(Object.keys(raw).sort(), ["profileId", "reason", "requestedAt"]);
    assert.equal(raw.profileId, sentinelDir);
    assert.equal(typeof raw.requestedAt, "string");

    await fs.writeFile(stopPath, "{broken", "utf8");
    const malformed = await readAutomationStopRequest(stopPath);
    assert.equal(malformed.reason, "invalid-stop-request");
    assert.equal(malformed.profileId, sentinelDir);
    assert.equal(errors.length, 1);
    let rawParseMessage = null;
    try { JSON.parse("{broken"); } catch (error) { rawParseMessage = error.message; }
    assert.ok(rawParseMessage);
    assert.match(errors[0], /\[automation-stop\] failed to read stop request \(input:INVALID_STOP_REQUEST\)\./);
    assert.equal(errors[0].includes(sentinelDir), false);
    assert.equal(errors[0].includes("SENTINEL_STOP_FILE"), false);
    assert.equal(errors[0].includes(dir), false);
    assert.equal(errors[0].includes(rawParseMessage), false);
    assert.doesNotMatch(errors[0], /Unexpected|position|\{broken|[\\/]/);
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

test("heartbeat wait aborts immediately and issues no request after stop", async () => {
  const controller = new AbortController();
  let requestCount = 0;
  let waitStarted;
  const started = new Promise((resolve) => {
    waitStarted = resolve;
  });
  const waiting = automation.waitWithOnlineHeartTick(
    {
      async request() {
        requestCount++;
        return {};
      },
    },
    "gs-token",
    {},
    60_000,
    {
      signal: controller.signal,
      waitFn: async () => {
        waitStarted();
        await new Promise(() => {});
      },
      statusRefreshIntervalMs: 0,
      assetSyncIntervalMs: 0,
    },
  );

  await started;
  const requestCountAtStop = requestCount;
  controller.abort("user-stop");
  const outcome = await Promise.race([
    waiting.then(
      () => ({ kind: "resolved" }),
      (error) => ({ kind: "rejected", error }),
    ),
    new Promise((resolve) => setTimeout(() => resolve({ kind: "timeout" }), 100)),
  ]);

  assert.equal(outcome.kind, "rejected");
  assert.equal(outcome.error.reason, "user-stopped");
  assert.equal(requestCount, requestCountAtStop);
});

test("GS bootstrap stop between connect and login prevents the adjacent request", async () => {
  assert.equal(typeof automation.openGameWsSession, "function");
  const controller = new AbortController();
  let requestCount = 0;
  const ws = {
    async connect() {
      controller.abort("user-stop");
    },
    async request() {
      requestCount++;
      return {};
    },
  };

  await assert.rejects(
    () => automation.openGameWsSession(
      { host: "test.invalid", port_ssl: 443 },
      { token: "not-a-real-token" },
      null,
      {
        signal: controller.signal,
        wsFactory: () => ws,
      },
    ),
    (error) => error?.reason === "user-stopped",
  );
  assert.equal(requestCount, 0);
});

test("GS bootstrap abort wakes a pending connection request", async () => {
  const controller = new AbortController();
  let connectStarted;
  const started = new Promise((resolve) => {
    connectStarted = resolve;
  });
  const opening = automation.openGameWsSession(
    { host: "test.invalid", port_ssl: 443 },
    { token: "not-a-real-token" },
    null,
    {
      signal: controller.signal,
      wsFactory: () => ({
        async connect() {
          connectStarted();
          await new Promise(() => {});
        },
        async request() {
          throw new Error("login request must not start");
        },
        close() {},
      }),
    },
  );

  await started;
  controller.abort("user-stop");
  const outcome = await Promise.race([
    opening.then(
      () => ({ kind: "resolved" }),
      (error) => ({ kind: "rejected", error }),
    ),
    new Promise((resolve) => setTimeout(() => resolve({ kind: "timeout" }), 100)),
  ]);

  assert.equal(outcome.kind, "rejected");
  assert.equal(outcome.error.reason, "user-stopped");
});

test("a stop raised by the first reconnect attempt prevents the second attempt", async () => {
  const controller = new AbortController();
  let attempts = 0;
  const reopening = automation.reopenGameWsSessionWithRetry({
    ws: { close() {} },
    gsInfo: {},
    gsLoginArg: {},
    syncValue: {},
    signal: controller.signal,
    openSession: async () => {
      attempts++;
      controller.abort("user-stop");
      throw new Error("controlled reconnect failure");
    },
  });

  const outcome = await Promise.race([
    reopening.then(
      () => ({ kind: "resolved" }),
      (error) => ({ kind: "rejected", error }),
    ),
    new Promise((resolve) => setTimeout(() => resolve({ kind: "timeout" }), 100)),
  ]);

  assert.equal(outcome.kind, "rejected");
  assert.equal(outcome.error.reason, "user-stopped");
  assert.equal(attempts, 1);
});