# Phase2A runCycleStep 显式访问器 + 运行时工厂外搬（task-253 rev90）

- 日期：2026-12-29；状态：实现完成，lead 已复核并提交。
- 依据：提交版 plan docs/specs/2026-12-29-dryrun-phase2-design/plan.md；基线 HEAD `dc784de`。
- Timeline：`tree-4d8edd577e4b1db5` / `slim-phase2a-cycle-step-runtime-impl-r80`。未 git add/commit，未实机、未请求、未停/启测试号或 worker。

## Golden 与固定基线

- 改前主文件：2509 内容行 / 106036 字节 / SHA-256 `fef543085ac8bef79320ad38f600dcf03f49d4d674df847856b78bd869236379`；golden+meta 在 `runtime/tmp/task253-r80-golden-*`。
- 先实跑固定12中的11个已有文件：48 tests / 41 pass / 7 fail / exit1，完整名单存 `task253-r80-before-existing11-summary.json`。
- 新 `work/cycle-step-runtime-line.test.mjs`（264 行 / 12767 字节，18 项）先红：模块不存在 exit1；实现模块后 18/18 通过。
- 接线前再实跑完整固定12文件：66 tests / 59 pass / 7 fail / exit1（TAP `task253-r80-before.tap`）。

## 实现

- 新 `work/cycle-step-runtime-line.mjs`：62 行 / 2332 字节 / SHA-256 `07d4168d335e7f2d13fc9483bc7d59bd6494f95b6cd86fd3eb17bd064697256d`；无 import、无顶层状态，只导出 `createCycleStepRuntime(7 deps)` 返回 `{runCycleStep}`。包含原 isCycleSyncValue、adoptCycleStepSync（写入改 `setSyncValue(candidate)`）、runCycleStep（读改 `getSyncValue()`，await/顺序/标签全部保留）。
- 主文件：新增 import `createCycleStepRuntime`（当前229行）；删除原597–615 helper与685–713 runCycleStep；在667–679建 `cycleSyncAccess = {getSyncValue:()=>syncValue,setSyncValue:(next)=>...}` 并以同名 `const { runCycleStep } = createCycleStepRuntime({...7 deps})` 接住。
- `processCustomerOrderDueEvent` 与原 `customerOrderDueEventInFlight` 留主文件（当前599起）；`runScheduledCycleStep` 工厂仍680–683；`refreshCycleState` 684–688；`recordCycleError` 工厂仍593–597。所有调用点未改、85导出逐项未变、名 `/isCycleSyncValue|adoptCycleStepSync/` 在主文件为0。
- 最终主文件 2475 内容行 / 104651 字节 / SHA-256 `ebb4037818d7a4f12663760bbba529e084ea3b301f30bc5ff3b9591c275d74ae`；`git diff --numstat` = `+13/-47`（净−34行）；以 golden 按唯一锚点生成期望，临时 `node --check` 后 rename，最终实际===期望。
- `merge-pkg.mjs` exit0：`closure additions(1): cycle-step-runtime-line.mjs`；仅 package-green WORK_FILES +1。`package.json` SHA-256 `364689caa191fa508de689cac2d52503ac5618ffe9ad96eec565404b26d2c72e` 未变。

## 差分对拍

- `runtime/tmp/task253-r80-differential.mjs` 从 golden 原文截取旧 helper/runner，仅加 `onSet` 观测，不修改判定；同配置独立旧闭包 vs 新 runtime。
- 145 个场景：11 种 result（syncValue 普通/顺序相反、4种 sync-shaped 键、无 sync、falsy/0 syncValue、数组、primitive、undefined、reject）×6 due（noop/setS2/setUndefined/setNull/throwPlain/setS2ThenThrow）×2 errorStep，另加无法管理的 hooks/options/initial 等。
- 比较：抛错标签、返回对象角色/结构、最终 sync、set/observe/health/record/due/fn 的完整事件序列、调用次数。结果 `scenarios:145, mismatches:0`（`task253-r80-differential-result.json`）。

## 最终固定12文件回归

文件：`cycle-step-runtime-line.test.mjs` + `dryrun-source-bundle`、`dryrun-callsite-arity`、`system-package-plan`、`inspect-garden-cycle.loop-measurements`、`customer-order-due`、`heartbeat-customer-orders`、`cyclic-note-experience`、`runtime-context-and-error-classes`、`water-and-wait-errors`、`experience-guard-actions`、`experience-guard-atomicity`。

- 接线后实际：**66 tests / 59 pass / 7 fail / exit1**；tests 数、pass 名单、fail 名单与接线前逐项完全一致（TAP `task253-r80-after.tap`）。
- 7 项均为接线前既有失败，无新增：customer-order due later serial boundary、inactive flower art partial data、experience action blocking health、experience guard atomic team order、waitWithOnlineHeartTick 生成/处理 customer orders 两 case、waitWithOnlineHeartTick status refresh error。未改测试/断言/跳过。

## 门禁

- `node --check` 主文件、新模块、新测试：exit0。
- `_missing2` 最终：exit0，`checked 1 new modules; files with suspicious refs: 0`。
- `npm run typecheck` 最终：exit0，4041 诊断，致命0。
- `npm run check` 最终：exit0，770 文件语法通过，致命0。
- `git diff --check`：exit0。

## 过程回滚记录（最终无残留）

- 首次生成期望时错误地把已外搬的 `runScheduledCycleStep` 工厂也纳入替换段；`_missing2` 同时报告新模块注释中对 `runGardenCycle` 的词面引用。此时 typecheck 失败（runScheduledCycleStep 缺失，致命12处）。立即用 golden 恢复主文件，修正右锚点为 `const runScheduledCycleStep = createScheduledCycleStepRunner({` 之前并改写注释，重新生成/检查后落位；最终上述门禁全绿。
- 初始差分脚本的旧 oracle 未把 due 外部写绑定同步到旧闭包，造成假差异；修正一次性 harness 的 setter/current 观测后145/0。生产代码未因 harness 调整。

## 残余风险

- 7 项既有红覆盖 due event/health/await 调度等相邻行为，最终只能证明“名单不恶化+新18项+145差分”，不能称相关旧测试全绿；未改这些既有失败。
- 显式 getter/setter 是同步调用、只读写同一边界变量；如果未来在工厂创建后重赋 `syncValue` 绑定本身（不是赋值）或改变 moduleHealth/loopMeasurements 引用，须重审闭包语义。
- 未实机；本批不新增请求，纯状态访问边界改造，实际运行验证由 lead 后续安排。

## lead 复核

- 独立审阅主文件 diff 与新模块；仅把原两个 helper 和 runCycleStep 外搬，使用两个纯读写访问器，due/inFlight/调度工厂/其它状态未动。
- 独立重跑固定 12 文件：66 项 / 59 通过 / 7 项既有失败；逐项比对 before/after 的 pass、fail 名单一致；差分结果 145 场景 mismatches=[]。
- `node --check`、`_missing2`、`git diff --check`、typecheck(致命0)与 check 通过。未实机、未重启当前测试号进程；后续仅被动观察正常周期即可，不新增请求。
