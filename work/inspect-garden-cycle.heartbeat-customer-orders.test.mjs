import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  assignCycleEnv,
  customerNpcConfigForTest,
  makeSync,
  makeTrustedTimeAuthority,
  raw,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：心跳中的顾客订单处理。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("waitWithOnlineHeartTick generates customer orders during wait when next generation time expires", async () => {
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const oldLog = console.log;
  const logLines = [];
  assignCycleEnv({
    ONLINE_HEART_TICK_INTERVAL_SECONDS: "60",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "1",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_HANDLE_FML_LAND: "0",
  });
  console.log = (line = "") => {
    logLines.push(String(line));
  };

  try {
    const { waitWithOnlineHeartTick } = await import(`./inspect-garden-dryrun.mjs?customer-wait-gen-test=${Date.now()}`);
    const startMs = Date.parse("2026-06-17T07:00:00.000Z");
    let nowMs = startMs;
    Date.now = () => nowMs;
    const requestLog = [];
    const statusWrites = [];
    const baseSync = makeSync({}, 0);
    const sync = {
      ...baseSync,
      $usrTot: {
        ...baseSync.$usrTot,
        cntMap: {
          107: { type: 107, tdyCnt: 0 },
        },
      },
      $timeAuthority: {
        version: 1,
        lastAcceptedSample: {
          serverMs: startMs,
          correctedServerMs: startMs,
          requestStartedAtMs: startMs,
          responseAtMs: startMs,
          rttMs: 0,
          serverOffsetMs: 0,
          acceptedAtMs: startMs,
        },
        sampleMaxAgeMs: 120_000,
      },
      orderCustomerTot: {
        orderCustomer: {
          nextGenTime: new Date(startMs + 3_000).toISOString(),
          orderMap: {},
        },
      },
    };
    const generatedOrderSync = {
      orderCustomerTot: {
        orderCustomer: {
          nextGenTime: new Date(startMs + 5 * 60_000).toISOString(),
          orderMap: {
            1: {
              artId: 300001,
              num: 1,
              cTime: "2026-06-17T07:00:05.000Z",
            },
          },
        },
      },
    };
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args, atMs: nowMs });
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.orderCustomer.genOrder") return raw(generatedOrderSync);
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await waitWithOnlineHeartTick(ws, "test-token", sync, 16_000, {
      cycle: 8,
      nowFn: () => nowMs,
      waitFn: async (ms) => {
        nowMs += ms;
      },
      statusRefreshIntervalMs: 5_000,
      statusRefresher: async (_ws, _gsToken, syncValue) => syncValue,
      orderCustomerNpcConfig: customerNpcConfigForTest([1, 4, 8], "fixture:customer-wait-test"),
      flowerArtConfig: { sourcePath: "customer-wait-test", customerMax: 3 },
      statusWriter: (syncValue, context) => {
        statusWrites.push({
          atMs: nowMs,
          step: context.step,
          orderCount: Object.keys(syncValue.orderCustomerTot?.orderCustomer?.orderMap || {}).length,
        });
      },
    });

    assert.deepEqual(
      requestLog
        .filter((item) => item.iface !== "gs.usr.lazySync")
        .map((item) => [item.iface, item.atMs - startMs]),
      [
        ["gs.usr.heartTick", 0],
        ["gs.orderCustomer.genOrder", 4001],
      ],
    );
    assert.deepEqual(requestLog.find((item) => item.iface === "gs.orderCustomer.genOrder").args, { guestNpcIdList: [] });
    assert.deepEqual(statusWrites.map((item) => item.orderCount), [1, 1, 1, 1]);
    assert.equal(Object.keys(result.orderCustomerTot.orderCustomer.orderMap).length, 1);

    const customerLogs = logLines
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter((entry) => entry?.step === "customerOrderGenDuringWait");
    assert.equal(customerLogs.length, 1);
  } finally {
    console.log = oldLog;
    Date.now = oldNow;
    process.env = oldEnv;
  }
});

test("waitWithOnlineHeartTick returns immediately after generated customer orders are processed", async () => {
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const oldLog = console.log;
  const logLines = [];
  assignCycleEnv({
    ONLINE_HEART_TICK_INTERVAL_SECONDS: "60",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "1",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_HANDLE_FML_LAND: "0",
  });
  console.log = (line = "") => {
    logLines.push(String(line));
  };

  try {
    const { waitWithOnlineHeartTick } = await import(`./inspect-garden-dryrun.mjs?customer-wait-gen-early-return-test=${Date.now()}`);
    const startMs = Date.parse("2026-06-17T07:00:00.000Z");
    let nowMs = startMs;
    Date.now = () => nowMs;
    const requestLog = [];
    const statusWrites = [];
    const processorCalls = [];
    const baseSync = makeSync({}, 0);
    const sync = {
      ...baseSync,
      $usrTot: {
        ...baseSync.$usrTot,
        cntMap: {
          107: { type: 107, tdyCnt: 0 },
        },
      },
      $timeAuthority: makeTrustedTimeAuthority(startMs),
      orderCustomerTot: {
        orderCustomer: {
          nextGenTime: new Date(startMs + 3_000).toISOString(),
          orderMap: {},
        },
      },
    };
    const generatedOrderSync = {
      orderCustomerTot: {
        orderCustomer: {
          nextGenTime: new Date(startMs + 5 * 60_000).toISOString(),
          orderMap: {
            1: {
              artId: 300001,
              num: 1,
              cTime: "2026-06-17T07:00:05.000Z",
            },
          },
        },
      },
    };
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args, atMs: nowMs });
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.orderCustomer.genOrder") return raw(generatedOrderSync);
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await waitWithOnlineHeartTick(ws, "test-token", sync, 16_000, {
      cycle: 9,
      nowFn: () => nowMs,
      waitFn: async (ms) => {
        nowMs += ms;
      },
      statusRefreshIntervalMs: 5_000,
      statusRefresher: async (_ws, _gsToken, syncValue) => syncValue,
      orderCustomerNpcConfig: customerNpcConfigForTest([1, 4, 8], "fixture:customer-wait-test"),
      flowerArtConfig: { sourcePath: "customer-wait-test", customerMax: 3 },
      growthHandler: async (_ws, _gsToken, syncValue) => ({ syncValue }),
      statusWriter: (syncValue, context) => {
        statusWrites.push({
          atMs: nowMs,
          step: context.step,
          orderCount: Object.keys(syncValue.orderCustomerTot?.orderCustomer?.orderMap || {}).length,
        });
      },
      customerOrderProcessor: async (_ws, _gsToken, syncValue) => {
        processorCalls.push(nowMs);
        return {
          syncValue: {
            ...syncValue,
            customerOrderProcessedAtMs: nowMs,
          },
          actionCount: 1,
        };
      },
    });

    assert.equal(nowMs - startMs, 4_001);
    assert.deepEqual(processorCalls, [startMs + 4_001]);
    assert.equal(result.customerOrderProcessedAtMs, startMs + 4_001);
    assert.deepEqual(statusWrites, []);
    assert.deepEqual(
      requestLog.map((item) => [item.iface, item.atMs - startMs]),
      [
        ["gs.usr.heartTick", 0],
        ["gs.orderCustomer.genOrder", 4_001],
      ],
    );
    assert.equal(logLines.some((line) => line.includes('"step":"customerOrderGenerationToAction"')), true);
  } finally {
    console.log = oldLog;
    Date.now = oldNow;
    process.env = oldEnv;
  }
});
