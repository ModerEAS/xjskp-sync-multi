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

test("sparse inventory deduction survives intervening orders before the flower repeats", async () => {
  const config = fixtureRunnerConfig();
  config.orders.set(36, {
    orderNum: 36,
    flowerNum: 45,
    magnification: 100,
  });
  config.orders.set(43, {
    orderNum: 43,
    flowerNum: 60,
    magnification: 100,
  });
  let submitCount = 0;
  const requests = [];
  const { runner, archive } = createFixtureRunner({
    request: async (iface) => {
      requests.push(iface);
      if (iface === TEAM_ORDER_IFACES.submitOrder) {
        submitCount += 1;
        if (submitCount === 1) {
          return response(activeOrder({
            orderNum: 37,
            flowerId: 23_001,
            bag: {},
          }));
        }
        return response(activeOrder({
          orderNum: 43,
          flowerId: 23_567,
          bag: {},
        }));
      }
      if (iface === TEAM_ORDER_IFACES.refreshOrder) {
        return response(activeOrder({
          status: 3,
          orderNum: 43,
          flowerId: 23_567,
          bag: {},
        }));
      }
      return response(syncWithTeam({ status: 0 }));
    },
  });

  const result = await runner.handle(activeOrder({
    orderNum: 36,
    flowerId: 23_567,
    bag: { 23_001: 15, 23_567: 61 },
  }), {
    trigger: "repeated-flower-after-intervening-order",
    config,
  });

  assert.equal(result.finalReason, "server-ended");
  assert.equal(submitCount, 2);
  assert.deepEqual(requests, [
    TEAM_ORDER_IFACES.submitOrder,
    TEAM_ORDER_IFACES.submitOrder,
    TEAM_ORDER_IFACES.refreshOrder,
    TEAM_ORDER_IFACES.recvRwd,
  ]);
  const shortage = archive.append.find(
    (event) => event.action === "inventory-shortage",
  );
  assert.equal(shortage.flowerId, 23_567);
  assert.equal(shortage.inventoryBefore, 16);
  assert.equal(shortage.need, 60);
});

test("submit code 301 becomes inventory shortage and refreshes instead of retrying", async () => {
  let submitCount = 0;
  let truthRefreshCount = 0;
  const requests = [];
  const { runner, archive } = createFixtureRunner({
    refreshTruth: async (syncValue) => {
      truthRefreshCount += 1;
      return syncValue;
    },
    request: async (iface) => {
      requests.push(iface);
      if (iface === TEAM_ORDER_IFACES.submitOrder) {
        submitCount += 1;
        if (submitCount === 1) {
          return {
            value: null,
            dsName: "G.ISyncData",
            errMsg: { code: 301, param: { iid: 23_001 } },
          };
        }
        return response(activeOrder({
          status: 3,
          orderNum: 2,
          bag: { 23_001: 14 },
        }));
      }
      if (iface === TEAM_ORDER_IFACES.refreshOrder) {
        return response(activeOrder({
          status: 3,
          orderNum: 1,
          bag: { 23_001: 14 },
        }));
      }
      return response(syncWithTeam({ status: 0 }));
    },
  });

  const result = await runner.handle(activeOrder(), {
    trigger: "submit-inventory-rejection",
    config: fixtureRunnerConfig(),
  });

  assert.equal(result.finalReason, "server-ended");
  assert.equal(submitCount, 1);
  assert.equal(truthRefreshCount, 0);
  assert.deepEqual(requests, [
    TEAM_ORDER_IFACES.submitOrder,
    TEAM_ORDER_IFACES.refreshOrder,
    TEAM_ORDER_IFACES.recvRwd,
  ]);
  const rejected = archive.append.find(
    (event) => event.status === "server-rejected",
  );
  assert.deepEqual(rejected.error, {
    code: 301,
    param: { iid: 23_001 },
    schema: "G.ISyncData",
  });
  assert.equal(
    archive.append.some((event) => event.action === "inventory-shortage"),
    true,
  );
});

test("refresh fixed window starts with dialog initialization instead of after 200ms", async () => {
  let refreshCount = 0;
  const { runner, clock } = createFixtureRunner({
    uiTimings: {
      dialogReadyMs: 200,
      nextActionMs: 0,
      rewardReadyMs: 0,
    },
    request: async (iface) => {
      if (iface === TEAM_ORDER_IFACES.refreshOrder) {
        refreshCount += 1;
        if (refreshCount === 5) {
          return response(activeOrder({
            status: 3,
            orderNum: 2,
            flowerId: 23_010,
            bag: {},
          }));
        }
        return response(activeOrder({
          flowerId: 23_001 + refreshCount,
          bag: {},
        }));
      }
      return response(syncWithTeam({ status: 0 }));
    },
  });

  const result = await runner.handle(activeOrder({ bag: {} }), {
    trigger: "refresh-window-anchor",
    config: fixtureRunnerConfig(),
  });

  assert.equal(result.finalReason, "server-ended");
  assert.equal(refreshCount, 5);
  assert.deepEqual(clock.sleeps, [200, 800]);
});

test("maximum order completion waits 600ms before the 1300ms reward animation", async () => {
  const { runner, clock } = createFixtureRunner({
    uiTimings: TEAM_ORDER_UI_TIMINGS,
    request: async (iface) => {
      if (iface === TEAM_ORDER_IFACES.submitOrder) {
        return response(activeOrder({
          status: 3,
          orderNum: 160,
          bag: { 23_001: 0 },
        }));
      }
      return response(syncWithTeam({ status: 0 }));
    },
  });

  const result = await runner.handle(activeOrder({ orderNum: 159 }), {
    trigger: "maximum-order",
    config: fixtureRunnerConfig(),
  });

  assert.equal(result.finalReason, "server-ended");
  assert.deepEqual(clock.sleeps, [200, 600, 1_300]);
});

test("terminal archive separates server order number from displayed completed count", async () => {
  const archiveFixture = createRecordingOneShotArchive();
  const { runner, archive } = createFixtureRunner({
    archiveFixture,
    request: async () => response(syncWithTeam({ status: 0 })),
  });

  await runner.handle(activeOrder({ status: 3, orderNum: 12 }), {
    trigger: "completed-count",
    config: fixtureRunnerConfig(),
  });

  assert.equal(archive.commit.length, 1);
  assert.equal(archive.commit[0].result.serverOrderNum, 12);
  assert.equal(archive.commit[0].result.completedOrderCount, 11);
  assert.equal(archive.commit[0].result.finalOrderNum, 12);
});

test("direct status 3 entry honors the finish dialog cantBuy flag", async () => {
  const archiveFixture = createRecordingOneShotArchive();
  const requests = [];
  const { runner, archive } = createFixtureRunner({
    archiveFixture,
    request: async (iface, args) => {
      requests.push({ iface, args });
      assert.equal(iface, TEAM_ORDER_IFACES.recvRwd);
      return response(syncWithTeam({ status: 0, remainingNum: 2 }));
    },
  });

  await runner.handle(activeOrder({ status: 3, orderNum: 12 }), {
    trigger: "paid-renew-skip",
    config: fixtureRunnerConfig(),
    getPaidRenewProtectionEnabled: () => false,
  });

  assert.deepEqual(requests, [{ iface: TEAM_ORDER_IFACES.recvRwd, args: {} }]);
  assert.equal(
    archive.commit[0].events.some((event) => (
      event.action === "paid-renew-skipped" && event.status === "skipped"
    )),
    false,
  );
  assert.equal(archive.commit[0].result.paidRenewAvailable, false);
  assert.equal(archive.commit[0].result.paidRenewSkipped, false);
});

test("challenge completion declines a protected paid renewal with the official non-purchase tuple", async () => {
  const archiveFixture = createRecordingOneShotArchive();
  const requests = [];
  const { runner, archive } = createFixtureRunner({
    archiveFixture,
    request: async (iface, args) => {
      requests.push({ iface, args });
      if (iface === TEAM_ORDER_IFACES.submitOrder) {
        return response(activeOrder({
          status: 3,
          orderNum: 2,
          bag: { 23_001: 0 },
        }));
      }
      if (iface === TEAM_ORDER_IFACES.recvRwd) {
        return response(syncWithTeam({ status: 0, remainingNum: 2 }));
      }
      assert.equal(iface, TEAM_ORDER_IFACES.takeOrder);
      assert.deepEqual(args, { isAgree: false, isCost: true });
      return response(syncWithTeam({ status: 0, remainingNum: 2 }));
    },
  });

  await runner.handle(activeOrder(), {
    trigger: "paid-renew-skip",
    config: fixtureRunnerConfig(),
  });

  assert.deepEqual(requests, [
    { iface: TEAM_ORDER_IFACES.submitOrder, args: {} },
    { iface: TEAM_ORDER_IFACES.recvRwd, args: {} },
    {
      iface: TEAM_ORDER_IFACES.takeOrder,
      args: { isAgree: false, isCost: true },
    },
  ]);
  assert.equal(
    archive.commit[0].events.some((event) => (
      event.action === "paid-renew-skipped" && event.status === "skipped"
    )),
    true,
  );
  assert.equal(archive.commit[0].result.paidRenewAvailable, true);
  assert.equal(archive.commit[0].result.paidRenewSkipped, true);
});

test("paid renewal reads the latest disabled protection value, pays once, and completes the renewed challenge", async () => {
  const archiveFixture = createRecordingOneShotArchive();
  const requests = [];
  let protectionReads = 0;
  let experienceGuardReads = 0;
  const { runner, archive } = createFixtureRunner({
    archiveFixture,
    request: async (iface, args) => {
      requests.push({ iface, args });
      if (iface === TEAM_ORDER_IFACES.submitOrder && requests.length === 1) {
        return response(activeOrder({
          status: 3,
          orderNum: 2,
          remainingNum: 1,
          bag: { 1: 0, 23_001: 0 },
          dmd: 120,
        }));
      }
      if (iface === TEAM_ORDER_IFACES.recvRwd && requests.length === 2) {
        return response(syncWithTeam(
          { status: 0, remainingNum: 1 },
          { 1: 0 },
          { dmd: 120 },
        ));
      }
      if (iface === TEAM_ORDER_IFACES.takeOrder) {
        return response(activeOrder({
          status: 2,
          startTime: 20_000,
          orderNum: 1,
          remainingNum: 0,
          bag: { 1: 0, 23_001: 15 },
          dmd: 60,
        }));
      }
      if (iface === TEAM_ORDER_IFACES.submitOrder) {
        return response(activeOrder({
          status: 3,
          startTime: 20_000,
          orderNum: 2,
          remainingNum: 0,
          bag: { 1: 0, 23_001: 0 },
          dmd: 60,
        }));
      }
      assert.equal(iface, TEAM_ORDER_IFACES.recvRwd);
      return response(syncWithTeam(
        { status: 0, remainingNum: 0 },
        { 1: 0 },
        { dmd: 60 },
      ));
    },
  });

  const context = {
    trigger: "paid-renew-success",
    config: fixtureRunnerConfig(),
    capability: {
      ready: true,
      teamOrderPaidRenewProtectionEnabled: true,
    },
    getPaidRenewProtectionEnabled() {
      protectionReads += 1;
      return false;
    },
    getPaidRenewExperienceGuard() {
      experienceGuardReads += 1;
      return { blocked: false };
    },
  };
  const ordinary = await runner.handle(activeOrder({
    remainingNum: 1,
    bag: { 1: 0, 23_001: 15 },
    dmd: 120,
  }), context);
  const result = await runner.handle(ordinary.syncValue, context);

  const paidRequests = requests.filter(({ args }) => args?.isCost === true);
  assert.equal(protectionReads, 1);
  assert.equal(experienceGuardReads, 1);
  assert.deepEqual(paidRequests, [{
    iface: TEAM_ORDER_IFACES.takeOrder,
    args: { isAgree: true, isCost: true },
  }]);
  assert.equal(ordinary.finalReason, "paid-renew-continued");
  assert.equal(result.finalReason, "server-ended");
  assert.equal(result.submittedCount, 1);
  assert.equal(result.paidRenewPurchasedCount, 1);
  assert.equal(result.paidRenewConfirmedCost, 60);
  const paidEvent = archive.commit[1].events.find(
    (event) => event.action === "paid-renew" && event.status === "success",
  );
  assert.deepEqual({
    costItemId: paidEvent.costItemId,
    costAmount: paidEvent.costAmount,
    balanceBefore: paidEvent.balanceBefore,
    balanceAfter: paidEvent.balanceAfter,
    remainingNumBefore: paidEvent.remainingNumBefore,
    remainingNumAfter: paidEvent.remainingNumAfter,
    confirmationEvidence: paidEvent.confirmationEvidence,
    serverConfirmed: paidEvent.serverConfirmed,
  }, {
    costItemId: 1,
    costAmount: 60,
    balanceBefore: 120,
    balanceAfter: 60,
    remainingNumBefore: 1,
    remainingNumAfter: 0,
    confirmationEvidence: [
      "remaining-num-decreased",
      "yuanbao-cost-debited",
    ],
    serverConfirmed: true,
  });
  assert.equal(archive.commit[0].result.paidRenewPurchasedCount, 0);
  assert.equal(archive.commit[0].result.paidRenewConfirmedCost, 0);
  assert.equal(archive.commit[1].result.paidRenewPurchasedCount, 1);
  assert.equal(archive.commit[1].result.paidRenewConfirmedCost, 60);
});

test("paid renewal writes the renewed challenge as a separate archive with its own reward", async () => {
  await withTempDir("team-order-paid-renew-split-", async (statusDir) => {
    const identities = [];
    let submitCount = 0;
    let settlementCount = 0;
    let settleRenewedReward;
    const fixture = createFixtureRunner({
      useProductionArchiveClock: true,
      createArchive(identity) {
        identities.push(identity);
        return createTeamOrderArchive({
          statusDir,
          ...identity,
          label: "测试账号",
          serverIdx: 1,
          runId: createTeamOrderRunId(identity),
        });
      },
      request: async (iface, args) => {
        if (iface === TEAM_ORDER_IFACES.submitOrder) {
          submitCount += 1;
          return response(activeOrder({
            status: 3,
            startTime: submitCount === 1 ? 10_000 : 20_000,
            orderNum: 2,
            remainingNum: submitCount === 1 ? 1 : 0,
            rwd: submitCount === 1
              ? { 2: 100, 11: 200 }
              : { 2: 300, 11: 400 },
            bag: { 23_001: 0 },
            dmd: submitCount === 1 ? 120 : 60,
          }));
        }
        if (iface === TEAM_ORDER_IFACES.recvRwd) {
          settlementCount += 1;
          if (settlementCount === 1) {
            return response(syncWithTeam(
              { status: 0, remainingNum: 1 },
              {},
              { dmd: 120 },
            ));
          }
          return await new Promise((resolve) => {
            settleRenewedReward = resolve;
          });
        }
        assert.equal(iface, TEAM_ORDER_IFACES.takeOrder);
        assert.deepEqual(args, { isAgree: true, isCost: true });
        return response(activeOrder({
          status: 2,
          startTime: 20_000,
          orderNum: 1,
          remainingNum: 0,
          bag: { 23_001: 15 },
          dmd: 60,
        }));
      },
    });
    const context = {
      trigger: "paid-renew-split",
      config: fixtureRunnerConfig(),
      nobleExpAdd: 0,
      getPaidRenewProtectionEnabled: () => false,
      experienceGuard: { blocked: false },
    };

    const ordinary = await fixture.runner.handle(activeOrder({
      remainingNum: 1,
      bag: { 23_001: 15 },
      dmd: 120,
    }), context);

    assert.equal(ordinary.finalReason, "paid-renew-continued");
    assert.equal(identities.length, 1);

    const renewedPending = await fixture.runner.handle(
      ordinary.syncValue,
      context,
    );
    assert.equal(renewedPending.finalReason, "settlement-pending");
    assert.equal(identities.length, 2);

    settleRenewedReward(response(syncWithTeam(
      { status: 0, remainingNum: 0 },
      {},
      { dmd: 60 },
    )));
    await Promise.resolve();
    await Promise.resolve();
    const renewed = await fixture.runner.handle(
      renewedPending.syncValue,
      context,
    );
    await fixture.runner.flush();

    assert.equal(renewed.finalReason, "server-ended");
    assert.deepEqual(
      identities.map((identity) => identity.startTime),
      [10_000, 20_000],
    );
    const archiveFiles = await fs.readdir(path.join(statusDir, "team-orders"));
    const jsonFiles = archiveFiles.filter((name) => name.endsWith(".json"));
    assert.equal(jsonFiles.length, 2, JSON.stringify({
      identities,
      archiveFiles,
      ordinaryArchiveErrors: ordinary.archiveErrors,
      renewedArchiveErrors: renewed.archiveErrors,
    }));
    const ledgers = (await Promise.all(jsonFiles.map(async (name) => (
      JSON.parse(await fs.readFile(
        path.join(statusDir, "team-orders", name),
        "utf8",
      ))
    )))).sort((left, right) => (
      Date.parse(left.startedAt) - Date.parse(right.startedAt)
    ));
    assert.equal(new Set(ledgers.map((ledger) => ledger.runId)).size, 2);
    assert.deepEqual(
      ledgers.map((ledger) => ledger.events.map((event) => event.action)),
      [
        ["submit", "settle"],
        ["paid-renew", "submit", "settle", "settle"],
      ],
    );
    assert.deepEqual(
      ledgers.map((ledger) => ledger.reward.calculated.displayed),
      [
        { 2: 8_100, 11: 10_200 },
        { 2: 8_300, 11: 10_400 },
      ],
    );
    assert.deepEqual(
      ledgers.map((ledger) => ({
        paidRenew: ledger.paidRenew,
        count: ledger.paidRenewPurchasedCount,
        cost: ledger.paidRenewConfirmedCost,
      })),
      [
        { paidRenew: false, count: 0, cost: 0 },
        { paidRenew: true, count: 1, cost: 60 },
      ],
    );
  });
});

