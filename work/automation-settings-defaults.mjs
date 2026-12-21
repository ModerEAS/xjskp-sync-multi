// 账号设置的**默认值对象与全局常量**（数据层，无逻辑）。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（底座第 1 批再拆第 1 刀），字面值零改动。
// ⚠️ DEFAULT_PROFILE_SETTINGS 是全项目「设置默认值」的**唯一事实来源**：
//   work/system/profile-store.mjs 与 work/system/setting-availability.mjs 都依赖它。
//   历史上因「两处默认值不一致」踩坑三次（表现为界面显示关、实际在发请求），
//   新增/修改任何键都必须同步 profile-store 的白名单，见 AGENTS §18.2。

import {
  DEFAULT_EXPERIENCE_GUARD_MODE,
  DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT,
  DEFAULT_TEAM_ORDER_GUARD_MULTIPLIER,
} from "./experience-settlement.mjs";
import {
  DEFAULT_MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO,
  DEFAULT_MATERIAL_SHOP_REFRESH_WINDOW_START,
} from "./material-shop-state.mjs";
import {
  DEFAULT_CUSTOMER_ORDER_FLOWER_CURRENCY_REWARD_RELEASE_MASK,
  RESIDENT_ORDER_DAILY_TARGET_DEFAULT,
} from "./order-state.mjs";

export const PLANT_SELECTION_RULE_TEXT = "palace order flower shortages first, then owned flower inventory count ascending, then flowerId ascending";

export const DEFAULT_PROFILE_SETTINGS = {
  autoReceiveWaterwheelBuckets: true,
  skipWaterwheelVideoBuckets: false,
  autoSubmitOrdinaryResidentOrdersForLevelUp: false,
  experienceGuardThresholdPercent: DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT,
  // 等级布防模式（protect/follow）。**默认必须是 protect**（= 现状 + 人工重新布防）；
  // follow = 用户 2026-12-09 拍板的「选项 C」：阈值按 0 处理、等级上涨自动跟进上限。
  experienceGuardMode: DEFAULT_EXPERIENCE_GUARD_MODE,
  materialShopMidnightRefreshEnabled: false,
  materialShopRefreshWindowStart: DEFAULT_MATERIAL_SHOP_REFRESH_WINDOW_START,
  materialShopRefreshMaxCostYuanbao: DEFAULT_MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO,
  // 珍珠雇佣书保留数：默认 5 张（2026-12-09 由 100 降为 5）。
  // 依据见 docs/specs/2026-12-09-pearl-reserve/notes.md：100 在游戏配置里无任何依据，
  // 等于把 100 张书永久锁仓库（≈2 万珍珠）并卡住低库存账号的起步；
  // 留 5 张只作极小缓冲（护身符顶掉等边缘情况），判定逻辑不变。
  pearlHireItemReserveCount: 5,
  teamOrderTriggerProtectionEnabled: true,
  teamOrderPaidRenewProtectionEnabled: true,
  teamOrderGuardMultiplier: DEFAULT_TEAM_ORDER_GUARD_MULTIPLIER,
  residentOrderDailyTarget: RESIDENT_ORDER_DAILY_TARGET_DEFAULT,
  autoSubmitCyclicStoryOrders: false,
  cyclicStoryOnlyHighestExperienceOrder: false,
  customerOrderFlowerCurrencyRewardReleaseMask:
    DEFAULT_CUSTOMER_ORDER_FLOWER_CURRENCY_REWARD_RELEASE_MASK,
  // 花架上架花艺（用户显式选择；null = 未设置）
  flowerRackTargetArtId: null,
  // 未设置花艺时是否自动挑一个上架：**默认 false**（未实机验证，不进生产）。
  // 关闭时行为与旧版本完全一致：不上架、不制作、零副作用。
  // 挑选手册见 work/flower-rack-target-art.mjs（净收益 = 售价 - 花材机会成本）。
  flowerRackAutoSelectTargetArt: false,
  // 看视频奖励 7 个入口：**默认开启**（用户 2026-12-08 决定），控制台可逐项关闭。
  // 注意：真正的开关解析走 video-reward.mjs resolveVideoRewardSettings（账号设置优先、env 兜底、
  // 缺省开启）；这里只是规范化投影，必须与它保持一致，否则状态文档会显示"关"而实际在发请求。
  claimShopGiftbagYuanbaoVideo: true,
  claimShopGiftbagWaterVideo: true,
  claimWaterwheelVideoReward: true,
  claimPearlVideoReward: true,
  claimDoubleGoldVideo: true,
  claimWaterSupplementVideo: true,
  claimGuildVideoReward: true,
  // 到达型等级奖励补领（c_task_sys_lvl 等级档 + c_task_roadGrow 等级节点）：**默认关闭**。
  // 用户硬指令「没测试完的功能不要进生产环境」：gs.taskSys.<混淆方法> / gs.roadGrow.recv
  // 尚未实机验证，默认 false + 只有显式 true 才开启（fail-closed）。
  claimLevelSysReward: false,
  claimRoadGrowReward: false,
  // 花艺三线达档奖励领取（c_flowerCollect type=11/12/13 的 52 档）：**默认开启**
  // （2026-12-16 用户要求「新功能默认开」，随后用 9905 实机验证；控制台开关可关）。
  // 实解三线合计 7110 元宝 + 加速卡/金币/水滴/称号，且不含经验道具 2（纯白拿）。
  claimCollectionTierReward: true,
  // 周活跃任务 + 成长之路宝箱：**默认开启**（2026-12-16 用户要求默认开），显式 false 才关闭。
  claimTaskWeekReward: true,
  claimRoadGrowBoxReward: true,
  // 邮件附件自动领取：**默认开启**（2026-12-16 用户要求默认开），显式 false 才关闭。
  // 附件过期会被服务端删除且无法找回；领前过等级布防（mailClaimRespectExperienceGuard）。
  claimMailRewards: true,
  // 为紫打call（tmpType 5801）每日免费道具：**默认开启**（2026-12-16 用户要求默认开），显式 false 才关闭。
  // 每天白拿 3 个荧光棒（道具 1034），当天不领作废；同一天最多发一次（本地账本按上海自然日）。
  claimYzCallDailyRewards: true,
  // 领邮件前先过等级布防：这是**保护性**开关（不是收益开关），只在已开启的领取流程里做二次确认，
  // 因此保持默认 true；显式 false 才关闭。
  mailClaimRespectExperienceGuard: true,
  // 升级弹窗「分享/看视频」奖励：**默认开启**（用户明确要求「升级时把视频奖励一起领」）。
  // ⚠️ 之前这里漏了这个键，导致 maybeLevelUpShareRewardAction 读到的永远是 undefined
  //    => 功能实际上完全没生效（fail-closed 反而把它关死了）。键名与
  //    work/level-up-share-reward.mjs 的 LEVEL_UP_SHARE_SETTING_KEY 必须一致。
  claimLevelUpShareReward: true,
  // 首次制作花艺品「分享/看视频」奖励（c_share[6]）：**默认开启**（用户 2026-12-09 决策）。
  // 按 artId 一次性发放；候选 = flowerArtTot.flowerArt.makeList − sRecvList − 本地已尝试；
  // 单轮最多 1 次、每天最多 5 次；两阶段落盘（崩溃不重发）。
  claimFlowerArtFirstShareReward: true,
  // 培育成功分享奖励（c_share[7]）：**默认开启（2026-12-21 实机验证通过后，同其他分享奖励）**，只有显式 false 才关闭。
  // 候选 = cultivateTot.cultivateMap 中 status=2 且 isRecvShareRwd=0 的已培育花（含历史已培育未分享的）；
  // 单轮最多 1 次、每天最多 3 次、失败冷却 30 分钟；两阶段落盘，崩溃/失败绝不重发。
  claimCultivationShareReward: true,
  // 每日签到 + 累计签到档：**默认开启**（2026-12-16 用户要求默认开），显式 false 才关闭。
  // 与 work/system/profile-store.mjs 同口径（本项目已因两处不一致踩坑三次）。
  claimDailySignReward: true,
  claimSignGradeReward: true,
};

export const ACCOUNT_MODULE_INTERVAL_MS = Object.freeze({
  flowerUpgrade: 5 * 60 * 1000,
  fmlLand: 2 * 60 * 1000,
  flowerRack: 2 * 60 * 1000,
  pearl: 5 * 60 * 1000,
  materialShop: 5 * 60 * 1000,
  cyclicStory: 2 * 60 * 1000,
  cyclicNote: 2 * 60 * 1000,
  dailyTask: 2 * 60 * 1000,
  benefitBox: 60 * 60 * 1000,
  orderMilestone: 10 * 60 * 1000,
  // 签到按自然日刷新（判据是 $usrTot.sign.lTime 落在本地今天），30 分钟一次足够；
  // 已签 / 已领累计档时 runSignClaimRound 内部 zero-request 早退，不会重复签。
  dailySign: 30 * 60 * 1000,
});

// 双倍金币续期提前量：buff 剩余时间低于该值时补一次 share(11) 续满 4 小时。
// 默认 20 分钟：远大于一轮循环（30~58s）与请求超时，保证不会在"未续上"的窗口里掉 buff；
// 又远小于 4 小时（$videoDoubleTime=14400s），一天最多约 12 次请求（vs c_share[11].limit=999）。
export const DOUBLE_GOLD_RENEW_LEAD_MS = (() => {
  const configured = Number(process.env.AUTO_DOUBLE_GOLD_RENEW_LEAD_SECONDS || 1200);
  return Number.isFinite(configured) && configured > 0 ? configured * 1000 : 20 * 60 * 1000;
})();

export const MAX_MATERIAL_SHOP_REFRESH_ATTEMPTS_PER_CYCLE = 16;

export const DAILY_TASK_ENTER_RETRY_MS = 5 * 60 * 1000;

export const DAILY_TASK_FAILURE_COOLDOWN_MS = 10 * 60 * 1000;

export const BENEFIT_BOX_FAILURE_COOLDOWN_MS = 10 * 60 * 1000;

export const MAIL_FAILURE_COOLDOWN_MS = 10 * 60 * 1000;

export const ORDER_MILESTONE_FAILURE_COOLDOWN_MS = 10 * 60 * 1000;

export const ORDER_MILESTONE_MAX_ACTIONS_PER_CYCLE_DEFAULT = 4;
