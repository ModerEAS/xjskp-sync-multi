import fsp from "node:fs/promises";
import path from "node:path";

const DEFAULT_RETRY_DELAYS_MS = Object.freeze([0, 25, 100, 250]);
const TRANSIENT_RENAME_CODES = new Set(["EACCES", "EBUSY", "EEXIST", "EPERM"]);

export function createLatestAtomicWriter({
  fs = fsp,
  retryDelaysMs = DEFAULT_RETRY_DELAYS_MS,
  wait = delay,
  now = Date.now,
  random = Math.random,
  onError = () => {},
} = {}) {
  const states = new Map();
  const delays = normalizeRetryDelays(retryDelaysMs);

  function enqueue(filePath, content) {
    const key = path.resolve(String(filePath));
    const state = states.get(key) || { filePath: key, pending: null, running: null };
    state.pending = Buffer.isBuffer(content) ? Buffer.from(content) : Buffer.from(String(content));
    states.set(key, state);
    ensureDrain(state);
  }

  function ensureDrain(state) {
    if (state.running) return state.running;
    state.running = drain(state).finally(() => {
      state.running = null;
      if (state.pending) ensureDrain(state);
    });
    return state.running;
  }

  async function drain(state) {
    while (state.pending) {
      const content = state.pending;
      state.pending = null;
      try {
        await writeAtomic(state.filePath, content, { fs, delays, wait, now, random });
      } catch (error) {
        try {
          onError({
            path: state.filePath,
            code: error?.code || null,
            message: error?.message || String(error),
            attempts: error?.attempts || 1,
          });
        } catch {}
      }
    }
  }

  async function flush() {
    while (true) {
      for (const state of states.values()) {
        if (state.pending && !state.running) ensureDrain(state);
      }
      const running = Array.from(states.values()).map((state) => state.running).filter(Boolean);
      if (!running.length) return;
      await Promise.allSettled(running);
    }
  }

  return { enqueue, flush };
}

async function writeAtomic(filePath, content, { fs, delays, wait, now, random }) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Number(now())}.${Math.floor(Number(random()) * 0x1_0000_0000).toString(16)}.tmp`;
  let renamed = false;
  let attempts = 0;
  try {
    await fs.writeFile(tmpPath, content);
    for (let index = 0; index < delays.length; index += 1) {
      if (index > 0 && delays[index] > 0) await wait(delays[index]);
      attempts += 1;
      try {
        await fs.rename(tmpPath, filePath);
        renamed = true;
        return;
      } catch (error) {
        if (!TRANSIENT_RENAME_CODES.has(error?.code) || index === delays.length - 1) {
          error.attempts = attempts;
          throw error;
        }
      }
    }
  } finally {
    if (!renamed) await fs.rm(tmpPath, { force: true }).catch(() => {});
  }
}

function normalizeRetryDelays(values) {
  const normalized = Array.isArray(values)
    ? values.map((value) => Math.max(0, Number(value) || 0))
    : [];
  return normalized.length ? normalized : [0];
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
