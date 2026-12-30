// 账号设置的**规范化与读取**（逻辑层）：把磁盘 JSON 变成可信的布尔/枚举设置。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（底座第 1 批再拆第 2 刀），逻辑零改动。
// 依赖：./automation-settings-defaults.mjs（默认值）+ 各业务状态的校验函数。

import fs from "node:fs";

import { DEFAULT_PROFILE_SETTINGS } from "./automation-settings-defaults.mjs";
import {
  DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT,
  DEFAULT_TEAM_ORDER_GUARD_MULTIPLIER,
  isValidExperienceGuardThresholdPercent,
  isValidTeamOrderGuardMultiplier,
  normalizeExperienceGuardMode,
} from "./experience-settlement.mjs";
import { normalizeFlowerRackTargetArtId } from "./flower-rack-state.mjs";
import {
  DEFAULT_MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO,
  DEFAULT_MATERIAL_SHOP_REFRESH_WINDOW_START,
  MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO_OPTIONS,
} from "./material-shop-state.mjs";
import {
  normalizeCustomerOrderFlowerCurrencyRewardReleaseMask,
  RESIDENT_ORDER_DAILY_TARGET_DEFAULT,
  RESIDENT_ORDER_DAILY_TARGET_MAX,
} from "./order-state.mjs";

export function normalizeProfileSettings(settings = {}) {
  const hasNewSetting = Object.hasOwn(settings || {}, "autoSubmitOrdinaryResidentOrdersForLevelUp");
  const levelUpEnabled = hasNewSetting
    ? settings.autoSubmitOrdinaryResidentOrdersForLevelUp === true
    : settings?.autoSubmitOrdinaryResidentOrders === true;
  return {
    ...DEFAULT_PROFILE_SETTINGS,
    autoReceiveWaterwheelBuckets:
      typeof settings?.autoReceiveWaterwheelBuckets === "boolean"
        ? settings.autoReceiveWaterwheelBuckets
        : DEFAULT_PROFILE_SETTINGS.autoReceiveWaterwheelBuckets,
    skipWaterwheelVideoBuckets:
      typeof settings?.skipWaterwheelVideoBuckets === "boolean"
        ? settings.skipWaterwheelVideoBuckets
        : DEFAULT_PROFILE_SETTINGS.skipWaterwheelVideoBuckets,
    autoSubmitOrdinaryResidentOrdersForLevelUp: levelUpEnabled,
    autoSubmitOrdinaryResidentOrders: levelUpEnabled,
    autoSubmitCyclicStoryOrders: settings?.autoSubmitCyclicStoryOrders === true,
    cyclicStoryOnlyHighestExperienceOrder:
      settings?.cyclicStoryOnlyHighestExperienceOrder === true,
    autoHandleCyclicNote: settings?.autoHandleCyclicNote === true,
    autoCompleteCyclicNoteHighestRewardTask:
      settings?.autoCompleteCyclicNoteHighestRewardTask === true,
    customerOrderFlowerCurrencyRewardReleaseMask:
      normalizeCustomerOrderFlowerCurrencyRewardReleaseMask(
        settings?.customerOrderFlowerCurrencyRewardReleaseMask,
      ),
    experienceGuardThresholdPercent:
      isValidExperienceGuardThresholdPercent(settings?.experienceGuardThresholdPercent)
        ? settings.experienceGuardThresholdPercent
        : DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT,
    // 枚举二选一；旧设置文件没有这个键 / 写了非法值 => 回落到 protect（fail-safe，保持现状）。
    experienceGuardMode: normalizeExperienceGuardMode(settings?.experienceGuardMode),
    materialShopMidnightRefreshEnabled:
      settings?.materialShopMidnightRefreshEnabled === true,
    materialShopRefreshWindowStart:
      /^([01]\d|2[0-3]):[0-5]\d$/.test(settings?.materialShopRefreshWindowStart)
        ? settings.materialShopRefreshWindowStart
        : DEFAULT_MATERIAL_SHOP_REFRESH_WINDOW_START,
    materialShopRefreshMaxCostYuanbao:
      MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO_OPTIONS.includes(
        settings?.materialShopRefreshMaxCostYuanbao,
      )
        ? settings.materialShopRefreshMaxCostYuanbao
        : DEFAULT_MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO,
    pearlHireItemReserveCount: normalizePearlHireItemReserveCount(settings?.pearlHireItemReserveCount),
    teamOrderTriggerProtectionEnabled:
      settings?.teamOrderTriggerProtectionEnabled !== false,
    teamOrderPaidRenewProtectionEnabled:
      settings?.teamOrderPaidRenewProtectionEnabled !== false,
    teamOrderGuardMultiplier: isValidTeamOrderGuardMultiplier(
      settings?.teamOrderGuardMultiplier,
    )
      ? settings.teamOrderGuardMultiplier
      : DEFAULT_TEAM_ORDER_GUARD_MULTIPLIER,
    residentOrderDailyTarget: normalizeResidentOrderDailyTarget(
      settings?.residentOrderDailyTarget,
    ),
    // 看视频奖励：缺省即开启，只有显式 false 才关闭（与 video-reward.mjs 解析器一致）。
    claimShopGiftbagYuanbaoVideo: settings?.claimShopGiftbagYuanbaoVideo !== false,
    claimShopGiftbagWaterVideo: settings?.claimShopGiftbagWaterVideo !== false,
    claimWaterwheelVideoReward: settings?.claimWaterwheelVideoReward !== false,
    claimPearlVideoReward: settings?.claimPearlVideoReward !== false,
    claimDoubleGoldVideo: settings?.claimDoubleGoldVideo !== false,
    claimWaterSupplementVideo: settings?.claimWaterSupplementVideo !== false,
    claimGuildVideoReward: settings?.claimGuildVideoReward !== false,
    // 等级奖励补领：默认关闭（待实机验证），只有显式 true 才开启（fail-closed）。
    claimLevelSysReward: settings?.claimLevelSysReward === true,
    claimRoadGrowReward: settings?.claimRoadGrowReward === true,
    // 花艺三线达档奖励：**默认开启**（2026-12-16 用户要求默认开），只有显式 false 才关闭。
    claimCollectionTierReward: settings?.claimCollectionTierReward !== false,
    // 周活跃任务 + 成长之路宝箱：**默认开启**，只有显式 false 才关闭。
    claimTaskWeekReward: settings?.claimTaskWeekReward !== false,
    claimRoadGrowBoxReward: settings?.claimRoadGrowBoxReward !== false,
    // 邮件附件自动领取：**默认开启**，只有显式 false 才关闭。
    claimMailRewards: settings?.claimMailRewards !== false,
    // 为紫打call 每日免费道具：**默认开启**，只有显式 false 才关闭。
    claimYzCallDailyRewards: settings?.claimYzCallDailyRewards !== false,
    // 邮件领取前的经验布防：缺省即开启（fail-safe），只有显式 false 才关闭。
    mailClaimRespectExperienceGuard:
      settings?.mailClaimRespectExperienceGuard !== false,
    // 升级分享奖励：默认开启（用户要求升级时领），只有显式 false 才关闭。
    claimLevelUpShareReward: settings?.claimLevelUpShareReward !== false,
    // 首次制作花艺品分享奖励：缺省即开启，只有显式 false 才关闭。
    claimFlowerArtFirstShareReward: settings?.claimFlowerArtFirstShareReward !== false,
    // 培育成功分享奖励（c_share[7]）：默认开启（2026-12-21 实机验证通过后），只有显式 false 才关闭。
    claimCultivationShareReward: settings?.claimCultivationShareReward !== false,
    // 每日签到 + 累计档：**默认开启**（2026-12-16 用户要求默认开），只有显式 false 才关闭。
    // 累计档跟随主开关：主开关关时强制关。
    claimDailySignReward: settings?.claimDailySignReward !== false,
    claimSignGradeReward: settings?.claimDailySignReward !== false
      && settings?.claimSignGradeReward !== false,
    // 花架上架花艺：与 work/system/profile-store.mjs 同口径（normalizeFlowerRackTargetArtId）。
    flowerRackTargetArtId: normalizeFlowerRackTargetArtId(settings?.flowerRackTargetArtId),
    // 自动挑花艺：**fail-closed**，只有显式 true 才开启（默认 false）。
    flowerRackAutoSelectTargetArt: settings?.flowerRackAutoSelectTargetArt === true,
    // 持续业务拒绝熔断：独立 per-profile opt-in，仅严格布尔 true；旧全局 env 不参与。
    businessRejectionBreakerEnabled: settings?.businessRejectionBreakerEnabled === true,
  };
}

// 读取账号设置的原始 JSON（不做规范化）：用于区分「显式配置」与「未配置」。
// 返回 {} 表示没有配置文件 / 读取失败（调用方按未配置处理）。
export function readRawProfileAutomationSettings() {
  const settingsPath = process.env.PROFILE_SETTINGS_PATH;
  if (!settingsPath) return {};
  try {
    const raw = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
    return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  } catch {
    return {};
  }
}

export function readProfileAutomationSettings() {
  const settingsPath = process.env.PROFILE_SETTINGS_PATH;
  if (!settingsPath) return normalizeProfileSettings();
  try {
    return normalizeProfileSettings(JSON.parse(fs.readFileSync(settingsPath, "utf8")));
  } catch (err) {
    console.warn(JSON.stringify({
      step: "profileSettingsReadWarning",
      path: settingsPath,
      message: err.message,
    }));
    return normalizeProfileSettings();
  }
}

// 每日居民订单目标：0 表示关闭上限，其余 1..RESIDENT_ORDER_DAILY_TARGET_MAX；非法值回退默认 200。
export function normalizeResidentOrderDailyTarget(
  value,
  fallback = RESIDENT_ORDER_DAILY_TARGET_DEFAULT,
) {
  return typeof value === "number"
    && Number.isSafeInteger(value)
    && value >= 0
    && value <= RESIDENT_ORDER_DAILY_TARGET_MAX
    ? value
    : fallback;
}

export function normalizePearlHireItemReserveCount(
  value,
  fallback = DEFAULT_PROFILE_SETTINGS.pearlHireItemReserveCount,
) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : fallback;
}
