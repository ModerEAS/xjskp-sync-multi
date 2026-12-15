// 为紫打call（tmpType 5801）每日免费道具自动领取线。
//
// 依据 docs/specs/2026-12-09-gameplay-handbook/activities.md §4.3：
//   · gs.actYzCall.dailyRecv { batchId } 是**纯领取**（客户端面板 _initUI 进界面就自动调，等价行为），
//     每天白拿 3 个荧光棒（道具 1034），当天不领作废；
//   · 活动实例在同步包 actTot.map[batchId]，tmpType=5801，活动期 = bms/ems；
//   · 「今天领没领」的服务端标记 ext.yzCallData.drTime 不在同步包里 ⇒ 用本地账本：
//     同一 batchId 同一天最多发一次，成功/失败都当天停（服务端对重复领取也是幂等拒绝）。
//
// 开关 claimYzCallDailyRewards **默认关**，只有显式 true 才开（fail-closed，见 AGENTS.md §18.2）。

import fs from "node:fs/promises";
import path from "node:path";

import { requestSync } from "./game-protocol-gateway.mjs";
import {
  isExperienceActionBlockedError,
  isExperienceGuardError,
  isSessionExpiredError,
  isWsRequestTimeoutError,
} from "./automation-errors.mjs";
import { readProfileAutomationSettings } from "./automation-settings-normalize.mjs";

export const YZ_CALL_TMP_TYPE = 5801;
export const YZ_CALL_DAILY_RECV_IFACE = "gs.actYzCall.dailyRecv";

// 账本落盘：once 模式每次都是新进程，只有内存 Map 的话同一天会重发（2026-12-15 9905 实测：
// 第二次 once 又发了一次 dailyRecv）。落到状态目录（与 inflight 记录同目录），跨进程生效。
// 调用方可传 options.ledgerPath 指定路径；传 null 表示只走内存（单元测试用）。
function resolveLedgerPath(options) {
  if (options.ledgerPath === null) return null;
  if (options.ledgerPath) return options.ledgerPath;
  const stopPath = process.env.TEAM_ORDER_STOP_PATH;
  if (!stopPath) return null;
  return path.join(path.dirname(stopPath), "yz-call-daily.json");
}

async function readLedger(filePath) {
  if (!filePath) return null;
  try {
    const raw = await fs.readFile(filePath, "utf8");
    const data = JSON.parse(raw);
    return data && typeof data === "object" ? data : null;
  } catch {
    return null;
  }
}

async function writeLedger(filePath, entry) {
  if (!filePath) return;
  try {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, JSON.stringify(entry, null, 2));
  } catch (error) {
    // 写账本失败只告警不拦领取（与 inflight 记录一致的容错思路）。
    console.warn(JSON.stringify({
      step: "yzCallLedgerWriteError",
      message: String(error?.message || error),
    }));
  }
}

/** 上海时区自然日键（YYYY-MM-DD）。领取按 00:00 重置，与游戏一致。
 * @param {number} nowMs
 * @returns {string}
 */
export function localDayKey(nowMs) {
  const shifted = new Date(Number(nowMs) + 8 * 60 * 60 * 1000);
  return shifted.toISOString().slice(0, 10);
}

/** 从同步包找当前在期的为紫打call 活动；没有就返回 null（不猜、不发）。
 * @param {object} syncValue
 * @param {number} [nowMs]
 * @returns {{batchId:number,bms:number,ems:number,tmpId:number|null}|null}
 */
export function findYzCallActivity(syncValue, nowMs = Date.now()) {
  const map = syncValue?.actTot?.map;
  if (!map || typeof map !== "object") return null;
  for (const [key, row] of Object.entries(map)) {
    if (!row || Number(row.tmpType) !== YZ_CALL_TMP_TYPE) continue;
    const bms = Number(row.bms) || 0;
    const ems = Number(row.ems) || 0;
    if (!bms || !ems) continue;
    if (Number(nowMs) < bms || Number(nowMs) >= ems) continue;
    return {
      batchId: Number(row.batchId ?? key),
      bms,
      ems,
      tmpId: row.tmpId ?? null,
    };
  }
  return null;
}

/**
 * 自动领为紫打call 每日免费道具。每调用一次最多发一个请求（当天第二次直接跳过）。
 * @param {object} ws
 * @param {string} gsToken
 * @param {object} syncValue
 * @param {number|null} [cycle]
 * @param {object} [options]
 * @param {{ yzCallDailyLedger: Map<number, {dayKey:string, ok:boolean, atMs:number}> }} state
 * @returns {Promise<{syncValue:object, claimed:boolean, batchId:number|null, reason:string}>}
 */
export async function autoClaimYzCallDaily(ws, gsToken, syncValue, cycle = null, options = {}, state) {
  const { yzCallDailyLedger } = state;
  const settings = options.settings || readProfileAutomationSettings();
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const empty = { syncValue, claimed: false, batchId: null, reason: "" };
  if (settings.claimYzCallDailyRewards !== true) {
    return { ...empty, reason: "setting-disabled" };
  }
  const activity = findYzCallActivity(syncValue, nowMs);
  if (!activity) return { ...empty, reason: "no-active-activity" };
  const dayKey = localDayKey(nowMs);
  const ledgerPath = resolveLedgerPath(options);
  const diskLedger = await readLedger(ledgerPath);
  const previous = yzCallDailyLedger.get(activity.batchId)
    || (diskLedger && Number(diskLedger.batchId) === activity.batchId ? diskLedger : null);
  if (previous && previous.dayKey === dayKey) {
    console.log(JSON.stringify({
      step: "yzCallSkip",
      cycle,
      batchId: activity.batchId,
      reason: previous.ok ? "already-claimed-today" : "already-attempted-today",
      dayKey,
    }));
    return {
      ...empty,
      batchId: activity.batchId,
      reason: previous.ok ? "already-claimed-today" : "already-attempted-today",
    };
  }
  try {
    await requestSync(
      ws,
      gsToken,
      YZ_CALL_DAILY_RECV_IFACE,
      { batchId: activity.batchId },
      "YzCall dailyRecv failed",
    );
    // 先记账再返回：即使后续崩溃也不会当天重发。
    yzCallDailyLedger.set(activity.batchId, { dayKey, ok: true, atMs: nowMs });
    await writeLedger(ledgerPath, { batchId: activity.batchId, dayKey, ok: true, atMs: nowMs });
    console.log(JSON.stringify({
      step: "yzCallDailyRecv",
      cycle,
      batchId: activity.batchId,
      tmpType: YZ_CALL_TMP_TYPE,
      claimed: true,
      dayKey,
    }));
    return { syncValue, claimed: true, batchId: activity.batchId, reason: "claimed" };
  } catch (error) {
    yzCallDailyLedger.set(activity.batchId, { dayKey, ok: false, atMs: nowMs });
    await writeLedger(ledgerPath, { batchId: activity.batchId, dayKey, ok: false, atMs: nowMs });
    // 会话过期 / 超时 / 经验保护停止 必须上抛，不能吞（与其它模块一致）。
    if (isSessionExpiredError(error)
      || isWsRequestTimeoutError(error)
      || isExperienceGuardError(error)
      || isExperienceActionBlockedError(error)) {
      throw error;
    }
    console.warn(JSON.stringify({
      step: "yzCallDailyRecvFailed",
      cycle,
      batchId: activity.batchId,
      message: String(error?.message || error),
      reason: "business-rejected",
      // 服务端对「今天已领」也是拒绝，所以当天不再重试（宁可漏一天也不重撞）。
      retry: "next-day",
    }));
    return { ...empty, batchId: activity.batchId, reason: "failed" };
  }
}
