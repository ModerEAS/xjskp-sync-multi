# 多账号运行时安全一期实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 修复多账号启动竞态、本地控制台写请求与路径安全、账号并发写入丢失，并将珍珠雇佣卡保留量改为每账号配置且默认 `100`。

**Architecture:** 使用两个小型边界模块分别处理启动准入和本地 HTTP 请求防护；账号持久化继续保留在 `profile-store.mjs`，但用账号级队列包住完整读取—修改—写入。珍珠纯决策函数只接收标准化参数，控制台和 Worker 通过现有账号设置通路传递该值。

**Tech Stack:** Node.js 22、ES modules、`node:test`、原生 HTTP、Worker Threads、原生浏览器 JavaScript、PowerShell 便携打包脚本。

## Global Constraints

- 冻结规格：`docs/specs/2026-07-20-runtime-safety-phase1/spec.md`，`Status: Frozen`。
- 只修改 `xjskp-sync-multi-next`；不得修改 `xjskp-sync-multi`、`xjskp-auto-system` 或客户端事实产物。
- 本地服务器继续只绑定 `127.0.0.1`，不开放局域网或远程访问。
- 珍珠雇佣卡保留量按账号保存，默认值必须是 `100`，允许 `0` 到 `Number.MAX_SAFE_INTEGER` 的整数。
- 不新增第三方依赖，不升级依赖，不输出凭据、Cookie、游戏 Token 或本地安全令牌。
- 不实施 WebSocket、日志保留、轮询、WMI、DPAPI、土地批量动作或主状态模型重构。
- 每次只执行一个 Task；每个生产改动前必须先看到对应测试以预期原因失败。
- 工作区已有用户修改；只暂存当前 Task 明确列出的文件，不清理、不覆盖其他修改。
- 每个 Task 完成后更新 `progress.md`、`acceptance.md`，出现新风险时更新 `notes.md`。

## 文件结构

| 文件 | 职责 |
| --- | --- |
| `work/system/start-admission.mjs` | 串行执行启动准入检查，维护启动中账号集合，产生可幂等释放的预占句柄。 |
| `work/system/local-request-guard.mjs` | 生成本地会话令牌，校验 Host/Origin/Content-Type/令牌，限制和解析 JSON 请求体。 |
| `work/system/process-manager.mjs` | 把启动准入接入现有 Worker/进程生命周期，并清理登记失败后的执行句柄。 |
| `work/system/server.mjs` | 接入本地请求防护、会话接口、API 参数校验和运行时设置写队列。 |
| `work/system/status-store.mjs` | 对日志文件名和最终读取路径做防御性校验。 |
| `work/system/profile-store.mjs` | 标准化账号设置，按账号串行持久化，唯一临时文件原子替换。 |
| `work/pearl-state.mjs` | 使用调用方传入的雇佣卡保留量生成纯动作列表。 |
| `work/inspect-garden-dryrun.mjs` | 从账号运行时设置取得保留量，传给珍珠动作并写入状态说明。 |
| `work/system/public/app.js` | 获取本地会话令牌、保护写请求、编辑每账号珍珠保留量。 |

---

### Task 1：启动准入与并发上限

**Files:**
- Create: `work/system/start-admission.mjs`
- Create: `work/system-start-admission.test.mjs`
- Modify: `work/system/process-manager.mjs:125-202,332-360,486-515`
- Modify: `work/system-process-manager.test.mjs`
- Modify: `docs/specs/2026-07-20-runtime-safety-phase1/progress.md`
- Modify: `docs/specs/2026-07-20-runtime-safety-phase1/acceptance.md`

**Interfaces:**
- Consumes: `profileId: string`、`maxParallelTasks: number`、`readRunningProfileIds(): Promise<Iterable<string>>`。
- Produces: `createStartAdmission({ maxParallelTasks }).reserve(profileId, readRunningProfileIds)`，成功时返回 `{ release(): void }`；冲突时抛出带现有错误码的异常。

- [ ] **Step 1: 为独立启动准入模块写失败测试**

创建 `work/system-start-admission.test.mjs`：

```js
import test from "node:test";
import assert from "node:assert/strict";

import { createStartAdmission } from "./system/start-admission.mjs";

test("start admission rejects a profile while the same profile is starting", async () => {
  const admission = createStartAdmission({ maxParallelTasks: 3 });
  const reservation = await admission.reserve("main", async () => []);

  await assert.rejects(
    () => admission.reserve("main", async () => []),
    (err) => err.code === "ACTIVE_AUTOMATION_RUNNING",
  );

  reservation.release();
});

test("start admission counts reservations toward the parallel limit", async () => {
  const admission = createStartAdmission({ maxParallelTasks: 1 });
  const reservation = await admission.reserve("main", async () => []);

  await assert.rejects(
    () => admission.reserve("alt", async () => []),
    (err) => err.code === "MAX_PARALLEL_TASKS_REACHED"
      && err.runningCount === 1
      && err.maxParallelTasks === 1,
  );

  reservation.release();
});

test("start admission release is idempotent and permits a later start", async () => {
  const admission = createStartAdmission({ maxParallelTasks: 1 });
  const reservation = await admission.reserve("main", async () => []);
  reservation.release();
  reservation.release();

  const next = await admission.reserve("alt", async () => []);
  next.release();
});
```

- [ ] **Step 2: 运行测试并确认缺少模块而失败**

Run: `node --test work/system-start-admission.test.mjs`

Expected: FAIL，错误包含 `ERR_MODULE_NOT_FOUND` 和 `start-admission.mjs`。

- [ ] **Step 3: 实现最小启动准入模块**

创建 `work/system/start-admission.mjs`：

```js
export function createStartAdmission(options = {}) {
  const maxParallelTasks = Math.max(1, Number(options.maxParallelTasks) || 1);
  const startingProfiles = new Set();
  let tail = Promise.resolve();

  function enqueue(operation) {
    const current = tail.catch(() => {}).then(operation);
    tail = current.then(() => undefined, () => undefined);
    return current;
  }

  async function reserve(profileId, readRunningProfileIds) {
    const id = String(profileId || "");
    return await enqueue(async () => {
      const runningProfiles = new Set(await readRunningProfileIds());
      if (runningProfiles.has(id) || startingProfiles.has(id)) {
        const err = new Error(`Automation is already running for ${id}`);
        err.code = "ACTIVE_AUTOMATION_RUNNING";
        throw err;
      }

      const occupiedProfiles = new Set([...runningProfiles, ...startingProfiles]);
      if (occupiedProfiles.size >= maxParallelTasks) {
        const err = new Error(`Maximum parallel automation tasks reached (${maxParallelTasks})`);
        err.code = "MAX_PARALLEL_TASKS_REACHED";
        err.runningCount = occupiedProfiles.size;
        err.maxParallelTasks = maxParallelTasks;
        throw err;
      }

      startingProfiles.add(id);
      let released = false;
      return {
        release() {
          if (released) return;
          released = true;
          startingProfiles.delete(id);
        },
      };
    });
  }

  return { reserve };
}
```

- [ ] **Step 4: 确认独立准入测试通过**

Run: `node --test work/system-start-admission.test.mjs`

Expected: 3 tests、3 pass、0 fail。

- [ ] **Step 5: 为 Runner 并发竞态和登记失败清理写失败测试**

在 `work/system-process-manager.test.mjs` 增加三个回归测试：

```js
test("createAutomationRunner admits only one concurrent start for the same profile", async () => {
  const fixture = await createConcurrentWorkerRunner({ maxParallelTasks: 3 });
  try {
    const results = await Promise.allSettled([
      fixture.runner.startLoop(makeProfile("main")),
      fixture.runner.startLoop(makeProfile("main")),
    ]);
    assert.equal(results.filter((item) => item.status === "fulfilled").length, 1);
    assert.equal(results.filter((item) => item.status === "rejected").length, 1);
    assert.equal(fixture.workers.length, 1);
  } finally {
    await fixture.close();
  }
});

test("createAutomationRunner enforces maxParallelTasks across concurrent starts", async () => {
  const fixture = await createConcurrentWorkerRunner({ maxParallelTasks: 1 });
  try {
    const results = await Promise.allSettled([
      fixture.runner.startLoop(makeProfile("main")),
      fixture.runner.startLoop(makeProfile("alt")),
    ]);
    assert.equal(results.filter((item) => item.status === "fulfilled").length, 1);
    assert.equal(results.filter((item) => item.status === "rejected").length, 1);
    assert.equal(fixture.workers.length, 1);
  } finally {
    await fixture.close();
  }
});

test("createAutomationRunner terminates an execution handle when active-task persistence fails", async () => {
  const fixture = await createConcurrentWorkerRunner({
    writeActiveTaskFn: async () => {
      throw Object.assign(new Error("lock write failed"), { code: "EIO" });
    },
  });
  try {
    await assert.rejects(() => fixture.runner.startLoop(makeProfile("main")), /lock write failed/);
    assert.equal(fixture.workers.length, 1);
    assert.equal(fixture.workers[0].terminated, true);
  } finally {
    await fixture.close();
  }
});

async function createConcurrentWorkerRunner(options = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-runner-race-"));
  const workers = [];
  class FakeWorker extends EventEmitter {
    constructor() {
      super();
      this.threadId = workers.length + 1;
      this.pid = process.pid;
      this.terminated = false;
    }
    async terminate() {
      if (this.terminated) return 1;
      this.terminated = true;
      setImmediate(() => this.emit("exit", 1));
      return 1;
    }
  }
  const runner = createAutomationRunner({
    rootDir: dir,
    runtimeDir: path.join(dir, "runtime"),
    startupConfirmMs: 0,
    maxParallelTasks: options.maxParallelTasks ?? 3,
    processProvider: async () => [],
    writeActiveTaskFn: options.writeActiveTaskFn,
    workerFactory: () => {
      const worker = new FakeWorker();
      workers.push(worker);
      return worker;
    },
  });
  return {
    runner,
    workers,
    async close() {
      await runner.stop(null).catch(() => {});
      for (const worker of workers) await worker.terminate();
      await rm(dir, { recursive: true, force: true });
    },
  };
}
```

该夹具只使用临时目录、空进程快照和假 Worker，不连接网络或读取真实账号。测试文件现有 imports 中补入 `EventEmitter`、`mkdtemp`、`rm`、`tmpdir` 和 `path` 中尚未导入的成员。

- [ ] **Step 6: 运行 Runner 测试并确认竞态复现**

Run: `node --test work/system-process-manager.test.mjs`

Expected: 新增的两个并发测试显示两个启动都成功；登记失败清理测试显示 `terminated` 不是 `true`。

- [ ] **Step 7: 把准入和失败清理接入 Runner**

在 `process-manager.mjs` 导入并初始化：

```js
import { createStartAdmission } from "./start-admission.mjs";

const startAdmission = createStartAdmission({ maxParallelTasks });
```

将 `startLoop` 和 `runOnce` 改成持有可释放预占：

```js
async function startLoop(profile) {
  const processes = await processProvider();
  const reservation = await reserveStart(profile.id, processes);
  try {
    const stoppedLegacyProcesses = await stopLegacyProcesses(processes);
    const run = await spawnAutomation(profile, "loop");
    const confirmed = await confirmStartup(run);
    return {
      ...confirmed,
      ...(stoppedLegacyProcesses.length ? { stoppedLegacyProcesses } : {}),
    };
  } finally {
    reservation.release();
  }
}

async function runOnce(profile, mode) {
  const processes = await processProvider();
  const reservation = await reserveStart(profile.id, processes);
  let run = null;
  try {
    await stopLegacyProcesses(processes);
    run = await spawnAutomation(profile, mode);
  } finally {
    reservation.release();
  }
  return await waitForExit(run);
}
```

把原 `assertCanStart` 的持久化状态清理和运行集合收集改为 `reserveStart` 的回调，并由 `startAdmission` 统一产生冲突错误：

```js
async function reserveStart(profileId, processes) {
  return await startAdmission.reserve(profileId, async () => {
    const statuses = await getPersistedActiveStatuses(processes);
    const sameProfile = statuses.find((status) => status.task?.profileId === profileId);
    if (sameProfile?.exists && !sameProfile.healthy) {
      await safeClearActiveTask(profileId, sameProfile.task);
    }
    const runningProfiles = new Set(
      statuses.filter((status) => status.healthy).map((status) => status.task.profileId),
    );
    for (const id of activeRuns.keys()) runningProfiles.add(id);
    return runningProfiles;
  });
}
```

在 `spawnAutomation` 的运行锁写入处加入失败清理：

```js
activeRuns.set(profileId, run);
try {
  await writeActiveTaskFn(runtimeDir, buildActiveTaskRecord(run));
} catch (err) {
  activeRuns.delete(profileId);
  run.stopOverride = {
    reason: "startup-persistence-failed",
    category: "runtime",
    message: "启动任务登记失败，已停止未登记的执行实例。",
  };
  await stopActiveRun(run, run.stopOverride).catch(() => {});
  await run.logWriter?.settle?.();
  throw err;
}
return run;
```

若当前代码没有 `writeActiveTaskFn` 注入点，在 Runner options 中增加 `const writeActiveTaskFn = options.writeActiveTaskFn || writeActiveTask`，并只在该处使用它。

- [ ] **Step 8: 运行 Task 1 全部测试**

Run: `node --test work/system-start-admission.test.mjs work/system-process-manager.test.mjs`

Expected: 所有测试通过，0 fail；新增竞态测试分别只有一个成功结果和一个 Worker。

- [ ] **Step 9: 更新验收记录并提交 Task 1**

将 A1、A2、A3 更新为“已验证”，在 `progress.md` 记录红绿命令和结果。

```powershell
git add -- work/system/start-admission.mjs work/system-start-admission.test.mjs work/system/process-manager.mjs work/system-process-manager.test.mjs docs/specs/2026-07-20-runtime-safety-phase1/progress.md docs/specs/2026-07-20-runtime-safety-phase1/acceptance.md
git commit -m "fix(runtime): serialize multi-account start admission"
```

---

### Task 2：本地请求防护与路径安全

**Files:**
- Create: `work/system/local-request-guard.mjs`
- Create: `work/system-local-request-guard.test.mjs`
- Modify: `work/system/server.mjs:26-185,252-280,537-600,633-639`
- Modify: `work/system/status-store.mjs:110-188`
- Modify: `work/system-server.test.mjs`
- Modify: `work/system-status-store.test.mjs`
- Modify: `work/system/public/app.js:1248-1264`
- Modify: `work/system-public-app.test.mjs`
- Modify: `docs/specs/2026-07-20-runtime-safety-phase1/progress.md`
- Modify: `docs/specs/2026-07-20-runtime-safety-phase1/acceptance.md`

**Interfaces:**
- Produces: `createLocalRequestGuard({ token?, maxBodyBytes? })`，返回 `token`、`assertLocalHost(req, port)`、`assertMutation(req, port)`、`readJsonBody(req)`。
- Produces: `isSafeLogName(name): boolean` 和受根目录约束的 `readLogFile(logDir, name)`。
- Consumes: 浏览器写请求头 `x-xjskp-session-token`。

- [ ] **Step 1: 为请求防护模块写失败测试**

创建 `work/system-local-request-guard.test.mjs`，使用最小 `Readable` 请求对象覆盖：

```js
import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";

import { createLocalRequestGuard } from "./system/local-request-guard.mjs";

function request({ host = "127.0.0.1:43722", origin, contentType = "application/json", token, body = "{}" } = {}) {
  const req = Readable.from([Buffer.from(body)]);
  req.headers = {
    host,
    ...(origin ? { origin } : {}),
    ...(contentType ? { "content-type": contentType } : {}),
    ...(token ? { "x-xjskp-session-token": token } : {}),
  };
  return req;
}

test("local request guard accepts a valid local JSON mutation", async () => {
  const guard = createLocalRequestGuard({ token: "fixed-token" });
  const req = request({ origin: "http://127.0.0.1:43722", token: "fixed-token" });
  guard.assertMutation(req, 43722);
  assert.deepEqual(await guard.readJsonBody(req), {});
});

test("local request guard rejects a cross-site origin", () => {
  const guard = createLocalRequestGuard({ token: "fixed-token" });
  assert.throws(
    () => guard.assertMutation(request({ origin: "https://attacker.example", token: "fixed-token" }), 43722),
    (err) => err.statusCode === 403 && err.code === "LOCAL_REQUEST_FORBIDDEN",
  );
});

test("local request guard rejects form posts without a session token", () => {
  const guard = createLocalRequestGuard({ token: "fixed-token" });
  assert.throws(
    () => guard.assertMutation(request({ contentType: "application/x-www-form-urlencoded", token: null }), 43722),
    (err) => err.statusCode === 415 && err.code === "JSON_CONTENT_TYPE_REQUIRED",
  );
});

test("local request guard rejects bodies larger than 256 KiB", async () => {
  const guard = createLocalRequestGuard({ token: "fixed-token", maxBodyBytes: 256 * 1024 });
  const req = request({ token: "fixed-token", body: "x".repeat(256 * 1024 + 1) });
  await assert.rejects(
    () => guard.readJsonBody(req),
    (err) => err.statusCode === 413 && err.code === "REQUEST_BODY_TOO_LARGE",
  );
});

test("local request guard reports malformed JSON as a 400", async () => {
  const guard = createLocalRequestGuard({ token: "fixed-token" });
  const req = request({ token: "fixed-token", body: "{" });
  await assert.rejects(
    () => guard.readJsonBody(req),
    (err) => err.statusCode === 400 && err.code === "INVALID_JSON_BODY",
  );
});
```

- [ ] **Step 2: 运行防护模块测试并确认缺少模块而失败**

Run: `node --test work/system-local-request-guard.test.mjs`

Expected: FAIL，错误包含 `ERR_MODULE_NOT_FOUND`。

- [ ] **Step 3: 实现请求防护模块**

创建 `work/system/local-request-guard.mjs`，实现以下公开行为：

```js
import crypto from "node:crypto";

const DEFAULT_MAX_BODY_BYTES = 256 * 1024;
export const LOCAL_SESSION_HEADER = "x-xjskp-session-token";

export function createLocalRequestGuard(options = {}) {
  const token = String(options.token || crypto.randomBytes(32).toString("base64url"));
  const maxBodyBytes = Number(options.maxBodyBytes) || DEFAULT_MAX_BODY_BYTES;

  function assertLocalHost(req, port) {
    const host = String(req.headers.host || "").toLowerCase();
    const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
    if (!allowedHosts.has(host)) throw httpError(403, "LOCAL_REQUEST_FORBIDDEN", "Only the local console origin is allowed");
    return host;
  }

  function assertMutation(req, port) {
    const host = assertLocalHost(req, port);
    const origin = String(req.headers.origin || "");
    if (origin && origin !== `http://${host}`) {
      throw httpError(403, "LOCAL_REQUEST_FORBIDDEN", "Cross-site requests are not allowed");
    }
    if (!/^application\/json(?:\s*;|$)/i.test(String(req.headers["content-type"] || ""))) {
      throw httpError(415, "JSON_CONTENT_TYPE_REQUIRED", "Write requests must use application/json");
    }
    const provided = String(req.headers[LOCAL_SESSION_HEADER] || "");
    const expectedBuffer = Buffer.from(token);
    const providedBuffer = Buffer.from(provided);
    if (providedBuffer.length !== expectedBuffer.length || !crypto.timingSafeEqual(providedBuffer, expectedBuffer)) {
      throw httpError(403, "LOCAL_SESSION_TOKEN_INVALID", "Local session token is missing or invalid");
    }
  }

  async function readJsonBody(req) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > maxBodyBytes) throw httpError(413, "REQUEST_BODY_TOO_LARGE", "Request body exceeds 256 KiB");
      chunks.push(chunk);
    }
    const raw = Buffer.concat(chunks).toString("utf8").trim();
    if (!raw) return {};
    try {
      return JSON.parse(raw);
    } catch {
      throw httpError(400, "INVALID_JSON_BODY", "Request body is not valid JSON");
    }
  }

  return { token, assertLocalHost, assertMutation, readJsonBody };
}

function httpError(statusCode, code, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}
```

- [ ] **Step 4: 确认请求防护模块测试通过**

Run: `node --test work/system-local-request-guard.test.mjs`

Expected: 5 tests、5 pass、0 fail。

- [ ] **Step 5: 为服务器会话、防跨站和路径穿越写失败测试**

在 `work/system-server.test.mjs` 增加测试，服务器使用固定令牌 `test-local-token`：

```js
test("system API rejects cross-site mutations before invoking the runner", async () => {
  const fixture = await createGuardedServerFixture({ localRequestToken: "test-local-token" });
  try {
    const rsp = await fetch(`${fixture.base}/api/system/stop`, {
      method: "POST",
      headers: {
        origin: "https://attacker.example",
        "content-type": "application/json",
        "x-xjskp-session-token": "test-local-token",
      },
      body: "{}",
    });
    assert.equal(rsp.status, 403);
    assert.equal(fixture.stopCalls.length, 0);
  } finally {
    await fixture.close();
  }
});

test("system API rejects encoded profile ids and traversal log names", async () => {
  const fixture = await createGuardedServerFixture({ localRequestToken: "test-local-token" });
  try {
    const statusRsp = await fetch(`${fixture.base}/api/profiles/..%2Faccounts/status`);
    assert.equal(statusRsp.status, 400);
    const logRsp = await fetch(`${fixture.base}/api/profiles/main/logs?name=${encodeURIComponent("auto-plant-/../../../outside.log")}`);
    assert.equal(logRsp.status, 400);
  } finally {
    await fixture.close();
  }
});

async function createGuardedServerFixture(options = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-guarded-server-"));
  const stopCalls = [];
  const profileStore = {
    listProfiles: async () => [],
    getProfile: async (id) => ({ id, hasCredentials: false, settings: {} }),
    loadProfileEnv: async () => ({}),
  };
  const runner = {
    runtime: async () => ({ activeTasks: [], activeByProfile: {}, runningCount: 0, legacyProcesses: [] }),
    startLoop: async () => ({ profileId: "main" }),
    runOnce: async () => ({ exitCode: 0 }),
    stop: async (profileId = null) => {
      stopCalls.push(profileId);
      return { stopped: true };
    },
    stopLegacy: async () => ({ stopped: false }),
  };
  const server = createSystemServer({
    rootDir: dir,
    runtimeDir: path.join(dir, "runtime"),
    profileStore,
    runner,
    localRequestToken: options.localRequestToken,
    legacyMigrator: {
      inspect: async () => ({ complete: false }),
      migrate: async () => ({ migrated: false }),
    },
  });
  await server.listen(0);
  return {
    base: `http://127.0.0.1:${server.port}`,
    stopCalls,
    async close() {
      await server.close().catch(() => {});
      await rm(dir, { recursive: true, force: true });
    },
  };
}
```

在 `work/system-status-store.test.mjs` 导入 `readLogFile` 并增加：

```js
test("readLogFile rejects a name that resolves outside the log directory", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-log-path-"));
  try {
    await assert.rejects(
      () => readLogFile(path.join(dir, "logs", "main"), "auto-plant-/../../../outside.log"),
      (err) => err.code === "INVALID_PATH_PARAMETER" && err.statusCode === 400,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
```

- [ ] **Step 6: 运行服务端和日志测试并确认当前行为失败**

Run: `node --test work/system-server.test.mjs work/system-status-store.test.mjs`

Expected: 跨站停止当前返回 200；编码账号路径或穿越日志名没有返回规定的 400。

- [ ] **Step 7: 接入服务器防护和严格路径校验**

在 `createSystemServer` 内初始化：

```js
const requestGuard = createLocalRequestGuard({
  token: options.localRequestToken,
  maxBodyBytes: options.maxBodyBytes,
});
```

`handleApi` 开头执行：

```js
requestGuard.assertLocalHost(req, port);
if (req.method === "GET" && url.pathname === "/api/session") {
  sendJson(res, 200, { token: requestGuard.token });
  return;
}
if (req.method === "POST") requestGuard.assertMutation(req, port);
```

所有原 `readJsonBody(req)` 调用改为 `requestGuard.readJsonBody(req)`，删除 `server.mjs` 内旧的无限制 `readJsonBody`。

解析账号路由时使用严格函数：

```js
function decodeProfileId(value) {
  let decoded;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    throw invalidPathParameter("Invalid profile id encoding");
  }
  if (!/^[A-Za-z0-9_-]+$/.test(decoded)) {
    throw invalidPathParameter("Invalid profile id");
  }
  return decoded;
}

function invalidPathParameter(message) {
  const err = new Error(message);
  err.statusCode = 400;
  err.code = "INVALID_PATH_PARAMETER";
  return err;
}
```

让 `isSafeLogName` 从 `status-store.mjs` 导出并收紧：

```js
export function isSafeLogName(value) {
  return /^auto-plant-[A-Za-z0-9_.-]+\.log(?:\.gz)?$/i.test(String(value || ""));
}

function resolveWithin(rootDir, name) {
  const root = path.resolve(rootDir);
  const candidate = path.resolve(root, name);
  const relative = path.relative(root, candidate);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    const err = new Error("Invalid path parameter");
    err.code = "INVALID_PATH_PARAMETER";
    err.statusCode = 400;
    throw err;
  }
  return candidate;
}
```

`readLogFile` 先执行 `isSafeLogName(name)`，再使用 `resolveWithin(logDir, name)`。`server.mjs` 的 API 和 `/artifacts` 都使用导入的 `isSafeLogName`，账号 ID 都使用同一严格正则。

`server.mjs` 增加通用根目录约束，并用于 `serveStatic`、状态目录和 artifact 目录：

```js
function resolveWithinRoot(rootDir, ...segments) {
  const root = path.resolve(rootDir);
  const candidate = path.resolve(root, ...segments);
  const relative = path.relative(root, candidate);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw invalidPathParameter("Resolved path escapes its configured root");
  }
  return candidate;
}
```

静态 URL 的 `decodeURIComponent` 失败转成 `INVALID_PATH_PARAMETER` 400；不再使用字符串 `startsWith(publicDir)` 判断目录边界。

- [ ] **Step 8: 更新浏览器 API 封装以携带令牌并只重试一次**

在 `app.js` 增加模块级状态和函数：

```js
let localSessionToken = null;

async function getLocalSessionToken(force = false) {
  if (localSessionToken && !force) return localSessionToken;
  const rsp = await fetch("/api/session", { cache: "no-store" });
  const data = await rsp.json();
  if (!rsp.ok || !data.token) throw new Error(data.message || "无法建立本地控制台会话");
  localSessionToken = data.token;
  return localSessionToken;
}

async function api(path, options = {}, attempt = 0) {
  const method = options.method || "GET";
  const init = { method, headers: {} };
  if (method !== "GET") {
    init.headers["x-xjskp-session-token"] = await getLocalSessionToken();
    init.headers["content-type"] = "application/json";
    init.body = JSON.stringify(options.body ?? {});
  }
  const rsp = await fetch(path, init);
  const text = await rsp.text();
  const data = text ? JSON.parse(text) : {};
  if (rsp.status === 403 && data.error === "LOCAL_SESSION_TOKEN_INVALID" && attempt === 0) {
    await getLocalSessionToken(true);
    return await api(path, options, 1);
  }
  if (!rsp.ok) {
    const err = new Error(data.message || data.error || `HTTP ${rsp.status}`);
    err.status = rsp.status;
    err.data = data;
    throw err;
  }
  return data;
}
```

更新 `work/system-public-app.test.mjs`，断言存在 `/api/session`、`x-xjskp-session-token`、`attempt === 0`，并断言没有无限循环形式。

- [ ] **Step 9: 让现有服务器测试通过新的安全约定**

测试创建服务器时传入固定 `localRequestToken`；把测试辅助函数改为：

```js
async function postJson(url, body, token = "test-local-token") {
  const rsp = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-xjskp-session-token": token,
    },
    body: JSON.stringify(body),
  });
  const json = await rsp.json();
  if (!rsp.ok) throw new Error(JSON.stringify(json));
  return json;
}
```

所有测试服务器统一传 `localRequestToken: "test-local-token"`，确保测试不依赖随机令牌。

- [ ] **Step 10: 运行 Task 2 全部测试**

Run: `node --test work/system-local-request-guard.test.mjs work/system-server.test.mjs work/system-status-store.test.mjs work/system-public-app.test.mjs`

Expected: 全部通过，0 fail；恶意 Origin 不调用 Runner，路径穿越返回 400。

- [ ] **Step 11: 更新验收记录并提交 Task 2**

将 A4、A5、A6、A7 更新为“已验证”，记录具体测试统计。

```powershell
git add -- work/system/local-request-guard.mjs work/system-local-request-guard.test.mjs work/system/server.mjs work/system/status-store.mjs work/system-server.test.mjs work/system-status-store.test.mjs work/system/public/app.js work/system-public-app.test.mjs docs/specs/2026-07-20-runtime-safety-phase1/progress.md docs/specs/2026-07-20-runtime-safety-phase1/acceptance.md
git commit -m "fix(system): protect local API mutations and file paths"
```

---

### Task 3：账号级持久化串行化

**Files:**
- Modify: `work/system/profile-store.mjs:22-156,235-240`
- Modify: `work/system-profile-store.test.mjs`
- Modify: `work/system/server.mjs:44-48,474-481`
- Modify: `work/system-server.test.mjs`
- Modify: `docs/specs/2026-07-20-runtime-safety-phase1/progress.md`
- Modify: `docs/specs/2026-07-20-runtime-safety-phase1/acceptance.md`

**Interfaces:**
- Consumes: 现有 `createProfileStore` API，不改变调用方方法名和返回结构。
- Produces: 同账号写操作串行、不同账号独立；原子写临时文件名唯一；失败后队列可继续。

- [ ] **Step 1: 写并发丢失和队列恢复失败测试**

在 `work/system-profile-store.test.mjs` 增加：

```js
test("profile store preserves settings and validation from concurrent updates", async () => {
  const fixture = await createProfileStoreFixture();
  try {
    await fixture.store.importProfile(makeCredentialProfile("main"));
    const results = await Promise.all([
      fixture.store.updateProfileSettings("main", { flowerRackTargetArtId: 305101 }),
      fixture.store.markValidated("main", new Date("2026-07-20T00:00:00.000Z"), { serverIdx: 726 }),
    ]);
    assert.equal(results.length, 2);
    const profile = await fixture.store.getProfile("main");
    assert.equal(profile.settings.flowerRackTargetArtId, 305101);
    assert.equal(profile.lastValidatedAt, "2026-07-20T00:00:00.000Z");
    assert.equal(profile.serverIdx, 726);
  } finally {
    await fixture.close();
  }
});

test("profile store write queue recovers after one atomic rename failure", async () => {
  const fixture = await createProfileStoreFixture({ failRenameOnce: true });
  try {
    await assert.rejects(() => fixture.store.importProfile(makeCredentialProfile("main")), /rename failed/);
    await fixture.store.importProfile(makeCredentialProfile("main"));
    assert.equal((await fixture.store.getProfile("main")).id, "main");
  } finally {
    await fixture.close();
  }
});

test("profile store does not serialize writes for different profiles", async () => {
  const fixture = await createProfileStoreFixture({ blockMainWrite: true });
  try {
    await fixture.store.importProfile(makeCredentialProfile("main"));
    await fixture.store.importProfile(makeCredentialProfile("alt"));
    fixture.enableMainWriteBlock();
    const mainWrite = fixture.store.updateProfileSettings("main", { flowerRackTargetArtId: 305101 });
    await fixture.mainWriteStarted;
    const altWrite = fixture.store.updateProfileSettings("alt", { flowerRackTargetArtId: 302003 });
    const first = await Promise.race([
      altWrite.then(() => "alt"),
      new Promise((resolve) => setTimeout(() => resolve("timeout"), 100)),
    ]);
    assert.equal(first, "alt");
    fixture.releaseMainWrite();
    await mainWrite;
  } finally {
    fixture.releaseMainWrite();
    await fixture.close();
  }
});

function makeCredentialProfile(id) {
  return {
    id,
    label: id,
    credentials: {
      CTOKEN: `ct-${id}`,
      PC_USER_ID: id,
      PC_TOKEN: `pc-${id}`,
      BABI_TOKEN: `babi-${id}`,
      OPEN_ID: `open-${id}`,
    },
  };
}

async function createProfileStoreFixture(options = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-profile-queue-"));
  let failRename = options.failRenameOnce === true;
  let mainWriteBlockEnabled = false;
  let notifyMainWriteStarted;
  let releaseMainWrite;
  const mainWriteStarted = new Promise((resolve) => {
    notifyMainWriteStarted = resolve;
  });
  const mainWriteGate = new Promise((resolve) => {
    releaseMainWrite = resolve;
  });
  const fsImpl = {
    ...fsPromises,
    async writeFile(filePath, data, writeOptions) {
      if (mainWriteBlockEnabled && String(filePath).includes("main.json")) {
        notifyMainWriteStarted();
        await mainWriteGate;
      }
      return await fsPromises.writeFile(filePath, data, writeOptions);
    },
    async rename(from, to) {
      if (failRename) {
        failRename = false;
        throw Object.assign(new Error("rename failed"), { code: "EIO" });
      }
      return await fsPromises.rename(from, to);
    },
  };
  const store = createProfileStore({
    accountsDir: dir,
    protect: (value) => `p:${value}`,
    unprotect: (value) => value.slice(2),
    fs: fsImpl,
  });
  return {
    store,
    dir,
    mainWriteStarted,
    enableMainWriteBlock() {
      mainWriteBlockEnabled = options.blockMainWrite === true;
    },
    releaseMainWrite,
    async close() {
      await rm(dir, { recursive: true, force: true });
    },
  };
}
```

测试文件增加 `import * as fsPromises from "node:fs/promises"`；夹具只让第一次 `rename` 抛错，其他文件操作委托给真实临时目录。

- [ ] **Step 2: 运行测试并确认并发字段丢失**

Run: `node --test work/system-profile-store.test.mjs`

Expected: 并发测试最终缺少设置或验证字段；故障注入测试因尚无 `fs` 注入或队列恢复而失败。

- [ ] **Step 3: 在 Profile Store 中实现账号级队列和唯一临时文件**

在 `createProfileStore` 初始化：

```js
const fileSystem = options.fs || fs;
const profileWriteQueues = new Map();

function enqueueProfileWrite(id, operation) {
  const key = sanitizeProfileId(id);
  const previous = profileWriteQueues.get(key) || Promise.resolve();
  const current = previous.catch(() => {}).then(operation);
  let tracked;
  tracked = current.finally(() => {
    if (profileWriteQueues.get(key) === tracked) profileWriteQueues.delete(key);
  });
  profileWriteQueues.set(key, tracked);
  return tracked;
}
```

将 `importProfile`、`updateProfileSettings`、`markValidated`、`resetCredentials` 中完整的读取—修改—写入代码放入 `enqueueProfileWrite(id, async () => {})`，并把该模块内文件操作改用 `fileSystem`。

把 `writeJsonAtomic` 移入 `createProfileStore` 函数作用域，使其能够使用注入的 `fileSystem`。实现为：

```js
async function writeJsonAtomic(filePath, value) {
  await fileSystem.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
  try {
    await fileSystem.writeFile(tmpPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
    await fileSystem.rename(tmpPath, filePath);
  } finally {
    await fileSystem.rm(tmpPath, { force: true }).catch(() => {});
  }
}
```

- [ ] **Step 4: 为运行时设置文件并发写入增加失败测试**

在 `work/system-server.test.mjs` 使用同一账号并发提交两个完整 settings 请求，断言两个请求都成功且最终 `runtime/settings/main.json` 是完整可解析 JSON，并与最后一个账号存储摘要一致。测试请求必须携带 Task 2 的固定本地令牌。

- [ ] **Step 5: 在 Server 中串行写运行时设置**

在 `createSystemServer` 内增加 `runtimeSettingsWriteQueues = new Map()`；将 `writeRuntimeProfileSettings` 改成：

```js
async function writeRuntimeProfileSettings(profileId, settings) {
  const previous = runtimeSettingsWriteQueues.get(profileId) || Promise.resolve();
  const current = previous.catch(() => {}).then(async () => {
    const settingsDir = path.join(runtimeDir, "settings");
    const settingsPath = path.join(settingsDir, `${profileId}.json`);
    const tmpPath = `${settingsPath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
    await fs.mkdir(settingsDir, { recursive: true });
    try {
      await fs.writeFile(tmpPath, `${JSON.stringify(normalizeProfileSettings(settings), null, 2)}\n`, "utf8");
      await fs.rename(tmpPath, settingsPath);
    } finally {
      await fs.rm(tmpPath, { force: true }).catch(() => {});
    }
  });
  let tracked;
  tracked = current.finally(() => {
    if (runtimeSettingsWriteQueues.get(profileId) === tracked) runtimeSettingsWriteQueues.delete(profileId);
  });
  runtimeSettingsWriteQueues.set(profileId, tracked);
  return await tracked;
}
```

- [ ] **Step 6: 运行 Task 3 全部测试**

Run: `node --test work/system-profile-store.test.mjs work/system-server.test.mjs`

Expected: 全部通过，0 fail；并发设置与验证字段同时存在，故障后第二次写入成功。

- [ ] **Step 7: 更新验收记录并提交 Task 3**

将 A8、A9 更新为“已验证”。

```powershell
git add -- work/system/profile-store.mjs work/system-profile-store.test.mjs work/system/server.mjs work/system-server.test.mjs docs/specs/2026-07-20-runtime-safety-phase1/progress.md docs/specs/2026-07-20-runtime-safety-phase1/acceptance.md
git commit -m "fix(profile): serialize per-account persistence"
```

---

### Task 4：珍珠雇佣卡保留量配置

**Files:**
- Modify: `work/system/profile-store.mjs:17-20,170-200`
- Modify: `work/system/profile-store.test.mjs`
- Modify: `work/system/process-manager.mjs:26-30,704-733`
- Modify: `work/pearl-state.mjs:21,386-408`
- Modify: `work/pearl-state.test.mjs`
- Modify: `work/inspect-garden-dryrun.mjs:107-180,3052-3201,6660,6788,7126,7362,7519`
- Modify: `work/inspect-garden-cycle.test.mjs`
- Modify: `work/system/public/app.js:11-18,80-92,368-406,614-649`
- Modify: `work/system/public/styles.css:858-890`
- Modify: `work/system-public-app.test.mjs`
- Modify: `work/system-ui-copy.test.mjs`
- Modify: `docs/specs/2026-07-20-runtime-safety-phase1/progress.md`
- Modify: `docs/specs/2026-07-20-runtime-safety-phase1/acceptance.md`

**Interfaces:**
- Produces: `DEFAULT_PROFILE_SETTINGS.pearlHireItemReserveCount === 100`。
- Produces: `normalizePearlHireItemReserveCount(value, fallback)` 和 `getAutoPearlActions(status, { hireItemReserveCount })`。
- Consumes: `profile.settings.pearlHireItemReserveCount`，通过 `runtime/settings/<profileId>.json` 传给 Worker。

**Scope note:** 本 Task 跨越账号存储、Runner 设置快照、珍珠纯决策、自动化执行和本地 UI，因此文件数超过项目的小任务建议值；这些文件共同构成同一个端到端配置契约，拆开会产生“可保存但不生效”或“生效但不可配置”的中间状态。除这些精确位置外不做结构重构。

- [ ] **Step 1: 为账号设置默认值和校验写失败测试**

在 `work/system-profile-store.test.mjs` 增加：

```js
test("profile settings default pearl hire item reserve to one hundred", () => {
  assert.equal(normalizeProfileSettings({}).pearlHireItemReserveCount, 100);
});

test("profile settings accept non-negative safe pearl hire item reserves", () => {
  assert.equal(mergeProfileSettings({}, { pearlHireItemReserveCount: 0 }).pearlHireItemReserveCount, 0);
  assert.equal(mergeProfileSettings({}, { pearlHireItemReserveCount: 6 }).pearlHireItemReserveCount, 6);
  assert.equal(mergeProfileSettings({}, { pearlHireItemReserveCount: 20 }).pearlHireItemReserveCount, 20);
  assert.equal(mergeProfileSettings({}, { pearlHireItemReserveCount: 100 }).pearlHireItemReserveCount, 100);
});

test("profile settings reject invalid pearl hire item reserves", () => {
  for (const value of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1, "invalid"]) {
    assert.throws(
      () => mergeProfileSettings({}, { pearlHireItemReserveCount: value }),
      (err) => err.code === "INVALID_PROFILE_SETTINGS" && err.statusCode === 400,
    );
  }
});

test("legacy profile files without a pearl reserve read as one hundred", async () => {
  const fixture = await createProfileStoreFixture();
  try {
    await fixture.store.importProfile(makeCredentialProfile("legacy"));
    const filePath = path.join(fixture.dir, "legacy.json");
    const record = JSON.parse(await readFile(filePath, "utf8"));
    delete record.settings.pearlHireItemReserveCount;
    await writeFile(filePath, `${JSON.stringify(record, null, 2)}\n`, "utf8");
    assert.equal((await fixture.store.getProfileSettings("legacy")).pearlHireItemReserveCount, 100);
  } finally {
    await fixture.close();
  }
});
```

- [ ] **Step 2: 为珍珠纯动作默认100和自定义值写失败测试**

在 `work/pearl-state.test.mjs` 抽取一个拥有150张卡、两个空位和两个世界推荐用户的状态，断言：

```js
test("getAutoPearlActions keeps one hundred hire items by default", () => {
  const actions = getAutoPearlActions(makeHireablePearlStatus({ hireItemCount: 101 }));
  assert.equal(actions.filter((action) => action.type === "hire").length, 1);
  const blocked = getAutoPearlActions(makeHireablePearlStatus({ hireItemCount: 100 }));
  assert.equal(blocked.filter((action) => action.type === "hire").length, 0);
});

test("getAutoPearlActions uses the configured reserve", () => {
  for (const [reserve, count, expected] of [[0, 2, 2], [6, 7, 1], [20, 21, 1], [100, 101, 1]]) {
    const actions = getAutoPearlActions(
      makeHireablePearlStatus({ hireItemCount: count }),
      { hireItemReserveCount: reserve },
    );
    assert.equal(actions.filter((action) => action.type === "hire").length, expected);
  }
});

function makeHireablePearlStatus({ hireItemCount }) {
  return {
    exists: true,
    canRecvDailyFree: false,
    canRecvNum: 0,
    hireItemCount,
    freePlaceIds: [1, 2],
    recommendList: ["world-1", "world-2"],
    unavailableRecommendUids: new Set(),
  };
}
```

把现有“保留6张”测试显式传入 `{ hireItemReserveCount: 6 }`，使测试表达自定义策略，而不是继续依赖旧默认值。

- [ ] **Step 3: 运行账号设置和珍珠纯测试并确认默认值失败**

Run: `node --test work/system-profile-store.test.mjs work/pearl-state.test.mjs`

Expected: 默认值断言当前得到 `undefined` 或 `20`；非法值没有按规定拒绝。

- [ ] **Step 4: 实现账号设置标准化和珍珠纯参数**

在 `profile-store.mjs`：

```js
export const DEFAULT_PROFILE_SETTINGS = {
  autoSubmitOrdinaryResidentOrdersForLevelUp: false,
  flowerRackTargetArtId: null,
  pearlHireItemReserveCount: 100,
};

export function normalizePearlHireItemReserveCount(value, fallback = 100) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : fallback;
}
```

`normalizeProfileSettings` 对旧文件使用默认100；`mergeProfileSettings` 在输入显式包含字段时严格验证：

```js
if (Object.hasOwn(input || {}, "pearlHireItemReserveCount")) {
  const value = input.pearlHireItemReserveCount;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    const err = new Error("Invalid pearlHireItemReserveCount");
    err.code = "INVALID_PROFILE_SETTINGS";
    err.statusCode = 400;
    throw err;
  }
  settings.pearlHireItemReserveCount = value;
}
```

在 `pearl-state.mjs` 将默认常量改为：

```js
export const DEFAULT_PEARL_HIRE_ITEM_RESERVE_COUNT = 100;
```

`getAutoPearlActions` 使用：

```js
const hireItemReserveCount = Math.max(
  0,
  toNumber(options.hireItemReserveCount, DEFAULT_PEARL_HIRE_ITEM_RESERVE_COUNT),
);
```

- [ ] **Step 5: 让运行时设置文件保留新字段**

`process-manager.mjs` 从 `./profile-store.mjs` 导入 `normalizeProfileSettings`，删除该文件内重复的 `DEFAULT_PROFILE_SETTINGS` 和本地 `normalizeProfileSettings`。这样 Runner 写入的 `runtime/settings/<profileId>.json` 自动包含标准化的默认100或账号自定义值。

- [ ] **Step 6: 把账号值接入珍珠执行和状态说明**

在 `inspect-garden-dryrun.mjs` 的本地设置默认值和标准化结果中加入 `pearlHireItemReserveCount: 100`，并增加：

```js
function getPearlHireItemReserveCount() {
  return readProfileAutomationSettings().pearlHireItemReserveCount;
}
```

`autoHandlePearl` 开头读取一次：

```js
const hireItemReserveCount = getPearlHireItemReserveCount();
```

所有珍珠库存门槛、`reserveCount` 日志字段和 `getAutoPearlActions` 调用都使用该局部值：

```js
const hireActions = getAutoPearlActions(status, {
  maxHires: getPearlMaxHiresPerCycle(),
  hireItemReserveCount,
}).filter((action) => action.type === "hire");
```

状态 JSON/HTML/Markdown 和自动处理规则文本使用当前 `readProfileAutomationSettings().pearlHireItemReserveCount`，不再导入或显示硬编码20。

在 `work/inspect-garden-cycle.test.mjs` 的现有六个珍珠保留量场景中，为测试用 `PROFILE_SETTINGS_PATH` 写入：

```json
{
  "pearlHireItemReserveCount": 6
}
```

这六个测试继续验证保留6张的自定义行为；另加一个默认100场景验证旧账号设置文件没有字段时不会在100张卡时雇佣。

- [ ] **Step 7: 为控制台输入和保存行为写失败测试**

在 `work/system-public-app.test.mjs` 和 `work/system-ui-copy.test.mjs` 增加静态行为断言：

```js
assert.match(app, /pearlHireItemReserveCount/);
assert.match(app, /pearlHireItemReserveInput/);
assert.match(app, /Number\.isSafeInteger/);
assert.match(app, /min="0"/);
assert.match(app, /step="1"/);
assert.match(app, /珍珠雇佣卡保留量/);
```

- [ ] **Step 8: 在珍珠队列卡片增加每账号输入框**

将 secondary 模块改成 `{ label: "珍珠采集", render: renderPearlQueueCard }`，增加：

```js
function renderPearlQueueCard(row, layoutClass = "") {
  const profile = currentProfile();
  const reserveCount = profile?.settings?.pearlHireItemReserveCount ?? 100;
  const stateClass = row?.state === "pending" ? "pending" : "idle";
  return `
    <div class="queue-card ${stateClass} ${layoutClass}">
      <strong>珍珠采集</strong>
      <label class="queue-switch" for="pearlHireItemReserveInput">
        <span>珍珠雇佣卡保留量</span>
        <input id="pearlHireItemReserveInput" type="number" min="0" step="1" value="${escapeHtml(reserveCount)}" ${profile ? "" : "disabled"}>
        <b>默认保留 100 张，按账号独立保存</b>
      </label>
      <span>${row ? `${row.pending} 项待处理` : "暂无数据"}</span>
      <small>${escapeHtml(row?.status || "-")}</small>
      ${renderQueueNote(row?.rule || `始终保留 ${reserveCount} 张珍珠雇佣卡`)}
    </div>
  `;
}
```

在 `styles.css` 覆盖通用 checkbox 尺寸，保证数字输入可用：

```css
.queue-switch input[type="number"] {
  width: 96px;
  height: 32px;
  margin: 0;
  border: 1px solid rgba(121, 230, 214, 0.28);
  border-radius: 6px;
  padding: 4px 8px;
  background: rgba(3, 17, 22, 0.72);
  color: var(--text);
  accent-color: auto;
}
```

在 change 监听器中增加严格客户端校验并复用 `updateProfileSettings`：

```js
if (event.target?.id === "pearlHireItemReserveInput") {
  const pearlHireItemReserveCount = Number(event.target.value);
  if (!Number.isSafeInteger(pearlHireItemReserveCount) || pearlHireItemReserveCount < 0) {
    showToast("珍珠雇佣卡保留量必须是非负整数。");
    renderQueue();
    return;
  }
  guarded(() => updateProfileSettings(
    { pearlHireItemReserveCount },
    { successMessage: "珍珠雇佣卡保留量已更新。" },
  ));
  return;
}
```

- [ ] **Step 9: 运行 Task 4 相关测试**

Run: `node --test work/system-profile-store.test.mjs work/pearl-state.test.mjs work/inspect-garden-cycle.test.mjs work/system-public-app.test.mjs work/system-ui-copy.test.mjs`

Expected: 全部通过，原六个珍珠失败项变为通过，新默认100和控制台测试通过。

- [ ] **Step 10: 更新验收记录并提交 Task 4**

将 A10、A11、A12 更新为“已验证”。

```powershell
git add -- work/system/profile-store.mjs work/system-profile-store.test.mjs work/system/process-manager.mjs work/pearl-state.mjs work/pearl-state.test.mjs work/inspect-garden-dryrun.mjs work/inspect-garden-cycle.test.mjs work/system/public/app.js work/system/public/styles.css work/system-public-app.test.mjs work/system-ui-copy.test.mjs docs/specs/2026-07-20-runtime-safety-phase1/progress.md docs/specs/2026-07-20-runtime-safety-phase1/acceptance.md
git commit -m "feat(pearl): configure per-account hire card reserve"
```

---

### Task 5：集成、便携包与“言若”账号验收

**Files:**
- Modify: `docs/specs/2026-07-20-runtime-safety-phase1/acceptance.md`
- Modify: `docs/specs/2026-07-20-runtime-safety-phase1/progress.md`
- Modify: `docs/specs/2026-07-20-runtime-safety-phase1/notes.md` only if verification exposes a new risk or limitation

**Interfaces:**
- Consumes: Tasks 1-4 的全部生产接口和测试。
- Produces: 完整离线测试证据、便携包本机证据、脱敏真实账号验收记录。

- [ ] **Step 1: 运行语法检查**

Run: `npm run check`

Expected: exit code 0；所有列出的 `.mjs` 和 `app.js` 均通过 `node --check`。

- [ ] **Step 2: 运行完整自动测试**

Run: `npm test`

Expected: exit code 0；0 fail。记录总测试数，不用删除、跳过或弱化原珍珠测试。

- [ ] **Step 3: 运行冻结规格的定向回归集合**

Run:

```powershell
node --test work/system-start-admission.test.mjs work/system-process-manager.test.mjs work/system-local-request-guard.test.mjs work/system-server.test.mjs work/system-status-store.test.mjs work/system-profile-store.test.mjs work/pearl-state.test.mjs work/inspect-garden-cycle.test.mjs work/system-public-app.test.mjs work/system-ui-copy.test.mjs
```

Expected: exit code 0；A1-A12 对应测试全部通过。

- [ ] **Step 4: 构建便携控制台包**

Run: `npm run package-system`

Expected: exit code 0；生成现有打包脚本规定的便携目录，不出现缺少新模块、令牌接口或前端资源的错误。

- [ ] **Step 5: 验证便携包本地安全流程**

从打包产物启动本地控制台后，按以下顺序验证：

1. `GET /api/health` 返回 200。
2. `GET /api/session` 返回非空令牌，响应为 `no-store`。
3. 无令牌 `POST /api/system/stop` 返回 403。
4. 恶意 Origin 的写请求返回 403。
5. 页面能够加载账号列表、保存珍珠保留量并重新读取。
6. 页面关闭控制台后服务退出且服务锁清理。

Expected: 六步全部符合；记录端口和状态码，不记录令牌内容。

- [ ] **Step 6: 对“言若”账号进行只读预检**

使用本地控制台选择显示名为“言若”的已有账号：

1. 确认账号摘要 `hasCredentials=true`。
2. 执行现有“只查订单”或验证动作，确认登录与区服状态正常。
3. 检查日志和 API 响应不包含凭据、安全令牌或 Cookie。

Expected: 账号状态可读、没有会话过期分类、没有敏感信息输出。若失败，停止真实操作并把实际错误写入 `notes.md`。

- [ ] **Step 7: 验证珍珠设置和完整自动化周期**

1. 在“言若”账号设置中保存一个可明确识别的非负整数值。
2. 刷新页面，确认该值仍存在。
3. 执行一次完整自动化周期，允许账号当前配置已启用的现有动作。
4. 从脱敏日志确认珍珠规则文本和 `reserveCount` 使用账号值。
5. 不通过双启动真实任务验证并发；并发安全证据只取自离线测试。

Expected: 周期完成或给出明确的现有业务停止原因；珍珠决策不再显示硬编码20，且与页面账号值一致。

- [ ] **Step 8: 停止并清理真实运行实例**

1. 停止“言若”账号任务。
2. `GET /api/runtime` 确认该账号不在 `activeByProfile`。
3. 检查对应 active-task 锁不存在。
4. 检查没有第二个 Worker、重复循环或遗留旧自动化进程。

Expected: 四项全部满足；不得用删除锁文件掩盖仍存活的任务。

- [ ] **Step 9: 更新最终验收和进度文档**

根据新鲜输出逐项更新 A13-A15、M1-M5。任何未运行项继续保留“未执行”，任何失败项记录实际命令、错误和影响。

- [ ] **Step 10: 检查敏感信息与最终差异**

Run:

```powershell
git diff --check
git status --short
git diff -- work/system work/pearl-state.mjs work/inspect-garden-dryrun.mjs work/*.test.mjs docs/specs/2026-07-20-runtime-safety-phase1
```

Expected: `git diff --check` exit code 0；差异仅包含本计划范围；没有真实 Token、Cookie、凭据或无关格式化。

- [ ] **Step 11: 提交验收记录**

```powershell
git add -- docs/specs/2026-07-20-runtime-safety-phase1/acceptance.md docs/specs/2026-07-20-runtime-safety-phase1/progress.md docs/specs/2026-07-20-runtime-safety-phase1/notes.md
git commit -m "docs(runtime): record phase one verification"
```

## 计划自审清单

- 冻结规格六项目标分别映射到 Task 1、Task 2、Task 3、Task 4 和 Task 5。
- 所有新增生产接口均在首次使用前定义，命名在各 Task 中一致。
- 每个生产修改前均有可观察的失败测试步骤。
- Task 2 的安全令牌不进入日志；Task 5 不记录令牌内容。
- 珍珠默认值在存储、纯决策、Worker 和 UI 中统一为 `100`。
- 未包含冻结规格明确排除的 WebSocket、日志保留、性能或批量动作工作。
