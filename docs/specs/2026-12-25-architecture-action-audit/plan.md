# 纯计算与统一执行架构只读审计（2026-12-25）

Status: 只读审计完成；未进入实现流程

## 目标与口径

- 核对两件事：① 项目是否真的整理成了“计算行为（纯函数）→ 执行行为（副作用）”的模式，是否类似 Redux；② 所有发送请求的执行行为是否都可被记录。
- 口径：以当前工作区源码、测试和设计文档为准，区分“设计宣称”“已经落地”“仍未覆盖”。本次只读，不改业务代码、不提交、不建分支或工作树、不发起实机请求；只做静态检索与本地不联网单测。
- 完整证据与结论见同目录 [code-audit.md](./code-audit.md)。

## 步骤与数据来源

1. 读 `docs/specs/2026-12-16-architecture-decoupling/` 与 `docs/specs/2026-12-09-request-queue/`，确认原定架构口径与完成边界。
2. 只读检查核心实现：`work/action-executor.mjs`、`work/request-queue.mjs`、`work/game-protocol-gateway.mjs`、`work/automation-state.mjs`、`work/status-document-store.mjs`，以及七个已迁移域和 `work/cycle-reward-steps.mjs`。
3. 六个只读子代理并行分工并交叉核对：执行器与领取域、自发送域、全部网络发送路径、动作流水与日志、Redux 形态对照、文档与 Git 历史漂移。
4. 主线复核原始代码和行号，并运行四类定向现有单测（不发网络）：执行器、请求队列、动作日志、状态文档。

## 最终结论与依据

- **模式是“部分落地的计划→执行分层”，不是 Redux**（文档+源码已证）：`docs/specs/2026-12-16-architecture-decoupling/spec.md:7,22` 明确非目标包括单一 store、不可变状态、观察者，走“纯函数内核 + 命令式外壳”。实际是 `summarize*/plan*` 产出普通动作数据 → `runActions`/`runActionLoop` 命令式执行 → 写回可变的显式 state；没有 store/reducer/dispatch/subscribe，也没有不可变更新。
- **计划函数并非全部严格纯**（源码已证）：有 25 个 `plan*`/`decide*` 导出（23 个文件，静态口径），但有的读盘/写模块缓存（如 `work/collection-state.mjs:12-15` → `work/collection-config.mjs:133-153`），不少默认读 `Date.now()`/环境配置。
- **统一执行器只覆盖 7 个域**（源码已证）：`runActions` 4 个领取域（签到、花艺达档、等级奖励、周活跃额外奖励），加 `runActionLoop` 3 个自发送域（福利宝箱、每日任务、订单里程碑）；共 7 处传 `state.actionLedger`。奖励段 12 步中主线、邮件、每日一签、循环剧情、循环便签 5 步未迁；奖励段外的业务未统一。12-16 之后没有新增迁移。
- **不是所有发送请求都经过统一队列**（源码已证）：`main()` 激活的请求队列只覆盖运行上下文内经 `requestSync`/`rawRequest` 的请求；一次性 CLI 的 6 处 `ws.request`、连接/重连登录、启动 HTTP、静态配置同步、若干独立 `fetch` 均在外。队列默认最小间隔/单轮预算为 0，也不是天然限速。
- **不是所有发送请求的执行行为都可被记录**（源码已证）：动作流水账只记进入执行器的 7 个域的成功/普通失败；跳过、致命上抛、经验/停机拦截、钩子里的补拉请求均不记。账本只在进程内、上限 50 条；状态 JSON 的 `recentActions` 是最后写出的最近 20 条切片，不回填、重启即空。队列另有请求级内存快照（最近 20 条），但也不覆盖直发且无动作语义。通用动作日志 `actionExecuted/actionFailed` 只有规则与测试，没有生产发射点。
- **未覆盖项新旧来源（2026-12-25 追问补充，Git 已证）**：以 12-16 Batch 5 提交 `c6a4b45` 为基线、当前 HEAD `134bae2` 对照，带 `requestSync(` 的 41 个顶层非测试文件中 33 个基线已存在；其中 19 个业务模块当时就已直接发请求且至今未迁入执行器。旧账占多数，不是“没覆盖的都是新加的”。同时，12-16 后新增的 34 个业务模块中至少 17 个带发送路径且未接执行器/流水账，新功能确也有未接入的。详见同目录 [git-history.md](./git-history.md)。

## 验证结果

- `node --test --test-reporter=dot work/action-executor.test.mjs work/request-queue.test.mjs` → exit 0，25 个通过点。
- `node --test --test-reporter=dot work/system-action-log.test.mjs work/status-document-state.test.mjs work/request-queue-activation.test.mjs` → exit 0，43 个通过点。
- 未跑全量回归；没有实机或真实网络发送。测试只证明当前用例，不代表全量路径。

## 实机请求预算

- 0 次。本次是纯静态只读审计与本地不联网测试，不涉及测试号、主号或生产数据。

## 待定项与风险

- 调用点数量为静态 grep 粗口径（含定义、注释、包装），不能当实际请求次数或业务域数量；部分注入式 `request(...)` 回调未逐一追完全部装配。
- 取样期间工作区有并行提交：`drift-auditor` 以 `181ea86` 取样，收尾时 HEAD 为 `134bae2`，两者之间本审计涉及的核心实现文件无差异。
- 本次未提出实现任务，不建议把上述缺口描述成“已完成全量统一”；若要继续，先明确是补观测还是继续迁移，再立项。