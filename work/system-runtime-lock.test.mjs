import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  clearActiveTask,
  evaluateServerLock,
  readActiveTask,
  readServerLock,
  writeActiveTask,
  writeServerLock,
} from "./system/runtime-lock.mjs";

test("server lock records the local console process and evaluates as healthy", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-lock-"));
  try {
    const runtimeDir = path.join(dir, "runtime");
    const lock = await writeServerLock({
      runtimeDir,
      rootDir: dir,
      port: 43746,
      pid: 1234,
      now: () => new Date("2026-06-29T10:00:00.000Z"),
    });

    assert.equal(lock.pid, 1234);
    assert.equal(lock.port, 43746);
    assert.equal(lock.rootDir, dir);

    const saved = await readServerLock(runtimeDir);
    assert.equal(saved.startedAt, "2026-06-29T10:00:00.000Z");

    const status = evaluateServerLock(saved, {
      processes: [
        {
          ProcessId: 1234,
          Name: "node.exe",
          CommandLine: `"${path.join(dir, "bin", "node", "node.exe")}" "${path.join(dir, "work", "system", "server.mjs")}"`,
        },
      ],
    });

    assert.equal(status.exists, true);
    assert.equal(status.healthy, true);
    assert.equal(status.reason, "running");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("server lock evaluates stale when the recorded pid is absent", () => {
  const status = evaluateServerLock({
    pid: 2222,
    port: 43746,
    rootDir: "E:\\xjskp-auto-system",
  }, {
    processes: [
      { ProcessId: 3333, Name: "node.exe", CommandLine: "node other-server.mjs" },
    ],
  });

  assert.equal(status.exists, true);
  assert.equal(status.healthy, false);
  assert.equal(status.reason, "pid-not-found");
});

test("active task lock can be written, read, and cleared", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-task-"));
  try {
    const runtimeDir = path.join(dir, "runtime");
    await writeActiveTask(runtimeDir, {
      profileId: "main",
      mode: "loop",
      pid: 9876,
      rootDir: dir,
      logPath: path.join(dir, "runtime", "logs", "main", "auto.log"),
    });

    const task = await readActiveTask(runtimeDir);
    assert.equal(task.profileId, "main");
    assert.equal(task.pid, 9876);
    assert.equal(task.mode, "loop");

    await clearActiveTask(runtimeDir);
    assert.equal(await readActiveTask(runtimeDir), null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
