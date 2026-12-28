已读手册：AGENTS.md、docs/guides/workflow.md、docs/guides/automation.md、docs/guides/safety.md、docs/guides/code-gates.md。

# 社交 / 社区玩法遗漏扫（social-features-sweep）

- 日期：2026-12-28（Asia/Shanghai）；共享任务：task-251。
- 执行：social-feature-scout；Status: Draft（只读侦察）。
- 边界：只读静态源码、配置、帮助文本与资源清单；未登录、未连控制台/游戏/网络、未发请求、未截图、未运行测试或程序入口、未做 Git 写操作、未改代码/设置/默认/日志；只新增本报告。文中“当前”除非另注均指当前仓库里的 541.0.24 客户端和 f950a 静态配置，不等于服务端此刻开放/可领。
- 脱敏：不记录账号、昵称、UID、凭据、运行日志或状态快照原值；所有数字来自静态配置或公开客户端逻辑。

## 1. 结论先行

1. **社交模块里没有找到“既不用其他真人、又明确有免费奖励、目前完全没做”的新增零成本领取。** 有确定免费东西的入口，要么已经有自动化（公会土地、公会视频建设、组团订单、邮件附件、已完成每日任务领奖），要么依赖真实好友/公会成员/外部平台（好友摘花、公会分享、公会竞赛、圣诞树分享、邀请/召回）。
2. **P1 先人工核实、不要直接开自动：好友摘花**。每名好友基础 10 次，另可用友情币买次数；每日任务池有“摘取好友 N 朵花”奖励，成长之路也有两次摘花目标。它直接涉及其他真人好友的花园，需先确认有人可摘、用户是否接受这种社交行为。`work` 内无任何 `frdSteal`/`frdHome` 实现。
3. **P1 条件型：公会分享、公会竞赛**。奖励规则存在，但分别需要公会成员实际来拿花/同会≥5人做竞赛任务；没有实现，也不宜由本号单方面刷。**公会土地自动收获已经实现，别再列成遗漏**；公会视频建设也已由默认开启的奖励入口覆盖。
4. **红色仅提醒：当前圣诞季的“星辉映礼/圣诞树分享”**。帮助明确有好友领奖、被领取进度奖励；配置给出四档好友礼物与四档进度奖励。它只在活动 5321 的阶段2/3可由 `ActChristmasTree26Dlg` 打开，依赖真实好友互惠；同活动含抽奖部分，work 对 `christmasSled`/圣诞树/相关领奖接口 0 命中。本次不能证实当前账号已到门槛或活动仍在开。
5. **清掉“看起来像、其实已关/无奖励”的假缺口**：好友邀请活动 `frdSharePrefix`、邀请壕礼 `sys_callFriend`、微信群分享 `sys_wxGroupShare`、回归福利 `sys_playerBack`、微博关注粉丝福利 `act_wbFansReward`、拍照 `sys_photo`、星耀/代言人花园 `act_spokesGarden` 在当前 `c_open` 均 `closed:1`；帮助文本/图标仍在不能算可做。好友点赞 `$likeRwdMax=0`；花展点赞只证得次数限制与人气交互，未证得可领奖励。

### 证据口径

- 最新客户端：`work/game-pkg-latest/tar/game.js`（12,084,649 字节）；最新静态配置：`runtime/game-data/versions/f950a/g-data.f950a.text`（manifest：代码 541.0.24、数据 f950a、compatible；实解 369 表 / 46,557 行）；资源路径清单：`runtime/tmp/official-541.0.24/resource-config/resources-config-aabc9.json`（20,668 条 path）。
- `c_help` 是游戏自带帮助，不是实测。`c_open.closed=1` 是当前配置的关闭标记；未标记 closed 也仍可能受日期、任务进度、服务端 phase 限制，均未实机。
- 本报告只把“配置/帮助原文 + 客户端代码引用”当已证；图标/文件名只证明资源存在，单列 §6。

## 2. 优先级与遗漏总表

| 优先级 | 功能 / 状态 | 已证奖励与上限 | 成本 / 风险 | 当前实现 |
| --- | --- | --- | --- | --- |
| **P1 人工确认** | 好友摘花（含偷花记录、跨服好友同接口） | 每好友基础 10 次；可再买：普通10次，同公会+10，闺蜜等级另加10–55，时装技能另加；1友情币/次。每日任务池有摘25/40/60朵档，奖励经验80+金币64。 | 需要真人好友及其成熟花；未经同意去摘会消耗社交信任；友方收益未完全证实。 | 无 `frdSteal`/`frdHome` 实现；已完成时每日任务奖励由日常任务线领。 |
| **P1 条件型** | 公会分享 / 公会竞赛 | 分享：4格、初始取1次、最大领取4次；被拿每份4公会币，全拿完额外5；每份数量=花等级×12，上限180。竞赛：≥5人；公会分每+700全员宝箱；竞赛币换奖励。 | 必须同公会活人互动；公会分享还依赖他人来拿；竞赛开箱/榜单是否手动领取待实测。 | 均未实现。 |
| **已覆盖** | 公会土地收获 | 每花同时给对应花2精华；地等级0–10库存6→36、成熟900→600秒。 | 需已入公会且有地；自动 harvest 不处理买种子/扩地。 | `heartbeat-line.mjs:92`、`fml-land-state.mjs:176`；`inspect-garden-dryrun.mjs:1005`。 |
| **已覆盖** | 公会视频建设 | 每日1次；`rwds=[[1,10]]`=元宝10，另 `ctb=20`（公会币）、`wealth=20`（公会财富）、`score=20`；`c_share#14`。 | 走自动视频分享通道；源码自注绕过广告有平台规则/封号风险，不宜扩面。 | `claimGuildVideoReward:true`（`automation-settings-defaults.mjs:64`）；`video-reward.mjs:181-186`。 |
| **已覆盖** | 组团订单 | 居民单50/100次后触发；完成越多倍率越高；每次完成可花60元宝续1次。 | **不要求真人队友**（仅本号订单）；续次默认拒绝。 | `team-order-runner*.mjs`；默认开启付费续次保护（settings defaults:41-42）。 |
| **已覆盖** | 邮件免费附件 | 任意免费附件；付费字段邮件不领。 | 仅到邮件才触发；送礼、补偿等被动收入。 | `claimMailRewards:true`；`mail-state.mjs:167-169` 过滤付费。 |
| **红/仅提醒** | 星辉映礼·圣诞树分享 | 好友奖励4档：花坊币30/加速卡30/水滴30/元宝20；进度1→花坊币50、2→加速卡50、3→水滴50、4→元宝50；每号最多领4份好友奖励。 | 活动 phase 2/3 + 真实好友；同一事件含抽奖部分（单抽耗圣夜冰晶1、120开高阶、230保底），不建议自动。 | 0 命中 `christmasSled` / `recvFrdRwd` / `recvProcessRwd`。 |
| **红/仅提醒** | 邀请、召回、好友赠礼、外部助力 | 有档位奖励但需新用户/离线≥15天回归者/好友付款/其他微信用户；具体数值不写成确定。 | 真人、外部账号、实物信息或付费；不自动。 | 未实现且不应实现。 |
| **无奖励/不优先** | 花展/好友点赞、聊天、家园摆设、猫庭院、公会花展、公会能量树 | 花展：每日10赞、同一玩家每周1赞、不可撤；好友点赞奖励上限0；其余未发现个人可领奖励。 | 时间、误触、礼仪分/社交风险。 | 无需补领取。 |

## 3. 好友 / 闺蜜 / 个人花展

### 3.1 好友摘花（最值得先核对规则）

- 接口证据：`gs.frdHome.getFrdHomeInfo {frdUid}`；`gs.frdSteal.enterFrdSteal`、`steal`、`stealOneKey`、`getStealStateByUids`、`enterAddFrdSteal`；帮助 `c_help.sys_frdStealRcd` 说明“好友每次摘取自己的花朵”进记录，记录保留最近100条，可回访有可摘花的好友。
- 上限证据：`c_frd` 全局行：`$stealMax=10`、`$pickMax=10`、`$fmlPickMax=10`、`$pickAddCost=1`、`$friendCoinMax=500`、`$coinMax=1000`。`game.js` 的 `getStealCntMaxNumByFrdUid=10+已买次数`；`getStealCntMaxBuyNumByFrdUid=10+闺蜜c_bestieLvl.addPickMax(同公会好友再+10)+时装技能次数`。`c_bestieLvl` 1–10 级 `addPickMax` 依次为10/15/20/25/30/35/40/45/50/55。购买消耗道具1305“友情币”，1枚/次。基础次数/已买次数在 `rTime` 刷新后归零（疑似日界，未实机确认）；`c_help.sys_bestieExchange` 明确“每日可兑换”，普通好友10次、同公会好友增加10次、闺蜜额外增加且等级越高越多。
- 友情币：1305 道具说明“好友摘花赠予”；c_frd 的 `$friendCoinMax=500` 被 `game.js` 记录页直接当 `_todayMaxNum`，绑定今日值；`$coinMax=1000` 绑 `_maxNum`，客户端仅露字段，本报告不擅自把1000说成每周上限。**摘一朵实际给几朵花/几枚币未在静态配置找到逐次公式，不写推测数值。**
- 关联任务：`c_task_dly#30240001`（权重100）：“摘取好友${value}朵花”，目标值数组25/40/60，`rewards=[[2,80],[11,64]]`=经验80、金币64，score15。每日任务一般轮默认会领已完成奖励（`daily-task-only-gate.mjs:1-3`），但**不会替用户完成摘花动作**。成长之路另有一次性：摘好友10朵→水滴10、摘20朵→水滴10（`c_task_roadGrow#30240001/#35240001`）；还有好友1人→元宝10、好友5人→金币5000、入会→随机土壤2、公会分享1次→元宝10、公会建设3次→花坊币10。
- 未实现证据：`work/**/*.mjs` 搜 `frdSteal|frdHome|getFrdHomeInfo|frd\.like` 为0；不存在相关请求、额度或账本。
- 最小验证（下一次，只读）：不用发请求，先确认有没有可用的真实好友；若用户仅有一两个小号且不熟，不应把采摘做成常驻。若继续，先以人工一次核对“目标好友有可摘花、摘取后账目和友情币变化、当天可否重复”，再谈单轮1次+账本。

### 3.2 好友/闺蜜其他交互

- **好友人数/刷新**：`c_help.sys_frd` 好友上限150；推荐列表每6小时可刷新；每日有通过好友申请限制。`c_frd` 还有 `$friendsLimit=150`、`$recInterval=6`。只影响加人，不是可领奖励。
- **好友点赞**：`c_frd.$likeMax=2`、`$likeRwdMax=0`（奖励上限0）；`gs.frd.like` 只看到 `{uid}` 回调。没有可领奖励证据，不做。
- **聊天**：`c_open.chat`、`sys_worldChat`、`sys_prichat` 开放；c_frd 有 `$chatMax=20`、`$chatTextMax=120` 及 `$chatLimit` 三档。帮助 `sys_reputation` 明确不文明/刷屏等扣礼仪分。未找到聊天直接发奖的配置或接口；不建议脚本代聊。
- **闺蜜**：`c_open.sys_bestie` lvl20 开放；`c_bestieLvl` 除采摘购买加成外还有 `flowerAdd` 2000–5000（字段名为配置事实，具体作用本次未逐行验证）。`c_bestieFire` 连续火花5/15/30/60/120/180天只解锁闺蜜背景17401–17406，另有重燃冷却2/5/7天；没有元宝/道具奖励字段。全部要真实双人互惠，work 对 `bestie.enter`零实现。
- **个人花展点赞**：`c_help.flowerShow_1` 明确每日最多赞10次、次日0点重置；同一玩家每周仅1次、周一0点重置；点赞后不可撤回；可展示花朵/设权限。`c_fml.$likeNum=10`、`$likeRestTime=7` 是数值佐证。客户端 `FlowerShowUT`→`gs.fmlFlowerShow.likeOther {targetUid}` 回包只更新 `likeCnt`，没看到发奖；`fmlFlowerShow.likeOther` 与 `cancelLikeOther` 接口存在，但帮助写不可撤回。因此是社交/人气动作，不列奖励缺口。
- **好友分享活动**：`frdSharePrefix` 当前 `closed:1`；`c_frdSharePrefix` 残留门槛2/3/4档及奖励不该算当前遗漏。

## 4. 公会 / 团队

### 4.1 公会建设（部分已覆盖）

- 开放：`c_open.sys_fml` 条件 `['$mainTask','1150001']`；`c_fml.$lvlRqd=13`，`c_help.sys_fml` 说明公会每周最多加入200名新成员（限制非奖励）。
- `c_fmlBld`：
  - 视频捐献：`dailyCount=1`，`shareId=14`，`ctb=20`、`wealth=20`、`rwds=[[1,10]]`、`score=20`。客户端建设页把 `ctb20` 显示为公会币、`wealth20` 显示为公会财富，并另给元宝10。**这就是已自动的 `claimGuildVideoReward` / `c_share#14`。**
  - 金币捐献：10,000金币/次；元宝捐献：10元宝/次；两者共享每日最多5次（`$dailyCountMap[2]=5`，客户端用 `5-(已用金币+已用元宝)`）；分别给公会币10/20、财富10/20、score10/20。当天总计满6次（视频1+付费5）再给1船只币。0点重置。
  - 视频线“绕过广告”的风险是现有实现自带的：`work/video-share-line.mjs:11-12` 明写违反平台规则/用户游戏协议、可能风控或封禁。本报告只读，不扩大这种自动化。
- 未覆盖：普通金币/元宝建设、公会竞赛视频刷新（`c_share#18`，`hasVideo:1, limit:8`；无直接 award 字段，是竞赛刷新入口）。是否值得取决于公会赛参与度。

### 4.2 公会种植/分享/竞赛/能量树/红包（按优先级）

- **公会土地**：`c_help.sys_fmlPlant` 写每朵花同时产2个对应鲜花精华；`c_fmlLandLvl` 0–10级，库存6–36朵，满仓时间900–600秒。已实现 `autoHarvestFmlLand` 调 `gs.fml.enter` 再按 `harvestableLandIds` 发 `gs.fmlLand.harvest {landIds}`；默认每15分钟扫描（`FML_LAND_SCAN_INTERVAL_MS=15*60*1000`，可环境变量覆盖且下限60秒），有缓存可收地时绕过间隔；单次 `harvest` 请求携带全部可收 `landIds`，不逐块发。状态满足才发；无地/无成熟返回 skip。`AUTO_HANDLE_FML_LAND=0` 才关。本次未实机，不保证账号已符合条件。
- **公会分享**：`c_help.sys_fmlShare`：每个格子每次分享1种花，每日0点刷次数；数量=花等级×12，封顶180朵；成员拿走时可获金币、经验和4个公会币；若全部拿完再加5公会币；无人拿会被周围居民收购。`c_fmlFlowerShare`：`$shareMax=4`、`$initTakeNum=1`、`$takeMax=4`、`$takeRwd=4`、`$takeAllRwd=5`；会长/副会长可用公会财富2000/6000/12000提升全体领取次数，最高4。需要同会真人来拿，且“每晚0点可领”具体按钮/自动发放未实机，不直接写成可自动取。work零命中 `fmlFlowerShare`。
- **公会竞赛**：`c_help.sys_fmlRace`：公会人数≥5才可参加；每10公会一组；公会积分每提升700，全体成员自动获得1个宝箱；竞赛币来自个人任务，可在奖励界面购买随机礼包（`sys_fmlRaceRwd`）；宝箱开启有随机道具（`sys_fmlRaceBox`），还可能需次数或手动开。客户端有 `gs.fml.openFmlRaceBox`、`recvBox`等接口；是否自动补发邮件（若进邮件则现邮件线已覆盖）未证。work零命中，先确认账号公会资格、竞赛在期、未开宝箱数再谈。
- **公会能量树**：开放（`sys_fmlForest`、条件同公会）。`c_help.sys_fmlForest_1`：队员耗水滴/公会建设/充值获能量；水滴+建设每日有上限，最多存7日；能量需手动领取；累计到额由会长申请种树。`c_fmlForest` 配置行示例：公会建设任务参数6→30能量，耗水滴200→40能量（具体任务映射未逐条证实）；没有看到能量兑换个人物品的直接字段，属于集体公益/证书，非个人可领奖励，暂不投入。
- **公会红包**：帮助 `sys_redpacketfml_help` 只在公会内发/领，来源是活动期间累计消费达档的红包（道具2001等内含88/188/388元宝）；是其他付费成员发放的互惠券，且过期清空，不作为本号自动化项目。当前 c_open 未见独立通用开关注册（只在 c_help 有说明），不列当前可领。
- **公会商店、花展、拍照、称号、装饰、船只**：商店/繁荣商店消耗公会币/财富/繁荣币；展厅只有展示（`sys_fmlFlowerShow`），未找到个人奖励；拍照在 c_open 是全局 `closed:1`（还耗元宝/公会财富）。均为消耗/展示，不是免费领取来源。

### 4.3 组团订单（已有，不要重做）

- `c_orderTeam` 全局行：`$orderNeed=[50,100]`、`$orderTeamBuyCost=[1,60]`、`$buyMax=1`、`$orderMax=160`、`$orderRwdBase=[[2,8000],[11,10000]]`（经验8000+金币10000）。`c_help.sys_orderTeam`：居民订单50/100次后触发；接单后不能退；每完成可花60元宝续1次；完成越多倍率越高。
- 这是**单人可完成的组团计价订单**，未发现“必须队友上线/协作”的门槛。工作区已有 `garden-team-order-runtime.mjs`、`team-order-runner*.mjs`、状态/结算/续次等完整实现，默认 `teamOrderPaidRenewProtectionEnabled:true`；遇到剩余次数时 `declinePaidRenew` 发 `{isAgree:false,isCost:true}` 拒绝，并记录；不会花60元宝。无须再列为社交缺口。

## 5. 邀请、召回、分享与当前节日社交

### 5.1 已关闭/不应当作遗漏

`c_open` 直接核验：`sys_callFriend=closed:1`（邀请壕礼，曾要求好友创角24小时内绑定）；`frdSharePrefix=closed:1`（好友分享/邀请）；`sys_wxGroupShare=closed:1`；`sys_playerBack=closed:1`（回归福利）；`act_wbFansReward=closed:1`（微博关注粉丝福利）；`sys_photo=closed:1`；`act_spokesGarden=closed:1`（星耀花园/代言人花园，客户端有 `gs.actStarryGarden.dianzan` 也不做）。c_help残留旧规则，不能反推在架。

### 5.2 仍开放但必然依赖他人（红色）

- **召回好礼** `act_callBack`（c_open lvl20 开放）：`c_help.sys_callBack` 要求被召回者40级及以上、离线超15天；回归24小时内绑定召回码；每名回归者只绑一个邀请人。需真实符合条件的人，不能自动。
- **邀请有礼** `sys_invite` c_open 写 lvl99；**微信好友快捷邀请** `sys_quickInviteFrd` 开放；**好友助力赢真花** `boost_1`、**拼花花微信版** `boost_2` 均开放但涉及微信好友/实物花；帮助 `sys_callFriend/sys_invite_wx/sys_frdAst` 均说明新创建角色、新用户或好友点击登录。即使有奖励，也要其他真人、外站/微信授权或收货信息，仅提醒，不自动。
- **微信/支付宝/抖音好友邀请帮助** `sys_frdAstWx/Zfb/Dy`：30%/80%/100%三档；老用户助力每轮最多30%，新用户最多100%；不能给自己助力；须游戏内手动领且禁止假号刷。帮助仍在但 c_open 当前未见开放行，渠道是否可用未证；即便可用也是请真人登录，不做。
- **赠送好友礼物** `act_sendGift` 开放 lvl25：向好友赠送时装礼包需为对方**额外购买**一份；赠礼人获元宝，收礼人邮件领。收礼端若真有人送，现有邮件自动领取已能覆盖免费附件；主动送是付费行为，排除。
- **好友分享活动** `c_frdSharePrefix` 残留的 `$shareMax=5`、进度奖励（2→水滴10、3→水滴20、4→培育卡1+水滴35）与 `$rwdNew`元宝50已被 closed 覆盖，不算当前可领；`c_share#38`好友召回也只分享，无直接奖励。

### 5.3 当前圣诞季圣诞树分享（配置明确、仅人工提醒）

- 入口：`c_open.act_christmas26`（“铃雪嘉年”，未标 closed，条件主任务680001）；客户端弹窗 `ActChristmasTree26Dlg`、分享弹窗 `PSharingChristmasTreeDlg`，资源 `ui_act_christmastree`；代码在好友分享链接进入时要求活动批次（tmpType 5321）`phase(0)` 为 2 或 3，否则不弹。**未验证普通用户能否免抽奖直接拥有/装扮树；未验证当前账号已解锁。**
- 配置 `c_actChristmasSled26[-1]`：`$shareRwd1=[[1002,30],[1001,30],[7,30],[1,20]]`，即被分享的树对应领奖槽为花坊币30、加速卡30、水滴30、元宝20；`$process=[[1,1002,50],[2,1001,50],[3,7,50],[4,1,50]]`，即进度门槛1/2/3/4对应花坊币50/加速卡50/水滴50/元宝50；`$rwdLimit=4`（每号最多4份他人分享奖励）、`$msgMaxNum=20`、`$textLimit=30`。客户端用 `gs.christmasSled.recvFrdRwd {dstUid,batchId,code}`、`gs.christmasSled.recvProcessRwd {batchId,cnt}`；`gs.christmasSled` 还见 `dress/getDst/setMsg`。
- 同表抽奖部分：`$drawCost=[1805,1]`（圣夜冰晶，用于星辉映礼抽奖）；`$draw1Max=120` 解锁高级奖池、`$luckyMax=230`保底；`c_help.actChristmasSled26` 明示抽奖产出并转化鹿币。不能把它归成纯免费；树分享又靠真人，按用户口径仅红标提醒。
- `work/**/*.mjs` 搜 `christmasSled|圣诞树|recvFrdRwd|recvProcessRwd` 0 命中；`c_share#101`“圣诞树奖励分享26”仅 `hasShare:1` 无直接 award。若最终官方通过 c_mail 的“圣诞树分享进度奖励”补发（c_mail 有该模板），现有 `claimMailRewards:true` 会自动领；是否自动补发未证。

## 6. 图片 / 资源线索与待确认项（只列候选，不当已证规则）

不是只按中文搜：还扫了 `resources-config-aabc9.json` 的 20,668 条路径；字典只有路径无纹理字节，故本人**没有看图片**，以下只供人工看图/游戏内核对，不能以其存在断言玩法开放或有奖励。

| 候选资源名（均在 `mo/zh/ui` 下，除非另注） | 引用/关联线索 | 状态 |
| --- | --- | --- |
| `ui_homeoperate`、`img_home_fgt` | `ui_home.sht` 是 `home/HomeUI` 的预载资源；`homeoperate` 在 game.js 无字面命中，可能是家园操作按钮图集，**纯图片命名线索** | 待人工看图；不要据此写“互助花园”新规则 |
| `ui_frdsteal`、`ui_home`、`s9g_friend_ltd/lbd` | 对应好友采摘/回访接口、`sys_frdStealRcd` | 功能文字已证；图像可补看按钮文案/次数提示 |
| `ui_bestie`、`bg_bestie_17400..17406`；`dy/bestie/17400..17406` | 与 `c_bestieBg`、`bestie_dress`、火花背景奖励一致 | 美术背景；没有发现额外道具 |
| `ui_friendshare`、`img_friendshare_1/2`、`ui_frdast`、`img_frdast_banner`、`ui_callfriend`、`img_callfriend_dk` | 旧好友分享/邀请入口；c_open `frdSharePrefix/sys_callFriend` closed=1 | **有图≠开放**，不建议查自动化 |
| `ui_orderteam`、`img_orderteam_dk/d`、`bg_orderteam_bj`、`dy/audio/orderteam_submit` | 组团订单；与已实现 runner 对应 | 已有自动化，不必按图重做 |
| `ui_fml`、`ui_fmlforest`、`ui_fmlexhibition`、`ui_fmlrace`；另有 `dy/fmlrace` 92条、`dy/fmlexhibition` 24条（含 fml 的路径合计355条）；`img_redpacket_fml_*` | 公会/森林/展厅/竞赛和公会红包图集；与 c_help 的开放公会子模块对应 | 可人工看图确认红包/竞赛箱按钮有无额外可领；本次无图故不写额外奖励 |
| `ui_home`、`ui_homeoperate`；含 decorate 字样路径907条（配置/表名 `c_decorate` 310行、`c_zooDecorate` 50行、`c_zooHome` 2行，非资源路径） | 家园装扮/猫庭院；`c_help.sys_decorate`只写建材制作装扮；`sys_zoo_yard`写喵币周上限，但静态未定位到上限数值 | 未见直接返利/可领奖励；需看图不等于有奖 |
| `ui_act_christmastree`、`img_act_christmastree_1_1`、`img_act_christmastree_syrfl`、`img_act_christmastree_lwh`；`ui_act_christmasbell26`、`img_act_christmasbell26_dz` | `ActChristmasTree26Dlg`、`PSharingChristmasTreeDlg` 预载；对应 5321 星辉映礼/圣诞树 | 规则与数字见 §5.3；图片未看 |
| `img_act_starrygarden_bg1..3`、`ui_act_starrygarden`、`sp/eff_starrygarden`、`dy/audio/starrygarden_btn` | c_mainIcon 仍有“星耀花园”图标；但 `c_open.act_spokesGarden.closed=1` | **假阳性示例：图在主界面配表里，功能仍关闭** |
| `ui_act_cjinvite`、`img_act_cjinvite_dk*`、`img_act_ldinvite_*`、`img_act_dinvite_dkzz` | c_act 9201/9203 邀请函、c_open `actInvitation`；像线下城市活动海报 | 未证与好友邀请奖励/当前开放相关，仅看图线索 |
| `ui_mail`、`img_guild_bj`、`txt_union_group_tt_ghqhl` | 邮件、公会相关；文字有对应表 | 不把拼写/图名当新功能证据 |

**看图最小验证**：只打开图集元数据或人工在游戏内看一次对应入口；记录是否有“可领/红点/未领取/次数”。如要逐图核对，优先 `ui_homeoperate`、`ui_fml`、`ui_act_christmastree`，不要把 `ui_friendshare`、`ui_act_starrygarden` 等当前关闭项排队做。

## 7. 下一步最小验证（不自动领取）

1. **先只读状态/人工看界面**：是否解锁好友（主任务290001）、是否有有花可摘的好友；不查看或输出好友识别信息，只看可用计数。
2. **公会**：确认本号是否在会、公会竞赛是否开启、是否有可取分享/宝箱/未领分享奖励、能量树是否已解锁。若不在会或无活跃成员，以上全部停在“条件型”，不发请求。
3. **圣诞树**：仅在用户手动查看当前入口时看是否见“铃雪嘉年/圣诞树”与可领进度；不要自动点分享/抽奖/领好友的树；需要真人好友配合。
4. **真正可行的小实验（另行授权再做）**：好友摘花最多做 1 次单好友验证，先约定请求预算、请求间隔≥3秒、核对收获与友情币、失败不重试；但这是人际互动动作，是否自动化由用户确认，调查阶段不做。
5. **不再投入**：关闭入口、无奖励点赞/聊天/装扮、以及已覆盖的公会土地、公会视频建设、组团订单、邮件附件。

## 8. 范围外溢出线索（交活动代理，未作结论）

最新配置有 7201“助力家业”开放主图标（`c_mainIcon` menuId `actJyCall`，`c_open` 未标关闭）；`c_actJyCall` 全局行：`$itemID=1041`（助力卡）、`$dailyGetItem=[1041,3]`、`$dailyMaxItem=20`、`$maxItemNum=400`、`$supportCost=[1041,1]`、`$change=180`。`game.js` 的 `ActJyCallCtrl.ctor_b` 使用 `_ifaceName="actJyCall"`，有 `dailyRecv(batchId)` 动态调用；`work/**/*.mjs` 搜 `actJyCall|助力家业|1041` 0 命中。它看起来是个人累计贡献/任务活动，不是好友/公会互助模块；**是否当前在期、每日免费3张是否需面板触发、是否有奖励倍率均未实机证实**，建议负责活动/资源代理只读核实。

## 9. 本次未做与诚实边界

- 未登录、未请求、未实际领取；所有“可领/在架/上限是否重置”只到静态规则层。
- 不把图片名/图标/未搜到中文当规则已证；第6节全部是待人工看图线索。
- 未运行测试、未改任何代码/默认/日志/设置；仅新增本报告。
