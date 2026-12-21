// 六项决策仿真入口：只读真实配置与状态快照，输出 JSON + 可读摘要；不调用控制台/游戏、不写线上文件。
// 用法：node work/benefit-sim-run.mjs --status runtime/status/<测试号>/garden-status.json [--days 7] [--iterations 1400] [--seed 20261221] [--no-sensitivity]
// 临时输出写到 runtime/tmp/sim-opt/（git 忽略）；不写账号编号/本机路径到 docs。

import fs from "node:fs";
import path from "node:path";
import { loadBenefitSimConfig, loadBaselineState } from "./benefit-sim-config.mjs";
import {
  optimizePolicy,
  ablationAnalysis,
  sensitivityAnalysis,
  guildAnalysis,
  summarizePolicy,
  baselinePolicy,
  simulate,
} from "./benefit-sim-model.mjs";

function parseArgs(argv) {
  const out = { days: 7, iterations: 1400, sensitivityIterations: 700, seed: 20261221, sens: true, outDir: path.resolve("runtime/tmp/sim-opt") };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--status") out.status = argv[++i];
    else if (a === "--days") out.days = Number(argv[++i]);
    else if (a === "--iterations") out.iterations = Number(argv[++i]);
    else if (a === "--sensitivity-iterations") out.sensitivityIterations = Number(argv[++i]);
    else if (a === "--seed") out.seed = Number(argv[++i]);
    else if (a === "--no-sensitivity") out.sens = false;
    else if (a === "--out-dir") out.outDir = path.resolve(argv[++i]);
  }
  return out;
}

function fmtPolicy(p) {
  return {
    upgrades: Object.fromEntries(Object.entries(p.upgrades).map(([k, v]) => [k, v])),
    plots: Object.fromEntries(Object.entries(p.plots).filter(([, v]) => v > 0)),
    plotsUsed: summarizePolicy(p).plotsUsed,
    rackUnlock: p.rackUnlock,
    rackArtId: p.rackArtId,
    allocate: p.allocate,
    materialMode: p.materialMode,
    freeRefresh: p.freeRefresh,
    residentTarget: p.residentTarget,
    cultivation: p.cultivation,
  };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.status) {
    console.error("缺少 --status <garden-status.json>（只读）");
    process.exit(2);
  }
  const config = loadBenefitSimConfig();
  const baseline = loadBaselineState(args.status, config);
  const dayMs = 86400000;
  const options = { days: args.days, seed: args.seed, scenario: {}, weights: {} };
  const t0 = Date.now();
  const opt = optimizePolicy(config, baseline, { ...options, iterations: args.iterations, restarts: 2 });
  const bestPolicy = opt.best.policy;
  const best = opt.best.metrics;
  const baselineMetrics = opt.baseline;
  const startPolicy = opt.start.policy;
  const ablation = ablationAnalysis(config, baseline, bestPolicy, options);
  const guild = guildAnalysis(config, baseline);
  const sens = args.sens
    ? sensitivityAnalysis(config, baseline, { ...options, iterations: args.sensitivityIterations, seed: args.seed })
    : [];
  const elapsedMs = Date.now() - t0;
  const result = {
    generatedAt: new Date().toISOString(),
    sourceSnapshot: { updatedAt: baseline.sourceUpdatedAt, accountLevel: baseline.accountLevel, gold: baseline.gold, yuanbao: baseline.yuanbao, water: baseline.water, flowerCoin: baseline.flowerCoin, doubleGoldUntilMs: baseline.doubleGoldUntilMs, mainTask: baseline.mainTask, residentDone: baseline.daily.residentDone, customerDone: baseline.daily.customerDone },
    configBaseline: { path: path.basename(config.configPath), tables: config.tables, flowers: config.flowers.size, levels: [...config.levels.values()].reduce((s, l) => s + l.length, 0), arts: config.arts.length, shopRows: config.materialShop.rows.length, autoRoundsPerDay: config.materialShop.autoRoundsPerDay, basketCostPerRound: Math.round(config.materialShop.basketCostPerRound), milestoneClaimable: config.orders.milestoneClaimable, milestones: config.orders.milestones.map((m) => ({ target: m.target, typeNum: m.typeNum, itemNum: m.itemNum })) },
    horizonDays: args.days,
    meta: { ...opt.meta, sensitivityIterations: args.sensitivityIterations, elapsedMs },
    policies: { baseline: fmtPolicy(baselinePolicy(config, baseline)), greedyStart: fmtPolicy(startPolicy), best: fmtPolicy(bestPolicy) },
    metrics: {
      baseline: { score: baselineMetrics.score, scoreParts: baselineMetrics.scoreParts, terminal: baselineMetrics.terminal, flows: { materialSpend: baselineMetrics.flows.materialSpend, rackGold: baselineMetrics.flows.rackGold, residentGold: baselineMetrics.flows.residentGold, customerGold: baselineMetrics.flows.customerGold, residentOrders: baselineMetrics.flows.residentOrders, customerOrders: baselineMetrics.flows.customerOrders, rackArts: baselineMetrics.flows.rackArts, harvestFlowers: baselineMetrics.flows.harvestFlowers, upgrades: baselineMetrics.flows.upgrades.length, cultivations: baselineMetrics.flows.cultivations, milestoneUnits: baselineMetrics.flows.milestoneUnits ?? 0 } },
      best: { score: best.score, scoreParts: best.scoreParts, terminal: best.terminal, flows: { materialSpend: best.flows.materialSpend, rackGold: best.flows.rackGold, residentGold: best.flows.residentGold, customerGold: best.flows.customerGold, residentOrders: best.flows.residentOrders, customerOrders: best.flows.customerOrders, rackArts: best.flows.rackArts, harvestFlowers: best.flows.harvestFlowers, upgrades: best.flows.upgrades, cultivations: best.flows.cultivations, milestoneUnits: best.flows.milestoneUnits ?? 0, waterInflow: best.flows.waterInflow } },
      greedyStart: { score: opt.start.metrics.score },
      delta: Math.round((best.score - baselineMetrics.score) * 10) / 10,
    },
    days: best.days,
    ablation: ablation.rows,
    sensitivity: sens,
    guild,
  };
  fs.mkdirSync(args.outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  fs.writeFileSync(path.join(args.outDir, "result-" + stamp + ".json"), JSON.stringify(result, null, 1));
  fs.writeFileSync(path.join(args.outDir, "latest.json"), JSON.stringify(result, null, 1));
  fs.writeFileSync(path.join(args.outDir, "baseline-used.json"), JSON.stringify(baseline, null, 1));

  const L = [];
  L.push("== 六项决策仿真（" + args.days + " 天）==");
  L.push("快照 " + baseline.sourceUpdatedAt + " | 等级 " + baseline.accountLevel + " | 金币 " + baseline.gold + " | 元宝 " + baseline.yuanbao + " | 水 " + baseline.water + " | 花坊币 " + baseline.flowerCoin + " | 主线 " + JSON.stringify(baseline.mainTask) + " | 今日居民单 " + baseline.daily.residentDone + "/" + baseline.daily.residentTarget);
  L.push("现状分数 " + baselineMetrics.score + " -> 最优分数 " + best.score + "（+" + result.metrics.delta + "）；贪心起点 " + opt.start.metrics.score + "；耗时 " + elapsedMs + "ms");
  L.push("-- 建议策略 --");
  L.push(JSON.stringify(fmtPolicy(bestPolicy)));
  L.push("-- 关键流量（现状 -> 最优）--");
  L.push("金币期末 " + baselineMetrics.terminal.gold + " -> " + best.terminal.gold + "；花架毛金 " + baselineMetrics.flows.rackGold + " -> " + best.flows.rackGold + "；居民单 " + baselineMetrics.flows.residentOrders + " -> " + best.flows.residentOrders + "；顾客单 " + baselineMetrics.flows.customerOrders + " -> " + best.flows.customerOrders + "；材料支出 " + baselineMetrics.flows.materialSpend + " -> " + best.flows.materialSpend + "；新培育 " + baselineMetrics.terminal.cultivatedNew.length + " -> " + best.terminal.cultivatedNew.length + "；升级次数 " + baselineMetrics.flows.upgrades.length + " -> " + best.flows.upgrades.length + "；里程碑材料 " + (best.flows.milestoneUnits ?? 0));
  L.push("-- 逐项消融（最优策略去掉该项）--");
  for (const r of ablation.rows) L.push(r.label + ": " + (r.delta == null ? "invalid" : "delta=" + r.delta + " (score " + r.score + ", gold " + r.gold + ", arts " + r.rackArts + ", materialSpend " + r.materialSpend + ")"));
  L.push("-- 敏感性（重跑退火）--");
  for (const r of sens) L.push(r.key + " | " + r.label + " | best=" + r.bestScore + " base=" + r.baseScore + " | 升级=" + JSON.stringify(r.upgrades) + " 地=" + JSON.stringify(r.plots) + " 架=" + r.rackUnlock + "/" + r.rackArtId + " 料=" + r.materialMode + " ref=" + r.freeRefresh + " 居民目标=" + r.residentTarget + " 培育=" + r.cultivation.join(","));
  L.push("-- F 公会 --");
  L.push(JSON.stringify(guild, null, 1));
  console.log(L.join("\n"));
}

main();
