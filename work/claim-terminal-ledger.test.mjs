import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  CLAIM_TERMINAL_LEDGER_VERSION,
  appendClaimTerminalHash,
  createTerminalClaimStore,
  hashClaimTerminalKey,
  loadClaimTerminalLedger,
  resolveClaimTerminalStatePath,
} from "./claim-terminal-ledger.mjs";

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "claim-terminal-ledger-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("终态账本：哈希是稳定 SHA-256，不可从键看出原值", () => {
  const first = hashClaimTerminalKey("mail:0:11");
  assert.match(first, /^[0-9a-f]{64}$/);
  assert.equal(hashClaimTerminalKey("mail:0:11"), first);
  assert.notEqual(hashClaimTerminalKey("mail:0:12"), first);
});

test("终态账本：默认路径在 runtime/system/<目录>/<profileId>.json，可显式覆盖", () => {
  const dir = path.join(os.tmpdir(), "unused-root");
  const settingsPath = path.join(dir, "runtime", "settings", "p1.json");
  assert.equal(
    resolveClaimTerminalStatePath({ settingsPath, profileId: "p1", dirName: "mail-terminal-claims" }),
    path.join(dir, "runtime", "system", "mail-terminal-claims", "p1.json"),
  );
  assert.equal(resolveClaimTerminalStatePath({ statePath: path.join(dir, "x.json"), settingsPath }), path.join(dir, "x.json"));
  assert.equal(resolveClaimTerminalStatePath({ profileId: "p1", dirName: "d" }), null);
  assert.throws(() => resolveClaimTerminalStatePath({ settingsPath, profileId: "../bad", dirName: "d" }), TypeError);
});

test("终态账本：缺失=空、记录后重读可见、只落哈希且幂等", (t) => {
  const statePath = path.join(makeTempDir(t), "ledger.json");
  assert.deepEqual(loadClaimTerminalLedger(statePath), {
    ok: true, enabled: true, exists: false, hashes: new Set(), error: null,
  });
  const store = createTerminalClaimStore({ statePath });
  assert.equal(store.status, "ready");
  assert.equal(store.has("mail:0:11"), false);
  const rawKey = "mail:0:11";
  const saved = store.record(rawKey);
  assert.equal(saved.ok, true);
  assert.equal(store.record(rawKey).ok, true);
  const text = fs.readFileSync(statePath, "utf8");
  assert.equal(text.includes(rawKey), false);
  const parsed = JSON.parse(text);
  assert.equal(parsed.version, CLAIM_TERMINAL_LEDGER_VERSION);
  assert.deepEqual(parsed.entries, [hashClaimTerminalKey(rawKey)]);
  assert.equal(Number.isFinite(Date.parse(parsed.updatedAt)), true);
  const again = createTerminalClaimStore({ statePath });
  assert.equal(again.status, "ready");
  assert.equal(again.has(rawKey), true);
  assert.equal(again.hasHash(hashClaimTerminalKey(rawKey)), true);
  assert.equal(again.has("mail:0:12"), false);
});

test("终态账本：写入前重读合并，两个并发视图不会互相覆盖", (t) => {
  const statePath = path.join(makeTempDir(t), "ledger.json");
  const left = createTerminalClaimStore({ statePath });
  const right = createTerminalClaimStore({ statePath });
  assert.equal(left.record("mail:0:11").ok, true);
  assert.equal(right.record("mail:0:12").ok, true);
  const loaded = loadClaimTerminalLedger(statePath);
  assert.equal(loaded.ok, true);
  assert.deepEqual([...loaded.hashes].sort(), [hashClaimTerminalKey("mail:0:11"), hashClaimTerminalKey("mail:0:12")].sort());
});

test("终态账本：损坏文件标记 invalid、不覆盖、不阻断调用方", (t) => {
  const statePath = path.join(makeTempDir(t), "ledger.json");
  fs.writeFileSync(statePath, "{bad", "utf8");
  const loaded = loadClaimTerminalLedger(statePath);
  assert.equal(loaded.ok, false);
  assert.equal(loaded.error, "invalid");
  const store = createTerminalClaimStore({ statePath });
  assert.equal(store.status, "invalid");
  assert.equal(store.has("mail:0:11"), false);
  const recorded = store.record("mail:0:11");
  assert.equal(recorded.ok, false);
  assert.equal(recorded.error, "invalid");
  assert.equal(fs.readFileSync(statePath, "utf8"), "{bad");
});

test("终态账本：写失败返回 ok:false（read-failed/写入路径不可用），不抛错", (t) => {
  const dir = makeTempDir(t);
  const blocker = path.join(dir, "blocker");
  fs.writeFileSync(blocker, "x", "utf8");
  const statePath = path.join(blocker, "ledger.json");
  const store = createTerminalClaimStore({ statePath });
  // Windows 下 blocker 子路径可能先报 ENOENT（视作首次运行 ready），真正写盘时才失败；
  // 无论 read 失败(unreadable)还是 write 失败，record 都必须返回 ok:false 且不加入本视图。
  const recorded = store.record("mail:0:11");
  assert.equal(recorded.ok, false);
  assert.ok(recorded.error);
  assert.equal(store.has("mail:0:11"), false);
  assert.equal(fs.existsSync(blocker), true);
});

test("终态账本：非法哈希不写入，缺失路径与无路径安全返回", (t) => {
  const statePath = path.join(makeTempDir(t), "ledger.json");
  assert.equal(appendClaimTerminalHash(statePath, "not-a-hash").ok, false);
  assert.equal(fs.existsSync(statePath), false);
  assert.equal(appendClaimTerminalHash(null, hashClaimTerminalKey("x")).ok, false);
  const disabled = createTerminalClaimStore({ statePath: null });
  assert.equal(disabled.status, "disabled");
  assert.equal(disabled.has("x"), false);
  assert.equal(disabled.record("x").ok, false);
});
