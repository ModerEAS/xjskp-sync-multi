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

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：最后零头组的种植与浇水（含 2/7/15 块循环生成用例）。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle plants and waters the final partial land group", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-final-partial-land-group-"));
  const oldEnv = { ...process.env };
  const oldLog = console.log;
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

  const makeCurrentSync = (landMap, waterDrops) => {
    const sync = makeSync(landMap, 100);
    sync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = waterDrops;
    return sync;
  };

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?final-partial-land-group-cycle-test=${Date.now()}`);
    const fullGroupSize = 16;
    const finalPartialStartLandId = 1017;
    const finalPartialLandIds = makeLandIds(finalPartialStartLandId, 11);
    let waterDrops = finalPartialLandIds.length;
    const seeded = { state: 1, flowerId: 23001, lvl: 2, nextTime: "2026-06-16T10:40:00.000Z", harvestCnt: 0 };
    const growing = { ...seeded, state: 2 };
    let landMap = Object.fromEntries([
      ...makeLandEntries(1001, fullGroupSize, growing),
      ...makeLandEntries(finalPartialStartLandId, finalPartialLandIds.length, {}),
    ]);
    let currentSync = makeCurrentSync(landMap, waterDrops);
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.usrLand.plant") {
          landMap[args.landId] = { ...seeded, flowerId: args.flowerId };
          currentSync = makeCurrentSync({ ...landMap }, waterDrops);
          return raw(currentSync);
        }
        if (iface === "gs.usrLand.water") {
          const flowerId = landMap[args.landId]?.flowerId;
          if (flowerId) landMap[args.landId] = { ...growing, flowerId };
          waterDrops = Math.max(0, waterDrops - 1);
          currentSync = makeCurrentSync({ ...landMap }, waterDrops);
          return raw(currentSync);
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1);

    assert.deepEqual(
      requestLog
        .filter((entry) => entry.iface === "gs.usrLand.plant")
        .map((entry) => entry.args),
      finalPartialLandIds.map((landId) => ({ landId, flowerId: 23001 })),
    );
    assert.deepEqual(
      requestLog
        .filter((entry) => entry.iface === "gs.usrLand.water")
        .map((entry) => entry.args),
      finalPartialLandIds.map((landId) => ({ landId })),
    );
    const parsedLogs = logs
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter((entry) => entry?.step === "plantLandGroupSelect");
    assert.equal(parsedLogs[0]?.actualGroupSize, finalPartialLandIds.length);
    assert.equal(parsedLogs[0]?.maxGroupSize, fullGroupSize);
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.plantedCount, finalPartialLandIds.length);
    assert.equal(statusJson.summary.wateredCount, finalPartialLandIds.length);
  } finally {
    console.log = oldLog;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle keeps filling a started final partial group when server maturity is shorter than local config", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-final-partial-server-maturity-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  Date.now = () => Date.parse("2026-06-22T04:33:00.000Z");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  const targetFlowerId = 23280;
  const makeCurrentSync = (landMap, waterDrops) => {
    const sync = makeSync(landMap, 1000);
    sync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = waterDrops;
    sync.$usrTot.data.bag[targetFlowerId] = 0;
    sync.cultivateTot.cultivateMap[targetFlowerId] = {
      flowerId: targetFlowerId,
      lvl: 17,
      cTime: "2026-05-23T14:50:22.000Z",
    };
    return sync;
  };

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?final-partial-server-maturity-cycle-test=${Date.now()}`);
    const finalPartialStartLandId = 1049;
    const finalPartialLandIds = makeLandIds(finalPartialStartLandId, 8);
    let waterDrops = finalPartialLandIds.length;
    const serverNextTime = new Date(Date.now() + 720 * 1000).toISOString();
    const seededFor = (flowerId) => ({ state: 1, flowerId, lvl: 17, nextTime: serverNextTime, harvestCnt: 0 });
    const growingFor = (flowerId) => ({ ...seededFor(flowerId), state: 2 });
    let landMap = Object.fromEntries([
      ...makeLandEntries(1001, 48, { state: 2, flowerId: 23001, lvl: 2, nextTime: "2026-06-22T05:00:00.000Z", harvestCnt: 0 }),
      ...makeLandEntries(finalPartialStartLandId, finalPartialLandIds.length, {}),
    ]);
    let currentSync = makeCurrentSync(landMap, waterDrops);
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.usrLand.plant") {
          landMap[args.landId] = seededFor(args.flowerId);
          currentSync = makeCurrentSync({ ...landMap }, waterDrops);
          return raw(currentSync);
        }
        if (iface === "gs.usrLand.water") {
          const flowerId = landMap[args.landId]?.flowerId;
          if (flowerId) landMap[args.landId] = growingFor(flowerId);
          waterDrops = Math.max(0, waterDrops - 1);
          currentSync = makeCurrentSync({ ...landMap }, waterDrops);
          return raw(currentSync);
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1);

    assert.deepEqual(
      requestLog
        .filter((entry) => entry.iface === "gs.usrLand.plant")
        .map((entry) => entry.args),
      finalPartialLandIds.map((landId) => ({ landId, flowerId: targetFlowerId })),
    );
    assert.deepEqual(
      requestLog
        .filter((entry) => entry.iface === "gs.usrLand.water")
        .map((entry) => entry.args),
      finalPartialLandIds.map((landId) => ({ landId })),
    );
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.plantedCount, finalPartialLandIds.length);
    assert.equal(statusJson.summary.wateredCount, finalPartialLandIds.length);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

for (const finalPartialLandCount of [2, 7, 15]) {
  test(`runGardenCycle waits for enough water before final partial land group (${finalPartialLandCount} lands)`, async () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-wait-final-partial-water-"));
    const oldEnv = { ...process.env };
    const oldLog = console.log;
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
      const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?wait-final-partial-water-cycle-test=${Date.now()}-${finalPartialLandCount}`);
      const fullGroupSize = 16;
      const finalPartialStartLandId = 1017;
      const finalPartialLandIds = makeLandIds(finalPartialStartLandId, finalPartialLandCount);
      const insufficientWaterDrops = finalPartialLandIds.length - 1;
      const growing = { state: 2, flowerId: 23001, lvl: 2, nextTime: "2026-06-16T10:40:00.000Z", harvestCnt: 0 };
      const landMap = Object.fromEntries([
        ...makeLandEntries(1001, fullGroupSize, growing),
        ...makeLandEntries(finalPartialStartLandId, finalPartialLandIds.length, {}),
      ]);
      const sync = makeSync(landMap, 100);
      sync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = insufficientWaterDrops;
      const requestLog = [];
      const ws = {
        async request(iface, args) {
          requestLog.push({ iface, args });
          if (iface === "gs.usrLand.refresh") return raw(sync);
          if (iface === "gs.usr.heartTick") return raw({});
          if (iface === "gs.usr.lazySync") return raw({});
          throw new Error(`unexpected iface ${iface}`);
        },
      };

      await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", sync, 1);

      assert.equal(requestLog.some((entry) => entry.iface === "gs.usrLand.plant"), false);
      assert.equal(requestLog.some((entry) => entry.iface === "gs.usrLand.water"), false);
      const parsedLogs = logs
        .map((line) => {
          try {
            return JSON.parse(line);
          } catch {
            return null;
          }
        })
        .filter(Boolean);
      const emptySkip = parsedLogs.find((entry) => entry.step === "plantEmptySkip");
      assert.equal(emptySkip?.reason, "waiting-water-for-land-group");
      assert.equal(emptySkip?.waterBlockedGroupCount, 1);
      assert.equal(emptySkip?.waterBlockedGroups?.[0]?.actualGroupSize, finalPartialLandIds.length);
      assert.equal(emptySkip?.waterBlockedGroups?.[0]?.requiredWaterCount, finalPartialLandIds.length);
      assert.equal(emptySkip?.waterBlockedGroups?.[0]?.waterDropCount, insufficientWaterDrops);
      const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
      assert.equal(statusJson.summary.plantedCount, 0);
      assert.equal(statusJson.summary.wateredCount, 0);
    } finally {
      console.log = oldLog;
      process.env = oldEnv;
      fs.rmSync(outDir, { recursive: true, force: true });
    }
  });
}
