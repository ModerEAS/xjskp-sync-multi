// 支付宝登录 API：扫码登录的启动/状态/二维码/取消。
import { NOT_HANDLED, isRunnerProfileActive, sendBuffer, sendJson, validateCanonicalProfileId } from "./server-helpers.mjs";

export async function apiAlipayLogin(ctx, req, res, url) {
  const {
    profileStore,
    runner,
    alipayLoginService,
    requestGuard,
  } = ctx;

  if (url.pathname === "/api/alipay-login/start" && req.method === "POST") {
    const body = await requestGuard.readJsonBody(req);
    const rawProfileId = typeof body?.profileId === "string" ? body.profileId.trim() : "";
    const validatedProfileId = rawProfileId ? validateCanonicalProfileId(rawProfileId) : null;
    const profileId = validatedProfileId
      ? (ctx.privacyRedactor?.resolveProfileId(validatedProfileId) || validatedProfileId)
      : null;
    if (profileId) {
      await profileStore.getProfile(profileId);
      if (await isRunnerProfileActive(runner, profileId)) {
        const error = new Error("请先停止该账号的自动化任务，再重新扫码登录");
        error.code = "ALIPAY_LOGIN_PROFILE_RUNNING";
        error.statusCode = 409;
        throw error;
      }
    }
    sendJson(res, 200, await alipayLoginService.start({
      profileId,
      force: body?.force !== false,
    }));
    return;
  }

  if (url.pathname === "/api/alipay-login/status" && req.method === "GET") {
    sendJson(res, 200, await alipayLoginService.status({
      sessionId: url.searchParams.get("session") || null,
    }));
    return;
  }

  if (url.pathname === "/api/alipay-login/qr" && req.method === "GET") {
    const png = await alipayLoginService.readQr({
      sessionId: url.searchParams.get("session") || null,
    });
    if (!png) {
      sendJson(res, 404, { error: "ALIPAY_LOGIN_QR_NOT_READY", message: "二维码尚未就绪" });
      return;
    }
    sendBuffer(res, 200, png, "image/png");
    return;
  }

  if (url.pathname === "/api/alipay-login/cancel" && req.method === "POST") {
    const body = await requestGuard.readJsonBody(req);
    sendJson(res, 200, await alipayLoginService.cancel({
      sessionId: body?.sessionId || url.searchParams.get("session") || null,
    }));
    return;
  }

  return NOT_HANDLED;
}

