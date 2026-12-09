// 控制台操作结果文案、待处理动作提示与经验保护恢复入口。
// 依赖由 app.js 统一注入（拆分前这些名字都是 app.js 的模块级绑定）。
let START_CONFIRM_POLL_ATTEMPTS, START_CONFIRM_POLL_INTERVAL_MS, beginRefreshGeneration,
  formatCompactDateTime, getProfileAutomationStopped, getProfileLastExit, getProfileRun, refreshAfterAction,
  renderTask, renderWizard, state, valueOrDash, wait;
export function setDeps(next) {
  ({
    START_CONFIRM_POLL_ATTEMPTS, START_CONFIRM_POLL_INTERVAL_MS, beginRefreshGeneration, formatCompactDateTime, getProfileAutomationStopped,
    getProfileLastExit, getProfileRun, refreshAfterAction, renderTask,
    renderWizard, state, valueOrDash, wait,
  } = next);
}

// 停止是「先把手上这条请求做完再停」：有在途请求时后端最多等 gracefulStopDrainMs（默认 30 秒，
// 见 work/system/process-manager-stop.mjs）。点停止后到停止返回的这段时间界面必须说明在收尾，
// 否则按钮一直灰着，用户会以为卡死。这里只是界面文案用的期望值，不改停止逻辑。
const STOP_PENDING_GRACE_MS = 30_000;

// 停止收尾提示：只在「点了停止、请求还没返回」时可见；停止返回后 pendingAction 被清空即消失。
// nowMs 由调用方传入，便于测试与同一渲染帧内保持一致。
function buildStopPendingHint(pending = state?.pendingAction, nowMs = Date.now()) {
  if (pending?.action !== "stop") return { visible: false, state: "progress", text: "" };
  const startedMs = Number(pending.startedAt);
  const elapsedMs = Number.isFinite(startedMs) ? Math.max(0, nowMs - startedMs) : 0;
  if (elapsedMs >= STOP_PENDING_GRACE_MS) {
    return { visible: true, state: "warning", text: "收尾超时，正在强制停止" };
  }
  return { visible: true, state: "progress", text: "正在收尾，最多约 30 秒" };
}

// 上次崩溃/强杀留下的在途请求：后端已按「结果未知、绝不重发」归档（work/automation-inflight.mjs），
// 界面要让用户看见「有一次请求结果未知，不会重发」，而不是悄悄吞掉。
function buildInflightRecoveryHint(recovery) {
  const count = Number(recovery?.count) || 0;
  if (count <= 0) return { visible: false, state: "warning", text: "" };
  const last = recovery?.last || {};
  const detail = [
    last.profileId ? `账号 ${last.profileId}` : "",
    last.iface ? `接口 ${last.iface}` : "",
    last.archivedAt ? `归档于 ${formatCompactDateTime(last.archivedAt)}` : "",
  ].filter(Boolean).join(" · ");
  const head = `上次中断时有 ${count} 条在途请求结果未知，已归档、不会重发`;
  return { visible: true, state: "warning", text: detail ? `${head}（最近一条：${detail}）` : head };
}

function isExperienceGuardRearmRecoverable(guardState) {
  if (!guardState) return false;
  if (guardState.invalid === true) {
    return false;
  }
  return guardState.breached === true;
}

function isExperienceGuardSettlementRecoveryAvailable(pendingSettlement) {
  if (!pendingSettlement?.requestId) return false;
  if (!["gs.usrLand.harvest", "gs.usrLand.harvestOneKey"].includes(String(pendingSettlement.iface || ""))) {
    return false;
  }
  return Boolean(pendingSettlement.actionEvidence?.land?.snapshot);
}

function isExperienceGuardLegacyRecoveryAvailable(pendingSettlement) {
  if (!pendingSettlement?.requestId) return false;
  const iface = String(pendingSettlement.iface || "");
  return ["gs.usrLand.harvest", "gs.usrLand.harvestOneKey"].includes(iface)
    || iface.startsWith("gs.orderFlower.finish")
    || iface === "gs.orderCustomer.finishOrder"
    || iface === "gs.orderPalace.finishOrder";
}

async function waitForStartOutcome(profileId, result = {}) {
  for (let attempt = 0; attempt < START_CONFIRM_POLL_ATTEMPTS; attempt++) {
    const run = getProfileRun(profileId);
    if (isRunReadyForFullRead(run)) return { state: "running", run };
    const lastExit = getProfileLastExit(profileId);
    if (lastExit?.startedAt === result?.startedAt) return { state: "exited", lastExit };
    if (attempt < START_CONFIRM_POLL_ATTEMPTS - 1) {
      await wait(START_CONFIRM_POLL_INTERVAL_MS);
    await refreshAfterAction({ refreshProfiles: true });
    }
  }
  return { state: "unknown" };
}

function isRunReadyForFullRead(run) {
  if (!run?.pid) return false;
  const garden = run.artifactCompletion?.garden;
  if (garden) return garden.complete === true;
  return run.startupState === "ready" || Boolean(run.readyAt);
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

function pendingActionText(pending = state.pendingAction) {
  switch (pending?.action) {
    case "start":
      return "正在启动…";
    case "stop":
      return "正在停止…";
    case "once":
      return "正在执行一轮…";
    case "orders":
      return "正在查询订单…";
    case "validate":
      return "正在验证账号…";
    default:
      return "正在处理…";
  }
}

function pendingActionToastText(action) {
  switch (action) {
    case "start":
      return "正在启动任务，约需 10 秒，请稍候…";
    case "stop":
      return "正在收尾，最多约 30 秒…";
    case "once":
      return "正在执行一轮，请稍候…";
    case "orders":
      return "正在查询订单，请稍候…";
    default:
      return "正在处理，请稍候…";
  }
}

function setPendingAction(action, profileId) {
  beginRefreshGeneration();
  // startedAt 供收尾提示判断是否已超过约 30 秒（超时文案改成「正在强制停止」）。
  state.pendingAction = { action, profileId, startedAt: Date.now() };
  renderWizard();
  renderTask();
}

function clearPendingAction(action, profileId) {
  if (state.pendingAction?.action !== action || state.pendingAction?.profileId !== profileId) return;
  state.pendingAction = null;
  renderWizard();
  renderTask();
}

export {
  isExperienceGuardRearmRecoverable, isExperienceGuardSettlementRecoveryAvailable, isExperienceGuardLegacyRecoveryAvailable, waitForStartOutcome, isRunReadyForFullRead,
  getStartOutcomeMessage, getStartFailureMessage, getActionResultMessage, formatRunActionFailure, getActionErrorMessage,
  formatValidationErrorMessage, pendingActionText, pendingActionToastText, setPendingAction, clearPendingAction,
  buildStopPendingHint, buildInflightRecoveryHint, STOP_PENDING_GRACE_MS,
};
