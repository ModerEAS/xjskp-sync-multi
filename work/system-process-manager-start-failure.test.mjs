import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { createAutomationRunner } from "./system/process-manager.mjs";
import { readActiveTask } from "./system/runtime-lock.mjs";
import { createProfileStartCoordination } from "./system/profile-start-coordination.mjs";

// 回归背景：9905 账号「停止后再点启动循环」时，服务端曾出现
// desired=stopped/blocked 的同时仍有执行实例在跑，随后每次启动都被
// ACTIVE_AUTOMATION_RUNNING 拒绝（控制台「启动循环」按钮一直是灰的，点不动）。
// 这里锁定修复：启动失败必须收尾，不能把已拉起的实例留在后台占位。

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

class FakeWorker extends EventEmitter {
  constructor(threadId, { ready = true } = {}) {
    super();
    this.threadId = threadId;
    this.pid = process.pid;
    this.messages = [];
    this.terminated = false;
    this.ready = ready;
  }

  postMessage(message) {
    this.messages.push(message);
  }

  becomeReady() {
    this.emit("message", {
      type: "automationReady",
      readyAt: new Date().toISOString(),
      step: "automationReady",
    });
  }

  async terminate() {
    if (this.terminated) return 1;
    this.terminated = true;
    setImmediate(() => this.emit("exit", 1));
    return 1;
  }
}

async function waitFor(predicate, { attempts = 80, delayMs = 5 } = {}) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (await predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  return false;
}

test("启动确认超时会停掉已拉起的 worker，且不留下阻塞后续启动的占位", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-startup-abort-"));
  const runtimeDir = path.join(dir, "runtime");
  try {
    const workers = [];
    const runner = createAutomationRunner({
      rootDir: dir,
      runtimeDir,
      startupConfirmMs: 25,
      processProvider: async () => [],
      workerFactory: () => {
        // 第一个 worker 永远不就绪（模拟启动确认超时），第二个正常就绪。
        const worker = new FakeWorker(workers.length + 1, { ready: workers.length > 0 });
        workers.push(worker);
        if (worker.ready) setImmediate(() => worker.becomeReady());
        return worker;
      },
    });

    await assert.rejects(
      runner.startLoop(makeProfile("main")),
      (error) => error.code === "AUTOMATION_START_FAILED",
    );

    // 失败实例必须被停掉，而不是留在后台继续跑。
    assert.equal(workers[0].terminated, true);
    assert.equal(
      await waitFor(async () => (await readActiveTask(runtimeDir, "main")) === null),
      true,
      "启动失败后不应残留 active-task 登记",
    );
    const afterFailure = await runner.runtime();
    assert.deepEqual(afterFailure.activeByProfile, {});
    assert.equal(afterFailure.active, null);

    // 关键回归点：第二次启动不能被 ACTIVE_AUTOMATION_RUNNING 拒绝。
    const started = await runner.startLoop(makeProfile("main"));
    assert.equal(started.profileId, "main");
    assert.equal(started.startupState, "ready");

    workers[1].emit("exit", 0);
    await waitFor(async () => (await runner.runtime()).active === null);
  } finally {
    // finalize 的异步写可能还在收尾，清理失败不应掩盖真正的断言结果。
    await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 25 }).catch(() => {});
  }
});

test("启动确认失败的协调层会中止已启动实例，并把 desired 收敛为 stopped/blocked", async () => {
  let record = {
    version: 1,
    profileId: "main",
    mode: "loop",
    desiredState: "running",
    restartAttempt: 0,
    recoveryStatus: null,
    nextRetryAt: null,
    lastReason: null,
    updatedAt: "2026-01-01T00:00:00.000Z",
    settingsEpoch: "epoch-1",
  };
  let abortCalls = 0;
  const desiredRunStore = {
    async readForProtocol() {
      return { ...record };
    },
    async writeForProtocol(profileId, patch = {}) {
      record = { ...record, ...patch, mode: "loop", updatedAt: new Date(Date.now() + 1).toISOString() };
      return { ...record };
    },
    async conditionalWriteForProtocol(profileId, options = {}) {
      record = {
        ...record,
        ...(options.patch || {}),
        mode: "loop",
        updatedAt: new Date(Date.now() + 1).toISOString(),
      };
      return { matched: true, record: { ...record } };
    },
  };
  const coordination = createProfileStartCoordination({
    runCanonical: async (_key, operation) => await operation(),
    profileStore: {
      async readSettingsStateForProtocol() {
        return {
          profile: { id: "main", label: "主号" },
          snapshot: {
            settings: {},
            settingsEpoch: "epoch-1",
            settingsRevision: 0,
            settingsKeyRevisions: {},
          },
        };
      },
    },
    runtimeSettingsStore: { async reconcileVersionedForProtocol() {} },
    desiredRunStore,
    canonicalMigration: { async reconcile() { return { status: "clear" }; } },
    loadExecutableProfile: async () => ({ env: {} }),
    runner: {
      async beginAutomationAlreadyCoordinated(profile) {
        return {
          active: { profileId: profile.id },
          async confirmStartup() {
            throw Object.assign(new Error("启动失败：worker 未完成启动确认，请稍后刷新状态。"), {
              code: "AUTOMATION_START_FAILED",
              reason: "startup-not-ready",
            });
          },
          async abortStart() {
            abortCalls += 1;
          },
          async waitForExit() {
            return {};
          },
        };
      },
    },
    now: () => new Date("2026-01-01T00:00:10.000Z"),
  });

  await assert.rejects(
    coordination.startManualLoop("main"),
    (error) => error.code === "AUTOMATION_START_FAILED",
  );

  assert.equal(abortCalls, 1, "启动确认失败必须中止已启动的执行实例");
  assert.equal(record.desiredState, "stopped");
  assert.equal(record.recoveryStatus, "blocked");
  assert.equal(record.lastReason, "startup-not-ready");
});
