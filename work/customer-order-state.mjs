// work/customer-order-state.mjs — 顾客订单状态/纯函数层：时间上下文、队列快照、NPC 方案、艺术权威、生成结果（自 inspect-garden-dryrun.mjs 逐字搬出）
// 纯搬迁：函数体与文案一字未改，只补 import。

import fs from "node:fs";
import { isExperienceActionBlockedError, isExperienceGuardError, isSessionExpiredError, isUserStoppedError, isWsRequestTimeoutError } from "./automation-errors.mjs";
import { parseTimeMs } from "./automation-order-authority.mjs";
import { remainingMs } from "./automation-session-ws.mjs";
import { DEFAULT_PROFILE_SETTINGS } from "./automation-settings-defaults.mjs";
import { isCustomerOrderGenerationDuringWaitEnabled } from "./automation-settings-readers.mjs";
import {
  getAccountCustomerOrderFlowerCurrencyHistory,
  loadCustomerOrderFlowerCurrencyHistory,
  resolveCustomerOrderFlowerCurrencyHistoryPath,
} from "./customer-order-flower-currency-history.mjs";
import {
  getCustomerOrderFlowerCurrencyRewardReleaseRewards,
  normalizeCustomerOrderFlowerCurrencyRewardReleaseMask,
} from "./customer-order-reward.mjs";
import { CUSTOMER_ORDER_GENERATION_DELAY_MS } from "./customer-order-scheduler-helpers.mjs";
import { toFiniteNumber } from "./cyclic-story-config.mjs";
import { unknown } from "./experience-settlement-common.mjs";
import { currentMainTaskId } from "./experience-settlement-estimators-task.mjs";
import { resolveResourceActionTime } from "./garden-action-time.mjs";
import { hasOwn } from "./garden-state-shared.mjs";
import { readOwnItemValue } from "./garden-waterdrop-authority.mjs";
import { loadOrderCustomerNpcConfig } from "./order-config.mjs";
import { formatDuration } from "./status-format.mjs";
import { getTimeAuthoritySnapshot } from "./time-authority.mjs";

export function normalizeExplicitCustomerOrderFlowerCurrencyRewardReleaseMask(value) {
  const normalized = normalizeCustomerOrderFlowerCurrencyRewardReleaseMask(value, null);
  return normalized == null ? 0 : normalized;
}

export function getCustomerOrderFlowerCurrencyRewardReleaseSetting() {
  const settingsPath = process.env.PROFILE_SETTINGS_PATH;
  const fallbackMask = DEFAULT_PROFILE_SETTINGS.customerOrderFlowerCurrencyRewardReleaseMask;
  if (!settingsPath) {
    return {
      mask: fallbackMask,
      rewards: getCustomerOrderFlowerCurrencyRewardReleaseRewards(fallbackMask),
      source: "profile-default",
      reason: null,
    };
  }
  try {
    const raw = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return {
        mask: 0,
        rewards: [],
        source: "profile-setting",
        reason: "invalid-profile-setting-fail-closed",
      };
    }
    if (!Object.hasOwn(raw, "customerOrderFlowerCurrencyRewardReleaseMask")) {
      return {
        mask: fallbackMask,
        rewards: getCustomerOrderFlowerCurrencyRewardReleaseRewards(fallbackMask),
        source: "profile-setting",
        reason: null,
      };
    }
    const rawMask = raw?.customerOrderFlowerCurrencyRewardReleaseMask;
    const mask = normalizeCustomerOrderFlowerCurrencyRewardReleaseMask(rawMask, null);
    if (mask == null) {
      return {
        mask: 0,
        rewards: [],
        source: "profile-setting",
        reason: "invalid-profile-setting-fail-closed",
      };
    }
    return {
      mask,
      rewards: getCustomerOrderFlowerCurrencyRewardReleaseRewards(mask),
      source: "profile-setting",
      reason: null,
    };
  } catch {
    return {
      mask: 0,
      rewards: [],
      source: "profile-setting",
      reason: "profile-setting-read-failed-fail-closed",
    };
  }
}

export function customerOrderActionStepLocalDeltas(action, actionStep, order = {}) {
  if (actionStep?.type === "makeFlowerArt") {
    const num = Number(actionStep.args?.num || 0);
    if (!num) return [];
    return (actionStep.args?.flowersIds || []).map((itemId) => ({ itemId, delta: -num }));
  }

  if (actionStep?.type === "finishCustomerOrder") {
    const itemId = action?.artId || order?.artId;
    const num = Number(order?.needArt || action?.needArt || 0);
    if (!itemId || !num) return [];
    return [{ itemId, delta: -num }];
  }

  return [];
}

export function customerOrderAuthorityObservation(map, itemId, kind, sourcePath, source = null) {
  const value = readOwnItemValue(map, itemId);
  if (value == null) return null;
  return {
    kind,
    value,
    source,
    sourcePath,
  };
}

export function readCustomerOrderArtAuthorityEvidence(value, itemId, source) {
  if (!value || typeof value !== "object") return [];
  const usrTot = value.$usrTot || {};
  const data = usrTot.data || {};
  const usr = usrTot.usr || {};
  const absoluteCandidates = [
    { map: data.bag, path: "$usrTot.data.bag" },
    { map: data.itemMap, path: "$usrTot.data.itemMap" },
    { map: usr.bag, path: "$usrTot.usr.bag" },
    { map: usr.itemMap, path: "$usrTot.usr.itemMap" },
    { map: usrTot.bag, path: "$usrTot.bag" },
    { map: usrTot.itemMap, path: "$usrTot.itemMap" },
    { map: usrTot.oi?.bd, path: "$usrTot.oi.bd" },
    { map: value.bag, path: "bag" },
    { map: value.itemMap, path: "itemMap" },
    { map: value.oi?.bd, path: "oi.bd" },
  ];
  for (const candidate of absoluteCandidates) {
    const observation = customerOrderAuthorityObservation(
      candidate.map,
      itemId,
      "absolute",
      `${source}.${candidate.path}[${itemId}]`,
      source,
    );
    if (observation) return [observation];
  }

  const oiContainers = [];
  if (usrTot.oi && typeof usrTot.oi === "object") oiContainers.push({ value: usrTot.oi, path: "$usrTot.oi" });
  if (value.oi && value.oi !== usrTot.oi && typeof value.oi === "object") oiContainers.push({ value: value.oi, path: "oi" });
  for (const container of oiContainers) {
    const observations = [];
    for (const [key, map] of [["bi", container.value.bi], ["bo", container.value.bo]]) {
      const observation = customerOrderAuthorityObservation(
        map,
        itemId,
        "delta",
        `${source}.${container.path}.${key}[${itemId}]`,
        source,
      );
      if (observation) observations.push(observation);
    }
    if (observations.length) return observations;
  }

  const itemAddChgContainers = [];
  if (usrTot.itemAddChg && typeof usrTot.itemAddChg === "object") {
    itemAddChgContainers.push({ value: usrTot.itemAddChg, path: "$usrTot.itemAddChg" });
  }
  if (value.itemAddChg && value.itemAddChg !== usrTot.itemAddChg && typeof value.itemAddChg === "object") {
    itemAddChgContainers.push({ value: value.itemAddChg, path: "itemAddChg" });
  }
  for (const container of itemAddChgContainers) {
    const direct = customerOrderAuthorityObservation(
      container.value.itemMap || container.value.items,
      itemId,
      "delta",
      `${source}.${container.path}.itemMap[${itemId}]`,
      source,
    );
    if (direct) return [direct];
    const recordObservations = [];
    for (const [index, record] of (container.value.itemAddRcdList || []).entries()) {
      const observation = customerOrderAuthorityObservation(
        record?.itemMap || record?.items,
        itemId,
        "delta",
        `${source}.${container.path}.itemAddRcdList[${index}].itemMap[${itemId}]`,
        source,
      );
      if (observation) recordObservations.push(observation);
    }
    if (recordObservations.length) return recordObservations;
  }

  return [];
}

export function resolveCustomerOrderArtAuthority({ payloads = [], itemId, baselineCount, expectedCount }) {
  const observations = [];
  for (const payload of payloads) {
    observations.push(...readCustomerOrderArtAuthorityEvidence(
      payload?.value,
      itemId,
      payload?.source || "customer-order-authority-payload",
    ));
  }
  const baseline = toFiniteNumber(baselineCount, null);
  const expected = toFiniteNumber(expectedCount, null);
  const absoluteCounts = observations
    .filter((observation) => observation.kind === "absolute")
    .map((observation) => observation.value);
  const deltaObservations = observations.filter((observation) => observation.kind === "delta");
  const candidateCounts = [...absoluteCounts];
  if (baseline != null && deltaObservations.length) {
    candidateCounts.push(
      baseline + deltaObservations.reduce((sum, observation) => sum + observation.value, 0),
    );
  }
  const highestCandidate = candidateCounts.length ? Math.max(...candidateCounts) : null;
  const confirmedArtCount = highestCandidate == null || expected == null || expected <= 0
    ? highestCandidate
    : Math.min(highestCandidate, expected);
  const confirmed = expected != null
    && expected > 0
    && candidateCounts.some((count) => count >= expected);
  return {
    confirmed,
    confirmedArtCount,
    confirmationKnown: observations.length > 0,
    authorityEvidence: observations,
    syncSource: observations.length
      ? [...new Set(observations.map((observation) => observation.source).filter(Boolean))]
      : [],
    failureCategory: expected == null || expected <= 0
      ? "expected-art-count-unknown"
      : confirmed
        ? null
        : "authoritative-confirmation-missing",
  };
}

export function updateCustomerOrderEntry(sync, npcId, updater) {
  const out = { ...sync };
  const npcKey = String(npcId);

  if (out.orderCustomerTot?.orderCustomer?.orderMap) {
    const orderCustomerTot = { ...out.orderCustomerTot };
    const orderCustomer = { ...orderCustomerTot.orderCustomer };
    const orderMap = { ...orderCustomer.orderMap };
    const current = orderMap[npcKey] || orderMap[npcId];
    if (current && typeof current === "object") {
      orderMap[npcKey] = updater(current);
      orderCustomer.orderMap = orderMap;
      orderCustomerTot.orderCustomer = orderCustomer;
      out.orderCustomerTot = orderCustomerTot;
    }
  }

  if (out.orderCustomer?.orderMap) {
    const orderCustomer = { ...out.orderCustomer };
    const orderMap = { ...orderCustomer.orderMap };
    const current = orderMap[npcKey] || orderMap[npcId];
    if (current && typeof current === "object") {
      orderMap[npcKey] = updater(current);
      orderCustomer.orderMap = orderMap;
      out.orderCustomer = orderCustomer;
    }
  }

  return out;
}

export function markCustomerOrderPendingArtSync(sync, npcId, pendingArtSync) {
  return updateCustomerOrderEntry(sync, npcId, (entry) => ({
    ...entry,
    automationPendingArtSync: pendingArtSync,
  }));
}

export function getCustomerOrderGenerationDuringWaitDueInMs(syncValue, nowMs, lastAttemptAtMs = 0, retryIntervalMs = 30_000) {
  if (!isCustomerOrderGenerationDuringWaitEnabled()) return Infinity;
  const nextGenTimeMs = getCustomerOrderNextGenTimeMs(syncValue);
  if (!nextGenTimeMs) return Infinity;
  const nextAllowedAttemptAtMs = lastAttemptAtMs ? lastAttemptAtMs + retryIntervalMs : 0;
  return Math.max(0, nextGenTimeMs + 1001 - nowMs, nextAllowedAttemptAtMs - nowMs);
}

export function shouldGenerateCustomerOrdersDuringWait(syncValue, nowMs, lastAttemptAtMs = 0, retryIntervalMs = 30_000) {
  return getCustomerOrderGenerationDuringWaitDueInMs(syncValue, nowMs, lastAttemptAtMs, retryIntervalMs) <= 0;
}

export function getTeamOrderUserId(syncValue) {
  return String(
    syncValue?.$usrTot?.data?.id
      ?? syncValue?.$usrTot?.usr?.id
      ?? syncValue?.usrTot?.data?.id
      ?? syncValue?.usrTot?.usr?.id
      ?? "unknown",
  );
}

export function getCustomerOrderAccountId(syncValue, options = {}) {
  const explicitId = options.customerOrderAccountId || options.profileId || process.env.PROFILE_ID;
  if (explicitId != null && String(explicitId).trim()) return String(explicitId).trim();
  const syncId = getTeamOrderUserId(syncValue);
  return syncId && syncId !== "unknown" ? syncId : null;
}

export function loadCustomerOrderFlowerCurrencyHistoryContext(syncValue, options = {}) {
  const historyPath = resolveCustomerOrderFlowerCurrencyHistoryPath({
    historyPath: options.customerOrderFlowerCurrencyHistoryPath
      || process.env.CUSTOMER_ORDER_FLOWER_CURRENCY_HISTORY_PATH,
    statusDir: options.statusDir || process.env.STATUS_DOC_DIR || "outputs",
  });
  const history = loadCustomerOrderFlowerCurrencyHistory(historyPath);
  return getAccountCustomerOrderFlowerCurrencyHistory(
    history,
    getCustomerOrderAccountId(syncValue, options),
  );
}

export function parseNumberList(value) {
  if (!value) return [];
  return String(value)
    .split(/[,\s]+/)
    .map((item) => Number(item.trim()))
    .filter((item) => Number.isFinite(item));
}

export function compactCustomerNpcIdList(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value
    .map((item) => Number(item))
    .filter((item) => Number.isSafeInteger(item) && item > 0))];
}

export function readPath(root, path) {
  let current = root;
  for (const segment of path) {
    if (!current || typeof current !== "object" || !Object.hasOwn(current, segment)) return null;
    current = current[segment];
  }
  return current;
}

export function getOrderCustomerState(syncValue) {
  return syncValue?.orderCustomerTot?.orderCustomer || syncValue?.orderCustomer || {};
}

export function getExistingCustomerNpcIdSet(syncValue) {
  const orderMap = getOrderCustomerState(syncValue).orderMap || {};
  const out = new Set();
  for (const [npcId, order] of Object.entries(orderMap)) {
    if (!order || typeof order !== "object" || !Object.keys(order).length) continue;
    const id = Number(npcId);
    if (Number.isSafeInteger(id) && id > 0) out.add(id);
  }
  return out;
}

export function getCustomerOrderRequestClockFn(options = {}) {
  return typeof options.customerOrderRequestStartNowFn === "function"
    ? options.customerOrderRequestStartNowFn
    : Date.now;
}

export function getCustomerOrderRequestStartAtMs(options = {}) {
  const value = getCustomerOrderRequestClockFn(options)();
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function getCustomerOrderQueueSnapshot(customerStatus = {}, actions = [], options = {}) {
  const orders = Array.isArray(customerStatus?.orders) ? customerStatus.orders : [];
  const selection = customerStatus?.flowerCurrencySelection || null;
  const normalizeIds = (values) => [...new Set((Array.isArray(values) ? values : [])
    .map((value) => Number(value))
    .filter((value) => Number.isSafeInteger(value) && value > 0))]
    .sort((a, b) => a - b);
  const pendingNpcIds = normalizeIds(orders.map((order) => order?.npcId));
  const eligibleNpcIds = normalizeIds(
    selection?.eligibleNpcIds?.length
      ? selection.eligibleNpcIds
      : selection?.selectedNpcId == null ? [] : [selection.selectedNpcId],
  );
  const actionNpcIds = normalizeIds((actions || []).map((action) => action?.npcId));
  const processingNpcIds = normalizeIds(options.processingNpcIds);
  return {
    pendingCount: pendingNpcIds.length,
    pendingNpcIds,
    eligibleCount: eligibleNpcIds.length,
    eligibleNpcIds,
    actionCount: actionNpcIds.length,
    actionNpcIds,
    processingCount: processingNpcIds.length,
    processingNpcIds,
    selectionStatus: selection?.status || null,
    selectionReason: selection?.reason || null,
    queueStateKnown: Array.isArray(customerStatus?.orders)
      && Boolean(selection),
    queueSource: "order-state.customerStatus",
  };
}

export function getCurrentMainTaskId(syncValue) {
  const paths = [
    ["taskTot", "main", "curTaskId"],
    ["taskTot", "task", "curTaskId"],
    ["taskTot", "mainTask", "curTaskId"],
    ["taskTot", "taskCtrl_main", "curTaskId"],
    ["$taskTot", "main", "curTaskId"],
    ["$taskTot", "task", "curTaskId"],
    ["$taskTot", "mainTask", "curTaskId"],
    ["$taskTot", "taskCtrl_main", "curTaskId"],
    ["taskCtrl_main", "curTaskId"],
    ["mainTaskTot", "main", "curTaskId"],
    ["mainTaskTot", "mainTask", "curTaskId"],
    ["mainTaskTot", "task", "curTaskId"],
    ["$mainTaskTot", "main", "curTaskId"],
    ["$mainTaskTot", "mainTask", "curTaskId"],
    ["$mainTaskTot", "task", "curTaskId"],
    ["$usrTot", "data", "curTaskId"],
    ["usrTot", "data", "curTaskId"],
    ["$usrTot", "mainTaskId"],
    ["usrTot", "mainTaskId"],
  ];

  for (const path of paths) {
    const value = toFiniteNumber(readPath(syncValue, path), null);
    if (Number.isSafeInteger(value) && value >= 0) return { value, sourcePath: path.join(".") };
  }

  return { value: null, sourcePath: null };
}

export function getCustomerOrderNextGenTimeMs(syncValue) {
  const orderCustomer = getOrderCustomerState(syncValue);
  const fields = ["nextGenTime", "nextGenAt", "nextTime", "genTime"];
  for (const field of fields) {
    if (!Object.hasOwn(orderCustomer || {}, field)) continue;
    const candidate = orderCustomer[field];
    if (candidate == null || candidate === "") continue;
    const ms = parseTimeMs(candidate);
    return ms > 0 && Number.isFinite(ms) ? ms : Number.NaN;
  }
  return null;
}

export function getCustomerOrderTimeContext(syncValue, options = {}) {
  const explicitActionTime = options.customerOrderActionTime || options.actionTime || null;
  const actionTime = resolveResourceActionTime(syncValue, {
    ...options,
    actionTime: explicitActionTime,
  });
  const timeAuthority = options.timeAuthority
    || actionTime.timeAuthority
    || syncValue?.$timeAuthority
    || null;
  const localNowMs = Object.hasOwn(actionTime, "localNowMs")
    ? actionTime.localNowMs
    : actionTime.nowMs;
  const authoritySnapshot = getTimeAuthoritySnapshot(timeAuthority, {
    nowMs: localNowMs,
  });
  if (
    explicitActionTime
    && typeof explicitActionTime === "object"
    && Object.hasOwn(explicitActionTime, "nowMs")
  ) {
    const explicitTimeTrusted = Object.hasOwn(explicitActionTime, "timeTrusted")
      ? explicitActionTime.timeTrusted === true
      : (
        typeof explicitActionTime.clockSource === "string"
        && explicitActionTime.clockSource !== "local-fallback"
      );
    return {
      ...actionTime,
      localNowMs,
      nowMs: actionTime.nowMs,
      timeTrusted: explicitTimeTrusted,
      timeValid: Number.isFinite(actionTime.nowMs),
      clockSource: actionTime.clockSource
        || (explicitTimeTrusted ? authoritySnapshot.clockSource : "local-fallback"),
      timeAuthority,
      timeAuthorityReason: explicitTimeTrusted
        ? null
        : actionTime.timeAuthorityReason || authoritySnapshot.rejectionReason || "no-sample",
    };
  }
  const legacyTrusted = !Object.hasOwn(timeAuthority || {}, "lastAcceptedSample")
    && timeAuthority?.trusted === true
    && Number.isFinite(timeAuthority.correctedNowMs)
    && Number.isFinite(localNowMs);
  const timeTrusted = Boolean(
    (authoritySnapshot.trusted && Number.isFinite(authoritySnapshot.correctedNowMs))
      || legacyTrusted,
  );
  const nowMs = timeTrusted
    ? (legacyTrusted ? timeAuthority.correctedNowMs : authoritySnapshot.correctedNowMs)
    : localNowMs;
  return {
    ...actionTime,
    localNowMs,
    nowMs,
    timeTrusted,
    timeValid: Number.isFinite(nowMs),
    clockSource: timeTrusted
      ? (legacyTrusted ? "server-heartbeat-corrected" : authoritySnapshot.clockSource)
      : "local-fallback",
    timeAuthority,
    timeAuthorityReason: timeTrusted ? null : authoritySnapshot.rejectionReason || "no-sample",
  };
}

export function getCustomerOrderGenerationStatus(syncValue, options = {}) {
  const actionTime = getCustomerOrderTimeContext(syncValue, options);
  const nextGenTimeMs = getCustomerOrderNextGenTimeMs(syncValue);
  const validNextGenTimeMs = Number.isFinite(nextGenTimeMs) && nextGenTimeMs > 0;
  const cooldownEndMs = validNextGenTimeMs
    ? nextGenTimeMs + CUSTOMER_ORDER_GENERATION_DELAY_MS
    : 0;
  const cooldownActive = Boolean(
    validNextGenTimeMs
    && Number.isFinite(actionTime.nowMs)
    && actionTime.nowMs <= cooldownEndMs,
  );
  const remainingMs = cooldownActive
    ? Math.max(0, cooldownEndMs - actionTime.nowMs)
    : 0;
  return {
    localNowMs: actionTime.localNowMs,
    nowMs: actionTime.nowMs,
    nextGenTimeMs: validNextGenTimeMs ? nextGenTimeMs : null,
    nextGenTime: validNextGenTimeMs ? new Date(nextGenTimeMs).toISOString() : null,
    nextGenTimeInvalid: Number.isNaN(nextGenTimeMs),
    cooldownEndMs: cooldownEndMs || null,
    cooldownActive,
    remainingMs,
    remainingText: formatDuration(remainingMs),
    timeTrusted: actionTime.timeTrusted,
    timeAuthorityReason: actionTime.timeAuthorityReason,
    clockSource: actionTime.clockSource,
  };
}

export function getCustomerOrderVerifiedGuestNpcState(options = {}) {
  const unavailable = {
    guestNpcIds: [],
    guestNpcIdSource: "unavailable/local-visitor-state-unavailable",
    guestNpcStateKnown: false,
  };
  const adapter = options?.customerOrderVerifiedGuestNpcState;
  if (adapter == null) return unavailable;
  if (
    typeof adapter !== "object"
    || adapter.verified !== true
    || typeof adapter.provenance !== "string"
    || !adapter.provenance.trim()
    || !Array.isArray(adapter.guestNpcIds)
  ) {
    return {
      ...unavailable,
      guestNpcIdSource: "customerOrderVerifiedGuestNpcState:invalid",
    };
  }
  const normalizedIds = adapter.guestNpcIds.map((npcId) => Number(npcId));
  if (normalizedIds.some((npcId) => !Number.isSafeInteger(npcId) || npcId <= 0)) {
    return {
      ...unavailable,
      guestNpcIdSource: "customerOrderVerifiedGuestNpcState:invalid",
    };
  }
  return {
    guestNpcIds: [...new Set(normalizedIds)],
    guestNpcIdSource: `verified-adapter:${adapter.provenance.trim()}`,
    guestNpcStateKnown: true,
    guestNpcProvenance: adapter.provenance.trim(),
  };
}

export function getCustomerOrderNpcConfig(options = {}) {
  if (Object.hasOwn(options, "orderCustomerNpcConfig")) {
    return {
      config: options.orderCustomerNpcConfig,
      error: null,
    };
  }
  try {
    return {
      config: loadOrderCustomerNpcConfig(options.orderCustomerNpcConfigPath),
      error: null,
    };
  } catch (error) {
    return {
      config: null,
      error,
    };
  }
}

export function emptyCustomerOrderNpcPlan(syncValue, guestState, reason, details = {}) {
  const existingOrderNpcIds = [...getExistingCustomerNpcIdSet(syncValue)].sort((a, b) => a - b);
  const hasOrderCustomerContainer = Boolean(
    syncValue
    && typeof syncValue === "object"
    && (
      Object.hasOwn(syncValue, "orderCustomerTot")
      || Object.hasOwn(syncValue, "orderCustomer")
    ),
  );
  return {
    existingOrderNpcIds,
    existingOrderNpcIdsKnown: details.existingOrderNpcIdsKnown ?? true,
    existingOrderNpcIdsSource: details.existingOrderNpcIdsSource
      || (hasOrderCustomerContainer
        ? "orderCustomerTot.orderCustomer.orderMap"
        : "legacy-compatible-absent-order-state"),
    existingNpcIds: existingOrderNpcIds,
    guestNpcIds: guestState.guestNpcIds,
    guestNpcIdList: guestState.guestNpcIds,
    guestNpcIdSource: guestState.guestNpcIdSource,
    guestNpcStateKnown: guestState.guestNpcStateKnown,
    guestNpcIdsKnown: guestState.guestNpcStateKnown,
    guestNpcIdsSource: guestState.guestNpcIdSource,
    availableNpcIds: [],
    availableNpcIdsKnown: false,
    availableNpcCount: 0,
    availableNpcSourceKnown: false,
    availableNpcSource: details.availableNpcSource || null,
    unlockStateKnown: false,
    reason,
    ...details,
  };
}

export function getCustomerOrderNpcPlan(syncValue, beforeStatus = {}, options = {}) {
  const guestState = getCustomerOrderVerifiedGuestNpcState(options);
  const orderCustomerState = getOrderCustomerState(syncValue);
  const hasOrderCustomerContainer = Boolean(
    syncValue
    && typeof syncValue === "object"
    && (
      Object.hasOwn(syncValue, "orderCustomerTot")
      || Object.hasOwn(syncValue, "orderCustomer")
    ),
  );
  const existingOrderNpcIdsKnown = Boolean(
    !hasOrderCustomerContainer
    || (
      orderCustomerState
      && typeof orderCustomerState === "object"
      && orderCustomerState.orderMap
      && typeof orderCustomerState.orderMap === "object"
      && !Array.isArray(orderCustomerState.orderMap)
    ),
  );
  const existingOrderNpcIdsSource = hasOrderCustomerContainer
    ? "orderCustomerTot.orderCustomer.orderMap"
    : "legacy-compatible-absent-order-state";
  if (!existingOrderNpcIdsKnown) {
    return emptyCustomerOrderNpcPlan(syncValue, guestState, "existing-order-state-unknown", {
      existingOrderNpcIdsKnown: false,
      existingOrderNpcIdsSource,
    });
  }
  const { config, error } = getCustomerOrderNpcConfig(options);
  if (!config || error) {
    return emptyCustomerOrderNpcPlan(syncValue, guestState, "npc-config-source-unknown", {
      configError: error?.message || null,
    });
  }
  const configSourcePath = typeof config.sourcePath === "string" && config.sourcePath.trim()
    ? config.sourcePath
    : null;
  if (!configSourcePath || !Array.isArray(config.npcIds) || !config.npcIds.length) {
    return emptyCustomerOrderNpcPlan(syncValue, guestState, "npc-config-source-unknown", {
      configSourcePath,
    });
  }
  const configuredNpcIds = compactCustomerNpcIdList(config.npcIds);
  if (configuredNpcIds.length !== config.npcIds.length || !configuredNpcIds.length) {
    return emptyCustomerOrderNpcPlan(syncValue, guestState, "npc-candidate-source-unknown", {
      configSourcePath,
      configuredNpcIds,
    });
  }

  const npcRows = configuredNpcIds.map((npcId) => config.npcs?.[npcId] || config.npcs?.[String(npcId)]);
  const unlockRequirements = npcRows.map((npc) => toFiniteNumber(npc?.maintaskId, null));
  if (npcRows.some((npc) => !npc) || unlockRequirements.some(
    (taskId) => !Number.isSafeInteger(taskId) || taskId < 0,
  )) {
    return emptyCustomerOrderNpcPlan(syncValue, guestState, "npc-candidate-source-unknown", {
      configSourcePath,
      configuredNpcIds,
    });
  }

  const currentMainTask = getCurrentMainTaskId(syncValue);
  const requiresMainTask = unlockRequirements.some((taskId) => taskId > 0);
  if (requiresMainTask && currentMainTask.value == null) {
    return emptyCustomerOrderNpcPlan(syncValue, guestState, "main-task-state-unknown", {
      configSourcePath,
      configuredNpcIds,
      currentMainTaskId: null,
      currentMainTaskSourcePath: null,
    });
  }

  const existingOrderNpcIds = [...getExistingCustomerNpcIdSet(syncValue)].sort((a, b) => a - b);
  const existingNpcSet = new Set(existingOrderNpcIds);
  const guestNpcSet = new Set(guestState.guestNpcIds);
  const openNpcIds = configuredNpcIds.filter((npcId, index) => (
    unlockRequirements[index] === 0
      || (currentMainTask.value != null && unlockRequirements[index] <= currentMainTask.value)
  ));
  const availableNpcIds = openNpcIds.filter((npcId) => (
    !existingNpcSet.has(npcId) && !guestNpcSet.has(npcId)
  ));
  return {
    existingOrderNpcIds,
    existingOrderNpcIdsKnown: true,
    existingOrderNpcIdsSource,
    existingNpcIds: existingOrderNpcIds,
    guestNpcIds: guestState.guestNpcIds,
    guestNpcIdList: guestState.guestNpcIds,
    guestNpcIdSource: guestState.guestNpcIdSource,
    guestNpcStateKnown: guestState.guestNpcStateKnown,
    guestNpcIdsKnown: guestState.guestNpcStateKnown,
    guestNpcIdsSource: guestState.guestNpcIdSource,
    configSourcePath,
    configuredNpcIds,
    openNpcIds,
    availableNpcIds,
    availableNpcIdsKnown: true,
    availableNpcCount: availableNpcIds.length,
    availableNpcSourceKnown: true,
    availableNpcSource: `${configSourcePath}:unlocked-and-unoccupied`,
    unlockStateKnown: true,
    currentMainTaskId: currentMainTask.value,
    currentMainTaskSourcePath: currentMainTask.sourcePath,
    unlockTaskIdUsed: currentMainTask.value,
    npcMax: toFiniteNumber(config.npcMax, null),
    npcMaxDay: toFiniteNumber(config.npcMaxDay, null),
    customerMax: toFiniteNumber(beforeStatus?.config?.customerMax, null),
    reason: availableNpcIds.length ? null : "no-available-npcs",
  };
}

export function customerOrderRefreshResult(syncValue, details, options = {}) {
  return options.returnGenerationResult === true
    ? { syncValue, ...details }
    : syncValue;
}

export function countCustomerOrders(syncValue) {
  const orderMap = getOrderCustomerState(syncValue)?.orderMap || {};
  return Object.values(orderMap)
    .filter((order) => order && typeof order === "object" && Object.keys(order).length > 0)
    .length;
}

export function customerOrderGenerationErrorCategory(err) {
  if (isSessionExpiredError(err)) return "session-expired";
  if (isWsRequestTimeoutError(err)) return "transport-timeout";
  if (isUserStoppedError(err)) return "user-stop";
  return err?.automationClassification?.category || "transport";
}

export function customerOrderActionFailureCategory(err, actionStep = {}) {
  if (isExperienceActionBlockedError(err)) return "experience-guard-blocked";
  if (isExperienceGuardError(err)) return "experience-guard-error";
  if (actionStep.type === "rejectCustomerOrder") return "reject-submit-error";
  if (actionStep.type === "makeFlowerArt") return "make-submit-error";
  if (actionStep.type === "finishCustomerOrder") return "finish-submit-error";
  return err?.automationClassification?.category || "submit-error";
}
