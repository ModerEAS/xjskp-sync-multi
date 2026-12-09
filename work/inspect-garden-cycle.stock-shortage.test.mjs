import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { ITEM_IDS } from "./garden-state.mjs";

import {
  EXPECTED_DEFAULT_RACK_ART_ID,
  EXPECTED_DEFAULT_RACK_VASE_ID,
  VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
  assignCycleEnv,
  ifacesIgnoringLazySyncAndEnters,
  makeSync,
  raw,
  withDefaultExperienceLazySync,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：库存不足清理与水滴钳制。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle clears local flower stock when rack make reports item shortage", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-flower-rack-make-shortage-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const settingsPath = path.join(outDir, "profile-settings.json");
  Date.now = () => nowMs;
  fs.writeFileSync(settingsPath, JSON.stringify({
    flowerRackTargetArtId: EXPECTED_DEFAULT_RACK_ART_ID,
    // 只验证花架动作序列：视频/分享奖励默认开启，这里显式关掉，见 VIDEO_REWARDS_OFF_FOR_CYCLE_TEST。
    ...VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
  }), "utf8");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    FLOWER_RACK_SETTINGS_PATH: settingsPath,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?flower-rack-make-shortage-test=${Date.now()}`);
    const rackMap = Object.fromEntries(Array.from({ length: 6 }, (_, idx) => {
      const rackId = idx + 1;
      return [rackId, { rackId }];
    }));
    const sync = {
      ...makeSync({}, 0),
      videoDouble: {
        eTime: new Date(nowMs + 10 * 60 * 1000).toISOString(),
      },
      flowerRackTot: {
        flowerRackMap: rackMap,
      },
    };
    Object.assign(sync.$usrTot.data.bag, {
      [EXPECTED_DEFAULT_RACK_ART_ID]: 60,
      [EXPECTED_DEFAULT_RACK_VASE_ID]: 12,
      23126: 12,
      23104: 12,
      23105: 12,
    });

    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(sync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.flowerArt.makeFlowerArt") {
          return {
            m: {
              code: 301,
              param: { iid: 23105 },
            },
          };
        }
        if (iface === "gs.flowerRack.sell") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", sync, 1);

    assert.deepEqual(
      ifacesIgnoringLazySyncAndEnters(requestLog),
      [
        "gs.usrLand.refresh",
        "gs.usr.heartTick",
        "gs.flowerArt.makeFlowerArt",
      ],
    );
    assert.equal(result.$usrTot.data.bag[23105], 0);
    assert.equal(requestLog.some((item) => item.iface === "gs.flowerRack.sell"), false);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle clears local rack art stock when sell reports item shortage", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-flower-rack-sell-shortage-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const settingsPath = path.join(outDir, "profile-settings.json");
  Date.now = () => nowMs;
  fs.writeFileSync(settingsPath, JSON.stringify({
    flowerRackTargetArtId: EXPECTED_DEFAULT_RACK_ART_ID,
    // 只验证花架动作序列：视频/分享奖励默认开启，这里显式关掉，见 VIDEO_REWARDS_OFF_FOR_CYCLE_TEST。
    ...VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
  }), "utf8");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    FLOWER_RACK_SETTINGS_PATH: settingsPath,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?flower-rack-sell-shortage-test=${Date.now()}`);
    const rackMap = Object.fromEntries(Array.from({ length: 6 }, (_, idx) => {
      const rackId = idx + 1;
      return [rackId, { rackId }];
    }));
    const sync = {
      ...makeSync({}, 0),
      videoDouble: {
        eTime: new Date(nowMs + 10 * 60 * 1000).toISOString(),
      },
      flowerRackTot: {
        flowerRackMap: rackMap,
      },
    };
    sync.$usrTot.data.bag[EXPECTED_DEFAULT_RACK_ART_ID] = 72;

    let sellCount = 0;
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(sync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.flowerRack.sellOneKey") {
          sellCount += 1;
          if (sellCount === 1) {
            return {
              m: {
                code: 301,
                param: { iid: EXPECTED_DEFAULT_RACK_ART_ID },
              },
            };
          }
          return raw({
            flowerRackTot: {
              flowerRackMap: Object.fromEntries(
                Object.entries(args.sellMap).map(([id, pair]) => [id, {
                  rackId: Number(id),
                  iid: pair[0],
                  num: pair[1],
                  sellStartTime: new Date(nowMs).toISOString(),
                }]),
              ),
            },
          });
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", sync, 1);

    assert.equal(requestLog.filter((item) => item.iface === "gs.flowerRack.sellOneKey").length, 1);
    assert.equal(result.$usrTot.data.bag[EXPECTED_DEFAULT_RACK_ART_ID], 0);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle ignores implausible oi.bd water zero from per-land watering responses", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-water-oi-bd-zero-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-06-17T01:00:00.000Z");
  Date.now = () => nowMs;
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_PALACE_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_HANDLE_MATERIAL_SHOP: "0",
    AUTO_SUBMIT_MAIN_TASKS: "0",
    AUTO_HANDLE_FML_LAND: "0",
    AUTO_SPEEDUP_FREE: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?water-oi-bd-zero-cycle-test=${Date.now()}`);
    const seeded = { state: 1, flowerId: 23001, lvl: 2, nextTime: "2026-06-17T01:20:00.000Z", harvestCnt: 0 };
    const growing = { ...seeded, state: 2 };
    const landMap = Object.fromEntries(
      Array.from({ length: 16 }, (_, index) => [String(1001 + index), { ...seeded }]),
    );
    const sync = {
      $usrTot: {
        data: {
          lvl: 40,
          lvlExp: 1000000,
          nextExp: 10000000,
          cTime: "2026-06-16T09:00:00.000Z",
          bag: {
            7: 35,
            23001: 16,
          },
          itemExtMap: {
            7: {
              lems: nowMs - 6 * 120000,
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
          landMap,
        },
      },
    };
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") {
          return raw(sync);
        }
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.usrLand.water") {
          landMap[args.landId] = { ...growing };
          return raw({
            $usrTot: {
              oi: {
                bd: {
                  7: 0,
                },
              },
            },
            usrLandTot: {
              usrLand: {
                landMap: {
                  [args.landId]: landMap[args.landId],
                },
              },
            },
          });
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await runGardenCycle(ws, "test-token", sync, 1);

    assert.equal(
      requestLog.filter((entry) => entry.iface === "gs.usrLand.water").length,
      16,
    );
    assert.equal(result.$usrTot.data.bag[ITEM_IDS.WATER_DROP], 25);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.waterDropText, "25/65");
    assert.equal(statusJson.summary.waterDropWateredCount, 16);
    assert.equal(statusJson.summary.waterDropFlowText, "浇水前 41/65，自然恢复 6；本轮自动浇水消耗 16；结束 25/65");
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle waters from client-side restore when a server baseline exists", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-water-restored-refresh-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-06-17T01:10:00.000Z");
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?water-restored-refresh-cycle-test=${Date.now()}`);
    const seeded = { state: 1, flowerId: 23001, lvl: 2, nextTime: "2026-06-17T01:40:00.000Z", harvestCnt: 0 };
    const growing = { ...seeded, state: 2 };
    let landMap = {
      1001: seeded,
      1002: seeded,
    };
    const makeSync = (bagWater, lems) => ({
      $usrTot: {
        data: {
          cTime: "2026-06-16T09:00:00.000Z",
          bag: {
            7: bagWater,
            23001: 2,
          },
          itemExtMap: {
            7: {
              lems,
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
    let currentSync = makeSync(0, nowMs - 16 * 120000);
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw(currentSync);
        if (iface === "gs.usrLand.water") {
          landMap[args.landId] = growing;
          currentSync = makeSync(0, nowMs);
          return raw(currentSync);
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1);

    assert.deepEqual(
      requestLog
        .filter((entry) => entry.iface === "gs.usrLand.water")
        .map((entry) => entry.args),
      [{ landId: 1001 }, { landId: 1002 }],
    );
    assert.equal(result.$usrTot.data.bag[7], 0);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.waterDropText, "0/65");
    assert.equal(statusJson.summary.waterDropWateredCount, 2);
    assert.equal(statusJson.waterDecision.waterDropTrust, "authoritative");
    assert.equal(statusJson.waterDecision.serverWaterDropCount, 16);
    assert.equal(statusJson.waterDecision.decisionWaterDropCount, 16);
    assert.equal(statusJson.waterDecision.reason, "seeded-water-enough");
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
