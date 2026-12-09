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

test("system API 删除账号时 runner.stop 重入同一 profile 队列不会自锁", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-profile-delete-reentrant-"));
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
  const coordinator = createProfileOperationCoordinator();
  const reentered = [];
  const runner = {
    runtime: async () => ({
      active: null,
      activeTasks: [],
      activeByProfile: {},
      recoveryByProfile: {},
      desiredRuns: [],
    }),
    // 真实 runner.stop 会经 recoveryCoordinator 再次进入同一 profile 的串行队列
    //（process-manager stopDesiredRun -> profile-start-coordination runForProfile），
    // 这里显式模拟该重入，回归「在协调队列内调用 stop 导致自锁」的问题。
    stop: async (profileId = null) => {
      await coordinator.runCanonical(profileId, async () => {
        reentered.push(profileId);
        return { status: "stopped", profileId };
      });
      return { stopped: true, profileId };
    },
    stopLegacy: async () => ({ stopped: false }),
  };
  server = createSystemServer({
    profileStore,
    runner,
    coordinatedRunner: createTestCoordinatedRunner(runner),
    profileOperationCoordinator: coordinator,
    rootDir: dir,
    profileDeleteQuiescenceTimeoutMs: 600,
    profileDeleteQuiescencePollMs: 20,
    localRequestToken: "test-local-token",
  });
  await server.listen(0);
  const base = `http://127.0.0.1:${server.port}`;

  const deleted = await withDeadline(
    postJsonResponse(`${base}/api/profiles/main/delete`, { confirm: true }),
    5000,
    "POST /api/profiles/main/delete",
  );
  assert.equal(deleted.status, 200);
  assert.equal(deleted.json.deleted, true);
  assert.deepEqual(reentered, ["main"]);

  const listed = await withDeadline(
    fetch(`${base}/api/profiles`).then(async (response) => ({
      status: response.status,
      json: await response.json(),
    })),
    3000,
    "GET /api/profiles",
  );
  assert.equal(listed.status, 200);
  assert.deepEqual(listed.json.profiles.map((profile) => profile.id), []);
});

test("system API 删除账号时停止或静止探测超时不会卡死其它接口", async (t) => {
  const quiescentRuntime = async () => ({
    active: null,
    activeTasks: [],
    activeByProfile: {},
    recoveryByProfile: {},
    desiredRuns: [],
  });
  const scenarios = [
    {
      name: "停止任务永不返回",
      runner: {
        runtime: quiescentRuntime,
        stop: () => new Promise(() => {}),
        shutdown: async () => ({ stopped: false }),
        stopLegacy: async () => ({ stopped: false }),
      },
      serverOptions: { profileDeleteStopTimeoutMs: 120 },
      expectedStatus: 200,
      expectedCode: null,
      deleted: true,
    },
    {
      name: "运行状态探测永不返回",
      runner: {
        snapshot: () => new Promise(() => {}),
        stop: async () => ({ stopped: false }),
        stopLegacy: async () => ({ stopped: false }),
      },
      serverOptions: { profileDeleteQuiescenceProbeTimeoutMs: 120 },
      expectedStatus: 503,
      expectedCode: "PROFILE_DELETE_QUIESCENCE_TIMEOUT",
      deleted: false,
    },
  ];
  for (const scenario of scenarios) {
    const dir = await mkdtemp(path.join(tmpdir(), "xjskp-profile-delete-timeout-"));
    let server = null;
    try {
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
      server = createSystemServer({
        profileStore,
        runner: scenario.runner,
        coordinatedRunner: createTestCoordinatedRunner(scenario.runner),
        rootDir: dir,
        profileDeleteQuiescenceTimeoutMs: 600,
        profileDeleteQuiescencePollMs: 20,
        localRequestToken: "test-local-token",
        ...scenario.serverOptions,
      });
      await server.listen(0);
      const base = `http://127.0.0.1:${server.port}`;

      const deleted = await withDeadline(
        postJsonResponse(`${base}/api/profiles/main/delete`, { confirm: true }),
        5000,
        `POST delete (${scenario.name})`,
      );
      assert.equal(deleted.status, scenario.expectedStatus, scenario.name);
      if (scenario.expectedCode) {
        assert.equal(deleted.json.error, scenario.expectedCode, scenario.name);
      }

      const listed = await withDeadline(
        fetch(`${base}/api/profiles`).then(async (response) => ({
          status: response.status,
          json: await response.json(),
        })),
        3000,
        `GET /api/profiles (${scenario.name})`,
      );
      assert.equal(listed.status, 200, scenario.name);
      assert.deepEqual(
        listed.json.profiles.map((profile) => profile.id),
        scenario.deleted ? [] : ["main"],
        scenario.name,
      );
    } finally {
      await server?.close().catch(() => {});
      await rm(dir, { recursive: true, force: true });
    }
  }
});
