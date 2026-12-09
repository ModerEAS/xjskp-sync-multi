# 活动面板族玩法手册（怎么玩 + 怎么收益最大化）

Status: Draft（只读侦察，未改任何业务代码）
日期：2026-12-09
执行者：子代理 gameplay-activity
范围：`work/game-pkg-latest/tar/game.js`（11,605,655 字符，0-based 字符偏移口径）、静态配置 `runtime/game-data/versions/35eb7/g-data.35eb7.text`（355 张表，当前激活）；配置表经 `findLatestStaticConfigPath` + `decodeConfigRows` 实解。
约束：严格只读。未改 `work/` 任何源码、未执行 git 写操作、未碰 43722 控制台、未跑 once、未连任何账号、未发任何游戏请求。

---

## 0. 结论摘要（先看这 6 条）

| # | 结论 | 证据 |
|---|---|---|
| 1 | **「活动期」和「每日免费次数 / 时间窗 / 档位表」都不在静态配置里，全在服务端同步包 `actTot` 里** ⇒ 静态配置只能告诉你「有哪些活动模板、奖励是什么」，不能告诉你「现在哪个在开」。任何「用当前时间比对 `$openTime`」的尝试都会得出错误结论（详见 §2.2） | `ActMgr._onSyncData@8207187`；`ActCtrl.getPhase@8202414`；`ActTmpMgr@8200724` |
| 2 | 活动模板注册表是 **`c_act` 共 151 条**（`{id=tmpType, name, scoreId?, classify?, redCtrl?, isAct?, extParams?, rankId?}`）。其中 `classify:[6]`=6 个内置小游戏，`classify:[5]`=2 个红包类，`isAct:1`=111 个节日/联动活动 | `c_act` 实解（`runtime/tmp/gameplay-activity/out-c_act.tsv`） |
| 3 | **163 个 `Act*Ctrl/Mgr` 类中，47 个自己定义了领取 RPC（共 57 条），另有 77 个只继承通用 `gs.<iface>.recv`**；合计 **124 个类有可编程领取路径** | `runtime/tmp/gameplay-activity/index-methods.json`、`out-sweep.txt` |
| 4 | **真正「纯领取可做」（不先做动作，直接发 RPC 就能拿）的高价值活动只有 9 个**：公会红包、红包雨、为紫打call/玛玛花园/助力家业的每日免费道具、活动官员按分领档、任务型（助力家业热度任务 / 折纸任务 / 集芳笺任务 / 花开有券任务）、卡册宝箱档 | §10.2 全表 |
| 5 | **5 个「当日型」里，只有 3 个是真·当日归零不可补**（红包雨按时间窗、为紫/玛玛/助力的每日免费道具、花开有券按小时窗且每日只 1 档）；公会红包是「活动期内存量领完为止」（不吃当日重置），助力家业另有额外当日型分数箱 | §4 |
| 6 | **收益最大的单点是「活动官员（`actOfficials`）」**：20 档全部是固定元宝 100~1000，`recvGrpReachPrize`/档，服务端算分，纯领取；其次是「卡册/折纸/花笺」这种「攒币换档」型 | §5.1、§10.1 |

---

## 1. 方法与可复现证据链

1. 全部脚本在 `runtime/tmp/gameplay-activity/`，统一 `import * as L from "./lib.mjs"`；`lib.mjs` 提供 `src() / classes() / classByName() / who(off) / grepSrc() / getRows(表名) / tableNames()`。
2. 节点：`bin\node\node.exe`（v22.22.2），在仓库根执行。任何一条结论都能用对应脚本重跑。
3. 配置实解库：`runtime/tmp/yuanbao-coverage/lib.mjs`（`findLatestStaticConfigPath` + `decodeConfigRows`，270+ 张表全解码；`id=-1` 的行是 `$meta` 常量）。
4. 类切分口径：`game.js` 里每个类以 `,__reflect(<var>.prototype,"<NS>.<Name>")` 结尾，用它切出类边界。**本文所有 `@N` 都是 0-based 字符偏移。**

产出物索引：

| 文件 | 内容 |
|---|---|
| `runtime/tmp/gameplay-activity/lib.mjs` | 侦察工具库 |
| `runtime/tmp/gameplay-activity/out-c_act.tsv` | `c_act` 151 条模板全解 |
| `runtime/tmp/gameplay-activity/index-actctrl.json` | 144 个 `Act*Ctrl` 的 iface / tmpType / 长度 |
| `runtime/tmp/gameplay-activity/index-methods.json` | 163 个类的逐方法 RPC 提取（含 claim/action 分类、是否含广告、是否含付费） |
| `runtime/tmp/gameplay-activity/index-tmptype-entry.json` | **tmpType → 入口 UI 类/方法@偏移**（122 个 tmpType 反查） |
| `runtime/tmp/gameplay-activity/out-entrymap.txt` | 上表的可读版（写文档时直接查「入口」） |
| `runtime/tmp/gameplay-activity/out-sweep.txt` | 每个 Act 类的 claim RPC / action RPC / AD / PAY 标记 |
| `runtime/tmp/gameplay-activity/daily5/` | 5 个当日型活动的取证脚本与原文 |
| `runtime/tmp/gameplay-activity/daily5/out-ctrls.txt` | 5 个 ctrl 全文 |
| `runtime/tmp/gameplay-activity/daily5/out-ui-methods.txt` | 5 个活动 UI 的按钮方法体 |

---

## 2. 活动运行机制（必须懂，否则所有「活动攻略」都会写错）

### 2.1 三层数据结构

| 层 | 类 | 主键 | 数据来源 |
|---|---|---|---|
| **活动实例** | `ActMgr@8207187`（继承 `BaseMgr`） | `batchId` | 同步包 `actTot.map` + `actTot.tmpMap` |
| **活动模板** | `ActTmpMgr@8200724`（继承 `BaseMgr`） | `id`（= tmpId） | 同步包 `actTot.tmpMap` |
| **任务/商店/排行记录** | `ActTaskRcdCtrl@8201015` / `ActShopRcdMgr@8201330` / `ActRankMgr@8201892` | `idx` / `type` | 同步包 `actTot.taskRcdMap / shopRcdMap / rankMap` |

`ActMgr._onSyncData@8207363` 原文关键行：`var r=e.actTot; ... this.gMgr.actTmpMgr.updateTot({map:n}) ... this.updateTot(r) ... this._rebuild(u,a,"taskRcdMap") ...`
⇒ **活动的 `bms`（开始）/ `ems`（结束）/ `bdms`（榜单基准）/ `duration_before` / `duration_after` 是服务端下发的字段**，静态配置表里没有任何一份。

### 2.2 「活动期」为什么不能静态判定（重要）

`ActCtrl.getPhase(e,r)@8202414` 的实现：

```
getPhase = function(e, r) {
  var n = this._getTarget(e, r);              // 取任务/商店/排行子目标
  var o = mo.DATE.now();
  var a = this._getMs(n, 0, e);               // phase0 起点 = bms + duration_before 天
  var s = this._getMs(n, 1, e);               // phase1 起点 = bms
  var c = this._getMs(n, 2, e);               // phase2 起点 = ems
  var l = this._getMs(n, 3, e);               // phase3 起点 = ems + duration_after 天
  return null==a||null==s||null==c||null==l ? 0 : o<a ? 0 : o<s ? 1 : o<c ? 2 : o<l ? 3 : 4;
}
// 0=未开(预热未到) 1=预热期 2=进行中(可领) 3=展示期 4=已结束
```

`_getMs` 里 `a.bms / a.ems / a.bdms` 全部来自 `this.d`（= `ActMgr` 的 mb，服务端同步）。
⇒ **结论：只有拿到该账号的 `actTot` 才能算出「现在哪些活动在 phase 2」。**
静态配置里的 `c_actOfficials.$openTime=[[0,0],[24,0]]`、`c_actReceiveLuck.$refreshTime` 之类**不是活动期**，而是「活动开着的时候，每天的第几个时间窗可以领/开」。

### 2.3 每日重置时间 = 本地 00:00（不是 5 点）

`UT.calIsRefresh(时间戳, 表名?, 字段名?)`（`@8083171` 附近）：

```
r.__resetHour = 0; r.__resetMinute = 0;
r.calIsRefresh = function(e, r, n) {   // e=上次时间戳, r/n=可选「表名.字段」如 "c_xxx","resetTime" 形式的 HH:MM
  var o=null, a=null;
  if (r && n) { var c = mo.D.getMCfg(r); if (c && c[n]) { var l=c[n].split(":"); l[0]&&(o=parseInt(l[0])); l[1]&&(a=parseInt(l[1])); } }
  var u = s(o, a);                     // = 最近一次「今天 o:a」的时刻
  return !(e && !mo.DATE.isAfter(u, mo.DATE.date(e)));
}
```

⇒ 默认 **每天 00:00 重置**；`calIsRefresh(ts)` 只传一个参数就表示 00:00。
周重置用 `UT_TIME.getZero4Monday()`，月重置用 `UT_TIME.getZero4Month()`（见 `ActCtrl.giftRcdList@8202414` 内 `limitType` 1/3/4 分支）。
`c_act.$resetTime="0"` 在本版本 `game.js` 里 **0 处引用**（脚本 `daily5/09-items.mjs` 验证），是服务端字段，客户端不用。

### 2.4 通用领取骨架（写实现时照这个来）

| 类/方法@偏移 | RPC | 入参 | 说明 |
|---|---|---|---|
| `ActBaseCtrl.enter@8456662` | `gs.<iface>.enter` | `{batchId}` | 进活动（会回全量数据） |
| `ActBaseCtrl.recv@8456662` | `gs.<iface>.recv` | `{batchId, idx}` | 最通用的一条 |
| `ActBaseCtrl.recvBoxesPrize` | `gs.<iface>.recvBoxesPrize` | `{batchId, idx}` | 宝箱档 |
| `ActBaseCtrl.giftBuy` / `.buy` | `gs.<iface>.giftBuy` / `.buy` | `{batchId,giftId,count}` / `{batchId,shopIdx,shopItemId,count}` | **付费/消耗，本手册一律 ❌** |
| `ActCtrl.recvTLAward@8205572` | `gs.act.recvTLAward` | `{batchId, taskId}` | 跨活动通用限时奖 |
| `ActCtrl.recvBoxes@8205687` | `gs.act.recvBoxes` | `{batchId, taskId, wayType}` | 跨活动通用宝箱 |
| `ActCtrl.recvAll@8202414` | — | — | **客户端判红点用**：`boxes[i][1] <= progress` 且 `recvMap` 没记过 ⇒ 有可领 |
| `ActTaskRcdCtrl.recv@8201137` | `gs.act.recv` | `{batchId, taskIdx: this.d.idx, taskId}` | 任务型活动的领任务奖 |
| `ActRankMgr.getRankAward@8202095` | `gs.act.getRankAward` | `{...}` | 排行结算 |
| `ActTotalStatMgr.getStatValue@8464620` | `gs.act.getStat` | `{batchId}` | **分数从这来**（服务端 totalCount；有 30 分钟本地缓存） |

`ActCtrl.recvAll@8202414` 是**判断「值不值得做自动化」的金标准**，原文：

```
recvAll = function(e) {
  for (var r=this.taskRcdMgr.getMb(0), n=this.gMgr.actTmpMgr.getMb(e).d.boxes,
           o=0, a=r.d.progress[0], s=0; s<n.length; s++)
    mo.STR.parseNumOrStr(n[s][1]) <= a && o++;            // 达标档数
  return !(o > Object.keys(r.d.recvMap||{}).length);      // 达标数 > 已领数 ⇒ 还有可领
}
```
⇒ 所有「积分→档位」型活动的可领判定 = **`boxes[i][1]`（阈值） vs `taskRcdMgr.getMb(0).d.progress[0]`（当前分）**，已领记在 `d.recvMap`。

---

## 3. 活动清单（`c_act` 151 条实解）

### 3.1 有独立 ctrl + 本地配置表 + 明确领取口径的（本手册逐个研究）

| 族 | tmpType | 名称 | 后台 ctrl（偏移） | iface | 本地配置表 | 领取口径 | 判定 |
|---|---|---|---|---|---|---|---|
| 当日型 | 5801 | 为紫打call | ActYzCallCtrl@8496835 | actYzCall | c_actYzCall（仅 meta） | dailyRecv 每日免费 + draw 投入 + boxes 档位 | ✅+⚠️ |
| 当日型 | 5802 | 玛玛花园 | ActMamaCallCtrl@8497900 | actMamaCall | c_actMamaCall（仅 meta） | 同上 | ✅+⚠️ |
| 当日型 | 7201 | 助力家业 | ActJyCallCtrl@8504711 | actJyCall | c_actJyCall（仅 meta） | dailyRecv + draw + boxes 档位 + tasks 任务 | ✅+⚠️ |
| 当日型 | 5901 | 红包雨 | ActRedpacketCtrl@8494642 | actRedpacket | **无本地表**（全服务端模板） | redPacketRecv({batchId,idx}) | ✅ |
| 当日型 | 5902 | 公会红包 | ActFmlRedEnvelopeCtrl@8513275 | actFmlRedEnvelope（硬编码） | c_redEnvelope 6 行 + meta | pick({batchId,id}) | ✅ |
| 攒档 | （classify 3 驱动） | 活动官员 | ActOfficialsCtrl@8212844 | actOfficials（硬编码） | c_actOfficials 20 行 + c_actOfficialsItem 8 行 | recvGrpReachPrize({batchId,taskId}) | ✅ |
| 攒档 | 5201 | 折纸寄思 | ActPaperCtrl@8475534 | actPaper | c_actPaper（仅 meta） | recv / recvTaskPrize / recvGamePrize | ✅/⚠️ |
| 攒档 | 4001 | 百花成蜜 | ActHoneyCtrl@8465794 | actHoney | c_actHoney | recv({batchId,idx}) | ✅ |
| 攒档 | 4002 | 花笺集芳 | ActCyclicNoteCtrl@8470109 | actCyclicNote | c_actCyclicNote 35 行 | recv / recvTaskRwd / directRecvTaskRwd | ✅ |
| 攒档 | 4003 | 莳花纪闻 | ActCyclicStoryCtrl@8471238 | actCyclicStory | c_actCyclicStory 4 行 | recv / recvOrderRwd | ✅ |
| 攒档 | 4004 | 碎玉成瓶 | ActCyclicVaseCtrl@8472277 | actCyclicVase | c_actCyclicVase | recv({batchId,idx}) | ✅ |
| 攒档 | 4101 | 争芳斗艳 | ActFlowerBattleCtrl@8466436（**无 _ifaceName，RPC 全部字面量**） | actFlowerBattle | c_actFlowerBattle | recvBoxesPrize({batchId,taskId}) | ⚠️(要点赞) |
| 攒档 | 7601 | 花开有券 | ActFlowerCouponCtrl@8566762 | actFlowerCoupon | c_actFlowerCoupon | recv({batchId,tierId}) / recvTaskRwd | ✅(限时窗) |
| 攒档 | 5501 | 卡册 | ActCardCollectCtrl@8520294 | actCardCollect | c_deckBook / c_deckDraw（本地） | recvBoxReward / recvTaskReward / recvCollectReward | ✅ |
| 小游戏 | 4701 | 花漾物语 | ActElimCtrl@8473670 + ActElimMgr@8474740 | actElim | c_actElim | openBox + move/enter | ⚠️/❌ |
| 小游戏 | 5401 | 鱼乐无穷 | ActGame2048Ctrl@8481231 | actGame2048 | c_act2048 | openBox + move | ⚠️/❌ |
| 小游戏 | 5601 | 香卉甜糕 | ActDessertCtrl@8489121 | actDessert | c_actDessert | openBox + gameSync | ⚠️/❌ |
| 小游戏 | 5602 | 梳丝引线 | ActSpoolCtrl@8490085 | actSpool | c_actSpool 28 行 + 超长 meta | openBox + gameSync | ⚠️/❌ |
| 小游戏 | 5603 | 喵铺消消 | ActCabinetCtrl@8463100 | actCabinet | c_actCabinet 44 行 | openBox + gameSync/useItem/switchModle | ⚠️/❌ |
| 小游戏 | 5604 | 行蚁搬画 | ActAntMovingCtrl@8491269 | actAntMoving | c_actAntMoving | openBox + gameSync | ⚠️/❌ |
| 小游戏 | 6801 | 田园奇趣 | ActMerge2Ctrl@8500979 + ActMerge2Mgr@8503007 | actMerge2 | c_actMerge2Item/Map/Order/Reward | openBox + move/useItem | ⚠️/❌ |
| 小游戏 | 9001 | 九色灵鹿 | ActJiuSeLuCtrl@8506815 | actJiuSeLu | c_dunHuangDeer 172 行 | recvRwd / recvClearRwd / recvSpecialRwd / drawExtraRwd | ✅(待验) |
| 抽奖 | 5001 / 5003 / 6601 等 | 抽奖活动 / 常驻抽奖 / 装扮抽奖 | ActDrawCtrl@8468926、ActRegularDrawCtrl@8563254、ActDrawZbCtrl@8517193 等 14 个 | actDraw 等 | c_actDrawTerm 45 行 / c_actDrawPool 等 | draw({batchId,count}) —— **消耗代币** | ❌/⚠️ |
| 充值 | 5702 / 9102 等 | 时光商店-VIP / 身有彩翼充值档 | ActVipTimeShopCtrl@8493781、ActSpringTotRchgCtrl@8511893 等 | — | c_act* | giftBuy / recvTLAward —— **付费** | ❌ |
| 渠道 | 8301 / 8302 / 4201-4204 | 芭芭农场 / 小鸡大厨 / 芬芳献礼 / 种花赢奶茶·水果 | ActZFBBbFarmCtrl@8505952 等、ActRealFlowerCtrl@8510498 等 | — | — | **渠道限定或买真花** | ❌ |

### 3.2 其余活动（约 110 个）：有模板、有入口、但本手册只做「有没有可领接口」的机器判定

机器可读全表见 `runtime/tmp/gameplay-activity/out-sweep.txt`（每个 `Act*Ctrl` 的 claim RPC / action RPC / 是否含 `gs.usr.share` 广告 / 是否含 giftBuy·rchg 付费）与 `index-tmptype-entry.json`（tmpType → 入口 UI 类）。
**注意区分两种「没有自己的领取方法」**：(a) 类体内一个 `gs.*` 都没有、但**继承**了父类的 `gs.<iface>.recv`（77 个，见 §8.1，例如 `ActQixiCtrl`、`ActAutumnCtrl`、`ActHalloweenCtrl`、`ActNightDreamCtrl`、`ActFortuneCtrl`、`ActSpringOutingCtrl`、`ActFirstDayCtrl`、`ActWishTreeCtrl`、`ActRainbowCloudCtrl`、`ActSachetCtrl`、`ActRavineCtrl`、`ActSilkDrawCtrl`、`ActSilkGameCtrl`、`ActSpaceCtrl`、`ActStarFmlCtrl`、`ActLanternFestival26Ctrl`、`ActAnniv26SignCtrl`）—— 这些**是可领取的**；(b) **连 iface 都没有、彻底无接口**的只有 **39 个**：`ActGylMgr`、`ActCtrlMgr`、`ActSpringFesFireMgr`、`ActAnnivButterflyMgr`、`ActGameMerge2GuideMgr`、`ActNoticeMgr`、`ActTmpMgr`、`ActShopRcdMgr`、`ActShopRcdCtrl`、`ActRankCtrl`、`ActMgr`、`ActBaseCtrl`、`ActBaseDrawCtrl`、`ActBaseDrawBoxCtrl`、`ActLittleGameCtrl`、`ActBaseFestivalDrawCtrl`、`ActTotalStatMgr`、`ActDrawGiftCtrl`、`ActElimMgr`、`ActGame2048Mgr`、`ActDailyGiftMgr`、`ActDailyGiftCtrl`、`ActMerge2Mgr`、`ActCallBackCtrl`、`ActIPDmdGiftCtrl`、`ActDeckBaseCtrl`、`ActDeckRcdCtrl`、`ActDeckMgr`、`ActDeckTradeCtrl`、`ActDeckTradeMgr`、`ActBigHeartBaseCtrl`、`ActBigHeartCtrl`、`ActBigHeartMgr`、`ActBigHeartTradeCtrl`、`ActBigHeartTradeMgr`、`ActAnniv26LetterMgr`、`ActCJ26Ctrl`、`ActFlowerInviteCtrl`、`ActElimMapMgr`（其中 `ActCallBackCtrl`/`ActFlowerInviteCtrl`/`ActDeck*`/`ActBigHeart*`/`ActCJ26Ctrl` 是**业务上真没有领取接口**的，其余是 Mgr 基类或纯商店类）。

> 检验：扫描 163 个 `Act*Ctrl/Mgr` 类 ⇒ **47 个自己定义 claim RPC（57 条）**，**77 个只继承 `gs.<iface>.recv`**，其余 **39 个**完全无接口（其中多数是 `*Mgr` 单例或纯商店类）。

---

## 4. 五个「当日型」活动逐个拆（会永久丢，最高优先级）

> 用户点名的 5 个：公会红包 / 红包雨 / 助力家业 / 为紫打call / 妈妈来电。
> 实测后要先纠一个认知：**这 5 个里只有 3 个是严格的「当日归零」**（红包雨、为紫/玛玛/助力的每日免费道具），
> **公会红包不吃每日重置**（抢完即止，活动期内存量稀缺），**助力家业还有额外的任务型领取**。
> 「妈妈来电」= `c_act` 里的 **5802 玛玛花园**（`actMamaCall`，道具「猫爪灯牌」、币「喵爪币」），与 5801 为紫打call 是同一套模板代码。

### 4.0 五者速览

| 活动 | tmpType | ctrl / iface | 核心 RPC | 空手能领吗 | 错过机制 |
|---|---|---|---|---|---|
| 公会红包 | 5902 | `ActFmlRedEnvelopeCtrl@8513275` / actFmlRedEnvelope | `pick({batchId,id})` | **能**（零成本） | 抢完即止；活动结束永久消失 |
| 红包雨 | 5901 | `ActRedpacketCtrl@8494642` / actRedpacket | `redPacketRecv({batchId,idx})` | **能**（但必须在时间窗内） | **时间窗过即丢，当日次数不累积** |
| 为紫打call | 5801 | `ActYzCallCtrl@8496835` / actYzCall | `dailyRecv({batchId})`、`draw({batchId,count})` | 每日免费拿 3 个道具 ✅；档位奖要先投 | 当日免费不累积；档位分未达永久拿不到 |
| 玛玛花园(妈妈来电) | 5802 | `ActMamaCallCtrl@8497900` / actMamaCall | 同上 | 同上 | 同上 |
| 助力家业 | 7201 | `ActJyCallCtrl@8504711` / actJyCall | `dailyRecv`、`draw`、`gs.act.recv` | 每日免费 + 任务领奖 ✅ | 同上 |

### 4.1 公会红包（tmpType 5902）

1. **入口**：公会主界面 `PFmlMainUI._fmlRedPacketIsOpen@2818089`；公会聊天里的红包消息 `PChatMsgCell_fmlRedPack._tap_btn_redpacket@1071253`（`sysMsgContentKey==="fmlRedPacket"`）；抢红包列表 `PFmlRedPacketBagGrabPanel@3043833`；单个详情 `PFmlRedPacketRecvDlg@3051046`。
   **出现条件**：`actMgr.getShowActByTmpType(5902)` 存在 **且 `getPhase(0)===2`** **且已加入公会**（`Red_fmlRedPacket.logic_canGet@421346` 第一句就是 `!this.gMgr.fmlMbCtrl.hasFml()` 直接返回 false）。
2. **一句话玩法**：公会里有人用「公会红包道具」发红包，红包里是元宝，公会成员点开抢，先到先得、发完为止。
3. **要做的动作**：点公会主界面/聊天/列表里的红包 → `PFmlRedPacketRecvDlg` → `_tap_btn_recv@3051991` → `pick({batchId, id})`。**没有任何前置动作**。
4. **前置成本**：**抢红包 = 0**。发红包才要道具：`c_redEnvelope` 实解 6 行 —— 
   - `id=2001` 公会红包(小) `content=88` `num=[5,5,10]` `change=[[11,8800]]`
   - `id=2002` 公会红包(中) `content=188` `num=[8,8,20]` `change=[[11,18800]]`
   - `id=2003` 公会红包(大) `content=388` `num=[10,10,30]` `change=[[11,38800]]`
   - `id=2004/2005/2006` 与 2001/2002/2003 同数值，但 `c_item` 说是「周年庆红包」，`getWays=[177]`（身有彩翼）。
   `c_item` 原文说明：「节日红包活动道具，使用后可向公会成员发放红包(内含 88 元宝)，**发放红包不会消耗自身元宝**，活动结束后消失」。
   `num` 语义（`PFmlRedPacketSendDlg._updateLimitNum@3056325` 实解）：`num[0]` = 默认份数，`[min,max]` 再按公会人数 `fmlCtrl.d.mbCnt` 收窄。
5. **刷新周期**：**不吃每日重置**。判定只看红包自身状态：`status===2`（未抢光）且 `receive[我]` 不存在。活动 `getPhase!==2` 时 `pick` 会被 `MSG 256` 拦（`_tap_btn_recv` 内）。**错过 = 别人抢光或活动结束，永久消失，无补领接口**。
6. **收益明细**：抢到的元宝数 = `receive[我].d`；`totalPickDmd` 汇总本活动累计。`pick` 返回 `actFmlRedEnvelopeTot.detail`（含所有人的 `receive` 明细），可据此判断「抢没抢到、抢了多少」。
   `change=[[11,8800]]` 的 `11` = **金币**（不是元宝，`c_rwd` 口径一致），语义**未验证**（怀疑是发送者的金币返还或校验位）。
7. **收益最大化的关键**：这是 5 个里唯一「**零成本 × 高单价**」的（88/188/388 元宝/份）。
   关键动作 = **高频扫 `redList`，发现 `status===2 && !receive[我]` 立刻 `pick`**。别人也在抢，慢一步就没了。**不需要先做任何动作。**
8. **自动化判定：✅ 纯领取可做**。缺的只有一件事 —— 数据源 `actFmlRedEnvelopeTot` 是**同步包顶层独立字段**（不是 `actTot.` 下），`actFmlRedEnvelopeCtrl._onSyncData@8513275` 直接读 `e.actFmlRedEnvelopeTot`。
   ⚠️ 注意：`$limit=40` **不是领取上限**，是祝福语字数上限（`_tap_btn_send@3056795`：`UT.getWordNum(msg) > $limit → MSG 2028`）。前序 spec §2.3 第 52 条把它当作奖励上限，此处**纠正**。

### 4.2 红包雨（tmpType 5901）

1. **入口**：**没有「点进去」的入口，它是自动飘落的覆盖层**。`RedPacketMgr._checkShowRedPacket@1244235` 每 10 秒（`mo.setInterval(this._checkMarquee,this,1e4)`）检查一次；条件齐了就直接 `uiMgr.show("comm/redpacket/RedPacket")`（`PRedPacket@1239425`，`_showMax=15` 同屏上限）。
   面板 `PRedpacketPanel@4204201` 只是「看看还剩几次 + 奖池」。系统开关 `sysOpenCtrl.isOpen("act_redpacket")` 是硬门槛。
2. **一句话玩法**：活动期的固定时间窗里，屏幕上方飘红包，点中随机给奖励；每个时间窗每天有若干次免费，点完为止。
3. **要做的动作**：`PRedPacketItem._tap_grp_gift@1238862` 五步：
   (a) `!isSendPeriod()` → `MSG 4007`（不在时间窗）；
   (b) `!getLeftCount()` → `MSG 3827` + 移除；
   (c) 客户端摇「飞走」：`a = mo.NUM.rand(getRateArr()[0]/100, getRateArr()[1]/100)`，若 `mo.NUM.rand(1,100) <= a` → `MSG 3828` 且 **不发请求**；
   (d) `redPacketRecv(batchId, idx)`，其中 `idx = isSendPeriod()[0]` = **当前时间窗在 `getPeriod()` 数组里的下标**；
   (e) 回调里弹 `$usrTot.oi.bi` 的获得明细。
4. **前置成本**：免费（`getFreeNum()` 次/窗）。`getFreeNum()@8494642` = `actTmpMgr.getMb(tmpId).d.ext.freeNum` —— **服务端模板字段，静态配置里没有**。
   时间窗同样来自服务端模板：`getPeriod()` = `boxes[i][1]`（起始小时）与 `boxes[i][2]`（持续分钟）。
5. **刷新周期**：`getLeftCount = max(freeNum - tdyCount, 0)`；`calIsRefresh(recvTime)` 为真则 `tdyCount=0` ⇒ **每天 00:00 重置**；时间窗由模板决定（模板里可以有多个窗）。
   **错过 = 该窗口次数当天作废，绝不累积**；活动期一过就再也没有。**这是 5 个里最硬的当日型。**
6. **收益明细**：奖池结构 `boxes[i][0]` 是字符串，`getRedRwdList@8494642` 按 `;` 拆成多段，每段 `a,b,c` = `[itemId, 数量, 权重]`。
   `PRedpacketPanel._onEnter@4204429` 另从 `boxes[0][5]` 拆「金额档位区间」（形如 `d~_`），用于展示分组。
   **具体奖池数字在服务端模板里，本机静态配置查不到 ⇒ 未验证。**
   `getRateArr()` = `[boxes[0][3], boxes[0][4]]` = 「飞走判定」的百分比区间（也来自模板）。
7. **收益最大化的关键**：**必须卡时间窗**。要在 `isInTimeArr` 为真的窗口内、把 `freeNum` 次数用满。因为 `idx` 是窗口下标，多窗口活动要按当前窗口算对 `idx`。
   **只领奖励够不够？够。** 这条是纯免费领取，没有任何前置动作。
8. **自动化判定：✅ 纯领取可做**（协议层）。`gs.actRedpacket.redPacketRecv {batchId, idx}`。
   ⚠️ 三个风险点：(i) `idx` 必须等于「当前窗口下标」，算错会被服务端拒（应有错误码，**未验证**）；(ii) 客户端那道 `rand(1,100)<=a` 的飞走判定是**纯客户端表现**，绕过它就等于跳过客户端的门（服务端是否也摇一次**未验证**）；(iii) 免费次数有上限，爆发式连点除了打满次数没有额外收益，但会留下高频请求特征。

### 4.3 为紫打call（tmpType 5801）

1. **入口**：福利侧边入口代理 `PWelfareEntranceProxy_3016.dchg@4125018`（`getShowActByTmpType(5801)`，且剩余 ≤15 天时显示倒计时）→ 面板 `PActYzCallPanel@4206961`；红点 `Red_actYzCall.registerAll@557037`（条件名 `actYzCall.call` / `actYzCall.shop` / `actYzCall.box`）。
   不出活动公告弹窗（`PActNoticeUnionDlg.ignoreActTypeMap` 里 `5801=1`，@1872478）。
2. **一句话玩法**：用「荧光棒」给偶像打 call，投入一次涨一点总热度，热度到某个档就拆一次该档的加权盲盒奖励；投入还返「紫米币」当活动商店兑换币。
3. **要做的动作**：面板 `_tap_btn_call@4211918` → `draw(batchId, count)`（`count` 由 `_updateCkbList@4208210` 给的两档 `[5,10]` 决定）→ 消耗荧光棒 → 回调 `_drawEnd@4212565` 展示 `$usrTot.oi.actBi` 获得的物品 → `_refreshNodeDataList` 重算档位。
   **必须做的动作 = `draw`（投荧光棒）**，不投就没有热度分，档位永远不涨。
4. **前置成本**（`c_actYzCall` meta 实解，数据行 0 行）：
   - `$itemID=1034`（荧光棒）；`$supportCost=[1034,1]` = 每次投入消耗 1 个；
   - 一次 `draw` 的 count ∈ {5, 10} ⇒ 一次消耗 5 或 10 个荧光棒；
   - 荧光棒来源：`c_item[1034].getWayText="前往种植"`（`getWays=[7]`，即种花产出）；**另有每日免费 3 个**（`$dailyGetItem=[1034,3]`）；
   - `$dailyMaxItem=20` = 每日最多用 20 个；`$maxItemNum=345` = 活动期累计上限（`getMaxItemNum@8496835` 优先读服务端模板 `ext.maxItemNum`，否则用 meta 值）。
5. **刷新周期**：**每天 00:00**（`getTdyCnt@8496835` 用 `UT.calIsRefresh(ext.yzCallData.lgTime)`；`UT` 默认重置时刻 `__resetHour=0/__resetMinute=0`）。
   免费 3 个荧光棒 **当天不领就作废**（`_dailyRecv@4209296` 判 `ext.yzCallData.drTime` 是否等于今天）。档位分不随日重置（是整个活动期累计，`$maxItemNum` 封顶）。
   **错过 = 每日免费道具当天丢；档位分没投够，那一档永久拿不到（活动结束无补领接口）。**
6. **收益明细**：
   - `$supportRwd=[1118,100]` → 每投一次额外给 **紫米币 ×100**（`c_item[1118]`：「为紫打CALL活动获得，可用于兑换活动奖励」）；
   - 每日免费：`$dailyGetItem=[1034,3]` → **荧光棒 ×3/天**；
   - 档位奖：`actTmp.d.boxes[m] = [rwdId, 权重, 奖励串]`，累计热度分 `cValue = actTotalStatMgr.getStatValue(batchId)`，`isRecv = act.d.boxes.indexOf(rwdId) > -1`（`_refreshNodeDataList@4209906`）；**具体档位阈值/奖励在服务端模板里 ⇒ 未验证**；
   - `$change=180` 在 `game.js` 里 **0 处被读取** ⇒ 语义未验证（疑似服务端汇率/兑换参数）。
7. **收益最大化的关键**：(i) **每天必领 `dailyRecv`**（3 个荧光棒白拿）；(ii) 荧光棒**攒到 10 的整数倍再投**（只有 5/10 两档，投 10 少发一半请求）；(iii) `$maxItemNum=345` 是硬顶，投满即止，不要再买道具；(iv) 档位奖是**按累计分拆的加权随机**，不是「先到先得」，所以早投晚投对最终收益无差，只影响能不能在活动结束前投满。
   **只领奖励够不够？不够。** 只有 `dailyRecv` 的 3 个/天是纯领，档位奖必须先 `draw`。
8. **自动化判定**：
   - `gs.actYzCall.dailyRecv {batchId}` —— **✅ 纯领取可做**（面板 `_initUI` 里就是这么自动调的，等价行为）；
   - `gs.actYzCall.draw {batchId, count}` —— **⚠️ 需要动作支持**：要读背包 1034 数量（`getBagItem@8202414`）、判 `drawData.drawCnt < getMaxItemNum()`、判当日用量 < 20。这三个判据都在 `ext.yzCallData` / `ext.drawData` 里，同步包能拿到。

### 4.4 玛玛花园（tmpType 5802，即用户说的「妈妈来电」）

1. **入口**：面板 `PActMmCallPanel@4258654`（`_onEnter@4259200`）；红点 `Red_actMmCall.registerAll@559454`（`actMmCall.call` / `actMmCall.box`）。不出公告弹窗（`ignoreActTypeMap` 里 `5802=1`）。
2. **一句话玩法**：和「为紫打call」**同一套模板代码**，只是道具/币换皮 —— 用「猫爪灯牌」应援，涨热度分拆档位盲盒，返「喵爪币」。
3. **要做的动作**：`_tap_btn_call@4263393` → `draw(batchId, count)`；`count` 只有一档 `[10]`（`_updateCkbList@4260023`）⇒ **一次固定投 10 个**。
4. **前置成本**（`c_actMamaCall` meta）：`$itemID=1047`（猫爪灯牌）、`$supportCost=[1047,1]`、`$dailyGetItem=[1047,3]`、`$dailyMaxItem=20`、`$maxItemNum=325`、`$supportRwd=[1125,100]`（喵爪币 ×100）。来源同样「前往种植」（`c_item[1047].getWayText="前往种植"`）。**没有 `$change` 字段。**
5. **刷新周期**：与 4.3 完全一致（`ext.mamaCallData.lgTime` 判每日）。**错过机制同 4.3。**
6. **收益明细**：紫米币换成 **喵爪币 ×100/次投入**（`c_item[1125]`：「玛玛花园活动获得，可用于兑换活动奖励」）；每日 **猫爪灯牌 ×3**；档位奖在服务端模板 `boxes`（**未验证**）。
7. **收益最大化的关键**：同 4.3，但**单次投入固定 10 个**，所以要按 10 攒；`$maxItemNum=325` 是硬顶。
8. **自动化判定**：`dailyRecv` ✅ 纯领取；`draw` ⚠️ 同 4.3（判据在 `ext.mamaCallData` / `ext.drawData`）。

### 4.5 助力家业（tmpType 7201）

1. **入口**：面板 `PActJyCallPanel@4214226`（`_onEnter@4215630`）；红点 `Red_actJyCall@562806`（`logic_call` / `logic_box`）。
2. **一句话玩法**：用「助力卡」给家业添烟火热度，热度分到档拆盲盒；**另外有一组「热度任务」按进度直接领奖**。
3. **要做的动作**：两套 ——
   - 投卡：`_tap_btn_call@4221308` → `draw(batchId, 10)`（`_updateCkbList@4216707` 只有 `[10]` 一档）；
   - 领任务：`PActJyCallTaskIR._recvTask@4226087` → `actMgr.getMb(batchId).taskRcdMgr.getMb(0).recv(taskId)` → `gs.act.recv {batchId, taskIdx:0, taskId}`。任务列表来自 `actTmp.d.tasks[0].items`（服务端模板），进度 `progress`、已领 `recvMap`（`_refreshHeatTaskList@4219477`）。
4. **前置成本**（`c_actJyCall` meta）：`$itemID=1041`（助力卡）、`$supportCost=[1041,1]`、`$dailyGetItem=[1041,3]`、`$dailyMaxItem=20`、`$maxItemNum=400`、`$stickRate=[[1,400],[2,400],[3,400],[4,400],[5,400]]`、`$change=180`。
   **注意：`c_actJyCall` 没有 `$supportRwd`** ⇒ 这活动**不返活动币**，只涨热度/给档位奖。
5. **刷新周期**：投卡部分同 4.3（`ext.actJyCallData.lgTime` 判每日 00:00）；**任务部分跟随任务的刷新周期**（在服务端模板 `tasks` 里，**未验证**是每日还是活动期一次性）。**错过机制同 4.3，且任务奖若按日刷新也是当日报废。**
6. **收益明细**：`$dailyGetItem=[1041,3]` → 每日免费 **助力卡 ×3**；档位奖在服务端模板 `boxes`（**未验证**）；任务奖在 `actTmp.d.tasks[0].items[i][4]`（奖励串，`UT.transIItemCountData` 解析，**未验证具体值**）。
   `$change=180` 同样在 `game.js` 里 0 处被读取（未验证）。
7. **收益最大化的关键**：(i) 每天必 `dailyRecv`；(ii) **任务奖是纯领**，只要进度够就领，优先级高于投卡（零成本）；(iii) 投卡按 10 个一档，`$maxItemNum=400` 封顶。
8. **自动化判定**：
   - `gs.actJyCall.dailyRecv {batchId}` —— ✅ **纯领取**；
   - `gs.act.recv {batchId, taskIdx:0, taskId}`（任务奖）—— ✅ **纯领取**（进度服务端算，`PActJyCallTaskIR` 只发 recv）；
   - `gs.actJyCall.draw {batchId, count}` —— ⚠️ 需要动作支持（同 4.3）。

---

## 5. 「攒积分/攒币 → 按档领取」型（收益主力，多为纯领取）

> 这一类是**收益/成本比最高**的活动族：奖励按固定档位表发，不需要「抢」，不需要真人操作，进度服务端算。
> 通用形态：`recv({batchId, idx})` / `recvBoxesPrize({batchId, taskId})` / `recvTaskRwd({batchId, taskId})`。

先统一道具口径（`c_item` 实解，后文奖励都按这个翻译）：

| itemId | 名称 | 用途 |
|---|---|---|
| 1 | 元宝 | 硬通货 |
| 7 | 水滴 | 种花资源 |
| 11 | 金币 | 买地/解锁花架/升级花/买培育道具 |
| 1001 | 加速卡 | 立即收获 |
| 1002 | 花坊币 | 花坊换种子 |
| 1003 | 雇佣书 | 珍珠采集雇人 |
| 1006 | 珍珠 | 开秘宝 |
| 951 / 952 / 953 | 每日活跃礼包 | 分别 = 金币 1000+加速卡 5 / 金币 2000+花坊币 5 / 金币 5000+雇佣书 2 |
| 954 / 955 / 956 / 957 | 随机药剂 / 随机肥料 / 随机土壤 / 随机培育材料 | 随机各得其一 |
| 1103 | 花蜜 | 百花成蜜兑换币 |
| 1104 | 点赞卡 | 争芳斗艳点赞道具 |
| 1107 / 1108 / 1109 | 集芳笺 / 花史残页 / 瓷韵碎片 | 三大兑换币 |
| 1117 | 幻彩花珀 | 寻梦抽奖代币 |

### 5.1 活动官员（`actOfficials`，最高固定元宝产出）

> tmpType 由 `c_act.extParams[0]`（子类型 1/2）驱动，`ActOfficialsCtrl._onEnterGame@8212844` 扫 `ACT.getActTypeClassify(3)` 建映射；没有单一 tmpType。

| # | 问题 | 答案 |
|---|---|---|
| 1 | **入口** | 活动面板里的「官员/赐福」页；红点 `initRedCtrl@8212844` 按 `act_<tmpId>` 注册（`task`/`rank`/`buy`/`shop` 四组）。进面板先 `enter({batchId})`。 |
| 2 | **一句话玩法** | 全服/公会一起攒「官员积分」（燃放礼炮、送知己、冲榜、商店消费都给分），分数到了 20000/45000/…/3295000 这 10 档就逐档领固定元宝+金币+礼包。 |
| 3 | **要做的动作** | 涨分只有三条路（都**不是**领取动作）：`useItem({batchId,itemId,useNum})` 燃放礼炮（301~304）或赠送知己（306~309）；`buyItem({batchId,itemId,buyNum})` 商店买礼炮；冲榜行为。**领奖本身只要 `recvGrpReachPrize({batchId,taskId})`。** |
| 4 | **前置成本** | `c_actOfficialsItem` 实解：301 `cost=[11,100]`（金币 100）`dayexChance=10` `storage=10`；302 `cost=[1,20]`（元宝 20）`dayexChance=20` `storage=20`；303/304/306~309 **无 cost 字段**（只能从活动产出/商店拿）。每次燃放给 `rankScore` 5/10/20/40（= 官员积分），另「有几率获得赐福礼包」（**概率在服务端，配置无**）。 |
| 5 | **刷新周期** | `c_actOfficials.$openTime=[[0,0],[24,0]]` = **全天开放**（活动开着的时候 0 点到 24 点都能玩）；`dayexChance` 是「每日兑换次数」，按 `UT.calIsRefresh` **每日 00:00 重置**（`buyItem` 的 redCtrl 用 `mo.DATE.now()` 与 `bms/ems` 比较 + `dayexChance` 上限）。错过：活动期结束即无法回访，**无补领接口**。 |
| 6 | **收益明细** | 见下方 20 档全表。**元宝合计 5,500 / 种类型**（type1 + type2 = 11,000），金币 55 万 + 550 万。 |
| 7 | **收益最大化关键** | **分数是分组共享的**（`ActOfficialsCtrl._onSyncData@8212844` 读 `actTot.officialsGrpScoreMap[batchId]`，字段名里的 `Grp` = 分组；分组划分见 `ActCtrl.getGrpInfo@8202414` 的 `commonCfg[8].cActGroupCfg` + `UT.getGsIdx(uid)`）。所以你「不花钱也能领」——只要**同组**其他人把分推上去。**只领奖励完全够**，这是全族里最纯粹的「白拿」。真正要做的只有：在活动期结束前把**已达标的档位全部 `recvGrpReachPrize` 领掉**。 |
| 8 | **自动化判定** | **✅ 纯领取可做**。`gs.actOfficials.recvGrpReachPrize {batchId, taskId}`，`taskId` = `c_actOfficials.id`（101~110 / 201~210）。达标判据：`score >= stageScore`（分数从 `actTot.officialsGrpScoreMap` 读）；已领判据：`taskRcdMgr.getMb(0).d.recvMap`。**不需要 `useItem` / `buyItem`。** |

**`c_actOfficials` 20 档全表（实解）**：

| taskId | 名称 | type | 分数阈值 | 礼包 | 元宝 | 金币 |
|---|---|---|---|---|---|---|
| 101 | 身体健康 | 1 | 20,000 | 951 | 100 | 10,000 |
| 102 | 心想事成 | 1 | 45,000 | 952 | 200 | 20,000 |
| 103 | 财源滚滚 | 1 | 75,000 | 953 | 300 | 30,000 |
| 104 | 阖家欢乐 | 1 | 125,000 | 954 | 400 | 40,000 |
| 105 | 欣欣向荣 | 1 | 195,000 | 955 | 500 | 50,000 |
| 106 | 五谷丰登 | 1 | 295,000 | 956 | 600 | 60,000 |
| 107 | 万众一心 | 1 | 495,000 | 957 | 700 | 70,000 |
| 108 | 军强马壮 | 1 | 795,000 | 903 | 800 | 80,000 |
| 109 | 日新月异 | 1 | 1,295,000 | 904 | 900 | 90,000 |
| 110 | 国泰民安 | 1 | 3,295,000 | 905 | 1000 | 100,000 |
| 201 | 萍水之交 | 2 | 20,000 | 951 | 100 | 100,000 |
| 202 | 布衣之交 | 2 | 45,000 | 952 | 200 | 200,000 |
| 203 | 意气相投 | 2 | 75,000 | 953 | 300 | 300,000 |
| 204 | 情投意合 | 2 | 125,000 | 954 | 400 | 400,000 |
| 205 | 心照神交 | 2 | 195,000 | 955 | 500 | 500,000 |
| 206 | 患难之交 | 2 | 295,000 | 956 | 600 | 600,000 |
| 207 | 莫逆之交 | 2 | 495,000 | 957 | 700 | 700,000 |
| 208 | 生死之交 | 2 | 795,000 | 903 | 800 | 800,000 |
| 209 | 刎颈之交 | 2 | 1,295,000 | 904 | 900 | 900,000 |
| 210 | 生死与共 | 2 | 3,295,000 | 905 | 1000 | 1,000,000 |

> 配置异常提示：`id=105` 与 `id=205` 的第 2 项奖励写成 `[500]`（**缺 itemId 的单元素数组**），按同族规律应为 `[1,500]`（元宝 500）。若按字面解析会得到无效项。这说明**实现时必须对 `reward` 做「长度<2 则跳过」的防御**。
> `903/904/905` 在 `c_item` 表里**查不到**（`c_item` 只有到 957 的可查行）⇒ 高档礼包具体内容**未验证**。
> `$total=[10,10]` = 每子类型 10 档；`$useItems=[[301,302,303,304],[306,307,308,309]]` = type1 用「礼炮」线、type2 用「知己」线。

### 5.2 折纸寄思（tmpType 5201，`actPaper`）

| # | 问题 | 答案 |
|---|---|---|
| 1 | **入口** | `Red_actNational2025.registerPaper@444066` 红点 → `PPaperGameDlg`（`_showGameEnd@4079031`）小游戏 → `PPaperRewardCell._tap_grp_rwd@4073833` 领档；任务页 `PPaperTaskCell._tap_btn_get@4081891` / `PPaperTaskDlg@4083016`。 |
| 2 | **一句话玩法** | 花 3500 金币买「折纸」→ 折成「纸鹤」（一次 1/10/50 个）→ 纸鹤累计到档位 → 按档领**加权随机**的 24 组奖励之一。 |
| 3 | **要做的动作** | `recvGamePrize({batchId,count})`（折纸→纸鹤，`count ∈ $costMultiple=[1,10,50]`）→ 纸鹤涨 → `recv({batchId,idx})` 按档领。**必须先把 1312 折成 1313，`recv` 才有东西可领。** |
| 4 | **前置成本** | `c_actPaper` meta：`$itemId=1312`（折纸）、`$progressItem=1313`（纸鹤）、`$costMultiple=[1,10,50]`。`c_item[1312].change=[[11,3500]]` ⇒ **折纸单价 = 金币 3500**。另做完所有任务有 `$allTaskRwd=[[1309,1]]`（灵龙玉 ×1）。 |
| 5 | **刷新周期** | 任务部分每日刷新（`$countdown=3` 疑似倒计时天数，**未验证**）；纸鹤与档位是活动期累计。错过：档位奖是「达标型」，**活动期内任何时候可补领；活动结束即失去**。 |
| 6 | **收益明细** | `$reward` **24 组加权池**（`[itemId, 数量, 权重]`）：雇佣书 1~4（权重 298/241/120/33）、水滴 10~40（450/360/150/90）、金币 2000~10000（1201/1050/450/297）、加速卡 10~40（1022/898/387/258）、花坊币 10~40（598/522/224/151）、随机药剂/肥料/土壤/培育材料 各 1（300×4）。**权重合计 = 6,000+，所以每档大概率拿到水滴/金币**。`$change=[11,3500]` = 折纸定价。 |
| 7 | **收益最大化关键** | 折纸**必须用金币买**（3500/个），所以这是「金币换随机活动奖」的兑换器。**只在金币富余时做**；`$costMultiple=50` 一档最省点击。档位奖是加权随机，**不存在「挑档位」空间**。**只领不够 —— 必须先折纸鹤。** |
| 8 | **自动化判定** | `recv({batchId,idx})` 与 `recvTaskPrize({batchId})` 都是 ✅ 纯领取；`recvGamePrize({batchId,count})` 是 **⚠️ 消耗型**（要花金币买折纸），建议默认关。**结论：领取部分 ✅，生产部分 ⚠️ 需金币预算闸门。** |

### 5.3 百花成蜜（tmpType 4001，`actHoney`）

| # | 问题 | 答案 |
|---|---|---|
| 1 | **入口** | `Red_actHoney.registerAll@429008`；`PActHoneyItem._onEnter@3206528`（档位单元）、`PActHoneyShopCell._tap_btn_get@3212291`（商店）、`PActHoneyGiftDlg@3213222`。 |
| 2 | **一句话玩法** | 采蜜/攒「花蜜」(1103)，花蜜到档按档领随机量的花蜜收益箱，花蜜再拿去商店兑换。 |
| 3 | **要做的动作** | `recv({batchId, idx})` 逐档领。**档位达标靠花蜜产出（任务/种植），不是点出来的。** |
| 4 | **前置成本** | `c_actHoney` 5 行 = 5 个档位，`honeyWgt` = 1000/3000/4000/5000/6000；meta `$moneyId=1103`（花蜜）、`$honeyRate=[[1,1000],[2,3000],[3,4000],[4,5000],[5,6000]]`。**具体档位阈值在服务端模板，配置无 ⇒ 未验证。** |
| 5 | **刷新周期** | 活动期累计（无日重置字段）；错过 = 活动结束即失去。 |
| 6 | **收益明细** | 每档产出花蜜 1000 / 3000 / 4000 / 5000 / 6000（`honeyWgt`，即档位 1~5 的产量）。**额外奖励（元宝/道具）在服务端模板，未验证。** |
| 7 | **收益最大化关键** | 纯达标型，无时间压力，**把 `recv` 全领完即可**。 |
| 8 | **自动化判定** | **✅ 纯领取可做**：`gs.actHoney.recv {batchId, idx}`。另 `resetGiftCd`/`giftBuy` 为付费路径 → ❌。 |

### 5.4 花笺集芳（tmpType 4002，`actCyclicNote`）

| # | 问题 | 答案 |
|---|---|---|
| 1 | **入口** | `Red_actCyclicNote.registerAll@433880`；`PActCyclicNoteProgress._onEnter@3301218`（进度档）、`PActCyclicNoteTaskCell._updateCostInfo@3304531`（任务）、`PActCyclicNoteGiftCell@3308031`/`PActCyclicNoteGiftDlg@3311679`（礼包，付费）、`PActCyclicNoteShopCell@3317794`（商店）。 |
| 2 | **一句话玩法** | 每天开一组「集芳任务」（35 条任务里按组分权重抽），花元宝或做动作把任务做完 → 得「集芳笺」(1107) → 集芳笺到档领奖。 |
| 3 | **要做的动作** | 任务要 `recvTaskRwd({batchId,taskId})` 或 `directRecvTaskRwd({batchId,taskId})`；档位要 `recv({batchId,idx})`；刷新任务 `reRandomTask({batchId,taskId})`（花元宝）；开任务槽 `unlockTaskSlot({batchId,slotId})`。 |
| 4 | **前置成本** | `c_actCyclicNote` **35 行任务**：`{group:1~5, type=c_task_type, value=需要次数, reward=[[1107,n]], weight, finishCost=[[1,9]]~[[1,30]]}`。`finishCost=[[1,9]]` = **花 9 元宝立即完成**（group 越高越贵：group1 9 元宝、group2 18 元宝…）。meta：`$refreshCost=[[1,2]]`（刷新 2 元宝）、`$groupRandom=[[1,35],[2,35],[3,15],[4,10],[5,5]]`（**组权重**）、`$dailyFinishTimes=-1`（不限次？）、`$taskNum=[[1,0,0],[2,1,30],[3,1,50]]`。 |
| 5 | **刷新周期** | 每日（`$dailyFinishTimes` 与 `$taskNum` 是每日任务模型；具体刷新时刻由服务端模板给，**未验证是否 00:00**）。错过：任务当日报废；档位是累计型，活动期内可补。 |
| 6 | **收益明细** | 任务奖励全是 **集芳笺 × n**，n 按 group 递增（group1 = ×1，group2 = ×2 …，见 `id=1001` reward `[[1107,1]]`、`id=2001` reward `[[1107,2]]`）。集芳笺再按档位换真奖（**档位表在服务端模板，未验证**）。 |
| 7 | **收益最大化关键** | **免费路线** = 只做那些 `type` 对应「本来就要做的事」的任务，不花 `finishCost` 的元宝。`weight:0` 的任务（如 `id=1002/1004`）**抽不到**，不必关心。档位能领就领。 |
| 8 | **自动化判定** | `recv({batchId,idx})` / `recvTaskRwd` / `directRecvTaskRwd` —— **✅ 纯领取可做**（任务进度服务端算）。`reRandomTask` / `unlockTaskSlot` / `resetGiftCd` / `giftBuy` 花元宝 → ❌ 默认关。注：`work/cyclic-note-state.mjs` 已有一份实现可参考。 |

### 5.5 莳花纪闻（tmpType 4003，`actCyclicStory`）

| # | 问题 | 答案 |
|---|---|---|
| 1 | **入口** | `Red_actCyclicStory.doEnter@436587`；`PActCyclicStoryPanel._onEnter@3325770`、`PActCyclicStoryProgress@3329031`（进度）、`PActCyclicStoryShopCell._tap_btn_buy@3331014`（商店）。 |
| 2 | **一句话玩法** | 「花史」主题的**交付订单**：交一组材料 → 得「花史残页」(1108) → 残页到档领奖；订单有 CD，可花元宝刷新/免 CD。 |
| 3 | **要做的动作** | 交单：`recvOrderRwd({batchId, orderIdx})`；换单：`reRandomOrder({batchId, orderIdx})`（花元宝）；去 CD：`removeOrderCd({batchId, orderIdx})`（花元宝）；档位领奖：`recv({batchId, idx})`。 |
| 4 | **前置成本** | `c_actCyclicStory` **4 行订单**（实解）：group1 `items=[[1108,8]] cost=80`；group2 `[[1108,9]] cost=90`；group3 `[[1108,10]] cost=100`；group4 `[[1108,12]] cost=120` —— 即**交 80/90/100/120 份材料，换 8/9/10/12 张残页**（净亏，因为材料本身值钱，实际是「材料→残页」的转化）。meta：`$expValue=12500`、`$goldValue=20000`、`$expValueMax=400`、`$exchangeNum=3`、`$refreshCd=1500`、`$refreshCost=[[1,100]]`（刷新 100 元宝）、`$cancelCdCost=[[1,1]]`、`$actChange1..4=50/500/20/63`、`$groupRandom=[[1,2000],[2,2500],[3,2500],[4,3000]]`。 |
| 5 | **刷新周期** | 订单有 CD（模板给），`$refreshCd=1500` 是换单 CD（秒）。档位累计型。错过：档位活动期内可补；订单当日没交是**机会成本**不是硬丢。 |
| 6 | **收益明细** | 每单给残页 8~12 张；残页按档换奖（服务端模板，**未验证**）。`$expValue=12500` / `$goldValue=20000` 疑为经验/金币兑换参数（**未验证语义**）。 |
| 7 | **收益最大化关键** | **只交「本来就要消耗的材料」对应的单**；`reRandomOrder` / `removeOrderCd` 都要元宝，**收益为负就别做**。档位能领就领。 |
| 8 | **自动化判定** | `recv` ✅ 纯领取；`recvOrderRwd` 是**消耗材料换残页** ⚠️（需要判断材料库存，且「值不值」要经济模型）。**默认建议只做 `recv` 部分。** |

### 5.6 碎玉成瓶（tmpType 4004，`actCyclicVase`）

| # | 问题 | 答案 |
|---|---|---|
| 1 | **入口** | `Red_actCyclicVase.registerAll@435635`；`PActCyclicVaseItem._onEnter@3340522`、`PActCyclicVaseShopCell._tap_btn_get@3346615`（商店）、`PActCyclicVaseHelpDlg@3339439`（帮助说明）。 |
| 2 | **一句话玩法** | 攒「瓷韵碎片」(1109)（来源：瓷韵礼包 / 售卖花艺），碎片到档按档领奖。 |
| 3 | **要做的动作** | `recv({batchId, idx})`。**没有独立的生产动作** —— 碎片来自卖花艺等常态行为。 |
| 4 | **前置成本** | **`c_actCyclicVase` 在本地配置里是 0 行 0 meta**（实解确认）⇒ 档位、碎片产出、兑换表**全部在服务端模板，静态不可解（未验证）**。`c_item[1109]`：「碎玉成瓶中获得，可用于兑换活动奖励」，`getWayText=瓷韵礼包|售卖花艺`。 |
| 5 | **刷新周期** | 未知（模板给）。错过：活动结束即失去。 |
| 6 | **收益明细** | **未验证**（本地无表）。 |
| 7 | **收益最大化关键** | 纯达标型，能领就领。 |
| 8 | **自动化判定** | `gs.actCyclicVase.recv {batchId, idx}` —— **✅ 纯领取可做**，但**可领条目数 `idx` 必须先 `enter` 拿到模板后才可知**（本地无表）。 |

### 5.7 争芳斗艳（tmpType 4101，`actFlowerBattle`）

| # | 问题 | 答案 |
|---|---|---|
| 1 | **入口** | `Red_actFlowerBattle.registerAll@439476`；`PActFlowerBattlePanel._onEnter@3219183`、`PActFlowerBattleItem._onEnter@3215711`（参赛作品）、`PActFlowerBattleTaskCell._tap_btn_get@3232243`、`PActFlowerBattleTaskProgressBox._tap_img_box@3233789`、`PActFlowerBattleRecordDlg@3238748`。 |
| 2 | **一句话玩法** | 拿自己的**花艺作品**参赛，别人用「点赞卡」(1104) 给你点赞涨分；分数到档领宝箱；同时有任务线可领。 |
| 3 | **要做的动作** | 选作品 `chooseFlowerArt({batchId,flowerArtId})`；给别人点赞 `like({batchId,count})`（消耗点赞卡，`$addLikeCd=5` 秒冷却）；领宝箱 `recvBoxesPrize({batchId,taskId})`；任务页 `PPaper...` 风格的任务领取走 `ActCtrl.recvBoxes`。 |
| 4 | **前置成本** | `c_actFlowerBattle` **0 数据行 + 1 meta**（实解）：`$itemId=1104`（点赞卡）、`$rwdId=1002`（花坊币）、`$transGld=500`、`$likeBase=[100,100]`（每次点赞基础分）、`$initRwdRatio=15000`、`$rwdRatioMax=60000`、`$addLikeCd=5`、`$record=50`、`$refresh=1`、`$anonymous="匿名玩家"`。点赞卡来源**未验证**（活动产出/商店）。 |
| 5 | **刷新周期** | `$refresh=1` 疑为每日派发点赞卡（**未验证**）；宝箱档是累计型。错过：宝箱档活动期内可补；**点赞卡当日报废（若 `$refresh=1` 是日派）**。 |
| 6 | **收益明细** | `$rwdId=1002` = **花坊币**，`$transGld=500` = 分数转花坊币的比例（每 500 分 → 1 花坊币？**未验证**）；`$likeBase=[100,100]` = 每次点赞给作品 100 分；`$initRwdRatio=15000 / $rwdRatioMax=60000` = 奖励比例上下限。档位表在服务端模板（**未验证**）。 |
| 7 | **收益最大化的关键** | (i) **必须有人给你点赞**，这需要社交（分享给别人/公会求助）；(ii) 自己的点赞卡拿去给别人点赞是**纯消耗**，除非任务要求；(iii) 因此**这条活动的收益上限取决于社交，不取决于脚本**。 |
| 8 | **自动化判定** | `recvBoxesPrize({batchId,taskId})` = **✅ 纯领取**（分数服务端算，宝箱达标就能领）。`like` / `chooseFlowerArt` 是 **⚠️ 动作型**，且 `like` 涉及给他人加分（社交副作用），**建议不做**。 |

### 5.8 花开有券（tmpType 7601，`actFlowerCoupon`）—— 唯一「每日限 1 档 + 小时窗」的攒档活动

| # | 问题 | 答案 |
|---|---|---|
| 1 | **入口** | 活动面板；系统开关 `sysOpenCtrl.isOpen("act_flowerCoupon")` **且** `getActiveActByTmpType(7601)` 存在（`isFlowerCouponOpen@8566762`）。 |
| 2 | **一句话玩法** | 每天给 5 个日常任务，做完 → 在**指定小时窗内**、按**你的等级档位**、领一张**兑换券（真的兑换码）**；每天只能领 1 档。 |
| 3 | **要做的动作** | 先 `recvTaskRwd({batchId,taskId})` 把日常任务奖领掉（这同时算「完成任务数」），任务完成数 ≥ 档位 `needCnt` 后 `recv({batchId, tierId})` 领券。 |
| 4 | **前置成本** | `c_actFlowerCoupon` **7 行任务**（实解 `{type, value=目标次数, reward}`）：1) 花瓶 3052 制作 2 次 → 花坊币 5；2) 花瓶 3006 制作 65 次 → 水滴 5；3) 花瓶 3016 制作 25 次 → 加速卡 5；4) 花瓶 3023 制作 4 次 → **金币 50,000**；5) 花瓶 3015 制作 144 次 → 花坊币 5；6) 花瓶 3002 制作 192 次 → 水滴 5；7) 花瓶 3024 制作 100 次 → 加速卡 5。meta `$taskNum=5`（每日只给 5 条）。 |
| 5 | **刷新周期** | **每日**：`_ensureDailyLocal` 用 `mo.DATE.equalsDay(rTime, now)` 判日重置（00:00）。**领取还有小时窗**：`isInRecvTime(tmp)` = `recvHours=[start, end]`，`now.getHours() ∈ [start, end)`（**服务端模板给，具体小时未验证**）。**每天只 1 档**：`hasRecvToday` 检查 `recvMap` 是否有任意一条 ≥1，有就不能再领。**错过 = 当天机会永久报废。** |
| 6 | **收益明细** | 任务奖见上（**其中有 1 条是金币 50,000，是全族单条最高的固定金币**）。档位奖 = **兑换券**：`getVoucherCode` 返回 `code`，`codeExpireMs` 到期作废，另有 `jumpUrl` 跳到第三方兑换页 ⇒ **这是异业合作券，价值在游戏外，未验证具体面额**。 |
| 7 | **收益最大化的关键** | (i) **必须在 `recvHours` 窗口内、且当天没领过**，所以要卡时间；(ii) 只能领**当前等级匹配的那一档**（`getTierByLvl` 用 `lvlMin/lvlMax`，**升级后档位会变，可能错过一档**）；(iii) 任务里「金币 50,000」那条最值，优先做对应花瓶。 |
| 8 | **自动化判定** | `recvTaskRwd({batchId,taskId})` ✅ **纯领取**（进度服务端算，`canRecvTaskRwd` 只看 `progress >= c_actFlowerCoupon[id].value` 且未领）；`recv({batchId,tierId})` ✅ **纯领取但必须卡小时窗 + 每日 1 次**。**这是全族最需要「精确调度」的一条（小时窗 + 每日 1 次 + 等级档位）。** |

### 5.9 卡册（tmpType 5501，`actCardCollect`）

| # | 问题 | 答案 |
|---|---|---|
| 1 | **入口** | `Red_actIPCardCollect._checkStatus@490832` 等 6 个红点；`PActIPCardCollectCell._initData@4714007`、`PActIPCardBagDlg@4729477`、`PActIPCardShopPanel@4768129`、`PActIPCardSupplyPanel@4677227`（卡包补给）。 |
| 2 | **一句话玩法** | 抽卡包集卡，集齐一套（相册）领套卡奖；每日任务、宝箱档、`recvCollectReward` 收集档三条独立领取线。 |
| 3 | **要做的动作** | 开卡包 `openCardPack({cardPackId,num})`；任务 `recvTaskReward({batchId,taskIdx,taskId})`；宝箱 `recvBoxReward({batchId,boxId})`；收集档 `recvCollectReward({batchId,idx})`；套卡 `recvCardAlbumReward({batchId})`；换卡 `deckShopExchange({batchId,costStar})`。 |
| 4 | **前置成本** | **卡包价格（`c_deckDraw` 实解，5 种包）**：`id=1024` 1 张卡 / **金币 1200**；`id=1025` **2 张** / **金币 3500**；`id=1026` **2 张** / **元宝 10**；`id=1027` **3 张** / **元宝 20**；`id=1028` **2 张** / **元宝 60**。每包都「必定包含 1 张同星级卡牌」（`cardText`）。meta：`$changeZx=[1,80]`、`$floors=[120,50,40,30,20]`（第 1 层 5 种价位）。`deckShopExchange` 消耗 `costStar`（星级）。 |
| 5 | **刷新周期** | 宝箱档与收集档是累计型；任务线每日（`refreshTaskData` 可手动刷新）。错过：档位活动期内可补。 |
| 6 | **收益明细** | 两条线：
  (a) **宝箱档**：`getBoxItemListByCtrl` → `ACT.BOXES.getReachItemList({score, boxes, rwdList})`，`boxes = ext.cardCollectData.boxesRcd`，`rwdList = actTmp.d.boxes`（**服务端模板，未验证**）；
  (b) **套卡奖励（`c_deckBook` 实解，共 16 册）**：每册 7~9 张卡（`unitId`），集齐给 **2 档奖励**（按星数 `starMax1=7`）。举例：
      - 册 1「出嫁/花行/重聚…」：档1 = **花坊币50 + 加速卡50 + 随机培育材料10 + 金币10000**；档2 = **水滴60 + 花坊币60 + 雇佣书12 + 加速卡60**；`protect1=5/protect2=1`（保底）、`extract1=15/extract2=2`（分解值）
      - 册 4「备宴/撮合/东市分铺…」：档1 = **花坊币75 + 加速卡100 + 随机培育材料20 + 金币20000**；档2 = **水滴90 + 花坊币120 + 雇佣书24 + 加速卡120**
      ⇒ **卡册是全族里「固定奖励数字完全可实解」的少数活动之一**（对照：小游戏/抽奖的奖励在服务端模板里查不到）。 |
| 7 | **收益最大化关键** | 三条领取线都在服务端已算好，**能领就领，零成本**。开卡包要花资源，属「要不要集齐」的选择题。 |
| 8 | **自动化判定** | `recvBoxReward` / `recvTaskReward` / `recvCollectReward` / `recvCardAlbumReward` = **✅ 四条纯领取**。`openCardPack` / `deckShopExchange` = ⚠️ 消耗型，默认关。 |

---

## 6. 小游戏 / 棋盘 / 消除 / 合成 型（9 个 `classify:[6]` + 植入小游戏）

> **这一族的共同结构（实解确证）**：每个小游戏的活动配置 meta 都有 4 个 `$scoreNeed` 档位 + 一套 **8 组同构 `$boxRwd` 宝箱奖池**。
> 也就是说：小游戏类**共用同一套宝箱奖励设计**，差别只在「活动币/积分道具 id」和「档位阈值」。

**共用宝箱奖池 `$boxRwd`（实解，8 组）**：

| 组 | 奖励 | 权重 | 备注 |
|---|---|---|---|
| 1 | 元宝 ×100 | 20 | 稀有大奖 |
| 2 | 元宝 ×5 | 1000 | |
| 3 | 珍珠（1006）×100 | 300 | |
| 4 | 珍珠（1006）×5 | 10000 | 最高频 |
| 5 | 活动积分道具 ×大额 | 2 | 极稀有 |
| 6 | 活动积分道具 ×小额 | 60000 | 最高频 |
| 7 | 金币 ×1888 | 1000 | |
| 8 | 金币 ×188 | 60000 | 最高频 |

> 权重合计 102,322。按期望值：每开一箱 ≈ **元宝 0.0102**（因为权 20+1000=1020 / 102322 × 平均 52.5）+ 珍珠 ≈ 0.83 + 金币 ≈ 0.13。
> **⇒ 小游戏的宝箱期望极低，主要收益在活动积分道具（可去商店换真奖）。这就是判定「值不值得做」的关键。**

| 活动 | tmpType | ctrl / RPC | 生产动作（**必须做才能涨分**） | 4 档阈值 `$scoreNeed` | 关键 meta | 判定 |
|---|---|---|---|---|---|---|
| 花漾物语 | 4701 | `ActElimCtrl@8473670` / actElim：`enter`, `move`, `openBox`, `giftBuy` | `move({batchId,...})` 玩消除 | 20000 / 100000 / 350000 / 600000 | `$item=1300` 体力, `$item1=1302/$item2=1303` 道具, `$point=1315`, `$baseScore=10`, `$comboAdd=0.1`, `$moveToScore=2`, `$powerToScore=2`, `$challenge=20`, 24 行配置 | ❌ 不做 |
| 鱼乐无穷 | 5401 | `ActGame2048Ctrl@8481231` / actGame2048：`enter`, `move`, `openBox` | `move` 玩 2048 | （meta 无 `$scoreNeed`，档位在模板） | `$item=1320`, `$point=1322`, `$lvMax=11`, `$rate1/$rate2/$mapConfig/$create1..4` 生成权重, 11 行 | ❌ 不做 |
| 香卉甜糕 | 5601 | `ActDessertCtrl@8489121` / actDessert：`enter`, `gameSync`, `openBox` | `gameSync` 上报游戏结果 | 4000 / 24000 / 64000 / 160000 | `$item=1342`, `$point=1344`, `$lvMax=11`, `$range=[40,80,120,160]`, `$add=[1,1.05,1.1,1.15,1.2]`, `$end=[1000,2000,3000]`, `$maxCoinStep=16`, `$gameOver=3` | ❌ 不做 |
| 梳丝引线 | 5602 | `ActSpoolCtrl@8490085` / actSpool：`gameSync`, `openBox`, `giftBuy` | `gameSync` 上报 | 3500 / 20000 / 55000 / 140000 | `$item=1621` 体力, `$coin=1622` 线轴币, `$point=1623`, `$copy=22`, `$combo=[2,3,4]`, `$ext=[1,1.2,1.6,2]`, `$scoreRange` 12 档, `$copyRange` 12 档, `$end=[5000,10000,15000,20000]`, `$shareId=[49..53]`, 27 行 | ❌ 不做 |
| 喵铺消消 | 5603 | `ActCabinetCtrl@8463100` / actCabinet：`gameSync`, `useItem`, `openBox`, `switchModle`, `giftBuy` | `gameSync` 上报 | 2500 / 15000 / 40000 / 100000 | `$item=1645`, `$coin=1646`, `$point=1647`, `$copy=44`, `$line=[6,3]`, `$time=120` 单局限时, `$timeNeed=[[1,10]]`, `$challenge=[6,4]`, `$shareId=[60..64]`, `$timeshareId=[67..71]`, 44 行 | ❌ 不做 |
| 行蚁搬画 | 5604 | `ActAntMovingCtrl@8491269` / actAntMoving：`enter`, `gameSync`, `openBox` | `gameSync` 上报 | （档位在模板） | `$newRounds=[1]`, `$rounds=[[1,3],[4,6],[7,9],[10,∞]]`, `$copyRange=[[1,3],[1,6],[1,9],[5,12]]`, `$colour` 40+ 色表, **123 行配置** | ❌ 不做 |
| 田园奇趣 | 6801 | `ActMerge2Ctrl@8500979` / actMerge2：`enter`, `move`, `useItem`, `openBox` | `move`/`useItem` 玩合成 | （档位在模板） | `c_actMerge2Item` 128 行, `$rate=[[1,0,0],[2,1,100],[4,2,300],[8,3,900],[16,4,2700],[32,5,8100]]`, `$warehouseInitNum=4`, `$orderHint=30`, `c_actMerge2Order` 17 行（`$randomTime=9`, `$countMax=4`, `$costNum=[[1,0],[2,20]]`）, `c_actMerge2Reward` 90 行（`$jackpot=[[90,1000]]`） | ❌ 不做 |
| 九色灵鹿 | 9001 | `ActJiuSeLuCtrl@8506815` / actJiuSeLu：`recvRwd`, `recvClearRwd`, `drawExtraRwd`, `recvSpecialRwd` | **无生产动作**（探索/引导完成 `guideFinish`） | — | `c_dunHuangDeer` **171 行 `rewardGrid`** + `$oteXy` 地图坐标表 | ⚠️ 待验 |
| 花之舞联动 | 7801 | `ActIpFlowerDanceCtrl@8483650` / actIpFlowerDance：`recvTask` | 任务（服务端算） | — | `c_actIpFlowerDance` | ✅ 待验 |

### 6.1 为什么小游戏类一律判 ❌

1. **涨分必须先玩**：`$moveToScore` / `$powerToScore` 说明分数是「本地移动/道具」换来的；
2. **上分靠 `gameSync` / `move` 上报本地结果**：`gs.actDessert.gameSync@8489565`、`gs.actSpool.gameSync@8490560`、`gs.actCabinet.gameSync@8463578`、`gs.actAntMoving.gameSync@8491728`。
   ⇒ 协议化等于**伪造本地游戏结果上传**，属于典型作弊路径，**风险极高，明确不做**；
3. **纯 `openBox` 的期望收益极低**（见上面期望值），即使能白拿也不值得为它承担风险。

### 6.2 唯一的例外：九色灵鹿（9001）

`ActJiuSeLuCtrl` 的 4 个方法全部是**领取**（`recvRwd@8508670` / `recvClearRwd@8508781` / `drawExtraRwd@8508909` / `recvSpecialRwd@8509139`），类体内 **0 个生产动作**（没有 move/gameSync）。
配置 `c_dunHuangDeer` **171 行 `rewardGrid`**（水滴 50 / 土壤 5 / 雇佣书 60 / 花坊币 60 这一级），地图坐标表 `$oteXy` 46 组。
⇒ 玩法是「在地图上按引导捡东西」，捡取进度在服务端；**理论上 `recvRwd` 可纯领取，但本次未读 UI 侧确认「是否必须先 guideFinish」⇒ 标 ✅ 待验**。

---

## 7. 抽奖型（14 个 ctrl）—— 一律 ❌（消耗代币 / 涉付费）

| 活动 / tmpType | ctrl / RPC | 消耗 | 免费次数 | 判定 |
|---|---|---|---|---|
| 抽奖活动 5001 / 常驻抽奖 5003 | `ActDrawCtrl@8468926` / `ActRegularDrawCtrl@8563254`：`draw({batchId,count})` | `c_actDrawTerm.drawCost=[1015,1]`（幻彩花珀 1117 之外的另一代币）、`c_actRegularDrawTerm.drawCost=[1117,1]`（幻彩花珀） | **未见免费次数 meta** ⇒ 每抽都要代币 | ❌ |
| 装扮抽奖 6601 / 春游 6602 | `ActDrawZbCtrl@8517193` / `ActDrawSprSkinCtrl@8517820`：`draw` + `giftBuy` | 代币 + `giftBuy` 付费 | 未见 | ❌ |
| 龙舟竞渡 5204 / 圣诞 / 敦煌 / 丝绸 / 双十一 | `ActDrawDragonCtrl@8476256`、`ActDrawChristmasCtrl@8478052`、`ActDhPictureCtrl@8509951`、`ActSilkDrawCtrl@8556688`、`ActDoubleEleven26Ctrl@8571826`：`draw`/`recv` | 代币 + `giftBuy` | 未见 | ❌ |
| 身有彩翼 9102 / 周年礼包 9104 | `ActAnniv26WingCtrl@8551568`：`draw` + `recvBoxesPrize` + `giftBuy`；`ActAnniv26TotRchgCtrl@8553799`：`recvTLAward` | **充值档** | — | ❌ 付费 |

**抽奖机制要点（实解）**：

- `c_actDrawTerm` **44 个期**，每期 `drawCost=[代币id,1]`、`drawRwd=[[1101,1]]`（1101 = 抽一次给 1 张抽奖券？**未验证**）、`luckyMax=300`（**保底 300 抽**）、`drawNum=[1,10]`、`bigWgtConfig` 三列 `[道具id, 阈值, 权重]`、`bigPool`/`fashionPool` 指向 `c_actDrawPool`。
- `c_actDrawPool` **1226 行**（奖池总量），meta `$draw1Max=150`。
- `c_actZbRaffleTerm` 4 期、`c_actFestivalDrawTerm` 3 期、`c_actRegularDrawTerm` 1 期。
- 代币来源：`1117` 幻彩花珀是「寻梦抽奖」代币（`c_item` 实解）。**免费产出的渠道本次未展开 ⇒ 未验证**。
- **结论：抽奖类想白拿只能靠活动送的代币，脚本层面没有「纯领取」路径；且 `giftBuy` 是付费，一律不做。**

---

## 8. 「每日免费 / 签到 / 小确幸」型 —— 77 个活动共用一条通用接口

这是本次最大的结构性发现：

> **163 个 `Act*Ctrl/Mgr` 里，有 77 个类自己完全没有领取方法，但它们的父类 `ActBaseCtrl@8456662` 提供了通用 `recv`：**
> `gs.<iface>.recv { batchId, idx }`
> 也就是说这 77 个活动**形态上都是「纯领取」**（服务端算好进度，客户端发一个 recv 就领），只是 **`idx` 的语义各不相同**（有的是档位序号、有的是宝箱序号、有的是天数）。

### 8.1 77 个「只有通用 recv」的活动（完整清单，机器可读见 `index-methods.json` 的 `inheritedClaim` 字段）

| 类别 | 活动（tmpType） |
|---|---|
| 节日大活动 | 星夜奇遇 5301、欢颂圣诞 5303、绛雪铃音 5304、圣诞签到 5305、夜梦花庭 5306、福运招财 5307、花漾春山 5308、花屿闲趣 5309、花涧听泉 5311、芳翎昭锦 5313、绯夜蔷歌 5314、花阶聆音 5319、花宴流芳 5302、花宴留芳海外 5317、星夜奇遇海外 5316 |
| 返场/召回 | 折纸寄思返场 5208、花好月圆返场 5108、星夜奇遇召回 5315、花宴流芳召回 5318、巧手烹糕召回 5210、绛雪铃音 5304 |
| 中秋/国庆/万圣等 26 系列 | 国庆返场、中秋灯、中秋鼓、中秋返场、万圣夜鸮、万圣玫、万圣返场、教师节书/学 5206 |
| 周年庆 | 周年时装 9101、灿若繁星 9103、周年回忆录 9108、周年给未来的信 9109 |
| IP 联动 | 花游太空 7501、鲁班木鹊 5518、仙人乘槎 5519、九色灵鹿之外的敦煌线、缥缃/缂丝系列（IPCXS* 3） |
| 卡牌 | 卡牌优选 5506、卡包商城 5511 |

### 8.2 判定

| 项 | 结论 |
|---|---|
| 形态 | ✅ **纯领取**（父类只发 `gs.<iface>.recv {batchId, idx}`） |
| 缺什么 | **缺 `idx` 的可领集合**。`ActCtrl.recvAll@8202414` 给了判定口径：`boxes[i][1] <= progress && !recvMap[i]`；但 `boxes` 与 `progress` 都在服务端模板/记录里，**必须先进活动 `enter({batchId})` 才能拿到模板**。 |
| 建议实现 | 一个**通用活动领取器**：`enter` → 拿 `actTmp.d.boxes` 与 `taskRcdMgr.getMb(0).d` → 按 `recvAll` 口径算可领 `idx` 列表 → 逐个 `recv` → 失败即停。一行代码覆盖 77 个活动。 |
| 风险 | 中低。唯一要小心的是有的 `idx` 不是宝箱序号而是天数/天数+档位，**要先按活动类型分派**。 |

### 8.3 明确列出的「有独立签到/免费语义」的几个

| 活动 | ctrl | 语义 | 判定 |
|---|---|---|---|
| 周年有礼 9104（`c_actAnnivSign`） | `ActAnniv26SignCtrl@8544844`（5 个方法） | 签到；`$reward` 在 meta | ✅ `gs.actAnniv26Sign.recv` |
| 灯游逐宵 6701（`c_actLanternFestivalQuestion` **339 行** meta `$time`） | `ActLanternFestival26Ctrl@8613066`（4 个方法） | 猜灯谜/答题类；`$time` 是时间参数 | ✅ `gs.actLanternFestival26.recv` |
| 摇钱树 6501 | `ActMoneyTreeCtrl@8500377`（2 个方法） | 每日摇一次 | ✅ `gs.actMoneyTree.recv` |
| 幸运领取（`c_actReceiveLuck` meta `$refreshTime/$freezeTime/$perTime`） | `ActReceiveLuckCtrl@8500047`（1 个方法） | **纯定时刷新型**：`$refreshTime` 刷新、`$freezeTime` 冻结、`$perTime` 每次时长 | ✅ `gs.actReceiveLuck.recv`（**最干净的纯领取**） |
| 心愿树 / 彩虹云 / 星耀花园 / 明星公会 | `ActWishTreeCtrl@8555682` / `ActRainbowCloudCtrl@8556173` / `ActStarryGardenCtrl@8561323` / `ActStarFmlCtrl@8560627` | 同上形态 | ✅ `gs.<iface>.recv`（`StarryGarden` 还要先 `enter`） |
| 比翼双飞 5205 / 杏坛启学 5206 | `ActTwinFlightCtrl@8562669` / `ActTeachBookCtrl@8563606` | 只有 `recvTaskPrize({batchId,...})` 一个方法 ⇒ **任务型纯领取** | ✅ |

---

## 9. 冲榜 / 社交 / 公会 / 邀请召回 / 付费 型

### 9.1 冲榜（tmpType 1~5）

| 项 | 内容 |
|---|---|
| 入口 | 主界面排行入口；`ActMgr.getUpRankActList@8207187` 取 `classify:[1]` 的榜单活动（`getPhase` 2 或 3），按 phase 升序 + `ems` 升序 + `sort` 降序排 |
| 一句话玩法 | 势力/亲密/斗艺/行会/宴会 5 种榜，靠对应行为涨分，活动结算后按名次发奖 |
| 领取 | `ActRankMgr.getRankAward@8202095` → `gs.act.getRankAward`；幂等记录在 `actTot.rankMap`（`ActRankMgr.mbIdKeys=["type"]`） |
| 判定 | ❌ **不做**。名次由真人竞争决定，结算窗口（phase 3）才有奖；脚本既不能刷分（刷分等于作弊）也不能改变名次。**只值得在结算窗口内调一次 `getRankAward`** —— 这一条是 ✅ 纯领取，但收益不可控 |

**`c_act` 里带 `rankId` 的 3 个**：4902 焰火迎春 `rankId:[1361]`、6801 田园奇趣 `rankId`（同族）、9102 身有彩翼 `rankId:[1725]`。

### 9.2 社交 / 公会 / 邀请召回

| 活动 | ctrl | 关键 RPC | 判定 |
|---|---|---|---|
| 公会红包 5902 | `ActFmlRedEnvelopeCtrl@8513275` | `pick` | ✅ 见 §4.1 |
| 卡册交易（BigHeart 同类结构） | `ActDeckTradeCtrl@8534631` / `ActDeckTradeMgr@8535340` / `ActDeckRcdCtrl` / `ActDeckMgr@8533844` | 交易挂单/成交 | ❌ 需真人挂单，`ActDeckBaseCtrl` 12 个方法**全部无 `gs.*` 调用** ⇒ 本版本未上线 |
| BigHeart 联动 6901~6903 | `ActBigHeartBaseCtrl@8537229`（`recvBoxReward`/`recvExchangedCard`/`recvRepeatRwd` 按前序 spec）+ `ActBigHeartTradeCtrl@8541077` | 见 `index-methods`：`ActBigHeartBaseCtrl` 本次扫描**未提取到自己的 claim RPC**，`ActBigHeartRoleCtrl`/`JewelyCtrl`/`ManualCtrl` 只有 iface 无方法 ⇒ 大概率也走继承 `recv` | ⚠️ 未验证 |
| 邀请回归 6401 | `ActCallBackCtrl@8516394`（**无 `_ifaceName`，6 个方法，0 个 `gs.*`**） | — | ❌ 本版本无接口（可能是服务端直发邮件） |
| 公益林 8101 | `ActGylMgr@862577`（`tmp=8101`，1735 字符，**0 个 `gs.*`**） | — | ❌ 无接口 |
| 明星公会 7301 / 星耀花园 7401 | `ActStarFmlCtrl@8560627` / `ActStarryGardenCtrl@8561323` | `recv` / `enter`+`recv` | ✅ 纯领取 |

### 9.3 付费 / 广告（一律 ❌）

| 类别 | 证据 | 涉及活动 |
|---|---|---|
| **`giftBuy` 付费直购** | `ActBaseCtrl.giftBuy@8456662`、`ActCtrl.giftBuy@8205914`；本次扫描到 **`giftBuy` 出现在 12 个 Act 类**：`actCabinet` / `actHoney` / `actFlowerBattle` / `actCyclicNote` / `actCyclicStory` / `actCyclicVase` / `actDrawGift` / `actElim` / `actGame2048` / `actDessert` / `actSpool` / `actDrawDragon` / `actGuoqingBack26` / `actDrawChristmas` / `actDrawZb` / `actDrawSprSkin` / `actVipTimeShop` / `actSpringFirework` / `actAnniv26Wing` / `actIPDmdGift` / `actCJ26`（实为 `gs.actIPDmdGift.giftBuy`） | 抽奖类 + 小游戏类 + 礼包类 |
| **`rchg*` 充值** | `ActRchgRwdCtrl@8210926`（`gs.actRchgRwd.recv`，`tmp=54`）、`ActSpringTotRchgCtrl@8511893`（`gs.actSpringTotRchg.recvTLAward`）、`ActAnniv26TotRchgCtrl@8553799`、`ActVipTimeShopCtrl@8493781` | 累计充值返利、时光商店 VIP |
| **`gs.usr.share` 看广告** | **实测：全库只有 3 个调用点**（`ShareMgr`、`MsgPushSettingMgr`、`PRollNum`），**`Act*` 类里 0 个**（脚本 `23-fixcheck.mjs` 验证）⇒ **本版本的活动面板没有广告档**。前序 spec 说活动面板有广告档，此处**纠正**。广告档只存在于非活动面板（`c_shop_giftbag` / `c_fmlBld` / 水车等） | — |
| **真花/渠道兑换** | `ActRealFlowerCtrl@8510498` / `ActRealFruitCtrl@8511191` / `ActRealMultiFlowerCtrl@8511533` / `ActRealMilkTeaCtrl@8510843`（`c_actReal*` 表 **0 数据行**，全在 meta）；`ActZFBBbFarmCtrl@8505952` / `ActZFBChickenChefCtrl@8506482`（**支付宝渠道专有**，非支付宝包根本看不到） | 4201~4204 / 8301 / 8302 / 8201（韩国真花）/ 5521（实体挂件） |

---

## 10. 按「收益 ÷ 实现成本」排序（收益最大化的答案）

### 10.1 Top 12（照这个顺序做）

| 排名 | 活动 | 收益量级（实解） | 实现成本 | 前置动作 | 结论 |
|---|---|---|---|---|---|
| **1** | **公会红包 5902** | 单包 **内含 88 / 188 / 388 元宝**（`c_redEnvelope.content`），一份红包 5~10 份 | **极低**：1 个 RPC `pick({batchId,id})` + 读 `actFmlRedEnvelopeTot.redList` + 轮询 | **无** | ✅ 最优先。零成本，纯白拿，只受公会活跃度限制 |
| **2** | **活动官员 `actOfficials`** | **20 档 × 元宝 100~1000**（type1 合计 5,500 / type2 合计 5,500 ⇒ **最高 11,000 元宝**）+ 金币 55 万 / 550 万 + 礼包 | **极低**：1 个 RPC `recvGrpReachPrize({batchId,taskId})`，`taskId` = `c_actOfficials.id`（101~110 / 201~210），分数从 `actTot.officialsGrpScoreMap` 读 | **无**（分数是分组共享的，组员推分你就能领） | ✅ 次优先。**全族最高固定元宝产出，且完全不需要自己出力** |
| **3** | **红包雨 5901** | 每窗口 `freeNum` 次，每次从 `boxes[i][0]` 加权池抽（池子在模板，未验证） | **低**：`redPacketRecv({batchId, idx})`；`idx` = 当前时间窗下标，要按 `getPeriod()` + `isInTimeArr` 算 | **无** | ✅ 第三。必须在时间窗内，**过了就永久丢** |
| **4** | **通用活动 recv walker（77 个活动一份代码）** | 累积很高（覆盖 5301/5302/5303/5304/5305/5306/5307/5308/5309/5311/5313/5314/5319/5208/5108/5315/5318/5210/9101/9103/9108/9109/7501/5506/5511 … 等） | **一次性中**：`enter` → 读 `actTmp.d.boxes` + `taskRcdMgr.getMb(0).d` → 按 `ActCtrl.recvAll@8202414` 口径算可领 `idx` → 逐个 `recv`。**难点是要按活动类型分派 `idx` 语义** | 无 | ✅ 建议做成基础设施，一次投入长期吃 |
| **5** | **为紫打call / 玛玛花园 / 助力家业 `dailyRecv`** | 每日免费 **3 个道具 × 3 个活动**（荧光棒 1034 / 猫爪灯牌 1047 / 助力卡 1041） | **极低**：3 个 RPC | 无 | ✅ 白拿。原话：`_dailyRecv` 里判「今天没领过」就调，**每进一次面板都会自动领** |
| **6** | **折纸寄思 5201 / 花笺集芳 4002 / 莳花纪闻 4003 / 碎玉成瓶 4004 / 百花成蜜 4001** | 折纸 `$reward` **24 组加权池**（金币最高 10000、水滴 40、雇佣书 4…）；集芳/纪闻/碎玉是兑换币档位 | **低**：各自 `recv({batchId,idx})`；纪闻另有 `recvTaskPrize`、集芳另有 `recvTaskRwd` | 无（档位进度服务端算） | ✅ 五连做 |
| **7** | **卡册 5501** | 4 条领取线（宝箱档 / 任务 / 收集档 / 套卡） | **低**：`recvBoxReward` / `recvTaskReward` / `recvCollectReward` / `recvCardAlbumReward` | 无 | ✅ |
| **8** | **助力家业任务线 7201** | 热度任务奖（`actTmp.d.tasks[0].items[i][4]`，未验证具体值） | **极低**：`gs.act.recv {batchId, taskIdx:0, taskId}` | 无 | ✅ |
| **9** | **争芳斗艳 4101** | 宝箱档，`$rwdId=1002`（花坊币），`$transGld=500` | **低**：`recvBoxesPrize({batchId,taskId})` | 无（分数靠别人点赞） | ✅ 领取侧可做；**点赞侧不做**（社交副作用） |
| **10** | **比翼双飞 5205 / 杏坛启学 5206** | 任务奖（未验证） | **极低**：`recvTaskPrize` | 无 | ✅ 形态纯领取 |
| **11** | **花开有券 7601** | 任务奖里 **金币 50,000** 单条最高；档位奖是**真兑换券** | **中**：要卡 `recvHours` 小时窗 + 每天只 1 档 + 等级档位匹配 | 无 | ✅ 但**调度复杂度最高**，建议排后面 |
| **12** | **九色灵鹿 9001** | `c_dunHuangDeer` **171 行 rewardGrid**（水滴50/土壤5/雇佣书60/花坊币60 级） | **中**：4 个 recv 方法，但要先弄清 `guideFinish` 依赖 | **⚠️ 可能要先做引导** | ⚠️ 待验 |

### 10.2 「纯领取可做」到底有几个？

| 口径 | 数量 | 说明 |
|---|---|---|
| **A 级：本次逐个读代码验证过、确定零成本纯领取** | **18 个活动**（约 25 条 RPC） | 公会红包、红包雨、为紫打call、玛玛花园、助力家业（dailyRecv 与任务两条）、活动官员、折纸寄思、百花成蜜、花笺集芳、莳花纪闻、碎玉成瓶、争芳斗艳、花开有券、卡册、比翼双飞、杏坛启学、花之舞联动（待验）、九色灵鹿（待验） |
| **B 级：接口形态就是纯领取（继承 `gs.<iface>.recv`），但 `idx` 语义未逐个验** | **77 个活动** | 见 §8.1 清单 |
| **合计可编程领取路径覆盖** | **124 个 `Act*Ctrl` 类**（47 自有 + 77 继承） | 全部 163 个类里 |
| **明确不做** | 小游戏 8 个（`gameSync`/`move` 类）+ 抽奖 14 个（`giftBuy`/代币）+ 付费/渠道 ~10 个 + 无接口 ~39 个类 | |

### 10.3 「收益最大化」的 5 条实操结论

1. **优先级不是「哪个活动奖励多」，而是「哪个不需要你先出力」**。公会红包和活动官员是唯二「**别人出力、你白拿**」的设计，必须排最前。
2. **当日型只有一个真正需要「卡时间」的：红包雨**（时间窗 + 当日次数不累积）。其余当日型（为紫/玛玛/助力的免费道具）只要**每天跑一次**就行，不需要精确到分钟。
3. **「通用 recv walker」是性价比最高的基础设施投入**：一份代码吃 77 个活动。建议优先级排在「逐个活动写死」之前。
4. **小游戏类坚决不做**：宝箱期望极低（元宝期望 ≈0.01/箱），而涨分必须伪造 `gameSync` —— **风险收益比最差**。
5. **抽奖类坚决不做**：`draw` 全要代币，`giftBuy` 是付费。**游戏内没有「免费抽」的活动路径**（本次未发现任何 `$freeTimes` 类 meta）。

---

## 11. 未验证项（诚实标注）

| # | 未验证的事 | 为什么没验 | 怎么验 |
|---|---|---|---|
| 1 | **当前哪些活动真的在 phase 2（进行中）** | 活动期 `bms/ems` 来自服务端同步包 `actTot.tmpMap`，静态配置里没有任何时间字段；且本次禁止连账号 | 拿一次真实同步包，按 `ActCtrl.getPhase@8202414` 的算法本地算。脚本口径已在 §2.2 给出 |
| 2 | 红包雨的具体奖池数值与 `freeNum` | `boxes` / `ext.freeNum` 全在服务端模板 `actTmp.d` 里 | 同上，读同步包 |
| 3 | 为紫/玛玛/助力的档位阈值与奖励 | `c_actYzCall` / `c_actMamaCall` / `c_actJyCall` **数据行为 0**，只有 meta | 同上 |
| 4 | 碎玉成瓶 4004 的全部数据 | `c_actCyclicVase` 本地 **0 行 0 meta** | 同上 |
| 5 | 卡册 16 册里其余 14 册的逐档奖励 | 本次只实解了册 1 / 册 4 作示例，`c_deckBook` 16 行未逐行抄 | 读 `c_deckBook`（已存在 `runtime/tmp/gameplay-activity/act-points/dump/tbl_c_deckBook.json`） |
| 6 | `$change=180`（为紫/助力家业）的语义 | `game.js` 里 **0 处引用** | 查服务端或实测 |
| 7 | `c_redEnvelope.change=[[11,8800]]` 的语义 | 怀疑是发送者的金币返还，但无客户端引用 | 同上 |
| 8 | 活动官员 903/904/905 礼包内容 | `c_item` 表里查不到这三个 id | 查更新版 `c_item` 或实测 |
| 9 | 小游戏 `openBox` 是否可以在没有 `gameSync` 分的情况下领 | 逻辑上要有分；服务端是否允许空领**未验** | 只读无法判定 |
| 10 | 九色灵鹿 `recvRwd` 是否依赖 `guideFinish` | 未读 UI 侧 | 读 `PActDunHuangDeerRwdCell` 等 |
| 11 | 红包雨客户端「飞走」判定服务端是否也摇一次 | 只读无法判定 | 实测（本次禁止） |
| 12 | 花开有券的 `recvHours` 具体小时区间与档位券面额 | 在服务端模板 `flowerCoupon.recvHours` / `tiers` | 读同步包 |

---

## 12. 风险

| # | 风险 | 等级 | 说明 |
|---|---|---|---|
| 1 | **`gameSync`/`move` 类活动不可协议化** | 🔴 高 | 小游戏的分是「本地算完上报」，脚本化 = 伪造游戏结果，属典型作弊路径，技术上必被服务端校验 |
| 2 | **红包雨绕过客户端「飞走」判定** | 🟠 中 | 客户端 `rand(1,100) <= a` 是表现层门；直接发 `redPacketRecv` 等于跳过它。服务端是否也摇一次未知，若服务端不校验就是**免费率放大**，容易被风控盯上 |
| 3 | **活动官员「白拿」性质** | 🟠 中 | 分数是**分组**共享的（`officialsGrpScoreMap`），组内人人都能领 —— 但这正是设计意图（运营发福利）。**不算作弊**，但集中领取可能触发异常检测 |
| 4 | **`giftBuy` 误触** | 🟠 中 | 12 个 Act 类都有 `giftBuy`，一旦「通用领取器」写得太宽（例如按方法名扫 `recv*` 以外的东西）可能误触付费 |
| 5 | **`idx` 语义混用导致错领** | 🟡 低中 | 77 个活动共用 `recv({batchId,idx})`，但 `idx` 有的是档位、有的是燃烧窗口、有的是天数。**必须分派，不能一把梭** |
| 6 | **配置越界/异常行** | 🟡 低中 | `c_actOfficials.id=105/205` 的 `reward[1]` 是单元素数组 `[500]`（缺 itemId）；解析时不做防御会崩 |
| 7 | **活动结束后无补领** | 🟡 低中 | 所有活动面板都没有「补领」RPC（本次扫描 163 个类未见），**活动期一过 = 永久失去** |
| 8 | **同步字段不完整** | 🟡 低中 | 公会红包用 `actFmlRedEnvelopeTot`（**顶层独立字段**，不在 `actTot` 下）；卡册用 `actCardCollectTot`；争芳斗艳用 `actTot.actFlowerBattleTotal`。**少抓一个就少一条收益线** |

---

## 13. 与其它 spec 的关系

| 文档 | 关系 |
|---|---|
| `docs/specs/2026-12-08-interface-line-inventory/spec.md` §2.3 / §2.8 | 本文是它的**玩法层补充**：它列「有哪些领取接口」，本文答「这玩法怎么玩、要不要先做动作、值不值得做」。**并纠正了 2 处**：(a) `c_redEnvelope.$limit=40` 是祝福语字数上限，不是领取上限；(b) 活动「时间窗 / 免费次数 / 档位表」在服务端模板里，不是「配置结构最简单」—— §2.8 说「配置结构最简单」这个判断对 `actOfficials` 成立，对小游戏类不成立 |
| `work/cyclic-note-state.mjs` / `work/cyclic-story-state.mjs` | 已有的花笺集芳 / 莳花纪闻实现，本文 §5.4/§5.5 的判定与它们一致 |

---

## 14. 只读声明

本文与全部取证脚本均为**只读侦察**：

- 未修改 `work/` 下任何源码；
- 未执行任何 git 写操作；
- 未触碰 43722 控制台、未跑 once、未连任何账号、未发出任何游戏请求；
- 只写入 `docs/specs/2026-12-09-gameplay-handbook/` 与 `runtime/tmp/gameplay-activity/`。

