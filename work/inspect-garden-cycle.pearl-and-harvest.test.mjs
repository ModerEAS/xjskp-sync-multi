import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  assignCycleEnv,
  ifacesIgnoringLazySyncAndEnters,
  makeSync,
  raw,
  withDefaultExperienceLazySync,
  writeCycleTestSettings,
  cycleTestSettingsPath,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：珍珠雇佣失败与同轮收获。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle stops pearl hires and refreshes sync when hire item is rejected by server", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-pearl-hire-item-"));
  const settingsPath = cycleTestSettingsPath(outDir);
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-06-22T08:30:00.000Z");
  Date.now = () => nowMs;
  fs.writeFileSync(settingsPath, JSON.stringify({ pearlHireItemReserveCount: 6 }), "utf8");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_PALACE_ORDERS: "0",
    AUTO_SUBMIT_MAIN_TASKS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "1",
    PEARL_CHECK_HIRE_STATE: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?pearl-hire-item-shortage-test=${Date.now()}`);
    const sync = makeSync({}, 0);
    sync.$usrTot.data.bag[1003] = 7;
    sync.pearlTot = {
      pearl: {
        recvDailyDate: new Date(nowMs).toISOString(),
      },
      placeMap: {
        1: { placeId: 1 },
        2: { placeId: 2 },
      },
      recommendList: [7001, 7002],
    };
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(sync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") {
          return raw({
            $usrTot: {
              data: {
                bag: {
                  1003: 0,
                },
              },
            },
          });
        }
        if (iface === "gs.pearlPlace.hire") {
          return { m: { code: 301, param: { iid: 1003 } } };
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", sync, 1);

    assert.equal(requestLog.filter((item) => item.iface === "gs.pearlPlace.hire").length, 1);
    assert.equal(requestLog.some((item) => item.iface === "gs.usr.lazySync"), true);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.pearl.hireItemCount, 0);
    assert.equal(statusJson.summary.pearlHireCount, 0);
    assert.equal(statusJson.summary.cycleErrors.some((item) => /Pearl hire failed/.test(item.message)), false);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle keeps five pearl hire items when legacy settings omit the reserve", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-pearl-default-reserve-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-06-22T08:30:00.000Z");
  Date.now = () => nowMs;
  delete process.env.PROFILE_SETTINGS_PATH;
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_PALACE_ORDERS: "0",
    AUTO_SUBMIT_MAIN_TASKS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "1",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?pearl-default-reserve-test=${Date.now()}`);
    const sync = makeSync({}, 0);
    sync.$usrTot.data.bag[1003] = 5;
    sync.pearlTot = {
      pearl: { recvDailyDate: new Date(nowMs).toISOString() },
      placeMap: { 1: { placeId: 1 } },
      recommendList: [7001],
    };
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(sync);
        if (iface === "gs.usr.heartTick") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", sync, 1);

    assert.equal(requestLog.some((item) => item.iface === "gs.pearlPlace.hire"), false);
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.match(statusJson.pearl.autoHandleRule, /greater than 5/);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle harvests flowers that become mature after watering in the same cycle", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-"));
  const oldEnv = { ...process.env };
  const settingsPath = writeCycleTestSettings(outDir, { experienceGuardThresholdPercent: 0 });
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?cycle-test=${Date.now()}`);
    const requestLog = [];
    const planted = { state: 1, flowerId: 23001, lvl: 2, nextTime: "2026-06-16T00:01:00.000Z", harvestCnt: 0 };
    const mature = { ...planted, state: 3, nextTime: "2026-06-16T00:00:00.000Z" };
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") {
          const seenWater = requestLog.some((item) => item.iface === "gs.usrLand.water");
          const seenPlant = requestLog.some((item) => item.iface === "gs.usrLand.plant");
          const seenHarvest = requestLog.some((item) => item.iface === "gs.usrLand.harvest");
          return raw(makeSync({ 1001: seenHarvest ? {} : seenWater ? mature : seenPlant ? planted : {} }, seenHarvest ? 1 : 0));
        }
        if (iface === "gs.usr.heartTick") {
          return raw({});
        }
        if (iface === "gs.usr.lazySync") {
          return raw({});
        }
        if (iface === "gs.usrLand.plant") {
          return raw(makeSync({ 1001: planted }));
        }
        if (iface === "gs.usrLand.water") {
          return raw(makeSync({ 1001: mature }));
        }
        if (iface === "gs.usrLand.harvest") {
          return raw({
            $usrTot: {
              itemAddChg: {
                itemMap: {
                  23001: 1,
                },
              },
            },
            usrLandTot: {
              chgLandMap: {
                [args.landId]: {},
              },
            },
          });
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", makeSync({ 1001: {} }), 1);

    assert.deepEqual(
      ifacesIgnoringLazySyncAndEnters(requestLog),
      [
        "gs.usrLand.refresh",
        "gs.usr.heartTick",
        "gs.usrLand.plant",
        "gs.usrLand.refresh",
        "gs.usrLand.water",
        "gs.usrLand.refresh",
        "gs.usrLand.harvest",
        "gs.usrLand.refresh",
      ],
    );
    assert.deepEqual(result.usrLandTot.usrLand.landMap[1001], {});
    assert.equal(result.$usrTot.data.bag[23001], 1);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle rechecks free speed-up after mid-cycle actions even without watering", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-mid-action-speedup-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const baseMs = Date.parse("2026-06-17T01:00:00.000Z");
  let nowMs = baseMs;
  Date.now = () => nowMs;
  const settingsPath = writeCycleTestSettings(outDir);
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_HANDLE_MATERIAL_SHOP: "1",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?mid-action-speedup-cycle-test=${Date.now()}`);
    const growing = {
      state: 2,
      flowerId: 23001,
      lvl: 2,
      nextTime: new Date(baseMs + 90_000).toISOString(),
      harvestCnt: 0,
    };
    const mature = {
      ...growing,
      state: 3,
      nextTime: new Date(baseMs + 45_000).toISOString(),
    };
    let currentSync = makeSync({ 1001: growing }, 0);
    currentSync.$usrTot.data.bag[7] = 0;
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.shopCultivate.enter") {
          nowMs = baseMs + 45_000;
          return raw({
            shopCultivate: {
              infoMap: {},
              bRecord: {},
            },
          });
        }
        if (iface === "gs.usrLand.speedUpFree") {
          currentSync = makeSync({ 1001: mature }, 0);
          currentSync.$usrTot.data.bag[7] = 0;
          return raw(currentSync);
        }
        if (iface === "gs.usrLand.harvest") {
          currentSync = makeSync({ 1001: {} }, 1);
          currentSync.$usrTot.data.bag[7] = 0;
          return raw({
            $usrTot: {
              itemAddChg: {
                itemMap: {
                  23001: 1,
                },
              },
            },
            usrLandTot: {
              chgLandMap: {
                [args.landId]: {},
              },
            },
          });
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1);

    assert.deepEqual(
      ifacesIgnoringLazySyncAndEnters(requestLog),
      [
        "gs.usrLand.refresh",
        "gs.usr.heartTick",
        "gs.shopCultivate.enter",
        "gs.usrLand.speedUpFree",
        "gs.usrLand.refresh",
        "gs.usrLand.harvest",
        "gs.usrLand.refresh",
      ],
    );
    assert.deepEqual(result.usrLandTot.usrLand.landMap[1001], {});
    assert.equal(result.$usrTot.data.bag[23001], 1);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.speedUpFree, true);
    assert.equal(statusJson.summary.harvestedCount, 1);
    assert.equal(statusJson.summary.postWaterSpeedUpFree, true);
    assert.equal(statusJson.summary.postWaterHarvestedCount, 1);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
