已读手册：docs/guides/workflow.md（348 行）、docs/guides/automation.md（98 行）、docs/guides/safety.md（184 行）、docs/guides/code-gates.md（85 行）、docs/guides/splitting.md（115 行）全文；另读 docs/specs/2026-12-08-dryrun-split/progress.md 第 31 批最新停点（1174–1186 行）与 notes.md §10，docs/specs/2026-12-29-dryrun-phase2c-design/plan.md、docs/specs/2026-12-29-dryrun-phase2-design/plan.md。

# dryrun 主文件下一安全拆分方案（只读评估）

- 日期：2027-01-01；任务：task-82；Timeline：tree-4d8edd577e4b1db5。
- Status: Draft（只读评估；本文件不是编码授权）。
- 本轮唯一写入是本文件；未改业务代码、测试、打包清单、已有进度文档，未 git add/commit/push，未用 worktree，未运行 once/测试/门禁，未登录账号、未启停控制台、未发请求。下文一切数据来自 HEAD 源码的静态读取与内存中的 TypeScript AST/符号分析；没有生成 golden，也没有执行任何行为对照。

## 1. 结论与推荐

**裁决是 (b)：剩余部分暂不宜再立纯搬迁批次。** 登录握手搬出后，主文件 2280 内容行里已经没有「整个函数都是独立业务域、且只靠改签名/导入就能逐字搬出」的候选；剩下的是：

1. **`runGardenCycle`（502–1895，1394 行）**：一个周期编排器，自己持有并更新整套每轮活状态（37 个顶层 `let`，全部会被再次赋值；`syncValue` 仍在函数体内被直接读 168 次、写 55 次，并穿透 56 个内联函数表达式（含访问器箭头））。可识别的子块不是独立域，而是依赖外层可变绑定、异步先后和异常路径的步骤。
2. **`mainInternal`（1925–2168，244 行）剩余部分是启动与入口接线**：19 个路由开关取值、早/晚两段已抽出的 dispatch 调用、登录结果接续、启动同步、经验保护/状态文档启动调用、命令分支。只有 3 个内联箭头函数（2 个请求转发、1 个 `map`），没有藏着另一个纯业务函数。
3. **状态宿主与 10 个薄壳**：模块级单例必须留主文件；薄壳只是把同一个 `automationState` 传给已搬出的 `WithState` 实现。搬薄壳不改变所有权，只会多一层文件。

**推荐下一步：停止「纯搬迁」，保持 HEAD `6f40914` 的现有维护边界。** 把第 31 批作为 dryrun 主文件纯拆分收尾，不再为了再降行数而切胶水。若将来确有编辑干扰或新消费者需要，只能另立独立的架构级任务（状态所有权改造），先做设计与等价验收方案审批，再做实现；本文件不批准它，也不把任何候选写成已批准 API。

## 2. 当前基线（只读实测）

| 项 | 实测值 |
| --- | --- |
| HEAD | `6f40914d52129c2899519537a2d3019966efb2e9`，`refactor(dryrun): extract game login handshake from mainInternal` |
| 工作树 | `git diff --stat` 为空，已跟踪文件干净；`git status --short` 只有评审开始前已有的未跟踪项 `%SystemDrive%/`，本轮未触碰 |
| 主文件 | `work/inspect-garden-dryrun.mjs`：2280 内容行（`split("\n").length` = 2281）、98722 字节、SHA-256 `d01aab90308ca7baaea7648d469002236a256278dc9d6c89808c09239e148662` |
| 导出 | `export { ... }` 块 2170–2260 行，**85 个导出名** |

### 2.1 顶层结构（AST 实测）

| 行锚点 | 顶层内容 | 判断 |
| --- | --- | --- |
| 1–437 | import 区 | 依赖接线 |
| 441；444–451；453 | `automationState = createAutomationState()`；`repeatedBusinessRejectionBreaker = createRepeatedBusinessRejectionBreaker({...})`；`installDirectLogTee()` | 两个模块级单例 + 日志 tee；按 notes §10、code-gates §18.12，模块级可变状态留主文件，不搬 |
| 459–473 | 4 个薄壳：`emitAutomationReady`、`writeExperienceGuardStopStatus`、`waitWithOnlineHeartTick`、`finalizeUserStopped` | 每个 3 行，把同一个 `automationState` 传给 `cycle-wait-finish-line.mjs` 的 `WithState` 实现；调用签名与同步性不变 |
| 478–500 | 6 个薄壳：`runPearlOnlyAutoLoop`、`runFlowerRackOnlyAutoLoop`、`runBenefitBoxOnlyAutoLoop`、`runVipGiftOnlyAutoLoop`、`runDailyTaskOnlyAutoLoop`、`runPearlDailyFreeOnlyAutoLoop` | 每个 3 行，把同一个 `automationState` 传给 `auto-only-entry-line.mjs` 的带状态实现；供早/晚 dispatch 门表引用 |
| 502–1895 | `runGardenCycle(ws, gsToken, syncValue, cycle, options = {})` | 唯一的周期编排器；持有活状态，见 §3 |
| 1901–1923 | `main(options = {})` | 23 行：创建一条请求队列并 `runWithRequestQueue(() => mainInternal(options))`，`finally` 清会话 inflight；入口最外层包装 |
| 1925–2168 | `mainInternal(options = {})` | 244 行、54 条顶层语句：启动、登录结果接续、同步、路由分发、命令分支；见 §4 |
| 2170–2260 | `export { ... }`（85 名） | 兼容导出面；无逻辑 |
| 2262–2280 | CLI 入口判断：`assertGameDataSyncStartAllowed` → `main()`，错误分类后设置 `process.exitCode` | 进程入口壳 |

除上述 10 个薄壳与 `runGardenCycle`/`main`/`mainInternal` 外，主文件已无其它顶层函数。**上一批（第 31 批）把 `mainInternal` 的登录握手搬走后，原来的「两个可分离域」判断里属于登录握手的一块已经完成，剩下只有编排、活状态和入口接线。**

## 3. 为什么 `runGardenCycle` 不能再纯搬

### 3.1 活状态实测（不是按行数判断）

- 行数：**1394 行**（502–1895），函数体有 **132 条顶层语句**。
- 顶层 `let` 共 **37 个**；逐个做 TypeScript 符号解析，**37/37 都至少被再次赋值 1 次**（如 `cyclicNote`@600、`waterwheel`@687、`waterRefillBlockedReason`@948、`postWaterGrowth`@1004、`planted`@1125、`mainTasks`@1486、`cyclicStory`@1533 等）。它们不是互不相关的独立标量，而是按阶段生成、被后面阶段和摘要重读的域状态。
- `syncValue`（形参，502 行）在函数体内按 AST 标识符统计（属性名不计，`{ syncValue }` 简写属性按读计）：**读 168 次、写 55 次**。55 次写全部是独立的简单赋值语句；读中 1 次在 `getSyncValue` 访问器内、写中 1 次在 `setSyncValue` 访问器内，访问器外仍有 **167 处直接读、54 处直接写**。
  - 口径说明：这个读计数与此前 Phase2C 评估（写 55、读 141）不同；本轮按当前源码计入了 25 处 `{ syncValue }` 简写属性读，未逐项复核旧口径差异，且期间代码有改动，故绝对值不直接比较；写计数 55 一致，结论不变。计数只用于说明活绑定深度，不作为验收数字。
- 嵌套在内联箭头函数中的读写：**内联函数内读 55 次、写 23 次**（含两个访问器自身）。函数体内共 **56 个内联函数表达式**（49 个直接嵌套 + 7 个更深层），其中 **45 个访问 `syncValue`、30 个写 `syncValue`**（均含两个访问器箭头）。
- 控制流：函数体内有 **70 个 `await`、46 个 `if`、21 个 `return`、3 个 `try`、3 个循环**；不是线性可切分的流水线。
- 状态宿主仍被直接引用：函数体内 `automationState` 出现 29 次、`repeatedBusinessRejectionBreaker` 出现 4 次；两者都在 441/444 行创建，按规矩不能跟着搬进依赖模块。

### 3.2 活绑定的具体例子

- **653–657**：`syncValue = await refreshCycleState("cycleRefreshStartError", syncValue, () => refreshLand(ws, gsToken, syncValue, "cycleRefreshStart"))`。箭头里的 `syncValue` 不是立即求值的副本，而是 `runCycleStep` 执行回调时才读取的当前绑定；随后外层才用返回值再次赋值。
- **766–779**（以及 782–795 等同类块）：`specialOrders = await runCycleStep("specialOrderSubmitError", specialOrders, async () => { specialOrders = await autoSubmitSpecialOrders(..., syncValue, ...); syncValue = specialOrders.syncValue; return specialOrders; })`。回调内同时写外层 `let specialOrders` 和 `syncValue`，回调外又把 `await` 结果写回 `specialOrders`；失败、fallback、提前返回时哪次写入发生过都依赖 `runCycleStep` 的现行语义。
- **1005–1018**：`runGrowthAfterWater`/`mergePostWaterGrowth` 只是 4–14 行的胶水闭包，却直接写外层 `postWaterGrowth` 和 `syncValue`；外部化至少要给两个 setter，规则没有变多，接口反而变多。
- **1534–1719 奖励段**：每个步骤是传给 `runRewardStepTable` 的匿名异步闭包，直接写外层 14 个结果容器（`mainTasks`、`dailyTasks`、`benefitBox`、`dailySign`、`levelRewardResult`、`levelReward`、`collectionResult`、`collection`、`taskExtraResult`、`taskExtra`、`mailClaim`、`orderMilestones`、`cyclicStory`、`cyclicNote`）并更新 `syncValue`。这些容器后面又被 1732–1891 的 `printSummary`/状态文档读取。

### 3.3 最大的几个「看起来可切」子块，逐项裁决

以下计数用 TypeScript 符号解析，只统计块内对 `runGardenCycle` 顶层绑定（含解构别名）的真实引用；块内局部变量遮蔽与模块级 import 不计。「外层活绑定」不含 `syncValue`，其读写单列。

| 子块（行） | 行数 | 外层活绑定 | 其中块内会写 | `syncValue` 读/写 | 裁决 |
| --- | ---: | ---: | ---: | ---: | --- |
| `singleSampleValidation` 分支（698–747） | 50 | 11 | 2（`speed`、`harvested`） | 7 / 5 | 是贯穿多轮步骤的整段旁路，不是独立功能域 |
| 补水阻塞清除判定（952–993） | 42 | 4 | 3（`waterRefillBlockedReason*`、`waterRefillBlockClearedForPlanting`） | 3 / 0 | 结果被后面的浇水/种植/摘要复用；Phase2C 已列「暂不合适」，当前仍成立 |
| 种植前准备（1058–1123） | 66 | 12 | 4（含 `state`、`plantWaterDrop` 两次） | 13 / 4 | 与紧接的种植块共用同一组活状态 |
| **种植/浇水主块（1129–1468）** | 340 | 18 | 5（`state`、`plantWaterDrop`、`planted`、`postPlantWatered`、`postWaterGrowth`） | 22 / 8 | 还依赖 `runGrowthAfterWater`、`mergePostWaterGrowth`、`waterSeededUntilBlocked`、`blockedPlantGroups`、`waterBlockedPlantGroups` 等外层闭包/数组；搬出要同时传递并写回这些状态 → 状态所有权改造，不是纯搬迁 |
| **奖励步骤表（1534–1719）** | 186 | 20 | 14 个结果容器 | 29 / 11 | 回调内写 14 个容器并改游标，后面汇总再读；要搬须返回整个结果束或引入宿主，不能逐字搬 |
| `printSummary` 参数汇总（1732–1891） | 160 | 35（含 `syncValue`；140 次符号引用） | 0 | 只读（多次） | 只是把所有域结果汇成输出，搬走会得到一个巨型上下文参数，不形成新域 |
| `mergePostWaterGrowth` 胶水（1015–1018） | 4 | 2 | 1（`postWaterGrowth`） | 0 / 1 | 为它加 getter/setter 属于只挪 4 行，收益近零；Phase2C 已拒绝，本轮维持 |

补充：`runGardenCycle` 内确实已有两处显式访问器 `cycleSyncAccess = { getSyncValue, setSyncValue }`（609–612），只传给已搬出的到期事件与 `runCycleStep` 工厂；主循环自己的 167 个读/54 个写并没有走它。**只把这 4 行对象字面量挪进新模块，不改变所有权、不减少任何编辑干扰**（Phase2C §3 已判「不做」，本轮对照当前源码仍成立）。

### 3.4 `mainInternal` 剩余段：为何不是另一个纯搬迁块

`mainInternal` 现在共 244 行、54 条顶层语句，内联函数只有 2003/2010 两个 `requestSync` 转发箭头和 2125 一个 `map((item) => item.landId)`。按段看：

| 行锚点 | 内容 | 为什么不再拆 |
| --- | --- | --- |
| 1926–1974 | `throwIfAutomationStopped`、熔断器启动保持、`assertAutoOnlyValueKnown`、19 个 `resolve*Route()`、`resolveFlowerRackOnlyStage(process.env)`、`recoverInflightOnStartup`、moduleHealth、`validateConfig`、schemas 日志 | 启动前守卫与配置接线，是入口本身的职责；一次读取即一次性副作用，彼此顺序固定 |
| 1976–1983 | 调用已搬出的 `prepareAutomationGameLogin(options)`，用结果 `openGameWsSession`，再补 `$loginServerIdx` | 登录握手实现本身已在 `work/automation-game-login-line.mjs`；这里只剩两行调用与会话交接 |
| 1984–1991；2102–2112 | 早段 10 门 / 晚段 7 门 `dispatchAutoOnlyGates(...)`；`orders-status` 分支 | 已是薄调度调用，表与 dispatch 已在 `auto-only-route-dispatch-line.mjs`；这里只做 resolver 传参和 `return` |
| 1992–2029 | `runMonthFlowerAutoCycle` + `runVipActivationBridge` 包在同一个 `try/catch`，捕获非会话过期错误只记 `monthFlowerAuto` warn | 是把两个启动桥接调用放在同一异常策略里的接线，不是独立业务域；硬抽成函数只是把 38 行调用配置换个文件，仍要 `ws/gsToken/syncValue`，无编辑边界收益 |
| 2030–2046；2048–2065 | 启动 `lazySync`、`usrLandRefresh` 两次权威同步：读/写 `syncValue` 并补 `serverIdx`；前者 catch 全吞日志，后者对会话过期原样 `throw` | 每块都直接给外层 `syncValue` 赋值；若改成 `return newSyncValue`，异常路径上「已写外层后又被后续错误抛出」的可见状态会不同，要保留就得另设启动态宿主/回调 → 不是「不改行为逐字搬」 |
| 2067–2100 | 建启动经验保护、会话过期刷新、`attachFlowerRackRecommendations`、包命令网关、启动 `loopMeasurements.observe`、状态文档、`emitAutomationReady` | 同时改 `ws/syncValue` 并读 `automationState`；是启动顺序与状态写出的核心接线 |
| 2114–2120 | `runRegularAutoLoopDriver({ ...context }, automationState)` | 整段循环 driver 已搬出（第 29 批）；这里仅一次调用和 `return` |
| 2122–2168 | 计算 land/candidates/recommendation；`plant-one`、`plant-empty`/`plant-all-empty` 调用已搬出的 `cli-command-line.mjs`；`SUMMARY_ONLY` 与默认 dryRun 写状态/打印；`waitForAutomationDelay(100)`、`ws.close()` | 仍是入口分支与输出接线，读写 `syncValue`/`land`/`recommendation`；纯抽只会把启动分发的一部分改名藏起来 |

**因此，本批没有满足 (a) 的块。** 技术上「能把某些连续行包成一个函数」不等于安全拆分：这些行要么属于同一入口接线，要么必须改活状态所有权、异常语义或大量返回值。把胶水搬到 `*-line.mjs` 只会增加一个导出和一层调用，不满足 splitting §18.13 的「功能域/编辑干扰」判据，也重犯 Phase2C 指出的「只把 4 行访问器换个模块」问题。

## 4. 推荐下一步

1. **立即推荐：不立下一批纯搬迁，不新建业务模块、不加新导出、不改主文件。** 本任务完成后，由 lead 决定是否把第 31 批记为 dryrun 纯拆分收尾（本任务未改 progress.md，遵守只写本文件的边界）。
2. **不建议的备选项**：重试 `monthFlower+vip 启动桥接`、`lazySync/usrLandRefresh`、`printSummary` 参数束、`cycleSyncAccess` 4 行对象、或任意薄壳的外搬。前者只是换位置/还可能要启动态宿主，后者只是再包一层，收益不足。
3. **如果仍要降低 `runGardenCycle` 的编辑干扰：单独开架构任务。** 按 splitting §18.14–§18.22 与 code-gates §18.12，把状态改成显式传参/所有权搬迁属于行为改造，不是搬迁，必须另立任务并先获批；不要借本轮方案或「顺手整理」实施。其建议内容见 §5。

## 5. 若将来另立架构任务：建议任务书与等价验收（本轮不实施、不授权）

> 以下是给 lead/未来实现者的验收框架，不是已批准规格。文件名、模块名只是候选，不在本轮创建。

### 5.1 任务性质与放行前提

- 暂名：**dryrun 周期状态所有权改造（Phase2C 重评）**；独立 spec，Status 先 Draft，只有用户/lead 明确批准后才可 Frozen。
- 必须同时满足的前提（沿用 Phase2C §5 并更新到当前 HEAD）：① lead 确认现行 worker/运行窗口允许这类架构改动且不会与未加载的旧代码混淆；② 明确批准「核心可变状态所有权」这一比纯搬迁更大的范围；③ 写出可验证的完整方案、资源与固定回归/SHA 基线；④ 明确下一消费者和可衡量收益——只把 4 行 `cycleSyncAccess` 换文件不满足；⑤ 若需要改变任何判定、默认值、请求顺序/间隔、错误传播、fallback 或可观察输出，必须停止并另取行为改造批准。
- 本轮未检查运行中 worker、runtime 状态或控制台；不能把旧 Phase2C 文档里的「已提交未加载」当作当前事实。

### 5.2 范围建议（只讨论，不落盘代码）

- **不要一次搬整个 `runGardenCycle`**，也不要把 37 个 `let` 装进一个职责不清的大对象了事；那会把水、订单、奖励、摘要的所有权一次改掉。
- 若先做最小底座，可评估 Phase2C 的候选形状：每轮 `runGardenCycle` 入口创建一个**每轮私有**的同步游标宿主（例如候选名 `createCycleSyncState(initialSyncValue)`，未创建），只持有 `syncValue` 的一个闭包变量，暴露 `getSyncValue`/`setSyncValue`；不克隆、不合并、不校验、不记日志、不 catch、不吃默认值，保留 `undefined`/`null`/对象引用恒等，setter 无返回值。它必须只创建一次且只活这一轮，不得放进 `automationState` 或模块顶层。**单独做这一步没有减少业务域，必须同时指定一个真实消费者域才有收益。**
- 第一消费者二选一（由设计轮用所有权表定）：**水/种植段（1129–1468）** 或 **奖励段（1534–1719）**。前者至少涉及 18 个外层活绑定/5 个写回点、`syncValue` 22 读/8 写；后者涉及 20 个外层活绑定/14 个结果容器写回、29 读/11 写，且这些容器在 1732–1891 汇总仍被读取。必须把每个字段的所有者、写点、读点、生命周期列清，不能只把函数体复制出去。
- 继续保留在主文件、不得外搬的：`automationState`、`repeatedBusinessRejectionBreaker`、`loopMeasurements`、`moduleHealth`、调度器、请求队列/网关与 `main` 的 `finally` 清理。所有现有业务请求实现、默认值、配置、既有业务域模块不在本任务写入范围。
- 失败与异常语义原样：`createCycleStepRuntime`/`runCycleStep` 工厂、`recordCycleError`、到期事件、健康 begin/success/failure、各 fallback 返回、`throw` 类型与时机、部分写入后再抛错时外层已可见的状态，全部逐点保持；访问器不加 try/catch、默认值、重试或日志。

### 5.3 允许文件 / 测试范围（仅未来获批后；本轮均未触碰）

- **本轮（只读评估）**：只允许写 `docs/specs/2026-12-08-dryrun-split/next-safe-split-plan.md`；未运行任何测试，未产生代码/golden。
- **未来独立任务（需另批）建议白名单**：`work/inspect-garden-dryrun.mjs`（且遵守 code-gates §18.7 的 dryrun 单写权，只有被指派的 `dryrun-integrator`/主文件写者可写；其他 agent 只能把 patch 写到 `runtime/tmp/dryrun-patch/`）；1 个新状态宿主或被选阶段的模块（候选名如 `work/cycle-sync-state-line.mjs`，名称由设计轮定）；1 个对应新单测（候选名如 `work/cycle-sync-state-line.test.mjs`）；若新增模块则 `work/system/package-green.mjs` 仅增登记；以及**因搬迁确实失效、且只能等价或更强改写**的源码定位测试。
- **不在白名单**：所有既有业务域实现模块（`garden-land-plant-line.mjs`、`post-water-growth-line.mjs`、`cycle-reward-steps.mjs`、`cycle-step-runtime-line.mjs` 等）、默认配置/profile、请求/网关/队列模块、依赖与 lockfile、账号设置或运行态文件；不得顺便改判定/日志/输出格式。
- 相关回归固定集至少覆盖 `work/cycle-step-runtime-line.test.mjs`、`work/cycle-step-scheduler-line.test.mjs`、`work/cycle-error-ledger-line.test.mjs`、`work/cycle-reward-steps.test.mjs`、`work/dryrun-callsite-arity.test.mjs`、`work/dryrun-source-bundle.test.mjs`、`work/inspect-garden-cycle.*.test.mjs` 中受影响的文件；最终文件清单、条数与改前基线由获批后的设计轮固定，不能拿历史数字代替本轮重跑。

### 5.4 等价验收门槛（缺一不放行）

1. **改前冻结**：记录 HEAD、完整主文件字节数/SHA-256/85 个导出；跑改前 `npm run typecheck`（基线 0 条）、`node --check` 受影响文件、固定测试集并记录真实 pass/fail 名单与退出码（既有红单列，不得算作本批新增）；保存改前旧实现作离线 oracle（如单文件导出到 `runtime/tmp/...`，用后即删，禁止 worktree/整树检出）。
2. **静态所有权证明**：对 `syncValue` 的每一处读写和新状态字段逐点映射，证明外部直接读取/赋值全部改为同一求值时刻的 getter/setter（`await` 的 RHS 先等待再 setter；回调仍延迟到调用时读取，不能提前解构成快照）；新模块零模块级 `let`/Map/缓存/工厂单例，`state` 形参必须字面叫 `state` 且不给默认值；若搬写回型状态，保留 `state.x` 全路径不解构；导出表 85 名与 public surface 不变；新状态工厂自测引用恒等、假值/`undefined` 原样、连续 set/get 即时可见、两实例互不串、零 import/IO/日志/网络/请求。
3. **搬输出物就逐字节比对**：凡涉及 `printSummary`、状态文档、日志或状态输出，前后产物与旧实现逐字节一致。
4. **执行级旧/新对拍（不只是跑现有测试）**：用同一组受控场景分别驱动旧实现（HEAD golden）和新实现，至少覆盖：正常全流程；无候选/空账本零请求；水不足/补水阻塞/种子积压/立即补种；提前 `return`；同步抛错；异步拒绝；`runCycleStep` 的 fallback；会话过期重抛；到期事件回写 `syncValue` 后再返回；多轮与跨轮状态隔离。逐项比较：每个 `await`/步骤前后 `syncValue` 精确引用/value、调用顺序/参数/次数、实际请求 iface 与次数（不应新增或减少）、返回值和抛错原样、日志 JSON 字段与顺序、`cycleErrors`/健康记录/`loopMeasurements`/熔断器调用点、状态文档与摘要字节。只比较最终 `syncValue` 或只看测试总绿不算等价。
5. **门禁与固定回归**：改后按固定顺序 `npm run typecheck` → `node --check` → 目标测试/固定回归 →（若项目要求）`npm run check`；类型门禁 0 条致命、退出码 0；新单测先红后绿；相关测试的用例数、pass/fail 名单与改前一致（既有红不增不减）；源码断言只能改为等价或更强，不能删断言或降强度；新模块被 package-green 闭包恰好登记一次；`git diff --check` 干净。
6. **运行验证边界**：纯内部所有权重构先在离线完成以上对拍；若需要测试号实机确认，只能是 lead 另批的受控窗口、提前记录请求预算、只碰 9905、只跑 once、失败如实报告。本轮和未获批的未来重构均不发任何请求、不登录、不启停 worker。
7. **停止与回滚**：任何差异若只能靠改行为消除，立即停止并回滚到改前 HEAD `6f40914` 的对应文件版本；不得把行为改造夹带进重构。回滚范围就是本任务改的主文件/新模块/登记/测试，不涉及数据迁移。

## 6. 风险

- **继续硬拆的风险（高）**：把活绑定复制成快照会让后续步骤读到过期 `syncValue`；把回调里的写改成返回值会丢失「回调内先写、随后 `await` 拒绝/抛错」已产生的部分更新；把状态藏进新对象若不继续传递原引用，会改变去重/限流/冷却与请求顺序；ESM 依赖模块单例可能让单测单独绿、整组红（notes §10）。这些都比主文件长一点更难发现。
- **维持现状的风险（低到中）**：`runGardenCycle` 仍 1394 行，改核心编排要打开主文件；未来若继续往函数内堆新业务分支，编辑干扰会回升。应继续把新业务规则放进各自模块，只让主文件做调度/接线；当出现第二个真实消费者或频繁冲突时再重评架构任务。
- **架构任务本身的风险（高）**：横切 70 个 `await`、37 个活 `let`、56 个内联函数和奖励/摘要多个读回点，回归面远大于普通搬迁；现有测试即便全绿也不足以证明核心游标所有权不变，必须做执行级旧/新对拍。本轮没有运行任何测试，也没有验证任何运行中 worker 状态；不得把本计划当作「已完成等价验证」或「已批准实现」。
- **本轮边界自检**：只读评估；唯一写入本文件；未改业务/测试/打包/进度；未 git add/commit/push；未用 worktree；未跑 once/测试/账号/控制台；未发请求。
