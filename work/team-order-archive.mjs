import { randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import path from "node:path";

import {
  asDate,
  assertSafeSegment,
  createTeamOrderRunId,
  timestampForFile,
} from "./team-order-archive-identity.mjs";
import {
  jsonSafeSnapshot,
  normalizeArchiveError,
  normalizeEvent,
  normalizeRestoredEvent,
  redactSensitiveText,
} from "./team-order-archive-sanitize.mjs";
import {
  buildOrderDetails,
  loadArchiveFlowerNames,
  renderTeamOrderArchiveHtml,
} from "./team-order-archive-render.mjs";

export { createTeamOrderRunId };

const HTML_REFRESH_DELAY_MS = 225;

export function createTeamOrderArchive(options = {}) {
  const statusDir = options.statusDir ?? process.env.STATUS_DOC_DIR;
  const profileId = String(options.profileId ?? "");
  const uid = String(options.uid ?? "");
  const runId = String(options.runId ?? "");
  const label = jsonSafeSnapshot(options.label ?? "");
  const serverIdx = jsonSafeSnapshot(options.serverIdx ?? "");
  assertSafeSegment(profileId, "profileId");
  assertSafeSegment(runId, "runId");
  if (!statusDir) {
    throw new Error("Missing statusDir");
  }

  const fileSystem = options.fileSystem ?? fs;
  const now = options.now ?? (() => new Date());
  const setTimeoutFn = options.setTimeoutFn ?? setTimeout;
  const clearTimeoutFn = options.clearTimeoutFn ?? clearTimeout;
  const flowerNames = options.flowerNames ?? loadArchiveFlowerNames();
  const archiveDir = path.join(path.resolve(String(statusDir)), "team-orders");
  const jsonPath = path.join(archiveDir, `${runId}.json`);
  const expectedHtmlPattern = new RegExp(
    `^team-order-[A-Za-z0-9_-]+-${runId}\\.html$`,
  );

  let ledger;
  let startPersisted = false;
  let finishPersisted = false;
  let ledgerDirty = false;
  let ledgerRevision = 0;
  let persistedLedger = null;
  let htmlTimer = null;
  let operationTail = Promise.resolve();
  let jsonWriteTail = Promise.resolve();
  let htmlWriteTail = Promise.resolve();

  async function atomicWrite(filePath, content) {
    await fileSystem.mkdir(path.dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${randomUUID()}.tmp`;
    try {
      await fileSystem.writeFile(tmpPath, content, "utf8");
      await fileSystem.rename(tmpPath, filePath);
    } finally {
      await fileSystem.rm(tmpPath, { force: true }).catch(() => {});
    }
  }

  function enqueueOperation(task) {
    const current = operationTail.catch(() => {}).then(task);
    operationTail = current;
    return current;
  }

  function markLedgerDirty() {
    ledgerDirty = true;
    ledgerRevision += 1;
  }

  function writeJsonSnapshot() {
    const revision = ledgerRevision;
    const snapshot = jsonSafeSnapshot(ledger);
    snapshot.orderDetails = buildOrderDetails(snapshot.events, flowerNames);
    const content = `${JSON.stringify(snapshot, null, 2)}\n`;
    const current = jsonWriteTail
      .catch(() => {})
      .then(async () => {
        await atomicWrite(jsonPath, content);
        persistedLedger = snapshot;
        if (ledgerRevision === revision) {
          ledgerDirty = false;
        }
      });
    jsonWriteTail = current;
    return current;
  }

  function htmlPath() {
    if (!ledger?.htmlFile || !expectedHtmlPattern.test(ledger.htmlFile)) {
      throw new Error("Invalid archive HTML filename");
    }
    return path.join(archiveDir, ledger.htmlFile);
  }

  function recordArchiveError(error) {
    const timestamp = asDate(now());
    ledger.archiveErrors.push({
      sequence: ledger.archiveErrors.length + 1,
      timestampMs: timestamp.getTime(),
      timestamp: timestamp.toISOString(),
      phase: "html-write",
      message: redactSensitiveText(
        error?.message ?? error ?? "HTML archive write failed",
      ).slice(0, 500),
    });
    markLedgerDirty();
  }

  function queueHtmlWrite() {
    const current = htmlWriteTail.catch(() => {}).then(async () => {
      try {
        if (!persistedLedger) {
          return;
        }
        await atomicWrite(
          htmlPath(),
          renderTeamOrderArchiveHtml(persistedLedger, { flowerNames }),
        );
      } catch (error) {
        recordArchiveError(error);
        await writeJsonSnapshot().catch(() => {});
      }
    });
    htmlWriteTail = current;
    return current;
  }

  function cancelHtmlTimer() {
    if (htmlTimer !== null) {
      clearTimeoutFn(htmlTimer);
      htmlTimer = null;
    }
  }

  function scheduleHtmlWrite() {
    if (htmlTimer !== null) {
      return;
    }
    htmlTimer = setTimeoutFn(() => {
      htmlTimer = null;
      void queueHtmlWrite();
    }, HTML_REFRESH_DELAY_MS);
  }

  async function forceHtmlWrite() {
    cancelHtmlTimer();
    await queueHtmlWrite();
    await jsonWriteTail.catch(() => {});
  }

  function assertStarted() {
    if (!startPersisted || !ledger) {
      throw new Error("Team order archive has not started");
    }
  }

  async function start(initial = {}) {
    const initialSnapshot = {
      trigger: jsonSafeSnapshot(initial?.trigger ?? ""),
      initialOrderNum: jsonSafeSnapshot(initial?.initialOrderNum ?? null),
    };
    await enqueueOperation(async () => {
      if (!ledger) {
        await fileSystem.mkdir(archiveDir, { recursive: true });
        try {
          const restored = JSON.parse(
            await fileSystem.readFile(jsonPath, "utf8"),
          );
          if (
            String(restored?.runId ?? "") !== runId ||
            String(restored?.profileId ?? "") !== profileId ||
            String(restored?.uid ?? "") !== uid ||
            String(restored?.serverIdx ?? "") !== String(serverIdx ?? "")
          ) {
            throw new Error("Archive identity mismatch");
          }
          const restoredHtmlFile = String(restored.htmlFile ?? "");
          if (!expectedHtmlPattern.test(restoredHtmlFile)) {
            throw new Error("Invalid archive HTML filename");
          }
          ledger = {
            version: 1,
            runId,
            profileId,
            uid,
            label: jsonSafeSnapshot(restored.label ?? label),
            serverIdx: jsonSafeSnapshot(restored.serverIdx ?? serverIdx),
            trigger: jsonSafeSnapshot(restored.trigger ?? ""),
            startedAt: jsonSafeSnapshot(restored.startedAt ?? null),
            finishedAt: jsonSafeSnapshot(restored.finishedAt ?? null),
            initialOrderNum: jsonSafeSnapshot(
              restored.initialOrderNum ?? null,
            ),
            finalOrderNum: jsonSafeSnapshot(restored.finalOrderNum ?? null),
            serverOrderNum: jsonSafeSnapshot(
              restored.serverOrderNum ?? restored.finalOrderNum ?? null,
            ),
            completedOrderCount: jsonSafeSnapshot(
              restored.completedOrderCount ?? null,
            ),
            finalStatus: jsonSafeSnapshot(restored.finalStatus ?? "running"),
            stopReason: jsonSafeSnapshot(restored.stopReason ?? null),
            multiplier: jsonSafeSnapshot(restored.multiplier ?? null),
            reward: jsonSafeSnapshot(restored.reward ?? null),
            paidRenew:
              restored.paidRenew === true
              || Math.max(0, Number(restored.paidRenewPurchasedCount) || 0) > 0,
            paidRenewAvailable: restored.paidRenewAvailable === true,
            paidRenewSkipped: restored.paidRenewSkipped === true,
            paidRenewPurchasedCount: Math.max(
              0,
              Number(restored.paidRenewPurchasedCount) || 0,
            ),
            paidRenewConfirmedCost: Math.max(
              0,
              Number(restored.paidRenewConfirmedCost) || 0,
            ),
            htmlFile: restoredHtmlFile,
            events: Array.isArray(restored.events)
              ? restored.events.map((event, index) =>
                  normalizeRestoredEvent(event, index + 1),
                )
              : [],
            archiveErrors: Array.isArray(restored.archiveErrors)
              ? restored.archiveErrors.map((error, index) =>
                  normalizeArchiveError(error, index + 1),
                )
              : [],
          };
        } catch (error) {
          if (error?.code !== "ENOENT") {
            throw error;
          }
          const startedAt = asDate(now());
          ledger = {
            version: 1,
            runId,
            profileId,
            uid,
            label,
            serverIdx,
            trigger: initialSnapshot.trigger,
            startedAt: startedAt.toISOString(),
            finishedAt: null,
            initialOrderNum: initialSnapshot.initialOrderNum,
            finalOrderNum: initialSnapshot.initialOrderNum,
            serverOrderNum: initialSnapshot.initialOrderNum,
            completedOrderCount: null,
            finalStatus: "running",
            stopReason: null,
            multiplier: null,
            reward: null,
            paidRenew: false,
            paidRenewAvailable: false,
            paidRenewSkipped: false,
            paidRenewPurchasedCount: 0,
            paidRenewConfirmedCost: 0,
            htmlFile: `team-order-${timestampForFile(startedAt)}-${runId}.html`,
            events: [],
            archiveErrors: [],
          };
        }
        markLedgerDirty();
      }
      if (!startPersisted || ledgerDirty) {
        await writeJsonSnapshot();
        startPersisted = true;
        finishPersisted = Boolean(ledger.finishedAt);
      }
    });
    await forceHtmlWrite();
  }

  function append(event = {}) {
    const eventSnapshot = normalizeEvent(event);
    return enqueueOperation(async () => {
      assertStarted();
      const timestamp = asDate(now());
      const record = {
        ...eventSnapshot,
        sequence: ledger.events.length + 1,
        timestampMs: timestamp.getTime(),
        timestamp: timestamp.toISOString(),
      };
      ledger.events.push(record);
      markLedgerDirty();
      await writeJsonSnapshot();
      scheduleHtmlWrite();
      return jsonSafeSnapshot(record);
    });
  }

  async function finish(result = {}) {
    const resultSnapshot = {
      finalStatus: jsonSafeSnapshot(result?.finalStatus),
      finalOrderNum: jsonSafeSnapshot(result?.finalOrderNum),
      serverOrderNum: jsonSafeSnapshot(result?.serverOrderNum),
      completedOrderCount: jsonSafeSnapshot(
        result?.completedOrderCount,
      ),
      multiplier: jsonSafeSnapshot(result?.multiplier),
      reward: jsonSafeSnapshot(result?.reward),
      stopReason: jsonSafeSnapshot(result?.stopReason),
      paidRenewAvailable: result?.paidRenewAvailable === true,
      paidRenewSkipped: result?.paidRenewSkipped === true,
      paidRenewPurchasedCount: Math.max(
        0,
        Number(result?.paidRenewPurchasedCount) || 0,
      ),
      paidRenewConfirmedCost: Math.max(
        0,
        Number(result?.paidRenewConfirmedCost) || 0,
      ),
    };
    await enqueueOperation(async () => {
      assertStarted();
      if (!ledger.finishedAt) {
        const finishedAt = asDate(now());
        ledger.finishedAt = finishedAt.toISOString();
        ledger.finalStatus =
          resultSnapshot.finalStatus ?? ledger.finalStatus;
        ledger.finalOrderNum =
          resultSnapshot.finalOrderNum ?? ledger.finalOrderNum;
        ledger.serverOrderNum =
          resultSnapshot.serverOrderNum
          ?? resultSnapshot.finalOrderNum
          ?? ledger.serverOrderNum;
        ledger.completedOrderCount =
          resultSnapshot.completedOrderCount
          ?? ledger.completedOrderCount;
        ledger.multiplier = resultSnapshot.multiplier ?? ledger.multiplier;
        ledger.reward = resultSnapshot.reward ?? ledger.reward;
        ledger.stopReason = resultSnapshot.stopReason ?? ledger.stopReason;
        ledger.paidRenew = resultSnapshot.paidRenewPurchasedCount > 0;
        ledger.paidRenewAvailable =
          resultSnapshot.paidRenewAvailable;
        ledger.paidRenewSkipped =
          resultSnapshot.paidRenewSkipped;
        ledger.paidRenewPurchasedCount =
          resultSnapshot.paidRenewPurchasedCount;
        ledger.paidRenewConfirmedCost =
          resultSnapshot.paidRenewConfirmedCost;
        finishPersisted = false;
        markLedgerDirty();
      }
      if (!finishPersisted || ledgerDirty) {
        await writeJsonSnapshot();
        finishPersisted = true;
      }
    });
    await forceHtmlWrite();
  }

  async function commit(payload = {}) {
    const initial = payload?.initial && typeof payload.initial === "object"
      ? payload.initial
      : {};
    const result = payload?.result && typeof payload.result === "object"
      ? payload.result
      : {};
    const sourceEvents = Array.isArray(payload?.events) ? payload.events : [];

    return enqueueOperation(async () => {
      const finishedAt = asDate(now());
      const startedAt = asDate(initial.startedAt ?? finishedAt);
      const htmlFile =
        `team-order-${timestampForFile(startedAt)}-${runId}.html`;
      const events = sourceEvents.map((event, index) => {
        const normalized = normalizeEvent(event);
        const eventTime = asDate(
          event?.timestampMs
          ?? event?.timestamp
          ?? finishedAt,
        );
        return {
          ...normalized,
          sequence: index + 1,
          timestampMs: eventTime.getTime(),
          timestamp: eventTime.toISOString(),
        };
      });
      const committedLedger = {
        version: 2,
        runId,
        profileId,
        uid,
        label,
        serverIdx,
        trigger: jsonSafeSnapshot(initial.trigger ?? ""),
        startedAt: startedAt.toISOString(),
        finishedAt: finishedAt.toISOString(),
        initialOrderNum: jsonSafeSnapshot(initial.initialOrderNum ?? null),
        finalOrderNum: jsonSafeSnapshot(
          result.finalOrderNum
          ?? initial.initialOrderNum
          ?? null,
        ),
        serverOrderNum: jsonSafeSnapshot(
          result.serverOrderNum
          ?? result.finalOrderNum
          ?? initial.initialOrderNum
          ?? null,
        ),
        completedOrderCount: jsonSafeSnapshot(
          result.completedOrderCount ?? null,
        ),
        finalStatus: jsonSafeSnapshot(result.finalStatus ?? "completed"),
        stopReason: jsonSafeSnapshot(result.stopReason ?? null),
        multiplier: jsonSafeSnapshot(result.multiplier ?? null),
        reward: jsonSafeSnapshot(result.reward ?? null),
        paidRenew: Math.max(
          0,
          Number(result.paidRenewPurchasedCount) || 0,
        ) > 0,
        paidRenewAvailable: result.paidRenewAvailable === true,
        paidRenewSkipped: result.paidRenewSkipped === true,
        paidRenewPurchasedCount: Math.max(
          0,
          Number(result.paidRenewPurchasedCount) || 0,
        ),
        paidRenewConfirmedCost: Math.max(
          0,
          Number(result.paidRenewConfirmedCost) || 0,
        ),
        htmlFile,
        events,
        orderDetails: buildOrderDetails(events, flowerNames),
        archiveErrors: [],
      };

      await atomicWrite(
        jsonPath,
        `${JSON.stringify(committedLedger, null, 2)}\n`,
      );
      await atomicWrite(
        path.join(archiveDir, htmlFile),
        renderTeamOrderArchiveHtml(committedLedger, { flowerNames }),
      );

      ledger = committedLedger;
      persistedLedger = jsonSafeSnapshot(committedLedger);
      startPersisted = true;
      finishPersisted = true;
      ledgerDirty = false;
      return jsonSafeSnapshot(committedLedger);
    });
  }

  async function flush() {
    await enqueueOperation(async () => {
      assertStarted();
      const paidRenew = Number(ledger.paidRenewPurchasedCount) > 0;
      if (ledger.paidRenew !== paidRenew) {
        ledger.paidRenew = paidRenew;
        markLedgerDirty();
      }
      if (ledgerDirty) {
        await writeJsonSnapshot();
      }
    });
    await forceHtmlWrite();
  }

  return {
    start,
    append,
    finish,
    commit,
    flush,
  };
}

export { renderTeamOrderArchiveHtml };
