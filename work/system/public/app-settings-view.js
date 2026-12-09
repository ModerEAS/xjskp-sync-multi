// 控制台设置投影视图：控件可用性、未接线开关灰显与设置事务面板。
// 依赖由 app.js 统一注入（拆分前这些名字都是 app.js 的模块级绑定）。
let $, PROFILE_SETTINGS_CONTROL_IDS, UNWIRED_SETTING_NOTICE, currentProfile,
  profileSettingsClient, state;
export function setDeps(next) {
  ({
    $, PROFILE_SETTINGS_CONTROL_IDS, UNWIRED_SETTING_NOTICE, currentProfile,
    profileSettingsClient, state,
  } = next);
}

function getProfileSettingsControlState(profileId, key) {
  if (!profileId) return { busy: false, status: "unavailable" };
  const profileState = profileSettingsClient.getProfileState(profileId);
  const active = [profileState.inflightTransaction, ...profileState.queuedTransactions]
    .filter((transaction) => transaction && Object.hasOwn(transaction.patch || {}, key));
  const transaction = active[0] || null;
  return {
    busy: Boolean(transaction),
    status: transaction?.status || "idle",
  };
}

function canMutateProfileSettings(profileId) {
  if (!profileId || !profileSettingsClient.isProtocolCompatible()) return false;
  const profileState = profileSettingsClient.getProfileState(profileId);
  return profileState.authority === "authoritative"
    && profileState.readState === "ready"
    && !profileState.blockState;
}

// ── 设置接线可用性（单一事实来源在服务端 work/system/setting-availability.mjs）──
// 服务端在 GET /api/profiles 响应里下发 settingAvailability 数组（{ key, label, wired, probe, reason }），
// 前端**不猜**哪些键没接线：wired === false 的键一律灰显不可选、显示为关闭并写明原因。
// 服务端 work/system/profile-store.mjs 还会把未接线键的有效值强制成 false（双保险）。
function getUnwiredSettingsMap() {
  const unwired = new Map();
  const entries = Array.isArray(state.settingAvailability) ? state.settingAvailability : [];
  for (const entry of entries) {
    if (!entry?.key || entry.wired !== false) continue;
    unwired.set(entry.key, {
      key: entry.key,
      label: entry.label || entry.key,
      notice: UNWIRED_SETTING_NOTICE,
      reason: entry.reason || "代码路径尚未接通",
    });
  }
  return unwired;
}

function applyProfileSettingsControlStates() {
  const profile = currentProfile();
  const profileId = profile?.id || null;
  const canMutate = canMutateProfileSettings(profileId);
  const unwiredSettings = getUnwiredSettingsMap();
  for (const [key, controlIdOrIds] of Object.entries(PROFILE_SETTINGS_CONTROL_IDS)) {
    const controlIds = Array.isArray(controlIdOrIds) ? controlIdOrIds : [controlIdOrIds];
    const transactionView = getProfileSettingsControlState(profileId, key);
    const dependencyBlocked = (
      key === "skipWaterwheelVideoBuckets"
      && profile?.settings?.autoReceiveWaterwheelBuckets === false
    ) || (
      key === "cyclicStoryOnlyHighestExperienceOrder"
      && profile?.settings?.autoSubmitCyclicStoryOrders === false
    ) || (
      key === "autoCompleteCyclicNoteHighestRewardTask"
      && profile?.settings?.autoHandleCyclicNote === false
    );
    const customerRewardBlocked = key === "customerOrderFlowerCurrencyRewardReleaseMask"
      && [
        "conflict",
        "blocked-runtime-degraded",
        "profile-committed-runtime-degraded",
        "blocked-canonical-collision",
        "blocked-settings-state-invalid",
        "protocol-incompatible",
        "profile-missing",
        "unavailable",
      ].includes(transactionView.status);
    // 未接线的设置：即使账号状态正常也不允许改（用户点了也只会是什么都不发生，属于误导）。
    const unwiredBlocked = unwiredSettings.has(key);
    for (const controlId of controlIds) {
      const control = $(controlId);
      if (!control) continue;
      control.disabled = !canMutate || dependencyBlocked || customerRewardBlocked || unwiredBlocked;
      control.setAttribute("aria-busy", transactionView.busy ? "true" : "false");
      control.dataset.settingsTransactionState = transactionView.status;
    }
  }
}

function renderProfileSettingsTransactionPanel() {
  const panel = $("settingsTransactionPanel");
  if (!panel) return;
  const profileId = state.selectedProfileId;
  const profileState = profileId ? profileSettingsClient.getProfileState(profileId) : null;
  const transaction = profileState?.inflightTransaction || null;
  const queuedCount = profileState?.queuedTransactions?.length || 0;
  const status = transaction?.status
    || profileState?.blockState
    || (profileState?.readState === "ready" ? "idle" : profileState?.readState)
    || "unavailable";
  const copy = {
    idle: "设置已同步",
    ready: "设置等待发送",
    sending: "正在保存设置",
    queued: "设置已加入队列",
    confirming: transaction?.reason === "replay-result-unknown"
      ? "重发结果未知，正在确认服务端状态"
      : "正在确认保存结果",
    conflict: "设置与其他页面发生冲突，需要你确认",
    "blocked-runtime-degraded": "运行时设置暂未同步，正在修复",
    "profile-committed-runtime-degraded": "设置已写入，正在修复运行时同步",
    "blocked-canonical-collision": "账号标识存在冲突，设置已暂停",
    "blocked-settings-state-invalid": "账号设置状态损坏，设置已暂停",
    "protocol-incompatible": "页面与本地服务协议不匹配，请刷新或重启匹配版本",
    "profile-missing": "账号不存在，设置不可用",
    unavailable: "设置状态尚未加载",
    degraded: "设置状态暂不可确认",
  };
  const label = $("settingsTransactionStatus");
  if (label) label.textContent = `${copy[status] || status}${queuedCount ? `；队列 ${queuedCount} 项` : ""}`;
  const reconcileButton = $("settingsReconcileButton");
  const adoptButton = $("settingsAdoptCurrentButton");
  const reapplyButton = $("settingsReapplyButton");
  const reconcilable = [
    "confirming",
    "blocked-runtime-degraded",
    "profile-committed-runtime-degraded",
  ].includes(transaction?.status);
  if (reconcileButton) reconcileButton.hidden = !reconcilable;
  if (adoptButton) adoptButton.hidden = transaction?.status !== "conflict";
  if (reapplyButton) {
    reapplyButton.hidden = transaction?.status !== "conflict"
      && !(transaction?.status === "confirming" && transaction?.reason === "replay-result-unknown");
  }
  panel.dataset.state = status;
  panel.hidden = !profileId;
}

export {
  getProfileSettingsControlState, canMutateProfileSettings, getUnwiredSettingsMap, applyProfileSettingsControlStates, renderProfileSettingsTransactionPanel,
};
