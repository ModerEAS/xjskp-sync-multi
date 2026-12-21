// 六项决策仿真：核心口径与行为测试（node --test；不调用控制台/游戏；不依赖实时状态）。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  loadBenefitSimConfig,
  loadBaselineState,
  computeUpgradeCost,
  computeCultivationNeeds,
  flowerDailyStats,
  vasesOwnedAtLevel,
} from "./benefit-sim-config.mjs";
import {
  simulate,
  optimizePolicy,
  baselinePolicy,
  greedyStartPolicy,
  normalizePolicy,
  sensitivityAnalysis,
  guildAnalysis,
  ablationAnalysis,
} from "./benefit-sim-model.mjs";

const config = loadBenefitSimConfig();

function fixtureBaseline(overrides = {}) {
  const base = {
    sourceUpdatedAt: "2026-12-21 17:40:30",
    updatedAtMs: Date.parse("2026-12-21T17:40:30+08:00"),
    doubleGoldUntilMs: Date.parse("2026-12-21T21:04:52+08:00"),
    accountLevel: 15, exp: 6755, gold: 100326, yuanbao: 1173, water: 851, waterCap: 65, flowerCoin: 469, pearl: 6000,
    flowers: {
      23001: { lvl: 7, count: 258 }, 23002: { lvl: 8, count: 270 }, 23003: { lvl: 8, count: 247 },
      23004: { lvl: 7, count: 225 }, 23005: { lvl: 7, count: 223 }, 23006: { lvl: 7, count: 331 },
    },
    essencesByFlower: { 23001: 50, 23002: 49, 23003: 48, 23004: 37, 23005: 36, 23006: 23 },
    essences: { 22007: 0, 22008: 0, 22009: 0, 22010: 0, 22011: 0, 22012: 0, 22013: 0, 22014: 0 },
    materials: { 1401: 7, 1402: 5, 1403: 5, 1409: 11, 1410: 4, 1411: 2, 1412: 4, 1413: 4, 1422: 2, 1423: 6, 1424: 3, 1425: 3, 1435: 8, 1436: 1 },
    totalPlots: 20, racksOwned: 2,
    artInventory: { 300105: 3 },
    mainTask: { taskId: 420001, curValue: 6, targetValue: 7, desc: "42.累计培育7种花" },
    daily: { residentDone: 201, residentTarget: 200, customerDone: 4 },
    essenceDropPerHarvest: { 23001: 0.742, 23002: 0.65, 23003: 0.9, 23004: 0.65, 23005: 0.45, 23006: 0.514 },
  };
  return { ...base, ...overrides };
}

test("真实配置抽取：升级成本、等级表、货架、材料商店与里程碑（来源：g-data 540.0.6/970f2）", () => {
  assert.equal(config.flowers.get(23001).gld, 18);
  assert.equal(config.flowers.get(23006).gld, 24);
  const c03 = computeUpgradeCost(config, 23003, 8, 10);
  assert.deepEqual([c03.essence, c03.gold], [200, 14720]);
  const c03b = computeUpgradeCost(config, 23003, 8, 11);
  assert.deepEqual([c03b.essence, c03b.gold], [380, 30720]);
  const c04 = computeUpgradeCost(config, 23004, 7, 11);
  assert.deepEqual([c04.essence, c04.gold], [430, 42400]);
  assert.equal(config.playerLevels.find((l) => l.lvl === 15).exp, 36500);

  // 花架：初始 2 架；开 3–4 号架 2,000 金；开 5–6 号架 10,000 金；每组 12 件 × 240s → 48 分钟/组 → 30 组/日
  assert.equal(config.racks.initRacks, 2);
  assert.deepEqual(config.racks.unlockTiers.map((t) => [t.rackIds.join("-"), t.goldCost]), [["3-4", 2000], ["5-6", 10000]]);
  assert.equal(config.racks.groupSize, 12);
  assert.equal(config.racks.groupMinutes, 48);
  assert.equal(config.racks.groupsPerDay, 30);

  // 材料商店：64 行、每轮 8 行、2.5h 自动刷新（9.6 轮/日）、3 次免费刷新、单价 0.8~1.2 均值 1
  assert.equal(config.materialShop.rows.length, 63);
  assert.equal(config.materialShop.freeRefreshesPerDay, 3);
  assert.equal(config.materialShop.autoRoundsPerDay, 9.6);
  assert.ok(config.materialShop.basketCostPerRound > 30000 && config.materialShop.basketCostPerRound < 60000);

  // 订单：居民 6 槽/42s、6 朵/单；里程碑 4 档 15/30/45/60，且按 12-21 修正可领
  assert.equal(config.orders.resident.orderMax, 6);
  assert.equal(config.orders.resident.flowersPerOrder, 6);
  assert.deepEqual(config.orders.milestones.map((m) => m.target), [15, 30, 45, 60]);
  assert.equal(config.orders.milestoneClaimable, true);
  assert.ok(config.orders.milestones.every((m) => m.typeNum > 0 && m.itemNum > 0));
});

test("花产出/耗水口径：10 级 crop+1、11 级 freq+1（水滴效率 +33%）", () => {
  const l8 = flowerDailyStats(config, 23003, 8);
  const l10 = flowerDailyStats(config, 23003, 10);
  const l11 = flowerDailyStats(config, 23003, 11);
  assert.ok(Math.abs(l8.flowersPerDay - (86400 / 138) * 2) < 0.01);
  assert.ok(l10.flowersPerDay > l8.flowersPerDay);
  assert.ok(Math.abs(l11.waterPerDay - 86400 / (124 * 4)) < 0.01);
  assert.ok(l11.goldPerDrop > l10.goldPerDrop);
  assert.equal(vasesOwnedAtLevel(config, 15).includes(3001), true);
});

test("缺料计算与状态快照读取（去敏、无账号/本机路径）", () => {
  const needs = computeCultivationNeeds(config, { 1401: 7, 1410: 4, 1423: 6, 1435: 8, 1436: 1 });
  const n07 = needs.find((n) => n.flowerId === 23007);
  assert.deepEqual(n07.missing, { 1410: 1 });
  assert.equal(n07.culTimeSeconds, 1920);
  assert.equal(n07.missingBaseGold, 4200);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "benefit-sim-"));
  const statusPath = path.join(tmp, "status.json");
  fs.writeFileSync(statusPath, JSON.stringify({
    updatedAt: "2026-12-21 17:40:30",
    accountLevel: { level: 15, currentExp: 6755, requiredExp: 36500 },
    resources: { goldCount: 100326, yuanbaoCount: 1173, waterDropCount: 851, flowerShopCoinCount: 469, pearlCount: 6000, doubleGold: { eTimeMs: Date.parse("2026-12-21T21:04:52+08:00") } },
    inventorySorted: [{ flowerId: 23001, lvl: 7, count: 258 }, { flowerId: 23003, lvl: 8, count: 247 }],
    measurements: { lastRound: { end: { essences: { 22001: 50, 22003: 48 }, materials: { 1410: 4, 1401: 7 } } }, byFlower: [{ flowerId: 23003, essenceDropAmount: 108, harvestCount: 120 }], totals: { harvestActions: 700 } },
    landRows: new Array(20).fill({ landId: 1001 }),
    flowerRack: { rows: [{ rackId: 1 }, { rackId: 2 }], doubleGoldGate: { remainingMs: 12300000, eTimeText: "2026-12-21 21:04:52" } },
    flowerArtInventory: { rows: [{ artId: 300105, artCount: 3 }] },
    mainTasks: { taskId: 420001, curValue: 6, targetValue: 7, desc: "42.累计培育7种花" },
    ordinaryResidentOrders: { completedCount: 201, dailyTarget: 200 },
  }, null, 1));
  const b = loadBaselineState(statusPath, config);
  assert.equal(b.accountLevel, 15);
  assert.equal(b.gold, 100326);
  assert.equal(b.flowers[23003].lvl, 8);
  assert.equal(b.materials[1410], 4);
  assert.equal(b.doubleGoldUntilMs, Date.parse("2026-12-21T21:04:52+08:00"));
  assert.equal(b.essenceDropPerHarvest[23003], 0.9);
  assert.equal(b.rackRows.length, 2);
  const text = JSON.stringify(b);
  assert.equal(/\\d{16}|C:\\\\Users|\\\\Users\\\\dai/.test(text), false);
});

test("现状仿真：买全篮、居民单、无花架/培育，且里程碑材料计入", () => {
  const baseline = fixtureBaseline();
  const m = simulate(config, baseline, baselinePolicy(config, baseline), { days: 7 });
  assert.ok(Number.isFinite(m.score) && m.score > 0);
  assert.equal(m.terminal.rackArts, undefined);
  assert.equal(m.flows.rackGold, 0);
  assert.equal(m.flows.rackArts, 0);
  assert.ok(m.flows.materialSpend > 0);           // 现状会买金篮
  assert.equal(m.terminal.cultivatedNew.length, 0); // 现状不培育
  assert.ok(m.flows.residentOrders <= 200 * 6 + 1); // 今天 201 已达标，之后 200/日
  assert.ok(m.flows.milestoneUnits >= 28 * 7);      // 居民单达 60 → 4 档里程碑材料
  assert.ok(m.flows.customerOrders > 0);
  assert.ok(m.terminal.water >= 0 && m.terminal.gold >= 0);
});

test("候选策略：6 架 + 300107 + 升级 03/04/05/06 + 免费领 23007 显著优于现状", () => {
  const baseline = fixtureBaseline();
  const good = greedyStartPolicy(config, baseline);
  const g = simulate(config, baseline, good, { days: 7 });
  const b = simulate(config, baseline, baselinePolicy(config, baseline), { days: 7 });
  assert.ok(g.score > b.score * 1.5);
  assert.ok(g.flows.rackGold > 1_000_000);
  assert.equal(g.flows.rackArts > 5000, true);
  assert.deepEqual(g.terminal.cultivatedNew.slice(0, 2), [23007, 23008]);
  assert.ok(g.flows.cultivations.some((c) => c.flowerId === 23007 && c.freeClaim === true && c.day === 0));
  const withShare = simulate(config, baseline, good, { days: 7, scenario: { shareReward: true } });
  assert.equal(withShare.terminal.yuanbao > g.terminal.yuanbao, true);
});

test("优化器：确定性、可行、不劣于贪心起点与现状；消融可算出主因", () => {
  const baseline = fixtureBaseline();
  const opt1 = optimizePolicy(config, baseline, { days: 7, iterations: 80, restarts: 1, seed: 7 });
  const opt2 = optimizePolicy(config, baseline, { days: 7, iterations: 80, restarts: 1, seed: 7 });
  assert.equal(opt1.best.metrics.score, opt2.best.metrics.score);
  assert.ok(opt1.best.metrics.score >= opt1.baseline.score);
  assert.ok(opt1.best.metrics.score >= opt1.start.metrics.score - 1e-9);
  const p = opt1.best.policy;
  assert.ok(Object.values(p.plots).reduce((s, v) => s + v, 0) <= baseline.totalPlots);
  assert.ok([2, 4, 6].includes(p.rackUnlock));
  assert.ok([60, 200, 1200].includes(p.residentTarget));
  assert.ok([].concat(p.cultivation).every((id) => id >= 23007 && id <= 23014));
  const ab = ablationAnalysis(config, baseline, p, { days: 7 });
  assert.equal(ab.rows.length, 8);
  const noUpgrade = ab.rows.find((r) => r.key === "no-upgrade");
  assert.ok(noUpgrade.delta < 0);
});

test("里程碑口径修正：可领时培育更多；关掉时新花与分数下降；居民目标可按 60/200/1200 取值", () => {
  const baseline = fixtureBaseline();
  const good = greedyStartPolicy(config, baseline);
  const on = simulate(config, baseline, good, { days: 7, scenario: { milestoneClaimable: true } });
  const off = simulate(config, baseline, good, { days: 7, scenario: { milestoneClaimable: false } });
  assert.ok(on.terminal.cultivatedNew.length >= off.terminal.cultivatedNew.length);
  assert.equal(on.flows.milestoneUnits, 196);
  assert.equal(off.flows.milestoneUnits, 0);

  const p60 = normalizePolicy({ ...good, residentTarget: 60 }, config, baseline);
  const p200 = normalizePolicy({ ...good, residentTarget: 200 }, config, baseline);
  const p1200 = normalizePolicy({ ...good, residentTarget: 1200 }, config, baseline);
  const m60 = simulate(config, baseline, p60, { days: 7 });
  const m200 = simulate(config, baseline, p200, { days: 7 });
  const m1200 = simulate(config, baseline, p1200, { days: 7 });
  assert.ok(m60.flows.residentOrders <= 60 * 6 + 1);
  assert.ok(m200.flows.residentOrders <= 200 * 6 + 1);
  assert.ok(m1200.flows.residentOrders > m200.flows.residentOrders);
  assert.ok(m1200.flows.milestoneUnits >= 28 * 7);
});

test("敏感性：场景齐全、结果有限，基准项含里程碑与 60/1200 目标；价格变动不改变基准最优主决策", () => {
  const baseline = fixtureBaseline();
  const rows = sensitivityAnalysis(config, baseline, { days: 7, iterations: 12, seed: 20261221 });
  assert.ok(rows.length >= 20);
  const base = rows.find((r) => r.key === "base");
  assert.ok(base && base.bestScore > base.baseScore);
  assert.ok(rows.some((r) => r.key === "milestones-off"));
  assert.ok(rows.some((r) => r.key === "resident-60"));
  assert.ok(rows.some((r) => r.key === "resident-1200"));
  assert.ok(rows.every((r) => Number.isFinite(r.bestScore) && Number.isFinite(r.baseScore)));
  const priceHigh = rows.find((r) => r.key === "price-high");
  assert.equal(priceHigh.rackUnlock, 6);
  assert.equal(priceHigh.rackArtId, 300107);
  assert.equal(priceHigh.materialMode, "none");
});

test("公会分析：9905 需 8 朵新花（23007–23014）+ 任务 116；主号只建议免费视频捐；输出不含账号/本机路径", () => {
  const baseline = fixtureBaseline();
  const g = guildAnalysis(config, baseline);
  assert.equal(g.requiredNewFlowers, 8);
  assert.equal(g.flowers.length, 8);
  assert.ok(g.materialBaseGold > 200000);
  assert.ok(g.earliestDaysEstimate >= 2);
  assert.ok(g.ordersNeeded > 100);
  assert.ok(Array.isArray(g.mainAccount.actions) && g.mainAccount.actions.some((a) => a.includes("免费视频捐")));
  const text = JSON.stringify(g);
  assert.equal(/\\d{16}|C:\\\\Users|\\\\Users\\\\dai/.test(text), false);
});
