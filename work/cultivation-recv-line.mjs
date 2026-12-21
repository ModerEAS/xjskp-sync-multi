// 成熟培育成果自动领取线（gs.cultivate.recv）：给 dryrun 周期编排调用的薄适配层。
//
// 证据与约束见 work/cultivation-recv-reward.mjs 头部注释与
// docs/specs/2026-12-21-new-flower-reward-auto/plan.md：
//   - 候选 = cultivateTot.cultivateMap 里 status=1 的已成熟待领取成果；
//   - 默认开启（AUTO_CULTIVATION_RECV=0 可关）；单轮最多 1 次、每花只尝试一次、失败冷却 30 分钟；
//   - 账本未知/开关关闭一律零请求；两阶段落盘，pending 恢复与任何尝试过的花绝不重发；
//   - 只调 gs.cultivate.recv，不调培育开种接口（cultivate.cultivate；不自动种新花）、不买材料。
//   - 成功后只合并服务端真实回包；不做本地 status=2 投影。回包没带新账本时本轮 share7 看不到候选，
//     等下一轮真实同步后再领（避免 share7 被拒后按「每花只试一次」永久损失）。

import { requestSync } from "./game-protocol-gateway.mjs";
import {
  isCultivationRecvEnabled,
  maybeClaimCultivationRecvReward,
  mergeCultivationRecvResponseSync,
} from "./cultivation-recv-reward.mjs";
import { loadCultivationStartRecvNotBefore } from "./cultivation-start-state.mjs";

/**
 * 一轮入口：返回 { result, syncValue }。
 * result 写入 automationState.cultivationRecv（已剔除原始回包 responseValue，避免状态 JSON 变大）。
 */
export async function maybeCultivationRecvRewardAction(ws, gsToken, syncValue, cycle, automationState = null, options = {}) {
  const at = new Date().toISOString();
  try {
    const enabled = isCultivationRecvEnabled(process.env);
    // 订单驱动开种刚成功时，预计成熟时间前不 recv（没有本模块状态/表为空时保持原行为）。
    const notBeforeByFlowerId = options.notBeforeByFlowerId !== undefined
      ? options.notBeforeByFlowerId
      : loadCultivationStartRecvNotBefore({
        statePath: process.env.CULTIVATION_START_STATE_PATH || undefined,
        settingsPath: process.env.PROFILE_SETTINGS_PATH || null,
        profileId: process.env.PROFILE_ID || null,
        nowMs: options.nowMs ?? Date.now(),
      });
    const result = await maybeClaimCultivationRecvReward({
      notBeforeByFlowerId,
      request: (iface, args, message) => requestSync(ws, gsToken, iface, args, message),
      sync: syncValue,
      enabled,
      profileId: process.env.PROFILE_ID || null,
      statePath: process.env.CULTIVATION_RECV_STATE_PATH || undefined,
      settingsPath: process.env.PROFILE_SETTINGS_PATH || null,
      log: (entry) => console.log(JSON.stringify({ ...entry, cycle })),
      warn: (entry) => console.warn(JSON.stringify({ ...entry, cycle })),
    });
    const { responseValue, ...publicResult } = result;
    const round = { ...publicResult, at, cycle };
    if (automationState && typeof automationState === "object") {
      automationState.cultivationRecv = round;
    }
    let nextSync = syncValue;
    if (result.action === "claim" && result.claimed === true && responseValue) {
      nextSync = mergeCultivationRecvResponseSync(syncValue, responseValue);
    }
    if (result.action === "recover" || (result.action === "claim" && result.claimed === false)) {
      console.warn(JSON.stringify({
        step: "cultivationRecvNeedsAttention",
        cycle,
        action: result.action,
        reason: result.reason,
        flowerId: result.flowerId,
        error: result.error,
      }));
    }
    return { result: round, syncValue: nextSync };
  } catch (error) {
    const message = String(error?.message || error);
    console.warn(JSON.stringify({ step: "cultivationRecvCycleFailed", cycle, message }));
    if (automationState && typeof automationState === "object") {
      automationState.cultivationRecv = {
        action: "error",
        reason: "cycle-failed",
        error: message,
        flowerId: null,
        claimed: null,
        at,
        cycle,
      };
    }
    return { result: { action: "error", reason: "cycle-failed", error: message, at, cycle }, syncValue };
  }
}
