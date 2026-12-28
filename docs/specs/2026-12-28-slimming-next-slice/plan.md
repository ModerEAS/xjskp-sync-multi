# 下一批可证明等价的瘦身切口（只读评估）

日期：2026-12-28。状态：**只读评估，未实施**；本轮唯一写入本文件。

## 已读与基线

- 已核对当前手册 mtime 未变，沿用本会话完整已读：AGENTS.md、docs/guides/workflow.md、automation.md、safety.md、code-gates.md、splitting.md。
- `work/inspect-garden-dryrun.mjs`：HEAD `05afacc8f8d2cdc047adf3861c840b452ee3b337`，SHA-256 `bd9b1ae438fffc0202b0a9bd97418d8336a662ba7d95abcded081d5de09e01c1`，2650 行（末尾换行），导出块 85 个名字。`runGardenCycle` 当前 491–2111 行。
- `work/inspect-garden-cycle.test.mjs` 当前**不存在**（`git ls-files` 也无）。早已按业务域拆成 74 个 `work/inspect-garden-cycle*.test.mjs`，合计 28716 行；最大 `inspect-garden-cycle.auto-only-flower-rack.test.mjs` 1389 行/54358 字节，其次 pearl-daily-free 1041 行、roadgrow-claim 993 行、benefit-box 843 行、daily-task 840 行。不能给一个已不存在文件编锚点，也不应为了行数把同域测试再拆。
- 本回合只做了代码/测试结构读取，未跑会写临时状态的测试、未实机、未改业务/测试/设置/状态，未 git add/commit。下面所有数量都须在实施回合以实际 `node --test` 输出重测，不能沿用上一回合的通过数。

## 结论：先搬“浇水后的催熟/收获编排”小块，不动其它大段

全文件没有第二个已收敛为纯函数的大功能域：`runGardenCycle` 仍是主状态宿主（同步快照、各步骤结果、奖励顺序、错误/健康记账都在闭包里）。本轮唯一可把闭包依赖写全并用机械 diff 证明等价的最小切口是 `runGrowthAfterWater`（原 1141–1171，31 行，含首尾）。它是独立于业务模块的步骤编排，不读取或直接改任何外层变量；所有外部动作都经已存在函数/回调。收益是把“一次浇水后的生长收尾顺序”从主循环分离，不是追行数，**不要顺手搬 `mergePostWaterGrowth` 或改任何业务模块**。

### 精确锚点（当前 HEAD）

- 待搬块唯一首行：`  const runGrowthAfterWater = async (phase, startSync) => {`（原 1141）。
- 待搬块唯一尾行：`  };`（原 1171）；其前一行返回语句全文可用 `return { syncValue: next, speedUp: speedResult.speedUp, harvestedCount: harvestResult.harvestedCount };` 作唯一锚。
- 块内无空行以外注释/字符串歧义，首行与返回行在全文各出现 1 次。
- `runGrowthAfterWater` 有 3 个调用点，全部保留原文和顺序：1237 `${phase}PostWater`、1675 `waterSeededAfterPlantGroupPostWater`、1693 `postWater`。
- **紧邻但不搬**的 `mergePostWaterGrowth` 原 1172–1179：直接改写外层 `postWaterSpeed`、`postWaterHarvested`、`syncValue`，调用点 1263/1676/1695。外层状态声明原 1139–1140 也留主文件。
- 摘要读 `postWaterSpeed.speedUp` / `postWaterHarvested.harvestedCount` 的 1963–1964 行和既有 `growth-*`/`final-growth-*` waterStateTrace 都保持原位。

### 原块闭包依赖（按函数内实际引用）

| 名称 | 来源 | 搬后如何取得 | 约束 |
| --- | --- | --- | --- |
| `ws`,`gsToken`,`options` | `runGardenCycle` 入参/已派生 options | 调用方传入同一引用 | 不复制/不序列化/不物化 |
| `runCycleStep` | 主文件 733–761 的当轮闭包 | 把同一函数作为依赖传入 | 不可在模块里重写；它包 `moduleHealth.begin/success`、`adoptCycleStepSync`（会写外层 syncValue 并 `loopMeasurements.observe`）、超时等拒收分类、`recordCycleError`、以及成功后的顾客订单到期事件触发 |
| `refreshCycleState` | 主文件 778–782 的薄闭包 | 把同一函数作为依赖传入 | 不可改成裸 `refreshLand`；它仍走 `runCycleStep` 的隔离/记账 |
| `speedUpNearMature` | 从 `garden-land-plant-line.mjs` 引入（279 行） | 显式传入或由新模块同一导出取得 | 参数顺序 `(ws,gsToken,next,options)`，不得变 |
| `harvestMatureLands` | 同文件引入（280 行） | 同上 | 参数顺序不得变 |
| `refreshLand` | 从 `garden-land-refresh-line.mjs` 引入（303 行） | 同上 | refresh 标签必须是原模板串 |

函数内局部量仅 `next`、`speedResult`、`harvestResult` 与形参 `phase`、`startSync`；没有直接捕获或赋值外层 `syncValue`、`postWater*`、`cycleErrors` 等。唯一隐藏副作用是回调 `runCycleStep` 内部照旧写这些主状态；因此必须传回原闭包，不能另写等价外观的直调。已核对工厂创建位置之后这些被捕获绑定不再赋值：`options` 最后赋值在 574、`ws` 最后赋值在 506，`gsToken` 是未再赋值的参数，四个函数是未再赋值的 const；所以在原位置按值取出引用与原来的活绑定读值等价。若未来有人在 1141 后再赋 `options`/`ws`，必须先改为显式取 getter/延后创建，不能沿用本方案。

### 建议最小接口（未实施）

新模块建议 `work/post-water-growth-line.mjs`，只放一个工厂函数，不含模块级可变状态、不新增任何请求/日志：

```js
export function createPostWaterGrowthRunner({
  ws, gsToken, options, runCycleStep, refreshCycleState,
  speedUpNearMature, harvestMatureLands, refreshLand,
}) {
  return async (phase, startSync) => {
    // 原 1142–1170 函数体逐行搬入；内部名称/参数/标签/返回原样
  };
}
```

主文件只新增一行 import，把原 1141–1171 声明替换为调用同一工厂传同一批引用（约 8–10 行）；原三个调用点继续叫 `runGrowthAfterWater`：

```js
const runGrowthAfterWater = createPostWaterGrowthRunner({
  ws, gsToken, options, runCycleStep, refreshCycleState,
  speedUpNearMature, harvestMatureLands, refreshLand,
});
```

理由：返回的异步函数体可与原 1142–1170 **逐行同字节**（均 4 空格缩进），只是外面多一层工厂调用；不得把该 factory 创建的 runner 提升到模块级（它会捕获本轮 ws/options/回调），仍在原声明位置每周期创建一次。若以后想改成单个顶层 async 函数传 deps，也是等价方向，但本批优先保留原函数体字节，减少改动面。

## 搬前/搬后必须相同

1. **请求/动作顺序**：`speedUpNearMature` → 仅 `speedResult.speedUp` 为真才 `refreshLand(...${phase}RefreshAfterSpeedUp)` → `harvestMatureLands` → 仅 `harvestResult.harvestedCount` 为真才 `refreshLand(...${phase}RefreshAfterHarvest)`。不能并行、合并、提前/延后或以返回字段真假之外的条件重排。
2. **标签/错误隔离**：`${phase}SpeedUpFreeError`、`${phase}RefreshAfterSpeedUpError`、`${phase}RefreshAfterSpeedUp`、`${phase}HarvestMatureError`、`${phase}RefreshAfterHarvestError`、`${phase}RefreshAfterHarvest` 原样；错误 fallback 对象原样。新模块内不得加/删 try/catch、不得改 fallback、不得把异常吞掉。由此 `moduleHealth`、`cycleErrors`、`loopMeasurements`、顾客订单到期事件及日志序列全保持。
3. **返回值**：始终原样返回 `{ syncValue: next, speedUp: speedResult.speedUp, harvestedCount: harvestResult.harvestedCount }`，包含原始 falsy/undefined 值，不默认化。`next` 只取各 result 的 `.syncValue`（不自行推演权威水位）。
4. **状态与合并**：`postWaterSpeed`、`postWaterHarvested`、`syncValue` 三者在主文件的归属、累加 `||`/`+`、覆盖次序、`mergePostWaterGrowth` 全不动；waterStateTrace 调用位置/字段/次数不变，摘要字段名不变。
5. **导出**：主文件顶层导出块 85 项及顺序逐字不变；新模块仅导出 factory（内部回调由参数给，不需要新模块顶层 import）。
6. **允许差异（闭集）**：新文件头注释、主文件 import 一行、原块声明壳变 factory 调用及其空白；新模块内部仅允许增加 `export` 与 wrapper 头尾，1142–1170 不得改 token。另允许按既有 `runtime/tmp/merge-pkg.mjs` 流程登记 `package-green.mjs` 的 WORK_FILES（仅此自动追加一条）。函数对象身份/堆栈源码路径等非业务观测可能因换函数声明位置不同，但不允许错误消息/日志正文改变。除此之外任何业务/测试/文档/默认值差异都不允许。

## 等价验收（实施回合执行）

1. **先保存 golden/基线**：`git show HEAD:work/inspect-garden-dryrun.mjs` 写 `runtime/tmp/` 自有文件并记 SHA/行数/导出清单。先跑固定集保存每项测试名与 pass/fail/退出码；禁止把旧轮数当成本轮基线。
2. **生成而非手抄**：从 golden 按唯一首尾锚切块，模块内函数体与原 1142–1170 做 token/字节比较；主文件与 golden 只应有 import 增行和原块→factory调用的允许差异。最好用内存生成期望全文后逐字节比较，失败即停。
3. **静态边界**：`runGrowthAfterWater` 调用点仍为 3 且文本顺序相同；主导出 85 项相同；`mergePostWaterGrowth` 及三个外层变量声明未移动；未加定时器/全局/日志。`node --check` 改后两文件、`npm run typecheck`（致命 0）、`npm run check`、`git diff --check`。包闭包若新增模块未入清单，按 `_missing2` 和 `system-package-plan` 红灯处理，只用 `runtime/tmp/merge-pkg.mjs` 登记再复跑，不手改其它清单。
4. **定向测试（先单列跑）**：`inspect-garden-cycle.pearl-and-harvest.test.mjs`（同轮浇水后成熟收获、无浇水时重查免费加速、`postWaterSpeedUpFree/postWaterHarvestedCount` 摘要）；`inspect-garden-cycle.heartbeat-mature-harvest.test.mjs`（近成熟/成熟分批经验边界）；`inspect-garden-cycle.runtime-context-and-error-classes.test.mjs`（超时不继续用旧连接、非会话错误隔离）；`inspect-garden-cycle.water-and-wait-errors.test.mjs`；`inspect-garden-cycle.customer-order-due.test.mjs` 与 `heartbeat-customer-orders.test.mjs`（验证 `runCycleStep` 内回调仍触发顾客订单到期路径）。
5. **固定回归集（建议 29 文件，实施前确认仍存在并记实际数）**：
   - 3 个结构守卫：`work/dryrun-source-bundle.test.mjs`、`work/dryrun-callsite-arity.test.mjs`、`work/system-package-plan.test.mjs`；
   - 现有 21 个 `work/*water*.test.mjs`（上一批固定集实际清单保存在 `runtime/tmp/task228r83-fixed-tests.json`，含 water authority/基线/水车/水滴状态等）；
   - 新增聚焦的 5 个：`inspect-garden-cycle.pearl-and-harvest.test.mjs`、`heartbeat-mature-harvest.test.mjs`、`runtime-context-and-error-classes.test.mjs`、`customer-order-due.test.mjs`、`heartbeat-customer-orders.test.mjs`（`water-and-wait-errors` 已在水集合，不重复计）。
   - 搬前/搬后必须文件数、总测试数、pass 名单、fail 名单完全一致；若存在既有失败，分别记录且不得新增。若新增失败或 diff 超出闭集，立即回滚新模块/主文件（及登记）并报，不靠改测试放宽。
6. **静态/运行证据落盘**：建议存 `runtime/tmp/task253-r??-*` 自有 before/after JSON、golden 与 diff；不得写 runtime 业务状态/设置。

## 为什么其它切口本批不选（风险）

- 奖励表 1750–1935（186 行）和摘要 1948 之后是大量内联回调，捕获几十个当轮容器/分支标志并混有请求与状态回写；需要先造完整 state facade，无法一轮证明等价。
- `waterSeededUntilBlocked` 1180–1246 与紧邻 `mergePostWaterGrowth` 直接读写 sync、watered累计、trace；而且刚修过水位续写缺陷，属于高价值高压区，不适合和纯搬迁同批。
- `runCycleStep`/`runScheduledCycleStep`/`refreshCycleState`/`recordCycleError`（586–782）是跨步骤共用记账器，捕获 `moduleHealth`、`cycleErrors`、`loopMeasurements`、到期事件标志；抽成新模块必须设计共享 state 宿主或回调，高耦合，不能作为下一小批。
- 331–568 各奖励和各功能 setup 相间，有多个返回值/副作用；自动循环 793–1068 涉及不同 scheduler 的容器更新与允许旧sync保护边界；均不是独立函数块。
- 测试侧：当前单文件已拆为 74 文件；它们按业务域拆好，单文件大不是允许重构的唯一理由；本批无需也不能为行数改测试。若以后要精简，只能按“同一文件混多个功能域”立新项并逐域核验，无本轮可直接给出的单一测试锚点。

## 本轮结论

推荐仅批 `runGrowthAfterWater`（1141–1171）为纯依赖注入工厂搬迁。它是可写全闭包依赖、可用机械 golden 和现成行为测试证明的下一小块，但只减少约 20 行净主代码，不会显著改变大文件行数；若用户要求的是大幅瘦身，需要另立 state facade 设计批次，不能把大段高耦合代码冒充等价搬迁。本轮不改任何实现，等待 lead 核准后另轮先红/基线再施工。
