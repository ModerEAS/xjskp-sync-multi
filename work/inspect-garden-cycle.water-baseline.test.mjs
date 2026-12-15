import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { ITEM_IDS } from "./garden-state.mjs";

import {
  assignCycleEnv,
  makeLandEntries,
  makeSync,
  raw,
  withDefaultExperienceLazySync,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：服务器水量基线与客户端还原。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle performs a land refresh before blocking when restored water could cover a plant group", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-preplant-authority-refresh-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-07-07T06:30:00.000Z");
  Date.now = () => nowMs;
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_HANDLE_WATERWHEEL: "1",
    WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES: "0", // 关掉 22:30–24:00 临期清桶窗口，与墙上时钟解耦（产品默认 90 分钟）
    AUTO_HANDLE_FREE_WATER: "0",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?preplant-authority-refresh-cycle-test=${Date.now()}`);
    const seeded = { state: 1, flowerId: 23001, lvl: 2, nextTime: "2099-06-16T10:40:00.000Z", harvestCnt: 0 };
    const growing = { ...seeded, state: 2 };
    let landMap = Object.fromEntries(makeLandEntries(1001, 16, {}));
    let waterDrops = 14;
    const restoreStartMs = nowMs - 4 * 120 * 1000;
    const waterwheel = { count: 50, advList: [] };
    const makeCurrentSync = () => {
      const sync = makeSync({ ...landMap }, 100);
      sync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = waterDrops;
      sync.$usrTot.data.itemExtMap = {
        [ITEM_IDS.WATER_DROP]: {
          lems: new Date(restoreStartMs).toISOString(),
          resetNum: 65,
          restoreNum: 1,
          cd: 120 * 1000,
        },
      };
      sync.waterwheel = waterwheel;
      sync.__xjskpWaterDropAuthority = {
        trust: "unknown",
        serverWaterDropReason: "missing-post-refill-server-water-drop-snapshot",
      };
      return sync;
    };
    const makeLandOnlyPatch = () => ({
      usrLandTot: {
        usrLand: {
          landMap: { ...landMap },
        },
      },
      waterwheel,
    });
    let currentSync = makeCurrentSync();
    let landRefreshCount = 0;
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") {
          landRefreshCount += 1;
          return raw(landRefreshCount === 1 ? makeLandOnlyPatch() : currentSync);
        }
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.waterwheel.enter") return raw({ waterwheel });
        if (iface === "gs.waterwheel.recv") throw new Error("waterwheel should not be received when refreshed water is enough");
        if (iface === "gs.usrLand.plant") {
          landMap[args.landId] = { ...seeded, flowerId: args.flowerId };
          currentSync = makeCurrentSync();
          return raw(currentSync);
        }
        if (iface === "gs.usrLand.water") {
          const flowerId = landMap[args.landId]?.flowerId;
          if (flowerId) landMap[args.landId] = { ...growing, flowerId };
          waterDrops = Math.max(0, waterDrops - 1);
          currentSync = makeCurrentSync();
          return raw(currentSync);
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws, { allowUnknownWater: true }), "test-token", currentSync, 1);

    assert.equal(requestLog.some((item) => item.iface === "gs.waterwheel.recv"), false);
    assert.ok(landRefreshCount >= 2, "expected an extra read-only land refresh before blocking planting");
    assert.equal(requestLog.filter((item) => item.iface === "gs.usrLand.plant").length, 16);
    assert.equal(requestLog.filter((item) => item.iface === "gs.usrLand.water").length, 16);
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.waterDecision.waterDropTrust, "authoritative");
    assert.equal(statusJson.waterDecision.reason, "plant-water-enough");
    assert.match(statusJson.waterDecision.serverWaterDropSourcePath, /itemExtMap\[7\]/);
    assert.equal(statusJson.summary.plantedCount, 16);
    assert.equal(statusJson.summary.wateredCount, 16);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle plants from a preserved server water baseline with client restore", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-client-water-restore-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-07-07T15:40:00.000Z");
  Date.now = () => nowMs;
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_HANDLE_WATERWHEEL: "1",
    WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES: "0", // 关掉 22:30–24:00 临期清桶窗口，与墙上时钟解耦（产品默认 90 分钟）
    AUTO_HANDLE_FREE_WATER: "0",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?client-water-restore-cycle-test=${Date.now()}`);
    const seeded = { state: 1, flowerId: 23001, lvl: 2, nextTime: "2099-06-16T10:40:00.000Z", harvestCnt: 0 };
    const growing = { ...seeded, state: 2 };
    let landMap = Object.fromEntries([
      ...makeLandEntries(1001, 16, growing),
      ...makeLandEntries(1017, 48, {}),
    ]);
    let waterDrops = 38;
    const restoreStartMs = nowMs - 27 * 120 * 1000;
    const makeCurrentSync = () => {
      const sync = makeSync({ ...landMap }, 100);
      sync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = waterDrops;
      sync.$usrTot.data.itemExtMap = {
        [ITEM_IDS.WATER_DROP]: {
          lems: new Date(restoreStartMs).toISOString(),
          resetNum: 65,
          restoreNum: 1,
          cd: 120 * 1000,
        },
      };
      sync.waterwheel = { count: 50, advList: [] };
      return sync;
    };
    let currentSync = makeCurrentSync();
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw({ usrLandTot: { usrLand: { landMap: { ...landMap } } } });
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.waterwheel.enter") return raw({ waterwheel: currentSync.waterwheel });
        if (iface === "gs.waterwheel.recv") throw new Error("waterwheel should not be received when client-computed water is enough");
        if (iface === "gs.usrLand.plant") {
          landMap[args.landId] = { ...seeded, flowerId: args.flowerId };
          currentSync = makeCurrentSync();
          return raw(currentSync);
        }
        if (iface === "gs.usrLand.water") {
          const flowerId = landMap[args.landId]?.flowerId;
          if (flowerId) landMap[args.landId] = { ...growing, flowerId };
          waterDrops = Math.max(0, waterDrops - 1);
          currentSync = makeCurrentSync();
          return raw(currentSync);
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws, { allowUnknownWater: true }), "test-token", currentSync, 1);

    assert.equal(requestLog.some((item) => item.iface === "gs.waterwheel.recv"), false);
    const plantCalls = requestLog.filter((item) => item.iface === "gs.usrLand.plant");
    const waterCalls = requestLog.filter((item) => item.iface === "gs.usrLand.water");
    assert.deepEqual(
      plantCalls.slice(0, 16).map((item) => item.args.landId),
      Array.from({ length: 16 }, (_, index) => 1017 + index),
    );
    assert.equal(plantCalls.length, 48);
    assert.equal(waterCalls.length, 48);
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.waterDecision.waterDropTrust, "authoritative");
    assert.equal(statusJson.waterDecision.reason, "plant-water-enough");
    assert.equal(statusJson.waterDecision.serverWaterDropReason, "client-computed-server-baseline");
    assert.equal(statusJson.summary.plantedCount, 48);
    assert.equal(statusJson.summary.wateredCount, 48);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle plants from an itemExt-only client water baseline with implicit zero bag", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-item-ext-water-restore-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-07-07T16:20:00.000Z");
  Date.now = () => nowMs;
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_HANDLE_WATERWHEEL: "1",
    WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES: "0", // 关掉 22:30–24:00 临期清桶窗口，与墙上时钟解耦（产品默认 90 分钟）
    AUTO_HANDLE_FREE_WATER: "0",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?item-ext-water-restore-cycle-test=${Date.now()}`);
    const seeded = { state: 1, flowerId: 23001, lvl: 2, nextTime: "2099-06-16T10:40:00.000Z", harvestCnt: 0 };
    const growing = { ...seeded, state: 2 };
    let landMap = Object.fromEntries(makeLandEntries(1001, 16, {}));
    const restoreStartMs = nowMs - 16 * 120 * 1000;
    const makeCurrentSync = () => {
      const sync = makeSync({ ...landMap }, 100);
      delete sync.$usrTot.data.bag[ITEM_IDS.WATER_DROP];
      sync.$usrTot.data.itemExtMap = {
        [ITEM_IDS.WATER_DROP]: {
          lems: new Date(restoreStartMs).toISOString(),
          resetNum: 65,
          restoreNum: 1,
          cd: 120 * 1000,
        },
      };
      sync.waterwheel = { count: 50, advList: [] };
      return sync;
    };
    let currentSync = makeCurrentSync();
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw({ usrLandTot: { usrLand: { landMap: { ...landMap } } } });
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.waterwheel.enter") return raw({ waterwheel: currentSync.waterwheel });
        if (iface === "gs.waterwheel.recv") throw new Error("waterwheel should not be received when restored water is enough");
        if (iface === "gs.usrLand.plant") {
          landMap[args.landId] = { ...seeded, flowerId: args.flowerId };
          currentSync = makeCurrentSync();
          return raw(currentSync);
        }
        if (iface === "gs.usrLand.water") {
          const flowerId = landMap[args.landId]?.flowerId;
          if (flowerId) landMap[args.landId] = { ...growing, flowerId };
          currentSync = makeCurrentSync();
          return raw(currentSync);
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws, { allowUnknownWater: true }), "test-token", currentSync, 1);

    assert.equal(requestLog.some((item) => item.iface === "gs.waterwheel.recv"), false);
    assert.equal(requestLog.filter((item) => item.iface === "gs.usrLand.plant").length, 16);
    assert.equal(requestLog.filter((item) => item.iface === "gs.usrLand.water").length, 16);
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.waterDecision.waterDropTrust, "authoritative");
    assert.equal(statusJson.waterDecision.reason, "plant-water-enough");
    assert.equal(statusJson.waterDecision.serverWaterDropReason, "client-computed-server-baseline");
    assert.equal(statusJson.summary.plantedCount, 16);
    assert.equal(statusJson.summary.wateredCount, 16);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle uses waterwheel oi.bd absolute water with an existing server baseline", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-waterwheel-absolute-water-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-07-07T07:10:00.000Z");
  Date.now = () => nowMs;
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_HANDLE_WATERWHEEL: "1",
    WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES: "0", // 关掉 22:30–24:00 临期清桶窗口，与墙上时钟解耦（产品默认 90 分钟）
    AUTO_HANDLE_FREE_WATER: "0",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?waterwheel-absolute-water-cycle-test=${Date.now()}`);
    let landMap = Object.fromEntries(makeLandEntries(1001, 16, {}));
    const seeded = { state: 1, flowerId: 23001, lvl: 2, nextTime: "2099-06-16T10:40:00.000Z", harvestCnt: 0 };
    const growing = { ...seeded, state: 2 };
    let waterDrops = 8;
    let waterwheel = { count: 0, advList: [] };
    const makeCurrentSync = () => {
      const sync = makeSync({ ...landMap }, 100);
      sync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = waterDrops;
      sync.$usrTot.data.itemExtMap = {
        [ITEM_IDS.WATER_DROP]: {
          lems: new Date(nowMs).toISOString(),
          resetNum: 65,
          restoreNum: 1,
          cd: 120 * 1000,
        },
      };
      sync.waterwheel = waterwheel;
      return sync;
    };
    let currentSync = makeCurrentSync();
    let landRefreshCount = 0;
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") {
          landRefreshCount += 1;
          if (requestLog.filter((item) => item.iface === "gs.waterwheel.recv").length === 0) {
            return raw(currentSync);
          }
          return raw({ usrLandTot: { usrLand: { landMap: { ...landMap } } } });
        }
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.waterwheel.enter") return raw({ waterwheel });
        if (iface === "gs.waterwheel.recv") {
          const oldWaterDrops = waterDrops;
          const delta = 10;
          waterDrops += delta;
          waterwheel = { count: waterwheel.count + 1, advList: [] };
          currentSync = makeCurrentSync();
          return raw({
            $usrTot: {
              oi: {
                bd: {
                  [ITEM_IDS.WATER_DROP]: waterDrops,
                },
              },
            },
            waterwheel,
            __oldWaterDrops: oldWaterDrops,
          });
        }
        if (iface === "gs.usrLand.plant") {
          landMap[args.landId] = { ...seeded, flowerId: args.flowerId };
          currentSync = makeCurrentSync();
          return raw(currentSync);
        }
        if (iface === "gs.usrLand.water") {
          const flowerId = landMap[args.landId]?.flowerId;
          if (flowerId) landMap[args.landId] = { ...growing, flowerId };
          waterDrops = Math.max(0, waterDrops - 1);
          currentSync = makeCurrentSync();
          return raw(currentSync);
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws, { allowUnknownWater: true }), "test-token", currentSync, 1);

    assert.equal(requestLog.filter((item) => item.iface === "gs.waterwheel.recv").length, 1);
    assert.ok(landRefreshCount >= 2, "expected a read-only land refresh after the waterwheel delta");
    assert.equal(requestLog.filter((item) => item.iface === "gs.usrLand.plant").length, 16);
    assert.equal(requestLog.filter((item) => item.iface === "gs.usrLand.water").length, 16);
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.waterwheelActionCount, 1);
    assert.equal(statusJson.summary.waterwheelReceivedCount, 1);
    assert.equal(statusJson.waterDecision.reason, "plant-water-enough");
    assert.equal(statusJson.waterDecision.waterDropTrust, "authoritative");
    assert.equal(statusJson.summary.plantedCount, 16);
    assert.equal(statusJson.summary.wateredCount, 16);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
