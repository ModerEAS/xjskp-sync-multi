import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  buildAutomationEnv,
  createAutomationRunner,
  detectLegacyAutomationProcesses,
  getActionForMode,
} from "./system/process-manager.mjs";
import { readActiveTask, readLastTaskExit, writeActiveTask } from "./system/runtime-lock.mjs";

test("detectLegacyAutomationProcesses ignores self and known managed child but reports old loops", () => {
  const rootDir = "E:\\00__company_code\\Codex\\xjskp";
  const nodeScriptPath = path.join(rootDir, "work", "inspect-garden-dryrun.mjs");
  const runScriptPath = path.join(rootDir, "work", "run-auto-plant.ps1");
  const processes = [
    { ProcessId: 100, Name: "powershell.exe", CommandLine: `powershell -File "${runScriptPath}" -Loop` },
    { ProcessId: 101, Name: "node.exe", CommandLine: `"C:\\node\\node.exe" "${nodeScriptPath}"` },
    { ProcessId: 102, Name: "node.exe", CommandLine: `"C:\\node\\node.exe" "${nodeScriptPath}"` },
    { ProcessId: 103, Name: "powershell.exe", CommandLine: "powershell -File unrelated.ps1" },
  ];

  const legacy = detectLegacyAutomationProcesses({
    processes,
    selfPid: 100,
    managedPids: new Set([102]),
    nodeScriptPath,
    runScriptPath,
  });

  assert.deepEqual(legacy.map((item) => item.pid), [101]);
  assert.equal(legacy[0].name, "node.exe");
});

test("buildAutomationEnv routes one profile into isolated runtime paths", () => {
  const env = buildAutomationEnv({
    profileEnv: {
      CTOKEN: "ct",
      PC_USER_ID: "2088",
      PC_TOKEN: "pc",
      BABI_TOKEN: "babi",
      OPEN_ID: "open",
    },
    mode: "orders",
    statusDir: "runtime/status/main",
    logPath: "runtime/logs/main/auto.log",
    profileId: "main",
    settingsPath: "runtime/settings/main.json",
    baseEnv: { PATH: "C:\\node" },
  });

  assert.equal(env.ACTION, "orders-status");
  assert.equal(env.SUMMARY_ONLY, "1");
  assert.equal(env.STATUS_DOC_DIR, "runtime/status/main");
  assert.equal(env.STATUS_JSON_PATH, path.join("runtime/status/main", "garden-status.json"));
  assert.equal(env.ORDER_STATUS_JSON_PATH, path.join("runtime/status/main", "order-status.json"));
  assert.equal(env.AUTO_PLANT_LOG_PATH, "runtime/logs/main/auto.log");
  assert.equal(env.PROFILE_ID, "main");
  assert.equal(env.PROFILE_SETTINGS_PATH, "runtime/settings/main.json");
  assert.equal(env.FLOWER_RACK_SETTINGS_PATH, "runtime/settings/main.json");
  assert.equal(env.PC_USER_ID, "2088");
  assert.equal(env.PATH, "C:\\node");
});

test("getActionForMode maps system commands to existing automation actions", () => {
  assert.equal(getActionForMode("loop"), "auto-loop");
  assert.equal(getActionForMode("once"), "plant-empty");
  assert.equal(getActionForMode("orders"), "orders-status");
  assert.throws(() => getActionForMode("parallel"), /Unsupported automation mode/);
});

test("createAutomationRunner writes active-task lock and excludes managed child from legacy detection", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-"));
  try {
    const runtimeDir = path.join(dir, "runtime");
    const child = new EventEmitter();
    child.pid = 7777;
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = () => setImmediate(() => child.emit("exit", 0, null));
    let spawned = false;
    let spawnedOptions = null;
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      nodeExe: "C:\\node\\node.exe",
      nodeScriptPath: path.join(dir, "work", "inspect-garden-dryrun.mjs"),
      runScriptPath: path.join(dir, "work", "run-auto-plant.ps1"),
      processProvider: async () => spawned ? [
        {
          ProcessId: 7777,
          Name: "node.exe",
          CommandLine: `"C:\\node\\node.exe" "${path.join(dir, "work", "inspect-garden-dryrun.mjs")}"`,
        },
      ] : [],
      spawnFn: (_nodeExe, _args, options) => {
        spawned = true;
        spawnedOptions = options;
        return child;
      },
      killProcessFn: async () => setImmediate(() => child.emit("exit", 0, null)),
      now: () => new Date("2026-06-29T12:00:00.000Z"),
    });

    const started = await runner.startLoop({
      id: "main",
      env: {
        CTOKEN: "ct",
        PC_USER_ID: "2088",
        PC_TOKEN: "pc",
        BABI_TOKEN: "babi",
        OPEN_ID: "open",
      },
      settings: {
        autoSubmitOrdinaryResidentOrdersForLevelUp: true,
        flowerRackTargetArtId: 302003,
      },
    });

    assert.equal(started.pid, 7777);
    assert.equal((await readActiveTask(runtimeDir)).profileId, "main");
    const settingsPath = path.join(runtimeDir, "settings", "main.json");
    assert.equal(spawnedOptions.env.PROFILE_SETTINGS_PATH, settingsPath);
    assert.equal(spawnedOptions.env.FLOWER_RACK_SETTINGS_PATH, settingsPath);
    assert.equal(spawnedOptions.env.PROFILE_ID, "main");
    assert.deepEqual(JSON.parse(await readFile(settingsPath, "utf8")), {
      autoSubmitOrdinaryResidentOrdersForLevelUp: true,
      autoSubmitOrdinaryResidentOrders: true,
      flowerRackTargetArtId: 302003,
    });
    const runtime = await runner.runtime();
    assert.equal(runtime.active.profileId, "main");
    assert.deepEqual(runtime.legacyProcesses, []);
    await runner.stop("main");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("createAutomationRunner stops an active child through the configured process-tree killer", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-"));
  const killed = [];
  try {
    const runtimeDir = path.join(dir, "runtime");
    const child = new EventEmitter();
    child.pid = 7777;
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = () => {
      throw new Error("child.kill should not be used for managed task shutdown");
    };
    let spawned = false;
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      nodeExe: "C:\\node\\node.exe",
      nodeScriptPath: path.join(dir, "work", "inspect-garden-dryrun.mjs"),
      processProvider: async () => spawned ? [
        {
          ProcessId: 7777,
          Name: "node.exe",
          CommandLine: `"C:\\node\\node.exe" "${path.join(dir, "work", "inspect-garden-dryrun.mjs")}"`,
        },
      ] : [],
      spawnFn: () => {
        spawned = true;
        return child;
      },
      killProcessFn: async (pid) => {
        killed.push(pid);
        setImmediate(() => child.emit("exit", null, "SIGTERM"));
      },
      now: () => new Date("2026-06-29T12:00:00.000Z"),
    });

    await runner.startLoop({
      id: "main",
      env: {
        CTOKEN: "ct",
        PC_USER_ID: "2088",
        PC_TOKEN: "pc",
        BABI_TOKEN: "babi",
        OPEN_ID: "open",
      },
    });

    const result = await runner.stop("main");

    assert.equal(result.stopped, true);
    assert.deepEqual(killed, [7777]);
    assert.equal(await readActiveTask(runtimeDir), null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("createAutomationRunner can stop a persisted active task after server restart", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-"));
  const killed = [];
  try {
    const runtimeDir = path.join(dir, "runtime");
    await writeActiveTask(runtimeDir, {
      profileId: "main",
      mode: "loop",
      pid: 8888,
      rootDir: dir,
      statusDir: path.join(runtimeDir, "status", "main"),
      logDir: path.join(runtimeDir, "logs", "main"),
      logPath: path.join(runtimeDir, "logs", "main", "auto.log"),
      startedAt: "2026-06-29T12:00:00.000Z",
    });
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      processProvider: async () => [
        {
          ProcessId: 8888,
          Name: "node.exe",
          CommandLine: `"C:\\node\\node.exe" "${path.join(dir, "work", "inspect-garden-dryrun.mjs")}"`,
        },
      ],
      killProcessFn: async (pid) => killed.push(pid),
    });

    const result = await runner.stop("main");

    assert.equal(result.stopped, true);
    assert.deepEqual(killed, [8888]);
    assert.equal(await readActiveTask(runtimeDir), null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("createAutomationRunner reconciles session-expired status into a stopped runtime", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-"));
  const killed = [];
  try {
    const runtimeDir = path.join(dir, "runtime");
    const statusDir = path.join(runtimeDir, "status", "main");
    await mkdir(statusDir, { recursive: true });
    await writeActiveTask(runtimeDir, {
      profileId: "main",
      mode: "loop",
      pid: 8888,
      rootDir: dir,
      statusDir,
      logDir: path.join(runtimeDir, "logs", "main"),
      logPath: path.join(runtimeDir, "logs", "main", "auto.log"),
      startedAt: "2026-06-29T12:00:00.000Z",
    });
    await writeFile(path.join(statusDir, "garden-status.json"), JSON.stringify({
      summary: {
        automationStopped: {
          stopped: true,
          reason: "session-expired",
          category: "login-state",
          message: "session expired",
          exitCode: 42,
          stoppedAt: "2026-06-30 16:00:00",
        },
      },
    }), "utf8");

    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      processProvider: async () => [
        {
          ProcessId: 8888,
          Name: "node.exe",
          CommandLine: `"C:\\node\\node.exe" "${path.join(dir, "work", "inspect-garden-dryrun.mjs")}"`,
        },
      ],
      killProcessFn: async (pid) => killed.push(pid),
      now: () => new Date("2026-06-30T08:00:00.000Z"),
    });

    const runtime = await runner.runtime();

    assert.equal(runtime.active, null);
    assert.equal(runtime.activeTask.reason, "session-expired");
    assert.deepEqual(killed, [8888]);
    assert.equal(await readActiveTask(runtimeDir), null);
    assert.equal(runtime.lastExit.reason, "session-expired");
    assert.equal(runtime.lastExit.exitCode, 42);
    assert.equal(runtime.lastExit.profileId, "main");
    assert.equal(runtime.lastExit.exitedAt, "2026-06-30T08:00:00.000Z");
    assert.equal((await readLastTaskExit(runtimeDir)).reason, "session-expired");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("createAutomationRunner clears a stale active task when the managed pid is gone", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-"));
  try {
    const runtimeDir = path.join(dir, "runtime");
    await writeActiveTask(runtimeDir, {
      profileId: "main",
      mode: "loop",
      pid: 9999,
      rootDir: dir,
      statusDir: path.join(runtimeDir, "status", "main"),
      logDir: path.join(runtimeDir, "logs", "main"),
      logPath: path.join(runtimeDir, "logs", "main", "auto.log"),
      startedAt: "2026-06-29T12:00:00.000Z",
    });
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      processProvider: async () => [],
      now: () => new Date("2026-06-30T08:00:00.000Z"),
    });

    const runtime = await runner.runtime();

    assert.equal(runtime.active, null);
    assert.equal(runtime.activeTask.reason, "pid-not-found");
    assert.equal(await readActiveTask(runtimeDir), null);
    assert.equal(runtime.lastExit.reason, "pid-not-found");
    assert.equal(runtime.lastExit.profileId, "main");
    assert.equal(runtime.lastExit.exitedAt, "2026-06-30T08:00:00.000Z");
    assert.equal((await readLastTaskExit(runtimeDir)).reason, "pid-not-found");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("createAutomationRunner records session-expired task exits for runtime display", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-"));
  try {
    const runtimeDir = path.join(dir, "runtime");
    const child = new EventEmitter();
    child.pid = 4242;
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = () => {};
    let spawned = false;
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      nodeExe: "C:\\node\\node.exe",
      nodeScriptPath: path.join(dir, "work", "inspect-garden-dryrun.mjs"),
      runScriptPath: path.join(dir, "work", "run-auto-plant.ps1"),
      processProvider: async () => spawned ? [
        {
          ProcessId: 4242,
          Name: "node.exe",
          CommandLine: `"C:\\node\\node.exe" "${path.join(dir, "work", "inspect-garden-dryrun.mjs")}"`,
        },
      ] : [],
      spawnFn: () => {
        spawned = true;
        return child;
      },
      now: () => new Date("2026-06-30T08:00:00.000Z"),
    });

    await runner.startLoop({
      id: "main",
      env: {
        CTOKEN: "ct",
        PC_USER_ID: "2088",
        PC_TOKEN: "pc",
        BABI_TOKEN: "babi",
        OPEN_ID: "open",
      },
    });

    child.emit("exit", 42, null);

    const runtime = await runner.runtime();
    assert.equal(runtime.active, null);
    assert.equal(runtime.lastExit.reason, "session-expired");

    const exit = await waitForLastTaskExit(runtimeDir);
    assert.equal(exit.profileId, "main");
    assert.equal(exit.mode, "loop");
    assert.equal(exit.pid, 4242);
    assert.equal(exit.exitCode, 42);
    assert.equal(exit.reason, "session-expired");
    assert.equal(exit.category, "login-state");
    assert.match(exit.message, /其他设备登录|会话已失效/);
    assert.equal(exit.exitedAt, "2026-06-30T08:00:00.000Z");

    assert.equal(await readActiveTask(runtimeDir), null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

async function waitForLastTaskExit(runtimeDir) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const exit = await readLastTaskExit(runtimeDir);
    if (exit) return exit;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  return await readLastTaskExit(runtimeDir);
}
