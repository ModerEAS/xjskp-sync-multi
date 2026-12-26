// AUTO_ONLY=flower-upgrade 专用隔离入口（2026-12-24）：默认关，只有显式 once 门才启用。
//
// 依据：docs/specs/2026-12-23-resource-maximization/upgrade-guard-plan.md §4.2–§5。
// 约束：
//   - 只用登录回包 syncValue 做判定（调用方在首条 lazySync 之前传入），不发任何其它业务接口；
//   - 只有 AUTO_HANDLE_FLOWER_UPGRADE=guard 才进入闸门；不是 guard 一律零请求拒绝（绝不走旧升级）；
//   - 只有 guard 明确 allow 才通过 request 注入通道恰好发 1 次 gs.cultivate.upgrade {flowerId}；
//   - 请求前 pending → in-flight 两阶段落盘；无 errMsg 成功壳没有权威 after 证据一律 unknown（占额度、
//     confirmation-inconclusive、阻断重发；响应自带状态也不单独作证）/ 业务拒绝→failed / 异常→unknown；
//   - 输出只含白名单字段，不打印 syncValue / 原始回包 / 设置等敏感对象。

import { loadFlowerLevelConfig } from "./flower-level-config.mjs";
import { getFlowerUpgradeCandidates } from "./flower-upgrade-state.mjs";
import {
  classifyFlowerUpgradeGuardMode,
  planFlowerUpgradeGuardAttempt,
  resolveFlowerUpgradeGuardConfig,
} from "./flower-upgrade-guard.mjs";
import {
  FLOWER_UPGRADE_GUARD_PHASES,
  prepareFlowerUpgradeGuardAttempt,
  readFlowerUpgradeGuardLedger,
  settleFlowerUpgradeGuardAttempt,
} from "./flower-upgrade-guard-ledger.mjs";

export const FLOWER_UPGRADE_ONLY_AUTO_ONLY = "flower-upgrade";
export const FLOWER_UPGRADE_ONLY_IFACE = "gs.cultivate.upgrade";
const MAX_REJECTIONS_LOGGED = 12;

function summarizeRejections(rejections) {
  return (Array.isArray(rejections) ? rejections : [])
    .slice(0, MAX_REJECTIONS_LOGGED)
    .map((entry) => ({
      flowerId: entry?.flowerId ?? null,
      lvl: entry?.lvl ?? null,
      reason: typeof entry?.reason === "string" ? entry.reason : "unknown",
    }));
}

/**
 * 运行一次专用升级闸门。
 * request(iface, args, message)：应返回清洗后回包；无 errMsg 不是成功凭据（本门只有登录前快照，
 * 无权威 after 回读证据，一律 unknown）；errMsg 抛出也视为业务拒绝。
 */
export async function runFlowerUpgradeOnly({
  syncValue,
  request,
  statePath = null,
  profileId = null,
  nowMs = Date.now(),
  env = process.env,
  flowerLevelConfig = null,
  log = (entry) => console.log(JSON.stringify(entry)),
} = {}) {
  const base = {
    step: "flowerUpgradeOnly",
    autoOnly: FLOWER_UPGRADE_ONLY_AUTO_ONLY,
    at: new Date(nowMs).toISOString(),
    requestAttempted: false,
  };
  const blocked = (reason, extra = {}) => {
    const entry = { ...base, phase: "blocked", reason, ...extra };
    log(entry);
    return entry;
  };
  if (classifyFlowerUpgradeGuardMode(env) !== "guard") return blocked("guard-mode-not-enabled");
  const guardConfig = resolveFlowerUpgradeGuardConfig(env);
  if (!guardConfig.ok) return blocked("guard-config-invalid", { errors: guardConfig.errors });
  if (!guardConfig.whitelist.ok) return blocked("whitelist-invalid");
  if (guardConfig.whitelist.ids.length === 0) return blocked("whitelist-empty");
  if (!statePath) return blocked("state-path-unavailable");
  if (typeof request !== "function") return blocked("request-unavailable");
  const loaded = readFlowerUpgradeGuardLedger(statePath, { nowMs, profileId });
  if (!loaded.ok) return blocked(loaded.error || "ledger-invalid");
  let config = flowerLevelConfig;
  if (!config) {
    try {
      config = loadFlowerLevelConfig();
    } catch {
      return blocked("config-load-failed");
    }
  }
  let candidates = [];
  try {
    candidates = getFlowerUpgradeCandidates(syncValue, config);
  } catch {
    return blocked("candidate-evaluation-failed");
  }
  const plan = planFlowerUpgradeGuardAttempt({
    syncValue, config, guardConfig, ledger: loaded.state, candidates, nowMs, attemptsThisRun: 0,
  });
  if (!plan.allow) {
    return blocked(plan.reason, { rejections: summarizeRejections(plan.rejections) });
  }
  const decision = plan.decision;
  const prepared = prepareFlowerUpgradeGuardAttempt({
    statePath, state: loaded.state, decision, nowMs,
  });
  if (!prepared.ok) {
    return blocked(prepared.error || "state-write-failed", {
      flowerId: decision.flowerId, lvl: decision.lvl,
    });
  }
  const summary = {
    flowerId: decision.flowerId,
    lvl: decision.lvl,
    gldCost: decision.gldCost,
    eliteId: decision.eliteId,
    eliteCost: decision.eliteCost,
  };
  let phase = "unknown";
  let errorKind = null;
  try {
    const rsp = await request(FLOWER_UPGRADE_ONLY_IFACE, { flowerId: decision.flowerId }, FLOWER_UPGRADE_ONLY_IFACE);
    if (rsp && typeof rsp === "object" && !rsp.errMsg) {
      // 无 errMsg 的成功壳不是成功凭据：本门只用登录前 syncValue，没有回读后的等级/金币/精华证据；
      // 与普通守卫同口径（响应自带新状态也不单独作证），不额外发回读请求。一律 unknown，
      // 保留 attemptsToday/goldSpentToday 的当日额度占用，pending.phase=unknown 阻断后续重发。
      phase = "unknown";
      errorKind = "confirmation-inconclusive";
    } else if (rsp && typeof rsp === "object" && rsp.errMsg) {
      phase = "failed";
      errorKind = "business-rejected";
    } else {
      phase = "unknown";
      errorKind = "empty-response";
    }
  } catch (error) {
    if (error && error.errMsg) {
      phase = "failed";
      errorKind = "business-rejected";
    } else {
      phase = "unknown";
      errorKind = "request-error";
    }
  }
  const outcome = phase === "confirmed" ? "confirmed" : phase === "failed" ? "failed" : "unknown";
  const settled = settleFlowerUpgradeGuardAttempt({
    statePath, state: prepared.state, outcome, nowMs,
    error: phase === "confirmed" ? null : errorKind,
  });
  const finalPending = settled.ok && settled.state ? settled.state.pending : prepared.state.pending;
  const entry = {
    ...base,
    phase,
    requestAttempted: true,
    iface: FLOWER_UPGRADE_ONLY_IFACE,
    ...summary,
    attemptsToday: settled.ok && settled.state ? settled.state.attemptsToday : prepared.state.attemptsToday,
    goldSpentToday: settled.ok && settled.state ? settled.state.goldSpentToday : prepared.state.goldSpentToday,
    pendingPhase: finalPending?.phase || null,
    ledgerSettled: Boolean(settled.ok),
    ...(errorKind ? { errorKind } : {}),
  };
  log(entry);
  return entry;
}

/** 供测试/调用方核对：闸门判定结账后的 pending 是否为阻塞态（非 confirmed）。 */
export function isFlowerUpgradeGuardPendingBlocking(ledger) {
  return Boolean(ledger && ledger.pending && ledger.pending.phase !== FLOWER_UPGRADE_GUARD_PHASES.CONFIRMED);
}
