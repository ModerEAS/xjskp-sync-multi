# 计算与执行分层、请求可记录性核查（2026-12-25）

- 性质：只读代码审计，未修改业务代码、未发起实机或网络请求。
- 代码快照：`main` 分支，收尾时 HEAD `134bae2`（2026-12-25 22:24:17 +08:00）。子代理历史扫描起点是 `181ea86`（22:13:04）；两提交之间 `work/action-executor.mjs`、`work/request-queue.mjs`、`work/cycle-reward-steps.mjs`、`work/automation-state.mjs`、`work/status-document-store.mjs`、`work/inspect-garden-dryrun.mjs`、`work/game-protocol-gateway.mjs` 均无差异。
- 配套方案：[plan.md](./plan.md)。

## 一、直接结论

1. **一半记忆是对的**：项目确实有“计划函数算清单 → 统一动作执行器发请求并收尾”的写法，文档把这叫“纯函数内核 + 命令式外壳”，也建了统一请求队列和动作流水账。
2. **不是 Redux**：没有单一 store、reducer、dispatch/subscribe、不可变更新；设计文档还把 Redux 形态明确列为“不做”。动作只是普通数据清单（指令），不是交给 reducer 的 Redux action。
3. **不是全项目都落成这个模式**：统一动作执行器只接了 7 个业务域（4 个领取域 + 3 个自发送域）；奖励段 12 步里还有 5 步没接，奖励段之外的种植、水车、订单、商店、培育、分享等仍各自发请求。12-16 文档完成后再没有新增迁移。
4. **“所有发送请求的执行行为都可记录”不成立**：动作流水账只记进入执行器的 7 个域的成功/普通失败，且只在内存里；没走执行器的请求、已迁移域自己补发的进入/刷新请求，以及被跳过、致命错误、经验保护拦下的动作都不进动作流水。请求队列另有请求级技术记录，但它也只覆盖 `main` 激活上下文里经 `requestSync`/`rawRequest` 发出的请求，不是全量审计账本。

## 二、模式核查：确实有分层，但不是 Redux，纯度也有折扣

### 2.1 设计口径与代码形态

- `docs/specs/2026-12-16-architecture-decoupling/spec.md:7` 记录口径为“算的只算 → 动作清单；做的只有一处”；同文件 `:22` 明确非目标包括单一 store / 不可变状态 / 观察者或事件总线。
- `work/action-executor.mjs` 的 `runActions`（`:110`）收一批普通对象，由注入的 `claim` 回调逐条 `await request(...)`（`:238`）；成功/失败都原位改 tracker、合并回包、调钩子。`runActionLoop`（`:203`）是同类动态版本，每步现问 `nextAction()`。`kind` 仅写入流水账元数据（`:63-76`），不按 kind 分支，更不是 reducer。
- 状态是显式传入的**可变状态袋**：`work/automation-state.mjs:61` 起的 `createAutomationState` 里有多组 Map/Set/tracker，`:85` 新建 `actionLedger`；`work/sign-line.mjs:33,39,43` 从 state 取 tracker/ledger 下传。全仓没有 Redux 依赖或 `createStore`/`reducer`/`dispatch` 实现。
- 已实现的是“快照 → 计划 → 动作清单 → 命令式执行 → 写回显式状态”，接近“函数式核心 + 命令式外壳”，不是状态不可变的 Redux。

### 2.2 “纯函数”并非都严格纯

- 全仓非测试源码有 25 个 `plan*`/`decide*` 计划类导出（23 个文件，静态检索口径）。较纯的例子：`work/material-shop-state.mjs:17` 的 `planMaterialShopPurchases(rows, goldCount)` 只依赖入参。
- 但有的“计划函数”依赖外部环境和盘：`work/collection-state.mjs:12-15` 的 `planCollectionClaims` 注释写“纯函数”，却在未传 config 时调用 `loadCollectionConfig`；`work/collection-config.mjs:133-153` 会做 `fs.existsSync`/`fs.readFileSync` 并写模块级缓存。
- 不少计划函数以 `Date.now()` 为默认值或直接读环境/配置（例如 `work/sign-claim.mjs:172-198` 的 `planSignClaimActions` 默认 `nowMs = Date.now()`、复用了入参对象引用）；也有只做判定的 only-gate 函数直接发请求（见 §3.3）。所以是“尽量把判定抽成计划函数”，不是严格的全量纯函数层。

### 2.3 规格里的统一收尾只落地了一部分

- 12-16 规格写的 `describe`、`refreshAfter`、`onAfterSuccess` 在 `work/action-executor.mjs` 里 0 命中。执行器只给 `onSuccess`/`onFailure` 钩子；成功后额外刷新仍由各域手写，且这些刷新不入动作流水（如 `work/sign-line.mjs:51-56`）。
- “统一动作日志”只有规则和测试样例：`work/system/action-log-rules.mjs:44,53` 定义了 `actionExecuted`/`actionFailed`，但生产代码没有发出这两个 step 的位置。已迁移域仍由钩子手写旧 step（例如 `work/benefit-box-line.mjs:73-94`、`work/sign-claim.mjs:331-353`）。

## 三、覆盖范围：只迁移了 7 个域，不是全部请求

### 3.1 已接统一执行器的 7 个域

| 业务域（feature） | 计划/执行入口 | 是否传 `state.actionLedger` | 域内仍未入动作流水的请求 |
| --- | --- | --- | --- |
| 每日签到 `dailySign` | `work/sign-claim.mjs:315`（由 `work/sign-line.mjs:31-44` 调用） | 是 | 成功后 `refreshLazySync`（`work/sign-line.mjs:51-56`） |
| 每日任务 `dailyTask` | `work/daily-task-line.mjs:104,122`（`runActionLoop`） | 是 | 进入面板的请求（`:64`）、进入后/成功后补拉（`:81,162`） |
| 福利宝箱 `benefitBox` | `work/benefit-box-line.mjs:44,54`（`runActionLoop`） | 是 | 成功后补拉（`:83`，经 `work/automation-sync-refresh.mjs:23`） |
| 等级奖励 `levelReward` | `work/level-reward-state.mjs:171-180`（由 `work/level-reward-line.mjs:34` 调用） | 是 | 本次未逐条盘点；其异常未走致命上抛，致命错误当普通失败入账并进冷却 |
| 花艺达档 `collection` | `work/collection-state.mjs:166-180`（由 `work/collection-line.mjs:34` 调用） | 是 | `skipReason` 跳过项不入账；异常同样未上抛 |
| 周活跃额外奖励 `taskExtra` | `work/task-extra-state.mjs:227-237`（由 `work/task-extra-line.mjs:36` 调用） | 是 | 两阶段之间有前置请求；本表只确认执行器入账点 |
| 订单里程碑 `orderMilestone` | `work/order-milestone-line.mjs:254,287`（`runActionLoop`） | 是 | 特殊订单补拉（`:207`，经 `work/garden-special-order-refresh.mjs:19`） |

- 以上 7 个域就是全部生产 `runActions`/`runActionLoop` 调用点：`runActions` 4 处、`runActionLoop` 3 处。
- 12-16 文档自己的边界：`docs/specs/2026-12-16-architecture-decoupling/tasks.md:19-20` 记录 `act-yz-call` 是单发请求、不迁；`:35-38` 后续项仍未完成。批次 1–5 的打勾只对应上述试点，并非全量迁移。

### 3.2 奖励段 12 步只覆盖 7 步

- `work/cycle-reward-steps.mjs:15-28` 的 12 步顺序是：`mainTask`、`dailyTask`、`benefitBox`、`dailySign`、`levelReward`、`collection`、`taskExtra`、`mailClaim`、`yzCallDaily`、`orderMilestone`、`cyclicStory`、`cyclicNote`。
- 未进动作执行器的 5 步：**主线任务 `mainTask`、邮件领取 `mailClaim`、每日一签活动 `yzCallDaily`、循环剧情 `cyclicStory`、循环便签 `cyclicNote`**。其中 `work/act-yz-call-line.mjs:136` 的 `autoClaimYzCallDaily` 有自己的内存/磁盘账本，不写 `actionLedger`。
- 显式步骤表只是奖励段试点：`work/inspect-garden-dryrun.mjs:2609` 是唯一调用点，其他区段（种植、浇水、订单、商店、培育等）没有统一成这张表。

### 3.3 其余仍在执行器外直接起发的例子

- 领取/活动类：`work/mail-line.mjs:61,149`（邮件）、`work/garden-pearl-line.mjs`（珍珠，7 处，如 `:85,154,167,193,233,249,319`）、`work/customer-order-line.mjs:306`、`work/garden-palace-order-line.mjs:33,118,223`、`work/garden-material-shop-line.mjs:87,129,217`、`work/garden-land-plant-line.mjs`（10 处）、`work/garden-share-reward-line.mjs:84,127,178`、`work/garden-waterwheel-state.mjs:59,91`、`work/waterwheel-bucket-line.mjs:329,374`、`work/heartbeat-line.mjs:50,132,184` 等。
- 计划与执行仍混在 only-gate/一次性入口里：`work/sign-claim-gate.mjs:442`、`work/roadgrow-claim-gate.mjs:564`、`work/roadgrow-box-gate.mjs:426`、`work/roadgrow-box60-gate.mjs:427`、`work/roadgrow-only-gate.mjs:398` 等直接 `requestSync`，且不写 `actionLedger`。
- 静态检索口径（含定义、注释、包装，**不是实际请求次数**）：`work/**/*.mjs` 非测试/非 fixture 中 `requestSync(` 73 行、41 文件；`rawRequest(` 14 行、7 文件；注入式 `await request(` 19 行、18 文件。量级足以说明分散面，且不能把这些数字当成“业务域个数”。

### 3.4 没有继续迁移的证据

- 子代理 `drift-auditor` 检查到阶段三文档最后提交 `c6a4b45`（2026-12-16 22:24）；其后到 `181ea86` 的 96 个提交没有碰该规格目录，`work/action-executor.mjs`、`work/request-queue.mjs`、`work/cycle-reward-steps.mjs`、`work/system/action-log-rules.mjs` 自 12-17 起 0 提交。
- 12-23 的新进展只在既有队列之外加隔离门/发放判定，没有新增 `runActions`/`runActionLoop` 接线的业务域。相关记录是 `docs/specs/2026-12-23-resource-maximization/sign-claim-gate-progress.md:37`（明确不碰执行器）、`benefit-box-gate-progress.md:29,52`。

## 四、网络请求统一性：统一队列存在，但不是“所有外发”都过它

### 4.1 真正统一的请求路径

- `work/game-protocol-gateway.mjs:19-28`：`requestSync` 先取当前激活的队列，有队列就走 `queue.send`；没有激活或不在 `main` 上下文就直接走 `requestSyncNowRaw`/`requestSyncNow`。`rawRequest`（`:46-52`）同理只是强制 raw。
- 唯一激活点：`work/inspect-garden-dryrun.mjs:2968-2980` 的 `main()` 创建一条队列，用 `runWithRequestQueue` 包住 `mainInternal`；其 `send` 落到 `requestSyncNow`/`requestSyncNowRaw`（`:2971-2978`）。每轮循环 `beginCycle()`（`:3464`，由 `drift-auditor` 核对）。
- `work/request-queue.mjs:39-136` 用 Promise 链串行发送，按需最小间隔/单轮预算；但 `minIntervalMs`、`maxRequestsPerCycle` 默认都是 0（`:41-42`、`:175-180`），**默认不限速、不限量**，主要作用是统一调度与计数，不是天然的安全阀。
- 因此可以说：**`main` 运行上下文中通过 `requestSync`/`rawRequest` 起发的业务 WS 请求，会经过这条统一队列**；但这个范围不等于所有网络发送。

### 4.2 不走这条队列的外发与直发

- 一次性 CLI 命令直接 `ws.request`：`work/cli-command-line.mjs:36,75,82,143,148,159`（6 处）。
- 连接/重连直接发登录协议：`work/game-ws-session-line.mjs:54,61`。
- 启动阶段平台 HTTP：`work/automation-http-client.mjs:25,36,63` 用 `fetch`，从 `work/inspect-garden-dryrun.mjs` 启动登录/取服流程调用，不过 Action 队列。
- 静态配置同步是一套独立的流程：`work/sync-static-config-download.mjs:244,249` 直接 `ws.request` 做登录/lazySync；`work/sync-static-config-protocol.mjs:177,188,214,232,279` 另有自己的发送。
- 其他独立 `fetch`：`work/derive-babi-credentials.mjs:62,77`、`work/official-game-info.mjs:44,54`、`work/query-official-game-version.mjs:37` 等。本机 UI/127.0.0.1 的 fetch 不计入游戏外发，但也说明“统一网络层”不是字面上的全项目所有网络调用。

### 4.3 统一队列也不等于统一动作记录

- 队列记录是“请求级技术记录”：`work/request-queue.mjs:58,96-104` 对每次经队列发出的任务记 `iface`、`startedAtMs`、`durationMs`、`ok`（失败带 message）；`:125-132` 的快照只取最后 20 条并带计数/接口清单。
- `work/status-document-store.mjs:1482-1494,1608` 把队列快照写进状态 JSON 的 `requestQueue`；队列没激活时写 `null`。这是进程内快照，不是持久审计库，也不包含业务动作键、feature、args 或“为什么会发”。
- 反过来，动作流水也不覆盖直接请求：只有 `state.actionLedger` 那本账能回答“哪个业务动作为什么成功/失败”，而它只接了 7 个域。

## 五、动作流水账与“可记录”的真实边界

### 5.1 它记录了哪些、记多久

- `work/action-executor.mjs:21-52`：`createActionLedger` 是内存数组，默认上限 50 条（满了丢最旧）；注释 `:25` 明写“进程内，不落盘”。`work/automation-state.mjs:85` 在进程启动建一份；没有回填/恢复代码。
- 入账字段（`:63-76`）：`at`、公共 `ledgerContext`（如 cycle/feature）、`ok`、`kind`、`iface`、`args`、`key`；失败另加 `message`。不记回包、耗时、请求计数。
- 全仓只有 4 个入账语句：`runActions` 成功 `:147` / 普通失败 `:156`；`runActionLoop` 成功 `:249` / 普通失败 `:259`。
- `work/status-document-store.mjs:1495-1498` 只把最近 20 条写进状态 JSON 的 `recentActions`（`:1597-1609`）。所以磁盘上最多留最后一次写出的 20 条视图；重启后内存账为空，下次写状态就变空数组，不能当作跨重启审计记录。

### 5.2 明确不入动作流水的执行行为

- 执行器内：`skipReason` 跳过（`work/action-executor.mjs:135-139`）、`shouldRethrow` 致命上抛（`:151,241`）、`isStopError` 经验/停机拦截（`:242`）、`nextAction()=null`/达到上限、`claim` 或计划回调抛错、`onSuccess`/`onFailure` 钩子及钩子里的补拉请求，都不产生动作流水。
- `runActions` 的致命错误处理各域也不一致：签到接了 `shouldRethrow`、任务额外奖励接了 `shouldThrow→shouldRethrow`；花艺达档和等级奖励没接，其 catch 把会话过期/超时等也返回普通失败，于是入账为失败并进 10 分钟冷却。这里只陈述现状，不断言是否刻意保留旧行为。
- `ledger` 在任何调用方都是**可选参数**（`:125,223` 缺省 `null`；`:64` 不传就静默返回）。现有 7 个生产调用方都传了 `state.actionLedger`，但执行器本身不保证每个调用方或未来新域都会记；`action-executor.test.mjs` 的 15 条测试只覆盖 `runActions` 部分场景，`runActionLoop` 没有 ledger 用例，7 个业务域测试对 `actionLedger` 也 0 断言。

### 5.3 三层记录不要混为一谈

| 机制 | 覆盖什么 | 是否持久 | 不能回答什么 |
| --- | --- | --- | --- |
| 动作流水 `state.actionLedger` → 状态文档 `recentActions` | 7 个已迁移域中经执行器发出的成功/普通失败动作 | 进程内存 50 条；状态 JSON 最后一次输出 20 条，不回填 | 其余域的请求；跳过/致命/拦截/钩子补发；全量发送次数与耗时 |
| 请求队列 `requestQueue` 快照 | `main` 激活上下文内经 `requestSync`/`rawRequest` 的已发出任务，成功/失败、耗时、接口名 | 进程内 records；状态 JSON 最后一次输出 lastRecords 20 条 | 直发/启动/CLI/静态配置同步；动作语义（feature/key/args）；跨启动历史 |
| 操作日志（`runtime/logs` 下运行日志） | 各域自己 `console.log` 写出的既有 step；系统有轮转/脱敏与规则解析 | 有日志轮转，属于另一种文件记录 | 统一完整审计：`actionExecuted/actionFailed` 没有生产发射点，各域仍手写旧 step，不能保证每次请求都有日志 |

- 另外，`order-milestone` 新增的本地防重账本（`work/order-milestone-ledger.mjs`，见 `work/order-milestone-line.mjs:3`）和 `yzCallDailyLedger` 之类的磁盘/内存账本，是防重复发送或额度账本，不是统一动作流水，不能当作“执行行为被记录”的证据。

## 六、验证与审计边界

- 本次主线实跑（Node 测试均为本地、无真实网络）：
  - `node --test --test-reporter=dot work/action-executor.test.mjs work/request-queue.test.mjs` → exit 0，25 个通过点。
  - `node --test --test-reporter=dot work/system-action-log.test.mjs work/status-document-state.test.mjs work/request-queue-activation.test.mjs` → exit 0，43 个通过点。
- 子代理独立复跑读数供交叉核对：`action-executor.test.mjs` 15/15、`request-queue.test` + `request-queue-activation.test` 18/18、`system-action-log.test.mjs` 28/28、`status-document-state.test.mjs` 7/7。测试只能证明这些用例锁住了当前行为，不能证明全量路径；`runActionLoop` 流水、7 域实际写账、重启清空等均无专门断言。
- 未跑全量回归，未做真机或任何真实发送，未读取 `runtime/` 下的账号实值，不需要测试号或请求预算（0 次）。
- 局限：调用的计数是静态 grep，含定义/注释/包装，且部分回调是依赖注入的 `request(...)`，运输路径审计没有逐个追完全部装配；但已逐条复核的直发入口和 7 个域外大量 `requestSync` 调用足以否定“所有请求都统一且可记录”。结论以本次代码快照为限。

## 八、未覆盖项的新旧来源（2026-12-25 追问补充）

- 以 12-16 Batch 5 提交 `c6a4b45` 为基线、当前 HEAD `134bae2` 对照：当前带 `requestSync(` 的 41 个顶层非测试文件中，33 个基线已存在；其中 19 个业务模块当时就已直接发请求且至今未迁入执行器。不是“没覆盖的都是新加的”，旧账占多数。
- 同时，12-16 后新增的 34 个业务模块里，至少 17 个带发送路径且未接 `runActions`/`runActionLoop`/`actionLedger`（如培育领取/开始/分享奖励、各 `*-only-gate`/`*-gate`、`vip-timing-line`）。所以新功能里也确有未接入的。
- 详细名单、命令口径与局限见同目录 [git-history.md](./git-history.md)。

## 七、下一步（只给建议，本次不改）

- 向别人介绍现状时，准确说法是：“有统一动作执行器和请求队列，目前覆盖 7 个动作域；不是 Redux，也没做到所有请求都可记录。”
- 若想把“所有发送请求的执行行为可记录”变成事实，先立项决定优先级：补齐请求级/动作级观测，还是继续把剩余域迁入统一执行器。无论选哪条，都应先写规格和验收，不能把试点覆盖说成全量；不能用空壳的 `actionExecuted/actionFailed` 规则打勾代替生产接线。