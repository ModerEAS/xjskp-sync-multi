# runGardenCycle Phase2 最小首步设计：显式同步访问器 + 步骤执行器外搬

Status: Draft（只读设计，未实施；待 lead 复核/授权后才可动代码）

## 当前基线（2026-12-29 实际读取）

- HEAD `268a773`；当前主文件 `work/inspect-garden-dryrun.mjs`：**2509 内容行 / 106036 字节 / SHA-256 `fef543085ac8bef79320ad38f600dcf03f49d4d674df847856b78bd869236379` / 85 导出**。
- `runGardenCycle` 当前 497–1970；已提交外搬：`water-state-trace.mjs`、`post-water-growth-line.mjs`（含 tracker）、`water-seeded-loop-line.mjs`、`cycle-error-ledger-line.mjs`、`cycle-step-scheduler-line.mjs`。
- 只读设计，未改业务/测试/默认/设置/日志/runtime 状态；未实机、未请求、未 git add/commit。

## 结论与取舍

建议批准 **Phase2A：只外搬 `runCycleStep` 及其两个仅内部使用的辅助逻辑，给同步变量建立显式 get/set 访问器**。这是能开始减少主循环步骤引擎编辑干扰的最小可执行边界，**不是**把整个 `runGardenCycle` 状态搬进新框架。

- 预算内的功能域：一次受管步骤执行的生命周期：begin health → await fn → 采纳结果 → success → 可选触发顾客订单到期事件 → 按 due 是否改写同步来归整返回值 → 普通错误记账并返回 fallback。
- 新模块 `work/cycle-step-runtime-line.mjs`，只导出 `createCycleStepRuntime(deps)`，返回 `{ runCycleStep }`。模块无顶层状态、无网络、无 logger、无 getter magic。
- `syncValue` **所有权仍归主循环**。只新增一个每轮创建的两方法对象供执行器读写同一个外层绑定；不是双份状态、不是 proxy、不改其它56处赋值。其余对象/回调亦由主循环拥有。
- `processCustomerOrderDueEvent` 和 `customerOrderDueEventInFlight` 本轮**仍留主循环**，作为原回调传入；`recordCycleError` 留在已提交的 `cycle-error-ledger-line.mjs`；`refreshCycleState` 5行别名、`runScheduledCycleStep` 已外搬、摘要/请求/业务域都不动。

## 为什么需要访问器而不是直接搬

`runCycleStep` 本身约29行，但通过 `adoptCycleStepSync` 间接写 `syncValue`，之后还要读 `syncValue` 判断 due 是否更新，并把值写回结果/loopMeasurements。直接复制到新模块会把该变量变成未定义或逼出一个重复的同步状态。最小边界是让新模块只依赖两个明确回调：

```js
// 仍在 runGardenCycle 内、同一原始 let syncValue 之上，非状态副本
const cycleSyncAccess = {
  getSyncValue: () => syncValue,
  setSyncValue: (nextSyncValue) => { syncValue = nextSyncValue; },
};
```

原 `syncValue` 的参数/赋值绑定保持唯一；主循环其它位置照旧直接读写它；执行器只能经访问器。`get` 每次取最新值，`set` 仅真正赋新引用、不做拷贝/合并/日志。

## 当前代码精确锚点（实施轮应按 golden 再确认字节）

| 名称 | 当前行 | 处理 |
| --- | ---: | --- |
| `isCycleSyncValue` | 597–606 | 纯函数，仅被 adopt/run 使用；原样移入新模块内部，不再从主文件导出/使用 |
| `adoptCycleStepSync` | 607–615 | 仅被 run 使用；原逻辑移入新模块内部，把 `syncValue = candidate` 改为 `setSyncValue(candidate)`，其余（isCycle判断、loopMeasurements.observe、返回candidate）原样 |
| `processCustomerOrderDueEvent` + `let customerOrderDueEventInFlight` | 616–684 | **本轮不搬**，保留为主闭包并原样传给执行器 |
| `runCycleStep` | 685–713 | 整块移入新模块成为返回的 `runCycleStep`；主体按原语句顺序，只把读 `syncValue` 改为 `getSyncValue()`、依赖从 deps 取 |
| `runScheduledCycleStep` 工厂 | 714–717 | 已外搬，原样传入新执行器返回的 `runCycleStep`（不改构造顺序/调用） |
| `refreshCycleState` | 718–722 | 原样保留主文件别名，仍调 `runCycleStep`，不另搬 |
| `recordCycleError` 工厂 | 592–596 | 已外搬模块，原样作为 deps 传入，不重复实现 |
| `loopMeasurements` | 508 | 原对象，作为 deps 传入（`observe` 调用参数完全原样） |
| `moduleHealth` | 591 | 原对象，deps 传入；可选 begin/success 的调用存在性/顺序不变 |
| `teamOrderRuntime` | 723 起 | 仍在主文件，由 `processCustomerOrderDueEvent` 原闭包使用；不会传入运行时 |

### 最小 deps（对象精确 7 项，可按风格命名但不得删增状态）

```js
const { runCycleStep } = createCycleStepRuntime({
  cycle,                         // 只用于 health/observe 的原始 cycle 值
  moduleHealth,                  // 原对象（可空）
  loopMeasurements,              // 原对象，仍归主循环/跨轮 runtime
  recordCycleError,              // 原已抽出的错误记账回调
  processCustomerOrderDueEvent,  // 原主文件函数（保留其 inFlight 闭包）
  getSyncValue: cycleSyncAccess.getSyncValue,
  setSyncValue: cycleSyncAccess.setSyncValue,
});
```

共 5 个对象/函数引用 + 2 个访问方法。`ws,gsToken,options,flowerNames,customerOrderScheduler,teamOrderRuntime,automationState,scheduler` 等不直接进执行器（仍被原 due callback 捕获）。没有 `isCycleSyncValue`/`adoptCycleStepSync` 从主文件外部使用的调用点（已 grep：两函数名只在各自定义和 runCycleStep 内出现）。

## 新模块最小行为规范（必须逐分支保留）

新工厂内部保持原局部 helper 的闭包关系：`isCycleSyncValue` 纯判断；`adoptCycleStepSync(result)` 取 `result?.syncValue || (isCycleSyncValue(result) ? result : null)`，`candidate` truthy 时 `setSyncValue(candidate)` 后直接 `loopMeasurements.observe(candidate,{cycle,source:"cycle-step"})`；返回 candidate。`runCycleStep(errorStep,fallback,fn,stepOptions={})` 原样：

1. `manageHealth = stepOptions.manageHealth !== false`；仅在 true 时 `moduleHealth?.begin?.(errorStep,{cycle})`，且仍在 try 之外（begin 抛错直接外抛、不 record）。
2. try 内 `let result = await fn()` → `adoptCycleStepSync(result)` → true 时 `moduleHealth?.success?.(errorStep,{cycle})`。顺序、临时变量声明位置、`let` 同上。
3. 仅 `errorStep !== "customerOrderSubmitError"` 时：先 `syncBeforeCustomerOrderEvent = getSyncValue()`；`try { await processCustomerOrderDueEvent(errorStep) } catch(err) { recordCycleError("customerOrderSchedulerEventError",err) }`；**内层 catch 不直接 return/不双重 record**，之后继续。
4. 若 `getSyncValue() !== syncBefore...`：对对象且 `Object.hasOwn(result,"syncValue")` 返回新对象 `{...result,syncValue:getSyncValue()}`；否则若 `isCycleSyncValue(result)` 返回当前 sync；否则返回原 result；然后 `loopMeasurements.observe(getSyncValue(),{cycle,source:"cycle-step",step:"customerOrderDueEvent"})`。即使 due 抛普通错，仍执行同步变化检查。
5. 返回该 result；外层 catch 任何逃出的错 `recordCycleError(errorStep,err)`，普通时返回原 fallback；`recordCycleError` 再抛（fatal）时不再包装、让原错外抛。没有额外 `finally`/log。

原代码里的 `moduleHealth?.` optional、`Object.hasOwn`、全部字符串标签与参数对象必须原样。下列语义风险高，不能为了“更清晰”改：await 次数、读取 getter 次数（只作纯取值）、health 调用次序、catch 范围、两阶段错误归类。

## 主文件接线形状与允许差异闭集

1. 新增 `import { createCycleStepRuntime } from "./cycle-step-runtime-line.mjs";`。
2. 在 `recordCycleError` 之后（或现 `runCycleStep` 声明处；要在 processDue 定义之后、runScheduled工厂之前）定义 `cycleSyncAccess`，并以工厂返回解构 `runCycleStep`；删除原 597–615和685–713（或等价精确锚块），不重排 due handler。
3. `refreshCycleState`、全部 cycle-step 调用点、`processCustomerOrderDueEvent`、`customerOrderDueEventInFlight`、`teamOrderRuntime`及所有其它函数保持原行顺序/文本；仅其行号因删除上移，调用处未改。

允许差异闭集：新文件头注释/工厂声明/内部helpers；主文件新增 import、三小段位置搬移、`syncValue` 在该执行域改写为访问器调用；新模块 import 数量应为0。其它文件除按既有 `merge-pkg` 登记新模块（及可选进度记录）外不得改；不改现有测试/断言、不新增依赖、不改85导出。函数对象 identity/stack trace 位置非业务观测差异。

## 实施前必须先做的 characterization / 对拍

Phase2A 不是纯字节搬迁，需额外行为对拍，实施轮必须按此顺序：

1. 先保存当前 golden/SHA 与所有相关测试真实基线（见下）；写新 `work/cycle-step-runtime-line.test.mjs`，按旧代码圈定下表语义。可先红：模块尚未创建。
2. 新模块内只用注入的 fake：`syncHolder` 原始变量+get/set spy；`moduleHealth` spy；`loopMeasurements.observe` spy；`recordCycleError` spy；`processDue` stub（可改 sync/抛错）；`fn` stub。测试不能只测 happy path。
3. 至少以下表征用例（约15项；可选加变体）：
   - 正常：顺序 `begin → fn → setSync/observe(adopt) → success → due`；返回值同引用；manageHealth true。
   - `syncValue` 来源：result.syncValue；result 自身含四种周期同步键之一（`$usrTot`,`usrLandTot`,`orderCustomerTot`,`orderFlowerTot`）；空对象/数组/非对象/无标志对象不采纳。
   - `stepOptions.manageHealth === false` 跳过 begin/success，但 adopt/due/错误记账仍执行；缺省/其它对象值视为 true。
   - 非 `customerOrderSubmitError` 才调用 due；`customerOrderSubmitError` 不调用。
   - due 改变 sync 且原 result 是带自有 syncValue 的普通对象：返回新对象不原地改原 result，并第二次 observe(step=customerOrderDueEvent)。
   - due 改变 sync 且 result 本身是 sync-shaped：直接返回最新 sync；其它普通 result（无 syncValue/非 sync-shaped）保持原 result 不替换但仍第二次 observe。
   - due 改变 sync 为假值/undefined 等：仍以 `!==` 判断，不改成 truthiness；`getSyncValue()` 每次取最新值（含 due 自己写回 holder）。
   - due 抛普通错误：`recordCycleError("customerOrderSchedulerEventError",err)` 一次、不返回 fallback，仍继续结果/同步处理；due 正常但 sync 没变不第二次 observe。
   - fn/reject普通错误：`recordCycleError(errorStep,err)` 一次并返回原 fallback 引用；无 success/due/第二次 observe。
   - fn 成功但 `moduleHealth.success` 抛错：被外层 catch 记录为 errorStep 并返回 fallback，不运行 due；begin 抛错在 try 外→直接外抛、不 record（原样）。
   - `recordCycleError` 自己抛 fatal/sentinel：原样 rejects/throws，不返回 fallback、不吞/不二次包装；adopt 的 `loopMeasurements.observe` 抛错则属 try 内普通错，record errorStep 后 fallback。
   - `adoptCycleStepSync` 采纳后立刻 observe 的参数精确 `{cycle,source:"cycle-step"}`；due 后精确 `{cycle,source:"cycle-step",step:"customerOrderDueEvent"}`。
   - `stepOptions` 仅读 manageHealth；默认每次调用不共享可变对象（行为若保留原默认字面量即天然满足，勿加全局默认对象）。
4. **差分对拍**（runtime/tmp 一次性，不进提交）：从保存的旧主文件截取原三个块组成旧 oracle 闭包；同一测试向量驱动旧 oracle 与新 runtime，记录返回值是否同引用/对象结构、异常类型消息、getter/setter/observe/health/record 调用顺序和精确入参。唯一允许差异是新模块函数/栈名字；业务可见事件序列必须0差异。任何差异先修实现或撤销方案，不改 oracle/测试期望去迁就。
5. 主接线后先跑新单测，再跑固定回归集；最终旧 golden 原文除允许接线外逐字节对照，新模块导出只1个工厂/内部helpers私有；85导出/调用点等全部确认。

## 固定回归建议（实施前先实际跑基线，不沿用旧数字）

- 新增 `work/cycle-step-runtime-line.test.mjs`。
- 3个守卫：`dryrun-source-bundle.test.mjs`、`dryrun-callsite-arity.test.mjs`、`system-package-plan.test.mjs`。
- 现有步骤/时序/健康/错误高相关：`inspect-garden-cycle.loop-measurements.test.mjs`、`inspect-garden-cycle.customer-order-due.test.mjs`、`inspect-garden-cycle.heartbeat-customer-orders.test.mjs`、`inspect-garden-cycle.cyclic-note-experience.test.mjs`、`inspect-garden-cycle.runtime-context-and-error-classes.test.mjs`、`inspect-garden-cycle.water-and-wait-errors.test.mjs`、`inspect-garden-cycle.experience-guard-actions.test.mjs`、`inspect-garden-cycle.experience-guard-atomicity.test.mjs`。
- 以上为最小建议12文件（新测+3守卫+8行为）；实施轮若保守可加 `inspect-garden-cycle.cyclic-note-failure`、`heartbeat-and-wait-errors` 相关文件，但不得删减此集合。
- 搬前/搬后文件数、tests总数、pass名单、fail名单、退出码必须完全一致；既有失败照实匹配，不能有 pass→fail 或新增失败。全绿不是本设计前提，但任何新增红立即回滚。
- 门禁：`node --check` 新旧模块、`_missing2`（新模块依赖要全）、`npm run typecheck` 致命0、`npm run check`、`git diff --check`、merge-pkg 新模块登记。

## 分阶段部署与停止条件

- **Phase2A（本设计唯一请求批准项）**：只做上述 runCycleStep 生命周期+helpers+访问器外搬，单分支一个小提交；不动 due handler、inFlight、refresh调度、业务。完成后观察正常自动周期即可，不设实机请求预算、不制造动作。
- **Phase2B（后续另批，不在本批准内）**：若A稳定，再把 `processCustomerOrderDueEvent` 外搬为显式控制器，拥有自己的 inFlight 标志；需要另行定义 scheduler/time/deps 接口、补该事件重复触发/禁用/重试时钟表征测试，并对真实调度时序做受控实机观察。本轮不设计API细节、不实施。
- **Phase2C（不建议近期）**：将 `syncValue` 本身变成显式 cycle state对象/统一get-set替换56赋值点。会横切各业务步骤，需另一个全量字符对照+大范围回归计划；本轮不批准、不悄悄开始。
- 若lead不批准Phase2A：维持当前已完成的纯搬迁边界，不再拆散 `isCycleSyncValue` 等小 helper；主文件2509行/85导出即当前维护边界。

## 行为风险与哪些必须实机

- **不得夹带的语义改动**：调换begin/success顺序；把begin放入try；改变 recordCycleError 对 fatal 的 rethrow；吞 due 错误/把它记成 errorStep；把 `!==` 当 truthy；把 observe 的 source/step 标签简化；给 due 增加 await/重试；改变 final return 形状。任何一项都不是 Phase2A。
- Phase2A 若严格按旧语句顺序+同回调+同参数，仅把自由变量改显式访问器，则预期离线差分/固定回归可证明行为等价，不需新实机请求。若差分出现无法解释的差异或负责人要调整任何时序/错误归类，必须先转为行为改造立项；规定只对测试号做一次受控正常周期观察（预算0新增请求、只被动记摘要/模块健康/同步游标）并核对调度/日志，确认后才可提交。未满足即回滚。
- 最大残余风险是隐式时序：getter/setter必须仅做读写，无副作用；工厂创建须在 due callback 初始化后、首次调用前（当前约685位置）；不能在工厂创建时缓存syncValue或提前创建teamOrderRuntime。回滚：恢复golden主文件，移除新模块/新测试/登记，不放宽断言。
