# 阶段三笔记（2026-12-16）

## 1. 12-09 结论补档（来自会话记录）
- 用户问「看着像 redux？」→ 结论：概念同族（算做分离、动作是数据）但不是 Redux；不做单一 store / 不可变状态 / ECS / 观察者 / CSP。三条理由：不可变能买的四样这里用不上；改不可变要动 20 状态 6000+ 行且改错不报错；最根本是真相在游戏服务器，内存只是上一轮记账。
- 用户定优先级：拆分 → 清拆分欠账 → 再谈架构；请求队列是唯一提前批准写方案的架构项（阶段二点五）。

## 2. 工具评估（2026-12-16，约束：可加依赖、不额外跑 server）

| 工具 | 形态 | 要额外服务吗 | 结论 |
| --- | --- | --- | --- |
| Inngest | 事件驱动 durable workflow；SDK 经 /api/inngest 由引擎回调 | 要（云端或 inngest-cli） | 不用：不合约束；默认重试与「发过了不要重发」冲突 |
| octaflow | TS 库，声明式 DAG + Zod step；durable 模式 = Postgres + pg-boss（worker/DLQ/cron） | 要（Postgres） | 不用：不合约束；内存 store 仅演示；v0.44 pre-1.0；静态 DAG 与动态分支不合 |
| DBOS Transact | TS 库；workflow/step/队列/定时/消息；系统库 Postgres 或 SQLite；v3 起装饰器可选、step 默认不重试 | 不要（SQLite 进程内文件） | 唯一符合「无 server」的现成引擎；默认不引入；列为可选隔离 PoC（未批准不做） |
| XState（actor/状态机） | 纯进程内状态机 / actor 库 | 不要 | 不是工作流引擎（无队列/调度/持久执行）；actor 订阅模型与「顺序显式」冲突；状态需要长期存续也不合（每轮由 sync 重算）；不建议为此改写。可用于将来某个有限状态 UI/控制流局部 |
| Effect（v4 含 workflow/cluster 模块） | 整套 FP 运行时（Effect/Layer/Schema/Queue/重试） | 进程内可用；集群需存储/多节点 | 引入整套范式改 17 万行，成本远超收益；不用 |
| Temporal / Restate / Trigger.dev / BullMQ / pg-boss | 工作流/队列 | 都要 server | 不用 |

要点：这些工具卖点是 durable execution、自动重试、调度、可观测；本项目重试是红线反面、durable resume 无必要（真相在服务器每轮重算）、真正缺的是统一收尾链（用库也要自己写业务收尾）。

## 3. 现状数字（2026-12-16 实测）
- 主文件 `work/inspect-garden-dryrun.mjs`：2741 行；`runGardenCycle` L741–L2270（约 1530 行、30+ 步内联）；
- `work/automation-state.mjs`：81 行 / 23 字段 / import 6 个工厂；
- 发请求：36 文件约 50 处 `requestSync` 类调用，全部过队列；队列 `beginCycle()` 从未被调用；`snapshot()` 未接状态文档；
- 手工收尾：30 文件 40+ 处 `mergeLandSync`；200+ 处 `console.log(JSON.stringify(...))`；`refreshLazySync` 13 处；操作日志 33 条逐 step 规则；
- 4 个领取域各有重复轮子：sign-claim(36 tests) / collection-state(15) / level-reward-state(18) / task-extra-state(32)。

## 4. 开工前提与环境（2026-12-16 21:xx）
- 工作区有另一路 UI 现代化建设在途（大量未提交修改：`work/system/public/*`、`work/system-ui-*`、`docs/specs/2026-12-16-console-ui-modernization/`）；本计划一律不碰；提交只 add 自己文件。
- 类型门禁 21:25 复查已回到致命 0（21:05 时曾因在途改动有 1 条 TS2305，现已消）。

## 5. 风险与未决
- RQ-3 env 名与默认值 0 已定；若以后要收紧间隔/预算，需单独评估会不会错过抢收/限时窗口；
- 步骤表奖励段若牵连过大（局部变量/异常处理），退回同文件表，只保留顺序表；
- 29 条既有红、UI 改造均不在本计划内；
- DBOS PoC 未批准不启动。
## 6. 用户补充要求（2026-12-16）：代码即文档，可读性拉满

用户原话：「补充一点要求，要做到代码即文档，可读性还是要拉满的」。每批都必须落实：
- 命名表达意图：函数名说清做什么、变量名不含糊、不用内部编号代表业务；
- 注释写「为什么」与约束，不复述代码；每个新模块顶部写清职责、依据（spec 路径）、不变量、输入输出形状；
- 短函数、短分支、显式数据形状（JSDoc / 结构注释）；魔法数给常量名并注明依据；
- 测试即说明书：测试名用中文讲清行为，一个用例只讲一件事，关键约束配边界/反证用例；
- 可读优先于少写几行；但不做无关重排、不动他人文件的格式；
- 文件仍是一个功能域一个文件（§18.13）。