// 分阶段优雅停止的专项测试（docs/specs/2026-12-09-graceful-stop/）。
//
// 为什么单独成文件：
//   - `system-process-manager.test.mjs` 已经 600+ 行，再塞三阶段用例会超过 700 行；
//   - 本文件**不 import 夹具/inspect-garden-dryrun.mjs**（只用 process-manager 本体），
//     所以即使 dryrun 正在被别人拆分，这组用例也能独立跑；
//   - 覆盖 spec §5 的三条：软停正常退出 / 在途记录延长软停 / 超时进硬停与强杀，
//     外加 waitForDrain 的边界（0 基础期、探针立刻退出、在途消失后立即结束）。

import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { createAutomationRunner } from "./system/process-manager.mjs";
import { readStopReport, waitForDrain } from "./system/process-manager-helpers.mjs";
import { beginInflight, inflightPath } from "./automation-inflight.mjs";

function makeProfile(id) {
  return {
    id,
    env: {
      CTOKEN: `ct-${id}`,
      PC_USER_ID: `2088-${id}`,
      PC_TOKEN: `pc-${id}`,
      BABI_TOKEN: `babi-${id}`,
      OPEN_ID: `open-${id}`,
    },
    settings: {},
  };
}

function makeStopTestWorker(threadId, pid) {
  const worker = new EventEmitter();
  worker.threadId = threadId;
  worker.pid = pid;
  worker.messages = [];
  worker.terminateCalls = 0;
  worker.postMessage = (message) => worker.messages.push(message);
  worker.terminate = async () => {
    worker.terminateCalls++;
    setImmediate(() => worker.emit("exit", 1));
    return 1;
  };
  return worker;
}

async function makeRunnerDir(prefix) {
  const dir = await mkdtemp(path.join(tmpdir(), prefix));
  return { dir, runtimeDir: path.join(dir, "runtime") };
}

test("waitForDrain returns immediately when the base window is zero and nothing is inflight", async () => {
  const startedAt = Date.now();
  const outcome = await waitForDrain({ probe: async () => false, baseMs: 0, drainMs: 0 });
  assert.equal(outcome.exited, false);
  assert.equal(outcome.extended, false);
  assert.ok(outcome.waitedMs < 50, `应立即返回，实际等了 ${outcome.waitedMs}ms`);
  assert.ok(Date.now() - startedAt < 50);
});

test("waitForDrain stops as soon as the probe reports exit", async () => {
  let calls = 0;
  const outcome = await waitForDrain({
    probe: async () => {
      calls++;
      return calls >= 3;
    },
    baseMs: 5_000,
    drainMs: 5_000,
    pollMs: 5,
  });
  assert.equal(outcome.exited, true);
  assert.ok(outcome.waitedMs < 2_000);
  assert.equal(outcome.extended, false);
});

test("waitForDrain keeps waiting only while a fresh inflight request exists", async () => {
  let fresh = true;
  const startedAt = Date.now();
  const outcome = await waitForDrain({
    probe: async () => false,
    isInflightFresh: async () => fresh,
    baseMs: 10,
    drainMs: 5_000,
    pollMs: 10,
  });
  // fresh 一直为 true → 会等到 drain 上限（这里用一个短上限避免测试变慢）。
  assert.equal(outcome.extended, true);
  assert.ok(Date.now() - startedAt >= 10);

  fresh = false;
  const quick = await waitForDrain({
    probe: async () => false,
    isInflightFresh: async () => fresh,
    baseMs: 10,
    drainMs: 5_000,
    pollMs: 10,
  });
  assert.equal(quick.exited, false);
  assert.equal(quick.extended, false);
  assert.ok(quick.waitedMs < 2_000);
});

test("graceful stop exits inside the soft phase without sending the hard signal or killing", async () => {
  const { dir, runtimeDir } = await makeRunnerDir("xjskp-runner-soft-phase-");
  try {
    const worker = makeStopTestWorker(31, 9310);
    worker.postMessage = () => {
      throw new Error("软停期不允许发送硬停信号");
    };
    const phaseLogs = [];
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      workerFactory: () => worker,
      processProvider: async () => [],
      gracefulStopMs: 5_000,
      gracefulStopHardMs: 5_000,
      stopPhaseLogger: (payload) => phaseLogs.push(payload),
      now: () => new Date("2026-07-26T00:00:00.000Z"),
    });

    await runner.startLoop(makeProfile("main"));
    // 子进程在软停期内自己退出（模拟「做完当前动作后停」）。
    const exitTimer = setTimeout(() => worker.emit("exit", 0), 30);
    const stopped = await runner.stop("main");
    clearTimeout(exitTimer);

    assert.equal(stopped.reason, "user-stopped");
    assert.equal(worker.terminateCalls, 0, "软停成功时不许强杀");
    assert.deepEqual(stopped.stopPhases.map((phase) => phase.phase), ["graceful"]);
    assert.equal(stopped.stopPhases[0].exited, true);
    assert.ok(stopped.stopPhases[0].waitedMs < 3_000, "正常退出不该等满软停基础期");

    const report = await readStopReport(runtimeDir);
    assert.equal(report.scope, "profile");
    assert.equal(report.trigger, "user");
    assert.equal(report.timedOut, false);
    assert.equal(report.forced, false);
    assert.deepEqual(report.profiles[0].stopPhases.map((phase) => phase.phase), ["graceful"]);
    assert.deepEqual(phaseLogs.filter((log) => log.step === "stopPhase").map((log) => log.phase), ["graceful"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a fresh in-flight request extends the soft drain, then hard stop and kill follow", async () => {
  const { dir, runtimeDir } = await makeRunnerDir("xjskp-runner-inflight-drain-");
  try {
    const worker = makeStopTestWorker(32, 9320);
    const phaseLogs = [];
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      workerFactory: () => worker,
      processProvider: async () => [],
      gracefulStopMs: 40,
      gracefulStopDrainMs: 300,
      gracefulStopHardMs: 20,
      stopPhaseLogger: (payload) => phaseLogs.push(payload),
      now: () => new Date("2026-07-26T00:00:00.000Z"),
    });

    await runner.startLoop(makeProfile("main"));
    // 模拟「请求已发出、回包还没回来」：写一条新鲜的在途记录。
    await beginInflight(inflightPath(runtimeDir, "main"), {
      profileId: "main",
      iface: "gs.orderTeam.submitOrder",
      arg: { orderId: 1 },
      pid: 9320,
    });

    const stopped = await runner.stop("main");

    assert.deepEqual(
      stopped.stopPhases.map((phase) => phase.phase),
      ["graceful", "hard", "killed"],
    );
    assert.equal(stopped.stopPhases[0].extended, true, "有在途请求时必须延长软停等待");
    assert.ok(stopped.stopPhases[0].waitedMs >= 250, "延长时间应接近 drain 上限");
    assert.equal(stopped.stopPhases[1].exited, false);
    assert.equal(worker.messages.length, 1, "硬停期只发一次中断信号");
    assert.equal(worker.messages[0].mode, "hard");
    assert.equal(worker.terminateCalls, 1);

    const report = await readStopReport(runtimeDir);
    assert.equal(report.forced, true);
    assert.deepEqual(
      report.profiles[0].stopPhases.map((phase) => phase.phase),
      ["graceful", "hard", "killed"],
    );
    assert.deepEqual(
      phaseLogs.filter((log) => log.step === "stopPhase").map((log) => log.phase),
      ["graceful", "hard", "killed"],
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("shutdown stop report is marked with the shutdown trigger", async () => {
  const { dir, runtimeDir } = await makeRunnerDir("xjskp-runner-shutdown-report-");
  try {
    const worker = makeStopTestWorker(33, 9330);
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      workerFactory: () => worker,
      processProvider: async () => [],
      gracefulStopMs: 20,
      gracefulStopHardMs: 20,
      stopPhaseLogger: () => {},
      now: () => new Date("2026-07-26T00:00:00.000Z"),
    });

    await runner.startLoop(makeProfile("main"));
    await runner.shutdown();

    const report = await readStopReport(runtimeDir);
    assert.equal(report.scope, "all");
    assert.equal(report.trigger, "shutdown");
    assert.equal(report.profiles[0].reason, "system-shutdown");
    assert.ok(report.profiles[0].stopPhases.length >= 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
