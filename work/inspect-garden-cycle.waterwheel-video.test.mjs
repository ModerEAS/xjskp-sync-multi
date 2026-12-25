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
  cycleTestSettingsPath,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：水车视频桶严格顺序与失败处理。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle does not recv when video bucket skip fails", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-waterwheel-video-skip-fail-"));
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
    WATERWHEEL_MAX_RECEIVES_PER_CYCLE: "8",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(
      `./inspect-garden-dryrun.mjs?waterwheel-video-skip-fail-cycle-test=${Date.now()}`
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
        if (iface === "gs.waterwheel.skip") throw new Error("video bucket skip failed");
        if (iface === "gs.waterwheel.recv") throw new Error("recv must not run after skip failure");
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", sync, 1);

    assert.deepEqual(
      requestLog
        .filter((item) => item.iface === "gs.waterwheel.skip" || item.iface === "gs.waterwheel.recv")
        .map((item) => item.iface),
      ["gs.waterwheel.skip"],
    );
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.waterwheelActionCount, 1);
    assert.equal(statusJson.summary.waterwheelReceivedCount, 0);
    assert.equal(statusJson.waterwheel.configuredSkipVideoBucketsEnabled, true);
    assert.equal(statusJson.waterwheel.effectiveSkipVideoBucketsEnabled, true);
    assert.equal(statusJson.waterwheel.skipVideoBucketsEnabled, true);
    // 新行为：失败后同桶进入持久退避；仍在冷却时不展示为可执行动作，避免下一轮重发。
    assert.deepEqual(statusJson.waterwheel.pendingWaterwheelActions, []);
    assert.equal(statusJson.waterwheel.receiveFailurePending, true);
    assert.equal(statusJson.waterwheel.receiveFailureBucketNo, 3);
    assert.equal(statusJson.waterwheel.receiveFailureCount, 1);
    assert.ok(statusJson.waterwheel.receiveFailureRetryAfterMs > Date.now());
    const waterwheelQueueRow = statusJson.automationQueue.rows.find((row) => row.area === "水车水桶");
    assert.equal(waterwheelQueueRow?.pending, 0);
    assert.match(waterwheelQueueRow?.status || "", /第3桶失败后退避/);
    assert.match(waterwheelQueueRow?.rule || "", /跳过视频并领取基础水滴/);
    const errorLog = logs
      .map((line) => {
        try { return JSON.parse(line); } catch { return null; }
      })
      .find((entry) => entry?.step === "waterwheelReceiveError");
    assert.equal(errorLog?.failureStage, "skip-video-requirement");
    assert.equal(errorLog?.failureCount, 1);
    assert.equal(errorLog?.failureStatePersisted, true);
    assert.equal(typeof errorLog?.retryAfterAt, "string");
  } finally {
    console.log = oldLog;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle stops the cycle action after video bucket recv fails without repeating skip", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-waterwheel-video-recv-fail-"));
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
    WATERWHEEL_MAX_RECEIVES_PER_CYCLE: "8",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(
      `./inspect-garden-dryrun.mjs?waterwheel-video-recv-fail-cycle-test=${Date.now()}`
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
        if (iface === "gs.waterwheel.skip") return raw({ waterwheel: sync.waterwheel });
        if (iface === "gs.waterwheel.recv") throw new Error("video bucket recv failed");
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", sync, 1);

    assert.deepEqual(
      requestLog
        .filter((item) => item.iface === "gs.waterwheel.skip" || item.iface === "gs.waterwheel.recv")
        .map((item) => item.iface),
      ["gs.waterwheel.skip", "gs.waterwheel.recv"],
    );
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.waterwheelActionCount, 1);
    assert.equal(statusJson.summary.waterwheelReceivedCount, 0);
    const errorLog = logs
      .map((line) => {
        try { return JSON.parse(line); } catch { return null; }
      })
      .find((entry) => entry?.step === "waterwheelReceiveError");
    assert.equal(errorLog?.failureStage, "receive-base-reward");
  } finally {
    console.log = oldLog;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle rechecks the parent switch after waterwheel enter before sending skip or recv", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-waterwheel-parent-disabled-after-enter-"));
  const settingsPath = cycleTestSettingsPath(outDir, "settings.json");
  const oldEnv = { ...process.env };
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
      `./inspect-garden-dryrun.mjs?waterwheel-parent-disabled-after-enter=${Date.now()}`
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
        if (iface === "gs.waterwheel.enter") {
          fs.writeFileSync(settingsPath, JSON.stringify({
            autoReceiveWaterwheelBuckets: false,
            skipWaterwheelVideoBuckets: true,
          }), "utf8");
          return raw({ waterwheel });
        }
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
        .map((item) => item.iface),
      [],
    );
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.waterwheelActionCount, 0);
    assert.equal(statusJson.summary.waterwheelReceivedCount, 0);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle stops after video skip when the parent switch is disabled before recv", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-waterwheel-parent-disabled-after-skip-"));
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
    WATERWHEEL_MAX_RECEIVES_PER_CYCLE: "8",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(
      `./inspect-garden-dryrun.mjs?waterwheel-parent-disabled-after-skip=${Date.now()}`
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
        if (iface === "gs.waterwheel.skip") {
          fs.writeFileSync(settingsPath, JSON.stringify({
            autoReceiveWaterwheelBuckets: false,
            skipWaterwheelVideoBuckets: true,
          }), "utf8");
          return raw({ waterwheel });
        }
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
        .map((item) => item.iface),
      ["gs.waterwheel.skip"],
    );
    const parsedLogs = logs.map((line) => {
      try { return JSON.parse(line); } catch { return null; }
    }).filter(Boolean);
    const cycleSummary = parsedLogs.find((entry) => entry.step === "cycleSummary");
    assert.equal(cycleSummary.waterwheelActionCount, 1);
    assert.equal(cycleSummary.waterwheelReceivedCount, 0);
    assert.deepEqual(
      {
        failed: cycleSummary.waterwheelActions[0].failed ?? false,
        stoppedReason: cycleSummary.waterwheelActions[0].stoppedReason,
        stoppedStage: cycleSummary.waterwheelActions[0].stoppedStage,
      },
      {
        failed: false,
        stoppedReason: "profile-setting-disabled",
        stoppedStage: "receive-base-reward",
      },
    );
  } finally {
    console.log = oldLog;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
