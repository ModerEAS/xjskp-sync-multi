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

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：稀疏 lazySync 下的水量判定。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle plants from server snapshot restored water when lazySync is sparse", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-restored-snapshot-water-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-07-06T15:20:00.000Z");
  Date.now = () => nowMs;
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_HANDLE_WATERWHEEL: "1",
    WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES: "0", // 关掉 22:30–24:00 临期清桶窗口，与墙上时钟解耦（产品默认 90 分钟）
    AUTO_HANDLE_FREE_WATER: "1",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?restored-snapshot-water-cycle-test=${Date.now()}`);
    const seeded = { state: 1, flowerId: 23001, lvl: 2, nextTime: "2099-06-16T10:40:00.000Z", harvestCnt: 0 };
    const growing = { ...seeded, state: 2 };
    let landMap = Object.fromEntries(makeLandEntries(1001, 16, {}));
    let waterBase = 8;
    const waterwheel = { count: 60, advList: [] };
    const restoreStartMs = nowMs - 33 * 120 * 1000;
    const setSync = () => {
      const sync = makeSync({ ...landMap }, 100);
      sync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = waterBase;
      sync.$usrTot.data.itemExtMap = {
        [ITEM_IDS.WATER_DROP]: {
          lems: new Date(restoreStartMs).toISOString(),
          resetNum: 65,
          restoreNum: 1,
          cd: 120 * 1000,
        },
      };
      sync.waterwheel = waterwheel;
      sync.freeWater = { recvIdx: [0, 1], rTime: "2026-07-06T13:00:00.000Z" };
      return sync;
    };
    let currentSync = setSync();
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.waterwheel.enter") return raw({ waterwheel });
        if (iface === "gs.freeWater.recv") throw new Error("free water should not be received");
        if (iface === "gs.waterwheel.recv") throw new Error("waterwheel should not be received");
        if (iface === "gs.usrLand.plant") {
          landMap[args.landId] = { ...seeded, flowerId: args.flowerId };
          currentSync = setSync();
          return raw(currentSync);
        }
        if (iface === "gs.usrLand.water") {
          const flowerId = landMap[args.landId]?.flowerId;
          if (flowerId) landMap[args.landId] = { ...growing, flowerId };
          waterBase = Math.max(0, waterBase - 1);
          currentSync = setSync();
          return raw(currentSync);
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws, { allowUnknownWater: true }), "test-token", currentSync, 1);

    assert.equal(requestLog.some((item) => item.iface === "gs.waterwheel.recv"), false);
    assert.equal(requestLog.some((item) => item.iface === "gs.freeWater.recv"), false);
    assert.equal(requestLog.filter((item) => item.iface === "gs.usrLand.plant").length, 16);
    assert.equal(requestLog.filter((item) => item.iface === "gs.usrLand.water").length, 16);
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.waterDecision.waterDropTrust, "authoritative");
    assert.equal(statusJson.waterDecision.serverWaterDropCount, 41);
    assert.match(statusJson.waterDecision.serverWaterDropSourcePath, /itemExtMap\[7\]/);
    assert.equal(statusJson.summary.plantedCount, 16);
    assert.equal(statusJson.summary.wateredCount, 16);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle trusts pre-plant lazySync water below group requirement after refill", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-refill-lower-lazysync-"));
  const oldEnv = { ...process.env };
  const oldLog = console.log;
  const logs = [];
  console.log = (line = "") => {
    logs.push(String(line));
  };
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_HANDLE_WATERWHEEL: "1",
    WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES: "0", // 关掉 22:30–24:00 临期清桶窗口，与墙上时钟解耦（产品默认 90 分钟）
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?refill-lower-lazysync-cycle-test=${Date.now()}`);
    const seeded = { state: 1, flowerId: 23001, lvl: 2, nextTime: "2099-06-16T10:40:00.000Z", harvestCnt: 0 };
    const growing = { ...seeded, state: 2 };
    let landMap = Object.fromEntries(makeLandEntries(1001, 16, {}));
    let waterDrops = 15;
    let waterwheel = { count: 2, advList: [] };
    const makeCurrentSync = () => {
      const sync = makeSync({ ...landMap }, 100);
      sync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = waterDrops;
      sync.waterwheel = waterwheel;
      return sync;
    };
    let currentSync = makeCurrentSync();
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") {
          return raw({
            $usrTot: {
              data: {
                bag: {
                  [ITEM_IDS.WATER_DROP]: 14,
                },
              },
            },
          });
        }
        if (iface === "gs.waterwheel.enter") return raw({ waterwheel });
        if (iface === "gs.waterwheel.recv") {
          const oldWaterDrops = waterDrops;
          waterDrops += 5;
          waterwheel = { count: 3, advList: [] };
          currentSync = makeCurrentSync();
          return raw({
            $usrTot: {
              data: {
                bag: {
                  [ITEM_IDS.WATER_DROP]: waterDrops,
                },
              },
              itemAddChg: {
                itemMap: {
                  [ITEM_IDS.WATER_DROP]: 5,
                },
              },
            },
            waterwheel,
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

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1);

    assert.equal(requestLog.filter((item) => item.iface === "gs.waterwheel.recv").length, 1);
    assert.equal(requestLog.some((item) => item.iface === "gs.usrLand.plant"), false);
    assert.equal(requestLog.some((item) => item.iface === "gs.usrLand.water"), false);
    const parsedLogs = logs
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
    assert.equal(parsedLogs.some((entry) => entry.step === "waterDropSyncPending" && entry.source === "waterwheel"), true);
    const inventoryRefresh = parsedLogs.find((entry) => entry.step === "cycleInventoryRefreshBeforePlant");
    assert.equal(inventoryRefresh, undefined);
    const emptySkip = parsedLogs.find((entry) => entry.step === "plantEmptySkip");
    assert.equal(emptySkip?.reason, "water-drop-sync-pending");
    assert.equal(emptySkip?.waterDropCount, 14);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.waterwheelReceivedCount, 0);
    assert.equal(statusJson.summary.plantedCount, 0);
    assert.equal(statusJson.summary.wateredCount, 0);
    assert.equal(statusJson.summary.waterDropText, "14/65");
  } finally {
    console.log = oldLog;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle receives non-video waterwheel bucket item delta when planting needs a sixteen-water group", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-waterwheel-plant-need-"));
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?waterwheel-plant-need-cycle-test=${Date.now()}`);
    const seeded = { state: 1, flowerId: 23001, lvl: 2, nextTime: "2026-06-16T10:40:00.000Z", harvestCnt: 0 };
    const growing = { ...seeded, state: 2 };
    let landMap = Object.fromEntries(Array.from({ length: 16 }, (_, index) => [1001 + index, {}]));
    let waterDrops = 12;
    let waterwheel = { count: 2, advList: [] };
    let currentSync = makeCurrentSync(landMap, waterDrops, waterwheel);
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.waterwheel.enter") return raw({ waterwheel });
        if (iface === "gs.waterwheel.recv") {
          const oldWaterDrops = waterDrops;
          waterDrops += 5;
          waterwheel = { count: 3, advList: [] };
          currentSync = makeCurrentSync({ ...landMap }, waterDrops, waterwheel);
          return raw({
            $usrTot: {
              data: {
                bag: {
                  [ITEM_IDS.WATER_DROP]: oldWaterDrops,
                },
              },
              itemAddChg: { itemMap: { [ITEM_IDS.WATER_DROP]: 5 } },
            },
            waterwheel,
          });
        }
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

    assert.equal(requestLog.some((item) => item.iface === "gs.waterwheel.recv"), true);
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.waterwheelActionCount, 1);
    assert.equal(statusJson.summary.waterwheelReceivedCount, 1);
    assert.equal(statusJson.summary.plantedCount, 16);
    assert.equal(statusJson.summary.wateredCount, 16);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle waits when bucket advances before authoritative water drop sync", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-waterwheel-stale-water-"));
  const oldEnv = { ...process.env };
  const oldLog = console.log;
  const logs = [];
  console.log = (line = "") => {
    logs.push(String(line));
  };
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_HANDLE_WATERWHEEL: "1",
    WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES: "0", // 关掉 22:30–24:00 临期清桶窗口，与墙上时钟解耦（产品默认 90 分钟）
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    WATERWHEEL_SYNC_POLL_ATTEMPTS: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?waterwheel-stale-water-cycle-test=${Date.now()}`);
    const seeded = { state: 1, flowerId: 23001, lvl: 2, nextTime: "2026-06-16T10:40:00.000Z", harvestCnt: 0 };
    const growing = { ...seeded, state: 2 };
    let landMap = Object.fromEntries(Array.from({ length: 12 }, (_, index) => [1001 + index, {}]));
    const makeCurrentSync = (waterwheel) => {
      const sync = makeSync({ ...landMap }, 100);
      sync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = 9;
      sync.waterwheel = waterwheel;
      return sync;
    };
    let waterwheel = { count: 2, advList: [] };
    let currentSync = makeCurrentSync(waterwheel);
    const makeLandPatch = () => ({
      usrLandTot: {
        usrLand: {
          landMap: { ...landMap },
        },
      },
      waterwheel,
    });
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(makeLandPatch());
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") {
          const staleSync = makeCurrentSync(waterwheel);
          staleSync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = 9;
          return raw(staleSync);
        }
        if (iface === "gs.waterwheel.enter") return raw({ waterwheel });
        if (iface === "gs.waterwheel.recv") {
          waterwheel = { count: waterwheel.count + 1, advList: [] };
          currentSync = makeCurrentSync(waterwheel);
          return raw({ waterwheel });
        }
        if (iface === "gs.usrLand.plant") {
          landMap[args.landId] = { ...seeded, flowerId: args.flowerId };
          return raw(makeLandPatch());
        }
        if (iface === "gs.usrLand.water") {
          const flowerId = landMap[args.landId]?.flowerId;
          if (flowerId) landMap[args.landId] = { ...growing, flowerId };
          return raw(makeLandPatch());
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1);

    assert.equal(requestLog.filter((item) => item.iface === "gs.waterwheel.recv").length, 1);
    assert.equal(requestLog.filter((item) => item.iface === "gs.usr.lazySync").length >= 1, true);
    assert.equal(requestLog.filter((item) => item.iface === "gs.usrLand.plant").length, 0);
    assert.equal(requestLog.filter((item) => item.iface === "gs.usrLand.water").length, 0);
    const parsedLogs = logs
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
    assert.equal(parsedLogs.some((entry) => entry.step === "waterwheelConservativeCredit"), false);
    assert.equal(parsedLogs.some((entry) => entry.step === "waterDropSyncPending" && entry.source === "waterwheel"), true);
    assert.equal(parsedLogs.some((entry) => entry.step === "waterwheelReceiveStop"), true);
    assert.equal(parsedLogs.some((entry) => entry.step === "cycleError"), false);
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.waterRefillBlockedReason, "water-drop-sync-pending");
    assert.equal(statusJson.summary.waterwheelReceivedCount, 0);
    assert.equal(statusJson.summary.plantedCount, 0);
    assert.equal(statusJson.summary.wateredCount, 0);
  } finally {
    console.log = oldLog;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
