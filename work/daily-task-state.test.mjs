import assert from "node:assert/strict";
import test from "node:test";

import {
  DAILY_TASK_IFACES,
  estimateDailyTaskScore,
  getAutoSubmitDailyTaskActions,
  getDailyTaskEnterAction,
  loadDailyTaskConfig,
  summarizeDailyTaskStatus,
} from "./daily-task-state.mjs";

const NOW = Date.parse("2026-12-03T23:30:00+08:00");
const TODAY_U_TIME = "2026-12-03T00:00:05.000Z";
const YESTERDAY_U_TIME = "2026-12-02T00:00:05.000Z";

function makeSync(overrides = {}) {
  return {
    taskTot: {
      dly: {
        uTime: TODAY_U_TIME,
        score: 65,
        taskMap: {
          30060001: { targetCnt: 30 },
          30140001: { targetCnt: 100 },
          30150001: { targetCnt: 40 },
        },
        progress: { 3006: 30, 3014: 40, 3015: 40 },
        recvMap: { 3015: 1 },
        boxes: { 0: 1 },
        ...overrides,
      },
    },
  };
}

test("daily task config exposes the official score box tiers and task rows", () => {
  const config = loadDailyTaskConfig();
  assert.equal(config.available, true);
  assert.deepEqual(
    config.boxes.map((box) => [box.idx, box.target, box.giftId]),
    [[0, 30, 951], [1, 60, 952], [2, 100, 953]],
  );
  const residentTask = config.tasks.get("30060001");
  assert.equal(residentTask.type, 3006);
  assert.equal(residentTask.score, 20);
});

test("summarizeDailyTaskStatus reports ready tasks and claimable score boxes", () => {
  const status = summarizeDailyTaskStatus(makeSync(), { nowMs: NOW });
  assert.equal(status.exists, true);
  assert.equal(status.status, "ready");
  assert.equal(status.score, 65);
  assert.equal(status.boxText, "1/3");
  assert.equal(status.needsEnter, false);
  assert.deepEqual(status.tasks.map((task) => task.id), [30060001, 30140001, 30150001]);

  const residentTask = status.tasks.find((task) => task.id === 30060001);
  assert.equal(residentTask.progressText, "30/30");
  assert.equal(residentTask.canReceive, true);

  const decorativeTask = status.tasks.find((task) => task.id === 30150001);
  assert.equal(decorativeTask.received, true);
  assert.equal(decorativeTask.canReceive, false);

  assert.deepEqual(status.boxes.map((box) => [box.idx, box.claimed, box.claimable]), [
    [0, true, false],
    [1, false, true],
    [2, false, false],
  ]);
  assert.deepEqual(status.pendingReceiveIds, [30060001]);
  assert.deepEqual(status.claimableBoxIdx, [1]);
});

test("daily task actions receive tasks before score boxes", () => {
  const status = summarizeDailyTaskStatus(makeSync(), { nowMs: NOW });
  const actions = getAutoSubmitDailyTaskActions(status);
  assert.deepEqual(actions.map((action) => [action.kind, action.iface, action.args]), [
    ["dailyTask", DAILY_TASK_IFACES.recv, { id: 30060001 }],
    ["dailyTaskBox", DAILY_TASK_IFACES.recvBox, { idx: 1 }],
  ]);
});

test("daily task data without state requires gs.taskDly.enter", () => {
  const status = summarizeDailyTaskStatus({}, { nowMs: NOW });
  assert.equal(status.exists, false);
  assert.equal(status.needsEnter, true);
  assert.deepEqual(getDailyTaskEnterAction(status), {
    type: "enterDailyTask",
    kind: "dailyTaskEnter",
    iface: DAILY_TASK_IFACES.enter,
    args: {},
    reason: "state-missing",
  });
  assert.equal(getAutoSubmitDailyTaskActions(status).length, 0);
});

test("stale daily task day still requires enter so progress is refreshed", () => {
  const status = summarizeDailyTaskStatus(makeSync({ uTime: YESTERDAY_U_TIME }), { nowMs: NOW });
  assert.equal(status.needsEnter, true);
  assert.equal(status.refreshReason, "day-refresh");
  assert.equal(getDailyTaskEnterAction(status)?.iface, DAILY_TASK_IFACES.enter);
});

test("missing state score falls back to the received-task score lower bound", () => {
  const sync = makeSync();
  delete sync.taskTot.dly.score;
  const status = summarizeDailyTaskStatus(sync, { nowMs: NOW });
  // 已领取任务 30150001（c_task_dly.score=15）→ 活跃分下限 15，仍不足以领 30 分宝箱
  assert.equal(status.stateScore, null);
  assert.equal(status.estimatedScore, 15);
  assert.equal(status.score, 15);
  assert.equal(status.scoreSource, "estimated");
  assert.deepEqual(status.claimableBoxIdx, []);
  const boxActions = getAutoSubmitDailyTaskActions(status).filter((action) => action.kind === "dailyTaskBox");
  assert.equal(boxActions.length, 0);
});

test("estimateDailyTaskScore sums only received task scores", () => {
  assert.equal(estimateDailyTaskScore([]), null);
  assert.equal(estimateDailyTaskScore([{ received: false, score: 20 }]), null);
  assert.equal(estimateDailyTaskScore([
    { received: true, score: 20 },
    { received: true, score: 15 },
  ]), 35);
  assert.equal(estimateDailyTaskScore([{ received: true, score: null }]), null);
});

test("score box is still claimed when the state score is missing but received tasks already cover the tier", () => {
  const sync = makeSync({
    taskMap: {
      30060001: { targetCnt: 30 },
      30140001: { targetCnt: 100 },
      30150001: { targetCnt: 40 },
    },
    progress: { 3006: 30, 3014: 40, 3015: 40 },
    recvMap: { 3006: 1, 3015: 1 },
    boxes: {},
  });
  delete sync.taskTot.dly.score;

  const status = summarizeDailyTaskStatus(sync, { nowMs: NOW });

  // 30060001(20) + 30150001(15) = 35 ≥ 30 → 第一档宝箱本来能领，以前会因为"活跃分未知"白丢
  assert.equal(status.score, 35);
  assert.equal(status.scoreSource, "estimated");
  assert.deepEqual(status.claimableBoxIdx, [0]);
  const boxActions = getAutoSubmitDailyTaskActions(status)
    .filter((action) => action.kind === "dailyTaskBox")
    .map((action) => action.args);
  assert.deepEqual(boxActions, [{ idx: 0 }]);
});

test("complete but unreceived tasks never inflate the estimated score", () => {
  const sync = makeSync({
    taskMap: {
      30060001: { targetCnt: 30 },
      30150001: { targetCnt: 40 },
    },
    progress: { 3006: 30, 3015: 40 },
    recvMap: {},
    boxes: {},
  });
  delete sync.taskTot.dly.score;

  const status = summarizeDailyTaskStatus(sync, { nowMs: NOW });

  assert.equal(status.score, null);
  assert.equal(status.estimatedScore, null);
  assert.equal(status.scoreSource, "unknown");
  assert.deepEqual(status.claimableBoxIdx, []);
  assert.deepEqual(status.pendingReceiveIds, [30060001, 30150001]);
});

test("stale daily task day never estimates the score from yesterday recvMap", () => {
  const sync = makeSync({ uTime: YESTERDAY_U_TIME, recvMap: { 3006: 1, 3015: 1 }, boxes: {} });
  delete sync.taskTot.dly.score;

  const status = summarizeDailyTaskStatus(sync, { nowMs: NOW });

  assert.equal(status.score, null);
  assert.equal(status.estimatedScore, null);
  assert.equal(status.scoreSource, "unknown");
  assert.deepEqual(status.claimableBoxIdx, []);
});

test("daily task config exposes the $boxes2 bonus without inventing an extra claim tier", () => {
  const config = loadDailyTaskConfig();
  assert.deepEqual(config.bonusRewards, [{ target: 60, itemId: 1024, count: null }]);
  assert.deepEqual(
    config.boxes.map((box) => [box.target, box.bonusItems.map((item) => [item.itemId, item.count])]),
    [[30, []], [60, [[1024, null]]], [100, []]],
  );

  const sync = makeSync({ score: 100, recvMap: {}, boxes: {}, progress: { 3006: 30, 3014: 40, 3015: 40 } });
  const status = summarizeDailyTaskStatus(sync, { nowMs: NOW });
  assert.equal(status.boxes.length, 3);
  assert.deepEqual(status.claimableBoxIdx, [0, 1, 2]);
  assert.deepEqual(
    getAutoSubmitDailyTaskActions(status)
      .filter((action) => action.kind === "dailyTaskBox")
      .map((action) => action.args),
    [{ idx: 0 }, { idx: 1 }, { idx: 2 }],
  );
});

test("task without config row is skipped instead of claimed", () => {
  const sync = makeSync({
    taskMap: { 99999999: { targetCnt: 1 } },
    progress: { 9999: 1 },
    recvMap: {},
  });
  const status = summarizeDailyTaskStatus(sync, { nowMs: NOW });
  const unknown = status.tasks.find((task) => task.id === 99999999);
  assert.equal(unknown.known, false);
  assert.equal(unknown.canReceive, false);
  assert.equal(unknown.reason, "config-missing");
  assert.deepEqual(status.pendingReceiveIds, []);
});
