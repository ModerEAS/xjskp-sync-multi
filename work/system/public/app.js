import {
  getTeamOrderProtectionView,
} from "./profile-settings-state.js";
import { createProfileSettingsClient } from "./profile-settings-client.js";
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
  normalizeExperienceGuardModeInput,
  parseExperienceGuardThresholdPercentInput,
} from "./experience-guard-view.js";
import { createKeyedCollectionsRenderer } from "./keyed-collections-view.js";
import { buildCyclicStoryView, formatPhaseRemaining } from "./cyclic-story-view.js";
import { createQueueDashboardRenderer } from "./queue-dashboard-view.js";
import { buildSpecialOrderCategoryView } from "./special-order-view.js";
import { createQueueCollectionsRenderer } from "./queue-collections-view.js";
import { createTeamOrderArchiveRenderer } from "./team-order-archive-view.js";
import { buildActionLogView, createActionLogRenderer } from "./action-log-view.js";
import { createUpperDashboardRenderer } from "./upper-dashboard-view.js";
import {
  formatAllowedHostsInput,
  parseAllowedHostsInput,
} from "./allowed-hosts-view.js";
import {
  buildGameVersionView,
  formatGameDataSyncFailure,
  formatGameDataSyncSuccess,
} from "./game-version-view.js";
import { MATERIAL_SHOP_REFRESH_MAX_COST_OPTIONS } from "./app-config.js";
import { refreshAll, refreshLive } from "./app-refresh.js";
import { rearmCurrentExperienceGuard } from "./app-experience-guard.js";
import { handleProfileSettingsChange, handleProfileSettingsNotice, initializeProfileSettingsProtocol, sendProfileSettingsMutation, sendProfileSettingsReconcile } from "./app-profile-settings.js";
import { selectProfileFromCard } from "./app-render.js";
import { showToast } from "./app-utils.js";
import * as appModule_config from "./app-config.js";
import * as appModule_uiCopy from "./app-ui-copy.js";
import * as appModule_eventWiring from "./app-event-wiring.js";
import * as appModule_settingsChangeHandler from "./app-settings-change-handler.js";
import * as appModule_refresh from "./app-refresh.js";
import * as appModule_actionLog from "./app-action-log.js";
import * as appModule_alipayLogin from "./app-alipay-login.js";
import * as appModule_experienceGuard from "./app-experience-guard.js";
import * as appModule_messages from "./app-messages.js";
import * as appModule_profileSettings from "./app-profile-settings.js";
import * as appModule_accountActions from "./app-account-actions.js";
import * as appModule_render from "./app-render.js";
import * as appModule_settingsView from "./app-settings-view.js";
import * as appModule_queueViews from "./app-queue-views.js";
import * as appModule_queueViewsSecondary from "./app-queue-views-secondary.js";
import * as appModule_queueViewsStatus from "./app-queue-views-status.js";
import * as appModule_teamOrderViews from "./app-team-order-views.js";
import * as appModule_utils from "./app-utils.js";

const state = {
  selectedProfileId: null,
  queueTab: "common",
  profiles: [],
  runtime: null,
  runtimeTransport: {
    state: "unknown",
    lastSuccessAt: null,
    lastError: null,
    recoveredAt: null,
  },
  migration: null,
  status: null,
  statusEtag: null,
  statusReadMeta: null,
  experienceGuardControl: null,
  experienceGuardControlLoadError: null,
  gardenData: null,
  orderData: null,
  logs: [],
  actionLog: {
    profileId: null,
    entries: [],
    includeChecks: false,
    loading: false,
    inflight: false,
    error: null,
    generatedAt: null,
    totalEntries: 0,
    limit: 200,
    truncated: false,
    revision: null,
  },
  teamOrders: {
    items: [],
    page: 1,
    pageSize: 50,
    total: 0,
  },
  teamOrderLoading: false,
  teamOrderLoadedProfileId: null,
  teamOrderLoadingProfileId: null,
  teamOrderLoadError: null,
  statusLoadError: null,
  validationError: null,
  pendingAction: null,
  alipayLogin: {
    sessionId: null,
    timer: null,
    lastQrVersion: null,
  },
  gameVersion: null,
  versionCheckPending: false,
  gameDataSyncPending: false,
  gameDataSyncFeedback: null,
};


const $ = (id) => document.getElementById(id);
const upperDashboard = createUpperDashboardRenderer($);
const keyedCollections = createKeyedCollectionsRenderer($, {
  onProfileSelect: selectProfileFromCard,
});
const queueDashboard = createQueueDashboardRenderer($, {
  materialShopCostOptions: MATERIAL_SHOP_REFRESH_MAX_COST_OPTIONS,
  onExperienceGuardRearm: () => {
    guarded(rearmCurrentExperienceGuard).catch(() => {});
  },
});
const queueCollections = createQueueCollectionsRenderer($);
const teamOrderArchive = createTeamOrderArchiveRenderer($);
const actionLogView = createActionLogRenderer($);


let refreshInFlight = null;
let localSessionToken = null;
const experienceGuardRearmFlights = new Set();
const queueControlDrafts = new Map();
// 与 work/order-state.mjs（RESIDENT_ORDER_DAILY_TARGET_MAX/DEFAULT）及服务端设置校验保持一致。

const profileSettingsClient = createProfileSettingsClient({
  sendMutation: sendProfileSettingsMutation,
  sendReconcile: sendProfileSettingsReconcile,
  refreshSession: () => getLocalSessionToken(true),
  onChange: handleProfileSettingsChange,
  onNotice: handleProfileSettingsNotice,
});

// 扫码登录常量必须在模块顶层 await 之前初始化：首屏刷新会让出执行权，刷新失败还会中断
// 模块求值，而此时绑在“扫码登录”按钮上的处理器已经生效；常量若仍在 TDZ，点击会抛
// "Cannot access 'ALIPAY_LOGIN_TERMINAL_PHASES' before initialization"。
const ALIPAY_LOGIN_POLL_MS = 1300;
const ALIPAY_LOGIN_TERMINAL_PHASES = new Set(["success", "failed", "expired", "canceled", "idle"]);


// 拆分模块的依赖集合：app.js 自有绑定 + 各拆分模块的导出（模块内按需解构）。
const appDependencies = {
  ...appModule_config,
  ...appModule_uiCopy,
  ...appModule_eventWiring,
  ...appModule_settingsChangeHandler,
  ...appModule_refresh,
  ...appModule_actionLog,
  ...appModule_alipayLogin,
  ...appModule_experienceGuard,
  ...appModule_messages,
  ...appModule_profileSettings,
  ...appModule_accountActions,
  ...appModule_render,
  ...appModule_settingsView,
  ...appModule_queueViews,
  ...appModule_queueViewsSecondary,
  ...appModule_queueViewsStatus,
  ...appModule_teamOrderViews,
  ...appModule_utils,
  state,
  $,
  api,
  guarded,
  getLocalSessionToken,
  profileSettingsClient,
  upperDashboard,
  keyedCollections,
  queueDashboard,
  queueCollections,
  teamOrderArchive,
  actionLogView,
  queueControlDrafts,
  experienceGuardRearmFlights,
  guardedRefreshAll,
  guardedRefreshLive,
  refreshAfterFailedAction,
  refreshAfterAction,
  toggleRemoteAccessPanel,
  loadSystemSettings,
  saveAllowedHosts,
  ALIPAY_LOGIN_POLL_MS,
  ALIPAY_LOGIN_TERMINAL_PHASES,
};

appModule_utils.setDeps(appDependencies);
appModule_settingsView.setDeps(appDependencies);
appModule_messages.setDeps(appDependencies);
appModule_profileSettings.setDeps(appDependencies);
appModule_render.setDeps(appDependencies);
appModule_teamOrderViews.setDeps(appDependencies);
appModule_actionLog.setDeps(appDependencies);
appModule_queueViews.setDeps(appDependencies);
appModule_queueViewsSecondary.setDeps(appDependencies);
appModule_queueViewsStatus.setDeps(appDependencies);
appModule_refresh.setDeps(appDependencies);
appModule_experienceGuard.setDeps(appDependencies);
appModule_alipayLogin.setDeps(appDependencies);
appModule_accountActions.setDeps(appDependencies);
appModule_eventWiring.wireEvents(appDependencies);
appModule_settingsChangeHandler.wireSettingsChangeHandlers(appDependencies);

await initializeProfileSettingsProtocol();
await guardedRefreshAll({ fullReadReason: "first-open" });
guarded(loadSystemSettings, { silent: true }).catch(() => {});
setInterval(() => guardedRefreshLive({ silent: true }).catch(() => {}), 5000);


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
  const { silent = false, ...refreshOptions } = options;
  refreshInFlight = guarded(() => refreshAll(refreshOptions), { silent })
    .finally(() => {
      refreshInFlight = null;
    });
  return refreshInFlight;
}

function guardedRefreshLive(options = {}) {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = guarded(refreshLive, options)
    .finally(() => {
      refreshInFlight = null;
    });
  return refreshInFlight;
}


async function refreshAfterAction(options = {}) {
  try {
    if (options.fullReadReason) {
      return await guardedRefreshAll({ fullReadReason: options.fullReadReason });
    }
    if (options.refreshProfiles) {
      return await refreshAll({ fullReadReason: null });
    }
    return await refreshLive();
  } catch (err) {
    console.warn("操作已提交，但状态刷新失败", err);
    return false;
  }
}


async function refreshAfterFailedAction() {
  const staleRefresh = refreshInFlight;
  if (staleRefresh) await staleRefresh.catch(() => {});
  await refreshLive().catch(() => {});
}


async function getLocalSessionToken(force = false) {
  if (localSessionToken && !force) return localSessionToken;
  const rsp = await fetch("/api/session", { cache: "no-store" });
  const data = await rsp.json();
  if (!rsp.ok || !data.token) throw new Error(data.message || "无法建立本地控制台会话");
  localSessionToken = data.token;
  profileSettingsClient.setSessionProtocolVersion(data.settingsProtocolVersion);
  return localSessionToken;
}

async function api(path, options = {}, attempt = 0) {
  const method = options.method || "GET";
  const init = { method, headers: { ...(options.headers || {}) } };
  // 已有令牌时同步取用，避免所有 GET 在 fetch 前额外让出微任务（既有 UI 竞态测试依赖请求同步发起）。
  if (!localSessionToken) await getLocalSessionToken();
  init.headers["x-xjskp-session-token"] = localSessionToken;
  if (method !== "GET") {
    init.headers["content-type"] = "application/json";
    init.body = JSON.stringify(options.body ?? {});
  }
  const rsp = await fetch(path, init);
  const etag = rsp.headers?.get?.("etag") || null;
  if (rsp.status === 304 && options.allowNotModified) {
    return { notModified: true, etag };
  }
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
  if (options.withResponseMetadata) return { data, etag, notModified: false };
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

