# 下一最小切口：recordCycleError 错误记账器工厂外搬（只读提案）

Status: Draft（只读评估；未改业务/测试/设置，未实施、未实机）

## 当前基线（2026-12-28 实际读取）

- HEAD `d35e032dc0911f124065b542e1cbf2ebb533126e`（含 `a76cb42` 的 post-water tracker、`d35e032` 后续）。
- `work/inspect-garden-dryrun.mjs`：**2576 内容行 / 108634 字节 / SHA-256 `13ddb49c8a570bd22482e02fa3a10e0139942c2efd5a9f376bffe5ca8436d0a7` / 85 导出**。
- `runGardenCycle` 498–2037；`mainInternal` 2067–2464。已外搬：water-state-trace、post-water-growth-line、water-seeded-loop-line；后二者是上两批已提交。
- 本轮只读，未跑测试，不复用旧基线数字。下面测试名单实施前必须实际跑并保存逐项名单。

## 结论：仍有唯一低风险最小切口，不是 Phase2 全搬迁

只搬 **`recordCycleError`**：当前主文件 **593–651 行，含首尾 59 行 / 2416 字节**，到新模块 `work/cycle-error-ledger-line.mjs`，export `createCycleErrorRecorder({ cycle, cycleErrors, moduleHealth })`。

它位于上轮所说的步骤记账簇中，但与 `syncValue` / `runCycleStep` 的控制流解耦：不 await、不发请求、不改步骤返回/fallback、不读取 `ws/options`，所有写入都显式指向传入的同一个 `cycleErrors` 数组和 `moduleHealth` 对象。这是 Phase2 中能先独立、机械证明的一小块：先定下“错误条目分类 + 写账本 + 健康失败 + 日志”的责任边界；**不尝试本轮搬 adoptCycleStepSync / processCustomerOrderDueEvent / runCycleStep**。

### 精确锚点与字节

- 起点唯一（全文出现 1）：`  const recordCycleError = (step, err) => {`；当前 593 行。
- 起点 index 22305，终点 index 24721（到下一函数 `  const isCycleSyncValue = (value) => Boolean(` 之前）；块 59 行 / 2416 字节（含尾换行）。
- 被搬函数体：594–650 行 **57 行 / 2367 字节**，必须以原字节出现在新工厂返回的函数中；不靠数括号，用起止锚点 + 字节/行数 + golden 断言。
- 后邻 `isCycleSyncValue`（652–661，10 行 / 290 字节）仅纯判断，但作为步骤结果采纳/记账的局部 predicate，不具独立功能域，且单独搬只减少 10 行；**不夹带**。
- 调用/传递关系（共 9 处使用）不得改：直呼 752 `recordCycleError("customerOrderSchedulerEventError", err)`、765 `recordCycleError(errorStep, err)`、868 `recordCycleError("harvestMatureError", harvested.blockedError)`、1251 `recordCycleError("plantingAuthoritativeLandRefreshBeforeBlockError", err)`；作为回调/选项引用 721、818、905、915、931。
- 独立的 `cycleErrors.push` 在 887 行（flowerUpgradeError 直接写）保留主文件原样；摘要 942 `cycleErrorCount: cycleErrors.length` 保留，因为两处写的是同一个数组。

### 捕获状态与外部依赖（可写全）

| 名称 | 来源/性质 | 注入或新模块直接 import |
| --- | --- | --- |
| `cycleErrors` | 主文件 590 行每轮新建的空数组；append-only 依赖，只 `push(entry)` 两次 | 作为对象引用参数；模块不改引用本身，主循环仍拥有数组/其它直接 push |
| `moduleHealth` | 主文件 592 行 `options.moduleHealth || automationState.activeAutomationModuleHealth` 的引用，可空 | 作为同一引用参数，只调用可选 `failure?.(step, err, { cycle })` 两次分支 |
| `cycle` | runGardenCycle 参数（本轮编号） | 作为数值参数；稳定未赋值 |
| `isExperienceActionBlockedError`, `isSessionExpiredError`, `isWsRequestTimeoutError`, `isExperienceGuardError`, `isUserStoppedError` | `automation-errors.mjs` 纯分类函数 | 新模块直接 import 同一导出 |
| `customerOrderActionFailureCategory` | `customer-order-state.mjs` 纯函数 | 新模块直接 import；用于普通错误的两个分类字段 |
| `console`, `JSON`, `String` 内置 | 日志/序列化 | 原样使用，不注入/不包装 |

函数仅两个形参 `(step, err)`；内部只读 `err.experienceGuard`/`err.message`/`err.iface` 等并创建 `entry`。没有其他闭包名、没有模块级状态。三个传入对象在创建后不会被重新赋值：`cycleErrors`/`moduleHealth` 是 const，`cycle` 是参数；数组对象身份保持，因此抽取后仍写同一账本。

### 建议接口（完整）

```js
// work/cycle-error-ledger-line.mjs
import {
  isExperienceActionBlockedError,
  isExperienceGuardError,
  isSessionExpiredError,
  isUserStoppedError,
  isWsRequestTimeoutError,
} from "./automation-errors.mjs";
import { customerOrderActionFailureCategory } from "./customer-order-state.mjs";

export function createCycleErrorRecorder({ cycle, cycleErrors, moduleHealth }) {
  return (step, err) => {
    // 原 594–650 行，57 行 / 2367 字节逐字节原样；包含所有早退/throw/end return
  };
}
```

可选命名可按 lead 规范微调；不得改参数语义或加 `log` 注入（旧代码直接调用 `console.log`，测试可照既有方式临时接管 console；换 logger 属于行为改造，不在本批）。

主文件接线：

```js
import { createCycleErrorRecorder } from "./cycle-error-ledger-line.mjs";
// 原 593–651 的整个 const recordCycleError = (...) => {...}; 替换为一行：
const recordCycleError = createCycleErrorRecorder({ cycle, cycleErrors, moduleHealth });
```

- 主文件 import 清理仅限因此变成未使用的两个名字：`isExperienceActionBlockedError`（仅原函数内用）和 `customerOrderActionFailureCategory`（仅原函数内用）；必须保留 `isSessionExpiredError/isWsRequestTimeoutError/isExperienceGuardError/isUserStoppedError`，它们仍在主文件其它报错路径使用。
- `created` 在同一位置 593 行之后，三个依赖在之前已定义；9 处调用/传递名称、位置、顺序均不改。`recordCycleError` 函数对象是新的 closure，但旧箭头本来也是 closure；调用方只传引用直接调用，无身份/名称比较。
- 新模块无顶层状态、无新日志/请求、无新计时器、无导出实例。

### 必须保留的行为（逐分支）

1. `isExperienceActionBlockedError(err)` 分支：构造 `category:"action-blocked"` 条目并附加原有 `customerOrderFailureCategory`/`submitErrorCategory`（仅 step===customerOrderSubmitError 时为 experience-guard-blocked）、`skipped:true`、reason/message/iface、experience estimate source、noble state unknown、experienceGuard；`cycleErrors.push(entry)` 后调用 `moduleHealth?.failure?.(step, err, {cycle})`，再 `console.log(JSON.stringify({...}))`，返回 **同一 entry 对象**；不抛。
2. 致命四类 `sessionExpired / wsRequestTimeout / experienceGuardError / userStopped`：**直接 throw 原 err 对象**，不写 ledger、不调 moduleHealth.failure、不打印。`runCycleStep` 的 catch 调它仍会继续向外抛，不会返回 fallback。
3. 普通错误：entry 字段 `message: err?.message || String(err)`、step 为 customerOrderSubmitError 时两分类均 `customerOrderActionFailureCategory(err,{type:"finishCustomerOrder"})` 否则 null，`iface: err?.iface || null`、experience estimate source；写 ledger、failure、日志、返回 entry。
4. 可选 moduleHealth 为 null/无 failure 时安全；每次调用都追加，不重置 ledger；日志字段、键顺序、缩进与 `JSON.stringify` 内容不改，日志中仍含 cycle。
5. 没有新增 catch；新模块不 import `inspect-garden-dryrun`，不生成循环依赖；各分类函数原样引用。

### 允许差异（闭集）

新文件头注释 + 上述两条 import + factory 头尾；原函数首行 `const recordCycleError = ...` 变 `return (step, err) =>` 的语法差异；主文件新增一条 import、删掉两个已无引用导入名、59 行块替换为 factory 一行、空行。另经 `runtime/tmp/merge-pkg.mjs` 在 `package-green.mjs` 的 WORK_FILES 自动追加新模块（预计 closure +1；package.json 按helper不追加）；实施如新增测试则只新增约定测试文件。函数对象 `.name`/stack frame路径/对象身份等非业务可观测差异允许，但日志正文、error对象身份、返回entry字段与顺序不允许变。

### 机械等价验收（实施轮）

1. golden 保存主文件、SHA/行数/byte/过导出；断言起止锚点各1，原块字节/行数=2416/59，新模块内体字节/行数=2367/57。生成期望主文件逐字节比对（实际 === golden −块 +factory line −两导入名 +新import）。主文件导出85逐项同；运行 `node --check` 临时/落位文件后 `fs.renameSync`。
2. 新模块必须经 `merge-pkg.mjs` 登记再跑包闭包/typecheck；`_missing2` 应覆盖新模块 suspicious0；`git diff --check`、`npm run check`。
3. 测试（先写新纯测并确认旧主尚未接线时的红；接线前先实跑现有项基线，接线后同集名单/数量一致）：
   - 新增建议 `work/cycle-error-ledger-line.test.mjs`（约7项）：用可识别的真实错误对象/辅助构造覆盖 ①普通错误返回entry/追加/health/log全部字段 ②customerOrderSubmitError两分类来自原 helper ③action-blocked 全字段/skipped/health/log、`experienceGuard`保留、checkpoint step分支 ④sessionExpired ⑤wsTimeout ⑥experienceGuardError ⑦userStopped：各自 `assert.throws(()=>recorder(...), e=>e===sameErr)` 且ledger/health/log均未动；另可测moduleHealth=null、同一recorder连续多次追加、数组原引用。期望 entry 用**旧函数表达式的独立 oracle**逐字段 deepEqual（不只测子串）。
   - 现有最小6文件：`dryrun-source-bundle.test.mjs`、`dryrun-callsite-arity.test.mjs`、`system-package-plan.test.mjs`、`inspect-garden-cycle.runtime-context-and-error-classes.test.mjs`（timeouts rethrow/非session隔离）、`inspect-garden-cycle.cyclic-note-experience.test.mjs`（experience action blocked可见于cycleErrors/moduleHealth）、`inspect-garden-cycle.water-and-wait-errors.test.mjs`（status refresh记录/超时）。
   - 合计建议固定7文件（含新test）。实施前先实跑：记录实际总项/通过/失败/退出码及逐项名字；有既有失败照实存，接线后必须 pass集合与fail集合完全一致，不允许新增失败或以旧轮数代替。若报源码形状断言/包登记失败，只按已批准等价差异调整，不改断言或测试放宽；否则回滚。

### 回滚条件

- 原函数体任何非 closure 壳差异、起止锚点非唯一、块/体字节或行数偏、捕获缺项、新模块出现额外请求/日志/状态；
- 新测试红测未按预期或接线后固定集新增失败/名单不等；typecheck致命、语法、包闭包、`_missing2`、diffcheck任红且不属允许登记修复；
- 任何调用点/摘要/导出/日志顺序变化。发生即恢复 golden 主文件，删除新模块/测试/登记，不放宽断言，不改其它业务。

## 为什么其余块不继续搬（以及 Phase2 的入口）

搬完此 recorder 后，剩下的步骤记账核心仍与 `syncValue`（主文件内 231 个标识符节点、56 次赋值）和异步副作用强耦合：
- `isCycleSyncValue`（652–661）确实纯，但只服务于 adopt，单独搬违背功能域原则；不搬。
- `adoptCycleStepSync`（662–670）直接赋 `syncValue` 并调 `loopMeasurements.observe(candidate,{cycle,source:"cycle-step"})`，必须留在主文件；
- `processCustomerOrderDueEvent`（672–739）读写 `customerOrderDueEventInFlight`，读写 `syncValue`、scheduler、teamOrderRuntime，调用多个业务回调；不能当无状态函数；
- `runCycleStep`（740–768）/`runScheduledCycleStep`（769–784）/`refreshCycleState`（785–789）编排 begin/success/failure、adopt、due事件改写 result、catch/fallback、超时重抛等；`recordCycleError` 只是其中可独立先出的日志分类器，其余必须等 Phase2 的明确 `cycleRunState`/getter-setter 与失败语义契约获批。
- `mergePostWaterGrowth`（1157–1160）现在只有4行且写 `postWaterGrowth`+`syncValue` 两个外层变量，进行 Phase1 后仅为胶水，不值得为行数再拆；reward table/water state/mainInternal 同前高风险。

**启动 Phase2 前最小前置（另轮批准，不在本提案实施）**：
1. 先加 characterization tests 固定 `runCycleStep` 成功/非致命错误/fatal/due event/scheduler未到期及输入result两形状的 sync 采纳/返回结果/health/error log；包括 `manageHealth:false` 和 `recordCycleError` fatal不记的分支（有些现有测试可能未直接钉死）。
2. 明确 per-cycle 状态宿主/访问器（如主循环保留 `syncValue` 的唯一所有者 + 受控 get/set，必要时 `cycleErrors`/due lock 显式 state 对象；不得搬成模块级可变状态）。把 `runCycleStep` 大块外搬是行为敏感改造，不只是机械搬；若要改顺序/错误处理或观测差异，必须另做测试号受控实机验证且事先约请求预算。
3. 在本批仅做 `recordCycleError` 提取后，先复核是否还有独立边界；若没有，停止纯搬迁，不以行数拆单一步骤/编排。
