# 花笺集芳（4002）自动处理默认关闭复核与实机判定

Status: 只读核查完成；未实机；默认关闭保持不变（Draft 结论）
日期: 2026-12-22（01:45 左右落盘）
任务: 共享任务 task-14 / 树 tree-53ad7b5088af15fd 的 timeline 任务 cyclic-note
范围: 只读核查 `work/cyclic-note-*`、设置默认值与时间权威接线；未修改 `work/`，未发游戏请求，未重启控制台。

> 脱敏说明：账号只用「测试号」「主号」；本文不含账号编号、昵称、uid、token、cookie 或本机绝对路径。原始状态只在 `runtime/`，本文件只记字段名、计数、布尔。

## 0. 一页结论

| 问题 | 结论 | 依据 |
| --- | --- | --- |
| 今天能否推进到「实机验证通过并默认开启」？ | **不能**。未实机，保持默认关；复核日期 2026-12-22 晚间（最迟 2026-12-23 巡检）。 | 本轮只有只读核查；实机需要控制台测试号 once、真实到账与元宝不变证据、并做两轮；未取得这些证据前按 AGENTS §18.2 不得改默认值。 |
| 默认关闭是否只是保守？ | 旧审计 #10 的「领取零成本」只覆盖 `recvTaskRwd`；**当前开关同时打开自然推进**（种、收、浇、花架、珍珠、居民/顾客订单等），并非只领已完成。 | `work/cyclic-note-line.mjs:123-145,188-191,317-362`；`work/cyclic-note-natural-completion.mjs:3-36` |
| 打开后会不会花元宝？ | 现行花笺模块只定义 `gs.actCyclicNote.enter` 与 `gs.actCyclicNote.recvTaskRwd`，没有刷新/重随机/直领接口；`$refreshCost:[[1,2]]` 的付费刷新点不可达。但自然推进分支会复用其它业务 handler，真实请求集合与资源变化必须实机确认。 | `work/cyclic-note-config.mjs:7-10`；`work/cyclic-note-line.mjs:175-186,216-303,317-362`；旧审计 `docs/specs/2026-12-08-default-skip-audit/spec.md` 第 10/25 项 |
| 时间权威/槽位校验是否已补上？ | **代码层已补上**：执行前要求服务器时间 `timeTrusted === true`，每次 enter 独立用当前权威重算，槽位必须严格 3 个且逐槽校验。旧审计 #25 的「时间权威缺失」前提已过时；但本轮未验证当前测试号运行态 `$timeAuthority.trusted` 是否为 true。 | `work/cyclic-note-state.mjs:39,153-159,173-176,194`；`work/garden-action-time.mjs:13-25,78`；`work/cyclic-note-task-slot.mjs:113-127`；`work/game-protocol-gateway.mjs:102` |
| 若直接翻默认是否安全？ | **不安全（未验证）**。默认一翻，所有账号会额外开启自然推进，可能提交订单、雇珍珠、种植/收获等；且尚无测试号实机证据。 | 同上；`work/cyclic-note-natural-completion.mjs:13-36` |

## 1. 默认值与开关链路（四处核对）

- `work/system/profile-settings-defaults.mjs:17`：`autoHandleCyclicNote: false`（profile-store 的默认值来源）。
- `work/automation-settings-normalize.mjs:48`：`autoHandleCyclicNote: settings?.autoHandleCyclicNote === true`，缺省即 false（只有显式 true 才开）。
- `work/automation-settings-readers.mjs:117-131`：`configuredEnabled = settings.autoHandleCyclicNote === true`；`runtimeEnabled = process.env.AUTO_HANDLE_CYCLIC_NOTE !== "0"`；两者都满足才 enabled。
- `work/system/profile-settings-merge.mjs:222-229`：该键只接受 boolean，非法值 400。
- 注意：`work/automation-settings-defaults.mjs` 的 `DEFAULT_PROFILE_SETTINGS` **没有登记** `autoHandleCyclicNote` 键；目前由 `automation-settings-normalize.mjs:48` 显式兜底为 false，所以现行为仍一致关闭。若将来改默认，必须同时改 `work/system/profile-settings-defaults.mjs:17`、`work/automation-settings-normalize.mjs:48`、`work/automation-settings-readers.mjs:119`，并检查 UI 文案/可用性与默认开计数断言；否则会出现界面与行为不一致（§18.2）。
- 附加子策略 `autoCompleteCyclicNoteHighestRewardTask` 默认 false（`work/system/profile-settings-defaults.mjs:18`）：默认按槽位顺序尝试全部可支持任务。

## 2. 开关打开后到底发哪些请求

### 2.1 默认关闭：0 请求

- `work/cyclic-note-line.mjs:124-145`：取 `getCyclicNoteNaturalCompletionSetting()`；`!enabled` 时只做本地 `summarizeCyclicNoteWithResourceActionTime` 并输出 `cyclicNoteSkip`，立即返回 `actionCount:0`、`receivedCount:0`。没有 `requestSync` / enter / recv。
- 前置门（enable 之后）：`exists && active && timeTrusted===true && batchId 为正安全整数 && (executionSafe===true || 可从缺失权威记录进入读取)`（`work/cyclic-note-line.mjs:146-173`）。

### 2.2 开启后（代码路径）

1. 首次 `gs.actCyclicNote.enter`：`refreshCyclicNoteStatus`（`work/cyclic-note-line.mjs:175-186`；`work/garden-cyclic-story-line.mjs:37` 起；接口见 `work/cyclic-note-config.mjs:7-10`）。
2. `planCyclicNoteNaturalCompletion` 若 `kind==="receive"`：对每个权威 `canReceive` 槽位调用一次 `gs.actCyclicNote.recvTaskRwd({batchId, taskId})`，同一 `batchId:taskId` 去重；每次领取后再 `enter` 核对 `recvMap`，未确认就停（`work/cyclic-note-line.mjs:188-315`）。本轮有领取时直接返回，不做自然推进。
3. 若没有可领取且 `kind==="action"`：按策略选安全候选，只调一个既有业务 handler 做「一次自然推进」，随后再 `enter` 刷新（`work/cyclic-note-line.mjs:317-362`）。支持路由：1009 居民订单、1010 珍珠雇佣、3001 种植、3002 收获、3014 浇水、3015 花架、3016 顾客订单（`work/cyclic-note-natural-completion.mjs:3-11`）。
4. 自然推进的副作用：规则绕过「居民订单总开关」和「珍珠雇佣书保留数」（保留数按 0），其余仍保留经验保护、权威状态与资源可用性检查（`work/cyclic-note-natural-completion.mjs:13-48`）。因此打开父开关不等于只领奖励：可能提交已有订单、使用珍珠雇佣书/种子/水滴、收获/浇水/上架等。具体请求条数由对应 handler 与快照决定，未逐条实测。

### 2.3 明确不走的接口

- `CYCLIC_NOTE_IFACES` 只有 `enter`、`recvTaskRwd`（`work/cyclic-note-config.mjs:7-10`）；没有 `directRecvTaskRwd`、刷新/重随机、解锁、礼物、商店接口字面量。
- 旧审计 #25 记录配置存在 `$refreshCost:[[1,2]]` 元宝刷新付费点；它是刷新接口的计费字段，而当前 `cyclic-note-*` 与 `refreshCyclicNoteStatus` 路径不含刷新调用。故代码层不会主动花元宝刷新；仍需实机日志确认没有意外元宝扣减。

## 3. 时间权威与槽位校验现状

- 时间权威生产方：`work/time-authority.mjs`；同步与协议回包通过 `attachHardSyncState` 接线（`work/game-protocol-gateway.mjs:102`、`work/automation-sync-refresh.mjs:33`、`work/garden-cyclic-story-line.mjs:142`）。
- 时间权威消费方：`work/garden-action-time.mjs:13-25` 用可信快照的 `correctedNowMs`；`work/garden-action-time.mjs:27-45,78` 从 `$timeAuthority` 取时间。`work/automation-experience-guard-line.mjs:40-50` 将 `timeTrusted/clockSource/timeAuthorityReason` 注入花笺摘要。
- 花笺执行门：`work/cyclic-note-state.mjs:39` 记录 `timeTrusted`；`:153-159` 不可信时文案「服务器标准时间未校准，已停止自动操作」；`:194` `executionSafe = timeTrusted && active && phaseSource==="official-time" && !snapshotError`。
- 每次 enter 前后独立复核当前时间与当前快照权威（`work/garden-cyclic-story-line.mjs:46-51`，`forceCurrentTime:true`），不复用旧 `actionTime`。
- 槽位校验：`work/cyclic-note-task-slot.mjs:113-127` 要求 `taskList.length === CYCLIC_NOTE_MAX_TASK_SLOTS(3)` 否则 `invalid-task-slot-count`；逐槽校验失败返回 `invalid-task-slot`；`work/cyclic-note-state.mjs:173-176` 将其映射为停止自动操作的 reason。
- 结论：旧审计 #25 的「时间权威缺失 → 全期不做」前提在当前代码上已被补齐；但「当前测试号运行态是否 `trusted===true`、槽位是否合规、是否可领取」本轮未读取，不当作已验证。

## 4. 今天未实机的原因（阻塞）

1. **默认翻转影响面扩大**：打开 `autoHandleCyclicNote` 会同时启用自然推进（不是只领已完成）；未实机验证前改默认违背 AGENTS §18.2「未实机验证的新功能默认关 + fail-closed」。
2. **实机需要控制台测试号操作**：使用本机已运行的控制台（01:44 确认端口监听，未重启）完成「默认关 once 0 请求 → 仅测试号打开 → 观察 enter/领取/元宝 → 关闭恢复」；需要 `/api/session` 本地会话、设置事务接口与 `POST /api/profiles/<测试号>/once`，且要确认没有其它代理正在使用测试号/控制台。本轮未取得操作窗口与 lead 的实机预算确认。
3. **时间不足**：lead 01:45 要求 3–5 分钟内落盘并如实返回；不足以安全完成两轮 once（上轮案例单轮约 37–73 秒）与逐字段核对、恢复。
4. 本轮**没有**发任何游戏请求、没有调用 once/start/stop、没有读 `runtime/accounts` 或凭据、没有碰主号、没有改 `work/`、没有重启控制台。

## 5. 恢复实机时的最小步骤与预算（待 lead 安排窗口）

前置条件（缺一即停）：
- 确认控制台监听 127.0.0.1:43722 且未重启；`GET /api/profiles` 仅观察状态：测试号无正在运行的 worker（desired-state=stopped、active=0），主号全程不操作；没有其它代理占用测试号。
- 本地 `GET /api/session` 只在内存取得临时会话令牌，不打印、不落盘。
- 实机前只记录脱敏摘要：`$timeAuthority.trusted` 布尔、phase、批次是否存在、任务槽位数与 `canReceive` 数、集芳笺 1107 数量、元宝/金币/水滴/珍珠数量（计数）。
- **首轮打开前必须确认存在至少 1 个权威 `canReceive` 槽位**；若没有，则不打开，避免触发自然推进分支（种/收/浇/订单/雇珍珠等）带来额外请求与消耗。

请求预算（事先约定，超出即停并如实报告）：
- 第 0 轮（默认关）：`POST /api/profiles/<测试号>/once` ×1；预期 0 条 `gs.actCyclicNote.*` 请求，日志出现 `cyclicNoteSkip`，reason 为 `cyclic-note-automation-disabled`。
- 第 1 轮（仅测试号开）：先核对设置（仅测试号 `autoHandleCyclicNote=true`），再 `once` ×1。在已确认存在 `canReceive` 且只走领取分支的前提下：允许 `enter` 首次 1 次 + `recvTaskRwd` ≤3 次 + 每次领取后的核对 `enter` ≤3 次，即 **`gs.actCyclicNote.*` ≤7 条**；领取间实际间隔 ≥3 秒（遵守 §18.3）。**不允许**在同轮进入自然推进分支，不调用刷新/重随机/直领/礼物/商店。
- 验收观察：`recvTaskRwd` 返回成功且随后 `enter` 的 `recvMap` 确认已领取；集芳笺 1107 数量增加（按回包/快照计数）；元宝数量不减少、无 `$refreshCost` 扣费；日志无未约定接口。若出现任何未预期接口、元宝减少或失败，立刻停止并恢复开关。
- 第 2 轮（不重复）：若打开状态下再跑一次，必须事先接受「无 `canReceive` 时会进入自然推进」的预算；否则不跑，改为关闭开关后再验 0 请求，并用单测 + 权威 `recvMap` 证明已领不重发。自然推进单轮预算须另报 lead 确认（handler 多条业务请求，未估算）。
- 恢复：用设置事务接口只把测试号 `autoHandleCyclicNote` 设回 false（或默认值）；核对 `GET /api/profiles` 停稳；结束保持控制台原样、不重启；全程不动主号、不读写账号凭据文件。

只有以上实机全部通过（默认关 0 请求、打开后真实到账、未扣元宝且无未约定接口、恢复关闭、已领不重复）后，才可另起一批最小改动：
- 同时改 `work/system/profile-settings-defaults.mjs:17`、`work/automation-settings-normalize.mjs:48`、`work/automation-settings-readers.mjs:119` 的默认口径（由 `=== true` 改为仅显式 false 才关），保持一致；补齐 `work/automation-settings-defaults.mjs` 若作为默认来源。
- 更新「默认开数量」与 `autoHandleCyclicNote` 相关断言（`work/cyclic-note-flow.test.mjs`、`work/inspect-garden-cycle.cyclic-note*.test.mjs`、`work/system-profile-store*.test.mjs`、`work/system/setting-availability*.test.mjs`、UI 文案等），先测后改，不留下失败测试。
- 跑目标测试 + `tools/check-all.mjs`（含语法与 typecheck），由 lead 收尾复核。

## 6. 复核日期与下一步

- 复核日期：**2026-12-22 晚间**；若窗口不可用，最迟 **2026-12-23 每日巡检**重新确认。
- 复核时先看：是否有可用测试号实机窗口、`$timeAuthority.trusted` 是否在运行态为 true、当前花笺是否有 `canReceive` 槽位。
- 在实机成功之前：`autoHandleCyclicNote` 保持默认 false，`work/` 不做任何改动。

## 7. 进度摘要（progress）

- 2026-12-22 01:35–01:50：认领 task-14（revision 1 → 2）；只读核对旧审计第 10/25 项、旧规格、设置默认值与读取器、花笺执行/自然完成/槽位/时间权威接线；确认控制台端口 43722 在监听（未重启）。
- 已写本文件；未改业务代码与测试，未跑测试（本轮仅文档核查）。

## 8. 验收摘要（acceptance）

| 验收项 | 结果 | 证据 |
| --- | --- | --- |
| 查清默认关原因与现状 | 通过 | 第 1、2 节 |
| 查清开启后请求与付费风险 | 通过（代码层） | 第 2 节；真实请求集合未实机确认 |
| 时间权威/槽位校验是否补齐 | 通过（代码层） | 第 3 节 |
| 测试号实机默认关 0 请求 | **未验证** | 本轮未调用 once |
| 测试号实机打开后到账、不扣元宝 | **未验证** | 本轮未调用 once |
| 领过后不重复请求 / 恢复默认关 | **未验证** | 本轮未调用 once |
| 默认值改动 | **未做（按规则不得做）** | `autoHandleCyclicNote` 默认仍为 false |
| 目标测试与 `tools/check-all.mjs` | **未跑**（本轮无代码改动；由 lead 在实机成功后收尾跑） | — |
