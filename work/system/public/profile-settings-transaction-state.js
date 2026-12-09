import { createConflictSection } from "./profile-settings-transaction-conflict.js";
import { createProfileSection } from "./profile-settings-transaction-profile.js";
import { createQueueSection } from "./profile-settings-transaction-queue.js";
import { createResultSection } from "./profile-settings-transaction-result.js";
import { createDefaultTransactionId } from "./profile-settings-transaction-utils.js";

export { PROFILE_SETTINGS_CANONICAL_KEYS, createDefaultTransactionId } from "./profile-settings-transaction-utils.js";

export function createProfileSettingsTransactionState({
  createTransactionId = createDefaultTransactionId,
  now = () => Date.now(),
  settingsProtocolVersion,
} = {}) {
  if (typeof createTransactionId !== "function") {
    throw new TypeError("createTransactionId must be a function");
  }
  if (typeof now !== "function") throw new TypeError("now must be a function");

  const profiles = new Map();
  const transactions = new Map();

  const profileSection = createProfileSection({
    profiles,
    transactions,
    now,
    initialProtocolVersion: settingsProtocolVersion ?? null,
  });
  const queueSection = createQueueSection({
    profiles,
    transactions,
    now,
    createTransactionId,
    ...profileSection,
  });
  const conflictSection = createConflictSection({
    now,
    ...profileSection,
    ...queueSection,
  });
  const resultSection = createResultSection({
    now,
    ...profileSection,
    ...queueSection,
    ...conflictSection,
  });
  const {
    blockProfile,
    getEffectiveSettings,
    getProfileState,
    getTransaction,
    setProtocolVersion,
  } = profileSection;
  const {
    enqueue,
    markNetworkUnknown,
    settleReconcileAttempt,
    takeNextEffect,
  } = queueSection;
  const {
    applyMutationResult,
    applyReconcileResult,
    applyRefresh,
    resolve,
    seedConfirmed,
  } = resultSection;

  return Object.freeze({
    applyMutationResult,
    applyReconcileResult,
    applyRefresh,
    blockProfile,
    enqueue,
    getEffectiveSettings,
    getProfileState,
    getTransaction,
    markNetworkUnknown,
    resolve,
    seedConfirmed,
    setProtocolVersion,
    settleReconcileAttempt,
    takeNextEffect,
  });
}
