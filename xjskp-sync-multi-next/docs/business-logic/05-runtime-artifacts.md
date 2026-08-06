# 05 运行产物与数据目录（runtime-artifacts）

## 1. 数据目录总览

| 目录 | 内容 | 说明 |
| --- | --- | --- |
| `runtime/accounts/` | `<id>.json` | Profile 文件（version 1：id/label/pcUserId/服务器信息/settings/secrets[DPAPI 加密]） |
| `runtime/logs/<profileId>/` | 日志文件 | 各账号托管日志（按天轮转，`createRotatingLogWriter`） |
| `runtime/settings/` | 运行时设置 | `runtime-settings-store` 持久化 |
| `runtime/status/<profileId>/` | `garden-status.html/md/json`、`order-status.json` | 账号状态产物（worker 异步原子写） |
| `runtime/system/active-tasks/` | `<profileId>.json` | 活动任务注册（pid、启动时间、注册状态） |
| `runtime/system/desired-runs/` | `<profileId>.json` | 期望运行状态（恢复机制依据） |
| `runtime/system/last-task-exits/` | `<profileId>.json` | 最近退出记录（退出码、分类、时间） |
| `runtime/system/server.lock.json` | 锁文件 | 服务实例锁（防多实例） |
| `runtime/verification/` | 验证产物 | 验证运行输出 |
| `outputs/` | `garden-status.html` 等 | 命令行模式汇总产物 + `latest-static-config-sync.json` |
| `work/game-pkg*/` | `.bin`、解析产物 | 游戏包下载/解析工作区 |

## 2. 状态产物格式

### 2.1 garden-status.json（结构化状态）

每轮由 `writeStatusArtifacts` 生成，包含：

- 账号信息（id、等级进度、服务器）；
- 资源状态（元宝、金币、水滴、经验等，`GARDEN_RESOURCE_DEFS` 定义）；
- 土地摘要（每块地：花种、阶段、成熟时间、剩余时间）；
- 各业务摘要（订单、花架、珍珠、材料商店、水车、fml、主线/循环任务、团队订单）；
- 本轮动作记录（各步骤执行/跳过/失败）；
- 运行元信息（轮次、开始/结束时间、耗时、退出分类）。

### 2.2 garden-status.html / garden-status.md

同一状态的可视化/文本视图，供控制台与人工查看。

### 2.3 order-status.json

订单状态（四类订单 + 客户 NPC 状态），供 `/api/profiles/:id/status` 与前端展示。

## 3. 日志体系

| 场景 | 路径 | 策略 |
| --- | --- | --- |
| 命令行直跑 | `outputs/auto-plant-<时间戳>.log` | 保留最近 10 个（`AUTO_PLANT_LOG_PATH`） |
| 控制台托管 | `runtime/logs/<profileId>/` | 按天轮转，`log-retention.mjs` 定期清理过期日志 |
| worker 日志桥接 | 经 `parentPort` 转发给 process-manager 写盘 | `XJSKP_MANAGED_LOGGING=1`，避免直接写文件阻塞主循环 |

日志内容约定（JSON 行）：

- 关键节点输出 `{step: "...", ...}` 结构（如 `automationReady`、`cycleStart`、`error`）；
- `automation-progress.mjs` 负责解析进度行供前端展示；
- 敏感文本脱敏：团队订单日志命中 `token/cookie/authorization/password/session/credential/login` 关键字时替换为 `[REDACTED]`。

## 4. 状态一致性保障

- **原子写**：worker 内状态产物经 `installAsyncStatusArtifactWriter` 拦截，`.tmp` + rename 串行队列写入，避免半文件；
- **异步 flush**：worker 退出前 `statusWriter.flush()` 确保最后状态落盘；
- **锁文件**：`server.lock.json` 防止两个控制台实例互相干扰；
- **凭据安全**：敏感字段 DPAPI 加密落盘，任何文档/日志不回显明文；
- **路径安全**：API 读取日志/产物时 `resolveWithinRoot` / `isSafeLogName` / `isSafeTeamOrderHtmlName` 防目录穿越。

## 5. 静态配置与版本产物

| 产物 | 来源 | 用途 |
| --- | --- | --- |
| `outputs/latest-static-config-sync.json` | `sync-latest-static-config.mjs` | 记录最近一次官方配置同步结果（版本、哈希、时间） |
| `work/resources-config-*.json` | 官方包解析 | 花/资源/等级静态配置（`STATIC_CONFIG_PATH` 指向） |
| `work/flower-names.json` | `extract-flower-names.mjs` | 花名映射（展示用） |
| `work/latest-game-info.json` | 官方版本查询 | 最新官方游戏信息 |

## 6. 数据生命周期

```
导入凭据 → runtime/accounts/<id>.json（DPAPI 加密）
   ↓ validate（orders 模式跑一次，确认会话与区服）
启动 → runtime/system/active-tasks/ + desired-runs/ 注册
运行 → runtime/logs/<profileId>/ 日志 + runtime/status/<profileId>/ 状态产物
停止/退出 → last-task-exits/ 记录退出分类（0/42/43/其他）
恢复 → desired-runs 期望 running 且非手动停止 → 自动重启（退避重试）
清理 → log-retention 清理过期日志；reset 清空凭据
```

## 7. 安全注意事项（维护必读）

1. 凭据只允许在 `runtime/accounts/` 内以 DPAPI 密文存在；不得写入日志、文档、测试断言；
2. 控制台 API 仅绑定 127.0.0.1 并带 token 校验，任何改动不得放开外部访问；
3. 产物/日志读取接口必须保留路径穿越防护；
4. 退出码 42/43 是业务流程的一部分（会话过期/经验保护），恢复机制会排除这两类自动重启；
5. 绿色打包（`package-green.mjs`）会剔除 `runtime/` 敏感数据，只带脚本与 Node 运行时。
