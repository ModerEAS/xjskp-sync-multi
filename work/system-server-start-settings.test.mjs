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

test("system API imports a profile, lists it, and triggers one-shot execution", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-api-"));
  const calls = [];
  try {
    const profileStore = createProfileStore({
      accountsDir: path.join(dir, "accounts"),
      protect: (value) => `p:${value}`,
      unprotect: (value) => value.slice(2),
      now: () => new Date("2026-06-29T10:00:00.000Z"),
    });
    const runner = {
      runtime: async () => ({ active: null, legacyProcesses: [] }),
      startLoop: async (profile) => {
        calls.push(["startLoop", profile.id]);
        return { pid: 9001, profileId: profile.id, mode: "loop" };
      },
      stop: async (profileId) => {
        calls.push(["stop", profileId]);
        return { stopped: true };
      },
      runOnce: async (profile, mode) => {
        calls.push(["runOnce", profile.id, mode]);
        if (mode === "orders") {
          const statusDir = path.join(dir, "runtime", "status", profile.id);
          await mkdir(statusDir, { recursive: true });
          await writeFile(path.join(statusDir, "garden-status.json"), JSON.stringify({
            summary: {
              accountLevel: {
                level: 40,
                currentExp: 123,
                requiredExp: 456,
                serverIdx: 726,
                serverText: "区服 726",
              },
            },
            automationQueue: { rows: [] },
          }), "utf8");
        }
        return { exitCode: 0, logPath: path.join(dir, "run.log") };
      },
    };

    const server = createSystemServer({ profileStore, runner, coordinatedRunner: createTestCoordinatedRunner(runner), rootDir: dir, localRequestToken: "test-local-token" });
    await server.listen(0);
    try {
      const base = `http://127.0.0.1:${server.port}`;
      const health = await (await fetch(`${base}/api/health`)).json();
      assert.equal(health.ok, true);
      assert.match(health.rootDir, /^<本机目录>\/…\//);
      assert.equal(health.rootDir.includes(dir), false);
      assert.equal(health.port, server.port);
      assert.equal(health.pid, process.pid);

      const imported = await postJson(`${base}/api/profiles/import`, {
        label: "主号",
        credentialText: "CTOKEN=ct\nPC_USER_ID=2088\nPC_TOKEN=pc\nBABI_TOKEN=babi\nOPEN_ID=open",
      });
      assert.equal(imported.profile.id, "2088");
      assert.deepEqual(imported.profile.missingFields, []);
      assert.equal(imported.profile.settings.autoSubmitOrdinaryResidentOrdersForLevelUp, false);

      const profiles = await (await fetch(`${base}/api/profiles`)).json();
      assert.equal(profiles.profiles.length, 1);
      // 隐私加固：profile.label 不再下发原昵称，显示为脱敏别名。
      assert.equal(profiles.profiles[0].label, "账号****2088");
      assert.equal(profiles.profiles[0].settings.autoSubmitOrdinaryResidentOrdersForLevelUp, false);
      assert.equal(JSON.stringify(profiles).includes("pc-token"), false);

      const defaultSettings = await (await fetch(`${base}/api/profiles/2088/settings`)).json();
      assert.deepEqual(defaultSettings.settings, {
        autoReceiveWaterwheelBuckets: true,
        skipWaterwheelVideoBuckets: false,
        autoSubmitOrdinaryResidentOrdersForLevelUp: false,
        autoSubmitCyclicStoryOrders: false,
        cyclicStoryOnlyHighestExperienceOrder: false,
        autoHandleCyclicNote: false,
        autoCompleteCyclicNoteHighestRewardTask: false,
        customerOrderFlowerCurrencyRewardReleaseMask: 7,
        experienceGuardThresholdPercent: 0.5,
        flowerRackTargetArtId: null,
        flowerRackAutoSelectTargetArt: false,
        businessRejectionBreakerEnabled: false,
        materialShopMidnightRefreshEnabled: false,
        materialShopRefreshWindowStart: "23:50",
        materialShopRefreshMaxCostYuanbao: 4,
        pearlHireItemReserveCount: 5,
        teamOrderTriggerProtectionEnabled: true,
        teamOrderPaidRenewProtectionEnabled: true,
        teamOrderGuardMultiplier: 2,
        residentOrderDailyTarget: 200,
        claimShopGiftbagYuanbaoVideo: true,
        claimShopGiftbagWaterVideo: true,
        claimWaterwheelVideoReward: true,
        claimPearlVideoReward: true,
        claimDoubleGoldVideo: true,
        claimWaterSupplementVideo: true,
        claimGuildVideoReward: true,
        claimLevelSysReward: false,
        claimRoadGrowReward: false,
        claimMailRewards: true,
        claimYzCallDailyRewards: true,
        mailClaimRespectExperienceGuard: true,
        claimLevelUpShareReward: true,
        // 以下为其它代理已加 / 本次新增的 canonical 键：全量快照必须逐字齐全，
        // 否则 deepEqual 会红（真实服务端始终返回全量键）。
        experienceGuardMode: "protect",
        claimFlowerArtFirstShareReward: true,
        claimCultivationShareReward: true,
        claimCollectionTierReward: true,
        claimDailySignReward: true,
        claimSignGradeReward: true,
        claimTaskWeekReward: true,
        claimRoadGrowBoxReward: true,
      });

      const savedSettings = await postJson(`${base}/api/profiles/2088/settings/`, {
        autoReceiveWaterwheelBuckets: false,
        skipWaterwheelVideoBuckets: true,
        autoSubmitOrdinaryResidentOrdersForLevelUp: true,
        autoHandleCyclicNote: true,
        autoCompleteCyclicNoteHighestRewardTask: true,
        experienceGuardThresholdPercent: 0.37,
        flowerRackTargetArtId: null,
        flowerRackAutoSelectTargetArt: true,
        materialShopMidnightRefreshEnabled: true,
        materialShopRefreshWindowStart: "23:40",
        materialShopRefreshMaxCostYuanbao: 16,
        pearlHireItemReserveCount: 20,
        teamOrderTriggerProtectionEnabled: false,
        teamOrderPaidRenewProtectionEnabled: true,
      });
      assert.equal(savedSettings.profile.settings.autoSubmitOrdinaryResidentOrdersForLevelUp, true);
      assert.deepEqual(savedSettings.settings, {
        autoReceiveWaterwheelBuckets: false,
        skipWaterwheelVideoBuckets: true,
        autoSubmitOrdinaryResidentOrdersForLevelUp: true,
        autoSubmitCyclicStoryOrders: false,
        cyclicStoryOnlyHighestExperienceOrder: false,
        autoHandleCyclicNote: true,
        autoCompleteCyclicNoteHighestRewardTask: true,
        customerOrderFlowerCurrencyRewardReleaseMask: 7,
        experienceGuardThresholdPercent: 0.37,
        flowerRackTargetArtId: null,
        flowerRackAutoSelectTargetArt: true,
        businessRejectionBreakerEnabled: false,
        materialShopMidnightRefreshEnabled: true,
        materialShopRefreshWindowStart: "23:40",
        materialShopRefreshMaxCostYuanbao: 16,
        pearlHireItemReserveCount: 20,
        teamOrderTriggerProtectionEnabled: false,
        teamOrderPaidRenewProtectionEnabled: true,
        teamOrderGuardMultiplier: 2,
        residentOrderDailyTarget: 200,
        claimShopGiftbagYuanbaoVideo: true,
        claimShopGiftbagWaterVideo: true,
        claimWaterwheelVideoReward: true,
        claimPearlVideoReward: true,
        claimDoubleGoldVideo: true,
        claimWaterSupplementVideo: true,
        claimGuildVideoReward: true,
        claimLevelSysReward: false,
        claimRoadGrowReward: false,
        claimMailRewards: true,
        claimYzCallDailyRewards: true,
        mailClaimRespectExperienceGuard: true,
        claimLevelUpShareReward: true,
        // 以下为其它代理已加 / 本次新增的 canonical 键：全量快照必须逐字齐全，
        // 否则 deepEqual 会红（真实服务端始终返回全量键）。
        experienceGuardMode: "protect",
        claimFlowerArtFirstShareReward: true,
        claimCultivationShareReward: true,
        claimCollectionTierReward: true,
        claimDailySignReward: true,
        claimSignGradeReward: true,
        claimTaskWeekReward: true,
        claimRoadGrowBoxReward: true,
      });
      assert.equal(savedSettings.settings.teamOrderTriggerProtectionEnabled, false);
      assert.equal(savedSettings.settings.experienceGuardThresholdPercent, 0.37);
      assert.equal(savedSettings.settings.autoHandleCyclicNote, true);
      assert.equal(savedSettings.settings.autoCompleteCyclicNoteHighestRewardTask, true);
      const runtimeWaterwheelSettings = JSON.parse(await fsPromises.readFile(
        path.join(dir, "runtime", "settings", "2088.json"),
        "utf8",
      ));
      assert.deepEqual(
        {
          autoReceiveWaterwheelBuckets:
            runtimeWaterwheelSettings.autoReceiveWaterwheelBuckets,
          skipWaterwheelVideoBuckets:
            runtimeWaterwheelSettings.skipWaterwheelVideoBuckets,
        },
        {
          autoReceiveWaterwheelBuckets: false,
          skipWaterwheelVideoBuckets: true,
        },
      );

      const flowerSettings = await postJson(`${base}/api/profiles/2088/settings/`, {
        flowerRackTargetArtId: 305101,
      });
      assert.equal(flowerSettings.settings.flowerRackTargetArtId, 305101);
      assert.equal(flowerSettings.settings.pearlHireItemReserveCount, 20);

      const ordinarySettings = await postJsonResponse(
        `${base}/api/profiles/2088/settings/`,
        { autoSubmitOrdinaryResidentOrdersForLevelUp: false },
      );
      assert.equal(ordinarySettings.status, 200);
      const afterOrdinarySettings = await (await fetch(`${base}/api/profiles/2088/settings`)).json();
      assert.equal(afterOrdinarySettings.settings.flowerRackTargetArtId, 305101);
      assert.equal(afterOrdinarySettings.settings.autoSubmitOrdinaryResidentOrdersForLevelUp, false);
      assert.equal(afterOrdinarySettings.settings.pearlHireItemReserveCount, 20);
      assert.equal(afterOrdinarySettings.settings.teamOrderTriggerProtectionEnabled, false);

      const teamProtectionSettings = await postJsonResponse(
        `${base}/api/profiles/2088/settings/`,
        { teamOrderTriggerProtectionEnabled: true },
      );
      assert.equal(teamProtectionSettings.status, 200);
      assert.equal(
        teamProtectionSettings.json.settings.teamOrderTriggerProtectionEnabled,
        true,
      );
      assert.equal(
        JSON.parse(await fsPromises.readFile(
          path.join(dir, "runtime", "settings", "2088.json"),
          "utf8",
        )).teamOrderTriggerProtectionEnabled,
        true,
      );

      const paidRenewProtectionSettings = await postJsonResponse(
        `${base}/api/profiles/2088/settings/`,
        { teamOrderPaidRenewProtectionEnabled: false },
      );
      assert.equal(paidRenewProtectionSettings.status, 200);
      assert.equal(
        paidRenewProtectionSettings.json.settings
          .teamOrderPaidRenewProtectionEnabled,
        false,
      );
      assert.equal(
        JSON.parse(await fsPromises.readFile(
          path.join(dir, "runtime", "settings", "2088.json"),
          "utf8",
        )).teamOrderPaidRenewProtectionEnabled,
        false,
      );

      const invalidPaidRenewProtection = await postJsonResponse(
        `${base}/api/profiles/2088/settings/`,
        { teamOrderPaidRenewProtectionEnabled: "false" },
      );
      assert.equal(invalidPaidRenewProtection.status, 400);
      assert.equal(
        (await profileStore.getProfileSettings("2088"))
          .teamOrderPaidRenewProtectionEnabled,
        false,
      );

      const invalidTeamProtection = await postJsonResponse(
        `${base}/api/profiles/2088/settings/`,
        { teamOrderTriggerProtectionEnabled: "false" },
      );
      assert.equal(invalidTeamProtection.status, 400);
      assert.equal(
        (await profileStore.getProfileSettings("2088"))
          .teamOrderTriggerProtectionEnabled,
        true,
      );

      const invalidOrdinarySwitch = await postJsonResponse(
        `${base}/api/profiles/2088/settings/`,
        { autoSubmitOrdinaryResidentOrdersForLevelUp: "true" },
      );
      assert.equal(invalidOrdinarySwitch.status, 400);
      assert.equal(
        (await profileStore.getProfileSettings("2088"))
          .autoSubmitOrdinaryResidentOrdersForLevelUp,
        false,
      );

      for (const [key, value] of [
        ["autoReceiveWaterwheelBuckets", "false"],
        ["skipWaterwheelVideoBuckets", 1],
      ]) {
        const invalidWaterwheelSwitch = await postJsonResponse(
          `${base}/api/profiles/2088/settings/`,
          { [key]: value },
        );
        assert.equal(invalidWaterwheelSwitch.status, 400);
        assert.equal(invalidWaterwheelSwitch.json.error, "INVALID_PROFILE_SETTINGS");
      }
      const waterwheelSettingsAfterInvalid = await profileStore.getProfileSettings("2088");
      assert.equal(waterwheelSettingsAfterInvalid.autoReceiveWaterwheelBuckets, false);
      assert.equal(waterwheelSettingsAfterInvalid.skipWaterwheelVideoBuckets, true);

      const cyclicStorySettings = await postJsonResponse(
        `${base}/api/profiles/2088/settings/`,
        { autoSubmitCyclicStoryOrders: true },
      );
      assert.equal(cyclicStorySettings.status, 200);
      assert.equal(
        cyclicStorySettings.json.settings.autoSubmitCyclicStoryOrders,
        true,
      );
      assert.equal(
        (await profileStore.getProfileSettings("2088"))
          .autoSubmitCyclicStoryOrders,
        true,
      );

      const invalidCyclicStorySwitch = await postJsonResponse(
        `${base}/api/profiles/2088/settings/`,
        { autoSubmitCyclicStoryOrders: "true" },
      );
      assert.equal(invalidCyclicStorySwitch.status, 400);
      assert.equal(
        (await profileStore.getProfileSettings("2088"))
          .autoSubmitCyclicStoryOrders,
        true,
      );

      const invalidExperienceGuardThreshold = await postJsonResponse(
        `${base}/api/profiles/2088/settings/`,
        { experienceGuardThresholdPercent: 0.001 },
      );
      assert.equal(invalidExperienceGuardThreshold.status, 400);
      assert.equal(
        invalidExperienceGuardThreshold.json.error,
        "INVALID_PROFILE_SETTINGS",
      );
      assert.equal(
        (await profileStore.getProfileSettings("2088"))
          .experienceGuardThresholdPercent,
        0.37,
      );

      const unknownSettings = await postJsonResponse(
        `${base}/api/profiles/2088/settings/`,
        { unsupportedSetting: true },
      );
      assert.equal(unknownSettings.status, 400);

      const badSettings = await postJsonResponse(
        `${base}/api/profiles/2088/settings/`,
        { flowerRackTargetArtId: 123456 },
      );
      assert.equal(badSettings.status, 400);
      const afterBadSettings = await (await fetch(`${base}/api/profiles/2088/settings`)).json();
      assert.equal(afterBadSettings.settings.flowerRackTargetArtId, 305101);

      const validated = await postJson(`${base}/api/profiles/2088/validate`, {});
      assert.equal(validated.profile.serverIdx, 726);

      const once = await postJson(`${base}/api/profiles/2088/once`, {});
      assert.equal(once.exitCode, 0);
      assert.deepEqual(calls, [["runOnce", "2088", "orders"], ["runOnce", "2088", "once"]]);

      const statusDir = path.join(dir, "runtime", "status", "2088");
      await mkdir(statusDir, { recursive: true });
      await writeFile(path.join(statusDir, "garden-status.json"), JSON.stringify({
        updatedAt: "2026-06-29 18:00:00",
        summary: {
          totalLand: 60,
          emptyCount: 0,
          growingCount: 60,
          matureCount: 0,
          waterDropText: "37/65",
          accountLevel: {
            level: 40,
            currentExp: 123,
            requiredExp: 456,
            progressText: "123/456",
          },
        },
        automationQueue: {
          nextMatureText: "3分钟8秒",
          rows: [{ area: "土地补种", pending: 0, status: "空" }],
        },
      }), "utf8");
      await writeFile(path.join(statusDir, "order-status.json"), JSON.stringify({
        ordinary: { readyCount: 2 },
      }), "utf8");

      const status = await (await fetch(`${base}/api/profiles/2088/status`)).json();
      assert.equal(status.summary.land.total, 60);
      assert.equal(status.summary.resources.waterDropText, "37/65");
      assert.equal(status.summary.orders.ordinaryReadyCount, 2);
      assert.equal(status.summary.accountLevel.progressText, "123/456（27.0%）");
    }
    finally {
      await server.close();
    }
  }
  finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("system API serializes concurrent runtime settings writes per profile", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-api-runtime-settings-"));
  let resolveFirstRuntimeWriteStarted;
  let releaseFirstRuntimeWrite;
  let resolveSecondRuntimeWriteQueued;
  const firstRuntimeWriteStarted = new Promise((resolve) => {
    resolveFirstRuntimeWriteStarted = resolve;
  });
  const firstRuntimeWriteGate = new Promise((resolve) => {
    releaseFirstRuntimeWrite = resolve;
  });
  const secondRuntimeWriteQueued = new Promise((resolve) => {
    resolveSecondRuntimeWriteQueued = resolve;
  });
  let firstRuntimeWriteBlocked = false;
  let blockRuntimeWrites = false;
  let runtimeWriteQueueCount = 0;
  const runtimeSettingsFs = {
    ...fsPromises,
    async writeFile(filePath, data, writeOptions) {
      const result = await fsPromises.writeFile(filePath, data, writeOptions);
      if (blockRuntimeWrites && !firstRuntimeWriteBlocked && String(filePath).includes(`${path.sep}settings${path.sep}main.json.`)) {
        firstRuntimeWriteBlocked = true;
        resolveFirstRuntimeWriteStarted();
        await firstRuntimeWriteGate;
      }
      return result;
    },
  };
  try {
    const profileStore = createProfileStore({
      accountsDir: path.join(dir, "runtime", "accounts"),
      protect: (value) => `p:${value}`,
      unprotect: (value) => value.slice(2),
    });
    await profileStore.importProfile({
      id: "main",
      credentials: {
        CTOKEN: "ct",
        PC_USER_ID: "main",
        PC_TOKEN: "pc",
        BABI_TOKEN: "babi",
        OPEN_ID: "open",
      },
    });
    const runner = {
      runtime: async () => ({ active: null, activeTasks: [], activeByProfile: {}, runningCount: 0, legacyProcesses: [] }),
      startLoop: async () => ({ profileId: "main" }),
      stop: async () => ({ stopped: false }),
      runOnce: async () => ({ exitCode: 0 }),
    };
    const server = createSystemServer({
      profileStore,
      runner,
      coordinatedRunner: createTestCoordinatedRunner(runner),
      rootDir: dir,
      localRequestToken: "test-local-token",
      runtimeSettingsFs,
      profileOperationCoordinator: instrumentProfileOperationCoordinator(
        createProfileOperationCoordinator(),
        () => {
          runtimeWriteQueueCount += 1;
          if (runtimeWriteQueueCount === 2) resolveSecondRuntimeWriteQueued();
        },
      ),
    });
    await server.listen(0);
    try {
      const base = `http://127.0.0.1:${server.port}`;
      assert.equal((await fetch(`${base}/api/profiles/main/settings`)).status, 200);
      runtimeWriteQueueCount = 0;
      blockRuntimeWrites = true;
      const first = postJsonResponse(`${base}/api/profiles/main/settings`, { flowerRackTargetArtId: 305101 });
      await firstRuntimeWriteStarted;
      const second = postJsonResponse(`${base}/api/profiles/main/settings`, { flowerRackTargetArtId: 302003 });
      await secondRuntimeWriteQueued;
      releaseFirstRuntimeWrite();
      const responses = await Promise.all([first, second]);
      assert.deepEqual(responses.map((response) => response.status), [200, 200]);
      const runtimeSettings = JSON.parse(await fsPromises.readFile(path.join(dir, "runtime", "settings", "main.json"), "utf8"));
      const finalSnapshot = await (await fetch(`${base}/api/profiles/main/settings`)).json();
      const { _meta, ...runtimeBody } = runtimeSettings;
      assert.deepEqual(runtimeBody, finalSnapshot.settings);
      assert.equal(_meta.settingsRevision, finalSnapshot.settingsRevision);
    } finally {
      releaseFirstRuntimeWrite();
      await server.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("system start drains shared runtime settings writes before spawning the worker", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-api-runtime-settings-start-"));
  let releaseFirstWrite;
  const firstWriteGate = new Promise((resolve) => {
    releaseFirstWrite = resolve;
  });
  let notifyFirstWriteStarted;
  const firstWriteStarted = new Promise((resolve) => {
    notifyFirstWriteStarted = resolve;
  });
  let notifySecondWriteQueued;
  const secondWriteQueued = new Promise((resolve) => {
    notifySecondWriteQueued = resolve;
  });
  let writeCount = 0;
  let queueCount = 0;
  const runtimeSettingsFs = {
    ...fsPromises,
    async writeFile(filePath, data, options) {
      const result = await fsPromises.writeFile(filePath, data, options);
      if (++writeCount === 1) {
        notifyFirstWriteStarted();
        await firstWriteGate;
      }
      return result;
    },
  };
  const worker = new EventEmitter();
  worker.threadId = 91;
  worker.pid = 9001;
  worker.terminate = async () => {
    setImmediate(() => worker.emit("exit", 0));
    return 0;
  };
  let workerData = null;
  try {
    const profileStore = createProfileStore({
      accountsDir: path.join(dir, "runtime", "accounts"),
      protect: (value) => `p:${value}`,
      unprotect: (value) => value.slice(2),
    });
    await profileStore.importProfile({
      id: "main",
      credentials: {
        CTOKEN: "ct",
        PC_USER_ID: "main",
        PC_TOKEN: "pc",
        BABI_TOKEN: "babi",
        OPEN_ID: "open",
      },
    });
    await profileStore.markValidated("main", undefined, { serverIdx: 726 });
    const server = createSystemServer({
      profileStore,
      rootDir: dir,
      localRequestToken: "test-local-token",
      startupConfirmMs: 0,
      runtimeSettingsFs,
      profileOperationCoordinator: instrumentProfileOperationCoordinator(
        createProfileOperationCoordinator(),
        () => {
          if (++queueCount === 2) notifySecondWriteQueued();
        },
      ),
      runnerOptions: {
        processProvider: async () => [],
        workerFactory(data) {
          workerData = data;
          return worker;
        },
      },
    });
    await server.listen(0);
    try {
      const base = `http://127.0.0.1:${server.port}`;
      const start = postJsonResponse(`${base}/api/profiles/main/start`, {});
      await firstWriteStarted;
      const save = postJsonResponse(`${base}/api/profiles/main/settings`, { pearlHireItemReserveCount: 20 });
      await secondWriteQueued;
      releaseFirstWrite();
      const [startResponse, saveResponse] = await Promise.all([start, save]);

      assert.equal(startResponse.status, 200);
      assert.equal(saveResponse.status, 200);
      const settingsPath = workerData.env.PROFILE_SETTINGS_PATH;
      assert.equal(
        JSON.parse(await fsPromises.readFile(settingsPath, "utf8")).pearlHireItemReserveCount,
        20,
      );
    } finally {
      releaseFirstWrite();
      await server.close();
    }
  } finally {
    releaseFirstWrite();
    await rm(dir, { recursive: true, force: true });
  }
});
