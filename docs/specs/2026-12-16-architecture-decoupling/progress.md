# 阶段三进度（2026-12-16）

## 2026-12-16 · Batch 0：文档立项

- 新建 `docs/specs/2026-12-16-architecture-decoupling/{spec,tasks,acceptance,notes,progress}.md`。
- `AGENTS.md` §18.12b：阶段三立项、指向本 spec；补 RQ-0/1/2 已完成、RQ-3 并入本 spec Batch 1。
- 提交：`508a58e docs(arch): 阶段三解耦立项：统一动作执行器 + 收尾链 + 步骤表（含工具评估）`。

## 2026-12-16 · Batch 1：RQ-3 请求队列收尾

- 改 `work/request-queue.mjs`：新增 `resolveRequestQueuePolicy(env)`（环境变量 `AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS` / `AUTO_REQUEST_QUEUE_MAX_PER_CYCLE`，默认 0）。
- 改 `work/inspect-garden-dryrun.mjs`：`main()` 建队列读策略（默认 0 不改行为）；循环每轮 `cycle++` 后 `getActiveRequestQueue()?.beginCycle()`。
- 改 `work/status-document-store.mjs`：状态 JSON 增 `requestQueue`（快照字段 + `cycleIfacesCount`；未激活队列时为 null）。
- 改测试：`request-queue.test.mjs`（策略默认/解析、beginCycle 只清本轮）、`request-queue-activation.test.mjs`（每轮重置、接线）、`status-document-state.test.mjs`（状态 JSON 字段）。
- 待补：目标测试 / 类型门禁 / check-all / 全量回归结果。
### Batch 1 结果（2026-12-16 21:45）

- 目标测试：`node --test work/request-queue.test.mjs work/request-queue-activation.test.mjs work/status-document-state.test.mjs` → 24 / 24 绿（新增 5 条）。
- 类型门禁：`node tools/typecheck.mjs` → 致命 0 处 / 基线 0。
- 完整门禁：`node tools/check-all.mjs` → 通过。
- 全量回归：`node runtime/tmp/p2-full-regression.mjs` → 285 文件 / 2328 tests / pass 2299 / fail 29；29 条红名与既有基线逐条相同（18 条 runGardenCycle + 9 条未覆盖集 + 2 条 system-experience-guard-view），无新增红。
- 注：全量输出里 2 条 `system-experience-guard-view` 的失败细节受另一路未提交 UI 改动影响（多出 `settlementUncertain` 字段），但这两条本来就是既有红，仍计 29。
- 用户 2026-12-16 追加要求「代码即文档、可读性拉满」，已写入 `notes.md` §6，并回头给新代码补了说明注释。

## 2026-12-16 · Batch 2：动作执行器 + 4 个领取域 pilot

- 新增 `work/action-executor.mjs`：`createActionTracker`（claimed + cooldownUntil）+ `runActions`（顺序执行、成功记账/合并回包、失败冷却、skipReason 跳过、shouldRethrow 致命错误穿透、onSuccess/onFailure 日志钩子）。
- 新增 `work/action-executor.test.mjs`：9 条（成功记账+合并、非对象回包不合并、失败冷却、失败记录形状、致命错误穿透、跳过、只有 cooldownUntil 的簿记、空清单、缺 claim 报错）。
- 迁移四域：`sign-claim.mjs` / `collection-state.mjs` / `level-reward-state.mjs` / `task-extra-state.mjs` 的 `runXxxRound` 内层循环改为 `runActions`；判定、白名单、排序、单轮上限、开关 fail-closed、日志文案全部留在原处。
  - 签到：保留 `shouldRethrow`（会话/超时/经验保护上抛）与失败记录带 `message`。
  - 花艺：保留同型状态机（失败/账本核对不出/已领光 -> 跳过剩余档位），完成日志保持先写、再核对账本。
  - 等级奖励：纯循环直接替换。
  - 周活跃+宝箱：两阶段共用 `runPhase`，第二阶段用第一阶段合并后的同步包重算，宝箱严格在任务之后。
- `work/system/package-green.mjs` WORK_FILES 增 `action-executor.mjs`。
- 验证：执行器 9/9；四域原测试 36+15+18+32=101 全绿（断言未改）；相关集合 153/153；typecheck 0 致命；check-all 通过；全量回归 2337 tests / pass 2308 / fail 29（红名与既有基线逐条同名）。

## 2026-12-16 · Batch 3：自发送域接入动态循环

- `work/action-executor.mjs` 新增 `runActionLoop`：动作每步现算（nextAction）、请求失败不抛、失败按冷却键记冷却、成功合并回包并可返回新同步包（lazySync）、致命错误穿透、经验被拦只中断本轮不记失败。
- 迁移 `benefit-box-line.mjs`（冷却键 = iface）、`daily-task-line.mjs`（冷却键 = iface+args，进入步骤保持原样）、`order-milestone-line.mjs`（冷却键 = target，本地已领集合保持原样）。
- `act-yz-call-line.mjs` 是单发请求 + 磁盘日账本，没有循环，不迁（避免为迁移而迁移）。
- 执行器测试 9 -> 13 条：动态循环顺序/结束条件、成功钩子替换同步包、失败冷却键与停止错误、致命错误上抛；并加「钩子返回非对象不替换同步包」守卫。
- 验证：三域与状态测试 56/56；typecheck 0 致命；check-all 通过；全量回归 2341 tests / pass 2312 / fail 29（红名与基线同名）。

## 2026-12-16 · Batch 4：动作流水账 + 通用动作日志

- `work/action-executor.mjs`：新增 `createActionLedger`（进程内最多 50 条，`snapshot(n)` 返回副本）与 `recordLedgerAction`；`runActions` / `runActionLoop` 支持 `ledger` + `ledgerContext`，成功与失败各记一条（失败带 message）。
- `work/automation-state.mjs`：`actionLedger` 字段（每份 state 各一份）。
- `work/status-document-store.mjs`：状态 JSON 增 `recentActions`（最近 20 条，无流水时为空数组）。
- `work/system/action-log-rules.mjs`：新增 `actionExecuted` / `actionFailed` 通用规则；按 step 精确匹配，老规则（如 `benefitBoxReceived`）优先不变。
- 接线 7 个领取域：签到 / 花艺 / 等级奖励 / 周活跃宝箱 / 福利宝箱 / 每日任务 / 订单里程碑，日志文案与冷却行为不变，仅多写流水。
- 测试：执行器流水账 2 条、状态文档 `recentActions` 1 条、动作日志通用规则 1 条；相关集合 186/186 全绿。
- 验证：typecheck 0 致命；check-all 通过；全量两次分别 2345 / pass 2315 / fail 30 与 2345 / pass 2314 / fail 31 —— 多出的均为 `system-process-manager` 已知偶发（单文件复跑 15/15 绿），基线 29 条红名两次完整命中。

## 2026-12-16 · Batch 5：奖励段显式步骤表

- 新增 `work/cycle-reward-steps.mjs`：`REWARD_STEP_ORDER`（12 步真实执行顺序：mainTask → dailyTask → benefitBox → dailySign → levelReward → collection → taskExtra → mailClaim → yzCallDaily → orderMilestone → cyclicStory → cyclicNote）+ `runRewardStepTable`（名字/顺序不一致当场抛错，宁可不跑也不乱跑）。
- 新增 `work/cycle-reward-steps.test.mjs`：4 条（7 个主奖励步骤相对顺序、按表执行、少/多/乱序全部拒绝且零执行、执行函数非法报错）。
- `work/inspect-garden-dryrun.mjs`：奖励段从「平铺 await」改为「先声明结果容器 + 显式顺序表 + 执行器按表跑」；各步骤内部逻辑、日志、同步包写回与原来逐行一致。
- `work/system/package-green.mjs`：WORK_FILES 增 `cycle-reward-steps.mjs`。
- 源码断言口径更新 1 处：`level-reward-state.test.mjs` 原先断言 `const levelRewardResult = await ...`，改为断言 `levelRewardResult = await ...`（同样的实参、同样要求每轮注入 state；只因声明形状改变）。
- 验证：步骤表测试 4/4；`cyclic-note-flow` 等 cycle 相关 39/39；typecheck 0 致命；check-all 通过；全量回归 2349 tests / pass 2320 / fail 29 —— 29 条红名与基线逐条同名，无新增。
- 备注：全量回归过程中 `system-process-manager` 的 2 条用例反复偶发失败（单文件复跑 15/15 绿，属既有偶发，未改）。
