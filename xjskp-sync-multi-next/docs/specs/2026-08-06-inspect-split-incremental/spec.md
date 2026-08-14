# inspect-garden-dryrun.mjs 增量拆分规格

Status: Increment 1 Accepted / Increment 2 Accepted / Increment 3 Accepted

## 背景

`work/inspect-garden-dryrun.mjs` 在第 6 项开始前为 12,185 行，是自动化核心（登录 + 主循环 + 全部动作）。虽然 AGENTS.md 规则临时豁免了超 500 行文件，但超大文件已带来实际维护负担：

- 定位单块逻辑困难，滚动与查找成本高；
- 测试依赖该文件导出（`inspect-garden-cycle.test.mjs` 直接 `import` 全流程测试）；
- 新增业务需在文件内部小心翼翼插入，容易触碰既有闭包状态；
- 代码审查关注面过大。

## 目标

在不改变任何对外行为与路径契约的前提下，按"增量抽取"方式逐步把该文件拆成多个模块：

1. 每次只抽取一个**低耦合、输入输出清晰**的簇；
2. 抽取后原文件保留导出面不变，`automation-worker.mjs`、`process-manager.mjs`、`package-green.mjs`、`runtime-lock.mjs`、既有测试的引用方式全部不变；
3. 每抽取一簇立即跑相关定向测试 + `npm run check` + 全量 `npm test` 回归；
4. 以 `Status: Frozen` 为准，未确认前只做只读侦察与文档，不修改业务代码。

> **2026-08-12 冻结决定**：原方案把"整簇搬走 `writeStatusDocuments`"作为首个 Task 已被否定。水滴权威合并簇经逐行复核后也确认包含 `Date.now`、日志、`mergeLandSync` 与多项主文件内部依赖，本增量不迁移。Increment 1 只抽取两组已确认纯函数：HTML/Markdown/秒数格式化，以及水滴状态展示/流转格式化。详见 [notes.md](./notes.md)。

> **2026-08-12 Increment 2**：`writeOrderStatusDocument` 的动作构造与描述依赖均已位于独立模块；`runHistory` 和原子写入器可显式注入。冻结为新增 `work/order-status-document.mjs`，保持路径、字段、规则文案和结构化日志逐项兼容。

> **2026-08-12 Increment 3**：三路子代理只读复核后，冻结为抽取 `sleepSync`、`isRetryableRenameError`、`writeStatusArtifacts` 到 `work/status-artifact-writer.mjs`。该簇仅依赖同步文件系统和显式 options，不拥有账号状态、网络请求、动作顺序或结构化日志。水滴权威簇虽然可进一步设计为纯核心加日志包装器，但仍涉及时间、合并和可信度语义，本增量继续延后。

## 非目标

- 不改变运行行为、环境变量契约、退出码、状态产物格式、日志行结构。
- 不重命名、不移动、不删除原文件路径 `work/inspect-garden-dryrun.mjs`（进程管理器、打包、运行时锁均按该路径识别）。
- 不一次性整拆（改动面过大、共享状态归属不明，风险高）。
- 不升级依赖、不引入构建工具、不改变运行方式。
- 不重建测试基础设施，不删除既有测试。

## 用户流程

无用户可见行为变化。维护者视角的流程：

1. 实现者阅读本 spec + tasks.md + acceptance.md；
2. 按 tasks.md 顺序，每次只执行一个 Task；
3. 每完成一个 Task 跑回归并更新 progress.md / acceptance.md；
4. 全部 Task 完成后验收。

## 业务规则（抽取边界约束）

- **路径契约**：`work/inspect-garden-dryrun.mjs` 必须持续存在并保持导出面（`runAutomationSession`、`runGardenCycle`、`createTeamOrderSessionRuntime`、`openGameWsSession`、`reopenGameWsSessionWithRetry`、`GameWs`、`autoUpgradeFlowers`、`writeStatusArtifacts`、`classifyAutomationError` 等，见文件尾部 export 块）。
- **环境变量契约**：`STATUS_DOC_DIR`、`STATUS_HTML_PATH`、`STATUS_MD_PATH`、`STATUS_JSON_PATH`、`ORDER_STATUS_JSON_PATH` 等读取位置与含义不变。
- **状态产物契约**：`garden-status.html/md/json`、`order-status.json` 的字段与格式不变（含 HTML 类名、MD 表格列、JSON 字段名）。
- **日志契约**：`{step: ...}` 结构化日志的关键行（`statusDocumentUpdated`、`statusDocumentWriteError`、`experienceGuardActionSkip` 等）与现有格式一致。
- **共享状态**：抽取出的函数若依赖模块级单例状态（如 `runHistory`、`lastFmlLandScanAttemptAtMs`、`lastOnlineHeartTickAttemptAtMs`、`cachedAccountLevelRows` 等），必须通过参数或新建状态持有者显式传入，不得在新模块内隐式共享；原文件保留该单例的所有权与更新点。
- **共享函数**：抽取出的函数依赖的其他内部函数（如 `escHtml`、`mdCell`、`decorateWaterDropStatus`、`buildWaterDropFlow` 等）需一并随簇迁移，或在原文件内保留并提供 re-export。
- **循环依赖**：新模块不得 import 原文件（原文件仍 import 新模块），避免 ESM 循环依赖。

## 技术约束

- ESM（`"type": "module"`），Node >= 22。
- 新模块文件命名遵循现有 `work/*.mjs` 风格；Increment 3 已新增 `work/status-artifact-writer.mjs`。
- 单业务文件建议不超过 500 行（AGENTS.md 第 7 节），新模块若超限应继续拆分。
- 不改动 `package.json` scripts 的引用。

## 验收标准摘要

- 全量 `npm test`（`node --test work/*.test.mjs`）通过，且测试文件数量不减少。
- `npm run check`（全部 `node --check`）通过。
- 原文件导出面（文件尾部 `export {}` 块）与拆分前逐项一致。
- `work/inspect-garden-dryrun.mjs` 行数下降且职责边界更清晰；Increment 1 是低风险起点，不以大幅减行冒充完成整文件拆分。
- `runtime-lock.mjs` 对 `inspect-garden-dryrun.mjs` 的命令行识别、`process-manager.mjs` 的启动路径、`package-green.mjs` 的打包清单保持不变。
- 抽取的每个新模块有对应新增单元测试，覆盖其公开函数的核心行为。

## 风险点

- **共享状态泄漏**：抽取时若漏掉某个模块级单例的读取点，会静默改变行为。缓解：抽取后对照原文件与模块的引用点，并依赖 `inspect-garden-cycle.test.mjs` 全流程回归。
- **HTML/MD 输出差异**：字符串拼接模板改动易引入空白/转义差异。缓解：`status-doc-write.test.mjs` 已有产物校验，抽取后逐项比对快照。
- **循环依赖**：新模块若需要原文件内部函数，应先把该函数抽到共享模块，再让两边 import。
- **超大文件既有历史**：已有超大文件不默认整文件重构，只改当前任务相关区域（AGENTS.md）。本次是用户明确授权的结构拆分，范围限定在抽取目标簇。

## 验收/进度记录

- 见 `tasks.md`、`acceptance.md`、`progress.md`、`notes.md`。
