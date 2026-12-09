import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  INFLIGHT_FRESH_MS,
  INFLIGHT_VERSION,
  beginInflight,
  clearInflight,
  fingerprintInflightArgs,
  inflightDir,
  inflightHistoryDir,
  inflightPath,
  inflightRuntimeDirFromStopPath,
  readInflight,
  readInflightFreshness,
  recoverInflight,
  settleInflight,
  summarizeInflightRecovery,
} from "./automation-inflight.mjs";

async function makeRuntimeDir() {
  return await fs.mkdtemp(path.join(os.tmpdir(), "automation-inflight-"));
}

const NOON = () => new Date("2026-12-09T04:41:00.000Z");

test("inflight path helpers follow the runtime/system convention", () => {
  const runtimeDir = path.join("C:\\root", "runtime");
  assert.equal(inflightDir(runtimeDir), path.join(runtimeDir, "system", "inflight"));
  assert.equal(inflightPath(runtimeDir, "main"), path.join(runtimeDir, "system", "inflight", "main.json"));
  assert.equal(inflightHistoryDir(runtimeDir), path.join(runtimeDir, "system", "inflight", "recovered"));

  const stopPath = path.join(runtimeDir, "status", "main", "team-order-stop.json");
  assert.equal(inflightRuntimeDirFromStopPath(stopPath), runtimeDir);
  assert.equal(inflightRuntimeDirFromStopPath(null), null);
});

test("beginInflight writes only the intent contract (no token, no raw args)", async () => {
  const runtimeDir = await makeRuntimeDir();
  try {
    const filePath = inflightPath(runtimeDir, "main");
    const record = await beginInflight(filePath, {
      profileId: "main",
      iface: "gs.orderTeam.submitOrder",
      arg: { orderId: 42, secretToken: "super-secret-token-value" },
      pid: 4321,
      now: NOON,
    });

    assert.equal(record.version, INFLIGHT_VERSION);
    assert.equal(record.profileId, "main");
    assert.equal(record.iface, "gs.orderTeam.submitOrder");
    assert.equal(record.pid, 4321);
    assert.equal(record.startedAt, "2026-12-09T04:41:00.000Z");
    assert.equal(record.phase, "sent");
    assert.match(record.argFingerprint, /^sha256:[0-9a-f]{64}$/);

    const raw = await fs.readFile(filePath, "utf8");
    assert.ok(!raw.includes("super-secret-token-value"), "记录里不许出现参数原文");
    assert.ok(!raw.toLowerCase().includes("token"), "记录里不许出现 token 字段");
    assert.deepEqual(
      Object.keys(JSON.parse(raw)).sort(),
      ["argFingerprint", "iface", "phase", "pid", "profileId", "startedAt", "version"],
    );
  } finally {
    await fs.rm(runtimeDir, { recursive: true, force: true });
  }
});

test("arg fingerprint is stable, differs per args, and never equals the raw args", async () => {
  const first = fingerprintInflightArgs({ orderId: 42 });
  const same = fingerprintInflightArgs({ orderId: 42 });
  const different = fingerprintInflightArgs({ orderId: 43 });
  assert.equal(first, same);
  assert.notEqual(first, different);
  assert.match(first, /^sha256:[0-9a-f]{64}$/);
  assert.ok(!first.includes("orderId"), "指纹里不许出现参数键名");
  assert.ok(!first.includes('{"'), "指纹里不许出现参数 JSON 原文");
  assert.match(fingerprintInflightArgs(undefined), /^sha256:[0-9a-f]{64}$/);
  const circular = {};
  circular.self = circular;
  assert.match(fingerprintInflightArgs(circular), /^sha256:[0-9a-f]{64}$/);
});

test("settleInflight marks the rolling record settled after the response arrives", async () => {
  const runtimeDir = await makeRuntimeDir();
  try {
    const filePath = inflightPath(runtimeDir, "main");
    await beginInflight(filePath, {
      profileId: "main",
      iface: "gs.sign.signIn",
      arg: {},
      pid: 1,
      now: NOON,
    });
    const settledAt = new Date("2026-12-09T04:41:20.000Z");
    const settled = await settleInflight(filePath, { ok: false, now: () => settledAt });
    assert.equal(settled, true);

    const current = await readInflight(filePath);
    assert.equal(current.phase, "settled");
    assert.equal(current.ok, false);
    assert.equal(current.settledAt, "2026-12-09T04:41:20.000Z");
    assert.equal(current.iface, "gs.sign.signIn");
  } finally {
    await fs.rm(runtimeDir, { recursive: true, force: true });
  }
});

test("a new request overwrites the previous rolling record and clear removes it", async () => {
  const runtimeDir = await makeRuntimeDir();
  try {
    const filePath = inflightPath(runtimeDir, "main");
    await beginInflight(filePath, { profileId: "main", iface: "gs.a", arg: {}, pid: 1, now: NOON });
    await beginInflight(filePath, { profileId: "main", iface: "gs.b", arg: {}, pid: 2, now: NOON });
    const current = await readInflight(filePath);
    assert.equal(current.iface, "gs.b");
    assert.equal(current.phase, "sent");

    await clearInflight(filePath);
    assert.equal(await readInflight(filePath), null);
    await clearInflight(filePath);
    assert.equal(await readInflight(filePath), null);
  } finally {
    await fs.rm(runtimeDir, { recursive: true, force: true });
  }
});

test("readInflight fails open for missing files and flags malformed ones", async () => {
  const runtimeDir = await makeRuntimeDir();
  try {
    const filePath = inflightPath(runtimeDir, "main");
    assert.equal(await readInflight(filePath), null);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, "{broken", "utf8");
    const invalid = await readInflight(filePath);
    assert.equal(invalid.invalid, true);
    await fs.writeFile(filePath, JSON.stringify({ version: 1 }), "utf8");
    assert.equal((await readInflight(filePath)).invalid, true);
  } finally {
    await fs.rm(runtimeDir, { recursive: true, force: true });
  }
});

test("recoverInflight archives a leftover record once and never returns it twice", async () => {
  const runtimeDir = await makeRuntimeDir();
  try {
    const filePath = inflightPath(runtimeDir, "main");
    await beginInflight(filePath, {
      profileId: "main",
      iface: "gs.orderTeam.submitOrder",
      arg: { order: 1 },
      pid: 77,
      now: () => new Date("2026-12-09T04:00:00.000Z"),
    });

    const recovered = await recoverInflight({
      runtimeDir,
      profileId: "main",
      now: NOON,
    });
    assert.equal(recovered.iface, "gs.orderTeam.submitOrder");
    assert.equal(recovered.phase, "sent");
    assert.equal(recovered.ageMs, 41 * 60 * 1000);
    assert.ok(recovered.archivedTo);
    assert.equal(await readInflight(filePath), null);
    assert.ok((await fs.readdir(inflightHistoryDir(runtimeDir))).length === 1);

    assert.equal(await recoverInflight({ runtimeDir, profileId: "main", now: NOON }), null);
  } finally {
    await fs.rm(runtimeDir, { recursive: true, force: true });
  }
});

test("recoverInflight archives malformed leftovers instead of throwing", async () => {
  const runtimeDir = await makeRuntimeDir();
  try {
    const filePath = inflightPath(runtimeDir, "main");
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, "not json", "utf8");
    const recovered = await recoverInflight({ runtimeDir, profileId: "main", now: NOON });
    assert.equal(recovered.invalid, true);
    assert.equal(await readInflight(filePath), null);
    assert.ok(recovered.archivedTo);
  } finally {
    await fs.rm(runtimeDir, { recursive: true, force: true });
  }
});

test("freshness only treats recent sent records as active work", async () => {
  const runtimeDir = await makeRuntimeDir();
  try {
    const filePath = inflightPath(runtimeDir, "main");
    await beginInflight(filePath, { profileId: "main", iface: "gs.a", arg: {}, pid: 1, now: NOON });
    const fresh = await readInflightFreshness(filePath, { now: () => new Date("2026-12-09T04:41:30.000Z") });
    assert.equal(fresh.exists, true);
    assert.equal(fresh.fresh, true);
    assert.equal(fresh.record.iface, "gs.a");

    const stale = await readInflightFreshness(filePath, {
      now: () => new Date(Date.parse("2026-12-09T04:41:00.000Z") + INFLIGHT_FRESH_MS + 1),
    });
    assert.equal(stale.exists, true);
    assert.equal(stale.fresh, false);

    const settled = await settleInflight(filePath, { ok: true, now: NOON });
    assert.equal(settled, true);
    const afterSettle = await readInflightFreshness(filePath, {
      now: () => new Date("2026-12-09T04:41:10.000Z"),
    });
    assert.equal(afterSettle.fresh, false, "已回包的记录不再代表有动作在途");

    const missing = await readInflightFreshness(inflightPath(runtimeDir, "alt"), { now: NOON });
    assert.deepEqual(missing, { exists: false, fresh: false, record: null });
  } finally {
    await fs.rm(runtimeDir, { recursive: true, force: true });
  }
});

test("summarizeInflightRecovery reports archived count and the latest record", async () => {
  const runtimeDir = await makeRuntimeDir();
  try {
    assert.deepEqual(await summarizeInflightRecovery(runtimeDir), {
      count: 0,
      last: null,
      dir: inflightHistoryDir(runtimeDir),
    });

    const filePath = inflightPath(runtimeDir, "main");
    await beginInflight(filePath, { profileId: "main", iface: "gs.a", arg: {}, pid: 1, now: NOON });
    await recoverInflight({ runtimeDir, profileId: "main", now: NOON });
    const summary = await summarizeInflightRecovery(runtimeDir);
    assert.equal(summary.count, 1);
    assert.equal(summary.last.profileId, "main");
    assert.equal(summary.last.iface, "gs.a");
    assert.ok(summary.last.archivedAt);
  } finally {
    await fs.rm(runtimeDir, { recursive: true, force: true });
  }
});
