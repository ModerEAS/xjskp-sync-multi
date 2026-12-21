import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { readFileSync } from "node:fs";
import * as fsPromises from "node:fs/promises";
import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { EventEmitter } from "node:events";
import { tmpdir } from "node:os";
import path from "node:path";

import { createProfileStore } from "./system/profile-store.mjs";
import { createProfileOperationCoordinator } from "./system/profile-operation-coordinator.mjs";
import { writeActiveTask } from "./system/runtime-lock.mjs";
import { createSystemServer } from "./system/server.mjs";
import { getSettingAvailability } from "./system/setting-availability.mjs";
import {
  createPersistentExperienceLevelGuard,
} from "./experience-guard-state.mjs";

import { assertOneShotSettingsCanSaveBeforeExit, buildProfileSettingsTestHeaders, createGuardedServerFixture, createTestCoordinatedRunner, instrumentProfileOperationCoordinator, postJson, postJsonResponse, profileSettingsTransactionSequence, rawGet, withDeadline, writeRuntimeSettingsWithFixedTmp } from "./system-server-test-fixtures.mjs";

test("game version API is cache-only on GET, checks the selected profile on POST, and starts the scheduler", async () => {
  const checkedProfiles = [];
  let schedulerStarts = 0;
  let schedulerStops = 0;
  const fixture = await createGuardedServerFixture({
    localRequestToken: "test-local-token",
    gameVersionService: {
      getStatus: async () => ({ localVersion: "391.0.17", remoteVersion: "392.0.1", comparison: "newer" }),
      check: async (profileId) => {
        checkedProfiles.push(profileId);
        return { localVersion: "391.0.17", remoteVersion: "392.0.1", comparison: "newer" };
      },
    },
    gameVersionScheduler: {
      start() { schedulerStarts += 1; },
      stop() { schedulerStops += 1; },
      getStatus: () => ({ running: true, nextCheckAt: "2026-08-03T07:00:00.000Z", hours: [3, 15] }),
    },
  });
  try {
    assert.equal(schedulerStarts, 1);
    const status = await (await fetch(`${fixture.base}/api/system/game-version`)).json();
    assert.equal(status.localVersion, "391.0.17");
    assert.equal(status.remoteVersion, "392.0.1");
    assert.deepEqual(status.schedule.hours, [3, 15]);
    assert.deepEqual(checkedProfiles, []);

    const checked = await postJsonResponse(
      `${fixture.base}/api/system/game-version/check`,
      { profileId: "main" },
    );
    assert.equal(checked.status, 200);
    assert.equal(checked.json.comparison, "newer");
    assert.deepEqual(checkedProfiles, ["main"]);
    assert.deepEqual(fixture.stopCalls, []);
  } finally {
    await fixture.close();
  }
  assert.equal(schedulerStops, 1);
});

test("game version GET preserves legacy fields and adds independent code and data projections", async () => {
  let dataReads = 0;
  const fixture = await createGuardedServerFixture({
    localRequestToken: "test-local-token",
    gameVersionService: {
      getStatus: async () => ({ localVersion: "391.0.25", remoteVersion: "400.0.15", comparison: "newer" }),
      check: async () => assert.fail("GET must not check upstream"),
    },
    gameVersionScheduler: { start() {}, stop() {}, getStatus: () => ({ running: true }) },
    gameDataSyncService: {
      initialize: async () => {},
      getStatus: async () => {
        dataReads += 1;
        return {
          activeVersion: "2f3f6",
          activeSourceCodeVersion: "391.0.25",
          candidateVersion: null,
          candidateSourceCodeVersion: null,
          compatibilityStatus: "unknown",
          syncStatus: "idle",
          lastSuccessfulSyncAt: null,
          lastError: null,
        };
      },
      sync: async () => assert.fail("GET must not sync"),
    },
  });
  try {
    const response = await fetch(`${fixture.base}/api/system/game-version`);
    const status = await response.json();
    assert.equal(status.localVersion, "391.0.25");
    assert.equal(status.remoteVersion, "400.0.15");
    assert.equal(status.code.localVersion, "391.0.25");
    assert.equal(status.code.officialVersion, "400.0.15");
    assert.equal(status.code.reviewStatus, "pending-analysis");
    assert.equal(status.data.activeVersion, "2f3f6");
    assert.equal(dataReads, 1);
  } finally {
    await fixture.close();
  }
});

test("game data sync API is a thin protected route and exposes stable failure evidence", async () => {
  const syncCalls = [];
  const dataStatus = {
    activeVersion: "bbb22",
    activeSourceCodeVersion: "400.0.15",
    candidateVersion: "bbb22",
    candidateSourceCodeVersion: "400.0.15",
    compatibilityStatus: "compatible",
    syncStatus: "latest",
    lastSuccessfulSyncAt: "2026-08-12T05:00:00.000Z",
    lastError: null,
  };
  const service = {
    initialize: async () => {},
    getStatus: async () => dataStatus,
    sync: async (profileId) => {
      syncCalls.push(profileId);
      if (profileId === "blocked") {
        throw Object.assign(new Error("请先停止全部账号任务并等待运行状态收敛"), {
          statusCode: 409,
          code: "GAME_DATA_SYNC_RUNTIME_ACTIVE",
          activeDataVersion: "aaa11",
          phase: "preflight",
        });
      }
      return { previousDataVersion: "aaa11", activeDataVersion: "bbb22", loaderCount: 17 };
    },
  };
  const fixture = await createGuardedServerFixture({
    localRequestToken: "test-local-token",
    gameDataSyncService: service,
    gameVersionService: { getStatus: async () => ({}) },
    gameVersionScheduler: { start() {}, stop() {}, getStatus: () => ({}) },
  });
  try {
    const invalid = await postJsonResponse(`${fixture.base}/api/system/game-data/sync`, { profileId: "bad/id" });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.json.error, "INVALID_PROFILE_ID");

    const blocked = await postJsonResponse(`${fixture.base}/api/system/game-data/sync`, { profileId: "blocked" });
    assert.equal(blocked.status, 409);
    assert.equal(blocked.json.error, "GAME_DATA_SYNC_RUNTIME_ACTIVE");
    assert.equal(blocked.json.activeDataVersion, "aaa11");
    assert.equal(blocked.json.phase, "preflight");

    const success = await postJsonResponse(`${fixture.base}/api/system/game-data/sync`, { profileId: "main" });
    assert.equal(success.status, 200);
    assert.equal(success.json.codeUpdated, false);
    assert.equal(success.json.data.activeVersion, "bbb22");
    assert.equal(success.json.data.previousVersion, "aaa11");
    assert.equal(success.json.data.loaderCount, 17);
    assert.deepEqual(syncCalls, ["blocked", "main"]);
  } finally {
    await fixture.close();
  }
});

test("profile status defaults to a compact projection and supports full compatibility plus ETag", async () => {
  const fixture = await createGuardedServerFixture({ localRequestToken: "test-local-token" });
  const statusDir = path.join(fixture.runtimeDir, "status", "main");
  const logDir = path.join(fixture.runtimeDir, "logs", "main");
  try {
    await mkdir(statusDir, { recursive: true });
    await mkdir(logDir, { recursive: true });
    await writeFile(path.join(statusDir, "garden-status.json"), JSON.stringify({
      updatedAt: "2026-08-11 18:30:00",
      cycle: 9,
      summary: {
        totalLand: 60,
        doubleGoldRemainingText: "9分50秒",
        waterDropNeedText: "还需 8",
      },
      automationQueue: { rows: [] },
      waterwheel: { status: "ready" },
      flowerRack: {
        recommendedArts: [
          { artId: 305101, label: "305101(青瓷瓶+红玫瑰)", salePrice: 200 },
        ],
      },
      inventorySorted: Array.from({ length: 1000 }, (_, index) => ({ index, secret: "heavy" })),
      runHistory: Array.from({ length: 1000 }, (_, index) => ({ index, secret: "heavy" })),
    }), "utf8");
    await writeFile(path.join(statusDir, "order-status.json"), JSON.stringify({
      residentBoard: { completedCount: 425 },
      runHistory: Array.from({ length: 1000 }, (_, index) => ({ index, secret: "heavy" })),
    }), "utf8");
    await writeFile(path.join(logDir, "auto-plant-20260811-183000.log"), "log secret", "utf8");

    const compactRsp = await fetch(`${fixture.base}/api/profiles/main/status`);
    assert.equal(compactRsp.status, 200);
    const etag = compactRsp.headers.get("etag");
    assert.match(etag, /^"[a-f0-9]{64}"$/);
    const compactText = await compactRsp.text();
    const compact = JSON.parse(compactText);
    assert.equal(compact.summary.land.total, 60);
    assert.equal(compact.projection.garden.waterwheel.status, "ready");
    assert.deepEqual(compact.projection.garden.flowerRack.recommendedArts, [
      { artId: 305101, label: "305101(青瓷瓶+红玫瑰)", salePrice: 200 },
    ]);
    assert.equal(compact.projection.order.residentBoard.completedCount, 425);
    assert.equal(typeof compact.revision, "string");
    assert.equal(Object.hasOwn(compact, "gardenStatus"), false);
    assert.equal(Object.hasOwn(compact, "orderStatus"), false);
    assert.equal(Object.hasOwn(compact, "logs"), false);
    assert.doesNotMatch(compactText, /log secret|inventorySorted|runHistory/);

    const unchangedRsp = await fetch(`${fixture.base}/api/profiles/main/status`, {
      headers: { "if-none-match": etag },
    });
    assert.equal(unchangedRsp.status, 304);
    assert.equal(await unchangedRsp.text(), "");

    const fullRsp = await fetch(`${fixture.base}/api/profiles/main/status?full=1&trigger=manual-refresh&generation=7`);
    assert.equal(fullRsp.status, 200);
    const full = await fullRsp.json();
    assert.equal(full.summary.land.total, 60);
    assert.equal(full.projection.order.residentBoard.completedCount, 425);
    assert.deepEqual(full.readMeta, {
      full: true,
      trigger: "manual-refresh",
      generation: "7",
      source: "local-runtime-artifacts",
    });
    // 隐私加固：full=1 不再下发完整状态文件或日志原文，只保留脱敏摘要与日志元数据。
    assert.deepEqual(full.gardenStatus, { ok: true, redacted: true });
    assert.deepEqual(full.orderStatus, { ok: true, redacted: true });
    assert.equal(full.logs[0].name, "auto-plant-20260811-183000.log");
    const fullText = JSON.stringify(full);
    assert.equal(fullText.includes("inventorySorted"), false);
    assert.equal(fullText.includes("runHistory"), false);
    assert.equal(fullText.includes("log secret"), false);
    assert.equal(Object.hasOwn(full.logs[0], "path"), false);
  } finally {
    await fixture.close();
  }
});

test("experience guard API requires explicit revisioned rearm and waits for worker authority", async () => {
  const fixture = await createGuardedServerFixture({ localRequestToken: "test-local-token" });
  try {
    const statePath = path.join(
      fixture.runtimeDir,
      "system",
      "experience-guards",
      "main.json",
    );
    const guard = createPersistentExperienceLevelGuard({ profileId: "main", statePath });
    guard.observeAuthoritative({ level: 19, currentExp: 80_000, requiredExp: 81_400, enabled: true });
    guard.observeAuthoritative({ level: 20, currentExp: 1, requiredExp: 100_000, enabled: true });

    const beforeRsp = await fetch(`${fixture.base}/api/profiles/main/experience-guard`);
    assert.equal(beforeRsp.status, 200);
    const before = await beforeRsp.json();
    assert.equal(before.state.breached, true);

    const unconfirmed = await postJsonResponse(
      `${fixture.base}/api/profiles/main/experience-guard`,
      { expectedStateRevision: before.state.stateRevision, confirm: false },
      "test-local-token",
    );
    assert.equal(unconfirmed.status, 400);
    assert.equal(unconfirmed.json.error, "EXPERIENCE_GUARD_REARM_CONFIRMATION_REQUIRED");

    const accepted = await postJsonResponse(
      `${fixture.base}/api/profiles/main/experience-guard`,
      { expectedStateRevision: before.state.stateRevision, confirm: true },
      "test-local-token",
    );
    assert.equal(accepted.status, 202);
    assert.equal(accepted.json.rearmState, "pending-authoritative-confirmation");
    assert.equal(guard.getDecision({ enabled: true }).blocked, true);

    guard.observeAuthoritative({
      level: 20,
      currentExp: 2,
      requiredExp: 100_000,
      enabled: true,
      source: "worker-authority",
      eligibleRearmRequestId: accepted.json.request.requestId,
    });
    assert.equal(guard.getDecision({ enabled: true }).blocked, false);
    assert.equal(guard.getState().ceilingLevel, 20);
  } finally {
    await fixture.close();
  }
});

test("experience guard API exposes a settlement residue and requires its account-bound recovery route", async () => {
  const fixture = await createGuardedServerFixture({ localRequestToken: "test-local-token" });
  try {
    const statePath = path.join(
      fixture.runtimeDir,
      "system",
      "experience-guards",
      "main.json",
    );
    const guard = createPersistentExperienceLevelGuard({ profileId: "main", statePath });
    guard.observeAuthoritative({ level: 20, currentExp: 1, requiredExp: 100_000, enabled: true });
    guard.beginProtectedAction({
      requestId: "server-pending-harvest",
      iface: "gs.usrLand.harvest",
      actionArgs: { landId: 1028 },
      actionEvidence: {
        land: {
          landId: 1028,
          snapshot: {
            landId: 1028,
            flowerId: 23001,
            state: 3,
            harvestCnt: 1,
            nextTime: "2026-06-16T00:00:00.000Z",
          },
        },
      },
    });
    guard.markProtectedActionUncertain({ requestId: "server-pending-harvest", message: "用户停止" });

    const beforeRsp = await fetch(`${fixture.base}/api/profiles/main/experience-guard`);
    assert.equal(beforeRsp.status, 200);
    const before = await beforeRsp.json();
    assert.equal(before.pendingSettlement.requestId, "server-pending-harvest");
    assert.equal(before.pendingSettlementRecovery, null);

    const generic = await postJsonResponse(
      `${fixture.base}/api/profiles/main/experience-guard`,
      { expectedStateRevision: before.state.stateRevision, confirm: true },
      "test-local-token",
    );
    assert.equal(generic.status, 409);
    assert.equal(generic.json.error, "EXPERIENCE_GUARD_SETTLEMENT_RECOVERY_REQUIRED");

    const unconfirmed = await postJsonResponse(
      `${fixture.base}/api/profiles/main/experience-guard/recover-settlement`,
      {
        expectedStateRevision: before.state.stateRevision,
        pendingRequestId: "server-pending-harvest",
        confirm: false,
      },
      "test-local-token",
    );
    assert.equal(unconfirmed.status, 400);
    assert.equal(
      unconfirmed.json.error,
      "EXPERIENCE_GUARD_SETTLEMENT_RECOVERY_CONFIRMATION_REQUIRED",
    );

    const accepted = await postJsonResponse(
      `${fixture.base}/api/profiles/main/experience-guard/recover-settlement`,
      {
        expectedStateRevision: before.state.stateRevision,
        pendingRequestId: "server-pending-harvest",
        confirm: true,
      },
      "test-local-token",
    );
    assert.equal(accepted.status, 202);
    assert.equal(accepted.json.recoveryState, "pending-authoritative-settlement-confirmation");
    assert.equal(accepted.json.request.pendingRequestId, "server-pending-harvest");
    assert.equal(guard.getDecision({ enabled: true }).blocked, true);

    const afterRsp = await fetch(`${fixture.base}/api/profiles/main/experience-guard`);
    const after = await afterRsp.json();
    assert.equal(after.pendingSettlementRecovery.requestId, accepted.json.request.requestId);
    assert.equal(after.pendingSettlement.requestId, "server-pending-harvest");
  } finally {
    await fixture.close();
  }
});

test("experience guard API resolves a no-fingerprint residue only through stopped-account legacy confirmation", async () => {
  const fixture = await createGuardedServerFixture({ localRequestToken: "test-local-token" });
  try {
    const statePath = path.join(
      fixture.runtimeDir,
      "system",
      "experience-guards",
      "main.json",
    );
    const guard = createPersistentExperienceLevelGuard({ profileId: "main", statePath });
    guard.observeAuthoritative({ level: 20, currentExp: 1, requiredExp: 100_000, enabled: true });
    guard.beginProtectedAction({
      requestId: "legacy-server-pending",
      iface: "gs.usrLand.harvest",
      actionArgs: { landId: 1028 },
    });
    guard.markProtectedActionUncertain({ requestId: "legacy-server-pending", message: "用户停止" });
    const beforeRsp = await fetch(`${fixture.base}/api/profiles/main/experience-guard`);
    const before = await beforeRsp.json();

    const missingReason = await postJsonResponse(
      `${fixture.base}/api/profiles/main/experience-guard/resolve-legacy-settlement`,
      {
        confirm: true,
        legacyUnverified: true,
        expectedStateRevision: before.state.stateRevision,
        pendingRequestId: "legacy-server-pending",
      },
      "test-local-token",
    );
    assert.equal(missingReason.status, 400);
    assert.equal(
      missingReason.json.error,
      "EXPERIENCE_GUARD_SETTLEMENT_LEGACY_OPERATOR_REASON_REQUIRED",
    );

    const accepted = await postJsonResponse(
      `${fixture.base}/api/profiles/main/experience-guard/resolve-legacy-settlement`,
      {
        confirm: true,
        legacyUnverified: true,
        expectedStateRevision: before.state.stateRevision,
        pendingRequestId: "legacy-server-pending",
        operatorReason: "历史请求缺少执行前快照，人工接受远端可能已执行的风险",
      },
      "test-local-token",
    );
    assert.equal(accepted.status, 200);
    assert.equal(accepted.json.resolutionState, "resolved-operator-confirmed-legacy-recovery");
    assert.equal(accepted.json.request.recoveryMode, "legacy-unverified");
    assert.equal(accepted.json.state.invalid, false);
    assert.equal(accepted.json.state.settlementResolution.recoveryMode, "legacy-unverified");
    assert.equal(guard.getPendingSettlement(), null);
    assert.equal(guard.getDecision({ enabled: true }).blocked, false);
  } finally {
    await fixture.close();
  }
});

test("experience guard API refuses legacy resolution while the account is active", async () => {
  const fixture = await createGuardedServerFixture({
    localRequestToken: "test-local-token",
    activeByProfile: { main: { profileId: "main", pid: 321 } },
  });
  try {
    const statePath = path.join(
      fixture.runtimeDir,
      "system",
      "experience-guards",
      "main.json",
    );
    const guard = createPersistentExperienceLevelGuard({ profileId: "main", statePath });
    guard.observeAuthoritative({ level: 20, currentExp: 1, requiredExp: 100_000, enabled: true });
    guard.beginProtectedAction({
      requestId: "active-legacy-server-pending",
      iface: "gs.usrLand.harvest",
      actionArgs: { landId: 1028 },
    });
    guard.markProtectedActionUncertain({ requestId: "active-legacy-server-pending" });
    const before = await (await fetch(`${fixture.base}/api/profiles/main/experience-guard`)).json();

    const response = await postJsonResponse(
      `${fixture.base}/api/profiles/main/experience-guard/resolve-legacy-settlement`,
      {
        confirm: true,
        legacyUnverified: true,
        expectedStateRevision: before.state.stateRevision,
        pendingRequestId: "active-legacy-server-pending",
        operatorReason: "人工接受历史请求无法核实的远端执行风险",
      },
      "test-local-token",
    );
    assert.equal(response.status, 409);
    assert.equal(response.json.error, "EXPERIENCE_GUARD_SETTLEMENT_LEGACY_ACCOUNT_RUNNING");
    assert.equal(guard.getPendingSettlement().requestId, "active-legacy-server-pending");
    assert.equal(guard.getPendingSettlementRecovery(), null);
  } finally {
    await fixture.close();
  }
});

test("game version POST rejects an invalid profile id before invoking the service", async () => {
  const checkedProfiles = [];
  const fixture = await createGuardedServerFixture({
    localRequestToken: "test-local-token",
    gameVersionService: {
      getStatus: async () => ({}),
      check: async (profileId) => { checkedProfiles.push(profileId); return {}; },
    },
    gameVersionScheduler: { start() {}, stop() {}, getStatus: () => ({}) },
  });
  try {
    const response = await postJsonResponse(
      `${fixture.base}/api/system/game-version/check`,
      { profileId: "bad/id" },
    );
    assert.equal(response.status, 400);
    assert.equal(response.json.error, "INVALID_PROFILE_ID");
    assert.deepEqual(checkedProfiles, []);
  } finally {
    await fixture.close();
  }
});

test("system API deletes a profile only after explicit confirmation", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-profile-delete-"));
  let server = null;
  t.after(async () => {
    await server?.close().catch(() => {});
    await rm(dir, { recursive: true, force: true });
  });
  const runtimeDir = path.join(dir, "runtime");
  const profileStore = createProfileStore({
    accountsDir: path.join(runtimeDir, "accounts"),
    protect: (value) => `p:${value}`,
    unprotect: (value) => value.slice(2),
  });
  await profileStore.importProfile({
    id: "main",
    label: "Main",
    credentials: {
      CTOKEN: "ct",
      PC_USER_ID: "main",
      PC_TOKEN: "pc",
      BABI_TOKEN: "babi",
      OPEN_ID: "open",
    },
  });
  const stopCalls = [];
  const runner = {
    runtime: async () => ({
      active: null,
      activeTasks: [],
      activeByProfile: {},
      recoveryByProfile: {},
      desiredRuns: [],
    }),
    stop: async (profileId = null) => {
      stopCalls.push(profileId);
      return { stopped: true, profileId };
    },
    stopLegacy: async () => ({ stopped: false }),
  };
  server = createSystemServer({
    profileStore,
    runner,
    coordinatedRunner: createTestCoordinatedRunner(runner),
    rootDir: dir,
    profileDeleteQuiescenceTimeoutMs: 600,
    profileDeleteQuiescencePollMs: 20,
    localRequestToken: "test-local-token",
  });
  await server.listen(0);
  const base = `http://127.0.0.1:${server.port}`;

  const unconfirmed = await postJsonResponse(
    `${base}/api/profiles/main/delete`,
    {},
    "test-local-token",
  );
  assert.equal(unconfirmed.status, 400);
  assert.equal(unconfirmed.json.error, "PROFILE_DELETE_CONFIRMATION_REQUIRED");
  assert.deepEqual(stopCalls, []);
  await fsPromises.access(path.join(runtimeDir, "accounts", "main.json"));

  const missing = await postJsonResponse(
    `${base}/api/profiles/ghost/delete`,
    { confirm: true },
    "test-local-token",
  );
  assert.equal(missing.status, 404);
  assert.equal(missing.json.error, "PROFILE_NOT_FOUND");

  const deleted = await postJsonResponse(
    `${base}/api/profiles/main/delete`,
    { confirm: true },
    "test-local-token",
  );
  assert.equal(deleted.status, 200);
  assert.equal(deleted.json.deleted, true);
  assert.equal(deleted.json.profileId, "main");
  assert.equal(typeof deleted.json.operationId, "string");
  // 隐私加固：响应里的路径不再带本机目录/用户名，只保留脱敏占位与安全文件名。
  assert.equal(deleted.json.archivePath.includes(runtimeDir), false);
  assert.match(deleted.json.archivePath, /^<本机目录>\/…\/main$/);
  assert.deepEqual(stopCalls, ["main"]);
  await assert.rejects(fsPromises.access(path.join(runtimeDir, "accounts", "main.json")), /ENOENT/);
  await fsPromises.access(path.join(
    runtimeDir,
    "system",
    "account-delete",
    "archive",
    deleted.json.operationId,
    "main",
  ));
  assert.deepEqual((await profileStore.listProfiles()).map((profile) => profile.id), []);

  const repeated = await postJsonResponse(
    `${base}/api/profiles/main/delete`,
    { confirm: true },
    "test-local-token",
  );
  assert.equal(repeated.status, 404);
  assert.equal(repeated.json.error, "PROFILE_NOT_FOUND");
});
