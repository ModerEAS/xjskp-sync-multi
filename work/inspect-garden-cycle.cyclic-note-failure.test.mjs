import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  assignCycleEnv,
  getCyclicNoteTasksForTest,
  makeCyclicNoteRequestFixture,
  makeCyclicNoteSync,
  makeSync,
  raw,
  withDefaultExperienceLazySync,
  writeCycleTestSettings,
  cycleTestSettingsPath,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：周期笔记检查点失败与停止领取。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle fails closed when the startup team checkpoint throws", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-cyclic-note-team-error-"));
  const settingsPath = cycleTestSettingsPath(outDir);
  const oldEnv = { ...process.env };
  fs.writeFileSync(settingsPath, JSON.stringify({
    autoHandleCyclicNote: true,
    autoCompleteCyclicNoteHighestRewardTask: true,
  }), "utf8");
  assignCycleEnv({ STATUS_DOC_DIR: outDir, PROFILE_SETTINGS_PATH: settingsPath, AUTO_HANDLE_CYCLIC_NOTE: "1" });
  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?cyclic-note-team-error=${Date.now()}`);
    const [taskOne, taskTwo, taskThree] = getCyclicNoteTasksForTest(3);
    const syncValue = {
      ...makeSync({ 1001: { landId: 1001, flowerId: 23001, state: 3, harvestCnt: 1 } }, 0),
      ...makeCyclicNoteSync({
        batchId: 88104,
        taskList: [taskOne.id, taskTwo.id, taskThree.id],
        progress: { [taskOne.id]: 0, [taskTwo.id]: 0, [taskThree.id]: 0 },
        recvMap: {},
      }),
    };
    const requestLog = [];
    const ws = {
      async request(iface) {
        requestLog.push(iface);
        if (iface === "gs.usrLand.refresh") return raw(syncValue);
        if (iface === "gs.usr.heartTick") return raw({});
        throw new Error(`unexpected request after checkpoint failure: ${iface}`);
      },
    };
    const teamOrderRuntime = {
      bind() {},
      capability() { return { ready: true, enabled: true }; },
      config: {},
      runner: { async handle() { throw new Error("team-checkpoint-failed"); } },
      takeFatalError() { return null; },
    };
    await assert.rejects(
      runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", syncValue, 1, { teamOrderRuntime }),
      /team-checkpoint-failed/,
    );
    assert.equal(requestLog.some((iface) => iface === "gs.usrLand.harvest" || iface.startsWith("gs.actCyclicNote.")), false);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle does not receive a replacement cyclic note task in the same callback cycle", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-cyclic-note-single-receive-"));
  const oldEnv = { ...process.env };
  const settingsPath = writeCycleTestSettings(outDir, { autoHandleCyclicNote: true });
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?cyclic-note-single-receive-cycle-test=${Date.now()}`);
    const [firstTask, secondTask, thirdTask, replacementTask] = getCyclicNoteTasksForTest(4);
    const batchId = 88002;
    const initialSync = {
      ...makeSync({}, 0),
      ...makeCyclicNoteSync({
        batchId,
        taskList: [firstTask.id, secondTask.id, thirdTask.id],
        progress: { [firstTask.id]: firstTask.value, [secondTask.id]: 0, [thirdTask.id]: 0 },
        recvMap: {},
        score: 18,
      }),
    };
    const receiveResponse = {
      actTot: {
        map: {
          [batchId]: {
            score: 20,
            ext: { cyclicNote: { taskList: [replacementTask.id, secondTask.id, thirdTask.id] } },
          },
        },
        taskRcdMap: {
          [`${batchId}|0`]: {
            progress: { [replacementTask.id]: 0, [secondTask.id]: 0, [thirdTask.id]: 0 },
            recvMap: {},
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
        ["gs.actCyclicNote.recvTaskRwd", { batchId, taskId: firstTask.id }],
      ],
    );
    assert.deepEqual(
      requestLog
        .filter((entry) => entry.iface === "gs.actCyclicNote.recvTaskRwd")
        .map((entry) => entry.args),
      [
        { batchId, taskId: firstTask.id },
      ],
    );
    assert.equal(result.actTot.map[batchId].score, 20);
    assert.equal(result.actTot.map[batchId].bms, initialSync.actTot.map[batchId].bms);
    assert.equal(result.actTot.map[batchId].ems, initialSync.actTot.map[batchId].ems);
    assert.deepEqual(result.$timeAuthority, initialSync.$timeAuthority);
    assert.deepEqual(result.actTot.map[batchId].ext.cyclicNote.taskList, [
      replacementTask.id,
      secondTask.id,
      thirdTask.id,
    ]);
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.cyclicNote.receivedCount, 1);
    assert.equal(statusJson.cyclicNote.failedCount, 0);
    assert.deepEqual(statusJson.cyclicNote.taskSlots.map((slot) => slot.taskId), [
      replacementTask.id,
      secondTask.id,
      thirdTask.id,
    ]);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle records one failed cyclic note receive action and stops further receives for the cycle", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-cyclic-note-failed-receive-"));
  const oldEnv = { ...process.env };
  const settingsPath = writeCycleTestSettings(outDir, { autoHandleCyclicNote: true });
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?cyclic-note-failed-receive-cycle-test=${Date.now()}`);
    const [firstTask, secondTask, thirdTask] = getCyclicNoteTasksForTest(3);
    const batchId = 88003;
    const initialSync = {
      ...makeSync({}, 0),
      ...makeCyclicNoteSync({
        batchId,
        taskList: [firstTask.id, secondTask.id, thirdTask.id],
        progress: {
          [firstTask.id]: firstTask.value,
          [secondTask.id]: secondTask.value,
          [thirdTask.id]: 0,
        },
        recvMap: {},
      }),
    };
    const { requestLog, ws } = makeCyclicNoteRequestFixture({
      refreshSync: initialSync,
      enterResponses: [initialSync],
      recvTaskRwdResponses: [new Error("cyclic note receive failed"), {}],
      lazySyncResponses: [{}, {}],
    });

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", initialSync, 1);

    assert.deepEqual(
      requestLog
        .filter((entry) => entry.iface === "gs.actCyclicNote.recvTaskRwd")
        .map((entry) => entry.args),
      [
        { batchId, taskId: firstTask.id },
      ],
    );

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.cyclicNote.failedActions.length, 1);
    assert.equal(statusJson.cyclicNote.failedActions[0].taskId, firstTask.id);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
