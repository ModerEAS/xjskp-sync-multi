import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  CULTIVATION_START_DEFAULT_ENABLED,
  CULTIVATION_START_ENV_KEY,
  CULTIVATION_START_FAILURE_COOLDOWN_MS,
  CULTIVATION_START_IFACE,
  CULTIVATION_START_MAX_PER_DAY,
  CULTIVATION_START_MAX_PER_ROUND,
  CULTIVATION_START_MATURITY_SAFETY_MARGIN_MS,
  CULTIVATION_START_REAL_MACHINE_VERIFIED,
  buildCultivationStartArgs,
  buildCultivationStartRecvNotBefore,
  buildOrderCultivationStatus,
  extractCultivationStartLedger,
  extractOrderNewFlowerDemand,
  finishCultivationStartAttempt,
  isCultivationStartEnabled,
  maybeStartOrderCultivation,
  mergeCultivationStartResponseSync,
  planCultivationStart,
} from "./cultivation-start-reward.mjs";
import {
  beginCultivationStartAttempt,
  createEmptyCultivationStartState,
  normalizeCultivationStartState,
  recoverCultivationStartPending,
} from "./cultivation-start-state.mjs";
import { planCultivationRecv, maybeClaimCultivationRecvReward } from "./cultivation-recv-reward.mjs";

const NOW = new Date(2026, 11, 21, 21, 0, 0).getTime();

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "cultivation-start-"));
}
function tmpStatePath(dir) {
  return path.join(dir, "state", "profile.json");
}

function makeMap(overrides = {}) {
  return {
    23007: { flowerId: 23007, lvl: 1, status: 0 },
    23008: { flowerId: 23008, lvl: 1, status: 0 },
    23009: { flowerId: 23009, lvl: 1, status: 0 },
    ...overrides,
  };
}
function makeSync({ map = makeMap(), bag = {}, overrides = {} } = {}) {
  return {
    $usrTot: { data: { bag } },
    cultivateTot: { cultivateMap: map },
    ...overrides,
  };
}
const BAG = { 1401: 50, 1409: 50, 1410: 50, 1423: 50, 1436: 50 };
function makeFlowerConfig(rows) {
  const map = new Map();
  for (const [id, row] of Object.entries(rows)) map.set(String(id), { id: Number(id), ...row });
  return { flowerById: map };
}
function makeConfig(overrides = {}) {
  const base = {
    23007: { culCost: [[1401, 5], [1410, 5]], culTime: 390 },
    23008: { culCost: [[1409, 5], [1423, 5]], culTime: 600 },
    23009: { culCost: [[1401, 5], [1409, 5], [1410, 5], [1423, 5]], culTime: 900 },
  };
  return makeFlowerConfig({ ...base, ...overrides });
}
function order(missingIds, missingArt = 1) {
  return {
    status: "temporary-out-of-stock",
    missingArt,
    uncultivatedFlowers: missingIds.map((flowerId) => ({ flowerId, lvl: 1, have: 0, plantable: false })),
  };
}
function makeRequest() {
  const calls = [];
  const request = async (iface, args, message) => {
    calls.push({ iface, args, message });
    return { value: { ok: 1 } };
  };
  return { calls, request };
}

test("常量：独立接口 gs.cultivate.cultivate、默认关闭、未实机验证、单轮 1 次、每日 3 次", () => {
  assert.equal(CULTIVATION_START_IFACE, "gs.cultivate.cultivate");
  assert.equal(CULTIVATION_START_DEFAULT_ENABLED, false);
  assert.equal(CULTIVATION_START_REAL_MACHINE_VERIFIED, false);
  assert.equal(CULTIVATION_START_MAX_PER_ROUND, 1);
  assert.equal(CULTIVATION_START_MAX_PER_DAY, 3);
  assert.equal(CULTIVATION_START_FAILURE_COOLDOWN_MS, 30 * 60 * 1000);
  assert.equal(CULTIVATION_START_ENV_KEY, "AUTO_ORDER_CULTIVATION");
});

test("开关：默认关闭（未设/0/false/空/其他均关），只有显式真值才开", () => {
  assert.equal(isCultivationStartEnabled({}), false);
  assert.equal(isCultivationStartEnabled({ AUTO_ORDER_CULTIVATION: "" }), false);
  assert.equal(isCultivationStartEnabled({ AUTO_ORDER_CULTIVATION: "0" }), false);
  assert.equal(isCultivationStartEnabled({ AUTO_ORDER_CULTIVATION: "false" }), false);
  assert.equal(isCultivationStartEnabled({ AUTO_ORDER_CULTIVATION: "off" }), false);
  assert.equal(isCultivationStartEnabled({ AUTO_ORDER_CULTIVATION: "yes please" }), false);
  for (const raw of ["1", "true", "TRUE", "on", "yes", " true "]) {
    assert.equal(isCultivationStartEnabled({ AUTO_ORDER_CULTIVATION: raw }), true, raw);
  }
});

test("账本：只把 status=0 当未培育可开种；status=1/2/未知分开；缺 cultivateMap 账本未知", () => {
  const ledger = extractCultivationStartLedger(makeSync({
    map: makeMap({
      23007: { flowerId: 23007, status: 0, lvl: 1 },
      23008: { flowerId: 23008, status: 1, lvl: 1 },
      23009: { flowerId: 23009, status: 2, lvl: 2 },
      23010: { flowerId: 23010, status: "x", lvl: 2 },
      23011: { flowerId: 23011, lvl: 1 },
    }),
  }));
  assert.equal(ledger.known, true);
  assert.deepEqual(ledger.uncultivatedFlowerIds, [23007]);
  assert.deepEqual(ledger.growingFlowerIds, [23008]);
  assert.deepEqual(ledger.claimedFlowerIds, [23009]);
  assert.deepEqual(ledger.unknownStatusFlowerIds, [23010, 23011]);
  assert.equal(extractCultivationStartLedger({}).known, false);
  assert.equal(extractCultivationStartLedger({ cultivateTot: { cultivateMap: [] } }).known, false);
});

test("订单缺花需求：按缺口总量→订单数→flowerId 升序；非缺新花订单被忽略", () => {
  const demand = extractOrderNewFlowerDemand([
    order([23008, 23007], 2),
    order([23008], 1),
    order([23009], 2),
    { status: "ready", missingArt: 0, uncultivatedFlowers: [] },
    { status: "temporary-out-of-stock", missingArt: 3 },
  ]);
  assert.deepEqual(demand, [
    { flowerId: 23008, orderCount: 2, missingQuantity: 3 },
    { flowerId: 23007, orderCount: 1, missingQuantity: 2 },
    { flowerId: 23009, orderCount: 1, missingQuantity: 2 },
  ]);
  assert.deepEqual(extractOrderNewFlowerDemand([]), []);
  assert.deepEqual(extractOrderNewFlowerDemand(null), []);
});

test("参数：buildCultivationStartArgs 只接受正整数 flowerId", () => {
  assert.deepEqual(buildCultivationStartArgs(23008), { flowerId: 23008 });
  assert.throws(() => buildCultivationStartArgs("23008"), TypeError);
  assert.throws(() => buildCultivationStartArgs(0), TypeError);
  assert.throws(() => buildCultivationStartArgs(1.5), TypeError);
});

test("默认关：maybeStartOrderCultivation 零请求、不写状态文件（无副作用）", async () => {
  const dir = tmpDir();
  const statePath = tmpStatePath(dir);
  const { calls, request } = makeRequest();
  const result = await maybeStartOrderCultivation({
    request,
    sync: makeSync({ bag: BAG }),
    orders: [order([23008])],
    enabled: false,
    statePath,
    nowMs: NOW,
    flowerSourceConfig: makeConfig(),
  });
  assert.equal(result.action, "skip");
  assert.equal(result.reason, "disabled");
  assert.equal(calls.length, 0);
  assert.equal(fs.existsSync(statePath), false);
});

test("开启后按缺花+材料开种：恰好 1 次 {flowerId}，请求前已落盘 pending，结束后转 attempts", async () => {
  const dir = tmpDir();
  const statePath = tmpStatePath(dir);
  let pendingSeenInRequest = null;
  const calls = [];
  const request = async (iface, args) => {
    calls.push({ iface, args });
    const onDisk = JSON.parse(fs.readFileSync(statePath, "utf8"));
    pendingSeenInRequest = onDisk.pending;
    return { value: { ok: 1 } };
  };
  const result = await maybeStartOrderCultivation({
    request,
    sync: makeSync({ bag: BAG }),
    orders: [order([23008], 1)],
    enabled: true,
    statePath,
    nowMs: NOW,
    flowerSourceConfig: makeConfig(),
  });
  assert.equal(result.action, "start");
  assert.equal(result.reason, "accepted");
  assert.equal(result.accepted, true);
  assert.equal(result.flowerId, 23008);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { iface: "gs.cultivate.cultivate", args: { flowerId: 23008 } });
  assert.equal(pendingSeenInRequest.flowerId, 23008);
  const saved = JSON.parse(fs.readFileSync(statePath, "utf8"));
  assert.equal(saved.pending, null);
  assert.equal(saved.attempts.length, 1);
  assert.equal(saved.attempts[0].flowerId, 23008);
  assert.equal(saved.attempts[0].accepted, true);
  assert.equal(saved.cooldownUntil, null);
  assert.equal(saved.attempts[0].matureAtMs, NOW + 600 * 1000 + CULTIVATION_START_MATURITY_SAFETY_MARGIN_MS);
});

test("单轮最多 1 次 + 每花尝试去重：第二次不再发同一朵；有其他候选时另起一轮最多再发 1 次", async () => {
  const dir = tmpDir();
  const statePath = tmpStatePath(dir);
  const sync = makeSync({ bag: BAG });
  const orders = [order([23008], 3), order([23007], 1)];
  const { calls, request } = makeRequest();
  const first = await maybeStartOrderCultivation({
    request, sync, orders, enabled: true, statePath, nowMs: NOW, flowerSourceConfig: makeConfig(),
  });
  assert.equal(first.flowerId, 23008);
  assert.equal(calls.length, 1);
  const second = await maybeStartOrderCultivation({
    request, sync, orders: [order([23008], 3)], enabled: true, statePath, nowMs: NOW + 1000, flowerSourceConfig: makeConfig(),
  });
  assert.equal(second.action, "skip");
  assert.equal(second.reason, "no-eligible-candidate");
  assert.equal(second.candidates[0].attempted, true);
  assert.equal(calls.length, 1);
  const third = await maybeStartOrderCultivation({
    request, sync, orders, enabled: true, statePath, nowMs: NOW + 1000, flowerSourceConfig: makeConfig(),
  });
  assert.equal(third.action, "start");
  assert.equal(third.flowerId, 23007);
  assert.equal(calls.length, 2);
});

test("材料不足/材料未知：不发请求、不买材料；金币元宝再多也不影响", async () => {
  const dir = tmpDir();
  const statePath = tmpStatePath(dir);
  const { calls, request } = makeRequest();
  const poor = makeSync({ bag: { 1409: 1, 1423: 50, goldCount: 9_999_999, yuanbaoCount: 9999 }, overrides: {} });
  poor.$usrTot.data.gold = 9_999_999;
  poor.$usrTot.data.yuanbao = 9999;
  const r1 = await maybeStartOrderCultivation({
    request, sync: poor, orders: [order([23008])], enabled: true, statePath, nowMs: NOW, flowerSourceConfig: makeConfig(),
  });
  assert.equal(r1.action, "skip");
  assert.equal(r1.reason, "no-eligible-candidate");
  assert.equal(r1.candidates[0].materialsEnough, false);
  assert.equal(r1.candidates[0].missingMaterials[0].itemId, 1409);
  assert.equal(calls.length, 0);
  const noBag = makeSync({ bag: BAG });
  delete noBag.$usrTot;
  const r2 = await maybeStartOrderCultivation({
    request, sync: noBag, orders: [order([23008])], enabled: true, statePath, nowMs: NOW, flowerSourceConfig: makeConfig(),
  });
  assert.equal(r2.reason, "no-eligible-candidate");
  assert.equal(r2.candidates[0].materialsEnough, null);
  assert.equal(r2.candidates[0].skipReason, "materials-unknown");
  assert.equal(calls.length, 0);
  const noCostConfig = makeConfig({ 23008: { culCost: [], culTime: 600 } });
  const r3 = await maybeStartOrderCultivation({
    request, sync: makeSync({ bag: BAG }), orders: [order([23008])], enabled: true, statePath, nowMs: NOW, flowerSourceConfig: noCostConfig,
  });
  assert.equal(r3.reason, "no-eligible-candidate");
  assert.equal(r3.candidates[0].materialsEnough, null);
  assert.equal(calls.length, 0);
});

test("已培育/培育中/已领取/账本未知或条目缺失：不选；无缺花订单与账本未知也不发", async () => {
  const dir = tmpDir();
  const { calls, request } = makeRequest();
  const statePath = tmpStatePath(dir);
  const map = makeMap({
    23008: { flowerId: 23008, status: 1, lvl: 1 },
    23009: { flowerId: 23009, status: 2, lvl: 2 },
  });
  const r1 = await maybeStartOrderCultivation({
    request, sync: makeSync({ map, bag: BAG }), orders: [order([23008, 23009, 23010])],
    enabled: true, statePath, nowMs: NOW, flowerSourceConfig: makeConfig(),
  });
  assert.equal(r1.action, "skip");
  assert.equal(r1.reason, "no-eligible-candidate");
  assert.equal(r1.candidates.find((c) => c.flowerId === 23008).ledgerVerdict, "growing");
  assert.equal(r1.candidates.find((c) => c.flowerId === 23009).ledgerVerdict, "claimed");
  assert.equal(r1.candidates.find((c) => c.flowerId === 23010).ledgerVerdict, "unknown");
  assert.equal(calls.length, 0);
  const r2 = await maybeStartOrderCultivation({
    request, sync: { $usrTot: { data: { bag: BAG } } }, orders: [order([23008])],
    enabled: true, statePath, nowMs: NOW, flowerSourceConfig: makeConfig(),
  });
  assert.equal(r2.reason, "ledger-unknown");
  assert.equal(calls.length, 0);
  const r3 = await maybeStartOrderCultivation({
    request, sync: makeSync({ bag: BAG }), orders: [], enabled: true, statePath, nowMs: NOW, flowerSourceConfig: makeConfig(),
  });
  assert.equal(r3.reason, "no-order-demand");
  assert.equal(calls.length, 0);
  const r4 = await maybeStartOrderCultivation({
    request, sync: makeSync({ bag: BAG }), orders: [order([23008])], enabled: true, statePath, nowMs: NOW,
    flowerSourceConfig: makeConfig({ 23008: { culCost: [[1409, 5]], culTime: 0 } }),
  });
  assert.equal(r4.action, "skip");
  assert.equal(r4.candidates[0].skipReason, "cultime-unknown");
  assert.equal(calls.length, 0);
});

test("pending 崩溃恢复：不重发、记已尝试未知并冷却；恢复后的花永不重选", async () => {
  const dir = tmpDir();
  const statePath = tmpStatePath(dir);
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  const pendingState = beginCultivationStartAttempt(createEmptyCultivationStartState(), {
    flowerId: 23008, at: new Date(NOW).toISOString(), atMs: NOW, matureAtMs: NOW + 600000,
  });
  fs.writeFileSync(statePath, JSON.stringify(pendingState), "utf8");
  const { calls, request } = makeRequest();
  const r1 = await maybeStartOrderCultivation({
    request, sync: makeSync({ bag: BAG }), orders: [order([23008])], enabled: true, statePath,
    nowMs: NOW + 1000, flowerSourceConfig: makeConfig(),
  });
  assert.equal(r1.action, "recover");
  assert.equal(r1.reason, "pending-recovered");
  assert.equal(r1.flowerId, 23008);
  assert.equal(calls.length, 0);
  const saved = JSON.parse(fs.readFileSync(statePath, "utf8"));
  assert.equal(saved.pending, null);
  assert.equal(saved.attempts.length, 1);
  assert.equal(saved.attempts[0].accepted, null);
  assert.equal(saved.attempts[0].error, "pending-recovered");
  assert.equal(saved.cooldownUntil, NOW + 1000 + CULTIVATION_START_FAILURE_COOLDOWN_MS);
  const r2 = await maybeStartOrderCultivation({
    request, sync: makeSync({ bag: BAG }), orders: [order([23008])], enabled: true, statePath,
    nowMs: NOW + 2000, flowerSourceConfig: makeConfig(),
  });
  assert.equal(r2.reason, "failure-cooldown");
  assert.equal(calls.length, 0);
  const r3 = await maybeStartOrderCultivation({
    request, sync: makeSync({ bag: BAG }), orders: [order([23008])], enabled: true, statePath,
    nowMs: NOW + 1000 + CULTIVATION_START_FAILURE_COOLDOWN_MS + 1, flowerSourceConfig: makeConfig(),
  });
  assert.equal(r3.reason, "no-eligible-candidate");
  assert.equal(r3.candidates[0].attempted, true);
  assert.equal(calls.length, 0);
});

test("失败冷却：请求抛错→失败记录+30 分钟冷却；冷却内不发；冷却后换下一朵，不重试失败花", async () => {
  const dir = tmpDir();
  const statePath = tmpStatePath(dir);
  let fail = true;
  const calls = [];
  const request = async (iface, args) => {
    calls.push({ iface, args });
    if (fail) throw new Error("boom");
    return { value: {} };
  };
  const orders = [order([23008], 3), order([23007], 1)];
  const r1 = await maybeStartOrderCultivation({
    request, sync: makeSync({ bag: BAG }), orders, enabled: true, statePath, nowMs: NOW, flowerSourceConfig: makeConfig(),
  });
  assert.equal(r1.action, "start");
  assert.equal(r1.accepted, false);
  assert.equal(r1.reason, "request-failed");
  assert.match(r1.error, /boom/);
  assert.equal(calls.length, 1);
  let saved = JSON.parse(fs.readFileSync(statePath, "utf8"));
  assert.equal(saved.attempts[0].accepted, false);
  assert.equal(saved.cooldownUntil, NOW + CULTIVATION_START_FAILURE_COOLDOWN_MS);
  const r2 = await maybeStartOrderCultivation({
    request, sync: makeSync({ bag: BAG }), orders, enabled: true, statePath, nowMs: NOW + 1, flowerSourceConfig: makeConfig(),
  });
  assert.equal(r2.reason, "failure-cooldown");
  assert.equal(calls.length, 1);
  fail = false;
  const r3 = await maybeStartOrderCultivation({
    request, sync: makeSync({ bag: BAG }), orders, enabled: true, statePath,
    nowMs: NOW + CULTIVATION_START_FAILURE_COOLDOWN_MS + 1, flowerSourceConfig: makeConfig(),
  });
  assert.equal(r3.action, "start");
  assert.equal(r3.flowerId, 23007);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].args.flowerId, 23007);
  saved = JSON.parse(fs.readFileSync(statePath, "utf8"));
  assert.deepEqual(saved.attempts.map((a) => a.flowerId), [23008, 23007]);
});

test("滚动 24 小时次数上限 3：窗口内 3 次即停；过 24 小时后窗口释放", async () => {
  const dir = tmpDir();
  const statePath = tmpStatePath(dir);
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  const attempts = [23001, 23002, 23003].map((flowerId, i) => ({
    flowerId, at: new Date(NOW - 1000 * (i + 1)).toISOString(), atMs: NOW - 1000 * (i + 1), accepted: true, error: null,
  }));
  fs.writeFileSync(statePath, JSON.stringify({ version: 1, pending: null, attempts, cooldownUntil: null }), "utf8");
  const { calls, request } = makeRequest();
  const r1 = await maybeStartOrderCultivation({
    request, sync: makeSync({ bag: BAG }), orders: [order([23008])], enabled: true, statePath, nowMs: NOW,
    flowerSourceConfig: makeConfig(),
  });
  assert.equal(r1.reason, "daily-limit");
  assert.equal(calls.length, 0);
  const r2 = await maybeStartOrderCultivation({
    request, sync: makeSync({ bag: BAG }), orders: [order([23008])], enabled: true, statePath,
    nowMs: NOW + 24 * 60 * 60 * 1000 + 5000, flowerSourceConfig: makeConfig(),
  });
  assert.equal(r2.action, "start");
  assert.equal(calls.length, 1);
});

test("请求前落盘失败：放弃请求（state-write-failed）", async () => {
  const dir = tmpDir();
  const statePath = tmpStatePath(dir);
  const { calls, request } = makeRequest();
  const fileSystem = { ...fs, writeFileSync() { throw new Error("disk full"); } };
  const r = await maybeStartOrderCultivation({
    request, sync: makeSync({ bag: BAG }), orders: [order([23008])], enabled: true, statePath,
    nowMs: NOW, fileSystem, flowerSourceConfig: makeConfig(),
  });
  assert.equal(r.action, "skip");
  assert.equal(r.reason, "state-write-failed");
  assert.equal(r.flowerId, 23008);
  assert.equal(calls.length, 0);
});

test("开种守卫：预计成熟前 recv 不抢跑（零请求）；到期后按原逻辑可领；不传守卫行为不变", async () => {
  const maturedLedger = extractCultivationStartLedger(makeSync({
    map: makeMap({ 23008: { flowerId: 23008, status: 1, lvl: 1 } }),
  }));
  const recvLedger = {
    known: true,
    sourcePath: "cultivateTot.cultivateMap",
    flowers: [{ flowerId: 23008, status: 1, verdict: "matured", matured: true }],
    maturedFlowerIds: [23008],
    claimedFlowerIds: [],
    notCultivatedFlowerIds: [],
    unknownStatusFlowerIds: [],
  };
  assert.equal(maturedLedger.growingFlowerIds[0], 23008);
  const guardedPlan = planCultivationRecv({
    state: createEmptyCultivationStartState(),
    ledger: recvLedger,
    enabled: true,
    nowMs: NOW,
    notBeforeByFlowerId: { 23008: NOW + 600000 },
  });
  assert.equal(guardedPlan.action, "skip");
  assert.equal(guardedPlan.reason, "not-matured-yet");
  assert.deepEqual(guardedPlan.candidates, []);
  assert.deepEqual(guardedPlan.growingFlowerIds, [23008]);
  const openPlan = planCultivationRecv({
    state: createEmptyCultivationStartState(), ledger: recvLedger, enabled: true, nowMs: NOW + 600000,
    notBeforeByFlowerId: { 23008: NOW + 600000 },
  });
  assert.equal(openPlan.action, "claim");
  assert.equal(openPlan.flowerId, 23008);
  const legacyPlan = planCultivationRecv({ state: createEmptyCultivationStartState(), ledger: recvLedger, enabled: true, nowMs: NOW });
  assert.equal(legacyPlan.action, "claim");

  const state = finishCultivationStartAttempt(
    beginCultivationStartAttempt(createEmptyCultivationStartState(), { flowerId: 23008, atMs: NOW, matureAtMs: NOW + 600000 }),
    { flowerId: 23008, atMs: NOW, accepted: true },
  );
  assert.deepEqual(buildCultivationStartRecvNotBefore(state, { nowMs: NOW }), { 23008: NOW + 600000 });
  assert.deepEqual(buildCultivationStartRecvNotBefore(state, { nowMs: NOW + 600000 }), {});

  const dir = tmpDir();
  const statePath = tmpStatePath(dir);
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  const recvStateFile = path.join(dir, "recv-state.json");
  const calls = [];
  const r = await maybeClaimCultivationRecvReward({
    request: async (iface, args) => { calls.push({ iface, args }); return { value: {} }; },
    sync: makeSync({ map: makeMap({ 23008: { flowerId: 23008, status: 1, lvl: 1 } }) }),
    enabled: true, statePath: recvStateFile, nowMs: NOW,
    notBeforeByFlowerId: { 23008: NOW + 600000 },
  });
  assert.equal(r.action, "skip");
  assert.equal(r.reason, "not-matured-yet");
  assert.equal(calls.length, 0);
});

test("状态摘要：默认关/未实机/开关/候选/冷却/最近结果齐全，且不含状态文件绝对路径", () => {
  const state = normalizeCultivationStartState({
    attempts: [{ flowerId: 23008, atMs: NOW - 1000, accepted: true }],
    cooldownUntil: null,
  });
  const status = buildOrderCultivationStatus({
    sync: makeSync({ bag: BAG }),
    orders: [order([23008, 23007])],
    state,
    lastRound: { action: "start", flowerId: 23008, accepted: true },
    nameMap: { 23008: "花A", 23007: "花B" },
    nowMs: NOW,
    enabled: false,
    envDisabled: true,
    metaOf: (flowerId) => {
      const config = makeConfig();
      return config.flowerById.get(String(flowerId)) ? {
        costs: (config.flowerById.get(String(flowerId)).culCost || []).map(([itemId, count]) => ({ itemId, count })),
        culTimeSeconds: config.flowerById.get(String(flowerId)).culTime,
      } : { costs: [], culTimeSeconds: null };
    },
  });
  assert.equal(status.envKey, "AUTO_ORDER_CULTIVATION");
  assert.equal(status.defaultEnabled, false);
  assert.equal(status.enabled, false);
  assert.equal(status.envDisabled, true);
  assert.equal(status.realMachineVerified, false);
  assert.equal(status.iface, "gs.cultivate.cultivate");
  assert.equal(status.maxPerRound, 1);
  assert.equal(status.maxPerDay, 3);
  assert.equal(status.ledgerKnown, true);
  assert.equal(status.demand.length, 2);
  assert.equal(status.reason, "disabled");
  assert.deepEqual(status.attemptedFlowerIds, [23008]);
  assert.equal(status.lastRound.flowerId, 23008);
  assert.equal(status.candidates[0].flowerId, 23007);
  assert.equal(status.candidates[0].name, "花B");
  assert.equal(status.candidates[0].eligible, true);
  const attemptedCandidate = status.candidates.find((c) => c.flowerId === 23008);
  assert.equal(attemptedCandidate.name, "花A");
  assert.equal(attemptedCandidate.attempted, true);
  assert.equal(attemptedCandidate.eligible, false);
  assert.equal(JSON.stringify(status).includes("cultivation-start-"), false);
  const enabledStatus = buildOrderCultivationStatus({
    sync: makeSync({ bag: BAG }), orders: [order([23008])], state: createEmptyCultivationStartState(),
    nowMs: NOW, enabled: true, metaOf: (flowerId) => ({ costs: [{ itemId: 1409, count: 1 }, { itemId: 1423, count: 1 }], culTimeSeconds: 600 }),
  });
  assert.equal(enabledStatus.enabled, true);
  assert.equal(enabledStatus.reason, "eligible");
  assert.equal(enabledStatus.eligibleFlowerIds[0], 23008);
});

test("回包合并只并真实字段；非对象回包/异常回原样", () => {
  const sync = makeSync({ bag: BAG });
  assert.equal(mergeCultivationStartResponseSync(sync, null), sync);
  assert.equal(mergeCultivationStartResponseSync(sync, []), sync);
  const merged = mergeCultivationStartResponseSync(sync, { cultivateTot: { cultivateMap: { 23008: { flowerId: 23008, status: 1 } } } });
  assert.equal(merged.cultivateTot.cultivateMap[23008].status, 1);
});
