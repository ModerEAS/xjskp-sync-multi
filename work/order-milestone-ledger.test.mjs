// 居民订单里程碑本地防重账本测试（TDD）。
// 覆盖：成功/失败/pending 跨重启、跨日忽略旧日缓存、服务端已领优先、缓存损坏/缺失 fail-closed。

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { createAutomationState } from "./automation-state.mjs";
import { ORDER_MILESTONE_TEST_CONFIG, makeOrderMilestoneSync, raw } from "./fixtures/cycle-test-helpers.mjs";
import { autoReceiveOrderMilestones } from "./order-milestone-line.mjs";
import {
  ORDER_MILESTONE_LEDGER_STATE_VERSION,
  loadOrderMilestoneLedger,
  resolveOrderMilestoneStatePath,
} from "./order-milestone-ledger.mjs";

const NOW = Date.parse("2026-06-16T02:00:00.000Z");
const NEXT_DAY = Date.parse("2026-06-17T02:00:00.000Z");
const COOLDOWN_MS = 10 * 60 * 1000;

function makeTempStatePath(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "order-milestone-ledger-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "runtime", "system", "order-milestone-rewards", "test-profile.json");
}

function makeWs(responder, calls = []) {
  return {
    calls,
    async request(iface, args) {
      calls.push({ iface, args });
      if (iface === "gs.orderFlower.enter") return raw({});
      if (iface === "gs.orderFlower.recvOrderRwd") return responder(iface, args);
      throw new Error("unexpected iface " + iface);
    },
  };
}

function successSync(counts = [20, 0, 0]) {
  return makeOrderMilestoneSync(counts);
}

function nextDaySync(counts = [20, 0, 0]) {
  const sync = makeOrderMilestoneSync(counts);
  for (const entry of Object.values(sync.$usrTot.cntMap)) {
    entry.rTime = "2026-06-17T01:00:00.000Z";
  }
  return sync;
}

function options(nowMs = NOW, extra = {}) {
  return { nowMs, orderMilestoneConfig: ORDER_MILESTONE_TEST_CONFIG, ...extra };
}

function recvCalls(ws) {
  return ws.calls.filter((call) => call.iface === "gs.orderFlower.recvOrderRwd");
}

function seedLedger(statePath, { dayKey = "2026-06-16", tiers = {} } = {}) {
  const nowIso = new Date(NOW).toISOString();
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, JSON.stringify({
    version: ORDER_MILESTONE_LEDGER_STATE_VERSION,
    profileId: "test-profile",
    dayKey,
    blocked: false,
    tiers,
    updatedAt: nowIso,
  }), "utf8");
}

function seedClaimedLedger(statePath, { dayKey = "2026-06-16", target = 1 } = {}) {
  const nowIso = new Date(NOW).toISOString();
  seedLedger(statePath, {
    dayKey,
    tiers: {
      [String(target)]: { status: "claimed", at: nowIso, cooldownUntil: null, error: null },
    },
  });
}

test("order milestone ledger: 重启后已成功领取的档位不再请求", async (t) => {
  const statePath = makeTempStatePath(t);
  seedLedger(statePath);
  const first = makeWs(() => raw({}));
  const firstResult = await autoReceiveOrderMilestones(
    first, "token", successSync(), 1, options(NOW, { statePath }), createAutomationState()
  );
  assert.equal(firstResult.receivedCount, 1);
  assert.equal(recvCalls(first).length, 1);

  const second = makeWs(() => raw({}));
  const secondResult = await autoReceiveOrderMilestones(
    second, "token", successSync(), 2, options(NOW + 1000, { statePath }), createAutomationState()
  );
  assert.equal(recvCalls(second).length, 0);
  assert.equal(secondResult.receivedCount, 0);
  const after = loadOrderMilestoneLedger({ statePath, profileId: "test-profile" });
  assert.equal(after.corrupted, false);
  assert.equal(after.state.tiers["1"].status, "claimed");
});

test("order milestone ledger: pending 崩溃恢复不重发，服务端确认已领后转 claimed", async (t) => {
  const statePath = makeTempStatePath(t);
  seedClaimedLedger(statePath, { target: 1 });
  const ledger = JSON.parse(fs.readFileSync(statePath, "utf8"));
  ledger.tiers["1"].status = "pending";
  fs.writeFileSync(statePath, JSON.stringify(ledger), "utf8");

  const ws = makeWs(() => raw({}));
  await autoReceiveOrderMilestones(
    ws, "token", successSync(), 1, options(NOW + 1000, { statePath }), createAutomationState()
  );
  assert.equal(ws.calls.length, 0);
  assert.equal(loadOrderMilestoneLedger({ statePath, profileId: "test-profile" }).state.tiers["1"].status, "pending");

  const serverClaimed = successSync();
  serverClaimed.orderFlowerTot.orderFlower.recvIds = [1];
  const ws2 = makeWs(() => raw({}));
  await autoReceiveOrderMilestones(
    ws2, "token", serverClaimed, 2, options(NOW + 2000, { statePath }), createAutomationState()
  );
  assert.equal(recvCalls(ws2).length, 0);
  assert.equal(loadOrderMilestoneLedger({ statePath, profileId: "test-profile" }).state.tiers["1"].status, "claimed");
});

test("order milestone ledger: 失败冷却跨重启生效，到期后可重试", async (t) => {
  const statePath = makeTempStatePath(t);
  seedLedger(statePath);
  const first = makeWs(() => { throw new Error("recvOrderRwd failed: busy"); });
  const result = await autoReceiveOrderMilestones(
    first, "token", successSync(), 1, options(NOW, { statePath }), createAutomationState()
  );
  assert.equal(recvCalls(first).length, 1);
  assert.equal(result.failedActions.length, 1);
  const stored = loadOrderMilestoneLedger({ statePath, profileId: "test-profile" }).state;
  assert.equal(stored.tiers["1"].status, "failed");
  assert.equal(stored.tiers["1"].cooldownUntil, NOW + COOLDOWN_MS);

  const during = makeWs(() => raw({}));
  await autoReceiveOrderMilestones(
    during, "token", successSync(), 2, options(NOW + 1000, { statePath }), createAutomationState()
  );
  assert.equal(recvCalls(during).length, 0);

  const after = makeWs(() => raw({}));
  await autoReceiveOrderMilestones(
    after, "token", successSync(), 3, options(NOW + COOLDOWN_MS + 1, { statePath }), createAutomationState()
  );
  assert.equal(recvCalls(after).length, 1);
});

test("order milestone ledger: 跨服务端日忽略旧日缓存，新配额可领取", async (t) => {
  const statePath = makeTempStatePath(t);
  seedClaimedLedger(statePath, { dayKey: "2026-06-16", target: 1 });
  const ws = makeWs(() => raw({}));
  const result = await autoReceiveOrderMilestones(
    ws, "token", nextDaySync(), 1, options(NEXT_DAY, { statePath }), createAutomationState()
  );
  assert.equal(recvCalls(ws).length, 1);
  assert.deepEqual(recvCalls(ws)[0].args, { target: 1 });
  assert.equal(result.receivedCount, 1);
  const after = loadOrderMilestoneLedger({ statePath, profileId: "test-profile" }).state;
  assert.equal(after.dayKey, "2026-06-17");
  assert.equal(after.tiers["1"].status, "claimed");
});

test("order milestone ledger: 服务端 recvIds 已显示领取时零请求并记入本地", async (t) => {
  const statePath = makeTempStatePath(t);
  seedLedger(statePath);
  const sync = successSync();
  sync.orderFlowerTot.orderFlower.recvIds = [1];
  const ws = makeWs(() => raw({}));
  await autoReceiveOrderMilestones(
    ws, "token", sync, 1, options(NOW, { statePath }), createAutomationState()
  );
  assert.equal(ws.calls.length, 0);
  const stored = loadOrderMilestoneLedger({ statePath, profileId: "test-profile" }).state;
  assert.equal(stored.tiers["1"].status, "claimed");
});

test("order milestone ledger: 缓存缺失或损坏时 fail-closed，不发任何请求；次日照常恢复", async (t) => {
  const missingPath = makeTempStatePath(t);
  const wsMissing = makeWs(() => raw({}));
  await autoReceiveOrderMilestones(
    wsMissing, "token", successSync(), 1, options(NOW, { statePath: missingPath }), createAutomationState()
  );
  assert.equal(wsMissing.calls.length, 0);
  const afterMissing = loadOrderMilestoneLedger({ statePath: missingPath, profileId: "test-profile" });
  assert.equal(afterMissing.corrupted, false);
  assert.equal(afterMissing.state.blocked, true);
  assert.equal(afterMissing.state.dayKey, "2026-06-16");

  const wsStillBlocked = makeWs(() => raw({}));
  await autoReceiveOrderMilestones(
    wsStillBlocked, "token", successSync(), 2, options(NOW + 1000, { statePath: missingPath }), createAutomationState()
  );
  assert.equal(wsStillBlocked.calls.length, 0);

  const wsNextDay = makeWs(() => raw({}));
  await autoReceiveOrderMilestones(
    wsNextDay, "token", nextDaySync(), 3, options(NEXT_DAY, { statePath: missingPath }), createAutomationState()
  );
  assert.equal(recvCalls(wsNextDay).length, 1);

  const corruptPath = makeTempStatePath(t);
  fs.mkdirSync(path.dirname(corruptPath), { recursive: true });
  fs.writeFileSync(corruptPath, "{not-json", "utf8");
  const wsCorrupt = makeWs(() => raw({}));
  await autoReceiveOrderMilestones(
    wsCorrupt, "token", successSync(), 4, options(NOW, { statePath: corruptPath }), createAutomationState()
  );
  assert.equal(wsCorrupt.calls.length, 0);
  assert.equal(loadOrderMilestoneLedger({ statePath: corruptPath, profileId: "test-profile" }).state.blocked, true);
});

test("order milestone ledger: statePath 可由 PROFILE_SETTINGS_PATH 推导", () => {
  const settingsPath = path.join(os.tmpdir(), "case", "runtime", "settings", "default.json");
  const resolved = resolveOrderMilestoneStatePath({ settingsPath, profileId: "test-profile" });
  assert.equal(resolved, path.join(os.tmpdir(), "case", "runtime", "system", "order-milestone-rewards", "test-profile.json"));
  assert.throws(() => resolveOrderMilestoneStatePath({ settingsPath, profileId: "../bad" }));
});
