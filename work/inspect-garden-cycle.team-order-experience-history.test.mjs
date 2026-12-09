import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { cycleTestSettingsPath } from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：组队订单经验历史结算（49/99 触发口径）。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("team-order runtime applies persisted account history times two at the 49/99 trigger", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "team-order-experience-runtime-"));
  const settingsPath = cycleTestSettingsPath(outDir);
  const historyPath = path.join(outDir, "team-order-experience-history.json");
  const oldEnv = { ...process.env };
  process.env.PROFILE_SETTINGS_PATH = settingsPath;
  process.env.PROFILE_ID = "p1";
  process.env.AUTO_HANDLE_TEAM_ORDERS = "1";
  fs.writeFileSync(settingsPath, JSON.stringify({
    teamOrderTriggerProtectionEnabled: false,
    experienceGuardThresholdPercent: 1.25,
  }), "utf8");

  const teamOrderConfig = {
    durationSeconds: 50,
    maxOrderNum: 160,
    refreshPerSecond: 4,
    orders: new Map(Array.from({ length: 160 }, (_, index) => [
      index + 1,
      { orderNum: index + 1, flowerNum: 15 },
    ])),
  };
  const experienceConfig = {
    compatible: true,
    reasons: [],
    monthCardExpAdd: 0,
    flowers: new Map([
      [23001, { id: 23001, experience: 500 }],
    ]),
    flowerLevelExact: new Map(),
    flowerLevelCfg: new Map(),
    flowerArts: new Map(),
    mainTasks: new Map(),
    cyclicNotes: new Map(),
    flowerAdvanceSkillById: new Map(),
    teamOrder: {
      rewardBaseExperience: 8_000,
      orders: new Map(),
    },
  };
  const sync = {
    $usrTot: {
      data: {
        id: "u1",
        lvl: 40,
        lvlExp: 100,
        nextExp: 10_500,
        bag: { 23001: 1 },
      },
    },
    cultivateTot: {
      cultivateMap: {
        23001: { flowerId: 23001, lvl: 1 },
      },
    },
    orderFlowerTot: {
      orderFlower: {
        orderMap: {
          8: {
            boxId: 8,
            flowers: [[23001, 1]],
          },
        },
      },
    },
    orderTeamTot: {
      orderTeam: { status: 0 },
    },
  };

  try {
    const {
      createTeamOrderSessionRuntime,
    } = await import(`./inspect-garden-dryrun.mjs?team-order-experience-runtime=${Date.now()}`);
    const {
      saveTeamOrderExperienceHistory,
    } = await import("./team-order-experience-history.mjs");

    const coldRuntime = createTeamOrderSessionRuntime(sync, {
      profileId: "p1",
      statusDir: outDir,
      teamOrderConfig,
      experienceConfig,
      teamOrderExperienceHistoryPath: historyPath,
    });
    const coldCapability = coldRuntime.capability(sync);
    assert.equal(coldCapability.requiresExperienceTriggerDecision, false);
    assert.equal(coldCapability.evaluateTrigger({
      iface: "gs.orderFlower.finishOrder",
      args: { boxId: 8 },
    }).coldStartBypass, true);
    await coldRuntime.flush();

    saveTeamOrderExperienceHistory(historyPath, {
      version: 1,
      accounts: {
        u1: {
          accountHistoricalMaxFinalExp: 5_000,
        },
      },
    });
    const historicalRuntime = createTeamOrderSessionRuntime(sync, {
      profileId: "p1",
      statusDir: outDir,
      teamOrderConfig,
      experienceConfig,
      teamOrderExperienceHistoryPath: historyPath,
    });
    const capability = historicalRuntime.capability(sync);
    const decision = capability.evaluateTrigger({
      iface: "gs.orderFlower.finishOrder",
      args: { boxId: 8 },
    });

    assert.equal(capability.requiresExperienceTriggerDecision, true);
    assert.equal(capability.accountHistoricalMaxTeamExp, 5_000);
    assert.equal(capability.thresholdPercent, 1.25);
    assert.equal(capability.minimumRemainingExp, 132);
    assert.equal(decision.triggeringResidentOrderMaxExp, 500);
    assert.equal(decision.minimumRemainingExp, 132);
    assert.equal(decision.minimumRemainingExp, capability.minimumRemainingExp);
    assert.equal(decision.teamOrderGuardExp, 10_000);
    assert.equal(decision.requiredExperienceSpace, 10_632);
    assert.equal(decision.blocked, true);
    assert.equal(decision.forceTriggerProtectionEnabled, true);
    await historicalRuntime.flush();

    const allowedSync = {
      ...sync,
      $usrTot: {
        ...sync.$usrTot,
        data: {
          ...sync.$usrTot.data,
          lvlExp: 100,
          nextExp: 20_000,
        },
      },
    };
    const reservedRuntime = createTeamOrderSessionRuntime(allowedSync, {
      profileId: "p1",
      statusDir: outDir,
      teamOrderConfig,
      experienceConfig,
      teamOrderExperienceHistoryPath: historyPath,
    });
    const triggerAction = {
      iface: "gs.orderFlower.finishOrder",
      args: { boxId: 8 },
    };
    const allowedDecision =
      reservedRuntime.capability(allowedSync).evaluateTrigger(triggerAction);
    const changedSync = {
      ...allowedSync,
      $usrTot: {
        ...allowedSync.$usrTot,
        data: {
          ...allowedSync.$usrTot.data,
          lvlExp: 19_900,
        },
      },
    };
    const reusedDecision =
      reservedRuntime.capability(changedSync).evaluateTrigger(triggerAction);

    assert.equal(allowedDecision.blocked, false);
    assert.equal(reusedDecision.blocked, false);
    assert.equal(reusedDecision.teamOrderReservationId, allowedDecision.teamOrderReservationId);
    assert.equal(reusedDecision.triggerDecisionReused, true);

    const cancelled = reservedRuntime.cancelTriggerReservation({
      ...triggerAction,
      teamTriggerDecision: allowedDecision,
    }, "resident-order-request-failed");
    assert.equal(cancelled.teamOrderReservationId, allowedDecision.teamOrderReservationId);
    assert.equal(cancelled.reason, "resident-order-request-failed");
    assert.equal(
      reservedRuntime.capability(changedSync).evaluateTrigger(triggerAction).blocked,
      true,
    );

    const secondAllowedDecision =
      reservedRuntime.capability(allowedSync).evaluateTrigger(triggerAction);
    assert.equal(secondAllowedDecision.blocked, false);
    assert.equal(reservedRuntime.recordCompletedExperience(
      allowedSync,
      allowedSync,
      {
        handled: true,
        finalReason: "server-ended",
      },
    ), null);
    assert.equal(reservedRuntime.capability(allowedSync).teamOrderReservationId, null);
    assert.equal(
      reservedRuntime.capability(changedSync).evaluateTrigger(triggerAction).blocked,
      true,
    );
    await reservedRuntime.flush();
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
