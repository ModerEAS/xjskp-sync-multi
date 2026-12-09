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

test("official gateway action lock is not duplicated by the runner", async () => {
  const { runner, clock } = createFixtureRunner({
    officialTeamOrderActionLockHandled: true,
    uiTimings: TEAM_ORDER_UI_TIMINGS,
    request: async (iface) => {
      if (iface === TEAM_ORDER_IFACES.submitOrder) {
        return response(activeOrder({
          status: 3,
          orderNum: 2,
          bag: { 23_001: 0 },
        }));
      }
      assert.equal(iface, TEAM_ORDER_IFACES.recvRwd);
      return response(syncWithTeam({ status: 0 }));
    },
  });

  const result = await runner.handle(activeOrder(), {
    trigger: "official-action-lock",
    config: fixtureRunnerConfig(),
  });

  assert.equal(result.finalReason, "server-ended");
  assert.deepEqual(clock.sleeps, [200, 1_300]);
});

test("one-shot archive buffers challenge events and commits only after settlement", async () => {
  const archiveFixture = createRecordingOneShotArchive();
  const { runner, archive } = createFixtureRunner({
    archiveFixture,
    request: async (iface) => {
      assert.equal(iface, TEAM_ORDER_IFACES.recvRwd);
      return response(syncWithTeam({ status: 0 }));
    },
  });

  const result = await runner.handle(activeOrder({ status: 3 }), {
    trigger: "server-ended",
    config: fixtureRunnerConfig(),
    nobleExpAdd: 0,
  });

  assert.equal(result.finalReason, "server-ended");
  assert.equal(archive.start.length, 0);
  assert.equal(archive.append.length, 0);
  assert.equal(archive.finish.length, 0);
  assert.equal(archive.flush, 0);
  assert.equal(archive.commit.length, 1);
  assert.deepEqual(
    archive.commit[0].events.map((event) => event.action),
    ["settle"],
  );
  assert.equal(archive.commit[0].result.finalStatus, "completed");
  assert.equal(archive.commit[0].result.multiplier, 1);
  assert.equal(
    archive.commit[0].result.reward.calculated.displayed[11],
    10_000,
  );
  assert.deepEqual(archive.commit[0].result.reward.items, [
    {
      itemId: 2,
      itemName: "经验",
      rawAmount: 0,
      displayedAmount: 8_000,
    },
    {
      itemId: 11,
      itemName: "金币",
      rawAmount: 0,
      displayedAmount: 10_000,
    },
  ]);
  assert.equal(
    archive.commit[0].result.reward.displayText,
    "经验 8000；金币 1,0000",
  );
});

test("archive finish and flush failures never block completed business", async () => {
  for (const failedMethod of ["finish", "flush"]) {
    const archiveFixture = createRecordingArchive({
      [failedMethod]: async () => {
        throw new Error(`${failedMethod} failed`);
      },
    });
    let requestCount = 0;
    const { runner, archive } = createFixtureRunner({
      archiveFixture,
      request: async () => {
        requestCount += 1;
        return response(syncWithTeam({ status: 0 }));
      },
    });

    const result = await runner.handle(syncWithTeam({
      status: 1,
      startTime: 5_000,
      activeTime: 5_125,
    }), {
      trigger: "startup",
      config: fixtureRunnerConfig(),
    });

    assert.equal(requestCount, 1, failedMethod);
    assert.equal(result.handled, true, failedMethod);
    assert.equal(result.finalReason, "server-ended", failedMethod);
    assert.equal(archive.start.length, 1, failedMethod);
    assert.ok(archive.append.length >= 1, failedMethod);
    assert.equal(archive.finish.length, 1, failedMethod);
    assert.equal(archive.flush, 1, failedMethod);
  }
});

test("production archive deadline ignores a backward-moving Date.now clock", async () => {
  const oldNow = Date.now;
  let dateNowCalls = 0;
  Date.now = () => {
    dateNowCalls += 1;
    return 10_000 - (dateNowCalls * 1_000);
  };

  try {
    const { runner, archive } = createFixtureRunner({
      useProductionArchiveClock: true,
      request: async () => response(syncWithTeam({ status: 0 })),
    });

    const result = await runner.handle(syncWithTeam({
      status: 1,
      startTime: 5_000,
      activeTime: 5_125,
    }), {
      trigger: "startup",
      config: fixtureRunnerConfig(),
    });

    assert.equal(result.finalReason, "server-ended");
    assert.equal(archive.start.length, 1);
    assert.equal(archive.finish.length, 1);
    assert.equal(archive.flush, 1);
    assert.equal(dateNowCalls, 0);
  } finally {
    Date.now = oldNow;
  }
});

test("archive start or append pending cannot consume the final submit window", async () => {
  async function runScenario(pendingMethod = null) {
    let activeArchiveCalls = 0;
    let maximumActiveArchiveCalls = 0;
    let rejectPending;
    const pending = new Promise((_, reject) => {
      rejectPending = reject;
    });
    const archiveFixture = createRecordingArchive(
      Object.fromEntries(
        ["start", "append", "finish", "flush"].map((method) => [
          method,
          async () => {
            activeArchiveCalls += 1;
            maximumActiveArchiveCalls = Math.max(
              maximumActiveArchiveCalls,
              activeArchiveCalls,
            );
            try {
              if (method === pendingMethod) await pending;
            } finally {
              activeArchiveCalls -= 1;
            }
          },
        ]),
      ),
    );
    const requests = [];
    const fixture = createFixtureRunner({
      archiveFixture,
      clock: { epochMs: 47_500, monotonicMs: 0, sleeps: [] },
      request: async (iface, args) => {
        requests.push({ iface, args });
        return response(syncWithTeam({ status: 0 }));
      },
    });

    const result = await settleWithin(
      fixture.runner.handle(activeOrder({
        startTime: 0,
        activeTime: 125,
      }), {
        trigger: "startup",
        config: fixtureRunnerConfig(),
      }),
      `business with ${pendingMethod || "normal"} archive`,
    );
    await settleWithin(
      fixture.runner.flush(),
      `flush with ${pendingMethod || "normal"} archive`,
    );

    if (pendingMethod) {
      rejectPending(new Error(`late ${pendingMethod} rejection`));
      await new Promise((resolve) => setImmediate(resolve));
    }

    return {
      result,
      requests,
      archiveCalls: archiveFixture.calls,
      maximumActiveArchiveCalls,
      activeArchiveCalls,
    };
  }

  const normal = await runScenario();
  const pendingStart = await runScenario("start");
  const pendingAppend = await runScenario("append");
  const expectedRequest = [{
    iface: TEAM_ORDER_IFACES.submitOrder,
    args: {},
  }];

  assert.deepEqual(normal.requests, expectedRequest);
  assert.equal(normal.result.finalReason, "server-ended");
  assert.equal(normal.archiveCalls.finish.length, 1);
  assert.equal(normal.archiveCalls.flush, 1);

  for (const pending of [pendingStart, pendingAppend]) {
    assert.deepEqual(pending.requests, normal.requests);
    assert.equal(pending.result.finalReason, normal.result.finalReason);
    assert.equal(pending.maximumActiveArchiveCalls, 1);
    assert.equal(pending.activeArchiveCalls, 0);
  }
});

for (const pendingMethod of ["start", "append", "finish", "flush"]) {
  test(`a never-settling archive ${pendingMethod} call is bounded and quarantines later archive calls`, async () => {
    let activeArchiveCalls = 0;
    let maximumActiveArchiveCalls = 0;
    const overrides = {};
    for (const method of ["start", "append", "finish", "flush"]) {
      overrides[method] = async () => {
        activeArchiveCalls += 1;
        maximumActiveArchiveCalls = Math.max(
          maximumActiveArchiveCalls,
          activeArchiveCalls,
        );
        if (method === pendingMethod) {
          return await new Promise(() => {});
        }
        activeArchiveCalls -= 1;
      };
    }
    const archiveFixture = createRecordingArchive(overrides);
    let requestCount = 0;
    const fixture = createFixtureRunner({
      archiveFixture,
      request: async () => {
        requestCount += 1;
        return response(syncWithTeam({ status: 0 }));
      },
    });

    const result = await settleWithin(
      fixture.runner.handle(syncWithTeam({
        status: 1,
        startTime: 5_000,
        activeTime: 5_125,
      }), {
        trigger: "startup",
        config: fixtureRunnerConfig(),
      }),
      `pending archive ${pendingMethod}`,
    );
    await settleWithin(
      fixture.runner.flush(),
      `flush after pending archive ${pendingMethod}`,
    );

    const expectedCalls = {
      start: { start: 1, append: 0, finish: 0, flush: 0 },
      append: { start: 1, append: 1, finish: 0, flush: 0 },
      finish: { start: 1, append: 1, finish: 1, flush: 0 },
      flush: { start: 1, append: 1, finish: 1, flush: 1 },
    }[pendingMethod];
    assert.equal(requestCount, 1);
    assert.equal(result.finalReason, "server-ended");
    assert.equal(archiveFixture.calls.start.length, expectedCalls.start);
    assert.equal(archiveFixture.calls.append.length, expectedCalls.append);
    assert.equal(archiveFixture.calls.finish.length, expectedCalls.finish);
    assert.equal(archiveFixture.calls.flush, expectedCalls.flush);
    assert.equal(maximumActiveArchiveCalls, 1);
  });
}

test("a one-shot archive failure is isolated after business completion without extra file writes", async () => {
  await withTempDir("team-order-runner-start-retry-", async (statusDir) => {
    let failNextJsonRename = true;
    let jsonRenameAttempts = 0;
    const identity = {
      profileId: "p1",
      uid: "u1",
      startTime: 5_000,
      activeTime: 5_125,
    };
    const runId = createTeamOrderRunId(identity);
    const jsonPath = path.join(statusDir, "team-orders", `${runId}.json`);
    const fileSystem = {
      ...fs,
      async rename(fromPath, toPath) {
        if (toPath.endsWith(".json")) {
          jsonRenameAttempts += 1;
          if (failNextJsonRename) {
            failNextJsonRename = false;
            throw Object.assign(new Error("simulated transient start failure"), {
              code: "EBUSY",
            });
          }
        }
        return fs.rename(fromPath, toPath);
      },
    };
    const clock = { epochMs: 10_000, monotonicMs: 0, sleeps: [] };
    const archiveClock = { monotonicMs: 0, sleeps: [] };
    const { runner } = createFixtureRunner({
      clock,
      archiveClock,
      createArchive(archiveIdentity) {
        return createTeamOrderArchive({
          statusDir,
          ...archiveIdentity,
          label: "测试账号",
          serverIdx: 1,
          runId: createTeamOrderRunId(archiveIdentity),
          fileSystem,
        });
      },
      request: async () => response(syncWithTeam({ status: 0 })),
      sleep: async (milliseconds) => {
        clock.sleeps.push(milliseconds);
        clock.monotonicMs += milliseconds;
        await new Promise((resolve) => setTimeout(resolve, 1));
      },
      archiveSleep: async (milliseconds) => {
        archiveClock.sleeps.push(milliseconds);
        archiveClock.monotonicMs += 1;
        await new Promise((resolve) => setTimeout(resolve, 1));
      },
    });

    const result = await runner.handle(syncWithTeam({
      status: 1,
      ...identity,
    }), {
      trigger: "startup",
      config: fixtureRunnerConfig(),
    });
    await runner.flush();

    assert.equal(jsonRenameAttempts, 1);
    await assert.rejects(fs.access(jsonPath));
    assert.deepEqual(result.archiveErrors, [{
      method: "commit",
      kind: "error",
      message: "simulated transient start failure",
    }]);
    assert.equal(result.finalReason, "server-ended");
  });
});

test("startTime alone is sufficient for a stable one-shot archive identity", async () => {
  const archiveFixture = createRecordingOneShotArchive();
  const fixture = createFixtureRunner({
    archiveFixture,
    request: async (iface) => {
      assert.equal(iface, TEAM_ORDER_IFACES.recvRwd);
      return response(syncWithTeam({ status: 0 }));
    },
  });
  const syncValue = syncWithTeam({
    status: 3,
    startTime: 42_000,
    orderNum: 7,
    flowerId: 23_001,
  });

  const first = await fixture.runner.handle(syncValue, {
    trigger: "start-time-only",
    config: fixtureRunnerConfig(),
  });

  assert.equal(first.finalReason, "server-ended");
  assert.equal(fixture.archiveIdentities.length, 1);
  assert.equal(fixture.archiveIdentities[0].startTime, 42_000);
  assert.equal(fixture.archive.commit.length, 1);
});

test("real client activeTime or cTime preserves an archive when startTime is absent", async () => {
  for (const [field, value] of [
    ["activeTime", "2026-07-27T09:50:00.000Z"],
    ["cTime", "2026-07-27T09:49:59.000Z"],
  ]) {
    const archiveFixture = createRecordingOneShotArchive();
    const fixture = createFixtureRunner({
      archiveFixture,
      request: async (iface) => {
        assert.equal(iface, TEAM_ORDER_IFACES.recvRwd);
        return response(syncWithTeam({ status: 0 }));
      },
    });
    const syncValue = syncWithTeam({
      status: 3,
      startTime: null,
      [field]: value,
      orderNum: 7,
      flowerId: 23_001,
    });

    const result = await fixture.runner.handle(syncValue, {
      trigger: `client-${field}`,
      config: fixtureRunnerConfig(),
    });

    assert.equal(result.finalReason, "server-ended");
    assert.equal(fixture.archiveIdentities.length, 1, field);
    assert.equal(fixture.archiveIdentities[0].startTime, value, field);
    assert.equal(fixture.archive.commit.length, 1, field);
  }
});

test("confirmed unchanged submit callbacks still wait 300ms and continue", async () => {
  let submitCount = 0;
  const { runner, clock } = createFixtureRunner({
    uiTimings: TEAM_ORDER_UI_TIMINGS,
    request: async (iface) => {
      if (iface === TEAM_ORDER_IFACES.submitOrder) {
        submitCount += 1;
        if (submitCount === 1) return response(activeOrder());
        return response(activeOrder({ status: 3, orderNum: 2 }));
      }
      return response(syncWithTeam({ status: 0 }));
    },
  });

  const result = await runner.handle(activeOrder(), {
    trigger: "unchanged-success",
    config: fixtureRunnerConfig(),
  });

  assert.equal(result.finalReason, "server-ended");
  assert.equal(submitCount, 2);
  assert.deepEqual(clock.sleeps, [200, 300, 300, 1_300]);
});

test("confirmed unchanged callbacks do not end a valid challenge after eight responses", async () => {
  let submitCount = 0;
  const { runner } = createFixtureRunner({
    request: async (iface) => {
      if (iface === TEAM_ORDER_IFACES.submitOrder) {
        submitCount += 1;
        if (submitCount <= 9) return response(activeOrder());
        return response(activeOrder({ status: 3, orderNum: 2 }));
      }
      return response(syncWithTeam({ status: 0 }));
    },
  });

  const result = await runner.handle(activeOrder(), {
    trigger: "no-same-state-stop",
    config: fixtureRunnerConfig(),
  });

  assert.equal(result.finalReason, "server-ended");
  assert.equal(submitCount, 10);
});

test("ordinary submit rejection refreshes truth and continues without a hot loop", async () => {
  let submitCount = 0;
  let truthRefreshCount = 0;
  const { runner, clock, archive } = createFixtureRunner({
    uiTimings: TEAM_ORDER_UI_TIMINGS,
    refreshTruth: async (syncValue) => {
      truthRefreshCount += 1;
      return syncValue;
    },
    request: async (iface) => {
      if (iface === TEAM_ORDER_IFACES.submitOrder) {
        submitCount += 1;
        if (submitCount === 1) {
          return { value: {}, dsName: "ORDER_BUSY", errMsg: "订单处理中" };
        }
        return response(activeOrder({ status: 3, orderNum: 2 }));
      }
      return response(syncWithTeam({ status: 0 }));
    },
  });

  const result = await runner.handle(activeOrder(), {
    trigger: "business-rejection",
    config: fixtureRunnerConfig(),
  });

  assert.equal(result.finalReason, "server-ended");
  assert.equal(submitCount, 2);
  assert.equal(truthRefreshCount, 1);
  assert.equal(clock.sleeps.includes(300), true);
  assert.equal(
    archive.append.some((event) => event.status === "server-rejected"),
    true,
  );
});

test("confirmed submit deducts sparse inventory before the same flower appears again", async () => {
  const config = fixtureRunnerConfig();
  config.orders.set(1, {
    orderNum: 1,
    flowerNum: 60,
    magnification: 100,
  });
  config.orders.set(2, {
    orderNum: 2,
    flowerNum: 80,
    magnification: 100,
  });
  const requests = [];
  const { runner, archive } = createFixtureRunner({
    request: async (iface) => {
      requests.push(iface);
      if (iface === TEAM_ORDER_IFACES.submitOrder) {
        return response(activeOrder({
          orderNum: 2,
          flowerId: 23_090,
          bag: {},
        }));
      }
      if (iface === TEAM_ORDER_IFACES.refreshOrder) {
        return response(activeOrder({
          status: 3,
          orderNum: 2,
          flowerId: 23_090,
          bag: {},
        }));
      }
      return response(syncWithTeam({ status: 0 }));
    },
  });

  const result = await runner.handle(activeOrder({
    flowerId: 23_090,
    bag: { 23_090: 109 },
  }), {
    trigger: "same-flower-sparse-inventory",
    config,
  });

  assert.equal(result.finalReason, "server-ended");
  assert.deepEqual(requests, [
    TEAM_ORDER_IFACES.submitOrder,
    TEAM_ORDER_IFACES.refreshOrder,
    TEAM_ORDER_IFACES.recvRwd,
  ]);
  const submitted = archive.append.find((event) => event.action === "submit");
  const shortage = archive.append.find(
    (event) => event.action === "inventory-shortage",
  );
  assert.equal(submitted.inventoryBefore, 109);
  assert.equal(submitted.inventoryAfter, 49);
  assert.equal(shortage.inventoryBefore, 49);
  assert.equal(shortage.need, 80);
});

