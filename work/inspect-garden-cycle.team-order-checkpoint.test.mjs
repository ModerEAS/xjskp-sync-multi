import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  assignCycleEnv,
  makeSync,
  raw,
  withDefaultExperienceLazySync,
  writeCycleTestSettings,
  cycleTestSettingsPath,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：组队订单检查点与恢复。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle resumes an active team order before normal order work", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-active-team-order-"));
  const oldEnv = { ...process.env };
  const settingsPath = writeCycleTestSettings(outDir);
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "1",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?active-team-order-cycle-test=${Date.now()}`);
    const requestLog = [];
    const startTime = Date.now();
    const baseSync = {
      ...makeSync({}, 20),
      orderTeamTot: {
        orderTeam: {
          status: 2,
          startTime,
          orderNum: 1,
          flowerId: 23001,
          remainingNum: 1,
        },
      },
    };
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(baseSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.orderTeam.submitOrder" || iface === "gs.orderTeam.recvRwd") {
          return raw({
            orderTeamTot: {
              orderTeam: {
                ...baseSync.orderTeamTot.orderTeam,
                status: 3,
              },
            },
          });
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", baseSync, 1);

    assert.equal(requestLog[0].iface, "gs.usrLand.refresh");
    assert.equal(requestLog[1].iface, "gs.usr.heartTick");
    assert.ok(requestLog.some((item) => item.iface === "gs.orderTeam.submitOrder"));
    assert.equal(requestLog.some((item) => item.args?.isCost === true), false);
    assert.equal(result.orderTeamTot.orderTeam.status, 3);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("team checkpoint forwards a missing order object so pending settlement can close", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-team-missing-terminal-"));
  const oldEnv = { ...process.env };
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "1",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(
      `./inspect-garden-dryrun.mjs?missing-team-order-terminal-test=${Date.now()}`
    );
    const baseSync = makeSync({}, 0);
    const checkpointTriggers = [];
    const teamOrderRuntime = {
      bind() {},
      capability() {
        return { ready: true, enabled: true };
      },
      config: {},
      runner: {
        async handle(syncValue, context) {
          checkpointTriggers.push(context.trigger);
          return {
            syncValue,
            handled: true,
            finalReason: "server-ended",
          };
        },
      },
      takeFatalError() {
        return null;
      },
    };
    const ws = {
      async request(iface) {
        if (iface === "gs.usrLand.refresh") return raw(baseSync);
        if (iface === "gs.usr.heartTick") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(
      withDefaultExperienceLazySync(ws),
      "test-token",
      baseSync,
      1,
      { teamOrderRuntime },
    );

    assert.deepEqual(checkpointTriggers, ["startup"]);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle immediately rolls over a paid renewal and polls pending settlement before continuing", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-team-settlement-poll-"));
  const oldEnv = { ...process.env };
  const settingsPath = writeCycleTestSettings(outDir);
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "1",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_SUBMIT_MAIN_TASKS: "0",
  });

  try {
    const { runGardenCycle } = await import(
      `./inspect-garden-dryrun.mjs?pending-team-settlement-poll=${Date.now()}`
    );
    const baseSync = makeSync({}, 0);
    const timeline = [];
    let handleCount = 0;
    let nowMs = 0;
    const teamOrderRuntime = {
      signal: null,
      bind() {},
      capability() {
        return { ready: true, enabled: true };
      },
      config: {},
      async handle(syncValue) {
        handleCount += 1;
        timeline.push(`team:${handleCount}`);
        return {
          syncValue,
          handled: true,
          finalReason:
            handleCount === 1
              ? "paid-renew-continued"
              : handleCount < 4
              ? "settlement-pending"
              : "server-ended",
        };
      },
      takeFatalError() {
        return null;
      },
    };
    const ws = {
      async request(iface) {
        timeline.push(iface);
        if (iface === "gs.usrLand.refresh") return raw(baseSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(
      withDefaultExperienceLazySync(ws),
      "test-token",
      baseSync,
      1,
      {
        teamOrderRuntime,
        teamOrderSettlementPollMs: 25,
        delayNowFn: () => nowMs,
        waitFn: async (milliseconds) => {
          timeline.push(`wait:${milliseconds}`);
          nowMs += milliseconds;
        },
      },
    );

    assert.equal(handleCount, 4);
    assert.deepEqual(timeline.slice(0, 8), [
      "gs.usrLand.refresh",
      "gs.usr.heartTick",
      "team:1",
      "team:2",
      "wait:25",
      "team:3",
      "wait:25",
      "team:4",
    ]);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle checkpoints after each satin and decorate response with the latest sync", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-special-team-checkpoints-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-07-24T02:00:00.000Z");
  Date.now = () => nowMs;
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_HANDLE_TEAM_ORDERS: "1",
    AUTO_SUBMIT_SPECIAL_ORDERS: "1",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_SUBMIT_MAIN_TASKS: "0",
  });

  try {
    const { runGardenCycle } = await import(
      `./inspect-garden-dryrun.mjs?special-team-checkpoints=${Date.now()}`
    );
    let checkpointCount = 0;
    let currentSync = {
      ...makeSync({}, 99),
      $usrTot: {
        ...makeSync({}, 99).$usrTot,
        cntMap: {},
      },
      orderTeamTot: { orderTeam: { status: 0 } },
      orderFlowerTot: {
        orderFlower: {
          orderSatin: {
            flowers: [[23001, 1]], finishCnt: 9, isVideo: 0,
            cTime: "2026-07-24T01:00:00.000Z", cdTime: "2026-07-24T01:00:00.000Z",
          },
          orderDecorate: {
            flowers: [[23001, 1]], finishCnt: 7, isVideo: 0,
            cTime: "2026-07-24T01:00:00.000Z", cdTime: "2026-07-24T01:00:00.000Z",
          },
        },
      },
    };
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.orderFlower.enter") return raw(currentSync);
        if (
          iface === "gs.orderFlower.finishSatinOrder"
          || iface === "gs.orderFlower.finishDecorateOrder"
        ) {
          currentSync = {
            ...currentSync,
            orderTeamTot: {
              orderTeam: {
                status: 2,
                startTime: nowMs,
                orderNum: 1,
                flowerId: 23001,
              },
            },
          };
          return raw({ orderTeamTot: currentSync.orderTeamTot });
        }
        if (iface === "gs.orderTeam.submitOrder") {
          checkpointCount += 1;
          currentSync = {
            ...currentSync,
            checkpointMarker: checkpointCount,
            orderTeamTot: { orderTeam: { status: 0 } },
          };
          return raw({
            checkpointMarker: checkpointCount,
            orderTeamTot: currentSync.orderTeamTot,
          });
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await runGardenCycle(
      withDefaultExperienceLazySync(ws),
      "test-token",
      currentSync,
      1,
    );
    const relevantIfaces = requestLog
      .map((entry) => entry.iface)
      .filter((iface) => [
        "gs.orderFlower.finishSatinOrder",
        "gs.orderFlower.finishDecorateOrder",
        "gs.orderTeam.submitOrder",
      ].includes(iface));

    assert.deepEqual(relevantIfaces, [
      "gs.orderFlower.finishSatinOrder",
      "gs.orderTeam.submitOrder",
      "gs.orderFlower.finishDecorateOrder",
      "gs.orderTeam.submitOrder",
    ]);
    assert.equal(checkpointCount, 2);
    assert.equal(result.checkpointMarker, 2);
    assert.equal(requestLog.some((entry) => entry.args?.isCost === true), false);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
