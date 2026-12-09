import { completedCountFromServerOrderNum } from "./team-order-runner-support.mjs";

export function createTeamOrderStatusPublisher({ S, api, result, config, context, profileId, uid, onStatus, nowMs, monotonicMs }) {
  function publishStatus(status) {
    if (typeof onStatus !== "function") return;
    try {
      onStatus(status);
    } catch {
      // Live console telemetry must never interrupt the 50-second business path.
    }
  }

  function publishActiveStatus(summary = null, lastEvent = null) {
    const currentSummary = summary
      || api.applyServerDeadline(api.summarize(S.currentSync, config, context));
    if (currentSummary.effectiveStatus === 0 && !S.storedOrder) return;
    const successfulSubmits = S.pendingArchiveEvents.filter((event) => (
      event.action === "submit" && event.status === "success"
    )).length;
    const successfulRefreshes = S.pendingArchiveEvents.filter((event) => (
      event.action === "refresh" && event.status === "success"
    )).length;
    const failedEvents = S.pendingArchiveEvents.filter((event) => (
      event.action !== "inventory-shortage"
      && (
        event.action === "failure"
        || ["failure", "timeout", "server-rejected"].includes(event.status)
      )
    ));
    const serverOrderNum = currentSummary.orderNum ?? null;
    const completedOrderCount =
      completedCountFromServerOrderNum(serverOrderNum);
    const remainingMs = currentSummary.effectiveStatus === 2
      && S.safety.serverDeadlineMonotonicMs != null
        ? Math.max(0, S.safety.serverDeadlineMonotonicMs - monotonicMs())
        : Math.max(0, Number(currentSummary.remainingMs) || 0);
    const updatedAtMs = nowMs();
    publishStatus({
      active: true,
      profileId,
      uid,
      trigger: context.trigger || "unknown",
      startedAt: currentSummary.startTimeMs ?? currentSummary.startTime ?? null,
      updatedAt: Number.isFinite(updatedAtMs)
        ? new Date(updatedAtMs).toISOString()
        : null,
      status: currentSummary.status ?? null,
      effectiveStatus: currentSummary.effectiveStatus ?? null,
      serverOrderNum,
      completedOrderCount,
      flowerId: currentSummary.flowerId ?? null,
      flowerName: currentSummary.flowerName ?? null,
      need: currentSummary.need ?? null,
      have: currentSummary.have ?? null,
      submittedCount: successfulSubmits,
      refreshedCount: successfulRefreshes,
      errorCount: failedEvents.length,
      inventoryShortageCount: S.pendingArchiveEvents.filter(
        (event) => event.action === "inventory-shortage",
      ).length,
      remainingMs,
      paidRenewAvailable: result.paidRenewAvailable,
      paidRenewSkipped: result.paidRenewSkipped,
      paidRenewPurchasedCount: result.paidRenewPurchasedCount,
      paidRenewConfirmedCost: result.paidRenewConfirmedCost,
      lastAction: lastEvent?.action ?? null,
      lastStatus: lastEvent?.status ?? null,
      lastReason: lastEvent?.reason ?? null,
      lastError: failedEvents.at(-1)?.error ?? null,
    });
  }

  return { publishStatus, publishActiveStatus };
}
