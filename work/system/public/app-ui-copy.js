// 控制台前端 UI 常量：设置控件映射、各开关的中文文案、重试/轮询上限与操作日志上限。

const START_CONFIRM_POLL_ATTEMPTS = 8;
const START_CONFIRM_POLL_INTERVAL_MS = 500;
const ORDINARY_RESIDENT_ORDER_SLOT_COUNT = 6;
const TEAM_ORDER_FETCH_PAGE_SIZE = 50;
const ACTION_LOG_LIMIT = 200;
const FULL_READ_TRIGGER_LABELS = Object.freeze({
  "first-open": "首次打开",
  "manual-refresh": "手动刷新",
  "account-switch": "切换账号",
  "first-complete": "首次完整落盘",
  "browser-reconnect": "连接恢复",
});

const RESIDENT_ORDER_DAILY_TARGET_MAX = 1000;
const RESIDENT_ORDER_DAILY_TARGET_DEFAULT = 200;
const QUEUE_VALUE_CONTROL_IDS = new Set([
  "experienceGuardThresholdInput",
  "flowerRackTargetSelect",
  "pearlHireItemReserveInput",
  "residentOrderDailyTargetInput",
  "materialShopRefreshWindowStartInput",
  "materialShopRefreshMaxCostSelect",
  "teamOrderGuardMultiplierInput",
]);
const PROFILE_SETTINGS_CONTROL_IDS = Object.freeze({
  autoReceiveWaterwheelBuckets: "waterwheelBucketReceiveToggle",
  skipWaterwheelVideoBuckets: "waterwheelVideoBucketSkipToggle",
  // 「看视频奖励」7 个开关（默认全关）：水车视频奖励在水车卡片，其余 6 项在「看视频奖励」卡片。
  claimWaterwheelVideoReward: "waterwheelVideoRewardToggle",
  claimShopGiftbagYuanbaoVideo: "videoRewardShopGiftbagYuanbaoToggle",
  claimShopGiftbagWaterVideo: "videoRewardShopGiftbagWaterToggle",
  claimPearlVideoReward: "videoRewardPearlToggle",
  claimDoubleGoldVideo: "videoRewardDoubleGoldToggle",
  claimWaterSupplementVideo: "videoRewardWaterSupplementToggle",
  claimGuildVideoReward: "videoRewardGuildToggle",
  // 升级弹窗「分享/看视频」奖励（默认开启；绕过广告直发，风险见文案）。
  claimLevelUpShareReward: "videoRewardLevelUpShareToggle",
  // 首次制作花艺品「分享/看视频」奖励（默认开启；绕过广告直发，风险见文案）。
  claimFlowerArtFirstShareReward: "videoRewardFlowerArtFirstShareToggle",
  // 培育成功分享奖励（2026-12-21 实机验证后默认开启；绕过广告直发，风险见文案）。
  claimCultivationShareReward: "videoRewardCultivationShareToggle",
  // 到达型等级奖励补领 2 项（默认关闭，9905 已实机验证）：补领已获得、只是没领的一次性奖励，不绕过广告。
  claimLevelSysReward: "levelRewardSysToggle",
  claimRoadGrowReward: "levelRewardRoadGrowToggle",
  // 三批「到达型奖励」新开关（默认开启，9905 已实机验证）：花艺三线达档 / 每日签到+累计档 /
  // 周活跃任务+成长之路宝箱。默认开、显式 false 才关。
  claimCollectionTierReward: "collectionTierRewardToggle",
  claimDailySignReward: "dailySignRewardToggle",
  claimSignGradeReward: "signGradeRewardToggle",
  claimTaskWeekReward: "taskWeekRewardToggle",
  claimRoadGrowBoxReward: "roadGrowBoxRewardToggle",
  // 「邮件附件自动领取」2 项（收益默认关闭，保护开关默认开启）：附件是已发放产出，过期即删；领前过经验布防。
  claimMailRewards: "mailClaimRewardsToggle",
  claimYzCallDailyRewards: "yzCallDailyRewardsToggle",
  mailClaimRespectExperienceGuard: "mailClaimRespectExperienceGuardToggle",
  experienceGuardThresholdPercent: "experienceGuardThresholdInput",
  // 等级布防模式是单选（protect / follow），一个设置键对应两个控件 id。
  experienceGuardMode: [
    "experienceGuardModeProtectInput",
    "experienceGuardModeFollowInput",
  ],
  autoSubmitOrdinaryResidentOrdersForLevelUp: "ordinaryAutoSubmitToggle",
  autoSubmitCyclicStoryOrders: "cyclicStoryAutoSubmitToggle",
  cyclicStoryOnlyHighestExperienceOrder: "cyclicStoryOnlyHighestExperienceToggle",
  autoHandleCyclicNote: "cyclicNoteAutomationToggle",
  autoCompleteCyclicNoteHighestRewardTask: "cyclicNoteNaturalCompletionToggle",
  customerOrderFlowerCurrencyRewardReleaseMask: "customerOrderReward1Toggle",
  teamOrderTriggerProtectionEnabled: "teamOrderProtectionToggle",
  teamOrderPaidRenewProtectionEnabled: "teamOrderPaidRenewProtectionToggle",
  flowerRackTargetArtId: "flowerRackTargetSelect",
  // 「未设置花艺时自动挑一个上架」开关（默认开）：和上架花艺下拉同一个花架卡片。
  flowerRackAutoSelectTargetArt: "flowerRackAutoSelectToggle",
  pearlHireItemReserveCount: "pearlHireItemReserveInput",
  residentOrderDailyTarget: "residentOrderDailyTargetInput",
  materialShopMidnightRefreshEnabled: "materialShopMidnightRefreshToggle",
  materialShopRefreshWindowStart: "materialShopRefreshWindowStartInput",
  materialShopRefreshMaxCostYuanbao: "materialShopRefreshMaxCostSelect",
  teamOrderGuardMultiplier: "teamOrderGuardMultiplierInput",
});
// 「看视频奖励」开关的中文文案（change 事件里拼提示语用；不含内部 env 名）。
const VIDEO_REWARD_CONTROL_PROMPTS = Object.freeze({
  waterwheelVideoRewardToggle: {
    settingKey: "claimWaterwheelVideoReward",
    label: "领取水车视频奖励",
  },
  videoRewardShopGiftbagYuanbaoToggle: {
    settingKey: "claimShopGiftbagYuanbaoVideo",
    label: "商城礼包看视频领元宝",
  },
  videoRewardShopGiftbagWaterToggle: {
    settingKey: "claimShopGiftbagWaterVideo",
    label: "商城礼包看视频领水滴",
  },
  videoRewardPearlToggle: {
    settingKey: "claimPearlVideoReward",
    label: "观看视频领珍珠",
  },
  videoRewardDoubleGoldToggle: {
    settingKey: "claimDoubleGoldVideo",
    label: "看视频双倍金币",
  },
  videoRewardWaterSupplementToggle: {
    settingKey: "claimWaterSupplementVideo",
    label: "中午/晚上水滴补领",
  },
  videoRewardGuildToggle: {
    settingKey: "claimGuildVideoReward",
    label: "公会视频建设",
  },
  // 升级分享奖励：绕过广告直接发协议请求，文案必须显式提示风险。
  videoRewardLevelUpShareToggle: {
    settingKey: "claimLevelUpShareReward",
    label: "升级弹窗分享/看视频奖励",
    warning: "注意：这是绕过广告/分享 SDK 直接发请求，违反平台规则，账号存在风控或封禁风险；且只在等级真的上涨时触发一次，协议层错过就补不回来。",
  },
  // 首次制作花艺品分享奖励：同样绕过广告/分享，按 artId 一次性发放。
  videoRewardFlowerArtFirstShareToggle: {
    settingKey: "claimFlowerArtFirstShareReward",
    label: "首次制作花艺品分享/看视频奖励",
    warning: "注意：这是绕过广告/分享 SDK 直接发请求，违反平台规则，账号存在风控或封禁风险；按花艺品一次性发放，单轮最多 1 次、每天最多 5 次。",
  },
  // 培育成功分享奖励：培育完成弹窗的分享/看视频按钮；每朵花一次，历史已培育未分享的也可补领。
  videoRewardCultivationShareToggle: {
    settingKey: "claimCultivationShareReward",
    label: "培育成功分享/看视频奖励",
    warning: "注意：这是绕过广告/分享 SDK 直接发请求，违反平台规则，账号存在风控或封禁风险；每朵花一次（花精华×1 + 元宝×5 + 金币×1000），单轮最多 1 次、每天最多 3 次。",
  },
});
// 「到达型奖励领取」开关的中文文案：等级奖励 2 项默认关，其余默认开；两批均已用 9905 实机验证。
// 这些入口都是「已经到达、只是没点领取」的白拿收益，不绕过广告、不产生新收益。
const LEVEL_REWARD_CONTROL_PROMPTS = Object.freeze({
  levelRewardSysToggle: {
    settingKey: "claimLevelSysReward",
    label: "任务等级奖励补领",
  },
  levelRewardRoadGrowToggle: {
    settingKey: "claimRoadGrowReward",
    label: "成长之路等级节点补领",
  },
  // 花艺三线达档（c_flowerCollect type=11/12/13，gs.collectRwd.recv）。
  collectionTierRewardToggle: {
    settingKey: "claimCollectionTierReward",
    label: "花艺三线达档奖励领取",
    offSuffix: "不再自动领取花艺三线达档奖励。",
  },
  // 每日签到 + 累计 7/14/21/28 天档（c_open.sys_sign，gs.sign.sign / gs.sign.recvGradeRwd）。
  dailySignRewardToggle: {
    settingKey: "claimDailySignReward",
    label: "每日签到",
    offSuffix: "不再自动签到；累计签到档也会一起停止。",
  },
  signGradeRewardToggle: {
    settingKey: "claimSignGradeReward",
    label: "累计签到 7/14/21/28 天档",
    offSuffix: "不再领取累计签到档位。",
  },
  // 周活跃任务 5 档 + 成长之路宝箱 4 档（work/task-extra-state.mjs）。
  taskWeekRewardToggle: {
    settingKey: "claimTaskWeekReward",
    label: "周活跃任务档位领取",
    offSuffix: "不再自动领取周活跃任务档位。",
  },
  roadGrowBoxRewardToggle: {
    settingKey: "claimRoadGrowBoxReward",
    label: "成长之路宝箱领取",
    offSuffix: "不再自动领取成长之路宝箱。",
  },
});
// 「邮件附件自动领取」开关的中文文案。
// 收益开关默认开启（2026-12-16 用户要求默认开），保护性开关默认开启。
const MAIL_CLAIM_CONTROL_PROMPTS = Object.freeze({
  mailClaimRewardsToggle: {
    settingKey: "claimMailRewards",
    label: "邮件附件自动领取",
  },
  mailClaimRespectExperienceGuardToggle: {
    settingKey: "mailClaimRespectExperienceGuard",
    label: "领取前检查经验保护",
  },
});
// 「为紫打call 每日免费道具」开关的中文文案（默认开启）。
const YZ_CALL_CONTROL_PROMPTS = Object.freeze({
  yzCallDailyRewardsToggle: {
    settingKey: "claimYzCallDailyRewards",
    label: "为紫打call 每日免费道具",
  },
});

export {
  START_CONFIRM_POLL_ATTEMPTS, START_CONFIRM_POLL_INTERVAL_MS, ORDINARY_RESIDENT_ORDER_SLOT_COUNT, TEAM_ORDER_FETCH_PAGE_SIZE, ACTION_LOG_LIMIT,
  FULL_READ_TRIGGER_LABELS, RESIDENT_ORDER_DAILY_TARGET_MAX, RESIDENT_ORDER_DAILY_TARGET_DEFAULT, QUEUE_VALUE_CONTROL_IDS, PROFILE_SETTINGS_CONTROL_IDS,
  VIDEO_REWARD_CONTROL_PROMPTS, LEVEL_REWARD_CONTROL_PROMPTS, MAIL_CLAIM_CONTROL_PROMPTS, YZ_CALL_CONTROL_PROMPTS,
};
