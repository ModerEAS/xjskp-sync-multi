// 账号服务：读取可执行账号、启动/停止/一次性运行、批量启停、验证与列表。
import { planCapturedCredentialWrite } from "./alipay-credential-merge.mjs";
import { REQUIRED_CREDENTIAL_FIELDS } from "./credentials.mjs";
import { normalizeMaxParallelTasks } from "./process-manager.mjs";
import { PROFILE_SETTINGS_PROTOCOL_VERSION } from "./profile-settings-protocol.mjs";
import { SESSION_EXPIRED_EXIT_CODE, VALIDATION_SESSION_EXPIRED_MESSAGE, resolveWithinRoot, uniqueProfileIds, withoutProfileSettingsState } from "./server-helpers.mjs";
import { readJsonFileSafe } from "./status-store.mjs";

export function createProfileService(ctx) {
  const {
    options,
    runtimeDir,
    profileStore,
    accountResetService,
    profileOperationCoordinator,
    deriveBabiCredentialValues,
    runner,
    profileSettingsService,
    legacyMigrator,
  } = ctx;

  async function loadExecutableProfile(profileId, options = {}) {
    await accountResetService.assertProfileReady(profileId);
    const profile = await profileStore.getProfile(profileId);
    // 先做完整性检查再解密：否则 loadProfileEnv 只会抛一句英文 "missing credentials"，
    // 控制台既拿不到 missingFields，也无法给出可读提示。
    const missingFields = Array.isArray(profile.missingFields) ? profile.missingFields : [];
    if (missingFields.length) {
      const err = new Error(`账号凭据不全：缺少 ${missingFields.join(" / ")}，请重新扫码或导入完整凭据后再试。`);
      err.code = "PROFILE_CREDENTIALS_INCOMPLETE";
      err.statusCode = 422;
      err.missingFields = missingFields;
      throw err;
    }
    const env = await profileStore.loadProfileEnv(profileId);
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
    if (mode === "loop") {
      return await ctx.profileStartCoordination.startManualLoop(profileId);
    }
    return await ctx.profileStartCoordination.runManualOnce(profileId, mode);
  }

  // 扫码登录抓到的凭据：优先写回同一 PC_USER_ID 的账号，其次写回发起扫码的账号，
  // 都没有时新建账号。
  async function applyCapturedAlipayCredentials(captured, context = {}) {
    const pcUserId = String(captured?.pcUserId || "").trim();
    const pcToken = String(captured?.pcToken || "").trim();
    const ctoken = String(captured?.ctoken || "").trim();
    if (!pcToken) {
      const error = new Error("未读取到 PC_TOKEN，请重新扫码登录");
      error.code = "ALIPAY_LOGIN_MISSING_TOKEN";
      throw error;
    }
    if (!pcUserId) {
      const error = new Error("未读取到 PC_USER_ID，请重新扫码登录");
      error.code = "ALIPAY_LOGIN_MISSING_USER_ID";
      throw error;
    }

    const profiles = await profileStore.listProfiles();
    let target = profiles.find((item) => item.pcUserId === pcUserId) || null;
    if (!target && context.profileId) {
      const requested = profiles.find((item) => item.id === context.profileId) || null;
      if (requested && (!requested.pcUserId || requested.pcUserId === pcUserId)) {
        target = requested;
      }
    }

    // 扫码只能读到 PC 三项；BABI_TOKEN / OPEN_ID 不驻留在网页上。
    // 写回规则：页面读到的字段才覆盖，读不到的一律沿用档案旧值，绝不用空值覆盖；
    // 旧值也缺失时才现场换发（deriveBabiCredentials），并且只在缺字段时才换发，
    // 避免每次扫码都多建一次游戏会话。
    const existing = target?.id
      ? await profileStore
        .loadProfileCredentialFields(target.id, REQUIRED_CREDENTIAL_FIELDS)
        .catch(() => ({}))
      : {};

    let derived = null;
    let deriveError = null;
    const needsDerived = !existing.BABI_TOKEN || !existing.OPEN_ID;
    if (needsDerived && ctoken) {
      try {
        derived = await deriveBabiCredentialValues({
          CTOKEN: ctoken,
          PC_TOKEN: pcToken,
          PC_USER_ID: pcUserId,
        });
      } catch (error) {
        deriveError = error;
      }
    }

    const plan = planCapturedCredentialWrite({
      captured: { ctoken, pcUserId, pcToken },
      existing,
      derived,
    });

    if (deriveError) {
      console.error(JSON.stringify({
        step: "alipayCredentialDeriveFailed",
        profileId: target?.id || pcUserId,
        code: deriveError.code || null,
        message: String(deriveError.message || deriveError).slice(0, 300),
        missingFields: plan.missingFields,
      }));
    }
    if (plan.missingFields.length) {
      console.warn(JSON.stringify({
        step: "alipayCredentialFieldsMissing",
        profileId: target?.id || pcUserId,
        missingFields: plan.missingFields,
        preservedFields: plan.preservedFields,
        creatingNewProfile: !target?.id,
      }));
      // 新建档案缺字段会直接把账号锁死在「凭据不全」，宁可本次扫码失败也不写半个档案
      if (!target?.id) {
        const error = new Error(
          `扫码只拿到 ${plan.capturedFields.join(" / ")}，`
          + `无法补齐 ${plan.missingFields.join(" / ")}（换发失败或未执行）；已中止写回，请改用「导入凭据」补齐后再启动。`,
        );
        error.code = "ALIPAY_LOGIN_MISSING_DERIVED_CREDENTIALS";
        error.missingFields = plan.missingFields;
        throw error;
      }
    }

    const credentialSummary = {
      capturedFields: plan.capturedFields,
      preservedFields: plan.preservedFields,
      derivedFields: plan.derivedFields,
      missingFields: plan.missingFields,
    };

    return await profileOperationCoordinator.runCanonical(
      target?.id || pcUserId,
      async () => {
        const imported = await profileStore.importProfile({
          id: target?.id || pcUserId,
          label: target?.label || `账号 ${pcUserId.slice(-4)}`,
          credentials: plan.credentials,
        });
        // importProfile 的返回值只按本次传入的字段判定完整性，这里重新读一次完整档案
        const profile = await profileStore.getProfile(imported.id).catch(() => imported);
        if (profile.hasCredentials && Array.isArray(profile.missingFields) && profile.missingFields.length === 0) {
          // 完整新登录凭据已落盘：确认后清除同一账号旧的会话过期阻塞，不自动启动。
          await runner.confirmFreshLogin(imported.id);
        }
        return { profile, credentialSummary };
      },
    );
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
    const maxParallelTasks = normalizeMaxParallelTasks(runtimeBefore.maxParallelTasks);
    if (maxParallelTasks !== null && runningCount + candidates.length > maxParallelTasks) {
      return {
        error: "MAX_PARALLEL_TASKS_REACHED",
        message: `最多只能同时运行 ${maxParallelTasks} 个账号`,
        started: [],
        skipped,
        runningCount,
        maxParallelTasks,
      };
    }

    const startResults = await Promise.all(candidates.map(async (profileId) => {
      try {
        return { profileId, task: await runProfileAutomation(profileId, "loop") };
      } catch (err) {
        return {
          profileId,
          error: {
            reason: err.code || "start-failed",
            message: err.message || "启动失败",
          },
        };
      }
    }));
    const started = [];
    for (const result of startResults) {
      if (result.task) {
        started.push(result.task);
      } else {
        skipped.push({ profileId: result.profileId, ...result.error });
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
        maxParallelTasks: runtimeAfter.maxParallelTasks ?? runtimeBefore.maxParallelTasks ?? null,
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
      maxParallelTasks: runtimeAfter.maxParallelTasks ?? runtimeBefore.maxParallelTasks ?? null,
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

  async function listProfilesWithLegacyMigration() {
    const profiles = await profileStore.listProfiles();
    const committedProfiles = await Promise.all(
      profiles.map((profile) => buildCommittedProfileListItem(profile)),
    );
    if (profiles.some((profile) => profile.hasCredentials)) {
      return {
        settingsProtocolVersion: PROFILE_SETTINGS_PROTOCOL_VERSION,
        profiles: committedProfiles,
        legacyMigration: { attempted: false, migrated: false },
      };
    }

    const status = await legacyMigrator.inspect();
    if (!status.complete) {
      return {
        settingsProtocolVersion: PROFILE_SETTINGS_PROTOCOL_VERSION,
        profiles: committedProfiles,
        legacyMigration: { attempted: false, migrated: false, status },
      };
    }

    return {
      settingsProtocolVersion: PROFILE_SETTINGS_PROTOCOL_VERSION,
      profiles: committedProfiles,
      legacyMigration: { attempted: false, migrated: false, status },
    };
  }

  async function buildCommittedProfileListItem(profile) {
    const committed = await profileSettingsService.readCommitted(profile.id);
    if (committed.body?.profile) {
      return {
        ...committed.body.profile,
        runtimeSyncStatus: committed.body.runtimeSyncStatus,
        ...(committed.body.error
          ? { settingsStateError: committed.body.error }
          : {}),
      };
    }
    return {
      ...withoutProfileSettingsState(profile),
      runtimeSyncStatus: committed.body?.runtimeSyncStatus || "degraded",
      settingsStateError: committed.body?.error || "PROFILE_SETTINGS_RUNTIME_DEGRADED",
      ...(committed.body?.collisionSources
        ? { collisionSources: committed.body.collisionSources }
        : {}),
    };
  }

  return { loadExecutableProfile, assertRunnableSession, runProfileAutomation, applyCapturedAlipayCredentials, bulkStartProfiles, bulkStopProfiles, readValidatedServerInfo, buildValidationFailure, listProfilesWithLegacyMigration, buildCommittedProfileListItem };
}
