// VIP 立即激活型奖励（奖励道具 1008，1 天 VIP 特权卡）的纯时点判定。
//
// 业务约束（事故复盘）：1008 领取后会立即激活约 24 小时 VIP，并占用仅此一次的换档前旧花购买机会。
// 因此只在「当前月花真实 endTime 前 4 小时起、至 endTime 前 30 分钟止」的安全窗口内允许领取，
// 且必须同时满足：VIP 状态明确为未激活、生效 24 小时后至少覆盖换档后 30 分钟。
// 早于窗口、晚于窗口、已激活、任何字段缺失/非法/过期不明都 fail-closed，由调用方零请求跳过；
// 本模块为无副作用纯函数，不读系统时间、不读写文件、不发请求，也不含模块级可变状态。

import { extractVipLedger } from "./vip-timing-state.mjs";

export const VIP_FLOWER_REWARD_ITEM_ID = 1008;
export const VIP_FLOWER_ACTIVATION_DURATION_MS = 24 * 60 * 60 * 1000;
export const VIP_FLOWER_WINDOW_BEFORE_END_MS = 4 * 60 * 60 * 1000;
export const VIP_FLOWER_MIN_POST_SWITCH_MS = 30 * 60 * 1000;

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** 奖励道具 1008 = 领取即激活 1 天 VIP 的立即生效型奖励。 */
export function isImmediateVipRewardItemId(value) {
  return value === VIP_FLOWER_REWARD_ITEM_ID;
}

/**
 * 从同步包读取「当前档」月花的真实结束时间。
 * 只认 syncValue.monthFlower.flowerId 指向的 openMap.shop_item_5.ext 条目，
 * 且 [1]/[2] 必须是正安全整数 Unix 秒、end > start；任何缺失或异常都返回 ok:false。
 */
export function resolveMonthFlowerEndTime(syncValue) {
  const fail = (reason) => ({
    ok: false,
    reason,
    flowerId: null,
    startAtMs: null,
    endAtMs: null,
  });
  if (!isPlainObject(syncValue)) return fail("sync-invalid");
  const monthFlower = syncValue.monthFlower;
  if (!isPlainObject(monthFlower)) return fail("month-flower-missing");
  const flowerId = monthFlower.flowerId;
  if (typeof flowerId !== "number" || !Number.isSafeInteger(flowerId) || flowerId <= 0) {
    return fail("flower-id-invalid");
  }
  const usrTot = syncValue.$usrTot;
  if (!isPlainObject(usrTot)) return fail("usr-tot-missing");
  const openMap = usrTot.openMap;
  if (!isPlainObject(openMap)) return fail("open-map-missing");
  const shop = openMap.shop_item_5 ?? openMap["shop_item_5"];
  if (!isPlainObject(shop)) return fail("shop-item-5-missing");
  const ext = shop.ext;
  if (!isPlainObject(ext)) return fail("shop-ext-missing");
  const entry = ext[String(flowerId)];
  if (entry == null) return fail("offer-ext-missing");
  if (!Array.isArray(entry) || entry.length < 3) return fail("offer-ext-invalid");
  const startSec = entry[1];
  const endSec = entry[2];
  if (typeof startSec !== "number" || typeof endSec !== "number"
    || !Number.isFinite(startSec) || !Number.isFinite(endSec)
    || !Number.isSafeInteger(startSec) || !Number.isSafeInteger(endSec)
    || startSec <= 0 || endSec <= startSec) {
    return fail("offer-window-invalid");
  }
  const startAtMs = startSec * 1000;
  const endAtMs = endSec * 1000;
  if (!Number.isSafeInteger(startAtMs) || !Number.isSafeInteger(endAtMs)) {
    return fail("offer-window-invalid");
  }
  return { ok: true, reason: null, flowerId, startAtMs, endAtMs };
}

/**
 * 纯判定：立即生效 VIP 奖励（1008）此刻能否领取。
 * allowed 为 true 仅当：rewardItemId=1008、nowMs 有限、月花 endTime 有效、
 * nowMs ∈ [endTime-4h, endTime-30m]、VIP 明确未激活、且 24h 后覆盖换档后至少 30 分钟。
 * 其他情况一律 allowed=false 并给出脱敏 reason；调用方不得发请求。
 */
export function evaluateVipFlowerTimingGate(syncValue, {
  nowMs,
  rewardItemId = VIP_FLOWER_REWARD_ITEM_ID,
  durationMs = VIP_FLOWER_ACTIVATION_DURATION_MS,
} = {}) {
  const result = {
    applies: isImmediateVipRewardItemId(rewardItemId),
    allowed: false,
    reason: null,
    rewardItemId: rewardItemId ?? null,
    durationMs: null,
    nowMs: null,
    flowerId: null,
    startAtMs: null,
    endAtMs: null,
    windowStartMs: null,
    windowEndMs: null,
    requiredCoverageUntilMs: null,
    coverageUntilMs: null,
    vipKnown: false,
    vipActive: null,
  };
  if (!result.applies) {
    result.reason = "reward-not-immediate-vip";
    return result;
  }
  if (typeof nowMs !== "number" || !Number.isFinite(nowMs) || nowMs <= 0) {
    result.reason = "now-invalid";
    return result;
  }
  result.nowMs = nowMs;
  if (typeof durationMs !== "number" || !Number.isFinite(durationMs) || durationMs <= 0) {
    result.reason = "duration-invalid";
    return result;
  }
  result.durationMs = durationMs;
  const offer = resolveMonthFlowerEndTime(syncValue);
  if (!offer.ok) {
    result.reason = offer.reason;
    return result;
  }
  result.flowerId = offer.flowerId;
  result.startAtMs = offer.startAtMs;
  result.endAtMs = offer.endAtMs;
  const windowStartMs = offer.endAtMs - VIP_FLOWER_WINDOW_BEFORE_END_MS;
  const windowEndMs = offer.endAtMs - VIP_FLOWER_MIN_POST_SWITCH_MS;
  if (!Number.isFinite(windowStartMs) || !Number.isFinite(windowEndMs) || windowStartMs <= 0
    || windowStartMs > windowEndMs) {
    result.reason = "offer-window-invalid";
    return result;
  }
  result.windowStartMs = windowStartMs;
  result.windowEndMs = windowEndMs;
  const requiredCoverageUntilMs = offer.endAtMs + VIP_FLOWER_MIN_POST_SWITCH_MS;
  const coverageUntilMs = nowMs + durationMs;
  if (!Number.isFinite(requiredCoverageUntilMs) || !Number.isFinite(coverageUntilMs)) {
    result.reason = "coverage-invalid";
    return result;
  }
  result.requiredCoverageUntilMs = requiredCoverageUntilMs;
  result.coverageUntilMs = coverageUntilMs;
  if (nowMs < windowStartMs) {
    result.reason = "before-safe-window";
    return result;
  }
  if (nowMs > windowEndMs) {
    result.reason = nowMs >= offer.endAtMs ? "offer-expired" : "after-safe-window";
    return result;
  }
  if (nowMs < offer.startAtMs) {
    result.reason = "offer-not-started";
    return result;
  }
  if (coverageUntilMs < requiredCoverageUntilMs) {
    result.reason = "post-switch-buffer-uncovered";
    return result;
  }
  const ledger = extractVipLedger(syncValue, { nowMs });
  result.vipKnown = ledger.vipKnown === true;
  result.vipActive = ledger.vipActive === null || ledger.vipActive === undefined
    ? null
    : ledger.vipActive === true;
  if (!result.vipKnown) {
    result.reason = "vip-unknown";
    return result;
  }
  if (result.vipActive !== false) {
    result.reason = result.vipActive === true ? "vip-already-active" : "vip-unknown";
    return result;
  }
  result.allowed = true;
  result.reason = null;
  return result;
}
