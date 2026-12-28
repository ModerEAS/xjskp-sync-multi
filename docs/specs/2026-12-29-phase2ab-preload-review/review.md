# Phase2A / Phase2B 未加载提交独立只读复核（r88）

- 日期：2026-12-29
- 审查者：review-wip（独立于两笔提交的实现者，未参与实现）
- 任务：task-253 rev106；Timeline tree=tree-4d8edd577e4b1db5；tasks=phase2ab-independent-preload-review-r88
- 审查对象：Phase2A 24071a4（extract cycle step runtime boundary）、Phase2B 3c05af5（extract customer order due event handler）
- 对比基线：Phase2A 之前 dc784de；当前 HEAD 45397f5（其后只有文档提交）
- 只读声明：本次只做只读复核，未改业务、测试、默认值、设置或运行状态；未实机、未发游戏请求、未重启或启停 worker；未执行任何 git 写操作。唯一写入是本文件；复核时在 runtime/tmp/ 临时生成的 TAP 与差分输出读完即删，工作树保持原样（仅原有 ?? %SystemDrive%/ 残留）。

## 已读手册

- AGENTS.md（当前版本）
- docs/guides/README.md
- docs/guides/workflow.md
- docs/guides/automation.md
- docs/guides/safety.md
- docs/guides/code-gates.md
- docs/guides/splitting.md

另读：Phase2A 的 plan/progress、Phase2B 的 plan/progress、Phase2C plan 的相关段落、known-red-baseline.md、source-assertion-audit.md。

## 结论

**建议可以加载（无阻断项，无中等级缺陷）。** 两笔提交是把主文件里已有的函数原文搬到新模块，再用显式注入替代自由变量捕获；没有发现判定、顺序、默认值、请求、日志或错误归类被改动。逐字对照、初始化依赖、闭包取值、导出/调用点、单测与旧实现对拍均通过；旧基准前后一致（不只是数量一致，失败用例的错误摘要也一致）。

必须在验收口径里保留的限制：

1. 本结论只覆盖「与搬迁前等价」，**不覆盖「已在线稳定」**。两笔提交都还没在运行中的测试号 worker 上跑过，本次也没有加载；加载后仍要按主线窗口观察。
2. customer-order-due 里真正走完整到期事件的端到端用例是**既有红**（known-red）。到期分支的等价性证据来自新模块 19 项单测、158 场景旧实现对拍和原文逐字对照，不是来自一条通过的主文件级用例。
3. Phase2B 的固定回归名单与 Phase2A 不同（少 4 个、多 2 个）。我补跑了被去掉的 4 个文件，无新增红；但两轮失败数不能直接对比。

## 一、复核了什么、怎么复核的

| 项 | 做法 | 结果 |
| --- | --- | --- |
| 代码差异范围 | git diff --numstat dc784de HEAD -- work/inspect-garden-dryrun.mjs 只有 4 个 hunk：2 行 import、删 597–712 一段、在 603–630 新增接线、删原 723–724 的 teamOrderRuntime 两行 | 与计划一致，无其它夹带 |
| 原文是否逐字等价 | 从 git show dc784de:... 取出旧 isCycleSyncValue / adoptCycleStepSync / runCycleStep / processCustomerOrderDueEvent，只把 syncValue 读写替换成 getSyncValue() / setSyncValue(...) 后与新模块逐字节比较 | 4 块全部 === 相等（见 §2.1） |
| 新模块是否自包含 | 两个新模块零 import；grep 全仓仅主文件 import 这两个模块；package-green.mjs 第 24、25 行各加一条 | 无环、无其它调用方依赖 |
| 导出与调用点 | 导出名集合（函数/常量/再导出）前后完全一致；runCycleStep( 旧 13 新 13、refreshCycleState 旧 10 新 10（含定义处）；runCycleStep 直接调用 12 处 | 无漏、无增 |
| 被搬走的标识符 | 主文件里 customerOrderDueEventInFlight 0 处、isCycleSyncValue 0 处、adoptCycleStepSync 0 处；processCustomerOrderDueEvent 只在 605 解构、627 传给 runtime | 无残留引用、无同名别的定义 |
| 语法/类型 | node --check 3 个文件 exit 0；node tools/check-all.mjs exit 0（772 文件语法通过，致命类型诊断 0） | 通过 |
| 单测 | node --test work/cycle-step-runtime-line.test.mjs 18/18；node --test work/customer-order-due-event-line.test.mjs 19/19 | 37/37 通过 |
| 固定 11 文件回归 | 用 r82 的 fixed-tests.json 名单独立复跑 | 75 tests / 69 pass / 6 fail / exit 1，与提交方 after-summary 完全一致 |
| 旧实现差分（作者脚本） | 亲自重跑 task253-r80-differential.mjs 与 task253-r82-differential.mjs | 145 场景 0 不一致；158 场景 0 不一致 |
| 旧基准一致性 | 对比 r80、r82 的 before/after summary 的 pass/fail 集合与 TAP 中的失败错误摘要 | 集合相同、错误摘要也相同 |
| golden 真伪 | r80 golden 哈希 === git dc784de 主文件；r82 golden 哈希 === git 24071a4 主文件；当前工作树 === git HEAD === r82 expected | 一致 |

## 二、逐项审查要点

### 2.1 是否忠实原文（机械对照）

- 旧 processCustomerOrderDueEvent（dc784de 617–684 行）与新 customer-order-due-event-line.mjs 22–89 行：仅做 syncValue → getSyncValue()（4 处读）、syncValue = processed?.syncValue || syncValue; → setSyncValue(processed?.syncValue || getSyncValue());（1 处写）的机械替换后，**逐字节相等**。
- 旧 runCycleStep（685–713 行）与新 cycle-step-runtime-line.mjs 32–60 行：5 处读换 getSyncValue()（旧 693/699/701/703/705 行）后逐字节相等；Object.hasOwn(result, "syncValue") 是字符串字面量，未误改。
- isCycleSyncValue、adoptCycleStepSync 只把 syncValue = candidate 改成 setSyncValue(candidate)，其余逐字节相等。
- 新模块外层只是「工厂壳 + 参数列表」；inFlight 与两条日志、5 次 snapshot、try/finally、allowInitialGeneration:false 等全部在原文位置。

### 2.2 初始化顺序 / TDZ

新顺序（work/inspect-garden-dryrun.mjs）：509 flowerNames → 510 loopMeasurements → 577 customerOrderScheduler → 582 options = {...options, customerOrderScheduler} → 591 cycleErrors → 593 moduleHealth → 594 recordCycleError → 599–602 cycleSyncAccess → 603–604 teamOrderRuntime → 605–621 createCustomerOrderDueEventHandler → 622–630 createCycleStepRuntime → 631–634 createScheduledCycleStepRunner → 635–639 refreshCycleState → 640–641 singleSampleValidation → 643 第一次 await。

- 两个工厂用到的每个名字在调用前都已初始化：ws(514 重新绑定为网关)、gsToken(参数)、cycle(参数)、options(最后赋值 582)、flowerNames(507)、teamOrderRuntime(603)、customerOrderScheduler(577)、recordCycleError(594)、automationState(448 模块常量)、isCustomerOrderGenerationDuringWaitEnabled/getCustomerOrderTimeContext/getCustomerOrderNextGenTimeMs(173/304/303 导入)、autoSubmitCustomerOrders(360 导入)、moduleHealth(593)、loopMeasurements(510)。没有 TDZ。
- createTeamOrderSessionRuntime(syncValue, options) 从旧 723–724 行提前到 603–604 行，跨过的只有 createCustomerOrderDueEventHandler、createCycleStepRuntime、createScheduledCycleStepRunner 三个纯闭包/对象工厂和 refreshCycleState 的箭头函数定义。我读了 cycle-step-scheduler-line.mjs：只 return async (...)，没有 I/O、日志、状态；两个新工厂也只是建闭包；createCycleErrorRecorder 仍在原位置(594)。因此它构造时的读配置/读历史文件等副作用的相对时序没有改变；singleSampleValidation 与首次 await 仍在其后。
- 值捕获 vs 活绑定：被工厂以参数拿走的 options、ws、teamOrderRuntime 等之后不再重新赋值。全文件 options = 只有 501、511、582 三处；ws = 在 runGardenCycle 内只有 514（另一处 2231 属另一函数）；cycle 是参数且无赋值；automationState 是 448 的 const；其余均为 const。所以「创建时取值」与原「闭包每次读活绑定」等价。

### 2.3 getter / setter 是否忠实

- cycleSyncAccess（599–602 行）只有 getSyncValue: () => syncValue 与 setSyncValue: (next) => { syncValue = next; }：没有复制、没有冻结、没有归一化/合并/日志；set 直接改 runGardenCycle 的同一个参数绑定 syncValue。主文件其它 100 多处 syncValue = ... / 读 syncValue 全部照旧（没被要求改），说明游标仍只有一份。
- 两个工厂拿的是同一对函数引用（615–616、628–629）。主文件没有任何地方改写 cycleSyncAccess 的成员（该标识符只在 599 定义、615/616/628/629 被读）。
- 读写次数一致：旧 handler 4 读 1 写 → 新 4 次 getSyncValue()、1 次 setSyncValue(...)；旧 runCycleStep 5 读 → 新 5 次 getSyncValue()；无额外 getter 调用。
- 「due 改变了同步」的判定仍是 !==（引用/值严格比较），包含 set(undefined) 时也走改写分支并 observe(undefined)；旧行为的怪处原样保留，没有被「修正」。

### 2.4 到期事件 handler：重入单布尔、await、finally、回退

- 单布尔 customerOrderDueEventInFlight 现在只在工厂实例里（customer-order-due-event-line.mjs:21），每个 runGardenCycle 调用创建一次，生命周期与原「函数作用域里的 let」相同（主文件已无该名，别的路径碰不到它）。
- 门控次序未变：先 if (inFlight || !enabled()) return;（handler 23–26 行），**通过** enabled 之后才读同步/observeSync；inFlight=true 仍要再过 due 判定后才置（45 行），try … finally { inFlight=false }（46–88 行）；早退路径不置位、不残留。
- await autoSubmitCustomerOrders(...) 仍在 try 内，参数顺序/内容与原一致（ws, gsToken, getSyncValue(), cycle, teamOrderRuntime, {...options, flowerNames, customerOrderScheduler, recordCycleError}, automationState）；同步抛错与拒绝都走同一个 finally，随后错误原样抛出。
- 回退：setSyncValue(processed?.syncValue || getSyncValue()) 是「await 返回之后」再读当前同步，不是 await 之前的副本；processed 缺失 / syncValue 为假值时回退到当前值，与原行逐字对应。
- 新 handler 只在 605 解构、627 传入 createCycleStepRuntime 的 processCustomerOrderDueEvent；main 里没有别的调用点。
- runCycleStep：stepOptions.manageHealth !== false 的语义、moduleHealth?.begin/success 与 recordCycleError 的位置、errorStep !== "customerOrderSubmitError" 才触发 due、syncBeforeCustomerOrderEvent 比较与返回对象改写分支，逐字未变。

### 2.5 导出 / 调用点 / 导入是否漏

- 主文件导出名前后一致（函数、常量、再导出全部比对无差异）。
- runCycleStep( 旧 13 → 新 13、refreshCycleState 旧 10 → 新 10；12 个直接调用点（如 695、709、756、772、832、839、926、932、1155、1399、1432、1526 行）以及 633、999、1013 的引用仍在。processCustomerOrderDueEvent 的传参 627 行保留。
- 主文件 229–230 新增两条 import，路径存在；两个新模块无 import（不会带出新环依赖）。
- package-green.mjs 24–25 行登记两个新模块。
- 原有测试里对 isCycleSyncValue / adoptCycleStepSync / customerOrderDueEventInFlight 的引用为 0，不会有断言没人认领。

## 三、发现与风险（按级别）

未发现阻断级、也未发现中等级问题；以下为低级/提示项，均不阻止加载。

### D-1（低，证据缺口，非本次引入）：due 事件完整分支没有可通过的主文件级端到端用例

- 证据：work/inspect-garden-cycle.customer-order-due.test.mjs 的 runGardenCycle handles a customer-order due event at a later serial cycle boundary 在 known-red-baseline.md:73 的既有红名单里；本次独立复跑同样 not ok（expected 1 / actual 0，前后一致）。
- 影响：本次的等价性证据来自 19 项模块单测、158 场景差分和逐字比对。通过性用例（如 inspect-garden-cycle.loop-measurements.test.mjs）确实会执行 runGardenCycle → runCycleStep → processCustomerOrderDueEvent，但 enabled 门控早退，不走到期分支。
- 建议：加载后首轮关注 customerOrderDueEvent / customerOrderDueEventHandled 日志（只在真实到期时出现）与 moduleHealth；后续补一条不受既有红影响的、从主文件走到到期分支的可通过用例（不要修改旧红测试的断言去凑绿）。

### D-2（低，回归范围变化）：Phase2B 的「固定名单」与 Phase2A 不同

- 证据：r80 fixed-tests.json 12 个文件；r82 fixed-tests.json 11 个文件。r82 去掉了 inspect-garden-cycle.experience-guard-actions、…experience-guard-atomicity、…water-and-wait-errors、…cyclic-note-experience，另换入 …customer-order-generation、…customer-order-art-and-reward；本轮还把新测试 customer-order-due-event-line.test.mjs（19 项）加进名单。progress 未说明相对 r80 名单变化理由。
- 我的补跑：被去掉的 4 个文件 16 tests / 13 pass / 3 fail，3 个失败正是 r80 的既有红（experience action blocking is visible…、experience regression lets an active team order settle atomically…、waitWithOnlineHeartTick records status refresh errors…）→ 没有新红。
- 建议：下一轮评审记录里写明名单变化原因，或尽量沿用同一固定集合，避免跨轮只比数量。

### D-3（提示，静态观察已核实，非缺陷）：teamOrderRuntime 前移是唯一「非搬运」的时序调整

- 证据：旧 723–724 → 新 603–604。它跨过的 4 个声明都是纯闭包/箭头函数；构造函数的实际副作用（读团队订单配置、经验结算配置、经验历史文件；garden-team-order-runtime.mjs:70–99）仍发生在 recordCycleError/cycleSyncAccess 之后、singleSampleValidation 与首次 await 之前，与旧位置相对其它可观察事件一致。
- 残余：这是静态推理 + 现有测试未发现差异，没有逐条断言「构造函数日志相对顺序」的测试。若加载后发现初始化日志顺序异常，这是最先排查点。

### D-4（提示）：环境既有残留，与两笔提交无关

- git status --porcelain 只有 ?? %SystemDrive%/。该目录 2026-12-25 生成，内部是 Windows 缓存类文件，明显是某次误用环境变量的产物；本次未动它。

## 四、独立复跑记录（真实输出）

| 命令 | 结果 |
| --- | --- |
| bin/node/node.exe --test work/cycle-step-runtime-line.test.mjs | 18 tests / 18 pass / 0 fail，exit 0 |
| bin/node/node.exe --test work/customer-order-due-event-line.test.mjs | 19 tests / 19 pass / 0 fail，exit 0 |
| 固定 11 文件（r82 fixed-tests.json 原名单位） | **75 tests / 69 pass / 6 fail / exit 1**，与 task253-r82-after-summary.json 逐名一致；6 条失败全部在 known-red-baseline.md（later serial cycle boundary、partial flower art data、generates customer orders before deciding…、keeps generating customer orders…、waitWithOnlineHeartTick generates…、waitWithOnlineHeartTick returns immediately…） |
| node runtime/tmp/task253-r82-differential.mjs runtime/tmp/task253-r82-golden-main.mjs <临时输出> | {"scenarios":158,"mismatches":0}，exit 0 |
| node runtime/tmp/task253-r80-differential.mjs runtime/tmp/task253-r80-golden-main.mjs <临时输出> | {"scenarios":145,"mismatches":0}，exit 0 |
| 补跑 r80 有、r82 去掉的 4 个文件 | 16 tests / 13 pass / 3 fail（3 条均为既有红，见 D-2） |
| node --check work/inspect-garden-dryrun.mjs work/cycle-step-runtime-line.mjs work/customer-order-due-event-line.mjs | exit 0 |
| node tools/check-all.mjs | exit 0：772 文件语法通过；tsc 5.9.3 致命 0 处（总诊断 4043 条，基线 0） |
| 哈希核对 | 主文件 1A741651…65C7；cycle-step-runtime-line.mjs 07D4168D…256D；customer-order-due-event-line.mjs B7D13892…95C5，与两份 progress 一致 |

对旧基准一致性的专门核对：

- task253-r80-before-summary.json / after-summary.json：均为 66 tests / 59 pass / 7 fail，pass 集合与 fail 集合分别完全相等；逐条 TAP 比较失败错误摘要（AssertionError 的 expected/actual、TypeError 文本）也相同。
- task253-r82-before-summary.json / after-summary.json：均为 75 tests / 69 pass / 6 fail，pass/fail 集合与错误摘要同样相同。
- runtime/tmp/task253-r80-golden-main.mjs 的 SHA-256 === git show dc784de:work/inspect-garden-dryrun.mjs；task253-r82-golden-main.mjs === git show 24071a4:…；当前 work/inspect-garden-dryrun.mjs === git show HEAD:… === task253-r82-expected-main.mjs。
- 结论：不是「只看数量」；通过名单、失败名单、失败原因三层都前后一致，可以支撑「无新增红」。

## 五、是否建议加载 / 加载后看什么

**建议可以在既定窗口加载。** 两笔提交是一组连续的外搬（Phase2B 建在 Phase2A 之上），当前已提交并同时生效，不存在只加载其中一笔的中间态需要。加载前不需要改任何代码。

加载后建议观察（只描述观察项，不改变任何默认值）：

- 周期日志里 customerOrderDueEvent / customerOrderDueEventHandled 是否在到期时照常出现，dueInMs、nextGenTimeMs、dueAtMs 是否与旧观察一致；moduleHealth 的步骤名与计数是否齐全。
- measurements 状态文档的 harvest/experience 等 cycle-step 观测是否照旧累计（这是 runCycleStep 采纳同步的可见产物）。
- customerOrderSchedulerEventError 之类的账本条目是否数量/文案与旧一致。
- 若异常：node --test 的固定 11 项能先证明「与旧版等价」；线上层面再按主线回退决策，本审查不执行回退。

## 六、剩余风险

1. **无实机**：以上全部是离线证据；未验证真实 worker 加载后的行为。加载后首次跨日/首次到期事件是真正未知数（但变更本身未改判定）。
2. **既有红遮挡**：6 条（本名单）已知红在改动前后同样红，因此其对 runGardenCycle 的回归保护是失效的；本次没有修它们，也不在本审查范围。
3. **差分 harness 与被测模块同源**：它从 golden 文本切片后用 new Function 运行旧体；我核对了 golden 哈希与 git show 一致，也亲自重跑了两次，但它仍是作者写的测试夹具，独立性不如独立阅读（本次同时做了逐字比对以交叉验证）。
4. **时序依赖静态推理**：teamOrderRuntime 前移的结论来自读代码（跨过的都是纯工厂）和原有测试未报异常，没有专门的事件顺序断言。
5. **未加载的其它主链**：新模块只被主文件 import（grep 证实），无其它模块依赖，因此不加载不会造成缺模块；正在运行 worker 仍是内存里的旧代码，本次没有触碰。但**任何新 worker 启动/进程重启都会立即加载新代码**，所以加载窗口前不要把「新起 worker」当成无关操作。
