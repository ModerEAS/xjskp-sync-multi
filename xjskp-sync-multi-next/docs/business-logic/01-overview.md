# 01 仓库全景（overview）

## 1. 项目定位

「鲜花小镇」（xjskp）小游戏**自动化挂机系统**，运行于 Windows。核心能力：

- 模拟 Web 客户端登录并保持游戏会话（HTTP + WebSocket）；
- 周期性自动执行农场经营动作（种植、浇水、收获、订单、花架、珍珠、材料商店、水车、主线/循环任务、团队订单等）；
- 多账号并行管理（Profile 体系，默认最多 3 个并行任务）；
- 本地控制台 Web 界面（127.0.0.1:43722）统一管理账号与查看状态；
- 会话过期/经验保护自动停止，进程崩溃自动恢复。

## 2. 技术栈

| 项 | 值 |
| --- | --- |
| 运行时 | Node.js（`package.json` 声明 `node >= 22`，`"type": "module"`，ESM） |
| 并发模型 | `worker_threads`（worker 线程运行自动化，主进程管理生命周期） |
| 协议 | HTTP（登录链）+ WebSocket（游戏会话 gs.* 接口） |
| 加密 | Windows DPAPI（`work/system/dpapi.mjs`，凭据字段加密） |
| 测试 | Node 内置 `node --test`（`work/*.test.mjs` 大量测试文件） |
| 前端 | 原生 JS（`work/system/public/`，无框架，直接操作 DOM） |
| 打包 | PowerShell 脚本 `work/package-green.ps1` 打绿色便携包 |

## 3. 目录结构

```
├─ work/                          # 核心业务代码（自动化 + 系统层）
│  ├─ inspect-garden-dryrun.mjs   # 自动化核心入口（12109 行：登录 + 主循环 + 动作编排）
│  ├─ status-format-html.mjs      # HTML/Markdown 转义与秒数格式化纯函数
│  ├─ water-drop-status.mjs       # 水滴状态展示与动作流转格式化纯函数
│  ├─ *-state.mjs                 # 各业务模块状态读取/决策（订单、花架、珍珠、材料商店...）
│  ├─ *.test.mjs                  # 对应单元测试
│  ├─ system/                     # 系统层
│  │  ├─ server.mjs               # 本地控制台 HTTP 服务（902 行）
│  │  ├─ process-manager.mjs      # 进程/worker 生命周期管理（1742 行）
│  │  ├─ automation-worker.mjs    # worker 线程包装
│  │  ├─ profile-store.mjs        # Profile 存储（凭据 + 设置）
│  │  ├─ credentials.mjs          # 凭据文本解析/规范化
│  │  ├─ dpapi.mjs                # DPAPI 加解密
│  │  ├─ game-version-service.mjs / game-version-scheduler.mjs  # 官方版本查询与定时
│  │  ├─ runtime-lock.mjs         # 运行时锁/活动任务持久化
│  │  ├─ automation-recovery.mjs  # 崩溃自动恢复策略
│  │  ├─ status-store.mjs / status-summary.mjs  # 状态/日志读取
│  │  ├─ legacy-credentials.mjs   # 旧版凭据迁移
│  │  ├─ local-request-guard.mjs  # 本地请求守卫（token + Host 校验）
│  │  ├─ team-order-artifacts.mjs # 团队订单产物服务
│  │  ├─ package-green.mjs        # 绿色打包
│  │  └─ public/                  # 控制台前端（app.js 1952 行等）
│  ├─ start-system.ps1 / stop-system.ps1   # 系统启停脚本
│  ├─ run-auto-plant.ps1          # 命令行直跑自动化
│  ├─ sync-latest-static-config.mjs        # 同步官方包静态配置
│  ├─ query-official-game-version.mjs / official-game-info.mjs  # 官方版本查询
│  └─ ...                         # 其他工具脚本
├─ runtime/                       # 运行数据（凭据、日志、状态、锁）
│  ├─ accounts/                   # Profile 文件（*_profile.json）
│  ├─ logs/                       # 各账号日志（按天轮转）
│  ├─ settings/                   # 运行时设置
│  ├─ status/                     # 各账号状态产物
│  └─ system/                     # active-tasks / desired-runs / last-task-exits / server.lock.json
├─ outputs/                       # 汇总产物（garden-status.html 等）
├─ docs/                          # 文档（client-business 游戏事实层 / client-analysis 覆盖分析 / specs 需求 / business-logic 本目录）
├─ client-analysis/               # 客户端包分析工具（AST 解析、覆盖对比）
├─ release/                       # 绿色便携包输出
├─ work/game-pkg*/                # 游戏包下载/解析工作区
├─ bin/node/node.exe              # 便携版 Node
└─ *.cmd / *.ps1                  # 用户入口脚本（启动/停止/打包/查询版本/重置凭据）
```

## 4. 用户入口

| 入口 | 作用 |
| --- | --- |
| `启动系统.cmd`（= `start-system.cmd`） | 启动控制台系统；检测到 `PORTABLE-RUNTIME.txt` 走本地，否则重定向到 `release/` 便携包 |
| `停止系统.cmd` | 停止系统 |
| `运行自动化.cmd`（= `run-auto-plant.cmd`） | 命令行直跑自动化（单账号场景，可配环境变量） |
| `打包绿色版.cmd` | 打绿色便携包 |
| `查询最新游戏版本.cmd` | 查询官方最新游戏版本 |
| `重置账号凭据.cmd` | 重置 DPAPI 凭据 |

## 5. 关键常量与标识

| 常量 | 值 | 说明 |
| --- | --- | --- |
| `GAME_ID` | `xjskp` | 游戏 ID |
| `APP_ID` | `2021004163668677` | 应用 ID |
| `PACKAGE_NAME` | `cn.hysj.zfb.minigame` | 包名（支付宝小程序） |
| `DEFAULT_APP_VERSION` | `351.0.2` | 默认上报版本 |
| `MDCL` / `MDGID` | `538` / `163` | 登录渠道参数 |
| `DEFAULT_PORT` | `43722` | 控制台端口（占用则 +1 递增，最多 30 次） |
| `DEFAULT_STARTUP_CONFIRM_MS` | `10000` | 启动确认超时 |
| `SESSION_EXPIRED_EXIT_CODE` | `42` | 会话过期退出码 |
| `EXPERIENCE_GUARD_EXIT_CODE` | `43` | 经验保护停止退出码 |
| `PLANT_LAND_GROUP_SIZE` | `16` | 种植分组大小 |
| `PLANT_SELECTION_RULE_TEXT` | `palace order flower shortages first, then owned flower inventory count ascending, then flowerId ascending` | 选花规则：宫廷订单缺口优先 → 库存数量升序 → 花 ID 升序 |
| `CRYPTO_KEY` | `smallaitt` | 数据加密密钥（游戏协议用） |
| `SPLIT` | `$#|#$` | 同步数据分隔符 |
| `WATER_DROP_AUTHORITY_FIELD` | `__xjskpWaterDropAuthority` | 水滴权威字段（防懒刷新覆盖） |

## 6. 关键环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `ACTION` | — | `auto-loop`（主循环）/ `loop`（兼容别名）/ `orders-status`（仅订单）/ `watch` / `plant-one` / `plant-empty` / `plant-all-empty` |
| `MAX_CYCLES` | — | 最大循环轮数（`once` 模式 = 1） |
| `FLOWER_ID` / `LAND_ID` / `LAND_IDS` | — | 指定种植花种/土地 |
| `SUMMARY_ONLY` | — | `1` 时只输出摘要不执行动作（dryRun） |
| `STATIC_CONFIG_PATH` | 自动检测 | 静态配置（flower 表等）路径 |
| `XJSKP_MAX_PARALLEL_TASKS` | `3` | 最大并行任务数 |
| `XJSKP_MANAGED_LOGGING` | — | worker 托管日志模式 |
| `XJSKP_RUNTIME_MODE` | `process` | `process`（子进程）/ `worker`（线程） |
| `XJSKP_STARTUP_CONFIRM_MS` | `10000` | 启动确认超时 |
| `XJSKP_WATCHDOG_STALE_MS` | `180000` | watchdog 判定任务卡死阈值 |
| `XJSKP_WATCHDOG_INTERVAL_MS` | `30000` | watchdog 检查周期 |
| `XJSKP_RECOVERY_HEALTHY_RESET_MS` | `600000` | 恢复健康重置时间 |
| `LOOP_INTERVAL_MIN_SECONDS` / `LOOP_INTERVAL_MAX_SECONDS` | `30` / `58` | 每轮间隔随机区间 |
| `STATUS_DOC_DIR` 等 | — | 状态产物路径（由 process-manager 注入） |

## 7. 退出码约定

| 退出码 | 含义 |
| --- | --- |
| `0` | 正常完成（once 模式跑完 / 收到 stop） |
| `42` | 会话过期（账号在其他设备登录或会话失效）→ 自动停止该账号循环并持久化标记 |
| `43` | 经验保护触发，停止收益任务 |
| 其他 | 运行时错误（`classifyAutomationError` 分类后透传） |

## 8. package.json scripts

| script | 命令 | 说明 |
| --- | --- | --- |
| `auto` | `node work/inspect-garden-dryrun.mjs` | 主循环（命令行模式） |
| `once` | `MAX_CYCLES=1 node ...` | 单轮 |
| `orders` | `ACTION=orders-status node ...` | 仅查看订单 |
| `reset-secrets` | 重置 DPAPI 凭据 | 重置账号凭据 |
| `system` | `node work/system/server.mjs` | 启动控制台服务 |
| `package-system` | `node work/system/package-green.mjs` | 打绿色包 |
| `prune-logs` | `node work/log-retention.mjs` | 清理过期日志 |
| `query-version` | `node work/query-official-game-version.mjs` | 查询官方版本 |
| `sync-config` | `node work/sync-latest-static-config.mjs` | 同步官方静态配置 |
| `refresh-flower-names` | `node work/extract-flower-names.mjs` | 刷新花名映射 |
| `test` | `node --test work/*.test.mjs` | 运行全部测试 |

## 9. 与 docs/ 其他目录的关系

| 目录 | 视角 | 内容 |
| --- | --- | --- |
| `docs/client-business/` | 游戏侧 | 370.0.22 客户端 AST 解析出的业务事实（系统/资源/任务/商店规则） |
| `docs/client-analysis/` | 覆盖侧 | 自动化对客户端业务的覆盖矩阵（已自动化/未覆盖/风险） |
| `docs/specs/` | 需求侧 | 各功能需求规格（spec/tasks/acceptance/progress/notes） |
| `docs/business-logic/`（本目录） | 实现侧 | 本仓库自动化代码自身的业务逻辑 |
