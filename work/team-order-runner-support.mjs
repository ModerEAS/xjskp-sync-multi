import { getGardenResourceStatus } from "./garden-state.mjs";

export const TEAM_ORDER_LIMITS = Object.freeze({
  safetyMarginMs: 0,
  maxRequests: 400,
  maxUnknownState: 8,
});


const DEFAULT_REWARD_ITEM_NAMES = Object.freeze({
  2: "经验",
  11: "金币",
});
const SENSITIVE_TEXT_PATTERN =
  /\b(?:token|cookie|authorization|password|session(?:id)?|credential|login)\b(?=\s|[:=]|$)/i;

export function safeText(value) {
  if (value == null) return value;
  const text = String(value);
  return SENSITIVE_TEXT_PATTERN.test(text) ? "[REDACTED]" : text;
}

export function safeErrorSummary(error) {
  if (error == null) return null;
  if (typeof error !== "object") {
    return { message: safeText(error) };
  }
  const summary = {};
  for (const key of [
    "name",
    "message",
    "code",
    "status",
    "statusCode",
    "reason",
    "param",
    "schema",
  ]) {
    if (!Object.hasOwn(error, key) && !(key in error)) continue;
    const value = error[key];
    if (value == null) continue;
    summary[key] =
      typeof value === "string" ? safeText(value) : value;
  }
  return Object.keys(summary).length > 0
    ? summary
    : { message: safeText(String(error)) };
}

export function safeServerErrorSummary(response) {
  const summary = safeErrorSummary(response?.errMsg) || {};
  const schema = safeText(response?.dsName);
  return schema == null || schema === ""
    ? summary
    : { ...summary, schema };
}

export function rewardAmount(source, itemId, fallback = null) {
  const value = source?.[itemId] ?? source?.[String(itemId)];
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

export function formatRewardAmount(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return String(value ?? "—");
  const [integerPart, fractionPart] = String(numeric).split(".");
  const sign = integerPart.startsWith("-") ? "-" : "";
  const digits = sign ? integerPart.slice(1) : integerPart;
  const grouped = digits.replace(/\B(?=(\d{4})+(?!\d))/g, ",");
  return `${sign}${grouped}${fractionPart ? `.${fractionPart}` : ""}`;
}

export function buildRewardDetails(rawReward, calculatedReward, itemNames = {}) {
  const raw = rawReward && typeof rawReward === "object" ? rawReward : {};
  const displayed = calculatedReward?.displayed || {};
  const itemIds = new Set([
    ...Object.keys(raw),
    ...Object.keys(displayed),
    ...Object.keys(DEFAULT_REWARD_ITEM_NAMES),
  ]);
  const items = [...itemIds]
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value) && value > 0)
    .sort((left, right) => {
      const preferred = [2, 11];
      const leftIndex = preferred.indexOf(left);
      const rightIndex = preferred.indexOf(right);
      if (leftIndex >= 0 || rightIndex >= 0) {
        return (leftIndex >= 0 ? leftIndex : preferred.length)
          - (rightIndex >= 0 ? rightIndex : preferred.length);
      }
      return left - right;
    })
    .map((itemId) => ({
      itemId,
      itemName:
        itemNames?.[itemId]
        ?? itemNames?.[String(itemId)]
        ?? DEFAULT_REWARD_ITEM_NAMES[itemId]
        ?? `物品 #${itemId}`,
      rawAmount: rewardAmount(raw, itemId, 0),
      displayedAmount: rewardAmount(displayed, itemId, null),
    }));
  const displayText = items
    .map((item) => (
      `${item.itemName} ${formatRewardAmount(
        item.displayedAmount ?? item.rawAmount,
      )}`
    ))
    .join("；");
  return { items, displayText };
}

export function getOrder(syncValue) {
  return syncValue?.orderTeamTot?.orderTeam || null;
}

export function storedOrdersOf(syncValue) {
  return getOrder(syncValue)?.storedOrders || null;
}

export function isValidArchiveTime(value) {
  if (value instanceof Date) {
    return Number.isFinite(value.getTime());
  }
  if (typeof value === "number") {
    return Number.isFinite(value);
  }
  if (typeof value === "string") {
    const text = value.trim();
    return text.length > 0 && Number.isFinite(Date.parse(text));
  }
  return false;
}

export function firstValidArchiveTime(...values) {
  for (const value of values) {
    if (isValidArchiveTime(value)) return value;
  }
  return null;
}

export function archiveIdentityOf(syncValue, storedOrder, {
  profileId,
  uid,
  trigger,
}) {
  const order = getOrder(syncValue);
  const startTime = firstValidArchiveTime(
    order?.startTime,
    order?.activeTime,
    order?.cTime,
    storedOrder?.startTime,
  );
  const activeTime = firstValidArchiveTime(
    order?.activeTime,
    storedOrder?.activeTime,
  );
  const createdTime = firstValidArchiveTime(
    order?.cTime,
    storedOrder?.cTime,
    storedOrder?.createTime,
    storedOrder?.createdTime,
  );
  if (startTime == null) return null;
  return {
    profileId,
    uid,
    startTime,
    activeTime,
    createdTime,
    trigger,
  };
}

export function stableChallengeIdentityKey(syncValue, storedOrder, identity) {
  const value = archiveIdentityOf(syncValue, storedOrder, {
    ...identity,
    trigger: null,
  });
  if (!value) return null;
  const stablePart = (part) => {
    if (part instanceof Date) return `date:${part.toISOString()}`;
    return `${typeof part}:${String(part ?? "")}`;
  };
  return JSON.stringify([
    stablePart(value.profileId),
    stablePart(value.uid),
    stablePart(value.startTime),
  ]);
}

export function isAlreadyReceivedMessage(value) {
  const text = String(value ?? "");
  return /already\s+(?:(?:been\s+)?received|claimed)|已(?:经)?领取|领取过|已领/i.test(text);
}

export function stateSignature(summary) {
  return JSON.stringify([
    summary.status,
    summary.effectiveStatus,
    summary.startTime,
    summary.orderNum,
    summary.flowerId,
    summary.need,
  ]);
}

export function actionResponseConfirmed(
  action,
  before,
  after,
  beforeOrder,
  afterOrder,
) {
  if (!["submit", "refresh"].includes(action)) {
    return stateSignature(after) !== stateSignature(before);
  }
  return Boolean(afterOrder && typeof afterOrder === "object");
}

export function eventFields(before, after = null) {
  return {
    orderNumBefore: before?.orderNum ?? null,
    orderNumAfter: after?.orderNum ?? before?.orderNum ?? null,
    flowerId: before?.flowerId ?? after?.flowerId ?? null,
    flowerName: before?.flowerName ?? after?.flowerName ?? null,
    need: before?.need ?? after?.need ?? null,
    inventoryBefore: before?.have ?? null,
    inventoryAfter: after?.have ?? before?.have ?? null,
  };
}

export function responseHasTeamState(result) {
  const order = result?.value?.orderTeamTot?.orderTeam;
  if (!order || typeof order !== "object") return false;
  return [
    "status",
    "startTime",
    "orderNum",
    "flowerId",
    "remainingNum",
    "rwd",
    "storedOrders",
    "highCntMap",
  ].some((field) => Object.hasOwn(order, field));
}

export function responseHasInventoryEvidence(value, itemId) {
  if (itemId == null) return false;
  const usrTot = value?.$usrTot;
  if (!usrTot || typeof usrTot !== "object") return false;
  const hasItem = (itemMap) => Boolean(
    itemMap
    && typeof itemMap === "object"
    && (
      Object.hasOwn(itemMap, itemId)
      || Object.hasOwn(itemMap, String(itemId))
    )
  );
  const data = usrTot.data;
  const usr = usrTot.usr;
  const maps = [
    data?.bag,
    data?.itemMap,
    usr?.bag,
    usr?.itemMap,
    usrTot.bag,
    usrTot.itemMap,
    usrTot.itemAddChg?.itemMap,
    usrTot.oi?.bd,
    usrTot.oi?.bi,
    usrTot.oi?.bo,
  ];
  if (maps.some(hasItem)) return true;
  return (usrTot.itemAddChg?.itemAddRcdList || [])
    .some((record) => hasItem(record?.itemMap));
}

export function completedCountFromServerOrderNum(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, number - 1) : null;
}

export function normalizePaidRenewCost(config) {
  const raw = config?.paidRenewCost;
  if (!Array.isArray(raw) || raw.length < 2) return null;
  const itemId = Number(raw[0]);
  const amount = Number(raw[1]);
  if (itemId !== 1 || !Number.isInteger(amount) || amount <= 0) return null;
  return { itemId, amount };
}

export function paidRenewBalance(syncValue, itemId) {
  const balance = itemId === 1
    ? Number(getGardenResourceStatus(syncValue)?.yuanbao?.count ?? 0)
    : 0;
  return Number.isFinite(balance) ? Math.max(0, balance) : 0;
}

export function finalStatusFor(reason) {
  if ([
    "server-ended",
    "order-max-reached",
    "accepted",
    "restored",
    "paid-renew-continued",
  ].includes(reason)) {
    return "completed";
  }
  if (reason === "experience-guard") return "protected";
  if (
    reason === "user-stop"
  ) {
    return "user-stopped";
  }
  if (
    reason === "aborted"
    || reason.endsWith("-stop")
    || reason.includes("stop")
  ) {
    return "stopped";
  }
  if (reason === "idle") return "idle";
  return "degraded";
}

export function createRefreshLimiter({
  maximum,
  monotonicMs,
  sleep,
  beforeWait,
  state,
}) {
  const windowMs = 1_000;

  function resetWindowIfNeeded(current) {
    if (
      state.refreshWindowStartedMs == null
      || current - state.refreshWindowStartedMs >= windowMs
    ) {
      state.refreshWindowStartedMs = current;
      state.refreshSuccessCount = 0;
    }
  }

  return {
    async acquire() {
      while (true) {
        const stop = await beforeWait();
        if (stop) return stop;
        const current = monotonicMs();
        resetWindowIfNeeded(current);
        if (state.refreshSuccessCount < maximum) return null;
        const waitMs = Math.max(
          1,
          windowMs - (current - state.refreshWindowStartedMs),
        );
        await sleep(waitMs);
      }
    },
    recordSuccess() {
      const current = monotonicMs();
      resetWindowIfNeeded(current);
      state.refreshSuccessCount += 1;
    },
    resetAt(current = monotonicMs()) {
      state.refreshWindowStartedMs = current;
      state.refreshSuccessCount = 0;
    },
  };
}

export function shouldFinishArchive(reason) {
  return [
    "server-ended",
    "paid-renew-continued",
    "order-max-reached",
    "request-limit",
    "unknown-state-limit",
    "unknown-status",
    "missing-order-config",
    "experience-guard",
    "paid-renew-server-rejected",
    "paid-renew-result-unknown",
    "runner-error",
  ].includes(reason)
    || reason === "aborted"
    || reason === "fatal-error"
    || reason === "user-stop"
    || reason.endsWith("-stop");
}

export function normalizeStopReason(marker) {
  if (!marker) return null;
  if (typeof marker === "string") return marker;
  return marker.reason || marker.message || "user-stop";
}
