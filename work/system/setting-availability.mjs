// 账号设置「接线可用性」登记处 —— **这是代码事实，不是用户设置**。
//
// 背景（用户 2026-12-09 原话）：
//   「这种东西，把图标先做成灰的，实际接完了之后才让我能选」
// 控制台上有些开关背后还没有真正的代码路径：用户能点、点了什么也不会发生，这是误导。
// 因此本文件登记每个设置键「接线有没有通」，控制台据此把没接线的开关显示为灰色不可选，
// 旁边写明「尚未接线，暂不可选」；接线完成之后才允许用户去选。
//
// 判定口径（唯一依据）：
//   probe = 接线证据字符串。护栏测试 work/system/setting-availability.test.mjs 会读取
//   work/inspect-garden-dryrun.mjs（自动化主循环）的**源码文本**，数 probe 出现的次数：
//     wired === false  ⇔  出现次数 === 0
//   一旦有人把某个功能真正接到主循环里，probe 就会出现，这条测试**立刻变红**，
//   逼着人把这里的 wired 改成 true —— 这就是「接完了才让我能选」的机器保证。
//   · 未接线项：probe = 将来执行该功能的**函数名**（优先填 work/*.mjs 里实际导出的名字，
//     如 runCollectionClaimRound / runSignClaimRound / runTaskExtraClaimRound）。
//     接线时必须 import 并调用这些函数，guard 才能发现「接线完成」。
//   · 当前状态（2026-12-09）：本表所有键 wired 均为 true —— 原先 5 项未接线项已由
//     dryrun-integrator 接进主循环，护栏测试按设计先变红、再据实改成 true。
//   · 已接线项：probe = 自动化源码里必须出现的「接线证据」（设置键本身，或实际干活的函数名）。
//   probe 为空或写错的记录会让护栏测试直接失败，不允许留空。
//
// 维护规则：
//   1. 设置键与 work/system/profile-store.mjs 的 DEFAULT_PROFILE_SETTINGS **逐字相同**；
//      profile-store 新增键时必须同步在这里登记，否则 work/system/setting-availability.test.mjs 会红。
//   2. 接线完成后：把对应记录的 wired 改成 true（必要时把 probe 换成实际干活的函数名），
//      并同步更新 reason 文案；**不要**为了过测试去改 probe。
//   3. 本文件不存任何用户偏好、不读写磁盘、不依赖其他模块（避免循环依赖：
//      profile-store.mjs 会 import 本文件来强制未接线键为 false）。
//   4. 未接线的键在 profile-store.normalizeProfileSettings / mergeProfileSettings 里
//      一律被强制成 false（有效值恒为 false），避免「文件里存着 true、接线上线后突然开始领东西」。
//
// 记录字段：
//   key    账号设置键（与 profile-store.mjs 白名单逐字一致）
//   label  控制台上的中文名（与队列卡片文案对齐，序号/emoji 不入表）
//   wired  接线是否已通（true = 允许用户选；false = 控制台灰显不可选）
//   probe  接线证据字符串（见上）
//   reason 面向控制台/排障的中文说明（用户界面的固定文案是「尚未接线，暂不可选」）

const AVAILABILITY_ENTRIES = [
  // ── 水车 / 订单 / 任务 / 花架 / 材料商城等既有链路：全部已接线 ──
  {
    key: "autoReceiveWaterwheelBuckets",
    label: "领取水车水桶",
    wired: true,
    probe: "autoReceiveWaterwheelBuckets",
    reason: "已接线：自动化主循环读取该设置并执行水车领取",
  },
  {
    key: "skipWaterwheelVideoBuckets",
    label: "跳过视频桶",
    wired: true,
    probe: "skipWaterwheelVideoBuckets",
    reason: "已接线：自动化主循环读取该设置决定视频桶是否跳过",
  },
  {
    key: "autoSubmitOrdinaryResidentOrdersForLevelUp",
    label: "自动提交普通居民订单",
    wired: true,
    probe: "autoSubmitOrdinaryResidentOrdersForLevelUp",
    reason: "已接线：自动化主循环读取该设置决定是否自动提交普通居民订单",
  },
  {
    key: "autoSubmitCyclicStoryOrders",
    label: "自动提交莳花纪闻订单",
    wired: true,
    probe: "autoSubmitCyclicStoryOrders",
    reason: "已接线：自动化主循环读取该设置决定是否自动提交莳花纪闻订单",
  },
  {
    key: "cyclicStoryOnlyHighestExperienceOrder",
    label: "莳花纪闻只交最高经验订单",
    wired: true,
    probe: "cyclicStoryOnlyHighestExperienceOrder",
    reason: "已接线：自动化主循环读取该设置决定莳花纪闻的订单筛选策略",
  },
  {
    key: "autoHandleCyclicNote",
    label: "自动进行花笺集芳任务",
    wired: true,
    probe: "autoHandleCyclicNote",
    reason: "已接线：自动化主循环读取该设置决定是否推进花笺集芳任务",
  },
  {
    key: "autoCompleteCyclicNoteHighestRewardTask",
    label: "只做最高集芳笺任务",
    wired: true,
    probe: "autoCompleteCyclicNoteHighestRewardTask",
    reason: "已接线：自动化主循环读取该设置决定花笺集芳的任务筛选策略",
  },
  {
    key: "customerOrderFlowerCurrencyRewardReleaseMask",
    label: "顾客订单花坊币收益放行",
    wired: true,
    probe: "customerOrderFlowerCurrencyRewardReleaseMask",
    reason: "已接线：自动化主循环读取该掩码决定放行哪些花坊币收益档",
  },
  {
    key: "experienceGuardThresholdPercent",
    label: "经验保护百分比",
    wired: true,
    probe: "experienceGuardThresholdPercent",
    reason: "已接线：经验保护闸门读取该阈值",
  },
  {
    key: "experienceGuardMode",
    label: "等级布防模式",
    wired: true,
    probe: "experienceGuardMode",
    reason: "已接线：经验保护闸门读取该模式（protect / follow）",
  },
  {
    key: "flowerRackTargetArtId",
    label: "花架上架花艺",
    wired: true,
    probe: "flowerRackTargetArtId",
    reason: "已接线：自动化主循环读取该设置决定花架上架的花艺",
  },
  {
    key: "flowerRackAutoSelectTargetArt",
    label: "未设置花艺时自动挑一个",
    wired: true,
    probe: "flowerRackAutoSelectTargetArt",
    reason: "已接线：自动化主循环读取该设置决定是否自动挑选上架花艺",
  },
  {
    key: "businessRejectionBreakerEnabled",
    label: "持续业务拒绝熔断（实验）",
    wired: true,
    probe: "isBusinessRejectionBreakerEnabledForProfile",
    reason: "已接线：仅本账号设置为 true 的 worker 才会在创建熔断器时读取并启用；默认关，旧全局 env 不再启用",
  },
  {
    key: "materialShopMidnightRefreshEnabled",
    label: "材料商城午夜前主动刷新",
    wired: true,
    probe: "materialShopMidnightRefreshEnabled",
    reason: "已接线：自动化主循环读取该设置决定是否主动刷新材料商城",
  },
  {
    key: "materialShopRefreshWindowStart",
    label: "材料商城刷新开始时间",
    wired: true,
    probe: "materialShopRefreshWindowStart",
    reason: "已接线：自动化主循环读取该设置决定刷新窗口起点",
  },
  {
    key: "materialShopRefreshMaxCostYuanbao",
    label: "材料商城单次元宝上限",
    wired: true,
    probe: "materialShopRefreshMaxCostYuanbao",
    reason: "已接线：自动化主循环读取该设置限制刷新花费",
  },
  {
    key: "pearlHireItemReserveCount",
    label: "珍珠雇佣卡保留量",
    wired: true,
    probe: "pearlHireItemReserveCount",
    reason: "已接线：自动化主循环读取该设置决定珍珠雇佣阈值",
  },
  {
    key: "teamOrderTriggerProtectionEnabled",
    label: "49/99 组团触发放行",
    wired: true,
    probe: "teamOrderTriggerProtectionEnabled",
    reason: "已接线：团队订单链路读取该设置决定是否跨过 49/99 触发组团",
  },
  {
    key: "teamOrderPaidRenewProtectionEnabled",
    label: "元宝续次数放行",
    wired: true,
    probe: "teamOrderPaidRenewProtectionEnabled",
    reason: "已接线：团队订单链路读取该设置决定是否花元宝续开",
  },
  {
    key: "teamOrderGuardMultiplier",
    label: "组团经验守卫倍数",
    wired: true,
    probe: "teamOrderGuardMultiplier",
    reason: "已接线：团队订单链路读取该设置计算预留经验",
  },
  {
    key: "residentOrderDailyTarget",
    label: "普通居民订单每日上限",
    wired: true,
    probe: "residentOrderDailyTarget",
    reason: "已接线：自动化主循环读取该设置限制每日提交数",
  },
  // ── 看视频 / 分享奖励 8 项：全部已接线（风险提示另见控制台文案） ──
  {
    key: "claimShopGiftbagYuanbaoVideo",
    label: "商城礼包看视频领元宝",
    wired: true,
    probe: "claimShopGiftbagYuanbaoVideo",
    reason: "已接线：自动化主循环按该设置执行免视频领取",
  },
  {
    key: "claimShopGiftbagWaterVideo",
    label: "商城礼包看视频领水滴",
    wired: true,
    probe: "claimShopGiftbagWaterVideo",
    reason: "已接线：自动化主循环按该设置执行免视频领取（当前版本通常没有可领目标）",
  },
  {
    key: "claimWaterwheelVideoReward",
    label: "领取水车视频奖励",
    wired: true,
    probe: "claimWaterwheelVideoReward",
    reason: "已接线：自动化主循环按该设置执行水车视频奖励领取",
  },
  {
    key: "claimPearlVideoReward",
    label: "观看视频领珍珠",
    wired: true,
    probe: "claimPearlVideoReward",
    reason: "已接线：自动化主循环按该设置执行免视频领取",
  },
  {
    key: "claimDoubleGoldVideo",
    label: "看视频双倍金币",
    wired: true,
    probe: "claimDoubleGoldVideo",
    reason: "已接线：自动化主循环按该设置执行双倍金币续期",
  },
  {
    key: "claimWaterSupplementVideo",
    label: "中午/晚上水滴补领",
    wired: true,
    probe: "claimWaterSupplementVideo",
    reason: "已接线：自动化主循环按该设置执行水滴补领",
  },
  {
    key: "claimGuildVideoReward",
    label: "公会视频建设",
    wired: true,
    probe: "claimGuildVideoReward",
    reason: "已接线：自动化主循环按该设置执行公会视频建设领取",
  },
  {
    key: "claimLevelUpShareReward",
    label: "升级弹窗分享/看视频奖励",
    wired: true,
    probe: "claimLevelUpShareReward",
    reason: "已接线：等级上涨事件按该设置执行一次分享奖励领取",
  },
  {
    key: "claimFlowerArtFirstShareReward",
    label: "首次制作花艺品分享/看视频奖励",
    wired: true,
    probe: "claimFlowerArtFirstShareReward",
    reason: "已接线：首次制作花艺品事件按该设置执行一次分享奖励领取",
  },
  {
    key: "claimCultivationShareReward",
    label: "培育成功分享/看视频奖励",
    wired: true,
    probe: "maybeCultivationShareRewardAction",
    reason: "已接线：主循环每轮按 cultivateTot.cultivateMap 账本执行一次培育成功分享领取；2026-12-21 实机验证通过后默认开启",
  },
  // ── 等级奖励补领 2 项：**已接线**（主循环每轮调用 claimLevelRewardsOnce → runLevelRewardClaimRound，
  //    设置键经 readProfileAutomationSettings 传入并门控动作）。仍未实机验证 ⇒ 默认关闭，但不属于「没接线」。
  {
    key: "claimLevelSysReward",
    label: "等级任务奖励补领",
    wired: true,
    probe: "claimLevelRewardsOnce",
    reason: "已接线：主循环每轮调用 claimLevelRewardsOnce → runLevelRewardClaimRound，按该设置门控",
  },
  {
    key: "claimRoadGrowReward",
    label: "成长之路等级节点补领",
    wired: true,
    probe: "claimLevelRewardsOnce",
    reason: "已接线：主循环每轮调用 claimLevelRewardsOnce → runLevelRewardClaimRound，按该设置门控",
  },
  // ── 邮件 2 项：已接线 ──
  {
    key: "claimMailRewards",
    label: "邮件附件自动领取",
    wired: true,
    probe: "claimMailRewards",
    reason: "已接线：自动化主循环按该设置执行邮件附件领取",
  },
  {
    key: "mailClaimRespectExperienceGuard",
    label: "领取前检查经验保护",
    wired: true,
    probe: "mailClaimRespectExperienceGuard",
    reason: "已接线：邮件领取链路按该设置决定是否做经验保护延后",
  },
  // ── 三批「到达型奖励」新开关：2026-12-09 由 dryrun-integrator **接线完成** ──
  // ── 为紫打call 每日免费道具：已接线，默认关（待 9905 实机验证）──
  {
    key: "claimYzCallDailyRewards",
    label: "为紫打call 每日免费道具",
    wired: true,
    probe: "autoClaimYzCallDaily",
    reason: "已接线：主循环每轮调用 autoClaimYzCallDaily，按该设置门控；同一天最多发一次",
  },
  // 接线前的状态（保留说明，便于复核护栏测试确实起过作用）：这 5 项的执行模块
  // （work/collection-state.mjs / work/sign-claim.mjs / work/task-extra-state.mjs）早已写好并有单测，
  // 但 work/inspect-garden-dryrun.mjs 没有 import 它们 ⇒ 用户点开开关也不会发任何请求。
  // 本表登记为 wired:false 后，护栏测试在接线落地的那一刻**立刻变红**（失败信息原文：
  // 「claimCollectionTierReward 登记为 wired:false，但 work/inspect-garden-dryrun.mjs 里
  //  已出现接线证据 "runCollectionClaimRound" 2 次」），随后把这 5 项改成 wired:true，
  // 用户才在控制台选得到它们 —— 这就是「接完了才让我能选」的机器保证。
  // 注意：接线完成 ≠ 实机验证完成。这 5 项接口仍未实机验证，所以 DEFAULT_PROFILE_SETTINGS
  // 里默认值仍是 false（用户需自己打开），verified 迁移另算。
  {
    key: "claimCollectionTierReward",
    label: "花艺三线达档奖励",
    wired: true,
    probe: "claimCollectionTiersOnce",
    reason: "已接线：主循环每轮调用 claimCollectionTiersOnce → runCollectionClaimRound，按该设置门控",
  },
  {
    key: "claimDailySignReward",
    label: "每日签到",
    wired: true,
    probe: "claimDailySignOnce",
    reason: "已接线：主循环每轮调用 claimDailySignOnce → runSignClaimRound，按该设置门控",
  },
  {
    key: "claimSignGradeReward",
    label: "累计签到 7/14/21/28 天档",
    wired: true,
    probe: "claimDailySignOnce",
    reason: "已接线：随每日签到一起走 claimDailySignOnce → runSignClaimRound，主开关关时强制跟随关",
  },
  {
    key: "claimTaskWeekReward",
    label: "周活跃任务档位",
    wired: true,
    probe: "claimTaskExtraRewardsOnce",
    reason: "已接线：主循环每轮调用 claimTaskExtraRewardsOnce → runTaskExtraClaimRound，按该设置门控",
  },
  {
    key: "claimRoadGrowBoxReward",
    label: "成长之路宝箱",
    wired: true,
    probe: "claimTaskExtraRewardsOnce",
    reason: "已接线：主循环每轮调用 claimTaskExtraRewardsOnce → runTaskExtraClaimRound（周活跃之后领宝箱）",
  },
];

export const SETTING_AVAILABILITY = Object.freeze(
  AVAILABILITY_ENTRIES.map((entry) => Object.freeze({ ...entry })),
);

// 返回可安全 JSON 序列化的副本（服务端接口直接用它，调用方改不到内部常量）。
export function getSettingAvailability() {
  return SETTING_AVAILABILITY.map((entry) => ({ ...entry }));
}

// 未登记的键按「已接线」处理：本表只登记已知事实，未登记 = 没有证据说它没接线，
// 保持旧行为（可选）。白名单漏登记由护栏测试兜住，不靠运行时回退。
export function isSettingWired(key) {
  const entry = SETTING_AVAILABILITY.find((item) => item.key === key);
  return entry ? entry.wired === true : true;
}

export function listUnwiredSettingKeys() {
  return SETTING_AVAILABILITY
    .filter((entry) => entry.wired !== true)
    .map((entry) => entry.key);
}

export function getSettingAvailabilityEntry(key) {
  return SETTING_AVAILABILITY.find((item) => item.key === key) || null;
}
