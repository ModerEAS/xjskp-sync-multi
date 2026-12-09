import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { loadCyclicStoryConfig } from "./cyclic-story-state.mjs";

import {
  VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
  assignCycleEnv,
  makeCyclicStoryRequestFixture,
  makeCyclicStorySync,
  makeSync,
  withDefaultExperienceLazySync,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：周期故事订单提交。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle submits one ready cyclic story order and re-enters after success", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-cyclic-story-submit-"));
  const settingsPath = path.join(outDir, "profile-settings.json");
  const oldEnv = { ...process.env };
  fs.writeFileSync(settingsPath, JSON.stringify({ ...VIDEO_REWARDS_OFF_FOR_CYCLE_TEST, autoSubmitCyclicStoryOrders: true }), "utf8");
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?cyclic-story-submit-cycle-test=${Date.now()}`);
    const config = loadCyclicStoryConfig();
    const orderCfg = config.orders.get(1);
    const batchId = 99001;
    const initialSync = {
      ...makeSync({}, orderCfg.cost + 20),
      ...makeCyclicStorySync({
        batchId,
        expOrderNum: 12,
        orderInfo: {
          0: { orderId: 1, flowerId: 23001, validTime: Date.now() - 1 },
        },
      }),
    };
    const afterSubmitSync = makeCyclicStorySync({
      batchId,
      expOrderNum: 13,
      orderInfo: {},
      score: 29,
    });
    const { requestLog, ws } = makeCyclicStoryRequestFixture({
      refreshSync: initialSync,
      enterResponses: [initialSync, afterSubmitSync],
      recvOrderRwdResponses: [{}],
      lazySyncResponses: [{
        $usrTot: { data: { lvl: 40, lvlExp: 1_000_000, nextExp: 10_000_000 } },
      }],
    });

    const result = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", initialSync, 1);

    assert.deepEqual(
      requestLog
        .filter((entry) => entry.iface.startsWith("gs.actCyclicStory."))
        .map((entry) => [entry.iface, entry.args]),
      [
        ["gs.actCyclicStory.enter", { batchId }],
        ["gs.actCyclicStory.recvOrderRwd", { batchId, orderIdx: 0 }],
        ["gs.actCyclicStory.enter", { batchId }],
      ],
    );
    assert.deepEqual(result.actTot.map[batchId].ext.cyclicStory.orderInfo, {});

    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.summary.cyclicStorySubmittedCount, 1);
    assert.equal(statusJson.cyclicStory.submittedCount, 1);
    assert.equal(statusJson.cyclicStory.expOrderNum, 13);
    assert.equal(
      statusJson.automationQueue.rows.some((row) => row.area === "莳花纪闻"),
      true,
    );
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle highest experience strategy submits only the initial enter winner", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-cyclic-story-highest-experience-"));
  const settingsPath = path.join(outDir, "profile-settings.json");
  const oldEnv = { ...process.env };
  fs.writeFileSync(settingsPath, JSON.stringify({ ...VIDEO_REWARDS_OFF_FOR_CYCLE_TEST,
    autoSubmitCyclicStoryOrders: true,
    cyclicStoryOnlyHighestExperienceOrder: true,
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?cyclic-story-highest-experience-cycle-test=${Date.now()}`);
    const config = loadCyclicStoryConfig();
    const flower = config.flowers.get(23001);
    const orderInfo = {
      0: { orderId: 1, flowerId: 23001, validTime: Date.now() - 1 },
      1: { orderId: 2, flowerId: 23001, validTime: Date.now() - 1 },
      2: { orderId: 3, flowerId: 23001, validTime: Date.now() - 1 },
    };
    const batchId = 99004;
    const initialSync = {
      ...makeSync({}, 1_000),
      ...makeCyclicStorySync({ batchId, expOrderNum: 12, orderInfo }),
    };
    const afterSubmitSync = makeCyclicStorySync({
      batchId,
      expOrderNum: 13,
      orderInfo: {
        0: { orderId: 1, flowerId: 23001, validTime: Date.now() - 1 },
        1: { orderId: 2, flowerId: 23001, validTime: Date.now() - 1 },
      },
    });
    const expectedExperience = [1, 2, 3].map((orderId) => Math.ceil(
      flower.exp * config.orders.get(orderId).cost * config.globals.expValue,
    ));
    const winnerOrderIdx = expectedExperience.indexOf(Math.max(...expectedExperience));
    const { requestLog, ws } = makeCyclicStoryRequestFixture({
      refreshSync: initialSync,
      enterResponses: [initialSync, afterSubmitSync],
      recvOrderRwdResponses: [{}],
      lazySyncResponses: [{
        $usrTot: { data: { lvl: 40, lvlExp: 1_000_000, nextExp: 10_000_000 } },
      }],
    });

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", initialSync, 1);

    assert.deepEqual(
      requestLog
        .filter((entry) => entry.iface.startsWith("gs.actCyclicStory."))
        .map((entry) => [entry.iface, entry.args]),
      [
        ["gs.actCyclicStory.enter", { batchId }],
        ["gs.actCyclicStory.recvOrderRwd", { batchId, orderIdx: winnerOrderIdx }],
        ["gs.actCyclicStory.enter", { batchId }],
      ],
    );
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle skips cyclic story submission when the profile switch is off", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-cyclic-story-switch-off-"));
  const settingsPath = path.join(outDir, "profile-settings.json");
  const oldEnv = { ...process.env };
  const oldLog = console.log;
  const logs = [];
  console.log = (line = "") => { logs.push(String(line)); };
  fs.writeFileSync(settingsPath, JSON.stringify({ autoSubmitCyclicStoryOrders: false }), "utf8");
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?cyclic-story-switch-off-cycle-test=${Date.now()}`);
    const config = loadCyclicStoryConfig();
    const orderCfg = config.orders.get(1);
    const batchId = 99003;
    const initialSync = {
      ...makeSync({}, orderCfg.cost + 20),
      ...makeCyclicStorySync({
        batchId,
        expOrderNum: 12,
        orderInfo: { 0: { orderId: 1, flowerId: 23001, validTime: Date.now() - 1 } },
      }),
    };
    const { requestLog, ws } = makeCyclicStoryRequestFixture({
      refreshSync: initialSync,
      lazySyncResponses: [{ $usrTot: { data: { lvl: 40, lvlExp: 1_000_000, nextExp: 10_000_000 } } }],
    });
    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", initialSync, 1);
    assert.equal(requestLog.some((entry) => entry.iface.startsWith("gs.actCyclicStory.")), false, "expected no cyclic story requests when the profile switch is off");
    const skipLog = logs.find((line) => {
      try { return JSON.parse(line).step === "cyclicStorySkip"; } catch { return false; }
    });
    assert.ok(skipLog, "expected a cyclicStorySkip log");
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));
    assert.equal(statusJson.cyclicStory.autoSubmitEnabled, false);
    assert.deepEqual(statusJson.cyclicStory.pendingAutoSubmitActions, []);
    const row = statusJson.automationQueue.rows.find((item) => item.area === "莳花纪闻");
    assert.equal(row.pending, 0);
    assert.equal(row.state, "idle");
  } finally {
    console.log = oldLog;
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle lets experience protection block cyclic story submission", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-cyclic-story-exp-block-"));
  const settingsPath = path.join(outDir, "profile-settings.json");
  const oldEnv = { ...process.env };
  fs.writeFileSync(settingsPath, JSON.stringify({ autoSubmitCyclicStoryOrders: true }), "utf8");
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
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?cyclic-story-exp-block-cycle-test=${Date.now()}`);
    const config = loadCyclicStoryConfig();
    const orderCfg = config.orders.get(1);
    const batchId = 99002;
    const initialSync = {
      ...makeSync({}, orderCfg.cost),
      ...makeCyclicStorySync({
        batchId,
        expOrderNum: 399,
        orderInfo: {
          0: { orderId: 1, flowerId: 23001, validTime: Date.now() - 1 },
        },
      }),
    };
    initialSync.$usrTot.data.lvlExp = 9_948_000;
    initialSync.$usrTot.data.nextExp = 10_000_000;
    const { requestLog, ws } = makeCyclicStoryRequestFixture({
      refreshSync: initialSync,
      enterResponses: [initialSync],
      lazySyncResponses: [{
        $usrTot: { data: { lvl: 40, lvlExp: 9_948_000, nextExp: 10_000_000 } },
      }],
    });

    await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", initialSync, 1);

    assert.equal(
      requestLog.some((entry) => entry.iface === "gs.actCyclicStory.recvOrderRwd"),
      false,
    );
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
