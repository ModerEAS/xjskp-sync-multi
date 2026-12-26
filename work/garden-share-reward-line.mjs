// 分享奖励线：升级弹窗分享、首次制作花艺品分享、旧 env shareId 兜底清单。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（第三步第 12 批），逻辑零改动。
// ⚠️ 不含模块级可变状态（见 progress.md 第 3 批）。
// ℹ️ 原文件里「升级弹窗」那段 JSDoc 排在「花艺品首分享」JSDoc 上方（早前多次编辑留下的顺序），
//    本批按原字节整段搬运、未调整顺序，避免改动注释文本。

import { requestSync } from "./game-protocol-gateway.mjs";
import { mergeGameSync } from "./garden-state.mjs";
import { readProfileAutomationSettings } from "./automation-settings-normalize.mjs";
import { summarizeAccountLevel } from "./automation-config-cache.mjs";
import { getFlowerArtFirstShareDailyLimit } from "./automation-settings-readers.mjs";
import { getCultivationShareDailyLimit } from "./automation-settings-readers.mjs";
import {
  FLOWER_ART_FIRST_SHARE_SETTING_KEY,
  maybeClaimFlowerArtFirstShareReward,
  resolveFlowerArtFirstShareRewardStatePath,
} from "./flower-art-first-share-reward.mjs";
import {
  CULTIVATION_SHARE_SETTING_KEY,
  maybeClaimCultivationShareReward,
} from "./cultivation-share-reward.mjs";
import {
  buildLevelUpShareRewardReminder,
  LEVEL_UP_SHARE_SETTING_KEY,
  maybeClaimLevelUpShareReward,
  resolveLevelUpShareRewardStatePath,
} from "./level-up-share-reward.mjs";
import { parseShareIdList, VIDEO_SHARE_IDS } from "./video-reward.mjs";

/** 旧 env 清单（AUTO_CLAIM_SHARE_IDS）仍然允许追加 shareId，作为账号设置缺省时的兜底 */
export function getLegacyShareIdTargets() {
  const targets = parseShareIdList(process.env.AUTO_CLAIM_SHARE_IDS || "");
  // D2：5/19/34 已由 order-state 链路的每日领取覆盖，这里硬过滤掉，避免两边抢额度。
  const orderStateOwned = new Set([
    VIDEO_SHARE_IDS.orderResident,
    VIDEO_SHARE_IDS.orderResident7,
    VIDEO_SHARE_IDS.orderResident8,
  ]);
  return {
    targets: targets.filter((shareId) => !orderStateOwned.has(shareId)),
    filtered: targets.filter((shareId) => orderStateOwned.has(shareId)),
  };
}

/**
 * 升级弹窗分享奖励的一轮入口（默认关闭）。
 *
 * 证据与风险见 work/level-up-share-reward.mjs 头部注释：
 *   - c_share[4] = 元宝5 + 水滴5 + 金币1000，limitType=1 按天重置；
 *   - 客户端唯一入口是升级弹窗 PUsrLvlUpDlg._tap_btn_share → UT.share(4,{opType:2,id:lvl})，
 *     PC 上 shareVideoConv 把 opType 2→1，净请求即 gs.usr.share {shareId:4,ext:{opType:1,id}}；
 *   - 9905 实机 2026-12-08：不在弹窗内、距真实升级 26 小时仍**真实发奖**（元宝 472→477、
 *     金币 34452→35452）；但历史等级 id=7 再发**静默不发奖**，说明服务端按「当前等级」一次性发放。
 *
 * 因此本函数只做「观察到等级从 N 涨到 M → 领 M 这一份」，绝不补历史等级。
 */
/**
 * 首次制作花艺品分享奖励的一轮入口（默认开启）。
 *
 * 触发粒度：**按 artId（花艺品）**，不是按花瓶、不是按件。证据：
 *   - c_flowerVase 130 行全部带 shareId:6（每种花瓶都指向同一个分享配置）；
 *   - 客户端 PFlowerArtFinishDlg._tap_btn_share / _tap_btn_ad：
 *     `var n={opType:2,id:o}; e.UT.share(6,n,...)`，o = d.artId ⇒ ext.id = artId；
 *   - 弹窗条件 `-1 == (flowerArtCtrl.d.sRecvList||[]).indexOf(artId) && (isCanShare(6)||isCanAd(6))`
 *     ⇒ 只有该 artId 还没领过才弹。
 *
 * 账本：同步包 flowerArtTot.flowerArt = {exp, makeList, sRecvList}，
 *   makeList = 已制作过的 artId、sRecvList = 服务端「首次分享奖励已领」账本，
 *   因此**可以直接判定哪些 artId 还没领**（不用盲发）。
 *
 * 四道闸（见 work/flower-art-first-share-reward.mjs）：
 *   1) 账本未知（同步包没有 makeList）→ 不发；
 *   2) 设置显式 false → 不发；
 *   3) 单轮最多 1 次请求；每天最多 5 次（AUTO_FLOWER_ART_SHARE_DAILY_LIMIT 可调）；
 *   4) 两阶段落盘：发请求前先写 pending，请求中崩溃 → 下次只记「结果未知」，绝不重发。
 */

export async function maybeFlowerArtFirstShareRewardAction(ws, gsToken, syncValue, cycle) {
  try {
    const settings = readProfileAutomationSettings();
    // 缺省即开启，只有显式 false 才关闭（与 normalize 同口径）。
    if (settings[FLOWER_ART_FIRST_SHARE_SETTING_KEY] === false) return;
    const result = await maybeClaimFlowerArtFirstShareReward({
      request: (iface, args, message) => requestSync(ws, gsToken, iface, args, message),
      settings,
      sync: syncValue,
      profileId: process.env.PROFILE_ID || null,
      statePath: resolveFlowerArtFirstShareRewardStatePath({
        settingsPath: process.env.PROFILE_SETTINGS_PATH || null,
        profileId: process.env.PROFILE_ID || null,
      }),
      dailyLimit: getFlowerArtFirstShareDailyLimit(),
      log: (entry) => console.log(JSON.stringify({ ...entry, cycle })),
      warn: (entry) => console.warn(JSON.stringify({ ...entry, cycle })),
    });
    // 只在真的发出去一次时打提醒，避免每天刷同一条日志。
    if (result.action === "claim" && result.reminder) {
      console.log(JSON.stringify({
        step: "flowerArtFirstShareRewardReminder",
        cycle,
        artId: result.artId,
        text: result.reminder,
      }));
    }
  } catch (error) {
    console.warn(JSON.stringify({
      step: "flowerArtFirstShareRewardCycleFailed",
      cycle,
      message: String(error?.message || error),
    }));
  }
}

/**
 * 培育成功分享奖励的一轮入口（c_share[7]；2026-12-21 实机验证通过后**默认开启**，只有显式 false 才不发）。
 * 证据与约束见 work/cultivation-share-reward.mjs 头部注释与 docs/specs/2026-12-21-cultivation-share/plan.md：
 *   - 候选 = cultivateTot.cultivateMap 里 status=2 且 isRecvShareRwd=0 的已培育花（含历史已培育未领的）；
 *   - 单轮最多 1 次、每天最多 3 次（AUTO_CULTIVATION_SHARE_DAILY_LIMIT 可调）、失败冷却 30 分钟；
 *   - 账本未知/开关未显式 true 一律零请求；两阶段落盘，pending 恢复与任何尝试过的花绝不重发。
 * 本函数只负责分享奖励，不调用培育领取接口（cultivate.recv；培育线是另一件事）。
 */
export async function maybeCultivationShareRewardAction(ws, gsToken, syncValue, cycle, automationState = null) {
  const at = new Date().toISOString();
  try {
    const settings = readProfileAutomationSettings();
    const result = await maybeClaimCultivationShareReward({
      request: (iface, args, message) => requestSync(ws, gsToken, iface, args, message),
      settings,
      sync: syncValue,
      profileId: process.env.PROFILE_ID || null,
      statePath: process.env.CULTIVATION_SHARE_STATE_PATH || undefined,
      settingsPath: process.env.PROFILE_SETTINGS_PATH || null,
      dailyLimit: getCultivationShareDailyLimit(),
      log: (entry) => console.log(JSON.stringify({ ...entry, cycle })),
      warn: (entry) => console.warn(JSON.stringify({ ...entry, cycle })),
    });
    const round = { ...result, at, cycle };
    if (automationState && typeof automationState === "object") {
      automationState.cultivationShareReward = round;
    }
    if (result.action === "recover" || (result.action === "claim" && result.awarded === false)) {
      console.warn(JSON.stringify({
        step: "cultivationShareRewardNeedsAttention",
        cycle,
        action: result.action,
        reason: result.reason,
        flowerId: result.flowerId,
        error: result.error,
      }));
    }
    return round;
  } catch (error) {
    const message = String(error?.message || error);
    console.warn(JSON.stringify({ step: "cultivationShareRewardCycleFailed", cycle, message }));
    if (automationState && typeof automationState === "object") {
      automationState.cultivationShareReward = {
        action: "error",
        reason: "cycle-failed",
        error: message,
        flowerId: null,
        awarded: null,
        responseKeys: null,
        at,
        cycle,
      };
    }
    return null;
  }
}

export async function maybeLevelUpShareRewardAction(ws, gsToken, syncValue, cycle) {
  try {
    const settings = readProfileAutomationSettings();
    if (settings[LEVEL_UP_SHARE_SETTING_KEY] !== true) return;
    const observedLevel = Number(summarizeAccountLevel(syncValue)?.level);
    if (!Number.isSafeInteger(observedLevel) || observedLevel <= 0) return;
    const result = await maybeClaimLevelUpShareReward({
      request: (iface, args, message) => requestSync(ws, gsToken, iface, args, message),
      settings,
      observedLevel,
      profileId: process.env.PROFILE_ID || null,
      statePath: resolveLevelUpShareRewardStatePath({
        settingsPath: process.env.PROFILE_SETTINGS_PATH || null,
        profileId: process.env.PROFILE_ID || null,
      }),
      log: (entry) => console.log(JSON.stringify({ ...entry, cycle })),
      warn: (entry) => console.warn(JSON.stringify({ ...entry, cycle })),
    });
    const responseValue = result?.responseValue;
    const hasAwardSnapshot = result?.awarded === true
      && responseValue && typeof responseValue === "object" && !Array.isArray(responseValue)
      && responseValue.$usrTot && typeof responseValue.$usrTot === "object" && !Array.isArray(responseValue.$usrTot);
    const mergedSyncValue = hasAwardSnapshot
      ? mergeGameSync(syncValue, responseValue)
      : null;
    // 只在真的领到时打提醒，避免另一条「刚升级但设置关闭」的路径每天刷同一条日志。
    if (result.action === "claim" && result.reminder) {
      console.log(JSON.stringify({
        step: "levelUpShareRewardReminder",
        cycle,
        level: result.level,
        text: result.reminder || buildLevelUpShareRewardReminder(result.level),
      }));
    }
    if (mergedSyncValue) return { syncValue: mergedSyncValue };
  } catch (error) {
    console.warn(JSON.stringify({
      step: "levelUpShareRewardCycleFailed",
      cycle,
      message: String(error?.message || error),
    }));
  }
}
