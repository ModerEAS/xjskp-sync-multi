# 调度步骤包装器外搬（task-253 rev82，纯搬迁收尾）

- 日期：2026-12-29；状态：实现完成，lead 已独立复核并提交。
- 依据：提交版 plan `b51b7bb`；基线 HEAD `b51b7bb834bf7b74dd62709d866f315e0c34ea6e`。未实机、未请求、未 git add/commit。
- Timeline：`tree-4d8edd577e4b1db5` / `slim-scheduled-step-impl-r78`。

## Golden 与 TDD

- 改前主文件：2520 内容行 / 106304 字节 / SHA-256 `bdb5b1765a6623517c6e50cb30a4d4e76d92f3c0436c423c76645f7d7f000fa7` / 85 导出。golden、meta、expected、TAP、proof 保存在 `runtime/tmp/task253-r78-*`。
- 新 `work/cycle-step-scheduler-line.test.mjs`（128 行 / 5326 字节，8 项）先跑红 exit1：新模块不存在；写模块后单独运行 8/8 通过。
- 测试覆盖：无调度器直调同参/同引用、拒绝原样传播不重试；调度到期精确 moduleName/intervalMs/task 三项及 await 顺序；ran=true 且值为 undefined/null/0/空串/false 时原样返回；未到期返回同 fallback 引用且不执行 task/runCycleStep；runDue 拒绝传播；task 内 step 拒绝传播；默认 stepOptions 每次新建独立对象。

## 模块与接线

- 新 `work/cycle-step-scheduler-line.mjs`：21 内容行 / 731 字节 / SHA-256 `0d0ecb10ff9b3919575ee09c98bed14fcb2d59e607739ca8ae31d44ed039442b`；无 import、无模块级状态，仅导出 `createScheduledCycleStepRunner({ accountScheduler, runCycleStep })`。
- 原块 713–728 共 16 行 / 461 字节（含尾换行）；函数体与工厂返回 async 函数逐字一致，仅声明外壳变化。
- 主文件新增 import 后，原位置同名 const 接住 `createScheduledCycleStepRunner({ accountScheduler, runCycleStep })`；`refreshCycleState`、recordCycleError、水/种植/奖励等一切不动。
- 最终主文件：2509 内容行 / 106036 字节 / SHA-256 `fef543085ac8bef79320ad38f600dcf03f49d4d674df847856b78bd869236379`；`git diff --numstat` = `+5/-16`，−11 行 / −268 字节。以 golden 按唯一锚点生成期望全文（实际===期望），临时文件 `node --check` 后 `fs.renameSync` 原子替换。
- 85 个导出逐项一致；`runScheduledCycleStep(` 调用命中搬前/搬后均 12，调用点仅顺移，文本/参数/顺序未改（最终行 733、810、939、956、970、998、1619、1633、1649、1751、1765、1780）。
- `node runtime/tmp/merge-pkg.mjs`：exit0，`closure additions(1): cycle-step-scheduler-line.mjs`；仅 `work/system/package-green.mjs` WORK_FILES 新增 1 行（`+1/-0`）；`package.json` 未变。

## 固定八文件回归（实际前后）

文件：新 `cycle-step-scheduler-line.test.mjs` + `dryrun-source-bundle`、`dryrun-callsite-arity`、`system-package-plan`、`account-scheduler.test.mjs`、`inspect-garden-cycle.heartbeat-and-water.test.mjs`、`inspect-garden-cycle.team-runtime-session.test.mjs`、`status-artifact-fingerprint.test.mjs`。

- 接线前实跑：**42 tests / 42 pass / 0 fail / exit 0**，`task253-r78-before.tap` + before-summary。
- 接线后同集：**42 tests / 42 pass / 0 fail / exit 0**，pass 名单（42项）与搬前逐项完全一致，fail 均空。
- 未改任何既有测试或断言。

## 门禁

- `node --check` 主文件、新模块、新测试：exit 0（临时文件替换前亦通过）。
- `node runtime/tmp/_missing2.mjs`：exit 0，`checked 1 new modules; files with suspicious refs: 0`。
- `npm run typecheck`：exit 0，4031 条诊断，致命 0。
- `npm run check`：exit 0，767 个文件语法通过，致命 0。
- `git diff --check`：exit 0。

## 风险与收尾

- 纯闭包包装器搬迁，无新增请求/日志/状态；函数对象 `.name`/stack 位置可能因工厂声明不同，未发现业务依赖其名称或身份。
- 未实机；固定集全绿。
- 本批为批准的最后一个低风险纯包装器切口；不再继续找切片。后续若要继续瘦身，需另行批准 Phase2 的显式共享状态访问/接口改造。

## lead 复核

- 独立审阅 diff，实跑固定 8 文件：42 项 / 42 通过 / 0 失败；新模块 `node --check` exit 0；`typecheck` exit 0、致命 0。
- 至此纯搬迁收尾；后续不再以行数或包装器为由硬拆。
