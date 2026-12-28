import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SENTINEL = "SENTINEL_PRIVACY_BATCH2_9c4e";
const LOG_SCRIPT = path.join(ROOT, "work", "log-retention.mjs");
const ANALYZE_SCRIPT = path.join(ROOT, "work", "analyze-customer-order-profit.mjs");

function runNode(script, args) {
  return spawnSync(process.execPath, [script, ...args], { cwd: ROOT, encoding: "utf8" });
}

async function writeSyntheticLog(dir, name, mtimeSeconds) {
  const filePath = path.join(dir, name);
  await fs.writeFile(filePath, "synthetic\n", "utf8");
  const date = new Date(mtimeSeconds * 1000);
  await fs.utimes(filePath, date, date);
}

test("log retention CLI keeps success result while hiding the synthetic directory", async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "safe-log-retention-"));
  try {
    const dir = path.join(tmp, SENTINEL);
    await fs.mkdir(dir);
    const names = [
      "auto-plant-20260101-000001.log",
      "auto-plant-20260101-000002.log",
      "auto-plant-20260101-000003.log",
    ];
    for (let i = 0; i < names.length; i += 1) await writeSyntheticLog(dir, names[i], 1000 + i);
    await fs.writeFile(path.join(dir, `${SENTINEL}.json`), "{}", "utf8");
    const run = runNode(LOG_SCRIPT, [dir, "1"]);
    assert.equal(run.status, 0);
    assert.equal(run.stderr, "");
    assert.equal(run.stdout.includes(SENTINEL), false);
    assert.equal(run.stdout.includes(dir), false);
    assert.deepEqual(JSON.parse(run.stdout), {
      keep: 1,
      total: 3,
      keptCount: 1,
      deletedCount: 2,
      deleted: names.slice(0, 2),
    });
    assert.deepEqual((await fs.readdir(dir)).sort(), [names[2], `${SENTINEL}.json`].sort());
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});

test("log retention CLI maps missing directory to a safe error without echoing paths", async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "safe-log-retention-missing-"));
  try {
    const missing = path.join(tmp, SENTINEL);
    const run = runNode(LOG_SCRIPT, [missing, "1"]);
    assert.equal(run.status, 1);
    assert.equal(run.stdout, "");
    assert.equal(run.stderr.includes(SENTINEL), false);
    assert.equal(run.stderr.includes(tmp), false);
    assert.deepEqual(JSON.parse(run.stderr), { ok: false, error: { category: "io", code: "ENOENT" } });
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});

test("log retention CLI maps invalid keep to a fixed input code without echoing the argument", async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "safe-log-retention-keep-"));
  try {
    const run = runNode(LOG_SCRIPT, [tmp, SENTINEL]);
    assert.equal(run.status, 1);
    assert.equal(run.stdout, "");
    assert.equal(run.stderr.includes(SENTINEL), false);
    assert.deepEqual(JSON.parse(run.stderr), { ok: false, error: { category: "input", code: "INVALID_INPUT" } });
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});

test("profit analysis CLI entry maps missing synthetic inputs to a safe error", async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "safe-profit-cli-"));
  try {
    const baseline = path.join(tmp, `${SENTINEL}-baseline.text`);
    const candidate = path.join(tmp, `${SENTINEL}-candidate.text`);
    const output = path.join(tmp, `${SENTINEL}-output.json`);
    const run = runNode(ANALYZE_SCRIPT, ["--baseline", baseline, "--candidate", candidate, "--output", output]);
    assert.equal(run.status, 1);
    assert.equal(run.stdout, "");
    assert.equal(run.stderr.includes(SENTINEL), false);
    assert.equal(run.stderr.includes(tmp), false);
    assert.deepEqual(JSON.parse(run.stderr), { ok: false, error: { category: "io", code: "ENOENT" } });
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});

test("profit analysis CLI success keeps business fields and drops paths, unknown fields and raw input names", async () => {
  const { runProfitAnalysisCli } = await import("./analyze-customer-order-profit.mjs");
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "safe-profit-success-"));
  try {
    const shaB = "b".repeat(64);
    const shaA = "a".repeat(64);
    const businessFacts = { knownBusinessFact: 42, candidateNpcIds: [101, 202] };
    const officialFormula = { baseReward: "synthetic-formula" };
    const results = { baselineNoSkillNoNoble: { knownCount: 1, sumForQuantityOne: 123 }, sample: { note: "synthetic-business-detail" } };
    const failClosed = { realBusinessCalls: false, activePointerChanges: false };
    const raw = {
      schemaVersion: 1,
      analysisKind: "offline-customer-order-profit",
      generatedAt: "2026-12-28T10:00:00.000Z",
      inputs: {
        baseline: { dataVersion: "abc123", file: path.join(tmp, `${SENTINEL}-baseline.text`), bytes: 12, sha256: shaA, extra: SENTINEL },
        candidate: { dataVersion: SENTINEL, file: path.join(tmp, `${SENTINEL}-candidate.text`), bytes: 20, sha256: shaB },
      },
      dataFacts: businessFacts,
      officialFormula,
      results,
      failClosed,
      outputPath: path.join(tmp, `${SENTINEL}-output.json`),
      unknownDetail: SENTINEL,
    };
    const stdoutChunks = [];
    const stderrChunks = [];
    let receivedArgs = null;
    const exitCode = await runProfitAnalysisCli({
      args: ["--baseline", "synthetic-baseline", "--output", "synthetic-output"],
      run: async (args) => { receivedArgs = args; return raw; },
      stdout: { write(value) { stdoutChunks.push(String(value)); return true; } },
      stderr: { write(value) { stderrChunks.push(String(value)); return true; } },
    });
    assert.equal(exitCode, 0);
    assert.deepEqual(receivedArgs, ["--baseline", "synthetic-baseline", "--output", "synthetic-output"]);
    assert.equal(stderrChunks.length, 0);
    const stdout = stdoutChunks.join("");
    assert.equal(stdout.includes(SENTINEL), false);
    assert.equal(stdout.includes(tmp), false);
    const parsed = JSON.parse(stdout);
    assert.deepEqual(Object.keys(parsed).sort(), [
      "analysisKind", "dataFacts", "failClosed", "generatedAt", "inputs",
      "officialFormula", "results", "schemaVersion",
    ]);
    assert.equal(parsed.schemaVersion, 1);
    assert.equal(parsed.analysisKind, "offline-customer-order-profit");
    assert.equal(parsed.generatedAt, "2026-12-28T10:00:00.000Z");
    assert.deepEqual(parsed.inputs, {
      baseline: { dataVersion: "abc123", bytes: 12, sha256: shaA },
      candidate: { dataVersion: null, bytes: 20, sha256: shaB },
    });
    assert.deepEqual(parsed.dataFacts, businessFacts);
    assert.deepEqual(parsed.officialFormula, officialFormula);
    assert.deepEqual(parsed.results, results);
    assert.deepEqual(parsed.failClosed, failClosed);
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});

test("profit analysis CLI projection failure exits 1 and emits only a safe error", async () => {
  const { runProfitAnalysisCli } = await import("./analyze-customer-order-profit.mjs");
  const stdoutChunks = [];
  const stderrChunks = [];
  const error = Object.assign(new Error(`open synthetic C:\\Users\\${SENTINEL}\\report.json`), {
    code: "EACCES",
    path: `C:\\Users\\${SENTINEL}\\report.json`,
    stack: `Error: ${SENTINEL}`,
  });
  const exitCode = await runProfitAnalysisCli({
    args: [],
    run: async () => { throw error; },
    stdout: { write(value) { stdoutChunks.push(String(value)); return true; } },
    stderr: { write(value) { stderrChunks.push(String(value)); return true; } },
  });
  assert.equal(exitCode, 1);
  assert.equal(stdoutChunks.length, 0);
  const stderr = stderrChunks.join("");
  assert.equal(stderr.includes(SENTINEL), false);
  assert.equal(stderr.includes("EACCES"), true);
  assert.deepEqual(JSON.parse(stderr), { ok: false, error: { category: "io", code: "EACCES" } });
});
