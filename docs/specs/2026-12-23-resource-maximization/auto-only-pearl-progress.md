# AUTO_ONLY=pearl 单功能隔离门：进度与验收说明

- 日期：2026-12-24（Asia/Shanghai）
- 对应任务：`task-138`（实现并测试 AUTO_ONLY=pearl 单功能隔离门）
- 依据：`docs/specs/2026-12-23-resource-maximization/first-live-plan.md` §3/§4（未改动该方案文件）
- 状态：**代码与聚焦测试完成；未实机验证**。本轮未连接游戏、未启停控制台、未修改任何账号设置或 runtime 账号配置、未运行 once、未触碰主号。

## 1. 目标与边界

为下一轮受控实机提供最小隔离入口：只在 `AUTO_ONLY=pearl` 且为 once 映射出的 `ACTION=auto-loop` + `MAX_CYCLES=1` 时，启动并同步到可得状态后只调用一次现有珍珠自动线。

- 未设置 `AUTO_ONLY`，或设置成 `pearl` 之外的其它值：解析器返回未启用，不改变既有整轮行为、默认值与策略。
- `AUTO_ONLY=pearl` 但不在 `auto-loop` / `MAX_CYCLES=1` 路径：启动前直接失败关闭，绝不退回整轮，也不进入常规周期。
- `AUTO_ONLY=pearl` 时任何意外进入常规 `runGardenCycle` 的路径：在发出任何周期请求前抛错失败关闭。
- 不复制珍珠业务规则，不绕过保留数、每日免费资格、雇佣上限或 `AUTO_HANDLE_PEARL=0` 等既有设置。
- 不新增游戏请求接口；不改任务契约、经验归类、奖励假设或默认值。

## 2. 实现说明

1. `work/automation-settings-readers.mjs`
   - 新增 `resolvePearlOnlyAutoLoop(env)`：仅 `AUTO_ONLY === "pearl"` 时校验 `ACTION === "auto-loop"` 且 `Number(MAX_CYCLES) === 1`；合法返回 `{ requested: true, enabled: true, reason: "pearl-only-single-cycle" }`，未设置/其它值返回 `requested:false, enabled:false, reason:null`；不合法抛 `AUTO_ONLY_PEARL_UNSAFE`（错误带 `reasons`）。
   - 新增 `assertRegularGardenCycleAllowed(env)`：`AUTO_ONLY === "pearl"` 时抛 `AUTO_ONLY_PEARL_REGULAR_CYCLE_FORBIDDEN`；其它情况直接返回，保持原行为。
2. `work/inspect-garden-dryrun.mjs`
   - `mainInternal` 在停止检查后、恢复在途/校验配置/登录前调用解析器；非 once 的 `AUTO_ONLY=pearl` 立即失败，连登录与同步都不会发生。
   - 完成既有启动、登录与同步并写出 `startupReady` 后，若门启用则进入新的 `runPearlOnlyAutoLoop`，随后 `return`；不再调用 `ensureMailList`、`runGardenCycle` 或常规循环分支。异常路径直接在 `finally` 关闭连接后向上抛出，没有退回整轮的分支。
   - `runPearlOnlyAutoLoop` 再次校验门是否启用（未启用抛 `AUTO_ONLY_PEARL_GATE_REQUIRED`），只调用现有 `autoHandlePearl(ws, gsToken, syncValue, 1, { ...options, loopMeasurements })` 一次；不覆盖任何珍珠开关或选项。
   - 状态/摘要写回复用现有链路：`mergeAccountGatewaySync` / `observeSync` 合并网关同步，`loopMeasurements.beginRound/finishRound` 记账，`printSummary("cycleSummary", 1, next, { autoOnly: "pearl", cycleErrors: [], pearlActionCount, pearlActions, pearlReceivedCount, pearlHireCount, pearlDailyFreeCount }, automationState)` 写入原有三份状态产物。
   - `runGardenCycle` 第一行调用 `assertRegularGardenCycleAllowed()`，确保循环或异常回退路径在 `AUTO_ONLY=pearl` 下不能连发其它模块。
3. `work/status-document-store.mjs`
   - 状态 JSON 的 `summary` 投影仅在存在 `autoOnly` 时写出该字段，用于区分「珍珠单功能轮」与完整整轮；既有整轮产物不新增字段。
4. `work/inspect-garden-cycle.auto-only-pearl.test.mjs`
   - 新增 7 条聚焦用例（假 gateway 记录请求，临时目录隔离状态与设置，不改真实 runtime）。

## 3. 验收结果（本轮已验证 / 未验证分开）

### 已验证（自动测试）

- 门解析：未设置或非 `pearl` 值返回未启用；合法 once 返回启用；缺 `ACTION`、`ACTION` 为 `loop`/`watch`、缺 `MAX_CYCLES`、`MAX_CYCLES` 为 `0`/`2` 均抛 `AUTO_ONLY_PEARL_UNSAFE`。
- 门打开：假 gateway 只收到 `gs.pearl.getHireStateByUids` 与 `gs.pearlPlace.hire` 两条珍珠相关调用；返回同步包更新了雇佣与雇佣书扣减；`garden-status.json.summary` 写出 `autoOnly:"pearl"`、`pearlHireCount:1`、`pearlActionCount:1`。
- 既有判断未绕过：设置保留数 100（高于持有 6）时 0 条请求、0 次雇佣；`AUTO_HANDLE_PEARL=0` 时 0 条请求。两次状态摘要仍写出 `autoOnly:"pearl"` 与零计数。
- 未启用门时直接调用珍珠单功能执行器：抛 `AUTO_ONLY_PEARL_GATE_REQUIRED`，0 条请求。
- 未设门（`AUTO_ONLY` 为其它值且保持 pearl 关闭）时常规 `runGardenCycle` 仍执行原有的刷新/心跳流程；回归验证常规周期未被门影响。
- `AUTO_ONLY=pearl` 时无论是合法 once 还是 `MAX_CYCLES=2`、`ACTION=loop`，直接调用 `runGardenCycle` 都抛 `AUTO_ONLY_PEARL_REGULAR_CYCLE_FORBIDDEN` 且 0 条请求。
- `AUTO_ONLY=pearl` 的非 once 设置（`MAX_CYCLES=2/0`、`ACTION=loop/watch`）调用 `runAutomationSession` 均抛 `AUTO_ONLY_PEARL_UNSAFE`，在登录/同步前失败关闭。

命令与结果：

- 聚焦测试 `node --test work/inspect-garden-cycle.auto-only-pearl.test.mjs`：7/7 通过。
- 相关回归 `node --test work/inspect-garden-cycle.auto-only-pearl.test.mjs work/inspect-garden-cycle.pearl-hire.test.mjs work/inspect-garden-cycle.pearl-and-harvest.test.mjs work/inspect-garden-cycle.pearl-sync-water.test.mjs work/pearl-state.test.mjs`：24/25 通过；1 条失败为 `work/inspect-garden-cycle.pearl-and-harvest.test.mjs:231` 的既有常规周期用例（实际请求序列缺少预期的 `gs.shopCultivate.enter`，其余序列一致），不在本次新增/修改逻辑路径上；工作区同时存在其它任务对游戏包/配置的改动，需主线确认或复跑。
- `npm run typecheck`：通过（致命 0 处 / 基线 0）。
- `npm run check`：通过（697 个文件语法检查 + 类型门禁通过）。

### 契约与打包门禁（§18.6）

- 未新增会发请求的接口：本次只复用 `autoHandlePearl` 既有接口与调用路径，因此 `work/automation-game-contract.mjs` 与 `work/experience-settlement.mjs` 无需改动。
- 新增的执行器位于已有 `work/inspect-garden-dryrun.mjs`，新环境变量解析位于已有 `work/automation-settings-readers.mjs`，状态摘要补字段位于已有 `work/status-document-store.mjs`；三者均在绿色打包清单内，无需改 `work/system/package-green.mjs`。新测试文件不进运行包。

### 未验证（本轮按任务边界未执行）

- 未用测试号真机验证 `AUTO_ONLY=pearl` once 的请求序列、间隔、设备封控与设置变更后的实际收益。
- 未验证控制台/进程管理器是否会把 `AUTO_ONLY=pearl` 原样传入子进程；下一步实机前需确认启动 env 透传。
- 未处理任何账号设置（如珍珠保留数）：本轮 0 个游戏请求、0 次控制台启停、0 个配置改动。

## 4. 风险与后续

- 启动阶段仍执行既有登录与同步（包含 `gs.usr.lazySync`、`gs.usrLand.refresh`、经验保护同步刷新与 `startupReady` 状态文件写回），这是「启动并同步到可得状态」所需；珍珠单功能保证覆盖的是同步完成后的业务动作，不把启动同步伪装成 0 请求。若实机要求登录同步也完全零非珍珠接口，需要另立任务评估登录协议，不在本次范围。
- 珍珠单功能轮复用 `cycleSummary` 步骤并带 `autoOnly:"pearl"`；现有按 `cycleSummary` 统计的巡检脚本会把该轮记为一次轮次（其它模块计数为 0）。这是有意保留既有摘要契约，避免新增未识别步骤；实机观察时请结合 `autoOnly` 字段区分。
- `runPearlOnlyAutoLoop` 不吞异常：若珍珠线抛错（如会话过期），`finally` 关闭连接后错误向上抛出，不写成功摘要、也不退回整轮；这是失败关闭行为。如需失败摘要可在后续任务单独补充，避免本次扩大改动面。
- 本轮未实机；在测试号受控 once 验证前，不应把该入口用于长循环或主号。
