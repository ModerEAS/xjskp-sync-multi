import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  createExperienceGuardRearmRequest,
  createExperienceGuardSettlementRecoveryRequest,
  createPersistentExperienceLevelGuard,
  resolveExperienceGuardStatePath,
} from "./experience-guard-state.mjs";

function withTempGuard(t, profileId = "p1") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "experience-level-guard-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let nowMs = Date.parse("2026-08-11T00:00:00.000Z");
  const statePath = path.join(dir, `${profileId}.json`);
  const create = () => createPersistentExperienceLevelGuard({
    profileId,
    statePath,
    nowFn: () => nowMs++,
  });
  return { dir, statePath, create };
}

function createStaleClockGuard(t, profileId = "main") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "experience-guard-stale-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const statePath = path.join(dir, `${profileId}.json`);
  let nowMs = Date.parse("2026-08-11T00:00:00.000Z");
  const nowFn = () => nowMs;
  const advance = (ms) => {
    nowMs += ms;
  };
  const create = () => createPersistentExperienceLevelGuard({
    profileId,
    statePath,
    nowFn,
  });
  return { statePath, advance, create };
}

test("a stale settlement-pending residue from an interrupted request stays blocked until authority resolves it", (t) => {
  const { statePath, advance, create } = createStaleClockGuard(t, "main");
  const settlementPath = `${statePath}.settlement-pending.json`;

  // 第一次会话：开始一个收益请求，然后进程被外部中断（用户停止/崩溃），
  // 既不 complete 也不 mark uncertain，settlement-pending 残留。
  const session = create();
  session.observeAuthoritative({
    level: 70,
    currentExp: 100,
    requiredExp: 1_000,
    accountUid: "account-a",
    serverIdx: 1,
    enabled: true,
  });
  session.beginProtectedAction({ requestId: "interrupted-harvest", iface: "gs.usrLand.harvest" });
  assert.equal(fs.existsSync(settlementPath), true);
  // 丢弃 session 模拟进程退出

  // 时间流逝超过 stale 阈值（默认 5 分钟）
  advance(6 * 60 * 1_000);

  // 重启后的新会话：时间经过不能证明动作是否已结算，仍必须 fail-closed。
  const restarted = create();
  const decision = restarted.getDecision({ enabled: true });
  assert.equal(decision.blocked, true);
  assert.equal(decision.reason, "experience-guard-settlement-unresolved");
  assert.equal(fs.existsSync(settlementPath), true);
});

test("a settlement-pending residue stays fail-closed across time and restart", (t) => {
  const { statePath, advance, create } = createStaleClockGuard(t, "main");
  const settlementPath = `${statePath}.settlement-pending.json`;

  const session = create();
  session.observeAuthoritative({
    level: 70,
    currentExp: 100,
    requiredExp: 1_000,
    accountUid: "account-a",
    serverIdx: 1,
    enabled: true,
  });
  session.beginProtectedAction({ requestId: "recent-harvest", iface: "gs.usrLand.harvest" });
  // 不推进时间，重启：未过期的残留仍必须 fail-closed（不冒险放行收益动作）
  const restarted = create();
  assert.equal(restarted.getDecision({ enabled: true }).blocked, true);
  assert.equal(
    restarted.getDecision({ enabled: true }).reason,
    "experience-guard-settlement-unresolved",
  );
  assert.equal(fs.existsSync(settlementPath), true);

  // 时间超过阈值后再重启：仍不能用时间代替动作权威核对。
  advance(6 * 60 * 1_000);
  const restartedAgain = create();
  assert.equal(restartedAgain.getDecision({ enabled: true }).blocked, true);
  assert.equal(
    restartedAgain.getDecision({ enabled: true }).reason,
    "experience-guard-settlement-unresolved",
  );
  assert.equal(fs.existsSync(settlementPath), true);
});

test("an unresolved settlement records its action and resolves only after explicit authority proof", (t) => {
  const { statePath, create } = withTempGuard(t, "main");
  const guard = create();
  guard.observeAuthoritative({
    level: 70,
    currentExp: 100,
    requiredExp: 1_000,
    accountUid: "account-a",
    serverIdx: 1,
    enabled: true,
  });
  guard.beginProtectedAction({
    requestId: "unknown-harvest",
    iface: "gs.usrLand.harvest",
    actionArgs: { landId: 1001 },
  });
  guard.markProtectedActionUncertain({
    requestId: "unknown-harvest",
    category: "settlement-unknown",
    reason: "ws-timeout",
    message: "WS closed while waiting for gs.usrLand.harvest",
  });

  const pending = guard.getPendingSettlement();
  assert.equal(pending.status, "unknown");
  assert.equal(pending.iface, "gs.usrLand.harvest");
  assert.deepEqual(pending.actionArgs, { landId: 1001 });
  assert.equal(pending.failureCategory, "settlement-unknown");

  const restarted = create();
  assert.equal(restarted.getDecision({ enabled: true }).blocked, true);
  assert.throws(
    () => restarted.resolveProtectedAction({
      requestId: "unknown-harvest",
      outcome: "unknown",
      source: "land-refresh",
    }),
    /explicit settlement outcome/i,
  );

  restarted.resolveProtectedAction({
    requestId: "unknown-harvest",
    outcome: "confirmed",
    source: "land-refresh",
    reason: "land-no-longer-mature",
  });
  assert.equal(restarted.getDecision({ enabled: true }).blocked, false);
  assert.equal(restarted.getPendingSettlement(), null);
  assert.equal(fs.existsSync(`${statePath}.settlement-pending.json`), false);
});

test("a normal protected action never leaves stale settlement residue", (t) => {
  const { statePath, advance, create } = createStaleClockGuard(t, "main");
  const settlementPath = `${statePath}.settlement-pending.json`;

  const guard = create();
  guard.observeAuthoritative({
    level: 70,
    currentExp: 100,
    requiredExp: 1_000,
    accountUid: "account-a",
    serverIdx: 1,
    enabled: true,
  });
  guard.beginProtectedAction({ requestId: "normal-harvest", iface: "gs.usrLand.harvest" });
  guard.completeProtectedAction({ requestId: "normal-harvest" });
  assert.equal(fs.existsSync(settlementPath), false);

  // 即使时间流逝很久，也没有任何残留可被误清理
  advance(60 * 60 * 1_000);
  const decision = guard.getDecision({ enabled: true });
  assert.equal(decision.blocked, false);
  assert.equal(fs.existsSync(settlementPath), false);
});

test("a residue from a previous session stays blocked after this guard already read disk", (t) => {
  const { statePath, advance, create } = createStaleClockGuard(t, "main");
  const settlementPath = `${statePath}.settlement-pending.json`;
  const currentMs = () => Date.parse("2026-08-11T00:00:00.000Z");

  // guard 已初始化（hadPersistedState 已置 true，模拟同服务进程内已运行过的实例）
  const guard = create();
  guard.observeAuthoritative({
    level: 70,
    currentExp: 100,
    requiredExp: 1_000,
    accountUid: "account-a",
    serverIdx: 1,
    enabled: true,
  });
  assert.equal(guard.getDecision({ enabled: true }).blocked, false);

  // 外部（另一会话）残留 settlement-pending：请求被外部中断，
  // 且已超过旧的时间阈值。时间本身不能证明动作是否已结算。
  advance(10 * 60 * 1_000);
  fs.writeFileSync(settlementPath, JSON.stringify({
    version: 1,
    profileId: "main",
    requestId: "external-interrupted",
    iface: "gs.usrLand.harvest",
    stateRevision: 1,
    startedAt: new Date(currentMs() - 6 * 60 * 1_000).toISOString(),
  }), "utf8");

  // 再次读取（模拟下一次权威同步/读盘）：仍必须进入 unresolved，等待权威核对。
  const decision = guard.getDecision({ enabled: true });
  assert.equal(decision.blocked, true);
  assert.equal(decision.reason, "experience-guard-settlement-unresolved");
  assert.equal(fs.existsSync(settlementPath), true);
});

// ---------------------------------------------------------------------------
// 选项 C「等级自动跟进」（experienceGuardMode = "follow"）
// ---------------------------------------------------------------------------
