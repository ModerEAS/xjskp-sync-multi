// 日常循环实测记账：落盘路径、读写降级与运行时重启续接单测（TDD 先写）。

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  LOOP_MEASUREMENTS_LIMITS,
  createEmptyLoopMeasurements,
} from "./loop-measurements.mjs";
import {
  loadLoopMeasurements,
  resolveLoopMeasurementsStatePath,
  saveLoopMeasurements,
} from "./loop-measurements-store.mjs";
import { getOrCreateLoopMeasurementsRuntime } from "./loop-measurements-runtime.mjs";

const T0 = Date.parse("2026-12-17T10:00:00.000Z");

function makeSync({ bag = {}, user = {}, vases = { 3001: { vaseId: 3001 } } } = {}) {
  return {
    $usrTot: {
      data: {
        lvl: 2,
        lvlExp: 50,
        nextExp: 120,
        dmd: 100,
        gld: 1000,
        bag: {
          7: 50,
          1002: 24,
          1006: 1000,
          1038: 0,
          1001: 10,
          53: 20,
          1401: 5,
          22003: 5,
          23003: 100,
          ...bag,
        },
        ...user,
      },
    },
    vaseTot: { vaseMap: vases },
  };
}

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "loop-measurements-store-"));
}

test("状态文件路径：显式 > settings 推导 runtime/system > STATUS_DOC_DIR > STATUS_JSON_PATH > 无", () => {
  const dir = tempDir();
  try {
    const explicit = path.join(dir, "explicit.json");
    assert.equal(
      resolveLoopMeasurementsStatePath({ env: { LOOP_MEASUREMENTS_STATE_PATH: explicit, STATUS_DOC_DIR: path.join(dir, "status") } }),
      path.resolve(explicit),
    );
    const settings = path.join(dir, "runtime", "settings", "acc-1.json");
    assert.equal(
      resolveLoopMeasurementsStatePath({
        env: { PROFILE_SETTINGS_PATH: settings, PROFILE_ID: "acc-1", STATUS_DOC_DIR: path.join(dir, "status", "acc-1") },
      }),
      path.join(dir, "runtime", "system", "loop-measurements", "acc-1.json"),
    );
    assert.equal(
      resolveLoopMeasurementsStatePath({ env: { PROFILE_SETTINGS_PATH: settings } }),
      path.join(dir, "runtime", "system", "loop-measurements", "default.json"),
    );
    const statusDir = path.join(dir, "status", "acc-1");
    assert.equal(
      resolveLoopMeasurementsStatePath({ env: { STATUS_DOC_DIR: statusDir } }),
      path.join(statusDir, "loop-measurements.json"),
    );
    assert.equal(
      resolveLoopMeasurementsStatePath({ env: { STATUS_JSON_PATH: path.join(statusDir, "garden-status.json") } }),
      path.join(statusDir, "loop-measurements.json"),
    );
    assert.equal(resolveLoopMeasurementsStatePath({ env: {} }), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("落盘/读回：原子写、无残留临时文件；缺失/损坏/未配置分别降级且不抛错", () => {
  const dir = tempDir();
  try {
    const statePath = path.join(dir, "runtime", "system", "loop-measurements", "acc.json");
    const stats = createEmptyLoopMeasurements({ nowMs: T0 });
    stats.totals.harvestActions = 3;
    stats.totals.goldDelta = 45;
    stats.byFlower["23003:5"] = {
      flowerId: 23003,
      level: 5,
      harvestCount: 3,
      actionCount: 3,
      landCount: 3,
      flowerDelta: 12,
      essenceId: 22003,
      essenceDropAmount: 2,
      essenceDropCount: 1,
    };
    const saved = saveLoopMeasurements({ statePath, stats, nowMs: T0 });
    assert.equal(saved.ok, true);
    assert.equal(fs.existsSync(statePath), true);
    assert.deepEqual(fs.readdirSync(path.dirname(statePath)).filter((name) => name.endsWith(".tmp")), []);
    const parsed = JSON.parse(fs.readFileSync(statePath, "utf8"));
    assert.equal(parsed.schemaVersion, 1);
    assert.equal(parsed.kind, "loop-measurements");
    assert.equal(parsed.totals.harvestActions, 3);

    const loaded = loadLoopMeasurements({ statePath, nowMs: T0 + 1000 });
    assert.equal(loaded.status, "loaded");
    assert.equal(loaded.stats.totals.harvestActions, 3);
    assert.equal(loaded.stats.byFlower["23003:5"].flowerDelta, 12);

    const missing = loadLoopMeasurements({ statePath: path.join(dir, "missing.json"), nowMs: T0 });
    assert.equal(missing.status, "missing");
    assert.equal(missing.stats, null);

    const corruptPath = path.join(dir, "corrupt.json");
    fs.writeFileSync(corruptPath, "{not json", "utf8");
    const corrupt = loadLoopMeasurements({ statePath: corruptPath, nowMs: T0 });
    assert.equal(corrupt.status, "invalid");
    assert.equal(corrupt.stats, null);
    assert.ok(corrupt.error);

    const unconfigured = loadLoopMeasurements({ statePath: null, nowMs: T0 });
    assert.equal(unconfigured.status, "unconfigured");
    assert.equal(unconfigured.stats, null);
    assert.equal(saveLoopMeasurements({ statePath: null, stats, nowMs: T0 }).ok, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("运行时：轮初/轮末快照、收获记账、卡获得与状态视图；重启后从同一文件续接累计", () => {
  const dir = tempDir();
  try {
    const settingsPath = path.join(dir, "runtime", "settings", "acc-1.json");
    const env = { PROFILE_SETTINGS_PATH: settingsPath, PROFILE_ID: "acc-1" };
    const expectedPath = path.join(dir, "runtime", "system", "loop-measurements", "acc-1.json");

    const hostA = {};
    const runtimeA = getOrCreateLoopMeasurementsRuntime(hostA, { env, nowMs: T0 });
    assert.equal(hostA.loopMeasurements, runtimeA);
    assert.equal(runtimeA.statePath, expectedPath);
    assert.equal(runtimeA.persistenceStatus, "missing");

    const startSync = makeSync({ bag: { 1038: 0, 1001: 10 } });
    runtimeA.beginRound(startSync, { cycle: 1, nowMs: T0 });
    assert.equal(runtimeA.currentRound.cycle, 1);

    const afterHarvestSync = makeSync({
      bag: { 23003: 112, 22003: 7, 1401: 6, 1038: 1, 1001: 10 },
      user: { gld: 1050, lvl: 2, lvlExp: 70 },
    });
    const record = runtimeA.recordHarvestAction({
      source: "land",
      iface: "gs.usrLand.harvest",
      cycle: 1,
      targets: [{ landId: 1001, flowerId: 23003, level: 5 }],
      beforeSync: startSync,
      afterSync: afterHarvestSync,
      nowMs: T0 + 1000,
    });
    assert.equal(record.observed, true);
    assert.equal(record.gold.delta, 50);
    assert.equal(record.targetFlowers[0].delta, 12);
    assert.equal(fs.existsSync(expectedPath), true);

    runtimeA.finishRound(afterHarvestSync, { cycle: 1, nowMs: T0 + 2000 });
    assert.equal(runtimeA.currentRound, null);
    const viewA = runtimeA.getStatusView();
    assert.equal(viewA.totals.harvestActions, 1);
    assert.equal(viewA.totals.goldDelta, 50);
    assert.equal(viewA.totals.cardGains["1038"].gains, 1);
    assert.equal(viewA.observation.days, 1);
    assert.equal(viewA.lastRound.cycle, 1);
    assert.equal(viewA.lastRound.net.gold, 50);
    assert.equal(viewA.storage.file, "acc-1.json");
    assert.equal(viewA.storage.kind, "runtime-system");
    assert.equal(viewA.limits.recentRounds, LOOP_MEASUREMENTS_LIMITS.recentRounds);

    // 模拟进程重启：新的状态宿主 + 新的 runtime，从同一个文件读回累计。
    const hostB = {};
    const runtimeB = getOrCreateLoopMeasurementsRuntime(hostB, { env, nowMs: T0 + 10_000 });
    assert.notEqual(runtimeB, runtimeA);
    assert.equal(runtimeB.persistenceStatus, "loaded");
    assert.equal(runtimeB.getStatusView().totals.harvestActions, 1);
    assert.equal(runtimeB.getStatusView().totals.goldDelta, 50);
    assert.equal(runtimeB.getStatusView().totals.cardGains["1038"].gains, 1);

    // 重启后继续观察：卡仍在 1 不算新获得；升到 2 才记一次。
    runtimeB.beginRound(afterHarvestSync, { cycle: 2, nowMs: T0 + 20_000 });
    const noChange = runtimeB.observe(afterHarvestSync, { cycle: 2, source: "round-start", nowMs: T0 + 20_000 });
    assert.equal(noChange.cardGains.length, 0);
    const withCard = makeSync({ bag: { 1038: 2, 1001: 10 } });
    const observed = runtimeB.observe(withCard, { cycle: 2, source: "cycle-step", nowMs: T0 + 21_000 });
    assert.deepEqual(observed.cardGains.map((item) => [item.itemId, item.delta]), [[1038, 1]]);
    runtimeB.finishRound(withCard, { cycle: 2, nowMs: T0 + 22_000 });
    const viewB = runtimeB.getStatusView();
    assert.equal(viewB.totals.harvestActions, 1);
    assert.equal(viewB.totals.roundsObserved, 2);
    assert.equal(viewB.totals.cardGains["1038"].gains, 2);
    assert.equal(viewB.totals.cardGains["1038"].amount, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("运行时：无路径配置时仅内存累计、不写盘；重复 getOrCreate 复用同一 runtime", () => {
  const old = { ...process.env };
  process.env = { ...old };
  delete process.env.PROFILE_SETTINGS_PATH;
  delete process.env.STATUS_DOC_DIR;
  delete process.env.STATUS_JSON_PATH;
  delete process.env.LOOP_MEASUREMENTS_STATE_PATH;
  delete process.env.PROFILE_ID;
  try {
    const host = {};
    const first = getOrCreateLoopMeasurementsRuntime(host, { env: process.env, nowMs: T0 });
    assert.equal(first.statePath, null);
    assert.equal(first.persistenceStatus, "unconfigured");
    const second = getOrCreateLoopMeasurementsRuntime(host, { env: process.env, nowMs: T0 + 1000 });
    assert.equal(second, first);
    first.observe(makeSync(), { nowMs: T0, source: "startup" });
    assert.equal(first.getStatusView().totals.observationDays >= 1, true);
    const view = first.getStatusView();
    assert.equal(view.storage.file, null);
    assert.equal(view.storage.kind, "unconfigured");
  } finally {
    process.env = old;
  }
});