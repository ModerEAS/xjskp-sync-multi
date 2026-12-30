import { isAllowedFlowerRackTargetArtId, normalizeFlowerRackTargetArtId } from "../flower-rack-state.mjs";
import {
  DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT,
  DEFAULT_TEAM_ORDER_GUARD_MULTIPLIER,
  isValidExperienceGuardMode,
  isValidExperienceGuardThresholdPercent,
  isValidTeamOrderGuardMultiplier,
  normalizeExperienceGuardMode,
} from "../experience-settlement.mjs";
import { listUnwiredSettingKeys } from "./setting-availability.mjs";
import {
  COLLECTION_REWARD_SETTING_KEYS,
  DEFAULT_PROFILE_SETTINGS,
  LEVEL_REWARD_SETTING_KEYS,
  MAIL_CLAIM_SETTING_KEYS,
  MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO_OPTIONS,
  SIGN_CLAIM_SETTING_KEYS,
  TASK_EXTRA_SETTING_KEYS,
  VIDEO_REWARD_SETTING_KEYS,
  normalizeCustomerOrderFlowerCurrencyRewardReleaseMask,
  normalizeMaterialShopRefreshMaxCostYuanbao,
  normalizeMaterialShopRefreshWindowStart,
  normalizePearlHireItemReserveCount,
  normalizeResidentOrderDailyTarget,
} from "./profile-settings-defaults.mjs";

export function sanitizeProfileId(value) {
  const slug = String(value ?? "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
  return slug || `profile-${Date.now()}`;
}

export function normalizeProfileSettings(settings = {}) {
  const hasNewSetting = Object.hasOwn(settings || {}, "autoSubmitOrdinaryResidentOrdersForLevelUp");
  const levelUpEnabled = hasNewSetting
    ? settings.autoSubmitOrdinaryResidentOrdersForLevelUp === true
    : settings?.autoSubmitOrdinaryResidentOrders === true;
  const normalized = {
    ...DEFAULT_PROFILE_SETTINGS,
    autoReceiveWaterwheelBuckets:
      typeof settings?.autoReceiveWaterwheelBuckets === "boolean"
        ? settings.autoReceiveWaterwheelBuckets
        : true,
    skipWaterwheelVideoBuckets:
      typeof settings?.skipWaterwheelVideoBuckets === "boolean"
        ? settings.skipWaterwheelVideoBuckets
        : false,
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
    experienceGuardThresholdPercent: isValidExperienceGuardThresholdPercent(
      settings?.experienceGuardThresholdPercent,
    )
      ? settings.experienceGuardThresholdPercent
      : DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT,
    // 枚举二选一；旧文件缺键或写了非法值一律回落到 protect（fail-safe，保持现状）。
    experienceGuardMode: normalizeExperienceGuardMode(settings?.experienceGuardMode),
    flowerRackTargetArtId: normalizeFlowerRackTargetArtId(settings?.flowerRackTargetArtId),
    // 默认关闭（未实机验证）：只有显式 true 才开启，缺省/非法值一律回落到 false（fail-closed）。
    flowerRackAutoSelectTargetArt: settings?.flowerRackAutoSelectTargetArt === true,
    businessRejectionBreakerEnabled: settings?.businessRejectionBreakerEnabled === true,
    materialShopMidnightRefreshEnabled:
      settings?.materialShopMidnightRefreshEnabled === true,
    materialShopRefreshWindowStart: normalizeMaterialShopRefreshWindowStart(
      settings?.materialShopRefreshWindowStart,
    ),
    materialShopRefreshMaxCostYuanbao: normalizeMaterialShopRefreshMaxCostYuanbao(
      settings?.materialShopRefreshMaxCostYuanbao,
    ),
    pearlHireItemReserveCount: normalizePearlHireItemReserveCount(settings?.pearlHireItemReserveCount),
    teamOrderTriggerProtectionEnabled:
      typeof settings?.teamOrderTriggerProtectionEnabled === "boolean"
        ? settings.teamOrderTriggerProtectionEnabled
        : true,
    teamOrderPaidRenewProtectionEnabled:
      typeof settings?.teamOrderPaidRenewProtectionEnabled === "boolean"
        ? settings.teamOrderPaidRenewProtectionEnabled
        : true,
    teamOrderGuardMultiplier: isValidTeamOrderGuardMultiplier(
      settings?.teamOrderGuardMultiplier,
    )
      ? settings.teamOrderGuardMultiplier
      : DEFAULT_TEAM_ORDER_GUARD_MULTIPLIER,
    residentOrderDailyTarget: normalizeResidentOrderDailyTarget(
      settings?.residentOrderDailyTarget,
    ),
    // 看视频奖励 7 项：缺省即 true（默认开启），只有显式 false 才关闭。
    // 旧版本这里写成 `=== true`（缺省 false）；老账号的显式 false 值由
    // migrateVideoRewardDefaults 一次性迁移，避免"改了默认值但老账号仍是关"。
    claimShopGiftbagYuanbaoVideo: settings?.claimShopGiftbagYuanbaoVideo !== false,
    claimShopGiftbagWaterVideo: settings?.claimShopGiftbagWaterVideo !== false,
    claimWaterwheelVideoReward: settings?.claimWaterwheelVideoReward !== false,
    claimPearlVideoReward: settings?.claimPearlVideoReward !== false,
    claimDoubleGoldVideo: settings?.claimDoubleGoldVideo !== false,
    claimWaterSupplementVideo: settings?.claimWaterSupplementVideo !== false,
    claimGuildVideoReward: settings?.claimGuildVideoReward !== false,
    // 等级奖励补领：默认关闭（待实机验证），只有显式 true 才开启。
    // 验证通过后改成 `!== false` 并配合 settingsMigrations.levelRewardsVerified 一次性迁移。
    claimLevelSysReward: settings?.claimLevelSysReward === true,
    claimRoadGrowReward: settings?.claimRoadGrowReward === true,
    // 邮件附件自动领取：**默认开启**（2026-12-16 用户要求默认开），只有显式 false 才关闭。
    // 与 work/inspect-garden-dryrun.mjs 的 DEFAULT_PROFILE_SETTINGS/normalizeProfileSettings 保持一致，
    // 否则会出现「控制台显示关、dryrun 实际在发请求」的错位（本项目已踩过三次）。
    claimMailRewards: settings?.claimMailRewards !== false,
    // 为紫打call 每日免费道具：**默认开启**，只有显式 false 才关闭。
    claimYzCallDailyRewards: settings?.claimYzCallDailyRewards !== false,
    // 邮件领取前的经验布防：缺省即开启（fail-safe），只有显式 false 才关闭。
    mailClaimRespectExperienceGuard:
      settings?.mailClaimRespectExperienceGuard !== false,
    // 升级分享奖励：缺省即 true（默认开启），只有显式 false 才关闭。
    claimLevelUpShareReward: settings?.claimLevelUpShareReward !== false,
    // 首次制作花艺品分享奖励：缺省即 true（默认开启），只有显式 false 才关闭。
    claimFlowerArtFirstShareReward: settings?.claimFlowerArtFirstShareReward !== false,
    // 培育成功分享奖励：缺省即 true（2026-12-21 实机验证通过后默认开启），只有显式 false 才关闭。
    claimCultivationShareReward: settings?.claimCultivationShareReward !== false,
    // 花艺三线达档领取：**默认开启**（2026-12-16 用户要求默认开），只有显式 false 才关闭。
    claimCollectionTierReward: settings?.claimCollectionTierReward !== false,
    // 每日签到：**默认开启**，只有显式 false 才关闭。
    claimDailySignReward: settings?.claimDailySignReward !== false,
    // 累计档：跟随主开关 —— 主开关关时强制关；主开关开时缺省跟随开，只有显式 false 才单独关。
    claimSignGradeReward: settings?.claimDailySignReward !== false
      && settings?.claimSignGradeReward !== false,
    // 周活跃任务 + 成长之路宝箱：**默认开启**，只有显式 false 才关闭。
    // 必须与 work/inspect-garden-dryrun.mjs 的 DEFAULT_PROFILE_SETTINGS / normalizeProfileSettings
    // 两处一致，否则会出现「控制台显示关、dryrun 实际在发请求」（本项目已踩过三次）。
    claimTaskWeekReward: settings?.claimTaskWeekReward !== false,
    claimRoadGrowBoxReward: settings?.claimRoadGrowBoxReward !== false,
  };
  // 未接线的设置键一律强制为 false（有效值恒为 false）：
  // 登记处见 work/system/setting-availability.mjs（单一事实来源）。
  // 理由：没接线的功能不该有「文件里存着 true」的状态，否则将来接线时会突然开始领东西，
  // 用户会莫名其妙。接线完成、把 availability 的 wired 改成 true 之后，这个循环自动不再作用于该键。
  for (const key of listUnwiredSettingKeys()) {
    if (Object.hasOwn(normalized, key)) normalized[key] = false;
  }
  return normalized;
}

export function mergeProfileSettings(existing = {}, input = {}) {
  const settings = normalizeProfileSettings(existing);
  if (Object.hasOwn(input || {}, "autoReceiveWaterwheelBuckets")) {
    if (typeof input.autoReceiveWaterwheelBuckets !== "boolean") {
      const err = new Error("Invalid autoReceiveWaterwheelBuckets");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.autoReceiveWaterwheelBuckets = input.autoReceiveWaterwheelBuckets;
  }
  if (Object.hasOwn(input || {}, "skipWaterwheelVideoBuckets")) {
    if (typeof input.skipWaterwheelVideoBuckets !== "boolean") {
      const err = new Error("Invalid skipWaterwheelVideoBuckets");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.skipWaterwheelVideoBuckets = input.skipWaterwheelVideoBuckets;
  }
  if (Object.hasOwn(input || {}, "autoSubmitOrdinaryResidentOrdersForLevelUp")) {
    if (typeof input.autoSubmitOrdinaryResidentOrdersForLevelUp !== "boolean") {
      const err = new Error(
        "Invalid autoSubmitOrdinaryResidentOrdersForLevelUp",
      );
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.autoSubmitOrdinaryResidentOrdersForLevelUp =
      input.autoSubmitOrdinaryResidentOrdersForLevelUp;
  } else if (Object.hasOwn(input || {}, "autoSubmitOrdinaryResidentOrders")) {
    if (typeof input.autoSubmitOrdinaryResidentOrders !== "boolean") {
      const err = new Error("Invalid autoSubmitOrdinaryResidentOrders");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.autoSubmitOrdinaryResidentOrdersForLevelUp =
      input.autoSubmitOrdinaryResidentOrders;
  }
  if (Object.hasOwn(input || {}, "autoSubmitCyclicStoryOrders")) {
    if (typeof input.autoSubmitCyclicStoryOrders !== "boolean") {
      const err = new Error("Invalid autoSubmitCyclicStoryOrders");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.autoSubmitCyclicStoryOrders = input.autoSubmitCyclicStoryOrders;
  }
  if (Object.hasOwn(input || {}, "cyclicStoryOnlyHighestExperienceOrder")) {
    if (typeof input.cyclicStoryOnlyHighestExperienceOrder !== "boolean") {
      const err = new Error("Invalid cyclicStoryOnlyHighestExperienceOrder");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.cyclicStoryOnlyHighestExperienceOrder =
      input.cyclicStoryOnlyHighestExperienceOrder;
  }
  if (Object.hasOwn(input || {}, "autoCompleteCyclicNoteHighestRewardTask")) {
    if (typeof input.autoCompleteCyclicNoteHighestRewardTask !== "boolean") {
      const err = new Error("Invalid autoCompleteCyclicNoteHighestRewardTask");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.autoCompleteCyclicNoteHighestRewardTask =
      input.autoCompleteCyclicNoteHighestRewardTask;
  }
  if (Object.hasOwn(input || {}, "autoHandleCyclicNote")) {
    if (typeof input.autoHandleCyclicNote !== "boolean") {
      const err = new Error("Invalid autoHandleCyclicNote");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.autoHandleCyclicNote = input.autoHandleCyclicNote;
  }
  if (Object.hasOwn(input || {}, "customerOrderFlowerCurrencyRewardReleaseMask")) {
    const value = input.customerOrderFlowerCurrencyRewardReleaseMask;
    if (normalizeCustomerOrderFlowerCurrencyRewardReleaseMask(value, null) == null) {
      const err = new Error("Invalid customerOrderFlowerCurrencyRewardReleaseMask");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.customerOrderFlowerCurrencyRewardReleaseMask = value;
  }
  if (Object.hasOwn(input || {}, "experienceGuardThresholdPercent")) {
    const value = input.experienceGuardThresholdPercent;
    if (!isValidExperienceGuardThresholdPercent(value)) {
      const err = new Error("Invalid experienceGuardThresholdPercent");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.experienceGuardThresholdPercent = value;
  }
  if (Object.hasOwn(input || {}, "experienceGuardMode")) {
    const value = input.experienceGuardMode;
    // 枚举显式校验：非法值直接 400，不静默回落 protect——
    // 否则用户以为已经切到 follow，实际仍在 protect，属于"看起来放宽了却没放宽"的危险错位。
    if (!isValidExperienceGuardMode(value)) {
      const err = new Error("Invalid experienceGuardMode");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.experienceGuardMode = value;
  }
  if (Object.hasOwn(input || {}, "flowerRackTargetArtId")) {
    if (!isAllowedFlowerRackTargetArtId(input.flowerRackTargetArtId)) {
      const err = new Error("Invalid flowerRackTargetArtId");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.flowerRackTargetArtId = normalizeFlowerRackTargetArtId(input.flowerRackTargetArtId);
  }
  if (Object.hasOwn(input || {}, "flowerRackAutoSelectTargetArt")) {
    // 只接受布尔（fail-closed，不接受 "true"/1 之类）。
    if (typeof input.flowerRackAutoSelectTargetArt !== "boolean") {
      const err = new Error("Invalid flowerRackAutoSelectTargetArt");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.flowerRackAutoSelectTargetArt = input.flowerRackAutoSelectTargetArt;
  }
  if (Object.hasOwn(input || {}, "businessRejectionBreakerEnabled")) {
    // 独立账号级 opt-in：只接受 JSON 布尔，拒绝 "true"/1 之类隐式开启。
    if (typeof input.businessRejectionBreakerEnabled !== "boolean") {
      const err = new Error("Invalid businessRejectionBreakerEnabled");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.businessRejectionBreakerEnabled = input.businessRejectionBreakerEnabled;
  }
  if (Object.hasOwn(input || {}, "pearlHireItemReserveCount")) {
    const value = input.pearlHireItemReserveCount;
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
      const err = new Error("Invalid pearlHireItemReserveCount");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.pearlHireItemReserveCount = value;
  }
  if (Object.hasOwn(input || {}, "teamOrderTriggerProtectionEnabled")) {
    if (typeof input.teamOrderTriggerProtectionEnabled !== "boolean") {
      const err = new Error(
        "Invalid teamOrderTriggerProtectionEnabled",
      );
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.teamOrderTriggerProtectionEnabled =
      input.teamOrderTriggerProtectionEnabled;
  }
  if (Object.hasOwn(input || {}, "materialShopMidnightRefreshEnabled")) {
    if (typeof input.materialShopMidnightRefreshEnabled !== "boolean") {
      const err = new Error("Invalid materialShopMidnightRefreshEnabled");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.materialShopMidnightRefreshEnabled =
      input.materialShopMidnightRefreshEnabled;
  }
  if (Object.hasOwn(input || {}, "materialShopRefreshWindowStart")) {
    const value = input.materialShopRefreshWindowStart;
    if (normalizeMaterialShopRefreshWindowStart(value, null) == null) {
      const err = new Error("Invalid materialShopRefreshWindowStart");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.materialShopRefreshWindowStart = value;
  }
  if (Object.hasOwn(input || {}, "materialShopRefreshMaxCostYuanbao")) {
    const value = input.materialShopRefreshMaxCostYuanbao;
    if (!MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO_OPTIONS.includes(value)) {
      const err = new Error("Invalid materialShopRefreshMaxCostYuanbao");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.materialShopRefreshMaxCostYuanbao = value;
  }
  if (Object.hasOwn(input || {}, "teamOrderPaidRenewProtectionEnabled")) {
    if (typeof input.teamOrderPaidRenewProtectionEnabled !== "boolean") {
      const err = new Error(
        "Invalid teamOrderPaidRenewProtectionEnabled",
      );
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.teamOrderPaidRenewProtectionEnabled =
      input.teamOrderPaidRenewProtectionEnabled;
  }
  if (Object.hasOwn(input || {}, "teamOrderGuardMultiplier")) {
    const value = input.teamOrderGuardMultiplier;
    if (!isValidTeamOrderGuardMultiplier(value)) {
      const err = new Error("Invalid teamOrderGuardMultiplier");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.teamOrderGuardMultiplier = value;
  }
  if (Object.hasOwn(input || {}, "residentOrderDailyTarget")) {
    const value = input.residentOrderDailyTarget;
    if (normalizeResidentOrderDailyTarget(value, null) == null) {
      const err = new Error("Invalid residentOrderDailyTarget");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.residentOrderDailyTarget = value;
  }
  // 看视频奖励开关：必须是布尔，否则 400（fail-closed，不接受 "true"/1 之类）。
  for (const key of VIDEO_REWARD_SETTING_KEYS) {
    if (!Object.hasOwn(input || {}, key)) continue;
    if (typeof input[key] !== "boolean") {
      const err = new Error(`Invalid ${key}`);
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings[key] = input[key];
  }
  // 等级奖励补领开关：同样只接受布尔；默认值由 normalizeProfileSettings 保证为 true。
  for (const key of LEVEL_REWARD_SETTING_KEYS) {
    if (!Object.hasOwn(input || {}, key)) continue;
    if (typeof input[key] !== "boolean") {
      const err = new Error(`Invalid ${key}`);
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings[key] = input[key];
  }
  // 邮件附件自动领取 / 领前经验布防：只接受布尔（fail-closed，不接受 "true"/1 之类）。
  // 默认值由 normalizeProfileSettings 保证为 true。
  for (const key of MAIL_CLAIM_SETTING_KEYS) {
    if (!Object.hasOwn(input || {}, key)) continue;
    if (typeof input[key] !== "boolean") {
      const err = new Error(`Invalid ${key}`);
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings[key] = input[key];
  }
  // 升级分享奖励开关：只接受布尔（fail-closed，不接受 "true"/1 之类）。
  if (Object.hasOwn(input || {}, "claimLevelUpShareReward")) {
    if (typeof input.claimLevelUpShareReward !== "boolean") {
      const err = new Error("Invalid claimLevelUpShareReward");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.claimLevelUpShareReward = input.claimLevelUpShareReward;
  }
  // 首次制作花艺品分享奖励开关：只接受布尔（fail-closed，不接受 "true"/1 之类）。
  if (Object.hasOwn(input || {}, "claimFlowerArtFirstShareReward")) {
    if (typeof input.claimFlowerArtFirstShareReward !== "boolean") {
      const err = new Error("Invalid claimFlowerArtFirstShareReward");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.claimFlowerArtFirstShareReward = input.claimFlowerArtFirstShareReward;
  }
  // 培育成功分享奖励开关：只接受布尔（fail-closed，不接受 "true"/1 之类）。
  if (Object.hasOwn(input || {}, "claimCultivationShareReward")) {
    if (typeof input.claimCultivationShareReward !== "boolean") {
      const err = new Error("Invalid claimCultivationShareReward");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.claimCultivationShareReward = input.claimCultivationShareReward;
  }
  // 为紫打call 每日免费道具开关：只接受布尔（fail-closed，不接受 "true"/1 之类）。
  if (Object.hasOwn(input || {}, "claimYzCallDailyRewards")) {
    if (typeof input.claimYzCallDailyRewards !== "boolean") {
      const err = new Error("Invalid claimYzCallDailyRewards");
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings.claimYzCallDailyRewards = input.claimYzCallDailyRewards;
  }
  // 三批到达型奖励开关：只接受布尔（fail-closed，不接受 "true"/1 之类）。
  for (const key of [
    ...COLLECTION_REWARD_SETTING_KEYS,
    ...SIGN_CLAIM_SETTING_KEYS,
    ...TASK_EXTRA_SETTING_KEYS,
  ]) {
    if (!Object.hasOwn(input || {}, key)) continue;
    if (typeof input[key] !== "boolean") {
      const err = new Error(`Invalid ${key}`);
      err.code = "INVALID_PROFILE_SETTINGS";
      err.statusCode = 400;
      throw err;
    }
    settings[key] = input[key];
  }
  // 累计档跟随主开关：主开关关时强制关（与 normalizeProfileSettings 同口径）。
  if (settings.claimDailySignReward !== true) settings.claimSignGradeReward = false;
  settings.autoSubmitOrdinaryResidentOrders = settings.autoSubmitOrdinaryResidentOrdersForLevelUp;
  // 未接线键在写入路径同样强制 false（与 normalizeProfileSettings 同口径，
  // 登记处见 work/system/setting-availability.mjs）：避免 patch 把一个 true 落到 profile 文件里，
  // 等将来接线上线后突然开始领东西。接线完成后这里自动不再生效。
  for (const key of listUnwiredSettingKeys()) {
    if (Object.hasOwn(settings, key)) settings[key] = false;
  }
  return settings;
}
