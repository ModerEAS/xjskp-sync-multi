// 控制台事件接线：顶栏按钮、队列标签页与队列控件输入草稿（模块求值阶段注册）。

export function wireEvents(deps) {
  const {
    $, QUEUE_TAB_KEYS, QUEUE_VALUE_CONTROL_IDS, cancelAlipayLogin,
    checkGameVersion, closeSystem, currentProfile, deleteCurrentProfile,
    guarded, guardedRefreshAll, importProfile, loadCurrentProfileTeamOrders,
    migrateLegacyCredentials, on, queueControlDrafts, reconcileCurrentProfileSettings,
    renderQueue, renderTeamOrders, resetCredentials, resolveCurrentSettingsConflict,
    runProfileAction, saveAllowedHosts, startAlipayLogin, state,
    stopLegacy, syncGameData, takeoverLegacy, toggleActionLogChecks,
    toggleRemoteAccessPanel, validateProfile,
  } = deps;

on("refreshButton", "click", () => guardedRefreshAll({ fullReadReason: "manual-refresh" }));
on("remoteAccessButton", "click", toggleRemoteAccessPanel);
on("saveAllowedHostsButton", "click", () => guarded(saveAllowedHosts));
on("reloadProfilesButton", "click", () => guardedRefreshAll({ fullReadReason: "manual-refresh" }));
on("openImportButton", "click", () => $("importDialog").showModal());
on("closeImportButton", "click", () => $("importDialog").close());
on("importButton", "click", () => guarded(importProfile));
on("migrateLegacyButton", "click", () => guarded(migrateLegacyCredentials));
on("validateProfileButton", "click", () => guarded(validateProfile));
on("alipayLoginButton", "click", () => guarded(startAlipayLogin));
on("closeAlipayLoginButton", "click", () => guarded(cancelAlipayLogin));
on("cancelAlipayLoginButton", "click", () => guarded(cancelAlipayLogin));
on("retryAlipayLoginButton", "click", () => guarded(startAlipayLogin));
$("alipayLoginDialog").addEventListener("close", () => {
  if (state.alipayLogin.sessionId) guarded(cancelAlipayLogin);
});
$("alipayLoginQr").addEventListener("error", () => {
  $("alipayLoginQr").hidden = true;
  $("alipayLoginPlaceholder").hidden = false;
  $("alipayLoginPlaceholder").textContent = "二维码加载失败，稍后自动重试…";
});
$("alipayLoginQr").addEventListener("load", () => {
  $("alipayLoginQr").hidden = false;
  $("alipayLoginPlaceholder").hidden = true;
});
on("actionLogToggleChecks", "change", () => toggleActionLogChecks());
on("resetCredentialsButton", "click", () => guarded(resetCredentials));
on("deleteProfileButton", "click", () => guarded(deleteCurrentProfile));
on("startButton", "click", () => guarded(() => runProfileAction("start")));
on("stopButton", "click", () => guarded(() => runProfileAction("stop")));
on("onceButton", "click", () => guarded(() => runProfileAction("once")));
on("ordersButton", "click", () => guarded(() => runProfileAction("orders")));
on("checkGameVersionButton", "click", () => guarded(checkGameVersion));
on("syncGameDataButton", "click", () => guarded(syncGameData));
on("closeSystemButton", "click", () => guarded(closeSystem));
on("stopLegacyButton", "click", () => guarded(stopLegacy));
on("takeoverButton", "click", () => guarded(takeoverLegacy));
on("settingsReconcileButton", "click", () => guarded(reconcileCurrentProfileSettings));
on("settingsAdoptCurrentButton", "click", () => guarded(() => resolveCurrentSettingsConflict("adopt-current")));
on("settingsReapplyButton", "click", () => guarded(() => resolveCurrentSettingsConflict("reapply")));

document.querySelectorAll("[data-queue-tab]").forEach((button) => {
  button.addEventListener("click", () => {
    const nextTab = QUEUE_TAB_KEYS.has(button.dataset.queueTab) ? button.dataset.queueTab : "common";
    if (state.queueTab === nextTab) return;
    state.queueTab = nextTab;
    renderQueue();
    if (nextTab === "team-orders") {
      renderTeamOrders();
      guarded(loadCurrentProfileTeamOrders, { silent: true }).catch(() => {});
    }
  });
});

document.addEventListener("input", (event) => {
  const controlId = event.target?.id;
  if (!QUEUE_VALUE_CONTROL_IDS.has(controlId)) return;
  queueControlDrafts.set(controlId, {
    profileId: currentProfile()?.id || null,
  });
});
}
