// 服务生命周期：监听、关闭、发现文件、启动回滚与单例状态复位。
import fs from "node:fs/promises";
import http from "node:http";
import { readGameCodeStatus } from "./game-code-status.mjs";
import { buildStopReport, readStopReport, writeStopReport } from "./process-manager-helpers.mjs";
import { backupServerLock, clearServerLock, writeServerLock } from "./runtime-lock.mjs";
import { DEFAULT_PORT, inspectDiscoveryOwner, listenWithFallback, throwIfLegacyOwner, throwIfVerifiedOwner } from "./server-helpers.mjs";

export function createServerLifecycle(ctx) {
  const {
    options,
    rootDir,
    runtimeDir,
    listenHost,
    gameVersionService,
    gameVersionScheduler,
    systemSettingsStore,
    runner,
    gameDataSyncService,
    alipayLoginService,
    requestGuard,
    singletonGuardFactory,
    singletonIdentityResolver,
    singletonGuardOptions,
    singletonHealthTimeoutMs,
  } = ctx;

  // 控制台退出时等自动化收尾的总上限（默认 60 秒，可用 AUTO_SHUTDOWN_DRAIN_TIMEOUT_MS 调整）。
  const shutdownDrainTimeoutMs = Math.max(
    0,
    Number(options.shutdownDrainTimeoutMs ?? process.env.AUTO_SHUTDOWN_DRAIN_TIMEOUT_MS ?? 60_000) || 0,
  );

  async function getGameVersionStatus() {
    const [version, data] = await Promise.all([
      gameVersionService.getStatus(),
      gameDataSyncService.getStatus(),
    ]);
    return {
      ...version,
      schedule: gameVersionScheduler.getStatus?.() || null,
      code: await readGameCodeStatus({
        rootDir,
        localVersion: version.localVersion,
        officialVersion: version.remoteVersion,
        comparison: version.comparison,
        fs: options.gameCodeStatusFs,
      }),
      data,
    };
  }

  async function listen(preferredPort = DEFAULT_PORT) {
    if (ctx.httpServer || ctx.singletonGuard) return;
    if (ctx.closing) {
      const error = new Error("The system server is stopping");
      error.code = "SYSTEM_SERVER_STOPPING";
      throw error;
    }
    ctx.shutdownRunnerStopped = false;
    let restoreAttempted = false;
    let schedulerStarted = false;
    try {
      ctx.serverIdentity = await singletonIdentityResolver(runtimeDir, singletonGuardOptions);
      const inspectOwner = () => inspectDiscoveryOwner({
        runtimeDir,
        rootDir,
        identity: ctx.serverIdentity,
        timeoutMs: singletonHealthTimeoutMs,
      });
      const preflightOwner = await inspectOwner();
      throwIfLegacyOwner(preflightOwner);

      ctx.singletonGuard = await singletonGuardFactory({
        ...singletonGuardOptions,
        runtimeDir,
        identity: ctx.serverIdentity,
        inspectOwner,
      });
      ctx.serverIdentity = {
        ...ctx.serverIdentity,
        instanceId: ctx.singletonGuard.instanceId || ctx.serverIdentity.instanceId,
        canonicalRuntimeDir: ctx.singletonGuard.canonicalRuntimeDir || ctx.serverIdentity.canonicalRuntimeDir,
        guardName: ctx.singletonGuard.guardName || ctx.serverIdentity.guardName,
      };

      const postAcquireOwner = await inspectOwner();
      throwIfVerifiedOwner(postAcquireOwner);
      await backupServerLock(runtimeDir, { instanceId: ctx.serverIdentity.instanceId });

      await gameDataSyncService.initialize?.();

      if (await systemSettingsStore.exists()) {
        requestGuard.setAllowedHosts((await systemSettingsStore.read()).allowedHosts);
      }
      ctx.httpServer = http.createServer(ctx.handle);
      ctx.port = await listenWithFallback(ctx.httpServer, preferredPort, listenHost);
      ctx.host = ctx.httpServer.address()?.address || "0.0.0.0";
      ctx.discoveryStartedAt = new Date().toISOString();
      await writeDiscovery("starting");
      ctx.discoveryWritten = true;

      restoreAttempted = true;
      await runner.restoreDesiredLoops?.();
      gameVersionScheduler.start?.();
      schedulerStarted = true;
      await writeDiscovery("ready");
    } catch (error) {
      await rollbackStartup({ restoreAttempted, schedulerStarted });
      throw error;
    }
  }

  async function close(options = {}) {
    if (ctx.closePromise) return ctx.closePromise;
    ctx.closePromise = closeInternal(options).finally(() => {
      ctx.closePromise = null;
    });
    return ctx.closePromise;
  }

  async function closeInternal(options = {}) {
    if (!ctx.httpServer && !ctx.singletonGuard && !ctx.discoveryWritten) return;
    ctx.closing = true;
    let firstError = null;
    const cleanup = async (operation) => {
      try {
        await operation();
      } catch (error) {
        firstError ||= error;
      }
    };
    try {
      if (ctx.discoveryWritten) await cleanup(() => writeDiscovery("stopping"));
      await cleanup(async () => gameVersionScheduler.stop?.());
      await cleanup(async () => alipayLoginService.dispose?.());
      if (options.stopRunner !== false && !ctx.shutdownRunnerStopped && runner?.stop) {
        await cleanup(async () => {
          // 关闭控制台先给自动化收尾（动作级停止边界 + 分阶段强杀在 runner 里实现），
          // 但控制台退出不能被单个卡死账号无限拖住：超过总上限就继续关 HTTP 服务，
          // 并把「上次退出时有任务没收完」写进 runtime/system/last-stop.json。
          await drainRunnerWithTimeout({
            timeoutMs: shutdownDrainTimeoutMs,
            runtimeDir,
            runner,
          });
          ctx.shutdownRunnerStopped = true;
        });
      }
      await cleanup(closeHttpServer);
      if (ctx.discoveryWritten && ctx.serverIdentity?.instanceId) {
        await cleanup(() => clearServerLock(runtimeDir, { instanceId: ctx.serverIdentity.instanceId }));
      }
      if (ctx.singletonGuard) await cleanup(() => ctx.singletonGuard.release());
    } finally {
      resetServerLifecycleState();
      ctx.closing = false;
    }
    if (firstError) throw firstError;
  }

  async function writeDiscovery(lifecycle) {
    ctx.discoveryLifecycle = lifecycle;
    await writeServerLock({
      runtimeDir,
      rootDir,
      port: ctx.port,
      instanceId: ctx.serverIdentity.instanceId,
      canonicalRuntimeDir: ctx.serverIdentity.canonicalRuntimeDir,
      guardName: ctx.serverIdentity.guardName,
      lifecycle,
      startedAt: ctx.discoveryStartedAt,
      discoveryToken: ctx.discoveryToken,
    });
  }

  async function rollbackStartup({ restoreAttempted, schedulerStarted }) {
    if (schedulerStarted) {
      try {
        await gameVersionScheduler.stop?.();
      } catch {}
    }
    if (restoreAttempted && runner?.stop) {
      try {
        if (runner.shutdown) await runner.shutdown();
        else await runner.stop(null);
        ctx.shutdownRunnerStopped = true;
      } catch {}
    }
    try {
      await closeHttpServer();
    } catch {}
    if (ctx.discoveryWritten && ctx.serverIdentity?.instanceId) {
      try {
        await clearServerLock(runtimeDir, { instanceId: ctx.serverIdentity.instanceId });
      } catch {}
    }
    if (ctx.singletonGuard) {
      try {
        await ctx.singletonGuard.release();
      } catch {}
    }
    resetServerLifecycleState();
  }

  // 退出前收尾：等 runner 把在跑的自动化停干净，最长等 timeoutMs。
  // 超时不抛错（否则关服务会被一个卡死账号绑架），只记录 timedOut + 仍未停的账号。
  async function drainRunnerWithTimeout({ timeoutMs, runtimeDir: dir, runner: automationRunner }) {
    const drain = (async () => {
      if (automationRunner.shutdown) await automationRunner.shutdown();
      else await automationRunner.stop(null);
    })();
    const guarded = drain.then(
      () => ({ kind: "done" }),
      (error) => ({ kind: "error", error }),
    );
    let timedOut = false;
    if (timeoutMs > 0) {
      let timer = null;
      const timeout = new Promise((resolve) => {
        timer = setTimeout(() => resolve({ kind: "timeout" }), timeoutMs);
        timer.unref?.();
      });
      const outcome = await Promise.race([guarded, timeout]);
      clearTimeout(timer);
      timedOut = outcome.kind === "timeout";
      if (outcome.kind === "error") throw outcome.error;
      if (outcome.kind === "timeout") {
        const pendingProfiles = await listRunningProfiles(automationRunner);
        await writeStopReportSafely(dir, buildStopReport({
          scope: "all",
          trigger: "shutdown",
          results: [],
          timedOut: true,
          pendingProfiles,
        }));
        return { timedOut: true, pendingProfiles };
      }
      return { timedOut: false, pendingProfiles: [] };
    }
    const outcome = await guarded;
    if (outcome.kind === "error") throw outcome.error;
    return { timedOut: false, pendingProfiles: [] };
  }

  async function listRunningProfiles(automationRunner) {
    try {
      const snapshot = automationRunner.snapshot
        ? await automationRunner.snapshot()
        : await automationRunner.runtime?.();
      const activeByProfile = snapshot?.activeByProfile || {};
      return Object.keys(activeByProfile);
    } catch {
      return [];
    }
  }

  async function writeStopReportSafely(dir, report) {
    try {
      await writeStopReport(dir, report);
    } catch (error) {
      console.warn(JSON.stringify({
        step: "stopReportWriteFailed",
        message: error?.message || String(error),
      }));
    }
  }

  async function closeHttpServer() {
    const current = ctx.httpServer;
    ctx.httpServer = null;
    if (!current?.listening) return;
    await new Promise((resolve, reject) => {
      current.close((error) => (error ? reject(error) : resolve()));
    });
  }

  function resetServerLifecycleState() {
    ctx.httpServer = null;
    ctx.host = null;
    ctx.port = null;
    ctx.singletonGuard = null;
    ctx.serverIdentity = null;
    ctx.discoveryLifecycle = null;
    ctx.discoveryStartedAt = null;
    ctx.discoveryWritten = false;
  }

  return { getGameVersionStatus, listen, close, closeInternal, writeDiscovery, rollbackStartup, closeHttpServer, resetServerLifecycleState };
}
