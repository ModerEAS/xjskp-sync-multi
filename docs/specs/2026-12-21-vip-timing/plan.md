# 一日 VIP 特权卡：来源、计时规则与全局最佳使用时机（只读研究）

- 日期：2026-12-21
- 执行：vip-research（task-122），只读；未登录、未发游戏请求、未调用控制台 POST、未 start/stop/once、未改代码/设置。
- 状态：Draft（只读结论与最小实现建议，尚未进实现流程）。
- 数据版本：g-data 970f2 / 客户端 540.0.6；实机状态取 2026-12-21 18:44–19:15 的 runtime/status/<测试号>/garden-status.json 与近期日志（只读）。
- 脱敏：本文不写完整账号编号、昵称、本机用户名、绝对路径；运行时文件用 runtime/status/<测试号>/… 占位。

## 0. 一页结论

| 问题 | 结论（证据等级） |
| --- | --- |
| 有没有“领取的一日 VIP 卡”？ | 有。`c_item 1008 = VIP特权卡(1天)`，`sTime=24`（小时），`sType=19`，描述“获得后增加1天VIP特权（若已拥有VIP特权，则持续时间增加1天）”。（配置确证） |
| 从哪来？ | 正常免费来源只有**成长之路（c_task_roadGrow）宝箱**：门槛 `$grade=[10,25,60,100]`，奖励 `$gradeReward=[[11,10000],[1008,1],[1008,1],[21282,1]]` → 25 分箱与 60 分箱各 1 张，每个号一次。其余命中（花之密令付费档 30 张、回归首签 3 天卡、VIP管家福利礼包、动物园合成活动等）都不是当前可走的免费常规路径。（配置确证；付费/活动未逐一实机） |
| 测试号现在有吗？ | 不能从状态快照确认（garden-status.json 不含 rchgTot.cardMap、背包 1008、roadGrow 字段）。能确认的间接证据：近期日志 `boxScore` 仅 0 或 8，远低于 25/60；`boxRecord` 为空；自动化从未发 `gs.bag.use`。**推断：尚未拿到这两张卡，也从未使用过**。（实测日志 + 状态字段缺失；待一次只读同步数据核对） |
| 拿到后自动生效吗？ | **不会**。它是背包道具（c_item type=2），客户端只在 ItemUseDlg 点“使用”时走 `gs.bag.use {iid:1008,num:1,useDstValue:0}`。没有找到收礼自动激活分支；c_itemTime 也没有 1008 的限时记录。（客户端确证；服务端是否另有自动处理未验证） |
| 时长怎么算？ | `isValid()` = `isMain || invalidTime > now`（`mo.DATE.isAfter` 是**精确时间戳**比较，不是自然日比较，见 game.js 中 DATE.isAfter = U(e)>U(r)）；`invalidTime` 由服务端在 `gs.bag.use` 后写入，客户端不计算。配置 `sTime=24` 小时，且描述说已拥有时“持续时间增加1天” ⇒ 推测是**使用时刻起 +24 小时、可叠加顺延**，不是“到当天 24:00 结束”。（客户端确证 + 配置推断；服务端计时未实测） |
| 每日奖励怎么算？ | `c_rchg 110` 的 `dailyItems=[[1,18],[7,10]]` ⇒ **每日 18 元宝 + 10 水滴**；`RchgCardCtrl.hasReceived()` 用 `equalsDay(receiveTime, now)` 判断 ⇒ **每个自然日一次**（本地时区，0 点重置）。领取接口 `gs.rchgCard.recv {type:1}`。官方客户端在 NobleRewardDlg 关闭时**自动调用 recv**（`getReward(): i && !i.hasReceived() && i.recv()`），自动化目前**没有**这个接口。（客户端+配置确证） |
| 能“卡着点”吗？ | **能，核心是让 24 小时跨过 0 点，覆盖两个自然日。** 推荐在**晚上 20:00–21:00 前后**（或至少 23:00 前，留出当天消费时间）使用，不要 0 点一过立刻用。这样一份 24 小时能领**两次每日 VIP 礼包**（18+10 → 36 元宝+20 水滴）、两天各多 1 次 NPC 贸易（5→6，跨两天共多 2 次）、两天各一轮 VIP 商店三折特惠（每日 1 次/款，0 点重置）、两天的 +25% 订单经验、第 4 个珍珠雇佣位两天可用。（配置/客户端确证 + 计时推断） |
| 现在要不要立刻做？ | 不建议现在自动用卡。第一，测试号还没拿到卡（积分 0–8）；第二，自动化目前**不会自动用卡**（这是好事，不用先改）；第三，等卡到账后再按窗口开启。当前最该做的是**保持“拿到不立即用”**并规划新增一个默认关闭的“按窗口用卡”开关。（方案，见 §8） |
| 会不会被自动“领掉”？ | 成长之路宝箱会被自动领（两账号 `claimRoadGrowBoxReward=true`，日志 `taskExtraPlan` 可见）。但**领箱只是把卡放进背包，不会开始计时**（未找到自动 use 分支；背包道具无到期记录）⇒ 宝箱**不需要延迟领**。真正要延迟的是**用卡**（`gs.bag.use`，目前未实现）和**每日 VIP 礼包**（`gs.rchgCard.recv`，目前未实现；若补自动化，应只在卡有效时、按日限一次，并优先在“用卡后的当天”和“次日 0 点后”各领一次）。 |

## 1. 两个“VIP”必须分开：VIP 等级 ≠ VIP 特权（月卡/贵族）

| 体系 | 是什么 | 关键配置/字段 | 1 日 VIP 卡能不能加？ |
| --- | --- | --- | --- |
| **VIP 等级** | 永久成长线 0–9 级 | `c_vip` 11 行：expRqd = 0/250/980/2880/5000/10000/20000/40000/60000/80000；经验来源 `c_rchg.vipExp`（充值）等；奖励接口 `gs.vip.recv {vip}`（RchgMgr.recvVipRwd）；红点 `vipRwds` | **不能**。`c_item 1008` 没有 vipExp 字段，特权卡只加“VIP特权”时间。 |
| **VIP 特权（限时，`isNoble()`）** | `rchgCard` 的 type=1（月卡/贵族）；`rchgCardMgr.isValid(1)`；c_open 条件 `$monthCard=1`；`c_monthCard` 是它的参数表 | `c_monthCard`：`$expAdd=2500`、`$waterMaxAdd=65`、`$pearlAdd=1`、`$nameColor=4701`、`$discount=5`（仅客户端用于免广告月卡首购展示，不是 VIP 商店折扣）、`$vipCost=150`/`$vipItem=1008`（客户端无消费点，含义未知）；`c_rchg` type=2/subType=1 的 110/121/151/153/155/157 = vip 特权月卡/季卡/年卡；110 行 `dailyItems=[[1,18],[7,10]]`、`days=30`、`cardDayMax=7` | **能**。1/3/7/30 天 VIP 特权卡（1008/1007/1021/1020）都加这个；充值月卡/季卡/年卡也是同一体系。 |
| **免广告特权（`isAdCard()`）** | `rchgCard` type=6（1042/1036/1037 免广告特权卡 1/3/30 天；月卡 111/112/122） | `isAdCard() = rchgCardMgr.isValid(6)`；`getGldAdd()` 的 `isAdCard()` 部分 | **不是 VIP**，别混。免广告卡另给“视频双倍金币同期限”与跳过广告。 |
| **双倍金币** | 视频双倍金币 buff（`videoDouble.eTime`） | `$videoGldAdd=10000`（金币 +100%）、`$videoDoubleTime=14400` 秒（4 小时）；`getGldAdd() = isAdCard() || videoDoubleCtrl.isExist()` | **不是 VIP**。测试号当前 active，`eTime=2026-12-21 21:04:52`（本次读取时约剩 1 小时 53 分）。VIP 的 +25% 是**经验**，与它不同项，可同时生效（不是同一乘数）。 |

补充：`c_open` 里 VIP 等级门槛（与限时 VIP 特权无关）：`usrFashion`/`usrBubble` 需 `$vip 5`（或等级条件）；`VipCustomerService` 需 `$vip 6`；`c_msgCode 391` “vip1及以上方可创建公会”；`c_sign.vipDouble` 签到双倍（按 VIP 等级）；`c_task_roadGrow` 有“VIP商店购买”节点。这些都是**等级线**，1 日特权卡碰不到。

## 2. 一日 VIP 卡（item 1008）的来源、获得、使用

### 2.1 所有 VIP 卡道具（c_item）

| id | 名称 | sTime(h) | sType | 说明 |
| --- | --- | --- | --- | --- |
| 1008 | VIP特权卡(1天) | 24 | 19 | “获得后增加1天VIP特权（若已拥有VIP特权，则持续时间增加1天）” |
| 1007 | VIP特权卡(3天) | 72 | 19 | 同上 |
| 1021 | VIP特权卡(7天) | 168 | 19 | 同上 |
| 1020 | VIP特权卡(30天) | 720 | 19 | 同上 |
| 1042/1036/1037 | 免广告特权卡(1/3/30天) | 24/72/720 | 30 | 免广告，不是 VIP |

### 2.2 1008 在全部配置中的奖励命中（扫 364 张表、按 [itemId, count] 递归）

- **免费常规路径：`c_task_roadGrow`（成长之路）**
  - 元数据：`$grade=[10,25,60,100]`；`$gradeReward=[[11,10000],[1008,1],[1008,1],[21282,1]]` ⇒ idx1(25 分) 和 idx2(60 分) 各给 1 张 1 天 VIP 特权卡；idx0(10 分) 是 1 万金币，idx3(100 分) 是粉红木槿花。
  - 领取接口 `gs.roadGrow.recvBox {idx}`；账本 `roadGrow.score` / `roadGrow.gradeRecord`。现有 `work/task-extra-state.mjs` 已实现自动领箱：`score >= threshold && idx 不在 gradeRecord` 就领；开关 `claimRoadGrowBoxReward`，两账号设置与日志都是 `true`。
  - 之前研究记录（runtime/tmp/h1b-reward-tables/report.md C21/C25）：`$refreshTime=[0]`，不刷新、免费、无过期 ⇒ 每个号就这一次，不会每周再给。
- 其余命中（均不是当前免费常规路径）：
  - `c_rwd 373/374/375` → `c_mail 917` “VIP管家福利礼包”（zfbCallbackRwd，支付/VIP管家渠道），每包 1 张 1008 + 1 张 1042；
  - `c_battlePassTerm.$pay1Reward[0] = [1008,30]`（付费档 30 张）；
  - `c_playerBackSign.$firstReward = [[1007,1],[1036,1]]`（回归活动首签，3 天卡+免广告卡）；
  - `c_zooMerge2Item 107` / `c_actMerge2Item`（动物园/合成活动，非当前常规）、`c_dunHuangDeer`/`c_flowerShow` 等坐标数组为误命中；
  - `c_fashionSuit`、`c_dialog` 等是数值/跳转巧合，不是奖励。
- 结论：**对当前两个号，能指望的 1 日 VIP 卡就是成长之路 25/60 分两个宝箱（各 1 张）**。

### 2.3 获得后是自动生效还是进背包手动用

- 客户端使用入口：`UT.useItem(iid, num)` → `ItemUseDlg` → `_tap_btn_use` → `usrCtrl.use(iid, num, 0, ...)` → `gs.bag.use {iid, num, useDstValue:0}`。
- 未找到“收到即自动调用 use”的分支（`isNoble`/`rchgCard` 相关上下文全部读过，见证据）。`c_itemTime` 38 行里没有 1008 ⇒ 背包里没有限时过期记录。
- 使用后由服务端更新 `rchgTot.cardMap["1"]`（`G.IRchgCard = {uid,type,isMain,receiveList,receiveTime,invalidTime,cTime,expire,refundDeductMs}`）。
- 结论：**领到 ≠ 生效**。卡在背包里可以无限期等；决定“什么时候用”才是真正的时机决策。

## 3. 计时、叠加与每日重置规则

| 规则 | 证据 | 置信度 |
| --- | --- | --- |
| 有效判定 `isValid()`：`!!isMain || (invalidTime && isAfter(date(invalidTime), date()))`；`mo.DATE.isAfter(a,b)` = `U(a)>U(b)`，**精确时间戳比较**（不是按自然日）。 | game.js RchgCardCtrl.isValid；DATE 工具函数 | 客户端确证 |
| 到期计时 `invalidTime` 由服务端写入；客户端只用 `usrTimerMgr.addTimer({triggerTick: min(invalidTime/expire)})` 做 UI 刷新 | RchgCardMgr._updateTimer | 客户端确证；**服务端加多少未验证** |
| 时长：`sTime=24` 小时；描述“增加1天/持续时间增加1天”；30 天卡 sTime=720、7 天=168、3 天=72 ⇒ 按小时线性。推测 **使用时刻起 +24h**，非自然日对齐。 | c_item 1007/1008/1021/1020 | 配置推断（未实机） |
| 叠加：描述明确“若已拥有VIP特权，则持续时间增加1天”（30 天卡同理）⇒ **可叠加顺延**；未找到上限字段。 | c_item.desc | 配置确证；服务端行为未实测 |
| 每日一次：`hasReceived()` = `receiveTime && equalsDay(receiveTime, now)`；`equalsDay` 按本地日 Y-M-D 比较 ⇒ **自然日 0 点重置**（本地时区，Asia/Shanghai）。 | RchgCardCtrl.hasReceived；DATE.equalsDay | 客户端确证 |
| 商店每日重置：`c_shop 5` 的 `resetTime:[0,0]`、`arTimes:[[0]]`、`frResults:[[1,44],[2,1]]`；`c_shop_item_5` 的 `bLimit` 如 `["1"]`（每日限 1） ⇒ 0 点刷新。 | c_shop / c_shop_item_5 | 配置确证 |
| 每日奖励可累计补领？`c_rchg 110` 有 `cardDayMax:7`，`IRchgCard.receiveList` 存在，但客户端两处都**没有读取**（grep 仅 schema 一处） ⇒ 疑似“未领每日奖励最多累计 7 天”，但**未验证**。 | c_rchg 110 / schema | 不确定，需实机或服务端证据 |
| `receiveList` 字段形状 `IRchgCardRecv = {t, c, n}`，仅 schema 出现，客户端未用。 | G.IRchgCard schema | 不确定 |
| 到期后当日/次日：`isValid` 用精确时间 ⇒ 到期那一刻（不是 0 点）失效；若 20:00 用，到次日 20:00 失效，跨了一个 0 点、覆盖两个自然日。 | isValid 实现 | 客户端确证（前提：服务端 +24h） |

## 4. VIP 特权（限时）权益清单

| # | 权益 | 配置/代码依据 | 频率/重置 | 与 1 日卡的关系 / 备注 |
| --- | --- | --- | --- | --- |
| 1 | **每日 VIP 礼包：18 元宝 + 10 水滴** | `c_rchg 110.dailyItems=[[1,18],[7,10]]`；NobleRewardDlg 从 `c_monthCard.$rchgId=110` 读 dailyItems；`gs.rchgCard.recv {type:1}` | 每自然日 1 次（`hasReceived`）；0 点重置 | **跨 0 点可领两次（36 元宝+20 水）**。需 VIP 有效；官方客户端登录弹窗关闭时自动领；自动化当前不领。累计上限 `cardDayMax=7` 未验证 |
| 2 | 一键浇水 / 一键加速 / 一键收获 / 一键铲除 | `c_open`：`vip_quickWater`、`vip_quickGrow`、`vip_quickHarvest`、`vip_quickDelete`，`cnd:[["$monthCard","1"]]` | 随 VIP 有效 | 协议自动化无收益，只省点击；不影响脚本 |
| 3 | 一键种植（plantOneKey 记住开关）、好友一键偷花 | game.js `plantOneKey` 需 `isNoble()`；好友 `_tap_btn_oneKey` 非贵族会弹 2072 | 随 VIP 有效 | 同上；偷花属好友互动，非本工程范围 |
| 4 | **VIP 商店（shopId 5）** | c_help sys_shop：“开通VIP特权后，可以在VIP商店中购买物品。每月上架一朵VIP专属新花，每日上架三折特惠礼包，且常驻折扣出售所有培育材料”；`c_shop_item_5` 73 行，含 `discount`/`priceMax`、`bLimit`；商店 5 `resetTime:[0,0]` | 每日 0 点刷新；每日三折款 `bLimit ["1"]` | 跨两天可各买一次三折款；但材料商店仿真结论是**不买材料**（测试号材料库存多），且 VIP 店多花元宝，不应因“有折扣”就买。月度 VIP 新花只在帮助文本看到，未在配置中定位到，**未验证** |
| 5 | **订单经验 +25%** | `c_monthCard.$expAdd=2500` → `expAddByNoble()=$expAdd/1e4=0.25`；`calOrderFlowerExp(..., r)`；c_help 鲜花进阶：“经验收益=订单经验×(进阶加成+VIP经验加成)”；适用：居民订单、顾客订单、花架售卖花艺、宫廷特供、组团订单 | 随 VIP 有效（每次订单结算时判定） | 与进阶加成**相加**（按帮助文本），与双倍金币（金币项，`getGldAdd`）不是同一项，可同时生效。跨日窗口里 24 小时的订单经验都吃 +25%。测试号 15 级 16118/36500，经验有用 |
| 6 | 水滴上限 +65 | `c_monthCard.$waterMaxAdd=65`；客户端只做展示 `$$waterMax=$waterMaxAdd+c_item7.reset[0][0]` | 随 VIP 有效（服务端） | 客户端无消费点 ⇒ 服务端生效，**未实测**。只在接近水上限/领大量水时有价值 |
| 7 | 珍珠 +1（`$pearlAdd=1`） | `c_monthCard.$pearlAdd=1`；客户端仅展示 | 随 VIP 有效 | 具体是上限还是产量**未验证**；客户端无计算点 |
| 8 | **第 4 个珍珠雇佣栏位** | `c_pearl` 4 行：id4 `{mCardUnlock:1}`；`_getCellType` 里 `!isNoble()` 的未解锁栏位类型 3；`$initPlace:[1,4]`、`$placeMax:4`；`$hireTime:7200`、`$restTime:3600` | 随 VIP 有效解锁；0 点无关 | 测试号自动化有珍珠雇佣（`pearlHireItemReserveCount=100`），跨日两天可多一个栏位产出；VIP 过期后栏位是否保留**未验证** |
| 9 | **NPC 贸易每日次数 5 → 6** | `c_npcTrade` meta `$tradeNum=5`、`$tradeNumVip=1`；客户端 `_tradeMax = $tradeNum + (isValid(1) ? $tradeNumVip : 0)`；`tdyCnt` 每日 | 每日 0 点重置（tdyCnt） | 跨两天：5+5 → 6+6，多 2 次贸易；**自动化目前不跑 NPC 贸易**（work 下 grep 0 处），收益目前拿不到 |
| 10 | **管家** | c_help act_butler：“达到要求等级并且拥有VIP特权，可雇佣管家…购买后VIP特权过期，不影响管家功能的使用”；`c_butler` meta `$hireCost:[1,10]`（10 元宝）、`$maxOffline:28800`（8h）、`$onlineInterval:30`、`$firstHarvest:30`、`$harvestTime:599`、`$plantNum:[1,2,4,8,16,32,64]`、`$plantLimit:[0,200,600,1000,5000]`、`$maxFlowerOrder:[70,40,40]`；行 3/4 `limitNum:20/70`（疑似等级门槛） | 一次雇佣；过期后仍可用（帮助文本） | **真正的“用一次解锁”机会**：VIP 有效时雇管家，到期后管家继续工作。测试号 15 级，疑似未到 20 级门槛（`limitNum` 含义未验证）；自动化无管家逻辑 |
| 11 | 世界聊天费用 10 → 2 元宝 | `c_usr.$chatItemDmd=10`、`$chatItemVip=2` | 每次 | 自动化不聊天，无实际收益 |
| 12 | VIP 商店消费计入成长之路 / 公会竞赛任务 | `c_task_roadGrow 20040001` “VIP商店购买1次”；`c_fmlRaceTask 1021/2021/3021/4021` “VIP商店购买 N 次” | 任务制 | 买 VIP 店东西可顺带推进；量很小，别为此而买 |

**VIP 等级线的权益（与 1 日卡无关，别混）**：VIP5 时装/气泡、VIP6 专属客服、VIP1 可创建公会、签到 VIP 双倍（`c_sign.vipDouble`）、`gs.vip.recv {vip}` 等级奖励等。

## 5. “卡着点”推演：三种策略对比

统一假设：
- 服务端按使用时刻 +24h 写 `invalidTime`（配置 sTime=24 与描述支持；**待实机确认**）；
- 自然日重置在本地 0 点；测试号自动化基本 24 小时在跑（17:04–17:40 loop、18:01–18:07 三轮 once、18:50 起又有 loop）；
- 测试号当前无 1 日卡（推断）；双倍金币当前到 2026-12-21 21:04:52（本次读状态）；
- 不计 VIP 店/贸易/管家的收益为“已拿到”——自动化没有这些模块。

| 策略 | 怎么做 | 能吃到什么 | 机会成本/损失 |
| --- | --- | --- | --- |
| **A：拿到就立刻用（现状若加自动用卡的最坏做法）** | 例如 12:00 用 | 1 次每日礼包 18 元宝+10 水；1 天 +25% 订单经验；1 轮 VIP 店每日特惠；1 天 6 次 NPC 贸易；1 天第 4 珍珠位 | 只用到一个自然日的日限；跨 0 点前就过期 ⇒ 白白少 1 天每日礼包 + 次日配额；若在 0 点前 1 小时才用，还会在次日 0 点后 1 小时就过期 |
| **B：晚间用卡，跨 0 点（推荐）** | 晚上 **20:00–21:00 左右**用（最晚 23:00 前留出当天消费时间）。若当天 21:04 双倍金币还在，尽量在 21:04 前用 | **2 次每日 VIP 礼包 = 36 元宝 + 20 水**（比 A 多 18 元宝+10 水）；**2 天 NPC 贸易 6+6（比 A 多 1 次、比无卡多 2 次）**；2 天各 1 次 VIP 店每日三折；2 天第 4 珍珠位；24 小时 +25% 订单经验（含当晚双倍金币期的订单、次日上午的订单） | 需要用卡当天晚上有一段时间能跑订单/领奖；如果当晚没动作，当天那份日限可能来不及用 |
| **C：只卡 21:04 双倍金币窗口 / 或只卡“大额订单结算前”** | 20:30–21:04 之间用（与 B 有重合）；或刻意等到某批大额订单/花架上架/宫廷单前 | 与 B 相同的 24h 覆盖；额外把 VIP +25% 经验叠在双倍金币期间的订单上（但双倍金币是**金币 +100%**，VIP 是**经验 +25%**，不是同一乘数，不会让金币再翻倍）；花架/宫廷/组团订单经验 +25% | 为了“只卡大额”而把用卡拖到很晚，可能错过当晚每日礼包/日限，反而亏一天；如果当天无大额订单，纯粹等待没有额外收益 |
| **D：不合适就继续等（用户补充要求）** | 卡在背包无到期（无 c_itemTime）⇒ 不急着用。只有当“未来 24h 内自动化会持续跑订单/能领到每日礼包且当天还有时间花掉日限”时才用 | 避免在停机、无订单、当天已过 23:30 或已领过当天每日礼包却还没到次日时白开 | 卡一直在背包不会丢；不要“到期/可领就立刻领掉/用掉” |

**收益差（测试号口径，可复核的数字）**：
- 每日 VIP 礼包：1 天 18 元宝 + 10 水滴；跨 0 点两天 = **36 元宝 + 20 水滴**（差 18 元宝 + 10 水滴 = 100%）。
- NPC 贸易：无卡 5 次/日；VIP 6 次/日；跨两天 = 12 vs 10，多 **2 次**（如果将来自动化做 NPC 贸易；当前 0）。
- 经验：窗口内每笔订单/花架/宫廷/组团经验 ×1.25（帮助文本口径：订单经验×(进阶加成+VIP经验加成)）。测试号 15 级 16118/36500，按当前订单经验量线性放大 25%。
- 第 4 珍珠位：`$hireTime=7200s`、`$restTime=3600s`；多一个栏位的产量约等于 1/3 时间在产出（具体看雇佣卡和空闲）；当前自动化有珍珠雇佣、储备 100 张雇佣卡 ⇒ 可能可用上。
- VIP 店每日三折：`c_shop_item_5` type=5 rType=2 共 31 款，`bLimit:["1"]`（每日每款 1 次），价格 `costs` 元宝 30/36/60/150 等；**但按 benefit-simulation B 结论材料不要买**，除非是确实缺的特定材料或月度 VIP 花（未定位配置）。不要为了“有折扣”花元宝。
- 双倍金币与 VIP 不是同一加成：`getGldAdd()` 只看 `isAdCard()`/视频双倍（+100% 金币），VIP 是 `expAddByNoble()`（+25% 经验）。**“VIP 卡双倍金币”是误读**——没有这种叠加。两者同时有效只是各算各的。

## 6. 现在自动化会“立刻领/用”的 VIP 相关项，以及应延迟什么

### 6.1 现状（代码+设置+日志）

| 入口 | 自动化现状 | 对 1 日 VIP 卡的影响 |
| --- | --- | --- |
| `gs.roadGrow.recvBox {idx}`（成长之路宝箱） | **会自动领**：`claimRoadGrowBoxReward=true`（两账号设置 true；日志 taskExtraPlan 里 `claimRoadGrowBoxReward:true`、`candidateCount:0` 因为 score 未到）；默认值 `automation-settings-defaults.mjs` / `normalize` 为 `!== false`，但 `task-extra-state.mjs` 的 `resolveTaskExtraSettings` 只有 `=== true` 才开（两处口径不同，是既有坑） | 到 25/60 分会**立刻把 1008 领进背包**，但**不开始计时**（未找到自动 use；卡无到期）⇒ **不必延迟领箱**；不要因为怕“领了就开始算”而关掉它（那会少拿奖励） |
| `gs.bag.use`（用 1 日卡） | **完全没有**（work 下 grep `bag.use`/`useItem` 0 处）；自动化只做协议请求，不点 ItemUseDlg | 卡不会自动生效；需要新增受控的用卡入口 |
| `gs.rchgCard.recv {type:1}`（每日 VIP 礼包） | **完全没有**（contract 里无 `rchgCard`） | 自动化不会领；官方客户端登录弹窗会自动领（`_checkShowNobleReward`：valid && !hasReceived → 弹 NobleRewardDlg，关闭时 recv）——如果用户用手机打开过，可能已被客户端领掉 |
| `gs.vip.recv`（VIP 等级奖励） | 无 | 与 1 日卡无关 |
| `claimMailRewards`（邮件自动领） | 自动领（两账号 true） | 若某封邮件带 VIP 卡，会进背包（仍不会自动用）。当前测试号无此类邮件证据 |
| 其他自动领（签到、花艺三线、藏品、周活跃、成长之路节点等） | 自动领 | 扫描配置后这些奖励都不含 1008 ⇒ 与 VIP 卡无关 |

### 6.2 用户补充要求：“不合适就推迟”——具体规则

**不该延迟的**：成长之路宝箱领取（卡进背包不计时，早领早安心，晚领反而可能漏）。

**该延迟/受控的**：
1. **用卡（`gs.bag.use`）——最重要的延迟**：绝不在“领到卡/可领奖励”那一刻自动用。新增开关（默认关）`useVipDailyCard`，条件全部满足才用：
   - 背包里 1008 数量 > 0（以服务端背包账本为准，不用本地猜测）；
   - 当前没有生效的 VIP 特权（`invalidTime <= now` 或 cardMap 无 type 1），否则先把卡留着/按计划叠加；
   - 当前时间落在配置的用卡窗口内，例如本地时间 20:00–23:00（可调 `vipCardUseWindowStartMinute=1200`、`vipCardUseWindowEndMinute=1380`；必须在 0 点前留出 ≥30 分钟把当天每日礼包/日限用掉）；
   - 自动化未来一段时间会运行（不是即将停机/无订单可做）；可选：双倍金币 active 或距 0 点还有足够时间；
   - 卡没有到期日（背包无 c_itemTime）⇒ 不满足就等，不设“到期焦虑”。
   - 同一时刻只发 1 次，发前落 pending，失败冷却，成功后把 `invalidTime` 写状态/重新读同步；不遍历、不重复。
2. **每日 VIP 礼包（`gs.rchgCard.recv`，若补自动化）**：只允许 `isValid && !hasReceived` 时发，每自然日最多 1 次（`receiveTime` 同日即停）；**用卡当天立刻领一次（在 0 点前）**，**次日 0 点后再领一次**（如果卡仍有效）——把跨 0 点的两天都吃到。不要 0 点刚过就领（会浪费当日）。若官方客户端已领（`hasReceived` 为 true）⇒ 不发。开关默认关，fail-closed（cardMap 未知不发）。
3. **VIP 商店购买 / NPC 贸易 / 管家 / 珍珠第 4 位**：当前自动化没有这些模块；**先不做**。将来做也要按“先读账本→有需求才买/才跑→每日限次→不在非 VIP 时发”的规则，不要因为折扣而买材料。
4. **其他“可领但时机不合适”的奖励**：本次扫描里成长之路 25/60 分箱是唯一给 VIP 卡的自动领取；没有其它自动领取会消耗 VIP 状态。

### 6.3 会不会过期/错过

- 卡在背包：无 c_itemTime 记录 ⇒ 推测不过期；不急于用。
- 每日 VIP 礼包：`hasReceived` 只判今天是否领过；**不领当天就少一次**（除非 `cardDayMax=7` 真能补领，未验证）⇒ 用卡后当天一定要在 0 点前领一次。
- 官方客户端登录会自动领（NobleRewardDlg）⇒ 与自动化抢领的可能性存在；领之前先读 `receiveTime`，已领不发。
- 若卡 +24h 到期在次日 20:00，次日 0 点后的每日礼包/日限有近 20 小时可用；若拖到 23:50 才用，次日只剩 10 分钟窗口，风险大。**所以推荐 20:00–21:00 用，不建议卡 23:59。**

## 7. 与 benefit-simulation（A–F）及主号/测试号的差异

- **A 升级**：若卡在窗口内，订单经验 +25% 会让升级更快；仿真模型里的经验项 `nobleExpAdd` 已在 `work/analyze-customer-order-profit.mjs` 注释提到（取 `c_monthCard.$expAdd/10000`），但 benefit-sim 的最优策略没有把“一日 VIP 卡”当作变量。**建议**：把 VIP 当外生事件，在仿真里加“卡窗口 24h 内订单/花架经验 ×1.25、每日礼包 2 次”的情景重算；预计 A 的“23003–23006 升 11 级”方向不变（经验更值钱只会更支持升级），但具体分值需重算，本次未重算。
- **B 材料商店**：VIP 商店三折是**额外渠道**，但结论仍是“不买材料、不刷新”（测试号库存多）；不要因为 VIP 折扣破例买全篮。
- **C 水滴/种地**：VIP 的 `$waterMaxAdd=65` 只在接近上限时有意义；测试号 851 库存水，影响小；本次未量化。
- **D 花架**：花架卖花艺经验 +25% 属 VIP 经验项；金币仍只看双倍金币（与 VIP 无关）。花架“等双倍金币”的原结论不变；VIP 不能替代双倍金币。
- **E 培育**：VIP 权益清单里没有直接加速培育/减时/加概率的项（`$pearlAdd` 未证实与培育有关）⇒ 不应计入 E 的培育速度。`$waterMaxAdd` 可能间接让多种几块地，量级很小。
- **F 公会**：测试号还远未到公会（主线 42/115）；VIP 1 日卡不影响公会创建门槛（那是 VIP **等级** ≥1，不是特权）；VIP 店消费计入公会竞赛任务（量小）。主号已在公会，不代填测试号数字。
- **主号 vs 测试号**：两号 `claimRoadGrowBoxReward`、`claimTaskWeekReward` 都为 true；主号 `claimRoadGrowReward=false`（成长之路节点奖励不自动领），测试号为 true。主号状态里能看到 VIP 商店来源的花（说明用过 VIP 体系），但当前是否还有有效 VIP 特权/卡，状态快照不含 ⇒ 无法确认。主号是生产号，**不碰**；测试号 15 级、成长积分 0–8、无 NPC 贸易自动化、有珍珠雇佣自动化（储备 100 张）。

## 8. 后续最小实现方案（仅方案，未改代码）

1. **先只读核对一次**（不产生游戏请求）：从一次同步数据读 `rchgTot.cardMap["1"]`（type/isMain/invalidTime/receiveTime）、背包 `1008` 数量、`roadGrow.score/gradeRecord`。确认测试号当前无卡、无有效 VIP、积分未到 25。同步数据目前不在 garden-status.json 里，需要给状态文档补字段或单独只读落盘（runtime/，脱敏后只引用占位）。
2. **新增纯函数决策模块**（例如 `work/vip-card-timing.mjs`）：`decideVipCardUse({nowMs, card, bagCount, settings, automationActive})` → `skip(reason)` / `use`。规则 = §6.2 的用卡窗口 + 无生效 VIP + 有卡 + 自动化在跑；默认 `useVipDailyCard:false`，参数 `vipCardUseWindowStartMinute:1200`、`vipCardUseWindowEndMinute:1380`。必须 fail-closed：任何账本未知 → skip。
3. **新增受控请求入口**（只此一个）：`gs.bag.use {iid:1008, num:1, useDstValue:0}`。按 §18.6 五件事补齐：`automation-game-contract.mjs` 登记、`experience-settlement` 归类（建议 `none`：不产经验；消耗道具）、`package-green.mjs` WORK_FILES、语法门禁、`npm run typecheck`。两阶段 pending 落盘 + 单轮 1 次 + 失败冷却 + 成功后重读 cardMap/invalidTime。
4. **每日 VIP 礼包（可选，第二阶段）**：新增 `claimVipDailyReward`（默认关）。读 `cardMap["1"]` 的 `invalidTime`/`receiveTime`；`isValid && !hasReceived` 才发 `gs.rchgCard.recv {type:1}`；每自然日最多 1 次；用卡后（0 点前）领一次，次日 0 点后再领一次；同 `experience-settlement` 归类 `none`、契约/打包/门禁同 §18.6。
5. **状态与开关**：settings 加 `useVipDailyCard`、`vipCardUseWindowStartMinute`、`vipCardUseWindowEndMinute`、`claimVipDailyReward`，默认都关；状态加 `vipCardPlan`/`lastVipCardUseAtMs`/`lastVipDailyClaimDay`/pending。UI 显示默认关 + 是否已实机验证。
6. **实机验证预算（用户批准后，只测试号）**：约 3 个请求：`gs.bag.use`×1（消耗 1 张 1008，须先有卡）+ `gs.rchgCard.recv`×2（跨 0 点各一次），间隔 ≥3 秒，只 once 不 loop；前后逐字段比对 `invalidTime/receiveTime/bag[1008]`。**本次未做任何实机请求。**
7. **不做**：VIP 店购买、NPC 贸易、管家、珍珠第 4 位的自动化（收益小、缺自动化前置；等卡真的到账并确认有用再做）。

## 9. 风险与未验证点

- 服务端 `invalidTime` 的算法（+24h 还是按自然日到 24:00）**未实测**；本方案的“跨 0 点两天”以 +24h 为前提（配置 sTime=24 支持）。若服务端按自然日对齐，跨 0 点收益要重算。
- `cardDayMax=7`、`receiveList` 语义未验证（疑似未领每日奖励可累计 7 天补领）；若可补领，“每天必须领”的紧迫性下降。
- `$waterMaxAdd=65`、`$pearlAdd=1`、`$vipCost=150`、`$vipItem=1008` 客户端没有消费点（服务端生效或废弃）；含义与效果未实测。
- VIP 商店月度专属新花只在 c_help 文本出现，未在配置里定位到；VIP 商店实际服务端门槛未实测。
- 测试号当前背包 1008 数量、`cardMap` 均不在 garden-status.json；只能从日志推断尚未获得。**不要**把“未获得”当已确认。
- 官方客户端登录弹窗会自动领 VIP 每日礼包；如果用户手机登录过测试号，自动化读到 `receiveTime` 今日已设就不要发（防重）。
- 自动化在 18:50 之后仍在跑 loop（状态 18:54:56 仍在更新）；本次只读没有干扰，但状态是活的，数字以读取时刻为准。
- `task-extra-state.mjs` 的 `resolveTaskExtraSettings` 要求 `=== true`，而 defaults/normalize 默认 `!== false`——两处口径不一致（既有问题，两账号当前都是 true 所以未暴露）；实现新开关时不要照抄这个不一致。

## 10. 证据索引（可复核）

- 配置：`runtime/game-data/versions/970f2/g-data.970f2.text`（540.0.6 / 970f2）；解出的临时表在 `runtime/tmp/vip-timing/`（`table-c_vip.json`、`table-c_monthCard.json`、`vip-value-hits.json`、`card-item-reward-hits.json` 等）。
- 客户端：`work/game-pkg-latest/tar/game.js` 关键偏移：`isNoble` @8560186、`RchgCardCtrl.isValid/hasReceived/recv` @8509500–8510100、`RchgCardMgr` @8510300、`RchgCardMgr.updateTot` @8514900、`NobleRewardDlg.getReward` @2345400、`checkShowNobleReward` @1716058、`gs.bag.use` @8442260、`ItemUseDlg._tap_btn_use` @877266、`isAdCard` @8560186、`expAddByNoble` @8560482、`getGldAdd` @8560186、`c_shop_item_5`/VIP 店选择 @2587835、`DATE.isAfter` @7511888。
- 客户端上下文抽取：`runtime/tmp/vip-timing/privilege-contexts.txt`、`cardmgr-region.txt`。
- 自动化：`work/task-extra-config.mjs`（roadGrow 接口/账本/奖励）、`work/task-extra-state.mjs`、`work/task-extra-progress.mjs`、`work/automation-settings-defaults.mjs`、`work/automation-settings-normalize.mjs`、`work/experience-settlement-iface.mjs:110`、`work/analyze-customer-order-profit.mjs:241`。
- 状态/日志：`runtime/status/<测试号>/garden-status.json`（18:44–19:15 读取；无 vip/rchgCard/cardMap/invalidTime 字段；`resources.doubleGold.eTime=2026-12-21 21:04:52`；accountLevel 15；yuanbao 1364、gold 93768）；`runtime/logs/<测试号>/auto-plant-20261221-*.log`（taskExtraPlan：`claimRoadGrowBoxReward:true`、boxScore 0/8、candidateCount 0）；`runtime/settings/<测试号>.json` 与 `<主号>.json`（只读相关开关，均为 true）。
- 既有结论：`docs/specs/2026-12-21-benefit-simulation/plan.md`、`result.md`（A–F）；`runtime/tmp/h1b-reward-tables/report.md` C21/C25（成长之路奖励/不刷新）。

## 11. 本次未做 / 仍缺

- 未登录、未发任何游戏请求、未调用控制台 POST、未 start/stop/once；未改生产代码/设置/状态/日志；未 git commit/push；未建分支/worktree。
- 未实测 `gs.bag.use` 1008 后的 `invalidTime` 数值（这是最关键未知）；未实机验证每日 VIP 礼包跨日两次；未验证 `cardDayMax`；未定位 VIP 月度专属新花配置。
- 未重算 benefit-sim A–F 的数值（只给出 VIP 应计入哪些项的建议）。
