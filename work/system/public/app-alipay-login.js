// 控制台扫码登录：状态文案、二维码渲染、轮询与取消（轮询常量仍留在 app.js 以避免 TDZ）。
// 依赖由 app.js 统一注入（拆分前这些名字都是 app.js 的模块级绑定）。
let $, ALIPAY_LOGIN_POLL_MS, ALIPAY_LOGIN_TERMINAL_PHASES, api, currentProfile, guarded,
  refreshAfterAction, showToast, state, validateProfile;
export function setDeps(next) {
  ({
    $, ALIPAY_LOGIN_POLL_MS, ALIPAY_LOGIN_TERMINAL_PHASES, api,
    currentProfile, guarded, refreshAfterAction, showToast,
    state, validateProfile,
  } = next);
}

function alipayLoginStatusCopy(phase) {
  switch (phase) {
    case "opening":
      return "正在打开登录页…";
    case "waiting-scan":
      return "请用手机支付宝扫一扫二维码";
    case "capturing":
      return "已扫码，正在读取凭据…";
    case "success":
      return "凭据已更新";
    case "failed":
      return "扫码登录失败";
    case "expired":
      return "等待扫码超时";
    case "canceled":
      return "已取消扫码登录";
    case "idle":
      return "扫码登录会话已结束";
    default:
      return "处理中…";
  }
}

function stopAlipayLoginPolling() {
  if (state.alipayLogin.timer) {
    clearTimeout(state.alipayLogin.timer);
    state.alipayLogin.timer = null;
  }
}

function scheduleAlipayLoginPoll(delay = ALIPAY_LOGIN_POLL_MS) {
  stopAlipayLoginPolling();
  if (!state.alipayLogin.sessionId) return;
  state.alipayLogin.timer = setTimeout(() => {
    pollAlipayLogin().catch(() => {});
  }, delay);
}

function renderAlipayLoginQr(data) {
  const img = $("alipayLoginQr");
  const placeholder = $("alipayLoginPlaceholder");
  const qrReady = Boolean(data?.hasQr) && ["waiting-scan", "capturing"].includes(data?.phase);
  if (!qrReady) {
    if (!data?.hasQr) {
      placeholder.hidden = false;
      placeholder.textContent = data?.phase === "opening" ? "正在打开登录页…" : "等待二维码…";
      img.hidden = true;
    }
    return;
  }
  if (data.qrVersion && data.qrVersion !== state.alipayLogin.lastQrVersion) {
    state.alipayLogin.lastQrVersion = data.qrVersion;
    img.src = `/api/alipay-login/qr?session=${encodeURIComponent(state.alipayLogin.sessionId)}&v=${data.qrVersion}`;
    img.hidden = false;
    placeholder.hidden = true;
  }
}

function renderAlipayLogin(data) {
  const status = $("alipayLoginStatus");
  const phase = data?.phase || "idle";
  status.dataset.state = phase === "success"
    ? "ok"
    : (phase === "failed" || phase === "expired" ? "error" : "pending");
  status.textContent = data?.message || alipayLoginStatusCopy(phase);
  $("retryAlipayLoginButton").hidden = !ALIPAY_LOGIN_TERMINAL_PHASES.has(phase)
    || phase === "success"
    || phase === "idle";
  renderAlipayLoginQr(data);
}

async function startAlipayLogin() {
  const profile = currentProfile();
  stopAlipayLoginPolling();
  state.alipayLogin.lastQrVersion = null;
  $("alipayLoginQr").hidden = true;
  $("alipayLoginQr").removeAttribute("src");
  $("alipayLoginPlaceholder").hidden = false;
  $("alipayLoginPlaceholder").textContent = "正在打开登录页…";
  $("retryAlipayLoginButton").hidden = true;
  renderAlipayLogin({ phase: "opening", message: alipayLoginStatusCopy("opening") });
  if (!$("alipayLoginDialog").open) $("alipayLoginDialog").showModal();

  const data = await api("/api/alipay-login/start", {
    method: "POST",
    body: { profileId: profile?.id || null, force: true },
  });
  state.alipayLogin.sessionId = data.sessionId;
  renderAlipayLogin(data);
  scheduleAlipayLoginPoll();
}

async function pollAlipayLogin() {
  const sessionId = state.alipayLogin.sessionId;
  if (!sessionId) return;
  let data;
  try {
    data = await api(`/api/alipay-login/status?session=${encodeURIComponent(sessionId)}`);
  } catch (err) {
    stopAlipayLoginPolling();
    renderAlipayLogin({ phase: "failed", message: err?.message || "读取扫码状态失败" });
    return;
  }
  if (state.alipayLogin.sessionId !== sessionId) return;
  renderAlipayLogin(data);
  if (data.phase === "success") {
    stopAlipayLoginPolling();
    state.alipayLogin.sessionId = null;
    if (data.profile?.id) state.selectedProfileId = data.profile.id;
    state.validationError = null;
    if ($("alipayLoginDialog").open) $("alipayLoginDialog").close();
    await refreshAfterAction({ refreshProfiles: true });
    // 扫码只读到部分字段时不能对外宣称“成功”：缺 BABI_TOKEN / OPEN_ID 的账号按钮全禁、无法启动。
    const missingCredentialFields = data.credentialSummary?.missingFields || [];
    if (missingCredentialFields.length) {
      showToast(`凭据已写入，但缺少 ${missingCredentialFields.join(" / ")}，账号无法启动，请先补齐凭据`);
      return;
    }
    showToast(`扫码登录成功：${data.profile?.label || "凭据已更新"}，正在验证账号…`);
    guarded(validateProfile);
    return;
  }
  if (ALIPAY_LOGIN_TERMINAL_PHASES.has(data.phase)) {
    stopAlipayLoginPolling();
    state.alipayLogin.sessionId = null;
    return;
  }
  scheduleAlipayLoginPoll();
}

async function cancelAlipayLogin() {
  const sessionId = state.alipayLogin.sessionId;
  stopAlipayLoginPolling();
  state.alipayLogin.sessionId = null;
  if ($("alipayLoginDialog").open) $("alipayLoginDialog").close();
  if (!sessionId) return;
  await api("/api/alipay-login/cancel", { method: "POST", body: { sessionId } }).catch(() => {});
}

export {
  alipayLoginStatusCopy, stopAlipayLoginPolling, scheduleAlipayLoginPoll, renderAlipayLoginQr, renderAlipayLogin,
  startAlipayLogin, pollAlipayLogin, cancelAlipayLogin,
};
