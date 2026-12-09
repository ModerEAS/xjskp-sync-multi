import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { createCustomerOrderScheduler } from "./customer-order-scheduler.mjs";

import {
  assignCycleEnv,
  customerNpcConfigForTest,
  makeSync,
  makeTrustedTimeAuthority,
  raw,
  withDefaultExperienceLazySync,
  writeCycleTestSettings,
  cycleTestSettingsPath,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：顾客订单到期事件与美术列表刷新。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle handles a customer-order due event at a later serial cycle boundary", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-customer-due-event-"));
  const oldEnv = { ...process.env };
  const startMs = Date.now();
  let nowMs = startMs;
  const settingsPath = writeCycleTestSettings(outDir);
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?customer-due-event-test=${Date.now()}`);
    const requestLog = [];
    const baseSync = makeSync({}, 0);
    baseSync.$timeAuthority = makeTrustedTimeAuthority(startMs);
    baseSync.$usrTot.cntMap = {
      107: { type: 107, tdyCnt: 0 },
    };
    baseSync.videoDouble = {
      videoCnt: 1,
      eTime: "2099-01-01T00:00:00.000Z",
    };
    baseSync.$usrTot.data.bag[300101] = 3;
    baseSync.orderCustomerTot = {
      orderCustomer: {
        nextGenTime: new Date(startMs).toISOString(),
        orderMap: {},
      },
    };
    const generatedOrderSync = {
      orderCustomerTot: {
        orderCustomer: {
          orderMap: {
            501: {
              artId: 300101,
              num: 3,
              cTime: "2026-06-16T00:00:00.000Z",
            },
          },
        },
      },
    };
    baseSync.$usrTot.cntMap = {
      107: { type: 107, tdyCnt: 0 },
    };
    const innerScheduler = createCustomerOrderScheduler({ nowFn: () => nowMs });
    let firstCustomerDecision = true;
    const customerOrderScheduler = {
      observeSync: innerScheduler.observeSync,
      evaluate(args) {
        const result = innerScheduler.evaluate(args);
        if (firstCustomerDecision) {
          firstCustomerDecision = false;
          nowMs = startMs + 2_000;
        }
        return result;
      },
      dueInMs: innerScheduler.dueInMs,
      beginGeneration: innerScheduler.beginGeneration,
      completeGeneration: innerScheduler.completeGeneration,
      failGeneration: innerScheduler.failGeneration,
      recordAction: innerScheduler.recordAction,
      snapshot: innerScheduler.snapshot,
    };
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args, atMs: nowMs });
        if (iface === "gs.usrLand.refresh") return raw(baseSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.orderCustomer.genOrder") return raw(generatedOrderSync);
        if (iface === "gs.orderCustomer.finishOrder") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(
      withDefaultExperienceLazySync(ws),
      "test-token",
      baseSync,
      1,
      {
        customerOrderScheduler,
        nowFn: () => nowMs,
        orderCustomerNpcConfig: customerNpcConfigForTest([4, 8], "fixture:customer-due-event-test"),
      },
    );

    const generationCalls = requestLog.filter((item) => item.iface === "gs.orderCustomer.genOrder");
    assert.equal(generationCalls.length, 1);
    assert.equal(generationCalls[0].atMs, startMs + 2_000);
    assert.equal(requestLog.some((item) => item.iface === "gs.orderCustomer.finishOrder"), true);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle keeps refreshed inactive flower art list when customer order generation returns partial flower art data", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-customer-art-activation-"));
  const oldEnv = { ...process.env };
  const settingsPath = writeCycleTestSettings(outDir);
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?customer-art-activation-test=${Date.now()}`);
    const requestLog = [];
    const baseSync = {
      ...makeSync({}, 0),
      $timeAuthority: makeTrustedTimeAuthority(),
      videoDouble: {
        videoCnt: 1,
        eTime: "2099-01-01T00:00:00.000Z",
      },
      $usrTot: {
        data: {
          bag: {
            300101: 1,
            23001: 1,
            23002: 1,
            23003: 1,
          },
        },
        cntMap: {
          107: { type: 107, tdyCnt: 0 },
        },
      },
      flowerArtTot: {
        flowerArt: {
          makeList: [300101],
        },
      },
    };
    const refreshedActivationSync = {
      flowerArtTot: {
        flowerArt: {
          makeList: [],
          uTime: "2026-06-16T00:00:00.000Z",
        },
      },
    };
    const generatedOrderSync = {
      flowerArtTot: {
        flowerArt: {
          uTime: "2026-06-16T00:00:01.000Z",
        },
      },
      orderCustomerTot: {
        orderCustomer: {
          orderMap: {
            501: {
              artId: 300101,
              num: 1,
              cTime: "2026-06-16T00:00:00.000Z",
            },
          },
        },
      },
    };
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(baseSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw(refreshedActivationSync);
        if (iface === "gs.orderCustomer.genOrder") return raw(generatedOrderSync);
        if (iface === "gs.orderCustomer.finishOrder") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };
    const teamOrderCapability = {
      ready: true,
      enabled: true,
      realValidated: true,
      teamOrderTriggerProtectionEnabled: false,
    };
    const teamOrderRuntime = {
      config: {
        durationSeconds: 50,
        maxOrderNum: 160,
        refreshPerSecond: 4,
        orders: new Map(),
      },
      bind() {},
      capability() {
        return teamOrderCapability;
      },
      async handle(currentSync) {
        return {
          syncValue: currentSync,
          handled: false,
          finalReason: "idle",
        };
      },
      takeFatalError() {
        return null;
      },
    };

    await runGardenCycle(
      withDefaultExperienceLazySync(ws),
      "test-token",
      baseSync,
      1,
      {
        teamOrderRuntime,
        orderCustomerNpcConfig: customerNpcConfigForTest([4, 8], "customer-art-activation-test"),
      },
    );

    assert.equal(requestLog.some((item) => item.iface === "gs.orderCustomer.finishOrder"), false);
    assert.equal(requestLog.some((item) => item.iface === "gs.flowerArt.makeFlowerArt"), false);
    assert.equal(requestLog.some((item) => item.iface === "gs.orderCustomer.rejectOrder"), true);

    const orderStatusJson = JSON.parse(fs.readFileSync(path.join(outDir, "order-status.json"), "utf8"));
    assert.equal(orderStatusJson.customer.config.artActivationKnown, true);
    assert.equal(orderStatusJson.customer.config.activeArtCount, 0);
    assert.equal(orderStatusJson.customer.orders[0].status, "temporary-out-of-stock");
    assert.match(orderStatusJson.customer.orders[0].actionText, /暂时没货/);
    assert.equal(orderStatusJson.residentBoard.teamOrderOfflineReady, true);
    assert.equal(orderStatusJson.residentBoard.teamOrderRealValidated, true);
    assert.equal(orderStatusJson.residentBoard.teamOrderTriggerProtectionEnabled, false);
    assert.equal(orderStatusJson.residentBoard.teamOrderReady, true);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle finishes customer order in the same event after authoritative make confirmation", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-customer-make-wait-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  Date.now = () => Date.parse("2026-06-16T02:00:00.000Z");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    CUSTOMER_ORDER_GEN_BEFORE_ACTION: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?customer-make-wait-cycle-test=${Date.now()}`);
    const bag = {
      7: 99,
      300101: 0,
      3061: 99,
    };
    for (let itemId = 23000; itemId < 24000; itemId++) {
      bag[itemId] = 99;
    }
    const sync = {
      $usrTot: {
        data: {
          bag,
        },
      },
      rchgTot: {
        cardMap: {},
      },
      flowerArtTot: {
        flowerArt: {
          makeList: [300101],
        },
      },
      videoDouble: {
        eTime: "2026-06-16T02:05:00.000Z",
      },
      orderCustomerTot: {
        orderCustomer: {
          orderMap: {
            8: { artId: 300101, num: 3, cTime: "2026-06-16T01:50:00.000Z" },
          },
        },
      },
      usrLandTot: {
        usrLand: {
          landMap: {},
        },
      },
    };
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(sync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.flowerArt.makeFlowerArt") {
          return raw({
            $usrTot: {
              itemAddChg: {
                itemMap: {
                  300101: 3,
                },
              },
            },
          });
        }
        if (iface === "gs.orderCustomer.finishOrder") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", sync, 1);

    assert.equal(requestLog.some((item) => item.iface === "gs.flowerArt.makeFlowerArt"), true);
    assert.equal(requestLog.some((item) => item.iface === "gs.orderCustomer.finishOrder"), true);
    assert.equal(result.$usrTot.data.bag[300101], 0);
    assert.equal(result.orderCustomerTot.orderCustomer.orderMap[8], undefined);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.runHistory.customerOrderSubmissions.at(-1).outcome, "completed");
    assert.equal(statusJson.runHistory.customerOrderSubmissions.at(-1).makeToFinishDelayMs, 0);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
