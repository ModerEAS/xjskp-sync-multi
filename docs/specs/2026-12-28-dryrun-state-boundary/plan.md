# runGardenCycle 共享状态边界：第75轮只读设计与最小落地提案

Status: Draft（只读设计；未改业务/测试/设置，未实施，未实机。待 lead 复核后另轮授权）

## 当前基线（2026-12-28 实际读取）

- HEAD `ab9c298`；`work/inspect-garden-dryrun.mjs` 2580 内容行 / 108980 字节 / SHA-256 `76885c53720c033b377e8438d326d0478e8f602eaa2e1eaa7cd72e7b07d12e77` / 85 导出。
- 已提交上一批：`work/post-water-growth-line.mjs` 44行（`createPostWaterGrowthRunner`）；`work/water-seeded-loop-line.mjs` 76行（`createWaterSeededUntilBlockedRunner`）；`work/water-state-trace.mjs` 78行。
- `runGardenCycle` 当前 **493–2041**；`inspect-garden-cycle.test.mjs` 早已拆为 74 个业务域测试文件，不再以旧文件为锚点。
- 用户判据：不追行数，按功能域/状态职责减少编辑干扰。上一批已说明纯函数式独立块基本搬尽；本轮只设计状态边界，不把单一主循环按行数切碎。

## 只读依赖图（当前代码）

```mermaid
flowchart TD
  SV["syncValue 可变游标<br/>56处赋值 / 约175引用"]:::hub
  OPT["options / ws / gsToken / cycle<br/>稳定参数"]:::read
  CE["cycleErrors[]<br/>585；写608/635/882"]:::state
  MH["moduleHealth<br/>587；begin/success/failure/snapshot"]:::ext
  LM["loopMeasurements<br/>504；observe/finishRound；automationState"]:::ext
  LOCK["customerOrderDueEventInFlight<br/>666；写690/732"]:::state
  CS["customerOrderScheduler<br/>571；observeSync/snapshot/dueInMs"]:::state
  SAS["accountScheduler<br/>570；runDue"]:::ext
  TR["teamOrderRuntime<br/>785"]:::state
  RC["recordCycleError 588–646"]
  AD["adoptCycleStepSync 657–664"]
  DUE["processCustomerOrderDueEvent 667–734"]
  STEP["runCycleStep 735–763"]
  SCH["runScheduledCycleStep 764–779 / refreshCycleState 780–784"]
  PG["postWaterGrowth: speedUp / harvestedCount<br/>1141–1159,1330–1334；读1891–1894"]:::candidate
  WR["waterwheel/freeWater 824–831<br/>waterRefillBlocked* 1085–1131<br/>cycleWaterDecision 1131/1871"]:::state
  RES["各业务结果/奖励容器<br/>824–1120,184N 起；只读进摘要"]:::state
  RC --> CE
  RC --> MH
  AD --> SV
  AD --> LM
  STEP --> AD
  STEP --> MH
  STEP --> DUE
  STEP --> RC
  STEP --> SV
  DUE --> LOCK
  DUE --> CS
  DUE --> TR
  DUE --> SV
  DUE --> RC
  SCH --> SAS
  SCH --> STEP
  PG --> SV
  PG --> RES
  STEP --> SV
  classDef hub fill:#fdd
  classDef state fill:#eef
  classDef ext fill:#efe
  classDef candidate fill:#ffd
  classDef read fill:#fff
```

### 状态职责分组（用于选边界）

| 组 | 当前归属/生命周期 | 写者与依赖 | 边界判断 |
| --- | --- | --- | --- |
| 同步游标 `syncValue` | `runGardenCycle` 形参，单轮内反复替换；共享给几乎所有步骤 | **56 处赋值**、约175处引用；`adoptCycleStepSync` 间接写；闭包捕获的是活绑定 | 全局主状态，不可用快照/参数复制替代；保留主循环所有 |
| 步骤错误与健康记账：`cycleErrors` / `moduleHealth` / `loopMeasurements` | `cycleErrors` 每轮新建局部数组；`moduleHealth` 是 options 或 `automationState` 的对象引用；`loopMeasurements` 经 `automationState` 跨轮存在；`customerOrderDueEventInFlight` 是真局部锁 | `recordCycleError` 写数组/健康；`adoptCycleStepSync` 写 Sync/observe；`runCycleStep` 做 begin→fn→adopt→success→due→catch/fallback；`processCustomerOrderDueEvent` 用锁与 scheduler | 高价值但不是最小可落地：见下文 Phase 2 前置条件，不建议本批直接搬 |
| 浇水后生长累计器 `postWaterSpeed` / `postWaterHarvested` | **仅 runGardenCycle 单轮局部**；1141–1142 建立；无跨轮/模块级所有权 | runner合并1154–1157（调用1193/1606/1625）；fill直改1330–1334；摘要1891–1894 只读 speedUp/harvestedCount；其 `.syncValue` 字段只写不读 | **推荐下一最小边界**：状态域小，规则集中，可纯 reducer 化，不牵涉网络/失败分支 |
| 水来源/可用性闸水状态：`waterwheel`、`freeWater`、`waterRefillBlockedReason*`、`waterRefillBlockClearedForPlanting`、`cycleWaterDecision` | 单轮局部；824–1131大量生成/回填 | 多段决策、water authority 刷新、日志/摘要；部分状态跨多阶段依赖网络结果与分支 | 非下一小步：改边界易影响水足额判定/恢复，先不做 |
| 订单、奖励、采集等结果容器（`specialOrders`…`mailClaim` 等） | 每领域对象，回调真正执行才更新 | 分散多条 reward 线、巨大闭包捕获；主要被 `printSummary` 汇总 | 不是共享状态抽象，拆它等于是重写编排；保留原域 |
| 配置/依赖引用：`options`,`ws`,`gsToken`,`cycle`,`flowerNames`,`loopMeasurements` 等 | 从调用方输入；本轮只读或外部服务 | 被闭包传递 | 不需新所有权；继续由主循环显式注入工厂 |

注：`waterwheel`/`freeWater` 在1073–1081有结果回填；`speed`/`harvested`（833–834）是前段催熟/收获的返回值对象，与 `postWaterSpeed`/`postWaterHarvested` 是不同状态，边界命名不可混。

## 推荐下一最小可落地设计（Phase 1）：浇水后生长累计器归 `post-water-growth-line.mjs` 所有

选择理由：这是上一批唯一明确暂留、且**状态职责单一**的一组。它只回答“本轮浇水后的 free speed-up 是否发生、共收获了 compatible 数量”，不拥有网络请求、不决定是否重试、不与跨轮 `automationState` 共享。继续放在主文件会让“后浇水阶段”的总账规则留在编排函数内；搬到既有 `post-water-growth-line.mjs`（与同一个 runGrowthAfterWater 域同文件）可以把状态形状、合并规则和 runner 放在一起，主循环只保留一个本轮引用。不是因为只少几十行，而是把累计/归并职责从主循环收走。

### 现状精确锚点

- 初始化 1141–1142：`let postWaterSpeed = { syncValue, speedUp: false };` / `let postWaterHarvested = { syncValue, harvestedCount: 0 };`
- `mergePostWaterGrowth` 1153–1160：1154/1155 赋两个新对象；1157 累加 `(growth.harvestedCount || 0)`；1159 再写 `syncValue = growth.syncValue`。
- 三个合并调用：1193 `mergePostWaterGrowth(firstWatered)`；1606 `mergePostWaterGrowth(growth)`（after-plant-group）；1625 `mergePostWaterGrowth(finalGrowth)`。
- fill 直改：1330 `postWaterSpeed = { syncValue, speedUp: postWaterSpeed.speedUp || Boolean(fillWatered.speedUp) };`；1331–1334 `postWaterHarvested` 累加并写同一个 syncValue。
- 摘要只读：1891 `speedUpFree: speed.speedUp || postWaterSpeed.speedUp`；1892 `harvestedCount: harvested.harvestedCount + postWaterHarvested.harvestedCount`；1893 `postWaterSpeedUpFree: postWaterSpeed.speedUp`；1894 `postWaterHarvestedCount: postWaterHarvested.harvestedCount`。
- `postWaterSpeed.syncValue` / `postWaterHarvested.syncValue` 全文件只写不读（对象字段不是主 `syncValue`）；这是可顺带收掉的冗余副本，不是行为依据。`runGrowthAfterWater` 1143–1152 的工厂接线本批不动。

### 建议接口（同一既有模块，不建通用 manager）

在 `work/post-water-growth-line.mjs` 追加：一个 tracker 构造 + 两个纯 reducer；模块无顶层状态、无新 import/网络调用。

```js
export function createPostWaterGrowthTracker(syncValue) {
  return { syncValue, speedUp: false, harvestedCount: 0 };
}

// 对应原1154–1157：保留 `state.speedUp || growth.speedUp` 的原始语义，不擅自 Boolean 化。
export function recordPostWaterGrowth(state, growth) {
  return {
    syncValue: growth.syncValue,
    speedUp: state.speedUp || growth.speedUp,
    harvestedCount: state.harvestedCount + (growth.harvestedCount || 0),
  };
}

// 对应原1330–1334 fill 直改：只有这里旧代码显式 Boolean(fillWatered.speedUp)。
export function recordFillWaterGrowth(state, fillWatered) {
  return {
    syncValue: fillWatered.syncValue,
    speedUp: state.speedUp || Boolean(fillWatered.speedUp),
    harvestedCount: (state.harvestedCount || 0) + (fillWatered.harvestedCount || 0),
  };
}
```

命名可按现有风格微调，但两个入口对 `speedUp`/`harvestedCount` 的 coercion 必须分别保持逐表达式等价；不要为了“统一”把 runner 路径也改成 Boolean。若 lead 希望更小 API，可只导出 tracker+通用 reducer，但 fill 的 Boolean 归一化必须留在模块内可测试路径，不可默默改变。

### 主文件接线（下一阶段授权才做）

1. 在现有 import 行追加 `createPostWaterGrowthTracker, recordPostWaterGrowth, recordFillWaterGrowth`。
2. 1141–1142 两行变一行：`let postWaterGrowth = createPostWaterGrowthTracker(syncValue);`。
3. 1153–1160 `mergePostWaterGrowth` 保留同名闭包，但函数体只做：
   ```js
   postWaterGrowth = recordPostWaterGrowth(postWaterGrowth, growth);
   syncValue = growth.syncValue;
   ```
   赋值次序仍是先更新 accumulator 再更新主 syncValue（旧也是两个状态赋值全完成后才 syncValue；返回右侧全部读旧 state，无外部 getter）。
4. 1330–1334 三行赋值变一行：`postWaterGrowth = recordFillWaterGrowth(postWaterGrowth, fillWatered);`。此处不写主 `syncValue`（1327 已写且旧 fill 分支也不写）。
5. 摘要1891–1894 只把 `postWaterSpeed.speedUp`→`postWaterGrowth.speedUp`，`postWaterHarvested.harvestedCount`→`postWaterGrowth.harvestedCount`；`speedUpFree`/`harvestedCount` 与其它摘要字段、waterStateTrace、请求/日志一字不动。
6. `grep postWaterSpeed|postWaterHarvested` 应为 0（注释可另行明确）；旧 `mergePostWaterGrowth` 名称保留、调用点1193/1606/1625不变。若想改名需另证，不在最小批。

### 状态归属/生命周期

- `postWaterGrowth` 实例仍归**本轮 `runGardenCycle` 调用栈**，在主文件创建并持有；不放进 `automationState`（跨轮共享会污染下一轮），不做模块级变量，不导出实例。
- 模块仅拥有 schema 与纯 transition，状态值由主循环传入/收回；没有 setter 回调、没有新事件、没有缓存。
- `syncValue` 仍归主循环独占：reducer 不读取主循环变量，只从 `growth.syncValue`/`fillWatered.syncValue` 取该结果自带的快照字段（与旧代码相同）。
- 初始默认来自同轮早期；每轮新对象重置 `speedUp:false,harvestedCount:0` 语义不变。

### 允许差异（闭集）与必须保持

允许：`post-water-growth-line.mjs` 新增 3 个导出函数及注释；主文件 import 名称列表增加；1141–1160/1330–1334/1891–1894 替为等价 tracker 调用/读取；内部对象从两个变一个、冗余 syncValue 副本归一（若保留同形也可）；栈帧/对象身份等不可观测差异。

必须一致：
- 所有 `await`/请求调用/标签/返回顺序与前述锚点无关地保持原样；无新增记录。
- `waterStateTrace("after-post-water-growth-merge")` 仍在原 `mergePostWaterGrowth` 调用之后的原位置；runner 输出对象不改。
- `speedUp` 粘性：一旦本轮某次 runner/fill 为真，后续 false 不回落；fill 的 Boolean 归一化与 runner 原值规则分别保留。
- `harvestedCount` 每次相加，null/undefined/0 按旧各自 `||0` 规则；不跨轮保留，不在摘要处再算一遍。
- 摘要 `speedUpFree` 仍是 `speed.speedUp || postWaterGrowth.speedUp`（不是合并总速度/订单速度）；`harvestedCount` 仍是 `harvested.harvestedCount + postWaterGrowth.harvestedCount`；专注字段仍是两项 tracker 原值。
- 85 导出数、`runGrowthAfterWater` 1143–1152、`waterSeededUntilBlocked` 及任何请求/错误/预算模块不变。

### 等价对拍与测试计划（下一轮实施时）

1. **先写红测**（新小文件 `work/post-water-growth-line.test.mjs`，约8项）：
   - tracker 初始 `{syncValue:base,speedUp:false,harvestedCount:0}`，返回新实例、不共享引用。
   - runner reducer：初态 run `{syncValue:a,speedUp:false,harvestedCount:3}` → false/3；再 `{syncValue:b,speedUp:true,harvestedCount:undefined}` → true/3；再 false/2 → true/5；旧 state 不变。
   - fill reducer：`speedUp:1,harvestedCount:2` → true/2；`speedUp:0/undefined` → false/0，严格保留 Boolean 差异；已有 true 时后续 false 不回落。
   - 先 runner 后 fill、先 fill 后 runner 的明确期望序列；`harvestedCount:null/undefined` 与旧 `||0` 相同。
   - 与旧表达式 oracle 对照：同一批有限输入序列下，旧 `postWaterSpeed/postWaterHarvested` 写法的结果与新 reducer 完全一致（包括 falsey 原始值）。
   - 初始每轮重置：新 tracker 不受上一轮 true/count 影响。
2. **接线前基线**：按上一批固定口径先实际跑现有相关集保存逐项 pass/fail；不得套旧数字。建议最小现有集合=3守卫 `dryrun-source-bundle`、`dryrun-callsite-arity`、`system-package-plan` + `inspect-garden-cycle.pearl-and-harvest.test.mjs`（其以 `postWaterSpeedUpFree=true`, `postWaterHarvestedCount=1` 为摘要断言）+ `inspect-garden-cycle.planting-groups.test.mjs` + `inspect-garden-cycle.planting-partial-group.test.mjs` + `inspect-garden-cycle.water-baseline.test.mjs`（覆盖first/fill/after-plant-group/final四条接线）。
3. **红→绿**：先仅加模块纯函数+新test跑红后实现纯函数至绿；再改主文件5处并运行新test+上述7个现有文件，必须与接线前实际总数/pass/fail名单一致，新增失败或既有失败恶化即回滚。
4. **静态/门禁**：`node --check` 主文件+模块+新test；`_missing2`；`npm run typecheck` 致命0；`npm run check`；`git diff --check`。
5. **行为对拍**：主改前保存 golden，逐项断言原来的四面写入映射到 reducer 且无残留 `postWaterSpeed/postWaterHarvested`；摘要字段值与旧表达式 for reachable runner/fill outputs一致。无需新增网络探针；若 lead 要求实机，只在下一次正常周期被动查看 summary 的 `postWaterSpeedUpFree`/`postWaterHarvestedCount`，不制造升级/浇水/请求。此边界不改变任何对外行为，无独立实机请求预算。

### 回滚条件

- 新 test 红测阶段不能使旧代码保持原样而新模块单独绿失败（按 TDD预期 red）；若实现后任何旧现有 test 的 pass变fail，或固定集数量/名单不全等、typecheck/语法/包闭包红且不能通过登记解决，立即恢复主文件 golden、移除新跟踪实现/test，不放宽断言。
- 任一 reducer 与旧表达式 oracle 出现差异、摘要字段变化、trace/请求/日志顺序变化即停止。

## Phase 2（只设计，不在本轮或Phase1顺带做）：步骤记账器边界

候选整体：`recordCycleError`（588–646）+ `isCycleSyncValue`（647–656）+ `adoptCycleStepSync`（657–665）+ `processCustomerOrderDueEvent`（666–734）+ `runCycleStep`（735–763）+ `runScheduledCycleStep`（764–779）+ `refreshCycleState`（780–784）。它比 tracker 更接近“共享状态边界”的下一步，但不是可立即机械搬的纯块：

- 读 `syncValue` 活绑定（约175引用，56赋值全在 main）；adopt 直接替换它；`runCycleStep` 在同一次调用内会读多次/等待后仍要取最新值，传快照会改行为。
- 写/依赖 `cycleErrors`、`moduleHealth` 的 begin/success/failure、`loopMeasurements.observe`、`customerOrderScheduler.observeSync/snapshot/dueInMs`、`accountScheduler.runDue`、`teamOrderRuntime`；`customerOrderDueEventInFlight` 用 try/finally 锁。
- `runCycleStep` 的精细语义：begin 在 try 外；成功先 adopt/health.success，再（非 customerOrderSubmitError）保存旧sync、await due事件（其可能改sync/抛错）、按结果是否有 own syncValue 或本身就是 sync-shaped 重写 result；捕获所有非致命错误后返回 fallback，但 `recordCycleError` 对 session/timeout/experienceGuard/userStopped 会 rethrow。任何重排都可能改变错误日志/健康/请求停止。
- `runScheduledCycleStep` 无 accountScheduler 时直接 runCycleStep；accountScheduler 存在时到期才调用；未到期原样返回调用点传入 fallback（历史 stale fallback 问题已修：cyclicNote/cyclicStory 尾部不复写）。

**若未来要拆，先要经批准的行为保持改造/验证**：
1. 明确 per-cycle `cycleRunState`（或受控 getter/setter）持有 `syncValue` 与循环锁/错误账本；先把主文件所有写入改为同一受管入口（建议分小批仅成员访问机械替换，先golden+全相关回归，不顺便改任何业务分支）。这本身是大范围行为敏感改造，必须单独立项；不可在抽函数时顺手改。
2. 将 `moduleHealth`/`loopMeasurements`/scheduler 作为显式注入服务；状态属于主循环的仍留主文件/实例，只有纯判定可进新模块；先写 characterization tests 针对：正常步骤 adopt、fn抛错→fallback并record、fatal错误rethrow、due事件触发/不触发/抛错、due改写result两种形状、success/begin/failure调用顺序、未到期fallback身份、health manageHealth false。
3. 之后才可讨论把 step runner 外搬；如任何接口变化会改变异常捕获/错误分类/请求时机或健康记账，必须重新约定行为并做测试号受控实机验证（限定请求预算、默认一次）；纯逐字节等价搬迁且全套离线一致时按既有纯搬迁口径处理，不需要发新请求。

## 不建议现在动的块

- `waterwheel`/`freeWater` 及 water-refill 决策状态（824–1131）：多源异步授权、失败/等待/恢复与安全门直接相关，先保持。
- reward table / customerOrderDue 调度：大量捕获状态与服务回调，边界不是局部 tracker，需行为改造另批。
- 摘要本身：只读投影，不应搬成 state owner；Phase1仅换读 tracker 字段。
- 发现但不修：postWater 两对象里的 `syncValue` 字段只写不读（无害冗余，Phase1可收）；`cycleErrors.push` 有第三处绕过 recordCycleError 的直接写（882），若未来做 ledger 必须显式保留，不是本次 bug。未发现需立即实机验证的新问题。

## 推荐结论

下一步先做 Phase 1 的 `postWaterGrowth` tracker + 两个纯 reducer（扩展既有 `post-water-growth-line.mjs`），它是真正局部、无网络/错误/跨轮状态的所有权边界，且可在不改请求、不改摘要语义下用纯函数 oracle+现有摘要集成测试证明。若 lead 目标是更明显减少 `runGardenCycle` 的共享闭包，则必须先批准 Phase2 的显式 cycleRunState 访问改造并做行为测试；不能直接把 step runner 或 water state 大块搬走。
