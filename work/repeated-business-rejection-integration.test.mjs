import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { createGateway, createHarvestExperienceConfig } from "./account-command-gateway-test-support.mjs";
import { createAutomationAccountCommandGateway } from "./automation-experience-guard-ws.mjs";
import { createPersistentExperienceLevelGuard } from "./experience-guard-state.mjs";
import { createCycleErrorRecorder } from "./cycle-error-ledger-line.mjs";
import { requestSyncNow } from "./game-protocol-gateway.mjs";
import {
  REPEATED_BUSINESS_REJECTION_CIRCUIT_OPEN_REASON,
  createRepeatedBusinessRejectionBreaker,
  isRepeatedBusinessRejectionCircuitOpenError,
} from "./repeated-business-rejection-breaker.mjs";

const RAW_SECRET = "raw-server-message-leak-canary";
function tempPath(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rbrb-integration-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "guard.json");
}
function rejection(code = 5000) {
  const error = new Error("gateway raw " + RAW_SECRET);
  error.errMsg = { code, args: ["arg-secret-id"], msg: RAW_SECRET };
  error.automationClassification = { category: "business-rejected", iface: "gs.demo.q" };
  return error;
}
function feed(breaker, module, code = 5000) {
  return breaker.observeBusinessRejection({ cycle: 1, module, error: rejection(code), nowMs: 1000 });
}
function openBreaker(t) {
  const breaker = createRepeatedBusinessRejectionBreaker({ enabled: true, statePath: tempPath(t), now: () => 1000 });
  for (const module of ["A", "B", "C", "A"]) feed(breaker, module);
  const fifth = feed(breaker, "B");
  assert.equal(fifth.opened, true);
  return breaker;
}

test("发送边界：guard打开后后续请求不触达transport，抛中性专用错误", async (t) => {
  const breaker = openBreaker(t);
  let calls = 0;
  const gateway = createGateway({ async request() { calls++; return { v: {}, m: null }; } }, { requestGate: breaker });
  for (const iface of ["gs.demo.first", "gs.demo.second"]) {
    await assert.rejects(gateway.request(iface, {}), (err) => isRepeatedBusinessRejectionCircuitOpenError(err));
  }
  assert.equal(calls, 0);
  assert.equal(isRepeatedBusinessRejectionCircuitOpenError(new Error("other")), false);
});

test("已入队在途的请求不被取消；它完成后，先前排队的下一请求在发送边界被截停", async (t) => {
  const breaker = createRepeatedBusinessRejectionBreaker({ enabled: true, statePath: tempPath(t), now: () => 1000 });
  for (const module of ["A", "A", "B", "B"]) feed(breaker, module);
  let releaseFirst;
  const calls = [];
  const transport = { async request(iface) {
    calls.push(iface);
    if (iface === "gs.demo.first") await new Promise((resolve) => { releaseFirst = resolve; });
    return { v: { sentinel: iface }, m: null };
  } };
  const gateway = createGateway(transport, { requestGate: breaker });
  const first = gateway.request("gs.demo.first", {});
  while (!releaseFirst) await new Promise((resolve) => setImmediate(resolve));
  const second = gateway.request("gs.demo.second", {});
  const third = gateway.request("gs.demo.third", {});
  assert.equal(feed(breaker, "C").opened, true);
  releaseFirst();
  const firstResult = await first;
  assert.equal(firstResult.v.sentinel, "gs.demo.first");
  await assert.rejects(second, isRepeatedBusinessRejectionCircuitOpenError);
  await assert.rejects(third, isRepeatedBusinessRejectionCircuitOpenError);
  assert.deepEqual(calls, ["gs.demo.first"]);
});

test("记录器只在已收到结构化5000后累计；触发后阻断下一请求，模块健康/日志脱敏枚举不计原始值", async (t) => {
  const breaker = createRepeatedBusinessRejectionBreaker({ enabled: true, statePath: tempPath(t), now: () => 500_000 });
  const cycleErrors = [];
  const health = [];
  const logs = [];
  const originalLog = console.log;
  console.log = (...parts) => logs.push(parts.map((part) => String(part)).join(" "));
  t.after(() => { console.log = originalLog; });
  const nowAuthority = {
    trusted: false, sampleMaxAgeMs: 120_000, rejectionReason: "sample-expired",
    lastAcceptedSample: { lastValidatedAtMs: 1000, acceptedAtMs: 1000 },
    lastAttempt: { decision: "missing-server-time", responseAtMs: 400_000, serverMs: null },
  };
  const recorder = createCycleErrorRecorder({
    cycle: 1, cycleErrors,
    moduleHealth: { failure(name) { health.push(name); } },
    businessRejectionBreaker: breaker,
    getTimeAuthority: () => nowAuthority,
  });
  const calls = [];
  const transport = { async request(iface) {
    calls.push(iface);
    return iface === "gs.demo.after"
      ? { v: { acceptedAfterBreaker: true }, m: null }
      : { v: {}, m: { code: 5000, args: ["arg-secret-id"], msg: RAW_SECRET } };
  } };
  const gateway = createGateway(transport, { requestGate: breaker });
  const sequence = [["M1", "M1", "M2", "M2", "M3"]];
  for (const [index, module] of sequence[0].entries()) {
    try {
      await requestSyncNow(gateway, "token-is-never-stored", "gs.demo.q", {});
      assert.fail("must throw business-rejected before threshold");
    } catch (error) {
      assert.equal(breaker.isOpen(), false, "pre-" + (index + 1));
      recorder(module, error);
    }
  }
  assert.equal(calls.length, 5);
  assert.equal(breaker.isOpen(), true);
  assert.equal(breaker.snapshot().count, 5);
  assert.deepEqual(breaker.snapshot().modules, ["M1", "M2", "M3"]);
  assert.equal(breaker.snapshot().heartbeat.status, "sample-expired");
  assert.equal(breaker.snapshot().heartbeat.corroborated, true);
  assert.equal(breaker.snapshot().persisted, true);
  const openedLog = logs.map((line) => { try { return JSON.parse(line); } catch { return null; } }).find((entry) => entry?.step === "businessRejectionBreakerOpened");
  assert.ok(openedLog, "must enumerate opening with existing log channel");
  assert.equal(openedLog.reason, "repeated-business-rejected");
  assert.equal(openedLog.corroborated, true);
  assert.equal(JSON.stringify(openedLog).includes(RAW_SECRET), false);
  assert.equal(JSON.stringify(openedLog).includes("arg-secret-id"), false);
  assert.equal(JSON.stringify(openedLog).includes("token-is-never-stored"), false);
  assert.equal(openedLog.signature, breaker.snapshot().signature);
  const logsBeforeBlocked = logs.length;
  let blocked;
  try { await requestSyncNow(gateway, "token-is-never-stored", "gs.demo.after", {}); assert.fail("must block"); }
  catch (error) { blocked = error; }
  assert.equal(isRepeatedBusinessRejectionCircuitOpenError(blocked), true);
  assert.equal(calls.length, 5, "trigger opened must block before transport");
  recorder("M4", blocked);
  assert.equal(breaker.snapshot().count, 5, "blocked attempts must not inflate received rejection counts");
  assert.equal(health.includes("M4"), true, "blocked module still enumerated through module health");
  const blockedEntry = cycleErrors.at(-1);
  assert.equal(blockedEntry.category, "request-blocked");
  assert.equal(blockedEntry.skipped, true);
  assert.equal(blockedEntry.reason, REPEATED_BUSINESS_REJECTION_CIRCUIT_OPEN_REASON);
  assert.equal(blockedEntry.message.includes(RAW_SECRET), false);
  const newLogs = logs.slice(logsBeforeBlocked).join("\n");
  assert.equal(newLogs.includes(RAW_SECRET), false);
  assert.equal(newLogs.includes("arg-secret-id"), false);
  assert.equal(newLogs.includes("token-is-never-stored"), false);
  assert.match(newLogs, /request-blocked/);
});

test("记录器不把普通业务拒绝、额度拒绝、经验保护和超时计入；未达阈值正常放行", async (t) => {
  const breaker = createRepeatedBusinessRejectionBreaker({ enabled: true, statePath: tempPath(t), now: () => 1000 });
  const cycleErrors = [];
  const recorder = createCycleErrorRecorder({ cycle: 1, cycleErrors, businessRejectionBreaker: breaker });
  let calls = 0;
  const gateway = createGateway({ async request() { calls++; return { v: {}, m: null }; } }, { requestGate: breaker });
  const benign = [
    Object.assign(new Error("quota"), { errMsg: { code: 12 }, automationClassification: { category: "business-rejected" } }),
    Object.assign(new Error("not joined"), { errMsg: { code: 301 }, automationClassification: { category: "business-rejected" } }),
    Object.assign(new Error("timeout"), { code: "ETIMEDOUT" }),
    Object.assign(new Error("experience"), { reason: "experience-guard", category: "experience-guard" }),
    Object.assign(new Error("blocked action"), { reason: "experience-action-blocked", category: "experience-guard", errMsg: { code: 5000 } }),
  ];
  recorder("M0", benign[0]);
  recorder("M1", benign[1]);
  recorder("M2", benign[2]);
  assert.throws(() => recorder("M3", benign[3]), /experience/);
  recorder("M4", benign[4]);
  assert.equal(breaker.isOpen(), false);
  assert.equal(breaker.snapshot().count, 0);
  const result = await gateway.request("gs.demo.ok", {});
  assert.deepEqual(result.v, {});
  assert.equal(calls, 1);
});


test("生产createAutomationAccountCommandGateway接受breaker选项并复用同一发送闸门", async (t) => {
  const breaker = openBreaker(t);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rbrb-wrapper-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const levelGuard = createPersistentExperienceLevelGuard({ profileId: "fixture", statePath: path.join(dir, "level.json") });
  let calls = 0;
  const gateway = createAutomationAccountCommandGateway({ async request() { calls++; return { v: {}, m: null }; } }, "token", {}, {
    profileId: "fixture",
    experienceLevelGuard: levelGuard,
    experienceConfig: createHarvestExperienceConfig(),
    repeatedBusinessRejectionBreaker: breaker,
  });
  await assert.rejects(gateway.request("gs.demo.blockedByInjectedGuard", {}), isRepeatedBusinessRejectionCircuitOpenError);
  assert.equal(calls, 0);
});
