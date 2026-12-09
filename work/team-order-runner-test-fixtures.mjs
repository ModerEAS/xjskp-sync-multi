import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { mergeGameSync } from "./garden-state.mjs";
import { createTeamOrderRunner } from "./team-order-runner.mjs";

export function syncWithTeam(orderTeam, bag = {}, usrData = {}) {
  return {
    orderTeamTot: { orderTeam },
    $usrTot: { data: { id: "u1", ...usrData, bag } },
  };
}

export function response(value) {
  return { value, dsName: null, errMsg: null };
}

export function fixtureRunnerConfig() {
  return {
    durationSeconds: 50,
    maxOrderNum: 160,
    refreshPerSecond: 4,
    paidRenewCost: [1, 60],
    rewardBase: [[2, 8_000], [11, 10_000]],
    orders: new Map(
      Array.from({ length: 160 }, (_, index) => [
        index + 1,
        {
          orderNum: index + 1,
          flowerNum: 15,
          magnification: index < 10 ? 100 : 120,
        },
      ]),
    ),
  };
}

export function createRecordingArchive(overrides = {}) {
  const calls = {
    start: [],
    append: [],
    finish: [],
    flush: 0,
  };
  const archive = {
    async start(value) {
      calls.start.push(value);
      return overrides.start?.(value);
    },
    async append(value) {
      calls.append.push(value);
      return overrides.append?.(value);
    },
    async finish(value) {
      calls.finish.push(value);
      return overrides.finish?.(value);
    },
    async flush() {
      calls.flush += 1;
      return overrides.flush?.();
    },
  };
  return { archive, calls };
}

export function createRecordingOneShotArchive(overrides = {}) {
  const calls = {
    commit: [],
    start: [],
    append: [],
    finish: [],
    flush: 0,
  };
  const archive = {
    async commit(value) {
      calls.commit.push(value);
      return overrides.commit?.(value);
    },
    async start(value) {
      calls.start.push(value);
      return overrides.start?.(value);
    },
    async append(value) {
      calls.append.push(value);
      return overrides.append?.(value);
    },
    async finish(value) {
      calls.finish.push(value);
      return overrides.finish?.(value);
    },
    async flush() {
      calls.flush += 1;
      return overrides.flush?.();
    },
  };
  return { archive, calls };
}

export function createFixtureRunner({
  useProductionArchiveClock = false,
  ...overrides
} = {}) {
  const clock = overrides.clock || {
    epochMs: 10_000,
    monotonicMs: 0,
    sleeps: [],
  };
  const archiveClock = overrides.archiveClock || {
    monotonicMs: 0,
    sleeps: [],
  };
  const archiveFixture =
    overrides.archiveFixture || createRecordingArchive();
  const archiveIdentities = [];
  const runner = createTeamOrderRunner({
    profileId: "p1",
    uid: "u1",
    request: async () => response({}),
    mergeSync: mergeGameSync,
    refreshTruth: async (syncValue) => syncValue,
    getExperienceGuard: () => ({ blocked: false, reasonText: null }),
    createArchive(identity) {
      archiveIdentities.push(identity);
      return archiveFixture.archive;
    },
    nowMs: () => clock.epochMs + clock.monotonicMs,
    monotonicMs: () => clock.monotonicMs,
    sleep: async (milliseconds) => {
      clock.sleeps.push(milliseconds);
      clock.monotonicMs += milliseconds;
    },
    ...(!useProductionArchiveClock ? {
      archiveMonotonicMs: () => archiveClock.monotonicMs,
    } : {}),
    archiveSleep: async (milliseconds) => {
      archiveClock.sleeps.push(milliseconds);
      archiveClock.monotonicMs += milliseconds;
      await new Promise((resolve) => setImmediate(resolve));
    },
    uiTimings: {
      dialogReadyMs: 0,
      nextActionMs: 0,
      rewardReadyMs: 0,
    },
    signal: null,
    shouldStop: async () => null,
    ...overrides,
  });
  return {
    runner,
    clock,
    archiveClock,
    archive: archiveFixture.calls,
    archiveIdentities,
  };
}

export function activeOrder({
  status = 2,
  startTime = 10_000,
  activeTime = startTime + 125,
  orderNum = 1,
  flowerId = 23_001,
  bag = { 23_001: 15 },
  dmd = null,
  ...orderFields
} = {}) {
  return syncWithTeam(
    {
      status,
      startTime,
      activeTime,
      orderNum,
      flowerId,
      ...orderFields,
    },
    bag,
    dmd == null ? {} : { dmd },
  );
}

export async function settleWithin(promise, label, timeoutMs = 250) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Timed out waiting for ${label}`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function withTempDir(prefix, run) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  try {
    return await run(dir);
  } finally {
    await fs.rm(dir, {
      recursive: true,
      force: true,
      maxRetries: 3,
      retryDelay: 25,
    });
  }
}
