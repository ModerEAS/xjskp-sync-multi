// 花朵升级线：把可升级的花朵按等级顺序逐个升级（每个候选每轮只试一次，失败走模块健康退避）。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（P2-② 批），逻辑零改动。
// ⚠️ 本模块不含模块级可变状态：模块健康登记表由调用方通过 state 注入（见 docs/specs/2026-12-09-dryrun-state-di/spec.md）。
//    state 不给默认值，漏传当场 TypeError。
//
// 本批唯一的「改动面」：
//   · 末尾加 state 形参（尾参字面叫 state，自动纳入调用点实参断言）
//   · 读 activeAutomationModuleHealth 的那一行 automationState → state
//   · 函数体其余部分逐字未改。

import {
  formatAutomationModuleError,
  isDeterministicStructuredRejection,
} from "./automation-session-ws.mjs";
import { loadFlowerLevelConfig } from "./flower-level-config.mjs";
import { getFlowerUpgradeCandidates } from "./flower-upgrade-state.mjs";
import { washResponse } from "./game-protocol-codec.mjs";
import { rawRequest } from "./game-protocol-gateway.mjs";
import { refreshLazySync } from "./automation-sync-refresh.mjs";
import { getFlowerUpgradeFingerprint } from "./garden-land-plant-line.mjs";
import { getGardenResourceStatus, getItemCount } from "./garden-state-items.mjs";
import { mergeGameSync as mergeLandSync } from "./garden-state.mjs";
import {
  classifyFlowerUpgradeGuardMode,
  FLOWER_UPGRADE_GUARD_MODES,
  planFlowerUpgradeGuardAttempt,
  resolveFlowerUpgradeGuardConfig,
} from "./flower-upgrade-guard.mjs";
import {
  prepareFlowerUpgradeGuardAttempt,
  readFlowerUpgradeGuardLedger,
  resolveFlowerUpgradeGuardStatePath,
  settleFlowerUpgradeGuardAttempt,
} from "./flower-upgrade-guard-ledger.mjs";

export async function autoUpgradeFlowers(ws, gsToken, syncValue, options = {}, state) {
  const cycle = options.cycle;
  const guardMode = classifyFlowerUpgradeGuardMode(process.env);
  if (guardMode === FLOWER_UPGRADE_GUARD_MODES.GUARD) {
    return await autoUpgradeFlowersWithGuard(ws, gsToken, syncValue, options, state);
  }
  if (guardMode === FLOWER_UPGRADE_GUARD_MODES.UNKNOWN) {
    console.log(JSON.stringify({ step: "flowerUpgradeSkip", cycle, reason: "unknown-mode" }));
    return { syncValue, upgradedCount: 0, failedCount: 0, skippedBackoffCount: 0, actions: [], failedActions: [] };
  }
  const moduleHealth = options.moduleHealth || state.activeAutomationModuleHealth;
  const rejectionBackoffMs = Math.max(
    0,
    Number(options.rejectionBackoffMs ?? process.env.FLOWER_UPGRADE_REJECTION_BACKOFF_MS ?? 5 * 60 * 1000) || 0,
  );
  if (process.env.AUTO_HANDLE_FLOWER_UPGRADE === "0") {
    console.log(JSON.stringify({ step: "flowerUpgradeSkip", cycle, reason: "disabled" }));
    return { syncValue, upgradedCount: 0, failedCount: 0, skippedBackoffCount: 0, actions: [], failedActions: [] };
  }
  const flowerLevelConfig = options.flowerLevelConfig || loadFlowerLevelConfig();
  let next = syncValue;
  let upgradedCount = 0;
  const actions = [];
  const failedActions = [];
  let skippedBackoffCount = 0;
  const attemptedFlowerIds = new Set();
  while (true) {
    const candidates = getFlowerUpgradeCandidates(next, flowerLevelConfig);
    const candidate = candidates.find((item) => !attemptedFlowerIds.has(item.flowerId));
    if (!candidate) break;
    attemptedFlowerIds.add(candidate.flowerId);
    const fingerprint = getFlowerUpgradeFingerprint(next, candidate);
    const gate = moduleHealth?.canAttempt?.("flowerUpgrade", fingerprint);
    if (gate && !gate.allowed) {
      skippedBackoffCount += 1;
      console.log(JSON.stringify({
        step: "flowerUpgradeBackoffSkip",
        cycle,
        flowerId: candidate.flowerId,
        lvl: candidate.lvl,
        nextRetryAt: gate.nextRetryAt,
      }));
      continue;
    }
    moduleHealth?.begin?.("flowerUpgrade", { cycle });
    const rawRsp = await rawRequest(ws, gsToken, "gs.cultivate.upgrade", { flowerId: candidate.flowerId });
    const rsp = washResponse(rawRsp);
    if (rsp.errMsg) {
      const deterministic = isDeterministicStructuredRejection(rsp.errMsg);
      const failedAction = {
        flowerId: candidate.flowerId,
        lvl: candidate.lvl,
        fingerprint,
        error: rsp.errMsg,
        message: formatAutomationModuleError(rsp.errMsg),
      };
      failedActions.push(failedAction);
      moduleHealth?.failure?.("flowerUpgrade", rsp.errMsg, {
        cycle,
        fingerprint,
        backoffMs: deterministic ? rejectionBackoffMs : 0,
      });
      console.log(JSON.stringify({ step: "flowerUpgradeError", cycle, flowerId: candidate.flowerId, lvl: candidate.lvl, err: rsp.errMsg }));
      continue;
    }
    moduleHealth?.success?.("flowerUpgrade", { cycle, fingerprint });
    upgradedCount += 1;
    actions.push({ flowerId: candidate.flowerId, lvl: candidate.lvl });
    next = mergeLandSync(next, rsp.value);
  }
  console.log(JSON.stringify({ step: "flowerUpgrade", cycle, upgradedCount, failedCount: failedActions.length, skippedBackoffCount }));
  return {
    syncValue: next,
    upgradedCount,
    failedCount: failedActions.length,
    skippedBackoffCount,
    actions,
    failedActions,
  };
}

// AUTO_HANDLE_FLOWER_UPGRADE=guard：白名单 ∩ 可下种 ∩ 单步每滴增产 ∩ 双口径回本合格
// ∩ 升级后仍过金币/精华底线 ∩ 轮/日额度 全部成立，才经两阶段 pending 落盘发唯一一次
// gs.cultivate.upgrade；成功/失败/未知都立即结束本次调用，不回旧候选循环。
export function readFlowerUpgradeEvidence(syncValue, decision) {
  const cultivateMap = syncValue?.cultivateTot?.cultivateMap || {};
  const row = cultivateMap[decision.flowerId] ?? cultivateMap[String(decision.flowerId)];
  const level = Number(row?.lvl);
  const gold = Number(getGardenResourceStatus(syncValue).gold?.count);
  const essence = Number(getItemCount(syncValue, decision.eliteId));
  return {
    level: Number.isFinite(level) && level > 0 ? level : null,
    gold: Number.isFinite(gold) ? gold : null,
    essence: Number.isFinite(essence) ? essence : null,
  };
}

export function buildFlowerUpgradeEvidence(before, after, decision) {
  const a = after || { level: null, gold: null, essence: null };
  const levelDelta = before.level != null && a.level != null ? a.level - before.level : null;
  const goldSpent = before.gold != null && a.gold != null ? before.gold - a.gold : null;
  const essenceSpent = before.essence != null && a.essence != null ? before.essence - a.essence : null;
  const levelRaised = levelDelta != null && levelDelta > 0;
  const goldSpentEnough = goldSpent != null && goldSpent >= decision.gldCost;
  const essenceSpentEnough = essenceSpent != null && essenceSpent >= decision.eliteCost;
  return {
    beforeLevel: before.level,
    afterLevel: a.level,
    levelDelta,
    levelRaised,
    beforeGold: before.gold,
    afterGold: a.gold,
    goldSpent,
    goldSpentEnough,
    beforeEssence: before.essence,
    afterEssence: a.essence,
    essenceSpent,
    essenceSpentEnough,
    confirmed: levelRaised || goldSpentEnough || essenceSpentEnough,
  };
}

async function autoUpgradeFlowersWithGuard(ws, gsToken, syncValue, options, state) {
  const cycle = options.cycle;
  const env = options.flowerUpgradeGuardEnv || process.env;
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const emptyResult = () => ({
    syncValue,
    upgradedCount: 0,
    failedCount: 0,
    skippedBackoffCount: 0,
    actions: [],
    failedActions: [],
  });
  const skip = (reason, extra = {}) => {
    console.log(JSON.stringify({ step: "flowerUpgradeGuardSkip", cycle, reason, ...extra }));
    return emptyResult();
  };
  const guardConfig = resolveFlowerUpgradeGuardConfig(env);
  if (!guardConfig.ok) return skip("guard-config-invalid", { errors: guardConfig.errors });
  if (!guardConfig.whitelist.ok) return skip("whitelist-invalid");
  if (guardConfig.whitelist.ids.length === 0) return skip("whitelist-empty");
  let flowerLevelConfig;
  try {
    flowerLevelConfig = options.flowerLevelConfig || loadFlowerLevelConfig();
  } catch {
    return skip("config-load-failed");
  }
  const profileId = options.profileId || env.PROFILE_ID || process.env.PROFILE_ID || null;
  let statePath = options.flowerUpgradeGuardStatePath || null;
  if (!statePath) {
    try {
      statePath = resolveFlowerUpgradeGuardStatePath({
        settingsPath: options.profileSettingsPath || env.PROFILE_SETTINGS_PATH || process.env.PROFILE_SETTINGS_PATH || null,
        profileId,
      });
    } catch {
      return skip("state-path-invalid");
    }
  }
  if (!statePath) return skip("state-path-unavailable");
  const loaded = readFlowerUpgradeGuardLedger(statePath, { nowMs, profileId });
  if (!loaded.ok) return skip(loaded.error || "ledger-invalid");
  let candidates;
  try {
    candidates = getFlowerUpgradeCandidates(syncValue, flowerLevelConfig);
  } catch {
    return skip("candidate-evaluation-failed");
  }
  const plan = planFlowerUpgradeGuardAttempt({
    syncValue,
    config: flowerLevelConfig,
    guardConfig,
    ledger: loaded.state,
    candidates,
    nowMs,
    attemptsThisRun: 0,
  });
  if (!plan.allow) {
    return skip(plan.reason, {
      rejections: (plan.rejections || []).slice(0, 12).map((entry) => ({
        flowerId: entry?.flowerId ?? null,
        lvl: entry?.lvl ?? null,
        reason: entry?.reason ?? "unknown",
      })),
    });
  }
  const decision = plan.decision;
  const evidenceBefore = readFlowerUpgradeEvidence(syncValue, decision);
  const prepared = prepareFlowerUpgradeGuardAttempt({
    statePath, state: loaded.state, decision, nowMs,
  });
  if (!prepared.ok) {
    return skip(prepared.error || "state-write-failed", { flowerId: decision.flowerId, lvl: decision.lvl });
  }
  const moduleHealth = options.moduleHealth || state?.activeAutomationModuleHealth;
  moduleHealth?.begin?.("flowerUpgrade", { cycle });
  let rawRsp = null;
  let failedByThrow = false;
  try {
    rawRsp = await rawRequest(ws, gsToken, "gs.cultivate.upgrade", { flowerId: decision.flowerId });
  } catch {
    failedByThrow = true;
  }
  const rsp = failedByThrow ? null : washResponse(rawRsp);
  const errMsg = failedByThrow ? null : (rsp?.errMsg || null);
  const successShell = !failedByThrow && rawRsp != null && typeof rawRsp === "object" && rsp != null && !errMsg;
  let confirmed = false;
  let nextSyncValue = syncValue;
  let evidence = null;
  if (successShell) {
    let after = null;
    let readbackOk = false;
    try {
      // 任何无 errMsg 的回包都不是成功凭据；只做一次获准的只读同步取权威状态。
      const readback = await refreshLazySync(ws, gsToken, syncValue, "flowerUpgradeGuardReadback", {
        log: false,
        returnDetails: true,
      });
      const payload = readback?.authoritativePayload;
      if (payload) {
        const readbackState = mergeLandSync(syncValue, payload);
        after = readFlowerUpgradeEvidence(readbackState, decision);
        readbackOk = true;
        evidence = buildFlowerUpgradeEvidence(evidenceBefore, after, decision);
        if (evidence.confirmed) {
          confirmed = true;
          nextSyncValue = mergeLandSync(mergeLandSync(syncValue, rsp.value), payload);
        }
      }
    } catch {
      readbackOk = false;
    }
    if (!evidence) {
      evidence = buildFlowerUpgradeEvidence(evidenceBefore, after, decision);
    }
    console.log(JSON.stringify({
      step: "flowerUpgradeGuardEvidence",
      cycle,
      flowerId: decision.flowerId,
      lvl: decision.lvl,
      readbackOk,
      ...evidence,
    }));
  }
  const outcome = confirmed ? "confirmed" : errMsg ? "failed" : "unknown";
  const settlementError = confirmed ? null : failedByThrow ? "request-error" : errMsg ? "business-rejected" : "confirmation-inconclusive";
  const settled = settleFlowerUpgradeGuardAttempt({
    statePath,
    state: prepared.state,
    outcome,
    nowMs,
    error: settlementError,
  });
  if (!settled.ok) {
    console.log(JSON.stringify({
      step: "flowerUpgradeGuardWarn",
      cycle,
      reason: settled.error || "state-settle-failed",
      flowerId: decision.flowerId,
      lvl: decision.lvl,
    }));
  }
  if (confirmed) {
    moduleHealth?.success?.("flowerUpgrade", { cycle, fingerprint: decision.fingerprint });
    console.log(JSON.stringify({
      step: "flowerUpgrade",
      cycle,
      guard: true,
      upgradedCount: 1,
      failedCount: 0,
      skippedBackoffCount: 0,
      flowerId: decision.flowerId,
      lvl: decision.lvl,
    }));
    return {
      syncValue: nextSyncValue,
      upgradedCount: 1,
      failedCount: 0,
      skippedBackoffCount: 0,
      actions: [{ flowerId: decision.flowerId, lvl: decision.lvl }],
      failedActions: [],
    };
  }
  if (outcome === "failed") {
    moduleHealth?.failure?.("flowerUpgrade", errMsg, {
      cycle,
      fingerprint: decision.fingerprint,
      backoffMs: 0,
    });
    console.log(JSON.stringify({
      step: "flowerUpgradeError",
      cycle,
      guard: true,
      flowerId: decision.flowerId,
      lvl: decision.lvl,
      err: errMsg,
    }));
    return {
      syncValue,
      upgradedCount: 0,
      failedCount: 1,
      skippedBackoffCount: 0,
      actions: [],
      failedActions: [{
        flowerId: decision.flowerId,
        lvl: decision.lvl,
        fingerprint: decision.fingerprint,
        error: errMsg,
        message: formatAutomationModuleError(errMsg),
      }],
    };
  }
  console.log(JSON.stringify({
    step: "flowerUpgradeGuardSkip",
    cycle,
    reason: successShell ? "confirmation-inconclusive" : "request-outcome-unknown",
    flowerId: decision.flowerId,
    lvl: decision.lvl,
  }));
  return emptyResult();
}
