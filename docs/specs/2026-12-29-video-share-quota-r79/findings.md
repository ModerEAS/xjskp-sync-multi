已读手册：AGENTS.md、docs/guides/workflow.md、docs/guides/automation.md、docs/guides/safety.md、docs/guides/code-gates.md。

# shareId=10 同日两次成功后错误 12 的只读诊断

- 任务：`task-250`（rev22，owner `activity-reward-scout`）；Timeline：`tree-4d8edd577e4b1db5` / `tasks=share10-quota-diagnosis-r79`。
- 范围：仅只读最新日志、当前代码和 active 配置；未联网、未登录、未向游戏发请求、未启停或修改运行中 worker/设置/账本/业务/测试。本文件是本次唯一写入。
- 证据隐私：日志文件名、profile/账号标识不写入本文；只用文件短哈希、事件计数、枚举、数值和代码行号。日志没有逐事件时间戳，精确的 c1/c2/c4 时刻采用任务消息所给观察；日志内 `readyAt`、数值 nowMs 用于交叉核对。

## 1. 结论摘要

1. **两次成功都在同一个本地游戏日，且是同一个 shareId=10 的同一种奖励，不是两个不同奖励实例。** 观察时刻为 UTC 2026-12-28 16:44:00、16:45:09、16:46:20；换成 Asia/Shanghai 是 2026-12-29 00:44:00、00:45:09、00:46:20，零点之后。当前 active `c_share[10]`：`limitType=1`、`limit=2`、`hasVideo=1`、`award=[[1006,500]]`；`c_item[1006]=珍珠`。两次都是 `shareId=10, ext={opType:1}`，没有别的批次/id。两次服务端接受后额度已满。
2. **`ok:true` 只证明网关没有收到业务错误并返回了同步包，不证明 500 珍珠已入账。** 日志只记 `dsName=G.ISyncData` 和响应顶层键 `$usrTot/taskTot/shareTot`，未保存值；`cycleSummary` 的 c1 `pearlReceivedCount=165` 来自独立珍珠采集 `pearlRecvOneKey.receivedCount=165`（c1 line3249），c2 为0，不能用它归因给 share10。当前日志不能给“两次实际到账各500”的定论，也不能把预计1000珍珠记成收益。
3. **错误 12 是服务端业务拒绝，和“当天领取次数用尽/重复领”最一致；不是客户端冷却或网络错误。** c4 请求发出后 `videoShareClaimFailed ok:false message=share reward claim failed: {"code":12,"args":[]}`；历史只读报告已把“成功后重试回 code12”记为额度用尽，现有代码也将其列为 claimed 类。响应只有数字 code 无 msg，所以不能从数字单独证明为唯一定义，但没有视频缺失、广告凭证错误或风控命中证据。
4. **“用完仍重复请求”成立，但范围要准确：前两次是限额内合法成功，c4 是多发的第3次（1次超限请求）；错误后没有再盲发。** 当前日志 c1/c2 两次成功、c4 一次 code12 失败；c5–c39 有35条 `videoShareCooldownSkip`(share10) 而无更多 claim，错误后持久化冷却生效。
5. **根因不是完全没做额度门，而是额度门读到的“已用次数”没有吸收成功回包/本地已确认成功，跨日旧同步尤其明显。** 成功分支保留 `values` 给调用方，但调用方只抽 `videoDouble`，不合并 `shareTot`、不登记成功计数；终态账本只在 failure 且分类为 claimed 时写。`videoShareTerminalLedger reason=ok` 是**保存拒绝结果成功**，不是领奖成功或到账。
6. 同类风险有旁证：另一份更早、身份哈希不同的日志里，share10(limit2) 与 share14(limit1) 零点前被额度门拦截；跨零点后两者都再次成功，随后又分别吃 code12。只读当前账号的结论仍只来自主日志，不混用另一身份作本账号收益证据。

## 2. 采样与事实表

### 2.1 日志样本

| 标识 | 文件短哈希（sha256前12） | 身份哈希（sha256前8） | 启动 readyAt | 说明 |
| --- | --- | --- | --- | --- |
| L0 当前诊断主日志 | `37beff70ab05` | profile `4bb6b965`；acc `c901d3f1` | `2026-12-28T16:43:59.775Z` | 常规 auto-loop，random 30–58s，应用2.2.209。读取时文件3,559,107字节、30,718物理行、4,978条可JSON解析记录、cycleSummary c1–c39；日志仍在增长，计数是采样值 |
| L1 更早旁证日志 | `c497e993886b` | profile `98271130`；acc `3543798a` | `2026-12-28T15:52:15.744Z` | 另一份更早不同身份日志；仅用来旁证同一代码模式，不当作L0账号证据 |

注：短hash不是账号标识；身份不同由哈希不等得出，未打印原值。日志逐事件对象无时间戳；cycle顺序、readyAt及L1的`nowMs`作为时间推断依据。

### 2.2 L0 主日志逐条（仅白名单字段）

| 行号 | cycle | 事件 | shareId | 结果/关键字段 |
| ---: | ---: | --- | ---: | --- |
| 28 | 1 | `videoShareClaim` | 10 | `ok:true`，`ext:{opType:1}`，`settingKey=claimPearlVideoReward`，`settingSource=profile-setting`，`dsName=G.ISyncData`，`responseKeys=[$usrTot,taskTot,shareTot]` |
| 3556 | 2 | `videoShareClaim` | 10 | 同上；与c1相隔两个cycle，事件顺序为c1成功→c2成功 |
| 4849 | 4 | `videoShareClaimFailed` | 10 | `ok:false`，`ext:{opType:1}`，`message`尾部为 `{"code":12,"args":[]}` |
| 4850 | 4 | `videoShareClaimCooldown` | 10 | `kind=claimed`，`cooldownMs=83640000`，冷却到本地日末；`reason`是上面的失败文本 |
| 4851 | 4 | `videoShareTerminalLedger` | 10 | `operation=record, outcome=persisted, reason=ok`；写的是失败终态 |
| 5–39 | 后续35轮 | `videoShareCooldownSkip` | 10 | 每个c5…c39各1条，总计35；同一窗口没有share10新的 `videoShareClaim/Failed` |

L0中 share10 聚合：`videoShareClaim ok=true`共2；`videoShareClaimFailed`共1；`videoShareTerminalLedger`共1（reason=ok）。没有 `videoShareQuotaExhausted` 或 `videoShareQuotaUnknown` 日志；这只说明c1/c2/c4都通过了计划且没被识别为“已满/未知”，原因是成功用量未写回及快照跨日；不代表配置无额度限制。

其他c1事件用于对照：share9失败`freeWater_tips1`后`kind=claimed`并落盘；share13失败`freeWater_tips2`后`kind=claimed`并落盘；share14失败`$fml_notJoined`后`kind=guild-not-joined`，有冷却但未写claimed终态账本；share11 `videoShareClaim ok:true`是双倍金币buff分支，不是本报告的收入。三条`reason=ok`的 `videoShareTerminalLedger`分别在line26(share9)、line33(share13)、line4851(share10)，三者的服务端结果都是失败；这直接证明该字段不是领取成功/到账。

## 3. 逐问回答

### 3.1 两次成功是否同一天、同一奖励实例？

- **同一天：是。** L0 readyAt=16:43:59.775Z，即当地00:43:59；任务给出的两次成功16:44:00Z、16:45:09Z是在当地00:44、00:45，都在00:00之后。UTC的日期还是12月28日，但客户端`limitType=1`按本地日；本机为Asia/Shanghai，当日键为2026-12-29。旁证L1的配额门在15:59:14Z仍报`sameDay:true,crossDayReset:false`，可见本地日界线是16:00Z附近。两次成功之间没有跨日/零点。
- **同一种奖励实例：是。** active decoded `c_share[10]`只有一行：`name=观看视频领珍珠,tag=sharingPearl,limitType=1,limit=2,hasVideo=1,award=[[1006,500]],openId=share_Pearl,id=10`；`c_item[1006] name=珍珠,type=1`。两请求都是同一shareId10、同一`ext:{opType:1}`；不存在第二个“珍珠视频2”行或另一个id。这里的“实例”按服务端同一天同一 shareId10 配额桶理解。
- 由于该行`limit=2`，两次成功恰好把当天额度用掉2份；在未见此前成功的前提下，它们本身不是超发。c4第三次才是超限尝试。

### 3.2 错误12是什么？

1. **直接证据**：line4849在发出请求后返回 `ok:false`，文本 `share reward claim failed: {"code":12,"args":[]}`。`work/game-protocol-gateway.mjs:78-93`：`washResponse(raw)`发现`rsp.errMsg`即构造 Error并抛，标记`business-rejected`；`claimShareReward`在`work/video-reward.mjs:230-249`捕获后记`Failed`/`ok:false`。因此这是服务端应用层业务拒绝，不是WS断线/超时/客户端主动跳过，也不是`videoShareClaimCooldown`自己生成的拒绝。
2. **含义佐证**：`work/video-share-line.mjs:66`的`CLAIMED_FAILURE_PATTERN`明确包含`"code"\s*:\s*12`，`classifyVideoShareFailure`返回`kind:"claimed"`、冷却到本地日末；`work/video-share-cooldown.test.mjs:56`测试名直写“服务端回额度用尽 code 12 → 判 claimed”。历史只读文档``docs/specs/2026-12-15-verify-…-loop/report.md:36`（中间数字已省略）`记share10当时“第1轮领到；之后重试回 code12”，同表share13也出现多次code12；`docs/specs/2026-12-21-main-account-log-mismatch/plan.md:14`把“错误码12”纳入领取数据不匹配。现有证据把code12与“达到当天额度后的重复领取”对应。
3. **不是什么/不能过度推**：不是视频播放失败返回，因为客户端日志只知请求被服务端拒绝，未出现播放/广告token失败事件；不是冷却时间没到，客户端冷却是在失败后才写入；不能证明风控命中，历史重复模式也出现code12，更符合额度。数字code无msg，无法声称官方协议文档逐字定义或排除所有其他业务拒绝。
4. 对当次c4，前两次成功×award500对应额度2，c4在第3次到达后返回12，与额度用尽最一致。分类代码把它当`claimed`是兜底语义，不等同于真正“已领取奖励”。

### 3.3 是否用量用完仍重复请求？根因是什么？

- **事实**：c1成功（第1份）→c2成功（第2份，达到limit2）→c4又发一次并被拒code12。即在已经用完额度后多发了**1次**；不是每60秒持续雪崩。c5–c39共35个跳过，错误后的终态冷却把后续压住了。
- **门控本来就有**：`work/video-share-line.mjs:319-324`调用`buildShareQuotaPlan(targets,{syncValue:syncForGate,configRows:loadShareConfigRows(),nowMs:Date.now()})`，只对`quotaPlan.allowed`发（lines325起）；`work/share-quota.mjs:240-318`根据`shareTot.recvCnt/shareCnt`、`limit`及本地日决定，`usedCount>=limit`返回`quota-exhausted`；成功/未知日志才在`plan.logs`。L0未见额度拒绝/未知日志，且确实发了第3次，说明c4的计划把使用量判成未满（或可放行）；具体当时数值未记录，不能编造。
- **成功回包被丢弃使用量**：`claimVideoShareWithThrottle`的`values`收集每个`claim.result.value`（`video-share-line.mjs:189-200`）；`claimConfiguredVideoShares`循环里只抽其中`videoDouble`并`return {videoDouble}`（lines329-339）。`inspect-garden-dryrun.mjs:552-560`也只把`shareRefresh.videoDouble`并回`syncValue`，注释明确“不合并道具增量”。`values`中的`shareTot`包含更新后的分享计数，但没用于下一次门控；也没有每成功一次的自增本地用量。因此同进程c2/c4继续读入旧的已用次数。
- **成功不写终态，失败才写**：`video-share-line.mjs:210-253`的持久化/冷却只在`if(failure)`内；成功不写`videoShareTerminalLedger`、不写claimed账本，也不设置该shareId的冷却（现有测试`:430 成功领取不写持久账本`）。所以前两次成功未留下任何门控会读取的本地成功凭据。
- **跨日旧记录放大**：额度计算以`shareTot.uTime`早于本地零点时把已用重置0；新日起初同步里是前一日旧记录，或者成功后返回的当日新shareTot被忽略，门控一直看不到新成功。L1不同身份旁证：share10的`QuotaExhausted`在c1–c11共11次，最后一条`nowMs=2026-12-28T15:59:14.683Z,recvCnt=2,shareCnt=2,limit=2,usedCount=2,remaining=0,sameDay:true,crossDayReset:false`；share14同样c1–c11共11条(recv1,limit1)。随后L1的c12(6392行)share10再次成功，c13(6715行)又成功；c15(10223行)share10即code12失败。share14在c12(6397行)成功一次后c13(6717行)code12。这不是本账号L0的数据，但演示了门槛“零点前拦住→零点后成功响应未反馈→再次超发→错误12兜底”的同一缺陷。
- **定性**：不是单纯服务端计数错，也不能说“无脑重复”；是可用额度未闭环的确定代码缺陷/设计遗漏。配额来源依赖同轮外旧快照、成功不扣本地账，等到服务端拒绝才用失败终态止住。

### 3.4 其他shareId是否有同样形态？

| shareId | active limit/奖励 | 当前L0 | L1（另一身份旁证） | 风险判读 |
| ---: | --- | --- | --- | --- |
| 10 观看视频领珍珠 | limit2，award 1006×500 | c1/c2成功、c4 code12、后续35跳过 | 零点前11次额度拦截；c12/c13成功，c15 code12 | **本账号已实证**；其他成功的同路径 |
| 14 公会视频建设 | limit1 | c1失败未入公会，无关 | 零点前11次额度拦截；c12成功后c13 code12 | **旁证日志实证**同一缺陷；但需先入公会，不建议为此功能刻意入会 |
| 9 水车看视频 | limit6，award 7×30 | c1 freeWater_tips1已领取，未成功 | 零点前额度拦截（c1触发器需查同状态），零点后首次非额度错误 | 与10共用throttle/成功不反馈；A+水车路径另调`checkVideoShareQuota`；若未来成功仍可能同类，未观察到成功后的第7次 |
| 13 中午/晚上水滴补领 | limit3，ext id0/1 | c1未到补领时间（尚未成功） | 零点前额度拦截；零点后非额度失败 | 共用同一成功不反馈路径；变体首档成功后是否会多试需单测覆盖 |
| 11 双倍金币buff | limit999，无道具award | c1 ok:true（buff分支） | c49/c64 $dataErr、c77 ok:true；有独立续期跳过逻辑 | 长期上限不同；共享忽略success返回但未证超发，不在本缺陷重点 |
| 8/15 商城礼包 | 8 limit20/15 limit10，有cd180 | L0未在本批claim事件中 | 不在本次对照 | `free-giftbag-line.mjs:53-63`也调用额度plan，但礼包分支另走`claimFreeGiftbags`；未证实同形态，不能混称已受影响 |

代码上`claimVideoShareWithThrottle`对上述A路径各id统一；`waterwheel-bucket-line.mjs:291-311`的A+也在调用前`checkVideoShareQuota(shareId,next,nowMs)`，成功回包仍未在此处并入next。因此修复要覆盖A与A+，但已实证的超发只有L0 share10与L1 share10/14。

## 4. 可证的最小修复方案（仅建议，未改代码）

### 4.1 核心改动

**在不新增请求、不依赖错误12兜底的前提下，让每次已确认成功的领取立即消耗本地可见的一份额度。**

1. 在`work/video-share-line.mjs`的成功路径维护“本地已确认成功用量”：按`(本地日键, shareId)`计数，每次`claim.ok`且通过正常响应返回后加1；日期切换归零。状态挂入现有`automationState`（或`claimVideoShareWithThrottle`的共享state），A、A+两条入口共同使用，不要使用会跨进程写盘的业务账本；这属于内存运行态，不是奖励账本。
2. 若成功回包`value.shareTot`可解析，优先提取当日`recvCnt/shareCnt`并与本地计数取较大值；回包缺失/脏结构时仍用“本次成功+1”的保守下界。不要因为解析失败把用量当成0，也不要整包合并 `$usrTot/taskTot` 导致道具重复记账。
3. `work/share-quota.mjs`的纯门控输入增加“本次进程已确认成功次数”，有效已用=max(当日可读同步计数, 本地成功次数)。`limitType=1`时只累计同一本地日；到`usedCount>=limit`立即`quota-exhausted`不发。零额度/未知缓存保持原有策略，但“已知成功记录”应使usageKnown成立。
4. 对A路径在`claimConfiguredVideoShares`循环每次返回后更新；对A+在`claimVideoShareWithThrottle`内部成功返回时更新共享计数最不易漏。保留现有code12→claimed→冷却到日末与终态持久化，作为服务端意外拒绝的兜底，不把该兜底当常规限额机制。
5. 保留`videoShareTerminalLedger reason=ok`的存储语义不改；可另加日志字段（如`confirmedUsage`）以供只读验证，不必动现有日志消费。不要在诊断轮改名或修改运行中代码。

### 4.2 可证行为（修复后的验收标准）

- 纯函数/编排：limit2、同一本地日，模拟sync显示0，第一次成功→本地used=1仍允许第二次；第二次成功→used=2；第三个调度周期不调用`gs.usr.share`，只产生额度用尽/跳过日志。
- limit1同理：第一次成功后下一轮0请求；本地零点后`localDayKey`改变才重新从当日快照/0计数，此时允许新一天第一次。
- 只对服务端明确成功（`claim.ok && result.value`）加计数；失败/未知/缺少响应不加。失败后仍走原code12/已领取/未加入公会分类；错误12之后的c5–c39不应变成重复请求。
- 不把`ok:true`或成功计数当成到账；到账必须另看权威资源差值。
- **边界**：此最小改动解决同一进程内（含跨零点）已证实的超发，不宣称单靠它覆盖“成功已回包但进程在更新磁盘/新进程读取旧同步前被杀”的崩溃窗口。若要求跨重启也绝不重发，需要另立任务决定是否允许把已确认成功写终态（会改变现有测试`成功领取不写持久账本`的产品语义）；不要偷偷扩大本次最小补丁。

### 4.3 受影响测试与新增用例

- `work/video-reward.test.mjs`：已有`buildShareQuotaPlan`/`isShareQuotaExhausted`纯测试，但都是给定固定syncUsage。新增“连续两次成功逐次加用量/第三被挡”“回包shareTot不可解析时用confirmed计数”“跨本地日重置”“A与A+共享计数”。
- `work/video-share-claim-cache.test.mjs`：`claimVideoShareWithThrottle`/`claimConfiguredVideoShares`编排用模拟请求。新增成功驱动额度集成测试：limit2首两轮各1请求成功，第三轮0请求；断言总请求数2，非3，并保留原有同轮cache/水车共用节流断言。
- `work/video-share-cooldown.test.mjs`：保留code12判claimed到日末及`成功领取不写持久账本`两测试；新增“失败不增加confirmedUsage；成功只增内存计数而非终态文件”。若将来采用持久化成功回执，则该文件line430相关测试必须重写并作为非最小决策单列。
- `work/inspect-garden-cycle.waterwheel-video.test.mjs`（及waterwheel-video相关测试）：A+也走同一throttle；新增成功确认后本地用量上升、后续cycle不再发。
- 本次只定位受影响文件/断言，**未修改也未运行测试**；实施时按项目固定顺序重新跑目标测试、check/typecheck等由实施任务负责。

## 5. 受控实机验证预算（仅计划，未执行）

前置：先由有权限的实施/验证轮完成最小补丁与单测；只在已获授权的测试号、下一次本地日重置后（Asia/Shanghai 00:00后或确认shareTot used=0）启用。不碰主号，不改当前运行worker，不在此诊断轮执行以下动作。

| 项目 | 预算/步骤 | 通过证据 |
| --- | --- | --- |
| 请求预算 | `gs.usr.share shareId=10`最多**2次实际请求**（这是达到limit2并证明第三次被门控所需的最小次数）；预期额外的第3次share10请求为**0**，不故意放行第三次去复现code12 | 日志只有2条share10 Claim；之后连续至少3个调度轮只有额度/跳过，无新的share10请求；若补丁失效可能触发第3次，所以验证前先有单测并设即停条件 |
| 到账核对 | 每次成功前后用已有只读同步摘要核对`c_item1006`珍珠余额/相关`$usrTot`字段差，并读shareTot recvCnt；记录先基线后第一笔差、再第二笔差 | 两次成功各出现可归因的+500（合计基准+1000）且recvCnt到2，才可写“实际到账”；仅有ok仍写收益未证实 |
| 中止条件 | 首个非预期code/unknown、余额差不足/方向异常、日志出现第3个真实请求、账号错误/运行异常任一即停 | 不重试、不补发、不把拒绝当收益；保留脱敏计数，不记账号标识 |
| 额外只读检查 | 若允许验证跨进程，可另约一次受控重启观察是否0请求；本次不改运行状态、未做重启 | 只有修复包含对应持久化策略才可作为验收，否则只记残余风险 |

## 6. 未做与限制

- 未执行实机、未请求、未登录、未停启worker、未改设置/状态/日志/业务/测试；未跑测试套件。本文所有结论来自日志计数/白名单字段、当前源码和active静态配置解码。
- 当前主日志在增长；表中计数为读取快照（cycles到39），不追求不断追加轮数的全量统计，但已覆盖异常发生、失败和后续冷却。
- 不能证明c1/c2两次500都已到账；不能从数字12本身证明唯一协议语义；不能证明其他shareId9/13/11已实际超发。没有把“理论上限×单次奖励”当确定收益。
- 旁证L1是不同身份哈希，仅说明同代码路径、不作为当前测试号资格/收益依据。

已完成只读诊断；下一步应由Lead决定是否批准单独实施上述最小补丁与受控实机验证预算。