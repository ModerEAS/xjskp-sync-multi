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

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：种植水量阻挡与种子库存优先。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle reports no eligible empty land when every group is blocked by maturity window", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-no-eligible-land-group-"));
  const oldEnv = { ...process.env };
  const oldLog = console.log;
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-06-16T10:00:00.000Z");
  Date.now = () => nowMs;
  const logs = [];
  console.log = (line = "") => {
    logs.push(String(line));
  };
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?blocked-sixteen-land-group-cycle-test=${Date.now()}`);
    const growing = (nextTime) => ({
      state: 2,
      flowerId: 23001,
      lvl: 2,
      nextTime,
      harvestCnt: 0,
    });
    const landMap = Object.fromEntries([
      [1001, growing(new Date(nowMs + 10 * 60 * 1000).toISOString())],
      [1002, growing(new Date(nowMs + 12 * 60 * 1000).toISOString())],
      ...Array.from({ length: 14 }, (_, index) => [1003 + index, {}]),
    ]);
    let currentSync = makeSync(landMap, 100);
    currentSync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = 65;
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw(currentSync);
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1);

    assert.equal(requestLog.some((entry) => entry.iface === "gs.usrLand.plant"), false);
    const parsedLogs = logs
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
    const groupSkip = parsedLogs.find((entry) => entry.step === "plantLandGroupSkip");
    assert.equal(groupSkip?.reason, "waiting-empty-for-land-group");
    const emptySkip = parsedLogs.find((entry) => entry.step === "plantEmptySkip");
    assert.equal(emptySkip?.reason, "waiting-empty-for-land-group");
    assert.equal(emptySkip?.emptyLandCount, 14);
    assert.equal(emptySkip?.blockedGroupCount, 1);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.plantingRule.groupMatureWindowSeconds, 60);
    assert.equal(statusJson.plantingRule.keepGroupMatureWindow, true);
    assert.equal(statusJson.plantingBlockers.length, 1);
    assert.equal(statusJson.plantingBlockers[0].reason, "waiting-empty-for-land-group");
    assert.equal(statusJson.plantingBlockers[0].emptyLandCount, 14);
    assert.equal(statusJson.plantingBlockers[0].waterDropCount, 65);
    assert.equal(statusJson.summary.plantingBlockerCount, 1);
  } finally {
    console.log = oldLog;
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle fills partially empty land immediately from the lowest seed inventory", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-fill-empty-immediate-"));
  const oldEnv = { ...process.env };
  const oldLog = console.log;
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-06-16T10:00:00.000Z");
  Date.now = () => nowMs;
  const logs = [];
  console.log = (line = "") => {
    logs.push(String(line));
  };
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PLANT_FILL_EMPTY_IMMEDIATE: "1",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?fill-empty-immediate-cycle-test=${Date.now()}`);
    const seeded = { state: 1, flowerId: 23001, lvl: 2, nextTime: "2099-06-16T10:40:00.000Z", harvestCnt: 0 };
    const growing = { ...seeded, state: 2 };
    const landMap = Object.fromEntries([
      [1001, { ...growing }],
      [1002, { ...growing }],
      ...Array.from({ length: 14 }, (_, index) => [1003 + index, {}]),
    ]);
    let waterDrops = 65;
    const makeCurrentSync = () => {
      const next = makeSync({ ...landMap }, 3);
      next.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = waterDrops;
      next.$usrTot.data.bag[23002] = 20;
      next.cultivateTot.cultivateMap[23002] = {
        flowerId: 23002,
        lvl: 2,
        cTime: "2026-06-16T00:00:00.000Z",
      };
      return next;
    };
    let currentSync = makeCurrentSync();
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw(currentSync);
        if (iface === "gs.usrLand.plant") {
          landMap[args.landId] = { ...seeded, flowerId: args.flowerId };
          waterDrops = Math.max(0, waterDrops - 1);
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

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1);

    const plantCalls = requestLog.filter((entry) => entry.iface === "gs.usrLand.plant");
    assert.deepEqual(plantCalls.map((entry) => entry.args.landId), Array.from({ length: 14 }, (_, index) => 1003 + index));
    assert.deepEqual(
      plantCalls.map((entry) => entry.args.flowerId),
      [...Array.from({ length: 3 }, () => 23001), ...Array.from({ length: 11 }, () => 23002)],
    );
    assert.equal(requestLog.filter((entry) => entry.iface === "gs.usrLand.water").length, 14);

    const parsedLogs = logs
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
    const fillPlan = parsedLogs.find((entry) => entry.step === "plantFillPlan");
    assert.equal(fillPlan?.emptyLandCount, 14);
    assert.equal(fillPlan?.plantCount, 14);
    assert.deepEqual(fillPlan?.flowerBreakdown, [
      { flowerId: 23001, landCount: 3, seedInventory: 3 },
      { flowerId: 23002, landCount: 11, seedInventory: 20 },
    ]);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.plantedCount, 14);
    assert.equal(statusJson.summary.wateredCount, 14);
    assert.deepEqual(statusJson.summary.plantedFlowerBreakdown, [
      { flowerId: 23001, landCount: 3 },
      { flowerId: 23002, landCount: 11 },
    ]);
    assert.equal(statusJson.plantingRule.fillEmptyImmediately, true);
    assert.equal(statusJson.plantingRule.keepGroupMatureWindow, false);
  } finally {
    console.log = oldLog;
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle does not plant while seeded backlog remains even when water is available", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-seeded-backlog-"));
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?seeded-backlog-cycle-test=${Date.now()}`);
    const seeded = { state: 1, flowerId: 23001, lvl: 2, nextTime: "2026-06-16T10:40:00.000Z", harvestCnt: 0 };
    let currentSync = makeSync({ 1001: seeded, 1002: {} }, 5);
    currentSync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = 65;
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.usrLand.waterBatch") return raw(currentSync);
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1);

    assert.equal(requestLog.some((entry) => entry.iface === "gs.usrLand.plantBatch"), false);
    assert.equal(result.usrLandTot.usrLand.landMap[1001].state, 1);
    assert.deepEqual(result.usrLandTot.usrLand.landMap[1002], {});
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.plantedCount, 0);
    assert.equal(statusJson.summary.wateredCount, 0);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle waters each seeded land group as a whole before planting another group", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-partial-water-batch-"));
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?partial-water-batch-cycle-test=${Date.now()}`);
    const seeded = { state: 1, flowerId: 23001, lvl: 2, nextTime: "2026-06-16T10:40:00.000Z", harvestCnt: 0 };
    const growing = { ...seeded, state: 2 };
    let landMap = { 1001: seeded, 1002: seeded, 1017: {}, 1018: {} };
    let currentSync = makeSync(landMap, 5);
    currentSync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = 65;
    const requestLog = [];
    const setSync = () => {
      currentSync = makeSync({ ...landMap }, 5);
      currentSync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = 65;
      return currentSync;
    };
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.usrLand.plant") {
          landMap[args.landId] = seeded;
          return raw(setSync());
        }
        if (iface === "gs.usrLand.water") {
          if (landMap[args.landId]?.state === 1) landMap[args.landId] = growing;
          return raw(setSync());
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1);
    const waterCalls = requestLog
      .filter((entry) => entry.iface === "gs.usrLand.water")
      .map((entry) => entry.args.landId);
    const plantCalls = requestLog
      .filter((entry) => entry.iface === "gs.usrLand.plant")
      .map((entry) => entry.args);

    assert.deepEqual(waterCalls, [1001, 1002, 1017, 1018]);
    assert.deepEqual(plantCalls, [
      { landId: 1017, flowerId: 23001 },
      { landId: 1018, flowerId: 23001 },
    ]);
    assert.equal(requestLog.some((entry) => entry.iface === "gs.usrLand.waterBatch"), false);
    assert.equal(requestLog.some((entry) => entry.iface === "gs.usrLand.plantBatch"), false);
    assert.equal(result.usrLandTot.usrLand.landMap[1001].state, 2);
    assert.equal(result.usrLandTot.usrLand.landMap[1002].state, 2);
    assert.equal(result.usrLandTot.usrLand.landMap[1017].state, 2);
    assert.equal(result.usrLandTot.usrLand.landMap[1018].state, 2);
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.plantedCount, 2);
    assert.equal(statusJson.summary.wateredCount, 4);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
