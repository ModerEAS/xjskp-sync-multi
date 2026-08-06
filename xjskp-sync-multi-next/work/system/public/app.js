import {
  beginProfileSettingsUpdate,
  getTeamOrderProtectionView,
  rollbackProfileSettingsUpdate,
} from "./profile-settings-state.js";
import {
  TEAM_ORDER_VISIBLE_DAY_COUNT,
  computeTeamOrderGuardExp,
  formatTeamOrderGuardMultiplier,
  getRecentCompletedTeamOrderGroups,
  getRecentTeamOrderCutoffMs,
  parseTeamOrderGuardMultiplierInput,
} from "./team-order-view.js";
import {
  buildExperienceGuardView,
  formatExperienceGuardThresholdPercent,
  parseExperienceGuardThresholdPercentInput,
} from "./experience-guard-view.js";
import { createKeyedCollectionsRenderer } from "./keyed-collections-view.js";
import { buildCyclicStoryView } from "./cyclic-story-view.js";
import { createQueueDashboardRenderer } from "./queue-dashboard-view.js";
import { createQueueCollectionsRenderer } from "./queue-collections-view.js";
import { createTeamOrderArchiveRenderer } from "./team-order-archive-view.js";
import { createUpperDashboardRenderer } from "./upper-dashboard-view.js";
import {
  formatAllowedHostsInput,
  parseAllowedHostsInput,
} from "./allowed-hosts-view.js";

const QUEUE_MODULE_GROUPS = {
  common: [
    { label: "水车水滴", aliases: ["水车水桶"] },
    { label: "挑水工水滴" },
    { label: "普通居民订单" },
    { label: "丝绸建材", aliases: ["丝绸/建材"] },
    { label: "经验保护" },
    { label: "土地补种" },
    { label: "主线任务" },
  ],
  secondary: [
    { label: "宫廷订单" },
    { label: "顾客订单" },
    { label: "公会土地" },
    { label: "花架金币" },
    { label: "珍珠采集" },
    { label: "材料商城" },
  ],
  activities: [
    { area: "莳花纪闻" },
  ],
};

const QUEUE_TAB_KEYS = new Set(["common", "secondary", "activities", "team-orders"]);

const FLOWER_RACK_TARGET_OPTIONS = [
  { artId: null, label: "不自动上架", description: "只收取到期金币" },
  { artId: 305101, label: "藤韵花篮 (305101)", description: "棉花小熊 + 轮生冬青 + 粉红木槿花" },
  { artId: 301722, label: "丹青瓷瓶 (301722)", description: "轻紫大花葱 + 蓝叶苏铁 + 粉鹤芋" },
  { artId: 302003, label: "幽木流芳 (302003)", description: "星河映蕊 + 粉樱月见草 + 金白德鸢" },
  { artId: 302009, label: "幽木流芳 (302009)", description: "星河映蕊 + 蜜合月见草 + 金白德鸢" },
];

const MATERIAL_SHOP_REFRESH_MAX_COST_OPTIONS = [0, 1, 2, 4, 8, 12, 16];
const GAME_VERSION_COPY = {
  unknown: "尚未检查官方版本",
  same: "当前运行版本已是官方最新版本",
  newer: "发现官方新版本",
  older: "当前运行版本高于官方返回版本",
  different: "当前运行版本与官方版本不同",
};

function getMaterialShopRefreshMaxSpend(maxCostYuanbao) {
  return [1, 2, 4, 8, 12, 16]
    .filter((cost) => cost <= maxCostYuanbao)
    .reduce((total, cost) => total + cost, 0);
}

const state = {
  selectedProfileId: null,
  queueTab: "common",
  profiles: [],
  runtime: null,
  migration: null,
  status: null,
  gardenData: null,
  orderData: null,
  logs: [],
  teamOrders: {
    items: [],
    page: 1,
    pageSize: 50,
    total: 0,
  },
  teamOrderLoading: false,
  teamOrderLoadError: null,
  statusLoadError: null,
  validationError: null,
  pendingAction: null,
  gameVersion: null,
  versionCheckPending: false,
};

const $ = (id) => document.getElementById(id);
const upperDashboard = createUpperDashboardRenderer($);
const keyedCollections = createKeyedCollectionsRenderer($, {
  onProfileSelect: selectProfileFromCard,
});
const queueDashboard = createQueueDashboardRenderer($, {
  flowerRackOptions: FLOWER_RACK_TARGET_OPTIONS,
  materialShopCostOptions: MATERIAL_SHOP_REFRESH_MAX_COST_OPTIONS,
});
const queueCollections = createQueueCollectionsRenderer($);
const teamOrderArchive = createTeamOrderArchiveRenderer($);

const START_CONFIRM_POLL_ATTEMPTS = 8;
const START_CONFIRM_POLL_INTERVAL_MS = 500;
const ORDINARY_RESIDENT_ORDER_SLOT_COUNT = 6;
const TEAM_ORDER_FETCH_PAGE_SIZE = 50;
let refreshInFlight = null;
let refreshGeneration = 0;
let gameVersionStateGeneration = 0;
let localSessionToken = null;
let experienceGuardSettingsPendingProfileId = null;
let teamOrderGuardSettingsPendingProfileId = null;
let lastQueueProfileId = null;
const queueControlDrafts = new Map();
const QUEUE_VALUE_CONTROL_IDS = new Set([
  "experienceGuardThresholdInput",
  "flowerRackTargetSelect",
  "pearlHireItemReserveInput",
  "materialShopRefreshWindowStartInput",
  "materialShopRefreshMaxCostSelect",
  "teamOrderGuardMultiplierInput",
]);

on("refreshButton", "click", () => guardedRefreshAll());
on("remoteAccessButton", "click", toggleRemoteAccessPanel);
on("saveAllowedHostsButton", "click", () => guarded(saveAllowedHosts));
on("reloadProfilesButton", "click", () => guardedRefreshAll());
on("openImportButton", "click", () => $("importDialog").showModal());
on("closeImportButton", "click", () => $("importDialog").close());
on("importButton", "click", () => guarded(importProfile));
on("migrateLegacyButton", "click", () => guarded(migrateLegacyCredentials));
on("validateProfileButton", "click", () => guarded(validateProfile));
on("resetCredentialsButton", "click", () => guarded(resetCredentials));
on("startButton", "click", () => guarded(() => runProfileAction("start")));
on("stopButton", "click", () => guarded(() => runProfileAction("stop")));
on("onceButton", "click", () => guarded(() => runProfileAction("once")));
on("ordersButton", "click", () => guarded(() => runProfileAction("orders")));
on("checkGameVersionButton", "click", () => guarded(checkGameVersion));
on("closeSystemButton", "click", () => guarded(closeSystem));
on("stopLegacyButton", "click", () => guarded(stopLegacy));
on("takeoverButton", "click", () => guarded(takeoverLegacy));

document.querySelectorAll("[data-queue-tab]").forEach((button) => {
  button.addEventListener("click", () => {
    const nextTab = QUEUE_TAB_KEYS.has(button.dataset.queueTab) ? button.dataset.queueTab : "common";
    if (state.queueTab === nextTab) return;
    state.queueTab = nextTab;
    renderQueue();
    if (nextTab === "team-orders") renderTeamOrders();
  });
});

document.addEventListener("input", (event) => {
  const controlId = event.target?.id;
  if (!QUEUE_VALUE_CONTROL_IDS.has(controlId)) return;
  queueControlDrafts.set(controlId, {
    profileId: currentProfile()?.id || null,
  });
});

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
    if (experienceGuardSettingsPendingProfileId === profile.id) {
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
    const profileId = profile.id;
    event.target.value = formatExperienceGuardThresholdPercent(
      experienceGuardThresholdPercent,
    );
    experienceGuardSettingsPendingProfileId = profileId;
    event.target.disabled = true;
    event.target.setAttribute("aria-busy", "true");
    guarded(async () => {
      try {
        await updateProfileSettings(
          { experienceGuardThresholdPercent },
          { successMessage: `经验保护百分比已更新为 ${formatExperienceGuardThresholdPercent(experienceGuardThresholdPercent)}%。` },
        );
      } finally {
        if (experienceGuardSettingsPendingProfileId === profileId) {
          experienceGuardSettingsPendingProfileId = null;
        }
        renderQueue({ forceControlIds: [event.target.id] });
      }
    });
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
    if (teamOrderGuardSettingsPendingProfileId === profile.id) {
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
    const profileId = profile.id;
    event.target.value = formatTeamOrderGuardMultiplier(
      teamOrderGuardMultiplier,
    );
    teamOrderGuardSettingsPendingProfileId = profileId;
    event.target.disabled = true;
    event.target.setAttribute("aria-busy", "true");
    guarded(async () => {
      try {
        await updateProfileSettings(
          { teamOrderGuardMultiplier },
          { successMessage: `团队订单守卫倍数已更新为 ${formatTeamOrderGuardMultiplier(teamOrderGuardMultiplier)}。` },
        );
      } finally {
        if (teamOrderGuardSettingsPendingProfileId === profileId) {
          teamOrderGuardSettingsPendingProfileId = null;
        }
        renderQueue({ forceControlIds: [event.target.id] });
      }
    });
    return;
  }
  if (event.target?.id === "materialShopMidnightRefreshToggle") {
    const materialShopMidnightRefreshEnabled = event.target.checked;
    const maxCostYuanbao = currentProfile()?.settings?.materialShopRefreshMaxCostYuanbao ?? 4;
    const maxSpendYuanbao = getMaterialShopRefreshMaxSpend(maxCostYuanbao);
    if (
      materialShopMidnightRefreshEnabled
      && !confirm(`开启材料商城午夜前主动刷新？每天先用免费次数，再执行单次价格不超过 ${maxCostYuanbao} 元宝的刷新（包含所选值）；当前公式下最多累计消费 ${maxSpendYuanbao} 元宝。`)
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
    if (
      materialShopRefreshMaxCostYuanbao > previous
      && !confirm(`提高元宝刷新上限？单次价格等于 ${materialShopRefreshMaxCostYuanbao} 元宝时也会执行；当前公式下最多累计消费 ${maxSpendYuanbao} 元宝。`)
    ) {
      renderQueue({ forceControlIds: [event.target.id] });
      return;
    }
    guarded(() => updateProfileSettings(
      { materialShopRefreshMaxCostYuanbao },
      { successMessage: `材料商城元宝刷新上限已更新为单次 ≤ ${materialShopRefreshMaxCostYuanbao}，包含所选值；最多累计 ${maxSpendYuanbao} 元宝。` },
    ));
    return;
  }
  if (event.target?.id === "teamOrderProtectionToggle") {
    const teamOrderTriggerReleaseEnabled = event.target.checked;
    const teamOrderTriggerProtectionEnabled = !teamOrderTriggerReleaseEnabled;
    if (
      teamOrderTriggerReleaseEnabled
      && !confirm("开启 49/99 组团触发放行？只有双倍金币剩余超过3分钟时才会跨过 49/99 并触发免费组团；否则仍强制保护。是否付费续开由右侧的元宝续次数放行独立控制。")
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
      },
    ));
    return;
  }
  if (event.target?.id === "teamOrderPaidRenewProtectionToggle") {
    const teamOrderPaidRenewReleaseEnabled = event.target.checked;
    const teamOrderPaidRenewProtectionEnabled = !teamOrderPaidRenewReleaseEnabled;
    if (
      teamOrderPaidRenewReleaseEnabled
      && !confirm("开启元宝续次数放行？这是按自然触发持续生效的付费授权；当前每次最多消费 60 元宝续开 1 次。每天可能在第 50/100 单触发两次，若都有续开机会，当日最多可能消费 120 元宝。")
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
      },
    ));
    return;
  }
  if (event.target?.id === "ordinaryAutoSubmitToggle") {
    guarded(() => updateProfileSettings({ autoSubmitOrdinaryResidentOrdersForLevelUp: event.target.checked }));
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
  if (event.target?.id === "flowerRackTargetSelect") {
    queueControlDrafts.delete(event.target.id);
    const flowerRackTargetArtId = event.target.value ? Number(event.target.value) : null;
    guarded(() => updateProfileSettings(
      { flowerRackTargetArtId },
      { successMessage: "花架上架花艺已更新。" },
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
});

await guardedRefreshAll();
guarded(loadSystemSettings, { silent: true }).catch(() => {});
setInterval(() => guardedRefreshAll({ silent: true }).catch(() => {}), 5000);

function toggleRemoteAccessPanel() {
  const panel = $("remoteAccessPanel");
  const willOpen = panel.hidden;
  panel.hidden = !willOpen;
  $("remoteAccessButton").classList.toggle("active", willOpen);
  if (willOpen) guarded(loadSystemSettings, { silent: true }).catch(() => {});
}

async function loadSystemSettings() {
  const settings = await api("/api/system/settings");
  $("allowedHostsInput").value = formatAllowedHostsInput(settings.allowedHosts);
}

async function saveAllowedHosts() {
  const allowedHosts = parseAllowedHostsInput($("allowedHostsInput").value);
  const settings = await api("/api/system/settings", {
    method: "POST",
    body: { allowedHosts },
  });
  $("allowedHostsInput").value = formatAllowedHostsInput(settings.allowedHosts);
  showToast(allowedHosts.length > 0
    ? `远程访问白名单已保存：${allowedHosts.join("、")}。`
    : "已清空远程访问白名单，仅本机可访问。");
}

function guardedRefreshAll(options = {}) {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = guarded(refreshAll, options)
    .finally(() => {
      refreshInFlight = null;
    });
  return refreshInFlight;
}

async function refreshAll() {
  const generation = beginRefreshGeneration();
  const gameVersionGeneration = gameVersionStateGeneration;
  const [runtime, profilesData, migration, gameVersionResult] = await Promise.all([
    api("/api/runtime"),
    api("/api/profiles"),
    api("/api/migration/legacy-credentials"),
    api("/api/system/game-version").then(
      (value) => ({ ok: true, value }),
      () => ({ ok: false }),
    ),
  ]);
  const profiles = sortProfiles(profilesData.profiles || []);
  const selectedProfileId = chooseProfileId(profiles, state.selectedProfileId);
  const profileStatus = selectedProfileId
    ? await fetchProfileStatus(selectedProfileId)
    : {
      status: null,
      gardenData: null,
      orderData: null,
      logs: [],
      teamOrders: emptyTeamOrderPage(),
      teamOrderLoading: false,
      teamOrderLoadError: null,
      statusLoadError: null,
    };
  const gameVersion = gameVersionResult.ok
    ? gameVersionResult.value
    : {
        ...(state.gameVersion || {}),
        checking: false,
        lastError: {
          code: "VERSION_STATUS_UNAVAILABLE",
          message: "游戏版本状态暂时无法读取",
        },
      };
  const snapshot = {
    runtime,
    profiles,
    selectedProfileId,
    migration,
    gameVersion,
    ...profileStatus,
  };
  if (!isCurrentRefreshGeneration(generation)) return false;
  if (gameVersionGeneration !== gameVersionStateGeneration) {
    snapshot.gameVersion = state.gameVersion;
  }
  Object.assign(state, snapshot);
  renderAll();
  return true;
}

async function loadProfileStatus(profileId, generation = beginRefreshGeneration()) {
  const profileStatus = await fetchProfileStatus(profileId);
  if (!isCurrentRefreshGeneration(generation) || state.selectedProfileId !== profileId) return false;
  Object.assign(state, profileStatus);
  return true;
}

async function fetchProfileStatus(profileId) {
  const encodedProfileId = encodeURIComponent(profileId);
  const [statusResult, teamOrderResult] = await Promise.allSettled([
    api(`/api/profiles/${encodedProfileId}/status`),
    fetchRecentTeamOrders(encodedProfileId),
  ]);
  const status = statusResult.status === "fulfilled" ? statusResult.value : {};
  const teamOrders = teamOrderResult.status === "fulfilled"
    ? teamOrderResult.value
    : emptyTeamOrderPage();
  return {
    status: status.summary || null,
    gardenData: status.gardenStatus?.data || null,
    orderData: status.orderStatus?.data || null,
    logs: status.logs || status.summary?.logs || [],
    teamOrders,
    teamOrderLoading: false,
    teamOrderLoadError: teamOrderResult.status === "rejected"
      ? errorMessage(teamOrderResult.reason)
      : null,
    statusLoadError: statusResult.status === "rejected"
      ? errorMessage(statusResult.reason)
      : null,
  };
}

async function fetchRecentTeamOrders(encodedProfileId, now = new Date()) {
  const cutoffMs = getRecentTeamOrderCutoffMs(now);
  const items = [];
  let total = 0;
  let summary = emptyTeamOrderSummary();

  for (let page = 1; ; page += 1) {
    const result = await api(
      `/api/profiles/${encodedProfileId}/team-orders?page=${page}&pageSize=${TEAM_ORDER_FETCH_PAGE_SIZE}`,
    );
    const pageItems = Array.isArray(result.items) ? result.items : [];
    if (page === 1) {
      total = Math.max(0, Number(result.total) || 0);
      summary = result.summary || summary;
    }
    items.push(...pageItems);

    const reachedCutoff = pageItems.some((item) => {
      const finishedAtMs = Date.parse(item?.finishedAt);
      return Number.isFinite(finishedAtMs) && finishedAtMs < cutoffMs;
    });
    const reachedEnd = items.length >= total || pageItems.length < TEAM_ORDER_FETCH_PAGE_SIZE;
    if (reachedCutoff || reachedEnd) break;
  }

  return {
    items,
    page: 1,
    pageSize: TEAM_ORDER_FETCH_PAGE_SIZE,
    total,
    summary,
  };
}

function beginRefreshGeneration() {
  refreshGeneration += 1;
  return refreshGeneration;
}

function isCurrentRefreshGeneration(generation) {
  return generation === refreshGeneration;
}

async function refreshAfterAction() {
  try {
    return await refreshAll();
  } catch (err) {
    console.warn("操作已提交，但状态刷新失败", err);
    return false;
  }
}

async function importProfile() {
  const credentials = {
    PC_USER_ID: $("manualPcUserId").value.trim(),
    OPEN_ID: $("manualOpenId").value.trim(),
    CTOKEN: $("manualCtoken").value.trim(),
    PC_TOKEN: $("manualPcToken").value.trim(),
    BABI_TOKEN: $("manualBabiToken").value.trim(),
  };
  for (const [key, value] of Object.entries(credentials)) {
    if (!value) delete credentials[key];
  }
  const data = await api("/api/profiles/import", {
    method: "POST",
    body: {
      label: $("profileLabel").value.trim(),
      credentialText: $("credentialText").value,
      credentials,
    },
  });
  state.selectedProfileId = data.profile.id;
  state.validationError = null;
  $("importDialog").close();
  clearImportForm();
  await refreshAfterAction();
  showToast("账号已导入，凭据完整后可先验证账号。");
}

async function migrateLegacyCredentials() {
  const data = await api("/api/migration/legacy-credentials", { method: "POST", body: {} });
  state.selectedProfileId = data.profile.id;
  state.validationError = null;
  await refreshAfterAction();
  showToast("迁移完成，旧账号已写入绿色包账号档案。");
}

async function validateProfile() {
  const profile = currentProfile();
  if (!profile?.hasCredentials) {
    showToast("请先迁移或导入完整凭据。");
    return;
  }
  const actionProfileId = profile.id;
  setPendingAction("validate", actionProfileId);
  try {
    const data = await api(`/api/profiles/${encodeURIComponent(profile.id)}/validate`, {
      method: "POST",
      body: {},
    });
    state.selectedProfileId = data.profile.id;
    state.validationError = null;
    const refreshOk = await refreshAfterAction();
    showToast(refreshOk ? "验证账号通过，已更新最近验证时间。" : "验证账号已提交成功，状态刷新失败，请稍后刷新。");
  } catch (err) {
    state.validationError = formatValidationErrorMessage(err);
    await refreshAfterAction();
    renderWizard();
    showToast(state.validationError);
  } finally {
    clearPendingAction("validate", actionProfileId);
  }
}

async function resetCredentials() {
  const profile = currentProfile();
  if (!profile) {
    showToast("请先选择账号。");
    return;
  }
  if (!confirm(`确认重置 ${profile.label} 的凭据？账号卡会保留，启动前需要重新导入。`)) return;
  await api(`/api/profiles/${encodeURIComponent(profile.id)}/reset`, { method: "POST", body: {} });
  state.validationError = null;
  await refreshAfterAction();
  showToast("凭据已重置。");
}

async function runProfileAction(action) {
  const profile = currentProfile();
  if (!profile?.hasCredentials) {
    showToast("请先迁移或导入完整凭据。");
    return;
  }
  const actionProfileId = profile.id;
  setPendingAction(action, actionProfileId);
  try {
    const result = await api(`/api/profiles/${encodeURIComponent(actionProfileId)}/${action}`, {
      method: "POST",
      body: {},
    });
    const refreshOk = await refreshAfterAction();
    if (action === "start") {
      const outcome = await waitForStartOutcome(actionProfileId, result);
      showToast(getStartOutcomeMessage(outcome, result, actionProfileId, refreshOk));
      return;
    }
    showToast(refreshOk ? getActionResultMessage(action, result, actionProfileId) : "操作已提交，但状态刷新失败，请稍后刷新。");
  } catch (err) {
    await refreshAfterFailedAction();
    showToast(getActionErrorMessage(action, err, actionProfileId));
  } finally {
    clearPendingAction(action, actionProfileId);
  }
}

async function refreshAfterFailedAction() {
  const staleRefresh = refreshInFlight;
  if (staleRefresh) await staleRefresh.catch(() => {});
  await guardedRefreshAll({ silent: true }).catch(() => {});
}

async function waitForStartOutcome(profileId, result = {}) {
  for (let attempt = 0; attempt < START_CONFIRM_POLL_ATTEMPTS; attempt++) {
    const run = getProfileRun(profileId);
    if (run?.pid) return { state: "running", run };
    const lastExit = getProfileLastExit(profileId);
    if (lastExit?.startedAt === result?.startedAt) return { state: "exited", lastExit };
    if (attempt < START_CONFIRM_POLL_ATTEMPTS - 1) {
      await wait(START_CONFIRM_POLL_INTERVAL_MS);
      await refreshAfterAction();
    }
  }
  return { state: "unknown" };
}

function getStartOutcomeMessage(outcome, result, actionProfileId, refreshOk = true) {
  if (outcome?.state === "running") return "循环已启动。";
  if (outcome?.state === "exited") return getStartFailureMessage(outcome.lastExit || result);
  if (!refreshOk) return "启动已提交，但状态刷新失败，请稍后刷新。";
  return getActionResultMessage("start", result, actionProfileId);
}

function getStartFailureMessage(result = {}) {
  const reason = result.reason || result.lastExit?.reason;
  if (reason === "session-expired") return "启动失败：会话失效，请先验证账号。";
  if (reason === "experience-guard") return `启动失败：${result.message || result.lastExit?.message || "经验保护检测到异常经验，已停止后续收益动作。"}`;
  if (reason === "startup-not-ready") return result.message || "启动确认超时：任务可能仍在启动中，请稍后刷新。";
  return result.message || "启动失败：未检测到运行中的任务。";
}

function getActionResultMessage(action, result, actionProfileId) {
  if (action === "start") {
    const currentRunAfterAction = getProfileRun(actionProfileId);
    if (currentRunAfterAction?.pid) return "循环已启动。";
    const stopped = getProfileAutomationStopped(actionProfileId);
    const lastExit = getProfileLastExit(actionProfileId);
    const reason = stopped?.reason || lastExit?.reason || result?.reason;
    if (reason === "session-expired") return "启动失败：会话失效，请先验证账号。";
    if (reason === "experience-guard") return `启动失败：${lastExit?.message || stopped?.message || "经验保护检测到异常经验，已停止后续收益动作。"}`;
    return "启动失败：未检测到运行中的任务。";
  }
  if (action === "stop") return result.stopped ? "任务已停止。" : "当前没有可停止的任务。";
  if (action === "once") {
    if (Number(result?.exitCode ?? 0) !== 0) return formatRunActionFailure("一轮执行失败", result);
    return "一轮执行完成。";
  }
  if (action === "orders") {
    if (Number(result?.exitCode ?? 0) !== 0) return formatRunActionFailure("订单查询失败", result);
    return "订单查询完成。";
  }
  return "操作完成。";
}

function formatRunActionFailure(prefix, result = {}) {
  const reason = result.reason || result.lastExit?.reason;
  if (reason === "session-expired") return `${prefix}：会话失效，请先验证账号。`;
  if (reason === "experience-guard") return `${prefix}：经验保护检测到异常经验，已停止后续收益动作。`;
  return `${prefix}：${result.message || reason || `退出码 ${valueOrDash(result.exitCode)}`}`;
}

function getActionErrorMessage(action, err, actionProfileId) {
  const data = err?.data || {};
  const lastExit = data.lastExit || getProfileLastExit(actionProfileId);
  const reason = data.reason || lastExit?.reason;
  if (action === "start") {
    if (reason === "session-expired") return "启动失败：会话失效，请先验证账号。";
    if (reason === "experience-guard") return `启动失败：${lastExit?.message || data.message || "经验保护检测到异常经验，已停止后续收益动作。"}`;
    return data.message || err?.message || "启动失败。";
  }
  if (action === "once") return formatRunActionFailure("一轮执行失败", { ...data, message: data.message || err?.message, lastExit });
  if (action === "orders") return formatRunActionFailure("订单查询失败", { ...data, message: data.message || err?.message, lastExit });
  return data.message || err?.message || "操作失败。";
}

function formatValidationErrorMessage(err) {
  const data = err?.data || {};
  const reason = data.reason || data.lastExit?.reason;
  if (data.error === "SESSION_EXPIRED" || reason === "session-expired") {
    return "验证失败：会话已过期，请重新导入最新凭据。";
  }
  if (data.error === "MISSING_ACCOUNT_SERVER") {
    return data.message || "验证失败：未能确认账号区服，请重新导入最新凭据。";
  }
  return data.message || err?.message || "验证失败，请重新导入凭据。";
}

function setPendingAction(action, profileId) {
  beginRefreshGeneration();
  state.pendingAction = { action, profileId };
  renderWizard();
  renderTask();
}

function clearPendingAction(action, profileId) {
  if (state.pendingAction?.action !== action || state.pendingAction?.profileId !== profileId) return;
  state.pendingAction = null;
  renderWizard();
  renderTask();
}

async function updateProfileSettings(nextSettings, options = {}) {
  const profile = currentProfile();
  if (!profile) {
    showToast("请先选择账号。");
    return;
  }
  const profileId = profile.id;
  const changedControlIds = getControlIdsForSettings(nextSettings);
  beginRefreshGeneration();
  const transaction = beginProfileSettingsUpdate(profile, nextSettings);
  renderQueue();
  try {
    const data = await api(`/api/profiles/${encodeURIComponent(profileId)}/settings`, {
      method: "POST",
      body: transaction.requestSettings,
    });
    beginRefreshGeneration();
    const nextProfile = data.profile || profile;
    state.profiles = state.profiles.map((item) => (
      item.id === nextProfile.id ? { ...item, ...nextProfile } : item
    ));
    if (state.selectedProfileId !== profileId) return;
    await loadProfileStatus(profileId);
    renderAll();
    if (options.successMessage) {
      showToast(options.successMessage);
      return;
    }
    showToast(nextProfile.settings?.autoSubmitOrdinaryResidentOrdersForLevelUp === true
      ? "等级提升自动提交普通居民订单已开启。"
      : "等级提升自动提交普通居民订单已关闭。");
  } catch (err) {
    beginRefreshGeneration();
    rollbackProfileSettingsUpdate(profile, transaction);
    if (state.selectedProfileId === profileId) {
      renderQueue({ forceControlIds: changedControlIds });
    }
    showToast(`设置保存失败：${err.message || "未知错误"}`);
  }
}

async function closeSystem() {
  if (!confirm("关闭本地控制台服务？正在运行的托管任务会先停止。")) return;
  await api("/api/system/stop", { method: "POST", body: {} });
  showToast("控制台正在关闭。");
}

async function stopLegacy() {
  const result = await api("/api/system/stop-legacy", { method: "POST", body: {} });
  await refreshAll();
  showToast(result.stopped ? `已停止 ${result.count || 0} 个旧进程。` : "未发现需要停止的旧进程。");
}

async function takeoverLegacy() {
  await stopLegacy();
  await runProfileAction("start");
}

function getControlIdsForSettings(settings) {
  const mapping = {
    experienceGuardThresholdPercent: "experienceGuardThresholdInput",
    autoSubmitOrdinaryResidentOrdersForLevelUp: "ordinaryAutoSubmitToggle",
    autoSubmitCyclicStoryOrders: "cyclicStoryAutoSubmitToggle",
    teamOrderTriggerProtectionEnabled: "teamOrderProtectionToggle",
    teamOrderPaidRenewProtectionEnabled: "teamOrderPaidRenewProtectionToggle",
    flowerRackTargetArtId: "flowerRackTargetSelect",
    pearlHireItemReserveCount: "pearlHireItemReserveInput",
    materialShopMidnightRefreshEnabled: "materialShopMidnightRefreshToggle",
    materialShopRefreshWindowStart: "materialShopRefreshWindowStartInput",
    materialShopRefreshMaxCostYuanbao: "materialShopRefreshMaxCostSelect",
    teamOrderGuardMultiplier: "teamOrderGuardMultiplierInput",
  };
  return Object.keys(settings)
    .map((key) => mapping[key])
    .filter(Boolean);
}

async function checkGameVersion() {
  const profileId = state.selectedProfileId;
  const checking = state.versionCheckPending || state.gameVersion?.checking === true;
  if (!profileId || checking) return;
  gameVersionStateGeneration += 1;
  state.versionCheckPending = true;
  renderGameVersion();
  try {
    const gameVersion = await api("/api/system/game-version/check", {
      method: "POST",
      body: { profileId },
    });
    gameVersionStateGeneration += 1;
    state.gameVersion = gameVersion;
    const copy = GAME_VERSION_COPY[gameVersion.comparison] || GAME_VERSION_COPY.unknown;
    showToast(`${copy}：运行版 ${gameVersion.localVersion || "-"}，最新版 ${gameVersion.remoteVersion || "-"}。`);
  } catch (error) {
    try {
      const gameVersion = await api("/api/system/game-version");
      gameVersionStateGeneration += 1;
      state.gameVersion = gameVersion;
    } catch {
      // 保留页面已有的最后成功状态，并继续显示原始安全错误。
    }
    throw error;
  } finally {
    state.versionCheckPending = false;
    renderGameVersion();
  }
}

function renderAll() {
  renderRuntime();
  renderGameVersion();
  renderLegacyBanner();
  renderProfiles();
  renderWizard();
  renderTask();
  renderSummary();
  renderQueue();
  renderAccountLevelSummary();
  renderArtifactLinks();
  renderTeamOrders();
}

function renderRuntime() {
  const runtime = state.runtime || {};
  upperDashboard.renderRuntime({
    servicePort: runtime.port || runtime.server?.port || "-",
    servicePid: runtime.server?.pid || "-",
    refreshTime: new Date().toLocaleTimeString("zh-CN", { hour12: false }),
    lockState: runtime.server?.lock ? "正常" : "-",
  });
}

function renderGameVersion() {
  const version = state.gameVersion || {};
  const checking = state.versionCheckPending || version.checking === true;
  const comparison = GAME_VERSION_COPY[version.comparison] ? version.comparison : "unknown";
  const hasError = Boolean(version.lastError?.message);
  const nextCheckText = version.schedule?.nextCheckAt
    ? `下次自动检查：${formatDateTime(version.schedule.nextCheckAt)}`
    : "自动检查：每天 03:00、15:00";
  const lastSuccessText = version.lastSuccessfulCheckAt
    ? `最近成功：${formatDateTime(version.lastSuccessfulCheckAt)}`
    : "最近成功：-";
  const statusText = checking
    ? "正在检查游戏官方版本"
    : hasError
      ? `本次检查失败：${version.lastError.message}`
      : GAME_VERSION_COPY[comparison];
  upperDashboard.renderGameVersion({
    state: checking ? "checking" : hasError ? "error" : comparison,
    localVersion: version.localVersion || "-",
    remoteVersion: version.remoteVersion || "-",
    metaTitle: `${statusText}；${lastSuccessText}；${nextCheckText}`,
    buttonDisabled: !state.selectedProfileId || checking,
    buttonText: checking ? "检查中…" : "检查游戏官方版本",
    buttonTitle: !state.selectedProfileId
      ? "请先选择账号"
      : checking
        ? "游戏官方版本检查正在进行"
        : `${GAME_VERSION_COPY[comparison]}；${nextCheckText}`,
  });
}

function renderLegacyBanner() {
  const legacy = state.runtime?.legacyProcesses || [];
  upperDashboard.renderLegacyShell({ visible: legacy.length > 0 });
  keyedCollections.renderLegacy(legacy);
}

function renderProfiles() {
  upperDashboard.renderProfileCount({ value: String(state.profiles.length) });
  keyedCollections.renderProfiles({
    empty: state.profiles.length === 0,
    items: state.profiles.map((profile) => {
      const missingCount = profile.missingFields?.length || 0;
      const hasValidation = Boolean(profile.lastValidatedAt);
      const runBadge = getProfileRunBadge(profile);
      return {
        id: profile.id,
        label: profile.label || profile.id,
        missingTitle: missingCount ? `缺少 ${profile.missingFields.join(", ")}` : "凭据完整",
        hasCredentials: Boolean(profile.hasCredentials),
        hasMissingFields: missingCount > 0,
        missingCount: String(missingCount),
        hasValidation,
        validationTime: hasValidation ? formatCompactDateTime(profile.lastValidatedAt) : "",
        selected: profile.id === state.selectedProfileId,
        runState: runBadge.state,
        runLabel: runBadge.label,
        runPid: runBadge.pid,
        runMode: runBadge.mode,
        runStartedAt: runBadge.startedAt,
        runHasMissingFields: runBadge.hasMissingFields,
        runMissingCount: runBadge.missingCount,
        runError: runBadge.error,
      };
    }),
  });
}

function selectProfileFromCard(profileId) {
  const generation = beginRefreshGeneration();
  state.selectedProfileId = profileId;
  state.validationError = null;
  clearSelectedProfileView();
  renderAll();
  guarded(async () => {
    const loaded = await loadProfileStatus(profileId, generation);
    if (!loaded) return;
    renderAll();
  });
}

function renderWizard() {
  const profile = currentProfile();
  const hasReadyProfile = state.profiles.some((item) => item.hasCredentials);
  const migration = state.migration || {};
  const legacyCanMigrate = migration.exists && migration.complete && !hasReadyProfile;
  const actionPending = Boolean(state.pendingAction);
  let mode = "missing";
  let title = "需要导入账号凭据";
  let badge = "缺凭据";
  let copyState = "missing";
  let validationError = "";
  let validatedAt = "";
  let missing = profile?.missingFields || migration.missingFields || [];

  if (state.validationError) {
    mode = "invalid";
    title = "账号验证失败";
    badge = "需重导";
    copyState = "invalid";
    validationError = state.validationError;
  } else if (profile?.hasCredentials) {
    mode = "ready";
    title = "账号可用";
    badge = "可运行";
    copyState = profile.lastValidatedAt ? "ready-validated" : "ready-unvalidated";
    validatedAt = profile.lastValidatedAt ? formatCompactDateTime(profile.lastValidatedAt) : "";
    missing = [];
  } else if (legacyCanMigrate) {
    mode = "legacy-found";
    title = "发现旧账号凭据";
    badge = "可迁移";
    copyState = "legacy-found";
    missing = [];
  } else if (profile && !profile.hasCredentials) {
    title = "当前账号缺少字段";
    copyState = "profile-missing";
    missing = profile.missingFields || [];
  } else if (migration.exists && !migration.complete) {
    title = "旧凭据不完整";
    copyState = "legacy-incomplete";
    missing = migration.missingFields || [];
  }

  upperDashboard.renderWizard({
    state: mode,
    badgeText: badge,
    badgeState: mode,
    title,
    copyState,
    validationError,
    validatedAt,
    migrationProfileId: migration.profileId || "旧账号",
    missingVisible: missing.length > 0,
    migrateDisabled: !legacyCanMigrate,
    validateDisabled: actionPending || !profile?.hasCredentials || Boolean(currentProfileRun()),
    importPrimary: !profile?.hasCredentials && !legacyCanMigrate,
  });
  keyedCollections.renderMissingFields(missing);
}

function renderTask() {
  const profile = currentProfile();
  const currentRun = currentProfileRun();
  const canOperate = Boolean(profile?.hasCredentials);
  const actionPending = Boolean(state.pendingAction);
  const canRunNow = canOperate && !currentRun && Boolean(profile?.serverIdx);
  const canRunOnceNow = canOperate && !currentRun && Boolean(profile?.serverIdx);
  const canRunOrdersNow = canOperate && !currentRun && Boolean(profile?.serverIdx);

  upperDashboard.renderTask({
    profileName: profile ? profile.label || profile.id : "未选择账号",
    profileId: profile?.id || "",
    hasProfile: Boolean(profile),
    mode: currentRun ? modeText(currentRun.mode) : "待命",
    pid: currentRun?.pid || "-",
    startedAt: currentRun?.startedAt ? formatDateTime(currentRun.startedAt) : "-",
    doubleGoldRemaining: state.status?.resources?.doubleGoldRemainingText
      || state.gardenData?.summary?.doubleGoldRemainingText
      || "-",
    startDisabled: actionPending || !canRunNow,
    onceDisabled: actionPending || !canRunOnceNow,
    ordersDisabled: actionPending || !canRunOrdersNow,
    stopDisabled: actionPending || !currentRun,
    resetDisabled: !profile,
  });
}

function renderSummary() {
  const summary = state.status;
  const staleStatus = getCurrentStatusStaleInfo();
  const loginStopInfo = getLoginStopInfo();
  const hasCredentials = Boolean(currentProfile()?.hasCredentials);
  upperDashboard.renderSummary({
    statusLabel: staleStatus
      ? "最近状态早于本次启动/退出，查看日志"
      : summary?.updatedAt ? "已刷新" : "暂无状态",
    statusValue: !staleStatus && summary?.updatedAt ? formatDateTime(summary.updatedAt) : "",
    landTotal: valueOrDash(summary?.land?.total),
    landEmpty: valueOrDash(summary?.land?.empty),
    landGrowing: valueOrDash(summary?.land?.growing),
    landMature: valueOrDash(summary?.land?.mature),
    nextMature: summary?.land?.nextMatureText || "-",
    waterDrop: summary?.resources?.waterDropText || "-",
    waterNext: summary?.resources?.waterDropNextRestoreText || "-",
    waterNeed: state.gardenData?.summary?.waterDropNeedText || "",
    resources: {
      gold: formatWanNumber(summary?.resources?.goldText),
      pearl: formatWanNumber(summary?.resources?.pearlText),
      flowerShopCoin: formatWanNumber(summary?.resources?.flowerShopCoinText),
      satinSilk: formatWanNumber(summary?.resources?.satinSilkText),
      buildingMaterial: formatWanNumber(summary?.resources?.buildingMaterialText),
      yuanbao: formatWanNumber(summary?.resources?.yuanbaoText),
      hireItemCount: formatWanNumber(summary?.resources?.hireItemCountText),
    },
    risks: {
      errors: {
        value: summary?.risk?.cycleErrorCount ?? 0,
        state: Number(summary?.risk?.cycleErrorCount || 0) > 0 ? "danger" : "ok",
      },
      status: {
        value: staleStatus ? "状态过期" : summary?.updatedAt ? "已刷新" : "暂无状态",
        state: staleStatus ? "warn" : summary?.updatedAt ? "ok" : "warn",
      },
      login: {
        value: loginStopInfo ? "已失效" : (summary?.risk?.loginStateText || "待验证"),
        state: loginStopInfo ? "danger" : summary?.risk?.loginState === "normal" ? "ok" : "warn",
      },
      credentials: {
        value: hasCredentials ? "完整" : "不完整",
        state: hasCredentials ? "ok" : "danger",
      },
    },
  });
}

function renderQueue({ forceControlIds = [] } = {}) {
  const rows = state.status?.queue || [];
  const byArea = new Map(rows.map((row) => [row.area, row]));
  const activeTab = QUEUE_TAB_KEYS.has(state.queueTab) ? state.queueTab : "common";
  const profileId = currentProfile()?.id || null;
  const forced = new Set(forceControlIds);
  if (profileId !== lastQueueProfileId) {
    queueControlDrafts.clear();
    for (const controlId of QUEUE_VALUE_CONTROL_IDS) forced.add(controlId);
    lastQueueProfileId = profileId;
  }
  const dirtyControlIds = new Set(
    [...queueControlDrafts]
      .filter(([, draft]) => draft.profileId === profileId)
      .map(([controlId]) => controlId),
  );
  const view = buildQueueDashboardView(activeTab, byArea);
  queueDashboard.render(view, {
    dirtyControlIds,
    forceControlIds: forced,
  });

  queueCollections.renderOrdinary(buildOrdinaryResidentSlotsView(
    state.gardenData?.ordinaryResidentOrders?.orders,
  ));
  queueCollections.renderCyclicNote(
    view.secondary.cyclicNoteVisible
      ? buildCyclicNoteQueueView(findQueueRow(byArea, { area: "花笺集芳" }))
      : null,
  );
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
      freeWater: buildGenericQueueView(freeWaterRow),
      ordinary: buildOrdinaryResidentQueueView(ordinaryRow),
      satin: buildSatinMaterialQueueView(satinRow),
      experienceGuard: buildExperienceGuardQueueView(experienceRow),
      land: buildGenericQueueView(landRow),
      mainTask: buildMainTaskQueueView(mainTaskRow),
    },
    secondary: {
      palace: buildGenericQueueView(module("secondary", 0)),
      customer: buildGenericQueueView(module("secondary", 1)),
      guild: buildGenericQueueView(module("secondary", 2)),
      flowerRack: buildFlowerRackQueueView(module("secondary", 3)),
      pearl: buildPearlQueueView(module("secondary", 4)),
      materialShop: buildMaterialShopQueueView(module("secondary", 5)),
      cyclicNoteVisible: shouldShowCyclicNoteQueueCard(byArea),
    },
    cyclicStory: buildCyclicStoryView(cyclicStoryRow, state.gardenData?.cyclicStory, {
      autoSubmitEnabled: currentProfile()?.settings?.autoSubmitCyclicStoryOrders,
      hasProfile: Boolean(currentProfile()),
    }),
    teamOrderSettings: buildTeamOrderSettingsView(),
  };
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

function buildWaterwheelQueueView(row) {
  const resources = state.status?.resources || {};
  const summary = state.gardenData?.summary || {};
  const waterwheel = state.gardenData?.waterwheel || {};
  return {
    ...buildGenericQueueView(row),
    waterDrop: valueOrDash(
      resources.waterDropText || summary.waterDropText || waterwheel.waterDropText,
    ),
    nextDrop: valueOrDash(
      resources.waterDropNextRestoreText || summary.waterDropNextRestoreText,
    ),
    bucketCurrent: valueOrDash(
      summary.waterwheelRemainingBucketCount ?? waterwheel.remainingBucketCount,
    ),
    bucketMax: valueOrDash(
      summary.waterwheelMaxBucketCount ?? waterwheel.maxBucketCount,
    ),
    nextBucket: valueOrDash(
      summary.waterwheelNextBucketNo ?? waterwheel.nextBucketNo,
    ),
    nextBucketVideo: Boolean(
      summary.waterwheelNextBucketIsVideo ?? waterwheel.nextBucketIsVideo,
    ),
  };
}

function buildSatinMaterialQueueView(row) {
  const resources = state.status?.resources || {};
  const summary = state.gardenData?.summary || {};
  const specialOrders = state.gardenData?.specialOrders || {};
  const satin = specialOrders?.satin || {};
  const decorate = specialOrders?.decorate || {};
  const satinCompletion = getOrderCompletionParts(satin);
  const materialCompletion = getOrderCompletionParts(decorate);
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
    satinCooldown: valueOrDash(formatOrderCooldown(satin)),
    materialCooldown: valueOrDash(formatOrderCooldown(decorate)),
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
  const enabled = ordinaryResidentOrders.levelUpAutoSubmitEnabled
    ?? profileAutoSubmitEnabled;
  const mainTaskStatusAfter = ordinaryResidentOrders.mainTaskStatusAfter
    || getMainTaskStatus();
  const pendingAutoSubmitActions = ordinaryResidentOrders.pendingAutoSubmitActions || [];
  const total = ordinaryResidentOrders.total
    ?? state.status?.orders?.ordinaryTotalCount;
  const ready = ordinaryResidentOrders.readyCount
    ?? state.status?.orders?.ordinaryReadyCount;
  const completed = ordinaryResidentOrders.completedCount
    ?? state.status?.orders?.ordinaryCompletedCount;
  const pending = pendingAutoSubmitActions.length || Number(row?.pending || 0);
  const gateReason = mainTaskStatusAfter?.ordinaryResidentOrderGateReason
    || row?.gateReason
    || "";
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
  };
}

function buildExperienceGuardQueueView(row) {
  const profile = currentProfile();
  const accountLevel = state.status?.accountLevel
    || state.gardenData?.summary?.accountLevel
    || state.gardenData?.accountLevel
    || null;
  const guardView = buildExperienceGuardView({
    accountLevel,
    thresholdPercent: profile?.settings?.experienceGuardThresholdPercent,
    experienceGuard: currentExperienceGuard(),
  });
  const pending = profile?.id === experienceGuardSettingsPendingProfileId;
  return {
    state: guardView.blocked
      ? "blocked"
      : row?.state === "pending" ? "pending" : "idle",
    hasData: Boolean(row),
    pending: valueOrDash(row?.pending ?? 0),
    inputValue: guardView.thresholdPercentText,
    inputDisabled: !profile || pending,
    inputBusy: pending,
    panelBlocked: guardView.blocked,
    panelPending: pending,
    status: guardView.statusText,
    threshold: formatWanNumber(guardView.thresholdRemainingExp),
    remaining: formatWanNumber(guardView.remainingToProtectionExp),
    rule: row?.rule || "",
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
  const selectedArtId = profile?.settings?.flowerRackTargetArtId ?? null;
  const selectedOption = FLOWER_RACK_TARGET_OPTIONS.find((option) => (
    option.artId === selectedArtId
  )) || FLOWER_RACK_TARGET_OPTIONS[0];
  return {
    state: normalizeQueueState(row),
    hasData: Boolean(row),
    selectedArtId: selectedOption.artId == null ? "" : String(selectedOption.artId),
    disabled: !profile,
    description: selectedOption.description,
    pending: valueOrDash(row?.pending ?? 0),
    selectedLabel: selectedOption.label,
    status: row?.status || "-",
    rule: row?.rule || selectedOption.description,
  };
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
    guardMultiplierBusy: teamOrderGuardSettingsPendingProfileId === profile?.id,
    guardFormulaText: guardHistoryMaxExp === null || guardExp === null
      ? "暂无组团经验历史"
      : `历史最高 ${guardHistoryMaxExp} × ${guardMultiplier} = ${guardExp}`,
  };
}

function normalizeQueueState(row) {
  if (row?.state === "blocked") return "blocked";
  if (row?.state === "pending") return "pending";
  return "idle";
}

function shouldShowCyclicNoteQueueCard(byArea) {
  const cyclicNote = state.gardenData?.cyclicNote;
  return cyclicNote?.active === true || byArea.has("花笺集芳");
}

function getExperienceGuardStopInfo() {
  const profileId = currentProfile()?.id || state.selectedProfileId || null;
  const stopped = state.status?.risk?.automationStopped || state.gardenData?.summary?.automationStopped || null;
  if (!getCurrentStatusStaleInfo() && stopped?.reason === "experience-guard") {
    return {
      profileId,
      title: "经验保护检测到异常经验",
      message: stopped.message || currentExperienceGuard()?.reasonText || "已停止后续收益动作。",
      stoppedAt: stopped.stoppedAt || null,
      source: "status",
    };
  }

  const lastExit = profileId ? getProfileLastExit(profileId) : state.runtime?.lastExit || null;
  if (
    lastExit?.reason === "experience-guard"
    && (!profileId || !lastExit.profileId || lastExit.profileId === profileId)
  ) {
    return {
      profileId: lastExit.profileId || profileId,
      title: "经验保护检测到异常经验",
      message: lastExit.message || "已停止后续收益动作。",
      stoppedAt: lastExit.exitedAt || null,
      source: "runtime",
    };
  }

  return null;
}

function getLoginStopInfo() {
  const profileId = currentProfile()?.id || state.selectedProfileId || null;
  const stopped = state.status?.risk?.automationStopped || state.gardenData?.summary?.automationStopped || null;
  if (!getCurrentStatusStaleInfo() && stopped?.reason === "session-expired") {
    return {
      profileId,
      title: "已自动停止：登录态失效",
      message: stopped.message || "账号可能在手机端登录，建议先验证账号，再重新启动循环。",
      stoppedAt: stopped.stoppedAt || null,
      source: "status",
    };
  }

  const lastExit = profileId ? getProfileLastExit(profileId) : state.runtime?.lastExit || null;
  if (
    lastExit?.reason === "session-expired"
    && (!profileId || !lastExit.profileId || lastExit.profileId === profileId)
  ) {
    return {
      profileId: lastExit.profileId || profileId,
      title: "已自动停止：登录态失效",
      message: "账号可能在手机端登录，建议先验证账号，再重新启动循环。",
      stoppedAt: lastExit.exitedAt || null,
      source: "runtime",
    };
  }

  return null;
}

function getCurrentStatusStaleInfo() {
  const profileId = currentProfile()?.id || state.selectedProfileId || null;
  const statusUpdatedAt = parseStatusTime(state.status?.updatedAt);
  if (!profileId || !statusUpdatedAt) return null;
  const run = getProfileRun(profileId);
  const lastExit = getProfileLastExit(profileId);
  const referenceTimes = [
    parseStatusTime(run?.startedAt),
    parseStatusTime(lastExit?.startedAt),
    parseStatusTime(lastExit?.exitedAt),
  ].filter(Boolean);
  if (!referenceTimes.length) return null;
  const newestReference = referenceTimes.sort((a, b) => b.getTime() - a.getTime())[0];
  if (statusUpdatedAt.getTime() >= newestReference.getTime()) return null;
  return {
    profileId,
    statusUpdatedAt,
    referenceTime: newestReference,
  };
}

function parseStatusTime(value) {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === "number") {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const text = String(value).trim();
  if (!text) return null;
  const parsed = new Date(text.includes("T") ? text : text.replace(" ", "T"));
  if (!Number.isNaN(parsed.getTime())) return parsed;
  const match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?/);
  if (!match) return null;
  const [, year, month, day, hour, minute, second = "0"] = match;
  const date = new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second));
  return Number.isNaN(date.getTime()) ? null : date;
}

function findQueueRow(byArea, module) {
  const keys = [module.label, module.area, ...(module.aliases || [])].filter(Boolean);
  for (const key of keys) {
    const row = byArea.get(key);
    if (row) return row;
  }
  return null;
}

function buildCyclicNoteQueueView(row) {
  const cyclicNote = row?.cyclicNote || state.gardenData?.cyclicNote || {};
  const taskSlots = Array.isArray(cyclicNote.taskSlots) ? cyclicNote.taskSlots : [];
  const visibleTasks = taskSlots.slice(0, 3);
  const pendingCount = row?.pending ?? cyclicNote.pendingReceiveActions?.length ?? 0;
  const phaseText = cyclicNote.phaseText || (cyclicNote.active ? "活动进行中" : "活动未开启");
  const statusText = row?.status || cyclicNote.reasonText || phaseText;
  return {
    state: pendingCount > 0 ? "pending" : "idle",
    pending: valueOrDash(pendingCount),
    phase: phaseText,
    taskCount: String(visibleTasks.length),
    score: valueOrDash(cyclicNote.score),
    status: statusText,
    rule: row?.rule || cyclicNote.autoReceiveRule || "",
    tasks: visibleTasks.map((task, index) => ({
      slotIndex: task?.slotIndex ?? index + 1,
      taskId: task?.taskId,
      qualityText: task?.qualityText
        || (task?.quality ? `${task.quality}星` : `任务 ${valueOrDash(task?.taskId)}`),
      desc: task?.desc || "暂无任务描述",
      progressText: task?.progressText || formatPair(task?.current, task?.target) || "-",
      rewardText: task?.rewardText || "-",
      statusText: task?.statusText || task?.status || "-",
    })),
  };
}

function buildOrdinaryResidentSlotsView(orders = [], nowMs = Date.now()) {
  const orderByBoxId = new Map(
    (Array.isArray(orders) ? orders : [])
      .map((order) => [Number(order?.boxId), order])
      .filter(([boxId]) => Number.isInteger(boxId) && boxId >= 1 && boxId <= ORDINARY_RESIDENT_ORDER_SLOT_COUNT),
  );
  const slots = Array.from({ length: ORDINARY_RESIDENT_ORDER_SLOT_COUNT }, (_, index) => {
    const boxId = index + 1;
    const order = orderByBoxId.get(boxId);
    if (!order) {
      return { boxId, mode: "empty", state: "empty", remainingSeconds: "0", requirements: [] };
    }
    if (order.refillPending) {
      const refillAtMs = Date.parse(order.cdTime);
      const remainingSeconds = Number.isFinite(refillAtMs)
        ? Math.max(0, Math.ceil((refillAtMs - nowMs) / 1000))
        : Math.max(0, Math.ceil(Number(order.remainingMs || 0) / 1000));
      return {
        boxId,
        mode: "refill",
        state: "refill",
        statusText: remainingSeconds > 0 ? "等待补位" : "等待服务端补位",
        remainingSeconds: String(remainingSeconds),
        serviceWaiting: remainingSeconds <= 0,
        requirements: [],
      };
    }
    if (order.isVideo) {
      return { boxId, mode: "video", state: "video", remainingSeconds: "0", requirements: [] };
    }
    return {
      boxId,
      mode: "order",
      state: order.canFinish ? "ready" : "blocked",
      statusText: order.canFinish ? "可完成" : "未满足",
      remainingSeconds: "0",
      requirements: (Array.isArray(order.requirements) ? order.requirements : []).map((requirement) => ({
        itemId: requirement?.itemId,
        name: requirement?.name || requirement?.flowerName || `花朵${requirement?.itemId ?? ""}`,
        need: requirement?.need ?? "-",
      })),
    };
  });
  return { slots };
}

function getMainTaskStatus() {
  return state.gardenData?.mainTaskStatus
    || state.gardenData?.ordinaryResidentOrders?.mainTaskStatusAfter
    || state.gardenData?.mainTasks
    || null;
}

function formatOrdinaryResidentGateReason(reason) {
  if (reason === "level-up-main-task") return "等级提升主线未完成";
  if (reason === "resident-order-main-task") return "居民订单主线未完成";
  return "";
}

function formatMainTaskStatus(mainTaskStatus, row) {
  if (!mainTaskStatus?.exists) return row?.status || "暂无主线任务状态";
  if (mainTaskStatus.canReceive) return "可领取：当前主线进度已达标";
  if (mainTaskStatus.taskType === 3001 && mainTaskStatus.status === "in-progress") {
    return "当前主线任务是种植任务，自动化会等土地成熟/空地出现后继续推进；当前不可领取";
  }
  if (mainTaskStatus.status === "in-progress") return `进行中：还差 ${valueOrDash(mainTaskStatus.remainingValue)} 次`;
  return mainTaskStatus.statusText || row?.status || "-";
}

function formatPair(current, total) {
  if (current === null || current === undefined) return "";
  if (total === null || total === undefined) return String(current);
  return `${current}/${total}`;
}

function formatOrderCooldown(order) {
  if (order?.isVideo) return "视频订单";
  if (order?.dailyLimitReached === true) return "已达上限";
  if (order?.remainingText && order.remainingText !== "-") return order.remainingText;
  if (order?.canFinish) return "可完成";
  return order?.statusText || "";
}

function stripTaskIndex(desc) {
  return String(desc || "").replace(/^\d+\./, "");
}

function shortenRule(rule) {
  return String(rule || "").replace(/^仅当前主线/, "规则：仅主线");
}

function renderAccountLevelSummary() {
  const accountLevel = state.status?.accountLevel
    || state.gardenData?.summary?.accountLevel
    || state.gardenData?.accountLevel
    || null;
  upperDashboard.renderAccountLevel({
    server: formatAccountServerValue(accountLevel),
    level: valueOrDash(accountLevel?.level),
    experience: formatAccountLevelProgress(accountLevel || {}),
  });
}

function renderArtifactLinks() {
  const profile = currentProfile();
  upperDashboard.renderArtifacts({
    visible: Boolean(profile),
    statusPageHref: profile ? artifactUrl("garden-status.html") : null,
    statusJsonHref: profile ? artifactUrl("garden-status.json") : null,
    orderJsonHref: profile ? artifactUrl("order-status.json") : null,
  });
}

function renderTeamOrders() {
  const profile = currentProfile();
  const page = state.teamOrders || emptyTeamOrderPage();
  const items = Array.isArray(page.items)
    ? page.items.filter((item) => item?.profileId === state.selectedProfileId)
    : [];
  const groups = getRecentCompletedTeamOrderGroups(items);
  const visibleCount = groups.reduce((count, group) => count + group.items.length, 0);
  teamOrderArchive.render({
    loading: state.teamOrderLoading,
    error: state.teamOrderLoadError || "",
    profileId: profile?.id || null,
    dayCount: String(TEAM_ORDER_VISIBLE_DAY_COUNT),
    visibleCount: String(visibleCount),
    groups: groups.map((group) => ({
      dateLabel: group.dateLabel,
      count: String(group.items.length),
      items: group.items.map(buildTeamOrderArchiveItemView),
    })),
  });
}

function buildTeamOrderArchiveItemView(item) {
  const reward = item?.reward?.calculated || item?.reward || {};
  const displayedReward = reward.displayed || {};
  return {
    runId: item?.runId || null,
    finishedAt: item?.finishedAt || null,
    timeText: formatTime(item?.finishedAt),
    paidRenew: item?.paidRenew === true,
    renewalText: item?.paidRenew === true ? "元宝续开" : "普通轮",
    htmlName: item?.htmlName || null,
    submitted: valueOrDash(item?.submittedCount ?? 0),
    refreshed: valueOrDash(item?.refreshedCount ?? 0),
    skipped: valueOrDash(item?.skippedCount ?? 0),
    experience: formatWanNumber(reward.exp ?? displayedReward[2] ?? null),
    gold: formatWanNumber(reward.gold ?? displayedReward[11] ?? null),
  };
}

function formatTime(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "-";
  return date.toLocaleTimeString("zh-CN", { hour12: false });
}

function emptyTeamOrderPage() {
  return {
    items: [],
    page: 1,
    pageSize: TEAM_ORDER_FETCH_PAGE_SIZE,
    total: 0,
  };
}

function emptyTeamOrderSummary() {
  return {
    current: null,
    recent: null,
  };
}

function clearSelectedProfileView() {
  state.status = null;
  state.gardenData = null;
  state.orderData = null;
  state.logs = [];
  state.teamOrders = emptyTeamOrderPage();
  state.teamOrderLoading = true;
  state.teamOrderLoadError = null;
  state.statusLoadError = null;
}

function errorMessage(error) {
  return error?.message || String(error || "未知错误");
}

function chooseProfile() {
  state.selectedProfileId = chooseProfileId(state.profiles, state.selectedProfileId);
}

function chooseProfileId(profiles, selectedProfileId) {
  const current = profiles.find((profile) => profile.id === selectedProfileId);
  if (current) return selectedProfileId;
  return profiles.find((profile) => profile.hasCredentials)?.id
    || profiles[0]?.id
    || null;
}

function currentProfile() {
  return state.profiles.find((profile) => profile.id === state.selectedProfileId) || null;
}

function getProfileRun(profileId) {
  if (!profileId) return null;
  const activeByProfile = state.runtime?.activeByProfile || {};
  if (activeByProfile[profileId]) return activeByProfile[profileId];
  return (state.runtime?.activeTasks || []).find((task) => task.profileId === profileId) || null;
}

function currentProfileRun() {
  const profile = currentProfile();
  return profile ? getProfileRun(profile.id) : null;
}

function currentExperienceGuard() {
  return state.status?.experienceGuard
    || state.gardenData?.summary?.experienceGuard
    || state.gardenData?.experienceGuard
    || null;
}

function getProfileLastExit(profileId) {
  if (!profileId) return null;
  const lastTaskExits = state.runtime?.lastTaskExits || {};
  if (lastTaskExits[profileId]) return lastTaskExits[profileId];
  const lastExit = state.runtime?.lastExit || null;
  return lastExit?.profileId === profileId ? lastExit : null;
}

function getProfileAutomationStopped(profileId) {
  if (!profileId || profileId !== state.selectedProfileId) return null;
  return state.status?.risk?.automationStopped
    || state.gardenData?.summary?.automationStopped
    || null;
}

function getProfileRunBadge(profile) {
  const base = {
    pid: "-",
    mode: "-",
    startedAt: "-",
    hasMissingFields: false,
    missingCount: "0",
    error: "",
  };
  const run = getProfileRun(profile.id);
  if (run) {
    return {
      ...base,
      state: "running",
      label: "运行中",
      pid: String(run.pid || "-"),
      mode: modeText(run.mode),
      startedAt: run.startedAt ? formatCompactDateTime(run.startedAt) : "-",
    };
  }
  if (!profile.hasCredentials) {
    return {
      ...base,
      state: "missing",
      label: "凭据缺失",
      hasMissingFields: Boolean(profile.missingFields?.length),
      missingCount: String(profile.missingFields?.length || 0),
    };
  }
  if (!profile.serverIdx) {
    return { ...base, state: "unverified", label: "未验证区服" };
  }
  const lastExit = getProfileLastExit(profile.id);
  if (lastExit?.reason === "session-expired") {
    return { ...base, state: "expired", label: "会话失效" };
  }
  if (lastExit?.reason === "experience-guard") {
    return {
      ...base,
      state: "error",
      label: "经验保护异常",
      error: lastExit.message || "检测到未预期经验",
    };
  }
  if (lastExit && lastExit.reason && !["completed", "stopped"].includes(lastExit.reason)) {
    return {
      ...base,
      state: "error",
      label: "异常退出",
      error: lastExit.message || lastExit.reason,
    };
  }
  return { ...base, state: "stopped", label: "未运行" };
}

function sortProfiles(profiles) {
  return [...profiles].sort((a, b) => {
    if (a.hasCredentials !== b.hasCredentials) return a.hasCredentials ? -1 : 1;
    return (a.label || a.id).localeCompare(b.label || b.id, "zh-CN") || a.id.localeCompare(b.id);
  });
}

async function getLocalSessionToken(force = false) {
  if (localSessionToken && !force) return localSessionToken;
  const rsp = await fetch("/api/session", { cache: "no-store" });
  const data = await rsp.json();
  if (!rsp.ok || !data.token) throw new Error(data.message || "无法建立本地控制台会话");
  localSessionToken = data.token;
  return localSessionToken;
}

async function api(path, options = {}, attempt = 0) {
  const method = options.method || "GET";
  const init = { method, headers: {} };
  if (method !== "GET") {
    init.headers["x-xjskp-session-token"] = await getLocalSessionToken();
    init.headers["content-type"] = "application/json";
    init.body = JSON.stringify(options.body ?? {});
  }
  const rsp = await fetch(path, init);
  const text = await rsp.text();
  const data = text ? JSON.parse(text) : {};
  if (rsp.status === 403 && data.error === "LOCAL_SESSION_TOKEN_INVALID" && attempt === 0) {
    await getLocalSessionToken(true);
    return await api(path, options, 1);
  }
  if (!rsp.ok) {
    const err = new Error(data.message || data.error || `HTTP ${rsp.status}`);
    err.status = rsp.status;
    err.data = data;
    throw err;
  }
  return data;
}

async function guarded(fn, options = {}) {
  try {
    return await fn();
  } catch (err) {
    if (!options.silent) showToast(err.message || String(err));
    throw err;
  }
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function on(id, event, handler) {
  const node = $(id);
  if (node) node.addEventListener(event, handler);
}

function renderJsonBlock(value, emptyText) {
  if (value == null || (Array.isArray(value) && value.length === 0)) {
    return `<div class="empty-state">${escapeHtml(emptyText)}</div>`;
  }
  return `<pre class="json-block">${escapeHtml(JSON.stringify(value, null, 2))}</pre>`;
}

function artifactUrl(kind, name = "") {
  const profile = currentProfile();
  if (!profile) return "#";
  const suffix = kind === "logs"
    ? `/logs/${encodeURIComponent(name)}`
    : `/${kind}`;
  return `/artifacts/${encodeURIComponent(profile.id)}${suffix}`;
}

function clearImportForm() {
  for (const id of ["profileLabel", "credentialText", "manualPcUserId", "manualOpenId", "manualCtoken", "manualPcToken", "manualBabiToken"]) {
    $(id).value = "";
  }
}

function showToast(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => {
    toast.hidden = true;
  }, 3600);
}

function modeText(mode) {
  if (mode === "loop") return "循环";
  if (mode === "once") return "一轮";
  if (mode === "orders") return "只查订单";
  return mode || "待命";
}

function valueOrDash(value) {
  if (value === null || value === undefined || value === "") return "-";
  return String(value);
}

function formatWanNumber(value, emptyText = "-") {
  if (value === null || value === undefined || value === "") return emptyText;
  const text = String(value).trim().replaceAll(",", "");
  if (!/^-?\d+$/.test(text)) return String(value);
  const negative = text.startsWith("-");
  const digits = negative ? text.slice(1) : text;
  const groups = [];
  for (let end = digits.length; end > 0; end -= 4) {
    groups.unshift(digits.slice(Math.max(0, end - 4), end));
  }
  return `${negative ? "-" : ""}${groups.join(",")}`;
}

function formatAccountLevelProgress(accountLevel = {}, emptyText = "-") {
  const currentExp = accountLevel.currentExp;
  const requiredExp = accountLevel.requiredExp;
  if (currentExp === null && requiredExp === null) return emptyText;
  if (currentExp === undefined && requiredExp === undefined) {
    return accountLevel.progressText || emptyText;
  }
  const currentText = formatWanNumber(currentExp);
  const requiredText = formatWanNumber(requiredExp);
  const currentNumber = Number(currentExp);
  const requiredNumber = Number(requiredExp);
  const hasCurrent = currentExp !== null && currentExp !== undefined && currentExp !== "";
  const hasRequired = requiredExp !== null && requiredExp !== undefined && requiredExp !== "";
  const percentText = hasCurrent && hasRequired && Number.isFinite(currentNumber) && Number.isFinite(requiredNumber) && requiredNumber > 0
    ? `（${((currentNumber / requiredNumber) * 100).toFixed(1)}%）`
    : "";
  return `${currentText}/${requiredText}${percentText}`;
}

function formatAccountServerValue(accountLevel = {}) {
  if (accountLevel?.serverIdx !== null && accountLevel?.serverIdx !== undefined) {
    return valueOrDash(accountLevel.serverIdx);
  }
  const serverText = String(accountLevel?.serverText || "").trim();
  if (!serverText) return "-";
  return serverText.replace(/^区服\s*/, "") || "-";
}

function formatDateTime(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString("zh-CN", { hour12: false });
}

function formatCompactDateTime(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hour = String(date.getHours()).padStart(2, "0");
  const minute = String(date.getMinutes()).padStart(2, "0");
  return `${month}/${day} ${hour}:${minute}`;
}

function formatBytes(size) {
  const number = Number(size || 0);
  if (number < 1024) return `${number} B`;
  if (number < 1024 * 1024) return `${(number / 1024).toFixed(1)} KB`;
  return `${(number / 1024 / 1024).toFixed(1)} MB`;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
