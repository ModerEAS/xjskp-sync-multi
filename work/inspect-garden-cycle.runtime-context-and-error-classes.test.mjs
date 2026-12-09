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
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：组队上下文、网关序号、会话/超时/业务错误分类。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("team-order runtime context uses the real flower names and client noble-card rule", async () => {
  const { buildTeamOrderRunnerContext } = await import(
    `./inspect-garden-dryrun.mjs?team-order-context-test=${Date.now()}`
  );
  assert.equal(typeof buildTeamOrderRunnerContext, "function");

  const context = buildTeamOrderRunnerContext({
    rchgTot: {
      cardMap: {
        1: { type: 1, isMain: true },
      },
    },
  }, {
    nobleExpAdd: 0.25,
  }, {
    trigger: "test",
  });

  assert.equal(context.flowerNames[23_001], "白百合");
  assert.equal(context.nobleExpAdd, 0.25);
  assert.equal(context.trigger, "test");
});

test("resolveGatewayServerIndex requires gateway lastGsIdx and never falls back to default server", async () => {
  const { resolveGatewayServerIndex } = await import(`./inspect-garden-dryrun.mjs?server-index-test=${Date.now()}`);

  assert.equal(resolveGatewayServerIndex({ acc: { lastGsIdx: 726 } }), 726);
  assert.throws(
    () => resolveGatewayServerIndex({ acc: {} }),
    /账号信息缺少区服/,
  );
});

test("waitWithOnlineHeartTick rethrows expired session status refresh errors", async () => {
  const oldEnv = { ...process.env };
  assignCycleEnv({
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
  });

  try {
    const { waitWithOnlineHeartTick } = await import(`./inspect-garden-dryrun.mjs?wait-session-expired-test=${Date.now()}`);
    let now = 1000;
    const ws = {
      async request(iface) {
        if (iface === "gs.usr.heartTick") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await assert.rejects(
      waitWithOnlineHeartTick(ws, "test-token", { marker: "sync" }, 16, {
        cycle: 8,
        nowFn: () => now,
        waitFn: async (ms) => {
          now += Math.max(1, Math.floor(ms));
        },
        statusRefreshIntervalMs: 5,
        statusRefresher: async () => {
          throw new Error('Land refresh failed: {"type":90000,"msg":"会话已过期，请重新登录"}');
        },
        statusWriter: () => {},
        customerOrderRefresher: async (wsArg, tokenArg, syncValue) => syncValue,
      }),
      /会话已过期/,
    );
  } finally {
    process.env = oldEnv;
  }
});

test("runGardenCycle rethrows websocket request timeouts instead of continuing on a stale connection", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-ws-timeout-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  Date.now = () => Date.parse("2026-06-17T02:00:00.000Z");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?cycle-ws-timeout-test=${Date.now()}`);
    const sync = makeSync({
      1001: {
        state: 2,
        flowerId: 23001,
        lvl: 2,
        nextTime: "2026-06-17T01:59:00.000Z",
      },
    }, 5);
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(sync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usrLand.harvest") throw new Error("WS request timeout gs.usrLand.harvest");
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await assert.rejects(
      () => runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", sync, 1),
      /WS request timeout gs\.usrLand\.harvest/,
    );
    assert.equal(requestLog.some((entry) => entry.iface === "gs.usrLand.plantBatch"), false);
    assert.equal(requestLog.some((entry) => entry.iface === "gs.usrLand.waterBatch"), false);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle isolates non-session action errors and continues later garden work", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-nonfatal-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-06-17T02:00:00.000Z");
  Date.now = () => nowMs;
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?nonfatal-cycle-test=${Date.now()}`);
    const nearMature = {
      state: 2,
      flowerId: 23001,
      lvl: 2,
      nextTime: new Date(nowMs + 30_000).toISOString(),
      harvestCnt: 0,
    };
    const seeded = {
      state: 1,
      flowerId: 23001,
      lvl: 2,
      nextTime: new Date(nowMs + 90_000).toISOString(),
      harvestCnt: 0,
    };
    const growing = { ...seeded, state: 2 };
    let currentSync = makeSync({ 1001: nearMature, 1017: {} }, 3);
    currentSync.$usrTot.data.bag[7] = 5;
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usrLand.speedUpFree") throw new Error("temporary speedUpFree backend error");
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.usrLand.plant") {
          currentSync = makeSync({ 1001: nearMature, 1017: seeded }, 3);
          currentSync.$usrTot.data.bag[7] = 5;
          return raw(currentSync);
        }
        if (iface === "gs.usrLand.water") {
          currentSync = makeSync({ 1001: nearMature, 1017: growing }, 3);
          currentSync.$usrTot.data.bag[7] = 5;
          return raw(currentSync);
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1);

    assert.equal(requestLog.some((item) => item.iface === "gs.usrLand.plant"), true);
    assert.equal(requestLog.some((item) => item.iface === "gs.usrLand.water"), true);
    assert.equal(result.usrLandTot.usrLand.landMap[1017].state, 2);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.plantedCount, 1);
    assert.equal(statusJson.summary.wateredCount, 1);
    assert.equal(statusJson.summary.cycleErrorCount >= 1, true);
    assert.match(statusJson.summary.cycleErrors[0].message, /speedUpFree/);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
