import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { ITEM_IDS } from "./garden-state.mjs";

import {
  raw,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：经验保护审计：失败请求、等级跨越、未分类接口、权威 lazySync。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("experience guard audits a sent reward request that fails and preserves the original error", async () => {
  const { createExperienceGuardedWs } = await import(
    `./inspect-garden-dryrun.mjs?experience-request-error-audit=${Date.now()}`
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
  const requestError = new Error("harvest request failed");
  const settlementAudits = [];
  const ws = {
    async request(iface) {
      if (iface === "gs.usr.lazySync") return raw({});
      if (iface === "gs.usrLand.harvest") throw requestError;
      throw new Error(`unexpected iface ${iface}`);
    },
  };
  const guarded = createExperienceGuardedWs(ws, "token", syncRef, {
    experienceConfig,
    cycle: 9,
    onExperienceSettlementAudit: (entry) => settlementAudits.push(entry),
  });

  await assert.rejects(
    guarded.request("gs.usrLand.harvest", { landId: 1001 }),
    (error) => error === requestError,
  );
  const requestAudit = settlementAudits.find(
    (entry) => entry.experienceSource === "request-failed",
  );
  assert.match(requestAudit.requestId, /^exp-9-\d+$/);
  assert.equal(requestAudit.iface, "gs.usrLand.harvest");
  assert.equal(requestAudit.settlementKind, "direct");
  assert.equal(requestAudit.predictedMaxExp, 10);
  assert.equal(requestAudit.conflict, false);
  assert.equal(requestAudit.conflictReason, null);
});

test("experience guard audits response item 2 when an underprediction crosses a level", async () => {
  const { createExperienceGuardedWs } = await import(
    `./inspect-garden-dryrun.mjs?experience-cross-level-audit=${Date.now()}`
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
          lvl: 49,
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
  const audits = [];
  const ws = {
    async request(iface) {
      if (iface === "gs.usr.lazySync") return raw({});
      if (iface === "gs.usrLand.harvest") {
        return raw({
          $usrTot: {
            data: {
              lvl: 50,
              lvlExp: 100,
              nextExp: 2_000,
            },
            oi: {
              bi: {
                [ITEM_IDS.EXPERIENCE]: 300,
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
    onUnexpectedExperienceSettlement: (entry) => audits.push(entry),
  });

  await guarded.request("gs.usrLand.harvest", { landId: 1001 });

  assert.equal(audits.length, 1);
  assert.equal(audits[0].actualExpDelta, 300);
  assert.equal(audits[0].reason, "experience-exceeded-prediction");
  await assert.rejects(
    guarded.request("gs.usrLand.harvest", { landId: 1002 }),
    (error) => error?.reason === "experience-guard",
  );
});

test("unexpected experience from a none interface is merged before fail-closed", async () => {
  const { createExperienceGuardedWs } = await import(
    `./inspect-garden-dryrun.mjs?unexpected-experience-merge=${Date.now()}`
  );
  const experienceConfig = {
    compatible: true,
    reasons: [],
    monthCardExpAdd: 0,
    flowers: new Map(),
    flowerLevelExact: new Map([
      ["2310801", { id: "2310801", harvestExp: 20 }],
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
  const audits = [];
  const ws = {
    async request(iface) {
      if (iface === "gs.usrLand.water") {
        return raw({
          $usrTot: {
            data: {
              lvl: 40,
              lvlExp: 101,
              nextExp: 1_000,
            },
            oi: {
              bi: {
                [ITEM_IDS.EXPERIENCE]: 1,
              },
            },
          },
        });
      }
      if (iface === "gs.usr.lazySync") return raw({});
      throw new Error(`unexpected iface ${iface}`);
    },
  };
  const guarded = createExperienceGuardedWs(ws, "token", syncRef, {
    experienceConfig,
    onUnexpectedExperienceSettlement: (entry) => audits.push(entry),
  });

  await guarded.request("gs.usrLand.water", { landId: 1001 });
  assert.equal(syncRef.current.$usrTot.data.lvlExp, 101);
  assert.equal(audits.length, 1);
  assert.equal(audits[0].actualExpDelta, 1);
  await assert.rejects(
    guarded.request("gs.usrLand.harvest", { landId: 1001 }),
    (error) => error?.reason === "experience-guard",
  );
});

test("experience guard blocks an unclassified interface before sending it", async () => {
  const { createExperienceGuardedWs } = await import(
    `./inspect-garden-dryrun.mjs?unknown-interface-fail-closed=${Date.now()}`
  );
  const experienceConfig = {
    compatible: true,
    reasons: [],
    monthCardExpAdd: 0,
    flowers: new Map(),
    flowerLevelExact: new Map(),
    flowerLevelCfg: new Map(),
    flowerArts: new Map(),
    mainTasks: new Map(),
    cyclicNotes: new Map(),
    flowerAdvanceSkillById: new Map(),
    fashionSuits: new Map(),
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
    },
  };
  const requests = [];
  const ws = {
    async request(iface) {
      requests.push(iface);
      return raw({});
    },
  };
  const guarded = createExperienceGuardedWs(ws, "token", syncRef, {
    experienceConfig,
    getExperienceGuardThresholdPercent: () => 1.25,
  });

  await assert.rejects(
    guarded.request("gs.pearl.draw", {}),
    (error) => (
      error?.reason === "experience-action-blocked"
      && error?.experienceGuard?.reason === "experience-estimate-unknown"
      && error?.experienceGuard?.thresholdPercent === 1.25
      && error?.experienceGuard?.thresholdRemainingExp === 13
      && error?.experienceGuard?.protectionLimitExp === 987
    ),
  );

  assert.deepEqual(requests, ["gs.usr.lazySync"]);
});

test("authority lazy sync merges experience without treating it as a reward action", async () => {
  const { createExperienceGuardedWs } = await import(
    `./inspect-garden-dryrun.mjs?authority-experience-sync=${Date.now()}`
  );
  const syncRef = {
    current: {
      $usrTot: {
        data: {
          lvl: 40,
          lvlExp: 100,
          nextExp: 1_000,
        },
      },
    },
  };
  const audits = [];
  const ws = {
    async request(iface) {
      assert.equal(iface, "gs.usr.lazySync");
      return raw({
        $usrTot: {
          data: {
            lvl: 40,
            lvlExp: 200,
            nextExp: 1_000,
          },
          oi: {
            bi: {
              [ITEM_IDS.EXPERIENCE]: 100,
            },
          },
        },
      });
    },
  };
  const guarded = createExperienceGuardedWs(ws, "token", syncRef, {
    onUnexpectedExperienceSettlement: (entry) => audits.push(entry),
  });

  await guarded.request("gs.usr.lazySync", {});

  assert.equal(syncRef.current.$usrTot.data.lvlExp, 200);
  assert.deepEqual(audits, []);
});
