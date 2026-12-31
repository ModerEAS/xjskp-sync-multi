import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  assignCycleEnv,
  getResidentOrderMainTaskForTest,
  makeSync,
  raw,
  withDefaultExperienceLazySync,
  cycleTestSettingsPath,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：居民订单日目标与失败记录。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle submits ordinary resident orders with the switch on regardless of main-task state", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-ordinary-main-task-independent-"));
  const settingsPath = cycleTestSettingsPath(outDir);
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  Date.now = () => Date.parse("2026-06-16T02:00:00.000Z");
  fs.writeFileSync(settingsPath, JSON.stringify({
    autoSubmitOrdinaryResidentOrdersForLevelUp: true,
    experienceGuardThresholdPercent: 0,
    // 本用例只验证“与主线任务无关”：工单板当日已完成数>200 时会被每日上限默认拦截，故显式关闭上限。
    residentOrderDailyTarget: 0,
  }), "utf8");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    EXPERIENCE_GUARD_STATE_PATH: path.join(outDir, "experience-guard.json"),
    AUTO_SUBMIT_SPECIAL_ORDERS: "1",
    AUTO_SUBMIT_ORDINARY_RESIDENT_ORDERS: "1",
    ORDINARY_RESIDENT_ORDER_MAX_STEPS_PER_CYCLE: "1",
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?ordinary-main-task-independent-cycle-test=${Date.now()}`);
    const residentTask = getResidentOrderMainTaskForTest();
    const residentTaskId = Number(residentTask.id);
    const targetValue = Number(residentTask.value);
    const makeOrdinarySync = (taskMain, boxId) => {
      const base = makeSync({}, 99);
      return {
      ...base,
      videoDouble: { eTime: "2026-06-16T03:00:00.000Z" },
      $usrTot: {
        ...base.$usrTot,
        cntMap: {
          109: { type: 109, tdyCnt: 121, rTime: "2026-06-16T01:00:00.000Z" },
          116: { type: 116, tdyCnt: 121, rTime: "2026-06-16T01:00:00.000Z" },
        },
      },
      taskTot: taskMain == null ? {} : { main: taskMain },
      orderFlowerTot: {
        orderFlower: {
          orderMap: {
            [boxId]: {
              boxId,
              finishCnt: 0,
              flowers: [[23001, 1]],
              isVideo: 0,
              cTime: "2026-06-16T00:30:00.000Z",
              cdTime: "2026-06-16T01:00:00.000Z",
            },
          },
          orderSatin: {},
          orderDecorate: {},
        },
      },
      };
    };
    const cases = [
      [null, 601],
      [{ curTaskId: 1, curValue: 0, recvMap: {} }, 602],
      [{ curTaskId: residentTaskId, curValue: targetValue, recvMap: {} }, 603],
      [{ curTaskId: residentTaskId, curValue: targetValue, recvMap: { [residentTaskId]: 1 } }, 604],
    ];

    for (const [taskMain, boxId] of cases) {
      const sync = makeOrdinarySync(taskMain, boxId);
      const requestLog = [];
      const ws = {
        async request(iface, args) {
          requestLog.push({ iface, args });
          if (iface === "gs.usrLand.refresh") return raw(sync);
          if (iface === "gs.usr.heartTick") return raw({});
          if (iface === "gs.usr.lazySync") return raw({ taskTot: sync.taskTot });
          if (iface === "gs.orderFlower.enter") return raw(sync);
          if (iface === "gs.orderFlower.finishOrder") return raw({});
          throw new Error(`unexpected iface ${iface}`);
        },
      };

      await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", sync, 1);

      assert.deepEqual(
        requestLog
          .filter((entry) => entry.iface === "gs.orderFlower.finishOrder")
          .map((entry) => entry.args),
        [{ boxId }],
        `expected ordinary order ${boxId} to submit for task state ${JSON.stringify(taskMain)}`,
      );
    }

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.ordinaryResidentOrders.ordinaryAutoSubmitEnabled, true);
    assert.equal(statusJson.ordinaryResidentOrders.ordinaryResidentOrderGateReason, "ordinary-order-ready");
    assert.match(
      statusJson.ordinaryResidentOrders.autoSubmitRule,
      /independent of main-task type, progress, and receive status/,
    );
    const ordinaryQueueRow = statusJson.automationQueue.rows.find(
      (row) => row.area === "普通居民订单",
    );
    assert.equal(ordinaryQueueRow?.gateReason, "ordinary-order-ready");
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle stops ordinary resident orders at the account daily target setting", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-ordinary-daily-target-"));
  const settingsPath = cycleTestSettingsPath(outDir);
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  Date.now = () => Date.parse("2026-06-16T02:00:00.000Z");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    EXPERIENCE_GUARD_STATE_PATH: path.join(outDir, "experience-guard.json"),
    AUTO_SUBMIT_SPECIAL_ORDERS: "1",
    AUTO_SUBMIT_VIDEO_ORDERS: "0",
    AUTO_SUBMIT_ORDINARY_RESIDENT_ORDERS: "1",
    ORDINARY_RESIDENT_ORDER_MAX_STEPS_PER_CYCLE: "1",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_SUBMIT_PALACE_ORDERS: "0",
    AUTO_SUBMIT_MAIN_TASKS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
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
    const { runGardenCycle } = await import(
      `./inspect-garden-dryrun.mjs?ordinary-daily-target-cycle-test=${Date.now()}`
    );
    const makeDailyTargetSync = (boxId) => {
      const base = makeSync({}, 99);
      return {
        ...base,
        videoDouble: { eTime: "2026-06-16T03:00:00.000Z" },
        $usrTot: {
          ...base.$usrTot,
          cntMap: {
            105: { tdyCnt: 1, rTime: "2026-06-16T01:00:00.000Z" },
            109: { type: 109, tdyCnt: 1, rTime: "2026-06-16T01:00:00.000Z" },
            116: { type: 116, tdyCnt: 1, rTime: "2026-06-16T01:00:00.000Z" },
          },
        },
        orderFlowerTot: {
          orderFlower: {
            orderMap: {
              [boxId]: {
                boxId,
                finishCnt: 0,
                flowers: [[23001, 1]],
                isVideo: 0,
                cTime: "2026-06-16T00:30:00.000Z",
                cdTime: "2026-06-16T01:00:00.000Z",
              },
            },
            orderSatin: {
              finishCnt: 0,
              flowers: [[23001, 1]],
              isVideo: 0,
              cTime: "2026-06-16T00:30:00.000Z",
              cdTime: "2026-06-16T01:00:00.000Z",
            },
            orderDecorate: {},
          },
        },
      };
    };
    const runCase = async (settings, boxId) => {
      fs.writeFileSync(settingsPath, JSON.stringify({
        autoSubmitOrdinaryResidentOrdersForLevelUp: true,
        experienceGuardThresholdPercent: 0,
        ...settings,
      }), "utf8");
      const sync = makeDailyTargetSync(boxId);
      const requestLog = [];
      const ws = {
        async request(iface, args) {
          requestLog.push({ iface, args });
          if (iface === "gs.usrLand.refresh") return raw(sync);
          if (iface === "gs.usr.heartTick") return raw({});
          if (iface === "gs.usr.lazySync") return raw({ taskTot: sync.taskTot });
          if (iface === "gs.orderFlower.enter") return raw(sync);
          if (iface === "gs.orderFlower.finishOrder") return raw({});
          if (iface === "gs.orderFlower.finishSatinOrder") return raw({});
          throw new Error(`unexpected iface ${iface}`);
        },
      };
      await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", sync, 1);
      const statusJson = JSON.parse(
        fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"),
      );
      return {
        finishArgs: requestLog
          .filter((entry) => entry.iface === "gs.orderFlower.finishOrder")
          .map((entry) => entry.args),
        satinFinishCount: requestLog.filter(
          (entry) => entry.iface === "gs.orderFlower.finishSatinOrder",
        ).length,
        statusJson,
      };
    };

    // 每日目标 1 单、今日已完成 1 单：不提交，原因 resident-order-daily-target-reached
    const reached = await runCase({ residentOrderDailyTarget: 1 }, 601);
    assert.deepEqual(reached.finishArgs, []);
    assert.equal(reached.satinFinishCount, 0);
    assert.equal(
      reached.statusJson.ordinaryResidentOrders.ordinaryResidentOrderGateReason,
      "resident-order-daily-target-reached",
    );
    assert.equal(reached.statusJson.specialOrders.residentBoard.dailyTarget.target, 1);
    assert.equal(reached.statusJson.specialOrders.residentBoard.dailyTarget.currentCount, 1);
    assert.equal(reached.statusJson.specialOrders.residentBoard.dailyTarget.reached, true);
    const reachedQueueRow = reached.statusJson.automationQueue.rows.find(
      (row) => row.area === "普通居民订单",
    );
    assert.equal(reachedQueueRow?.gateReason, "resident-order-daily-target-reached");
    assert.match(reachedQueueRow?.rule || "", /1 单/);

    // 0 = 关闭上限：同样今日已完成 1 单，但不再拦截
    const disabled = await runCase({ residentOrderDailyTarget: 0 }, 602);
    assert.deepEqual(disabled.finishArgs, [{ boxId: 602 }]);
    assert.equal(disabled.satinFinishCount, 1);
    assert.equal(
      disabled.statusJson.ordinaryResidentOrders.ordinaryResidentOrderGateReason,
      "ordinary-order-ready",
    );
    assert.equal(disabled.statusJson.specialOrders.residentBoard.dailyTarget.enabled, false);
    assert.equal(disabled.statusJson.specialOrders.residentBoard.dailyTarget.reached, false);
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle records an ordinary order failure and stops the remaining ordinary batch", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-ordinary-failure-"));
  const settingsPath = cycleTestSettingsPath(outDir);
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  Date.now = () => Date.parse("2026-06-16T02:00:00.000Z");
  fs.writeFileSync(settingsPath, JSON.stringify({
    autoSubmitOrdinaryResidentOrdersForLevelUp: true,
    experienceGuardThresholdPercent: 0,
    // 工单板当日完成 240>200：显式关闭每日上限，本用例只验证失败后停止剩余批量。
    residentOrderDailyTarget: 0,
  }), "utf8");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    EXPERIENCE_GUARD_STATE_PATH: path.join(outDir, "experience-guard.json"),
    AUTO_SUBMIT_SPECIAL_ORDERS: "1",
    AUTO_SUBMIT_ORDINARY_RESIDENT_ORDERS: "1",
    ORDINARY_RESIDENT_ORDER_MAX_STEPS_PER_CYCLE: "3",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_SUBMIT_PALACE_ORDERS: "0",
    AUTO_SUBMIT_MAIN_TASKS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?ordinary-failure-cycle-test=${Date.now()}`);
    const base = makeSync({}, 99);
    const sync = {
      ...base,
      videoDouble: { eTime: "2026-06-16T03:00:00.000Z" },
      $usrTot: {
        ...base.$usrTot,
        cntMap: {
          109: { type: 109, tdyCnt: 121, rTime: "2026-06-16T01:00:00.000Z" },
          116: { type: 116, tdyCnt: 121, rTime: "2026-06-16T01:00:00.000Z" },
        },
      },
      taskTot: {},
      orderFlowerTot: {
        orderFlower: {
          orderMap: {
            801: { boxId: 801, finishCnt: 0, flowers: [[23001, 1]], isVideo: 0, cTime: "2026-06-16T00:30:00.000Z", cdTime: "2026-06-16T01:00:00.000Z" },
            802: { boxId: 802, finishCnt: 0, flowers: [[23001, 1]], isVideo: 0, cTime: "2026-06-16T00:30:00.000Z", cdTime: "2026-06-16T01:00:00.000Z" },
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
        if (iface === "gs.usrLand.refresh") return raw(sync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({ taskTot: sync.taskTot });
        if (iface === "gs.orderFlower.enter") return raw(sync);
        if (iface === "gs.orderFlower.finishOrder") throw new Error("ordinary-finish-failed");
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(ws, "test-token", sync, 1);

    assert.deepEqual(
      requestLog
        .filter((entry) => entry.iface === "gs.orderFlower.finishOrder")
        .map((entry) => entry.args),
      [{ boxId: 801 }],
    );
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.ordinaryResidentOrders.submittedCount, 0);
    assert.equal(statusJson.ordinaryResidentOrders.failedActions.length, 1);
    assert.equal(statusJson.ordinaryResidentOrders.failedActions[0].message, "ordinary-finish-failed");
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
