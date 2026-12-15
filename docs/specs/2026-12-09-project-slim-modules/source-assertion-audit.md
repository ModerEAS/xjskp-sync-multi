# 源码断言审计 + 29 条既有红逐条定性（2026-12-15 阶段二）

> 对应 AGENTS.md §18.12b 阶段二清单第 5 项「拆分期间被改写的源码断言，逐条确认没被放宽」与第 1 项「29 条既有红逐条定性」。
> 工具：`runtime/tmp/p2-assert-audit.mjs`（拆分期 43 个测试提交的删/增统计）、`runtime/tmp/p2-red-reasons.mjs`（从全量 TAP 输出抽失败摘要）。

## 一、拆分期间被改写的源码断言审计

### 方法

- 取 2026-12-08 起所有改过 `work/*.test.mjs` 的提交（**43 个**）。
- 对每个提交解析 `git show --unified=0`，统计被删/新增的 `assert.*` 行，单独数 `assert.match` / `assert.doesNotMatch`（源码断言）。
- **净减少**（删 > 增）的提交逐条人工看删了什么、换成了什么。

### 量化结果

- **只有 1 个提交**源码断言净减少：`c0b6014`（把 17894 行周期测试拆成 59 个文件）——删 113 / 增 0 是 diff 视角
  （旧文件整体删除、新文件另算路径）；拆分前后**用例总数 222 条逐条一致**（见 `progress.md` 2026-12-09 14:35 节）。
- 其余 42 个提交源码断言均净增或持平：`9bc0098`（第一批拆分）删 342 / 增 343；`d07e646` 删 3 / 增 139；
  `b78f71e` 删 7 / 增 13；`1b27772` 删 1 / 增 2；`06c0076` 删 3 / 增 19；`d75ec5a` 删 5 / 增 5；`8272ba5` 删 4 / 增 8。

### 被删除/改写的源码断言逐条结论

| 提交 | 被删/改写 | 换成了什么 | 结论 |
| --- | --- | --- | --- |
| `d75ec5a` | `account-scheduler.test.mjs`：`runGardenCycle\([^\n]+\{ teamOrderRuntime, accountScheduler \}\)` | 改成 `runGardenCycle\(ws,\s*gsToken,\s*syncValue,\s*cycle,\s*\{\s*teamOrderRuntime,\s*accountScheduler,` | **更严**（固定参数顺序、允许跨行） |
| 同上 | `runtime-artifact-baseline.test.mjs`：`assert.match(source, /requestSync\(/)` | `assert.match(source, /await requestSync\(/)` | **更严** |
| 同上 | `system-queue-dashboard-renderers.test.mjs`：3 条 `T5[\s\S]*…` 文档断言 | 删除（注释留原文+理由）。它们读的 `docs/specs/2026-08-03-console-static-structure-incremental-updates/tasks.md` 在**仓库全部 31 个提交里从未存在**（`git log --all` 无记录，本轮已复核）；三件事另有真实行为断言（queue-collections-view / team-order-archive-view 测试） | **删的是从写下就必红的假断言**，行为覆盖仍在 |
| `b78f71e` | `level-reward-state.test.mjs` 6 条 `dryrun` 源码断言 | 拆成「读具体模块 + 拼接夹具」13 条 | **等价改写**（后又被 `8272ba5` 改到拆分后落点） |
| 同上 | `system-ui-copy.test.mjs`：`record\.input, "disabled", view\.inputDisabled` | 加 `view.thresholdIgnored === true` 分支 | **适配新行为、更严** |
| `b3a44b0` | `mail-state.test.mjs`：`templateCount === 297` | `templateCount >= 297` + 「异常偏小」提示；其余断言（`hoursByTemplate.size > 200`、`get(3) >= 168`、`get(54) === 720`）不变 | **唯一放宽**。理由：官方数据包会增删模板（297→360），写死必红；下界仍能抓「解码失效读成 0」 |
| `06c0076` | `flower-rack-state.test.mjs`：3 条 `reasonText` 断言 | 同数量新文案断言（`双倍金币生效中，收取按 2 倍结算` 等）+ 更多 | **行为改了，断言同步**（非放宽） |
| `172d9a4` | `pearl-and-harvest.test.mjs`：`/greater than 100/` | `/greater than 5/` | 跟默认值 100→5 配套 |
| `d07e646` | 3 条：`PLANT_LAND_GROUP_SIZE`（dryrun 源）/ `fs.appendFileSync(logPath,` / `wrap(...)` | 改读 `sessionSource` / 别的模块 | **只换读取对象**，断言不变 |
| `9bc0098` | 第一批拆分：删 342 / 增 343 | — | **净 +1**，无净删 |
| `b1a3c67` | `time-authority-order-actions.test.mjs`：改读 `readDryrunSourceBundle()` | — | 换读法（+6/−2），断言不变 |

**结论：没有发现被悄悄放宽的源码断言。** 唯一放宽是 mail 模板数（有明确理由 + 下界兜底）。
本轮自己改的 3 处（`8272ba5`）：等级奖励接线断言拆到拆分后的真实落点（8 条 → 10 条，不删）、
`extractFunctionSource` 裁尾注释（更稳，不断言增减）、收集配置期望随 530.0.16 数据更新。

## 二、29 条既有红逐条定性

2026-12-15 全量（279 文件 / 2274 用例）：29 条失败**全部为拆分前既有红**，与 12-09 基线逐条同名。
下表失败摘要来自 `runtime/tmp/p2-full-regression.out.txt`（`runtime/tmp/p2-29-red-reasons.json`）。

| # | 文件 | 用例 | 失败摘要 |
| --- | --- | --- | --- |
| 1 | `customer-order-due` | runGardenCycle handles a customer-order due event at a later serial cycle boundary | Expected values to be strictly equal: 0 !== 1 |
| 2 | `customer-order-due` | runGardenCycle keeps refreshed inactive flower art list when customer order generation returns partial flower art data | Expected values to be strictly equal: false !== true |
| 3 | `customer-order-generation` | runGardenCycle generates customer orders before deciding there are no customer orders | Expected values to be strictly deep-equal: + actual - expected [ + 'gs.usr.share', + 'gs.usr.share', + 'gs.usr.share', + |
| 4 | `customer-order-generation` | runGardenCycle keeps generating customer orders when existing orders do not fill the customer limit | "Cannot read properties of undefined (reading 'args')" |
| 5 | `cyclic-note-experience` | experience action blocking is visible in cycle errors and module health | Expected values to be strictly equal: false !== true |
| 6 | `cyclic-note-failure` | runGardenCycle does not receive a replacement cyclic note task in the same callback cycle | Expected values to be strictly deep-equal: + actual - expected ... Skipped lines [ [ 'gs.actCyclicNote.enter', { batchId |
| 7 | `cyclic-note` | runGardenCycle receives one ready cyclic note task from its callback sync | Expected values to be strictly deep-equal: + actual - expected ... Skipped lines [ [ 'gs.actCyclicNote.enter', { batchId |
| 8 | `cyclic-story` | runGardenCycle submits one ready cyclic story order and re-enters after success | Expected values to be strictly deep-equal: + actual - expected [ [ 'gs.actCyclicStory.enter', { batchId: 99001 } ], - [  |
| 9 | `cyclic-story` | runGardenCycle highest experience strategy submits only the initial enter winner | Expected values to be strictly deep-equal: + actual - expected [ [ 'gs.actCyclicStory.enter', { batchId: 99004 } ], - [  |
| 10 | `experience-guard-atomicity` | experience regression lets an active team order settle atomically before blocking ordinary rewards | Expected values to be strictly deep-equal: + actual - expected [ 'gs.usr.lazySync', - 'gs.usr.lazySync', 'gs.orderTeam.r |
| 11 | `heartbeat-customer-orders` | waitWithOnlineHeartTick generates customer orders during wait when next generation time expires | Expected values to be strictly deep-equal: + actual - expected [ [ 'gs.usr.heartTick', 0 ], - [ - 'gs.orderCustomer.genO |
| 12 | `heartbeat-customer-orders` | waitWithOnlineHeartTick returns immediately after generated customer orders are processed | Expected values to be strictly equal: 16000 !== 4001 |
| 13 | `heartbeat-mature-harvest` | waitWithOnlineHeartTick stops a partial mature harvest at the experience boundary | Expected values to be strictly deep-equal: + actual - expected + [] - [ - 1001 - ] |
| 14 | `heartbeat-status-refresh` | waitWithOnlineHeartTick syncs fresh status documents every five seconds without running cycle actions | Expected values to be strictly deep-equal: + actual - expected [ + 0, 5000, 10000, 15000 ] |
| 15 | `heartbeat-status-refresh` | waitWithOnlineHeartTick writes loop refresh snapshots without overwriting last action flow | Expected values to be strictly equal: null !== 3 |
| 16 | `main-task-and-material` | runGardenCycle submits ordinary resident orders beyond resident main task remaining progress | Expected values to be strictly deep-equal: + actual - expected + [] - [ - [ - 301, - 'refill-cooldown', - 42000 - ], - [ |
| 17 | `pearl-and-harvest` | runGardenCycle rechecks free speed-up after mid-cycle actions even without watering | Expected values to be strictly deep-equal: + actual - expected [ 'gs.usrLand.refresh', 'gs.usr.heartTick', - 'gs.shopCul |
| 18 | `resident-order-protection` | runGardenCycle rechecks a newly enabled 49/99 protection switch before an unsent resident action | The expression evaluated to a falsy value: assert.ok(capabilityCalls >= 3) |
| 19 | `resident-order-protection` | runGardenCycle releases the exact trigger reservation when the resident request fails | Expected values to be strictly equal: false !== true |
| 20 | `special-order-explicit-task` | runGardenCycle uses the explicit current satin task without enter | Expected values to be strictly equal: 1 !== 0 |
| 21 | `special-order-refresh` | runGardenCycle refreshes a missing special-order time once and does not submit an incomplete result | orderSatin must refresh its missing time only once per cycle 2 !== 1 |
| 22 | `special-order-refresh` | runGardenCycle tries decorate at trigger-adjacent total when satin fails | Expected values to be strictly deep-equal: + actual - expected + [] - [ - 'gs.orderFlower.finishSatinOrder', - 'gs.order |
| 23 | `special-orders` | runGardenCycle submits a current satin task without enter and replans decorate from the satin response | Expected values to be strictly equal: true !== false |
| 24 | `special-orders` | runGardenCycle keeps a completed decorate response and does not revive the old task next cycle | Expected values to be strictly equal: true !== false |
| 25 | `special-orders` | runGardenCycle refreshes a missing special-order time once per Shanghai calendar day | orderSatin must refresh its missing time only once per cycle 2 !== 1 |
| 26 | `team-checkpoint-fatal` | per-order team checkpoints rethrow fatal errors before later resident-order actions | 'Missing expected rejection: special session-expired' |
| 27 | `water-and-wait-errors` | waitWithOnlineHeartTick records status refresh errors without aborting loop | Expected values to be strictly deep-equal: + actual - expected { + '$timeAuthority': { + clockSource: 'local-fallback',  |
| 28 | `system-experience-guard-view` | experience guard view calculates status, line, and distance from the account percentage | Expected values to be strictly deep-equal: + actual - expected { blocked: false, known: true, remainingToProtectionExp:  |
| 29 | `system-experience-guard-view` | experience guard view shows no-threshold copy and dashes at 0 percent | Expected values to be strictly deep-equal: + actual - expected { blocked: false, known: true, remainingToProtectionExp:  |

**构成与定性**：

- 18 条 `runGardenCycle` 开头（`customer-order-due` 2、`customer-order-generation` 2、`cyclic-note-failure` 1、`cyclic-note` 1、`cyclic-story` 2、`main-task-and-material` 1、`pearl-and-harvest` 1、`resident-order-protection` 2、`special-order-explicit-task` 1、`special-order-refresh` 2、`special-orders` 3）
  = 12-09 基线 138/120/18 的 18 条，名单逐条一致。
- 9 条未覆盖集（`cyclic-note-experience` 1、`experience-guard-atomicity` 1、`heartbeat-customer-orders` 2、`heartbeat-mature-harvest` 1、`heartbeat-status-refresh` 2、`team-checkpoint-fatal` 1、`water-and-wait-errors` 1）= 12-09 记录的 9 条。
- 2 条 `system-experience-guard-view`（视图多返回 settlementUncertain，测试未同步）。
- 失败形态全是**断言数字/顺序不匹配**（`0 !== 1`、`[] vs [...]` 等），没有崩溃、没有模块加载失败 → 都是行为演进后的旧断言，不是拆分引入。
- **不修**：阶段二只做「定性 + 不新增」；要修另立任务（逐条对行为拍板）。

