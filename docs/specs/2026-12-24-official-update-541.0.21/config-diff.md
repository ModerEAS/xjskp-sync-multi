# 541.0.21 配置差异与可自动化性评估（2026-12-24）

- 日期：2026-12-24（北京时间）
- Status: Draft（只读配置面分析；0 个 HTTP/游戏请求；未改 work/、未碰控制台）
- 对比输入（固定）：旧 `work/g-data.970f2.text`（540.0.6 基线）、新 `runtime/tmp/official-541.0.21/data/g-data.223d0.text`；参考 `runtime/tmp/official-541.0.21/data-diff-output.txt`、`out-data-audit.json`、`out-table-diff.json`；新版客户端 `runtime/tmp/official-541.0.21/extract/tar/game.js`。
- 复算：旧 364 表 / 46149 行，新 369 表 / 46542 行；逐表用 `decodeConfigRows` 重解码 0 失败；变更 27 表 + 新增 5 表。lead 的 `auditGameDataCompatibility` 已报 compatible、reasons 0、17 loaders ok，本轮未重跑该审计。
- 证据摘要：`runtime/tmp/official-541.0.21/config-analysis/summary.json`。

## 0. 一句话结论

**没有可立即实施的免费新奖励来源。** 5 张新活动表都属同一组「铃雪嘉年」圣诞/跨年活动，总入口 `c_open[act_christmas26]` 要 `$mainTask 680001`（主线 index 68「等级提升至10级」，客户端语义 `curTaskId > 680001`）；测试号最近本地状态仍是 `taskId=490001 / index 49`，**整组入口未解锁**。即使解锁：5321/5113/5114/5322/6603 是抽奖（首个免费也是随机抽，之后要人民币或道具），5211 是摇铃小游戏，5321 的分享/好友奖励要他人配合——按 §18.1 均明确不做。配置变更也未触及已有自动化的价格、上限或判定。

## 1. 逐表变更摘要（27 changed + 5 added）

| 表 | 行数变化 | 性质与内容 |
| --- | --- | --- |
| c_act | 163→177，+14 / 改名 4 | 新活动：6603 装扮抽奖召回；9401–9406 六个「召回」；9407–9410 春节 1/2 阶段主/子活动；9411 春节时装抽奖；9412 红包雨；9413 公会红包。改名见 §2.3。 |
| c_actChristmasSled26 | **新增 29 行** | 5321「星辉映礼」抽奖池（§2.2）。 |
| c_actChristmasBell26 | **新增 4 行** | 5211「冬序铃歌」小游戏节拍：drumTime 数组 + speed=250（§2.2）。 |
| c_actChristmasBack26 | **新增 29 行** | 5322「欢雪颂冬召回」抽奖池（§2.2）。 |
| c_actFirstDayBack26 | **新增 13 行** | 5114「元气破蛋召回」12 个不重复奖励池 + 配置行（§2.2）。 |
| c_actNewYearPray26 | **新增 13 行** | 5113「花漾心愿」12 个不重复奖励池 + 配置行（§2.2）。 |
| c_actBackUIInfo | 1→3，+2 | 新召回页 UI 行：type 5322、66035211（节气/新年装扮动作），仅布局。 |
| c_actZbRaffleTerm | 5→5，5 行变更 | id 1–4 加 mailId=421；**新增 id 1001**（isDrawBack=1、isActType=1、drawNeed=[5211,10]、drawCost=[1814,1]、drawRwd=[[1812,1]]、bigShow=410005、maxBigNum=220、suitId=410005、mailId=918）对应 6603 装扮抽奖召回，属旧抽奖系统新轮次；不是免费领取。 |
| c_actTidyRoom | 64→64，64 行加字段 | 所有行加 `$hintTime`；新版客户端只有 `_restartIdleHintTimer` 一处用它做闲置提示延时，**纯 UI 提示，不改玩法/奖励/上限**。 |
| c_chatBubble / c_chatHeadRim / c_head / c_title / c_sound | +3 / +3 / +3 / +6 / +12 | 外观、称号、音频，纯展示。 |
| c_decorate / c_decorateSuit / c_fashionSuit / c_fashionUnit | +13 / +1 / +11 / +61 | 装扮、时装套装与部件；新套装 id 400005、10097–10107 等，纯外观（part 的 isHide/isBlockPic 常见）。 |
| c_flower | 731→731，19 行变更 | **只改展示/摆放字段**：isBlockPic、genusType、colorType、seasonType、mapflowerLand、spId、effect、backGround、flowerAlbumLand、sunType、ratio2、coordinate*；**没有改 exp/gld/价格/成长时间/产出**。 |
| c_flowerArt | 1724→1724，7 行变更 | 仅 isBlockPic、anchorY（图片锚点），纯展示。 |
| c_flowerVase | 130→130，3 行变更 | ratio、isBlockPic、flowerVaseType、flowerPos、scale、coordinate、anchorY，纯展示/摆放。 |
| c_item | 7973→8086，+113 / 63 行变更 | 113 个新道具：圣诞代币 1801–1814 的改名/补字段/新增；春节代币 1819–1839；新外观部件 10097–10107；师徒 1242/1243/1816/1817/1818；4 个 200005–200008 只是旧占位（仅 getWay* 无名称）回归。63 行变更字段为 name/sname/desc/getWayText/getWays/getWayIcon/name1/dbIcon 等文字；只有 1805 加 change=[[1,10]]（圣夜冰晶结束后 1→10 元宝）、1808 加 change=[[11,3500]]（霜华铃 1→3500 金币），1805/1808/1812–1814 的 sType 改到新活动类型；**没有任何已有自动化的价格、周上限、购买上限或产出字段改变**。 |
| c_itemJump | 236→244，+8 | 全部指向新圣诞活动：238–245 → jump 293–300；无新功能入口。 |
| c_jump | 292→301，+9 | id 292–300：公告、星辉映礼、冬序铃歌、花漾心愿、两个召回、三个圣诞礼包（只读跳转，礼包是付费）。 |
| c_jumpCnd | 193→199，+6 | id 202–207 全部 `openId:["act_christmas26"]`，即需总入口开启（§2.1）。 |
| c_mainIcon | 213→214，+1 | id 1049：menuId actChristmas26、actType 5321、openId act_christmas26、logicFunc logic_actChristmas26、region 1（主界面图标分区，不是地区）。 |
| c_mail | 366→368，+2 | 918 绛雪铃音召回道具转化补发、919 圣诞树分享进度奖励补发；不改变已有邮件。 |
| c_msgCode | 1715→1742，+27 | 新活动提示文案 id 5230–5316 段。 |
| c_sysMsg | 107→107，6 行改 content | 6 条新活动公告（1094–1099）文案/奖品名。 |
| c_npcDialog | 3919→3919，13 行改 playerRes/playerPos | 角色立绘/站位展示。 |
| c_open | 540→540，1 行文本 | 仅 `sys_itemHide` 的 title/desc/sysName 由「显影」→「道具显隐」，**条件/等级字段未变**。 |
| c_help | 304→314，+10 / 1 行 | 新增 10 条帮助（5 个新表 + 圣诞树等）；1 行仅 actTidyRoom 文案；无奖励数据。 |

未变的关键表（相关基线）：`c_flowerElvesTime`（最新仍 10006）、`c_flowerElvesBook*`、`c_medal`（含 35027）、`c_actInvitation`、`c_flowerPass*`、`c_flowerElvesPass*`、`c_open` 的密令/邀请函门槛均未变。

## 2. 新活动逐项：玩法、接口、门槛、奖励与结论

### 2.1 总门槛：整组圣诞/跨年活动测试号未解锁（强证据）

- `c_open[act_christmas26]` sysNumber 1286、title「铃雪嘉年」、`cnd:[["$mainTask","680001"]]`；`c_mainIcon[1049]` 的 `openId` 也是 `act_christmas26`。
- 客户端 `logic_actChristmas26`: `sysOpenCtrl.isOpen("act_christmas26") && (UT.checkActOpen(5321) || UT.checkActOpen(5211) || UT.checkActOpen(5113))`；即总开关不满足直接 false。
- 新版 `c_jumpCnd` 202–207 六条全部 `openId:["act_christmas26"]`，新功能的全部跳转都挂这个开关。
- `$mainTask` 在 541.0.21 仍是 `curTaskId > Number(参数)`（`openCndMgr.register("$mainTask", ...)`）。`c_task_main[680001]`：index 68、desc「68.等级提升至10级」、nextId 690001。
- 测试号本地状态（`runtime/status/<测试号>/garden-status.json`，updatedAt 2026-12-23 01:23:41）：mainTasks.taskId=490001、taskIndex=49。**490001 不大于 680001 → 未解锁**；需主线越过 index 68（形成 690001 之后）。
- 注意：`c_act` 没有地址/时间字段，配置里也没有 5321 等的新档期；旧快照（12-23 01:12）21 个实例中没有这些新活动。**是否已在服务器开档、测试号能否收到实例，本轮无请求无法证实**；就算下发，客户端入口也会被这条主线门槛关掉。

### 2.2 五张新表逐项

#### ① c_actChristmasSled26 → 5321「星辉映礼」（抽奖 + 分享）

- 表 29 行：1 行配置（id=-1）+ 28 行奖池（type 1 最高奖 1 行 + type 2 普通奖励 27 行）。最高奖 `items:[21770,1]` = 鲜花「星辉映礼」（`c_item[21770]`）。
- 费用：`$drawCost:[1805,1]` = 每次 1 个「圣夜冰晶」（`c_item[1805]`，说明「用于星辉映礼活动抽奖」）；`$drawRwd:[1806,1]` = 每次给 1 个「银鹿币」（商店兑换货币）。`$drawNum:[1,10]`；`$draw1Max:120`、`$luckyMax:230`。
- `c_help[actChristmasSled26]`：用圣夜冰晶随机抽；累计抽 120 次解锁高级奖池；最高 230 次必出大奖「星辉映礼」；重复高级花转金币；结束后未用圣夜冰晶按 1:10 转元宝（与 `change` 一致）。`c_help[actChristmasSled26_rwd]`：仙品花基础概率 0.1%，有递增保底；华品花基础 0.25%，120 抽必得；普品花 0.45%，60 抽必得。**都是随机抽奖 + 保底付费**。
- 好友/分享：`$shareRwd1:[[1002,30],[1001,30],[7,30],[1,20]]`、`$process:[[1,1002,50],[2,1001,50],[3,7,50],[4,1,50]]`、`$rwdLimit:4`、`$tree`、`$textLimit:30`、`$msgMaxNum:20`。对应接口：`gs.christmasSled.enter/draw`（基类）和 `gs.christmasSled.dress`、`setMsg`、`getDst`、`recvFrdRwd`、`recvProcessRwd`（`ActChristmasSledCtrl`，_ifaceName=christmasSled；recvProcessRwd 回调触发 `actChristmas26.treeShare`）。**要给别人装扮/留言、看好友树/被领取，属真人好友配合；不是纯领。**
- 结论：**明确不做（抽奖 + 付费道具 + 分享好友）；条件未到（act_christmas26 主线 680001，测试号 490001）**。复核 12-25 01:10 看快照是否下发实例。

#### ② c_actChristmasBell26 → 5211「冬序铃歌」（摇铃小游戏）

- 表仅 4 行：每行 `drumTime`（939,2703,… / 1380,3145,… 等毫秒节拍点）+ `speed:250`。没有任务、奖励、次数配置（在服务端实例里）。
- 客户端：`ActChristmasBellCtrl extends ActLittleGameCtrl`，_ifaceName=`christmasBell`；基类接口 `gs.christmasBell.enter`、`gameStart`、`gameSync`、`recvTaskPrize`、`recvGamePrize`、`recvGamePrizeByScore`、`openBox`。
- `c_help[actChristmasBell26]`：用「霜华铃」参与摇响冬铃游戏；每次成功摇响 +1 铃歌进度并按概率得 1 个道具；累计进度可领奖和鲜花「冬序铃歌」，最高 520 点；霜华铃来自每日任务、铃歌礼包；结束后剩余霜华铃 1:3500 转金币（与 c_item[1808] change 一致），未领奖邮件补发。
- 可自动化判断：核心动作是节拍点击的小游戏（drumTime/speed + `gameStart/gameSync`），按 §18.1「需要篡改游戏过程（小游戏自算分）」**明确不做**；礼包是付费来源。`recvTaskPrize` 可能存在每日任务奖励，但任务与奖励在实例 tasks/boxes 中，旧快照无此实例、新配置也没有，**无法核实是否有纯任务可领，待有实例并解锁后看**。
- 结论：**明确不做（小游戏自算分）+ 条件未到（act_christmas26 680001）**。

#### ③ c_actNewYearPray26 → 5113「花漾心愿」（先免后付费的 12 次祈愿）

- 表 13 行：12 个不重复奖励（type 1–6，wgt 10/20/40/80）+ 配置行 id=-1：`$point:[1..12]`、`$itemId:1800`（新岁祈愿抽奖道具）、`$probability:9000`、`$flowerId:23773`（花漾心愿）。最高奖第 12 行 type=6 `items:[[21773,1]] wgt:10 big:1 noticeId:1097`（鲜花「花漾心愿」），其余为金币/水滴/加速卡/花坊币等。
- 客户端：`ActNewYearPrayCtrl extends ActIPTreasureCtrl`，_ifaceName=`actNewYearPray`、_tmpType=5113、_cfgName=`c_actNewYearPray26`；抽奖接口按基类 `gs.actNewYearPray.draw {batchId,count}`。`hasFreeTimes()` 实现为 `getDrawIds().length==0`（只有 `ext.drawData.drawIds` 空时首抽可用）；`logic_newYearPray` 要求 phase 2/3 且 `hasFreeTimes() || bag[1800]>0`。
- `c_help[actNewYearPray26]` 明确：**首次祈愿免费**；第 2 次 3 元；3–5 每次 6 元；6–8 每次 8 元；9–11 每次 12 元；第 12 次 18 元；奖励不重复；结束后次数清空。→ 本质是人民币阶梯抽奖，**首抽免费只是一次随机机会，不是可确定的免费领取**。
- 结论：**明确不做（付费抽奖；首抽为随机）+ 条件未到（act_christmas26 680001；另需实例期 phase 2/3）**。

#### ④ c_actFirstDayBack26 → 5114「元气破蛋召回」（需召回资格；先免后付费 12 次）

- 表 13 行：12 个不重复奖励；id=-1 配置：`$transRwd:[[1002,2500]]`（已有「元气破蛋」时，花奖励转 2500 花坊币）、`$point:[1..12]`、`$itemId:1804`（元气破蛋返场抽奖道具）、`$probability:9000`、`$bigShow:23366`、`$drawLimit:2`。最高奖第 12 行 type6 `items:[[21366,1]] wgt10 big1`（鲜花「元气破蛋」）。
- 客户端：`ActFirstDayBack26Ctrl extends ActIPTreasureCtrl`，_ifaceName=`actFirstDayBack26`、_tmpType=5114；接口 `gs.actFirstDayBack26.unlockDrawRecall {batchId}` 与 `gs.actFirstDayBack26.draw {batchId,count}`。`logic_firstDayDrawBack26` 要求：同时存在 5114 与 5113、phase 2/3、`ext.drawData.isDrawRecall` 为真、`hasFreeTimes() || bag[1804]>0`；`hasFreeTimes()` 同 5113（未抽过）。
- `c_help[actFirstDayBack26_1]`：满足召回条件后可手动召回；**首次破蛋免费**，之后 3/6/6/6/8/8/8/12/12/12/18 元，奖励不重复。→ 需召回资格 + 付费阶梯抽奖。
- 结论：**明确不做（付费抽奖；召回资格 `isDrawRecall` 未知）+ 条件未到（act_christmas26 680001；5113 同期存在）**。若 12-25 快照有 5113/5114 实例，复核点只看 `ext.drawData` 是否存在；不发 unlock/draw。

#### ⑤ c_actChristmasBack26 → 5322「欢雪颂冬召回」（需召回资格；道具抽奖）

- 表 29 行：配置 id=-1：`$drawCost:[1801,1]`（颂冬花铃；「欢雪颂冬召回」抽奖）、`$drawRwd:[1802,1]`（红欢颂帽）、`$draw1Max:100`、`$luckyMax:200`、`$drawLimit:10`、`$drawNum:[1,10]`、`$luckyMax` 等；最高奖 type1 `items:[21363,1]` = 鲜花「欢雪颂冬」，另 `transItems:[1803,30]`（已有则转金色欢颂帽）。
- 客户端：`ActChristmasBack26Ctrl extends ActBaseDrawCtrl`，_ifaceName=`actChristmasBack26`；`gs.actChristmasBack26.unlockDrawRecall {batchId}`、`gs.actChristmasBack26.draw {batchId,count}`；`logic_*BackDraw` 要 `actMgr.getActByTmpType(5322)` 且 5321 存在、`ext.drawData.isDrawRecall` 为真、道具/次数足够。
- `c_help[actChristmasBack26_1]`：满足召回条件后可手动召回；用颂冬花铃随机抽；累计 100 抽解锁高级池，200 抽必出「欢雪颂冬」；重复转帽子；结束时花铃 1:15000→金币等。没有免费首抽文字（与 5113/5114 不同）。
- 同一圣诞场景另有 tab「绛雪铃音召回」= 6603（见 §2.3），该 tab 的抽奖配置用 `c_actZbRaffleTerm[1001]`（不是本表）；本表 `$drawLimit:10` 的具体语义未深究。
- 结论：**明确不做（随机抽奖 + 需召回资格）+ 条件未到（act_christmas26 680001）**。

### 2.3 c_act 其余新增 / 改名（不是新的免费来源）

- **6603「装扮抽奖召回」**：挂在总入口 `act_christmas26`；用新版 `c_actZbRaffleTerm[1001]`：`isDrawBack:1`、`isActType:1`、`drawNeed:[5211,10]`、`drawCost:[1814,1]`（绛雪晶球）、`drawRwd:[[1812,1]]`（绛雪银铃）、`luckyMax:10`、`bigShow:410005`、`maxBigNum:220`、`suitId:410005`；客户端用 `actDrawZbBackCtrl`（_ifaceName=`actDrawZb` 的 `enter/draw/giftBuy/unlockDrawRecall` 等）→ 旧抽奖系统新轮次，**明确不做（抽奖）**；`drawNeed` 需 5211 进度/物品（前置条件未查清）→ 叠加条件未到。帮助 `actChristmasBack26_2`：每抽给银铃，至多 10 抽必得「装扮图纸」，金/银铃商店兑换。
- **9401–9406**：烟火迎春召回、迎新接福召回、福运招财召回、灵桃添瑞召回、摇钱树召回、鸿瑞韶光召回（名称仅 c_act 新增，无对应新表/实例，推测为春节旧活动召回）。
- **9407–9410**：春节 1 阶段主活动 / 1 阶段子活动 / 2 阶段主活动 / 2 阶段子活动；**9411** 春节时装抽奖；**9412** 红包雨；**9413** 公会红包。
- 这些 9401–9413 在配置里**没有时间字段、没有新表、没有 c_open 新条目、旧快照无实例**；结合名称和上线节奏属远期（春节）配置预留，当前不进入评估；不认为有可立即实施项。

### 2.4 免费/可自动化矩阵

| 项目 | 免费入口? | 是否可协议化 | §18.1 判定 | 结论 | 复核 |
| --- | --- | --- | --- | --- | --- |
| 5321 星辉映礼 | 无（要圣夜冰晶；分享/好友奖励需他人） | 抽奖接口存在但付费/好友 | 抽奖、付费、真人好友 → 不做 | 明确不做 + 条件未到 | 12-25 01:10 快照 |
| 5211 冬序铃歌 | 霜华铃来自每日任务/礼包；任务奖是否有纯领待证 | 小游戏节拍 | 小游戏自算分 → 不做 | 明确不做 + 条件未到 | 12-25 01:10 |
| 5113 花漾心愿 | 首抽免费（随机），其余人民币 3–18 元 | `gs.actNewYearPray.draw` | 抽奖、付费 → 不做 | 明确不做 + 条件未到 | 12-25 01:10 |
| 5114 元气破蛋召回 | 首抽免费（随机），需召回资格，其余人民币 | `gs.actFirstDayBack26.draw/unlockDrawRecall` | 抽奖、付费 → 不做 | 明确不做 + 条件未到 | 12-25 01:10 |
| 5322 欢雪颂冬召回 | 无免费首抽文字；要颂冬花铃 + 召回资格 | `gs.actChristmasBack26.draw/unlockDrawRecall` | 抽奖 → 不做 | 明确不做 + 条件未到 | 12-25 01:10 |
| 6603 装扮抽奖召回 | 无，要绛雪晶球 + drawNeed | `actDrawZb.draw` 等 | 抽奖 → 不做 | 明确不做 + 条件未到 | 12-25 01:10 |
| 圣诞树分享（actChristmasTree） | 拜访他人/被领取进度才算 | 需好友分享 | 真人好友 → 不做 | 明确不做 + 条件未到 | 12-25 01:10 |
| 9401–9413 春节预留 | 无配置/实例 | — | 不能判 | 条件未到（远期） | 春节前再评估 |

**可立即实施：0 个。可实机验证的免费领取：0 个。** 本轮没有新增请求预算建议（不要为验证发任何抽奖/购买/召回请求）。

## 3. 对已有自动化的影响评估

- **价格/上限/产出：无影响。** `c_item` 变更不含任何现有自动化道具的价格、周限、购买上限或产出字段；只改名称/描述/获取途径/图标。`c_flower`、`c_flowerArt`、`c_flowerVase` 只改展示/站位/锚点，没有 exp/gld/sell/time 等经济字段。
- **待办任务/循环便签/订单/花架/密令/图鉴/邀请函**：相关表未变（§1 末尾）；`c_open` 无门槛变化，`c_flowerElvesTime` 最新仍 10006，`c_medal` 35027 未变，`c_actInvitation` 未变。
- **ID 复用/新增道具**：`c_item` +113，主要为 1801–1814 圣诞代币、1819–1839 春节代币/进度、10097–10107 新外观、1242/1243/1816–1818 师徒类；不占用原有自动化道具的 ID。4 个 200005–200008 恢复为只有 getWay* 的占位行（无名称/type），与业务消耗无关。
- **`c_actTidyRoom` 的 `$hintTime`**：客户端唯一引用是 `_restartIdleHintTimer` 的 setTimeout 毫秒数（空闲提示），不影响小游戏判定/奖励。
- **`c_actZbRaffleTerm`**：仅旧「装扮抽奖」轮次新加 1001（召回），并对旧 4 行加 mailId；不改已有商店可购买项的价格/上限。
- 小结：**无需改自动化和门禁；没有新的默认开关候选。**

## 4. 12-24 及未来 1–2 天在期 / 将开（基于旧快照 + 配置推断）

- 旧快照 `runtime/tmp/daily-20261223/pass-snapshot.json`（serverNow 2026-12-23 01:12:46）`actTot.tmpMap=21`、`actTot.map=21`；**最早结束时间 2026-12-26 00:00**，所以 12-24、12-25 期间（若服务器无新变化）这 21 个仍在期，无到期。
- 最近到期：12-26 00:00 45010013 花之密令第18期（条件未到，不碰）；12-26 23:59 79010000 / 79020000 / 79030000（旧光影草联动，不展开）；12-28 00:00 44010061 花灵双倍（被动）；12-28 23:59 50015002/3、50025002/3（返场抽奖/礼包，不做）；更远 40025000（2027-01-04 23:59）、42045000（2027-01-07 23:59）、5001/5002 18 期（2027-01-19 23:59）、46015000（2027-01-20 00:00）。
- **将开（推断，非证实）**：新配置 223d0 新增圣诞/跨年 5 表 + 14 个 c_act，按命名（星辉映礼、冬序铃歌、花漾心愿、元气破蛋召回、2026 圣诞树）和上线节奏，**预计 12-24–12-25 或元旦前后开**；但所有新表都**没有静态起止时间**。全配置扫 2026-12-15～2027-03-01 的时间戳只命中 `c_flowerElvesTime`（10006）与 `c_medal 35027`，`c_act` 也没有时间字段。旧快照 21 个实例没有这些新活动（快照在 223d0 数据发布前）。
- 复核点：**12-25 01:10** 若新快照 `actTot.tmpMap` 出现 5321/5211/5113/5114/5322/6603，先核对测试号主线仍 <680001、并只读看实例 `ext.drawData`/tasks；若无实例继续记录，不发请求。已到期的 4501 12-26 复核一次。

## 5. 仍缺 / 待证 / 风险

- 无 12-24 新配置下的登录快照：新活动的实际开档时间、测试号是否收到实例、instance 的 `ext.drawData`（召回资格/`drawIds`）、每日任务与 boxes 奖励都未知；只能按门禁与配置判「条件未到/不做」。
- 5211 的 `recvTaskPrize` 是否纯任务可领、5321 `$shareRwd1`/`$process` 是否一定需他人，未在无实例条件下完全追清；按 §18.1 保守归不做，不为此发请求。
- 本轮只做配置与客户端静态阅读，未运行真实账单/实机；没有请求、没有改 work/、没有改任何开关。
