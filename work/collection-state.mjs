import { runActions } from "./action-executor.mjs";
import { DEFAULT_COLLECTION_MAX_CLAIMS_PER_ROUND, COLLECTION_CLAIM_FAILURE_COOLDOWN_MS, toNumber, loadCollectionConfig } from "./collection-config.mjs";
import { resolveCollectionSettings, getCollectionLedger, isTierClaimable, summarizeCollectionStatus } from "./collection-status.mjs";
export { COLLECTION_RWD_IFACES, COLLECTION_RWD_TABLE, DEFAULT_COLLECTION_TYPES, DEFAULT_COLLECTION_MAX_CLAIMS_PER_ROUND, COLLECTION_CLAIM_FAILURE_COOLDOWN_MS, describeCollectionItems, sumCollectionItems, createCollectionConfig, loadCollectionConfig } from "./collection-config.mjs";
export { resolveCollectionSettings, getCollectionLedger, summarizeCollectionStatus } from "./collection-status.mjs";

/**
 * 纯函数：算「本轮领取清单」。
 * 上限按 type 分别截断（每个 type 最多 maxPerRound 个动作），避免一条线挤掉其它线。
 * 开关关闭 / 配置缺失 / 账本未知 => 0 动作。
 */
export function planCollectionClaims(sync, options = {}) {
  const config = options.config || loadCollectionConfig(options.configPath);
  const settings = resolveCollectionSettings(options.settings ?? { claimCollectionTierReward: options.enabled });
  const nowMs = toNumber(options.nowMs, Date.now());
  const maxActions = toNumber(options.maxPerRound, DEFAULT_COLLECTION_MAX_CLAIMS_PER_ROUND);
  const status = summarizeCollectionStatus(sync, {
    config,
    settings,
    nowMs,
    cooldownUntilMs: options.cooldownUntilMs,
    tracker: options.tracker,
    types: options.types,
  });
  const enabled = settings.claimCollectionTierReward && config.available;
  const actions = enabled ? capActionsPerType(status.candidates, maxActions) : [];
  let statusCode = status.status;
  let statusText = status.statusText;
  if (!config.available) {
    statusCode = "unavailable";
  } else if (!settings.claimCollectionTierReward) {
    statusCode = "disabled";
    statusText = "花艺达档领取已关闭（默认关闭，待实机验证）";
  } else if (actions.length) {
    statusCode = "ready";
    statusText = `本轮计划领取 ${actions.length} 档`;
  } else if (statusCode === "ready") {
    statusCode = "idle";
    statusText = "暂无可领档位";
  }
  return {
    ...status,
    enabled: settings.claimCollectionTierReward,
    status: statusCode,
    statusText,
    actions,
    planCount: actions.length,
    pendingCount: actions.length,
    candidateCount: enabled ? status.candidateCount : 0,
  };
}

// 上限是「每个 type 各自最多 N 个」，避免一条线（比如 52 档的花农线）挤掉其它两条线。
function capActionsPerType(candidates, maxActions) {
  const limit = maxActions != null && maxActions >= 0 ? Math.floor(maxActions) : Number.POSITIVE_INFINITY;
  const usedPerType = new Map();
  const actions = [];
  for (const action of candidates) {
    const used = usedPerType.get(action.type) || 0;
    if (used >= limit) continue;
    usedPerType.set(action.type, used + 1);
    actions.push(action);
  }
  return actions;
}

export function createCollectionClaimTracker() {
  return { cooldownUntil: new Map() };
}

/** 只发一次领取请求；失败返回 {ok:false,error}，不抛（与 video-reward 的注入式 helper 一致）。 */
export async function claimCollectionTierAction({ action, request } = {}) {
  if (typeof request !== "function") throw new Error("request function is required");
  if (!action?.iface) throw new Error("collection reward action iface is required");
  try {
    const result = await request(action.iface, action.args || {}, `${action.iface} failed`);
    return { ok: true, action, result, value: result?.value ?? null };
  } catch (error) {
    return { ok: false, action, error };
  }
}

function buildPlanLog(plan, cycle, disabled) {
  return {
    step: "collectionPlan",
    cycle,
    status: disabled ? "disabled" : plan.status,
    statusText: disabled ? "花艺达档领取已关闭（默认关闭，待实机验证）" : plan.statusText,
    ledgerKnown: plan.ledgerKnown,
    types: plan.types.map((entry) => ({
      type: entry.type,
      known: entry.known,
      exp: entry.exp,
      lvl: entry.lvl,
      claimableTierIds: disabled ? [] : entry.claimableTierIds,
      cooldownRemainingMs: entry.cooldownRemainingMs,
      sourcePath: entry.sourcePath,
    })),
    candidateCount: disabled ? 0 : plan.candidateCount,
    planCount: disabled ? 0 : plan.planCount,
    claimCollectionTierReward: !disabled,
    candidates: disabled ? [] : plan.actions.map((action) => ({
      type: action.type,
      tierId: action.tierId,
      tierLvl: action.tierLvl,
      iface: action.iface,
      args: action.args,
      items: action.itemsText,
    })),
  };
}

function buildActionLog(step, action, cycle, extra) {
  return {
    step,
    cycle,
    type: action.type,
    tierId: action.tierId,
    tierLvl: action.tierLvl,
    iface: action.iface,
    args: action.args,
    ...extra,
  };
}

// 单轮领取：计划 -> 逐条请求 -> 成功记账/失败进入 10 分钟冷却。关键点是每次成功后立刻核对账本：
//   已无可领档 => 该线剩余动作跳过（不重发）；返回体核对不出（null/非对象/账本结构不对）=> 同样跳过
//   （宁可漏一轮也不重发）；请求抛错 => 该线本轮剩余动作跳过 + 10 分钟冷却。
// request/log/tracker/mergeSync 全部注入，dryrun 接线与单测（mock request）复用同一实现。
export async function runCollectionClaimRound(options = {}) {
  const { request, log } = options;
  const emit = typeof log === "function" ? log : () => {};
  const nowMs = toNumber(options.nowMs, Date.now());
  const tracker = options.tracker || createCollectionClaimTracker();
  const mergeSync = typeof options.mergeSync === "function" ? options.mergeSync : null;
  const config = options.config || loadCollectionConfig(options.configPath);
  let sync = options.sync ?? null;
  const plan = planCollectionClaims(sync, { ...options, config, tracker, nowMs });
  const settings = plan.settings;
  if (!settings.claimCollectionTierReward) {
    // 开关关闭时必须**一个请求都不发**（含不订阅 sync），只留一行诊断日志。
    emit(buildPlanLog(plan, options.cycle ?? null, true));
    return {
      status: { ...plan, status: "disabled", candidates: [], actions: [], pendingCount: 0, planCount: 0 },
      syncValue: sync,
      claimed: [],
      failed: [],
      skipped: [],
      claimedCount: 0,
      failedCount: 0,
      disabled: true,
    };
  }
  emit(buildPlanLog(plan, options.cycle ?? null, false));
  // 同型判定状态：失败 / 账本核对不出 => 该 type 本轮剩余档位跳过；成功则按新账本重算还能领哪些。
  const typeStates = new Map();
  const stateOf = (type) => {
    if (!typeStates.has(type)) {
      typeStates.set(type, { failed: false, unverified: false, stillClaimable: null });
    }
    return typeStates.get(type);
  };
  // 执行段交给统一执行器：发送、记账、冷却都在执行器；这里只给「跳过判定」和两类钩子。
  const {
    syncValue, claimed, failed, skipped,
  } = await runActions({
    actions: plan.actions,
    claim: (action) => claimCollectionTierAction({ action, request }),
    tracker,
    cooldownMs: COLLECTION_CLAIM_FAILURE_COOLDOWN_MS,
    nowMs,
    sync,
    mergeSync,
    ledger: options.ledger,
    ledgerContext: options.ledgerContext,
    skipReason: (action) => {
      const state = stateOf(action.type);
      if (state.failed) return "type-failed-this-round";
      if (state.unverified) return "ledger-unverified";
      if (state.stillClaimable && !state.stillClaimable.has(action.tierId)) {
        return "ledger-no-longer-claimable";
      }
      return null;
    },
    onSuccess: (action, outcome, merge) => {
      emit(buildActionLog("collectionClaim", action, options.cycle ?? null, {
        items: action.itemsText,
        dsName: outcome.result?.dsName ?? null,
        err: null,
      }));
      // 每次成功后立刻核对账本：核对不出（没合并 / 回包非对象 / 账本结构不对）=> 该 type 本轮剩余档位停发，
      // 宁可漏一轮也不重发；核对成功 => 重算「还能领哪些档位」，已领光的档位不会再被计划出来。
      const state = stateOf(action.type);
      if (!merge.merged) {
        state.unverified = true;
        return;
      }
      const ledger = getCollectionLedger(merge.sync, action.type);
      if (!ledger.known) {
        state.unverified = true;
        return;
      }
      const tierDefs = config?.tierDefsByType?.get(action.type) || [];
      state.stillClaimable = new Set(
        tierDefs.filter((tier) => isTierClaimable(tier, ledger)).map((tier) => tier.id),
      );
    },
    onFailure: (action, outcome) => {
      stateOf(action.type).failed = true;
      emit(buildActionLog("collectionClaimFailed", action, options.cycle ?? null, {
        cooldownMs: COLLECTION_CLAIM_FAILURE_COOLDOWN_MS,
        message: String(outcome.error?.message || outcome.error),
      }));
    },
  });
  return {
    status: plan,
    syncValue,
    claimed,
    failed,
    skipped,
    claimedCount: claimed.length,
    failedCount: failed.length,
    disabled: false,
  };
}
