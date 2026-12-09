import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  createExperienceGuardRearmRequest,
  createPersistentExperienceLevelGuard,
} from "./experience-guard-state.mjs";

test("persistent level breach is durable before the reward resolves and blocks later experience actions", async (t) => {
  const dir = fs.mkdtempSync(path.join(process.env.TEMP || process.cwd(), "account-gateway-level-guard-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const statePath = path.join(dir, "main.json");
  const levelGuard = createPersistentExperienceLevelGuard({ profileId: "main", statePath });
  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?persistent-level-guard=${Date.now()}`
  );
  const calls = [];
  const transport = {
    async request(iface, args) {
      calls.push([iface, args?.landId ?? null]);
      if (iface === "gs.usr.lazySync") {
        return { v: { $usrTot: { data: { lvl: 19, lvlExp: 79_290, nextExp: 81_400 } } } };
      }
      if (iface === "gs.usrLand.harvest") {
        return { v: { $usrTot: { data: { lvl: 20, lvlExp: 1, nextExp: 100_000 } } } };
      }
      return { v: {} };
    },
  };
  const experienceConfig = {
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
  const sync = {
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
  const gateway = createAutomationAccountCommandGateway(transport, "token", sync, {
    profileId: "main",
    experienceLevelGuard: levelGuard,
    experienceConfig,
    getExperienceGuardThresholdPercent: () => 2,
  });

  await gateway.request("gs.usrLand.harvest", { landId: 1001 });
  assert.equal(levelGuard.getState().breached, true);
  assert.equal(JSON.parse(fs.readFileSync(statePath, "utf8")).breached, true);
  await assert.rejects(
    gateway.request("gs.usrLand.harvest", { landId: 1002 }),
    (error) => (
      error?.reason === "experience-action-blocked"
      && error?.experienceGuard?.reason === "experience-level-ceiling-breached"
    ),
  );
  await gateway.request("gs.usrLand.refresh", {});

  assert.equal(
    calls.filter(([iface]) => iface === "gs.usrLand.harvest").length,
    1,
  );
  assert.equal(calls.some(([iface]) => iface === "gs.usrLand.refresh"), true);
});

test("sticky level breach does not interrupt an already-started team-order flow", async (t) => {
  const dir = fs.mkdtempSync(path.join(process.env.TEMP || process.cwd(), "account-gateway-sticky-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const levelGuard = createPersistentExperienceLevelGuard({
    profileId: "main",
    statePath: path.join(dir, "main.json"),
  });
  levelGuard.observeAuthoritative({ level: 19, currentExp: 100, requiredExp: 1_000, enabled: true });
  levelGuard.observeAuthoritative({ level: 20, currentExp: 1, requiredExp: 2_000, enabled: true });
  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?sticky-level-guard=${Date.now()}`
  );
  const calls = [];
  const gateway = createAutomationAccountCommandGateway({
    async request(iface) {
      calls.push(iface);
      return { v: {} };
    },
  }, "token", {
    $usrTot: { data: { lvl: 20, lvlExp: 1, nextExp: 2_000 } },
    orderTeamTot: { orderTeam: { status: 3 } },
  }, {
    profileId: "main",
    experienceLevelGuard: levelGuard,
    getExperienceGuardThresholdPercent: () => 2,
  });

  await gateway.request("gs.orderTeam.takeOrder", {});
  await gateway.request("gs.orderTeam.recvRwd", {});
  await gateway.request("gs.usrLand.refresh", {});
  assert.deepEqual(calls, [
    "gs.orderTeam.takeOrder",
    "gs.orderTeam.recvRwd",
    "gs.usrLand.refresh",
  ]);
});

test("external-session level-up is reported as a ceiling breach and never as refresh failure", async (t) => {
  const dir = fs.mkdtempSync(path.join(process.env.TEMP || process.cwd(), "account-gateway-external-level-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const levelGuard = createPersistentExperienceLevelGuard({
    profileId: "main",
    statePath: path.join(dir, "main.json"),
  });
  levelGuard.observeAuthoritative({ level: 19, currentExp: 79_000, requiredExp: 81_400, enabled: true });
  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?external-level-guard=${Date.now()}`
  );
  const calls = [];
  const gateway = createAutomationAccountCommandGateway({
    async request(iface) {
      calls.push(iface);
      if (iface === "gs.usr.lazySync") {
        return { v: { $usrTot: { data: { lvl: 20, lvlExp: 1, nextExp: 100_000 } } } };
      }
      return { v: {} };
    },
  }, "token", {
    $usrTot: { data: { lvl: 19, lvlExp: 79_000, nextExp: 81_400 } },
    usrLandTot: { usrLand: { landMap: { 1001: { flowerId: 23108, state: 3 } } } },
    cultivateTot: { cultivateMap: { 23108: { flowerId: 23108, lvl: 1 } } },
  }, {
    profileId: "main",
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
    getExperienceGuardThresholdPercent: () => 2,
  });

  await assert.rejects(
    gateway.request("gs.usrLand.harvest", { landId: 1001 }),
    (error) => (
      error?.experienceGuard?.reason === "experience-level-ceiling-breached"
      && error?.experienceGuard?.reason !== "experience-guard-refresh-failed"
    ),
  );
  assert.deepEqual(calls, ["gs.usr.lazySync"]);
});

test("active team reward bypasses an external-session level-up guard", async (t) => {
  const dir = fs.mkdtempSync(path.join(process.env.TEMP || process.cwd(), "account-gateway-team-authority-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const levelGuard = createPersistentExperienceLevelGuard({
    profileId: "main",
    statePath: path.join(dir, "main.json"),
  });
  levelGuard.observeAuthoritative({ level: 19, currentExp: 79_000, requiredExp: 81_400, enabled: true });
  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?team-external-level-guard=${Date.now()}`
  );
  const calls = [];
  const gateway = createAutomationAccountCommandGateway({
    async request(iface) {
      calls.push(iface);
      if (iface === "gs.usr.lazySync") {
        return { v: { $usrTot: { data: { lvl: 20, lvlExp: 1, nextExp: 100_000 } } } };
      }
      return { v: {} };
    },
  }, "token", {
    $usrTot: { data: { lvl: 19, lvlExp: 79_000, nextExp: 81_400 } },
    orderTeamTot: { orderTeam: { status: 3, orderNum: 160 } },
  }, {
    profileId: "main",
    experienceLevelGuard: levelGuard,
    getExperienceGuardThresholdPercent: () => 2,
  });

  await gateway.request("gs.orderTeam.recvRwd", {});
  assert.deepEqual(calls, ["gs.orderTeam.recvRwd"]);
});

test("a successful post-request authority no-change response consumes pending rearm from cached authority", async (t) => {
  const dir = fs.mkdtempSync(path.join(process.env.TEMP || process.cwd(), "account-gateway-empty-authority-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const statePath = path.join(dir, "main.json");
  const levelGuard = createPersistentExperienceLevelGuard({ profileId: "main", statePath });
  levelGuard.observeAuthoritative({ level: 19, currentExp: 79_000, requiredExp: 81_400, enabled: true });
  levelGuard.observeAuthoritative({ level: 20, currentExp: 1, requiredExp: 100_000, enabled: true });
  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?empty-authority-rearm=${Date.now()}`
  );
  const gateway = createAutomationAccountCommandGateway({
    async request(iface) {
      assert.equal(iface, "gs.usr.heartTick");
      return { v: {} };
    },
  }, "token", {
    $usrTot: { data: { lvl: 20, lvlExp: 1, nextExp: 100_000 } },
  }, {
    profileId: "main",
    experienceLevelGuard: levelGuard,
    getExperienceGuardThresholdPercent: () => 2,
  });
  createExperienceGuardRearmRequest({
    profileId: "main",
    statePath,
    expectedStateRevision: levelGuard.getState().stateRevision,
    confirmed: true,
    requestId: "rearm-empty-authority",
  });

  await gateway.request("gs.usr.heartTick", {});
  assert.equal(levelGuard.getDecision({ enabled: true }).blocked, false);
  assert.equal(levelGuard.getPendingRearm(), null);
});

test("an empty non-authority response cannot consume pending rearm", async (t) => {
  const dir = fs.mkdtempSync(path.join(process.env.TEMP || process.cwd(), "account-gateway-non-authority-rearm-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const statePath = path.join(dir, "main.json");
  const levelGuard = createPersistentExperienceLevelGuard({ profileId: "main", statePath });
  levelGuard.observeAuthoritative({ level: 19, currentExp: 79_000, requiredExp: 81_400, enabled: true });
  levelGuard.observeAuthoritative({ level: 20, currentExp: 1, requiredExp: 100_000, enabled: true });
  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?non-authority-rearm=${Date.now()}`
  );
  const gateway = createAutomationAccountCommandGateway({
    async request(iface) {
      assert.equal(iface, "gs.usrLand.refresh");
      return { v: {} };
    },
  }, "token", {
    $usrTot: { data: { lvl: 20, lvlExp: 1, nextExp: 100_000 } },
  }, {
    profileId: "main",
    experienceLevelGuard: levelGuard,
    getExperienceGuardThresholdPercent: () => 2,
  });
  createExperienceGuardRearmRequest({
    profileId: "main",
    statePath,
    expectedStateRevision: levelGuard.getState().stateRevision,
    confirmed: true,
    requestId: "rearm-non-authority",
  });

  await gateway.request("gs.usrLand.refresh", {});
  assert.equal(levelGuard.getDecision({ enabled: true }).blocked, true);
  assert.equal(levelGuard.getPendingRearm().requestId, "rearm-non-authority");
});

test("authority request already in flight before rearm cannot consume the new control request", async (t) => {
  const dir = fs.mkdtempSync(path.join(process.env.TEMP || process.cwd(), "account-gateway-inflight-rearm-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const statePath = path.join(dir, "main.json");
  const levelGuard = createPersistentExperienceLevelGuard({ profileId: "main", statePath });
  levelGuard.observeAuthoritative({ level: 19, currentExp: 79_000, requiredExp: 81_400, enabled: true });
  levelGuard.observeAuthoritative({ level: 20, currentExp: 1, requiredExp: 100_000, enabled: true });
  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?inflight-authority-rearm=${Date.now()}`
  );
  let resolveFirst;
  let firstStartedResolve;
  const firstStarted = new Promise((resolve) => {
    firstStartedResolve = resolve;
  });
  const firstResponse = new Promise((resolve) => {
    resolveFirst = resolve;
  });
  let requestCount = 0;
  const gateway = createAutomationAccountCommandGateway({
    async request(iface) {
      assert.equal(iface, "gs.usr.heartTick");
      requestCount += 1;
      if (requestCount === 1) {
        firstStartedResolve();
        return firstResponse;
      }
      return { v: { $usrTot: { data: { lvl: 20, lvlExp: 3, nextExp: 100_000 } } } };
    },
  }, "token", {
    $usrTot: { data: { lvl: 20, lvlExp: 1, nextExp: 100_000 } },
  }, {
    profileId: "main",
    experienceLevelGuard: levelGuard,
    getExperienceGuardThresholdPercent: () => 2,
  });

  const oldAuthority = gateway.request("gs.usr.heartTick", {});
  await firstStarted;
  createExperienceGuardRearmRequest({
    profileId: "main",
    statePath,
    expectedStateRevision: levelGuard.getState().stateRevision,
    confirmed: true,
    requestId: "rearm-after-request-start",
  });
  resolveFirst({ v: { $usrTot: { data: { lvl: 20, lvlExp: 2, nextExp: 100_000 } } } });
  await oldAuthority;
  assert.equal(levelGuard.getDecision({ enabled: true }).blocked, true);
  assert.equal(levelGuard.getPendingRearm().requestId, "rearm-after-request-start");

  await gateway.request("gs.usr.heartTick", {});
  assert.equal(levelGuard.getDecision({ enabled: true }).blocked, false);
  assert.equal(levelGuard.getPendingRearm(), null);
});

test("reward response cannot resolve when durable breach write fails and restart stays fail-closed", async (t) => {
  const dir = fs.mkdtempSync(path.join(process.env.TEMP || process.cwd(), "account-gateway-write-failure-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const statePath = path.join(dir, "main.json");
  let failMainStateWrites = false;
  const guardedFs = {
    ...fs,
    renameSync(source, destination) {
      if (failMainStateWrites && path.resolve(destination) === path.resolve(statePath)) {
        const error = new Error("controlled disk full");
        error.code = "ENOSPC";
        throw error;
      }
      return fs.renameSync(source, destination);
    },
  };
  const levelGuard = createPersistentExperienceLevelGuard({
    profileId: "main",
    statePath,
    fileSystem: guardedFs,
  });
  levelGuard.observeAuthoritative({ level: 19, currentExp: 79_000, requiredExp: 81_400, enabled: true });
  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?durable-write-failure=${Date.now()}`
  );
  const calls = [];
  const gateway = createAutomationAccountCommandGateway({
    async request(iface) {
      calls.push(iface);
      if (iface === "gs.usr.lazySync") {
        return { v: { $usrTot: { data: { lvl: 19, lvlExp: 79_000, nextExp: 81_400 } } } };
      }
      if (iface === "gs.usrLand.harvest") {
        failMainStateWrites = true;
        return { v: { $usrTot: { data: { lvl: 20, lvlExp: 1, nextExp: 100_000 } } } };
      }
      return { v: {} };
    },
  }, "token", {
    $usrTot: { data: { lvl: 19, lvlExp: 79_000, nextExp: 81_400 } },
    usrLandTot: { usrLand: { landMap: { 1001: { flowerId: 23108, state: 3 } } } },
    cultivateTot: { cultivateMap: { 23108: { flowerId: 23108, lvl: 1 } } },
  }, {
    profileId: "main",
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
    getExperienceGuardThresholdPercent: () => 2,
  });

  await assert.rejects(
    gateway.request("gs.usrLand.harvest", { landId: 1001 }),
    (error) => (
      error?.automationClassification?.category === "local-error"
      && /experience-guard-state-write-failed|experience-guard-settlement-unresolved/.test(
        error?.message || "",
      )
    ),
  );
  assert.deepEqual(calls, ["gs.usr.lazySync", "gs.usrLand.harvest"]);
  assert.equal(JSON.parse(fs.readFileSync(statePath, "utf8")).breached, false);
  assert.equal(fs.existsSync(`${statePath}.settlement-pending.json`), true);

  const restarted = createPersistentExperienceLevelGuard({ profileId: "main", statePath });
  assert.equal(restarted.getDecision({ enabled: true }).blocked, true);
  assert.equal(restarted.getDecision({ enabled: true }).reason, "experience-guard-settlement-unresolved");
});
