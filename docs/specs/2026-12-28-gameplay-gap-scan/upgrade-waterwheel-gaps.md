# 花朵升级、水车水桶与“大水桶”只读缺口报告

已读手册：AGENTS.md、docs/guides/workflow.md、docs/guides/automation.md、docs/guides/safety.md、docs/guides/code-gates.md。

观察截点：2026-12-28 20:19:22（测试号状态文件 updatedAt 及当日最后一轮日志）。本文只读分析源码、配置、现有状态与日志；未登录/截屏、未发请求、未运行测试/门禁、未改代码/设置/默认/日志。20:53 左右观察到测试号状态被其他进程更新为 claimed=29；那不是本次操作，也不纳入停机时点判断。

## 1. 花朵升级：执行了，但被守卫全拒；不是没接线、默认关或已升级

- 设置摘要：两个账号的读取设置里没有花朵升级开关；`work/automation-settings-defaults.mjs:25-27,60,106` 只定义水车/视频与升级模块间隔。升级环境开关的判定见 `work/flower-upgrade-guard.mjs:49-56`：未设置=旧路径默认处理，`0`=关，`guard`=守卫，其他值失败关闭。出现 `flowerUpgradeGuardSkip` 本身证明已进入 guard 分支（`work/flower-upgrade-line.mjs:39-45,171-173`），不是 disabled。
- 当日 00:00 至 20:19 的测试号日志共有 **252 次** `flowerUpgradeGuardSkip`、**0 次** `flowerUpgrade`、**0 次** `flowerUpgradeGuardEvidence`、**0 次** `flowerUpgradeError`。结果全为 `no-eligible-candidate`；最后 20:19:22 轮转日志有 14 次（cycle 1 第43行，…，cycle 99 第64063行），证明一直尝试到停机前。
- 每次拒绝清单完全一致（各252次）：23007/L7、23006/L8、23001/L9、23003/L9、23004/L9、23005/L9 均 `whitelist-miss`；23002/L10 为 `payback-too-slow`。没有 `gold-floor`、`essence-floor` 等资源拒绝；按 `work/flower-upgrade-guard.mjs:229-230,264-309,343-371`，守卫计划没有放行，所以该轮不会调用 `gs.cultivate.upgrade`（`work/flower-upgrade-line.mjs:206-237`），也就不会产生升级成功证据。
- 对 23002/L10 用最新配置 `f950a` 复算：升 L11 花金币12000+花精22002×180；单地块日净金币增量约780.72，回本15.37天；720滴口径回本0.62天。源码默认要求两种口径都≤3天、且日金币上限10000（`work/flower-upgrade-guard.mjs:38-47,264-286`；默认值可能被环境覆盖，但日志已经实测判为回本过慢）。即使放宽回本，12000也高于默认日上限；本轮尚未走到金币/精华底线检查，不能归因为“看到钱不够”。
- 定性：这是**有意的试运行守卫覆盖不足/策略过严**，不是自动升级默认关闭或运行故障。`docs/specs/2026-12-23-resource-maximization/flower-order-demand-ledger.md:35` 也记录首版只建议先白名单23002。直接原因是六种候选不在白名单、唯一白名单候选 L10→L11 回本不达标；**证据强**。用户20:19停机后的人工操作无法由当日自动日志判断，但自动化侧确实未发升级、未成功。

## 2. “大水桶”：真实名称未证实；最像的是“挑水工”大桶图标，且已领满

- 解码最新配置369表、检索最新客户端 `game.js` 与设置/状态，没有字面“大水桶”；但**不能据此说玩法不存在**。
- 当前最强图片线索：`work` 之外的客户端主包 `runtime/game-code/versions/541.0.24-2d0f2e199d6f/tar/game.js:114` 的 `FreeWaterNpc` 显示组件变量名 `img_bucket`，把 Sprite 资源设为 `map_waterwheel_st`（非窗口期加后缀1）；同处加载 `wgts/home/freeWater/FreeWaterNpc.prefab` 与 `FreeWaterDlg`。配置 `c_open.sys_freeWater` 的中文名是“挑水工”（sysNumber 52），`c_help.sys_freeWater` 写每天11–14点、17–21点送来水滴；`c_gameCfg.$freeWaterNum=[7,30]`、`$freeWaterTime=[[11,14],[17,21]]`；客户端调用 `gs.freeWater.recv`（game.js:149）。
- 若“大水桶”指这个挑水工桶图标：**并不是没领**。20:19:22 日志首次/每次 `freeWaterReceiveSkip`（第404行起到第64364行，共99次）都写“挑水工今日领取次数已达上限 2”，receivedCountToday=2/maxDailyCount=2；当日成功两笔：11:11:54轮转日志第62550行 idx0（0→33，记为synced），17:21:32轮转日志第37184行 idx1（0→32，synced）。**证据强**；配置每份赠30滴，观测增量含同时段恢复，不能把33/32全算奖励。
- 因未看实际图标，**“大水桶=挑水工”仍是中等偏低置信候选，不能当已证规则**。若用户指另一个图标，需一张脱敏截图/人工指认后再映射。另“储水桶(7级)”仅见 `c_item` 1541/1608，是喵田拾趣/田园奇趣造物台棋子文字，暂列为低相关候选。

## 3. 水车 normal/video 桶：当前卡在视频桶保留策略，不是缺桶或缺水滴

- 20:19:22 测试号状态（`runtime/status/<测试号>/garden-status.json`，当时约1.13MB那份）摘要：`claimedBucketCount=5`、`maxBucketCount=60`、`remainingDailyBucketCount=55`、`storedBucketCount=8/8`、水滴1/65、阈值16、`waterDropLow=true`、`autoReceiveEnabled=true`、`configuredSkipVideoBucketsEnabled=false`、`skipVideoBucketsEnabled=false`、`nextBucketNo=6`、`nextBucketIsVideo=true`、`videoBucketList=[6,26,30]`、`canReceive=false`、reason=`next-bucket-video-retained`、reasonText=“下一桶是视频桶，保留不领取”。设置文件同值：autoReceiveWaterwheelBuckets=true、skipWaterwheelVideoBuckets=false、claimWaterwheelVideoReward=true；主号三个值也相同。
- 规则：解码 `g-data.f950a.text` 的 `c_waterwheel`：桶生成间隔30、库存上限8、日上限60、单桶基础水量档3–7、`$bucketAdvRate=1000`、视频分享ID9。`c_share[9]` 名“水车领取水桶看视频奖励”，限6次、奖励[[7,30]]即30滴/次。普通桶直接收；video桶仅在开启“跳过视频桶”或进入临期强制清桶窗口时才允许走 `gs.waterwheel.skip → gs.waterwheel.recv` 只领基础水滴（`work/waterwheel-state.mjs:136-154,188-243`；`work/waterwheel-bucket-line.mjs:280-355`）。同时还要有种植需求、水滴低于阈值16、有库存、尚在60次/日和失败限额内；默认单轮最多8次（`work/automation-settings-readers.mjs:183-191,1211-1216`）。`claimWaterwheelVideoReward=true` 只是视频分享奖励的附加开关（`gs.usr.share` shareId9），在已计划到video桶时才顺手领取，不能打开保留锁；今日本地终态账本已命中 share9（哈希键含日期与shareId），20:19:22日志第25行也写 `persisted-claimed`，当日未见 shareId9 成功领取。
- 实测动作：今日截至20:19只有5笔成功 `waterwheelReceive`：00:04:44轮转日志第41660/44099行分别为第1、2桶；00:56:38轮转日志第5767/8906/9357行为第3、4、5桶，第5桶后 `afterNextBucketIsVideo=true`；紧接第9360行首次记 `next-bucket-video-retained`、next=6。20:19:22轮转日志99轮全是该原因（第400行cycle1到第64360行cycle99），无 `waterwheelVideoBucketSkip`、无 `waterwheelReceive` 成功、无 `waterwheelReceiveError`。**直接原因证据强**：自动收桶在跑，5个普通桶也确实自动领了，卡点是第6桶为video且设置选择保留。
- 不是无法领：代码有开启 skip 的路径，且默认临期窗口为每日重置前90分钟（22:30–24:00，可由环境变量改；`work/garden-action-time.mjs:104-110,121-129`）。窗口内 `forceReceive=true`，清桶上限提升到至少60（`work/waterwheel-bucket-line.mjs:55-60,188-191`）。但20:19:22轮转日志没有任何 `waterwheelMidnightFlush`，随后测试号无新日志，说明当天进入22:30窗口前已停；如果之后不手动/不恢复运行，剩余桶会拖到零点清零。这是**策略性推迟的正常行为，却在“到点前会停/手动登录”的实际使用下形成领取缺口**，不是默认全关。
- 主号：20:33快照 state.count=60；20:53快照发现 claimedBucketCount=60/max60、remaining=0、stored=0、nextBucketNo=null、水滴约1073/65、advList=[8,24,26,29]。19:07首条水轮跳过已显示 remaining=0/max60（当日第一条水轮日志第2675行），但主号今日本地日志只从18:57开始、此前无自动日志；未见任何 `waterwheelReceive` 成功。因此它只证明**服务端计数上限确可到60、该账号今日已用完额度**；不能据此说60桶都是本自动化所领、更不能证明视频桶的30滴已到账。若这60含视频桶，来源只能是先前/人工操作或其它成功路径，当前日志不能归因。

## 4. 图片/资源线索与待确认项

- 最新版本541.0.24、数据f950a、资源清单aabc9（与当日巡检报告一致）。`…/my76agiu…/resource-config/resources-config-aabc9.json:1 paths` 中可查的水车/水滴候选名：`[690] ui_waterwheel`、`[3145] txt_waterwheel_jl_1`、`[18397] txt_waterwheel_jl`、`[18185] bg_waterwheel_sc`；挑水工图片：`[139] img_freewater_st`、`[8292] img_freewater_tsg`、`[8748] img_freewater_lqsd`、`[15670] img_freewater_lqsd1`。这些是资源名/待看图线索，不是规则证据。
- 客户端 `game.js:114` 还引用 `wgts/home/waterWheel/BucketComp.prefab`、`WaterWheelDlg`、`WaterWheelAdDlg`、`FreeWaterNpc.prefab`；`game.js:149` 的接口字面量有 `gs.waterwheel.enter/recv/skip`、`gs.freeWater.recv`、`gs.usr.share`。`WaterWheelAdDlg` 普通按钮走 `waterwheelCtrl.skip → recv`，视频按钮走 `UT.share(9,{opType:1})`；视频桶按 `advList` 含 `count+1` 判定，可佐证配置中的`[6,26,30]`。
- **限制**：最新候选包本地只有14个文件（游戏主包及启动资源），没有 `.prefab/.atlas/.plist/.sprite` 二进制，也没有这些 UI 的实际像素，仅能读代码和清单名，未看图、未截屏。要确认“大水桶”图标身份，需要人工看脱敏截图或批准后查看资源字节；不能凭 `img_bucket` 命名把猜想升级为规则。

## 5. 证据强度、优先级与验证建议

| 项 | 判断与强度 | 优先级/风险 |
| --- | --- | --- |
| 花朵升级 | 高：执行252次全拒、0请求/0成功；白名单6个+回本1个 | P1 覆盖/策略缺口；不建议裸开或绕守卫，先评估全候选真实净收益；停机后人工结果未知 |
| 挑水工“大水桶”候选 | 中低：代码/配置/日志指向，但名称未证；已领2/2=高 | P2 先人工指认；若指挑水工，无需补领 |
| 水车水桶 | 高：5/60、next6 video、99次保留、0成功 | P1：默认只推迟到22:30，停运/手动登录即漏领；不得为追数擅改默认、反复重试或把保留说成到账 |
| 主号60桶 | 仅额度用尽=高；自动化归因/全部到账=未知 | 不能作为测试号自动领满60的证明 |

验证建议（均只读或另行授权实机，不在本次执行）：①让用户/人工用脱敏截图指认“大水桶”；若为挑水工，核日志已2/2即可。②水轮先查当前环境是否覆盖 `WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES`、`WATERWHEEL_MAX_RECEIVES_PER_CYCLE`，评估“临期才领”是否仍符合持续运行；若要验证video路径，仅测试号、事先约定请求预算并确认关闭/过期窗口及水质条件，检查 `skip→recv`、计数与水量的前后差；禁止为验证直接改生产或主号。③花朵应先做全候选（含六种被白名单挡住的）只读收益表，再决定是否扩展白名单或调整3天口径；23002当前升级成本高且回本慢，继续挡住有资源保护理由。本次没有运行任何测试或请求，不能报实机通过。
