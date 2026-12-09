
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
