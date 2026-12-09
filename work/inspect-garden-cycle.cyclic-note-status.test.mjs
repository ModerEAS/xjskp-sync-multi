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
  withDefaultExperienceLazySync,
  cycleTestSettingsPath,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：周期笔记状态文档与任务处理。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle writes active cyclic note status JSON and automation queue details", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-cyclic-note-status-json-"));
  const settingsPath = cycleTestSettingsPath(outDir);
  const oldEnv = { ...process.env };
  fs.writeFileSync(settingsPath, JSON.stringify({
    autoHandleCyclicNote: true,
    autoCompleteCyclicNoteHighestRewardTask: false,
  }), "utf8");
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?cyclic-note-status-json-cycle-test=${Date.now()}`);
    const [firstReadyTask, pendingTask, secondReadyTask] = getCyclicNoteTasksForTest(3);
    const batchId = 88007;
    const initialSync = {
      ...makeSync({}, 0),
      ...makeCyclicNoteSync({
        batchId,
        taskList: [firstReadyTask.id, pendingTask.id, secondReadyTask.id],
        progress: {
          [firstReadyTask.id]: firstReadyTask.value,
          [pendingTask.id]: Math.max(0, pendingTask.value - 1),
          [secondReadyTask.id]: secondReadyTask.value,
        },
        recvMap: {},
      }),
    };
    const { ws } = makeCyclicNoteRequestFixture({
      refreshSync: initialSync,
      enterResponses: [initialSync],
      recvTaskRwdResponses: [new Error("cyclic note receive failed")],
      lazySyncResponses: [{}],
    });

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", initialSync, 1);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.cyclicNote.active, true);
    assert.equal(typeof statusJson.cyclicNote.autoReceiveRule, "string");
    assert.match(statusJson.cyclicNote.autoReceiveRule, /active phase only/i);
    assert.match(statusJson.cyclicNote.autoReceiveRule, /never direct-finish, reroll, unlock, gift, box, or shop/i);
    assert.equal(Array.isArray(statusJson.cyclicNote.pendingReceiveActions), true);
    assert.equal(statusJson.cyclicNote.pendingReceiveActions.length <= 3, true);
    assert.deepEqual(
      statusJson.cyclicNote.pendingReceiveActions.map((action) => action.taskId),
      [firstReadyTask.id, secondReadyTask.id],
    );
    assert.deepEqual(
      {
        cyclicNoteActionCount: statusJson.summary.cyclicNoteActionCount,
        cyclicNoteReceivedCount: statusJson.summary.cyclicNoteReceivedCount,
        cyclicNoteFailedCount: statusJson.summary.cyclicNoteFailedCount,
      },
      {
        cyclicNoteActionCount: 1,
        cyclicNoteReceivedCount: 0,
        cyclicNoteFailedCount: 0,
      },
    );

    const cyclicNoteRows = statusJson.automationQueue.rows.filter((row) => row.area === "花笺集芳");
    assert.equal(cyclicNoteRows.length, 1);
    assert.match(cyclicNoteRows[0].rule, /刷新星级/);
    assert.match(cyclicNoteRows[0].rule, /解锁/);
    assert.match(cyclicNoteRows[0].rule, /立即完成/);
    assert.match(cyclicNoteRows[0].rule, /礼包/);
    assert.match(cyclicNoteRows[0].rule, /宝箱/);
    assert.match(cyclicNoteRows[0].rule, /商店/);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle does not call cyclic note recvTaskRwd for inactive phase, missing batchId, or missing task config", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-cyclic-note-no-recv-"));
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?cyclic-note-no-recv-cycle-test=${Date.now()}`);
    const [readyTask] = getCyclicNoteTasksForTest(1);
    const missingTaskId = readyTask.id + 999999;
    const cases = [
      {
        name: "inactive-phase",
        sync: {
          ...makeSync({}, 0),
          ...makeCyclicNoteSync({
            batchId: 88004,
            phase: 1,
            taskList: [readyTask.id],
            progress: { [readyTask.id]: readyTask.value },
            recvMap: {},
          }),
        },
      },
      {
        name: "missing-batch-id",
        sync: {
          ...makeSync({}, 0),
          ...makeCyclicNoteSync({
            includeBatchId: false,
            mapKey: "missing-batch-id",
            taskList: [readyTask.id],
            progress: { [readyTask.id]: readyTask.value },
            recvMap: {},
          }),
        },
      },
      {
        name: "missing-task-config",
        sync: {
          ...makeSync({}, 0),
          ...makeCyclicNoteSync({
            batchId: 88005,
            taskList: [missingTaskId],
            progress: { [missingTaskId]: readyTask.value },
            recvMap: {},
          }),
        },
      },
    ];

    for (const entry of cases) {
      const { requestLog, ws } = makeCyclicNoteRequestFixture({
        refreshSync: entry.sync,
        enterResponses: [entry.sync],
        lazySyncResponses: [{}],
      });
      await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", entry.sync, 1);
      assert.equal(
        requestLog.some((item) => item.iface === "gs.actCyclicNote.recvTaskRwd"),
        false,
        `${entry.name} should not request gs.actCyclicNote.recvTaskRwd`,
      );
    }
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle omits cyclic note automation queue rows when the activity is not active", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-cyclic-note-inactive-status-json-"));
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?cyclic-note-inactive-status-json-cycle-test=${Date.now()}`);
    const [readyTask] = getCyclicNoteTasksForTest(1);
    const initialSync = {
      ...makeSync({}, 0),
      ...makeCyclicNoteSync({
          batchId: 88008,
          phase: 1,
          bms: Date.now() + 60_000,
          ems: Date.now() + 120_000,
        taskList: [readyTask.id],
        progress: { [readyTask.id]: readyTask.value },
        recvMap: {},
      }),
    };
    const { ws } = makeCyclicNoteRequestFixture({
      refreshSync: initialSync,
      enterResponses: [initialSync],
      lazySyncResponses: [{}],
    });

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", initialSync, 1);

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(
      statusJson.automationQueue.rows.some((row) => row.area === "花笺集芳"),
      false,
    );
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
