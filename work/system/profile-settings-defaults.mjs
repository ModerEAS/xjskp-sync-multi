import {
  DEFAULT_EXPERIENCE_GUARD_MODE,
  DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT,
  DEFAULT_TEAM_ORDER_GUARD_MULTIPLIER,
} from "../experience-settlement.mjs";
import {
  RESIDENT_ORDER_DAILY_TARGET_DEFAULT,
  RESIDENT_ORDER_DAILY_TARGET_MAX,
} from "../order-state.mjs";

export const DEFAULT_PROFILE_SETTINGS = {
  autoReceiveWaterwheelBuckets: true,
  skipWaterwheelVideoBuckets: false,
  autoSubmitOrdinaryResidentOrdersForLevelUp: false,
  autoSubmitCyclicStoryOrders: false,
  cyclicStoryOnlyHighestExperienceOrder: false,
  autoHandleCyclicNote: false,
  autoCompleteCyclicNoteHighestRewardTask: false,
  // 顾客订单花坊币放行掩码：7 = 收益 1/2/3 全部放行。
  // c_flowerArt 748 行 1002 基数恒为 1（收益 = 1 × order.num，$cusNeedNum=[1,3]），
  // 拒掉收益 1/2 的单不提高单位收益率，只浪费生成额度（$createCd=180~300s）。
  // 旧默认 4（只放行收益 3）会让 2/3 的顾客订单被按官方按钮拒绝。
  customerOrderFlowerCurrencyRewardReleaseMask: 7,
  experienceGuardThresholdPercent: DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT,
  // 等级布防模式（用户 2026-12-09 选择「选项 C」）：
  //   - "protect"（**默认** = 现状）：0.5% 阈值 + 等级上限布防 + 越级熔断 + 人工重新布防；
  //   - "follow" ：阈值按 0 处理，等级正常上涨自动跟进上限（不熔断），
  //     但单次观察跳跃异常/经验与等级矛盾仍熔断（安全阀）。
  // 默认必须是 protect：用户硬指令「新功能默认不改变现有行为」，由用户在控制台显式切换。
  experienceGuardMode: DEFAULT_EXPERIENCE_GUARD_MODE,
  flowerRackTargetArtId: null,
  // 花架「未设置上架花艺时自动挑一个」：**默认 false（未实机验证，不进生产）**。
  // 背景：flowerRackTargetArtId 默认 null ⇒ 现状是整条花架链不上架、收益 0；本开关是补救手段。
  // 但用户 2026-12-09 硬指令「没有测试完的不要进入生产环境」⇒ 默认关闭，
  // 关闭时行为与旧版本完全一致（不上架、不制作、零副作用），只在控制台显式开启才生效。
  // 自动选择只消耗本来也不会用的花材（口径见 work/flower-rack-target-art.mjs），
  // 不花任何货币、不绕过广告；用户显式设置了花艺则完全尊重、绝不覆盖。
  flowerRackAutoSelectTargetArt: false,
  // 持续结构化业务拒绝熔断（第一层）：独立 opt-in，默认关；仅本账号显式 JSON true 才开启。
  // 旧全局 env AUTO_BUSINESS_REJECTION_BREAKER 不再启用任何账号。
  businessRejectionBreakerEnabled: false,
  materialShopMidnightRefreshEnabled: false,
  materialShopRefreshWindowStart: "23:50",
  materialShopRefreshMaxCostYuanbao: 4,
  // 珍珠雇佣书保留数：默认 5 张（2026-12-09 由 100 降为 5，与 automation-settings-defaults 同口径）。
  // 依据见 docs/specs/2026-12-09-pearl-reserve/notes.md；只改默认值，不改判定逻辑，
  // 也不做数据迁移（已落盘的账号值原样保留）。
  pearlHireItemReserveCount: 5,
  teamOrderTriggerProtectionEnabled: true,
  teamOrderPaidRenewProtectionEnabled: true,
  teamOrderGuardMultiplier: DEFAULT_TEAM_ORDER_GUARD_MULTIPLIER,
  residentOrderDailyTarget: RESIDENT_ORDER_DAILY_TARGET_DEFAULT,
  // 看视频奖励（gs.usr.share / gs.shopGiftbag 免视频路径）：**默认全部开启**（用户 2026-12-08 决定）。
  // 每条对应一个独立入口，开启后会以「免视频月卡」方式直接发请求（等价于跳过广告），
  // 违反平台规则与用户协议，存在账号被风控/封禁的风险，因此在 WebUI 上提供逐项关闭按钮。
  // 旧版本这些键默认 false：老账号由 migrateVideoRewardDefaults 一次性迁移成 true（见下方注释）。
  claimShopGiftbagYuanbaoVideo: true,
  claimShopGiftbagWaterVideo: true,
  claimWaterwheelVideoReward: true,
  claimPearlVideoReward: true,
  claimDoubleGoldVideo: true,
  claimWaterSupplementVideo: true,
  claimGuildVideoReward: true,
  // 到达型等级奖励补领（c_task_sys_lvl 等级档 + c_task_roadGrow 等级节点）：**默认 false（待实机验证）**。
  // 语义上它比看视频奖励安全（补领已获得、只是没领的一次性奖励，不绕过广告），
  // 但两个接口（gs.taskSys.<混淆方法> / gs.roadGrow.recv）**从未实机验证**：
  // 返回体结构、幂等语义、$maxLvl 截断行为都只有客户端/配置证据。
  // 按用户 2026-12-09 指令「没有测试完的不要进入生产环境」，默认关闭、链路由控制台开关控制；
  // 9905 实机验证通过后再用独立迁移标记 settingsMigrations.levelRewardsVerified 翻成 true
  // （**不要**混进 videoRewardsDefaultOn，那是另一批已验证过的入口）。
  claimLevelSysReward: false,
  claimRoadGrowReward: false,
  // 邮件（系统/补偿/活动结算邮件）附件自动领取：**默认开启**（2026-12-16 用户要求「新功能默认开」，
  // 随后用 9905 实机验证；控制台开关可关，显式 false 才关闭）。
  // 附件是已经发给玩家的产出，过期（IMail.eTime 或 c_mail.hours，主流 168h=7 天，最长 8760h）后
  // 服务端会连邮件一起删除、永久找不回；领取只发 gs.mail.pick（收附件），不涉及广告/分享/支付。
  // 领前过等级布防（mailClaimRespectExperienceGuard，默认开启）。
  // 老账号迁移标记：settingsMigrations.newRewardsDefaultOn（见 migrateVideoRewardDefaults）。
  claimMailRewards: true,
  // 为紫打call（tmpType 5801）每日免费道具：**默认开启**（2026-12-16 用户要求默认开），显式 false 才关闭。
  // 每天白拿 3 个荧光棒（道具 1034），当天不领作废；同一天最多发一次（本地账本按上海自然日）。
  // 依据 docs/specs/2026-12-09-gameplay-handbook/activities.md §4.3；接口是纯领取。
  claimYzCallDailyRewards: true,
  // 邮件领取前先过等级布防：邮件附件可能带经验（道具 id 2）。
  // 开启后领前按附件估算经验，超过保护线的邮件延后到下一轮（临期邮件例外，丢不起）。
  mailClaimRespectExperienceGuard: true,
  // 升级弹窗「分享/看视频」奖励（c_share[4]：元宝5+水滴5+金币1000）：**默认 true**（用户 2026-12-08 决定）。
  // 这条要绕过广告/分享 SDK 直接发协议请求，属于平台规则外行为，有风控/封禁风险，
  // 因此在 WebUI 上提供关闭按钮（与其它看视频奖励一致）。
  // 触发条件固定为「观察到等级真的上涨」一次，绝不遍历历史等级、绝不按天刷额度。
  // 实机证据（9905，2026-12-08）：服务端接受关闭弹窗后的 share(4) 请求并真实发奖
  // （元宝 472→477、金币 34452→35452）；但**历史等级补不回来**（发 id=7 静默不发奖），
  // 所以老账号迁移只改开关默认值，不会去补领历史等级。
  claimLevelUpShareReward: true,
  // 首次制作花艺品「分享/看视频」奖励（c_share[6]：元宝5+水滴5+金币1000）：**默认 true**
  // （用户 2026-12-09 决策「花瓶的我记得第一次是给元宝的，看广告给」）。
  // 按 artId 一次性发放：候选 = flowerArtTot.flowerArt.makeList − sRecvList − 本地已尝试，
  // 单轮最多 1 次、每天最多 5 次，两阶段落盘保证崩溃后不重发。
  // 同样绕过分享/广告 SDK，有风控风险，因此在 WebUI 上提供关闭按钮。
  claimFlowerArtFirstShareReward: true,
  // 培育成功分享（c_share[7]：花精华×1 + 元宝×5 + 金币×1000，每花一次）：**默认开启（2026-12-21 实机验证通过后）**，
  // 只有账号设置显式 false 才关闭；新键没有历史显式 false，缺省用新默认值即可（见 docs/specs/2026-12-21-cultivation-share/plan.md）。
  claimCultivationShareReward: true,
  // ── 三批「到达型奖励」新开关：**默认开启**（2026-12-16 用户要求「新功能默认开」）──
  // 收益依据：
  //   · 花艺三线达档（c_flowerCollect type=11/12/13）：实解三线合计 7110 元宝 + 加速卡/金币/水滴/称号；
  //   · 每日签到 + 累计档（c_open.sys_sign，$usrTot.sign）：首周期元宝 300，满 60 天 500；
  //   · 周活跃任务（c_task_week 5 档）：元宝 70/周 + 水滴/雇佣书/加速卡/花坊币；
  //   · 成长之路宝箱（c_task_roadGrow 4 档）：金币/VIP特权卡/花种（0 元宝）。
  // 由控制台开关可关；老账号迁移标记：settingsMigrations.newRewardsDefaultOn。
  claimCollectionTierReward: true,
  claimDailySignReward: true,
  // 累计档「跟随主开关」：主开关关时强制关；主开关开且本项未显式 false 时跟随开启。
  // 默认值写 true（用户要求默认开），真正的跟随语义在 normalizeProfileSettings 里实现。
  claimSignGradeReward: true,
  claimTaskWeekReward: true,
  claimRoadGrowBoxReward: true,
};
export const PROFILE_SETTINGS_CANONICAL_KEYS = Object.freeze(
  Object.keys(DEFAULT_PROFILE_SETTINGS),
);
export const PROFILE_SETTINGS_EPOCH_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// 「看视频奖励」7 个入口开关：默认全部关闭，只在账号设置里显式开启才生效。
// 命名对应入口见 docs/specs/2026-12-08-video-reward-audit/spec.md §3.1。
export const VIDEO_REWARD_SETTING_KEYS = Object.freeze([
  "claimShopGiftbagYuanbaoVideo",
  "claimShopGiftbagWaterVideo",
  "claimWaterwheelVideoReward",
  "claimPearlVideoReward",
  "claimDoubleGoldVideo",
  "claimWaterSupplementVideo",
  "claimGuildVideoReward",
]);
// 到达型等级奖励补领 2 项开关：**默认 false（待实机验证）**。
// 9905 实机验证通过后：把默认值改 true + normalize 改 `!== false`，
// 并用独立标记 settingsMigrations.levelRewardsVerified 给老账号做一次性迁移。
export const LEVEL_REWARD_SETTING_KEYS = Object.freeze([
  "claimLevelSysReward",
  "claimRoadGrowReward",
  "claimLevelUpShareReward",
]);
// 邮件附件自动领取 2 项开关：默认 true（附件是已发放产出，过期即删；领前过经验布防）。
export const MAIL_CLAIM_SETTING_KEYS = Object.freeze([
  "claimMailRewards",
  "mailClaimRespectExperienceGuard",
  "claimYzCallDailyRewards",
]);
// 花艺三线达档奖励领取 1 项开关：默认 false（待实机验证），只有显式 true 才开启。
export const COLLECTION_REWARD_SETTING_KEYS = Object.freeze([
  "claimCollectionTierReward",
]);
// 每日签到 + 累计档 2 项开关：默认 false（待实机验证），只有显式 true 才开启。
// 累计档跟随主开关：主开关关时强制关（normalize / merge 两处都实现）。
export const SIGN_CLAIM_SETTING_KEYS = Object.freeze([
  "claimDailySignReward",
  "claimSignGradeReward",
]);
// 周活跃任务档位 + 成长之路宝箱 2 项开关：默认 false（待实机验证）。
export const TASK_EXTRA_SETTING_KEYS = Object.freeze([
  "claimTaskWeekReward",
  "claimRoadGrowBoxReward",
]);
export const PROFILE_SETTINGS_LEGACY_REVISION_KEYS = new Set([
  "autoSubmitOrdinaryResidentOrders",
]);
export const PROFILE_SETTING_INPUT_KEYS = Object.freeze([
  "autoReceiveWaterwheelBuckets",
  "skipWaterwheelVideoBuckets",
  "autoSubmitOrdinaryResidentOrdersForLevelUp",
  "autoSubmitOrdinaryResidentOrders",
  "autoSubmitCyclicStoryOrders",
  "cyclicStoryOnlyHighestExperienceOrder",
  "autoHandleCyclicNote",
  "autoCompleteCyclicNoteHighestRewardTask",
  "customerOrderFlowerCurrencyRewardReleaseMask",
  "experienceGuardThresholdPercent",
  "experienceGuardMode",
  "flowerRackTargetArtId",
  "flowerRackAutoSelectTargetArt",
  "businessRejectionBreakerEnabled",
  "materialShopMidnightRefreshEnabled",
  "materialShopRefreshWindowStart",
  "materialShopRefreshMaxCostYuanbao",
  "pearlHireItemReserveCount",
  "teamOrderTriggerProtectionEnabled",
  "teamOrderPaidRenewProtectionEnabled",
  "teamOrderGuardMultiplier",
  "residentOrderDailyTarget",
  "claimShopGiftbagYuanbaoVideo",
  "claimShopGiftbagWaterVideo",
  "claimWaterwheelVideoReward",
  "claimPearlVideoReward",
  "claimDoubleGoldVideo",
  "claimWaterSupplementVideo",
  "claimGuildVideoReward",
  "claimLevelSysReward",
  "claimRoadGrowReward",
  "claimMailRewards",
  "mailClaimRespectExperienceGuard",
  "claimLevelUpShareReward",
  "claimFlowerArtFirstShareReward",
  "claimCultivationShareReward",
  "claimCollectionTierReward",
  "claimDailySignReward",
  "claimSignGradeReward",
  "claimTaskWeekReward",
  "claimRoadGrowBoxReward",
]);

export function normalizePearlHireItemReserveCount(
  value,
  fallback = DEFAULT_PROFILE_SETTINGS.pearlHireItemReserveCount,
) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : fallback;
}

// 每日居民订单目标上限设置：0 表示关闭该上限（沿用 RESIDENT_ORDER_DAILY_TARGET=0 的既有语义），
// 其余取 1..RESIDENT_ORDER_DAILY_TARGET_MAX 的整数；非整数、负数、超大值或非数字一律回退默认值 200。
export { RESIDENT_ORDER_DAILY_TARGET_MAX };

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

export function normalizeCustomerOrderFlowerCurrencyRewardReleaseMask(
  value,
  fallback = DEFAULT_PROFILE_SETTINGS.customerOrderFlowerCurrencyRewardReleaseMask,
) {
  return typeof value === "number"
    && Number.isSafeInteger(value)
    && value >= 0
    && value <= 7
    ? value
    : fallback;
}

export function normalizeMaterialShopRefreshWindowStart(value, fallback = "23:50") {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
    ? value
    : fallback;
}

export const MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO_OPTIONS = Object.freeze([
  0, 1, 2, 4, 8, 12, 16,
]);

export function normalizeMaterialShopRefreshMaxCostYuanbao(value, fallback = 4) {
  return MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO_OPTIONS.includes(value)
    ? value
    : fallback;
}

// 「看视频奖励默认开启」的一次性迁移标记（记录在 profile 文件的 settingsMigrations 字段里）。
// 背景：旧版本这 7 项默认 false，老账号文件里存的是显式 false。只改默认值改不动它们，
// 所以需要一次性迁移：
//   - 文件里没有 settingsMigrations.videoRewardsDefaultOn 标记 => 把 7 项强制写成 true 并打标记；
//   - 已有标记 => 完全不动（用户在新默认值下自己关掉的必须尊重）。
// 迁移是幂等的：重复执行第二次一定走"已有标记"分支，不会再改任何值。
export const VIDEO_REWARD_DEFAULT_ON_MIGRATION = "videoRewardsDefaultOn";

// 迁移覆盖的键 = 7 个看视频奖励 + 1 个升级分享奖励（都是"看广告/分享类"默认开启项）。
// 不含 claimLevelSysReward / claimRoadGrowReward：那两项在旧版本里就已是 true，
// 没有"老账号存成 false 需要纠正"的历史包袱。
export const VIDEO_REWARD_DEFAULT_ON_KEYS = Object.freeze([
  ...VIDEO_REWARD_SETTING_KEYS,
  "claimLevelUpShareReward",
  // 首次制作花艺品分享奖励（c_share[6]）——同类「看广告/分享」入口，默认开启。
  // 老账号文件里没有这个键（normalize 缺省即 true），但为与其余 8 项同口径一并写入。
  "claimFlowerArtFirstShareReward",
]);

// 2026-12-16 用户要求「新功能默认开」：为紫打call、邮件附件自动领取、每日签到+累计档、
// 花艺三线达档、周活跃任务+成长之路宝箱。此前它们是「默认关 + 待实机验证」；
// 改默认值后同样需要一次性迁移，把老账号文件里显式存着的 false 纠正为 true
// （videoRewardsDefaultOn 标记早已写入，不能复用，必须独立标记）。
export const NEW_REWARD_DEFAULT_ON_MIGRATION = "newRewardsDefaultOn";
export const NEW_REWARD_DEFAULT_ON_KEYS = Object.freeze([
  "claimCollectionTierReward",
  "claimTaskWeekReward",
  "claimRoadGrowBoxReward",
  "claimMailRewards",
  "claimYzCallDailyRewards",
  "claimDailySignReward",
  "claimSignGradeReward",
]);

export function migrateVideoRewardDefaults(record) {
  const currentMigrations = isPlainRecord(record?.settingsMigrations)
    ? record.settingsMigrations
    : null;
  const currentSettings = isPlainRecord(record?.settings) ? record.settings : {};
  const videoDone = currentMigrations
    && currentMigrations[VIDEO_REWARD_DEFAULT_ON_MIGRATION] === true;
  const newRewardsDone = currentMigrations
    && currentMigrations[NEW_REWARD_DEFAULT_ON_MIGRATION] === true;
  if (videoDone && newRewardsDone) {
    return {
      changed: false,
      settings: currentSettings,
      settingsMigrations: currentMigrations,
    };
  }
  const settings = { ...currentSettings };
  const settingsMigrations = { ...(currentMigrations || {}) };
  if (!videoDone) {
    for (const key of VIDEO_REWARD_DEFAULT_ON_KEYS) settings[key] = true;
    settingsMigrations[VIDEO_REWARD_DEFAULT_ON_MIGRATION] = true;
  }
  if (!newRewardsDone) {
    for (const key of NEW_REWARD_DEFAULT_ON_KEYS) settings[key] = true;
    settingsMigrations[NEW_REWARD_DEFAULT_ON_MIGRATION] = true;
  }
  return {
    changed: true,
    settings,
    settingsMigrations,
  };
}

export function isPlainRecord(value) {
  if (value == null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function jsonScalarEqual(left, right) {
  return left === right || (Number.isNaN(left) && Number.isNaN(right));
}

export function profileSettingsStoreError(code, message) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = code === "INVALID_PROFILE_SETTINGS" ? 400 : 503;
  return error;
}
