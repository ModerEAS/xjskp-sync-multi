# 阶段一（拆分 + 依赖注入）批次历史 — `AGENTS.md` §18.14–§18.22 附件

> 2026-12-15 从 `AGENTS.md` **原样**移出（AGENTS.md 贴近 64KB 工作区指令预算），内容未删改。
> 「18 条硬规矩」速查索引与「水车临期清桶窗口」一句话摘要留在 AGENTS.md「18.14–18.22 分批历史」一节。
> **其他文档里写的「AGENTS.md §18.14 ~ §18.22」现在都对应本文件的 §18.14 ~ §18.22。**
> 相关：`docs/specs/2026-12-09-dryrun-state-di/{spec,progress,notes}.md`、`docs/specs/2026-12-09-project-slim-modules/{progress,known-red-baseline}.md`、
> `docs/specs/2026-12-09-project-slim-modules/waterwheel-red-root-cause.md`。
>
> 注：§18.19b 末尾「遗留：另有 9 个测试文件没固定窗口」已在 2026-12-15 阶段二加固（10 文件 / 27 处，见 known-red-baseline.md）。

## 18.14 DI-1：模块级状态依赖注入化第一批（2026-12-09）

### 做了什么

详见 docs/specs/2026-12-09-dryrun-state-di/progress.md 的 18.14 批（逐字差异表 / 读数 / 负向探针都在那里，这里只留判据与教训，避免 AGENTS.md 超出工作区指令预算）。

### 三份产物

| 文件 | 行数 | 作用 |
| --- | ---: | --- |
| `work/automation-state.mjs` | 30 | 只导出 `createAutomationState()` 工厂，**不创建实例** |
| `work/benefit-box-line.mjs` | 113 | `autoReceiveBenefitBox` 整体搬出，多收一个 `state` 参数 |
| `work/benefit-box-line.test.mjs` | 142 | 6 条专项用例 |

主文件 8979 → **8893 行**（−86）。

### 三条硬规矩（后续 DI-2 到 DI-6 都照这个来）

1. **工厂模块不创建实例** —— 实例只在主文件模块求值期创建一次。
   这样「主文件被 `?cache-bust` 成多份 ⇒ 每份各有一份状态」的语义不变，不会重踩 §18.12 那个坑。
2. **`state` 参数一律不给默认值** —— 漏传必须当场 `TypeError`。
   给默认值会静默新建一份，冷却/去重/限次全部失效 ⇒ 请求风暴。
3. **函数体除「取 state 那一行」外逐字不变** —— 本批实测差异行数 = 1（只有签名行）。

### 命名改了：`cycleState` → `automationState`

主文件第 6981 行本来就有 `refreshCycleState`（作用是「刷新同步数据」，被调用 10 次），
与最初起的 `cycleState` 只差一个词、语义完全无关。改名前只有 3 处引用，趁早改掉；
模块随之改为 `automation-state.mjs`、工厂改为 `createAutomationState()`。

### 读数

详见 docs/specs/2026-12-09-dryrun-state-di/progress.md 的 18.14 批（逐字差异表 / 读数 / 负向探针都在那里，这里只留判据与教训，避免 AGENTS.md 超出工作区指令预算）。

### 状态清单进度

DI-1 完成 **1 / 20** 个状态（`benefitBoxFailureUntil`）。
被它绑住的函数 `autoReceiveBenefitBox`(96) 已搬出主文件。
剩 19 个状态、约 6100 行，按 spec §5 的 DI-2 到 DI-6 继续。

### 踩坑记录

1. **写文件五步违规两次，已自查纠正**：第一版 `cycle-state.mjs` 与测试文件直接写进了 `work/`，
   没走「临时文件 → `node --check` → 断言行数 → rename」。发现后删掉重做，最终全部走五步。
2. **测试夹具响应形状错**：`requestSync` 内部的 `washResponse` 读的是协议原始形状 `{ v, d, m }`，
   不是 `{ value, dsName }`。写成后者 ⇒ 同步包不更新 ⇒ 同一轮反复领宝箱 ⇒ 3 条用例红。详见 `notes.md` §2。

## 18.15 DI-2：状态依赖注入化第二批（2026-12-09）

本批**分两次写盘**：先把里程碑那条线的状态搬完、跑完验收，再搬每日任务那条线、跑完验收。

### 做了什么

详见 docs/specs/2026-12-09-dryrun-state-di/progress.md 的 18.15 批（逐字差异表 / 读数 / 负向探针都在那里，这里只留判据与教训，避免 AGENTS.md 超出工作区指令预算）。

### 新加的第 4 条硬规矩：写回型状态不能解构

DI-1 里 `benefitBoxFailureUntil` 只被 Map 的方法读写，所以 `const { x } = state;` 安全。
但 `dailyTaskEnterAttemptAtMs` 是个数字，函数里有 `dailyTaskEnterAttemptAtMs = now;` 这种**整体赋值**。
一旦解构成 `const`，这行就变成「给常量赋值」⇒ 运行期 TypeError。

**规矩**：搬状态前先问「函数里会不会整体赋值这个字段」。

- 不会（只调 Map/Set 的方法）⇒ 解构，差异行数 = 1；
- 会 ⇒ 保留 `state.x` 全路径，读和写各改一行，差异行数 = 4。

两种都仍然满足「只改取状态的方式、不改逻辑」。本批 `autoHandleDailyTasks` 实测差异 **4 行**：
签名 1 行 + 新增 `const { dailyTaskFailureUntil } = state;` 1 行 + 读写各 1 行；其余 157 行逐字节相同。

### 同一次调用里互相配合的状态必须一起搬

`dailyTaskEnterAttemptAtMs`（进面板节流，5 分钟）与 `dailyTaskFailureUntil`（动作失败冷却，10 分钟）
在同一次调用里配合：进面板 → 面板内动作失败写冷却 → 下一轮冷却挡动作、时间戳挡重复进入。
只搬一半，另一半就成了主文件里的孤儿全局变量。因此两者一起进同一份 state，
并单独写了一条用例证明「同一次调用把两个字段都写进同一个状态对象」。

### 读数

详见 docs/specs/2026-12-09-dryrun-state-di/progress.md 的 18.15 批（逐字差异表 / 读数 / 负向探针都在那里，这里只留判据与教训，避免 AGENTS.md 超出工作区指令预算）。

### 状态清单进度

本批搬走 **3 个**状态：`orderMilestoneFailureUntil`、`dailyTaskEnterAttemptAtMs`、`dailyTaskFailureUntil`。
DI-1 搬走 1 个，**合计 4 / 20**。

被搬出的函数累计 **3 个**：`autoReceiveBenefitBox`(96) + `autoReceiveOrderMilestones`(134) + `autoHandleDailyTasks`(161) = 391 行。
剩 16 个状态，继续按 spec §5 的 DI-3 到 DI-6 推进。

### 踩坑记录

1. **生成 import 块时写了不存在的名字**：误把 `orderMilestoneRefreshLocalClaims` 加进主文件 import，
   而实际 exports 只有 `autoReceiveOrderMilestones` 与 `applyOrderMilestoneLocalClaims`（后者只被搬出的函数内部使用）。
   已删该行（行数因此差 1，从 8738 修正为 8737）。
2. **`spanOf` 不能用来找 import 行**：`ORDER_MILESTONE_FAILURE_COOLDOWN_MS` 是 import 名字、不是顶层声明，
   `spanOf` 命中 0 次直接抛错。改成按整行字面量做唯一锚点。
3. **既有测试的调用点需要补 state 实参**：里程碑那条线被 4 个既有用例调用，且其中一对用例（失败→第二轮）
  必须**共用同一份 state** 才能验证冷却，不能各造一份。已改成先 `const milestoneState = createAutomationState();` 再连续传两次。

## 18.16 DI-3：状态依赖注入化第三批（2026-12-09）

本批**分三次写盘**：邮件线 →（签到线 + 视频订单 line B）→（等级奖励 + 周活跃 + 花艺达档），
每次写完都各自跑完验收再动下一批。

### 做了什么

详见 docs/specs/2026-12-09-dryrun-state-di/progress.md 的 18.16 批（逐字差异表 / 读数 / 负向探针都在那里，这里只留判据与教训，避免 AGENTS.md 超出工作区指令预算）。

### 第 5 条硬规矩：状态按「在函数里怎么被用」分五类

| 在函数里的用法 | 取用方式 | 差异行数 |
| --- | --- | ---: |
| 只调它的方法 | `const { x } = state;` | 1 |
| 只调方法的**普通对象**（方法用闭包，不用 `this`） | 同样可以解构 | 2 |
| 整只透传给下游（`tracker: XXX`） | 解构成局部量再传，或直接 `state.x`（等价） | 4 |
| 被**整体赋值**（`x = now;`） | 必须全路径 `state.x` | 4 |
| **`.value` 盒子** | 保留盒子，写 `state.x.value` | 3 |

**关键判据是「方法体里有没有 `this`」，不是「有没有方法」。**
本项目五个工厂全是闭包式，都没有 `this`，所以都能解构。

### 第 6 条硬规矩：取状态必须放在 `try` 外面

四个薄壳（签到 / 等级奖励 / 周活跃 / 花艺达档）**整个函数体包在 `try/catch` 里**，catch 里只打日志并 `return null`。
如果把取状态写在 `runXxxRound({ here })` 的实参里，漏传 state 的 `TypeError` 会被自己的 catch 吞掉，
表现为「每周期记一条失败日志、返回 null」的静默空转 —— 正是第 2 条硬规矩要防的情况。

**规矩**：凡是整个函数体在 try 里的搬迁目标，`const ... = state.xxx;` 一律挪到 `try {` 之前。
求值顺序不变（都在第一次请求之前），只是把「读状态」移出 catch 的保护范围。

### 读数

详见 docs/specs/2026-12-09-dryrun-state-di/progress.md 的 18.16 批（逐字差异表 / 读数 / 负向探针都在那里，这里只留判据与教训，避免 AGENTS.md 超出工作区指令预算）。

### 状态清单进度

DI-1（1）+ DI-2（3）+ DI-3（6）= **10 / 20** 个状态。
被搬出的函数累计 **9 个、629 行**。剩 10 个状态、约 5500 行，DI-4 起进入大块头批次。

### 踩坑记录

1. **类型门禁抓到模板变量名错**：三个测试文件用同一模板批量生成，「两份状态互不共享」那条用例的断言
   写成 `state.xxx` 而该作用域里只有 `first` / `second`。`node --check` 全过（语法没问题），
   类型门禁一次性报 5 处 `TS2304`。**模板生成的文件必须等类型门禁，语法检查抓不到名字错。**
2. **`Get-Content` 的行数与 node 的 `split` 行数不一致**（前者丢尾部空行），核对行数一律用 node。
3. **删导入块要连它的说明注释一起删**：dryrun 里每个 `import` 块上方常有 2–4 行说明该业务域的注释，
   只删 import 会留下孤儿注释。本批按「整块连注释删」处理，并在脚本里用起止锚点双断言。

## 18.17 DI-4a：状态依赖注入化第四批（第一批）（2026-12-09）

DI-4 拆三批（4a → 4b → 4c，按依赖顺序）。本批是 4a：先出共享底座 `logOrderStatusParsed`。

### 做了什么

详见 docs/specs/2026-12-09-dryrun-state-di/progress.md 的 18.17 批（逐字差异表 / 读数 / 负向探针都在那里，这里只留判据与教训，避免 AGENTS.md 超出工作区指令预算）。

### 过渡别名（lead 批的方案 A）

`runHistory` 还有一个读者 `writeStatusDocuments`（1629 行）要到 DI-6 才搬，那里有 8 处直接读它。
为把 churn 压到 0，主文件保留**一行过渡别名**：

```js
// 🔴 DI-4 过渡别名，DI-6 搬 writeStatusDocuments 时必须删
const runHistory = automationState.runHistory;
```

**为什么安全**：两边都是 `const`，结构上不可能被重新赋值；别名指向的仍是同一只对象，
所以「两份历史」这个风险实际不存在。搜索「DI-4 过渡」可定位，`work/run-history-state.test.mjs`
与 `work/dryrun-callsite-arity.test.mjs` 各有一条断言守着（同引用 + 只此一处绑定）。

### 第 7 条硬规矩：搬迁要配一条「调用点实参个数」的源码断言

类型门禁只守「名字找不找得到」，**不守参数个数**。DI 化每个函数都多收一个 `state`，
漏补实参时 JS 不报错（多余参数被忽略、缺的变 `undefined`），而有的调用点包在 try/catch 里，
错误会被吞成「记一条日志、返回 null」—— 静默空转。

本批新增 `work/dryrun-callsite-arity.test.mjs`（**先写、先让它红、再改代码变绿**）：

| 断言 | 口径 |
| --- | --- |
| 指定函数的调用点实参个数 | 写死名字的那种，本批用 `logOrderStatusParsed` = 12 处 × 3 实参 |
| 自维护口径 | 扫全量源码里「最后一个形参正好是 `state` 且无默认值」的函数，要求其**每个调用点实参个数 == 形参个数** |
| 历史只一处绑定 | 闭包里 `createRunHistory` 只调用 1 次，且 `runHistory` 只有一处 `= automationState.runHistory` |
| 过渡标记 | 「DI-4 过渡」恰好 1 处，且紧挨别名行 |

自维护那条会在 DI-4b、4c 搬函数时**自动**把新函数纳入检查，不用改测试。

### 本批两条实测教训（都已复现取证）

1. **类型门禁抓不到「模块里有声明但忘了 `export`」**。本批就踩了：新模块漏 `export `，门禁报「致命 0」。
   探针分离出两种情形：导入一个**根本不存在**的名字会被报 `TS2305`；导入一个**有声明但没 export** 的名字不报。
   ⇒ **搬迁后至少跑一个会真正 import 主文件的测试**，`node --check` 和类型门禁都不够。
2. **补实参时要注意「尾随逗号」风格的多行调用**。`option,\n    );` 这种写法下往 `)` 前硬插 `, x` 会得到 `    , x);` → 语法错。
   正确做法：`)` 前若是「逗号 + 换行 + 缩进」，就新增一行 `      x,`（本批 12 处里有 1 处属于这种）。

### 读数

详见 docs/specs/2026-12-09-dryrun-state-di/progress.md 的 18.17 批（逐字差异表 / 读数 / 负向探针都在那里，这里只留判据与教训，避免 AGENTS.md 超出工作区指令预算）。

### 状态清单进度

DI-1（1）+ DI-2（3）+ DI-3（6）+ DI-4a（1）= **11 / 20**。被搬出的函数累计 **14 个、约 1035 行**。

## 18.18 DI-4b：状态依赖注入化第四批（第二批）（2026-12-09）

DI-4 按依赖拆三批（4a → 4b → 4c）。本批是 4b：特价 / 视频订单提交线。

### 做了什么

详见 docs/specs/2026-12-09-dryrun-state-di/progress.md 的 18.18 批（逐字差异表 / 读数 / 负向探针都在那里，这里只留判据与教训，避免 AGENTS.md 超出工作区指令预算）。

### 第 8 条硬规矩：state 插在「能让调用点改动最少」的位置，不一定要在末尾

前几批 state 一律加在形参末尾。本批的 helper isVideoActionCoolingDown(action, nowMs = Date.now())
有默认值尾参，两个调用点又都在同一个被搬走的函数体内 —— 把 state 插到**中间**（action, state, nowMs），
调用点只需各加一个 state 实参；若放末尾则要改成 (action, nowMs, state) 并调换实参顺序，改动面更大且容易错。

**代价**：自维护的 arity 口径要求「尾参字面是 state」才检查，插在中间的函数不在口径内 ⇒ **必须单独写用例**。
本批为它写了 5 条冷却用例（含「漏传即 TypeError」）。

### 第 9 条硬规矩：称「已覆盖」必须做负向取证

「自维护口径会自动纳入新函数」——这句话不能只靠读代码推理。
做法：临时把新调用点的 state 实参删掉 → 跑断言 → **必须红且报出函数名与个数** → 还原 → 必须绿。
本批实测 [{"name":"autoSubmitSpecialOrders","expected":8,"actual":7}]，成本 30 秒。

### 读数

详见 docs/specs/2026-12-09-dryrun-state-di/progress.md 的 18.18 批（逐字差异表 / 读数 / 负向探针都在那里，这里只留判据与教训，避免 AGENTS.md 超出工作区指令预算）。

### 本批踩坑

1. **「全量」必须带 glob 和文件数**。一度拿 runtime/tmp/testlist.txt（265 个文件、2203 条用例）当「全量」，
   跑出 33 红差点误报回归。真正的基线口径是 work/inspect-garden-cycle.*.test.mjs（**59 个文件 / 225 条用例**）。
2. **删死导入会踩到「源码断言」**。本批删的 6 个死导入没踩到，但全项目范围里发现 DI-3 删掉的
   level-reward-state.mjs 导入块正被 work/level-reward-state.test.mjs:447 断言着，已红了一天没人发现
   （该文件不在任何一批的标准读数集合里）。**以后删死导入前，先 grep 测试目录有没有该名字的字面量。**
3. **doc 里的行号锚点会漂移**。recon 写「2146–2501」，开工时实际是 1998–2353。定位一律用唯一字符串锚点现算。

## 18.19 DI-4c：状态依赖注入化第四批（第三批）（2026-12-09）

DI-4 三批收尾。本批是 4c：顾客订单线，**单函数 806 行，是本系列最大的一块**。

### 做了什么

详见 docs/specs/2026-12-09-dryrun-state-di/progress.md 的 18.19 批（逐字差异表 / 读数 / 负向探针都在那里，这里只留判据与教训，避免 AGENTS.md 超出工作区指令预算）。

### 第 10 条硬规矩：注释里不要写「标识符紧跟左括号」

源码断言的扫描对象是**字符串**，不是 AST。本批在模块头注释里写了 `扫描器看到的是 customerOrderProcessor(`，
arity 用例把它当成一次真调用去配对括号 ⇒ 直接抛「括号没配对」。
**规矩**：注释/文档字符串里提到函数时，别把左括号紧跟名字写上去（写「`xxx 的调用处`」）。

### 第 11 条硬规矩：`state` 放末尾还是中间，看「哪个方向能让检查自动生效」

| 情形 | 选择 | 原因 |
| --- | --- | --- |
| 尾参是带默认值的老参数（如 `nowMs = Date.now()`）、调用点少 | 插**中间**（DI-4b） | 调用点只需各加一个实参，不必调换顺序；代价是自维护口径盖不住，**必须单写用例** |
| 尾参是 `options = {}`、调用点分散（本批 4 处） | 放**末尾**（DI-4c） | 自维护口径自动覆盖（实测形参 7 / 调用点 3 / 实参 [7,7,7]），只需为「先取引用再调用」的间接点补一条断言 |

### 第 12 条硬规矩：自维护口径盖不住「先取引用再调用」

`waitWithOnlineHeartTick` 里是 `options.customerOrderProcessor || autoSubmitCustomerOrders` 取引用，
后面调的是 `customerOrderProcessor(...)`。扫描器按被搬函数名找调用点 ⇒ 这一处它看不见。
**规矩**：搬迁前先 grep 一遍「函数名被赋值给某个局部变量的地方」，凡有「取引用」的，都要单独写一条断言守它，
并做负向取证（删实参 → 必须红），否则就是「以为覆盖了其实没有」。

### 读数

详见 docs/specs/2026-12-09-dryrun-state-di/progress.md 的 18.19 批（逐字差异表 / 读数 / 负向探针都在那里，这里只留判据与教训，避免 AGENTS.md 超出工作区指令预算）。

### 本批踩坑

1. **单引号 import 骗过自制扫描器**：`import { … } from './game-protocol-gateway.mjs';` 是单引号，
   我的解析器只认双引号 ⇒ 漏了 `requestSync`。`node --check` 全过，**类型门禁一枪打中**。见 notes §20。
2. **注释里的左括号**（见第 10 条）。
3. **「间接调用点」漏补实参不会报错**：多传/少传 JS 都不管，只有当该函数体里用到 `state` 时才会 `TypeError`；
   若那一段包在 try 里就会被吞。所以靠断言，不靠运行。

## 18.19b 水车收桶用例红的根因与修复（2026-12-09）

一条挂了半晚、把「失败个数」这个信号搞失灵的既有红，已查明根因并修掉。

### 根因：测试依赖墙上时钟，不是代码问题

产品每天 **22:30–24:00** 有「临期清桶窗口」（判定在 `work/garden-action-time.mjs` 的
`getWaterwheelMidnightFlushState`）—— 桶到零点就清零，临睡前不领就白扔，所以这段时间强制领取。
这是产品**有意为之**的行为，不能改。

问题在测试：窗口打开时，每轮收桶上限会被顶到 60
（`inspect-garden-dryrun.mjs` 里那句 `Math.max(getWaterwheelMaxReceivesPerCycle(), 60)`），
于是用例自己设的 `WATERWHEEL_MAX_RECEIVES_PER_CYCLE=1` **失效**，发出第 2 次收桶请求，
第 171 行「恰好 1 次」的断言就失败。

⇒ **本地时间过 22:30 就必红，之前必绿。** 这就是「上午 18 条、晚上 19 条」的全部原因：
DI-1（20:10）、DI-2（20:50）、DI-3（21:31）三次读数都在 22:30 前；
DI-4a（23:04）、DI-4b（23:28）都在 22:30 后。**和依赖注入一点关系都没有。**
该逻辑自 `b4e2d75`（2026-12-04）就存在，此前从未被触发。

### 更正两条记错的结论

1. **失败断言认错了行**：是**第 171 行「收桶请求恰好 1 次」**（`2 !== 1`），
   **不是** `storedBucketCount`（第 174、179 行都通过）。
2. **「全量跑绿、验收集跑红 = 跑法不同」也不成立**：本文件 4 条用例名字全以 `runGardenCycle` 开头，
   带不带筛选做的事**完全一样**，结构上不可能有差异。那次观测只是两次测量**跨了 22:30**。

### 修复：补 1 行，不删断言

同一个文件**第 3 条用例早就修过同一件事**（设了 `WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES: "0"`，
注释写着「若不关窗口，用例在 22:30 之后必然失败」），**第 2 条用例漏了这行**。
本次按同口径补上，**只加 6 行（5 行说明 + 1 行开关），没删改任何断言**。

**这条断言恰恰是 §18.3「发过了就不要再发一次」的守门断言，绝不能删、不能放宽。**
要修的是让断言回到正确前提（关掉那个跟真实时钟挂钩的窗口），不是把检查拆掉。

### 取证

| 检查 | 结果 |
| --- | --- |
| 修复后真实时钟（23:5x，窗口内） | **4 / 0 全绿** |
| 反向取证：删掉那行 | 立刻 **3 / 1** 并报 `2 !== 1`；加回 → 4 / 0 |
| 独立复核：环境变量 `WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES=0` | 加了 4 / 0；不加 3 / 1 |
| **验收集** | 恢复 **154 / 136 / 18**，红名与原来逐条一致 |

⇒ **验收集的 fail 数量重新可以作为回归信号**，不必再只靠逐条比红名。

### 遗留

另有 **9 个测试文件**也开了水车自动领取、引用 `gs.waterwheel.recv`，但都没固定这个窗口
（`water-baseline`、`water-lazysync`、`waterwheel-video`、`waterwheel-water-authority`、
`water-authority-snapshot`、`water-and-wait-errors`、`heartbeat-and-water`、
`gateway-sync-and-runtime-guards`、`heartbeat-status-refresh`）。
今晚两次全量读数没红，说明目前没被触发，但**理论上 22:30–24:00 都可能变成隐性时钟敏感红**，
已并入阶段二欠账第 1 项。

完整取证（含假时钟对照表 F1–F6）见
`docs/specs/2026-12-09-project-slim-modules/waterwheel-red-root-cause.md`。

## 18.20 DI-5：状态依赖注入化第五批（2026-12-10）

本批是 DI 系列第一块「跨轮存活、用来限流去重」的缓存 —— 搬错的后果是**去重失效 ⇒ 重复领奖 ⇒ 请求风暴**，
比前几批严重。同时搬走全项目单函数第二大的 `autoReceiveWaterwheelBuckets`（602 行）。

### 做了什么

详见 docs/specs/2026-12-09-dryrun-state-di/progress.md 的 18.20 批（逐字差异表 / 读数 / 负向探针都在那里，这里只留判据与教训，避免 AGENTS.md 超出工作区指令预算）。

### 第 13 条硬规矩：多行调用末尾是右大括号而不是逗号时，实参补在**对象闭合之后**

`claimConfiguredVideoShares` 的调用是多行选项对象写法（对象里三行、最后一行是右大括号加右圆括号加逗号）。
我第一版把 `automationState,` 插在 `syncValue,` 之后、右大括号之前 —— 结果它变成了**选项对象的属性**，
函数根本没收到第 5 个实参。**arity 断言当场报**「expected 5 actual 4」。正确写法是「右大括号 + 逗号 + automationState + 右圆括号」。

**判据**：往多行调用补实参前，先看它的右圆括号前面是逗号还是右大括号。
前者按「尾随逗号」新增一行；后者必须在 **对象闭合之后** 补。

### 第 14 条硬规矩：`state` 形参名必须**字面**叫 `state`，否则自维护口径静默漏检

自维护 arity 口径的判据是「最后一个形参的字面文本正好是 `state`」。
我一度把 `claimFreeGiftbagsOnce` 的形参写成 `enterState`（想跟函数体内的同名局部变量区分）——
那个函数就**悄悄不在检查范围内**了，而且测试是绿的。
**规矩**：搬迁后必须复核一次「本批搬的每个主函数是否都出现在自维护口径的覆盖清单里」，不能用「测试绿了」代替。
（本次是复核发现的，已改回 `state` 形参；局部变量保留 `enterState`，两者在不同作用域层级，不冲突。）

### 第 15 条硬规矩：两条路径共用一份缓存 —— 调用链要画出来，还必须有反证用例

`videoShareClaimCache` 是「一条数据、两条路径共用」：
- A 路径 = `claimConfiguredVideoShares`（按账号设置逐入口领）
- A+ 路径 = `autoReceiveWaterwheelBuckets`（水车领桶之前先领）

两条都把同一份 `state` 透传给 `claimVideoShareWithThrottle`（它是唯一真发 `gs.usr.share` 的入口）。
**只证明「第一条领过之后第二条被挡」还不够** —— 那也可能是巧合。
必须**再写一条反证**：「两条路径若各拿一份 state，就会真的发两次请求」。
本批实测：换掉一个 `state` 后，第一条用例立刻变红 ⇒ 证明它不是空断言。

### 读数

详见 docs/specs/2026-12-09-dryrun-state-di/progress.md 的 18.20 批（逐字差异表 / 读数 / 负向探针都在那里，这里只留判据与教训，避免 AGENTS.md 超出工作区指令预算）。

### 本批踩坑

1. **`read` 的行数与 `split` 差 1**：按 `read` 返回的数组拼回文件会把末尾换行丢掉，行数少 1。**规矩：行数断言一律用 node 的 split。**
2. **把 `automationState` 当成选项属性**（见第 13 条）。
3. **`state` 形参改名导致静默漏检**（见第 14 条）。

## 18.21 DI-6：状态依赖注入化第六批（2026-12-10，DI 系列收尾）

本批搬走 DI 系列最后 5 个状态，并搬出全项目单函数最大的 `writeStatusDocuments`（1629 行）。
搬完后主文件只剩「周期编排 + 状态宿主」，阶段一的拆分目标达成。

### 做了什么

| 内容 | 类型 | 行数 | 落在哪 | 逐字差异 |
| --- | --- | ---: | --- | ---: |
| `statusDocumentContextCache` | `Map` | — | `automation-state.mjs`（66 → **76** 行） | 新增字段 |
| `activeAutomationModuleHealth` | 对象/null | — | 同上 | 新增字段 |
| `lastGardenArtifactCompletion` | 对象/null | — | 同上 | 新增字段 |
| `lastOnlineHeartTickAttemptAtMs` | `number` | — | 同上 | 新增字段 |
| `lastFmlLandScanAttemptAtMs` | `number` | — | 同上 | 新增字段 |
| `writeStatusDocuments` | 业务函数（最大） | 1629 | `work/status-document-store.mjs`（**1833 行**） | **9 行** |
| `readStatusDocumentContext` | 缓存 helper | 13 | 同上 | **3 行** |
| `rememberStatusDocumentContext` | 缓存 helper | 6 | 同上 | **3 行** |
| `clearStatusDocumentContextCache` | 缓存 helper | 7 | 同上 | **3 行** |
| `readLastActionWaterDropFlow` | 缓存 helper | 11 | 同上 | **4 行** |
| `refreshOnlineState` | 业务函数 | 61 | `work/heartbeat-line.mjs`（**225 行**） | **3 行** |
| `autoHarvestFmlLand` | 业务函数 | 134 | 同上 | **4 行** |
| `printSummary` | 业务函数 | 138 | `work/print-summary-line.mjs`（**172 行**） | **3 行** |

主文件 **5713 → 3643 行**（净减 **2070**）。
状态清单：DI-1(1)+DI-2(3)+DI-3(6)+DI-4a(1)+DI-4b(1)+DI-5(3)+DI-6(5) = **20 / 20**，**状态清单做完**。
被搬出的函数累计 **29 个、约 5253 行**。

### 第 16 条硬规矩：模板字符串里的 `${}` 是代码，源码扫描器不能整段抹掉

生成 import 块时，我的「抹掉字符串」扫描器把整个模板字符串都当字符串抹了，
于是**凡是在模板里被调用的函数**（`escHtml(formatCompletedCount(order))` 这类，状态文档里成百上千处）
都被判成「没用到」⇒ 漏了 9 个 import。`node --check` 全过（语法没问题），**类型门禁一枪打中 11 处 TS2304**。

**规矩**：自己写源码扫描器时，模板字符串里 `${}` 内部是代码，要保留；
更实用的做法是**别用自制扫描器算 import，让类型门禁算** —— 它本来就是把这件事做对的工具。

同时提醒：`${}` 这个写法在 `String.raw` 模板里也会被插值，
用它当注释/文档正文时会出现「Expression expected」这种莫名其妙的语法错。本批踩了 3 次，
解决办法是用 `String.fromCharCode(36)` 拼出 `$`，或者干脆改写成「美元号加左花括号」。

### 第 17 条硬规矩：难点不在「搬」，在「证明产物一字不差」

状态文档是本项目唯一把内部状态渲染成**用户可见文件**的出口（HTML / MD / JSON 三份）。
它「读上一轮、写本轮」，且大量字段是条件渲染 —— 光跑测试绿了，完全可能是「少渲染了一批行、但没人发现」。
所以凡搬「输出物」类代码，验收必须包含**搬前搬后逐字节比对**，做法见
`docs/specs/2026-12-09-dryrun-state-di/notes.md` §24。要点四条：

1. HEAD 版主文件要用 `git show` 导出到 **`work/` 下**（同层才能解析相对 import），跑完即删；
2. **两步序列**（先写一轮、再改上下文写第二轮）—— 只做一轮覆盖不到「读上一轮」的路径；
3. 固定两个非确定输入：进程启动时间（`runHistory`）、输出目录（文档里有绝对路径）；
4. 多场景：普通 / `loop-refresh`（读回）/ 停机 / 空上下文（占位分支）。

### 第 18 条硬规矩：局部变量与 `state` 形参同名会语法错，改名要连 spread 一起查

`writeStatusDocuments` 与 `printSummary` 函数体里本来就有局部变量 `state`（存 `getState(syncValue)` 的返回值），
与新形参同名 ⇒ `Identifier 'state' has already been declared`。已改名为 `gardenSnapshot`（合计 39 处）。

**但改名扫描器漏了 spread 写法**：`...state.recommendation.plantFlower` 里 `state` 前面是点号（spread 的第三个点），
被负向后顾 `(?<![\w$.])` 判定成「属性访问」跳过 ⇒ 搬过去的模块里留着一处指向错误对象，`node --check` 和类型门禁都抓不到，运行期才 `TypeError`。

**规矩**：改名扫描要单独检查 `...x` 展开写法；改完用「把所有可疑 token 列出来人工过一遍」兜底。

### 关于「删过渡别名」那次断言修改（唯一一次）

DI-4a 在主文件留了一行过渡别名 + 一行 `DI-4 过渡` 标记，并写死「DI-6 搬 `writeStatusDocuments` 时删」。
本批正是那个场景：别名与标记**全部删除**，两条断言相应从「恰好 1 处」改成「恰好 0 处」，
并把「主文件里 `runHistory` 顶层绑定数」从 1 改成 0、新增「从注入 state 解构 `runHistory` 恰好 3 处」。
**理由是 DI-4a 就写死的收尾条件，不是为了让测试变绿。**

### 读数

- 导入主文件的 15 个测试文件：**144 / 144 / 0**
- 订单线 35 文件：**224 / 209 / 15**，红名逐条一致、顺序一致
- 验收集 59 文件：`154 / 136 / 18`，18 条红名逐条一致、顺序一致
- 全量 59 文件：`225 / 198 / 27`，27 条红名逐条一致、顺序一致
- **状态文档逐字节比对：四场景 × 两步 × 三份产物全部一致**
- DI 全部专项 **94 / 94**；新增 DI-6 专项 **5 / 5**；调用点断言 **6 / 6**；打包/基线/契约 **28 / 28**
- 类型门禁 致命 **0**；`node --check` 9 / 9；对外导出仍 **50 个**；无循环依赖
- 反向对照：三个新模块移出 → 15 / 15 → 3 个装载失败 → 15 / 15
- 三个负向探针（含 1 个专打「自维护口径盖不住的间接点」）全部按预期变红后还原

### 本批踩坑

1. **模板字符串 `${}` 被抹掉导致漏 import**（第 16 条）。
2. **spread 写法漏改名**（第 18 条）。
3. **`assert.rejects` 包同步函数 = 假红**：同步抛出的错会直接逃出断言函数，
   红的原因是「断言用错」不是「代码错」。判据是被测函数是不是 async。
4. **PowerShell 变量展开失败会让 `node --test` 变成「全项目跑」**：空变量不报错，只是静默退化成无参，
   本批一度跑出 2545 条用例、172 红，差点误报回归。**跑固定清单一律用 node 脚本 `spawnSync` 传数组。**
5. **历史读数文件可能是 UTF-16LE**（PowerShell 重定向产物）：按 UTF-8 读会让 `^not ok ` 一条都匹配不上，
   基线红名算成 0 ⇒ 误判「全是新增」。读之前先数前 4000 字节里 0x00 的个数探编码。

### 阶段一结论

主文件 **11245 → 3643 行（−67.6%）**。剩下的是「周期编排（`runGardenCycle` 约 1300 行）+ 状态宿主与接线」。
**改任一业务功能不需要打开主文件** —— 阶段一的目标达成，后续按 §18.12b 进入阶段二（清理拆分欠账）。

## 18.22 P2 补拆：阶段一收尾后补搬 4 项业务（2026-12-15）

阶段一收尾后 lead 巡检发现：主文件里还剩 4 项**业务代码**没搬（不属于「周期编排」也不属于「状态宿主」）。
本批只搬家 + 按 DI 规矩补 state 实参，不改逻辑、不改默认值、**未改 `automation-state.mjs`、未新增状态字段**。

| 项 | 内容 | 新模块 | 行数 | 逐字差异 |
| --- | --- | --- | ---: | ---: |
| ① | `autoHandleCyclicNote` + `runCyclicNoteTaskHandler` | `work/cyclic-note-line.mjs` | 360 | 5 |
| ② | `autoUpgradeFlowers` | `work/flower-upgrade-line.mjs` | 93 | 2 |
| ③ | `logPlantSelectionParsed` | `work/plant-selection-log.mjs` | 95 | 1 |
| ④ | `mainInternal` 三个一次性命令（orders-status / plant-one / plant-empty\|plant-all-empty） | `work/cli-command-line.mjs` | 185 | 2（另 131 行相同） |

主文件 **3643 → 3067 行**（−576）；对外导出仍 **50 个**；`automation-state.mjs` 仍 76 行、未改。

### 新踩的坑

1. **改完逻辑再抄回去会漏改名**：④ 的 `runOrdersStatusCommand` 里 2 处 `automationState` 忘改 `state`，
   `node --check` 全过，类型门禁一次报 2 处 TS2304。**规矩不变：每批收尾类型门禁排第一个。**
2. **PowerShell 会把空字符串参数吃掉**：`node runner.mjs list out "" baseline` 里 `""` 被丢弃，
   位置参数整体左移，pattern 变成基线文件路径 —— 测试照跑、数字全绿，其实跑的是错的东西。
   **规矩：可选参数用 `-` 这类占位符，不用空串；看到数字先核对口径（文件数、pattern 是否生效）。**
3. **④ 类「一次性命令」没有既有测试**：不能只靠「测试绿」，必须做「搬前搬后逐行比对 + 假 ws 冒烟」。
   本批比对：orders 10 行里 8 行逐字相同、仅 2 处 `automationState`→`state`；plant-one 50/50、plant-empty 73/73 逐行相同；
   再用假 ws 跑 22 项检查（请求序列、参数、报错文案、`plantBatch` 失败逐块 fallback、`NO_PLANT_FALLBACK=1` 直接报错、无空地零请求）全过。

### 读数

- 订单线 35 文件：**224 / 209 / 15**（红名与顺序逐条一致）
- 验收集 59 文件：**154 / 136 / 18**（同上）
- 全量 59 文件：**225 / 198 / 27**（同上）
- 相关专项 18 文件：**114 / 111 / 3**，3 条红均在基线红名单内；打包/源码包 4 文件 **24 / 24**
- 类型门禁 致命 **0**；`node --check` 9 / 9；导出 **50**；`merge-pkg` 自动补 4 个新模块
- 反向对照：4 个新模块逐个移出 → 均 `ERR_MODULE_NOT_FOUND` 装载失败 → 复原 **29 / 29**
- arity 自维护口径自动纳入 `autoHandleCyclicNote`、`runCyclicNoteTaskHandler`、`autoUpgradeFlowers`、`runOrdersStatusCommand`；
  两个种植命令尾参是 `options`（不自动纳入），调用点 5 实参已人工核对 + 冒烟覆盖

### 无关改动说明

巡检时工作树里混着 530.0.16 游戏包升级 / 空串兼容修复的改动，**不是本批做的**；随后由别的作业以
`83f4f13`、`4866c4c`、`a72193c` 提交，本批未 revert、未触碰。
