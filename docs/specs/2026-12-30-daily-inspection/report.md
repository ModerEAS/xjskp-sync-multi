# 每日游戏版本兼容性巡检记录（2026-12-30）

已读手册：docs/guides/workflow.md、docs/guides/automation.md、docs/guides/safety.md、docs/guides/code-gates.md
同时按巡检口径读了 docs/specs/2026-12-08-activity-lifecycle/spec.md、docs/specs/2026-12-08-official-update/{code-diff,config-diff}.md。

- 触发：定时任务（每日 01:10，本次 2026-12-30 01:10 CST 启动）。
- 查询账号：测试号。只通过官方查询/控制台做版本检查并读取本地状态、日志与门禁；不登录游戏、不向游戏发业务请求；不停止、启动或重启任何 worker/控制台；不操作主号。
- 一句话：官方仍是 **541.0.24**，界面在 01:12:18 重新检查后为最新（`same/current`、数据 `f950a`、`compatible/latest`）；兼容门禁 48/48、语法 772 个文件、类型致命 0、真实包三项审计通过、视频/分享定向回归 74/74。**跨日实机证据有重要新发现**：旧进程跨日后 share10 两次成功后停发，但 00:05 加载新码重启后的新进程 c1–c3 靠 `recvCnt=2` 拦住，c4 仍发出第三次 share10 并被 code12 拒绝；先前“重启后可由 recvCnt 继续拦截”的预期被实测推翻。并行任务已接手该回归，本轮不重复改同一模块，不能把跨重启修复标为完成。另一个修复（双倍金币到期后才续期）已在实机观察到：到期前持续跳过，c62 一次成功，随后重新进入等待。

## 1. 版本与界面状态

- 控制台 `POST /api/system/game-version/check`（测试号）HTTP 200：`local=541.0.24`、`remote=541.0.24`、`comparison=same`、`lastError=null`；`lastSuccessfulCheckAt` 由 12-29 15:00:02.184 刷新为 **2026-12-29T17:12:18.217Z（北京时间 12-30 01:12:18）**。界面 `codeReview=current`、`codeComparison=same`，无需再调用 `sync`。
- 直接官方查询 `work/query-official-game-version.mjs`（测试号）：exit 0，`appVersion=541.0.24`、`gameId=xjskp`、`source=alipay-gamecenter-official`、`queriedAt=2026-12-29T17:24:44.475Z`。
- 状态文件一致：`game-version-status.json` 为 541.0.24/541.0.24/same；`work/latest-game-info.json` 为 success、541.0.24；`game-data-status.json` 为 f950a、来源代码 541.0.24、compatible、latest、phase complete、lastError null（最近成功同步仍是 2026-12-28T11:07:18.196Z）。`game-release-active.json` 的 releaseId 为 `541.0.24-2d0f2e199d6f--f950a`；昨日校准的 `game-data-active.json` 仍为 f950a/541.0.24。
- `check-console`：health ready、pid 15204（未重启）、runtime `runningCount=2`、`activeTasks=2`、`active=true`。测试号进程 startedAt=2026-12-29T16:05:42.766Z（北京 00:05:42，由并行部署任务受控重启），当前已推进到 110 轮以上；主号也有自己的 loop 在运行，本轮未读取其内容作证据。
- 测试号状态文件（只读，updatedAt 2026-12-30 01:24:47）：等级 21、经验 45,469；主线 **520001「材料商店购买2次」**、第 52 步、进度 0/2；金币 107,580、元宝 1,646、珍珠 24,750、花坊币 600、水滴 0；`unhealthyCount=0`、`cycleErrorCount=0`、`automationStopped` 空。

## 2. 门禁、审计与回归（全部实跑）

| 项 | 结果 |
| --- | --- |
| 兼容性门禁 7 个测试文件 | **48 / 48 通过**，0 失败、0 跳过 |
| `tools/check-all.mjs` | 语法 **772 个文件通过**；类型诊断 4043 条（4037 条既有非致命、6 条带查询串误报已忽略），六类致命 **0 / 基线 0**，通过 |
| 真实包审计 `runtime/tmp/official-541.0.24/audit-final.mjs` | 契约 `true`、0 原因；代码自比 compatible、0 原因；数据自比 compatible、0 原因；加载器 17/17；包/ game.js / 数据哈希与官方一致 |
| 定向视频/分享回归 | `video-reward.test.mjs`、`video-share-cooldown.test.mjs`、`video-share-claim-cache.test.mjs`、`video-share-confirmed-quota.test.mjs`、`inspect-garden-cycle.waterwheel-video.test.mjs`：**74 / 74 通过** |

- 哈希：`game-pkg-...-latest.bin` 3,186,663 B、`game.js` 12,084,649 B、`g-data.f950a.text` 8,318,604 B、`resources-config-aabc9.json` 1,753,097 B；work 与官方包/数据哈希一致。
- 既有噪音不当作本轮回归：契约中 `reference:true` 的接口（如 `gs.orderCustomer.enter`、`gs.orderCustomer.refreshOrder`、`gs.orderFlower.refreshOrder`、`gs.orderFlower.finish`）不参与“未验证接口”判定；`IArg_finishOrder` / `IArg_rejectOrder` 的 `argument-schema-fields-changed` 由既有分类参数跳过。本轮未改判定语义或放宽断言。
- 本轮没有改兼容性代码：官方版本、接口、配置与上次审计一致，不存在需要适配的新增/变更。

## 3. 跨日加载后的只读实机证据

### 3.1 旧进程跨日 shareId=10：同进程修复成立

- 旧测试号进程（重启前，startedAt 2026-12-28T17:47:10.116Z）保留日志中，本地 12-30 跨日后仅两轮有成功：c1877、c1879 `videoShareClaim shareId=10 ok:true`。
- 随后 c1880–c1884 连续五轮 `videoShareQuotaExhausted`：`limit=2`、`usedCount=2`、`usedSource=confirmed-success`、`confirmedUsedCount=2`、`remaining=0`。旧进程该文件里没有 share10 的 `videoShareClaimFailed`。
- 到账差值和 00:00:10→c1882 珍珠 +1,010（两次视频各 500 + 一键领取 10）记在并行会话的 `docs/specs/2026-12-29-postmidnight-deploy-validation/runbook.md`；此结论只证明**同一进程跨日**，不证明重启后仍有效。

### 3.2 新进程重启后：recvCnt 兜底在 c4 失效（本轮新复核确认，并行任务修复中）

- 00:05 并行部署任务只重启测试号（非本巡检操作；新 startedAt=2026-12-29T16:05:42.766Z），加载 Phase2A/B 与 `0313eeb` 等新码。新进程的 `videoShareConfirmedUsage` 为空 Map，符合“只在内存”的设计。
- 新进程 c1、c2、c3 的 share10 均为 `videoShareQuotaExhausted`：`usedCount=2`、`usedSource=recvCnt`、`recvCnt=2`、`confirmedUsedCount=0`，这三轮没有发请求。
- **c4 出现异常**：没有额度跳过记录，直接 `videoShareClaimFailed shareId=10`，`message` 为 `share reward claim failed: {"code":12,"args":[]}`，`settingKey=claimPearlVideoReward`、`settingSource=profile-setting`；随后 `videoShareClaimCooldown`（kind=claimed，至次日本地零点附近）和 `videoShareTerminalLedger record outcome=persisted`。也就是说：**当天旧进程已经成功两次，重启后新进程在第 4 轮又发出一次请求并被服务端以 code12 拒绝**。这与当前并行 runbook 第 4 节记录一致；本轮亦从测试号当前日志核实 c1–c4 的上述字段。
- 含义：`75bcacc` 成功确认计数只在同进程内有效；新进程依赖同步包 `recvCnt=2` 的兜底并不稳定（前 3 轮还能读到 2，第 4 轮额度门放行）。具体是哪个响应/状态更新导致 `recvCnt` 下降低于 2，或门控输入为何变化，本轮未改代码、未断言根因；并行修复任务已接手。**不得把“跨重启也已修复”写成事实，也不得靠人工再发第三次来试探。**
- 此次异常并没有造成额外奖励：服务端 code12 拒绝；影响是产生一次应被本地额度门拦住的无效请求。后续动作以并行修复任务为准，本轮未调设置、未重启 worker、未发请求。

### 3.3 双倍金币：到期前零请求、到期后一次成功、随后重新等待

- 新测试号进程（00:05 加载 `0313eeb` 后）日志中 `videoShareDoubleGoldSkipped` 共 114 条；c1–c61 全部 `reason=buff-active-wait-expiry`，剩余时间从约 43 分钟递减到 c61 的 32,914ms；期间没有 shareId=11 的请求。
- c62 仅一条 `videoShareClaim shareId=11 ok:true`，`settingKey=claimDoubleGoldVideo`，`responseKeys` 含 `videoDouble`；c63、c64 恢复 `videoShareDoubleGoldSkipped`，剩余分别 14,357,981ms、14,324,489ms（约 3 小时 59 分），即续期后的新到期时间。新进程日志没有 shareId=11 的失败。
- 结论：**“旧 buff 仍有效时不提前发续期；自然到期后只发一次；随后继续等待”**已在实机发生，符合修复目标。只报告传输成功与随后 skip，不外推其他收益/到账口径；并行 runbook 继续记详细核对。

## 4. 活动、新功能与奖励来源决定（12-30）

| 入口/事项 | 接口与奖励（静态/已核实） | 次数/冷却与门槛 | 本轮决定与证据 |
| --- | --- | --- | --- |
| 官方版本/新接口/新配置 | 541.0.24 / f950a；包、game.js、数据哈希与上次相同 | 无版本变化 | **兼容、已实现，无需适配**；门禁与审计通过 |
| 每日签到 / 每日祈愿 | `gs.sign.sign`；普通日签等，已实现 | 每日；日常自动化正在执行 | **已实现、运行中**；新进程首轮 `signClaim` 正常；不另造调用/不补签 |
| 七日登录 `gs.sign.sign_seven` | 配置 7 天，奖励为花/水滴等配置项 | 动态 `recordIdxOfSeven` / `lTime_seven`；12-29 只读账本 `recordIdxOfSeven=2`、今日已领标志为空、候选 0 | **本轮不发请求、不实现**：资格证据不足，误发会重复领；等有可信今日账本后再推进 |
| 花之密令 / 花灵密令 / 花开有券 | 既有活动轨，门槛为主线 >590001/680001 等 | 测试号主线 520001、52 步 | **未到资格，不发请求**；主线推进后再评，非永久不做 |
| 城市邀请函 / 广州游园会 9203 | 页面/礼包，`giftBuy` 等既有接口；静态无免费奖励字段 | 活动期至 12-31 09:00 线下窗口关联 | **等 12-31 09:00 复核**（1 个复核日）；当前不请求 |
| 折纸看视频 share24 / 返场 share76 | `gs.usr.share` 带活动任务动态 `batchId`；share24 奖折纸×1+水滴×10（配置面额） | 5201 实例 phase==2 等；本地无当前 actTot 快照，旧名“折纸25中秋”只是历史线索；76 为另一活动且主线上游未达 | **无在期/资格证据，不接入、不试探**；只有出现当前实例/账本证据才实现；复核日按活动出现或下次快照 |
| 视频/分享奖励（已实现设置项） | `gs.usr.share`；10 个默认开启项保持不变 | 每项按 c_share 上限/冷却 | **已实现**；share10 新进程 c4 回归见 §3.2，由并行修复处理；未新增开关、未改默认 |
| 自动花朵升级 V0–V2 | 既有受控防火墙与隔离入口已离线实现，未实机 | 测试号 22002 精华已满足门槛；需停 loop 专用窗口 | **未做**：本轮不占运行中账号，仍待专门合规窗口；不标完成 |
| 抽奖、付费礼包、需真人配合/小游戏自算分、外部直播福利 | 无稳定免费协议入口或高风险 | — | **明确不做自动化**：按自动化手册 §18.1；复核日期长期或活动下架，不消耗抽奖道具、不找码/自动兑换 |

- 结论：本轮官方无新版本/新接口/新奖励行，没有可安全新增的协议化功能；上一日已落地的修复与新码由并行任务在 00:05 加载并在本轮被独立复核。未用“与自动化无关”跳过任何新功能；每个候选都给出接口、奖励、门槛和动作。

## 5. 请求计数与纪律

- 本轮由巡检直接发起：官方版本查询 1 次（直接 CLI）、控制台版本检查 1 次（测试号）。均为版本查询，不是游戏业务请求；未登录游戏、未跑 once/loop、未发 `gs.*`、未领取/购买/升级、未改设置、未开任何 `AUTO_CLAIM_*`、未改账号凭据。
- 本轮只读核对运行日志和状态；**未停止、未启动、未重启任何 worker/控制台**。测试号 00:05 重启和双倍金币/签到等请求均为并行会话既有运行，不计为本轮发出。
- 门禁/审计/测试日志留在未跟踪的 `runtime/tmp/daily-20261230/`；原始游戏日志只做字段级读取，报告不含账号标识、token、昵称、本机路径或原始响应。

## 6. 风险、未完成与复核时间

- **高**：重启后 share10 新进程 c4 仍发第三次且被 code12 拒绝（§3.2），说明跨重启恢复尚未成立；需并行修复与新的同进程/重启验证，未能用“确认成功前两笔”覆盖重启路径。复核：修复提交和部署后的首轮及次日额度窗口，不允许为验证人为发第三次。
- `videoShareConfirmedUsage` 仍只在内存，重启清零；即使并行修复以高水位等办法补洞，也要明确是否改变“不写持久成功终态”的语义，不能偷偷持久化。
- 测试号主线 520001 仍需材料商店购买 2 次（当前 0/2）；新码加载后 `cycleErrorCount=0`、`unhealthyCount=0`；本轮未干预。
- 双倍金币续期已实机发生一次成功；更长时间稳定性、实际到账/到期时间精确值由并行 runbook 汇总，不据单条日志扩大宣称。
- 本轮未登录，故最新活动实例快照不完整；所有资格结论以现有只读账本和状态为限，未把旧快照当当前。
- 自动升级闸门 V0–V2 仍未实机；12-31 09:00 城市邀请函复核仍有效。

## 7. 本轮改动与提交

本轮只新增本巡检记录；没有修改业务代码、测试、依赖、配置、账号数据或其他会话的文件。工作树里并行会话正在修改的 runbook/iteration-log 未触碰。提交和推送结果见最终回复。
