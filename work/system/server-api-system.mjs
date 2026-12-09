// 系统域 API：游戏版本/数据同步、系统设置、服务停止。
import { NOT_HANDLED, sendJson, validateSystemSettingsInput } from "./server-helpers.mjs";

export async function apiSystem(ctx, req, res, url) {
  const {
    gameVersionService,
    gameVersionScheduler,
    systemSettingsStore,
    runner,
    gameDataSyncService,
    requestGuard,
  } = ctx;

  if (req.method === "GET" && url.pathname === "/api/system/game-version") {
    sendJson(res, 200, await ctx.getGameVersionStatus());
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/system/game-version/check") {
    const body = await requestGuard.readJsonBody(req);
    const profileId = String(body?.profileId || "");
    if (!/^[A-Za-z0-9_-]+$/.test(profileId)) {
      const error = new Error("请选择用于检查游戏官方版本的账号");
      error.statusCode = 400;
      error.code = "INVALID_PROFILE_ID";
      throw error;
    }
    sendJson(res, 200, {
      ...await gameVersionService.check(profileId),
      schedule: gameVersionScheduler.getStatus?.() || null,
    });
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/system/game-data/sync") {
    const body = await requestGuard.readJsonBody(req);
    const profileId = String(body?.profileId || "");
    if (!/^[A-Za-z0-9_-]+$/.test(profileId)) {
      const error = new Error("请选择用于同步游戏代码和数据的账号");
      error.statusCode = 400;
      error.code = "INVALID_PROFILE_ID";
      throw error;
    }
    const result = await gameDataSyncService.sync(profileId);
    sendJson(res, 200, {
      data: {
        ...await gameDataSyncService.getStatus(),
        previousVersion: result.previousDataVersion || null,
        previousCodeVersion: result.previousCodeVersion || null,
        activeCodeVersion: result.activeCodeVersion || null,
        codeCompatibilityStatus: result.codeCompatibilityStatus || null,
        loaderCount: result.loaderCount ?? null,
      },
      codeUpdated: Boolean(
        result.activeCodeVersion
        && result.activeCodeVersion !== result.previousCodeVersion
      ),
    });
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/system/settings") {
    sendJson(res, 200, await systemSettingsStore.read());
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/system/settings") {
    const body = await requestGuard.readJsonBody(req);
    const settings = validateSystemSettingsInput(body);
    await systemSettingsStore.write(settings);
    requestGuard.setAllowedHosts(settings.allowedHosts);
    sendJson(res, 200, settings);
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/system/stop") {
    const body = await requestGuard.readJsonBody(req);
    if (body.instanceId && body.instanceId !== ctx.serverIdentity?.instanceId) {
      const error = new Error("The requested server instance is no longer the current owner");
      error.statusCode = 409;
      error.code = "SYSTEM_SERVER_INSTANCE_MISMATCH";
      throw error;
    }
    const result = await runner.stop(null);
    ctx.shutdownRunnerStopped = true;
    sendJson(res, 200, result);
    setTimeout(() => ctx.close({ stopRunner: false }).catch(() => {}), 50);
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/system/stop-legacy") {
    const result = runner.stopLegacy
      ? await runner.stopLegacy()
      : { stopped: false, reason: "unsupported" };
    sendJson(res, 200, result);
    return;
  }

  return NOT_HANDLED;
}

