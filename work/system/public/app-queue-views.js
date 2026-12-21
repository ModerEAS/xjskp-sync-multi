// 队列看板「常用」页视图投影：水车/居民订单/顾客订单/主线任务/丝绸/经验保护。
import { buildCyclicStoryView } from "./cyclic-story-view.js";
import { buildSpecialOrderCategoryView } from "./special-order-view.js";
// 依赖由 app.js 统一注入（拆分前这些名字都是 app.js 的模块级绑定）。
let QUEUE_MODULE_GROUPS, RESIDENT_ORDER_DAILY_TARGET_DEFAULT, buildExperienceGuardQueueView,
  buildFlowerRackQueueView, buildMainTaskQueueView, buildMaterialShopQueueView,
  buildPearlQueueView, buildTeamOrderSettingsView, canMutateProfileSettings, currentProfile,
  findQueueRow, formatOrdinaryResidentGateReason, formatWanNumber,
  getExperienceGuardStopInfo, getLoginStopInfo, getProfileSettingsControlState,
  getUnwiredSettingsMap, normalizeCustomerOrderRewardReleaseMask, normalizeQueueState,
  profileSettingsClient, shouldShowCyclicNoteQueueCard, state, valueOrDash;
export function setDeps(next) {
  ({
    QUEUE_MODULE_GROUPS, RESIDENT_ORDER_DAILY_TARGET_DEFAULT, buildExperienceGuardQueueView, buildFlowerRackQueueView,
    buildMainTaskQueueView, buildMaterialShopQueueView, buildPearlQueueView, buildTeamOrderSettingsView,
    canMutateProfileSettings, currentProfile, findQueueRow, formatOrdinaryResidentGateReason,
    formatWanNumber, getExperienceGuardStopInfo, getLoginStopInfo, getProfileSettingsControlState,
    getUnwiredSettingsMap, normalizeCustomerOrderRewardReleaseMask, normalizeQueueState, profileSettingsClient,
    shouldShowCyclicNoteQueueCard, state, valueOrDash,
  } = next);
}

function buildQueueDashboardView(activeTab, byArea) {
  const module = (group, index) => findQueueRow(byArea, QUEUE_MODULE_GROUPS[group][index]);
  const waterwheelRow = module("common", 0);
  const freeWaterRow = module("common", 1);
  const ordinaryRow = module("common", 2);
  const satinRow = module("common", 3);
  const experienceRow = module("common", 4);
  const landRow = module("common", 5);
  const mainTaskRow = module("common", 6);
  const customerRow = module("common", 7);
  const cyclicStoryRow = findQueueRow(byArea, QUEUE_MODULE_GROUPS.activities[0]);
  const experienceStop = getExperienceGuardStopInfo();
  const loginStop = experienceStop ? null : getLoginStopInfo();
  return {
    activeTab,
    cycle: valueOrDash(state.status?.cycle),
    step: state.status?.step || "-",
    stopInfo: experienceStop
      ? { ...experienceStop, kind: "experience-guard" }
      : loginStop ? { ...loginStop, kind: "session-expired" } : null,
    statusOk: Boolean(state.status?.ok),
    common: {
      waterwheel: buildWaterwheelQueueView(waterwheelRow),
      videoReward: buildVideoRewardQueueView(),
      levelReward: buildLevelRewardQueueView(),
    mailClaim: buildMailClaimQueueView(),
    yzCall: buildYzCallQueueView(),
      freeWater: buildGenericQueueView(freeWaterRow),
      ordinary: buildOrdinaryResidentQueueView(ordinaryRow),
      satin: buildSatinMaterialQueueView(satinRow),
      experienceGuard: buildExperienceGuardQueueView(experienceRow),
      land: buildGenericQueueView(landRow),
      mainTask: buildMainTaskQueueView(mainTaskRow),
      customer: buildCustomerOrderQueueView(customerRow),
    },
    secondary: {
      palace: buildGenericQueueView(module("secondary", 0)),
      guild: buildGenericQueueView(module("secondary", 1)),
      flowerRack: buildFlowerRackQueueView(module("secondary", 2)),
      pearl: buildPearlQueueView(module("secondary", 3)),
      materialShop: buildMaterialShopQueueView(module("secondary", 4)),
      cyclicNoteVisible: shouldShowCyclicNoteQueueCard(byArea),
    },
    cyclicStory: buildCyclicStoryView(cyclicStoryRow, state.gardenData?.cyclicStory, {
      autoSubmitEnabled: currentProfile()?.settings?.autoSubmitCyclicStoryOrders,
      onlyHighestExperienceEnabled:
        currentProfile()?.settings?.cyclicStoryOnlyHighestExperienceOrder,
      hasProfile: Boolean(currentProfile()),
    }),
    teamOrderSettings: buildTeamOrderSettingsView(),
  };
}

// 只在确实是「非负整数的跳过单数」时才取用；其余（缺失/脏值）一律按「拿不到」处理。
// 纯展示用，不参与任何判定。
function toQueueCountOrNull(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function buildGenericQueueView(row) {
  return {
    state: normalizeQueueState(row),
    hasData: Boolean(row),
    pending: valueOrDash(row?.pending ?? 0),
    status: row?.status || "-",
    rule: row?.rule || "",
  };
}

function buildCustomerOrderQueueView(row) {
  const profile = currentProfile();
  const profileId = profile?.id || null;
  const customerOrders = state.gardenData?.customerOrders || {};
  const dailyLimit = customerOrders.dailyLimit || {};
  const dailyCompleted = dailyLimit.dailyCountKnown === true
    && dailyLimit.tdyCompletedCount != null
    ? dailyLimit.tdyCompletedCount
    : null;
  const releaseKey = "customerOrderFlowerCurrencyRewardReleaseMask";
  const settings = profileId
    ? profileSettingsClient.getEffectiveSettings(profileId) || profile?.settings || {}
    : {};
  const releaseMask = normalizeCustomerOrderRewardReleaseMask(
    settings[releaseKey],
  );
  const transactionView = getProfileSettingsControlState(profileId, releaseKey);
  const blockedStatuses = new Set([
    "conflict",
    "blocked-runtime-degraded",
    "profile-committed-runtime-degraded",
    "blocked-canonical-collision",
    "blocked-settings-state-invalid",
    "protocol-incompatible",
    "profile-missing",
    "unavailable",
  ]);
  const settingsBlocked = blockedStatuses.has(transactionView.status);
  const releaseSummary = !profile
    ? "选择账号后可设置花坊币收益放行列表。"
    : releaseMask === 0
      ? "未放行任何收益，顾客订单自动处理已暂停。"
      : `当前放行收益：${[1, 2, 3]
        .filter((reward) => (releaseMask & (1 << (reward - 1))) !== 0)
        .join("、")}`;
  const settingsStatus = !profile
    ? "暂无账号设置"
    : transactionView.status === "conflict"
      ? "设置冲突，请在顶部事务面板确认"
      : transactionView.busy
        ? "正在保存设置"
        : settingsBlocked
          ? "设置暂不可用"
          : "按账号独立保存，下一轮生效";
  const pending = customerOrders.pendingAutoSubmitActions?.length
    || customerOrders.pendingCustomerOrderActions?.length
    || row?.pending
    || 0;
  // 「本轮因收益算不出来被跳过的单数」：后端在花坊币收益选择结果里已经算好
  // （flowerCurrencySelection.unknownRewardOrderCount），前端只做展示，不新增请求、不改判定；
  // 为 0 时整行不显示（避免「跳过 0 单」这种噪音）。
  const unknownRewardCount = toQueueCountOrNull(
    customerOrders.flowerCurrencySelection?.unknownRewardOrderCount,
  );
  return {
    ...buildGenericQueueView(row),
    state: !profile || releaseMask === 0 ? "blocked" : normalizeQueueState(row),
    hasData: Boolean(row) || Object.keys(customerOrders).length > 0,
    pending: valueOrDash(pending),
    dailyCompleted: valueOrDash(dailyCompleted),
    dailyLimit: valueOrDash(dailyLimit.dailyLimit),
    unknownRewardSkipVisible: unknownRewardCount != null && unknownRewardCount > 0,
    unknownRewardSkipText: unknownRewardCount != null && unknownRewardCount > 0
      ? "未知收益跳过 " + unknownRewardCount + " 单"
      : "",
    reward1: (releaseMask & 1) !== 0,
    reward2: (releaseMask & 2) !== 0,
    reward3: (releaseMask & 4) !== 0,
    rewardControlsDisabled: !profile || !canMutateProfileSettings(profileId) || settingsBlocked,
    rewardSettingsBusy: transactionView.busy,
    rewardSettingsState: transactionView.status,
    releaseSummary,
    settingsStatus,
    rule: row?.rule
      || "收益按官方 item 1002 与 cPrice×order.num 计算；精确放行 1/2/3，历史最高仅作审计。",
  };
}

function buildWaterwheelQueueView(row) {
  const profile = currentProfile();
  const bucketReceiveEnabled =
    profile?.settings?.autoReceiveWaterwheelBuckets !== false;
  const videoBucketSkipEnabled =
    profile?.settings?.skipWaterwheelVideoBuckets === true;
  const resources = state.status?.resources || {};
  const summary = state.gardenData?.summary || {};
  const waterwheel = state.gardenData?.waterwheel || {};
  return {
    ...buildGenericQueueView(row),
    bucketReceiveEnabled,
    bucketReceiveDisabled: !profile,
    bucketReceiveEnabledText: bucketReceiveEnabled ? "开启" : "关闭",
    videoBucketSkipEnabled,
    videoBucketSkipDisabled: !profile || !bucketReceiveEnabled,
    // 水车视频奖励：只依赖账号设置，不依赖父开关（父开关只控制「领桶」）。
    videoRewardEnabled:
      profile?.settings?.claimWaterwheelVideoReward !== false,
    videoRewardDisabled: !profile || !canMutateProfileSettings(profile?.id || null),
    waterDrop: valueOrDash(
      resources.waterDropText || summary.waterDropText || waterwheel.waterDropText,
    ),
    nextDrop: valueOrDash(
      resources.waterDropNextRestoreText || summary.waterDropNextRestoreText,
    ),
    bucketCurrent: valueOrDash(
      summary.waterwheelStoredBucketCount ?? waterwheel.storedBucketCount,
    ),
    bucketMax: valueOrDash(
      summary.waterwheelStoredBucketMax ?? waterwheel.storedBucketMax,
    ),
    claimedToday: valueOrDash(
      summary.waterwheelClaimedBucketCount ?? waterwheel.claimedBucketCount,
    ),
    dailyMax: valueOrDash(
      summary.waterwheelMaxBucketCount ?? waterwheel.maxBucketCount,
    ),
    dailyRemaining: valueOrDash(
      summary.waterwheelRemainingDailyBucketCount
        ?? summary.waterwheelRemainingBucketCount
        ?? waterwheel.remainingDailyBucketCount
        ?? waterwheel.remainingBucketCount,
    ),
    nextGeneration: valueOrDash(
      summary.waterwheelNextBucketGenerationInSeconds != null
        ? `${summary.waterwheelNextBucketGenerationInSeconds}秒`
        : waterwheel.nextBucketGenerationInSeconds != null
          ? `${waterwheel.nextBucketGenerationInSeconds}秒`
          : null,
    ),
    nextBucket: valueOrDash(
      summary.waterwheelNextBucketNo ?? waterwheel.nextBucketNo,
    ),
    nextBucketVideo: Boolean(
      summary.waterwheelNextBucketIsVideo ?? waterwheel.nextBucketIsVideo,
    ),
  };
}

// 「看视频奖励」卡片视图：7 个开关的 checked 全部来自账号设置，**默认 true**（可逐项关闭）。
// disabled 统一按「是否允许改账号设置」判断（无账号/协议不兼容/设置损坏时禁用）。
function buildVideoRewardQueueView() {
  const profile = currentProfile();
  const settings = profile?.settings || {};
  const disabled = !profile || !canMutateProfileSettings(profile?.id || null);
  const view = {
    state: "idle",
    hasData: true,
    // 「已开启 N/6 项」也体现在 pending 计数里（pending 部件会显示「N 项待处理」）。
    pending: 0,
    status: disabled
      ? "选择账号并完成设置同步后可开关"
      : "默认全部开启；可逐项关闭，关闭后下一轮自动化循环生效",
    rule: "默认开启、可逐项关闭。这些入口按「免视频月卡」方式直接领取，等于绕过广告：违反平台规则与用户协议，账号可能被风控或封禁，请自行评估后决定是否关闭。",
    disabled,
  };
  for (const settingKey of [
    "claimShopGiftbagYuanbaoVideo",
    "claimShopGiftbagWaterVideo",
    "claimPearlVideoReward",
    "claimDoubleGoldVideo",
    "claimWaterSupplementVideo",
    "claimGuildVideoReward",
  ]) {
    view[`${settingKey}Enabled`] = settings[settingKey] !== false;
  }
  // 升级弹窗分享奖励：默认开启，缺省即开，只有显式 false 才关闭（与服务端 normalize 同口径）。
  view.claimLevelUpShareRewardEnabled = settings.claimLevelUpShareReward !== false;
  // 首次制作花艺品分享奖励：同上，缺省即开。
  view.claimFlowerArtFirstShareRewardEnabled = settings.claimFlowerArtFirstShareReward !== false;
  // 培育成功分享奖励：2026-12-21 实机验证后默认开启，缺省即开，只有显式 false 才关闭。
  view.claimCultivationShareRewardEnabled = settings.claimCultivationShareReward !== false;
  return view;
}

// 「到达型奖励领取」卡片视图：7 个开关的 checked 全部来自账号设置。
// - 等级奖励补领 2 项（claimLevelSysReward / claimRoadGrowReward）：仍默认关，只有显式 true 才显示为开；
// - 花艺三线/每日签到+累计档/周活跃+成长之路宝箱：2026-12-16 用户要求「新功能默认开」→
//   缺省即开，只有显式 false 才显示为关（与服务端 normalize 同口径）。
// disabled 统一按「是否允许改账号设置」判断（无账号/协议不兼容/设置损坏时禁用）。
function buildLevelRewardQueueView() {
  const profile = currentProfile();
  const settings = profile?.settings || {};
  const disabled = !profile || !canMutateProfileSettings(profile?.id || null);
  const view = {
    state: "idle",
    hasData: true,
    status: disabled
      ? "选择账号并完成设置同步后可开关"
      : "花艺三线/签到/周活跃默认开启（2026-12-16 起），等级奖励补领仍默认关闭（已用 9905 验证）；改动下一轮自动化循环生效",
    rule: "这里都是「已经到达、只是没点领取」的奖励：任务等级奖励、成长之路节点与宝箱、花艺三线达档、每日签到与累计 7/14/21/28 天档、周活跃任务档位。均为白拿、不花资源、不看广告。花艺三线/签到/周活跃自 2026-12-16 起默认开启；等级奖励补领默认关闭但已用 9905 实机验证（成长之路节点已领到 6/9/12 级三档；任务等级奖励当前活动未开启，接口返回 $act_unOpen 时自动跳过）；为紫打call 已实机验证。",
    disabled,
  };
  // 等级奖励补领仍默认关（只有显式 true 才开）。
  for (const settingKey of ["claimLevelSysReward", "claimRoadGrowReward"]) {
    view[`${settingKey}Enabled`] = settings[settingKey] === true;
  }
  // 花艺三线/签到/周活跃：默认开（显式 false 才关）。
  for (const settingKey of [
    "claimCollectionTierReward",
    "claimDailySignReward",
    "claimSignGradeReward",
    "claimTaskWeekReward",
    "claimRoadGrowBoxReward",
  ]) {
    view[`${settingKey}Enabled`] = settings[settingKey] !== false;
  }
  // 未接线的键（服务端 settingAvailability 判定，前端不猜）：不管存储里是什么值都显示为关闭，
  // 控件由 applyProfileSettingsControlStates 灰显，卡片下方写「尚未接线，暂不可选」。
  view.unwired = {};
  for (const [settingKey, entry] of getUnwiredSettingsMap()) {
    view[`${settingKey}Enabled`] = false;
    view.unwired[settingKey] = entry.notice;
  }
  return view;
}

// 「邮件附件自动领取」卡片视图：两个开关的 checked 都来自账号设置。
// - claimMailRewards：**默认开启**（2026-12-16 用户要求「新功能默认开」），显式 false 才显示为关；
// - mailClaimRespectExperienceGuard：**保护性开关，默认开启**，显式 false 才关闭。
// 依据见 runtime/tmp/module-patch/impl-mail.md §5：邮件附件过期会被服务端删除、永久找不回，
// 领取只发 gs.mail.pick（收附件），不涉及广告/分享/支付。
function buildMailClaimQueueView() {
  const profile = currentProfile();
  const settings = profile?.settings || {};
  const disabled = !profile || !canMutateProfileSettings(profile?.id || null);
  const view = {
    state: "idle",
    hasData: true,
    status: disabled
      ? "选择账号并完成设置同步后可开关"
      : "默认开启（2026-12-16 起）；关闭后下一轮自动化循环生效，附件到期即被删除、无法找回",
    rule: "邮件附件是已经发给你的产出，到期后服务端会连邮件一起删除、无法找回。每轮最多自动领取 8 封、临期优先；领前会估算附件经验，超过经验保护线的邮件延后到下一轮，临期邮件仍优先领取。只领取附件，不会点击邮件里的看视频/跳转按钮，也不会删除任何邮件。自 2026-12-16 起默认开启，可用上面的开关关闭。",
    disabled,
  };
  // 收益开关：默认开启，显式 false 才算关（与服务端 normalizeProfileSettings 一致）。
  view.claimMailRewardsEnabled = settings.claimMailRewards !== false;
  // 保护性开关：默认开启，显式 false 才关闭（与服务端 normalizeProfileSettings 一致）。
  view.mailClaimRespectExperienceGuardEnabled =
    settings.mailClaimRespectExperienceGuard !== false;
  return view;
}

// 「为紫打call 每日免费道具」卡片视图：开关 checked 来自账号设置。
// 默认开启（2026-12-16 用户要求默认开，9905 实机验证通过），显式 false 才显示为关。
function buildYzCallQueueView() {
  const profile = currentProfile();
  const settings = profile?.settings || {};
  const disabled = !profile || !canMutateProfileSettings(profile?.id || null);
  const view = {
    state: "idle",
    hasData: true,
    status: disabled
      ? "选择账号并完成设置同步后可开关"
      : "默认开启（2026-12-16 起；9905 实机验证通过）；关闭后不再自动领，当天不领作废",
    rule: "为紫打call 每天能免费领 3 个荧光棒，只发「每日领取」这一个纯领取接口，不投棒、不抽奖、不花钱。因为拿不到服务端「今天领没领」的标记，所以用本地账本：同一个活动每天最多发一次请求，失败也当天停，宁可漏一天也不重复发。2026-12-15/16 已在 9905 实机验证：领到、跨天再领、同日新进程跳过零请求；自 2026-12-16 起默认开启。",
    disabled,
  };
  view.claimYzCallDailyRewardsEnabled = settings.claimYzCallDailyRewards !== false;
  return view;
}

function buildSatinMaterialQueueView(row) {
  const resources = state.status?.resources || {};
  const summary = state.gardenData?.summary || {};
  const specialOrders = state.gardenData?.specialOrders || {};
  const satin = specialOrders?.satin || {};
  const decorate = specialOrders?.decorate || {};
  const satinCompletion = getOrderCompletionParts(satin);
  const materialCompletion = getOrderCompletionParts(decorate);
  const satinView = buildSpecialOrderCategoryView(satin);
  const materialView = buildSpecialOrderCategoryView(decorate);
  return {
    ...buildGenericQueueView(row),
    satin: formatWanNumber(resources.satinSilkText || summary.satinSilkText),
    material: formatWanNumber(
      resources.buildingMaterialText || summary.buildingMaterialText,
    ),
    satinCompleted: satinCompletion.current,
    satinLimit: satinCompletion.limit,
    materialCompleted: materialCompletion.current,
    materialLimit: materialCompletion.limit,
    satinCooldown: valueOrDash(satinView.status),
    satinMissing: satinView.missing,
    materialCooldown: valueOrDash(materialView.status),
    materialMissing: materialView.missing,
  };
}

function getOrderCompletionParts(order) {
  const completed = order?.completedCount
    ?? order?.homePopupCompletedCount
    ?? order?.businessStatsCompletedCount;
  return {
    current: valueOrDash(completed),
    limit: valueOrDash(order?.dailyLimit),
  };
}

function buildOrdinaryResidentQueueView(row) {
  const ordinaryResidentOrders = state.gardenData?.ordinaryResidentOrders || {};
  const profile = currentProfile();
  const profileAutoSubmitEnabled =
    profile?.settings?.autoSubmitOrdinaryResidentOrdersForLevelUp === true;
  const enabled = ordinaryResidentOrders.ordinaryAutoSubmitEnabled
    ?? ordinaryResidentOrders.levelUpAutoSubmitEnabled
    ?? profileAutoSubmitEnabled;
  const pendingAutoSubmitActions = ordinaryResidentOrders.pendingAutoSubmitActions || [];
  const total = ordinaryResidentOrders.total
    ?? state.status?.orders?.ordinaryTotalCount;
  const ready = ordinaryResidentOrders.readyCount
    ?? state.status?.orders?.ordinaryReadyCount;
  const completed = ordinaryResidentOrders.completedCount
    ?? state.status?.orders?.ordinaryCompletedCount;
  const pending = pendingAutoSubmitActions.length || Number(row?.pending || 0);
  const gateReason = ordinaryResidentOrders.ordinaryResidentOrderGateReason
    || row?.ordinaryResidentOrderGateReason
    || row?.gateReason
    || "";
  const configuredDailyTarget = profile?.settings?.residentOrderDailyTarget;
  const blocked = !enabled || (Number(ready || 0) > 0 && pending === 0);
  return {
    state: pending > 0 ? "pending" : blocked ? "blocked" : "idle",
    enabled: Boolean(enabled),
    disabled: !profile,
    enabledText: enabled ? "开启" : "关闭",
    completed: valueOrDash(completed),
    ready: valueOrDash(ready),
    total: valueOrDash(total),
    gateReason: valueOrDash(formatOrdinaryResidentGateReason(gateReason)),
    dailyTarget: String(
      Number.isSafeInteger(configuredDailyTarget)
        ? configuredDailyTarget
        : RESIDENT_ORDER_DAILY_TARGET_DEFAULT,
    ),
    dailyTargetDisabled: !profile,
  };
}

export {
  buildQueueDashboardView, buildGenericQueueView, buildCustomerOrderQueueView, buildWaterwheelQueueView, buildVideoRewardQueueView,
  buildLevelRewardQueueView, buildMailClaimQueueView, buildSatinMaterialQueueView, getOrderCompletionParts, buildOrdinaryResidentQueueView,
};
