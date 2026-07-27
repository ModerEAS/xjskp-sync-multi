# 组团订单自动化实施计划

> 2026-07-27 修订：本文件保留最初实施任务的历史记录。凡涉及 1.5 秒提前截止、
> 55 秒客户端规则、滚动刷新窗口、WebSocket 固定业务超时和逐事件文件写入的内容，
> 均已由 `source-alignment.md` 与更新后的 `spec.md` 替换，不得按旧步骤恢复。

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 `xjskp-sync-multi-next` 中实现免费、可恢复、不会堵塞普通循环的组团订单自动化，并为每次挑战生成账号隔离的 JSON 账本和自包含 HTML。

**Architecture:** 新增纯状态模块、执行器和归档模块；`garden-state.mjs` 只负责增量深合并，`inspect-garden-dryrun.mjs` 只负责把执行器接入启动及每笔居民订单后的同步点。控制台通过独立的只读分页接口读取当前账号归档，运行停止通过账号级停止标记和短暂优雅退出完成最终刷盘。

**Tech Stack:** Node.js 22+、ESM、`node:test`、原生 `fs/path/crypto/http`、当前 WebSocket 请求封装、当前本地静态控制台。

## Global Constraints

- 只修改 `xjskp-sync-multi-next`；`xjskp-sync-multi` 保持不变。
- 游戏客户端事实基线固定为 `370.0.22`，静态配置从当前 `getDefaultStaticConfigPath()` 解析。
- 只允许免费接单 `{isAgree:true,isCost:false}`；禁止任何 `{isCost:true}` 请求。
- 禁止自动购买鲜花，库存足够就提交，库存不足就刷新。
- `submitOrder`、`refreshOrder` 串行；滚动 1 秒窗口内 `refreshOrder` 最多 4 次。
- 服务端挑战窗口为 50 秒；本地保留 1500 毫秒安全余量；执行器硬超时为 55 秒。
- 最大订单数为 160；单次挑战请求总上限为 400；连续相同业务状态上限为 8。
- 同一账号只允许一个组团执行器；不同账号不得共享锁、归档或控制台结果。
- JSON 每个业务事件后原子落盘；HTML 最多每 225 毫秒合并刷新一次，退出时强制刷新。
- 无关版本提示、无关配置更新和普通同步增量不得关闭组团能力，也不得堵塞下一循环或下一次启动。
- 未获得单独授权前，只运行模拟请求；不得调用真实 `gs.orderTeam.*` 接口。
- 当前基线门禁：`npm.cmd run check` 通过；`npm.cmd test` 为 `443 tests / 443 pass / 0 fail`。
- 每个任务只暂存本任务列出的文件；不得暂存或覆盖现有 `client-analysis` 改动。
- 除 Git 步骤外，所有 `Run:` 命令的工作目录都是 `xjskp-sync-multi-next`；所有 `git add/commit/status` 命令的工作目录都是仓库根目录 `E:\00__company_code\Codex\xjskp`。

---

## 文件结构

### 新增文件

- `xjskp-sync-multi-next/work/team-order-state.mjs`：配置解码、状态归一化、兼容检查、暂存订单选择。
- `xjskp-sync-multi-next/work/team-order-state.test.mjs`：纯状态和配置契约测试。
- `xjskp-sync-multi-next/work/team-order-archive.mjs`：稳定 `runId`、JSON 账本、HTML 渲染、原子写入和合并刷新。
- `xjskp-sync-multi-next/work/team-order-archive.test.mjs`：账号隔离、恢复、转义、写入节奏测试。
- `xjskp-sync-multi-next/work/team-order-runner.mjs`：免费状态机、串行请求、限速、幂等、超时和运行锁。
- `xjskp-sync-multi-next/work/team-order-runner.test.mjs`：全模拟执行器测试。
- `xjskp-sync-multi-next/work/automation-stop.mjs`：账号级停止标记的创建、读取、清理。
- `xjskp-sync-multi-next/work/automation-stop.test.mjs`：停止标记不会污染其他账号或下一次启动。
- `xjskp-sync-multi-next/work/system/team-order-artifacts.mjs`：分页列出归档并校验安全文件名。
- `xjskp-sync-multi-next/work/system-team-order-artifacts.test.mjs`：分页、路径穿越、账号隔离测试。

### 修改文件

- `xjskp-sync-multi-next/work/garden-state.mjs`：增加 `orderTeamTot.orderTeam` 专用深合并。
- `xjskp-sync-multi-next/work/garden-state.test.mjs`：覆盖稀疏组团响应和背包增量。
- `xjskp-sync-multi-next/work/order-state.mjs`：把 49/99 固定保护改为能力条件保护。
- `xjskp-sync-multi-next/work/order-state.test.mjs`：覆盖能力就绪、降级和无关更新。
- `xjskp-sync-multi-next/work/inspect-garden-dryrun.mjs`：经验保护、启动接管、逐笔订单接管、停止信号和状态摘要。
- `xjskp-sync-multi-next/work/inspect-garden-cycle.test.mjs`：模拟完整挑战以及循环不中断。
- `xjskp-sync-multi-next/work/system/automation-worker.mjs`：接收停止消息并等待最终归档刷盘。
- `xjskp-sync-multi-next/work/system/process-manager.mjs`：注入停止路径、优雅停止后再强制终止。
- `xjskp-sync-multi-next/work/system-process-manager.test.mjs`：覆盖优雅停止和残留标记清理。
- `xjskp-sync-multi-next/work/system/server.mjs`：组团历史分页 API 和安全 HTML 制品路由。
- `xjskp-sync-multi-next/work/system/public/index.html`：组团记录入口容器。
- `xjskp-sync-multi-next/work/system/public/app.js`：随账号切换加载当前账号记录。
- `xjskp-sync-multi-next/work/system/public/styles.css`：记录列表样式。
- `xjskp-sync-multi-next/work/system-server.test.mjs`：API、账号隔离、路径穿越和分页测试。
- `xjskp-sync-multi-next/package.json`：把新增模块加入 `npm run check`。
- `docs/specs/2026-07-24-team-order-automation/acceptance.md`：只在测试证据产生后勾选通过项。
- `docs/specs/2026-07-24-team-order-automation/progress.md`：记录实现、测试和剩余实机门禁。

---

### Task 1: 冻结组团配置、状态和兼容契约

**Files:**

- Create: `xjskp-sync-multi-next/work/team-order-state.mjs`
- Create: `xjskp-sync-multi-next/work/team-order-state.test.mjs`

**Interfaces:**

- Consumes: `findConfigTable(config, "c_orderTeam")`、`decodeConfigRows(table, "c_orderTeam")`、`getBag(sync)`。
- Produces:
  - `TEAM_ORDER_IFACES`
  - `loadTeamOrderConfig(filePath)`
  - `summarizeTeamOrder(syncValue, options)`
  - `evaluateTeamOrderCapability(syncValue, config, options)`
  - `selectEarliestStoredOrder(storedOrders, nowMs)`

- [ ] **Step 1: 写配置解码失败测试**

```js
test("loadTeamOrderConfig decodes the current c_orderTeam contract", () => {
  const config = loadTeamOrderConfig();
  assert.deepEqual(config.triggerCounts, [50, 100]);
  assert.equal(config.durationSeconds, 50);
  assert.equal(config.maxOrderNum, 160);
  assert.equal(config.refreshPerSecond, 4);
  assert.equal(config.storeSeconds, 1800);
  assert.deepEqual(config.paidRenewCost, [1, 60]);
  assert.equal(config.orders.get(1).flowerNum, 15);
});
```

- [ ] **Step 2: 运行状态模块测试并观察预期失败**

Run: `node --test work/team-order-state.test.mjs`

Expected: FAIL，原因是 `team-order-state.mjs` 尚不存在。

- [ ] **Step 3: 实现真实配置解码和固定接口表**

```js
export const TEAM_ORDER_IFACES = Object.freeze({
  takeOrder: "gs.orderTeam.takeOrder",
  submitOrder: "gs.orderTeam.submitOrder",
  refreshOrder: "gs.orderTeam.refreshOrder",
  recvRwd: "gs.orderTeam.recvRwd",
  storeOrder: "gs.orderTeam.storeOrder",
  takeStoredOrder: "gs.orderTeam.takeStoredOrder",
});

export const TEAM_ORDER_SCHEMA_NAMES = Object.freeze({
  takeOrder: "G.GS.orderTeamIface.IArg_takeOrder",
  submitOrder: "G.GS.orderTeamIface.IArg_submitOrder",
  refreshOrder: "G.GS.orderTeamIface.IArg_refreshOrder",
  recvRwd: "G.GS.orderTeamIface.IArg_recvRwd",
  storeOrder: "G.GS.orderTeamIface.IArg_storeOrder",
  takeStoredOrder: "G.GS.orderTeamIface.IArg_takeStoredOrder",
});

export function loadTeamOrderConfig(filePath = getDefaultStaticConfigPath()) {
  const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
  const rows = decodeConfigRows(findConfigTable(raw, "c_orderTeam"), "c_orderTeam");
  const globals = rows.find((row) => Number(row.id) === -1);
  const orders = new Map(
    rows
      .filter((row) => Number(row.id) > 0)
      .map((row) => [Number(row.id), {
        orderNum: Number(row.id),
        flowerNum: Number(row.flowerNum),
        magnification: Number(row.magnification),
        magnificationShow: row.magnificationShow || null,
      }]),
  );
  return {
    sourcePath: filePath,
    triggerCounts: globals.$orderNeed.map(Number),
    durationSeconds: Number(globals.$orderTeamTime),
    maxOrderNum: Number(globals.$orderMax),
    refreshPerSecond: Number(globals.$orderMaxSecond),
    storeSeconds: Number(globals.$storeTime),
    paidRenewCost: globals.$orderTeamBuyCost,
    rewardBase: globals.$orderRwdBase,
    orders,
  };
}
```

- [ ] **Step 4: 写状态归一化、到期、暂存排序和兼容检查测试**

```js
function fixtureTeamConfig() {
  return {
    durationSeconds: 50,
    maxOrderNum: 160,
    refreshPerSecond: 4,
    orders: new Map(Array.from({ length: 160 }, (_, index) => [
      index + 1,
      { orderNum: index + 1, flowerNum: 15 },
    ])),
  };
}

test("summarizeTeamOrder treats a timed-out status 2 as status 3", () => {
  const status = summarizeTeamOrder({
    orderTeamTot: { orderTeam: { status: 2, startTime: 1_000, orderNum: 9, flowerId: 23001 } },
    $usrTot: { data: { bag: { 23001: 20 } } },
  }, {
    config: fixtureTeamConfig(),
    nowMs: 51_001,
    flowerNames: { 23001: "白百合" },
  });
  assert.equal(status.effectiveStatus, 3);
  assert.equal(status.expiredByServerTime, true);
});

test("selectEarliestStoredOrder ignores expired rows and selects the earliest expiry", () => {
  const selected = selectEarliestStoredOrder([
    { npcId: 2, expireTime: 9_000 },
    { npcId: 3, expireTime: 4_000 },
    { npcId: 4, expireTime: 500 },
  ], 1_000);
  assert.equal(selected.npcId, 3);
});

test("evaluateTeamOrderCapability checks only team config, state, and schemas", () => {
  const schemas = Object.fromEntries(
    Object.values(TEAM_ORDER_SCHEMA_NAMES).map((name) => [name, {}]),
  );
  schemas[TEAM_ORDER_SCHEMA_NAMES.takeOrder] = { isAgree: 0, isCost: 1 };
  schemas[TEAM_ORDER_SCHEMA_NAMES.takeStoredOrder] = { npcId: 0 };
  const capability = evaluateTeamOrderCapability(
    { orderTeamTot: { orderTeam: { status: 0 } } },
    fixtureTeamConfig(),
    { schemas, gameVersionNotice: { updateAvailable: true } },
  );
  assert.equal(capability.ready, true);
});
```

- [ ] **Step 5: 实现状态归一化和专属兼容检查**

```js
export function evaluateTeamOrderCapability(syncValue, config, options = {}) {
  const schemas = options.schemas || {};
  const order = syncValue?.orderTeamTot?.orderTeam;
  const configReady = config?.orders instanceof Map
    && config.orders.size === 160
    && config.durationSeconds === 50
    && config.maxOrderNum === 160
    && config.refreshPerSecond === 4;
  const statusReady = order == null
    || [0, 1, 2, 3].includes(Number(order.status || 0));
  const activeFieldsReady = Number(order?.status) !== 2
    || (Number(order.orderNum) > 0 && Number(order.flowerId) > 0 && order.startTime != null);
  const interfacesReady = Object.values(TEAM_ORDER_SCHEMA_NAMES)
    .every((name) => Object.hasOwn(schemas, name));
  const takeOrderSchema = schemas[TEAM_ORDER_SCHEMA_NAMES.takeOrder] || {};
  const takeStoredOrderSchema = schemas[TEAM_ORDER_SCHEMA_NAMES.takeStoredOrder] || {};
  const argsReady = Object.hasOwn(takeOrderSchema, "isAgree")
    && Object.hasOwn(takeOrderSchema, "isCost")
    && Object.hasOwn(takeStoredOrderSchema, "npcId");
  return {
    ready: Boolean(configReady && statusReady && activeFieldsReady && interfacesReady && argsReady),
    configReady,
    statusReady,
    activeFieldsReady,
    interfacesReady,
    argsReady,
  };
}
```

兼容检查只能读取 `c_orderTeam`、`orderTeamTot.orderTeam`、当前运行包 `extractSchemas()` 的六个组团请求参数模型和 `TEAM_ORDER_IFACES`；不得读取全局客户端版本提示状态。

- [ ] **Step 6: 运行模块测试**

Run: `node --test work/team-order-state.test.mjs`

Expected: PASS。

- [ ] **Step 7: 提交本任务**

```bash
git add xjskp-sync-multi-next/work/team-order-state.mjs xjskp-sync-multi-next/work/team-order-state.test.mjs
git commit -m "feat(team-order): add state and capability contract"
```

---

### Task 2: 深合并组团状态和背包增量

**Files:**

- Modify: `xjskp-sync-multi-next/work/garden-state.mjs:448-528,1010-1090`
- Modify: `xjskp-sync-multi-next/work/garden-state.test.mjs`

**Interfaces:**

- Consumes: `mergeGameSync(base, update)`。
- Produces: `mergeGameSync` 对 `orderTeamTot.orderTeam` 的字段保留、嵌套 map 合并和显式数组替换。

- [ ] **Step 1: 写稀疏响应失败测试**

```js
test("mergeGameSync preserves sparse team order fields and replaces explicit stored orders", () => {
  const base = {
    orderTeamTot: {
      orderTeam: {
        status: 2,
        startTime: 1_000,
        activeTime: 900,
        orderNum: 7,
        flowerId: 23001,
        rwd: { 2: 100 },
        highCntMap: { 4: 2 },
        storedOrders: [{ npcId: 2, expireTime: 9_000 }],
      },
    },
  };
  const update = {
    orderTeamTot: {
      orderTeam: {
        orderNum: 8,
        rwd: { 11: 200 },
        storedOrders: [],
      },
    },
  };
  const merged = mergeGameSync(base, update);
  assert.equal(merged.orderTeamTot.orderTeam.startTime, 1_000);
  assert.equal(merged.orderTeamTot.orderTeam.flowerId, 23001);
  assert.deepEqual(merged.orderTeamTot.orderTeam.rwd, { 2: 100, 11: 200 });
  assert.deepEqual(merged.orderTeamTot.orderTeam.storedOrders, []);
});
```

- [ ] **Step 2: 运行测试并观察字段丢失**

Run: `node --test work/garden-state.test.mjs`

Expected: FAIL，当前顶层 spread 会覆盖整个 `orderTeamTot`。

- [ ] **Step 3: 实现专用深合并**

```js
function mergeOrderTeam(baseOrder = {}, updateOrder = {}) {
  const out = { ...baseOrder, ...updateOrder };
  if (baseOrder.rwd || updateOrder.rwd) {
    out.rwd = { ...(baseOrder.rwd || {}), ...(updateOrder.rwd || {}) };
  }
  if (baseOrder.highCntMap || updateOrder.highCntMap) {
    out.highCntMap = { ...(baseOrder.highCntMap || {}), ...(updateOrder.highCntMap || {}) };
  }
  if (!hasOwn(updateOrder, "storedOrders") && hasOwn(baseOrder, "storedOrders")) {
    out.storedOrders = baseOrder.storedOrders;
  }
  return out;
}

function mergeOrderTeamTot(baseTot = {}, updateTot = {}) {
  const out = { ...baseTot, ...updateTot };
  if (baseTot.orderTeam || updateTot.orderTeam) {
    out.orderTeam = mergeOrderTeam(baseTot.orderTeam || {}, updateTot.orderTeam || {});
  }
  return out;
}
```

在 `mergeGameSync` 中显式调用：

```js
if (base?.orderTeamTot || update?.orderTeamTot) {
  out.orderTeamTot = mergeOrderTeamTot(base?.orderTeamTot || {}, update?.orderTeamTot || {});
}
```

- [ ] **Step 4: 增加背包扣减与奖励增量回归测试**

验证组团响应中的 `$usrTot.itemAddChg` 仍由既有 `mergeUsrTot` 处理，不能在组团合并中二次扣减或二次加奖。

- [ ] **Step 5: 运行同步测试**

Run: `node --test work/garden-state.test.mjs`

Expected: PASS。

- [ ] **Step 6: 提交本任务**

```bash
git add xjskp-sync-multi-next/work/garden-state.mjs xjskp-sync-multi-next/work/garden-state.test.mjs
git commit -m "feat(team-order): merge sparse team order sync"
```

---

### Task 3: 账号隔离 JSON 账本和自包含 HTML

**Files:**

- Create: `xjskp-sync-multi-next/work/team-order-archive.mjs`
- Create: `xjskp-sync-multi-next/work/team-order-archive.test.mjs`

**Interfaces:**

- Consumes: `statusDir = process.env.STATUS_DOC_DIR`、账号 `profileId/uid/label/serverIdx`、归一化事件。
- Produces:
  - `createTeamOrderRunId(identity)`
  - `createTeamOrderArchive(options)`
  - archive methods `start()`, `append(event)`, `finish(result)`, `flush()`

- [ ] **Step 1: 写稳定标识、隔离路径和事件落盘失败测试**

```js
test("team order archive reuses one run id and writes under one profile", async () => {
  const statusDir = await fs.mkdtemp(path.join(os.tmpdir(), "team-order-archive-"));
  const runId = createTeamOrderRunId({
    profileId: "p1",
    uid: "u1",
    startTime: 1_000,
    activeTime: 900,
  });
  const archive = createTeamOrderArchive({
    statusDir,
    profileId: "p1",
    uid: "u1",
    runId,
    now: () => new Date("2026-07-24T00:00:00.000Z"),
  });
  await archive.start({ trigger: "resident-board-50", initialOrderNum: 1 });
  await archive.append({
    action: "submit",
    status: "success",
    flowerId: 23001,
    flowerName: "白百合",
    need: 15,
    inventoryBefore: 20,
    inventoryAfter: 5,
    orderNumBefore: 1,
    orderNumAfter: 2,
  });
  await archive.finish({ finalStatus: "completed", finalOrderNum: 2 });
  const ledger = JSON.parse(await fs.readFile(path.join(statusDir, "team-orders", `${runId}.json`), "utf8"));
  assert.equal(ledger.events.length, 1);
  assert.equal(ledger.paidRenew, false);
  await fs.rm(statusDir, { recursive: true, force: true });
});
```

- [ ] **Step 2: 运行归档测试并观察预期失败**

Run: `node --test work/team-order-archive.test.mjs`

Expected: FAIL，归档模块尚不存在。

- [ ] **Step 3: 实现稳定 `runId` 和安全路径**

```js
export function createTeamOrderRunId(identity) {
  const stable = [
    identity.profileId,
    identity.uid,
    identity.startTime,
    identity.activeTime ?? identity.createdTime,
  ].map((value) => String(value ?? "")).join("|");
  return createHash("sha256").update(stable).digest("hex").slice(0, 24);
}

function assertSafeSegment(value, label) {
  if (!/^[A-Za-z0-9_-]+$/.test(String(value || ""))) {
    throw new Error(`Invalid ${label}`);
  }
}
```

- [ ] **Step 4: 实现 JSON 原子写和 225 毫秒 HTML 合并刷新**

`append(event)` 必须先追加内存事件、再 `await` JSON 原子写；HTML 只安排单个 225 毫秒定时器。`finish()` 和 `flush()` 必须取消定时器并等待最终 HTML 原子写完成。

- [ ] **Step 5: 实现完整 HTML 转义和列表**

```js
function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
```

HTML 必须包含账号、区服、触发来源、开始结束时间、初末订单号、提交/刷新/失败计数、累计花朵消耗、奖励、最终状态、“付费续单：否”，以及规格中的九列表格。

- [ ] **Step 6: 增加恢复、转义和写入失败测试**

测试同一 `runId` 重新 `start()` 会读取原 JSON 并继续追加；花名 `<script>` 被转义；HTML 写入失败只进入 `archiveErrors`，不阻止下一次 `append()`。

- [ ] **Step 7: 运行归档测试**

Run: `node --test work/team-order-archive.test.mjs`

Expected: PASS。

- [ ] **Step 8: 提交本任务**

```bash
git add xjskp-sync-multi-next/work/team-order-archive.mjs xjskp-sync-multi-next/work/team-order-archive.test.mjs
git commit -m "feat(team-order): add isolated run archive"
```

---

### Task 4: 免费状态机、限时提交和请求幂等

**Files:**

- Create: `xjskp-sync-multi-next/work/team-order-runner.mjs`
- Create: `xjskp-sync-multi-next/work/team-order-runner.test.mjs`

**Interfaces:**

- Consumes: Task 1 状态模块、Task 2 `mergeGameSync`、Task 3 archive。
- Produces:
  - `createTeamOrderRunner(deps)`
  - runner methods `handle(syncValue, context)`, `requestStop(reason)`, `flush()`
  - result `{syncValue, handled, actionCount, submittedCount, refreshedCount, finalReason, capability}`

`createTeamOrderRunner(deps)` 的依赖签名固定为：

```js
{
  profileId,
  uid,
  request,             // async (iface, args, label) => { value, dsName, errMsg }
  mergeSync,           // (base, update) => merged
  refreshTruth,        // async (syncValue, label) => syncValue
  getExperienceGuard,  // (syncValue) => { blocked, reasonText }
  createArchive,       // (identity) => { start, append, finish, flush }
  nowMs,               // () => epoch milliseconds
  monotonicMs,         // () => monotonic milliseconds
  sleep,               // async (milliseconds) => void
  signal,              // AbortSignal | null
  shouldStop,          // async () => null | { reason }
}
```

测试文件先定义以下无网络 fixture：

```js
function syncWithTeam(orderTeam, bag = {}) {
  return {
    orderTeamTot: { orderTeam },
    $usrTot: { data: { id: "u1", bag } },
  };
}

function response(value) {
  return { value, dsName: null, errMsg: null };
}

function fixtureRunnerConfig() {
  return {
    durationSeconds: 50,
    maxOrderNum: 160,
    refreshPerSecond: 4,
    orders: new Map(Array.from({ length: 160 }, (_, index) => [
      index + 1,
      { orderNum: index + 1, flowerNum: 15 },
    ])),
  };
}

function createFixtureRunner(overrides = {}) {
  let monotonic = 0;
  const archive = {
    async start() {},
    async append() {},
    async finish() {},
    async flush() {},
  };
  return createTeamOrderRunner({
    profileId: "p1",
    uid: "u1",
    request: async () => response({}),
    mergeSync: mergeGameSync,
    refreshTruth: async (syncValue) => syncValue,
    getExperienceGuard: () => ({ blocked: false, reasonText: null }),
    createArchive: () => archive,
    nowMs: () => 10_000 + monotonic,
    monotonicMs: () => monotonic,
    sleep: async (milliseconds) => {
      monotonic += milliseconds;
    },
    signal: null,
    shouldStop: async () => null,
    ...overrides,
  });
}
```

- [ ] **Step 1: 写免费接受和付费禁区失败测试**

```js
test("status 1 only accepts the free order", async () => {
  const requests = [];
  const runner = createFixtureRunner({
    request: async (iface, args) => {
      requests.push({ iface, args });
      return response(syncWithTeam({ status: 0 }));
    },
  });
  await runner.handle(syncWithTeam({ status: 1 }), {
    trigger: "resident-order",
    config: fixtureRunnerConfig(),
  });
  assert.deepEqual(requests[0], {
    iface: TEAM_ORDER_IFACES.takeOrder,
    args: { isAgree: true, isCost: false },
  });
  assert.equal(requests.some((item) => item.args?.isCost === true), false);
});
```

- [ ] **Step 2: 写暂存恢复、结算和空状态测试**

覆盖：

- `status=0` 且无有效暂存时零请求返回。
- `status=0` 且有暂存时只调用 `{npcId}` 的 `takeStoredOrder`，选择最早过期项。
- `status=3` 调用 `recvRwd`；若响应未知则先 `refreshTruth`，同步后不再是 `3` 才按幂等完成。
- 经验保护已经阻止新挑战时不调用 `takeOrder`；允许暂存的 `status=1` 只尝试一次 `storeOrder`。

- [ ] **Step 3: 运行执行器测试并观察预期失败**

Run: `node --test work/team-order-runner.test.mjs`

Expected: FAIL，执行器尚不存在。

- [ ] **Step 4: 实现单账号运行锁和状态分派**

```js
export function createTeamOrderRunner(deps) {
  let inFlight = null;
  let stopReason = null;

  return {
    handle(syncValue, context = {}) {
      if (inFlight) return inFlight;
      inFlight = runLocked(syncValue, context)
        .finally(() => {
          inFlight = null;
        });
      return inFlight;
    },
    requestStop(reason = "user-stop") {
      stopReason = reason;
    },
    async flush() {
      await inFlight?.catch(() => {});
    },
  };
}
```

`runLocked` 每次动作前必须检查 `stopReason`、`AbortSignal` 和停止标记；不得并行发送请求。

- [ ] **Step 5: 写库存足够提交与库存不足刷新测试**

```js
test("active challenge submits enough stock and refreshes shortage serially", async () => {
  const calls = [];
  let activeRequestCount = 0;
  let maxActiveRequestCount = 0;
  const runner = createFixtureRunner({
    request: async (iface) => {
      activeRequestCount += 1;
      maxActiveRequestCount = Math.max(maxActiveRequestCount, activeRequestCount);
      try {
        calls.push(iface);
        if (iface === TEAM_ORDER_IFACES.submitOrder) {
          return response(syncWithTeam(
            { status: 2, startTime: 1_000, orderNum: 2, flowerId: 23002 },
            { 23001: 0, 23002: 0 },
          ));
        }
        if (iface === TEAM_ORDER_IFACES.refreshOrder) {
          return response(syncWithTeam(
            { status: 3, startTime: 1_000, orderNum: 2, flowerId: 23003 },
            { 23002: 0 },
          ));
        }
        return response({});
      } finally {
        activeRequestCount -= 1;
      }
    },
  });
  const result = await runner.handle(syncWithTeam(
    { status: 2, startTime: 1_000, orderNum: 1, flowerId: 23001 },
    { 23001: 15, 23002: 0 },
  ), {
    trigger: "startup",
    config: fixtureRunnerConfig(),
  });
  assert.deepEqual(calls, [
    TEAM_ORDER_IFACES.submitOrder,
    TEAM_ORDER_IFACES.refreshOrder,
    TEAM_ORDER_IFACES.recvRwd,
  ]);
  assert.equal(maxActiveRequestCount, 1);
  assert.equal(result.submittedCount, 1);
  assert.equal(result.refreshedCount, 1);
});
```

- [ ] **Step 6: 实现响应驱动的挑战子循环**

核心循环必须按以下顺序执行：

```js
while (true) {
  assertCanContinue();
  const before = summarizeTeamOrder(currentSync, stateOptions());
  if (before.effectiveStatus !== 2) break;
  const orderConfig = config.orders.get(before.orderNum);
  if (!orderConfig) return finish("missing-order-config");
  if (before.inventory >= orderConfig.flowerNum) {
    currentSync = await executeAndConfirm("submit", TEAM_ORDER_IFACES.submitOrder, {}, before);
  } else {
    await refreshLimiter.acquire();
    currentSync = await executeAndConfirm("refresh", TEAM_ORDER_IFACES.refreshOrder, {}, before);
  }
}
```

`executeAndConfirm` 必须记录请求前和响应后订单号、花 ID、需求量和库存；只根据合并后的服务端状态确认成功，不能本地自增 `orderNum`。

- [ ] **Step 7: 实现滚动限速和确定终止常量**

```js
export const TEAM_ORDER_LIMITS = Object.freeze({
  safetyMarginMs: 1_500,
  hardTimeoutMs: 55_000,
  maxRequests: 400,
  maxSameState: 8,
});
```

滚动限速器保存最近一次秒内的刷新单调时间戳；第 5 个刷新必须等待最早时间戳离开 1000 毫秒窗口。`submitOrder` 不使用该限速器。

- [ ] **Step 8: 增加时间、160 单、重复状态、请求上限和超时测试**

使用注入的 `nowMs()`、`monotonicMs()`、`sleep(ms)`，无需真实等待。分别断言最终原因：

- `server-window-ended`
- `order-max-reached`
- `hard-timeout`
- `same-state-limit`
- `request-limit`
- `request-timeout-resynced`

- [ ] **Step 9: 增加每事件归档测试**

断言接受、提交、库存不足、刷新、结算、恢复、停止、失败都会调用一次 `archive.append()`；最终总会调用 `archive.finish()` 和 `archive.flush()`。

- [ ] **Step 10: 运行执行器测试**

Run: `node --test work/team-order-runner.test.mjs`

Expected: PASS，且测试中不存在 `isCost:true`。

- [ ] **Step 11: 提交本任务**

```bash
git add xjskp-sync-multi-next/work/team-order-runner.mjs xjskp-sync-multi-next/work/team-order-runner.test.mjs
git commit -m "feat(team-order): add free challenge runner"
```

---

### Task 5: 接入经验保护、逐笔居民订单和 49/99 条件保护

**Files:**

- Modify: `xjskp-sync-multi-next/work/order-state.mjs:50-53,225-255,1294-1347`
- Modify: `xjskp-sync-multi-next/work/order-state.test.mjs:474-567`
- Modify: `xjskp-sync-multi-next/work/inspect-garden-dryrun.mjs:343-351,4026-4300,7748-7850,8809-8895`
- Modify: `xjskp-sync-multi-next/work/inspect-garden-cycle.test.mjs:4316-4369`

**Interfaces:**

- Consumes: `evaluateTeamOrderCapability`、`createTeamOrderRunner`。
- Produces: `handleTeamOrderCheckpoint(syncValue, context)`，每次返回服务端合并后的最新 `syncValue`。

- [ ] **Step 1: 把旧“明确不处理组团”测试改为启动接管失败测试**

原测试 `runGardenCycle no longer handles or displays team orders` 改为：

```js
test("runGardenCycle resumes an active team order before normal order work", async () => {
  const result = await runGardenCycle(ws, "token", activeTeamSync, 1);
  assert.equal(requestLog[0].iface, "gs.usrLand.refresh");
  assert.ok(requestLog.some((item) => item.iface === "gs.orderTeam.submitOrder"));
  assert.equal(requestLog.some((item) => item.args?.isCost === true), false);
  assert.equal(result.orderTeamTot.orderTeam.status, 3);
});
```

- [ ] **Step 2: 写 49/99 能力条件失败测试**

```js
function syncAtResidentTotal49() {
  return {
    $usrTot: {
      data: { bag: { 23001: 99 } },
      cntMap: {
        105: { type: 105, tdyCnt: 41 },
        109: { type: 109, tdyCnt: 4 },
        116: { type: 116, tdyCnt: 5 },
      },
    },
    orderFlowerTot: {
      orderFlower: {
        orderSatin: { flowers: [[23001, 3]], finishCnt: 9, isVideo: 0 },
        orderDecorate: { flowers: [[23001, 3]], finishCnt: 7, isVideo: 0 },
      },
    },
  };
}

test("team capability removes 49 and 99 stops without reacting to unrelated version notice", () => {
  const status = summarizeOrderFlowerStatus(syncAtResidentTotal49(), {
    teamOrderCapability: { ready: true },
    gameVersionNotice: { updateAvailable: true },
  });
  assert.equal(status.residentBoard.pauseSpecialOrders, false);
  assert.equal(getAutoSubmitOrderActions(status, { teamOrderReady: true }).length, 2);
});

test("failed team capability restores the 49 and 99 stop", () => {
  const status = summarizeOrderFlowerStatus(syncAtResidentTotal49(), {
    teamOrderCapability: { ready: false },
  });
  assert.equal(status.residentBoard.pauseSpecialOrders, true);
  assert.deepEqual(getAutoSubmitOrderActions(status, { teamOrderReady: false }), []);
});
```

- [ ] **Step 3: 运行订单和循环测试并观察预期失败**

Run: `node --test work/order-state.test.mjs work/inspect-garden-cycle.test.mjs`

Expected: FAIL，能力参数和执行器接入尚未实现。

- [ ] **Step 4: 实现 49/99 条件保护**

`summarizeOrderFlowerStatus` 只在 `teamOrderCapability.ready !== true` 时设置 `pauseSpecialOrders`。`getAutoSubmitOrderActions` 只在 `options.teamOrderReady !== true` 时执行 `nextTriggerCount - currentCount - 1` 的旧截断。

- [ ] **Step 5: 把组团收益接口纳入经验保护**

在 `EXPERIENCE_REWARD_IFACES` 中增加：

```js
"gs.orderTeam.submitOrder",
"gs.orderTeam.recvRwd",
```

不得加入 `refreshOrder`、`takeStoredOrder` 或任何付费路径。执行器在免费接单前额外调用 `summarizeExperienceGuard`，已阻止时不开始挑战。

- [ ] **Step 6: 建立统一组团检查点**

```js
async function handleTeamOrderCheckpoint(ws, gsToken, syncValue, context = {}) {
  const config = loadTeamOrderConfig();
  const capability = evaluateTeamOrderCapability(syncValue, config, { schemas });
  if (!capability.ready) {
    logStructured({ step: "teamOrderCapabilityBlocked", capability, context });
    return { syncValue, capability, handled: false };
  }
  return await teamOrderRunner.handle(syncValue, {
    ...context,
    config,
    experienceGuard: summarizeExperienceGuard(syncValue),
  });
}
```

`teamOrderRunner` 必须在单次 `runAutomationSession` 中创建一次并被所有检查点复用，不能在每次检查点重新创建。执行器依赖的 `request` 必须复用 `requestSync`，`refreshTruth` 必须复用 `refreshLazySync`，合并必须复用 `mergeGameSync`。

- [ ] **Step 7: 在启动和每笔居民订单后立即接管**

接入点：

- `runGardenCycle` 完成 `cycleRefreshStart` 和 `cycleHeartTickStart` 后、其他收益动作前。
- `autoSubmitSpecialOrders` 每一笔丝绸或建材响应合并后。
- `autoSubmitOrdinaryResidentOrders` 每一笔普通居民订单响应合并后。

每个接入点都必须用结果覆盖：

```js
const checkpoint = await handleTeamOrderCheckpoint(ws, gsToken, next, {
  cycle,
  trigger: "special-order-submitted",
  sourceKind: action.kind,
});
next = checkpoint.syncValue;
```

禁止先完成两笔特殊订单再统一检查。

- [ ] **Step 8: 隔离组团失败**

组团兼容失败、服务端拒绝和归档失败只写 `cycleErrors` 并继续普通循环；会话失效、WebSocket 请求超时和既有经验保护错误继续使用当前全局退出/重连语义。

- [ ] **Step 9: 增加循环不中断和下一次启动测试**

测试第一次组团请求报普通业务错误，当前循环仍执行后续花园步骤；第二次新建 `runGardenCycle` 不受前一次能力状态或锁影响。

- [ ] **Step 10: 运行集成测试**

Run: `node --test work/order-state.test.mjs work/inspect-garden-cycle.test.mjs`

Expected: PASS。

- [ ] **Step 11: 提交本任务**

```bash
git add xjskp-sync-multi-next/work/order-state.mjs xjskp-sync-multi-next/work/order-state.test.mjs xjskp-sync-multi-next/work/inspect-garden-dryrun.mjs xjskp-sync-multi-next/work/inspect-garden-cycle.test.mjs
git commit -m "feat(team-order): integrate checkpoints and safe trigger guard"
```

---

### Task 6: 账号停止、最终刷盘和下次启动清理

**Files:**

- Create: `xjskp-sync-multi-next/work/automation-stop.mjs`
- Create: `xjskp-sync-multi-next/work/automation-stop.test.mjs`
- Modify: `xjskp-sync-multi-next/work/system/automation-worker.mjs`
- Modify: `xjskp-sync-multi-next/work/system/process-manager.mjs:39-69,363-430,751-758`
- Modify: `xjskp-sync-multi-next/work/system-process-manager.test.mjs`
- Modify: `xjskp-sync-multi-next/work/inspect-garden-dryrun.mjs`

**Interfaces:**

- Consumes: `TEAM_ORDER_STOP_PATH`、worker `parentPort`。
- Produces:
  - `writeAutomationStopRequest(filePath, reason)`
  - `readAutomationStopRequest(filePath)`
  - `clearAutomationStopRequest(filePath)`

- [ ] **Step 1: 写账号隔离和残留清理失败测试**

```js
test("stop request is profile scoped and cleared before the next start", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "automation-stop-"));
  const p1Path = path.join(dir, "p1-stop.json");
  const p2Path = path.join(dir, "p2-stop.json");
  await writeAutomationStopRequest(p1Path, "user-stop");
  assert.equal((await readAutomationStopRequest(p1Path)).reason, "user-stop");
  assert.equal(await readAutomationStopRequest(p2Path), null);
  await clearAutomationStopRequest(p1Path);
  assert.equal(await readAutomationStopRequest(p1Path), null);
  await fs.rm(dir, { recursive: true, force: true });
});
```

- [ ] **Step 2: 实现停止标记的原子写、读取和删除**

停止标记只包含 `reason`、`requestedAt`、`profileId`，不得包含凭据。文件不存在按“未停止”处理；损坏文件按停止处理并记录错误，启动前始终删除旧文件。

- [ ] **Step 3: 给账号运行环境注入停止路径**

在 `buildAutomationEnv` 中增加：

```js
TEAM_ORDER_STOP_PATH: path.join(statusDir, "team-order-stop.json"),
```

`spawnAutomation` 在创建 worker/child 前调用 `clearAutomationStopRequest`，确保上次停止不会影响下一次启动。

- [ ] **Step 4: 让 worker 接收优雅停止消息**

```js
const stopController = new AbortController();
parentPort?.on("message", (message) => {
  if (message?.type === "stop") stopController.abort(message.reason || "user-stop");
});
await automation.runAutomationSession({ signal: stopController.signal });
```

`runAutomationSession({signal})`、`runGardenCycle(..., {signal})` 和组团执行器必须在每次新请求前检查信号；组团执行器先写“用户停止”事件并 `flush()`，然后退出。

- [ ] **Step 5: 修改进程管理器为“标记—等待—强制终止”**

`stopActiveRun` 顺序固定为：

1. 原子写账号停止标记。
2. worker 模式发送 `{type:"stop", reason:"user-stop"}`。
3. 最多等待 2000 毫秒正常退出。
4. 未退出才调用现有 `terminate()` 或 `killProcessFn()`。

- [ ] **Step 6: 增加停止期间不再发请求和最终 HTML 测试**

模拟挑战运行中发出停止，断言停止之后请求数不再增加、JSON 最终状态为 `user-stopped`、HTML 包含“用户停止”、运行锁释放。

- [ ] **Step 7: 运行停止测试**

Run: `node --test work/automation-stop.test.mjs work/system-process-manager.test.mjs work/team-order-runner.test.mjs`

Expected: PASS。

- [ ] **Step 8: 提交本任务**

```bash
git add xjskp-sync-multi-next/work/automation-stop.mjs xjskp-sync-multi-next/work/automation-stop.test.mjs xjskp-sync-multi-next/work/system/automation-worker.mjs xjskp-sync-multi-next/work/system/process-manager.mjs xjskp-sync-multi-next/work/system-process-manager.test.mjs xjskp-sync-multi-next/work/inspect-garden-dryrun.mjs
git commit -m "feat(team-order): flush archive on account stop"
```

---

### Task 7: 安全分页 API 和账号切换控制台

**Files:**

- Create: `xjskp-sync-multi-next/work/system/team-order-artifacts.mjs`
- Create: `xjskp-sync-multi-next/work/system-team-order-artifacts.test.mjs`
- Modify: `xjskp-sync-multi-next/work/system/server.mjs:178-305,593-623`
- Modify: `xjskp-sync-multi-next/work/system/public/index.html:100-112`
- Modify: `xjskp-sync-multi-next/work/system/public/app.js:37-45,149-160,440-450,1161-1172`
- Modify: `xjskp-sync-multi-next/work/system/public/styles.css`
- Modify: `xjskp-sync-multi-next/work/system-server.test.mjs`

**Interfaces:**

- Consumes: `runtime/status/<profileId>/team-orders/`。
- Produces:
  - `listTeamOrderArtifacts(dir, {page, pageSize})`
  - `isSafeTeamOrderHtmlName(name)`
  - `GET /api/profiles/:profileId/team-orders?page=1&pageSize=20`
  - `GET /artifacts/:profileId/team-orders/:name`

- [ ] **Step 1: 写分页、隔离和安全文件名失败测试**

```js
test("listTeamOrderArtifacts returns newest files with bounded pagination", async () => {
  const page = await listTeamOrderArtifacts(dir, { page: 2, pageSize: 2 });
  assert.deepEqual(page.items.map((item) => item.runId), ["run-3", "run-2"]);
  assert.equal(page.page, 2);
  assert.equal(page.pageSize, 2);
  assert.equal(page.total, 5);
});

test("team order artifact route rejects traversal and another profile path", async () => {
  assert.equal((await request("/artifacts/p1/team-orders/..%2Fp2%2Fsecret.html")).status, 400);
  assert.equal((await request("/api/profiles/p1/team-orders")).body.items.some((item) => item.profileId === "p2"), false);
});
```

- [ ] **Step 2: 实现只读索引器和严格文件名规则**

```js
export function isSafeTeamOrderHtmlName(name) {
  return /^team-order-\d{8}T\d{6}\d{3}Z-[a-f0-9]{24}\.html$/i.test(String(name || ""));
}
```

索引器从同目录 JSON 读取摘要；损坏 JSON 作为 `readError` 项展示但不能让整个列表 500。`pageSize` 限制在 1～50。

- [ ] **Step 3: 实现独立分页 API 和制品路由**

服务端必须先执行现有 `validateProfileId`，再使用 `resolveWithinRoot(runtimeDir, "status", profileId, "team-orders")`。制品路由只提供通过 `isSafeTeamOrderHtmlName` 的 HTML。

- [ ] **Step 4: 写账号切换前端状态**

`state` 增加：

```js
teamOrders: {
  items: [],
  page: 1,
  pageSize: 20,
  total: 0,
},
```

`fetchProfileStatus(profileId)` 并行请求账号状态和该账号组团第一页；只有 `refreshGeneration` 仍是当前代时才写入 `state`，防止账号快速切换后旧响应覆盖新账号。

- [ ] **Step 5: 实现最近挑战、进行中挑战和分页列表**

页面只显示当前 `state.selectedProfileId` 的记录；链接使用：

```js
`/artifacts/${encodeURIComponent(profile.id)}/team-orders/${encodeURIComponent(item.htmlName)}`
```

动态内容全部使用现有 `escapeHtml`，链接使用 `target="_blank" rel="noreferrer"`。

- [ ] **Step 6: 运行服务端测试**

Run: `node --test work/system-team-order-artifacts.test.mjs work/system-server.test.mjs`

Expected: PASS。

- [ ] **Step 7: 运行前端语法检查**

Run: `node --check work/system/public/app.js`

Expected: exit 0。

- [ ] **Step 8: 提交本任务**

```bash
git add xjskp-sync-multi-next/work/system/team-order-artifacts.mjs xjskp-sync-multi-next/work/system-team-order-artifacts.test.mjs xjskp-sync-multi-next/work/system/server.mjs xjskp-sync-multi-next/work/system/public/index.html xjskp-sync-multi-next/work/system/public/app.js xjskp-sync-multi-next/work/system/public/styles.css xjskp-sync-multi-next/work/system-server.test.mjs
git commit -m "feat(team-order): expose isolated archive console"
```

---

### Task 8: 全模拟验收、文档收口和真实接口门禁

**Files:**

- Modify: `xjskp-sync-multi-next/package.json`
- Modify: `docs/specs/2026-07-24-team-order-automation/acceptance.md`
- Modify: `docs/specs/2026-07-24-team-order-automation/progress.md`

**Interfaces:**

- Consumes: Tasks 1～7 的全部测试和文件。
- Produces: 可复现的离线验收证据；不产生真实组团请求。

- [ ] **Step 1: 把新增模块加入语法门禁**

在 `package.json` 的 `check` 脚本中加入：

```text
node --check work/team-order-state.mjs
node --check work/team-order-archive.mjs
node --check work/team-order-runner.mjs
node --check work/automation-stop.mjs
node --check work/system/team-order-artifacts.mjs
```

- [ ] **Step 2: 运行全部组团定向测试**

Run:

```bash
node --test work/team-order-state.test.mjs work/team-order-archive.test.mjs work/team-order-runner.test.mjs work/automation-stop.test.mjs work/garden-state.test.mjs work/order-state.test.mjs work/inspect-garden-cycle.test.mjs work/system-team-order-artifacts.test.mjs work/system-process-manager.test.mjs work/system-server.test.mjs
```

Expected: exit 0；所有请求来自模拟 `ws.request`。

- [ ] **Step 3: 运行全量语法检查**

Run: `npm.cmd run check`

Expected: exit 0。

- [ ] **Step 4: 运行全量测试**

Run: `npm.cmd test`

Expected: exit 0，`fail 0`；测试总数必须高于当前基线 443。

- [ ] **Step 5: 执行安全断言扫描**

Run:

```bash
rg -n "isCost\s*:\s*true|takeOrder\(true\s*,\s*true\)|orderTeamBuyCost" work --glob "*.mjs" --glob "*.js"
```

Expected: 生产执行路径中没有付费调用；`orderTeamBuyCost` 只允许出现在配置解析或明确的“禁用付费”展示测试中。

- [ ] **Step 6: 检查 Git 范围**

Run:

```bash
git status --short -- xjskp-sync-multi-next/work xjskp-sync-multi-next/package.json docs/specs/2026-07-24-team-order-automation
```

Expected: 只包含本计划列出的文件；现有 `client-analysis` 改动保持原样且未暂存。

- [ ] **Step 7: 更新验收和进度文档**

只勾选有测试输出支持的离线验收项。以下项目必须保持未完成：

- 真实服务端增量响应形状。
- 实际错误码。
- 真实刷新频率限制。
- 真实订单序号变化。
- 真实背包扣减和奖励结算。
- “实机可用”状态。

- [ ] **Step 8: 提交离线验收收口**

```bash
git add xjskp-sync-multi-next/package.json docs/specs/2026-07-24-team-order-automation/acceptance.md docs/specs/2026-07-24-team-order-automation/progress.md
git commit -m "test(team-order): close offline acceptance"
```

- [ ] **Step 9: 在真实验证门禁前停止**

输出离线实现结果、测试统计、生成的模拟 JSON/HTML 路径和剩余风险。不得启动账号、不得调用真实 `gs.orderTeam.*`、不得消耗元宝；真实免费组团订单验证需要新的明确授权。
