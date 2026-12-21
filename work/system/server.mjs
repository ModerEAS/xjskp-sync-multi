// 系统服务端：组合根。把请求路由、账号服务、生命周期、静态文件分发到同目录的 server-*.mjs。
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { DEFAULT_PORT, DEFAULT_STARTUP_CONFIRM_MS, DELETE_OPERATION_TIMEOUT_MS, DELETE_QUIESCENCE_POLL_MS, DELETE_QUIESCENCE_PROBE_TIMEOUT_MS, DELETE_QUIESCENCE_TIMEOUT_MS, DELETE_STOP_TIMEOUT_MS, NOT_HANDLED, decodeCanonicalProfileId, isRunnerProfileActive, lanAccessUrls, openBrowser, positiveTimeoutMs, sendJson } from "./server-helpers.mjs";
import { PROFILE_SETTINGS_PROTOCOL_VERSION } from "./profile-settings-protocol.mjs";
import { acquireServerSingletonGuard, resolveServerGuardIdentity } from "./server-singleton-guard.mjs";
import { apiAlipayLogin } from "./server-api-alipay.mjs";
import { apiExperienceGuard, apiExperienceGuardSettlement } from "./server-api-experience-guard.mjs";
import { apiProfileActions, apiProfileDelete, apiProfileLogs, apiProfileReset, apiProfileSettings, apiProfileStatus, apiProfileTeamOrders, apiProfileValidate } from "./server-api-profile-actions.mjs";
import { apiProfilesBulk, apiProfilesMigration } from "./server-api-profiles.mjs";
import { apiSystem } from "./server-api-system.mjs";
import { createAccountDeleteService } from "./account-delete-service.mjs";
import { createAccountResetService } from "./account-reset-service.mjs";
import { createAlipayLoginService, resolveEgoBrowserPath } from "./alipay-login-service.mjs";
import { createAutomationRunner } from "./process-manager.mjs";
import { createDesiredRunStore } from "./automation-recovery.mjs";
import { createGameDataOperationCoordinator } from "./game-data-operation-coordinator.mjs";
import { createGameDataSyncService } from "./game-data-sync-service.mjs";
import { createGameVersionScheduler } from "./game-version-scheduler.mjs";
import { createGameVersionService } from "./game-version-service.mjs";
import { createLegacyCredentialMigrator } from "./legacy-credentials.mjs";
import { createLocalRequestGuard } from "./local-request-guard.mjs";
import { LOCAL_SESSION_COOKIE, isLoopbackListenHost } from "./local-request-guard.mjs";
import { createPrivacyRedactor, privacyStorage } from "./privacy-redaction.mjs";
import { createProfileCanonicalMigration } from "./profile-canonical-migration.mjs";
import { createProfileDelete } from "./server-profile-delete.mjs";
import { createProfileOperationCoordinator } from "./profile-operation-coordinator.mjs";
import { createProfileService } from "./server-profile-service.mjs";
import { createProfileSettingsKernel, createProfileSettingsService } from "./profile-settings-service.mjs";
import { createProfileStartCoordination } from "./profile-start-coordination.mjs";
import { createProfileStore } from "./profile-store.mjs";
import { createRuntimeSettingsStore } from "./runtime-settings-store.mjs";
import { createServerLifecycle } from "./server-lifecycle.mjs";
import { createStaticServing } from "./server-static.mjs";
import { createSystemSettingsStore } from "./system-settings-store.mjs";
import { deriveBabiCredentials } from "../derive-babi-credentials.mjs";
import { fileURLToPath } from "node:url";
import { getSettingAvailability } from "./setting-availability.mjs";
import { readServerLock, serverLockPath } from "./runtime-lock.mjs";
import { readStopReport } from "./process-manager-helpers.mjs";
import { summarizeInflightRecovery } from "../automation-inflight.mjs";
import { spawn } from "node:child_process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createSystemServer(options = {}) {
  const ctx = {};
  // 可变生命周期状态用访问器挂到 ctx 上，保持与原闭包变量完全一致。
  const defineLet = (name, read, write) => Object.defineProperty(ctx, name, { get: read, set: write, enumerable: true });

  const rootDir = options.rootDir || path.resolve(__dirname, "..", "..");
  const runtimeDir = options.runtimeDir || path.join(rootDir, "runtime");
  const publicDir = options.publicDir || path.join(__dirname, "public");
  const listenHost = options.listenHost || process.env.XJSKP_SYSTEM_LISTEN_HOST || "127.0.0.1";
  const privacyRedactor = options.privacyRedactor || createPrivacyRedactor();
  const discoveryToken = options.discoveryToken || crypto.randomBytes(32).toString("base64url");
  const profileStore = options.profileStore || createProfileStore({
    accountsDir: path.join(runtimeDir, "accounts"),
  });
  const accountResetService = options.accountResetService || createAccountResetService({
    runtimeDir,
    profileStore,
  });
  const accountDeleteService = options.accountDeleteService || createAccountDeleteService({
    runtimeDir,
    profileStore,
  });
  const deleteQuiescenceTimeoutMs = Number(options.profileDeleteQuiescenceTimeoutMs) > 0
    ? Number(options.profileDeleteQuiescenceTimeoutMs)
    : DELETE_QUIESCENCE_TIMEOUT_MS;
  const deleteQuiescencePollMs = Number(options.profileDeleteQuiescencePollMs) > 0
    ? Number(options.profileDeleteQuiescencePollMs)
    : DELETE_QUIESCENCE_POLL_MS;
  const deleteStopTimeoutMs = positiveTimeoutMs(
    options.profileDeleteStopTimeoutMs,
    DELETE_STOP_TIMEOUT_MS,
  );
  const deleteQuiescenceProbeTimeoutMs = positiveTimeoutMs(
    options.profileDeleteQuiescenceProbeTimeoutMs,
    DELETE_QUIESCENCE_PROBE_TIMEOUT_MS,
  );
  const deleteOperationTimeoutMs = positiveTimeoutMs(
    options.profileDeleteOperationTimeoutMs,
    DELETE_OPERATION_TIMEOUT_MS,
  );
  const gameDataOperationCoordinator = options.gameDataOperationCoordinator
    || createGameDataOperationCoordinator();
  const gameVersionService = options.gameVersionService || createGameVersionService({
    rootDir,
    runtimeDir,
    profileStore,
    queryLatestVersion: options.queryLatestGameVersion,
    timeoutMs: options.gameVersionTimeoutMs,
    fs: options.gameVersionFs,
    now: options.gameVersionNow,
    operationCoordinator: gameDataOperationCoordinator,
  });
  const gameVersionScheduler = options.gameVersionScheduler || createGameVersionScheduler({
    check: () => gameVersionService.checkScheduled(),
    now: options.gameVersionScheduleNow,
    setTimeoutFn: options.gameVersionSetTimeout,
    clearTimeoutFn: options.gameVersionClearTimeout,
    onError: ({ code }) => {
      console.warn(JSON.stringify({ step: "scheduledGameVersionCheckFailed", code }));
    },
  });
  const runtimeSettingsStore = options.runtimeSettingsStore || createRuntimeSettingsStore({
    runtimeDir,
    fs: options.runtimeSettingsFs || fs,
    onWriteQueued: options.onRuntimeSettingsWriteQueued,
  });
  const systemSettingsStore = options.systemSettingsStore || createSystemSettingsStore({
    runtimeDir,
    fs: options.systemSettingsFs || fs,
    onWriteQueued: options.onSystemSettingsWriteQueued,
  });
  const profileOperationCoordinator = options.profileOperationCoordinator || createProfileOperationCoordinator();
  // 换发 BABI 凭据需要真实网络与游戏登录；允许测试注入，避免单测打外网
  const deriveBabiCredentialValues = options.deriveBabiCredentials || deriveBabiCredentials;
  const desiredRunStore = options.desiredRunStore || createDesiredRunStore({
    runtimeDir,
    fs: options.desiredRunFs || fs,
    now: options.desiredRunNow,
  });
  let profileStartCoordination = options.profileStartCoordination || null;
  const runner = options.runner || createAutomationRunner({
    rootDir,
    runtimeDir,
    startupConfirmMs: options.startupConfirmMs ?? process.env.XJSKP_STARTUP_CONFIRM_MS ?? DEFAULT_STARTUP_CONFIRM_MS,
    runtimeSettingsStore,
    desiredRunStore,
    systemOperationCoordinator: gameDataOperationCoordinator,
    profileLoader: (profileId) => ctx.loadExecutableProfile(profileId, { requireServer: true }),
    recoveryCoordinator: (request) => {
      if (!profileStartCoordination) {
        const error = new Error("Profile start coordination is not ready");
        error.code = "PROFILE_START_COORDINATION_NOT_READY";
        throw error;
      }
      return profileStartCoordination.handleRecoveryEvent(request);
    },
    ...(options.runnerOptions || {}),
  });
  const gameDataSyncService = options.gameDataSyncService || createGameDataSyncService({
    rootDir,
    runtimeDir,
    profileStore,
    runner,
    operationCoordinator: gameDataOperationCoordinator,
    queryOfficialMetadata: options.queryOfficialGameMetadata,
    syncCandidate: options.syncGameDataCandidate,
    fs: options.gameDataStatusFs,
    now: options.gameDataNow,
  });
  const alipayLoginService = options.alipayLoginService || createAlipayLoginService({
    rootDir,
    runtimeDir,
    egoPath: options.egoBrowserPath || resolveEgoBrowserPath(process.env),
    applyCredentials: (captured, context) => ctx.applyCapturedAlipayCredentials(captured, context),
    spawn: options.alipayLoginSpawn,
    now: options.alipayLoginNow,
    fs: options.alipayLoginFs,
  });
  const canonicalMigration = options.canonicalMigration || createProfileCanonicalMigration({
    runtimeDir,
    runtimeSettingsStore,
    desiredRunStore,
    fs: options.canonicalMigrationFs || fs,
    isAliasActive: async (profileId) => isRunnerProfileActive(runner, profileId),
  });
  const profileSettingsKernel = options.profileSettingsKernel || createProfileSettingsKernel({
    profileStore,
    runtimeSettingsStore,
    inspectCanonicalSources: (profileId) => canonicalMigration.reconcile(profileId),
  });
  const profileSettingsService = options.profileSettingsService || createProfileSettingsService({
    kernel: profileSettingsKernel,
    runCoordinated: (profileId, operation) => profileOperationCoordinator.runCanonical(
      profileId,
      async (canonicalId) => {
        await accountResetService.assertProfileReady(canonicalId);
        return operation();
      },
    ),
  });
  const legacyMigrator = options.legacyMigrator || createLegacyCredentialMigrator({
    rootDir,
    profileStore,
    legacySecretPath: options.legacySecretPath,
    unprotect: options.legacyUnprotect,
  });
  const requestGuard = createLocalRequestGuard({
    token: options.localRequestToken,
    maxBodyBytes: options.maxBodyBytes,
    allowedHosts: options.allowedHosts,
  });
  const singletonGuardFactory = options.singletonGuardFactory || acquireServerSingletonGuard;
  const singletonIdentityResolver = options.singletonIdentityResolver || resolveServerGuardIdentity;
  const singletonGuardOptions = options.singletonGuardOptions || {};
  const singletonHealthTimeoutMs = Math.max(50, Number(options.singletonHealthTimeoutMs) || 750);
  let httpServer = null;
  let host = null;
  let port = null;
  let closing = false;
  let closePromise = null;
  let shutdownRunnerStopped = false;
  let singletonGuard = null;
  let serverIdentity = null;
  let discoveryLifecycle = null;
  let discoveryStartedAt = null;
  let discoveryWritten = false;

  Object.assign(ctx, {
    options,
    rootDir,
    runtimeDir,
    publicDir,
    listenHost,
    profileStore,
    accountResetService,
    accountDeleteService,
    deleteQuiescenceTimeoutMs,
    deleteQuiescencePollMs,
    deleteStopTimeoutMs,
    deleteQuiescenceProbeTimeoutMs,
    deleteOperationTimeoutMs,
    gameDataOperationCoordinator,
    gameVersionService,
    gameVersionScheduler,
    runtimeSettingsStore,
    systemSettingsStore,
    profileOperationCoordinator,
    deriveBabiCredentialValues,
    desiredRunStore,
    runner,
    gameDataSyncService,
    alipayLoginService,
    canonicalMigration,
    profileSettingsKernel,
    profileSettingsService,
    legacyMigrator,
    requestGuard,
    singletonGuardFactory,
    singletonIdentityResolver,
    singletonGuardOptions,
    singletonHealthTimeoutMs,
    privacyRedactor,
    discoveryToken,
  });
  defineLet("profileStartCoordination", () => profileStartCoordination, (value) => { profileStartCoordination = value; });
  defineLet("httpServer", () => httpServer, (value) => { httpServer = value; });
  defineLet("host", () => host, (value) => { host = value; });
  defineLet("port", () => port, (value) => { port = value; });
  defineLet("closing", () => closing, (value) => { closing = value; });
  defineLet("closePromise", () => closePromise, (value) => { closePromise = value; });
  defineLet("shutdownRunnerStopped", () => shutdownRunnerStopped, (value) => { shutdownRunnerStopped = value; });
  defineLet("singletonGuard", () => singletonGuard, (value) => { singletonGuard = value; });
  defineLet("serverIdentity", () => serverIdentity, (value) => { serverIdentity = value; });
  defineLet("discoveryLifecycle", () => discoveryLifecycle, (value) => { discoveryLifecycle = value; });
  defineLet("discoveryStartedAt", () => discoveryStartedAt, (value) => { discoveryStartedAt = value; });
  defineLet("discoveryWritten", () => discoveryWritten, (value) => { discoveryWritten = value; });
  Object.assign(ctx, createProfileService(ctx), createProfileDelete(ctx), createServerLifecycle(ctx), createStaticServing(ctx));
  ctx.handle = handle;

  // 启动协调器依赖 loadExecutableProfile，必须等服务工厂挂到 ctx 之后创建。
  if (!profileStartCoordination) {
    profileStartCoordination = createProfileStartCoordination({
      runCanonical: profileOperationCoordinator.runCanonical,
      profileStore,
      runtimeSettingsStore,
      desiredRunStore,
      canonicalMigration,
      loadExecutableProfile: ctx.loadExecutableProfile,
      runner: options.coordinatedRunner || runner,
      now: options.profileStartNow,
    });
  }

  async function handle(req, res) {
    const url = new URL(req.url, "http://127.0.0.1");
    const discoveryHealth = isDiscoveryHealthRequest(req, url);
    await privacyStorage.run({ redactor: discoveryHealth ? null : privacyRedactor, pathname: url.pathname }, async () => {
      try {
        requestGuard.assertLocalHost(req, port);
        if (url.pathname.startsWith("/api/")) {
          await handleApi(req, res, url);
          return;
        }
        if (url.pathname.startsWith("/artifacts/")) {
          requestGuard.assertArtifactAccess(req, port);
          await ctx.serveArtifact(req, res, url);
          return;
        }
        await ctx.serveStatic(req, res, url);
      } catch (err) {
        sendJson(res, err.statusCode || 500, {
        error: err.code || "SERVER_ERROR",
        message: err.message,
        reason: err.reason || undefined,
        category: err.category || undefined,
        exitCode: err.exitCode ?? undefined,
        lastExit: err.lastExit || undefined,
        legacyProcesses: err.legacyProcesses || undefined,
        active: err.active || undefined,
        recovery: err.recovery || undefined,
        desiredState: err.desiredState || undefined,
        operationId: err.operationId || undefined,
        missingFields: Array.isArray(err.missingFields) ? err.missingFields : undefined,
        completedSteps: err.completedSteps || undefined,
        activeDataVersion: err.activeDataVersion ?? undefined,
        candidateDataVersion: err.candidateDataVersion ?? undefined,
        phase: err.phase || undefined,
        reportPath: err.reportPath || undefined,
        });
      }
    });
  }

  function isDiscoveryHealthRequest(req, url) {
    if (req.method !== "GET" || url.pathname !== "/api/health") return false;
    const provided = Buffer.from(String(req.headers["x-xjskp-discovery-token"] || ""));
    const expected = Buffer.from(discoveryToken);
    return provided.length === expected.length && crypto.timingSafeEqual(provided, expected);
  }

  async function handleApi(req, res, url) {

    requestGuard.assertLocalHost(req, port);
    if (req.method === "GET" && url.pathname === "/api/session") {
      requestGuard.assertSessionBootstrap(req, port);
      sendJson(res, 200, {
        token: requestGuard.token,
        settingsProtocolVersion: PROFILE_SETTINGS_PROTOCOL_VERSION,
      }, {
        "set-cookie": LOCAL_SESSION_COOKIE + "=" + requestGuard.token + "; Path=/; HttpOnly; SameSite=Strict",
      });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/alipay-login/qr") {
      requestGuard.assertArtifactAccess(req, port);
    } else if (!isDiscoveryHealthRequest(req, url)) {
      requestGuard.assertApiAccess(req, port);
    }
    if (req.method === "POST") requestGuard.assertMutation(req, port);

    if (req.method === "GET" && url.pathname === "/api/health") {
      sendJson(res, 200, {
        ok: true,
        version: serverIdentity ? 2 : 1,
        instanceId: serverIdentity?.instanceId || null,
        rootDir,
        runtimeDir,
        canonicalRuntimeDir: serverIdentity?.canonicalRuntimeDir || null,
        guardName: serverIdentity?.guardName || null,
        lifecycle: discoveryLifecycle,
        port,
        pid: process.pid,
        lockPath: serverLockPath(runtimeDir),
      });
      return;
    }

    if (closing && req.method === "POST") {
      const error = new Error("The system server is stopping");
      error.statusCode = 503;
      error.code = "SYSTEM_SERVER_STOPPING";
      throw error;
    }

    if (req.method === "GET" && url.pathname === "/api/runtime") {
      try {
        if (typeof profileStore.listProfiles === "function") {
          privacyRedactor.registerProfiles(await profileStore.listProfiles());
        }
      } catch {}
      sendJson(res, 200, {
        rootDir,
        runtimeDir,
        port,
        server: {
          pid: process.pid,
          port,
          lockPath: serverLockPath(runtimeDir),
          lock: await readServerLock(runtimeDir),
        },
        // 优雅停止证据（docs/specs/2026-12-09-graceful-stop/）：
        // stop = 上次停止走了哪些阶段（graceful/hard/killed）、是否超时；
        // inflightRecovery = 上次崩溃/强杀留下「结果未知」的请求归档摘要（已按失败处理，未重发）。
        stop: await readStopReport(runtimeDir),
        inflightRecovery: await summarizeInflightRecovery(runtimeDir),
        ...(await (runner.snapshot ? runner.snapshot() : runner.runtime())),
      });
      return;
    }

    if (await apiSystem(ctx, req, res, url) !== NOT_HANDLED) return;

    if (await apiProfilesMigration(ctx, req, res, url) !== NOT_HANDLED) return;

    if (req.method === "GET" && url.pathname === "/api/profiles") {
      // 账号/设置接口附带「设置接线可用性」这一代码事实（登记处见 setting-availability.mjs），
      // 控制台据此把还没接线的开关灰显不可选；前端不许自己猜哪些键没接线。
      // 只加字段、不减字段，保持向后兼容（旧前端忽略该字段）。
      sendJson(res, 200, {
        ...(await ctx.listProfilesWithLegacyMigration()),
        settingAvailability: getSettingAvailability(),
      });
      return;
    }

    if (await apiProfilesBulk(ctx, req, res, url) !== NOT_HANDLED) return;

    if (await apiAlipayLogin(ctx, req, res, url) !== NOT_HANDLED) return;

    if (await apiExperienceGuardSettlement(ctx, req, res, url) !== NOT_HANDLED) return;

    const profileRoute = url.pathname.match(/^\/api\/profiles\/([^/]+)\/(start|stop|once|orders|status|logs|action-log|reset|validate|settings|team-orders|experience-guard|delete)\/?$/);
    if (!profileRoute) {
      sendJson(res, 404, { error: "NOT_FOUND", message: "Unknown API route" });
      return;
    }

    const profileId = privacyRedactor.resolveProfileId(decodeCanonicalProfileId(profileRoute[1]));
    const action = profileRoute[2];

    if (await apiExperienceGuard(ctx, req, res, url, profileId, action) !== NOT_HANDLED) return;

    if (await apiProfileSettings(ctx, req, res, url, profileId, action) !== NOT_HANDLED) return;

    if (await apiProfileActions(ctx, req, res, url, profileId, action) !== NOT_HANDLED) return;

    if (await apiProfileValidate(ctx, req, res, url, profileId, action) !== NOT_HANDLED) return;

    if (await apiProfileReset(ctx, req, res, url, profileId, action) !== NOT_HANDLED) return;

    if (await apiProfileDelete(ctx, req, res, url, profileId, action) !== NOT_HANDLED) return;

    if (await apiProfileTeamOrders(ctx, req, res, url, profileId, action) !== NOT_HANDLED) return;

    if (await apiProfileStatus(ctx, req, res, url, profileId, action) !== NOT_HANDLED) return;

    if (await apiProfileLogs(ctx, req, res, url, profileId, action) !== NOT_HANDLED) return;

    sendJson(res, 405, { error: "METHOD_NOT_ALLOWED", message: "Unsupported method" });
  }

  return {
    listen: ctx.listen,
    close: ctx.close,
    get host() {
      return ctx.host;
    },
    get port() {
      return ctx.port;
    },
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const open = process.argv.includes("--open");
  const portArg = process.argv.find((arg) => arg.startsWith("--port="));
  const preferredPort = portArg ? Number(portArg.slice("--port=".length)) : Number(process.env.XJSKP_SYSTEM_PORT || DEFAULT_PORT);
  const server = createSystemServer();
  let shuttingDown = false;
  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      await server.close();
    } catch (err) {
      console.error(err?.message || err);
      process.exitCode = 1;
    } finally {
      if (signal) process.exit(process.exitCode || 0);
    }
  }
  for (const signal of ["SIGINT", "SIGTERM", "SIGBREAK", "SIGHUP"]) {
    process.once(signal, () => {
      shutdown(signal).catch((err) => {
        console.error(err?.message || err);
        process.exit(1);
      });
    });
  }
  try {
    await server.listen(preferredPort);
    const url = `http://127.0.0.1:${server.port}/`;
    console.log(`xjskp automation system: ${url}`);
    const configuredListenHost = process.env.XJSKP_SYSTEM_LISTEN_HOST || "127.0.0.1";
    if (!isLoopbackListenHost(configuredListenHost)) {
      console.warn("Warning: LAN access is explicitly enabled. Allow only trusted hosts and keep the session token private.");
      for (const lanUrl of lanAccessUrls(server.port)) {
        console.log(`LAN access: ${lanUrl}`);
      }
    }
    if (open) openBrowser(url);
  } catch (error) {
    if (error?.code === "SYSTEM_SERVER_ALREADY_RUNNING" && error.owner?.port) {
      const url = `http://127.0.0.1:${error.owner.port}/`;
      console.log(`Existing xjskp automation system: ${url}`);
      if (open) openBrowser(url);
    } else {
      console.error(JSON.stringify({
        error: error?.code || "SYSTEM_SERVER_START_FAILED",
        message: error?.message || String(error),
        owner: error?.owner || undefined,
      }));
      process.exitCode = 1;
    }
  }
}
