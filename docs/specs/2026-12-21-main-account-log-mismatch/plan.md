# 主号日志“数据不匹配”类报错只读排查

- 日期：2026-12-21
- 状态：只读调查完成（Draft；未改业务代码、未改账号数据、未登录、未发请求、未启停服务）
- 任务：task-120 排查主号日志中的数据不匹配报错
- 账号口径：主号 = 非最近测试号；测试号 = 2026-12-21 17:04–18:07 有循环日志的账号。全文只写「主号」「测试号」，路径用占位符。

## 1. 结论摘要

1. **没有找到字面写着“数据不匹配”的日志**：对主号 45 个日志文件、49,848 条 JSON 记录做全文关键词扫描，`不匹配 / 不一致 / 对不上 / 不符 / 校验失败 / mismatch / inconsistent` 均为 0 条（仅 1 条 `experienceSource: blocked-existing-conflict` 的冲突审计记录，见 §3.4）。用户看到的“一堆数据不匹配的报错”，从控制台「操作日志」口径看，最接近的是**服务端拒绝**（`数据有误`、`水滴已领取`、`已达到领取上限`）和**经验保护跳过**（布防等级 37 对不上当前等级 39）这两类。
2. **当前主号真正的阻塞点（仍生效）**：经验保护处于熔断状态——`breached=true`，布防等级=上限等级=37，而 2026-12-21 18:21:42 账号会话启动时读到权威等级 39。主号 `experienceGuardMode=protect`，该模式**不会自动跟进等级**；只要等级越过旧布防上限就保持熔断，直到在控制台明确重新布防。熔断期间所有带经验收益的动作被跳过（2026-12-21 共 32 条 `experienceGuardActionSkip` 记录因 `experience-level-ceiling-breached` 被跳过；全历史 111 条）。这是安全上限保护，不是账目算错；但直接压住了主号的自动化收益。
3. **最新一次主号运行已结束（不是仍在跑）**：最后一次日志 2026-12-21 18:28:22 → 18:29:01，结束原因是会话过期（`loopWaitError`：`会话已过期，请重新登录`），`summary.automationStopped.reason=session-expired`、`statusMode=error`、`updatedAt=2026-12-21 18:29:01`。只读读取时 `runtime/system/desired-runs/<主号>.json`：`desiredState=stopped`、`recoveryStatus=blocked`、`lastReason=session-expired`、`updatedAt=2026-12-21T10:29:02Z`（北京时间 18:29:02）。**本次未启动/停止任何服务。**
4. **最新一次运行还出现了新报错**：2026-12-21 18:26:12–18:27:58，`gs.orderCustomer.rejectOrder` 对两个顾客订单（npcId 1、4）各返回 3 次 `{"code":"$dataErr","msg":"数据有误"}`，共 6 次失败请求（原始日志 12 条：6 条响应 + 6 条失败记录）。此前（18:25:22 同一轮）同样两个订单刚拒绝成功；随后心跳 `gs.usr.lazySync` 返回的 `orderCustomerTot.orderCustomer.orderMap` 又显示 1、4、6 三个订单，于是本地重新尝试拒绝才报 `数据有误`。**直接根因尚未查实**（见 §5）。
5. **视频/分享领取类“数据不匹配”只在 2026-12-21 出现 6 次**：`水滴已领取`×3、`已达到领取上限`×2、`错误码 12`×1。说明本地候选判断与服务端账本有偏差；随后日志出现“看视频/分享被服务端拒绝，进入冷却”，没有看到持续重发。属历史遗留的可能性低，是这次运行才出现的。
6. **历史遗留的一次真正结算冲突**：2026-12-04 00:22，`gs.taskDly.recv` 出现未预期经验 `actualExpDelta=5909`，`experienceUnexpectedSettlement` 1 条，紧随其后的 `experienceSettlementAudit` 记 `conflict=true`、`conflictReason=experience-unexpected-settlement`、`experienceSource=blocked-existing-conflict`。当时按设计熔断并停止收益动作，之后（12-07、12-21）未再复发。全历史 `experienceSettlementAudit` 13,431 条中 `conflict=true` 只有这 1 条。
7. **与 540.0.6 / 970f2 数据的关系**：没有证据表明是数据版本读错或配置解析失败。2026-12-21 的报错发生在升级到 540.0.6/970f2 之后；主号上一次运行是 12-07（旧版本期间），升级后第一次启动就带着旧布防等级 37 对上 39 级的既成事实。`$dataErr` 是升级后首次出现，不能排除新版服务端规则变化，但**目前只是时间相关，不是因果证据**。测试号同为 540.0.6/970f2 且使用 follow 模式，未出现等级熔断。
8. **对收益/正确性/账号安全的影响**：未发现错账、重复领取或写坏数据；含 `conflict` 布尔字段的记录 17,016 条全部为 `conflict=false`（含 13,431 条 `experienceSettlementAudit`、3,581 条执行前校准、4 条执行后确认），其中 `resolution` 为 `no-experience-evidence` 的 16,146 条、`authoritative-absolute` 的 870 条，唯一冲突已熔断。主要损失是**熔断把主号的经验收益动作全部压住**；主要风险是 `$dataErr` 拒绝在每轮重试造成重复无效请求（6 次/约 2 分钟），长期可能触发服务端风控或浪费请求额度。

## 2. 口径与数据来源

- 只读快照：2026-12-21 18:56–19:15（北京时间）之间读取；主号此后未被本任务改动。测试号在 18:55–19:06 仍有运行日志（另一个任务在操作测试号），本报告不把它当作主号状态。
- 主号目录判定（来自运行时元数据，不依赖记忆）：
  - `runtime/logs/<主号>/`：45 个 `.log`，49,848 条记录全部可解析；日期分布 12-03（12 文件/1,080 条）、12-04（20/42,879）、12-07（11/4,917）、12-21（2/972）。最后两个文件：`auto-plant-20261221-182139.log`（18:21:39–18:28:18）与 `auto-plant-20261221-182822.log`（18:28:22–18:29:01）。
  - `runtime/logs/<测试号>/`：60 个文件，12-21 17:04:44、18:01:01、18:06:13、18:07:35 等连续循环日志，对应“17:04–18:07 有循环日志”的测试号特征。
  - `runtime/system/desired-runs/<主号>.json` 与 `<测试号>.json`：主号 `stopped/blocked/session-expired`（18:29:02）；测试号 `running/loop`（18:52:26 后仍在更新）。`runtime/system/active-tasks/` 当时只有测试号。
  - `runtime/status/<主号>/garden-status.json`：`updatedAt=2026-12-21 18:29:01`、`statusMode=error`、`step=loopWaitError`、`cycle=1`、`accountLevel.level=39`。
- 其他只读来源：`runtime/system/experience-guards/<主号>.json`、`runtime/settings/<主号>.json`、`runtime/settings/<测试号>.json`、`runtime/system/last-stop.json`、`runtime/system/server.lock.json`、`docs/specs/2026-12-21-daily-inspection/report.md`（540.0.6/970f2 的当天检查结论）。
- 扫描口径：只统计主号 `runtime/logs/<主号>/auto-plant-*.log`；脚本与中间结果放 `runtime/tmp/main-log-audit/`（未跟踪）。没有向任何接口发请求。
- **时间口径**：日志记录本身基本没有时间戳字段；除请求记录里的 `requestStartedAtMs/responseAtMs`（本报告已换算北京时间）外，时间均为文件名中的启动时间 + 文件 mtime 的近似值（精确到分钟）。

## 3. 错误分类统计（主号全历史，12-03～12-21）

> “条数”为原始 JSON 记录条数；同一个事件通常会在 request/response/error 多个 step 各记一条，因此不同类别不可直接相加当作独立失败次数，表中已注明独立请求数。

| 类别 | 原始记录数 | 独立请求/事件 | 首次 → 最近（北京时间） | 涉及 step / iface / 字段 | 历史还是仍在发生 |
| --- | ---: | ---: | --- | --- | --- |
| 经验保护熔断：等级越过布防上限 | 271 条（12-07 173、12-21 98） | 111 条 `experienceGuardActionSkip`（79+32）；其余为同一事件的 response/blocked/harvest 重复记录（51+51+51+7） | 12-07 21:20 文件内首次；12-07 21:52:52 重新布防后消失；12-21 18:21:42 会话启动再次触发，持续至 18:29 停服；状态文件 `breached=true` 仍有效 | step：`experienceGuardActionSkip`、`customerOrderActionResponse`、`customerOrderSubmitError`、`customerOrderFinishExperienceBlocked`、`harvestMatureError`；字段：`reason=experience-level-ceiling-breached`、`level/currentExp/requiredExp`、`reasonText`、`armedLevel/ceilingLevel` | **仍在发生（当前熔断生效）** |
| 拒绝顾客订单返回数据有误 | 12 条（响应 6 + 失败 6） | 6 次请求（npcId 1、4 各 3 次） | 2026-12-21 18:26:12 → 18:27:58（仅 12-21） | `customerOrderActionResponse`、`customerOrderRejectFailed`；`iface=gs.orderCustomer.rejectOrder`；`args={"npcId":1或4}`；`failureCategory=reject-submit-error`；`warn/error` 含 `code:$dataErr`、`msg:数据有误` | **最近一次运行新出现**（之后会话过期、主号未再运行） |
| 视频/分享领取被服务端拒绝 | 6 条 | 6 次请求 | 2026-12-21 18:21:39 文件内（仅 12-21） | `videoShareClaimFailed`；`message`：`share reward claim failed: {"code":"freeWater_tips…","msg":"水滴已领取"}`×3、`waterwheel_tips…`+`已达到领取上限`×2、`{"code":12}`×1；消息字段 | **最近一次运行新出现** |
| 经验结算冲突（未预期经验） | 2 条（1 条 unexpected + 1 条 conflict 审计） | 1 个事件 | 2026-12-04 00:22（`auto-plant-20261204-002205.log` 第 9539 行起） | `experienceUnexpectedSettlement`：`iface=gs.taskDly.recv`、`actualExpDelta=5909`、`reason=experience-unexpected-settlement`；紧随 `experienceSettlementAudit`：`conflict=true`、`conflictReason=experience-unexpected-settlement`、`experienceSource=blocked-existing-conflict`、`actualExpDelta=0` | 历史（仅 12-04；此后未复发） |
| 历史接口 301 提交失败 | 10 条左右（3 条 `specialOrderSubmitFailed` + 2 条 `ordinaryResidentOrderSubmitFailed` + 1 条 `customerOrderGenDuringWaitError` + 4 条 `make-submit-error` 响应） | 合计 10 次左右失败调用 | 全部集中在 2026-12-04 01:34–01:49 的日志文件内 | `iface` 涉及 `gs.flowerArt.makeFlowerArt`、`gs.orderFlower.finishOrder`、缎带订单提交；`message` 含 `{"code":301,"param":{"iid":…}}`；`customerOrderActionResponse.failureCategory=make-submit-error`（4） | 历史（仅 12-04；之后未复发） |
| 会话过期 / 自动停止 | 16 条消息记录（“会话已过期，请重新登录”，跨 12-03/12-04/12-07/12-21）；控制台近 500 条内 4 条 error 条目 | — | 最近 2026-12-21 18:29:01；`summary.automationStopped` 记录 `exitCode=42`、`reason=session-expired` | `loopWaitError`、`loopAuthoritativeSnapshotLazySyncError`、`cycleError`、`error`、`loopAuthoritativeSnapshotLazySyncError`；`iface=gs.usr.lazySync` 等；`msg=会话已过期，请重新登录` | 最近一次运行以它终止；主号当前未运行 |
| 库存/数量不一致 | 0 条数量不一致；50 条业务跳过文案“库存+可制作不足” | — | 50 条全在 2026-12-04 01:34 日志（`flowerRackActionPlan` 34 + `palaceOrderSubmitPlan` 16） | `reasonText` 为 `库存+可制作不足：库存0，可制作39，需要72…`，属于“差多少才能交”的业务说明，不是数据错误 | 历史（不算报错） |

补充校验：`harvestMature` 共 2,146 条，`requestedCount` 与 `harvestedCount` 不等的记录 0 条（排除 `blocked`/`experienceBlocked` 后）；没有数量对不上的证据。

### 3.1 控制台「操作日志」页面口径（recent 500 条）

用 `work/system/action-log-service.mjs` 的 `readProfileActionLog`（只读、无请求）按控制台同样规则生成最近 4 个日志文件、`includeChecks=true`：`totalEntries=787`，本页 `limit=500` 内 status 统计 **error 17 / skipped 465 / ok 18**。error 17 条拆分：

| 页面文案 | 条数 | 原始类别 |
| --- | ---: | --- |
| 拒绝顾客订单失败：数据有误 | 6 | rejectOrder `$dataErr` |
| 领取水滴补领失败：水滴已领取 | 3 | `freeWater_tips…` |
| 领取水车视频奖励失败：已达到领取上限 | 2 | `waterwheel_tips…` |
| 领取水滴补领失败：错误码 12 | 1 | `code:12` |
| 自动化已停止：检测到账号在其他设备登录或会话已失效，自动化循环已自动停止。 | 2 | session-expired 终止 |
| 循环等待出错：会话已过期，请重新登录 | 2 | session-expired 等待 |
| 循环等待出错：用户停止 | 1 | 手动停止（历史） |

skipped 里最显眼的是经验保护类：`完成顾客订单被跳过：经验等级上限已越过：布防等级 37，上限等级 37，当前权威等级 39；请在控制台明确重新布防后恢复收益动作` 22 条（最近 4 个文件混合统计）、`经验保护：跳过收益动作` 32 条。这类不是 error 红色状态，但文案里等级数字对不上，最符合“数据不匹配报错”的观感。

## 4. 时间线（北京时间，2026-12-21 为主）

| 时间 | 事件 | 证据 |
| --- | --- | --- |
| 12-03～12-04 | 主号旧版运行；12-04 00:22 出现 1 次未预期经验 5909 并熔断；12-04 01:34–01:49 出现 301 提交失败若干；之后运行正常 | `runtime/logs/<主号>/auto-plant-20261204-002205.log:9539`；`auto-plant-20261204-013420*.log`（部分为 `-001` 文件） |
| 12-07 21:20 起 | 主号再次运行；等级到 37 后越过当时布防上限，出现 173 条“上限已越过”记录，大量经验动作被跳过 | `auto-plant-20261207-212000.log` 等 4 个文件 |
| 12-07 21:52:52 | 用户侧明确重新布防（`armedBy=explicit-user-rearm`、`lastRearmSource=user-control-plane`）到等级 37；之后 12-07 日志不再出现上限越界 | `runtime/system/experience-guards/<主号>.json` 的 `armedAt/rearmedAt/rearmCount=1` |
| 12-07 22:26 → 12-21 18:21 | 主号无运行日志（空窗约 14 天）；期间账号等级从 37 变为 39（推测为人工操作，未取证） | 日志日期分布 + 12-21 会话启动观察值 |
| 12-21 18:21:39 | 主号新会话启动；18:21:42.933 `account-session-start` 读到观察等级 39，超过上限 37 → `breached=true`；开始每轮出现“经验等级上限已越过” | `garden-status.json` 的 `experienceGuard.breachEvidence`；`auto-plant-20261221-182139.log` 第 1309 行起 |
| 12-21 18:25:22 | cycle 6：对 `gs.orderCustomer.rejectOrder` 的 npcId 1、4 两次调用均成功；之后 `gs.orderCustomer.genOrder` 返回新订单 npcId 2，`duplicateOrderNpcIds=[4,6]`，队列变为 [2,4,6]；随后再次成功拒绝 4，队列 [2,6] | `auto-plant-20261221-182139.log` 10397–10401、11074–11078、11143–11144 行 |
| 12-21 18:25:22 → 18:26:12 | 等待期间心跳 `gs.usr.lazySync` 同步回 `orderMap` 订单 [1,4,6]；cycle 7 计划再次拒绝 npcId 1、4 | `auto-plant-20261221-182139.log` 12692–12693、12713、12778（`guestNpcPlan.existingOrderNpcIds [1,4,6]`，来源 `orderCustomerTot.orderCustomer.orderMap`）、12781 行 |
| 12-21 18:26:12 → 18:27:58 | cycle 7、8、9 对 npcId 1、4 的 `rejectOrder` 各失败 3 次，返回 `$dataErr 数据有误`（共 6 次）；期间同一时刻还在出现“上限已越过”跳过与视频领取失败 | `customerOrderRejectFailed` / `customerOrderActionResponse` 记录；`auto-plant-20261221-182139.log` 与 `...182822.log` |
| 12-21 18:28:23 → 18:29:01 | 主号第二次（也是当前最后一次）运行；18:29:01 会话过期，`loopWaitError`，`exitCode=42`；`desired-runs` 置 `stopped/blocked/session-expired` | `garden-status.json` 的 `summary.loopError`、`summary.automationStopped`；`desired-runs/<主号>.json` |
| 读取时（19:0x） | 主号未运行，guard 仍 `breached=true`；`experienceProtectionBlocked=true`；`desiredState=stopped` | `garden-status.json`、`desired-runs/<主号>.json`、guard 状态文件 |

## 5. 根因与证据（代码/配置/实测分开）

### 5.1 已确认：经验保护熔断是 protect 模式的按设计行为

- **配置**：`runtime/settings/<主号>.json`：`experienceGuardMode="protect"`、`experienceGuardThresholdPercent=0.5`；`runtime/settings/<测试号>.json`：`experienceGuardMode="follow"`、阈值同为 0.5。
- **状态机**：`work/experience-guard-state-observe.mjs:277-301`：follow 模式走 `applyFollowModeProgress`；否则（protect）只要 `observedLevel > ceilingLevel` 就设 `next.breached = true` 并写 `breachEvidence`（首次）。`work/experience-guard-state-observe.mjs:271-276`：只有 `armedLevel == null` 才会按初始权威值自动布防；已有布防状态不会被重新初始化。`work/experience-guard-state-follow-mode.mjs:20-31,45+`：follow 模式会在等级正常上涨时自动把 `ceilingLevel` 跟到新等级（并对经验与等级错位/异常跳升做安全阀）。
- **熔断影响链**：`work/experience-guard-state-machine.mjs:141-152` 在 `breached=true` 时返回 `reason=experience-level-ceiling-breached`；`work/automation-experience-guard-line.mjs:88-100` 将 `persistentBlocked` 置为 true；后续所有经验动作以该 reason 跳过（111 条 `experienceGuardActionSkip`）或 `failureCategory=experience-guard-blocked`（936 条 `customerOrderActionResponse` failure，分布 12-04～12-21；“经验保护跳过本单”936 条 `customerOrderFinishExperienceBlocked`）。
- **实测**：主号 guard 文件 `armedLevel=ceilingLevel=37, breached=true, stateRevision=1585, rearmCount=1, armedAt=2026-12-07T13:52:52.776Z, lastAuthoritativeLevel=39, lastAuthoritySource=account-session-start, lastObservedAt=2026-12-21T10:28:26.725Z`，`breachEvidence.source=account-session-start, observedLevel=39, observedAt=2026-12-21T10:21:42.933Z, ceilingLevel=37`。
- **测试号对比**：测试号 guard 文件 `armedLevel=ceilingLevel=15, breached=false, invalid=false, autoFollowCount=8, lastAutoFollowAt=2026-12-21T09:33:41.642Z, lastAuthoritativeLevel=15, updatedAt=2026-12-21T11:06:32.588Z`。测试号在 follow 模式下自动跟了 8 次等级，没有熔断；说明不是“等级数据读错”的通用故障，而是**主号旧布防等级 37 与当前等级 39 的既成差距 + protect 模式不自动跟**。
- **为什么 12-07 后停下**：12-07 21:52:52 已人工重新布防到 37，此后到 12-21 之间主号没有运行日志。12-21 第一次会话启动直接观察到 39，跳过 38 级的中间过程，protect 模式按“越过 ceiling 即熔断”处理。**是否人工在手机/浏览器升级了账号 37→39，日志无法证明**（空窗期没有主号日志），列为未确认。

### 5.2 未完全确认：`rejectOrder` 返回 `$dataErr 数据有误`

- **实测序列**（`auto-plant-20261221-182139.log` / `...182822.log`）：
  1. 18:25:22 cycle 6：npcId 1 和 4 的 `rejectOrder`（`args={"npcId":1}` / `{"npcId":4}`）均 `success:true`（10397–10401、11074–11078 行）。成功分支在 `work/customer-order-line.mjs:596-610` 调用 `removeCustomerOrder(next, action.npcId)` 并记 `customerOrderRejectCompleted`。
  2. 18:25:22 之后 `gs.orderCustomer.genOrder` 的 `customerOrderGenerationResponse`：`generated=true, newOrderNpcIds=[2], duplicateOrderNpcIds=[4,6]`（10468 行）；再次拒绝 4 之后队列 [2,6]（11143 行）。
  3. 18:25:22 → 18:26:12 之间的心跳 `gs.usr.lazySync` 之后（12692–12693 行），cycle 7 开始时 `customerOrderGenBeforeAction` 的 `guestNpcPlan.existingOrderNpcIds=[1,4,6]`，来源 `orderCustomerTot.orderCustomer.orderMap`（12778 行）；说明**服务端订单映射当时确实又列出了 1、4、6**。
  4. 18:26:12–18:27:58，cycle 7–9 每轮计划再次拒绝 npcId 1、4；`rejectOrder` 每次返回 `{"code":"$dataErr","msg":"数据有误","args":[]}`；`failureCategory=reject-submit-error`，共 6 次。`customerOrderRejectFailed` 记录之后订单仍保留（`work/customer-order-line.mjs:355-380`：`skippedCustomerNpcIds.add(npcId)` 并记失败，本轮跳过该 NPC；**下一轮又清空跳过集重新尝试**，所以连续 3 轮重复）。
- **本地与远端不是简单的“旧列表没删”**：成功拒绝后本地列表已移除（[2,6]），随后服务端 `orderMap` 又返回 [1,4,6]（新生成/补位的订单）；因此不能用“清本地缓存”解释。
- **可能原因（未证实，需抓包/服务端规则确认，本任务不发请求）**：
  - 服务端对“刚被拒绝后重新生成的同 NPC 新订单”有冷却/不可立即拒绝规则，或订单状态/实例 ID 已变而请求只有 `npcId`；
  - 官方 `rejectOrder/finishOrder` 的 schema 为 `{npcId, guestNpcIdList}`，本工程固定只发 `{npcId}` 并把 `guestNpcIdList` 记入 `ignoredArgKeys`（`work/automation-game-contract.mjs:75`）。如果新订单是访客订单，缺 `guestNpcIdList` 可能报 `$dataErr`；然而此前同样只发 `npcId` 也成功，而且 `guestNpcPlan.guestNpcIds=[]`、`guestNpcStateKnown=false`（本地访客状态未知：`guestNpcIdSource=unavailable/local-visitor-state-unavailable`），所以只列为嫌疑，不能定论。
  - 540.0.6/970f2 新数据/服务端是否改了 `rejectOrder` 的规则（首次出现于升级后的这次运行），无法从本地日志确认。
- **自动化行为缺陷（已确认）**：失败仅在本轮 `skippedCustomerNpcIds` 屏蔽，下一轮照旧重试，没有跨轮冷却/熔断/升级告警；导致同样的错误在约 2 分钟里重复 6 次。若主号继续运行，会继续每轮 2 次。

### 5.3 未完全确认：视频/分享领取“已领取/已达上限/错误码 12”

- 6 条 `videoShareClaimFailed` 均在 12-21 18:21:39 的同一轮运行中；`message` 为 `share reward claim failed: {"code":"freeWater_tips…","msg":"水滴已领取"…}`×3、`{"code":"waterwheel_tips…","msg":"已达到领取上限"…}`×2、`{"code":12}`×1。
- 控制台操作日志中显示为下方 2 类 + 1 类 error 条目；之后同轮出现 4 条 `看视频/分享被服务端拒绝，进入冷却` 的 skipped 条目（页面文案），没有看到同轮继续重发。仅凭日志看不出本地“可领候选”与服务端“已领账本”谁更新得晚；**“本地账本过期 vs 服务端实际状态更新”未取证**，也无法校验这是否与 540.0.6/970f2 的活动数据变化有关。
- 收益影响：这些是“已经领过/接近上限”的拒绝，不会多领也不会扣钱；风险是失败请求的噪音和重复尝试（是否下一轮仍重试需后续运行日志确认）。

### 5.4 已确认：12-04 的未预期经验是历史单次事件

- `auto-plant-20261204-002205.log:9539`：`experienceUnexpectedSettlement`，`iface=gs.taskDly.recv`、`settlementKind=none`、`actualExpDelta=5909`、`predictedMaxExp=null`、`reason=experience-unexpected-settlement`。紧随其后的审计 `conflict=true`、`conflictReason=experience-unexpected-settlement`、`experienceSource=blocked-existing-conflict`。
- 代码侧冲突成因枚举在 `work/garden-state-experience.mjs:66-111`（例如 `item-add-summary-mismatch`、`experience-display-delta-mismatch` 等），`work/automation-experience-guard-line.mjs:244-277` 负责写 `experienceSettlementAudit` 日志；`work/account-command-gateway-settlement-pipeline.mjs:151,231` 将冲突原因带入响应。具体为何 `gs.taskDly.recv` 没预测到 5909 经验（`settlementKind=none` 却被结算了经验），本次未追到数据表/配置层，**根因未查实**；只确认它当时按设计熔断，之后 17 天没有再次出现。

### 5.5 已确认：12-04 的 301 提交失败属于历史旧账

- 12-04 01:34–01:49 日志内，`gs.flowerArt.makeFlowerArt`、`gs.orderFlower.finishOrder` 和缎带订单提交返回 `{"code":301,"param":{"iid":…}}`；有 4 条 `customerOrderActionResponse.failureCategory=make-submit-error`、3 条 `specialOrderSubmitFailed`、2 条 `ordinaryResidentOrderSubmitFailed`。主号 12-07、12-21 未再出现。301 的具体含义需查错误码表，本次未确认；属旧版/旧数据时期的历史残留，和本次“数据不匹配”主诉无直接关系。

## 6. 影响评估

| 影响面 | 判断 |
| --- | --- |
| 自动化正确性 | 经验保护熔断与 `$dataErr` 重试都是可观测的逻辑行为，不是随机崩溃；未见状态损坏、订单丢失或写错历史的证据。但 `$dataErr` 每轮重试是确定的行为缺陷。 |
| 收益 | 主号自 12-21 18:21 启动即被熔断：带经验的 `finishOrder` 等全部跳过（32 条 skip / 936 条历史 blocked），只有无经验动作继续；主号当前 stopped，收益停滞。视频领取失败 6 次只影响当轮少量候选，不造成奖励多发或损失。 |
| 账号安全 | 经验熔断是 fail-closed，避免越过用户设的保护线；真正需要关注的是 `$dataErr` 的重复无效请求——每轮 2 次、连续 3 轮，如果继续 loop 会累积，可能被服务端当异常。会话过期是登录态问题（提示“在其他设备登录或会话已失效”），不是数据不匹配，也不代表被封。 |
| 数据版本 540.0.6 / 970f2 | 主号 12-21 的 12 条 `$dataErr` 与 6 条视频失败是升级后的首次运行才出现；但没有代码/数据层证据证明是版本导致。12-07 的 301 是升级前旧账，不应算到 540.0.6 头上。 |

## 7. 最小修复/清理建议与验收方式（仅建议，未实施）

1. **先恢复主号可运行状态（用户操作，不是代码修复）**：确认主号当前真实等级（本次读到 39）后，在控制台对主号明确“重新布防”（保护线设到当前等级）或把 `experienceGuardMode` 切到 `follow`。不建议在没有确认等级前重启主号 loop——当前 `breached=true` 下重启也只会继续空转跳过经验动作。
   - 验收：重新布防后 `breached=false`、`armedLevel=ceilingLevel=39`（或 follow 模式自动跟到当前等级）；下一次主号运行日志不再出现 `experience-level-ceiling-breached`，普通门槛保护仍正常生效（以 existing 经验保护测试为回归）。
2. **`$dataErr` 拒绝重试最小修复（待确认根因后实施）**：在 `rejectOrder` 返回 `$dataErr` 时给该 NPC 加跨轮冷却（例如当日内不再自动重试），并把原因为 `reject-submit-error` 的失败在控制台用明确提示展示；同时评估是否按官方 schema 补 `guestNpcIdList`（必须先用只读资料/测试证明是访客订单导致，不要盲改请求参数）。
   - 验收（测试计划）：用 12-21 的 `customerOrderRejectFailed` 记录做 fixture，模拟连续 3 个 cycle 在第一次 `$dataErr` 后不再对同一 npcId 重发；断言请求次数从 6 降到最多 2（每订单 1 次）。补既有 `customer-order-*` 测试全绿；`npm run typecheck` 绿。
3. **视频/分享领取拒绝**：保留现有“服务端拒绝→进入冷却”的路径；若下一次运行仍出现同一奖励的 `waterwheel_tips/freeWater_tips` 拒绝，则优先把服务端“已领取/已达上限”回传的状态落本地账本，避免下一轮再把它当候选。验收：同一天同一奖励最多 1 次被拒记录，且冷却条目存在。
4. **历史 12-04 未预期经验**：已按设计熔断，无复发；不需要为清除日志做数据修改。若后续再出现，应保存当轮 `experienceSettlementAudit` 的 `predicted*` 与 `actualExpDelta` 做单次复盘。
5. **不要做的事**：不删除 `runtime/logs/<主号>` 的任何日志；不手改 `experience-guards` 的 `breached/armedLevel` JSON（必须走控制台的明确重新布防路径）；不在主号上做只读复现之外的请求。

## 8. 不确定项与风险

- **未取得用户“数据不匹配”原话对应的界面位置**：全文关键词扫描无 `不匹配/不一致` 字样；最可能指操作日志中 `数据有误` / `已领取` / `已达上限` 的红色条目与经验等级文案。如果用户指的是其它界面或其它账号，需补证。
- `$dataErr` 的上游原因未定：无法区分服务端规则（新生成订单不可立即拒绝）、访客参数缺失、540.0.6/970f2 行为变化、或当期账号态异常。只读条件下未发请求、没抓包。
- 主号 37→39 的过程（是否人工登录升级、是否别处自动化）无日志，不能确认；从 12-07 22:26 到 12-21 18:21 主号没有本地日志。
- 时间：除请求 `requestStartedAtMs/responseAtMs` 外，日志没有内嵌时间；本报告表内时间用文件名启动时间近似到分钟。
- 状态是 2026-12-21 19:0x 的只读快照；此后如他人操作主号或测试号，状态可能变化。测试号在 19:06 左右仍在运行，未用于本报告的“当前 desired”判断。
- 视频/分享领取与 301 的具体服务端错误码含义未查表确认；本报告按日志原文记录。
- 本次未运行任何单元测试/回归测试；仅做只读日志解析与源码阅读。所有脚本在 `runtime/tmp/main-log-audit/`，未跟踪、不进 docs。

## 9. 附录：关键证据文件（均脱敏占位）

- `runtime/logs/<主号>/auto-plant-20261221-182139.log`、`auto-plant-20261221-182822.log`
- `runtime/logs/<主号>/auto-plant-20261204-002205.log`（未预期经验）、`auto-plant-20261204-013420*.log`（301）
- `runtime/logs/<主号>/auto-plant-20261207-212000.log` 等 4 个文件（首次等级越界）
- `runtime/status/<主号>/garden-status.json`（`experienceGuard`、`summary.automationStopped`、`accountLevel`）
- `runtime/system/desired-runs/<主号>.json`、`runtime/system/experience-guards/<主号>.json`、`runtime/settings/<主号>.json`、`runtime/settings/<测试号>.json`
- 代码：`work/experience-guard-state-observe.mjs:277-301`、`work/experience-guard-state-follow-mode.mjs:20-31,45+`、`work/experience-guard-state-machine.mjs:141-152`、`work/automation-experience-guard-line.mjs:88-100,244-277`、`work/customer-order-line.mjs:355-380,596-610`、`work/automation-game-contract.mjs:75`、`work/garden-state-experience.mjs:66-111`、`work/system/action-log-rules.mjs:274-292,538`、`work/system/action-log-rule-tables.mjs:64-71`
- 分析脚本：`runtime/tmp/main-log-audit/`（`mismatch-census.mjs`、`conflict-census.mjs`、`final-stats.mjs`、`reject-sequence.mjs`、`reject-cycles.mjs`、`guard-state-fields.mjs` 等）