# 04 系统层（system-layer）

> 对应文件：`work/system/` 目录。系统层负责多账号生命周期管理、本地控制台、凭据安全、自动恢复与版本服务。

## 1. 总体结构

```
start-system.ps1（PowerShell 启动脚本）
  └─> server.mjs（HTTP 控制台服务，127.0.0.1:43722）
       ├─ createAutomationRunner（process-manager.mjs）─ 进程/worker 生命周期
       │    ├─ worker_threads（automation-worker.mjs）
       │    │    └─> inspect-garden-dryrun.mjs（自动化核心）
       │    ├─ runtime-lock.mjs（active-tasks / last-task-exits / server.lock.json）
       │    ├─ automation-recovery.mjs（desired-runs + 自动恢复）
       │    └─ start-admission.mjs（并发准入）
       ├─ createProfileStore（profile-store.mjs）─ 账号与设置（runtime/accounts/）
       │    ├─ credentials.mjs（凭据解析）
       │    └─ dpapi.mjs（DPAPI 加解密）
       ├─ createGameVersionService / Scheduler（版本查询与定时）
       ├─ createLegacyCredentialMigrator（旧凭据迁移）
       ├─ createLocalRequestGuard（本地请求守卫）
       ├─ createRuntimeSettingsStore（运行时设置持久化）
       └─ createProfileOperationCoordinator（Profile 操作互斥 + 回滚）
```

## 2. 控制台服务（server.mjs，902 行）

- 只绑定 `127.0.0.1`；`DEFAULT_PORT=43722`，端口被占用则 +1 递增（最多 30 次）；
- 所有 `/api/` 请求经 `createLocalRequestGuard` 校验：
  - `assertLocalHost`：Host 必须为本地地址；
  - `assertMutation`：POST 需要匹配请求头 token（token 由 `GET /api/session` 下发，也写入前端会话）；
  - `maxBodyBytes`：请求体大小限制。

### 2.1 API 路由表

| 方法与路径 | 说明 |
| --- | --- |
| `GET /api/session` | 获取本地请求 token |
| `GET /api/health` | 健康检查（rootDir/runtimeDir/port/pid/lockPath） |
| `GET /api/runtime` | 运行时快照（server 信息 + runner.snapshot：activeTasks/lastExit/legacyProcesses/desiredRuns 等） |
| `GET /api/system/game-version` | 官方版本状态 |
| `POST /api/system/game-version/check` | 用指定 Profile 检查官方版本（body: `{profileId}`） |
| `POST /api/system/stop` | 停止全部任务并关闭服务 |
| `POST /api/system/stop-legacy` | 停止遗留（旧版）自动化进程 |
| `GET/POST /api/migration/legacy-credentials` | 查看/执行旧版凭据迁移（inspect/migrate） |
| `GET /api/profiles` | 列出全部 Profile（含旧版迁移提示） |
| `POST /api/profiles/import` | 导入 Profile（body: `{credentialText / credentials, id, label, settings}`） |
| `POST /api/profiles/bulk/start` | 批量启动（`{profileIds}`） |
| `POST /api/profiles/bulk/stop` | 批量停止 |
| `GET /api/profiles/:id/settings` | 读取 Profile 设置 |
| `POST /api/profiles/:id/settings` | 更新设置（白名单 `PROFILE_SETTING_INPUT_KEYS`，协调器加锁 + 失败回滚） |
| `POST /api/profiles/:id/start` | 启动 loop |
| `POST /api/profiles/:id/stop` | 停止 |
| `POST /api/profiles/:id/once` | 单轮运行 |
| `POST /api/profiles/:id/orders` | 仅订单状态运行 |
| `POST /api/profiles/:id/validate` | 验证凭据（只跑 orders 不跑动作；成功后 `markValidated` 写入 serverIdx） |
| `POST /api/profiles/:id/reset` | 重置凭据 |
| `GET /api/profiles/:id/team-orders` | 团队订单归档列表（分页） |
| `GET /api/profiles/:id/status` | 状态摘要（gardenStatus/orderStatus/logs 列表） |
| `GET /api/profiles/:id/logs` | 日志列表 / 指定日志内容（`?name=`） |

### 2.2 静态与产物服务

- `/artifacts/*`：服务产物文件（`garden-status.html/json`、`order-status.json`、日志、团队订单归档），经 `resolveWithinRoot` 做路径穿越防护；
- 其余路径：`public/` 静态资源（前端页面）。

## 3. 进程/worker 管理（process-manager.mjs，1742 行）

`createAutomationRunner` 核心能力：

- **运行模式**：`XJSKP_RUNTIME_MODE`，`process`（子进程，默认）/ `worker`（线程）；
- **环境注入**：`buildAutomationEnv` 组装自动化环境（ACTION、STATUS_* 路径、PROFILE_ID、LOOP 间隔、once 时 `MAX_CYCLES=1` 等），并删除 `AUTO_PLANT_LOG_PATH` 交给托管日志；
- **并发准入**：`createStartAdmission` 限制 `XJSKP_MAX_PARALLEL_TASKS`（默认 3）；`reserveStart` 还会检测遗留进程并停止（`stopLegacyProcesses`，防新旧进程打架）；
- **启动确认**：`confirmStartup` 等待 worker 的 `automationReady` 消息（`XJSKP_STARTUP_CONFIRM_MS` 超时，默认 10s），超时判定启动失败；
- **运行态快照**：`runtime()` / `snapshot()` 汇总 activeTasks、lastExit、legacyProcesses、desiredRuns、recoveryByProfile；
- **Watchdog**：每 `XJSKP_WATCHDOG_INTERVAL_MS`（默认 30s）检查任务是否卡死（超过 `XJSKP_WATCHDOG_STALE_MS`=180s 无进展则介入）；
- **停止语义**：`stop(profileId|null)`——发送 AbortController 信号 → 优雅退出（`gracefulStopMs`=2s）→ 兜底强杀；`stopLegacy` 扫描进程快照杀遗留；
- **会话过期协调**：任务以 42 退出时 `reconcileSessionExpiredActiveRuns` 把该账号标记为 session-expired，不再自动重启；
- **恢复机制**：见第 6 节。

## 4. worker 线程包装（automation-worker.mjs，205 行）

- 加载 `inspect-garden-dryrun.mjs` 的 `runAutomationSession`，传入 `AbortController.signal` 与 `onTeamOrderStatus` 回调；
- **消息协议**（parentPort）：`stop`（下行）、`teamOrderStatus` / `automationExit` / `log` / `automationReady` / `automationProgress`（上行）；
- **日志桥接**：重写 `console.log/warn/error` → `postMessage({type:"log"})`，并顺带解析 `automationReady` / `automationProgress` 结构化行；
- **状态产物异步原子写**：拦截 `fs.writeFileSync` / `fs.renameSync`，命中 `STATUS_*_PATH` / `ORDER_STATUS_JSON_PATH` 时改为队列串行写入（`{pid}.{ts}.tmp` → rename），退出前 `flush()` 保证落盘；
- **错误分类透传**：异常经 `classifyAutomationError` 分类后以 `automationExit` 上报，退出码随 `process.exitCode` 透传。

## 5. Profile 体系（profile-store.mjs，440 行）

### 5.1 凭据解析（credentials.mjs，165 行）

- 必需字段：`CTOKEN` / `PC_USER_ID` / `PC_TOKEN` / `BABI_TOKEN` / `OPEN_ID`；
- `parseCredentialInput` 支持 4 种输入格式：JSON、`key=value` 显式赋值、Cookie 文本、HTTP Header 行（`-H`）；
- 别名表 `FIELD_ALIASES`（如 `bigfish_ctoken`→CTOKEN、`x-game-token-pcweb`→PC_TOKEN、`_openid`→OPEN_ID 等）；
- 输出：`normalizeCredentials`（清洗去空）+ `getMissingCredentialFields`（缺口检查）。

### 5.2 存储（profile-store.mjs）

- 落盘：`runtime/accounts/<id>.json`，`version: 1` 结构；
- 敏感字段（CTOKEN/PC_TOKEN/BABI_TOKEN/OPEN_ID）经 `protectValue`（DPAPI）加密存储，读取时 `unprotectValue`；
- `importProfile`：导入（合并现有记录、保留 `lastValidatedAt` / `serverIdx`）；
- `markValidated(profileId, ...)`：验证通过后记录区服 `serverIdx` / `serverText`；
- `resetCredentials`：清空凭据；
- Profile 设置（`DEFAULT_PROFILE_SETTINGS` + 白名单 `PROFILE_SETTING_INPUT_KEYS`）：
  - `autoSubmitOrdinaryResidentOrdersForLevelUp`（升级向普通订单）
  - `experienceGuardThresholdPercent`（经验守卫阈值）
  - `flowerRackTargetArtId`（花架目标花艺品）
  - `materialShopMidnightRefreshEnabled` / `materialShopRefreshWindowStart` / `materialShopRefreshMaxCostYuanbao`（材料商店午夜刷新）
  - `pearlHireItemReserveCount`（珍珠雇佣保留库存）
  - `teamOrderTriggerProtectionEnabled` / `teamOrderPaidRenewProtectionEnabled`（团队订单触发/付费续期保护）

### 5.3 设置更新协调（profile-operation-coordinator.mjs，16 行）

`run(profileId, fn)`：对同一 Profile 的设置操作加互斥锁；`writeRuntimeProfileSettings` 失败时回滚已写设置。

## 6. 运行时锁与自动恢复

### 6.1 runtime-lock.mjs（320 行）

持久化运行状态到 `runtime/system/`：

- `active-tasks/`：各账号活动任务注册（`writeActiveTask` / `readActiveTask(s)` / `clearActiveTask` / `evaluateActiveTask`）；
- `last-task-exits/`：最近退出记录（`writeLastTaskExit` / `readLastTaskExit(s)`）；
- `server.lock.json`：服务实例锁（`writeServerLock` / `readServerLock` / `clearServerLock`），防止多实例同时管理。

### 6.2 automation-recovery.mjs（166 行）

- `createDesiredRunStore`：期望运行状态持久化（`runtime/system/desired-runs/`），记录 `desiredState: running/stopped`、`restartAttempt`、`recoveryStatus`、`nextRetryAt`、`lastReason`；
- `shouldAutoRecover` / `getRecoveryDelayMs`：判断崩溃后是否自动重启及退避延迟；
- 恢复流程：任务异常退出（非 session-expired/经验保护/手动停止）且期望为 running → 自动重启，失败重试递增；连续健康运行 `XJSKP_RECOVERY_HEALTHY_RESET_MS`（10 分钟）后重置重启计数。

## 7. 游戏版本服务

- `game-version-service.mjs`（264 行）：`check(profileId)` 用指定账号查询官方最新版本（`queryLatestGameVersion` 由外部注入，可 mock）；比对当前 `DEFAULT_APP_VERSION`，输出升级建议；
- `game-version-scheduler.mjs`（81 行）：定时任务，周期调用 `checkScheduled()`，错误只告警不中断；
- 配套命令行工具：`work/query-official-game-version.mjs`、`work/official-game-info.mjs`、`work/sync-latest-static-config.mjs`（下载官方包 → 解析 game.js → 生成静态配置 → 供 `STATIC_CONFIG_PATH` 使用）。

## 8. 旧版凭据迁移（legacy-credentials.mjs，183 行）

- `inspect()`：扫描旧版凭据文件（如 `work/game-secrets.json` 等遗留格式），报告可迁移项；
- `migrate()`：解密旧凭据 → 写入新 Profile（DPAPI 加密）→ 标记完成；
- 控制台 API：`GET/POST /api/migration/legacy-credentials`。

## 9. 状态与日志读取（status-store.mjs / status-summary.mjs）

- `status-store.mjs`（208 行）：`readJsonFileSafe`（容错 JSON 读取）、`listLogFiles` / `readLogFile`（日志目录列举/读取，`isSafeLogName` 防路径穿越）、`createRotatingLogWriter`（轮转日志写入器）；
- `status-summary.mjs`（124 行）：`buildProfileStatusSummary` 组装账号状态摘要（供 `/api/profiles/:id/status` 使用）。

## 10. 控制台前端（work/system/public/）

原生 JS 单页应用（无框架）：

| 文件 | 职责 |
| --- | --- |
| `index.html`（267 行）+ `styles.css`（2074 行） | 页面骨架与样式 |
| `app.js`（1952 行） | 主应用：会话 token、账号列表、启停/导入/验证/重置交互 |
| `upper-dashboard-view.js`（658 行） | 总览看板（activeTasks/legacy/desiredRuns/recovery） |
| `queue-dashboard-view.js`（658 行）/ `queue-collections-view.js` | 队列任务看板 |
| `team-order-view.js` / `team-order-archive-view.js` | 团队订单实时视图 / 归档视图 |
| `cyclic-story-view.js`（319 行） | 循环剧情视图 |
| `experience-guard-view.js` | 经验守卫视图 |
| `keyed-collections-view.js` | 键值集合视图（runtime 状态） |
| `profile-settings-state.js` | Profile 设置状态管理 |
| `dom-patch.js` | DOM 补丁工具 |

## 11. 其他系统模块

| 模块 | 职责 |
| --- | --- |
| `runtime-settings-store.mjs`（43 行） | 运行时设置持久化（写队列 + 回调） |
| `start-admission.mjs`（44 行） | 并发准入控制器（最大并行数） |
| `automation-progress.mjs`（19 行） | 自动化进度行解析（供 worker → 前端进度） |
| `team-order-artifacts.mjs`（217 行） | 团队订单归档产物服务（`listTeamOrderArtifacts` / `isSafeTeamOrderHtmlName` / `resolveRealPathWithinRoot`） |
| `package-green.mjs`（338 行） | 绿色便携包打包（含 `bin/node/node.exe`、脚本、资源，输出 `release/`） |
