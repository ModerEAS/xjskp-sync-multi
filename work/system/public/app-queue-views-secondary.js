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
  // 「本批待收金币 / 这批已挂多久」：全部来自后端已有的花架行汇总，纯展示。
  // 逐格字段：num（本批件数）、elapsedMs（已挂）、remainingMs（距可收还剩）、state（empty/selling/collectable）。
  // 单格金币口径与后端选品一致：单件 cPrice + 进阶技能加成，再乘本批件数 × 倍率。
  // 倍率取后端已算好的 collectGoldMultiplier（收取那一刻的实际倍率），拿不到就按 1 倍显示。
  const batch = buildFlowerRackBatchView(flowerRack);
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
    // 默认关闭：只有显式 true 才算开启，缺键按关闭处理。
    autoSelectEnabled: profile?.settings?.flowerRackAutoSelectTargetArt === true,
    pendingGoldText: batch.pendingGoldText,
    pendingGoldVisible: batch.pendingGoldVisible,
    elapsedText: batch.elapsedText,
    elapsedVisible: batch.elapsedVisible,
    status: row?.status || "-",
    rule: row?.rule || selectedOption.description,
  };
}

// 花架「本批待收金币 / 已挂多久」展示投影。
// 数据只读后端已经落盘的花架行（flowerRack.rows / targetArt / collectGoldMultiplier），
// 不发任何游戏请求、不参与「要不要上架/要不要收」的判定。
function buildFlowerRackBatchView(flowerRack) {
  const rows = Array.isArray(flowerRack?.rows) ? flowerRack.rows : [];
  const targetArt = flowerRack?.targetArt || null;
  const groupSize = Number(targetArt?.groupSize) > 0 ? Number(targetArt.groupSize) : null;
  const singleGold = resolveFlowerRackSingleGold(targetArt);
  const multiplier = Number(flowerRack?.collectGoldMultiplier) > 0
    ? Number(flowerRack.collectGoldMultiplier)
    : 1;
  const sellingRows = rows.filter((item) => item?.state === "selling");
  const collectableRows = rows.filter((item) => item?.collectable === true);
  const plannedRows = sellingRows.length ? sellingRows : collectableRows;
  const pending = plannedRows.reduce((total, item) => {
    const num = Number(item?.num) > 0 ? Number(item.num) : (groupSize || 0);
    return total + num;
  }, 0);
  const pendingGold = singleGold != null && pending > 0
    ? Math.round(singleGold * pending * multiplier)
    : null;
  // 金币是「按当前倍率估算的到手总额」，不是已落账金额：花架行只有 iid/num/sellStartTime，
  // 没有「已存金额」，真正的结算发生在收取那一刻（倍率可能在此之间变化）。文案必须写「约」，
  // 否则用户会把它当成准数。
  const multiplierText = multiplier > 1
    ? `（按当前 ${multiplier} 倍结算）`
    : "（按当前 1 倍结算）";
  // 「已挂多久」：售卖中的格子同时给出已挂时长与距可收剩余；已到期的格子直接写「金币可收」。
  const elapsedMs = maxFinite(sellingRows.map((item) => item?.elapsedMs));
  const remainingMs = maxFinite(sellingRows.map((item) => item?.remainingMs));
  const elapsedText = elapsedMs != null
    ? `已挂 ${formatFlowerRackDuration(elapsedMs)}`
      + (remainingMs != null ? `，还剩 ${formatFlowerRackDuration(remainingMs)}` : "")
    : collectableRows.length ? "已到期，金币可收" : "";
  return {
    pendingGoldVisible: pendingGold != null && pendingGold > 0,
    pendingGoldText: pendingGold != null && pendingGold > 0
      ? `约 ${formatChineseInteger(pendingGold)} 金币${multiplierText}`
      : "",
    elapsedVisible: Boolean(elapsedText),
    elapsedText,
  };
}

// 单件金币：后端选品结果里的 salePrice（cPrice + 进阶技能加成）。
// 旧状态没有 salePrice 时退回 baseSalePrice；都拿不到就返回 null（界面不显示金币）。
function resolveFlowerRackSingleGold(targetArt) {
  for (const candidate of [targetArt?.salePrice, targetArt?.baseSalePrice]) {
    const gold = Number(candidate);
    if (Number.isFinite(gold) && gold > 0) return gold;
  }
  return null;
}

function maxFinite(values) {
  const numbers = values
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value) && value >= 0);
  return numbers.length ? Math.max(...numbers) : null;
}

// 时长文案与后端 status-format.formatDuration 同口径（后端宽 → 前端不重造单位）。
function formatFlowerRackDuration(ms) {
  const total = Math.ceil(Number(ms) / 1000);
  if (!Number.isFinite(total) || total < 0) return "-";
  if (total === 0) return "可收获";
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (value) => String(value).padStart(2, "0");
  if (days) return `${days}天${pad(hours)}小时${pad(minutes)}分${pad(seconds)}秒`;
  if (hours) return `${hours}小时${pad(minutes)}分${pad(seconds)}秒`;
  return `${minutes}分${pad(seconds)}秒`;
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

// 花架目标下拉的可见名称：花瓶/花材名来自后端 label（c_item 名称映射）或保留项的配方材料名。
// 名称必须排在价格前面；只有编号/占位名时回退为诚实文案，不把裸数字当名字。
function formatFlowerRackOptionLabel(artId, label, salePrice, rackGold) {
  const rawLabel = String(label || "").trim();
  const nameText = resolveFlowerRackRecipeName(artId, rawLabel);
  const normalizedSalePrice = Number(salePrice);
  const normalizedRackGold = Number(rackGold);
  const priceText = Number.isFinite(normalizedRackGold) && normalizedRackGold > 0
    ? `双倍每架${formatChineseInteger(normalizedRackGold)}金币`
    : Number.isFinite(normalizedSalePrice) && normalizedSalePrice > 0
      ? `单件${formatChineseInteger(normalizedSalePrice)}金币（旧状态）`
    : "无金币售价";
  return `${nameText}【${priceText}】`;
}

function resolveFlowerRackRecipeName(artId, rawLabel) {
  const label = String(rawLabel || "").trim();
  const trailingGroup = /[（(]([^()（）]*)[)）]\s*$/.exec(label);
  let name = "";
  if (trailingGroup) {
    const inner = trailingGroup[1].trim();
    const prefix = label.slice(0, trailingGroup.index).trim();
    // 后端推荐项是 “编号【价格】(花瓶+花材)”；targetArt.label 是 “名称 (编号)”。
    name = inner && !/^\d+$/.test(inner) ? inner : stripFlowerRackNamePrefix(prefix);
  } else {
    name = stripFlowerRackNamePrefix(label);
  }
  return isFlowerRackPlaceholderName(name) ? `名称未收录（编号 ${artId}）` : name;
}

function stripFlowerRackNamePrefix(text) {
  const stripped = String(text || "")
    .trim()
    .replace(/^\d+\s*【[^】]*】\s*/, "")
    .replace(/^[（(]\s*|\s*[)）]$/g, "")
    .trim();
  return /^\d+$/.test(stripped) ? "" : stripped;
}

function isFlowerRackPlaceholderName(name) {
  const normalized = String(name || "").trim();
  if (!normalized || /^\d+$/.test(normalized)) return true;
  if (/^(?:0|-|上次选择|配方待更新|待定)$/.test(normalized)) return true;
  // 缺名花材会显示 “花-123”，缺名花瓶 “物品-123”，名称数字为 “0”；
  // 只要有一个占位 token 就不把它当成真实名称。
  return normalized.split("+").some((part) => {
    const token = part.trim().replace(/[xX×]\d+$/, "").trim();
    return !token || /^\d+$/.test(token) || /^(?:物品|花)-\d+$/.test(token) || token === "待定";
  });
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
    reserve: String(profile?.settings?.pearlHireItemReserveCount ?? 5),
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
