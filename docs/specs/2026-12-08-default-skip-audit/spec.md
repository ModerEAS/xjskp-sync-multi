# 默认丢弃 / 默认跳过 / 默认拒绝：收益入口全仓审计

Status: Draft（只读侦察；未修改任何业务代码）
日期: 2026-12-08
执行: 子代理 scan-default-skip（+ 两个并行子代理 scan-tasks / scan-failclosed）
范围: `work/**/*.mjs`（含 `work/system`、`work/system/public`），252 个 .mjs 中非测试文件全部过一遍
配置口径: `runtime/game-data/versions/fe15e/g-data.fe15e.text`（`findLatestStaticConfigPath` 实际解析结果，非估算）
约束: 严格只读。未改 work/、未 git 操作、未启停进程、未跑 once、未接触 43722 控制台。
风险提醒: 本文件所有"能领"结论只说明**协议/配置层可领**。"看视频奖励"类入口绕过广告，
违反平台规则与用户游戏协议，账号可能被风控或封禁 —— 默认必须保持关，由用户逐项显式开启。

---

## 0. 结论摘要

| 问题 | 结论 |
| --- | --- |
| 扫到多少条"默认丢弃/跳过/拒绝"？ | **41 条**（视频/广告 9 条 + 订单 7 条 + 任务成长 18 条 + 经验保护与其它 fail-closed 7 条）；另有 26 个"默认就开的 env 开关"和 25 项账号设置作为清单附录。 |
| 其中"纯保守、实际能领"的？ | **19 条**（见 §3.2）。其中 5 条是放大器：**一个条件不满足 → 整批收益全丢**。 |
| 其中"有依据、应保持跳过"的？ | **14 条**（见 §3.1）。 |
| 其中"必须由用户开关控制"的？ | **8 条**（见 §3.3，主要是 7 个看视频奖励 + 材料商店付费刷新）。 |
| 经验保护里有多少"因为没登记接口而被永久跳过"？ | **0 个**。contract 的 69 个 iface 逐条比对 direct/conditional/none 三集合，只有 6 个判 unknown，其中 5 个是"只在本地字符串比较、从不发送"的权威快照标识符，1 个（`gs.shopGiftbag.buy`）是付费分支且从不调用。**当前没有任何"能领却被 fail-closed 永久跳过"的未登记接口**（结构性风险见 §5）。 |
| 最大单笔可回收收益？ | **水车视频桶 198~222 水滴/日**（默认整桶保留不领取）；其次是 **顾客订单花坊币放行掩码**（默认只领 3/3，拒掉收益 1 和 2 的单）和 **材料商店整篮全有全无**（527600 金币潜力）。 |

---

## 1. 判定字段说明

每条给 5 个字段：

1. **位置**：`文件:行号` + 代码片段原文
2. **跳过什么收益**：道具 id + 数量 + 每日次数（配置表名 + 行）
3. **跳过理由**：`有依据`（配置/客户端代码能证明如此才安全）vs `纯保守`（没有任何依据，只是 fail-closed / 默认值）
4. **能不能改成默认领取**：`能` / `需条件` / `不能`
5. **建议**：默认开启 / 加 UI 开关（默认关）/ 保持跳过并注明原因

---

## 2. 按收益大小排序的总表

> 收益估算口径：单账号、配置表实测值。每日次数取 `c_share.limit` / `c_*.$xxxMax`。
> "判定"列：✅能领（建议改）/ ⚠️需开关 / ⛔保持跳过 / 🔧已修复无需动

| # | 入口 | 位置（核心证据） | 跳过的收益 | 理由 | 能否默认领 | 判定 |
|---|---|---|---|---|---|---|
| 1 | **水车视频桶整桶保留** | `waterwheel-state.mjs:190-196` + `profile-store.mjs:31` | `c_waterwheel` `$bucketWaterNum` 水滴 3~7/桶 × 约 6 个视频桶/日（`$bucketAdvRate=1000` ≈10%，`$bucketGetMax=60`）= **18~42 水滴**；外加 `c_share[9].award=[[7,30]]` 水滴×30 limit 6 = **180 水滴**。合计 **198~222 水滴/日** | **纯保守**。客户端 `_removeBucket` 官方降级路径就是「playVideo 不可用 → `waterwheelCtrl.skip()` → `recvWater()`」，PC 端完全一致 | **能** | ✅ |
| 2 | **水车视频奖励 share(9)** | `profile-store.mjs:53` + `video-reward.mjs:154-159` | `c_share[9].award=[[7,30]]` 水滴×30，limit 6 → **180 水滴/日** | 绕过广告（有平台风险）但技术层可领（已实测） | 需用户显式开 | ⚠️ |
| 3 | **珍珠视频 share(10)** | `profile-store.mjs:54` | `c_share[10].award=[[1006,500]]` 珍珠×500，limit 2 → **1000 珍珠/日** | 同上 | 需用户显式开 | ⚠️ |
| 4 | **花架整链停摆** | `flower-rack-state.mjs:596,645-653` + `garden-state.mjs:406-419` | `c_flowerArt[301722].sPrice=[11,872]` × `FLOWER_RACK_GROUP_SIZE=12` × `TARGET_GROUPS=6` ≈ **62784 金币/轮**（双倍期翻倍） | **连锁保守**：收金币/上架都要求 `doubleGoldReady`，而 `videoDouble.eTime` 只能由 `gs.usr.share(11)` 设置，share 11 默认关 → 花架永久 0 动作 | **能**（至少放开"收金币"） | ✅ |
| 5 | **商城元宝礼包 share(8)** | `profile-store.mjs:51` + `c_shop_giftbag id=1` | `items=[[1,5],[1,6],[1,7],[1,8]]`，`dLimit=["4"]` `cd=7200` → **20~32 元宝/日** | 同上（绕过广告） | 需用户显式开 | ⚠️ |
| 6 | **材料商店整篮全有全无** | `material-shop-state.mjs:397-399,409` | `c_shop_cultivate` 63 行金币材料（3200~8000 金币/件），整篮 **527600 金币** 潜力；**只要 1 行非金币价或金币略少整篮 → 0 购买** | **纯保守放大器**（行级 `canBuy` 已正确，遮蔽它的是整批聚合） | **能** | ✅ |
| 7 | **顾客订单花坊币放行掩码=4** | `profile-store.mjs:37` + `order-state.mjs:2097-2137` | `c_flowerArt` 全部 748 个带 1002 对的花艺基数恒为 1 → `reward = 1 × order.num`（`$cusNeedNum=[1,3]`）→ 1/2/3 花坊币 + 经验113×num + 金币91×num；默认只放行 3，**收益 1、2 的单按官方 `rejectOrder` 拒掉** | **有策略依据但不成立**：单位花艺收益恒为 1 花坊币/件，拒单不提高收益率，只浪费生成额度（`$npcMaxDay` 客户端缺省 380、`$createCd=180~300s`） | **能**（mask 改 7） | ✅ |
| 8 | **顾客订单任一收益未知 → 全批 fail-closed** | `order-state.mjs:2064-2078` | 只要**任一**订单 `flowerCurrencyRewardKnown!==true`，**所有**订单 `canFinish=false` → 整批花坊币+经验+金币停摆 | **纯保守放大器**。实测 `c_flowerArt` 中 **81 行 `cOrder=1` 却没有 1002 配对**（lvl 30 ×54、lvl 56~60 ×27）→ 抽到即触发 | **能**（只跳过未知那一单） | ✅ |
| 9 | **莳花纪闻自动提交默认关** | `profile-store.mjs:33` + `inspect-garden-dryrun.mjs:717,16117` | `c_actCyclicStory` `$expValue:12500`/`$goldValue:20000`，3 单/轮 | 纯默认值保守（提交不消耗元宝） | **能** | ✅ |
| 10 | **花笺集芳自动领取默认关** | `profile-store.mjs:35` + `inspect-garden-dryrun.mjs:777-792,9099` | `c_actCyclicNote` 每任务 `reward=[[1107,n]]`（**n=1~5，各 7 行**）集芳笺 item 1107，固定 3 槽 | 纯默认值保守（领取零成本） | **能** | ✅ |
| 11 | **珍珠雇佣保留 100 张雇佣书** | `pearl-state.mjs:21,389,404-408` | `c_pearl` `$hireTime:7200`/`$gatherCd:180`/`$manyNum:100` → **≈4000 珍珠/次雇佣**；雇佣书日入 2 张（`$dailyFree:[1003,2]`）→ 攒到 101 需数十天 → 实际长期 0 雇佣 | 默认值"囤货"策略，无配置依据 | **能**（降到 0~10） | ✅ |
| 12 | **每日任务宝箱"活跃分未知"不领** | `daily-task-state.mjs:299-303,352-353` | `c_task_dly` `$boxes:[[30,951],[60,952],[100,953]]`：951=金币1000+加速卡5、952=金币2000+花坊币5、953=金币5000+雇佣书2 → **金币3000+加速卡5+花坊币5/日** | fail-closed（失败成本低，分值可自算） | **能** | ✅ |
| 13 | **花架未设置目标花艺 → 只收不补货** | `profile-store.mjs:39` + `flower-rack-state.mjs:379-399,654,669` | 同 #4 的 62784 金币/轮 | 业务选择（需用户选花艺），非 fail-closed | 需条件 | ⚠️ |
| 14 | **花架收金币也要求双倍金币窗口** | `flower-rack-state.mjs:596,645-653` | 非双倍期 **0 金币回收** | **纯保守**：金币已卖出，收取与倍率无关 | **能** | ✅ |
| 15 | **材料商店午夜刷新默认关** | `profile-store.mjs:40` + `material-shop-state.mjs:63-68,109,128` | `c_shop_cultivate` `$frTimes:3` → **每日 3 次 0 元宝刷新**完全不用 | 默认值保守，但前 3 次成本为 0 | **能** | ✅ |
| 16 | **福利宝箱"数据未知"不领** | `benefit-box-state.mjs:127-139,173` | `c_benefitBox` `$boxMax:8` `$boxCd:3600`；每箱期望 元宝0.50/水滴1.28/金币113/加速卡0.90/花坊币0.38 | fail-closed（但 draw 已有失败退避，探错成本低） | **能** | ✅ |
| 17 | **普通居民订单默认不提交** | `profile-store.mjs:32` + `inspect-garden-dryrun.mjs:663-713,8151-8177` | `c_flower` gld 中位 109 / exp 中位 145，每单 1~3 种花（`$flowerTypeNum=[1,3]`），6 槽位、`$orderCd=42s` | **有依据**：会推高居民板计数（49/99 团队单触发点）且是经验大头（撞经验保护线） | 需条件 | ⚠️ |
| 18 | **莳花纪闻经验额度用尽后整批停交** | `cyclic-story-state.mjs:26-32,572-573` | 额度用尽后订单仍给 `items:[[1108,8]]` 花史残页 + 金币 | 显式业务决策（怕白耗花材） | 需条件 | ⚠️ |
| 19 | **珍珠只认世界推荐列表** | `pearl-state.mjs:402-408` | 推荐为空 → **0 雇佣**（4000 珍珠/次） | 不明（无可雇佣 uid 兜底来源） | 需条件 | ⚠️ |
| 20 | **水滴补领 share(13)** | `profile-store.mjs:56` + `video-reward.mjs:172-177` | `c_gameCfg.$freeWaterNum=[7,30]` 水滴×30，limit 3（实际时段 2 个）→ **60 水滴/日** | 绕过广告 | 需用户显式开 | ⚠️ |
| 21 | **公会视频建设 share(14)** | `profile-store.mjs:57` + `c_fmlBld id=1` | `rwds=[[1,10]]` 元宝×10 + 公会币20 + 财富20，limit 1 → **10 元宝/日**（需已入公会） | 绕过广告 | 需用户显式开 | ⚠️ |
| 22 | **双倍金币 share(11)** | `profile-store.mjs:55` | `c_share[11]` 无 award；`c_gameCfg.$videoGldAdd=10000`（+100% 金币）、`$videoDoubleTime=14400`（4 小时），limit 999 | 绕过广告；但它是 #4 花架停摆的钥匙 | 需用户显式开 | ⚠️ |
| 23 | **花升级 金币+精华 AND 闸** | `flower-upgrade-state.mjs:44-45` | `c_flower.lvlUpCost` 金币 80+ / 级 + 1 精华 | 正常资源闸（但缺什么不落状态） | 需条件 | ⚠️ |
| 24 | **公会土地 15 分钟扫描 + 配置缺失不收获** | `fml-land-state.mjs:11,72-75,87-112` | `c_fmlLandLvl` `stock:6~10`、`time:840~900s` | 混合（间隔保守 / 缺字段 fail-closed） | 需条件 | ⚠️ |
| 25 | **花笺集芳时间权威缺失 → 全期不做** | `cyclic-note-state.mjs:829` + `cyclic-note-natural-completion.mjs:95-106` | 同 #10 | **有依据**（花笺有 `$refreshCost:[[1,2]]` 元宝付费点） | 不能 | ⛔ |
| 26 | **花笺集芳只认 7 类任务路由** | `cyclic-note-natural-completion.mjs:3-11,132-137` | 其它 type 的槽不做进度（已完成仍可领） | 能力边界 | 需条件 | ⚠️ |
| 27 | **主线任务配置缺失跳过** | `main-task-state.mjs:222-231` | `c_task_main` 700 行合计 金币1118400/花坊币2610/元宝1000 | **有依据**（无 targetValue 无法判完成） | 不能 | ⛔ |
| 28 | **每日任务单条配置缺失跳过** | `daily-task-state.mjs:204,221-224` | `c_task_dly` 11 类任务，经验4186/金币3511 | **有依据**（但可放宽：有 `entry.targetCnt` 即 known） | 需条件 | ⚠️ |
| 29 | **居民订单里程碑计数缺失暂不领取** | `order-state.mjs:2274-2283,2309-2318` | `c_orderRwd.$targetNum=[15,30,45,60]` 四档 | **有依据**（实测 cntMap[1]/[7]/[8] 缺失，伪造 0 会误判） | 不能 | ⛔ |
| 30 | **顾客订单放行列表空(mask=0) → 全部待处理** | `order-state.mjs:2085-2095` + `inspect-garden-dryrun.mjs:2152-2210` | 全部顾客订单 | **有依据**（用户显式关闭）；但配置损坏时 fallback 到 0 = 全停，应收敛到默认 4 | 需条件 | ⚠️ |
| 31 | **顾客订单数据/花艺配置不足 → 待处理** | `order-state.mjs:2101-2127` | 相关订单 | **有依据**（无配方不能做） | 不能 | ⛔ |
| 32 | **视频单 path B（recvOrderRwd）不接线** | `inspect-garden-dryrun.mjs:14633-14661` | `gs.orderFlower.recvOrderRwd {target:boxId}` | **有依据**：target 已被里程碑占用 + 已由 share 5/19/34 覆盖 | 不能 | ⛔ |
| 33 | **视频单 49/99 停单 + 每日上限** | `order-state.mjs:2369-2396` + `779-806` | 视频单每轮最多 `ORDER_VIDEO_MAX_PER_CYCLE_DEFAULT=3` | **有依据**（团队单触发保护） | 不能 | ⛔ |
| 34 | **团队订单整链默认不跑** | `profile-store.mjs:44` + `team-order-experience-history.mjs:116-126` | `c_orderTeam` `$orderRwdBase=[[2,8000],[11,10000]]` → **8000 经验 + 10000 金币/次** | **有依据**：对比 `c_lvl` L1 只需 40 经验，放开会瞬间升级 | 不能 | ⛔ |
| 35 | **等级布防 breached → 全部有经验动作整批停** | `experience-guard-state.mjs:838-914` + `account-command-gateway.mjs:483-542` | 8 个 direct + 5 个 conditional 经验动作 | **有依据**（机制设计如此），但**恢复路径必须显式重新布防** | 不能 | ⛔ |
| 36 | **经验保护 14 道闸（权威刷新失败/证据冲突/未预期结算等）** | `account-command-gateway.mjs:1028-1306` | 当次有经验动作 | **有依据**（防越线） | 不能 | ⛔ |
| 37 | **学会"不自动上架"以外的花架制作** | `flower-rack-state.mjs:654,669` | 非双倍期制作+上架 | **有依据**（上架 240s/件，非双倍期净亏机会成本） | 不能 | ⛔ |
| 38 | **商城水滴礼包 share(15)** | `profile-store.mjs:52` | `c_shop_giftbag` 只有 id=1（shareId=8）类型 1 行 → **无候选数据** | 数据缺失，客观上领不到 | 不能 | ⛔ |
| 39 | **材料商店非金币行连带阻断刷新** | `inspect-garden-dryrun.mjs:6140-6156` | #6 + #15 一起停 | 保守耦合（放大器） | **能** | ✅ |
| 40 | **每日任务 `$boxes2:[[60,1024]]` 未采纳** | `daily-task-state.mjs:108-110` | `c_task_dly.$boxes2` 的一星卡包 1024 档位疑似未被读取 | 不确定是否为第二档宝箱，需核实 | 需确认 | ⚠️ |
| 41 | **花笺集芳"只做最高奖励"默认 false** | `profile-store.mjs:36` | 默认**多领**（不是跳过） | 方向正确 | 保持 | 🔧 |

---

## 3. 分组结论

### 3.1 真该跳过（有配置/客户端依据，动了会亏或违规）

1. **主线任务 `unknown-config` / `completed-all`**（`main-task-state.mjs:195-248`）：无 `c_task_main` 行或 `taskId > $endId(6940001)` 时无法判完成，硬领会污染 `recvMap`。
2. **居民订单里程碑计数缺失**（`order-state.mjs:2274-2318`）：实测 cntMap[1]/[7]/[8] 缺失，伪造 0 会永久不领。
3. **团队订单整链默认关**（`profile-store.mjs:44`）：`gs.orderTeam.recvRwd` = 8000 经验 + 10000 金币，对比 L1 只需 40 经验。
4. **等级布防 breached 全停**（`experience-guard-state.mjs:838-914`）：机制设计如此；但要保证"重新布防"入口可见（9905 就是被自动布防后涨级卡死的）。
5. **花笺集芳时间权威/槽数校验**（`cyclic-note-state.mjs:829`）：花笺有 `$refreshCost:[[1,2]]` 元宝付费点。
6. **花架非双倍期禁止"制作+上架"**（`flower-rack-state.mjs:654,669`）：上架 240s/件，非双倍期净亏机会成本。**但收金币应放开**（见 §3.2 #6）。
7. **顾客订单"收益未知/配置不足/放行列表空"保持待处理**（`order-state.mjs:2064-2127`）：无法判定收益时不动是对的 —— **但"任一未知 → 全批停"是放大器，应改成只跳过未知那一单**。
8. **视频单 path B 不接线**（`inspect-garden-dryrun.mjs:14653-14661`）：target 语义冲突 + 已由 share 5/19/34 覆盖。
9. **视频单 49/99 停单 + 每轮 3 单上限**：团队单触发保护。
10. **商城水滴礼包 share(15)**：配置无候选数据，客观上领不到。
11. **7 个看视频奖励默认关**：绕过广告违反平台规则，**必须保持默认关**（用户逐项开）。
12. **每日任务/主线任务 `config-missing`**：无 target 不猜。
13. **珍珠无世界推荐时不雇佣**：没有可信 uid 来源。
14. **花架 `autoCompleteCyclicNoteHighestRewardTask:false` / `cyclicStoryOnlyHighestExperienceOrder:false`** 是**正确的多领默认值**，不要"修"。

### 3.2 其实能领（纯保守，没有任何依据，建议改）

> 按收益排序。每条都能给出"官方客户端自己就这么干"或"配置里没有任何限制"的证明。

1. **水车视频桶整桶保留**（`waterwheel-state.mjs:190-196`）→ **198~222 水滴/日**。
   官方客户端 `_removeBucket`（game.js @2075833）：`if (sdk.isEnabled("playVideo") && shareCnt<limit) 弹广告; else waterwheelCtrl.skip(recvWater)`。
   ⇒ PC 端 playVideo 不可用，**官方自己就是 skip → recv**。我们默认"保留不领取"比官方还保守。
   建议：`skipWaterwheelVideoBuckets` 默认改 `true`（只领基础 3~7 水滴，不动视频奖励）。
2. **顾客订单花坊币掩码=4**（`profile-store.mjs:37`）→ 默认拒掉 2/3 的顾客订单。
   单位花艺收益恒为 1 花坊币/件（`c_flowerArt` cPrice 1002 基数 748 行全部 = 1），拒单不提高收益率，只浪费生成额度。
   建议：mask 默认 7（全放行）；或保留 4 但加 UI 开关。
3. **顾客订单"任一未知 → 全批停"**（`order-state.mjs:2064-2078`）→ 单点未知废掉整批。
   实测 81 行 `cOrder=1` 却无 1002 配对的花艺（lvl 30 ×54、lvl 56~60 ×27），一旦抽到全部顾客订单停摆。
   建议：改成"只跳过未知那一单，其余照常按掩码处理"。
4. **材料商店 `canBuyAll` 全有全无**（`material-shop-state.mjs:397-399`）→ 1 行非金币价或金币略少 → 整篮 0 购买。
   行级 `canBuy`（`:342`）已经正确，遮蔽它的只是整批聚合。建议：改成"逐行按预算购买"。
5. **材料商店非金币行连带阻断刷新**（`inspect-garden-dryrun.mjs:6142`）：`safeForRefresh` 要求 `blockedCurrencyCount === 0`。
   非金币行本来就不会买，没理由连累免费刷新。建议：去掉该条件。
6. **花架"收金币"也吃双倍金币闸**（`flower-rack-state.mjs:645`）→ 非双倍期 0 回收。
   金币已卖出，收取与倍率无关。建议：收金币始终执行，只把"制作+上架"锁在双倍期。
7. **材料商店午夜刷新默认关**（`profile-store.mjs:40`）→ 3 次免费刷新闲置。建议：默认 true（免费档不产生元宝支出，`verifyMaterialShopRefreshOutcome` 已校验实扣）。
8. **莳花纪闻自动提交默认关**（`profile-store.mjs:33`）→ 整块活动不参与。建议：默认 true 或"阶段 2 且库存充足"条件开。
9. **花笺集芳自动领取默认关**（`profile-store.mjs:35`）→ 3 槽集芳笺不领。建议：默认 true（领取零成本），把"自然推单"与"领取"解耦。
10. **珍珠雇佣保留 100 张雇佣书**（`pearl-state.mjs:21`）→ 约 4000 珍珠/次的雇佣长期 0 次。建议：默认降到 0~10。
11. **每日任务宝箱"活跃分未知"不领**（`daily-task-state.mjs:299-303`）→ 金币3000+加速卡5+花坊币5/日。建议：用"已完成任务 score 之和"作保守下限。
12. **福利宝箱"数据未知"不领**（`benefit-box-state.mjs:127-139`）→ 每箱期望 元宝0.50/水滴1.28/金币113。建议：未知时先探一次 draw（失败退避已有）。
13. **莳花纪闻经验额度用尽后整批停交**（`cyclic-story-state.mjs:572-573`）→ 仍给花史残页 1108×8 + 金币。建议：降级为"只交缺口最小、cost 最低的 1 单"。
14. **普通居民订单默认不提交**（`profile-store.mjs:32`）→ 整类交花单不提交 → 见 §3.3（需条件，因为会涨经验）。
15. **花升级 AND 闸缺什么不落状态**（`flower-upgrade-state.mjs:44-45`）：`blocked` 原因已算好但没被使用 → 表现为"永远不升级"。建议接到状态文档。
16. **公会土地配置缺失不收获 / 扫描间隔**（`fml-land-state.mjs:87-112`）：可叠加服务端 `matureFlwCnt` 绕过间隔。
17. **珍珠"推荐为空 → 0 雇佣"静默无 reason**（`pearl-state.mjs:402-408`）：建议至少落显式 reason。
18. **顾客订单配置损坏时 fallback 到 mask=0**（`inspect-garden-dryrun.mjs:2174,2193,2207`）：fallback 到 0 = 全停；应收敛到默认 4 或保持上次读到的值。
19. **每日任务 `$boxes2:[[60,1024]]` 未被读取**（`daily-task-state.mjs:108-110`）：疑似第二档宝箱（一星卡包 1024）。需核实后补。

### 3.3 需要开关（默认关 + UI 逐项，不能擅自默认开）

| 项 | 理由 |
| --- | --- |
| 7 个"看视频奖励"（8/15/9/10/11/13/14） | 绕过广告 = 广告主白付曝光费，违反平台规则与用户协议，账号可能被风控/封禁。**必须用户逐项显式开**。UI 已有 7 个开关（`queue-dashboard-view.js:287-337`、`app.js:191-198`）。 |
| 材料商店"付费刷新"（`materialShopRefreshMaxCostYuanbao`） | 花元宝；免费 3 次可默认开，付费档保持用户设定。 |
| `materialShopMidnightRefreshEnabled` | 与上面同一组，建议拆"免费/付费"两档。 |
| 普通居民订单自动提交（`autoSubmitOrdinaryResidentOrdersForLevelUp`） | 会涨大量经验（撞经验保护线）+ 推高居民板计数（49/99 团队单触发）。默认关合理，但 UI 必须写清"开启后经验会涨、可能触发团队单保护"。 |
| `flowerRackTargetArtId` | 需用户选花艺（4 个合法预设）；建议首次给默认预设 + 状态页提示"未设置 → 本可卖 62784 金币"。 |
| `pearlHireItemReserveCount` | 用户资源策略；建议默认降到 0~10，UI 可调。 |
| `experienceGuardThresholdPercent` | 经验保护阈值（默认 0.5%）；用户可调 0 关闭保护（但见 §5：调 0 救不回 unknown 接口）。 |
| `teamOrderTriggerProtectionEnabled` / `teamOrderGuardMultiplier` | 团队订单 8000 经验/次，风险自负；保持默认保护。 |

---

### 3.4 已修复（用户点名的第二个例子已落地，无需再动）

| 项 | 证据 | 结论 |
| --- | --- | --- |
| **视频单 `canFinish = ... && !isVideo` 曾被屏蔽** | `order-state.mjs:1311` `const videoClaimable = Boolean(isVideo && entry.boxId && remainingMs <= 0);`（普通单）/ `:1170-1176`（特殊单，额外要求 `authority.known && !dailyLimitReached && !residentBoardStop`）→ `:2399-2436` `getAutoSubmitVideoOrderActions` → `inspect-garden-dryrun.mjs:7765` `AUTO_SUBMIT_VIDEO_ORDERS !== "0"`（**默认开**） | ✅ 已可领。收益：`c_orderFlower.$videoOrderRwd=[[1,2,3340],[1,3,3330],[1,4,3300]]` 元宝 2/3/4、`$videoOrderRwd2=[[1106,1..5]]` 绸缎 1~5、`$videoOrderRwd3=[[1340,3..5]]` 建材 3~5；三类 `c_share.limit` 各 5/日 → 最多 15 单/日。**注意**：这一条只在有 `orders`/`isVideo` 字段的同步数据下成立，若 `residentBoard.completedCount` 未知则 `getAutoSubmitOrderActions` 会整体返回 `[]`（`order-state.mjs:2482-2484`）——这是另一个放大器。 |
| 水车视频桶「跳过视频只看基础水滴」本身 | `waterwheel-state.mjs:193-196` `ready-video-base` + `inspect-garden-dryrun.mjs:4396-4421`（skip → recv） | ✅ 机制正确，只是**默认开关是 false**（见 #1） |

---

## 4. "放大器"清单（优先修这些 —— 一个条件废掉整批）

| # | 放大器 | 位置 | 放大倍数 |
|---|---|---|---|
| A1 | 顾客订单"任一收益未知 → 全部订单 canFinish=false" | `order-state.mjs:2064-2078` | 1 个未知单废掉当天全部顾客订单 |
| A2 | 材料商店"任一非金币行 → 整篮 0 购买" | `material-shop-state.mjs:397-399` | 1 行废掉 63 行金币材料（527600 金币潜力） |
| A3 | 材料商店"金币略少于整篮总价 → 整篮 0 购买" | `material-shop-state.mjs:399` | 差 1 金币也全不买 |
| A4 | 材料商店"非金币行 → 连免费刷新也停" | `inspect-garden-dryrun.mjs:6142` | 1 行废掉 3 次/日免费刷新 |
| A5 | 花架"未设置目标花艺 → 制作/上架 0" | `flower-rack-state.mjs:372,654,669` | 一个 null 废掉 62784 金币/轮 |
| A6 | 花架"非双倍期 → 连收金币也 0" | `flower-rack-state.mjs:645` | 双倍金币默认关 → 花架永久 0 动作 |
| A7 | 水车"视频桶保留 → 整个领取循环 break" | `inspect-garden-dryrun.mjs:4347-4348` + `waterwheel-state.mjs:190` | 1 个视频桶卡住整条水车领取（直到 22:30 后的临期窗口） |
| A8 | 经验保护"estimate unknown → 当次动作 blocked" | `experience-settlement.mjs:1243-1251` + `account-command-gateway.mjs:1280-1302` | 未登记接口每轮跳过（结构性地雷，见 §5） |

---

## 5. 结构性风险（虽当前 0 命中，但必须记录）

1. **经验接口白名单是硬编码**：`experience-settlement.mjs:89-165` 三个 Set + `inspect-garden-dryrun.mjs:1894-1918` 三处 local override。新增任何收益接口若不同时登记 → 被 `estimateExperienceAction` 判 unknown → `evaluateExperienceAction` **永久 blocked**，且**关闭经验保护（threshold=0）也救不回**（`:1243` 的 unknown 检查与 thresholdPercent 无关）。建议：加启动期自检（contract 里每个 iface 必须命中三集合之一，否则启动即报错）。
2. **`gs.usr.share` 被整体登记为 none**（`inspect-garden-dryrun.mjs:1903-1908`），但它承载 53 个 shareId。若将来某个 shareId 实际发经验，事前不拦，只靠事后的 unexpected settlement 检测兜底。
3. **`gs.usrLand.harvestOneKey` 恒返回 unknown**（`experience-settlement.mjs:1173-1178`）→ 一键收获**永远过不了经验保护**，必须逐地块 harvest。属设计意图，但如果将来要支持一键收获，必须改这里。
4. **顾客订单放行掩码的 fallback 是 0（全停）**（`inspect-garden-dryrun.mjs:2174,2193,2207`）：配置文件读失败 → mask=0 → 全部订单待处理。应收敛到默认 4。
5. **水车视频桶卡住整条领取循环**：`getAutoWaterwheelActions(status)[0]` 返回空即 `break`（`inspect-garden-dryrun.mjs:4347-4348`），而视频桶保留时恰好返回空 → 后面的普通桶也领不了，只能等 `WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES`（默认 90 分钟，22:30 起）的 `forceReceive`。**这是 #1 收益损失的真正机制**。

---

6. **`gs.usrLand.harvestOneKey` 恒返回 unknown**（`experience-settlement.mjs:1173-1178` `harvest-one-key-requires-per-land`）→ 一键收获**永远过不了经验保护**。属设计意图，但**调用侧应直接走逐地块 harvest，不要先撞一次 blocked**（否则每轮多一条 `experienceGuardActionSkip` 日志 + 一次权威刷新开销）。
7. **行号会漂**：本文件与两份子报告的行号基于 2026-12-08 22:28 的工作树；`inspect-garden-dryrun.mjs`（22:15）与 `video-reward.mjs`（21:53）近期被其他 agent 改过。若后续再改这两个文件，引用行号可能偏移，按**函数名/字符串**定位更稳。

---

## 附录 A：env 开关全清单（分组）

**组 1：默认开（只有 `=== "0"` 才关，26 个）**
`AUTO_HANDLE_WATERWHEEL` / `AUTO_SUBMIT_SPECIAL_ORDERS` / `AUTO_SUBMIT_ORDINARY_RESIDENT_ORDERS`（仍受 profile 开关约束）/
`AUTO_SUBMIT_VIDEO_ORDERS` / `AUTO_SUBMIT_CUSTOMER_ORDERS` / `CUSTOMER_ORDER_GEN_BEFORE_ACTION` /
`CUSTOMER_ORDER_GEN_DURING_WAIT` / `AUTO_SUBMIT_PALACE_ORDERS` / `AUTO_SUBMIT_MAIN_TASKS` / `AUTO_DAILY_TASKS` /
`AUTO_BENEFIT_BOX` / `AUTO_ORDER_MILESTONE` / `AUTO_HANDLE_TEAM_ORDERS` / `AUTO_HANDLE_PEARL` /
`PEARL_REFRESH_WHEN_MISSING` / `AUTO_HANDLE_PEARL_REFRESH_WHEN_MISSING` / `PEARL_CHECK_HIRE_STATE` /
`AUTO_HANDLE_FREE_WATER` / `AUTO_HANDLE_FML_LAND` / `AUTO_HANDLE_FLOWER_RACK` / `AUTO_HANDLE_MATERIAL_SHOP` /
`AUTO_HANDLE_FLOWER_UPGRADE` / `AUTO_WATER` / `AUTO_SPEEDUP_FREE` / `PALACE_ORDER_RESERVE_FLOWERS` / `AUTO_HANDLE_CYCLIC_NOTE`（运行时门）

**组 2：默认关（需 `=== "1"` 才开，11 个直接关系收益）**
`AUTO_CLAIM_VIDEO_SHARE` / `AUTO_CLAIM_SHARE_IDS` / `AUTO_CLAIM_FREE_GIFTBAG` / `AUTO_CLAIM_GIFTBAG_YUANBAO` /
`AUTO_CLAIM_GIFTBAG_WATER` / `AUTO_CLAIM_SHARE_WATERWHEEL` / `AUTO_CLAIM_SHARE_PEARL` /
`AUTO_CLAIM_SHARE_DOUBLE_GOLD` / `AUTO_CLAIM_SHARE_WATER_SUPPLEMENT` / `AUTO_CLAIM_SHARE_GUILD` /
`AUTO_CLAIM_VIDEO_ORDER`（未接线）
+ `ORDINARY_RESIDENT_ORDER_SINGLE_SAMPLE`（人工验证专用，要求 14 个 AUTO_* 全 "0"）

**组 3：默认"不要求"（`!== "1"` = 放宽，3 个）**
`NO_PLANT_FALLBACK` / `NO_WATER_FALLBACK` / `PALACE_ORDER_REQUIRE_DOUBLE_GOLD`（默认不要求双倍金币 → 宫廷单默认更积极）

---

## 附录 B：账号设置 DEFAULT_PROFILE_SETTINGS 逐项（25 项）

默认值来源 `work/system/profile-store.mjs:29-58`；归一化 `inspect-garden-dryrun.mjs:439-504`（所有布尔项 **仅 true 才开**，字符串 "true" 无效 → fail-closed 彻底）。

| key | 默认 | 控制什么收益 | 默认导致跳过？ |
|---|---|---|---|
| autoReceiveWaterwheelBuckets | true | 水车桶 skip/recv | 否 |
| **skipWaterwheelVideoBuckets** | **false** | 视频桶：false ⇒ 整桶保留不领 | **是**（#1） |
| **autoSubmitOrdinaryResidentOrdersForLevelUp** | **false** | 普通居民订单提交 | **是**（#17） |
| **autoSubmitCyclicStoryOrders** | **false** | 莳花纪闻 | **是**（#9） |
| cyclicStoryOnlyHighestExperienceOrder | false | 只交最高经验单 | 是（正确，多领） |
| **autoHandleCyclicNote** | **false** | 花笺集芳领取 | **是**（#10） |
| autoCompleteCyclicNoteHighestRewardTask | false | 只推最高奖励任务 | 是（正确，多领） |
| customerOrderFlowerCurrencyRewardReleaseMask | 4 | 顾客订单花坊币放行（只放 3） | **是**（#7） |
| experienceGuardThresholdPercent | 0.5 | 经验保护线 | 是（极小） |
| flowerRackTargetArtId | null | 花架目标花艺 | **是**（#13） |
| **materialShopMidnightRefreshEnabled** | **false** | 材料商店午夜刷新 | **是**（#15） |
| materialShopRefreshWindowStart | "23:50" | 刷新窗口 | 否 |
| materialShopRefreshMaxCostYuanbao | 4 | 单次刷新元宝上限 | 是（省钱） |
| **pearlHireItemReserveCount** | **100** | 保留雇佣书阈值 | **是**（#11） |
| teamOrderTriggerProtectionEnabled | true | 团队订单触发保护 | **是**（#34） |
| teamOrderPaidRenewProtectionEnabled | true | 元宝续次数保护 | 是（省钱） |
| teamOrderGuardMultiplier | 2 | 团队经验保护倍率 | 是（保守） |
| residentOrderDailyTarget | 200 | 居民订单日目标 | 否 |
| claimShopGiftbagYuanbaoVideo | false | share 8 | **是** |
| claimShopGiftbagWaterVideo | false | share 15（无数据） | 是（客观无候选） |
| claimWaterwheelVideoReward | false | share 9 | **是**（#2） |
| claimPearlVideoReward | false | share 10 | **是**（#3） |
| claimDoubleGoldVideo | false | share 11（buff） | **是**（且连锁花架，A6） |
| claimWaterSupplementVideo | false | share 13 | **是**（#20） |
| claimGuildVideoReward | false | share 14 | **是**（#21） |

---

## 附录 C：证据与产出

- 本文件
- `runtime/tmp/scan-tasks/report.md`（任务与成长类 18 条，含配置二维码级证据）
- `runtime/tmp/scan-failclosed/report.md`（经验保护链路 + fail-closed + 默认开关清单）
- 配置解码脚本：`runtime/tmp/scan-cshare.mjs`（c_share 全表 54 行）、`scan-copen.mjs`（c_open 394 行）、
  `scan-wheels.mjs`（c_waterwheel / c_shop_giftbag / c_fmlBld）、`scan-art-orderable.mjs`（花艺 1002 配对分布）、
  `scan-pearl2.mjs`（c_pearl / c_pearlEvent / c_flowerRack）、`scan-cyclic2.mjs`（c_actCyclicStory / c_actCyclicNote）
- 客户端证据：`work/game-pkg-latest/tar/game.js` @2075833（水车桶 skip 降级）、@2083161（水车视频分享）、
  @2589474（礼包 share）、@8290781（isCanAd）、@8291286（getGldAdd）、@8326301（rejectOrder）、
  @8326943（flowerRack.recvSellMoney）、@2360000 区段（c_orderCustomerNpc.$npcMaxDay 缺省 380）

---

## 附录 C2：跨类连锁（容易被忽略）

| 连锁 | 证据 | 后果 |
|---|---|---|
| **7 个看视频奖励默认关 → 每日任务"观看 N 次视频"永远完不成** | `c_task_dly` `id=30250001`：`type=3025`、"观看${value}次视频"、`value:[4,6]`、`rewards:[[2,450],[11,360]]`、`score:15`；每日随机 3 个任务（`$randTaskNum:3`） | 抽到该任务当天少 15 活跃分 + 经验450/金币360，可能导致 30/60 分宝箱拿不到（R10 已叠加） |
| **share(11) 双倍金币默认关 → 花架整链 0 动作** | `garden-state.mjs:406-419`（doubleGold 只读 `videoDouble.eTime`）+ `flower-rack-state.mjs:596,645,654,669`（收钱/制作/上架全要 `doubleGoldReady`）；客户端 `getGldAdd`（game.js @8291286）= `isAdCard() \|\| videoDoubleCtrl.isExist()` | 没有免视频月卡时，不开 share 11 ⇒ 花架永远不收款、不上架（62784 金币/轮潜力归零） |
| **水车视频桶保留 → 卡住整条水车领取循环** | `inspect-garden-dryrun.mjs:4347-4348` `if (!planned) break;` + `waterwheel-state.mjs:190-196` `canReceive=false` | 视频桶不领 ⇒ `getAutoWaterwheelActions` 返回空 ⇒ 后续普通桶也领不了，只能等 22:30 后 `WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES=90` 的 `forceReceive` 窗口 |
| **顾客订单任一收益未知 → 全批停摆** | `order-state.mjs:2064-2078` | 实测 `c_flowerArt` 81 行 `cOrder=1` 无 1002 配对（lvl 30 ×54 / lvl 56~60 ×27）；lvl 30+ 账号抽到即整批顾客订单停摆 |
| **经验保护 breached → 所有经验动作整批停 + 无经验动作继续** | `account-command-gateway.mjs:489`（只放过 kind==="none"） | 9905 就是被"首次权威等级自动布防"卡死在 5 级、涨到 8 级后 breach；恢复必须控制台显式重新布防 |

---

## 附录 D：本次未做/受限说明

- 未实机验证任何一条"能领"结论（严格只读）。已实测确认的只有前序轮次的 8/9/10/11/13 可领、15 无候选、14 需入公会。
- 未核实 `c_task_dly.$boxes2:[[60,1024]]` 是否为第二档宝箱（#40）。
- 未核实 `c_flowerArt` 中 81 行 `cOrder=1` 缺 1002 配对的真实触发概率（#8 的放大器实际频率取决于订单抽取权重 `wgt=100`）。
- 未改任何代码；所有"建议"都需 lead 派单后走 Draft→Frozen→实现流程。