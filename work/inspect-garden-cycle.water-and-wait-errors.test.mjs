import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { ITEM_IDS } from "./garden-state.mjs";

import {
  assignCycleEnv,
  makeLandEntries,
  makeLandIds,
  makeSync,
  raw,
  withDefaultExperienceLazySync,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：水滴领取与等待循环错误。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle does not receive waterwheel bucket when water covers final partial group", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-waterwheel-final-partial-"));
  const oldEnv = { ...process.env };
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_HANDLE_WATERWHEEL: "1",
    WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES: "0", // 关掉 22:30–24:00 临期清桶窗口，与墙上时钟解耦（产品默认 90 分钟）
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  const makeCurrentSync = (landMap, waterDrops, waterwheel = { count: 2, advList: [] }) => {
    const sync = makeSync(landMap, 100);
    sync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = waterDrops;
    sync.waterwheel = waterwheel;
    return sync;
  };

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?waterwheel-final-partial-cycle-test=${Date.now()}`);
    const growing = { state: 2, flowerId: 23001, lvl: 2, nextTime: "2099-06-16T10:40:00.000Z", harvestCnt: 0 };
    const seeded = { state: 1, flowerId: 23001, lvl: 2, nextTime: "2099-06-16T10:40:00.000Z", harvestCnt: 0 };
    const finalPartialLandIds = makeLandIds(1017, 7);
    let landMap = Object.fromEntries([
      ...makeLandEntries(1001, 16, growing),
      ...finalPartialLandIds.map((landId) => [landId, {}]),
    ]);
    let waterDrops = finalPartialLandIds.length;
    const waterwheel = { count: 2, advList: [] };
    let currentSync = makeCurrentSync(landMap, waterDrops, waterwheel);
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.waterwheel.enter") return raw({ waterwheel });
        if (iface === "gs.waterwheel.recv") return raw({ waterwheel: { count: 3, advList: [] } });
        if (iface === "gs.usrLand.plant") {
          landMap[args.landId] = { ...seeded, flowerId: args.flowerId };
          currentSync = makeCurrentSync({ ...landMap }, waterDrops, waterwheel);
          return raw(currentSync);
        }
        if (iface === "gs.usrLand.water") {
          const flowerId = landMap[args.landId]?.flowerId;
          if (flowerId) landMap[args.landId] = { ...growing, flowerId };
          waterDrops = Math.max(0, waterDrops - 1);
          currentSync = makeCurrentSync({ ...landMap }, waterDrops, waterwheel);
          return raw(currentSync);
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1);

    assert.equal(requestLog.some((item) => item.iface === "gs.waterwheel.recv"), false);
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.waterwheelActionCount, 0);
    assert.equal(statusJson.summary.plantedCount, finalPartialLandIds.length);
    assert.equal(statusJson.summary.wateredCount, finalPartialLandIds.length);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle receives free water when planting needs a sixteen-water group", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-free-water-plant-need-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-06-16T12:00:00.000Z");
  Date.now = () => nowMs;
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_HANDLE_FREE_WATER: "1",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  const makeCurrentSync = (landMap, waterDrops, freeWater = { recvIdx: [], rTime: "2026-06-16T12:00:00.000Z" }) => {
    const sync = makeSync(landMap, 100);
    sync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = waterDrops;
    sync.freeWater = freeWater;
    return sync;
  };

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?free-water-plant-need-cycle-test=${Date.now()}`);
    const seeded = { state: 1, flowerId: 23001, lvl: 2, nextTime: "2026-06-16T10:40:00.000Z", harvestCnt: 0 };
    const growing = { ...seeded, state: 2 };
    let landMap = Object.fromEntries(Array.from({ length: 16 }, (_, index) => [1001 + index, {}]));
    let waterDrops = 15;
    let freeWater = { recvIdx: [], rTime: "2026-06-16T12:00:00.000Z" };
    let currentSync = makeCurrentSync(landMap, waterDrops, freeWater);
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.freeWater.recv") {
          waterDrops += 30;
          freeWater = { recvIdx: [args.idx], rTime: "2026-06-16T12:00:00.000Z" };
          currentSync = makeCurrentSync({ ...landMap }, waterDrops, freeWater);
          return raw({ $usrTot: { itemAddChg: { itemMap: { 7: 30 } } }, freeWater });
        }
        if (iface === "gs.usrLand.plant") {
          landMap[args.landId] = { ...seeded, flowerId: args.flowerId };
          currentSync = makeCurrentSync({ ...landMap }, waterDrops, freeWater);
          return raw(currentSync);
        }
        if (iface === "gs.usrLand.water") {
          const flowerId = landMap[args.landId]?.flowerId;
          if (flowerId) landMap[args.landId] = { ...growing, flowerId };
          waterDrops = Math.max(0, waterDrops - 1);
          currentSync = makeCurrentSync({ ...landMap }, waterDrops, freeWater);
          return raw(currentSync);
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1);

    assert.equal(requestLog.some((item) => item.iface === "gs.freeWater.recv"), true);
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.freeWaterActionCount, 1);
    assert.equal(statusJson.summary.freeWaterReceivedCount, 1);
    assert.equal(statusJson.summary.plantedCount, 16);
    assert.equal(statusJson.summary.wateredCount, 16);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("waitWithOnlineHeartTick records status refresh errors without aborting loop", async () => {
  const oldEnv = { ...process.env };
  assignCycleEnv({
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
  });

  try {
    const { waitWithOnlineHeartTick } = await import(`./inspect-garden-dryrun.mjs?wait-status-error-test=${Date.now()}`);
    let now = 1000;
    let statusRefreshCount = 0;
    const statusWrites = [];
    const ws = {
      async request(iface) {
        if (iface === "gs.usr.heartTick") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await waitWithOnlineHeartTick(ws, "test-token", { marker: "sync" }, 16, {
      cycle: 7,
      nowFn: () => now,
      waitFn: async (ms) => {
        now += Math.max(1, Math.floor(ms));
      },
      statusRefreshIntervalMs: 5,
      statusRefresher: async () => {
        statusRefreshCount++;
        throw new Error("temporary status snapshot error");
      },
      statusWriter: (syncValue, context) => {
        statusWrites.push({ syncValue, context });
      },
      customerOrderRefresher: async (wsArg, tokenArg, syncValue) => syncValue,
    });

    assert.deepEqual(result, { marker: "sync" });
    assert.ok(statusRefreshCount >= 1);
    assert.ok(statusWrites.some((item) => item.context.step === "loopStatusRefreshError"));
    assert.match(
      statusWrites.find((item) => item.context.step === "loopStatusRefreshError").context.summary.loopError,
      /temporary status snapshot error/,
    );
  } finally {
    process.env = oldEnv;
  }
});

test("waitWithOnlineHeartTick rethrows websocket status refresh timeouts for reconnect", async () => {
  const oldEnv = { ...process.env };
  assignCycleEnv({
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
  });

  try {
    const { waitWithOnlineHeartTick } = await import(`./inspect-garden-dryrun.mjs?wait-ws-timeout-test=${Date.now()}`);
    let now = 1000;
    let statusRefreshCount = 0;
    const statusWrites = [];
    const ws = {
      async request(iface) {
        if (iface === "gs.usr.heartTick") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await assert.rejects(
      () => waitWithOnlineHeartTick(ws, "test-token", { marker: "sync" }, 16, {
        cycle: 7,
        nowFn: () => now,
        waitFn: async (ms) => {
          now += Math.max(1, Math.floor(ms));
        },
        statusRefreshIntervalMs: 5,
        statusRefresher: async () => {
          statusRefreshCount++;
          throw new Error("WS request timeout gs.usrLand.speedUpFree");
        },
        statusWriter: (syncValue, context) => {
          statusWrites.push({ syncValue, context });
        },
        customerOrderRefresher: async (wsArg, tokenArg, syncValue) => syncValue,
      }),
      /WS request timeout gs\.usrLand\.speedUpFree/,
    );
    assert.equal(statusRefreshCount, 1);
    assert.deepEqual(statusWrites, []);
  } finally {
    process.env = oldEnv;
  }
});
