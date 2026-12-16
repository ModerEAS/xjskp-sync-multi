# 新功能默认开 + 9905 实机验证报告（2026-12-16）

- 用户 2026-12-16 指令：「**默认开**，然后记得用 9905 测试一遍所有功能是否正常」。
- 9905（`2088000000000001`）实机；**主号文件全程未改**（settings 逐字段一致，revision 9→9）。
- 控制台：起于 07:45 前（`node work/system/server.mjs --port=43722`）→ 验完已关、lock 已删、无 node 残留、desired-runs 无。

## 1. 改了什么（默认关 → 默认开）

7 个键，**两处默认值 + 两处 normalize** 一起改（避免「控制台显示关、dryrun 实际在发请求」）：

| 功能 | 设置键 | 之前 | 现在 |
| --- | --- | --- | --- |
| 为紫打call 每日免费道具 | `claimYzCallDailyRewards` | false | **true** |
| 邮件附件自动领取 | `claimMailRewards` | false | **true** |
| 每日签到 | `claimDailySignReward` | false | **true** |
| 累计签到 7/14/21/28 天档 | `claimSignGradeReward` | false | **true**（仍跟随主开关） |
| 花艺三线达档 | `claimCollectionTierReward` | false | **true** |
| 周活跃任务档位 | `claimTaskWeekReward` | false | **true** |
| 成长之路宝箱 | `claimRoadGrowBoxReward` | false | **true** |

- 语义从「只有显式 `true` 才开（fail-closed）」改为「**显式 `false` 才关**（`!== false`）」，与 9 个看视频/分享开关同口径。
- **老账号一次性迁移**：新增 `settingsMigrations.newRewardsDefaultOn`（独立于 `videoRewardsDefaultOn`）——
  老账号文件里显式存的 `false` 会被纠正为 `true`（纯读投影，不写文件；下次真实写入时落盘）。
- **仍保持默认关**（用户没点名）：`claimLevelSysReward` / `claimRoadGrowReward`（等级奖励补领 2 项）、`flowerRackAutoSelectTargetArt`。
- 界面同步：`buildLevelRewardQueueView` / `buildMailClaimQueueView` / `buildYzCallQueueView` 的 checked 判定改 `!== false`；
  卡片标题/描述/状态/规则文案改成「默认开启」；`claimLevelSysReward`/`claimRoadGrowReward` 两项仍标「默认关闭（待实机验证）」。

## 2. 9905 实机（两次 once，07:45 / 07:48）

日志：`runtime/logs/2088000000000001/auto-plant-20261216-074546.log`（第一次）、`auto-plant-20261216-074836.log`（第二次）。

| 功能 | 第一次 once | 第二次 once | 判定 |
| --- | --- | --- | --- |
| 每日签到 | `signClaimPlan ready 可领 1 项` → `gs.sign.sign {patchDay:null}` → `signClaimLazySyncAfterClaim err:null` | `signClaimPlan done「今日已签到」`（**不再发请求**） | ✅ 领到 + 幂等 |
| 花艺三线 | `collectionPlan ready 本轮计划领取 2 档` → `gs.collectRwd.recv {type:12}`（tier 120001/120002）→ `items:元宝×10+金币×500 err:null` | `collectionPlan idle「暂无可领档位」` | ✅ 领到（一次请求领完该 type 可领档）+ 幂等 |
| 为紫打call | `yzCallSkip already-claimed-today`（12-16 00:00 那次 once 已领） | `yzCallSkip` 同 | ✅ 已领 + 跳过零请求 |
| 邮件 | `mailPlan ok:false mail-list-unavailable`（同步包无 `mailTot`） | 同 | ⚠️ 无邮件可领，未验到实际领取 |
| 周活跃 | `taskExtraPlan idle`（`weekActivity:20`，5 档需 100 起） | 同 | ⚠️ 数据不足，未验到实际领取 |
| 成长之路宝箱 | `boxScoreKnown:false` → 无候选 | 同 | ⚠️ 数据不足，未验到实际领取 |
| 等级奖励补领 | `levelRewardPlan disabled`（仍默认关） | 同 | ✅ 符合预期 |

**其它**：`cycleErrorCount:1` 仍是既有的 `fmlLandScanError`（gs.fml.enter code 109「未加入公会」）；
videoShare 的 `shareId=9/14` 拒绝与冷却（已领取/未加入公会）与之前一致；无新增异常。

**结论**：能领的都领到了（签到、花艺三线、为紫打call 此前已领），已领的都不重发（签到/花艺/为紫打call 第二次零请求），
无可领的明确跳过（周活跃 20/100、成长之路无积分）；邮件因同步包无 `mailTot`（该号当前无邮件）未触发。

## 3. 测试与门禁

- 相关 16 个测试文件 196/196 绿；改动后又跑 2 个被改的测试 12/12 绿。
- 全量：**2311 用例 / 29 红 = 既有基线，零新增**。
- 类型门禁：致命 0（基线 0）。
- 提交：`9ca459d feat(settings): 新功能默认开（为紫打call/邮件/签到/花艺三线/周活跃）+ 老账号一次性迁移`（已 push）。

## 4. 待补（数据到了才能验）

- 邮件：等 9905 有邮件（或某次同步带 `mailTot`）时再跑一次 once，看 `mailPlan` → `gs.mail.pick`。
- 周活跃 / 成长之路宝箱：等 9905 本周活跃度 ≥100 或成长之路有积分后，再跑一次 once。
- 为紫打call：次日 00:00 后可再验一次真实领取（今日已领）。
## 5. 等级奖励补领 2 项实机验证（20:41~20:48，9905）

用户 20:27 已在 9905 设置里打开 `claimLevelSysReward` / `claimRoadGrowReward`；循环日志 `levelRewardPlan` 一直显示「进度未知，保守不领」。20:40 停循环，做了 3 次 once（其中 2 次带临时诊断/试探，跑完已 `git checkout` 还原源码，未提交临时改动）。

| 项 | 实机结果 |
| --- | --- |
| 登录同步包 `taskTot` | keys 只有 `main/dly/ach/inv/week`，**没有 `sysMap`** → 任务系统等级进度永远 unknown |
| `gs.taskSys.recvLvlRwd({classify:1,lvl:1})` | **失败**：`{"code":"$act_unOpen","msg":"活动未开启"}` → 当前服务端活动未开启，本期不可用 |
| 登录同步包 `roadGrow` | keys 只有 `progress/recordMap/uTime`，**没有 `recvMap`**；`recordMap` 是 `{id:{ms}}` 时间戳，不是已领记录 |
| `gs.roadGrow.recv({id:20001})`（6 级，元宝×10） | **成功**：响应带 `roadGrow.recvMap:{"20001":1}`、`$usrTot.oi.bi:{"1":10}` |
| `gs.roadGrow.recv({id:20003})`（12 级，元宝×10） | **成功**：`recvMap:{"20001":1,"20003":1}` |
| 正式代码路径（还原后 once） | `levelRewardPlan ready 可补领 1 项` → 自动领 `20002`（9 级，随机土壤×2）→ `levelRewardClaim err:null` |

**结论**：
1. `gs.roadGrow.recv` 接口实机可用、会发奖；但**登录包不带 `recvMap`**，代码「未知不领」⇒ `claimRoadGrowReward` 开着也永远不会发请求（首次必须外部触发一次，之后 `recvMap` 才进 sync）。**已知缺陷**，修法需决策：unknown 时单次乐观试领最小节点（失败冷却）或接受人工触发。
2. `gs.taskSys.recvLvlRwd` 当前 `$act_unOpen`（活动未开启）→ 本期不可用，`claimLevelSysReward` 保持默认关合理。
3. 9905 本次实领：元宝 +20（20001/20003）+ 随机土壤×2（20002）；请求：3 个试探 + 3 次 once 常规轮。
4. 现场：20:40 停循环 → 20:48 恢复启动（loop 继续运行）；调试改动已还原，未提交。

**另（同轮发现）**：
- 双倍金币：第 1 轮日志有 `videoShareClaim shareId:11 ok:true`（`responseKeys: taskTot/shareTot/videoDouble`）→ **实际已领**（buff 剩余 4 小时）；动作日志规则没有映射 `videoShareClaim`，所以操作日志面板不显示，看着像没领。
- 顾客订单拒单：20:21 第 1 轮 npcId 1「收益 2 不在放行列表」→ 拒；npcId 6「花艺未激活且制作所需花朵库存不足」→ 拒；npcId 4（300107，已激活+材料够）→ 先 `gs.flowerArt.makeFlowerArt` 再提交成功（经验 +339）。缺花朵/未激活时当前代码不先去种花/合成材料，而是直接按官方按钮拒单。
- 顾客订单「未激活」= 该花艺品不在 `flowerArtTot.flowerArt.makeList`（从未制作过）；`canMakeArt` 要求已激活，且 `gs.flowerArt.makeFlowerArt` 只在订单线调用 → 未激活的花艺品当前没有首次制作路径（死锁）。

## 6. 2026-12-16 晚间补测（WebUI 去「未验证」标记）

用户 22:49 指令：「能正常用才对，你拿着把没测过的功能都测试完成它，然后把 WebUI 上那一堆 notrun 去掉」。
只碰 9905；控制台 43722 由用户保持运行；主号未动。共 3 次 once（22:57 / 23:01 / 23:03，各一条完整周期）。

| 功能 | 本次实机结果 | 处理 |
| --- | --- | --- |
| 福利宝箱 | 22:57 once 连领 2 个（`benefitBoxReceived` ×2，逐箱 lazySync） | ✅ 已验证，无改动 |
| 邮件 | 登录包无 `mailTot` → 会话准备阶段补发 `gs.mail.getList`（`mailListFetched ok:true`，可领 4 封/元宝 588）；22:57 领到 1 封（元宝 50），23:03 领到 `allId 41`（元宝 288）；另 3 封返回 `$mail_hasPicked`（列表 `isPick` 未及时刷新） | ✅ 修复：补拉 getList（10 分钟最多一次，放在主循环每轮开始前、不进 `runGardenCycle`）+ `extractMailList` 兼容 `mailTot.mailAll`（全服邮件原本被当成「找不到」而被经验闸拦下）；23:19 once 复核：`mailListFetched ok:true`、计划可领 4 封 |
| 任务等级奖励 | `gs.taskSys.recvLvlRwd` 仍未开活动（`$act_unOpen`） | 接口已验证；界面文案改为「活动未开启时自动跳过」，不再标未验证 |
| 成长之路等级节点 | 6/9/12 级三档（20001/20002/20003）已实机领到；登录包仍不带 `recvMap` → 代码保守显示「进度未知」、零请求 | 界面去掉未验证标记；数据源限制写入文案 |
| 成长之路宝箱 | `roadGrow.score`/`gradeRecord` 缺失 = schema 默认 0/[]（客户端同口径）；9905 当前 0 分，无可领 | ✅ 修复：缺失按默认值处理（不再显示「未知」），0 分时不发请求 |
| 累计签到档 | 9905 累计 2 天（7/14/21/28 档未到） | 到档再验（数据未到，非代码问题） |
| 周活跃任务 | 活跃度 60（首档 100） | 到 100 再验（数据未到，非代码问题） |

**WebUI 清理**：去掉等级奖励 2 项标题/描述里的「⚠ 待实机验证」、设置文案里的「（待实机验证）」、卡片规则里的「其余接口正在用 9905 逐项实测」；花架自动选花文案只保留「默认关闭」。测试加断言：卡片与设置文案里不允许再出现「（待实机验证）」。

**已知遗留（未改，记录）**：邮件列表对已领邮件的 `isPick` 标记可能滞后 → 同一进程内 10 分钟冷却后、或下次 once 会再撞一次 `$mail_hasPicked`；根治需要把已领邮件的 mailKey 落盘（类似为紫打call 的日账本），留待后续。

## 7. 待数据到档后的复验清单（不是代码问题）

以下三项已把代码路径修到「数据一到就能领」，但 9905 当前账号数据不够，只能等：

| 项 | 触发条件 | 复验方法 | 预期信号 |
| --- | --- | --- | --- |
| 周活跃任务档位 | 本周活跃度 ≥ 100（当前 60） | 对 9905 跑一次 once | 日志出现 `taskExtraPlan status:ready` → `gs.taskWeek.recv` → `taskExtraClaim`；总额元宝 70 |
| 成长之路宝箱 | 成长积分 ≥ 10（当前 0） | 同上 | `taskExtraBoxPlan boxCandidateCount>0` → `gs.roadGrow.recvBox {idx}` → `taskExtraClaim` |
| 累计签到 7/14/21/28 天档 | 累计签到天数 ≥ 7（当前 2） | 同上（每日签到已自动化，天数会自然涨） | `signClaimPlan ready` → `gs.sign.recvGradeRwd` → `signClaim` |

复验前先确认两个号的 `desired-runs` 都是 `stopped`、控制台是用户自己开的；复验完把控制台保持原状（用户要求：重启可以，但必须恢复原状）。

另：`flowerRackAutoSelectTargetArt` 仍默认关闭、未做实机验证（涉及制作/上架花艺，会占用花材），界面只写「默认关闭」，不写任何「已验证」字样；要验需先和用户约定开关与请求预算。