// 控制台账号设置的 v2 事务客户端接线：变更入队、通知处理、协议初始化与冲突裁决。
// 依赖由 app.js 统一注入（拆分前这些名字都是 app.js 的模块级绑定）。
let PROFILE_SETTINGS_CONTROL_IDS, currentProfile, getLocalSessionToken,
  profileSettingsClient, renderProfileSettingsTransactionPanel, renderQueue, showToast,
  state;
export function setDeps(next) {
  ({
    PROFILE_SETTINGS_CONTROL_IDS, currentProfile, getLocalSessionToken, profileSettingsClient,
    renderProfileSettingsTransactionPanel, renderQueue, showToast, state,
  } = next);
}

async function updateProfileSettings(nextSettings, options = {}) {
  const profile = currentProfile();
  if (!profile) {
    showToast("请先选择账号。");
    return;
  }
  const profileId = profile.id;
  const changedControlIds = getControlIdsForSettings(nextSettings);
  try {
    profileSettingsClient.enqueue(profileId, nextSettings, {
      successMessage: options.successMessage,
      reconfirm: options.reconfirm,
    });
    renderQueue({ forceControlIds: changedControlIds });
  } catch (err) {
    if (state.selectedProfileId === profileId) {
      renderQueue({ forceControlIds: changedControlIds });
    }
    showToast(`设置暂不可修改：${err.message || "未知错误"}`);
  }
}

function handleProfileSettingsChange({ profileId, changedKeys = [] }) {
  const effectiveSettings = profileSettingsClient.getEffectiveSettings(profileId);
  if (effectiveSettings) {
    state.profiles = state.profiles.map((profile) => (
      profile.id === profileId ? { ...profile, settings: effectiveSettings } : profile
    ));
  }
  if (state.selectedProfileId === profileId) {
    renderQueue({ forceControlIds: getControlIdsForSettingKeys(changedKeys) });
  }
  renderProfileSettingsTransactionPanel();
}

function handleProfileSettingsNotice({ profileId, transaction, context }) {
  if (state.selectedProfileId !== profileId) return;
  const messages = {
    "committed-superseded": "设置已保存，但随后又被其他页面修改。",
    satisfied: "当前服务端状态已满足，无需重复保存。",
    "explicit-failed": "设置保存失败，未改变其他待保存设置。",
    "profile-recreated": "账号设置已重建，旧页面中的待保存设置已终止。",
    "profile-missing": "账号已不存在，待保存设置已终止。",
    terminated: "已按你的选择结束原设置事务。",
  };
  if (transaction.status === "committed") {
    showToast(context.successMessage || "设置已保存。下一轮自动化循环生效。");
    renderQueue();
    return;
  }
  showToast(messages[transaction.status] || `设置事务已结束：${transaction.status}`);
}

async function sendProfileSettingsMutation(effect) {
  const token = await getLocalSessionToken();
  return await fetchProfileSettingsResponse(
    `/api/profiles/${encodeURIComponent(effect.profileId)}/settings`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-xjskp-session-token": token,
        "if-match": effect.ifMatch,
        "x-xjskp-settings-transaction-id": effect.transactionId,
      },
      body: JSON.stringify(effect.patch),
    },
  );
}

async function sendProfileSettingsReconcile(effect, { signal } = {}) {
  return await fetchProfileSettingsResponse(
    `/api/profiles/${encodeURIComponent(effect.profileId)}/settings`,
    { method: "GET", cache: "no-store", signal },
  );
}

async function fetchProfileSettingsResponse(path, init) {
  const response = await fetch(path, init);
  const text = await response.text();
  let data = {};
  if (text) data = JSON.parse(text);
  return { status: response.status, data };
}

async function initializeProfileSettingsProtocol() {
  try {
    await getLocalSessionToken(true);
  } catch {
    profileSettingsClient.setSessionProtocolVersion(null);
  }
}

async function reconcileCurrentProfileSettings() {
  const profileId = state.selectedProfileId;
  if (!profileId) return;
  await profileSettingsClient.manualReconcile(profileId);
  renderProfileSettingsTransactionPanel();
}

async function resolveCurrentSettingsConflict(decision) {
  const profileId = state.selectedProfileId;
  if (!profileId) return;
  const transaction = profileSettingsClient.getProfileState(profileId).inflightTransaction;
  if (!transaction) return;
  await profileSettingsClient.resolve(profileId, transaction.transactionId, decision);
  renderQueue();
  renderProfileSettingsTransactionPanel();
}

function getControlIdsForSettings(settings) {
  return getControlIdsForSettingKeys(Object.keys(settings));
}

function getControlIdsForSettingKeys(keys) {
  return keys
    .flatMap((key) => {
      const controlIds = PROFILE_SETTINGS_CONTROL_IDS[key];
      if (!controlIds) return [];
      // 单值（普通开关/输入）与数组（模式单选等复合控件）都要支持。
      return Array.isArray(controlIds) ? controlIds : [controlIds];
    })
    .filter(Boolean);
}

export {
  updateProfileSettings, handleProfileSettingsChange, handleProfileSettingsNotice, sendProfileSettingsMutation, sendProfileSettingsReconcile,
  fetchProfileSettingsResponse, initializeProfileSettingsProtocol, reconcileCurrentProfileSettings, resolveCurrentSettingsConflict, getControlIdsForSettings,
  getControlIdsForSettingKeys,
};
