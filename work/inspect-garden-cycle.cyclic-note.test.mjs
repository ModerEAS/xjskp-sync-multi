import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { loadCyclicNoteConfig } from "./cyclic-note-state.mjs";

import {
  assignCycleEnv,
  getCyclicNoteTasksForTest,
  makeCyclicNoteRequestFixture,
  makeCyclicNoteSync,
  makeSync,
  raw,
  withDefaultExperienceLazySync,
  writeCycleTestSettings,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：周期笔记领取与自然目标。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle receives one ready cyclic note task from its callback sync", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-cyclic-note-receive-"));
  const oldEnv = { ...process.env };
  const settingsPath = writeCycleTestSettings(outDir, { autoSubmitCyclicStoryOrders: true, autoHandleCyclicNote: true });
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_SUBMIT_MAIN_TASKS: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?cyclic-note-receive-cycle-test=${Date.now()}`);
    const [readyTask, receivedTaskOne, receivedTaskTwo, replacementTask] = getCyclicNoteTasksForTest(4);
    const batchId = 88001;
    const initialSync = {
      ...makeSync({}, 0),
      ...makeCyclicNoteSync({
        batchId,
        taskList: [readyTask.id, receivedTaskOne.id, receivedTaskTwo.id],
        progress: {
          [readyTask.id]: readyTask.value,
          [receivedTaskOne.id]: receivedTaskOne.value,
          [receivedTaskTwo.id]: receivedTaskTwo.value,
        },
        recvMap: { [receivedTaskOne.id]: 1, [receivedTaskTwo.id]: 1 },
        score: 25,
      }),
    };
    const receiveResponse = {
      actTot: {
        map: {
          [batchId]: {
            score: 28,
            ext: { cyclicNote: { taskList: [replacementTask.id, receivedTaskOne.id, receivedTaskTwo.id] } },
          },
        },
        taskRcdMap: {
          [`${batchId}|0`]: {
            progress: {
              [replacementTask.id]: 0,
              [receivedTaskOne.id]: receivedTaskOne.value,
              [receivedTaskTwo.id]: receivedTaskTwo.value,
            },
            recvMap: { [receivedTaskOne.id]: 1, [receivedTaskTwo.id]: 1 },
          },
        },
      },
    };
    const { requestLog, ws } = makeCyclicNoteRequestFixture({
      refreshSync: initialSync,
      enterResponses: [initialSync],
      recvTaskRwdResponses: [receiveResponse],
      lazySyncResponses: [{}],
    });

    const result = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", initialSync, 1);

    assert.deepEqual(
      requestLog
        .filter((entry) => entry.iface.startsWith("gs.actCyclicNote."))
        .map((entry) => [entry.iface, entry.args]),
      [
        ["gs.actCyclicNote.enter", { batchId }],
        ["gs.actCyclicNote.recvTaskRwd", { batchId, taskId: readyTask.id }],
      ],
    );
    assert.equal(result.actTot.map[batchId].score, 28);
    assert.equal(result.actTot.map[batchId].bms, initialSync.actTot.map[batchId].bms);
    assert.equal(result.actTot.map[batchId].ems, initialSync.actTot.map[batchId].ems);
    assert.deepEqual(result.$timeAuthority, initialSync.$timeAuthority);
    assert.deepEqual(result.actTot.map[batchId].ext.cyclicNote.taskList, [
      replacementTask.id,
      receivedTaskOne.id,
      receivedTaskTwo.id,
    ]);
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.cyclicNoteReceivedCount, 1);
    assert.equal(statusJson.cyclicNote.receivedCount, 1);
    assert.equal(statusJson.cyclicNote.failedCount, 0);
    assert.deepEqual(statusJson.cyclicNote.taskSlots.map((slot) => slot.taskId), [
      replacementTask.id,
      receivedTaskOne.id,
      receivedTaskTwo.id,
    ]);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle natural cyclic-note target coexists with normal harvest and special order modules", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-cyclic-note-natural-harvest-"));
  const settingsPath = path.join(outDir, "profile-settings.json");
  const oldEnv = { ...process.env };
  fs.writeFileSync(settingsPath, JSON.stringify({
    autoHandleCyclicNote: true,
    autoCompleteCyclicNoteHighestRewardTask: true,
  }), "utf8");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_HANDLE_CYCLIC_NOTE: "1",
    AUTO_HANDLE_FREE_WATER: "0",
    AUTO_SUBMIT_SPECIAL_ORDERS: "1",
    AUTO_SUBMIT_ORDINARY_RESIDENT_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_SUBMIT_MAIN_TASKS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?cyclic-note-natural-harvest-cycle-test=${Date.now()}`);
    const checkpointTimeline = [];
    const teamOrderRuntime = {
      bind() {},
      capability() { return { ready: true, enabled: true }; },
      config: {},
      runner: {
        async handle(syncValue, context) {
          checkpointTimeline.push(context.trigger);
          return { syncValue, handled: false, finalReason: "idle" };
        },
      },
      takeFatalError() { return null; },
    };
    const harvestTask = [...loadCyclicNoteConfig().actCyclicNote.values()]
      .find((task) => Number(task.type) === 3002);
    assert.ok(harvestTask, "expected a bundled cyclic-note harvest task");
    const fillerTasks = [...loadCyclicNoteConfig().actCyclicNote.values()]
      .filter((task) => Number(task.id) !== Number(harvestTask.id))
      .slice(0, 2);
    assert.equal(fillerTasks.length, 2, "expected two bundled cyclic-note filler tasks");
    const taskIds = [Number(harvestTask.id), ...fillerTasks.map((task) => Number(task.id))];
    const initialProgress = Object.fromEntries(taskIds.map((taskId) => [taskId, 0]));
    const batchId = 88101;
    const landMap = {
      1001: {
        landId: 1001,
        flowerId: 23001,
        state: 3,
        harvestCnt: 1,
        nextTime: "2026-06-16T01:00:00.000Z",
      },
    };
    const initialSync = {
      ...makeSync(landMap, 99),
      ...makeCyclicNoteSync({
        batchId,
        taskList: taskIds,
        progress: initialProgress,
        recvMap: {},
      }),
      orderFlowerTot: {
        orderFlower: {
          orderSatin: {
            flowers: [[23001, 5]],
            finishCnt: 63,
            isVideo: 0,
            cTime: "2026-06-16T00:00:00.000Z",
            cdTime: "2026-06-16T00:00:00.000Z",
          },
        },
      },
    };
    const afterHarvestEnterSync = {
      ...initialSync,
      ...makeCyclicNoteSync({
        batchId,
        taskList: taskIds,
        progress: { ...initialProgress, [Number(harvestTask.id)]: 1 },
        recvMap: {},
      }),
    };
    initialSync.$usrTot.data.id = "cyclic-note-natural-test";
    afterHarvestEnterSync.$usrTot.data.id = "cyclic-note-natural-test";
    const requestLog = [];
    const cyclicTargetCalls = [];
    const enterResponses = [initialSync, afterHarvestEnterSync];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(initialSync);
        if (iface === "gs.usr.heartTick") return raw({});
        if (iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.actCyclicNote.enter") return raw(enterResponses.shift() || afterHarvestEnterSync);
        if (iface === "gs.orderFlower.enter") return raw(initialSync);
        if (iface === "gs.orderFlower.finishSatinOrder") return raw({});
        if (iface === "gs.usrLand.harvest") {
          checkpointTimeline.push("normal-harvest");
          return raw({});
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", initialSync, 1, {
      teamOrderRuntime,
      cyclicNoteTaskHandler: async ({ target, syncValue }) => {
        cyclicTargetCalls.push(target);
        return { syncValue, actionCount: 1, actions: [{ taskId: target.taskId }] };
      },
    });

    assert.equal(checkpointTimeline.includes("normal-harvest"), true);
    const harvestArgs = requestLog
      .filter((entry) => entry.iface === "gs.usrLand.harvest")
      .map((entry) => entry.args);
    assert.equal(harvestArgs.length >= 1, true);
    assert.equal(harvestArgs.every((args) => args.landId === 1001), true);
    assert.equal(requestLog.some((entry) => entry.iface === "gs.orderFlower.enter"), true);
    assert.deepEqual(cyclicTargetCalls.map((target) => target.taskId), [Number(harvestTask.id)]);
    assert.deepEqual(
      requestLog
        .filter((entry) => entry.iface.startsWith("gs.actCyclicNote."))
        .map((entry) => [entry.iface, entry.args]),
      [
        ["gs.actCyclicNote.enter", { batchId }],
        ["gs.actCyclicNote.enter", { batchId }],
      ],
    );
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle keeps its scheduled cyclic-note target after an active team checkpoint", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-cyclic-note-team-priority-"));
  const settingsPath = path.join(outDir, "profile-settings.json");
  const oldEnv = { ...process.env };
  fs.writeFileSync(settingsPath, JSON.stringify({
    autoHandleCyclicNote: true,
    autoCompleteCyclicNoteHighestRewardTask: true,
  }), "utf8");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_HANDLE_CYCLIC_NOTE: "1",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_SUBMIT_MAIN_TASKS: "0",
    AUTO_HANDLE_FREE_WATER: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
  });
  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?cyclic-note-team-priority=${Date.now()}`);
    const [harvestTask, fillerOne, fillerTwo] = getCyclicNoteTasksForTest(3);
    const batchId = 88103;
    const syncValue = {
      ...makeSync({}, 0),
      ...makeCyclicNoteSync({
        batchId,
        taskList: [harvestTask.id, fillerOne.id, fillerTwo.id],
        progress: { [harvestTask.id]: 0, [fillerOne.id]: 0, [fillerTwo.id]: 0 },
        recvMap: {},
      }),
    };
    const timeline = [];
    const teamOrderRuntime = {
      bind() {},
      capability() { return { ready: true, enabled: true }; },
      config: {},
      runner: {
        async handle(current, context) {
          timeline.push(context.trigger);
          return { syncValue: current, handled: true, finalReason: "idle" };
        },
      },
      takeFatalError() { return null; },
    };
    const requestLog = [];
    const cyclicTargetCalls = [];
    const ws = {
      async request(iface) {
        requestLog.push(iface);
        if (iface === "gs.usrLand.refresh") return raw(syncValue);
        if (iface === "gs.usr.heartTick" || iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.actCyclicNote.enter") return raw(syncValue);
        throw new Error(`unexpected iface: ${iface}`);
      },
    };
    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", syncValue, 1, {
      teamOrderRuntime,
      cyclicNoteTaskHandler: async ({ target, syncValue: next }) => {
        cyclicTargetCalls.push(target);
        return { syncValue: next, actionCount: 1, actions: [{ taskId: target.taskId }] };
      },
    });
    assert.deepEqual(timeline, ["startup"]);
    assert.equal(cyclicTargetCalls.length, 1);
    assert.deepEqual(
      requestLog.filter((iface) => iface.startsWith("gs.actCyclicNote.")),
      ["gs.actCyclicNote.enter", "gs.actCyclicNote.enter"],
    );
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle processes all supported cyclic-note tasks when the child strategy is disabled", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-cyclic-note-natural-disabled-"));
  const settingsPath = path.join(outDir, "profile-settings.json");
  const oldEnv = { ...process.env };
  fs.writeFileSync(settingsPath, JSON.stringify({
    autoHandleCyclicNote: true,
    autoCompleteCyclicNoteHighestRewardTask: false,
  }), "utf8");
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_HANDLE_CYCLIC_NOTE: "1",
    AUTO_HANDLE_FREE_WATER: "0",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_ORDINARY_RESIDENT_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_SUBMIT_MAIN_TASKS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
  });
  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?cyclic-note-natural-disabled=${Date.now()}`);
    const [harvestTask, fillerOne, fillerTwo] = getCyclicNoteTasksForTest(3);
    const batchId = 88105;
    const syncValue = {
      ...makeSync({
        1001: {
          landId: 1001,
          flowerId: 23001,
          state: 3,
          harvestCnt: 1,
          nextTime: "2026-06-16T01:00:00.000Z",
        },
      }, 0),
      ...makeCyclicNoteSync({
        batchId,
        taskList: [harvestTask.id, fillerOne.id, fillerTwo.id],
        progress: { [harvestTask.id]: 0, [fillerOne.id]: 0, [fillerTwo.id]: 0 },
        recvMap: {},
      }),
    };
    const requestLog = [];
    const cyclicTargetCalls = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(syncValue);
        if (iface === "gs.usr.heartTick" || iface === "gs.usr.lazySync") return raw({});
        if (iface === "gs.actCyclicNote.enter") return raw(syncValue);
        if (iface === "gs.usrLand.harvest") return raw({});
        throw new Error(`unexpected iface: ${iface}`);
      },
    };

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", syncValue, 1, {
      cyclicNoteTaskHandler: async ({ target, syncValue: next }) => {
        cyclicTargetCalls.push(target);
        return { syncValue: next, actionCount: 1, actions: [{ taskId: target.taskId }] };
      },
    });

    assert.deepEqual(cyclicTargetCalls.map((target) => target.taskId), [harvestTask.id]);
    assert.deepEqual(
      requestLog
        .filter((entry) => entry.iface.startsWith("gs.actCyclicNote."))
        .map((entry) => entry.iface),
      ["gs.actCyclicNote.enter", "gs.actCyclicNote.enter"],
    );
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
