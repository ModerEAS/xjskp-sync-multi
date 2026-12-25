// 一日 VIP 特权卡用卡 + 每日 VIP 礼包：给 dryrun 周期编排调用的薄适配层。
//
// 规则/落盘在 work/vip-timing-state.mjs；本层只负责：
//   - 仅 env AUTO_VIP_TIMING=1/true/on/yes 才开启（默认关闭、未实机验证）；
//   - 单轮至多 1 次请求：用卡优先；若用卡本轮刚发成功，同轮不再并发礼包，
//     下一轮拿到新账本后由 planVipDailyGift 决定（仍受当日防重/冷却/单轮 1 次约束）；
//   - 发前 pending 落盘 → 请求 → 结案落盘；崩溃遗留 pending 只恢复为 unknown 不重发；
//   - 只发 gs.bag.use {iid:1008,num:1} 与 gs.rchgCard.recv {type:1}；不买卡、不花元宝。

import { requestSync } from "./game-protocol-gateway.mjs";
import { mergeGameSync } from "./garden-state.mjs";
import {
  VIP_TIMING_FAILURE_COOLDOWN_MS,
  VIP_TIMING_GIFT_IFACE,
  VIP_TIMING_GIFT_TYPE,
  VIP_TIMING_STATE_PATH_ENV_KEY,
  beginVipTimingAttempt,
  extractVipLedger,
  finishVipTimingAttempt,
  isVipTimingEnabled,
  loadVipTimingState,
  localDayKey,
  planVipCardUse,
  planVipDailyGift,
  recoverVipTimingPending,
  resolveVipTimingStatePath,
  resolveVipTimingUseWindow,
  sanitizeVipError,
  trySaveVipTimingState,
} from "./vip-timing-state.mjs";

function skipResult(reason, extra = {}) {
  return { action: "skip", reason, iface: null, args: null, accepted: null, error: null, responseKeys: null, ...extra };
}

async function executePlan(ws, gsToken, syncValue, plan, pendingState, { statePath, nowMs, at, automationState, request, cycle }) {
  const savedPending = trySaveVipTimingState({ statePath, state: pendingState });
  if (!savedPending) {
    return { result: skipResult("state-write-failed", { iface: plan.iface, args: plan.args }), syncValue };
  }
  let accepted = false;
  let error = null;
  let responseValue = null;
  let responseKeys = null;
  const send = request || ((iface, args, message) => requestSync(ws, gsToken, iface, args, message));
  try {
    const response = await send(plan.iface, plan.args, "vip timing request failed");
    responseValue = response?.value ?? null;
    const value = responseValue && typeof responseValue === "object" && !Array.isArray(responseValue) ? responseValue : null;
    responseKeys = value ? Object.keys(value).slice(0, 24) : null;
    accepted = true;
  } catch (requestError) {
    error = sanitizeVipError(requestError);
  }
  const finished = finishVipTimingAttempt(pendingState, {
    action: plan.action, at, atMs: nowMs, accepted, error,
    cooldownMs: VIP_TIMING_FAILURE_COOLDOWN_MS,
  });
  trySaveVipTimingState({ statePath, state: finished });
  if (accepted && responseValue && typeof responseValue === "object" && !Array.isArray(responseValue)) {
    try {
      syncValue = mergeGameSync(syncValue, responseValue);
    } catch {
      // 合并失败不影响已完成的请求结案；下一轮刷新同步会纠正账本。
    }
  }
  return {
    result: {
      action: plan.action,
      reason: accepted ? "accepted" : "request-failed",
      iface: plan.iface,
      args: plan.args,
      accepted,
      error,
      responseKeys,
    },
    syncValue,
  };
}

// AUTO_ONLY=vip-gift 专用：只执行 planVipDailyGift；不碰 planVipCardUse / gs.bag.use。
// 只有“请求返回成功 + 合并回包后的 cardMap.receiveTime 明确落在今天”才记 success；
// 回包缺账本/时间非法/仍是旧日期一律 unknown（同日 hasBlockingAttemptToday 阻断重发）。
async function executeGiftOnlyPlan(ws, gsToken, syncValue, plan, pendingState, { statePath, nowMs, at, request }) {
  if (plan.action !== "gift" || plan.iface !== VIP_TIMING_GIFT_IFACE
    || !plan.args || plan.args.type !== VIP_TIMING_GIFT_TYPE || Object.keys(plan.args).length !== 1) {
    return { result: skipResult("invalid-gift-plan"), syncValue };
  }
  const savedPending = trySaveVipTimingState({ statePath, state: pendingState });
  if (!savedPending) {
    return { result: skipResult("state-write-failed", { iface: plan.iface, args: plan.args }), syncValue };
  }
  let requestAccepted = false;
  let error = null;
  let responseValue = null;
  let responseKeys = null;
  const send = request || ((iface, args, message) => requestSync(ws, gsToken, iface, args, message));
  try {
    const response = await send(plan.iface, plan.args, "vip gift request failed");
    responseValue = response?.value ?? null;
    const value = responseValue && typeof responseValue === "object" && !Array.isArray(responseValue) ? responseValue : null;
    responseKeys = value ? Object.keys(value).slice(0, 24) : null;
    requestAccepted = true;
  } catch (requestError) {
    error = sanitizeVipError(requestError);
  }
  let confirmed = false;
  let ledgerGiftClaimedToday = null;
  if (requestAccepted && responseValue && typeof responseValue === "object" && !Array.isArray(responseValue)) {
    try {
      syncValue = mergeGameSync(syncValue, responseValue);
    } catch {
      // 合并失败不能算确认；按 unknown 结案。
    }
    try {
      const ledger = extractVipLedger(syncValue, { nowMs });
      ledgerGiftClaimedToday = ledger.giftClaimedToday;
      confirmed = ledger.vipKnown === true && ledger.giftClaimedToday === true;
    } catch {
      confirmed = false;
    }
  }
  if (requestAccepted && !confirmed && !error) error = "gift-not-confirmed-by-ledger";
  const acceptedFlag = confirmed ? true : requestAccepted ? null : false;
  const finished = finishVipTimingAttempt(pendingState, {
    action: "gift", at, atMs: nowMs, accepted: acceptedFlag, error,
    cooldownMs: VIP_TIMING_FAILURE_COOLDOWN_MS,
  });
  trySaveVipTimingState({ statePath, state: finished });
  return {
    result: {
      action: "gift",
      reason: confirmed ? "confirmed" : requestAccepted ? "unconfirmed" : "request-failed",
      iface: plan.iface,
      args: plan.args,
      accepted: requestAccepted,
      confirmed,
      ledgerGiftClaimedToday,
      error,
      responseKeys,
    },
    syncValue,
  };
}

/**
 * 一轮入口：返回 { result, syncValue }；result 写入 automationState.vipTiming（脱敏，不含原始回包）。
 */
export async function maybeVipTimingAction(ws, gsToken, syncValue, cycle, automationState = null, options = {}) {
  const at = new Date().toISOString();
  const env = options.env ?? process.env;
  const giftOnly = options.giftOnly === true;
  const nowMs = options.nowMs === undefined ? Date.now() : options.nowMs;
  const enabled = options.enabled === undefined ? isVipTimingEnabled(env) : options.enabled === true;
  let outcome = { result: skipResult("internal-error"), syncValue };
  try {
    if (!enabled) {
      outcome = { result: skipResult("disabled"), syncValue };
    } else {
      const window = resolveVipTimingUseWindow(env);
      const profileId = options.profileId ?? env.PROFILE_ID ?? null;
      const statePath = resolveVipTimingStatePath({
        statePath: options.statePath ?? (env[VIP_TIMING_STATE_PATH_ENV_KEY] || undefined),
        settingsPath: options.settingsPath ?? env.PROFILE_SETTINGS_PATH ?? null,
        profileId,
      });
      if (!statePath) {
        outcome = { result: skipResult("state-path-unavailable"), syncValue };
      } else {
        const loaded = loadVipTimingState({ statePath, profileId });
        if (loaded.corrupted) {
          outcome = { result: skipResult("state-corrupted"), syncValue };
        } else {
          const recovered = recoverVipTimingPending(loaded.state, { at, atMs: nowMs, cooldownMs: VIP_TIMING_FAILURE_COOLDOWN_MS });
          if (recovered.recovered) {
            trySaveVipTimingState({ statePath, state: recovered.state });
            outcome = {
              result: {
                action: "recover", reason: "pending-recovered", iface: null, args: null,
                accepted: null, error: null, responseKeys: null, recovered: recovered.recovered,
              },
              syncValue,
            };
          } else {
            if (giftOnly) {
              // 本门比普通线更保守：当日已有 failed 也视为“非 confirmed”，跨过 30 分钟后仍不重试。
              const giftFailedToday = (recovered.state?.gift?.attempts ?? []).some((attempt) =>
                attempt.day === localDayKey(nowMs) && attempt.outcome === "failed");
              const giftPlan = planVipDailyGift({ sync: syncValue, state: recovered.state, nowMs, enabled: true });
              if (giftFailedToday) {
                outcome = { result: skipResult("failed-today-no-retry"), syncValue };
              } else if (giftPlan.action !== "gift") {
                outcome = { result: skipResult(giftPlan.reason), syncValue };
              } else {
                const pendingState = beginVipTimingAttempt(recovered.state, {
                  action: "gift", at, atMs: nowMs, day: localDayKey(nowMs),
                });
                outcome = await executeGiftOnlyPlan(ws, gsToken, syncValue, giftPlan, pendingState, {
                  statePath, nowMs, at, request: options.request,
                });
              }
            } else {
            const usePlan = planVipCardUse({ sync: syncValue, state: recovered.state, nowMs, enabled: true, window });
            const giftPlan = usePlan.action === "use"
              ? null
              : planVipDailyGift({ sync: syncValue, state: recovered.state, nowMs, enabled: true });
            const plan = usePlan.action === "use" ? usePlan : (giftPlan?.action === "gift" ? giftPlan : null);
            if (!plan) {
              const giftBlockedByAttempt = giftPlan && (giftPlan.reason === "duplicate-today" || giftPlan.reason === "cooldown");
              const skipReason = usePlan.reason === "no-card" && giftBlockedByAttempt ? giftPlan.reason : usePlan.reason;
              outcome = { result: skipResult(skipReason), syncValue };
            } else {
              const pendingState = beginVipTimingAttempt(recovered.state, {
                action: plan.action, at, atMs: nowMs, day: localDayKey(nowMs),
              });
              outcome = await executePlan(ws, gsToken, syncValue, plan, pendingState, {
                statePath, nowMs, at, automationState, request: options.request, cycle,
              });
            }
            }
          }
        }
      }
    }
  } catch (error) {
    outcome = { result: skipResult("internal-error", { error: sanitizeVipError(error) }), syncValue };
  }
  const publicResult = { ...outcome.result, at, cycle };
  if (automationState && typeof automationState === "object") automationState.vipTiming = publicResult;
  return { result: publicResult, syncValue: outcome.syncValue };
}
