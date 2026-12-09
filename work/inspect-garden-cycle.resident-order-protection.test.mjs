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
  writeCycleTestSettings,
  cycleTestSettingsPath,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：居民订单保护开关与触发预留。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("runGardenCycle rechecks a newly enabled 49/99 protection switch before an unsent resident action", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-team-protection-preflight-"));
  const oldEnv = { ...process.env };
  const settingsPath = writeCycleTestSettings(outDir);
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_HANDLE_TEAM_ORDERS: "1",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(
      `./inspect-garden-dryrun.mjs?team-protection-preflight=${Date.now()}`
    );
    const requestLog = [];
    const orderSync = {
      ...makeSync({}, 99),
      videoDouble: {
        videoCnt: 1,
        eTime: "2099-01-01T00:00:00.000Z",
      },
      $usrTot: {
        ...makeSync({}, 99).$usrTot,
        cntMap: {
          105: { type: 105, tdyCnt: 42, totCnt: 300 },
          109: { type: 109, tdyCnt: 4, totCnt: 120 },
          116: { type: 116, tdyCnt: 5, totCnt: 80 },
        },
      },
      orderFlowerTot: {
        orderFlower: {
          orderSatin: {
            flowers: [[23001, 5]],
            finishCnt: 63,
            isVideo: 0,
            cdTime: "2026-06-16T00:00:00.000Z",
          },
          orderDecorate: {},
        },
      },
    };
    let capabilityCalls = 0;
    const cancelledReservations = [];
    const teamOrderRuntime = {
      signal: null,
      config: null,
      bind() {},
      capability() {
        capabilityCalls += 1;
        return {
          ready: true,
          enabled: true,
          realValidated: false,
          teamOrderTriggerProtectionEnabled: capabilityCalls !== 2,
        };
      },
      async handle(syncValue) {
        return {
          syncValue,
          handled: false,
          finalReason: "idle",
        };
      },
      takeFatalError() {
        return null;
      },
      cancelTriggerReservation(action, reason) {
        cancelledReservations.push({ action, reason });
        return null;
      },
    };
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(orderSync);
        if (iface === "gs.orderFlower.enter") return raw(orderSync);
        if (iface === "gs.orderFlower.finishSatinOrder") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(
      withDefaultExperienceLazySync(ws),
      "test-token",
      orderSync,
      1,
      { teamOrderRuntime },
    );

    assert.ok(capabilityCalls >= 3);
    assert.equal(
      requestLog.some((entry) => entry.iface === "gs.orderFlower.finishSatinOrder"),
      false,
    );
    assert.equal(cancelledReservations.length, 1);
    assert.equal(cancelledReservations[0].reason, "preflight-plan-changed");
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle releases the exact trigger reservation when the resident request fails", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-team-trigger-failed-"));
  const oldEnv = { ...process.env };
  const settingsPath = writeCycleTestSettings(outDir);
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    PROFILE_SETTINGS_PATH: settingsPath,
    AUTO_HANDLE_TEAM_ORDERS: "1",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(
      `./inspect-garden-dryrun.mjs?team-trigger-request-failed=${Date.now()}`
    );
    const baseSync = makeSync({}, 99);
    const orderSync = {
      ...baseSync,
      videoDouble: {
        videoCnt: 1,
        eTime: "2099-01-01T00:00:00.000Z",
      },
      $usrTot: {
        ...baseSync.$usrTot,
        cntMap: {
          105: { type: 105, tdyCnt: 42, totCnt: 300 },
          109: { type: 109, tdyCnt: 4, totCnt: 120 },
          116: { type: 116, tdyCnt: 5, totCnt: 80 },
        },
      },
      orderFlowerTot: {
        orderFlower: {
          orderSatin: {
            flowers: [[23001, 5]],
            finishCnt: 63,
            isVideo: 0,
            cdTime: "2026-06-16T00:00:00.000Z",
          },
          orderDecorate: {},
        },
      },
    };
    const cancelledReservations = [];
    const teamOrderRuntime = {
      signal: null,
      config: null,
      bind() {},
      capability() {
        return {
          ready: true,
          enabled: true,
          realValidated: false,
          teamOrderTriggerProtectionEnabled: false,
          requiresExperienceTriggerDecision: true,
          evaluateTrigger() {
            return {
              blocked: false,
              coldStartBypass: false,
              reason: "historical-experience-space-available",
              teamOrderReservationId: "team-exp-request-failed",
            };
          },
        };
      },
      async handle(syncValue) {
        return {
          syncValue,
          handled: false,
          finalReason: "idle",
        };
      },
      takeFatalError() {
        return null;
      },
      cancelTriggerReservation(action, reason) {
        cancelledReservations.push({ action, reason });
        return {
          teamOrderReservationId:
            action.teamTriggerDecision?.teamOrderReservationId ?? null,
          reason,
        };
      },
    };
    const requestLog = [];
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(orderSync);
        if (iface === "gs.orderFlower.enter") return raw(orderSync);
        if (iface === "gs.orderFlower.finishSatinOrder") {
          return { m: "satin order rejected" };
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(
      withDefaultExperienceLazySync(ws),
      "test-token",
      orderSync,
      1,
      { teamOrderRuntime },
    );

    assert.equal(
      requestLog.some((entry) => entry.iface === "gs.orderFlower.finishSatinOrder"),
      true,
    );
    assert.equal(cancelledReservations.length, 1);
    assert.equal(
      cancelledReservations[0].action.teamTriggerDecision.teamOrderReservationId,
      "team-exp-request-failed",
    );
    assert.equal(
      cancelledReservations[0].reason,
      "resident-order-request-failed",
    );
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle keeps online heartTick on client cadence and merges returned resources", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-hearttick-"));
  const oldEnv = { ...process.env };
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?hearttick-cycle-test=${Date.now()}`);
    const requestLog = [];
    const baseSync = makeSync({}, 0);
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        if (iface === "gs.usrLand.refresh") return raw(baseSync);
        if (iface === "gs.usr.heartTick") {
          return raw({
            $usrTot: {
              data: {
                bag: {
                  7: 123,
                },
              },
            },
          });
        }
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    const first = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", baseSync, 1);
    const second = await runGardenCycle(withDefaultExperienceLazySync(ws), "test-token", first, 2);

    assert.equal(requestLog.filter((item) => item.iface === "gs.usr.heartTick").length, 1);
    assert.equal(first.$usrTot.data.bag[7], 123);
    assert.ok(second);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("runGardenCycle ignores incomplete cyclic story state without type, phase, or batchId", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-no-cyclic-story-"));
  const oldEnv = { ...process.env };
  assignCycleEnv({
    STATUS_DOC_DIR: outDir,
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_HANDLE_CYCLIC_STORY_ORDERS: "1",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
  });

  try {
    const { runGardenCycle } = await import(`./inspect-garden-dryrun.mjs?no-cyclic-story-cycle-test=${Date.now()}`);
    const requestLog = [];
    const baseSync = {
      ...makeSync({}, 0),
      actTot: {
        map: {
          90001: {
            actId: 4003,
            ext: {
              cyclicStory: {
                orderInfo: {
                  0: { flowerId: 23001, orderId: 1, num: 1, validTime: "2026-06-16T00:00:00.000Z" },
                },
              },
            },
          },
        },
      },
    };
    const ws = {
      async request(iface, args) {
        requestLog.push({ iface, args });
        assert.ok(!iface.startsWith("gs.actCyclicStory."), `unexpected cyclic story request ${iface}`);
        if (iface === "gs.usrLand.refresh") return raw(baseSync);
        if (iface === "gs.usr.heartTick") return raw({});
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await runGardenCycle(
      withDefaultExperienceLazySync(ws),
      "test-token",
      baseSync,
      1,
    );

    const statusHtml = fs.readFileSync(path.join(outDir, "garden-status.html"), "utf8");
    const statusJson = JSON.parse(fs.readFileSync(path.join(outDir, "garden-status.json"), "utf8"));

    assert.doesNotMatch(statusHtml, /莳花纪闻/);
    assert.equal(statusJson.cyclicStory.exists, false);
    assert.equal(statusJson.cyclicStory.active, false);
    assert.equal(
      statusJson.automationQueue.rows.some((row) => row.area === "莳花纪闻"),
      false,
    );
    assert.equal(requestLog.some((item) => item.iface.startsWith("gs.actCyclicStory.")), false);
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
