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

test("estimateExperienceAction refuses one-key harvest without per-land expansion", () => {
  const estimate = estimateExperienceAction({
    iface: "gs.usrLand.harvestOneKey",
    arg: {},
    syncValue: syncWithAccount(),
    config: loadExperienceSettlementConfig(CONFIG_PATH),
  });

  assert.equal(estimate.known, false);
  assert.equal(estimate.requiresPerLand, true);
  assert.equal(estimate.source, "harvest-one-key-requires-per-land");
});

test("estimateExperienceAction predicts ordinary resident order with flower skill", () => {
  const config = loadExperienceSettlementConfig(CONFIG_PATH);
  const syncValue = {
    ...syncWithAccount(),
    orderFlowerTot: {
      orderFlower: {
        orderMap: {
          8: {
            boxId: 8,
            flowers: [[23001, 2]],
          },
        },
      },
    },
    cultivateTot: {
      cultivateMap: {
        23001: {
          flowerId: 23001,
          lvl: 1,
          advanceSlotMap: {
            1: { slotId: 1, skillId: 2001 },
          },
        },
      },
    },
  };

  const estimate = estimateExperienceAction({
    iface: "gs.orderFlower.finishOrder",
    arg: { boxId: 8 },
    syncValue,
    config,
  });

  assert.equal(estimate.known, true);
  assert.equal(estimate.maxExp, 52);
  assert.equal(estimate.source, "resident-order-config");
  assert.equal(estimate.details.iface, "gs.orderFlower.finishOrder");
  assert.equal(estimate.details.nobleAdd, 0);
  assert.equal(estimate.details.flowerSkillApplied, true);
  assert.deepEqual(
    estimate.details.rows.map(({ flowerId, count }) => ({ flowerId, count })),
    [{ flowerId: 23001, count: 2 }],
  );
});

test("estimateExperienceAction applies cultivation experience skill to satin and decorate orders", () => {
  const config = loadExperienceSettlementConfig(CONFIG_PATH);
  const syncValue = {
    ...syncWithAccount(),
    orderFlowerTot: {
      orderFlower: {
        orderSatin: {
          flowers: [[23001, 2]],
        },
        orderDecorate: {
          flowers: [[23001, 2]],
        },
      },
    },
    cultivateTot: {
      cultivateMap: {
        23001: {
          flowerId: 23001,
          lvl: 1,
          advanceSlotMap: {
            1: { slotId: 1, skillId: 2001 },
          },
        },
      },
    },
  };

  for (const iface of [
    "gs.orderFlower.finishSatinOrder",
    "gs.orderFlower.finishDecorateOrder",
  ]) {
    const estimate = estimateExperienceAction({
      iface,
      arg: {},
      syncValue,
      config,
    });

    assert.equal(estimate.known, true, iface);
    assert.equal(estimate.maxExp, 52, iface);
    assert.equal(estimate.source, "resident-order-config", iface);
    assert.equal(estimate.details.iface, iface);
    assert.equal(estimate.details.nobleAdd, 0);
    assert.equal(estimate.details.flowerSkillApplied, true, iface);
    assert.deepEqual(
      estimate.details.rows.map(({
        flowerId,
        count,
        skillValue,
        skillExp,
      }) => ({
        flowerId,
        count,
        hasCultivationExperienceSkill: skillValue > 0,
        skillExp,
      })),
      [{
        flowerId: 23001,
        count: 2,
        hasCultivationExperienceSkill: true,
        skillExp: 1,
      }],
      iface,
    );
  }
});

test("estimateExperienceAction bounds a flower that only exists in a newer server config", () => {
  const baseConfig = loadExperienceSettlementConfig(CONFIG_PATH);
  // 23700（粉桃虎刺梅）在 522.0.8 就已进 c_flower；用 23900 代表"只有更新服务端才有的花"。
  assert.equal(baseConfig.flowers.has(23900), false, "fixture expects 23900 to be absent locally");

  const estimate = estimateExperienceAction({
    iface: "gs.orderFlower.finishOrder",
    arg: { boxId: 9 },
    config: baseConfig,
    syncValue: {
      ...syncWithAccount(),
      orderFlowerTot: {
        orderFlower: {
          orderMap: { 9: { boxId: 9, flowers: [[23900, 2]] } },
        },
      },
    },
  });

  assert.equal(estimate.known, true);
  assert.equal(estimate.source, "resident-order-config-partial");
  assert.equal(estimate.minExp, 0, "no exact experience is known for a new flower");
  const ceiling = baseConfig.flowerExpCeilingByColor.get(2);
  assert.ok(ceiling > 0);
  assert.equal(estimate.maxExp, ceiling * 2 * 2);
  assert.equal(estimate.details.unknownFlowerCount, 1);
  assert.equal(estimate.details.unknownFlowers[0].flowerId, 23900);
  assert.equal(estimate.details.unknownFlowers[0].basis, "color-2-max-flower-experience");
  assert.equal(estimate.details.rows[0].experienceEstimated, true);
});

test("estimateExperienceAction keeps mixed orders exact for known flowers and bounded for new ones", () => {
  const config = loadExperienceSettlementConfig(CONFIG_PATH);
  const exact = estimateExperienceAction({
    iface: "gs.orderFlower.finishOrder",
    arg: { boxId: 10 },
    config,
    syncValue: {
      ...syncWithAccount(),
      orderFlowerTot: {
        orderFlower: { orderMap: { 10: { boxId: 10, flowers: [[23001, 2]] } } },
      },
    },
  });
  const mixed = estimateExperienceAction({
    iface: "gs.orderFlower.finishOrder",
    arg: { boxId: 10 },
    config,
    syncValue: {
      ...syncWithAccount(),
      orderFlowerTot: {
        orderFlower: { orderMap: { 10: { boxId: 10, flowers: [[23001, 2], [23900, 1]] } } },
      },
    },
  });

  assert.equal(exact.source, "resident-order-config");
  assert.equal(exact.minExp, exact.maxExp);
  assert.equal(mixed.source, "resident-order-config-partial");
  assert.equal(mixed.minExp, exact.maxExp, "known flowers stay exact in the lower bound");
  assert.ok(mixed.maxExp > mixed.minExp);
});

test("estimateExperienceAction still refuses an unknown flower when no ceiling basis exists", () => {
  const baseConfig = loadExperienceSettlementConfig(CONFIG_PATH);
  const estimate = estimateExperienceAction({
    iface: "gs.orderFlower.finishOrder",
    arg: { boxId: 11 },
    config: {
      ...baseConfig,
      flowers: new Map(),
      itemColorById: new Map(),
      flowerExpCeilingByColor: new Map(),
      maxFlowerExperience: 0,
    },
    syncValue: {
      ...syncWithAccount(),
      orderFlowerTot: {
        orderFlower: { orderMap: { 11: { boxId: 11, flowers: [[23900, 2]] } } },
      },
    },
  });

  assert.equal(estimate.known, false);
  assert.equal(estimate.source, "resident-order-flower-config-missing");
});

test("estimateExperienceAction falls back to the global ceiling when a new flower has no item grade", () => {
  const config = loadExperienceSettlementConfig(CONFIG_PATH);
  const estimate = estimateExperienceAction({
    iface: "gs.orderFlower.finishOrder",
    arg: { boxId: 12 },
    config,
    syncValue: {
      ...syncWithAccount(),
      orderFlowerTot: {
        orderFlower: { orderMap: { 12: { boxId: 12, flowers: [[999999, 1]] } } },
      },
    },
  });

  assert.equal(estimate.known, true);
  assert.equal(estimate.source, "resident-order-config-partial");
  assert.equal(estimate.details.unknownFlowers[0].basis, "global-max-flower-experience");
  assert.equal(estimate.maxExp, config.maxFlowerExperience * 2);
});

test("estimateExperienceAction preserves official per-component rounding across noble additions", () => {
  const baseConfig = loadExperienceSettlementConfig(CONFIG_PATH);
  for (const [nobleAdd, expectedMaxExp] of [[0, 52], [0.25, 65], [0.5, 78]]) {
    const estimate = estimateExperienceAction({
      iface: "gs.orderFlower.finishSatinOrder",
      arg: {},
      config: { ...baseConfig, monthCardExpAdd: nobleAdd },
      syncValue: {
        ...syncWithAccount({ noble: nobleAdd > 0 }),
        orderFlowerTot: { orderFlower: { orderSatin: { flowers: [[23001, 2]] } } },
        cultivateTot: { cultivateMap: {
          23001: {
            flowerId: 23001,
            lvl: 1,
            advanceSlotMap: { 1: { slotId: 1, skillId: 2001 } },
          },
        } },
      },
    });
    assert.equal(estimate.known, true);
    assert.equal(estimate.details.nobleAdd, nobleAdd);
    assert.equal(estimate.maxExp, expectedMaxExp);
  }
});

test("estimateExperienceAction matches calibrated satin and decorate server samples", () => {
  const config = loadExperienceSettlementConfig(CONFIG_PATH);
  const syncValue = {
    ...syncWithAccount(),
    orderFlowerTot: {
      orderFlower: {
        orderSatin: {
          flowers: [[23043, 4], [23017, 1], [23126, 1]],
        },
        orderDecorate: {
          flowers: [[23281, 4], [23009, 2]],
        },
      },
    },
    cultivateTot: {
      cultivateMap: {
        23126: {
          flowerId: 23126,
          lvl: 17,
          advanceSlotMap: {
            1: { slotId: 1, skillId: 2010 },
          },
        },
        23281: {
          flowerId: 23281,
          lvl: 17,
          advanceSlotMap: {
            1: { slotId: 1, skillId: 2009 },
            2: { slotId: 2, skillId: 4008 },
            3: { slotId: 3, skillId: 2019 },
          },
        },
      },
    },
  };

  for (const [iface, expectedExp, expectedSkillValue, expectedSkillExp] of [
    ["gs.orderFlower.finishSatinOrder", 704, 0.1, 19],
    ["gs.orderFlower.finishDecorateOrder", 828, 0.31, 180],
  ]) {
    const estimate = estimateExperienceAction({
      iface,
      arg: {},
      syncValue,
      config,
    });

    assert.equal(estimate.known, true, iface);
    assert.equal(estimate.maxExp, expectedExp, iface);
    assert.equal(estimate.details.flowerSkillApplied, true, iface);
    assert.equal(
      estimate.details.rows.reduce((sum, row) => sum + row.skillValue, 0),
      expectedSkillValue,
      iface,
    );
    assert.equal(
      estimate.details.rows.reduce(
        (sum, row) => sum + row.skillExp * row.count,
        0,
      ),
      expectedSkillExp,
      iface,
    );
  }
});

test("estimateExperienceAction applies noble bonus to customer order total", () => {
  const config = loadExperienceSettlementConfig(CONFIG_PATH);
  const syncValue = {
    ...syncWithAccount({ noble: true }),
    orderCustomerTot: {
      orderCustomer: {
        orderMap: {
          7: {
            npcId: 7,
            artId: 302920,
            num: 1,
          },
        },
      },
    },
    cultivateTot: {
      cultivateMap: {
        23229: { flowerId: 23229, lvl: 1 },
        23238: { flowerId: 23238, lvl: 1 },
        23135: { flowerId: 23135, lvl: 1 },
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
  assert.equal(estimate.minExp, 451);
  assert.equal(estimate.maxExp, 451);
  assert.equal(estimate.source, "customer-order-config");
  assert.equal(estimate.details.baseExp, 361);
  assert.equal(estimate.details.skillExp, 0);
  assert.equal(estimate.details.quantity, 1);
  assert.equal(estimate.details.nobleAdd, 0.25);
});

test("estimateExperienceAction includes active VIP 0.25 bonus in customer order prediction", () => {
  const config = loadExperienceSettlementConfig(CONFIG_PATH);
  const estimate = estimateExperienceAction({
    iface: "gs.orderCustomer.finishOrder",
    arg: { npcId: 7 },
    syncValue: {
      ...syncWithAccount({ noble: true }),
      orderCustomerTot: {
        orderCustomer: {
          orderMap: {
            7: { npcId: 7, artId: 300101, num: 1 },
          },
        },
      },
    },
    config,
  });

  assert.equal(estimate.known, true);
  assert.equal(estimate.minExp, 141);
  assert.equal(estimate.maxExp, 141);
  assert.equal(estimate.details.baseExp, 113);
  assert.equal(estimate.details.skillExp, 0);
  assert.equal(estimate.details.nobleAdd, 0.25);
});

test("estimateExperienceAction recognizes an existing noble card by future expiry", () => {
  const config = loadExperienceSettlementConfig(CONFIG_PATH);
  const estimate = estimateExperienceAction({
    iface: "gs.orderCustomer.finishOrder",
    arg: { npcId: 7 },
    syncValue: {
      ...syncWithAccount(),
      rchgTot: {
        cardMap: {
          1: { isMain: false, invalidTime: "2026-12-31T00:00:00Z" },
        },
      },
      orderCustomerTot: {
        orderCustomer: {
          orderMap: {
            7: { npcId: 7, artId: 300101, num: 1 },
          },
        },
      },
    },
    config,
    nowMs: Date.parse("2026-12-25T14:27:23Z"),
  });

  assert.equal(estimate.known, true);
  assert.equal(estimate.maxExp, 141);
  assert.equal(estimate.details.nobleAdd, 0.25);
});

test("estimateExperienceAction predicts no customer order bonus without an active card or configured add", () => {
  const config = loadExperienceSettlementConfig(CONFIG_PATH);
  const baseSync = {
    ...syncWithAccount(),
    orderCustomerTot: {
      orderCustomer: {
        orderMap: {
          7: { npcId: 7, artId: 300101, num: 1 },
        },
      },
    },
  };
  const cases = [
    { label: "no-card", syncValue: { ...baseSync, rchgTot: { cardMap: {} } }, config },
    {
      label: "expired-card",
      syncValue: {
        ...baseSync,
        rchgTot: { cardMap: { 1: { isMain: false, invalidTime: "2025-12-24T00:00:00Z" } } },
      },
      config,
    },
    {
      label: "zero-config-add",
      syncValue: {
        ...baseSync,
        rchgTot: { cardMap: { 1: { isMain: true } } },
      },
      config: { ...config, monthCardExpAdd: 0 },
    },
  ];

  for (const { label, syncValue, config: caseConfig } of cases) {
    const estimate = estimateExperienceAction({
      iface: "gs.orderCustomer.finishOrder",
      arg: { npcId: 7 },
      syncValue,
      config: caseConfig,
      nowMs: Date.parse("2026-12-25T14:27:23Z"),
    });

    assert.equal(estimate.known, true, label);
    assert.equal(estimate.details.nobleAdd, 0, label);
    assert.equal(estimate.maxExp, 113, label);
  }
});

test("estimateExperienceAction applies customer order noble bonus to the total before rounding", () => {
  const config = loadExperienceSettlementConfig(CONFIG_PATH);
  const withQuantity = (noble) => ({
    ...syncWithAccount({ noble }),
    orderCustomerTot: {
      orderCustomer: {
        orderMap: {
          7: { npcId: 7, artId: 300101, num: 3 },
        },
      },
    },
  });

  const boosted = estimateExperienceAction({
    iface: "gs.orderCustomer.finishOrder",
    arg: { npcId: 7 },
    syncValue: withQuantity(true),
    config,
  });
  assert.equal(boosted.known, true);
  assert.equal(boosted.details.quantity, 3);
  assert.equal(boosted.minExp, 424);
  assert.equal(boosted.maxExp, 424);

  const plain = estimateExperienceAction({
    iface: "gs.orderCustomer.finishOrder",
    arg: { npcId: 7 },
    syncValue: withQuantity(false),
    config,
  });
  assert.equal(plain.known, true);
  assert.equal(plain.minExp, 339);
  assert.equal(plain.maxExp, 339);
});

test("estimateExperienceAction fails closed for customer order when noble state is absent", () => {
  const estimate = estimateExperienceAction({
    iface: "gs.orderCustomer.finishOrder",
    arg: { npcId: 7 },
    syncValue: {
      orderCustomerTot: {
        orderCustomer: {
          orderMap: { 7: { artId: 9001, num: 1 } },
        },
      },
    },
    config: {
      compatible: true,
      monthCardExpAdd: 0.25,
      flowers: new Map([[101, { id: 101, experience: 10 }]]),
      flowerArts: new Map([[9001, {
        id: 9001,
        experiencePrice: 100,
        experiencePriceKnown: true,
        flowerIds: [101],
      }]]),
      flowerAdvanceSkillById: new Map(),
    },
  });

  assert.equal(estimate.known, false);
  assert.equal(estimate.source, "customer-order-noble-state-unknown");
});
