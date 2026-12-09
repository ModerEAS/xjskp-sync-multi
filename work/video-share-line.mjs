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
import { remainingMs } from "./automation-session-ws.mjs";
import { DOUBLE_GOLD_RENEW_LEAD_MS } from "./automation-settings-defaults.mjs";
import {
  getVideoShareMinIntervalMs,
  readVideoRewardAutomationSettings,
  shouldClaimDoubleGoldVideo,
} from "./automation-settings-readers.mjs";
import { requestSync } from "./game-protocol-gateway.mjs";
import { getDoubleGoldStatus } from "./garden-resource-status.mjs";
import { getLegacyShareIdTargets } from "./garden-share-reward-line.mjs";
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
export async function claimVideoShareWithThrottle(ws, gsToken, shareId, cycle, state, extra = {}, { id } = {}) {
  const { videoShareClaimCache } = state;
  const nowMs = Date.now();
  const lastClaimedAt = videoShareClaimCache.get(shareId) || 0;
  if (nowMs - lastClaimedAt < getVideoShareMinIntervalMs()) {
    return { ok: false, skipped: true };
  }
  videoShareClaimCache.set(shareId, nowMs);
  // 领奖响应里可能带 videoDouble（shareId=11 双倍金币 buff 生效时间）。旧实现直接丢弃，
  // 导致同一轮后面的花架读到的是「本轮开始时的旧快照」——金币金额由服务端结算不受影响，
  // 但状态页/日志会把倍率显示成 1 倍。这里把响应体带出去，由调用方决定合并哪些字段。
  const values = [];
  for (const { ext, idSource } of buildShareExtVariants(shareId, { id })) {
    const claim = await claimShareReward({
      shareId,
      ext,
      request: (iface, args, message) => requestSync(ws, gsToken, iface, args, message),
      log: (entry) => console.log(JSON.stringify({ ...entry, idSource, cycle, ...extra })),
    });
    if (claim?.ok && claim.result?.value) values.push(claim.result.value);
  }
  return { ok: true, skipped: false, values };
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
  try {
    const { resolved, enabled } = options.videoRewardSettings
      || readVideoRewardAutomationSettings();
    const syncForGate = options.syncValue || null;
    // 账号设置驱动的 shareId 列表（13/14 的 ext.id 由 buildShareExtVariants 补齐）。
    const targets = [];
    for (const [settingKey, entry] of Object.entries(VIDEO_REWARD_SETTING_ENTRIES)) {
      if (entry.kind !== "share") continue;
      if (!enabled[settingKey]) continue;
      // 双倍金币（share 11）是 buff，不是一次性道具：只在「未开启」或「剩余不足续期提前量」时补，
      // 否则每 60s 无脑重发会烧穿 c_share[11].limit=999（约 16.6 小时就耗尽 → 当天剩余时段断档）。
      if (entry.shareId === VIDEO_SHARE_IDS.doubleCoin && !shouldClaimDoubleGoldVideo(syncForGate)) {
        const remaining = getDoubleGoldStatus(syncForGate, Date.now()).remainingMs;
        console.log(JSON.stringify({
          step: "videoShareDoubleGoldSkipped",
          cycle,
          remainingMs: remaining,
          renewLeadMs: DOUBLE_GOLD_RENEW_LEAD_MS,
          reason: "buff-remaining-above-renew-lead",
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
    // 服务端持续回业务错误）。这里在发请求前先读同步包 shareTot.recvCnt + c_share.limit，
    // 用尽即跳过；商城礼包（8/15）不在本函数，见下面的礼包门控。
    const quotaPlan = buildShareQuotaPlan(targets, {
      syncValue: syncForGate,
      configRows: loadShareConfigRows(),
      nowMs: Date.now(),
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
