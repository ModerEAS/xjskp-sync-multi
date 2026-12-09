import {
  archiveIdentityOf,
  safeText,
  stableChallengeIdentityKey,
} from "./team-order-runner-support.mjs";

export function createTeamOrderArchiveOps({ S, O, api, result, context, initialSummary, profileId, uid, createArchive, archiveMonotonicMs, archiveSleep, archiveCallTimeoutMs, maxArchiveStartAttempts, nowMs }) {
  function recordArchiveFailure(method, kind, error = null) {
    const message = kind === "timeout"
      ? `archive ${method} timed out after ${archiveCallTimeoutMs}ms`
      : safeText(error?.message || error || `archive ${method} failed`);
    result.archiveErrors.push({ method, kind, message });
  }

  async function archiveCall(method, value) {
    if (
      S.archiveQuarantined
      || !S.archive
      || typeof S.archive[method] !== "function"
    ) {
      return { kind: "skipped" };
    }
    if (S.archiveOperation && !S.archiveOperation.settled) {
      S.archiveQuarantined = true;
      return { kind: "pending" };
    }

    const operation = {
      settled: false,
      error: null,
    };
    S.archiveOperation = operation;
    const settle = (error = null) => {
      operation.error = error;
      operation.settled = true;
      if (S.archiveOperation === operation) S.archiveOperation = null;
    };

    try {
      const source = S.archive[method](value);
      Promise.resolve(source).then(
        () => settle(),
        (error) => settle(error),
      );
    } catch (error) {
      settle(error);
    }

    await Promise.resolve();
    const deadline =
      archiveMonotonicMs() + archiveCallTimeoutMs;
    while (!operation.settled) {
      const effectiveDeadline = S.archiveCloseDeadlineMs == null
        ? deadline
        : Math.min(deadline, S.archiveCloseDeadlineMs);
      const remainingMs = effectiveDeadline - archiveMonotonicMs();
      if (remainingMs <= 0) {
        S.archiveQuarantined = true;
        recordArchiveFailure(method, "timeout");
        return { kind: "pending" };
      }
      await archiveSleep(Math.max(1, Math.min(50, remainingMs)));
    }
    if (operation.error == null) return { kind: "success" };
    if (method === "append" || method === "commit") {
      S.archiveQuarantined = true;
      recordArchiveFailure(method, "error", operation.error);
    }
    return { kind: "error", error: operation.error };
  }

  async function drainArchiveQueue() {
    if (S.archiveQuarantined || !S.archive) return;

    if (!S.archiveStarted) {
      S.archiveStartAttempts += 1;
      const started = await archiveCall("start", {
        trigger: context.trigger || "unknown",
        initialOrderNum: initialSummary.orderNum,
      });
      if (started.kind !== "success") {
        if (
          started.kind === "error"
          && S.archiveStartAttempts >= maxArchiveStartAttempts
        ) {
          S.archiveQuarantined = true;
          recordArchiveFailure("start", "error", started.error);
        }
        return;
      }
      S.archiveStarted = true;
    }

    while (!S.archiveQuarantined && S.pendingArchiveEvents.length > 0) {
      const appended = await archiveCall(
        "append",
        S.pendingArchiveEvents[0],
      );
      if (appended.kind === "pending") return;
      S.pendingArchiveEvents.shift();
      if (appended.kind === "error") return;
    }

    if (!S.archiveCloseRequested || S.archiveQuarantined) return;
    if (S.archiveFinishValue != null && !S.archiveFinishAttempted) {
      S.archiveFinishAttempted = true;
      const finished = await archiveCall("finish", S.archiveFinishValue);
      if (finished.kind === "pending") return;
    }
    if (!S.archiveFlushAttempted && !S.archiveQuarantined) {
      S.archiveFlushAttempted = true;
      await archiveCall("flush");
    }
  }

  function startArchiveWorker() {
    if (S.archiveWorker || S.archiveQuarantined || !S.archive) return;
    const workVersion = S.archiveWorkVersion;
    let worker;
    worker = Promise.resolve()
      .then(() => drainArchiveQueue())
      .catch(() => {
        S.archiveQuarantined = true;
      })
      .finally(() => {
        if (S.archiveWorker === worker) S.archiveWorker = null;
        if (
          !S.archiveQuarantined
          && S.archiveWorkVersion > workVersion
        ) {
          startArchiveWorker();
        }
      });
    S.archiveWorker = worker;
  }

  function queueArchiveWork() {
    S.archiveWorkVersion += 1;
    startArchiveWorker();
  }

  function ensureArchive() {
    if (S.archiveQuarantined) return false;
    if (!S.archive) {
      if (S.archiveCreationAttempted) return false;
      if (O.oneShotArchiveSession) {
        S.archiveCreationAttempted = true;
        S.archive = O.oneShotArchiveSession.archive;
        S.oneShotArchive = true;
        S.archiveInitial = O.oneShotArchiveSession.initial;
        S.pendingArchiveEvents = O.oneShotArchiveSession.events;
        return true;
      }
      const identity = archiveIdentityOf(S.currentSync, S.storedOrder, {
        profileId,
        uid,
        trigger: context.trigger || "unknown",
      });
      if (!identity) return false;
      S.archiveCreationAttempted = true;
      const identityKey = stableChallengeIdentityKey(
        S.currentSync,
        S.storedOrder,
        { profileId, uid },
      );
      if (
        identityKey
        && O.oneShotArchiveSession?.identityKey === identityKey
      ) {
        S.archive = O.oneShotArchiveSession.archive;
        S.oneShotArchive = true;
        S.archiveInitial = O.oneShotArchiveSession.initial;
        S.pendingArchiveEvents = O.oneShotArchiveSession.events;
        return true;
      }
      try {
        S.archive = createArchive?.(identity) || null;
      } catch {
        S.archive = null;
      }
      if (!S.archive) return false;
      S.oneShotArchive = typeof S.archive.commit === "function";
      const provisionalInitial = O.provisionalArchiveSession?.initial || {};
      const firstArchivedOrderNum = S.pendingArchiveEvents
        .map((event) => event?.orderNumBefore ?? event?.orderNumAfter)
        .find((value) => value != null);
      S.archiveInitial = {
        trigger:
          provisionalInitial.trigger
          ?? context.trigger
          ?? "unknown",
        initialOrderNum:
          provisionalInitial.initialOrderNum
          ?? firstArchivedOrderNum
          ?? initialSummary.orderNum,
        startedAt: identity.startTime,
      };
      if (S.oneShotArchive && identityKey) {
        O.oneShotArchiveSession = {
          identityKey,
          archive: S.archive,
          initial: S.archiveInitial,
          events: S.pendingArchiveEvents,
          paidRenewState: {
            available: result.paidRenewAvailable,
            skipped: result.paidRenewSkipped,
            purchasedCount: result.paidRenewPurchasedCount,
            confirmedCost: result.paidRenewConfirmedCost,
          },
        };
      }
      if (O.provisionalArchiveSession?.events === S.pendingArchiveEvents) {
        O.provisionalArchiveSession = null;
      }
      if (O.paidRenewArchiveHandoff?.events === S.pendingArchiveEvents) {
        O.paidRenewArchiveHandoff = null;
      }
    }
    if (!S.oneShotArchive) queueArchiveWork();
    return true;
  }

  async function waitForBusinessEvents() {
    if (
      S.oneShotArchive
      ||
      S.archiveQuarantined
      || S.pendingArchiveEvents.length === 0
    ) {
      return;
    }
    while (
      !S.archiveQuarantined
      && S.pendingArchiveEvents.length > 0
    ) {
      queueArchiveWork();
      const worker = S.archiveWorker;
      if (!worker) return;
      await worker.catch(() => {});
    }
  }

  async function waitForArchiveClose() {
    await Promise.resolve();
    while (S.archiveWorker && !S.archiveQuarantined) {
      const remainingMs =
        S.archiveCloseDeadlineMs - archiveMonotonicMs();
      if (remainingMs <= 0) {
        S.archiveQuarantined = true;
        break;
      }
      await archiveSleep(Math.max(1, Math.min(50, remainingMs)));
      await Promise.resolve();
    }
  }

  function append(event) {
    if (
      !S.archive
      && !O.oneShotArchiveSession
      && !O.provisionalArchiveSession
    ) {
      O.provisionalArchiveSession = {
        initial: {
          trigger: context.trigger || "unknown",
          initialOrderNum: initialSummary.orderNum,
        },
        events: S.pendingArchiveEvents,
      };
    }
    const timestampMs = nowMs();
    const timestampedEvent = {
      ...event,
      timestampMs,
      timestamp: Number.isFinite(timestampMs)
        ? new Date(timestampMs).toISOString()
        : null,
    };
    const firstEventOrderNum =
      timestampedEvent.orderNumBefore
      ?? timestampedEvent.orderNumAfter
      ?? null;
    if (
      S.archiveInitial
      && S.archiveInitial.initialOrderNum == null
      && firstEventOrderNum != null
    ) {
      S.archiveInitial = {
        ...S.archiveInitial,
        initialOrderNum: firstEventOrderNum,
      };
      if (O.oneShotArchiveSession?.archive === S.archive) {
        O.oneShotArchiveSession.initial = S.archiveInitial;
      }
    }
    S.pendingArchiveEvents.push(timestampedEvent);
    ensureArchive();
    api.publishActiveStatus(null, timestampedEvent);
  }

  return { recordArchiveFailure, archiveCall, drainArchiveQueue, startArchiveWorker, queueArchiveWork, ensureArchive, waitForBusinessEvents, waitForArchiveClose, append };
}
