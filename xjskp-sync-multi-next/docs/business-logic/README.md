# 自动化系统业务逻辑整理（xjskp-sync-multi-next）

> 本文档集整理的是**本仓库自动化系统自身**的业务逻辑，即「鲜花小镇」（xjskp）游戏自动挂机、多账号管理、控制台服务等代码的实现逻辑。
>
> 与已有文档的关系：
> - `docs/client-business/`：客户端游戏（370.0.22）的**游戏业务事实层**（资源、任务、系统规则），是"游戏长什么样"；
> - `docs/client-analysis/`：客户端业务与自动化覆盖的**对照分析**；
> - 本目录 `docs/business-logic/`：**自动化系统怎么运转**（协议、循环、模块、服务），是"挂机程序怎么工作"。

## 文档索引

| 文档 | 内容 |
| --- | --- |
| [01-overview.md](./01-overview.md) | 仓库全景：技术栈、目录结构、运行入口、关键常量与环境变量、退出码约定 |
| [02-automation-core.md](./02-automation-core.md) | 自动化核心：登录认证流程、WebSocket 会话、状态同步、runGardenCycle 主循环 21 步、ACTION 模式 |
| [03-business-modules.md](./03-business-modules.md) | 各业务 state 模块：种植/浇水/收获、订单、花架、珍珠、材料商店、水车、免费水、fml、主线任务、循环剧情/笔记、团队订单、经验守卫 |
| [04-system-layer.md](./04-system-layer.md) | 系统层：HTTP 控制台服务与 API、进程管理、worker 线程、Profile 体系、凭据加密、游戏版本服务、自动恢复 |
| [05-runtime-artifacts.md](./05-runtime-artifacts.md) | 运行产物与数据目录：outputs、runtime/、日志保留、状态文档格式 |

## 一句话全景

本仓库是一个运行在 Windows 上的 Node.js 自动化系统：

1. 用 Web 协议（HTTP + WebSocket）模拟「鲜花小镇」小游戏客户端登录与操作；
2. 按固定周期（约 30~58 秒/轮）执行 21 类农场经营动作（种植、浇水、收获、订单、花架、珍珠、材料商店、水车、主线任务、循环剧情/笔记、团队订单等）；
3. 通过多账号 Profile 体系 + worker 线程并行管理多个游戏账号；
4. 提供本地 HTTP 控制台（127.0.0.1:43722）用于导入凭据、启停账号、查看状态与日志；
5. 全部数据落盘到 `runtime/` 与 `outputs/`，支持进程崩溃自动恢复、会话过期自动停等安全机制。

## 核心数据流

```
用户提供凭据文本(cURL/JSON/Cookie)
        │  parseCredentialInput 解析（支持别名/JSON/Cookie/Header）
        ▼
Profile Store（runtime/accounts/*.json，敏感字段 DPAPI 加密）
        │  校验通过后
        ▼
Process Manager → Automation Worker（worker_threads）
        │  applyWorkerEnv 注入账号环境变量
        ▼
runAutomationSession（work/inspect-garden-dryrun.mjs）
        │  HTTP 登录链（pcAuth→packInit→yxtLogin→gameLogin→gwLogin→gsInfoList）
        ▼
WebSocket 游戏会话（gs.usr.lazySync / gs.usrLand.refresh 双向同步）
        │
        ▼
runGardenCycle 主循环（21 步经营动作，每轮 30~58s）
        │
        ▼
状态产物（garden-status.html/md/json、order-status.json、日志）
        │  异步原子写 + 轮转保留
        ▼
控制台前端（http://127.0.0.1:43722）与 API（/api/*）
```

## 关键入口

| 入口 | 说明 |
| --- | --- |
| `work/start-system.ps1` / `启动系统.cmd` | 启动控制台系统（server + process manager） |
| `work/run-auto-plant.ps1` / `运行自动化.cmd` | 直接命令行运行自动化（不经过控制台） |
| `work/inspect-garden-dryrun.mjs` | 自动化核心入口（12109 行，主循环 + 登录 + 动作编排） |
| `work/status-format-html.mjs` / `work/water-drop-status.mjs` | 状态文档转义、秒数格式化与水滴展示/流转纯函数 |
| `work/system/server.mjs` | 本地控制台 HTTP 服务（902 行，全部 API） |
| `work/system/process-manager.mjs` | 进程/worker 生命周期管理 + 自动恢复（1742 行） |
| `work/system/automation-worker.mjs` | worker 线程包装（日志桥接、状态产物原子写） |

## 维护提示

- 本仓库遵循 AGENTS.md：文档驱动、小步 TDD、严格控制修改范围。
- 自动化核心逻辑集中在 `work/inspect-garden-dryrun.mjs`（超 1 万行），改动时务必运行 `node --test work/*.test.mjs` 相关回归测试。
- 业务状态读取/计算逻辑分散在 `work/*-state.mjs` 模块中，主循环只做"决策 + 调用接口"。
- 任何协议改动（游戏包升级）优先参考 `docs/client-business/` 与 `docs/specs/` 中的对应规格。
