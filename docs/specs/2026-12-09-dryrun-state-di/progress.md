
## DI-1（最小闭环）：把福利宝箱失败冷却表改成显式传参

日期：2026-12-09　状态：**已实现、已验证、未提交**（等 lead）

### 改了什么

| 项 | 内容 |
| --- | --- |
| 新模块 | `work/automation-state.mjs`（**30 行**）：只导出 `createAutomationState()` 工厂，**不创建实例** |
| 新模块 | `work/benefit-box-line.mjs`（**113 行**）：`autoReceiveBenefitBox` 整体搬出 + 多收一个 `state` 参数 |
| 新测试 | `work/benefit-box-line.test.mjs`（**142 行 / 6 条用例**）：冷却生效、冷却解除、成功清冷却、实例隔离、漏传必炸 |
| 主文件 | `work/inspect-garden-dryrun.mjs`：**8979 → 8893 行**（−86） |
| 打包 | `merge-pkg.mjs` closure +2 / package.json +2；后因改名手工同步为 `automation-state.mjs` |

主文件只动了 4 处（全部唯一字符串锚点）：
1. 删掉 `const benefitBoxFailureUntil = new Map();` + 空行 + `autoReceiveBenefitBox` 整个函数 + 尾空行（**92 行**）；
2. 最后一条 import 后加两行 import（+4 行）：`createAutomationState` 与 `autoReceiveBenefitBox`；
3. 状态区加「实例创建」3 行（空行 + 注释 + `const automationState = createAutomationState();`）；
4. 调用点补实参（行内改，行数不变）：`autoReceiveBenefitBox(ws, gsToken, syncValue, cycle, {}, automationState)`；
5. 删掉主文件已不再使用的 `BENEFIT_BOX_FAILURE_COOLDOWN_MS` import 行（−1 行）。

### 自检项：函数体除「取 state 那一行」外逐字不变

脚本比对结果：**差异行数 = 1**，只有签名行
（`options = {})` → `options = {}, state)`，另加 `export ` 前缀）。
新增的唯一一行是 `const { benefitBoxFailureUntil } = state;`。
**其余 88 行逐字节相同。**

### 命名风险处理（lead 复核时发现）

主文件第 6981 行本来就有 `const refreshCycleState = async (errorStep, currentSyncValue, fn) => runCycleStep(...)`
（作用是「刷新同步数据」，被调用 10 次），与我最初起的 `cycleState` 只差一个词、语义完全无关。

**选择了改名**（不是加注释了事）：
`cycle-state.mjs` → `automation-state.mjs`、`createCycleState()` → `createAutomationState()`、`cycleState` → `automationState`、`CycleState` → `AutomationState`。

理由：改名前只有 3 处引用，DI-2`DI-6 做完会变成几十处；而 `refreshCycleState` 在主文件是 11 处高频名字，越晚改越贵。
改名后复核：旧名精确匹配 **0 处残留**；`refreshCycleState` 仍 **11 处**（1 定义 + 10 调用），未受影响。
两个新文件头部都写了「与 refreshCycleState 无关」的说明。详见 `notes.md` §1。

### 测试读数（全部实测）

| 检查 | 改前 | 改后（含改名后复跑） |
| --- | --- | --- |
| `runGardenCycle` 59 文件 | 154 / 136 / 18 | **154 / 136 / 18**，18 条红名**新增 0、消失 0、顺序完全一致** |
| 全量 59 文件 | 225 / 198 / 27 | **225 / 198 / 27**，27 条红名**新增 0、消失 0、顺序完全一致** |
| 新增专项用例 | — | **6 / 6 全绿** |
| `benefit-box-state` + 新增用例 + `system-action-log` + `runtime-setting-resolvers` | — | **40 / 40** |
| 打包/基线/契约 | — | **17 / 17**（7/7、4/4、6/6） |
| 类型门禁 | — | 致命 **0** / 基线 **0**（改前、改后、收尾各跑一次） |
| `node --check` | — | 4/4 |
| dryrun 对外导出 | 50 | **50**（`autoReceiveBenefitBox` 本来就不是对外导出，不受影响） |

### 反向对照（可复核）

| 步骤 | 命令 | 读数 |
| --- | --- | --- |
| 把 `work/automation-state.mjs` 移出 `work/` | `node --test work/benefit-box-line.test.mjs` | **1 test / 0 pass / 1 fail**（整个文件装载失败 = §18.12「全红是装载问题」） |
| 移回 | 同上 | **6 tests / 6 pass / 0 fail** |

### 6 条专项用例逐条对应 spec §4.2

| 用例 | 断言要点 |
| --- | --- |
| a failed draw writes a cooldown into the injected state | 失败后 `state.benefitBoxFailureUntil` 有 1 条，值 ≥ `Date.now() + 600000 - 1000` |
| a cooldown in the injected state suppresses the next call entirely | 同一 state 立刻再调 ⇒ `ws.calls.length === 0`、`receivedCount === 0` |
| expiring the cooldown lets the next call request again | 把冷却时间改到过去 ⇒ 再调发 1 次请求且领到 |
| a successful draw clears the cooldown it previously recorded | 成功后 `state.benefitBoxFailureUntil.size === 0` |
| two different cycle states do not share any cooldown | 另一个 `createAutomationState()` 看不到上一份的冷却（证明**没被做成模块级单例**） |
| a missing state throws instead of silently creating a fresh one | 传 `undefined` ⇒ 抛 `TypeError`，且**抛在发请求之前**（`ws.calls.length === 0`） |

### 本批踩到的两个坑

1. **写文件流程违规两次，已自查纠正**：第一版 `cycle-state.mjs` 与测试文件我是直接写到 `work/` 的，
   没走「临时文件 → node --check → 断言行数 → rename」五步；发现后立即删掉重做。最终所有落位都走了五步。
2. **测试夹具响应形状错**：`requestSync` 内部 `washResponse` 读的是协议原始形状 `{ v, d, m }`，
   不是 `{ value, dsName }`。第一版用例写成后者 ⇒ 同步包不更新 ⇒ 同一轮反复领宝箱，3 条用例红。
   改成 `{ v: sync }` 后全绿。已写进 `notes.md` §2。

## DI-2（分两次写盘）：居民订单里程碑档位冷却表 + 每日任务两处状态

日期：2026-12-09　状态：**已实现、已验证、未提交**（等 lead）

lead 要求「分两次写盘、一次汇报」：先搬里程碑、跑完验收，再搬每日任务、跑完验收，两份读数分开记。下文按这个顺序。

### 第一次写盘：居民订单里程碑档位冷却表（`orderMilestoneFailureUntil`）

| 项 | 内容 |
| --- | --- |
| 新模块 | `work/order-milestone-line.mjs`（**176 行**）：`applyOrderMilestoneLocalClaims`（纯函数）+ `autoReceiveOrderMilestones`（多收一个 `state` 参数） |
| 状态宿主 | `work/automation-state.mjs` **30 → 32 行**：加 `orderMilestoneFailureUntil: new Map()` |
| 新测试 | `work/order-milestone-line.test.mjs`（**120 行 / 5 条用例**） |
| 既有测试 | `work/inspect-garden-cycle.flower-upgrade-and-order-milestone.test.mjs` **357 → 365 行**：4 处调用补 `state` 实参，**断言一字未改** |
| 主文件 | `work/inspect-garden-dryrun.mjs` **8893 → 8737 行**（−156） |
| 打包 | `merge-pkg.mjs` closure additions(1)：`order-milestone-line.mjs`；package.json added(1) |

主文件只动了 4 处（全部唯一字符串锚点）：

1. 删掉「注释 2 行 + `const orderMilestoneFailureUntil = new Map();` + `applyOrderMilestoneLocalClaims` + `autoReceiveOrderMilestones` + 尾空行」整段（**158 行**）；
2. 删掉已无人使用的 `ORDER_MILESTONE_FAILURE_COOLDOWN_MS` import 行（−1 行）；
3. 里程碑 import 块 3 行（+4 行：`import {` / `  autoReceiveOrderMilestones,` / `} from "./order-milestone-line.mjs";` 与前面空行）；
4. 调用点补实参（行内改，行数不变）：`autoReceiveOrderMilestones(ws, gsToken, syncValue, cycle, {}, automationState)`。

**函数体逐字比对**：`applyOrderMilestoneLocalClaims` **差异 0 行**；`autoReceiveOrderMilestones` **差异 1 行**（只有签名行），新增的唯一一行是 `const { orderMilestoneFailureUntil } = state;`。

### 第二次写盘：每日任务两处状态（`dailyTaskEnterAttemptAtMs` + `dailyTaskFailureUntil`）

| 项 | 内容 |
| --- | --- |
| 新模块 | `work/daily-task-line.mjs`（**188 行**）：`autoHandleDailyTasks` 整体搬出（多收一个 `state` 参数） |
| 状态宿主 | `work/automation-state.mjs` **32 → 36 行**：加 `dailyTaskEnterAttemptAtMs`、`dailyTaskFailureUntil` |
| 新测试 | `work/daily-task-line.test.mjs`（**176 行 / 8 条用例**） |
| 主文件 | `work/inspect-garden-dryrun.mjs` **8737 → 8569 行**（−168） |
| 打包 | `merge-pkg.mjs` closure additions(1)：`daily-task-line.mjs`；package.json added(1) |

**DI-2 合计：主文件 8893 → 8569 行，净减 324 行；状态清单 3 / 20 完成。**

#### 为什么两处状态必须一起搬（lead 专门问的点）

`dailyTaskEnterAttemptAtMs` 与 `dailyTaskFailureUntil` 不是同一种东西：

- `dailyTaskEnterAttemptAtMs` 是「上一次尝试进入每日任务面板的时间」，**一个数字**，作用是节流：
  `now - 上次尝试 < DAILY_TASK_ENTER_RETRY_MS`（5 分钟）就不许再进面板；进去之后立刻写回当前时间。
- `dailyTaskFailureUntil` 是「某个动作失败的冷却表」，**一个 Map**，键是 `接口名#参数 JSON`。

两者在同一次调用里配合：先进面板（写时间戳）→ 面板里的动作失败（写冷却）→ 下一轮冷却挡住动作、
时间戳挡住重复进入。**只搬其中一个会让另一半变成主文件里的孤儿全局变量**，所以一起搬进同一份 state。
已有一条用例专门证明这点：同一次调用里两个字段都被写进**同一个**状态对象。

#### 本批差异行数为什么是 4 而不是 1

`dailyTaskEnterAttemptAtMs` 在函数里既有读也有写。写成 `const { dailyTaskEnterAttemptAtMs } = state;` 
会让后面的写回变成「给常量赋值」⇒ 运行期 TypeError。所以这一处保留完整路径 `state.dailyTaskEnterAttemptAtMs`，
**读和写各改一行**。合计差异 4 行：

| # | 行 | 说明 |
| --- | --- | --- |
| 1 | 签名 | `options = {})` → `options = {}, state)`，另加 `export ` 前缀 |
| 2 | 新增 | `const { dailyTaskFailureUntil } = state;`（放 `state` 里的 Map 可以安全解构） |
| 3 | 改 | `now - dailyTaskEnterAttemptAtMs` → `now - state.dailyTaskEnterAttemptAtMs` |
| 4 | 改 | `dailyTaskEnterAttemptAtMs = now;` → `state.dailyTaskEnterAttemptAtMs = now;` |

其余 157 行逐字节相同。逻辑、判定顺序、冷却毫秒数、日志字段全部未变。

### 测试读数（两次写盘各测一遍，全部实测）

| 检查 | 第一次写盘后 | 第二次写盘后 | 基线 |
| --- | --- | --- | --- |
| `runGardenCycle` 59 文件 | **154 / 136 / 18** | **154 / 136 / 18** | 154 / 136 / 18 |
| 18 条红名 | 新增 0、消失 0、**顺序完全一致** | 新增 0、消失 0、**顺序完全一致** | — |
| 全量 59 文件 | **225 / 198 / 27** | **225 / 198 / 27** | 225 / 198 / 27 |
| 27 条红名 | 新增 0、消失 0、**顺序完全一致** | 新增 0、消失 0、**顺序完全一致** | — |
| 新增专项用例 | 里程碑 **5 / 5** | 每日任务 **8 / 8** | — |
| DI 领域合并跑 | 17 / 17 | **39 / 39**（含 `daily-task-state` 12 条） | — |
| 打包/基线/契约 | 17 / 17 | **17 / 17**（7/7、4/4、6/6） | — |
| 类型门禁 | 致命 **0** / 基线 **0** | 致命 **0** / 基线 **0** | — |
| `node --check` | 5 / 5 | 6 / 6 | — |
| dryrun 对外导出 | **50** | **50** | 50 |

### 反向对照（可复核，两次各做一遍）

| 步骤 | 命令 | 读数 |
| --- | --- | --- |
| 第 1 次：把 `work/automation-state.mjs` 移出 `work/` | `node --test work/order-milestone-line.test.mjs work/benefit-box-line.test.mjs` | **2 tests / 0 pass / 2 fail**（整个文件装载失败 = §18.12「全红是装载问题」） |
| 第 1 次：移回 | 同上 | **11 tests / 11 pass / 0 fail** |
| 第 2 次：把 `work/daily-task-line.mjs` 移出 `work/` | `node --test work/daily-task-line.test.mjs` | **1 test / 0 pass / 1 fail** |
| 第 2 次：移回 | 同上 | **8 tests / 8 pass / 0 fail** |

### 里程碑 5 条专项用例对应 lead 的 4 条口径

| 口径 | 用例 | 断言要点 |
| --- | --- | --- |
| 冷却生效 | a cooldown in the injected state suppresses the next round entirely | 同一 state 立刻再跑 ⇒ 领取请求 **0** 次、`receivedCount === 0` |
| 冷却解除 | expiring the cooldown lets the next round request again | 把冷却时间改到过去 ⇒ 领取请求 **1** 次且领到 |
| 实例隔离 | two different states do not share any cooldown | 另一份 `createAutomationState()` 看不到上一份的冷却 ⇒ 照常发请求 |
| 漏传必炸 | a missing state throws before any request is sent | `undefined` ⇒ `TypeError`，且**抛在发请求之前**（`ws.calls.length === 0`） |
| （补充）失败确实写入 | a failed tier writes a cooldown into the injected state | 失败后 `state.orderMilestoneFailureUntil.size === 1`，值是数字 |

### 每日任务 8 条专项用例

| 口径 | 用例 | 断言要点 |
| --- | --- | --- |
| 失败确实写入 | a failed action writes a cooldown into the injected state | 失败后 Map 有 1 条、解禁时间在将来、进入时间戳仍为 0 |
| 冷却生效 | a cooldown in the injected state suppresses the next round | 第二轮该动作请求 **0** 次、`receivedCount === 0` |
| 冷却解除 | expiring the cooldown lets the next round request again | 改到过去 ⇒ 第二轮请求 1 次且领到 |
| 实例隔离 | two different states do not share any cooldown | 另一份状态冷却为空、时间戳为 0 ⇒ 照常发请求 |
| 漏传必炸 | a missing state throws before any request is sent | `TypeError` 且 `ws.calls.length === 0` |
| 进入时间戳写回 | the enter-attempt timestamp is written back to the same injected state | 隔日数据 ⇒ 进面板 1 次、`state.dailyTaskEnterAttemptAtMs` 是刚刚的时间 |
| 进入节流读取 | the enter retry window is read from the injected state | 窗口内不进面板；把时间戳挪到 5 分钟外 ⇒ 重新进面板 |
| 两字段同源 | one call writes both state fields into the same object | 同一次调用既写进入时间戳又写动作冷却 |

## DI-3（分三次写盘）：六个小状态一次搬完

日期：2026-12-09　状态：**已实现、已验证、未提交**（等 lead）

lead 指定的六个状态是 `mailFailureCooldown`、`SIGN_CLAIM_TRACKER`、`LEVEL_REWARD_CLAIM_TRACKER`、
`TASK_EXTRA_CLAIM_TRACKER`、`COLLECTION_CLAIM_TRACKER`、`VIDEO_ORDER_PATH_B_WARNED`，连带六个函数。
按「分批写盘、每批各自验收」拆成三次：邮件线 / 签到线 + 视频订单线 / 等级奖励 + 周活跃 + 花艺达档线。

### 六种状态的形状不一样，取用方式也不一样（本批新增的第 5 条规矩）

lead 预判得对：这批不能硬套 DI-2 的第 4 条规矩。六只状态实测分五类：

| 形状 | 实例 | 取用方式 | 差异行数 |
| --- | --- | --- | ---: |
| 只调方法的 Map 类 | `benefitBoxFailureUntil` 等（DI-1/DI-2） | 解构 | 1 |
| **带方法的对象**（普通对象带闭包，不依赖 this） | `mailFailureCooldown` | **可解构**，方法与闭包一起搬走 | 2 |
| **整体透传给下游**的普通对象 | 三个 `createXxxClaimTracker()` | 解构成局部量再传（写 `state.x` 等价） | 4 |
| 会被**整体赋值** | `dailyTaskEnterAttemptAtMs`（DI-2） | 全路径 `state.x` | 4 |
| **`{ value }` 盒子** | `VIDEO_ORDER_PATH_B_WARNED` | 保留盒子，写 `state.x.value` | 3 |

判断口诀：**先看这只东西在函数里是「被调方法」「被整体传出去」「被整体赋值」还是「被 .value 读写」**，
四种对应改法不同，差异行数从 1 到 4 都有；共同点仍是「只改从哪拿，不改逻辑」。

### 第一次写盘：邮件附件领取线（`mailFailureCooldown`）

| 项 | 内容 |
| --- | --- |
| 新模块 | `work/mail-line.mjs`（**161 行**）：`autoClaimMails`（125 行）整体搬出 |
| 状态宿主 | `work/automation-state.mjs` **36 → 41 行**：加 `mailFailureCooldown`（工厂带 `cooldownMs`，由 state 工厂现造一只） |
| 新测试 | `work/mail-line.test.mjs`（**155 行 / 5 条用例**） |
| 主文件 | **8569 → 8430 行**（−139 = 区段 134 + 导入 6 − 新增导入 1） |
| 逐字差异 | **2 行**（签名 + 新增 `const { mailFailureCooldown } = state;`） |

主文件同时清掉 5 个只被这条线用到的 `mail-state` 导入名（导入块 9 → 4 行）与 `MAIL_FAILURE_COOLDOWN_MS`。

### 第二次写盘：签到线 + 视频订单 path B

| 项 | 内容 |
| --- | --- |
| 新模块 | `work/sign-line.mjs`（**69 行** / 函数 37 行）、`work/video-order-line.mjs`（**34 行** / 函数 9 行） |
| 状态宿主 | **41 → 46 行**：加 `signClaimTracker`、`videoOrderPathBWarned: { value: false }` |
| 新测试 | `work/sign-line.test.mjs`（**88 行 / 4 条**）、`work/video-order-line.test.mjs`（**92 行 / 3 条**） |
| 主文件 | **8430 → 8351 行**（−79） |
| 逐字差异 | 签到 **4 行**、视频 path B **3 行** |

#### 签到线为什么比邮件线多两行：取状态必须挪到 try 外面

`claimDailySignOnce` 整个包在 `try/catch` 里。按最省改法写成 `tracker: state.signClaimTracker`，
漏传 state 时抛出的 `TypeError` 会被自己的 `catch` 吞掉 —— 变成「记一条 dailySignCycleFailed 日志、返回 null」，
每个周期静默空转。这正是 DI 第 2 条硬规矩要防的事，所以取状态那一行必须**挪到 try 外面**。

这是本批唯一一处「结构位置发生移动」的改动，其余五处都只是同位置换写法。
求值顺序不变（都发生在第一次请求之前），只是把「读状态」从 catch 的保护范围里挪出来。

#### 视频订单 path B：`{ value: false }` 盒子原样保留

`VIDEO_ORDER_PATH_B_WARNED` 原本是 `{ value: false }`，本来就是为了让函数能改它又不必用 `let`。
搬出去有两条路：改成裸布尔字段（要改两行读写），或保留盒子（读写仍是 `.value`）。
**选了保留盒子**：只把对象名换成 `state.videoOrderPathBWarned`，语义面最小，差异 3 行。

### 第三次写盘：等级奖励 + 周活跃/成长宝箱 + 花艺三线达档

| 项 | 内容 |
| --- | --- |
| 新模块 | `work/level-reward-line.mjs`（**44 行** / 21 行函数）、`work/task-extra-line.mjs`（**50 行** / 25 行）、`work/collection-line.mjs`（**44 行** / 21 行） |
| 状态宿主 | **46 → 55 行**：加三个 `createXxxClaimTracker()` |
| 新测试 | `level-reward-line.test.mjs`（**86 / 4 条**）、`task-extra-line.test.mjs`（**86 / 4 条**）、`collection-line.test.mjs`（**81 / 4 条**） |
| 主文件 | **8351 → 8231 行**（−120 = 区段 95 + 三个导入块连注释 25 + 三个 reader 行 3 − 新增导入 3） |
| 逐字差异 | 三个函数各 **4 行**（签名 + 2 行新增 + `tracker: XXX,` → `tracker,`） |

三个函数都是「设 → 跑一轮 → catch 打日志」的薄壳，形状完全一样，所以走同一套改法。
顺带清掉三个 `*-state.mjs` 导入块（连它们的 9 行说明注释）与三个只被它们用到的 reader 名字。

**顺带发现的原文件小问题（只记录、未改）**：`LEVEL_REWARD_CLAIM_TRACKER` 的注释块排在
`claimTaskExtraRewardsOnce` 之前，而它自己的函数 `claimLevelRewardsOnce` 排在后面 —— 声明与注释错位，
是早前多次插入留下的。搬迁时按「注释跟状态走、函数跟函数走」处理，未调整原顺序。另外
`DEFAULT_MAX_SIGN_CLAIMS_PER_ROUND`、`resolveSignEntryGate` 两个名字在 dryrun 里**只剩导入行、没有使用处**，
属改动前就存在的无用导入，本批未动（不属本次搬迁范围）。

### DI-3 合计

| 项 | 数值 |
| --- | --- |
| 主文件 | **8569 → 8231 行**（净减 **338**） |
| 状态宿主 | `automation-state.mjs` **36 → 55 行**（10 个字段） |
| 新模块 | 6 个，合计 **402 行** |
| 新专项用例 | 6 个文件、**24 条用例** |
| 六个函数逐字差异 | 2 / 4 / 3 / 4 / 4 / 4 行 |

### 测试读数（三次写盘各测一遍，全部实测）

| 检查 | 第 1 次（邮件） | 第 2 次（签到+视频） | 第 3 次（三条薄壳） | 基线 |
| --- | --- | --- | --- | --- |
| `runGardenCycle` 59 文件 | **154 / 136 / 18** | **154 / 136 / 18** | **154 / 136 / 18** | 154 / 136 / 18 |
| 18 条红名 | 新增 0、消失 0、顺序一致 | 同 | 同 | — |
| 全量 59 文件 | **225 / 198 / 27** | **225 / 198 / 27** | **225 / 198 / 27** | 225 / 198 / 27 |
| 27 条红名 | 新增 0、消失 0、顺序一致 | 同 | 同 | — |
| 本批新增专项 | 邮件 **5 / 5** | 签到 **4 / 4** + 视频 **3 / 3** | 三条线 **12 / 12** | — |
| DI 全部专项合并跑 | — | — | **55 / 55**（10 个文件） | — |
| 打包/基线/契约 | — | — | **17 / 17** | — |
| 类型门禁 | 致命 **0** | 致命 **0** | 致命 **0**（收尾又跑一次） | — |
| `node --check` | 4 / 4 | 6 / 6 | 15 / 15（收尾全量复跑） | — |
| dryrun 对外导出 | **50** | **50** | **50** | 50 |

### 反向对照（六次，可复核）

| 移出哪个模块 | 命令 | 读数 |
| --- | --- | --- |
| `work/mail-line.mjs` | `node --test work/mail-line.test.mjs` | **1 / 0 / 1**（全红=装载问题）→ 移回 **5 / 5** |
| `work/sign-line.mjs` | `node --test work/sign-line.test.mjs` | **1 / 0 / 1** → 移回 **4 / 4** |
| `work/video-order-line.mjs` | `node --test work/video-order-line.test.mjs` | **1 / 0 / 1** → 移回 **3 / 3** |
| `work/level-reward-line.mjs` | `node --test work/level-reward-line.test.mjs` | **1 / 0 / 1** → 移回 **4 / 4** |
| `work/task-extra-line.mjs` | `node --test work/task-extra-line.test.mjs` | **1 / 0 / 1** → 移回 **4 / 4** |
| `work/collection-line.mjs` | `node --test work/collection-line.test.mjs` | **1 / 0 / 1** → 移回 **4 / 4** |

### 本批类型门禁抓到一次真错（值得记一笔）

第 3 次写盘时，三个测试文件是用模板批量生成的，模板里变量名写错：
「两份状态互不共享」那条用例用的是 `first` / `second`，而断言却写成 `state.xxx` ——
`state` 在那个用例作用域里不存在。三个文件同时报 `TS2304 Cannot find name 'state'`，门禁 5 处致命直接红。
修好模板重写后门禁归零。**没有这道门禁，这条错要等到用例运行时才变成 ReferenceError**，
而且要跑三次才能逐个发现。

### 状态清单进度

本批搬走 **6 个**状态。累计：DI-1（1）+ DI-2（3）+ DI-3（6）= **10 / 20**。
被搬出的函数累计 **9 个**：96 + 134 + 161 + 125 + 37 + 9 + 21 + 25 + 21 = **629 行**。

### 下一步（DI-4 预备）

剩余 10 个状态、约 5500 行仍被绑在主文件里。按 spec §5，DI-4 起进入「大块头」批次
（`mainInternal` 那条线一次就占 649 行），风险比前三批高，建议单独一批、单独验收。

### DI-4 只读侦察（2026-12-09，未改任何代码）

日期：2026-12-09　状态：**侦察完成，等 lead 拍板**

- 报告：`di-4-recon.md`（288 行）。含两状态清单、四个连带函数与六个依附 helper、调用关系图、
  12 个 `logOrderStatusParsed` 调用点（含唯一那处「在 try 内、catch 会吞」的第 5 处）、
  三批切分建议、9 条风险、用例清单、行数预估。
- 实测基线（订单线 35 个测试文件）：**219 / 205 / 14** —— 现有 27 条红里 14 条是订单线，
  所以红名单不能当回归信号，真正的安全网是这 205 条绿的。
- 关键发现：`runHistory` 没有落盘读回（只写进状态文档）；真正麻烦的是它的两个读者分属 DI-4 与 DI-6 两批。
- 本轮未写 dryrun、未改任何业务代码；临时取证脚本已清理。

### DI-4a（DI-4 第一批）：运行历史 + 订单状态解析 + 普通居民订单线

日期：2026-12-09　状态：**已实现、已验证、未提交**（等 lead）

lead 批了**方案 A**（`runHistory` 进 state + 主文件留一行过渡别名）与**拆三批**（4a → 4b → 4c，按依赖顺序）。
本批是 4a，先出共享底座 `logOrderStatusParsed`，否则 4b/4c 搬不动。

| 项 | 内容 |
| --- | --- |
| 新模块 | `work/order-status-log.mjs`（**178 行**）：`compactFlowerOrderStatus`(25) + `logOrderStatusParsed`(121，+`state`) |
| 新模块 | `work/ordinary-resident-order-line.mjs`（**300 行**）：`getOrdinaryResidentPreflightActions`(28) + `getOrdinaryResidentOrderGateReason`(8) + `autoSubmitOrdinaryResidentOrders`(224，+`state`) |
| 状态宿主 | `work/automation-state.mjs` **55 → 58 行**：加 `runHistory`（`createRunHistory()`） |
| 过渡别名 | 主文件第 708 行 `// 🔴 DI-4 过渡别名，DI-6 搬 writeStatusDocuments 时必须删` + 第 709 行 `const runHistory = automationState.runHistory;` |
| 新测试 | `work/dryrun-callsite-arity.test.mjs`（**140 行 / 4 条**）源码断言：调用点实参个数 |
| 新测试 | `work/run-history-state.test.mjs`（**127 行 / 6 条**）运行历史状态行为 |
| 主文件 | **8231 → 7820 行**（净减 **411**） |

主文件动了 5 类位置：① 12 个调用点补实参（10 个 `logOrderStatusParsed` + 2 个 `autoSubmitOrdinaryResidentOrders`）；
② 删普通居民订单整块（264 行）；③ 删 `logOrderStatusParsed`（122 行）；④ 删 `compactFlowerOrderStatus`（26 行）；
⑤ `runHistory` 创建行换成 2 行过渡别名；另删本轮新产生的 7 个死导入、加 6 行新模块 import。

#### 三条护栏（lead 要求，缺一不可）

1. 过渡别名上方写死注释，能被「DI-4 过渡」搜到 —— 已按指定原文写；
2. 用例断言**状态文档里那只是同一引用**：`assert.strictEqual(document.payload.runHistory, state.runHistory)` —— 已有；
3. 源码断言全文件 `runHistory` 只剩那一处绑定且必须是 `automationState.runHistory` —— 已有，且顺带断言闭包里 `createRunHistory` 只调用 1 次。

#### 逐字差异

| 函数 | 差异行数 | 内容 |
| --- | ---: | --- |
| `compactFlowerOrderStatus` | **0** | 整段原样搬，只加 `export ` |
| `getOrdinaryResidentPreflightActions` | **0** | 同上 |
| `getOrdinaryResidentOrderGateReason` | **0** | 同上 |
| `logOrderStatusParsed` | **2** | 签名加 `state` + 首行 `const { runHistory } = state;` |
| `autoSubmitOrdinaryResidentOrders` | **3** | 签名加 `state` 形参 + 体内两处 `logOrderStatusParsed` 补 `, state` |

#### 验收读数（两组都报，lead 要求）

| 检查 | 结果 |
| --- | --- |
| 验收集 59 文件（`--test-name-pattern=runGardenCycle`） | **154 / 135 / 19** —— 比基线多 1 红，见下方说明 |
| 全量 59 文件 | **225 / 198 / 27**，红名新增 0、消失 0、**顺序完全一致** |
| **订单线 35 文件**（本批真正的安全网） | **224 / 209 / 15**，15 条红名**逐条完全一致、顺序一致** |
| 新增专项用例 | 调用点源码断言 **4 / 4**；运行历史 **6 / 6** |
| DI 全部专项合并 | **53 / 53** |
| 打包/基线/契约 | **17 / 17** |
| 类型门禁 | 致命 **0** / 基线 **0** |
| `node --check` | 6 / 6 |
| 对外导出 | 仍 **50 个** |

**多出来那 1 条红不是本批引入的**，已用改动前的 HEAD 版 dryrun（8231 行，单文件换回）复现同一条失败：
`runGardenCycle consumes exactly one local bucket when the receive advances the daily claim count`（水车收桶，依赖 30 秒水桶生成窗口的时钟敏感用例）。
在改动前代码上连跑也是红的，判定为**既有红集未收录的时间敏感用例**，建议进 `known-red-baseline.md` 单独归类。

#### 反向对照

| 步骤 | 命令 | 读数 |
| --- | --- | --- |
| 移出 `work/order-status-log.mjs` | `node --test work/inspect-garden-cycle.special-orders.test.mjs` | **4 / 0 / 4**（全红，装载失败）→ 移回 **4 / 1 / 3**（该文件本来就有 3 条既有红） |
| 移出 `work/ordinary-resident-order-line.mjs` | `node --test work/inspect-garden-cycle.resident-order-submit.test.mjs` | **3 / 0 / 3** → 移回 **3 / 3 / 0** |
| 移出 `work/automation-state.mjs` | `node --test work/benefit-box-line.test.mjs` | **1 / 0 / 1** → 移回 **6 / 6 / 0** |

#### 本批踩的坑（都已纠正，写进 notes）

1. **补实参把「尾随逗号」风格的多行调用改坏了**：`option,\n    );` 这种写法下，直接往 `)` 前插 `, automationState` 得到 `    , automationState);` → 语法错。
   已改成：若 `)` 前是「逗号 + 换行 + 缩进」，则新增一行 `      automationState,`。
2. **新模块漏写 `export`，类型门禁没报**：`autoSubmitOrdinaryResidentOrders` 搬出去时忘了加 `export `，
   类型门禁当时只报了另一个模块的 `fs` 漏导入，**完全没提这个**；是跑测试才炸出来的（154/16/138）。
   已用探针复现：同一个门禁对「导入一个根本不存在的名字」会报 TS2305，对「模块里有声明但没 export 的名字」**不报**。详见 notes §11。
3. **测试里 `logOrderStatusParsed` 会真写状态文档**：必须用 `STATUS_DOC_DIR`/`ORDER_STATUS_JSON_PATH` 指到 `runtime/tmp`，
   否则会覆盖 `outputs/` 里用户真实的文档。已在用例里加 `withStatusDocDirInTemp` 包一层。
