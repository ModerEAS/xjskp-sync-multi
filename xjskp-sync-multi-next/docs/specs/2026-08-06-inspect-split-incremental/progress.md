# 进度记录

## 2026-08-06

- **当前状态**：Draft（只读侦察完成，未修改业务代码）
- **已执行侦察**：
  - 统计 `work/inspect-garden-dryrun.mjs` 共 11,907 行，导出块 36 个符号；
  - 识别 5 处模块级共享可变状态：`runHistory`、`lastOnlineHeartTickAttemptAtMs`、`lastFmlLandScanAttemptAtMs`、`cachedAccountLevelRows`、`schemaGameJsPath`；
  - 确认 `writeStatusDocuments`（8,917–10,139 行）为最干净抽取候选：仅依赖外部 `summarize*` 模块 + 少量共享状态（`runHistory` 11 处、`lastFmlLandScanAttemptAtMs` 2 处），可通过参数透传；
  - 确认引用该文件的入口：`process-manager.mjs`（启动路径）、`runtime-lock.mjs`（命令行识别）、`package-green.mjs`（打包清单）、`automation-worker.mjs`（import `runAutomationSession`）；
  - 确认 62 个测试文件，其中 3 个直接引用该文件导出（`automation-stop.test.mjs`、`status-doc-write.test.mjs`、`system-process-manager.test.mjs`）。
- **已创建文件**：本目录 spec.md / tasks.md / acceptance.md / progress.md / notes.md（均为 Draft）。
- **当前结论**：增量抽取可行，首选簇为"状态文档生成"（约 1,200 行 + 辅助函数）。
- **下一步**：等用户确认 Frozen 后，从 Task 1 开始实现（先建 `work/status-documents.mjs` + 新增测试 → 原文件替换 → 回归）。

## 2026-08-12

- **当前状态**：Frozen — Increment 1。
- **当前基线**：`inspect-garden-dryrun.mjs` 12,185 行，SHA-256 为 `a2d32823113075f1ccea85ad04b4d8aa0dd597dbded471bd4a8a2aca5db6c35e`。
- **复核修正**：水滴权威合并簇不是纯函数，包含时间、日志、状态合并与主文件内部依赖；本增量不迁移。
- **冻结范围**：只抽取 HTML/Markdown/秒数格式化，以及水滴状态展示/流转格式化；入口、导出面、业务状态和运行行为保持不变。
- **当前 Task**：Task 1，先写失败测试。

## 2026-08-12 完成记录

- **当前状态**：Increment 1 已实现并验收。
- TDD：两个新测试文件先因模块不存在失败；实现后格式化/水滴/状态文档/打包组合 13/13 通过。
- 结构：新增 `status-format-html.mjs`（27 行）和 `water-drop-status.mjs`（65 行）；新模块仅依赖既有格式模块，未反向 import 主文件。
- 主入口：`inspect-garden-dryrun.mjs` 从 12,185 行降至 12,109 行，尾部 34 个导出符号保持不变。
- 回归：花朵升级成本修复相关组合 22/22、核心循环组合通过、`npm run check` 通过、全量 1289/1289、差异检查通过。
- 运行：停止旧实例后在用户可见独立 PowerShell 启动新实例 `17b8d2a6-b415-4f24-a34c-0eea82b4cd3a`（PID 1164，端口 43722）。
- 账号恢复：维护窗口前实际只有 `2088802400753333` 在运行，因此只恢复该账号；未擅自启动已停止的账号 1。
- 首轮结果：循环完成、周期错误 0、模块健康 healthy；`flowerUpgrade` 为 `upgradedCount=0 / failedCount=0`，未再产生资源不足 301。
- 延后项：水滴权威合并簇、订单状态文档、高耦合状态文档整簇和 5 秒写盘专项均未进入本增量。

## 2026-08-12 Increment 2 开始

- 已确认 `writeOrderStatusDocument` 仅需要独立模块动作构造器、顾客动作描述器、时间格式化、`runHistory` 和原子写入器。
- `runHistory` 与写入器采用显式注入，新模块不需要也不得 import 主入口。
- 当前 Task：Task 6，先写失败测试。

## 2026-08-12 Increment 2 离线验收

- **当前状态**：离线验收完成，等待可见重启验证。
- TDD：新增 `order-status-document.test.mjs`，3 个测试先因模块不存在失败；实现后订单文档/既有状态文档/打包组合 11/11 通过。
- 结构：新增 `order-status-document.mjs`（71 行），直接依赖独立状态/格式模块；`runHistory` 与 `writeStatusArtifacts` 由主入口显式注入，不反向 import 主文件。
- 主入口：当前 `inspect-garden-dryrun.mjs` 为 12,090 行，SHA-256 为 `875a51c4cc76a3b7af7076cb125adf82ae9253bd28cc2da9e2b609fc12db4c85`；入口路径和尾部导出块保持不变。
- 打包：新模块已加入 `package-green.mjs` 顶层白名单和 `package.json` 语法检查。
- 回归：定向、核心循环、`npm run check`、全量测试和 `git diff --check` 均通过。
- 旁路修复：全量回归发现既有 `cyclicStoryOnlyHighestExperienceOrder` 服务端设置已加入但客户端规范键及固定数量断言未同步；按该功能已冻结规格做了最小契约同步，相关 76/76 通过。

## 2026-08-12 Increment 2 运行验收

- **当前状态**：Increment 2 已验收。
- 维护前快照：实例 `17b8d2a6-b415-4f24-a34c-0eea82b4cd3a` 只有账号 `2088802400753333` 运行；账号 `2088412652822060` 明确为 stopped。
- 可见重启：停止旧监听后，在用户可见独立 PowerShell 启动新实例 `da181a35-500a-46c6-a7bf-191725b4dea2`（服务 PID 1816，端口 43722）。
- 账号恢复：只恢复原活动账号 `2088802400753333`；账号 1 继续保持停止。
- 状态产物：`order-status.json` 的 UTC 写入时间从 `2026-08-12T02:00:07.4673586Z` 更新到 `2026-08-12T02:02:11.7781468Z`，日志连续出现 `orderStatusDocumentUpdated`。
- 健康结果：新实例至少完成 2 个循环，`cycleErrorCount=0`；未出现 `ERR_MODULE_NOT_FOUND`、`orderStatusDocumentWriteError`、未捕获异常或 Promise 拒绝。

## 2026-08-12 Increment 3 开始

- **当前状态**：Frozen，Task 9。
- 子代理并行复核：水滴权威簇、其他低耦合候选、测试/打包/运行边界三路均完成只读审计。
- 选择结论：优先抽取 59 行原子状态写入簇；它无业务状态和网络副作用，且已有写入重试测试基础。
- 延后结论：水滴权威簇可重构，但需要纯核心、日志包装器、固定时钟和 post-refill 可信度专项测试，不与本增量混做。
- 当前导出基线：33 个语义项，export 块 SHA-256 为 `b49bb2c2389d5a149cd5af08979dceaa6403339ae06535c56f74180615ef15b3`。

## 2026-08-12 Increment 3 实施与验收

- **当前状态**：实现和真实运行验收完成；完整全量测试被既有前端测试故障阻断。
- 实现：新增 `status-artifact-writer.mjs`（61 行）；主入口从 12,090 行降到 12,052 行并继续 re-export `writeStatusArtifacts`。
- 导出面：33 个语义项和 export 块 SHA-256 `b49bb2c2389d5a149cd5af08979dceaa6403339ae06535c56f74180615ef15b3` 均未变化。
- 回归：定向 12/12、核心组合、`npm run check`、排除两个已确认故障前端测试文件后的其余 1245/1245、限定 `git diff --check` 通过。
- 完整全量：1290 项中 1286 通过、4 失败。`system-public-app.test.mjs` 有 3 个 experience guard rearm 用例在单独运行时仍失败；`system-queue-dashboard-view.test.mjs` 单独运行约 144 秒后 Node 堆内存耗尽。这两处不 import 本次新模块，也不在本次修改文件内，记录为独立风险，不越界修复。
- 测试副作用：系统进程类测试结束后真实 43722 服务不再监听，且 `desired-runs` 被污染；已重新在可见 PowerShell 启动实例 `e0131464-d4e3-4b10-b440-d95352b25ffb`（PID 3540）。
- 运行验收：原活动账号 `2088802400753333` 至少完成 2 个新循环，`garden-status.json` 和 `order-status.json` 均推进，`cycleErrorCount=0`，写入/模块加载/未捕获错误为 0。
- 现场恢复：测试污染曾把原 stopped 账号 `2088412652822060` 自动拉起；已通过正式 API 立即停止并确认其 `desiredState=stopped`，当前只运行 `2088802400753333`。

## 2026-08-12 Increment 3 阻断项复核修正

- rearm 失败：诊断期间 `work/system/public/app.js` 与 `work/system-public-app.test.mjs` 被任务外并发工作更新；最新工作树相关 5 项和整文件均通过，本任务不重复修改。
- queue OOM：根因不是生产渲染泄漏，而是测试断言失败时 `assert.deepEqual` 递归格式化包含 `parentNode/children/ownerDocument/writes` 的双向 Fake DOM 图。正常整文件 17/17，32 MB heap 也通过；故意制造普通期望差异时可稳定触发 OOM。
- 修复范围：仅在 `system-queue-dashboard-view.test.mjs` 将 DOM 写记录归一化后比较，并补齐莳花最高经验子开关的控制 ID 与父开关联动期望；不修改生产代码。
- 现场归因修正：只读审计未发现任何测试请求正式 43722、使用正式 runtime、执行真实启停脚本或 kill 正式 PID。此前服务/desired-runs 变化与任务外并发运行验证时间吻合，不能归因于全量测试。
- 并发边界：当前正式服务和账号状态仍被外部流程持续更新，本任务不再停止账号或重启服务，避免覆盖另一条工作。

## 2026-08-12 Increment 3 最终验收

- **当前状态**：Increment 3 已完整验收。
- queue 测试修复后，在 `--max-old-space-size=32` 下整文件 17/17 通过；失败断言不再递归序列化完整 Fake DOM 图。
- 最新并发前端工作树中 `system-public-app.test.mjs` 42/42 通过，原 3 个 rearm 失败已消除，本任务未覆盖其源码改动。
- `npm run check` 通过；完整 `node --test work/*.test.mjs` 为 1304/1304，耗时约 71 秒。
- 正式 runtime 测试隔离实证：全量前后实例均为 `5666a729-9be1-4511-9182-609219928822`、PID 55264；active/desired 账号集合及时间戳未变化，`app.js` 与对应测试文件 mtime 未变化。
- 本次只修测试可靠性，未修改生产代码，因此不再次重启或改变当前外部运行账号状态。
