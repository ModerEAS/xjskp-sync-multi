import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { ITEM_IDS } from "./garden-state.mjs";

import {
  raw,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：经验保护与组队订单的原子结算、并发串行化。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("experience regression lets an active team order settle atomically before blocking ordinary rewards", async () => {
  const { createExperienceGuardedWs } = await import(
    `./inspect-garden-dryrun.mjs?experience-active-team-regression=${Date.now()}`
  );
  const experienceConfig = {
    compatible: true,
    reasons: [],
    monthCardExpAdd: 0,
    flowers: new Map(),
    flowerLevelExact: new Map([
      ["2310801", { id: "2310801", harvestExp: 10 }],
    ]),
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
  const syncRef = {
    current: {
      $usrTot: {
        data: {
          lvl: 40,
          lvlExp: 100,
          nextExp: 1_000,
        },
      },
      orderTeamTot: {
        orderTeam: {
          status: 3,
        },
      },
      usrLandTot: {
        usrLand: {
          landMap: {
            1001: { flowerId: 23108, state: 3 },
          },
        },
      },
      cultivateTot: {
        cultivateMap: {
          23108: { flowerId: 23108, lvl: 1 },
        },
      },
    },
  };
  const requests = [];
  const settlementAudits = [];
  const ws = {
    async request(iface) {
      requests.push(iface);
      if (iface === "gs.usr.lazySync") {
        return raw({
          $usrTot: {
            data: {
              lvl: 40,
              lvlExp: 90,
            },
          },
        });
      }
      if (iface === "gs.orderTeam.recvRwd") {
        return raw({
          $usrTot: {
            data: {
              lvl: 40,
              lvlExp: 150,
              nextExp: 1_000,
            },
            oi: {
              bi: {
                [ITEM_IDS.EXPERIENCE]: 50,
              },
            },
          },
          orderTeamTot: {
            orderTeam: {
              status: 0,
            },
          },
        });
      }
      if (iface === "gs.usrLand.harvest") return raw({});
      throw new Error(`unexpected iface ${iface}`);
    },
  };
  const guarded = createExperienceGuardedWs(ws, "token", syncRef, {
    experienceConfig,
    onExperienceSettlementAudit: (entry) => settlementAudits.push(entry),
  });

  await assert.rejects(
    guarded.request("gs.usrLand.harvest", { landId: 1001 }),
    (error) => error?.experienceGuard?.reason === "experience-snapshot-regression",
  );
  const rewardRaw = await guarded.request("gs.orderTeam.recvRwd", {});
  assert.equal(rewardRaw.v.$usrTot.data.lvlExp, 150);
  assert.equal(syncRef.current.$usrTot.data.lvlExp, 150);
  assert.equal(syncRef.current.orderTeamTot.orderTeam.status, 0);
  await assert.rejects(
    guarded.request("gs.usrLand.harvest", { landId: 1001 }),
    (error) => error?.reason === "experience-guard",
  );
  assert.deepEqual(requests, [
    "gs.usr.lazySync",
    "gs.usr.lazySync",
    "gs.orderTeam.recvRwd",
  ]);
  const rewardAudit = settlementAudits.find(
    (entry) => entry.iface === "gs.orderTeam.recvRwd",
  );
  assert.match(rewardAudit.requestId, /^exp-na-\d+$/);
  assert.equal(rewardAudit.actualExpDelta, 50);
  const postTeamBlockedAudit = settlementAudits.find(
    (entry) => entry.experienceSource === "blocked-existing-conflict",
  );
  assert.match(postTeamBlockedAudit.requestId, /^exp-na-\d+$/);
  assert.equal(postTeamBlockedAudit.iface, "gs.usrLand.harvest");
  assert.equal(postTeamBlockedAudit.conflict, true);
  assert.equal(
    postTeamBlockedAudit.conflictReason,
    "same-level-experience-regression",
  );
});

test("authorized no-history team cold start reaches the exact resident trigger request", async () => {
  const {
    createExperienceGuardedWs,
    requestResidentOrderAction,
  } = await import(
    `./inspect-garden-dryrun.mjs?team-cold-start-request=${Date.now()}`
  );
  const experienceConfig = {
    compatible: true,
    reasons: [],
    monthCardExpAdd: 0,
    flowers: new Map([
      [23001, { id: 23001, experience: 100 }],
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
  const syncRef = {
    current: {
      $usrTot: {
        data: {
          lvl: 49,
          lvlExp: 994,
          nextExp: 1_000,
        },
      },
      orderFlowerTot: {
        orderFlower: {
          orderSatin: {
            flowers: [[23001, 1]],
          },
        },
      },
    },
  };
  const requests = [];
  const ws = {
    async request(iface, args) {
      requests.push({ iface, args });
      if (iface === "gs.usr.lazySync") return raw({});
      if (iface === "gs.orderFlower.finishSatinOrder") {
        return raw({
          $usrTot: {
            data: {
              lvl: 50,
              lvlExp: 94,
              nextExp: 2_000,
            },
            oi: {
              bi: {
                [ITEM_IDS.EXPERIENCE]: 100,
              },
            },
          },
        });
      }
      throw new Error(`unexpected iface ${iface}`);
    },
  };
  const guarded = createExperienceGuardedWs(ws, "token", syncRef, {
    experienceConfig,
  });
  const action = {
    kind: "satin",
    iface: "gs.orderFlower.finishSatinOrder",
    args: {},
    residentBoardTotalBefore: 49,
    residentBoardTotalAfter: 50,
    teamTriggerDecision: {
      blocked: false,
      coldStartBypass: true,
      reason: "cold-start-user-authorized",
      teamOrderReservationId: "team-exp-test-cold-start",
    },
  };

  await requestResidentOrderAction(
    guarded,
    "token",
    action,
    "satin order submit failed",
  );

  assert.equal(
    requests.filter((entry) => entry.iface === "gs.orderFlower.finishSatinOrder").length,
    1,
  );
});

test("experience guard serializes concurrent reward actions and releases the lock after errors", async () => {
  const { createExperienceGuardedWs } = await import(
    `./inspect-garden-dryrun.mjs?experience-action-lock=${Date.now()}`
  );
  const experienceConfig = {
    compatible: true,
    reasons: [],
    monthCardExpAdd: 0,
    flowers: new Map(),
    flowerLevelExact: new Map([
      ["2310801", { id: "2310801", harvestExp: 10 }],
    ]),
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
  const syncRef = {
    current: {
      $usrTot: {
        data: {
          lvl: 40,
          lvlExp: 100,
          nextExp: 1_000,
        },
      },
      usrLandTot: {
        usrLand: {
          landMap: {
            1001: { flowerId: 23108, state: 3 },
            1002: { flowerId: 23108, state: 3 },
          },
        },
      },
      cultivateTot: {
        cultivateMap: {
          23108: { flowerId: 23108, lvl: 1 },
        },
      },
    },
  };
  let releaseFirst;
  const firstStarted = new Promise((resolve) => {
    releaseFirst = { resolve, reject: null };
  });
  let unblockFirst;
  const firstBlocked = new Promise((resolve, reject) => {
    unblockFirst = { resolve, reject };
  });
  let activeRequests = 0;
  let maxActiveRequests = 0;
  const harvestCalls = [];
  const ws = {
    async request(iface, args) {
      if (iface === "gs.usr.lazySync") return raw({});
      assert.equal(iface, "gs.usrLand.harvest");
      activeRequests += 1;
      maxActiveRequests = Math.max(maxActiveRequests, activeRequests);
      harvestCalls.push(args.landId);
      try {
        if (args.landId === 1001) {
          releaseFirst.resolve();
          await firstBlocked;
          throw new Error("first harvest failed");
        }
        return raw({
          $usrTot: {
            data: {
              lvl: 40,
              lvlExp: 110,
              nextExp: 1_000,
            },
            oi: {
              bi: {
                [ITEM_IDS.EXPERIENCE]: 10,
              },
            },
          },
        });
      } finally {
        activeRequests -= 1;
      }
    },
  };
  const guarded = createExperienceGuardedWs(ws, "token", syncRef, {
    experienceConfig,
  });

  const first = guarded.request("gs.usrLand.harvest", { landId: 1001 });
  await firstStarted;
  const second = guarded.request("gs.usrLand.harvest", { landId: 1002 });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(harvestCalls, [1001]);

  unblockFirst.resolve();
  await assert.rejects(first, /first harvest failed/);
  await second;

  assert.deepEqual(harvestCalls, [1001, 1002]);
  assert.equal(maxActiveRequests, 1);
  assert.equal(syncRef.current.$usrTot.data.lvlExp, 110);
});
