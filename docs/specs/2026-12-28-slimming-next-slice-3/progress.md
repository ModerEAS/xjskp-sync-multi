# cycle-error-ledger 工厂外搬（task-253 rev74）

- 日期：2026-12-28；状态：实现完成，待 lead 复核提交。依据：提交版 plan `24f46d2`；未实机、未请求、未 git add/commit。
- Timeline：`tree-4d8edd577e4b1db5` / `slim-cycle-error-ledger-impl-r77`。

## 基线与 golden

- 改前主文件：2576 内容行 / 108634 字节 / SHA-256 `13ddb49c8a570bd22482e02fa3a10e0139942c2efd5a9f376bffe5ca8436d0a7` / 85 导出。
- `runtime/tmp/task253-r77-golden-main.mjs`、`-meta.json` 已在改主文件前保存；统一锚点：起始唯一 `  const recordCycleError = (step, err) => {\n`（index 22305），终止于紧邻的 `  const isCycleSyncValue...` 前。块 59 行 / 2416 字节（含尾）；函数内层 57 行 / 2367 字节。

## TDD 与模块

- 新增 `work/cycle-error-ledger-line.test.mjs`：190 行 / 8523 字节，8 项测试。先跑红 exit1：新模块尚不存在；写模块后单独运行 8/8 通过。
- 覆盖：普通错误 entry/health/log；customerOrderSubmitError 两分类；action-blocked 完整字段/精简日志/health；action-blocked+customerOrderSubmitError 两分类 guard-blocked 与 iface 优先；四类 fatal 原对象上抛且零写账零日志 zero health；action-blocked 优先于 timeout 判定；null/字符串回退与缺省 moduleHealth；同 ledger 多 recorder 追加顺序/旧 entry 不变。
- 新 `work/cycle-error-ledger-line.mjs`：74 行 / 2953 字节 / SHA-256 `e887a13d052ab34710d8545ee8f9f4ee7c0d2977e3aa8c9ed5992fea2f4c1fdf`。直接 import 5 个 automation-errors predicate + customerOrderActionFailureCategory；只导出 `createCycleErrorRecorder({ cycle, cycleErrors, moduleHealth })`。
- 原函数体 2367 字节在新模块恰好出现 1 次、无修改；无顶层状态/getter/logger，仅原 console.log。

## 主文件接线

- 新增 `import { createCycleErrorRecorder } from "./cycle-error-ledger-line.mjs";`；原 593–651 整块换成 5 行同名工厂实例调用；`recordCycleError` 的 9 处调用/传参引用、direct `cycleErrors.push`、摘要 `cycleErrorCount`、其它错误 predicate、85 导出全部保持。
- **计划小误记已纠正**：plan 写“只删两个新未用导入名”，并称 `isUserStoppedError` 在主文件别处仍用。实际 AST/文本核对显示它的唯一使用也在被搬函数中；搬完主文件只剩 import，故按“仅删除因搬迁变成未使用的导入”同一规则把它一并删掉。最终删除 3 个：`isExperienceActionBlockedError`、`customerOrderActionFailureCategory`、`isUserStoppedError`。其它现有未用导入（如 createUserStoppedError、customerOrderGenerationErrorCategory）改动前后均在、未动。
- 最终主文件：2520 内容行（−56）/ 106304 字节（−2330）/ SHA-256 `bdb5b1765a6623517c6e50cb30a4d4e76d92f3c0436c423c76645f7d7f000fa7`。以 golden 按唯一锚点生成期望全文，临时文件 `node --check` 后 `fs.renameSync` 原子替换；最终实际===期望；85 导出逐项同。
- `git diff --numstat`：主文件 `+6/-62`，package-green `+1/-0`。
- `node runtime/tmp/merge-pkg.mjs`：`closure additions(1): cycle-error-ledger-line.mjs`；仅 WORK_FILES 加一项，package.json SHA-256 前后 `364689caa191fa508de689cac2d52503ac5618ffe9ad96eec565404b26d2c72e` 未变。

## 固定七文件回归（实际基线与最终）

文件：`cycle-error-ledger-line.test.mjs`（新）+ `dryrun-source-bundle`、`dryrun-callsite-arity`、`system-package-plan`、`inspect-garden-cycle.runtime-context-and-error-classes`、`inspect-garden-cycle.cyclic-note-experience`、`inspect-garden-cycle.water-and-wait-errors`。

- 接线前（新模块/新测已绿、主文件仍旧）：TAP `39 tests / 37 pass / 2 fail`，exit 1；保存 `task253-r77-before.tap`（UTF-16LE PowerShell 重定向）与 before-summary。
- 接线后最终：同集 `39 tests / 37 pass / 2 fail`，exit 1；pass 名单、fail 名单逐项完全一致。
- 2 项均为搬前既有失败：`experience action blocking is visible in cycle errors and module health`、`waitWithOnlineHeartTick records status refresh errors without aborting loop`。未改测试、未放宽断言。

## 门禁（最终文件）

- `node --check` 主文件/新模块/新测试：exit 0。
- `node runtime/tmp/_missing2.mjs`：exit0，`checked 1 new modules; files with suspicious refs: 0`。
- `npm run typecheck`：exit0，4030 条诊断，致命0。
- `npm run check`：exit0，765 个文件语法通过，致命0。
- `git diff --check`：exit0；新模块/测试/progress 尾随空白为0。

## 残余风险/说明

- 两个既有回归失败未修，最终固定集并非全绿；前后名单一致且未新增。
- 第三项未用 import 清理是 plan 字面闭集之外的修正，但属于同一文件同一搬迁派生清理，已报告 lead 复核；未改变任何业务/日志/错误行为。
- 未做真机验证；抽取为同步纯记账分支，无新增请求/await/预算。
- 主文件现在 2520 行；下一步若继续移除步骤记账簇需 Phase2 显式状态边界，不能据行数硬切。

## lead 复核

- 独立核对 3 个 import 在新主文件为 0 引用，接受 plan 从两名更正为三名；主文件仅同步删除这 3 个因搬走未用的名称。
- 独立重跑固定 7 文件：39 项 / 37 通过 / 2 项既有失败，名单与 before 一致；typecheck exit 0、致命 0。
- 无实机、无请求、无默认开关变化；测试仅新增本模块单测。
