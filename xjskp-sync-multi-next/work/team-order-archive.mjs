import { createHash, randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import path from "node:path";

const HTML_REFRESH_DELAY_MS = 225;
const SAFE_SEGMENT_PATTERN = /^[A-Za-z0-9_-]+$/;
const FAILED_STATUSES = new Set([
  "error",
  "failed",
  "failure",
  "rejected",
  "server-rejected",
  "timeout",
]);

export function createTeamOrderRunId(identity = {}) {
  const stable = [
    identity.profileId,
    identity.uid,
    identity.startTime,
    identity.activeTime ?? identity.createdTime,
  ]
    .map((value) => String(value ?? ""))
    .join("|");
  return createHash("sha256").update(stable).digest("hex").slice(0, 24);
}

function assertSafeSegment(value, label) {
  if (!SAFE_SEGMENT_PATTERN.test(String(value || ""))) {
    throw new Error(`Invalid ${label}`);
  }
}

function asDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new Error("Invalid archive timestamp");
  }
  return date;
}

function timestampForFile(value) {
  return asDate(value)
    .toISOString()
    .replaceAll("-", "")
    .replaceAll(":", "")
    .replace(".", "")
    .replace("Z", "Z");
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function displayValue(value, fallback = "—") {
  if (value === undefined || value === null || value === "") {
    return fallback;
  }
  if (typeof value === "object") {
    try {
      return JSON.stringify(value);
    } catch {
      return "[unserializable]";
    }
  }
  return String(value);
}

function eventDescription(event) {
  return (
    event.description ??
    event.message ??
    event.error ??
    event.reason ??
    ""
  );
}

function summarize(ledger) {
  let successfulSubmissions = 0;
  let shortages = 0;
  let refreshes = 0;
  let failures = 0;
  let flowersConsumed = 0;

  for (const event of ledger.events) {
    const action = String(event.action ?? "");
    const status = String(event.status ?? "");
    if (action === "submit" && status === "success") {
      successfulSubmissions += 1;
      const explicitConsumed = Number(event.flowerConsumed);
      const inventoryBefore = Number(event.inventoryBefore);
      const inventoryAfter = Number(event.inventoryAfter);
      if (Number.isFinite(explicitConsumed) && explicitConsumed >= 0) {
        flowersConsumed += explicitConsumed;
      } else if (
        Number.isFinite(inventoryBefore) &&
        Number.isFinite(inventoryAfter)
      ) {
        flowersConsumed += Math.max(0, inventoryBefore - inventoryAfter);
      }
    }
    if (
      action === "inventory-shortage" ||
      action === "shortage" ||
      event.inventoryShortage === true
    ) {
      shortages += 1;
    }
    if (action === "refresh") {
      refreshes += 1;
    }
    if (FAILED_STATUSES.has(status)) {
      failures += 1;
    }
  }

  return {
    successfulSubmissions,
    shortages,
    refreshes,
    failures,
    flowersConsumed,
  };
}

function renderHtml(ledger) {
  const summary = summarize(ledger);
  const startedMs = Date.parse(ledger.startedAt);
  const finishedMs = ledger.finishedAt ? Date.parse(ledger.finishedAt) : NaN;
  const duration =
    Number.isFinite(startedMs) && Number.isFinite(finishedMs)
      ? `${Math.max(0, finishedMs - startedMs)} ms`
      : "进行中";
  const account = ledger.label
    ? `${displayValue(ledger.label)} (${displayValue(ledger.uid)})`
    : displayValue(ledger.uid);
  const rows = ledger.events
    .map((event) => {
      const orderProgress =
        event.orderNumBefore === undefined && event.orderNumAfter === undefined
          ? "—"
          : `${displayValue(event.orderNumBefore)} → ${displayValue(event.orderNumAfter)}`;
      const flower =
        event.flowerId === undefined && event.flowerName === undefined
          ? "—"
          : `${displayValue(event.flowerName)} (#${displayValue(event.flowerId)})`;
      return `<tr>
        <td>${escapeHtml(event.sequence)}</td>
        <td>${escapeHtml(displayValue(event.timestamp))}</td>
        <td>${escapeHtml(orderProgress)}</td>
        <td>${escapeHtml(flower)}</td>
        <td>${escapeHtml(displayValue(event.need))}</td>
        <td>${escapeHtml(displayValue(event.inventoryBefore))}</td>
        <td>${escapeHtml(displayValue(event.action))}</td>
        <td>${escapeHtml(displayValue(event.status))}</td>
        <td>${escapeHtml(displayValue(eventDescription(event), ""))}</td>
      </tr>`;
    })
    .join("\n");

  const item = (label, value) =>
    `<dt>${label}</dt><dd>${escapeHtml(displayValue(value))}</dd>`;

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>组团订单归档 ${escapeHtml(ledger.runId)}</title>
  <style>
    :root { color-scheme: light; font-family: system-ui, sans-serif; }
    body { margin: 0; padding: 24px; color: #172033; background: #f4f7fb; }
    main { max-width: 1280px; margin: 0 auto; }
    h1 { margin: 0 0 18px; font-size: 26px; }
    dl { display: grid; grid-template-columns: repeat(4, minmax(130px, 1fr)); gap: 1px; background: #d9e1ec; border: 1px solid #d9e1ec; }
    dt, dd { margin: 0; padding: 10px 12px; background: white; overflow-wrap: anywhere; }
    dt { color: #526074; font-weight: 600; }
    table { width: 100%; margin-top: 22px; border-collapse: collapse; background: white; }
    th, td { padding: 10px; border: 1px solid #d9e1ec; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
    th { background: #edf2f8; white-space: nowrap; }
    tbody tr:nth-child(even) { background: #f8fafc; }
  </style>
</head>
<body>
<main>
  <h1>组团订单归档</h1>
  <dl>
    ${item("账号", account)}
    ${item("区服", ledger.serverIdx)}
    ${item("触发来源", ledger.trigger)}
    ${item("开始时间", ledger.startedAt)}
    ${item("结束时间", ledger.finishedAt)}
    ${item("持续时间", duration)}
    ${item("初始订单号", ledger.initialOrderNum)}
    ${item("最终订单号", ledger.finalOrderNum)}
    ${item("成功提交", summary.successfulSubmissions)}
    ${item("库存不足", summary.shortages)}
    ${item("刷新次数", summary.refreshes)}
    ${item("失败次数", summary.failures)}
    ${item("累计消耗鲜花", summary.flowersConsumed)}
    ${item("最终倍率", ledger.multiplier)}
    ${item("奖励", ledger.reward)}
    ${item("最终状态", ledger.finalStatus)}
    ${item("停止原因", ledger.stopReason)}
    ${item("付费续单", "否")}
  </dl>
  <table>
    <thead>
      <tr><th>序号</th><th>时间</th><th>订单进度</th><th>花朵</th><th>数量</th><th>提交前库存</th><th>操作</th><th>状态</th><th>说明</th></tr>
    </thead>
    <tbody>
${rows}
    </tbody>
  </table>
</main>
</body>
</html>
`;
}

export function createTeamOrderArchive(options = {}) {
  const statusDir = options.statusDir ?? process.env.STATUS_DOC_DIR;
  const profileId = String(options.profileId ?? "");
  const uid = String(options.uid ?? "");
  const runId = String(options.runId ?? "");
  assertSafeSegment(profileId, "profileId");
  assertSafeSegment(runId, "runId");
  if (!statusDir) {
    throw new Error("Missing statusDir");
  }

  const fileSystem = options.fileSystem ?? fs;
  const now = options.now ?? (() => new Date());
  const setTimeoutFn = options.setTimeoutFn ?? setTimeout;
  const clearTimeoutFn = options.clearTimeoutFn ?? clearTimeout;
  const archiveDir = path.join(path.resolve(String(statusDir)), "team-orders");
  const jsonPath = path.join(archiveDir, `${runId}.json`);
  const expectedHtmlPattern = new RegExp(
    `^team-order-[A-Za-z0-9_-]+-${runId}\\.html$`,
  );

  let ledger;
  let started = false;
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

  function writeJsonSnapshot() {
    const content = `${JSON.stringify(ledger, null, 2)}\n`;
    const current = jsonWriteTail
      .catch(() => {})
      .then(() => atomicWrite(jsonPath, content));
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
      message: String(error?.message ?? error ?? "HTML archive write failed").slice(
        0,
        500,
      ),
    });
  }

  function queueHtmlWrite() {
    const current = htmlWriteTail.catch(() => {}).then(async () => {
      try {
        await atomicWrite(htmlPath(), renderHtml(ledger));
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
    if (!started || !ledger) {
      throw new Error("Team order archive has not started");
    }
  }

  async function start(initial = {}) {
    await enqueueOperation(async () => {
      if (started) {
        return;
      }
      await fileSystem.mkdir(archiveDir, { recursive: true });
      try {
        const restored = JSON.parse(await fileSystem.readFile(jsonPath, "utf8"));
        if (restored.runId !== runId || restored.profileId !== profileId) {
          throw new Error("Archive identity mismatch");
        }
        ledger = {
          ...restored,
          paidRenew: false,
          events: Array.isArray(restored.events) ? restored.events : [],
          archiveErrors: Array.isArray(restored.archiveErrors)
            ? restored.archiveErrors
            : [],
        };
        if (!expectedHtmlPattern.test(String(ledger.htmlFile ?? ""))) {
          throw new Error("Invalid archive HTML filename");
        }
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
          label: options.label ?? "",
          serverIdx: options.serverIdx ?? "",
          trigger: initial.trigger ?? "",
          startedAt: startedAt.toISOString(),
          finishedAt: null,
          initialOrderNum: initial.initialOrderNum ?? null,
          finalOrderNum: initial.initialOrderNum ?? null,
          finalStatus: "running",
          stopReason: null,
          multiplier: null,
          reward: null,
          paidRenew: false,
          htmlFile: `team-order-${timestampForFile(startedAt)}-${runId}.html`,
          events: [],
          archiveErrors: [],
        };
      }
      started = true;
      await writeJsonSnapshot();
    });
    await forceHtmlWrite();
  }

  function append(event = {}) {
    return enqueueOperation(async () => {
      assertStarted();
      const timestamp = asDate(now());
      const record = {
        ...event,
        sequence: ledger.events.length + 1,
        timestampMs: timestamp.getTime(),
        timestamp: timestamp.toISOString(),
      };
      ledger.events.push(record);
      await writeJsonSnapshot();
      scheduleHtmlWrite();
      return record;
    });
  }

  async function finish(result = {}) {
    await enqueueOperation(async () => {
      assertStarted();
      if (ledger.finishedAt) {
        return;
      }
      const finishedAt = asDate(now());
      ledger.finishedAt = finishedAt.toISOString();
      ledger.finalStatus = result.finalStatus ?? ledger.finalStatus;
      ledger.finalOrderNum = result.finalOrderNum ?? ledger.finalOrderNum;
      ledger.multiplier = result.multiplier ?? ledger.multiplier;
      ledger.reward = result.reward ?? ledger.reward;
      ledger.stopReason = result.stopReason ?? ledger.stopReason;
      ledger.paidRenew = false;
      await writeJsonSnapshot();
    });
    await forceHtmlWrite();
  }

  async function flush() {
    await enqueueOperation(async () => {
      assertStarted();
      ledger.paidRenew = false;
      await writeJsonSnapshot();
    });
    await forceHtmlWrite();
  }

  return {
    start,
    append,
    finish,
    flush,
  };
}
