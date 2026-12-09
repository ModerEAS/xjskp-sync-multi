// 控制台整体渲染与队列渲染：运行时/账号/向导/任务/摘要投影。
import { buildGameVersionView } from "./game-version-view.js";
// 依赖由 app.js 统一注入（拆分前这些名字都是 app.js 的模块级绑定）。
let QUEUE_TAB_KEYS, QUEUE_VALUE_CONTROL_IDS, applyProfileSettingsControlStates,
  beginRefreshGeneration, buildCyclicNoteQueueView, buildInflightRecoveryHint,
  buildOrdinaryResidentSlotsView, buildQueueDashboardView, buildStopPendingHint,
  clearSelectedProfileView, currentProfile, currentProfileRun,
  findQueueRow, formatCompactDateTime, formatDateTime, formatFullReadTrigger,
  formatWanNumber, getCurrentStatusStaleInfo, getLoginStopInfo, getProfileRunBadge, guarded,
  keyedCollections, loadCurrentProfileTeamOrders, loadProfileStatus, modeText,
  pendingActionText, queueCollections, queueControlDrafts, queueDashboard,
  renderAccountLevelSummary, renderActionLog, renderArtifactLinks,
  renderProfileSettingsTransactionPanel, renderTeamOrders, state, upperDashboard,
  valueOrDash;
// 上次渲染的账号 id（原 app.js 模块级 let）：只有本模块的 renderQueue 读改。
let lastQueueProfileId = null;
export function setDeps(next) {
  ({
    QUEUE_TAB_KEYS, QUEUE_VALUE_CONTROL_IDS, applyProfileSettingsControlStates, beginRefreshGeneration,
    buildCyclicNoteQueueView, buildInflightRecoveryHint, buildOrdinaryResidentSlotsView,
    buildQueueDashboardView, buildStopPendingHint, clearSelectedProfileView,
    currentProfile, currentProfileRun, findQueueRow, formatCompactDateTime,
    formatDateTime, formatFullReadTrigger, formatWanNumber, getCurrentStatusStaleInfo,
    getLoginStopInfo, getProfileRunBadge, guarded, keyedCollections,
    loadCurrentProfileTeamOrders, loadProfileStatus, modeText, pendingActionText,
    queueCollections, queueControlDrafts, queueDashboard, renderAccountLevelSummary,
    renderActionLog, renderArtifactLinks, renderProfileSettingsTransactionPanel, renderTeamOrders,
    state, upperDashboard, valueOrDash,
  } = next);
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
  renderActionLog();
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
  const view = buildGameVersionView({
    version: state.gameVersion,
    profile: currentProfile(),
    runtime: state.runtime,
    pendingAction: state.pendingAction,
    versionCheckPending: state.versionCheckPending,
    syncPending: state.gameDataSyncPending,
  });
  if (state.gameDataSyncFeedback) view.feedback = state.gameDataSyncFeedback;
  upperDashboard.renderGameVersion(view);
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
  if (state.queueTab === "team-orders") {
    guarded(loadCurrentProfileTeamOrders, { silent: true }).catch(() => {});
  }
  guarded(async () => {
    const loaded = await loadProfileStatus(profileId, {
      generation,
      trigger: "account-switch",
    });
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
  const pendingText = actionPending && state.pendingAction?.profileId === profile?.id
    ? pendingActionText(state.pendingAction)
    : "";
  const canRunNow = canOperate && !currentRun && Boolean(profile?.serverIdx);
  const canRunOnceNow = canOperate && !currentRun && Boolean(profile?.serverIdx);
  const canRunOrdersNow = canOperate && !currentRun && Boolean(profile?.serverIdx);

  upperDashboard.renderTask({
    profileName: profile ? profile.label || profile.id : "未选择账号",
    profileId: profile?.id || "",
    hasProfile: Boolean(profile),
    mode: pendingText || (currentRun ? modeText(currentRun.mode) : "待命"),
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
    deleteDisabled: !profile || Boolean(state.pendingAction),
    // 停止收尾提示：点停止到停止返回之间说明「正在收尾，最多约 30 秒」，
    // 超过 30 秒改成「收尾超时，正在强制停止」；停止返回后 pendingAction 清空即消失。
    stopHint: buildStopPendingHint(state.pendingAction, Date.now()),
    // 上次崩溃/强杀遗留的在途请求（/api/runtime 已有数据）：只做显示，不重发。
    inflightHint: buildInflightRecoveryHint(state.runtime?.inflightRecovery),
  });
}

function renderSummary() {
  const summary = state.status;
  const staleStatus = getCurrentStatusStaleInfo();
  const loginStopInfo = getLoginStopInfo();
  const hasCredentials = Boolean(currentProfile()?.hasCredentials);
  const transportState = state.runtimeTransport?.state;
  const transportUnavailable = transportState === "offline";
  const transportRecovering = transportState === "recovering";
  const readLabel = formatFullReadTrigger(state.statusReadMeta?.trigger);
  const loadedLabel = summary?.updatedAt
    ? `已刷新${readLabel ? `（${readLabel}）` : ""}`
    : "暂无状态";
  upperDashboard.renderSummary({
    statusLabel: transportUnavailable
      ? "状态不再实时"
      : staleStatus
      ? "最近状态早于本次启动/退出，查看日志"
      : loadedLabel,
    statusValue: transportUnavailable
      ? (state.runtimeTransport?.lastError || "轻量状态读取失败")
      : !staleStatus && summary?.updatedAt ? formatDateTime(summary.updatedAt) : "",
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
        value: transportUnavailable
          ? "状态不再实时"
          : transportRecovering
            ? "状态已恢复，校正中"
            : staleStatus ? "状态过期" : summary?.updatedAt ? "已刷新" : "暂无状态",
        state: transportUnavailable || transportRecovering
          ? "warn"
          : staleStatus ? "warn" : summary?.updatedAt ? "ok" : "warn",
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
  applyProfileSettingsControlStates();
  renderProfileSettingsTransactionPanel();
}

export {
  renderAll, renderRuntime, renderGameVersion, renderLegacyBanner, renderProfiles,
  selectProfileFromCard, renderWizard, renderTask, renderSummary, renderQueue,
};
