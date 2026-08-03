import {
  beginProfileSettingsUpdate,
  getTeamOrderProtectionView,
  rollbackProfileSettingsUpdate,
} from "./profile-settings-state.js";
import {
  TEAM_ORDER_VISIBLE_DAY_COUNT,
  getRecentCompletedTeamOrderGroups,
  getRecentTeamOrderCutoffMs,
} from "./team-order-view.js";

const QUEUE_MODULE_GROUPS = {
  common: [
    { label: "水车水滴", aliases: ["水车水桶"], stats: renderWaterwheelStats },
    { label: "挑水工水滴" },
    { label: "普通居民订单", render: renderOrdinaryResidentQueueCard },
    { label: "丝绸建材", aliases: ["丝绸/建材"], stats: renderSatinMaterialStats },
    { label: "经验保护" },
    { label: "土地补种" },
    { label: "主线任务", render: renderMainTaskQueueCard },
  ],
  secondary: [
    { label: "宫廷订单" },
    { label: "顾客订单" },
    { label: "公会土地" },
    { label: "花架金币" },
    { label: "珍珠采集", render: renderPearlQueueCard },
    { label: "材料商城", render: renderMaterialShopQueueCard },
  ],
};

const QUEUE_TAB_KEYS = new Set(["common", "secondary", "team-orders"]);

const QUEUE_MODULES = [
  ...QUEUE_MODULE_GROUPS.common,
  ...QUEUE_MODULE_GROUPS.secondary,
];

const FLOWER_RACK_TARGET_OPTIONS = [
  { artId: null, label: "不自动上架", description: "只收取到期金币" },
  { artId: 305101, label: "藤韵花篮 (305101)", description: "棉花小熊 + 轮生冬青 + 粉红木槿花" },
  { artId: 301722, label: "丹青瓷瓶 (301722)", description: "轻紫大花葱 + 蓝叶苏铁 + 粉鹤芋" },
  { artId: 302003, label: "幽木流芳 (302003)", description: "星河映蕊 + 粉樱月见草 + 金白德鸢" },
  { artId: 302009, label: "幽木流芳 (302009)", description: "星河映蕊 + 蜜合月见草 + 金白德鸢" },
];

const MATERIAL_SHOP_REFRESH_MAX_COST_OPTIONS = [0, 1, 2, 4, 8, 12, 16];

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
};

const $ = (id) => document.getElementById(id);

const START_CONFIRM_POLL_ATTEMPTS = 8;
const START_CONFIRM_POLL_INTERVAL_MS = 500;
const ORDINARY_RESIDENT_ORDER_SLOT_COUNT = 6;
const TEAM_ORDER_FETCH_PAGE_SIZE = 50;
let refreshInFlight = null;
let refreshGeneration = 0;
let localSessionToken = null;

on("refreshButton", "click", () => guardedRefreshAll());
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
on("closeSystemButton", "click", () => guarded(closeSystem));
on("stopLegacyButton", "click", () => guarded(stopLegacy));
on("takeoverButton", "click", () => guarded(takeoverLegacy));

document.querySelectorAll("[data-queue-tab]").forEach((button) => {
  button.addEventListener("click", () => {
    const nextTab = QUEUE_TAB_KEYS.has(button.dataset.queueTab) ? button.dataset.queueTab : "common";
    if (state.queueTab === nextTab) return;
    state.queueTab = nextTab;
    renderQueue();
  });
});

document.addEventListener("change", (event) => {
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
    const materialShopRefreshWindowStart = event.target.value;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(materialShopRefreshWindowStart)) {
      showToast("材料商城刷新开始时间必须是 HH:MM。");
      renderQueue();
      return;
    }
    guarded(() => updateProfileSettings(
      { materialShopRefreshWindowStart },
      { successMessage: `材料商城刷新窗口已更新为 ${materialShopRefreshWindowStart}–24:00。` },
    ));
    return;
  }
  if (event.target?.id === "materialShopRefreshMaxCostSelect") {
    const materialShopRefreshMaxCostYuanbao = Number(event.target.value);
    if (!MATERIAL_SHOP_REFRESH_MAX_COST_OPTIONS.includes(materialShopRefreshMaxCostYuanbao)) {
      showToast("元宝刷新上限不合法。");
      renderQueue();
      return;
    }
    const previous = currentProfile()?.settings?.materialShopRefreshMaxCostYuanbao ?? 4;
    const maxSpendYuanbao = getMaterialShopRefreshMaxSpend(materialShopRefreshMaxCostYuanbao);
    if (
      materialShopRefreshMaxCostYuanbao > previous
      && !confirm(`提高元宝刷新上限？单次价格等于 ${materialShopRefreshMaxCostYuanbao} 元宝时也会执行；当前公式下最多累计消费 ${maxSpendYuanbao} 元宝。`)
    ) {
      renderQueue();
      return;
    }
    guarded(() => updateProfileSettings(
      { materialShopRefreshMaxCostYuanbao },
      { successMessage: `材料商城元宝刷新上限已更新为单次 ≤ ${materialShopRefreshMaxCostYuanbao}，包含所选值；最多累计 ${maxSpendYuanbao} 元宝。` },
    ));
    return;
  }
  if (event.target?.id === "teamOrderProtectionToggle") {
    const teamOrderTriggerProtectionEnabled = event.target.checked;
    if (
      !teamOrderTriggerProtectionEnabled
      && !confirm("关闭 49/99 组团触发保护？只有双倍金币剩余超过3分钟时才会跨过 49/99 并触发免费组团；否则仍强制保护。是否付费续开由右侧的元宝续次数保护独立控制。")
    ) {
      event.target.checked = true;
      return;
    }
    guarded(() => updateProfileSettings(
      { teamOrderTriggerProtectionEnabled },
      {
        successMessage: teamOrderTriggerProtectionEnabled
          ? "49/99 组团触发保护已开启，下一次提交决策生效。"
          : "49/99 组团触发保护已关闭；双倍金币超过3分钟门禁仍强制生效。",
      },
    ));
    return;
  }
  if (event.target?.id === "teamOrderPaidRenewProtectionToggle") {
    const teamOrderPaidRenewProtectionEnabled = event.target.checked;
    if (
      !teamOrderPaidRenewProtectionEnabled
      && !confirm("关闭元宝续次数保护？这是按自然触发持续生效的付费授权；当前每次最多消费 60 元宝续开 1 次。每天可能在第 50/100 单触发两次，若都有续开机会，当日最多可能消费 120 元宝。")
    ) {
      event.target.checked = true;
      return;
    }
    guarded(() => updateProfileSettings(
      { teamOrderPaidRenewProtectionEnabled },
      {
        successMessage: teamOrderPaidRenewProtectionEnabled
          ? "元宝续次数保护已开启，不会自动消费元宝续次数。"
          : "元宝续次数保护已关闭；下一次符合条件的自然触发将最多消费 60 元宝续开 1 次。",
      },
    ));
    return;
  }
  if (event.target?.id === "ordinaryAutoSubmitToggle") {
    guarded(() => updateProfileSettings({ autoSubmitOrdinaryResidentOrdersForLevelUp: event.target.checked }));
    return;
  }
  if (event.target?.id === "flowerRackTargetSelect") {
    const flowerRackTargetArtId = event.target.value ? Number(event.target.value) : null;
    guarded(() => updateProfileSettings(
      { flowerRackTargetArtId },
      { successMessage: "花架上架花艺已更新。" },
    ));
    return;
  }
  if (event.target?.id === "pearlHireItemReserveInput") {
    const reserveText = event.target.value.trim();
    const pearlHireItemReserveCount = Number(reserveText);
    if (!reserveText || !Number.isSafeInteger(pearlHireItemReserveCount) || pearlHireItemReserveCount < 0) {
      showToast("珍珠雇佣卡保留量必须是非负整数。");
      renderQueue();
      return;
    }
    guarded(() => updateProfileSettings(
      { pearlHireItemReserveCount },
      { successMessage: "珍珠雇佣卡保留量已更新。" },
    ));
  }
});

await guardedRefreshAll();
setInterval(() => guardedRefreshAll({ silent: true }), 5000);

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
  const runtime = await api("/api/runtime");
  const profilesData = await api("/api/profiles");
  const profiles = sortProfiles(profilesData.profiles || []);
  const selectedProfileId = chooseProfileId(profiles, state.selectedProfileId);
  const migration = await api("/api/migration/legacy-credentials");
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
  const snapshot = {
    runtime,
    profiles,
    selectedProfileId,
    migration,
    ...profileStatus,
  };
  if (!isCurrentRefreshGeneration(generation)) return false;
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
    await guardedRefreshAll({ silent: true }).catch(() => {});
    showToast(getActionErrorMessage(action, err, actionProfileId));
  } finally {
    clearPendingAction(action, actionProfileId);
  }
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
  const transaction = beginProfileSettingsUpdate(profile, nextSettings);
  renderQueue();
  renderTeamOrders();
  try {
    const data = await api(`/api/profiles/${encodeURIComponent(profileId)}/settings`, {
      method: "POST",
      body: transaction.requestSettings,
    });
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
    rollbackProfileSettingsUpdate(profile, transaction);
    if (state.selectedProfileId === profileId) {
      renderQueue();
      renderTeamOrders();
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

function renderAll() {
  renderRuntime();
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
  $("servicePort").textContent = runtime.port || runtime.server?.port || "-";
  $("servicePid").textContent = runtime.server?.pid || "-";
  $("refreshTime").textContent = new Date().toLocaleTimeString("zh-CN", { hour12: false });
  $("lockState").textContent = runtime.server?.lock ? "运行锁 正常" : "运行锁 -";
}

function renderLegacyBanner() {
  const legacy = state.runtime?.legacyProcesses || [];
  $("legacyBanner").hidden = legacy.length === 0;
  $("legacyList").innerHTML = legacy.map((item) => `
    <div>
      <span>PID ${escapeHtml(item.pid)}</span>
      <span>${escapeHtml(item.name || "进程")}</span>
      <code>${escapeHtml(item.commandLine || "-")}</code>
    </div>
  `).join("");
}

function renderProfiles() {
  $("profileCount").textContent = `${state.profiles.length} 个账号`;
  if (!state.profiles.length) {
    $("profiles").innerHTML = `<div class="empty-state">暂无绿色包账号。可迁移旧凭据，或粘贴 cURL / HAR / 请求头导入。</div>`;
    return;
  }
  $("profiles").innerHTML = state.profiles.map((profile) => {
    const selected = profile.id === state.selectedProfileId;
    const run = getProfileRun(profile.id);
    const runBadge = getProfileRunBadge(profile);
    const missing = profile.missingFields?.length ? `缺 ${profile.missingFields?.length || 0} 项` : "凭据完整";
    const missingTitle = profile.missingFields?.length ? `缺少 ${profile.missingFields.join(", ")}` : "凭据完整";
    const validation = profile.lastValidatedAt ? `验 ${formatCompactDateTime(profile.lastValidatedAt)}` : "未验证";
    return `
      <div class="profile-card ${selected ? "active" : ""} ${run ? "running" : ""} ${escapeHtml(runBadge.className)}" data-profile-id="${escapeHtml(profile.id)}" title="${escapeHtml(missingTitle)}">
        <button type="button" class="profile-main" data-profile-id="${escapeHtml(profile.id)}">
          <span class="profile-title">${escapeHtml(profile.label || profile.id)}</span>
          <span class="profile-id">${escapeHtml(profile.id)}</span>
          <span class="profile-meta ${profile.hasCredentials ? "ok" : "warn"}">${escapeHtml(missing)}</span>
          <span class="profile-meta">${escapeHtml(validation)}</span>
        </button>
        <div class="profile-run-badge ${escapeHtml(runBadge.className)}">
          <strong>${escapeHtml(runBadge.label)}</strong>
          <span>${escapeHtml(runBadge.detail)}</span>
        </div>
      </div>
    `;
  }).join("");
  for (const card of document.querySelectorAll(".profile-card")) {
    card.addEventListener("click", () => {
      const profileId = card.dataset.profileId;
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
    });
  }
}

function renderWizard() {
  const profile = currentProfile();
  const hasReadyProfile = state.profiles.some((item) => item.hasCredentials);
  const migration = state.migration || {};
  const legacyCanMigrate = migration.exists && migration.complete && !hasReadyProfile;
  const actionPending = Boolean(state.pendingAction);
  let mode = "missing";
  let title = "需要导入账号凭据";
  let text = "粘贴 cURL / HAR / 请求头，或手动补齐 CTOKEN、PC_USER_ID、PC_TOKEN、BABI_TOKEN、OPEN_ID。";
  let badge = "缺凭据";
  let missing = profile?.missingFields || migration.missingFields || [];

  if (state.validationError) {
    mode = "invalid";
    title = "账号验证失败";
    text = state.validationError;
    badge = "需重导";
  } else if (profile?.hasCredentials) {
    mode = "ready";
    title = "账号可用";
    text = profile.lastValidatedAt
      ? `凭据完整，已验证 ${formatCompactDateTime(profile.lastValidatedAt)}。建议先查订单，再启动循环。`
      : "凭据完整。建议先点击“验证账号”执行一次只读订单查询。";
    badge = "可运行";
    missing = [];
  } else if (legacyCanMigrate) {
    mode = "legacy-found";
    title = "发现旧账号凭据";
    text = `已在旧 work/game-secrets.json 中发现完整凭据，可迁移为绿色包账号：${migration.profileId || "旧账号"}。`;
    badge = "可迁移";
    missing = [];
  } else if (profile && !profile.hasCredentials) {
    title = "当前账号缺少字段";
    text = "账号档案存在，但凭据不完整。可重新导入，或先迁移旧凭据。";
    missing = profile.missingFields || [];
  } else if (migration.exists && !migration.complete) {
    title = "旧凭据不完整";
    text = "检测到旧 game-secrets.json，但字段不完整，请重新粘贴请求凭据。";
    missing = migration.missingFields || [];
  }

  $("wizardPanel").dataset.state = mode;
  $("wizardBadge").textContent = badge;
  $("wizardBadge").className = `status-badge ${mode}`;
  $("wizardTitle").textContent = title;
  $("wizardText").textContent = text;
  $("wizardMissing").hidden = missing.length === 0;
  $("wizardMissing").innerHTML = missing.length
    ? `<strong>缺少字段</strong><span>${missing.map(escapeHtml).join("</span><span>")}</span>`
    : "";
  $("migrateLegacyButton").disabled = !legacyCanMigrate;
  $("validateProfileButton").disabled = actionPending || !profile?.hasCredentials || Boolean(currentProfileRun());
  $("openImportButton").classList.toggle("primary", !profile?.hasCredentials && !legacyCanMigrate);
}

function renderTask() {
  const profile = currentProfile();
  const currentRun = currentProfileRun();
  const canOperate = Boolean(profile?.hasCredentials);
  const actionPending = Boolean(state.pendingAction);
  const canRunNow = canOperate && !currentRun && Boolean(profile?.serverIdx);
  const canRunOnceNow = canOperate && !currentRun && Boolean(profile?.serverIdx);
  const canRunOrdersNow = canOperate && !currentRun && Boolean(profile?.serverIdx);

  $("selectedProfileLabel").textContent = profile
    ? `${profile.label || profile.id} (${profile.id})`
    : "未选择账号";
  $("taskMode").textContent = currentRun ? modeText(currentRun.mode) : "待命";
  $("taskPid").textContent = currentRun?.pid || "-";
  $("taskStartedAt").textContent = currentRun?.startedAt ? formatDateTime(currentRun.startedAt) : "-";
  $("nextRunText").textContent = state.status?.resources?.doubleGoldRemainingText
    || state.gardenData?.summary?.doubleGoldRemainingText
    || "-";

  $("startButton").disabled = actionPending || !canRunNow;
  $("onceButton").disabled = actionPending || !canRunOnceNow;
  $("ordersButton").disabled = actionPending || !canRunOrdersNow;
  $("stopButton").disabled = actionPending || !currentRun;
  $("resetCredentialsButton").disabled = !profile;
}

function renderSummary() {
  const summary = state.status;
  const staleStatus = getCurrentStatusStaleInfo();
  $("statusAge").textContent = staleStatus
    ? "最近状态早于本次启动/退出，查看日志"
    : summary?.updatedAt ? `已刷新 ${formatDateTime(summary.updatedAt)}` : "暂无状态";
  $("landTotal").textContent = valueOrDash(summary?.land?.total);
  $("landEmpty").textContent = valueOrDash(summary?.land?.empty);
  $("landGrowing").textContent = valueOrDash(summary?.land?.growing);
  $("landMature").textContent = valueOrDash(summary?.land?.mature);
  $("nextMatureText").textContent = summary?.land?.nextMatureText || "-";
  $("waterDropText").textContent = summary?.resources?.waterDropText || "-";
  $("waterNextText").textContent = summary?.resources?.waterDropNextRestoreText || "-";
  $("waterNeedText").textContent = state.gardenData?.summary?.waterDropNeedText || "";

  const resources = [
    ["金币", formatWanNumber(summary?.resources?.goldText)],
    ["珍珠", formatWanNumber(summary?.resources?.pearlText)],
    ["花坊币", formatWanNumber(summary?.resources?.flowerShopCoinText)],
    ["丝绸", formatWanNumber(summary?.resources?.satinSilkText)],
    ["建材", formatWanNumber(summary?.resources?.buildingMaterialText)],
    ["元宝", formatWanNumber(summary?.resources?.yuanbaoText)],
    ["雇佣卡", formatWanNumber(summary?.resources?.hireItemCountText)],
  ];
  $("resourceGrid").innerHTML = resources.map(([label, value]) => metric(label, value)).join("");

  const risk = [
    ["错误数", summary?.risk?.cycleErrorCount ?? 0, Number(summary?.risk?.cycleErrorCount || 0) > 0 ? "danger" : "ok"],
    ["状态", staleStatus ? "状态过期" : summary?.updatedAt ? "已刷新" : "暂无状态", staleStatus ? "warn" : summary?.updatedAt ? "ok" : "warn"],
    ["0.5%经验保护门槛", currentExperienceGuard()?.blocked ? "有经验动作暂停，无经验动作继续" : currentExperienceGuard()?.known ? "正常" : "待刷新", currentExperienceGuard()?.blocked ? "danger" : currentExperienceGuard()?.known ? "ok" : "warn"],
    ["登录态", getLoginStopInfo() ? "已失效" : (summary?.risk?.loginStateText || "待验证"), getLoginStopInfo() ? "danger" : summary?.risk?.loginState === "normal" ? "ok" : "warn"],
    ["凭据", currentProfile()?.hasCredentials ? "完整" : "不完整", currentProfile()?.hasCredentials ? "ok" : "danger"],
  ];
  $("riskGrid").innerHTML = risk.map(([label, value, cls]) => metric(label, value, cls)).join("");
}

function renderQueue() {
  const rows = state.status?.queue || [];
  renderAutomationStopBanner();
  const activeTab = QUEUE_TAB_KEYS.has(state.queueTab) ? state.queueTab : "common";
  const teamOrdersActive = activeTab === "team-orders";
  updateQueueTabs(activeTab);
  $("cycleLine").textContent = `周期 ${valueOrDash(state.status?.cycle)} / 步骤 ${state.status?.step || "-"}`;
  $("queueMatrix").hidden = teamOrdersActive;
  $("teamOrderPanel").hidden = !teamOrdersActive;
  if (teamOrdersActive) {
    renderTeamOrders();
    return;
  }
  $("queueMatrix").className = `queue-matrix queue-matrix-${activeTab}`;
  if (!state.status?.ok) {
    $("queueMatrix").innerHTML = `
      <div class="queue-empty">
        暂无自动化监控数据。可先执行“只查订单”或等待当前循环写入状态。
      </div>
    `;
    return;
  }
  const byArea = new Map(rows.map((row) => [row.area, row]));
  const modules = getQueueModulesForTab(activeTab, byArea);
  $("queueMatrix").innerHTML = modules.map((module, index) => {
    const row = findQueueRow(byArea, module);
    const layoutClass = `queue-layout-${activeTab}-${index + 1}`;
    if (isFlowerRackModule(module, row)) return renderFlowerRackQueueCard(row, layoutClass);
    if (typeof module.render === "function") return module.render(row, layoutClass);
    const name = module.label;
    const stateClass = row?.state === "pending" ? "pending" : "idle";
    const ruleText = row?.rule ? `<em>${escapeHtml(row.rule)}</em>` : "";
    const statsText = typeof module.stats === "function" ? module.stats(row) : "";
    return `
      <div class="queue-card ${stateClass} ${layoutClass}">
        <strong>${escapeHtml(name)}</strong>
        <span>${row ? `${row.pending} 项待处理` : "暂无数据"}</span>
        ${statsText}
        <small>${escapeHtml(row?.status || "-")}</small>
        ${ruleText}
      </div>
    `;
  }).join("");
}

function updateQueueTabs(activeTab) {
  document.querySelectorAll("[data-queue-tab]").forEach((button) => {
    const isActive = button.dataset.queueTab === activeTab;
    button.classList.toggle("active", isActive);
    button.setAttribute("aria-selected", isActive ? "true" : "false");
  });
}

function getQueueModulesForTab(activeTab, byArea) {
  const modules = QUEUE_MODULE_GROUPS[activeTab] || QUEUE_MODULE_GROUPS.common;
  if (activeTab !== "secondary" || !shouldShowCyclicNoteQueueCard(byArea)) {
    return modules;
  }
  return [
    ...modules,
    { area: "花笺集芳", render: renderCyclicNoteQueueCard },
  ];
}

function shouldShowCyclicNoteQueueCard(byArea) {
  const cyclicNote = state.gardenData?.cyclicNote;
  return cyclicNote?.active === true || byArea.has("花笺集芳");
}

function renderAutomationStopBanner() {
  const banner = $("automationStopBanner");
  if (!banner) return;
  const stopInfo = getExperienceGuardStopInfo() || getLoginStopInfo();
  banner.hidden = !stopInfo;
  banner.classList.toggle("visible", Boolean(stopInfo));
  if (!stopInfo) {
    banner.innerHTML = "";
    return;
  }
  banner.innerHTML = `
    <strong>${escapeHtml(stopInfo.title || "已自动停止")}</strong>
    <span>${escapeHtml(stopInfo.message || "自动化任务已停止。")}</span>
  `;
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

function isFlowerRackModule(module, row) {
  return module?.label === "花架金币" || row?.area === "花架金币";
}

function renderCyclicNoteQueueCard(row, layoutClass = "") {
  const cyclicNote = row?.cyclicNote || state.gardenData?.cyclicNote || {};
  const taskSlots = Array.isArray(cyclicNote.taskSlots) ? cyclicNote.taskSlots : [];
  const visibleTasks = taskSlots.slice(0, 3);
  const pendingCount = row?.pending ?? cyclicNote.pendingReceiveActions?.length ?? 0;
  const stateClass = pendingCount > 0 ? "pending" : "idle";
  const phaseText = cyclicNote.phaseText || (cyclicNote.active ? "活动进行中" : "活动未开启");
  const statusText = row?.status || cyclicNote.reasonText || phaseText;
  const taskLines = visibleTasks.length
    ? visibleTasks.map((task) => renderCyclicNoteTaskLine(task)).join("")
    : `<div class="cyclic-note-task-line"><span>暂无当前任务</span></div>`;

  return `
    <div class="queue-card ${stateClass} ${layoutClass}">
      <strong>花笺集芳</strong>
      <span>${pendingCount} 项可领取</span>
      ${renderQueueStats([
        ["阶段", phaseText],
        ["当前任务", visibleTasks.length],
        ["集芳笺", cyclicNote.score],
      ])}
      <small>${escapeHtml(statusText)}</small>
      <div class="cyclic-note-task-list">
        ${taskLines}
      </div>
      ${renderQueueNote(row?.rule || cyclicNote.autoReceiveRule)}
    </div>
  `;
}

function renderCyclicNoteTaskLine(task) {
  const qualityText = task.qualityText || (task.quality ? `${task.quality}星` : `任务 ${valueOrDash(task.taskId)}`);
  const desc = task.desc || "暂无任务描述";
  const progressText = task.progressText || formatPair(task.current, task.target) || "-";
  const rewardText = task.rewardText || "-";
  const statusText = task.statusText || task.status || "-";
  return `
    <div class="cyclic-note-task-line">
      <strong>${escapeHtml(qualityText)}</strong>
      <span>${escapeHtml(desc)}</span>
      <em>${escapeHtml(progressText)}</em>
      <small>${escapeHtml(`${rewardText} / ${statusText}`)}</small>
    </div>
  `;
}

function renderFlowerRackQueueCard(row, layoutClass = "") {
  const profile = currentProfile();
  const selectedArtId = profile?.settings?.flowerRackTargetArtId ?? null;
  const selectedOption = FLOWER_RACK_TARGET_OPTIONS.find((option) => (
    option.artId === selectedArtId
  )) || FLOWER_RACK_TARGET_OPTIONS[0];
  const selectOptions = FLOWER_RACK_TARGET_OPTIONS.map((option) => {
    const value = option.artId == null ? "" : String(option.artId);
    const selected = option.artId === selectedOption.artId ? "selected" : "";
    return `<option value="${escapeHtml(value)}" ${selected}>${escapeHtml(option.label)}</option>`;
  }).join("");
  const stateClass = row?.state === "pending" ? "pending" : "idle";

  return `
    <div class="queue-card ${stateClass} ${layoutClass}">
      <strong>花架金币</strong>
      <label class="queue-switch" for="flowerRackTargetSelect">
        <span>上架花艺</span>
        <select id="flowerRackTargetSelect" ${profile ? "" : "disabled"}>${selectOptions}</select>
        <b>${escapeHtml(selectedOption.description)}</b>
      </label>
      ${renderQueueStats([
        ["待处理", row ? row.pending : 0],
        ["当前选择", selectedOption.label],
      ])}
      <small>${escapeHtml(row?.status || "-")}</small>
      ${renderQueueNote(row?.rule || selectedOption.description)}
    </div>
  `;
}

function renderOrdinaryResidentOrderSlots(orders = []) {
  const orderByBoxId = new Map(
    (Array.isArray(orders) ? orders : [])
      .map((order) => [Number(order?.boxId), order])
      .filter(([boxId]) => Number.isInteger(boxId) && boxId >= 1 && boxId <= ORDINARY_RESIDENT_ORDER_SLOT_COUNT),
  );
  const slots = Array.from({ length: ORDINARY_RESIDENT_ORDER_SLOT_COUNT }, (_, index) => {
    const boxId = index + 1;
    const order = orderByBoxId.get(boxId);
    if (!order) {
      return `<div class="ordinary-resident-order-slot empty" aria-label="普通居民订单槽位 ${boxId}">空槽位</div>`;
    }
    if (order.refillPending) {
      const refillAtMs = Date.parse(order.cdTime);
      const remainingSeconds = Number.isFinite(refillAtMs)
        ? Math.max(0, Math.ceil((refillAtMs - Date.now()) / 1000))
        : Math.max(0, Math.ceil(Number(order.remainingMs || 0) / 1000));
      const refillText = remainingSeconds > 0
        ? `等待补位 ${remainingSeconds}秒`
        : "等待服务端补位";
      return `<div class="ordinary-resident-order-slot refill" aria-label="普通居民订单槽位 ${boxId}">${refillText}</div>`;
    }
    if (order.isVideo) {
      return `<div class="ordinary-resident-order-slot video" aria-label="普通居民订单槽位 ${boxId}">视频订单</div>`;
    }
    const flowers = (Array.isArray(order.requirements) ? order.requirements : [])
      .map((requirement) => {
        const name = escapeHtml(requirement.name || requirement.flowerName || `花朵${requirement.itemId ?? ""}`);
        const need = escapeHtml(requirement.need ?? "-");
        return `<span>${name}*${need}</span>`;
      })
      .join("");
    const stateClass = order.canFinish ? "ready" : "blocked";
    return `
      <div class="ordinary-resident-order-slot ${stateClass}" aria-label="普通居民订单槽位 ${boxId}">
        ${flowers || "<span>等待刷新</span>"}
      </div>
    `;
  });
  return `<div class="ordinary-resident-order-slots">${slots.join("")}</div>`;
}

function renderOrdinaryResidentQueueCard(row, layoutClass = "") {
  const ordinaryResidentOrders = state.gardenData?.ordinaryResidentOrders || {};
  const profile = currentProfile();
  const profileAutoSubmitEnabled = profile?.settings?.autoSubmitOrdinaryResidentOrdersForLevelUp === true;
  const autoSubmitEnabled = ordinaryResidentOrders.levelUpAutoSubmitEnabled ?? profileAutoSubmitEnabled;
  const mainTaskStatusAfter = ordinaryResidentOrders.mainTaskStatusAfter || getMainTaskStatus();
  const pendingAutoSubmitActions = ordinaryResidentOrders.pendingAutoSubmitActions || [];
  const total = ordinaryResidentOrders.total ?? state.status?.orders?.ordinaryTotalCount;
  const readyCount = ordinaryResidentOrders.readyCount ?? state.status?.orders?.ordinaryReadyCount;
  const completedCount = ordinaryResidentOrders.completedCount ?? state.status?.orders?.ordinaryCompletedCount;
  const autoSubmitCount = pendingAutoSubmitActions.length || Number(row?.pending || 0);
  const gateReason = mainTaskStatusAfter?.ordinaryResidentOrderGateReason || row?.gateReason || "";
  const hasReadyOrders = Number(readyCount || 0) > 0;
  const isBlocked = !autoSubmitEnabled || (hasReadyOrders && autoSubmitCount === 0);

  return `
    <div class="queue-card ${autoSubmitCount > 0 ? "pending" : isBlocked ? "blocked" : "idle"} ${layoutClass}">
      <strong>普通居民订单</strong>
      <label class="queue-switch" for="ordinaryAutoSubmitToggle">
        <input id="ordinaryAutoSubmitToggle" type="checkbox" ${autoSubmitEnabled ? "checked" : ""} ${profile ? "" : "disabled"}>
        <span>等级提升自动提交普通居民订单</span>
        <b>${autoSubmitEnabled ? "开启" : "关闭"}</b>
      </label>
      ${renderQueueStats([
        ["今日完成", valueOrDash(completedCount)],
        ["可完成", formatPair(readyCount, total)],
        ["放行原因", formatOrdinaryResidentGateReason(gateReason)],
      ])}
      ${renderOrdinaryResidentOrderSlots(ordinaryResidentOrders.orders)}
    </div>
  `;
}

function renderMainTaskQueueCard(row, layoutClass = "") {
  const mainTaskStatus = getMainTaskStatus();
  const taskId = mainTaskStatus?.taskId;
  const taskType = mainTaskStatus?.taskType;
  const desc = stripTaskIndex(mainTaskStatus?.desc || "");
  const progressText = mainTaskStatus?.progressText;
  const canReceive = Boolean(mainTaskStatus?.canReceive);
  const statusText = formatMainTaskStatus(mainTaskStatus, row);
  const ruleText = row?.rule
    ? `<em>${escapeHtml(shortenRule(row?.rule))}</em>`
    : "";

  return `
    <div class="queue-card ${canReceive ? "pending" : "idle"} ${layoutClass}">
      <strong>主线任务</strong>
      ${renderQueueStats([
        ["任务", taskId],
        ["类型", taskType ? `type=${taskType}` : ""],
        ["进度", progressText],
        ["剩余", formatRemaining(mainTaskStatus?.remainingValue)],
      ])}
      <small>${escapeHtml(statusText)}</small>
      ${renderQueueNote(`任务详情：${taskId ? `任务 ${taskId}` : "暂无任务"}；${desc || "配置中没有任务说明"}；${canReceive ? "可领取" : "进行中/未达标"}`)}
      ${ruleText}
    </div>
  `;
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

function renderQueueNote(text) {
  if (!text) return "";
  return `<p class="queue-note">${escapeHtml(text)}</p>`;
}

function renderWaterwheelStats() {
  const resources = state.status?.resources || {};
  const summary = state.gardenData?.summary || {};
  const waterwheel = state.gardenData?.waterwheel || {};
  const waterwheelRemainingBucketCount = summary.waterwheelRemainingBucketCount ?? waterwheel.remainingBucketCount;
  const waterwheelMaxBucketCount = summary.waterwheelMaxBucketCount ?? waterwheel.maxBucketCount;
  const waterwheelNextBucketNo = summary.waterwheelNextBucketNo ?? waterwheel.nextBucketNo;
  const waterwheelNextBucketIsVideo = summary.waterwheelNextBucketIsVideo ?? waterwheel.nextBucketIsVideo;
  return renderQueueStats([
    ["水滴", resources.waterDropText || summary.waterDropText || waterwheel.waterDropText],
    ["下一滴", resources.waterDropNextRestoreText || summary.waterDropNextRestoreText],
    ["水桶", formatPair(waterwheelRemainingBucketCount, waterwheelMaxBucketCount)],
    ["下一桶", formatBucket(waterwheelNextBucketNo, waterwheelNextBucketIsVideo)],
  ]);
}

function renderSatinMaterialStats() {
  const resources = state.status?.resources || {};
  const specialOrders = state.gardenData?.specialOrders || {};
  const satin = specialOrders?.satin || {};
  const decorate = specialOrders?.decorate || {};
  return renderQueueStats([
    ["丝绸", formatWanNumber(resources.satinSilkText || state.gardenData?.summary?.satinSilkText)],
    ["建材", formatWanNumber(resources.buildingMaterialText || state.gardenData?.summary?.buildingMaterialText)],
    ["丝绸完成", formatOrderCompletion(satin)],
    ["建材完成", formatOrderCompletion(decorate)],
    ["丝绸冷却", formatOrderCooldown(satin)],
    ["建材冷却", formatOrderCooldown(decorate)],
  ]);
}

function renderQueueStats(items) {
  const visible = items.filter(([, value]) => value !== null && value !== undefined && value !== "");
  if (!visible.length) return "";
  return `
    <div class="queue-stats">
      ${visible.map(([label, value]) => `
        <span class="queue-stat">
          <span>${escapeHtml(label)}</span>
          <strong>${escapeHtml(valueOrDash(value))}</strong>
        </span>
      `).join("")}
    </div>
  `;
}

function formatPair(current, total) {
  if (current === null || current === undefined) return "";
  if (total === null || total === undefined) return String(current);
  return `${current}/${total}`;
}

function formatBucket(bucketNo, isVideo) {
  if (bucketNo === null || bucketNo === undefined || bucketNo === "") return "";
  return `${bucketNo}${isVideo ? " 视频" : ""}`;
}

function formatOrderCompletion(order) {
  const completed = order?.completedCount ?? order?.homePopupCompletedCount ?? order?.businessStatsCompletedCount;
  const limit = order?.dailyLimit;
  if (completed === null || completed === undefined) {
    return limit === null || limit === undefined ? "" : `-/${limit}`;
  }
  return limit === null || limit === undefined ? String(completed) : `${completed}/${limit}`;
}

function formatOrderCooldown(order) {
  if (order?.isVideo) return "视频订单";
  if (order?.dailyLimitReached === true) return "已达上限";
  if (order?.remainingText && order.remainingText !== "-") return order.remainingText;
  if (order?.canFinish) return "可完成";
  return order?.statusText || "";
}

function formatRemaining(value) {
  if (value === null || value === undefined || value === "") return "";
  return `还差${value}次`;
}

function stripTaskIndex(desc) {
  return String(desc || "").replace(/^\d+\./, "");
}

function shortenRule(rule) {
  return String(rule || "").replace(/^仅当前主线/, "规则：仅主线");
}

function renderAccountLevelSummary() {
  const el = $("accountLevelSummary");
  if (!el) return;
  const accountLevel = state.status?.accountLevel
    || state.gardenData?.summary?.accountLevel
    || state.gardenData?.accountLevel
    || null;
  const experienceGuard = currentExperienceGuard();
  const guardClass = experienceGuard?.blocked ? "experience-guard blocked" : "experience-guard";
  const guardText = experienceGuard?.reasonText
    || (experienceGuard?.known ? "0.5%经验保护门槛：正常" : "0.5%经验保护门槛：待刷新");
  if (!accountLevel || accountLevel.level == null) {
    el.innerHTML = `<span>区服 -</span><span>等级 -</span><span>经验 -</span><span class="${guardClass}">${escapeHtml(guardText)}</span>`;
    return;
  }
  const serverText = accountLevel.serverText || (accountLevel.serverIdx ? `区服 ${accountLevel.serverIdx}` : "区服 -");
  const levelText = `等级 ${valueOrDash(accountLevel.level)}`;
  const experienceText = `经验 ${formatAccountLevelProgress(accountLevel)}`;
  el.innerHTML = `
    <span>${escapeHtml(serverText)}</span>
    <span>${escapeHtml(levelText)}</span>
    <span>${escapeHtml(experienceText)}</span>
    <span class="${guardClass}">${escapeHtml(guardText)}</span>
  `;
}

function renderArtifactLinks() {
  const profile = currentProfile();
  if (!profile) {
    $("artifactLinks").innerHTML = "";
    return;
  }
  $("artifactLinks").innerHTML = `
    <a href="${artifactUrl("garden-status.html")}" target="_blank" rel="noreferrer">状态页</a>
    <a href="${artifactUrl("garden-status.json")}" target="_blank" rel="noreferrer">状态 JSON</a>
    <a href="${artifactUrl("order-status.json")}" target="_blank" rel="noreferrer">订单 JSON</a>
  `;
}

function renderTeamOrders() {
  const profile = currentProfile();
  const protection = getTeamOrderProtectionView(
    profile?.settings,
    state.orderData?.residentBoard,
  );
  const paidRenewProtectionEnabled =
    profile?.settings?.teamOrderPaidRenewProtectionEnabled !== false;
  const paidRenewProtectionDescription = paidRenewProtectionEnabled
    ? "已保护，不会自动消费元宝续次数。"
    : "保护已关闭；当前每个自然触发的组团最多消费 60 元宝续开 1 次，并自动继续组团。";
  $("teamOrderProtectionControl").innerHTML = profile
    ? `
      <label class="queue-switch team-order-protection-switch" for="teamOrderProtectionToggle">
        <input
          id="teamOrderProtectionToggle"
          type="checkbox"
          ${protection.enabled ? "checked" : ""}
        />
        <span>
          <strong>49/99 组团触发保护</strong>
          <small>${escapeHtml(protection.description)}</small>
        </span>
      </label>
      <label
        class="queue-switch team-order-protection-switch team-order-paid-renew-switch ${paidRenewProtectionEnabled ? "protected" : "unprotected"}"
        for="teamOrderPaidRenewProtectionToggle"
      >
        <input
          id="teamOrderPaidRenewProtectionToggle"
          type="checkbox"
          ${paidRenewProtectionEnabled ? "checked" : ""}
        />
        <span>
          <strong>元宝续次数保护</strong>
          <small>${escapeHtml(paidRenewProtectionDescription)}</small>
        </span>
      </label>
    `
    : `<span class="muted">选择账号后可查看和修改组团触发保护与元宝续次数保护。</span>`;
  const page = state.teamOrders || emptyTeamOrderPage();
  const items = Array.isArray(page.items)
    ? page.items.filter((item) => item?.profileId === state.selectedProfileId)
    : [];
  const groups = getRecentCompletedTeamOrderGroups(items);
  const visibleCount = groups.reduce((count, group) => count + group.items.length, 0);
  if (state.teamOrderLoading) {
    $("teamOrderArchiveList").innerHTML = `<div class="empty-state">正在加载当前账号归档…</div>`;
  } else if (state.teamOrderLoadError) {
    $("teamOrderArchiveList").innerHTML = `
      <div class="empty-state">组团归档加载失败：${escapeHtml(state.teamOrderLoadError)}</div>
    `;
  } else {
    $("teamOrderArchiveList").innerHTML = groups.length
      ? groups.map((group) => renderTeamOrderDayGroup(profile, group)).join("")
      : `<div class="empty-state">最近 ${TEAM_ORDER_VISIBLE_DAY_COUNT} 天暂无已完成的组团订单。</div>`;
  }

  $("teamOrderPageText").textContent = `最近 ${TEAM_ORDER_VISIBLE_DAY_COUNT} 天 · ${visibleCount} 条`;
}

function renderTeamOrderDayGroup(profile, group) {
  return `
    <section class="team-order-day-group">
      <header>
        <strong>${escapeHtml(group.dateLabel)}</strong>
        <span>${group.items.length} 条</span>
      </header>
      <div class="team-order-day-grid">
        ${group.items.map((item) => renderTeamOrderArchiveItem(profile, item)).join("")}
      </div>
    </section>
  `;
}

function renderTeamOrderArchiveItem(profile, item) {
  const reward = item.reward?.calculated || item.reward || {};
  const displayedReward = reward.displayed || {};
  const rewardExp = reward.exp ?? displayedReward[2] ?? null;
  const rewardGold = reward.gold ?? displayedReward[11] ?? null;
  return `
    <article class="team-order-archive-item" data-team-order-id="${escapeHtml(item.runId || "")}">
      <div class="team-order-card-heading">
        <div class="team-order-card-heading-main">
          <time datetime="${escapeHtml(item.finishedAt)}">${escapeHtml(formatTime(item.finishedAt))}</time>
          <span class="team-order-renew-badge ${item.paidRenew === true ? "paid" : "ordinary"}">
            ${item.paidRenew === true ? "元宝续开" : "普通轮"}
          </span>
        </div>
        ${renderTeamOrderDetailLink(profile, item)}
      </div>
      <div class="team-order-card-metrics">
        <div class="team-order-card-metric-row actions">
          ${renderTeamOrderCardMetric("提交", item.submittedCount ?? 0)}
          ${renderTeamOrderCardMetric("刷新", item.refreshedCount ?? 0)}
          ${renderTeamOrderCardMetric("跳过", item.skippedCount ?? 0)}
        </div>
        <div class="team-order-card-metric-row rewards">
          ${renderTeamOrderCardMetric("经验", formatWanNumber(rewardExp))}
          ${renderTeamOrderCardMetric("金币", formatWanNumber(rewardGold))}
        </div>
      </div>
    </article>
  `;
}

function renderTeamOrderCardMetric(label, value) {
  return `
    <span>
      <small>${escapeHtml(label)}</small>
      <b>${escapeHtml(valueOrDash(value))}</b>
    </span>
  `;
}

function renderTeamOrderDetailLink(profile, item) {
  if (!profile || !item?.htmlName) {
    return `<span class="team-order-detail-link disabled">详情不可用</span>`;
  }
  const href = `/artifacts/${encodeURIComponent(profile.id)}/team-orders/${encodeURIComponent(item.htmlName)}`;
  return `<a class="team-order-detail-link" href="${href}" target="_blank" rel="noreferrer">详情</a>`;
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
  const run = getProfileRun(profile.id);
  if (run) {
    return {
      className: "running",
      label: "运行中",
      detail: `PID ${run.pid || "-"} / ${modeText(run.mode)} / ${run.startedAt ? formatCompactDateTime(run.startedAt) : "-"}`,
    };
  }
  if (!profile.hasCredentials) {
    return {
      className: "missing",
      label: "凭据缺失",
      detail: profile.missingFields?.length ? `缺 ${profile.missingFields.length} 项` : "需要导入",
    };
  }
  if (!profile.serverIdx) {
    return { className: "unverified", label: "未验证区服", detail: "先验证账号" };
  }
  const lastExit = getProfileLastExit(profile.id);
  if (lastExit?.reason === "session-expired") {
    return { className: "expired", label: "会话失效", detail: "需重导凭据" };
  }
  if (lastExit?.reason === "experience-guard") {
    return { className: "error", label: "经验保护异常", detail: lastExit.message || "检测到未预期经验" };
  }
  if (lastExit && lastExit.reason && !["completed", "stopped"].includes(lastExit.reason)) {
    return { className: "error", label: "异常退出", detail: lastExit.message || lastExit.reason };
  }
  return { className: "stopped", label: "未运行", detail: "可手动启动" };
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

function renderPearlQueueCard(row, layoutClass = "") {
  const profile = currentProfile();
  const reserveCount = profile?.settings?.pearlHireItemReserveCount ?? 100;
  const stateClass = row?.state === "pending" ? "pending" : "idle";
  return `
    <div class="queue-card ${stateClass} ${layoutClass}">
      <strong>珍珠采集</strong>
      <label class="queue-switch" for="pearlHireItemReserveInput">
        <span>珍珠雇佣卡保留量</span>
        <input id="pearlHireItemReserveInput" type="number" min="0" step="1" value="${escapeHtml(reserveCount)}" ${profile ? "" : "disabled"}>
        <b>默认保留 100 张，按账号独立保存</b>
      </label>
      <span>${row ? `${row.pending} 项待处理` : "暂无数据"}</span>
      <small>${escapeHtml(row?.status || "-")}</small>
      ${renderQueueNote(row?.rule || `始终保留 ${reserveCount} 张珍珠雇佣卡`)}
    </div>
  `;
}

function renderMaterialShopQueueCard(row, layoutClass = "") {
  const profile = currentProfile();
  const enabled = profile?.settings?.materialShopMidnightRefreshEnabled === true;
  const windowStart = profile?.settings?.materialShopRefreshWindowStart || "23:50";
  const maxCostYuanbao = profile?.settings?.materialShopRefreshMaxCostYuanbao ?? 4;
  const maxSpendYuanbao = getMaterialShopRefreshMaxSpend(maxCostYuanbao);
  const stateClass = row?.state === "pending" ? "pending" : "idle";
  return `
    <div class="queue-card ${stateClass} ${layoutClass}">
      <strong>材料商城</strong>
      <label class="queue-switch" for="materialShopMidnightRefreshToggle">
        <input
          id="materialShopMidnightRefreshToggle"
          type="checkbox"
          ${enabled ? "checked" : ""}
          ${profile ? "" : "disabled"}
        >
        <span>午夜前主动刷新</span>
        <b>${enabled ? "已启用" : "默认关闭"}</b>
      </label>
      <label class="queue-switch" for="materialShopRefreshWindowStartInput">
        <span>开始时间</span>
        <input
          id="materialShopRefreshWindowStartInput"
          type="time"
          step="60"
          value="${escapeHtml(windowStart)}"
          ${profile ? "" : "disabled"}
        >
          <b>至 24:00</b>
      </label>
      <label class="queue-switch" for="materialShopRefreshMaxCostSelect">
        <span>单次元宝价格上限</span>
        <select id="materialShopRefreshMaxCostSelect" ${profile ? "" : "disabled"}>
          ${MATERIAL_SHOP_REFRESH_MAX_COST_OPTIONS.map((cost) => `
            <option value="${cost}" ${cost === maxCostYuanbao ? "selected" : ""}>
              ${cost === 0 ? "仅免费（0）" : `≤ ${cost} 元宝`}
            </option>
          `).join("")}
        </select>
        <b>包含所选值</b>
      </label>
      <span>${row ? `${row.pending} 项待处理` : "暂无数据"}</span>
      <small>${escapeHtml(row?.status || "-")}</small>
      ${renderQueueNote(`先用基础免费次数；付费单次价格 ≤ ${maxCostYuanbao} 元宝（包含所选值），当前公式下最多累计 ${maxSpendYuanbao} 元宝`)}
    </div>
  `;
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

function metric(label, value, cls = "") {
  return `
    <div class="metric ${cls}">
      <span>${escapeHtml(label)}</span>
      <strong>${escapeHtml(valueOrDash(value))}</strong>
    </div>
  `;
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
