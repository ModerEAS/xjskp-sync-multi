import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { ITEM_IDS } from "./garden-state.mjs";

import {
  VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
  assignCycleEnv,
  makeLandEntries,
  makeSync,
  raw,
  withDefaultExperienceLazySync,
  cycleTestSettingsPath,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：水车开关（档案父/子开关、运行时关闭）。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle sends no waterwheel recv or skip when the profile parent switch is disabled", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-waterwheel-profile-disabled-"));
  const settingsPath = cycleTestSettingsPath(outDir, "settings.json");
  const oldEnv = { ...process.env };
  const oldLog = console.log;
  const logs = [];
  console.log = (line = "") => { logs.push(String(line)); };
  fs.writeFileSync(settingsPath, JSON.stringify({
    autoReceiveWaterwheelBuckets: false,
    skipWaterwheelVideoBuckets: true,
  }), "utf8");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_HANDLE_WATERWHEEL: "1",
    WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES: "0", // 关掉 22:30–24:00 临期清桶窗口，与墙上时钟解耦（产品默认 90 分钟）
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(
      `./inspect-garden-dryrun.mjs?waterwheel-profile-disabled-cycle-test=${Date.now()}`
    );
    const requestLog = [];
    const sync = makeSync(Object.fromEntries(makeLandEntries(1001, 16, {})), 100);
    sync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = 0;
    sync.waterwheel = { count: 2, advList: [3] };
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(sync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw(sync);
        if (iface === "gs.waterwheel.enter") return raw({ waterwheel: sync.waterwheel });
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", sync, 1);

    assert.deepEqual(
      requestLog
        .filter((item) => item.iface === "gs.waterwheel.recv" || item.iface === "gs.waterwheel.skip")
        .map((item) => item.iface),
      [],
    );
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.waterwheelActionCount, 0);
    assert.equal(statusJson.summary.waterwheelReceivedCount, 0);
    assert.equal(statusJson.waterwheel.configuredAutoReceiveEnabled, false);
    assert.equal(statusJson.waterwheel.effectiveAutoReceiveEnabled, false);
    assert.equal(statusJson.waterwheel.autoReceiveEnabled, false);
    assert.equal(statusJson.waterwheel.configuredSkipVideoBucketsEnabled, true);
    assert.equal(statusJson.waterwheel.effectiveSkipVideoBucketsEnabled, false);
    assert.equal(statusJson.waterwheel.skipVideoBucketsEnabled, false);
    assert.equal(statusJson.waterwheel.autoReceiveSettingSource, "profile-setting");
    assert.equal(statusJson.waterwheel.autoReceiveDisabledReason, "profile-setting-disabled");
    assert.deepEqual(statusJson.waterwheel.pendingWaterwheelActions, []);
    assert.equal(statusJson.waterwheel.waterDropText, "0/65");
    assert.equal(statusJson.waterwheel.remainingBucketCount, 58);
    assert.equal(statusJson.waterwheel.nextBucketNo, 3);
    assert.equal(statusJson.waterwheel.nextBucketIsVideo, true);
    const waterwheelQueueRow = statusJson.automationQueue.rows.find((row) => row.area === "水车水桶");
    assert.equal(waterwheelQueueRow?.pending, 0);
    assert.match(waterwheelQueueRow?.status || "", /账号已关闭领取水车水桶/);
    assert.match(waterwheelQueueRow?.rule || "", /仅同步水车状态，不调用 skip\/recv/);
    assert.match(statusJson.waterwheel.autoReceiveRule, /do not call gs\.waterwheel\.skip or gs\.waterwheel\.recv/);
    const skipLog = logs
      .map((line) => {
        try { return JSON.parse(line); } catch { return null; }
      })
      .find((entry) => entry?.step === "waterwheelReceiveSkip");
    assert.equal(skipLog?.reason, "profile-setting-disabled");
  } finally {
    console.log = oldLog;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle exposes configured-on but effective-off waterwheel state when runtime env is disabled", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-waterwheel-runtime-disabled-"));
  const settingsPath = cycleTestSettingsPath(outDir, "settings.json");
  const oldEnv = { ...process.env };
  fs.writeFileSync(settingsPath, JSON.stringify({
    autoReceiveWaterwheelBuckets: true,
    skipWaterwheelVideoBuckets: true,
  }), "utf8");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_HANDLE_WATERWHEEL: "0",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(
      `./inspect-garden-dryrun.mjs?waterwheel-runtime-disabled-cycle-test=${Date.now()}`
    );
    const requestLog = [];
    const sync = makeSync(Object.fromEntries(makeLandEntries(1001, 16, {})), 100);
    sync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = 0;
    sync.waterwheel = { count: 2, advList: [3] };
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(sync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw(sync);
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", sync, 1);

    assert.deepEqual(
      requestLog
        .filter((item) => item.iface === "gs.waterwheel.recv" || item.iface === "gs.waterwheel.skip")
        .map((item) => item.iface),
      [],
    );
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.waterwheel.configuredAutoReceiveEnabled, true);
    assert.equal(statusJson.waterwheel.effectiveAutoReceiveEnabled, false);
    assert.equal(statusJson.waterwheel.autoReceiveEnabled, false);
    assert.equal(statusJson.waterwheel.configuredSkipVideoBucketsEnabled, true);
    assert.equal(statusJson.waterwheel.effectiveSkipVideoBucketsEnabled, false);
    assert.equal(statusJson.waterwheel.skipVideoBucketsEnabled, false);
    assert.equal(statusJson.waterwheel.autoReceiveSettingSource, "profile-setting");
    assert.equal(statusJson.waterwheel.autoReceiveDisabledReason, "runtime-disabled");
    assert.deepEqual(statusJson.waterwheel.pendingWaterwheelActions, []);
    const waterwheelQueueRow = statusJson.automationQueue.rows.find((row) => row.area === "水车水桶");
    assert.equal(waterwheelQueueRow?.pending, 0);
    assert.match(waterwheelQueueRow?.status || "", /AUTO_HANDLE_WATERWHEEL 已关闭/);
    assert.match(waterwheelQueueRow?.rule || "", /仅同步水车状态，不调用 skip\/recv/);
    assert.match(statusJson.waterwheel.autoReceiveRule, /do not call gs\.waterwheel\.skip or gs\.waterwheel\.recv/);
    assert.deepEqual(JSON.parse(fs.readFileSync(settingsPath, "utf8")), {
      autoReceiveWaterwheelBuckets: true,
      skipWaterwheelVideoBuckets: true,
    });
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle retains a video waterwheel bucket when the profile child switch is disabled", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-waterwheel-video-profile-retained-"));
  const settingsPath = cycleTestSettingsPath(outDir, "settings.json");
  const oldEnv = { ...process.env };
  fs.writeFileSync(settingsPath, JSON.stringify({
    autoReceiveWaterwheelBuckets: true,
    skipWaterwheelVideoBuckets: false,
    // 视频奖励默认开启会先领水车视频奖励（share 9），改变本用例的 skip/recv 判定路径。
    ...VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
  }), "utf8");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_HANDLE_WATERWHEEL: "1",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    // 这两条用例断言「下一桶是视频桶时保留不领取」，而产品有「午夜清桶窗口」
    // （getWaterwheelMidnightFlushState：22:30–24:00 强制 forceReceive 连视频桶也领）。
    // 若不关窗口，用例在 22:30 之后必然失败 —— 这是用例对真实时钟敏感，不是产品行为错。
    // 这里显式设 0 只为与真实时钟解耦；产品默认值仍是 90 分钟（见 WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES 默认）。
    WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES: "0",
  });

  try {
    const { runGardenCycle } = await import(
      `./inspect-garden-dryrun.mjs?waterwheel-video-profile-retained-cycle-test=${Date.now()}`
    );
    const requestLog = [];
    const sync = makeSync(Object.fromEntries(makeLandEntries(1001, 16, {})), 100);
    sync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = 0;
    sync.waterwheel = { count: 2, advList: [3] };
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(sync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw(sync);
        if (iface === "gs.waterwheel.enter") return raw({ waterwheel: sync.waterwheel });
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", sync, 1);

    assert.deepEqual(
      requestLog
        .filter((item) => item.iface === "gs.waterwheel.recv" || item.iface === "gs.waterwheel.skip")
        .map((item) => item.iface),
      [],
    );
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.waterwheelActionCount, 0);
    assert.equal(statusJson.waterwheel.configuredAutoReceiveEnabled, true);
    assert.equal(statusJson.waterwheel.effectiveAutoReceiveEnabled, true);
    assert.equal(statusJson.waterwheel.autoReceiveEnabled, true);
    assert.equal(statusJson.waterwheel.configuredSkipVideoBucketsEnabled, false);
    assert.equal(statusJson.waterwheel.effectiveSkipVideoBucketsEnabled, false);
    assert.equal(statusJson.waterwheel.skipVideoBucketsEnabled, false);
    assert.deepEqual(statusJson.waterwheel.pendingWaterwheelActions, []);
    assert.equal(statusJson.waterwheel.reason, "next-bucket-video-retained");
    const waterwheelQueueRow = statusJson.automationQueue.rows.find((row) => row.area === "水车水桶");
    assert.equal(waterwheelQueueRow?.pending, 0);
    assert.match(waterwheelQueueRow?.status || "", /保留不领取/);
    assert.match(waterwheelQueueRow?.rule || "", /保留视频桶/);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle receives a video bucket base reward in strict skip then recv order", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-waterwheel-video-base-"));
  const settingsPath = cycleTestSettingsPath(outDir, "settings.json");
  const oldEnv = { ...process.env };
  const oldLog = console.log;
  const logs = [];
  console.log = (line = "") => { logs.push(String(line)); };
  fs.writeFileSync(settingsPath, JSON.stringify({
    autoReceiveWaterwheelBuckets: true,
    skipWaterwheelVideoBuckets: true,
  }), "utf8");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_HANDLE_WATERWHEEL: "1",
    WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES: "0", // 关掉 22:30–24:00 临期清桶窗口，与墙上时钟解耦（产品默认 90 分钟）
    WATERWHEEL_MAX_RECEIVES_PER_CYCLE: "1",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(
      `./inspect-garden-dryrun.mjs?waterwheel-video-base-cycle-test=${Date.now()}`
    );
    const requestLog = [];
    let waterDrops = 0;
    let waterwheel = { count: 2, advList: [3] };
    const makeCurrentSync = () => {
      const sync = makeSync(Object.fromEntries(makeLandEntries(1001, 16, {})), 100);
      sync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = waterDrops;
      sync.waterwheel = waterwheel;
      return sync;
    };
    let currentSync = makeCurrentSync();
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw(currentSync);
        if (iface === "gs.waterwheel.enter") return raw({ waterwheel });
        if (iface === "gs.waterwheel.skip") return raw({ waterwheel });
        if (iface === "gs.waterwheel.recv") {
          waterDrops = 5;
          waterwheel = { count: 3, advList: [3] };
          currentSync = makeCurrentSync();
          return raw({
            $usrTot: { oi: { bd: { [ITEM_IDS.WATER_DROP]: waterDrops } } },
            waterwheel,
          });
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1);

    assert.deepEqual(
      requestLog
        .filter((item) => item.iface === "gs.waterwheel.skip" || item.iface === "gs.waterwheel.recv")
        .map((item) => ({ iface: item.iface, args: item.args })),
      [
        { iface: "gs.waterwheel.skip", args: {} },
        { iface: "gs.waterwheel.recv", args: {} },
      ],
    );
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.waterwheelActionCount, 1);
    assert.equal(statusJson.summary.waterwheelReceivedCount, 1);
    assert.equal(statusJson.summary.waterwheelNormalReceivedCount, 0);
    assert.equal(statusJson.summary.waterwheelVideoBaseReceivedCount, 1);
    assert.equal(statusJson.waterwheel.receivedCount, 1);
    assert.equal(statusJson.waterwheel.normalReceivedCount, 0);
    assert.equal(statusJson.waterwheel.videoBaseReceivedCount, 1);
    const parsedLogs = logs.map((line) => {
      try { return JSON.parse(line); } catch { return null; }
    }).filter(Boolean);
    const cycleSummary = parsedLogs.find((entry) => entry.step === "cycleSummary");
    assert.deepEqual(
      {
        type: cycleSummary.waterwheelActions[0].type,
        nextBucketWasVideo: cycleSummary.waterwheelActions[0].nextBucketWasVideo,
        receivedWaterDropCount: cycleSummary.waterwheelActions[0].receivedWaterDropCount,
      },
      {
        type: "receiveWaterwheelVideoBucketBase",
        nextBucketWasVideo: true,
        receivedWaterDropCount: 5,
      },
    );
    assert.equal(
      parsedLogs.some((entry) => entry.step === "waterwheelWaterDeltaOutOfExpectedRange"),
      false,
    );
  } finally {
    console.log = oldLog;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
