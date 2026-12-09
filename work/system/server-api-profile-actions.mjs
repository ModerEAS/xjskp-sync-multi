// 账号子路由 API：设置、启停、验证、重置、删除、状态、日志。
import path from "node:path";
import { readProfileActionLog } from "./action-log-service.mjs";
import { PROFILE_SETTINGS_PROTOCOL_VERSION } from "./profile-settings-protocol.mjs";
import { completeProfileSettingsMutation, prepareProfileSettingsMutationEnvelope } from "./profile-settings-service.mjs";
import { NOT_HANDLED, VALIDATION_MISSING_SERVER_MESSAGE, buildProfileStatusRevision, requestEtagMatches, resolveWithinRoot, sendJson, sendNotModified, sendProfileSettingsResult, withTimeout } from "./server-helpers.mjs";
import { buildProfileStatusProjection } from "./status-projection.mjs";
import { listLogFiles, readJsonFileSafe, readLogFile } from "./status-store.mjs";
import { buildProfileStatusSummary } from "./status-summary.mjs";

export async function apiProfileSettings(ctx, req, res, url, profileId, action) {
  const {
    accountResetService,
    profileSettingsService,
    requestGuard,
  } = ctx;

  if (req.method === "GET" && action === "settings") {
    await accountResetService.assertProfileReady(profileId);
    sendProfileSettingsResult(
      res,
      await profileSettingsService.readCommitted(profileId),
    );
    return;
  }

  if (req.method === "POST" && action === "settings") {
    const envelope = prepareProfileSettingsMutationEnvelope({
      profileId,
      ifMatch: req.headers["if-match"],
      transactionId: req.headers["x-xjskp-settings-transaction-id"],
    });
    if (!envelope.ok) {
      sendProfileSettingsResult(res, envelope.result);
      return;
    }
    const body = await requestGuard.readJsonBody(req);
    const completed = completeProfileSettingsMutation(envelope.envelope, body);
    if (!completed.ok) {
      sendProfileSettingsResult(res, completed.result);
      return;
    }
    sendProfileSettingsResult(
      res,
      await profileSettingsService.mutatePrepared(completed.prepared),
    );
    return;
  }

  return NOT_HANDLED;
}

export async function apiProfileActions(ctx, req, res, url, profileId, action) {
  const {
    runner,
  } = ctx;

  if (req.method === "POST" && action === "start") {
    sendJson(res, 200, await ctx.runProfileAutomation(profileId, "loop"));
    return;
  }

  if (req.method === "POST" && action === "stop") {
    sendJson(res, 200, await runner.stop(profileId));
    return;
  }

  if (req.method === "POST" && action === "once") {
    sendJson(res, 200, await ctx.runProfileAutomation(profileId, "once"));
    return;
  }

  if (req.method === "POST" && action === "orders") {
    sendJson(res, 200, await ctx.runProfileAutomation(profileId, "orders"));
    return;
  }

  return NOT_HANDLED;
}

export async function apiProfileValidate(ctx, req, res, url, profileId, action) {
  const {
    profileStore,
    profileSettingsService,
  } = ctx;

  if (req.method === "POST" && action === "validate") {
    const result = await ctx.runProfileAutomation(profileId, "orders", {
      requireServer: false,
      assertRunnableSession: false,
    });
    const failure = await ctx.buildValidationFailure(profileId, result);
    if (failure) {
      const committed = await profileSettingsService.readCommitted(profileId);
      if (committed.statusCode !== 200) {
        sendProfileSettingsResult(res, committed);
        return;
      }
      sendJson(res, failure.statusCode, {
        valid: false,
        settingsProtocolVersion: PROFILE_SETTINGS_PROTOCOL_VERSION,
        profile: committed.body.profile,
        result,
        ...failure.body,
      });
      return;
    }
    const serverInfo = await ctx.readValidatedServerInfo(profileId);
    const valid = serverInfo?.serverIdx != null;
    const updatedProfile = valid && profileStore.markValidated
      ? await profileStore.markValidated(profileId, undefined, serverInfo)
      : await profileStore.getProfile(profileId);
    const committed = await profileSettingsService.readCommitted(updatedProfile.id);
    if (committed.statusCode !== 200) {
      sendProfileSettingsResult(res, committed);
      return;
    }
    sendJson(res, valid ? 200 : 422, {
      valid,
      settingsProtocolVersion: PROFILE_SETTINGS_PROTOCOL_VERSION,
      profile: committed.body.profile,
      result,
      ...(valid ? {} : { error: "MISSING_ACCOUNT_SERVER", message: VALIDATION_MISSING_SERVER_MESSAGE }),
    });
    return;
  }

  return NOT_HANDLED;
}

export async function apiProfileReset(ctx, req, res, url, profileId, action) {
  const {
    profileStore,
    accountResetService,
    profileOperationCoordinator,
    profileSettingsService,
  } = ctx;

  if (req.method === "POST" && action === "reset") {
    if (!profileStore.resetCredentials || !accountResetService) {
      sendJson(res, 501, { error: "NOT_SUPPORTED", message: "Profile reset is not supported by this store" });
      return;
    }
    const result = await profileOperationCoordinator.runCanonical(profileId, async () => {
      try {
        await profileStore.getProfile(profileId);
      } catch (error) {
        if (error?.code === "ENOENT") {
          error.statusCode = 404;
          error.code = "PROFILE_NOT_FOUND";
        }
        throw error;
      }
      const resetPlan = await accountResetService.plan([profileId]);
      return await accountResetService.execute(resetPlan, {
        validateQuiescent: async (plan) => ctx.assertProfileResetQuiescent(profileId, plan),
      });
    });
    const committed = await profileSettingsService.readCommitted(profileId);
    if (committed.statusCode !== 200) {
      sendProfileSettingsResult(res, committed);
      return;
    }
    sendJson(res, 200, {
      resetState: "credentials-cleared",
      operationId: result.operationId,
      artifactActions: result.targets,
      settingsProtocolVersion: PROFILE_SETTINGS_PROTOCOL_VERSION,
      profile: committed.body.profile,
    });
    return;
  }

  return NOT_HANDLED;
}

export async function apiProfileDelete(ctx, req, res, url, profileId, action) {
  const {
    profileStore,
    accountResetService,
    accountDeleteService,
    deleteOperationTimeoutMs,
    profileOperationCoordinator,
    runner,
    requestGuard,
  } = ctx;

  if (req.method === "POST" && action === "delete") {
    const body = await requestGuard.readJsonBody(req);
    if (body?.confirm !== true) {
      sendJson(res, 400, {
        error: "PROFILE_DELETE_CONFIRMATION_REQUIRED",
        message: "删除账号需要确认（confirm: true）",
      });
      return;
    }
    if (!profileStore.deleteProfile || !accountDeleteService) {
      sendJson(res, 501, {
        error: "NOT_SUPPORTED",
        message: "Profile deletion is not supported by this store",
      });
      return;
    }
    await accountResetService.assertProfileReady(profileId);
    try {
      await profileStore.getProfile(profileId);
    } catch (error) {
      if (error?.code === "ENOENT" || error?.code === "PROFILE_NOT_FOUND") {
        error.statusCode = 404;
        error.code = "PROFILE_NOT_FOUND";
      }
      throw error;
    }
    // 必须在进入 profileOperationCoordinator 之前停止任务：runner.stop 内部会经
    // recoveryCoordinator 回调 handleRecoveryEvent("stop")，后者再次进入同一个
    // profile 的串行队列（process-manager stopDesiredRun → profile-start-coordination
    // runForProfile → runCanonical）。若在队列内调用就会自锁，删除请求永不返回，
    // 且共用同一队列的 GET /api/profiles 一起卡死。
    await ctx.stopProfileForDelete(profileId);
    const result = await withTimeout(
      profileOperationCoordinator.runCanonical(profileId, async () => {
        await ctx.waitForProfileDeleteQuiescence(profileId);
        const deletePlan = await accountDeleteService.plan([profileId]);
        return await accountDeleteService.execute(deletePlan, {
          validateQuiescent: async (plan) => ctx.assertProfileDeleteQuiescent(profileId, plan),
        });
      }),
      deleteOperationTimeoutMs,
      () => ctx.profileDeleteOperationTimeoutError(),
    );
    sendJson(res, 200, {
      deleted: true,
      profileId,
      operationId: result.operationId,
      archivePath: result.targets?.[0]?.archivePath || null,
    });
    return;
  }

  return NOT_HANDLED;
}

export async function apiProfileTeamOrders(ctx, req, res, url, profileId, action) {
  if (req.method === "GET" && action === "team-orders") {
    sendJson(res, 200, await ctx.listProfileTeamOrderArtifacts(profileId, {
      page: url.searchParams.get("page"),
      pageSize: url.searchParams.get("pageSize"),
    }));
    return;
  }

  return NOT_HANDLED;
}

export async function apiProfileStatus(ctx, req, res, url, profileId, action) {
  const {
    runtimeDir,
  } = ctx;

  if (req.method === "GET" && action === "status") {
    const statusDir = resolveWithinRoot(runtimeDir, "status", profileId);
    const logDir = resolveWithinRoot(runtimeDir, "logs", profileId);
    const gardenStatusPath = path.join(statusDir, "garden-status.json");
    const orderStatusPath = path.join(statusDir, "order-status.json");
    const full = url.searchParams.get("full") === "1";
    if (!full) {
      const revision = await buildProfileStatusRevision({
        profileId,
        gardenStatusPath,
        orderStatusPath,
      });
      const etag = `"${revision}"`;
      if (requestEtagMatches(req.headers["if-none-match"], etag)) {
        sendNotModified(res, etag);
        return;
      }
      const [gardenStatus, orderStatus] = await Promise.all([
        readJsonFileSafe(gardenStatusPath),
        readJsonFileSafe(orderStatusPath),
      ]);
      const summary = buildProfileStatusSummary({
        profileId,
        statusDir,
        logDir,
        gardenStatus,
        orderStatus,
        logs: [],
      });
      const projection = buildProfileStatusProjection({ gardenStatus, orderStatus });
      sendJson(res, 200, { summary, projection, revision }, { etag });
      return;
    }
    const [gardenStatus, orderStatus] = await Promise.all([
      readJsonFileSafe(gardenStatusPath),
      readJsonFileSafe(orderStatusPath),
    ]);
    const logs = await listLogFiles(logDir, { limit: 8 });
    const summary = buildProfileStatusSummary({
      profileId,
      statusDir,
      logDir,
      gardenStatus,
      orderStatus,
      logs,
    });
    const projection = buildProfileStatusProjection({ gardenStatus, orderStatus });
    const revision = await buildProfileStatusRevision({
      profileId,
      gardenStatusPath,
      orderStatusPath,
    });
    sendJson(res, 200, {
      summary,
      projection,
      revision,
      gardenStatus,
      orderStatus,
      logs,
      readMeta: {
        full: true,
        trigger: url.searchParams.get("trigger") || "unknown",
        generation: url.searchParams.get("generation") || null,
        source: "local-runtime-artifacts",
      },
    });
    return;
  }

  return NOT_HANDLED;
}

export async function apiProfileLogs(ctx, req, res, url, profileId, action) {
  const {
    runtimeDir,
  } = ctx;

  if (req.method === "GET" && action === "logs") {
    const logDir = resolveWithinRoot(runtimeDir, "logs", profileId);
    const name = url.searchParams.get("name");
    if (name) {
      sendJson(res, 200, { log: await readLogFile(logDir, name) });
    } else {
      sendJson(res, 200, { logs: await listLogFiles(logDir) });
    }
    return;
  }

  // 操作日志：只读解析最近的自动化日志，给人看的执行时间线。
  if (req.method === "GET" && action === "action-log") {
    const logDir = resolveWithinRoot(runtimeDir, "logs", profileId);
    sendJson(res, 200, await readProfileActionLog({
      profileId,
      logDir,
      limit: url.searchParams.get("limit"),
      includeChecks: url.searchParams.get("includeChecks"),
    }));
    return;
  }

  return NOT_HANDLED;
}

