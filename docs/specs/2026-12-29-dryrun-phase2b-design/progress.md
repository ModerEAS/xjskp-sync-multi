# Phase2B 实施进度（task-253 rev98）

已读手册：`AGENTS.md`；`docs/guides/README.md`、`docs/guides/workflow.md`、`docs/guides/automation.md`、`docs/guides/safety.md`、`docs/guides/code-gates.md`、`docs/guides/splitting.md`（本轮六份指南的 mtime 未变，沿用本会话完整阅读）。

## 结论与范围

- 状态：按已提交计划 `cd5765c` 完成 Phase2B 实施、门禁、固定回归复跑与旧实现差分。未执行 `git add/commit/push`，未进入 Phase2C 或其它域。
- 生产改动仅：新增 `work/customer-order-due-event-line.mjs`（91 行 / 3271 字节 / SHA-256 `b7d138926454a7b6ccbd0c97fb02ac4acc28aa6b5cd9de0c444db4aca67295c5`）；修改 `work/inspect-garden-dryrun.mjs`；`work/system/package-green.mjs` 仅登记新模块。
- 测试改动仅新增 `work/customer-order-due-event-line.test.mjs`（469 行 / 17486 字节 / SHA-256 `7a2b311ee6d6d918ba5655d13a317cd7a471b56ae7890974ff74b342cd54dc35`）。`package.json` 未改；`cycle-step-runtime-line.mjs`、scheduler、refresh 及其它业务/测试未改。
- 全程未发实机/联网请求，未登录、未操作测试号或主号，未重启/停止 worker，未改默认、设置或 runtime 业务状态。

## 新模块边界

- `createCustomerOrderDueEventHandler(15 deps)` 返回 `{ processCustomerOrderDueEvent }`；依赖全部显式传入，模块无 import、无模块级状态。
- 唯一状态是每次创建控制器实例时的私有布尔 `customerOrderDueEventInFlight`；同一轮内同步/异步重入共用该锁，try/finally 保证结束或异常后复位。主文件的 syncValue 仍为唯一游标，经 `cycleSyncAccess.getSyncValue/setSyncValue` 读写，没有第二状态副本。
- 保留 enabled/inFlight 门控次序、分别读取时间/下一次生成时间、observeSync、before snapshot、到期判定、两条事件日志字段、autoSubmit 七参数、processed 回退、5 次 snapshot（含 before）与错误原样传播。

## 主文件接线与初始化顺序

- golden 基线（HEAD `cd5765c`）：2475 行 / 104651 字节 / SHA-256 `ebb4037818d7a4f12663760bbba529e084ea3b301f30bc5ff3b9591c275d74ae`；备份 `runtime/tmp/task253-r82-golden-main.mjs`。
- 在 cycle-step-runtime import 邻接处新增一条新模块 import；删除原 598–666 行 69 行整块（旧 `customerOrderDueEventInFlight` 与箭头 handler）；在 `cycleSyncAccess` 后按计划把原 `teamOrderRuntime` 两行原文前移到纯闭包工厂之前；随后创建新 handler 工厂并解构同名 `processCustomerOrderDueEvent`，原 `createCycleStepRuntime`（handler 作为 process dep，其余 deps 原样）、scheduler、refresh、`singleSampleValidation` 与首次 await 及以后保持原顺序。
- 初始化顺序审计：新 handler 工厂、runtime/scheduler 工厂均只分配闭包/对象，`refreshCycleState` 只定义箭头函数，均无日志、I/O、事件或业务调用；`createTeamOrderSessionRuntime` 仍位于 `recordCycleError`/`cycleSyncAccess` 之后、`singleSampleValidation` 和首次 await 之前。相对旧顺序只跨过无副作用的闭包分配，可观察的事件/日志次序未变；未改为 lazy 或第二状态。
- 最终主文件：2424 行 / 102614 字节 / SHA-256 `1a7416516a45cc59a78089c3d6bcf78386f9eba2041f55e99559fc06c75465c7`；`git diff --numstat` 为 `+20 -71`（净删 51 行），`package-green` 为 `+1 -0`。
- 不变量：导出 85 个且名单与 golden 完全一致；`runCycleStep` 直接调用 12 处、`refreshCycleState` 别名 1 处，均与 golden 相同；主文件不再含 `customerOrderDueEventInFlight` 或旧箭头 handler；新模块无 import。

## 测试与验证（真实输出）

- 先红：新测试对尚未创建的新模块运行，模块不存在导致退出 1。新增测试夹具的 snapshot 队列最初未给后续调用提供有效 before 对象，出现夹具失败；修正仅限新测试夹具，未改生产模块、未放宽目标断言，随后 19/19 通过。
- 新模块测试：`node --test --test-reporter=tap work/customer-order-due-event-line.test.mjs` → 19 tests / 19 pass / 0 fail / exit 0。覆盖禁用与 enabled 门控、同步重入、挂起期间重入、重试复位、连续调用、NaN/Infinity/负值/正值 due 判定、before 空/等待中/NaN、5 个不同 snapshot、日志字段、autoSubmit 参数与 options 副本、processed 回退、submit/日志/setter/snapshot 等异常路径。
- 旧 golden 对拍（最终新模块）：`node runtime/tmp/task253-r82-differential.mjs runtime/tmp/task253-r82-golden-main.mjs runtime/tmp/task253-r82-differential-result.json` → `{"scenarios":158,"mismatches":0}`。158 场景 = 120 门控组合 + 14 processed/回退/变更 + 20 异常/重试 + 4 挂起异步重入；比较返回值/抛错、最终 sync、事件、日志、调用计数；结果保存在 `runtime/tmp/task253-r82-differential-result.json`。
- 固定原有 10 文件接线前实跑：56 tests / 50 pass / 6 fail / exit 1（`task253-r82-before-existing10-summary.json`）。
- 固定 11 文件（原 10 + 新测试）接线前实跑：75 tests / 69 pass / 6 fail / exit 1（`task253-r82-before.tap` / `task253-r82-before-summary.json`）；接线后重跑：**75 tests / 69 pass / 6 fail / exit 1**（`task253-r82-after.tap` / `task253-r82-after-summary.json`）。通过名单、失败名单排序后均逐项相同，总数不变。
- 六项均为接线前已存在的失败，未在本任务修复：runGardenCycle handles a customer-order due event at a later serial cycle boundary；runGardenCycle keeps refreshed inactive flower art list when customer order generation returns partial flower art data；runGardenCycle generates customer orders before deciding there are no customer orders；runGardenCycle keeps generating customer orders when existing orders do not fill the customer limit；waitWithOnlineHeartTick generates customer orders during wait when next generation time expires；waitWithOnlineHeartTick returns immediately after generated customer orders are processed。因此固定 11 文件命令退出码仍为 1，不能宣称全绿。
- 门禁：`node --check` 主文件、新模块、新测试均 exit 0；`node runtime/tmp/_missing2.mjs` → checked 1 new modules / suspicious refs 0 / exit 0；`npm run typecheck` → 致命 0、基线 0、exit 0；`npm run check` → 语法检查 772 文件通过、类型致命 0、exit 0；`git diff --check` → exit 0。

## 风险、回滚与未做

- 残余风险：差分与表征测试覆盖旧 handler 的可观察行为，但不是对所有可能宿主状态的穷举证明；新模块以 getter 每次读取主循环同一 syncValue，未复制状态，已由旧实现 oracle 对拍与固定测试交叉验证。
- 已知既有 6 项红保持原名单；它们使固定回归命令 exit 1，不应当作本次引入或本次已修复。
- 文件已安全原子替换并留有 golden；本轮实施没有回滚生产文件，测试/差分夹具修正未改生产行为。运行中 worker 仍持有旧代码，本任务按禁令未重启、未做实机；需按后续批准的发布/重启与验收流程生效。

## lead 复核

- lead 独立审阅 diff，确认只新增 handler 工厂模块、同义接线、包登记与记录；新模块无顶层状态。
- 独立重跑固定11文件：75项/69通过/6项既有失败，失败名与接线前一致；新模块 node --check exit0；_missing2 checked1/suspicious0；typecheck exit0致命0。
- 本批未实机；测试号运行中进程仍加载旧码，不为加载本批而重启。
