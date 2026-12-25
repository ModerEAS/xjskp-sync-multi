# AUTO_ONLY=daily-task 单条受控领取门进度

日期：2026-12-25
任务：task-238
状态：v1 门代码、聚焦测试、静态门禁完成；2026-12-25 实机首验（lead/live）暴露队列预算缺陷（5 名额被经验保护自动 lazySync 占满），已做最小预算修正（resolver 只接受 MAX=6；运行期预检要求 max===6 且 sentCount+3<=6），待用 6 复验。本代理未连账号、未调 once、未改真实 runtime。

## 1. 背景

- 每日任务线默认开；普通轮会 `gs.taskDly.enter` → 连续 `gs.taskDly.recv`（单轮最多 12 步）→ `gs.taskDly.recvBox`，不能直接拿来「只领一条已完成日常」。
- 只读侦察记录：测试号状态文档的 dailyTasks 摘要 complete=1、canReceive=true、pending=1；任务 30150001 明示 15 活跃分 + 50 经验 + 40 金币。
- 目标：增加最小、可审计隔离入口，仅 `AUTO_ONLY=daily-task` 且 once（`ACTION=auto-loop`、`MAX_CYCLES=1`）生效；先看账本，只发最多 1 次 `gs.taskDly.recv {id}`，成功后最多 1 次配对 `gs.usr.lazySync` 核验；不改奖励、默认值、普通线行为、经验保护阈值。

## 2. 可行性依据（真实字段 / 接口）

- 官方客户端 541.0.21 `game.js` 的 schema（`G.ITaskDly` / `G.ITaskItem`）：
  - `taskTot.dly`：`progress[type]`、`recvMap[type]`、`score`、`boxes`、`uTime`、`taskMap[taskId]`；
  - `taskMap[taskId]` 字段：`taskId`、`targetCnt`、`finishCnt`、`rwd`、`status`。
- 官方 `TaskCtrl_dly_pro._getTaskList`（同文件，`TaskCtrl_dly` 子类）明确给出任务标志：已领（`recvMap[type]` 有值）→ 3；否则 `progress[type] >= targetCnt` → 1（可领）；否则 2（进行中）。本门同时采纳服务端若下发的 `status`：存在且不等于 1 即不作为候选。
- 契约已登记（不新增接口/字面量，不改 contract / experience-settlement）：
  - `work/automation-game-contract.mjs:155`：`gs.taskDly.recv` 字面量；
  - `work/experience-settlement.mjs:92`：`gs.taskDly.recv` / `recvBox` 走 `estimateDailyTaskReward`；
  - 现有 `daily-task-config.mjs`：`DAILY_TASK_IFACES.recv = "gs.taskDly.recv"`。
- 领取参数为 `{ id: <taskId> }`（`daily-task-state.mjs` 现行动作构造与官方 `recv` 一致）；配对同步是现有 `gs.usr.lazySync`（`refreshLazySync`）。
- 登录包 `taskTot.dly` 在历史文档中有记录（登录包 `taskTot` keys 含 `dly`）；本门在启动同步完成**后**再路由，因此同时覆盖懒同步补全，并且走经验保护包装后的 ws。

## 3. 判定与安全边界

- 路由：`inspect-garden-dryrun.mjs` 在登录、启动 lazySync / usrLand.refresh / 经验保护刷新、状态文档之后，常规整轮之前；仅 `AUTO_ONLY=daily-task` 命中，不进入 `runGardenCycle`。
- 登录前 resolver：`resolveDailyTaskOnlyAutoLoop` 校验 `ACTION=auto-loop`、`Number(MAX_CYCLES)=1`、`AUTO_DAILY_TASKS !== "0"`（已有开关不许绕过）、显式安全队列 env；缺失/非法抛 `AUTO_ONLY_DAILY_TASK_UNSAFE`，零登录/零业务，绝不回退普通轮。
- `assertAutoOnlyValueKnown` 加入 `daily-task`；`assertRegularGardenCycleAllowed` 对 `AUTO_ONLY=daily-task` 抛 `AUTO_ONLY_DAILY_TASK_REGULAR_CYCLE_FORBIDDEN`。未知值仍 `AUTO_ONLY_UNKNOWN`，其它门 resolver 仍只认各自值。
- 纯账本规划 `planDailyTaskOnlyClaim`（不读 status 文档、不改 sync）：
  - 要求 `taskTot.dly` 的 `taskMap` / `progress` / `recvMap` 是对象、`uTime` 可解析且与本次 nowMs 同一本地日（跨天/缺失 → 0 业务）；
  - 复用 `summarizeDailyTaskStatus` 的账本计算：仅 `canReceive===true`、`complete===true`、`received===false`、`known===true`；
  - 额外核对原始账本：`taskMap[taskId].targetCnt` 为有限正数且等于摘要 targetValue；`progress[type]` 是有限数值且 >= target；`recvMap` 不含 type/id；服务端 `status` 若存在必须为 1；`type/id` 为安全正整数；`rewards` 为非空数值对；
  - 候选按 `taskId` 升序（确定性），只取第一条；不选宝箱、不选未知类型、不调用 `autoHandleDailyTasks`，所以不会 enter / recvBox。
  - 仅生成 1 个计划动作 `{ iface: "gs.taskDly.recv", args: { id } }`；`assertDailyTaskOnlyClaimActions` 要求恰好 1 条、iface 固定、args 只能 `{id:<正整数>}` 且等于候选 id。

## 4. 状态机与确认口径

- 状态文件：`runtime/system/daily-task-gate/<profileId>.json`，`version: 1`，仅 attempts/lastObservation/version/profileId/updatedAt 及白名单标量/数字；不含原始回包、token、昵称、路径。`profileId` 只出现在状态文件，不写入日志行。
- 发前两阶段：`pending` 落盘 → `in-flight` 落盘（fsync + rename 原子写）；任一步写失败则 0 请求。
- 唯一请求 `gs.taskDly.recv {id}`：
  - 抛业务拒绝 → `rejected`；
  - 抛经验保护（`ExperienceActionBlockedError` / guard 错误）→ `rejected` + `error.category=experience-guard-blocked`，不重试、不绕过；
  - 传输/超时等未知 → `delivery-unknown`；这些终态都阻断后续。
- 请求成功：合并回包后恰好 1 次配对 `gs.usr.lazySync`；失败 → `verification-unknown` + verification.confirmed=false。
- 确认 `evaluateDailyTaskOnlyVerification`：只用 after 账本中实际存在的有限数字 / 已领集合变化：
  - 选定 task 的 type 或 id 出现在 after `recvMap`（已领集合变化）；
  - 或 before/after `stateScore` 都是有限数字且 after > before；
  - 或 before/after `recvMap` 均为对象且键数 after > before；
  - 缺失字段保持 null，**绝不默认 0**；无确认 → `verification-unknown`（非 confirmed 阻断下次）。
- 任何 prior attempt phase !== confirmed → `state-blocked`（带原 phase/attemptId），不写不改不重发；损坏/版本不对/字段不合法 → `state-blocked`，零请求。
- 运行期 active queue 预检：必须 max===6、minIntervalMs>=3000、sentCount 为合法非负整数且 sentCount + 3 <= max（给 recv + 经验保护自动 lazySync + 本门配对 sync 留足 3 个名额）；否则 `queue-budget-blocked`，发送前拒绝且不写 attempt。

## 5. 请求预算与 env

- 队列计数（登录后）：启动同步 3 次（`lazySync` 1 + `usrLand.refresh` 1 + 经验保护 `lazySync` 1）+ `gs.taskDly.recv` 1 + 经验保护在 recv 成功后自动补 1 次 `lazySync`（post-action verification）+ 成功后本门配对 `gs.usr.lazySync` 1 = **6 次**。
- 因此 `AUTO_REQUEST_QUEUE_MAX_PER_CYCLE` 只允许显式 **6**（5 会在第 5 次被自动保护同步占满，使本门配对 sync 成为第 6 条而遭 `REQUEST_QUEUE_BUDGET_EXCEEDED`；>=7 不接受）；`AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS` 必须显式 `>= 3000`。
- 运行期预检：max 必须 ===6，且 sentCount+3<=max（启动后至少剩 3 个名额），否则 `queue-budget-blocked`、零业务且不落 attempt。
- 登录握手（HTTP 网关认证、`gs.index.login`）不经过请求队列旋钮计数，属于队列之外的实际网络请求；本门只额外发 recv 与配对 sync 两类业务请求，无其它模块。
- 只允许接口：`gs.taskDly.recv`、`gs.usr.lazySync`；禁止 `gs.taskDly.recvBox` / `gs.taskDly.enter` / 其它任务 / 宝箱 / 其它模块。

## 6. 文件

- 新增：`work/daily-task-only-gate.mjs`（纯规划 222、动作断言 351、确认 414、runner 486 行附近）
- 修改：`work/automation-settings-readers.mjs`（resolver 704；known 白名单 281 附近；普通轮保护）
- 修改：`work/inspect-garden-dryrun.mjs`（import 102、resolver 2876、runner 986、路由 3246、export 3520）
- 修改：`work/system/package-green.mjs`（WORK_FILES 增加 `daily-task-only-gate.mjs` 1 行；该文件原为混合行尾，集成时注意不要整文件转行尾）
- 新增测试：`work/inspect-garden-cycle.auto-only-daily-task.test.mjs`
- 未改：`automation-game-contract.mjs`、`experience-settlement.mjs`、奖励表、默认值、普通线逻辑、经验保护阈值。

## 7. TDD 红绿与验证

- 聚焦测试：`bin\node\node.exe --test work\inspect-garden-cycle.auto-only-daily-task.test.mjs`
  - 首跑：14 项中 9 绿 / **5 红**（发现 disabled 设置未早退、summary 字段落盘口径、确认数字严格性、队列测试预算设置等缺陷）；
  - 修复后：**14 / 14 通过**（覆盖 resolver/白名单/普通轮/缺队列 env、缺账本/账本不完整/跨天/canReceive false/已领/无 targetCnt/未知类型/宝箱-only 零业务、1 条合格严格 1 次 recv + 1 次配对 sync、confirmed 账本更新、双候选按 id 升序且续领不重领、pending/in-flight/rejected/delivery-unknown/verification-unknown/损坏状态阻断、业务拒绝/传输错误/配对失败/经验保护、保守确认、动作严格断言、运行期队列预算）。
- 相关回归：`daily-task-state.test.mjs` + `daily-task-line.test.mjs` + `auto-only-daily-task` + `auto-only-benefit-box` → **52 / 52 通过**。
- 全部 auto-only 回归（11 个文件）→ **150 / 150 通过**。
- `bin\node\node.exe --check`（新模块、测试、settings-readers、inspect-garden-dryrun、package-green）→ 通过（exit 0）。
- `bin\node\node.exe tools\typecheck.mjs` → 致命 0 / 基线 0 条，通过。
- `bin\node\node.exe tools\check-all.mjs` → 语法检查 722 文件通过；typecheck 0 致命，通过。
- `git diff --check` 本代理执行时 exit 0；lead 复核指出 `package-green.mjs` 行尾被转换，已约定由 lead 按 HEAD 恢复并仅加一行。
- 预算修正后复跑（2026-12-25 第二轮）：聚焦 `auto-only-daily-task.test.mjs` → **14 / 14 通过**（env 改为 MAX=6；新增 max5 resolver 拒绝、运行期 max5/sent3 与 max6/sent4 均 queue-budget-blocked 零业务零 attempt、max6/sent3 允许且模拟保护自动 sync 时序列为 3 启动 + recv + 自动 lazySync + 配对 lazySync = 6 → confirmed）；相关回归 52 / 52、全部 auto-only 150 / 150；node --check 通过；typecheck 致命 0；check-all 722 文件语法通过、typecheck 0 致命；git diff --check exit 0。

## 8. 未验证 / 风险 / 下一步

- 2026-12-25 实机首验（lead/live 回报，本代理未直接操作）：以显式 `AUTO_ONLY=daily-task` + once + `AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS=3000` + `AUTO_REQUEST_QUEUE_MAX_PER_CYCLE=5` 运行；队列 5 条均 ok：`lazySync`、`usrLand.refresh`、`lazySync`、`gs.taskDly.recv{id:30150001}`、`lazySync`；随后本门配对 `refreshLazySync` 被 `REQUEST_QUEUE_BUDGET_EXCEEDED` 拒绝，attempt 落 `verification-unknown` / `confirmed:false`（非 confirmed，阻断重发）。实际账本已变：score 0→15、ready 1→0、receivedIds 含 30150001；实际 +5184 金币 +6480 exp。
- 归因依据（代码）：`work/account-command-gateway-settlement-pipeline.mjs:322-339` 在 `persistentIntentStarted && merged?.evidence?.responseLevel == null` 时调用 `refreshExperienceGuardSync(..., "experienceGuardVerifyAfterAction", ...)`；`work/automation-experience-guard-line.mjs:319` 该函数用 `requestSync(ws, gsToken, "gs.usr.lazySync", ...)` 发同步；`gs.taskDly.recv` 的 experience 分类 kind 为 conditional（非 none），guard 启用时 `persistentIntentStarted=true`，故 recv 回包处理后自动补 1 次 lazySync（`request-queue.mjs:111-115` 重入直接 execute，属于实机第 5 条）。本门自己的配对 refreshLazySync 因此是第 6 条，max=5 时被队列预算检查拒绝。
- 修正后（待复验）：resolver 只接受 `AUTO_REQUEST_QUEUE_MAX_PER_CYCLE === 6`；运行期预检必须 max===6、min>=3000、sentCount 有效且 sentCount+3<=6，否则 queue-budget-blocked 不落 attempt；5 或 >=7 登录前 `AUTO_ONLY_DAILY_TASK_UNSAFE`。
- **待实机复验**：本代理本轮未连账号、未调 once、未改真实 runtime；需用 MAX=6 重跑一次 once，预期 3 启动 + recv + 保护自动 lazySync + 配对 lazySync = 6 条，attempt pending→in-flight→confirmed。
- 登录回包是否在所有账号下都包含完整 `taskTot.dly` 未实机复核；若缺失或跨天 → 本门设计为 0 业务，不会用配置猜可领。
- `progress[type]` 与 taskMap target 的对应关系依赖现有 `summarizeDailyTaskStatus` 的 type 映射；测试用 task 30150001（type 3015、target 40、15 分、50 经验、40 金币的配置口径）。
- 经验保护是否在实际运行拦截 `gs.taskDly.recv` 取决于启动后的 guard 判定；拦截时本门记 rejected 不重试。
- 建议下一步：lead 审阅并提交本次预算修正后，在测试号用 `AUTO_ONLY=daily-task` + 显式队列 env（min>=3000，**max=6**）做一次受控 once 复验：预期 3 启动同步 + 1 次 `gs.taskDly.recv` + 保护自动 lazySync 1 次 + 本门配对 `gs.usr.lazySync` 1 次 = 6 条；核对 attempt `pending→in-flight→confirmed`、recvMap/score 实际入账，且无任何 recvBox/其它模块请求。若任一步失败，按状态阻断复跑前先人工核对，不要清状态重试。
- 建议 commit message：`feat(daily-task): 添加 AUTO_ONLY=daily-task 单条受控领取门`
