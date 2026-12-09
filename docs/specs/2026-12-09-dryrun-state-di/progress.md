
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
