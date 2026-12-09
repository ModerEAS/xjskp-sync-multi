import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { ITEM_IDS } from "./garden-state.mjs";

import {
  EXPECTED_DEFAULT_RACK_ART_ID,
  EXPECTED_DEFAULT_RACK_FLOWER_IDS,
  EXPECTED_DEFAULT_RACK_VASE_ID,
  VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
  assignCycleEnv,
  ifacesIgnoringLazySyncAndEnters,
  makeSync,
  raw,
  withDefaultExperienceLazySync,
  cycleTestSettingsPath,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：花架花材制作与库存同步。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle does not use unconfirmed rack flower art inventory when make response omits item deltas", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-flower-rack-local-items-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const settingsPath = cycleTestSettingsPath(outDir);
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?flower-rack-local-items-test=${Date.now()}`);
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
      [EXPECTED_DEFAULT_RACK_ART_ID]: 27,
      [EXPECTED_DEFAULT_RACK_VASE_ID]: 0,
      23126: 45,
      23104: 45,
      23105: 45,
    });

    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(sync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.flowerArt.makeFlowerArt") {
          assert.deepEqual(args, {
            vaseId: EXPECTED_DEFAULT_RACK_VASE_ID,
            flowersIds: EXPECTED_DEFAULT_RACK_FLOWER_IDS,
            num: 45,
          });
          return raw({});
        }
        if (iface === "gs.flowerRack.sell") {
          return raw({
            flowerRackTot: {
              flowerRackMap: {
                [args.rackId]: {
                  rackId: args.rackId,
                  iid: args.iid,
                  num: args.num,
                  sellStartTime: new Date(nowMs).toISOString(),
                },
              },
            },
          });
        }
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
    assert.equal(requestLog.some((item) => item.iface === "gs.flowerRack.sell"), false);
    assert.equal(result.$usrTot.data.bag[EXPECTED_DEFAULT_RACK_ART_ID], 27);
    assert.equal(result.$usrTot.data.bag[23126], 0);
    assert.equal(result.$usrTot.data.bag[23104], 0);
    assert.equal(result.$usrTot.data.bag[23105], 0);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.flowerRack.targetArt.have, 27);
    assert.equal(statusJson.summary.flowerRackMakeActionCount, 1);
    assert.equal(statusJson.summary.flowerRackShelvedCount, 0);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle locally deducts logged water drops when water response keeps stale bag value", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-water-stale-bag-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-06-17T00:40:00.000Z");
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?water-stale-bag-cycle-test=${Date.now()}`);
    const seeded = { state: 1, flowerId: 23001, lvl: 2, nextTime: "2026-06-17T01:10:00.000Z", harvestCnt: 0 };
    const growing = { ...seeded, state: 2 };
    let currentSync = {
      $usrTot: {
        data: {
          cTime: "2026-06-16T09:00:00.000Z",
          bag: {
            7: 181,
            23001: 2,
          },
          itemExtMap: {
            7: {
              lems: Date.parse("2026-06-17T00:30:00.000Z"),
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
          landMap: {
            1001: seeded,
            1002: seeded,
          },
        },
      },
    };
    let landMap = {
      1001: seeded,
      1002: seeded,
    };
    const staleWaterAfterSync = () => ({
      ...currentSync,
      $usrTot: {
        data: {
          ...currentSync.$usrTot.data,
          bag: {
            7: 181,
            23001: 2,
          },
          itemExtMap: {
            7: {
              lems: nowMs,
              cd: 120000,
              resetNum: 65,
            },
          },
        },
      },
      usrLandTot: {
        usrLand: {
          landMap: { ...landMap },
        },
      },
    });
    const ws = {
      async request(iface, args) {
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usrLand.water") {
          landMap[args.landId] = growing;
          currentSync = staleWaterAfterSync();
          return raw(currentSync);
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(result.$usrTot.data.bag[7], 179);
    assert.equal(statusJson.summary.waterDropText, "179/65");
    assert.equal(statusJson.summary.waterDropFlowText, "浇水前 181/65，自然恢复 0；本轮自动浇水消耗 2；结束 179/65");
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle follows lower server water count from watering responses", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-water-server-count-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-06-17T00:45:00.000Z");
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?water-server-count-cycle-test=${Date.now()}`);
    const seeded = { state: 1, flowerId: 23001, lvl: 2, nextTime: "2026-06-17T01:10:00.000Z", harvestCnt: 0 };
    const growing = { ...seeded, state: 2 };
    let waterDrops = 10;
    let landMap = {
      1001: seeded,
      1002: seeded,
    };
    const makeCurrentSync = () => {
      const sync = makeSync({ ...landMap }, 2);
      sync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = waterDrops;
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
        if (iface === "gs.usrLand.water") {
          landMap[args.landId] = growing;
          waterDrops = args.landId === 1001 ? 6 : 5;
          currentSync = makeCurrentSync();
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
    assert.equal(result.$usrTot.data.bag[ITEM_IDS.WATER_DROP], 5);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.waterDropText, "5/65");
    assert.equal(statusJson.summary.waterDropWateredCount, 2);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
