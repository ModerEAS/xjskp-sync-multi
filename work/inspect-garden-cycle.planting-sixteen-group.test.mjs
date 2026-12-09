import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { ITEM_IDS } from "./garden-state.mjs";

import {
  assignCycleEnv,
  makeLandIds,
  makeSync,
  raw,
  withDefaultExperienceLazySync,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：十六块整组窗口与混合组不修复。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle finishes a selected sixteen-land group even when single calls cross the planting window", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-sixteen-land-window-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  let nowMs = Date.parse("2026-06-16T10:00:00.000Z");
  Date.now = () => nowMs;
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
    return sync;
  };

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?sixteen-land-window-cycle-test=${Date.now()}`);
    let waterDrops = 16;
    const seededFor = (flowerId) => ({ state: 1, flowerId, lvl: 2, nextTime: "2026-06-16T10:40:00.000Z", harvestCnt: 0 });
    const growingFor = (flowerId) => ({ ...seededFor(flowerId), state: 2 });
    let landMap = Object.fromEntries(Array.from({ length: 16 }, (_, index) => [1001 + index, {}]));
    let currentSync = makeTwoFlowerSync(landMap, waterDrops, { 23001: 100 });
    const requestLog = [];
    const syncCurrent = () => makeTwoFlowerSync({ ...landMap }, waterDrops, { 23001: 100 });
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args, atMs: nowMs });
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
          if (args.landId === 1001) nowMs += 61_000;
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
      makeLandIds(1001, 16).map((landId) => ({ landId, flowerId: 23001 })),
    );
    assert.deepEqual(
      requestLog
        .filter((entry) => entry.iface === "gs.usrLand.water")
        .map((entry) => entry.args),
      makeLandIds(1001, 16).map((landId) => ({ landId })),
    );
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.plantedCount, 16);
    assert.equal(statusJson.summary.wateredCount, 16);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle does not repair a mixed sixteen-land group one land at a time", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-mixed-sixteen-land-group-"));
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?mixed-sixteen-land-group-cycle-test=${Date.now()}`);
    let waterDrops = 1;
    const seededFor = (flowerId) => ({ state: 1, flowerId, lvl: 2, nextTime: "2026-06-16T10:40:00.000Z", harvestCnt: 0 });
    const growingFor = (flowerId) => ({ ...seededFor(flowerId), state: 2 });
    const existingRows = Array.from({ length: 15 }, (_, index) => [
      1001 + index,
      growingFor(index < 10 ? 23001 : 23002),
    ]);
    let landMap = Object.fromEntries([
      ...existingRows,
      [1016, {}],
      ...Array.from({ length: 16 }, (_, index) => [1017 + index, {}]),
    ]);
    let currentSync = makeTwoFlowerSync(landMap, waterDrops, { 23001: 100, 23002: 0 });
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.usrLand.plant") {
          landMap[args.landId] = seededFor(args.flowerId);
          currentSync = makeTwoFlowerSync({ ...landMap }, waterDrops, { 23001: 100, 23002: 0 });
          return raw(currentSync);
        }
        if (iface === "gs.usrLand.water") {
          const flowerId = landMap[args.landId]?.flowerId;
          if (flowerId) landMap[args.landId] = growingFor(flowerId);
          waterDrops = Math.max(0, waterDrops - 1);
          currentSync = makeTwoFlowerSync({ ...landMap }, waterDrops, { 23001: 100, 23002: 0 });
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
      [],
    );
    assert.deepEqual(
      requestLog
        .filter((entry) => entry.iface === "gs.usrLand.water")
        .map((entry) => entry.args),
      [],
    );
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.plantedCount, 0);
    assert.equal(statusJson.summary.wateredCount, 0);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
