// profile-settings 事务状态机「事务队列」分区：排队、效果生成、对账计时与事务 ID 分配。
import {
  MAX_AUTOMATIC_RECONCILE_ATTEMPTS,
  MANUAL_RECONCILE_DEBOUNCE_MS,
  PROTOCOL_VERSION,
  RECONCILABLE_STATUSES,
  RECONCILE_DELAYS_MS,
  RECONCILE_TIMEOUT_MS,
  TRANSACTION_ID_PATTERN,
  clone,
  normalizePatch,
} from "./profile-settings-transaction-utils.js";

export function createQueueSection(deps) {
  const {
    profiles,
    transactions,
    now,
    createTransactionId,
    ensureProfile,
    getEffectiveSettingsInternal,
    finishTransaction,
    findCurrentTransaction,
    isRevisionCausallySafe,
    protocolVersionState,
  } = deps;

  const usedTransactionIds = new Set();
  let createdSequence = 0;

  function prepareQueuedTransaction(profile, transaction) {
    if (profile.settingsEpoch !== transaction.createdBaseEpoch) {
      finishTransaction(profile, transaction, "profile-recreated", "created-epoch-is-stale");
      return "finished";
    }

    const residual = {};
    for (const [key, desired] of Object.entries(transaction.patch)) {
      if (Object.is(profile.confirmedSettings[key], desired)) continue;
      if (!isRevisionCausallySafe(profile, transaction, key)) {
        transaction.status = "conflict";
        transaction.reason = "external-change";
        return "blocked";
      }
      residual[key] = desired;
    }

    if (Object.keys(residual).length === 0) {
      finishTransaction(profile, transaction, "satisfied", "already-satisfied");
      return "finished";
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
    transaction.reason = null;
    return "ready";
  }

  function makeMutationEffect(transaction) {
    return {
      type: "mutation",
      profileId: transaction.profileId,
      transactionId: transaction.transactionId,
      patch: clone(transaction.patch),
      settingsEpoch: transaction.expectedEpoch,
      settingsRevision: transaction.expectedRevision,
      ifMatch: `"${transaction.expectedEpoch}:${transaction.expectedRevision}"`,
      sendBaseValues: clone(transaction.sendBaseValues),
      sendBaseKeyRevisions: clone(transaction.sendBaseKeyRevisions),
      timeoutMs: null,
    };
  }

  function ensureReconcileState(profile, transaction, at) {
    if (profile.reconcileState?.transactionId !== transaction.transactionId) {
      profile.reconcileState = {
        transactionId: transaction.transactionId,
        active: false,
        activeAttempt: null,
        activeAttemptId: null,
        activeManual: false,
        lastManualStartedAt: transaction.lastManualReconcileStartedAt,
      };
    }
    if (transaction.nextReconcileAt == null && transaction.automaticReconcileAttemptCount === 0) {
      transaction.nextReconcileAt = at;
    }
    return profile.reconcileState;
  }

  function scheduleReconcileAfterSettle(transaction, settledAt) {
    const completed = transaction.automaticReconcileAttemptCount;
    transaction.nextReconcileAt = completed < MAX_AUTOMATIC_RECONCILE_ATTEMPTS
      ? settledAt + RECONCILE_DELAYS_MS[completed - 1]
      : null;
  }

  function takeReconcileEffect(profile, at, manual) {
    const transaction = profile.inflightTransaction;
    if (!transaction || transaction.isTerminal || !RECONCILABLE_STATUSES.has(transaction.status)) return null;
    if (profile.blockState && profile.blockState !== "blocked-runtime-degraded") return null;
    const reconcile = ensureReconcileState(profile, transaction, at);
    if (reconcile.active) return null;

    if (manual) {
      if (
        transaction.lastManualReconcileStartedAt != null
        && at - transaction.lastManualReconcileStartedAt < MANUAL_RECONCILE_DEBOUNCE_MS
      ) {
        return null;
      }
      reconcile.active = true;
      reconcile.activeManual = true;
      reconcile.activeAttempt = null;
      reconcile.activeAttemptId = ++profile.reconcileAttemptSequence;
      reconcile.lastManualStartedAt = at;
      transaction.lastManualReconcileStartedAt = at;
      return {
        type: "reconcile",
        profileId: profile.profileId,
        transactionId: transaction.transactionId,
        attempt: null,
        reconcileAttemptId: reconcile.activeAttemptId,
        manual: true,
        timeoutMs: RECONCILE_TIMEOUT_MS,
      };
    }

    if (
      transaction.automaticReconcileAttemptCount >= MAX_AUTOMATIC_RECONCILE_ATTEMPTS
      || transaction.nextReconcileAt == null
      || at < transaction.nextReconcileAt
    ) {
      return null;
    }
    transaction.automaticReconcileAttemptCount += 1;
    transaction.nextReconcileAt = null;
    reconcile.active = true;
    reconcile.activeManual = false;
    reconcile.activeAttempt = transaction.automaticReconcileAttemptCount;
    reconcile.activeAttemptId = ++profile.reconcileAttemptSequence;
    return {
      type: "reconcile",
      profileId: profile.profileId,
      transactionId: transaction.transactionId,
      attempt: transaction.automaticReconcileAttemptCount,
      reconcileAttemptId: reconcile.activeAttemptId,
      manual: false,
      timeoutMs: RECONCILE_TIMEOUT_MS,
    };
  }

  function generateNewTransactionId() {
    const transactionId = createTransactionId();
    if (typeof transactionId !== "string" || !TRANSACTION_ID_PATTERN.test(transactionId)) {
      throw new Error("transaction ID generator returned an invalid transaction ID");
    }
    if (usedTransactionIds.has(transactionId)) {
      throw new Error(`transaction ID has already been used: ${transactionId}`);
    }
    return transactionId;
  }

  function enqueueInternal(profileId, patch, preallocatedTransactionId = null) {
    const profile = ensureProfile(profileId);
    if (protocolVersionState.value !== PROTOCOL_VERSION) {
      throw new Error("protocol-incompatible: settings protocol version 2 has not been confirmed");
    }
    if (profile.blockState || profile.readState === "degraded") {
      throw new Error(`profile settings are blocked: ${profile.blockState || profile.readState}`);
    }
    if (!profile.confirmedSettings || profile.authority !== "authoritative") {
      throw new Error("an authoritative settings snapshot is required before mutation");
    }

    const normalizedPatch = normalizePatch(patch);
    const transactionId = preallocatedTransactionId ?? generateNewTransactionId();
    if (usedTransactionIds.has(transactionId)) {
      throw new Error(`transaction ID has already been used: ${transactionId}`);
    }
    usedTransactionIds.add(transactionId);

    const effective = getEffectiveSettingsInternal(profile);
    const predecessorTransactionIds = [profile.inflightTransaction, ...profile.queuedTransactions]
      .filter((candidate) => candidate && !candidate.isTerminal)
      .map((candidate) => candidate.transactionId);
    const transaction = {
      transactionId,
      profileId,
      originalPatch: clone(normalizedPatch),
      patch: clone(normalizedPatch),
      intentBaseValues: Object.fromEntries(
        Object.keys(normalizedPatch).map((key) => [key, clone(effective[key])]),
      ),
      intentBaseKeyRevisions: Object.fromEntries(
        Object.keys(normalizedPatch).map((key) => [key, profile.settingsKeyRevisions[key]]),
      ),
      predecessorTransactionIds,
      createdBaseEpoch: profile.settingsEpoch,
      createdBaseRevision: profile.settingsRevision,
      expectedEpoch: null,
      expectedRevision: null,
      sendBaseValues: null,
      sendBaseKeyRevisions: null,
      createdSequence: ++createdSequence,
      casRebaseCount: 0,
      networkUnknownReplayUsed: false,
      sessionTokenRetryUsed: false,
      automaticReconcileAttemptCount: 0,
      nextReconcileAt: null,
      lastManualReconcileStartedAt: null,
      status: "queued",
      reason: null,
      isTerminal: false,
      terminalResult: null,
      endedAt: null,
      committedRevision: null,
      committedKeyRevisions: null,
      reconcileMode: null,
      lastReconcileOutcome: null,
      statusBeforeBlock: null,
      reasonBeforeBlock: null,
    };
    transactions.set(transactionId, transaction);
    profile.queuedTransactions.push(transaction);
    return clone(transaction);
  }

  function enqueue(profileId, patch) {
    return enqueueInternal(profileId, patch);
  }

  function takeNextEffect(profileId, { at = now(), manualReconcile = false } = {}) {
    const profile = ensureProfile(profileId);
    const reconcile = takeReconcileEffect(profile, at, manualReconcile);
    if (reconcile) return reconcile;
    if (manualReconcile) return null;
    if (profile.blockState || profile.readState === "degraded") return null;

    while (!profile.inflightTransaction && profile.queuedTransactions.length > 0) {
      const transaction = profile.queuedTransactions.shift();
      profile.inflightTransaction = transaction;
      const prepared = prepareQueuedTransaction(profile, transaction);
      if (prepared === "blocked") return null;
      if (prepared === "finished") continue;
    }

    const transaction = profile.inflightTransaction;
    if (!transaction || transaction.status !== "ready") return null;
    transaction.status = "sending";
    transaction.reason = null;
    return makeMutationEffect(transaction);
  }

  function markNetworkUnknown(profileId, transactionId, { at = now(), reason } = {}) {
    const { profile, transaction } = findCurrentTransaction(profileId, transactionId);
    if (!transaction) return { applied: false, classification: "ignored" };
    transaction.status = "confirming";
    transaction.reason = reason
      || (transaction.networkUnknownReplayUsed ? "replay-result-unknown" : "network-unknown");
    transaction.reconcileMode = "network-unknown";
    if (transaction.automaticReconcileAttemptCount < MAX_AUTOMATIC_RECONCILE_ATTEMPTS) {
      transaction.nextReconcileAt = at;
    }
    ensureReconcileState(profile, transaction, at);
    return { applied: true, classification: transaction.reason };
  }

  function settleReconcileAttempt(profileId, transactionId, {
    at = now(),
    outcome = "failure",
    reconcileAttemptId,
  } = {}) {
    const { profile, transaction } = findCurrentTransaction(profileId, transactionId);
    if (!transaction || profile.reconcileState?.transactionId !== transactionId) {
      return { applied: false, classification: "ignored" };
    }
    const reconcile = profile.reconcileState;
    if (!reconcile.active || reconcile.activeAttemptId !== reconcileAttemptId) {
      return { applied: false, classification: "ignored" };
    }
    const wasManual = reconcile.activeManual;
    reconcile.active = false;
    reconcile.activeAttempt = null;
    reconcile.activeAttemptId = null;
    reconcile.activeManual = false;
    if (!wasManual) scheduleReconcileAfterSettle(transaction, at);
    return { applied: true, classification: outcome };
  }

  return { prepareQueuedTransaction, makeMutationEffect, ensureReconcileState, scheduleReconcileAfterSettle, takeReconcileEffect, generateNewTransactionId, enqueueInternal, enqueue, takeNextEffect, markNetworkUnknown, settleReconcileAttempt };
}
