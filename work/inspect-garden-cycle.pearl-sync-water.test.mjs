import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
  assignCycleEnv,
  ifacesIgnoringLazySyncAndEnters,
  makeSync,
  raw,
  withDefaultExperienceLazySync,
  cycleTestSettingsPath,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：珍珠状态刷新与浇水前水量记录。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle refreshes pearl state when login sync has no pearlTot", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-pearl-refresh-"));
  const settingsPath = cycleTestSettingsPath(outDir);
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-06-16T02:30:00.000Z");
  Date.now = () => nowMs;
  fs.writeFileSync(settingsPath, JSON.stringify({ ...VIDEO_REWARDS_OFF_FOR_CYCLE_TEST, pearlHireItemReserveCount: 6 }), "utf8");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_PEARL: "1",
    PEARL_MAX_HIRES_PER_CYCLE: "1",
    PEARL_HIRE_ITEM_ID: "9001",
    PEARL_HIRE_TIME_SECONDS: "3600",
    PEARL_GATHER_CD_SECONDS: "600",
    PEARL_REST_TIME_SECONDS: "1800",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?pearl-refresh-cycle-test=${Date.now()}`);
    const requestLog = [];
    const baseSync = {
      ...makeSync({}, 0),
      $usrTot: {
        data: {
          bag: {
            7: 99,
            23001: 0,
            9001: 6,
          },
        },
      },
    };
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(baseSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") {
          return raw({
            $usrTot: {
              data: {
                bag: {
                  9001: 8,
                },
              },
            },
          });
        }
        if (iface === "gs.pearl.refresh") {
          return raw({
            pearlTot: {
              pearl: {
                recvDailyDate: "2026-06-15T00:00:00.000Z",
              },
              placeMap: {
                1: {
                  placeId: 1,
                },
              },
              recommendList: [],
              otherHireMap: {},
            },
          });
        }
        if (iface === "gs.pearl.recvDailyFree") {
          return raw({
            $usrTot: {
              itemAddChg: {
                itemMap: {
                  9001: 2,
                },
              },
            },
            pearlTot: {
              pearl: {
                recvDailyDate: "2026-06-16T02:30:00.000Z",
              },
            },
          });
        }
        if (iface === "gs.pearl.getRecommendList") {
          return raw({
            pearlTot: {
              recommendList: [8001],
              otherHireMap: {},
            },
          });
        }
        if (iface === "gs.pearl.getHireStateByUids") {
          assert.deepEqual(args, { uids: [8001] });
          return raw({
            pearlTot: {
              otherHireMap: {},
            },
          });
        }
        if (iface === "gs.pearlPlace.hire") {
          assert.deepEqual(args, { placeId: 1, dstUid: 8001 });
          return raw({
            pearlTot: {
              placeMap: {
                1: {
                  placeId: 1,
                  laborUid: 8001,
                  laborEndTime: "2026-06-16T03:30:00.000Z",
                  everyMakeNum: 2,
                  recvCnt: 0,
                  surplusRecvNum: 0,
                },
              },
            },
          });
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", baseSync, 1);

    assert.deepEqual(
      ifacesIgnoringLazySyncAndEnters(requestLog),
      [
        "gs.usrLand.refresh",
        "gs.usr.heartTick",
        "gs.pearl.refresh",
        "gs.pearl.recvDailyFree",
        "gs.pearl.getRecommendList",
        "gs.pearl.getHireStateByUids",
        "gs.pearlPlace.hire",
      ],
    );
    assert.equal(result.pearlTot.placeMap[1].laborUid, 8001);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle records water restored before auto watering consumes it", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-water-flow-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-06-16T10:10:00.000Z");
  Date.now = () => nowMs;
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?water-flow-cycle-test=${Date.now()}`);
    const seeded = { state: 1, flowerId: 23001, lvl: 2, nextTime: "2026-06-16T10:40:00.000Z", harvestCnt: 0 };
    const growing = { ...seeded, state: 2 };
    let landMap = {
      1001: seeded,
      1002: seeded,
    };
    let waterBase = 8;
    let waterLems = Date.parse("2026-06-16T10:06:00.000Z");
    let displayedWater = 10;
    const buildSync = () => ({
      $usrTot: {
        data: {
          cTime: "2026-06-16T09:00:00.000Z",
          bag: {
            7: waterBase,
            23001: 2,
          },
          itemExtMap: {
            7: {
              lems: waterLems,
              cd: 120000,
              resetNum: 65,
            },
          },
        },
      },
      cultivateTot: {
        cultivateMap: {
          23001: {
            flowerId: 23001,
            lvl: 2,
            cTime: "2026-06-16T00:00:00.000Z",
          },
        },
      },
      usrLandTot: {
        usrLand: {
          landMap: { ...landMap },
        },
      },
    });
    let currentSync = buildSync();
    const ws = {
      async request(iface, args) {
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw(currentSync);
        if (iface === "gs.usrLand.water") {
          landMap[args.landId] = growing;
          displayedWater -= 1;
          waterBase = displayedWater;
          waterLems = nowMs;
          currentSync = buildSync();
          return raw(currentSync);
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.waterDropText, "8/65");
    assert.equal(statusJson.summary.waterDropFlowText, "浇水前 10/65，自然恢复 2；本轮自动浇水消耗 2；结束 8/65");
    assert.deepEqual(
      {
        before: statusJson.summary.waterDropBeforeWaterText,
        after: statusJson.summary.waterDropText,
        watered: statusJson.summary.waterDropWateredCount,
        serverWaterDropCount: statusJson.waterDecision.serverWaterDropCount,
        decisionWaterDropCount: statusJson.waterDecision.decisionWaterDropCount,
        restored: statusJson.summary.waterDropRestoredBeforeWater,
      },
      {
        before: "10/65",
        after: "8/65",
        watered: 2,
        serverWaterDropCount: 10,
        decisionWaterDropCount: 10,
        restored: 2,
      },
    );
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
