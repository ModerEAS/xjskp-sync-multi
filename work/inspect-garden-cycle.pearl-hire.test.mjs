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

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：珍珠雇佣候选人重试。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle hires one world recommended player for an idle pearl place", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-pearl-hire-"));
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?pearl-hire-cycle-test=${Date.now()}`);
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
              recommendList: [7001, 7002],
              recommendUserMap: {
                7001: {
                  nickName: "小花匠",
                },
              },
              otherHireMap: {},
            },
          });
        }
        if (iface === "gs.pearl.getHireStateByUids") {
          assert.deepEqual(args, { uids: [7001, 7002] });
          return raw({
            pearlTot: {
              otherHireMap: {},
            },
          });
        }
        if (iface === "gs.pearlPlace.hire") {
          assert.deepEqual(args, { placeId: 1, dstUid: 7001 });
          return raw({
            pearlTot: {
              placeMap: {
                1: {
                  placeId: 1,
                  laborUid: 7001,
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
        "gs.pearl.recvDailyFree",
        "gs.pearl.getRecommendList",
        "gs.pearl.getHireStateByUids",
        "gs.pearlPlace.hire",
      ],
    );
    assert.equal(result.pearlTot.placeMap[1].laborUid, 7001);
    assert.equal(result.$usrTot.data.bag[9001], 7);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.pearlHireCount, 1);
    assert.equal(statusJson.pearl.hireSource, "worldRecommend");
    const pearlRow = statusJson.pearl.placeRows[0];
    assert.ok(!JSON.stringify(pearlRow).includes("小花匠"), "status artifact must not leak the player nickname");
    assert.ok(!JSON.stringify(pearlRow).includes("7001"), "status artifact must not leak the player uid");
    assert.equal(pearlRow.laborNickname, "玩家****");
    assert.equal(pearlRow.laborDisplayText, "玩家****");
    assert.equal(typeof pearlRow.canRecvNum, "number");
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle retries the next pearl candidate in the same place after an amulet block", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-pearl-amulet-"));
  const settingsPath = cycleTestSettingsPath(outDir);
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-06-16T02:30:00.000Z");
  Date.now = () => nowMs;
  fs.writeFileSync(settingsPath, JSON.stringify({ pearlHireItemReserveCount: 6 }), "utf8");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "1",
    PEARL_MAX_HIRES_PER_CYCLE: "2",
    PEARL_HIRE_ITEM_ID: "9001",
    PEARL_HIRE_TIME_SECONDS: "3600",
    PEARL_GATHER_CD_SECONDS: "600",
    PEARL_REST_TIME_SECONDS: "1800",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?pearl-amulet-retry=${Date.now()}`);
    const requestLog = [];
    const baseSync = {
      ...makeSync({}, 0),
      $usrTot: {
        data: {
          lvl: 40,
          lvlExp: 1000000,
          nextExp: 10000000,
          bag: {
            7: 99,
            23001: 0,
            9001: 8,
          },
        },
      },
      pearlTot: {
        pearl: {
          recvDailyDate: "2026-06-16T00:00:00.000Z",
        },
        placeMap: {
          1: {
            placeId: 1,
          },
        },
        recommendList: [],
        otherHireMap: {},
      },
    };
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(baseSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.pearl.getRecommendList") {
          return raw({
            pearlTot: {
              recommendList: [7001, 7002],
              otherHireMap: {},
            },
          });
        }
        if (iface === "gs.pearl.getHireStateByUids") {
          assert.deepEqual(args, { uids: [7001, 7002] });
          return raw({
            pearlTot: {
              otherHireMap: {},
            },
          });
        }
        if (iface === "gs.pearlPlace.hire") {
          const hireAttempt = requestLog.filter((item) => item.iface === iface).length;
          if (hireAttempt === 1) {
            assert.deepEqual(args, { placeId: 1, dstUid: 7001 });
            return raw({
              $ext: {
                iv: 1,
              },
            });
          }
          assert.deepEqual(args, { placeId: 1, dstUid: 7002 });
          return raw({
            pearlTot: {
              placeMap: {
                1: {
                  placeId: 1,
                  laborUid: 7002,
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

    const pearlHireDoneLogs = [];
    const originalConsoleLog = console.log;
    let result;
    try {
      console.log = (message) => {
        try {
          const entry = JSON.parse(String(message));
          if (entry?.step === "pearlHireDone") pearlHireDoneLogs.push(entry);
        } catch {
          // Ignore non-JSON logs emitted by unrelated cycle steps.
        }
      };
      result = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", baseSync, 1);
    } finally {
      console.log = originalConsoleLog;
    }
    const hireRequests = requestLog.filter((item) => item.iface === "gs.pearlPlace.hire");

    assert.deepEqual(hireRequests.map((item) => item.args), [
      { placeId: 1, dstUid: 7001 },
      { placeId: 1, dstUid: 7002 },
    ]);
    assert.equal(result.pearlTot.placeMap[1].laborUid, 7002);
    assert.equal(result.$usrTot.data.bag[9001], 6);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.pearlHireCount, 1);
    assert.deepEqual(
      pearlHireDoneLogs.map((entry) => entry.outcome),
      ["amulet-blocked", "hired"],
    );
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
