// 控制台整页/轻量刷新与游戏版本数据同步（含本模块独占的游戏版本代号）。
import { getRecentTeamOrderCutoffMs } from "./team-order-view.js";
import { formatGameDataSyncFailure, formatGameDataSyncSuccess } from "./game-version-view.js";
// 依赖由 app.js 统一注入（拆分前这些名字都是 app.js 的模块级绑定）。
let GAME_VERSION_COPY, TEAM_ORDER_FETCH_PAGE_SIZE, api, beginRefreshGeneration,
  chooseProfileId, emptySelectedProfileView, emptyTeamOrderSummary, errorMessage, guarded,
  isCurrentRefreshGeneration, loadActionLog, profileSettingsClient, renderAll,
  renderGameVersion, renderTeamOrders, showToast, sortProfiles, state, wait;
// 游戏版本刷新代号（原 app.js 模块级 let）：唯一读改者在本模块。
let gameVersionStateGeneration = 0;
export function setDeps(next) {
  ({
    GAME_VERSION_COPY, TEAM_ORDER_FETCH_PAGE_SIZE, api, beginRefreshGeneration,
    chooseProfileId, emptySelectedProfileView, emptyTeamOrderSummary, errorMessage,
    guarded, isCurrentRefreshGeneration, loadActionLog, profileSettingsClient,
    renderAll, renderGameVersion, renderTeamOrders, showToast,
    sortProfiles, state, wait,
  } = next);
}

async function refreshAll(options = {}) {
  const generation = beginRefreshGeneration();
  const gameVersionGeneration = gameVersionStateGeneration;
  const fullReadReason = options.fullReadReason || null;
  const previousTransportState = state.runtimeTransport?.state;
  const [runtime, profilesData, migration, gameVersionResult] = await Promise.all([
    api("/api/runtime"),
    api("/api/profiles"),
    api("/api/migration/legacy-credentials"),
    api("/api/system/game-version").then(
      (value) => ({ ok: true, value }),
      () => ({ ok: false }),
    ),
  ]);
  const profiles = sortProfiles(profileSettingsClient.applyProfilesResponse(profilesData));
  // 设置接线可用性（代码事实，来自服务端 setting-availability.mjs）：随账号列表一起下发。
  // 旧服务端没有该字段时保持上一次读到的值（首次为空 = 全部视为已接线，行为与旧版本一致）。
  const settingAvailability = Array.isArray(profilesData?.settingAvailability)
    ? profilesData.settingAvailability
    : state.settingAvailability || [];
  const selectedProfileId = chooseProfileId(profiles, state.selectedProfileId);
  const selectedProfileChanged = selectedProfileId !== state.selectedProfileId;
  const profileStatus = selectedProfileId
    ? fullReadReason
      ? await fetchProfileStatus(selectedProfileId, {
          full: true,
          trigger: fullReadReason,
          generation,
        })
      : selectedProfileChanged
        ? emptySelectedProfileView()
        : null
    : emptySelectedProfileView();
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
    runtimeTransport: {
      state: "healthy",
      lastSuccessAt: new Date().toISOString(),
      lastError: null,
      recoveredAt: previousTransportState === "offline"
        ? new Date().toISOString()
        : state.runtimeTransport?.recoveredAt || null,
    },
    profiles,
    settingAvailability,
    selectedProfileId,
    migration,
    gameVersion,
    ...(selectedProfileChanged && !profileStatus ? emptySelectedProfileView() : {}),
    ...(profileStatus || {}),
  };
  if (!isCurrentRefreshGeneration(generation)) return false;
  if (gameVersionGeneration !== gameVersionStateGeneration) {
    snapshot.gameVersion = state.gameVersion;
  }
  Object.assign(state, snapshot);
  renderAll();
  if (state.queueTab === "team-orders") {
    guarded(loadCurrentProfileTeamOrders, { silent: true }).catch(() => {});
  }
  profileSettingsClient.pumpDue(profiles.map((profile) => profile.id)).catch(() => {});
  return true;
}

async function refreshLive() {
  const generation = beginRefreshGeneration();
  const profileId = state.selectedProfileId;
  const wasOffline = state.runtimeTransport?.state === "offline";
  let runtime;
  try {
    runtime = await api("/api/runtime");
  } catch (error) {
    if (!isCurrentRefreshGeneration(generation)) return false;
    state.runtimeTransport = {
      state: "offline",
      lastSuccessAt: state.runtimeTransport?.lastSuccessAt || null,
      lastError: errorMessage(error),
      recoveredAt: state.runtimeTransport?.recoveredAt || null,
    };
    renderAll();
    return false;
  }
  if (!isCurrentRefreshGeneration(generation) || state.selectedProfileId !== profileId) return false;
  state.runtime = runtime;
  state.runtimeTransport = {
    state: wasOffline ? "recovering" : "healthy",
    lastSuccessAt: new Date().toISOString(),
    lastError: null,
    recoveredAt: wasOffline ? new Date().toISOString() : state.runtimeTransport?.recoveredAt || null,
  };
  renderAll();
  // 操作日志跟随 5s 轮询节奏，与 runtime 刷新在同一 tick 内串行请求。
  if (isCurrentRefreshGeneration(generation) && state.selectedProfileId === profileId) {
    await loadActionLog().catch(() => {});
  }
  // 稳态/普通动作：同一 tick 末尾串行补读一次轻量摘要（无 full=1、无日志），
  // 让主页数字跟随本机已更新的状态文件；离线恢复那一拍仍只走下面的完整读取。
  if (
    !wasOffline
    && profileId
    && isCurrentRefreshGeneration(generation)
    && state.selectedProfileId === profileId
  ) {
    const summaryRefreshed = await refreshLiveProfileStatus(profileId, generation);
    if (
      summaryRefreshed
      && isCurrentRefreshGeneration(generation)
      && state.selectedProfileId === profileId
    ) {
      renderAll();
    }
  }
  if (wasOffline && profileId) {
    const loaded = await loadProfileStatus(profileId, {
      generation,
      trigger: "browser-reconnect",
    });
    if (!loaded) return false;
    if (isCurrentRefreshGeneration(generation)) {
      state.runtimeTransport = {
        ...state.runtimeTransport,
        state: "healthy",
      };
      renderAll();
    }
  }
  return true;
}

// 轻量摘要读取：复用完整读取的条件请求能力，但不带 full=1、不取 experience-guard。
// 只有成功且形状完整才替换状态；失败/空值保留上次成功摘要与 ETag，仅记既有错误字段。
async function refreshLiveProfileStatus(profileId, generation) {
  if (!isCurrentRefreshGeneration(generation) || state.selectedProfileId !== profileId) return false;
  const result = await fetchProfileStatus(profileId, {
    etag: state.statusEtag || undefined,
    loadExperienceGuard: false,
  });
  if (!isCurrentRefreshGeneration(generation) || state.selectedProfileId !== profileId) return false;
  if (result.notModified) {
    state.statusLoadError = null;
    return false;
  }
  if (result.statusLoadError) {
    state.statusLoadError = result.statusLoadError;
    return false;
  }
  const summary = result.status;
  if (
    !summary
    || typeof summary !== "object"
    || summary.profileId !== profileId
    || !summary.resources
    || typeof summary.resources !== "object"
    || !summary.land
    || typeof summary.land !== "object"
  ) {
    state.statusLoadError = "轻量状态摘要为空或格式不完整";
    return false;
  }
  state.status = summary;
  state.statusEtag = result.statusEtag || null;
  state.statusLoadError = null;
  return true;
}

async function loadProfileStatus(profileId, options = {}) {
  const generation = options.generation ?? beginRefreshGeneration();
  const profileStatus = await fetchProfileStatus(profileId, {
    full: true,
    trigger: options.trigger || "account-switch",
    generation,
    loadExperienceGuard: options.loadExperienceGuard,
  });
  if (!isCurrentRefreshGeneration(generation) || state.selectedProfileId !== profileId) return false;
  Object.assign(state, profileStatus);
  if (state.queueTab === "team-orders") {
    guarded(loadCurrentProfileTeamOrders, { silent: true }).catch(() => {});
  }
  return true;
}

async function fetchProfileStatus(profileId, options = {}) {
  const encodedProfileId = encodeURIComponent(profileId);
  const query = new URLSearchParams();
  if (options.full) {
    query.set("full", "1");
    query.set("trigger", options.trigger || "unknown");
    query.set("generation", String(options.generation ?? ""));
  }
  const statusPath = `/api/profiles/${encodedProfileId}/status${query.toString() ? `?${query}` : ""}`;
  let statusResponse;
  try {
    statusResponse = await api(statusPath, {
      headers: !options.full && options.etag ? { "if-none-match": options.etag } : {},
      allowNotModified: true,
      withResponseMetadata: true,
    });
  } catch (error) {
    return {
      notModified: false,
      statusEtag: options.etag || null,
      statusReadMeta: options.full
        ? {
            full: true,
            trigger: options.trigger || "unknown",
            generation: String(options.generation ?? ""),
            source: "local-runtime-artifacts",
            status: "failed",
          }
        : state.statusReadMeta,
      status: null,
      gardenData: null,
      orderData: null,
      logs: [],
      statusLoadError: errorMessage(error),
      experienceGuardControl: null,
      experienceGuardControlLoadError: null,
    };
  }
  if (statusResponse.notModified) {
    return {
      notModified: true,
      statusEtag: statusResponse.etag || options.etag || null,
      statusReadMeta: state.statusReadMeta,
    };
  }
  const status = statusResponse.data || {};
  const shouldLoadExperienceGuardControl = options.loadExperienceGuard !== false;
  const experienceGuardResult = shouldLoadExperienceGuardControl
    ? await api(`/api/profiles/${encodedProfileId}/experience-guard`).then(
        (value) => ({ ok: true, value }),
        (error) => ({ ok: false, error }),
      )
    : null;
  return {
    notModified: false,
    status: status.summary || null,
    statusEtag: statusResponse.etag || null,
    statusReadMeta: status.readMeta || (options.full
      ? {
          full: true,
          trigger: options.trigger || "unknown",
          generation: String(options.generation ?? ""),
          source: "local-runtime-artifacts",
          status: "success",
        }
      : state.statusReadMeta),
    gardenData: status.projection?.garden || null,
    orderData: status.projection?.order || null,
    logs: Array.isArray(status.logs) ? status.logs : [],
    statusLoadError: null,
    experienceGuardControl: experienceGuardResult?.ok
      ? experienceGuardResult.value
      : null,
    experienceGuardControlLoadError: experienceGuardResult && !experienceGuardResult.ok
      ? errorMessage(experienceGuardResult.error)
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

async function loadCurrentProfileTeamOrders() {
  const profileId = state.selectedProfileId;
  if (!profileId) return false;
  if (state.teamOrderLoadedProfileId === profileId) return true;
  if (state.teamOrderLoadingProfileId === profileId) return false;
  state.teamOrderLoading = true;
  state.teamOrderLoadingProfileId = profileId;
  state.teamOrderLoadError = null;
  renderTeamOrders();
  try {
    const teamOrders = await fetchRecentTeamOrders(encodeURIComponent(profileId));
    if (state.selectedProfileId !== profileId) return false;
    state.teamOrders = teamOrders;
    state.teamOrderLoadedProfileId = profileId;
    return true;
  } catch (error) {
    if (state.selectedProfileId === profileId) {
      state.teamOrderLoadError = errorMessage(error);
    }
    throw error;
  } finally {
    if (state.teamOrderLoadingProfileId === profileId) {
      state.teamOrderLoading = false;
      state.teamOrderLoadingProfileId = null;
      if (state.selectedProfileId === profileId) renderTeamOrders();
    }
  }
}

async function checkGameVersion() {
  const profileId = state.selectedProfileId;
  const checking = state.versionCheckPending || state.gameVersion?.checking === true;
  if (!profileId || checking) return;
  gameVersionStateGeneration += 1;
  state.versionCheckPending = true;
  renderGameVersion();
  try {
    const checked = await api("/api/system/game-version/check", {
      method: "POST",
      body: { profileId },
    });
    gameVersionStateGeneration += 1;
    state.gameVersion = { ...(state.gameVersion || {}), ...checked };
    try {
      state.gameVersion = await api("/api/system/game-version");
    } catch {
      // 检查已经成功时保留 POST 结果；组合状态会在后续刷新恢复。
    }
    const copy = GAME_VERSION_COPY[checked.comparison] || GAME_VERSION_COPY.unknown;
    showToast(`${copy}：运行版 ${checked.localVersion || "-"}，最新版 ${checked.remoteVersion || "-"}。`);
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

async function syncGameData() {
  const profileId = state.selectedProfileId;
  if (!profileId || state.gameDataSyncPending) return;
  const syncGeneration = ++gameVersionStateGeneration;
  state.gameDataSyncPending = true;
  state.gameDataSyncFeedback = null;
  renderGameVersion();
  const polling = { stopped: false };
  const pollPromise = pollGameDataSyncStatus(polling, syncGeneration);
  try {
    const result = await api("/api/system/game-data/sync", {
      method: "POST",
      body: { profileId },
    });
    polling.stopped = true;
    const finalGeneration = ++gameVersionStateGeneration;
    await pollPromise;
    if (finalGeneration === gameVersionStateGeneration) {
      state.gameVersion = {
        ...(state.gameVersion || {}),
        data: result.data,
      };
    }
    try {
      const gameVersion = await api("/api/system/game-version");
      if (finalGeneration === gameVersionStateGeneration) state.gameVersion = gameVersion;
    } catch {
      // POST 已确认成功时保留响应内的数据状态；后续刷新会恢复完整组合状态。
    }
    state.gameDataSyncFeedback = {
      visible: true,
      state: "success",
      text: formatGameDataSyncSuccess(result),
    };
    showToast(state.gameDataSyncFeedback.text);
  } catch (error) {
    polling.stopped = true;
    const finalGeneration = ++gameVersionStateGeneration;
    await pollPromise;
    try {
      const gameVersion = await api("/api/system/game-version");
      if (finalGeneration === gameVersionStateGeneration) state.gameVersion = gameVersion;
    } catch {
      // 保留当前页面已知状态；错误响应仍带有当前活跃数据版本。
    }
    state.gameDataSyncFeedback = {
      visible: true,
      state: "error",
      text: formatGameDataSyncFailure(error, state.gameVersion?.data),
    };
    showToast(state.gameDataSyncFeedback.text);
  } finally {
    polling.stopped = true;
    await pollPromise;
    state.gameDataSyncPending = false;
    renderGameVersion();
  }
}

async function pollGameDataSyncStatus(control, generation) {
  while (!control.stopped && generation === gameVersionStateGeneration) {
    try {
      const gameVersion = await api("/api/system/game-version");
      if (control.stopped || generation !== gameVersionStateGeneration) return;
      state.gameVersion = gameVersion;
      renderGameVersion();
    } catch {
      // 同步主请求负责最终反馈；轮询失败不产生未处理 Promise。
    }
    await wait(600);
  }
}

export {
  refreshAll, refreshLive, loadProfileStatus, fetchProfileStatus, fetchRecentTeamOrders,
  loadCurrentProfileTeamOrders, checkGameVersion, syncGameData, pollGameDataSyncStatus,
};
