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

test("fixed runtime settings tmp fails when controlled writes overlap", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-fixed-runtime-settings-"));
  let resolveFirstWriteStarted;
  let releaseFirstWrite;
  let resolveSecondWriteStarted;
  let releaseSecondWrite;
  const firstWriteStarted = new Promise((resolve) => {
    resolveFirstWriteStarted = resolve;
  });
  const firstWriteGate = new Promise((resolve) => {
    releaseFirstWrite = resolve;
  });
  const secondWriteStarted = new Promise((resolve) => {
    resolveSecondWriteStarted = resolve;
  });
  const secondWriteGate = new Promise((resolve) => {
    releaseSecondWrite = resolve;
  });
  let writeCount = 0;
  const fileSystem = {
    ...fsPromises,
    async writeFile(filePath, data, writeOptions) {
      await fsPromises.writeFile(filePath, data, writeOptions);
      const writeNumber = ++writeCount;
      if (writeNumber === 1) {
        resolveFirstWriteStarted();
        await firstWriteGate;
      }
      if (writeNumber === 2) {
        resolveSecondWriteStarted();
        await secondWriteGate;
      }
    },
  };
  try {
    const first = writeRuntimeSettingsWithFixedTmp(fileSystem, dir, { flowerRackTargetArtId: 305101 });
    await firstWriteStarted;
    const second = writeRuntimeSettingsWithFixedTmp(fileSystem, dir, { flowerRackTargetArtId: 302003 });
    await secondWriteStarted;
    releaseFirstWrite();
    await first;
    releaseSecondWrite();
    await assert.rejects(second, /ENOENT/);
  } finally {
    releaseFirstWrite();
    releaseSecondWrite();
    await rm(dir, { recursive: true, force: true });
  }
});

test("system API rolls profile settings back when the runtime settings write fails", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-settings-rollback-"));
  let server = null;
  t.after(async () => {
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
  const runtimeSettingsStore = {
    runtimeDir: path.join(dir, "runtime"),
    settingsPath(profileId) {
      return path.join(dir, "runtime", "settings", `${profileId}.json`);
    },
    async runCanonicalMigrationExclusive(profileId, operation) {
      return operation({
        kind: "runtime",
        directory: path.join(dir, "runtime", "settings"),
        targetPath: this.settingsPath(profileId),
      });
    },
    async compareVersionedForProtocol() {
      return { classification: "legacy" };
    },
    async publishVersionedForProtocol() {
      throw new Error("controlled runtime settings failure");
    },
    async reconcileVersionedForProtocol() {
      throw new Error("controlled runtime settings failure");
    },
    async drain() {},
  };
  const runner = {
    async runtime() {
      return { active: null, activeTasks: [], activeByProfile: {} };
    },
    async stop() {
      return { stopped: false };
    },
  };
  server = createSystemServer({
    profileStore,
    runtimeSettingsStore,
    runner,
    coordinatedRunner: createTestCoordinatedRunner(runner),
    rootDir: dir,
    localRequestToken: "test-local-token",
  });
  await server.listen(0);

  const loaded = await profileStore.readSettingsStateForProtocol("main");
  const response = await postJsonResponse(
    `http://127.0.0.1:${server.port}/api/profiles/main/settings`,
    { teamOrderTriggerProtectionEnabled: false },
    "test-local-token",
    loaded.snapshot,
  );

  assert.equal(response.status, 503);
  assert.equal(response.json.commitState, "not-applied");
  assert.equal(
    (await profileStore.getProfileSettings("main"))
      .teamOrderTriggerProtectionEnabled,
    true,
  );
});

test("system API rejects cross-site mutations before invoking the runner", async () => {
  const fixture = await createGuardedServerFixture({ localRequestToken: "test-local-token" });
  try {
    const rsp = await fetch(`${fixture.base}/api/system/stop`, {
      method: "POST",
      headers: {
        origin: "https://attacker.example",
        "content-type": "application/json",
        "x-xjskp-session-token": "test-local-token",
      },
      body: "{}",
    });
    assert.equal(rsp.status, 403);
    assert.equal(fixture.stopCalls.length, 0);
  } finally {
    await fixture.close();
  }
});

test("system API rejects encoded profile ids and traversal log names", async () => {
  const fixture = await createGuardedServerFixture({ localRequestToken: "test-local-token" });
  try {
    const statusRsp = await fetch(`${fixture.base}/api/profiles/..%2Faccounts/status`);
    assert.equal(statusRsp.status, 400);
    const logRsp = await fetch(`${fixture.base}/api/profiles/main/logs?name=${encodeURIComponent("auto-plant-/../../../outside.log")}`);
    assert.equal(logRsp.status, 400);
  } finally {
    await fixture.close();
  }
});

test("team order artifact routes paginate one profile and reject traversal", async () => {
  const fixture = await createGuardedServerFixture({ localRequestToken: "test-local-token" });
  const p1Dir = path.join(fixture.runtimeDir, "status", "p1", "team-orders");
  const p2Dir = path.join(fixture.runtimeDir, "status", "p2", "team-orders");
  const p1HtmlName = "team-order-20260724T000000000Z-aaaaaaaaaaaaaaaaaaaaaaaa.html";
  const p2HtmlName = "team-order-20260725T000000000Z-bbbbbbbbbbbbbbbbbbbbbbbb.html";
  try {
    await mkdir(p1Dir, { recursive: true });
    await mkdir(p2Dir, { recursive: true });
    await writeFile(path.join(p1Dir, "aaaaaaaaaaaaaaaaaaaaaaaa.json"), JSON.stringify({
      runId: "aaaaaaaaaaaaaaaaaaaaaaaa",
      profileId: "p1",
      startedAt: "2026-07-24T00:00:00.000Z",
      finishedAt: null,
      finalStatus: "running",
      htmlFile: p1HtmlName,
    }), "utf8");
    await writeFile(path.join(p1Dir, p1HtmlName), "<h1>p1 archive</h1>", "utf8");
    await writeFile(path.join(p1Dir, "broken.json"), "{broken", "utf8");
    await writeFile(path.join(p2Dir, "bbbbbbbbbbbbbbbbbbbbbbbb.json"), JSON.stringify({
      runId: "bbbbbbbbbbbbbbbbbbbbbbbb",
      profileId: "p2",
      startedAt: "2026-07-25T00:00:00.000Z",
      finishedAt: "2026-07-25T00:01:00.000Z",
      finalStatus: "completed",
      htmlFile: p2HtmlName,
    }), "utf8");
    await writeFile(path.join(p2Dir, p2HtmlName), "<h1>p2 secret</h1>", "utf8");

    const listedRsp = await fetch(`${fixture.base}/api/profiles/p1/team-orders?page=1&pageSize=20`);
    assert.equal(listedRsp.status, 200);
    const listed = await listedRsp.json();
    assert.equal(listed.total, 2);
    assert.equal(listed.items.some((item) => item.profileId === "p2"), false);
    assert.equal(listed.items.some((item) => item.readError === true), true);

    const artifactRsp = await fetch(`${fixture.base}/artifacts/p1/team-orders/${p1HtmlName}`);
    assert.equal(artifactRsp.status, 200);
    assert.equal(await artifactRsp.text(), "<h1>p1 archive</h1>");

    const traversalRsp = await fetch(`${fixture.base}/artifacts/p1/team-orders/..%2Fp2%2Fsecret.html`);
    assert.equal(traversalRsp.status, 400);
  } finally {
    await fixture.close();
  }
});

test("team order list and HTML routes reject a p1 junction that resolves into p2", async () => {
  const fixture = await createGuardedServerFixture({ localRequestToken: "test-local-token" });
  const p1StatusDir = path.join(fixture.runtimeDir, "status", "p1");
  const p1Dir = path.join(p1StatusDir, "team-orders");
  const p2Dir = path.join(fixture.runtimeDir, "status", "p2", "team-orders");
  const runId = "eeeeeeeeeeeeeeeeeeeeeeee";
  const htmlName = `team-order-20260725T000000000Z-${runId}.html`;
  try {
    await mkdir(p1StatusDir, { recursive: true });
    await mkdir(p2Dir, { recursive: true });
    await writeFile(path.join(p2Dir, `${runId}.json`), JSON.stringify({
      runId,
      profileId: "p2",
      startedAt: "2026-07-25T00:00:00.000Z",
      finishedAt: null,
      finalStatus: "running",
      htmlFile: htmlName,
    }), "utf8");
    await writeFile(path.join(p2Dir, htmlName), "<h1>p2 junction secret</h1>", "utf8");
    await fsPromises.symlink(p2Dir, p1Dir, process.platform === "win32" ? "junction" : "dir");

    const listedRsp = await fetch(`${fixture.base}/api/profiles/p1/team-orders`);
    assert.equal(listedRsp.status, 400);
    assert.doesNotMatch(await listedRsp.text(), /p2|junction secret/);

    const artifactRsp = await fetch(`${fixture.base}/artifacts/p1/team-orders/${htmlName}`);
    assert.equal(artifactRsp.status, 400);
    assert.doesNotMatch(await artifactRsp.text(), /junction secret/);
  } finally {
    await fixture.close();
  }
});

test("system server rejects invalid Host before API, artifact, and static dispatch", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-host-guard-"));
  const publicDir = path.join(dir, "public");
  const runtimeDir = path.join(dir, "runtime");
  const runner = {
    snapshot: async () => ({ activeTasks: [], activeByProfile: {}, runningCount: 0, legacyProcesses: [] }),
    runtime: async () => ({ activeTasks: [], activeByProfile: {}, runningCount: 0, legacyProcesses: [] }),
    stop: async () => ({ stopped: false }),
  };
  await mkdir(path.join(runtimeDir, "status", "main"), { recursive: true });
  await mkdir(publicDir, { recursive: true });
  await writeFile(path.join(publicDir, "index.html"), "public-safe", "utf8");
  await writeFile(path.join(runtimeDir, "status", "main", "garden-status.json"), "artifact-secret", "utf8");
  const server = createSystemServer({ rootDir: dir, runtimeDir, publicDir, runner, coordinatedRunner: createTestCoordinatedRunner(runner), localRequestToken: "test-local-token" });
  await server.listen(0);
  try {
    const base = `http://127.0.0.1:${server.port}`;
    for (const pathname of ["/api/runtime", "/artifacts/main/garden-status.json", "/"]) {
      const rsp = await rawGet(server.port, pathname, { host: `attacker.invalid:${server.port}` });
      assert.equal(rsp.status, 403);
      assert.doesNotMatch(rsp.body, /artifact-secret|public-safe/);
    }
    const publicIp = await rawGet(server.port, "/api/health", { host: `8.8.8.8:${server.port}` });
    assert.equal(publicIp.status, 403);
    const lan = await rawGet(server.port, "/api/health", { host: `192.168.1.50:${server.port}` });
    assert.equal(lan.status, 200);
    // 双栈监听（::）同时接受 IPv4 与 IPv6，满足局域网与代理访问。
    assert.equal(server.host, "127.0.0.1");
    const legal = await fetch(`${base}/artifacts/main/garden-status.json`);
    assert.equal(legal.status, 200);
    assert.equal(await legal.text(), "artifact-secret");
  } finally {
    await server.close().catch(() => {});
    await rm(dir, { recursive: true, force: true });
  }
});

test("system server allows a whitelisted CGN host and rejects others", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-allowed-hosts-"));
  const publicDir = path.join(dir, "public");
  const runtimeDir = path.join(dir, "runtime");
  const runner = {
    snapshot: async () => ({ activeTasks: [], activeByProfile: {}, runningCount: 0, legacyProcesses: [] }),
    runtime: async () => ({ activeTasks: [], activeByProfile: {}, runningCount: 0, legacyProcesses: [] }),
    stop: async () => ({ stopped: false }),
  };
  await mkdir(path.join(runtimeDir, "status", "main"), { recursive: true });
  await mkdir(publicDir, { recursive: true });
  await writeFile(path.join(publicDir, "index.html"), "public-safe", "utf8");
  const server = createSystemServer({
    rootDir: dir,
    runtimeDir,
    publicDir,
    runner,
    coordinatedRunner: createTestCoordinatedRunner(runner),
    localRequestToken: "test-local-token",
    allowedHosts: ["100.110.1.2"],
  });
  await server.listen(0);
  try {
    const cgn = await rawGet(server.port, "/api/health", { host: `100.110.1.2:${server.port}` });
    assert.equal(cgn.status, 200);
    const other = await rawGet(server.port, "/api/health", { host: `100.110.1.3:${server.port}` });
    assert.equal(other.status, 403);
  } finally {
    await server.close().catch(() => {});
    await rm(dir, { recursive: true, force: true });
  }
});

test("system API saves allowed hosts and applies them without a restart", async () => {
  const fixture = await createGuardedServerFixture({ localRequestToken: "test-local-token" });
  const port = Number(new URL(fixture.base).port);
  try {
    const denied = await rawGet(port, "/api/health", { host: `100.110.1.2:${port}` });
    assert.equal(denied.status, 403);

    const saved = await postJsonResponse(`${fixture.base}/api/system/settings`, { allowedHosts: ["100.110.1.2"] });
    assert.equal(saved.status, 200);
    assert.deepEqual(saved.json, { allowedHosts: ["100.110.1.2"] });

    const allowed = await rawGet(port, "/api/health", { host: `100.110.1.2:${port}` });
    assert.equal(allowed.status, 200);
    const other = await rawGet(port, "/api/health", { host: `100.110.1.3:${port}` });
    assert.equal(other.status, 403);

    const current = await (await fetch(`${fixture.base}/api/system/settings`)).json();
    assert.deepEqual(current, { allowedHosts: ["100.110.1.2"] });

    const persisted = JSON.parse(
      await fsPromises.readFile(path.join(fixture.runtimeDir, "settings", "system.json"), "utf8"),
    );
    assert.deepEqual(persisted, { allowedHosts: ["100.110.1.2"] });
  } finally {
    await fixture.close();
  }
});

test("system API rejects invalid allowed hosts with 400 and does not persist them", async () => {
  const fixture = await createGuardedServerFixture({ localRequestToken: "test-local-token" });
  try {
    const outOfRange = await postJsonResponse(`${fixture.base}/api/system/settings`, { allowedHosts: ["999.999.1.1"] });
    assert.equal(outOfRange.status, 400);
    assert.equal(outOfRange.json.error, "INVALID_SYSTEM_SETTINGS");

    const notArray = await postJsonResponse(`${fixture.base}/api/system/settings`, { allowedHosts: "100.66.1.2" });
    assert.equal(notArray.status, 400);

    const badFormat = await postJsonResponse(`${fixture.base}/api/system/settings`, { allowedHosts: ["http://evil.example"] });
    assert.equal(badFormat.status, 400);

    const settingsPath = path.join(fixture.runtimeDir, "settings", "system.json");
    const persisted = await fsPromises.readFile(settingsPath, "utf8").then(() => true).catch(() => false);
    assert.equal(persisted, false);
  } finally {
    await fixture.close();
  }
});

test("system server loads persisted allowed hosts at startup", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-load-settings-"));
  const publicDir = path.join(dir, "public");
  const runtimeDir = path.join(dir, "runtime");
  const runner = {
    snapshot: async () => ({ activeTasks: [], activeByProfile: {}, runningCount: 0, legacyProcesses: [] }),
    runtime: async () => ({ activeTasks: [], activeByProfile: {}, runningCount: 0, legacyProcesses: [] }),
    stop: async () => ({ stopped: false }),
  };
  await mkdir(path.join(runtimeDir, "settings"), { recursive: true });
  await mkdir(publicDir, { recursive: true });
  await writeFile(path.join(publicDir, "index.html"), "public-safe", "utf8");
  await writeFile(
    path.join(runtimeDir, "settings", "system.json"),
    JSON.stringify({ allowedHosts: ["100.110.1.2"] }),
    "utf8",
  );
  const server = createSystemServer({
    rootDir: dir,
    runtimeDir,
    publicDir,
    runner,
    coordinatedRunner: createTestCoordinatedRunner(runner),
    localRequestToken: "test-local-token",
  });
  await server.listen(0);
  try {
    const allowed = await rawGet(server.port, "/api/health", { host: `100.110.1.2:${server.port}` });
    assert.equal(allowed.status, 200);
    const other = await rawGet(server.port, "/api/health", { host: `100.110.1.3:${server.port}` });
    assert.equal(other.status, 403);
  } finally {
    await server.close().catch(() => {});
    await rm(dir, { recursive: true, force: true });
  }
});

test("system API profile listing does not trigger legacy migration", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-legacy-list-"));
  let migrationCalls = 0;
  const profileStore = createProfileStore({
    accountsDir: path.join(dir, "runtime", "accounts"),
    protect: (value) => `p:${value}`,
    unprotect: (value) => value.slice(2),
  });
  const legacyMigrator = {
    inspect: async () => ({ exists: true, complete: true, profileId: "legacy-main" }),
    migrate: async () => {
      migrationCalls += 1;
      return {
        profile: await profileStore.importProfile({
          id: "legacy-main",
          credentials: {
            CTOKEN: "ct",
            PC_USER_ID: "legacy-main",
            PC_TOKEN: "pc",
            BABI_TOKEN: "babi",
            OPEN_ID: "open",
          },
        }),
      };
    },
  };
  const runner = {
    runtime: async () => ({ activeTasks: [], activeByProfile: {}, runningCount: 0, legacyProcesses: [] }),
    stop: async () => ({ stopped: false }),
  };
  const server = createSystemServer({
    rootDir: dir,
    runtimeDir: path.join(dir, "runtime"),
    profileStore,
    runner,
    coordinatedRunner: createTestCoordinatedRunner(runner),
    legacyMigrator,
    localRequestToken: "test-local-token",
  });
  await server.listen(0);
  try {
    const base = `http://127.0.0.1:${server.port}`;
    const listed = await (await fetch(`${base}/api/profiles`)).json();
    assert.deepEqual(listed.profiles, []);
    assert.deepEqual(listed.legacyMigration, {
      attempted: false,
      migrated: false,
      status: { exists: true, complete: true, profileId: "legacy-main" },
    });
    assert.equal(migrationCalls, 0);
    // 账号接口必须附带「设置接线可用性」这一代码事实：控制台据此把没接线的开关灰显不可选，
    // 前端不许自己猜（登记处见 work/system/setting-availability.mjs）。只加字段、不减字段。
    assert.deepEqual(listed.settingAvailability, getSettingAvailability());

    const missingToken = await fetch(`${base}/api/migration/legacy-credentials`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    assert.equal(missingToken.status, 403);
    const crossSite = await fetch(`${base}/api/migration/legacy-credentials`, {
      method: "POST",
      headers: {
        origin: "https://attacker.example",
        "content-type": "application/json",
        "x-xjskp-session-token": "test-local-token",
      },
      body: "{}",
    });
    assert.equal(crossSite.status, 403);
    assert.equal(migrationCalls, 0);

    const migrated = await postJson(`${base}/api/migration/legacy-credentials`, {});
    assert.equal(migrated.profile.id, "legacy-main");
    assert.equal(migrationCalls, 1);
  } finally {
    await server.close().catch(() => {});
    await rm(dir, { recursive: true, force: true });
  }
});

// 2026-12-09 优雅停止（docs/specs/2026-12-09-graceful-stop/）：
// 控制台退出必须先等自动化收尾；超时不能把退出绑架，但必须留下 timedOut 证据。

function buildStopEvidenceRunner(overrides = {}) {
  return {
    snapshot: async () => ({ activeTasks: [], activeByProfile: {}, runningCount: 0, legacyProcesses: [] }),
    runtime: async () => ({ activeTasks: [], activeByProfile: {}, runningCount: 0, legacyProcesses: [] }),
    stop: async () => ({ stopped: false }),
    ...overrides,
  };
}

test("/api/runtime exposes the stop report and the inflight recovery summary", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runtime-stop-evidence-"));
  const publicDir = path.join(dir, "public");
  const runtimeDir = path.join(dir, "runtime");
  await mkdir(publicDir, { recursive: true });
  await mkdir(path.join(runtimeDir, "system", "inflight", "recovered"), { recursive: true });
  await writeFile(path.join(runtimeDir, "system", "last-stop.json"), JSON.stringify({
    version: 1,
    at: "2026-12-09T05:00:00.000Z",
    scope: "profile",
    trigger: "user",
    timedOut: false,
    forced: true,
    pendingProfiles: [],
    profiles: [{
      profileId: "main",
      stopped: true,
      reason: "user-stopped",
      stopPhases: [
        { phase: "graceful", waitedMs: 2_000, exited: false, extended: true },
        { phase: "hard", waitedMs: 2_000, exited: false },
        { phase: "killed", waitedMs: 12, exited: true },
      ],
    }],
  }), "utf8");
  await writeFile(
    path.join(runtimeDir, "system", "inflight", "recovered", "main-2026-12-09T05-00-00-000Z.json"),
    JSON.stringify({
      version: 1,
      profileId: "main",
      iface: "gs.orderTeam.submitOrder",
      argFingerprint: "sha256:deadbeef",
      pid: 1234,
      startedAt: "2026-12-09T04:59:00.000Z",
      phase: "sent",
    }),
    "utf8",
  );
  const runner = buildStopEvidenceRunner();
  const server = createSystemServer({
    rootDir: dir,
    runtimeDir,
    publicDir,
    runner,
    coordinatedRunner: createTestCoordinatedRunner(runner),
    localRequestToken: "test-stop-evidence",
  });
  await server.listen(0);
  try {
    const body = await (await fetch(`http://127.0.0.1:${server.port}/api/runtime`)).json();
    assert.equal(body.stop.trigger, "user");
    assert.equal(body.stop.forced, true);
    assert.deepEqual(body.stop.profiles[0].stopPhases.map((phase) => phase.phase), ["graceful", "hard", "killed"]);
    assert.equal(body.inflightRecovery.count, 1);
    assert.equal(body.inflightRecovery.last.iface, "gs.orderTeam.submitOrder");
    assert.equal(body.inflightRecovery.last.profileId, "main");
  } finally {
    await server.close().catch(() => {});
    await rm(dir, { recursive: true, force: true });
  }
});

test("system server drains the automation runner before closing the HTTP server", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-server-drain-order-"));
  const publicDir = path.join(dir, "public");
  const runtimeDir = path.join(dir, "runtime");
  await mkdir(publicDir, { recursive: true });
  const events = [];
  const runner = buildStopEvidenceRunner({
    shutdown: async () => {
      events.push("shutdown");
      return { stopped: true };
    },
    stop: async () => {
      events.push("stop");
      return { stopped: true };
    },
  });
  const server = createSystemServer({
    rootDir: dir,
    runtimeDir,
    publicDir,
    runner,
    coordinatedRunner: createTestCoordinatedRunner(runner),
    localRequestToken: "test-drain-order",
  });
  await server.listen(0);
  await server.close();
  assert.deepEqual(events, ["shutdown"], "关闭控制台必须先调用 runner.shutdown 收尾");
  assert.equal(server.port, null);
  await rm(dir, { recursive: true, force: true });
});

test("system server records a timedOut stop report instead of hanging on a stuck drain", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-server-drain-timeout-"));
  const publicDir = path.join(dir, "public");
  const runtimeDir = path.join(dir, "runtime");
  await mkdir(publicDir, { recursive: true });
  let releaseShutdown = () => {};
  const shutdownGate = new Promise((resolve) => {
    releaseShutdown = resolve;
  });
  const runner = buildStopEvidenceRunner({
    snapshot: async () => ({
      activeTasks: [],
      activeByProfile: { main: { profileId: "main" } },
      runningCount: 1,
      legacyProcesses: [],
    }),
    runtime: async () => ({
      activeTasks: [],
      activeByProfile: { main: { profileId: "main" } },
      runningCount: 1,
      legacyProcesses: [],
    }),
    shutdown: async () => {
      await shutdownGate;
      return { stopped: true };
    },
  });
  const server = createSystemServer({
    rootDir: dir,
    runtimeDir,
    publicDir,
    runner,
    coordinatedRunner: createTestCoordinatedRunner(runner),
    localRequestToken: "test-drain-timeout",
    shutdownDrainTimeoutMs: 50,
  });
  await server.listen(0);
  try {
    await server.close();
    const report = JSON.parse(
      await fsPromises.readFile(path.join(runtimeDir, "system", "last-stop.json"), "utf8"),
    );
    assert.equal(report.timedOut, true);
    assert.equal(report.trigger, "shutdown");
    assert.deepEqual(report.pendingProfiles, ["main"]);
  } finally {
    releaseShutdown();
    await new Promise((resolve) => setImmediate(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

