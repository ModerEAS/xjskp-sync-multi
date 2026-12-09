// profile-settings 事务状态机「账户档位」分区：快照合入/切代、阻塞状态、协议版本与查询接口。
import {
  BLOCK_STATES,
  PROFILE_SETTINGS_CANONICAL_KEYS,
  PROTOCOL_VERSION,
  REPAIRABLE_BLOCK_STATES,
  assertProfileId,
  clone,
  createProfile,
  snapshotsEqual,
  validateSnapshot,
} from "./profile-settings-transaction-utils.js";

export function createProfileSection(deps) {
  const {
    profiles,
    transactions,
    now,
    initialProtocolVersion,
  } = deps;

  const protocolVersionState = { value: initialProtocolVersion };

  function ensureProfile(profileId) {
    assertProfileId(profileId);
    if (!profiles.has(profileId)) profiles.set(profileId, createProfile(profileId));
    return profiles.get(profileId);
  }

  function getEffectiveSettingsInternal(profile) {
    if (!profile.confirmedSettings) return null;
    const effective = { ...profile.confirmedSettings };
    if (profile.inflightTransaction && !profile.inflightTransaction.isTerminal) {
      Object.assign(effective, profile.inflightTransaction.patch);
    }
    for (const transaction of [...profile.queuedTransactions]
      .sort((left, right) => left.createdSequence - right.createdSequence)) {
      if (!transaction.isTerminal) Object.assign(effective, transaction.patch);
    }
    return effective;
  }

  function resetReconcile(profile, transactionId) {
    if (profile.reconcileState?.transactionId === transactionId) {
      profile.reconcileState = null;
    }
  }

  function finishTransaction(profile, transaction, status, reason = null, endedAt = now()) {
    if (!transaction || transaction.isTerminal) return transaction;
    transaction.status = status;
    transaction.reason = reason;
    transaction.isTerminal = true;
    transaction.terminalResult = status;
    transaction.endedAt = endedAt;
    if (profile.inflightTransaction?.transactionId === transaction.transactionId) {
      profile.inflightTransaction = null;
    }
    profile.queuedTransactions = profile.queuedTransactions.filter(
      (candidate) => candidate.transactionId !== transaction.transactionId,
    );
    resetReconcile(profile, transaction.transactionId);
    return transaction;
  }

  function terminateProfileTransactions(profile, status, reason = null, endedAt = now()) {
    const active = [profile.inflightTransaction, ...profile.queuedTransactions].filter(Boolean);
    for (const transaction of active) {
      finishTransaction(profile, transaction, status, reason, endedAt);
    }
  }

  function setBlock(profile, blockState, { transaction = null, reason = blockState } = {}) {
    if (!BLOCK_STATES.has(blockState)) throw new TypeError(`unsupported block state: ${blockState}`);
    profile.blockState = blockState;
    profile.blockReason = reason;
    profile.readState = blockState;
    profile.authority = profile.confirmedSettings ? "stale" : "unavailable";
    if (transaction && !transaction.isTerminal) {
      if (transaction.status !== blockState) {
        transaction.statusBeforeBlock = transaction.status;
        transaction.reasonBeforeBlock = transaction.reason;
      }
      transaction.status = blockState;
      transaction.reason = reason;
    }
  }

  function clearRepairableBlock(profile) {
    if (
      REPAIRABLE_BLOCK_STATES.has(profile.blockState)
      || (profile.blockState === "protocol-incompatible" && protocolVersionState.value === PROTOCOL_VERSION)
    ) {
      profile.blockState = null;
      profile.blockReason = null;
    }
    if (profile.blockState) {
      profile.readState = profile.blockState;
      profile.authority = profile.confirmedSettings ? "stale" : "unavailable";
      return;
    }
    profile.readState = "ready";
    profile.authority = "authoritative";
  }

  function switchEpoch(profile, nextSnapshot, reason = "authoritative-new-epoch") {
    terminateProfileTransactions(profile, "profile-recreated", reason);
    profile.confirmedSettings = { ...nextSnapshot.settings };
    profile.settingsEpoch = nextSnapshot.settingsEpoch;
    profile.settingsRevision = nextSnapshot.settingsRevision;
    profile.settingsKeyRevisions = { ...nextSnapshot.settingsKeyRevisions };
    profile.localKeyRevisionOwners.clear();
    profile.blockState = null;
    profile.blockReason = null;
    profile.readState = "ready";
    profile.authority = "authoritative";
  }

  function applySnapshot(profile, input, { canUnblock = false } = {}) {
    const validated = validateSnapshot(input);
    if (!validated.ok) {
      return { applied: false, classification: "protocol-incompatible", error: validated.error };
    }
    const nextSnapshot = validated.snapshot;
    if (!profile.confirmedSettings) {
      profile.confirmedSettings = { ...nextSnapshot.settings };
      profile.settingsEpoch = nextSnapshot.settingsEpoch;
      profile.settingsRevision = nextSnapshot.settingsRevision;
      profile.settingsKeyRevisions = { ...nextSnapshot.settingsKeyRevisions };
      profile.authority = "authoritative";
      profile.readState = "ready";
      if (canUnblock) clearRepairableBlock(profile);
      return { applied: true, classification: "initialized", snapshot: nextSnapshot };
    }

    if (nextSnapshot.settingsEpoch !== profile.settingsEpoch) {
      switchEpoch(profile, nextSnapshot);
      return { applied: true, classification: "profile-recreated", snapshot: nextSnapshot };
    }
    if (nextSnapshot.settingsRevision < profile.settingsRevision) {
      return { applied: false, classification: "older", snapshot: nextSnapshot };
    }
    if (nextSnapshot.settingsRevision === profile.settingsRevision) {
      if (!snapshotsEqual(profile, nextSnapshot)) {
        profile.readState = "degraded";
        return { applied: false, classification: "same-revision-mismatch", snapshot: nextSnapshot };
      }
      if (canUnblock) clearRepairableBlock(profile);
      return { applied: false, classification: "idempotent", snapshot: nextSnapshot };
    }

    for (const key of PROFILE_SETTINGS_CANONICAL_KEYS) {
      const previousKeyRevision = profile.settingsKeyRevisions[key];
      const nextKeyRevision = nextSnapshot.settingsKeyRevisions[key];
      if (
        nextKeyRevision < previousKeyRevision
        || (!Object.is(profile.confirmedSettings[key], nextSnapshot.settings[key])
          && nextKeyRevision <= previousKeyRevision)
      ) {
        profile.readState = "degraded";
        return { applied: false, classification: "key-revision-mismatch", snapshot: nextSnapshot };
      }
    }

    profile.confirmedSettings = { ...nextSnapshot.settings };
    profile.settingsRevision = nextSnapshot.settingsRevision;
    profile.settingsKeyRevisions = { ...nextSnapshot.settingsKeyRevisions };
    profile.authority = "authoritative";
    profile.readState = "ready";
    if (canUnblock) clearRepairableBlock(profile);
    return { applied: true, classification: "advanced", snapshot: nextSnapshot };
  }

  function recordLocalOwners(profile, transaction, responseSnapshot, applied) {
    if (!applied || responseSnapshot.settingsEpoch !== transaction.expectedEpoch) return;
    for (const [key, desired] of Object.entries(transaction.patch)) {
      const responseKeyRevision = responseSnapshot.settingsKeyRevisions[key];
      const sendKeyRevision = transaction.sendBaseKeyRevisions?.[key];
      if (
        Object.is(responseSnapshot.settings[key], desired)
        && Number.isSafeInteger(sendKeyRevision)
        && responseKeyRevision > sendKeyRevision
      ) {
        if (!profile.localKeyRevisionOwners.has(key)) {
          profile.localKeyRevisionOwners.set(key, new Map());
        }
        profile.localKeyRevisionOwners.get(key).set(responseKeyRevision, transaction.transactionId);
      }
    }
  }

  function isRevisionCausallySafe(profile, transaction, key) {
    const currentRevision = profile.settingsKeyRevisions[key];
    if (currentRevision === transaction.intentBaseKeyRevisions[key]) return true;
    const owner = profile.localKeyRevisionOwners.get(key)?.get(currentRevision);
    return Boolean(owner && transaction.predecessorTransactionIds.includes(owner));
  }

  function findCurrentTransaction(profileId, transactionId) {
    const profile = profiles.get(profileId);
    if (!profile) return { profile: null, transaction: null };
    const transaction = profile.inflightTransaction;
    if (
      !transaction
      || transaction.transactionId !== transactionId
      || transaction.profileId !== profileId
      || transaction.isTerminal
    ) {
      return { profile, transaction: null };
    }
    return { profile, transaction };
  }

  function markProtocolIncompatible(profile, transaction, error) {
    setBlock(profile, "protocol-incompatible", {
      transaction,
      reason: error || "protocol-incompatible",
    });
  }

  function blockProfile(profileId, blockState) {
    const profile = ensureProfile(profileId);
    if (blockState === "profile-missing") {
      terminateProfileTransactions(profile, "profile-missing", "authoritative-404");
      setBlock(profile, "profile-missing");
      return { applied: true, classification: "profile-missing" };
    }
    if (profile.inflightTransaction?.status === "sending") {
      profile.inflightTransaction.reconcileMode = "network-unknown";
    } else if (profile.inflightTransaction?.status === "ready") {
      profile.inflightTransaction.reconcileMode = "known-not-applied";
    }
    setBlock(profile, blockState, { transaction: profile.inflightTransaction });
    return { applied: true, classification: blockState };
  }

  function setProtocolVersion(version) {
    protocolVersionState.value = version;
    if (version !== PROTOCOL_VERSION) {
      for (const profile of profiles.values()) {
        setBlock(profile, "protocol-incompatible", { transaction: profile.inflightTransaction });
      }
      return false;
    }
    for (const profile of profiles.values()) {
      if (
        profile.blockState === "protocol-incompatible"
        && profile.blockReason === "session-protocol-not-confirmed"
        && !profile.inflightTransaction
      ) {
        profile.blockState = null;
        profile.blockReason = null;
        profile.readState = profile.confirmedSettings ? "ready" : "unavailable";
        profile.authority = profile.confirmedSettings ? "authoritative" : "unavailable";
      }
    }
    return true;
  }

  function getProfileState(profileId) {
    const profile = ensureProfile(profileId);
    return {
      profileId: profile.profileId,
      confirmedSettings: clone(profile.confirmedSettings),
      settingsEpoch: profile.settingsEpoch,
      settingsRevision: profile.settingsRevision,
      settingsKeyRevisions: clone(profile.settingsKeyRevisions),
      authority: profile.authority,
      readState: profile.readState,
      blockState: profile.blockState,
      inflightTransaction: clone(profile.inflightTransaction),
      queuedTransactions: clone(profile.queuedTransactions),
      reconcileState: clone(profile.reconcileState),
      busy: Boolean(profile.inflightTransaction || profile.queuedTransactions.length > 0),
    };
  }

  function getEffectiveSettings(profileId) {
    return clone(getEffectiveSettingsInternal(ensureProfile(profileId)));
  }

  function getTransaction(transactionId) {
    return clone(transactions.get(transactionId) || null);
  }

  return { ensureProfile, getEffectiveSettingsInternal, resetReconcile, finishTransaction, terminateProfileTransactions, setBlock, clearRepairableBlock, switchEpoch, applySnapshot, recordLocalOwners, isRevisionCausallySafe, findCurrentTransaction, markProtocolIncompatible, blockProfile, setProtocolVersion, getProfileState, getEffectiveSettings, getTransaction, protocolVersionState };
}
