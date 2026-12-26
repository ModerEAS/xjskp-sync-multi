import { AUTO_ONLY_EARLY_ROUTE_GATES } from "./auto-only-route-dispatch-line.mjs";
// 花朵升级安全闸门 / AUTO_ONLY=flower-upgrade 专用隔离门测试（2026-12-24）。
// 依据：docs/specs/2026-12-23-resource-maximization/upgrade-guard-plan.md §4–§5。
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { AUTOMATION_GAME_CONTRACT } from "./automation-game-contract.mjs";
import { createAutomationState } from "./automation-state.mjs";
import {
  assertAutoOnlyValueKnown,
  assertRegularGardenCycleAllowed,
  resolveFlowerUpgradeOnlyAutoLoop,
  resolveMonthFlowerBuyAutoLoop,
  resolvePearlOnlyAutoLoop,
} from "./automation-settings-readers.mjs";
import { classifyExperienceInterface } from "./experience-settlement.mjs";
import { createFlowerLevelConfig } from "./flower-level-config.mjs";
import {
  FLOWER_UPGRADE_GUARD_DEFAULTS,
  FLOWER_UPGRADE_GUARD_MODES,
  classifyFlowerUpgradeGuardMode,
  evaluateFlowerUpgradeGuard,
  parseFlowerUpgradeGuardWhitelist,
  planFlowerUpgradeGuardAttempt,
  resolveFlowerUpgradeGuardConfig,
} from "./flower-upgrade-guard.mjs";
import {
  FLOWER_UPGRADE_GUARD_PHASES,
  createEmptyFlowerUpgradeGuardLedger,
  prepareFlowerUpgradeGuardAttempt,
  readFlowerUpgradeGuardLedger,
  resolveFlowerUpgradeGuardStatePath,
  settleFlowerUpgradeGuardAttempt,
  writeFlowerUpgradeGuardLedger,
} from "./flower-upgrade-guard-ledger.mjs";
import { autoUpgradeFlowers } from "./flower-upgrade-line.mjs";
import { runFlowerUpgradeOnly } from "./flower-upgrade-only-gate.mjs";
import { getFlowerUpgradeFingerprint } from "./garden-land-plant-line.mjs";

const NOW = Date.parse("2026-12-24T06:00:00.000Z"); // 上海 2026-12-24 14:00
const NEXT_DAY = Date.parse("2026-12-25T06:00:00.000Z");
const DAY_KEY = "2026-12-24";
const GUARD_ENV_KEYS = [
  "AUTO_HANDLE_FLOWER_UPGRADE",
  "FLOWER_UPGRADE_GUARD_WHITELIST",
  "FLOWER_UPGRADE_GUARD_MIN_GOLD",
  "FLOWER_UPGRADE_GUARD_MIN_ESSENCE",
  "FLOWER_UPGRADE_GUARD_MAX_PER_RUN",
  "FLOWER_UPGRADE_GUARD_MAX_PER_DAY",
  "FLOWER_UPGRADE_GUARD_MAX_GOLD_PER_DAY",
  "FLOWER_UPGRADE_GUARD_MAX_PAYBACK_DAYS",
  "PROFILE_SETTINGS_PATH",
  "PROFILE_ID",
  "AUTO_ONLY",
  "ACTION",
  "MAX_CYCLES",
];

async function withEnv(vars, fn) {
  const keys = Array.from(new Set([...Object.keys(vars), ...GUARD_ENV_KEYS]));
  const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(vars, key)) {
      if (vars[key] === undefined) delete process.env[key];
      else process.env[key] = vars[key];
    } else {
      delete process.env[key];
    }
  }
  try {
    return await fn();
  } finally {
    for (const key of keys) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
}

async function captureLogs(fn) {
  const oldLog = console.log;
  const lines = [];
  console.log = (line = "") => { lines.push(String(line)); };
  try {
    const result = await fn();
    const parsed = lines.map((line) => {
      try { return JSON.parse(line); } catch { return null; }
    }).filter(Boolean);
    return { result, logs: parsed, rawLines: lines };
  } finally {
    console.log = oldLog;
  }
}

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flower-upgrade-guard-test-"));
  return Promise.resolve()
    .then(() => fn(dir))
    .finally(() => fs.rmSync(dir, { recursive: true, force: true }));
}

function makeConfig({ rows, flowers } = {}) {
  const levelRows = rows || [
    { id: 2300209, cropGets: 2, frequencys: 3, cd: 83, gldCost: 7200, lvlUpCost: [22002, 120] },
    { id: 2300210, cropGets: 3, frequencys: 3, cd: 83, gldCost: 12000, lvlUpCost: [22002, 180] },
  ];
  return createFlowerLevelConfig({
    flowerLvlRows: [{ id: -1, $lvlMax: 20 }, ...levelRows],
    flowerLvlCfgRows: [{ id: 1, gldCost: 80, lvlUpCost: 1 }],
    flowerRows: flowers || [{ id: 23002, gld: 18, eliteId: 22002 }],
    gameCfgRows: [],
  });
}

function makeSync({
  gld = 27325,
  essence = 130,
  essenceId = 22002,
  stock = 10,
  planted = false,
  lvl = 9,
  flowerId = 23002,
  omitGold = false,
  omitEssence = false,
  omitStock = false,
  omitProgress = false,
} = {}) {
  const bag = {};
  if (!omitEssence) bag[String(essenceId)] = essence;
  if (!omitStock) bag[String(flowerId)] = stock;
  const data = {};
  if (!omitGold) data.gld = gld;
  data.bag = bag;
  const sync = { $usrTot: { data } };
  if (!omitProgress) {
    sync.cultivateTot = { cultivateMap: { [String(flowerId)]: { flowerId, lvl } } };
  }
  if (planted) {
    sync.usrLandTot = { usrLand: { landMap: { 1001: { flowerId, state: 2, lvl } } } };
  }
  return sync;
}

function makeCandidate(overrides = {}) {
  return {
    flowerId: 23002,
    lvl: 9,
    maxLvl: 20,
    eliteId: 22002,
    eliteCost: 120,
    gldCost: 7200,
    ...overrides,
  };
}

function makeGuardConfig(env = {}) {
  const resolved = resolveFlowerUpgradeGuardConfig({
    FLOWER_UPGRADE_GUARD_WHITELIST: "23002",
    ...env,
  });
  assert.equal(resolved.ok, true, "测试夹具 guard 配置应合法");
  return resolved;
}

function makeLedger(overrides = {}) {
  return { ...createEmptyFlowerUpgradeGuardLedger({ nowMs: NOW }), ...overrides };
}

function evalGuard(overrides = {}) {
  return evaluateFlowerUpgradeGuard({
    syncValue: makeSync(),
    config: makeConfig(),
    candidate: makeCandidate(),
    guardConfig: makeGuardConfig(),
    ledger: makeLedger(),
    nowMs: NOW,
    attemptsThisRun: 0,
    ...overrides,
  });
}

function planGuard(overrides = {}) {
  return planFlowerUpgradeGuardAttempt({
    syncValue: makeSync(),
    config: makeConfig(),
    guardConfig: makeGuardConfig(),
    ledger: makeLedger(),
    candidates: [makeCandidate()],
    nowMs: NOW,
    attemptsThisRun: 0,
    ...overrides,
  });
}

function makeMockWs(handler) {
  const calls = [];
  return {
    calls,
    ws: {
      async request(iface, args, token) {
        calls.push({ iface, args, token });
        return handler ? handler(iface, args, token) : {};
      },
    },
  };
}

function upgradeVerifiedSync({ lvl = 10, gld = 20125, essence = 10 } = {}) {
  return {
    $usrTot: { data: { gld, bag: { "22002": essence, "23002": 10 } } },
    cultivateTot: { cultivateMap: { "23002": { flowerId: 23002, lvl } } },
  };
}

test("默认参数保守、三态/未知总开关分类与白名单解析 fail-closed", () => {
  assert.deepEqual(FLOWER_UPGRADE_GUARD_DEFAULTS, {
    minGold: 10000,
    minEssence: 10,
    maxPerRun: 1,
    maxPerDay: 1,
    maxGoldPerDay: 10000,
    maxPaybackDays: 3,
    waterDropsPerDay: 720,
    sellPriceRate: 0.45,
  });
  assert.equal(classifyFlowerUpgradeGuardMode({}), FLOWER_UPGRADE_GUARD_MODES.LEGACY);
  assert.equal(classifyFlowerUpgradeGuardMode({ AUTO_HANDLE_FLOWER_UPGRADE: "" }), FLOWER_UPGRADE_GUARD_MODES.LEGACY);
  assert.equal(classifyFlowerUpgradeGuardMode({ AUTO_HANDLE_FLOWER_UPGRADE: "0" }), FLOWER_UPGRADE_GUARD_MODES.DISABLED);
  assert.equal(classifyFlowerUpgradeGuardMode({ AUTO_HANDLE_FLOWER_UPGRADE: "guard" }), FLOWER_UPGRADE_GUARD_MODES.GUARD);
  for (const value of ["true", "1", "Guard", "guard ", "yes", "off"]) {
    assert.equal(classifyFlowerUpgradeGuardMode({ AUTO_HANDLE_FLOWER_UPGRADE: value }), FLOWER_UPGRADE_GUARD_MODES.UNKNOWN);
  }

  assert.deepEqual(parseFlowerUpgradeGuardWhitelist(undefined), { ok: true, ids: [] });
  assert.deepEqual(parseFlowerUpgradeGuardWhitelist(""), { ok: true, ids: [] });
  assert.deepEqual(parseFlowerUpgradeGuardWhitelist("  "), { ok: true, ids: [] });
  assert.deepEqual(parseFlowerUpgradeGuardWhitelist("23002, 23002,23003"), { ok: true, ids: [23002, 23003] });
  for (const raw of ["*", "23002,*", "23002,,23001", "abc", "0", "-1", "23002.0"]) {
    assert.deepEqual(parseFlowerUpgradeGuardWhitelist(raw), { ok: false, ids: [] }, `非法白名单 ${raw}`);
  }

  const empty = resolveFlowerUpgradeGuardConfig({});
  assert.equal(empty.ok, true);
  assert.deepEqual(empty.whitelist.ids, []);
  assert.deepEqual(empty.limits, {
    minGold: 10000, minEssence: 10, maxPerRun: 1, maxPerDay: 1,
    maxGoldPerDay: 10000, maxPaybackDays: 3, waterDropsPerDay: 720, sellPriceRate: 0.45,
  });
  const badWhitelist = resolveFlowerUpgradeGuardConfig({ FLOWER_UPGRADE_GUARD_WHITELIST: "*" });
  assert.equal(badWhitelist.ok, false);
  assert.deepEqual(badWhitelist.errors, ["FLOWER_UPGRADE_GUARD_WHITELIST"]);
  for (const envName of [
    "FLOWER_UPGRADE_GUARD_MIN_GOLD", "FLOWER_UPGRADE_GUARD_MIN_ESSENCE",
    "FLOWER_UPGRADE_GUARD_MAX_PER_RUN", "FLOWER_UPGRADE_GUARD_MAX_PER_DAY",
    "FLOWER_UPGRADE_GUARD_MAX_GOLD_PER_DAY", "FLOWER_UPGRADE_GUARD_MAX_PAYBACK_DAYS",
  ]) {
    const badValues = envName === "FLOWER_UPGRADE_GUARD_MAX_PAYBACK_DAYS"
      ? ["abc", "-1", "1e3", "Infinity"]
      : ["abc", "-1", "1.5", "1e3"];
    for (const bad of badValues) {
      const parsed = resolveFlowerUpgradeGuardConfig({ [envName]: bad });
      assert.equal(parsed.ok, false, `${envName}=${bad} 应拒绝`);
      assert.ok(parsed.errors.includes(envName));
    }
  }
  const decimalPayback = resolveFlowerUpgradeGuardConfig({ FLOWER_UPGRADE_GUARD_MAX_PAYBACK_DAYS: "0.5" });
  assert.equal(decimalPayback.ok, true);
  assert.equal(decimalPayback.limits.maxPaybackDays, 0.5);
});

test("白名单为空或非法时一律拒绝（不回落旧逻辑）", () => {
  const emptyConfig = resolveFlowerUpgradeGuardConfig({});
  assert.equal(evalGuard({ guardConfig: emptyConfig }).reason, "whitelist-empty");
  assert.deepEqual(
    planGuard({ guardConfig: emptyConfig }),
    { allow: false, reason: "whitelist-empty", decision: null, rejections: [] },
  );
  const badConfig = resolveFlowerUpgradeGuardConfig({ FLOWER_UPGRADE_GUARD_WHITELIST: "23002,*" });
  assert.equal(evalGuard({ guardConfig: badConfig }).reason, "guard-config-invalid");
  assert.equal(planGuard({ guardConfig: badConfig }).reason, "guard-config-invalid");
  assert.equal(evalGuard({ candidate: makeCandidate({ flowerId: 23001 }) }).reason, "whitelist-miss");
});

test("显式白名单 23002 全条件通过才 allow：成本、每滴净花、双口径回本与指纹", () => {
  const sync = makeSync();
  const candidate = makeCandidate();
  const decision = evalGuard({ syncValue: sync, candidate });
  assert.equal(decision.allow, true, JSON.stringify(decision));
  assert.equal(decision.reason, "allow");
  assert.equal(decision.flowerId, 23002);
  assert.equal(decision.lvl, 9);
  assert.equal(decision.gldCost, 7200);
  assert.equal(decision.eliteId, 22002);
  assert.equal(decision.eliteCost, 120);
  assert.equal(decision.metrics.sellPrice, 9);
  assert.equal(decision.metrics.current.perDropNet, 5);
  assert.equal(decision.metrics.next.perDropNet, 8);
  assert.ok(decision.metrics.singlePlotPaybackDays > 0.76 && decision.metrics.singlePlotPaybackDays < 0.78);
  assert.ok(decision.metrics.waterPaybackDays > 0.36 && decision.metrics.waterPaybackDays < 0.38);
  assert.equal(decision.metrics.goldAfter, 27325 - 7200);
  assert.equal(decision.metrics.essenceAfter, 10);
  assert.equal(decision.fingerprint, "23002:9:7200:22002:120:130");
  assert.equal(decision.fingerprint, getFlowerUpgradeFingerprint(sync, candidate));
  const plan = planGuard({ syncValue: sync, candidates: [candidate] });
  assert.equal(plan.allow, true);
  assert.equal(plan.reason, "allow");
  assert.deepEqual(plan.rejections, []);
});

test("缺配置/等级行/进度/花行/精华/金币一律拒绝", () => {
  assert.equal(evalGuard({ config: null }).reason, "missing-config");
  assert.equal(
    evalGuard({ config: makeConfig({ rows: [{ id: 2300209, cropGets: 2, frequencys: 3, cd: 83, gldCost: 7200, lvlUpCost: [22002, 120] }] }) }).reason,
    "missing-level-row",
  );
  assert.equal(
    evalGuard({ config: makeConfig({ rows: [{ id: 2300210, cropGets: 3, frequencys: 3, cd: 83, gldCost: 12000, lvlUpCost: [22002, 180] }] }) }).reason,
    "missing-level-row",
  );
  assert.equal(evalGuard({ syncValue: makeSync({ omitProgress: true }) }).reason, "missing-progress");
  assert.equal(evalGuard({ syncValue: makeSync({ lvl: 8 }) }).reason, "progress-mismatch");
  assert.equal(evalGuard({ config: makeConfig({ flowers: [] }) }).reason, "missing-flower-row");
  assert.equal(evalGuard({ syncValue: makeSync({ omitEssence: true }) }).reason, "missing-essence");
  assert.equal(evalGuard({ syncValue: makeSync({ omitGold: true }) }).reason, "missing-gold");
  assert.equal(
    evalGuard({ config: makeConfig({ rows: [
      { id: 2300209, cropGets: 2, frequencys: 3, cd: 83, gldCost: 7200, lvlUpCost: [22002, 120] },
      { id: 2300210, cropGets: 3, frequencys: 0, cd: 83, gldCost: 12000, lvlUpCost: [22002, 180] },
    ] }) }).reason,
    "missing-level-tier",
  );
  assert.equal(evalGuard({ candidate: makeCandidate({ lvl: 20 }), syncValue: makeSync({ lvl: 20 }) }).reason, "max-level");
});

test("只允许单步每滴净花上升：只提速/只加种子/多级中间档都拒绝", () => {
  const speedUpOnly = makeConfig({ rows: [
    { id: 2300209, cropGets: 2, frequencys: 3, cd: 83, gldCost: 7200, lvlUpCost: [22002, 120] },
    { id: 2300210, cropGets: 2, frequencys: 3, cd: 60, gldCost: 7200, lvlUpCost: [22002, 120] },
  ] });
  const speedDecision = evalGuard({ config: speedUpOnly });
  assert.equal(speedDecision.allow, false);
  assert.equal(speedDecision.reason, "no-increment");
  const seedOnly = makeConfig({ rows: [
    { id: 2300209, cropGets: 2, frequencys: 3, cd: 83, gldCost: 7200, lvlUpCost: [22002, 120] },
    { id: 2300210, cropGets: 2, frequencys: 3, cd: 83, gldCost: 7200, lvlUpCost: [22002, 120], seedGets: 9, seedWgt: 9 },
  ] });
  assert.equal(evalGuard({ config: seedOnly }).reason, "no-increment");
  // 多级路径：2→3 不增产、3→4 才增产，首版仍拒绝中间档，不累计跳级。
  const multiLevel = makeConfig({ rows: [
    { id: 2300202, cropGets: 2, frequencys: 2, cd: 110, gldCost: 180, lvlUpCost: [22002, 2] },
    { id: 2300203, cropGets: 2, frequencys: 2, cd: 100, gldCost: 240, lvlUpCost: [22002, 3] },
    { id: 2300204, cropGets: 4, frequencys: 2, cd: 100, gldCost: 300, lvlUpCost: [22002, 4] },
  ] });
  const multi = evalGuard({
    config: multiLevel,
    syncValue: makeSync({ lvl: 2, stock: 5, essence: 500 }),
    candidate: makeCandidate({ lvl: 2, gldCost: 180, eliteCost: 2 }),
  });
  assert.equal(multi.allow, false);
  assert.equal(multi.reason, "no-increment");
});

test("双口径回本都必须达标：单地块或 720 滴任一超慢都拒绝", () => {
  const base = evalGuard();
  assert.equal(base.allow, true);
  assert.ok(base.metrics.singlePlotPaybackDays > base.metrics.waterPaybackDays);
  const slowSingle = makeGuardConfig({ FLOWER_UPGRADE_GUARD_MAX_PAYBACK_DAYS: "0.5" });
  const deniedSingle = evalGuard({ guardConfig: slowSingle });
  assert.equal(deniedSingle.allow, false);
  assert.equal(deniedSingle.reason, "payback-too-slow");
  assert.ok(deniedSingle.metrics.waterPaybackDays <= 0.5);
  assert.ok(deniedSingle.metrics.singlePlotPaybackDays > 0.5);

  // 构造水受限口径更慢的场景，证明第二个口径也真实参与判定。
  const waterSlowerConfig = makeConfig({
    rows: [
      { id: 2309001, cropGets: 3, frequencys: 1, cd: 10, gldCost: 100, lvlUpCost: [22090, 5] },
      { id: 2309002, cropGets: 3, frequencys: 2, cd: 10, gldCost: 100, lvlUpCost: [22090, 5] },
    ],
    flowers: [{ id: 23090, gld: 100, eliteId: 22090 }],
  });
  const waterSync = makeSync({ flowerId: 23090, essenceId: 22090, essence: 500, stock: 5, lvl: 1 });
  const waterCandidate = makeCandidate({ flowerId: 23090, lvl: 1, eliteId: 22090, eliteCost: 5, gldCost: 100 });
  const waterEnv = { FLOWER_UPGRADE_GUARD_WHITELIST: "23090" };
  const waterOpen = evalGuard({
    syncValue: waterSync, config: waterSlowerConfig, candidate: waterCandidate,
    guardConfig: makeGuardConfig(waterEnv),
  });
  assert.equal(waterOpen.allow, true, JSON.stringify(waterOpen));
  assert.ok(waterOpen.metrics.waterPaybackDays > waterOpen.metrics.singlePlotPaybackDays);
  const threshold = (waterOpen.metrics.singlePlotPaybackDays + waterOpen.metrics.waterPaybackDays) / 2;
  const waterDenied = evalGuard({
    syncValue: waterSync, config: waterSlowerConfig, candidate: waterCandidate,
    guardConfig: makeGuardConfig({ ...waterEnv, FLOWER_UPGRADE_GUARD_MAX_PAYBACK_DAYS: String(threshold) }),
  });
  assert.equal(waterDenied.allow, false);
  assert.equal(waterDenied.reason, "payback-too-slow");
  assert.ok(waterDenied.metrics.singlePlotPaybackDays <= threshold);
  assert.ok(waterDenied.metrics.waterPaybackDays > threshold);
});

test("升级后金币/精华底线（不是当前余额）；库存 0 需已在种，1→2 仍需库存", () => {
  const exactGold = evalGuard({ syncValue: makeSync({ gld: 7200 + 10000 }) });
  assert.equal(exactGold.allow, true);
  assert.equal(exactGold.metrics.goldAfter, 10000);
  assert.equal(evalGuard({ syncValue: makeSync({ gld: 7200 + 10000 - 1 }) }).reason, "gold-floor");
  assert.equal(evalGuard({ syncValue: makeSync({ essence: 120 + 10 }) }).allow, true);
  assert.equal(evalGuard({ syncValue: makeSync({ essence: 120 + 10 - 1 }) }).reason, "essence-floor");
  // 当前余额远高于 10000，但升级后跌破底线 → 拒绝。
  assert.equal(evalGuard({ syncValue: makeSync({ gld: 17000 }) }).reason, "gold-floor");
  const raisedGoldFloor = makeGuardConfig({ FLOWER_UPGRADE_GUARD_MIN_GOLD: "20126" });
  assert.equal(evalGuard({ guardConfig: raisedGoldFloor }).reason, "gold-floor");
  const exactRaised = makeGuardConfig({ FLOWER_UPGRADE_GUARD_MIN_GOLD: "20125" });
  assert.equal(evalGuard({ guardConfig: exactRaised }).allow, true);
  const raisedEssenceFloor = makeGuardConfig({ FLOWER_UPGRADE_GUARD_MIN_ESSENCE: "11" });
  assert.equal(evalGuard({ guardConfig: raisedEssenceFloor }).reason, "essence-floor");

  assert.equal(evalGuard({ syncValue: makeSync({ stock: 0, planted: false }) }).reason, "stock-insufficient");
  assert.equal(evalGuard({ syncValue: makeSync({ stock: 0, planted: true }) }).allow, true);
  assert.equal(evalGuard({ syncValue: makeSync({ omitStock: true, planted: false }) }).reason, "stock-insufficient");

  const earlyConfig = makeConfig({ rows: [
    { id: 2300201, cropGets: 2, frequencys: 1, cd: 110, gldCost: 120, lvlUpCost: [22002, 1] },
    { id: 2300202, cropGets: 2, frequencys: 2, cd: 110, gldCost: 180, lvlUpCost: [22002, 2] },
  ] });
  const earlyCandidate = makeCandidate({ lvl: 1, gldCost: 120, eliteCost: 1 });
  const earlyNoStock = evalGuard({
    config: earlyConfig, candidate: earlyCandidate,
    syncValue: makeSync({ lvl: 1, stock: 0, planted: true, essence: 20 }),
  });
  assert.equal(earlyNoStock.allow, false);
  assert.equal(earlyNoStock.reason, "stock-insufficient");
  const earlyWithStock = evalGuard({
    config: earlyConfig, candidate: earlyCandidate,
    syncValue: makeSync({ lvl: 1, stock: 1, planted: false, essence: 11 }),
  });
  assert.equal(earlyWithStock.allow, true, JSON.stringify(earlyWithStock));
  assert.equal(earlyWithStock.metrics.essenceAfter, 10);
});

test("每轮/每日各 1 次、每日金币上限与 pending/账本异常拒绝", () => {
  assert.equal(evalGuard({ attemptsThisRun: 1 }).reason, "run-limit");
  assert.equal(planGuard({ attemptsThisRun: 1 }).reason, "run-limit");
  assert.equal(evalGuard({ ledger: makeLedger({ attemptsToday: 1 }) }).reason, "daily-limit");
  assert.equal(planGuard({ ledger: makeLedger({ attemptsToday: 1 }) }).reason, "daily-limit");
  assert.equal(evalGuard({ ledger: makeLedger({ goldSpentToday: 2800 }) }).allow, true);
  assert.equal(evalGuard({ ledger: makeLedger({ goldSpentToday: 2801 }) }).reason, "daily-gold-limit");
  const planGoldCap = planGuard({ ledger: makeLedger({ goldSpentToday: 2801 }) });
  assert.equal(planGoldCap.allow, false);
  assert.equal(planGoldCap.reason, "no-eligible-candidate");
  assert.deepEqual(planGoldCap.rejections, [{ flowerId: 23002, lvl: 9, reason: "daily-gold-limit" }]);
  const raisedGoldCap = makeGuardConfig({ FLOWER_UPGRADE_GUARD_MAX_GOLD_PER_DAY: "11000" });
  assert.equal(evalGuard({ guardConfig: raisedGoldCap, ledger: makeLedger({ goldSpentToday: 3800 }) }).allow, true);
  assert.equal(evalGuard({ guardConfig: raisedGoldCap, ledger: makeLedger({ goldSpentToday: 3801 }) }).reason, "daily-gold-limit");
  assert.equal(planGuard({ guardConfig: makeGuardConfig({ FLOWER_UPGRADE_GUARD_MAX_PER_RUN: "0" }) }).reason, "run-limit");

  for (const phase of ["pending", "in-flight", "failed", "unknown"]) {
    const ledger = makeLedger({ pending: { phase } });
    assert.equal(evalGuard({ ledger }).reason, "pending-exists", phase);
    assert.equal(planGuard({ ledger }).reason, "pending-exists", phase);
  }
  assert.equal(evalGuard({ ledger: makeLedger({ pending: { phase: "confirmed" } }) }).allow, true);
  assert.equal(evalGuard({ ledger: makeLedger({ dayKey: "2026-12-23" }) }).reason, "ledger-day-mismatch");
  assert.equal(planGuard({ ledger: makeLedger({ dayKey: "2026-12-23" }) }).reason, "ledger-day-mismatch");
  assert.equal(evalGuard({ ledger: {} }).reason, "ledger-invalid");
  assert.equal(planGuard({ ledger: {} }).reason, "ledger-invalid");
  assert.equal(evalGuard({ ledger: null }).reason, "ledger-invalid");
  const configuredPerDay = makeGuardConfig({ FLOWER_UPGRADE_GUARD_MAX_PER_DAY: "2", FLOWER_UPGRADE_GUARD_MAX_GOLD_PER_DAY: "20000" });
  assert.equal(evalGuard({ guardConfig: configuredPerDay, ledger: makeLedger({ attemptsToday: 1, goldSpentToday: 7200, pending: { phase: "confirmed" } }) }).allow, true);
});

test("账本读写：不存在为空账本、损坏拒绝、跨日清零、pending 两阶段与结账", () => {
  return withTempDir((dir) => {
    const statePath = path.join(dir, "system", "flower-upgrade-guard", "cycle-test-account.json");
    const missing = readFlowerUpgradeGuardLedger(statePath, { nowMs: NOW, profileId: "cycle-test-account" });
    assert.equal(missing.ok, true);
    assert.equal(missing.exists, false);
    assert.equal(missing.state.dayKey, DAY_KEY);
    assert.equal(missing.state.attemptsToday, 0);
    assert.equal(missing.state.pending, null);
    assert.equal(resolveFlowerUpgradeGuardStatePath({ settingsPath: path.join(dir, "settings", "cycle-test-account.json"), profileId: "cycle-test-account" }), statePath);
    assert.throws(() => resolveFlowerUpgradeGuardStatePath({ settingsPath: path.join(dir, "settings", "x.json"), profileId: "../bad" }), TypeError);

    const decision = evalGuard();
    assert.equal(decision.allow, true);
    const prepared = prepareFlowerUpgradeGuardAttempt({ statePath, state: makeLedger(), decision, nowMs: NOW });
    assert.equal(prepared.ok, true);
    const afterPrepare = readFlowerUpgradeGuardLedger(statePath, { nowMs: NOW });
    assert.equal(afterPrepare.ok, true);
    assert.equal(afterPrepare.exists, true);
    assert.equal(afterPrepare.state.attemptsToday, 1);
    assert.equal(afterPrepare.state.goldSpentToday, 7200);
    assert.equal(afterPrepare.state.pending.phase, "in-flight");
    assert.equal(afterPrepare.state.pending.flowerId, 23002);
    assert.equal(afterPrepare.state.pending.gldCost, 7200);
    assert.equal(planGuard({ ledger: afterPrepare.state }).reason, "pending-exists");

    const settled = settleFlowerUpgradeGuardAttempt({ statePath, state: prepared.state, outcome: "confirmed", nowMs: NOW });
    assert.equal(settled.ok, true);
    const afterSettle = readFlowerUpgradeGuardLedger(statePath, { nowMs: NOW });
    assert.equal(afterSettle.state.pending.phase, "confirmed");
    assert.equal(afterSettle.state.attemptsToday, 1);
    assert.equal(afterSettle.state.goldSpentToday, 7200);
    assert.equal(planGuard({ ledger: afterSettle.state }).reason, "daily-limit");

    const rolled = readFlowerUpgradeGuardLedger(statePath, { nowMs: NEXT_DAY });
    assert.equal(rolled.ok, true);
    assert.equal(rolled.rolledOver, true);
    assert.equal(rolled.state.dayKey, "2026-12-25");
    assert.equal(rolled.state.attemptsToday, 0);
    assert.equal(rolled.state.goldSpentToday, 0);
    assert.equal(rolled.state.pending, null);
    assert.equal(planGuard({ ledger: rolled.state, nowMs: NEXT_DAY }).allow, true);

    fs.writeFileSync(statePath, "{not json", "utf8");
    const corrupt = readFlowerUpgradeGuardLedger(statePath, { nowMs: NOW });
    assert.equal(corrupt.ok, false);
    assert.equal(corrupt.error, "state-json-invalid");
    fs.writeFileSync(statePath, JSON.stringify({ version: 1, dayKey: DAY_KEY, attemptsToday: 0, goldSpentToday: 0, pending: { phase: "bogus" } }), "utf8");
    const badPending = readFlowerUpgradeGuardLedger(statePath, { nowMs: NOW });
    assert.equal(badPending.ok, false);
    assert.equal(badPending.error, "state-pending-invalid");

    const directWrite = writeFlowerUpgradeGuardLedger(statePath, makeLedger({ dayKey: DAY_KEY, attemptsToday: 0 }));
    assert.equal(directWrite.ok, true);
  });
});

test("autoUpgradeFlowers：未设=旧路径原样；0/unknown/guard/缺配置分派正确", async () => {
  await withTempDir(async (dir) => {
    const statePath = path.join(dir, "guard.json");
    const config = makeConfig();
    const sync = makeSync();
    const state = createAutomationState();

    const legacy = makeMockWs();
    const legacyRun = await withEnv({ AUTO_HANDLE_FLOWER_UPGRADE: undefined }, () => captureLogs(() => autoUpgradeFlowers(
      legacy.ws, "test-token", sync,
      { cycle: 1, flowerLevelConfig: config, flowerUpgradeGuardStatePath: statePath, nowMs: NOW },
      state,
    )));
    assert.equal(legacy.calls.length, 1);
    assert.deepEqual(legacy.calls[0].args, { flowerId: 23002 });
    assert.equal(legacyRun.result.upgradedCount, 1);
    assert.equal(fs.existsSync(statePath), false, "旧路径不得触碰新账本");
    assert.ok(legacyRun.logs.some((entry) => entry.step === "flowerUpgrade" && entry.guard === undefined));

    const disabled = makeMockWs();
    const disabledRun = await withEnv({ AUTO_HANDLE_FLOWER_UPGRADE: "0" }, () => captureLogs(() => autoUpgradeFlowers(
      disabled.ws, "test-token", sync, { cycle: 2, flowerLevelConfig: config }, state,
    )));
    assert.equal(disabled.calls.length, 0);
    assert.equal(disabledRun.result.upgradedCount, 0);
    assert.ok(disabledRun.logs.some((entry) => entry.step === "flowerUpgradeSkip" && entry.reason === "disabled"));

    const unknown = makeMockWs();
    const unknownRun = await withEnv({ AUTO_HANDLE_FLOWER_UPGRADE: "yes" }, () => captureLogs(() => autoUpgradeFlowers(
      unknown.ws, "test-token", sync,
      { cycle: 3, flowerLevelConfig: config, flowerUpgradeGuardStatePath: statePath, nowMs: NOW },
      state,
    )));
    assert.equal(unknown.calls.length, 0, "未知总开关必须 fail-closed，不得走旧升级");
    assert.equal(unknownRun.result.upgradedCount, 0);
    assert.ok(unknownRun.logs.some((entry) => entry.step === "flowerUpgradeSkip" && entry.reason === "unknown-mode"));
    assert.equal(fs.existsSync(statePath), false);

    const guardEmpty = makeMockWs();
    const guardEmptyRun = await withEnv({
      AUTO_HANDLE_FLOWER_UPGRADE: "guard",
      FLOWER_UPGRADE_GUARD_WHITELIST: "",
    }, () => captureLogs(() => autoUpgradeFlowers(
      guardEmpty.ws, "test-token", sync,
      { cycle: 4, flowerLevelConfig: config, flowerUpgradeGuardStatePath: statePath, nowMs: NOW },
      state,
    )));
    assert.equal(guardEmpty.calls.length, 0);
    assert.equal(guardEmptyRun.result.upgradedCount, 0);
    assert.ok(guardEmptyRun.logs.some((entry) => entry.step === "flowerUpgradeGuardSkip" && entry.reason === "whitelist-empty"));
    assert.equal(fs.existsSync(statePath), false);

    const guardBadConfig = makeMockWs();
    const guardBadRun = await withEnv({
      AUTO_HANDLE_FLOWER_UPGRADE: "guard",
      FLOWER_UPGRADE_GUARD_WHITELIST: "23002",
      FLOWER_UPGRADE_GUARD_MAX_PAYBACK_DAYS: "abc",
    }, () => captureLogs(() => autoUpgradeFlowers(
      guardBadConfig.ws, "test-token", sync,
      { cycle: 5, flowerLevelConfig: config, flowerUpgradeGuardStatePath: statePath, nowMs: NOW },
      state,
    )));
    assert.equal(guardBadConfig.calls.length, 0);
    assert.ok(guardBadRun.logs.some((entry) => entry.step === "flowerUpgradeGuardSkip" && entry.reason === "guard-config-invalid"));
    assert.equal(fs.existsSync(statePath), false);
  });
});

test("autoUpgradeFlowers guard 路径：恰好一次请求、两阶段落盘、重复/失败/未知/pending 不重发", async () => {
  await withTempDir(async (dir) => {
    const statePath = path.join(dir, "guard.json");
    const config = makeConfig();
    const state = createAutomationState();
    const guardEnv = {
      AUTO_HANDLE_FLOWER_UPGRADE: "guard",
      FLOWER_UPGRADE_GUARD_WHITELIST: "23002",
    };
    await withEnv(guardEnv, async () => {
      const mock = makeMockWs((iface) => {
        if (iface === "gs.cultivate.upgrade") return {};
        if (iface === "gs.usr.lazySync") return { v: upgradeVerifiedSync() };
        throw new Error(`unexpected iface ${iface}`);
      });
      const first = await captureLogs(() => autoUpgradeFlowers(
        mock.ws, "test-token", makeSync(),
        { cycle: 1, flowerLevelConfig: config, flowerUpgradeGuardStatePath: statePath, nowMs: NOW },
        state,
      ));
      assert.equal(mock.calls.length, 2);
      assert.deepEqual(mock.calls[0], { iface: "gs.cultivate.upgrade", args: { flowerId: 23002 }, token: "test-token" });
      assert.equal(mock.calls[1].iface, "gs.usr.lazySync");
      assert.equal(first.result.upgradedCount, 1);
      assert.equal(first.result.failedCount, 0);
      assert.deepEqual(first.result.actions, [{ flowerId: 23002, lvl: 9 }]);
      assert.ok(first.logs.some((entry) => entry.step === "flowerUpgrade" && entry.guard === true));
      assert.equal(first.result.syncValue.cultivateTot.cultivateMap["23002"].lvl, 10);
      const evidenceLog = first.logs.find((entry) => entry.step === "flowerUpgradeGuardEvidence");
      assert.equal(evidenceLog?.beforeLevel, 9);
      assert.equal(evidenceLog?.afterLevel, 10);
      assert.equal(evidenceLog?.beforeGold, 27325);
      assert.equal(evidenceLog?.afterGold, 20125);
      assert.equal(evidenceLog?.beforeEssence, 130);
      assert.equal(evidenceLog?.afterEssence, 10);
      let ledger = readFlowerUpgradeGuardLedger(statePath, { nowMs: NOW });
      assert.equal(ledger.ok, true);
      assert.equal(ledger.state.dayKey, DAY_KEY);
      assert.equal(ledger.state.attemptsToday, 1);
      assert.equal(ledger.state.goldSpentToday, 7200);
      assert.equal(ledger.state.pending.phase, "confirmed");
      assert.equal(ledger.state.pending.flowerId, 23002);
      assert.equal(ledger.state.pending.lvl, 9);
      assert.equal(ledger.state.pending.gldCost, 7200);
      assert.equal(ledger.state.pending.eliteId, 22002);
      assert.equal(ledger.state.pending.eliteCost, 120);
      assert.equal(ledger.state.pending.fingerprint, "23002:9:7200:22002:120:130");
      assert.equal(typeof ledger.state.pending.at, "string");
      assert.equal(ledger.state.pending.settledAt != null, true);

      // 同日重复触发：不重复发请求。
      const second = await captureLogs(() => autoUpgradeFlowers(
        mock.ws, "test-token", makeSync(),
        { cycle: 2, flowerLevelConfig: config, flowerUpgradeGuardStatePath: statePath, nowMs: NOW },
        state,
      ));
      assert.equal(mock.calls.length, 2, "重复触发不得再发请求");
      assert.equal(second.result.upgradedCount, 0);
      assert.ok(second.logs.some((entry) => entry.step === "flowerUpgradeGuardSkip" && entry.reason === "daily-limit"));
      ledger = readFlowerUpgradeGuardLedger(statePath, { nowMs: NOW });
      assert.equal(ledger.state.attemptsToday, 1);
      assert.equal(ledger.state.goldSpentToday, 7200);

      // 跨日：账本清零后同条件可再尝试一次。
      const nextDay = await captureLogs(() => autoUpgradeFlowers(
        mock.ws, "test-token", makeSync(),
        { cycle: 3, flowerLevelConfig: config, flowerUpgradeGuardStatePath: statePath, nowMs: NEXT_DAY },
        state,
      ));
      assert.equal(mock.calls.length, 4);
      assert.equal(nextDay.result.upgradedCount, 1);
      ledger = readFlowerUpgradeGuardLedger(statePath, { nowMs: NEXT_DAY });
      assert.equal(ledger.state.dayKey, "2026-12-25");
      assert.equal(ledger.state.attemptsToday, 1);
      assert.equal(ledger.state.goldSpentToday, 7200);
    });

    // 失败：仍占额度且 pending=failed，当天不重试。
    await withEnv(guardEnv, async () => {
      const failPath = path.join(dir, "guard-fail.json");
      const mock = makeMockWs(() => ({ m: "upgrade rejected" }));
      const run = await captureLogs(() => autoUpgradeFlowers(
        mock.ws, "test-token", makeSync(),
        { cycle: 1, flowerLevelConfig: config, flowerUpgradeGuardStatePath: failPath, nowMs: NOW },
        state,
      ));
      assert.equal(mock.calls.length, 1);
      assert.equal(run.result.failedCount, 1);
      assert.equal(run.result.upgradedCount, 0);
      assert.equal(run.result.failedActions.length, 1);
      let ledger = readFlowerUpgradeGuardLedger(failPath, { nowMs: NOW });
      assert.equal(ledger.state.pending.phase, "failed");
      assert.equal(ledger.state.attemptsToday, 1);
      assert.equal(ledger.state.goldSpentToday, 7200);
      const retry = await captureLogs(() => autoUpgradeFlowers(
        mock.ws, "test-token", makeSync(),
        { cycle: 2, flowerLevelConfig: config, flowerUpgradeGuardStatePath: failPath, nowMs: NOW },
        state,
      ));
      assert.equal(mock.calls.length, 1, "失败当天不得重试");
      assert.ok(retry.logs.some((entry) => entry.step === "flowerUpgradeGuardSkip" && entry.reason === "pending-exists"));
      ledger = readFlowerUpgradeGuardLedger(failPath, { nowMs: NOW });
      assert.equal(ledger.state.pending.phase, "failed");
    });

    // 异常/未知结果：pending=unknown 阻塞当天，异常不外抛。
    await withEnv(guardEnv, async () => {
      const unknownPath = path.join(dir, "guard-unknown.json");
      const mock = makeMockWs(() => { throw new Error("socket closed"); });
      const run = await captureLogs(() => autoUpgradeFlowers(
        mock.ws, "test-token", makeSync(),
        { cycle: 1, flowerLevelConfig: config, flowerUpgradeGuardStatePath: unknownPath, nowMs: NOW },
        state,
      ));
      assert.equal(mock.calls.length, 1);
      assert.equal(run.result.upgradedCount, 0);
      let ledger = readFlowerUpgradeGuardLedger(unknownPath, { nowMs: NOW });
      assert.equal(ledger.state.pending.phase, "unknown");
      const retry = await captureLogs(() => autoUpgradeFlowers(
        mock.ws, "test-token", makeSync(),
        { cycle: 2, flowerLevelConfig: config, flowerUpgradeGuardStatePath: unknownPath, nowMs: NOW },
        state,
      ));
      assert.equal(mock.calls.length, 1);
      assert.ok(retry.logs.some((entry) => entry.step === "flowerUpgradeGuardSkip" && entry.reason === "pending-exists"));
      ledger = readFlowerUpgradeGuardLedger(unknownPath, { nowMs: NOW });
      assert.equal(ledger.state.pending.phase, "unknown");
    });
  });
});

test("autoUpgradeFlowers guard：成功壳无状态证据→只读回读一次仍无变化则 unknown 阻断且不重发", async () => {
  await withTempDir(async (dir) => {
    const statePath = path.join(dir, "guard-no-evidence.json");
    const config = makeConfig();
    const state = createAutomationState();
    const mock = makeMockWs((iface) => {
      if (iface === "gs.cultivate.upgrade") return {};
      if (iface === "gs.usr.lazySync") return { v: makeSync() };
      throw new Error(`unexpected iface ${iface}`);
    });
    await withEnv({ AUTO_HANDLE_FLOWER_UPGRADE: "guard", FLOWER_UPGRADE_GUARD_WHITELIST: "23002" }, async () => {
      const run = await captureLogs(() => autoUpgradeFlowers(
        mock.ws, "test-token", makeSync(),
        { cycle: 1, flowerLevelConfig: config, flowerUpgradeGuardStatePath: statePath, nowMs: NOW },
        state,
      ));
      assert.equal(run.result.upgradedCount, 0);
      assert.equal(run.result.actions.length, 0);
      assert.equal(mock.calls.filter((call) => call.iface === "gs.cultivate.upgrade").length, 1);
      assert.equal(mock.calls.filter((call) => call.iface === "gs.usr.lazySync").length, 1);
      assert.equal(run.logs.some((entry) => entry.step === "flowerUpgrade" && entry.guard === true), false);
      assert.ok(run.logs.some((entry) => entry.step === "flowerUpgradeGuardEvidence" && entry.confirmed === false));
      let ledger = readFlowerUpgradeGuardLedger(statePath, { nowMs: NOW });
      assert.equal(ledger.state.attemptsToday, 1);
      assert.equal(ledger.state.goldSpentToday, 7200);
      assert.equal(ledger.state.pending.phase, "unknown");
      assert.equal(ledger.state.pending.error, "confirmation-inconclusive");
      const retry = await captureLogs(() => autoUpgradeFlowers(
        mock.ws, "test-token", makeSync(),
        { cycle: 2, flowerLevelConfig: config, flowerUpgradeGuardStatePath: statePath, nowMs: NOW },
        state,
      ));
      assert.equal(mock.calls.length, 2, "unknown 当天不得重试或补发升级");
      assert.equal(retry.result.upgradedCount, 0);
      assert.ok(retry.logs.some((entry) => entry.step === "flowerUpgradeGuardSkip" && entry.reason === "pending-exists"));
      ledger = readFlowerUpgradeGuardLedger(statePath, { nowMs: NOW });
      assert.equal(ledger.state.pending.phase, "unknown");
    });
  });
});

test("autoUpgradeFlowers guard：成功壳后只读刷新失败→unknown 阻断，不把失败当成功", async () => {
  await withTempDir(async (dir) => {
    const statePath = path.join(dir, "guard-readback-fail.json");
    const config = makeConfig();
    const state = createAutomationState();
    const mock = makeMockWs((iface) => {
      if (iface === "gs.cultivate.upgrade") return {};
      if (iface === "gs.usr.lazySync") throw new Error("readback failed");
      throw new Error(`unexpected iface ${iface}`);
    });
    await withEnv({ AUTO_HANDLE_FLOWER_UPGRADE: "guard", FLOWER_UPGRADE_GUARD_WHITELIST: "23002" }, async () => {
      const run = await captureLogs(() => autoUpgradeFlowers(
        mock.ws, "test-token", makeSync(),
        { cycle: 1, flowerLevelConfig: config, flowerUpgradeGuardStatePath: statePath, nowMs: NOW },
        state,
      ));
      assert.equal(run.result.upgradedCount, 0);
      assert.equal(mock.calls.length, 2);
      assert.equal(mock.calls.filter((call) => call.iface === "gs.cultivate.upgrade").length, 1);
      const ledger = readFlowerUpgradeGuardLedger(statePath, { nowMs: NOW });
      assert.equal(ledger.state.pending.phase, "unknown");
      assert.equal(ledger.state.pending.error, "confirmation-inconclusive");
      assert.equal(ledger.state.attemptsToday, 1);
    });
  });
});

test("autoUpgradeFlowers guard：仅金币/精华扣减可确认并记录实际证据，等级未变不伪造", async () => {
  await withTempDir(async (dir) => {
    const statePath = path.join(dir, "guard-cost-only.json");
    const config = makeConfig();
    const state = createAutomationState();
    const mock = makeMockWs((iface) => {
      if (iface === "gs.cultivate.upgrade") return {};
      if (iface === "gs.usr.lazySync") return { v: upgradeVerifiedSync({ lvl: 9 }) };
      throw new Error(`unexpected iface ${iface}`);
    });
    await withEnv({ AUTO_HANDLE_FLOWER_UPGRADE: "guard", FLOWER_UPGRADE_GUARD_WHITELIST: "23002" }, async () => {
      const run = await captureLogs(() => autoUpgradeFlowers(
        mock.ws, "test-token", makeSync(),
        { cycle: 1, flowerLevelConfig: config, flowerUpgradeGuardStatePath: statePath, nowMs: NOW },
        state,
      ));
      assert.equal(run.result.upgradedCount, 1);
      const evidenceLog = run.logs.find((entry) => entry.step === "flowerUpgradeGuardEvidence");
      assert.equal(evidenceLog?.confirmed, true);
      assert.equal(evidenceLog?.levelRaised, false);
      assert.equal(evidenceLog?.beforeLevel, 9);
      assert.equal(evidenceLog?.afterLevel, 9);
      assert.equal(evidenceLog?.goldSpent, 7200);
      assert.equal(evidenceLog?.essenceSpent, 120);
    });
  });
});

test("autoUpgradeFlowers guard：仅目标花等级上升也可确认，不伪造金额变化", async () => {
  await withTempDir(async (dir) => {
    const statePath = path.join(dir, "guard-level-only.json");
    const config = makeConfig();
    const state = createAutomationState();
    const mock = makeMockWs((iface) => {
      if (iface === "gs.cultivate.upgrade") return {};
      if (iface === "gs.usr.lazySync") {
        return { v: upgradeVerifiedSync({ lvl: 10, gld: 27325, essence: 130 }) };
      }
      throw new Error(`unexpected iface ${iface}`);
    });
    await withEnv({ AUTO_HANDLE_FLOWER_UPGRADE: "guard", FLOWER_UPGRADE_GUARD_WHITELIST: "23002" }, async () => {
      const run = await captureLogs(() => autoUpgradeFlowers(
        mock.ws, "test-token", makeSync(),
        { cycle: 1, flowerLevelConfig: config, flowerUpgradeGuardStatePath: statePath, nowMs: NOW },
        state,
      ));
      assert.equal(run.result.upgradedCount, 1);
      const evidenceLog = run.logs.find((entry) => entry.step === "flowerUpgradeGuardEvidence");
      assert.equal(evidenceLog?.confirmed, true);
      assert.equal(evidenceLog?.levelRaised, true);
      assert.equal(evidenceLog?.beforeLevel, 9);
      assert.equal(evidenceLog?.afterLevel, 10);
      assert.equal(evidenceLog?.goldSpent, 0);
      assert.equal(evidenceLog?.essenceSpent, 0);
    });
  });
});

test("autoUpgradeFlowers guard：升级响应自带新状态不可单独作证，只读回读仍旧状态时保持 unknown", async () => {
  await withTempDir(async (dir) => {
    const statePath = path.join(dir, "guard-response-not-trusted.json");
    const config = makeConfig();
    const state = createAutomationState();
    const mock = makeMockWs((iface) => {
      if (iface === "gs.cultivate.upgrade") return { v: upgradeVerifiedSync() };
      if (iface === "gs.usr.lazySync") return { v: makeSync() };
      throw new Error(`unexpected iface ${iface}`);
    });
    await withEnv({ AUTO_HANDLE_FLOWER_UPGRADE: "guard", FLOWER_UPGRADE_GUARD_WHITELIST: "23002" }, async () => {
      const run = await captureLogs(() => autoUpgradeFlowers(
        mock.ws, "test-token", makeSync(),
        { cycle: 1, flowerLevelConfig: config, flowerUpgradeGuardStatePath: statePath, nowMs: NOW },
        state,
      ));
      assert.equal(run.result.upgradedCount, 0);
      assert.equal(mock.calls.filter((call) => call.iface === "gs.usr.lazySync").length, 1);
      const ledger = readFlowerUpgradeGuardLedger(statePath, { nowMs: NOW });
      assert.equal(ledger.state.pending.phase, "unknown");
      assert.equal(ledger.state.pending.error, "confirmation-inconclusive");
    });
  });
});

test("autoUpgradeFlowers guard 路径：两阶段落盘后崩溃/残留不重发，缺路径/坏账本/缺行/白名单不命中均零请求", async () => {
  await withTempDir(async (dir) => {
    const config = makeConfig();
    const state = createAutomationState();
    const guardEnv = {
      AUTO_HANDLE_FLOWER_UPGRADE: "guard",
      FLOWER_UPGRADE_GUARD_WHITELIST: "23002",
    };
    await withEnv(guardEnv, async () => {
      // 模拟「请求前已落盘 pending/in-flight 后进程崩溃」：新调用只读账本发现残留，绝不再发。
      const crashPath = path.join(dir, "guard-crash.json");
      const decision = evalGuard();
      const prepared = prepareFlowerUpgradeGuardAttempt({ statePath: crashPath, state: makeLedger(), decision, nowMs: NOW });
      assert.equal(prepared.ok, true);
      const onDisk = JSON.parse(fs.readFileSync(crashPath, "utf8"));
      assert.equal(onDisk.pending.phase, "in-flight");
      assert.equal(onDisk.attemptsToday, 1);
      assert.equal(onDisk.goldSpentToday, 7200);
      const mock = makeMockWs();
      const recovered = await captureLogs(() => autoUpgradeFlowers(
        mock.ws, "test-token", makeSync(),
        { cycle: 1, flowerLevelConfig: config, flowerUpgradeGuardStatePath: crashPath, nowMs: NOW },
        state,
      ));
      assert.equal(mock.calls.length, 0, "残留 pending 当天不重发");
      assert.equal(recovered.result.upgradedCount, 0);
      assert.ok(recovered.logs.some((entry) => entry.step === "flowerUpgradeGuardSkip" && entry.reason === "pending-exists"));
      assert.equal(JSON.parse(fs.readFileSync(crashPath, "utf8")).pending.phase, "in-flight");

      // 缺少状态文件路径：零请求。
      const noPathMock = makeMockWs();
      const noPath = await captureLogs(() => autoUpgradeFlowers(
        noPathMock.ws, "test-token", makeSync(),
        { cycle: 1, flowerLevelConfig: config, nowMs: NOW },
        state,
      ));
      assert.equal(noPathMock.calls.length, 0);
      assert.ok(noPath.logs.some((entry) => entry.step === "flowerUpgradeGuardSkip" && entry.reason === "state-path-unavailable"));

      // 账本损坏：零请求。
      const corruptPath = path.join(dir, "guard-corrupt.json");
      fs.writeFileSync(corruptPath, "{broken", "utf8");
      const corruptMock = makeMockWs();
      const corrupt = await captureLogs(() => autoUpgradeFlowers(
        corruptMock.ws, "test-token", makeSync(),
        { cycle: 1, flowerLevelConfig: config, flowerUpgradeGuardStatePath: corruptPath, nowMs: NOW },
        state,
      ));
      assert.equal(corruptMock.calls.length, 0);
      assert.ok(corrupt.logs.some((entry) => entry.step === "flowerUpgradeGuardSkip" && entry.reason === "state-json-invalid"));

      // 下一级配置行缺失：候选仍被旧函数给出（通用回退），守卫必须拒绝。
      const missingRowPath = path.join(dir, "guard-missing-row.json");
      const missingRowConfig = makeConfig({ rows: [
        { id: 2300209, cropGets: 2, frequencys: 3, cd: 83, gldCost: 7200, lvlUpCost: [22002, 120] },
      ] });
      const missingRowMock = makeMockWs();
      const missingRow = await captureLogs(() => autoUpgradeFlowers(
        missingRowMock.ws, "test-token", makeSync(),
        { cycle: 1, flowerLevelConfig: missingRowConfig, flowerUpgradeGuardStatePath: missingRowPath, nowMs: NOW },
        state,
      ));
      assert.equal(missingRowMock.calls.length, 0);
      const missingLog = missingRow.logs.find((entry) => entry.step === "flowerUpgradeGuardSkip");
      assert.equal(missingLog?.reason, "no-eligible-candidate");
      assert.ok(missingLog?.rejections.some((entry) => entry.reason === "missing-level-row"));
      assert.equal(fs.existsSync(missingRowPath), false);
    });

    // 白名单不命中：零请求。
    await withEnv({ AUTO_HANDLE_FLOWER_UPGRADE: "guard", FLOWER_UPGRADE_GUARD_WHITELIST: "23001" }, async () => {
      const missMock = makeMockWs();
      const miss = await captureLogs(() => autoUpgradeFlowers(
        missMock.ws, "test-token", makeSync(),
        { cycle: 1, flowerLevelConfig: config, flowerUpgradeGuardStatePath: path.join(dir, "guard-miss.json"), nowMs: NOW },
        state,
      ));
      assert.equal(missMock.calls.length, 0);
      const log = miss.logs.find((entry) => entry.step === "flowerUpgradeGuardSkip");
      assert.equal(log?.reason, "no-eligible-candidate");
      assert.ok(log?.rejections.some((entry) => entry.reason === "whitelist-miss"));
      assert.equal(fs.existsSync(path.join(dir, "guard-miss.json")), false);
    });
  });
});

test("runFlowerUpgradeOnly：默认关/白名单空/非 guard 全部零请求；allow 恰好发一次指定接口", async () => {
  await withTempDir(async (dir) => {
    const statePath = path.join(dir, "guard.json");
    const baseEnv = {
      AUTO_HANDLE_FLOWER_UPGRADE: "guard",
      FLOWER_UPGRADE_GUARD_WHITELIST: "23002",
    };
    const makeRequest = (response) => {
      const calls = [];
      const request = async (iface, args, message) => {
        calls.push({ iface, args, message });
        if (response instanceof Error) throw response;
        return typeof response === "function" ? response(iface, args, message) : response;
      };
      return { calls, request };
    };
    const noopLog = () => {};

    const empty = makeRequest({ value: {} });
    const emptyResult = await runFlowerUpgradeOnly({
      syncValue: makeSync(), config: makeConfig(), guardConfig: undefined,
      request: empty.request, statePath, nowMs: NOW,
      env: { AUTO_HANDLE_FLOWER_UPGRADE: "guard" }, log: noopLog,
      flowerLevelConfig: makeConfig(),
    });
    assert.equal(emptyResult.phase, "blocked");
    assert.equal(emptyResult.reason, "whitelist-empty");
    assert.equal(emptyResult.requestAttempted, false);
    assert.equal(empty.calls.length, 0);
    assert.equal(fs.existsSync(statePath), false);

    for (const env of [
      {},
      { AUTO_HANDLE_FLOWER_UPGRADE: "0", FLOWER_UPGRADE_GUARD_WHITELIST: "23002" },
      { AUTO_HANDLE_FLOWER_UPGRADE: "yes", FLOWER_UPGRADE_GUARD_WHITELIST: "23002" },
    ]) {
      const mock = makeRequest({ value: {} });
      const result = await runFlowerUpgradeOnly({
        syncValue: makeSync(), request: mock.request, statePath: path.join(dir, "never.json"),
        nowMs: NOW, env, flowerLevelConfig: makeConfig(), log: noopLog,
      });
      assert.equal(result.phase, "blocked");
      assert.equal(result.reason, "guard-mode-not-enabled");
      assert.equal(mock.calls.length, 0);
      assert.equal(fs.existsSync(path.join(dir, "never.json")), false);
    }

    const missingPath = makeRequest({ value: {} });
    const missingPathResult = await runFlowerUpgradeOnly({
      syncValue: makeSync(), request: missingPath.request, statePath: null,
      nowMs: NOW, env: baseEnv, flowerLevelConfig: makeConfig(), log: noopLog,
    });
    assert.equal(missingPathResult.reason, "state-path-unavailable");
    assert.equal(missingPath.calls.length, 0);

    // 无权威 after 证据：成功壳只落 unknown（占额度、pending 阻断），但仍恰好 1 次 gs.cultivate.upgrade {flowerId:23002}，日志/输出仅白名单字段。
    const okRequest = makeRequest({ value: {} });
    const logged = [];
    const ok = await runFlowerUpgradeOnly({
      syncValue: makeSync(), request: okRequest.request, statePath, profileId: "cycle-test-account",
      nowMs: NOW, env: baseEnv, flowerLevelConfig: makeConfig(), log: (entry) => logged.push(entry),
    });
    assert.equal(ok.phase, "unknown");
    assert.equal(ok.errorKind, "confirmation-inconclusive");
    assert.equal(ok.requestAttempted, true);
    assert.equal(ok.iface, "gs.cultivate.upgrade");
    assert.equal(ok.flowerId, 23002);
    assert.equal(ok.lvl, 9);
    assert.equal(ok.gldCost, 7200);
    assert.equal(ok.eliteId, 22002);
    assert.equal(ok.eliteCost, 120);
    assert.equal(ok.attemptsToday, 1);
    assert.equal(ok.goldSpentToday, 7200);
    assert.equal(ok.pendingPhase, "unknown");
    assert.equal(ok.ledgerSettled, true);
    assert.equal(okRequest.calls.length, 1);
    assert.deepEqual(okRequest.calls[0], {
      iface: "gs.cultivate.upgrade", args: { flowerId: 23002 }, message: "gs.cultivate.upgrade",
    });
    const allowedKeys = new Set([
      "step", "autoOnly", "at", "requestAttempted", "phase", "reason", "errors", "rejections",
      "iface", "flowerId", "lvl", "gldCost", "eliteId", "eliteCost",
      "attemptsToday", "goldSpentToday", "pendingPhase", "ledgerSettled", "errorKind",
      "readbackAttempted", "readbackOk", "evidence",
    ]);
    assert.deepEqual(Object.keys(ok).filter((key) => !allowedKeys.has(key)), []);
    const serialized = JSON.stringify(ok) + JSON.stringify(logged);
    assert.equal(serialized.includes("cultivateTot"), false);
    assert.equal(serialized.includes("usrTot"), false);
    assert.equal(serialized.includes("test-token"), false);
    let ledger = readFlowerUpgradeGuardLedger(statePath, { nowMs: NOW });
    assert.equal(ledger.state.pending.phase, "unknown");
    assert.equal(ledger.state.pending.error, "confirmation-inconclusive");
    assert.equal(ledger.state.attemptsToday, 1);
    assert.equal(ledger.state.goldSpentToday, 7200);

    // 同日重复：零请求，unknown pending 阻断（pending-exists）。
    const again = makeRequest({ value: {} });
    const againResult = await runFlowerUpgradeOnly({
      syncValue: makeSync(), request: again.request, statePath, nowMs: NOW, env: baseEnv,
      flowerLevelConfig: makeConfig(), log: noopLog,
    });
    assert.equal(again.calls.length, 0);
    assert.equal(againResult.phase, "blocked");
    assert.equal(againResult.reason, "pending-exists");

    // 种子 pending 残留 / 坏账本：零请求。
    const pendingPath = path.join(dir, "pending.json");
    writeFlowerUpgradeGuardLedger(pendingPath, {
      ...makeLedger(),
      pending: {
        flowerId: 23002, lvl: 9, gldCost: 7200, eliteId: 22002, eliteCost: 120,
        fingerprint: "f", at: new Date(NOW).toISOString(), phase: "in-flight",
      },
    });
    const pendingReq = makeRequest({ value: {} });
    const pendingResult = await runFlowerUpgradeOnly({
      syncValue: makeSync(), request: pendingReq.request, statePath: pendingPath, nowMs: NOW, env: baseEnv,
      flowerLevelConfig: makeConfig(), log: noopLog,
    });
    assert.equal(pendingResult.reason, "pending-exists");
    assert.equal(pendingReq.calls.length, 0);
    const corruptPath = path.join(dir, "corrupt.json");
    fs.writeFileSync(corruptPath, "not-json", "utf8");
    const corruptReq = makeRequest({ value: {} });
    const corruptResult = await runFlowerUpgradeOnly({
      syncValue: makeSync(), request: corruptReq.request, statePath: corruptPath, nowMs: NOW, env: baseEnv,
      flowerLevelConfig: makeConfig(), log: noopLog,
    });
    assert.equal(corruptResult.reason, "state-json-invalid");
    assert.equal(corruptReq.calls.length, 0);
  });
});

test("runFlowerUpgradeOnly：无权威 after 证据的成功壳一律 unknown，响应自带新状态也不单独作证", async () => {
  await withTempDir(async (dir) => {
    const env = { AUTO_HANDLE_FLOWER_UPGRADE: "guard", FLOWER_UPGRADE_GUARD_WHITELIST: "23002" };
    const noopLog = () => {};
    const cases = [
      ["bare-empty-object", {}],
      ["value-empty-object", { value: {} }],
      ["response-state-not-authoritative", { value: upgradeVerifiedSync(), requestStartedAtMs: NOW, responseAtMs: NOW + 1 }],
      ["response-state-with-costs", { value: upgradeVerifiedSync({ lvl: 10, gld: 20125, essence: 10 }), requestStartedAtMs: NOW, responseAtMs: NOW + 1 }],
    ];
    for (const [label, response] of cases) {
      const statePath = path.join(dir, `no-evidence-${label}.json`);
      const req = { calls: 0, request: async () => { req.calls += 1; return response; } };
      const result = await runFlowerUpgradeOnly({
        syncValue: makeSync(), request: req.request, statePath, nowMs: NOW,
        env, flowerLevelConfig: makeConfig(), log: noopLog,
      });
      assert.equal(result.phase, "unknown", label);
      assert.equal(result.errorKind, "confirmation-inconclusive", label);
      assert.equal(result.pendingPhase, "unknown", label);
      assert.equal(result.requestAttempted, true, label);
      assert.equal(result.attemptsToday, 1, label);
      assert.equal(result.goldSpentToday, 7200, label);
      assert.equal(req.calls, 1, label);
      assert.equal(JSON.stringify(result).includes("cultivateTot"), false, label);
      const ledger = readFlowerUpgradeGuardLedger(statePath, { nowMs: NOW });
      assert.equal(ledger.state.pending.phase, "unknown", label);
      assert.equal(ledger.state.pending.error, "confirmation-inconclusive", label);
      const retry = { calls: 0, request: async () => { retry.calls += 1; return { value: {} }; } };
      const again = await runFlowerUpgradeOnly({
        syncValue: makeSync(), request: retry.request, statePath, nowMs: NOW,
        env, flowerLevelConfig: makeConfig(), log: noopLog,
      });
      assert.equal(again.phase, "blocked", label);
      assert.equal(again.reason, "pending-exists", label);
      assert.equal(retry.calls, 0, label);
    }
    for (const phase of ["pending", "in-flight"]) {
      const statePath = path.join(dir, `blocking-${phase}.json`);
      writeFlowerUpgradeGuardLedger(statePath, {
        ...makeLedger(),
        pending: {
          flowerId: 23002, lvl: 9, gldCost: 7200, eliteId: 22002, eliteCost: 120,
          fingerprint: "f", at: new Date(NOW).toISOString(), phase,
        },
      });
      const req = { calls: 0, request: async () => { req.calls += 1; return { value: {} }; } };
      const result = await runFlowerUpgradeOnly({
        syncValue: makeSync(), request: req.request, statePath, nowMs: NOW,
        env, flowerLevelConfig: makeConfig(), log: noopLog,
      });
      assert.equal(result.phase, "blocked", phase);
      assert.equal(result.reason, "pending-exists", phase);
      assert.equal(req.calls, 0, phase);
    }
  });
});
test("runFlowerUpgradeOnly：业务拒绝=失败、异常=未知，均占当日额度且零重发；不增产则零请求", async () => {
  await withTempDir(async (dir) => {
    const env = { AUTO_HANDLE_FLOWER_UPGRADE: "guard", FLOWER_UPGRADE_GUARD_WHITELIST: "23002" };
    const noopLog = () => {};
    const makeRequest = (response) => {
      const calls = [];
      return {
        calls,
        request: async (iface, args, message) => {
          calls.push({ iface, args, message });
          if (response instanceof Error) throw response;
          return response;
        },
      };
    };

    const failPath = path.join(dir, "fail.json");
    const failReq = makeRequest(Object.assign(new Error("rejected"), { errMsg: { code: 301 } }));
    const failed = await runFlowerUpgradeOnly({
      syncValue: makeSync(), request: failReq.request, statePath: failPath, nowMs: NOW,
      env, flowerLevelConfig: makeConfig(), log: noopLog,
    });
    assert.equal(failed.phase, "failed");
    assert.equal(failed.requestAttempted, true);
    assert.equal(failed.errorKind, "business-rejected");
    assert.equal(failed.pendingPhase, "failed");
    assert.equal(failed.attemptsToday, 1);
    assert.equal(failed.goldSpentToday, 7200);
    assert.equal(failReq.calls.length, 1);
    const failRetryReq = makeRequest({ value: {} });
    const failRetry = await runFlowerUpgradeOnly({
      syncValue: makeSync(), request: failRetryReq.request, statePath: failPath, nowMs: NOW,
      env, flowerLevelConfig: makeConfig(), log: noopLog,
    });
    assert.equal(failRetry.reason, "pending-exists");
    assert.equal(failRetryReq.calls.length, 0);

    const resolvedRejectPath = path.join(dir, "resolved-reject.json");
    const resolvedRejectReq = makeRequest({ errMsg: { code: 301 } });
    const resolvedReject = await runFlowerUpgradeOnly({
      syncValue: makeSync(), request: resolvedRejectReq.request, statePath: resolvedRejectPath, nowMs: NOW,
      env, flowerLevelConfig: makeConfig(), log: noopLog,
    });
    assert.equal(resolvedReject.phase, "failed");
    assert.equal(resolvedReject.errorKind, "business-rejected");
    assert.equal(readFlowerUpgradeGuardLedger(resolvedRejectPath, { nowMs: NOW }).state.pending.phase, "failed");

    const unknownPath = path.join(dir, "unknown.json");
    const unknownReq = makeRequest(new Error("socket closed"));
    const unknown = await runFlowerUpgradeOnly({
      syncValue: makeSync(), request: unknownReq.request, statePath: unknownPath, nowMs: NOW,
      env, flowerLevelConfig: makeConfig(), log: noopLog,
    });
    assert.equal(unknown.phase, "unknown");
    assert.equal(unknown.errorKind, "request-error");
    assert.equal(unknown.pendingPhase, "unknown");
    assert.equal(unknown.attemptsToday, 1);
    assert.equal(unknown.goldSpentToday, 7200);
    const unknownRetryReq = makeRequest({ value: {} });
    const unknownRetry = await runFlowerUpgradeOnly({
      syncValue: makeSync(), request: unknownRetryReq.request, statePath: unknownPath, nowMs: NOW,
      env, flowerLevelConfig: makeConfig(), log: noopLog,
    });
    assert.equal(unknownRetry.reason, "pending-exists");
    assert.equal(unknownRetryReq.calls.length, 0);

    const emptyResponsePath = path.join(dir, "empty-response.json");
    const emptyResponseReq = makeRequest(undefined);
    const emptyResponse = await runFlowerUpgradeOnly({
      syncValue: makeSync(), request: emptyResponseReq.request, statePath: emptyResponsePath, nowMs: NOW,
      env, flowerLevelConfig: makeConfig(), log: noopLog,
    });
    assert.equal(emptyResponse.phase, "unknown");
    assert.equal(emptyResponse.errorKind, "empty-response");
    assert.equal(readFlowerUpgradeGuardLedger(emptyResponsePath, { nowMs: NOW }).state.pending.phase, "unknown");

    // 非增产（只提速）：闸门判定拒绝，零请求、不写账本。
    const noIncrementConfig = makeConfig({ rows: [
      { id: 2300209, cropGets: 2, frequencys: 3, cd: 83, gldCost: 7200, lvlUpCost: [22002, 120] },
      { id: 2300210, cropGets: 2, frequencys: 3, cd: 70, gldCost: 7200, lvlUpCost: [22002, 120] },
    ] });
    const denyPath = path.join(dir, "deny.json");
    const denyReq = makeRequest({ value: {} });
    const denied = await runFlowerUpgradeOnly({
      syncValue: makeSync(), request: denyReq.request, statePath: denyPath, nowMs: NOW,
      env, flowerLevelConfig: noIncrementConfig, log: noopLog,
    });
    assert.equal(denied.phase, "blocked");
    assert.equal(denied.requestAttempted, false);
    assert.equal(denied.reason, "no-eligible-candidate");
    assert.deepEqual(denied.rejections, [{ flowerId: 23002, lvl: 9, reason: "no-increment" }]);
    assert.equal(denyReq.calls.length, 0);
    assert.equal(fs.existsSync(denyPath), false);
  });
});


test("runFlowerUpgradeOnly：成功壳后恰1次权威回读；等级提高/金币扣足/精华扣足分别 confirmed，用尽额度零重发", async () => {
  await withTempDir(async (dir) => {
    const env = { AUTO_HANDLE_FLOWER_UPGRADE: "guard", FLOWER_UPGRADE_GUARD_WHITELIST: "23002" };
    const scenarios = [
      {
        name: "level-raised", payload: upgradeVerifiedSync({ lvl: 10, gld: 27325, essence: 130 }),
        evidence: {
          beforeLevel: 9, afterLevel: 10, levelDelta: 1, levelRaised: true,
          beforeGold: 27325, afterGold: 27325, goldSpent: 0, goldSpentEnough: false,
          beforeEssence: 130, afterEssence: 130, essenceSpent: 0, essenceSpentEnough: false,
          confirmed: true,
        },
      },
      {
        name: "gold-spent-enough", payload: upgradeVerifiedSync({ lvl: 9, gld: 20125, essence: 130 }),
        evidence: {
          beforeLevel: 9, afterLevel: 9, levelDelta: 0, levelRaised: false,
          beforeGold: 27325, afterGold: 20125, goldSpent: 7200, goldSpentEnough: true,
          beforeEssence: 130, afterEssence: 130, essenceSpent: 0, essenceSpentEnough: false,
          confirmed: true,
        },
      },
      {
        name: "essence-spent-enough", payload: upgradeVerifiedSync({ lvl: 9, gld: 27325, essence: 10 }),
        evidence: {
          beforeLevel: 9, afterLevel: 9, levelDelta: 0, levelRaised: false,
          beforeGold: 27325, afterGold: 27325, goldSpent: 0, goldSpentEnough: false,
          beforeEssence: 130, afterEssence: 10, essenceSpent: 120, essenceSpentEnough: true,
          confirmed: true,
        },
      },
    ];
    for (const scenario of scenarios) {
      const statePath = path.join(dir, `only-confirm-${scenario.name}.json`);
      const order = [];
      const upgradeCalls = [];
      const logs = [];
      const request = async (iface, args, message) => {
        order.push("upgrade");
        upgradeCalls.push({ iface, args, message });
        return { value: {} };
      };
      const readback = async () => {
        order.push("lazySync-readback");
        return { authoritativePayload: scenario.payload };
      };
      const result = await runFlowerUpgradeOnly({
        syncValue: makeSync(), request, readback, statePath, nowMs: NOW, env,
        flowerLevelConfig: makeConfig(), log: (entry) => logs.push(entry),
      });
      assert.equal(result.phase, "confirmed", scenario.name);
      assert.equal("errorKind" in result, false, scenario.name);
      assert.equal(result.requestAttempted, true, scenario.name);
      assert.equal(result.pendingPhase, "confirmed", scenario.name);
      assert.equal(result.attemptsToday, 1, scenario.name);
      assert.equal(result.goldSpentToday, 7200, scenario.name);
      assert.equal(result.ledgerSettled, true, scenario.name);
      assert.equal(result.readbackAttempted, true, scenario.name);
      assert.equal(result.readbackOk, true, scenario.name);
      assert.deepEqual(result.evidence, scenario.evidence, scenario.name);
      assert.deepEqual(order, ["upgrade", "lazySync-readback"], scenario.name);
      assert.deepEqual(upgradeCalls, [{
        iface: "gs.cultivate.upgrade", args: { flowerId: 23002 }, message: "gs.cultivate.upgrade",
      }]);
      assert.deepEqual(logs, [result], scenario.name);
      const serialized = JSON.stringify(result) + JSON.stringify(logs);
      assert.equal(serialized.includes("cultivateTot"), false, scenario.name);
      assert.equal(serialized.includes("usrTot"), false, scenario.name);
      assert.equal(serialized.includes("test-token"), false, scenario.name);
      const ledger = readFlowerUpgradeGuardLedger(statePath, { nowMs: NOW });
      assert.equal(ledger.state.pending.phase, "confirmed", scenario.name);
      assert.equal(ledger.state.attemptsToday, 1, scenario.name);
      assert.equal(ledger.state.goldSpentToday, 7200, scenario.name);

      let retryUpgradeCalls = 0;
      let retryReadbackCalls = 0;
      const retry = await runFlowerUpgradeOnly({
        syncValue: makeSync(), statePath, nowMs: NOW, env, flowerLevelConfig: makeConfig(), log: () => {},
        request: async () => { retryUpgradeCalls += 1; return { value: {} }; },
        readback: async () => { retryReadbackCalls += 1; return { authoritativePayload: scenario.payload }; },
      });
      assert.equal(retry.phase, "blocked", scenario.name);
      assert.equal(retry.reason, "daily-limit", scenario.name);
      assert.equal(retry.requestAttempted, false, scenario.name);
      assert.equal(retryUpgradeCalls, 0, scenario.name);
      assert.equal(retryReadbackCalls, 0, scenario.name);
      assert.equal(order.length, 2, scenario.name);
      assert.equal(readFlowerUpgradeGuardLedger(statePath, { nowMs: NOW }).state.attemptsToday, 1, scenario.name);
    }
  });
});

test("runFlowerUpgradeOnly：回读抛错/空/非权威payload/无变化/变化不足一律 unknown 且只回读1次，不拿升级响应状态作证", async () => {
  await withTempDir(async (dir) => {
    const env = { AUTO_HANDLE_FLOWER_UPGRADE: "guard", FLOWER_UPGRADE_GUARD_WHITELIST: "23002" };
    const responseClaimsUpgraded = { value: upgradeVerifiedSync({ lvl: 10, gld: 20125, essence: 10 }) };
    const cases = [
      { label: "throws-timeout", readbackOk: false, readback: async () => {
        throw Object.assign(new Error("simulated-readback-timeout"), { code: "ETIMEDOUT" });
      } },
      { label: "returns-null", readbackOk: false, readback: async () => null },
      { label: "returns-empty-object", readbackOk: false, readback: async () => ({}) },
      { label: "payload-null", readbackOk: false, readback: async () => ({ authoritativePayload: null }) },
      { label: "raw-sync-not-authoritative-payload", readbackOk: false, readback: async () => upgradeVerifiedSync({ lvl: 10, gld: 20125, essence: 10 }) },
      { label: "empty-object-payload", readbackOk: true, readback: async () => ({ authoritativePayload: {} }) },
      { label: "unchanged-state", readbackOk: true, readback: async () => ({ authoritativePayload: upgradeVerifiedSync({ lvl: 9, gld: 27325, essence: 130 }) }) },
      { label: "insufficient-change", readbackOk: true, readback: async () => ({ authoritativePayload: upgradeVerifiedSync({ lvl: 9, gld: 27225, essence: 120 }) }) },
    ];
    for (const c of cases) {
      const statePath = path.join(dir, `only-unknown-${c.label}.json`);
      let upgradeCalls = 0;
      let readbackCalls = 0;
      const result = await runFlowerUpgradeOnly({
        syncValue: makeSync(),
        request: async () => { upgradeCalls += 1; return responseClaimsUpgraded; },
        readback: async () => { readbackCalls += 1; return c.readback(); },
        statePath, nowMs: NOW, env, flowerLevelConfig: makeConfig(), log: () => {},
      });
      assert.equal(result.phase, "unknown", c.label);
      assert.equal(result.errorKind, "confirmation-inconclusive", c.label);
      assert.equal(result.pendingPhase, "unknown", c.label);
      assert.equal(result.attemptsToday, 1, c.label);
      assert.equal(result.goldSpentToday, 7200, c.label);
      assert.equal(result.requestAttempted, true, c.label);
      assert.equal(result.readbackAttempted, true, c.label);
      assert.equal(result.readbackOk, c.readbackOk, c.label);
      assert.equal(result.evidence?.confirmed, false, c.label);
      if (c.label === "insufficient-change") {
        assert.deepEqual(result.evidence, {
          beforeLevel: 9, afterLevel: 9, levelDelta: 0, levelRaised: false,
          beforeGold: 27325, afterGold: 27225, goldSpent: 100, goldSpentEnough: false,
          beforeEssence: 130, afterEssence: 120, essenceSpent: 10, essenceSpentEnough: false,
          confirmed: false,
        });
      }
      assert.equal(upgradeCalls, 1, c.label);
      assert.equal(readbackCalls, 1, c.label);
      const ledger = readFlowerUpgradeGuardLedger(statePath, { nowMs: NOW });
      assert.equal(ledger.state.pending.phase, "unknown", c.label);
      assert.equal(ledger.state.pending.error, "confirmation-inconclusive", c.label);
      assert.equal(ledger.state.attemptsToday, 1, c.label);
      assert.equal(ledger.state.goldSpentToday, 7200, c.label);

      let retryUpgradeCalls = 0;
      let retryReadbackCalls = 0;
      const retry = await runFlowerUpgradeOnly({
        syncValue: makeSync(), statePath, nowMs: NOW, env, flowerLevelConfig: makeConfig(), log: () => {},
        request: async () => { retryUpgradeCalls += 1; return { value: {} }; },
        readback: async () => { retryReadbackCalls += 1; return { authoritativePayload: upgradeVerifiedSync() }; },
      });
      assert.equal(retry.phase, "blocked", c.label);
      assert.equal(retry.reason, "pending-exists", c.label);
      assert.equal(retry.requestAttempted, false, c.label);
      assert.equal(retryUpgradeCalls, 0, c.label);
      assert.equal(retryReadbackCalls, 0, c.label);
      assert.equal(upgradeCalls, 1, c.label);
      assert.equal(readbackCalls, 1, c.label);
    }
  });
});

test("runFlowerUpgradeOnly：业务拒绝/带errMsg抛出=failed，普通异常/空响应=unknown，均零回读且不重发", async () => {
  await withTempDir(async (dir) => {
    const env = { AUTO_HANDLE_FLOWER_UPGRADE: "guard", FLOWER_UPGRADE_GUARD_WHITELIST: "23002" };
    const cases = [
      { label: "resolved-errMsg", phase: "failed", errorKind: "business-rejected", respond: async () => ({ errMsg: { code: 301 } }) },
      { label: "thrown-errMsg", phase: "failed", errorKind: "business-rejected", respond: async () => {
        throw Object.assign(new Error("rejected"), { errMsg: { code: 301 } });
      } },
      { label: "thrown-plain", phase: "unknown", errorKind: "request-error", respond: async () => { throw new Error("socket closed"); } },
      { label: "null-response", phase: "unknown", errorKind: "empty-response", respond: async () => null },
    ];
    for (const c of cases) {
      const statePath = path.join(dir, `only-no-readback-${c.label}.json`);
      let upgradeCalls = 0;
      let readbackCalls = 0;
      const result = await runFlowerUpgradeOnly({
        syncValue: makeSync(),
        request: async () => { upgradeCalls += 1; return c.respond(); },
        readback: async () => { readbackCalls += 1; return { authoritativePayload: upgradeVerifiedSync() }; },
        statePath, nowMs: NOW, env, flowerLevelConfig: makeConfig(), log: () => {},
      });
      assert.equal(result.phase, c.phase, c.label);
      assert.equal(result.errorKind, c.errorKind, c.label);
      assert.equal(result.pendingPhase, c.phase, c.label);
      assert.equal(result.requestAttempted, true, c.label);
      assert.equal(result.attemptsToday, 1, c.label);
      assert.equal(result.goldSpentToday, 7200, c.label);
      assert.equal(result.readbackAttempted, false, c.label);
      assert.equal(result.readbackOk, false, c.label);
      assert.equal(result.evidence, null, c.label);
      assert.equal(upgradeCalls, 1, c.label);
      assert.equal(readbackCalls, 0, c.label);
      const ledger = readFlowerUpgradeGuardLedger(statePath, { nowMs: NOW });
      assert.equal(ledger.state.pending.phase, c.phase, c.label);
      assert.equal(ledger.state.pending.error, c.errorKind, c.label);
      let retryUpgradeCalls = 0;
      let retryReadbackCalls = 0;
      const retry = await runFlowerUpgradeOnly({
        syncValue: makeSync(), statePath, nowMs: NOW, env, flowerLevelConfig: makeConfig(), log: () => {},
        request: async () => { retryUpgradeCalls += 1; return { value: {} }; },
        readback: async () => { retryReadbackCalls += 1; return { authoritativePayload: upgradeVerifiedSync() }; },
      });
      assert.equal(retry.phase, "blocked", c.label);
      assert.equal(retry.reason, "pending-exists", c.label);
      assert.equal(retryUpgradeCalls, 0, c.label);
      assert.equal(retryReadbackCalls, 0, c.label);
    }
  });
});

test("AUTO_ONLY=flower-upgrade 生产接线：成功壳后 readback 注入 refreshLazySync 只读权威回读", () => {
  const src = fs.readFileSync(new URL("./auto-only-entry-line.mjs", import.meta.url), "utf8");
  const start = src.indexOf("export async function runFlowerUpgradeOnlyAutoLoop(");
  assert.ok(start > 0);
  const end = src.indexOf("\n}\n", start);
  assert.ok(end > start);
  const block = src.slice(start, end);
  assert.ok(block.includes("readback: () => refreshLazySync(ws, gsToken, syncValue, \"flowerUpgradeOnlyReadback\", {"));
  assert.ok(block.includes("log: false"));
  assert.ok(block.includes("returnDetails: true"));
  assert.equal(block.includes("gs.usr.lazySync"), false, "只通过 refreshLazySync 间接读回，不新增裸请求");
});
test("AUTO_ONLY=flower-upgrade once 门解析、常规轮拒绝与未知值拒绝", () => {
  assert.doesNotThrow(() => assertAutoOnlyValueKnown({}));
  assert.doesNotThrow(() => assertAutoOnlyValueKnown({ AUTO_ONLY: "flower-upgrade" }));
  assert.doesNotThrow(() => assertAutoOnlyValueKnown({ AUTO_ONLY: "flower-rack" }));
  assert.doesNotThrow(() => assertAutoOnlyValueKnown({ AUTO_ONLY: "pearl" }));
  assert.throws(
    () => assertAutoOnlyValueKnown({ AUTO_ONLY: "flower-upgrade-x" }),
    (error) => error.code === "AUTO_ONLY_UNKNOWN",
  );
  assert.throws(
    () => assertAutoOnlyValueKnown({ AUTO_ONLY: "unknown-gate" }),
    (error) => error.code === "AUTO_ONLY_UNKNOWN",
  );
  assert.doesNotThrow(() => assertRegularGardenCycleAllowed({}));
  assert.throws(
    () => assertRegularGardenCycleAllowed({ AUTO_ONLY: "flower-upgrade" }),
    (error) => error.code === "AUTO_ONLY_FLOWER_UPGRADE_REGULAR_CYCLE_FORBIDDEN",
  );
  assert.throws(
    () => assertRegularGardenCycleAllowed({ AUTO_ONLY: "flower-rack" }),
    (error) => error.code === "AUTO_ONLY_FLOWER_RACK_REGULAR_CYCLE_FORBIDDEN",
  );

  const disabled = { requested: false, enabled: false, reason: null };
  assert.deepEqual(resolveFlowerUpgradeOnlyAutoLoop({}), disabled);
  assert.deepEqual(resolveFlowerUpgradeOnlyAutoLoop({ AUTO_ONLY: "pearl", ACTION: "auto-loop", MAX_CYCLES: "1" }), disabled);
  assert.deepEqual(resolvePearlOnlyAutoLoop({ AUTO_ONLY: "flower-upgrade", ACTION: "auto-loop", MAX_CYCLES: "1" }), disabled);
  assert.deepEqual(resolveMonthFlowerBuyAutoLoop({ AUTO_ONLY: "flower-upgrade", ACTION: "auto-loop", MAX_CYCLES: "1" }), disabled);
  assert.deepEqual(
    resolveFlowerUpgradeOnlyAutoLoop({ AUTO_ONLY: "flower-upgrade", ACTION: "auto-loop", MAX_CYCLES: "1" }),
    { requested: true, enabled: true, reason: "flower-upgrade-single-cycle" },
  );
  for (const badEnv of [
    { AUTO_ONLY: "flower-upgrade", ACTION: "once", MAX_CYCLES: "1" },
    { AUTO_ONLY: "flower-upgrade", ACTION: "auto-loop", MAX_CYCLES: "2" },
    { AUTO_ONLY: "flower-upgrade", ACTION: "auto-loop" },
    { AUTO_ONLY: "flower-upgrade", MAX_CYCLES: "1" },
  ]) {
    assert.throws(
      () => resolveFlowerUpgradeOnlyAutoLoop(badEnv),
      (error) => error.code === "AUTO_ONLY_FLOWER_UPGRADE_UNSAFE" && Array.isArray(error.reasons) && error.reasons.length > 0,
      JSON.stringify(badEnv),
    );
  }
});

test("dryrun 接线：flower-upgrade 在登录后、首条 lazySync 前路由；常规轮复检、契约/经验/打包登记齐全", async () => {
  const src = fs.readFileSync(new URL("./inspect-garden-dryrun.mjs", import.meta.url), "utf8");
  const mainStart = src.indexOf("async function mainInternal(");
  assert.ok(mainStart > 0);
  const mainEnd = src.indexOf("\nasync function ", mainStart + 10);
  const mainSrc = mainEnd > mainStart ? src.slice(mainStart, mainEnd) : src.slice(mainStart);
  const resolverIdx = mainSrc.indexOf("const flowerUpgradeOnlyRoute = resolveFlowerUpgradeOnlyAutoLoop();");
  const loginIdx = mainSrc.indexOf("await openGameWsSession(");
  const routeIdx = mainSrc.indexOf("dispatchAutoOnlyGates(AUTO_ONLY_EARLY_ROUTE_GATES");
  const lazyIdx = mainSrc.indexOf("const lazyRaw = await rawRequest(ws, gsToken, \"gs.usr.lazySync\");");
  assert.ok(resolverIdx > 0, "mainInternal 启动前应解析 flower-upgrade once 门");
  assert.ok(loginIdx > resolverIdx, "路由解析应在登录之前");
  assert.ok(routeIdx > loginIdx, "flower-upgrade 路由应在登录之后");
  assert.ok(lazyIdx > routeIdx, "flower-upgrade 路由应在首条 lazySync 之前");
  const routeBlock = mainSrc.slice(routeIdx, lazyIdx);
  assert.ok(routeBlock.includes("flowerUpgradeOnlyRoute"));
  const gate = AUTO_ONLY_EARLY_ROUTE_GATES.find((entry) => entry.route === "flowerUpgradeOnlyRoute");
  assert.equal(gate?.runner, "runFlowerUpgradeOnlyAutoLoop");
  assert.equal(AUTO_ONLY_EARLY_ROUTE_GATES.at(-3)?.route, "flowerUpgradeOnlyRoute");
  assert.equal(AUTO_ONLY_EARLY_ROUTE_GATES.at(-2)?.route, "achievementScanRoute");
  assert.equal(AUTO_ONLY_EARLY_ROUTE_GATES.at(-2)?.runner, "runAchievementScanAutoLoop");
  assert.equal(AUTO_ONLY_EARLY_ROUTE_GATES.at(-1)?.route, "achievementClaimRoute");
  assert.equal(AUTO_ONLY_EARLY_ROUTE_GATES.at(-1)?.runner, "runAchievementClaimAutoLoop");
  const cycleIdx = src.indexOf("async function runGardenCycle(");
  assert.ok(cycleIdx > 0);
  const cycleHead = src.slice(cycleIdx, cycleIdx + 400);
  assert.ok(cycleHead.includes("assertRegularGardenCycleAllowed()"));
  const readersSrc = fs.readFileSync(new URL("./automation-settings-readers.mjs", import.meta.url), "utf8");
  assert.ok(readersSrc.includes("AUTO_ONLY_FLOWER_UPGRADE_REGULAR_CYCLE_FORBIDDEN"));
  const guardSrc = fs.readFileSync(new URL("./flower-upgrade-only-gate.mjs", import.meta.url), "utf8");
  assert.ok(guardSrc.includes("gs.cultivate.upgrade"));

  const packageGreenSrc = fs.readFileSync(new URL("./system/package-green.mjs", import.meta.url), "utf8");
  for (const file of ["flower-upgrade-line.mjs", "flower-upgrade-guard.mjs", "flower-upgrade-guard-ledger.mjs", "flower-upgrade-only-gate.mjs"]) {
    assert.ok(packageGreenSrc.includes(`"${file}"`), `package-green WORK_FILES 应登记 ${file}`);
  }
  const contractEntry = (AUTOMATION_GAME_CONTRACT.interfaces || []).find((entry) => entry.iface === "gs.cultivate.upgrade");
  assert.ok(contractEntry, "契约已登记 gs.cultivate.upgrade");
  assert.deepEqual(contractEntry.argKeys, ["flowerId"]);
  const exp = classifyExperienceInterface("gs.cultivate.upgrade");
  assert.notEqual(exp.kind, "unknown");
  assert.deepEqual(exp, { kind: "none", iface: "gs.cultivate.upgrade" });
});

test("dryrun 导出的 runFlowerUpgradeOnlyAutoLoop：未启用 once 门拒绝；白名单空零请求", async () => {
  const mod = await import(`./inspect-garden-dryrun.mjs?flower-upgrade-only=${Date.now()}`);
  await withEnv({ AUTO_ONLY: undefined, ACTION: undefined, MAX_CYCLES: undefined }, async () => {
    const mock = makeMockWs();
    await assert.rejects(
      () => mod.runFlowerUpgradeOnlyAutoLoop(mock.ws, "test-token", makeSync(), {}),
      (error) => error.code === "AUTO_ONLY_FLOWER_UPGRADE_GATE_REQUIRED",
    );
    assert.equal(mock.calls.length, 0);
  });
  await withTempDir(async (dir) => {
    const settingsPath = path.join(dir, "settings", "cycle-test-account.json");
    await withEnv({
      AUTO_ONLY: "flower-upgrade",
      ACTION: "auto-loop",
      MAX_CYCLES: "1",
      AUTO_HANDLE_FLOWER_UPGRADE: "guard",
      FLOWER_UPGRADE_GUARD_WHITELIST: "",
      PROFILE_SETTINGS_PATH: settingsPath,
      PROFILE_ID: "cycle-test-account",
    }, async () => {
      const mock = makeMockWs();
      const result = await captureLogs(() => mod.runFlowerUpgradeOnlyAutoLoop(mock.ws, "test-token", makeSync(), {}));
      assert.equal(result.result.phase, "blocked");
      assert.equal(result.result.reason, "whitelist-empty");
      assert.equal(result.result.requestAttempted, false);
      assert.equal(mock.calls.length, 0);
      assert.equal(fs.existsSync(path.join(dir, "system", "flower-upgrade-guard", "cycle-test-account.json")), false);
    });
  });
});
