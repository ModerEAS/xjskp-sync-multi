// 操作日志读取与刷新代号（刷新代号原为 app.js 模块级 let，本模块独占读改）。
import { buildActionLogView } from "./action-log-view.js";
// 依赖由 app.js 统一注入（拆分前这些名字都是 app.js 的模块级绑定）。
let $, ACTION_LOG_LIMIT, actionLogView, api, currentProfile, errorMessage, guarded, state;
// 刷新代号（原 app.js 模块级 let）：唯一读改者在本模块，随代码一起搬入。
let refreshGeneration = 0;
export function setDeps(next) {
  ({
    $, ACTION_LOG_LIMIT, actionLogView, api,
    currentProfile, errorMessage, guarded, state,
  } = next);
}

function resetActionLogForProfile(profileId) {
  state.actionLog = {
    profileId,
    entries: [],
    includeChecks: state.actionLog.includeChecks === true,
    loading: false,
    inflight: false,
    error: null,
    generatedAt: null,
    totalEntries: 0,
    limit: ACTION_LOG_LIMIT,
    truncated: false,
    revision: null,
  };
}

// 操作日志轮询：失败只显示错误文案，保留上一次成功读到的日志。
async function loadActionLog() {
  const profileId = state.selectedProfileId;
  if (!profileId) {
    if (state.actionLog.profileId !== null) resetActionLogForProfile(null);
    renderActionLog();
    return false;
  }
  if (state.actionLog.profileId !== profileId) resetActionLogForProfile(profileId);
  if (state.actionLog.inflight) return false;
  const generation = refreshGeneration;
  state.actionLog.inflight = true;
  if (state.actionLog.entries.length === 0) {
    state.actionLog.loading = true;
    renderActionLog();
  }
  try {
    const query = new URLSearchParams({
      limit: String(ACTION_LOG_LIMIT),
      includeChecks: state.actionLog.includeChecks ? "1" : "0",
    });
    const data = await api("/api/profiles/" + encodeURIComponent(profileId) + "/action-log?" + query.toString());
    if (state.selectedProfileId !== profileId || generation !== refreshGeneration) return false;
    state.actionLog = {
      profileId,
      entries: Array.isArray(data.entries) ? data.entries : [],
      includeChecks: state.actionLog.includeChecks,
      loading: false,
      inflight: false,
      error: null,
      generatedAt: data.generatedAt || null,
      totalEntries: Number(data.totalEntries) || 0,
      limit: Number(data.limit) || ACTION_LOG_LIMIT,
      truncated: data.truncated === true,
      revision: data.revision || null,
    };
    renderActionLog();
    return true;
  } catch (error) {
    if (state.selectedProfileId !== profileId) return false;
    state.actionLog = {
      ...state.actionLog,
      loading: false,
      inflight: false,
      error: "操作日志读取失败：" + errorMessage(error),
    };
    renderActionLog();
    return false;
  }
}

function toggleActionLogChecks() {
  const includeChecks = $("actionLogToggleChecks")?.checked === true;
  state.actionLog.includeChecks = includeChecks;
  state.actionLog.entries = [];
  state.actionLog.error = null;
  state.actionLog.loading = true;
  renderActionLog();
  guarded(loadActionLog, { silent: true }).catch(() => {});
}

function renderActionLog() {
  const profileId = currentProfile()?.id || "";
  const logState = state.actionLog;
  const sameProfile = Boolean(profileId) && logState.profileId === profileId;
  actionLogView.render(buildActionLogView({
    profileId,
    entries: sameProfile ? logState.entries : [],
    includeChecks: logState.includeChecks,
    loading: logState.loading,
    error: logState.error || "",
    generatedAt: logState.generatedAt,
    totalEntries: sameProfile ? logState.totalEntries : 0,
    limit: logState.limit,
    truncated: sameProfile ? logState.truncated : false,
  }));
}

function beginRefreshGeneration() {
  refreshGeneration += 1;
  return refreshGeneration;
}

function isCurrentRefreshGeneration(generation) {
  return generation === refreshGeneration;
}

export {
  resetActionLogForProfile, loadActionLog, toggleActionLogChecks, renderActionLog, beginRefreshGeneration,
  isCurrentRefreshGeneration,
};
