import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { ITEM_IDS } from "./garden-state.mjs";

import {
  assignCycleEnv,
  makeSync,
  raw,
  withDefaultExperienceLazySync,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：土地分组种植与浇水。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle waters existing seeded land before planting new empty land", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-water-before-plant-"));
  const oldEnv = { ...process.env };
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?water-before-plant-cycle-test=${Date.now()}`);
    const seeded = { state: 1, flowerId: 23001, lvl: 2, nextTime: "2026-06-16T10:40:00.000Z", harvestCnt: 0 };
    const growing = { ...seeded, state: 2 };
    let currentSync = makeSync({ 1001: seeded, 1002: {} }, 5);
    currentSync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = 1;
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.usrLand.plant") {
          currentSync = makeSync({ 1001: seeded, 1002: seeded }, 5);
          currentSync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = 1;
          return raw(currentSync);
        }
        if (iface === "gs.usrLand.water") {
          assert.deepEqual(args, { landId: 1001 });
          currentSync = makeSync({ 1001: growing, 1002: {} }, 5);
          currentSync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = 1;
          return raw(currentSync);
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1);

    assert.equal(requestLog.some((entry) => entry.iface === "gs.usrLand.plant"), false);
    assert.equal(result.usrLandTot.usrLand.landMap[1001].state, 2);
    assert.deepEqual(result.usrLandTot.usrLand.landMap[1002], {});
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.plantedCount, 0);
    assert.equal(statusJson.summary.wateredCount, 1);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle plants and waters an eligible land group as a whole", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-plant-water-cap-"));
  const oldEnv = { ...process.env };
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?plant-water-cap-cycle-test=${Date.now()}`);
    const seeded = { state: 1, flowerId: 23001, lvl: 2, nextTime: "2026-06-16T10:40:00.000Z", harvestCnt: 0 };
    const growing = { ...seeded, state: 2 };
    let currentSync = makeSync({ 1001: {}, 1002: {} }, 5);
    currentSync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = 2;
    const requestLog = [];
    const setLand = (landId, value) => {
      const waterBefore = currentSync.$usrTot.data.bag[ITEM_IDS.WATER_DROP];
      currentSync = makeSync({
        ...currentSync.usrLandTot.usrLand.landMap,
        [landId]: value,
      }, 5);
      currentSync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = Math.max(0, waterBefore - (value === growing ? 1 : 0));
      return currentSync;
    };
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.usrLand.plant") {
          return raw(setLand(args.landId, seeded));
        }
        if (iface === "gs.usrLand.water") {
          return raw(setLand(args.landId, growing));
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1);
    const landActions = requestLog
      .filter((entry) => entry.iface === "gs.usrLand.plant" || entry.iface === "gs.usrLand.water")
      .map((entry) => [entry.iface, entry.args]);

    assert.deepEqual(landActions, [
      ["gs.usrLand.plant", { landId: 1001, flowerId: 23001 }],
      ["gs.usrLand.plant", { landId: 1002, flowerId: 23001 }],
      ["gs.usrLand.water", { landId: 1001 }],
      ["gs.usrLand.water", { landId: 1002 }],
    ]);
    assert.equal(result.usrLandTot.usrLand.landMap[1001].state, 2);
    assert.equal(result.usrLandTot.usrLand.landMap[1002].state, 2);
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.plantedCount, 2);
    assert.equal(statusJson.summary.wateredCount, 2);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle keeps each sixteen-land group on the same flower while planting one by one", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-sixteen-land-group-"));
  const oldEnv = { ...process.env };
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  const makeTwoFlowerSync = (landMap, waterDrops, counts) => {
    const sync = makeSync(landMap, counts[23001] ?? 0);
    sync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = waterDrops;
    sync.$usrTot.data.bag[23001] = counts[23001] ?? 0;
    sync.$usrTot.data.bag[23002] = counts[23002] ?? 0;
    sync.cultivateTot.cultivateMap[23002] = {
      flowerId: 23002,
      lvl: 2,
      cTime: "2026-06-16T00:00:00.000Z",
    };
    return sync;
  };

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?sixteen-land-group-cycle-test=${Date.now()}`);
    let waterDrops = 16;
    const seededFor = (flowerId) => ({ state: 1, flowerId, lvl: 2, nextTime: "2026-06-16T10:40:00.000Z", harvestCnt: 0 });
    const growingFor = (flowerId) => ({ ...seededFor(flowerId), state: 2 });
    let landMap = Object.fromEntries(Array.from({ length: 16 }, (_, index) => [1001 + index, {}]));
    let currentSync = makeTwoFlowerSync(landMap, waterDrops, { 23001: 0, 23002: 1 });
    const requestLog = [];
    const syncAfterFirstPlantCounts = { 23001: 10, 23002: 0 };
    const syncCurrent = (counts = syncAfterFirstPlantCounts) => makeTwoFlowerSync({ ...landMap }, waterDrops, counts);
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.usrLand.plant") {
          landMap[args.landId] = seededFor(args.flowerId);
          currentSync = syncCurrent();
          return raw(currentSync);
        }
        if (iface === "gs.usrLand.water") {
          const flowerId = landMap[args.landId]?.flowerId;
          if (flowerId) landMap[args.landId] = growingFor(flowerId);
          waterDrops = Math.max(0, waterDrops - 1);
          currentSync = syncCurrent();
          return raw(currentSync);
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1);
    const plantCalls = requestLog
      .filter((entry) => entry.iface === "gs.usrLand.plant")
      .map((entry) => entry.args);

    assert.deepEqual(plantCalls, [
      ...Array.from({ length: 16 }, (_, index) => ({ landId: 1001 + index, flowerId: 23001 })),
    ]);
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.plantedCount, 16);
    assert.equal(statusJson.summary.wateredCount, 16);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle maps sorted land groups to sorted plant candidates", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-land-group-candidate-map-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  Date.now = () => Date.parse("2026-06-16T10:00:00.000Z");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  const makeThreeFlowerSync = (landMap, waterDrops) => {
    const sync = makeSync(landMap, 10);
    sync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = waterDrops;
    sync.$usrTot.data.bag[23001] = 10;
    sync.$usrTot.data.bag[23002] = 20;
    sync.$usrTot.data.bag[23003] = 30;
    sync.cultivateTot.cultivateMap[23002] = {
      flowerId: 23002,
      lvl: 2,
      cTime: "2026-06-16T00:00:00.000Z",
    };
    sync.cultivateTot.cultivateMap[23003] = {
      flowerId: 23003,
      lvl: 2,
      cTime: "2026-06-16T00:00:00.000Z",
    };
    return sync;
  };

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?land-group-candidate-map-cycle-test=${Date.now()}`);
    let waterDrops = 32;
    const maturitySecondsByFlower = new Map([[23001, 55], [23002, 110], [23003, 165]]);
    const seededFor = (flowerId) => ({
      state: 1,
      flowerId,
      lvl: 2,
      nextTime: new Date(Date.now() + (maturitySecondsByFlower.get(Number(flowerId)) || 55) * 1000).toISOString(),
      harvestCnt: 0,
    });
    const growingFor = (flowerId) => ({ ...seededFor(flowerId), state: 2 });
    let landMap = Object.fromEntries(Array.from({ length: 32 }, (_, index) => [1001 + index, {}]));
    let currentSync = makeThreeFlowerSync(landMap, waterDrops);
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.usrLand.plant") {
          landMap[args.landId] = seededFor(args.flowerId);
          currentSync = makeThreeFlowerSync({ ...landMap }, waterDrops);
          return raw(currentSync);
        }
        if (iface === "gs.usrLand.water") {
          const flowerId = landMap[args.landId]?.flowerId;
          if (flowerId) landMap[args.landId] = growingFor(flowerId);
          waterDrops = Math.max(0, waterDrops - 1);
          currentSync = makeThreeFlowerSync({ ...landMap }, waterDrops);
          return raw(currentSync);
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1);
    const plantCalls = requestLog
      .filter((entry) => entry.iface === "gs.usrLand.plant")
      .map((entry) => entry.args);

    assert.deepEqual(plantCalls, [
      ...Array.from({ length: 16 }, (_, index) => ({ landId: 1001 + index, flowerId: 23001 })),
      ...Array.from({ length: 16 }, (_, index) => ({ landId: 1017 + index, flowerId: 23002 })),
    ]);
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.plantedCount, 32);
    assert.equal(statusJson.summary.wateredCount, 32);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle waits for enough water before starting a full sixteen-land group", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-wait-sixteen-land-water-"));
  const oldEnv = { ...process.env };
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?wait-sixteen-land-water-cycle-test=${Date.now()}`);
    let currentSync = makeSync(
      Object.fromEntries(Array.from({ length: 16 }, (_, index) => [1001 + index, {}])),
      100,
    );
    currentSync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = 5;
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1);

    assert.equal(requestLog.some((entry) => entry.iface === "gs.usrLand.plant"), false);
    assert.equal(requestLog.some((entry) => entry.iface === "gs.usrLand.water"), false);
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.plantedCount, 0);
    assert.equal(statusJson.summary.wateredCount, 0);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
