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

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：特殊订单时间刷新与库存重试。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle refreshes a missing special-order time once and does not submit an incomplete result", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-incomplete-special-authority-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  Date.now = () => Date.parse("2026-09-01T22:20:00.000+08:00");
  const settingsPath = writeCycleTestSettings(outDir);
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_SPECIAL_ORDERS: "1",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_SUBMIT_MAIN_TASKS: "0",
    AUTO_SUBMIT_PALACE_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(
      `./inspect-garden-dryrun.mjs?incomplete-special-authority=${Date.now()}`
    );
    for (const [kind, finishIface] of [
      ["orderSatin", "gs.orderFlower.finishSatinOrder"],
      ["orderDecorate", "gs.orderFlower.finishDecorateOrder"],
    ]) {
      const incompleteTask = { flowers: [[23095, 5]], finishCnt: 54, isVideo: 0 };
      const base = makeSync({}, 0);
      const otherKind = kind === "orderSatin" ? "orderDecorate" : "orderSatin";
      const initialSync = {
        ...base,
        $usrTot: {
          ...base.$usrTot,
          cntMap: {},
          data: { ...base.$usrTot.data, bag: { ...base.$usrTot.data.bag, 23078: 1, 23095: 5 } },
        },
        orderFlowerTot: {
          orderFlower: {
            [kind]: incompleteTask,
            [otherKind]: {
              flowers: [[23001, 1]], finishCnt: 1, isVideo: 0,
              cTime: "2026-09-01T14:16:43.000Z", cdTime: "2099-09-01T14:16:43.000Z",
            },
          },
        },
      };
      const incompleteSync = { orderFlowerTot: { orderFlower: { [kind]: incompleteTask } } };
      const requests = [];
      let enterCount = 0;
      const ws = {
        async request(iface, args) {
          requests.push({ iface, args });
          if (iface === "gs.usrLand.refresh") return raw(initialSync);
          if (iface === "gs.usr.heartTick") return raw({});
          if (iface === "gs.orderFlower.enter") {
            enterCount += 1;
            return raw(incompleteSync);
          }
          throw new Error(`unexpected iface ${iface}`);
        },
      };

      const result = await runGardenCycle(ws, "test-token", initialSync, 1);
      assert.equal(enterCount, 1, `${kind} must refresh its missing time only once per cycle`);
      assert.equal(requests.some(({ iface }) => iface === finishIface), false, `${kind} must not submit an incomplete refresh result`);
      assert.deepEqual(result.orderFlowerTot.orderFlower[kind], incompleteTask);
    }
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle refreshes after special order 301 and does not retry stale ready stock next cycle", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-special-order-stock-rejection-"));
  const oldEnv = { ...process.env };
  const oldLog = console.log;
  const logs = [];
  console.log = (line = "") => logs.push(String(line));
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_SPECIAL_ORDERS: "1",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_SUBMIT_MAIN_TASKS: "0",
  });

  try {
    const { runGardenCycle } = await import(
      `./inspect-garden-dryrun.mjs?special-order-stock-rejection=${Date.now()}`
    );
    const requestLog = [];
    const staleSync = {
      ...makeSync({}, 80),
      $usrTot: {
        ...makeSync({}, 80).$usrTot,
        cntMap: {},
      },
      orderFlowerTot: {
        orderFlower: {
          orderSatin: {
            flowers: [[23001, 1]],
            finishCnt: 63,
            isVideo: 0,
            cdTime: "2026-06-16T00:00:00.000Z",
            cTime: "2026-06-16T00:00:00.000Z",
          },
          orderDecorate: {},
        },
      },
    };
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(staleSync);
        if (iface === "gs.orderFlower.enter") return raw(staleSync);
        if (iface === "gs.orderFlower.finishSatinOrder") {
          return { m: { code: 301, param: { iid: 23001 } } };
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    let result = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", staleSync, 1);
    result = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", result, 2);

    assert.equal(
      requestLog.filter((entry) => entry.iface === "gs.orderFlower.finishSatinOrder").length,
      1,
    );
    assert.equal(
      requestLog.filter((entry) => entry.iface === "gs.orderFlower.enter").length >= 3,
      true,
    );
    assert.equal(result.$specialOrderStockRejections.satin.itemId, 23001);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.specialOrders.satin.status, "server-confirmed-out-of-stock");
    assert.equal(statusJson.specialOrders.satin.canFinish, false);
    assert.equal(statusJson.specialOrders.satin.stockRejection.itemId, 23001);
    assert.equal(statusJson.specialOrders.satin.stockRejection.exactHaveKnown, false);

    const parsedLogs = logs.map((line) => {
      try { return JSON.parse(line); } catch { return null; }
    }).filter(Boolean);
    assert.equal(parsedLogs.some((entry) => (
      entry.step === "specialOrderStockLazySyncAfterRejected"
      && entry.iface === "gs.usr.lazySync"
    )), true);
    assert.equal(parsedLogs.some((entry) => (
      entry.step === "specialOrderStockRejected"
      && entry.kind === "satin"
      && entry.itemId === 23001
      && entry.code === 301
    )), true);
  } finally {
    console.log = oldLog;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle tries decorate at trigger-adjacent total when satin fails", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-special-orders-trigger-adjacent-"));
  const oldEnv = { ...process.env };
  const settingsPath = writeCycleTestSettings(outDir);
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?special-trigger-adjacent-cycle-test=${Date.now()}`);
    const requestLog = [];
    const orderSync = {
      ...makeSync({}, 99),
      $usrTot: {
        ...makeSync({}, 99).$usrTot,
        cntMap: {
          105: { type: 105, tdyCnt: 41, totCnt: 300 },
          109: { type: 109, tdyCnt: 4, totCnt: 120 },
          116: { type: 116, tdyCnt: 5, totCnt: 80 },
        },
      },
      orderFlowerTot: {
        orderFlower: {
          orderSatin: {
            flowers: [[23001, 5]],
            finishCnt: 63,
            isVideo: 0,
            cdTime: "2026-06-16T00:00:00.000Z",
          },
          orderDecorate: {
            flowers: [[23001, 5]],
            finishCnt: 60,
            isVideo: 0,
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
