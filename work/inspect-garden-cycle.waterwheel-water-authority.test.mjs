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

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：水车水滴与权威水量优先级。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle receives waterwheel drops to finish seeded backlog before planting", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-waterwheel-seeded-backlog-"));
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

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?waterwheel-seeded-backlog-cycle-test=${Date.now()}`);
    const seeded = { state: 1, flowerId: 23034, lvl: 11, nextTime: "2099-07-06T10:28:00.000Z", harvestCnt: 0 };
    const growing = { ...seeded, state: 2 };
    let waterDrops = 1;
    let waterwheel = { count: 2, advList: [] };
    let landMap = Object.fromEntries([
      ...makeLandEntries(1017, 14, growing),
      [1031, seeded],
      [1032, seeded],
      ...makeLandEntries(1033, 16, {}),
    ]);
    const makeCurrentSync = () => {
      const sync = makeSync({ ...landMap }, 100);
      sync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = waterDrops;
      sync.$usrTot.data.bag[23034] = 100;
      sync.cultivateTot.cultivateMap[23034] = {
        flowerId: 23034,
        lvl: 11,
        cTime: "2026-07-06T00:00:00.000Z",
      };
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
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.waterwheel.enter") return raw({ waterwheel });
        if (iface === "gs.waterwheel.recv") {
          waterDrops += 3;
          waterwheel = { count: 3, advList: [] };
          currentSync = makeCurrentSync();
          return raw({
            $usrTot: {
              itemAddChg: {
                itemMap: {
                  [ITEM_IDS.WATER_DROP]: 3,
                },
              },
            },
            waterwheel,
          });
        }
        if (iface === "gs.usrLand.water") {
          if (landMap[args.landId]?.state === 1) landMap[args.landId] = growing;
          waterDrops = Math.max(0, waterDrops - 1);
          currentSync = makeCurrentSync();
          return raw(currentSync);
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1);

    assert.equal(requestLog.filter((item) => item.iface === "gs.waterwheel.recv").length, 1);
    assert.deepEqual(
      requestLog
        .filter((item) => item.iface === "gs.usrLand.water")
        .map((item) => item.args),
      [{ landId: 1031 }, { landId: 1032 }],
    );
    assert.equal(requestLog.some((item) => item.iface === "gs.usrLand.plant"), false);
    assert.equal(result.usrLandTot.usrLand.landMap[1031].state, 2);
    assert.equal(result.usrLandTot.usrLand.landMap[1032].state, 2);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.waterwheelReceivedCount, 1);
    assert.equal(statusJson.summary.plantedCount, 0);
    assert.equal(statusJson.summary.wateredCount, 2);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle keeps video waterwheel bucket untouched when seeded backlog needs water", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-waterwheel-seeded-video-"));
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?waterwheel-seeded-video-cycle-test=${Date.now()}`);
    const seeded = { state: 1, flowerId: 23034, lvl: 11, nextTime: "2099-07-06T10:28:00.000Z", harvestCnt: 0 };
    const growing = { ...seeded, state: 2 };
    const waterwheel = { count: 2, advList: [3] };
    const landMap = Object.fromEntries([
      ...makeLandEntries(1017, 14, growing),
      [1031, seeded],
      [1032, seeded],
      ...makeLandEntries(1033, 16, {}),
    ]);
    const sync = makeSync(landMap, 100);
    sync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = 1;
    sync.$usrTot.data.bag[23034] = 100;
    sync.cultivateTot.cultivateMap[23034] = {
      flowerId: 23034,
      lvl: 11,
      cTime: "2026-07-06T00:00:00.000Z",
    };
    sync.waterwheel = waterwheel;
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(sync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.waterwheel.enter") return raw({ waterwheel });
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", sync, 1);

    assert.equal(requestLog.some((item) => item.iface === "gs.waterwheel.enter"), true);
    assert.equal(requestLog.some((item) => item.iface === "gs.waterwheel.recv"), false);
    assert.equal(requestLog.some((item) => item.iface === "gs.usrLand.water"), false);
    assert.equal(requestLog.some((item) => item.iface === "gs.usrLand.plant"), false);
    const parsedLogs = logs
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
    const seededSkip = parsedLogs.find((entry) => entry.step === "waterSeededGroupSkip");
    assert.equal(seededSkip?.reason, "waiting-water-for-seeded-land-group");

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.waterwheel.reason, "next-bucket-video-retained");
    assert.equal(statusJson.summary.waterwheelReceivedCount, 0);
    assert.equal(statusJson.summary.plantedCount, 0);
    assert.equal(statusJson.summary.wateredCount, 0);
  } finally {
    console.log = oldLog;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle waits for authoritative water before receiving waterwheel", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-waterwheel-authority-missing-"));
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?waterwheel-authority-missing-cycle-test=${Date.now()}`);
    const landMap = Object.fromEntries(makeLandEntries(1001, 16, {}));
    const sync = makeSync(landMap, 100);
    delete sync.$usrTot.data.bag[ITEM_IDS.WATER_DROP];
    sync.waterwheel = { count: 2, advList: [] };
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(sync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.waterwheel.enter") return raw({ waterwheel: sync.waterwheel });
        if (iface === "gs.waterwheel.recv") return raw({ waterwheel: { count: 3, advList: [] } });
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws, { allowUnknownWater: true }), "test-token", sync, 1);

    assert.equal(requestLog.some((item) => item.iface === "gs.waterwheel.recv"), false);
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
    assert.equal(
      parsedLogs.some((entry) => entry.step === "waterRefillSkip" && entry.reason === "waiting-authoritative-water-drop-before-refill"),
      true,
    );
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.waterDecision.waterDropTrust, "unknown");
    assert.equal(statusJson.waterDecision.canReceiveWater, false);
    assert.equal(statusJson.summary.waterwheelReceivedCount, 0);
    assert.equal(statusJson.summary.plantedCount, 0);
    assert.equal(statusJson.summary.wateredCount, 0);
  } finally {
    console.log = oldLog;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle does not plant from waterwheel local delta when post-refill server snapshot is missing", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-waterwheel-over-max-no-authority-"));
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?waterwheel-over-max-no-authority-cycle-test=${Date.now()}`);
    const seeded = { state: 1, flowerId: 23001, lvl: 2, nextTime: "2099-06-16T10:40:00.000Z", harvestCnt: 0 };
    const growing = { ...seeded, state: 2 };
    let landMap = Object.fromEntries(makeLandEntries(1001, 16, {}));
    let waterDrops = 5;
    let waterwheel = { count: 2, advList: [] };
    let lazySyncCount = 0;
    let landRefreshCount = 0;
    const makeCurrentSync = () => {
      const next = makeSync({ ...landMap }, 100);
      next.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = waterDrops;
      next.waterwheel = waterwheel;
      return next;
    };
    let currentSync = makeCurrentSync();
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") {
          landRefreshCount += 1;
          if (landRefreshCount === 1) return raw(currentSync);
          return raw({ waterwheel });
        }
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") {
          lazySyncCount += 1;
          if (lazySyncCount === 1) {
            return raw({
              $usrTot: {
                data: {
                  bag: {
                    [ITEM_IDS.WATER_DROP]: 5,
                  },
                },
              },
            });
          }
          return raw({});
        }
        if (iface === "gs.waterwheel.enter") return raw({ waterwheel });
        if (iface === "gs.waterwheel.recv") {
          const delta = requestLog.filter((item) => item.iface === "gs.waterwheel.recv").length === 1 ? 8 : 6;
          waterDrops += delta;
          waterwheel = { count: waterwheel.count + 1, advList: [] };
          currentSync = makeCurrentSync();
          return raw({
            $usrTot: {
              data: {
                bag: {
                  [ITEM_IDS.WATER_DROP]: waterDrops - delta,
                },
              },
              itemAddChg: {
                itemMap: {
                  [ITEM_IDS.WATER_DROP]: delta,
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

    await runGardenCycle(withDefaultExperienceLazySync(ws, { allowUnknownWater: true }), "test-token", currentSync, 1);

    assert.equal(
      requestLog.filter((item) => item.iface === "gs.waterwheel.recv").length,
      1,
      "expected one waterwheel receive before waiting for an authoritative post-refill snapshot",
    );
    assert.ok(landRefreshCount >= 2, "expected an extra read-only land refresh before trusting post-refill water");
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
    assert.equal(parsedLogs.some((entry) => entry.step === "waterwheelWaterSyncUntrusted"), false);
    assert.equal(
      parsedLogs.some((entry) => entry.step === "waterRefillSkip" && entry.reason === "waiting-authoritative-water-drop-after-refill"),
      true,
    );
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.waterwheelReceivedCount, 0);
    assert.equal(statusJson.summary.plantedCount, 0);
    assert.equal(statusJson.summary.wateredCount, 0);
  } finally {
    console.log = oldLog;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
