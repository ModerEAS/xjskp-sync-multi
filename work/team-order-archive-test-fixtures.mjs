import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { createTeamOrderRunId } from "./team-order-archive.mjs";

export async function withTempDir(prefix, run) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  try {
    return await run(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

export async function readLedger(statusDir, runId) {
  return JSON.parse(
    await fs.readFile(path.join(statusDir, "team-orders", `${runId}.json`), "utf8"),
  );
}

export function createFakeTimers() {
  const timers = [];
  return {
    timers,
    setTimeoutFn(callback, delay) {
      const timer = { callback, delay, cleared: false };
      timers.push(timer);
      return timer;
    },
    clearTimeoutFn(timer) {
      timer.cleared = true;
    },
  };
}

export function archiveOptions(statusDir, overrides = {}) {
  return {
    statusDir,
    profileId: "profile-1",
    uid: "uid-1",
    label: "测试账号",
    serverIdx: 7,
    runId: createTeamOrderRunId({
      profileId: "profile-1",
      uid: "uid-1",
      startTime: 1_000,
      activeTime: 900,
    }),
    now: () => new Date("2026-07-24T00:00:00.000Z"),
    ...overrides,
  };
}
