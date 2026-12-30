import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough, Writable } from "node:stream";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { pickAlipayQrClip } from "./alipay-login-clip.mjs";
import { createAlipayLoginService, resolveEgoBrowserPath } from "./system/alipay-login-service.mjs";
import { createDesiredRunStore } from "./system/automation-recovery.mjs";
import { createProfileStore } from "./system/profile-store.mjs";
import { readLastTaskExits, writeLastTaskExit } from "./system/runtime-lock.mjs";
import { createSystemServer } from "./system/server.mjs";

const VIEWPORT = { width: 1920, height: 922 };

function createFakeChild() {
  const child = new EventEmitter();
  child.stdin = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.killCalls = 0;
  child.kill = () => {
    child.killCalls += 1;
    return true;
  };
  return child;
}

async function createFixture(options = {}) {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "alipay-login-"));
  const runtimeDir = path.join(rootDir, "runtime");
  await fs.mkdir(runtimeDir, { recursive: true });
  const children = [];
  const spawnCalls = [];
  const applied = [];
  const service = createAlipayLoginService({
    rootDir,
    runtimeDir,
    egoPath: "C:/fake/ego-browser.exe",
    spawn: (command, args, opts) => {
      const child = createFakeChild();
      children.push({ child, command, args, options: opts });
      spawnCalls.push({ command, args, options: opts });
      return child;
    },
    applyCredentials: async (captured, context) => {
      applied.push({ captured, context });
      if (typeof options.applyCredentials === "function") {
        return await options.applyCredentials(captured, context);
      }
      return { profile: { id: `profile-${captured.pcUserId}`, label: "主号" } };
    },
  });
  return { rootDir, runtimeDir, service, children, spawnCalls, applied };
}

function createStubRunner() {
  return {
    runtime: async () => ({ activeTasks: [], activeByProfile: {} }),
    stop: async () => ({ stopped: false }),
    startLoop: async () => ({ started: true }),
    runOnce: async () => ({ exitCode: 0 }),
    confirmFreshLogin: async () => false,
    // createProfileStartCoordination 在装配阶段就会校验这个方法存在
    beginAutomationAlreadyCoordinated: async () => ({
      confirmStartup: async () => ({ started: true }),
      waitForExit: async () => ({ exitCode: 0 }),
    }),
  };
}

test("pickAlipayQrClip prefers the hinted square element over a larger wrapper", () => {
  const clip = pickAlipayQrClip([
    { tag: "div", x: 700, y: 120, width: 520, height: 520, hint: true, detail: "login-card" },
    { tag: "img", x: 862, y: 260, width: 196, height: 196, hint: true, detail: "qr-code-img" },
    { tag: "iframe", x: 0, y: 0, width: 1920, height: 922, hint: false, detail: "" },
  ], VIEWPORT);
  assert.equal(clip.reason, "hinted-element");
  assert.deepEqual(
    { x: clip.x, y: clip.y, width: clip.width, height: clip.height },
    { x: 842, y: 240, width: 236, height: 236 },
  );
});

test("pickAlipayQrClip keeps a plain square element when nothing is hinted", () => {
  const clip = pickAlipayQrClip([
    { tag: "canvas", x: 860, y: 300, width: 200, height: 200, hint: false, detail: "" },
    { tag: "div", x: 100, y: 100, width: 900, height: 60, hint: false, detail: "" },
  ], VIEWPORT);
  assert.equal(clip.reason, "square-element");
  assert.equal(clip.width, 240);
});

test("pickAlipayQrClip falls back to the viewport center and ignores unusable candidates", () => {
  const clip = pickAlipayQrClip([
    { tag: "img", x: 0, y: 0, width: 20, height: 20, hint: true, detail: "qr" },
    { tag: "img", x: 5000, y: 5000, width: 200, height: 200, hint: true, detail: "qr" },
  ], VIEWPORT);
  assert.equal(clip.reason, "viewport-center");
  const side = Math.round(Math.min(VIEWPORT.width, VIEWPORT.height) * 0.62);
  assert.equal(clip.width, side);
  assert.equal(clip.height, side);
  assert.equal(clip.x, Math.round(VIEWPORT.width / 2 - side / 2));
});

test("pickAlipayQrClip clamps the clip rect inside the viewport", () => {
  const clip = pickAlipayQrClip([
    { tag: "img", x: 1800, y: 800, width: 200, height: 200, hint: true, detail: "qr" },
  ], VIEWPORT);
  assert.ok(clip.x >= 0 && clip.y >= 0);
  assert.ok(clip.x + clip.width <= VIEWPORT.width);
  assert.ok(clip.y + clip.height <= VIEWPORT.height);
});

test("createAlipayLoginService reports idle without a session", async () => {
  const { service } = await createFixture();
  assert.deepEqual(await service.status({}), {
    sessionId: null,
    phase: "idle",
    message: "没有进行中的扫码登录",
  });
});

test("start writes the bridge request and launches ego with the bootstrap script", async () => {
  const { service, spawnCalls } = await createFixture();
  const started = await service.start({ profileId: "9000000000000001", force: true });

  assert.match(started.sessionId, /^login-\d+-[a-z0-9]+$/);
  assert.equal(started.phase, "opening");
  assert.equal(spawnCalls.length, 1);
  assert.equal(spawnCalls[0].command, "C:/fake/ego-browser.exe");
  assert.deepEqual(spawnCalls[0].args, ["nodejs"]);

  const sessionDir = service.sessionDir;
  assert.ok(sessionDir, "service should expose the session directory");
  await fs.access(sessionDir);
  const request = JSON.parse(await fs.readFile(path.join(sessionDir, "request.json"), "utf8"));
  assert.equal(request.force, true);
  assert.equal(request.sessionId, started.sessionId);
  const bootstrap = await fs.readFile(path.join(sessionDir, "bootstrap.mjs"), "utf8");
  assert.match(bootstrap, /alipay-login-bridge\.mjs/);
  assert.match(bootstrap, /runAlipayLogin/);
});

test("status mirrors bridge state and exposes the qr frame version", async () => {
  const { service } = await createFixture();
  const started = await service.start({ force: true });
  const sessionDir = service.sessionDir;

  await fs.writeFile(path.join(sessionDir, "state.json"), JSON.stringify({
    phase: "waiting-scan",
    message: "请用手机支付宝扫一扫下方二维码",
    clip: { x: 0, y: 0, width: 200, height: 200 },
  }), "utf8");
  const waiting = await service.status({ sessionId: started.sessionId });
  assert.equal(waiting.phase, "waiting-scan");
  assert.equal(waiting.message, "请用手机支付宝扫一扫下方二维码");
  assert.equal(waiting.hasQr, false);
  assert.deepEqual(waiting.clip, { x: 0, y: 0, width: 200, height: 200 });

  await fs.writeFile(path.join(sessionDir, "qr.png"), Buffer.from("fake-png"), "binary");
  const withQr = await service.status({ sessionId: started.sessionId });
  assert.equal(withQr.hasQr, true);
  assert.ok(Number.isInteger(withQr.qrVersion));
  const png = await service.readQr({ sessionId: started.sessionId });
  assert.equal(png.toString("utf8"), "fake-png");
});

test("status applies captured credentials exactly once", async () => {
  const { service, applied } = await createFixture();
  const started = await service.start({ profileId: "selected-profile", force: true });
  const sessionDir = service.sessionDir;

  await fs.writeFile(path.join(sessionDir, "captured.json"), JSON.stringify({
    pcToken: "pc-token",
    pcUserId: "9000000000000001",
    ctoken: "ctoken-value",
  }), "utf8");
  await fs.writeFile(path.join(sessionDir, "state.json"), JSON.stringify({
    phase: "captured",
    message: "已读取账号凭据",
  }), "utf8");

  const first = await service.status({ sessionId: started.sessionId });
  assert.equal(first.phase, "success");
  assert.equal(first.profile.id, "profile-9000000000000001");
  assert.equal(applied.length, 1);
  assert.equal(applied[0].captured.pcToken, "pc-token");
  assert.equal(applied[0].context.profileId, "selected-profile");

  const second = await service.status({ sessionId: started.sessionId });
  assert.equal(second.phase, "success");
  assert.equal(applied.length, 1);
});

test("cancel writes the cancel marker and stops the bridge process", async () => {
  const { service, children } = await createFixture();
  const started = await service.start({ force: true });
  const sessionDir = service.sessionDir;

  const canceled = await service.cancel({ sessionId: started.sessionId });
  assert.equal(canceled.phase, "canceled");
  const marker = await fs.readFile(path.join(sessionDir, "cancel"), "utf8");
  assert.match(marker, /\d+/);
  assert.equal(children[0].child.killCalls >= 1, true);
});

test("status reports credential fields that were preserved or still missing", async () => {
  const { service } = await createFixture({
    applyCredentials: async () => ({
      profile: { id: "9000000000000001", label: "主号" },
      credentialSummary: {
        capturedFields: ["CTOKEN", "PC_USER_ID", "PC_TOKEN"],
        preservedFields: ["BABI_TOKEN", "OPEN_ID"],
        derivedFields: [],
        missingFields: [],
      },
    }),
  });
  const started = await service.start({ profileId: "9000000000000001", force: true });
  const sessionDir = service.sessionDir;

  await fs.writeFile(path.join(sessionDir, "captured.json"), JSON.stringify({
    pcToken: "pc-token",
    pcUserId: "9000000000000001",
    ctoken: "ctoken-value",
  }), "utf8");
  await fs.writeFile(path.join(sessionDir, "state.json"), JSON.stringify({
    phase: "captured",
    message: "已读取账号凭据",
  }), "utf8");

  const status = await service.status({ sessionId: started.sessionId });
  assert.equal(status.phase, "success");
  assert.deepEqual(status.credentialSummary.preservedFields, ["BABI_TOKEN", "OPEN_ID"]);
  assert.deepEqual(status.credentialSummary.missingFields, []);
  assert.doesNotMatch(status.message, /缺少/);
});

test("status warns when the scan could not fill every credential field", async () => {
  const { service } = await createFixture({
    applyCredentials: async () => ({
      profile: { id: "9000000000000001", label: "主号" },
      credentialSummary: {
        capturedFields: ["CTOKEN", "PC_USER_ID", "PC_TOKEN"],
        preservedFields: [],
        derivedFields: [],
        missingFields: ["BABI_TOKEN", "OPEN_ID"],
      },
    }),
  });
  const started = await service.start({ profileId: "9000000000000001", force: true });
  const sessionDir = service.sessionDir;

  await fs.writeFile(path.join(sessionDir, "captured.json"), JSON.stringify({
    pcToken: "pc-token",
    pcUserId: "9000000000000001",
    ctoken: "ctoken-value",
  }), "utf8");
  await fs.writeFile(path.join(sessionDir, "state.json"), JSON.stringify({ phase: "captured" }), "utf8");

  const status = await service.status({ sessionId: started.sessionId });
  assert.equal(status.phase, "success");
  assert.match(status.message, /缺少 BABI_TOKEN \/ OPEN_ID/);
});

test("扫码写回只更新读到的字段，旧 BABI_TOKEN / OPEN_ID 原样保留（端到端）", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "alipay-apply-"));
  const runtimeDir = path.join(dir, "runtime");
  const profileStore = createProfileStore({
    accountsDir: path.join(runtimeDir, "accounts"),
    protect: (value) => `p:${value}`,
    unprotect: (value) => value.slice(2),
  });
  await profileStore.importProfile({
    id: "main",
    credentials: {
      CTOKEN: "ct-old",
      PC_USER_ID: "9000000000000001",
      PC_TOKEN: "pc-old",
      BABI_TOKEN: "babi-old",
      OPEN_ID: "open-old",
    },
  });
  const runner = createStubRunner();
  const server = createSystemServer({
    rootDir: dir,
    runtimeDir,
    profileStore,
    runner,
    coordinatedRunner: runner,
    localRequestToken: "test-token",
    alipayLoginSpawn: () => createFakeChild(),
  });
  await server.listen(0);
  t.after(async () => {
    await server.close().catch(() => {});
    await fs.rm(dir, { recursive: true, force: true });
  });

  const headers = {
    "content-type": "application/json",
    "x-xjskp-session-token": "test-token",
  };
  const base = `http://127.0.0.1:${server.port}`;
  const startRsp = await fetch(`${base}/api/alipay-login/start`, {
    method: "POST",
    headers,
    body: JSON.stringify({ profileId: "main", force: true }),
  });
  assert.equal(startRsp.status, 200);
  const started = await startRsp.json();

  const sessionDir = path.join(runtimeDir, "tmp", "alipay-login", started.sessionId);
  await fs.writeFile(path.join(sessionDir, "captured.json"), JSON.stringify({
    pcToken: "pc-new",
    pcUserId: "9000000000000001",
    ctoken: "ct-new",
  }), "utf8");
  await fs.writeFile(path.join(sessionDir, "state.json"), JSON.stringify({ phase: "captured" }), "utf8");

  const statusRsp = await fetch(`${base}/api/alipay-login/status?session=${started.sessionId}`, { headers });
  assert.equal(statusRsp.status, 200);
  const status = await statusRsp.json();
  assert.equal(status.phase, "success");
  assert.deepEqual(status.credentialSummary.capturedFields, ["CTOKEN", "PC_USER_ID", "PC_TOKEN"]);
  assert.deepEqual(status.credentialSummary.preservedFields, ["BABI_TOKEN", "OPEN_ID"]);
  assert.deepEqual(status.credentialSummary.missingFields, []);

  assert.deepEqual(
    await profileStore.loadProfileCredentialFields("main", ["CTOKEN", "PC_TOKEN", "BABI_TOKEN", "OPEN_ID"]),
    { CTOKEN: "ct-new", PC_TOKEN: "pc-new", BABI_TOKEN: "babi-old", OPEN_ID: "open-old" },
  );
});

test("换发失败时不会为陌生账号写入只有三项的半个档案", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "alipay-apply-new-"));
  const runtimeDir = path.join(dir, "runtime");
  const profileStore = createProfileStore({
    accountsDir: path.join(runtimeDir, "accounts"),
    protect: (value) => `p:${value}`,
    unprotect: (value) => value.slice(2),
  });
  await profileStore.importProfile({
    id: "main",
    credentials: {
      CTOKEN: "ct-old",
      PC_USER_ID: "9000000000000001",
      PC_TOKEN: "pc-old",
      BABI_TOKEN: "babi-old",
      OPEN_ID: "open-old",
    },
  });
  const runner = createStubRunner();
  const server = createSystemServer({
    rootDir: dir,
    runtimeDir,
    profileStore,
    runner,
    coordinatedRunner: runner,
    localRequestToken: "test-token",
    alipayLoginSpawn: () => createFakeChild(),
    deriveBabiCredentials: async () => {
      throw Object.assign(new Error("支付宝未返回 authCode"), { code: "PC_AUTH_FAILED" });
    },
  });
  await server.listen(0);
  t.after(async () => {
    await server.close().catch(() => {});
    await fs.rm(dir, { recursive: true, force: true });
  });

  const headers = {
    "content-type": "application/json",
    "x-xjskp-session-token": "test-token",
  };
  const base = `http://127.0.0.1:${server.port}`;
  const startRsp = await fetch(`${base}/api/alipay-login/start`, {
    method: "POST",
    headers,
    body: JSON.stringify({ force: true }),
  });
  assert.equal(startRsp.status, 200);
  const started = await startRsp.json();

  const sessionDir = path.join(runtimeDir, "tmp", "alipay-login", started.sessionId);
  await fs.writeFile(path.join(sessionDir, "captured.json"), JSON.stringify({
    pcToken: "pc-new",
    pcUserId: "2099999999999999",
    ctoken: "ct-new",
  }), "utf8");
  await fs.writeFile(path.join(sessionDir, "state.json"), JSON.stringify({ phase: "captured" }), "utf8");

  const statusRsp = await fetch(`${base}/api/alipay-login/status?session=${started.sessionId}`, { headers });
  const status = await statusRsp.json();
  assert.equal(status.phase, "failed");
  assert.match(status.message, /无法补齐 BABI_TOKEN \/ OPEN_ID/);

  const ids = (await profileStore.listProfiles()).map((item) => item.id);
  assert.deepEqual(ids, ["main"], "换发失败时不应新建半成品账号");

  // 失败原因必须落到 state.json，控制台刷新后仍能看到
  const persisted = JSON.parse(await fs.readFile(path.join(sessionDir, "state.json"), "utf8"));
  assert.equal(persisted.phase, "failed");
  assert.equal(persisted.applyError.code, "ALIPAY_LOGIN_MISSING_DERIVED_CREDENTIALS");
  assert.deepEqual(persisted.applyError.missingFields, ["BABI_TOKEN", "OPEN_ID"]);
});

test("换发成功时为陌生账号建满 5 个字段的档案", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "alipay-apply-derive-"));
  const runtimeDir = path.join(dir, "runtime");
  const profileStore = createProfileStore({
    accountsDir: path.join(runtimeDir, "accounts"),
    protect: (value) => `p:${value}`,
    unprotect: (value) => value.slice(2),
  });
  const runner = createStubRunner();
  const server = createSystemServer({
    rootDir: dir,
    runtimeDir,
    profileStore,
    runner,
    coordinatedRunner: runner,
    localRequestToken: "test-token",
    alipayLoginSpawn: () => createFakeChild(),
    deriveBabiCredentials: async () => ({ babiToken: "babi-derived", openId: "open-derived" }),
  });
  await server.listen(0);
  t.after(async () => {
    await server.close().catch(() => {});
    await fs.rm(dir, { recursive: true, force: true });
  });

  const headers = {
    "content-type": "application/json",
    "x-xjskp-session-token": "test-token",
  };
  const base = `http://127.0.0.1:${server.port}`;
  const startRsp = await fetch(`${base}/api/alipay-login/start`, {
    method: "POST",
    headers,
    body: JSON.stringify({ force: true }),
  });
  const started = await startRsp.json();

  const sessionDir = path.join(runtimeDir, "tmp", "alipay-login", started.sessionId);
  await fs.writeFile(path.join(sessionDir, "captured.json"), JSON.stringify({
    pcToken: "pc-new",
    pcUserId: "2098888888888888",
    ctoken: "ct-new",
  }), "utf8");
  await fs.writeFile(path.join(sessionDir, "state.json"), JSON.stringify({ phase: "captured" }), "utf8");

  const statusRsp = await fetch(`${base}/api/alipay-login/status?session=${started.sessionId}`, { headers });
  const status = await statusRsp.json();
  assert.equal(status.phase, "success");
  assert.deepEqual(status.credentialSummary.derivedFields, ["BABI_TOKEN", "OPEN_ID"]);

  const created = await profileStore.getProfile("2098888888888888");
  assert.equal(created.hasCredentials, true);
  assert.deepEqual(created.missingFields, []);
  assert.deepEqual(
    await profileStore.loadProfileCredentialFields("2098888888888888", ["CTOKEN", "PC_TOKEN", "BABI_TOKEN", "OPEN_ID"]),
    { CTOKEN: "ct-new", PC_TOKEN: "pc-new", BABI_TOKEN: "babi-derived", OPEN_ID: "open-derived" },
  );
});

test("凭据不全的账号在启动/验证前就被拦截，并返回缺失字段列表", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "alipay-gate-"));
  const runtimeDir = path.join(dir, "runtime");
  const profileStore = createProfileStore({
    accountsDir: path.join(runtimeDir, "accounts"),
    protect: (value) => `p:${value}`,
    unprotect: (value) => value.slice(2),
  });
  // 模拟扫码落下的残缺档案：只有 PC 三项
  await profileStore.importProfile({
    id: "broken",
    credentials: {
      CTOKEN: "ct-broken",
      PC_USER_ID: "2097777777777777",
      PC_TOKEN: "pc-broken",
    },
  });
  const runner = createStubRunner();
  const server = createSystemServer({
    rootDir: dir,
    runtimeDir,
    profileStore,
    runner,
    coordinatedRunner: runner,
    localRequestToken: "test-token",
  });
  await server.listen(0);
  t.after(async () => {
    await server.close().catch(() => {});
    await fs.rm(dir, { recursive: true, force: true });
  });

  const rsp = await fetch(`http://127.0.0.1:${server.port}/api/profiles/broken/start`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-xjskp-session-token": "test-token",
    },
    body: "{}",
  });
  assert.equal(rsp.status, 422);
  const body = await rsp.json();
  assert.equal(body.error, "PROFILE_CREDENTIALS_INCOMPLETE");
  assert.deepEqual(body.missingFields, ["BABI_TOKEN", "OPEN_ID"]);
  assert.match(body.message, /账号凭据不全：缺少 BABI_TOKEN \/ OPEN_ID/);
});

test("resolveEgoBrowserPath prefers the EGO_BROWSER_PATH override", () => {
  assert.equal(resolveEgoBrowserPath({}), "C:\\Program Files\\Citro Labs\\ego lite\\Application\\Current\\ego-browser.exe");
  assert.equal(resolveEgoBrowserPath({ EGO_BROWSER_PATH: "D:/ego/ego-browser.exe" }), "D:/ego/ego-browser.exe");
});

test("完整扫码写回清除同账号旧会话过期退出，且扫码不自动启动、手动启动覆盖 blocked", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "alipay-fresh-login-"));
  const runtimeDir = path.join(dir, "runtime");
  const profileStore = createProfileStore({
    accountsDir: path.join(runtimeDir, "accounts"),
    protect: (value) => `p:${value}`,
    unprotect: (value) => value.slice(2),
  });
  await profileStore.importProfile({
    id: "main",
    credentials: {
      CTOKEN: "ct-old",
      PC_USER_ID: "9000000000000001",
      PC_TOKEN: "pc-old",
      BABI_TOKEN: "babi-old",
      OPEN_ID: "open-old",
    },
  });
  await profileStore.markValidated("main", undefined, { serverIdx: 726 });
  await writeLastTaskExit(runtimeDir, {
    profileId: "main",
    mode: "loop",
    reason: "session-expired",
    category: "login-state",
    exitCode: 42,
  });
  await writeLastTaskExit(runtimeDir, {
    profileId: "other",
    mode: "loop",
    reason: "session-expired",
    category: "login-state",
    exitCode: 42,
  });

  const workers = [];
  const worker = new EventEmitter();
  worker.threadId = 91;
  worker.pid = 9002;
  worker.terminate = async () => {
    setImmediate(() => worker.emit("exit", 0));
    return 0;
  };
  const server = createSystemServer({
    rootDir: dir,
    runtimeDir,
    profileStore,
    localRequestToken: "test-token",
    startupConfirmMs: 0,
    alipayLoginSpawn: () => createFakeChild(),
    runnerOptions: {
      processProvider: async () => [],
      watchdogIntervalMs: 0,
      workerFactory: () => {
        workers.push(worker);
        return worker;
      },
    },
  });
  await server.listen(0);
  t.after(async () => {
    await server.close().catch(() => {});
    await fs.rm(dir, { recursive: true, force: true });
  });

  const headers = {
    "content-type": "application/json",
    "x-xjskp-session-token": "test-token",
  };
  const base = `http://127.0.0.1:${server.port}`;
  const blockedStart = await fetch(`${base}/api/profiles/main/start`, {
    method: "POST",
    headers,
    body: "{}",
  });
  assert.equal(blockedStart.status, 422);
  assert.equal((await blockedStart.json()).reason, "session-expired");
  assert.equal(workers.length, 0);

  const desiredStore = createDesiredRunStore({ runtimeDir });
  const settingsState = await profileStore.readSettingsStateForProtocol("main");
  await desiredStore.write("main", {
    desiredState: "stopped",
    restartAttempt: 0,
    recoveryStatus: "blocked",
    nextRetryAt: null,
    lastReason: "session-expired",
    settingsEpoch: settingsState.snapshot.settingsEpoch,
  });

  const startRsp = await fetch(`${base}/api/alipay-login/start`, {
    method: "POST",
    headers,
    body: JSON.stringify({ profileId: "main", force: true }),
  });
  assert.equal(startRsp.status, 200);
  const started = await startRsp.json();
  const sessionDir = path.join(runtimeDir, "tmp", "alipay-login", started.sessionId);
  await fs.writeFile(path.join(sessionDir, "captured.json"), JSON.stringify({
    pcToken: "pc-new",
    pcUserId: "9000000000000001",
    ctoken: "ct-new",
  }), "utf8");
  await fs.writeFile(path.join(sessionDir, "state.json"), JSON.stringify({ phase: "captured" }), "utf8");
  const statusRsp = await fetch(`${base}/api/alipay-login/status?session=${started.sessionId}`, { headers });
  const status = await statusRsp.json();
  assert.equal(statusRsp.status, 200);
  assert.equal(status.phase, "success");
  assert.deepEqual(status.credentialSummary.missingFields, []);

  assert.equal(workers.length, 0);
  const blockedDesired = await desiredStore.read("main");
  assert.equal(blockedDesired.desiredState, "stopped");
  assert.equal(blockedDesired.recoveryStatus, "blocked");

  const runtimeRsp = await fetch(`${base}/api/runtime`, { headers });
  assert.equal(runtimeRsp.status, 200);
  const runtime = await runtimeRsp.json();
  assert.equal(runtime.lastTaskExits?.main, undefined);
  assert.equal(runtime.lastTaskExits?.other?.reason, "session-expired");
  assert.notEqual(runtime.lastExit?.profileId, "main");
  assert.equal((await readLastTaskExits(runtimeDir)).main, undefined);
  assert.equal((await readLastTaskExits(runtimeDir)).other?.reason, "session-expired");

  const startedLoop = await fetch(`${base}/api/profiles/main/start`, {
    method: "POST",
    headers,
    body: "{}",
  });
  assert.equal(startedLoop.status, 200);
  assert.equal(workers.length, 1);
  const runningDesired = await desiredStore.read("main");
  assert.equal(runningDesired.desiredState, "running");
  assert.equal(runningDesired.recoveryStatus, "running");
  assert.equal(runningDesired.lastReason, null);
});

test("扫码写回后仍缺凭据字段时不会清除会话过期退出，也不会放行手动启动", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "alipay-incomplete-relogin-"));
  const runtimeDir = path.join(dir, "runtime");
  const profileStore = createProfileStore({
    accountsDir: path.join(runtimeDir, "accounts"),
    protect: (value) => `p:${value}`,
    unprotect: (value) => value.slice(2),
  });
  await profileStore.importProfile({
    id: "main",
    credentials: {
      CTOKEN: "ct-old",
      PC_USER_ID: "9000000000000001",
      PC_TOKEN: "pc-old",
    },
  });
  await writeLastTaskExit(runtimeDir, {
    profileId: "main",
    mode: "loop",
    reason: "session-expired",
    category: "login-state",
    exitCode: 42,
  });
  const server = createSystemServer({
    rootDir: dir,
    runtimeDir,
    profileStore,
    localRequestToken: "test-token",
    startupConfirmMs: 0,
    alipayLoginSpawn: () => createFakeChild(),
    deriveBabiCredentials: async () => {
      throw Object.assign(new Error("支付宝未返回 authCode"), { code: "PC_AUTH_FAILED" });
    },
    runnerOptions: {
      processProvider: async () => [],
      watchdogIntervalMs: 0,
      workerFactory: () => {
        throw new Error("不应启动 worker");
      },
    },
  });
  await server.listen(0);
  t.after(async () => {
    await server.close().catch(() => {});
    await fs.rm(dir, { recursive: true, force: true });
  });

  const headers = {
    "content-type": "application/json",
    "x-xjskp-session-token": "test-token",
  };
  const base = `http://127.0.0.1:${server.port}`;
  const startRsp = await fetch(`${base}/api/alipay-login/start`, {
    method: "POST",
    headers,
    body: JSON.stringify({ profileId: "main", force: true }),
  });
  assert.equal(startRsp.status, 200);
  const started = await startRsp.json();
  const sessionDir = path.join(runtimeDir, "tmp", "alipay-login", started.sessionId);
  await fs.writeFile(path.join(sessionDir, "captured.json"), JSON.stringify({
    pcToken: "pc-new",
    pcUserId: "9000000000000001",
    ctoken: "ct-new",
  }), "utf8");
  await fs.writeFile(path.join(sessionDir, "state.json"), JSON.stringify({ phase: "captured" }), "utf8");

  const statusRsp = await fetch(`${base}/api/alipay-login/status?session=${started.sessionId}`, { headers });
  const status = await statusRsp.json();
  assert.equal(statusRsp.status, 200);
  assert.equal(status.phase, "success");
  assert.deepEqual(status.credentialSummary.missingFields, ["BABI_TOKEN", "OPEN_ID"]);

  const runtimeRsp = await fetch(`${base}/api/runtime`, { headers });
  const runtime = await runtimeRsp.json();
  assert.equal(runtime.lastTaskExits?.main?.reason, "session-expired");
  assert.equal((await readLastTaskExits(runtimeDir)).main?.reason, "session-expired");

  const blockedStart = await fetch(`${base}/api/profiles/main/start`, {
    method: "POST",
    headers,
    body: "{}",
  });
  assert.equal(blockedStart.status, 422);
  assert.equal((await blockedStart.json()).reason, "session-expired");
});
