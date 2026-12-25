# 水轮成功领桶后重复失败的实机记录（2026-12-26 02:24–02:32）

## 现象与证据

- 新 HEAD e799516、仅测试号常驻、自动水轮原本开启。cycle5 的 `waterwheelReceive` 两条成功日志：bucketNo1 水滴0→6、桶8→7、afterNextBucketNo2；bucketNo2 水滴6→10、桶7→6、下一桶3为视频桶。均 sync=synced、本地 consumed/persisted=true。这两次实际到账10水滴。
- 随后 `waterwheelStatusRefresh`/Enter 的 claimedBucketCount 回到0，stored从6按生成周期回升7、8；nextBucketNo仍按0+1算成1且非视频。cycle6起多次 `waterwheelReceiveError` bucketNo1、failureStage=receive-bucket、服务端 `$dataErr/数据有误`。同一份最新工作日志累计成功2次、失败8次（含轮转前已确认的记录；失败每轮重复）。
- 02:24 water1→02:28 water0，waterDecision refillNeeded、emptyLand10、plantEmptySkip reason=no-water-for-plant；自然恢复较慢且threshold在7/16变动，不能依赖恢复即时复种。
- 02:32:25 为止损由live-preflight经官方控制器在loopSleep(cycle18)自然空档仅停测试号：HTTP200/stopped true/exit0/user-stopped、stopPhases只有graceful waited212ms/exitedtrue；无hard/killed。停后running0、active0、legacy0、desired两号stopped（主号未动），guard invalidfalse/reason null/breachedfalse/pendingnull。未改状态账本、未重发。控制器PID10596保留，已停测试号仍待新代码就绪后恢复。

## 根因方向与修复要求

- 初步定位：下一桶序号与当日已领数只看服务端瞬时 waterwheel.count；收桶成功后的刷新/enter返回0，导致本地成功消费进度未体现在下一桶编号，反复请求已领桶。失败只在当轮break，跨轮没有同桶有界冷却，造成每轮重复。
- 修复须：持久保存成功消费的桶序号/当日高水位（跨轮、重启、跨自然日正确），用于下一桶与剩余上限，不能靠盲重试；对失败同桶有界冷却/阻断，不改变视频桶保留策略、门槛或自动开关。需先红测再最小实现、相邻回归和门禁；实机重启后验证不再重复同一桶且真实新桶入水。
- 当前状态：ab8d177已由实机加载并验证前3个循环不再重复领取同一桶，详见文末；通用同桶失败退避仍未实现。

## 修复ab8d177：持久化当日已领高水位

- agent先定位后由lead接手实现。`waterwheel-bucket-state-model.mjs` 增加本地自然日键（与每日重置同用本地时区）及向后兼容的可选持久字段 `claimedBucketCount`、`claimedBucketDayKey`；旧state缺字段仍合法。`advance`在同一自然日取 max(服务端瞬时count, 已存高水位)，并以此计算剩余额度、下一桶和容量；跨日按服务端count重新开始，服务端较高count也可覆盖本地高水位。
- `waterwheel-bucket-state.mjs` 的 `consumeWaterwheelBucket` 只在已确认领取并成功消费本地桶之后，把当日高水位单调加一写入新state；`waterwheel-state.mjs` 汇总用该高水位推下一桶，不再信下一次enter回退到0的计数。视频桶策略、threshold、自动开关均未改。
- 三项新回归（`waterwheel-claimed-highwater.test.mjs`）：成功后服务端count回0仍从已消费2推进到3且默认保留视频桶不请求；skip/force启用时仍按规则针对第3桶；跨本地自然日恢复服务端计数为起点、下一桶1；更高服务端count覆盖且不被低值回退。旧state兼容由原水轮状态用例覆盖。
- 验证：水轮6组 **41/41**（原38+新3），typecheck致命0，check-all通过退出0。新回归首轮唯一失败是测试把消费回执顶层claimed当新值，实际新值在持久化state；改断言到真实落点后3/3。未伪造旧版实机红证。
- 停机前磁盘旧state缺少高水位。新代码不会凭空知道停机前两次成功，因此对唯一活跃账号的本地水轮缓存作离线回填：保留身份与所有原字段，仅加 claimedBucketCount=2、claimedBucketDayKey=2026-12-26、更新updatedAt；以验证函数确认有效。此文件是本地预测缓存，不代替服务端收益，不改账号凭据/其他状态，补记的两次成功有实机日志（+6和+4水滴、桶数变化）支持。不做此回填会在新代码首轮再选bucket1。
- 残余：跨进程/跨日/真实下一桶已由单测与状态读回支持，仍待实机确认；本轮尚未实现通用同桶失败退避（成功高水位已消当前必然重复路径，但其他原因失败仍可能每轮重试），后续单列。
## 实机恢复与验收（02:47–02:49，HEAD ab8d177）

- 同PID10596仅测试号官方start：HTTP200、startup ready 18:47:17.593Z；desired test running/main stopped、running1、active仅test、legacy0。主号未启动，安全env保持，无额外探测。
- 新worker cycle1–3（02:47:58、02:48:28、02:49:05）健康、guard blocked/breached/uncertain三false；水轮读回claimedBucketCount2、remainingDailyBucketCount58、stored8、nextBucketNo3、nextBucketIsVideo true、reason=next-bucket-video-retained、canReceive false。新日志周期3个循环、`waterwheelReceive`成功0/错误0（不是没有统计，是正确保留视频桶不请求），未再发bucket1或任何$dataErr。昨天日志仍保留2成功/8失败的旧账，不混入新进程计数。
- 这证高水位从磁盘跨重启生效且保护视频桶策略，不冒称修后已有真正下一次普通桶成功；本轮尚无新入水，因为下一桶3按规则保留。
- 02:49:24只读：账号仍L17、经验11253较重启首读增112、金币127312、元宝1252；水1/130，waterDecision threshold16、refillNeeded true、needsPlanting true、emptyLand20，freeWater仍等待11:00–14:00。自然恢复需等足门槛，不能把健康/waiting说成已恢复种植；后续继续观察。
- 仍在线的残余：通用同桶失败退避尚未实现；本次仅修“成功后本地进度丢失必然重复”，其他失败仍可能每轮重试。仅保留视频3意味着今日自动可用免费水轮桶需等待策略允许/临期清桶等，不私改默认。
- 02:51补记：逐条新进程日志cycleSummary真实动作，cycle1收获16株、补种8、浇水8，cycle4收获2、补种2、浇水2；cycle2/3/5/6收获0/补种0/浇水0。即水轮不再扣水，自然回水仍让部分土地缓慢循环；先前据单点快照写“暂未恢复种植”不准确，应改为“低水节流、间歇补种仍在继续”。cycle1–6经验11141→11393(+252)，最新金币127312/元宝1252/珍珠10272/花坊币633/水0，健康guard三false。
## 残项修复416b57d：同桶业务失败有界冷却（离线通过，待实机加载/触发）

- 新状态可选字段 `receiveFailureDayKey`/`receiveFailureBucketNo`/`receiveFailureCount`/`receiveFailureRetryAfterMs` 仍旧state兼容；只对非会话过期、非WS超时的业务失败记录。第1次冷却60秒，第2次再冷却120秒，第3次当自然日不再重试该桶（最多3次/桶/日）；成功确认消费或跨日/换桶后不再遮挡，下一次同桶失败重新从1计数。
- `recordWaterwheelReceiveFailure` 由水轮catch调用；不能持久化时日志 `failureStatePersisted=false`，不伪称已有冷却。汇总返回 `receiveFailurePending/Exhausted/BucketNo/Count/RetryAfterMs` 并给 reason `receive-failure-cooldown` 或 `receive-failure-blocked-today`、canReceive false/pendingActions[]；不改变 skip视频桶策略、门槛、开关。
- 新增 `waterwheel-failure-backoff.test.mjs` 3例：限时退避恰到期恢复；第2/3次界限及跨日复位；另一桶不误伤且成功后清除。原video skip失败集成用例更新为新语义（仍断言只发skip不发recv），并查错误日志有failureCount1/persistedtrue，状态文档无待执行动作。
- 验证：水轮7组 **44/44**，typecheck致命0，check-all退出0；改动含4业务模块、1新测、1更新旧集成测。新三例首轮因helper少导常量全红，补齐导入后3/3；随后旧集成唯一红为期望仍显示可执行动作，已按新冷却语义更新并通过。不是“旧代码下测试先红”式TDD，也不以单测代替实机。
- **未实机**：PID10596在02:47加载的是0cf76d8（已有高水位，尚无416b57d退避）；当前下一桶3为视频桶且默认保留，一直无recv自然也不产生新的业务失败，不故意制造失败。等后续受控重启加载后，真实业务失败事件或正常保留/成功路径回归再记；在此之前不将本任务标完成。

## 2026-12-26 07:36 只读重对账增补（无代码变更）

- 今天本地00:00后直接成功回执45个不同桶（1–48缺3/27/30），250水滴；旧“不同桶41/只缺27、30”混入前一日11笔含bucket3，已作废该口径。详见 `iteration-log.md` 回合34与 `resource-atlas.md` §7。
- 三个缺口均在视频列表，且claimed抬升前各有成功share9回执；可能服务端计claimed但不证明真实水滴到账，不改视频策略。高水位报告的多+1需调用方把已吸收本笔的投影再consume；今日45笔无receipt间刷新且生产唯一调用传beforeStatus，未观察到实际重复，不据假设改码。
- 保留的下一观测：自然fresh只读核对claimed是否因share9抬升而waterwheel.state/receipt不变；0请求预算，若出现另评到账证据。
