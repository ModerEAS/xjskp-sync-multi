import assert from "node:assert/strict";
import test from "node:test";

import {
  createFlowerLevelConfig,
  getFlowerLevelInfo,
  getFlowerMaturitySeconds,
  loadFlowerLevelConfig,
} from "./flower-level-config.mjs";

test("getFlowerLevelInfo converts exact flower level cd ticks to real seconds", () => {
  const config = createFlowerLevelConfig({
    flowerLvlRows: [
      { id: 2300102, cd: 104 },
      { id: 23001, cd: 800 },
    ],
    flowerLvlCfgRows: [
      { id: 1, cd: 100 },
      { id: 2, cd: 200 },
    ],
  });

  const info = getFlowerLevelInfo(23001, 2, config);

  assert.equal(info.seconds, 104);
  assert.equal(info.rawCd, 104);
  assert.equal(info.timeStep, 1);
  assert.equal(info.source, "exact");
});

test("getFlowerLevelInfo applies frontend formula then converts cd ticks to real seconds", () => {
  const config = createFlowerLevelConfig({
    flowerLvlRows: [
      { id: 23001, cd: 840 },
    ],
    flowerLvlCfgRows: [
      { id: 1, cd: 84 },
      { id: 2, cd: 85 },
    ],
  });

  const info = getFlowerLevelInfo(23001, 2, config);

  assert.equal(info.seconds, 850);
  assert.equal(info.rawCd, 850);
  assert.equal(info.timeStep, 1);
  assert.equal(info.source, "formula");
  assert.equal(getFlowerMaturitySeconds(23001, 2, config), 850);
});

test("getFlowerLevelInfo subtracts flower advance harvest interval skill seconds", () => {
  const config = createFlowerLevelConfig({
    flowerLvlRows: [
      { id: 2300111, cd: 104 },
      { id: 2300712, cd: 324 },
    ],
    flowerAdvanceSkillRows: [
      { id: 5001, skillType: 5, valueType: 1, value1: 63, value2: 64, value3: 65 },
    ],
  });

  const whiteLily = getFlowerLevelInfo(23001, 11, config, {
    advanceSlotMap: {
      1: { slotId: 1, skillId: 5001 },
    },
  });
  const violet = getFlowerLevelInfo(23007, 12, config, {
    advanceSlotMap: {
      2: { slotId: 2, skillId: 5001 },
    },
  });

  assert.equal(whiteLily.seconds, 41);
  assert.equal(whiteLily.rawCd, 104);
  assert.equal(whiteLily.advanceHarvestIntervalReductionSeconds, 63);
  assert.deepEqual(whiteLily.advanceEffects, { 5: 63 });
  assert.equal(whiteLily.advanceSlots[0].slotId, 1);
  assert.equal(whiteLily.advanceSlots[0].skillType, 5);

  assert.equal(violet.seconds, 260);
  assert.equal(violet.rawCd, 324);
  assert.equal(violet.advanceHarvestIntervalReductionSeconds, 64);
});

test("loadFlowerLevelConfig decodes encrypted runtime cd values like the game client", () => {
  const config = loadFlowerLevelConfig();

  const whiteLily11 = getFlowerLevelInfo(23001, 11, config);
  const whiteLily12 = getFlowerLevelInfo(23001, 12, config);
  const violet12 = getFlowerLevelInfo(23007, 12, config);

  assert.equal(whiteLily11.seconds, 41);
  assert.equal(whiteLily11.rawCd, 41);
  assert.equal(whiteLily11.source, "exact");
  assert.equal(whiteLily12.seconds, 37);
  assert.equal(violet12.seconds, 260);
});

test("getFlowerLevelInfo returns null seconds when config is missing", () => {
  const config = createFlowerLevelConfig();

  const info = getFlowerLevelInfo(23001, 2, config);

  assert.equal(info.seconds, null);
  assert.equal(info.source, "missing");
});
