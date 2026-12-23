import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PassThrough, Writable } from "node:stream";

import { createRotatingLogWriter } from "./system/status-store.mjs";
import { createAlipayLoginService } from "./system/alipay-login-service.mjs";
import { installDirectLogTee } from "./automation-session-ws.mjs";
import { redactLogText } from "./system/privacy-redaction.mjs";

const FAKE_ACCOUNT_ID = "9000000000000123";
const FAKE_OTHER_UID = "8000000000000456";
const FAKE_PC_USER = "7000000000000789";
const FAKE_NICKNAME = "FakeNicknameAlpha";
const FAKE_PLAYER = "FakePlayerBeta";
const FAKE_TOKEN = "fake-token-Alpha.123456";
const FAKE_REFRESH = "fake-refresh-Beta.654321";
const FAKE_COOKIE = "fakeCookieGamma";
const FAKE_BEARER = "fakeBearerDelta.987654";
const FAKE_WIN_PATH = "C:\\Users\\fakeuser\\AppData\\Roaming\\xjskp\\garden-status.json";
const FAKE_POSIX_PATH = "/home/fakeuser/.config/xjskp/secret.json";
const FAKE_PHONE = "13800000000";
const FORBIDDEN = [
  ["accountId", FAKE_ACCOUNT_ID],
  ["uid", FAKE_OTHER_UID],
  ["pcUserName", FAKE_PC_USER],
  ["nickname", FAKE_NICKNAME],
  ["playerName", FAKE_PLAYER],
  ["token", FAKE_TOKEN],
  ["refreshToken", FAKE_REFRESH],
  ["cookie", FAKE_COOKIE],
  ["bearer", FAKE_BEARER],
  ["windowsPath", FAKE_WIN_PATH],
  ["windowsUser", "fakeuser"],
  ["posixPath", FAKE_POSIX_PATH],
  ["phone", FAKE_PHONE],
];

function assertRedacted(text) {
  for (const [name, value] of FORBIDDEN) {
    assert.ok(!text.includes(value), `${name} 仍以原值出现在日志中`);
  }
}

const NORMAL_STEP = JSON.stringify({
  step: "cycleStart",
  iface: "gs.usr.heartTick",
  count: 3,
  gwTokenLen: 128,
  landId: 21,
  flowerId: 7,
  tokenCount: 4,
});

const SENSITIVE_LINE = JSON.stringify({
  step: "gwLogin",
  accId: FAKE_ACCOUNT_ID,
  uid: FAKE_OTHER_UID,
  pcUserId: FAKE_PC_USER,
  nickname: FAKE_NICKNAME,
  playerName: FAKE_PLAYER,
  token: FAKE_TOKEN,
  refreshToken: FAKE_REFRESH,
  cookie: FAKE_COOKIE,
  path: FAKE_WIN_PATH,
  gwTokenLen: 256,
});

function splitBytes(text, cuts) {
  const bytes = Buffer.from(text, "utf8");
  const parts = [];
  let start = 0;
  for (const cut of cuts) {
    if (cut <= start || cut >= bytes.length) continue;
    parts.push(bytes.subarray(start, cut));
    start = cut;
  }
  parts.push(bytes.subarray(start));
  return parts;
}

test("redactLogText hides fake account, nickname, path, token and cookie but keeps troubleshooting fields", () => {
  const plainLine = "[cycle] 开始执行 routine=auto-loop rounds=3";
  const errorLine = JSON.stringify({
    step: "error",
    message: `No GW token: ${JSON.stringify({
      acc: { id: FAKE_ACCOUNT_ID, nickname: FAKE_NICKNAME },
      $other: { token: FAKE_TOKEN, refresh_token: FAKE_REFRESH },
    })}`,
  });
  const inspected = `{ token: '${FAKE_TOKEN}', nickname: '${FAKE_NICKNAME}', profileId: ${FAKE_ACCOUNT_ID}, gwTokenLen: 64 }`;
  const input = [
    NORMAL_STEP,
    SENSITIVE_LINE,
    plainLine,
    `Authorization: Bearer ${FAKE_BEARER}`,
    `Cookie: session=${FAKE_COOKIE}; theme=dark`,
    `GET https://game.example/api?access_token=${FAKE_TOKEN}&refresh_token=${FAKE_REFRESH}&uid=${FAKE_OTHER_UID}&mode=normal`,
    `saved at ${FAKE_WIN_PATH}`,
    `saved at ${FAKE_POSIX_PATH}`,
    `contact phone: ${FAKE_PHONE}`,
    `profileId=${FAKE_ACCOUNT_ID} remark=ok`,
    errorLine,
    inspected,
  ].join("\n") + "\n";

  const out = redactLogText(input);
  const outLines = out.split("\n");
  assert.equal(outLines.length, input.split("\n").length, "行数应保持不变");
  assert.equal(outLines[0], NORMAL_STEP, "普通排障字段应原样保留");
  assert.equal(outLines[2], plainLine, "普通文本日志应原样保留");
  assertRedacted(out);

  const parsedStep = JSON.parse(outLines[1]);
  assert.equal(parsedStep.step, "gwLogin");
  assert.equal(parsedStep.gwTokenLen, 256, "长度计数应保留供排障");

  const parsedError = JSON.parse(outLines[10]);
  assert.equal(parsedError.step, "error");
  assert.match(parsedError.message, /^No GW token: /);
  assert.ok(parsedError.message.includes("acc"), "错误上下文结构应保留");

  assert.ok(outLines[3].includes("Authorization:"), "应保留请求头名称");
  assert.ok(outLines[4].includes("Cookie:"), "应保留 Cookie 名称");
  assert.ok(outLines[5].includes("https://game.example/api"), "应保留 URL 路径");
  assert.ok(outLines[5].includes("mode=normal"), "非敏感查询参数应保留");
  assert.ok(outLines[6].includes("garden-status.json"), "路径末段可保留用于排障");
  assert.ok(outLines[6].includes("本机目录"), "路径应替换为本机目录占位");
  assert.ok(outLines[8].includes("phone"), "应保留手机号字段名");
  assert.ok(outLines[9].includes("profileId="), "应保留字段名");
  assert.ok(outLines[9].includes("remark=ok"), "应保留同行的普通排障信息");
  assert.ok(outLines[11].includes("gwTokenLen: 64"), "对象展开格式的普通计数应保留");
});

test("createRotatingLogWriter redacts chunks split mid-line and flushes unterminated tail on settle", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "xjskp-log-write-"));
  try {
    const logPath = path.join(dir, "auto-plant-20261223-010000.log");
    const writer = createRotatingLogWriter(logPath);
    const normalFirst = `${NORMAL_STEP}\n`;
    const sensitiveWithChinese = `${SENSITIVE_LINE}\n普通日志：中文内容保持可读\n`;
    await writer.write(normalFirst);
    const pieces = splitBytes(sensitiveWithChinese, [11, 37, 59, 83, 127, 151]);
    assert.ok(pieces.length > 2, "测试夹具必须把日志切成多个分片");
    for (const piece of pieces) {
      await writer.write(piece);
    }
    const tail = `最后一行 token=${FAKE_TOKEN} 结束`;
    await writer.write(tail);
    await writer.settle();

    const written = await fs.readFile(logPath, "utf8");
    const lines = written.split("\n");
    assert.equal(lines[0], NORMAL_STEP, "首行普通日志逐字保留");
    assert.ok(written.includes("普通日志：中文内容保持可读"), "中文分片解码应完整保留");
    assert.ok(written.includes("最后一行"), "settle 应落盘未以换行结尾的尾行");
    assert.equal(lines.length, 4, "三行正文 + 未带换行的尾行");
    assertRedacted(written);
    const parsed = JSON.parse(lines[1]);
    assert.equal(parsed.step, "gwLogin");
    assert.equal(parsed.gwTokenLen, 256);
    assert.ok(lines[2].startsWith("普通日志：中文内容保持可读"));
    assert.ok(lines[3].endsWith("结束"), "尾行内容保留");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("installDirectLogTee redacts console writes before appending the auto-plant log", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "xjskp-log-tee-"));
  const logPath = path.join(dir, "auto-plant-20261223-010002.log");
  const savedConsole = { log: console.log, warn: console.warn, error: console.error };
  const savedLogPath = process.env.AUTO_PLANT_LOG_PATH;
  const savedManaged = process.env.XJSKP_MANAGED_LOGGING;
  try {
    process.env.AUTO_PLANT_LOG_PATH = logPath;
    delete process.env.XJSKP_MANAGED_LOGGING;
    console.log = () => {};
    console.warn = () => {};
    console.error = () => {};
    installDirectLogTee();

    console.log(NORMAL_STEP);
    console.warn(`Authorization: Bearer ${FAKE_BEARER}`);
    console.error(SENSITIVE_LINE);
    console.log("object", { profileId: FAKE_ACCOUNT_ID, token: FAKE_TOKEN, step: "objectLog" });
    console.log(`saved at ${FAKE_WIN_PATH}`);

    const written = await fs.readFile(logPath, "utf8");
    const lines = written.split("\n");
    assert.equal(lines.length, 6, "5 条日志 + 末尾换行");
    assert.equal(lines[0], NORMAL_STEP, "普通排障行逐字保留");
    assert.ok(lines[1].startsWith("Authorization:"));
    assert.ok(JSON.parse(lines[2]).step === "gwLogin");
    assert.ok(lines[3].includes("object"));
    assert.ok(lines[4].startsWith("saved at <本机目录>"));
    assertRedacted(written);
  } finally {
    console.log = savedConsole.log;
    console.warn = savedConsole.warn;
    console.error = savedConsole.error;
    if (savedLogPath === undefined) delete process.env.AUTO_PLANT_LOG_PATH;
    else process.env.AUTO_PLANT_LOG_PATH = savedLogPath;
    if (savedManaged === undefined) delete process.env.XJSKP_MANAGED_LOGGING;
    else process.env.XJSKP_MANAGED_LOGGING = savedManaged;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("alipay login bridge log redacts fake account, path, token and authorization from stdout and stderr", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "xjskp-bridge-log-"));
  const runtimeDir = path.join(rootDir, "runtime");
  await fs.mkdir(runtimeDir, { recursive: true });
  const children = [];
  const service = createAlipayLoginService({
    rootDir,
    runtimeDir,
    egoPath: "C:/fake/ego-browser.exe",
    spawn: () => {
      const child = new EventEmitter();
      child.stdin = new Writable({ write(_chunk, _encoding, callback) { callback(); } });
      child.stdout = new PassThrough();
      child.stderr = new PassThrough();
      child.kill = () => true;
      children.push(child);
      return child;
    },
  });
  try {
    await service.start({ profileId: null });
    const child = children[0];
    assert.ok(child, "应创建假子进程");
    const normalLine = "[bridge] probe ok count=2";
    const sensitiveLine = JSON.stringify({
      step: "captured",
      profileId: FAKE_ACCOUNT_ID,
      nickname: FAKE_NICKNAME,
      path: FAKE_WIN_PATH,
      token: FAKE_TOKEN,
    });
    child.stdout.write(`${normalLine}\n${sensitiveLine.slice(0, 17)}`);
    await new Promise((resolve) => setImmediate(resolve));
    child.stdout.write(`${sensitiveLine.slice(17)}\n`);
    child.stderr.write(`Authorization: Bearer ${FAKE_BEARER}\n`);
    child.stdout.end();
    child.stderr.end();
    child.emit("close", 0);

    const logPath = path.join(service.sessionDir, "bridge.log");
    let written = "";
    for (let attempt = 0; attempt < 60; attempt += 1) {
      written = await fs.readFile(logPath, "utf8").catch(() => "");
      if (written.includes("child exit: 0")) break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const lines = written.trimEnd().split("\n");
    assert.equal(lines[0], normalLine, "普通桥日志应原样保留");
    assert.equal(JSON.parse(lines[1]).step, "captured");
    assert.ok(lines[2].startsWith("Authorization:"));
    assert.equal(lines[3], "child exit: 0");
    assertRedacted(written);
  } finally {
    service.dispose();
    await fs.rm(rootDir, { recursive: true, force: true });
  }
});

test("redactLogText masks absolute paths whose fake user name contains a space", () => {
  const win = `open failed: C:\\Users\\Fake User\\AppData\\Roaming\\xjskp\\garden-status.json`;
  const posix = `open failed: /Users/Fake User/Library/Application Support/xjskp/state.json`;
  const winOut = redactLogText(win);
  const posixOut = redactLogText(posix);
  for (const out of [winOut, posixOut]) {
    assert.ok(!out.includes("Fake User"), "含空格用户名的路径不得泄漏");
    assert.ok(out.includes("本机目录"), "应保留本机目录占位");
  }
  assert.ok(winOut.includes("garden-status.json"), "文件名保留便于排障");
  assert.ok(winOut.startsWith("open failed: "), "普通前缀保留");
  assert.ok(posixOut.includes("state.json"), "文件名保留便于排障");
});
