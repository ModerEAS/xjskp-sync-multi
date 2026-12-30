// 免费礼包线：商城礼包看视频免费领元宝（shareId 8）/ 水滴（shareId 15）。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（DI-5 批），除一个局部变量改名外逻辑零改动。
// ⚠️ 本模块不含模块级可变状态：进程内冷却表 freeGiftbagCache 与「enter 结构只打一次」标志
//    freeGiftbagEnterKeysLogged 都由调用方通过 state 注入（见 docs/specs/2026-12-09-dryrun-state-di/spec.md）。
//    结构化未知数字码（如无官方文案的5201）另经 video-share-unknown-backoff.mjs 的按shareId持久退避；
//    原shop级 freeGiftbagCache 冷却保留并作为下限，enter请求节奏不变。
//    state 不给默认值，漏传当场 TypeError；解构写在 try 之前（第 6 条硬规矩），否则会被本函数的 catch 吞掉。
//
// 改名说明：函数体内原本有个局部变量存 gs.shopGiftbag.enter 的返回体，与本模块新加的 state 形参同名会直接语法错，
//    已改名为 enterState（语义更准）。除这一处改名，其余逐字未动。

import {
  checkVideoShareQuota,
  loadShareConfigRows,
  loadShopGiftbagConfigRows,
} from "./automation-config-cache.mjs";
import { readVideoRewardAutomationSettings } from "./automation-settings-readers.mjs";
import { requestSync } from "./game-protocol-gateway.mjs";
import {
  SHOP_GIFTBAG_IFACES,
  buildShareQuotaPlan,
  claimFreeGiftbag,
  collectFreeGiftbags,
  isFreeGiftbag,
} from "./video-reward.mjs";
import {
  clearUnknownShareBackoff,
  extractStructuredUnknownShareCode,
  hydrateUnknownShareBackoff,
  recordUnknownShareFailure,
  resolveVideoShareUnknownBackoffDir,
} from "./video-share-unknown-backoff.mjs";

/**
 * C：免费元宝/水滴礼包。
 *
 * 修正（2026-12-08）：清单来源是静态表 c_shop_giftbag，**不是** gs.shopGiftbag.enter 的返回体。
 * 客户端 getContentList 用 mo.D.each("c_shop_giftbag", ...) 现算列表；
 * enter 只返回 G.IShopGiftbag = { uid, dRecord, wRecord, mRecord, tRecord,
 *   buyTimeRecord, rTime, uTime, cTime }，没有 contentList/shopTmp（旧实现读它必然拿到空列表）。
 * 领取入口：UT.share(row.shareId, {opType:1, id:row.id})，即
 * gs.usr.share { shareId, ext:{opType:1, id: shopId} }（不走付费分支 gs.shopGiftbag.buy）。
 *
 * 限次/冷却：dRecord[shopId] 记今日已领次数（rTime 非今天按 0 计），
 *   buyTimeRecord[shopId] + c_shop_giftbag.cd 秒判冷却；解析不了按「未知」保守跳过。
 * 开关 AUTO_CLAIM_FREE_GIFTBAG=1，默认关闭。
 */
export async function claimFreeGiftbagsOnce(ws, gsToken, cycle, options = {}, state) {
  const { freeGiftbagCache, freeGiftbagEnterKeysLogged } = state;
  if (!(state.videoShareUnknownBackoff instanceof Map)) {
    throw new TypeError("state.videoShareUnknownBackoff Map is required");
  }
  const env = options.env || process.env;
  const clock = options.clock || Date.now;
  const requestSyncImpl = options.requestSync || requestSync;
  // 测试可注入临时目录，生产默认由该worker的PROFILE_SETTINGS_PATH/PROFILE_ID派生；都没有则仅内存退避。
  const unknownBackoffDir = resolveVideoShareUnknownBackoffDir({
    backoffDir: options.unknownBackoffDir, env,
  });
  try {
    const { resolved, enabled } = options.videoRewardSettings
      || readVideoRewardAutomationSettings();
    const shareConfigRows = options.shareConfigRows || loadShareConfigRows();
    const shopGiftbagConfigRows = options.shopGiftbagConfigRows || loadShopGiftbagConfigRows();
    // 商城礼包按 shareId 分流：8=元宝（claimShopGiftbagYuanbaoVideo）、15=水滴（claimShopGiftbagWaterVideo）。
    // 两者都没开且没有 env 兜底时直接跳过，连 enter 请求都不发（默认关闭 => 零请求）。
    const enabledGiftbagShareIds = new Set();
    if (enabled.claimShopGiftbagYuanbaoVideo) enabledGiftbagShareIds.add(8);
    if (enabled.claimShopGiftbagWaterVideo) enabledGiftbagShareIds.add(15);
    const legacyFreeGiftbagMode = String(env.AUTO_CLAIM_FREE_GIFTBAG || "") === "1";
    if (!enabledGiftbagShareIds.size && !legacyFreeGiftbagMode) {
      return;
    }
    // 每日额度门控（c_share[8].limit=20 / c_share[15].limit=10，实解值）：用尽的 shareId 直接不领；
    // 两个都用尽时连 gs.shopGiftbag.enter 都不发（enter 本身也是一次请求）。
    const giftbagQuotaPlan = buildShareQuotaPlan(
      [...enabledGiftbagShareIds].map((shareId) => ({ shareId })),
      { syncValue: options.syncValue || null, configRows: shareConfigRows, nowMs: clock() },
    );
    for (const entry of giftbagQuotaPlan.logs) {
      console.log(JSON.stringify({ ...entry, cycle, source: "shop-giftbag-share" }));
    }
    for (const blocked of giftbagQuotaPlan.blocked) enabledGiftbagShareIds.delete(blocked.shareId);
    if (!enabledGiftbagShareIds.size && !legacyFreeGiftbagMode) return;
    // enter 前只看新持久未知退避：本轮启用且未被额度门控的 shareIds 中，只有静态配置里确实存在免费礼包候选的才进入判定。
    // 仅有账户开关、却从未有对应真实候选的share（如实机15只有开关无礼包行）不能要求它“可行动”；候选集合来自已读取配置、不发请求。
    // 普通shop缓存、普通额度门控、非结构化网络失败都不能单独作为跳过enter的依据；legacy env可扩大候选范围，保守不套用。
    const configuredFreeGiftbagShareIds = new Set();
    for (const row of Array.isArray(shopGiftbagConfigRows) ? shopGiftbagConfigRows : []) {
      if (!isFreeGiftbag(row)) continue;
      const shopId = Number(row?.id);
      if (!Number.isInteger(shopId) || shopId <= 0) continue;
      configuredFreeGiftbagShareIds.add(Number(row.shareId));
    }
    const actualGiftbagShareIds = [...enabledGiftbagShareIds]
      .filter((shareId) => configuredFreeGiftbagShareIds.has(shareId))
      .sort((left, right) => left - right);
    // 零个实际启用候选不构成“全部退避”的证明（缺配置/只有未启用候选时保留旧enter探测，且绝不越权领取）。
    if (!legacyFreeGiftbagMode && actualGiftbagShareIds.length > 0) {
      const enterGateAtMs = clock();
      const backoffEntries = [];
      let allEnabledSharesBackedOff = true;
      for (const shareId of actualGiftbagShareIds) {
        const hydrated = hydrateUnknownShareBackoff({
          map: state.videoShareUnknownBackoff, shareId, backoffDir: unknownBackoffDir, nowMs: enterGateAtMs,
        });
        if (hydrated.loaded && hydrated.status === "unusable") {
          console.warn(JSON.stringify({
            step: "videoShareUnknownBackoffDegraded", cycle, shareId, source: "freeGiftbagPreEnter",
            reason: hydrated.reason || "unreadable",
          }));
        }
        const record = hydrated.record;
        if (record && enterGateAtMs < record.untilMs) backoffEntries.push({ shareId, untilMs: record.untilMs });
        else allEnabledSharesBackedOff = false;
      }
      if (allEnabledSharesBackedOff) {
        const earliestUntilMs = Math.min(...backoffEntries.map((entry) => entry.untilMs));
        console.log(JSON.stringify({
          step: "freeGiftbagEnterSkipped",
          cycle,
          reason: "all-enabled-shares-structured-unknown-backoff",
          shareIds: backoffEntries.map((entry) => entry.shareId),
          earliestUntilMs,
          remainingMs: earliestUntilMs - enterGateAtMs,
        }));
        return;
      }
    }
    let enterState;
    try {
      const enter = await requestSyncImpl(ws, gsToken, SHOP_GIFTBAG_IFACES.enter, {}, "shop giftbag enter failed");
      enterState = enter.value || {};
    } catch (error) {
      console.warn(JSON.stringify({
        step: "freeGiftbagEnterFailed",
        cycle,
        message: String(error?.message || error),
      }));
      return;
    }
    // 受控调试日志：只打一次真实 key 列表，便于以后排查 enter 结构变化。
    if (!freeGiftbagEnterKeysLogged.value && enterState && typeof enterState === "object") {
      freeGiftbagEnterKeysLogged.value = true;
      console.log(JSON.stringify({
        step: "freeGiftbagEnterKeys",
        cycle,
        keys: Object.keys(enterState),
        dRecord: enterState.dRecord ?? null,
        buyTimeRecord: enterState.buyTimeRecord ?? null,
        rTime: enterState.rTime ?? null,
      }));
    }
    const configRows = shopGiftbagConfigRows;
    if (!configRows.length) {
      console.warn(JSON.stringify({
        step: "freeGiftbagConfigMissing",
        cycle,
        reason: "c_shop_giftbag 静态配置缺失或解码为空",
      }));
      return;
    }
    const nowMs = clock();
    const bags = collectFreeGiftbags(enterState, { configRows, nowMs });
    // 只有本轮开启的分支才领：8 元宝走 claimShopGiftbagYuanbaoVideo、15 水滴走 claimShopGiftbagWaterVideo。
    // env 兜底（AUTO_CLAIM_FREE_GIFTBAG=1）保持旧行为：不限 shareId，全部可领礼包都试。
    const legacyGiftbagEnabled = String(env.AUTO_CLAIM_FREE_GIFTBAG || "") === "1";
    const freeBags = bags.filter((bag) => (
      bag.claimable
      && (legacyGiftbagEnabled || enabledGiftbagShareIds.has(Number(bag.shareId)))
    ));
    console.log(JSON.stringify({
      step: "freeGiftbagPlan",
      cycle,
      candidateCount: bags.length,
      claimableCount: freeBags.length,
      candidates: bags.map((bag) => ({
        shopId: bag.shopId,
        shareId: bag.shareId,
        yuanbao: bag.yuanbao,
        dailyLimit: bag.dailyLimit,
        claimedToday: bag.claimedToday,
        remaining: bag.remaining,
        recordUnknown: bag.recordUnknown,
        cdRemainingSeconds: bag.cdRemainingSeconds,
        claimable: bag.claimable,
      })),
    }));
    if (!freeBags.length) return;
    for (const bag of freeBags) {
      // 每日额度门控：c_share[bag.shareId].limit 用完后不再发 share 请求（对 env 兜底模式同样生效）。
      const bagQuota = checkVideoShareQuota(bag.shareId, options.syncValue, nowMs);
      if (bagQuota.exhausted) {
        console.log(JSON.stringify({
          step: "videoShareQuotaExhausted",
          cycle,
          shareId: bag.shareId,
          shopId: bag.shopId,
          source: "shop-giftbag-share",
          reason: bagQuota.reason,
          limit: bagQuota.limit,
          usedCount: bagQuota.usedCount,
          remaining: bagQuota.remaining,
          crossDayReset: bagQuota.crossDayReset,
          nowMs,
        }));
        continue;
      }
      // 进程内兜底：同一进程内不重复领取同一个礼包，直到 cd 过去。
      const rec = freeGiftbagCache.get(bag.shopId) || { lastAt: 0 };
      const cdMs = (bag.cdSeconds || 7200) * 1000;
      if (nowMs - rec.lastAt < cdMs) continue;
      // 礼包8/15的失败此前只靠进程内shop级缓存；结构化未知码叠加共享shareId级持久退避（现有cd为下限）。
      const hydratedBackoff = hydrateUnknownShareBackoff({
        map: state.videoShareUnknownBackoff, shareId: bag.shareId, backoffDir: unknownBackoffDir, nowMs,
      });
      if (hydratedBackoff.loaded && hydratedBackoff.status === "unusable") {
        console.warn(JSON.stringify({
          step: "videoShareUnknownBackoffDegraded", cycle, shareId: bag.shareId, shopId: bag.shopId,
          reason: hydratedBackoff.reason || "unreadable",
        }));
      }
      const unknownBackoff = hydratedBackoff.record;
      if (unknownBackoff && nowMs < unknownBackoff.untilMs) {
        console.log(JSON.stringify({
          step: "videoShareUnknownBackoffSkip", cycle, shareId: bag.shareId, shopId: bag.shopId,
          untilMs: unknownBackoff.untilMs, remainingMs: unknownBackoff.untilMs - nowMs,
          consecutiveFailures: unknownBackoff.count, reason: "structured-unknown-code-backoff",
        }));
        continue;
      }
      freeGiftbagCache.set(bag.shopId, { lastAt: nowMs });
      const claimResult = await claimFreeGiftbag({
        shopId: bag.shopId,
        shareId: bag.shareId,
        request: (iface, args, message) => requestSyncImpl(ws, gsToken, iface, args, message),
        log: (entry) => console.log(JSON.stringify({
          ...entry,
          yuanbao: bag.yuanbao,
          dailyLimit: bag.dailyLimit,
          claimedToday: bag.claimedToday,
          cycle,
        })),
      });
      if (claimResult?.ok) {
        const cleared = clearUnknownShareBackoff({
          map: state.videoShareUnknownBackoff, shareId: bag.shareId, backoffDir: unknownBackoffDir,
        });
        if (!cleared.ok) {
          console.warn(JSON.stringify({ step: "videoShareUnknownBackoffClearFailed", cycle, shareId: bag.shareId, shopId: bag.shopId, reason: cleared.error || "clear-failed" }));
        }
      } else if (claimResult?.ok === false) {
        const unknownCode = extractStructuredUnknownShareCode(claimResult.error);
        if (unknownCode) {
          const recorded = recordUnknownShareFailure({
            map: state.videoShareUnknownBackoff, shareId: bag.shareId, code: unknownCode, nowMs,
            backoffDir: unknownBackoffDir, minimumUntilMs: nowMs + cdMs,
          });
          if (recorded.persistence === "failed") {
            console.warn(JSON.stringify({
              step: "videoShareUnknownBackoffPersistenceFailed", cycle, shareId: bag.shareId, shopId: bag.shopId,
              consecutiveFailures: recorded.record.count, untilMs: recorded.record.untilMs, reason: recorded.error || "write-failed",
            }));
          }
          console.log(JSON.stringify({
            step: "videoShareUnknownBackoff", cycle, shareId: bag.shareId, shopId: bag.shopId,
            unknownCode, consecutiveFailures: recorded.record.count, untilMs: recorded.record.untilMs,
            cooldownMs: recorded.record.untilMs - nowMs, persisted: recorded.persistence === "persisted",
            backoffPersistence: recorded.persistence,
          }));
        }
      }
    }
  } catch (error) {
    console.warn(JSON.stringify({
      step: "freeGiftbagCycleFailed",
      cycle,
      message: String(error?.message || error),
    }));
  }
}
