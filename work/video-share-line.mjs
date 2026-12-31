// 视频/分享奖励线：逐入口领取（A 路径）与水车领桶前领取（A+ 路径）。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（DI-5 批），逻辑零改动。
// ⚠️ 本模块不含模块级可变状态：最小间隔去重表 videoShareClaimCache 由调用方通过 state 注入
//    （见 docs/specs/2026-12-09-dryrun-state-di/spec.md）。state 不给默认值，漏传当场 TypeError。
//
// 这张表是 A（本模块 claimConfiguredVideoShares）与 A+（waterwheel-bucket-line.mjs 里领桶之前）**共用**的：
// 两条路径都从同一份 state 取同一个 Map，所以同一 shareId 在最小间隔内只会真发一次请求，
// 不会因两条路径同时开启而重复扣额度。这条口径由 work/video-share-claim-cache.test.mjs 守着。
//
// 风险（必须保留）：本方案绕过广告，等于让广告主白付曝光费，违反平台规则与用户游戏协议，
//   账号可能被风控或封禁。默认关闭、低频、仅自有账号；不要批量/多账号使用。

import { loadShareConfigRows } from "./automation-config-cache.mjs";
import { getMinutesUntilDailyReset } from "./garden-action-time.mjs";
import { remainingMs } from "./automation-session-ws.mjs";
import {
  getVideoShareMinIntervalMs,
  readVideoRewardAutomationSettings,
  shouldClaimDoubleGoldVideo,
} from "./automation-settings-readers.mjs";
import { requestSync } from "./game-protocol-gateway.mjs";
import { createTerminalClaimStore } from "./claim-terminal-ledger.mjs";
import { getDoubleGoldStatus } from "./garden-resource-status.mjs";
import { getLegacyShareIdTargets } from "./garden-share-reward-line.mjs";
import { isShareQuotaExhausted, readShareDailyLimit } from "./share-quota.mjs";
import {
  beginConfirmedShareAttempt,
  finishConfirmedShareAttempt,
  prepareConfirmedShareUsage,
} from "./video-share-usage-ledger.mjs";
import {
  VIDEO_SHARE_UNKNOWN_BACKOFF_DELAYS_MS,
  clearUnknownShareBackoff,
  extractStructuredUnknownShareCode,
  hydrateUnknownShareBackoff,
  recordUnknownShareFailure,
  resolveVideoShareUnknownBackoffDir,
} from "./video-share-unknown-backoff.mjs";
import {
  VIDEO_REWARD_SETTING_ENTRIES,
  VIDEO_SHARE_IDS,
  buildShareExtVariants,
  buildShareQuotaPlan,
  claimShareReward,
  isVideoShareEnabled,
} from "./video-reward.mjs";

/**
 * 水车视频桶「领桶前先领视频奖励」(A+)的开关。
 * 账号设置 claimWaterwheelVideoReward 优先；缺省时回退旧 env AUTO_CLAIM_VIDEO_SHARE。
 * 读取失败一律按关闭处理（fail-closed）。
 */
export function isWaterwheelVideoRewardEnabledForCycle() {
  try {
    const { enabled } = readVideoRewardAutomationSettings();
    if (enabled.claimWaterwheelVideoReward === true) return true;
    // 账号设置没表达意图时才回退 env（原始 JSON 里没有该键才会走到 env 分支）。
    return isVideoShareEnabled();
  } catch {
    return false;
  }
}

/**
 * 受同一 shareId 最小间隔约束的领奖入口。
 * A（按账号设置逐入口领）与 A+（水车视频桶领桶前领）共用缓存，
 * 因此同一 shareId 在间隔内只会真正发一次请求，不会因两条路径同时开启而重复扣额度。
 * @returns {Promise<{ok:boolean, skipped:boolean, args?:object}>}
 */
// 服务端拒绝后的冷却：2026-12-15 9905 十五轮 loop 实测 shareId 9/10/13/14 共 39 次被拒
// （已领取 / 额度用尽 / 未加入公会），而最小间隔只有 60 秒 ⇒ 每轮都再撞一次。
// 用户铁律「发过了就不要再发一次」⇒ 按拒绝原因记长冷却，冷却内直接跳过且不发请求。
// 非结构化 unknown/timeout 仍是本文件原10分钟内存冷却；结构化未知数字码由
// video-share-unknown-backoff.mjs 按shareId同码连续次数做10m→1h→6h→24h封顶的持久退避。
export const VIDEO_SHARE_UNKNOWN_FAILURE_COOLDOWN_MS = VIDEO_SHARE_UNKNOWN_BACKOFF_DELAYS_MS[0];
const VIDEO_SHARE_TERMINAL_LEDGER_DIR = "video-share-terminal-claims";
const TERMINAL_LEDGER_FAILURE_REASONS = new Set([
  "invalid", "unreadable", "read-failed", "write-failed", "no-path", "path-invalid", "disabled",
]);
const CLAIMED_FAILURE_PATTERN = /freeWater_tips1|freeWater_tips2|(?:^|[^A-Za-z0-9_-])waterwheel_tips1(?![A-Za-z0-9_-])|已领取|不可补领|"code"\s*:\s*12/;
const GUILD_NOT_JOINED_PATTERN = /\$fml_notJoined|未加入任何公会/;

/**
 * 把一次 share 领奖失败分类：当天不再试（已领取 / 未加入公会）还是 unknown（非结构化默认短冷却；数字结构化码由调用方再套用递增持久退避）。
 * @param {unknown} error claimShareReward 返回的 error（message 里带服务端 code/msg）
 * @param {number} [nowMs]
 * @returns {{kind: "claimed"|"guild-not-joined"|"unknown", untilMs: number, cooldownMs: number, reason: string}}
 */
export function classifyVideoShareFailure(error, nowMs = Date.now()) {
  const text = String(error?.message || error || "");
  const untilMidnight = () => nowMs + Math.max(1, Math.ceil(getMinutesUntilDailyReset(nowMs))) * 60 * 1000;
  if (CLAIMED_FAILURE_PATTERN.test(text)) {
    const untilMs = untilMidnight();
    return { kind: "claimed", untilMs, cooldownMs: untilMs - nowMs, reason: text.slice(0, 160) };
  }
  if (GUILD_NOT_JOINED_PATTERN.test(text)) {
    const untilMs = untilMidnight();
    return { kind: "guild-not-joined", untilMs, cooldownMs: untilMs - nowMs, reason: text.slice(0, 160) };
  }
  return {
    kind: "unknown",
    untilMs: nowMs + VIDEO_SHARE_UNKNOWN_FAILURE_COOLDOWN_MS,
    cooldownMs: VIDEO_SHARE_UNKNOWN_FAILURE_COOLDOWN_MS,
    reason: text.slice(0, 160),
    // 仅数字结构化码参与递增退避；文本/超时/非数字业务 token 仍为 null，走原10分钟内存语义。
    unknownCode: extractStructuredUnknownShareCode(error),
  };
}

function terminalLedgerFailureReason(error) {
  const raw = String(error || "");
  return TERMINAL_LEDGER_FAILURE_REASONS.has(raw) || /^E[A-Z0-9]+$/.test(raw) ? raw : "unavailable";
}

function getVideoShareTerminalDayKey(nowMs) {
  if (!Number.isFinite(nowMs)) return "invalid";
  const date = new Date(nowMs);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function getVideoShareTerminalKey(shareId, nowMs) {
  return `video-share-terminal:v1:claimed:${getVideoShareTerminalDayKey(nowMs)}:${shareId}`;
}

function getLocalNextMidnightMs(nowMs) {
  const next = new Date(nowMs);
  next.setHours(24, 0, 0, 0);
  return next.getTime();
}

function logConfirmedUsageBlocked(cycle, shareId, source, reason, nowMs) {
  console.log(JSON.stringify({ step: "videoShareConfirmedUsageBlocked", cycle, shareId, source, reason, nowMs }));
}

function logVideoShareQuotaExhausted(cycle, shareId, source, quota, nowMs) {
  console.log(JSON.stringify({
    step: "videoShareQuotaExhausted", cycle, shareId, source,
    reason: quota.reason, limit: quota.limit, limitKnown: quota.limitKnown, unlimited: quota.unlimited,
    usageKnown: quota.usageKnown, usedCount: quota.usedCount, usedSource: quota.usedSource,
    recvCnt: quota.recvCnt, shareCnt: quota.shareCnt, confirmedUsedCount: quota.confirmedUsedCount,
    remaining: quota.remaining, crossDayReset: quota.crossDayReset, sameDay: quota.sameDay, nowMs,
  }));
}

function checkConfirmedUsageQuota(shareId, state, nowMs) {
  return isShareQuotaExhausted(shareId, {
    limitInfo: readShareDailyLimit(shareId, { configRows: loadShareConfigRows() }),
    nowMs,
    confirmedUsage: state.videoShareConfirmedUsage,
  });
}

function logConfirmedUsageLedger(cycle, shareId, operation, saved) {
  console.log(JSON.stringify({
    step: "videoShareConfirmedUsageLedger", cycle, shareId, operation,
    outcome: saved.persisted ? "persisted" : (saved.configured ? "memory-only" : "unconfigured"),
    reason: saved.ok ? "ok" : saved.reason,
  }));
}

function createVideoShareTerminalStore({ statePath, settingsPath, profileId, env }) {
  if (statePath !== undefined) {
    return createTerminalClaimStore({ statePath, dirName: VIDEO_SHARE_TERMINAL_LEDGER_DIR });
  }
  const resolvedProfileId = profileId ?? env?.PROFILE_ID;
  const resolvedSettingsPath = settingsPath ?? env?.PROFILE_SETTINGS_PATH;
  if (typeof resolvedProfileId !== "string" || !resolvedProfileId.trim()
    || typeof resolvedSettingsPath !== "string" || !resolvedSettingsPath.trim()) return null;
  return createTerminalClaimStore({
    settingsPath: resolvedSettingsPath,
    profileId: resolvedProfileId,
    dirName: VIDEO_SHARE_TERMINAL_LEDGER_DIR,
    env,
  });
}

export async function claimVideoShareWithThrottle(ws, gsToken, shareId, cycle, state, extra = {}, {
  id,
  clock = Date.now,
  statePath,
  settingsPath,
  profileId,
  env = process.env,
  unknownBackoffDir: unknownBackoffDirOption,
} = {}) {
  const { videoShareClaimCache, videoShareClaimCooldownUntil, videoShareUnknownBackoff } = state;
  const { videoShareConfirmedUsage } = state;
  if (!(videoShareConfirmedUsage instanceof Map)) {
    throw new TypeError("state.videoShareConfirmedUsage Map is required");
  }
  if (!(videoShareUnknownBackoff instanceof Map)) {
    throw new TypeError("state.videoShareUnknownBackoff Map is required");
  }
  const unknownBackoffDir = resolveVideoShareUnknownBackoffDir({ backoffDir: unknownBackoffDirOption, env });
  const nowMs = clock();
  const usagePrep = prepareConfirmedShareUsage(state, [shareId], nowMs, { env });
  const usageBlockedReason = usagePrep.blocked.get(Number(shareId));
  if (usageBlockedReason !== undefined) {
    logConfirmedUsageBlocked(cycle, shareId, "video-share-throttle", usageBlockedReason, nowMs);
    return { ok: false, skipped: true, blocked: true, reason: usageBlockedReason };
  }
  const confirmedQuota = checkConfirmedUsageQuota(shareId, state, nowMs);
  if (confirmedQuota.exhausted) {
    logVideoShareQuotaExhausted(cycle, shareId, "video-share-throttle", confirmedQuota, nowMs);
    return { ok: false, skipped: true, exhausted: true };
  }
  let terminalStore;
  let terminalStoreResolved = false;
  const terminalStoreForCall = () => {
    if (!terminalStoreResolved) {
      terminalStore = createVideoShareTerminalStore({ statePath, settingsPath, profileId, env });
      terminalStoreResolved = true;
    }
    return terminalStore;
  };
  // 服务端拒绝冷却优先于最小间隔：冷却内既不发请求，也不刷新最小间隔时间戳。
  let cooldownUntil = Number(videoShareClaimCooldownUntil.get(shareId) || 0);
  // 结构化未知码的持久递增退避先载入；损坏/不可读按封顶24h保守停发，到点仍允许恢复尝试。
  const hydratedBackoff = hydrateUnknownShareBackoff({
    map: videoShareUnknownBackoff, shareId, backoffDir: unknownBackoffDir, nowMs,
  });
  if (hydratedBackoff.loaded && hydratedBackoff.status === "unusable") {
    console.warn(JSON.stringify({
      step: "videoShareUnknownBackoffDegraded", cycle, shareId, reason: hydratedBackoff.reason || "unreadable",
    }));
  }
  const unknownBackoffRecord = hydratedBackoff.record;
  if (unknownBackoffRecord && nowMs < unknownBackoffRecord.untilMs) {
    cooldownUntil = Math.max(cooldownUntil, unknownBackoffRecord.untilMs);
  }
  // 跨进程终态只持久 claimed；命中当日本地日键时恢复内存冷却并走原跳过语义。
  if (!(nowMs < cooldownUntil)) {
    const store = terminalStoreForCall();
    if (store?.status === "ready" && store.has(getVideoShareTerminalKey(shareId, nowMs))) {
      cooldownUntil = Math.max(cooldownUntil, getLocalNextMidnightMs(nowMs));
      videoShareClaimCooldownUntil.set(shareId, cooldownUntil);
      console.log(JSON.stringify({
        step: "videoShareTerminalLedger",
        cycle,
        shareId,
        operation: "lookup",
        outcome: "hit",
        reason: "persisted-claimed",
        cooldownUntil,
      }));
      // 已确认终态不再是连续未知码序列；清掉过期streak，避免跨日恢复时无端跳档。
      const clearedBackoff = clearUnknownShareBackoff({ map: videoShareUnknownBackoff, shareId, backoffDir: unknownBackoffDir });
      if (!clearedBackoff.ok) {
        console.warn(JSON.stringify({ step: "videoShareUnknownBackoffClearFailed", cycle, shareId, reason: clearedBackoff.error || "clear-failed" }));
      }
    }
  }
  if (nowMs < cooldownUntil) {
    console.log(JSON.stringify({
      step: "videoShareCooldownSkip",
      shareId,
      cycle,
      cooldownUntil,
      remainingMs: cooldownUntil - nowMs,
      ...(unknownBackoffRecord && nowMs < unknownBackoffRecord.untilMs ? {
        reason: "structured-unknown-code-backoff",
        unknownCode: unknownBackoffRecord.code,
        consecutiveFailures: unknownBackoffRecord.count,
      } : {}),
    }));
    return { ok: false, skipped: true, cooldown: true, cooldownUntil };
  }
  const lastClaimedAt = videoShareClaimCache.get(shareId) || 0;
  if (nowMs - lastClaimedAt < getVideoShareMinIntervalMs()) {
    return { ok: false, skipped: true };
  }
  videoShareClaimCache.set(shareId, nowMs);
  // 领奖响应里可能带 videoDouble（shareId=11 双倍金币 buff 生效时间）。旧实现直接丢弃，
  // 导致同一轮后面的花架读到的是「本轮开始时的旧快照」——金币金额由服务端结算不受影响，
  // 但状态页/日志会把倍率显示成 1 倍。这里把响应体带出去，由调用方决定合并哪些字段。
  const values = [];
  let failure = null;
  let classifiedFailure = null;
  let classifiedAtMs = null;
  for (const { ext, idSource } of buildShareExtVariants(shareId, { id })) {
    if (values.length > 0) {
      // 同一 shareId 有多个 ext 档位（如 13）时，前一个已确认成功也可能刚好用满额度，不能继续撞。
      const quotaCheckedAtMs = clock();
      const afterSuccessQuota = checkConfirmedUsageQuota(shareId, state, quotaCheckedAtMs);
      if (afterSuccessQuota.exhausted) {
        logVideoShareQuotaExhausted(cycle, shareId, "video-share-throttle", afterSuccessQuota, quotaCheckedAtMs);
        break;
      }
    }
    const attemptAtMs = clock();
    const permit = beginConfirmedShareAttempt(state, shareId, attemptAtMs, { env });
    if (!permit.allowed) {
      logConfirmedUsageBlocked(cycle, shareId, "video-share-throttle", permit.reason, attemptAtMs);
      if (values.length === 0) return { ok: false, skipped: true, blocked: true, reason: permit.reason };
      break;
    }
    const claim = await claimShareReward({
      shareId,
      ext,
      request: (iface, args, message) => requestSync(ws, gsToken, iface, args, message),
      log: (entry) => console.log(JSON.stringify({ ...entry, idSource, cycle, ...extra })),
    });
    const outcomeAtMs = clock();
    if (claim?.ok && claim.result?.value) {
      values.push(claim.result.value);
      // 只有 claim.ok && result.value 才计数：finish 成功分支先加内存确认数，再立即把成功数落盘。
      const saved = finishConfirmedShareAttempt(state, shareId, outcomeAtMs, { success: true, env });
      logConfirmedUsageLedger(cycle, shareId, "record-success", saved);
      // 任一档位真正成功即清共享连续未知码streak；清盘失败只提示，不回滚已发生的成功结果。
      const clearedBackoff = clearUnknownShareBackoff({ map: videoShareUnknownBackoff, shareId, backoffDir: unknownBackoffDir });
      if (!clearedBackoff.ok) {
        console.warn(JSON.stringify({ step: "videoShareUnknownBackoffClearFailed", cycle, shareId, reason: clearedBackoff.error || "clear-failed" }));
      }
      // 落盘失败已设置该 shareId 的当日 guard；保持正常成功结果，不设失败冷却，只是不再尝试余下档位。
      if (!saved.ok) break;
    } else {
      if (!claim?.ok) {
        failure = claim?.error || new Error("share-claim-failed-unknown");
        classifiedAtMs = outcomeAtMs;
        classifiedFailure = classifyVideoShareFailure(failure, classifiedAtMs);
      }
      const cleared = finishConfirmedShareAttempt(state, shareId, outcomeAtMs, { success: false, env });
      logConfirmedUsageLedger(cycle, shareId, "clear-non-success", cleared);
      // 失败/未知只清 pending，绝不计成功；清 pending 写失败则停发，避免无账本就继续。
      if (!cleared.ok) break;
      // 终态是 shareId 级：首个档位已判整天不可领时立即停止余下ext，不能让本循环再撞一次。
      // 结构化未知数字码同样是 shareId 级冷却依据：首档收到后立即停发余下ext，
      // 不能等循环结束才记退避（2026-12-31 share13 实机同调用 id0/id1 各一次5201，账本只+1）。
      // 非结构化 unknown/timeout 仍保留原行为：尝试余下变体后照旧写10分钟内存冷却。
      if (classifiedFailure && (classifiedFailure.kind !== "unknown" || classifiedFailure.unknownCode)) break;
    }
  }
  if (failure) {
    const classified = classifiedFailure || classifyVideoShareFailure(failure, clock());
    const unknownRecordedAtMs = classifiedAtMs ?? clock();
    let unknownBackoff = null;
    let unknownBackoffPersistence = null;
    if (classified.kind === "unknown" && classified.unknownCode && values.length === 0) {
      const recorded = recordUnknownShareFailure({
        map: videoShareUnknownBackoff, shareId, code: classified.unknownCode, nowMs: unknownRecordedAtMs,
        backoffDir: unknownBackoffDir,
      });
      unknownBackoff = recorded.record;
      unknownBackoffPersistence = recorded.persistence;
      // 只延长本次冷却；计数按 invocation 只加一次（share13 两个 ext 同码仍只一次）。
      classified.untilMs = unknownBackoff.untilMs;
      classified.cooldownMs = Math.max(0, unknownBackoff.untilMs - unknownRecordedAtMs);
      if (unknownBackoffPersistence === "failed") {
        console.warn(JSON.stringify({
          step: "videoShareUnknownBackoffPersistenceFailed", cycle, shareId,
          consecutiveFailures: unknownBackoff.count, untilMs: unknownBackoff.untilMs, reason: recorded.error || "write-failed",
        }));
      }
    } else if (classified.kind !== "unknown" || values.length > 0) {
      const clearedBackoff = clearUnknownShareBackoff({ map: videoShareUnknownBackoff, shareId, backoffDir: unknownBackoffDir });
      if (!clearedBackoff.ok) {
        console.warn(JSON.stringify({ step: "videoShareUnknownBackoffClearFailed", cycle, shareId, reason: clearedBackoff.error || "clear-failed" }));
      }
    }
    videoShareClaimCooldownUntil.set(shareId, classified.untilMs);
    console.log(JSON.stringify({
      step: "videoShareClaimCooldown",
      shareId,
      cycle,
      kind: classified.kind,
      cooldownMs: classified.cooldownMs,
      untilMs: classified.untilMs,
      reason: classified.reason,
      ...(unknownBackoff ? {
        unknownCode: classified.unknownCode,
        consecutiveFailures: unknownBackoff.count,
        persisted: unknownBackoffPersistence === "persisted",
        backoffPersistence: unknownBackoffPersistence,
      } : {}),
    }));
    if (classified.kind === "claimed") {
      const recordedAtMs = classifiedAtMs ?? clock();
      const store = terminalStoreForCall();
      if (!store) {
        console.log(JSON.stringify({
          step: "videoShareTerminalLedger",
          cycle,
          shareId,
          operation: "record",
          outcome: "memory-only",
          reason: "profile-unavailable",
        }));
      } else {
        let saved;
        try {
          saved = store.record(getVideoShareTerminalKey(shareId, recordedAtMs), { nowMs: recordedAtMs });
        } catch {
          saved = { ok: false, error: "write-failed" };
        }
        console.log(JSON.stringify({
          step: "videoShareTerminalLedger",
          cycle,
          shareId,
          operation: "record",
          outcome: saved.ok ? "persisted" : "memory-only",
          reason: saved.ok ? "ok" : terminalLedgerFailureReason(saved.error),
        }));
      }
    }
  }
  return { ok: true, skipped: false, values, failure };
}

/**
 * A：通用分享/视频奖励（gs.usr.share）。
 *
 * 每次调用只发「本轮开启」的入口，逐个领取：
 *   - 账号设置 7 项任一为 true 就发对应 shareId（9/10/11/13/14）；
 *   - 商城礼包（8/15）走 claimFreeGiftbags 的礼包逻辑，不在本函数里发；
 *   - 旧 env 兜底：AUTO_CLAIM_VIDEO_SHARE=1 时按 AUTO_CLAIM_SHARE_IDS 追加（向后兼容）。
 * 同一 shareId 的最小间隔由 AUTO_CLAIM_SHARE_INTERVAL_MS 控制（默认 60s），失败只记日志。
 */
export async function claimConfiguredVideoShares(ws, gsToken, cycle, options = {}, state) {
  const { videoShareConfirmedUsage } = state;
  if (!(videoShareConfirmedUsage instanceof Map)) {
    throw new TypeError("state.videoShareConfirmedUsage Map is required");
  }
  try {
    const { resolved, enabled } = options.videoRewardSettings
      || readVideoRewardAutomationSettings();
    const syncForGate = options.syncValue || null;
    // 账号设置驱动的 shareId 列表（13/14 的 ext.id 由 buildShareExtVariants 补齐）。
    const targets = [];
    for (const [settingKey, entry] of Object.entries(VIDEO_REWARD_SETTING_ENTRIES)) {
      if (entry.kind !== "share") continue;
      if (!enabled[settingKey]) continue;
      // 双倍金币（share 11）是 buff，不是一次性道具：active 时即使只剩几秒也不提前续，
      // 当前服务端对 active 期续期回 $dataErr；只在到期或状态未知时走后续有冷却的重试。
      const decisionAtMs = Date.now();
      if (entry.shareId === VIDEO_SHARE_IDS.doubleCoin && !shouldClaimDoubleGoldVideo(syncForGate, decisionAtMs)) {
        const remaining = getDoubleGoldStatus(syncForGate, decisionAtMs).remainingMs;
        console.log(JSON.stringify({
          step: "videoShareDoubleGoldSkipped",
          cycle,
          remainingMs: remaining,
          reason: "buff-active-wait-expiry",
        }));
        continue;
      }
      targets.push({
        shareId: entry.shareId,
        settingKey,
        source: resolved[settingKey]?.source || "default",
      });
    }
    // 旧 env 兜底：仅当总开关打开时追加（且去掉 order-state 已覆盖的 5/19/34）。
    if (isVideoShareEnabled()) {
      const { targets: legacyTargets, filtered } = getLegacyShareIdTargets();
      if (filtered.length) {
        console.log(JSON.stringify({
          step: "videoShareOrderStateOwnedFiltered",
          cycle,
          filtered,
          reason: "5/19/34 已由 order-state 每日领取覆盖，避免重复扣额度",
        }));
      }
      for (const shareId of legacyTargets) {
        if (targets.some((target) => target.shareId === shareId)) continue;
        targets.push({ shareId, settingKey: null, source: "env" });
      }
    }
    // AUTO_CLAIM_SHARE_EXT_ID：给需要 id 的 shareId（13 的 receiveIdx 等）显式指定 id。
    const rawExtraId = Number(process.env.AUTO_CLAIM_SHARE_EXT_ID);
    const extraShareId = Number.isInteger(rawExtraId) ? rawExtraId : undefined;
    // 只把「双倍金币 buff 生效时间」带回去给同轮后续模块（花架）用，不合并整个响应体：
    // 具体金额/道具已经由服务端结算，这里只需要让状态展示跟上，避免误合并 itemAddChg。
    let videoDouble = null;
    // 每日额度门控（用户原话：「发过了就不要再发一次，不然就要被服务器当做异常处理了」）：
    // 水车 6 次/天、珍珠 2 次/天用完后，旧实现仍每 60 秒重发一次（一天几百个无效请求，
    // 服务端持续回业务错误）。这里在发请求前读同步包 shareTot + 本进程已确认成功次数，
    // 与 c_share.limit 比较；用尽即跳过。商城礼包（8/15）不在本函数，见下面礼包门控。
    // 进程刚启动/跨轮前先恢复当日已确认成功数；坏账本/pending 只拦对应 shareId。
    const quotaNowMs = Date.now();
    const usagePrep = prepareConfirmedShareUsage(state, targets.map((target) => target.shareId), quotaNowMs, { env: process.env });
    for (const [shareId, reason] of usagePrep.blocked) {
      logConfirmedUsageBlocked(cycle, shareId, "configured-video-shares", reason, quotaNowMs);
    }
    const quotaTargets = targets.filter((target) => !usagePrep.blocked.has(Number(target.shareId)));
    const quotaPlan = buildShareQuotaPlan(quotaTargets, {
      syncValue: syncForGate,
      configRows: loadShareConfigRows(),
      nowMs: Date.now(),
      confirmedUsage: videoShareConfirmedUsage,
    });
    for (const entry of quotaPlan.logs) console.log(JSON.stringify({ ...entry, cycle }));
    for (const { shareId, settingKey, source } of quotaPlan.allowed) {
      // 最小间隔由 claimVideoShareWithThrottle 统一保证（与 A+ 共享缓存）；
      // 13/14 的 ext.id 也由它通过 buildShareExtVariants 补齐：
      //   13 => id = receiveIdx，0/1 两个档位都试；14 => id = 1（客户端写死）。
      const claim = await claimVideoShareWithThrottle(ws, gsToken, shareId, cycle, state, {
        settingKey,
        settingSource: source,
      }, { id: extraShareId });
      for (const value of claim?.values || []) {
        if (value?.videoDouble && typeof value.videoDouble === "object") {
          videoDouble = { ...(videoDouble || {}), ...value.videoDouble };
        }
      }
    }
    return videoDouble ? { videoDouble } : null;
  } catch (error) {
    console.warn(JSON.stringify({
      step: "videoShareCycleFailed",
      cycle,
      message: String(error?.message || error),
    }));
  }
}
