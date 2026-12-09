# DI-4 只读侦察报告

日期：2026-12-09　状态：**只读侦察，未改任何业务代码**（本轮不写 dryrun，等 lead 确认）

> 本文所有行号、行数、引用计数都是对当前 `work/inspect-garden-dryrun.mjs`（**8231 行**）实测所得。
> 凡是「我认为」的地方都单独标出，不与实测混写。

---

## 0. 先纠正一处前提（重要）

lead 交办时说「`runHistory` 有落盘」。**实测它没有「落盘读回」这回事**，请先确认这个理解：

| 问题 | 实测结论 | 证据 |
| --- | --- | --- |
| 进程启动时会从磁盘读回历史吗 | **不会** | `createRunHistory` 只接受 `{ now }`，构造体里只有 `new Date()` 与两个空数组 |
| 那「落盘」指什么 | **写出去**：整只历史被塞进状态文档（JSON/HTML/MD） | `work/order-status-document.mjs:76` 的 `runHistory: options.runHistory`；dryrun 4845/4856/4970/5161/5163/5209/5210/5337 把它渲染成「本次启动记录」表格 |
| `createRunHistory` 被调用几次 | **全仓唯一 1 次**，dryrun 第 709 行 | 全仓 grep：只出现在 import 行与第 709 行 |
| `runHistory` 会被整体重新赋值吗 | **不会** | 全仓 15 处引用全是属性读写或整体透传，没有 `runHistory = ...` |

**所以「重启后行为」= 每次进程启动都是空历史 + 新的启动时间。** 搬迁不改变这一点（§2.2 详细说）。

---

## 1. 完整清单

### 1.1 本批两个状态

| 状态 | 形状 | 定义位置 | 被谁**读** | 被谁**写** |
| --- | --- | --- | --- | --- |
| `videoOrderFailureUntil` | `Map<string, number>`：键 `video:<videoShareId>:<boxId 或 kind>` → 解禁时间戳(ms) | dryrun **2149**（常量 `VIDEO_ORDER_FAILURE_COOLDOWN_MS` 在 2148，值 5 分钟，1 行） | `isVideoActionCoolingDown`（2155–2159，被 `autoSubmitSpecialOrders` 调 2 次：2208、2279） | `autoSubmitSpecialOrders`：成功 2362 `delete`；失败 2449 `set` |
| `runHistory` | 普通对象 `{ startedAt, startedAtText, customerOrderCheckSeq, customerOrderChecks[], customerOrderSubmissions[] }`（两个数组各上限 200 条） | dryrun **709** `const runHistory = createRunHistory();`（工厂在 `work/run-history.mjs`，216 行） | ①`logOrderStatusParsed`（916 透传进日志、958 透传给 `writeOrderStatusDocument`）②`writeStatusDocuments`（5446 透传、4845/4856/4970/5161/5163/5209/5210/5337 渲染） | 只在 `autoSubmitCustomerOrders` 内：`recordCustomerOrderCheck`（3213）、`recordCustomerOrderSubmission`（3322、3381、3660） |

**关键不对称**：`videoOrderFailureUntil` 的读写都在**同一个函数**里；`runHistory` 是**一处写、两处读、读的人在别的函数里**。这是批次切分的主要约束。

### 1.2 连带函数（spec 列的四个 + 实测到的依附 helper）

| 函数 | 行号 | 行数 | 位置参数 | 谁调它 | 它用的同文件声明 | 它用到的模块级状态 |
| --- | --- | ---: | ---: | --- | --- | --- |
| `logOrderStatusParsed(syncValue, context)` | 849–969 | **121** | 2 | 12 处（§1.4） | `compactFlowerOrderStatus`、`runHistory` | `runHistory`（只读透传） |
| `autoSubmitSpecialOrders` | 2161–2501 | **341** | 7 | 6442（`runGardenCycle`） | `logOrderStatusParsed`、`videoOrderFailureUntil`、两个 helper、冷却常量 | `videoOrderFailureUntil` |
| `autoSubmitOrdinaryResidentOrders` | 2541–2764 | **224** | 7 | 2786（周期笔记分发壳）、6457（`runGardenCycle`） | `logOrderStatusParsed`、`getOrdinaryResidentPreflightActions`、`getOrdinaryResidentOrderGateReason` | **无** |
| `autoSubmitCustomerOrders` | 3078–3883 | **806** | 6 | 1788（只取引用不调用）、2829（分发壳）、6247（等待期触发）、6522（`runGardenCycle`） | `logOrderStatusParsed`、`runHistory` | `runHistory`（写） |

依附 helper（跟着所属函数一起搬）：

| helper | 行号 | 行数 | 纯函数 | 备注 |
| --- | --- | ---: | --- | --- |
| `compactFlowerOrderStatus` | 749–773 | 25 | 是 | 只被 `logOrderStatusParsed` 用（928、929） |
| `videoOrderCooldownKey` | 2151–2153 | 3 | 是 | 只被 `autoSubmitSpecialOrders` 用 |
| `isVideoActionCoolingDown` | 2155–2159 | 5 | 是 | 读 `videoOrderFailureUntil`；只被 `autoSubmitSpecialOrders` 用（2208、2279） |
| `getOrdinaryResidentPreflightActions` | 2503–2530 | 28 | 是 | **dryrun 对外导出之一** |
| `getOrdinaryResidentOrderGateReason` | 2532–2539 | 8 | 是 | **还被 `writeStatusDocuments`（4277）用** → 搬走后主文件要 import 回来 |

### 1.3 调用关系图

```
runGardenCycle (6063-7570 编排，不动)
  |- 6442 autoSubmitSpecialOrders ---- 2196/2437/2484 logOrderStatusParsed
  |                                \-- videoOrderFailureUntil（读/写）
  |- 6457 autoSubmitOrdinaryResidentOrders -- 2602/2710 logOrderStatusParsed
  |                                        |- getOrdinaryResidentPreflightActions
  |                                        \-- getOrdinaryResidentOrderGateReason
  |- 6522 autoSubmitCustomerOrders ---- 3158/3346/3404/3460/3785/3860 logOrderStatusParsed
  |                                \-- 3213/3322/3381/3660 recordCustomerOrder*(runHistory, ...)
  \-- 6503 writeStatusDocuments ---- 5446 透传 runHistory
                                   |- 4845/4856/4970/5161/... 渲染 runHistory
                                   \-- 4277 getOrdinaryResidentOrderGateReason

周期笔记分发壳 runCyclicNoteTaskHandler (2766-2832 不动)
  |- 2786 autoSubmitOrdinaryResidentOrders
  \-- 2829 autoSubmitCustomerOrders

mainInternal 的 orders-status 分支 (7837-7848 不动)
  \-- 7843 logOrderStatusParsed（第 12 个调用点）

waitWithOnlineHeartTick (约 1770-2140 不动)
  |- 1788 只取 autoSubmitCustomerOrders 的函数引用
  \-- 6247 autoSubmitCustomerOrders（等待期触发）
```

**结论：`logOrderStatusParsed` 是整个订单线的共享底座**，三个要搬的订单函数都直接依赖它。
它不搬，另外三个就搬不动；它一搬，12 个调用点全要补实参。

### 1.4 `logOrderStatusParsed` 的 12 个调用点

| # | 行号 | 所在函数 | 在 try 内 |
| ---: | ---: | --- | --- |
| 1 | 2196 | `autoSubmitSpecialOrders` | 否 |
| 2 | 2437 | `autoSubmitSpecialOrders` | 否 |
| 3 | 2484 | `autoSubmitSpecialOrders` | 否 |
| 4 | 2602 | `autoSubmitOrdinaryResidentOrders` | 否 |
| 5 | **2710** | `autoSubmitOrdinaryResidentOrders` | **是**（try 2666–2721） |
| 6 | 3158 | `autoSubmitCustomerOrders` | 否 |
| 7 | 3346 | `autoSubmitCustomerOrders` | 否 |
| 8 | 3404 | `autoSubmitCustomerOrders` | 否 |
| 9 | 3460 | `autoSubmitCustomerOrders` | 否 |
| 10 | 3785 | `autoSubmitCustomerOrders` | 否 |
| 11 | 3860 | `autoSubmitCustomerOrders` | 否 |
| 12 | 7843 | `mainInternal`（`orders-status` 分支） | 否 |

**只有第 5 处在 try 内**，而那个 catch（2721–2730）对非致命错误是**吞掉**的（只 rethrow 会话过期/超时/经验保护）。
漏传 state 在那里会变成「提交成功后状态没刷新 + 多一条 failedActions」，是最隐蔽的失败形态。

---

## 2. 耦合关系细说

### 2.1 `videoOrderFailureUntil` —— 低耦合

- 读只经 `isVideoActionCoolingDown`；写只有 `delete`（成功，2362）与 `set`（失败，2449）。
- 键是纯字符串：`video:<videoShareId>:<boxId ?? kind>`。
- **没有任何别的函数碰它**，与 `runHistory` 完全解耦，可以独立搬。

### 2.2 `runHistory` —— 难点在「读的人比写的人晚搬」

「只创建一次」的语义由三件事共同决定，搬家要逐条保持：

1. **谁创建**：dryrun 模块求值期第 709 行，全仓唯一一次 `createRunHistory()`。
2. **创建时机决定什么**：`createRunHistory()` 里 `startedAt = new Date()`，`startedAtText` 会出现在状态文档的
   「脚本启动时间」（4962/5163/5337）。挪进 `createAutomationState()`（第 704 行）后仍是**同一 tick 的模块求值期**，
   `startedAt` 差异在微秒级，状态文档上看不出来。
3. **重启后行为**：见 §0 —— 不落盘读回，每次进程启动重新开始。搬家不改变。

**多份 dryrun（测试 `?cache-bust`）的语义**：改前每份 dryrun 各有自己的 `runHistory`；
改后每份各有自己的 `automationState.runHistory`。**一一对应，语义不变** —— 但这条要写用例守住
（§5.1 用例 2），因为它正是 §18.12「单跑绿、整组红」那个坑的正对面。

**真正的麻烦**：`runHistory` 的两个读者分属两批。
- 读者一 `logOrderStatusParsed`（121 行）在 DI-4 出去；
- 读者二 `writeStatusDocuments`（1629 行）在 **DI-6** 才出去，而它在主文件里有 **8 处**直接读 `runHistory`。

三种解法：

| 方案 | 做法 | churn | 评价 |
| --- | --- | --- | --- |
| **A（推荐）** | `runHistory` 进 `automationState`；主文件留**一行过渡别名** `const runHistory = automationState.runHistory;`，8 处读取不动；DI-6 搬它时删别名 | **0 处调用点** | 风险最低。别名指向同一对象，不可能出现两份历史；DI-6 顺手删掉 |
| B | 现在就给 `writeStatusDocuments` 加 `state` 参数 | 11 个直接调用点 + 3 处 `statusWriter(...)` 间接调用 + 1 处只取引用（1783） | churn 大，且真正搬它的是 DI-6，现在改是提前摊成本 |
| C | `runHistory` 暂不进 state，`logOrderStatusParsed` 收第 3 个参数 `runHistory` | 0 处 | DI-4 状态清单少一格；DI-6 时实参来源又要改一次 → 同一处改两次 |

**我倾向 A**：既保住「单一状态宿主」，又不把 churn 提前摊到 11 个调用点上。过渡别名只需一句注释说明「DI-6 删除」。

---

## 3. 批次切分建议：拆三批（lead 要求至少两批，我建议三批）

### DI-4a：订单状态解析底座 + 普通居民订单（**先做，后两批依赖它**）

| 搬什么 | 行数 |
| --- | ---: |
| `runHistory` → `automationState.runHistory`（主文件留过渡别名） | 1 |
| `compactFlowerOrderStatus` | 25 |
| `logOrderStatusParsed`（+`state` 参数） | 121 |
| 2503–2764 连续块：`getOrdinaryResidentPreflightActions` + `getOrdinaryResidentOrderGateReason` + `autoSubmitOrdinaryResidentOrders` | 262 |

- 新模块：`work/order-status-log.mjs`（≈175）、`work/ordinary-resident-order-line.mjs`（≈300）
- 为什么三件事一起：`logOrderStatusParsed` 是共享底座必须最先搬；`runHistory` 是它唯一依赖的模块级状态必须同批；
  普通居民订单是三个消费者里**最小、且不碰视频冷却**的一个，用它先把「调用点补实参」这条链跑通。

### DI-4b：特价订单（含视频单冷却）

| 搬什么 | 行数 |
| --- | ---: |
| `videoOrderFailureUntil` → `automationState.videoOrderFailureUntil` | 1 |
| 2148–2159 连续块：冷却常量 + `videoOrderCooldownKey` + `isVideoActionCoolingDown` | 9 |
| `autoSubmitSpecialOrders`（+`state` 参数） | 341 |

- 新模块：`work/special-order-submit-line.mjs`（≈395）
- 2146–2501 是**一整段连续 356 行**（注释 + 常量 + 两个 helper + 函数），单段删除，最不容易出错。

### DI-4c：顾客订单

| 搬什么 | 行数 |
| --- | ---: |
| `autoSubmitCustomerOrders`（+`state` 参数） | 806 |

- 新模块：`work/customer-order-line.mjs`（≈845）
- 单函数单域，一段连续 806 行；它是唯一**写** `runHistory` 的函数，本批只多一行 `const { runHistory } = state;`。

### 能不能只要两批

可以（把 4b+4c 合成一批，合计 ≈1200 行），但我不建议：

1. 两个函数分属「特价/视频单」与「顾客订单」两个域（§18.13 判据），合批会让「一批只验一个域」失效；
2. 806 行是项目第三大函数，它自己就该有一次独立验收；
3. 分开搬时每批只需断言一次块边界；合批要断言两次，中间还隔着 570 行。

### 三批的共同纪律（沿用前四批）

每批独立跑完整验收：类型门禁 → `node --check` → 目标测试 → 两套基线红名对照 → 反向对照 → 打包三件套；
每批单独做反向对照（新模块移出 `work/` → 相关用例全红 → 移回全绿）。
单分支、无工作树、不 `git add` / 不 commit / 不 push。

---

## 4. 风险点（本批性质不同：**会发真请求 + 记历史**）

| # | 风险 | 为什么会错 | 验证手段 |
| ---: | --- | --- | --- |
| **R1** | 12 个 `logOrderStatusParsed` 调用点漏补实参 | JS 不检查参数个数；11 处不在 try 内（会抛未捕获 TypeError，好）；**第 5 处（2710）在 try 内且 catch 会吞非致命错误** → 表现成「提交成功后状态没刷新 + 多一条 failedActions」 | ①**类型门禁抓不到参数个数**（只查名字/模块/导出），必须补源码断言（见 §5.4）；②跑既有「普通居民订单提交成功」用例；③`node --check` |
| **R2** | `runHistory` 双轨：一个读 state、一个读模块变量 | 方案 A 用过渡别名保证同对象；但若有人后来把别名改成 `createRunHistory()` 就裂开 | 用例断言「写进状态文档的 `runHistory` 与 `state.runHistory` 同引用」，且条数一致 |
| **R3** | 位置参数错位：三个函数已有 6–7 个位置参数，`state` 加在最后 | 现有调用点里 `teamOrderRuntime` / `recordCycleError` / `options` 三个位置传值各不相同（有 `null`、有 `handlerOptions`）；插错位置会让 `options` 变成 state（或反之），**请求参数可能跟着变** | ①红名对照（新增 0 / 消失 0）；②既有 205 条绿的订单线用例；③定向用例断言正常路径不抛。**改前先把 5 个调用点的实际实参拍照存档** |
| **R4** | **红名单不能当回归信号** | 现有 27 条红里 **14 条**是订单线（顾客生成 4、特价刷新 2、居民提交 3、周期笔记 1、等待期顾客 2、团队检查点 2）——本来就红，改坏了也不会更红 | 真正的安全网是**现在绿的 205 条**订单线用例（§6 实测基线 219/205/14）。每批必须确认这 205 条一条不少 |
| **R5** | 视频冷却键拼法与时机 | 键含 `videoShareId`、`boxId ?? kind`；成功 `delete`、失败 `set(Date.now() + 5min)`。混淆「传入的 nowMs」与「Date.now()」会改冷却窗口 | 用例直接断言键字符串、「失败后 5 分钟内为真、外为假」；毫秒常量不进 state |
| **R6** | 806 行里可能藏着别的模块级依赖 | 已扫描：只有 `logOrderStatusParsed` 与 `runHistory`，但它是项目第三大函数，仍有隐患 | 写盘前先跑类型门禁（第 6 条规矩）；搬完立刻 `node --check`；红名对照 |
| **R7** | 分发壳与等待期的 5 个调用点漏补 state：2786、2829、6442、6457、6522（1788 只取引用，不用改） | 分发壳里 `handlerOptions` 是第 7 个实参，容易把 state 插到它前面 | 源码断言（同 §5.4）：断言这 5 个调用点实参个数 = 改前 +1 |
| **R8** | 导出面：`getOrdinaryResidentPreflightActions` 是 dryrun 对外导出之一 | 搬出去后主文件必须 import 才能继续导出（DI-2 已踩过一次） | 断言对外导出仍 **50 个** |
| **R9** | 状态宿主变胖：`automation-state.mjs` 55 行/10 字段 → 12 字段 | 属阶段三话题 | 见 §7，本轮只记录 |

---

## 5. 要新增哪些用例

### 5.1 `runHistory`（4 条）

| # | 用例 | 断言什么 |
| ---: | --- | --- |
| 1 | 同一份状态两次写入 | 第二次后 `customerOrderSubmissions.length` 比第一次多 1；`customerOrderChecks` 仍受 200 条上限约束（塞 201 条后长度恰为 200） |
| 2 | 两份状态的 `runHistory` 互不共享 | `state1.runHistory !== state2.runHistory`，且两个数组也不同引用（守住「cache-bust 出多份 dryrun 时各有一份历史」） |
| 3 | 状态文档里那只就是 state 里那只 | 调 `logOrderStatusParsed(sync, ctx, state)` 后，写出的状态文档里 `runHistory` 引用等于 `state.runHistory`（证明没有第二份历史） |
| 4 | 漏传 state | `logOrderStatusParsed(sync, ctx, undefined)` 当场 `TypeError`，且**没写出任何状态文档文件** |

### 5.2 `videoOrderFailureUntil`（3 条）

| # | 用例 | 断言什么 |
| ---: | --- | --- |
| 1 | 冷却写入 | 失败一次后 `size === 1`，`isVideoActionCoolingDown(action, state, now)` 为真；`now + 5min - 1` 仍为真 |
| 2 | 冷却过期 / 成功清空 | `now + 5min + 1` 为假；成功路径后 `size === 0` |
| 3 | 键拼法 + 隔离 + 漏传 | `videoOrderCooldownKey({videoShareId:19, boxId:7}) === "video:19:7"`，无 `boxId` 时用 `kind`；两份状态互不共享；漏传 state → `TypeError` 且零请求 |

### 5.3 三条订单线（每批 2 条，共 6 条）

| # | 批次 | 用例 | 断言什么 |
| ---: | --- | --- | --- |
| 1 | 4a | 普通居民订单漏传 state | `TypeError`，`ws.calls.length === 0`（抛在任何请求之前） |
| 2 | 4a | 空同步包零请求 | `{}` + 正常 state → 零请求，`submittedCount === 0` |
| 3 | 4b | 特价订单漏传 state | 同 1 |
| 4 | 4b | 空同步包零请求 | 同 2 |
| 5 | 4c | 顾客订单漏传 state | 同 1 |
| 6 | 4c | 空同步包零请求 | 同 2（顾客订单还有「生成」路径，空包应既不生成也不提交） |

### 5.4 源码断言（1 个测试文件，专门守 R1/R7）

`work/dryrun-callsite-arity.test.mjs`（新建，只读源码）：用 `work/fixtures/dryrun-source-bundle.mjs`
拼出全量源码，断言：

1. 每个 `logOrderStatusParsed(` 调用点都有 **3** 个顶层实参（当前 12 处）；
2. `autoSubmitSpecialOrders(` / `autoSubmitOrdinaryResidentOrders(` / `autoSubmitCustomerOrders(` 的
   5 个调用点实参个数 = **改前 +1**；
3. 主文件对 `runHistory` 的直接引用只剩过渡别名那一行（DI-6 搬走后应归零）。

**为什么必须写**：类型门禁只查「找不到的名字」，JS 不检查参数个数；而 DI-4 最可能出的错恰好是
「漏补一个调用点」和「个数对了但位置错了」。这是本批唯一能自动抓住它的手段。

---

## 6. 行数预估

| 批次 | 搬走函数行数 | 主文件净减 | 主文件落点 | 新模块 |
| --- | ---: | ---: | ---: | --- |
| DI-4a | 25 + 121 + 262 = **408** | ≈ **408**（+2 行 import） | 8231 → **≈7823** | `order-status-log.mjs` ≈175 / `ordinary-resident-order-line.mjs` ≈300 |
| DI-4b | **356**（连续块） | ≈ **354**（+2 行 import） | ≈7823 → **≈7469** | `special-order-submit-line.mjs` ≈395 |
| DI-4c | **806** | ≈ **804**（+1 行 import） | ≈7469 → **≈6665** | `customer-order-line.mjs` ≈845 |
| 合计 | **1570** | ≈ **1566** | 8231 → **≈6665** | 4 个新模块（合计 ≈1715 行） |

与 spec §5 预估的 ≈1498 差 72 行，差异来自 spec 没算进三个 helper（25+3+5+28+8 = 69）与冷却常量（1）。

**搬完后状态清单 12 / 20**（DI-1 的 1 + DI-2 的 3 + DI-3 的 6 + DI-4 的 2）；
被搬出的函数累计 **13 个 / 约 2199 行**。

---

## 7. 顺手登记（**本轮不动手**，按 lead 指示）

1. **`automation-state.mjs` 变胖**：DI-3 结束 55 行/10 字段，DI-4 后 12 字段；全搬完约 20 字段、100+ 行，
   且要 import 六七个 `*-state.mjs` 只为拿工厂。**属阶段三话题**，本轮只登记，不实现、不提方案。
2. **两个改动前就存在的无用导入**：`DEFAULT_MAX_SIGN_CLAIMS_PER_ROUND`、`resolveSignEntryGate`
   （dryrun 里只有 import 行、无任何使用处）。归入**阶段二「拆分欠账」第 6 项（遗留清理）**，本轮不改。
3. **`docs/specs/2026-12-09-request-queue/`** 是 lead 自己写的方案，本轮未读、未改、未引用。

---

## 8. 需要 lead 拍板的两件事

1. **§2.2 三个方案选哪个**：我推荐 A（保留一行过渡别名，DI-6 删除）。若选 B，DI-4a 会多出 15 处调用点改动。
2. **拆几批**：推荐三批（4a/4b/4c）。若坚持两批，就把 4b+4c 合并。

确认后，DI-4a 第一步是「先跑一次类型门禁与两套基线、记下当前读数」，再动代码。
