import assert from "node:assert/strict";
import test from "node:test";

import { DEFAULT_PROFILE_SETTINGS } from "./system/profile-store.mjs";
import {
  PROFILE_SETTINGS_CANONICAL_KEYS,
  createDefaultTransactionId,
  createProfileSettingsTransactionState,
} from "./system/public/profile-settings-transaction-state.js";
import { EPOCH_A, EPOCH_B, PARENT, CHILD, RESERVE, settings, snapshot, makeIds, createState, seed } from "./fixtures/profile-settings-transaction-test-helpers.mjs";

test("canonical client keys stay aligned with the server settings contract", () => {
  assert.deepEqual(
    [...PROFILE_SETTINGS_CANONICAL_KEYS].sort(),
    Object.keys(DEFAULT_PROFILE_SETTINGS).sort(),
  );
});

test("settings transaction ID falls back when an older browser lacks crypto.randomUUID", () => {
  const id = createDefaultTransactionId({
    cryptoProvider: {},
    now: () => 1_723_456_789_000,
    random: () => 0.123456789,
  });
  assert.match(id, /^[A-Za-z0-9_-]{16,128}$/);
  assert.notEqual(id, "");
});

test("blocked profiles never invent defaults when no authoritative snapshot exists", () => {
  const state = createState();
  state.blockProfile("p1", "blocked-settings-state-invalid");

  assert.equal(state.getEffectiveSettings("p1"), null);
  assert.deepEqual(state.getProfileState("p1"), {
    profileId: "p1",
    confirmedSettings: null,
    settingsEpoch: null,
    settingsRevision: null,
    settingsKeyRevisions: null,
    authority: "unavailable",
    readState: "blocked-settings-state-invalid",
    blockState: "blocked-settings-state-invalid",
    inflightTransaction: null,
    queuedTransactions: [],
    reconcileState: null,
    busy: false,
  });
  assert.throws(
    () => state.enqueue("p1", { [PARENT]: false }),
    /blocked-settings-state-invalid|authoritative settings snapshot/i,
  );

  seed(state, "p1");
  assert.equal(state.getProfileState("p1").blockState, null);
  assert.equal(state.getProfileState("p1").authority, "authoritative");
});

test("transactions store partial intent metadata and overlay inflight plus ordered queue", () => {
  const state = createState([
    "tx-partial-00000001",
    "tx-partial-00000002",
    "tx-partial-00000003",
  ]);
  seed(state, "p1");
  seed(state, "p2");

  const first = state.enqueue("p1", { [CHILD]: false });
  const firstEffect = state.takeNextEffect("p1");
  const second = state.enqueue("p1", { [PARENT]: false });
  const other = state.enqueue("p2", { [RESERVE]: 77 });
  const otherEffect = state.takeNextEffect("p2");

  assert.deepEqual(first.originalPatch, { [CHILD]: false });
  assert.equal(Object.hasOwn(first, "previousSettings"), false);
  assert.deepEqual(first.predecessorTransactionIds, []);
  assert.deepEqual(second.predecessorTransactionIds, [first.transactionId]);
  assert.equal(second.createdSequence > first.createdSequence, true);
  assert.deepEqual(firstEffect.patch, { [CHILD]: false });
  assert.deepEqual(otherEffect.patch, { [RESERVE]: 77 });
  assert.notEqual(firstEffect.transactionId, other.transactionId);
  assert.equal(state.takeNextEffect("p1"), null);
  assert.equal(state.getEffectiveSettings("p1")[PARENT], false);
  assert.equal(state.getEffectiveSettings("p1")[CHILD], false);
  assert.equal(state.getProfileState("p1").queuedTransactions.length, 1);
  assert.equal(state.getProfileState("p2").inflightTransaction.transactionId, other.transactionId);
});

test("A/B/C success preserves later effective intent and serializes one profile", () => {
  const state = createState([
    "tx-abc-000000000001",
    "tx-abc-000000000002",
    "tx-abc-000000000003",
  ]);
  seed(state, "p1", { values: { [CHILD]: false, [PARENT]: true, [RESERVE]: 100 } });

  const a = state.enqueue("p1", { [CHILD]: true });
  state.takeNextEffect("p1");
  const b = state.enqueue("p1", { [PARENT]: false });
  state.applyMutationResult({
    type: "success",
    profileId: "p1",
    transactionId: a.transactionId,
    applied: true,
    snapshot: snapshot({
      revision: 1,
      values: { [CHILD]: true, [PARENT]: true },
      keyRevisions: { [CHILD]: 1 },
    }),
  });
  assert.equal(state.getEffectiveSettings("p1")[PARENT], false);
  assert.equal(state.getTransaction(a.transactionId).status, "committed");

  const bEffect = state.takeNextEffect("p1");
  assert.equal(bEffect.transactionId, b.transactionId);
  const c = state.enqueue("p1", { [RESERVE]: 77 });
  state.applyMutationResult({
    type: "success",
    profileId: "p1",
    transactionId: b.transactionId,
    applied: true,
    snapshot: snapshot({
      revision: 2,
      values: { [CHILD]: true, [PARENT]: false },
      keyRevisions: { [CHILD]: 1, [PARENT]: 2 },
    }),
  });
  assert.equal(state.getEffectiveSettings("p1")[RESERVE], 77);
  assert.equal(state.takeNextEffect("p1").transactionId, c.transactionId);
  state.applyMutationResult({
    type: "success",
    profileId: "p1",
    transactionId: c.transactionId,
    applied: true,
    snapshot: snapshot({
      revision: 3,
      values: { [CHILD]: true, [PARENT]: false, [RESERVE]: 77 },
      keyRevisions: { [CHILD]: 1, [PARENT]: 2, [RESERVE]: 3 },
    }),
  });
  assert.equal(state.getProfileState("p1").confirmedSettings[CHILD], true);
  assert.equal(state.getProfileState("p1").confirmedSettings[PARENT], false);
  assert.equal(state.getProfileState("p1").confirmedSettings[RESERVE], 77);
  assert.equal(state.getProfileState("p1").busy, false);
});

test("explicit failure removes only itself and rebases later local intent", () => {
  const state = createState([
    "tx-fail-0000000001",
    "tx-fail-0000000002",
    "tx-fail-0000000003",
  ]);
  seed(state, "p1", { values: { [RESERVE]: 1 } });

  const first = state.enqueue("p1", { [RESERVE]: 2 });
  state.takeNextEffect("p1");
  const second = state.enqueue("p1", { [RESERVE]: 3 });
  state.applyMutationResult({
    type: "explicit-failure",
    profileId: "p1",
    transactionId: first.transactionId,
  });

  assert.equal(state.getTransaction(first.transactionId).status, "explicit-failed");
  assert.equal(state.getEffectiveSettings("p1")[RESERVE], 3);
  const next = state.takeNextEffect("p1");
  assert.equal(next.transactionId, second.transactionId);
  assert.equal(next.sendBaseValues[RESERVE], 1);

  state.applyMutationResult({
    type: "explicit-failure",
    profileId: "p1",
    transactionId: second.transactionId,
  });
  const third = state.enqueue("p1", { [RESERVE]: 1 });
  assert.equal(state.takeNextEffect("p1"), null);
  assert.equal(state.getTransaction(third.transactionId).status, "satisfied");
});

test("same-key rapid reversal stays queued while its predecessor is pending", () => {
  const state = createState(["tx-reverse-0000001", "tx-reverse-0000002"]);
  seed(state, "p1", { values: { [PARENT]: false } });
  const first = state.enqueue("p1", { [PARENT]: true });
  state.takeNextEffect("p1");
  const second = state.enqueue("p1", { [PARENT]: false });

  assert.equal(state.getEffectiveSettings("p1")[PARENT], false);
  assert.equal(state.takeNextEffect("p1"), null);
  state.applyMutationResult({
    type: "success",
    profileId: "p1",
    transactionId: first.transactionId,
    applied: true,
    snapshot: snapshot({
      revision: 1,
      values: { [PARENT]: true },
      keyRevisions: { [PARENT]: 1 },
    }),
  });
  assert.equal(state.takeNextEffect("p1").transactionId, second.transactionId);
});

for (const [scenario, firstOutcome, secondOutcome, expectedValue] of [
  ["success-success", "success", "success", 3],
  ["fail-success", "failure", "success", 3],
  ["success-fail", "success", "failure", 2],
]) {
  test(`same-key ${scenario} preserves the last explicitly successful value`, () => {
    const state = createState([
      `tx-${scenario}-000000001`,
      `tx-${scenario}-000000002`,
    ]);
    seed(state, "p1", { values: { [RESERVE]: 1 } });
    const first = state.enqueue("p1", { [RESERVE]: 2 });
    state.takeNextEffect("p1");
    const second = state.enqueue("p1", { [RESERVE]: 3 });

    if (firstOutcome === "success") {
      state.applyMutationResult({
        type: "success",
        profileId: "p1",
        transactionId: first.transactionId,
        applied: true,
        snapshot: snapshot({
          revision: 1,
          values: { [RESERVE]: 2 },
          keyRevisions: { [RESERVE]: 1 },
        }),
      });
    } else {
      state.applyMutationResult({
        type: "explicit-failure",
        profileId: "p1",
        transactionId: first.transactionId,
      });
    }

    state.takeNextEffect("p1");
    if (secondOutcome === "success") {
      state.applyMutationResult({
        type: "success",
        profileId: "p1",
        transactionId: second.transactionId,
        applied: true,
        snapshot: snapshot({
          revision: firstOutcome === "success" ? 2 : 1,
          values: { [RESERVE]: 3 },
          keyRevisions: { [RESERVE]: firstOutcome === "success" ? 2 : 1 },
        }),
      });
    } else {
      state.applyMutationResult({
        type: "explicit-failure",
        profileId: "p1",
        transactionId: second.transactionId,
      });
    }

    assert.equal(state.getEffectiveSettings("p1")[RESERVE], expectedValue);
    assert.equal(state.getProfileState("p1").busy, false);
  });
}

test("refresh advances confirmed monotonically while replaying pending overlay", () => {
  const state = createState(["tx-refresh-0000001"]);
  seed(state, "p1", { revision: 2, values: { [PARENT]: true } });
  const tx = state.enqueue("p1", { [PARENT]: false });
  state.takeNextEffect("p1");

  state.applyRefresh("p1", snapshot({ revision: 3, values: { [PARENT]: true, [RESERVE]: 80 }, keyRevisions: { [RESERVE]: 3 } }));
  assert.equal(state.getProfileState("p1").settingsRevision, 3);
  assert.equal(state.getEffectiveSettings("p1")[PARENT], false);
  assert.equal(state.getEffectiveSettings("p1")[RESERVE], 80);

  state.applyRefresh("p1", snapshot({ revision: 1, values: { [PARENT]: false, [RESERVE]: 1 }, keyRevisions: { [PARENT]: 1 } }));
  assert.equal(state.getProfileState("p1").settingsRevision, 3);
  assert.equal(state.getProfileState("p1").inflightTransaction.transactionId, tx.transactionId);

  const mismatch = snapshot({ revision: 3, values: { [PARENT]: false, [RESERVE]: 80 }, keyRevisions: { [RESERVE]: 3 } });
  assert.equal(state.applyRefresh("p1", mismatch).classification, "same-revision-mismatch");
  assert.equal(state.getProfileState("p1").readState, "degraded");
  assert.equal(state.getProfileState("p1").confirmedSettings[PARENT], true);
});

test("an advanced snapshot with impossible key-revision evidence fails closed", () => {
  const state = createState(["tx-bad-key-revision1"]);
  seed(state, "p1", { values: { [RESERVE]: 1 } });
  const tx = state.enqueue("p1", { [RESERVE]: 3 });
  const result = state.applyRefresh("p1", snapshot({
    revision: 1,
    values: { [RESERVE]: 2 },
    keyRevisions: { [RESERVE]: 0 },
  }));

  assert.equal(result.classification, "key-revision-mismatch");
  assert.equal(state.getProfileState("p1").confirmedSettings[RESERVE], 1);
  assert.equal(state.getProfileState("p1").readState, "degraded");
  assert.equal(state.takeNextEffect("p1"), null);
  assert.equal(state.getTransaction(tx.transactionId).status, "queued");
});

test("known local predecessor can rebase but an external ABA key revision conflicts", () => {
  const local = createState(["tx-local-000000001", "tx-local-000000002"]);
  seed(local, "p1", { values: { [PARENT]: false } });
  const a = local.enqueue("p1", { [PARENT]: true });
  local.takeNextEffect("p1");
  const b = local.enqueue("p1", { [PARENT]: false });
  local.applyMutationResult({
    type: "success",
    profileId: "p1",
    transactionId: a.transactionId,
    applied: true,
    snapshot: snapshot({ revision: 1, values: { [PARENT]: true }, keyRevisions: { [PARENT]: 1 } }),
  });
  assert.equal(local.takeNextEffect("p1").transactionId, b.transactionId);

  const external = createState(["tx-external-000001"]);
  seed(external, "p1", { values: { [PARENT]: false } });
  const tx = external.enqueue("p1", { [PARENT]: true });
  external.applyRefresh("p1", snapshot({
    revision: 2,
    values: { [PARENT]: false },
    keyRevisions: { [PARENT]: 2 },
  }));
  assert.equal(external.takeNextEffect("p1"), null);
  assert.equal(external.getTransaction(tx.transactionId).status, "conflict");
  assert.equal(external.getTransaction(tx.transactionId).reason, "external-change");
});

test("mutation and reconcile results require profile plus transaction correlation", () => {
  const state = createState(["tx-correlation-0001"]);
  seed(state, "p1");
  seed(state, "p2");
  const tx = state.enqueue("p1", { [PARENT]: false });
  state.takeNextEffect("p1");
  const before = state.getProfileState("p1");

  assert.equal(state.applyMutationResult({ type: "explicit-failure", profileId: "p2", transactionId: tx.transactionId }).applied, false);
  assert.deepEqual(state.getProfileState("p1"), before);
  state.applyMutationResult({ type: "explicit-failure", profileId: "p1", transactionId: tx.transactionId });
  const ended = state.getProfileState("p1");
  assert.equal(state.applyMutationResult({ type: "success", profileId: "p1", transactionId: tx.transactionId, snapshot: snapshot({ revision: 1 }) }).applied, false);
  assert.equal(state.applyReconcileResult({ type: "success", profileId: "p1", transactionId: tx.transactionId, snapshot: snapshot({ revision: 1 }) }).applied, false);
  assert.deepEqual(state.getProfileState("p1"), ended);
});

test("a new authoritative epoch terminates every old-incarnation transaction", () => {
  const state = createState(["tx-epoch-000000001", "tx-epoch-000000002"]);
  seed(state, "p1");
  const first = state.enqueue("p1", { [PARENT]: false });
  state.takeNextEffect("p1");
  const second = state.enqueue("p1", { [CHILD]: false });

  state.applyRefresh("p1", snapshot({ epoch: EPOCH_B, revision: 0 }));

  assert.equal(state.getTransaction(first.transactionId).status, "profile-recreated");
  assert.equal(state.getTransaction(second.transactionId).status, "profile-recreated");
  assert.equal(state.getTransaction(first.transactionId).isTerminal, true);
  assert.equal(state.getProfileState("p1").settingsEpoch, EPOCH_B);
  assert.equal(state.getProfileState("p1").busy, false);
});

for (const [name, current, expected] of [
  ["committed", { value: false, keyRevision: 3 }, "committed"],
  ["committed-superseded", { value: true, keyRevision: 3 }, "committed-superseded"],
  ["degraded", { value: true, keyRevision: 0 }, "confirming"],
]) {
  test(`an older success becomes ${name} without lowering confirmed`, () => {
    const state = createState([`tx-old-${name.replaceAll("-", "x")}-0001`]);
    seed(state, "p1", { values: { [PARENT]: true } });
    const tx = state.enqueue("p1", { [PARENT]: false });
    state.takeNextEffect("p1");
    state.applyRefresh("p1", snapshot({
      revision: 3,
      values: { [PARENT]: current.value, [RESERVE]: 88 },
      keyRevisions: { [PARENT]: current.keyRevision, [RESERVE]: 3 },
    }));
    state.applyMutationResult({
      type: "success",
      profileId: "p1",
      transactionId: tx.transactionId,
      applied: true,
      snapshot: snapshot({
        revision: 1,
        values: { [PARENT]: false },
        keyRevisions: { [PARENT]: 1 },
      }),
    });

    assert.equal(state.getProfileState("p1").settingsRevision, 3);
    assert.equal(state.getProfileState("p1").confirmedSettings[PARENT], current.value);
    assert.equal(state.getTransaction(tx.transactionId).status, expected);
  });
}

test("409 uses per-key three-way checks, shrinks residual, and bounds CAS rebase", () => {
  const state = createState(["tx-cas-00000000001"]);
  seed(state, "p1", { values: { [PARENT]: true, [CHILD]: true } });
  const tx = state.enqueue("p1", { [PARENT]: false, [CHILD]: false });
  state.takeNextEffect("p1");

  state.applyMutationResult({
    type: "conflict",
    profileId: "p1",
    transactionId: tx.transactionId,
    snapshot: snapshot({
      revision: 1,
      values: { [PARENT]: false, [CHILD]: true, [RESERVE]: 101 },
      keyRevisions: { [PARENT]: 1, [RESERVE]: 1 },
    }),
  });
  const residual = state.takeNextEffect("p1");
  assert.deepEqual(residual.patch, { [CHILD]: false });
  assert.equal(residual.transactionId, tx.transactionId);
  assert.equal(state.getTransaction(tx.transactionId).casRebaseCount, 1);

  for (let revision = 2; revision <= 3; revision += 1) {
    state.applyMutationResult({
      type: "conflict",
      profileId: "p1",
      transactionId: tx.transactionId,
      snapshot: snapshot({
        revision,
        values: { [PARENT]: false, [CHILD]: true, [RESERVE]: 100 + revision },
        keyRevisions: { [PARENT]: 1, [RESERVE]: revision },
      }),
    });
    assert.equal(state.takeNextEffect("p1").transactionId, tx.transactionId);
  }
  state.applyMutationResult({
    type: "conflict",
    profileId: "p1",
    transactionId: tx.transactionId,
    snapshot: snapshot({
      revision: 4,
      values: { [PARENT]: false, [CHILD]: true, [RESERVE]: 104 },
      keyRevisions: { [PARENT]: 1, [RESERVE]: 4 },
    }),
  });
  assert.equal(state.getTransaction(tx.transactionId).status, "conflict");
  assert.equal(state.getTransaction(tx.transactionId).reason, "contention");
  assert.equal(state.takeNextEffect("p1"), null);
});

test("a multi-key 409 with one changed key conflicts atomically", () => {
  const state = createState(["tx-atomic-000000001"]);
  seed(state, "p1");
  const tx = state.enqueue("p1", { [PARENT]: false, [CHILD]: false });
  state.takeNextEffect("p1");
  state.applyMutationResult({
    type: "conflict",
    profileId: "p1",
    transactionId: tx.transactionId,
    snapshot: snapshot({
      revision: 1,
      values: { [PARENT]: true, [CHILD]: true },
      keyRevisions: { [PARENT]: 1 },
    }),
  });
  assert.equal(state.getTransaction(tx.transactionId).status, "conflict");
  assert.deepEqual(state.getTransaction(tx.transactionId).patch, { [PARENT]: false, [CHILD]: false });
});

test("a same-revision inconsistent 409 degrades instead of creating a retry effect", () => {
  const state = createState(["tx-conflict-mismatch1"]);
  seed(state, "p1");
  const tx = state.enqueue("p1", { [PARENT]: false });
  state.takeNextEffect("p1");
  state.applyMutationResult({
    type: "conflict",
    profileId: "p1",
    transactionId: tx.transactionId,
    snapshot: snapshot({ values: { [PARENT]: false } }),
  });
  assert.equal(state.getTransaction(tx.transactionId).status, "confirming");
  assert.equal(state.getTransaction(tx.transactionId).reason, "same-revision-mismatch");
  assert.equal(state.takeNextEffect("p1", { at: 1_000 }).type, "reconcile");
});

test("a valid GET after an inconsistent 409 performs a bounded CAS rebase", () => {
  const state = createState(["tx-bad-conflict-rebase1"]);
  seed(state, "p1");
  const tx = state.enqueue("p1", { [PARENT]: false });
  state.takeNextEffect("p1");
  state.applyMutationResult({
    type: "conflict",
    profileId: "p1",
    transactionId: tx.transactionId,
    snapshot: snapshot({ values: { [PARENT]: false } }),
  });
  const reconcile = state.takeNextEffect("p1", { at: 1_000 });
  state.applyReconcileResult({
    type: "success",
    profileId: "p1",
    transactionId: tx.transactionId,
    reconcileAttemptId: reconcile.reconcileAttemptId,
    snapshot: snapshot({ revision: 1, values: { [RESERVE]: 101 }, keyRevisions: { [RESERVE]: 1 } }),
  });
  const retry = state.takeNextEffect("p1");
  assert.equal(retry.transactionId, tx.transactionId);
  assert.equal(retry.settingsRevision, 1);
  assert.equal(state.getTransaction(tx.transactionId).casRebaseCount, 1);
  assert.equal(state.getTransaction(tx.transactionId).networkUnknownReplayUsed, false);
});

test("older 409 and reconcile snapshots never lower a newer confirmed base", () => {
  const conflict = createState(["tx-old-conflict-0001"]);
  seed(conflict, "p1", { revision: 1, values: { [RESERVE]: 100 } });
  const first = conflict.enqueue("p1", { [PARENT]: false });
  conflict.takeNextEffect("p1");
  conflict.applyRefresh("p1", snapshot({
    revision: 3,
    values: { [RESERVE]: 103 },
    keyRevisions: { [RESERVE]: 3 },
  }));
  conflict.applyMutationResult({
    type: "conflict",
    profileId: "p1",
    transactionId: first.transactionId,
    snapshot: snapshot({
      revision: 2,
      values: { [RESERVE]: 102 },
      keyRevisions: { [RESERVE]: 2 },
    }),
  });
  const rebased = conflict.takeNextEffect("p1");
  assert.equal(rebased.settingsRevision, 3);
  assert.equal(conflict.getProfileState("p1").settingsRevision, 3);

  const reconcile = createState(["tx-old-reconcile-01"]);
  seed(reconcile, "p1", { revision: 1 });
  const second = reconcile.enqueue("p1", { [PARENT]: false });
  reconcile.takeNextEffect("p1");
  reconcile.markNetworkUnknown("p1", second.transactionId);
  const oldGet = reconcile.takeNextEffect("p1", { at: 1_000 });
  reconcile.applyRefresh("p1", snapshot({
    revision: 3,
    values: { [PARENT]: false, [RESERVE]: 103 },
    keyRevisions: { [PARENT]: 3, [RESERVE]: 3 },
  }));
  reconcile.applyReconcileResult({
    type: "success",
    profileId: "p1",
    transactionId: second.transactionId,
    reconcileAttemptId: oldGet.reconcileAttemptId,
    snapshot: snapshot({
      revision: 2,
      values: { [RESERVE]: 102 },
      keyRevisions: { [RESERVE]: 2 },
    }),
  });
  assert.equal(reconcile.takeNextEffect("p1"), null);
  assert.equal(reconcile.getTransaction(second.transactionId).status, "confirming");
  assert.equal(reconcile.getTransaction(second.transactionId).reason, "network-unknown");
  assert.equal(reconcile.getTransaction(second.transactionId).lastReconcileOutcome, "stale-snapshot");
  assert.equal(reconcile.getProfileState("p1").settingsRevision, 3);
  const freshGet = reconcile.takeNextEffect("p1", { at: 6_000 });
  reconcile.applyReconcileResult({
    type: "success",
    profileId: "p1",
    transactionId: second.transactionId,
    reconcileAttemptId: freshGet.reconcileAttemptId,
    snapshot: snapshot({
      revision: 3,
      values: { [PARENT]: false, [RESERVE]: 103 },
      keyRevisions: { [PARENT]: 3, [RESERVE]: 3 },
    }),
  });
  assert.equal(reconcile.getTransaction(second.transactionId).status, "satisfied");
});

test("network unknown keeps overlay, blocks its queue, and permits one same-ID replay", () => {
  const state = createState(["tx-unknown-0000001", "tx-unknown-0000002"]);
  seed(state, "p1");
  const first = state.enqueue("p1", { [PARENT]: false });
  state.takeNextEffect("p1");
  const second = state.enqueue("p1", { [CHILD]: false });
  state.markNetworkUnknown("p1", first.transactionId);

  assert.equal(state.getTransaction(first.transactionId).status, "confirming");
  assert.equal(state.getEffectiveSettings("p1")[PARENT], false);
  const reconcile = state.takeNextEffect("p1", { at: 1_000 });
  assert.deepEqual(reconcile, {
    type: "reconcile",
    profileId: "p1",
    transactionId: first.transactionId,
    attempt: 1,
    reconcileAttemptId: 1,
    manual: false,
    timeoutMs: 10_000,
  });
  assert.equal(state.takeNextEffect("p1", { at: 1_000 }), null);

  state.applyReconcileResult({
    type: "success",
    profileId: "p1",
    transactionId: first.transactionId,
    reconcileAttemptId: reconcile.reconcileAttemptId,
    snapshot: snapshot(),
    at: 1_500,
  });
  const replay = state.takeNextEffect("p1", { at: 1_500 });
  assert.equal(replay.type, "mutation");
  assert.equal(replay.transactionId, first.transactionId);
  assert.equal(state.getTransaction(first.transactionId).networkUnknownReplayUsed, true);

  state.markNetworkUnknown("p1", first.transactionId);
  const replayReconcile = state.takeNextEffect("p1", { at: 1_500 });
  state.applyReconcileResult({
    type: "success",
    profileId: "p1",
    transactionId: first.transactionId,
    reconcileAttemptId: replayReconcile.reconcileAttemptId,
    snapshot: snapshot(),
    at: 2_000,
  });
  assert.equal(state.getTransaction(first.transactionId).status, "confirming");
  assert.equal(state.getTransaction(first.transactionId).reason, "replay-result-unknown");
  assert.equal(state.takeNextEffect("p1", { at: 2_000 }), null);
  assert.equal(state.getProfileState("p1").queuedTransactions[0].transactionId, second.transactionId);
});
