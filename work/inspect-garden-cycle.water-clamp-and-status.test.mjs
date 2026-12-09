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
  withDefaultExperienceLazySync,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：浇水水量钳制与状态文档。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle stops watering and clamps local water drops when server reports water item shortage", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-water-shortage-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-06-17T00:50:00.000Z");
  Date.now = () => nowMs;
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?water-shortage-cycle-test=${Date.now()}`);
    const seeded = { state: 1, flowerId: 23001, lvl: 2, nextTime: "2026-06-17T01:20:00.000Z", harvestCnt: 0 };
    const sync = {
      $usrTot: {
        data: {
          bag: {
            7: 16,
            23001: 2,
          },
        },
      },
      cultivateTot: {
        cultivateMap: {
          23001: {
            flowerId: 23001,
            lvl: 2,
            cTime: "2026-06-16T00:00:00.000Z",
          },
        },
      },
      usrLandTot: {
        usrLand: {
          landMap: {
            1001: seeded,
            1002: seeded,
          },
        },
      },
    };
    const requestLog = [];
    const ws = {
      async request(iface) {
        requestLog.push(iface);
        if (iface === "gs.usrLand.refresh") return raw(sync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usrLand.waterBatch") return { m: { code: 500, message: "batch unavailable" } };
        if (iface === "gs.usrLand.water") return { m: { code: 301, param: { iid: 7 } } };
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", sync, 1);

    assert.deepEqual(
      requestLog.filter((iface) => iface === "gs.usrLand.water"),
      ["gs.usrLand.water"],
    );
    assert.equal(result.$usrTot.data.bag[7], 0);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.waterDropText, "0/65");
    assert.equal(statusJson.summary.waterDropWateredCount, 0);
    assert.equal(statusJson.summary.waterDropFlowText, "浇水前 16/65，自然恢复 0；本轮自动浇水消耗 0；结束 0/65");
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle clamps local water drops when single watering reports shortage", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-water-batch-shortage-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-06-17T00:55:00.000Z");
  Date.now = () => nowMs;
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    NO_WATER_FALLBACK: "1",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?water-batch-shortage-cycle-test=${Date.now()}`);
    const seeded = { state: 1, flowerId: 23001, lvl: 2, nextTime: "2026-06-17T01:20:00.000Z", harvestCnt: 0 };
    const sync = {
      $usrTot: {
        data: {
          bag: {
            7: 16,
            23001: 2,
          },
        },
      },
      cultivateTot: {
        cultivateMap: {
          23001: {
            flowerId: 23001,
            lvl: 2,
            cTime: "2026-06-16T00:00:00.000Z",
          },
        },
      },
      usrLandTot: {
        usrLand: {
          landMap: {
            1001: seeded,
            1002: seeded,
          },
        },
      },
    };
    const requestLog = [];
    const ws = {
      async request(iface) {
        requestLog.push(iface);
        if (iface === "gs.usrLand.refresh") return raw(sync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usrLand.water") return { m: { code: 301, param: { iid: 7 } } };
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", sync, 1);

    assert.deepEqual(
      requestLog.filter((iface) => iface === "gs.usrLand.water"),
      ["gs.usrLand.water"],
    );
    assert.equal(result.$usrTot.data.bag[7], 0);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.waterDropText, "0/65");
    assert.equal(statusJson.summary.waterDropWateredCount, 0);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle writes compact loop logs while keeping full status documents", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-compact-log-"));
  const oldEnv = { ...process.env };
  const oldLog = console.log;
  const logLines = [];
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    SUMMARY_ONLY: "1",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_PEARL: "0",
  });
  console.log = (line = "") => {
    logLines.push(String(line));
  };

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?compact-log-cycle-test=${Date.now()}`);
    const sync = makeSync({}, 0);
    Object.assign(sync.$usrTot.data.bag, {
      [ITEM_IDS.PEARL]: 12,
      [ITEM_IDS.FLOWER_SHOP_COIN]: 34,
      [ITEM_IDS.SATIN_SILK]: 45,
      [ITEM_IDS.BUILDING_MATERIAL]: 67,
      [ITEM_IDS.YUANBAO]: 1,
      [ITEM_IDS.GOLD]: 2,
      300101: 2,
      300102: 5,
    });
    sync.$usrTot.data.dmd = 56;
    sync.$usrTot.data.gld = 7890;
    const ws = {
      async request(iface) {
        if (iface === "gs.usrLand.refresh") return raw(sync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", sync, 1);

    const cycleSummary = logLines
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .find((entry) => entry?.step === "cycleSummary");
    assert.ok(cycleSummary);
    assert.equal(cycleSummary.waterDropText, "99/65");
    assert.equal(cycleSummary.land.emptyCount, 0);
    assert.equal(Object.hasOwn(cycleSummary, "resources"), false);
    assert.equal(Object.hasOwn(cycleSummary.recommendation, "candidateTop5"), false);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.ok(statusJson.resources.waterDrop);
    assert.match(statusJson.customerOrders.autoSubmitRule, /account-scoped exact release list/);
    assert.match(statusJson.customerOrders.autoSubmitRule, /gs\.orderCustomer\.rejectOrder/);
    assert.equal(statusJson.resources.items.pearl.count, 12);
    assert.equal(statusJson.resources.items.pearl.sourcePath, "$usrTot.data.bag[1006]");
    assert.equal(statusJson.resources.items.flowerShopCoin.count, 34);
    assert.equal(statusJson.resources.items.flowerShopCoin.sourcePath, "$usrTot.data.bag[1002]");
    assert.equal(statusJson.resources.items.satinSilk.count, 45);
    assert.equal(statusJson.resources.items.satinSilk.sourcePath, "$usrTot.data.bag[1106]");
    assert.equal(statusJson.resources.items.buildingMaterial.count, 67);
    assert.equal(statusJson.resources.items.buildingMaterial.sourcePath, "$usrTot.data.bag[1340]");
    assert.equal(statusJson.resources.items.yuanbao.sourcePath, "$usrTot.data.dmd");
    assert.equal(statusJson.resources.items.gold.sourcePath, "$usrTot.data.gld");
    assert.equal(statusJson.summary.pearlCount, 12);
    assert.equal(statusJson.summary.flowerShopCoinCount, 34);
    assert.equal(statusJson.summary.satinSilkCount, 45);
    assert.equal(statusJson.summary.buildingMaterialCount, 67);
    assert.equal(statusJson.summary.yuanbaoCount, 56);
    assert.equal(statusJson.summary.goldCount, 7890);
    assert.deepEqual(statusJson.flowerArtInventory.rows.slice(0, 2).map((row) => row.artId), [300102, 300101]);
    assert.match(statusJson.flowerArtInventory.rows[0].artName, /^百合瓷韵：/);
    assert.match(statusJson.flowerArtInventory.rows[0].artName, /白百合/);
    assert.equal(statusJson.flowerArtInventory.rows[0].artCount, 5);
    assert.equal(statusJson.flowerArtInventory.rows[0].salePrice, 143);
    assert.match(statusJson.flowerArtInventory.rows[0].vaseText, /3001/);
    assert.match(statusJson.flowerArtInventory.rows[0].flowersText, /白百合/);
    const statusMd = fs.readFileSync(path.join(outDir, "garden-status.md"), "utf8");
    assert.match(statusMd, /珍珠/);
    assert.match(statusMd, /花坊币/);
    assert.match(statusMd, /丝绸\/绸缎/);
    assert.match(statusMd, /建材/);
    assert.match(statusMd, /花艺库存/);
    assert.match(statusMd, /百合瓷韵/);
    assert.match(statusMd, /未在放行列表的已知收益订单标记为暂时没货并按官方按钮拒绝/);
    assert.doesNotMatch(statusMd, /保持待处理，不制作、不提交、不拒绝/);
    const statusHtml = fs.readFileSync(path.join(outDir, "garden-status.html"), "utf8");
    assert.match(statusHtml, /未在放行列表的已知收益订单标记为暂时没货并按官方按钮拒绝/);
    assert.doesNotMatch(statusHtml, /保持待处理，不制作、不提交、不拒绝/);
    assert.doesNotMatch(statusHtml, /\.section\s*\{[^}]*max-height/i);
    assert.doesNotMatch(statusHtml, /\.section\s*\{[^}]*overflow:\s*auto/i);
    const cultivatedIndex = statusHtml.indexOf("花朵库存明细");
    const landIndex = statusHtml.indexOf("土地种植明细");
    const flowerArtIndex = statusHtml.indexOf("花艺库存");
    const customerIndex = statusHtml.indexOf("顾客订单状态");
    const runHistoryIndex = statusHtml.indexOf("本次启动记录（顾客检查");
    assert.ok(cultivatedIndex >= 0, "garden-status.html should include flower inventory details");
    assert.ok(landIndex > cultivatedIndex, "land planting details should follow flower inventory details");
    assert.ok(flowerArtIndex > landIndex, "flower art inventory should follow land planting details");
    assert.ok(customerIndex > flowerArtIndex, "customer order status should follow flower art inventory");
    assert.ok(runHistoryIndex > customerIndex, "startup customer run history should follow customer order status");
    assert.ok(Array.isArray(statusJson.plantCandidatesSorted));
  } finally {
    console.log = oldLog;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle shows owned and acquired but uncultivated flowers in status inventory", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-flower-inventory-source-"));
  const oldEnv = { ...process.env };
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_WATER: "0",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?flower-inventory-source-test=${Date.now()}`);
    const sync = makeSync({}, 0);
    Object.assign(sync.$usrTot.data.bag, {
      23001: 20,
      23087: 7,
      23280: 1,
      23088: 2,
      1403: 5,
    });
    sync.cultivateTot.cultivateMap = {
      23001: { flowerId: 23001, lvl: 2, cTime: "2026-06-16T00:00:00.000Z" },
      23088: { flowerId: 23088, lvl: 1, cTime: "2026-06-17T00:00:00.000Z" },
    };
    const ws = {
      async request(iface) {
        if (iface === "gs.usrLand.refresh") return raw(sync);
        if (iface === "gs.usr.heartTick") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", sync, 1);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    const rowsById = new Map(statusJson.inventorySorted.map((row) => [row.flowerId, row]));
    assert.equal(statusJson.inventoryScope, "owned/acquired flower inventory plus cultivated and planted flowers");
    assert.deepEqual(statusJson.inventorySorted.map((row) => row.flowerId), [23001, 23280, 23088, 23087]);
    assert.deepEqual(statusJson.uncultivatedInventorySorted.map((row) => row.flowerId), [23088, 23280, 23087]);
    assert.equal(rowsById.get(23001).cultivated, true);
    assert.equal(rowsById.get(23001).cultivatedText, "是");
    assert.equal(rowsById.get(23087).count, 7);
    assert.equal(rowsById.get(23087).cultivated, false);
    assert.equal(rowsById.get(23087).cultivatedText, "否");
    assert.match(rowsById.get(23087).acquisitionText, /花坊兑换/);
    assert.equal(rowsById.get(23280).cultivated, false);
    assert.match(rowsById.get(23280).acquisitionText, /首充壕礼/);
    assert.equal(rowsById.get(23088).cultivated, false);
    assert.equal(rowsById.get(23088).cultivatedText, "否（等级1）");
    assert.match(rowsById.get(23088).acquisitionText, /累计充值/);
    assert.match(rowsById.get(23087).missingCultivationCostText, /除螨液 \(1403\) x15/);
    assert.notEqual(rowsById.get(23087).missingCultivationCostText, rowsById.get(23087).cultivationCostText);

    const statusMd = fs.readFileSync(path.join(outDir, "garden-status.md"), "utf8");
    const statusHtml = fs.readFileSync(path.join(outDir, "garden-status.html"), "utf8");
    assert.match(statusMd, /## 已培育花库存/);
    assert.match(statusMd, /## 未培育花库存/);
    assert.doesNotMatch(statusMd, /\| 花名 \| flowerId \| 库存 \| 培育等级 \| 是否已培育 \|/);
    assert.match(statusMd, /\| 花名 \| flowerId \| 库存 \| 培育等级 \| 获取途径 \| 收获间隔时间 \| 当前种植数 \| 培育时间 \|/);
    assert.match(statusMd, /\| 花名 \| flowerId \| 库存 \| 培育等级 \| 获取途径 \| 收获间隔时间 \| 培育时间 \| 培育所需材料 \| 缺少的材料清单 \|/);
    assert.doesNotMatch(statusMd, /\| 花名 \| flowerId \| 库存 \| 培育等级 \| 获取途径 \| 收获间隔时间 \| 基础时间 \| 进阶扣减 \|/);
    assert.match(statusMd, /获取途径/);
    assert.match(statusMd, /培育所需材料/);
    assert.match(statusMd, /缺少的材料清单/);
    assert.match(statusMd, /花坊兑换/);
    assert.match(statusMd, /除螨液.*1403.*20/);
    assert.match(statusMd, /除螨液.*1403.*15/);
    assert.match(statusHtml, /已培育花库存/);
    assert.match(statusHtml, /未培育花库存/);
    assert.doesNotMatch(statusHtml, /<th>是否已培育<\/th>/);
    assert.doesNotMatch(statusHtml, /<th>基础时间<\/th>/);
    assert.doesNotMatch(statusHtml, /<th>进阶扣减<\/th>/);
    assert.match(statusHtml, /<th>培育所需材料<\/th>/);
    assert.match(statusHtml, /<th>缺少的材料清单<\/th>/);
    assert.match(statusHtml, /获取途径/);
    assert.match(statusHtml, /首充壕礼/);
    assert.match(statusHtml, /除螨液 \(1403\) x15/);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
