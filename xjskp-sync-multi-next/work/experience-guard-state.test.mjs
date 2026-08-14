import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  createExperienceGuardRearmRequest,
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

test("experience level guard arms the first protected level and sticks after a same-session level breach", (t) => {
  const { create } = withTempGuard(t);
  const guard = create();

  guard.observeAuthoritative({
    level: 19,
    currentExp: 79_290,
    requiredExp: 81_400,
    enabled: true,
    source: "session-start",
  });
  const armedDecision = guard.getDecision({ enabled: true });
  assert.equal(armedDecision.blocked, false);
  assert.equal(armedDecision.reason, "experience-level-ceiling-ok");
  assert.equal(armedDecision.state.armedLevel, 19);

  guard.observeAuthoritative({
    level: 20,
    currentExp: 100,
    requiredExp: 100_000,
    enabled: true,
    source: "gs.usrLand.harvest",
  });
  guard.observeAuthoritative({
    level: 20,
    currentExp: 1,
    requiredExp: 100_000,
    enabled: true,
    source: "gs.usr.lazySync",
  });

  const state = guard.getState();
  assert.equal(state.armedLevel, 19);
  assert.equal(state.ceilingLevel, 19);
  assert.equal(state.breached, true);
  assert.equal(state.lastAuthoritativeLevel, 20);
  assert.equal(state.breachEvidence.observedLevel, 20);
  assert.equal(guard.getDecision({ enabled: true }).blocked, true);
});

test("experience level breach survives process restart and a low-exp snapshot on the new level", (t) => {
  const { create, statePath } = withTempGuard(t);
  const first = create();
  first.observeAuthoritative({ level: 21, currentExp: 99_900, requiredExp: 100_000, enabled: true, source: "start" });
  first.observeAuthoritative({ level: 22, currentExp: 3, requiredExp: 120_000, enabled: true, source: "settlement" });

  assert.equal(fs.existsSync(statePath), true);
  const restarted = create();
  assert.equal(restarted.getDecision({ enabled: true }).blocked, true);
  restarted.observeAuthoritative({ level: 22, currentExp: 0, requiredExp: 120_000, enabled: true, source: "restart-login" });
  assert.equal(restarted.getDecision({ enabled: true }).blocked, true);
  assert.equal(restarted.getState().ceilingLevel, 21);
});

test("a level observed by another session is reloaded and blocks the original guard", (t) => {
  const { create } = withTempGuard(t);
  const original = create();
  const otherSession = create();
  original.observeAuthoritative({ level: 30, currentExp: 100, requiredExp: 1_000, enabled: true, source: "original" });
  otherSession.observeAuthoritative({ level: 31, currentExp: 5, requiredExp: 2_000, enabled: true, source: "other-session" });

  const decision = original.getDecision({ enabled: true });
  assert.equal(decision.blocked, true);
  assert.equal(decision.state.breachEvidence.source, "other-session");
});

test("zero-percent mode disables blocking without clearing a stored breach", (t) => {
  const { create } = withTempGuard(t);
  const guard = create();
  guard.observeAuthoritative({ level: 40, currentExp: 999, requiredExp: 1_000, enabled: true, source: "armed" });
  guard.observeAuthoritative({ level: 41, currentExp: 1, requiredExp: 2_000, enabled: true, source: "breach" });

  assert.equal(guard.getDecision({ enabled: false }).blocked, false);
  assert.equal(guard.getState().breached, true);
  assert.equal(guard.getDecision({ enabled: true }).blocked, true);
});

test("only explicit confirmed rearm clears the breach and the new ceiling survives restart", (t) => {
  const { create, statePath } = withTempGuard(t);
  const guard = create();
  guard.observeAuthoritative({ level: 50, currentExp: 900, requiredExp: 1_000, enabled: true, source: "armed" });
  guard.observeAuthoritative({ level: 51, currentExp: 10, requiredExp: 2_000, enabled: true, source: "breach" });

  assert.throws(
    () => createExperienceGuardRearmRequest({
      profileId: "p1",
      statePath,
      expectedStateRevision: guard.getState().stateRevision,
      confirmed: false,
    }),
    (error) => error?.code === "EXPERIENCE_GUARD_REARM_CONFIRMATION_REQUIRED",
  );
  assert.equal(guard.getDecision({ enabled: true }).blocked, true);

  const request = createExperienceGuardRearmRequest({
    profileId: "p1",
    statePath,
    expectedStateRevision: guard.getState().stateRevision,
    confirmed: true,
    requestId: "explicit-rearm",
  });
  guard.observeAuthoritative({
    level: 51,
    currentExp: 11,
    requiredExp: 2_000,
    enabled: true,
    eligibleRearmRequestId: request.requestId,
  });
  const rearmed = guard.getState();
  assert.equal(rearmed.armedLevel, 51);
  assert.equal(rearmed.ceilingLevel, 51);
  assert.equal(rearmed.breached, false);
  assert.equal(rearmed.rearmCount, 1);
  assert.equal(create().getDecision({ enabled: true }).blocked, false);
});

test("experience level guard state is isolated by account path", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "experience-level-guard-accounts-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const guardA = createPersistentExperienceLevelGuard({ profileId: "a", statePath: path.join(dir, "a.json") });
  const guardB = createPersistentExperienceLevelGuard({ profileId: "b", statePath: path.join(dir, "b.json") });
  guardA.observeAuthoritative({ level: 10, currentExp: 90, requiredExp: 100, enabled: true, source: "a" });
  guardB.observeAuthoritative({ level: 20, currentExp: 10, requiredExp: 100, enabled: true, source: "b" });
  guardA.observeAuthoritative({ level: 11, currentExp: 1, requiredExp: 200, enabled: true, source: "a-breach" });

  assert.equal(guardA.getDecision({ enabled: true }).blocked, true);
  assert.equal(guardB.getDecision({ enabled: true }).blocked, false);
  assert.equal(guardB.getState().armedLevel, 20);
});

test("managed experience guard state resolves outside runtime settings", () => {
  const statePath = resolveExperienceGuardStatePath({
    profileId: "main",
    settingsPath: path.join("C:\\runtime", "settings", "main.json"),
  });
  assert.equal(
    statePath,
    path.resolve("C:\\runtime", "system", "experience-guards", "main.json"),
  );
});

test("control-plane rearm uses revision CAS and applies only after fresh authority", (t) => {
  const { create, statePath } = withTempGuard(t, "main");
  const guard = create();
  guard.observeAuthoritative({ level: 60, currentExp: 999, requiredExp: 1_000, enabled: true });
  guard.observeAuthoritative({ level: 61, currentExp: 1, requiredExp: 2_000, enabled: true });
  const revision = guard.getState().stateRevision;

  assert.throws(
    () => createExperienceGuardRearmRequest({
      profileId: "main",
      statePath,
      expectedStateRevision: revision - 1,
      confirmed: true,
    }),
    (error) => error?.code === "EXPERIENCE_GUARD_REARM_REVISION_CONFLICT",
  );
  const request = createExperienceGuardRearmRequest({
    profileId: "main",
    statePath,
    expectedStateRevision: revision,
    confirmed: true,
    requestId: "rearm-1",
  });
  assert.equal(request.requestId, "rearm-1");
  assert.equal(guard.getDecision({ enabled: true }).blocked, true);

  guard.observeAuthoritative({
    level: 61,
    currentExp: 2,
    requiredExp: 2_000,
    enabled: true,
    source: "post-rearm-authority",
    eligibleRearmRequestId: request.requestId,
  });
  assert.equal(guard.getDecision({ enabled: true }).blocked, false);
  assert.equal(guard.getState().ceilingLevel, 61);
  assert.equal(guard.getState().lastAppliedRearmRequestId, "rearm-1");
  assert.equal(guard.getPendingRearm(), null);
});

test("corrupt persisted state fails closed when enabled but leaves zero-percent mode open", (t) => {
  const { create, statePath } = withTempGuard(t);
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, "{not-json", "utf8");
  const guard = create();
  assert.equal(guard.getDecision({ enabled: true }).blocked, true);
  assert.equal(guard.getDecision({ enabled: true }).reason, "experience-guard-state-invalid-json");
  assert.equal(guard.getDecision({ enabled: false }).blocked, false);
  assert.equal(fs.readFileSync(statePath, "utf8"), "{not-json");
});

test("rearm waits past a stale lower-level snapshot and applies at the latest authoritative level", (t) => {
  const { create, statePath } = withTempGuard(t, "main");
  const guard = create();
  guard.observeAuthoritative({ level: 30, currentExp: 900, requiredExp: 1_000, enabled: true });
  guard.observeAuthoritative({ level: 31, currentExp: 1, requiredExp: 2_000, enabled: true });
  createExperienceGuardRearmRequest({
    profileId: "main",
    statePath,
    expectedStateRevision: guard.getState().stateRevision,
    confirmed: true,
    requestId: "rearm-stale-authority",
  });

  guard.observeAuthoritative({ level: 30, currentExp: 950, requiredExp: 1_000, enabled: true, source: "stale", eligibleRearmRequestId: "rearm-stale-authority" });
  assert.equal(guard.getDecision({ enabled: true }).blocked, true);
  assert.equal(guard.getState().lastAuthoritativeLevel, 31);
  assert.equal(guard.getPendingRearm().requestId, "rearm-stale-authority");

  guard.observeAuthoritative({ level: 31, currentExp: 2, requiredExp: 2_000, enabled: true, source: "fresh", eligibleRearmRequestId: "rearm-stale-authority" });
  assert.equal(guard.getDecision({ enabled: true }).blocked, false);
  assert.equal(guard.getState().ceilingLevel, 31);
});

test("an accepted rearm remains applicable after ordinary state revision advances", (t) => {
  const { create, statePath } = withTempGuard(t, "main");
  const guard = create();
  guard.observeAuthoritative({ level: 40, currentExp: 900, requiredExp: 1_000, enabled: true });
  guard.observeAuthoritative({ level: 41, currentExp: 1, requiredExp: 2_000, enabled: true });
  const revision = guard.getState().stateRevision;
  createExperienceGuardRearmRequest({
    profileId: "main",
    statePath,
    expectedStateRevision: revision,
    confirmed: true,
    requestId: "rearm-revision-race",
  });
  const advanced = JSON.parse(fs.readFileSync(statePath, "utf8"));
  advanced.stateRevision += 1;
  fs.writeFileSync(statePath, `${JSON.stringify(advanced, null, 2)}\n`, "utf8");

  guard.observeAuthoritative({ level: 41, currentExp: 2, requiredExp: 2_000, enabled: true, eligibleRearmRequestId: "rearm-revision-race" });
  assert.equal(guard.getDecision({ enabled: true }).blocked, false);
  assert.equal(guard.getState().lastAppliedRearmRequestId, "rearm-revision-race");
});

test("a previously initialized guard fails closed if its main state file disappears", (t) => {
  const { create, statePath } = withTempGuard(t, "main");
  const guard = create();
  guard.observeAuthoritative({ level: 50, currentExp: 100, requiredExp: 1_000, enabled: true });
  assert.equal(fs.existsSync(`${statePath}.initialized.json`), true);
  fs.rmSync(statePath);

  const restarted = create();
  assert.equal(restarted.getDecision({ enabled: true }).blocked, true);
  assert.equal(restarted.getDecision({ enabled: true }).reason, "experience-guard-state-missing");
});

test("profile reuse with another authoritative account identity fails closed without overwriting state", (t) => {
  const { create, statePath } = withTempGuard(t, "main");
  const guard = create();
  guard.observeAuthoritative({
    level: 60,
    currentExp: 10,
    requiredExp: 1_000,
    accountUid: "account-a",
    enabled: true,
  });
  const before = fs.readFileSync(statePath, "utf8");
  guard.observeAuthoritative({
    level: 10,
    currentExp: 1,
    requiredExp: 100,
    accountUid: "account-b",
    enabled: true,
  });

  assert.equal(guard.getDecision({ enabled: true }).blocked, true);
  assert.equal(guard.getDecision({ enabled: true }).reason, "experience-guard-account-identity-mismatch");
  assert.equal(fs.readFileSync(statePath, "utf8"), before);
});

test("profile reuse across server partitions fails closed without overwriting state", (t) => {
  const { create, statePath } = withTempGuard(t, "main");
  const guard = create();
  guard.observeAuthoritative({
    level: 60,
    currentExp: 10,
    requiredExp: 1_000,
    accountUid: "account-a",
    serverIdx: 1,
    enabled: true,
  });
  const before = fs.readFileSync(statePath, "utf8");
  guard.observeAuthoritative({
    level: 10,
    currentExp: 1,
    requiredExp: 100,
    accountUid: "account-a",
    serverIdx: 2,
    enabled: true,
  });

  assert.equal(guard.getDecision({ enabled: true }).blocked, true);
  assert.equal(guard.getDecision({ enabled: true }).reason, "experience-guard-server-identity-mismatch");
  assert.equal(fs.readFileSync(statePath, "utf8"), before);
});

test("a bound persistent identity fails closed when a later authority snapshot omits identity", (t) => {
  const { create, statePath } = withTempGuard(t, "main");
  const guard = create();
  guard.observeAuthoritative({
    level: 60,
    currentExp: 10,
    requiredExp: 1_000,
    accountUid: "account-a",
    serverIdx: 1,
    enabled: true,
  });
  const before = fs.readFileSync(statePath, "utf8");
  guard.observeAuthoritative({
    level: 60,
    currentExp: 11,
    requiredExp: 1_000,
    enabled: true,
  });

  assert.equal(guard.getDecision({ enabled: true }).blocked, true);
  assert.equal(guard.getDecision({ enabled: true }).reason, "experience-guard-account-identity-mismatch");
  assert.equal(fs.readFileSync(statePath, "utf8"), before);
});

test("a managed guard waits fail-closed for complete authority identity before first arm", (t) => {
  const { statePath } = withTempGuard(t, "main");
  const guard = createPersistentExperienceLevelGuard({
    profileId: "main",
    statePath,
    requireIdentity: true,
  });
  guard.observeAuthoritative({
    level: 60,
    currentExp: 10,
    requiredExp: 1_000,
    enabled: true,
  });
  assert.equal(guard.getDecision({ enabled: true }).blocked, true);
  assert.equal(
    guard.getDecision({ enabled: true }).reason,
    "experience-guard-authority-identity-required",
  );
  assert.equal(fs.existsSync(statePath), false);

  guard.observeAuthoritative({
    level: 60,
    currentExp: 11,
    requiredExp: 1_000,
    accountUid: "account-a",
    serverIdx: 1,
    enabled: true,
  });
  assert.equal(guard.getDecision({ enabled: true }).blocked, false);
  assert.equal(guard.getState().accountUid, "account-a");
  assert.equal(guard.getState().serverIdx, 1);
});

test("an unresolved protected settlement can recover only through explicit rearm and fresh authority", (t) => {
  const { create, statePath } = withTempGuard(t, "main");
  const guard = create();
  guard.observeAuthoritative({
    level: 70,
    currentExp: 100,
    requiredExp: 1_000,
    accountUid: "account-a",
    serverIdx: 1,
    enabled: true,
    source: "start",
  });
  guard.beginProtectedAction({ requestId: "reward-1", iface: "gs.usrLand.harvest" });
  guard.markProtectedActionUncertain({ requestId: "reward-1" });

  assert.equal(guard.getDecision({ enabled: true }).blocked, true);
  assert.equal(guard.getDecision({ enabled: true }).reason, "experience-guard-settlement-unresolved");
  assert.equal(fs.existsSync(guard.settlementPendingPath), true);

  const persisted = JSON.parse(fs.readFileSync(statePath, "utf8"));
  const request = createExperienceGuardRearmRequest({
    profileId: "main",
    statePath,
    expectedStateRevision: persisted.stateRevision,
    confirmed: true,
    requestId: "recover-settlement",
  });
  guard.observeAuthoritative({
    level: 70,
    currentExp: 101,
    requiredExp: 1_000,
    accountUid: "account-a",
    serverIdx: 1,
    enabled: true,
    source: "post-rearm-authority",
    eligibleRearmRequestId: request.requestId,
  });

  assert.equal(guard.getDecision({ enabled: true }).blocked, false);
  assert.equal(guard.getState().lastAppliedRearmRequestId, "recover-settlement");
  assert.equal(guard.getPendingRearm(), null);
  assert.equal(fs.existsSync(guard.settlementPendingPath), false);
});

test("settlement recovery cannot rebind a persistent guard to another account", (t) => {
  const { create, statePath } = withTempGuard(t, "main");
  const guard = create();
  guard.observeAuthoritative({
    level: 80,
    currentExp: 100,
    requiredExp: 1_000,
    accountUid: "account-a",
    serverIdx: 1,
    enabled: true,
  });
  guard.beginProtectedAction({ requestId: "reward-a", iface: "gs.usrLand.harvest" });
  guard.markProtectedActionUncertain({ requestId: "reward-a" });
  const persistedBefore = fs.readFileSync(statePath, "utf8");
  const persisted = JSON.parse(persistedBefore);
  const request = createExperienceGuardRearmRequest({
    profileId: "main",
    statePath,
    expectedStateRevision: persisted.stateRevision,
    confirmed: true,
    requestId: "cross-account-rearm",
  });

  guard.observeAuthoritative({
    level: 10,
    currentExp: 1,
    requiredExp: 100,
    accountUid: "account-b",
    serverIdx: 2,
    enabled: true,
    eligibleRearmRequestId: request.requestId,
  });

  assert.equal(guard.getDecision({ enabled: true }).blocked, true);
  assert.equal(guard.getDecision({ enabled: true }).reason, "experience-guard-account-identity-mismatch");
  assert.equal(fs.readFileSync(statePath, "utf8"), persistedBefore);
  assert.equal(guard.getPendingRearm().requestId, "cross-account-rearm");
  assert.equal(fs.existsSync(guard.settlementPendingPath), true);
});

test("a committed recovery idempotently finishes sidecar cleanup after a crash window", (t) => {
  const { create, statePath } = withTempGuard(t, "main");
  const guard = create();
  guard.observeAuthoritative({
    level: 90,
    currentExp: 100,
    requiredExp: 1_000,
    accountUid: "account-a",
    serverIdx: 1,
    enabled: true,
  });
  guard.beginProtectedAction({ requestId: "reward-crash", iface: "gs.usrLand.harvest" });
  guard.markProtectedActionUncertain({ requestId: "reward-crash" });
  const persisted = JSON.parse(fs.readFileSync(statePath, "utf8"));
  createExperienceGuardRearmRequest({
    profileId: "main",
    statePath,
    expectedStateRevision: persisted.stateRevision,
    confirmed: true,
    requestId: "rearm-crash-window",
  });

  const committed = {
    ...persisted,
    stateRevision: persisted.stateRevision + 1,
    armedLevel: 90,
    ceilingLevel: 90,
    breached: false,
    invalid: false,
    invalidReason: null,
    rearmCount: persisted.rearmCount + 1,
    lastAppliedRearmRequestId: "rearm-crash-window",
  };
  fs.writeFileSync(statePath, `${JSON.stringify(committed, null, 2)}\n`, "utf8");

  const restarted = create();
  assert.equal(restarted.getDecision({ enabled: true }).blocked, true);
  restarted.observeAuthoritative({
    level: 90,
    currentExp: 101,
    requiredExp: 1_000,
    accountUid: "account-a",
    serverIdx: 1,
    enabled: true,
    eligibleRearmRequestId: "rearm-crash-window",
  });

  assert.equal(restarted.getDecision({ enabled: true }).blocked, false);
  assert.equal(restarted.getPendingRearm(), null);
  assert.equal(fs.existsSync(restarted.settlementPendingPath), false);
});

test("rearm stays fail-closed and retryable when recovery sidecar cleanup fails", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "experience-level-guard-clear-failure-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const statePath = path.join(dir, "main.json");
  const settlementPath = `${statePath}.settlement-pending.json`;
  let failSettlementClear = false;
  const guardedFs = {
    ...fs,
    rmSync(target, options) {
      if (failSettlementClear && path.resolve(target) === path.resolve(settlementPath)) {
        const error = new Error("controlled clear failure");
        error.code = "EACCES";
        throw error;
      }
      return fs.rmSync(target, options);
    },
  };
  const guard = createPersistentExperienceLevelGuard({
    profileId: "main",
    statePath,
    fileSystem: guardedFs,
  });
  guard.observeAuthoritative({
    level: 91,
    currentExp: 100,
    requiredExp: 1_000,
    accountUid: "account-a",
    serverIdx: 1,
    enabled: true,
  });
  guard.beginProtectedAction({ requestId: "reward-clear", iface: "gs.usrLand.harvest" });
  guard.markProtectedActionUncertain({ requestId: "reward-clear" });
  const persisted = JSON.parse(fs.readFileSync(statePath, "utf8"));
  createExperienceGuardRearmRequest({
    profileId: "main",
    statePath,
    expectedStateRevision: persisted.stateRevision,
    confirmed: true,
    requestId: "rearm-clear-retry",
  });

  failSettlementClear = true;
  guard.observeAuthoritative({
    level: 91,
    currentExp: 101,
    requiredExp: 1_000,
    accountUid: "account-a",
    serverIdx: 1,
    enabled: true,
    eligibleRearmRequestId: "rearm-clear-retry",
  });
  assert.equal(guard.getDecision({ enabled: true }).blocked, true);
  assert.match(guard.getDecision({ enabled: true }).reason, /experience-guard-rearm-clear-failed:EACCES/);
  assert.equal(guard.getPendingRearm().requestId, "rearm-clear-retry");

  failSettlementClear = false;
  guard.observeAuthoritative({
    level: 91,
    currentExp: 102,
    requiredExp: 1_000,
    accountUid: "account-a",
    serverIdx: 1,
    enabled: true,
    eligibleRearmRequestId: "rearm-clear-retry",
  });
  assert.equal(guard.getDecision({ enabled: true }).blocked, false);
  assert.equal(guard.getPendingRearm(), null);
  assert.equal(fs.existsSync(settlementPath), false);
});
