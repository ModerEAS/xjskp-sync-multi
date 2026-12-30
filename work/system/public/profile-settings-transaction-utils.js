// profile-settings 事务状态机的纯工具与常量（快照校验、事务 ID、默认账户档案；无状态）。
export const PROFILE_SETTINGS_CANONICAL_KEYS = Object.freeze([
  "autoReceiveWaterwheelBuckets",
  "skipWaterwheelVideoBuckets",
  "autoSubmitOrdinaryResidentOrdersForLevelUp",
  "autoSubmitCyclicStoryOrders",
  "cyclicStoryOnlyHighestExperienceOrder",
  "autoHandleCyclicNote",
  "autoCompleteCyclicNoteHighestRewardTask",
  "customerOrderFlowerCurrencyRewardReleaseMask",
  "experienceGuardThresholdPercent",
  // 等级布防模式（protect/follow）；顺序必须与服务端 DEFAULT_PROFILE_SETTINGS 一致。
  "experienceGuardMode",
  "flowerRackTargetArtId",
  "flowerRackAutoSelectTargetArt",
  // 持续业务拒绝熔断（默认关，仅本账号显式 true 才启用；旧全局 env 不再启用）。
  "businessRejectionBreakerEnabled",
  "materialShopMidnightRefreshEnabled",
  "materialShopRefreshWindowStart",
  "materialShopRefreshMaxCostYuanbao",
  "pearlHireItemReserveCount",
  "teamOrderTriggerProtectionEnabled",
  "teamOrderPaidRenewProtectionEnabled",
  "teamOrderGuardMultiplier",
  "residentOrderDailyTarget",
  // 看视频奖励 7 项（默认关闭）；顺序必须与服务端 DEFAULT_PROFILE_SETTINGS 一致。
  "claimShopGiftbagYuanbaoVideo",
  "claimShopGiftbagWaterVideo",
  "claimWaterwheelVideoReward",
  "claimPearlVideoReward",
  "claimDoubleGoldVideo",
  "claimWaterSupplementVideo",
  "claimGuildVideoReward",
  // 到达型等级奖励补领 2 项（默认开启）；顺序必须与服务端 DEFAULT_PROFILE_SETTINGS 一致。
  "claimLevelSysReward",
  "claimRoadGrowReward",
  // 邮件附件自动领取 2 项（默认开启）；顺序必须与服务端 DEFAULT_PROFILE_SETTINGS 一致
  // （服务端定义在 claimLevelUpShareReward 之前，本列表必须同序，否则 deepEqual 断言会红）。
  "claimMailRewards",
  "claimYzCallDailyRewards",
  "mailClaimRespectExperienceGuard",
  // 升级弹窗分享/看视频奖励（默认开启，绕过广告直发）：顺序与服务端一致。
  "claimLevelUpShareReward",
  // 首次制作花艺品分享/看视频奖励（默认开启，绕过广告直发）：顺序与服务端一致。
  "claimFlowerArtFirstShareReward",
  // 培育成功分享奖励（2026-12-21 实机验证后默认开启）：每花一次，顺序与服务端一致。
  "claimCultivationShareReward",
  // 三批「到达型奖励」新开关（已验证，等级奖励 2 项默认关、其余默认开）：顺序必须与服务端
  // DEFAULT_PROFILE_SETTINGS 末尾追加顺序逐字一致，否则 protocol 测试的 deepEqual 会红。
  "claimCollectionTierReward",
  "claimDailySignReward",
  "claimSignGradeReward",
  "claimTaskWeekReward",
  "claimRoadGrowBoxReward",
]);

const PROTOCOL_VERSION = 2;
const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TRANSACTION_ID_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;
const RECONCILE_DELAYS_MS = Object.freeze([5_000, 15_000, 60_000]);
const RECONCILE_TIMEOUT_MS = 10_000;
const MANUAL_RECONCILE_DEBOUNCE_MS = 30_000;
const MAX_AUTOMATIC_RECONCILE_ATTEMPTS = 4;
const MAX_CAS_REBASE_COUNT = 3;
const RECONCILABLE_STATUSES = new Set([
  "confirming",
  "blocked-runtime-degraded",
  "profile-committed-runtime-degraded",
]);
const REPAIRABLE_BLOCK_STATES = new Set([
  "blocked-canonical-collision",
  "blocked-settings-state-invalid",
]);
const BLOCK_STATES = new Set([
  ...REPAIRABLE_BLOCK_STATES,
  "blocked-runtime-degraded",
  "protocol-incompatible",
  "profile-missing",
]);

function clone(value) {
  if (value == null) return value;
  return globalThis.structuredClone(value);
}

function isPlainObject(value) {
  return value != null
    && typeof value === "object"
    && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function assertProfileId(profileId) {
  if (typeof profileId !== "string" || profileId.length === 0) {
    throw new TypeError("profileId must be a non-empty string");
  }
}

export function createDefaultTransactionId({
  cryptoProvider = globalThis.crypto,
  now = () => Date.now(),
  random = () => Math.random(),
} = {}) {
  const randomUUID = cryptoProvider?.randomUUID;
  if (typeof randomUUID === "function") return randomUUID.call(cryptoProvider);
  // Transaction IDs are correlation values, not credentials. Older embedded
  // Chromium runtimes can lack crypto.randomUUID(), so keep settings writes
  // available with time plus independent local entropy.
  const timePart = Math.max(0, Number(now()) || 0).toString(36);
  const randomPart = Math.abs(Number(random()) || 0).toString(36).slice(2).padEnd(12, "0");
  return `tx-${timePart}-${randomPart}`;
}

function normalizePatch(patch) {
  if (!isPlainObject(patch) || Object.keys(patch).length === 0) {
    throw new TypeError("profile settings patch must be a non-empty object");
  }
  const normalized = {};
  for (const [key, value] of Object.entries(patch)) {
    if (!PROFILE_SETTINGS_CANONICAL_KEYS.includes(key)) {
      throw new TypeError(`profile settings patch contains a non-canonical key: ${key}`);
    }
    normalized[key] = clone(value);
  }
  return normalized;
}

function validateSnapshot(input) {
  if (!isPlainObject(input) || input.settingsProtocolVersion !== PROTOCOL_VERSION) {
    return { ok: false, error: "settings protocol version is missing or incompatible" };
  }
  if (!isPlainObject(input.settings)) {
    return { ok: false, error: "settings snapshot is missing settings" };
  }
  if (!UUID_V4_PATTERN.test(input.settingsEpoch || "")) {
    return { ok: false, error: "settings snapshot has an invalid epoch" };
  }
  if (!Number.isSafeInteger(input.settingsRevision) || input.settingsRevision < 0) {
    return { ok: false, error: "settings snapshot has an invalid revision" };
  }
  if (!isPlainObject(input.settingsKeyRevisions)) {
    return { ok: false, error: "settings snapshot is missing key revisions" };
  }

  const settings = {};
  const settingsKeyRevisions = {};
  for (const key of PROFILE_SETTINGS_CANONICAL_KEYS) {
    if (!Object.hasOwn(input.settings, key)) {
      return { ok: false, error: `settings snapshot is missing canonical key: ${key}` };
    }
    const keyRevision = input.settingsKeyRevisions[key];
    if (!Number.isSafeInteger(keyRevision) || keyRevision < 0 || keyRevision > input.settingsRevision) {
      return { ok: false, error: `settings snapshot has an invalid key revision: ${key}` };
    }
    settings[key] = clone(input.settings[key]);
    settingsKeyRevisions[key] = keyRevision;
  }

  return {
    ok: true,
    snapshot: {
      settingsProtocolVersion: PROTOCOL_VERSION,
      settings,
      settingsEpoch: input.settingsEpoch,
      settingsRevision: input.settingsRevision,
      settingsKeyRevisions,
    },
  };
}

function snapshotsEqual(profile, snapshot) {
  for (const key of PROFILE_SETTINGS_CANONICAL_KEYS) {
    if (!Object.is(profile.confirmedSettings[key], snapshot.settings[key])) return false;
    if (profile.settingsKeyRevisions[key] !== snapshot.settingsKeyRevisions[key]) return false;
  }
  return true;
}

function desiredIsSatisfied(settings, patch) {
  return Object.entries(patch).every(([key, desired]) => Object.is(settings[key], desired));
}

function isInconsistentSnapshot(result) {
  return result.classification === "same-revision-mismatch"
    || result.classification === "key-revision-mismatch";
}

function createProfile(profileId) {
  return {
    profileId,
    confirmedSettings: null,
    settingsEpoch: null,
    settingsRevision: null,
    settingsKeyRevisions: null,
    authority: "unavailable",
    readState: "unavailable",
    blockState: null,
    blockReason: null,
    inflightTransaction: null,
    queuedTransactions: [],
    reconcileState: null,
    reconcileAttemptSequence: 0,
    localKeyRevisionOwners: new Map(),
  };
}

export { assertProfileId, clone, createProfile, desiredIsSatisfied, isInconsistentSnapshot, isPlainObject, normalizePatch, snapshotsEqual, validateSnapshot, BLOCK_STATES, MANUAL_RECONCILE_DEBOUNCE_MS, MAX_AUTOMATIC_RECONCILE_ATTEMPTS, MAX_CAS_REBASE_COUNT, PROTOCOL_VERSION, RECONCILABLE_STATUSES, RECONCILE_DELAYS_MS, RECONCILE_TIMEOUT_MS, REPAIRABLE_BLOCK_STATES, TRANSACTION_ID_PATTERN };
