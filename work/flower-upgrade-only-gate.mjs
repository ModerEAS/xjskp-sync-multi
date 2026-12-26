// AUTO_ONLY=flower-upgrade 专用隔离入口（2026-12-24）：默认关，只有显式 once 门才启用。
//
// 依据：docs/specs/2026-12-23-resource-maximization/upgrade-guard-plan.md §4.2–§5。
// 约束：
//   - 只用登录回包 syncValue 做判定（调用方在首条 lazySync 之前传入）；只有成功壳后经注入的只读回读
//     至多取 1 次权威 after（gs.usr.lazySync 由 refreshLazySync 封装），拒绝/异常/无成功壳零回读；
//   - 只有 AUTO_HANDLE_FLOWER_UPGRADE=guard 才进入闸门；不是 guard 一律零请求拒绝（绝不走旧升级）；
//   - 只有 guard 明确 allow 才通过 request 注入通道恰好发 1 次 gs.cultivate.upgrade {flowerId}；
//     总业务请求 ≤2（upgrade 1 次 + 成功壳后 readback ≤1 次），不重试；
//   - 请求前 pending → in-flight 两阶段落盘；仅 readback 的权威 after 按 66e8f53 规则（等级提高或
//     金币/精华扣足成本）明确变化→confirmed；无 readback/抛错/无有效 payload/证据不足→unknown
//     （占额度、confirmation-inconclusive、阻断重发；升级响应自带状态不单独作证）/ 业务拒绝→failed / 异常→unknown；
//   - 输出只含白名单字段（含脱敏 evidence 数值/布尔），不打印 syncValue / 原始回包 / 设置等敏感对象。

import { loadFlowerLevelConfig } from "./flower-level-config.mjs";
import { getFlowerUpgradeCandidates } from "./flower-upgrade-state.mjs";
import { mergeGameSync as mergeLandSync } from "./garden-state.mjs";
import {
  buildFlowerUpgradeEvidence,
  readFlowerUpgradeEvidence,
} from "./flower-upgrade-line.mjs";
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
 * request(iface, args, message)：注入的 gs.cultivate.upgrade 调用；errMsg 抛出也视为业务拒绝。
 * readback()：可选注入的只读回读，返回 refreshLazySync(...,{returnDetails:true}) 同形对象；只认
 * authoritativePayload。仅成功壳后 await 至多一次；缺省/抛错/无有效 payload/证据不足均 unknown。
 * 升级响应自带状态绝不单独作证；只有回读 before/after 证据 levelRaised 或成本扣足才 confirmed。
 */
export async function runFlowerUpgradeOnly({
  syncValue,
  request,
  readback = null,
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
  const evidenceBefore = readFlowerUpgradeEvidence(syncValue, decision);
  const summary = {
    flowerId: decision.flowerId,
    lvl: decision.lvl,
    gldCost: decision.gldCost,
    eliteId: decision.eliteId,
    eliteCost: decision.eliteCost,
  };
  let phase = "unknown";
  let errorKind = null;
  let readbackAttempted = false;
  let readbackOk = false;
  let evidence = null;
  try {
    const rsp = await request(FLOWER_UPGRADE_ONLY_IFACE, { flowerId: decision.flowerId }, FLOWER_UPGRADE_ONLY_IFACE);
    if (rsp && typeof rsp === "object" && !rsp.errMsg) {
      // 无 errMsg 只是成功壳，本身不是成功凭据（rsp.value 绝不参与判定）。唯一允许的追加动作：
      // 调用注入的只读回读一次；只信其 authoritativePayload，与普通守卫 66e8f53 同口径。
      phase = "unknown";
      errorKind = "confirmation-inconclusive";
      if (typeof readback === "function") {
        readbackAttempted = true;
        let after = null;
        try {
          const details = await readback();
          const payload = details?.authoritativePayload;
          if (payload) {
            const readbackState = mergeLandSync(syncValue, payload);
            after = readFlowerUpgradeEvidence(readbackState, decision);
            readbackOk = true;
            evidence = buildFlowerUpgradeEvidence(evidenceBefore, after, decision);
            if (evidence.confirmed) {
              phase = "confirmed";
              errorKind = null;
            }
          }
        } catch {
          readbackOk = false;
        }
        if (!evidence) evidence = buildFlowerUpgradeEvidence(evidenceBefore, after, decision);
      } else {
        evidence = buildFlowerUpgradeEvidence(evidenceBefore, null, decision);
      }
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
    readbackAttempted,
    readbackOk,
    evidence,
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
