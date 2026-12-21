// 日常循环实测记账：走现有 runGardenCycle 的集成用例（假 ws，无真实请求）。
// 口径：请求序列保持不变；统计只本地记账；跨进程/跨日续接；轮净变化不伪归因。

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  assignCycleEnv,
  ifacesIgnoringLazySyncAndEnters,
  makeSync,
  raw,
  withDefaultExperienceLazySync,
  writeCycleTestSettings,
} from "./fixtures/cycle-test-helpers.mjs";
import { maskUid } from "./system/privacy-redaction.mjs";

const EXPECTED_HARVEST_IFACES = [
  "gs.usrLand.refresh",
  "gs.usr.heartTick",
  "gs.usrLand.harvest",
  "gs.usrLand.refresh",
];

const MATURE_LAND = Object.freeze({
  landId: 1001,
  state: 3,
  flowerId: 23003,
  lvl: 5,
  nextTime: "2026-06-16T00:00:00.000Z",
  harvestCnt: 0,
});

function baseBag(overrides = {}) {
  return {
    7: 0,
    1002: 24,
    1003: 54,
    1006: 1000,
    1038: 0,
    1001: 10,
    53: 20,
    1401: 5,
    22003: 5,
    23003: 100,
    ...overrides,
  };
}

function makeHarvestStartSync({ bag = baseBag(), gld = 1000, lvlExp = 50, land = MATURE_LAND } = {}) {
  const sync = makeSync(land ? { 1001: { ...land } } : { 1001: {} }, 0);
  sync.$usrTot.data.bag = { ...bag };
  sync.$usrTot.data.lvl = 2;
  sync.$usrTot.data.lvlExp = lvlExp;
  sync.$usrTot.data.nextExp = 120;
  sync.$usrTot.data.gld = gld;
  sync.$usrTot.data.dmd = 100;
  sync.vaseTot = { vaseMap: { 3001: { vaseId: 3001 } } };
  return sync;
}

function rearmMatureLand(sync) {
  // 重新挂一块成熟地；去掉上一轮遗留的 chgLandMap（合并时会覆盖 landMap，属夹具细节）。
  const { chgLandMap: _chgLandMap, ...restLandTot } = sync.usrLandTot || {};
  return {
    ...sync,
    usrLandTot: {
      ...restLandTot,
      usrLand: {
        ...(restLandTot.usrLand || {}),
        landMap: { 1001: { ...MATURE_LAND } },
      },
    },
  };
}

function applyHarvestEffect(sync, effect) {
  const data = sync.$usrTot.data;
  const nextBag = { ...data.bag, ...(effect.bag || {}) };
  const nextGld = data.gld + (effect.goldDelta || 0);
  const nextLvlExp = data.lvlExp + (effect.expDelta || 0);
  const nextLandMap = { ...sync.usrLandTot.usrLand.landMap, 1001: {} };
  return {
    sync: {
      ...sync,
      $usrTot: { ...sync.$usrTot, data: { ...data, bag: nextBag, gld: nextGld, lvlExp: nextLvlExp } },
      usrLandTot: { ...sync.usrLandTot, usrLand: { ...sync.usrLandTot.usrLand, landMap: nextLandMap } },
    },
    response: raw({
      $usrTot: {
        data: { bag: nextBag, gld: nextGld, lvl: data.lvl, lvlExp: nextLvlExp, nextExp: data.nextExp },
      },
      usrLandTot: { chgLandMap: { 1001: {} } },
    }),
  };
}

function createHarvestWs({ initialSync, effects = [], heartTickGoldDelta = 0 }) {
  let current = initialSync;
  let harvestIndex = 0;
  let heartTicked = false;
  const requestLog = [];
  const ws = {
    async request(iface, args) {
      requestLog.push({ iface, args });
      if (iface === "gs.usrLand.refresh") return raw(current);
      if (iface === "gs.usr.heartTick") {
        if (!heartTicked && heartTickGoldDelta) {
          heartTicked = true;
          const data = current.$usrTot.data;
          current = {
            ...current,
            $usrTot: { ...current.$usrTot, data: { ...data, gld: data.gld + heartTickGoldDelta } },
          };
          return raw({ $usrTot: { data: { gld: current.$usrTot.data.gld } } });
        }
        return raw({});
      }
      if (iface === "gs.usr.lazySync") {
        const data = current.$usrTot.data;
        return raw({
          $usrTot: {
            data: { lvl: data.lvl, lvlExp: data.lvlExp, nextExp: data.nextExp, bag: { 7: data.bag[7] } },
          },
        });
      }
      if (iface === "gs.usrLand.harvest") {
        const effect = effects[harvestIndex] || {};
        harvestIndex += 1;
        const applied = applyHarvestEffect(current, effect);
        current = applied.sync;
        return applied.response;
      }
      throw new Error(`unexpected iface ${iface}`);
    },
  };
  return {
    ws,
    requestLog,
    setCurrent(sync) {
      current = sync;
      heartTicked = false;
    },
    getCurrent() {
      return current;
    },
  };
}

function setupCycleEnv(outDir) {
  const settingsPath = writeCycleTestSettings(outDir, { experienceGuardThresholdPercent: 0 });
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_PALACE_ORDERS: "0",
    AUTO_SUBMIT_MAIN_TASKS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_NOTE: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_HANDLE_MATERIAL_SHOP: "0",
    AUTO_HANDLE_FML_LAND: "0",
    AUTO_HANDLE_WATERWHEEL: "0",
    AUTO_HANDLE_FREE_WATER: "0",
    AUTO_SPEEDUP_FREE: "0",
  });
  return {
    settingsPath,
    statsPath: path.join(outDir, "runtime", "system", "loop-measurements", `${process.env.PROFILE_ID}.json`),
  };
}

function readStatusJson(outDir) {
  return JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
}

function readStats(pathToStats) {
  return JSON.parse(fs.readFileSync(pathToStats, "utf8"));
}

test("runGardenCycle 收获：请求序列不变，状态文档带 measurements，runtime 文件累计逐次收获/精华/经验/卡", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-loop-measurements-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-06-17T01:00:00.000Z");
  Date.now = () => nowMs;
  const { statsPath } = setupCycleEnv(outDir);
  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?loop-measurements-harvest=${Date.now()}`);
    const startSync = makeHarvestStartSync();
    const world = createHarvestWs({
      initialSync: startSync,
      effects: [{
        goldDelta: 50,
        expDelta: 20,
        bag: { 23003: 112, 22003: 7, 1401: 6, 1038: 1 },
      }],
    });
    await runGardenCycle(withDefaultExperienceLazySync(world.ws), "test-token", startSync, 1);

    assert.deepEqual(ifacesIgnoringLazySyncAndEnters(world.requestLog), EXPECTED_HARVEST_IFACES);
    assert.equal(world.requestLog.filter((item) => item.iface === "gs.usrLand.harvest").length, 1);

    const statusJson = readStatusJson(outDir);
    assert.ok(statusJson.measurements, "状态文档顶层必须有 measurements");
    const m = statusJson.measurements;
    assert.equal(m.schemaVersion, 1);
    assert.equal(m.totals.harvestActions, 1);
    assert.equal(m.totals.harvestLandCount, 1);
    assert.equal(m.totals.goldDelta, 50);
    assert.equal(m.totals.experienceDelta, 20);
    assert.equal(m.totals.experienceExactCount, 1);
    assert.equal(m.totals.essenceDrops["22003"].amount, 2);
    assert.equal(m.totals.essenceDrops["22003"].dropCount, 1);
    assert.equal(m.totals.cardGains["1038"].gains, 1);
    assert.equal(m.observation.days, 1);
    assert.equal(m.storage.file, `${maskUid(String(process.env.PROFILE_ID))}.json`);
    assert.ok(!m.storage.file.includes(String(process.env.PROFILE_ID)), "status measurements must not leak the raw profile id in the storage file name");
    assert.equal(m.storage.kind, "runtime-system");
    const row = m.byFlower.find((item) => item.flowerId === 23003 && item.level === 5);
    assert.ok(row, "按花种/等级聚合应包含 23003:5");
    assert.equal(row.harvestCount, 1);
    assert.equal(row.flowerDelta, 12);
    assert.equal(row.essenceDropAmount, 2);
    assert.equal(row.goldDelta, 50);
    assert.equal(row.expDelta, 20);
    assert.equal(m.lastRound.cycle, 1);
    assert.equal(m.lastRound.net.gold, 50);
    assert.equal(m.lastRound.net.cards["1038"], 1);
    assert.match(m.lastRound.note, /本轮净变化/);

    const persisted = readStats(statsPath);
    assert.equal(persisted.totals.harvestActions, 1);
    assert.equal(persisted.recentHarvests.length, 1);
    assert.equal(persisted.recentHarvests[0].targetFlowers[0].delta, 12);
    assert.equal(persisted.recentHarvests[0].experience.delta, 20);
    assert.equal(persisted.recentRounds.length, 1);
    assert.equal(persisted.byFlower["23003:5"].harvestCount, 1);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("跨进程重启：重新 import 主文件继续跑下一轮，累计从同一文件续接（不覆盖）", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-loop-measurements-restart-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-06-17T01:00:00.000Z");
  Date.now = () => nowMs;
  const { statsPath } = setupCycleEnv(outDir);
  try {
    const firstModule = await import(`./inspect-garden-dryrun.mjs?loop-measurements-restart-a=${Date.now()}`);
    const startSync = makeHarvestStartSync();
    const world = createHarvestWs({
      initialSync: startSync,
      effects: [
        { goldDelta: 50, expDelta: 20, bag: { 23003: 112, 22003: 7, 1401: 6, 1038: 1 } },
        { goldDelta: 60, expDelta: 20, bag: { 23003: 124, 22003: 9, 1401: 7, 1001: 11 } },
      ],
    });
    const firstResult = await firstModule.runGardenCycle(withDefaultExperienceLazySync(world.ws), "test-token", startSync, 1);
    assert.deepEqual(ifacesIgnoringLazySyncAndEnters(world.requestLog), EXPECTED_HARVEST_IFACES);
    assert.equal(readStats(statsPath).totals.harvestActions, 1);

    // 模拟进程重启：新的主文件模块实例（新的 automationState），同一账号状态目录。
    world.requestLog.length = 0;
    const secondStartSync = rearmMatureLand(firstResult);
    world.setCurrent(secondStartSync);
    const secondModule = await import(`./inspect-garden-dryrun.mjs?loop-measurements-restart-b=${Date.now()}`);
    await secondModule.runGardenCycle(withDefaultExperienceLazySync(world.ws), "test-token", secondStartSync, 2);
    assert.deepEqual(ifacesIgnoringLazySyncAndEnters(world.requestLog), EXPECTED_HARVEST_IFACES);

    const statusJson = readStatusJson(outDir);
    const m = statusJson.measurements;
    assert.equal(m.totals.harvestActions, 2);
    assert.equal(m.totals.harvestLandCount, 2);
    assert.equal(m.totals.goldDelta, 110);
    assert.equal(m.totals.experienceDelta, 40);
    assert.equal(m.totals.essenceDrops["22003"].amount, 4);
    assert.equal(m.totals.cardGains["1038"].gains, 1);
    assert.equal(m.totals.cardGains["1001"].gains, 1);
    assert.equal(m.totals.roundsObserved, 2);
    const row = m.byFlower.find((item) => item.flowerId === 23003 && item.level === 5);
    assert.equal(row.harvestCount, 2);
    assert.equal(row.flowerDelta, 24);
    assert.equal(row.flowerDeltaPerHarvest, 12);
    assert.equal(row.essenceDropAmount, 4);
    assert.equal(row.goldDelta, 110);
    assert.equal(row.expDelta, 40);
    const persisted = readStats(statsPath);
    assert.equal(persisted.recentHarvests.length, 2);
    assert.equal(persisted.recentRounds.length, 2);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("跨日：第二天继续运行观察天数 +1、按日聚合分开、累计不丢", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-loop-measurements-days-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  let nowMs = Date.parse("2026-06-17T01:00:00.000Z");
  Date.now = () => nowMs;
  const { statsPath } = setupCycleEnv(outDir);
  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?loop-measurements-days=${Date.now()}`);
    const startSync = makeHarvestStartSync();
    const world = createHarvestWs({
      initialSync: startSync,
      effects: [
        { goldDelta: 50, expDelta: 20, bag: { 23003: 112, 22003: 7, 1401: 6, 1038: 1 } },
        { goldDelta: 60, expDelta: 20, bag: { 23003: 124, 22003: 9, 1401: 7 } },
      ],
    });
    const firstResult = await runGardenCycle(withDefaultExperienceLazySync(world.ws), "test-token", startSync, 1);
    // 第二天（上海自然日 2026-06-18）：推进墙上时钟后继续下一轮。
    nowMs += 24 * 3600_000;
    world.requestLog.length = 0;
    const secondStartSync = rearmMatureLand(firstResult);
    world.setCurrent(secondStartSync);
    await runGardenCycle(withDefaultExperienceLazySync(world.ws), "test-token", secondStartSync, 2);
    assert.deepEqual(ifacesIgnoringLazySyncAndEnters(world.requestLog), EXPECTED_HARVEST_IFACES);

    const m = readStatusJson(outDir).measurements;
    assert.equal(m.observation.days, 2);
    assert.equal(m.totals.observationDays, 2);
    assert.deepEqual(m.recentDays.map((day) => day.dayKey), ["2026-06-17", "2026-06-18"]);
    assert.equal(m.totals.harvestActions, 2);
    assert.equal(m.totals.goldDelta, 110);
    assert.equal(m.totals.experienceDelta, 40);
    const persisted = readStats(statsPath);
    assert.deepEqual(persisted.observedDayKeys, ["2026-06-17", "2026-06-18"]);
    assert.equal(persisted.recentDays["2026-06-17"].harvestActions, 1);
    assert.equal(persisted.recentDays["2026-06-18"].harvestActions, 1);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("轮净变化：心跳等非收获变化只计入本轮净变化，不混入收获累计", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-loop-measurements-net-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-06-17T01:00:00.000Z");
  Date.now = () => nowMs;
  setupCycleEnv(outDir);
  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?loop-measurements-net=${Date.now()}`);
    const startSync = makeHarvestStartSync();
    const world = createHarvestWs({
      initialSync: startSync,
      heartTickGoldDelta: 5,
      effects: [{ goldDelta: 50, expDelta: 20, bag: { 23003: 112, 22003: 7, 1401: 6 } }],
    });
    await runGardenCycle(withDefaultExperienceLazySync(world.ws), "test-token", startSync, 1);
    assert.deepEqual(ifacesIgnoringLazySyncAndEnters(world.requestLog), EXPECTED_HARVEST_IFACES);

    const m = readStatusJson(outDir).measurements;
    assert.equal(m.totals.goldDelta, 50, "收获累计只算收获动作的 50 金");
    assert.equal(m.totals.harvestActions, 1);
    assert.equal(m.lastRound.net.gold, 55, "本轮净变化包含心跳带来的 5 金");
    assert.equal(m.lastRound.net.gold - m.totals.goldDelta, 5);
    assert.match(m.lastRound.note, /本轮净变化/);
    assert.equal(m.lastRound.net.cards["1038"], 0);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("writeStatusDocuments：无 runtime 的 state 也能输出 measurements 占位且不抛错", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-loop-measurements-fallback-"));
  const oldEnv = { ...process.env };
  const oldStat = process.env.STATUS_DOC_DIR;
  process.env.STATUS_DOC_DIR = outDir;
  delete process.env.STATUS_JSON_PATH;
  try {
    const { createAutomationState } = await import(`./automation-state.mjs?loop-measurements-fallback=${Date.now()}`);
    const { writeStatusDocuments } = await import(`./status-document-store.mjs?loop-measurements-fallback=${Date.now()}`);
    const state = createAutomationState();
    assert.equal(state.loopMeasurements, null);
    const sync = makeHarvestStartSync();
    assert.doesNotThrow(() => writeStatusDocuments(sync, { step: "fallbackTest", nowMs: nowMsForFallback(), log: false }, state));
    const statusJson = readStatusJson(outDir);
    assert.ok(statusJson.measurements);
    assert.equal(statusJson.measurements.storage.status, "runtime-not-initialized");
  } finally {
    if (oldStat === undefined) delete process.env.STATUS_DOC_DIR;
    else process.env.STATUS_DOC_DIR = oldStat;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

function nowMsForFallback() {
  return Date.parse("2026-06-17T01:00:00.000Z");
}