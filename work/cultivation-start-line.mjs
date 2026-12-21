// 订单驱动新花培育线（gs.cultivate.cultivate）：给 dryrun 周期编排调用的薄适配层。
//
// 证据与约束见 work/cultivation-start-reward.mjs 头部注释与
// docs/specs/2026-12-21-order-driven-cultivation/plan.md：
//   - 默认关闭（仅 env AUTO_ORDER_CULTIVATION=1/true/on/yes 开启）；未实机验证；
//   - 单轮最多 1 次、滚动 24h 最多 3 次、每花只尝试一次、失败冷却 30 分钟、两阶段落盘；
//   - 只调 gs.cultivate.cultivate；不买材料、不加速、不发 recv。

import { requestSync } from "./game-protocol-gateway.mjs";
import {
  isCultivationStartEnabled,
  maybeStartOrderCultivation,
  mergeCultivationStartResponseSync,
} from "./cultivation-start-reward.mjs";

/**
 * 一轮入口：返回 { result, syncValue }。
 * result 写入 automationState.orderCultivation（已剔除原始回包 responseValue，避免状态 JSON 变大）。
 */
export async function maybeOrderCultivationAction(ws, gsToken, syncValue, cycle, automationState = null, options = {}) {
  const at = new Date().toISOString();
  try {
    const enabled = options.enabled === undefined ? isCultivationStartEnabled(process.env) : options.enabled === true;
    const result = await maybeStartOrderCultivation({
      request: (iface, args, message) => requestSync(ws, gsToken, iface, args, message),
      sync: syncValue,
      orders: options.orders ?? null,
      enabled,
      profileId: process.env.PROFILE_ID || null,
      statePath: process.env.CULTIVATION_START_STATE_PATH || undefined,
      settingsPath: process.env.PROFILE_SETTINGS_PATH || null,
      nowMs: options.nowMs ?? Date.now(),
      log: (entry) => console.log(JSON.stringify({ ...entry, cycle })),
      warn: (entry) => console.warn(JSON.stringify({ ...entry, cycle })),
      nameMap: options.nameMap ?? null,
    });
    const { responseValue, ...publicResult } = result;
    const round = { ...publicResult, at, cycle };
    // statePath 含本机路径，不进状态文档（状态摘要自己按脱敏口径展示开关/状态，不展示绝对路径）。
    delete round.statePath;
    if (automationState && typeof automationState === "object") {
      automationState.orderCultivation = round;
    }
    let nextSync = syncValue;
    if (result.action === "start" && result.accepted === true && responseValue) {
      nextSync = mergeCultivationStartResponseSync(syncValue, responseValue);
    }
    if (result.action === "recover" || (result.action === "start" && result.accepted === false)) {
      console.warn(JSON.stringify({
        step: "cultivationStartNeedsAttention",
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
    console.warn(JSON.stringify({ step: "cultivationStartCycleFailed", cycle, message }));
    if (automationState && typeof automationState === "object") {
      automationState.orderCultivation = {
        action: "error",
        reason: "cycle-failed",
        error: message,
        flowerId: null,
        accepted: null,
        at,
        cycle,
      };
    }
    return { result: { action: "error", reason: "cycle-failed", error: message, at, cycle }, syncValue };
  }
}
