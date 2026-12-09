import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { ITEM_IDS } from "./garden-state.mjs";

import {
  assignCycleEnv,
  makeSync,
  raw,
  cycleTestSettingsPath,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：心跳中的成熟收获与经验边界。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("waitWithOnlineHeartTick handles near-mature flowers during status refresh", async () => {
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const oldLog = console.log;
  const logLines = [];
  assignCycleEnv({
    ONLINE_HEART_TICK_INTERVAL_SECONDS: "60",
    AUTO_SPEEDUP_FREE: "1",
    AUTO_HANDLE_FML_LAND: "0",
    AUTO_HANDLE_WATERWHEEL: "0",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });
  console.log = (line = "") => {
    logLines.push(String(line));
  };

  try {
    const { waitWithOnlineHeartTick } = await import(`./inspect-garden-dryrun.mjs?status-growth-test=${Date.now()}`);
    const startMs = Date.parse("2026-06-17T07:00:00.000Z");
    let nowMs = startMs;
    Date.now = () => nowMs;
    const nearMature = {
      state: 2,
      flowerId: 23001,
      lvl: 2,
      nextTime: new Date(startMs + 58_000).toISOString(),
      harvestCnt: 0,
    };
    let currentSync = makeSync({ 1001: nearMature }, 0);
    const requestLog = [];
    const statusWrites = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args, atMs: nowMs });
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usrLand.speedUpFree") {
          currentSync = makeSync({ 1001: { ...nearMature, state: 3, nextTime: new Date(nowMs).toISOString() } }, 0);
          return raw(currentSync);
        }
        if (iface === "gs.usrLand.harvest") {
          currentSync = makeSync({ 1001: {} }, 1);
          return raw(currentSync);
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await waitWithOnlineHeartTick(ws, "test-token", currentSync, 6_000, {
      cycle: 9,
      nowFn: () => nowMs,
      waitFn: async (ms) => {
        nowMs += ms;
      },
      authoritativeSnapshotIntervalMs: 5_000,
      statusWriter: (syncValue, context) => {
        statusWrites.push({
          atMs: nowMs,
          step: context.step,
          land: syncValue.usrLandTot.usrLand.landMap[1001],
        });
      },
    });

    assert.deepEqual(
      requestLog
        .filter((item) => item.iface !== "gs.usr.lazySync")
        .map((item) => [item.iface, item.atMs - startMs]),
      [
        ["gs.usr.heartTick", 0],
        ["gs.usrLand.refresh", 5000],
        ["gs.usrLand.speedUpFree", 5000],
        ["gs.usrLand.refresh", 5000],
        ["gs.usrLand.harvest", 5000],
        ["gs.usrLand.refresh", 5000],
      ],
    );
    assert.deepEqual(result.usrLandTot.usrLand.landMap[1001], {});
    assert.equal(result.$usrTot.data.bag[23001], 1);
    assert.deepEqual(statusWrites.map((item) => item.step), ["loopStatusRefresh"]);
    assert.deepEqual(statusWrites[0].land, {});

    const growthLog = logLines
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .find((entry) => entry?.step === "loopTimeCriticalGrowth");
    assert.equal(growthLog.speedUpFree, true);
    assert.equal(growthLog.harvestedCount, 1);
  } finally {
    console.log = oldLog;
    Date.now = oldNow;
    process.env = oldEnv;
  }
});

test("waitWithOnlineHeartTick stops a partial mature harvest at the experience boundary", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-wait-experience-guard-"));
  const settingsPath = cycleTestSettingsPath(outDir);
  fs.writeFileSync(settingsPath, `${JSON.stringify({ experienceGuardThresholdPercent: 0.5 })}\n`, "utf8");
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const oldLog = console.log;
  const logs = [];
  const startMs = Date.parse("2026-06-17T07:00:00.000Z");
  let nowMs = startMs;
  Date.now = () => nowMs;
  console.log = (line = "") => {
    logs.push(String(line));
  };
  assignCycleEnv({
    PROFILE_SETTINGS_PATH: settingsPath,
    ONLINE_HEART_TICK_INTERVAL_SECONDS: "60",
    STATUS_REFRESH_INTERVAL_SECONDS: "5",
    ASSET_SYNC_INTERVAL_SECONDS: "0",
    AUTO_SPEEDUP_FREE: "0",
    AUTO_HANDLE_FML_LAND: "0",
    AUTO_HANDLE_WATERWHEEL: "0",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { waitWithOnlineHeartTick } = await import(
      `./inspect-garden-dryrun.mjs?wait-experience-guard-test=${Date.now()}`
    );
    const matureLand = {
      flowerId: 23001,
      state: 3,
      harvestCnt: 1,
      nextTime: new Date(startMs).toISOString(),
    };
    let currentSync = makeSync({
      1001: { landId: 1001, ...matureLand },
      1002: { landId: 1002, ...matureLand },
    }, 0);
    currentSync.$usrTot.data.lvlExp = 9_949_989;
    currentSync.$usrTot.data.nextExp = 10_000_000;
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") {
          return raw({
            $usrTot: {
              data: {
                lvl: 40,
                lvlExp: currentSync.$usrTot.data.lvlExp,
                nextExp: 10_000_000,
              },
            },
          });
        }
        if (iface === "gs.usrLand.harvest") {
          const nextExp = currentSync.$usrTot.data.lvlExp + 10;
          const nextLandMap = {
            ...currentSync.usrLandTot.usrLand.landMap,
            [args.landId]: {},
          };
          currentSync = {
            ...currentSync,
            $usrTot: {
              ...currentSync.$usrTot,
              data: {
                ...currentSync.$usrTot.data,
                lvlExp: nextExp,
              },
            },
            usrLandTot: {
              usrLand: {
                landMap: nextLandMap,
              },
            },
          };
          return raw({
            $usrTot: {
              data: {
                lvl: 40,
                lvlExp: nextExp,
                nextExp: 10_000_000,
              },
              oi: {
                bi: {
                  [ITEM_IDS.EXPERIENCE]: 10,
                },
              },
            },
            usrLandTot: currentSync.usrLandTot,
          });
        }
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await waitWithOnlineHeartTick(ws, "test-token", currentSync, 6_000, {
      cycle: 13,
      nowFn: () => nowMs,
      waitFn: async (ms) => {
        nowMs += ms;
      },
      authoritativeSnapshotIntervalMs: 5_000,
      statusRefresher: async (_ws, _token, next) => next,
      statusWriter: () => {},
    });

    const harvestRequests = requestLog.filter((entry) => entry.iface === "gs.usrLand.harvest");
    assert.deepEqual(harvestRequests.map((entry) => entry.args.landId), [1001]);
    assert.equal(result.$usrTot.data.lvlExp, 9_949_999);
    assert.deepEqual(result.usrLandTot.usrLand.landMap[1001], {});
    assert.equal(result.usrLandTot.usrLand.landMap[1002].state, 3);
    const skip = logs
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .find((entry) => entry?.step === "experienceGuardActionSkip");
    assert.equal(skip?.iface, "gs.usrLand.harvest");
    assert.equal(skip?.reason, "experience-protection-boundary");
  } finally {
    console.log = oldLog;
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
