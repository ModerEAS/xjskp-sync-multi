# 下一小切口：waterSeededUntilBlocked 整块工厂外搬（只读提案）

Status: Draft（仅只读评估与计划，未实施；待 lead 复核后另轮授权）

## 当前基线（2026-12-28，实际读取）

- HEAD：`1796afe50b4646ba06556148a50720828a9f023c`（上一批 `runGrowthAfterWater` 外搬已提交）。
- `work/inspect-garden-dryrun.mjs`：内容 **2630 行**、**111614 字节**、SHA-256 `5b8fc43544ed9cd5727f2b73549004cbceb1c50abb0176b261b435fd036a1df1`、导出 **85** 个。
- `work/post-water-growth-line.mjs` 已在主文件 1142–1151 以 `createPostWaterGrowthRunner` 接入；本批不改它。
- `work/inspect-garden-cycle.test.mjs` 已删除，现为 74 个按域拆分的 `inspect-garden-cycle.*.test.mjs`；本提案不从旧文件取锚点、不拆测试、不改测试。
- 上批教训继续适用：唯一字符串锚点、不靠数括号、临时文件 → `node --check` → 行数/字节断言 → `fs.renameSync`；保留主文件 golden 与 SHA。

## 结论：下一候选

搬 **`waterSeededUntilBlocked`**（当前主文件 **1160–1226 行**，含首尾 **67 行 / 3092 字节**）到新模块 `work/water-seeded-loop-line.mjs`，导出工厂 `createWaterSeededUntilBlockedRunner(deps)`。

这是上一批之后唯一仍完整连续、闭包可枚举且不改业务判断的步骤编排组：它把“从当前同步找下一组可浇的已种土地、逐组走浇水前刷新/请求/刷新/本地扣水/浇水后生长、直到某轮不再推进”的顺序控制从主文件分开。仍保留所有业务函数在各自原模块，不新增/改写业务规则。

**边界**：只搬 1160–1226；不搬 1140–1159 的 `postWaterSpeed` / `postWaterHarvested` / `runGrowthAfterWater` 接入 / `mergePostWaterGrowth`，不搬其后的首次浇水、种新地、fill watering 编排，不改 `waterStateTrace`、水权威、请求函数或摘要。

## 精确锚点

- 起点唯一全文：`  const waterSeededUntilBlocked = async (phase) => {`（当前 1160 行；全文出现 1 次）。
- 当前块结束 1226 行为 `  };`，其后是空行与 `  let firstWatered = { syncValue, wateredCount: 0, speedUp: false, harvestedCount: 0 };`（1228）。建议切割以起点的完整行为左边界，以 1226 行 `  };` 加紧随空行为右边界，并用首/尾上下文加总字节数再次断言唯一。
- 两个调用点保持原名和原位置，只补实参：1239 `await waterSeededUntilBlocked("waterSeededBeforePlant", syncValue)`、1375 `await waterSeededUntilBlocked("waterSeededAfterFillEmpty", syncValue)`。原函数只在这一层读一次 `syncValue`（1161），所以用第二形参在调用一开始传入当前值，与原来调用时读取完全等价；不得在工厂创建时缓存该值。

## 所捕获外部依赖（已逐项核对）

| 名称 | 原来源 | 性质/为何必须注入 |
| --- | --- | --- |
| `ws`, `gsToken` | runGardenCycle 参数 | 仅转给浇水/刷新回调；稳定不再赋值 |
| `cycle` | runGardenCycle 参数 | 只用于 `waterStateTrace` 的 cycle 字段；稳定 |
| `syncValue` | runGardenCycle 闭包活变量 | **仅 1161 读一次**作为初始 `next`；改成第二形参 `initialSyncValue`，两个调用点传值，不捕获 |
| `runCycleStep` | 主文件 734 行局部函数 | 必须传原函数；它写 `syncValue`/moduleHealth/cycleErrors/loopMeasurements 等，不能以直调替代 |
| `refreshCycleState` | 主文件 779 行局部函数 | 必须传原函数（包装 `runCycleStep`） |
| `refreshLand` | 从 garden-land-refresh-line.mjs import | 刷新网络动作与标签保持原引用 |
| `waterSeededLandGroup` | 从 garden-land-plant-line.mjs import | 实际浇水函数，单项请求/错误语义都在其中 |
| `setWaterDropCount` | 从 garden-state.mjs import | 成功扣水后的本地计数更新 |
| `runGrowthAfterWater` | 主文件 1142 行工厂实例 | 必须传同一个已创建实例，保留其绑定 ws/gsToken/options/回调 |
| `waterStateTrace` | 从 water-state-trace.mjs import | 原诊断 12 次的标签/顺序全保留，不新增删日志 |
| `getState`, `getWaterDropStatus` | 从 garden-resource-status.mjs import | 循环选地与计数读取，保持同一函数引用 |
| `getSeededLandGroup`, `PLANT_LAND_GROUP_SIZE` | 从 garden-plant-context.mjs import | 选组读与未启用分支中的固定上限；即使 `if (false && ...)` 分支也保留 |

共 14 个外部名（`syncValue` 改为调用实参，其余 13 个放 `deps`）。`Math`/`Number`/`Set`/`JSON`/`console` 是内置；其余均为函数内局部：`next,totalWateredCount,speedUp,harvestedCount,maxPasses,attemptedGroupKeys,pass,passState,seeded,group,passWaterDrop,seededGroup,watered,growth`。没有其它闭包依赖。

## 建议最小接口与允许差异（闭集）

```js
// work/water-seeded-loop-line.mjs（名称可按 lead 规范微调）
export function createWaterSeededUntilBlockedRunner({
  ws, gsToken, cycle, runCycleStep, refreshCycleState, refreshLand,
  waterSeededLandGroup, setWaterDropCount, runGrowthAfterWater,
  waterStateTrace, getState, getWaterDropStatus, getSeededLandGroup,
  PLANT_LAND_GROUP_SIZE,
}) {
  return async (phase, initialSyncValue) => {
    let next = initialSyncValue;
    // 原 1162–1225 行（64 行 / 3008 字节）逐字节原样在其后
  };
}
```

- 新模块**只**有这个只导出工厂及必要头注释；无顶层 import（全依赖入参）、无模块级可变状态；返回的异步函数内部完全照旧，含 `if (false && ...)` 死分支与所有日志标签、标点、空行。
- 主文件：新增一行 import（如 `import { createWaterSeededUntilBlockedRunner } from "./water-seeded-loop-line.mjs";`）；1160–1226 原块换成同位置 `const waterSeededUntilBlocked = createWaterSeededUntilBlockedRunner({...});`（依赖对象约 17 行）；两个调用点仅追加 `, syncValue` 第二实参。
- 允许差异只包括：新文件头注释/工厂声明与返回箭头（原首行 `const ... = async (phase) =>` 变 `return async (phase, initialSyncValue) =>`）；首条 `let next = syncValue;` 变 `let next = initialSyncValue;`；主文件 import/工厂调用/两调用点追加实参/相应空白；经既有 `runtime/tmp/merge-pkg.mjs` 自动追加 `package-green.mjs` 的 WORK_FILES 一项。除此之外原函数内部 token、顺序、注释、日志、异常传播、返回对象形状都不许变。
- 新模块不新增状态容器/不替换 `runCycleStep` 的记账逻辑/不重排 await/不把 trace 改名/不维护新重试。

## 为何可证等价（实施时必须机械验证）

1. 原 1162–1225 行的自由标识符仅上表 14 个；工厂参数按同名遮蔽，返回值实例在同一位置创建，故被调用时使用同一函数/对象引用。
2. `syncValue` 在原函数内只有 1161 一处自由读取；其它 `.syncValue` 是对象属性。第二实参在调用表达式处先求值，随后同步进入 async 函数第一句，等价于原函数第一句读闭包变量；期间没有 await，不会取到别的轮次值。
3. 单次调用流程逐字同：组选/跳过条件 → `runCycleStep(waterSeededLandGroup)` → 若未浇水 break → 计数器累加 → `refreshCycleState` → `setWaterDropCount` → `runGrowthAfterWater` → 累加 speedUp/harvested → `watered.stopped` break；同轮最多 pass 与 attempted keys 均原样局部。
4. 两个调用点的 phase 字符串保持 `waterSeededBeforePlant` / `waterSeededAfterFillEmpty`；trace 仍由同一主线程同步调用，顺序/次数/cycle/值不变。
5. 实施必须保存搬前主文件 golden、SHA、字节/行数与导出清单；生成期望新主文件并断言仅闭集差异，新模块函数内部逐字节匹配原1162–1225；断言导出仍85、调用点仍2处且各多传当前 syncValue、无新增直接业务调用。
6. 新增模块后用既有 `runtime/tmp/merge-pkg.mjs` 登记（应只 closure +1 到 `work/water-seeded-loop-line.mjs`），否则包闭包测试红不能提交。

## 最小回归测试名单（实施前先实跑、以实际为基线）

固定 14 文件（3 守卫 + 11 行为；顶层 `test()` 静态计数 62，不等于实际跑数）：

- 守卫：`work/dryrun-source-bundle.test.mjs`、`work/dryrun-callsite-arity.test.mjs`、`work/system-package-plan.test.mjs`。
- 水循环/权威/错误：`inspect-garden-cycle.water-baseline.test.mjs`、`water-lazysync.test.mjs`、`water-clamp-and-status.test.mjs`、`water-authority-snapshot.test.mjs`、`water-and-wait-errors.test.mjs`、`waterwheel-water-authority.test.mjs`、`heartbeat-and-water.test.mjs`。
- 播种推进入口/多轮组：`inspect-garden-cycle.planting-groups.test.mjs`、`planting-partial-group.test.mjs`、`planting-water-blocks.test.mjs`。
- 浇后生长衔接：`inspect-garden-cycle.pearl-and-harvest.test.mjs`。

要求：搬前实际跑该14文件保存逐项 pass/fail/退出码；搬后同版本同集必须文件数、总项数、pass 集合、fail 集合完全一致，有既有失败照实记录且不得新增。若改动后单条源断言因新模块位置需按等价规则调整，只能记录后另报，本批不改测试。还应在实体改动前跑 `node --check` 临时文件、改后用 `_missing2` 检查新模块（预计 checked 1/suspicious 0）、`npm run typecheck` 致命0、`npm run check` 与 `git diff --check`。

## 回滚条件

- 任何原函数内部（除允许的首行/壳）逐字节不等、锚点非唯一、行数/字节偏差不允许、导出数≠85、调用点顺序/phase 变化、或缺失依赖引用（`_missing2` 非0）；
- 固定集任一由 pass→fail、新增失败或名单/数量不等，或类型/语法/包闭包红而无法通过允许的 merge-pkg 登记消除；
- 任何请求/日志/trace 数量或顺序需改变才能过测试。发生即恢复 golden 主文件并移除新模块/登记，不用改测试/改业务掩盖。

## 本批不应顺带搬的高风险块

- `mergePostWaterGrowth` 与 `postWaterSpeed`/`postWaterHarvested`：仅 8 行但直接改 3 个外层变量，并在 1379–1385 有独立 fill 直改、1941–1944 摘要读取；需先设计累加器 state/读写接口，不能当独立纯函数轻搬。
- `runCycleStep`/`runScheduledCycleStep`/`refreshCycleState`/`recordCycleError`（587–822）：捕获 `cycleErrors,moduleHealth,loopMeasurements,syncValue,customerOrderDueEventInFlight,customerOrderScheduler` 等共享状态并控制超时/错误/事件，必须另立状态宿主设计，禁止当纯函数搬。
- 奖励步骤表（1730 起）与 `processCustomerOrderDueEvent`：十几个结果容器/闭包和写盘、回调、错误分支，整体不是纯步骤；不动。
- 主文件其它入口 driver、包登记批量整理、测试再拆/删断言不在本批；`inspect-garden-cycle.test.mjs` 本就不存在，不能按旧名造工作。

结论：推荐只做 `waterSeededUntilBlocked` 这一块。它是闭环控制代码，不是业务函数；需 14 个显式引用但无新建状态，可机械证明搬前搬后语义一致。若 lead 认为水路径风险偏好过高，则本文件即“无更低风险独立功能域可搬”的边界：剩余只有状态累加器需接口设计和步骤记账器需共享状态宿主两档，不建议硬搬。
