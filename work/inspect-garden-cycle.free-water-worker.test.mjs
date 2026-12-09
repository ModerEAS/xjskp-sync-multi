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

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：免费水滴工人掉落与推进。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle receives free water worker drops when current water is below threshold", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-free-water-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = new Date(2026, 5, 16, 11, 30, 0).getTime();
  Date.now = () => nowMs;
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_HANDLE_FREE_WATER: "1",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?free-water-cycle-test=${oldNow()}`);
    const seeded = { state: 1, flowerId: 23001, lvl: 2, nextTime: "2026-06-16T10:40:00.000Z", harvestCnt: 0 };
    const growing = { ...seeded, state: 2 };
    let landMap = Object.fromEntries(makeLandEntries(1001, 16, {}));
    let waterDrops = 12;
    let freeWater = {
      recvIdx: [],
      rTime: new Date(nowMs).toISOString(),
    };
    const setSync = () => {
      const sync = makeSync({ ...landMap }, 100);
      sync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = waterDrops;
      sync.freeWater = freeWater;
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
        if (iface === "gs.freeWater.recv") {
          assert.deepEqual(args, { idx: 0 });
          waterDrops += 30;
          freeWater = {
            recvIdx: [0],
            rTime: new Date(nowMs).toISOString(),
          };
          currentSync = setSync();
          return raw({
            freeWater,
            $usrTot: { itemAddChg: { itemMap: { [ITEM_IDS.WATER_DROP]: 30 } } },
          });
        }
        if (iface === "gs.usrLand.plant") {
          landMap[args.landId] = { ...seeded, flowerId: args.flowerId };
          currentSync = setSync();
          return raw(currentSync);
        }
        if (iface === "gs.usrLand.water") {
          const flowerId = landMap[args.landId]?.flowerId;
          if (flowerId) landMap[args.landId] = { ...growing, flowerId };
          waterDrops = Math.max(0, waterDrops - 1);
          currentSync = setSync();
          return raw(currentSync);
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1);

    assert.equal(requestLog.some((item) => item.iface === "gs.freeWater.recv"), true);
    assert.equal(result.$usrTot.data.bag[ITEM_IDS.WATER_DROP], 26);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.freeWaterReceivedCount, 1);
    assert.equal(statusJson.freeWater.receivedCountToday, 1);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle stops free water pass when receive advances before water drop sync", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-free-water-stale-sync-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const oldLog = console.log;
  const nowMs = Date.parse("2026-06-16T12:00:00.000Z");
  const logs = [];
  Date.now = () => nowMs;
  console.log = (line = "") => {
    logs.push(String(line));
  };
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_HANDLE_FREE_WATER: "1",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?free-water-stale-sync-cycle-test=${Date.now()}`);
    const landMap = Object.fromEntries(makeLandEntries(1001, 16, {}));
    let waterDrops = 12;
    let freeWater = {
      recvIdx: [],
      rTime: new Date(nowMs).toISOString(),
    };
    const setSync = () => {
      const sync = makeSync({ ...landMap }, 100);
      sync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = waterDrops;
      sync.freeWater = freeWater;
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
        if (iface === "gs.freeWater.recv") {
          freeWater = {
            recvIdx: [args.idx],
            rTime: new Date(nowMs).toISOString(),
          };
          currentSync = setSync();
          return raw({ freeWater });
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1);

    assert.equal(requestLog.filter((item) => item.iface === "gs.freeWater.recv").length, 1);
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
    assert.equal(parsedLogs.some((entry) => entry.step === "waterDropSyncPending" && entry.source === "freeWater"), true);
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.waterRefillBlockedReason, "water-drop-sync-pending");
    assert.equal(statusJson.summary.freeWaterActionCount, 1);
    assert.equal(statusJson.summary.freeWaterReceivedCount, 0);
  } finally {
    console.log = oldLog;
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
