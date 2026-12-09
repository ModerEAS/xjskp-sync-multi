import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  assignCycleEnv,
  raw,
  withDefaultExperienceLazySync,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：顾客订单花材扣减与同步。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle locally deducts customer flower art after finishing order when response omits item deltas", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-customer-finish-local-items-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  Date.now = () => Date.parse("2026-06-16T02:00:00.000Z");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    CUSTOMER_ORDER_GEN_BEFORE_ACTION: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?customer-finish-local-items-test=${Date.now()}`);
    const sync = {
      $usrTot: {
        data: {
          bag: {
            7: 99,
            300101: 3,
          },
        },
      },
      rchgTot: {
        cardMap: {},
      },
      flowerArtTot: {
        flowerArt: {
          makeList: [300101],
        },
      },
      videoDouble: {
        eTime: "2026-06-16T02:05:00.000Z",
      },
      orderCustomerTot: {
        orderCustomer: {
          orderMap: {
            8: { artId: 300101, num: 3, cTime: "2026-06-16T01:50:00.000Z" },
          },
        },
      },
      usrLandTot: {
        usrLand: {
          landMap: {},
        },
      },
    };
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(sync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.orderCustomer.finishOrder") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", sync, 1);

    assert.equal(requestLog.some((item) => item.iface === "gs.orderCustomer.finishOrder"), true);
    assert.equal(result.$usrTot.data.bag[300101], 0);
    assert.equal(result.orderCustomerTot.orderCustomer.orderMap[8], undefined);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.flowerArtInventory.rows.some((row) => row.artId === 300101), false);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle finishes same-event customer art without duplicating itemAddChg and oi.bi", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-customer-make-oi-bi-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  Date.now = () => Date.parse("2026-06-16T02:00:00.000Z");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    CUSTOMER_ORDER_GEN_BEFORE_ACTION: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?customer-make-oi-bi-cycle-test=${Date.now()}`);
    const bag = {
      7: 99,
      300101: 0,
      3061: 99,
    };
    for (let itemId = 23000; itemId < 24000; itemId++) {
      bag[itemId] = 99;
    }
    const initialSync = {
      $usrTot: {
        data: {
          bag,
        },
      },
      rchgTot: {
        cardMap: {},
      },
      flowerArtTot: {
        flowerArt: {
          makeList: [300101],
        },
      },
      videoDouble: {
        eTime: "2026-06-16T02:05:00.000Z",
      },
      orderCustomerTot: {
        orderCustomer: {
          orderMap: {
            8: { artId: 300101, num: 3, cTime: "2026-06-16T01:50:00.000Z" },
          },
        },
      },
      usrLandTot: {
        usrLand: {
          landMap: {},
        },
      },
    };
    let serverSync = initialSync;
    let madeFlowerArt = false;
    let replayedMakeFlowerArtSync = false;
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(serverSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") {
          if (madeFlowerArt && !replayedMakeFlowerArtSync) {
            replayedMakeFlowerArtSync = true;
            return raw({
              $usrTot: {
                itemAddChg: {
                  itemMap: {
                    300101: 3,
                  },
                  itemAddRcdList: [
                    { itemMap: { 300101: 3 } },
                  ],
                },
                oi: {
                  bi: {
                    300101: 3,
                  },
                },
              },
            });
          }
          return raw({});
        }
        if (iface === "gs.flowerArt.makeFlowerArt") {
          madeFlowerArt = true;
          return raw({
            $usrTot: {
              itemAddChg: {
                itemMap: {
                  300101: 3,
                },
                itemAddRcdList: [
                    { itemMap: { 300101: 3 } },
                ],
              },
              oi: {
                bi: {
                  300101: 3,
                },
              },
            },
          });
        }
        if (iface === "gs.orderCustomer.finishOrder") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };
    const guardedWs = withDefaultExperienceLazySync(ws);

    const afterMake = await runGardenCycle(guardedWs, "test-token", initialSync, 1);

    assert.equal(requestLog.some((item) => item.iface === "gs.flowerArt.makeFlowerArt"), true);
    assert.equal(requestLog.some((item) => item.iface === "gs.orderCustomer.finishOrder"), true);
    assert.equal(afterMake.$usrTot.data.bag[300101], 0);
    assert.equal(afterMake.orderCustomerTot.orderCustomer.orderMap[8], undefined);
    const firstStatusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(firstStatusJson.flowerArtInventory.rows.some((row) => row.artId === 300101), false);

    const serverUsrTotAfterMake = { ...afterMake.$usrTot };
    delete serverUsrTotAfterMake.itemAddChg;
    delete serverUsrTotAfterMake.oi;
    serverSync = {
      ...afterMake,
      $usrTot: serverUsrTotAfterMake,
    };
    const finishCountBeforeSecondCycle = requestLog.filter((item) => item.iface === "gs.orderCustomer.finishOrder").length;
    const afterFinish = await runGardenCycle(guardedWs, "test-token", afterMake, 2);

    assert.equal(
      requestLog.filter((item) => item.iface === "gs.orderCustomer.finishOrder").length,
      finishCountBeforeSecondCycle,
    );
    assert.equal(afterFinish.$usrTot.data.bag[300101], 0);
    assert.equal(afterFinish.orderCustomerTot.orderCustomer.orderMap[8], undefined);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.flowerArtInventory.rows.some((row) => row.artId === 300101), false);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle waits for customer flower art sync when make response omits confirmed item gain", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-customer-make-stale-sync-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  Date.now = () => Date.parse("2026-06-16T02:00:00.000Z");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    CUSTOMER_ORDER_GEN_BEFORE_ACTION: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?customer-make-stale-sync-test=${Date.now()}`);
    const bag = {
      7: 99,
      300101: 0,
      3061: 99,
    };
    for (let itemId = 23000; itemId < 24000; itemId++) {
      bag[itemId] = 99;
    }
    const sync = {
      $usrTot: {
        data: {
          bag,
        },
      },
      rchgTot: {
        cardMap: {},
      },
      flowerArtTot: {
        flowerArt: {
          makeList: [300101],
        },
      },
      videoDouble: {
        eTime: "2026-06-16T02:05:00.000Z",
      },
      orderCustomerTot: {
        orderCustomer: {
          orderMap: {
            8: { artId: 300101, num: 3, cTime: "2026-06-16T01:50:00.000Z" },
          },
        },
      },
      usrLandTot: {
        usrLand: {
          landMap: {},
        },
      },
    };
    let lazySyncCount = 0;
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(sync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") {
          lazySyncCount += 1;
          return lazySyncCount === 1
            ? raw({})
            : raw({
              $usrTot: {
                data: {
                  bag: {
                    300101: 0,
                  },
                },
              },
            });
        }
        if (iface === "gs.flowerArt.makeFlowerArt") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", sync, 1);

    assert.equal(requestLog.some((item) => item.iface === "gs.flowerArt.makeFlowerArt"), true);
    assert.equal(requestLog.some((item) => item.iface === "gs.orderCustomer.finishOrder"), false);
    assert.equal(result.$usrTot.data.bag[300101], 0);
    assert.equal(result.orderCustomerTot.orderCustomer.orderMap[8].artId, 300101);
    assert.deepEqual(result.orderCustomerTot.orderCustomer.orderMap[8].automationPendingArtSync, {
      artId: 300101,
      expectedCount: 3,
      reason: "make-flower-art-unconfirmed",
    });

    const orderStatusJson = JSON.parse(fs.readFileSync(path.join(outDir, "order-status.json"), "utf8"));
    assert.equal(orderStatusJson.customer.orders[0].status, "waiting-art-sync");
    assert.equal(orderStatusJson.customer.orders[0].statusText, "等待花艺库存同步");
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
