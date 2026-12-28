已读手册：AGENTS.md、docs/guides/workflow.md、docs/guides/automation.md、docs/guides/safety.md、docs/guides/code-gates.md。

# 七路扫描候选：现有账本只读核对（ledger-followup）

- 日期：2026-12-28（Asia/Shanghai），约 21:33–21:56。角色：activity-reward-scout；共享任务 task-250 revision 10。
- 性质：只读核对最新已有落盘状态/日志/快照；未登录、未发游戏或网络请求、未启停控制台或 worker、未改设置/业务/日志，未动 Git。仅写本文件。
- 脱敏：只用「测试号 / 主号」代称；不写 profileId、账号目录编号、运行目录、本机绝对路径、token、cookie、原始日志行或原始对象。下列为白名单字段/计数。

## 0. 先核指针与两账号归属（并更正上一份报告）

- **有效 active 指针（代码+数据）**：`runtime/status/game-release-active.json`（mtime 2026-12-28T11:07:30.083Z = 北京19:07:30）为 code `541.0.24`、data `f950a`，activatedAt 11:07:30.081Z。以现有只读解析器 `work/game-release-version.mjs` 的 `readActiveGameRelease` 实调，返回 valid；`work/static-config-path.mjs:148-156` 先取 release 指针，再回落旧数据指针。`game-data-status.json` 同时为 latest/compatible，`game-version-status.json` 为 local=remote `541.0.24`。因此本次 f950a（内存解码369表/46,557行）是**经 release 指针确认的 active 数据**，不是仅凭“最新静态文件”推断。
- **遗留不一致**：`runtime/status/game-data-active.json` 仍是 `7eb77 / 522.0.8`、activatedAt 2026-12-08T17:41:21.086Z，mtime同日。它是旧数据指针，不能覆盖有效 release 指针；但两文件并存是待主线处理的数据卫生风险（本代理不改）。未发现单独的 active 资源（resources）指针；`work/resources-config-aabc9.json` 只作版本清单参考，未据它推断今天在期状态。
- **当前运行指针**：`runtime/system/desired-runs` 两项（逐项与 status 目录目录名全等匹配，不在输出中列名）均为 `mode=loop`、`desiredState=stopped`；`runtime/system/active-tasks` 0 文件。测试号：`lastReason=user-stopped`、recoveryStatus=stopped、updatedAt 21:16:23.653；主号：`lastReason=session-expired`、recoveryStatus=blocked、restartAttempt=1、updatedAt 21:01:00.104。两号均不应也不会被本轮启动。
- **账号归属已解并更正旧文**：最新测试号 `garden-status.json`（北京21:16:23，mtime 13:16:23Z）为 **L20 / 主线 index52 / taskId520001**，与用户指正一致。L40 / 主线 index426 / taskId4260001 的 2.66MB 状态是**主号**（21:00:59；其 desired-run 为 session-expired blocked），不是测试号。**上一份 `activity-free-sweep.md` 将20:33的L40状态误归测试号，因此其 A1/A2 “测试号已过密令门槛、当前可核领”的排序/结论作废，以本文件为准**；旧文件不在本任务写权限内，未改。主号日志仅在其别名边界内看；其旧账不能移植给测试号，不提出任何主号操作。

## 1. 证据范围与判定口径

- 测试号最新状态：`runtime/status/<测试号>/garden-status.json`（mtime13:16:23.587Z，内部 updatedAt=2026-12-28 21:16:23）；最新测试日志为同日21:16:23.582Z落盘的 `auto-plant-20261228-205214.log`（2,523,055字节、20,859行）。
- 只读字面量核对范围：测试号322份 `.log`（526,284,197字节）+该账号7份status文件；辅助查 `runtime/system` 122文件与 `runtime/tmp` 文件名/时间。`runtime/tmp` 最新文件 mtime=12:22:15Z，早于测试号13:16:23Z最终状态，未发现有更新的临时账本。未回显任何原始日志/对象。
- **字段“不存在”仅指最新既有账本没有持久化该字段，不能推出服务器没有该数据。** 是否到可领仅按已有落盘证据；最新状态是21:16:23的静态留存，不能冒充21:33实时账本。

## 2. 逐项核对结果

| 候选 | 最新证据时间/来源 | 字段是否存在（只读实查） | 是否到可领 | 明确未知 |
| --- | --- | --- | --- | --- |
| 七日登录 | 测试号状态/日志至21:16:23；全322日志+7状态文件 | `recordIdxOfSeven`、`lTime_seven` 均0命中；日志无 `sign_seven/signSeven/loginSeven` | **未知，不能确认可领**。静态 `c_open.sys_loginSeven` 仅要 `$mainTask>260001`，520001满足，但缺服务端进度/领取账本及运行态openMap；常规签到已签不等于七日已领 | 已领进度、是否运行态开放均未知 |
| 花之密令免费轨 | 同上；active c_open/最新同步摘要 | 测试号最新状态与322日志均无 `flowerPassTot/flowerPass/passMap`（0命中）；主号旧日志2文件曾有 `flowerPassTot/flowerPass`（11:07Z止），非测试号 | **未到静态门槛，不可按当前证据领**：`sys_flowerPass` 要 `$mainTask>590001`，测试号520001不大于590001 | 服务器是否另有本号进度、活动期/已领级数、免费可领数均未知；无进度字段不作0级推断 |
| 花灵密令免费轨 | 同上 | 测试号322份日志+7份状态文件均无 `flowerElvesTot/passMap/flowerElves`（0命中）；主号档案也无该类字段 | **未到静态门槛，不可按当前证据领**：`sys_flowerElves` 要 `$mainTask>680001`，520001不大于；花灵密令依赖花灵系统 | 是否解锁、免费轨进度/已领/可领均未知；不得用主号L40资格替代 |
| 花笺集芳第10期（4002） | 测试号最新状态21:16:23；最新日志11条 `cyclicNoteSkip` | `cyclicNote` 存在且 `exists=true, active=true, phase=2`；有 `score=0`、`scoreLimit=265`；**没有原始 `recvMap`/progress数组**，`recvMapSourcePath=null`、`progressSourcePath=null`、`taskListSourcePath=null`、`taskSlots=[]` | **未到最低档**：旧12-25快照模板三档门槛60/120/265，score0<60；`pendingReceiveActions=0`、`receivedCount=0`、`actionCount=0`；最新每次skip原因 `cyclic-note-automation-disabled` | `recvMap` 未持久化，不能确认历史已领；但当前0分低于最低门槛，不具可领档位。存在≠可领 |
| 花艺图鉴首造 | 测试号最新状态21:16:23；最新结构化 collectionPlan 32条、最新日志1份 | 有 `flowerArtInventory.total=1`：仅一条 `artId=300206,vaseId=3002,artCount=216`，来源为拥有花艺品；`collectRwdTot.rwdMap[13]` 父账本 known=true（lvl0/exp6/达档可领0）但**无 `artCreateRwdList`、无 `makeList` 原数组**；全322日志0命中 `recvArtCreateRwdByVase/artCreateRwdList` | **不能判定可领**。已实有花艺品是产出前提；客户端要求 artId 在 `flowerArtTot.flowerArt.makeList` 且不在 `artCreateRwdList` 才亮可领，二者均未持久化 | 该300206是否列为首次产出未领、其花瓶/作品是否已领均未知；不得因inventory有1件就直接发请求 |
| 土地解锁（扩地） | 测试号最新状态21:16:23；active f950a `c_farmLand` | 共65行=64块+meta；无 `unlockLand/landUnlockMap` 字段，拥有地直接见 `landRows` 32条（1001..1032），与配置L20应开放32块逐ID相符，全部state2；`summary.totalLand=32, empty=0,growing=32`；`goldCount=10331` | **当前没有可解锁地**：L20已达档位全部已持有；下一档 L21 的四块（1033..1036）每块 `[金币,20000]`、合计80,000金币；L20<L21且现有金币10,331不足。且这是金币扩地，不是免费奖励 | L21以上解锁进度未知（尚未到级不构成可领）；无独立解锁日志，只有现持有地反证 |
| 花灵派遣 | 测试号状态/322日志；active c_open | `flowerElvesTot/placeMap/flowerElves` 在测试号全部落盘文件0命中；日志无派发/领取步骤 | **系统门未过，当前不可派**：`sys_flowerElves` 要 `$mainTask>680001`，测试号520001；未解锁即无免费/付费派遣资格 | 是否有完整 flowerElves 账本、空位/到期可领均未知；不能用12-25旧快照的placeMap当今日账本；主号资格不得代用 |

## 3. 对候选含义的补充与下一步

- **测试号现能确认的仅**：每日签到已签、无待领（最新日志 `signClaimPlan: status=done, signedToday=true, pendingCount=0, candidateCount=0, planCount=0`；`signDay=29`）。这是既有自动化的已签状态，不是新的可领收益。**七日登录是另一条**，无账本字段，仍待。
- **花之密令/花灵密令不是“已可领”**：active配置只证明模板；静态门槛清晰要求59/68步以后，测试号52步；且两轨免费奖励是否已开/已领没有落盘。下一步须等合法新同步包出现 `flowerPassTot`/`flowerElvesTot.passMap` 再只读核 `bid/lvl/rwdMap.free`，不买级、不碰付费轨、不碰主号。
- **花笺集芳**：低分0无待领，后续只读 `score` 与真实 `recvMap`（如果新同步持久化）；当前没有行动候选，也不要为凑分做付费/刷新/直接完成。
- **图鉴首造**：仅有产出事实与单件花艺品；价值是花艺经验×1量级，不是元宝。只有以后从现有日志/新同步得到 `makeList` 与 `artCreateRwdList` 的差异集，才可列出未领 artId；本轮不推断、不发送 `recvArtCreateRwdByVase`。
- **土地与派遣**：扩地下一档两重不满足（等级20<21、金币10,331<80,000），且是经营投资非免费领取；派遣被主线门硬挡且无当前账本，维持零动作。
- **结论等级**：七日登录=证据缺口（未知）；两条密令=当前静态门槛未到+进度未知；花笺集芳=当前不到可领（score0）；图鉴首造=有产出前提、可领未知；土地解锁=当前无到级可扩地/下档不可负担；花灵派遣=系统未解锁、字段未知。不能把任一“未知”写成“已可领”或“0收益”。
- 本轮只读，未改任何旧报告/代码/默认/状态/日志，未执行测试（文档核对无需跑门禁），未领取。建议主线优先采用本文件的账号更正：把 L20/520001 归测试号，停止用 L40 主号数据排序测试号候选。
