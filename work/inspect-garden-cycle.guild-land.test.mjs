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

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：公会土地扫描与收获。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle scans guild land every 15 minutes and harvests mature guild flowers", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-fml-land-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const oldLog = console.log;
  const logs = [];
  let nowMs = Date.parse("2026-06-17T12:00:00.000Z");
  Date.now = () => nowMs;
  console.log = (text) => {
    logs.push(String(text));
  };
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_HANDLE_FML_LAND: "1",
    FML_LAND_SCAN_INTERVAL_SECONDS: "900",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?fml-land-cycle-test=${Date.now()}`);
    const requestLog = [];
    let currentSync = {
      ...makeSync({}, 0),
      fmlTot: {
        fmlLand: {
          landMap: {
            501: { flwId: 23001, lvl: 2, matureFlwCnt: 2 },
            502: { flwId: 23002, lvl: 2, matureFlwCnt: 0 },
          },
        },
      },
    };
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.fml.enter") return raw(currentSync);
        if (iface === "gs.fmlLand.harvest") {
          assert.deepEqual(args, { landIds: [501] });
          currentSync = {
            ...currentSync,
            fmlTot: {
              fmlLand: {
                landMap: {
                  501: { flwId: 23001, lvl: 2, matureFlwCnt: 0 },
                  502: { flwId: 23002, lvl: 2, matureFlwCnt: 0 },
                },
              },
            },
          };
          return raw({
            fmlTot: {
              fmlLand: {
                landMap: {
                  501: { flwId: 23001, lvl: 2, matureFlwCnt: 0 },
                },
              },
            },
          });
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const first = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1);
    nowMs += 5 * 60 * 1000;
    const second = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", first, 2);

    assert.equal(requestLog.filter((item) => item.iface === "gs.fml.enter").length, 1);
    assert.equal(requestLog.filter((item) => item.iface === "gs.fmlLand.harvest").length, 1);
    assert.equal(second.fmlTot.fmlLand.landMap[501].matureFlwCnt, 0);
    assert.equal(second.fmlTot.fmlLand.landMap[502].matureFlwCnt, 0);

    const scanLog = logs
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .find((entry) => entry?.step === "fmlLandScan");
    assert.deepEqual(scanLog.rows, [
      {
        landId: 501,
        flowerId: 23001,
        lvl: 2,
        matureFlwCnt: 2,
        estimatedMatureFlwCnt: 0,
        displayMatureFlwCnt: 2,
        stock: 10,
        canHarvest: true,
        matureSource: "server-matureFlwCnt",
        statusText: "可收获",
      },
      {
        landId: 502,
        flowerId: 23002,
        lvl: 2,
        matureFlwCnt: 0,
        estimatedMatureFlwCnt: 0,
        displayMatureFlwCnt: 0,
        stock: 10,
        canHarvest: false,
        matureSource: "missing-last-calc-time",
        statusText: "暂无成熟花朵",
      },
    ]);

    const statusHtml = fs.readFileSync(path.join(outDir, "garden-status.html"), "utf8");
    assert.match(statusHtml, /公会土地状态/);
    assert.match(statusHtml, /<td>501<\/td>/);
    assert.match(statusHtml, /<td>23001<\/td>/);
    assert.match(statusHtml, /<td>502<\/td>/);
    assert.match(statusHtml, /暂无成熟花朵/);
  } finally {
    console.log = oldLog;
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle harvests cached guild land maturity without waiting for the next scan window", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-fml-land-cached-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const oldLog = console.log;
  let nowMs = Date.parse("2026-06-17T12:00:00.000Z");
  Date.now = () => nowMs;
  console.log = () => {};
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_HANDLE_FML_LAND: "1",
    FML_LAND_SCAN_INTERVAL_SECONDS: "900",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?fml-land-cached-cycle-test=${Date.now()}`);
    const requestLog = [];
    let currentSync = {
      ...makeSync({}, 0),
      fmlTot: {
        fmlLand: {
          landMap: {
            503: { flwId: 23001, lvl: 2, matureFlwCnt: 0 },
          },
        },
      },
    };
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.fml.enter") return raw(currentSync);
        if (iface === "gs.fmlLand.harvest") {
          assert.deepEqual(args, { landIds: [503] });
          currentSync = {
            ...currentSync,
            fmlTot: {
              fmlLand: {
                landMap: {
                  503: { flwId: 23001, lvl: 2, matureFlwCnt: 0 },
                },
              },
            },
          };
          return raw(currentSync);
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const first = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1);
    nowMs += 5 * 60 * 1000;
    currentSync = {
      ...first,
      fmlTot: {
        fmlLand: {
          landMap: {
            503: { flwId: 23001, lvl: 2, matureFlwCnt: 2 },
          },
        },
      },
    };

    const second = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 2);

    assert.equal(requestLog.filter((item) => item.iface === "gs.fml.enter").length, 2);
    assert.equal(requestLog.filter((item) => item.iface === "gs.fmlLand.harvest").length, 1);
    assert.equal(second.fmlTot.fmlLand.landMap[503].matureFlwCnt, 0);
  } finally {
    console.log = oldLog;
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
