import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { createAutomationState } from "./automation-state.mjs";
import { createRepeatedBusinessRejectionBreaker } from "./repeated-business-rejection-breaker.mjs";
import { runRegularAutoLoopDriver } from "./regular-auto-loop-line.mjs";

function openPersistedBreaker(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rbrb-loop-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const statePath = path.join(dir, "guard.json");
  const breaker = createRepeatedBusinessRejectionBreaker({ enabled: true, statePath, now: () => 1000 });
  for (const module of ["A", "B", "C", "A", "B"]) {
    const error = Object.assign(new Error("raw server detail"), {
      errMsg: { code: 5000, args: ["arg-id"], msg: "raw server detail" },
      automationClassification: { category: "business-rejected" },
    });
    breaker.observeBusinessRejection({ cycle: 1, module, error, nowMs: 1000 });
  }
  assert.equal(breaker.isOpen(), true);
  return statePath;
}

test("跨重启持久guard在常规loop：多轮不进入业务/心跳，不用已排队请求，不重连或重启", async (t) => {
  const statePath = openPersistedBreaker(t);
  const previous = { ACTION: process.env.ACTION, MAX_CYCLES: process.env.MAX_CYCLES, LOOP_INTERVAL_SECONDS: process.env.LOOP_INTERVAL_SECONDS };
  process.env.ACTION = "loop";
  process.env.MAX_CYCLES = "2";
  process.env.LOOP_INTERVAL_SECONDS = "10";
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
  const restarted = createRepeatedBusinessRejectionBreaker({ enabled: false, statePath, now: () => 5_000_000 });
  assert.equal(restarted.isOpen(), true, "new process with config off still respects persisted guard");
  const logs = [];
  const originalLog = console.log;
  console.log = (...parts) => logs.push(parts.map((part) => String(part)).join(" "));
  t.after(() => { console.log = originalLog; });
  const calls = { run: 0, wait: 0, request: 0, reopen: 0, close: 0, finalize: 0 };
  let clock = 100_000;
  const options = {
    waitFn: async (ms) => { clock += Number(ms) || 0; },
    delayNowFn: () => clock,
    nowFn: () => clock,
  };
  const ws = {
    async request() { calls.request++; throw new Error("must not be called"); },
    async replaceTransport() { calls.reopen++; throw new Error("must not be called"); },
    close() { calls.close++; },
  };
  const context = {
    ws, gsToken: "token", syncValue: {}, options, gsInfo: {}, gsLoginArg: {},
    runGardenCycle: async () => { calls.run++; throw new Error("must not be called"); },
    waitWithOnlineHeartTick: async () => { calls.wait++; throw new Error("must not be called"); },
    finalizeUserStopped: async () => { calls.finalize++; },
    repeatedBusinessRejectionBreaker: restarted,
  };
  const handled = await runRegularAutoLoopDriver(context, createAutomationState());
  assert.equal(handled, true);
  assert.deepEqual(calls, { run: 0, wait: 0, request: 0, reopen: 0, close: 1, finalize: 0 });
  const held = logs.map((line) => { try { return JSON.parse(line); } catch { return null; } }).filter((entry) => entry?.step === "businessRejectionBreakerHeld");
  assert.equal(held.length, 2, "each loop iteration must enumerate held without sending");
  for (const entry of held) {
    assert.equal(entry.reason, "repeated-business-rejected");
    assert.equal(entry.status, "open");
    assert.equal(entry.persisted, true);
  }
  const text = held.map((entry) => JSON.stringify(entry)).join("\n");
  assert.equal(text.includes("raw server detail"), false);
  assert.equal(text.includes("arg-id"), false);
  assert.equal(/session-expired|session-degraded/i.test(text), false);
  assert.equal(restarted.isOpen(), true, "healthy wait ticks/process elapsed time do not clear guard");
});
