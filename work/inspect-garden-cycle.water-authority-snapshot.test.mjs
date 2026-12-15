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

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：权威快照与本地增量还原。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle plants from authoritative snapshot after over-range waterwheel delta", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-waterwheel-over-max-authority-"));
  const oldEnv = { ...process.env };
  const oldLog = console.log;
  const oldNow = Date.now;
  const logs = [];
  const nowMs = Date.parse("2026-07-07T00:10:00.000Z");
  Date.now = () => nowMs;
  console.log = (line = "") => {
    logs.push(String(line));
  };
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_HANDLE_WATERWHEEL: "1",
    WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES: "0", // 关掉 22:30–24:00 临期清桶窗口，与墙上时钟解耦（产品默认 90 分钟）
    AUTO_HANDLE_FREE_WATER: "0",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?waterwheel-over-max-authority-cycle-test=${Date.now()}`);
    const seeded = { state: 1, flowerId: 23001, lvl: 2, nextTime: "2099-06-16T10:40:00.000Z", harvestCnt: 0 };
    const growing = { ...seeded, state: 2 };
    let landMap = Object.fromEntries(makeLandEntries(1001, 16, {}));
    let waterDrops = 15;
    let waterwheel = { count: 0, advList: [] };
    let refreshCount = 0;
    const makeCurrentSync = () => {
      const next = makeSync({ ...landMap }, 100);
      next.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = waterDrops;
      next.$usrTot.data.itemExtMap = {
        [ITEM_IDS.WATER_DROP]: {
          lems: new Date(nowMs).toISOString(),
          resetNum: 65,
          restoreNum: 1,
          cd: 120 * 1000,
        },
      };
      next.waterwheel = waterwheel;
      return next;
    };
    let currentSync = makeCurrentSync();
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") {
          refreshCount += 1;
          return raw(currentSync);
        }
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.waterwheel.enter") return raw({ waterwheel });
        if (iface === "gs.waterwheel.recv") {
          const oldWaterDrops = waterDrops;
          waterDrops = 29;
          waterwheel = { count: 1, advList: [] };
          currentSync = makeCurrentSync();
          return raw({
            $usrTot: {
              data: {
                bag: {
                  [ITEM_IDS.WATER_DROP]: waterDrops,
                },
              },
              itemAddChg: {
                itemMap: {
                  [ITEM_IDS.WATER_DROP]: waterDrops - oldWaterDrops,
                },
              },
            },
            waterwheel,
          });
        }
        if (iface === "gs.usrLand.plant") {
          landMap[args.landId] = { ...seeded, flowerId: args.flowerId };
          currentSync = makeCurrentSync();
          return raw(currentSync);
        }
        if (iface === "gs.usrLand.water") {
          const flowerId = landMap[args.landId]?.flowerId;
          if (flowerId) landMap[args.landId] = { ...growing, flowerId };
          waterDrops = Math.max(0, waterDrops - 1);
          currentSync = makeCurrentSync();
          return raw(currentSync);
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws, { allowUnknownWater: true }), "test-token", currentSync, 1);

    assert.equal(requestLog.filter((item) => item.iface === "gs.waterwheel.recv").length, 1);
    assert.equal(requestLog.filter((item) => item.iface === "gs.usrLand.plant").length, 16);
    assert.equal(requestLog.filter((item) => item.iface === "gs.usrLand.water").length, 16);
    const parsedLogs = logs
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
    assert.equal(parsedLogs.some((entry) => entry.step === "waterwheelWaterSyncUntrusted"), false);
    const rangeLog = parsedLogs.find((entry) => entry.step === "waterwheelWaterDeltaOutOfExpectedRange");
    assert.equal(rangeLog?.receivedWaterDropCount, 14);
    assert.equal(rangeLog?.snapshotTrustedForPlanting, true);
    assert.match(rangeLog?.serverWaterDropSourcePath, /(waterwheelReceive|usrLandRefresh)\.\$usrTot\.(data\.bag|oi\.bd)\[7\]/);
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.waterDecision.waterDropTrust, "authoritative");
    assert.equal(statusJson.summary.waterwheelReceivedCount, 1);
    assert.equal(statusJson.summary.plantedCount, 16);
    assert.equal(statusJson.summary.wateredCount, 16);
  } finally {
    Date.now = oldNow;
    console.log = oldLog;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle does not restore action water authority from a merged local snapshot after prior waterwheel downgrade", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-waterwheel-downgrade-restore-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-07-07T00:20:00.000Z");
  Date.now = () => nowMs;
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_HANDLE_WATERWHEEL: "1",
    WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES: "0", // 关掉 22:30–24:00 临期清桶窗口，与墙上时钟解耦（产品默认 90 分钟）
    AUTO_HANDLE_FREE_WATER: "0",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?waterwheel-downgrade-restore-cycle-test=${Date.now()}`);
    let landMap = Object.fromEntries(makeLandEntries(1001, 16, {}));
    let waterDrops = 29;
    const waterwheel = { count: 1, advList: [] };
    const makeCurrentSync = () => {
      const next = makeSync({ ...landMap }, 100);
      next.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = waterDrops;
      next.$usrTot.data.itemExtMap = {
        [ITEM_IDS.WATER_DROP]: {
          lems: new Date(nowMs).toISOString(),
          resetNum: 65,
          restoreNum: 1,
          cd: 120 * 1000,
        },
      };
      next.waterwheel = waterwheel;
      next.__xjskpWaterDropAuthority = {
        trust: "unknown",
        serverWaterDropReason: "waterwheel-water-sync-untrusted",
      };
      return next;
    };
    let currentSync = makeCurrentSync();
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") {
          return raw({
            usrLandTot: {
              usrLand: {
                landMap: { ...landMap },
              },
            },
          });
        }
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.waterwheel.enter") return raw({ waterwheel });
        if (iface === "gs.waterwheel.recv") throw new Error("waterwheel should not be received");
        if (iface === "gs.usrLand.plant") throw new Error("planting must wait for a raw server water snapshot");
        if (iface === "gs.usrLand.water") throw new Error("watering must wait for a raw server water snapshot");
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws, { allowUnknownWater: true }), "test-token", currentSync, 1);

    assert.equal(requestLog.some((item) => item.iface === "gs.waterwheel.recv"), false);
    assert.equal(requestLog.filter((item) => item.iface === "gs.usrLand.plant").length, 0);
    assert.equal(requestLog.filter((item) => item.iface === "gs.usrLand.water").length, 0);
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.notEqual(statusJson.waterDecision.waterDropTrust, "authoritative");
    assert.equal(statusJson.waterDecision.blockedReason, "waiting-authoritative-water-drop-before-refill");
    assert.equal(statusJson.summary.plantedCount, 0);
    assert.equal(statusJson.summary.wateredCount, 0);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle sends no level-reward or mail request while both features stay default-off", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-default-off-level-mail-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const settingsPath = cycleTestSettingsPath(outDir);
  Date.now = () => nowMs;
  // 只关掉 7 项看视频奖励（否则会先发 gs.usr.share），等级奖励/邮件两个新功能**故意不写**，
  // 用于验证它们的产品默认值是关闭的：dryrun 的 DEFAULT_PROFILE_SETTINGS = false +
  // normalize 用 === true（fail-closed），所以这里应当零请求。
  fs.writeFileSync(settingsPath, JSON.stringify({
    ...VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
    AUTO_HANDLE_WATERWHEEL: "0",
  }), "utf8");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?default-off-level-mail=1796747130187`);
    const sync = makeSync({ 1001: { state: 1, flowerId: 23001, lvl: 2, nextTime: "2099-06-16T10:40:00.000Z", harvestCnt: 0 } }, 0);
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(sync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", sync, 1);

    // 「设置关 = 零请求」：用户最在意的一条（上次视频奖励就是「显示关、实际发」）。
    assert.deepEqual(requestLog.filter((item) => item.iface === "gs.mail.pick"), []);
    assert.deepEqual(requestLog.filter((item) => String(item.iface).startsWith("gs.taskSys.")), []);
    assert.deepEqual(requestLog.filter((item) => item.iface === "gs.roadGrow.recv"), []);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle sends no collection/sign/task-extra request when the five switches are explicitly off", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-default-off-newfeatures-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const settingsPath = cycleTestSettingsPath(outDir);
  Date.now = () => nowMs;
  // 只关掉 7 项看视频奖励（否则会先发 gs.usr.share）。五个新功能键**显式写 false**：
  // 2026-12-16 用户要求「新功能默认开」后，默认（不写）会真的发请求；
  // 这里验的是「用户显式关掉时必须零请求」——发过了就不要再发一次。
  fs.writeFileSync(settingsPath, JSON.stringify({
    ...VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
    AUTO_HANDLE_WATERWHEEL: "0",
    claimCollectionTierReward: false,
    claimDailySignReward: false,
    claimSignGradeReward: false,
    claimTaskWeekReward: false,
    claimRoadGrowBoxReward: false,
  }), "utf8");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?default-off-newfeatures=${Date.now()}`);
    // 同步包里带上三个账本（让它们「看起来可领」）—— 开关关着也必须零请求。
    const sync = makeSync({ 1001: { state: 1, flowerId: 23001, lvl: 2, nextTime: "2099-06-16T10:40:00.000Z", harvestCnt: 0 } }, 0);
    sync.collectRwdTot = {
      rwdMap: {
        11: { type: 11, lvl: 0, exp: 100, recvIds: [], uTime: null },
        12: { type: 12, lvl: 0, exp: 100, recvIds: [], uTime: null },
        13: { type: 13, lvl: 0, exp: 100, recvIds: [], uTime: null },
      },
    };
    sync.$usrTot.data.sign = { lTime: null, doneCount: 0, patches: [], gradeRecord: [] };
    sync.taskTot = { week: { progress: { 3026: 9999 }, recvMap: {}, uTime: null } };
    sync.roadGrow = { score: 9999, gradeRecord: [] };
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(sync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", sync, 1);

    assert.deepEqual(requestLog.filter((item) => item.iface === "gs.collectRwd.recv"), []);
    assert.deepEqual(requestLog.filter((item) => item.iface === "gs.taskWeek.recv"), []);
    assert.deepEqual(requestLog.filter((item) => item.iface === "gs.roadGrow.recvBox"), []);
    assert.deepEqual(requestLog.filter((item) => String(item.iface).startsWith("gs.sign.")), []);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
