// profile-settings 事务状态机「冲突与提交」分区：409 冲突判定、权威快照接受与成功分类。
import {
  MAX_CAS_REBASE_COUNT,
  PROTOCOL_VERSION,
  RECONCILABLE_STATUSES,
  REPAIRABLE_BLOCK_STATES,
  clone,
  desiredIsSatisfied,
  isInconsistentSnapshot,
  validateSnapshot,
} from "./profile-settings-transaction-utils.js";

export function createConflictSection(deps) {
  const {
    now,
    finishTransaction,
    resetReconcile,
    ensureReconcileState,
    applySnapshot,
    markProtocolIncompatible,
    setBlock,
    protocolVersionState,
  } = deps;

  function conflictAgainstCurrent(profile, transaction, { fromUnknown = false } = {}) {
    const residual = {};
    let changed = false;
    for (const [key, desired] of Object.entries(transaction.patch)) {
      if (Object.is(profile.confirmedSettings[key], desired)) continue;
      residual[key] = desired;
      if (
        !Object.is(profile.confirmedSettings[key], transaction.sendBaseValues?.[key])
        || profile.settingsKeyRevisions[key] !== transaction.sendBaseKeyRevisions?.[key]
      ) {
        changed = true;
      }
    }

    if (Object.keys(residual).length === 0) {
      finishTransaction(profile, transaction, "satisfied", "already-satisfied");
      return { applied: true, classification: "satisfied" };
    }
    if (changed || (fromUnknown && transaction.networkUnknownReplayUsed)) {
      transaction.status = "conflict";
      transaction.reason = changed ? "external-change" : "unknown-replay-conflict";
      resetReconcile(profile, transaction.transactionId);
      return { applied: true, classification: "conflict" };
    }
    if (transaction.casRebaseCount >= MAX_CAS_REBASE_COUNT) {
      transaction.status = "conflict";
      transaction.reason = "contention";
      resetReconcile(profile, transaction.transactionId);
      return { applied: true, classification: "contention" };
    }

    transaction.patch = residual;
    transaction.expectedEpoch = profile.settingsEpoch;
    transaction.expectedRevision = profile.settingsRevision;
    transaction.sendBaseValues = Object.fromEntries(
      Object.keys(residual).map((key) => [key, clone(profile.confirmedSettings[key])]),
    );
    transaction.sendBaseKeyRevisions = Object.fromEntries(
      Object.keys(residual).map((key) => [key, profile.settingsKeyRevisions[key]]),
    );
    transaction.casRebaseCount += 1;
    transaction.status = "ready";
    transaction.reason = "cas-rebase";
    resetReconcile(profile, transaction.transactionId);
    return { applied: true, classification: "safe-rebase" };
  }

  function resumeKnownNotApplied(profile, transaction, reason) {
    const residual = {};
    let changed = false;
    for (const [key, desired] of Object.entries(transaction.patch)) {
      if (Object.is(profile.confirmedSettings[key], desired)) continue;
      residual[key] = desired;
      if (
        !Object.is(profile.confirmedSettings[key], transaction.sendBaseValues?.[key])
        || profile.settingsKeyRevisions[key] !== transaction.sendBaseKeyRevisions?.[key]
      ) {
        changed = true;
      }
    }
    if (Object.keys(residual).length === 0) {
      finishTransaction(profile, transaction, "satisfied", `${reason}-already-satisfied`);
      return { applied: true, classification: "satisfied" };
    }
    if (changed) {
      transaction.status = "conflict";
      transaction.reason = "external-change";
      resetReconcile(profile, transaction.transactionId);
      return { applied: true, classification: "conflict" };
    }
    transaction.patch = residual;
    transaction.expectedEpoch = profile.settingsEpoch;
    transaction.expectedRevision = profile.settingsRevision;
    transaction.sendBaseValues = Object.fromEntries(
      Object.keys(residual).map((key) => [key, clone(profile.confirmedSettings[key])]),
    );
    transaction.sendBaseKeyRevisions = Object.fromEntries(
      Object.keys(residual).map((key) => [key, profile.settingsKeyRevisions[key]]),
    );
    transaction.status = "ready";
    transaction.reason = `${reason}-safe-rebase`;
    transaction.reconcileMode = null;
    resetReconcile(profile, transaction.transactionId);
    return { applied: true, classification: "safe-rebase" };
  }

  function classifySuccess(profile, transaction, responseSnapshot, snapshotResult) {
    if (isInconsistentSnapshot(snapshotResult)) {
      transaction.status = "confirming";
      transaction.reason = snapshotResult.classification;
      transaction.reconcileMode = "degraded-confirmation";
      ensureReconcileState(profile, transaction, now());
      return { applied: true, classification: "degraded" };
    }

    const latestSatisfies = desiredIsSatisfied(profile.confirmedSettings, transaction.originalPatch);
    if (snapshotResult.classification === "older") {
      if (latestSatisfies) {
        finishTransaction(profile, transaction, "committed", "older-success-target-retained");
        return { applied: true, classification: "committed" };
      }
      let overwritten = false;
      let unexplained = false;
      for (const [key, desired] of Object.entries(transaction.originalPatch)) {
        if (Object.is(profile.confirmedSettings[key], desired)) continue;
        const responseKeyRevision = responseSnapshot.settingsKeyRevisions[key];
        if (
          Object.is(responseSnapshot.settings[key], desired)
          && profile.settingsKeyRevisions[key] > responseKeyRevision
        ) {
          overwritten = true;
        } else {
          unexplained = true;
        }
      }
      if (overwritten && !unexplained) {
        finishTransaction(profile, transaction, "committed-superseded", "newer-key-revision-overwrote-target");
        return { applied: true, classification: "committed-superseded" };
      }
      transaction.status = "confirming";
      transaction.reason = "older-success-unexplained";
      transaction.reconcileMode = "degraded-confirmation";
      ensureReconcileState(profile, transaction, now());
      return { applied: true, classification: "degraded" };
    }

    if (latestSatisfies) {
      finishTransaction(profile, transaction, "committed", null);
      return { applied: true, classification: "committed" };
    }
    transaction.status = "confirming";
    transaction.reason = "success-target-mismatch";
    transaction.reconcileMode = "degraded-confirmation";
    ensureReconcileState(profile, transaction, now());
    return { applied: true, classification: "degraded" };
  }

  function acceptCommittedSnapshot(profile, input) {
    const validated = validateSnapshot(input);
    if (
      profile.blockState === "profile-missing"
      && validated.ok
      && validated.snapshot.settingsEpoch === profile.settingsEpoch
    ) {
      return { applied: false, classification: "profile-missing-stale-incarnation" };
    }

    const previousBlock = profile.blockState;
    const result = applySnapshot(profile, validated.ok ? validated.snapshot : input, { canUnblock: true });
    if (result.classification === "protocol-incompatible") {
      markProtocolIncompatible(profile, profile.inflightTransaction, result.error);
      return result;
    }
    if (protocolVersionState.value !== PROTOCOL_VERSION) {
      setBlock(profile, "protocol-incompatible", {
        transaction: profile.inflightTransaction,
        reason: "session-protocol-not-confirmed",
      });
      return result;
    }
    if (result.classification === "profile-recreated") return result;

    const transaction = profile.inflightTransaction;
    if (previousBlock === "profile-missing" && result.classification === "initialized") {
      profile.blockState = null;
      profile.blockReason = null;
      profile.readState = "ready";
      profile.authority = "authoritative";
      result.transactionClassification = "profile-imported-first-incarnation";
    }
    if (
      previousBlock === "blocked-runtime-degraded"
      && !transaction
      && !isInconsistentSnapshot(result)
    ) {
      profile.blockState = null;
      profile.blockReason = null;
      profile.readState = "ready";
      profile.authority = "authoritative";
      result.transactionClassification = "runtime-synced-without-inflight";
    }
    if (
      REPAIRABLE_BLOCK_STATES.has(previousBlock)
      && profile.blockState == null
      && transaction?.status === previousBlock
      && !isInconsistentSnapshot(result)
    ) {
      if (transaction.reconcileMode === "known-not-applied") {
        result.transactionClassification = resumeKnownNotApplied(
          profile,
          transaction,
          "repair-snapshot",
        ).classification;
      } else {
        const blockedStatus = transaction.statusBeforeBlock;
        transaction.status = blockedStatus === "sending" ? "confirming" : (blockedStatus || "confirming");
        transaction.reason = blockedStatus === "sending"
          ? "network-unknown"
          : (transaction.reasonBeforeBlock || "blocked-state-repaired");
        if (blockedStatus === "sending") transaction.reconcileMode = "network-unknown";
        transaction.statusBeforeBlock = null;
        transaction.reasonBeforeBlock = null;
        if (RECONCILABLE_STATUSES.has(transaction.status)) {
          transaction.nextReconcileAt = now();
          ensureReconcileState(profile, transaction, now());
        }
        result.transactionClassification = "reconcile-required";
      }
    } else if (
      previousBlock === "protocol-incompatible"
      && profile.blockState == null
      && transaction?.status === "protocol-incompatible"
    ) {
      if (transaction.reconcileMode === "known-not-applied") {
        result.transactionClassification = resumeKnownNotApplied(
          profile,
          transaction,
          "protocol-repaired",
        ).classification;
      } else {
        transaction.status = "confirming";
        transaction.reason = "protocol-restored-reconcile-required";
        transaction.reconcileMode = "network-unknown";
        transaction.nextReconcileAt = now();
        ensureReconcileState(profile, transaction, now());
      }
    }
    return result;
  }

  return { conflictAgainstCurrent, resumeKnownNotApplied, classifySuccess, acceptCommittedSnapshot };
}
