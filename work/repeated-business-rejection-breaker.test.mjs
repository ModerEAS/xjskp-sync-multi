import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  REPEATED_BUSINESS_REJECTION_HEARTBEAT_MAX_AGE_MS,
  REPEATED_BUSINESS_REJECTION_MIN_COUNT,
  REPEATED_BUSINESS_REJECTION_MIN_MODULES,
  REPEATED_BUSINESS_REJECTION_REASON,
  RepeatedBusinessRejectionCircuitOpenError,
  createRepeatedBusinessRejectionBreaker,
  evaluateHeartbeatCorroboration,
  getRepeatedBusinessRejectionSignature,
  isRepeatedBusinessRejectionBreakerEnabled,
  isRepeatedBusinessRejectionCircuitOpenError,
  resetRepeatedBusinessRejectionBreaker,
  resolveRepeatedBusinessRejectionBreakerStatePath,
} from "./repeated-business-rejection-breaker.mjs";

const RAW_SECRET = "raw-message-must-not-be-persisted";
function rejected(code = 5000, overrides = {}) {
  const error = new Error(`prefix ${RAW_SECRET}`);
  error.errMsg = { code, args: ["raw-arg-id-must-not-be-persisted"], msg: RAW_SECRET, ...overrides };
  error.automationClassification = { category: "business-rejected", iface: "gs.demo" };
  return error;
}
function tmpStatePath(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rbrb-unit-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "guard.json");
}
function feed(breaker, cycle, module, error = rejected(), extra = {}) {
  return breaker.observeBusinessRejection({ cycle, module, error, nowMs: extra.nowMs ?? 10_000, timeAuthority: extra.timeAuthority ?? null });
}

test("默认关且只有显式 true/1 才启用独立开关", () => {
  assert.equal(isRepeatedBusinessRejectionBreakerEnabled(undefined), false);
  assert.equal(isRepeatedBusinessRejectionBreakerEnabled({}), false);
  for (const value of ["", "0", "false", "yes", "on", "enabled"]) {
    assert.equal(isRepeatedBusinessRejectionBreakerEnabled({ AUTO_BUSINESS_REJECTION_BREAKER: value }), false);
  }
  for (const value of ["1", "true", "TRUE", " true "]) {
    assert.equal(isRepeatedBusinessRejectionBreakerEnabled({ AUTO_BUSINESS_REJECTION_BREAKER: value }), true);
  }
});

test("只识别结构化的业务码5000，短签不包含原文且拒绝码不混签", () => {
  const a = getRepeatedBusinessRejectionSignature(rejected(5000));
  const b = getRepeatedBusinessRejectionSignature(rejected(5000, { msg: "另一个原文", args: [] }));
  assert.match(a, /^[0-9a-f]{12}$/);
  assert.equal(a, b);
  assert.equal(a.includes(RAW_SECRET), false);
  for (const [label, error] of [
    ["text-only", Object.assign(new Error("5000 please relogin"), { automationClassification: { category: "business-rejected" } })],
    ["quota-code12", rejected(12)],
    ["ordinary-code301", rejected(301)],
    ["other-code", rejected(5001)],
    ["timeout", Object.assign(new Error("request timeout"), { code: "ETIMEDOUT" })],
    ["experience-protection", Object.assign(rejected(5000), { automationClassification: { category: "experience-guard" } })],
  ]) assert.equal(getRepeatedBusinessRejectionSignature(error), null, label);
});

test("阈值边界：至少3个不同模块且同一签名累计5次，少一项不触发", (t) => {
  const statePath = tmpStatePath(t);
  const breaker = createRepeatedBusinessRejectionBreaker({ enabled: true, statePath, now: () => 10_000 });
  assert.equal(REPEATED_BUSINESS_REJECTION_MIN_MODULES, 3);
  assert.equal(REPEATED_BUSINESS_REJECTION_MIN_COUNT, 5);
  breaker.beginCycle(1);
  for (const module of ["A", "A", "B", "B"]) {
    const verdict = feed(breaker, 1, module);
    assert.equal(verdict.opened, false);
    assert.equal(breaker.isOpen(), false);
  }
  assert.equal(breaker.snapshot().round?.count ?? breaker.snapshot().count, 4);
  const opened = feed(breaker, 1, "C");
  assert.equal(opened.opened, true);
  assert.equal(breaker.isOpen(), true);
  const snap = breaker.snapshot();
  assert.equal(snap.status, "open");
  assert.equal(snap.reason, REPEATED_BUSINESS_REJECTION_REASON);
  assert.equal(snap.reason, "repeated-business-rejected");
  assert.equal(snap.count, 5);
  assert.equal(snap.moduleCount, 3);
  assert.deepEqual(snap.modules, ["A", "B", "C"]);
  assert.equal(/session-expired|session-degraded/i.test(JSON.stringify(snap)), false);
});

test("累计满5但只有两个模块不触发；第三模块出现后才跨阈值", (t) => {
  const breaker = createRepeatedBusinessRejectionBreaker({ enabled: true, statePath: tmpStatePath(t), now: () => 20_000 });
  for (const module of ["A", "A", "A", "B", "B"]) assert.equal(feed(breaker, 7, module).opened, false);
  assert.equal(breaker.snapshot().count, 5);
  assert.equal(breaker.snapshot().moduleCount, 2);
  assert.equal(breaker.isOpen(), false);
  assert.equal(feed(breaker, 7, "B").opened, false);
  assert.equal(feed(breaker, 7, "C").opened, true);
});

test("普通业务拒绝、额度拒绝、code12、经验保护和超时都不计数", (t) => {
  const breaker = createRepeatedBusinessRejectionBreaker({ enabled: true, statePath: tmpStatePath(t), now: () => 30_000 });
  const benign = [
    rejected(12), rejected(301),
    Object.assign(new Error("timeout"), { code: "ETIMEDOUT" }),
    Object.assign(new Error("experience"), { reason: "experience-guard", category: "experience-guard" }),
    Object.assign(new Error("action blocked"), { reason: "experience-action-blocked", category: "experience-guard", errMsg: { code: 5000 } }),
    new Error("ordinary application error"),
  ];
  let sawCounted = false;
  for (let i = 0; i < 15; i++) {
    for (const [index, error] of benign.entries()) {
      const verdict = feed(breaker, 2, `M${(i + index) % 5}`, error);
      sawCounted ||= verdict.counted === true;
      assert.equal(verdict.opened, false);
    }
  }
  assert.equal(sawCounted, false);
  assert.equal(breaker.isOpen(), false);
  assert.equal(breaker.snapshot().count, 0);
});

test("不同拒码不混签；禁用状态不计也不自动打开", (t) => {
  const disabled = createRepeatedBusinessRejectionBreaker({ enabled: false, statePath: tmpStatePath(t), now: () => 1 });
  assert.equal(feed(disabled, 1, "A").counted, false);
  assert.equal(disabled.isOpen(), false);
  const breaker = createRepeatedBusinessRejectionBreaker({ enabled: true, statePath: tmpStatePath(t), now: () => 1 });
  for (const module of ["A", "B", "C", "A", "B"]) assert.equal(feed(breaker, 1, module, rejected(5001)).counted, false);
  assert.equal(feed(breaker, 1, "C", rejected(12)).counted, false);
  assert.equal(breaker.isOpen(), false);
  assert.equal(breaker.snapshot().count, 0);
});

test("每轮重新计数；显式 beginCycle 同轮不清零", (t) => {
  const breaker = createRepeatedBusinessRejectionBreaker({ enabled: true, statePath: tmpStatePath(t), now: () => 40_000 });
  for (const module of ["A", "A", "B", "B"]) feed(breaker, 1, module);
  assert.equal(breaker.snapshot().count, 4);
  breaker.beginCycle(1);
  assert.equal(feed(breaker, 1, "A").count > 4 || breaker.snapshot().count === 5, true);
  assert.equal(breaker.isOpen(), false, "same-cycle begin is idempotent");
  const next = createRepeatedBusinessRejectionBreaker({ enabled: true, statePath: tmpStatePath(t), now: () => 40_000 });
  for (const module of ["A", "A", "B", "B"]) feed(next, 1, module);
  next.beginCycle(2);
  assert.equal(next.snapshot().status, "closed");
  assert.equal(next.snapshot().count ?? 0, 0);
  for (const module of ["A", "B", "C"]) assert.equal(feed(next, 2, module).opened, false);
  assert.equal(next.snapshot().count, 3);
  assert.equal(feed(next, 2, "A").opened, false);
  assert.equal(feed(next, 2, "B").opened, true);
});

test("心跳旁证：有效期最后1毫秒仍可信，到完整120秒边界才标样品过期", () => {
  assert.equal(REPEATED_BUSINESS_REJECTION_HEARTBEAT_MAX_AGE_MS, 120_000);
  const validatedAtMs = 1_000;
  const authority = {
    trusted: true,
    sampleMaxAgeMs: 120_000,
    lastAcceptedSample: { lastValidatedAtMs: validatedAtMs, acceptedAtMs: validatedAtMs, serverMs: 2_000 },
    lastAttempt: { decision: "accepted", responseAtMs: 1_000, serverMs: 2_000 },
    rejectionReason: null,
  };
  const before = evaluateHeartbeatCorroboration(authority, validatedAtMs + 119_999);
  assert.equal(before.status, "trusted");
  assert.equal(before.trusted, true);
  assert.equal(before.sampleAgeMs, 119_999);
  assert.equal(before.corroborated, false);
  const atBoundary = evaluateHeartbeatCorroboration(authority, validatedAtMs + 120_000);
  assert.equal(atBoundary.status, "sample-expired");
  assert.equal(atBoundary.trusted, false);
  assert.equal(atBoundary.sampleAgeMs, 120_000);
  assert.equal(atBoundary.corroborated, true);
  const missing = evaluateHeartbeatCorroboration({
    trusted: true,
    sampleMaxAgeMs: 120_000,
    lastAcceptedSample: authority.lastAcceptedSample,
    lastAttempt: { decision: "missing-server-time", responseAtMs: 5_000, serverMs: null },
  }, 5_000);
  assert.equal(missing.status, "missing-server-time");
  assert.equal(missing.missingServerTime, true);
  assert.equal(missing.corroborated, false);
  const missingExpired = evaluateHeartbeatCorroboration({
    trusted: false, sampleMaxAgeMs: 120_000, lastAcceptedSample: authority.lastAcceptedSample,
    lastAttempt: { decision: "missing-server-time", responseAtMs: 125_000, serverMs: null },
  }, 125_000);
  assert.equal(missingExpired.status, "sample-expired");
  assert.equal(missingExpired.corroborated, true);
});

test("阈值不依赖心跳先兆；首个拒绝时心跳正常仍可累计触发并记录为未获旁证", (t) => {
  const breaker = createRepeatedBusinessRejectionBreaker({ enabled: true, statePath: tmpStatePath(t), now: () => 50_000 });
  const healthyAuthority = {
    trusted: true, sampleMaxAgeMs: 120_000, sampleAgeMs: 0,
    lastAcceptedSample: { lastValidatedAtMs: 49_000, acceptedAtMs: 49_000 },
    lastAttempt: { decision: "accepted", responseAtMs: 49_000, serverMs: 50_000, rttMs: 10 },
  };
  for (const module of ["A", "B", "C", "A"]) {
    const verdict = feed(breaker, 3, module, rejected(), { nowMs: 50_000, timeAuthority: healthyAuthority });
    assert.equal(verdict.opened, false);
  }
  const verdict = feed(breaker, 3, "B", rejected(), { nowMs: 50_000, timeAuthority: healthyAuthority });
  assert.equal(verdict.opened, true);
  assert.equal(verdict.snapshot.heartbeat.status, "trusted");
  assert.equal(verdict.snapshot.heartbeat.corroborated, false);
  assert.equal(verdict.snapshot.reason, "repeated-business-rejected");
});

test("打开后本地持久化且不保存原始message/args/token/ID；重启仍打开，人工reset才清", (t) => {
  const statePath = tmpStatePath(t);
  const breaker = createRepeatedBusinessRejectionBreaker({ enabled: true, statePath, now: () => 60_000 });
  breaker.beginCycle(4);
  const leaked = { token: "raw-token-secret", accountId: "raw-account-id", nested: { id: "raw-id" } };
  for (const module of ["M1", "M2", "M1", "M3"]) feed(breaker, 4, module, rejected(5000, leaked), { nowMs: 60_000 });
  const opened = feed(breaker, 4, "M2", rejected(5000, leaked), { nowMs: 60_000 });
  assert.equal(opened.opened, true);
  assert.equal(opened.snapshot.persisted, true);
  const raw = fs.readFileSync(statePath, "utf8");
  for (const secret of [RAW_SECRET, "raw-arg-id-must-not-be-persisted", "raw-token-secret", "raw-account-id", "raw-id"]) {
    assert.equal(raw.includes(secret), false, secret);
    assert.equal(JSON.stringify(opened.snapshot).includes(secret), false, secret);
  }
  assert.equal(raw.includes("args"), false);
  assert.equal(raw.includes("message"), false);
  assert.equal(raw.includes("session-expired"), false);
  const restartedOff = createRepeatedBusinessRejectionBreaker({ enabled: false, statePath, now: () => 999_999 });
  assert.equal(restartedOff.isOpen(), true, "重启或关闭配置不得自动清guard");
  assert.equal(restartedOff.snapshot().openedAtMs, 60_000);
  assert.equal(restartedOff.snapshot().persisted, true);
  assert.throws(() => restartedOff.assertCanSend("gs.demo.act"), (err) => isRepeatedBusinessRejectionCircuitOpenError(err) && err instanceof RepeatedBusinessRejectionCircuitOpenError && err.iface === "gs.demo.act");
  const reset = resetRepeatedBusinessRejectionBreaker({ statePath });
  assert.equal(reset.ok, true);
  assert.equal(reset.changed, true);
  assert.equal(fs.existsSync(statePath), false);
  const afterReset = createRepeatedBusinessRejectionBreaker({ enabled: true, statePath, now: () => 1_000_000 });
  assert.equal(afterReset.isOpen(), false);
  afterReset.assertCanSend("gs.demo.act");
  assert.equal(resetRepeatedBusinessRejectionBreaker({ statePath }).changed, false);
});

test("损坏或不可读的持久guard fail-closed且不自动删，健康心跳和进程重启都不清零", (t) => {
  const statePath = tmpStatePath(t);
  fs.writeFileSync(statePath, "{broken-json raw-secret", "utf8");
  const breaker = createRepeatedBusinessRejectionBreaker({ enabled: true, statePath, now: () => 70_000 });
  assert.equal(breaker.isOpen(), true);
  assert.match(breaker.snapshot().reason, /^guard-state-/);
  assert.equal(JSON.stringify(breaker.snapshot()).includes("raw-secret"), false);
  assert.equal(fs.readFileSync(statePath, "utf8"), "{broken-json raw-secret");
  assert.throws(() => breaker.assertCanSend("gs.demo.act"), isRepeatedBusinessRejectionCircuitOpenError);
  const healthyRuntime = createRepeatedBusinessRejectionBreaker({ enabled: false, statePath, now: () => 80_000 });
  assert.equal(healthyRuntime.isOpen(), true);
});

test("触发时持久化失败仍内存停发并保留失败事实，不输出原始错误", (t) => {
  const statePath = tmpStatePath(t);
  const failingFs = { ...fs, writeFileSync() { throw new Error("raw-disk-secret /private/path/account"); } };
  const breaker = createRepeatedBusinessRejectionBreaker({ enabled: true, statePath, now: () => 90_000, fileSystem: failingFs });
  for (const module of ["A", "B", "C", "A"]) feed(breaker, 5, module);
  const opened = feed(breaker, 5, "B");
  assert.equal(opened.opened, true);
  assert.equal(opened.snapshot.persisted, false);
  assert.equal(opened.snapshot.persistenceFailed, true);
  assert.equal(JSON.stringify(opened.snapshot).includes("raw-disk-secret"), false);
  assert.equal(JSON.stringify(opened.snapshot).includes("/private/path"), false);
  assert.equal(breaker.isOpen(), true);
  assert.throws(() => breaker.assertCanSend("gs.demo.act"), isRepeatedBusinessRejectionCircuitOpenError);
});

test("profile状态路径使用散列文件名且显式路径优先", () => {
  const settingsPath = path.join(os.tmpdir(), "runtime", "profiles", "p", "settings.json");
  const resolved = resolveRepeatedBusinessRejectionBreakerStatePath({ settingsPath, profileId: "sensitive-profile-id" });
  assert.equal(resolved.includes("sensitive-profile-id"), false);
  assert.match(resolved, /business-rejection-breakers[\\/].+\.json$/);
  const explicit = resolveRepeatedBusinessRejectionBreakerStatePath({ statePath: path.join(os.tmpdir(), "x.json"), settingsPath, profileId: "x" });
  assert.equal(explicit, path.resolve(os.tmpdir(), "x.json"));
  assert.equal(resolveRepeatedBusinessRejectionBreakerStatePath({}), null);
});


test("人工reset CLI是显式幂等入口：只清持久guard，不打印路径/账号也不自动由任何运行路径调用", (t) => {
  const statePath = tmpStatePath(t);
  const breaker = createRepeatedBusinessRejectionBreaker({ enabled: true, statePath, now: () => 1000 });
  for (const module of ["A", "B", "C", "A", "B"]) feed(breaker, 1, module);
  assert.equal(breaker.isOpen(), true);
  assert.equal(fs.existsSync(statePath), true);
  const env = { ...process.env, AUTO_BUSINESS_REJECTION_BREAKER_STATE_PATH: statePath, PROFILE_ID: "secret-profile-id" };
  const first = spawnSync(process.execPath, ["work/repeated-business-rejection-breaker-reset.mjs"], { encoding: "utf8", env });
  assert.equal(first.status, 0, first.stderr);
  const output = JSON.parse(first.stdout.trim());
  assert.equal(output.step, "businessRejectionBreakerManualReset");
  assert.equal(output.ok, true);
  assert.equal(output.changed, true);
  assert.equal(output.reason, "manual-reset");
  assert.equal(first.stdout.includes("secret-profile-id"), false);
  assert.equal(first.stdout.includes(statePath), false);
  assert.equal(fs.existsSync(statePath), false);
  const second = spawnSync(process.execPath, ["work/repeated-business-rejection-breaker-reset.mjs"], { encoding: "utf8", env });
  assert.equal(second.status, 0, second.stderr);
  const again = JSON.parse(second.stdout.trim());
  assert.equal(again.ok, true);
  assert.equal(again.changed, false);
});
