// 经验保护线（ws 包装层）：把经验保护判定套到 ws 请求与账号指令网关上。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（第三步第 4 批），逻辑零改动。
// 搬出后网关层（game-protocol-gateway.mjs）不再反向依赖经验保护层，成环隐患解除。
// ⚠️ 不含模块级可变状态（见 progress.md 第 3 批）。

import { createAccountCommandGateway, createExperienceCommandClient } from "./account-command-gateway.mjs";
import { summarizeAccountLevel } from "./automation-config-cache.mjs";
import {
  ExperienceActionBlockedError,
  ExperienceGuardStopError,
  isSessionExpiredError,
  isUserStoppedError,
  isWsRequestTimeoutError,
  runAtAutomationRequestBoundary,
} from "./automation-errors.mjs";
import {
  buildExperienceSettlementAudit,
  classifyAutomationExperienceInterface,
  isAuthorizedTeamColdStartRequest,
  logExperienceGuardActionSkip,
  refreshExperienceGuardSync,
  summarizeExperienceGuard,
  summarizeLand,
} from "./automation-experience-guard-line.mjs";
import {
  formatExperienceGuardThresholdPercent,
  getExperienceGuardMode,
  getExperienceGuardThresholdPercent,
} from "./automation-settings-readers.mjs";
import {
  createPersistentExperienceLevelGuard,
  resolveExperienceGuardStatePath,
} from "./experience-guard-state.mjs";
import {
  DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT,
  estimateExperienceAction,
  evaluateExperienceAction,
  isValidExperienceGuardThresholdPercent,
  loadExperienceSettlementConfig,
} from "./experience-settlement.mjs";
import { washResponse } from "./game-protocol-codec.mjs";
import { mergeGameSync as mergeLandSync, parseExperienceSettlementEvidence } from "./garden-state.mjs";
import { ORDER_CUSTOMER_IFACES, ORDER_PALACE_IFACES, summarizeOrderCustomerStatus, summarizeOrderFlowerStatus } from "./order-state.mjs";
import { validateResidentOrderAfterAuthorityRefresh } from "./automation-order-authority.mjs";

export function createExperienceGuardedWs(ws, gsToken, syncRef, options = {}) {
  return createExperienceCommandClient(ws, gsToken, syncRef, options, {
    DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT,
    ExperienceActionBlockedError,
    ExperienceGuardStopError,
    buildExperienceSettlementAudit,
    classifyAutomationExperienceInterface,
    estimateExperienceAction,
    evaluateExperienceAction,
    formatExperienceGuardThresholdPercent,
    getExperienceGuardThresholdPercent,
    isAuthorizedTeamColdStartRequest,
    isValidExperienceGuardThresholdPercent,
    loadExperienceSettlementConfig,
    logExperienceGuardActionSkip,
    mergeLandSync,
    parseExperienceSettlementEvidence,
    refreshExperienceGuardSync,
    summarizeAccountLevel,
    summarizeExperienceGuard,
    washResponse,
    isSessionExpiredError,
    isWsRequestTimeoutError,
    isUserStoppedError,
  });
}

export function createAutomationAccountCommandGateway(
  transport,
  gsToken,
  syncValue,
  options = {},
) {
  const syncRef = { current: syncValue };
  const experienceLevelGuard = createAutomationExperienceLevelGuard(options);
  const profileId = String(options.profileId || process.env.PROFILE_ID || "default");
  const contextRef = {
    ...options,
    profileId,
    experienceLevelGuard,
    // 网关每轮调它：follow 模式阈值按 0、布防安全阀继续生效、observe/getDecision 带 mode。
    // 允许调用方注入（测试/单轮覆盖用），与其它 options 的回退写法保持一致。
    getExperienceGuardMode:
      options.getExperienceGuardMode || (() => getExperienceGuardMode()),
    resolveProtectedActionSettlement:
      options.resolveProtectedActionSettlement || resolveProtectedActionSettlement,
    validateActionAfterAuthorityRefresh:
      options.validateActionAfterAuthorityRefresh || validateResidentOrderAfterAuthorityRefresh,
  };
  return createAccountCommandGateway({
    transport,
    token: gsToken,
    syncRef,
    contextRef,
    createExperienceClient: (
      safeTransport,
      defaultToken,
      sharedSyncRef,
      sharedContextRef,
    ) => createExperienceGuardedWs(
      safeTransport,
      defaultToken,
      sharedSyncRef,
      sharedContextRef,
    ),
    runAtRequestBoundary: runAtAutomationRequestBoundary,
    onRateLimited: ({ iface, backoffMs, message }) => {
      console.log(JSON.stringify({
        step: "requestRateLimited",
        profileId,
        iface,
        backoffMs,
        message: String(message).slice(0, 500),
      }));
    },
    requestGate: options.repeatedBusinessRejectionBreaker || null,
  });
}

export function stableSettlementSnapshot(value) {
  if (Array.isArray(value)) return value.map((item) => stableSettlementSnapshot(item));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, stableSettlementSnapshot(value[key])]),
  );
}

export function isProtectedActionAuthorityIface(actionIface, authorityIface) {
  if (actionIface === "gs.usrLand.harvest" || actionIface === "gs.usrLand.harvestOneKey") {
    return authorityIface === "gs.usrLand.refresh";
  }
  if (actionIface.startsWith("gs.orderFlower.finish")) {
    return new Set(["gs.orderFlower.enter", "gs.orderFlower.refreshOrder"]).has(authorityIface);
  }
  if (actionIface === ORDER_CUSTOMER_IFACES.finishOrder) {
    return authorityIface === "gs.orderCustomer.enter"
      || authorityIface === "gs.orderCustomer.refreshOrder";
  }
  if (actionIface === ORDER_PALACE_IFACES.finishOrder) {
    return authorityIface === ORDER_PALACE_IFACES.enter
      || authorityIface === ORDER_PALACE_IFACES.refreshOrder;
  }
  return false;
}

export function resolveProtectedActionSettlement({
  pending,
  responseIface,
  syncValue,
  recoveryRequest = null,
} = {}) {
  const actionIface = String(pending?.iface || "");
  const authorityIface = String(responseIface || "");
  const legacyRecovery = recoveryRequest
    && !recoveryRequest.invalid
    && recoveryRequest.recoveryMode === "legacy-unverified"
    && recoveryRequest.pendingRequestId === pending?.requestId;
  if (legacyRecovery) {
    if (!isProtectedActionAuthorityIface(actionIface, authorityIface)) {
      return { status: "not-applicable" };
    }
    return {
      status: "rejected",
      source: "operator-confirmed-legacy-recovery",
      reason: recoveryRequest.operatorReason || "operator-confirmed-legacy-recovery",
      recoveryRequestId: recoveryRequest.requestId,
    };
  }
  if (actionIface === "gs.usrLand.harvest" || actionIface === "gs.usrLand.harvestOneKey") {
    if (authorityIface !== "gs.usrLand.refresh") {
      return { status: "not-applicable" };
    }
    const landId = Number(pending?.actionArgs?.landId);
    if (!Number.isFinite(landId)) {
      return {
        status: "unknown",
        source: authorityIface,
        reason: "harvest-land-id-missing",
      };
    }
    const row = summarizeLand(syncValue).rows.find((item) => item.landId === landId);
    if (!row) {
      return {
        status: "unknown",
        source: authorityIface,
        reason: "harvest-land-not-present-in-authority",
      };
    }
    if (!row.mature) {
      return {
        status: "confirmed",
        source: authorityIface,
        reason: "harvest-land-no-longer-mature",
      };
    }
    const beforeSnapshot = pending?.actionEvidence?.land?.snapshot;
    const currentLand = syncValue?.usrLandTot?.usrLand?.landMap?.[String(landId)]
      ?? syncValue?.usrLandTot?.usrLand?.landMap?.[landId]
      ?? null;
    const recoveryMatches = Boolean(
      recoveryRequest
      && !recoveryRequest.invalid
      && recoveryRequest.pendingRequestId === pending.requestId
      && beforeSnapshot
      && currentLand
      && JSON.stringify(stableSettlementSnapshot(currentLand))
        === JSON.stringify(stableSettlementSnapshot(beforeSnapshot)),
    );
    return recoveryMatches
      ? {
          status: "rejected",
          source: authorityIface,
          reason: "harvest-land-still-mature-matches-before-action",
          recoveryRequestId: recoveryRequest.requestId,
        }
      : {
          status: "unknown",
          source: authorityIface,
          reason: beforeSnapshot
            ? "harvest-land-still-mature-authority-changed"
            : "harvest-land-still-mature-missing-before-fingerprint",
        };
  }

  if (actionIface.startsWith("gs.orderFlower.finish")) {
    if (!new Set(["gs.orderFlower.enter", "gs.orderFlower.refreshOrder"]).has(authorityIface)) {
      return { status: "not-applicable" };
    }
    const boxId = pending?.actionArgs?.boxId ?? pending?.actionArgs?.orderId;
    if (boxId == null) {
      return { status: "unknown", source: authorityIface, reason: "flower-order-id-missing" };
    }
    const order = summarizeOrderFlowerStatus(syncValue).ordinary?.orders
      ?.find((item) => String(item.boxId) === String(boxId));
    return order
      ? { status: "unknown", source: authorityIface, reason: "flower-order-still-present" }
      : { status: "confirmed", source: authorityIface, reason: "flower-order-no-longer-present" };
  }

  if (actionIface === ORDER_CUSTOMER_IFACES.finishOrder) {
    if (authorityIface !== "gs.orderCustomer.enter" && authorityIface !== "gs.orderCustomer.refreshOrder") {
      return { status: "not-applicable" };
    }
    const npcId = pending?.actionArgs?.npcId;
    if (npcId == null) {
      return { status: "unknown", source: authorityIface, reason: "customer-order-id-missing" };
    }
    const order = summarizeOrderCustomerStatus(syncValue).orders
      ?.find((item) => String(item.npcId) === String(npcId));
    return order
      ? { status: "unknown", source: authorityIface, reason: "customer-order-still-present" }
      : { status: "confirmed", source: authorityIface, reason: "customer-order-no-longer-present" };
  }

  if (actionIface === ORDER_PALACE_IFACES.finishOrder) {
    if (authorityIface !== ORDER_PALACE_IFACES.enter && authorityIface !== ORDER_PALACE_IFACES.refreshOrder) {
      return { status: "not-applicable" };
    }
    return {
      status: "unknown",
      source: authorityIface,
      reason: "palace-order-authority-does-not-identify-finished-action",
    };
  }

  return { status: "not-applicable" };
}

export function createAutomationExperienceLevelGuard(options = {}) {
  const profileId = String(options.profileId || process.env.PROFILE_ID || "default");
  const experienceGuardStatePath = resolveExperienceGuardStatePath({
    statePath: options.experienceGuardStatePath || process.env.EXPERIENCE_GUARD_STATE_PATH,
    settingsPath: options.profileSettingsPath || process.env.PROFILE_SETTINGS_PATH,
    profileId,
  });
  const experienceLevelGuard = options.experienceLevelGuard
    || (experienceGuardStatePath
      ? createPersistentExperienceLevelGuard({
          profileId,
          statePath: experienceGuardStatePath,
          requireIdentity: true,
          // 可审计日志：follow 模式每次自动跟进都会发一条（protect 模式永不触发）。
          // 字段：step/profileId/fromLevel/toLevel/source/observedAt。
          onEvent: (event) => {
            console.log(JSON.stringify({ ...event, pid: process.pid }));
          },
          rearmPath:
            options.experienceGuardRearmPath
            || process.env.EXPERIENCE_GUARD_REARM_PATH,
        })
      : null);
  return experienceLevelGuard;
}
