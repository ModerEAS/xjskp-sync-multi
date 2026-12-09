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

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：材料刷新元宝阈值与付费余额。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle defaults to the inclusive 4-yuanbao threshold and stops before cost 8", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-material-shop-midnight-refresh-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const fixedNowMs = new Date(2026, 7, 3, 23, 55, 0).getTime();
  Date.now = () => fixedNowMs;
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_HANDLE_MATERIAL_SHOP: "1",
    AUTO_REFRESH_MATERIAL_SHOP_BEFORE_MIDNIGHT: "1",
    MATERIAL_SHOP_REFRESH_WINDOW_START: "23:50",
    MATERIAL_SHOP_REFRESH_WINDOW_END: "24:00",
    MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO: "4",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  let manualRefreshCount = 0;
  let yuanbao = 100;
  let gold = 1_000_000;
  let sold = false;
  const requestLog = [];
  const shopSnapshot = () => ({
    $usrTot: { data: { dmd: yuanbao, gld: gold, bag: {} } },
    shopCultivate: {
      mrCount: manualRefreshCount,
      infoMap: { 10001: [11, 100] },
      bRecord: sold ? { 10001: 1 } : {},
      larTime: "2026-08-03T12:00:00.000Z",
    },
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?material-shop-midnight-refresh-cycle-test=${Date.now()}`);
    const sync = makeSync({
      1001: {
        state: 2,
        flowerId: 23001,
        lvl: 2,
        nextTime: "2099-01-01T00:00:00.000Z",
      },
    }, 0);
    sync.$usrTot.data.dmd = yuanbao;
    sync.$usrTot.data.gld = gold;

    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(sync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.shopCultivate.enter") return raw(shopSnapshot());
        if (iface === "gs.shopCultivate.buy" && args.shopId === 10001) {
          gold -= 100;
          sold = true;
          return raw(shopSnapshot());
        }
        if (iface === "gs.shopCultivate.refresh") {
          const cost = manualRefreshCount < 3
            ? 0
            : 2 ** (manualRefreshCount - 3);
          yuanbao -= cost;
          manualRefreshCount += 1;
          sold = false;
          return raw(shopSnapshot());
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", sync, 1);

    const materialRequests = requestLog.filter((entry) => entry.iface.startsWith("gs.shopCultivate"));
    assert.equal(materialRequests.filter((entry) => entry.iface === "gs.shopCultivate.refresh").length, 6);
    assert.equal(materialRequests.filter((entry) => entry.iface === "gs.shopCultivate.enter").length, 7);
    assert.equal(materialRequests.filter((entry) => entry.iface === "gs.shopCultivate.buy").length, 7);
    const refreshIndices = materialRequests
      .map((entry, index) => entry.iface === "gs.shopCultivate.refresh" ? index : -1)
      .filter((index) => index >= 0);
    for (const refreshIndex of refreshIndices) {
      assert.equal(materialRequests[refreshIndex + 1]?.iface, "gs.shopCultivate.enter");
      assert.equal(materialRequests[refreshIndex + 2]?.iface, "gs.shopCultivate.buy");
    }
    assert.equal(manualRefreshCount, 6);
    assert.equal(yuanbao, 93);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.materialShopRefreshCount, 6);
    assert.equal(statusJson.summary.materialShopFreeRefreshCount, 3);
    assert.equal(statusJson.summary.materialShopPaidRefreshCount, 3);
    assert.equal(statusJson.summary.materialShopSpentYuanbao, 7);
    assert.equal(statusJson.materialShop.refresh.manualRefreshCount, 6);
    assert.equal(statusJson.materialShop.refresh.nextRefreshCostYuanbao, 8);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle stops material refresh without retry when a paid balance is not explicit", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-material-shop-refresh-unknown-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  Date.now = () => new Date(2026, 7, 3, 23, 55, 0).getTime();
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_HANDLE_MATERIAL_SHOP: "1",
    AUTO_REFRESH_MATERIAL_SHOP_BEFORE_MIDNIGHT: "1",
    MATERIAL_SHOP_REFRESH_WINDOW_START: "23:50",
    MATERIAL_SHOP_REFRESH_WINDOW_END: "24:00",
    MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO: "4",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  let manualRefreshCount = 3;
  let refreshSubmitted = false;
  const requestLog = [];

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?material-shop-refresh-unknown-cycle-test=${Date.now()}`);
    const sync = makeSync({
      1001: {
        state: 2,
        flowerId: 23001,
        lvl: 2,
        nextTime: "2099-01-01T00:00:00.000Z",
      },
    }, 0);
    sync.$usrTot.data.dmd = 100;
    sync.$usrTot.data.gld = 1_000_000;

    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(sync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.shopCultivate.refresh") {
          refreshSubmitted = true;
          manualRefreshCount += 1;
          return raw({
            shopCultivate: { mrCount: manualRefreshCount, infoMap: {}, bRecord: {} },
          });
        }
        if (iface === "gs.shopCultivate.enter") {
          return raw({
            ...(refreshSubmitted ? {} : { $usrTot: { data: { dmd: 100, gld: 1_000_000, bag: {} } } }),
            shopCultivate: { mrCount: manualRefreshCount, infoMap: {}, bRecord: {} },
          });
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", sync, 1);

    assert.equal(
      requestLog.filter((entry) => entry.iface === "gs.shopCultivate.refresh").length,
      1,
    );
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.materialShopRefreshCount, 0);
    assert.equal(statusJson.summary.materialShopRefreshFailedCount, 1);
    assert.equal(statusJson.summary.materialShopRefreshStopReason, "paid-balance-not-confirmed");
    assert.equal(statusJson.materialShop.refresh.manualRefreshCount, 4);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
