import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { ITEM_IDS } from "./garden-state.mjs";
import { createWaterwheelBucketState, saveWaterwheelBucketState } from "./waterwheel-bucket-state.mjs";

import {
  VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
  assignCycleEnv,
  makeLandEntries,
  makeSync,
  raw,
  withDefaultExperienceLazySync,
  cycleTestSettingsPath,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：水车水桶领取/跳过基础序列。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle receives non-video waterwheel bucket below threshold and stops before video bucket", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-waterwheel-"));
  const oldEnv = { ...process.env };
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_HANDLE_WATERWHEEL: "1",
    WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES: "0", // 关掉 22:30–24:00 临期清桶窗口，与墙上时钟解耦（产品默认 90 分钟）
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?waterwheel-cycle-test=${Date.now()}`);
    const requestLog = [];
    const baseSync = makeSync(Object.fromEntries(makeLandEntries(1001, 16, {})), 100);
    let waterDrops = 8;
    let waterwheel = { count: 2, advList: [4] };
    const makeCurrentSync = () => {
      const sync = makeSync(Object.fromEntries(makeLandEntries(1001, 16, {})), 100);
      sync.$usrTot.data.bag[7] = waterDrops;
      sync.waterwheel = waterwheel;
      return sync;
    };
    let currentSync = makeCurrentSync();
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.waterwheel.enter") return raw({ waterwheel });
        if (iface === "gs.waterwheel.recv") {
          waterDrops = 13;
          waterwheel = { count: 3, advList: [4] };
          currentSync = makeCurrentSync();
          return raw({
            $usrTot: {
              oi: {
                bd: {
                  7: waterDrops,
                },
              },
            },
            waterwheel,
          });
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1);

    assert.equal(requestLog.some((item) => item.iface === "gs.waterwheel.enter"), true);
    assert.equal(requestLog.some((item) => item.iface === "gs.waterwheel.recv"), true);
    assert.equal(requestLog.some((item) => item.iface === "gs.waterwheel.skip"), false);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.waterwheelActionCount, 1);
    assert.equal(statusJson.summary.waterwheelReceivedCount, 1);
    assert.equal(statusJson.summary.waterwheelNormalReceivedCount, 1);
    assert.equal(statusJson.summary.waterwheelVideoBaseReceivedCount, 0);
    assert.equal(statusJson.waterwheel.receivedCount, 1);
    assert.equal(statusJson.waterwheel.normalReceivedCount, 1);
    assert.equal(statusJson.waterwheel.videoBaseReceivedCount, 0);
    assert.equal(statusJson.waterwheel.remainingBucketCount, 57);
    assert.equal(statusJson.waterwheel.remainingDailyBucketCount, 57);
    assert.equal(statusJson.waterwheel.storedBucketCount, 0);
    assert.equal(statusJson.waterwheel.storedBucketMax, 8);
    assert.equal(statusJson.waterwheel.nextBucketNo, null);
    assert.equal(statusJson.waterwheel.nextBucketIsVideo, false);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle consumes exactly one local bucket when the receive advances the daily claim count", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-waterwheel-near-daily-limit-"));
  const oldEnv = { ...process.env };
  const settingsPath = cycleTestSettingsPath(outDir);
  // 只验证水车收桶计数：7 项看视频奖励默认开启时会先领水车视频奖励（share 9），
  // 本用例的 ws mock 不认这个 iface，会抛错并改变收桶次数。显式关闭以隔离被测行为。
  fs.writeFileSync(settingsPath, JSON.stringify(VIDEO_REWARDS_OFF_FOR_CYCLE_TEST), "utf8");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_HANDLE_WATERWHEEL: "1",
    WATERWHEEL_MAX_RECEIVES_PER_CYCLE: "1",
    // 产品有「午夜临期清桶窗口」（getWaterwheelMidnightFlushState：22:30–24:00 强制 forceReceive）。
    // 窗口打开时每轮收桶上限会被顶到 60，本用例设的 WATERWHEEL_MAX_RECEIVES_PER_CYCLE=1 失效，
    // 于是会发出第 2 次 gs.waterwheel.recv ⇒ 下面第 171 行「恰好 1 次」断言失败。
    // 这里显式设 0 只为与真实时钟解耦；产品默认值仍是 90 分钟，不改产品行为。
    // 反向取证：删掉这一行，22:30 之后跑立刻红并报 2 !== 1。
    WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES: "0",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });
  saveWaterwheelBucketState({
    statePath: path.join(outDir, "waterwheel-bucket-state.json"),
    state: {
      ...createWaterwheelBucketState({
        profileId: process.env.PROFILE_ID,
        nowMs: Date.now(),
        config: { bucketCreateCd: 30, bucketExistMax: 8, bucketGetMax: 60 },
      }),
      storedBucketCount: 2,
      nextGenerationAtMs: null,
    },
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?waterwheel-near-daily-limit-cycle-test=${Date.now()}`);
    const requestLog = [];
    let waterDrops = 8;
    let waterwheel = { count: 58, advList: [] };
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
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.waterwheel.enter") return raw({ waterwheel });
        if (iface === "gs.waterwheel.recv") {
          waterDrops = 16;
          waterwheel = { count: 59, advList: [] };
          currentSync = makeCurrentSync();
          return raw({
            $usrTot: {
              oi: {
                bd: {
                  [ITEM_IDS.WATER_DROP]: waterDrops,
                },
              },
            },
            waterwheel,
          });
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1);

    assert.equal(requestLog.filter((item) => item.iface === "gs.waterwheel.recv").length, 1);
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.waterwheel.claimedBucketCount, 59);
    assert.equal(statusJson.waterwheel.storedBucketCount, 1);
    assert.equal(statusJson.waterwheel.remainingDailyBucketCount, 1);
    const persistedState = JSON.parse(
      fs.readFileSync(path.join(outDir, "waterwheel-bucket-state.json"), "utf8"),
    );
    assert.equal(persistedState.storedBucketCount, 1);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle leaves video waterwheel bucket untouched below threshold", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-waterwheel-video-"));
  const oldEnv = { ...process.env };
  // 本用例断言「水桶保持不动、不发 skip」；7 项看视频奖励默认开启时会先领水车视频奖励，
  // 从而走「先跳视频再收」分支，这里显式关闭，保持只验证水车本身的判定。
  fs.writeFileSync(
    cycleTestSettingsPath(outDir),
    JSON.stringify(VIDEO_REWARDS_OFF_FOR_CYCLE_TEST),
    "utf8",
  );
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: cycleTestSettingsPath(outDir),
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?waterwheel-video-cycle-test=${Date.now()}`);
    const requestLog = [];
    const baseSync = makeSync(Object.fromEntries(makeLandEntries(1001, 16, {})), 100);
    baseSync.$usrTot.data.bag[7] = 0;
    baseSync.waterwheel = { count: 2, advList: [3] };
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(baseSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.waterwheel.enter") return raw({ waterwheel: { count: 2, advList: [3] } });
        throw new Error(`unexpected iface ${iface}`);
      },
    };
    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", baseSync, 1);

    assert.equal(requestLog.some((item) => item.iface === "gs.waterwheel.enter"), true);
    assert.equal(requestLog.some((item) => item.iface === "gs.waterwheel.recv"), false);
    assert.equal(requestLog.some((item) => item.iface === "gs.waterwheel.skip"), false);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.waterwheelActionCount, 0);
    assert.equal(statusJson.summary.waterwheelReceivedCount, 0);
    assert.equal(statusJson.waterwheel.nextBucketNo, 3);
    assert.equal(statusJson.waterwheel.nextBucketIsVideo, true);
    assert.equal(statusJson.waterwheel.reason, "next-bucket-video-retained");
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle sends no waterwheel recv or skip without a locally generated bucket", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-waterwheel-no-local-bucket-"));
  const oldEnv = { ...process.env };
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_HANDLE_WATERWHEEL: "1",
    WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES: "0", // 关掉 22:30–24:00 临期清桶窗口，与墙上时钟解耦（产品默认 90 分钟）
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });
  saveWaterwheelBucketState({
    statePath: path.join(outDir, "waterwheel-bucket-state.json"),
    state: createWaterwheelBucketState({
      profileId: process.env.PROFILE_ID,
      nowMs: Date.now(),
      config: { bucketCreateCd: 30, bucketExistMax: 8, bucketGetMax: 60 },
    }),
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?waterwheel-no-local-bucket-test=${Date.now()}`);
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
        throw new Error(`unexpected waterwheel action ${iface}`);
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
    assert.equal(statusJson.waterwheel.storedBucketCount, 0);
    assert.equal(statusJson.waterwheel.reason, "no-generated-bucket");
    assert.deepEqual(statusJson.waterwheel.pendingWaterwheelActions, []);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
