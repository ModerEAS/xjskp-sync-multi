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

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：顾客订单奖励梯度与完成后台账一致性。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle rejects lower-reward customer orders before a higher-reward finishOrder shortage", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-customer-301-isolated-"));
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?customer-finish-301-isolated-test=${Date.now()}`);
    const bag = {
      7: 99,
      300101: 3,
      300102: 0,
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
          makeList: [300101, 300102],
        },
      },
      videoDouble: {
        eTime: "2026-06-16T02:05:00.000Z",
      },
      orderCustomerTot: {
        orderCustomer: {
          orderMap: {
            8: { artId: 300101, num: 3, cTime: "2026-06-16T01:50:00.000Z" },
            9: { artId: 300102, num: 2, cTime: "2026-06-16T01:51:00.000Z" },
          },
        },
      },
      usrLandTot: {
        usrLand: {
          landMap: {},
        },
      },
    };
    const logs = [];
    const originalConsoleLog = console.log;
    console.log = (...args) => {
      logs.push(args.join(" "));
      originalConsoleLog(...args);
    };
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(sync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.orderCustomer.finishOrder") {
          assert.deepEqual(args, { npcId: 8 });
          return { m: { code: 301, param: { iid: 300101 } } };
        }
        if (iface === "gs.orderCustomer.rejectOrder") {
          assert.deepEqual(args, { npcId: 9 });
          return raw({});
        }
        if (iface === "gs.flowerArt.makeFlowerArt") {
          assert.equal(args.num, 1);
          assert.equal(Array.isArray(args.flowersIds), true);
          return raw({
            $usrTot: {
              itemAddChg: {
                itemMap: {
                  300102: 1,
                },
              },
            },
          });
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    try {
      // 显式 mask=4：本用例验证「低收益顾客单先被拒绝、高收益单再撞 finishOrder 缺货」。
      // 默认值已改为 7（放行收益 1/2/3），订单 9（收益 2）不再进入拒绝路径。
      await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", sync, 1, {
        customerOrderFlowerCurrencyRewardReleaseMask: 4,
      });
    } finally {
      console.log = originalConsoleLog;
    }

    assert.deepEqual(
      requestLog
        .map((item) => item.iface)
        .filter((iface) => [
          "gs.orderCustomer.rejectOrder",
          "gs.orderCustomer.finishOrder",
          "gs.flowerArt.makeFlowerArt",
        ].includes(iface)),
      [
        "gs.orderCustomer.rejectOrder",
        "gs.orderCustomer.finishOrder",
      ],
    );
    assert.equal(requestLog.some((item) => item.iface === "gs.flowerArt.makeFlowerArt"), false);
    assert.equal(requestLog.some((item) => item.iface === "gs.orderCustomer.rejectOrder"), true);
    assert.equal(logs.some((line) => line.includes("\"step\":\"customerOrderActionStepFailed\"")), true);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle keeps local customer flower art deduction when post-finish lazySync returns stale bag", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-customer-finish-stale-sync-"));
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?customer-finish-stale-sync-test=${Date.now()}`);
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
