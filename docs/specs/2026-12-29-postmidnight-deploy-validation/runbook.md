# 跨日额度验证与次日统一加载 Runbook（2026-12-29 制定）

Status: In Progress（2026-12-30 00:05 已先验收后仅重启测试号；待双倍金币自然到期与累计窗口观察）

## 目标与顺序

1. **先验收 `shareId=10` 修复（75bcacc）**：保持当前测试号进程不重启，等到本地日滚到 12-30 后，同一新进程内对珍珠视频奖励最多两次成功，然后第三次调度必须零请求。
2. **验收通过后再部署**：通过本地控制台正式接口只重启测试号，让当前工作树的新代码加载（Phase2A `24071a4`、Phase2B `3c05af5`、双倍金币门控 `0313eeb`；另有已加载的之前修复）。主号始终不碰。
3. **加载后观察**：首轮状态、到期事件、moduleHealth、双倍金币 active 期内无请求及到期一次成功。验证未完成前不把新码称为已实机。

## 当前等待基线（只读）

- 当前测试号进程启动：2026-12-28T17:47:10.116Z（CST 01:47）；已加载 `75bcacc` 成功确认计数修复；**没有**加载 Phase2A/B 与 `0313eeb`。
- 主号 startedAt：2026-12-28T15:52:06.104Z，手动运行；不得 stop/start/restart，不读取它作验证。
- 测试号 desiredState=running，recoveryStatus=running；仅一个 node 进程；控制台匿名健康端点 403 是预期。
- 直到 12-30 00:00 前最多只做只读状态/日志核对；不手动发 `gs.usr.share(10)`，不人为制造第三次请求，不重启测试 worker，不改设置/默认/代码。

## 一、午夜后先读取证据（不改进程）

1. 记录测试号需求态、活动任务 startedAt/pid（进程启动时间必须仍是 17:47:10.116Z）、当前 cycle 与本地日。
2. 从测试号本轮自动日志与 action-log 中筛出本地 12-30 00:00 后的 `shareId=10`：
   - 正常预期：第 1、2 次 `videoShareClaim shareId=10 ok:true`（各自实际落一次请求，必须同日）；
   - 成功回执仅证明服务端接受，珍珠真实到账尚需读权威余额前后差（不能把 `videoShareClaim` 或 action-log `ok` 当到账）。
   - 第二次成功后，下一轮及后续调度应为额度跳过（预期日志 `videoShareQuotaExhausted`，`limit=2`、`usedCount=2`、`usedSource=confirmed-success`、`confirmedUsedCount=2`），**不得出现第三次 `gs.usr.share(10)`、不得出现 code=12 超限拒绝**。
3. 判定口径：若在成功两次后仍发第三次 → 修复未实机通过，停止，不加载新码；若到定时点因掉线/未运行/没有尝试而未得到“两次成功+随后零请求”，结果记为未验证/未知，不冒充通过；继续只读排查。
4. 将原始 TAP/日志留在 runtime，报告只写脱敏计数、时间、短哈希、字段范围。

## 二、证据成立后统一加载（只测试号）

1. 加载前确认 HEAD 与工作树一致且无未提交代码；核对提交存在：`24071a4`、`3c05af5`、`0313eeb`。
2. 记录两账号 desiredState/recoveryStatus、测试 startedAt、主号 startedAt；再次确认当前测试号仍运行。
3. 只用已经验证过的本地控制台正式接口停测试号：`POST /api/profiles/<测试号>/stop`（`server.mjs:418` 的 profile 路由；`server-api-profile-actions.mjs:63`），请求用本机已授权的会话、`Content-Type: application/json` 与空 JSON 对象；只在内存使用鉴权标识，绝不打印到文档/终端。等任务退出/无活动测试 worker；主号不受影响。若 stop 未完成不 start。
4. 只启动测试号：`POST /api/profiles/<测试号>/start`（同上路由，`apiProfileActions` 调用 loop），同样不打印鉴权或账号标识。等状态 ready 并确认新 startedAt；对照主号 startedAt 未变、主号无任何写操作。
   - 历史已证：缺 `Content-Type` 的裸 POST 会得到 415，且不能把失败当停止；应重新只读确认仍活动后，用正确 JSON 请求完成一次停止，不重复发业务请求。
5. 不修改任何设置、默认或开关；新代码是已审阅的等价搬迁和门控修复，不引入新业务请求。

## 三、加载后必须观察

- **存活/健康**：若干 cycle 正常推进，登录 normal，cycleErrorCount=0，模块健康无新增异常；失败即只读记录、考虑停测试号、不自动重试。
- **Phase2A/B**：观察 `customerOrderDueEvent` / `customerOrderDueEventHandled` 日志与 moduleHealth/measurements。独立审查提示旧端到端到期用例仍是既有红，需看真实到期事件；无自然到期就如实写未验证，绝不人工触发。
- **双倍金币**：若旧 buff 仍 active，加载后应只出现 `videoShareDoubleGoldSkipped reason=buff-active-wait-expiry`，不再出现 `renewLeadMs` 或因提前续期发出的 share11。到期后的首个正常周期预期一次 `videoShareClaim shareId=11 ok:true`，不要 `$dataErr`；随后新 eTime 应约前进 14,400 秒（不是旧剩余叠加）。若时钟偏差/无同步未知而出现一次 `$dataErr`，保留原10分钟冷却、不追加试探；记录边界不宣称完美。
- **回归**：不把既有6条/其他 known-red 当成本次新增；若出现新红或异常，停止测试号并回报，不自动 rollback、不改默认、不碰主号。

## 完成标准

- 有脱敏实证：测试号同一旧进程跨日后两次 share10 成功，之后第三次调度0请求；真实到账差分若可读则诚实记录，不可读标未知。
- 加载后连续观察无新错/健康；Phase2A/B 到期分支与双倍金币续期若自然发生则记录结果，否则标“尚未实机发生”，不把静态/单测当实机通过。
- 更新 timeline 及 iteration-log，分次提交只含各自证据的提交，不 push；目标完成判定仍以所有资源缺口与验收为准，本次只是其中一步。


## 执行记录（2026-12-30，Asia/Shanghai，持续补充）

### 1. 同进程跨日 shareId=10：通过（重启恢复见第 4 节失败）

- 先只读：旧测试进程 startedAt 仍是 2026-12-28T17:47:10.116Z；00:00 后仍由同一进程推进。未先停止、重启或发任何业务请求。
- 本地新日日志：c1877、c1879 各一次 `videoShareClaim shareId=10 ok:true`（两次独立调度；action-log 第二次时间 00:00:55.966）。c1880–c1883 连续四轮 `videoShareQuotaExhausted`，字段 `usedCount=2, usedSource=confirmed-success, confirmedUsedCount=2, limit=2, reason=quota-exhausted`。没有第三次 `videoShareClaim(10)`，没有 code12 拒绝。
- 到账核对：00:00:10（首笔前）权威状态珍珠 23,470；c1882 刷新后 24,480，差 +1,010。同期可见珍珠来源恰为两次视频各 500 与一键领取 10；未见其它珍珠增减动作。据此支持两笔实际到账；未把 `ok:true` 单独当到账。
- 该结果只证明 75bcacc 的同进程跨日行为。原先预期“新进程可由 recvCnt 继续拦截”已被后续实测推翻：重启后的 c4 仍发出第三次并被 code12 拒绝，详见第 4 节。

### 2. 受控加载：已完成（仅测试号）

- 前提核对：main 分支、工作树仅原有 `%SystemDrive%/`；24071a4、3c05af5、0313eeb 均在 HEAD 历史；单 node。加载前两账号 desired/recovery 均 running/running，主号 startedAt 2026-12-29T15:22:06.117Z（用户侧运行，未读其内部作证据）。
- 先 `POST /api/profiles/<测试号>/stop`，HTTP 200；runtime 再读测试号已不在 activeTasks（活动数 2→1），desired/recovery stopped/stopped；主号 startedAt 不变且仍活动。stop 返回前未 start。
- 再 `POST /api/profiles/<测试号>/start`，HTTP 200；测试号新 startedAt=2026-12-29T16:05:42.766Z（CST 00:05:42），desired/recovery running/running；主号 startedAt 仍为 2026-12-29T15:22:06.117Z，全程未对其发写请求。鉴权标识、内部 ID 未写入日志或文档。
- 没有改设置、开关、默认值或代码。

### 3. 加载后观察：进行中

- 新进程 c1：ok、登录 normal、cycleErrorCount=0、moduleHealth healthy/unhealthyCount=0，21 级 exp 37,354；金币 99,365、珍珠 24,490、花坊币 589、元宝 1,644、水滴 21/65。c2 仍健康、错误 0，经验 38,182。早期余额差含同期其它收入/消耗，不能归因修复。
- 双倍金币：旧 buff 继续有效（c1 显示余约 42 分 53 秒，预计约 00:48:55 到期）。新进程 c1、c2 日志均为 `videoShareDoubleGoldSkipped reason=buff-active-wait-expiry`，无旧 `buff-remaining-above-renew-lead`，未见 shareId=11 请求。**尚未到期，成功续期未实机发生，不能称完成。** 到期后须查是否一次成功、eTime 是否约 +14,400 秒、随后是否再次 skip 且无请求。
- shareId=10：新进程 c1–c3 均为 `videoShareQuotaExhausted`，usedCount=2、usedSource=recvCnt、confirmedUsedCount=0、limit=2；但 c4 的后续回归推翻了重启后必然拦住的原预期，详见第 4 节。
- Phase2A/B：新进程启动与最初两轮无错误或模块异常；截至 c2 未见自然到期的 `customerOrderDueEvent`，到期分支尚未实机发生，不人工触发、不把单测当实机。
### 4. 01:10 复盘：双倍金币到期验收通过，但 shareId=10 重启恢复失败

- 双倍金币：新进程日志 c1–c93 中，除 c62 外的 92 个周期全部 `videoShareDoubleGoldSkipped reason=buff-active-wait-expiry`；仅 c62 一次 `videoShareClaim shareId=11 ok:true`，无 share11 失败/额外请求。c5 时可见 buff 约余 39 分 52 秒（推算旧到期约 00:49:15），c92 时余额状态变为余 3 小时 39 分 18 秒（推算新到期约 04:49:08），相差约 14,393 秒（取整误差内接近 +14,400 秒）。这支持“有效期内零请求、到期一次成功、延长约4小时”，不永久外推到所有时钟边界。
- shareId=10 反例：c1–c3 快照仍读 recvCnt=2，c4 却在 confirmed 内存计数为 0 且达到最小间隔后再次发出请求，服务端业务码 12 拒绝；随后日志记 `videoShareClaimCooldown kind=claimed` 并持久化终态，c4 之后到 c93 才改为冷却跳过。实际发生的是**重启后又发了一次已被服务端拒绝的请求**，不是零请求。
- 重要线索：c3 当天有成功的 `specialOrderSubmitted`，其 iface 为 `gs.usr.share`、dsName 为 `G.ISyncData`。需检查它返回的 shareTot 是否经 `mergeGameSync` 的浅覆盖顶掉了先前 recvCnt=2；同时成功确认 Map 仅在同进程，重启后丢失，终态账本目前只兜住失败 claimed 而非成功消费。现由子代理 `share-quota-recovery`（task-52）独立确认并先红后绿修复，本轮未新增游戏请求、未再启停 worker。
- 最新只读余额（01:09:50，c92）：ok、登录 normal、错误 0、healthy/unhealthy 0、21 级经验 42,780、金币 104,519、珍珠 24,690、花坊币 597、元宝 1,646、丝线 50、水滴 1/65。运行态活动列表 2 条，主号启动时间已变为 16:22:00.848Z（CST 00:22）；本会话未对主号发写请求、未启停它，不归因变化来源；加载时“主号 startedAt 未变”只陈述至 00:05 的操作窗。

### 5. 02:12 受控加载 b999b5f 与早期观察（进行中）

- 修复代码与7项测试已提交 b999b5f；lead复跑新7+固定9文件120/120、npm run check exit0、缺符号检查exit0。扩展相邻唯一红在git archive未改HEAD复跑同红，为既有夹具红。
- 只重启测试号：旧 startedAt 16:05:42.766Z 的进程先 POST stop HTTP200，runtime确认其退出活动列表、desired/recovery stopped；主号 startedAt 16:22:00.848Z 未变。随后只对测试号POST start HTTP200；新 startedAt=18:12:25.605Z（CST 02:12:25），desired/recovery running，主号 startedAt 仍16:22:00.848Z。未改设置/开关/默认。
- 新进程c1–c6：ok、登录normal、cycleError0、healthy/unhealthy0、未触发保护。c5状态：21级经验46,998；金币109,176、珍珠24,830、花坊币605、元宝1,652、水滴约0–2/65波动、双倍金币余约2小时34分（预计约04:49–04:50到期，尚未到自然续期窗）。
- 新码已在真实运行：c1出现 videoShareConfirmedUsageLedger（shareId14失败后 clear-non-success，outcome=persisted），实际runtime/system/video-share-confirmed-usage下出现当日share-14.json，confirmedCount0/pending=false；失败未计成功。
- c1–c6 share10每轮 videoShareQuotaExhausted usedCount2/recvCnt2/shareCnt2/confirmed0，无Claim10、无code12。**但c1–c6尚未发生一次带shareTot的成功gs.usr.share回包**，因此shareTot专并防回退尚未在实机触发；新确认账本的真实成功写入及随后跨重启停发也尚未发生。只可说新码已健康加载且早期读数保持，不称整项实机通过。待自然窗口观察成功回包后recvCnt、后续到期share11与重启持久恢复。

### 6. 05:00 故障与受控重登恢复（真实运行，随后继续观察）

- 04:00时新进程仍healthy、c154；之后04:26:35 CST起多接口统一返回游戏业务码5000/args空。最后成功业务动作04:26:32 CST为顾客订单；04:26:35先见等待顾客订单刷新失败5000，随后c191–236多轮八类模块降级（cycleRefreshStartError、palaceOrderSubmitError、customerOrderSubmitError、pearlHandleError、waterwheelHandleError、freeWaterHandleError、cycleInventoryRefreshBeforePlantError、customerOrderSchedulerEventError），05:00只读为degraded/unhealthy8、cycleErrorCount6；登录标记仍normal。04:49到期后share11在c222首次失败5000，清pending落盘count0，按原逻辑进10分钟冷却，c236再次失败5000；这期间没有提前续期，不把服务端故障当新码门控成功续期。
- 05:00:48 CST仅对测试号POST stop HTTP200，runtime确认其退出活动列表，desired/recovery stopped，主号保持活动且启动时间未变。停止是为避免持续5000下每轮多接口重试；没有改设置、pin、代码或重启控制台。
- 恢复先例是仅官方stop/start重登。第一次仅测试号start在约05:02返回HTTP409、desired恢复blocked、lastReason startup-not-ready；只读确认活动列表只有主号、legacy0；未立即重复。等待后再官方start一次HTTP200，新启动时间2026-12-29T21:03:41.475Z（CST05:03:41），主号启动时间仍16:22:00.848Z。
- 重登后startupReady即healthy/unhealthy0、error0、login normal。新日志前缀050341的c1、c2：未再出现5000，模块健康恢复；c1出现一次share11 claim ok:true、responseKeys含taskTot/shareTot/videoDouble，随即videoShareConfirmedUsageLedger record-success outcome=persisted。实际账本share-11.json：confirmedCount=1、pending=false、today=true；share-14仍count0。c2 share11因buff-active-wait-expiry跳过，buff余约3小时59分，说明真实一次续期成功且延长约4小时，不再是旧进程的多次提前失败。
- 关键实机证据：share11成功回包包含shareTot后，c2的share10额度仍读recvCnt2/shareCnt2/usedCount2/confirmed0并跳过；这实际走过了成功share回包后的防回退路径（不同于此前仅假设）。新账本的成功计数写入路径也已实机；尚缺的是重启后真正把该成功计数恢复并用于拦截的自然验证，以及下一日share10两次成功后的跨重启。
- c2状态：金币118,537、珍珠25,177、花坊币614、元宝1,677、经验60,479、21级，buff有效约3小时59分；unhealthyModules=0。仅有的拒绝是已知share14未入公会及freeGiftbag的$shop_overMax业务失败，不是5000；继续只读观察，不额外制造请求。

### 6. 07:00 巡检发现业务码5000复发并再次止损（测试号已停）

- 05:03:41恢复后的会话到06:00 c78仍healthy/error0；07:00查状态c160为 degraded、unhealthyCount9、cycleErrorCount7。聚合该会话日志：c1仅正常礼包限次失败；c113起多模块统一5000，持续到c160共至少48轮（palace/customer订单、水车、免费水、种植前后库存、免费礼包、收获、速度、状态刷新等）。说明一次官方重登只暂时恢复，未找到根因，不称稳定。
- 立即经控制台仅POST /api/profiles/<测试号>/stop，HTTP200；等待后runtime activeTasks只剩主号1条，测试号 desired/recovery均stopped；主号 startedAt 16:22:00.848Z 前后未变。本轮未start、不再发业务请求、未改代码/设置/主号。
- 后续：先保持测试号停止，避免每轮重复5000；需要独立调查会话反复失效与零额外请求熔断/受控恢复。自动恢复尚无证据，不可假定；也不再自动重登。
