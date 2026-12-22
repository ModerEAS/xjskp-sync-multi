# 每日游戏版本兼容性巡检记录（2026-12-23）

- 触发：定时任务（每日 01:10，本次运行 2026-12-23 01:10 CST 起）
- 查询账号：测试号（只做官方版本查询与一次只读登录快照；主号未动）
- 一句话：官方仍是 **540.0.6**，包、代码、数据与 12-20 相同；四项真实包审计通过，兼容门禁 48/48、语法 693 文件、类型致命 0、业务回归 75/75、同步/发布 29/29。界面检查时间刷新为 **12-23 01:14:08**。今天 01:12 的只读登录快照用了 8 个请求：在期活动 21 个，**没有 9203 城市邀请函**；主线状态仍是第 49 步，密令门槛未到。花笺集芳实机验证与活动复核结果见 §4–§6。

## 1. 版本与包

- 01:14 通过控制台调用官方版本检查：`local = remote = 540.0.6`、`comparison = same`、`lastError = null`；版本基线未变；
- `work` 基线与官方包逐字节一致：`game.js` sha256 `01f8a05e…ea5d`（11,920,145 字节）、包 sha256 `639947e4…c65c`（3,149,149 字节）、数据 `970f2` sha256 `a17d366a…c362`（8,261,944 字节、364 表）；
- 数据状态：active `970f2`、来源代码 540.0.6、`compatible` / `latest`；发布指针 `540.0.6-01f8a05e0cbf--970f2` 未变；
- 真实包审计：契约 `true []`；代码升级 531.0.25 → 540.0.6 `compatible []`；代码自比 `compatible []`；数据兼容 `1f288 → 970f2` `compatible []`（17/17 加载器、812 种花）。

## 2. 兼容性门禁与回归（本次全部实跑）

| 项 | 结果 |
| --- | --- |
| 兼容性门禁 7 个测试文件 | **48 / 48 通过** |
| `tools/check-all.mjs` | 语法 **693 个文件**通过；类型致命 **0 / 基线 0** |
| 业务回归 5 个文件 | **75 / 75 通过** |
| 同步/发布 4 个文件 | **29 / 29 通过** |
| 真实包审计（`runtime/tmp/official-540.0.6/audit-work.mjs`） | 全部通过（见 §1） |

## 3. 界面与运行状态（已刷新）

- 通过正在运行的控制台调用 `/api/system/game-version/check`：HTTP 200；`lastSuccessfulCheckAt` 从 2026-12-22T07:00:02.200Z 刷新为 **2026-12-22T17:14:08.859Z（北京时间 12-23 01:14:08）**，`local = remote = 540.0.6`、`comparison = same`、`lastError = null`；
- 界面同源状态：代码 `reviewStatus = current`、`comparison = same`；数据 `activeVersion = 970f2`、`compatibilityStatus = compatible`、`syncStatus = latest`；
- 版本、数据未变，**没有调用数据同步**；控制台 `health = ready`（同一进程，pid 未变）、`/api/runtime` 空闲（`runningCount=0`、`activeTasks=0`、`active=false`）；没有重启或停止控制台；
- 两个账号的设置、期望运行状态和状态文档没有因版本检查被改动。

## 4. 今日登录快照与在期活动复核

- 01:12:46 的只读登录快照（8 个登录链请求，全部 ok）显示：`actTot.tmpMap` 共 **21 个在期实例**（昨日 24 个，少了到期的 40015000、50014005、50014006；**没有新增**）；`syncTopKeys` 48 项与昨日集合相同；没有新接口或新同步字段。
- **9203 城市邀请函今天仍不在测试号的在期列表里**：全快照没有 9203 / 广州 / 邀请的痕迹，也没有 invitation / medal / city 同步键。经复核，`c_open.actInvitation` 的门槛（要主线 id > 80001、lvl 1；测试号 490001、15 级）是**满足的**，所以不是「没解锁」；客户端入口要 `getShowActByTmpType(9203)` 有实例才会显示。最可能的原因是**服务端没有给测试号下发 9203 实例**（证据强）；按地区/渠道筛选或活动延期只是弱猜测（客户端入口代码里没有定位或城市判断）。
- 9203 自身没有时间字段，唯一时间是广州勋章 `c_medal 35027`：12-22 09:00 到 2027-01-01 09:00，领奖窗口 12-31 09:00 起。此前静态看到页面只有 `giftBuy` 买礼包，没有免费领取入口。结论：**不做（现在没有实例）**；**12-24 01:10** 再读一次快照，若仍没有，就记录「连续两天没有 9203」不再每天追，**12-31 09:00** 领奖窗口再看。
- 今天 21 个在期实例全部沿用昨日结论，**0 个可立即实施的免费领取动作**：花之密令（12-26 00:00 到期）与花灵密令是门槛未到；芬芳献礼是收获概率掉实物贺卡（要到浏览器填收货资料）；花灵双倍是被动加成；冬至花灵图鉴/抽奖与礼包、常驻抽奖属于抽奖或付费，不做；其余旧活动不展开。
- 时间更正：实例起止以 `actTot.map.<batch>.ems` 为准——芬芳献礼实际到 **2027-01-07 23:59**（不是 desc 写的 1-19），花灵双倍到 **12-28 00:00**（desc 写 12-27 是含末日的日期）。**未来 48 小时没有到期、也没有新开**；最近一批到期：12-26 00:00 花之密令、12-26 23:59 三个光影草联动活动（7901/7902/7903）、12-28 00:00 花灵双倍、12-28 23:59 返场抽奖/礼包（不做）。
- 详细结论与证据见 `docs/specs/2026-12-23-activity-review/plan.md`（子代理 new-act-eval 只读完成）。

## 5. 花之密令 / 花灵密令门槛复核

- 01:12 登录快照里 `flowerPassTot = null`，`flowerElvesTot` 只有 `placeMap`、`shopFlowerElves`，没有 `passMap`；本轮**没有再发 `enter`**（条件未到，不重复探测）。
- 状态文件 `runtime/status/<测试号>/garden-status.json` 的 `updatedAt = 2026-12-21 19:37:19`、`mainTasks.taskId = 490001`、`taskIndex = 49`，12-22 一整天没有运行循环，所以主线仍停在第 49 步。门槛没有变化：花之密令的 `c_open.sys_flowerPass` 要 `curTaskId > 590001`（第 59 步），花灵密令挂的 `sys_flowerElves` 要 `curTaskId > 680001`（第 68 步）——两个都没到。
- 结论：**条件未到，继续不实现、不探测**。复核：下一轮 **12-24 01:10** 先读 `mainTasks.taskId`；超过 590001 才用 ≤2 次 `enter` 复测花之密令，超过 680001 后再评估花灵密令。花之密令期限仍是 12-26 00:00。

## 6. 花笺集芳测试号实机

- 01:14 子代理 cyclic-note 开始前发现：测试号的账号级开关 `autoHandleCyclicNote` 原本是 **true**（settingsRevision 16，12-21 遗留，不是本次改的）。它只把测试号改成 false（revision 16→17，读回确认），主号未动。
- 第 0 轮（默认关）once：01:23:18–01:23:42，25.9 秒，退出码 0。新日志出现 `cyclicNoteSkip reason=cyclic-note-automation-disabled phase=2 timeTrusted=true batchId=534`，`gs.actCyclicNote.*` **0 条**；新状态 `timeAuthority.trusted=true`（`server-heartbeat-local-validated`）。但 `cyclicNote.taskSlots` 为空，`snapshotError=missing-authoritative-task-record`，`canReceive` 未知。同时 `requestQueue.minIntervalMs=0`，同轮 20 条相邻请求间隔最小 32ms、19/19 小于 1 秒，不满足实机「至少 3 秒」的要求。
- lead 追加授权 **1 条手动 `gs.actCyclicNote.enter({batchId:534})` 只读探测**（登录链 8 步，每步 ≥3.2 秒；只发这 1 条业务请求，28ms，无 errMsg，返回 `G.ISyncData`）：`timeTrusted=true`、`clockSource=server-hard-sync`、`phase=2`、`active=true`；但 `snapshotError=missing-authoritative-task-record`、`taskSlots` 0、`canReceive===true` 的槽数 0、`pendingReceiveActions` 0。这不是「三槽齐全且 0 可领」，是**权威任务记录缺失**：`actTot.taskRcdMap` 没有 `534|0` 键，`actTot.tmpMap[40025000].ext` 也没有 `cyclicNote.taskList`。
- 结论：**没有打开开关、没有发 `recvTaskRwd`、没有到账；实机未通过，默认关保持、`work/` 未改。** 测试号最终 `autoHandleCyclicNote=false`（rev17）、`autoCompleteCyclicNoteHighestRewardTask=false`；控制台 pid 4492 同进程未重启，结束时 `runningCount=0`、`activeTasks=0`、`active=false`。
- 复核 **12-24 01:10**：先查清权威任务记录为什么缺（是否需要先做花笺任务、等刷新，或同步字段另有来源），并解决 3 秒请求间隔（可在重启时设 `AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS=3000`，或做最小代码改动；本轮两者都没做）。这两个阻断解决前不开开关、不再发花笺请求。详见 `docs/specs/2026-12-23-cyclic-note-once/plan.md`。

## 7. 请求计数与纪律

- **今日游戏请求合计 145 条**：
  1. 01:12 只读登录快照 **8 条**（登录链，无业务请求）→ 读到 21 个在期实例；
  2. 01:23 默认关 once 一轮 **128 条**（`requestQueue.cycleSentCount=128`，worker 累计 `totalSentCount=131`），25.9 秒，含既有自动化各模块的常规请求；花笺类 0 条；
  3. 手动 `gs.actCyclicNote.enter` 只读探测 **9 条**（登录链 8 条，每条 ≥3.2 秒 + 1 条业务请求）。
- 控制台版本检查 1 次，只向官方查询版本，不是游戏业务请求。
- 未跑 loop；没有开启任何 `AUTO_CLAIM_*`；未动主号、`runtime/accounts` 或凭据；未删除数据；控制台同一进程（pid 4492）未重启。

## 8. 未完成 / 风险 / 复核日期

- **花笺集芳实机未通过**：两个阻断——权威任务记录缺失（`snapshotError=missing-authoritative-task-record`，`taskSlots=0`）和默认请求间隔不满足 3 秒；没有到账证据，默认关保持。复核 **12-24 01:10**。
- **花之密令期限风险**：测试号主线仍第 49 步（12-21 19:37 后没有运行），离门槛 59 步还差 10 步；花之密令 **12-26 00:00** 到期。需要先推进主线，再按门槛复核。
- **9203 城市邀请函**：连续两次快照（12-22 01:13、12-23 01:12）都没有 9203 实例，门槛已满足而服务端没下发。复核 **12-24 01:10**；若仍没有就记录不再每天追，**12-31 09:00** 领奖窗口再看。
- 今天默认关 once 用了 128 条既有自动化请求，是正常整轮循环；如担心请求量，后续可把「一次实机」拆得更小，但本轮没有超发花笺请求（花笺 0 条）。
- 未发现版本兼容风险；官方仍是 540.0.6。

## 9. 本轮改动与提交

本轮改动全部是文档（没有改 `work/` 代码或默认值，不需要重跑代码门禁）；提交与远端复核见最终回复。文件：`docs/specs/2026-12-23-daily-inspection/report.md`（本文件）、`docs/specs/2026-12-23-activity-review/plan.md`、`docs/specs/2026-12-23-cyclic-note-once/plan.md`。
