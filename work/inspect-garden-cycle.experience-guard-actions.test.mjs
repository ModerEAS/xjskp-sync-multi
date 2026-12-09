import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { ITEM_IDS } from "./garden-state.mjs";

import {
  raw,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：经验保护对动作的前置合并与失败关闭。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("experience interface compatibility helper separates team submission from reward settlement", async () => {
  const { isExperienceRewardIface } = await import(
    `./inspect-garden-dryrun.mjs?team-order-experience-ifaces=${Date.now()}`
  );

  assert.equal(isExperienceRewardIface("gs.orderTeam.takeOrder"), false);
  assert.equal(isExperienceRewardIface("gs.orderTeam.takeStoredOrder"), false);
  assert.equal(isExperienceRewardIface("gs.orderTeam.submitOrder"), false);
  assert.equal(isExperienceRewardIface("gs.orderTeam.recvRwd"), true);
  for (const iface of [
    "gs.orderTeam.refreshOrder",
    "gs.orderTeam.storeOrder",
  ]) {
    assert.equal(isExperienceRewardIface(iface), false, iface);
  }
  // 视频单走通用分享接口 gs.usr.share（c_share 有 53 个 shareId 共用），不能登记进
  // experience-settlement 的共享无经验集合，必须由 dryrun 的局部覆盖判定为 none。
  assert.equal(isExperienceRewardIface("gs.usr.share"), false);
  assert.equal(isExperienceRewardIface("gs.orderFlower.recvOrderRwd"), false);
});

test("0.5 percent experience threshold is an actual protection boundary", async () => {
  const { summarizeExperienceGuard } = await import(
    `./inspect-garden-dryrun.mjs?experience-status-only-threshold=${Date.now()}`
  );

  const guard = summarizeExperienceGuard({
    $usrTot: {
      data: {
        lvl: 40,
        lvlExp: 9_950_000,
        nextExp: 10_000_000,
      },
    },
  });

  assert.equal(guard.blocked, true);
  assert.equal(guard.thresholdReached, true);
  assert.equal(guard.thresholdPercent, 0.5);
  assert.equal(guard.thresholdRemainingExp, 50_000);
  assert.equal(guard.reason, "experience-protection-boundary");
});

test("experience guard merges direct experience response before the next action", async () => {
  const { createExperienceGuardedWs } = await import(
    `./inspect-garden-dryrun.mjs?experience-response-merge=${Date.now()}`
  );
  const experienceConfig = {
    compatible: true,
    reasons: [],
    monthCardExpAdd: 0,
    flowers: new Map(),
    flowerLevelExact: new Map([
      ["2310801", { id: "2310801", harvestExp: 100 }],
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
          lvlExp: 800,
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
  let harvestRequests = 0;
  const settlementAudits = [];
  const ws = {
    async request(iface) {
      if (iface === "gs.usr.lazySync") return raw({});
      if (iface === "gs.usrLand.harvest") {
        harvestRequests += 1;
        return raw({
          $usrTot: {
            data: {
              lvl: 40,
              lvlExp: 900,
            },
            itemAddChg: {
              itemAddRcdList: [
                {
                  itemMap: {
                    [ITEM_IDS.EXPERIENCE]: 100,
                  },
                },
              ],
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
    cycle: 1,
    onExperienceSettlementAudit: (entry) => settlementAudits.push(entry),
  });

  const firstRaw = await guarded.request("gs.usrLand.harvest", { landId: 1001 });
  assert.equal(firstRaw.v.$usrTot.oi.bi[ITEM_IDS.EXPERIENCE], 100);
  await assert.rejects(
    guarded.request("gs.usrLand.harvest", { landId: 1002 }),
    (error) => (
      error?.reason === "experience-action-blocked"
      && error?.experienceGuard?.reason === "experience-protection-boundary"
    ),
  );

  assert.equal(harvestRequests, 1);
  assert.equal(syncRef.current.$usrTot.data.lvlExp, 900);
  const refreshAudit = settlementAudits.find(
    (entry) => entry.iface === "gs.usr.lazySync",
  );
  assert.equal(refreshAudit.resolution, "no-experience-evidence");
  assert.equal(refreshAudit.experienceSource, "no-experience-evidence");
  const harvestAudit = settlementAudits.find(
    (entry) => entry.iface === "gs.usrLand.harvest",
  );
  assert.match(harvestAudit.requestId, /^exp-1-\d+$/);
  assert.equal(harvestAudit.settlementKind, "direct");
  assert.equal(harvestAudit.predictionSource, "flower-level-harvest-exp");
  assert.equal(harvestAudit.predictedMinExp, 100);
  assert.equal(harvestAudit.predictedMaxExp, 100);
  assert.deepEqual(harvestAudit.predictionDetails, {
    landId: 1001,
    flowerId: 23108,
    flowerLevel: 1,
    baseExp: 100,
    flowerSkillExpAdd: 0,
    globalExpAdd: 0,
    configSource: "exact",
  });
  assert.equal(harvestAudit.beforeLevel, 40);
  assert.equal(harvestAudit.beforeExp, 800);
  assert.deepEqual(harvestAudit.absoluteCandidates, [
    { source: "$usrTot.data.lvlExp", value: 900 },
  ]);
  assert.deepEqual(harvestAudit.deltaCandidates, [
    {
      source: "$usrTot.itemAddChg.itemAddRcdList[0].itemMap[2]",
      value: 100,
    },
    { source: "$usrTot.oi.bi[2]", value: 100 },
  ]);
  assert.equal(harvestAudit.deduplicatedDelta, 100);
  assert.equal(harvestAudit.resolvedLevel, 40);
  assert.equal(harvestAudit.resolvedExp, 900);
  assert.equal(harvestAudit.actualExpDelta, 100);
  assert.equal(harvestAudit.resolution, "authoritative-absolute");
  assert.equal(harvestAudit.conflict, false);
  const blockedAudit = settlementAudits.find(
    (entry) => (
      entry.iface === "gs.usrLand.harvest"
      && entry.experienceSource === "blocked-before-request"
    ),
  );
  assert.match(blockedAudit.requestId, /^exp-1-\d+$/);
  assert.equal(blockedAudit.settlementKind, "direct");
  assert.equal(blockedAudit.predictedMaxExp, 100);
});

test("experience guard fails closed when lazySync regresses within the same level", async () => {
  const { createExperienceGuardedWs } = await import(
    `./inspect-garden-dryrun.mjs?experience-lazy-regression=${Date.now()}`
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
  const settlementAudits = [];
  let harvestRequests = 0;
  const ws = {
    async request(iface) {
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
      if (iface === "gs.usrLand.harvest") {
        harvestRequests += 1;
        return raw({});
      }
      throw new Error(`unexpected iface ${iface}`);
    },
  };
  const guarded = createExperienceGuardedWs(ws, "token", syncRef, {
    experienceConfig,
    cycle: 7,
    onExperienceSettlementAudit: (entry) => settlementAudits.push(entry),
  });

  await assert.rejects(
    guarded.request("gs.usrLand.harvest", { landId: 1001 }),
    (error) => (
      error?.reason === "experience-action-blocked"
      && error?.experienceGuard?.reason === "experience-snapshot-regression"
    ),
  );

  assert.equal(harvestRequests, 0);
  assert.equal(syncRef.current.$usrTot.data.lvlExp, 100);
  const regression = settlementAudits.find(
    (entry) => entry.step === "experienceSnapshotRegression",
  );
  assert.equal(regression.requestId, "exp-7-1");
  assert.equal(regression.beforeLevel, 40);
  assert.equal(regression.beforeExp, 100);
  assert.equal(regression.resolvedLevel, 40);
  assert.equal(regression.resolvedExp, 100);
  assert.equal(regression.conflict, true);
  assert.equal(
    regression.conflictReason,
    "same-level-experience-regression",
  );
  const blockedActionAudit = settlementAudits.find(
    (entry) => entry.experienceSource === "blocked-evidence-conflict",
  );
  assert.equal(blockedActionAudit.requestId, "exp-7-2");
  assert.equal(blockedActionAudit.iface, "gs.usrLand.harvest");
  assert.equal(blockedActionAudit.settlementKind, "direct");
  assert.equal(blockedActionAudit.predictedMaxExp, 10);
  assert.equal(blockedActionAudit.conflict, true);
  assert.equal(
    blockedActionAudit.conflictReason,
    "same-level-experience-regression",
  );
});
