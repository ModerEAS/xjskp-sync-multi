# Phase2B 设计：顾客订单到期事件 handler 与 inFlight 控制器边界

Status: Draft（只读设计，未实施；须 lead 复核并另轮授权。不得据此自行重启或实机）

## 当前基线（2026-12-29 实际源码）

- 当前 HEAD 3663205；Phase2A 提交 24071a4 是 HEAD 祖先；六份手册版本未变，沿用完整已读。
- work/inspect-garden-dryrun.mjs：2475 内容行 / 104651 字节 / SHA-256 ebb4037818d7a4f12663760bbba529e084ea3b301f30bc5ff3b9591c275d74ae / 85 导出。work/cycle-step-runtime-line.mjs 62 行已提交。
- Phase2A 尚未加载到测试号运行中 worker（领班信息：同进程自 01:47 等待跨日实机）。本设计全程只读，未改业务/测试/默认/设置/runtime，未请求、未实机、未提交、未重启或启停 worker。

## 唯一目标与严格边界

把主文件的 customerOrderDueEventInFlight 状态与 processCustomerOrderDueEvent handler 整体划给新的每轮专用控制器模块 work/customer-order-due-event-line.mjs。

- 当前主文件 598–666 行，共 69 行 / 2610 字节：598 行 let customerOrderDueEventInFlight = false;；599–666 行 const processCustomerOrderDueEvent = async (trigger) => { ... };
- 唯一锚点：起点字符串是两空格开头的那一整行 let customerOrderDueEventInFlight = false;（全文唯一），其后紧邻 const processCustomerOrderDueEvent = async (trigger) => {；块终点为其闭括号分号行，下一条紧邻 const cycleSyncAccess = {。实施时用起止字符串定位 + 长度/字节/行数验证，不数括号。
- 不搬：customerOrderScheduler 创建及初始 observeSync（576–588）、cycle-step-runtime-line.mjs、scheduler 的 retry/health/time 计算、autoSubmitCustomerOrders 本体、recordCycleError、runCycleStep 状态机。不改任何调度间隔、重试、时间规则、请求参数/顺序、错误归类、日志文案、默认值。

## 必须原样保留的语义（characterization 锁定）

1. 异步入口 async(trigger)：先 if (inFlight || !isCustomerOrderGenerationDuringWaitEnabled()) return;。inFlight 为 true 时不得调用 isEnabled 或任何后续依赖。
2. 用当前 syncValue 调 getCustomerOrderTimeContext 一次、getCustomerOrderNextGenTimeMs 一次；调用 customerOrderScheduler.observeSync({ nextGenTimeMs: Number.isFinite(currentNextGenTimeMs) ? currentNextGenTimeMs : null, nextGenTimeInvalid: Number.isNaN(currentNextGenTimeMs), nowMs: timeContext.nowMs })。
3. before = customerOrderScheduler.snapshot()。若 before.nextGenTimeMs == null || before.awaitingNextGenTime 立即 return。松散 null 判断与 truthy 语义不得改。
4. dueInMs = customerOrderScheduler.dueInMs({ actionTime: timeContext, nowMs: timeContext.nowMs, clockSource: timeContext.clockSource, timeTrusted: timeContext.timeTrusted, allowInitialGeneration: false })。若 dueInMs > 0 || dueInMs === Infinity 立即 return。NaN、负数、0 按旧行为继续（不得趁机修正）；Infinity 只比较正无穷。
5. 旗标只在通过全部门控后、进入 try 前设 inFlight = true。首条日志、submit、同步赋值、第二条日志都在 try 内，finally 无条件置 false。早期 return 不触碰旗标。不能把旗标提前到门控前，否则改变重入行为。
6. 第一条 console.log(JSON.stringify({...})) 全部字段/顺序不变，customerOrderScheduler: before 是门控时同一 snapshot 对象，含 trigger/dueInMs/timeContext 字段。
7. await autoSubmitCustomerOrders(ws, gsToken, syncValue, cycle, teamOrderRuntime, { ...options, flowerNames, customerOrderScheduler, recordCycleError }, automationState)：同步值是调用时当前值；实参、options 展开及覆盖优先级不变，单次 await，无重试/超时/catch。
8. 处理后同步赋值等价旧语义 syncValue = processed?.syncValue || syncValue：truthy 的 processed.syncValue 写回；falsy（含 0、空串）回退到 await 返回后的当前同步。不得写成 ??，不得先判 processed 真值。
9. 第二条日志的 actionCount: processed?.actionCount || 0、两个 generation 字段、latencyMetricBasis、customerOrderScheduler 原样。customerOrderScheduler.snapshot() 在原 handler 被分别调用 4 次（两 generation 各1、latency 1、尾部1），不得缓存合并，保留调用次数和顺序。
10. submit 拒绝、setSyncValue 抛错、任一 console.log 抛错：不吞、不转换；finally 仍复位 inFlight；原错交给 runCycleStep 的 due catch，由它照旧记 customerOrderSchedulerEventError。handler 自身成功也返回 undefined。
11. 完成或抛错后 inFlight 为 false，后续合法调用可再次运行；并发或重入期间第二次调用立即返回 undefined 且无依赖副作用。

## 最小接口与状态归属

新模块无 import、无顶层可变状态，只导出：

    export function createCustomerOrderDueEventHandler({
      ws, gsToken, cycle, options, flowerNames,
      teamOrderRuntime, customerOrderScheduler,
      recordCycleError, automationState,
      getSyncValue, setSyncValue,
      isCustomerOrderGenerationDuringWaitEnabled,
      getCustomerOrderTimeContext,
      getCustomerOrderNextGenTimeMs,
      autoSubmitCustomerOrders,
    }) {
      let customerOrderDueEventInFlight = false; // 控制器实例私有，每轮新实例
      const processCustomerOrderDueEvent = async (trigger) => {
        // 原 handler 本体；syncValue 的读取改 getSyncValue，赋值改 setSyncValue
      };
      return { processCustomerOrderDueEvent };
    }

15 项显式入参均为 handler 原闭包直接使用的引用：ws, gsToken, cycle, options, flowerNames, teamOrderRuntime, customerOrderScheduler, recordCycleError, automationState, getSyncValue, setSyncValue 加四个可替换业务函数。不传 moduleHealth/loopMeasurements/runCycleStep（handler 不碰）。Number、JSON、Infinity、console 是内置，不注入。

- 实例状态只有每轮创建一次的私有布尔 inFlight。不进 automationState、不做模块单例、不跨轮复用。
- 不新增 inFlight 查询 getter 或可写 API；不导出 helper。外部不能改锁。
- syncValue 所有权仍归主循环，复用 Phase2A 已有 cycleSyncAccess.getSyncValue/setSyncValue，无第二状态副本。scheduler、teamOrderRuntime、automationState 等仍归主循环，控制器仅借用引用。
- 主循环把现有 cycleSyncAccess 的两个原方法传入。createCycleStepRuntime 的 processCustomerOrderDueEvent dep 改为新控制器返回的同名函数，其余 6 个 deps 不变。

## 初始化顺序（必须处理，不能靠 TDZ 侥幸）

当前顺序：recordCycleError 593 → 被搬块 598–666 → cycleSyncAccess 667–670 → createCycleStepRuntime 671–679 → createScheduledCycleStepRunner 680–683 → refreshCycleState 684–688 → teamOrderRuntime 689–690 → singleSampleValidation 691–692 → 首次 await refreshCycleState 694。旧 handler 是闭包能引用后声明的 teamOrderRuntime；新工厂按值传参不可在它初始化前创建。

建议只调整声明顺序，不动任何实际业务调用：
1. 删除 598–666 被搬块；
2. 保留 cycleSyncAccess；只把现有 `const teamOrderRuntime = ...` 两行（原文不变）移到新建闭包工厂之前、仍在首次 await 之前。`singleSampleValidation` 原文和位置保持/跟随在原工厂区之后（在 `refreshCycleState` 别名之后、首次 await 之前）；
3. 依次创建：新 due handler 工厂（传 teamOrderRuntime 等 15 项）→ 原 createCycleStepRuntime（process deps 指向新 handler）→ createScheduledCycleStepRunner → refreshCycleState → 原 singleSampleValidation；
4. 首次 await refreshCycleState("cycleRefreshStartError", ...) 及以后全部不变。

createTeamOrderSessionRuntime 有读配置/文件/可能写日志的构造副作用，不能挪到更早的新阶段；只让它相对原本无副作用的闭包工厂先求值。实施需用事件/日志顺序对照确认构造副作用时间未变；若不能证明或见任何变化，停下报 lead，不自行改用 lazy getter 或改变行为。

## 另轮获准后的主文件差异

- 在 cycle-step-runtime-line.mjs import 邻接处加 import { createCustomerOrderDueEventHandler } from "./customer-order-due-event-line.mjs";。
- 删除 598–666 的 69 行整块（handler 与 let inFlight 都从主文件消失；grep customerOrderDueEventInFlight 在 main 应为 0）。
- 在 teamOrderRuntime 及 singleSampleValidation 后、原 runtime 工厂所在阶段，创建新 due handler 并解构出同名 processCustomerOrderDueEvent，再创建其余闭包工厂。
- cycle-step-runtime-line.mjs 不改；refreshCycleState、12 个 runCycleStep 调用点、85 导出、所有日志/错误/默认无改动。
- merge-pkg.mjs 登记新模块 1 条；只允许新模块、新测试、主文件、必要 package-green、progress 变化。

允许差异闭集：新模块头注释/工厂壳/参数列表；把自由变量 syncValue 改成 get/set 调用（每次旧读取位置仍读取、唯一赋值处仍赋值）；主文件删除该块、加一行 import、重排纯闭包工厂声明位置。其余业务 token、日志、错误、返回值、调用顺序不允许改。函数对象 .name/stack/闭包身份不同不算业务差异。

## 表征测试矩阵（新 work/customer-order-due-event-line.test.mjs，预计18–22项）

全部用可记录调用顺序的 fake：sync holder + get/set 计数、isEnabled、getTimeContext、getNextGenTimeMs、scheduler（observeSync/snapshot/dueInMs）、submit、console.log 捕获。

1. disabled：isEnabled false → 无 getter/scheduler/snapshot/submit/log，返回 undefined。
2. 已 inFlight：首调 pending submit 期间第二调即使 enabled 也立即 undefined，且不调用 isEnabled/getter/scheduler/submit，无新日志。
3. 首调成功或拒绝后再次调用可真正执行（finally 复位）；连续正常调用第二次允许。
4. 门控前 observeSync 的精确入参：timeContext.nowMs、有限/NaN/null 的 next 值分别映射 nextGenTimeMs 与 nextGenTimeInvalid；调用顺序准确。
5. before.nextGenTimeMs == null（null 与 undefined）立即return；awaitingNextGenTime true 立即return：不调用 dueInMs、无旗标/日志/submit。
6. dueInMs 正数、Infinity 立即return；0、负数、NaN 继续（原本行为）；dueInMs 入参逐字段含 actionTime 同对象、nowMs、clockSource、timeTrusted、allowInitialGeneration:false。
7. happy path 全序：getTimeContext→getNextGen→observeSync→snapshot(before)→dueInMs→log1→submit→setter→snapshot×4→log2；初始 gate 的 getter 次数也断言（2次）。
8. event 日志所有字段及 before 同对象；handled 日志 actionCount fallback 与 metrics 字段来自各次 snapshot。
9. processed.syncValue truthy → setter 恰传该值一次；不回退读当前同步作为赋值来源。
10. processed 为 undefined/null、或 syncValue 为 falsy（0、空串）→ 在 submit 中把 holder 改到 S3，await 返回后 setter 必须收到 S3（不是 submit 前捕获值，不用 ??）。
11. processed.syncValue 为奇怪 primitive（如数字/字符串）时原样赋给 setter（原语义不校验同步形状）；可选边界。
12. submit 同步抛错/异步拒绝 → 原错误冒泡，无 setter/第二条日志，finally复位后下一次可执行。
13. submit 成功但 setter 抛错 → 错误冒泡，无第二条日志，finally复位后可重试。
14. console.log 第一条抛错 → submit 未调用、复位、原错传播；第二条抛错 → setter已发生、原错传播、复位；不得吞错。
15. snapshot 调用次数与身份：带状态 fake 每次 snapshot 返回不同对象，确认 before 时1次，handled阶段再加4次一一取用未缓存。
16. 旗标仍是单个布尔、原样 finally 复位，不改成计数/异步锁库。门控依赖（如 isEnabled/dueInMs）中同步重入 handler 时旗标尚未设，旧代码允许嵌套；测试只锁定照搬旧单布尔语义（含内层先结束会复位等 quirks），不提前“修好”或加深度计数。
17. 设旗标后 submit/log/setter 抛错才复位；早期 return 不改变 inFlight 状态。
18. submit.options 是 {...options, flowerNames, customerOrderScheduler, recordCycleError} 新对象，字段引用正确，原 options 未被改；automationState 原引用。
19. 多次调用日志累计、无隐式 retry/额外 submit；trigger 原值只用于日志。

旧 oracle 差分（runtime/tmp 一次性，不提交）：从 golden 旧原文装配旧 closure（独立 let syncValue 与 inFlight）+ 新 controller，同一 fake 依赖分别运行。覆盖 enabled × 初始 inflight × before 各种状态 × dueInMs(-1,0,NaN,Infinity,5) × nextFinite/NaN/Infinity × processed 各种形状 × submit/log/setter 抛错 × 快照状态变化；异步场景含 pending 时重入、成功/失败后重试、log/setter抛出后重试。比较返回异常标签、getter/setter 计数、observe/snapshot/due/submit 的实参与调用次序、解析后的两类日志、最终 sync、调用后 inFlight 恢复。目标至少100场景 mismatches=0；任何差异停止并报告，不改 oracle 迁就实现。

## 固定回归集合（实施轮必须重新实跑真实基线）

建议固定 11 文件：新 customer-order-due-event-line.test.mjs + 3 守卫 dryrun-source-bundle、dryrun-callsite-arity、system-package-plan + cycle-step-runtime-line.test.mjs + 6 现有行为 inspect-garden-cycle.customer-order-due、heartbeat-customer-orders、customer-order-generation、customer-order-art-and-reward、loop-measurements、runtime-context-and-error-classes。

保存实际 TAP：文件数、总项数、pass名单、fail名单、退出码搬前/搬后完全相同；既有失败如实保留、不得新增，不降断言。另做 node --check、_missing2、npm run typecheck 致命0、npm run check、git diff --check、merge-pkg 登记。核对85导出、runCycleStep调用点、日志 step 名及摘要计数未变。

## 实机只读核验（不主动新增业务请求；重启须另批）

- 当前运行中 worker 仍是旧代码，且从 01:47 起同一进程等待跨日实机。本设计不授权也不进行重启/信号/启停；继续等当前进程也不能验证未加载代码。
- 实施并合并后若要加载新代码，必须由 lead 另行审批并安排安全切换/重启；不得自动 kill/restart，不跑 once。
- 获准加载后只被动读现有日志/已有产物：让测试号按既有设置自然运行，绝不人工制造升级、订单、登录或请求。记录加载前 customerOrderDueEvent / Handled 次数与已有请求计数；等自然到期（仅当原设置 enabled 且 scheduler 本来到期）。
- 核对：自然事件只触发一次 submit/既有请求，无额外重试或重复触发；执行期间无第二条并发 due event 日志；处理后 actionCount/generation/latency metrics 字段与旧自然事件一致；对应周期 summary cycleErrors 不出现新增 customerOrderSchedulerEventError，moduleHealth 无新增异常。跨日自然周期结束后仍正常。
- 若没有自然 due 事件或设置关闭：明确报“未实机观察到”，不得催单/改设置/发请求凑数。若发现异常/重复提交：立即停用并回滚 golden（由 lead 审批），保留脱敏日志计数。无新增请求预算。

## 回滚、分阶段与风险

- 本轮到 plan 为止。批准后：先 golden/SHA+固定集实际基线→新单测红→模块绿→旧oracle差分0→主文件临时检查/原子替换接线→固定集数量与名单一致→门禁→lead复核。任一步失败恢复golden、移除新模块/测试/登记/进度，不改测试掩盖。
- 风险最高的是初始化顺序（teamOrderRuntime 提前相对纯工厂）、inFlight 时机、同步赋值求值顺序、snapshot调用次数、异常后finally。必须按上述矩阵全部锁定；不能保持完全等价就停止并另立行为改造，不在Phase2B里改周期调度。
- 真实网络延迟下的异步交错只由确定性 fake+oracle 模拟，未实证；Phase2B 属等价迁移非修bug，合并且获批加载后至少观察一次自然due才可称实机验证，当前明确未验证。
- 实施轮需重新取得真实固定集数字，不能拿 Phase2A 的历史数字代替。
