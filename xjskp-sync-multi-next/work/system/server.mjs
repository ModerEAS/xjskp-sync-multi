import http from "node:http";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

import { createLegacyCredentialMigrator } from "./legacy-credentials.mjs";
import { createGameVersionScheduler } from "./game-version-scheduler.mjs";
import { createGameVersionService } from "./game-version-service.mjs";
import { createLocalRequestGuard } from "./local-request-guard.mjs";
import { createAutomationRunner } from "./process-manager.mjs";
import { createProfileOperationCoordinator } from "./profile-operation-coordinator.mjs";
import {
  PROFILE_SETTING_INPUT_KEYS,
  createProfileStore,
  normalizeProfileSettings,
} from "./profile-store.mjs";
import { createRuntimeSettingsStore } from "./runtime-settings-store.mjs";
import { createSystemSettingsStore } from "./system-settings-store.mjs";
import {
  isSafeTeamOrderHtmlName,
  listTeamOrderArtifacts,
  resolveRealPathWithinRoot,
} from "./team-order-artifacts.mjs";
import {
  clearServerLock,
  readServerLock,
  serverLockPath,
  writeServerLock,
} from "./runtime-lock.mjs";
import { isSafeLogName, listLogFiles, readJsonFileSafe, readLogFile } from "./status-store.mjs";
import { buildProfileStatusSummary } from "./status-summary.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_PORT = 43722;
const DEFAULT_STARTUP_CONFIRM_MS = 10000;
const SESSION_EXPIRED_EXIT_CODE = 42;
const VALIDATION_SESSION_EXPIRED_MESSAGE = "验证失败：会话已过期，请重新导入最新凭据。";
const VALIDATION_MISSING_SERVER_MESSAGE = "验证失败：未能确认账号区服，请重新导入最新凭据。";

export function createSystemServer(options = {}) {
  const rootDir = options.rootDir || path.resolve(__dirname, "..", "..");
  const runtimeDir = options.runtimeDir || path.join(rootDir, "runtime");
  const publicDir = options.publicDir || path.join(__dirname, "public");
  const profileStore = options.profileStore || createProfileStore({
    accountsDir: path.join(runtimeDir, "accounts"),
  });
  const gameVersionService = options.gameVersionService || createGameVersionService({
    rootDir,
    runtimeDir,
    profileStore,
    queryLatestVersion: options.queryLatestGameVersion,
    timeoutMs: options.gameVersionTimeoutMs,
    fs: options.gameVersionFs,
    now: options.gameVersionNow,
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
  const runner = options.runner || createAutomationRunner({
    rootDir,
    runtimeDir,
    startupConfirmMs: options.startupConfirmMs ?? process.env.XJSKP_STARTUP_CONFIRM_MS ?? DEFAULT_STARTUP_CONFIRM_MS,
    runtimeSettingsStore,
    profileLoader: (profileId) => loadExecutableProfile(profileId, { requireServer: true }),
    ...(options.runnerOptions || {}),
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
  let httpServer = null;
  let host = null;
  let port = null;
  let closing = false;
  let shutdownRunnerStopped = false;

  async function handle(req, res) {
    try {
      const url = new URL(req.url, "http://127.0.0.1");
      requestGuard.assertLocalHost(req, port);
      if (url.pathname.startsWith("/api/")) {
        await handleApi(req, res, url);
        return;
      }
      if (url.pathname.startsWith("/artifacts/")) {
        await serveArtifact(req, res, url);
        return;
      }
      await serveStatic(req, res, url);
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
      });
    }
  }

  async function handleApi(req, res, url) {
    requestGuard.assertLocalHost(req, port);
    if (req.method === "GET" && url.pathname === "/api/session") {
      sendJson(res, 200, { token: requestGuard.token });
      return;
    }
    if (req.method === "POST") requestGuard.assertMutation(req, port);

    if (req.method === "GET" && url.pathname === "/api/health") {
      sendJson(res, 200, {
        ok: true,
        rootDir,
        runtimeDir,
        port,
        pid: process.pid,
        lockPath: serverLockPath(runtimeDir),
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/runtime") {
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
        ...(await (runner.snapshot ? runner.snapshot() : runner.runtime())),
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/system/game-version") {
      sendJson(res, 200, await getGameVersionStatus());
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
      const result = await runner.stop(null);
      shutdownRunnerStopped = true;
      sendJson(res, 200, result);
      setTimeout(() => close({ stopRunner: false }).catch(() => {}), 50);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/system/stop-legacy") {
      const result = runner.stopLegacy
        ? await runner.stopLegacy()
        : { stopped: false, reason: "unsupported" };
      sendJson(res, 200, result);
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/migration/legacy-credentials") {
      sendJson(res, 200, await legacyMigrator.inspect());
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/migration/legacy-credentials") {
      sendJson(res, 200, await legacyMigrator.migrate());
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/profiles") {
      sendJson(res, 200, await listProfilesWithLegacyMigration());
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/profiles/import") {
      const body = await requestGuard.readJsonBody(req);
      const profile = await profileStore.importProfile(body);
      sendJson(res, 200, { profile });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/profiles/bulk/start") {
      const body = await requestGuard.readJsonBody(req);
      const result = await bulkStartProfiles(body?.profileIds);
      sendJson(res, result.error ? 409 : 200, result);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/profiles/bulk/stop") {
      const body = await requestGuard.readJsonBody(req);
      sendJson(res, 200, await bulkStopProfiles(body?.profileIds));
      return;
    }

    const profileRoute = url.pathname.match(/^\/api\/profiles\/([^/]+)\/(start|stop|once|orders|status|logs|reset|validate|settings|team-orders)\/?$/);
    if (!profileRoute) {
      sendJson(res, 404, { error: "NOT_FOUND", message: "Unknown API route" });
      return;
    }

    const profileId = decodeProfileId(profileRoute[1]);
    const action = profileRoute[2];

    if (req.method === "GET" && action === "settings") {
      if (!profileStore.getProfileSettings) {
        sendJson(res, 501, { error: "NOT_SUPPORTED", message: "Profile settings are not supported by this store" });
        return;
      }
      sendJson(res, 200, { settings: await profileStore.getProfileSettings(profileId) });
      return;
    }

    if (req.method === "POST" && action === "settings") {
      if (!profileStore.updateProfileSettings) {
        sendJson(res, 501, { error: "NOT_SUPPORTED", message: "Profile settings are not supported by this store" });
        return;
      }
      const body = await requestGuard.readJsonBody(req);
      const settingKeys = Object.keys(body || {});
      const supportedSettingKeys = new Set(PROFILE_SETTING_INPUT_KEYS);
      if (
        settingKeys.length === 0
        || settingKeys.some((key) => !supportedSettingKeys.has(key))
      ) {
        sendJson(res, 400, {
          error: "INVALID_PROFILE_SETTINGS",
          message: "Missing or unsupported profile setting",
        });
        return;
      }
      const { profile, settings } = await profileOperationCoordinator.run(profileId, async () => {
        const previousSettings = profileStore.getProfileSettings
          ? normalizeProfileSettings(
              await profileStore.getProfileSettings(profileId),
            )
          : null;
        const updatedProfile = await profileStore.updateProfileSettings(profileId, body || {});
        const updatedSettings = normalizeProfileSettings(updatedProfile.settings);
        try {
          await writeRuntimeProfileSettings(profileId, updatedSettings);
        } catch (error) {
          if (previousSettings) {
            try {
              await profileStore.updateProfileSettings(
                profileId,
                previousSettings,
              );
            } catch (rollbackError) {
              error.profileSettingsRollbackError =
                rollbackError?.message || String(rollbackError);
            }
          }
          throw error;
        }
        return { profile: updatedProfile, settings: updatedSettings };
      });
      sendJson(res, 200, { profile, settings });
      return;
    }

    if (req.method === "POST" && action === "start") {
      sendJson(res, 200, await runProfileAutomation(profileId, "loop"));
      return;
    }

    if (req.method === "POST" && action === "stop") {
      sendJson(res, 200, await runner.stop(profileId));
      return;
    }

    if (req.method === "POST" && action === "once") {
      sendJson(res, 200, await runProfileAutomation(profileId, "once"));
      return;
    }

    if (req.method === "POST" && action === "orders") {
      sendJson(res, 200, await runProfileAutomation(profileId, "orders"));
      return;
    }

    if (req.method === "POST" && action === "validate") {
      const result = await runProfileAutomation(profileId, "orders", {
        requireServer: false,
        assertRunnableSession: false,
      });
      const failure = await buildValidationFailure(profileId, result);
      if (failure) {
        sendJson(res, failure.statusCode, {
          valid: false,
          profile: await profileStore.getProfile(profileId),
          result,
          ...failure.body,
        });
        return;
      }
      const serverInfo = await readValidatedServerInfo(profileId);
      const valid = serverInfo?.serverIdx != null;
      const updatedProfile = valid && profileStore.markValidated
        ? await profileStore.markValidated(profileId, undefined, serverInfo)
        : await profileStore.getProfile(profileId);
      sendJson(res, valid ? 200 : 422, {
        valid,
        profile: updatedProfile,
        result,
        ...(valid ? {} : { error: "MISSING_ACCOUNT_SERVER", message: VALIDATION_MISSING_SERVER_MESSAGE }),
      });
      return;
    }

    if (req.method === "POST" && action === "reset") {
      if (!profileStore.resetCredentials) {
        sendJson(res, 501, { error: "NOT_SUPPORTED", message: "Profile reset is not supported by this store" });
        return;
      }
      sendJson(res, 200, { profile: await profileStore.resetCredentials(profileId) });
      return;
    }

    if (req.method === "GET" && action === "team-orders") {
      sendJson(res, 200, await listProfileTeamOrderArtifacts(profileId, {
        page: url.searchParams.get("page"),
        pageSize: url.searchParams.get("pageSize"),
      }));
      return;
    }

    if (req.method === "GET" && action === "status") {
      const statusDir = resolveWithinRoot(runtimeDir, "status", profileId);
      const logDir = resolveWithinRoot(runtimeDir, "logs", profileId);
      const [gardenStatus, orderStatus] = await Promise.all([
        readJsonFileSafe(path.join(statusDir, "garden-status.json")),
        readJsonFileSafe(path.join(statusDir, "order-status.json")),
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
      sendJson(res, 200, { summary, gardenStatus, orderStatus, logs });
      return;
    }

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

    sendJson(res, 405, { error: "METHOD_NOT_ALLOWED", message: "Unsupported method" });
  }

  async function loadExecutableProfile(profileId, options = {}) {
    const [profile, env] = await Promise.all([
      profileStore.getProfile(profileId),
      profileStore.loadProfileEnv(profileId),
    ]);
    if (options.requireServer && !profile.serverIdx) {
      const err = new Error("账号信息缺少区服，请先验证账号。");
      err.code = "MISSING_ACCOUNT_SERVER";
      err.statusCode = 422;
      throw err;
    }
    return { ...profile, env };
  }

  async function assertRunnableSession(profileId) {
    const runtime = await runner.runtime();
    if (runtime.activeByProfile?.[profileId]) return;
    const lastExit = runtime.lastTaskExits?.[profileId]
      || (runtime.lastExit?.profileId === profileId ? runtime.lastExit : null);
    if (lastExit?.reason !== "session-expired") return;
    const err = new Error("账号会话失效，请先验证账号。");
    err.code = "SESSION_EXPIRED";
    err.statusCode = 422;
    err.profileId = profileId;
    err.reason = "session-expired";
    err.category = lastExit.category || "login-state";
    err.exitCode = lastExit.exitCode ?? 42;
    err.lastExit = lastExit;
    throw err;
  }

  async function runProfileAutomation(profileId, mode, options = {}) {
    const requireServer = options.requireServer !== false;
    const shouldAssertRunnableSession = options.assertRunnableSession !== false;
    if (shouldAssertRunnableSession) await assertRunnableSession(profileId);
    await loadExecutableProfile(profileId, { requireServer });
    const started = await profileOperationCoordinator.run(profileId, async () => {
      if (shouldAssertRunnableSession) await assertRunnableSession(profileId);
      const profile = await loadExecutableProfile(profileId, { requireServer });
      if (mode === "loop") return await runner.startLoop(profile);
      return await beginProfileRunOnce(profile, mode);
    });
    return mode === "loop" ? started : await started.waitForExit();
  }

  async function beginProfileRunOnce(profile, mode) {
    if (runner.beginRunOnce) return await runner.beginRunOnce(profile, mode);
    const completion = runner.runOnce(profile, mode);
    return { waitForExit: () => completion };
  }

  async function bulkStartProfiles(profileIds = []) {
    const ids = uniqueProfileIds(profileIds);
    const runtimeBefore = await runner.runtime();
    const activeByProfile = runtimeBefore.activeByProfile || {};
    const lastTaskExits = runtimeBefore.lastTaskExits || {};
    const skipped = [];
    const candidates = [];

    for (const profileId of ids) {
      if (activeByProfile[profileId]) {
        skipped.push({ profileId, reason: "already-running", message: "账号已在运行中" });
        continue;
      }
      if (lastTaskExits[profileId]?.reason === "session-expired") {
        skipped.push({ profileId, reason: "session-expired", message: "账号会话失效，请先验证账号" });
        continue;
      }
      let profile = null;
      try {
        profile = await profileStore.getProfile(profileId);
      } catch {
        skipped.push({ profileId, reason: "not-found", message: "账号不存在" });
        continue;
      }
      if (!profile.hasCredentials) {
        skipped.push({ profileId, reason: "missing-credentials", message: "账号凭据缺失" });
        continue;
      }
      if (!profile.serverIdx) {
        skipped.push({ profileId, reason: "missing-account-server", message: "账号未验证区服" });
        continue;
      }
      try {
        await profileStore.loadProfileEnv(profileId);
        candidates.push(profileId);
      } catch (err) {
        skipped.push({ profileId, reason: "missing-credentials", message: err.message || "账号凭据缺失" });
      }
    }

    const runningCount = Number(runtimeBefore.runningCount ?? Object.keys(activeByProfile).length);
    const maxParallelTasks = Number(runtimeBefore.maxParallelTasks || 3);
    if (runningCount + candidates.length > maxParallelTasks) {
      return {
        error: "MAX_PARALLEL_TASKS_REACHED",
        message: `最多只能同时运行 ${maxParallelTasks} 个账号`,
        started: [],
        skipped,
        runningCount,
        maxParallelTasks,
      };
    }

    const started = [];
    for (const profileId of candidates) {
      try {
        started.push(await runProfileAutomation(profileId, "loop"));
      } catch (err) {
        skipped.push({
          profileId,
          reason: err.code || "start-failed",
          message: err.message || "启动失败",
        });
      }
    }
    const runtimeAfter = await runner.runtime();
    return {
      started,
      skipped,
      runningCount: runtimeAfter.runningCount ?? started.length,
      maxParallelTasks: runtimeAfter.maxParallelTasks ?? maxParallelTasks,
    };
  }

  async function bulkStopProfiles(profileIds = null) {
    const runtimeBefore = await runner.runtime();
    const ids = Array.isArray(profileIds) ? uniqueProfileIds(profileIds) : [];
    if (!Array.isArray(profileIds)) {
      const activeTasks = runtimeBefore.activeTasks || [];
      const result = await runner.stop(null);
      const runtimeAfter = await runner.runtime();
      return {
        stopped: result.stoppedTasks || (result.stopped ? activeTasks : []),
        skipped: [],
        runningCount: runtimeAfter.runningCount ?? 0,
        maxParallelTasks: runtimeAfter.maxParallelTasks ?? runtimeBefore.maxParallelTasks ?? 3,
      };
    }

    const stopped = [];
    const skipped = [];
    for (const profileId of ids) {
      const result = await runner.stop(profileId);
      if (result.stopped) {
        stopped.push(result);
      } else {
        skipped.push({ profileId, reason: result.reason || "not-running", message: "账号未运行" });
      }
    }
    const runtimeAfter = await runner.runtime();
    return {
      stopped,
      skipped,
      runningCount: runtimeAfter.runningCount ?? 0,
      maxParallelTasks: runtimeAfter.maxParallelTasks ?? runtimeBefore.maxParallelTasks ?? 3,
    };
  }

  async function readValidatedServerInfo(profileId) {
    const status = await readJsonFileSafe(resolveWithinRoot(runtimeDir, "status", profileId, "garden-status.json"));
    const accountLevel = status.ok
      ? (status.data?.summary?.accountLevel || status.data?.accountLevel || null)
      : null;
    const serverIdx = Number(accountLevel?.serverIdx ?? accountLevel?.lastGsIdx);
    if (!Number.isFinite(serverIdx) || serverIdx <= 0) return null;
    return { serverIdx };
  }

  async function buildValidationFailure(profileId, result = {}) {
    if (Number(result?.exitCode ?? 0) === 0) return null;
    const runtime = await runner.runtime().catch(() => null);
    const runtimeExit = runtime?.lastTaskExits?.[profileId]
      || (runtime?.lastExit?.profileId === profileId ? runtime.lastExit : null)
      || null;
    const lastExit = result?.lastExit || runtimeExit || null;
    const exitCode = result?.exitCode ?? lastExit?.exitCode ?? null;
    const reason = result?.reason
      || result?.lastExit?.reason
      || lastExit?.reason
      || (Number(exitCode) === SESSION_EXPIRED_EXIT_CODE ? "session-expired" : null);

    if (reason === "session-expired") {
      return {
        statusCode: 422,
        body: {
          error: "SESSION_EXPIRED",
          message: VALIDATION_SESSION_EXPIRED_MESSAGE,
          reason,
          category: lastExit?.category || result?.category || "login-state",
          exitCode: exitCode ?? SESSION_EXPIRED_EXIT_CODE,
          lastExit,
        },
      };
    }

    return {
      statusCode: 422,
      body: {
        error: "VALIDATION_FAILED",
        message: result?.message || lastExit?.message || `验证失败：退出码 ${exitCode ?? "-"}`,
        ...(reason ? { reason } : {}),
        ...(lastExit?.category || result?.category ? { category: lastExit?.category || result?.category } : {}),
        ...(exitCode != null ? { exitCode } : {}),
        ...(lastExit ? { lastExit } : {}),
      },
    };
  }

  async function writeRuntimeProfileSettings(profileId, settings) {
    return await runtimeSettingsStore.write(profileId, settings);
  }

  async function listProfilesWithLegacyMigration() {
    const profiles = await profileStore.listProfiles();
    if (profiles.some((profile) => profile.hasCredentials)) {
      return { profiles, legacyMigration: { attempted: false, migrated: false } };
    }

    const status = await legacyMigrator.inspect();
    if (!status.complete) {
      return { profiles, legacyMigration: { attempted: false, migrated: false, status } };
    }

    return {
      profiles,
      legacyMigration: { attempted: false, migrated: false, status },
    };
  }

  async function getGameVersionStatus() {
    return {
      ...await gameVersionService.getStatus(),
      schedule: gameVersionScheduler.getStatus?.() || null,
    };
  }

  async function listen(preferredPort = DEFAULT_PORT) {
    if (httpServer) return;
    if (await systemSettingsStore.exists()) {
      requestGuard.setAllowedHosts((await systemSettingsStore.read()).allowedHosts);
    }
    httpServer = http.createServer(handle);
    port = await listenWithFallback(httpServer, preferredPort);
    host = httpServer.address()?.address || "0.0.0.0";
    await writeServerLock({ runtimeDir, rootDir, port });
    await runner.restoreDesiredLoops?.();
    gameVersionScheduler.start?.();
  }

  async function close(options = {}) {
    if (closing) return;
    closing = true;
    try {
      gameVersionScheduler.stop?.();
      if (options.stopRunner !== false && !shutdownRunnerStopped && runner?.stop) {
        if (runner.shutdown) await runner.shutdown();
        else await runner.stop(null);
        shutdownRunnerStopped = true;
      }
      if (httpServer) {
        await new Promise((resolve, reject) => {
          httpServer.close((err) => (err ? reject(err) : resolve()));
        });
      }
      await clearServerLock(runtimeDir);
      httpServer = null;
      host = null;
      port = null;
    } finally {
      closing = false;
    }
  }

  return {
    listen,
    close,
    get host() {
      return host;
    },
    get port() {
      return port;
    },
  };

  async function serveStatic(req, res, url) {
    if (req.method !== "GET") {
      sendText(res, 405, "Method not allowed", "text/plain; charset=utf-8");
      return;
    }
    const rel = url.pathname === "/" ? "index.html" : decodePathComponent(url.pathname.slice(1), "Invalid static path encoding");
    const filePath = resolveWithinRoot(publicDir, rel);
    try {
      const content = await fs.readFile(filePath);
      sendBuffer(res, 200, content, contentType(filePath));
    } catch (err) {
      if (err.code === "ENOENT") {
        sendText(res, 404, "Not found", "text/plain; charset=utf-8");
      } else {
        throw err;
      }
    }
  }

  async function serveArtifact(req, res, url) {
    if (req.method !== "GET") {
      sendText(res, 405, "Method not allowed", "text/plain; charset=utf-8");
      return;
    }
    const parts = url.pathname.split("/").filter(Boolean).map((part) => decodePathComponent(part, "Invalid artifact path encoding"));
    const [, profileId, kind, name] = parts;
    const safeProfileId = validateProfileId(profileId);
    let filePath = null;
    let teamOrderArtifact = false;
    if (kind === "garden-status.html") filePath = resolveWithinRoot(runtimeDir, "status", safeProfileId, "garden-status.html");
    if (kind === "garden-status.json") filePath = resolveWithinRoot(runtimeDir, "status", safeProfileId, "garden-status.json");
    if (kind === "order-status.json") filePath = resolveWithinRoot(runtimeDir, "status", safeProfileId, "order-status.json");
    if (kind === "logs") {
      if (!isSafeLogName(name)) throw invalidPathParameter("Invalid log file name");
      filePath = resolveWithinRoot(runtimeDir, "logs", safeProfileId, name);
    }
    if (kind === "team-orders") {
      if (parts.length !== 4 || !isSafeTeamOrderHtmlName(name)) {
        throw invalidPathParameter("Invalid team order artifact file name");
      }
      filePath = resolveWithinRoot(runtimeDir, "status", safeProfileId, "team-orders", name);
      teamOrderArtifact = true;
    }
    if (!filePath) {
      sendText(res, 404, "Not found", "text/plain; charset=utf-8");
      return;
    }
    try {
      if (teamOrderArtifact) {
        const realProfileStatusDir = await resolveProfileStatusRealDir(safeProfileId);
        filePath = await resolveRealPathWithinRoot(realProfileStatusDir, filePath);
      }
      const content = await fs.readFile(filePath);
      sendBuffer(res, 200, content, contentType(filePath));
    } catch (err) {
      if (err.code === "ENOENT") {
        sendText(res, 404, "Not found", "text/plain; charset=utf-8");
      } else {
        throw err;
      }
    }
  }

  async function listProfileTeamOrderArtifacts(profileId, options) {
    const teamOrderDir = resolveWithinRoot(runtimeDir, "status", profileId, "team-orders");
    try {
      const realProfileStatusDir = await resolveProfileStatusRealDir(profileId);
      const realTeamOrderDir = await resolveRealPathWithinRoot(realProfileStatusDir, teamOrderDir);
      return await listTeamOrderArtifacts(realTeamOrderDir, {
        ...options,
        containmentRoot: realProfileStatusDir,
      });
    } catch (error) {
      if (error?.code === "ENOENT") {
        return await listTeamOrderArtifacts(teamOrderDir, options);
      }
      throw error;
    }
  }

  async function resolveProfileStatusRealDir(profileId) {
    const statusRoot = resolveWithinRoot(runtimeDir, "status");
    const profileStatusDir = resolveWithinRoot(statusRoot, profileId);
    const realStatusRoot = await fs.realpath(statusRoot);
    const realProfileStatusDir = await resolveRealPathWithinRoot(realStatusRoot, profileStatusDir);
    const expectedProfileStatusDir = path.resolve(realStatusRoot, profileId);
    if (path.relative(expectedProfileStatusDir, realProfileStatusDir) !== "") {
      const error = new Error("Profile status path resolves to another profile");
      error.code = "INVALID_PATH";
      error.statusCode = 400;
      throw error;
    }
    return realProfileStatusDir;
  }
}

function sendJson(res, statusCode, data) {
  sendText(res, statusCode, JSON.stringify(data), "application/json; charset=utf-8");
}

function validateSystemSettingsInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw invalidSystemSettings("请求体必须是 JSON 对象");
  }
  if (!Array.isArray(body.allowedHosts)) {
    throw invalidSystemSettings("allowedHosts 必须是数组");
  }
  const allowedHosts = [];
  for (const raw of body.allowedHosts) {
    const value = String(raw ?? "").trim().toLowerCase();
    if (!value) throw invalidSystemSettings("白名单条目不能为空");
    if (value.length > 255) throw invalidSystemSettings("白名单条目过长");
    if (/[\/?#\s]/.test(value) || value.includes("://")) {
      throw invalidSystemSettings("白名单条目格式无法解析");
    }
    const colon = value.lastIndexOf(":");
    let hostName = value;
    if (colon > 0 && /^\d+$/.test(value.slice(colon + 1))) {
      const port = Number(value.slice(colon + 1));
      if (port < 1 || port > 65535) throw invalidSystemSettings("端口超出范围");
      hostName = value.slice(0, colon);
    }
    const ipv4 = hostName.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (ipv4 && ipv4.slice(1).some((part) => Number(part) > 255)) {
      throw invalidSystemSettings("IP 地址超出范围");
    }
    allowedHosts.push(value);
  }
  return { allowedHosts };
}

function invalidSystemSettings(message) {
  const err = new Error(message);
  err.statusCode = 400;
  err.code = "INVALID_SYSTEM_SETTINGS";
  return err;
}

function sendText(res, statusCode, text, type) {
  res.writeHead(statusCode, {
    "content-type": type,
    "cache-control": "no-store",
  });
  res.end(text);
}

function sendBuffer(res, statusCode, content, type) {
  res.writeHead(statusCode, {
    "content-type": type,
    "cache-control": "no-store",
  });
  res.end(content);
}

function contentType(filePath) {
  if (filePath.endsWith(".html")) return "text/html; charset=utf-8";
  if (filePath.endsWith(".css")) return "text/css; charset=utf-8";
  if (filePath.endsWith(".js")) return "text/javascript; charset=utf-8";
  if (filePath.endsWith(".svg")) return "image/svg+xml";
  if (filePath.endsWith(".json")) return "application/json; charset=utf-8";
  if (filePath.endsWith(".log")) return "text/plain; charset=utf-8";
  return "application/octet-stream";
}

function uniqueProfileIds(profileIds = []) {
  if (!Array.isArray(profileIds)) return [];
  return Array.from(new Set(profileIds.map((id) => validateProfileId(id))));
}

function decodeProfileId(value) {
  return validateProfileId(decodePathComponent(value, "Invalid profile id encoding"));
}

function validateProfileId(value) {
  const profileId = String(value || "");
  if (!/^[A-Za-z0-9_-]+$/.test(profileId)) throw invalidPathParameter("Invalid profile id");
  return profileId;
}

function decodePathComponent(value, message) {
  try {
    return decodeURIComponent(value);
  } catch {
    throw invalidPathParameter(message);
  }
}

function resolveWithinRoot(rootDir, ...segments) {
  const root = path.resolve(rootDir);
  const candidate = path.resolve(root, ...segments);
  const relative = path.relative(root, candidate);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw invalidPathParameter("Resolved path escapes its configured root");
  }
  return candidate;
}

function invalidPathParameter(message) {
  const err = new Error(message);
  err.statusCode = 400;
  err.code = "INVALID_PATH_PARAMETER";
  return err;
}

function listenWithFallback(server, preferredPort) {
  return new Promise((resolve, reject) => {
    let candidate = Number(preferredPort);
    if (!Number.isInteger(candidate) || candidate < 0) candidate = DEFAULT_PORT;
    const maxPort = candidate + 30;
    const tryListen = () => {
      server.once("error", onError);
      server.listen(candidate, "0.0.0.0", () => {
        server.off("error", onError);
        resolve(server.address().port);
      });
    };
    const onError = (err) => {
      server.off("error", onError);
      if (err.code === "EADDRINUSE" && candidate > 0 && candidate < maxPort) {
        candidate += 1;
        tryListen();
        return;
      }
      reject(err);
    };
    tryListen();
  });
}

function lanAccessUrls(port) {
  const urls = [];
  for (const infos of Object.values(os.networkInterfaces())) {
    for (const info of infos || []) {
      if (info.family === "IPv4" && !info.internal) {
        urls.push(`http://${info.address}:${port}/`);
      }
    }
  }
  return urls;
}

function openBrowser(url) {
  if (process.platform === "win32") {
    spawn("cmd", ["/c", "start", "", url], {
      detached: true,
      stdio: "ignore",
    }).unref();
  }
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
  await server.listen(preferredPort);
  const url = `http://127.0.0.1:${server.port}/`;
  console.log(`xjskp automation system: ${url}`);
  for (const lanUrl of lanAccessUrls(server.port)) {
    console.log(`LAN access: ${lanUrl}`);
  }
  if (open) openBrowser(url);
}
