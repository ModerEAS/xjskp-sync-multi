# 控制台新版本提示 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在现有本地控制台增加不会阻断任务、不会下载包、由当前选中账号手动触发的全局新版本提示。

**Architecture:** 将能力拆成字段受限凭据读取、`queryPcGameInfo` 协议适配器、全局版本状态服务和现有控制台卡片。服务端 GET 只读本地 Manifest 与缓存，POST 才读取最小凭据并访问远端；任何检查状态都不进入 Runner、任务锁或循环调度。

**Tech Stack:** Node.js 22、ES Modules、`node:test`、原生 `fetch`、原生 HTTP 服务、原生 HTML/CSS/JavaScript、PowerShell 便携包脚本。

## Global Constraints

- 规格基准：`docs/specs/2026-07-20-game-version-console-notice/`，五个文件状态均为 `Frozen`。
- 不新增第三方依赖，不修改相邻项目，不修改客户端事实文档。
- 不实现版本阻断，不提供人工批准入口。
- 不后台自动检查，不自动重试。
- 不自动下载、解包、替换或切换客户端文件。
- 不创建游戏 Worker，不登录游戏，不执行任何游戏业务动作。
- GET `/api/system/game-version` 不读取凭据、不访问网络。
- POST `/api/system/game-version/check` 只读取 `CTOKEN`、`PC_USER_ID`、`PC_TOKEN`，其中只解密 `CTOKEN` 和 `PC_TOKEN`。
- 单次查询超时固定为 10 秒，全局同一时刻只允许一个检查。
- 缓存固定为 `runtime/status/game-version-status.json`，采用唯一临时文件加原子重命名。
- 错误、缓存和日志不得包含 Token、Cookie、请求头、完整上游响应或下载地址。
- 真实网络查询在离线门槛通过后仍需新的明确授权。
- 每个 Task 开始前重新读取冻结规格五件套；每个 Task 结束时更新 `progress.md`、`acceptance.md`，发现风险时更新 `notes.md`。

## File Structure

| 文件 | 操作 | 单一职责 |
| --- | --- | --- |
| `work/system/profile-store.mjs` | 修改 | 按白名单读取指定账号字段，只解密被请求的敏感字段 |
| `work/system-profile-store.test.mjs` | 修改 | 验证字段受限读取、缺失值和拒绝未知字段 |
| `work/system/game-version-query.mjs` | 新增 | 只封装 `queryPcGameInfo` HTTP 协议，不负责缓存和账号存储 |
| `work/system-game-version-query.test.mjs` | 新增 | 验证 URL、请求头、请求体、响应提取和脱敏错误 |
| `work/system/game-version-service.mjs` | 新增 | 本地版本读取、版本比较、全局单并发、超时、缓存和错误映射 |
| `work/system-game-version-service.test.mjs` | 新增 | 验证纯比较、GET 无副作用、缓存、并发、超时和失败保留 |
| `work/system/server.mjs` | 修改 | 注入版本服务并暴露两条受现有守卫保护的 API |
| `work/system-server.test.mjs` | 修改 | 验证 API 状态码、请求体、无 Runner 副作用和安全响应 |
| `work/system/public/index.html` | 修改 | 增加系统共享版本卡片和手动按钮 |
| `work/system/public/app.js` | 修改 | 加载全局状态、使用当前账号检查、渲染边界状态 |
| `work/system/public/styles.css` | 修改 | 版本状态颜色和响应式布局 |
| `work/system-public-app.test.mjs` | 修改 | 静态验证 UI 文案、状态、账号切换和请求行为 |
| `package.json` | 修改 | 将两个新生产模块加入 `npm run check` |
| 本规格目录三份执行记录 | 修改 | 记录真实命令、结果、风险和未授权验收状态 |

---

### Task 1: 字段受限账号凭据读取

**Files:**
- Modify: `work/system/profile-store.mjs:16-16,107-123,184-194`
- Modify: `work/system-profile-store.test.mjs`
- Modify: `docs/specs/2026-07-20-game-version-console-notice/progress.md`
- Modify: `docs/specs/2026-07-20-game-version-console-notice/acceptance.md`

**Interfaces:**
- Consumes: 现有账号 JSON 中的 `pcUserId` 与 `secrets`，以及注入的 `unprotect(value)`。
- Produces: `profileStore.loadProfileCredentialFields(id, fields): Promise<Record<string, string>>`。
- Allowed fields: `CTOKEN`、`PC_USER_ID`、`PC_TOKEN`、`BABI_TOKEN`、`OPEN_ID`；未知字段抛出 `UNSUPPORTED_CREDENTIAL_FIELD`。

- [ ] **Step 1: 写字段受限解密失败测试**

在 `work/system-profile-store.test.mjs` 新增测试，导入包含全部五个账号字段的账号后清空 `unprotectCalls`，只请求版本检查需要的三个字段：

```js
test("profile store reads only requested credential fields", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-profile-fields-"));
  const unprotectCalls = [];
  const store = createProfileStore({
    accountsDir: dir,
    protect: (value) => `p:${value}`,
    unprotect(value) {
      unprotectCalls.push(value);
      return value.slice(2);
    },
  });
  try {
    await store.importProfile({
      id: "main",
      credentials: {
        CTOKEN: "ct",
        PC_USER_ID: "2088",
        PC_TOKEN: "pc",
        BABI_TOKEN: "babi",
        OPEN_ID: "open",
      },
    });
    const fields = await store.loadProfileCredentialFields("main", ["CTOKEN", "PC_USER_ID", "PC_TOKEN"]);
    assert.deepEqual(fields, { CTOKEN: "ct", PC_USER_ID: "2088", PC_TOKEN: "pc" });
    assert.deepEqual(unprotectCalls.sort(), ["p:ct", "p:pc"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("profile store rejects unsupported selective credential fields", async () => {
  const store = createProfileStore({ accountsDir: "unused" });
  await assert.rejects(
    store.loadProfileCredentialFields("main", ["COOKIE"]),
    (err) => err.code === "UNSUPPORTED_CREDENTIAL_FIELD",
  );
});
```

- [ ] **Step 2: 运行测试确认红态**

Run: `node --test work/system-profile-store.test.mjs`

Expected: FAIL，原因是 `loadProfileCredentialFields` 尚不存在。

- [ ] **Step 3: 实现最小字段读取接口**

在 `work/system/profile-store.mjs` 中增加白名单与方法；保留现有 `loadProfileEnv` 行为不变：

```js
const CREDENTIAL_FIELDS = new Set(["CTOKEN", "PC_USER_ID", "PC_TOKEN", "BABI_TOKEN", "OPEN_ID"]);

async function loadProfileCredentialFields(id, fields = []) {
  const requested = Array.from(new Set(fields));
  for (const field of requested) {
    if (!CREDENTIAL_FIELDS.has(field)) {
      const err = new Error(`Unsupported credential field: ${field}`);
      err.code = "UNSUPPORTED_CREDENTIAL_FIELD";
      throw err;
    }
  }
  const record = await readProfileFile(id);
  return Object.fromEntries(requested.map((field) => {
    if (field === "PC_USER_ID") return [field, record.pcUserId || ""];
    return [field, record.secrets?.[field] ? unprotect(record.secrets[field]) : ""];
  }));
}
```

并将 `loadProfileCredentialFields` 加到 Store 返回对象。

- [ ] **Step 4: 运行定向测试确认绿态**

Run: `node --test work/system-profile-store.test.mjs`

Expected: PASS，0 失败；原有完整凭据加载测试仍通过。

- [ ] **Step 5: 更新执行记录并提交**

把红绿命令和 A3 的局部证据写入 `progress.md` / `acceptance.md`，但不得提前把 API 或 UI 项标记为通过。

```bash
git add work/system/profile-store.mjs work/system-profile-store.test.mjs docs/specs/2026-07-20-game-version-console-notice/progress.md docs/specs/2026-07-20-game-version-console-notice/acceptance.md
git commit -m "feat(version): 限制版本检查凭据读取范围"
```

---

### Task 2: 版本协议适配器与全局状态服务

**Files:**
- Create: `work/system/game-version-query.mjs`
- Create: `work/system-game-version-query.test.mjs`
- Create: `work/system/game-version-service.mjs`
- Create: `work/system-game-version-service.test.mjs`
- Modify: `package.json`
- Modify: `docs/specs/2026-07-20-game-version-console-notice/progress.md`
- Modify: `docs/specs/2026-07-20-game-version-console-notice/acceptance.md`
- Modify: `docs/specs/2026-07-20-game-version-console-notice/notes.md` only if an upstream format risk is discovered

**Interfaces:**
- Consumes: Task 1 的 `loadProfileCredentialFields`，本地 `work/game-pkg-latest/Manifest.xml` 或 `work/game-pkg/Manifest.xml`。
- Produces: `queryPcGameInfoVersion({ credentials, fetchImpl, signal }): Promise<string>`。
- Produces: `compareGameVersions(localVersion, remoteVersion): "unknown" | "same" | "newer" | "older" | "different"`。
- Produces: `createGameVersionService(options)`，返回 `{ getStatus(), check(profileId) }`。

- [ ] **Step 1: 写协议适配器失败测试**

创建 `work/system-game-version-query.test.mjs`，使用假的 `fetchImpl` 断言完整请求，不允许真实网络：

```js
import test from "node:test";
import assert from "node:assert/strict";

import { queryPcGameInfoVersion } from "./system/game-version-query.mjs";

test("queryPcGameInfoVersion sends only the metadata request", async () => {
  let request;
  const version = await queryPcGameInfoVersion({
    credentials: { CTOKEN: "ct", PC_USER_ID: "2088", PC_TOKEN: "pc" },
    async fetchImpl(url, init) {
      request = { url, init };
      return new Response(JSON.stringify({ success: true, data: { appVersion: "371.0.1" } }), { status: 200 });
    },
  });
  assert.equal(version, "371.0.1");
  assert.match(request.url, /queryPcGameInfo/);
  assert.match(request.url, /ctoken=ct/);
  assert.equal(request.init.method, "POST");
  assert.equal(request.init.headers["x-game-token-pcweb"], "pc");
  assert.equal(request.init.headers["x-game-uid-pcweb"], "2088");
  assert.deepEqual(JSON.parse(request.init.body), { gameId: "xjskp" });
});

test("queryPcGameInfoVersion rejects an invalid response without echoing it", async () => {
  await assert.rejects(
    queryPcGameInfoVersion({
      credentials: { CTOKEN: "ct", PC_USER_ID: "2088", PC_TOKEN: "pc" },
      fetchImpl: async () => new Response('{"secret":"must-not-echo"}', { status: 200 }),
    }),
    (err) => err.code === "VERSION_CHECK_INVALID_RESPONSE" && !err.message.includes("must-not-echo"),
  );
});
```

- [ ] **Step 2: 运行协议测试确认红态**

Run: `node --test work/system-game-version-query.test.mjs`

Expected: FAIL with `ERR_MODULE_NOT_FOUND`。

- [ ] **Step 3: 实现无副作用协议适配器**

创建 `work/system/game-version-query.mjs`：

```js
const ENDPOINT = "https://webgwmobiler.alipay.com/gamecenterhome/com.alipay.gamecenterhome.common.facade.service.GameCenterPcGameFacade/queryPcGameInfo/uprodhatchstation66500008";

export async function queryPcGameInfoVersion({ credentials, fetchImpl = fetch, signal } = {}) {
  const url = `${ENDPOINT}?ctoken=${encodeURIComponent(credentials.CTOKEN)}`;
  const rsp = await fetchImpl(url, {
    method: "POST",
    signal,
    headers: {
      "content-type": "application/json",
      "x-game-token-pcweb": credentials.PC_TOKEN,
      "x-game-uid-pcweb": credentials.PC_USER_ID,
      "x-webgw-appId": "180020010001270314",
      "x-webgw-version": "2.0",
      origin: "https://www.wanyiwan.top",
      referer: "https://www.wanyiwan.top/game/xjskp",
    },
    body: JSON.stringify({ gameId: "xjskp" }),
  });
  if (!rsp.ok) throw safeQueryError("VERSION_CHECK_UPSTREAM_ERROR", "远端版本服务暂不可用");
  let data;
  try { data = JSON.parse(await rsp.text()); } catch { data = null; }
  const version = data?.data?.appVersion;
  if (typeof version !== "string" || !version.trim()) {
    throw safeQueryError("VERSION_CHECK_INVALID_RESPONSE", "远端版本响应无效");
  }
  return version.trim();
}

function safeQueryError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}
```

- [ ] **Step 4: 运行协议测试确认绿态**

Run: `node --test work/system-game-version-query.test.mjs`

Expected: PASS，0 失败。

- [ ] **Step 5: 写版本服务失败测试**

创建 `work/system-game-version-service.test.mjs`，至少包含以下独立用例：

```js
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { compareGameVersions, createGameVersionService } from "./system/game-version-service.mjs";

test("compareGameVersions handles exact, numeric, different, and unknown versions", () => {
  assert.equal(compareGameVersions("370.0.22", null), "unknown");
  assert.equal(compareGameVersions("370.0.22", "370.0.22"), "same");
  assert.equal(compareGameVersions("370.0.22", "371.0.1"), "newer");
  assert.equal(compareGameVersions("370.0.22", "369.9.9"), "older");
  assert.equal(compareGameVersions("370.0.22", "release-next"), "different");
});

test("getStatus reads local manifest and cache without credentials or network", async () => {
  const fixture = await createVersionFixture();
  let credentialReads = 0;
  let queryCalls = 0;
  const service = createGameVersionService({
    ...fixture.options,
    profileStore: { loadProfileCredentialFields: async () => { credentialReads += 1; } },
    queryLatestVersion: async () => { queryCalls += 1; },
  });
  const status = await service.getStatus();
  assert.equal(status.localVersion, "370.0.22");
  assert.equal(status.comparison, "unknown");
  assert.equal(credentialReads, 0);
  assert.equal(queryCalls, 0);
  await fixture.cleanup();
});

async function createVersionFixture() {
  const rootDir = await fs.mkdtemp(path.join(tmpdir(), "xjskp-game-version-"));
  const runtimeDir = path.join(rootDir, "runtime");
  const manifestDir = path.join(rootDir, "work", "game-pkg-latest");
  await fs.mkdir(manifestDir, { recursive: true });
  await fs.writeFile(
    path.join(manifestDir, "Manifest.xml"),
    "<package><appVersion>370.0.22</appVersion></package>",
    "utf8",
  );
  return {
    rootDir,
    runtimeDir,
    options: { rootDir, runtimeDir, fs },
    cachePath: path.join(runtimeDir, "status", "game-version-status.json"),
    cleanup: () => fs.rm(rootDir, { recursive: true, force: true }),
  };
}
```

再加入明确断言的用例：

- 成功检查写入 `remoteVersion=371.0.1`、`comparison=newer`、成功/尝试时间和 `sourceProfileId`；缓存 JSON 不含三个凭据值。
- 第二个并发 `check` 以 `409 VERSION_CHECK_IN_PROGRESS` 拒绝。
- 账号文件不存在以 `404 PROFILE_NOT_FOUND` 拒绝。
- 缺少任一字段以 `422 VERSION_CHECK_CREDENTIALS_REQUIRED` 拒绝。
- 10 秒超时映射为 `504 VERSION_CHECK_TIMEOUT`，测试通过注入短 `timeoutMs` 和可控 Promise，不实际等待 10 秒。
- 非法响应映射为 `502 VERSION_CHECK_INVALID_RESPONSE`。
- 失败缓存更新最近尝试和安全错误，但保留上一次成功版本、比较状态和成功时间。
- 原子 rename 失败时旧缓存仍是可解析 JSON，目录不残留 `.tmp`。

- [ ] **Step 6: 运行版本服务测试确认红态**

Run: `node --test work/system-game-version-service.test.mjs`

Expected: FAIL with `ERR_MODULE_NOT_FOUND`。

- [ ] **Step 7: 实现纯比较和版本服务**

创建 `work/system/game-version-service.mjs`，按以下完整边界实现；固定错误消息不得拼接底层异常或上游正文：

```js
import fs from "node:fs/promises";
import path from "node:path";

import { queryPcGameInfoVersion } from "./game-version-query.mjs";

export function compareGameVersions(localVersion, remoteVersion) {
  if (!localVersion || !remoteVersion) return "unknown";
  if (localVersion === remoteVersion) return "same";
  const local = parseNumericVersion(localVersion);
  const remote = parseNumericVersion(remoteVersion);
  if (!local || !remote) return "different";
  const length = Math.max(local.length, remote.length);
  for (let i = 0; i < length; i += 1) {
    const left = local[i] ?? 0;
    const right = remote[i] ?? 0;
    if (right > left) return "newer";
    if (right < left) return "older";
  }
  return "different";
}

function parseNumericVersion(value) {
  const text = String(value || "");
  if (!/^\d+(?:\.\d+)*$/.test(text)) return null;
  return text.split(".").map((part) => BigInt(part));
}

export function createGameVersionService(options = {}) {
  const rootDir = options.rootDir || process.cwd();
  const runtimeDir = options.runtimeDir || path.join(rootDir, "runtime");
  const profileStore = options.profileStore;
  const queryLatestVersion = options.queryLatestVersion || queryPcGameInfoVersion;
  const timeoutMs = options.timeoutMs ?? 10000;
  const now = options.now || (() => new Date());
  const fileSystem = options.fs || fs;
  const cachePath = path.join(runtimeDir, "status", "game-version-status.json");
  let checking = false;

  async function getStatus() {
    const [localVersion, cache] = await Promise.all([readLocalVersion(), readCache()]);
    return publicStatus(localVersion, cache, checking);
  }

  async function check(profileId) {
    if (checking) throw serviceError(409, "VERSION_CHECK_IN_PROGRESS", "已有版本检查正在进行");
    checking = true;
    const lastAttemptAt = now().toISOString();
    const previous = await readCache();
    let timeoutHandle;
    try {
      const localVersion = await readLocalVersion();
      let credentials;
      try {
        credentials = await profileStore.loadProfileCredentialFields(
          profileId,
          ["CTOKEN", "PC_USER_ID", "PC_TOKEN"],
        );
      } catch (err) {
        if (err?.code === "ENOENT") {
          throw serviceError(404, "PROFILE_NOT_FOUND", "账号不存在");
        }
        throw err;
      }
      const missing = ["CTOKEN", "PC_USER_ID", "PC_TOKEN"].filter((field) => !credentials[field]);
      if (missing.length) {
        throw serviceError(422, "VERSION_CHECK_CREDENTIALS_REQUIRED", "账号缺少版本检查所需凭据");
      }
      const controller = new AbortController();
      const timeout = new Promise((_, reject) => {
        timeoutHandle = setTimeout(() => {
          controller.abort();
          reject(serviceError(504, "VERSION_CHECK_TIMEOUT", "远端版本检查超时"));
        }, timeoutMs);
      });
      const remoteVersion = await Promise.race([
        queryLatestVersion({ credentials, signal: controller.signal }),
        timeout,
      ]);
      const record = {
        localVersion,
        remoteVersion,
        comparison: compareGameVersions(localVersion, remoteVersion),
        lastSuccessfulCheckAt: lastAttemptAt,
        lastAttemptAt,
        lastError: null,
        sourceProfileId: profileId,
      };
      await writeCache(record);
      return publicStatus(localVersion, record, false);
    } catch (cause) {
      const err = normalizeError(cause);
      const localVersion = await readLocalVersion();
      const failure = {
        ...previous,
        localVersion,
        lastAttemptAt,
        lastError: { code: err.code, message: err.message },
      };
      await writeCache(failure).catch(() => {});
      throw err;
    } finally {
      clearTimeout(timeoutHandle);
      checking = false;
    }
  }

  async function readLocalVersion() {
    for (const manifestPath of [
      path.join(rootDir, "work", "game-pkg-latest", "Manifest.xml"),
      path.join(rootDir, "work", "game-pkg", "Manifest.xml"),
    ]) {
      try {
        const xml = await fileSystem.readFile(manifestPath, "utf8");
        const version = xml.match(/<appVersion>\s*([^<\s]+)\s*<\/appVersion>/i)?.[1]?.trim();
        if (version) return version;
      } catch (err) {
        if (err?.code !== "ENOENT") throw err;
      }
    }
    return null;
  }

  async function readCache() {
    try {
      return JSON.parse(await fileSystem.readFile(cachePath, "utf8"));
    } catch {
      return {};
    }
  }

  async function writeCache(value) {
    await fileSystem.mkdir(path.dirname(cachePath), { recursive: true });
    const tmpPath = `${cachePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
    try {
      await fileSystem.writeFile(tmpPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
      await fileSystem.rename(tmpPath, cachePath);
    } catch {
      throw serviceError(500, "VERSION_CHECK_CACHE_WRITE_FAILED", "版本检查状态保存失败");
    } finally {
      await fileSystem.rm(tmpPath, { force: true }).catch(() => {});
    }
  }

  return { getStatus, check };
}

function publicStatus(localVersion, cache, checking) {
  return {
    localVersion,
    remoteVersion: cache.remoteVersion || null,
    comparison: compareGameVersions(localVersion, cache.remoteVersion),
    lastSuccessfulCheckAt: cache.lastSuccessfulCheckAt || null,
    lastAttemptAt: cache.lastAttemptAt || null,
    lastError: cache.lastError || null,
    sourceProfileId: cache.sourceProfileId || null,
    checking,
  };
}

function normalizeError(err) {
  if (err?.statusCode && err?.code) return err;
  if (err?.code === "VERSION_CHECK_INVALID_RESPONSE") {
    return serviceError(502, err.code, "远端版本响应无效");
  }
  if (err?.code === "VERSION_CHECK_UPSTREAM_ERROR") {
    return serviceError(502, err.code, "远端版本服务暂不可用");
  }
  return serviceError(502, "VERSION_CHECK_FAILED", "远端版本检查失败");
}

function serviceError(statusCode, code, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}
```

实现时再核对以下不可变条件：

- `getStatus()` 每次读取 Manifest，但缓存缺失/损坏时返回 `unknown`，不抛出网络或凭据错误。
- `check(profileId)` 在任何 `await` 前设置全局 `checking=true`，并在 `finally` 恢复。
- 只调用 `loadProfileCredentialFields(profileId, ["CTOKEN", "PC_USER_ID", "PC_TOKEN"])`。
- `AbortController` 定时器必须在 `finally` 清理。
- 写入字段固定为 `localVersion`、`remoteVersion`、`comparison`、`lastSuccessfulCheckAt`、`lastAttemptAt`、`lastError`、`sourceProfileId`。
- `lastError` 只含 `{ code, message }`。
- 临时文件名包含 PID、时间和随机片段，rename 后在 `finally` 删除残留临时文件。
- 缓存写失败返回 `500 VERSION_CHECK_CACHE_WRITE_FAILED`，旧缓存保持可解析。
- 业务错误通过 `statusCode` 和 `code` 暴露；消息必须为固定中文安全文案。

- [ ] **Step 8: 把新模块加入语法检查并运行绿态**

在 `package.json` 的 `check` 脚本中加入：

```text
node --check work/system/game-version-query.mjs && node --check work/system/game-version-service.mjs
```

Run: `node --test work/system-game-version-query.test.mjs work/system-game-version-service.test.mjs && npm run check`

Expected: 两个测试文件全部 PASS，`npm run check` 退出码 0。

- [ ] **Step 9: 更新执行记录并提交**

记录 A1、A5、A6、A7、A8 的实际证据，未覆盖项保持未执行。

```bash
git add work/system/game-version-query.mjs work/system-game-version-query.test.mjs work/system/game-version-service.mjs work/system-game-version-service.test.mjs package.json docs/specs/2026-07-20-game-version-console-notice/progress.md docs/specs/2026-07-20-game-version-console-notice/acceptance.md docs/specs/2026-07-20-game-version-console-notice/notes.md
git commit -m "feat(version): 添加全局版本检查服务"
```

---

### Task 3: 系统 API 集成与生命周期隔离

**Files:**
- Modify: `work/system/server.mjs:7-20,29-63,91-182`
- Modify: `work/system-server.test.mjs`
- Modify: `docs/specs/2026-07-20-game-version-console-notice/progress.md`
- Modify: `docs/specs/2026-07-20-game-version-console-notice/acceptance.md`

**Interfaces:**
- Consumes: Task 2 的 `{ getStatus(), check(profileId) }`。
- Produces: GET `/api/system/game-version` 与 POST `/api/system/game-version/check`。
- Compatibility: 现有 `createSystemServer(options)` 调用不需要新增必填参数；测试可注入 `options.gameVersionService`。

- [ ] **Step 1: 写 API 失败测试**

在 `work/system-server.test.mjs` 使用注入服务和 Runner 计数器增加三组测试：

```js
test("game version GET is local-only and POST uses the selected profile", async () => {
  const calls = [];
  const fixture = await createGuardedServerFixture({
    gameVersionService: {
      getStatus: async () => ({ localVersion: "370.0.22", comparison: "unknown" }),
      check: async (profileId) => {
        calls.push(profileId);
        return { localVersion: "370.0.22", remoteVersion: "371.0.1", comparison: "newer" };
      },
    },
  });
  try {
    const read = await (await fetch(`${fixture.base}/api/system/game-version`)).json();
    assert.equal(read.localVersion, "370.0.22");
    assert.deepEqual(calls, []);
    const checked = await postJsonResponse(`${fixture.base}/api/system/game-version/check`, { profileId: "main" });
    assert.equal(checked.status, 200);
    assert.equal(checked.json.comparison, "newer");
    assert.deepEqual(calls, ["main"]);
    assert.deepEqual(fixture.runnerCalls, []);
  } finally {
    await fixture.close();
  }
});
```

另加：

- 缺失/非法 `profileId` 返回 `400 INVALID_PROFILE_ID`，服务不被调用。
- 服务返回账号不存在时保持 `404 PROFILE_NOT_FOUND`。
- POST 缺会话令牌或恶意 Origin 仍由现有守卫返回 403，服务不被调用。
- 注入服务分别抛出 409、422、502、504 时，HTTP 状态和错误码原样、安全地返回，响应不含模拟 Token 和完整上游正文。

扩展 `createGuardedServerFixture(options)`：把 `options.gameVersionService` 传入 `createSystemServer`，并用 `runnerCalls` 记录 Runner 方法调用。对现有 fixture 做以下精确调整：

```js
const runnerCalls = [];
const runner = {
  runtime: async () => ({ activeTasks: [], activeByProfile: {}, runningCount: 0, legacyProcesses: [] }),
  startLoop: async () => { runnerCalls.push("startLoop"); return { profileId: "main" }; },
  runOnce: async () => { runnerCalls.push("runOnce"); return { exitCode: 0 }; },
  stop: async (profileId = null) => {
    runnerCalls.push(["stop", profileId]);
    stopCalls.push(profileId);
    return { stopped: true };
  },
  stopLegacy: async () => { runnerCalls.push("stopLegacy"); return { stopped: false }; },
};

const server = createSystemServer({
  rootDir: dir,
  runtimeDir: path.join(dir, "runtime"),
  profileStore,
  runner,
  gameVersionService: options.gameVersionService,
  localRequestToken: options.localRequestToken,
  legacyMigrator: {
    inspect: async () => ({ complete: false }),
    migrate: async () => ({ migrated: false }),
  },
});

return {
  base: `http://127.0.0.1:${server.port}`,
  stopCalls,
  runnerCalls,
  async close() {
    await server.close().catch(() => {});
    await rm(dir, { recursive: true, force: true });
  },
};
```

- [ ] **Step 2: 运行服务端测试确认红态**

Run: `node --test work/system-server.test.mjs`

Expected: FAIL，GET 为 404 或 POST 未调用注入服务。

- [ ] **Step 3: 注入服务并增加两条路由**

在 `work/system/server.mjs` 导入并创建服务：

```js
import { createGameVersionService } from "./game-version-service.mjs";

const gameVersionService = options.gameVersionService || createGameVersionService({
  rootDir,
  runtimeDir,
  profileStore,
  queryLatestVersion: options.queryLatestGameVersion,
  timeoutMs: options.gameVersionTimeoutMs,
  fs: options.gameVersionFs,
  now: options.gameVersionNow,
});
```

在通用 POST 守卫之后、`profileRoute` 解析之前增加：

```js
if (req.method === "GET" && url.pathname === "/api/system/game-version") {
  sendJson(res, 200, await gameVersionService.getStatus());
  return;
}

if (req.method === "POST" && url.pathname === "/api/system/game-version/check") {
  const body = await requestGuard.readJsonBody(req);
  const profileId = String(body?.profileId || "");
  if (!/^[A-Za-z0-9_-]+$/.test(profileId)) {
    const err = new Error("请选择用于检查版本的账号");
    err.statusCode = 400;
    err.code = "INVALID_PROFILE_ID";
    throw err;
  }
  sendJson(res, 200, await gameVersionService.check(profileId));
  return;
}
```

将此路由放在 `/api/system/stop` 前后均可，但必须位于动态账号路由的 404 分支之前。不要调用 `runner`、`profileOperationCoordinator` 或运行时设置 Store。

- [ ] **Step 4: 运行 API 回归测试**

Run: `node --test work/system-server.test.mjs work/system-local-request-guard.test.mjs`

Expected: PASS，0 失败；现有本地写请求守卫测试继续通过。

- [ ] **Step 5: 更新执行记录并提交**

记录 A2、A4、A5、A6、A9 的 API 证据；不得把 UI 项标记为通过。

```bash
git add work/system/server.mjs work/system-server.test.mjs docs/specs/2026-07-20-game-version-console-notice/progress.md docs/specs/2026-07-20-game-version-console-notice/acceptance.md
git commit -m "feat(version): 暴露手动版本检查接口"
```

---

### Task 4: 控制台全局版本卡片

**Files:**
- Modify: `work/system/public/index.html:12-38`
- Modify: `work/system/public/app.js:34-71,121-147,440-458,1291-1313`
- Modify: `work/system/public/styles.css`
- Modify: `work/system-public-app.test.mjs`
- Modify: `docs/specs/2026-07-20-game-version-console-notice/progress.md`
- Modify: `docs/specs/2026-07-20-game-version-console-notice/acceptance.md`

**Interfaces:**
- Consumes: Task 3 两条 API；POST 使用已有 `api()` 自动附加本地会话令牌。
- Produces: `state.gameVersion`、`state.versionCheckPending`、`checkGameVersion()`、`renderGameVersion()`。
- DOM IDs: `gameVersionPanel`、`localGameVersion`、`remoteGameVersion`、`gameVersionStatus`、`gameVersionCheckedAt`、`gameVersionSource`、`checkGameVersionButton`。

- [ ] **Step 1: 写 UI 失败测试**

在 `work/system-public-app.test.mjs` 新增静态行为测试：

```js
test("system UI exposes a global manual game version check", async () => {
  const [app, index, styles] = await Promise.all([
    readFile("work/system/public/app.js", "utf8"),
    readFile("work/system/public/index.html", "utf8"),
    readFile("work/system/public/styles.css", "utf8"),
  ]);
  assert.match(index, /id="gameVersionPanel"/);
  assert.match(index, /系统共享结果/);
  assert.match(index, /id="checkGameVersionButton"/);
  assert.match(app, /api\("\/api\/system\/game-version"\)/);
  assert.match(app, /profileId: state\.selectedProfileId/);
  assert.match(app, /renderGameVersion\(\)/);
  assert.match(app, /versionCheckPending/);
  assert.match(styles, /\.version-panel\[data-state="newer"\]/);
  assert.match(styles, /@media \(max-width: 720px\)/);
});
```

再加入断言：

- `refreshAll()` GET 全局版本状态，不把 `selectedProfileId` 放进 GET。
- 检查按钮在无账号或请求进行中时禁用。
- POST 请求体使用点击时的当前 `state.selectedProfileId`。
- 账号卡点击逻辑不清空 `state.gameVersion`。
- `unknown`、`same`、`newer`、`older`、`different` 有明确中文文案。
- 错误状态仍渲染 `remoteVersion` 和 `lastSuccessfulCheckAt`。
- 页面没有定时调用 POST；现有 5 秒刷新只触发 GET。

- [ ] **Step 2: 运行 UI 测试确认红态**

Run: `node --test work/system-public-app.test.mjs`

Expected: FAIL，版本卡片和渲染函数尚不存在。

- [ ] **Step 3: 增加版本卡片标记**

在 `index.html` 的 topbar 后、旧进程提示前加入：

```html
<section id="gameVersionPanel" class="version-panel" data-state="unknown">
  <div>
    <span class="eyebrow">GAME VERSION · 系统共享结果</span>
    <strong id="gameVersionStatus">尚未检查远端版本</strong>
    <small id="gameVersionCheckedAt">最近检查：-</small>
  </div>
  <div class="version-values">
    <span>本地 <b id="localGameVersion">-</b></span>
    <span>远端 <b id="remoteGameVersion">-</b></span>
    <span>来源 <b id="gameVersionSource">-</b></span>
  </div>
  <button id="checkGameVersionButton">检查新版本</button>
</section>
```

- [ ] **Step 4: 接入状态加载、手动检查和渲染**

在 `app.js` 的 `state` 增加：

```js
gameVersion: null,
versionCheckPending: false,
```

注册按钮并在 `refreshAll()` 的同一代快照中读取全局 GET：

```js
on("checkGameVersionButton", "click", () => guarded(checkGameVersion));

const [runtime, profilesData, migration, gameVersion] = await Promise.all([
  api("/api/runtime"),
  api("/api/profiles"),
  api("/api/migration/legacy-credentials"),
  api("/api/system/game-version"),
]);
```

保持现有 profile status 获取发生在选中账号确定之后；不要为了此功能重写刷新代次控制。检查函数固定为：

```js
async function checkGameVersion() {
  const profileId = state.selectedProfileId;
  if (!profileId || state.versionCheckPending) return;
  state.versionCheckPending = true;
  renderGameVersion();
  try {
    state.gameVersion = await api("/api/system/game-version/check", {
      method: "POST",
      body: { profileId },
    });
  } catch (err) {
    try {
      state.gameVersion = await api("/api/system/game-version");
    } catch {
      // 保留页面已有的最后成功状态，并继续抛出原始检查错误。
    }
    throw err;
  } finally {
    state.versionCheckPending = false;
    renderGameVersion();
  }
}
```

在 `renderAll()` 调用 `renderGameVersion()`。渲染规则：

```js
const VERSION_COPY = {
  unknown: "尚未检查远端版本",
  same: "当前已是远端最新版本",
  newer: "发现远端新版本",
  older: "本地版本高于远端记录",
  different: "本地与远端版本格式不同",
};

function renderGameVersion() {
  const version = state.gameVersion || {};
  const comparison = VERSION_COPY[version.comparison] ? version.comparison : "unknown";
  const panel = $("gameVersionPanel");
  panel.dataset.state = comparison;
  const baseCopy = state.versionCheckPending ? "正在检查远端版本…" : VERSION_COPY[comparison];
  const errorCopy = version.lastError?.message ? `；本次检查失败：${version.lastError.message}` : "";
  $("gameVersionStatus").textContent = `${baseCopy}${errorCopy}`;
  $("localGameVersion").textContent = version.localVersion || "-";
  $("remoteGameVersion").textContent = version.remoteVersion || "-";
  $("gameVersionSource").textContent = version.sourceProfileId || "-";
  $("gameVersionCheckedAt").textContent = version.lastSuccessfulCheckAt
    ? `最近成功检查：${formatCompactDateTime(version.lastSuccessfulCheckAt)}`
    : "最近成功检查：-";
  const button = $("checkGameVersionButton");
  button.disabled = !state.selectedProfileId || state.versionCheckPending;
  button.textContent = state.versionCheckPending ? "检查中…" : "检查新版本";
  button.title = state.selectedProfileId ? "使用当前选中账号查询远端版本" : "请先选择账号";
}
```

- `data-state` 使用比较值；有 `lastError` 时追加错误文案但不删除成功字段。
- `sourceProfileId` 只显示非敏感 ID。
- 按钮禁用条件为 `!state.selectedProfileId || state.versionCheckPending`。
- 检查中按钮文字为“检查中…”，未选账号时 title 为“请先选择账号”。

- [ ] **Step 5: 增加响应式样式**

在 `styles.css` 复用现有颜色变量：

```css
.version-panel {
  display: grid;
  grid-template-columns: minmax(240px, 1fr) auto auto;
  align-items: center;
  gap: 16px;
  margin: 12px 0;
  padding: 12px 14px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: rgba(13, 27, 30, 0.88);
}

.version-panel[data-state="same"] { border-color: rgba(87, 216, 139, 0.5); }
.version-panel[data-state="newer"] { border-color: rgba(225, 170, 69, 0.7); }
.version-panel[data-state="older"],
.version-panel[data-state="different"] { border-color: var(--line-strong); }
.version-values { display: flex; flex-wrap: wrap; gap: 8px 14px; }

@media (max-width: 720px) {
  .version-panel { grid-template-columns: 1fr; }
  .version-panel button { width: 100%; }
}
```

- [ ] **Step 6: 运行 UI 和语法回归**

Run: `node --test work/system-public-app.test.mjs work/system-ui-copy.test.mjs && node --check work/system/public/app.js`

Expected: PASS，0 失败；页面脚本语法检查退出码 0。

- [ ] **Step 7: 更新执行记录并提交**

记录 A10、A11 的自动证据；M1-M3 在真实浏览器人工检查前保持未执行。

```bash
git add work/system/public/index.html work/system/public/app.js work/system/public/styles.css work/system-public-app.test.mjs docs/specs/2026-07-20-game-version-console-notice/progress.md docs/specs/2026-07-20-game-version-console-notice/acceptance.md
git commit -m "feat(version): 在控制台显示新版本提示"
```

---

### Task 5: 离线集成、便携包与验收记录

**Files:**
- Modify: `docs/specs/2026-07-20-game-version-console-notice/acceptance.md`
- Modify: `docs/specs/2026-07-20-game-version-console-notice/progress.md`
- Modify: `docs/specs/2026-07-20-game-version-console-notice/notes.md` only when a real gap or environment issue exists

**Interfaces:**
- Consumes: Tasks 1-4 完整功能。
- Produces: 可审计的离线验证证据；不默认产生真实网络证据。

- [ ] **Step 1: 运行全部定向测试**

Run:

```powershell
node --test work/system-profile-store.test.mjs work/system-game-version-query.test.mjs work/system-game-version-service.test.mjs work/system-server.test.mjs work/system-local-request-guard.test.mjs work/system-public-app.test.mjs work/system-ui-copy.test.mjs
```

Expected: 所有定向测试通过，0 失败。

- [ ] **Step 2: 运行完整离线门槛**

Run:

```powershell
npm run check
npm test
```

Expected: 两条命令退出码均为 0；记录实际通过数量，不复用旧测试数字。

- [ ] **Step 3: 构建便携控制台**

Run: `npm run package-system`

Expected: 退出码 0；产物包含两个新生产模块、页面三文件和本地 Manifest，不包含 `runtime/status/game-version-status.json` 中的本机检查历史。

如打包脚本按现有 `work/system` 目录递归复制，无需修改打包代码；必须通过产物文件检查证明新模块存在。

- [ ] **Step 4: 执行无网络本机 UI 烟测**

启动便携控制台后只验证：

1. 页面显示本地版本和“系统共享结果”。
2. 未选择账号时按钮禁用。
3. GET `/api/system/game-version` 返回 200，未创建版本缓存、未出现账号解密日志、未启动 Worker。
4. 通过测试注入或预置脱敏缓存验证五种状态、失败保留和账号切换不清空结果。
5. 桌面宽度与小于 720px 的窄屏布局不遮挡已有任务按钮。
6. 停止便携控制台，确认没有遗留服务锁或任务进程。

Expected: M1-M3 有截图或明确人工步骤证据；M4 仍保持“未授权，未执行”。

- [ ] **Step 5: 检查敏感信息与副作用边界**

Run:

```powershell
rg -n "CTOKEN|PC_TOKEN|BABI_TOKEN|OPEN_ID|cookie|pkgUrl" runtime/status/game-version-status.json runtime/logs -g "*version*" -g "*.json" -g "*.log"
```

Expected: 新版本缓存和相关日志不命中真实敏感字段或下载地址；测试 fixture 的占位字段只允许存在于测试源码，不进入 runtime 产物。

- [ ] **Step 6: 更新验收记录**

- 将 A1-A14 和 M1-M3 按本轮新鲜证据标记为已验证或失败。
- M4 必须保持“未授权，未执行”，除非用户在本步骤之后给出新的明确授权。
- 在 `progress.md` 记录实际命令、退出码、测试数量、便携产物路径和人工检查结论。
- 如果发现上游格式或便携路径问题，在 `notes.md` 记录，不修改冻结的 `spec.md`。

- [ ] **Step 7: 提交离线验收记录**

```bash
git add docs/specs/2026-07-20-game-version-console-notice/acceptance.md docs/specs/2026-07-20-game-version-console-notice/progress.md docs/specs/2026-07-20-game-version-console-notice/notes.md
git commit -m "test(version): 记录控制台版本提示离线验收"
```

- [ ] **Step 8: 单独请求真实查询授权**

只有离线门槛全部通过后，向用户说明将使用哪个当前选中账号、只调用哪个元数据接口、不会下载或启动 Worker，并等待明确授权。未获授权时停止在此处，不把 M4 标记为阻塞整体离线完成。

## Final Review Checklist

- [ ] 五个冻结规格文件仍为 `Status: Frozen`，`spec.md` 未被实现阶段修改。
- [ ] `GET /api/system/game-version` 的调用链没有账号 Store 和网络查询。
- [ ] `POST /api/system/game-version/check` 只请求三个字段，只解密两个字段。
- [ ] 源码中没有版本检查调用 Runner、运行锁、循环调度、下载或解包函数。
- [ ] 所有错误响应和缓存均是脱敏结构，失败保留最近成功结果。
- [ ] 页面账号切换不清空全局结果，按钮只改变下一次查询的账号来源。
- [ ] 无后台 POST、无自动重试、无人工批准入口、无版本门禁。
- [ ] 定向测试、`npm run check`、`npm test`、便携构建和无网络 UI 烟测均有本轮证据。
- [ ] M4 在没有新授权时仍为“未授权，未执行”。
