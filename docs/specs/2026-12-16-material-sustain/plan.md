# 缺失材料补充（材料自给循环）玩法方案

Status: Draft（只读研究，未改任何业务代码/测试/配置）
日期：2026-12-16
执行者：子代理 material-sustain（下辖 3 个只读侦察子代理：静态配置、消耗侧、来源侧）

边界声明：只读。未修改 work/、未跑实机、未连账号、未启停控制台、未 git add/commit/push；除本文件外没有任何落盘。

证据口径：

- 静态数值：runtime/game-data/versions/899f0/g-data.899f0.text（363 张表，表名/字段/数值均加密），按 work/flower-level-config.mjs 的 findConfigTable() / decodeConfigRows() 在内存里实解。
- 账号实测：runtime/status/2088000000000002/garden-status.json|md（主号快照，2026-12-07）、runtime/status/2088000000000001/garden-status.json|md（9905，2026-12-16）、runtime/logs/**/auto-plant-*.log。
- 代码：work/**/*.mjs 的「文件:行」。
- 取不到的数值统一写「未取到数值，依据：…」，不做臆测。

---

## 0. 结论（先看这 7 条）

| # | 结论 | 关键数字 / 证据 |
| ---: | --- | --- |
| 1 | 材料本身没有「来源枯竭」问题，问题是三处流量不够 + 两条线根本没接线 | 730 种花全部配了 culCost；培育材料有 7 类免费来源（材料商店/等级/订单随机材料/签到/成长之路/活动/公会商店） |
| 2 | 断供点一：水滴。它把「可持续轮作规模」锁死在满种的约 1/4 | 供给约 1,300 滴/日；满 56 块地需约 4,800 滴/日；主号存量 619 滴 ≈ 满种 11 轮 ≈ 3 小时 |
| 3 | 断供点二：花精华 + 金币。升级不是「将来会卡」，是已经卡住了 | 单花升到 20 级要 40,300 精华 + 353,640 金币（23001）；主号 74 种花剩余总需求 2.97 亿金币 / 290.5 万精华，当前金币 28,203；实测 23006 升 5 级缺精华被服务端连拒 13 次 |
| 4 | 断供点三：种子 + 培育。培育线（gs.cultivate.cultivate / recv）自动化完全没实现 | 主号 332 种未培育花里，159 种「培育材料已齐」（缺口清单为 -）却永远不会被种；work/ 里只有 gs.cultivate.upgrade 一处 cultivate 请求 |
| 5 | 现成的「漏水口」（零付费、能立刻补）：材料商店刷新额度没人用、等级奖励/成长之路节点默认关、挑水工免费水 9905 实测 0 次领取 | 材料商店 8 位/次 × 约 13.6 次/日 = 约 109 件/日上限，现在只买首轮 8 件；claimLevelSysReward / claimRoadGrowReward 默认 false；freeWaterReceive 计数 0 |
| 6 | 花坊币是「种子 + 花瓶」的通用钥匙，产出只有顾客订单（每单 1 枚 × 件数） | 花坊种子 113 个 18~11,800 花坊币（中位 3,880），花瓶 33 个 450~600；113 个种子全买要 482,424 花坊币；主号花坊币 1,717 |
| 7 | 建议顺序：先修「免费额度用不满」（P0），再接「培育 + 花坊」（P1），最后才做「阈值化采购」（P2） | 付费、抽奖、需真人好友的玩法一律不做（见 §5.5） |

---

## 1. 材料体系全图

### 1.1 货币与资源（都在 c_item，id 与代码 ITEM_IDS 一致）

| id | 名称 | 性质 | 主要来路（getWayText） | 主要去处 |
| ---: | --- | --- | --- | --- |
| 1 | 元宝 | 硬货币 | 元宝充值 | 付费项；本项目只用于已批准的免费/分享路径 |
| 11 | 金币 | 软货币 | 金币充值 / 居民订单 / 花架售花 | 买材料、升花等级、解锁花架 |
| 2 | 经验 | 账号经验 | 订单 / 宫廷特供 | — |
| 7 | 水滴 | 资源（type:0，带上限 65 与自然恢复） | 收获水桶 / 礼包商城 | 浇水（1 滴/块地） |
| 1002 | 花坊币 | 软货币 | 顾客订单 / 礼包商城 / VIP 商店 | 花坊买种子、买花瓶、买水滴 |
| 1006 | 珍珠 | 软货币 | 珍珠采集 | 珍珠抽奖/秘宝（抽奖，按红线不做） |
| 1106 / 1340 | 绸缎 / 建材 | 订单材料 | 第 2/3 类视频单 | 服装店/工坊（本项目只展示，不提交） |
| 1001 | 加速卡 | 道具 | 礼包商城 / VIP 商店 | 立即收获（本项目未使用） |
| 1003 | 雇佣书 | 道具 | VIP 商店 / 珍珠每日免费 | 珍珠采集雇佣 |

### 1.2 花园的四种「材料」（本方案的主战场）

| 类别 | id 段 | 规模 | 干什么用 | 谁消耗 |
| --- | --- | ---: | --- | --- |
| 种子 | 21001~21730 | 730 种（与花 1:1，c_flower.seedId） | 培育新花种（进「可种植」状态） | 培育（culCost 之外的关键前置） |
| 鲜花 | 23001~23730 | 730 种（c_flower.id） | 种植、订单、做花艺 | 种植 1 朵/块地、顾客单花艺 1 朵/件、居民/宫廷/团队单按需求 |
| 花精华 | 22001~22730 | 730 种（c_flower.eliteId） | 升该花的培育等级（1→20） | 升级（每级 1~15,000 精华 + 金币） |
| 培育材料 | 1401~1437 | 34 种（药剂 7 / 肥料 12 / 土壤 12 / 能量瓶 3） | 培育新花种 | 培育（每花恰好 4 条 culCost，合计 4~256 件，中位 175） |
| 花瓶 | 3001~3135 | 129 种 | 花艺配方模具（每配方 1 瓶 + 3 朵花） | 做花艺（是否按件消耗未验证，见 §7.1） |

> id 段来自 c_item 实解；1401~1437 的 34 个材料名如杀虫剂/抑菌剂/农家肥/园土/强光能量瓶等，getWayText 都是「材料商店」。

### 1.3 一个完整循环（自给模型）

```
  等级奖励 c_lvl（种子/花瓶/材料）——┐
  花坊 113 种子（花坊币）———┴→ 种子 21xxx ──┐
  材料商店/等级/订单/签到/成长/活动 → 培育材料 14xx ─┴→ 【培育 gs.cultivate.cultivate】
        ↓（culTime 中位 46,800s ≈ 13 小时；可用培育卡 1038 缩短）
   该花种进入「可种植」（cultivateMap lvl≥2）
        ↓
  种植 gs.usrLand.plant（1 朵鲜花/块地） → 浇水 gs.usrLand.water（1 滴水/块地）
        ↓ 成熟 gs.usrLand.harvest
  收获：cropGets 2~5 朵鲜花 + seedGets 1~3 个种子（概率 seedWgt 20%~40%）+ 概率花精华
        ↓
  鲜花 → 居民/宫廷/团队订单（金币+经验）、做花艺（顾客订单 花坊币+经验）、花架卖（金币）
        ↓ 金币 → 升级（精华+金币）、买材料；花坊币 → 买种子/花瓶/水滴
```

关键数值（c_flowerLvl 实解，23001 为例）：1 级 cd=55s、cropGets=2、seedGets=1/seedWgt=2000（20%）；13 级 cd=37s、cropGets=3、seedGets=2/seedWgt=3000；20 级 cropGets=5、seedGets=3/seedWgt=4000（40%）。
不同花差异极大：23229（忽地笑）13 级 cd=1000s（16 分 40 秒）、sellRange=[138,201,315]；23001（白百合）13 级 cd=37s、sellRange=[36,54,86]。

### 1.4 辅助道具的现状（加速卡 / 肥料 / 培育卡 / 能量瓶）

| 道具 | id | 现状 | 证据 |
| --- | ---: | --- | --- |
| 加速卡 | 1001 | **自动化完全不用**（只在奖励清单里出现名字）；催熟只走免费 `gs.usrLand.speedUpFree` | `automation-game-contract.mjs` 只有 `speedUpFree`；`garden-land-plant-line.mjs:763-780` |
| 肥料（12 种） | 1409~1421 等 | 属「培育材料」，只有培育消耗 | `c_flower.culCost` 共 34 种材料，其中肥料 12 种 |
| 培育卡 | 1038 | 缩短培育时间（`c_flower.$culMinusItem=[[1038,5000]]`，语义未取到，按 5000/10000 推断为 50%） | `c_flower` 全局行；全表无第二处引用 |
| 强光/微光/弱光能量瓶 | 1435/1436/1437 | 「培育条件」类材料，每朵花 `culCost` 的最后一条，数量 1~16 | `c_flower.culCost`、`c_item[1435~1437]` |
| 珍珠 | 1006 | 只采不用（抽奖按红线不做）；主号存量 2,026 | `garden-pearl-line.mjs`；`c_pearlDraw`（抽奖池） |

---

## 2. 来源清单（接口 / 触发 / 额度 / 自动实现 / 实机状态）

> 「默认」列指账号设置默认值（work/system/profile-settings-defaults.mjs:11，与 work/automation-settings-defaults.mjs 同口径）；「实机」列指 9905 日志/文档里能查到的到账记录。

| # | 来源 | 接口 iface | 触发 / 额度 / 冷却 | 已有自动实现（文件:函数） | 默认 | 发什么 | 9905 实机 |
| ---: | --- | --- | --- | --- | --- | --- | --- |
| 1 | 材料商店 c_shop_cultivate | gs.shopCultivate.enter / .buy{shopId} / .refresh（默认关） | 每次刷新只出 8 个位（$frResults=[[1,8]]）；每日免费刷 3 次（$frTimes=3）；自动刷 9,000s（$autoRefreshCd）；只买金币价，按余额逐行下 | garden-material-shop-line.mjs:autoHandleMaterialShop、material-shop-state.mjs | 买常开；午夜刷新 false | 培育材料 1401~1436 ×1 | ⚠️ 12-15/16 code 308（进不去商店），购买 0 次 |
| 2 | 花坊（种子/花瓶） c_shop_item_6 | 未接线 | 花坊币价；每个商品 tLimit=[1]（一次性限购） | 无 | — | 113 种子（18~11,800）+ 33 花瓶（450~600） | 未发过请求 |
| 3 | 培育（开新花种） | gs.cultivate.cultivate / .recv / .clearCulCd（元宝） | 消耗 4 条 culCost + culTime（中位 13h） | 只登记了 upgrade，未接 cultivate | — | 花种进入可种植 + 花 23xxx | 未发过请求 |
| 4 | 福利宝箱 c_benefitBox | gs.benefitBox.draw{} | 每小时生成 1 个、最多囤 8 个（$boxCd=3600/$boxMax=8）；单轮≤8；失败 10 分钟 | benefit-box-line.mjs:autoReceiveBenefitBox | 常开 | 元宝/花坊币/水滴 5~10/金币/加速卡 | 到账 55 次 |
| 5 | 水车水桶 c_waterwheel | gs.waterwheel.enter/.skip/.recv | 30s 产 1 桶、场上最多 8 桶、每日最多领 60 桶；每桶水滴 3~7；22:30~24:00 临期窗口无条件清桶 | waterwheel-bucket-line.mjs:autoReceiveWaterwheelBuckets | autoReceiveWaterwheelBuckets=true | 水滴 | 到账 90 次 |
| 6 | 水车「视频桶」 c_share[9] | gs.usr.share{shareId:9} | c_share[9].limit=6/日；每桶水滴 30 | video-share-line.mjs（A+ 路径） | claimWaterwheelVideoReward=true | 水滴 30 | 部分成功 |
| 7 | 挑水工（免费领水） c_gameCfg | gs.freeWater.recv{idx} | 时段 11:00-14:00 / 17:00-21:00；每次水滴 30；每档 1 次/日；只有需种花且水滴<16 才领 | garden-free-water-receive-line.mjs:autoReceiveFreeWaterDrops | 常开 | 水滴 | 实测 0 次（全是 freeWaterReceiveSkip） |
| 8 | 签到 c_sign / c_signReward | gs.sign.sign / gs.sign.recvGradeRwd | 每日 1 次；累计档 7/14/21/28 天 | sign-claim.mjs:runSignClaimRound | claimDailySignReward / claimSignGradeReward = true | 60 天：元宝 400、水滴 760、花坊币 600、金币 20 万 | 签到到账 1 次；累计档 0 次 |
| 9 | 邮件 c_mail / c_rwd | gs.mail.pick{msId,allId} | 有未领附件；临期优先；单轮≤8；失败 10 分钟；领前经验布防 | mail-line.mjs:autoClaimMails | claimMailRewards=true | 任意（含元宝/水滴/材料包） | 12-16 23:01/23:03 各领 1 封 |
| 10 | 每日任务+活跃宝箱 c_task_dly | gs.taskDly.enter/.recv/.recvBox{idx} | 活跃 30/60/100 → 礼包 951/952/953；模块 2 分钟 | daily-task-line.mjs:autoHandleDailyTasks | 常开 | 金币+加速卡/花坊币/雇佣书（无材料/水滴） | 任务 3 次、宝箱 1 次 |
| 11 | 周活跃 c_task_week | gs.taskWeek.recv{id} | 100/200/350/500/650 活跃度 | task-extra-line.mjs:claimTaskExtraRewardsOnce | claimTaskWeekReward=true | 元宝 70/周 + 水滴 20 + 花坊币 30 + 雇佣书 7 | 活跃 60<100，0 次 |
| 12 | 成长之路（节点） c_task_roadGrow | gs.roadGrow.recv{id} | 节点累计型 | level-reward-line.mjs:claimLevelRewardsOnce | claimRoadGrowReward=false | 元宝 160 + 水滴 60 + 随机材料包（954×14/955×12/956×18）+ 金币 2.5 万 | 部分到账（20001/20002/20003） |
| 13 | 成长之路（宝箱） c_task_roadGrow | gs.roadGrow.recvBox{idx} | $grade=[10,25,60,100]，idx 0..3 | task-extra-line.mjs | claimRoadGrowBoxReward=true | 金币 1 万 / VIP 卡×2 / 种子 21282 | 积分 0，0 次 |
| 14 | 等级奖励（账号等级） c_lvl / c_lvlGift | gs.taskSys.recvLvlRwd{classify:1,lvl} | 每级 1 次、绝不遍历历史；单轮≤5 | level-reward-line.mjs | claimLevelSysReward=false（且登录包缺 sysMap，开着也基本不发） | 种子 64 个、花瓶 12 个、每级 4 种材料、c_lvlGift 水滴 200/金币/花坊币 | $act_unOpen |
| 15 | 主线任务 c_task_main | gs.taskMain.recv{} | 当前任务达标且未领；单轮≤10 | garden-palace-order-line.mjs:autoSubmitMainTasks | 常开 | 元宝 1000、花坊币 2610、金币 111.84 万、种子 23001/23002/23003、少量材料、9 个花精华 | 到账 11 次 |
| 16 | 花艺三线达档 c_flowerCollect | gs.collectRwd.recv{type} | type 11/12/13 各 53 档；一次只升一档；账本未知 0 请求 | collection-line.mjs:claimCollectionTiersOnce | claimCollectionTierReward=true | 元宝 2,370×3 + 水滴 3,970（type13）+ 加速卡 1,445 + 金币 99.3 万 | 到账 2 次 |
| 17 | 首次制作花艺分享 c_share[6] | gs.usr.share{shareId:6,ext:{opType:1,id:artId}} | 每 artId 一次；单轮≤1、每天≤5；两阶段落盘 | flower-art-first-share-reward.mjs | claimFlowerArtFirstShareReward=true | 水滴 5 + 元宝 5 + 金币 1000 | 无候选（61 次 skip） |
| 18 | 看视频/分享（9 入口） c_share | gs.usr.share{shareId:8/9/10/11/13/14} | 同 shareId 间隔 60s；每日 c_share.limit | video-share-line.mjs、share-quota.mjs | 7 项默认 true | 水滴/珍珠/双倍金币 buff/元宝 | 8/10/11/4 成功；9/13/14 被额度或条件挡 |
| 19 | 免费礼包 c_shop_giftbag | gs.shopGiftbag.enter + gs.usr.share{shareId:8,ext:{opType:1,id}} | 唯一免费行 id=1：dLimit=4、cd=7200、每天 4 次 | free-giftbag-line.mjs:claimFreeGiftbagsOnce | 两个礼包视频开关 true | 只有元宝 5~8（不是种子/材料/水滴） | 12-16 23:01 被 $shop_overMax 拒 1 次 |
| 20 | 珍珠采集 c_pearl | gs.pearl.recvDailyFree、place.recvOneKey | 每日免费 1 次（雇佣书×2）；采集 180s 生成 | garden-pearl-line.mjs:autoHandlePearl | 常开 | 珍珠 1006、雇佣书 | 每日免费 4 次；雇佣 0 次 |
| 21 | 居民订单里程碑 c_orderRwd | gs.orderFlower.recvOrderRwd{target:1..4} | 15/30/45/60 单；单轮≤4 | order-milestone-line.mjs | 常开 | 随机材料 ×2（池 1401~1434） | 计数缺失（known:false）0 次 |
| 22 | 公会商店 c_shop_fml | 未接线 | 100 公会币 → 10 件材料（31 行）；公会需锦标赛积分/捐献 | 无 | — | 材料 1401~1434 | 主号有公会，9905 无（code 109） |
| 23 | 活动面板 c_act* | 仅 gs.actYzCall.dailyRecv | 活动期 + 每日 1 次 | act-yz-call-line.mjs | claimYzCallDailyRewards=true | 荧光棒（非材料） | 到账 3 次 |

> 归纳：发造种子/材料的入口只有 5 个是活的——邮件、主线、材料商店（当前 308）、签到、等级/成长（默认关）；花坊和培育两条「转化线」完全没有自动实现。

---

## 3. 消耗清单（动作 → 扣什么 → 断供表现）

| # | 动作 | 接口 | 扣什么（id/量） | 代码 | 断供时的行为 |
| ---: | --- | --- | --- | --- | --- |
| 1 | 种一块地 | gs.usrLand.plant{landId,flowerId} / plantBatch{landIds,flowerId} | 1 个单位（协议无数量参数；代码按 bag[花id] 判定，扣种子还是扣花未实机确认，见 §7.1） | garden-land-plant-line.mjs:120,124 | 库存 0 的花种被过滤；全 0 → 静默跳过 plantEmptySkip，不报错不提示 |
| 2 | 浇一块地 | gs.usrLand.water{landId} | 水滴 7 × 1/块地 | garden-land-plant-line.mjs:594 | 组前水量 < 组内地数 → 不发请求、等水；301(iid=7) → 本地水清零 + 停该组 |
| 3 | 免费加速 | gs.usrLand.speedUpFree{} | 0 | :777 | 只在剩余 ≤59s 时发，失败记模块健康 |
| 4 | 收花 | gs.usrLand.harvest{landId} | 0（进：花 + 经验 + 概率精华） | :803 | 单块失败继续；经验保护命中整批停 |
| 5 | 顾客单做花艺 | gs.flowerArt.makeFlowerArt{vaseId,flowersIds,num} | 每种花 ×num（3 种花各 1 朵/件）；花瓶是否按件扣未验证 | order-actions.mjs:294 | 花/花瓶不足就不做；301 → 本地清 0 + 跳过该单 |
| 6 | 顾客单交单 | gs.orderCustomer.finishOrder{npcId} | 花艺成品 ×needArt | order-actions.mjs:306 | 301 → 跳过该单，继续其它单 |
| 7 | 居民单交花 | gs.orderFlower.finishOrder{boxId} | 鲜花 ×需求 | order-actions.mjs:222 | 不够不发；301 → 指纹记账拒单 |
| 8 | 宫廷单 | gs.orderPalace.finishOrder | 鲜花 ×需求 | palace-order.mjs:194 | 不够不发；刷新走免费 enter（10 元宝刷新未用） |
| 9 | 团队单 | gs.orderTeam.submitOrder | 鲜花 ×flowerNum | team-order-state.mjs:145 | 301 → 本地封顶 need-1 |
| 10 | 团队单付费续开 | gs.orderTeam.takeOrder{isCost:true} | 元宝 60/天 1 次 | team-order-runner-paid-renew.mjs:292 | 元宝不足 → 拒绝，不发 |
| 11 | 花架上架 | gs.flowerRack.sellOneKey{sellMap} | 花艺成品 ×12/架（转入货架） | flower-rack-state.mjs:207 | 凑不满一组不上架；301 → 清 0 跳过 |
| 12 | 花架收款 | gs.flowerRack.recvSellMoney{rackId} | 0，得金币 | :180 | 单架失败只跳过该架 |
| 13 | 升花等级 | gs.cultivate.upgrade{flowerId} | 花精华 22xxx ×N + 金币 ×M | flower-upgrade-line.mjs:60 | 精华或金币不足 → 一个请求都不发（候选过滤）；301 → 记错 + 5 分钟退避 |
| 14 | 材料商店买 | gs.shopCultivate.buy{shopId} | 金币 ×单价（2,500~16,000） | garden-material-shop-line.mjs:127 | 只买金币行；余额不足逐行跳过；每行每天 1 件 |
| 15 | 材料商店刷新 | gs.shopCultivate.refresh | 元宝（第 4 次起 2^n，上限 20） | material-shop-refresh.mjs | 默认关；且未实机确认「刷新是否丢弃未买商品」 |

当前自动化真正「必须持续供应」的只有 3 样：水滴（不浇水就不成熟）、花精华 + 金币（不升级就停在低产）。鲜花本身是净产出的（每轮收 2~5 朵、种下 1 朵），材料只被「培育」消耗，而培育没接线 ⇒ 材料当前其实是只进不出的死库存。

---

## 4. 断供风险（三个硬断点 + 三个次要漏点）

### 4.1 断供点一：水滴——把轮作规模锁在满种的约 1/4

日供给（可持续口径）：

| 来源 | 日量 | 依据 |
| --- | ---: | --- |
| 自然恢复 | 720 | c_item[7].restore=[[1,120000]]（1 滴/2 分钟）；代码默认上限 65，见 garden-state-shared.mjs:88 |
| 水车普通桶 | 约 300 | c_waterwheel：每日最多领 60 桶 × 每桶 3~7（均值 5） |
| 水车视频桶 | 约 180 | c_share[9].limit=6 × 水滴 30 |
| 挑水工 | 60 | c_gameCfg.$freeWaterNum=[7,30]、$freeWaterTime=[[11,14],[17,21]] |
| 福利宝箱 | 约 52 | 8 个/日 × 水滴 5~10（均值 6.5） |
| 签到/周活跃 | 约 16 | 60 日 760 ≈ 12.7/日；周活跃 20/周 ≈ 3/日 |
| 合计 | 约 1,330 | 未计一次性（花艺三线 3,970、等级礼包 200、成长之路 60、剧情 900） |

日需求：浇 1 块地 1 滴（实测 563→547 浇 16 块地；配置 $plantWaterCost=1）。

| 账号 | 土地 | 典型成熟 | 满种日需求 | 供给/需求 |
| --- | ---: | --- | ---: | --- |
| 主号 | 56 块 | 1,000s（16 分 40 秒） | 约 4,838 滴/日 | 约 27% |
| 9905 | 20 块 | 1,000s | 约 1,728 滴/日 | 约 77% |

⇒ 主号满 56 块地不可能长期维持，稳态只够约 13~15 块地连续轮作（1,330 ÷ 86.4 次/地/日 ≈ 15；按 600s 成熟则约 9 块）。
⇒ 存量还能撑多久：主号 619 滴 ÷ 56 滴/轮 ≈ 11 轮（约 3 小时）满种；之后水位跌破阈值 16，自动化按「水滴配额」缩小种植规模（getImmediateFillPlantBudget = floor(水滴/2)，automation-settings-readers.mjs:404-409）。
⇒ 这不是「材料见底」，而是收益天花板：水滴决定花 → 花决定订单/花艺/花架 → 金币。

风险等级：高。9905 实测 freeWaterReceive 0 次，等于这块免费额度完全没用；主号虽然水位 619，但那是一次性奖励堆出来的缓冲。

### 4.2 断供点二：花精华 + 金币——升级已经停住了

| 事实 | 数字 | 证据 |
| --- | ---: | --- |
| 单花 1→20 级总成本（23001） | 精华 40,300 + 金币 353,640 | c_flowerLvl 每级 lvlUpCost/gldCost 求和；20 级封顶无消耗 |
| 单级成本示例 | 13→14：精华 800 + 金币 28,800（23001）/ 648,000（23229） | c_flowerLvl[2300113]、[2322913] |
| 主号 74 种已培育花剩余总需求 | 金币 296,850,000 + 精华 2,905,120 | 按 garden-status.json.cultivatedInventorySorted 等级逐朵累加（10 级 2 朵 / 11 级 6 / 12 级 38 / 13 级 21 / 14 级 6 / 15 级 1） |
| 主号当前金币 | 28,203 | resources.goldCount |
| 9905 6 种已培育花剩余总需求 | 金币 5,319,480 + 精华 241,550（当前金币 68,006） | 同上 |
| 实测「卡住」证据 | 23006 升 5 级缺 22006，被服务端 301 连拒 13 次（每 5 分钟一次） | runtime/logs/2088000000000001/auto-plant-20261207-225256.log:6329 起 |
| 现在每轮升级 | flowerUpgrade upgradedCount=0 failedCount=0 | 12 个日志抽样（如 auto-plant-20261216-202122.log:2483）——不是失败，是候选全被「金币/精华不足」门槛挡掉（flower-upgrade-state.mjs:44-45） |

精华的来源只有两条：① 种该花时概率掉落（c_item[22001].desc=「种植白百合时概率获得」，掉率不在静态配置里，未取到数值）；② 主线任务共 9 个。没有任何商店卖精华（全 363 表只有 c_flowerLvl 的消耗行与 c_task_main 的 9 个奖励行）。

⇒ 升级不是「将来会卡」，是现在就卡在 12~13 级；每朵花再升一级要 800~1,200 精华 + 2.9~64.8 万金币，精华只能靠多收花慢慢攒。
⇒ 可估算的规模：主号 74 朵花全部升到 20 级需 2.97 亿金币，按花架满产的理想值（约 90 万金币/日，见 4.5）也要 300+ 天；所以「全满级」不是现实目标，现实目标是先保 2~3 个主种花升到 15 级左右（每朵约 6~8 万金币 + 2 千多精华）。

风险等级：高（已经在发生）。

### 4.3 断供点三：种子 + 培育——「种新花」这条路没接上

| 事实 | 数字 | 证据 |
| --- | ---: | --- |
| 花种总数 | 730（种子 730 个，1:1） | c_flower.seedId |
| 免费静态来源 | 等级 64 + 花坊 113 + 成就 12 + 签到 1 + 成长之路 1 + 活动 14 = 205 种 | c_lvl、c_shop_item_6、c_task_ach、c_sign、c_task_roadGrow、c_act* |
| 付费/抽奖来源 | 鲜花礼包 105、花礼目标 35、花灵通行证付费档 36、累充 7、抽奖池若干 | c_flowerGift、c_flowerGiftTarget、c_flowerPass.payReward、c_rchg* |
| 任何静态表都查不到来源 | 195 种（其中 62 种连 getWayText 都没有） | 全表扫描 |
| 主号现状 | 已培育 74 种 / 未培育 332 种 | garden-status.json |
| 未培育里「材料已齐、只差点培育」 | 159 种（缺口清单为 -） | uncultivatedInventorySorted[*].missingCultivationCost.costs.length===0 |
| 未培育里「缺材料」 | 107 种，缺口合计 9,392 件（杀虫剂 2,651 / 黄土 1,110 / 石灰粉 1,095 / 草木灰 1,045 / 苦楝剂 750 / 磷矿粉 640 / 硅藻土 640 / 园土 515 / 农家肥 350 / 烟叶水 340 / 弱光能量瓶 96 / 腐殖土 80 / 砂土 80） | 同上 missingCultivationCost |
| 把 332 种全部培育的材料总需求 | 47,559 件 | cultivationCost 求和 |
| 培育线自动化 | 0：work/ 只有 gs.cultivate.upgrade，没有 cultivate/recv | automation-game-contract.mjs:52、flower-upgrade-line.mjs:60 |

⇒ 「种新花」的断供不是材料不够，而是没人点「培育」：159 种材料齐全的花在仓库里躺着，永远不会进入「可种植」（cultivateMap lvl≥2），自动化也就永远只种那 74 种。
⇒ 种子本身有再生通道：收获同种花有 20%~40% 概率掉 1~3 个种子（c_flowerLvl.seedGets/seedWgt），所以已种花的种子会越攒越多；真正稀缺的是「没种过的新花种子」（195 种无静态来源 + 105 种只在付费礼包里）。

风险等级：中高（影响开图鉴、部分订单/花艺配方、花艺三线经验）。

### 4.4 漏点一：材料商店的两个具体故障

1. 9905 进不去：gs.shopCultivate.enter 连续返回 {"code":308}，购买 0 次（12-15/12-16 多次）。308 的语义未取到数值，依据：work/ 与文档里没有 308 的映射，需要人工在客户端确认（可能是等级/主线未开放）。
2. 刷新额度基本没用：每个号每天可免费刷 3 次、系统每 9,000s 自动刷 1 次，每次出 8 个新位；当前默认只买首轮，等于每天只拿 8 件材料，而把额度用满可达 8×(1+3+9.6) ≈ 109 件/日。代价是金币：按 63 个 SKU 均价 8,374 计算，一次刷新 8 件约 6.7 万金币，全量约 91 万金币/日。
3. 但刷新是否「丢弃未买商品」尚未实机确认（garden-material-shop-line.mjs:178-183 明确写着「B8 回滚：在实机确认刷新语义前不接进刷新判定」）⇒ 这是 P1 的前置验证项，不能直接开。

### 4.5 漏点二：花坊币与花瓶——花架金币收入的钥匙

| 事实 | 数字 | 证据 |
| --- | ---: | --- |
| 花坊种子 | 113 个，18~11,800 花坊币（中位 3,880），每个限购 1 | c_shop_item_6 行 10001~10103 |
| 花坊花瓶 | 33 个，450~600 花坊币 | c_shop_item_6 行 20001~20033 |
| 花坊币唯一稳定产出 | 顾客订单每单 cPrice[1002]=1 × order.num（1~3） | c_flowerArt.cPrice、customer-order-reward.mjs |
| 主号持有 | 花坊币 1,717 / 金币 28,203 / 元宝 429 | garden-status.json |
| 花架收益 | 419 金币/件（art 300804）×12 件/架 ×6 架 = 30,168/批；双倍金币时 60,336/批（48 分钟/批） | garden-status.json.flowerRack.targetArt；c_flowerRack.$sellNum=12/$sellTime=240 |
| 但花架默认不自动选花艺 | flowerRackAutoSelectTargetArt=false（fail-closed） | profile-settings-defaults.mjs:37 |

⇒ 花坊币既是「新种子」的钱，也是「花瓶」的钱；而它只能靠顾客订单。顾客订单 → 花坊币 → 种子/花瓶 → 花架金币 → 金币 → 材料/升级，这条链是自洽的，但它需要：①订单线跑得动 ②花架线打开自动选艺 ③花瓶够用。

### 4.6 漏点三：其他「领了就有」但没领到的

| 入口 | 现状 | 影响 |
| --- | --- | --- |
| 挑水工免费水 | 9905 实测 0 次 | 每天少 60 滴 |
| 等级奖励 claimLevelSysReward | 默认关；且登录包缺 taskTot.sysMap，开着也基本不发 | 少 64 个种子 + 12 个花瓶 + 每级 4 材料 + 水滴 |
| 成长之路节点 claimRoadGrowReward | 默认关 | 少 水滴 60 + 材料包（954×14/955×12/956×18） |
| 周活跃/成长宝箱 | 活跃度不够（60<100），0 次 | 少 元宝 70/周 + 水滴 20/周 + 种子 21282 |
| 居民订单里程碑 | 计数缺失（known:false），0 次 | 少 随机材料（15/30/45/60 单档） |
| 材料商店 | 9905 code 308 | 材料日供给 ≈ 0 |

### 4.7 「还能撑几天/几轮」总表

| 资源 | 现有存量（主号） | 单轮消耗 | 还能撑 | 说明 |
| --- | ---: | --- | --- | --- |
| 水滴 | 619 | 56/轮（56 块地） | 约 11 轮 ≈ 3 小时满种 | 之后按供给缩到约 13~15 块地稳态 |
| 金币 | 28,203 | 升级 2.9~64.8 万/级；材料 2,500~16,000/件 | 升 0~1 级或买 2~9 件材料 | 金币是「升级/买材料」的即时瓶颈 |
| 花精华 | 未取到数值（状态/日志都不含 bag[22xxx]） | 800~1,200/级（13 级） | 无法估算 | 需要一次只读探针把 $usrTot.data.bag 的 22xxx 打出来 |
| 培育材料 | 未取到具体库存（只有 107 种花标了缺口） | 4 件×40~80 | 材料缺口 9,392 件 | 若只靠材料商店 8 件/日 → 约 3 年；用满刷新额度（109 件/日）→ 约 86 天 |
| 花坊币 | 1,717 | 种子 18~11,800；花瓶 450~600 | 够买 1~2 个便宜种子或 3 个花瓶 | 需要靠顾客订单持续赚 |
| 种子 | 未取到具体库存（bag[21xxx] 从未出现在状态/日志） | 培育 1 个/花种 | 205 种有免费来源 | 已种花的种子靠 20%~40% 收获掉落自给 |

### 4.8 断了会卡住什么（按用户点名四件事归类）

| 断掉的资源 | 直接卡住 | 间接卡住 | 现在已经发生的证据 |
| --- | --- | --- | --- |
| 水滴 7 | 种植规模（只够约 13~15 块地）→ 收获量 | 订单（没花可交）、花架（没花材可做艺）、账号经验、花坊币 | 9905 挑水工 0 次；主号 619 滴只够 11 轮满种 |
| 花精华 22xxx | 花朵升级（12→13 级就要 800 精华） | 单位土地产出（cropGets/frequencys 上不去）、订单单价、花架件数 | `flowerUpgrade upgradedCount=0`；23006 缺 22006 被拒 13 次 |
| 金币 11 | 升级（13 级升 14 级 2.88 万~64.8 万/朵）、材料商店购买 | 花架解锁（3/4 号 2,000、5/6 号 10,000 金币） | 主号 28,203 金币，只够升 0~1 级 |
| 培育材料 14xx | **培育新花种**（每花 4 条 culCost） | 新品类种子用不上、花艺配方解锁不了、订单可交范围缩小 | 107 种花缺 9,392 件；159 种材料已齐但没人培育 |
| 种子 21xxx | 培育新花种 | 同上；且 195 种种子没有任何免费静态来源 | 主号未培育 332 种 |
| 花坊币 1002 | 花坊买种子（18~11,800）、买花瓶（450~600） | 花架可用配方（需要对应花瓶）、花艺三线经验 | 主号 1,717，只够 1~2 个便宜种子 |
| 花瓶 3xxx | 花架目标艺做不出来（300804 需要 3008） | 花架金币收入、花艺首次创作奖励 | `flowerRack.targetArt.have=0`、`canMakeEnough=false` |

### 4.9 §4.7 估算的口径与误差来源（别把它当精确预测）

- 成熟时间统一按 1,000s 估：主号实际种的花里多数 12~13 级 `cd` 约 700~1,300s，但 23001 这类低阶花只有 32~55s（`c_flowerLvl`），**混种时实际需求会显著更高**。
- cropGets 按 2~5、seedGets 按 1~3 取配置值，未计入服务端可能的额外加成/衰减。
- 未计入：经验保护拦截（会临时停收花）、网络/结算延迟、花架 48 分钟一批的结算错峰、多账号并行对同一队列的占用。
- 精华/种子的**实际库存无法从现有产物读到**，所以「还能升几级/培育几种」只能给配置上限，不能给账号实数（见 §7.2）。

---

## 5. 可持续补充策略

### 5.1 优先级（按「确定能拿到 / 成本 / 风险」排序，沿用 AGENTS §18.1）

| 优先级 | 做什么 | 为什么先做 | 预期收益 |
| --- | --- | --- | --- |
| P0-a | 查清 9905 的 code 308 并让材料商店能进；保住「按余额逐行买」的口径（已实现） | 材料是培育的唯一消耗品，现在 9905 是 0 供给 | 材料 8 件/日（首轮）→ 至少从 0 回到有 |
| P0-b | 修/打开等级奖励与成长之路节点（默认关 + 登录包字段缺失） | 64 个种子、12 个花瓶、每级 4 材料、水滴 60~200 | 一次补一大批「开新花」的种子 |
| P0-c | 排查挑水工 0 次领取；确认「需种花且水滴<16」的门槛是否永远不触发 | 每天 60 滴白送 | 水滴 +60/日（≈ 每天多 60 次种植） |
| P0-d | 把材料商店免费刷新（3 次/日）与自动刷新（9,000s）接上，先做只读实测确认刷新是否丢弃未买 | 材料日供给 8 → 约 109 件/日 | 培育材料从「3 年」量级压到「3 个月」 |
| P1-a | 接培育线：gs.cultivate.cultivate{flowerId} → 等 culTime → gs.cultivate.recv{flowerId} | 159 种材料已齐却永远不会被种；这是「种新花」的唯一入口 | 每周可开 1~7 个新花种（受 culTime 13h 与并发限制） |
| P1-b | 接花坊买种子/花瓶（c_shop_item_6） | 205 种免费种子里 113 种只能在这里买 | 用花坊币把种子池补齐 |
| P2-a | 升级策略从「能升就升」改成「只升主种花」（阈值：只升当前种植主力 2~3 种） | 精华/金币只够集中投 | 单位金币产出更高 |
| P2-b | 水滴按「高价值花优先」分配（sellRange 高 / 订单需要 / 升级目标花） | 水滴是硬上限，撒胡椒面等于浪费 | 同样水滴换更多金币 |
| P3 | 活动/公会商店/居民订单里程碑（依赖活动期、公会、计数修复） | 收益不稳定/前置多 | 补充，不作为主路径 |

### 5.2 触发阈值建议（库存低于 X 才买/才领）

| 资源 | 阈值建议 | 依据 |
| --- | --- | --- |
| 水滴 | 低于「本轮计划种植块数 × 2」才补水（现有逻辑 floor(水滴/2) 已是这个思路） | automation-settings-readers.mjs:404-409；浇水组要求整组水够 |
| 培育材料 | 按「下一个要培育的花」的 culCost 逐项判断，缺才买；不要囤全套 | 每花恰好 4 条材料，需求分散 |
| 花坊币 | 低于「最便宜的新种子价」（18~58）就不买贵的；优先 450~600 的花瓶 | 种子中位 3,880，买贵的会一次掏空 |
| 金币 | 保留「下一次升级要的金额」再加 10% 底仓，其余可买材料 | 升级是金币唯一「硬」用途 |
| 花精华 | 只在「该花精华 ≥ 下一级需求 且 金币 ≥ 下一级需求」时才发升级请求（现有实现已是这样） | flower-upgrade-state.mjs:44-45 |

### 5.3 与现有周期编排的衔接

现有编排（work/inspect-garden-dryrun.mjs）：奖励段（显式 12 步表 cycle-reward-steps.mjs:15）→ 订单段 → 花架/珍珠/材料商店/水车/挑水工（按模块间隔）→ 种植段。建议不新增「段」，而是在既有段里加步骤，避免打乱顺序依赖：

| 位置 | 加什么 | 为什么放这里 |
| --- | --- | --- |
| 奖励段（REWARD_STEP_ORDER） | levelReward 之后补「成长之路节点」；taskExtra 之后补「里程碑/活动」 | 等级奖励会抬成长积分，顺序不能颠倒（cycle-reward-steps.mjs:10-13 已写明） |
| 材料商店步骤 | 把「免费刷新次数」接进现有 getMaterialShopRefreshPlan，但必须先用只读探针验证刷新语义 | 刷新是「丢弃未买商品」的不可逆操作，代码里已标注待验证 |
| 水车/挑水工步骤之后 | 增加「水位预算」输出（当前值、本轮计划种植数、可持续块数），写进状态文档 | 让「水滴不够」从静默变成可见 |
| 种植段之前 | 用「目标花队列」替代「库存最少优先」：优先选 ①订单/花艺需要的花 ②升级目标花 ③seedWgt 高的花 | 水滴有限，种什么直接决定收益 |
| 培育段（新增，低频） | 独立模块、间隔 ≥30 分钟；每轮最多启动 1 个培育、最多领取 1 个完成 | 培育是长周期（13h），不需要每轮看 |
| 花坊段（新增，低频） | 每天 1~2 次，只在花坊币 ≥ 目标价时买 | 花坊币少，不能每轮试探 |

### 5.4 失败与冷却处理（沿用现有纪律，不新造）

- 先读账本再决定发不发：所有领取/购买前用服务端记录判断（free-giftbag.mjs:128、collection-state.mjs 等已如此）。
- 301（道具不足）按域分别处理：顾客单/花艺 → 本地清 0 跳过；团队单 → 封顶 need-1；升级 → 5 分钟退避。
- 确定性拒绝进冷却、未知错误按 10 分钟冷却（automation-settings-defaults.mjs:127-137）。
- 新增「培育/花坊」必须两阶段落盘：先写 pending 再发请求，崩溃宁可漏一次也不重发（flower-art-first-share-ledger.mjs 是现成模板）。
- 不要在「水滴不足」时反复试探水车/挑水工：现有逻辑是「需种花且水滴<阈值才领」，保持即可。

### 5.5 兜底与红线

- 付费项一律不做：不买充值礼包、不碰 c_rchg*、不用元宝刷新材料商店（默认上限 4 元宝的开关也要保留）。
- 抽奖不做：珍珠抽奖（100 珍珠/抽）、花灵盲盒（盲盒券只能买）都属负期望/付费。
- 不需要真人好友：好友分享线（c_frdSharePrefix）结构上做不了（PC 端分享发不出去），不要设计依赖它的玩法。
- 公会相关只作为「有公会才有」的可选项（主号有公会、9905 没有），不作为主路径。
- 拿不到的东西不估算：精华掉率、种子库存都不在配置/日志里，方案里不写「每天能攒多少精华」这种假数。

### 5.6 可观测性（建议新增的状态字段）

| 字段 | 用途 |
| --- | --- |
| materials.seedInventory[flowerId]（读 bag[21xxx]） | 现在完全没有种子库存口径，无法判断「还能培育几种」 |
| materials.eliteInventory[flowerId]（读 bag[22xxx]） | 升级卡在哪一级、缺多少精华 |
| materials.cultivationMaterialInventory[14xx] | 材料缺口清单目前只按「花」汇总，缺「按材料」的库存 |
| waterBudget.sustainableLandCount | 用水滴供给估算「可持续块数」，把隐性约束显性化 |
| flowerShopCoinPlan（种子/花瓶目标价与余额） | 花坊买什么、差多少 |

---

## 6. 「接口-来源-消耗-缺口-策略」对照表（本报告核心）

| 材料/资源 | 来源接口（iface） | 自动实现 | 消耗接口 | 缺口（证据） | 策略 |
| --- | --- | --- | --- | --- | --- |
| 种子 21xxx | c_lvl 等级奖励、c_shop_item_6 花坊、c_task_ach、c_sign、c_task_roadGrow、c_act*（共 205 种免费）；收获掉落 seedGets/seedWgt | 等级奖励默认关；花坊未接；收获掉落自动 | 培育（未接） | 195 种无任何静态来源；62 种连 getWayText 都没有 | P1 接培育 + 花坊；P0 打开等级奖励 |
| 鲜花 23xxx | 种植收获（gs.usrLand.harvest） | 已实现 | 种植 gs.usrLand.plant、顾客单花艺、居民/宫廷/团队单、花架 | 每轮净产出 +1~+4（cropGets 2~5 减种下 1） | 不需要「补」，需要「别浪费」：水滴配额内优先高价值花 |
| 花精华 22xxx | 种植该花的概率掉落（掉率未取到）；主线任务 9 个 | 收获自动 | 升级 gs.cultivate.upgrade | 单花满级 40,300；主号剩余 290.5 万；无商店 | 只升主种花 2~3 种；把「缺精华」写进状态页，别静默 0 候选 |
| 培育材料 14xx | c_shop_cultivate（金币，8 位/刷新）、c_lvl 等级、居民订单随机材料、签到、成长之路、活动、公会商店 c_shop_fml | 材料商店已实现（9905 308）；其余多为领取类 | 培育（未接） | 107 种花缺 9,392 件（杀虫剂 2,651 为最大头）；全 332 种需 47,559 件 | P0 修 308 + 用满刷新额度（8→109 件/日）；P1 接培育后才真正开始消耗 |
| 水滴 7 | 自然恢复 720/日、水车 300+180、挑水工 60、福利宝箱 52、签到/周活跃 | 水车/宝箱/签到已实现；挑水工 0 次 | 浇水 gs.usrLand.water | 满种 56 块需 4,838/日，供给约 1,330/日 | P0 修挑水工 + 按水位配额缩种；P2 高价值花优先 |
| 金币 11 | 主线、签到、花架收款、订单、福利宝箱、成长之路 | 花架/订单/宝箱已实现 | 升级、材料商店、解锁花架 | 升级单级 2.9~64.8 万；材料全买 91 万/日 | 金币先保「下一级升级」，余量买材料；花架线打开自动选艺才有量 |
| 花坊币 1002 | 顾客订单（1~3/单） | 订单线已实现 | 花坊种子/花瓶、VIP 店水滴（50/120 币，限 6） | 113 种子全买 482,424；主号 1,717 | 优先买最便宜的新种子 + 450~600 的花瓶 |
| 花瓶 3xxx | c_lvl（12 个）、花坊（33 个）、花坊悬赏、活动、卡册 | 等级奖励默认关 | 花艺配方（是否按件扣未验证） | 主号花架目标艺 300804 需要 3008，have:0 | P1 花坊买；花架自动选艺先从「已有花瓶」的配方里挑 |
| 珍珠 1006 | 珍珠采集、分享 | 采集已实现 | 抽奖/秘宝（不做） | 主号 2,026 | 只作为已有存量，不做抽奖 |

---

## 7. 风险与前置条件

### 7.1 必须先实机确认的 4 个假设（否则方案数字会偏）

| # | 假设 | 现状 | 怎么验（只读） |
| ---: | --- | --- | --- |
| 1 | 种植扣的是「种子 21xxx」还是「花 23xxx」 | 代码按 bag[花id]（garden-state.mjs:158）判定；客户端种植弹窗也按 getItemNum(flowerId) 计数（game.js @1682239）。但配置里 21001 明确叫「白百合种子」 | 用一次只读探针把 $usrTot.data.bag 里 21001/23001 各打印一次，再做一次种植前后对比（只读账本，不跑玩法） |
| 2 | 培育消耗什么 | 客户端培育面板只显示 4 个 culCost 材料位（game.js @2427683），协议只传 {flowerId}；种子是否同时被扣未取到数值 | 同 1，看 bag[21xxx] 在 cultivate 前后的变化 |
| 3 | 花精华掉率 | 静态表只有 seedGets/seedWgt（种子），没有精华权重 | 连续收获 N 次前后对比 bag[22xxx]，估算出率 |
| 4 | 花瓶是否按件消耗 | 花架路径标 stockRequired:false；顾客单选花瓶时要求 haveVase>=missingArt；主号目标艺需要 3008 但 have:0 | 对比一次 makeFlowerArt 前后 bag[3008] |

### 7.2 数据缺口

- 种子/精华库存从来没有被记录过：garden-status.json 只暴露 6 种资源（珍珠/花坊币/绸缎/建材/元宝/金币）+ 水滴，没有 bag[21xxx]、bag[22xxx]。所以「还能种几次/升几级」目前只能按配置算上限，不能按账号算实际。
- c_drop（掉率表）是孤立表：全 363 表无人引用、代码 0 引用，不能用来算「每次领奖掉多少」。
- 材料商店刷新语义（是否丢弃未买）、code 308 的语义、团队订单实机行为，都还没有验证记录。

### 7.3 请求纪律（本方案所有新动作都必须遵守）

- 每个入口先读服务端账本判断「能不能领/买」，已领/买过 → 不发。
- 当日额度用完就停，不做每轮重试。
- 新动作一律「先落盘 pending 再发请求」，崩溃后宁可漏一次不重发。
- 单轮上限 + 失败冷却（沿用现有 10 分钟常量）。
- 不遍历历史：等级奖励不补历史等级、花坊不扫全 113 个种子、培育不做「一键全培育」。
- 实机验证只碰 9905，请求间隔 ≥3 秒，只跑 once 不跑 loop。

---

## 8. 建议实施顺序（分批，每批可独立验收）

| 批次 | 内容 | 前置 | 验收口径（只读即可验的部分） |
| --- | --- | --- | --- |
| M0 | 只读探针：把 bag[21xxx]/bag[22xxx]/bag[14xx]/bag[3xxx] 打进状态文档 | 无 | 状态 JSON 里能看到这 4 类库存 |
| M1 | 修 9905 材料商店 308；挑水工 0 次根因；等级奖励/成长之路开关与登录包字段 | M0 | 9905 一轮能买到材料 ≥1 件；freeWater 有到账；等级奖励有到账 |
| M2 | 材料商店免费刷新（先只读验证语义，再接线） | M1 | 单日材料件数从 8 升到 ≥30（先保守只接免费 3 次） |
| M3 | 培育线（cultivate + recv），单轮 1 启 1 收、两阶段落盘 | M0（要库存口径） | 9905 能开 1 个 13 小时培育并在完成后领到；未培育数减少 |
| M4 | 花坊买种子/花瓶（按阈值 + 预算） | M1 | 花坊币余额下降、种子/花瓶库存上升、getWayText 覆盖的花种数增加 |
| M5 | 水滴预算与水车/挑水工/宝箱的联调；状态页显示「可持续块数」 | M1 | 状态页出现上限约束说明；不再出现「有地没种」而无提示 |
| M6 | 升级策略改成「主种花优先」（阈值化） | M0 | 升级动作有目标花列表；不再静默 0 候选 |

> 每批都必须走现有门禁：npm run typecheck → node --check → 目标测试 → 只读实机（9905 once）。

---

## 9. 附录：证据索引

静态配置（899f0/g-data.899f0.text，经 flower-level-config.mjs 解码）：

- c_item：1/7/11/1001/1002/1003/1006/1038/1223/1401~1437/21001/22001/23001/3008/951~957
- c_flower：seedId/eliteId/culCost/culTime/vaseCfg；meta $culMinusItem=[1038,5000]、$growItem=1001、$sellGld=4500
- c_flowerLvl / c_flowerLvlCfg：cropGets/frequencys/left/seedGets/seedWgt/cd/gldCost/lvlUpCost（每花 20 级，1~15,000 精华 / 0~2,250,000 金币）
- c_shop_cultivate：63 个 SKU + meta $frTimes=3/$autoRefreshCd=9000/$frResults=[[1,8]]
- c_shop_item_6：花坊 113 种子（18~11,800）+ 33 花瓶（450~600），tLimit=[1]
- c_waterwheel：$bucketGetMax=60/$bucketExistMax=8/$bucketCreateCd=30/$bucketWaterNum=3~7
- c_gameCfg：$initWater=65/$waterRestoreTime=120/$plantWaterCost=1/$freeWaterNum=[7,30]/$freeWaterTime=[[11,14],[17,21]]
- c_benefitBox：$boxCd=3600/$boxMax=8，水滴 5~10（行 16~21）
- c_share：[9] limit 6、[13] limit 3、[8] limit 20、[11] limit 999
- c_lvl：65 级，64 个种子 + 12 个花瓶 + 每级 4 材料；c_flowerVase 129 个花瓶
- c_task_week：元宝 70 / 水滴 20 / 花坊币 30；c_task_roadGrow：水滴 60 + 材料包 + 种子 21282
- c_flowerArt：1,723 条配方（1 瓶 + 3 花）；sPrice 131~1,720 金币；cPrice 含 [1002,1]

代码：

- 种植/浇水/收获：garden-land-plant-line.mjs:120,124,594,777,803；garden-plant-fill.mjs:31-45；garden-plant-context.mjs:104-138
- 库存口径：garden-state.mjs:151-179（bag[flowerId]）、garden-state-shared.mjs:64-91（ITEM_IDS、水滴常量）
- 升级：flower-upgrade-line.mjs:60、flower-upgrade-state.mjs:35-56、flower-level-config.mjs:320-356
- 材料商店：garden-material-shop-line.mjs:102-215、material-shop-state.mjs:17-191、material-shop-config.mjs:139-174
- 培育缺料展示（唯一用到 culCost 的地方）：flower-source-state.mjs:116-133
- 奖励段顺序：cycle-reward-steps.mjs:15-28
- 开关默认值：work/system/profile-settings-defaults.mjs:11-112；work/automation-settings-defaults.mjs:25,101-115
- 水滴预算：automation-settings-readers.mjs:404-409

运行产物：

- runtime/status/2088000000000002/garden-status.json：resources（水滴 619/珍珠 2026/花坊币 1717/金币 28203/元宝 429）、cultivatedInventorySorted（74 朵）、uncultivatedInventorySorted（332 朵，含缺口清单）、flowerRack.targetArt（419 金币/件）
- runtime/status/2088000000000001/garden-status.json：土地 20、水滴 530、花坊币 155、珍珠 3000、6 朵已培育
- runtime/logs/2088000000000001/auto-plant-20261216-204836.log:462/508/569：种 20 块地水温不变、浇 16+4 块地 563→543
- runtime/logs/2088000000000001/auto-plant-20261216-202122.log：materialShopHandleError code 308、flowerUpgrade upgradedCount=0
- runtime/logs/2088000000000001/auto-plant-20261207-225256.log:6329 起：升级缺精华被 301 连拒 13 次

交接说明：本文只做方案，不改任何代码。下一步按 §8 的 M0/M1 先做只读探针与两处修复，再评估 M3 培育线的接线成本。
