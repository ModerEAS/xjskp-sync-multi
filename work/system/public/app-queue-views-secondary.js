// 队列看板「次要」页视图投影：经验保护/主线/花架/珍珠/材料商城/团队订单保护。
import { buildExperienceGuardView, normalizeExperienceGuardModeInput } from "./experience-guard-view.js";
import { computeTeamOrderGuardExp } from "./team-order-view.js";
import { getTeamOrderProtectionView } from "./profile-settings-state.js";
// 依赖由 app.js 统一注入（拆分前这些名字都是 app.js 的模块级绑定）。
let canMutateProfileSettings, currentExperienceGuard, currentProfile,
  experienceGuardRearmFlights, formatMainTaskStatus, formatWanNumber, getMainTaskStatus,
  getMaterialShopRefreshMaxSpend, getProfileSettingsControlState,
  isExperienceGuardLegacyRecoveryAvailable, isExperienceGuardRearmRecoverable,
  isExperienceGuardSettlementRecoveryAvailable, normalizeQueueState, shortenRule, state,
  stripTaskIndex, valueOrDash;
export function setDeps(next) {
  ({
    canMutateProfileSettings, currentExperienceGuard, currentProfile, experienceGuardRearmFlights,
    formatMainTaskStatus, formatWanNumber, getMainTaskStatus, getMaterialShopRefreshMaxSpend,
    getProfileSettingsControlState, isExperienceGuardLegacyRecoveryAvailable, isExperienceGuardRearmRecoverable, isExperienceGuardSettlementRecoveryAvailable,
    normalizeQueueState, shortenRule, state, stripTaskIndex,
    valueOrDash,
  } = next);
}

function buildExperienceGuardQueueView(row) {
  const profile = currentProfile();
  const guardControl = state.experienceGuardControl;
  const persistentState = guardControl?.state || null;
  const accountLevel = state.status?.accountLevel
    || state.gardenData?.summary?.accountLevel
    || state.gardenData?.accountLevel
    || null;
  const currentGuard = currentExperienceGuard();
  const settlementUncertain = persistentState?.invalid === true
    && persistentState?.invalidReason === "experience-guard-settlement-unresolved";
  const durableExperienceBlocked = persistentState?.breached === true
    || (persistentState?.invalid === true && !settlementUncertain);
  const effectiveGuard = guardControl
    ? {
        ...(currentGuard || {}),
        // The persistent guard is authoritative for durable blocked state;
        // status artifacts may still describe the previous worker cycle.
        blocked: durableExperienceBlocked,
        experienceProtectionBlocked: durableExperienceBlocked,
        settlementUncertain,
      }
    : currentGuard;
  // 等级布防模式（protect / follow）：缺省/非法值按 protect 处理（与服务端枚举一致）。
  const experienceGuardMode = normalizeExperienceGuardModeInput(
    profile?.settings?.experienceGuardMode,
  );
  const guardView = buildExperienceGuardView({
    accountLevel,
    thresholdPercent: profile?.settings?.experienceGuardThresholdPercent,
    experienceGuard: effectiveGuard,
    mode: experienceGuardMode,
  });
  const pending = getProfileSettingsControlState(
    profile?.id,
    "experienceGuardThresholdPercent",
  ).busy;
  const modeBusy = getProfileSettingsControlState(
    profile?.id,
    "experienceGuardMode",
  ).busy;
  const autoFollowCount = Number(persistentState?.autoFollowCount) || 0;
  const lastAutoFollow = persistentState?.lastAutoFollow || null;
  const followSummary = autoFollowCount > 0
    ? `已自动跟进 ${autoFollowCount} 次`
      + (lastAutoFollow
        ? `（最近 ${lastAutoFollow.fromLevel} → ${lastAutoFollow.toLevel} 级）`
        : "")
    : "尚未发生自动跟进";
  const modeNote = experienceGuardMode === "follow"
    ? `follow 模式：经验保护百分比已忽略（按 0 处理），升级前不拦；${followSummary}。异常跳跃仍会熔断。`
    : "当前为保护模式：经验保护百分比与等级上限同时生效；切换模式后下一轮自动化循环生效。";
  const rearmPending = Boolean(guardControl?.pendingRearm)
    || Boolean(guardControl?.pendingSettlementRecovery)
    || experienceGuardRearmFlights.has(profile?.id);
  const rearmRecoverable = isExperienceGuardRearmRecoverable(persistentState);
  const settlementRecoveryPending = Boolean(guardControl?.pendingSettlementRecovery);
  const settlementRecoveryAvailable = settlementUncertain
    && isExperienceGuardSettlementRecoveryAvailable(guardControl?.pendingSettlement);
  const legacySettlementRecoveryAvailable = settlementUncertain
    && !settlementRecoveryAvailable
    && isExperienceGuardLegacyRecoveryAvailable(guardControl?.pendingSettlement);
  const settlementRecoveryLegacy = settlementRecoveryPending
    && guardControl?.pendingSettlementRecovery?.recoveryMode === "legacy-unverified";
  const rearmLoadFailed = Boolean(state.experienceGuardControlLoadError && guardView.blocked);
  const rearmVisible = rearmPending || rearmRecoverable || rearmLoadFailed || settlementUncertain;
  const rearmStatus = settlementRecoveryPending
    ? settlementRecoveryLegacy
      ? "历史未决保护锁人工解除已提交；不会自动重试收益。"
      : "未决结算恢复已提交，等待新鲜土地权威核对；不会自动重试收获。"
    : guardControl?.pendingRearm
    ? "重新布防已提交，等待实时等级确认；停止账号将在下次启动时确认。"
    : state.experienceGuardControlLoadError
      ? `重新布防状态读取失败：${state.experienceGuardControlLoadError}`
      : settlementUncertain
        ? settlementRecoveryAvailable
          ? "存在未确认的收益请求；请确认账号后核对新鲜土地权威状态，不会自动重试收获。"
          : legacySettlementRecoveryAvailable
            ? "存在缺少执行前快照的历史未决请求；停止账号后可人工解除并记录风险，不会自动重试收益。"
            : "存在未确认的收益请求；当前未暴露可用的权威核对路径，保持保护锁。"
      : rearmRecoverable
        ? "停止或重启不会解除；请确认当前等级后重新布防。"
        : "";
  return {
    state: guardView.blocked
      ? "blocked"
      : row?.state === "pending" ? "pending" : "idle",
    hasData: Boolean(row),
    pending: valueOrDash(row?.pending ?? 0),
    inputValue: guardView.thresholdPercentText,
    inputDisabled: !canMutateProfileSettings(profile?.id),
    inputBusy: pending,
    // 模式来自账号设置（不是 derive 视图）：protect 时视图不返回 mode 字段。
    mode: experienceGuardMode,
    modeDisabled: !canMutateProfileSettings(profile?.id),
    modeBusy,
    modeNote,
    thresholdIgnored: experienceGuardMode === "follow",
    panelBlocked: guardView.blocked,
    panelPending: pending,
    status: guardView.statusText,
    threshold: formatWanNumber(guardView.thresholdRemainingExp),
    remaining: formatWanNumber(guardView.remainingToProtectionExp),
    rule: row?.rule || "",
    rearmVisible,
    rearmDisabled: !profile
      || rearmPending
      || (settlementUncertain
        ? !(settlementRecoveryAvailable || legacySettlementRecoveryAvailable)
        : !rearmRecoverable),
    rearmPending,
    settlementUncertain,
    settlementRecoveryPending,
    settlementRecoveryLegacy,
    legacySettlementRecoveryAvailable,
    rearmStatus,
  };
}

function buildMainTaskQueueView(row) {
  const mainTaskStatus = getMainTaskStatus();
  const taskId = mainTaskStatus?.taskId;
  const taskType = mainTaskStatus?.taskType;
  const canReceive = Boolean(mainTaskStatus?.canReceive);
  return {
    state: canReceive ? "pending" : "idle",
    taskId: valueOrDash(taskId),
    taskType: valueOrDash(taskType),
    progress: valueOrDash(mainTaskStatus?.progressText),
    remaining: valueOrDash(mainTaskStatus?.remainingValue),
    status: formatMainTaskStatus(mainTaskStatus, row),
    hasTask: Boolean(taskId),
    detailTaskId: valueOrDash(taskId),
    description: stripTaskIndex(mainTaskStatus?.desc || "") || "配置中没有任务说明",
    receiveState: canReceive ? "可领取" : "进行中/未达标",
    rule: row?.rule ? shortenRule(row.rule) : "",
  };
}

function buildFlowerRackQueueView(row) {
  const profile = currentProfile();
  const flowerRack = state.gardenData?.flowerRack || null;
  const recommendationsLoaded = Array.isArray(flowerRack?.recommendedArts);
  const recommendations = recommendationsLoaded
    ? flowerRack.recommendedArts.map(normalizeFlowerRackOption).filter(Boolean).slice(0, 5)
    : [];
  const selectedArtId = normalizeFlowerRackArtId(profile?.settings?.flowerRackTargetArtId);
  const offOption = {
    artId: null,
    label: "不自动上架",
    description: recommendationsLoaded ? "只收取到期金币" : "启动账号后更新推荐列表",
  };
  const options = [offOption, ...recommendations];
  let selectedOption = recommendations.find((option) => option.artId === selectedArtId) || null;
  if (!selectedOption && selectedArtId !== null) {
    const retainedOption = buildRetainedFlowerRackOption(flowerRack?.targetArt, selectedArtId);
    if (retainedOption) {
      options.push(retainedOption);
      selectedOption = retainedOption;
    }
  }
  selectedOption ||= offOption;
  // 后端会把"这是自动挑的、因为什么"放在 targetArt.targetArtSource / autoSelectReason 上。
  const targetArt = flowerRack?.targetArt || null;
  const targetArtSource = targetArt && typeof targetArt.targetArtSource === "string"
    ? targetArt.targetArtSource
    : (selectedArtId == null ? "none" : "profile");
  const autoSelectReason = targetArt?.autoSelectReason || "";
  const autoLabelText = targetArtSource === "auto" && autoSelectReason
    ? `自动：${autoSelectReason}`
    : "";
  return {
    state: normalizeQueueState(row),
    hasData: Boolean(row),
    options,
    selectedArtId: selectedOption.artId == null ? "" : String(selectedOption.artId),
    disabled: !profile,
    description: selectedOption.description,
    pending: valueOrDash(row?.pending ?? 0),
    selectedLabel: autoLabelText || selectedOption.label,
    targetArtSource,
    autoSelectReason,
    // 账号设置：未选择花艺时是否允许自动挑一个上架（默认开）。
    // 默认关闭（未实机验证）：只有显式 true 才算开启，缺键按关闭处理。
    autoSelectEnabled: profile?.settings?.flowerRackAutoSelectTargetArt === true,
    status: row?.status || "-",
    rule: row?.rule || selectedOption.description,
  };
}

function normalizeFlowerRackArtId(value) {
  if (value === null || value === undefined || value === "") return null;
  const artId = Number(value);
  return Number.isSafeInteger(artId) && artId > 0 ? artId : null;
}

function normalizeFlowerRackOption(option) {
  const artId = normalizeFlowerRackArtId(option?.artId);
  const rawLabel = String(option?.label || "").trim();
  if (artId === null || !rawLabel) return null;
  const salePrice = Number(option?.salePrice);
  const rackGold = Number(option?.rackGold);
  const label = formatFlowerRackOptionLabel(artId, rawLabel, salePrice, rackGold);
  return {
    artId,
    label,
    description: Number.isFinite(rackGold)
      ? `双倍每架 ${formatChineseInteger(rackGold)} 金币；单件 ${formatChineseInteger(salePrice)}`
      : Number.isFinite(salePrice) ? `单件金币 ${formatChineseInteger(salePrice)}（旧状态）` : "账号推荐花艺",
  };
}

function buildRetainedFlowerRackOption(targetArt, selectedArtId) {
  if (normalizeFlowerRackArtId(targetArt?.artId) !== selectedArtId) return null;
  const materials = Array.isArray(targetArt?.recipe?.materials)
    ? targetArt.recipe.materials
    : [];
  const materialLabels = materials.map((material) => {
    const name = String(material?.itemName || "").trim();
    if (!name) return null;
    const need = Number(material?.needPerArt);
    return material?.kind === "flower" && Number.isFinite(need) && need > 1
      ? `${name}x${need}`
      : name;
  }).filter(Boolean);
  const recipeLabel = materialLabels.length
    ? `${selectedArtId}(${materialLabels.join("+")})`
    : String(targetArt?.label || `${selectedArtId}(${targetArt?.name || "上次选择"})`);
  const label = formatFlowerRackOptionLabel(
    selectedArtId,
    recipeLabel,
    targetArt?.salePrice,
    targetArt?.rackGold,
  );
  return {
    artId: selectedArtId,
    label,
    description: "上次选择，不在当前金币 Top 5 中",
  };
}

function formatFlowerRackOptionLabel(artId, label, salePrice, rackGold) {
  const rawLabel = String(label || "").trim();
  const recipeStart = rawLabel.indexOf("(");
  const recipeText = recipeStart >= 0 ? rawLabel.slice(recipeStart) : `(${rawLabel || "配方待更新"})`;
  const normalizedSalePrice = Number(salePrice);
  const normalizedRackGold = Number(rackGold);
  const priceText = Number.isFinite(normalizedRackGold) && normalizedRackGold > 0
    ? `双倍每架${formatChineseInteger(normalizedRackGold)}金币`
    : Number.isFinite(normalizedSalePrice) && normalizedSalePrice > 0
      ? `单件${formatChineseInteger(normalizedSalePrice)}金币（旧状态）`
    : "无金币售价";
  return `${artId}【${priceText}】${recipeText}`;
}

function formatChineseInteger(value) {
  const amount = Math.max(0, Math.round(Number(value) || 0));
  if (amount < 10000) return String(amount);
  const yi = Math.floor(amount / 100000000);
  const belowYi = amount % 100000000;
  const wan = Math.floor(belowYi / 10000);
  const belowWan = belowYi % 10000;
  let text = yi > 0 ? `${yi}亿` : "";
  const appendZero = () => {
    if (text && !text.endsWith("零")) text += "零";
  };
  if (yi > 0 && belowYi > 0 && belowYi < 10000000) appendZero();
  if (wan > 0) text += `${wan}万`;
  if (belowWan > 0) {
    if ((yi > 0 || wan > 0) && belowWan < 1000) appendZero();
    text += belowWan;
  }
  return text || "0";
}

function buildPearlQueueView(row) {
  const profile = currentProfile();
  return {
    state: normalizeQueueState(row),
    hasData: Boolean(row),
    reserve: String(profile?.settings?.pearlHireItemReserveCount ?? 100),
    disabled: !profile,
    pending: valueOrDash(row?.pending ?? 0),
    status: row?.status || "-",
    rule: row?.rule || "",
  };
}

function buildMaterialShopQueueView(row) {
  const profile = currentProfile();
  const enabled = profile?.settings?.materialShopMidnightRefreshEnabled === true;
  const maxCost = profile?.settings?.materialShopRefreshMaxCostYuanbao ?? 4;
  return {
    state: normalizeQueueState(row),
    hasData: Boolean(row),
    enabled,
    disabled: !profile,
    enabledText: enabled ? "已启用" : "默认关闭",
    windowStart: profile?.settings?.materialShopRefreshWindowStart || "23:50",
    maxCost: String(maxCost),
    maxSpend: String(getMaterialShopRefreshMaxSpend(maxCost)),
    pending: valueOrDash(row?.pending ?? 0),
    status: row?.status || "-",
    rule: "",
  };
}

function buildTeamOrderSettingsView() {
  const profile = currentProfile();
  const residentBoard = state.orderData?.residentBoard || {};
  const guardMultiplier = profile?.settings?.teamOrderGuardMultiplier ?? 2;
  const guardHistoryMaxExp = residentBoard.accountHistoricalMaxTeamExp ?? null;
  // 守卫经验本地实时计算（历史最高 × 倍数），与运行时触发决策算法一致；
  // 避免展示依赖 order-status.json 状态刷新（dryrun 30~58s/轮）造成倍数变更后显示滞后。
  const guardExp = computeTeamOrderGuardExp(guardHistoryMaxExp, guardMultiplier);
  const trigger = getTeamOrderProtectionView(profile?.settings, residentBoard);
  const triggerMode = !trigger.releaseEnabled
    ? "protected"
    : residentBoard.teamOrderDoubleGoldReady === false ? "forced" : "released";
  return {
    hasProfile: Boolean(profile),
    triggerReleaseEnabled: trigger.releaseEnabled,
    triggerMode,
    doubleGoldRemaining: residentBoard.teamOrderDoubleGoldRemainingText || "-",
    paidRenewReleaseEnabled:
      profile?.settings?.teamOrderPaidRenewProtectionEnabled === false,
    guardMultiplier: String(guardMultiplier),
    guardMultiplierBusy: getProfileSettingsControlState(
      profile?.id,
      "teamOrderGuardMultiplier",
    ).busy,
    guardFormulaText: guardHistoryMaxExp === null || guardExp === null
      ? "暂无组团经验历史"
      : `历史最高 ${guardHistoryMaxExp} × ${guardMultiplier} = ${guardExp}`,
  };
}

export {
  buildExperienceGuardQueueView, buildMainTaskQueueView, buildFlowerRackQueueView, normalizeFlowerRackArtId, normalizeFlowerRackOption,
  buildRetainedFlowerRackOption, formatFlowerRackOptionLabel, formatChineseInteger, buildPearlQueueView, buildMaterialShopQueueView,
  buildTeamOrderSettingsView,
};
