import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
  assignCycleEnv,
  getLevelUpMainTaskForTest,
  getResidentOrderMainTaskForTest,
  makeSync,
  raw,
  withDefaultExperienceLazySync,
  cycleTestSettingsPath,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：主线任务展示与材料刷新。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle renders main task status details when current task id is missing", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-main-task-missing-id-"));
  const oldEnv = { ...process.env };
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_SUBMIT_MAIN_TASKS: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?main-task-missing-id-test=${Date.now()}`);
    const sync = makeSync({}, 0);
    sync.taskTot = {
      main: {
        curValue: 64,
        recvMap: {},
      },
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
    assert.equal(statusJson.mainTasks.status, "no-current-task");
    assert.equal(statusJson.mainTasks.curValue, 64);
    assert.match(statusJson.mainTasks.detailText, /当前任务详情：暂无当前主线任务/);

    const statusHtml = fs.readFileSync(path.join(outDir, "garden-status.html"), "utf8");
    assert.match(statusHtml, /主线任务状态/);
    assert.match(statusHtml, /暂无当前主线任务/);
    assert.match(statusHtml, /taskTot\.main/);
    assert.match(statusHtml, />64</);
    assert.doesNotMatch(statusHtml, /暂无主线任务状态/);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle submits ordinary resident orders beyond resident main task remaining progress", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-ordinary-resident-"));
  const settingsPath = cycleTestSettingsPath(outDir);
  const oldEnv = { ...process.env };
  const oldNow = Date.now;
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  Date.now = () => nowMs;
  fs.writeFileSync(settingsPath, JSON.stringify({ ...VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
    autoSubmitOrdinaryResidentOrdersForLevelUp: true,
    experienceGuardThresholdPercent: 0,
    // 工单板当日完成 240>200：显式关闭每日上限，本用例只验证主线剩余进度不拦截。
    residentOrderDailyTarget: 0,
  }), "utf8");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    EXPERIENCE_GUARD_STATE_PATH: path.join(outDir, "experience-guard.json"),
    AUTO_HANDLE_TEAM_ORDERS: "1",
    AUTO_SUBMIT_SPECIAL_ORDERS: "1",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_SUBMIT_MAIN_TASKS: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?ordinary-resident-cycle-test=${Date.now()}`);
    const task = getResidentOrderMainTaskForTest();
    const taskId = Number(task.id);
    const targetValue = Number(task.value);
    let currentSync = {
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
          curValue: targetValue - 2,
          recvMap: {},
        },
      },
      orderTeamTot: {
        orderTeam: { status: 0 },
      },
      orderFlowerTot: {
        orderFlower: {
          orderMap: {
            301: { boxId: 301, finishCnt: 0, flowers: [[23001, 1]], isVideo: 0, cTime: "2026-06-16T00:30:00.000Z", cdTime: "2026-06-16T01:00:00.000Z" },
            302: { boxId: 302, finishCnt: 0, flowers: [[23001, 1]], isVideo: 0, cTime: "2026-06-16T00:30:00.000Z", cdTime: "2026-06-16T01:00:00.000Z" },
            303: { boxId: 303, finishCnt: 0, flowers: [[23001, 1]], isVideo: 0, cTime: "2026-06-16T00:30:00.000Z", cdTime: "2026-06-16T01:00:00.000Z" },
          },
          orderSatin: {},
          orderDecorate: {},
        },
      },
    };
    const requestLog = [];
    let checkpointCount = 0;
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(currentSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({ taskTot: currentSync.taskTot });
        if (iface === "gs.orderFlower.enter") return raw(currentSync);
        if (iface === "gs.orderFlower.finishOrder") {
          delete currentSync.orderFlowerTot.orderFlower.orderMap[args.boxId];
          currentSync.taskTot.main.curValue += 1;
          currentSync = {
            ...currentSync,
            orderTeamTot: {
              orderTeam: {
                status: 2,
                startTime: nowMs,
                orderNum: 1,
                flowerId: 23001,
              },
            },
          };
          return raw({
            taskTot: currentSync.taskTot,
            orderFlowerTot: currentSync.orderFlowerTot,
            orderTeamTot: currentSync.orderTeamTot,
          });
        }
        if (iface === "gs.orderTeam.submitOrder") {
          checkpointCount += 1;
          currentSync = {
            ...currentSync,
            checkpointMarker: checkpointCount,
            orderTeamTot: { orderTeam: { status: 0 } },
          };
          return raw({
            checkpointMarker: checkpointCount,
            orderTeamTot: currentSync.orderTeamTot,
          });
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const result = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", currentSync, 1);

    assert.deepEqual(
      requestLog
        .filter((entry) => entry.iface === "gs.orderFlower.finishOrder")
        .map((entry) => entry.args),
      [
        { boxId: 301 },
        { boxId: 302 },
        { boxId: 303 },
      ],
    );
    assert.equal(currentSync.taskTot.main.curValue, targetValue + 1);
    assert.equal(Object.hasOwn(currentSync.orderFlowerTot.orderFlower.orderMap, 303), false);
    assert.deepEqual(
      requestLog
        .map((entry) => entry.iface)
        .filter((iface) => ["gs.orderFlower.finishOrder", "gs.orderTeam.submitOrder"].includes(iface)),
      [
        "gs.orderFlower.finishOrder",
        "gs.orderTeam.submitOrder",
        "gs.orderFlower.finishOrder",
        "gs.orderTeam.submitOrder",
        "gs.orderFlower.finishOrder",
        "gs.orderTeam.submitOrder",
      ],
    );
    assert.equal(checkpointCount, 3);
    assert.equal(result.checkpointMarker, 3);
    assert.equal(requestLog.some((entry) => entry.args?.isCost === true), false);
    for (const finishEntry of requestLog.filter(
      (entry) => entry.iface === "gs.orderFlower.finishOrder",
    )) {
      const finishIndex = requestLog.indexOf(finishEntry);
      const checkpointIndex = requestLog.findIndex(
        (entry, index) => index > finishIndex && entry.iface === "gs.orderTeam.submitOrder",
      );
      const lazySyncIndex = requestLog.findIndex(
        (entry, index) => index > checkpointIndex && entry.iface === "gs.usr.lazySync",
      );
      const orderEnterIndex = requestLog.findIndex(
        (entry, index) => index > lazySyncIndex && entry.iface === "gs.orderFlower.enter",
      );
      assert.ok(checkpointIndex > finishIndex, "team checkpoint must follow each ordinary submit");
      assert.ok(lazySyncIndex > checkpointIndex, "lazySync must follow each team checkpoint");
      assert.ok(orderEnterIndex > lazySyncIndex, "orderFlower.enter must follow each lazySync");
    }

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.ordinaryResidentOrderSubmittedCount, 3);
    assert.equal(statusJson.ordinaryResidentOrders.submittedCount, 3);
    assert.equal(statusJson.ordinaryResidentOrders.mainTaskStatusAfter.canProgressResidentOrderMainTask, false);
    assert.equal(statusJson.ordinaryResidentOrders.pendingAutoSubmitActions.length, 0);
    assert.deepEqual(
      statusJson.ordinaryResidentOrders.orders
        .filter((order) => order.refillPending)
        .map((order) => [order.boxId, order.status, order.remainingMs]),
      [
        [301, "refill-cooldown", 42_000],
        [302, "refill-cooldown", 42_000],
        [303, "refill-cooldown", 42_000],
      ],
    );
  } finally {
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle submits ordinary resident orders with an unfinished level-up main task", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-ordinary-level-up-"));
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
    autoSubmitOrdinaryResidentOrdersForLevelUp: true,
    experienceGuardThresholdPercent: 0,
    // 工单板当日完成 240>200：显式关闭每日上限，本用例只验证升级主线任务不拦截。
    residentOrderDailyTarget: 0,
  }), "utf8");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    EXPERIENCE_GUARD_STATE_PATH: path.join(outDir, "experience-guard.json"),
    AUTO_SUBMIT_SPECIAL_ORDERS: "1",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_SUBMIT_MAIN_TASKS: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?ordinary-level-up-cycle-test=${Date.now()}`);
    const task = getLevelUpMainTaskForTest();
    const taskId = Number(task.id);
    const targetValue = Number(task.value);
    const currentSync = {
      ...makeSync({}, 0),
      videoDouble: { eTime: "2026-06-16T03:00:00.000Z" },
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
            501: { boxId: 501, finishCnt: 0, flowers: [[23001, 1]], isVideo: 0, cTime: "2026-06-16T00:30:00.000Z", cdTime: "2026-06-16T01:00:00.000Z" },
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

    assert.deepEqual(
      requestLog
        .filter((entry) => entry.iface === "gs.orderFlower.finishOrder")
        .map((entry) => entry.args),
      [
        { boxId: 501 },
      ],
    );
    assert.equal(requestLog.some((entry) => entry.iface === "gs.usr.lazySync"), true);
    assert.equal(requestLog.some((entry) => entry.iface === "gs.orderFlower.enter"), true);

    const parsedLogs = logs
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
    assert.equal(parsedLogs.some((entry) => entry.step === "ordinaryResidentOrderSubmitPlan" && entry.gateReason === "ordinary-order-ready" && entry.ordinaryAutoSubmitEnabled === true), true);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.ordinaryResidentOrderSubmittedCount, 1);
    assert.equal(statusJson.ordinaryResidentOrders.submittedCount, 1);
    assert.equal(statusJson.ordinaryResidentOrders.levelUpAutoSubmitEnabled, true);
    assert.equal(statusJson.ordinaryResidentOrders.mainTaskStatusAfter.isLevelUpMainTask, true);
    assert.equal(statusJson.ordinaryResidentOrders.mainTaskStatusAfter.canSubmitOrdinaryResidentOrderForMainTask, true);
    assert.equal(statusJson.ordinaryResidentOrders.pendingAutoSubmitActions.length, 0);
    assert.match(statusJson.ordinaryResidentOrders.autoSubmitRule, /independent of main-task type/);
  } finally {
    console.log = oldLog;
    Date.now = oldNow;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
