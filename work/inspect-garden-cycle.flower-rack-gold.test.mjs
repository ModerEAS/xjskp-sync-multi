import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { ITEM_IDS } from "./garden-state.mjs";
import { TARGET_FLOWER_RACK_ART_ID } from "./flower-rack-state.mjs";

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
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：花架金币收集与双倍金币。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle claims the double gold buff (shareId 11) before rack gold is collected", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-double-gold-order-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const settingsPath = path.join(outDir, "profile-settings.json");
  Date.now = () => nowMs;
  // 只开「看视频双倍金币」一项，其余 6 项视频奖励显式关闭，保证只多发 1 次 gs.usr.share。
  fs.writeFileSync(settingsPath, JSON.stringify({
    flowerRackTargetArtId: EXPECTED_DEFAULT_RACK_ART_ID,
    ...VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
    claimDoubleGoldVideo: true,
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?double-gold-order-test=${Date.now()}`);
    const matureStart = new Date(nowMs - (12 * 240 + 60) * 1000).toISOString();
    const rackMap = Object.fromEntries(Array.from({ length: 1 }, (_, idx) => [
      idx + 1,
      {
        rackId: idx + 1,
        iid: 300101,
        num: 12,
        sellStartTime: matureStart,
      },
    ]));
    const sync = {
      ...makeSync({}, 0),
      videoDouble: { eTime: new Date(nowMs + 10 * 60 * 1000).toISOString() },
      flowerRackTot: { flowerRackMap: rackMap },
    };
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(sync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        // 双倍金币 buff 领取：返回带 videoDouble 的同步增量
        if (iface === "gs.usr.share") {
          return raw({ videoDouble: { eTime: new Date(nowMs + 4 * 60 * 60 * 1000).toISOString() } });
        }
        if (iface === "gs.flowerRack.recvSellMoney") {
          return raw({
            flowerRackTot: { flowerRackMap: { [args.rackId]: { rackId: args.rackId } } },
            $usrTot: { itemAddChg: { itemMap: { [ITEM_IDS.GOLD]: 120 } } },
          });
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", sync, 1);

    const shareIndex = requestLog.findIndex(
      (entry) => entry.iface === "gs.usr.share" && entry.args?.shareId === 11,
    );
    const firstRecvIndex = requestLog.findIndex(
      (entry) => entry.iface === "gs.flowerRack.recvSellMoney",
    );
    assert.notEqual(shareIndex, -1, "expected shareId 11 to be claimed this cycle");
    assert.notEqual(firstRecvIndex, -1, "expected rack gold collection this cycle");
    // 顺序护栏：双倍金币 buff 必须先于花架收取，否则同一轮收取会从 2 倍掉到 1 倍。
    assert.ok(
      shareIndex < firstRecvIndex,
      `shareId 11 (${shareIndex}) must be claimed before rack recvSellMoney (${firstRecvIndex})`,
    );
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle collects mature flower rack gold and shelves default Danqing porcelain vase art", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-flower-rack-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const settingsPath = path.join(outDir, "profile-settings.json");
  Date.now = () => nowMs;
  fs.writeFileSync(settingsPath, JSON.stringify({
    flowerRackTargetArtId: EXPECTED_DEFAULT_RACK_ART_ID,
    // 本用例只验证花架动作序列：把 7 项视频/分享奖励显式关掉（默认是开启的），
    // 否则同一轮会先发 5 次 gs.usr.share + 礼包 enter，与本用例无关。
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?flower-rack-cycle-test=${Date.now()}`);
    const matureStart = new Date(nowMs - (12 * 240 + 60) * 1000).toISOString();
    const rackMap = Object.fromEntries(Array.from({ length: 6 }, (_, idx) => {
      const rackId = idx + 1;
      return [rackId, {
        rackId,
        iid: 300101,
        num: 12,
        sellStartTime: matureStart,
      }];
    }));
    const sync = {
      ...makeSync({}, 0),
      $flowerRackRecommendations: [{
        artId: EXPECTED_DEFAULT_RACK_ART_ID,
        label: "301722(丹青瓷瓶+轻紫大花葱+蓝叶苏铁+粉鹤芋)",
        vaseId: EXPECTED_DEFAULT_RACK_VASE_ID,
        vaseName: "丹青瓷瓶",
        flowerIds: EXPECTED_DEFAULT_RACK_FLOWER_IDS,
        flowers: [],
        salePrice: 872,
      }],
      videoDouble: {
        eTime: new Date(nowMs + 10 * 60 * 1000).toISOString(),
      },
      flowerRackTot: {
        flowerRackMap: rackMap,
      },
    };
    sync.$usrTot.data.bag[EXPECTED_DEFAULT_RACK_ART_ID] = 72;

    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(sync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.flowerRack.recvSellMoney") {
          return raw({
            flowerRackTot: {
              flowerRackMap: {
                [args.rackId]: { rackId: args.rackId },
              },
            },
            $usrTot: {
              itemAddChg: {
                itemMap: {
                  [ITEM_IDS.GOLD]: 120,
                },
              },
            },
          });
        }
        if (iface === "gs.flowerRack.sellOneKey") {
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
            $usrTot: {
              itemAddChg: {
                itemMap: {
                  [EXPECTED_DEFAULT_RACK_ART_ID]: -Object.values(args.sellMap).reduce((sum, pair) => sum + pair[1], 0),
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
        "gs.flowerRack.recvSellMoney",
        "gs.flowerRack.recvSellMoney",
        "gs.flowerRack.recvSellMoney",
        "gs.flowerRack.recvSellMoney",
        "gs.flowerRack.recvSellMoney",
        "gs.flowerRack.recvSellMoney",
        "gs.flowerRack.sellOneKey",
      ],
    );
    assert.deepEqual(requestLog.filter((item) => item.iface === "gs.flowerRack.sellOneKey").map((item) => item.args), [
      { sellMap: {
        1: [EXPECTED_DEFAULT_RACK_ART_ID, 12],
        2: [EXPECTED_DEFAULT_RACK_ART_ID, 12],
        3: [EXPECTED_DEFAULT_RACK_ART_ID, 12],
        4: [EXPECTED_DEFAULT_RACK_ART_ID, 12],
        5: [EXPECTED_DEFAULT_RACK_ART_ID, 12],
        6: [EXPECTED_DEFAULT_RACK_ART_ID, 12],
      } },
    ]);
    assert.equal(TARGET_FLOWER_RACK_ART_ID, EXPECTED_DEFAULT_RACK_ART_ID);
    assert.equal(result.$usrTot.data.bag[EXPECTED_DEFAULT_RACK_ART_ID], 0);
    assert.equal(result.flowerRackTot.flowerRackMap[6].iid, EXPECTED_DEFAULT_RACK_ART_ID);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.flowerRackActionCount, 12);
    assert.equal(statusJson.summary.flowerRackGoldReceivedCount, 6);
    assert.equal(statusJson.summary.flowerRackShelvedCount, 6);
    assert.equal(statusJson.flowerRack.targetArt.artId, EXPECTED_DEFAULT_RACK_ART_ID);
    assert.deepEqual(statusJson.flowerRack.recommendedArts, sync.$flowerRackRecommendations);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle makes missing rack flower art and waits for inventory sync before shelving", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-flower-rack-make-"));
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?flower-rack-make-cycle-test=${Date.now()}`);
    const matureStart = new Date(nowMs - (12 * 240 + 60) * 1000).toISOString();
    const rackMap = Object.fromEntries(Array.from({ length: 6 }, (_, idx) => {
      const rackId = idx + 1;
      return [rackId, {
        rackId,
        iid: 300101,
        num: 12,
        sellStartTime: matureStart,
      }];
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
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.flowerRack.recvSellMoney") {
          return raw({
            flowerRackTot: {
              flowerRackMap: {
                [args.rackId]: { rackId: args.rackId },
              },
            },
            $usrTot: {
              itemAddChg: {
                itemMap: {
                  [ITEM_IDS.GOLD]: 120,
                },
              },
            },
          });
        }
        if (iface === "gs.flowerArt.makeFlowerArt") {
          assert.deepEqual(args, {
            vaseId: EXPECTED_DEFAULT_RACK_VASE_ID,
            flowersIds: EXPECTED_DEFAULT_RACK_FLOWER_IDS,
            num: 12,
          });
          return raw({
            $usrTot: {
              itemAddChg: {
                itemMap: {
                  [EXPECTED_DEFAULT_RACK_ART_ID]: 12,
                  [EXPECTED_DEFAULT_RACK_VASE_ID]: -12,
                  23126: -12,
                  23104: -12,
                  23105: -12,
                },
              },
            },
          });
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
            $usrTot: {
              itemAddChg: {
                itemMap: {
                  [args.iid]: -args.num,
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
        "gs.flowerRack.recvSellMoney",
        "gs.flowerRack.recvSellMoney",
        "gs.flowerRack.recvSellMoney",
        "gs.flowerRack.recvSellMoney",
        "gs.flowerRack.recvSellMoney",
        "gs.flowerRack.recvSellMoney",
        "gs.flowerArt.makeFlowerArt",
      ],
    );
    assert.equal(requestLog.some((item) => item.iface === "gs.flowerRack.sell"), false);
    assert.equal(result.$usrTot.data.bag[EXPECTED_DEFAULT_RACK_VASE_ID], 0);
    assert.equal(result.$usrTot.data.bag[23126], 0);
    assert.equal(result.$usrTot.data.bag[23104], 0);
    assert.equal(result.$usrTot.data.bag[23105], 0);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.flowerRackGoldReceivedCount, 6);
    assert.equal(statusJson.summary.flowerRackMakeActionCount, 1);
    assert.equal(statusJson.summary.flowerRackMadeCount, 12);
    assert.equal(statusJson.summary.flowerRackShelvedCount, 0);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
