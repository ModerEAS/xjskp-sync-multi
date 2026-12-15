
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

---

## 第三批（DI-4b）：特价 / 视频订单提交线搬出（2026-12-09）

> lead 授权范围：`di-4-recon.md` + spec §5 —— `videoOrderFailureUntil` 进 `automation-state.mjs`；
> 主文件 2146–2501 区块（特价/视频订单 + 常量 + 两个 helper，约 356 行）搬出；目标 7820 → 约 7469 行。
> **实际 7820 → 7460 行**（比目标少 9 行，因为合并搬迁又清掉 6 个死导入；见下方账）。

### 搬了什么

| 内容 | 类型 | 行数 | 落在哪 | 逐字差异 |
| --- | --- | ---: | --- | ---: |
| `videoOrderFailureUntil` | Map<string, number> | — | `work/automation-state.mjs`（58 → **60** 行） | 新增字段 + JSDoc |
| `VIDEO_ORDER_FAILURE_COOLDOWN_MS` | 只读常量 | 1 | `work/special-order-submit-line.mjs` | **0** |
| `videoOrderCooldownKey` | 纯函数 | 3 | 同上 | **1**（只加 export，便于用例直接验证键拼法） |
| `isVideoActionCoolingDown` | 纯函数（只读冷却表） | 6 | 同上 | **2**（签名加 state + 首行解构） |
| `autoSubmitSpecialOrders` | 业务函数 | 343 | 同上 | **7**（签名 + 解构 + 3 处 automationState→state + 2 处 helper 补 state 实参） |

- 新模块 **398 行**（含 9 行来源说明 + 29 个导入名 / 11 个模块），`node --check` 通过，UTF-8 正常。
- 主文件账：删 356 行区块 − 6 个本轮新产生的死导入 + 1 行新模块 import + 1 行调用点补实参 = **−360**。
- 182 个「改动前就已经是死的」导入**一个没动**（notes §14 已记为阶段二欠账）。

### 这次 DI 的特殊之处：冷却表「读在 helper、写在业务函数」

`videoOrderFailureUntil` 有两个使用者：`isVideoActionCoolingDown` 只读，
`autoSubmitSpecialOrders` 里 3 处失败分支写（set）+ 1 处成功分支清（delete）。
两者搬进同一个模块、都从同一份 state 取，所以「同一槽位 5 分钟内不重试」的口径不受搬家影响；
若只搬一半，剩下那半就在主文件里变成孤儿全局变量（DI-2 已踩过同类问题）。

helper 签名改成 `(action, state, nowMs = Date.now())` —— state 插在**中间**而不是末尾，
因为它的两个调用点都在被搬走的函数体内，这样调用点只各加一个 state 实参，不必调换实参顺序。

### lead 特别要求：证明调用点实参断言真的覆盖了新函数（已做负向取证）

做法：临时把 dryrun 里 `autoSubmitSpecialOrders` 调用点的 automationState 那一行删掉（7460 → 7459 行），
跑 `node --test work/dryrun-callsite-arity.test.mjs`，实测输出：

    not ok 2 - any function that takes a trailing state parameter must receive it at every call site
        这些调用点漏传或多传了参数（含 state）：[{"name":"autoSubmitSpecialOrders","expected":8,"actual":7}]
    # tests 4 / # pass 3 / # fail 1

确认**变红、且报出具体函数名与形参/实参个数**，改回后 4 / 4 全绿。
另附覆盖清单实测：自维护口径已自动纳入 `autoSubmitSpecialOrders`（形参 8、调用点 1、实参 8）；
`isVideoActionCoolingDown` 因尾参是 `nowMs = Date.now()` 不在自维护口径内，改由新增的冷却专项用例覆盖。

### 验收读数

| 检查 | 结果 |
| --- | --- |
| 全量 59 文件（`work/inspect-garden-cycle.*.test.mjs`，无过滤） | **225 / 197 / 28** = 基线 27 红 + **1 条已登记的既有红**（水车收桶），新增 0 / 消失 0 / 顺序一致 |
| **订单线 35 文件**（本批真正的安全网） | **224 / 209 / 15**，15 条红名**逐条一致、顺序一致** |
| 验收集 59 文件（`--test-name-pattern=runGardenCycle`） | **154 / 135 / 19**，19 条红名与 DI-4a 那次**逐条一致、顺序一致** |
| 新增专项用例（视频单失败冷却） | **5 / 5** |
| 调用点实参断言 | **4 / 4**（另有临时少传实参的负向验证，见上） |
| 打包 / 基线 / 契约 | **17 / 17** |
| 类型门禁 | 致命 **0** / 基线 **0** |
| `node --check` | 4 / 4 |
| 对外导出 | 仍 **50 个** |
| 循环依赖 | 无（新模块只 import 11 个既有底层模块，不 import dryrun） |

**关于「全量 28 红」**：`inspect-garden-cycle.waterwheel-bucket.test.mjs` 也在 59 文件范围内，
它这轮在**全量跑**里也是红的，所以「全量 27 红」这个基线本身会在 **27 / 28 之间漂移** —— 与验收集的 18/19 漂移是同一根因。
DI-4a 那次全量跑它是绿的，这次是红的；两次都**没有新增红名、没有消失红名**。

### 反向对照

| 步骤 | 读数 |
| --- | --- |
| 移出 `work/special-order-submit-line.mjs` → 跑冷却专项 | **1 / 0 / 1**（ERR_MODULE_NOT_FOUND，装载失败）→ 移回 **5 / 5 / 0** |

### 附带跑了一次更大范围（265 文件），发现一条 DI-3 遗留的失效断言

除上述两组标准读数外，还跑了一次 265 个测试文件的全项目范围：**2203 / 2170 / 33**。
33 条里 28 条已与上面两组对上，剩下 5 条在 59 文件之外，逐条看过失败原因，**都与本批无关**：

| 用例 | 失败原因（实测） |
| --- | --- |
| experience guard view calculates status… / …shows no-threshold copy… | 实际值多了 settlementUncertain: false 字段，期望对象里没有 ⇒ 用例期望过期（经验结算那批改的），与订单线无关 |
| automation session shares one AccountCommandGateway… | 命令网关共享用例，与订单线无关 |
| system API supports selected-profile bulk start and stop… | 多账号启停接口用例，与订单线无关 |
| dryrun wiring keeps the module imported, defaults off…（`level-reward-state.test.mjs:447`） | **源码断言失效**：它断言 dryrun 里还有 `import { DEFAULT_MAX_CLAIMS_PER_ROUND, LEVEL_REWARD_IFACES, createLevelRewardClaimTracker, runLevelRewardClaimRound } from "./level-reward-state.mjs";`。取证：DI-3（7dad64d，21:31）搬走 `claimLevelRewardsOnce` 时这个导入块变成死导入被一并删掉；该测试文件最后一次被改是 b78f71e（15:10，「修两条拆分导致的源码断言失效」），**早于 DI-3**，此后没跟上 ⇒ **DI-3 遗留**，不是本批引入 |

按规矩本批**不改**这 5 条，只记录（详见 notes §17）。其中最后一条属阶段二第 5 项欠账
「拆分期间被改写的源码断言，逐条确认没被放宽」的反面情形：这次是**该改而没改**。

### 本批踩的坑

1. **生成脚本里的模板字符串被中文内容里的反引号截断**：在生成文档/代码的脚本里用 String.raw 包一段含反引号的 JS 注释，
   反引号直接把模板提前结束 ⇒ 程序报 Expected a semicolon。改成字符占位符替换后正常。
2. **「全量 59 文件」的口径要写清楚是哪个 glob**：我先拿 `runtime/tmp/testlist.txt`（265 个文件）当全量，
   跑出 2203 / 2170 / 33，差点误报成回归。真正的基线口径是 `work/inspect-garden-cycle.*.test.mjs`（59 个文件、225 条用例）。
   **以后报「全量」必须带上 glob 和文件数。**
3. **doc 里的行数锚点会随批次漂移**：recon 写的「2146–2501」在本批开工时实际是 1998–2353（DI-4a 搬走 411 行后整体上移）。
   定位一律用唯一字符串锚点 + spanOf 现算，不照抄 recon 的行号。

---

## 第四批（DI-4c）：顾客订单线搬出（2026-12-09）

> lead 授权范围：`autoSubmitCustomerOrders`（806 行）整块搬出，目标主文件约 6665 行。
> **实际 7460 → 6641 行**（净减 819，比目标少 24 行，原因是同时清掉了 16 个因此变成孤儿的导入）。

### 搬了什么

| 内容 | 类型 | 行数 | 落在哪 | 逐字差异 |
| --- | --- | ---: | --- | ---: |
| `autoSubmitCustomerOrders` | 业务函数（本系列最大的一块） | 806 | `work/customer-order-line.mjs`（**875 行**） | **7 行**（1 行签名加 export、+1 行 `state` 形参、+1 行取 `runHistory`、6 行 `automationState`→`state`） |

本批**没有新增状态字段**：它要用的 `runHistory` 在 DI-4a 就已经进了 `automation-state.mjs`（本次该文件未改动，仍 60 行）。

主文件账：删 807 行（806 行函数 + 它前面那个空行）＋ 3 处调用点各补 1 行实参 − 16 个新孤儿导入 ＋ 1 行新模块 import = **−819**。

### 搬之前先列的「它依赖谁」清单（lead 特别要求）

| 类别 | 清单 | 处理 |
| --- | --- | --- |
| 主文件里的**函数** | **0 个** | 无需一起搬，也不会形成循环依赖 |
| 主文件里的**状态** | `runHistory`（5 处：1 次 `recordCustomerOrderCheck` + 4 次 `recordCustomerOrderSubmission`）、`automationState`（6 处，都是 `logOrderStatusParsed` 的第三个实参） | 改由 `state` 注入，见下 |
| 其它模块的导出 | **16 个模块 / 39 个名字**（见下） | 逐条照抄进新模块 import |
| 自己的名字 | 体内 0 处递归 | — |

16 个模块：`automation-errors`、`automation-settings-readers`、`automation-sync-refresh`、`customer-order-flower-currency-history`、`customer-order-refresh`、`customer-order-scheduler`（2 名）、`customer-order-state`（12 名）、`game-protocol-gateway`（`requestSync`）、`garden-action-time`、`garden-cyclic-story-line`、`garden-item-utils`（4 名）、`garden-state`（3 名，含 `mergeGameSync as mergeLandSync` 别名）、`order-state`（4 名）、`order-status-log`、`run-history`（3 名）、`status-document-format`、`status-format`。

**结论：它可以干净地整块搬走**，不依赖任何还留在主文件里的函数 —— 这也是 recon 判断「4b 之后才能搬 4c」的依据（它只依赖已搬出的 `logOrderStatusParsed`）。

### 四个调用点（3 个直调 + 1 个「先取引用再调」）

| 位置 | 形态 | 处理 |
| --- | --- | --- |
| `runGardenCycle` 里 `runCycleStep("customerOrderSubmitError", …)` 内 | 多行、尾随逗号 | 新增一行 `automationState,` |
| 特价/居民订单分发壳 `selectedRoute === "customer-order"` | 单行 | 行尾补 `, automationState` |
| `waitWithOnlineHeartTick` 的顾客订单到期事件 | 多行、尾随逗号 | 新增一行 `automationState,` |
| `waitWithOnlineHeartTick` 里 `customerOrderProcessor(...)`（**间接**：先 `options.customerOrderProcessor \|\| autoSubmitCustomerOrders` 取引用，再调用） | 多行、尾随逗号 | 新增一行 `automationState,` |

**第 4 个是本批最大的坑**：源码扫描器看到的是 `customerOrderProcessor(` 而不是 `autoSubmitCustomerOrders(`，自维护口径**盖不住它**。
处理：给 `work/dryrun-callsite-arity.test.mjs` 加了第 5 条断言（140 → 148 行），专门守这个间接调用点必须是 7 个实参。

### 第 9 条硬规矩的负向取证（lead 要求，两个探针都做了）

先写断言、先让它红（改代码前 `实际 6 个`），再改代码变绿；改完再做两个「故意少传」的探针：

| 探针 | 做法 | 结果 |
| --- | --- | --- |
| A：直调点少传 | 删掉 `customerOrders = await autoSubmitCustomerOrders(` 那个调用点的 `automationState,` | 第 2 条断言变红：`[{"name":"autoSubmitCustomerOrders","expected":7,"actual":6}]` |
| B：间接点少传 | 删掉 `customerOrderProcessor(` 那个调用点的 `automationState,` | 第 5 条断言变红：`间接调用点必须传 7 个实参（最后一个是 state），实际 6 个`；**第 2 条仍是绿的** ⇒ 证明第 5 条不是多余的 |

两次都还原并核对行数（主文件 6641、模块 875），还原后 5 / 5 全绿。

### `state` 放在形参末尾（与 DI-4b 的选择相反，理由也相反）

DI-4b 那个 helper 因为尾参有默认值、两个调用点都在被搬函数体内，所以 `state` 插在**中间**。
本批的 `autoSubmitCustomerOrders` 尾参是 `options = {}`、调用点分散在 4 个地方，所以 `state` 放**末尾**：
这样自维护口径能自动把它纳入检查（实测形参 7 / 调用点 3 / 实参 [7, 7, 7]），不用再为它单写用例，只需为那个间接调用点补一条。

### 验收读数（时间：2026-12-09 23:36～23:41，Asia/Shanghai，顺序跑、不并发）

| 检查 | 时间 | 结果 |
| --- | --- | --- |
| 订单线 35 文件 | 23:36:29–23:37:15 | **224 / 209 / 15**，15 条红名逐条一致、顺序一致 |
| 全量 59 文件 | 23:37:15–23:39:21 | **225 / 197 / 28** = 基线 27 红 + 水车那条已登记既有红；28 条红名逐条一致、顺序一致 |
| 验收集 59 文件 | 23:39:21–23:41:26 | **154 / 135 / 19**，19 条红名逐条一致、顺序一致 |
| 调用点实参断言 | 23:42 前后 | **5 / 5**（含上面两个负向探针） |
| 反向对照（移出 `customer-order-line.mjs` 跑 `customer-order-t4.test.mjs`） | 23:42:10 → 23:42:24 | **8 / 8** → **1 / 0 / 1**（`ERR_MODULE_NOT_FOUND`）→ 移回 **8 / 8** |
| DI 全部专项（11 文件） | 23:42 前后 | **54 / 54** |
| 打包 / 基线 / 契约 | 23:42 前后 | **17 / 17** |
| 类型门禁 | 收尾 | 致命 **0** / 基线 **0** |
| `node --check` | 收尾 | 3 / 3 |
| 对外导出 | 收尾 | 仍 **50 个** |
| 打包清单 | 收尾 | `merge-pkg` 首次 +1，复跑 0 新增 |

**关于并发**：lead 提醒有 `waterwheel-red-analyst` 在只读研究同一条水车红。本批三组读数是一次性顺序跑完的（不是并发），
三段起止时间已记在上表；三组红名与 DI-4b 那次逐条对得上，没有出现「单独跑绿、整组跑红」的迹象。

### 本批踩的两个坑（都已被门禁/断言抓住，不是靠肉眼）

1. **单引号 import 骗过了我的依赖扫描器**：`work/inspect-garden-dryrun.mjs:330` 是
   `import { mergeAccountGatewaySync, requestSync } from './game-protocol-gateway.mjs';` —— **单引号**。
   我的解析器只认双引号，于是 `requestSync` 没进依赖清单，新模块少了一个 import。
   `node --check` 全过（语法没问题），**类型门禁一枪打中**：`customer-order-line.mjs:262 Cannot find name 'requestSync'`。
   ⇒ 又一次印证「§18.11 类型门禁是最快的守门人」，以及「自己写的扫描器不可信」。
2. **注释里写「函数名＋左括号」会把别人的源码扫描断言弄崩**：我在新模块头注释里写了
   `扫描器看到的是 customerOrderProcessor(`，而 arity 用例是**对整份源码串做文本扫描**的，
   它把注释里那个左括号当成真调用去配对括号 ⇒ 直接抛「括号没配对」，第 5 条断言红。
   改法：注释里不写「标识符紧跟左括号」这种形状（改成「`customerOrderProcessor 的调用处`」）。
   **教训：源码断言扫描的是字符串，不是 AST；注释也在它的射程内。**

---

## 第五批（DI-5）：三个跨轮缓存 + 水车收桶线搬出（2026-12-10）

> lead 授权范围：§B§VIDEO_SHARE_CLAIM_CACHE§B§、§B§FREE_GIFTBAG_CACHE§B§、§B§FREE_GIFTBAG_ENTER_KEYS_LOGGED§B§
> 三个模块级可变缓存 + §B§autoReceiveWaterwheelBuckets§B§(602) + §B§claimConfiguredVideoShares§B§(84) + §B§claimFreeGiftbagsOnce§B§(129)，
> 约 824 行，目标主文件约 5800 行。
> **实际 6641 → 5713 行**（净减 **928**，比目标还低 87 行）。

侦察报告见 notes §21（22 条：依赖清单、调用点清单、风险表、请求次数不变的证据计划）。

### 搬了什么

| 内容 | 类型 | 行数 | 落在哪 | 逐字差异 |
| --- | --- | ---: | --- | ---: |
| §B§videoShareClaimCache§B§ | §B§Map<number, number>§B§ | — | §B§work/automation-state.mjs§B§（60 → **66** 行） | 新增字段 |
| §B§freeGiftbagCache§B§ | §B§Map<number, {lastAt}>§B§ | — | 同上 | 新增字段 |
| §B§freeGiftbagEnterKeysLogged§B§ | §B§{ value: boolean }§B§ 盒子 | — | 同上 | 新增字段 |
| §B§isWaterwheelVideoRewardEnabledForCycle§B§ | 薄壳 | 10 | §B§work/video-share-line.mjs§B§（**172 行**） | **1**（只加 §B§export §B§） |
| §B§claimVideoShareWithThrottle§B§ | 业务函数（A/A+ 共用入口） | 22 | 同上 | **3**（签名加 §B§state§B§ + 解构 + get/set 两行改用注入的表） |
| §B§claimConfiguredVideoShares§B§ | 业务函数（A 路径） | 84 | 同上 | **2**（签名 + 内部调用点补 §B§state§B§） |
| §B§claimFreeGiftbagsOnce§B§ | 业务函数 | 129 | §B§work/free-giftbag-line.mjs§B§（**168 行**） | **12**（签名 + 解构 + 8 处局部变量改名 + 2 处表名） |
| §B§autoReceiveWaterwheelBuckets§B§ | 业务函数（全项目单函数第二大） | 602 | §B§work/waterwheel-bucket-line.mjs§B§（**655 行**） | **2**（签名 + A+ 调用点补 §B§state§B§） |

主文件账：删 898 行（两区段连同前导空行）＋ 1 行调用点（尾随逗号那处）− **33 个**本轮新产生的死导入 ＋ 3 行新模块 import = **−928**。

### 三个缓存全部进 automation-state，新模块一个 §B§new Map()§B§ 都没有

这是 DI 系列第一次搬「跨轮存活、用来限流去重」的缓存，搬错的后果是**去重失效 ⇒ 重复领奖 ⇒ 请求风暴**。
做法与前面几批一致：三个字段进 §B§createAutomationState()§B§ 工厂，新模块只从形参 §B§state§B§ 解构，**不给默认值**。
反向验证：§B§work/video-share-claim-cache.test.mjs§B§ 第 2 条「两条路径若各拿一份 state 就会真发两次请求」——
它不是空断言，探针把 A+ 换成另一份 state 后第 1 条立刻变红。

### lead 第二个关心点：A 与 A+ 共用同一份缓存的证据

**调用链**（两条最终都进 §B§claimVideoShareWithThrottle§B§，它内部才发 §B§gs.usr.share§B§）：
- A 路径：§B§runGardenCycle§B§ → §B§claimConfiguredVideoShares(…, state)§B§ → §B§claimVideoShareWithThrottle(…, state, …)§B§
- A+ 路径：§B§runGardenCycle§B§ → §B§autoReceiveWaterwheelBuckets(…, state)§B§ → §B§claimVideoShareWithThrottle(…, state, …)§B§

两条路径的 §B§state§B§ 都来自主文件模块求值期那唯一一次 §B§createAutomationState()§B§，中间没有任何一处重新造状态。
**用例证据**（第 9 条硬规矩）：

| 用例 | 断言 |
| --- | --- |
| 同一份 state 下 A 先领、A+ 再领 | 第二次 §B§skipped: true§B§，且桩记录**仍是 1 次请求**（被挡掉不发请求） |
| 两条路径各拿不同 state | 第二次 §B§skipped: false§B§，桩记录 **2 次请求** ⇒ 反证第 1 条不是空断言 |
| 窗口过期 | 恢复发送且时间戳被刷新 |
| 服务端拒绝 | **失败也写冷却表**，窗口内不重试（请求纪律核心） |
| 漏传 state | §B§TypeError§B§，且桩记录 **0 次请求**（拿不到状态时绝不发请求） |

**负向取证**：把探针里 A+ 那次的 §B§state§B§ 换成 §B§createAutomationState()§B§ → 第 1 条立刻变红 → 还原 5 / 5。

### lead 第三个关心点：请求次数不变的证据

| 证据 | 内容 |
| --- | --- |
| ① 同组测试搬前/搬后各跑一遍 | 9 个相关文件（水车 4 个 + 水车状态 2 个 + 分享奖励 3 个）：搬前 **94 / 94 / 0**（00:04:18），搬后 **94 / 94 / 0**（00:28:50）。这些文件的断言全是「某 iface 在 requestLog 里出现几次、顺序如何」 |
| ② 逐字差异表 | 五个函数差异行数分别是 1 / 3 / 2 / 12 / 2，**全部是「加 §B§export §B§ / 加 §B§state§B§ 形参 / 取 state / 表名与局部变量改名 / 内部调用点补实参」**，没有一行是判定、阈值、顺序或请求次数 |
| ③ 三组标准读数 | 订单线 35、验收集、全量 59，红名相对 DI 开始前的基线**新增 0、消失 0** |

### 唯一一处「被迫多改」：claimFreeGiftbagsOnce 的局部变量改名

函数体内本来就有一个局部变量存 §B§gs.shopGiftbag.enter§B§ 的返回体（原名叫 §B§state§B§），
与新加的 §B§state§B§ 形参同名会**直接语法错**（§B§Identifier 'state' has already been declared§B§）。
已改名为 §B§enterState§B§（语义更准），**8 处代码行**，全在同一个函数内、纯改名零语义变化。
这是本批 12 行差异里的 10 行（另 2 行是签名与解构）。已在模块头注释里写明改名原因。

### 验收读数

| 检查 | 时间 | 结果 |
| --- | --- | --- |
| DI-5 相关 9 文件 | 00:28:50–00:29:10 | **94 / 94 / 0**（与搬前完全一致） |
| 订单线 35 文件 | 00:29:10–00:29:52 | **224 / 208 / 16** —— 多 1 条，见下方「一条偶发红」 |
| 订单线 35 文件（复跑两次） | 00:35:58 / 00:36:45 | **224 / 209 / 15**，两次都干净 |
| 验收集 59 文件 | 00:29:52–00:31:38 | **154 / 136 / 18**，18 条红名与基线逐条一致、顺序一致 |
| 全量 59 文件 | 00:31:38–00:33:36 | **225 / 198 / 27**，27 条红名逐条一致、顺序一致 |
| DI 全部专项 + 新专项 | 00:33:36–00:33:41 | **64 / 64** |
| 打包 / 基线 / 契约 | 00:33:41–00:33:42 | **17 / 17** |
| 调用点实参断言 | — | **5 / 5**，且本批 3 个主函数**全部自动纳入自维护口径**（形参 6/5/5，实参全对） |
| 三个负向探针 | — | 分别删掉三个函数的 §B§state§B§ 实参 → 各自变红并报 §B§expected 6/5/5, actual 5/4/4§B§；还原后 5 / 5 |
| 反向对照（三个新模块逐个移出） | 00:24:04–00:25:14 | §B§video-share-line§B§ 5/5 → **1/0/1** → 5/5；§B§waterwheel-bucket-line§B§ 4/4 → **4/0/4** → 4/4；§B§free-giftbag-line§B§ import ✅ → **ERR_MODULE_NOT_FOUND** → ✅ |
| 类型门禁 | 收尾 | 致命 **0** / 基线 **0** |
| §B§node --check§B§ | 收尾 | 6 / 6 |
| 对外导出 | 收尾 | 仍 **50 个** |
| 打包清单 | 收尾 | §B§merge-pkg§B§ closure +3 / package.json +3，复跑 0 新增 |
| 循环依赖 | — | 无（§B§waterwheel-bucket-line§B§ → §B§video-share-line§B§ 单向） |

### 一条偶发红（不是本批引入，已取证）

00:29 那次订单线跑出 16 红，多出来的是一条**不在基线里**的
§B§concurrent account updates preserve one atomic history snapshot§B§（§B§work/customer-order-flower-currency-history.test.mjs:104§B§）。
取证如下：

1. 该用例**在 DI-4a 的 35 文件基线里是绿的**（原文 §B§ok 14§B§）；
2. 该模块与测试文件**最后一次提交是 §B§b4e2d75§B§（2026-12-04）**，本批 §B§git diff§B§ 里完全没有它们；
3. **单条隔离连跑 20 次，0 次失败**；
4. **35 文件整组复跑 2 次，都是 224 / 209 / 15、都不含它**。

⇒ 判定为**既有偶发**（它起 8 个并发 §B§Promise.all§B§ 抢写同一个 JSON 文件，属并发写竞争），
与本批搬迁无关。已记入 notes §22。**不修**（属阶段二欠账第 1 项）。

### 本批踩的坑

1. **§B§read§B§ 工具给的 §B§totalLines§B§ 与「§B§split("\n").length - 1§B§」正好差 1**（前者含末行、后者因为末尾有空串会少算）。
   我第一次拿 §B§read§B§ 的 §B§lines§B§ 数组去拼文件，把 60 行的 §B§automation-state.mjs§B§ 拆成了 59 行，断言当场拦住。
   **规矩：所有行数断言一律用 node 的 §B§split("\n").length - 1§B§，不要用编辑器视图的行号。**
2. **多行调用末尾若是 §B§}§B§ 而不是 §B§,§B§，别把实参塞进大括号里**：
   §B§claimConfiguredVideoShares§B§ 的调用是 §B§{ videoRewardSettings, syncValue }§B§ 多行写法，
   我第一版把 §B§automationState,§B§ 插在 §B§syncValue,§B§ 之后、§B§}§B§ 之前 —— 结果 §B§automationState§B§ 变成了**选项对象的属性**而不是第 5 个实参，
   arity 断言立刻报 §B§claimConfiguredVideoShares expected 5 actual 4§B§。正确写法是 §B§}, automationState);§B§（在对象闭合之后）。
   **这次是 arity 断言兜住的，不是我看出来的。**
3. **§B§state§B§ 形参名必须真叫 §B§state§B§**：我一度把 §B§claimFreeGiftbagsOnce§B§ 的形参写成 §B§enterState§B§（想跟局部变量区分），
   自维护口径只认「尾参字面是 §B§state§B§」⇒ 那个函数就**悄悄不在检查范围内**了。
   已改回 §B§state§B§ 形参 + 局部变量保留 §B§enterState§B§（两者不冲突，因为在不同作用域层级）。

## DI-6（2026-12-10 01:00–01:50）：状态文档线 + 心跳/公会土地线，DI 系列收尾

本批是 DI 系列**最后一批**，也是单函数最大的一批（状态文档生成 1629 行）。搬完后主文件只剩「周期编排 + 状态宿主」，
阶段一的拆分目标达成。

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
状态清单进度：DI-1(1) + DI-2(3) + DI-3(6) + DI-4a(1) + DI-4b(1) + DI-5(3) + DI-6(5) = **20 / 20** —— 状态清单做完。
被搬出的函数累计 **29 个、约 5253 行**。

### 本批最特殊的两个点

**① 「读上一轮、写本轮」的缓存必须和它的写端一起搬。**
`readStatusDocumentContext`（读，带 5 分钟 TTL）与 `rememberStatusDocumentContext`（写端落盘成功后回填）
是一对，中间还有 `readLastActionWaterDropFlow` 依赖前者。只搬一半，另一边的缓存就成为主文件里的孤儿 Map。
四个 helper + 主函数一起进同一个模块，共用同一份 `state`。

**② 两处「局部变量与 state 形参同名」的被迫改名。**
`writeStatusDocuments` 和 `printSummary` 函数体里本来就有一个局部变量存 `getState(syncValue)` 的返回值（原名叫 `state`），
与新加的 `state` 形参会**直接语法错**（`Identifier 'state' has already been declared`）。
已改名为 `gardenSnapshot`（语义更准：它就是花园快照），合计 **39 处代码行**（27 + 12），
全在两个函数内部、纯改名零语义变化。这是本批 9 行 / 3 行差异之外的全部改动。

### 加了第 16 条硬规矩：模板字符串里的 `${}` 是代码，扫描器不能整段抹掉

生成 import 块时我的「抹掉字符串」扫描器把整个模板字符串都当字符串抹了，
于是**凡是在模板里被调用的函数**（`escHtml(formatCompletedCount(order))` 这类，状态文档里成百上千处）
都被判成「没用到」⇒ 漏了 9 个 import。`node --check` 全过（语法没问题），**类型门禁一枪打中 11 处 `TS2304`**。

**规矩**：自己写源码扫描器时，模板字符串里的 `${}` 内部是代码，
要保留（本批的 `stripKeepTemplateExpr` 就是干这个的）。
更实用的做法：**别用自制扫描器去算 import，让类型门禁算** —— 它本来就是把这件事做对的工具。

### 第 17 条硬规矩：难点不在「搬」而在「证明产物一字不差」

状态文档是本项目唯一一个**把内部状态渲染成用户可见文件**的出口（HTML / MD / JSON 三份）。
它「读上一轮、写本轮」，且大量字段是条件渲染 —— 光跑测试绿了，完全可能是「少渲染了一批行、行数变了但没人发现」。

所以本批的核心验收是**搬前搬后逐字节比对**，做法见 notes §23。要点：

1. 把 HEAD 版主文件用 `git show` 导出到 `work/_di6-baseline-dryrun.mjs`（同层才能解析相对 import），跑完即删；
2. 同一份 `syncValue` + 同一个 `nowMs`；
3. **两步序列**：先写一轮、再改上下文写第二轮 —— 只有第二轮才走到「读上一轮」的路径；
4. 两个非确定输入必须固定：进程启动时间（`runHistory.startedAt`）、输出目录（文档里会写绝对路径）；
5. 四个场景 × 两步 × 三份产物，**全部逐字节一致**。

### 删除过渡别名（DI-4a 埋的收尾条件）

DI-4a 在主文件留了一行 `const runHistory = automationState.runHistory;` + 一行 `DI-4 过渡` 标记，
并写死「DI-6 搬 writeStatusDocuments 时删」。
本批 `writeStatusDocuments` 搬走后，8 处直读改成从注入的 `state` 解构，别名与标记**全部删除**。

**唯一一次修改「恰好 1 处」那条断言**，改成「恰好 0 处」，理由写在测试里：
这是 DI-4a 就写死的收尾条件，本批正是那个场景。

### 验收读数

| 检查 | 时间 | 结果 |
| --- | --- | --- |
| 导入主文件的 15 个测试文件 | 01:41 | **144 / 144 / 0** |
| 订单线 35 文件 | 01:30–01:31 | **224 / 209 / 15**，15 条红名与 `di4a-order-final.txt` 逐条一致、顺序一致 |
| 验收集 59 文件（`--test-name-pattern=runGardenCycle`） | 01:31–01:33 | **154 / 136 / 18**，18 条红名与 `_base59d.txt` 逐条一致、顺序一致 |
| 全量 59 文件 | 01:33–01:35 | **225 / 198 / 27**，27 条红名与 `_full-b9-reds.txt` 逐条一致、顺序一致 |
| **状态文档逐字节比对** | 01:26 | 四场景 × 两步 × 三份产物（HTML 22635B / MD 8428B / JSON 71941B）**全部一致** |
| DI 全部专项 | 01:39 | **94 / 94** |
| 新增 DI-6 专项 | 01:38 | **5 / 5** |
| 调用点实参断言 | 01:38 | **6 / 6**（含新增的 `statusWriter` 间接点断言） |
| 打包 / 基线 / 契约 | 01:47 | **28 / 28**（含 `system-package-plan`） |
| 三个负向探针 | 01:43 | 直调点删 state → 自维护口径红；**间接点删 state → 自维护口径仍绿、新断言红**；工厂少一个字段 → 4 条专项红。还原后全绿 |
| 反向对照（三个新模块移出） | 01:41 | 15 / 15 → **8 个用例里有 3 个装载失败** → 15 / 15 |
| 类型门禁 | 收尾 | 致命 **0** / 基线 **0** |
| `node --check` | 收尾 | 9 / 9 |
| 对外导出 | 收尾 | 仍 **50 个**（三个函数仍可从主文件 import） |
| 打包清单 | 收尾 | `merge-pkg` closure +0 / package.json +3，复跑 0 新增 |
| 循环依赖 | — | 无（`print-summary-line` → `status-document-store` 单向） |

### 阶段一收尾结论

主文件 **11245 → 3643 行（−67.6%）**。剩下的内容是：
1. **周期编排** — `runGardenCycle`（约 1300 行，下一步可以整块搬成 `cycle-orchestrator`）；
2. **状态宿主与接线** — `automationState` 创建、import 块、导出表、`mainInternal` / `main` 入口。

没有别的「业务功能」还住在主文件里了。**阶段一目标（改任一业务功能不需要打开主文件）达成。**

### 本批踩的坑

1. **模板字符串里的 `${}` 被当字符串抹掉 → 漏 import 9 个**（见第 16 条硬规矩）。
2. **`renameBareState` 的负向后顾 `(?<![\w$.])` 漏掉 `...state.x`**：
   `...state.recommendation.plantFlower,` 前面是点号（spread 的第三个点），被判定为「属性访问」跳过，
   导致搬过去的模块里还留着一处 `state.recommendation` 指向错误对象 ⇒ 运行期 `TypeError`。
   **规矩：改名扫描要单独检查 `...` 展开写法。**
3. **`assert.rejects` 包同步函数**：`writeStatusDocuments` 是同步函数，同步抛出的错误会直接逃出 `assert.rejects`，
   测出来的红是「断言用错」而不是「代码错」。改用 `assert.throws`。
4. **PowerShell 里 §B$files` 变量展开失败**时 `node --test $files` 会变成「无参全项目跑」，
   跑出 2545 条用例、172 红，差点误报回归。**规矩：跑固定清单一律用 node 脚本 §B$spawnSync` 传参，别靠 PowerShell 拼。**
5. **`_base59d.txt` 是 UTF-16LE**（§B$LASTEXITCODE` 重定向的产物），
   按 UTF-8 读会得到一堆 null 字节、基线红名数算成 0。**规矩：读历史读数先用前几千字节里 0x00 的数量探测编码。**

## 18.22 P2 补拆：阶段一收尾后补搬 4 项业务（2026-12-15）

阶段一收尾（18.21）后，lead 巡检发现主文件里还留着 4 项**业务代码** —— 它们既不是「周期编排」也不是「状态宿主」，
只是阶段一收尾时漏掉了。本批按 lead 的 4 项要求补搬：只搬家 + 按 DI 规矩补 state 实参，
不改逻辑、不改默认值、不新增状态字段，**`work/automation-state.mjs` 未改（仍 76 行）**。

### 搬了什么

| 项 | 函数 | 新模块 | 模块行数 | 逐字差异 |
| --- | --- | --- | ---: | ---: |
| ① | `runCyclicNoteTaskHandler`(67) + `autoHandleCyclicNote`(244) | `work/cyclic-note-line.mjs` | 360 | 3 + 2 = 5 |
| ② | `autoUpgradeFlowers`(72) | `work/flower-upgrade-line.mjs` | 93 | 2 |
| ③ | `logPlantSelectionParsed`(73) | `work/plant-selection-log.mjs` | 95 | 1 |
| ④ | `mainInternal` 三个一次性命令（orders-status / plant-one / plant-empty\|plant-all-empty） | `work/cli-command-line.mjs` | 185 | 2（另 131 行相同） |

主文件 **3643 → 3067 行**（−576）。对外导出仍 **50 个**。

### 逐字差异（每项都能逐行对上）

- ① `runCyclicNoteTaskHandler`：签名尾加 `state` + 体内 2 处 `automationState`→`state` = **3 行**；
  `autoHandleCyclicNote`：签名尾加 `state` + 调用 `runCyclicNoteTaskHandler` 处补 `state` = **2 行**；
  主文件 `runGardenCycle` 调用点补 `automationState`。
- ② `autoUpgradeFlowers`：签名尾加 `state` + 体内 1 处 `automationState.activeAutomationModuleHealth`→`state.activeAutomationModuleHealth` = **2 行**；
  主文件调用点补 `automationState`。
- ③ 仅函数签名加 `export`（函数体 73 行一字未改）= **1 行**。
- ④ 见下节：orders-status 10 行中 8 行逐字相同、仅 2 处 `automationState`→`state`；
  plant-one 50 / 50、plant-empty 73 / 73 逐行相同（只忽略缩进）。

### 测试调用点改动（3 个既有测试文件）

- `work/cyclic-note-flow.test.mjs`（+13/−9）：加 `createAutomationState` import、造一份 `cyclicNoteState`，9 个调用点末尾补实参。
- `work/automation-module-health.test.mjs`（+7/−5）：新增 import，5 个 `autoUpgradeFlowers` 调用点补 `createAutomationState()`。
- `work/inspect-garden-cycle.flower-upgrade-and-order-milestone.test.mjs`（+6/−5）：5 个调用点补 `createAutomationState()`。
- `work/dryrun-callsite-arity.test.mjs` **未改**：源码断言以主文件 import 闭包为扫描对象，新模块自动纳入。

### ④ 行为一致性的确认方式（lead 要求说明）

一次性命令没有既有测试，不能靠「测试绿」；做了三层取证：

1. **搬前搬后逐行比对**：批④前留了一份 3185 行主文件副本（`runtime/tmp/_p2-pre4-main.mjs`，只读参照，收尾已删），
   把三段 if 块与 `work/cli-command-line.mjs` 三个函数体做「只忽略缩进」的行级比对：
   - orders-status：10 行 / 相同 8 / 不同 2（仅 `automationState`→`state` 这两行，DI 规矩所致）
   - plant-one：50 / 50 相同
   - plant-empty：73 / 73 相同
   - 合计 **131 行相同、2 行仅改名**；模块里新增的只有「签名 + 从 context 解包 3 行 + 空行 + return」这套外壳。
2. **静态清单**：环境变量（`LAND_ID`、`FLOWER_ID`、`LAND_IDS`、`NO_PLANT_FALLBACK`、`ACTION`）、
   报错文案（7 条）、step 名（`orderFlowerEnter`、`ordersStatus` 上下文、`plantOnePlan`、`plantOneVerify`、`plantOne`、
   `plantEmptySkip`、`plantEmptyPlan`、`plantEmptyVerify`、`plantEmpty`）在新模块里逐字保留，22 项全在。
3. **假 ws 冒烟**（临时脚本，不连账号、不跑 once，**22 / 22 通过**）：
   - orders-status：只发 `gs.orderFlower.enter` 后 `close`；进入失败时报 `Order flower enter failed: ...`；两份状态文档落盘；
   - plant-one：请求序列 = `lazySync → plant(1001,23001) → refresh`；step 与返回值形状不变；无空地时报原错；
   - plant-empty 批量成功：`lazySync → plantBatch(1001,1002) → refresh`，`plantedBy=plantBatch`；
   - plant-empty 批量失败：`lazySync → plantBatch → plant(1001) → plant(1002) → refresh`，`plantedBy=plant`（逐块 fallback 原样保留）；
   - `NO_PLANT_FALLBACK=1`：不再逐块，直接报 `Plant batch failed: "batch rejected"`；
   - 无空地：只打 `plantEmptySkip`、**零请求**。

### 读数

| 检查 | 结果 |
| --- | --- |
| 订单线 35 文件 | **224 / 209 / 15**，15 条红名与 `_di6-order-reds.txt` 逐条一致、顺序一致 |
| 验收集 59 文件（`--test-name-pattern=runGardenCycle`） | **154 / 136 / 18**，18 条与 `_di6-verify-reds.txt` 逐条一致、顺序一致 |
| 全量 59 文件 | **225 / 198 / 27**，27 条与 `_di6-full-reds.txt` 逐条一致、顺序一致 |
| P2 相关专项 18 文件 | 114 / 111 / 3；3 条红（module health 1 条 + cyclic note 2 条）均在 `_di6-full-reds.txt` 基线内 |
| 打包 / 源码包 4 文件 | **24 / 24** |
| 类型门禁 | 致命 **0** / 基线 0 |
| `node --check` | 9 / 9（主文件、4 新模块、3 改测试、package-green） |
| 对外导出 | **50 个** |
| 调用点 arity | 自维护口径自动纳入 `autoHandleCyclicNote`(6/1/[6])、`runCyclicNoteTaskHandler`(8/1/[8])、`autoUpgradeFlowers`(5/1/[5])、`runOrdersStatusCommand`(5/1/[5])；两个种植命令尾参是 `options`，人工核对调用点 5 实参 + 冒烟覆盖 |
| 打包登记 | `merge-pkg.mjs` closure +4、package.json +4 条 `node --check`；`package-green.mjs` 553 → 557 行 |
| 反向对照 | 4 个新模块逐个移出 → 均 `ERR_MODULE_NOT_FOUND` 装载失败（16 用例里 10–11 红）→ 复原 **29 / 29** |
| 无循环依赖 | 新模块只依赖既有底层模块；主文件单向 import 它们 |

### 未做 / 边界

- **未跑真机**、未跑 once、未连账号（lead 明确要求）。
- 未改 `automation-state.mjs`、未新增状态字段；④ 的 `state` 只透传给 `logOrderStatusParsed` / `writeStatusDocuments`。
- 未提交（按分工由 lead 统一提交）。
- 巡检发现工作树混着 530.0.16 游戏包升级等无关改动，**本批未做也未 revert**；之后由别的作业以
  `83f4f13` / `4866c4c` / `a72193c` 提交，收尾时工作树只剩本批改动。

### 本批踩的坑

1. **`runOrdersStatusCommand` 里 2 处 `automationState` 忘改 `state`**：`node --check` 全过，类型门禁报 2 处 TS2304。又一次证明门禁排第一。
2. **PowerShell 吃掉空字符串参数**：`node runner.mjs list out "" baseline` 里 `""` 被丢弃 ⇒ `pattern` 变成基线文件路径，
   跑出「35 tests / 35 pass」的假绿。**可选参数用 `-` 占位，且看到数字先核对口径（文件数、pattern 是否生效）。**
3. **后台作业里 `| Out-String` 会缓冲输出**：等待时只看到第一行，以为卡住。属显示问题，不是执行问题；最终结果完整。
