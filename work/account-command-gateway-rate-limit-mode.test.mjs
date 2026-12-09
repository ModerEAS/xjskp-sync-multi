import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  isRequestRateLimitedError,
} from "./rate-limit-guard.mjs";
import {
  createPersistentExperienceLevelGuard,
} from "./experience-guard-state.mjs";
import {
  createGateway,
} from "./account-command-gateway-test-support.mjs";

test("gateway rate limit guard observes a server rate-limit error and backoff", async () => {
  const rateLimitedError = new Error("submit failed");
  rateLimitedError.errMsg = { code: 263, msg: "操作过于频繁" };
  const transportCalls = [];
  const gateway = createGateway({
    async request(iface, args) {
      transportCalls.push(iface);
      throw rateLimitedError;
    },
  });

  await assert.rejects(
    gateway.request("gs.orderTeam.submitOrder", {}),
    (error) => error === rateLimitedError,
  );
  assert.deepEqual(transportCalls, ["gs.orderTeam.submitOrder"]);

  const state = gateway.getRateLimitState();
  assert.ok(state["gs.orderTeam.submitOrder"], "rate limit state should track the iface");
  assert.equal(state["gs.orderTeam.submitOrder"].rateLimitedCount, 1);
  assert.equal(state["gs.orderTeam.submitOrder"].backoffCount, 1);
  assert.ok(state["gs.orderTeam.submitOrder"].backoffRemainingMs > 0);
});

test("gateway rate limit guard does not backoff unrelated errors", async () => {
  const transportError = new Error("water drop shortage");
  transportError.errMsg = { code: 301, param: { iid: 7 } };
  let calls = 0;
  const gateway = createGateway({
    async request() {
      calls += 1;
      throw transportError;
    },
  });

  await assert.rejects(gateway.request("gs.usrLand.water", {}), transportError);
  assert.equal(calls, 1);
  const state = gateway.getRateLimitState();
  assert.deepEqual(state, {}, "unrelated errors must not create rate limit state");
});

test("gateway rate limit guard is per-interface", async () => {
  let submitCalls = 0;
  let harvestCalls = 0;
  const gateway = createGateway({
    async request(iface) {
      if (iface === "gs.orderTeam.submitOrder") {
        submitCalls += 1;
        const err = new Error("submit rate limited");
        err.errMsg = { type: 263 };
        throw err;
      }
      harvestCalls += 1;
      return { v: {} };
    },
  });

  await assert.rejects(gateway.request("gs.orderTeam.submitOrder", {}), /submit rate limited/);
  await gateway.request("gs.usrLand.harvest", {});
  assert.equal(submitCalls, 1);
  assert.equal(harvestCalls, 1);

  const state = gateway.getRateLimitState();
  assert.ok(state["gs.orderTeam.submitOrder"]);
  assert.equal(state["gs.usrLand.harvest"], undefined, "harvest must not be rate limited");
});

test("gateway rate limit guard can be overridden with injected options", async () => {
  let rateLimitedCallbackCalls = 0;
  const rateLimitedError = new Error("rate limited");
  rateLimitedError.errMsg = { code: 263 };
  const gateway = createGateway(
    {
      async request() {
        throw rateLimitedError;
      },
    },
    {
      rateLimitWindowMs: 500,
      rateLimitMaxRequestsPerWindow: 1,
      rateLimitMinBackoffMs: 100,
      rateLimitMaxBackoffMs: 1_000,
      onRateLimited: () => {
        rateLimitedCallbackCalls += 1;
      },
    },
  );

  await assert.rejects(gateway.request("gs.orderTeam.submitOrder", {}), rateLimitedError);
  assert.equal(rateLimitedCallbackCalls, 1);
  const state = gateway.getRateLimitState();
  assert.equal(state["gs.orderTeam.submitOrder"].backoffCount, 1);
});

test("isRequestRateLimitedError is exported from the rate limit guard module", () => {
  const err = new Error("x");
  err.errMsg = { code: 263 };
  assert.equal(isRequestRateLimitedError(err), true);
  assert.equal(isRequestRateLimitedError(new Error("nope")), false);
});

test("follow mode auto-follows a level-up observed before an action instead of blocking it", async (t) => {
  const dir = fs.mkdtempSync(path.join(process.env.TEMP || process.cwd(), "account-gateway-follow-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const statePath = path.join(dir, "follow.json");
  const levelGuard = createPersistentExperienceLevelGuard({
    profileId: "9905",
    statePath,
    experienceGuardMode: "follow",
  });
  levelGuard.observeAuthoritative({
    level: 8,
    currentExp: 147,
    requiredExp: 5_000,
    enabled: true,
    source: "account-session-start",
  });
  assert.equal(levelGuard.getState().ceilingLevel, 8);

  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?follow-mode-guard=${Date.now()}`
  );
  const calls = [];
  const gateway = createAutomationAccountCommandGateway({
    async request(iface) {
      calls.push(iface);
      // 动作前权威刷新：9905 已经从 8 级升到 9 级（公会解锁测试的目标就是让它一直涨）。
      if (iface === "gs.usr.lazySync") {
        return { v: { $usrTot: { data: { lvl: 9, lvlExp: 80, nextExp: 6_000 } } } };
      }
      return { v: {} };
    },
  }, "token", {
    $usrTot: { data: { lvl: 8, lvlExp: 147, nextExp: 5_000 } },
    usrLandTot: { usrLand: { landMap: { 1001: { flowerId: 23108, state: 3 } } } },
    cultivateTot: { cultivateMap: { 23108: { flowerId: 23108, lvl: 1 } } },
  }, {
    profileId: "9905",
    experienceLevelGuard: levelGuard,
    experienceConfig: {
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
    },
    getExperienceGuardThresholdPercent: () => 0.5,
    getExperienceGuardMode: () => "follow",
  });

  await gateway.request("gs.usrLand.harvest", { landId: 1001 });

  const state = levelGuard.getState();
  assert.equal(state.breached, false);
  assert.equal(state.ceilingLevel, 9);
  assert.equal(state.armedLevel, 9);
  assert.equal(state.autoFollowCount, 1);
  assert.equal(
    calls.filter((iface) => iface === "gs.usrLand.harvest").length,
    1,
    "follow 模式不该把正常升级当成熔断而拦下有经验动作",
  );
});

test("protect mode still blocks the same level-up for the production account", async (t) => {
  const dir = fs.mkdtempSync(path.join(process.env.TEMP || process.cwd(), "account-gateway-protect-parity-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const statePath = path.join(dir, "protect.json");
  // 不传 experienceGuardMode：默认必须是 protect（主号 2088452519744405 的生产行为）。
  const levelGuard = createPersistentExperienceLevelGuard({
    profileId: "2088452519744405",
    statePath,
  });
  levelGuard.observeAuthoritative({
    level: 8,
    currentExp: 147,
    requiredExp: 5_000,
    enabled: true,
    source: "account-session-start",
  });
  assert.equal(levelGuard.getState().breached, false);

  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?protect-parity-guard=${Date.now()}`
  );
  const calls = [];
  const gateway = createAutomationAccountCommandGateway({
    async request(iface) {
      calls.push(iface);
      if (iface === "gs.usr.lazySync") {
        return { v: { $usrTot: { data: { lvl: 9, lvlExp: 80, nextExp: 6_000 } } } };
      }
      return { v: {} };
    },
  }, "token", {
    $usrTot: { data: { lvl: 8, lvlExp: 147, nextExp: 5_000 } },
    usrLandTot: { usrLand: { landMap: { 1001: { flowerId: 23108, state: 3 } } } },
    cultivateTot: { cultivateMap: { 23108: { flowerId: 23108, lvl: 1 } } },
  }, {
    profileId: "2088452519744405",
    experienceLevelGuard: levelGuard,
    experienceConfig: {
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
    },
    getExperienceGuardThresholdPercent: () => 0.5,
  });

  await assert.rejects(
    gateway.request("gs.usrLand.harvest", { landId: 1001 }),
    (error) => error?.experienceGuard?.reason === "experience-level-ceiling-breached",
  );
  assert.equal(levelGuard.getState().breached, true);
  assert.equal(levelGuard.getState().ceilingLevel, 8);
});
