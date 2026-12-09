// 团队订单运行时：会话运行时工厂、运行上下文构造、检查点调度。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（第三步第 11 批），逻辑零改动。
// ⚠️ 不含模块级可变状态（见 progress.md 第 3 批）。

import fs from "node:fs";
import path from "node:path";
import { isAccountCommandGateway } from "./account-command-gateway-core.mjs";
import { summarizeAccountLevel } from "./automation-config-cache.mjs";
import {
  isExperienceGuardError,
  isSessionExpiredError,
  isUserStoppedError,
  isWsRequestTimeoutError,
  throwIfAutomationStopped,
  wait,
} from "./automation-errors.mjs";
import { summarizeExperienceGuard } from "./automation-experience-guard-line.mjs";
import { logStructured, waitForAutomationDelay } from "./automation-session-ws.mjs";
import {
  getExperienceGuardMode,
  getExperienceGuardThresholdPercent,
  getTeamOrderGuardMultiplier,
  getTeamOrderPaidRenewProtectionEnabled,
  getTeamOrderTriggerProtectionEnabled,
} from "./automation-settings-readers.mjs";
import { refreshLazySync } from "./automation-sync-refresh.mjs";
import { getTeamOrderUserId } from "./customer-order-state.mjs";
import { known } from "./experience-settlement-common.mjs";
import { loadExperienceSettlementConfig } from "./experience-settlement-config.mjs";
import {
  calculateExperienceGuardThreshold,
  DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT,
  DEFAULT_TEAM_ORDER_GUARD_MULTIPLIER,
  isValidExperienceGuardThresholdPercent,
  isValidTeamOrderGuardMultiplier,
} from "./experience-settlement-threshold.mjs";
import { estimateExperienceAction } from "./experience-settlement.mjs";
import { schemas } from "./game-protocol-codec.mjs";
import { requestSync } from "./game-protocol-gateway.mjs";
import { extractResponseItemDelta } from "./garden-item-utils.mjs";
import { ITEM_IDS, mergeGameSync as mergeLandSync } from "./garden-state.mjs";
import { loadItemNameMap } from "./order-state.mjs";
import { loadFlowerNameMap } from "./status-format.mjs";
import {
  createTeamOrderArchive,
  createTeamOrderRunId,
} from "./team-order-archive.mjs";
import {
  evaluateTeamOrderTrigger,
  getAccountTeamOrderExperienceHistory,
  loadTeamOrderExperienceHistory,
  recordCompletedTeamOrderExperience,
  saveTeamOrderExperienceHistory,
} from "./team-order-experience-history.mjs";
import { createTeamOrderRunner } from "./team-order-runner.mjs";
import {
  evaluateTeamOrderCapability,
  getTeamOrderNobleExpAdd,
  loadTeamOrderConfig,
  selectEarliestStoredOrder,
  summarizeTeamOrder,
} from "./team-order-state.mjs";

export function createTeamOrderSessionRuntime(syncValue, options = {}) {
  const connection = {
    ws: null,
    gsToken: null,
  };
  const uid = getTeamOrderUserId(syncValue);
  const profileId = String(options.profileId || process.env.PROFILE_ID || uid || "default");
  let config = null;
  let configError = null;
  let fatalError = null;
  if (options.teamOrderConfig) {
    config = options.teamOrderConfig;
  } else {
    try {
      config = loadTeamOrderConfig();
    } catch (err) {
      configError = err;
    }
  }
  let latestSyncValue = syncValue;
  let latestContext = {};
  let activeArchiveIdentityKey = null;
  let activeArchiveState = null;
  const pendingArchiveStates = new Map();
  const archiveStatusDir =
    options.statusDir || process.env.STATUS_DOC_DIR || "outputs";
  const archiveFactory =
    options.createTeamOrderArchive || createTeamOrderArchive;
  const experienceSettlementConfig =
    options.experienceConfig || loadExperienceSettlementConfig();
  const teamOrderExperienceHistoryPath =
    options.teamOrderExperienceHistoryPath
    || path.join(path.resolve(String(archiveStatusDir)), "team-order-experience-history.json");
  let teamOrderExperienceHistory =
    loadTeamOrderExperienceHistory(teamOrderExperienceHistoryPath);
  let teamOrderReservation = null;
  let settledTeamExperienceDelta = null;
  const readExperienceGuardThresholdPercent = () => {
    // follow 模式阈值恒 0（与 getExperienceGuardThresholdPercent 同口径）：
    // 即使调用方显式注入了百分比，也不能把 follow 的"不设阈值"重新打开。
    if (getExperienceGuardMode() === "follow") return 0;
    const configured = typeof options.getExperienceGuardThresholdPercent === "function"
      ? options.getExperienceGuardThresholdPercent()
      : getExperienceGuardThresholdPercent();
    return isValidExperienceGuardThresholdPercent(configured)
      ? configured
      : DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT;
  };
  const readTeamOrderGuardMultiplier = () => {
    const configured = typeof options.getTeamOrderGuardMultiplier === "function"
      ? options.getTeamOrderGuardMultiplier()
      : getTeamOrderGuardMultiplier();
    return isValidTeamOrderGuardMultiplier(configured)
      ? configured
      : DEFAULT_TEAM_ORDER_GUARD_MULTIPLIER;
  };

  const reservationMatchesAction = (reservation, action) => (
    reservation?.triggerIface === (action?.iface ?? null)
    && JSON.stringify(reservation?.triggerArgs ?? null)
      === JSON.stringify(action?.args ?? null)
  );

  const releaseTeamOrderReservation = (reason) => {
    if (!teamOrderReservation) return null;
    const released = {
      teamOrderReservationId: teamOrderReservation.id,
      reason,
    };
    teamOrderReservation = null;
    settledTeamExperienceDelta = null;
    logStructured({
      step: "teamOrderExperienceReservationReleased",
      profileId,
      accountId: uid,
      ...released,
    });
    return released;
  };

  const cancelTriggerReservation = (
    action,
    reason = "resident-order-trigger-cancelled",
  ) => {
    if (!teamOrderReservation) return null;
    const reservationId =
      action?.teamTriggerDecision?.teamOrderReservationId ?? null;
    if (
      reservationId !== teamOrderReservation.id
      || !reservationMatchesAction(teamOrderReservation, action)
    ) {
      return null;
    }
    return releaseTeamOrderReservation(reason);
  };

  const getCurrentAccountHistory = () => getAccountTeamOrderExperienceHistory(
    teamOrderExperienceHistory,
    uid,
  );

  const getOrCreateTeamOrderReservation = (decision, currentSync, action = null) => {
    if (decision?.blocked !== false) return null;
    if (teamOrderReservation) return teamOrderReservation;
    const order = currentSync?.orderTeamTot?.orderTeam || {};
    settledTeamExperienceDelta = null;
    teamOrderReservation = {
      id: `team-exp-${profileId}-${crypto.randomUUID()}`,
      profileId,
      accountId: uid,
      createdAt: new Date().toISOString(),
      coldStartBypass: decision.coldStartBypass === true,
      accountHistoricalMaxTeamExp:
        decision.accountHistoricalMaxFinalExp ?? null,
      teamOrderGuardExp: decision.teamOrderGuardExp ?? null,
      triggeringResidentOrderMaxExp:
        decision.triggeringResidentOrderMaxExp ?? null,
      triggerIface: action?.iface ?? null,
      triggerArgs: action?.args ?? null,
      triggerDecision: null,
      orderStartTime: order.startTime ?? null,
    };
    return teamOrderReservation;
  };

  const evaluateExperienceTrigger = (
    currentSync,
    action = {},
    thresholdPercent = readExperienceGuardThresholdPercent(),
  ) => {
    if (teamOrderReservation?.triggerDecision) {
      const sameAction = reservationMatchesAction(teamOrderReservation, action);
      if (!sameAction) {
        const mismatch = {
          blocked: true,
          coldStartBypass: false,
          forceTriggerProtectionEnabled: true,
          reason: "team-trigger-reservation-action-mismatch",
          teamOrderReservationId: teamOrderReservation.id,
          triggerDecisionReused: false,
        };
        logStructured({
          step: "teamOrderExperienceTriggerDecisionBlocked",
          profileId,
          accountId: uid,
          iface: action?.iface ?? null,
          blocked: true,
          reason: mismatch.reason,
          teamOrderReservationId: teamOrderReservation.id,
        });
        return mismatch;
      }
      const reused = {
        ...teamOrderReservation.triggerDecision,
        teamOrderReservationId: teamOrderReservation.id,
        triggerDecisionReused: true,
      };
      logStructured({
        step: "teamOrderExperienceTriggerDecisionReused",
        profileId,
        accountId: uid,
        iface: action?.iface ?? null,
        blocked: reused.blocked,
        reason: reused.reason,
        teamOrderReservationId: teamOrderReservation.id,
      });
      return reused;
    }
    const accountLevel = summarizeAccountLevel(currentSync);
    const threshold = calculateExperienceGuardThreshold(
      accountLevel.requiredExp,
      thresholdPercent,
    );
    const estimate = estimateExperienceAction({
      iface: action?.iface,
      arg: action?.args || {},
      syncValue: currentSync,
      config: experienceSettlementConfig,
    });
    const history = getCurrentAccountHistory();
    const decision = evaluateTeamOrderTrigger({
      remainingLevelExp:
        accountLevel.currentExp != null && accountLevel.requiredExp != null
          ? accountLevel.requiredExp - accountLevel.currentExp
          : null,
      minimumRemainingExp: threshold.thresholdRemainingExp,
      triggeringResidentOrderMaxExp:
        estimate.known === true ? estimate.maxExp : null,
      triggerProtectionEnabled: getTeamOrderTriggerProtectionEnabled(),
      history,
      guardMultiplier: readTeamOrderGuardMultiplier(),
    });
    const result = {
      ...decision,
      triggeringResidentOrderMaxExp:
        estimate.known === true ? estimate.maxExp : null,
      predictionSource: estimate.source,
      predictedMinExp: estimate.minExp,
      predictedMaxExp: estimate.maxExp,
      thresholdPercent: threshold.thresholdPercent,
      thresholdRemainingExp: threshold.thresholdRemainingExp,
      protectionLimitExp: threshold.protectionLimitExp,
      remainingLevelExp:
        accountLevel.currentExp != null && accountLevel.requiredExp != null
          ? accountLevel.requiredExp - accountLevel.currentExp
          : null,
    };
    const reservation = getOrCreateTeamOrderReservation(result, currentSync, action);
    if (reservation) {
      result.teamOrderReservationId = reservation.id;
      result.triggerDecisionReused = false;
      reservation.triggerDecision = { ...result };
    }
    logStructured({
      step: "teamOrderExperienceTriggerDecision",
      profileId,
      accountId: uid,
      iface: action?.iface ?? null,
      blocked: result.blocked,
      reason: result.reason,
      coldStartBypass: result.coldStartBypass,
      remainingLevelExp: result.remainingLevelExp,
      thresholdPercent: result.thresholdPercent,
      thresholdRemainingExp: result.thresholdRemainingExp,
      minimumRemainingExp: result.minimumRemainingExp ?? null,
      triggeringResidentOrderMaxExp: result.triggeringResidentOrderMaxExp,
      accountHistoricalMaxTeamExp:
        result.accountHistoricalMaxFinalExp ?? null,
      teamOrderGuardExp: result.teamOrderGuardExp,
      requiredExperienceSpace: result.requiredExperienceSpace,
      teamOrderReservationId: result.teamOrderReservationId ?? null,
    });
    return result;
  };

  const recordCompletedExperience = (beforeSync, afterSync, result = {}) => {
    if (
      result?.handled !== true
      || !["server-ended", "order-max-reached"].includes(result?.finalReason)
    ) {
      return null;
    }
    const beforeExp = summarizeAccountLevel(beforeSync).currentExp;
    const afterExp = summarizeAccountLevel(afterSync).currentExp;
    const levelExpDelta = Number.isFinite(beforeExp) && Number.isFinite(afterExp)
      ? afterExp - beforeExp
      : null;
    const actualExpDelta = settledTeamExperienceDelta > 0
      ? settledTeamExperienceDelta
      : levelExpDelta;
    if (!(actualExpDelta > 0)) {
      releaseTeamOrderReservation("team-order-completed-without-positive-experience");
      return null;
    }
    const nextHistory = recordCompletedTeamOrderExperience({
      history: teamOrderExperienceHistory,
      accountId: uid,
      actualExpDelta,
      completed: true,
      settlementStatus: "completed",
    });
    saveTeamOrderExperienceHistory(teamOrderExperienceHistoryPath, nextHistory);
    teamOrderExperienceHistory = nextHistory;
    const accountHistory = getCurrentAccountHistory();
    const record = {
      actualExpDelta,
      accountHistoricalMaxTeamExp:
        accountHistory?.accountHistoricalMaxFinalExp ?? null,
      teamOrderReservationId: teamOrderReservation?.id ?? null,
    };
    releaseTeamOrderReservation("team-order-completed");
    logStructured({
      step: "teamOrderExperienceHistoryUpdated",
      profileId,
      accountId: uid,
      ...record,
    });
    return record;
  };

  const currentTeamOrderArchiveIdentity = (currentSync) => {
    const order = currentSync?.orderTeamTot?.orderTeam;
    const validTime = (value) => {
      if (value instanceof Date) return Number.isFinite(value.getTime());
      if (typeof value === "number") return Number.isFinite(value);
      if (typeof value === "string") {
        const text = value.trim();
        return text.length > 0 && Number.isFinite(Date.parse(text));
      }
      return false;
    };
    const firstValidTime = (...values) => {
      for (const value of values) {
        if (validTime(value)) return value;
      }
      return null;
    };
    const nowMs = Date.now();
    const summary = summarizeTeamOrder(currentSync, { config, nowMs });
    const storedOrder = summary.effectiveStatus === 0
      ? selectEarliestStoredOrder(order?.storedOrders || null, nowMs)
      : null;
    const startTime = firstValidTime(
      order?.startTime,
      order?.activeTime,
      order?.cTime,
      storedOrder?.startTime,
    );
    const activeTime = firstValidTime(
      order?.activeTime,
      storedOrder?.activeTime,
    );
    const createdTime = firstValidTime(
      order?.cTime,
      storedOrder?.cTime,
      storedOrder?.createTime,
      storedOrder?.createdTime,
    );
    if (startTime == null) return null;
    return {
      profileId,
      uid,
      startTime,
      activeTime,
      createdTime,
    };
  };
  const archiveIdentityKey = (identity) => {
    if (!identity) return null;
    const keyPart = (value) => {
      if (value instanceof Date) return `date:${value.toISOString()}`;
      return `${typeof value}:${String(value ?? "")}`;
    };
    return JSON.stringify([
      keyPart(identity.profileId),
      keyPart(identity.uid),
      keyPart(identity.startTime),
    ]);
  };
  const activateArchiveIdentity = (identity) => {
    const identityKey = archiveIdentityKey(identity);
    if (identityKey === activeArchiveIdentityKey) return identityKey;
    if (
      activeArchiveState?.identityKey
      && activeArchiveState.finishValue
      && !activeArchiveState.finishSucceeded
    ) {
      pendingArchiveStates.set(
        activeArchiveState.identityKey,
        activeArchiveState,
      );
    }
    activeArchiveState = null;
    activeArchiveIdentityKey = identityKey;
    return identityKey;
  };
  const retryArchiveFinish = async (state) => {
    if (!state?.finishValue || state.finishSucceeded) return true;
    try {
      if (state.commitPayload) {
        await state.wrapper.commit(state.commitPayload);
      } else {
        await state.wrapper.finish(state.finishValue);
        await state.wrapper.flush();
      }
      return state.finishSucceeded;
    } catch (error) {
      logStructured({
        step: "teamOrderArchiveRecoveryFailed",
        profileId,
        runId: state.runId,
        phase: "active-finish",
        message: error?.message || String(error),
      });
      return false;
    }
  };
  const retryPendingArchiveFinishes = async () => {
    for (const [identityKey, state] of pendingArchiveStates) {
      await retryArchiveFinish(state);
      if (state.finishSucceeded) {
        pendingArchiveStates.delete(identityKey);
      }
    }
  };
  const recoverPersistedUserStoppedArchives = async ({
    excludeRunId = null,
  } = {}) => {
    const archiveDir = path.join(
      path.resolve(String(archiveStatusDir)),
      "team-orders",
    );
    let directory;
    try {
      directory = await fs.promises.opendir(archiveDir);
    } catch (error) {
      if (error?.code !== "ENOENT") {
        logStructured({
          step: "teamOrderArchiveRecoveryFailed",
          profileId,
          runId: null,
          phase: "open-directory",
          message: error?.message || String(error),
        });
      }
      return;
    }

    try {
      for await (const entry of directory) {
        if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
        const ledgerPath = path.join(archiveDir, entry.name);
        let ledger;
        try {
          ledger = JSON.parse(await fs.promises.readFile(ledgerPath, "utf8"));
        } catch (error) {
          logStructured({
            step: "teamOrderArchiveRecoveryFailed",
            profileId,
            runId: null,
            phase: "read-ledger",
            message: error?.message || String(error),
          });
          continue;
        }

        const runId = String(ledger?.runId ?? "");
        const events = Array.isArray(ledger?.events) ? ledger.events : [];
        const terminalEvent = events.at(-1);
        if (
          runId === excludeRunId
          || entry.name !== `${runId}.json`
          || String(ledger?.profileId ?? "") !== profileId
          || String(ledger?.uid ?? "") !== uid
          || ledger?.finishedAt
          || terminalEvent?.reason !== "user-stopped"
        ) {
          continue;
        }

        try {
          const archive = archiveFactory({
            statusDir: archiveStatusDir,
            profileId: ledger.profileId,
            uid: ledger.uid,
            runId,
            label: ledger.label ?? "",
            serverIdx: ledger.serverIdx ?? "",
          });
          await archive.start({
            trigger: ledger.trigger ?? "user-stop-recovery",
            initialOrderNum: ledger.initialOrderNum ?? null,
          });
          await archive.finish({
            finalStatus: "user-stopped",
            finalOrderNum:
              terminalEvent.orderNumAfter
              ?? ledger.finalOrderNum
              ?? ledger.initialOrderNum
              ?? null,
            multiplier: ledger.multiplier ?? null,
            reward: ledger.reward ?? null,
            stopReason: "用户停止",
          });
          await archive.flush();
          if (activeArchiveState?.runId === runId) {
            activeArchiveState.finishSucceeded = true;
          }
        } catch (error) {
          logStructured({
            step: "teamOrderArchiveRecoveryFailed",
            profileId,
            runId,
            phase: "finish-ledger",
            message: error?.message || String(error),
          });
        }
      }
    } finally {
      await directory.close().catch(() => {});
    }
  };

  const rememberFatalError = (err) => {
    if (isSessionExpiredError(err) || isWsRequestTimeoutError(err) || isExperienceGuardError(err)) {
      fatalError ||= err;
    }
  };

  const runner = createTeamOrderRunner({
    profileId,
    uid,
    request: async (iface, args, label, requestOptions = {}) => {
      try {
        const response = await requestSync(
          connection.ws,
          connection.gsToken,
          iface,
          args,
          label,
          requestOptions,
        );
        if (iface === "gs.orderTeam.recvRwd" && !response.errMsg) {
          const experienceDelta = extractResponseItemDelta(
            response.value,
            ITEM_IDS.EXPERIENCE,
          );
          if (experienceDelta > 0) {
            settledTeamExperienceDelta = Math.max(
              settledTeamExperienceDelta || 0,
              experienceDelta,
            );
          }
        }
        return response;
      } catch (err) {
        rememberFatalError(err);
        if (fatalError === err) throw err;
        return {
          value: null,
          dsName: err?.dsName ?? null,
          errMsg: err?.errMsg ?? err?.message ?? String(err),
        };
      }
    },
    mergeSync: mergeLandSync,
    refreshTruth: async (currentSync, label, requestOptions = {}) => {
      try {
        return await refreshLazySync(
          connection.ws,
          connection.gsToken,
          currentSync,
          label,
          { ...requestOptions, log: false },
        );
      } catch (err) {
        rememberFatalError(err);
        throw err;
      }
    },
    createArchive: (identity) => {
      const runId = createTeamOrderRunId(identity);
      const identityKey = activateArchiveIdentity(identity);
      if (activeArchiveState?.identityKey === identityKey) {
        return activeArchiveState.wrapper;
      }
      const archive = archiveFactory({
        statusDir: archiveStatusDir,
        profileId: identity.profileId,
        uid: identity.uid,
        runId,
        label: process.env.PROFILE_NAME || "",
        serverIdx: latestSyncValue?.$loginServerIdx ?? "",
      });
      const state = {
        archive,
        identityKey,
        runId,
        finishSucceeded: false,
        finishValue: null,
        commitPayload: null,
        userStoppedAppendSucceeded: false,
        wrapper: null,
      };
      state.wrapper = {
        async commit(payload) {
          const finishValue =
            payload?.result?.stopReason === "user-stop"
              ? {
                  ...payload.result,
                  finalStatus: "user-stopped",
                  stopReason: "用户停止",
                }
              : payload?.result;
          const events = Array.isArray(payload?.events)
            ? payload.events.map((event) => (
                event?.reason === "user-stop"
                  ? {
                      ...event,
                      status: "user-stopped",
                      reason: "user-stopped",
                      message: "用户停止",
                    }
                  : event
              ))
            : payload?.events;
          const commitPayload = {
            ...payload,
            events,
            result: finishValue,
          };
          state.finishValue = finishValue;
          state.commitPayload = commitPayload;
          if (state.finishSucceeded) return undefined;
          const result = await archive.commit(commitPayload);
          state.finishSucceeded = true;
          pendingArchiveStates.delete(state.identityKey);
          return result;
        },
        start: (value) => archive.start(value),
        async append(value) {
          if (value?.reason !== "user-stop") {
            return archive.append(value);
          }
          if (state.userStoppedAppendSucceeded) return undefined;
          const result = await archive.append({
            ...value,
            status: "user-stopped",
            reason: "user-stopped",
            message: "用户停止",
          });
          state.userStoppedAppendSucceeded = true;
          return result;
        },
        async finish(value) {
          const finishValue =
            value?.stopReason === "user-stop"
              ? {
                  ...value,
                  finalStatus: "user-stopped",
                  stopReason: "用户停止",
                }
              : value;
          state.finishValue = finishValue;
          if (state.finishSucceeded) return undefined;
          const result = await archive.finish(finishValue);
          state.finishSucceeded = true;
          return result;
        },
        flush: () => archive.flush(),
      };
      activeArchiveState = state;
      return state.wrapper;
    },
    nowMs: () => Date.now(),
    monotonicMs: () => performance.now(),
    sleep: wait,
    signal: options.signal || null,
    onStatus: options.onTeamOrderStatus,
    shouldStop: async () => {
      if (fatalError) return { reason: "fatal-error" };
      try {
        await throwIfAutomationStopped(options);
        return null;
      } catch (error) {
        if (isUserStoppedError(error)) return { reason: "user-stop" };
        throw error;
      }
    },
  });
  const onAbort = () => runner.requestStop("user-stop");
  options.signal?.addEventListener("abort", onAbort, { once: true });

  return {
    runner,
    signal: options.signal || null,
    bind(ws, gsToken) {
      connection.ws = ws;
      connection.gsToken = gsToken;
      runner.setOfficialTeamOrderActionLockHandled?.(
        isAccountCommandGateway(ws),
      );
    },
    capability(currentSync) {
      const teamOrderTriggerProtectionEnabled =
        getTeamOrderTriggerProtectionEnabled();
      const teamOrderPaidRenewProtectionEnabled =
        getTeamOrderPaidRenewProtectionEnabled();
      const accountHistory = getCurrentAccountHistory();
      const accountLevel = summarizeAccountLevel(currentSync);
      const thresholdPercent = readExperienceGuardThresholdPercent();
      const threshold = calculateExperienceGuardThreshold(
        accountLevel.requiredExp,
        thresholdPercent,
      );
      const requiresExperienceTriggerDecision =
        !teamOrderTriggerProtectionEnabled
        && accountHistory != null;
      const experienceFields = {
        teamOrderTriggerProtectionEnabled,
        teamOrderPaidRenewProtectionEnabled,
        teamOrderGuardMultiplier: readTeamOrderGuardMultiplier(),
        requiresExperienceTriggerDecision,
        thresholdPercent: threshold.thresholdPercent,
        thresholdRemainingExp: threshold.thresholdRemainingExp,
        protectionLimitExp: threshold.protectionLimitExp,
        minimumRemainingExp: threshold.thresholdRemainingExp,
        accountHistoricalMaxTeamExp:
          accountHistory?.accountHistoricalMaxFinalExp ?? null,
        teamOrderGuardExp:
          Number.isFinite(Number(accountHistory?.accountHistoricalMaxFinalExp))
            ? Number(accountHistory.accountHistoricalMaxFinalExp)
              * readTeamOrderGuardMultiplier()
            : null,
        teamOrderReservationId: teamOrderReservation?.id ?? null,
        evaluateTrigger: (action) => evaluateExperienceTrigger(
          currentSync,
          action,
          threshold.thresholdPercent,
        ),
      };
      if (process.env.AUTO_HANDLE_TEAM_ORDERS === "0") {
        return {
          ready: false,
          realValidated: false,
          enabled: false,
          ...experienceFields,
          reason: "disabled",
        };
      }
      if (configError) {
        return {
          ready: false,
          realValidated: false,
          enabled: true,
          configReady: false,
          ...experienceFields,
          reason: "config-load-failed",
          message: configError.message,
        };
      }
      return {
        ...evaluateTeamOrderCapability(currentSync, config, { schemas }),
        enabled: true,
        ...experienceFields,
      };
    },
    config,
    getPaidRenewProtectionEnabled() {
      return getTeamOrderPaidRenewProtectionEnabled();
    },
    takeFatalError() {
      const err = fatalError;
      fatalError = null;
      return err;
    },
    requestStop(reason = "user-stop") {
      runner.requestStop(reason);
    },
    archiveLifecycleState() {
      return {
        activeIdentityCount: activeArchiveState ? 1 : 0,
        pendingFinishCompensationCount: pendingArchiveStates.size,
        retainedArchiveStateCount:
          (activeArchiveState ? 1 : 0) + pendingArchiveStates.size,
      };
    },
    handle(currentSync, context = {}) {
      latestSyncValue = currentSync;
      latestContext = context;
      activateArchiveIdentity(currentTeamOrderArchiveIdentity(currentSync));
      return runner.handle(currentSync, context);
    },
    evaluateTrigger(currentSync, action) {
      return evaluateExperienceTrigger(currentSync, action);
    },
    cancelTriggerReservation,
    recordCompletedExperience,
    async finalizeUserStop(currentSync = latestSyncValue) {
      runner.requestStop("user-stop");
      const identity = currentTeamOrderArchiveIdentity(currentSync);
      const identityKey = activateArchiveIdentity(identity);
      await recoverPersistedUserStoppedArchives({
        excludeRunId: activeArchiveState?.runId ?? null,
      });
      await retryPendingArchiveFinishes();
      await retryArchiveFinish(activeArchiveState);
      if (
        currentSync?.orderTeamTot?.orderTeam != null
        && (
          !identityKey
          || activeArchiveState?.identityKey !== identityKey
          || !activeArchiveState.finishValue
        )
      ) {
        latestSyncValue = currentSync;
        await runner.handle(currentSync, {
          ...latestContext,
          trigger: latestContext.trigger || "user-stop",
          config,
          capability: latestContext.capability || { ready: true },
          experienceGuard: summarizeExperienceGuard(currentSync),
        });
      }
      await retryArchiveFinish(activeArchiveState);
      await runner.flush();
      await retryPendingArchiveFinishes();
      await recoverPersistedUserStoppedArchives();
    },
    async flush() {
      await runner.flush();
      await retryPendingArchiveFinishes();
      await recoverPersistedUserStoppedArchives();
      options.signal?.removeEventListener("abort", onAbort);
    },
  };
}

export async function handleTeamOrderCheckpoint(ws, gsToken, syncValue, context = {}) {
  const runtime = context.teamOrderRuntime
    || createTeamOrderSessionRuntime(syncValue, context);
  runtime.bind(ws, gsToken);
  const capability = runtime.capability(syncValue);
  if (!capability.ready) {
    logStructured({
      step: "teamOrderCapabilityBlocked",
      cycle: context.cycle ?? null,
      trigger: context.trigger || "unknown",
      capability,
    });
    if (capability.enabled !== false) {
      context.recordCycleError?.(
        "teamOrderCapabilityBlocked",
        new Error(capability.message || capability.reason || "team order capability blocked"),
      );
    }
    return { syncValue, capability, handled: false };
  }

  const handle = typeof runtime.handle === "function"
    ? runtime.handle.bind(runtime)
    : runtime.runner.handle.bind(runtime.runner);
  const settlementPollMs = Math.max(
    10,
    Math.floor(Number(context.teamOrderSettlementPollMs) || 100),
  );
  let currentSyncValue = syncValue;
  let result;
  do {
    result = await handle(currentSyncValue, {
      ...buildTeamOrderRunnerContext(currentSyncValue, runtime.config, context),
      config: runtime.config,
      capability,
      experienceGuard: summarizeExperienceGuard(currentSyncValue),
      getPaidRenewProtectionEnabled: () => (
        runtime.getPaidRenewProtectionEnabled?.() ?? true
      ),
      getPaidRenewExperienceGuard: (latestSync) => (
        summarizeExperienceGuard(latestSync)
      ),
    });
    const fatalError = runtime.takeFatalError();
    if (fatalError) throw fatalError;
    if (result.finalReason === "paid-renew-continued") {
      currentSyncValue = result.syncValue;
      continue;
    }
    if (result.finalReason !== "settlement-pending") break;
    currentSyncValue = result.syncValue;
    await waitForAutomationDelay(settlementPollMs, {
      signal: context.signal || runtime.signal || null,
      stopPath: context.stopPath,
      waitFn: context.waitFn,
      delayNowFn: context.delayNowFn,
    });
  } while (true);
  if (
    result.handled
    && ![
      "idle",
      "server-ended",
      "order-max-reached",
      "accepted",
      "restored",
      "settlement-pending",
    ].includes(result.finalReason)
  ) {
    context.recordCycleError?.(
      "teamOrderCheckpointError",
      new Error(`team order ${result.finalReason}`),
    );
  }
  runtime.recordCompletedExperience?.(syncValue, result.syncValue, result);
  return { ...result, capability };
}

export function buildTeamOrderRunnerContext(syncValue, config, context = {}) {
  return {
    ...context,
    flowerNames: context.flowerNames || loadFlowerNameMap(),
    rewardItemNames: context.rewardItemNames || loadItemNameMap(),
    nobleExpAdd: context.nobleExpAdd ?? getTeamOrderNobleExpAdd(
      syncValue,
      config,
      { nowMs: Date.now() },
    ),
  };
}
