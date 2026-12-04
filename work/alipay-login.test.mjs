import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough, Writable } from "node:stream";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { pickAlipayQrClip } from "./alipay-login-clip.mjs";
import { createAlipayLoginService, resolveEgoBrowserPath } from "./system/alipay-login-service.mjs";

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

async function createFixture() {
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
    spawn: (command, args, options) => {
      const child = createFakeChild();
      children.push({ child, command, args, options });
      spawnCalls.push({ command, args, options });
      return child;
    },
    applyCredentials: async (captured, context) => {
      applied.push({ captured, context });
      return { profile: { id: `profile-${captured.pcUserId}`, label: "主号" } };
    },
  });
  return { rootDir, runtimeDir, service, children, spawnCalls, applied };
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

test("resolveEgoBrowserPath prefers the EGO_BROWSER_PATH override", () => {
  assert.equal(resolveEgoBrowserPath({}), "C:\\Program Files\\Citro Labs\\ego lite\\Application\\Current\\ego-browser.exe");
  assert.equal(resolveEgoBrowserPath({ EGO_BROWSER_PATH: "D:/ego/ego-browser.exe" }), "D:/ego/ego-browser.exe");
});

