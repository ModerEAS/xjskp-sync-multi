import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { createAccountCommandGateway } from "./account-command-gateway.mjs";
import { createExperienceGuardedWs } from "./automation-experience-guard-ws.mjs";
import {
  createUserStoppedError,
  isUserStoppedError,
  throwIfAutomationStopped,
} from "./automation-errors.mjs";
import { createStopGuardedWs } from "./automation-session-ws.mjs";
import { writeAutomationStopRequest } from "./automation-stop.mjs";
import { createPersistentExperienceLevelGuard } from "./experience-guard-state.mjs";

const HARVEST_OK = { v: { $usrTot: { data: { lvl: 19, lvlExp: 79_300, nextExp: 81_400 } } } };

function createHarvestExperienceConfig() {
  return {
    compatible: true,
    reasons: [],
    monthCardExpAdd: 0,
    flowers: new Map(),
    flowerLevelExact: new Map([["2310801", { id: "2310801", harvestExp: 10 }]]),
    flowerLevelCfg: new Map(),
    flowerArts: new Map(),
    mainTasks: new Map(),
    cyclicNotes: new Map(),
    flowerAdvanceSkillById: new Map(),
    teamOrder: { rewardBaseExperience: 8_000, orders: new Map() },
  };
}

function createHarvestSync() {
  return {
    $usrTot: { data: { lvl: 19, lvlExp: 79_290, nextExp: 81_400 } },
    usrLandTot: {
      usrLand: {
        landMap: {
          1001: { flowerId: 23108, state: 3 },
          1002: { flowerId: 23108, state: 3 },
        },
      },
    },
    cultivateTot: { cultivateMap: { 23108: { flowerId: 23108, lvl: 1 } } },
  };
}

function writeStopFileSync(stopPath) {
  fs.writeFileSync(stopPath, JSON.stringify({
    reason: "user-stop",
    requestedAt: new Date().toISOString(),
    profileId: "main",
  }));
}

function createStopBoundaryHarness(t, overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stop-boundary-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const stopPath = path.join(dir, "status", "main", "team-order-stop.json");
  fs.mkdirSync(path.dirname(stopPath), { recursive: true });
  const statePath = path.join(dir, "guard.json");
  const pendingPath = `${statePath}.settlement-pending.json`;
  const guard = createPersistentExperienceLevelGuard({ profileId: "main", statePath });
  guard.observeAuthoritative({ level: 19, currentExp: 79_290, requiredExp: 81_400, enabled: true });
  const syncRef = { current: createHarvestSync() };
  const contextRef = {
    profileId: "main",
    cycle: 1,
    experienceLevelGuard: guard,
    experienceConfig: createHarvestExperienceConfig(),
    getExperienceGuardThresholdPercent: () => 2,
    stopPath,
    ...overrides.contextRef,
  };
  const rawCalls = [];
  const rawRequest = overrides.rawRequest || (async (iface) => {
    if (iface === "gs.usrLand.harvest") return HARVEST_OK;
    if (iface === "gs.usr.lazySync") return { v: createHarvestSync() };
    return { v: {} };
  });
  const rawWs = {
    async request(iface, args) {
      rawCalls.push({ iface, args });
      if (overrides.onRawRequest) await overrides.onRawRequest({ iface, args, rawCalls });
      return rawRequest(iface, args);
    },
    close() {},
  };
  const stopGuardOptions = typeof overrides.stopGuardOptions === "function"
    ? overrides.stopGuardOptions({ stopPath, statePath })
    : (overrides.stopGuardOptions || { profileId: "main", stopPath });
  const stopGuardedWs = createStopGuardedWs(rawWs, stopGuardOptions);
  const boundaryChecks = [];
  const gateway = createAccountCommandGateway({
    transport: stopGuardedWs,
    token: "test-token",
    syncRef,
    contextRef,
    createExperienceClient: (safeTransport, token, ref, ctx) => (
      createExperienceGuardedWs(safeTransport, token, ref, ctx)
    ),
    runAtRequestBoundary: async (boundaryContext, operation, onStop) => {
      await throwIfAutomationStopped(boundaryContext);
      boundaryChecks.push(boundaryContext.iface);
      if (overrides.afterBoundaryPrecheck) {
        await overrides.afterBoundaryPrecheck({ boundaryContext, boundaryChecks });
      }
      try {
        return await operation();
      } catch (error) {
        if (isUserStoppedError(error)) {
          try { onStop?.(); } catch {}
        }
        throw error;
      }
    },
  });
  return { dir, stopPath, statePath, pendingPath, guard, gateway, rawCalls, boundaryChecks, syncRef };
}

function assertPendingCancelledBeforeSend(harness) {
  assert.equal(
    harness.rawCalls.filter((call) => call.iface === "gs.usrLand.harvest").length,
    0,
    "停止后不得再向底层发送受保护 harvest",
  );
  assert.equal(harness.guard.getPendingSettlement(), null, "不得留下未决结算");
  assert.equal(fs.existsSync(harness.pendingPath), false, "pending 文件必须已清除");
  const state = harness.guard.getState();
  assert.equal(state.invalid, false, "发前取消不得把经验保护置为 invalid");
  assert.equal(state.breached, false);
  assert.equal(state.settlementResolution?.outcome, "cancelled-before-send");
}

test("stop after the pre-action authority refresh cancels the durable intent before harvest send", async (t) => {
  let harness = null;
  let stopWritten = false;
  harness = createStopBoundaryHarness(t, {
    onRawRequest: async ({ iface }) => {
      if (iface === "gs.usr.lazySync" && !stopWritten) {
        stopWritten = true;
        await writeAutomationStopRequest(harness.stopPath, "user-stop");
      }
    },
  });
  let caught = null;
  try {
    await harness.gateway.request("gs.usrLand.harvest", { landId: 1001 });
  } catch (error) {
    caught = error;
  }
  assert.equal(isUserStoppedError(caught), true, "应返回用户停止错误");
  assert.equal(harness.rawCalls.some((call) => call.iface === "gs.usr.lazySync"), true, "停前权威刷新已完成");
  assert.equal(caught?.transportRequestStarted, false, "真正发请求前的 started 标记必须是 false");
  assertPendingCancelledBeforeSend(harness);
});

test("stop arriving between the stop guard checks is still cancelled before send", async (t) => {
  const control = { armedAfterRefresh: false, armedReads: 0 };
  const stopGuardOptions = ({ stopPath }) => ({
    profileId: "main",
    get stopPath() {
      if (control.armedAfterRefresh) {
        control.armedReads += 1;
        // 第二次读取发生在守卫内部的 runAtAutomationRequestBoundary 预检，真正发送之前。
        if (control.armedReads === 2) writeStopFileSync(stopPath);
      }
      return stopPath;
    },
  });
  const harness = createStopBoundaryHarness(t, {
    stopGuardOptions,
    onRawRequest: async ({ iface }) => {
      if (iface === "gs.usr.lazySync") control.armedAfterRefresh = true;
    },
  });
  let caught = null;
  try {
    await harness.gateway.request("gs.usrLand.harvest", { landId: 1001 });
  } catch (error) {
    caught = error;
  }
  assert.equal(isUserStoppedError(caught), true);
  assert.equal(control.armedReads, 2, "停标记应在守卫内部边界预检时被读到");
  assert.equal(caught?.transportRequestStarted, false);
  assertPendingCancelledBeforeSend(harness);
});

test("a stop notification already present starts no protected action at all", async (t) => {
  const harness = createStopBoundaryHarness(t);
  await writeAutomationStopRequest(harness.stopPath, "user-stop");
  const before = harness.guard.getState();
  let caught = null;
  try {
    await harness.gateway.request("gs.usrLand.harvest", { landId: 1001 });
  } catch (error) {
    caught = error;
  }
  assert.equal(isUserStoppedError(caught), true);
  assert.equal(caught?.transportRequestStarted, false);
  assert.equal(harness.rawCalls.length, 0);
  assert.equal(harness.guard.getPendingSettlement(), null);
  assert.equal(fs.existsSync(harness.pendingPath), false);
  const after = harness.guard.getState();
  assert.equal(after.invalid, false);
  assert.equal(after.stateRevision, before.stateRevision, "未开始的受保护动作不得改状态");
  assert.equal(after.settlementResolution ?? null, null);
});

test("a stop arriving after the underlying send still stays unknown and never becomes confirmed", async (t) => {
  const harness = createStopBoundaryHarness(t, {
    rawRequest: async (iface) => {
      if (iface === "gs.usrLand.harvest") throw createUserStoppedError("user-stop");
      if (iface === "gs.usr.lazySync") return { v: createHarvestSync() };
      return { v: {} };
    },
  });
  let caught = null;
  try {
    await harness.gateway.request("gs.usrLand.harvest", { landId: 1001 });
  } catch (error) {
    caught = error;
  }
  assert.equal(isUserStoppedError(caught), true);
  assert.equal(caught?.transportRequestStarted, true, "底层发送已调用后必须保留 started=true");
  assert.equal(harness.rawCalls.filter((call) => call.iface === "gs.usrLand.harvest").length, 1);
  assert.equal(harness.rawCalls.filter((call) => call.iface === "gs.usr.lazySync").length, 1);
  const state = harness.guard.getState();
  assert.equal(state.invalid, true);
  assert.equal(state.invalidReason, "experience-guard-settlement-unresolved");
  assert.equal(state.breached, false);
  assert.equal(state.settlementResolution ?? null, null);
  assert.equal(fs.existsSync(harness.pendingPath), true, "真实已发后结果未知时 pending 必须保留");
  const pending = JSON.parse(fs.readFileSync(harness.pendingPath, "utf8"));
  assert.equal(pending.status, "unknown");
  assert.ok(caught?.automationClassification?.requestId);
  assert.equal(pending.requestId, caught.automationClassification.requestId);
  assert.equal(caught.automationClassification.settlement, "unknown");
  assert.equal(harness.guard.getPendingSettlement()?.status, "unknown");
});

test("stop while a harvest is in flight: settle its reply, block the queued next request, no retry", async (t) => {
  let releaseFirst = null;
  let harvestCalls = 0;
  let lazySyncCalls = 0;
  let harness = null;
  harness = createStopBoundaryHarness(t, {
    rawRequest: async (iface) => {
      if (iface === "gs.usr.lazySync") {
        lazySyncCalls += 1;
        return { v: harness.syncRef.current };
      }
      if (iface !== "gs.usrLand.harvest") return { v: {} };
      harvestCalls += 1;
      if (harvestCalls === 1) {
        return await new Promise((resolve) => { releaseFirst = resolve; });
      }
      return HARVEST_OK;
    },
  });
  const first = harness.gateway.request("gs.usrLand.harvest", { landId: 1001 });
  for (let i = 0; i < 100 && typeof releaseFirst !== "function"; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(typeof releaseFirst, "function", "第一个请求应已进入底层等待");
  const second = harness.gateway.request("gs.usrLand.harvest", { landId: 1002 });
  const secondOutcome = second.then(
    (value) => ({ value }),
    (error) => ({ error }),
  );
  // 停止通知在第一个 harvest 已发、尚未回包时到达。
  await writeAutomationStopRequest(harness.stopPath, "user-stop");
  releaseFirst(HARVEST_OK);
  const firstValue = await first;
  assert.equal(firstValue?.v?.$usrTot?.data?.lvlExp, 79_300, "已发在途的回包必须照常返回并落账");
  const { error } = await secondOutcome;
  assert.equal(isUserStoppedError(error), true);
  assert.equal(error?.transportRequestStarted, false);
  assert.equal(harvestCalls, 1, "停后排队请求不得发送，也不得自动重试");
  assert.equal(lazySyncCalls, 1);
  assert.equal(harness.rawCalls.filter((call) => call.iface === "gs.usrLand.harvest").length, 1);
  const state = harness.guard.getState();
  assert.equal(state.invalid, false);
  assert.equal(state.breached, false);
  assert.equal(harness.guard.getPendingSettlement(), null);
  assert.equal(fs.existsSync(harness.pendingPath), false);
});
