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

test("paid renewal accepts either a remaining-count decrease or the configured yuanbao debit as confirmation", async () => {
  const cases = [
    {
      name: "remaining-count",
      remainingNumAfter: 0,
      balanceAfter: 120,
      evidence: ["remaining-num-decreased"],
    },
    {
      name: "yuanbao-debit",
      remainingNumAfter: 1,
      balanceAfter: 60,
      evidence: ["yuanbao-cost-debited"],
    },
  ];

  for (const scenario of cases) {
    const archiveFixture = createRecordingOneShotArchive();
    let paidRequestSent = false;
    let submitCount = 0;
    const { runner, archive } = createFixtureRunner({
      archiveFixture,
      request: async (iface, args) => {
        if (iface === TEAM_ORDER_IFACES.submitOrder) {
          submitCount += 1;
          return response(activeOrder({
            status: 3,
            startTime: submitCount === 1 ? 10_000 : 20_000,
            orderNum: 2,
            remainingNum: paidRequestSent ? scenario.remainingNumAfter : 1,
            bag: { 23_001: 0 },
            dmd: paidRequestSent ? scenario.balanceAfter : 120,
          }));
        }
        if (iface === TEAM_ORDER_IFACES.recvRwd) {
          return response(syncWithTeam(
            {
              status: 0,
              remainingNum: paidRequestSent ? scenario.remainingNumAfter : 1,
            },
            {},
            { dmd: paidRequestSent ? scenario.balanceAfter : 120 },
          ));
        }
        assert.equal(iface, TEAM_ORDER_IFACES.takeOrder);
        assert.deepEqual(args, { isAgree: true, isCost: true });
        paidRequestSent = true;
        return response(activeOrder({
          status: 2,
          startTime: 20_000,
          orderNum: 1,
          remainingNum: scenario.remainingNumAfter,
          bag: { 23_001: 15 },
          dmd: scenario.balanceAfter,
        }));
      },
    });

    const context = {
      trigger: `paid-renew-evidence-${scenario.name}`,
      config: fixtureRunnerConfig(),
      getPaidRenewProtectionEnabled: () => false,
      experienceGuard: { blocked: false },
    };
    const ordinary = await runner.handle(activeOrder({
      remainingNum: 1,
      bag: { 23_001: 15 },
      dmd: 120,
    }), context);
    const result = await runner.handle(ordinary.syncValue, context);

    assert.equal(ordinary.finalReason, "paid-renew-continued", scenario.name);
    assert.equal(result.finalReason, "server-ended", scenario.name);
    assert.equal(result.paidRenewPurchasedCount, 1, scenario.name);
    const paidEvent = archive.commit[1].events.find(
      (event) => event.action === "paid-renew" && event.status === "success",
    );
    assert.deepEqual(
      paidEvent.confirmationEvidence,
      scenario.evidence,
      scenario.name,
    );
  }
});

test("paid renewal never counts an active status without count or yuanbao evidence", async () => {
  const archiveFixture = createRecordingOneShotArchive();
  const requests = [];
  let submitCount = 0;
  let refreshCount = 0;
  const unprovenActive = activeOrder({
    status: 2,
    startTime: 20_000,
    orderNum: 1,
    remainingNum: 1,
    bag: { 23_001: 15 },
    dmd: 120,
  });
  const { runner, archive } = createFixtureRunner({
    archiveFixture,
    request: async (iface, args) => {
      requests.push({ iface, args });
      if (iface === TEAM_ORDER_IFACES.submitOrder) {
        submitCount += 1;
        return response(activeOrder({
          status: 3,
          startTime: submitCount === 1 ? 10_000 : 20_000,
          orderNum: 2,
          remainingNum: 1,
          bag: { 23_001: 0 },
          dmd: 120,
        }));
      }
      if (iface === TEAM_ORDER_IFACES.recvRwd) {
        return response(syncWithTeam(
          { status: 0, remainingNum: 1 },
          {},
          { dmd: 120 },
        ));
      }
      assert.equal(iface, TEAM_ORDER_IFACES.takeOrder);
      assert.deepEqual(args, { isAgree: true, isCost: true });
      return response(unprovenActive);
    },
    refreshTruth: async () => {
      refreshCount += 1;
      return unprovenActive;
    },
  });

  const result = await runner.handle(activeOrder({
    remainingNum: 1,
    bag: { 23_001: 15 },
    dmd: 120,
  }), {
    trigger: "paid-renew-unproven-active",
    config: fixtureRunnerConfig(),
    getPaidRenewProtectionEnabled: () => false,
    experienceGuard: { blocked: false },
  });

  const resumed = await runner.handle(result.syncValue, {
    trigger: "paid-renew-unproven-active-resumed",
    config: fixtureRunnerConfig(),
    getPaidRenewProtectionEnabled: () => false,
    experienceGuard: { blocked: false },
  });

  assert.equal(refreshCount, 1);
  assert.equal(
    requests.filter(({ args }) => (
      args?.isAgree === true && args?.isCost === true
    )).length,
    1,
  );
  assert.equal(result.finalReason, "paid-renew-result-unknown");
  assert.equal(result.paidRenewPurchasedCount, 0);
  assert.equal(result.paidRenewConfirmedCost, 0);
  assert.equal(resumed.paidRenewPurchasedCount, 0);
  const unknownEvent = archive.commit[0].events.find(
    (event) => event.reason === "paid-renew-result-unknown",
  );
  assert.deepEqual({
    balanceBefore: unknownEvent.balanceBefore,
    balanceAfter: unknownEvent.balanceAfter,
    remainingNumBefore: unknownEvent.remainingNumBefore,
    remainingNumAfter: unknownEvent.remainingNumAfter,
    confirmationEvidence: unknownEvent.confirmationEvidence,
    serverConfirmed: unknownEvent.serverConfirmed,
  }, {
    balanceBefore: 120,
    balanceAfter: 120,
    remainingNumBefore: 1,
    remainingNumAfter: 1,
    confirmationEvidence: [],
    serverConfirmed: false,
  });
});

test("paid renewal fails closed before payment for protection, balance, config, and experience guards", async () => {
  const cases = [
    {
      name: "protection",
      protectionEnabled: true,
      dmd: 120,
      config: fixtureRunnerConfig(),
      experienceGuard: { blocked: false },
      reason: "paid-renew-protection-enabled",
    },
    {
      name: "balance",
      protectionEnabled: false,
      dmd: 59,
      config: fixtureRunnerConfig(),
      experienceGuard: { blocked: false },
      reason: "insufficient-yuanbao",
    },
    {
      name: "config",
      protectionEnabled: false,
      dmd: 120,
      config: { ...fixtureRunnerConfig(), paidRenewCost: [2, 60] },
      experienceGuard: { blocked: false },
      reason: "invalid-paid-renew-config",
    },
    {
      name: "experience",
      protectionEnabled: false,
      dmd: 120,
      config: fixtureRunnerConfig(),
      experienceGuard: { blocked: true },
      reason: "experience-guard",
    },
  ];

  for (const scenario of cases) {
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
            remainingNum: 1,
            bag: { 23_001: 0 },
            dmd: scenario.dmd,
          }));
        }
        if (iface === TEAM_ORDER_IFACES.recvRwd) {
          return response(syncWithTeam(
            { status: 0, remainingNum: 1 },
            {},
            { dmd: scenario.dmd },
          ));
        }
        assert.equal(iface, TEAM_ORDER_IFACES.takeOrder);
        assert.deepEqual(args, { isAgree: false, isCost: true });
        return response(syncWithTeam(
          { status: 0, remainingNum: 1 },
          {},
          { dmd: scenario.dmd },
        ));
      },
    });

    const result = await runner.handle(activeOrder({
      remainingNum: 1,
      bag: { 23_001: 15 },
      dmd: scenario.dmd,
    }), {
      trigger: `paid-renew-${scenario.name}`,
      config: scenario.config,
      getPaidRenewProtectionEnabled: () => scenario.protectionEnabled,
      experienceGuard: scenario.experienceGuard,
    });

    const declineRequests = requests.filter(({ args }) => (
      args?.isAgree === false && args?.isCost === true
    ));
    const purchaseRequests = requests.filter(({ args }) => (
      args?.isAgree === true && args?.isCost === true
    ));
    assert.equal(declineRequests.length, 1, scenario.name);
    assert.equal(purchaseRequests.length, 0, scenario.name);
    assert.equal(result.paidRenewPurchasedCount, 0, scenario.name);
    assert.equal(
      archive.commit[0].events.some((event) => event.reason === scenario.reason),
      true,
      scenario.name,
    );
  }
});

test("an official paid renewal decline is never retried after a transport failure", async () => {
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
          remainingNum: 1,
          bag: { 23_001: 0 },
          dmd: 120,
        }));
      }
      if (iface === TEAM_ORDER_IFACES.recvRwd) {
        return response(syncWithTeam(
          { status: 0, remainingNum: 1 },
          {},
          { dmd: 120 },
        ));
      }
      assert.equal(iface, TEAM_ORDER_IFACES.takeOrder);
      assert.deepEqual(args, { isAgree: false, isCost: true });
      throw new Error("decline transport lost");
    },
  });

  const result = await runner.handle(activeOrder({
    remainingNum: 1,
    bag: { 23_001: 15 },
    dmd: 120,
  }), {
    trigger: "paid-renew-decline-error",
    config: fixtureRunnerConfig(),
    getPaidRenewProtectionEnabled: () => true,
  });

  assert.equal(
    requests.filter(({ args }) => (
      args?.isAgree === false && args?.isCost === true
    )).length,
    1,
  );
  assert.equal(
    requests.some(({ args }) => (
      args?.isAgree === true && args?.isCost === true
    )),
    false,
  );
  assert.equal(result.finalReason, "server-ended");
  assert.equal(result.paidRenewPurchasedCount, 0);
  const skipEvent = archive.commit[0].events.find(
    (event) => event.action === "paid-renew-skipped",
  );
  assert.equal(skipEvent.serverConfirmed, false);
  assert.match(skipEvent.error.message, /decline transport lost/);
});

test("an official paid renewal decline preserves structured server rejection details", async () => {
  const archiveFixture = createRecordingOneShotArchive();
  const { runner, archive } = createFixtureRunner({
    archiveFixture,
    request: async (iface) => {
      if (iface === TEAM_ORDER_IFACES.submitOrder) {
        return response(activeOrder({ status: 3, orderNum: 2, remainingNum: 1 }));
      }
      if (iface === TEAM_ORDER_IFACES.recvRwd) {
        return response(syncWithTeam({ status: 0, remainingNum: 1 }));
      }
      return {
        value: null,
        dsName: "G.ISyncData",
        errMsg: { code: 301, param: { iid: 23_567 } },
      };
    },
  });

  await runner.handle(activeOrder({ remainingNum: 1 }), {
    trigger: "paid-renew-decline-structured-error",
    config: fixtureRunnerConfig(),
    getPaidRenewProtectionEnabled: () => true,
  });

  const skipEvent = archive.commit[0].events.find(
    (event) => event.action === "paid-renew-skipped",
  );
  assert.deepEqual(skipEvent.error, {
    code: 301,
    param: { iid: 23_567 },
    schema: "G.ISyncData",
  });
  assert.equal(JSON.stringify(skipEvent).includes("[object Object]"), false);
});

test("paid renewal rejection and unknown result each send at most one paid request", async () => {
  for (const mode of ["rejected", "unknown"]) {
    const archiveFixture = createRecordingOneShotArchive();
    const requests = [];
    let refreshCount = 0;
    const terminal = syncWithTeam(
      { status: 0, remainingNum: 1 },
      { 1: 120 },
    );
    const { runner, archive } = createFixtureRunner({
      archiveFixture,
      request: async (iface, args) => {
        requests.push({ iface, args });
        if (iface === TEAM_ORDER_IFACES.submitOrder) {
          return response(activeOrder({
            status: 3,
            orderNum: 2,
            remainingNum: 1,
            bag: { 1: 120, 23_001: 0 },
          }));
        }
        if (iface === TEAM_ORDER_IFACES.recvRwd) return response(terminal);
        if (mode === "rejected") {
          return { value: null, dsName: "NOT_ALLOWED", errMsg: "rejected" };
        }
        throw new Error("paid request transport lost");
      },
      refreshTruth: async () => {
        refreshCount += 1;
        return terminal;
      },
    });

    const result = await runner.handle(activeOrder({
      remainingNum: 1,
      bag: { 1: 120, 23_001: 15 },
    }), {
      trigger: `paid-renew-${mode}`,
      config: fixtureRunnerConfig(),
      getPaidRenewProtectionEnabled: () => false,
      experienceGuard: { blocked: false },
    });

    assert.equal(
      requests.filter(({ args }) => args?.isCost === true).length,
      1,
      mode,
    );
    assert.equal(result.paidRenewPurchasedCount, 0, mode);
    assert.equal(refreshCount, mode === "unknown" ? 1 : 0, mode);
    assert.equal(
      archive.commit[0].events.some((event) => (
        event.action === "paid-renew"
        && event.reason === (
          mode === "rejected"
            ? "paid-renew-server-rejected"
            : "paid-renew-result-unknown"
        )
      )),
      true,
      mode,
    );
  }
});

test("paid renewal and settlement preserve structured server rejection details", async () => {
  for (const mode of ["paid-renew", "settlement"]) {
    const archiveFixture = mode === "paid-renew"
      ? createRecordingOneShotArchive()
      : createRecordingArchive();
    const { runner, archive } = createFixtureRunner({
      archiveFixture,
      request: async (iface) => {
        if (mode === "settlement" && iface === TEAM_ORDER_IFACES.recvRwd) {
          return {
            value: null,
            dsName: "G.ISyncData",
            errMsg: { code: 301, param: { iid: 23_567 } },
          };
        }
        if (iface === TEAM_ORDER_IFACES.submitOrder) {
          return response(activeOrder({ status: 3, orderNum: 2, remainingNum: 1 }));
        }
        if (iface === TEAM_ORDER_IFACES.recvRwd) {
          return response(syncWithTeam({ status: 0, remainingNum: 1 }, { 1: 120 }));
        }
        return {
          value: null,
          dsName: "G.ISyncData",
          errMsg: { code: 301, param: { iid: 23_567 } },
        };
      },
    });

    await runner.handle(
      mode === "settlement"
        ? syncWithTeam({ status: 3, startTime: 10, expireTime: 60 })
        : activeOrder({ remainingNum: 1, bag: { 1: 120, 23_001: 15 } }),
      {
        trigger: `${mode}-structured-error`,
        config: fixtureRunnerConfig(),
        getPaidRenewProtectionEnabled: () => false,
        experienceGuard: { blocked: false },
      },
    );

    const events = [
      ...archive.append,
      ...(archive.commit || []).flatMap((entry) => entry.events || []),
    ];
    const rejected = events.find(
      (event) => event.status === "server-rejected",
    );
    assert.deepEqual(rejected.error, {
      code: 301,
      param: { iid: 23_567 },
      schema: "G.ISyncData",
    }, mode);
    assert.equal(JSON.stringify(rejected).includes("[object Object]"), false, mode);
  }
});

test("a stop observed after reward settlement prevents the paid renewal request", async () => {
  const archiveFixture = createRecordingOneShotArchive();
  const requests = [];
  let stopped = false;
  const { runner, archive } = createFixtureRunner({
    archiveFixture,
    shouldStop: async () => (stopped ? { reason: "user-stop" } : null),
    request: async (iface, args) => {
      requests.push({ iface, args });
      if (iface === TEAM_ORDER_IFACES.submitOrder) {
        return response(activeOrder({
          status: 3,
          orderNum: 2,
          remainingNum: 1,
          bag: { 1: 120, 23_001: 0 },
        }));
      }
      assert.equal(iface, TEAM_ORDER_IFACES.recvRwd);
      stopped = true;
      return response(syncWithTeam(
        { status: 0, remainingNum: 1 },
        { 1: 120 },
      ));
    },
  });

  const result = await runner.handle(activeOrder({
    remainingNum: 1,
    bag: { 1: 120, 23_001: 15 },
  }), {
    trigger: "paid-renew-stop",
    config: fixtureRunnerConfig(),
    getPaidRenewProtectionEnabled: () => false,
    experienceGuard: { blocked: false },
  });

  assert.equal(requests.some(({ args }) => args?.isCost === true), false);
  assert.equal(result.finalReason, "user-stop");
  assert.equal(result.paidRenewPurchasedCount, 0);
  assert.equal(
    archive.commit[0].events.some((event) => (
      event.action === "stop" && event.reason === "user-stop"
    )),
    true,
  );
});

test("blank and invalid stable server times never create an archive identity", async () => {
  const invalidTimes = [
    null,
    undefined,
    "",
    "   ",
    Number.NaN,
    new Date(Number.NaN),
    "not-a-server-time",
  ];
  for (const invalidTime of invalidTimes) {
    const fixture = createFixtureRunner();
    await fixture.runner.handle(syncWithTeam({
      status: 99,
      startTime: invalidTime,
      activeTime: invalidTime,
      cTime: invalidTime,
    }), {
      trigger: "startup",
      config: fixtureRunnerConfig(),
    });
    assert.deepEqual(
      fixture.archiveIdentities,
      [],
      `unexpected archive identity for ${String(invalidTime)}`,
    );
  }
});

test("zero, Date, ISO, second, and millisecond server times remain valid archive identity values", async () => {
  const validTimePairs = [
    [0, 0],
    [new Date("2026-07-24T00:00:00.000Z"), new Date("2026-07-24T00:00:01.000Z")],
    ["2026-07-24T00:00:00.000Z", "2026-07-24T00:00:01.000Z"],
    [1_721_779_200, 1_721_779_201],
    [1_721_779_200_000, 1_721_779_201_000],
  ];
  for (const [startTime, activeTime] of validTimePairs) {
    const fixture = createFixtureRunner();
    await fixture.runner.handle(syncWithTeam({
      status: 99,
      startTime,
      activeTime,
    }), {
      trigger: "startup",
      config: fixtureRunnerConfig(),
    });
    assert.equal(fixture.archiveIdentities.length, 1);
    assert.equal(fixture.archiveIdentities[0].startTime, startTime);
    assert.equal(fixture.archiveIdentities[0].activeTime, activeTime);
  }
});

