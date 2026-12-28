已读手册：`AGENTS.md`；`docs/guides/README.md`、`docs/guides/workflow.md`、`docs/guides/automation.md`、`docs/guides/safety.md`、`docs/guides/code-gates.md`、`docs/guides/splitting.md`（本会话已完整读取；本轮只读核对六份指南的 mtime、字节数未变）。

# Dryrun Phase2C 状态边界只读评估（第87轮）

Status: Draft（只读评估；结论为**暂不实施**，不把本文件当作编码授权。未改业务/测试/默认/设置，未实机、未请求、未重启，未 `git add/commit/push`。）

- 任务：`task-253 rev102`；Timeline：`tree=tree-4d8edd577e4b1db5` / `tasks=slim-phase2c-design-r87`。
- 本轮唯一写入：本 `plan.md`。证据来自当前已提交源码的静态读取及内存中的 TypeScript AST/符号分析；没有运行测试，没有生成 golden，也没有加载任何新代码。

## 0. 结论先行

1. **不批准 Phase2C 编码，不新立实现任务。** Phase2A/2B 后，适合单独外搬的纯函数域和两个闭包控制器已取走；剩下的不是一块孤立状态，而是还留在主文件中的整套周期编排与它的活状态。
2. **不把 `syncValue`/cycle state 变成显式宿主作为下一批。** `syncValue` 仍有 55 处写、141 处读的符号绑定（含现行访问器内部各 1 处），其中大量读写位于稍后才执行的嵌套回调里。改变它的所有权会横切整个 `runGardenCycle`，不能独立、小批、快速对拍验收。
3. **只把已有 4 行访问器换个模块不叫边界。** 它不减少任何编辑干扰，不满足 `splitting.md` §18.13 的功能域判据，收益近零而增加接口与文件。
4. 当前保留 Phase2B 后的维护边界：`runGardenCycle` 继续拥有同步游标和其它周期状态；已外搬的 runtime 只经显式 get/set 借阅同一个游标，due handler 只拥有每轮私有 `inFlight`。这是现有证据能支持的最小稳定状态。
5. 若将来用户明确批准扩大为架构级、核心状态搬迁，才可重新评估 §4 的**最小候选**。本文件不批准它；若为了好搬而改变行为、失败语义或默认，另需用户明确批准行为改造。

## 1. 当前基线

| 项 | 实测/核对 |
| --- | --- |
| HEAD | `605b57b`（后续是巡检/设计文档提交）；Phase2A `24071a4`、Phase2B `3c05af5` |
| 相关代码是否仍是已提交版 | `work/inspect-garden-dryrun.mjs`、`work/customer-order-due-event-line.mjs`、`work/cycle-step-runtime-line.mjs`、`work/system/package-green.mjs`：工作树、HEAD、`3c05af5` 三者的内容一致（`git diff --quiet` 均 0） |
| 主文件 | 2424 内容行 / 102614 字节 / SHA-256 `1a7416516a45cc59a78089c3d6bcf78386f9eba2041f55e99559fc06c75465c7` / 85 导出 |
| `runGardenCycle` | 499–1885 行（1387 行，含起止）；85 导出与 Phase2A 前逐项一致 |
| 已提交外搬 | `runCycleStep` 生命周期在 `cycle-step-runtime-line.mjs`（62 行）；到期事件与实例私有 `inFlight` 在 `customer-order-due-event-line.mjs`（91 行）；后浇水 tracker、错误账本、调度器、水线等仍按各自既有模块边界 |
| 运行态证据 | 按 lead 04:00 巡检：Phase2B 已提交但**尚未加载**运行中的 worker；测试号要保留到 12-30 零点做 shareId10 跨日验证，不重启。本设计不自行验证或改变该状态 |

本轮没有实机请求预算（0 次主动请求）；没有登录、停止或启动 worker，也没有改任何默认开关、账号设置、调度间隔或 runtime 业务状态。

## 2. 为什么现在没有足够证据切出小批

以下是对当前主文件的只读 AST 实测，不是按行数作拆分判据，而是看“一个状态改所有权时有多少调用点和延迟执行的读者必须同时成立”。

### 2.1 `syncValue` 是活的词法绑定，不是可复制的一份快照

- 对 `runGardenCycle` 内该参数做符号解析：1 个形参声明、**141 次读、55 次写**，共 197 个符号命中（同名的属性名、`ws.getSyncValue()` 等不计入）。
- 55 次写全是简单标识符赋值且都是独立表达式语句（父节点为 ExpressionStatement，值不被使用）；其中现行访问器 `setSyncValue` 内 1 次，故**访问器外有 54 处直接赋值**。141 次读中 `getSyncValue` 箭头内 1 次，故**访问器外有 140 处直接读**。
- 按所在位置分：87 次读、32 次写在函数体直接语句/普通块内；**54 次读、23 次写在嵌套箭头/函数表达式里**。扣掉 get/set 访问器自身各 1 次，仍有 **53 个延迟读、22 个延迟写在其它内联回调中**。这些回调在 `await`、步骤 `fn()` 或结果处理时才执行，读到的是当时已经更新的绑定。
- 例如 646 行 `() => refreshLand(ws, gsToken, syncValue, ...)`、第 645 行传入的 `syncValue` 与 643 行 await 返回后的赋值共同依赖先后；第 1712 行还必须在外部 ws 同步已更新、内部游标尚未合并时读到旧值再赋值。换成显式宿主后，每一处读/写都必须保持原来的求值时刻、引用身份和错误边界，不能提前抓值或落副本。
- 现行唯一显式门面是 599–602 行的 `cycleSyncAccess`，只有 get/set 两个闭包；4 个消费者只是 615–616、628–629 行传给 due handler 与 `runCycleStep` 两个工厂。主循环自身并没有改走它，所以它证明“已搬的两块能借阅主状态”，不证明其余 140 读/54 写可安全一并搬迁。

### 2.2 剩余可变状态不是两三个字段，而是按阶段生成的多组域状态

- `runGardenCycle` 函数体顶层仍有 **37 个 `let`，而且 37 个全部至少被再次赋值 1 次**。按职责至少混有：
  - 水与浇水后生长：`waterwheel`、`freeWater`（677、684），`waterRefillBlockedReason*`/`cycleWaterDecision`（938–984），`postWaterGrowth`（994，已由模块 reducer 管规则），`firstWatered`/`plantWaterDrop`/`seededBacklogCount`/`state`（1026–1047）及 `planted`/`postPlantWatered`（1115–1116）；
  - 订单与各域结果：`specialOrders`、`ordinaryResidentOrders`、`palaceOrders`、`customerOrders`（755–838），`fmlLand`、`flowerRack`、`pearl`、`materialShop`（853–898）；
  - 收尾汇总与奖励/任务：`cyclicNote`（592）、`mainTasks`、`dailyTasks`（1476–1477）、`benefitBox`、`dailySign`（1487–1494）、`levelRewardResult`/`levelReward`、`collectionResult`/`collection`、`taskExtraResult`/`taskExtra`、`mailClaim`（1502–1508）、`orderMilestones`（1516）、`cyclicStory`（1523）。
- 还有至少 35 个函数体内的顶层 `const` 结果/依赖对象，以及 **55 个内联函数表达式/箭头函数**：其中只有 4 个有名字的胶水闭包（`getSyncValue`、`setSyncValue`、`refreshCycleState`、`mergePostWaterGrowth`），另外 51 个是穿插在步骤调用、业务调用或结果处理中的匿名回调。
- 这些状态不是同一个域的同质表项：水可用性会影响后段补水/栽种/浇水；订单结果回写到各自容器后参与下一阶段缺量；奖励、任务、摘要各自有成功/失败/提前返回分支。把它们合并成一个大对象只改变语法容器，不会减少互相依赖，反而会让一个错误赋值污染全轮。

### 2.3 Phase2B 的真实运行表现尚缺，不能把“已提交”当作“已稳定在线”

- 现有可复核证据是离线的：Phase2A/2B 的模块表征、旧实现 oracle 对拍和固定回归名单。它能支持已提交的小范围搬迁，不等于真实 worker 已在新代码上经过周期、定时触发、跨日与异常路径观察。
- 按当前运维约束，运行中 worker 仍是旧代码，测试号不能重启。现在叠加一个会改核心状态所有权的批次，一旦有偏差将无法区分是 Phase2B 加载问题还是 Phase2C 新改动，也超出当前可验证窗口。

## 3. 候选边界逐项裁决

| 候选 | 裁决 | 依据 |
| --- | --- | --- |
| 只把 `cycleSyncAccess` 的 get/set 工厂挪到新文件 | **不做** | 现在就是 4 行对象字面量，只被两个已搬模块使用；外搬后主文件仍直接读写原变量，既未改变所有权，也没有移除任何业务域或协调规则。属于把 4 行挪个地方再 import，收益为零；还多一个包登记/门禁面。 |
| 让新模块真正拥有 `syncValue`，主循环全部改用 get/set（最小同步游标宿主） | **当前不批准；仅为未来可评估的最小候选** | 要改访问器外全部 140 处读、54 处写，并穿越 22 个延迟写/53 个延迟读所在异步回调；需要全量字符/AST 对照与比现有 11 文件更广的行为对拍。它不是几个字段的纯搬迁，而是核心游标所有权的架构调整。详见 §4。 |
| 把剩余 37 个 `let` 及 orchestration 一起装进“cycle state”并外搬 `runGardenCycle` | **不实施；超出小批/需用户明确批准架构级改造** | 这已不是状态边界，而是重写周期编排：水、订单、奖励、摘要都同时换所有权和调用形状。将需要一个极大的宿主接口和跨域回归，且公开/延迟行为极易变化；无独立验收的最小切片。 |
| 水来源/补水阻塞状态单独搬走 | **暂不合适** | 938–992 行由 `waterwheel`/`freeWater` 的阻塞原因与 `syncValue` 即时派生，结果又被后段栽种、浇水和摘要重读。之前的状态边界评估已将它列为非下一小步；Phase2A/B 没有改变其跨阶段与补偿分支，本轮没有新增可证明安全的证据。 |
| 再搬 `postWaterGrowth` 胶水或 `refreshCycleState` | **不值得，不立批** | 1005–1008 行只剩 4 行：调用已在模块的 reducer、写本阶段 `let`、把同步游标更新为 `growth.syncValue`。若要外搬，反而要再加 tracker 的 get/set 和 syncValue 的 setter 三个回调，规则没变多，耦合接口却变多。635–639 行 `refreshCycleState` 只是 5 行 `runCycleStep(errorStep,currentSyncValue,fn)` 别名，外搬同样只是再包一层。 |
| 结果容器、订单/奖励回调、其它内联闭包 | **暂不合适** | 结果在回调真正执行后才写入，失败/早退/重试与汇总均依赖当前轮引用；51 个匿名回调不是 51 个独立功能域。没有找到像 `postWaterGrowth` 当初那样“规则集中、状态单一、无网络决策、可纯 reducer 化”的剩余域。 |

**因此本轮不出实施任务，不给业务补丁，也不把上述任何候选写成已批准 API。** 下一可分离边界目前不存在足够证据；该结论不是“Phase2C 永远不能做”。

## 4. 未来若获另行批准：只能从最小同步游标宿主重新评估

> 本节是为了界定未来审批范围与验收门槛，**不是本轮实施规格或授权**。在 §5 的解锁条件满足前，不创建文件、不写测试、不改主文件。

### 4.1 范围与接口（候选，暂不落盘）

- 只考虑把**一个**同步游标的所有权放进每轮新建的纯工厂，例如暂名 `createCycleSyncState(initialSyncValue)`；文件名候选 `work/cycle-sync-state-line.mjs`，未创建。不搬其余 37 个 `let`、结果容器、水状态或任何内联业务回调。
- 工厂只有一个状态字段（私有闭包变量），无 import、无模块级可变状态、无业务函数、无日志/网络/文件/定时器、无隐藏单例。预计形状仅是把主文件现有 599–602 行搬到独立文件：

```js
export function createCycleSyncState(initialSyncValue) {
  let syncValue = initialSyncValue;
  return {
    getSyncValue: () => syncValue,
    setSyncValue: (nextSyncValue) => { syncValue = nextSyncValue; },
  };
}
```

- 语义契约：构造时保留初始值的精确引用；getter 返回当前精确引用；setter 做唯一一次普通赋值，**不 clone、不合并、不枚举、不校验、不归一化、不写日志、不抛业务错误、不 catch、无默认回退**。初始值或更新值即使是 `undefined`、`null`、其它假值也照存照返。setter 保持现有函数的 `undefined` 返回；不得依赖该返回值，因为 54 个外部赋值原先全部未被当作值使用。
- 状态归属：每个 `runGardenCycle` 调用创建一个实例，只活该轮；`runGardenCycle` 的入口参数仅把初始引用交给工厂，此后主文件与两个已搬模块共用这一个实例的同一 get/set，不保留第二份可变副本。实例不进 `automationState`、不跨轮缓存、不落盘、不是全局 store。已是入参的原始 sync 对象仍作为值在各业务调用/返回中传引用。

### 4.2 主文件接线与导入顺序要求（若未来批准）

1. 新文件零 import；其 import 行只放在主文件既有模块 import 邻接处，不能改变任何顶层求值顺序或循环依赖。`package-green` 只登记新模块 1 条，另加新测试文件；其余模块不动。
2. 工厂在入口 `assertRegularGardenCycleAllowed()` 之后、当前第一个真实读取（512 行附近）之前调用一次。它只分配对象/闭包，无日志、I/O、事件或业务调用；即使分配早于旧 599 行也不得提前触发任何可观察动作。当前 `teamOrderRuntime` 仍在访问器之后构造，due handler 与 runtime/scheduler/refresh 的现有顺序保持。
3. 删除旧 599–602 行对象字面量；新实例的方法继续传给 due handler（现 615–616）和 `runCycleStep`（现 628–629）。两模块接口、`inFlight`、调度、refresh 别名、调用点均不改。
4. 其余每个原标识符读取只换成在**同一求值点**调一次 getter；每个原直接赋值只换成同一 RHS 求值后调 setter（`syncValue = RHS` → `setSyncValue(RHS)`；含 `await` 的 RHS 仍先等待再存）。回调里的读取仍延迟到回调执行时，不可提前解构成常量/快照，不可新增局部同名副本，不可把 sync 对象浅拷贝。完成接线后除入口交初始值外不得再有直接读写，函数形参也不得再被赋值。

### 4.3 对拍、失败返回与放行门槛（若未来批准）

- **改前冻结**：工作树 clean、HEAD 与工程一致；保存完整 golden 主文件/字节数/SHA/85 导出。只按唯一锚点生成期望全文，临时文件 `node --check` 后原子替换；禁止数字面大括号做切片。
- **新工厂单测先行**：覆盖初始对象引用恒等、连续 set/get 即时可见、对象/假值/undefined 不转换不复制、两个实例互不影响、无模块级状态、无 import/IO/日志、setter 正常返回不发请求。模块本身只有状态存取，不重复测试其它域。
- **主文件对拍**：至少做静态符号审计 + 执行级旧/新对照。静态审计要证明 140 个外部读和 54 个外部写全部一一映射到 getter/setter，构造后无游离直接绑定、无新增同名局部；符号分析应排除 `ws.getSyncValue()` 等外部同名方法。执行对拍须覆盖成功、提前返回、同步抛错、异步拒绝、fallback、due 改写 sync 后返回等路径，逐项比较游标引用值、调用顺序/参数/次数、日志字段与顺序、健康 begin/success/failure、返回值及抛错。只跑既有小的固定集不足以放行这次核心状态改动；必须先专批列出实际可执行且真实通过的更大样本与改前红名单，不能用历史数字替代。
- **失败返回不做新包装**：getter/setter 不新增异常路径；RHS 求值抛出或 await 拒绝时，新实现必须在与原赋值相同的点不写状态并原样传播。不得在访问器周围加 try/catch、默认值、fallback、重试或日志；不得把 due handler 的 `processed?.syncValue || getSyncValue()` 回退规则改成别的东西。`runCycleStep` 的错误归类、fallback 返回值、最终 `runGardenCycle` 返回和所有既有日志字段逐项不变。若任何差异只能通过改变行为来消除，立即停止重构，转用户批准的行为改造，不能夹带。
- **门禁与见证**：按 `code-gates.md` 跑 `node --check`、`_missing2`、`npm run typecheck`、`npm run check`、`git diff --check`、`merge-pkg`；改前/改后固定集合的真实文件数、tests 数、pass/fail 名单与退出码完全一致（已有红照实列，新增红即回滚）。即使纯内部状态等价，核心游标也应只在用户批准的窗口、Phase2B 已加载并稳定后做受控观察；本轮无实机授权、无请求预算。

## 5. 重新评估的必须条件（满足前结论保持“不实施”）

1. **先兑现现有批次证据**：由 lead 在允许的窗口确认 Phase2B 实际加载后经过正常周期/定时/跨日观察，无与本次搬迁相关的新增异常。当前未加载，不满足。
2. **用户明确批准扩大范围**：只有用户/lead 另行明确接受“核心可变状态所有权搬迁”这一架构级、大范围工作，才可为 §4 立实现任务；本 Draft 与现状都不构成批准。若目标必须修改任何对外可观察的行为、默认、触发/请求顺序、错误语义或返回形状，必须先取得用户对行为改造的明确批准并另立 spec，不可借状态宿主名义实施。
3. **先有可验证的完整方案和资源**：包括一对一的读写点清单/golden、足够覆盖异步/异常/延迟回调的旧新 oracle、扩大后的真实固定回归及同名单基线、门禁和经批准后的运行观察窗口。方案或样本不足、只依赖少量测试全绿，则继续不实施。
4. **有明确收益与下一消费者**：必须指出宿主落地后哪一个独立功能域真正能外搬、减少谁的编辑干扰。若只是把 140 个读/54 个写变长、把状态藏进新对象而无人消费，按 §18.13 不值得做；保留当前主循环更清楚、更可验证。
5. **停止条件**：出现需要提前取 sync 快照、复制状态、改错误传播/fallback、改日志或触发顺序才能成立的设计时，直接判为行为改造并停止，不进入实现。

## 6. 本轮边界自检

- 已读当前已提交主文件、Phase2A/2B 计划与进度、前任第75轮状态边界计划、历史状态 DI 的终局/风险记录，以及当前六份手册。
- 只新增本 `docs/specs/2026-12-29-dryrun-phase2c-design/plan.md`；未创建任何 work 文件、测试或 golden，未改主文件/依赖/默认/开关，未运行会对业务状态产生动作的测试或命令。
- 未发实机或联网请求、未登录、未触碰测试号、未停止/启动 worker、未提交。后续若条件满足，由 lead 依据更新后的证据另发任务；本轮到此为只读评估。
