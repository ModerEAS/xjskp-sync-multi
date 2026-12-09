import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { ITEM_IDS } from "./garden-state.mjs";

import {
  raw,
  cycleTestSettingsPath,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：组队订单运行时：自定义守卫倍率、最终经验差、升级后经验重置。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("team-order runtime applies an injected custom guard multiplier", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "team-order-guard-multiplier-"));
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
    } = await import(`./inspect-garden-dryrun.mjs?team-order-guard-multiplier=${Date.now()}`);
    const {
      saveTeamOrderExperienceHistory,
    } = await import("./team-order-experience-history.mjs");

    saveTeamOrderExperienceHistory(historyPath, {
      version: 1,
      accounts: {
        u1: {
          accountHistoricalMaxFinalExp: 5_000,
        },
      },
    });
    const runtime = createTeamOrderSessionRuntime(sync, {
      profileId: "p1",
      statusDir: outDir,
      teamOrderConfig,
      experienceConfig,
      teamOrderExperienceHistoryPath: historyPath,
      getTeamOrderGuardMultiplier: () => 3,
    });
    const capability = runtime.capability(sync);
    const decision = capability.evaluateTrigger({
      iface: "gs.orderFlower.finishOrder",
      args: { boxId: 8 },
    });

    assert.equal(capability.teamOrderGuardMultiplier, 3);
    assert.equal(capability.teamOrderGuardExp, 15_000);
    assert.equal(capability.accountHistoricalMaxTeamExp, 5_000);
    assert.equal(decision.teamOrderGuardExp, 15_000);
    assert.equal(decision.requiredExperienceSpace, 15_632);
    await runtime.flush();

    const defaultRuntime = createTeamOrderSessionRuntime(sync, {
      profileId: "p1",
      statusDir: outDir,
      teamOrderConfig,
      experienceConfig,
      teamOrderExperienceHistoryPath: historyPath,
    });
    assert.equal(defaultRuntime.capability(sync).teamOrderGuardMultiplier, 2);
    await defaultRuntime.flush();
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("team-order runtime records only a completed final experience delta", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "team-order-experience-record-"));
  const historyPath = path.join(outDir, "team-order-experience-history.json");
  const oldEnv = { ...process.env };
  process.env.PROFILE_ID = "p1";
  process.env.AUTO_HANDLE_TEAM_ORDERS = "1";
  const sync = {
    $usrTot: {
      data: {
        id: "u1",
        lvl: 40,
        lvlExp: 100,
        nextExp: 100_000,
        bag: {},
      },
    },
    orderTeamTot: {
      orderTeam: { status: 3 },
    },
  };
  const completed = {
    ...sync,
    $usrTot: {
      data: {
        ...sync.$usrTot.data,
        lvlExp: 4_100,
      },
    },
    orderTeamTot: {
      orderTeam: { status: 0 },
    },
  };

  try {
    const {
      createTeamOrderSessionRuntime,
    } = await import(`./inspect-garden-dryrun.mjs?team-order-experience-record=${Date.now()}`);
    const {
      loadTeamOrderExperienceHistory,
    } = await import("./team-order-experience-history.mjs");
    const runtime = createTeamOrderSessionRuntime(sync, {
      profileId: "p1",
      statusDir: outDir,
      teamOrderConfig: {
        durationSeconds: 50,
        maxOrderNum: 160,
        refreshPerSecond: 4,
        orders: new Map(),
      },
      experienceConfig: {
        compatible: true,
        reasons: [],
      },
      teamOrderExperienceHistoryPath: historyPath,
    });

    runtime.recordCompletedExperience(sync, completed, {
      handled: true,
      finalReason: "server-ended",
    });
    runtime.recordCompletedExperience(completed, {
      ...completed,
      $usrTot: {
        data: {
          ...completed.$usrTot.data,
          lvlExp: 9_100,
        },
      },
    }, {
      handled: true,
      finalReason: "settlement-pending",
    });

    const history = loadTeamOrderExperienceHistory(historyPath);
    assert.equal(history.accounts.u1.accountHistoricalMaxFinalExp, 4_000);
    assert.equal(history.accounts.u1.sampleCount, 1);
    await runtime.flush();
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("team-order runtime records recvRwd item 2 delta even when level-up resets lvlExp", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "team-order-experience-level-up-"));
  const historyPath = path.join(outDir, "team-order-experience-history.json");
  const oldEnv = { ...process.env };
  process.env.PROFILE_ID = "p1";
  process.env.AUTO_HANDLE_TEAM_ORDERS = "1";
  const sync = {
    $usrTot: {
      data: {
        id: "u1",
        lvl: 49,
        lvlExp: 9_995,
        nextExp: 10_000,
        bag: {},
      },
    },
    orderTeamTot: {
      orderTeam: { status: 3 },
    },
  };
  const levelledSync = {
    ...sync,
    $usrTot: {
      data: {
        ...sync.$usrTot.data,
        lvl: 50,
        lvlExp: 7_995,
        nextExp: 20_000,
      },
    },
    orderTeamTot: {
      orderTeam: { status: 0 },
    },
  };

  try {
    const {
      createTeamOrderSessionRuntime,
    } = await import(`./inspect-garden-dryrun.mjs?team-order-level-up-record=${Date.now()}`);
    const {
      loadTeamOrderExperienceHistory,
    } = await import("./team-order-experience-history.mjs");
    const runtime = createTeamOrderSessionRuntime(sync, {
      profileId: "p1",
      statusDir: outDir,
      teamOrderConfig: {
        durationSeconds: 50,
        maxOrderNum: 160,
        refreshPerSecond: 4,
        orders: new Map(),
      },
      experienceConfig: {
        compatible: true,
        reasons: [],
      },
      teamOrderExperienceHistoryPath: historyPath,
    });
    runtime.bind({
      async request(iface) {
        assert.equal(iface, "gs.orderTeam.recvRwd");
        return raw({
          $usrTot: {
            oi: {
              bi: {
                [ITEM_IDS.EXPERIENCE]: 8_000,
              },
            },
          },
          orderTeamTot: {
            orderTeam: { status: 0 },
          },
        });
      },
    }, "token");

    const result = await runtime.runner.handle(sync, {
      trigger: "settlement",
      config: runtime.config,
    });
    runtime.recordCompletedExperience(sync, levelledSync, result);

    const history = loadTeamOrderExperienceHistory(historyPath);
    assert.equal(history.accounts.u1.accountHistoricalMaxFinalExp, 8_000);
    assert.equal(history.accounts.u1.sampleCount, 1);
    await runtime.flush();
  } finally {
    process.env = oldEnv;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
