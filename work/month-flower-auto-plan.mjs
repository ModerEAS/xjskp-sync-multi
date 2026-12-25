// 月度 VIP 花自动购买纯规划器：只输出 durable plan，不发请求、不读写文件、不取系统时钟。
//
// 目标：在已有单次隔离门（work/month-flower-gate.mjs）与 VIP 时点硬门（work/vip-flower-timing.mjs）之上，
// 用**新登录完整同步快照**判断「现在该等、该买当期、还是换档后只买新款」。
// 重要约束：
//   - 只认调用方显式标记 snapshotFresh=true 的快照；旧主循环 lazySync 合并值不进入购买判定。
//   - 先检查共享独立账本：任何非 confirmed 残留一律 state-blocked；当前 flowerId 已 confirmed 不重买。
//   - 旧/新款都只用真实同步的 flowerId、endTime、buyCount、VIP/元宝与 168 元宝上限；
//   - 12/24 等尚未进入安全窗口的日期只能 waiting-vip-window，绝不提前买或提前激活。
//   - 本模块没有模块级可变状态。

import {
  MONTH_FLOWER_DEFAULT_MAX_PRICE,
  MONTH_FLOWER_PHASES,
  planMonthFlowerBuy,
  planMonthFlowerScan,
} from "./month-flower-gate.mjs";
import {
  VIP_FLOWER_MIN_POST_SWITCH_MS,
  VIP_FLOWER_WINDOW_BEFORE_END_MS,
} from "./vip-flower-timing.mjs";

export const MONTH_FLOWER_AUTO_PLAN_VERSION = 1;

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isPositiveSafeInteger(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function basePlan(nowMs, maxPriceYuanbao) {
  return {
    version: MONTH_FLOWER_AUTO_PLAN_VERSION,
    phase: "blocked",
    action: "none",
    target: null,
    maxPriceYuanbao: isPositiveSafeInteger(maxPriceYuanbao) ? maxPriceYuanbao : null,
    observedAtMs: typeof nowMs === "number" && Number.isFinite(nowMs) ? nowMs : null,
    observedAt: new Date(typeof nowMs === "number" && Number.isFinite(nowMs) ? nowMs : 0).toISOString(),
    flowerId: null,
    previousConfirmedFlowerId: null,
    confirmedCurrent: false,
    confirmedCount: 0,
    buyCount: null,
    endAtMs: null,
    windowStartMs: null,
    windowEndMs: null,
    requiredVipCoverageUntilMs: null,
    vipKnown: false,
    vipActive: null,
    priceYuanbao: null,
    yuanbao: null,
    reasons: [],
  };
}

/** 读取账本摘要：只认 confirmed 记录；任一非 confirmed 残留都阻断后续全部购买。 */
function readLedgerSummary(state) {
  if (state == null) return { ok: true, confirmedIds: [], priorNonConfirmed: false, error: null };
  if (!isPlainObject(state) || !Array.isArray(state.claims)) {
    return { ok: false, confirmedIds: [], priorNonConfirmed: false, error: "state-claims-invalid" };
  }
  const ids = [];
  for (const claim of state.claims) {
    if (!isPlainObject(claim) || typeof claim.phase !== "string") {
      return { ok: false, confirmedIds: [], priorNonConfirmed: false, error: "state-claim-invalid" };
    }
    if (claim.phase !== MONTH_FLOWER_PHASES.CONFIRMED) {
      return { ok: true, confirmedIds: [], priorNonConfirmed: true, error: null };
    }
    if (!isPositiveSafeInteger(claim.flowerId)) {
      return { ok: false, confirmedIds: [], priorNonConfirmed: false, error: "state-claim-invalid" };
    }
    if (!ids.includes(claim.flowerId)) ids.push(claim.flowerId);
  }
  return { ok: true, confirmedIds: ids, priorNonConfirmed: false, error: null };
}

/**
 * 纯规划：返回白名单 durable plan。
 * @param {{ syncValue?: unknown, nowMs?: number, state?: unknown, snapshotFresh?: boolean, maxPriceYuanbao?: number }} input
 */
export function planMonthFlowerAuto({
  syncValue,
  nowMs,
  state = null,
  snapshotFresh = false,
  maxPriceYuanbao = MONTH_FLOWER_DEFAULT_MAX_PRICE,
} = {}) {
  const plan = basePlan(nowMs, maxPriceYuanbao);
  if (snapshotFresh !== true) {
    plan.phase = "waiting-fresh-sync";
    plan.reasons = ["fresh-login-snapshot-required"];
    return plan;
  }
  if (typeof nowMs !== "number" || !Number.isFinite(nowMs) || nowMs <= 0) {
    plan.reasons = ["now-invalid"];
    return plan;
  }
  if (!isPositiveSafeInteger(maxPriceYuanbao)) {
    plan.reasons = ["max-price-invalid"];
    return plan;
  }
  const ledger = readLedgerSummary(state);
  if (!ledger.ok) {
    plan.phase = "state-blocked";
    plan.reasons = [ledger.error];
    return plan;
  }
  if (ledger.priorNonConfirmed) {
    plan.phase = "state-blocked";
    plan.reasons = ["prior-non-confirmed-attempt"];
    return plan;
  }
  const scan = planMonthFlowerScan(syncValue, { nowMs });
  const effectiveNowMs = typeof scan.nowMs === "number" && Number.isFinite(scan.nowMs)
    ? scan.nowMs
    : nowMs;
  const offer = scan.currentOffer;
  const flowerId = isPositiveSafeInteger(scan.flowerId) ? scan.flowerId : null;
  plan.flowerId = flowerId;
  plan.buyCount = Number.isSafeInteger(scan.buyCount) ? scan.buyCount : null;
  plan.vipKnown = scan.vipKnown === true;
  plan.vipActive = scan.vipActive === null || scan.vipActive === undefined ? null : scan.vipActive === true;
  plan.yuanbao = typeof scan.yuanbao === "number" && Number.isFinite(scan.yuanbao) ? scan.yuanbao : null;
  plan.confirmedCount = ledger.confirmedIds.length;
  if (flowerId == null || !offer || !Number.isFinite(offer.endAtMs) || offer.endAtMs <= 0) {
    plan.reasons = [...new Set([...scan.reasons, "current-offer-unknown"])];
    return plan;
  }
  const endAtMs = offer.endAtMs;
  plan.endAtMs = endAtMs;
  plan.priceYuanbao = isPlainObject(offer.price) && typeof offer.price.amount === "number"
    ? offer.price.amount
    : null;
  plan.windowStartMs = endAtMs - VIP_FLOWER_WINDOW_BEFORE_END_MS;
  plan.windowEndMs = endAtMs - VIP_FLOWER_MIN_POST_SWITCH_MS;
  plan.requiredVipCoverageUntilMs = endAtMs + VIP_FLOWER_MIN_POST_SWITCH_MS;
  const confirmedIds = ledger.confirmedIds;
  plan.confirmedCurrent = confirmedIds.includes(flowerId);
  const previous = confirmedIds.find((id) => id !== flowerId);
  plan.previousConfirmedFlowerId = previous ?? null;

  if (plan.confirmedCurrent) {
    if (confirmedIds.length >= 2) {
      plan.phase = "done";
      return plan;
    }
    if (effectiveNowMs < endAtMs) {
      plan.phase = "waiting-new";
      plan.reasons = ["current-already-confirmed"];
      return plan;
    }
    plan.phase = "waiting-fresh-sync";
    plan.reasons = ["current-offer-ended-waiting-new-login"];
    return plan;
  }
  if (effectiveNowMs >= endAtMs) {
    plan.phase = "waiting-fresh-sync";
    plan.reasons = ["current-offer-ended-waiting-new-login"];
    return plan;
  }
  if (plan.vipKnown !== true) {
    plan.reasons = ["vip-unknown"];
    return plan;
  }
  if (plan.vipActive !== true) {
    if (effectiveNowMs < plan.windowStartMs) {
      plan.phase = "waiting-vip-window";
      plan.reasons = ["vip-inactive-before-window"];
      return plan;
    }
    if (effectiveNowMs <= plan.windowEndMs) {
      plan.phase = "vip-activation-window";
      plan.reasons = ["vip-inactive-claim-window-open"];
      return plan;
    }
    plan.reasons = ["vip-inactive-after-safe-window"];
    return plan;
  }

  const limitsEnv = { MONTH_FLOWER_MAX_PRICE: String(maxPriceYuanbao) };
  const buy = planMonthFlowerBuy(syncValue, { nowMs, env: limitsEnv });
  if (buy.action !== "buy" || buy.phase !== "eligible" || buy.flowerId !== flowerId) {
    plan.reasons = buy.reasons.length > 0 ? [...buy.reasons] : ["buy-not-eligible"];
    return plan;
  }
  const target = previous != null ? "new" : "current";
  plan.action = "buy";
  plan.target = target;
  plan.phase = target === "new" ? "buy-new" : "buy-current";
  plan.reasons = [];
  return plan;
}

/** 写回共享账本时只保留白名单计划字段（不含同步原值、账号信息或原始回包）。 */
export function sanitizeMonthFlowerAutoPlan(plan) {
  if (!isPlainObject(plan)) return null;
  const whitelist = [
    "version", "phase", "action", "target", "maxPriceYuanbao", "observedAtMs", "observedAt",
    "flowerId", "previousConfirmedFlowerId", "confirmedCurrent", "confirmedCount", "buyCount",
    "endAtMs", "windowStartMs", "windowEndMs", "requiredVipCoverageUntilMs",
    "vipKnown", "vipActive", "priceYuanbao", "yuanbao", "reasons",
  ];
  const output = {};
  for (const key of whitelist) {
    if (Object.hasOwn(plan, key)) output[key] = plan[key];
  }
  return output;
}
