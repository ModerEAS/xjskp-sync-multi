// 控制台账号动作：导入/迁移/校验账号、重置凭据、删除账号、启停与遗留进程接管。
// 依赖由 app.js 统一注入（拆分前这些名字都是 app.js 的模块级绑定）。
let $, api, clearImportForm, clearPendingAction, clearSelectedProfileView, currentProfile,
  formatValidationErrorMessage, getActionErrorMessage, getActionResultMessage,
  getStartOutcomeMessage, loadProfileStatus, pendingActionToastText, refreshAfterAction,
  refreshAfterFailedAction, refreshAll, renderAll, renderWizard, setPendingAction,
  showToast, state, waitForStartOutcome;
export function setDeps(next) {
  ({
    $, api, clearImportForm, clearPendingAction,
    clearSelectedProfileView, currentProfile, formatValidationErrorMessage, getActionErrorMessage,
    getActionResultMessage, getStartOutcomeMessage, loadProfileStatus, pendingActionToastText,
    refreshAfterAction, refreshAfterFailedAction, refreshAll, renderAll,
    renderWizard, setPendingAction, showToast, state,
    waitForStartOutcome,
  } = next);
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
  await refreshAfterAction({ refreshProfiles: true });
  showToast("账号已导入，凭据完整后可先验证账号。");
}

async function migrateLegacyCredentials() {
  const data = await api("/api/migration/legacy-credentials", { method: "POST", body: {} });
  state.selectedProfileId = data.profile.id;
  state.validationError = null;
  await refreshAfterAction({ refreshProfiles: true });
  showToast("迁移完成，旧账号已写入绿色包账号档案。");
}

async function validateProfile() {
  const profile = currentProfile();
  if (!profile?.hasCredentials) {
    showToast("请先迁移或导入完整凭据。");
    return;
  }
  const actionProfileId = profile.id;
  try {
    setPendingAction("validate", actionProfileId);
    const data = await api(`/api/profiles/${encodeURIComponent(profile.id)}/validate`, {
      method: "POST",
      body: {},
    });
    state.selectedProfileId = data.profile.id;
    state.validationError = null;
    // 验证会补写 serverIdx，只刷 runtime 不会更新 state.profiles，
    // 启动按钮的 canRunNow 会一直是 false（必须整页刷新才恢复）。
    const refreshOk = await refreshAfterAction({ refreshProfiles: true });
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
  if (!confirm(`请先停止 ${profile.label} 并等待状态收敛。确认重置凭据？账号卡和设置会保留，启动前需要重新导入。`)) return;
  await api(`/api/profiles/${encodeURIComponent(profile.id)}/reset`, { method: "POST", body: {} });
  state.validationError = null;
  await refreshAfterAction({ refreshProfiles: true });
  showToast("凭据已重置。");
}

async function deleteCurrentProfile() {
  const profile = currentProfile();
  if (!profile) {
    showToast("请先选择账号。");
    return;
  }
  const confirmed = confirm(
    `确定删除账号“${profile.label || profile.id}”？\n\n`
    + "日志/状态会归档到 runtime/system/account-delete/ 可人工找回；正在运行的任务会被先停止。",
  );
  if (!confirmed) return;
  try {
    await api(`/api/profiles/${encodeURIComponent(profile.id)}/delete`, {
      method: "POST",
      body: { confirm: true },
    });
    if (state.selectedProfileId === profile.id) {
      state.selectedProfileId = null;
      clearSelectedProfileView();
    }
    state.validationError = null;
    await refreshAfterAction({ refreshProfiles: true });
    showToast("账号已删除，日志/状态已归档到 runtime/system/account-delete/。");
  } catch (err) {
    showToast(err?.message || "删除失败");
  }
}

async function runProfileAction(action) {
  const profile = currentProfile();
  if (!profile?.hasCredentials) {
    showToast("请先迁移或导入完整凭据。");
    return;
  }
  const actionProfileId = profile.id;
  try {
    setPendingAction(action, actionProfileId);
    // 启动实测需要 6~12 秒；pending 期间按钮全灰，必须给出明确进度文案，避免用户以为卡死。
    showToast(pendingActionToastText(action));
    const result = await api(`/api/profiles/${encodeURIComponent(actionProfileId)}/${action}`, {
      method: "POST",
      body: {},
    });
    const refreshOk = await refreshAfterAction();
    if (action === "start") {
      const outcome = await waitForStartOutcome(actionProfileId, result);
      if (outcome.state === "running" && state.selectedProfileId === actionProfileId) {
        const loaded = await loadProfileStatus(actionProfileId, { trigger: "first-complete" });
        if (loaded) renderAll();
      }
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

async function closeSystem() {
  if (!confirm("关闭本地控制台服务？正在运行的托管任务会先停止。")) return;
  await api("/api/system/stop", { method: "POST", body: {} });
  showToast("控制台正在关闭。");
}

async function stopLegacy() {
  const result = await api("/api/system/stop-legacy", { method: "POST", body: {} });
  await refreshAll({ fullReadReason: null });
  showToast(result.stopped ? `已停止 ${result.count || 0} 个旧进程。` : "未发现需要停止的旧进程。");
}

async function takeoverLegacy() {
  await stopLegacy();
  await runProfileAction("start");
}

export {
  importProfile, migrateLegacyCredentials, validateProfile, resetCredentials, deleteCurrentProfile,
  runProfileAction, closeSystem, stopLegacy, takeoverLegacy,
};
