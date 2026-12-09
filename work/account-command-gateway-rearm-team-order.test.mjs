import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  createExperienceGuardRearmRequest,
  createPersistentExperienceLevelGuard,
} from "./experience-guard-state.mjs";
import {
  createHarvestExperienceConfig,
} from "./account-command-gateway-test-support.mjs";

test("an active team reward bypasses explicit rearm and does not interrupt the flow", async (t) => {
  const dir = fs.mkdtempSync(path.join(process.env.TEMP || process.cwd(), "account-gateway-rearm-recovery-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const statePath = path.join(dir, "main.json");
  const levelGuard = createPersistentExperienceLevelGuard({ profileId: "main", statePath });
  levelGuard.observeAuthoritative({
    level: 19,
    currentExp: 79_000,
    requiredExp: 81_400,
    accountUid: "account-a",
    serverIdx: 1,
    enabled: true,
  });
  levelGuard.observeAuthoritative({
    level: 20,
    currentExp: 1,
    requiredExp: 100_000,
    accountUid: "account-a",
    serverIdx: 1,
    enabled: true,
  });
  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?protected-rearm-recovery=${Date.now()}`
  );
  const calls = [];
  const gateway = createAutomationAccountCommandGateway({
    async request(iface) {
      calls.push(iface);
      if (iface === "gs.usr.lazySync") {
        return { v: {} };
      }
      return { v: {} };
    },
  }, "token", {
    $loginServerIdx: 1,
    $usrTot: { data: { id: "account-a", lvl: 20, lvlExp: 1, nextExp: 100_000 } },
    orderTeamTot: { orderTeam: { status: 3, orderNum: 160 } },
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
    requestId: "rearm-via-protected-request",
  });

  await gateway.request("gs.orderTeam.recvRwd", {});

  assert.deepEqual(calls, ["gs.orderTeam.recvRwd"]);
  assert.equal(levelGuard.getDecision({ enabled: true }).blocked, true);
  assert.equal(levelGuard.getState().lastAppliedRearmRequestId ?? null, null);
  assert.equal(levelGuard.getPendingRearm().requestId, "rearm-via-protected-request");
});

test("startup authority evidence applies an already pending rearm before the gateway becomes usable", async (t) => {
  const dir = fs.mkdtempSync(path.join(process.env.TEMP || process.cwd(), "account-gateway-startup-rearm-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const statePath = path.join(dir, "main.json");
  const levelGuard = createPersistentExperienceLevelGuard({ profileId: "main", statePath });
  levelGuard.observeAuthoritative({
    level: 19,
    currentExp: 79_000,
    requiredExp: 81_400,
    accountUid: "account-a",
    serverIdx: 1,
    enabled: true,
  });
  levelGuard.observeAuthoritative({
    level: 20,
    currentExp: 1,
    requiredExp: 100_000,
    accountUid: "account-a",
    serverIdx: 1,
    enabled: true,
  });
  const request = createExperienceGuardRearmRequest({
    profileId: "main",
    statePath,
    expectedStateRevision: levelGuard.getState().stateRevision,
    confirmed: true,
    requestId: "startup-pending-rearm",
  });
  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?startup-pending-rearm=${Date.now()}`
  );

  const gateway = createAutomationAccountCommandGateway({
    async request() {
      throw new Error("startup rearm must not need another request");
    },
  }, "token", {
    $loginServerIdx: 1,
    $usrTot: { data: { id: "account-a", lvl: 20, lvlExp: 2, nextExp: 100_000 } },
  }, {
    profileId: "main",
    experienceLevelGuard: levelGuard,
    initialAuthorityEligibleRearmRequestId: request.requestId,
    getExperienceGuardThresholdPercent: () => 2,
  });

  assert.equal(levelGuard.getDecision({ enabled: true }).blocked, false);
  assert.equal(levelGuard.getState().lastAppliedRearmRequestId, "startup-pending-rearm");
  assert.equal(levelGuard.getPendingRearm(), null);
  assert.equal(gateway.getSyncValue().$experienceGuardState.breached, false);
});

test("unexpected experience does not interrupt an already-started team-order command", async () => {
  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?none-unexpected-pending=${Date.now()}`
  );
  const calls = [];
  const gateway = createAutomationAccountCommandGateway({
    async request(iface) {
      calls.push(iface);
      if (iface === "gs.usrLand.water") {
        return { v: { $usrTot: { data: { lvl: 20, lvlExp: 2, nextExp: 100_000 } } } };
      }
      return { v: {} };
    },
  }, "token", {
    $usrTot: { data: { lvl: 20, lvlExp: 1, nextExp: 100_000 } },
  }, {
    profileId: "main",
    getExperienceGuardThresholdPercent: () => 2,
  });

  await gateway.request("gs.usrLand.water", { landId: 1001 });
  await gateway.request("gs.orderTeam.takeOrder", {});
  assert.deepEqual(calls, ["gs.usrLand.water", "gs.orderTeam.takeOrder"]);
});

test("a corrupt rearm marker does not interrupt a team-order command", async (t) => {
  const dir = fs.mkdtempSync(path.join(process.env.TEMP || process.cwd(), "account-gateway-corrupt-rearm-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const statePath = path.join(dir, "main.json");
  const levelGuard = createPersistentExperienceLevelGuard({ profileId: "main", statePath });
  levelGuard.observeAuthoritative({ level: 20, currentExp: 1, requiredExp: 100_000, enabled: true });
  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?corrupt-rearm-marker=${Date.now()}`
  );
  const calls = [];
  const gateway = createAutomationAccountCommandGateway({
    async request(iface) {
      calls.push(iface);
      return { v: {} };
    },
  }, "token", {
    $usrTot: { data: { lvl: 20, lvlExp: 1, nextExp: 100_000 } },
  }, {
    profileId: "main",
    experienceLevelGuard: levelGuard,
    getExperienceGuardThresholdPercent: () => 2,
  });
  fs.writeFileSync(path.join(dir, "main.rearm.json"), "{broken", "utf8");

  await gateway.request("gs.orderTeam.takeOrder", {});
  assert.deepEqual(calls, ["gs.orderTeam.takeOrder"]);
});

test("active team reward does not depend on persistent intent writes", async (t) => {
  const dir = fs.mkdtempSync(path.join(process.env.TEMP || process.cwd(), "account-gateway-intent-write-failure-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const statePath = path.join(dir, "main.json");
  const settlementPath = `${statePath}.settlement-pending.json`;
  const guardedFs = {
    ...fs,
    renameSync(source, destination) {
      if (path.resolve(destination) === path.resolve(settlementPath)) {
        const error = new Error("controlled intent disk full");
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
  levelGuard.observeAuthoritative({ level: 20, currentExp: 1, requiredExp: 100_000, enabled: true });
  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?intent-write-failure=${Date.now()}`
  );
  const calls = [];
  const gateway = createAutomationAccountCommandGateway({
    async request(iface) {
      calls.push(iface);
      if (iface === "gs.usr.lazySync") {
        return { v: { $usrTot: { data: { lvl: 20, lvlExp: 2, nextExp: 100_000 } } } };
      }
      return { v: {} };
    },
  }, "token", {
    $usrTot: { data: { lvl: 20, lvlExp: 1, nextExp: 100_000 } },
    orderTeamTot: { orderTeam: { status: 3, orderNum: 160 } },
  }, {
    profileId: "main",
    experienceLevelGuard: levelGuard,
    getExperienceGuardThresholdPercent: () => 2,
  });

  await gateway.request("gs.orderTeam.recvRwd", {});
  assert.deepEqual(calls, ["gs.orderTeam.recvRwd"]);
  assert.equal(fs.existsSync(settlementPath), false);
});

test("team-order transitions are not interrupted by experience rearm state", async (t) => {
  const cases = [
    ["gs.orderTeam.takeOrder", { isAgree: true, isCost: false }],
    ["gs.orderTeam.takeStoredOrder", { npcId: 7 }],
    ["gs.orderTeam.submitOrder", {}],
  ];
  for (const [iface, args] of cases) {
    const dir = fs.mkdtempSync(path.join(process.env.TEMP || process.cwd(), "account-gateway-team-transition-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const statePath = path.join(dir, "main.json");
    const levelGuard = createPersistentExperienceLevelGuard({ profileId: "main", statePath });
    levelGuard.observeAuthoritative({
      level: 19,
      currentExp: 79_000,
      requiredExp: 81_400,
      accountUid: "account-a",
      serverIdx: 1,
      enabled: true,
    });
    const { createAutomationAccountCommandGateway } = await import(
      `./inspect-garden-dryrun.mjs?team-transition-post-refresh-${iface}-${Date.now()}`
    );
    const calls = [];
    const gateway = createAutomationAccountCommandGateway({
      async request(requestIface) {
        calls.push(requestIface);
        return { v: {} };
      },
    }, "token", {
      $loginServerIdx: 1,
      $usrTot: { data: { id: "account-a", lvl: 19, lvlExp: 79_000, nextExp: 81_400 } },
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
      requestId: `team-transition-post-refresh-${iface}`,
    });

    await gateway.request(iface, args);

    assert.deepEqual(calls, [iface]);
    assert.equal(fs.existsSync(`${statePath}.settlement-pending.json`), false);
  }
});

test("an inconclusive team reward response does not interrupt the team-order flow", async (t) => {
  const dir = fs.mkdtempSync(path.join(process.env.TEMP || process.cwd(), "account-gateway-post-action-authority-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const statePath = path.join(dir, "main.json");
  const levelGuard = createPersistentExperienceLevelGuard({ profileId: "main", statePath });
  levelGuard.observeAuthoritative({
    level: 19,
    currentExp: 79_000,
    requiredExp: 81_400,
    accountUid: "account-a",
    serverIdx: 1,
    enabled: true,
  });
  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?post-action-authority=${Date.now()}`
  );
  const calls = [];
  let lazyCount = 0;
  const gateway = createAutomationAccountCommandGateway({
    async request(iface) {
      calls.push(iface);
      if (iface === "gs.usr.lazySync") {
        lazyCount += 1;
        const level = lazyCount === 1 ? 19 : 20;
        return {
          v: {
            $usrTot: {
              data: {
                id: "account-a",
                lvl: level,
                lvlExp: level === 19 ? 79_000 : 1,
                nextExp: level === 19 ? 81_400 : 100_000,
              },
            },
          },
        };
      }
      return { v: {} };
    },
  }, "token", {
    $loginServerIdx: 1,
    $usrTot: { data: { id: "account-a", lvl: 19, lvlExp: 79_000, nextExp: 81_400 } },
    orderTeamTot: { orderTeam: { status: 3, orderNum: 160 } },
  }, {
    profileId: "main",
    experienceLevelGuard: levelGuard,
    getExperienceGuardThresholdPercent: () => 2,
  });

  await gateway.request("gs.orderTeam.recvRwd", {});

  assert.deepEqual(calls, ["gs.orderTeam.recvRwd"]);
  assert.equal(levelGuard.getState().breached, false);
  assert.equal(levelGuard.getState().lastAuthoritativeLevel, 19);
  assert.equal(fs.existsSync(`${statePath}.settlement-pending.json`), false);
});

test("team-order submit uses action spacing without a persistent settlement intent", async (t) => {
  const dir = fs.mkdtempSync(path.join(process.env.TEMP || process.cwd(), "account-gateway-team-action-lock-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const statePath = path.join(dir, "main.json");
  const levelGuard = createPersistentExperienceLevelGuard({ profileId: "main", statePath });
  levelGuard.observeAuthoritative({
    level: 19,
    currentExp: 79_000,
    requiredExp: 81_400,
    accountUid: "account-a",
    serverIdx: 1,
    enabled: true,
  });
  createExperienceGuardRearmRequest({
    profileId: "main",
    statePath,
    expectedStateRevision: levelGuard.getState().stateRevision,
    confirmed: true,
    requestId: "team-action-lock",
  });

  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?team-action-lock=${Date.now()}`
  );
  const calls = [];
  let releaseActionLock;
  let actionLockStartedResolve;
  const actionLockReleased = new Promise((resolve) => {
    releaseActionLock = resolve;
  });
  const actionLockStarted = new Promise((resolve) => {
    actionLockStartedResolve = resolve;
  });
  const gateway = createAutomationAccountCommandGateway({
    async request(iface) {
      calls.push(iface);
      return { v: {} };
    },
  }, "token", {
    $loginServerIdx: 1,
    $usrTot: { data: { id: "account-a", lvl: 19, lvlExp: 79_000, nextExp: 81_400 } },
  }, {
    profileId: "main",
    experienceLevelGuard: levelGuard,
    getExperienceGuardThresholdPercent: () => 2,
    teamOrderActionSleep: async (milliseconds) => {
      assert.equal(milliseconds, 300);
      actionLockStartedResolve();
      await actionLockReleased;
    },
  });

  const request = gateway.request("gs.orderTeam.submitOrder", {});
  await Promise.race([
    actionLockStarted,
    new Promise((_, reject) => setTimeout(
      () => reject(new Error("team-order action lock did not start")),
      500,
    )),
  ]);
  assert.deepEqual(calls, [
    "gs.orderTeam.submitOrder",
  ]);
  assert.equal(fs.existsSync(`${statePath}.settlement-pending.json`), false);
  releaseActionLock();
  await request;
});

test("team-order submit transport uncertainty is left to team-order truth reconciliation", async (t) => {
  const dir = fs.mkdtempSync(path.join(process.env.TEMP || process.cwd(), "account-gateway-team-submit-uncertain-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const statePath = path.join(dir, "main.json");
  const levelGuard = createPersistentExperienceLevelGuard({ profileId: "main", statePath });
  levelGuard.observeAuthoritative({
    level: 31,
    currentExp: 103_931,
    requiredExp: 2_204_000,
    accountUid: "account-a",
    serverIdx: 726,
    enabled: true,
  });
  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?team-submit-uncertain=${Date.now()}`
  );
  const gateway = createAutomationAccountCommandGateway({
    async request(iface) {
      if (iface === "gs.usr.lazySync") return { v: {} };
      throw new Error("WS closed while waiting for gs.orderTeam.submitOrder");
    },
  }, "token", {
    $loginServerIdx: 726,
    $usrTot: { data: { id: "account-a", lvl: 31, lvlExp: 103_931, nextExp: 2_204_000 } },
  }, {
    profileId: "main",
    experienceLevelGuard: levelGuard,
    getExperienceGuardThresholdPercent: () => 0.2,
  });

  await assert.rejects(
    gateway.request("gs.orderTeam.submitOrder", {}),
    /WS closed while waiting for gs\.orderTeam\.submitOrder/,
  );
  assert.equal(fs.existsSync(`${statePath}.settlement-pending.json`), false);
  assert.equal(levelGuard.getDecision({ enabled: true }).blocked, false);
});

test("a protected action timeout is classified as unknown settlement, rethrown, and durable across restart", async (t) => {
  const dir = fs.mkdtempSync(path.join(process.env.TEMP || process.cwd(), "account-gateway-unknown-settlement-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const statePath = path.join(dir, "main.json");
  const levelGuard = createPersistentExperienceLevelGuard({ profileId: "main", statePath });
  levelGuard.observeAuthoritative({
    level: 20,
    currentExp: 1,
    requiredExp: 100_000,
    accountUid: "account-a",
    serverIdx: 1,
    enabled: true,
  });
  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?unknown-settlement=${Date.now()}`
  );
  const timeout = new Error("WS closed while waiting for gs.usrLand.harvest");
  const calls = [];
  const gateway = createAutomationAccountCommandGateway({
    async request(iface) {
      calls.push(iface);
      if (iface === "gs.usr.lazySync") {
        return { v: {
          $usrTot: { data: { id: "account-a", lvl: 20, lvlExp: 1, nextExp: 100_000 } },
          usrLandTot: { usrLand: { landMap: { 1001: { landId: 1001, flowerId: 23001, state: 3, harvestCnt: 1, nextTime: "2026-06-16T00:00:00.000Z" } } } },
        } };
      }
      if (iface === "gs.usrLand.harvest") throw timeout;
      throw new Error(`unexpected iface ${iface}`);
    },
  }, "token", {
    $loginServerIdx: 1,
    $usrTot: { data: { id: "account-a", lvl: 20, lvlExp: 1, nextExp: 100_000 } },
    usrLandTot: { usrLand: { landMap: { 1001: { landId: 1001, flowerId: 23001, state: 3, harvestCnt: 1, nextTime: "2026-06-16T00:00:00.000Z" } } } },
    cultivateTot: { cultivateMap: { 23001: { flowerId: 23001, lvl: 1 } } },
  }, {
    profileId: "main",
    experienceLevelGuard: levelGuard,
    experienceConfig: createHarvestExperienceConfig(),
    getExperienceGuardThresholdPercent: () => 1,
  });

  await assert.rejects(
    gateway.request("gs.usrLand.harvest", { landId: 1001 }),
    (error) => (
      error === timeout
      && error.automationClassification?.category === "settlement-unknown"
      && error.automationClassification?.phase === "request-in-flight"
    ),
  );
  assert.deepEqual(calls, ["gs.usr.lazySync", "gs.usrLand.harvest"]);
  assert.equal(levelGuard.getPendingSettlement().status, "unknown");
  assert.equal(levelGuard.getPendingSettlement().iface, "gs.usrLand.harvest");
  assert.equal(levelGuard.getDecision({ enabled: true }).reason, "experience-guard-settlement-unresolved");

  const restarted = createPersistentExperienceLevelGuard({ profileId: "main", statePath });
  assert.equal(restarted.getDecision({ enabled: true }).blocked, true);
  assert.equal(restarted.getPendingSettlement().requestId, levelGuard.getPendingSettlement().requestId);
});

test("a protected action post-response authority failure is distinct from transport unknown settlement", async (t) => {
  const dir = fs.mkdtempSync(path.join(process.env.TEMP || process.cwd(), "account-gateway-post-verification-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const statePath = path.join(dir, "main.json");
  const levelGuard = createPersistentExperienceLevelGuard({ profileId: "main", statePath });
  levelGuard.observeAuthoritative({ level: 20, currentExp: 1, requiredExp: 100_000, enabled: true });
  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?post-verification-classification=${Date.now()}`
  );
  let lazyCount = 0;
  const verificationError = new Error("WS closed while waiting for gs.usr.lazySync");
  const gateway = createAutomationAccountCommandGateway({
    async request(iface) {
      if (iface === "gs.usr.lazySync") {
        lazyCount += 1;
        if (lazyCount > 1) throw verificationError;
        return { v: {
          $usrTot: { data: { lvl: 20, lvlExp: 1, nextExp: 100_000 } },
          usrLandTot: { usrLand: { landMap: { 1001: { landId: 1001, flowerId: 23001, state: 3, harvestCnt: 1, nextTime: "2026-06-16T00:00:00.000Z" } } } },
          cultivateTot: { cultivateMap: { 23001: { flowerId: 23001, lvl: 1 } } },
        } };
      }
      if (iface === "gs.usrLand.harvest") return { v: {} };
      throw new Error(`unexpected iface ${iface}`);
    },
  }, "token", {
    $usrTot: { data: { lvl: 20, lvlExp: 1, nextExp: 100_000 } },
    usrLandTot: { usrLand: { landMap: { 1001: { landId: 1001, flowerId: 23001, state: 3, harvestCnt: 1, nextTime: "2026-06-16T00:00:00.000Z" } } } },
    cultivateTot: { cultivateMap: { 23001: { flowerId: 23001, lvl: 1 } } },
  }, {
    profileId: "main",
    experienceLevelGuard: levelGuard,
    experienceConfig: createHarvestExperienceConfig(),
    getExperienceGuardThresholdPercent: () => 1,
  });

  await assert.rejects(
    gateway.request("gs.usrLand.harvest", { landId: 1001 }),
    (error) => (
      error === verificationError
      && error.automationClassification?.category === "post-action-verification-failed"
      && error.automationClassification?.phase === "post-action-verification"
    ),
  );
  assert.equal(levelGuard.getPendingSettlement().failureCategory, "post-action-verification-failed");
  assert.equal(levelGuard.getDecision({ enabled: true }).blocked, true);
});

test("a known business rejection completes the protected intent without a verification retry", async (t) => {
  const dir = fs.mkdtempSync(path.join(process.env.TEMP || process.cwd(), "account-gateway-business-rejection-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const statePath = path.join(dir, "main.json");
  const levelGuard = createPersistentExperienceLevelGuard({ profileId: "main", statePath });
  levelGuard.observeAuthoritative({ level: 20, currentExp: 1, requiredExp: 100_000, enabled: true });
  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?business-rejection=${Date.now()}`
  );
  const calls = [];
  const gateway = createAutomationAccountCommandGateway({
    async request(iface) {
      calls.push(iface);
      if (iface === "gs.usr.lazySync") {
        return { v: {
          $usrTot: { data: { lvl: 20, lvlExp: 1, nextExp: 100_000 } },
          usrLandTot: { usrLand: { landMap: { 1001: { landId: 1001, flowerId: 23001, state: 3, harvestCnt: 1, nextTime: "2026-06-16T00:00:00.000Z" } } } },
          cultivateTot: { cultivateMap: { 23001: { flowerId: 23001, lvl: 1 } } },
        } };
      }
      if (iface === "gs.usrLand.harvest") {
        return { v: {}, m: { code: 301, msg: "土地状态已变化" } };
      }
      throw new Error(`unexpected iface ${iface}`);
    },
  }, "token", {
    $usrTot: { data: { lvl: 20, lvlExp: 1, nextExp: 100_000 } },
    usrLandTot: { usrLand: { landMap: { 1001: { landId: 1001, flowerId: 23001, state: 3, harvestCnt: 1, nextTime: "2026-06-16T00:00:00.000Z" } } } },
    cultivateTot: { cultivateMap: { 23001: { flowerId: 23001, lvl: 1 } } },
  }, {
    profileId: "main",
    experienceLevelGuard: levelGuard,
    experienceConfig: createHarvestExperienceConfig(),
    getExperienceGuardThresholdPercent: () => 1,
  });

  const raw = await gateway.request("gs.usrLand.harvest", { landId: 1001 });
  assert.equal(raw.m.code, 301);
  assert.deepEqual(calls, ["gs.usr.lazySync", "gs.usrLand.harvest"]);
  assert.equal(levelGuard.getPendingSettlement(), null);
  assert.equal(levelGuard.getDecision({ enabled: true }).blocked, false);
});
