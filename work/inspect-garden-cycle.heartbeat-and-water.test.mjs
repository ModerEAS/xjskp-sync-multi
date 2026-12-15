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
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：心跳与水滴刷新交互。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("waitWithOnlineHeartTick runs read-only asset sync on its own interval without status refresh", async () => {
  const oldEnv = { ...process.env };
  assignCycleEnv({
    STATUS_REFRESH_INTERVAL_SECONDS: "0",
    ASSET_SYNC_INTERVAL_SECONDS: "10",
  });

  try {
    const { waitWithOnlineHeartTick } = await import(`./inspect-garden-dryrun.mjs?asset-sync-wait-test=${Date.now()}`);
    let nowMs = Date.parse("2026-07-07T08:00:00.000Z");
    const requestLog = [];
    const sync = makeSync(Object.fromEntries(makeLandEntries(1001, 16, {})), 100);
    sync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = 5;
    const ws = {
      async request(iface) {
        requestLog.push({ iface, at: nowMs });
        if (iface === "gs.usr.lazySync") {
          return raw({
            $usrTot: {
              data: {
                bag: {
                  [ITEM_IDS.WATER_DROP]: 9,
                },
                itemExtMap: {
                  [ITEM_IDS.WATER_DROP]: {
                    lems: new Date(nowMs).toISOString(),
                    resetNum: 65,
                    restoreNum: 1,
                    cd: 120 * 1000,
                  },
                },
              },
            },
          });
        }
        if (iface === "gs.usrLand.refresh") return raw({ usrLandTot: { usrLand: { landMap: sync.usrLandTot.usrLand.landMap } } });
        if (iface === "gs.usr.heartTick") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };
    const waitFn = async (ms) => {
      nowMs += ms;
    };

    const result = await waitWithOnlineHeartTick(ws, "test-token", sync, 25_000, {
      nowFn: () => nowMs,
      waitFn,
      growthHandler: async (_ws, _token, next) => ({ syncValue: next }),
      customerOrderRefresher: async (_ws, _token, next) => next,
      statusWriter: () => {},
    });

    assert.equal(requestLog.filter((item) => item.iface === "gs.usr.lazySync").length, 2);
    assert.equal(requestLog.filter((item) => item.iface === "gs.usrLand.refresh").length, 0);
    assert.equal(result.$usrTot.data.bag[ITEM_IDS.WATER_DROP], 9);
  } finally {
    process.env = oldEnv;
  }
});

test("waitWithOnlineHeartTick shares one authoritative snapshot and cuts idle game requests by at least eighty percent", async () => {
  const oldEnv = { ...process.env };
  assignCycleEnv({
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    STATUS_REFRESH_INTERVAL_SECONDS: "5",
    ACCOUNT_SNAPSHOT_INTERVAL_SECONDS: "30",
    ONLINE_HEART_TICK_INTERVAL_SECONDS: "60",
  });
  delete process.env.ASSET_SYNC_INTERVAL_SECONDS;

  try {
    const [{ waitWithOnlineHeartTick }, { createAccountScheduler }] = await Promise.all([
      import(`./inspect-garden-dryrun.mjs?shared-authority-wait-test=${Date.now()}`),
      import("./account-scheduler.mjs"),
    ]);
    let nowMs = Date.parse("2026-08-11T10:00:00.000Z");
    const requestLog = [];
    const statusWrites = [];
    const sync = makeSync(Object.fromEntries(makeLandEntries(1001, 16, {})), 100);
    const ws = {
      async request(iface) {
        requestLog.push({ iface, at: nowMs });
        if (iface === "gs.usr.lazySync") return raw({ $usrTot: sync.$usrTot });
        if (iface === "gs.usrLand.refresh") return raw({ usrLandTot: sync.usrLandTot });
        if (iface === "gs.usr.heartTick") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };
    const scheduler = createAccountScheduler({ accountId: "idle-budget", nowFn: () => nowMs });

    await waitWithOnlineHeartTick(ws, "test-token", sync, 60_000, {
      nowFn: () => nowMs,
      waitFn: async (ms) => {
        nowMs += ms;
      },
      accountScheduler: scheduler,
      growthHandler: async (_ws, _token, next) => ({ syncValue: next }),
      customerOrderRefresher: async (_ws, _token, next) => next,
      statusWriter: (value, context) => statusWrites.push({ value, context }),
    });

    const oldIdleRequestBudget = (11 * 3) + 1;
    assert.ok(
      requestLog.length <= Math.floor(oldIdleRequestBudget * 0.2),
      `expected at least 80% reduction from ${oldIdleRequestBudget}, got ${requestLog.length}`,
    );
    assert.deepEqual(
      requestLog.map((item) => item.iface),
      ["gs.usr.heartTick", "gs.usr.lazySync", "gs.usrLand.refresh"],
    );
    assert.equal(statusWrites.length, 1);
    assert.equal(scheduler.snapshot().authority.refreshCount, 1);
    assert.equal(scheduler.snapshot().modules.statusArtifact, undefined);
    assert.equal(scheduler.snapshot().modules.authoritativeSnapshot.nextRunAtMs, Date.parse("2026-08-11T10:01:00.000Z"));
  } finally {
    process.env = oldEnv;
  }
});

test("runGardenCycle never receives water sources when water already covers a plant group", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-water-enough-no-recv-"));
  const oldEnv = { ...process.env };
  const oldLog = console.log;
  const logs = [];
  console.log = (line = "") => {
    logs.push(String(line));
  };
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_HANDLE_WATERWHEEL: "1",
    WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES: "0", // 关掉 22:30–24:00 临期清桶窗口，与墙上时钟解耦（产品默认 90 分钟）
    AUTO_HANDLE_FREE_WATER: "1",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?water-enough-no-recv-cycle-test=${Date.now()}`);
    const seeded = { state: 1, flowerId: 23001, lvl: 2, nextTime: "2026-06-16T10:40:00.000Z", harvestCnt: 0 };
    const growing = { ...seeded, state: 2 };
    let landMap = Object.fromEntries(makeLandEntries(1001, 16, {}));
    let waterDrops = 84;
    const waterwheel = { count: 40, advList: [41] };
    const setSync = () => {
      const sync = makeSync({ ...landMap }, 100);
      sync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = waterDrops;
      sync.waterwheel = waterwheel;
      sync.freeWater = { recvIdx: [], rTime: "2026-06-16T12:00:00.000Z" };
      return sync;
    };
    let currentSync = setSync();
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.waterwheel.enter") return raw({ waterwheel });
        if (iface === "gs.usrLand.plant") {
          landMap[args.landId] = { ...seeded, flowerId: args.flowerId };
          currentSync = setSync();
          return raw(currentSync);
        }
        if (iface === "gs.usrLand.water") {
          const flowerId = landMap[args.landId]?.flowerId;
          if (flowerId) landMap[args.landId] = { ...growing, flowerId };
          waterDrops = Math.max(0, waterDrops - 1);
          currentSync = setSync();
          return raw(currentSync);
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1);

    assert.equal(requestLog.some((item) => item.iface === "gs.waterwheel.recv"), false);
    assert.equal(requestLog.some((item) => item.iface === "gs.freeWater.recv"), false);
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
    assert.equal(parsedLogs.some((entry) => entry.step === "waterEnoughNoReceive" && entry.source === "waterwheel"), true);
    assert.equal(parsedLogs.some((entry) => entry.step === "waterEnoughNoReceive" && entry.source === "freeWater"), true);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.statusMode, "cycle-action");
    assert.equal(statusJson.waterDecision.reason, "plant-water-enough");
    assert.equal(statusJson.waterDecision.canReceiveWater, false);
    assert.equal(statusJson.summary.plantedCount, 16);
    assert.equal(statusJson.summary.wateredCount, 16);
  } finally {
    console.log = oldLog;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle plants from authoritative water when local water is below group requirement", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-authoritative-water-enough-"));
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?authoritative-water-enough-cycle-test=${Date.now()}`);
    const seeded = { state: 1, flowerId: 23001, lvl: 2, nextTime: "2026-06-16T10:40:00.000Z", harvestCnt: 0 };
    const growing = { ...seeded, state: 2 };
    let landMap = Object.fromEntries(makeLandEntries(1001, 16, {}));
    let waterDrops = 19;
    const waterwheel = { count: 2, advList: [] };
    const setSync = (waterOverride = waterDrops) => {
      const sync = makeSync({ ...landMap }, 100);
      sync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = waterOverride;
      sync.waterwheel = waterwheel;
      return sync;
    };
    const initialSync = setSync(5);
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(setSync());
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({
          $usrTot: {
            data: {
              bag: {
                [ITEM_IDS.WATER_DROP]: waterDrops,
              },
            },
          },
        });
        if (iface === "gs.waterwheel.enter") return raw({ waterwheel });
        if (iface === "gs.waterwheel.recv") return raw({ waterwheel: { count: 3, advList: [] } });
        if (iface === "gs.usrLand.plant") {
          landMap[args.landId] = { ...seeded, flowerId: args.flowerId };
          return raw(setSync());
        }
        if (iface === "gs.usrLand.water") {
          const flowerId = landMap[args.landId]?.flowerId;
          if (flowerId) landMap[args.landId] = { ...growing, flowerId };
          waterDrops = Math.max(0, waterDrops - 1);
          return raw(setSync());
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", initialSync, 1);

    assert.equal(requestLog.some((item) => item.iface === "gs.waterwheel.recv"), false);
    assert.equal(requestLog.filter((item) => item.iface === "gs.usrLand.plant").length, 16);
    assert.equal(requestLog.filter((item) => item.iface === "gs.usrLand.water").length, 16);
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.waterDecision.waterDropTrust, "authoritative");
    assert.equal(statusJson.summary.waterwheelReceivedCount, 0);
    assert.equal(statusJson.summary.plantedCount, 16);
    assert.equal(statusJson.summary.wateredCount, 16);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle keeps authoritative refresh water when lazySync is sparse", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-sparse-lazysync-water-"));
  const oldEnv = { ...process.env };
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_HANDLE_WATERWHEEL: "1",
    WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES: "0", // 关掉 22:30–24:00 临期清桶窗口，与墙上时钟解耦（产品默认 90 分钟）
    AUTO_HANDLE_FREE_WATER: "1",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?sparse-lazysync-water-cycle-test=${Date.now()}`);
    const seeded = { state: 1, flowerId: 23001, lvl: 2, nextTime: "2099-06-16T10:40:00.000Z", harvestCnt: 0 };
    const growing = { ...seeded, state: 2 };
    let landMap = Object.fromEntries(makeLandEntries(1001, 16, {}));
    let waterDrops = 43;
    const waterwheel = { count: 40, advList: [] };
    const setSync = () => {
      const sync = makeSync({ ...landMap }, 100);
      sync.$usrTot.data.bag[ITEM_IDS.WATER_DROP] = waterDrops;
      sync.waterwheel = waterwheel;
      sync.freeWater = { recvIdx: [], rTime: "2026-06-16T12:00:00.000Z" };
      return sync;
    };
    let currentSync = setSync();
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.waterwheel.enter") return raw({ waterwheel });
        if (iface === "gs.freeWater.recv") return raw({
          $usrTot: {
            itemAddChg: {
              itemMap: {
                [ITEM_IDS.WATER_DROP]: 30,
              },
            },
          },
        });
        if (iface === "gs.usrLand.plant") {
          landMap[args.landId] = { ...seeded, flowerId: args.flowerId };
          currentSync = setSync();
          return raw(currentSync);
        }
        if (iface === "gs.usrLand.water") {
          const flowerId = landMap[args.landId]?.flowerId;
          if (flowerId) landMap[args.landId] = { ...growing, flowerId };
          waterDrops = Math.max(0, waterDrops - 1);
          currentSync = setSync();
          return raw(currentSync);
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws, { allowUnknownWater: true }), "test-token", currentSync, 1);

    assert.equal(requestLog.some((item) => item.iface === "gs.waterwheel.recv"), false);
    assert.equal(requestLog.some((item) => item.iface === "gs.freeWater.recv"), false);
    assert.equal(requestLog.filter((item) => item.iface === "gs.usrLand.plant").length, 16);
    assert.equal(requestLog.filter((item) => item.iface === "gs.usrLand.water").length, 16);
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.waterDecision.waterDropTrust, "authoritative");
    assert.equal(statusJson.waterDecision.reason, "plant-water-enough");
    assert.match(statusJson.waterDecision.serverWaterDropSourcePath, /^usrLandRefresh\.\$usrTot\.data\.bag\[7\]$/);
    assert.equal(statusJson.summary.plantedCount, 16);
    assert.equal(statusJson.summary.wateredCount, 16);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

// 回归：零延迟空转（2026-12-09 挖出的死循环）。
// 场景：某个调度器每轮都报「现在就该跑」（到期时间 0），但这一轮实际什么也没执行、也没推进自己的状态。
// 旧行为：waitMs === 0 且 remainingMs > 0 时既不等待也不推进时间 ⇒ 循环空转直到总时长被真实时钟走完，
//         注入假时钟（nowFn/waitFn）时则是永久卡死。
// 新行为：每轮至少让出 1ms，保证时间与状态能推进，循环在有限轮次内结束。
test("waitWithOnlineHeartTick never busy-spins when a due-now scheduler does nothing", async () => {
  const oldEnv = { ...process.env };
  assignCycleEnv({
    STATUS_REFRESH_INTERVAL_SECONDS: "0",
    ASSET_SYNC_INTERVAL_SECONDS: "0",
    ONLINE_HEART_TICK_INTERVAL_SECONDS: "3600",
  });

  try {
    const { waitWithOnlineHeartTick } = await import(
      `./inspect-garden-dryrun.mjs?zero-delay-guard=${Date.now()}`
    );
    const startMs = Date.parse("2026-07-07T08:00:00.000Z");
    let nowMs = startMs;
    const requestLog = [];
    const waits = [];
    const sync = makeSync(Object.fromEntries(makeLandEntries(1001, 16, {})), 100);
    const ws = {
      async request(iface) {
        requestLog.push(iface);
        if (iface === "gs.usr.heartTick") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };
    const totalMs = 500;

    await waitWithOnlineHeartTick(ws, "test-token", sync, totalMs, {
      nowFn: () => nowMs,
      waitFn: async (ms) => {
        waits.push(ms);
        nowMs += ms;
      },
      // 关键：这个 refresher 既不发请求、也不标记调度器 —— 复现「报到期但本轮不执行」。
      customerOrderRefresher: async (_ws, _token, next) => next,
      customerOrderProcessor: async (_ws, _token, next) => next,
      growthHandler: async (_ws, _token, next) => ({ syncValue: next }),
      statusWriter: () => {},
    });

    assert.ok(
      waits.length <= totalMs + 5,
      `不应空转：等待次数 ${waits.length} 超过 ${totalMs + 5}（期望每轮至少让出 1ms）`,
    );
    assert.ok(waits.length >= 1, "至少应等待一次");
    assert.ok(
      waits.every((ms) => Number(ms) > 0),
      `每一轮都必须真正等待（>=1ms），实际出现了 ${JSON.stringify(waits.filter((ms) => !(Number(ms) > 0)).slice(0, 5))}`,
    );
    assert.ok(nowMs >= startMs + totalMs, "注入时钟必须被推进到周期结束");
  } finally {
    process.env = oldEnv;
  }
});
