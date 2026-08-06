import fsp from "node:fs/promises";
import path from "node:path";

const RECOVERY_DELAYS_MS = Object.freeze([2_000, 5_000, 15_000, 30_000, 60_000]);
const RECOVERABLE_RUNTIME_REASONS = new Set([
  "pid-not-found",
  "worker-error",
  "worker-handle-not-found",
  "runtime-temporary",
  "transient-runtime",
]);

export function shouldAutoRecover(exit = {}, desired = {}) {
  if (exit.mode !== "loop" || desired.desiredState !== "running") return false;
  if (exit.category === "network" || exit.category === "stalled") return true;
  if (exit.category === "worker" || exit.category === "process") {
    return RECOVERABLE_RUNTIME_REASONS.has(exit.reason);
  }
  return exit.category === "runtime" && RECOVERABLE_RUNTIME_REASONS.has(exit.reason);
}

export function getRecoveryDelayMs(attempt) {
  const normalizedAttempt = Math.max(1, Math.floor(Number(attempt) || 1));
  if (normalizedAttempt <= RECOVERY_DELAYS_MS.length) {
    return RECOVERY_DELAYS_MS[normalizedAttempt - 1];
  }
  const extended = 60_000 * (2 ** (normalizedAttempt - RECOVERY_DELAYS_MS.length));
  return Math.min(300_000, extended);
}

export function createDesiredRunStore(options = {}) {
  const runtimeDir = options.runtimeDir || path.join(process.cwd(), "runtime");
  const fs = options.fs || fsp;
  const now = options.now || (() => new Date());
  const dir = options.dir || path.join(runtimeDir, "system", "desired-runs");
  const retryDelayMs = Math.max(0, Math.floor(Number(options.retryDelayMs ?? 50)));
  const maxWriteAttempts = Math.max(1, Math.floor(Number(options.maxWriteAttempts ?? 8)));
  const waitFn = options.waitFn || delay;
  const writeQueues = new Map();

  function filePath(profileId) {
    const id = normalizeProfileId(profileId);
    return path.join(dir, `${encodeURIComponent(id)}.json`);
  }

  async function read(profileId) {
    try {
      return normalizeRecord(JSON.parse(await fs.readFile(filePath(profileId), "utf8")));
    } catch (err) {
      if (err?.code === "ENOENT") return null;
      throw err;
    }
  }

  async function list() {
    let names;
    try {
      names = await fs.readdir(dir);
    } catch (err) {
      if (err?.code === "ENOENT") return [];
      throw err;
    }
    const records = await Promise.all(
      names
        .filter((name) => name.toLowerCase().endsWith(".json"))
        .map(async (name) => {
          try {
            return normalizeRecord(JSON.parse(await fs.readFile(path.join(dir, name), "utf8")));
          } catch {
            return null;
          }
        }),
    );
    return records.filter(Boolean).sort((a, b) => a.profileId.localeCompare(b.profileId));
  }

  async function write(profileId, patch = {}) {
    const id = normalizeProfileId(profileId);
    const previousWrite = writeQueues.get(id) || Promise.resolve();
    let tracked;
    const current = previousWrite
      .catch(() => {})
      .then(() => writeUnlocked(id, patch));
    tracked = current.finally(() => {
      if (writeQueues.get(id) === tracked) writeQueues.delete(id);
    });
    writeQueues.set(id, tracked);
    return await tracked;
  }

  async function writeUnlocked(id, patch) {
    const previous = await read(id);
    const record = normalizeRecord({
      ...(previous || {}),
      ...patch,
      version: 1,
      profileId: id,
      mode: "loop",
      updatedAt: now().toISOString(),
    });
    await fs.mkdir(dir, { recursive: true });
    const target = filePath(id);
    const temp = `${target}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
    await fs.writeFile(temp, `${JSON.stringify(record, null, 2)}\n`, "utf8");
    try {
      for (let attempt = 1; attempt <= maxWriteAttempts; attempt++) {
        try {
          await fs.rename(temp, target);
          return record;
        } catch (err) {
          if (!isRetryableWindowsRenameError(err) || attempt >= maxWriteAttempts) throw err;
          await waitFn(retryDelayMs * attempt);
        }
      }
      return record;
    } finally {
      await fs.rm(temp, { force: true }).catch(() => {});
    }
  }

  return {
    dir,
    filePath,
    read,
    list,
    write,
  };
}

function isRetryableWindowsRenameError(error) {
  return ["EPERM", "EBUSY", "EACCES"].includes(error?.code);
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function normalizeRecord(value) {
  if (!value || typeof value !== "object") return null;
  const profileId = String(value.profileId || "").trim();
  if (!profileId) return null;
  const desiredState = value.desiredState === "running" ? "running" : "stopped";
  const restartAttempt = Math.max(0, Math.floor(Number(value.restartAttempt) || 0));
  return {
    version: 1,
    profileId,
    mode: "loop",
    desiredState,
    restartAttempt,
    recoveryStatus: normalizeNullableText(value.recoveryStatus),
    nextRetryAt: normalizeNullableText(value.nextRetryAt),
    lastReason: normalizeNullableText(value.lastReason),
    updatedAt: normalizeNullableText(value.updatedAt),
  };
}

function normalizeProfileId(value) {
  const id = String(value || "").trim();
  if (!id) throw new Error("profileId is required");
  return id;
}

function normalizeNullableText(value) {
  if (value === null || value === undefined || value === "") return null;
  return String(value);
}
