// 日常循环实测记账：纯口径与聚合单测（TDD 先写，先红后绿）。
// 覆盖：资源快照、经验跨级换算、收获记录、按花种/等级累计、轮净变化、卡获得检测、观察天数、裁剪。

import assert from "node:assert/strict";
import test from "node:test";

import {
  LOOP_MEASUREMENTS_LIMITS,
  applyHarvestRecord,
  appendLoopRound,
  buildHarvestRecord,
  buildLoopMeasurementsStatusView,
  buildRoundRecord,
  captureResourceSnapshot,
  computeExperienceDelta,
  createEmptyLoopMeasurements,
  localDayKey,
  normalizeLoopMeasurements,
  observeLoopSnapshot,
  pruneLoopMeasurements,
  recordHarvestMeasurement,
} from "./loop-measurements.mjs";

const T0 = Date.parse("2026-12-17T10:00:00.000Z"); // 上海时间 2026-12-17 18:00
const T1 = Date.parse("2026-12-17T17:00:00.000Z"); // 上海时间 2026-12-18 01:00

const LEVEL_ROWS = new Map([
  [1, { exp: 40 }],
  [2, { exp: 120 }],
  [3, { exp: 320 }],
  [4, { exp: 650 }],
]);

const FLOWER_CONFIG = {
  flowerById: new Map([
    ["23003", { id: 23003, eliteId: 22003 }],
    ["23004", { id: 23004, eliteId: 22004 }],
    ["23005", { id: 23005, eliteId: 22005 }],
    ["23006", { id: 23006, eliteId: 22006 }],
  ]),
};

function makeSync({ bag = {}, user = {}, vases = { 3001: { vaseId: 3001, uid: 1 }, 3002: { vaseId: 3002 } } } = {}) {
  return {
    $usrTot: {
      data: {
        lvl: 2,
        lvlExp: 50,
        nextExp: 120,
        dmd: 477,
        gld: 1000,
        bag: {
          7: 99,
          1: 5,
          11: 7,
          1002: 24,
          1006: 1000,
          1038: 2,
          1001: 339,
          53: 20,
          1003: 54,
          1401: 5,
          1409: 3,
          22001: 3,
          22003: 7,
          23001: 106,
          23003: 62,
          24001: 4,
          300103: 3,
          ...bag,
        },
        ...user,
      },
    },
    vaseTot: { vaseMap: vases },
  };
}

function snapshot(overrides = {}) {
  const sync = makeSync(overrides);
  return captureResourceSnapshot(sync, { nowMs: T0 });
}

function snapWith({ bag = {}, user = {}, vases } = {}) {
  return captureResourceSnapshot(makeSync({ bag, user, ...(vases ? { vases } : {}) }), { nowMs: T0 });
}

test("资源快照提取关键库存：元宝/金币/水滴/花坊币/珍珠、14xx、22xxx、1038/1001/53、花材、vaseMap", () => {
  const snap = snapshot();
  assert.equal(snap.bagObserved, true);
  assert.equal(snap.yuanbao, 477);
  assert.equal(snap.gold, 1000);
  assert.equal(snap.waterDrop, 99);
  assert.equal(snap.flowerShopCoin, 24);
  assert.equal(snap.pearl, 1000);
  assert.deepEqual(snap.cards, { 1001: 339, 1038: 2, 53: 20 });
  assert.deepEqual(snap.materials, { 1401: 5, 1409: 3 });
  assert.deepEqual(snap.essences, { 22001: 3, 22003: 7 });
  assert.deepEqual(snap.flowers, { 23001: 106, 23003: 62, 24001: 4 });
  assert.deepEqual(snap.vases, { 3001: 1, 3002: 1 });
  assert.equal(snap.level, 2);
  assert.equal(snap.lvlExp, 50);
  assert.equal(snap.nextExp, 120);
});

test("资源快照：元宝/金币缺 data 字段时回退 bag[1]/bag[11]；无 bag 时标 bagObserved=false", () => {
  const sync = { $usrTot: { data: { lvl: 1, lvlExp: 0, bag: { 1: 8, 11: 20 } } } };
  const snap = captureResourceSnapshot(sync);
  assert.equal(snap.yuanbao, 8);
  assert.equal(snap.gold, 20);
  assert.equal(snap.bagObserved, true);
  const noBag = captureResourceSnapshot({ $usrTot: { data: { lvl: 1, lvlExp: 0 } } });
  assert.equal(noBag.bagObserved, false);
});

test("经验换算：同级差值精确；跨 1 级与跨多级按 c_lvl 阈值前缀和；缺阈值/降级降级为原始值", () => {
  const same = computeExperienceDelta({ level: 2, lvlExp: 50 }, { level: 2, lvlExp: 70 }, LEVEL_ROWS);
  assert.equal(same.delta, 20);
  assert.equal(same.exact, true);
  assert.equal(same.method, "same-level-lvlExp-diff");

  const oneLevel = computeExperienceDelta({ level: 1, lvlExp: 30 }, { level: 2, lvlExp: 10 }, LEVEL_ROWS);
  assert.equal(oneLevel.delta, 20);
  assert.equal(oneLevel.exact, true);
  assert.equal(oneLevel.method, "c_lvl-threshold-sum");
  assert.equal(oneLevel.levelUps, 1);
  assert.deepEqual(oneLevel.before, { level: 1, lvlExp: 30 });
  assert.deepEqual(oneLevel.after, { level: 2, lvlExp: 10 });

  const multiLevel = computeExperienceDelta({ level: 1, lvlExp: 35 }, { level: 3, lvlExp: 5 }, LEVEL_ROWS);
  assert.equal(multiLevel.delta, 130);
  assert.equal(multiLevel.exact, true);
  assert.equal(multiLevel.levelUps, 2);

  const missing = computeExperienceDelta(
    { level: 1, lvlExp: 30 },
    { level: 3, lvlExp: 5 },
    new Map([[1, { exp: 40 }]]),
  );
  assert.equal(missing.delta, null);
  assert.equal(missing.exact, false);
  assert.equal(missing.method, "raw-only");
  assert.deepEqual(missing.before, { level: 1, lvlExp: 30 });
  assert.deepEqual(missing.after, { level: 3, lvlExp: 5 });

  const decreased = computeExperienceDelta({ level: 3, lvlExp: 10 }, { level: 2, lvlExp: 20 }, LEVEL_ROWS);
  assert.equal(decreased.delta, null);
  assert.equal(decreased.exact, false);
  assert.equal(decreased.method, "level-decreased");
});

test("收获记录：目标花、对应花精华、金币、经验、花材/材料/卡增量", () => {
  const before = snapWith({
    bag: { 23003: 100, 22003: 5, 1401: 5, 1038: 0, 22001: 3, 23004: 20 },
    user: { gld: 1000, lvl: 2, lvlExp: 50, nextExp: 120 },
  });
  const after = snapWith({
    bag: { 23003: 112, 22003: 7, 1401: 6, 1038: 1, 22001: 3, 23004: 20 },
    user: { gld: 1050, lvl: 2, lvlExp: 70, nextExp: 120 },
  });
  const record = buildHarvestRecord({
    source: "land",
    iface: "gs.usrLand.harvest",
    cycle: 7,
    targets: [{ landId: 1001, flowerId: 23003, level: 5 }],
    before,
    after,
    nowMs: T0,
    flowerConfig: FLOWER_CONFIG,
    levelRows: LEVEL_ROWS,
  });
  assert.equal(record.observed, true);
  assert.equal(record.source, "land");
  assert.equal(record.cycle, 7);
  assert.equal(record.dayKey, "2026-12-17");
  assert.deepEqual(record.targets, [{ landId: 1001, flowerId: 23003, level: 5 }]);
  assert.equal(record.targetFlowers.length, 1);
  assert.deepEqual(
    {
      flowerId: record.targetFlowers[0].flowerId,
      level: record.targetFlowers[0].level,
      landCount: record.targetFlowers[0].landCount,
      before: record.targetFlowers[0].before,
      after: record.targetFlowers[0].after,
      delta: record.targetFlowers[0].delta,
    },
    { flowerId: 23003, level: 5, landCount: 1, before: 100, after: 112, delta: 12 },
  );
  assert.equal(record.targetFlowers[0].essence.essenceId, 22003);
  assert.equal(record.targetFlowers[0].essence.before, 5);
  assert.equal(record.targetFlowers[0].essence.after, 7);
  assert.equal(record.targetFlowers[0].essence.delta, 2);
  assert.equal(record.targetFlowers[0].essence.ambiguous, false);
  assert.deepEqual(record.gold, { before: 1000, after: 1050, delta: 50 });
  assert.deepEqual(record.experience.before, { level: 2, lvlExp: 50, nextExp: 120 });
  assert.deepEqual(record.experience.after, { level: 2, lvlExp: 70, nextExp: 120 });
  assert.equal(record.experience.delta, 20);
  assert.equal(record.experience.exact, true);
  assert.deepEqual(record.flowerBagDelta, { 23003: 12 });
  assert.deepEqual(record.essenceBagDelta, { 22003: 2 });
  assert.deepEqual(record.materialBagDelta, { 1401: 1 });
  assert.deepEqual(record.cardBagDelta, { 1038: 1 });
  assert.equal(record.singleTargetGroup, true);
  assert.equal(record.targetFlowers[0].goldDelta, 50);
  assert.equal(record.targetFlowers[0].experienceDelta, 20);
});

test("批量收获：多目标时金币/经验只记在动作级，不伪归因；目标花按花种分别归因", () => {
  const before = snapWith({
    bag: { 23003: 10, 23004: 20, 22003: 1, 22004: 2 },
    user: { gld: 100, lvl: 2, lvlExp: 50 },
  });
  const after = snapWith({
    bag: { 23003: 12, 23004: 25, 22003: 2, 22004: 3 },
    user: { gld: 140, lvl: 2, lvlExp: 60 },
  });
  const record = buildHarvestRecord({
    source: "fmlLand",
    iface: "gs.fmlLand.harvest",
    landIds: [201, 202],
    targets: [
      { landId: 201, flowerId: 23003, level: 5 },
      { landId: 202, flowerId: 23004, level: 6 },
    ],
    before,
    after,
    nowMs: T0,
    flowerConfig: FLOWER_CONFIG,
    levelRows: LEVEL_ROWS,
  });
  assert.equal(record.singleTargetGroup, false);
  assert.equal(record.gold.delta, 40);
  assert.equal(record.experience.delta, 10);
  const byFlower = Object.fromEntries(record.targetFlowers.map((item) => [item.flowerId, item]));
  assert.equal(byFlower[23003].delta, 2);
  assert.equal(byFlower[23004].delta, 5);
  assert.equal(byFlower[23003].goldDelta, null);
  assert.equal(byFlower[23004].experienceDelta, null);
  assert.equal(byFlower[23003].essence.delta, 1);
  assert.equal(byFlower[23004].essence.delta, 1);
});

test("多个目标花映射到同一精华时不硬拆：target essence 标 ambiguous，精华总量仍按 bag 增量记", () => {
  const flowerConfig = {
    flowerById: new Map([
      ["23003", { id: 23003, eliteId: 22003 }],
      ["23005", { id: 23005, eliteId: 22003 }],
    ]),
  };
  const before = snapWith({ bag: { 23003: 10, 23005: 10, 22003: 1 } });
  const after = snapWith({ bag: { 23003: 11, 23005: 12, 22003: 3 } });
  const record = buildHarvestRecord({
    source: "fmlLand",
    targets: [
      { landId: 201, flowerId: 23003, level: 5 },
      { landId: 202, flowerId: 23005, level: 5 },
    ],
    before,
    after,
    nowMs: T0,
    flowerConfig,
    levelRows: LEVEL_ROWS,
  });
  for (const group of record.targetFlowers) {
    assert.equal(group.essence.delta, null);
    assert.equal(group.essence.ambiguous, true);
  }
  assert.deepEqual(record.essenceBagDelta, { 22003: 2 });
  const stats = createEmptyLoopMeasurements({ nowMs: T0 });
  applyHarvestRecord(stats, record, { limits: LOOP_MEASUREMENTS_LIMITS });
  assert.equal(stats.totals.essenceDrops["22003"].amount, 2);
  assert.equal(stats.totals.essenceDrops["22003"].dropCount, 1);
  assert.equal(stats.byFlower["23003:5"].essenceDropAmount, 0);
});

test("未观测到回包同步数据时：仍计收获动作但不伪造增量", () => {
  const record = buildHarvestRecord({
    source: "land",
    targets: [{ landId: 1001, flowerId: 23003, level: 5 }],
    observed: false,
    nowMs: T0,
    flowerConfig: FLOWER_CONFIG,
    levelRows: LEVEL_ROWS,
  });
  assert.equal(record.observed, false);
  assert.equal(record.gold.delta, null);
  assert.equal(record.experience.delta, null);
  assert.equal(record.experience.exact, false);
  assert.equal(record.experience.method, "unobserved");
  assert.equal(record.targetFlowers[0].delta, null);
  assert.deepEqual(record.flowerBagDelta, {});
  const stats = createEmptyLoopMeasurements({ nowMs: T0 });
  applyHarvestRecord(stats, record, { limits: LOOP_MEASUREMENTS_LIMITS });
  assert.equal(stats.totals.harvestActions, 1);
  assert.equal(stats.totals.harvestLandCount, 1);
  assert.equal(stats.totals.goldDelta, 0);
  assert.equal(stats.totals.experienceDelta, 0);
  assert.equal(stats.totals.experienceUnknownCount, 1);
  assert.equal(stats.byFlower["23003:5"].harvestCount, 1);
  assert.equal(stats.byFlower["23003:5"].flowerDelta, 0);
});

test("按花种/等级累计次数、增量与均值；各花精华掉落只累计正增量", () => {
  const stats = createEmptyLoopMeasurements({ nowMs: T0 });
  recordHarvestMeasurement(stats, {
    source: "land",
    iface: "gs.usrLand.harvest",
    cycle: 1,
    targets: [{ landId: 1001, flowerId: 23003, level: 5 }],
    beforeSync: makeSync({ bag: { 23003: 100, 22003: 5, 1401: 5, 1001: 10 }, user: { gld: 1000, lvl: 2, lvlExp: 50 } }),
    afterSync: makeSync({ bag: { 23003: 112, 22003: 7, 1401: 6, 1001: 10 }, user: { gld: 1050, lvl: 2, lvlExp: 70 } }),
    nowMs: T0,
    flowerConfig: FLOWER_CONFIG,
    levelRows: LEVEL_ROWS,
    limits: LOOP_MEASUREMENTS_LIMITS,
  });
  const before2 = snapWith({ bag: { 23003: 112, 22003: 7, 1401: 6, 1001: 10 }, user: { gld: 1050, lvl: 2, lvlExp: 70 } });
  const after2 = snapWith({ bag: { 23003: 120, 22003: 7, 1401: 7, 1001: 10 }, user: { gld: 1090, lvl: 2, lvlExp: 80 } });
  applyHarvestRecord(
    stats,
    buildHarvestRecord({
      source: "land",
      iface: "gs.usrLand.harvest",
      cycle: 1,
      targets: [{ landId: 1002, flowerId: 23003, level: 5 }],
      before: before2,
      after: after2,
      nowMs: T0 + 1000,
      flowerConfig: FLOWER_CONFIG,
      levelRows: LEVEL_ROWS,
    }),
    { limits: LOOP_MEASUREMENTS_LIMITS },
  );
  assert.equal(stats.totals.harvestActions, 2);
  assert.equal(stats.totals.harvestLandCount, 2);
  assert.equal(stats.totals.goldDelta, 90);
  assert.equal(stats.totals.experienceDelta, 30);
  assert.equal(stats.totals.experienceExactCount, 2);
  assert.equal(stats.totals.experienceUnknownCount, 0);
  assert.deepEqual(
    { dropCount: stats.totals.essenceDrops["22003"].dropCount, amount: stats.totals.essenceDrops["22003"].amount },
    { dropCount: 1, amount: 2 },
  );
  const flower = stats.byFlower["23003:5"];
  assert.equal(flower.harvestCount, 2);
  assert.equal(flower.actionCount, 2);
  assert.equal(flower.flowerDelta, 20);
  assert.equal(flower.essenceDropAmount, 2);
  assert.equal(flower.essenceDropCount, 1);
  assert.equal(flower.goldDelta, 90);
  assert.equal(flower.expDelta, 30);
  const view = buildLoopMeasurementsStatusView(stats, { limits: LOOP_MEASUREMENTS_LIMITS });
  const row = view.byFlower.find((item) => item.flowerId === 23003 && item.level === 5);
  assert.equal(row.flowerDeltaPerHarvest, 10);
  assert.equal(row.essenceDropPerHarvest, 1);
  assert.equal(row.goldDeltaPerHarvest, 45);
  assert.equal(row.expDeltaPerHarvest, 15);
  assert.equal(stats.recentHarvests.length, 2);
});

test("经验跨级：单次收获跨级时累计经验按阈值前缀和，原始前后值保留", () => {
  const stats = createEmptyLoopMeasurements({ nowMs: T0 });
  const before = snapWith({ bag: { 23003: 10 }, user: { lvl: 1, lvlExp: 30, nextExp: 40 } });
  const after = snapWith({ bag: { 23003: 11 }, user: { lvl: 2, lvlExp: 10, nextExp: 120 } });
  applyHarvestRecord(
    stats,
    buildHarvestRecord({
      source: "land",
      targets: [{ landId: 1001, flowerId: 23003, level: 5 }],
      before,
      after,
      nowMs: T0,
      flowerConfig: FLOWER_CONFIG,
      levelRows: LEVEL_ROWS,
    }),
    { limits: LOOP_MEASUREMENTS_LIMITS },
  );
  assert.equal(stats.totals.experienceDelta, 20);
  assert.equal(stats.totals.experienceExactCount, 1);
  assert.equal(stats.recentHarvests[0].experience.delta, 20);
  assert.equal(stats.recentHarvests[0].experience.method, "c_lvl-threshold-sum");
  assert.deepEqual(stats.recentHarvests[0].experience.before, { level: 1, lvlExp: 30, nextExp: 40 });
  assert.deepEqual(stats.recentHarvests[0].experience.after, { level: 2, lvlExp: 10, nextExp: 120 });
});

test("卡获得检测：首次只建基线；1038/1001 增加记获得；减少只更新基线；重复观测不重复计", () => {
  const stats = createEmptyLoopMeasurements({ nowMs: T0 });
  const snap = (cards) => snapWith({ bag: { 1038: cards[0], 1001: cards[1], 53: 20 } });
  const first = observeLoopSnapshot(stats, snap([2, 10]), { nowMs: T0, cycle: 1, source: "startup", limits: LOOP_MEASUREMENTS_LIMITS });
  assert.equal(first.cardGains.length, 0);
  assert.equal(stats.totals.cardGains["1038"], undefined);

  const second = observeLoopSnapshot(stats, snap([3, 12]), { nowMs: T0 + 1000, cycle: 1, source: "harvest", limits: LOOP_MEASUREMENTS_LIMITS });
  assert.deepEqual(second.cardGains.map((item) => [item.itemId, item.delta]), [[1001, 2], [1038, 1]]);
  assert.equal(stats.totals.cardGains["1038"].gains, 1);
  assert.equal(stats.totals.cardGains["1038"].amount, 1);
  assert.equal(stats.totals.cardGains["1001"].gains, 1);
  assert.equal(stats.totals.cardGains["1001"].amount, 2);

  const duplicate = observeLoopSnapshot(stats, snap([3, 12]), { nowMs: T0 + 2000, cycle: 1, source: "cycle-step", limits: LOOP_MEASUREMENTS_LIMITS });
  assert.equal(duplicate.cardGains.length, 0);
  assert.equal(stats.totals.cardGains["1038"].gains, 1);
  assert.equal(stats.totals.cardGains["1001"].amount, 2);

  const decreased = observeLoopSnapshot(stats, snap([3, 9]), { nowMs: T0 + 3000, cycle: 1, source: "cycle-step", limits: LOOP_MEASUREMENTS_LIMITS });
  assert.equal(decreased.cardGains.length, 0);
  assert.equal(stats.totals.cardGains["1001"].gains, 1);
  const reIncreased = observeLoopSnapshot(stats, snap([3, 11]), { nowMs: T0 + 4000, cycle: 1, source: "cycle-step", limits: LOOP_MEASUREMENTS_LIMITS });
  assert.deepEqual(reIncreased.cardGains.map((item) => [item.itemId, item.delta]), [[1001, 2]]);
  assert.equal(stats.totals.cardGains["1001"].gains, 2);
  assert.equal(stats.totals.cardGains["1001"].amount, 4);
  assert.equal(stats.recentCardGains.length, 3);
  assert.equal(stats.recentDays["2026-12-17"].cardGains["1038"], 1);
  assert.equal(stats.recentDays["2026-12-17"].cardGains["1001"], 4);
});

test("卡获得检测：bag 不可用（bagObserved=false）时不更新基线，避免把 0 当减少/增加", () => {
  const stats = createEmptyLoopMeasurements({ nowMs: T0 });
  observeLoopSnapshot(stats, snapWith({ bag: { 1038: 5, 1001: 7 } }), { nowMs: T0, limits: LOOP_MEASUREMENTS_LIMITS });
  const noBag = captureResourceSnapshot({ $usrTot: { data: { lvl: 2, lvlExp: 50 } } }, { nowMs: T0 + 100 });
  assert.equal(noBag.bagObserved, false);
  observeLoopSnapshot(stats, noBag, { nowMs: T0 + 100, limits: LOOP_MEASUREMENTS_LIMITS });
  assert.equal(stats.lastObservedCards["1038"], 5);
  assert.equal(stats.lastObservedCards["1001"], 7);
  assert.equal(stats.totals.cardGains["1038"], undefined);
});

test("观察天数：按上海自然日去重；跨日累计保留", () => {
  const stats = createEmptyLoopMeasurements({ nowMs: T0 });
  observeLoopSnapshot(stats, snapWith({ bag: { 23003: 10 } }), { nowMs: T0, limits: LOOP_MEASUREMENTS_LIMITS });
  observeLoopSnapshot(stats, snapWith({ bag: { 23003: 10 } }), { nowMs: T0 + 3600_000, limits: LOOP_MEASUREMENTS_LIMITS });
  assert.equal(stats.observedDayKeys.length, 1);
  assert.equal(stats.totals.observationDays, 1);
  observeLoopSnapshot(stats, snapWith({ bag: { 23003: 11 } }), { nowMs: T1, limits: LOOP_MEASUREMENTS_LIMITS });
  assert.equal(stats.observedDayKeys.length, 2);
  assert.equal(stats.totals.observationDays, 2);
  assert.deepEqual(stats.observedDayKeys, ["2026-12-17", "2026-12-18"]);
  assert.equal(localDayKey(T0), "2026-12-17");
  assert.equal(localDayKey(T1), "2026-12-18");
});

test("轮净变化：本轮净变化 = 轮末 − 轮初；无法归因的变化只算本轮净变化，不混入收获累计", () => {
  const start = captureResourceSnapshot(
    makeSync({
      bag: { 7: 50, 1038: 0, 1001: 10, 53: 20, 1401: 5, 22003: 5, 23003: 100 },
      user: { gld: 1000, dmd: 100, lvl: 2, lvlExp: 50 },
      vases: { 3001: { vaseId: 3001 } },
    }),
    { nowMs: T0 },
  );
  const end = captureResourceSnapshot(
    makeSync({
      bag: { 7: 49, 1038: 1, 1001: 10, 53: 20, 1401: 6, 22003: 7, 23003: 112 },
      user: { gld: 1045, dmd: 100, lvl: 2, lvlExp: 70 },
      vases: { 3001: { vaseId: 3001 }, 3002: { vaseId: 3002 } },
    }),
    { nowMs: T0 + 60_000 },
  );
  const round = buildRoundRecord({
    start,
    end,
    cycle: 3,
    startedAtMs: T0,
    endedAtMs: T0 + 60_000,
    levelRows: LEVEL_ROWS,
  });
  assert.equal(round.cycle, 3);
  assert.equal(round.dayKey, "2026-12-17");
  assert.equal(round.net.yuanbao, 0);
  assert.equal(round.net.gold, 45);
  assert.equal(round.net.waterDrop, -1);
  assert.equal(round.net.cards["1038"], 1);
  assert.equal(round.net.cards["1001"], 0);
  assert.equal(round.net.cards["53"], 0);
  assert.deepEqual(round.net.materials, { 1401: 1 });
  assert.deepEqual(round.net.essences, { 22003: 2 });
  assert.deepEqual(round.net.flowers, { 23003: 12 });
  assert.deepEqual(round.net.vases, { 3002: 1 });
  assert.equal(round.net.experience.delta, 20);
  assert.equal(round.net.experience.exact, true);
  assert.match(round.note, /本轮净变化/);
  assert.match(round.note, /不归因/);

  const stats = createEmptyLoopMeasurements({ nowMs: T0 });
  appendLoopRound(stats, round, { limits: LOOP_MEASUREMENTS_LIMITS });
  assert.equal(stats.totals.roundsObserved, 1);
  assert.equal(stats.recentRounds.length, 1);
  assert.equal(stats.totals.harvestActions, 0);
  assert.equal(stats.totals.goldDelta, 0);
  assert.equal(stats.recentDays["2026-12-17"].rounds, 1);
  const view = buildLoopMeasurementsStatusView(stats, { limits: LOOP_MEASUREMENTS_LIMITS });
  assert.equal(view.lastRound.cycle, 3);
  assert.equal(view.lastRound.net.gold, 45);
  assert.equal(view.recentRounds.length, 1);
});

test("轮净变化跨级：轮初到轮末升级时按 c_lvl 阈值换算总经验", () => {
  const start = snapWith({ bag: { 23003: 10 }, user: { lvl: 1, lvlExp: 30 } });
  const end = snapWith({ bag: { 23003: 11 }, user: { lvl: 2, lvlExp: 10 } });
  const round = buildRoundRecord({ start, end, cycle: 1, startedAtMs: T0, endedAtMs: T0 + 1000, levelRows: LEVEL_ROWS });
  assert.equal(round.net.experience.delta, 20);
  assert.equal(round.net.experience.exact, true);
  assert.equal(round.net.experience.method, "c_lvl-threshold-sum");
  assert.equal(round.net.level.before, 1);
  assert.equal(round.net.level.after, 2);
  assert.deepEqual(round.net.lvlExp, { before: 30, after: 10 });
});

test("文件大小控制：只留最近 N 天/N 轮/N 次收获详情，全量累计与按花种等级聚合保留", () => {
  const limits = { recentDays: 2, recentRounds: 2, recentHarvests: 2, recentCardGains: 2 };
  const stats = createEmptyLoopMeasurements({ nowMs: T0 });
  const day = (offset) => T0 + offset * 24 * 3600_000;
  for (let i = 0; i < 4; i += 1) {
    const atMs = day(i);
    const before = captureResourceSnapshot(makeSync({ bag: { 23003: 10 + i }, user: { gld: 100 + i * 10, lvl: 2, lvlExp: 50 } }), { nowMs: atMs });
    const after = captureResourceSnapshot(makeSync({ bag: { 23003: 11 + i }, user: { gld: 110 + i * 10, lvl: 2, lvlExp: 60 } }), { nowMs: atMs });
    applyHarvestRecord(
      stats,
      buildHarvestRecord({
        source: "land",
        targets: [{ landId: 1001 + i, flowerId: 23003, level: 5 }],
        before,
        after,
        nowMs: atMs,
        flowerConfig: FLOWER_CONFIG,
        levelRows: LEVEL_ROWS,
      }),
      { limits },
    );
    observeLoopSnapshot(stats, after, { nowMs: atMs, limits });
    appendLoopRound(
      stats,
      buildRoundRecord({ start: before, end: after, cycle: i + 1, startedAtMs: atMs, endedAtMs: atMs + 1000, levelRows: LEVEL_ROWS }),
      { limits },
    );
  }
  assert.equal(stats.totals.harvestActions, 4);
  assert.equal(stats.totals.harvestLandCount, 4);
  assert.equal(stats.byFlower["23003:5"].harvestCount, 4);
  assert.equal(stats.byFlower["23003:5"].flowerDelta, 4);
  assert.equal(stats.totals.roundsObserved, 4);
  assert.equal(stats.observedDayKeys.length, 4);
  assert.equal(stats.totals.observationDays, 4);
  assert.equal(stats.recentHarvests.length, 2);
  assert.equal(stats.recentHarvests[0].dayKey, localDayKey(day(2)));
  assert.equal(stats.recentRounds.length, 2);
  assert.equal(stats.recentRounds[0].cycle, 3);
  assert.deepEqual(Object.keys(stats.recentDays).sort(), [localDayKey(day(2)), localDayKey(day(3))].sort());
  pruneLoopMeasurements(stats, limits);
  assert.equal(stats.recentHarvests.length, 2);
});

test("normalizeLoopMeasurements：损坏/旧版输入降级为可用的累计结构，保留已有数值", () => {
  const empty = normalizeLoopMeasurements(null, { nowMs: T0 });
  assert.equal(empty.schemaVersion, 1);
  assert.equal(empty.totals.harvestActions, 0);
  assert.deepEqual(empty.byFlower, {});
  assert.deepEqual(empty.recentHarvests, []);

  const normalized = normalizeLoopMeasurements({
    totals: { harvestActions: 5, goldDelta: 123, essenceDrops: { 22003: { dropCount: 2, amount: 4 } } },
    byFlower: { "23003:5": { flowerId: 23003, level: 5, harvestCount: 3, flowerDelta: 9 } },
    recentHarvests: [{ kind: "harvest", dayKey: "2026-12-17" }],
    lastObservedCards: { 1038: 4 },
    observedDayKeys: ["2026-12-17"],
  }, { nowMs: T0 });
  assert.equal(normalized.totals.harvestActions, 5);
  assert.equal(normalized.totals.goldDelta, 123);
  assert.equal(normalized.totals.essenceDrops["22003"].amount, 4);
  assert.equal(normalized.byFlower["23003:5"].harvestCount, 3);
  assert.equal(normalized.recentHarvests.length, 1);
  assert.equal(normalized.lastObservedCards["1038"], 4);
  assert.deepEqual(normalized.observedDayKeys, ["2026-12-17"]);
  assert.equal(normalized.totals.observationDays, 1);
});