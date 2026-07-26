import fs from "node:fs/promises";
import path from "node:path";

const MAX_PAGE = 100000;
const MAX_PAGE_SIZE = 50;
const SAFE_LEDGER_NAME = /^[A-Za-z0-9_-]+\.json$/;

export function isSafeTeamOrderHtmlName(name) {
  return /^team-order-\d{8}T\d{6}\d{3}Z-[a-f0-9]{24}\.html$/i.test(String(name || ""));
}

export async function listTeamOrderArtifacts(dir, options = {}) {
  const page = boundedInteger(options.page, 1, MAX_PAGE, 1);
  const pageSize = boundedInteger(options.pageSize, 1, MAX_PAGE_SIZE, 20);
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (error?.code === "ENOENT") {
      return { items: [], page, pageSize, total: 0 };
    }
    throw error;
  }

  const items = await Promise.all(entries
    .filter((entry) => entry.isFile() && SAFE_LEDGER_NAME.test(entry.name))
    .map((entry) => readArtifactSummary(path.join(dir, entry.name), entry.name)));
  items.sort((left, right) => (
    right.sortTime - left.sortTime
    || right.sourceName.localeCompare(left.sourceName)
  ));

  const start = (page - 1) * pageSize;
  return {
    items: items.slice(start, start + pageSize).map(({ sortTime, sourceName, ...item }) => item),
    page,
    pageSize,
    total: items.length,
  };
}

async function readArtifactSummary(filePath, sourceName) {
  const runId = sourceName.slice(0, -".json".length);
  const stat = await fs.stat(filePath);
  try {
    const ledger = JSON.parse(await fs.readFile(filePath, "utf8"));
    const startedAt = valueOrNull(ledger?.startedAt);
    const htmlName = isSafeTeamOrderHtmlName(ledger?.htmlFile) ? ledger.htmlFile : null;
    return {
      runId: valueOrNull(ledger?.runId) || runId,
      profileId: valueOrNull(ledger?.profileId),
      uid: valueOrNull(ledger?.uid),
      label: valueOrNull(ledger?.label),
      serverIdx: valueOrNull(ledger?.serverIdx),
      trigger: valueOrNull(ledger?.trigger),
      startedAt,
      finishedAt: valueOrNull(ledger?.finishedAt),
      initialOrderNum: valueOrNull(ledger?.initialOrderNum),
      finalOrderNum: valueOrNull(ledger?.finalOrderNum),
      finalStatus: valueOrNull(ledger?.finalStatus),
      stopReason: valueOrNull(ledger?.stopReason),
      multiplier: valueOrNull(ledger?.multiplier),
      reward: valueOrNull(ledger?.reward),
      paidRenew: ledger?.paidRenew === true,
      htmlName,
      readError: false,
      sortTime: validTime(startedAt, stat.mtimeMs),
      sourceName,
    };
  } catch {
    return {
      runId,
      profileId: null,
      startedAt: null,
      finishedAt: null,
      finalStatus: null,
      htmlName: null,
      readError: true,
      sortTime: stat.mtimeMs,
      sourceName,
    };
  }
}

function boundedInteger(value, minimum, maximum, fallback) {
  if (value === null || value === undefined || value === "") return fallback;
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.trunc(number)));
}

function valueOrNull(value) {
  return value === undefined || value === "" ? null : value;
}

function validTime(value, fallback) {
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : fallback;
}
