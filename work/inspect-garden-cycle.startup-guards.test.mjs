import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：启动/循环守卫：版本清单、单实例锁、会话过期分类。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("readPackageAppVersionFromManifest reads package appVersion and falls back when missing", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-manifest-"));
  try {
    const { readPackageAppVersionFromManifest } = await import(`./inspect-garden-dryrun.mjs?manifest-version-test=${Date.now()}`);
    const manifestPath = path.join(outDir, "Manifest.xml");
    fs.writeFileSync(manifestPath, [
      '<?xml version="1.0" encoding="utf-8"?>',
      "<package>",
      "  <uid>2021004163668677</uid>",
      "  <appVersion>351.0.2</appVersion>",
      "</package>",
    ].join("\n"), "utf8");

    assert.equal(readPackageAppVersionFromManifest(manifestPath, "fallback"), "351.0.2");
    assert.equal(readPackageAppVersionFromManifest(path.join(outDir, "missing.xml"), "fallback"), "fallback");
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("getLoginPackageInfo prefers latest local manifest over pack userParams appVersion", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-cycle-login-package-"));
  try {
    const { getLoginPackageInfo } = await import(`./inspect-garden-dryrun.mjs?login-package-test=${Date.now()}`);
    const manifestPath = path.join(outDir, "Manifest.xml");
    fs.writeFileSync(manifestPath, [
      '<?xml version="1.0" encoding="utf-8"?>',
      "<package>",
      "  <uid>2021004163668677</uid>",
      "  <appVersion>360.0.17</appVersion>",
      "</package>",
    ].join("\n"), "utf8");

    const info = getLoginPackageInfo({ appVersion: "2.2.209", packageId: "520" }, { manifestPath });

    assert.equal(info.appVersion, "360.0.17");
    assert.equal(info.manifestAppVersion, "360.0.17");
    assert.equal(info.appVersionSource, "local-manifest");
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("run-auto-plant loop has a single-instance guard with explicit ForceLoop override", () => {
  const script = fs.readFileSync(path.join("work", "run-auto-plant.ps1"), "utf8");

  assert.match(script, /\[switch\]\$ForceLoop/);
  assert.match(script, /function Get-AutoLoopInstances/);
  assert.match(script, /\$Loop -and !\$ForceLoop/);
  assert.match(script, /Another xjskp auto loop is already running/);
});

test("session-expired errors are classified as login-state stops", async () => {
  const {
    SESSION_EXPIRED_EXIT_CODE,
    buildAutomationStoppedSummary,
    classifyAutomationError,
    isSessionExpiredPayload,
  } = await import(`./inspect-garden-dryrun.mjs?session-expired-test=${Date.now()}`);

  assert.equal(SESSION_EXPIRED_EXIT_CODE, 42);
  assert.equal(isSessionExpiredPayload({ type: 90000 }), true);
  assert.equal(isSessionExpiredPayload({ nested: { errMsg: { message: "账号已在其他设备登录" } } }), true);
  assert.equal(isSessionExpiredPayload("会话已过期，请重新登录"), true);
  assert.equal(isSessionExpiredPayload("token invalid or unauthorized"), true);
  assert.equal(isSessionExpiredPayload("WS request timeout gs.usr.heartTick"), false);

  const classified = classifyAutomationError(new Error("账号已在其他设备登录"));
  assert.equal(classified.reason, "session-expired");
  assert.equal(classified.category, "login-state");
  assert.equal(classified.exitCode, SESSION_EXPIRED_EXIT_CODE);
  assert.match(classified.message, /其他设备登录|会话已失效/);

  const wrapped = Object.assign(new Error('业务响应：会话已过期，请重新登录'), {
    automationClassification: { category: "business-rejected" },
    response: { type: 90000, msg: "会话已过期，请重新登录" },
  });
  assert.deepEqual(classifyAutomationError(wrapped), {
    reason: "session-expired",
    category: "login-state",
    exitCode: SESSION_EXPIRED_EXIT_CODE,
    message: "检测到账号在其他设备登录或会话已失效，自动化循环已自动停止。",
    rawMessage: "业务响应：会话已过期，请重新登录",
  });

  for (const message of [
    "business rejected: unauthorized",
    "业务拒绝，请重新登录后再试",
    '{"type":90000,"msg":"仅文本，不能作为结构化会话凭据"}',
  ]) {
    const protectedBusinessRejected = Object.assign(new Error(message), {
      automationClassification: { category: "business-rejected" },
    });
    assert.deepEqual(classifyAutomationError(protectedBusinessRejected), {
      reason: "protected-business-rejected",
      category: "business-rejected",
      exitCode: 0,
      message,
      rawMessage: message,
      automationClassification: { category: "business-rejected" },
    });
  }

  const summary = buildAutomationStoppedSummary(new Error("账号已在其他设备登录"), {
    cycle: 7,
    step: "loopWaitError",
    now: () => new Date("2026-06-30T08:00:00.000Z"),
  });
  assert.equal(summary.automationStopped.stopped, true);
  assert.equal(summary.automationStopped.reason, "session-expired");
  assert.equal(summary.automationStopped.category, "login-state");
  assert.equal(summary.automationStopped.cycle, 7);
  assert.equal(summary.automationStopped.step, "loopWaitError");
  assert.equal(summary.automationStopped.exitCode, 42);
  assert.equal(summary.automationStopped.stoppedAt, "2026-06-30 16:00:00");
  assert.equal(summary.loopError, "检测到账号在其他设备登录或会话已失效，自动化循环已自动停止。");
});
