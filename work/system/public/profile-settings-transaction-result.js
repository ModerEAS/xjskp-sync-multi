// profile-settings 事务状态机「结果落地」分区：mutation/reconcile 结果、刷新、种子提交与人工冲突裁决。
import {
  RECONCILABLE_STATUSES,
  clone,
  desiredIsSatisfied,
  isInconsistentSnapshot,
  isPlainObject,
  validateSnapshot,
} from "./profile-settings-transaction-utils.js";

export function createResultSection(deps) {
  const {
    now,
    ensureProfile,
    applySnapshot,
    markProtocolIncompatible,
    setBlock,
    terminateProfileTransactions,
    findCurrentTransaction,
    finishTransaction,
    resetReconcile,
    ensureReconcileState,
    scheduleReconcileAfterSettle,
    settleReconcileAttempt,
    recordLocalOwners,
    markNetworkUnknown,
    classifySuccess,
    conflictAgainstCurrent,
    resumeKnownNotApplied,
    acceptCommittedSnapshot,
    enqueueInternal,
    generateNewTransactionId,
  } = deps;

  function seedConfirmed(profileId, input) {
    const profile = ensureProfile(profileId);
    return acceptCommittedSnapshot(profile, input);
  }

  function applyRefresh(profileId, input) {
    const profile = ensureProfile(profileId);
    return acceptCommittedSnapshot(profile, input);
  }

  function applyMutationResult(event) {
    if (!isPlainObject(event)) return { applied: false, classification: "ignored" };
    const { profile, transaction } = findCurrentTransaction(event.profileId, event.transactionId);
    if (!transaction) return { applied: false, classification: "ignored" };

    if (event.type === "session-token-invalid") {
      if (transaction.sessionTokenRetryUsed) {
        finishTransaction(profile, transaction, "explicit-failed", "session-token-retry-exhausted", event.at);
        return { applied: true, classification: "explicit-failed" };
      }
      transaction.sessionTokenRetryUsed = true;
      transaction.status = "ready";
      transaction.reason = "session-token-retry";
      return { applied: true, classification: "session-token-retry" };
    }

    if (event.type === "explicit-failure") {
      if (event.snapshot) {
        const snapshotResult = applySnapshot(profile, event.snapshot);
        if (snapshotResult.classification === "profile-recreated") {
          return { applied: true, classification: "profile-recreated" };
        }
        if (snapshotResult.classification === "protocol-incompatible") {
          markProtocolIncompatible(profile, transaction, snapshotResult.error);
          return snapshotResult;
        }
      }
      finishTransaction(profile, transaction, "explicit-failed", event.reason || null, event.at);
      return { applied: true, classification: "explicit-failed" };
    }

    if (event.type === "profile-missing") {
      terminateProfileTransactions(profile, "profile-missing", "authoritative-404", event.at);
      setBlock(profile, "profile-missing");
      return { applied: true, classification: "profile-missing" };
    }

    if (event.type === "blocked-canonical-collision" || event.type === "blocked-settings-state-invalid") {
      transaction.reconcileMode = "known-not-applied";
      setBlock(profile, event.type, { transaction, reason: event.reason || event.type });
      return { applied: true, classification: event.type };
    }

    if (event.type === "protocol-incompatible") {
      markProtocolIncompatible(profile, transaction, event.reason);
      return { applied: true, classification: "protocol-incompatible" };
    }

    if (event.type === "runtime-degraded") {
      if (event.commitState === "unknown") {
        return markNetworkUnknown(event.profileId, event.transactionId, {
          at: event.at,
          reason: "network-unknown",
        });
      }
      if (event.commitState === "rolled-back") {
        if (!event.snapshot) {
          return markNetworkUnknown(event.profileId, event.transactionId, {
            at: event.at,
            reason: "network-unknown",
          });
        }
        const snapshotResult = applySnapshot(profile, event.snapshot);
        if (snapshotResult.classification === "profile-recreated") return snapshotResult;
        if (snapshotResult.classification === "protocol-incompatible") {
          markProtocolIncompatible(profile, transaction, snapshotResult.error);
          return snapshotResult;
        }
        if (isInconsistentSnapshot(snapshotResult)) {
          transaction.status = "confirming";
          transaction.reason = snapshotResult.classification;
          transaction.reconcileMode = "degraded-confirmation";
          transaction.nextReconcileAt = event.at ?? now();
          ensureReconcileState(profile, transaction, event.at ?? now());
          return { applied: true, classification: "degraded" };
        }
        finishTransaction(profile, transaction, "explicit-failed", "runtime-publish-rolled-back", event.at);
        return { applied: true, classification: "explicit-failed" };
      }

      let snapshotResult = null;
      if (event.snapshot) {
        snapshotResult = applySnapshot(profile, event.snapshot);
        if (snapshotResult.classification === "profile-recreated") return snapshotResult;
        if (snapshotResult.classification === "protocol-incompatible") {
          markProtocolIncompatible(profile, transaction, snapshotResult.error);
          return snapshotResult;
        }
      }
      if (event.commitState === "profile-committed-runtime-degraded") {
        if (!snapshotResult?.snapshot) {
          return markNetworkUnknown(event.profileId, event.transactionId, {
            at: event.at,
            reason: "network-unknown",
          });
        }
        if (isInconsistentSnapshot(snapshotResult)) {
          transaction.status = "confirming";
          transaction.reason = snapshotResult.classification;
          transaction.reconcileMode = "degraded-confirmation";
          profile.blockState = "blocked-runtime-degraded";
          profile.blockReason = "runtime-degraded";
          profile.readState = "blocked-runtime-degraded";
          profile.authority = profile.confirmedSettings ? "stale" : "unavailable";
          transaction.nextReconcileAt = event.at ?? now();
          ensureReconcileState(profile, transaction, event.at ?? now());
          return { applied: true, classification: "degraded" };
        }
        recordLocalOwners(profile, transaction, snapshotResult.snapshot, true);
        transaction.status = "profile-committed-runtime-degraded";
        transaction.reason = "runtime-degraded";
        transaction.committedRevision = snapshotResult.snapshot.settingsRevision;
        transaction.committedKeyRevisions = Object.fromEntries(
          Object.keys(transaction.originalPatch).map((key) => [
            key,
            snapshotResult.snapshot.settingsKeyRevisions[key],
          ]),
        );
        transaction.reconcileMode = "committed-degraded";
      } else {
        transaction.status = "blocked-runtime-degraded";
        transaction.reason = "runtime-degraded";
        transaction.reconcileMode = "known-not-applied";
      }
      profile.blockState = "blocked-runtime-degraded";
      profile.blockReason = "runtime-degraded";
      profile.readState = "blocked-runtime-degraded";
      profile.authority = profile.confirmedSettings ? "stale" : "unavailable";
      transaction.nextReconcileAt = event.at ?? now();
      ensureReconcileState(profile, transaction, event.at ?? now());
      return { applied: true, classification: transaction.status };
    }

    if (event.type !== "success" && event.type !== "conflict") {
      return { applied: false, classification: "ignored" };
    }
    const validated = validateSnapshot(event.snapshot);
    if (!validated.ok) {
      markProtocolIncompatible(profile, transaction, validated.error);
      return { applied: true, classification: "protocol-incompatible", error: validated.error };
    }
    const responseSnapshot = validated.snapshot;
    const snapshotResult = applySnapshot(profile, responseSnapshot);
    if (snapshotResult.classification === "profile-recreated") {
      return { applied: true, classification: "profile-recreated" };
    }
    if (event.type === "conflict") {
      if (isInconsistentSnapshot(snapshotResult)) {
        transaction.status = "confirming";
        transaction.reason = snapshotResult.classification;
        transaction.reconcileMode = "cas-conflict";
        transaction.nextReconcileAt = event.at ?? now();
        ensureReconcileState(profile, transaction, event.at ?? now());
        return { applied: true, classification: "degraded" };
      }
      return conflictAgainstCurrent(profile, transaction, {
        fromUnknown: transaction.networkUnknownReplayUsed,
      });
    }

    if (!isInconsistentSnapshot(snapshotResult)) {
      recordLocalOwners(profile, transaction, responseSnapshot, event.applied !== false);
    }
    if (
      event.commitState === "not-applied"
      && !isInconsistentSnapshot(snapshotResult)
      && desiredIsSatisfied(profile.confirmedSettings, transaction.originalPatch)
    ) {
      finishTransaction(profile, transaction, "satisfied", "server-no-op", event.at);
      return { applied: true, classification: "satisfied" };
    }
    return classifySuccess(profile, transaction, responseSnapshot, snapshotResult);
  }

  function applyReconcileResult(event) {
    if (!isPlainObject(event)) return { applied: false, classification: "ignored" };
    const { profile, transaction } = findCurrentTransaction(event.profileId, event.transactionId);
    if (!transaction || !RECONCILABLE_STATUSES.has(transaction.status)) {
      return { applied: false, classification: "ignored" };
    }
    const reconcile = profile.reconcileState;
    if (
      !reconcile?.active
      || reconcile.transactionId !== event.transactionId
      || reconcile.activeAttemptId !== event.reconcileAttemptId
    ) {
      return { applied: false, classification: "ignored" };
    }
    if (event.type === "failure" || event.type === "timeout") {
      return settleReconcileAttempt(event.profileId, event.transactionId, {
        at: event.at,
        outcome: event.type,
        reconcileAttemptId: event.reconcileAttemptId,
      });
    }
    if (![
      "success",
      "runtime-degraded",
      "profile-missing",
      "blocked-canonical-collision",
      "blocked-settings-state-invalid",
    ].includes(event.type)) {
      return { applied: false, classification: "ignored" };
    }

    const previousStatus = transaction.status;
    const previousReason = transaction.reason;
    const previousMode = transaction.reconcileMode;
    const confirmedRevisionBefore = profile.settingsRevision;
    const wasManual = reconcile.activeManual === true;
    reconcile.active = false;
    reconcile.activeAttempt = null;
    reconcile.activeAttemptId = null;
    reconcile.activeManual = false;

    if (event.type === "profile-missing") {
      terminateProfileTransactions(profile, "profile-missing", "authoritative-404", event.at);
      setBlock(profile, "profile-missing");
      return { applied: true, classification: "profile-missing" };
    }
    if (event.type === "blocked-canonical-collision" || event.type === "blocked-settings-state-invalid") {
      setBlock(profile, event.type, { transaction, reason: event.reason || event.type });
      return { applied: true, classification: event.type };
    }
    if (event.type === "runtime-degraded" && !event.snapshot) {
      profile.blockState = "blocked-runtime-degraded";
      profile.blockReason = "runtime-degraded";
      profile.readState = "blocked-runtime-degraded";
      profile.authority = profile.confirmedSettings ? "stale" : "unavailable";
      if (!wasManual) scheduleReconcileAfterSettle(transaction, event.at ?? now());
      return { applied: true, classification: "runtime-degraded" };
    }

    const snapshotResult = applySnapshot(profile, event.snapshot);
    if (snapshotResult.classification === "protocol-incompatible") {
      markProtocolIncompatible(profile, transaction, snapshotResult.error);
      return snapshotResult;
    }
    if (snapshotResult.classification === "profile-recreated") return snapshotResult;
    if (isInconsistentSnapshot(snapshotResult)) {
      transaction.status = "confirming";
      transaction.reason = snapshotResult.classification;
      if (event.type === "runtime-degraded" || profile.blockState === "blocked-runtime-degraded") {
        profile.blockState = "blocked-runtime-degraded";
        profile.blockReason = "runtime-degraded";
        profile.readState = "blocked-runtime-degraded";
        profile.authority = profile.confirmedSettings ? "stale" : "unavailable";
      }
      if (!wasManual) scheduleReconcileAfterSettle(transaction, event.at ?? now());
      return { applied: true, classification: "degraded" };
    }
    if (snapshotResult.snapshot.settingsRevision < confirmedRevisionBefore) {
      transaction.status = previousStatus;
      transaction.reason = previousReason;
      transaction.lastReconcileOutcome = "stale-snapshot";
      if (profile.blockState === "blocked-runtime-degraded") {
        profile.readState = "blocked-runtime-degraded";
        profile.authority = profile.confirmedSettings ? "stale" : "unavailable";
      }
      if (!wasManual) scheduleReconcileAfterSettle(transaction, event.at ?? now());
      return { applied: true, classification: "degraded" };
    }
    if (event.type === "runtime-degraded") {
      profile.blockState = "blocked-runtime-degraded";
      profile.blockReason = "runtime-degraded";
      profile.readState = "blocked-runtime-degraded";
      profile.authority = profile.confirmedSettings ? "stale" : "unavailable";
      if (!wasManual) scheduleReconcileAfterSettle(transaction, event.at ?? now());
      return { applied: true, classification: "runtime-degraded" };
    }

    if (previousMode === "committed-degraded") {
      if (snapshotResult.snapshot.settingsRevision < transaction.committedRevision) {
        transaction.reason = "reconcile-below-committed-revision";
        if (!wasManual) scheduleReconcileAfterSettle(transaction, event.at ?? now());
        return { applied: true, classification: "degraded" };
      }
      profile.blockState = null;
      profile.blockReason = null;
      profile.readState = "ready";
      profile.authority = "authoritative";
      if (desiredIsSatisfied(profile.confirmedSettings, transaction.originalPatch)) {
        finishTransaction(profile, transaction, "committed", "runtime-synced", event.at);
        return { applied: true, classification: "committed" };
      }
      const superseded = Object.entries(transaction.originalPatch).every(([key, desired]) => (
        Object.is(profile.confirmedSettings[key], desired)
        || profile.settingsKeyRevisions[key] > (transaction.committedKeyRevisions?.[key] ?? -1)
      ));
      if (superseded && profile.settingsRevision >= transaction.committedRevision) {
        finishTransaction(profile, transaction, "committed-superseded", "runtime-synced-target-superseded", event.at);
        return { applied: true, classification: "committed-superseded" };
      }
      transaction.status = "confirming";
      transaction.reason = "committed-degraded-unexplained";
      if (!wasManual) scheduleReconcileAfterSettle(transaction, event.at ?? now());
      return { applied: true, classification: "degraded" };
    }

    profile.blockState = null;
    profile.blockReason = null;
    profile.readState = "ready";
    profile.authority = "authoritative";
    if (previousMode === "cas-conflict") {
      return conflictAgainstCurrent(profile, transaction, { fromUnknown: false });
    }
    if (previousMode === "known-not-applied") {
      return resumeKnownNotApplied(profile, transaction, "runtime-repaired");
    }

    const unknownMode = previousMode === "network-unknown";
    if (!unknownMode) {
      if (desiredIsSatisfied(profile.confirmedSettings, transaction.originalPatch)) {
        finishTransaction(profile, transaction, "committed", "degraded-reconcile-target-satisfied", event.at);
        return { applied: true, classification: "committed" };
      }
      transaction.status = "confirming";
      transaction.reason = "degraded-reconcile-unresolved";
      if (!wasManual) scheduleReconcileAfterSettle(transaction, event.at ?? now());
      return { applied: true, classification: "degraded" };
    }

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
      finishTransaction(profile, transaction, "satisfied", "reconcile-target-satisfied", event.at);
      return { applied: true, classification: "satisfied" };
    }
    if (changed) {
      transaction.status = "conflict";
      transaction.reason = "external-change";
      resetReconcile(profile, transaction.transactionId);
      return { applied: true, classification: "conflict" };
    }
    if (!transaction.networkUnknownReplayUsed) {
      transaction.patch = residual;
      transaction.networkUnknownReplayUsed = true;
      transaction.expectedEpoch = profile.settingsEpoch;
      transaction.expectedRevision = profile.settingsRevision;
      transaction.sendBaseValues = Object.fromEntries(
        Object.keys(residual).map((key) => [key, clone(profile.confirmedSettings[key])]),
      );
      transaction.sendBaseKeyRevisions = Object.fromEntries(
        Object.keys(residual).map((key) => [key, profile.settingsKeyRevisions[key]]),
      );
      transaction.status = "ready";
      transaction.reason = "network-unknown-safe-replay";
      resetReconcile(profile, transaction.transactionId);
      return { applied: true, classification: "safe-replay" };
    }

    transaction.status = "confirming";
    transaction.reason = "replay-result-unknown";
    if (!wasManual) scheduleReconcileAfterSettle(transaction, event.at ?? now());
    return { applied: true, classification: "replay-result-unknown" };
  }

  function resolve(profileId, transactionId, decision, { businessConfirmed = false } = {}) {
    const { profile, transaction } = findCurrentTransaction(profileId, transactionId);
    if (!transaction) throw new Error("transaction is not current");
    const mayResolveConflict = transaction.status === "conflict";
    const mayReapplyUnknown = transaction.status === "confirming"
      && transaction.reason === "replay-result-unknown";
    if (!mayResolveConflict && !mayReapplyUnknown) {
      throw new Error("transaction is not awaiting a manual decision");
    }
    if (decision === "adopt-current") {
      if (!mayResolveConflict) throw new Error("adopt-current is not safe for a result-unknown transaction");
      finishTransaction(profile, transaction, "terminated", "adopt-current");
      return null;
    }
    if (decision === "reapply") {
      if (!businessConfirmed) throw new Error("business confirmation is required before reapply");
      const desiredPatch = clone(transaction.originalPatch);
      const transactionIdForReapply = generateNewTransactionId();
      finishTransaction(profile, transaction, "terminated", "reapply");
      return enqueueInternal(profileId, desiredPatch, transactionIdForReapply);
    }
    throw new TypeError(`unsupported conflict decision: ${decision}`);
  }

  return { seedConfirmed, applyRefresh, applyMutationResult, applyReconcileResult, resolve };
}
