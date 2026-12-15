# 验收记录：dryrun 状态依赖注入化

> 自动验收 / 人工验收分开记。未验证的绝不标通过。

## DI-1（福利宝箱冷却表）

### 自动验收（全部实测）

| 验收项 | 命令 | 结果 |
| --- | --- | --- |
| 验收集红名零变化 | `node --test --test-name-pattern=runGardenCycle work/inspect-garden-cycle.*.test.mjs` | ✅ 154 / 136 / 18，新增 0 / 消失 0 / 顺序一致 |
| 全量红名零变化 | `node --test work/inspect-garden-cycle.*.test.mjs` | ✅ 225 / 198 / 27，新增 0 / 消失 0 / 顺序一致 |
| 专项用例 | `node --test work/benefit-box-line.test.mjs` | ✅ 6 / 6 |
| 领域回归 | `benefit-box-state` + `system-action-log` + `runtime-setting-resolvers` + 新增用例 | ✅ 40 / 40 |
| 打包闭包 | `system-package-plan.test.mjs` | ✅ 7 / 7 |
| 运行期产物基线 | `runtime-artifact-baseline.test.mjs` | ✅ 4 / 4 |
| 游戏接口契约 | `automation-game-contract.test.mjs` | ✅ 6 / 6 |
| 类型门禁 | `node tools/typecheck.mjs` | ✅ 致命 0 / 基线 0 |
| 语法检查 | `node --check` 4 个文件 | ✅ 4 / 4 |
| 反向对照 | 移出 `work/automation-state.mjs` | ✅ 1/0/1（全红）→ 移回 6/6 全绿 |
| 对外导出数 | `import("work/inspect-garden-dryrun.mjs")` | ✅ 仍 50 个 |
| 循环依赖 | 静态遍历 work/*.mjs import 闭包 | ✅ 无 |

### 人工验收（未做）

- ❌ **实机验证未做**。本批是纯内部重构（不发任何新请求、不改任何默认值、冷却毫秒数不变），
  按 §18.5「未跑过真机的功能不进生产」——但本批不涉及新功能，只在既有链路上把全局变量改成参数。
  若 lead 要求实机，需在 9905 上跑一次 once 观察 `benefitBoxReceiveError` 与 `benefitBoxActionFailed` 日志字段是否与改前一致。

### 未验证 / 已知缺口

- 多账号共用同一份状态的口径**未被测试覆盖**（现状是所有账号共用一份 `automationState`，与改前的全局变量语义一致，但没有对应用例）。
- 崩溃重启后冷却清空的行为**未被测试覆盖**（现状：内存态，重启即清，与改前一致）。

## DI-2（里程碑档位冷却表 + 每日任务两处状态）

### 自动验收（全部实测，两次写盘各跑一遍）

| 验收项 | 命令 | 第一次写盘（里程碑） | 第二次写盘（每日任务） |
| --- | --- | --- | --- |
| 验收集红名零变化 | `node --test --test-name-pattern=runGardenCycle work/inspect-garden-cycle.*.test.mjs` | ✅ 154 / 136 / 18，新增 0 / 消失 0 / 顺序一致 | ✅ 154 / 136 / 18，同上 |
| 全量红名零变化 | `node --test work/inspect-garden-cycle.*.test.mjs` | ✅ 225 / 198 / 27，新增 0 / 消失 0 / 顺序一致 | ✅ 225 / 198 / 27，同上 |
| 专项用例 | `node --test work/order-milestone-line.test.mjs` / `work/daily-task-line.test.mjs` | ✅ 5 / 5 | ✅ 8 / 8 |
| 领域回归 | 两份专项用例 + `benefit-box-line` + `daily-task-state` + 既有里程碑测试 | ✅ 17 / 17 | ✅ 39 / 39 |
| 打包闭包 | `system-package-plan.test.mjs` | — | ✅ 7 / 7（DI-2 合计 17 / 17） |
| 运行期产物基线 | `runtime-artifact-baseline.test.mjs` | — | ✅ 4 / 4 |
| 游戏接口契约 | `automation-game-contract.test.mjs` | — | ✅ 6 / 6 |
| 类型门禁 | `node tools/typecheck.mjs` | ✅ 致命 0 / 基线 0 | ✅ 致命 0 / 基线 0 |
| 语法检查 | `node --check` | ✅ 5 / 5 | ✅ 6 / 6 |
| 反向对照 | 移出 `work/automation-state.mjs` / `work/daily-task-line.mjs` | ✅ 2/0/2（全红）→ 移回 11/11 全绿 | ✅ 1/0/1（全红）→ 移回 8/8 全绿 |
| 对外导出数 | `import("work/inspect-garden-dryrun.mjs")` | ✅ 仍 50 个 | ✅ 仍 50 个 |
| 打包清单同步 | `node runtime/tmp/merge-pkg.mjs` | ✅ closure +1 / package.json +1 | ✅ closure +1 / package.json +1 |

### 人工验收（未做）

- ❌ **实机验证未做**。本批与 DI-1 同性质：纯内部重构（不发任何新请求、不改任何默认值、
  冷却与节流毫秒数一字未动），只在既有链路上把两个全局变量改成参数。
  若 lead 要求实机，需在 9905 上跑一次 once，观察 `dailyTaskEnterSkip` / `dailyTaskActionFailed` /
  `orderMilestoneActionFailed` 三类日志字段是否与改前一致。

### 未验证 / 已知缺口

- `autoHandleDailyTasks` 走「进入失败」分支时**只打日志、不写冷却**（原行为如此，本批未改）。
  这意味着如果进面板连续失败，只有 5 分钟节流在挡，而不是 10 分钟冷却。**属于原设计，已记录不改**（§18.4）。
- 每日任务专项用例只覆盖「当日任务数据」与「隔日数据」两种同步包形状，
  未覆盖 `taskTot.dly` 完全缺失、`score` 缺失（走自算下限）等稀有形状——这些由既有 `daily-task-state.test.mjs` 覆盖。
- 多账号共用同一份 `automationState` 的口径仍未覆盖（与 DI-1 相同）。

## DI-3（六个小状态：邮件 / 签到 / 视频订单 path B / 等级奖励 / 周活跃 / 花艺达档）

### 自动验收（全部实测，三次写盘各跑一遍）

| 验收项 | 命令 | 第 1 次（邮件） | 第 2 次（签到+视频） | 第 3 次（三条薄壳） |
| --- | --- | --- | --- | --- |
| 验收集红名零变化 | `node --test --test-name-pattern=runGardenCycle work/inspect-garden-cycle.*.test.mjs` | ✅ 154 / 136 / 18 | ✅ 154 / 136 / 18 | ✅ 154 / 136 / 18 |
| 全量红名零变化 | `node --test work/inspect-garden-cycle.*.test.mjs` | ✅ 225 / 198 / 27 | ✅ 225 / 198 / 27 | ✅ 225 / 198 / 27 |
| 红名逐条比对 | 与 `_pre-b9-reds.txt` / `_full-b9-reds.txt` 比 | ✅ 新增 0 / 消失 0 / 顺序完全一致 | ✅ 同 | ✅ 同 |
| 专项用例 | `node --test work/mail-line.test.mjs` 等 6 个 | ✅ 5 / 5 | ✅ 4 / 4 + 3 / 3 | ✅ 12 / 12 |
| DI 全部专项合并 | 10 个测试文件一起跑 | — | — | ✅ 55 / 55 |
| 打包闭包 | `system-package-plan.test.mjs` | — | — | ✅ 7 / 7（DI-3 合计 17 / 17） |
| 运行期产物基线 | `runtime-artifact-baseline.test.mjs` | — | — | ✅ 4 / 4 |
| 游戏接口契约 | `automation-game-contract.test.mjs` | — | — | ✅ 6 / 6 |
| 类型门禁 | `node tools/typecheck.mjs` | ✅ 致命 0 | ✅ 致命 0 | ✅ 致命 0（收尾再跑） |
| 语法检查 | `node --check` | ✅ 4 / 4 | ✅ 6 / 6 | ✅ 15 / 15（收尾全量复跑） |
| 反向对照 | 逐个把新模块移出 `work/` | ✅ 1/0/1 → 5/5 | ✅ 1/0/1 → 4/4 与 3/3 | ✅ 三组各 1/0/1 → 4/4 |
| 对外导出数 | `import("work/inspect-garden-dryrun.mjs")` | ✅ 50 | ✅ 50 | ✅ 50 |
| 打包清单同步 | `node runtime/tmp/merge-pkg.mjs` | ✅ +1 / +1 | ✅ +2 / +2 | ✅ +3 / +3 |

### 人工验收（未做）

- ❌ **实机验证未做**。本批与 DI-1/DI-2 同性质：纯内部重构（不发新请求、不改默认值、
  冷却与节流毫秒数一字未动、开关默认值一字未动），只在既有链路上把六个全局变量改成参数。
  若 lead 要求实机，需在 9905 上跑一次 once，比对 `mailClaimFailed` / `dailySignCycleFailed` /
  `levelRewardCycleFailed` / `taskExtraCycleFailed` / `collectionCycleFailed` /
  `videoOrderPathBNotWired` 六类日志是否与改前一致。

### 未验证 / 已知缺口

- **签到 / 等级奖励 / 周活跃 / 花艺达档四条线的「冷却生效 / 冷却解除」行为未在本批重复验证**：
  那些判定在对应的 `sign-claim.test.mjs`、`level-reward.test.mjs` 等里，是把 tracker 直接传进
  `runXxxRound` 测的。本批专项用例只证明「记账本确实来自注入的 state」，不重复测下游判定 ——
  这一点在用例文件头部已写明，避免以后误以为覆盖过了。
- **邮件线是唯一做了完整冷却闭环的**（失败写冷却 → 冷却挡住下一轮 → 冷却过期恢复 → 两份状态隔离）。
- `VIDEO_ORDER_PATH_B_WARNED` 的口径已用两条用例守住：「同一个状态连调三次只打一行日志」
  （全局只打一次的语义没变）、「两份状态各打一行」（与改前 `?cache-bust` 出多份 dryrun 时的行为一致）。
- 多账号共用同一份 `automationState` 的口径仍未覆盖（与 DI-1 相同）。

## DI-4a（运行历史 + 订单状态解析 + 普通居民订单线）

### 自动验收（全部实测）

| 验收项 | 命令 | 结果 |
| --- | --- | --- |
| 全量红名零变化 | `node --test work/inspect-garden-cycle.*.test.mjs` | ✅ 225 / 198 / 27，新增 0 / 消失 0 / 顺序一致 |
| **订单线红名零变化** | `node --test`（35 个订单线测试文件） | ✅ **224 / 209 / 15**，15 条红名逐条一致、顺序一致 |
| 验收集 | `node --test --test-name-pattern=runGardenCycle …` | ⚠️ 154 / 135 / 19 —— 多出的 1 条**已用改动前代码复现，非本批引入**（水车时钟敏感用例） |
| 调用点源码断言 | `node --test work/dryrun-callsite-arity.test.mjs` | ✅ 4 / 4（改前跑是 3 红 1 绿，证明它真的在检查） |
| 运行历史状态 | `node --test work/run-history-state.test.mjs` | ✅ 6 / 6 |
| DI 全部专项 | 10 个 DI 测试文件 | ✅ 53 / 53 |
| 打包闭包 | `system-package-plan.test.mjs` | ✅ 7 / 7（合计 17 / 17） |
| 类型门禁 | `node tools/typecheck.mjs` | ✅ 致命 0 / 基线 0 |
| 语法检查 | `node --check` 6 文件 | ✅ 6 / 6 |
| 反向对照 | 逐个移出 3 个模块 | ✅ 全红 → 移回全绿 |
| 对外导出 | `import("work/inspect-garden-dryrun.mjs")` | ✅ 仍 50 个 |
| 打包清单同步 | `merge-pkg.mjs` | ✅ closure +2 / package.json +2；收尾复跑 0 新增 |

### 人工验收（未做）

- ❌ 实机验证未做（与前三批同性质：不发新请求、不改默认值、不改冷却毫秒数）。
  但本批**把「本次启动记录」的存储位置从主文件变量换成了状态对象字段**，若要做实机，
  需在 9905 上跑一次 once，确认 `outputs/order-status.json` 里 `runHistory` 段与改前一致（字段、条数、启动时间文案）。

### 未验证 / 已知缺口

- **验收集的 19 红里 1 条是时钟敏感的既有失败**（水车收桶），尚未进 `known-red-baseline.md`。
  这意味着「验收集 18 红」这个数字**在一天中的某些时段会变成 19** —— 以后拿它当基线要先确认这条。
- 订单线基线口径已修正：之前口头报的 **219 / 205 / 14** 复现不出来（当时没记文件清单）；
  现在把 **35 个文件钉死在 `runtime/tmp/_di4a-order-files.txt`**，实测 **224 / 209 / 15**，以这个为准。

## DI-4b（特价 / 视频订单提交线）

### 自动验收（全部实测）

| 验收项 | 命令 | 结果 |
| --- | --- | --- |
| 全量红名零变化 | `node --test work/inspect-garden-cycle.*.test.mjs` | ✅ 225 / 197 / 28 = 基线 27 红 + 1 条已登记的既有红（水车收桶）；新增 0 / 消失 0 / 顺序一致 |
| **订单线红名零变化** | `node --test`（35 个文件，清单钉死在 runtime/tmp/_di4a-order-files.txt） | ✅ **224 / 209 / 15**，15 条红名逐条一致、顺序一致 |
| 验收集红名零变化 | `node --test --test-name-pattern=runGardenCycle`（59 个文件） | ✅ 154 / 135 / 19，19 条红名与 DI-4a 那次逐条一致、顺序一致 |
| 视频单失败冷却状态 | `node --test work/video-order-failure-cooldown.test.mjs` | ✅ 5 / 5 |
| 调用点源码断言 | `node --test work/dryrun-callsite-arity.test.mjs` | ✅ 4 / 4 |
| **调用点断言真的覆盖新函数**（lead 要求） | 临时删掉调用点那条 state 实参后重跑 | ✅ 变红并报 `{"name":"autoSubmitSpecialOrders","expected":8,"actual":7}`；改回后 4 / 4 |
| 打包 / 基线 / 契约 | 3 个测试文件 | ✅ 17 / 17 |
| 类型门禁 | `node tools/typecheck.mjs` | ✅ 致命 0 / 基线 0 |
| 语法检查 | `node --check` 4 文件 | ✅ 4 / 4 |
| 反向对照 | 移出 work/special-order-submit-line.mjs | ✅ 1 / 0 / 1（装载失败）→ 移回 5 / 5 |
| 对外导出 | `import("work/inspect-garden-dryrun.mjs")` | ✅ 仍 50 个 |
| 打包清单同步 | `merge-pkg.mjs` | ✅ closure +1 / package.json +1 |

### 人工验收（未做）

- ❌ 实机验证未做（与前几批同性质：**不发新请求、不改默认值、不改冷却毫秒数**）。
- 本批唯一的运行期语义变化是「冷却表的持有者从主文件全局变量变成状态对象字段」。
  若要做实机：在 9905 上跑一次 once，观察特价/视频订单在服务端拒绝后的 5 分钟冷却是否照旧
  （日志里同一槽位 5 分钟内只出现一次失败）。

### 未验证 / 已知缺口

- **「全量 27 红」这个基线本身会漂移到 28**：work/inspect-garden-cycle.waterwheel-bucket.test.mjs（水车收桶）
  在全量跑里这轮也是红的。以后报全量读数必须注明是否含这条。
- 冷却专项只覆盖**读端语义**（键拼法、窗口边界、非视频动作、两份状态隔离、漏传即抛）。
  **写端**（autoSubmitSpecialOrders 里 3 处失败写 set、1 处成功清 delete）靠订单线 35 文件的既有用例兜底，
  没有专门用例直接断言「失败后表里确实多了这一条」——需要构造完整的订单同步夹具，本批未做，已记 notes §15。
- 跨进程/多账号共用同一份 automationState 的口径仍未覆盖（与 DI-1 起各批相同）。

## DI-4c（顾客订单线）

### 自动验收（全部实测，时间 2026-12-09 23:36～23:42 Asia/Shanghai，顺序执行不并发）

| 验收项 | 命令 | 结果 |
| --- | --- | --- |
| 全量红名零变化 | `node --test work/inspect-garden-cycle.*.test.mjs`（59 文件） | ✅ 225 / 197 / 28 = 基线 27 红 + 水车那条已登记既有红；28 条红名逐条一致、顺序一致 |
| **订单线红名零变化** | `node --test`（35 文件，清单钉死在 runtime/tmp/_di4a-order-files.txt） | ✅ **224 / 209 / 15**，15 条红名逐条一致、顺序一致 |
| 验收集红名零变化 | `node --test --test-name-pattern=runGardenCycle`（59 文件） | ✅ 154 / 135 / 19，19 条红名逐条一致、顺序一致 |
| 调用点实参断言 | `node --test work/dryrun-callsite-arity.test.mjs` | ✅ 5 / 5（新增第 5 条：间接调用点） |
| **称「已覆盖」的负向取证** | 删直调点实参 → 跑断言；删间接点实参 → 跑断言 | ✅ 直调点红 `[{"name":"autoSubmitCustomerOrders","expected":7,"actual":6}]`；间接点红「实际 6 个」而自维护口径仍绿 ⇒ 两条断言各司其职 |
| DI 全部专项 | 11 个 DI 测试文件 | ✅ 54 / 54 |
| 打包 / 基线 / 契约 | 3 个测试文件 | ✅ 17 / 17 |
| 类型门禁 | `node tools/typecheck.mjs` | ✅ 致命 0 / 基线 0（**期间抓到一处漏 import：requestSync**） |
| 语法检查 | `node --check` 3 文件 | ✅ 3 / 3 |
| 反向对照 | 移出 `work/customer-order-line.mjs` 后跑 `customer-order-t4.test.mjs` | ✅ 8 / 8 → 1 / 0 / 1（装载失败）→ 移回 8 / 8 |
| 对外导出 | `import("work/inspect-garden-dryrun.mjs")` | ✅ 仍 50 个 |
| 打包清单同步 | `merge-pkg.mjs` | ✅ 首次 +1，收尾复跑 0 新增 |
| 循环依赖 | 新模块 import 16 个既有模块，无反向 import | ✅ 无 |

### 人工验收（未做）

- ❌ 实机验证未做。本批**不发新请求、不改默认值、不改任何判定阈值**：函数体除「取 `runHistory` 的那一行」与 6 处「第三实参换成 `state`」外逐字未变（806 行里差异 7 行）。
- 若要实机：在 9905 上跑一次 once，确认顾客订单生成/制作/提交三条动作与改前一致，且 `outputs/order-status.json` 的「本次启动记录」里顾客检查/处理条数与改前同量级。

### 未验证 / 已知缺口

- 新模块 875 行属「单一功能域」（顾客订单一条线），按 §18.13 不做结构性拆分。
- `runHistory` 的读者仍有一半留在主文件（状态文档渲染，DI-6 才搬），过渡别名照旧保留；**DI-6 搬 `writeStatusDocuments` 时必须删掉别名并让渲染改用 `automationState.runHistory`**（搜索「DI-4 过渡」可定位）。
- 「全量 27 红」基线仍会在 27/28 之间漂移（水车收桶那条），口径见 DI-4b 一节。


## DI-5（三个跨轮缓存 + 水车收桶线）

### 自动验收（全部实测，2026-12-10 00:24–00:36 Asia/Shanghai，单人无并发）

| 验收项 | 命令 | 结果 |
| --- | --- | --- |
| 全量红名零变化 | `node --test work/inspect-garden-cycle.*.test.mjs`（59 文件） | ✅ 225 / 198 / 27，27 条红名逐条一致、顺序一致 |
| **订单线红名零变化** | `node --test`（35 文件，清单钉死在 runtime/tmp/_di4a-order-files.txt） | ✅ **224 / 209 / 15**，两次复跑都干净（首次读数多 1 条偶发，已在 progress 取证） |
| 验收集红名零变化 | `node --test --test-name-pattern=runGardenCycle`（59 文件） | ✅ 154 / 136 / 18（水车红已由附件 §18.19b 修好，fail 数重新可用） |
| 视频分享最小间隔缓存 | `node --test work/video-share-claim-cache.test.mjs` | ✅ 5 / 5（含「A/A+ 共用同一份」与反证） |
| 调用点实参断言 | `node --test work/dryrun-callsite-arity.test.mjs` | ✅ 5 / 5；本批 3 个主函数**全部自动纳入自维护口径** |
| 三个负向探针 | 分别删掉三个函数的 state 实参 | ✅ 各自变红并报 `expected 6/5/5 actual 5/4/4`；还原 5 / 5 |
| DI 全部专项 + 新专项 | 13 个测试文件 | ✅ 64 / 64 |
| 打包 / 基线 / 契约 | 3 个测试文件 | ✅ 17 / 17 |
| 类型门禁 | `node tools/typecheck.mjs` | ✅ 致命 0 / 基线 0 |
| 语法检查 | `node --check` 6 文件 | ✅ 6 / 6 |
| 反向对照 | 三个新模块逐个移出 | ✅ video-share 5/5→1/0/1→5/5；waterwheel-bucket 4/4→4/0/4→4/4；free-giftbag import ✅→ERR_MODULE_NOT_FOUND→✅ |
| **请求次数不变** | 9 个相关测试文件搬前/搬后各跑一遍 | ✅ 搬前 94/94/0（00:04）、搬后 94/94/0（00:28）；逐字差异表无一行触碰判定/阈值/顺序 |
| 对外导出 | `import("work/inspect-garden-dryrun.mjs")` | ✅ 仍 50 个 |
| 打包清单同步 | `merge-pkg.mjs` | ✅ closure +3 / package.json +3，复跑 0 新增 |
| 循环依赖 | waterwheel-bucket-line → video-share-line 单向 | ✅ 无 |


### 人工验收（未做）

- ❌ **实机验证未做，这是本批最大的缺口**。spec §5 对本批写的是「涉及分享额度，**必须实机验证**（§18.5）」。
  本批只做到了「搬运零语义变化 + 请求次数不变」，没有在 9905 上真跑 once。
  建议 lead 排在 DI-6 之后统一做实机（那时主文件已只剩编排壳，一次 once 能覆盖全部搬迁面）。

### 未验证 / 已知缺口

- **`autoReceiveWaterwheelBuckets` 里 `Math.max(getWaterwheelMaxReceivesPerCycle(), 60)` 那段临期窗口没有固定**：
本批原样搬走没动它。与附件 §18.19b 修掉的那条红同源 —— 另有 9 个测试文件理论上 22:30–24:00 会变红，
  已并入阶段二欠账第 1 项。
- `claimFreeGiftbagsOnce` 的**写端只有既有用例兜底**：本批专项用例覆盖了「A/A+ 共用缓存、失败也写冷却、漏传即抛」，
  但没有直接断言「免费礼包失败后 `freeGiftbagCache` 里确实多了这条」（要造 `gs.shopGiftbag.enter` 的完整夹具）。
- 跨进程/多账号共用同一份 `automationState` 的口径仍未覆盖（与 DI-1 起各批相同）。

## DI-6 验收（2026-12-10）

### 自动验收

| 验收项 | 方法 | 结果 |
| --- | --- | --- |
| **状态文档内容一字不差**（本批核心） | 搬前（HEAD 版主文件）与搬后各跑**两步**、四场景，比对三份产物 | ✅ 四场景 × 两步 × HTML/MD/JSON **全部逐字节一致**（详见 notes §24） |
| 导入主文件的全部测试 | 15 个文件 | ✅ **144 / 144 / 0** |
| 订单线红名零变化 | 35 文件 | ✅ **224 / 209 / 15**，15 条与 `di4a-order-final.txt` 逐条一致、顺序一致 |
| 验收集红名零变化 | `--test-name-pattern=runGardenCycle`，59 文件 | ✅ **154 / 136 / 18**，18 条与 `_base59d.txt` 逐条一致、顺序一致 |
| 全量红名零变化 | 59 文件 | ✅ **225 / 198 / 27**，27 条与 `_full-b9-reds.txt` 逐条一致、顺序一致 |
| 五个状态全部进宿主 | 工厂字段检查 + 隔离用例 | ✅ **5 / 5**（`work/status-document-state.test.mjs`） |
| 调用点实参个数 | 源码断言 | ✅ **6 / 6**（含新增 `statusWriter` 间接点那条） |
| 过渡别名已删 | 源码断言 | ✅ 「DI-4 过渡」标记 **0 处**；主文件里 `runHistory` 顶层绑定 **0 处** |
| 三个负向探针 | 直调点 / 间接点 / 工厂字段 | ✅ 直调点删 state → 自维护口径红；**间接点删 state → 自维护口径仍绿、新断言红**；工厂少字段 → 4 条专项红 |
| 反向对照 | 三个新模块逐个移出 | ✅ 15 / 15 → 8 个用例里 3 个装载失败 → 15 / 15 |
| 类型门禁 | `node tools/typecheck.mjs` | ✅ 致命 **0** / 基线 **0** |
| 语法检查 | `node --check` | ✅ 9 / 9 |
| 对外导出不变 | `_count-exports.mjs` | ✅ 仍 **50 个**（三个函数仍可从主文件 import） |
| 打包登记 | `merge-pkg.mjs` | ✅ package.json +3；复跑 0 新增 |
| 打包 / 基线 / 契约测试 | 6 文件 | ✅ **28 / 28** |
| 无循环依赖 | 人工核对 import 方向 | ✅ `print-summary-line` → `status-document-store` 单向 |

### 未验证 / 不在本批范围

| 项 | 状态 |
| --- | --- |
| 真机（9905）验证 | **未做**。lead 明确把实机验证推迟到阶段二，本批不做 |
| `level-reward-state.test.mjs:447` 那条断言 | **未改**。lead 定的策略是「全部批次做完再动」，DI-6 是最后一批，但该修复属阶段二欠账 |
| 22:30–24:00 临期清桶窗口的 9 个时钟敏感测试文件 | **未改**，阶段二欠账第 1 项 |

### 阶段一达成判据

| 判据 | 结果 |
| --- | --- |
| 状态清单 20 / 20 | ✅ DI-1(1)+DI-2(3)+DI-3(6)+DI-4a(1)+DI-4b(1)+DI-5(3)+DI-6(5) = **20** |
| 主文件只剩「周期编排 + 状态宿主」 | ✅ 3643 行 = 周期编排（`runGardenCycle` 约 1300 行）+ 状态宿主与接线（import 块 / 导出表 / `mainInternal` / `main`） |
| 改任一业务功能不需要打开主文件 | ✅ 已搬出 29 个函数、约 5253 行，覆盖全部 20 个状态 |
| 主文件行数 | 11245 → **3643**（−67.6%） |

## P2 补拆验收（2026-12-15）

lead 在阶段一收尾后追加的 4 项补拆（循环笔记线 / 花艺升级线 / 选花日志 / 主入口三个一次性命令）。

### 自动验收

| 验收项 | 方法 | 结果 |
| --- | --- | --- |
| 4 项都已搬出主文件 | 主文件行数 + 模块行数 + import/调用点 | ✅ 主文件 3643 → **3067**；4 模块 360 / 93 / 95 / 185 |
| ① 循环笔记线逐字差异 | 逐行比对 | ✅ `runCyclicNoteTaskHandler` 3 行 + `autoHandleCyclicNote` 2 行（仅签名 + state 改名/补参） |
| ② 花艺升级线逐字差异 | 逐行比对 | ✅ 2 行（签名 + 1 处 `automationState.`→`state.`） |
| ③ 选花日志逐字差异 | 逐行比对 | ✅ 1 行（仅加 `export`） |
| ④ 三个一次性命令行为一致 | 逐行比对 + 静态清单 + 假 ws 冒烟 | ✅ 131 行相同、仅 2 行 state 改名；静态 22 项全在；冒烟 **22 / 22** |
| 订单线红名零变化 | 35 文件 | ✅ **224 / 209 / 15**，逐条一致、顺序一致 |
| 验收集红名零变化 | 59 文件 + `--test-name-pattern=runGardenCycle` | ✅ **154 / 136 / 18**，逐条一致、顺序一致 |
| 全量红名零变化 | 59 文件 | ✅ **225 / 198 / 27**，逐条一致、顺序一致 |
| 相关专项 | 18 文件 | ✅ 114 / 111 / 3（3 条红均为既有基线红） |
| 打包 / 源码包 | 4 文件 | ✅ **24 / 24** |
| 调用点 arity | 自维护口径 + 人工核对 | ✅ 4 个函数自动纳入；两个种植命令尾参 `options`，调用点 5 实参已核对 |
| 反向对照 | 4 个新模块逐个移出 | ✅ 逐个 `ERR_MODULE_NOT_FOUND` 装载失败 → 复原 **29 / 29** |
| 类型门禁 | `node tools/typecheck.mjs` | ✅ 致命 **0** / 基线 0 |
| 语法检查 | `node --check` | ✅ 9 / 9 |
| 对外导出不变 | `_count-exports.mjs` | ✅ 仍 **50 个** |
| 打包登记 | `merge-pkg.mjs` | ✅ closure +4、package.json +4 条 `node --check` |
| 未改状态宿主 | `work/automation-state.mjs` | ✅ 仍 **76 行**，未新增状态字段 |

### 未验证 / 边界

| 项 | 状态 |
| --- | --- |
| 真机（9905）/ once | **未做**（lead 明确要求本批不跑） |
| ④ 的运行时行为 | 用假 ws 冒烟验证，未连真实服务端；代码逐行比对证明与原分支一致 |
| 提交 | 未提交，按分工由 lead 统一提交 |

### 结论

4 项补拆全部完成，行为与拆分前一致；三组读数零漂移、门禁全绿。主文件 **3067 行**。
