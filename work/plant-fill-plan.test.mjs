import test from "node:test";
import assert from "node:assert/strict";

import { planImmediatePlantFill } from "./inspect-garden-dryrun.mjs";

function makeFillSync({ lands, flowers, water = 999 }) {
  const landMap = Object.fromEntries(lands.map((landId) => [landId, {}]));
  const cultivateMap = {};
  const bag = { 7: water };
  for (const [flowerId, inventory] of Object.entries(flowers)) {
    cultivateMap[flowerId] = {
      flowerId: Number(flowerId),
      lvl: 5,
      cTime: "2026-06-16T00:00:00.000Z",
    };
    bag[flowerId] = inventory;
  }
  return {
    $usrTot: {
      data: {
        lvl: 40,
        lvlExp: 1,
        nextExp: 2,
        bag,
      },
    },
    cultivateTot: { cultivateMap },
    rchgTot: { cardMap: {} },
    usrLandTot: { usrLand: { landMap } },
  };
}

test("planImmediatePlantFill fills every empty land starting with the lowest seed inventory", () => {
  const sync = makeFillSync({
    lands: [1001, 1002, 1003, 1004, 1005, 1006],
    flowers: { 23001: 2, 23002: 5, 23003: 9 },
    water: 6,
  });

  const plan = planImmediatePlantFill(sync);

  assert.equal(plan.emptyLandCount, 6);
  assert.deepEqual(plan.assignments, [
    { landId: 1001, flowerId: 23001, seedInventory: 2 },
    { landId: 1002, flowerId: 23001, seedInventory: 2 },
    { landId: 1003, flowerId: 23002, seedInventory: 5 },
    { landId: 1004, flowerId: 23002, seedInventory: 5 },
    { landId: 1005, flowerId: 23002, seedInventory: 5 },
    { landId: 1006, flowerId: 23002, seedInventory: 5 },
  ]);
  assert.deepEqual(plan.groups, [
    { flowerId: 23001, seedInventory: 2, landIds: [1001, 1002] },
    { flowerId: 23002, seedInventory: 5, landIds: [1003, 1004, 1005, 1006] },
  ]);
  assert.equal(plan.unplantedLandCount, 0);
  assert.equal(plan.inventoryShortfallCount, 0);
});

test("planImmediatePlantFill never plants more lands than water drops allow", () => {
  const sync = makeFillSync({
    lands: [1001, 1002, 1003, 1004, 1005, 1006],
    flowers: { 23001: 2, 23002: 5 },
    water: 3,
  });

  const plan = planImmediatePlantFill(sync, { waterDropCount: 3 });

  assert.equal(plan.limit, 3);
  assert.deepEqual(plan.assignments, [
    { landId: 1001, flowerId: 23001, seedInventory: 2 },
    { landId: 1002, flowerId: 23001, seedInventory: 2 },
    { landId: 1003, flowerId: 23002, seedInventory: 5 },
  ]);
  assert.equal(plan.unplantedLandCount, 3);
});

test("planImmediatePlantFill reports the shortfall when seed inventory cannot cover empty land", () => {
  const sync = makeFillSync({
    lands: [1001, 1002, 1003, 1004],
    flowers: { 23001: 1 },
    water: 100,
  });

  const plan = planImmediatePlantFill(sync);

  assert.equal(plan.assignments.length, 1);
  assert.equal(plan.unplantedLandCount, 3);
  assert.equal(plan.inventoryShortfallCount, 3);
});

test("planImmediatePlantFill plants nothing without seed inventory", () => {
  const sync = makeFillSync({
    lands: [1001, 1002],
    flowers: { 23001: 0 },
    water: 100,
  });

  const plan = planImmediatePlantFill(sync);

  assert.deepEqual(plan.assignments, []);
  assert.deepEqual(plan.groups, []);
  assert.equal(plan.emptyLandCount, 2);
  assert.equal(plan.unplantedLandCount, 2);
});

test("planImmediatePlantFill plants one land at a time when maxPlantCount is 1", () => {
  const sync = makeFillSync({
    lands: [1001, 1002, 1003],
    flowers: { 23001: 5, 23002: 8 },
    water: 100,
  });

  const plan = planImmediatePlantFill(sync, { maxPlantCount: 1 });

  assert.deepEqual(plan.assignments, [{ landId: 1001, flowerId: 23001, seedInventory: 5 }]);
  assert.equal(plan.unplantedLandCount, 2);
});
