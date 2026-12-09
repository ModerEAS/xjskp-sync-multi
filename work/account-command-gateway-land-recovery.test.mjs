import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  createExperienceGuardSettlementRecoveryRequest,
  createPersistentExperienceLevelGuard,
} from "./experience-guard-state.mjs";
import {
  createHarvestExperienceConfig,
} from "./account-command-gateway-test-support.mjs";

test("a land refresh resolves an unknown harvest only when authoritative land state proves it settled", async (t) => {
  const dir = fs.mkdtempSync(path.join(process.env.TEMP || process.cwd(), "account-gateway-land-reconcile-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const statePath = path.join(dir, "main.json");
  const levelGuard = createPersistentExperienceLevelGuard({ profileId: "main", statePath });
  levelGuard.observeAuthoritative({ level: 20, currentExp: 1, requiredExp: 100_000, enabled: true });
  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?land-reconcile=${Date.now()}`
  );
  const timeout = new Error("WS closed while waiting for gs.usrLand.harvest");
  const matureSync = {
    $usrTot: { data: { lvl: 20, lvlExp: 1, nextExp: 100_000 } },
    usrLandTot: { usrLand: { landMap: { 1001: { landId: 1001, flowerId: 23001, state: 3, harvestCnt: 1, nextTime: "2026-06-16T00:00:00.000Z" } } } },
    cultivateTot: { cultivateMap: { 23001: { flowerId: 23001, lvl: 1 } } },
  };
  const firstGateway = createAutomationAccountCommandGateway({
    async request(iface) {
      if (iface === "gs.usr.lazySync") return { v: matureSync };
      if (iface === "gs.usrLand.harvest") throw timeout;
      throw new Error(`unexpected iface ${iface}`);
    },
  }, "token", matureSync, {
    profileId: "main",
    experienceLevelGuard: levelGuard,
    getExperienceGuardThresholdPercent: () => 1,
  });
  await assert.rejects(firstGateway.request("gs.usrLand.harvest", { landId: 1001 }), timeout);

  const restarted = createPersistentExperienceLevelGuard({ profileId: "main", statePath });
  const recoveredGateway = createAutomationAccountCommandGateway({
    async request(iface) {
      if (iface === "gs.usrLand.refresh") {
        return {
          v: {
            usrLandTot: {
              usrLand: {
                landMap: { 1001: { landId: 1001, flowerId: 23001, state: 2, nextTime: "2099-01-01T00:00:00.000Z" } },
              },
            },
            cultivateTot: { cultivateMap: { 23001: { flowerId: 23001, lvl: 1 } } },
          },
        };
      }
      throw new Error(`unexpected iface ${iface}`);
    },
  }, "token", matureSync, {
    profileId: "main",
    experienceLevelGuard: restarted,
    experienceConfig: createHarvestExperienceConfig(),
    getExperienceGuardThresholdPercent: () => 1,
  });

  await recoveredGateway.request("gs.usrLand.refresh", {});
  assert.equal(restarted.getPendingSettlement(), null);
  assert.equal(restarted.getDecision({ enabled: true }).blocked, false);
});

test("same mature land clears a confirmed recovery only when its full pre-action snapshot is unchanged", async (t) => {
  const dir = fs.mkdtempSync(path.join(process.env.TEMP || process.cwd(), "account-gateway-land-recovery-proof-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const statePath = path.join(dir, "main.json");
  const levelGuard = createPersistentExperienceLevelGuard({ profileId: "main", statePath });
  levelGuard.observeAuthoritative({ level: 20, currentExp: 1, requiredExp: 100_000, enabled: true });
  const landBefore = {
    landId: 1001,
    flowerId: 23001,
    state: 3,
    harvestCnt: 1,
    nextTime: "2026-06-16T00:00:00.000Z",
  };
  levelGuard.beginProtectedAction({
    requestId: "same-land-proof",
    iface: "gs.usrLand.harvest",
    actionArgs: { landId: 1001 },
    actionEvidence: {
      land: { landId: 1001, snapshot: landBefore },
    },
  });
  levelGuard.markProtectedActionUncertain({ requestId: "same-land-proof" });
  const recovery = createExperienceGuardSettlementRecoveryRequest({
    profileId: "main",
    statePath,
    pendingRequestId: "same-land-proof",
    expectedStateRevision: levelGuard.getState().stateRevision,
    confirmed: true,
    requestId: "same-land-recovery",
  });
  const syncValue = {
    $usrTot: { data: { lvl: 20, lvlExp: 1, nextExp: 100_000 } },
    usrLandTot: { usrLand: { landMap: { 1001: landBefore } } },
  };
  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?same-land-recovery=${Date.now()}`
  );
  const gateway = createAutomationAccountCommandGateway({
    async request(iface) {
      assert.equal(iface, "gs.usrLand.refresh");
      return { v: { usrLandTot: { usrLand: { landMap: { 1001: landBefore } } } } };
    },
  }, "token", syncValue, {
    profileId: "main",
    experienceLevelGuard: levelGuard,
    getExperienceGuardThresholdPercent: () => 1,
  });

  await gateway.request("gs.usrLand.refresh", {});
  assert.equal(levelGuard.getPendingSettlement(), null);
  assert.equal(levelGuard.getPendingSettlementRecovery(), null);
  assert.equal(levelGuard.getState().settlementResolution.outcome, "rejected");
  assert.equal(levelGuard.getState().settlementResolution.source, "gs.usrLand.refresh");
  assert.equal(recovery.pendingRequestId, "same-land-proof");
});

test("a changed mature land remains unknown even after explicit recovery confirmation", async (t) => {
  const dir = fs.mkdtempSync(path.join(process.env.TEMP || process.cwd(), "account-gateway-land-recovery-changed-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const statePath = path.join(dir, "main.json");
  const levelGuard = createPersistentExperienceLevelGuard({ profileId: "main", statePath });
  levelGuard.observeAuthoritative({ level: 20, currentExp: 1, requiredExp: 100_000, enabled: true });
  const landBefore = {
    landId: 1001,
    flowerId: 23001,
    state: 3,
    harvestCnt: 1,
    nextTime: "2026-06-16T00:00:00.000Z",
  };
  levelGuard.beginProtectedAction({
    requestId: "changed-land-proof",
    iface: "gs.usrLand.harvest",
    actionArgs: { landId: 1001 },
    actionEvidence: { land: { landId: 1001, snapshot: landBefore } },
  });
  levelGuard.markProtectedActionUncertain({ requestId: "changed-land-proof" });
  createExperienceGuardSettlementRecoveryRequest({
    profileId: "main",
    statePath,
    pendingRequestId: "changed-land-proof",
    expectedStateRevision: levelGuard.getState().stateRevision,
    confirmed: true,
    requestId: "changed-land-recovery",
  });
  const changedLand = { ...landBefore, harvestCnt: 2 };
  const syncValue = {
    $usrTot: { data: { lvl: 20, lvlExp: 1, nextExp: 100_000 } },
    usrLandTot: { usrLand: { landMap: { 1001: landBefore } } },
  };
  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?changed-land-recovery=${Date.now()}`
  );
  const gateway = createAutomationAccountCommandGateway({
    async request(iface) {
      assert.equal(iface, "gs.usrLand.refresh");
      return { v: { usrLandTot: { usrLand: { landMap: { 1001: changedLand } } } } };
    },
  }, "token", syncValue, {
    profileId: "main",
    experienceLevelGuard: levelGuard,
    getExperienceGuardThresholdPercent: () => 1,
  });

  await gateway.request("gs.usrLand.refresh", {});
  assert.equal(levelGuard.getDecision({ enabled: true }).reason, "experience-guard-settlement-unresolved");
  assert.equal(levelGuard.getPendingSettlement().lastCheckReason, "harvest-land-still-mature-authority-changed");
  assert.equal(levelGuard.getPendingSettlementRecovery().pendingRequestId, "changed-land-proof");
});

test("legacy no-fingerprint recovery waits for a matching authority refresh and records the risk", async (t) => {
  const dir = fs.mkdtempSync(path.join(process.env.TEMP || process.cwd(), "account-gateway-legacy-recovery-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const statePath = path.join(dir, "main.json");
  const levelGuard = createPersistentExperienceLevelGuard({ profileId: "main", statePath });
  levelGuard.observeAuthoritative({ level: 20, currentExp: 1, requiredExp: 100_000, enabled: true });
  levelGuard.beginProtectedAction({
    requestId: "legacy-land-proof",
    iface: "gs.usrLand.harvest",
    actionArgs: { landId: 1001 },
  });
  levelGuard.markProtectedActionUncertain({ requestId: "legacy-land-proof" });
  const recovery = createExperienceGuardSettlementRecoveryRequest({
    profileId: "main",
    statePath,
    pendingRequestId: "legacy-land-proof",
    expectedStateRevision: levelGuard.getState().stateRevision,
    confirmed: true,
    legacyUnverified: true,
    operatorReason: "人工接受历史请求无法核实的远端执行风险",
    requestId: "legacy-land-recovery",
  });
  const syncValue = {
    $usrTot: { data: { lvl: 20, lvlExp: 1, nextExp: 100_000 } },
    usrLandTot: { usrLand: { landMap: { 1001: { landId: 1001, state: 3, nextTime: "2099-01-01T00:00:00.000Z" } } } },
  };
  const { createAutomationAccountCommandGateway } = await import(
    `./inspect-garden-dryrun.mjs?legacy-land-recovery=${Date.now()}`
  );
  const gateway = createAutomationAccountCommandGateway({
    async request(iface) {
      if (iface === "gs.usr.lazySync") return { v: {} };
      assert.equal(iface, "gs.usrLand.refresh");
      return { v: { usrLandTot: { usrLand: { landMap: { 1001: { landId: 1001, state: 3, nextTime: "2099-01-01T00:00:00.000Z" } } } } } };
    },
  }, "token", syncValue, {
    profileId: "main",
    experienceLevelGuard: levelGuard,
    getExperienceGuardThresholdPercent: () => 1,
  });

  await gateway.request("gs.usr.lazySync", {});
  assert.equal(levelGuard.getPendingSettlement().requestId, "legacy-land-proof");
  await gateway.request("gs.usrLand.refresh", {});

  assert.equal(levelGuard.getPendingSettlement(), null);
  assert.equal(levelGuard.getDecision({ enabled: true }).blocked, false);
  assert.equal(levelGuard.getState().settlementResolution.recoveryMode, "legacy-unverified");
  assert.equal(levelGuard.getState().settlementResolution.operatorReason, recovery.operatorReason);
  assert.equal(levelGuard.getState().settlementResolution.source, "operator-confirmed-legacy-recovery");
});
