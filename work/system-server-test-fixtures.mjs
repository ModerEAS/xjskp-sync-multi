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

// 测试夹具兼容：既有服务端测试默认按旧版「GET 免令牌」直连本地接口。
// 这里模拟控制台页面先经 /api/session 取得会话令牌，再给同源本地 API/artifacts 请求附带令牌头；
// 业务代码本身仍强制校验令牌，隐私回归测试不导入本夹具、直接验证无令牌被拒。
function installTestSessionAuth() {
  if (globalThis.__xjskpTestSessionAuthInstalled) return;
  globalThis.__xjskpTestSessionAuthInstalled = true;
  const nativeFetch = globalThis.fetch;
  const tokensByOrigin = new Map();
  const getToken = (origin) => {
    if (!tokensByOrigin.has(origin)) {
      tokensByOrigin.set(origin, nativeFetch(origin + "/api/session", { cache: "no-store" })
        .then((rsp) => (rsp.ok ? rsp.json() : null))
        .then((data) => data?.token || null)
        .catch(() => null));
    }
    return tokensByOrigin.get(origin);
  };
  globalThis.fetch = async (input, init = {}) => {
    const url = typeof input === "string" ? input : (input?.url || String(input));
    if (!/^http:\/\/127\.0\.0\.1:\d+\/(?:api|artifacts)\//.test(url) || /\/api\/session(?:\?|$)/.test(url)) {
      return nativeFetch(input, init);
    }
    const method = String(init.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
    if (method !== "GET" && method !== "HEAD") return nativeFetch(input, init);
    const headers = new Headers(init.headers || {});
    if (headers.has("x-xjskp-session-token") || headers.has("cookie")) return nativeFetch(input, init);
    const origin = new URL(url).origin;
    let token = await getToken(origin);
    if (token) headers.set("x-xjskp-session-token", token);
    const response = await nativeFetch(input, { ...init, headers });
    if (response.status === 403) {
      const data = await response.clone().json().catch(() => null);
      if (data?.error === "LOCAL_SESSION_TOKEN_INVALID") {
        tokensByOrigin.delete(origin);
        token = await getToken(origin);
        if (token) headers.set("x-xjskp-session-token", token);
        return await nativeFetch(input, { ...init, headers });
      }
    }
    return response;
  };
}
installTestSessionAuth();

import { createProfileOperationCoordinator } from "./system/profile-operation-coordinator.mjs";
import { writeActiveTask } from "./system/runtime-lock.mjs";
import { createSystemServer } from "./system/server.mjs";
import { getSettingAvailability } from "./system/setting-availability.mjs";
import {
  createPersistentExperienceLevelGuard,
} from "./experience-guard-state.mjs";

export async function createGuardedServerFixture(options = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-guarded-server-"));
  const runtimeDir = path.join(dir, "runtime");
  const stopCalls = [];
  const profileStore = {
    listProfiles: async () => [],
    getProfile: async (id) => ({ id, hasCredentials: false, settings: {} }),
    loadProfileEnv: async () => ({}),
    readSettingsStateForProtocol: async () => {
      throw Object.assign(new Error("profile not found"), { code: "PROFILE_NOT_FOUND" });
    },
    compareAndWriteTentativeSettingsForProtocol: async () => {
      throw new Error("unexpected settings mutation");
    },
    conditionalRollbackSettingsForProtocol: async () => {
      throw new Error("unexpected settings rollback");
    },
  };
  const runner = {
    runtime: async () => ({
      activeTasks: [],
      activeByProfile: options.activeByProfile || {},
      runningCount: Object.keys(options.activeByProfile || {}).length,
      legacyProcesses: [],
    }),
    startLoop: async () => ({ profileId: "main" }),
    runOnce: async () => ({ exitCode: 0 }),
    stop: async (profileId = null) => {
      stopCalls.push(profileId);
      return { stopped: true };
    },
    stopLegacy: async () => ({ stopped: false }),
  };
  const server = createSystemServer({
    rootDir: dir,
    runtimeDir,
    profileStore,
    runner,
    coordinatedRunner: createTestCoordinatedRunner(runner),
    gameVersionService: options.gameVersionService,
    gameVersionScheduler: options.gameVersionScheduler,
    gameDataSyncService: options.gameDataSyncService,
    localRequestToken: options.localRequestToken,
    legacyMigrator: {
      inspect: async () => ({ complete: false }),
      migrate: async () => ({ migrated: false }),
    },
  });
  await server.listen(0);
  return {
    base: `http://127.0.0.1:${server.port}`,
    runtimeDir,
    stopCalls,
    async close() {
      await server.close().catch(() => {});
      await rm(dir, { recursive: true, force: true });
    },
  };
}

export async function postJson(url, body, token = "test-local-token") {
  const settingsHeaders = await buildProfileSettingsTestHeaders(url, token);
  const rsp = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-xjskp-session-token": token,
      ...settingsHeaders,
    },
    body: JSON.stringify(body),
  });
  const json = await rsp.json();
  if (!rsp.ok) {
    throw new Error(JSON.stringify(json));
  }
  return json;
}

export async function postJsonResponse(url, body, token = "test-local-token", snapshot = null) {
  const settingsHeaders = await buildProfileSettingsTestHeaders(url, token, snapshot);
  const rsp = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-xjskp-session-token": token,
      ...settingsHeaders,
    },
    body: JSON.stringify(body),
  });
  const json = await rsp.json();
  return { status: rsp.status, json };
}

export let profileSettingsTransactionSequence = 0;

export async function buildProfileSettingsTestHeaders(url, token, snapshot = null) {
  if (!/\/api\/profiles\/[^/]+\/settings\/?$/.test(String(url))) return {};
  let current = snapshot;
  if (!current) {
    const response = await fetch(url, {
      headers: { "x-xjskp-session-token": token },
    });
    current = await response.json();
  }
  profileSettingsTransactionSequence += 1;
  return {
    "if-match": `"${current.settingsEpoch}:${current.settingsRevision}"`,
    "x-xjskp-settings-transaction-id": `server-test-transaction-${profileSettingsTransactionSequence}`,
  };
}

export function instrumentProfileOperationCoordinator(coordinator, onQueued) {
  return {
    run(profileId, operation) {
      onQueued(profileId);
      return coordinator.run(profileId, operation);
    },
    runCanonical(profileId, operation) {
      onQueued(profileId);
      return coordinator.runCanonical(profileId, operation);
    },
  };
}

export function createTestCoordinatedRunner(runner) {
  if (typeof runner.beginAutomationAlreadyCoordinated === "function") return runner;
  return {
    ...runner,
    async beginAutomationAlreadyCoordinated(profile, mode) {
      if (mode === "loop") {
        const started = await runner.startLoop(profile);
        return {
          confirmStartup: async () => started,
          waitForExit: async () => started,
        };
      }
      if (typeof runner.beginRunOnce === "function") {
        return runner.beginRunOnce(profile, mode);
      }
      return {
        waitForExit: async () => runner.runOnce(profile, mode),
      };
    },
  };
}

export async function rawGet(port, pathname, headers = {}) {
  const mergedHeaders = { ...headers };
  const hasAuth = Object.keys(mergedHeaders).some((key) => /^(x-xjskp-session-token|cookie)$/i.test(key));
  if (!hasAuth) mergedHeaders["x-xjskp-session-token"] = "test-local-token";
  return await new Promise((resolve, reject) => {
    const req = http.request({ hostname: "127.0.0.1", port, path: pathname, headers: mergedHeaders, agent: false }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.once("error", reject);
    req.end();
  });
}

export async function assertOneShotSettingsCanSaveBeforeExit(t, action) {
  const dir = await mkdtemp(path.join(tmpdir(), `xjskp-one-shot-settings-${action}-`));
  const worker = new EventEmitter();
  worker.threadId = action === "once" ? 93 : 94;
  worker.pid = process.pid;
  worker.terminate = async () => {
    setImmediate(() => worker.emit("exit", 1));
    return 1;
  };
  let notifyTaskRegistered;
  const taskRegistered = new Promise((resolve) => {
    notifyTaskRegistered = resolve;
  });
  let exited = false;
  let server = null;
  t.after(async () => {
    if (!exited) worker.emit("exit", 1);
    await server?.close().catch(() => {});
    await rm(dir, { recursive: true, force: true });
  });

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
  server = createSystemServer({
    profileStore,
    rootDir: dir,
    localRequestToken: "test-local-token",
    startupConfirmMs: 0,
    runnerOptions: {
      processProvider: async () => [{
        ProcessId: process.pid,
        Name: "node.exe",
        CommandLine: "node work/system/server.mjs",
      }],
      workerFactory() {
        return worker;
      },
      async writeActiveTaskFn(runtimeDir, task) {
        const record = await writeActiveTask(runtimeDir, task);
        notifyTaskRegistered();
        return record;
      },
    },
  });
  await server.listen(0);
  const base = `http://127.0.0.1:${server.port}`;
  const oneShot = postJsonResponse(`${base}/api/profiles/main/${action}`, {});
  await taskRegistered;

  const beforeSave = await (await fetch(`${base}/api/runtime`)).json();
  assert.equal(beforeSave.runningCount, 1);
  assert.equal(beforeSave.activeByProfile.main?.mode, action === "validate" ? "orders" : action);
  const saved = await postJsonResponse(`${base}/api/profiles/main/settings`, { pearlHireItemReserveCount: 20 });
  assert.equal(saved.status, 200);
  assert.equal(
    JSON.parse(await fsPromises.readFile(path.join(dir, "runtime", "settings", "main.json"), "utf8")).pearlHireItemReserveCount,
    20,
  );
  const whilePending = await (await fetch(`${base}/api/runtime`)).json();
  assert.equal(whilePending.runningCount, 1);
  assert.equal(whilePending.activeByProfile.main?.mode, action === "validate" ? "orders" : action);

  exited = true;
  worker.emit("exit", 0);
  const completed = await oneShot;
  assert.equal(completed.status, action === "validate" ? 422 : 200);
  assert.equal(action === "validate" ? completed.json.result.exitCode : completed.json.exitCode, 0);
}

export function withDeadline(promise, timeoutMs, label) {
  let timer = null;
  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} 超时（${timeoutMs}ms）`)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export async function writeRuntimeSettingsWithFixedTmp(fileSystem, runtimeDir, settings) {
  const settingsDir = path.join(runtimeDir, "settings");
  const settingsPath = path.join(settingsDir, "main.json");
  const tmpPath = `${settingsPath}.tmp`;
  await fileSystem.mkdir(settingsDir, { recursive: true });
  await fileSystem.writeFile(tmpPath, `${JSON.stringify(settings)}\n`, "utf8");
  await fileSystem.rename(tmpPath, settingsPath);
}
