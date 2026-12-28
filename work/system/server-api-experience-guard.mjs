// 经验保护 API：结算恢复请求与按账号的经验保护读写。
import { createExperienceGuardRearmRequest, createExperienceGuardSettlementRecoveryRequest, createPersistentExperienceLevelGuard } from "../experience-guard-state.mjs";
import { NOT_HANDLED, decodeCanonicalProfileId, isRunnerProfileActive, resolveWithinRoot, sendJson } from "./server-helpers.mjs";

export async function apiExperienceGuardSettlement(ctx, req, res, url) {
  const {
    runtimeDir,
    profileStore,
    accountResetService,
    profileOperationCoordinator,
    runner,
    requestGuard,
  } = ctx;

  const legacySettlementResolutionRoute = url.pathname.match(/^\/api\/profiles\/([^/]+)\/experience-guard\/resolve-legacy-settlement\/?$/);
  if (legacySettlementResolutionRoute && req.method === "POST") {
    const profileId = decodeCanonicalProfileId(legacySettlementResolutionRoute[1]);
    await accountResetService.assertProfileReady(profileId);
    await profileStore.getProfile(profileId);
    const body = await requestGuard.readJsonBody(req);
    try {
      if (body?.legacyUnverified !== true) {
        const error = new Error("Legacy settlement resolution requires explicit unverified confirmation");
        error.code = "EXPERIENCE_GUARD_SETTLEMENT_LEGACY_CONFIRMATION_REQUIRED";
        throw error;
      }
      const resolved = await profileOperationCoordinator.runCanonical(profileId, async () => {
        if (await isRunnerProfileActive(runner, profileId)) {
          const error = new Error("Stop the account before resolving a settlement without an execution fingerprint");
          error.code = "EXPERIENCE_GUARD_SETTLEMENT_LEGACY_ACCOUNT_RUNNING";
          throw error;
        }
        const statePath = resolveWithinRoot(
          runtimeDir,
          "system",
          "experience-guards",
          `${profileId}.json`,
        );
        const request = createExperienceGuardSettlementRecoveryRequest({
          profileId,
          statePath,
          pendingRequestId: body?.pendingRequestId,
          expectedStateRevision: body?.expectedStateRevision,
          confirmed: body?.confirm === true,
          legacyUnverified: true,
          operatorReason: body?.operatorReason,
        });
        const guard = createPersistentExperienceLevelGuard({ profileId, statePath });
        const state = guard.resolveProtectedAction({
          requestId: request.pendingRequestId,
          outcome: "rejected",
          recoveryRequestId: request.requestId,
          source: "operator-confirmed-legacy-recovery",
          reason: request.operatorReason,
        });
        return { request, state };
      });
      sendJson(res, 200, {
        profileId,
        resolutionState: "resolved-operator-confirmed-legacy-recovery",
        request: resolved.request,
        state: resolved.state,
      });
    } catch (error) {
      const statusCode = [
        "EXPERIENCE_GUARD_SETTLEMENT_LEGACY_CONFIRMATION_REQUIRED",
        "EXPERIENCE_GUARD_SETTLEMENT_CONFIRMATION_REQUIRED",
        "EXPERIENCE_GUARD_SETTLEMENT_LEGACY_OPERATOR_REASON_REQUIRED",
      ].includes(error?.code)
        ? 400
        : 409;
      sendJson(res, statusCode, {
        error: error?.code || "EXPERIENCE_GUARD_SETTLEMENT_LEGACY_RESOLUTION_FAILED",
        message: error?.message || String(error),
        currentStateRevision: error?.currentStateRevision ?? null,
      });
    }
    return;
  }

  const settlementRecoveryRoute = url.pathname.match(/^\/api\/profiles\/([^/]+)\/experience-guard\/recover-settlement\/?$/);
  if (settlementRecoveryRoute && req.method === "POST") {
    const profileId = decodeCanonicalProfileId(settlementRecoveryRoute[1]);
    await accountResetService.assertProfileReady(profileId);
    await profileStore.getProfile(profileId);
    const body = await requestGuard.readJsonBody(req);
    const statePath = resolveWithinRoot(
      runtimeDir,
      "system",
      "experience-guards",
      `${profileId}.json`,
    );
    try {
      const request = createExperienceGuardSettlementRecoveryRequest({
        profileId,
        statePath,
        pendingRequestId: body?.pendingRequestId,
        expectedStateRevision: body?.expectedStateRevision,
        confirmed: body?.confirm === true,
      });
      sendJson(res, 202, {
        profileId,
        recoveryState: "pending-authoritative-settlement-confirmation",
        request,
      });
    } catch (error) {
      const statusCode = error?.code === "EXPERIENCE_GUARD_SETTLEMENT_RECOVERY_CONFIRMATION_REQUIRED"
        ? 400
        : 409;
      sendJson(res, statusCode, {
        error: error?.code || "EXPERIENCE_GUARD_SETTLEMENT_RECOVERY_FAILED",
        message: error?.message || String(error),
        currentStateRevision: error?.currentStateRevision ?? null,
      });
    }
    return;
  }

  return NOT_HANDLED;
}

export async function apiExperienceGuard(ctx, req, res, url, profileId, action) {
  const {
    runtimeDir,
    profileStore,
    accountResetService,
    requestGuard,
  } = ctx;

  if (action === "experience-guard" && req.method === "GET") {
    await accountResetService.assertProfileReady(profileId);
    await profileStore.getProfile(profileId);
    const statePath = resolveWithinRoot(
      runtimeDir,
      "system",
      "experience-guards",
      `${profileId}.json`,
    );
    const guard = createPersistentExperienceLevelGuard({ profileId, statePath });
    const snapshot = guard.getObservationSnapshot();
    sendJson(res, 200, {
      profileId,
      state: snapshot.state,
      pendingRearm: snapshot.pendingRearm,
      pendingSettlement: snapshot.pendingSettlement,
      pendingSettlementRecovery: snapshot.pendingSettlementRecovery,
    });
    return;
  }

  if (action === "experience-guard" && req.method === "POST") {
    await accountResetService.assertProfileReady(profileId);
    await profileStore.getProfile(profileId);
    const body = await requestGuard.readJsonBody(req);
    const statePath = resolveWithinRoot(
      runtimeDir,
      "system",
      "experience-guards",
      `${profileId}.json`,
    );
    try {
      const request = createExperienceGuardRearmRequest({
        profileId,
        statePath,
        expectedStateRevision: body?.expectedStateRevision,
        confirmed: body?.confirm === true,
      });
      sendJson(res, 202, {
        profileId,
        rearmState: "pending-authoritative-confirmation",
        request,
      });
    } catch (error) {
      const statusCode = error?.code === "EXPERIENCE_GUARD_REARM_CONFIRMATION_REQUIRED"
        ? 400
        : 409;
      sendJson(res, statusCode, {
        error: error?.code || "EXPERIENCE_GUARD_REARM_FAILED",
        message: error?.message || String(error),
        currentStateRevision: error?.currentStateRevision ?? null,
      });
    }
    return;
  }

  return NOT_HANDLED;
}

