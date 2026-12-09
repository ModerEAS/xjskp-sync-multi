// 控制台前端通用纯函数：时间/数字格式化、账号派生视图、toast 与 DOM 事件小工具。
// 依赖由 app.js 统一注入（拆分前这些名字都是 app.js 的模块级绑定）。
let $, FULL_READ_TRIGGER_LABELS, TEAM_ORDER_FETCH_PAGE_SIZE, state;
export function setDeps(next) {
  ({
    $, FULL_READ_TRIGGER_LABELS, TEAM_ORDER_FETCH_PAGE_SIZE, state,
  } = next);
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

function emptySelectedProfileView() {
  return {
    status: null,
    statusEtag: null,
    statusReadMeta: null,
    gardenData: null,
    orderData: null,
    logs: [],
    teamOrders: emptyTeamOrderPage(),
    teamOrderLoading: false,
    teamOrderLoadedProfileId: null,
    teamOrderLoadingProfileId: null,
    teamOrderLoadError: null,
    statusLoadError: null,
    experienceGuardControl: null,
    experienceGuardControlLoadError: null,
  };
}

function clearSelectedProfileView() {
  Object.assign(state, emptySelectedProfileView());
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

function formatFullReadTrigger(trigger) {
  return FULL_READ_TRIGGER_LABELS[String(trigger || "")] || "";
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

export {
  formatTime, emptyTeamOrderPage, emptyTeamOrderSummary, emptySelectedProfileView, clearSelectedProfileView,
  errorMessage, chooseProfile, chooseProfileId, currentProfile, getProfileRun,
  currentProfileRun, currentExperienceGuard, getProfileLastExit, getProfileAutomationStopped, getProfileRunBadge,
  sortProfiles, wait, on, renderJsonBlock, artifactUrl,
  clearImportForm, showToast, modeText, valueOrDash, formatFullReadTrigger,
  formatWanNumber, formatAccountLevelProgress, formatAccountServerValue, formatDateTime, formatCompactDateTime,
  formatBytes, escapeHtml,
};
