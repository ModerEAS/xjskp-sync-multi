# 下一候选：runScheduledCycleStep 闭包包装器外搬（只读提案）

Status: Draft（只读评估，未实施；待 lead 复核后再另轮授权）

## 当前基线（2026-12-29 实际读取）

- HEAD `474208eb18949a3513526df83e19eb35cced9d12`；记录记账器提交 `4791ec4` 已是 HEAD 祖先。
- `work/inspect-garden-dryrun.mjs`：**2520 内容行 / 106304 字节 / SHA-256 `bdb5b1765a6623517c6e50cb30a4d4e76d92f3c0436c423c76645f7d7f000fa7` / 导出 85**；`runGardenCycle` 当前 498–约2037（实施时以实际锚点为准）。
- 已提交搬迁：`water-state-trace.mjs`、`post-water-growth-line.mjs`（含 tracker）、`water-seeded-loop-line.mjs`、`cycle-error-ledger-line.mjs`。
- 手册当前版本未变，沿用本会话完整读取；未实机、未请求、未改代码/测试/默认/runtime 业务状态。

## 结论

仍有 **1 个可直接机械对拍的闭包包装器切口**：`runScheduledCycleStep` 当前 **713–728 行（16 行 / 461 字节，含尾换行，index 26786–27247）**。它只捕获 **2 个稳定外层引用** `accountScheduler`（573 行 const）与 `runCycleStep`（684 行 const），不直接读写任何可变状态、不调用请求、不碰循环/错误账本；可整块搬到新 `work/cycle-step-scheduler-line.mjs`，仅加工厂外壳。

这是纯搬迁可做的**最后一块有意义包装器**。其价值是单独划出“是否到期由账号调度器决定”的适配边界，使后续 `runCycleStep` 的状态改造不牵连到期门。**不保证之后还有值得做的纯搬迁**：剩余纯函数/别名要么无独立职责，要么已绑定共享可变状态（见末节）。

### 精确锚点

- 起点唯一全文（当前713行）：`  const runScheduledCycleStep = async (\n`（含换行全文出现1次；index 26786）。
- 终点止于紧邻：`  const refreshCycleState = async (errorStep, currentSyncValue, fn) => runCycleStep(\n`（当前729行，全文出现1次；index 27247）。
- 中间原文16行 / 461字节；**不数括号**，用起止字符串 + slice长度/行数/字节数断言。
- 原函数体（720–727）含：空 accountScheduler 直返 `runCycleStep(errorStep,fallback,fn,stepOptions)`；有调度器时 `await accountScheduler.runDue(moduleName,{intervalMs,task:()=>runCycleStep(...)})`；`scheduled.ran` 真返回 `scheduled.value`，否则返回原 `fallback`。

### 自由依赖（已逐标识符核对）

| 名称 | 声明/性质 | 在块内用法 | 注入方式 |
| --- | --- | --- | --- |
| `accountScheduler` | 573 行 `const accountScheduler = options.accountScheduler || null;`，不改赋 | 2 次：判空、`runDue` | 工厂 deps 原对象引用 |
| `runCycleStep` | 684 行局部 const 函数，不改赋 | 2 次：无调度器直调、`task` 内原 callback | 工厂 deps 原函数引用 |
| `moduleName, intervalMs, errorStep, fallback, fn, stepOptions = {}` | 调用参数 | 原样传递/返回 | 保持原签名；默认 `{}` 每次调用新对象的行为不变 |
| `scheduled` | 块内局部 | 取 `value/ran` | 留在搬迁函数内 |

其余无闭包自由名（没有 console/JSON/请求模块/循环状态/错误集合/options/syncValue/cycle）；`await` 也原样。依赖只有2项，且两者是在调用工厂时已固定的稳定引用（`options.accountScheduler` 与 `runCycleStep` 在该位置之后不复写）。

## 建议最小接口

```js
// work/cycle-step-scheduler-line.mjs — 无 import、无模块级状态，只导出工厂
export function createScheduledCycleStepRunner({ accountScheduler, runCycleStep }) {
  return async (
    moduleName,
    intervalMs,
    errorStep,
    fallback,
    fn,
    stepOptions = {},
  ) => {
    if (!accountScheduler) return runCycleStep(errorStep, fallback, fn, stepOptions);
    const scheduled = await accountScheduler.runDue(moduleName, {
      intervalMs,
      task: () => runCycleStep(errorStep, fallback, fn, stepOptions),
    });
    if (scheduled.ran) return scheduled.value;
    return fallback;
  };
}
```

原713–728行的函数表达式在工厂内只把首行 `const runScheduledCycleStep = ` 换成 `return `、外加大括号工厂壳；参数、body、默认参数、逗号/换行可逐 token 对照（除声明壳外原字节应连续存在）。

### 主文件接线（另轮授权后）

1. 在既有邻接模块 import 区域加一行：`import { createScheduledCycleStepRunner } from "./cycle-step-scheduler-line.mjs";`。
2. 713–728 原块替换为原位置同名：
   ```js
   const runScheduledCycleStep = createScheduledCycleStepRunner({
     accountScheduler,
     runCycleStep,
   });
   ```
3. 其余文件不动：12 个调用点（当前 744、821、950、967、981、1009、1630、1644、1660、1762、1776、1791）名称/参数/顺序完全保持；729–733 `refreshCycleState` 不动；任何错误记账、水/奖励/分享策略不动。

### 允许差异闭集与不变量

允许：新文件头注释与 factory 壳；主文件新增 import、原块换为 factory 调用；函数对象 `.name`/stack 位置因换声明方式可能不同（未发现业务依赖 `.name`）；`runtime/tmp/merge-pkg.mjs` 自动登记一项 `package-green.mjs`。

必须相同：
- 无 scheduler 时同步调用（仍在 async 函数内返回 Promise）`runCycleStep(errorStep,fallback,fn,stepOptions)`，参数及 `stepOptions` 对象引用原样；不触碰 scheduler。
- 有 scheduler 时先以原始 `moduleName` 调 `runDue`，第二参数仅 `{intervalMs, task}`；`task` 每次被调用时再用同一组实参与 `stepOptions` 调原 `runCycleStep`。
- `await runDue` 顺序、抛错传播（无新增 try/catch）、`scheduled.ran` 的真假分支、`scheduled.value` 原样返回（含 undefined/null）、未到期原 `fallback` 同一引用返回均相同。
- 85 导出数/导出清单、12 个调用点、trace/日志、请求次数/间隔、错误分类/健康/摘要均不变。

## 最小回归与验收

实施轮先写 `work/cycle-step-scheduler-line.test.mjs`（预计约8项，不靠旧测试数）：
1. 无 scheduler（null）→调用注入 runCycleStep 一次，errorStep/fallback/fn/stepOptions 完全同参同引用，返回其 resolved 值。
2. 无 scheduler →runCycleStep reject 原样传播；不吞、不调用不存在的 scheduler。
3. 有 scheduler 且 due →runDue 的 moduleName、intervalMs 正确，第二参数键仅 intervalMs/task；调用 `task()` 时以原参数调 runCycleStep 并返回 value；`await` 确实等待 promise。
4. ran=true 且 value 为 undefined/null/0 → 原样返回该 falsy value，不误退 fallback。
5. ran=false → 返回同一个 fallback 引用，不调用 task/runCycleStep。
6. runDue reject → 原错误传播，不返回 fallback。
7. runDue 调用 task 后 runCycleStep reject →由 runDue/调用链收到原错，包装器不吞不重试。
8. 默认 stepOptions 每次调用为独立空对象；显式对象则原引用传入。

现有固定集合（与新测共8文件，实施前必须实跑记录真实逐项pass/fail/exit）：`dryrun-source-bundle`、`dryrun-callsite-arity`、`system-package-plan`、`account-scheduler.test.mjs`、`inspect-garden-cycle.heartbeat-and-water.test.mjs`、`inspect-garden-cycle.team-runtime-session.test.mjs`、`status-artifact-fingerprint.test.mjs`、新 `cycle-step-scheduler-line.test.mjs`。

验收：搬前 golden/SHA；唯一锚点替换，临时文件 `node --check`→断言字节/行数→`fs.renameSync`；实际===期望、导出清单85一致；新函数体只外壳差异；`merge-pkg` 登记必要项；`node --check`、`_missing2`、`npm run typecheck` 致命0、`npm run check`、`git diff --check`；固定集数量/pass名单/fail名单与搬前完全一致，既有失败照实记录，不新增不隐去。

## 回滚条件

锚点不唯一/原块字节不符；实际与期望超过允许差异；新模块有缺失引用或未登记；出现任何新增失败、pass集合改变、类型/语法/diff失败；任何调用点或trace/日志/摘要改变；遇到即恢复 golden、移除新模块/测试并报，不降低断言。

## 之后：纯搬迁收尾判断（必须如实告诉 lead）

搬完 `runScheduledCycleStep` 后，按用户“功能域”判据不建议再为行数硬切：
- `isCycleSyncValue`（596–605）确实零闭包捕获、是纯函数，但仅10行且是 steps 采纳的局部类型判定，非独立功能域；单独成模块收益<新增import/文件成本，保持主文件。
- `refreshCycleState`（729–733）仅5行、1个捕获（`runCycleStep`）的别名；无独立逻辑，不单独成立模块。
- `mergePostWaterGrowth`（当前1101–1104）捕获/改写2个外层活变量 `postWaterGrowth,syncValue`，不能原字节纯搬；若改成返回 next state 是 API/行为边界改造，不在纯搬迁。
- `adoptCycleStepSync`（606–614）捕获/改写 `syncValue,loopMeasurements,cycle,isCycleSyncValue`，也写主状态；需要显式访问器/状态宿主，属 Phase2。
- `runCycleStep`（684–712）与 `processCustomerOrderDueEvent`（616–683）是错误/健康/同步/调度副作用密集的步骤控制；`recordCycleError` 已安全分离，其余仍须先做获批的显式 cycleRunState/get-set 访问改造和 characterization tests。
- 其他 `runGardenCycle` 主体（水/种植/订单/奖励各阶段编排）不是单一 reusable 纯域；继续拆只能按业务阶段重写接口，必须另立设计/行为验证，不能靠机械搬迁假装等价。

因此：**本候选是最后一个“低风险、可机械证明”的纯包装器搬迁**；若 lead 决定不再投入，则此轮之后纯搬迁阶段可正式收尾，下一步应批准 Phase2 状态访问设计，而不是再派零散 helper 外搬。
