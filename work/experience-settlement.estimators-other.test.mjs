import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateExperienceGuardThreshold,
  classifyExperienceInterface,
  DEFAULT_EXPERIENCE_GUARD_MODE,
  EXPERIENCE_GUARD_MODES,
  EXPERIENCE_GUARD_REMAINING_RATE,
  estimateExperienceAction,
  evaluateExperienceAction,
  isExperienceGuardActive,
  isValidExperienceGuardMode,
  loadExperienceSettlementConfig,
  normalizeExperienceGuardMode,
  resolveExperienceGuardThresholdPercent,
} from "./experience-settlement.mjs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";

const CONFIG_PATH = getDefaultStaticConfigPath();

function syncWithAccount({
  currentExp = 100,
  requiredExp = 1_000,
  noble = false,
} = {}) {
  return {
    $usrTot: {
      data: {
        lvl: 40,
        lvlExp: currentExp,
        nextExp: requiredExp,
      },
    },
    rchgTot: {
      cardMap: noble
        ? {
            1: {
              isMain: true,
            },
          }
        : {},
    },
  };
}

test("estimateExperienceAction calculates customer skill experience per component flower", () => {
  const config = {
    compatible: true,
    monthCardExpAdd: 0.25,
    flowers: new Map([
      [101, { id: 101, experience: 10 }],
      [102, { id: 102, experience: 100 }],
    ]),
    flowerArts: new Map([
      [9001, {
        id: 9001,
        experiencePrice: 300,
        flowerIds: [101, 102],
      }],
    ]),
    flowerAdvanceSkillById: new Map([
      ["7001", {
        id: 7001,
        skillType: 2,
        valueType: 2,
        value1: 1_000,
      }],
      ["7002", {
        id: 7002,
        skillType: 2,
        valueType: 2,
        value1: 2_000,
      }],
    ]),
  };
  const syncValue = {
    ...syncWithAccount({ noble: true }),
    orderCustomerTot: {
      orderCustomer: {
        orderMap: {
          7: {
            npcId: 7,
            artId: 9001,
            num: 2,
          },
        },
      },
    },
    cultivateTot: {
      cultivateMap: {
        101: {
          flowerId: 101,
          advanceSlotMap: {
            1: { slotId: 1, skillId: 7001 },
          },
        },
        102: {
          flowerId: 102,
          advanceSlotMap: {
            1: { slotId: 1, skillId: 7002 },
          },
        },
      },
    },
  };

  const estimate = estimateExperienceAction({
    iface: "gs.orderCustomer.finishOrder",
    arg: { npcId: 7 },
    syncValue,
    config,
  });

  assert.equal(estimate.known, true);
  assert.equal(estimate.maxExp, 820);
  assert.equal(estimate.details.nobleAdd, 0.25);
  assert.deepEqual(
    estimate.details.skillRows.map((row) => ({
      flowerId: row.flowerId,
      baseExp: row.baseExp,
      skillValue: row.skillValue,
      skillExp: row.skillExp,
    })),
    [
      { flowerId: 101, baseExp: 10, skillValue: 0.1, skillExp: 1 },
      { flowerId: 102, baseExp: 100, skillValue: 0.2, skillExp: 27 },
    ],
  );
});

test("estimateExperienceAction fails closed for palace order when suit state is absent", () => {
  const estimate = estimateExperienceAction({
    iface: "gs.orderPalace.finishOrder",
    syncValue: {
      orderPalaceTot: {
        orderPalace: { flowerId: 101, num: 1 },
      },
      rchgTot: { cardMap: {} },
    },
    config: {
      compatible: true,
      monthCardExpAdd: 0,
      flowers: new Map([[101, { id: 101, experience: 100 }]]),
      flowerArts: new Map(),
      flowerAdvanceSkillById: new Map(),
      fashionSuits: new Map([[10040, {
        id: 10040,
        unitIds: [11050040],
        triggerAttributeId: 114,
        triggerLimit: 1,
        experienceAdd: 0.5,
      }]]),
    },
  });

  assert.equal(estimate.known, false);
  assert.equal(estimate.source, "palace-order-state-unknown");
});

test("estimateExperienceAction uses additive palace bonuses and real fashion sync state", () => {
  const nowMs = Date.parse("2026-07-29T08:00:00.000Z");
  const unitIds = [11050040, 12150040];
  const config = {
    compatible: true,
    monthCardExpAdd: 0.25,
    flowers: new Map([
      [101, { id: 101, experience: 100 }],
    ]),
    flowerArts: new Map(),
    flowerAdvanceSkillById: new Map([
      ["7002", {
        id: 7002,
        skillType: 2,
        valueType: 2,
        value1: 2_000,
      }],
    ]),
    fashionSuits: new Map([
      [10040, {
        id: 10040,
        unitIds,
        triggerAttributeId: 114,
        triggerLimit: 1,
        experienceAdd: 0.5,
      }],
    ]),
  };
  const syncValue = {
    ...syncWithAccount({ noble: true }),
    orderPalaceTot: {
      orderPalace: {
        flowerId: 101,
        num: 2,
      },
    },
    cultivateTot: {
      cultivateMap: {
        101: {
          flowerId: 101,
          advanceSlotMap: {
            1: { slotId: 1, skillId: 7002 },
          },
        },
      },
    },
    fashionTot: {
      fashionMap: {
        10040: {
          fashionId: 10040,
          triggerRcd: {
            114: {
              count: 0,
              ltTime: "2026-07-29T07:00:00.000Z",
            },
          },
        },
      },
      fashionUnitMap: Object.fromEntries(
        unitIds.map((unitId) => [unitId, {
          tempId: unitId,
          cTime: "2026-07-01T00:00:00.000Z",
        }]),
      ),
    },
  };

  const estimate = estimateExperienceAction({
    iface: "gs.orderPalace.finishOrder",
    syncValue,
    config,
    nowMs,
  });

  assert.equal(estimate.known, true);
  assert.equal(estimate.maxExp, 390);
  assert.equal(estimate.details.baseTotalExp, 200);
  assert.equal(estimate.details.skillValue, 0.2);
  assert.equal(estimate.details.nobleAdd, 0.25);
  assert.equal(estimate.details.suitExpAdd, 0.5);
});

test("estimateExperienceAction predicts team reward and configured task rewards", () => {
  const config = loadExperienceSettlementConfig(CONFIG_PATH);
  const team = estimateExperienceAction({
    iface: "gs.orderTeam.recvRwd",
    arg: {},
    syncValue: {
      ...syncWithAccount(),
      orderTeamTot: {
        orderTeam: {
          orderNum: 1,
          rwd: { 2: 200 },
        },
      },
    },
    config,
  });
  const mainTask = estimateExperienceAction({
    iface: "gs.taskMain.recv",
    arg: { taskId: 310001 },
    syncValue: syncWithAccount(),
    config,
  });
  const cyclic = estimateExperienceAction({
    iface: "gs.actCyclicNote.recvTaskRwd",
    arg: { taskId: 1001 },
    syncValue: syncWithAccount(),
    config,
  });

  assert.equal(team.maxExp, 8_200);
  assert.equal(mainTask.maxExp, 200);
  assert.equal(cyclic.maxExp, 0);
});

test("estimateExperienceAction predicts cyclic story order experience from official config", () => {
  const config = loadExperienceSettlementConfig(CONFIG_PATH);
  const makeStorySync = (expOrderNum) => ({
    ...syncWithAccount(),
    actTot: {
      map: {
        99001: {
          batchId: 99001,
          tmpType: 4003,
          phase: 2,
          ext: {
            cyclicStory: {
              expOrderNum,
              orderInfo: {
                0: { orderId: 1, flowerId: 23001, validTime: Date.now() - 1 },
              },
            },
          },
        },
      },
    },
  });

  const earning = estimateExperienceAction({
    iface: "gs.actCyclicStory.recvOrderRwd",
    arg: { batchId: 99001, orderIdx: 0 },
    syncValue: makeStorySync(399),
    config,
  });
  const exhausted = estimateExperienceAction({
    iface: "gs.actCyclicStory.recvOrderRwd",
    arg: { batchId: 99001, orderIdx: 0 },
    syncValue: makeStorySync(400),
    config,
  });

  assert.equal(earning.known, true);
  assert.equal(earning.maxExp, 2_500);
  assert.equal(earning.source, "cyclic-story-order-config");
  assert.deepEqual(earning.details, {
    batchId: 99001,
    orderIdx: 0,
    orderId: 1,
    flowerId: 23001,
    flowerExperience: 25,
    cost: 80,
    expOrderNum: 399,
    expOrderMax: 400,
    expValue: 1.25,
  });
  assert.equal(exhausted.known, true);
  assert.equal(exhausted.maxExp, 0);
});
