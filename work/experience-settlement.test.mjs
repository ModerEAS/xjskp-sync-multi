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

test("estimateExperienceAction keeps the exact 345 satin calculation", () => {
  const estimate = estimateExperienceAction({
    iface: "gs.orderFlower.finishSatinOrder",
    arg: {},
    syncValue: {
      ...syncWithAccount(),
      orderFlowerTot: {
        orderFlower: {
          orderSatin: {
            flowers: [[23003, 2], [23122, 3], [23002, 1]],
            finishCnt: 12,
            isVideo: 0,
            cTime: "2026-09-01T14:00:00.000Z",
            cdTime: "2026-09-01T14:00:00.000Z",
          },
        },
      },
    },
    config: loadExperienceSettlementConfig(CONFIG_PATH),
  });

  assert.equal(estimate.known, true);
  assert.equal(estimate.maxExp, 345);
});

test("classifyExperienceInterface matches the current client settlement points", () => {
  for (const iface of [
    "gs.usrLand.harvest",
    "gs.usrLand.harvestOneKey",
    "gs.orderFlower.finishOrder",
    "gs.orderFlower.finishSatinOrder",
    "gs.orderFlower.finishDecorateOrder",
    "gs.orderCustomer.finishOrder",
    "gs.orderPalace.finishOrder",
    "gs.orderTeam.recvRwd",
  ]) {
    assert.equal(classifyExperienceInterface(iface).kind, "direct");
  }

  for (const iface of [
    "gs.taskMain.recv",
    "gs.actCyclicNote.recvTaskRwd",
    "gs.actCyclicStory.recvOrderRwd",
  ]) {
    assert.equal(classifyExperienceInterface(iface).kind, "conditional");
  }

  for (const iface of [
    "gs.usrLand.plant",
    "gs.usrLand.water",
    "gs.orderCustomer.genOrder",
    "gs.flowerArt.makeFlowerArt",
    "gs.flowerRack.recvSellMoney",
    "gs.fmlLand.harvest",
    "gs.freeWater.recv",
    "gs.pearlPlace.recv",
    "gs.shopCultivate.buy",
    "gs.cultivate.upgrade",
    "gs.cultivate.cultivate",
    "gs.cultivate.recv",
    "gs.waterwheel.recv",
    "gs.taskAch.recv",
    "gs.usr.lazySync",
    "gs.orderTeam.takeOrder",
    "gs.orderTeam.takeStoredOrder",
    "gs.orderTeam.refreshOrder",
    "gs.orderTeam.storeOrder",
    "gs.orderTeam.submitOrder",
    "gs.actCyclicStory.enter",
  ]) {
    assert.equal(classifyExperienceInterface(iface).kind, "none");
  }

  assert.equal(classifyExperienceInterface("gs.pearl.draw").kind, "unknown");
  assert.equal(classifyExperienceInterface("gs.future.newReward").kind, "unknown");
});

test("loadExperienceSettlementConfig decodes the current experience contract", () => {
  const config = loadExperienceSettlementConfig(CONFIG_PATH);

  assert.match(CONFIG_PATH, /g-data\.[0-9a-f]+\.text$/i);
  assert.equal(config.compatible, true);
  assert.equal(config.flowers.size > 500, true);
  assert.equal(config.flowers.has(23_603), true);
  // 基线口径（2027-01-01）：当前活动发布 550.0.14 的 dataVersion=690eb；默认路径与活动包
  // resources-config 都解析到 g-data.690eb.text，其中 c_flowerArt 的 1,879 行数字 id 全部唯一。
  // 旧值 1,724 是 7eb77/f950a 时的行数；官方配置新增花艺后基线随包漂移，并非经验契约变化。
  assert.equal(config.flowerArts.size, 1_879);
  assert.equal(config.monthCardExpAdd, 0.25);
  assert.equal(config.flowerLevelCfg.get(1).harvestExp, 20);
  assert.equal(config.flowerLevelExact.get("2310801").harvestExp, 20);
  assert.equal(config.flowerArts.get(302920).experiencePrice, 361);
  assert.equal(config.mainTasks.get(310001).experienceReward, 200);
  assert.equal(config.mainTasks.get(400001).experienceReward, 400);
  assert.equal(
    [...config.cyclicNotes.values()].some((row) => row.experienceReward > 0),
    false,
  );
  assert.equal(config.cyclicStories.get(1).cost, 80);
  assert.equal(config.cyclicStory.expOrderMax, 400);
  assert.equal(config.cyclicStory.expValue, 1.25);
  assert.equal(config.teamOrder.rewardBaseExperience, 8_000);
  assert.deepEqual(config.fashionSuits.get(10040), {
    id: 10040,
    unitIds: [
      11050040,
      12150040,
      12250040,
      13050040,
      14050040,
      15050040,
    ],
    triggerAttributeId: 114,
    triggerLimit: 1,
    experienceAdd: 0.5,
  });
});

test("estimateExperienceAction predicts one land harvest from exact flower level config", () => {
  const config = loadExperienceSettlementConfig(CONFIG_PATH);
  const syncValue = {
    ...syncWithAccount({ noble: true }),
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
  };

  assert.deepEqual(
    estimateExperienceAction({
      iface: "gs.usrLand.harvest",
      arg: { landId: 1001 },
      syncValue,
      config,
    }),
    {
      known: true,
      minExp: 20,
      maxExp: 25,
      source: "flower-level-harvest-exp",
      details: {
        landId: 1001,
        flowerId: 23108,
        flowerLevel: 1,
        baseExp: 20,
        flowerSkillExpAdd: 0,
        globalExpAdd: 0.25,
        configSource: "exact",
      },
    },
  );
});

test("estimateExperienceAction includes flower advance experience skill in one land harvest", () => {
  const config = loadExperienceSettlementConfig(CONFIG_PATH);
  const syncValue = {
    ...syncWithAccount(),
    usrLandTot: {
      usrLand: {
        landMap: {
          1002: { flowerId: 23105, state: 3 },
        },
      },
    },
    cultivateTot: {
      cultivateMap: {
        23105: {
          flowerId: 23105,
          lvl: 18,
          advanceSlotMap: {
            1: { slotId: 1, skillId: 2009 },
          },
        },
      },
    },
  };

  assert.deepEqual(
    estimateExperienceAction({
      iface: "gs.usrLand.harvest",
      arg: { landId: 1002 },
      syncValue,
      config,
    }),
    {
      known: true,
      minExp: 22,
      maxExp: 22,
      source: "flower-level-harvest-exp",
      details: {
        landId: 1002,
        flowerId: 23105,
        flowerLevel: 18,
        baseExp: 20,
        flowerSkillExpAdd: 0.09,
        globalExpAdd: 0,
        configSource: "exact",
      },
    },
  );
});

test("VIP timing interfaces are classified as no direct experience", () => {
  for (const iface of ["gs.bag.use", "gs.rchgCard.recv"]) {
    assert.equal(classifyExperienceInterface(iface).kind, "none", iface);
  }
});

