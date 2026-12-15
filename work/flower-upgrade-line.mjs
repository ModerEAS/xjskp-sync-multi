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
import { getFlowerUpgradeFingerprint } from "./garden-land-plant-line.mjs";
import { mergeGameSync as mergeLandSync } from "./garden-state.mjs";

export async function autoUpgradeFlowers(ws, gsToken, syncValue, options = {}, state) {
  const cycle = options.cycle;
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
