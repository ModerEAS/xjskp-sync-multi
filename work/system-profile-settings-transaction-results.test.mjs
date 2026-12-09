import assert from "node:assert/strict";
import test from "node:test";

import { DEFAULT_PROFILE_SETTINGS } from "./system/profile-store.mjs";
import {
  PROFILE_SETTINGS_CANONICAL_KEYS,
  createDefaultTransactionId,
  createProfileSettingsTransactionState,
} from "./system/public/profile-settings-transaction-state.js";
import { EPOCH_A, EPOCH_B, PARENT, CHILD, RESERVE, settings, snapshot, makeIds, createState, seed } from "./fixtures/profile-settings-transaction-test-helpers.mjs";

test("reconcile satisfaction and external ABA use snapshot key revisions", () => {
  const satisfied = createState(["tx-satisfied-000001"]);
  seed(satisfied, "p1");
  const a = satisfied.enqueue("p1", { [PARENT]: false });
  satisfied.takeNextEffect("p1");
  satisfied.markNetworkUnknown("p1", a.transactionId);
  const satisfiedGet = satisfied.takeNextEffect("p1", { at: 1_000 });
  satisfied.applyReconcileResult({
    type: "success",
    profileId: "p1",
    transactionId: a.transactionId,
    reconcileAttemptId: satisfiedGet.reconcileAttemptId,
    snapshot: snapshot({ revision: 1, values: { [PARENT]: false }, keyRevisions: { [PARENT]: 1 } }),
  });
  assert.equal(satisfied.getTransaction(a.transactionId).status, "satisfied");

  const aba = createState(["tx-aba-00000000001"]);
  seed(aba, "p1");
  const b = aba.enqueue("p1", { [PARENT]: false });
  aba.takeNextEffect("p1");
  aba.markNetworkUnknown("p1", b.transactionId);
  const abaGet = aba.takeNextEffect("p1", { at: 1_000 });
  aba.applyReconcileResult({
    type: "success",
    profileId: "p1",
    transactionId: b.transactionId,
    reconcileAttemptId: abaGet.reconcileAttemptId,
    snapshot: snapshot({ revision: 2, values: { [PARENT]: true }, keyRevisions: { [PARENT]: 2 } }),
  });
  assert.equal(aba.getTransaction(b.transactionId).status, "conflict");
  assert.equal(aba.getTransaction(b.transactionId).reason, "external-change");
});

test("automatic reconcile is bounded to immediate/5s/15s/60s and manual attempts debounce", () => {
  const state = createState(["tx-reconcile-000001"]);
  seed(state, "p1");
  const tx = state.enqueue("p1", { [PARENT]: false });
  state.takeNextEffect("p1");
  state.markNetworkUnknown("p1", tx.transactionId, { at: 1_000 });

  const attempt1 = state.takeNextEffect("p1", { at: 1_000 });
  assert.equal(attempt1.attempt, 1);
  state.settleReconcileAttempt("p1", tx.transactionId, {
    at: 2_000,
    outcome: "timeout",
    reconcileAttemptId: attempt1.reconcileAttemptId,
  });
  assert.equal(state.getTransaction(tx.transactionId).nextReconcileAt, 7_000);
  assert.equal(state.takeNextEffect("p1", { at: 6_999 }), null);
  const attempt2 = state.takeNextEffect("p1", { at: 7_000 });
  assert.equal(attempt2.attempt, 2);
  state.settleReconcileAttempt("p1", tx.transactionId, {
    at: 8_000,
    outcome: "failure",
    reconcileAttemptId: attempt2.reconcileAttemptId,
  });
  assert.equal(state.getTransaction(tx.transactionId).nextReconcileAt, 23_000);
  const attempt3 = state.takeNextEffect("p1", { at: 23_000 });
  assert.equal(attempt3.attempt, 3);
  state.settleReconcileAttempt("p1", tx.transactionId, {
    at: 24_000,
    outcome: "degraded",
    reconcileAttemptId: attempt3.reconcileAttemptId,
  });
  assert.equal(state.getTransaction(tx.transactionId).nextReconcileAt, 84_000);
  const attempt4 = state.takeNextEffect("p1", { at: 84_000 });
  assert.equal(attempt4.attempt, 4);
  state.settleReconcileAttempt("p1", tx.transactionId, {
    at: 85_000,
    outcome: "timeout",
    reconcileAttemptId: attempt4.reconcileAttemptId,
  });
  assert.equal(state.getTransaction(tx.transactionId).nextReconcileAt, null);
  assert.equal(state.takeNextEffect("p1", { at: 999_999 }), null);

  const manual1 = state.takeNextEffect("p1", { at: 100_000, manualReconcile: true });
  assert.equal(manual1.manual, true);
  state.settleReconcileAttempt("p1", tx.transactionId, {
    at: 100_100,
    outcome: "failure",
    reconcileAttemptId: manual1.reconcileAttemptId,
  });
  assert.equal(state.takeNextEffect("p1", { at: 129_999, manualReconcile: true }), null);
  assert.equal(state.takeNextEffect("p1", { at: 130_000, manualReconcile: true }).manual, true);
  assert.equal(state.getTransaction(tx.transactionId).automaticReconcileAttemptCount, 4);
});

test("a late reconcile attempt cannot settle or replace the current attempt", () => {
  const state = createState(["tx-attempt-match-0001"]);
  seed(state, "p1");
  const tx = state.enqueue("p1", { [PARENT]: false });
  state.takeNextEffect("p1");
  state.markNetworkUnknown("p1", tx.transactionId, { at: 1_000 });
  const first = state.takeNextEffect("p1", { at: 1_000 });
  state.settleReconcileAttempt("p1", tx.transactionId, {
    at: 2_000,
    outcome: "timeout",
    reconcileAttemptId: first.reconcileAttemptId,
  });
  const second = state.takeNextEffect("p1", { at: 7_000 });

  assert.equal(state.applyReconcileResult({
    type: "success",
    profileId: "p1",
    transactionId: tx.transactionId,
    reconcileAttemptId: first.reconcileAttemptId,
    snapshot: snapshot(),
  }).applied, false);
  assert.equal(state.getProfileState("p1").reconcileState.active, true);
  assert.equal(state.getProfileState("p1").reconcileState.activeAttemptId, second.reconcileAttemptId);
});

test("manual reconcile debounce survives a same-ID unknown safe replay", () => {
  const state = createState(["tx-manual-replay-0001"]);
  seed(state, "p1");
  const tx = state.enqueue("p1", { [PARENT]: false });
  state.takeNextEffect("p1");
  state.markNetworkUnknown("p1", tx.transactionId, { at: 1_000 });
  const manual = state.takeNextEffect("p1", { at: 1_000, manualReconcile: true });
  state.applyReconcileResult({
    type: "success",
    profileId: "p1",
    transactionId: tx.transactionId,
    reconcileAttemptId: manual.reconcileAttemptId,
    snapshot: snapshot(),
    at: 1_100,
  });
  state.takeNextEffect("p1", { at: 1_200 });
  state.markNetworkUnknown("p1", tx.transactionId, { at: 2_000 });
  assert.equal(state.takeNextEffect("p1", { at: 2_000, manualReconcile: true }), null);
  assert.equal(state.takeNextEffect("p1", { at: 31_000, manualReconcile: true }).manual, true);
});

test("runtime degraded, authoritative missing, and blocked errors retain distinct states", () => {
  const committed = createState(["tx-degraded-commit01"]);
  seed(committed, "p1");
  const tx = committed.enqueue("p1", { [PARENT]: false });
  committed.takeNextEffect("p1");
  committed.applyMutationResult({
    type: "runtime-degraded",
    commitState: "profile-committed-runtime-degraded",
    profileId: "p1",
    transactionId: tx.transactionId,
    snapshot: snapshot({ revision: 1, values: { [PARENT]: false }, keyRevisions: { [PARENT]: 1 } }),
  });
  assert.equal(committed.getTransaction(tx.transactionId).status, "profile-committed-runtime-degraded");
  const committedGet = committed.takeNextEffect("p1", { at: 1_000 });
  committed.applyReconcileResult({
    type: "success",
    profileId: "p1",
    transactionId: tx.transactionId,
    reconcileAttemptId: committedGet.reconcileAttemptId,
    snapshot: snapshot({ revision: 1, values: { [PARENT]: false }, keyRevisions: { [PARENT]: 1 } }),
  });
  assert.equal(committed.getTransaction(tx.transactionId).status, "committed");

  const blocked = createState(["tx-blocked-00000001"]);
  seed(blocked, "p1");
  const blockedTx = blocked.enqueue("p1", { [PARENT]: false });
  blocked.takeNextEffect("p1");
  blocked.applyMutationResult({
    type: "blocked-canonical-collision",
    profileId: "p1",
    transactionId: blockedTx.transactionId,
  });
  assert.equal(blocked.getProfileState("p1").authority, "stale");
  assert.equal(blocked.getTransaction(blockedTx.transactionId).status, "blocked-canonical-collision");
  assert.equal(blocked.takeNextEffect("p1"), null);

  const missing = createState(["tx-missing-000000001", "tx-missing-000000002"]);
  seed(missing, "p1");
  const first = missing.enqueue("p1", { [PARENT]: false });
  missing.takeNextEffect("p1");
  const queued = missing.enqueue("p1", { [CHILD]: false });
  missing.applyMutationResult({ type: "profile-missing", profileId: "p1", transactionId: first.transactionId });
  assert.equal(missing.getTransaction(first.transactionId).status, "profile-missing");
  assert.equal(missing.getTransaction(queued.transactionId).status, "profile-missing");
  assert.equal(missing.getProfileState("p1").busy, false);

  missing.seedConfirmed("p1", snapshot({ epoch: EPOCH_B }));
  assert.equal(missing.getProfileState("p1").blockState, null);
  assert.equal(missing.getProfileState("p1").settingsEpoch, EPOCH_B);
  assert.equal(missing.getProfileState("p1").busy, false);
});

for (const blockState of ["blocked-canonical-collision", "blocked-settings-state-invalid"]) {
  test(`${blockState} resumes a mutation proven not applied after a valid repair snapshot`, () => {
    const state = createState([`tx-repair-${blockState}-01`]);
    seed(state, "p1");
    const tx = state.enqueue("p1", { [PARENT]: false });
    state.takeNextEffect("p1");
    state.applyMutationResult({
      type: blockState,
      profileId: "p1",
      transactionId: tx.transactionId,
    });
    state.seedConfirmed("p1", snapshot());
    const retry = state.takeNextEffect("p1");
    assert.equal(retry.transactionId, tx.transactionId);
    assert.equal(state.getTransaction(tx.transactionId).networkUnknownReplayUsed, false);
    assert.equal(state.getProfileState("p1").blockState, null);
  });
}

test("a repaired read-side block preserves unknown provenance instead of assuming not-applied", () => {
  const state = createState(["tx-read-block-000001"]);
  seed(state, "p1");
  const tx = state.enqueue("p1", { [PARENT]: false });
  state.takeNextEffect("p1");
  state.blockProfile("p1", "blocked-settings-state-invalid");
  state.seedConfirmed("p1", snapshot());
  assert.equal(state.getTransaction(tx.transactionId).status, "confirming");
  assert.equal(state.takeNextEffect("p1", { at: 1_000 }).type, "reconcile");
});

test("profile-missing only unblocks for a different authoritative epoch", () => {
  const state = createState(["tx-missing-epoch-0001"]);
  seed(state, "p1");
  const tx = state.enqueue("p1", { [PARENT]: false });
  state.takeNextEffect("p1");
  state.applyMutationResult({ type: "profile-missing", profileId: "p1", transactionId: tx.transactionId });

  assert.equal(state.seedConfirmed("p1", snapshot({ revision: 1 })).classification, "profile-missing-stale-incarnation");
  assert.equal(state.getProfileState("p1").blockState, "profile-missing");
  state.seedConfirmed("p1", snapshot({ epoch: EPOCH_B }));
  assert.equal(state.getProfileState("p1").blockState, null);
  assert.equal(state.getTransaction(tx.transactionId).status, "profile-missing");
});

test("the public profile-missing block terminates inflight and queued transactions", () => {
  const state = createState(["tx-public-missing-001", "tx-public-missing-002"]);
  seed(state, "p1");
  const first = state.enqueue("p1", { [PARENT]: false });
  state.takeNextEffect("p1");
  const second = state.enqueue("p1", { [CHILD]: false });
  state.blockProfile("p1", "profile-missing");
  assert.equal(state.getTransaction(first.transactionId).status, "profile-missing");
  assert.equal(state.getTransaction(second.transactionId).status, "profile-missing");
  assert.equal(state.getProfileState("p1").busy, false);
});

test("first authoritative import clears profile-missing when no prior epoch existed", () => {
  const state = createState(["tx-first-import-00001"]);
  state.blockProfile("p1", "profile-missing");
  assert.equal(state.getProfileState("p1").settingsEpoch, null);
  state.seedConfirmed("p1", snapshot());
  assert.equal(state.getProfileState("p1").blockState, null);
  assert.equal(state.enqueue("p1", { [PARENT]: false }).profileId, "p1");
});

test("known not-applied runtime repair uses normal rebase without consuming unknown replay", () => {
  const state = createState(["tx-runtime-repair-001"]);
  seed(state, "p1");
  const tx = state.enqueue("p1", { [PARENT]: false });
  state.takeNextEffect("p1");
  state.applyMutationResult({
    type: "runtime-degraded",
    commitState: "not-applied",
    profileId: "p1",
    transactionId: tx.transactionId,
  });
  const repair = state.takeNextEffect("p1", { at: 1_000 });
  state.applyReconcileResult({
    type: "success",
    profileId: "p1",
    transactionId: tx.transactionId,
    reconcileAttemptId: repair.reconcileAttemptId,
    snapshot: snapshot(),
  });
  const retry = state.takeNextEffect("p1");
  assert.equal(retry.transactionId, tx.transactionId);
  assert.equal(state.getTransaction(tx.transactionId).networkUnknownReplayUsed, false);
  assert.equal(state.getTransaction(tx.transactionId).casRebaseCount, 0);
});

test("a read-side runtime block preserves ready as known not applied", () => {
  const state = createState(["tx-ready-read-block-01"]);
  seed(state, "p1");
  const tx = state.enqueue("p1", { [PARENT]: false });
  state.takeNextEffect("p1");
  state.applyMutationResult({
    type: "session-token-invalid",
    profileId: "p1",
    transactionId: tx.transactionId,
  });
  assert.equal(state.getTransaction(tx.transactionId).status, "ready");
  state.blockProfile("p1", "blocked-runtime-degraded");
  const repair = state.takeNextEffect("p1", { at: 1_000 });
  state.applyReconcileResult({
    type: "success",
    profileId: "p1",
    transactionId: tx.transactionId,
    reconcileAttemptId: repair.reconcileAttemptId,
    snapshot: snapshot(),
  });
  const retry = state.takeNextEffect("p1");
  assert.equal(retry.transactionId, tx.transactionId);
  assert.equal(state.getTransaction(tx.transactionId).networkUnknownReplayUsed, false);
});

test("a synced committed snapshot clears a runtime block when no mutation is inflight", () => {
  const idle = createState();
  seed(idle, "p1");
  idle.blockProfile("p1", "blocked-runtime-degraded");
  idle.applyRefresh("p1", snapshot());
  assert.equal(idle.getProfileState("p1").blockState, null);

  const queued = createState(["tx-queued-runtime-block1"]);
  seed(queued, "p1");
  const tx = queued.enqueue("p1", { [PARENT]: false });
  queued.blockProfile("p1", "blocked-runtime-degraded");
  assert.equal(queued.takeNextEffect("p1"), null);
  queued.applyRefresh("p1", snapshot());
  assert.equal(queued.takeNextEffect("p1").transactionId, tx.transactionId);
});

test("degraded reconcile without a snapshot stays degraded and an old snapshot cannot confirm a committed revision", () => {
  const unknown = createState(["tx-get-degraded-0001"]);
  seed(unknown, "p1");
  const first = unknown.enqueue("p1", { [PARENT]: false });
  unknown.takeNextEffect("p1");
  unknown.markNetworkUnknown("p1", first.transactionId);
  const degradedGet = unknown.takeNextEffect("p1", { at: 1_000 });
  unknown.applyReconcileResult({
    type: "runtime-degraded",
    profileId: "p1",
    transactionId: first.transactionId,
    reconcileAttemptId: degradedGet.reconcileAttemptId,
    at: 2_000,
  });
  assert.equal(unknown.getTransaction(first.transactionId).status, "confirming");
  assert.equal(unknown.getTransaction(first.transactionId).nextReconcileAt, 7_000);
  assert.equal(unknown.getProfileState("p1").blockState, "blocked-runtime-degraded");
  assert.equal(unknown.getProfileState("p1").readState, "blocked-runtime-degraded");
  assert.equal(unknown.getProfileState("p1").authority, "stale");

  const committed = createState(["tx-old-committed-get1"]);
  seed(committed, "p1");
  const second = committed.enqueue("p1", { [PARENT]: false });
  committed.takeNextEffect("p1");
  committed.applyMutationResult({
    type: "runtime-degraded",
    commitState: "profile-committed-runtime-degraded",
    profileId: "p1",
    transactionId: second.transactionId,
    snapshot: snapshot({
      revision: 2,
      values: { [PARENT]: false },
      keyRevisions: { [PARENT]: 2 },
    }),
  });
  const oldCommittedGet = committed.takeNextEffect("p1", { at: 1_000 });
  committed.applyReconcileResult({
    type: "success",
    profileId: "p1",
    transactionId: second.transactionId,
    reconcileAttemptId: oldCommittedGet.reconcileAttemptId,
    snapshot: snapshot({
      revision: 1,
      values: { [PARENT]: false },
      keyRevisions: { [PARENT]: 1 },
    }),
    at: 2_000,
  });
  assert.equal(committed.getTransaction(second.transactionId).status, "profile-committed-runtime-degraded");
  assert.equal(committed.getTransaction(second.transactionId).reason, "runtime-degraded");
  assert.equal(committed.getTransaction(second.transactionId).lastReconcileOutcome, "stale-snapshot");
  assert.equal(committed.getProfileState("p1").blockState, "blocked-runtime-degraded");
});

test("committed-degraded rejects inconsistent commit and supersede evidence", () => {
  const initialMismatch = createState(["tx-commit-mismatch-001"]);
  seed(initialMismatch, "p1");
  const first = initialMismatch.enqueue("p1", { [PARENT]: false });
  initialMismatch.takeNextEffect("p1");
  initialMismatch.applyMutationResult({
    type: "runtime-degraded",
    commitState: "profile-committed-runtime-degraded",
    profileId: "p1",
    transactionId: first.transactionId,
    snapshot: snapshot({ values: { [PARENT]: false } }),
  });
  assert.equal(initialMismatch.getTransaction(first.transactionId).status, "confirming");
  assert.equal(initialMismatch.getTransaction(first.transactionId).reason, "same-revision-mismatch");
  assert.equal(initialMismatch.getTransaction(first.transactionId).committedRevision, null);

  const badSupersede = createState(["tx-bad-supersede-001"]);
  seed(badSupersede, "p1");
  const second = badSupersede.enqueue("p1", { [PARENT]: false });
  badSupersede.takeNextEffect("p1");
  badSupersede.applyMutationResult({
    type: "runtime-degraded",
    commitState: "profile-committed-runtime-degraded",
    profileId: "p1",
    transactionId: second.transactionId,
    snapshot: snapshot({ revision: 1, values: { [PARENT]: false }, keyRevisions: { [PARENT]: 1 } }),
  });
  const get = badSupersede.takeNextEffect("p1", { at: 1_000 });
  badSupersede.applyReconcileResult({
    type: "success",
    profileId: "p1",
    transactionId: second.transactionId,
    reconcileAttemptId: get.reconcileAttemptId,
    snapshot: snapshot({ revision: 2, values: { [PARENT]: true }, keyRevisions: { [PARENT]: 1 } }),
  });
  assert.equal(badSupersede.getTransaction(second.transactionId).status, "confirming");
  assert.equal(badSupersede.getTransaction(second.transactionId).reason, "key-revision-mismatch");
  assert.equal(badSupersede.getTransaction(second.transactionId).committedRevision, 1);
  assert.equal(badSupersede.getProfileState("p1").blockState, "blocked-runtime-degraded");
});

test("same-revision mutation mismatch keeps the existing snapshot and confirms via reconcile", () => {
  const state = createState(["tx-same-revision-001"]);
  seed(state, "p1");
  const tx = state.enqueue("p1", { [PARENT]: false });
  state.takeNextEffect("p1");
  state.applyMutationResult({
    type: "success",
    profileId: "p1",
    transactionId: tx.transactionId,
    applied: true,
    snapshot: snapshot({ values: { [PARENT]: false } }),
  });
  assert.equal(state.getTransaction(tx.transactionId).status, "confirming");
  assert.equal(state.getTransaction(tx.transactionId).reason, "same-revision-mismatch");
  assert.equal(state.getProfileState("p1").confirmedSettings[PARENT], true);
  assert.equal(state.takeNextEffect("p1", { at: 1_000 }).type, "reconcile");
});

test("protocol mismatch fails closed before mutation and incomplete success blocks the profile", () => {
  const state = createProfileSettingsTransactionState({
    createTransactionId: makeIds("tx-protocol-0000001"),
    now: () => 1_000,
  });
  seed(state, "p1");
  assert.equal(state.getProfileState("p1").blockState, "protocol-incompatible");
  assert.equal(state.getProfileState("p1").authority, "stale");
  assert.throws(() => state.enqueue("p1", { [PARENT]: false }), /protocol-incompatible/i);
  state.setProtocolVersion(2);
  const tx = state.enqueue("p1", { [PARENT]: false });
  state.takeNextEffect("p1");
  state.applyMutationResult({
    type: "success",
    profileId: "p1",
    transactionId: tx.transactionId,
    snapshot: { settingsProtocolVersion: 2 },
  });
  assert.equal(state.getProfileState("p1").blockState, "protocol-incompatible");
  assert.equal(state.getTransaction(tx.transactionId).status, "protocol-incompatible");
});

test("a damaged refresh protocol block is not cleared by repeating the session handshake", () => {
  const state = createState(["tx-protocol-block-001"]);
  seed(state, "p1");
  state.applyRefresh("p1", { settingsProtocolVersion: 2 });
  assert.equal(state.getProfileState("p1").blockState, "protocol-incompatible");
  state.setProtocolVersion(2);
  assert.equal(state.getProfileState("p1").blockState, "protocol-incompatible");
  assert.throws(() => state.enqueue("p1", { [PARENT]: false }), /protocol-incompatible/i);
  state.seedConfirmed("p1", snapshot());
  assert.equal(state.getProfileState("p1").blockState, null);
});

test("protocol block prevents a confirming transaction from issuing reconcile effects", () => {
  const state = createState(["tx-protocol-reconcile1"]);
  seed(state, "p1");
  const tx = state.enqueue("p1", { [PARENT]: false });
  state.takeNextEffect("p1");
  state.markNetworkUnknown("p1", tx.transactionId);
  state.applyRefresh("p1", { settingsProtocolVersion: 1 });
  assert.equal(state.takeNextEffect("p1", { at: 1_000 }), null);
});

test("token/CAS retries reuse an ID while a confirmed reapply creates a new ID", () => {
  const state = createState([
    "tx-retry-0000000001",
    "tx-reapply-00000001",
  ]);
  seed(state, "p1");
  const tx = state.enqueue("p1", { [PARENT]: false });
  const first = state.takeNextEffect("p1");
  state.applyMutationResult({ type: "session-token-invalid", profileId: "p1", transactionId: tx.transactionId });
  const retried = state.takeNextEffect("p1");
  assert.equal(retried.transactionId, first.transactionId);
  assert.equal(state.getTransaction(tx.transactionId).sessionTokenRetryUsed, true);

  state.applyMutationResult({
    type: "conflict",
    profileId: "p1",
    transactionId: tx.transactionId,
    snapshot: snapshot({ revision: 1, values: { [PARENT]: true }, keyRevisions: { [PARENT]: 1 } }),
  });
  const reapplied = state.resolve("p1", tx.transactionId, "reapply", { businessConfirmed: true });
  assert.equal(state.getTransaction(tx.transactionId).status, "terminated");
  assert.notEqual(reapplied.transactionId, tx.transactionId);
  assert.equal(reapplied.transactionId, "tx-reapply-00000001");
  assert.deepEqual(reapplied.predecessorTransactionIds, []);
  assert.equal(reapplied.intentBaseValues[PARENT], true);
});

test("adopt-current releases queued work and used IDs cannot be generated again", () => {
  const state = createState([
    "tx-adopt-000000001",
    "tx-after-0000000001",
    "tx-adopt-000000001",
  ]);
  seed(state, "p1");
  seed(state, "p2");
  const conflict = state.enqueue("p1", { [PARENT]: false });
  state.takeNextEffect("p1");
  const queued = state.enqueue("p1", { [CHILD]: false });
  state.applyMutationResult({
    type: "conflict",
    profileId: "p1",
    transactionId: conflict.transactionId,
    snapshot: snapshot({ revision: 1, values: { [PARENT]: true }, keyRevisions: { [PARENT]: 1 } }),
  });
  state.resolve("p1", conflict.transactionId, "adopt-current");
  assert.equal(state.getTransaction(conflict.transactionId).status, "terminated");
  assert.equal(state.takeNextEffect("p1").transactionId, queued.transactionId);
  assert.throws(() => state.enqueue("p2", { [PARENT]: false }), /already been used/i);
});

test("failed reapply ID allocation leaves the original conflict untouched", () => {
  const duplicate = "tx-reapply-atomic-001";
  const state = createState([duplicate, duplicate]);
  seed(state, "p1");
  const tx = state.enqueue("p1", { [PARENT]: false });
  state.takeNextEffect("p1");
  state.applyMutationResult({
    type: "conflict",
    profileId: "p1",
    transactionId: tx.transactionId,
    snapshot: snapshot({ revision: 1, values: { [PARENT]: true }, keyRevisions: { [PARENT]: 1 } }),
  });
  assert.throws(
    () => state.resolve("p1", tx.transactionId, "reapply", { businessConfirmed: true }),
    /already been used/i,
  );
  assert.equal(state.getTransaction(tx.transactionId).status, "conflict");
  assert.equal(state.getProfileState("p1").busy, true);
});

test("rolled-back without a synced snapshot remains network unknown", () => {
  const state = createState(["tx-rollback-schema-001"]);
  seed(state, "p1");
  const tx = state.enqueue("p1", { [PARENT]: false });
  state.takeNextEffect("p1");
  state.applyMutationResult({
    type: "runtime-degraded",
    commitState: "rolled-back",
    profileId: "p1",
    transactionId: tx.transactionId,
  });
  assert.equal(state.getTransaction(tx.transactionId).status, "confirming");
  assert.equal(state.getTransaction(tx.transactionId).reason, "network-unknown");
});

test("invalid generated transaction IDs fail closed before entering a queue", () => {
  const state = createProfileSettingsTransactionState({
    createTransactionId: () => "short",
    now: () => 1_000,
    settingsProtocolVersion: 2,
  });
  seed(state, "p1");
  assert.throws(() => state.enqueue("p1", { [PARENT]: false }), /invalid transaction ID/i);
  assert.equal(state.getProfileState("p1").busy, false);
});

test("ordinary refresh cannot finish a confirming transaction", () => {
  const state = createState(["tx-refresh-unknown01"]);
  seed(state, "p1");
  const tx = state.enqueue("p1", { [PARENT]: false });
  state.takeNextEffect("p1");
  state.markNetworkUnknown("p1", tx.transactionId);
  state.applyRefresh("p1", snapshot({ revision: 1, values: { [PARENT]: false }, keyRevisions: { [PARENT]: 1 } }));
  assert.equal(state.getTransaction(tx.transactionId).status, "confirming");
  assert.equal(state.getProfileState("p1").busy, true);
});
