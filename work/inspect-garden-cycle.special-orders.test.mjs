import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  assignCycleEnv,
  makeSync,
  raw,
  withDefaultExperienceLazySync,
  writeCycleTestSettings,
  cycleTestSettingsPath,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：特殊订单（缎带/装饰）提交与回放。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle submits decorate order even when satin order submission fails", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-special-orders-"));
  const oldEnv = { ...process.env };
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?special-cycle-test=${Date.now()}`);
    const requestLog = [];
    const orderSync = {
      ...makeSync({}, 99),
      $usrTot: {
        ...makeSync({}, 99).$usrTot,
        cntMap: {},
      },
      orderFlowerTot: {
        orderFlower: {
          orderSatin: {
            flowers: [[23001, 5]],
            finishCnt: 63,
            isVideo: 0,
            cTime: "2026-06-16T00:00:00.000Z",
            cdTime: "2026-06-16T00:00:00.000Z",
          },
          orderDecorate: {
            flowers: [[23001, 5]],
            finishCnt: 60,
            isVideo: 0,
            cTime: "2026-06-16T00:00:00.000Z",
            cdTime: "2026-06-16T00:00:00.000Z",
          },
        },
      },
    };
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(orderSync);
        if (iface === "gs.orderFlower.enter") return raw(orderSync);
        if (iface === "gs.orderFlower.finishSatinOrder") return { m: "satin order stuck" };
        if (iface === "gs.orderFlower.finishDecorateOrder") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", orderSync, 1);

    assert.deepEqual(
      requestLog
        .map((item) => item.iface)
        .filter((iface) => iface.startsWith("gs.orderFlower.finish")),
      [
        "gs.orderFlower.finishSatinOrder",
        "gs.orderFlower.finishDecorateOrder",
      ],
    );
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle submits a current satin task without enter and replans decorate from the satin response", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-special-order-cadence-"));
  const oldEnv = { ...process.env };
  const settingsPath = writeCycleTestSettings(outDir);
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_SPECIAL_ORDERS: "1",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_SUBMIT_MAIN_TASKS: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?special-order-cadence=${Date.now()}`);
    const base = makeSync({}, 2);
    const currentSync = {
      ...base,
      $usrTot: { ...base.$usrTot, cntMap: {} },
      orderFlowerTot: {
        orderFlower: {
          orderSatin: {
            flowers: [[23001, 1]], finishCnt: 8, isVideo: 0,
            cTime: "2026-06-16T00:00:00.000Z", cdTime: "2026-06-16T00:00:00.000Z",
          },
          orderDecorate: {
            flowers: [[23001, 1]], finishCnt: 7, isVideo: 0,
            cTime: "2026-06-16T00:00:00.000Z", cdTime: "2026-06-16T00:00:00.000Z",
          },
        },
      },
    };
    const afterSatin = {
      orderFlowerTot: {
        orderFlower: {
          orderSatin: {
            ...currentSync.orderFlowerTot.orderFlower.orderSatin,
            finishCnt: 9,
            cdTime: "2099-06-16T00:00:00.000Z",
          },
          orderDecorate: {
            ...currentSync.orderFlowerTot.orderFlower.orderDecorate,
            finishCnt: 8,
            cdTime: "2099-06-16T00:00:00.000Z",
          },
        },
      },
    };
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.orderFlower.finishSatinOrder") return raw(afterSatin);
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await runGardenCycle(
      withDefaultExperienceLazySync(ws),
      "test-token",
      currentSync,
      1,
    );

    assert.equal(requestLog.some(({ iface }) => iface === "gs.orderFlower.enter"), false);
    assert.equal(requestLog.filter(({ iface }) => iface === "gs.orderFlower.finishSatinOrder").length, 1);
    assert.equal(requestLog.some(({ iface }) => iface === "gs.orderFlower.finishDecorateOrder"), false);
    assert.equal(result.orderFlowerTot.orderFlower.orderDecorate.finishCnt, 8);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle keeps a completed decorate response and does not revive the old task next cycle", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-special-order-no-revive-"));
  const oldEnv = { ...process.env };
  const settingsPath = writeCycleTestSettings(outDir);
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_SPECIAL_ORDERS: "1",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_SUBMIT_MAIN_TASKS: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?special-order-no-revive=${Date.now()}`);
    const base = makeSync({}, 1);
    let currentSync = {
      ...base,
      $usrTot: { ...base.$usrTot, cntMap: {} },
      orderFlowerTot: {
        orderFlower: {
          orderSatin: {
            flowers: [[23001, 1]], finishCnt: 9, isVideo: 0,
            cTime: "2026-06-16T00:00:00.000Z", cdTime: "2099-06-16T00:00:00.000Z",
          },
          orderDecorate: {
            flowers: [[23001, 1]], finishCnt: 4, isVideo: 0,
            cTime: "2026-06-16T00:00:00.000Z", cdTime: "2026-06-16T00:00:00.000Z",
          },
        },
      },
    };
    const completedDecorate = {
      ...currentSync.orderFlowerTot.orderFlower.orderDecorate,
      finishCnt: 5,
      cdTime: "2099-06-16T00:00:00.000Z",
    };
    const oldEnterSnapshot = {
      orderFlowerTot: {
        orderFlower: {
          ...currentSync.orderFlowerTot.orderFlower,
          orderDecorate: {
            ...completedDecorate,
            finishCnt: 4,
            cdTime: "2026-06-16T00:00:00.000Z",
          },
        },
      },
    };
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.orderFlower.enter") return raw(oldEnterSnapshot);
        if (iface === "gs.orderFlower.finishDecorateOrder") {
          currentSync = {
            ...currentSync,
            orderFlowerTot: {
              orderFlower: {
                ...currentSync.orderFlowerTot.orderFlower,
                orderDecorate: completedDecorate,
              },
            },
          };
          return raw({ orderFlowerTot: currentSync.orderFlowerTot });
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };
    const specialOrderRefreshState = {};

    currentSync = await runGardenCycle(
      withDefaultExperienceLazySync(ws),
      "test-token",
      currentSync,
      1,
      { specialOrderRefreshState },
    );
    currentSync = await runGardenCycle(
      withDefaultExperienceLazySync(ws),
      "test-token",
      currentSync,
      2,
      { specialOrderRefreshState },
    );

    assert.equal(requestLog.some(({ iface }) => iface === "gs.orderFlower.enter"), false);
    assert.equal(requestLog.filter(({ iface }) => iface === "gs.orderFlower.finishDecorateOrder").length, 1);
    assert.equal(currentSync.orderFlowerTot.orderFlower.orderDecorate.finishCnt, 5);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle refreshes a missing special-order time once per Shanghai calendar day", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-special-order-daily-refresh-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  let nowMs = Date.parse("2026-09-01T23:50:00.000+08:00");
  Date.now = () => nowMs;
  const settingsPath = writeCycleTestSettings(outDir);
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_SPECIAL_ORDERS: "1",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_SUBMIT_MAIN_TASKS: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?special-order-daily-refresh=${Date.now()}`);
    const base = makeSync({}, 0);
    let currentSync = {
      ...base,
      $usrTot: { ...base.$usrTot, cntMap: {} },
      orderFlowerTot: {
        orderFlower: {
          orderSatin: {
            flowers: [[23001, 1]], finishCnt: 9, isVideo: 0,
            cTime: "2026-06-16T00:00:00.000Z", cdTime: "2099-06-16T00:00:00.000Z",
          },
          orderDecorate: {},
        },
      },
    };
    const refreshedOrderFlower = {
      orderSatin: currentSync.orderFlowerTot.orderFlower.orderSatin,
      orderDecorate: {
        flowers: [[23001, 1]], finishCnt: 5, isVideo: 0,
        cTime: "2026-09-01T15:50:00.000Z", cdTime: "2099-06-16T00:00:00.000Z",
      },
    };
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.orderFlower.enter") {
          currentSync = {
            ...currentSync,
            orderFlowerTot: { orderFlower: refreshedOrderFlower },
          };
          return raw({ orderFlowerTot: currentSync.orderFlowerTot });
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };
    const specialOrderRefreshState = {};

    currentSync = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1, {
      specialOrderRefreshState,
    });
    currentSync = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 2, {
      specialOrderRefreshState,
    });
    assert.equal(requestLog.filter(({ iface }) => iface === "gs.orderFlower.enter").length, 1);
    nowMs = Date.parse("2026-09-02T00:10:00.000+08:00");
    currentSync = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 3, {
      specialOrderRefreshState,
    });
    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 4, {
      specialOrderRefreshState,
    });

    assert.equal(requestLog.filter(({ iface }) => iface === "gs.orderFlower.enter").length, 2);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
