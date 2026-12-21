import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { mkdtemp, readFile, rm, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";

import { createProfileStore } from "./system/profile-store.mjs";
import { createSystemServer } from "./system/server.mjs";
import { maskPersonalString, maskUid, maskPath } from "./system/privacy-redaction.mjs";

const FAKE_ID = "9000000000000123";
const FAKE_PC = "9000000000000456";
const FAKE_LABEL = "FakeNicknameAlpha";
const FAKE_LOG = "LogSecretMarkerAlpha";
const FAKE_IMAGE = "ImagePathSecretBeta";

test("privacy mask helpers hide fake account, uid and local path", () => {
  const uid = maskUid(FAKE_ID);
  assert.ok(uid.endsWith("0123"));
  assert.ok(!uid.includes(FAKE_ID));
  const name = maskPersonalString(FAKE_LABEL);
  assert.ok(!name.includes(FAKE_LABEL));
  const winPath = "C:\\Users\\fakeuser\\AppData\\xjskp\\status.json";
  const maskedWin = maskPath(winPath);
  assert.ok(!maskedWin.includes("fakeuser"));
  assert.ok(!maskedWin.includes("C:"));
  assert.ok(maskedWin.includes("status.json"));
  const posixPath = "/home/fakeuser/.config/xjskp/secret.json";
  const maskedPosix = maskPath(posixPath);
  assert.ok(!maskedPosix.includes("fakeuser"));
  assert.ok(maskedPosix.includes("secret.json"));
});

async function createPrivacyFixture() {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-privacy-"));
  const runtimeDir = path.join(dir, "runtime");
  const fakeHome = path.join(dir, "fakeuser-home");
  const profileStore = createProfileStore({
    accountsDir: path.join(runtimeDir, "accounts"),
    protect: (value) => "p:" + value,
    unprotect: (value) => value.slice(2),
  });
  await profileStore.importProfile({
    id: FAKE_ID,
    label: FAKE_LABEL,
    credentials: {
      CTOKEN: "ct-fake",
      PC_USER_ID: FAKE_PC,
      PC_TOKEN: "pc-fake",
      BABI_TOKEN: "babi-fake",
      OPEN_ID: "open-fake",
    },
  });
  const statusDir = path.join(runtimeDir, "status", FAKE_ID);
  const logDir = path.join(runtimeDir, "logs", FAKE_ID);
  await mkdir(statusDir, { recursive: true });
  await mkdir(logDir, { recursive: true });
  const imagePath = path.join(fakeHome, "qr.png");
  await writeFile(path.join(statusDir, "garden-status.json"), JSON.stringify({
    updatedAt: "2026-12-21T12:00:00.000Z",
    accountId: FAKE_ID,
    pcUserId: FAKE_PC,
    historyAccountId: "8000000000000777",
    laborUid: "7000000000000888",
    laborDisplayText: "FakeWorkerName(7000000000000888)",
    configSourcePath: path.join(fakeHome, "config.json"),
    imagePath,
    RawStatusSecret: "RawStatusSecretGamma",
    summary: { automationStopped: null, cycleErrorCount: 0, moduleHealth: { status: "healthy", unhealthyCount: 0, modules: {} }, accountLevel: { level: 1 } },
    automationQueue: { rows: [] },
    landRows: [],
  }));
  await writeFile(path.join(statusDir, "order-status.json"), JSON.stringify({ ok: true, marker: "OrderRawSecretDelta" }));
  const logName = "auto-plant-20261221-120000.log";
  await writeFile(path.join(logDir, logName), [
    JSON.stringify({ step: "makeFlowerArt", cycle: 1, accountId: FAKE_ID, pcUserId: FAKE_PC, nickname: FAKE_LABEL, note: FAKE_LOG, path: imagePath }),
    JSON.stringify({ step: "cycleStart", cycle: 2, rawMarker: FAKE_LOG }),
  ].join("\n"));
  const runner = {
    async beginAutomationAlreadyCoordinated() {
      const ticket = { waitForExit: async () => ({ exitCode: 0 }), confirmStartup: async () => ({ exitCode: 0 }) };
      return ticket;
    },
    async runtime() {
      return {
        activeTasks: [{ profileId: FAKE_ID, pid: 4321, logPath: imagePath }],
        activeByProfile: { [FAKE_ID]: { profileId: FAKE_ID, pid: 4321, logPath: imagePath } },
        runningCount: 1,
        legacyProcesses: [],
      };
    },
    async stop() { return { stopped: true }; },
    async stopLegacy() { return { stopped: false }; },
    async restoreDesiredLoops() {},
  };
  let failRead = false;
  const alipayLoginService = {
    async status() {
      return {
        sessionId: "fake-session",
        phase: "waiting-scan",
        message: "waiting for " + FAKE_LABEL,
        profileId: FAKE_ID,
        profile: { id: FAKE_ID, label: FAKE_LABEL, pcUserId: FAKE_PC, hasCredentials: true, missingFields: [], settings: {} },
        pageUrl: "https://login.example/?ticket=" + FAKE_PC,
        logTail: "raw log " + FAKE_LOG,
        clip: { x: 1 },
      };
    },
    async readQr({ sessionId } = {}) {
      if (sessionId === "fail-raw") {
        const error = new Error("failed reading " + imagePath + " for " + FAKE_ID + " / " + FAKE_LABEL);
        error.statusCode = 500;
        error.code = "FAKE_READ_FAILED";
        throw error;
      }
      return Buffer.from("fake-png-bytes");
    },
  };
  const server = createSystemServer({
    rootDir: dir,
    runtimeDir,
    profileStore,
    runner,
    coordinatedRunner: runner,
    alipayLoginService,
    gameVersionScheduler: { start() {}, stop() {}, getStatus: () => null },
    localRequestToken: "privacy-test-token",
  });
  await server.listen(0);
  const base = "http://127.0.0.1:" + server.port;
  return {
    base, runtimeDir, fakeHome, imagePath, logName, server,
    async close() {
      await server.close().catch(() => {});
      await rm(dir, { recursive: true, force: true });
    },
  };
}

function assertNoFakeLeak(text, fakeHome, label) {
  for (const forbidden of [FAKE_ID, FAKE_PC, FAKE_LABEL, FAKE_LOG, FAKE_IMAGE, "7000000000000888", "8000000000000777", fakeHome, "FakeWorkerName", "RawStatusSecretGamma", "OrderRawSecretDelta"]) {
    assert.ok(!text.includes(forbidden), label + " leaked forbidden value: " + forbidden);
  }
  assert.ok(!/[A-Za-z]:\\\\/.test(text), label + " leaked windows drive path");
}

test("console defaults to loopback and gates session, GET APIs and artifacts behind token", async () => {
  const fx = await createPrivacyFixture();
  try {
    assert.equal(fx.server.host, "127.0.0.1");
    const noToken = await fetch(fx.base + "/api/health");
    assert.equal(noToken.status, 403);
    assert.match(noToken.headers.get("cache-control") || "", /no-store/);
    for (const p of ["/api/profiles", "/api/runtime", "/api/alipay-login/status", "/api/profiles/" + FAKE_ID + "/status?full=1", "/api/profiles/" + FAKE_ID + "/logs", "/api/profiles/" + FAKE_ID + "/action-log"]) {
      const rsp = await fetch(fx.base + p);
      assert.equal(rsp.status, 403, "no-token GET should be rejected: " + p);
    }
    const crossOriginSession = await fetch(fx.base + "/api/session", { headers: { origin: "https://evil.example" } });
    assert.equal(crossOriginSession.status, 403);
    const forwardedSession = await fetch(fx.base + "/api/session", { headers: { "x-forwarded-host": "evil.example" } });
    assert.equal(forwardedSession.status, 403);
    const session = await fetch(fx.base + "/api/session");
    assert.equal(session.status, 200);
    assert.match(session.headers.get("cache-control") || "", /no-store/);
    const setCookie = session.headers.get("set-cookie") || "";
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=Strict/i);
    const body = await session.json();
    assert.ok(typeof body.token === "string" && body.token.length >= 16);
    const token = body.token;
    const cookie = setCookie.split(";")[0];
    const artifactPath = "/artifacts/" + FAKE_ID + "/garden-status.html";
    const noAuthArtifact = await fetch(fx.base + artifactPath);
    assert.equal(noAuthArtifact.status, 403);
    await writeFile(path.join(fx.runtimeDir, "status", FAKE_ID, "garden-status.html"), "<html>ok</html>");
    const headerArtifact = await fetch(fx.base + artifactPath, { headers: { "x-xjskp-session-token": token } });
    assert.equal(headerArtifact.status, 200);
    const cookieArtifact = await fetch(fx.base + artifactPath, { headers: { cookie } });
    assert.equal(cookieArtifact.status, 200);
    const qrNoAuth = await fetch(fx.base + "/api/alipay-login/qr?session=fake-session");
    assert.equal(qrNoAuth.status, 403);
    const qrHeader = await fetch(fx.base + "/api/alipay-login/qr?session=fake-session", { headers: { "x-xjskp-session-token": token } });
    assert.equal(qrHeader.status, 200);
    const qrCookie = await fetch(fx.base + "/api/alipay-login/qr?session=fake-session", { headers: { cookie } });
    assert.equal(qrCookie.status, 200);
  } finally {
    await fx.close();
  }
});

test("artifact contents are redacted before sending while on-disk files stay untouched", async () => {
  const fx = await createPrivacyFixture();
  try {
    const statusDir = path.join(fx.runtimeDir, "status", FAKE_ID);
    const logDir = path.join(fx.runtimeDir, "logs", FAKE_ID);
    const fakePath = path.join(fx.fakeHome, "config.json");
    const htmlRaw = '<!doctype html><html><body><h1>状态</h1><p>账号 ' + FAKE_ID + ' 昵称 ' + FAKE_LABEL + ' 玩家 FakeWorkerName(7000000000000888)</p><p>路径 ' + fakePath + '</p><script>const profileId=' + JSON.stringify(FAKE_ID) + ';</script></body></html>';
    const mdRaw = '# 状态\n\n账号 ' + FAKE_ID + ' 昵称 ' + FAKE_LABEL + '\n雇佣玩家 FakeWorkerName(7000000000000888)\n路径 ' + fakePath + '\n';
    await writeFile(path.join(statusDir, "garden-status.html"), htmlRaw);
    await writeFile(path.join(statusDir, "garden-status.md"), mdRaw);
    const originalJson = await readFile(path.join(statusDir, "garden-status.json"), "utf8");
    const originalLog = await readFile(path.join(logDir, fx.logName), "utf8");
    const token = (await (await fetch(fx.base + "/api/session")).json()).token;
    const auth = { "x-xjskp-session-token": token };
    const get = async (p) => {
      const rsp = await fetch(fx.base + p, { headers: auth });
      return { status: rsp.status, type: rsp.headers.get("content-type") || "", text: await rsp.text() };
    };
    const html = await get("/artifacts/" + FAKE_ID + "/garden-status.html");
    assert.equal(html.status, 200);
    assert.match(html.type, /text\/html/);
    assertNoFakeLeak(html.text, fx.fakeHome, "artifact html");
    assert.ok(html.text.includes("<h1>状态</h1>"), "artifact html should keep its readable layout");
    assert.ok(html.text.includes("&lt;本机目录&gt;") || html.text.includes("本机目录"), "artifact html should show a logical path placeholder");
    const profiles = await (await fetch(fx.base + "/api/profiles", { headers: auth })).json();
    const handle = profiles.profiles[0].id;
    assert.ok(html.text.includes(JSON.stringify(handle)), "artifact html should poll with the opaque profile handle");
    const md = await get("/artifacts/" + FAKE_ID + "/garden-status.md");
    assert.equal(md.status, 200);
    assert.match(md.type, /text\/markdown/);
    assertNoFakeLeak(md.text, fx.fakeHome, "artifact md");
    assert.ok(md.text.includes("# 状态"), "artifact md should keep its heading");
    const json = await get("/artifacts/" + FAKE_ID + "/garden-status.json");
    assert.equal(json.status, 200);
    assert.match(json.type, /application\/json/);
    const parsed = JSON.parse(json.text);
    assertNoFakeLeak(json.text, fx.fakeHome, "artifact json");
    assert.equal(parsed.summary.accountLevel.level, 1);
    assert.equal(parsed.updatedAt, "2026-12-21T12:00:00.000Z");
    assert.ok(Array.isArray(parsed.automationQueue.rows));
    assert.ok(parsed.historyAccountId !== "8000000000000777" && String(parsed.historyAccountId).includes("0777"));
    assert.equal(parsed.laborUid !== "7000000000000888", true);
    assert.ok(String(parsed.laborDisplayText).includes("0888"));
    assert.ok(!json.text.includes("RawStatusSecretGamma"));
    const log = await get("/artifacts/" + FAKE_ID + "/logs/" + fx.logName);
    assert.equal(log.status, 200);
    assert.match(log.type, /text\/plain/);
    for (const forbidden of [FAKE_ID, FAKE_PC, FAKE_LABEL, "7000000000000888", fx.fakeHome, "FakeWorkerName"]) {
      assert.ok(!log.text.includes(forbidden), "artifact log leaked: " + forbidden);
    }
    assert.ok(!/[A-Za-z]:\\\\/.test(log.text), "artifact log leaked windows drive path");
    assert.ok(log.text.includes("makeFlowerArt") && log.text.includes("cycleStart"), "artifact log should keep action names");
    assert.equal(await readFile(path.join(statusDir, "garden-status.html"), "utf8"), htmlRaw, "disk html must not be rewritten by serving");
    assert.equal(await readFile(path.join(statusDir, "garden-status.md"), "utf8"), mdRaw, "disk md must not be rewritten by serving");
    assert.equal(await readFile(path.join(statusDir, "garden-status.json"), "utf8"), originalJson, "disk json must not be rewritten by serving");
    assert.equal(await readFile(path.join(logDir, fx.logName), "utf8"), originalLog, "disk log must not be rewritten by serving");
  } finally {
    await fx.close();
  }
});

test("API responses redact fake account, label, uid, paths and raw logs before sending", async () => {
  const fx = await createPrivacyFixture();
  try {
    const token = (await (await fetch(fx.base + "/api/session")).json()).token;
    const auth = { "x-xjskp-session-token": token };
    const getJson = async (p) => {
      const rsp = await fetch(fx.base + p, { headers: auth });
      const text = await rsp.text();
      return { status: rsp.status, text };
    };
    const profilesRsp = await getJson("/api/profiles");
    assert.equal(profilesRsp.status, 200);
    assertNoFakeLeak(profilesRsp.text, fx.fakeHome, "/api/profiles");
    const profiles = JSON.parse(profilesRsp.text);
    assert.equal(profiles.profiles.length, 1);
    const handle = profiles.profiles[0].id;
    assert.notEqual(handle, FAKE_ID);
    assert.match(handle, /^p-[a-f0-9]+$/);
    assert.equal(profiles.profiles[0].label.includes(FAKE_ID.slice(-4)), true);
    const settingsRsp = await getJson("/api/profiles/" + encodeURIComponent(handle) + "/settings");
    assert.equal(settingsRsp.status, 200);
    assertNoFakeLeak(settingsRsp.text, fx.fakeHome, "/settings");
    assert.equal(JSON.parse(settingsRsp.text).profile.id, handle);
    for (const suffix of ["/status", "/status?full=1", "/logs", "/logs?name=" + fx.logName, "/action-log?includeChecks=1"]) {
      const rsp = await getJson("/api/profiles/" + encodeURIComponent(handle) + suffix);
      assert.equal(rsp.status, 200, suffix + " should work with opaque handle");
      assertNoFakeLeak(rsp.text, fx.fakeHome, suffix);
      assert.ok(!rsp.text.includes(JSON.stringify(fx.fakeHome).slice(1, -1)), suffix + " leaked fake home path");
    }
    const full = JSON.parse((await getJson("/api/profiles/" + encodeURIComponent(handle) + "/status?full=1")).text);
    assert.equal(full.gardenStatus && full.gardenStatus.data, undefined);
    assert.equal(full.orderStatus && full.orderStatus.data, undefined);
    const logsDetail = JSON.parse((await getJson("/api/profiles/" + encodeURIComponent(handle) + "/logs?name=" + fx.logName)).text);
    assert.equal(logsDetail.log.content === undefined || logsDetail.log.content === null || !String(logsDetail.log.content).includes(FAKE_LOG), true);
    const actionLog = JSON.parse((await getJson("/api/profiles/" + encodeURIComponent(handle) + "/action-log?includeChecks=1")).text);
    assert.ok(Array.isArray(actionLog.entries));
    for (const entry of actionLog.entries) {
      assert.equal(entry.raw, undefined);
      assert.ok(!JSON.stringify(entry).includes(FAKE_LOG));
    }
    for (const p of ["/api/health", "/api/runtime", "/api/alipay-login/status"]) {
      const rsp = await getJson(p);
      assert.equal(rsp.status, 200, p);
      assertNoFakeLeak(rsp.text, fx.fakeHome, p);
      assert.ok(!rsp.text.includes(fx.fakeHome), p + " leaked runtime dir");
      assert.ok(!rsp.text.includes("pageUrl") && !rsp.text.includes("logTail"), p + " returned raw login fields");
    }
    const runtime = JSON.parse((await getJson("/api/runtime")).text);
    assert.ok(runtime.activeByProfile && Object.hasOwn(runtime.activeByProfile, handle));
    assert.ok(!Object.hasOwn(runtime.activeByProfile, FAKE_ID));
    const failed = await getJson("/api/alipay-login/qr?session=fail-raw");
    assert.equal(failed.status, 500);
    assertNoFakeLeak(failed.text, fx.fakeHome, "error response");
  } finally {
    await fx.close();
  }
});
