import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  formatHealthReportText,
  makeSafeOperatorError,
  projectHealthReport,
  projectOfficialVersionResult,
  projectOperatorError,
} from "./system/safe-operator-output.mjs";
import { runOfficialQueryCli } from "./query-official-game-version.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SENTINEL = "SENTINEL_PRIVACY_7f3a";

function captureStream() {
  const chunks = [];
  return { chunks, stream: { write(chunk) { chunks.push(String(chunk)); return true; } } };
}

test("operator error projection drops raw messages, paths and stacks", () => {
  const raw = Object.assign(new Error(`open C:\\Users\\${SENTINEL}\\profile.json: ENOENT`), {
    code: "ENOENT",
    path: `C:\\Users\\${SENTINEL}\\profile.json`,
    stack: `Error: open C:\\Users\\${SENTINEL}\\profile.json`,
  });
  const projected = projectOperatorError(raw);
  assert.deepEqual(projected, { ok: false, error: { category: "io", code: "ENOENT" } });
  assert.equal(JSON.stringify(projected).includes(SENTINEL), false);
  assert.deepEqual(projectOperatorError(new Error(SENTINEL)), {
    ok: false, error: { category: "unknown", code: "UNKNOWN" },
  });
  const timeout = Object.assign(new Error(SENTINEL), { name: "AbortError" });
  assert.deepEqual(projectOperatorError(timeout), {
    ok: false, error: { category: "timeout", code: "TIMEOUT" },
  });

  const safe = makeSafeOperatorError("http", "HTTP_503");
  assert.equal(safe.name, "OperatorOutputError");
  assert.equal(safe.message, "HTTP_503");
  assert.equal(safe.stack, "OperatorOutputError: HTTP_503");
  assert.deepEqual(projectOperatorError(safe), {
    ok: false, error: { category: "http", code: "HTTP_503" },
  });
});

test("official version output only picks the public metadata whitelist", () => {
  const result = projectOfficialVersionResult({
    queriedAt: "2026-08-03T12:00:00.000Z",
    source: "alipay-gamecenter-official",
    gameId: "xjskp",
    appId: "SENTINEL_APP_ID",
    appName: "我的花园世界",
    appVersion: "391.0.17",
    packageUrl: "https://example.invalid/pkg",
    cookie: SENTINEL,
    profileId: SENTINEL,
  });
  assert.deepEqual(Object.keys(result).sort(), [
    "appId", "appName", "appVersion", "gameId", "packageUrl", "queriedAt", "source",
  ]);
  assert.equal(JSON.stringify(result).includes(SENTINEL), false);
  assert.equal(result.appVersion, "391.0.17");
});

test("health report drops raw details and keeps only known status/counters", () => {
  const rawChecks = [
    { id: "errors.none", label: SENTINEL, status: "FAIL", detail: SENTINEL },
    { id: "sys.pearl", label: SENTINEL, status: "PASS", detail: SENTINEL },
  ];
  const rawCycles = [{
    cycle: 1, planted: 2, watered: 3, harvested: 4, special: 5, ordinary: 6,
    customer: 7, pearl: 8, fml: 9, rack: 10, waterwheel: 11, errCount: 12,
    drop: 13, detail: SENTINEL, err: SENTINEL, raw: SENTINEL,
  }];
  const report = projectHealthReport({ checks: rawChecks, cycles: rawCycles });
  assert.deepEqual(report, {
    ok: false,
    summary: { checks: 2, pass: 1, fail: 1, warn: 0, info: 0, cycles: 1 },
    checks: [
      { id: "errors.none", status: "FAIL" },
      { id: "sys.pearl", status: "PASS" },
    ],
    cycles: [{
      cycle: 1, planted: 2, watered: 3, harvested: 4, special: 5, ordinary: 6,
      customer: 7, pearl: 8, fml: 9, rack: 10, waterwheel: 11, errCount: 12,
    }],
  });
  assert.equal(JSON.stringify(report).includes(SENTINEL), false);
  const text = formatHealthReportText(report);
  assert.match(text, /FAIL/);
  assert.match(text, /未处理错误值/);
  assert.equal(text.includes(SENTINEL), false);

  const unknown = projectHealthReport({
    checks: [{ id: `unknown.${SENTINEL}`, status: SENTINEL, detail: SENTINEL }],
    cycles: [],
  });
  assert.deepEqual(unknown.checks, [{ id: "report.unknown", status: "FAIL" }]);
  assert.equal(unknown.ok, false);
  assert.equal(JSON.stringify(unknown).includes(SENTINEL), false);
});

function syntheticMonitorLog() {
  const s = SENTINEL;
  return [
    JSON.stringify({ step: "packInit", status: "success", appVersion: `SENTINEL_VERSION_${s}` }),
    JSON.stringify({ step: "cycleSummary", cycle: 1, cycleErrorCount: 1, plantedCount: 2, wateredCount: 3, harvestedCount: 4, specialOrderSubmittedCount: 5, ordinaryResidentOrderSubmittedCount: 6, customerOrderActionCount: 7, pearlReceivedCount: 8, fmlLandHarvestedCount: 9, flowerRackActionCount: 10, waterwheelActionCount: 11, waterDropCount: 12 }),
    JSON.stringify({ step: "specialOrderSubmitted", cycle: 1, kind: `SENTINEL_KIND_${s}`, iface: "gs.usr.share", err: `SENTINEL_ERR_${s}` }),
    JSON.stringify({ step: "experienceGuardActionSkip", iface: `SENTINEL_IFACE_${s}`, reason: `SENTINEL_REASON_${s}` }),
    JSON.stringify({ step: "harvestMature", error: `SENTINEL_HARVEST_${s}` }),
  ].join("\n");
}

function runMonitor(args) {
  return spawnSync(process.execPath, [path.join(ROOT, "work", "monitor-run-health.mjs"), ...args], {
    cwd: ROOT, encoding: "utf8",
  });
}

test("monitor text and JSON never echo synthetic log paths, accounts, err values or details", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "safe-monitor-"));
  try {
    const logPath = path.join(dir, `${SENTINEL}.log`);
    await fs.writeFile(logPath, syntheticMonitorLog(), "utf8");
    const jsonRun = runMonitor(["--log", logPath, "--json"]);
    assert.equal(jsonRun.status, 1);
    assert.equal(jsonRun.stderr.includes(SENTINEL), false);
    const report = JSON.parse(jsonRun.stdout);
    assert.deepEqual(Object.keys(report).sort(), ["checks", "cycles", "ok", "summary"]);
    assert.equal(report.ok, false);
    assert.ok(report.checks.every((c) => Object.keys(c).sort().join(",") === "id,status"));
    assert.equal(report.cycles.length, 1);
    assert.deepEqual(report.cycles[0], {
      cycle: 1, planted: 2, watered: 3, harvested: 4, special: 5, ordinary: 6,
      customer: 7, pearl: 8, fml: 9, rack: 10, waterwheel: 11, errCount: 1,
    });
    assert.equal(jsonRun.stdout.includes(SENTINEL), false);
    assert.equal(jsonRun.stdout.includes(dir), false);
    assert.equal(jsonRun.stdout.includes(path.basename(logPath)), false);

    const textRun = runMonitor(["--log", logPath]);
    assert.equal(textRun.status, 1);
    assert.match(textRun.stdout, /FAIL/);
    assert.equal(textRun.stdout.includes(SENTINEL), false);
    assert.equal(textRun.stdout.includes(dir), false);
    assert.equal(textRun.stderr.includes(SENTINEL), false);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("monitor missing-log error does not echo the supplied path", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "safe-monitor-missing-"));
  try {
    const missing = path.join(dir, `${SENTINEL}.log`);
    const run = runMonitor(["--log", missing]);
    assert.equal(run.status, 2);
    assert.equal((run.stdout + run.stderr).includes(SENTINEL), false);
    assert.equal((run.stdout + run.stderr).includes(dir), false);
    assert.match(run.stderr, /ENOENT/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("official query CLI projects success fields and emits only classified errors", async () => {
  const okOut = captureStream();
  const okErr = captureStream();
  const okCode = await runOfficialQueryCli({
    query: async () => ({
      queriedAt: "2026-08-03T12:00:00.000Z", source: "alipay-gamecenter-official",
      gameId: "xjskp", appId: "SENTINEL_APP_ID", appName: "我的花园世界",
      appVersion: "391.0.17", packageUrl: "https://example.invalid/pkg",
      cookie: SENTINEL, profileId: SENTINEL, logPath: `C:\\Users\\${SENTINEL}\\x.log`,
    }),
    stdout: okOut.stream, stderr: okErr.stream,
  });
  assert.equal(okCode, 0);
  assert.equal(okErr.chunks.length, 0);
  assert.equal(okOut.chunks.join("").includes(SENTINEL), false);
  assert.deepEqual(Object.keys(JSON.parse(okOut.chunks.join(""))).sort(), [
    "appId", "appName", "appVersion", "gameId", "packageUrl", "queriedAt", "source",
  ]);

  const badOut = captureStream();
  const badErr = captureStream();
  const raw = Object.assign(new Error(`open C:\\Users\\${SENTINEL}\\profile.json`), {
    code: "ENOENT", path: `C:\\Users\\${SENTINEL}\\profile.json`,
    stack: `Error: ${SENTINEL}`,
  });
  const badCode = await runOfficialQueryCli({
    query: async () => { throw raw; }, stdout: badOut.stream, stderr: badErr.stream,
  });
  assert.equal(badCode, 1);
  assert.equal(badOut.chunks.length, 0);
  assert.deepEqual(JSON.parse(badErr.chunks.join("")), { ok: false, error: { category: "io", code: "ENOENT" } });
  assert.equal(badErr.chunks.join("").includes(SENTINEL), false);
});
