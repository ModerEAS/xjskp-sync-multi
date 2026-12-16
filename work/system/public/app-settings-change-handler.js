// 控制台设置变更处理：document 级 input/change 监听，按控件 id 写回账号设置。
import { formatExperienceGuardThresholdPercent, parseExperienceGuardThresholdPercentInput } from "./experience-guard-view.js";
import { formatTeamOrderGuardMultiplier, parseTeamOrderGuardMultiplierInput } from "./team-order-view.js";

export function wireSettingsChangeHandlers(deps) {
  const {
    LEVEL_REWARD_CONTROL_PROMPTS, MAIL_CLAIM_CONTROL_PROMPTS, MATERIAL_SHOP_REFRESH_MAX_COST_OPTIONS, RESIDENT_ORDER_DAILY_TARGET_MAX,
    VIDEO_REWARD_CONTROL_PROMPTS, currentProfile, getMaterialShopRefreshMaxSpend, guarded,
    normalizeCustomerOrderRewardReleaseMask, profileSettingsClient, queueControlDrafts, renderQueue,
    showToast, updateProfileSettings,
  } = deps;

document.addEventListener("change", (event) => {
  if (event.target?.id === "experienceGuardThresholdInput") {
    queueControlDrafts.delete(event.target.id);
    const profile = currentProfile();
    const experienceGuardThresholdPercent = parseExperienceGuardThresholdPercentInput(
      event.target.value,
    );
    if (!profile) {
      showToast("请先选择账号。");
      renderQueue({ forceControlIds: [event.target.id] });
      return;
    }
    if (experienceGuardThresholdPercent === null) {
      event.target.value = formatExperienceGuardThresholdPercent(
        profile.settings?.experienceGuardThresholdPercent,
      );
      showToast("经验保护百分比不能小于 0，且最多保留两位小数。");
      renderQueue({ forceControlIds: [event.target.id] });
      return;
    }
    event.target.value = formatExperienceGuardThresholdPercent(
      experienceGuardThresholdPercent,
    );
    guarded(() => updateProfileSettings(
      { experienceGuardThresholdPercent },
      { successMessage: `经验保护百分比已更新为 ${formatExperienceGuardThresholdPercent(experienceGuardThresholdPercent)}%。` },
    ));
    return;
  }
  if (
    event.target?.id === "experienceGuardModeProtectInput"
    || event.target?.id === "experienceGuardModeFollowInput"
  ) {
    const profile = currentProfile();
    if (!profile) {
      showToast("请先选择账号。");
      renderQueue();
      return;
    }
    const experienceGuardMode = event.target.value === "follow" ? "follow" : "protect";
    guarded(() => updateProfileSettings(
      { experienceGuardMode },
      {
        // 模式由运行中的自动化进程在**下一轮循环**读取，不是立即生效。
        successMessage: experienceGuardMode === "follow"
          ? "等级布防已切到「自动跟进模式」：经验阈值按 0 处理、等级上涨自动跟进上限（安全阀仍在）。下一轮自动化循环生效。"
          : "等级布防已切到「保护模式」：0.5% 阈值 + 等级上限双保险。下一轮自动化循环生效。",
      },
    ));
    return;
  }
  if (event.target?.id === "teamOrderGuardMultiplierInput") {
    queueControlDrafts.delete(event.target.id);
    const profile = currentProfile();
    const teamOrderGuardMultiplier = parseTeamOrderGuardMultiplierInput(
      event.target.value,
    );
    if (!profile) {
      showToast("请先选择账号。");
      renderQueue({ forceControlIds: [event.target.id] });
      return;
    }
    if (teamOrderGuardMultiplier === null) {
      event.target.value = formatTeamOrderGuardMultiplier(
        profile.settings?.teamOrderGuardMultiplier,
      );
      showToast("团队订单守卫倍数必须在 0～10 之间，且最多保留两位小数。");
      renderQueue({ forceControlIds: [event.target.id] });
      return;
    }
    event.target.value = formatTeamOrderGuardMultiplier(
      teamOrderGuardMultiplier,
    );
    guarded(() => updateProfileSettings(
      { teamOrderGuardMultiplier },
      { successMessage: `团队订单守卫倍数已更新为 ${formatTeamOrderGuardMultiplier(teamOrderGuardMultiplier)}。` },
    ));
    return;
  }
  if (event.target?.id === "waterwheelBucketReceiveToggle") {
    guarded(() => updateProfileSettings(
      { autoReceiveWaterwheelBuckets: event.target.checked },
      {
        successMessage: event.target.checked
          ? "领取水车水桶已开启，下一轮自动化循环生效。"
          : "领取水车水桶已关闭，水车状态仍会继续刷新。",
      },
    ));
    return;
  }
  if (event.target?.id === "waterwheelVideoBucketSkipToggle") {
    guarded(() => updateProfileSettings(
      { skipWaterwheelVideoBuckets: event.target.checked },
      {
        successMessage: event.target.checked
          ? "跳过视频桶已开启，下一轮可免看视频领取当前桶基础水滴。"
          : "跳过视频桶已关闭，遇到视频桶时将保留不领取。",
      },
    ));
    return;
  }
  // 「看视频奖励」7 个开关：统一走账号设置，成功文案写清「下一轮循环生效」。
  const videoRewardControl = VIDEO_REWARD_CONTROL_PROMPTS[event.target?.id];
  if (videoRewardControl) {
    guarded(() => updateProfileSettings(
      { [videoRewardControl.settingKey]: event.target.checked },
      {
        successMessage: event.target.checked
          ? `${videoRewardControl.label}已开启，下一轮自动化循环生效。${videoRewardControl.warning || ""}`
          : `${videoRewardControl.label}已关闭，不再发送该入口的领取请求。`,
      },
    ));
    return;
  }
  // 「到达型奖励领取」7 个开关：等级奖励 2 项默认关、其余默认开（均已用 9905 验证），成功文案写清「下一轮循环生效」。
  const levelRewardControl = LEVEL_REWARD_CONTROL_PROMPTS[event.target?.id];
  if (levelRewardControl) {
    // 累计签到档「跟随主开关」：主开关关着时不允许单独打开，否则写入会被合并层强制回 false，
    // 提示语会和真实落库结果不一致（用户以为开了、实际没开）。
    if (
      levelRewardControl.settingKey === "claimSignGradeReward"
      && event.target.checked
      && currentProfile()?.settings?.claimDailySignReward !== true
    ) {
      event.target.checked = false;
      showToast("累计签到档跟随「每日签到」主开关：请先开启每日签到。");
      return;
    }
    guarded(() => updateProfileSettings(
      { [levelRewardControl.settingKey]: event.target.checked },
      {
        successMessage: event.target.checked
          ? `${levelRewardControl.label}已开启，下一轮自动化循环生效。`
          : `${levelRewardControl.label}已关闭，${levelRewardControl.offSuffix || "不再补领该来源的等级奖励。"}`,
      },
    ));
    return;
  }
  // 「邮件附件自动领取」2 个开关：收益开关默认开启（9905 已验证），保护开关默认开启；
  // 成功文案统一写清「下一轮循环生效」，并区分「关掉领取」与「关掉经验保护」两种后果。
  const mailClaimControl = MAIL_CLAIM_CONTROL_PROMPTS[event.target?.id];
  if (mailClaimControl) {
    const isRewardSwitch = mailClaimControl.settingKey === "claimMailRewards";
    guarded(() => updateProfileSettings(
      { [mailClaimControl.settingKey]: event.target.checked },
      {
        successMessage: event.target.checked
          ? `${mailClaimControl.label}已开启，下一轮自动化循环生效。`
          : isRewardSwitch
            ? `${mailClaimControl.label}已关闭，不再自动领取邮件附件（附件过期会被服务端删除）。`
            : `${mailClaimControl.label}已关闭，邮件会直接领取、不再按经验保护线延后。`,
      },
    ));
    return;
  }
  if (event.target?.id === "materialShopMidnightRefreshToggle") {
    const materialShopMidnightRefreshEnabled = event.target.checked;
    const maxCostYuanbao = currentProfile()?.settings?.materialShopRefreshMaxCostYuanbao ?? 4;
    const maxSpendYuanbao = getMaterialShopRefreshMaxSpend(maxCostYuanbao);
    const confirmationMessage = `开启材料商城午夜前主动刷新？每天先用免费次数，再执行单次价格不超过 ${maxCostYuanbao} 元宝的刷新（包含所选值）；当前公式下最多累计消费 ${maxSpendYuanbao} 元宝。`;
    if (
      materialShopMidnightRefreshEnabled
      && !confirm(confirmationMessage)
    ) {
      event.target.checked = false;
      return;
    }
    guarded(() => updateProfileSettings(
      { materialShopMidnightRefreshEnabled },
      {
        successMessage: materialShopMidnightRefreshEnabled
          ? "材料商城午夜前主动刷新已开启，下一轮在指定窗口生效。"
          : "材料商城午夜前主动刷新已关闭。",
        reconfirm: materialShopMidnightRefreshEnabled
          ? () => confirm(confirmationMessage)
          : () => true,
      },
    ));
    return;
  }
  if (event.target?.id === "materialShopRefreshWindowStartInput") {
    queueControlDrafts.delete(event.target.id);
    const materialShopRefreshWindowStart = event.target.value;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(materialShopRefreshWindowStart)) {
      showToast("材料商城刷新开始时间必须是 HH:MM。");
      renderQueue({ forceControlIds: [event.target.id] });
      return;
    }
    guarded(() => updateProfileSettings(
      { materialShopRefreshWindowStart },
      { successMessage: `材料商城刷新窗口已更新为 ${materialShopRefreshWindowStart}–24:00。` },
    ));
    return;
  }
  if (event.target?.id === "materialShopRefreshMaxCostSelect") {
    queueControlDrafts.delete(event.target.id);
    const materialShopRefreshMaxCostYuanbao = Number(event.target.value);
    if (!MATERIAL_SHOP_REFRESH_MAX_COST_OPTIONS.includes(materialShopRefreshMaxCostYuanbao)) {
      showToast("元宝刷新上限不合法。");
      renderQueue({ forceControlIds: [event.target.id] });
      return;
    }
    const previous = currentProfile()?.settings?.materialShopRefreshMaxCostYuanbao ?? 4;
    const maxSpendYuanbao = getMaterialShopRefreshMaxSpend(materialShopRefreshMaxCostYuanbao);
    const confirmationMessage = `提高元宝刷新上限？单次价格等于 ${materialShopRefreshMaxCostYuanbao} 元宝时也会执行；当前公式下最多累计消费 ${maxSpendYuanbao} 元宝。`;
    if (
      materialShopRefreshMaxCostYuanbao > previous
      && !confirm(confirmationMessage)
    ) {
      renderQueue({ forceControlIds: [event.target.id] });
      return;
    }
    guarded(() => updateProfileSettings(
      { materialShopRefreshMaxCostYuanbao },
      {
        successMessage: `材料商城元宝刷新上限已更新为单次 ≤ ${materialShopRefreshMaxCostYuanbao}，包含所选值；最多累计 ${maxSpendYuanbao} 元宝。`,
        reconfirm: materialShopRefreshMaxCostYuanbao > previous
          ? () => confirm(confirmationMessage)
          : () => true,
      },
    ));
    return;
  }
  if (event.target?.id === "teamOrderProtectionToggle") {
    const teamOrderTriggerReleaseEnabled = event.target.checked;
    const teamOrderTriggerProtectionEnabled = !teamOrderTriggerReleaseEnabled;
    const confirmationMessage = "开启 49/99 组团触发放行？只有双倍金币剩余超过3分钟时才会跨过 49/99 并触发免费组团；否则仍强制保护。是否付费续开由右侧的元宝续次数放行独立控制。";
    if (
      teamOrderTriggerReleaseEnabled
      && !confirm(confirmationMessage)
    ) {
      event.target.checked = false;
      return;
    }
    guarded(() => updateProfileSettings(
      { teamOrderTriggerProtectionEnabled },
      {
        successMessage: teamOrderTriggerReleaseEnabled
          ? "49/99 组团触发放行已开启；双倍金币超过3分钟门禁仍强制生效。"
          : "49/99 组团触发放行已关闭，下一次提交决策生效。",
        reconfirm: teamOrderTriggerReleaseEnabled
          ? () => confirm(confirmationMessage)
          : () => true,
      },
    ));
    return;
  }
  if (event.target?.id === "teamOrderPaidRenewProtectionToggle") {
    const teamOrderPaidRenewReleaseEnabled = event.target.checked;
    const teamOrderPaidRenewProtectionEnabled = !teamOrderPaidRenewReleaseEnabled;
    const confirmationMessage = "开启元宝续次数放行？这是按自然触发持续生效的付费授权；当前每次最多消费 60 元宝续开 1 次。每天可能在第 50/100 单触发两次，若都有续开机会，当日最多可能消费 120 元宝。";
    if (
      teamOrderPaidRenewReleaseEnabled
      && !confirm(confirmationMessage)
    ) {
      event.target.checked = false;
      return;
    }
    guarded(() => updateProfileSettings(
      { teamOrderPaidRenewProtectionEnabled },
      {
        successMessage: teamOrderPaidRenewReleaseEnabled
          ? "元宝续次数放行已开启；下一次符合条件的自然触发将最多消费 60 元宝续开 1 次。"
          : "元宝续次数放行已关闭，不会自动消费元宝续次数。",
        reconfirm: teamOrderPaidRenewReleaseEnabled
          ? () => confirm(confirmationMessage)
          : () => true,
      },
    ));
    return;
  }
  if (event.target?.id === "ordinaryAutoSubmitToggle") {
    guarded(() => updateProfileSettings({ autoSubmitOrdinaryResidentOrdersForLevelUp: event.target.checked }));
    return;
  }
  const customerRewardMatch = /^customerOrderReward([123])Toggle$/.exec(event.target?.id || "");
  if (customerRewardMatch) {
    const profile = currentProfile();
    if (!profile) {
      showToast("请先选择账号。");
      renderQueue({ forceControlIds: [event.target.id] });
      return;
    }
    const effectiveSettings = profileSettingsClient.getEffectiveSettings(profile.id)
      || profile.settings
      || {};
    const currentMask = normalizeCustomerOrderRewardReleaseMask(
      effectiveSettings.customerOrderFlowerCurrencyRewardReleaseMask,
    );
    const reward = Number(customerRewardMatch[1]);
    const bit = 1 << (reward - 1);
    const nextMask = event.target.checked ? currentMask | bit : currentMask & ~bit;
    guarded(() => updateProfileSettings(
      { customerOrderFlowerCurrencyRewardReleaseMask: nextMask },
      { successMessage: "顾客订单花坊币收益放行列表已更新，下一轮自动化循环生效。" },
    ));
    return;
  }
  if (event.target?.id === "cyclicStoryAutoSubmitToggle") {
    guarded(() => updateProfileSettings(
      { autoSubmitCyclicStoryOrders: event.target.checked },
      {
        successMessage: event.target.checked
          ? "自动提交莳花纪闻订单已开启。"
          : "自动提交莳花纪闻订单已关闭。",
      },
    ));
    return;
  }
  if (event.target?.id === "cyclicStoryOnlyHighestExperienceToggle") {
    guarded(() => updateProfileSettings(
      { cyclicStoryOnlyHighestExperienceOrder: event.target.checked },
      {
        successMessage: event.target.checked
          ? "莳花纪闻已切换为只做最高经验订单；任一当前订单冷却时整轮等待，最高经验单缺库存也不会降级。"
          : "莳花纪闻最高经验订单模式已关闭，恢复按当前订单顺序最多提交三单。",
      },
    ));
    return;
  }
  if (event.target?.id === "cyclicNoteAutomationToggle") {
    guarded(() => updateProfileSettings(
      { autoHandleCyclicNote: event.target.checked },
      {
        successMessage: event.target.checked
          ? "自动进行花笺集芳任务已开启；将按当前子策略推进或领取任务。"
          : "自动进行花笺集芳任务已关闭；仅展示活动与任务进度。",
      },
    ));
    return;
  }
  if (event.target?.id === "cyclicNoteNaturalCompletionToggle") {
    guarded(() => updateProfileSettings(
      { autoCompleteCyclicNoteHighestRewardTask: event.target.checked },
      {
        successMessage: event.target.checked
          ? "花笺集芳已切换为只做最高集芳笺任务：仅真实行为推进，绝不使用元宝立即完成。"
          : "花笺集芳已切换为处理全部可执行未完成任务；仍只使用真实行为推进。",
      },
    ));
    return;
  }
  if (event.target?.id === "flowerRackTargetSelect") {
    queueControlDrafts.delete(event.target.id);
    const flowerRackTargetArtId = event.target.value ? Number(event.target.value) : null;
    guarded(() => updateProfileSettings(
      { flowerRackTargetArtId },
      { successMessage: "花架上架花艺已更新。" },
    ));
    return;
  }
  if (event.target?.id === "flowerRackAutoSelectToggle") {
    queueControlDrafts.delete(event.target.id);
    const flowerRackAutoSelectTargetArt = event.target.checked;
    guarded(() => updateProfileSettings(
      { flowerRackAutoSelectTargetArt },
      {
        successMessage: flowerRackAutoSelectTargetArt
          ? "已开启自动选择上架花艺：未选择花艺时按净收益自动挑一个上架，下一轮循环生效。"
          : "已关闭自动选择上架花艺：未选择花艺时不再上架，只收取到期金币。",
      },
    ));
    return;
  }
  if (event.target?.id === "pearlHireItemReserveInput") {
    queueControlDrafts.delete(event.target.id);
    const reserveText = event.target.value.trim();
    const pearlHireItemReserveCount = Number(reserveText);
    if (!reserveText || !Number.isSafeInteger(pearlHireItemReserveCount) || pearlHireItemReserveCount < 0) {
      showToast("珍珠雇佣卡保留量必须是非负整数。");
      renderQueue({ forceControlIds: [event.target.id] });
      return;
    }
    guarded(() => updateProfileSettings(
      { pearlHireItemReserveCount },
      { successMessage: "珍珠雇佣卡保留量已更新。" },
    ));
  }
  if (event.target?.id === "residentOrderDailyTargetInput") {
    queueControlDrafts.delete(event.target.id);
    const targetText = event.target.value.trim();
    const residentOrderDailyTarget = Number(targetText);
    if (
      !targetText
      || !Number.isSafeInteger(residentOrderDailyTarget)
      || residentOrderDailyTarget < 0
      || residentOrderDailyTarget > RESIDENT_ORDER_DAILY_TARGET_MAX
    ) {
      showToast(`每日居民订单上限必须是 0～${RESIDENT_ORDER_DAILY_TARGET_MAX} 的整数；填 0 表示关闭上限。`);
      renderQueue({ forceControlIds: [event.target.id] });
      return;
    }
    event.target.value = String(residentOrderDailyTarget);
    guarded(() => updateProfileSettings(
      { residentOrderDailyTarget },
      {
        successMessage: residentOrderDailyTarget === 0
          ? "每日居民订单上限已关闭（不限制），下一轮自动化循环生效。"
          : `每日居民订单上限已更新为 ${residentOrderDailyTarget} 单，下一轮自动化循环生效。`,
      },
    ));
    return;
  }
});
}
