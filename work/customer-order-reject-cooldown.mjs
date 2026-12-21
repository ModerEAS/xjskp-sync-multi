// work/customer-order-reject-cooldown.mjs — 自动拒绝失败后的跨轮冷却（纯函数）。
//
// 设计依据（AGENTS §18.4）：自动拒绝失败时保留订单、本轮不再重试同一 NPC、不写成功历史；
// 原实现只有本轮 skippedCustomerNpcIds，下一轮会再次请求。这里只补齐"失败后的冷却"：
//   - 冷却键：账号 + npcId（持久化在顾客订单账本 accounts[accountId].rejectFailureCooldowns）。
//   - 默认 10 分钟，沿用项目其它失败冷却（里程碑/每日任务/邮件/福利宝箱）的时长风格。
//   - 到期后自然失效（nowMs >= retryAfterMs），不永久封死；成功拒绝不写冷却、不受影响。
//   - 不新增账号设置键，不改变自动拒绝的成功策略（哪些订单应拒绝仍由 order-actions 决定）。

export const CUSTOMER_ORDER_REJECT_FAILURE_COOLDOWN_MS = 10 * 60 * 1000;

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function normalizeNpcId(value) {
  const numeric = Number(value);
  return Number.isSafeInteger(numeric) && numeric > 0 ? numeric : null;
}

function normalizeText(value, maxLength) {
  if (value == null) return "";
  let text;
  if (typeof value === "string") {
    text = value;
  } else if (typeof value === "number" || typeof value === "boolean") {
    text = String(value);
  } else {
    try {
      text = JSON.stringify(value);
    } catch {
      text = String(value);
    }
  }
  return text.slice(0, maxLength);
}

function normalizeCooldownRecord(record) {
  if (!isRecord(record)) return null;
  const npcId = normalizeNpcId(record.npcId);
  if (npcId == null) return null;
  const failedAtMs = Number(record.failedAtMs);
  const retryAfterMs = Number(record.retryAfterMs);
  if (!Number.isFinite(failedAtMs) || !Number.isFinite(retryAfterMs) || retryAfterMs < failedAtMs) {
    return null;
  }
  const rawCooldownMs = Number(record.cooldownMs);
  const cooldownMs = Number.isFinite(rawCooldownMs) && rawCooldownMs >= 0
    ? rawCooldownMs
    : retryAfterMs - failedAtMs;
  return {
    npcId,
    failureReason: normalizeText(record.failureReason || "reject-failed", 80) || "reject-failed",
    failureMessage: normalizeText(record.failureMessage ?? "", 200),
    failedAtMs,
    retryAfterMs,
    cooldownMs,
  };
}

/**
 * 规范化账本里的拒绝失败冷却表：按 npcId 字符串为键，丢弃损坏/无效记录。
 * @param {unknown} value
 * @returns {Record<string, {npcId:number, failureReason:string, failureMessage:string, failedAtMs:number, retryAfterMs:number, cooldownMs:number}>}
 */
export function normalizeCustomerOrderRejectFailureCooldowns(value) {
  if (!isRecord(value)) return {};
  const normalized = {};
  for (const [key, rawRecord] of Object.entries(value)) {
    if (!isRecord(rawRecord)) continue;
    const record = normalizeCooldownRecord({ ...rawRecord, npcId: rawRecord.npcId ?? key });
    if (!record) continue;
    normalized[String(record.npcId)] = record;
  }
  return normalized;
}

/**
 * 由失败事件构造一条冷却记录；参数无效时返回 null。
 */
export function buildCustomerOrderRejectFailureCooldown({
  npcId,
  failedAtMs,
  cooldownMs = CUSTOMER_ORDER_REJECT_FAILURE_COOLDOWN_MS,
  failureReason = "reject-failed",
  failureMessage = "",
} = {}) {
  const normalizedNpcId = normalizeNpcId(npcId);
  const failedAt = Number(failedAtMs);
  const cooldown = Number(cooldownMs);
  if (normalizedNpcId == null || !Number.isFinite(failedAt) || !Number.isFinite(cooldown) || cooldown <= 0) {
    return null;
  }
  return {
    npcId: normalizedNpcId,
    failureReason: normalizeText(failureReason || "reject-failed", 80) || "reject-failed",
    failureMessage: normalizeText(failureMessage ?? "", 200),
    failedAtMs: failedAt,
    retryAfterMs: failedAt + cooldown,
    cooldownMs: cooldown,
  };
}

/**
 * 读取某 NPC 当前有效的冷却记录；过期/缺失/无效返回 null。
 */
export function getActiveCustomerOrderRejectFailureCooldown(cooldowns, npcId, nowMs) {
  if (!isRecord(cooldowns)) return null;
  const normalizedNpcId = normalizeNpcId(npcId);
  const now = Number(nowMs);
  if (normalizedNpcId == null || !Number.isFinite(now)) return null;
  const record = normalizeCooldownRecord(cooldowns[String(normalizedNpcId)]);
  if (!record) return null;
  return now < record.retryAfterMs ? record : null;
}

export function isCustomerOrderRejectCooldownActive(cooldowns, npcId, nowMs) {
  return getActiveCustomerOrderRejectFailureCooldown(cooldowns, npcId, nowMs) != null;
}

/**
 * 从自动拒绝失败错误里取可观测的原因：优先服务端 errMsg.code/msg，否则失败分类/错误消息。
 */
export function describeCustomerOrderRejectFailure(err, failureCategory = "reject-submit-error") {
  const errMsg = err?.errMsg;
  let failureReason = null;
  let failureMessage = null;
  if (isRecord(errMsg)) {
    failureReason = errMsg.code ?? errMsg.errCode ?? null;
    failureMessage = errMsg.msg ?? errMsg.message ?? null;
  } else if (typeof errMsg === "string" && errMsg) {
    failureMessage = errMsg;
  }
  if (failureReason == null || failureReason === "") failureReason = failureCategory || "reject-submit-error";
  if (failureMessage == null) failureMessage = err?.message ?? "";
  return {
    failureReason: normalizeText(failureReason, 80) || "reject-submit-error",
    failureMessage: normalizeText(failureMessage, 200),
  };
}

function isRejectCustomerOrderAction(action) {
  return Array.isArray(action?.steps)
    && action.steps.some((step) => step?.type === "rejectCustomerOrder");
}

/**
 * 过滤掉处于拒绝失败冷却中的自动拒绝动作；只动 rejectCustomerOrder 动作，不碰其它动作，
 * 不修改入参数组；skipped 供调用方输出可观测日志。
 */
export function filterCustomerOrderRejectCooldownActions(actions, cooldowns, nowMs) {
  const list = Array.isArray(actions) ? actions : [];
  if (!isRecord(cooldowns) || !Object.keys(cooldowns).length) {
    return { actions: list, skipped: [] };
  }
  const kept = [];
  const skipped = [];
  for (const action of list) {
    const cooldown = isRejectCustomerOrderAction(action)
      ? getActiveCustomerOrderRejectFailureCooldown(cooldowns, action.npcId, nowMs)
      : null;
    if (cooldown) {
      skipped.push({ npcId: Number(action.npcId), action, cooldown });
    } else {
      kept.push(action);
    }
  }
  return { actions: kept, skipped };
}
