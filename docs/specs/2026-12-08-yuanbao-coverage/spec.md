# 氪金道具全来源盘点 × 自动化覆盖三态（只读）

Status: Draft
日期: 2026-12-08
执行: 子代理 yuanbao-coverage（只读侦察；未修改任何业务代码）
范围: 激活版静态配置全表 + `work/**/*.mjs` 里的领取接线 + 账号设置默认值
配置口径: `findLatestStaticConfigPath({rootDir})` 实际解析结果 = `runtime/game-data/versions/fe15e/g-data.fe15e.text`（**实解，非估算**），共 **270 张表**，逐表用 `decodeConfigRows` 解码
约束: 严格只读。未改 `work/`、未 git、未启停进程、未跑 once、未接触 43722 控制台。

> 风险提醒（沿用 `docs/specs/2026-12-08-default-skip-audit/spec.md` 第 9-10 行）：本文件所有"能领"只说明**协议/配置层可领**。凡是需要"看视频/看广告"才能拿的入口，绕过广告违反平台规则与用户协议，账号可能被风控或封禁 —— **必须保持默认关，只做提醒，不做自动领取**。

---

## 0. 结论摘要

| 问题 | 结论 |
| --- | --- |
| 氪金道具 id 是什么 | **元宝 = 1**、**珍珠 = 1006**（`c_item#1.name="元宝"`、`c_item#1006.name="珍珠"`，实解确认；用户日志里的 1006 正确） |
| 全来源多少 | **73 张表 / 1585 个（表,行）组合**的奖励字段里含元宝或珍珠；字段级命中 1900 处（元宝 1898 / 珍珠 2，另有 1 处三元组字段 `c_actSpool#-1.$boxRwd` 含珍珠 300/10000 未计入） |
| 自动化已领 | **3 条**（主线任务 `gs.taskMain.recv`、福利宝箱 `gs.benefitBox.draw`、视频单 `gs.usr.share(5/19/34)`）；珍珠侧 `gs.pearlPlace.recvOneKey` 已实现但被默认设置卡死 |
| 自动化未实现 | **约 30 条来源**（签到、周活跃、成长任务、等级奖励、花艺师等级、**邮件全部**、公会宝箱、好友分享、邀请任务、系统赠送、活动/抽奖类全部） |
| 自动化默认关 | **9 条**（7 个看视频奖励入口 + 视频单外的 share 集合 + 珍珠雇佣保留数） |
| 最大单笔风险 | **邮件领取完全没有实现**（`gs.mail.*` 在 `work/` 里 0 命中）—— `c_mail` 298 个模板里明确有"版本更新补偿""活动奖励遗漏补发""冲榜活动奖励""限时奖励""${name}奖励（遗漏未领补发）"，单封元宝 5~6000 |
| 最该先补的 | ① 签到 ② 邮件 ③ 周活跃 ④ 花艺师等级 ⑤ 成长任务 ⑥ 等级奖励(已登记契约未实现) ⑦ 系统赠送一次性 ⑧ 公会宝箱 ⑨ 好友分享 ⑩ 抽奖免费次数 |
| 用户诉求能否满足 | **能，但不能"一点不少"**：① 广告型入口按合规必须保持默认关（只能提醒）；② 邀请任务类需要真实好友，客观上不可自动化；③ 活动/抽奖类依赖服务器活动期，只读阶段无法确认是否开启 |

---

## 1. 口径与方法

### 1.1 配置实解（可复现）

| 步骤 | 实现 | 证据 |
| --- | --- | --- |
| 定位激活版配置 | `findLatestStaticConfigPath` | `work/static-config-path.mjs:117-127` |
| 解码表名 | 表名本身也用 `table.a` 做 XOR 加密，需 `decryptCharCodes` | `work/flower-level-config.mjs:90-110` |
| 解码行 | `decodeConfigRows(table, tableName)` | `work/flower-level-config.mjs:150-198` |
| 找表 | `findConfigTable` / `findTable` | `work/flower-level-config.mjs:112-121` |

本次实解产物（临时脚本，全部在 `runtime/tmp/yuanbao-coverage/`）：

- `lib.mjs` —— 加载配置、解码 270 张表
- `probe7.mjs` —— 奖励字段 × 元宝/珍珠 全表扫描 → `reward-scan.json`
- `probe-key*.mjs` —— 逐表整行转储 → `key-tables*.txt.json`
- `probe-map.mjs` —— 客户端 772 个 `gs.*` 名字与配置表名的邻近配对 → `rpc-table-map.json`

**奖励字段判定规则**（避免把"花费"当"奖励"）：

- 命中：字段名含 `rwd / reward / award / prize / items / gain / box / pool / jump / freeReward / payReward / supplementReward / rwds / rwdShow` 等
- 排除：字段名含 `cost / price / deduct / consum / rchg / refreshCost / drawCost / unlockCost / boxNeed / boxCostId`
- 人工剔除的假阳性（**已逐行核对，不是奖励**）：
  - `jumpStep` / `jumpQuick`（`c_task_main#10001`、`c_task_type`、`c_itemJump`）—— UI 跳转步骤 id
  - `$progress` / `$progressInk`（`c_actFlowerGuard#-1`、`c_deck#-1`）—— 进度条度量单位
  - `$frResults` / `$nrResults`（`c_shop#5`、`c_shop_cultivate`）—— 刷新结果权重
  - `$items2Create` / `$items2ChgName2` / `$items2ClearJoinCd`（`c_fml#-1`）—— **公会创建/改名/清 CD 的元宝花费**
  - `c_item#7.restore=[[1,120000]]` —— 水滴用元宝补价
  - `c_flowerElvesBookDraw#-1.$refresh=[1,10]` —— 刷新花费

### 1.2 氪金道具 id 判定

| id | 名称 | type | 依据 | 是否氪金 |
| --- | --- | --- | --- | --- |
| **1** | **元宝** | 0 | `c_item#1`；`c_shop_item_5#10003.costs=[[1,48]]`；`c_pearl#2.cost=[1,50]` | **是（主货币）** |
| **1006** | **珍珠** | 1 | `c_item#1006`；`c_pearlDraw#-1.$drawCost=[1006,100]`；`c_shop_item_5` 无珍珠价 → 珍珠主要靠采集 | **是（次货币，可由元宝间接买：`c_pearl#2.cost=[1,50]` / `c_pearl#3.cost=[1,200]`）** |
| 7 / 1001 / 1002 / 1003 / 1004 / 1223 / 1106 / 957 | 水滴 / 加速卡 / 花坊币 / 雇佣书 / 护身符 / 头像框券 / 绸缎 / 随机土壤 | — | `c_item` | 否（只靠产出，商店里只能用别的货币买） |
| 其它可在商店/充值买到的道具 | `c_shop_item_4`（`type=3` 行用元宝：`[[1003,5]] costs=[[1,25]]`）、`c_shop_item_1/17/18`、`c_giftBag`、`c_rchg`、`c_lvlGift`、各 `*Pass.payReward` | — | 见 §2.9/§2.10 | 是，但本文件只在"该道具出现在**白送**奖励里"时单独列出（数量级远小于元宝/珍珠） |

> 结论：**元宝(1) + 珍珠(1006) 就是本任务 99% 的收益所在**。其它"氪金可购道具"里，白送的核心只有 加速卡(1001)、雇佣书(1003)、水滴(7)、花坊币(1002)、随机土壤(957)，它们价值远低于元宝，本文件只在相关表里顺带标注。

### 1.3 三态判定标准

| 三态 | 判定标准 |
| --- | --- |
| **已领** | `work/*.mjs`（非测试）里存在对应的 `gs.*` 调用，且默认开关为开，且状态机有条件判定（不是无条件盲发） |
| **未实现** | `work/` 里对应 `gs.*` **0 命中**（或只在 `*.test.mjs` / 只在 `automation-game-contract.mjs` 登记但无调用点） |
| **默认关** | 已实现，但被 `work/system/profile-store.mjs:29-58` 的账号设置或 `process.env.AUTO_*` 默认值挡住（"必须显式开"） |

---

## 2. 全来源总表（按类别，共 73 张表 / 1585 行）

> 元宝合计 = 该表奖励字段里 `[1,n]` 的 n 之和（同一行多字段会重复计数，仅作量级参考）。
> "领取接口"列：**✅=客户端邻近证据已核对**；**≈=按 namespace 语义推断，未逐一核对客户端调用点**；**?=完全未验证**。

### 2.1 签到类（纯白送，零成本）—— **全部未实现**

| 表 | 行数 | 元宝 | 触发方式 | 领取接口 | 自动化 | 备注 |
| --- | --- | --- | --- | --- | --- | --- |
| `c_sign` | 20 行 `rewards=[[1,20]]` | **400**/60 天周期 | 每日签到（`c_sign#-1.$circleDays=30`、`$newEndDay=30`、`$circleEndDay=60`） | ≈`gs.sign.sign` | **未实现**（`gs.sign.` 在 work/ 0 命中） | 第 2/6/8/12/14/18/20/24/26/30/32/36/38/42/44/48/50/54/56/60 天各给元宝 20 |
| `c_sign#-1.$gradeReward` | 1 | **100**（`$grade=[7,14,21,28]` 第 28 天档） | 累计签到 7/14/21/28 天 | ≈`gs.sign.recvGradeRwd` | **未实现** | 全表：7→水滴60、14→花坊币100、21→加速卡100、28→**元宝100** |
| `c_sign#2/#5.rewards_seven` | 2 | **288**（`#5`=元宝188 + `#2`=元宝20×5 的一次性档） | 七日签到活动（`$sevenDayOpen=270001`） | ≈`gs.sign.sign_seven` | **未实现** | 需活动开启 |
| `c_signReward` + `c_signType` | 4 行（id 11/31/61/71） | **200**（元宝 50 ×4 个签到渠道类型） | 渠道首签（`c_signType` type 2/4/7/8 的 `firstrewardId`） | ≈`gs.signType.recv` | **未实现** | `c_signReward#11/31/61/71.reward=[[1,50]]` |

**小计：签到类首周期元宝 ≈ 400+100+200 = 700（另有 288 活动档）**。

### 2.2 活跃度 / 周任务 / 每日任务

| 表 | 行数 | 元宝 | 触发方式 | 领取接口 | 自动化 | 备注 |
| --- | --- | --- | --- | --- | --- | --- |
| `c_task_week` | 5 行 | **70 / 周**（10+10+15+15+20） | 周活跃度 | ✅`gs.taskWeek.recv`（客户端邻近证据） | **未实现**（`taskWeek` 在 work/ 0 命中） | `c_task_week#30260001-30260005` |
| `c_task_dly` | 11 行任务 + `$boxes`/`$boxes2` | **0 元宝**（只给经验/金币） | 每日任务 | ✅`gs.taskDly.recv` | **已领** | 已证实 `c_task_dly` 奖励全是 `[2,exp]`+`[11,gld]` |
| `c_task_dly.$boxes` | `[[30,951],[60,952],[100,953]]` | **0 元宝**（951/952/953 = 金币+加速卡 / 金币+花坊币 / 金币+雇佣书） | 活跃分 30/60/100 | ✅`gs.taskDly.recvBox` | **已领** | 与默认关审计 §2 #12 一致：**不是元宝来源** |
| `c_task_dly.$boxes2` | `[[60,1024]]` | **0 元宝**（一星卡包） | 活跃分 60 | ≈`gs.taskDly.recvBox` | 未读取 | 与默认关审计 #40 同一议题，**非元宝来源** |

### 2.3 成长任务 / 成就 / 邀请 / 游戏俱乐部

| 表 | 行数 | 元宝 | 触发方式 | 领取接口 | 自动化 | 备注 |
| --- | --- | --- | --- | --- | --- | --- |
| `c_task_sys` | **173 行** | **865**（每行 `rewards=[[1,5],[2,exp]]`，173×5=865） | 成长任务（分类/分组） | ✅`gs.taskSys.recv{taskId}` / `gs.taskSys.recvOneKey{classify,grpId}` | **未实现**（work/ 只有 contract 注释，无调用点） | `c_task_sys#10001.rewards=[[1,5],[2,1]]` |
| `c_task_sys_lvl` | **6 行** | **660**（1/4/5/10/11/17 级 = 10/20/30/100/200/300） | 角色等级到达 | ✅`gs.taskSys.recvLvlRwd{classify,lvl}` → `work/automation-game-contract.mjs:104-106` **契约已登记** | **未实现（已登记契约无动作）** | 10 级档可达（`$maxLvl=10` 截断，11/17 档 200/300 客户端不可达 → 实际可得 160） |
| `c_task_roadGrow` | 16 行 | **160**（16×元宝10） | 成长之路节点 | ✅`gs.roadGrow.recv{id}` + `gs.roadGrow.recvBox{idx}` → `contract:107-110` **已登记** | **未实现（已登记契约无动作）** | 见 `level-paid-reward/spec.md:234`：6/12 级各 10 元宝 |
| `c_task_inv` | 21 行 | **14700**（`rewards_pro`，含元宝） | 邀请任务（`$rchgIds`/`deduct` → 需真实被邀请人） | ≈`gs.taskInv.recv` / `recvOneKey` | **未实现** | **客观上难自动化**（需真实好友绑定） |
| `c_task_gameClub` | 3 行 | **30** | 游戏俱乐部任务 | ≈`gs.gameClub.recvTaskRwd` | **未实现** | 需 SDK 渠道 |
| `c_task_ach` | 18 行（`rewards` 无元宝） | **0** | 成就 | `gs.taskAch.recv` / `recvOneKey` | 未实现（但非元宝来源） | — |
| `c_task_sys_gift` | 17 行 | 18600 / 139900 | 元宝**购买**成长礼包 | `gs.taskSys.giftBuy` | — | **付费，不做** |

### 2.4 主线任务 / 剧情 / 花艺师等级

| 表 | 行数 | 元宝 | 触发方式 | 领取接口 | 自动化 | 备注 |
| --- | --- | --- | --- | --- | --- | --- |
| `c_task_main` | **40 行** | **1000**（`#290001.rewards=[[1,50]]` 等） | 主线任务 | ✅`gs.taskMain.recv`（`AUTO_SUBMIT_MAIN_TASKS` 默认开，`inspect-garden-dryrun.mjs:8517`） | **已领** | 另有 67 行 `jumpStep` 是假阳性 |
| `c_storyMainChapter` | **30 行** | **300**（每 2 章 10 元宝，id 1/7/11/…/147） | 主线章节通关 | ? （客户端只用它做展示：`game.js@428306` `logic_storyUnlock` 只读 `sectionId`；`reward` 疑服务器直发） | **未实现/疑直发** | 见 §6 未验证项 |
| `c_flowerCollect` | **156 行** | **7110**（`[[1,10],[1001,10]]` → 随等级递增到 60） | 花艺师等级（`c_flowerCollect.lvl`） | ≈`gs.collectRwd.recv`（客户端邻近证据：`c_flowerCollect` ↔ `gs.collectRwd.recv`） | **未实现** | `c_flowerCollect#110001.rewards=[[7002,1],[1,10],[1001,10]]` |

### 2.5 宝箱 / 抽奖 / 转盘（含每日免费次数）

| 表 | 行数 | 元宝/珍珠 | 触发方式 | 领取接口 | 自动化 | 备注 |
| --- | --- | --- | --- | --- | --- | --- |
| `c_benefitBox` | 11 行 | **元宝 2~12**（加权：type2 池 wgt=1450，均值 ≈3.37/箱；另 type1 池含元宝12与花坊币6） | 福利宝箱，`$boxMax=8`，`$boxCd=3600` | ✅`gs.benefitBox.draw`（`work/benefit-box-state.mjs:17`；`inspect-garden-dryrun.mjs:8770` `AUTO_BENEFIT_BOX` 默认开） | **已领（实机 18 次 0 失败）** | `c_benefitBox#1.items=[1,12]` … `#11.items=[1,2]` |
| `c_benefitBox` 元宝期望值精算 | — | — | — | — | — | type1/type2 的抽取概率在服务端，**配置里没有** → 期望值**未验证**（旧审计写 0.50/箱，无法复算） |
| `c_pearlDraw` | 3 行 | **元宝 188/88/10**（产出）；成本 `$drawCost=[1006,100]` = **100 珍珠/抽** | 珍珠秘宝抽奖 | `gs.pearl.draw`（**只在 `*.test.mjs` 出现**，无生产调用点） | **未实现** | `c_pearlDraw#1.items=[1,188]`、`#2=[1,88]`、`#21=[1,10]` |
| `c_actSpool.$boxRwd` | 1 行三元组 | **元宝 20/1000 + 珍珠 300/10000** | 活动进度宝箱（`$boxNeed=[1,1]`） | ≈`gs.actSpool.openBox` | **未实现** | 三元组格式 `[itemId, 门槛, 奖励数]`：`[[1,100,20],[1,5,1000],[1006,100,300],[1006,5,10000]]` —— **这是全表里单笔珍珠最大的白送来源** |
| `c_deckBook` / `c_deckTerm` / `c_deckBookBh` | 6 / 4 / 1 行 | **元宝 900 / 6000 / 300** | 卡牌收集（活动） | ≈`gs.actCardCollect.*`（`game.js` 邻近证据：`c_deckBook` ↔ `actCardCollect.recvCardAlbumReward/recvCollectReward`） | **未实现** | 需活动开启 |
| `c_shop_giftbag#1` | 1 行 | **元宝 5/6/7/8（当日第 n 次），`dLimit=["4"]`、`cd=7200` → 20~32/日** | 商城免费元宝礼包 | ✅`gs.usr.share{shareId:8, ext:{opType:1, id:1}}` | **默认关**（`claimShopGiftbagYuanbaoVideo:false`，`profile-store.mjs:51`） | **看广告型** → 必须保持默认关（见 §4.1） |
| `c_pearlEvent` | 4 行 | 珍珠 3~10/事件（`pearlRwd`，`$pearlId=1006`） | 珍珠采集结算 | ✅`gs.pearlPlace.recv{placeId}` / `recvOneKey` | **已实现但默认卡死** | 见 §2.6 |

### 2.6 珍珠专项（**用户"珍珠不能少领"的主战场**）

| 表 / 字段 | 数值 | 触发方式 | 领取接口 | 自动化 | 三态说明 |
| --- | --- | --- | --- | --- | --- |
| `c_pearlEvent.pearlRwd` | 3~10 珍珠/采集事件（wgt 1800/4700/3000/500） | 采集中，雇佣玩家劳作 | ✅`gs.pearlPlace.recv` / `recvOneKey`（`work/pearl-state.mjs:17-18`） | 已实现 | — |
| `c_pearl.$manyNum=100` / `$hireTime=7200` / `$gatherCd=180` | **≈4000 珍珠/次雇佣** | 雇佣书雇佣 | `gs.pearlPlace.hire` | **默认关** | `pearlHireItemReserveCount: 100`（`work/system/profile-store.mjs:43`、`inspect-garden-dryrun.mjs:13252`）→ 雇佣书要 >100 张才雇佣，而日入仅 2 张（`c_pearl.$dailyFree=[1003,2]`）→ **实际长期 0 雇佣 = 珍珠长期 0 收入** |
| `c_pearl.$dailyFree=[1003,2]` | 雇佣书 ×2/日 | 每日免费 | ✅`gs.pearl.recvDailyFree`（`pearl-state.mjs:12`） | 已领 | — |
| `c_share#10.award=[[1006,500]]` | **珍珠 500 × limit 2 = 1000/日** | 看视频 | ✅`gs.usr.share{shareId:10}` | **默认关** | `claimPearlVideoReward:false`（`profile-store.mjs:54`）+ `c_open.share_Pearl.cnd=[["$mainTask","880001"]]` 主线前置 |
| `c_frdSharePrefix.$rwd` | **珍珠 200 / 500**（另有 加速卡10/20、花坊币10/20、雇佣书1、护身符1、随机药剂1/2、随机肥料1/2、随机土壤1/2、随机培育材料1/2） | 好友分享前缀奖励 | ≈`gs.frdShare.recvShareRwd` / `recvSelfRwd` / `recvBoxRwd` | **未实现** | `c_frdSharePrefix#-1.$rwd=[[1001,10],…,[1006,200],[1006,500]]` |
| `c_pearlDraw.$drawCost=[1006,100]` | 珍珠 **-100/抽** | 抽奖**花费** | — | — | 是花费不是来源（列在此处防止误判为奖励） |
| `c_actSpool.$boxRwd` | **珍珠 300 / 10000** | 活动进度宝箱 | ≈`gs.actSpool.openBox` | **未实现** | 活动型 |

> **珍珠侧最重要结论**：珍珠在配置里几乎没有"日常白送"，主要靠**采集**。而采集被 `pearlHireItemReserveCount=100` 卡死 → **用户"珍珠一点都不能少领"的第一优先级是把该默认值降到 0~10，而不是新增领取接口**。

### 2.7 邮件 / 补偿 / 兑换（**最高价值漏领点**）

| 表 / 字段 | 行数 | 元宝 | 触发方式 | 领取接口 | 自动化 | 备注 |
| --- | --- | --- | --- | --- | --- | --- |
| `c_mail` | 298 | 1 行 `#-1.$reward=[[1,50],[1001,50],[11,3000]]`（模板），实际附件由服务端按 `c_rwd.mail` 决定 | 系统邮件 | ✅`gs.mail.getList` → `gs.mail.pick` / `pickOneKey`（客户端邻近证据：`c_mail` ↔ 全部 7 个 `gs.mail.*`） | **未实现（`gs.mail` 在 work/ 0 命中）** | — |
| `c_rwd`（`mail` 字段 ≠ null 的 40+ 行） | 178 行中 69 行含元宝，合计 **29893** | 单笔 5~6000 | 活动遗漏补发 / 排行榜 / 版本补偿 | 同上（走邮件附件） | **未实现** | `c_rwd#257.items=[[1,3000],[1002,5000],[11,400000]]`、`#258=[[1,6000],[1001,10000],[11,500000]]` |
| `c_rwd`（`triggerByClient=1` 且含元宝的 7 行） | 7 | **304**（#1=2、#2=100、#3=2、#5=50、#6=50、#7=50、#8=50） | 客户端主动领（非邮件） | ≈`gs.rwd.recv`（`gs.rwd.setCanRecv` 控制红点） | **未实现** | `c_rwd#2.items=[[1,100]]`；`#57/#58` 虽 `triggerByClient=1` 但只给 `[[1223,5]]`（无元宝） |
| `c_mail` 关键模板（**决定"赔偿邮件"是不是元宝来源**） | — | — | — | — | — | `#3 $version_update`=**版本更新补偿**；`#30 $com_dayRwds`=**"您遗漏了 N 天奖励未领取，本次帮您领取了以下奖励"**；`#50 $act_forget`=**活动奖励遗漏补发**；`#51/#52/#53`=活动排行榜/个人/公会奖励；`#54/#55`=冲榜活动奖励（`hours=720`）；`#56 act_limit_forget`=**限时奖励遗漏补发**（`hours=168`） |
| `c_reserve` | 5 行 | **729**（66/99/188/188/188） | 预约奖励（`$first`/`$max`/`mail`） | ≈`gs.reserve.checkRwd`（客户端邻近证据：`c_reserve` ↔ `gs.reserve.checkRwd`） | **未实现** | `c_reserve#3.reward=[[1,188],[7,100],[1003,20],[1004,10],[11,30000]]` |
| `c_msgPush` | 1 行 `#-1.$reward=[1,100]` | **100** | 推送订阅奖励 | ≈`gs.misc.recvMsgPushRwd` | **未实现** | 需 SDK 推送 |
| `c_rchg_*` 系列 | — | — | 充值 | `gs.rchgDay.receive` / `gs.rchgCard.recv` / `gs.rchgSum.recv` | — | **付费，不做**（但 `c_rchgDays` 42 行合计 9616 元宝是"每日充值"返利，属付费） |

### 2.8 公会（fml）

| 表 / 字段 | 行数 | 元宝 | 触发方式 | 领取接口 | 自动化 | 备注 |
| --- | --- | --- | --- | --- | --- | --- |
| `c_fmlBld#1.rwds` | 1 | **10/日**（`limit=1`） + 公会币20 + 财富20 | 公会建设"看广告捐献" | ≈`gs.usr.share{shareId:14, ext:{opType:1,id:1}}` | **默认关 + 参数缺失** | `claimGuildVideoReward:false`；且 `work/video-reward.mjs` 构造 ext 时**不带 id**（见 `video-reward-audit/spec.md:107,216`） |
| `c_fmlBld#3.items=[[1,10]]` | 1 | 10 | 公会建设（非广告路径） | `gs.fml.bld` / `gs.fmlBld.enterFmlBld` | **未实现** | `c_fmlBld` 4 行，`type`/`dailyCount` 决定每日次数 |
| `c_fml.recvBox` | — | ? | 公会宝箱 | `gs.fml.recvBox` | **未实现** | work/ 只有 `gs.fml.enter`（`work/fml-land-state.mjs:14`） |
| `c_medal.rwd / rwdShow` | 2 行（`#35006`、`#35999`） | **450 / 200**（三档嵌套 `[[[1,50],…],[[1,75],…],[[1,100],…]]`） | 勋章（`c_medal.rwdStartTime/rwdEndTime` 限时） | ≈`gs.fml.getMedalRwd` / `gs.usr.activeMedal` | **未实现** | 客户端邻近证据：`c_medal` ↔ `gs.fml.getMedalRwd` / `gs.usr.activeMedal` |
| `c_fmlFlowerShare` | 5 行 | **0 元宝**（`$baseRwd/$takeRwd/$takeAllRwd` 是数量不是道具 id；`unlockCost` 是元宝花费 50/150/300） | 公会花艺分享 | `gs.fmlFlowerShare.recvRwd` | 未实现 | **不是元宝来源**，列此防止误判 |
| `c_fml.$items2Create=[[1,100]]` 等 | 1 | — | 公会创建/改名/清 CD 的**花费** | `gs.fml.create` | — | 假阳性，非奖励 |

### 2.9 好友 / 邀请 / 互助

| 表 | 行数 | 元宝/珍珠 | 触发方式 | 领取接口 | 自动化 | 备注 |
| --- | --- | --- | --- | --- | --- | --- |
| `c_frdSharePrefix` | 1 行 `#-1` | **元宝 50**（`$rwdNew=[[1,50]]`）+ **珍珠 200/500** + 多种道具 | 好友分享前缀（`$shareMax=4`、`process`） | ≈`gs.frdShare.recvShareRwd` / `recvSelfRwd` / `recvBoxRwd` | **未实现** | 唯一同时给元宝和珍珠的社交来源 |
| `c_callFriend` | 7 行（6 行给元宝） | **300**（每行 `reward=[[1,50]]`） | 召回好友 / 分享码（`gs.callFriend.useCode`） | ≈`gs.callFriend.recv` | **未实现** | 需真实好友或被召回 |
| `c_usr.$groupShareRwd` | 1 | **15** + 金币500 + 道具2000×20 | 群分享 | ≈`gs.usr.afterShare` | **未实现** | — |
| `c_bestie` | 4 行 | 0（`unlockCost` 是花费 100/200） | 闺蜜系统解锁 | `gs.bestie.unlockSlot` | — | 非来源 |
| `c_frd` | 1 行 | 0（`$likeRwdMax` 等是上限） | 好友互动 | `gs.frd.like` | 未实现 | 无元宝 |

### 2.10 活动 / 回归 / 限时（活动型，开启状态未知）

| 表 | 行数 | 元宝 | 触发方式 | 领取接口 | 自动化 |
| --- | --- | --- | --- | --- | --- |
| `c_actOfficials` | **18 行** | **10000**（`#101=[1,100]`…`#10x=[1,600]`） | 官方活动/庆典 | ≈`gs.actOfficials.recvGrpReachPrize` | 未实现 |
| `c_actFlowerGuard` / `c_actIPJySmoke` | 9+9 行 | **各 450**（`boxReward` 9 档 × 元宝50） | 活动进度宝箱 | ≈`gs.actIPFlowerGuard.openBox` | 未实现 |
| `c_actCallBack` | 7 行 | **2250**（100/200/300/500/1000…） | **召回/回归活动**（`$needLv`、`$bindingTime`） | ≈`gs.actCallBack.actCallBackRecv` | 未实现 |
| `c_actMerge2Item` | 8 行 | **255** | 合并小游戏订单奖励 | `gs.actMerge2.recvOrder` | 未实现 |
| `c_actAutumn25` / `c_actFirstDay26` / `c_actLanternFestival26` / `c_actRainbowCloud` / `c_actWishTree` | 各 3 行 | **各 510** | 节日活动抽奖池（`items`+`wgt`） | ≈`gs.actDraw*` / `gs.act.recvBoxes` | 未实现 |
| `c_actMoneyTree` | 3 行 | **322**（66/88/168） | 活动摇钱树 | ≈`gs.act.recv` | 未实现 |
| `c_actTreasure` | 2 行 | **400**（200×2） | 活动寻宝 | ≈`gs.act.recv` | 未实现 |
| `c_dunHuangDeer` | 30 行 | **300**（`rewardGrid` 每 10） | 敦煌鹿活动（172 行） | ≈`gs.act.recv` | 未实现 |
| `c_zooSouvenirCollect` | 30 行 | **1050**（10→60 递增 + 随机土壤） | 动物园纪念品收集 | ≈`gs.zoo.recvSouvenirRwd` | 未实现 |
| `c_actLanternFestivalQuestion` | 340 行（`$reward=[[1223,10]]`） | **0 元宝** | 元宵答题 | 未实现 | 非元宝来源 |
| `c_antiFraudQA` | 11 行（`$reward=[[1223,10]]`） | **0 元宝** | 反诈答题 | `gs.usrExtra.recvAntiFraudQARwd` | 非元宝来源 |
| `c_playerBackSign` / `c_playerBackPass` | 3 行 / 2 行 | **200** / **60（免费轨）+ 388（付费轨）** | 回归签到 / 回归通行证 | ≈`gs.playerBack.signRecv` / `playerBackPassRecv` | 未实现 |
| `c_actOfficialsItem` / `c_actHoney` / `c_actFlowerBattle` / `c_actCyclicNote` / `c_actCyclicStory` | — | 0 元宝（集芳笺/花史残页/花瓣） | — | `gs.actCyclicNote.recvTaskRwd` / `actCyclicStory.recvOrderRwd` | **已实现但默认关**（`autoHandleCyclicNote:false`）——**但不是元宝来源** |

### 2.11 系统赠送（一次性白送，服务器直发或主动领）

| 表 / 字段 | 数值 | 触发方式 | 领取接口 | 自动化 |
| --- | --- | --- | --- | --- |
| `c_gameCfg#-1.$initDmd` | **20** | 建号直发 | 无（服务器直发） | 天然获得 |
| `c_usr#-1.$phoneBind=[[1,200]]` | **200** | 绑定手机 | `gs.usr.*`（未定位到具体 RPC） | **未实现** |
| `c_usr#-1.fraudReward=[[1,100]]` | **100** | 反诈教育 | ≈`gs.usr.triggerEvent` | **未实现** |
| `c_usr#-1.antiScamGuideReward2=[[1,25]×4]` | **100** | 反诈引导 4 步 | ≈`gs.preventScams.enterPs` / `gs.usr.updateGuide` | **未实现** |
| `c_gameCfg#-1.$questionRwd=[[1,100]]` | **100** | 反诈答题 | `gs.usrExtra.recvAntiFraudQARwd` | **未实现** |
| `c_usr#-1.$otherRwd_1/[2]` | **100 / 100** | 其它奖励槽（服务端决定） | ? | **未实现** |
| `c_common#-1.$rankAppreciateReward=[1,10]` | **10** | 排行榜点赞 | ≈`gs.celebrity.likeCelebrity` | **未实现** |
| `c_sidebar#-1` | `$reward=[[1,10]×3]`=**30**、`$desktopReward=[[1,20]×3]`=**60**、`$daydesktopReward=[[1,15]×2]`=**30** → **120** | 侧边栏/桌面/每日桌面 | ✅`gs.channelRwd.recvFstSidebarRwd` / `recvFstDesktopRwd` / `recvDailyDesktopRwd` / `recvLoginRwd` | **未实现** |
| `c_rchgCard` / `c_rchgDay` | 0 行（配置无数据） | — | `gs.rchgCard.recv` / `rchgDay.receive` | 客观无数据 |
| `c_vip` | 0 元宝（`c_vip` 只有 expRqd） | — | `gs.vip.recv` | 非来源 |
| `c_miniGameRwds` | 0 元宝（全金币 500） | 小游戏 | `gs.miniGame.endMiniGame` | 非元宝来源 |

**系统赠送一次性小计：20+200+100+100+100+100+100+10+120 = 850 元宝**（其中 20 是建号直发）。

### 2.12 看视频 / 分享型（**合规红线：必须默认关**）

| 表 / 字段 | 元宝/珍珠 | 每日上限 | 领取接口 | 自动化 |
| --- | --- | --- | --- | --- |
| `c_shop_giftbag#1.items=[[1,5],[1,6],[1,7],[1,8]]` | **20~32/日** | `dLimit=4`、`cd=7200` | `gs.usr.share{shareId:8}` | **默认关**（`claimShopGiftbagYuanbaoVideo`） |
| `c_share#10.award=[[1006,500]]` | **珍珠 1000/日** | limit 2 | `gs.usr.share{shareId:10}` | **默认关**（`claimPearlVideoReward`） |
| `c_fmlBld#1.rwds=[[1,10]]` | **10/日** | limit 1 | `gs.usr.share{shareId:14, ext:{opType:1,id:1}}` | **默认关 + 缺 ext.id** |
| `c_share#4.award` / `c_share#6.award` = `[[7,5],[1,5],[11,1000]]` | **5/次** | limit 50 / 999 | `gs.usr.share{shareId:4/6, ext:{opType:2,id:…}}` | **未实现**（触发型，升级/首次做花艺品时才触发） |
| `c_flower#23001…$shareRwd=[[22001,1],[1,5],[11,1000]]` | **5 × 532 种花 = 2660** | 一次性 | `gs.usr.share`（花艺品分享） | **未实现**（触发型） |
| `c_orderFlower.$videoOrderRwd=[[1,2,3340],[1,3,3330],[1,4,3300]]` | **元宝 2/3/4 × 最多 15 单/日** | `c_share[5/19/34].limit=5` 各 | ✅`gs.usr.share{shareId:5/19/34}` | **已领**（`AUTO_SUBMIT_VIDEO_ORDERS` 默认开，`order-state.mjs` 链路） |
| `c_share#9/11/13` | 水滴 30 / 双倍 buff / 水滴 30 | 6/999/3 | `gs.usr.share` | **默认关**（非元宝/珍珠，但 11 是花架金币链的钥匙） |

### 2.13 付费（**明确不做**）

`c_rchg`（17 行元宝，合计 56551）、`c_rchgDays`（42 行 9616）、`c_rchgSum`（2 行 350）、`c_giftBag`（9 行 3060）、`c_lvlGift`（7 行 3575，24h 限时）、`c_flowerPass`（payReward 13000 / addPayReward 19500 / supplementReward 6500，**但 freeReward 52 行合计 2080 是免费轨！**）、`c_flowerElvesPass`（payReward 2400+2400）、`c_flowerPassTerm` / `c_flowerElvesPassTerm`、`c_battlePassTerm`（`$pay2Reward=[[1,300]]`）、`c_shop_item_4`（`rchgId` 行）、`c_shop_item_1/17/18`（部分行）。

> **注意漏项**：`c_flowerPass.freeReward` 52 行合计 **2080 元宝**是**免费轨**（`c_flowerPass#1010.freeReward=[[1,30]]`），只要通行证等级够就能领，**不花钱**。我把它归到"未实现 · 免费轨"，见 §3。

---

## 3. 覆盖三态逐条对照

### 3.1 已领（3 条，+1 条被卡死）

| # | 来源 | 接口 | 证据 |
| --- | --- | --- | --- |
| 1 | `c_task_main` 主线任务（元宝 1000 总量） | `gs.taskMain.recv` | `work/automation-game-contract.mjs:112`；`inspect-garden-dryrun.mjs:8517`（`AUTO_SUBMIT_MAIN_TASKS !== "0"`） |
| 2 | `c_benefitBox` 福利宝箱（元宝 2~12/箱 ×8/日） | `gs.benefitBox.draw` | `work/benefit-box-state.mjs:17`；`inspect-garden-dryrun.mjs:8770` |
| 3 | `c_orderFlower.$videoOrderRwd` 视频单（元宝 2/3/4 ×≤15/日） | `gs.usr.share{5/19/34}` | `work/order-state.mjs:35`；`automation-game-contract.mjs:41` |
| 4（卡死） | `c_pearlEvent.pearlRwd` 珍珠 3~10/采集 | `gs.pearlPlace.recvOneKey` | `work/pearl-state.mjs:18` —— **机制已实现，但 `pearlHireItemReserveCount=100` → 实际 0 雇佣 → 0 珍珠** |

**结论：全 73 张表里，只有 3 个元宝来源被真正领到。**

### 3.2 未实现（30 条，按"必须补"到"客观不可做"排序）

| # | 来源 | 表/行 | 接口 | 可实现性 |
| --- | --- | --- | --- | --- |
| U1 | **签到** | `c_sign` 20 行 + `$gradeReward` + `rewards_seven` | `gs.sign.sign` / `recvGradeRwd` / `sign_seven` | **可做**（纯白送，1 次/日） |
| U2 | **邮件领取** | `c_mail` 298 + `c_rwd.mail` 40+ | `gs.mail.getList` / `pick` / `pickOneKey` | **可做**（最高价值，补偿/遗漏补发） |
| U3 | **周活跃** | `c_task_week` 5 行 | `gs.taskWeek.recv` | **可做** |
| U4 | **花艺师等级** | `c_flowerCollect` 156 行 | `gs.collectRwd.recv` | **可做** |
| U5 | **成长任务** | `c_task_sys` 173 行 | `gs.taskSys.recvOneKey` | **可做** |
| U6 | **等级奖励（到达型）** | `c_task_sys_lvl` 6 行 + `c_task_roadGrow` 16 行 | `gs.taskSys.recvLvlRwd` / `gs.roadGrow.recv` | **可做，契约已登记（`automation-game-contract.mjs:98-110`），只缺动作** |
| U7 | **系统赠送一次性** | `c_usr` 5 字段 + `c_gameCfg.$questionRwd` + `c_sidebar` + `c_common` | `gs.channelRwd.*` / `gs.usrExtra.recvAntiFraudQARwd` 等 | **部分可做**（sidebar/channelRwd 可做；手机绑定需人工） |
| U8 | **公会宝箱 / 公会建设** | `c_fml.recvBox` / `c_fmlBld#3` / `c_medal` | `gs.fml.recvBox` / `gs.fmlBld.enterFmlBld` / `gs.fml.getMedalRwd` | **可做（需已入公会）** |
| U9 | **好友分享前缀** | `c_frdSharePrefix`（元宝50 + 珍珠200/500） | `gs.frdShare.recvShareRwd` | **可做（需好友）** |
| U10 | **通行证免费轨** | `c_flowerPass.freeReward` 52 行 = 2080 元宝 | `gs.flowerPass.enterFlowerPass` + 领取 | **可做（免费轨）** |
| U11 | **预约奖励** | `c_reserve` 5 行 = 729 | `gs.reserve.checkRwd` | **可做（若账号符合预约条件）** |
| U12 | **推送订阅奖励** | `c_msgPush.$reward` 100 | `gs.misc.recvMsgPushRwd` | **可做（需 SDK）** |
| U13 | **珍珠秘宝抽奖** | `c_pearlDraw`（100 珍珠/抽 → 元宝 188/88/10） | `gs.pearl.draw` | **可做，但消耗珍珠**（净收益需算） |
| U14 | **回归/召回** | `c_actCallBack` 7 行 2250 / `c_playerBackSign` 200 / `c_playerBackPass` 60 | `gs.actCallBack.*` / `gs.playerBack.*` | **不可做**（需"回归账号"身份） |
| U15 | **邀请任务** | `c_task_inv` 21 行 14700 | `gs.taskInv.recv` | **不可做**（需真实被邀请人绑定） |
| U16 | **召回好友** | `c_callFriend` 300 | `gs.callFriend.recv` | **不可做**（需被召回人） |
| U17 | **游戏俱乐部** | `c_task_gameClub` 30 | `gs.gameClub.recvTaskRwd` | **不可做**（需 SDK 渠道） |
| U18 | **主线章节** | `c_storyMainChapter` 30 行 300 | ? | **待验证**（疑服务器直发，无需领） |
| U19 | **活动 / 抽奖 / 限时** | `c_actOfficials` 10000、`c_actFlowerGuard`/`c_actIPJySmoke` 各 450、`c_actMerge2Item` 255、`c_actSpool`、`c_deck*`、`c_dunHuangDeer` 300、`c_zooSouvenirCollect` 1050、`c_actAutumn25`/`c_actFirstDay26`/`c_actLanternFestival26`/`c_actRainbowCloud`/`c_actWishTree` 各 510、`c_actMoneyTree` 322、`c_actTreasure` 400 | `gs.act.*` / 各活动 namespace | **待验证**（活动是否开启只读无法判定；按 `activity-lifecycle/spec.md` 的"新功能接入判定流程"逐活动接入） |
| U20 | **分享/触发型** | `c_share#4/#6` 元宝5、`c_flower.shareRwd` 2660 | `gs.usr.share{4/6, opType:2}` | **不建议进每日循环**（触发型，且走 opType:2 分享路径；见 `video-reward-audit/spec.md:146-156`） |
| U21 | **反诈引导/答题（若奖励是元宝）** | `c_usr.fraudReward` 100 / `antiScamGuideReward2` 100 / `c_gameCfg.$questionRwd` 100 | `gs.usrExtra.*` | **可做（一次性）** |

### 3.3 默认关（9 条，每条写清设置项与原因）

| # | 来源 | 收益 | 挡它的设置 | 位置 | 为什么关 | 判定 |
| --- | --- | --- | --- | --- | --- | --- |
| D1 | `c_shop_giftbag#1` 免费元宝礼包 | 元宝 20~32/日 | `claimShopGiftbagYuanbaoVideo: false` | `work/system/profile-store.mjs:51` | **看广告**（绕过广告违反平台规则，有封号风险） | **必须保持默认关，只提醒** |
| D2 | `c_share#10` 珍珠 500×2 | 珍珠 1000/日 | `claimPearlVideoReward: false` | `profile-store.mjs:54` | 同上 | **保持默认关** |
| D3 | `c_fmlBld#1` 公会视频建设 | 元宝 10/日 | `claimGuildVideoReward: false` + **ext 缺 id** | `profile-store.mjs:57`；`work/video-reward.mjs`（`video-reward-audit/spec.md:107,216`） | 同上 | **保持默认关** |
| D4 | `c_share#9` 水车视频桶 | 水滴 30×6/日 | `claimWaterwheelVideoReward: false` | `profile-store.mjs:53` | 同上 | **保持默认关** |
| D5 | `c_share#13` 水滴补领 | 水滴 30×2/日 | `claimWaterSupplementVideo: false` + ext 缺 id | `profile-store.mjs:56` | 同上 | **保持默认关** |
| D6 | `c_share#11` 双倍金币 | 金币 buff（连锁花架 62784 金币/轮） | `claimDoubleGoldVideo: false` | `profile-store.mjs:55` | 同上 | **保持默认关**（但需给用户解释：关了双倍 → 花架制作链停摆） |
| D7 | `c_shop_giftbag` share 15 水滴 | 0（配置无 type=1 且 shareId=15 的行） | `claimShopGiftbagWaterVideo: false` | `profile-store.mjs:52` | 客观无候选数据 | 保持默认关即可，无损失 |
| D8 | 珍珠采集（`c_pearlEvent`） | **≈4000 珍珠/次雇佣** | `pearlHireItemReserveCount: 100` | `profile-store.mjs:43` | **不是合规原因，是囤货策略**（无配置依据） | **建议默认降到 0~10** |
| D9 | 花架收金币（非元宝但连锁） | 62784 金币/轮 | `flowerRackTargetArtId: null` + 非双倍期闸 | `profile-store.mjs:39`、`work/flower-rack-state.mjs:645` | 业务选择 | 建议放开"收金币" |

> 7 个视频开关的清单与命名：`work/system/profile-store.mjs:48-58`（默认值）、`:65-73`（`VIDEO_REWARD_SETTING_KEYS`）；旧 env 兜底见 `inspect-garden-dryrun.mjs:14403-14467`。

---

## 4. 特别核查（用户点名的 9 类漏领点，逐条给结论）

### 4.1 签到 / 连续签到 — **未实现（最大白送缺口）**

- 配置：`c_sign` 61 行 = 60 天循环 + 1 元数据行；元宝在 **20 个偶数档**，每档 20；`$grade=[7,14,21,28]` 的第 28 天档给 **元宝 100**；`c_signReward`/`c_signType` 另有 4 个渠道首签各 **50**。
- 客户端 RPC：`gs.sign.enterSign` / `gs.sign.sign` / `gs.sign.recvGradeRwd` / `gs.sign.sign_seven` + `gs.signType.enter`/`recv`/`sign`（全在 772 个 client RPC 清单里）。
- 自动化：**`gs.sign` 在 `work/**/*.mjs` 里 0 命中**（含测试）。→ **未实现**。
- 判定：**纯白送，零成本，应做且默认开**。

### 4.2 周活跃 / 活跃度宝箱

- `c_task_week` 5 行 = **70 元宝/周**，接口 `gs.taskWeek.recv`（客户端邻近证据 ✅）。work/ **0 命中** → **未实现**。
- `c_task_dly.$boxes`（每日活跃宝箱）：**不含元宝**（951/952/953 全是金币+加速卡/花坊币/雇佣书）。但已实现（`gs.taskDly.recvBox`）。
- `c_task_dly.$boxes2=[[60,1024]]` 疑第二档宝箱，且**不含元宝**。
- 判定：**周活跃应做且默认开；每日宝箱不是氪金来源，但已领，无需动**。

### 4.3 主线任务 / 成长之路 / 等级任务（**已另派子代理**，此处只标注）

| 项 | 表 | 接口 | 契约状态 | 自动化 |
| --- | --- | --- | --- | --- |
| 主线任务 | `c_task_main` 40 行 1000 元宝 | `gs.taskMain.recv` | 已登记 | **已领** |
| 成长之路 | `c_task_roadGrow` 16 行 160 元宝 | `gs.roadGrow.recv` | **已登记（contract:110）** | **未实现** |
| 任务等级奖励 | `c_task_sys_lvl` 6 行 660（可达 160） | `gs.taskSys.recvLvlRwd` | **已登记（contract:104-106）** | **未实现** |

> 交接：本项与 `docs/specs/2026-12-08-level-paid-reward/spec.md:266-277`（C1 方案）同一议题，由该子代理负责，本文件不重复给方案。

### 4.4 邮件领取 — **未实现（最高价值 + 最容易漏）**

- 配置证据（**决定性**）：`c_mail` 298 个邮件模板里明确存在下列"白送元宝"语义的模板：
  - `c_mail#3 $version_update` = "版本更新补偿……补偿差额奖励"（`hours=168`）
  - `c_mail#30 $com_dayRwds` = "**您遗漏了 ${num} 天 ${name} 奖励未领取，本次帮您领取了以下奖励**"（`hours=168`）
  - `c_mail#50 $act_forget` = "**活动已结束，以下为您遗漏的奖励**"
  - `c_mail#51/#52/#53` = 活动排行榜/个人/公会奖励（"以下为您**遗漏**的奖励"）
  - `c_mail#54/#55 act_ranking / act_fml_ranking` = 冲榜活动奖励（`hours=720`，"超时邮件将被删除"）
  - `c_mail#56 act_limit_forget` = **限时奖励遗漏补发**
- 附件金额由 `c_rwd.mail` 决定，单笔最大：`c_rwd#258.items=[[1,6000],[1001,10000],[11,500000]]`、`#257=[[1,3000],…]`、`#55=[[1,1500],…]`。
- ⚠️ 注意 `c_mail` 的 `hours`：168 = **7 天过期**，`#54/#55`=720h=30 天。**没领就永久丢失。**
- 自动化：**`gs.mail` 在 `work/**/*.mjs` 里 0 命中** → **未实现**。
- 判定：**纯白送，必须做，默认开**，且必须处理"过期前告警"。

### 4.5 活动奖励 / 兑换码 / 限时活动结算

| 项 | 结论 |
| --- | --- |
| 活动奖励 | **未实现**。`c_act*` 共 27 张表含元宝（合计约 20000+ 元宝），但活动是否开启取决于服务端 `actData`，只读阶段无法确定（`c_open` 394 行里没有 `sysName` 以 `act` 开头的行，无法从静态配置判活动开关）。见 §7 未验证项。 |
| 兑换码 | 客户端有 `gs.redeem.getInfo` / `gs.redeem.useCode`，work/ 0 命中 → **未实现**。但兑换码是**外部输入**（用户从官方渠道拿），**不适合自动化**，应做"手工录入 + 提醒"功能。 |
| 限时活动结算 | 结算走**邮件**（`c_mail#50/#56`）→ **被 §4.4 的邮件缺口覆盖**。这条最容易被低估：**补邮件 = 补活动结算**。 |

### 4.6 好友助力 / 邀请 / 互助

| 项 | 收益 | 自动化 |
| --- | --- | --- |
| `c_frdSharePrefix` 好友分享前缀 | 元宝 50 + **珍珠 200/500** + 多种道具 | **未实现**（`gs.frdShare.*` 0 命中） |
| `c_callFriend` 召回 | 元宝 50×6=300 | **未实现**（需被召回人） |
| `c_task_inv` 邀请任务 | 元宝合计 14700 | **未实现，客观不可做**（需真实被邀请人） |
| `c_usr.$groupShareRwd` 群分享 | 元宝 15 | **未实现** |
| `c_frd` 好友点赞等 | **0 元宝** | — |

### 4.7 公会（fml）建设与捐献回报

| 项 | 收益 | 自动化 |
| --- | --- | --- |
| `c_fmlBld#1.rwds=[[1,10]]` 视频建设 | 元宝 10/日 | **默认关**（D3，广告型 + ext 缺 id） |
| `c_fmlBld#3.items=[[1,10]]` 非广告建设 | 元宝 10 | **未实现** |
| `gs.fml.recvBox` 公会宝箱 | ? | **未实现** |
| `c_medal` 勋章 | 450 / 200 | **未实现** |
| `c_fml.$items2Create` 等 | **−100/−800/−1000 元宝（花费）** | 不做 |

### 4.8 抽奖 / 转盘 / 宝箱（含每日免费次数）

| 项 | 免费次数 | 元宝产出 | 自动化 |
| --- | --- | --- | --- |
| `c_benefitBox` 福利宝箱 | `$boxMax=8`、`$boxCd=3600` | 2~12/箱 | **已领** |
| `c_pearlDraw` 珍珠秘宝 | `$drawCost=[1006,100]`（**花珍珠**） | 188/88/10 | **未实现** |
| `c_actSpool.$boxRwd` 活动进度箱 | `$boxNeed=[1,1]` | 元宝 20/1000 + 珍珠 300/10000 | **未实现** |
| `c_deck*` 卡牌 | 活动 | 900 / 6000 / 300 | **未实现** |
| 各 `c_act*DrawPool`/`c_act*DrawTerm` | 活动 | 见 §2.10 | **未实现** |
| `c_waterwheel` 水车 | `$bucketExistMax=8` | **0 元宝**（水滴 3~7/桶） | 已实现（水滴） |

### 4.9 系统赠送（新手、回归、维护补偿）

| 项 | 元宝 | 自动化 |
| --- | --- | --- |
| `c_gameCfg.$initDmd` 建号直发 | 20 | **服务器直发，天然获得** |
| `c_usr.$phoneBind` 绑手机 | 200 | **未实现**（需 RPC 定位） |
| `c_usr.fraudReward` + `antiScamGuideReward2` + `c_gameCfg.$questionRwd` 反诈 | 100+100+100 | **未实现** |
| `c_sidebar` 侧边栏/桌面 | 30+60+30=120 | **未实现** |
| `c_common.$rankAppreciateReward` 点赞 | 10 | **未实现** |
| `c_usr.$otherRwd_1/[2]` | 100+100 | **未实现** |
| 回归（`c_playerBackSign` / `c_playerBackPass` / `c_actCallBack`） | 200 / 60 / 2250 | **不可做**（需回归身份） |
| 维护/更新补偿 | 走邮件 | **被 §4.4 邮件缺口覆盖** |

---

## 5. 按「白送可做」排序的行动清单

> 排序依据：① 是否纯白送（不需广告、不需付费、不需真实社交）；② 首次可回收元宝/珍珠量；③ 是否日常复利。

| 序号 | 动作 | 收益 | 涉广告？ | 默认 | 成本估计（文件数 / 代码行） |
| --- | --- | --- | --- | --- | --- |
| **A1** | **签到（含累计 28 天档 + 渠道首签）** | 元宝 ≈**700/首周期**，长期约 250/月 | 否 | **默认开** | 4 文件 / ≈300 行：新 `work/sign-state.mjs`(≈220) + `inspect-garden-dryrun.mjs` 接线(≈40) + `automation-game-contract.mjs`(4) + `profile-store.mjs`(3)；测试 ≈200 行 |
| **A2** | **邮件批量领取（含过期告警）** | 单封元宝 **5~6000**，不可预测但上限最高；覆盖"活动遗漏补发/版本补偿/排行榜" | 否 | **默认开** | 5 文件 / ≈360 行：新 `work/mail-state.mjs`(≈240) + 接线(≈60) + contract(`gs.mail.getList/pick/pickOneKey/read` 4 行) + `experience-settlement.mjs` 登记(≈10) + 设置(3)；测试 ≈220 行 |
| **A3** | **周活跃 c_task_week** | 元宝 **70/周 = 300/月** | 否 | **默认开** | 3 文件 / ≈200 行：新 `work/week-task-state.mjs`(≈130) + 接线(≈30) + contract(1)；测试 ≈120 行（可大量复用 `daily-task-state.mjs` 模式） |
| **A4** | **花艺师等级 c_flowerCollect** | 元宝 **7110 总量**（10→60 递增，156 档） | 否 | **默认开** | 3 文件 / ≈160 行：新 `work/collect-reward-state.mjs`(≈100) + 接线(≈30) + contract(1)；测试 ≈100 行 |
| **A5** | **成长任务 c_task_sys（一键领）** | 元宝 **865**（173 行 ×5） | 否 | **默认开** | 3 文件 / ≈150 行：`work/task-sys-state.mjs`(≈90) + 接线(≈30) + contract(2) |
| **A6** | **等级奖励（契约已登记，只缺动作）** | 元宝 **160 + 160 = 320** | 否 | **默认开** | 2 文件 / ≈120 行：`inspect-garden-dryrun.mjs` 动作(≈90) + 接线(≈20)；contract **0 改动**（`automation-game-contract.mjs:98-110` 已登记） |
| **A7** | **珍珠雇佣保留数默认值 100 → 0~10** | **≈4000 珍珠/次雇佣**（D8） | 否 | **改默认值** | 1 文件 / 1 行：`work/system/profile-store.mjs:43` + UI 文案 1 处 + 测试断言更新；**这是性价比最高的一行改动** |
| **A8** | **系统赠送一次性（sidebar/channelRwd + 反诈 + 点赞）** | 元宝 **120 + 300 + 10 + 200 = 630** | 否 | **默认开** | 4 文件 / ≈250 行：`work/gift-claim-state.mjs`(≈160) + 接线(≈50) + contract(6) + 设置 |
| **A9** | **公会宝箱 + 非广告公会建设 + 勋章** | 元宝 10 + 450 + 200 | 否 | **默认开**（需已入公会） | 3 文件 / ≈180 行：扩 `work/fml-land-state.mjs` 或新 `fml-reward-state.mjs` |
| **A10** | **好友分享前缀 c_frdSharePrefix** | 元宝 50 + **珍珠 200/500** | 否 | **默认开**（需好友） | 3 文件 / ≈140 行 |
| **A11** | **通行证免费轨 c_flowerPass.freeReward** | 元宝 **2080** | 否 | **默认开** | 3 文件 / ≈160 行（需先解析通行证等级） |
| **A12** | **预约奖励 c_reserve** | 元宝 729 | 否 | **默认开** | 2 文件 / ≈80 行 |
| **A13** | **推送订阅奖励 c_msgPush** | 元宝 100 | 否 | **默认开** | 2 文件 / ≈60 行（依赖 SDK） |
| **A14** | **珍珠秘宝抽奖 c_pearlDraw** | 花 100 珍珠 → 期望元宝 ≈(188+88+10×?)/加权 | 否 | **需算净收益后决定** | 3 文件 / ≈120 行 |
| **A15** | **活动接入（按 activity-lifecycle 流程逐个）** | 单活动 255~10000 元宝 | 否 | **逐活动开关** | 每活动 ≈200 行 + 状态机；建议先做 `c_actOfficials`（10000）与 `c_actCallBack`（2250） |
| **A16** | **邮件式"活动遗漏补发"其实已被 A2 覆盖** | — | — | — | — |

### 5.1 明确"只提醒、不自动领"的清单（合规红线）

| 项 | 收益 | 建议做法 |
| --- | --- | --- |
| `c_share#8` 商城免费元宝礼包 | 20~32 元宝/日 | 状态页提示"本日可看广告领 20~32 元宝"，**不自动发请求** |
| `c_share#10` 珍珠 500×2 | 1000 珍珠/日 | 同上 |
| `c_share#9/11/13` + `c_fmlBld#1` | 水滴/金币 buff/元宝10 | 同上 |
| 兑换码 `gs.redeem.useCode` | 不可预测 | 提供"手工录入兑换码"入口 |

---

## 6. 未验证项（诚实标注）

| # | 未验证的事 | 为什么不能在本轮验证 | 建议验证方式 |
| --- | --- | --- | --- |
| V1 | `c_benefitBox` 元宝**期望值** | type1/type2 的抽取概率在服务端，配置里只有池内 `wgt`；本文件算出 type2 池均值 3.37/箱，但不能当总体均值 | 实机跑 N 次 draw，用 `usrTot.itemMap` 差值统计 |
| V2 | 珍珠侧"已领"到底算不算 | `gs.pearlPlace.recvOneKey` 已实现，但 `pearlHireItemReserveCount=100` 让它实际不执行 → 三态里既不是"未实现"也不是干净的"默认关" | 改默认值后跑一次，看 `pearlTot` 变化 |
| V3 | `c_storyMainChapter.reward` 是否需主动领 | 客户端只读到 `sectionId`（`game.js@428306 logic_storyUnlock`），没看到领取 RPC；疑服务器直发 | 实机通一章后看 `usrTot.itemMap[1]` 是否自增 |
| V4 | `c_task_sys_lvl` 11/17 级档（200/300）服务端是否接受 | `$maxLvl=10` 让客户端不可见，但服务端可能仍受理 | 实机在 11 级后直调 `gs.taskSys.recvLvlRwd{classify,lvl:11}`，只看返回码（**只读原则下需 lead 批准**） |
| V5 | 27 张 `c_act*` 表里哪些活动**当前开启** | 活动开关在服务端 `actData`；`c_open` 394 行没有 `sysName` 以 `act` 开头的行，静态配置无法判定 | 实机读 `gs.usr.lazySync` 的 `actTot` 后与 `c_act*` 的 `batchId`/`termId` 比对 |
| V6 | `c_fml.recvBox` 公会宝箱的实际奖励 | 奖励在服务端按公会等级算，配置里只有 `c_fml.exp`/`buildMax` 等 | 实机读 `fmlTot` |
| V7 | `c_medal.rwd` 的领取条件与接口 | `c_medal.rwdStartTime/rwdEndTime` 是限时；`gs.fml.getMedalRwd` 与 `gs.usr.activeMedal` 语义未辨 | 读客户端 `Red_medal` / `MedalCtrl` 调用点 |
| V8 | `c_usr.$phoneBind` / `fraudReward` / `antiScamGuideReward2` / `$otherRwd_1,2` 的 RPC | 只做了邻近匹配，没有逐字核对客户端调用点 | grep `game.js` 里这 5 个字段名，反查所在 Ctrl |
| V9 | `c_mail` 里"赔偿/补偿"类邮件实际给多少元宝 | 附件由服务端按 `c_rwd.mail` 决定，且真实发放取决于运营事件 | 实机 `gs.mail.getList` 后逐封读 `items`（**只读，不 pick**） |
| V10 | 视频奖励"免广告直调"服务端是否真受理 | 需实机；本项目严格只读未做（沿用 `video-reward-audit/spec.md:171`） | 由 lead 决定是否做单次验证 |
| V11 | `c_share#4/#6` + `c_flower.shareRwd` 的 `opType:2` 分享路径在 PC 是否可达 | `video-reward-audit/spec.md:150-151` 判定"PC 不可达" | 沿用该结论，本文件不改判 |
| V12 | `c_rwd.triggerByClient=1` 的 7 个含元宝行是否真能 `gs.rwd.recv` | 客户端有 `gs.rwd.setCanRecv` 红点控制，但触发条件未定位 | 读 `Red_rwd` 逻辑 |

---

## 7. 风险

| # | 风险 | 影响 | 缓解 |
| --- | --- | --- | --- |
| R1 | **新增任何领取 RPC 若不同时登记经验接口白名单 → 被经验保护永久 blocked** | 新功能上线即失效，且 `threshold=0` 也救不回（`experience-settlement.mjs:1243` 的 unknown 检查与阈值无关） | 每个新 RPC 必须同时进 `experience-settlement.mjs:89-165` 三个 Set 之一；建议加启动期自检（沿用 `default-skip-audit/spec.md:184`） |
| R2 | 邮件批量领取可能一次拉入大量道具（含经验/等级相关） | 触发经验保护、等级跳变 | 领取前用 `c_rwd.mail` 映射表**预估经验**，超阈值只记录不领 |
| R3 | 补签到/补周活跃可能撞上"到达型"重复领取 | 服务端报错或额度浪费 | 先读 `usrTot` 的 `signTot`/`taskTot` 已领位图，只领差集 |
| R4 | 视频奖励类若被"误默认开" | **违反平台规则，账号可能被封** | 7 个开关保持 `false`；UI 必须常驻风险提示（`profile-store.mjs:48-50` 注释已写明） |
| R5 | 改 `pearlHireItemReserveCount` 默认值会消耗雇佣书 | 雇佣书从"囤"变"花"，用户可能不满 | 作为**设置项**改默认（0~10），不硬编码；UI 写清"雇佣书 = 4000 珍珠/张" |
| R6 | 活动类接入容易踩"活动已过期货架" | 空转请求、日志噪音 | 按 `docs/specs/2026-12-08-activity-lifecycle/spec.md` 的接入判定流程，先判定 `c_open`/`actTot` 再接线 |
| R7 | 本文件所有"合计"是**字段级相加**，同一行多字段会重复计数 | 不能当"我能拿多少"用 | 只作量级参考；实际收益按 §5 的"收益"列 |
| R8 | 行号会漂 | 引用失效 | 本文件引用 `work/` 行号基于 2026-12-08 23:00 工作树；按函数名/字符串常量定位更稳 |

---

## 8. 只读声明

本次任务**只做只读侦察**，未修改任何业务代码：

- 未改 `work/**`（所有扫描脚本写在 `runtime/tmp/yuanbao-coverage/`）
- 未执行 git 操作
- 未启停任何进程、未跑 once、未连账号、未接触 43722 控制台
- 产出：本文件 + `runtime/tmp/yuanbao-coverage/` 下的实解产物

| 实解产物 | 内容 |
| --- | --- |
| `lib.mjs` | 加载 `g-data.fe15e.text`，解码 270 张表 |
| `probe7.mjs` → `reward-scan.json` | 73 表 / 1585 行（表,行）奖励字段命中，字段级 1900 处 |
| `probe-key*.mjs` → `key-tables*.txt.json` | 逐表整行转储（`c_sign`/`c_task_dly`/`c_share`/`c_benefitBox`/… 全量） |
| `probe-map.mjs` → `rpc-table-map.json` | 客户端 772 个 `gs.*` 与配置表名邻近配对 |
| `probe8.mjs` → `pearl-scan.json` | 全表 1006（珍珠）出现位置 |
| `probe10.mjs` → `client-rpc.json` | `game.js` 里 772 个 `gs.*` 字面量 + 856 个 `IArg` schema |
