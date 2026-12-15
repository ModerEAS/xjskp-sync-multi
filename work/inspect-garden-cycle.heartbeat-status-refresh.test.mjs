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
  cycleTestSettingsPath,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：心跳状态刷新文档。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("waitWithOnlineHeartTick syncs fresh status documents every five seconds without running cycle actions", async () => {
  const oldEnv = { ...process.env };
  const oldLog = console.log;
  const logLines = [];
  assignCycleEnv({
    ONLINE_HEART_TICK_INTERVAL_SECONDS: "60",
    AUTO_SUBMIT_SPECIAL_ORDERS: "1",
    AUTO_HANDLE_TEAM_ORDERS: "1",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "1",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "1",
    AUTO_HANDLE_PEARL: "1",
    AUTO_HANDLE_FML_LAND: "1",
  });
  console.log = (line = "") => {
    logLines.push(String(line));
  };

  try {
    const { waitWithOnlineHeartTick } = await import(`./inspect-garden-dryrun.mjs?status-refresh-wait-test=${Date.now()}`);
    const startMs = Date.parse("2026-06-17T07:00:00.000Z");
    let nowMs = startMs;
    const requestLog = [];
    const statusWrites = [];
    const sync = makeSync({}, 0);
    const refreshedWaterDrops = [101, 102, 103];
    const refreshedFmlMatureCounts = [1, 2, 3];
    const ws = {
      async request(iface) {
        requestLog.push(iface);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") {
          return raw({
            $usrTot: {
              data: {
                bag: {
                  [ITEM_IDS.WATER_DROP]: refreshedWaterDrops.shift(),
                },
              },
            },
          });
        }
        if (iface === "gs.usrLand.refresh") return raw({});
        if (iface === "gs.fml.enter") {
          return raw({
            fmlTot: {
              fmlLand: {
                landMap: {
                  601: {
                    flwId: 23001,
                    lvl: 2,
                    matureFlwCnt: refreshedFmlMatureCounts.shift(),
                  },
                },
              },
            },
          });
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await waitWithOnlineHeartTick(ws, "test-token", sync, 16_000, {
      cycle: 7,
      nowFn: () => nowMs,
      waitFn: async (ms) => {
        nowMs += ms;
      },
      authoritativeSnapshotIntervalMs: 5_000,
      statusWriter: (syncValue, context) => {
        statusWrites.push({
          atMs: nowMs,
          step: context.step,
          cycle: context.cycle,
          log: context.log,
          statusMode: context.statusMode,
          waterDrop: syncValue.$usrTot.data.bag[ITEM_IDS.WATER_DROP],
          fmlMatureCount: syncValue.fmlTot?.fmlLand?.landMap?.[601]?.matureFlwCnt,
        });
      },
    });

    assert.deepEqual(requestLog.filter((iface) => iface !== "gs.usr.lazySync"), [
      "gs.usr.heartTick",
      "gs.usrLand.refresh",
      "gs.fml.enter",
      "gs.usrLand.refresh",
      "gs.fml.enter",
      "gs.usrLand.refresh",
      "gs.fml.enter",
    ]);
    assert.deepEqual(statusWrites.map((item) => item.atMs - startMs), [5000, 10000, 15000]);
    assert.deepEqual(statusWrites.map((item) => item.waterDrop), [101, 102, 103]);
    assert.deepEqual(statusWrites.map((item) => item.fmlMatureCount), [1, 2, 3]);
    assert.deepEqual(statusWrites.map((item) => item.step), [
      "loopStatusRefresh",
      "loopStatusRefresh",
      "loopStatusRefresh",
    ]);
    assert.deepEqual(statusWrites.map((item) => item.cycle), [7, 7, 7]);
    assert.deepEqual(statusWrites.map((item) => item.log), [false, false, false]);
    assert.deepEqual(statusWrites.map((item) => item.statusMode), [
      "loop-refresh",
      "loop-refresh",
      "loop-refresh",
    ]);

    const fmlLogs = logLines
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter((entry) => entry?.step === "fmlLandStatusRefresh");
    assert.equal(fmlLogs.length, 3);
    assert.deepEqual(fmlLogs.map((entry) => entry.rows[0].matureFlwCnt), [1, 2, 3]);
    assert.deepEqual(fmlLogs[0].rows[0], {
      landId: 601,
      flowerId: 23001,
      lvl: 2,
      matureFlwCnt: 1,
      estimatedMatureFlwCnt: 0,
      displayMatureFlwCnt: 1,
      stock: 10,
      canHarvest: true,
      matureSource: "server-matureFlwCnt",
      statusText: "可收获",
    });
  } finally {
    console.log = oldLog;
    process.env = oldEnv;
  }
});

test("waitWithOnlineHeartTick writes loop refresh snapshots without overwriting last action flow", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-loop-refresh-status-mode-"));
  const settingsPath = cycleTestSettingsPath(outDir, "settings.json");
  const oldEnv = { ...process.env };
  const startMs = Date.parse("2026-06-17T07:00:00.000Z");
  let nowMs = startMs;
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    ONLINE_HEART_TICK_INTERVAL_SECONDS: "60",
    STATUS_REFRESH_INTERVAL_SECONDS: "5",
    AUTO_HANDLE_FML_LAND: "0",
    AUTO_HANDLE_WATERWHEEL: "0",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(settingsPath, JSON.stringify({
      autoReceiveWaterwheelBuckets: true,
      skipWaterwheelVideoBuckets: true,
    }), "utf8");
    fs.writeFileSync(path.join(outDir, "garden-status.json"), `${JSON.stringify({
      statusMode: "cycle-action",
      resources: {
        waterDropFlow: {
          mode: "cycle-action",
          flowText: "ACTION FLOW 84 to 40",
        },
      },
    }, null, 2)}\n`, "utf8");

    const { waitWithOnlineHeartTick } = await import(`./inspect-garden-dryrun.mjs?status-refresh-mode-test=${Date.now()}`);
    const sync = makeSync({}, 0);
    sync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = 84;
    sync.waterwheel = { count: 2, advList: [3] };
    const ws = {
      async request(iface) {
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") {
          return raw({
            $usrTot: {
              data: {
                bag: {
                  [ITEM_IDS.WATER_DROP]: 2,
                },
              },
            },
          });
        }
        if (iface === "gs.usrLand.refresh") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await waitWithOnlineHeartTick(ws, "test-token", sync, 6_000, {
      cycle: 7,
      nowFn: () => nowMs,
      waitFn: async (ms) => {
        nowMs += ms;
      },
      authoritativeSnapshotIntervalMs: 5_000,
    });

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.statusMode, "loop-refresh");
    assert.equal(statusJson.resources.waterDropFlow.mode, "loop-refresh-snapshot");
    assert.doesNotMatch(statusJson.resources.waterDropFlow.flowText, /本轮|鏈疆/);
    assert.equal(statusJson.lastActionWaterDropFlow.flowText, "ACTION FLOW 84 to 40");
    assert.equal(statusJson.summary.lastActionWaterDropFlowText, "ACTION FLOW 84 to 40");
    assert.equal(statusJson.summary.waterDropText, "2/65");
    assert.equal(statusJson.summary.waterwheelActionCount, 0);
    assert.equal(statusJson.summary.waterwheelReceivedCount, 0);
    assert.equal(statusJson.summary.waterwheelNormalReceivedCount, 0);
    assert.equal(statusJson.summary.waterwheelVideoBaseReceivedCount, 0);
    assert.equal(statusJson.waterwheel.configuredAutoReceiveEnabled, true);
    assert.equal(statusJson.waterwheel.effectiveAutoReceiveEnabled, false);
    assert.equal(statusJson.waterwheel.configuredSkipVideoBucketsEnabled, true);
    assert.equal(statusJson.waterwheel.effectiveSkipVideoBucketsEnabled, false);
    assert.deepEqual(statusJson.waterwheel.pendingWaterwheelActions, []);
    assert.equal(statusJson.waterwheel.waterDropText, "2/65");
    assert.equal(statusJson.waterwheel.remainingBucketCount, 58);
    assert.equal(statusJson.waterwheel.nextBucketNo, 3);
    assert.equal(statusJson.waterwheel.nextBucketIsVideo, true);
    const waterwheelQueueRow = statusJson.automationQueue.rows.find((row) => row.area === "水车水桶");
    assert.equal(waterwheelQueueRow?.pending, 0);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("waitWithOnlineHeartTick logs waterwheel status refresh with plant refill threshold", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "status-waterwheel-threshold-"));
  const oldEnv = { ...process.env };
  const oldLog = console.log;
  const logLines = [];
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    ONLINE_HEART_TICK_INTERVAL_SECONDS: "60",
    AUTO_HANDLE_FML_LAND: "0",
    AUTO_HANDLE_WATERWHEEL: "1",
    WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES: "0", // 关掉 22:30–24:00 临期清桶窗口，与墙上时钟解耦（产品默认 90 分钟）
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });
  console.log = (line = "") => {
    logLines.push(String(line));
  };

  try {
    const { waitWithOnlineHeartTick } = await import(`./inspect-garden-dryrun.mjs?status-waterwheel-threshold-test=${Date.now()}`);
    const startMs = Date.parse("2026-06-17T07:00:00.000Z");
    let nowMs = startMs;
    const requestLog = [];
    const sync = makeSync(Object.fromEntries(makeLandEntries(1001, 16, {})), 100);
    sync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = 10;
    sync.waterwheel = { count: 40, advList: [41] };
    const ws = {
      async request(iface) {
        requestLog.push(iface);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.usrLand.refresh") return raw({});
        if (iface === "gs.waterwheel.enter") return raw({ waterwheel: { count: 40, advList: [41] } });
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await waitWithOnlineHeartTick(ws, "test-token", sync, 6_000, {
      cycle: 7,
      nowFn: () => nowMs,
      waitFn: async (ms) => {
        nowMs += ms;
      },
      authoritativeSnapshotIntervalMs: 5_000,
      statusWriter: () => {},
    });

    assert.deepEqual(requestLog.filter((iface) => iface !== "gs.usr.lazySync"), [
      "gs.usr.heartTick",
      "gs.usrLand.refresh",
      "gs.waterwheel.enter",
    ]);

    const waterwheelLog = logLines
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .find((entry) => entry?.step === "waterwheelStatusRefresh");
    assert.equal(waterwheelLog.threshold, 16);
    assert.equal(waterwheelLog.reason, "next-bucket-video-retained");
    assert.match(waterwheelLog.reasonText, /视频桶/);
  } finally {
    console.log = oldLog;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
