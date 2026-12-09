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
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：材料商店购买与宫廷订单。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle buys every visible material shop item when current gold covers the full cost", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-material-shop-"));
  const oldEnv = { ...process.env };
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_HANDLE_MATERIAL_SHOP: "1",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?material-shop-cycle-test=${Date.now()}`);
    const sync = makeSync({
      1001: {
        state: 2,
        flowerId: 23001,
        lvl: 2,
        nextTime: "2099-01-01T00:00:00.000Z",
      },
    }, 0);
    sync.$usrTot.data.gld = 7400;

    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(sync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.shopCultivate.enter") {
          return raw({
            shopCultivate: {
              infoMap: {
                10001: [11, 3200],
                10002: [11, 4200],
              },
              bRecord: {},
              larTime: "2026-06-17T00:00:00.000Z",
            },
          });
        }
        if (iface === "gs.shopCultivate.buy" && args.shopId === 10001) {
          return raw({
            $usrTot: {
              data: {
                gld: 4200,
                bag: { 1401: 1 },
              },
            },
            shopCultivate: {
              bRecord: { 10001: 1 },
            },
          });
        }
        if (iface === "gs.shopCultivate.buy" && args.shopId === 10002) {
          return raw({
            $usrTot: {
              data: {
                gld: 0,
                bag: { 1402: 1 },
              },
            },
            shopCultivate: {
              bRecord: { 10001: 1, 10002: 1 },
            },
          });
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", sync, 1);

    assert.deepEqual(
      requestLog
        .filter((entry) => entry.iface.startsWith("gs.shopCultivate"))
        .map((entry) => [entry.iface, entry.args]),
      [
        ["gs.shopCultivate.enter", {}],
        ["gs.shopCultivate.buy", { shopId: 10001 }],
        ["gs.shopCultivate.buy", { shopId: 10002 }],
      ],
    );

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.materialShopBoughtCount, 2);
    assert.equal(statusJson.summary.materialShopSpentGold, 7400);
    assert.equal(statusJson.materialShop.rows[0].statusText, "已售罄");
    assert.equal(statusJson.materialShop.rows[1].statusText, "已售罄");
    assert.equal(statusJson.resources.items.gold.count, 0);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle submits palace order during double gold when flower stock is enough", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-palace-order-"));
  const oldEnv = { ...process.env };
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_PALACE_ORDERS: "1",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?palace-order-cycle-test=${Date.now()}`);
    const sync = makeSync({}, 0);
    sync.$usrTot.data.bag[23002] = 45;
    sync.videoDouble = {
      eTime: "2099-01-01T00:00:00.000Z",
    };
    sync.fashionTot = {
      fashionUnitMap: {},
    };
    sync.orderPalaceTot = {
      orderPalace: {
        flowerId: 23002,
        num: 40,
        isFinish: false,
        cTime: "2026-06-16T01:50:00.000Z",
      },
    };

    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(sync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.orderPalace.enter") return raw(sync);
        if (iface === "gs.orderPalace.finishOrder") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", sync, 1);

    assert.deepEqual(
      requestLog
        .filter((entry) => entry.iface.startsWith("gs.orderPalace"))
        .map((entry) => [entry.iface, entry.args]),
      [
        ["gs.orderPalace.enter", {}],
        ["gs.orderPalace.finishOrder", {}],
      ],
    );
    assert.equal(result.orderPalaceTot.orderPalace.isFinish, true);
    assert.equal(result.$usrTot.data.bag[23002], 5);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.palaceOrderSubmittedCount, 1);
    assert.equal(statusJson.palaceOrders.status, "completed");
    assert.equal(statusJson.palaceOrders.have, 5);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle clears local palace flower stock when palace submit reports item shortage", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-palace-order-shortage-"));
  const oldEnv = { ...process.env };
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_HANDLE_MATERIAL_SHOP: "1",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_PALACE_ORDERS: "1",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?palace-order-shortage-cycle-test=${Date.now()}`);
    const sync = makeSync({
      1001: {
        state: 2,
        flowerId: 23001,
        lvl: 2,
        nextTime: "2099-01-01T00:00:00.000Z",
      },
    }, 0);
    sync.$usrTot.data.bag[23002] = 45;
    sync.$usrTot.data.gld = 3200;
    sync.videoDouble = {
      eTime: "2099-01-01T00:00:00.000Z",
    };
    sync.fashionTot = {
      fashionUnitMap: {},
    };
    sync.orderPalaceTot = {
      orderPalace: {
        flowerId: 23002,
        num: 40,
        isFinish: false,
        cTime: "2026-06-16T01:50:00.000Z",
      },
    };

    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(sync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.orderPalace.enter") return raw(sync);
        if (iface === "gs.orderPalace.finishOrder") {
          return {
            m: {
              code: 301,
              param: { iid: 23002 },
            },
          };
        }
        if (iface === "gs.shopCultivate.enter") {
          return raw({
            shopCultivate: {
              infoMap: {
                10001: [11, 3200],
              },
              bRecord: {},
              larTime: "2026-06-17T00:00:00.000Z",
            },
          });
        }
        if (iface === "gs.shopCultivate.buy" && args.shopId === 10001) {
          return raw({
            $usrTot: {
              data: {
                gld: 0,
                bag: { 1401: 1 },
              },
            },
            shopCultivate: {
              bRecord: { 10001: 1 },
            },
          });
        }
        if (iface === "gs.usr.lazySync") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", sync, 1);

    assert.deepEqual(
      requestLog
        .filter((entry) => entry.iface.startsWith("gs.orderPalace"))
        .map((entry) => [entry.iface, entry.args]),
      [
        ["gs.orderPalace.enter", {}],
        ["gs.orderPalace.finishOrder", {}],
      ],
    );
    assert.deepEqual(
      requestLog
        .filter((entry) => entry.iface.startsWith("gs.shopCultivate"))
        .map((entry) => [entry.iface, entry.args]),
      [
        ["gs.shopCultivate.enter", {}],
        ["gs.shopCultivate.buy", { shopId: 10001 }],
      ],
    );
    assert.equal(result.orderPalaceTot.orderPalace.isFinish, false);
    assert.equal(result.$usrTot.data.bag[23002], 0);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.palaceOrderSubmittedCount, 0);
    assert.equal(statusJson.summary.materialShopBoughtCount, 1);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle keeps next main task visible after submit and sparse lazy sync", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-main-task-"));
  const oldEnv = { ...process.env };
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_SUBMIT_MAIN_TASKS: "1",
    MAIN_TASK_MAX_SUBMIT_PER_CYCLE: "1",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?main-task-cycle-test=${Date.now()}`);
    const sync = makeSync({}, 0);
    sync.taskTot = {
      main: {
        curTaskId: 10001,
        curValue: 4,
        recvMap: {},
      },
    };

    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(sync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.taskMain.recv") {
          return raw({
            taskTot: {
              main: {
                curTaskId: 20001,
                curValue: 0,
                recvMap: { 10001: 1 },
              },
            },
          });
        }
        if (iface === "gs.usr.lazySync") {
          return raw({
            taskTot: {
              dly: {
                score: 10,
              },
            },
          });
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", sync, 1);

    assert.deepEqual(
      requestLog
        .filter((entry) => entry.iface.startsWith("gs.taskMain"))
        .map((entry) => [entry.iface, entry.args]),
      [
        ["gs.taskMain.recv", {}],
      ],
    );
    assert.equal(result.taskTot.main.curTaskId, 20001);
    assert.equal(result.taskTot.dly.score, 10);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.mainTaskSubmittedCount, 1);
    assert.equal(statusJson.mainTasks.taskId, 20001);
    assert.match(statusJson.mainTasks.detailText, /^当前任务详情：任务 20001，/);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
