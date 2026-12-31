import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  assignCycleEnv,
  getLevelUpMainTaskForTest,
  getResidentOrderMainTaskForTest,
  makeSync,
  raw,
  withDefaultExperienceLazySync,
  cycleTestSettingsPath,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：居民订单提交（与主任务进度无关）。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle single-sample validation submits exactly one ordinary order without profile or special-order changes", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-ordinary-single-sample-"));
  const settingsPath = cycleTestSettingsPath(outDir);
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const oldLog = console.log;
  const logs = [];
  Date.now = () => Date.parse("2026-06-16T02:00:00.000Z");
  console.log = (line = "") => {
    logs.push(String(line));
  };
  fs.writeFileSync(settingsPath, JSON.stringify({
    autoSubmitOrdinaryResidentOrdersForLevelUp: false,
    experienceGuardThresholdPercent: 0,
  }), "utf8");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    EXPERIENCE_GUARD_STATE_PATH: path.join(outDir, "experience-guard.json"),
    ACTION: "auto-loop",
    MAX_CYCLES: "1",
    ORDINARY_RESIDENT_ORDER_SINGLE_SAMPLE: "1",
    ORDINARY_RESIDENT_ORDER_MAX_STEPS_PER_CYCLE: "1",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_ORDINARY_RESIDENT_ORDERS: "1",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_SUBMIT_PALACE_ORDERS: "0",
    AUTO_SUBMIT_MAIN_TASKS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_HANDLE_GARDEN_LAND: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_HANDLE_FML_LAND: "0",
    AUTO_HANDLE_FREE_WATER: "0",
    AUTO_HANDLE_WATERWHEEL: "0",
    AUTO_HANDLE_MATERIAL_SHOP: "0",
    AUTO_WATER: "0",
    AUTO_SPEEDUP_FREE: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?ordinary-single-sample-cycle-test=${Date.now()}`);
    const task = getLevelUpMainTaskForTest();
    const taskId = Number(task.id);
    const targetValue = Number(task.value);
    const currentSync = {
      ...makeSync({
        1001: {
          flowerId: 23001,
          state: 3,
          lvl: 2,
          nextTime: "2026-06-16T01:00:00.000Z",
          harvestCnt: 0,
        },
      }, 0),
      videoDouble: { eTime: "2026-06-16T03:00:00.000Z" },
      $usrTot: {
        data: {
          lvl: 40,
          lvlExp: 1000000,
          nextExp: 10000000,
          bag: {
            7: 99,
            23001: 99,
          },
        },
        cntMap: {
          109: { type: 109, tdyCnt: 65, rTime: "2026-06-16T01:00:00.000Z" },
          116: { type: 116, tdyCnt: 67, rTime: "2026-06-16T01:00:00.000Z" },
        },
      },
      taskTot: {
        main: {
          curTaskId: taskId,
          curValue: targetValue - 1,
          recvMap: {},
        },
      },
      orderFlowerTot: {
        orderFlower: {
          orderMap: {
            501: { boxId: 501, finishCnt: 0, flowers: [[23001, 1]], isVideo: 0, cTime: "2026-06-16T00:30:00.000Z", cdTime: "2026-06-16T01:00:00.000Z" },
            502: { boxId: 502, finishCnt: 0, flowers: [[23001, 1]], isVideo: 0, cTime: "2026-06-16T00:30:00.000Z", cdTime: "2026-06-16T01:00:00.000Z" },
          },
          orderSatin: {},
          orderDecorate: {},
        },
      },
    };
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({ taskTot: currentSync.taskTot });
        if (iface === "gs.orderFlower.enter") return raw(currentSync);
        if (iface === "gs.orderFlower.finishOrder") {
          delete currentSync.orderFlowerTot.orderFlower.orderMap[args.boxId];
          return raw({
            taskTot: currentSync.taskTot,
            orderFlowerTot: currentSync.orderFlowerTot,
          });
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1);

    const parsedLogs = logs
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
    assert.deepEqual(
      requestLog
        .filter((entry) => entry.iface === "gs.orderFlower.finishOrder")
        .map((entry) => entry.args),
      [{ boxId: 501 }],
      JSON.stringify(parsedLogs.filter((entry) => /ordinaryResident|experience|cycleError/i.test(entry.step || ""))),
    );
    assert.equal(
      requestLog.some((entry) => [
        "gs.orderFlower.finishSatinOrder",
        "gs.orderFlower.finishDecorateOrder",
      ].includes(entry.iface)),
      false,
    );
    assert.equal(
      requestLog.some((entry) => [
        "gs.usrLand.harvest",
        "gs.usrLand.plant",
        "gs.usrLand.plantBatch",
        "gs.usrLand.water",
        "gs.usrLand.waterBatch",
      ].includes(entry.iface)),
      false,
    );
    assert.equal(
      JSON.parse(fs.readFileSync(settingsPath, "utf8"))
        .autoSubmitOrdinaryResidentOrdersForLevelUp,
      false,
    );

    assert.equal(
      parsedLogs.some((entry) => (
        entry.step === "ordinaryResidentOrderSubmitPlan"
        && entry.singleSampleValidationEnabled === true
        && entry.specialDailyLimitBypassed === true
      )),
      true,
    );
    assert.equal(
      parsedLogs.some((entry) => entry.step === "ordinaryResidentOrderSubmitLimitReached" && entry.maxSteps === 1),
      true,
    );

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.ordinaryResidentOrderSubmittedCount, 1);
    assert.equal(statusJson.ordinaryResidentOrders.submittedCount, 1);
    assert.equal(statusJson.ordinaryResidentOrders.singleSampleValidationEnabled, true);
    assert.equal(statusJson.ordinaryResidentOrders.specialDailyLimitBypassed, true);
    assert.equal(statusJson.ordinaryResidentOrders.satinDailyLimitReached, false);
    assert.equal(statusJson.ordinaryResidentOrders.decorateDailyLimitReached, false);
  } finally {
    console.log = oldLog;
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle skips ordinary resident order submit when profile setting is disabled", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-ordinary-setting-off-"));
  const settingsPath = cycleTestSettingsPath(outDir);
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const oldLog = console.log;
  const logs = [];
  Date.now = () => Date.parse("2026-06-16T02:00:00.000Z");
  console.log = (line = "") => {
    logs.push(String(line));
  };
  fs.writeFileSync(settingsPath, JSON.stringify({
    autoSubmitOrdinaryResidentOrdersForLevelUp: false,
  }), "utf8");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_SUBMIT_SPECIAL_ORDERS: "1",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_SUBMIT_MAIN_TASKS: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?ordinary-setting-off-test=${Date.now()}`);
    const task = getLevelUpMainTaskForTest();
    const taskId = Number(task.id);
    const targetValue = Number(task.value);
    const currentSync = {
      ...makeSync({}, 0),
      $usrTot: {
        data: {
          bag: {
            7: 99,
            23001: 99,
          },
        },
        cntMap: {
          109: { type: 109, tdyCnt: 121, rTime: "2026-06-16T01:00:00.000Z" },
          116: { type: 116, tdyCnt: 121, rTime: "2026-06-16T01:00:00.000Z" },
        },
      },
      taskTot: {
        main: {
          curTaskId: taskId,
          curValue: targetValue - 1,
          recvMap: {},
        },
      },
      orderFlowerTot: {
        orderFlower: {
          orderMap: {
            701: { boxId: 701, flowers: [[23001, 1]], isVideo: 0, cdTime: "2026-06-16T01:00:00.000Z" },
          },
          orderSatin: {},
          orderDecorate: {},
        },
      },
    };
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.orderFlower.enter") return raw(currentSync);
        if (iface === "gs.orderFlower.finishOrder") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1);

    assert.equal(requestLog.some((entry) => entry.iface === "gs.orderFlower.finishOrder"), false);
    const parsedLogs = logs
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
    assert.equal(parsedLogs.some((entry) => entry.step === "ordinaryResidentOrderSubmitSkip" && entry.reason === "ordinary-auto-submit-disabled-by-profile-setting"), true);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.ordinaryResidentOrders.ordinaryAutoSubmitEnabled, false);
    assert.equal(statusJson.ordinaryResidentOrders.levelUpAutoSubmitEnabled, false);
    assert.equal(statusJson.ordinaryResidentOrders.pendingAutoSubmitActions.length, 0);
    const ordinaryQueueRow = statusJson.automationQueue.rows.find((row) => row.area === "普通居民订单");
    assert.equal(ordinaryQueueRow.ordinaryAutoSubmitEnabled, false);
    assert.equal(ordinaryQueueRow.levelUpAutoSubmitEnabled, false);
    assert.match(ordinaryQueueRow.status, /自动提交普通居民订单开关关闭/);
  } finally {
    console.log = oldLog;
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle does not submit ordinary resident orders when the switch is disabled", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-ordinary-resident-closed-"));
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  Date.now = () => Date.parse("2026-06-16T02:00:00.000Z");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_SUBMIT_SPECIAL_ORDERS: "1",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_SUBMIT_MAIN_TASKS: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?ordinary-resident-closed-cycle-test=${Date.now()}`);
    const task = getResidentOrderMainTaskForTest();
    const residentTaskId = Number(task.id);
    const targetValue = Number(task.value);
    const makeCurrentSync = (taskTotMain) => ({
      ...makeSync({}, 0),
      $usrTot: {
        data: {
          bag: {
            7: 99,
            23001: 99,
          },
        },
        cntMap: {
          109: { type: 109, tdyCnt: 121, rTime: "2026-06-16T01:00:00.000Z" },
          116: { type: 116, tdyCnt: 121, rTime: "2026-06-16T01:00:00.000Z" },
        },
      },
      taskTot: {
        main: taskTotMain,
      },
      orderFlowerTot: {
        orderFlower: {
          orderMap: {
            401: { boxId: 401, flowers: [[23001, 1]], isVideo: 0, cdTime: "2026-06-16T01:00:00.000Z" },
          },
          orderSatin: {},
          orderDecorate: {},
        },
      },
    });

    for (const sync of [
      makeCurrentSync({ curTaskId: 1, curValue: 0, recvMap: {} }),
      makeCurrentSync({ curTaskId: residentTaskId, curValue: targetValue, recvMap: {} }),
    ]) {
      const requestLog = [];
      const ws = {
        async request(iface, args) {
          requestLog.push({ iface, args });
          if (iface === "gs.usrLand.refresh") return raw(sync);
          if (iface === "gs.usr.heartTick") return raw({});
          if (iface === "gs.orderFlower.enter") return raw(sync);
          if (iface === "gs.orderFlower.finishOrder") return raw({});
          throw new Error(`unexpected iface ${iface}`);
        },
      };

      await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", sync, 1);
      assert.equal(requestLog.some((entry) => entry.iface === "gs.orderFlower.finishOrder"), false);
    }
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
