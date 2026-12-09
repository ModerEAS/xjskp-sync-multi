import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { mergeGameSync } from "./garden-state.mjs";
import {
  createTeamOrderArchive,
  createTeamOrderRunId,
} from "./team-order-archive.mjs";
import {
  TEAM_ORDER_IFACES,
} from "./team-order-state.mjs";
import {
  createTeamOrderRunner,
  TEAM_ORDER_LIMITS,
  TEAM_ORDER_UI_TIMINGS,
} from "./team-order-runner.mjs";
import {
  activeOrder,
  createFixtureRunner,
  createRecordingArchive,
  createRecordingOneShotArchive,
  fixtureRunnerConfig,
  response,
  settleWithin,
  syncWithTeam,
  withTempDir,
} from "./team-order-runner-test-fixtures.mjs";

test("an active team order completes instead of finalizing the legacy archive as protected", async () => {
  const clock = {
    epochMs: 10_000,
    monotonicMs: 0,
    sleeps: [],
  };
  const fixture = createFixtureRunner({
    clock,
    getExperienceGuard: () => ({
      blocked: true,
      reasonText: "test protection",
    }),
    request: async () => response(syncWithTeam({ status: 0 })),
  });
  const identity = {
    startTime: 10_000,
    activeTime: 10_125,
  };

  const first = await fixture.runner.handle(activeOrder(identity), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });
  assert.equal(first.finalReason, "server-ended");
  assert.equal(fixture.archive.finish.length, 1);
  assert.equal(fixture.archive.finish[0].finalStatus, "completed");
  assert.equal(fixture.archive.finish[0].stopReason, "server-ended");
});

test("one-shot archive records an active team order completion exactly once", async () => {
  await withTempDir("team-order-runner-recoverable-stop-", async (statusDir) => {
    const identity = {
      profileId: "p1",
      uid: "u1",
      startTime: 5_000,
      activeTime: 5_125,
    };
    const runId = createTeamOrderRunId(identity);
    const { runner } = createFixtureRunner({
      useProductionArchiveClock: true,
      getExperienceGuard: () => ({
        blocked: true,
        reasonText: "test protection",
      }),
      request: async () => response(syncWithTeam({ status: 0 })),
      createArchive(archiveIdentity) {
        return createTeamOrderArchive({
          statusDir,
          ...archiveIdentity,
          runId: createTeamOrderRunId(archiveIdentity),
          label: "测试账号",
          serverIdx: 1,
        });
      },
    });
    const syncValue = activeOrder({
      startTime: identity.startTime,
      activeTime: identity.activeTime,
    });

    const first = await runner.handle(syncValue, {
      trigger: "startup",
      config: fixtureRunnerConfig(),
    });
    await runner.flush();
    assert.equal(first.finalReason, "server-ended");

    const jsonPath = path.join(statusDir, "team-orders", `${runId}.json`);
    const ledger = JSON.parse(await fs.readFile(jsonPath, "utf8"));
    const htmlPath = path.join(statusDir, "team-orders", ledger.htmlFile);
    await fs.access(htmlPath);
    assert.ok(ledger.finishedAt);
    assert.equal(ledger.finalStatus, "completed");
    assert.equal(ledger.stopReason, "server-ended");

    const files = await fs.readdir(path.join(statusDir, "team-orders"));
    assert.equal(files.filter((name) => name === `${runId}.json`).length, 1);
    assert.equal(
      files.filter((name) => name.endsWith(`-${runId}.html`)).length,
      1,
    );
  });
});

test("next mutation waits for the preceding business event JSON append", async () => {
  let releaseAppend;
  let notifyAppendStarted;
  const appendStarted = new Promise((resolve) => {
    notifyAppendStarted = resolve;
  });
  const appendGate = new Promise((resolve) => {
    releaseAppend = resolve;
  });
  const archiveFixture = createRecordingArchive({
    append: async () => {
      notifyAppendStarted();
      await appendGate;
    },
  });
  let requestCount = 0;
  const { runner } = createFixtureRunner({
    archiveFixture,
    request: async () => {
      requestCount += 1;
      return requestCount === 1
        ? response(activeOrder({
            orderNum: 2,
            flowerId: 23_002,
            bag: { 23_002: 15 },
          }))
        : response(syncWithTeam({ status: 0 }));
    },
  });

  const handling = runner.handle(activeOrder(), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });
  await appendStarted;
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(requestCount, 1);

  releaseAppend();
  const result = await handling;
  assert.equal(requestCount, 2);
  assert.equal(result.finalReason, "server-ended");
});

test("persistent archive start failure is bounded and isolated before the next mutation", async () => {
  const archiveFixture = createRecordingArchive({
    start: async () => {
      throw new Error("disk start failed");
    },
  });
  const startAttemptsBeforeRequest = [];
  const { runner } = createFixtureRunner({
    archiveFixture,
    request: async () => {
      startAttemptsBeforeRequest.push(archiveFixture.calls.start.length);
      return startAttemptsBeforeRequest.length === 1
        ? response(activeOrder({
            orderNum: 2,
            flowerId: 23_002,
            bag: { 23_002: 15 },
          }))
        : response(syncWithTeam({ status: 0 }));
    },
  });

  const result = await runner.handle(activeOrder(), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });

  assert.equal(startAttemptsBeforeRequest.length, 2);
  assert.ok(startAttemptsBeforeRequest[1] >= 2);
  assert.deepEqual(result.archiveErrors, [{
    method: "start",
    kind: "error",
    message: "disk start failed",
  }]);
  assert.equal(result.finalReason, "server-ended");
});

test("archive append failure isolates the archive, records the path, and lets business continue", async () => {
  const archiveFixture = createRecordingArchive({
    append: async () => {
      throw new Error("disk append failed");
    },
  });
  let requestCount = 0;
  const { runner } = createFixtureRunner({
    archiveFixture,
    request: async () => {
      requestCount += 1;
      return requestCount === 1
        ? response(activeOrder({
            orderNum: 2,
            flowerId: 23_002,
            bag: { 23_002: 15 },
          }))
        : response(syncWithTeam({ status: 0 }));
    },
  });

  const result = await runner.handle(activeOrder(), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });

  assert.equal(requestCount, 2);
  assert.deepEqual(result.archiveErrors, [{
    method: "append",
    kind: "error",
    message: "disk append failed",
  }]);
});

test("archive append timeout uses the injected bound before isolating and continuing business", async () => {
  const archiveFixture = createRecordingArchive({
    append: async () => await new Promise(() => {}),
  });
  const requestArchiveTimes = [];
  const fixture = createFixtureRunner({
    archiveFixture,
    archiveCallTimeoutMs: 25,
    request: async () => {
      requestArchiveTimes.push(fixture.archiveClock.monotonicMs);
      return requestArchiveTimes.length === 1
        ? response(activeOrder({
            orderNum: 2,
            flowerId: 23_002,
            bag: { 23_002: 15 },
          }))
        : response(syncWithTeam({ status: 0 }));
    },
  });

  const result = await fixture.runner.handle(activeOrder(), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });

  assert.equal(requestArchiveTimes.length, 2);
  assert.ok(requestArchiveTimes[1] >= 25);
  assert.deepEqual(result.archiveErrors, [{
    method: "append",
    kind: "timeout",
    message: "archive append timed out after 25ms",
  }]);
});
