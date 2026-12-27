# 开发手册总索引（AGENTS.md 的按需细则）

[AGENTS.md](../../AGENTS.md) 只保留每次都必须遵守的红线与最关键做法；本目录保存从原 AGENTS.md 拆出的完整细则，**与主文件同等有约束力**。

## 强制阅读怎么执行

- 路由表在 [AGENTS.md](../../AGENTS.md) §0。接到任务先对照路由表，找出全部触发的场景；拿不准就全部读。
- 必须用 `read` 工具**完整读完当前版本**，包括本文件最后的历史对照只需在查旧编号时读；不得用摘要、记忆或「以前读过」代替。
- 开工第一步回复或任务记录第一行写「已读手册：…」；交付时在固定「已读手册」栏再列一次。没写＝没读。
- 漏读后动手即违规：立即停下补读、回查已做的内容并如实报告，不得报完成。
- 转派子任务：主 Agent 把触发的必读文件路径和「先读再干」写进任务说明，交回时核对子任务的已读回执。

## 手册清单

| 手册 | 什么时候必读 | 内容 |
| --- | --- | --- |
| [workflow.md](workflow.md) | 新需求/需求分析；写或更新 spec、plan、tasks、acceptance、progress、notes；实现、测试、验收、交付汇报；UI 或 API 改动 | 原 §4 新需求流程与 plan 落盘、§5 文档职责、§6 实现流程、§8 TDD 与测试、§13 UI、§14 API、§16 输出格式、§17 最终原则、§18.8 汇报纪律 |
| [automation.md](automation.md) | 游戏自动化、奖励领取、发请求、默认开关、实机验证、收益/资源/升级/购买/活动决策、巡检、持续迭代 | 原 §18.1–18.6、§18.9、§18.23；含默认开关与实机纪律 |
| [safety.md](safety.md) | 接触账号、隐私、凭据、日志/状态/截图/报错等可见输出；数据库、依赖、鉴权、支付、删除、导入导出、上传下载、并发缓存、定时任务、部署/CI、公共 API、公共工具、全局配置；Git 操作 | 原 §9 数据库、§10 依赖、§11/§11.1 安全与个人信息、§12 高风险、§15 Git、§18.10 单分支无工作树 |
| [code-gates.md](code-gates.md) | 修改/新增 `work/` 下代码或测试、运行门禁、模块划分、编辑 `work/inspect-garden-dryrun.mjs` | 原 §7 规模与模块、§18.7 单写权、§18.11 类型门禁与 JSDoc、§18.12 三种红 |
| [splitting.md](splitting.md) | 拆分、搬迁、重构、调整模块边界或决定阶段顺序 | 原 §18.12b 阶段优先级与欠账、§18.13 拆分判据、§18.14–18.22 搬迁硬规矩摘要 |

## 旧章节对照（代码/文档里的「AGENTS.md §x」按此查）

原 AGENTS.md 的编号不再在主文件出现，但旧引用继续有效，按表找新位置。**这些旧编号只作查找用，不再复用。**

| 原 AGENTS.md 章节 | 现在的位置 |
| --- | --- |
| §1 核心原则、§2 输出语言规则、§3 工作边界 | [AGENTS.md](../../AGENTS.md) 对应各节 |
| §4 新需求流程、§4.1 方案必须及时落盘 | [workflow.md](workflow.md) §4、§4.1 |
| §5 文档职责 | [workflow.md](workflow.md) §5 |
| §6 实现流程 | [workflow.md](workflow.md) §6 |
| §7 代码规模与模块划分规则 | [code-gates.md](code-gates.md) §7 |
| §8 TDD 与测试规则 | [workflow.md](workflow.md) §8 |
| §9 数据库规则 | [safety.md](safety.md) §9 |
| §10 依赖与环境规则 | [safety.md](safety.md) §10 |
| §11 安全规则、§11.1 个人信息保护 | 红线摘要见 [AGENTS.md](../../AGENTS.md) §2.2；全文见 [safety.md](safety.md) §11、§11.1 |
| §12 高风险改动规则 | [safety.md](safety.md) §12 |
| §13 UI / 前端任务规则 | [workflow.md](workflow.md) §13 |
| §14 API / 后端任务规则 | [workflow.md](workflow.md) §14 |
| §15 Git 规则 | [safety.md](safety.md) §15 |
| §16 输出格式 | [workflow.md](workflow.md) §16 |
| §17 最终原则 | [workflow.md](workflow.md) §17 |
| §18.1–§18.7 | [automation.md](automation.md) §18.1–§18.6；§18.7 在 [code-gates.md](code-gates.md) |
| §18.8 汇报纪律 | [workflow.md](workflow.md) §18.8 |
| §18.9 任务板与巡检 | [automation.md](automation.md) §18.9 |
| §18.10 单分支、无工作树 | [safety.md](safety.md) §18.10 |
| §18.11 类型门禁与 JSDoc 规范、§18.12 三种红 | [code-gates.md](code-gates.md) §18.11、§18.12 |
| §18.12b 阶段性优先级 | 红线摘要见 [AGENTS.md](../../AGENTS.md) §4；全文见 [splitting.md](splitting.md) §18.12b |
| §18.13 拆分判据 | [splitting.md](splitting.md) §18.13 |
| §18.14–§18.22 分批历史、搬迁硬规矩 | [splitting.md](splitting.md) §18.14–18.22；逐批记录原文见 [phase-one-batch-history.md](../specs/2026-12-09-project-slim-modules/phase-one-batch-history.md) |
| §18.23 持续自动迭代与资产增长 | [automation.md](automation.md) §18.23 |
| （新）强制阅读、路由表、完成自检 | [AGENTS.md](../../AGENTS.md) §0、§5 |

## 维护规则

- 新增或修改细则：先改对应手册；只有每次任务都必须知道的红线才写进 AGENTS.md，并同步路由表。
- 调整手册章节时同步更新上表；旧编号条目不许删到指空。
- 状态类内容（阶段、开关清单、进展）写日期，以代码与最新 spec 的 progress.md 为准。
- 改完检查全部相对链接可达、无内容丢失，再跑 `npm run check`。
