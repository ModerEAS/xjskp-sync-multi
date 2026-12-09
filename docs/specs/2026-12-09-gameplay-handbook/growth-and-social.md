# 任务成长线 + 社交公会线 玩法手册（怎么玩 / 收益最大化 / 自动化可行性）

Status: Draft（只读侦察，未改任何业务代码）
日期：2026-12-09
执行者：子代理 `gameplay-growth`（下辖 `gameplay-growth/growth-tasks`）
范围：客户端 `work/game-pkg-latest/tar/game.js`（**11,605,655** 字符）、静态配置 `runtime/game-data/versions/35eb7/g-data.35eb7.text`（当前激活，270 表）、`work/**/*.mjs`（自动化侧现状）、`runtime/status/**` 与 `runtime/logs/**`（账号实测产物）
约束：**严格只读**。未改 `work/`、未 git 写操作、未碰 43722 控制台、未跑 once / auto-plant、未连账号、未发任何游戏请求。

> **偏移口径**：本文所有 `game.js@N` 均为 **0-based 字符偏移**（`String.prototype.indexOf` 口径）。
> **配置口径**：所有数字均由 `findLatestStaticConfigPath()` + `decodeConfigRows()` **实解**得到，脚本见 `runtime/tmp/gameplay-growth/tables/` 与 `1x-*.mjs / 2x-*.mjs`。

---

## 0. 结论摘要（先回答用户点名的两个硬前提）

| 问题 | 结论 | 证据 |
| --- | --- | --- |
| **我们账号有没有公会？** | **一个有一个没有**：账号 `2088452519744405`（37 级 / 区服 812）**有公会**，公会田 15 块全种着曼陀罗华(23127)；账号 `2088422287159905`（8 级 / 区服 881）**没有公会**（公会田 0 块） | 见 §2.1 |
| **公会解锁条件是什么？** | **主线任务推进到 `c_task_main#1150001`（第 115 步「等级提升至 13 级」）**。8 级号必然未解锁 | `c_open[id=sys_fml].cnd=[["$mainTask","1150001"]]`；`c_task_main#1150001.desc="115.等级提升至13级"` |
| **我们账号有没有好友？** | **未验证**（无任何取证痕迹）。且 **PC 端分享链根本发不出去** ⇒ 好友分享线**两条号都吃不到** | 见 §2.2 |
| **真正的"到点白送"（零动作、零成本）** | **2 条**：① **花艺三线达档领取** `gs.collectRwd.recv {type:11/12/13}` = **理论上限 7110 元宝**（经验随正常玩法自动累积，`getWays` 6/8/12 的具体映射**未验证**）。<br>⚠️ 账号当前攒到第几档**未验证** —— `collectRwdTot` 未出现在任何状态产物里 ⇒ 7110 是**全领完的上限**，不是"现在就能拿 7110"<br>② **珍珠每日免费** `gs.pearl.recvDailyFree` = 雇佣书×2/日 | §3.1~§3.3 / §6.1 |
| **"准白送"（累计型，边玩边涨，不用专门做）** | **3 条**：① 系统任务 173 条 = **865 元宝 + 11489 经验** ② 成就 17 条 = 17 个花种/花瓶 ③ 成长之路 7 个等级节点 = 元宝160 + 随机土壤×10 | §5.4 / §5.2 / §5.5 |
| **必须先做动作的** | 其余全部。动作 = 收获花朵 / 制作花艺 / 派遣花灵 / 公会建设 / 打公会赛 / 摆装饰 等 | §7 汇总表 |
| **有成本且不划算的** | **花灵图鉴抽卡**（1 抽 = 盲盒券×1，券只能礼包买）、**公会建设·元宝捐献**（5×10=50 元宝 → 只换公会币）、**公会花展位解锁**（元宝 50/150/300）、**珍珠抽奖**（100 珍珠/抽，EV 3.55 元宝，中性） | §3.6 / §4.2 / §4.4 / §6.1 |

**一句话总览**：这条线里**元宝的大头全在「花艺三线达档领取」（合计 7110 元宝）**，而且这三条线**不需要公会、不需要好友、不需要付费**，是本次研究里 ROI 最高、门槛最低的一块；公会线全部依赖「有公会 + 公会赛开赛期 + 其他真人成员配合」，其中只有珍珠每日免费和公会金币捐献是干净的。

---

## 1. 方法与可复现证据链

1. **配置实解**：`runtime/tmp/gameplay-growth/lib.mjs` 复用 `runtime/tmp/yuanbao-coverage/lib.mjs`（内部 = `work/static-config-path.mjs` 的 `findLatestStaticConfigPath` + `work/flower-level-config.mjs` 的 `decodeConfigRows`），把 270 张表全量解码成 JSON，落地到 `runtime/tmp/gameplay-growth/tables/*.json`。
2. **列名反解**：对解码后字段缺失的疑点表，额外解 `table.m` 的列字典（`32-colmap.mjs`），确认「字段在配置里存在但没有值」还是「字段根本不存在」。例如 `c_decorateProsperityLv` 确有 `reward` 列但 0 值；`c_fmlBld` 确有 `$boxes` 列但 0 值。
3. **客户端证据**：`lib.mjs` 用 `,__reflect(X.prototype,"G.Name")` 切出 **3,638 个类**，提供 `grepSrc` 返回 `{off, who}`，`who` 形如 `PFlowerElvesPlaceCtrl.recv@8442940`。
4. **账号实测**：`runtime/status/<uid>/garden-status.json`（自动化产出的状态快照）、`runtime/logs/<uid>/auto-plant-*.log`（逐 step 的原始请求/响应摘要）。
5. **自动化接线现状**：`grep` `work/**/*.mjs`（252 个，**不扫 `work/game-pkg*` 旧包**）。
6. **工具**：`00-probe-status.mjs` … `38-maintask.mjs` 共 20+ 个探针脚本，全部在 `runtime/tmp/gameplay-growth/`。

---

## 2. 两个硬前提

### 2.1 公会：账号 A 有、账号 B 没有

**客户端机制**（这条决定了「进了游戏不一定有公会」）：

- `FmlCtrl._onSyncData@8221177` 只吃 `sync.fmlTot` 里的 `fml / apply / uInv / fInv / myApply`（公会本体、申请、邀请）。
- `FmlCtrl.enter@8221549` → `request2("gs.fml.enter", e, cb)`，**无本地前置校验**。
- `FmlMbCtrl.hasFml@8224360` 的实现是 `return this.d && this.d.fid` —— **有公会 ⟺ `fmlTot.mb.fid ≠ 0`**。
- **进游戏时是否调 `gs.fml.enter` 由系统开关决定**：`AnimHelper.?@766583`（`EnterGameScene` 回调）里是 `e.usrCtrl.d.id && (e.mailMgr.enter(), e.sysOpenCtrl.isOpen("sys_fml") && e.fmlCtrl.enter(null))` —— **`sys_fml` 没开就连 `enter` 都不会发**。

**解锁条件（实解）**：

| 配置 | 内容 |
| --- | --- |
| `c_open[id="sys_fml"]` | `title="公会"`, `desc="参加公会竞赛得豪华大礼"`, `cnd=[["$mainTask","1150001"]]` |
| `c_task_main#1150001` | `{"type":2,"index":115,"nextId":1160001,"desc":"115.等级提升至13级","value":13,"rewards":[[11,700]]}` |
| 同族开关 | `sys_fmlTitle` / `sys_fmlForest` / `sys_fmlShip` / `sys_fmlDecorate` 全部挂同一个 `$mainTask 1150001` |

⇒ **公会解锁 = 主线推到第 115 步（等级 13 级）**。

**账号实测**：

| 账号 | 等级 / 区服 | `garden-status.json → fmlLand` | 判定 |
| --- | --- | --- | --- |
| `2088452519744405` | **37 级 / 881?→ 区服 812** | `exists:true, total:15`，15 块田全部 `flowerId:23127`（曼陀罗华），`lvl:3~4`，`stock:12~14`，带真实 `startTime/lastCalcTime` | **有公会** ✅ |
| `2088422287159905` | **8 级 / 区服 881** | `exists:false, total:0, rows:[]` | **无公会**（公会功能未解锁）❌ |

**运行日志硬证据**（`runtime/logs/2088452519744405/auto-plant-20261207-222606.log@23814`）：
```
{"step":"fmlLandScan","cycle":1,"iface":"gs.fml.enter","intervalSeconds":900,"total":15,
 "harvestableCount":0,"rows":[{"landId":1,"flowerId":23127,"lvl":3,"matureFlwCnt":0,"stock":12,...}],
 "dsName":"G.ISyncData","err":null}
```
—— 自动化调 `gs.fml.enter` 拿到了**完整公会同步包**（`G.ISyncData`），说明该号**确实在公会里**，不是接口碰巧成功。

**客户端 schema 佐证**（`BaseCtrl._tap_btn_cancel@7924490` 的 `mo.DS.setSingle` 声明）：
```
G.IFmlTot = { fml:"0:IFml", mb:"1:IFmlMb", mbL:"2:IFmlMb[]", apply:"3:IFmlApply[]",
  myApply:"4:IFmlApply[]", uInv:5, fInv:"6:IFmlInv[]", ..., fmlLand:"102:IFmlLand",
  fmlShare:"107:IFmlFlowerShare", curFmlRaceBatch:"111:IFmlRaceBatch",
  fmlRaceTaskList:"114:IFmlRaceTask[]", titleList:"120:IFmlTitle[]", honor:"121:IFmlHonor", ... }
G.IFmlLand = { uid:0, landMap:"1:{[landId:number]:IOneFmlLand}", uTime:2, cTime:3 }
G.IFml    = { id:0, grpId:1, cuid:2, gsIdx:3, name:4, lvl:6, expc:7, wealth:8, score:9, ..., mbCnt:27, ... }
```
注意 `G.IUsr` **没有 `fid` 字段** —— 公会身份**只能**从 `fmlTot` 判断，不能从玩家自身数据判断。

> **对自动化的影响**：`work/` 目前**无条件**调 `gs.fml.enter`（`work/inspect-garden-dryrun.mjs:5190`、`:6418`）。对 8 级号这是**永远失败的空请求**，应加 `sys_fml` 前置闸。

### 2.2 好友 / 分享：PC 端结构性不可用

| 项 | 结论 | 证据 |
| --- | --- | --- |
| 好友数据结构 | `G.IFrd={uid:0, gsIdx:1, list:2, lCount:3, tlCount:4, frdList:5, lrfTime:"6:Date", rfTimes:7, isRjtFrd:8, ...}`（`BaseCtrl._tap_btn_cancel@7902128`）；同步键 `frdTot:"24:IFrdTot"` | 客户端 schema |
| 我们有没有好友 | **未验证**。`work/**/*.mjs` 对 `frdTot` / `gs.frd*` / `frdShare` **零命中**；`runtime/status/**` 与 `runtime/logs/**` 无任何好友字段留痕 | `grep -rn` 结果 |
| 好友分享按钮 | `PFrdShareDlg._tap_btn_share@5310633`：`e.sdk.isEnabled("invite") ? e.UT.sdkRun("invite", {contentType:"inviteToClaimWaterDrop", ext:{share_uid, share_weekId}}) : e.UT.isTtZdIosNative() && mo.MSG.show("请前往抖音小游戏端进行分享")` | ⇒ **PC 端没有 `invite` SDK 能力，分享链根本发不出去** |
| 物品交换 | `UsrProductExchangeCtrl.getFriendList@8390170` → `gs.productExchange.getFriendList {specificFriendIds}`；`exchangeProduct {sellerUid, shelfId, shelf, password}` | ⇒ **必须"好友 + 对方上架"两个真人条件** |
| 系统任务的 friend 开关 | `c_task_sys.$openIds = {"1":"friend","2":"crossFrd"}` | ⇒ 系统任务里 classify=1/2 那批**依赖好友功能开启** |

⇒ **结论**：好友分享奖励（`c_frdSharePrefix` 16 组道具 + 元宝50）**两个号都吃不到**，不是"没做"，是**结构上做不了**。

---

## 3. 花艺 / 花灵 / 繁荣度（6 条）

> 这一组是本次研究里**最干净、ROI 最高**的一块：全部**不需要公会、不需要好友、不需要付费**，而且其中三条线是「达档即领」。

### 3.1 花艺师等级（花农线，`c_flowerCollect` type=11）

| 项 | 内容 |
| --- | --- |
| **1. 入口** | 界面：勋章/收藏面板 `PMedalRwdCell._tap_btn_getRwd@5510549`、`PAlbumVaseCollectCell._tap_btn_getRwd@2467308`。**出现条件**：无等级门槛；系统开关 `sys_medal`（未验证具体 cnd）。`PAlbumVaseCollectCell._tap_btn_go` 会 `JumpUT.jump(o.getWays[0])` 跳到获取途径 |
| **2. 一句话玩法** | 「你收获了多少种鲜花」累计成经验，经验到档就领一次奖，一条线共 53 档。 |
| **3. 玩家要做的动作** | **什么都不用做就能领**（只要经验到了）。点「领取」按钮触发 `collectRwdMgr.recv(11)`。经验靠**收获/解锁新花种**自动涨（`getWays:[6]`，具体映射表未验证） |
| **4. 前置成本** | **0**。唯一成本是"曾经收过这么多花种" |
| **5. 刷新周期** | **一次性永久**，无刷新、不重置、不丢 |
| **6. 收益明细（实解 `c_flowerCollect` type=11，53 档全领完）** | **元宝 ×2370** + **加速卡 ×1445** + 称号道具 12 个（初级小花农/中级小花农/新星花匠/中级花匠/高级花匠/卓越花匠/七彩花使/缤纷花使/绚彩花使/璀璨花使/琉光花仙…）<br>经验门槛：`0,5,10,17,24,31,38,45,52,59,66,73,80,87,94,101,108,115,122,129,136,143,150,158,166,174,182,190,198,206,214,222,230,240,250,260,270,280,290,300,315,330,345,360,375,390,405,420,435,450,465,480,495`（lvl 0 无奖） |
| **7. 收益最大化关键** | **只领就够了**。唯一要卡的是「**要一级一级领**」——`CollectRwdMgr.isCanRecv@8320039` 的实现是 `mo.D.get("c_flowerCollect", 1e4*type + lvl + 1)`，判定条件是 `exp > 下一档门槛`。所以**跳档领不会一次领完**，必须循环 `recv(11)` 直到不可领 |
| **8. 自动化判定** | ✅ **纯领取可做**。`work/` 对 `gs.collectRwd.recv` **零命中**，需要新接线。幂等字段：`collectRwdTot.rwdMap{type}.recvIds` |

### 3.2 收藏线（`c_flowerCollect` type=12）

同上机制，`getWays:[8]`。**53 档**，全领完 = **元宝 ×2370** + **金币 ×993000** + 11 个收藏称号。经验门槛 1~88（比 type=11 平缓得多）。
判定 **✅ 纯领取可做**（同一条接口 `gs.collectRwd.recv {type:12}`）。

### 3.3 花艺创作线（`c_flowerCollect` type=13）

同上机制，`getWays:[12]`。**53 档**，全领完 = **元宝 ×2370** + **水滴 ×3970** + 11 个花艺称号。
经验门槛 `0,10,20,40,65,90,...,1265`（lvl 0 无奖）。
判定 **✅ 纯领取可做**（同一条接口 `gs.collectRwd.recv {type:13}`）。

> **三线合计：元宝 2370×3 = 7110**。这是本条线上**最大的单笔元宝来源**，且**零成本、零前置**。前序 spec §2.2 #25 只算了 type=11 的 2370，**漏掉了 type=12 / type=13 的另外 4740**，此处更正。
>
> ⚠️ **重要限定**：7110 是「三线 53×3 = 159 档**全部能领**」的**理论上限**。我们账号当前的 `collectRwdTot.rwdMap` 攒到第几档，**本次无法验证** —— `runtime/status/**` 与 `runtime/logs/**` 里都没有 `collectRwdTot` 的留痕。所以正确动作是：**先做一个只读探针把 `collectRwdTot` 打出来**，再定工期与预算。
>
> 另两条小线：`type=14`（初积跬步/足涉五城，7 档）= 加速卡100 + 花坊币100；`type=15`（品牌打卡，5 档）= 水滴50 + 随机培育材料5 + 加速卡50 + 花坊币50。同样 `recv(14)` / `recv(15)` 可领，无 getWays（来源未验证）。

### 3.4 花艺创作 / 花瓶收集（每件花艺的"首次创作"奖励）

| 项 | 内容 |
| --- | --- |
| **1. 入口** | `PAlbumVaseLayerListCell._tap_btn_rwd@2468224`（花艺图鉴按花瓶分组列表里的「领取」按钮） |
| **2. 一句话玩法** | 用花瓶 + 花材做出一件花艺作品，**第一次做出某件作品**时给一次"首次创作奖" |
| **3. 玩家要做的动作** | **必须先制作花艺**：`FlowerArtCtrl.makeFlowerArt@8373635` → `gs.flowerArt.makeFlowerArt {vaseId, flowersIds, num}`。做出后回图鉴列表点「领取」→ `collectRwdMgr.recvArtCreateRwdByVase(vaseId, cb)` |
| **4. 前置成本** | 花材（`flowersIds` 若干）+ 花瓶。花瓶来自 `c_flowerVase`（130 行），`$initVase=3001`（初始给 3001），`$produceTime=3` |
| **5. 刷新周期** | **一次性永久**（每件作品一次） |
| **6. 收益明细** | 领取后弹 `UT.showItemGetDlg({items:[{iid:6, count:N}]})`，**item 6 = 花艺经验**。N 默认取列表 cell 的 `count`，若服务端 `$usrTot.oi.bi[6]` 有值则用它（即受**产出加成**影响）。另 `c_flowerVase.achExpAdd=1`（每件作品额外 +1 到花艺创作经验线） |
| **7. 收益最大化关键** | **必须先做作品**。"只领"是领不到的（列表里没有作品就没有可领项）。做作品本身还能同时喂 3.3 的花艺创作经验线，**双重收益** |
| **8. 自动化判定** | ⚠️ **需要动作支持**：缺「制作花艺」这个动作。但**好消息**：`work/` 已经有花艺制作能力（`flower-rack-*` / `flowerArtInventory` 相关模块 + 状态里的 `flowerArtInventory`），需确认能否复用 |

> **勘误（修正前序 spec §14.1）**：§14.1 判「`recvArtCreateRwd` 是死接口」—— **这个判定是对的**（`countSrc("gs.collectRwd.recv")=3`，`recvArtCreateRwd` 只有定义处 1 处，无 UI 调用）。但§14.1 同时说「`gs.collectRwd.recvArtCreateRwd` 是死接口」容易被读成"这条线没入口"，实际上**真入口是双胞胎 `recvArtCreateRwdByVase`**，调用点 `PAlbumVaseLayerListCell._tap_btn_rwd@2468224`，参数传的是 **`vaseId` 而不是 `flowerArtId`**（形参名 `flowerArtId` 误导）。

### 3.5 繁荣度奖励（`c_decorateProsperityLv` / `gs.decorate.recv`）

| 项 | 内容 |
| --- | --- |
| **1. 入口** | `PDecorateProsperityCell._tap_btn_getRwd@5004054` → `decorateUsrCtrl.recv({lvl})`；面板 `PDecorateProsperityDlg._initData@5005234` |
| **2. 一句话玩法** | 家园摆装饰攒「装饰繁荣度」，到 100 点领一次档位奖 |
| **3. 玩家要做的动作** | **必须先摆/升级装饰**把 `IDecorateUsr.prosperity` 顶到 100。然后点领取 |
| **4. 前置成本** | 装饰道具（`c_decorate` 系列）—— 具体来源与价格**未验证** |
| **5. 刷新周期** | **一次性**（`rcvLvlList` 记录已领档） |
| **6. 收益明细** | ⚠️ **未验证**。`c_decorateProsperityLv` 实解只有 **2 行**：`{"exp":100,"id":1}` 和 meta `{"lvMax":1}`。列字典（`32-colmap.mjs` 解出）为 `{id:"C", exp:"B", reward:"E", attrExt:"A", lvMax:"D"}` ⇒ **`reward` 列在配置里存在但该行无值**。客户端 `PDecorateProsperityDlg` 会直接 `for(n=0,c=e.reward; n<c.length; n++)`，缺值会抛错 ⇒ 推断奖励由**服务端直发**，配置层不可实解。修正前序 §14.4 未验证项 2：**不是"1 档与 100 点说法不符"，而是配置明确只有 1 档、门槛 100 点，但奖励列空值** |
| **7. 收益最大化关键** | 收益不可量化 ⇒ 优先级低 |
| **8. 自动化判定** | ⚠️ 需动作（摆装饰）+ 收益未验证 ⇒ 建议**先不做** |

### 3.6 花灵图鉴抽卡（`c_flowerElvesBookDraw` / `gs.flowerElvesBookDraw.draw`）—— **有成本，不划算**

| 项 | 内容 |
| --- | --- |
| **1. 入口** | `PFlowerElvesDrawPanel`（`_refUI@1404205`）、`PFlowerElvesDrawOpenDlg._openBox@1416093`；走 `FlowerElvesBookDrawMgr.draw@8442297`。**出现条件**：活动开关 + 期数 `periodId`（`c_flowerElvesTime` 18 期，`c_flowerElvesBook` meta `$nameMap` 12 个月花 + 5 个节气） |
| **2. 一句话玩法** | 每期有 12 个格子（`$roundCnt=12`），花「盲盒券」开格，开出花灵碎片/花灵经验/花坊币，开到一定数量可拿大奖 |
| **3. 玩家要做的动作** | 点格子 → `gs.flowerElvesBookDraw.draw {periodId, gridPos}`。可 `refresh {periodId}` 刷新（**元宝 10/次**，`$refresh=[1,10]`） |
| **4. 前置成本（实解 meta）** | `$drawCost = [1012, 1]` ⇒ **盲盒券(item 1012) × 1 / 抽**；`$drawRecallCost = [1045, 1]` ⇒ 复刻池用**时光盲盒券 × 1**；`$refresh = [1, 10]` ⇒ 刷新 **元宝 10**；`$rchg = [2001,2002,2003]` / `$drawRecallrchg = [2004,2005,2006]` ⇒ 三期"公会红包"充值礼包 |
| **5. 刷新周期** | 按 `periods` 分期；`c_flowerElvesTime` 18 行时间戳（termId 1~18）。**挤占型**：格位开完即无 |
| **6. 收益明细** | 每格 `transItems` = **花灵经验(120001/120002…) × 80**，`trans2Items` = **花坊币(1002) × 120**。大奖分层 `$grandPrize`（147 项，档位 = 1/2/5/8/10/15/20/50/100/500/1000/10000） |
| **7. 收益最大化关键** | **投入产出明确为负**：1 抽要 1 张盲盒券，而**盲盒券唯一获取途径是"盲盒礼包"**（`c_item#1012.getWayText="盲盒礼包"`, `getWays=[19]` 元宝充值线）⇒ **等价于付费抽卡**。产出是花灵经验 + 花坊币，不是元宝 |
| **8. 自动化判定** | ❌ **不做**。理由：付费道具驱动、收益非元宝、格位拥挤是负和博弈 |

### 3.7 花灵派遣收取（`c_flowerElves` / `gs.flowerElvesPlace.*`）—— **不需要好友**

| 项 | 内容 |
| --- | --- |
| **1. 入口** | `PFlowerElvesPosItem._tap_grp_done@1373966` → `place.recv(cb)`；`PFlowerElvesDispatchDlg._init@1362349`；一键收取走 `FlowerElvesPlaceMgr.recvAllReward@8444396` → `gs.flowerElvesPlace.recvAllReward {}` |
| **2. 一句话玩法** | 把自己的花灵按数量派到**自己的派遣位**上，等 `$takeTime` 到期收回，换「月令币」 |
| **3. 玩家要做的动作** | ① `gs.flowerElvesPlace.dispatch {placeId, elvesId, elvesNum, iid}`（`FlowerElvesPlaceCtrl.dispatch@8442661`）→ ② 等到期 → ③ `recv {placeId}` 或 `recvAllReward`。可 `speedUp {placeId}` 加速，`cancelDispatch {placeId}` 取消 |
| **4. 前置成本（实解）** | 派遣位 5 个（`c_flowerElves` id 1~5）：位 1、2 **免费**（`$unlock=[1,2]`），位 3 = **元宝 50**、位 4 = **元宝 100**、位 5 = **元宝 200**。每次派 **1~12 个**花灵（`$dispatchRange=[1,12]`），需持有对应花灵 item（`usrCtrl.getItemNum(elvesId)`） |
| **5. 刷新周期** | 循环型。`c_flowerElvesBook.$takeTime = [1800,3600,5400,7200]` 秒（按花灵颜色 30min / 1h / 1.5h / 2h）；收完位子空出来可再派 |
| **6. 收益明细（实解）** | `FlowerElvesPlaceCtrl.canRecvReward` 公式：**收益 = `elvesNum × $elvesMoney[color-1] × gainMulti`**，其中 `$elvesMoney=[1,2,3,4]`（每只花灵 1~4 月令币），`gainMulti` 默认 1（活动 4401 期有倍率）。货币 = 当期月令币 `c_flowerElvesMoney`：1014 月令币 / 1033 星辰币 / 1046 天穹币（按期轮换，`$change=500` 过期折算） |
| **7. 收益最大化关键** | **不需要好友、不需要公会** —— 派遣位是自己的（`placeMap` 来自 `flowerElvesTot`，`getEmptyPlaceId` 遍历 `c_flowerElves` 找 `!d.elvesId` 的位）。要卡的是：① 花灵够多（一次最多 12 只）② 到期时间（短时长先收） ③ 月令币过期前花掉。好友助力只是**加成**（`$friendHelpNum=1, $friendAddRate=10, $friendTime=150`），非必需 |
| **8. 自动化判定** | ⚠️ **需要动作支持**：缺「派遣」动作（`dispatch`）。`work/` 对 `gs.flowerElvesPlace` **零命中**。但动作是**纯自己发起、不依赖真人**，做成后是稳定被动收益 ⇒ 优先级中 |

**花灵相关表的正确分工**（避免混淆，前序 spec 未区分）：

| 表 | 作用 |
| --- | --- |
| `c_flowerElves`（5 行） | **派遣位**（placeId 1~5）与全局规则（`$moneyId / $takeTime 不在此 / $dispatchRange / $elvesLimit=300`） |
| `c_flowerElvesBook`（222 行） | **花灵图鉴条目**：`mainFlower + secondaryFlower → flowerElves(item)`，`expId` 花灵经验；`$takeTime=[1800,3600,5400,7200]`、`$elvesMoney=[1,2,3,4]` 都在这里 |
| `c_flowerElvesBookLvl`（11 行） | **图鉴等级**：`$lvMax=10 / $lvMax2=5`，升级消耗 `upCost`（月令币）+ `goldCost1~4`（金币 60000~150000） |
| `c_flowerElvesBookDraw`（222 行） | **图鉴抽卡池**（见 3.6） |
| `c_flowerElvesMoney`（4 行） | 各期花灵货币 id 与有效区间 |
| `c_flowerElvesTime`（18 行） | 期数时间表 |
| `c_flowerElvesPass*`（4 张） | 花灵战令（另属活动线） |

---

## 4. 公会线（9 个入口）

> **统一前提**：本章 **9 个入口全部需要「已加入公会」**（见 §2.1）。账号 B（8 级）**一个都做不了**。账号 A（37 级，15 块公会田）**全部具备前提**。
> 公会本体数据：`G.IFml` 35 字段（`name:4, lvl:6, expc:7, wealth:8, score:9, mbCnt:27, bldCountMap:30, raceLvl:103, titleId:109, ...`）；`c_fml.$max=17`（公会 17 级）、`c_fml.$weekMax=200`、`c_fml.$joinCd=21600`(6h)。

### 4.1 公会宝箱（`gs.fml.recvBox`）—— ❌ 死接口，配置也缺

| 项 | 内容 |
| --- | --- |
| **1. 入口** | 客户端**找不到 UI 调用点**。`FmlCtrl.recvBox@8222375` 定义存在，但 `countSrc("fml\\.recvBox")=1`（只有定义处），全库 **0 处调用** |
| **2. 一句话玩法** | 原设计：公会成员做建设攒活跃，开公会箱子拿奖 |
| **3. 玩家要做的动作** | 未知（无 UI） |
| **4. 前置成本** | 未知 |
| **5. 刷新周期** | `G.IFmlMb = { ..., boxes:12, uBoxTime:"13:Date", raceBoxNum:100 }` 有字段，但无界面消费 |
| **6. 收益明细** | **配置缺失**：`c_fmlBld` 列字典实解为 `{..., rwds:"I", $boxes:"A", $dailyCountMap:"B"}` —— `$boxes` 列**存在但该表 meta 行无值**。红点逻辑 `FmlCtrl._onEnterGame@8220700` 里写的是 `mo.D.getMCfg("c_fmlBld").$boxes || []`，取到 `[]` ⇒ 红点永假 |
| **7. 收益最大化关键** | 不可领 |
| **8. 自动化判定** | ❌ **不做**（无 UI 入口 + 配置缺值 + 疑为废弃接口） |

> **前序 spec §2.5 #68「公会宝箱 `FmlCtrl.recvBox`」需要更正**：本版本它不是可领入口。真正可领的"公会箱子"是**公会赛宝箱**（见 §4.5，`gs.fml.openFmlRaceBox {isAll}`）。

### 4.2 公会建设（`gs.fml.bld {id}`）—— 唯一低成本、可自动化的公会入口

| 项 | 内容 |
| --- | --- |
| **1. 入口** | `PFmlBuildDlg._tap_btn_ad@2822170`（视频捐献）/ `_tap_btn_gld@2822483`（金币捐献）/ `_tap_btn_dmd@2822644`（元宝捐献）。出现条件：`sys_fml` 开 + 有公会 |
| **2. 一句话玩法** | 给公会捐东西，换「公会币 + 公会财富 + 竞赛积分」，公会币能在公会商店买材料、解锁公会田 |
| **3. 玩家要做的动作** | 点对应按钮 → `fmlCtrl.bld({id})`（id = `c_fmlBld` 行 id）。视频捐献走 `UT.share(14, {opType:1, id:1})` |
| **4. 前置成本（实解 `c_fmlBld` 3 行 + `$dailyCountMap`）** | **见下表**。注意：`$dailyCountMap={"1":1,"2":5}` ⇒ **视频 1 次/日；金币+元宝合计 5 次/日**（客户端原式：`$$value = a - (bldCountMap[2]||0) - (bldCountMap[3]||0)`） |
| **5. 刷新周期** | 每日重置（`FmlBldCtrl.bldCountMap` getter 用 `UT.calIsRefresh(d.bldTime)` 跨天清零）。错过即丢，无补领 |
| **6. 收益明细（逐行实解）** | 见下表 |
| **7. 收益最大化关键** | ① 视频捐献是**唯一白送元宝10** 的，但需 `sdk.isEnabled("playVideo")` + `UT.checkShareOpen(14)`，**PC 端不可用**。② 金币捐献 5 次 = 5万金币 → 50 公会币 + 50 财富 + 50 竞赛积分，**金币是软货币，建议每天打满 5 次金币捐献**；元宝捐献净亏，**不做** |
| **8. 自动化判定** | ⚠️ **需动作支持**（金币捐献）。`work/` 对 `gs.fml.bld` **零命中**。风险低（不花元宝即可），**建议做，但必须把钱锁定在 id=2** |

| `c_fmlBld` 行 | 名称 | 每日次数 | 消耗 | 产出元宝(1) | 公会币(53) | 公会财富(15) | 竞赛积分 | 判定 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| id=1 | **视频捐献** | 1（`$dailyCountMap["1"]`） | 看广告（`shareId=14`） | **+10 元宝**（`rwds=[[1,10]]`） | `ctb=20` | `wealth=20` | `score=20` | ❌ PC 端无广告能力 |
| id=2 | **金币捐献** | 与 id=3 共享 5 次 | **金币 10000**（`items=[[11,10000]]`） | — | `ctb=10` | `wealth=10` | `score=10` | ✅ **推荐：5 次/日 = 5万金币 → 50 公会币 / 50 财富 / 50 积分** |
| id=3 | **元宝捐献** | 与 id=2 共享 5 次 | **元宝 10**（`items=[[1,10]]`） | — | `ctb=20` | `wealth=20` | `score=20` | ❌ **净亏元宝**（5×10=50 元宝只换 100 公会币，无元宝回流） |

**公会币/财富的出口（实解）**：
- `c_shop_fml`（35 行）公会商店：`costs=[53, 100]` ⇒ 100 公会币换 10 件材料（杀虫剂/抑菌剂/除螨液…），`bLimit:["1"]` 建造位限购。对照材料商店同物品金币价 3200~16000/件 ⇒ **100 公会币 ≈ 3.2万~16万金币的等价材料**，2 天金币捐献（10 万金币）换 100 公会币 ⇒ **略有盈余但不大**。
- `c_fmlLand.unlockCost` 解锁公会新田：`[53,20] / [53,30] / [53,40] / [53,50] / [53,60] / [53,70]`，`unlockLvl` 1~14 ⇒ **公会币是解锁公会田的唯一货币**。
- `c_fmlShopSkill`（12 技能）**用公会财富(15)** 买：`wealthCost` 4000 / 6000 / 10000 / 15000 / 20000 / 25000 / 30000 / 35000 / 40000 / 20000 / 50000 / …，效果是「公会商店 N 折商品出现概率 +X%」/「首次刷新半价」/「免费刷新次数+1」。

### 4.3 公会森林能量（`gs.fmlForest.collectEnergy {type}`）

| 项 | 内容 |
| --- | --- |
| **1. 入口** | `PFmlForestEnergyItem._tap_grp_touch@2993904`（`PFmlForestUI@2989123`）。条件：`sys_fmlForest` 开（同一 $mainTask 1150001） |
| **2. 一句话玩法** | 公会成员做任务攒「公会树能量」，谁攒到谁去收，能量汇总到公会能量树，树够了就能申请种梭梭树 |
| **3. 玩家要做的动作** | 收能量：`fmlForestEnergyCtrl.collectEnergy(type)`。攒能量：做 `c_fmlForest` 指定的 3 类任务（**公会建设** / **消耗水滴** / `taskType=20`） |
| **4. 前置成本（实解 `c_fmlForest`）** | 见下表；上限 `$maxItemNum=[210,280,10000]`、`$rchgChange=10`、`$forestLimit=100`、`$playerLimit=50`、`$maxFmlNum=10000` |
| **5. 刷新周期** | `energyMap`（本期）+ `energyWeekMap`（本周），跨周重置 |
| **6. 收益明细** | 能量本身 = `c_item#1039 公会树能量`。最终产出 = 能量树（`c_fmlForestInfo` **只有 1 行**：`{name:"梭梭树", treeCost:252000, treeLvl:3, treeArea:"敦煌市"}`，**无 reward 列**）⇒ **具体奖励未验证**。申请种植需 `fmlForestTotalCtrl.d.totalEnergy >= c_fmlForestInfo(tree).treeCost` 且**必须是会长**（`logic_fmlForestApply@416337` 判 `fmlCtrl.d.ceoId === usrCtrl.d.id`） |
| **7. 收益最大化关键** | 收益不透明 ⇒ 只做"收能量"这一步（无成本、无风险），种树不碰 |
| **8. 自动化判定** | ⚠️ `collectEnergy` **可自动化**（`work/` 零命中，需新接线），但需先有能量产出（依赖公会建设/耗水滴）。种子环节 ❌ 需会长权限 |

| `c_fmlForest` 行 | type | 触发任务 | 能量 |
| --- | --- | --- | --- |
| 1001 | 1（energyType=1） | `taskType=2010` 公会建设，`taskParam=6`，`perTaskParam=[1,5]` | **30** |
| 1002 | 1（energyType=2） | `taskType=3028` 消耗水滴，`taskParam=200`，`perTaskParam=[5,1]` | **40** |
| 1003 | 2（energyType=3） | `taskType=20`（未验证语义） | — |

### 4.4 公会花展分享（`gs.fmlFlowerShare.*`）—— ❌ 需真人

| 项 | 内容 |
| --- | --- |
| **1. 入口** | `PFmlShareGetDlg._tap_btn_confirm@2868330`（领取）、`PFmlShareCell_my@2854292`、`PFmlShareChoosePageCell@2859983`（分享） |
| **2. 一句话玩法** | 把自己的花挂到公会花展位给别人看/偷，别人来偷你能拿返还，你去偷别人也拿东西 |
| **3. 玩家要做的动作** | 分享：`fmlFlowerShareCtrl.share({slotId, flowerId})`；偷：`take({dstUid, slotId})`（**dstUid = 别的公会成员**）；领取：`recvRwd({slotIds})`；解锁位：`unlock({slotId})` |
| **4. 前置成本（实解 `c_fmlFlowerShare` 4 行 + meta）** | 花展位 4 个：位 1 免费（`$initPlaceId=1`）、位 2 `unlockCost=[1,50]` **元宝50**、位 3 **元宝150**、位 4 **元宝300**。`$guildWelfareCost=[2000,6000,12000]`（公会福利成本）。`$shareMax=4`(每日分享上限)、`$takeMax=4`(每日偷取上限)、`$initTakeNum=1`、`$baseRwd=1`、`$takeRwd=4`、`$takeAllRwd=5`、`$takePercent=25`(被偷返还比例) |
| **5. 刷新周期** | 每日（`IFmlFlowerShare.tdyTakeCnt + lastTakeTime`，`FmlFlowerShareCtrl.getTdyTakeCnt` 跨天清零） |
| **6. 收益明细** | `$baseRwd/$takeRwd/$takeAllRwd` 都是"索引/数量"，**具体物品配置未解出**（`c_fmlFlowerShare` 数据行只有 `unlockCost`）⇒ **未验证** |
| **7. 收益最大化关键** | **必须别的公会成员真的挂花展、且真的被偷**。单号无法自给 |
| **8. 自动化判定** | ❌ **不做**（需真人；且解锁位要花元宝 50/150/300） |

### 4.5 公会赛任务 / 宝箱（`gs.fmlRace.*` + `gs.fml.openFmlRaceBox`）

| 项 | 内容 |
| --- | --- |
| **1. 入口** | `PFmlRaceTaskPanel@3106467`/`PFmlRaceTaskDlg@3120411`/`PFmlRaceTaskCell@3104770`（任务）；`PFmlRaceBoxPanel._openBox@3149682`（开箱）；`PFmlRaceRwdPanel@3147296`（奖励兑换）。场景 `PFmlRaceScene@3087678` |
| **2. 一句话玩法** | 公会之间比"船划得快"，成员领任务（收获花朵等）交任务攒**竞赛积分**，积分推船 + 每 700 分得 1 个宝箱；赛季结束按名次发奖，奖励可用**竞赛币**兑换 |
| **3. 玩家要做的动作** | ① `fmlRaceMgr.getTaskList` → `takeTask({taskMsId})` 领任务 → ② 完成条件 → `finishTask({taskMsId})` → ③ 每 700 积分 `openFmlRaceBox({isAll})` 开箱 → ④ `PFmlRaceRwdPanel._tap_btn_exchange@3149xxx` 用竞赛币兑换。可 `refreshTask({idx})` / `giveUpTask` / `upgradeTask` / `buyTaskNum({num})` |
| **4. 前置成本（实解）** | 任务类型极度依赖花：`c_fmlRaceTask` **116 行 / 4 group × 29**，其中 `type=3036`（收获指定花朵）**60 行**。典型任务：`收获 280 朵某花`（`valueRange=[280×6]`，`valueRangeWeight=[23,20,18,16,13,10]`），限时 `time=[270]` 分钟。刷新成本 `$refreshCost=[2,8,16]`（元宝 2/8/16），放弃每日 `$giveUpTime=3` 次，任务 `$deleteTime=90` 分钟后失效。`$upgradeMultiple=[15000,16000,18000,20000]` |
| **5. 刷新周期** | **赛季制**：`c_fmlRace.$competitionTime=[2,9,132]` ⇒ 每月第 2 天 9 点开赛、持续 132 小时；`$prepareTime=[2,0]` / `$matchTime=[2,3]`。**错过 = 本赛季全丢** |
| **6. 收益明细（实解）** | **宝箱**：`$fmlBox=[1010,700]` ⇒ 每 **700 竞赛积分** 1 箱；`$fmlBoxRed` **30 项加权池**：随机培育材料×40(w250) / ×20(w500) / ×12(w1000) / 各类材料×6(w294~295)。<br>**赛季排名奖**（`c_fmlRace.prize`，前两位是 iid/数量）：<br>· 丁级 `taskNum=9`：公会币×220、**元宝×35**、金币×328888、花坊币×65、加速卡×100<br>· 丙级 `taskNum=12`：公会币×260、**元宝×40**、金币×428888、花坊币×85、加速卡×120<br>· 乙级 `taskNum=15`：公会币×320、**元宝×45**、金币×550000、花坊币×105、加速卡×140<br>· 甲级 `taskNum=18`：公会币×380、**元宝×50**、金币×666666、花坊币×130、加速卡×160<br>**兑换价**：`$prizecost=[1009,20]` ⇒ 每件奖励 **竞赛币 20**（客户端 `_allCost = 5*n = 100` 竞赛币换 5 件） |
| **7. 收益最大化关键** | 三条硬条件同时满足才有收益：① 有公会 ② 赛季在跑 ③ **有足够花材去完成"收获 280 朵"类任务**。元宝来源仅 `元宝×35~50`（权重 8），是**公会线唯一的元宝出口**，但量很小。建议：**只做"交任务 + 开箱"，不做元宝刷新/升级/买次数** |
| **8. 自动化判定** | ⚠️ **需要动作支持**：缺「接任务 / 交任务 / 开箱」链路，且**依赖花材产能**。`work/` 对 `gs.fmlRace\\.` **零命中**。可做，但工程量和收益不成正比 ⇒ **排二级** |

### 4.6 公会头衔 / 荣誉（`gs.fmlHonor.honorBuy` / `gs.fml.chgTitle`）—— 收益 ≈ 0

| 项 | 内容 |
| --- | --- |
| **1. 入口** | `PFmlTitleDlg._tap_btn_wear@2948407`（佩戴）、`PFmlTitleCell._initData@2949251`；荣誉商店 `PFmlShopHonorPanel@2943140`、`PFmlTitleHonorDlg@2953696`。系统开关 `sys_fmlTitle` |
| **2. 一句话玩法** | 公会赛名次/连胜换取"称号"（甲级冠王、甲级连冠），纯展示 |
| **3. 玩家要做的动作** | 打够条件 → `fmlTitleCtrl.chgTitle({titleId})` 佩戴 / `unloadTitle` 卸下；荣誉兑换 `FmlHonorCtrl.honorBuy({suitId})` |
| **4. 前置成本（实解）** | `c_fmlTitle` **6 行**：<br>· 7500 甲级%s冠王（type=100，lvlMax=4）`timeLimit=2025.12.28` **已过期**<br>· 7501 甲级%s连冠（type=200，lvlMax=4）`timeLimit=2025.12.28` **已过期**<br>· 7502 `%s公会`（type=300，lvlMax=4，无 timeLimit）<br>· **7503 甲级%s冠王（type=100，lvlMax=11）`timeLimit=2026.12.27` ← 当前在期**<br>· **7504 甲级%s连冠（type=200，lvlMax=11）`timeLimit=2026.12.27` ← 当前在期**<br>· 7505 明星公会（type=400）`timeLimit=2026.07.21-07.26` 已过期<br>`c_fmlTitleLvl` **27 行**：等级门槛 condition = 3/5/10/15/20/25/30/35/40/45/50（累计次数） |
| **5. 刷新周期** | 赛季/年度（`timeLimit` 2026.12.27）；`c_fml.$abdicationCd=604800`(7 天)、`$chgFlagCd=30` |
| **6. 收益明细** | `c_fmlHonor` 2 行：`gameRank=[[1,1,1000],[2,2,800],[3,3,600],[4,10,300],[11,20,150],[21,50,50]]`（公会赛排名 → **繁荣币(item 60)**）、`merit=[[7122,100],[7121,40],[7120,20],[7119,0],[7118,0]]`（称号 7122 王者花匠 / 7121 大师花匠 / 7120 黄金花匠 / 7119 白银花匠 / 7118 青铜花匠 的荣誉值门槛）。`$coinId=60`（繁荣币），`$actTypes=[5601,5602,5603,6801]` |
| **7. 收益最大化关键** | **无属性加成证据**（`PFmlTitleDlg` 只有 wear/unload 与 `FmlTitleRefresh` 事件）⇒ **纯展示，收益≈0**。唯一可能的实际收益是 `merit` 换来的称号道具（item 7118~7122，type=2 消耗品/收藏），也不产元宝 |
| **8. 自动化判定** | ❌ **不做**（收益为展示性；且头衔依赖公会赛名次 = 需团队成绩） |

### 4.7 物品交换（`gs.productExchange.recvProduct`）—— ❌ 需好友

| 项 | 内容 |
| --- | --- |
| **1. 入口** | `PProductExchangeShelfCell._tap_grp_recv@4349544`；`UsrProductExchangeCtrl` |
| **2. 一句话玩法** | 和**好友**之间摆货架、互相用物品换物品 |
| **3. 玩家要做的动作** | `enter {}` → `getFriendList {specificFriendIds}` 选好友 → `exchangeProduct {sellerUid, shelfId, shelf, password}` → `checkPassword` → 对方 `putProduct {shelfId, sellId, buyId, password}` → `recvProduct {shelfId}` 取走 |
| **4. 前置成本（实解 `c_productExchange`）** | `$shelvesNum=2`（2 个货架）、`$buyNum=2`（每次买 2 件）、`$searchCd=5`、`$appointCost=1`、`$resetTime=0`、`$passwordTimes=[5,60]`、`$recordMax=50`。**物品成本按 `c_productExchange` 29 行的 `quality` 分档（品质 2~）** |
| **5. 刷新周期** | `$resetTime=0`（未验证，疑每日 0 点） |
| **6. 收益明细** | **未验证**（`c_productExchange` 只有 `id + quality`，无 reward 字段） |
| **7. 收益最大化关键** | **不可自给**：必须"好友 + 对方上架 + 可能要密码" |
| **8. 自动化判定** | ❌ **不做** |

### 4.8 好友分享奖励（`gs.frdShare.*`）—— ❌ PC 端结构性不可用

| 项 | 内容 |
| --- | --- |
| **1. 入口** | `PFrdShareDlg`（注册于 `sys/frdShare/FrdShareDlg`，`onPre` 调 `frdShareCtrl.enter`）、`PFrdShareItemCell`、`PFrdShareRwdCell` |
| **2. 一句话玩法** | 每周把链接分享给好友，好友点进来你能领「自己那份」，好友也领一份，累计到档再开箱子 |
| **3. 玩家要做的动作** | `enter {}` → `_tap_btn_share@5310633` 调 SDK 分享 → `recvSelfRwd({idx})` / `recvShareRwd({weekId, inviterUid, idx})` / `recvBoxRwd({idx})` |
| **4. 前置成本（实解 `c_frdSharePrefix`）** | `$shareMax=5`（每周最多分享 5 次）。无货币成本 |
| **5. 刷新周期** | **每周**（`FrdShareCtrl.isCanShare` 要求 `d.weekId === UT.getFrdShareWeekId()`）。过周即失 |
| **6. 收益明细** | 数据行 3 行（id 2/3/4）：`process=[[7,10]]/[[7,20]]/[[7,40]]` ⇒ **水滴 10/20/40**。<br>meta `$rwd` **16 组**：`[[1001,10],[1001,20],[1002,10],[1002,20],[1003,1],[1004,1],[954,1],[954,2],[955,1],[955,2],[956,1],[956,2],[958,1],[958,2],[1006,200],[1006,500]]` ⇒ 加速卡10/20、花坊币10/20、雇佣书1、护身符1、随机药剂1/2、随机肥料1/2、随机土壤1/2、随机能量瓶1/2、**珍珠200/500**。<br>meta `$rwdNew=[[1,50]]` ⇒ **元宝 50**（首邀）<br>注意：这些分配**由服务端决定**（§13.8 已证 `$rwd` 在客户端 0 引用） |
| **7. 收益最大化关键** | 不可达 |
| **8. 自动化判定** | ❌ **不做**。双重阻断：① 需真人好友 ② `_tap_btn_share` 走 `sdk.isEnabled("invite")`，PC 端落到 `mo.MSG.show("请前往抖音小游戏端进行分享")`，**连分享链都发不出**。硬造 `recvShareRwd` 等于伪造邀请关系，风险=高 |

---

## 5. 任务成长类（6 条）

> 通用机制：任务总线是 `taskTot`（`G.ITaskTot`），子账本 `week / ach / inv / sysMap[classify] / dly / main`。除系统任务外**都不产经验**（前序 §14.1 已逐表核验）。

### 5.1 周活跃任务（`c_task_week` / `gs.taskWeek.recv {id}`）

| 项 | 内容 |
| --- | --- |
| **1. 入口** | `PTaskCell._tap_btn_get@2797004 / @2797120`（type=2 分支）；控制类 `TaskCtrl_week.recv@8384704`。**出现条件**：无等级门槛（`c_open` 里无独立开关），主线推进后即有 |
| **2. 一句话玩法** | 一周内累计攒「活跃度」，到 100/200/350/500/650 五档各领一次奖 |
| **3. 玩家要做的动作** | **必须先攒活跃度**：活跃度来自**每日任务**（`c_task_dly` 每条给 `score=15~20`）。攒够后点「领取」→ `taskCtrl_week.recv(id)`。`TaskCtrl_week._getTaskList` 用 `progress[3026]` 作当前值 |
| **4. 前置成本** | 0 货币。真实成本 = **每天做完每日任务**（`c_task_dly` 11 条里随机 3 条/日，`$randTaskNum=3`，每条 score 15~20 ⇒ 每日最多 ~60 活跃度，一周 ~420）。**要拿满 650 档必须 7 天几乎全勤** |
| **5. 刷新周期** | **每周一 0 点**刷新（`$refreshTime` 未见独立配置，按 `taskTot.week` 周键）。**错过 = 永久丢**（无补领接口） |
| **6. 收益明细（`c_task_week` 5 行实解）** | 见下表，**合计 元宝×70 / 周** + 水滴20 + 加速卡20 + 花坊币30 + 雇佣书7 |
| **7. 收益最大化关键** | **必须先做每日任务**，"只领"领不到——`value=[100..650]` 是活跃度门槛。**70 元宝/周 = 3640 元宝/年**，是周期型元宝来源里最稳定的一条。要卡的是「别断周」 |
| **8. 自动化判定** | ⚠️ **需要动作支持**：缺「每日任务」链路（`work/` 对 `gs.taskWeek` / `gs.taskAch` **零命中**；每日任务 `gs.taskDly` **有实现**，见 §2.2 #16/#17 与 `work/daily-task-state.mjs`）⇒ **只要每日任务在跑，周活跃的"动作"其实已经被覆盖了**，缺的只是「领」这一下 ⇒ **实际判定 = ✅ 可做（低成本接线）** |

| `c_task_week` 行 | idx | 活跃度门槛 | 奖励（实解） |
| --- | --- | --- | --- |
| 30260001 | 1 | 100 | **元宝×10** + 水滴×20 |
| 30260002 | 2 | 200 | **元宝×10** + 雇佣书×2 |
| 30260003 | 3 | 350 | **元宝×15** + 加速卡×20 |
| 30260004 | 4 | 500 | **元宝×15** + 花坊币×30 |
| 30260005 | 5 | 650 | **元宝×20** + 雇佣书×5 |
| **合计** | | | **元宝×70** / 水滴20 / 加速卡20 / 花坊币30 / 雇佣书7 |

> 前序 §2.2 #18 说「元宝合计 70/周」—— **实解确认 70，正确**。但前序把"前置"写成了「每周 0 点刷新」就完了，实际**真正的前置是每日任务产出活跃度**，这点本文补上。

### 5.2 成就（`c_task_ach` / `gs.taskAch.recv {id}`、`.recvOneKey {id}`）

| 项 | 内容 |
| --- | --- |
| **1. 入口** | `PFloristTaskCell._tap_btn_get@2626245`；控制类 `TaskCtrl_ach.recv@8261802` / `recvOneKey@8261886`；红点 `TaskCtrl_ach`（用 `s >= c_task_ach[id].value` 判定） |
| **2. 一句话玩法** | 17 个"里程碑"式累计成就（累计登录 3 天、种植 500 朵、培育 30 次…），达成即解锁，点一下领一个**花种/花瓶** |
| **3. 玩家要做的动作** | **纯到点白送**。所有 17 条的 `type` 都是**累计行为计数**，只要你还在玩就自动涨。点「领取」即可 |
| **4. 前置成本** | **0**。唯一例外：`id=100001 观看视频 50 次` 需要广告能力（PC 端不可用） |
| **5. 刷新周期** | **永久一次性**，不刷新、不重置、不丢 |
| **6. 收益明细（17 行实解）** | 见下表。**合计：17 个花种/花瓶各 ×1**，**没有元宝、`achPoint` 全为 0** |
| **7. 收益最大化关键** | **只领就够了**，不用做任何额外动作。**但收益极低**：全是「花种×1」（可种植）和 2 个花瓶（丹青瓷瓶、锦扇花容）。**没有元宝** |
| **8. 自动化判定** | ✅ **纯领取可做**。`work/` 对 `gs.taskAch` **零命中**，需新接线。**优先级低**（收益是花种，需要额外的种植动作才能变现；除非缺这几个花种去开图鉴） |

| `c_task_ach` id | type | 条件值 | 标题 | 奖励 |
| --- | --- | --- | --- | --- |
| 10001 | 1 | 3 | 累计登录（一） | 红鹤芋×1 |
| 20001 | 1 | 5 | 累计登录（二） | 冰蓝矮牵牛×1 |
| 30001 | 1008 | 500 | 种植鲜花 | 浅橘乒乓菊×1 |
| 40001 | 1003 | 100 | 购买道具 | 浅白乒乓菊×1 |
| 50001 | 1002 | 180 | 摘取鲜花 | 锦扇花容×1 |
| 60001 | 1001 | 20 | 培育鲜花（一） | 浅粉乒乓菊×1 |
| 70001 | 1001 | 25 | 培育鲜花（二） | 丹青瓷瓶×1 |
| 80001 | 1001 | 30 | 培育鲜花（三） | 香水百合×1 |
| 90001 | 1009 | 400 | 居民订单 | 明黄矮牵牛×1 |
| 100001 | 1005 | 50 | **观看视频** | 凤梨花×1（**PC 端做不到**） |
| 110001 | 1006 | 60 | 顾客好评 | 薄藤铁线莲×1 |
| 120001 | 1010 | 30 | 采集珍珠 | 淡粉矮牵牛×1 |
| 130001 | 1011 | 24 | 宫廷特供 | 迎春花×1 |
| 140001 | 4 | 200 | 使用元宝（一） | 竹韵花影×1 |
| 150001 | 4 | 500 | 使用元宝（二） | 花影流光×1 |
| 160001 | 4 | 1000 | 使用元宝（三） | 白鹤芋×1 |
| 170001 | 1012 | 30 | 主线任务 | 紫藤流韵×1 |

> 注意 `type` 的语义由表转换器推导：`mo.D.registerTranser("c_task_ach", …) → n.type || (n.type = Math.floor(n.id/1e4))` —— 但配置里 `type` **显式有值**且与 id 高位不一致（例：id=30001 而 type=1008），说明 `type` 是**行为类型枚举**（1001 培育 / 1002 摘取 / 1003 购买 / 1005 看视频 / 1006 好评 / 1008 种植 / 1009 居民订单 / 1010 珍珠 / 1011 宫廷特供 / 1012 主线 / 4 使用元宝 / 1 登录天数），具体枚举名**未验证**。

### 5.3 邀请任务（`c_task_inv` / `gs.taskInv.recv {id,isPro}`、`.recvOneKey {id}`）

| 项 | 内容 |
| --- | --- |
| **1. 入口** | `PActCultivateGiftTaskCell._tap_btn_recv@3286415`；控制类 `TaskCtrl_inv.recv@8263833` → `{id, isPro: r?1:0}` |
| **2. 一句话玩法** | 你邀请了多少个新人绑定了你的邀请码，绑定人数到 10/11/12/…/65 各领一档（**双账本**：普通档 `rewards` / 高级档 `rewards_pro`） |
| **3. 玩家要做的动作** | **必须先"拉人绑定"**。`value` = 绑定人数门槛（**10 ~ 65**）。**我们无法给自己拉 10 个真人** |
| **4. 前置成本（实解）** | `value` 10~65（邀请绑定人数），`deduct` 115~2500（**语义未验证**，前序 §14.4 未验证项 4 仍未解）。`$rchgIds=[130,131,132,133,134]`（高级档与充值档位挂钩）、`$classifications=[[1],[2],[3],[4],[5]]` |
| **5. 刷新周期** | **永久累计**，无刷新（`taskTot.inv.recvMap` / `recvMap_pro` 双账本记录） |
| **6. 收益明细（实解 `c_task_inv` 67 行）** | `rewards` 字段 **全部为空**；只有 `rewards_pro` 有值。<br>**`rewards_pro` 全领完合计**：**元宝×24160**（！！）+ 杀虫剂240 + 抑菌剂428 + 除螨液586 + 烟叶水561 + 硫磺剂602 + 甘草液320 + 农家肥80 + 草木灰185 + 石灰粉213 + 兽骨粉110 + 蒜皮液140 + 鱼粉117 + 木醋液450 + 贝壳粉382 + 松针肥450 + 酒糟肥320 + 海藻肥290 + 园土170 + 黄土195 + 黏土89 + 砂土143 + 酸性土376 + 碱性土182 + 有机土318 + 石灰土340 + 泥炭土550 + 腐殖土240 + 稻壳炭土134 + 强光能量瓶208 + 微光能量瓶104 + 弱光能量瓶60<br>含元宝的 34 行，单行元宝 180 / 300 / 500 / 600 / 800 / 1000 / 1200 / 1500 / 1800 / 2000 / 2500 |
| **7. 收益最大化关键** | **理论天花板很高（2.4 万元宝）但完全不可达** —— 卡在"必须真有 10~65 个新人绑你的邀请码"。这是**拉新专属**的收益面 |
| **8. 自动化判定** | ❌ **不做**（需真人拉新；`new` 号也是我们自己的小号，但把一个大号当唯一"好友"只能拿到 `value=10` 之前的那一档都不够） |

> **修正前序 §2.2 #21**：前序写「`c_task_inv` **37 行** → 材料 7~10 件 + **元宝 180/档**」。实解是 **67 行**、元宝不只 180（还有 300/500~2500），总元宝 **24160**。前序低估了一个数量级。

### 5.4 系统任务 173 条（`c_task_sys` / `gs.taskSys.recv {taskId}`、`.recvOneKey {classify,grpId}`）

| 项 | 内容 |
| --- | --- |
| **1. 入口** | 客户端**无独立 UI 面板**（前序 §2.2 #22 已判「客户端 UI 未接线」）。入口是红点/外部跳转；控制类 `TaskCtrl_sys.recv@8267601` / `.recvOneKey@8267691` / `.recvLvlRwd@8267811`（等级变体）/ `.giftBuy@8267928`（**付费**） |
| **2. 一句话玩法** | 一大堆"累计型"小任务（累计登录 N 天、累计培育 N 次…），每条给 **元宝×5 + 经验 1~8** |
| **3. 玩家要做的动作** | **纯累计到点**（`type=5` 占 170/173 条，`targetCount` 10/20/35/… 是累计次数；`type=1` 3 条是等级型 `targetCount` 1/2/3 → 奖励经验 34/35/36）。**但见下方"硬阻断"** |
| **4. 前置成本** | 0 货币。**但功能性前置**：`$openIds = {"1":"friend","2":"crossFrd"}` ⇒ **classify=1 的 36 条需要"好友系统"已开启，classify=2 的 137 条需要"跨服好友"已开启**。而 `c_open[friend].cnd=[["$mainTask","290001"]]` ⇒ **主线推到第 29 步**（大约 3~5 级）即可，不是死路 |
| **5. 刷新周期** | **永久累计**（`taskTot.sysMap[classify].recvMap`），`$limitTimes={"1":15,"2":15}`（疑似每日限领 15 次，**未验证**） |
| **6. 收益明细（173 行实解）** | **173 行全部含元宝**：**元宝合计 865**（每条固定 ×5）+ **经验合计 11489**（`addExpc` 另有 10/20/30… 的阶梯，日用不上）。`c_task_sys_lvl`（等级变体）另发 `rwdO` 列 |
| **7. 收益最大化关键** | **865 元宝是确定的、无需额外动作的红利**（只要主线过 29 步）；**唯一成本是"经验会触发经验保护闸"** —— 前序 §14.1 明确：**只有 `gs.taskSys.*` 需要进经验白名单**（累加 11489 经验）。要最大化就先看经验闸会不会拦截 |
| **8. 自动化判定** | ⚠️ **需要动作支持 + 需改经验白名单**。`work/` 里已实现的是 `gs.taskSys.recvLvlRwd`（等级变体，见 `work/level-reward-state.mjs:20`），**`recv` / `recvOneKey` 零命中**。收益 865 元宝 + 大量经验 ⇒ **优先级高**，但要先解决经验闸 |

> **classify / grpId 结构（实解）**：classify=1 共 36 条（grpId 1:20 / 2:8 / 3:5 / 4:3），classify=2 共 137 条（grpId 1:5 / 2:4 / 3:3 / 4~8 各 25）。`recvOneKey {classify, grpId}` 一次领一组，比逐条 `recv {taskId}` 高效。
> **类型分布**：`type=5` 170 条（累计计数型）、`type=1` 3 条（等级型，奖励 `[1,5]+[2,34/35/36]`）。
> **`$lvlExpCol={"1":"exp"} / $maxLvl={"1":10} / $lvlRwdCol={"1":"rwdO"}`** ⇒ classify=1 有一个"等级 1~10"的 `rwdO` 奖励列，走另一张表 `c_task_sys_lvl`。

### 5.5 成长之路宝箱（`c_task_roadGrow` / `gs.roadGrow.recvBox {idx}`）

| 项 | 内容 |
| --- | --- |
| **1. 入口** | `PRoadGrowRewardItem._tap_itemIcon@4166217` → `roadGrowCtrl.recvBox(idx, cb)`；节点领取 `PRoadGrowTaskIR._tap_btn_get@4162618` → `gs.roadGrow.recv {id}`。**出现条件**：`c_open` 的 `roadGrow` 开关（`MainIconVsbMgr.logic_roadGrow` = `checkSysOpen(roadGrow) && !RED.roadGrow.isGetAllRwd()`）；`$labelMax=7` ⇒ **7 个分组分日开放** |
| **2. 一句话玩法** | 做一系列小任务（或到等级）攒「成长积分」，积分到 10/25/60/100 开 4 个宝箱 |
| **3. 玩家要做的动作** | **必须先做节点任务**。节点 `c_task_roadGrow` 64 行：**7 个类型节点是"纯等级"**（等级 6/9/12/14/16/18/20），其余 57 行是行为任务（收获、订单、顾客、莳花纪闻… 见 `$classifications` 的 39 个 type） |
| **4. 前置成本** | 0 货币。行为节点需要对应的游戏动作；等级节点白送 |
| **5. 刷新周期** | `$refreshTime=[0]` ⇒ 每日 0 点刷新。**永久型**（`roadGrow.gradeRecord` 记录已领下标），不丢 |
| **6. 收益明细（实解）** | **宝箱 4 档**（`$grade=[10,25,60,100]`，`$gradeReward=[[11,10000],[1008,1],[1008,1],[21282,1]]`）：<br>· idx0（10 分）→ **金币×10000**<br>· idx1（25 分）→ **VIP特权卡(1天)×1**<br>· idx2（60 分）→ **VIP特权卡(1天)×1**<br>· idx3（100 分）→ **粉红木槿花种子(21282)×1**<br>**节点奖励合计**（64 行）：元宝×160 + 水滴×60 + 金币×25000 + 随机药剂×14 + 随机肥料×12 + 随机土壤×18 + 花坊币×55 + 抑菌剂×2 + 草木灰×2 + 黄土×2<br>其中**等级节点 7 个**：6 级→元宝10 / 9 级→随机土壤×2 / 12 级→元宝10 / 14 级→随机土壤×2 / 16 级→随机土壤×2 / 18 级→随机土壤×2 / 20 级→随机土壤×2 |
| **7. 收益最大化关键** | **宝箱 4 档合计没有元宝**（金币+2 张 VIP 卡+1 个花种）；元宝全在**节点**里（160 元宝）。`idx` 必须用 `$grade` 的**下标 0..3**，不是值 10/25/60/100（前序 §14.1 已提示） |
| **8. 自动化判定** | ⚠️ 节点 `gs.roadGrow.recv` **已实现**（`work/level-reward-state.mjs:21`）；`recvBox` **未实现**（`work/` 对 `gs.roadGrow` 的 10 处命中里无 `recvBox`）。动作侧已覆盖 ⇒ **补 `recvBox` 即可，低成本** |

### 5.6 剧情选项奖励（`gs.storyMain.unlock` + `gs.npc.recvStoryRwd`）

| 项 | 内容 |
| --- | --- |
| **1. 入口** | `PStoryMainDlg._tap_btn_unlock@4518137`（解锁小节）；`PStoryMainChapCell@4513298`（章节）。前提 `gs.storyMain.enter {}` |
| **2. 一句话玩法** | 花「剧情星星」解锁剧情小节，看剧情时选选项，选完给一次奖励 |
| **3. 玩家要做的动作** | ① `gs.storyMain.enter {}` → ② `gs.storyMain.unlock {}` **消耗剧情星星** → ③ `gs.npc.enter` → ④ `gs.npc.watchStory {npcId, storyId}` → ⑤ `gs.npc.recvStoryRwd {npcId, storyId}`（`NpcUsrCtrl.netRecvStoryRwd@8411929`）<br>Schema 证据：`G.GS.npcIface.IArg_watchStory={npcId:0,storyId:1}`、`IArg_recvStoryRwd={npcId:0,storyId:1}`（`BaseCtrl._tap_btn_cancel@8058274`） |
| **4. 前置成本（实解）** | **剧情星星（item 56）**：`c_storyMainSection` **1074 节**，`cost` 分布 = 30×3 / 40×3 / 50×3 / 60×4 / 70×10 / 80×10 / **85×564** / 115×66 / 140×52 / 170×59 / 195×300 ⇒ **全解锁需 剧情星星 ×133440**。而 `c_storyMainChapter.$starMax=600`、`$max=180` ⇒ **星星是稀缺资源**，只能挑着解锁。星星来源 `c_item#56.getWayText="前往种植"`（种花产出，具体产出率未验证） |
| **5. 刷新周期** | **永久一次性**（`IStoryMain` 只有 `chapter/sectionIdx`，无已领字段；前序 §14.1 已确认"无幂等字段"） |
| **6. 收益明细（实解）** | **章节奖励**（`c_storyMainChapter` 180 章，每章 `reward`）：**元宝×360** + 水滴×900 + 金币×54000 + 加速卡×1080 + 花坊币×1080 + 雇佣书×180。前 5 章：第1章 元宝10 / 第2章 金币3000 / 第3章 加速卡30 / 第4章 花坊币30 / 第5章 雇佣书5。<br>**小节里选项的奖励**：`c_npcDialog` 3927 行无 reward 字段 ⇒ **未验证** |
| **7. 收益最大化关键** | ① **章节奖励客户端 0 处读取**（前序 §14.1：`c_storyMainChapter.reward` 12 处引用、0 处读取）⇒ **服务端通关直发，不需要领**。② `gs.storyMain.unlock` 是**消费**（扣星星）不是领奖。③ 要最大化就先攒星星、按"元宝章节"优先解锁 |
| **8. 自动化判定** | ⚠️ **需要动作支持**（解锁 + 看剧情 + 领选项奖励）。`work/` 对 `gs.storyMain` / `gs.npc` **零命中**。**收益不明**（章节奖励自动发，选项奖励未验证）⇒ **优先级低** |

> **勘误前序 §2.2 #31/#32**：前序把「章节奖励」标为"客户端无领取接口 ⇒ 服务端直发"，**这个判断成立**；但把「剧情选项奖励」的接口写成 "`gs.storyMain.unlock` + `gs.npc.recvStoryRwd {}`" 是错的 —— `recvStoryRwd` 的入参是 **`{npcId, storyId}`**（schema 明证），不是空对象；且**必须先 `gs.npc.enter` + `gs.npc.watchStory`**。

---

## 6. 社交类（好友 / 交易 / 珍珠雇佣）

> 好友分享与物品交换已并入 §4.8 / §4.7（它们本质是公会+好友耦合）。这里补齐 **珍珠雇佣**。

### 6.1 珍珠雇佣（`gs.pearl.*` / `gs.pearlPlace.*`）—— ✅ 已实现，纯被动收益

| 项 | 内容 |
| --- | --- |
| **1. 入口** | 场景建筑 `PBuildPearlCollect_cart@1938623`、面板 `PPearlCollectionDlg`（`_tap_btn_recvPearl@2092592` 领取）、`PPearlHireDlg`（`_recvDailyRwd@2093986` 每日免费）、`PPearlListCell_hire._tap_btn_pearlHire@2114417`（招募）。**无等级门槛** |
| **2. 一句话玩法** | 花"雇佣书"雇别人（世界推荐玩家，不一定是好友）来你的珍珠位打工，2 小时后收珍珠；同时你也可以被雇佣去给别人采珍珠 |
| **3. 玩家要做的动作** | ① 每日点一次免费领 → `gs.pearl.recvDailyFree`；② 选人 → `gs.pearlPlace.hire {placeId, dstUid}`（**只需 1 张雇佣书**）；③ 2 小时后 → `gs.pearlPlace.recvOneKey`（一键全收）；④ 可选 `gs.pearl.draw {count}` 抽奖 / `gs.pearl.refresh` 刷推荐列表 |
| **4. 前置成本（实解 `c_pearl` / `c_pearlDraw` / `c_pearlBag`）** | · 珍珠位 4 个（`$placeMax=4`，初始 1 个 `$initPlace=[1,4]`）：位 2 = **元宝 50**（`cost=[1,50]`）、位 3 = **元宝 200**、位 4 需**月卡**（`mCardUnlock=1`）<br>· 招募成本 = **雇佣书(item 1003) × 1 / 次**（`$hireItem=1003`，`checkItemEnough(i,1)`）<br>· 雇佣时长 `$hireTime=7200` 秒（2h），冷却 `$restTime=3600` 秒（1h）<br>· 失败保底 `$hireDefGld=[11,15000]`（金币 15000）、成功率参数 `$hireRate=[9000,500]`、`$succeed=2`<br>· **抽奖**：`$drawCost=[1006,100]` ⇒ **珍珠 ×100 / 抽**；`$drawNum=[1,10]` ⇒ 可 1 抽或 10 连（10 连 = 1000 珍珠）<br>· 雇佣书来源：`c_pearlBag` 元宝商店 —— **25 元宝 = 5 张**（id 100301）、80 元宝 = 20 张、160 元宝 = 50 张（VIP） |
| **5. 刷新周期** | 每日：`gs.pearl.recvDailyFree` 给 **雇佣书 ×2**（`$dailyFree=[1003,2]`），跨天重置（`UT.calIsRefresh(recvDailyDate)`）。雇佣位 2h 循环。**错过 = 当日免费份丢** |
| **6. 收益明细（实解）** | · **每日免费：雇佣书 ×2**（= 12.5 元宝等价，按 25 元宝/5 张算 ≈ **10 元宝/日**）<br>· **雇佣产出：珍珠**。单次雇佣上限 `$manyNum=100` ⇒ **每个雇佣位 2 小时最多 100 珍珠**。采集节奏由 `c_pearlEvent` 5 档加权决定：`pearlRwd=[3,4]/[5,5]/[6,7]/[8,10]`，权重 1800/4700/3000/500 ⇒ **单次采集期望 5.38 珍珠**，`$gatherCd=180` 秒 ⇒ 2 小时约 40 次采集 ≈ 215 珍珠（会被 100 上限截断）⇒ **实际按 100 珍珠/位/2h 计**<br>· **抽奖投入产出（精确实解 55 行 / 总权重 10000）**：`$drawWgt=[[1,1300],[2,8700]]` ⇒ 每次抽奖平均 **1.87 次 roll**；单 roll **元宝期望 1.899**（元宝 188 权重 60 + 元宝 88 权重 60 + 元宝 10 权重 243；总权重 10000）<br>⇒ **100 珍珠 → 3.55 元宝期望** + 金币×1129 + 经验×696 + 水滴/加速卡/花坊币 各 2.47 + 各类材料若干<br>⇒ **10 连（1000 珍珠）→ 35.5 元宝期望** |
| **7. 收益最大化关键** | ① **每日免费必领**（纯白送雇佣书×2）② **雇佣必须打满 4 个位**，但每 2h 只有 100 珍珠/位 ⇒ 一天理论 4×12×100 = 4800 珍珠，实际受雇佣书约束（每天免费只有 2 张 ⇒ 需要元宝买或活动给）③ **珍珠抽奖是唯一珍珠出口**，EV 约 28 珍珠 : 1 元宝，不算亏但也非暴利 —— 建议**珍珠囤到 10 连再抽**（`$drawNum` 支持 10 连，避免零散） |
| **8. 自动化判定** | ✅ **已实现**：`work/automation-game-contract.mjs:96-102` 已注册 `gs.pearl.recvDailyFree` / `.getRecommendList` / `.getHireStateByUids` / `.refresh` / `gs.pearlPlace.hire` / `.recv` / `.recvOneKey`。**实测日志**：`pearlActionCount:1, pearlReceivedCount:22, pearlHireCount:0, pearlDailyFreeCount:0`（`auto-plant-20261207-222606.log`）⇒ 收取通了，**但每日免费（`pearlDailyFreeCount:0`）没在跑**、雇佣（`pearlHireCount:0`）也没跑 ⇒ **两个现成缺口，改默认即可** |

> **前序 §2.5 #74 修正**：前序写「`c_pearl.$manyNum=100` → **≈4000 珍珠/次**」—— 实解 `$manyNum` 是**单个雇佣位的珍珠上限（100）**，不是"一次 4000"。另外 `gs.pearl.draw` 的成本是 **珍珠 100/抽**（不是元宝），前序标"消耗元宝/珍珠"含糊。

---

## 7. 判定汇总表（一行一个玩法）

> 列含义：**白送** = 不需要任何游戏内动作，只要累计值/等级到；**需动作** = 必须先做某件事；**覆盖** = 我们现有 `work/` 自动化是否已实现该**动作**（不是领）；**判定** = ✅纯领取可做 / ⚠️需动作支持 / ❌不做。

### 7.1 任务成长类

| 玩法 | 白送? | 需动作? | 动作是什么 | 动作覆盖? | 成本 | 单周期收益（实解） | 判定 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 周活跃任务 | ❌ | ✅ | 每日任务攒活跃度 | ✅ `work/daily-task-state.mjs` + `gs.taskDly` 已跑 | 0 | **元宝70** + 水滴20 + 加速卡20 + 花坊币30 + 雇佣书7 / 周 | ✅ **只缺"领"** |
| 成就（17 条） | ✅ | ❌ | — | — | 0 | 17 个花种/花瓶（**无元宝**） | ✅ |
| 邀请任务（67 条） | ❌ | ✅ | 拉真人绑定邀请码 10~65 人 | ❌ | 拉新 | 元宝24160（**不可达**） | ❌ |
| 系统任务（173 条） | ✅ | ❌ | —（累计型） | — | 0 + **经验闸** | **元宝865** + 经验11489 | ⚠️ 需经验白名单 |
| 成长之路宝箱（4 档） | 部分（7 个等级节点） | ✅ | 做节点任务 | ✅ `gs.roadGrow.recv` 已实现 | 0 | 金币1万 / VIP卡1天×2 / 花种×1；节点 **元宝160** | ✅（补 recvBox） |
| 剧情选项奖励 | ❌ | ✅ | 解锁小节 + 看剧情 + 领 | ❌ | 剧情星星 | 章节元宝360（**自动发，无需领**）；选项奖励**未验证** | ⚠️ 低优先 |

### 7.2 花艺 / 花灵 / 繁荣度

| 玩法 | 白送? | 需动作? | 动作是什么 | 动作覆盖? | 成本 | 单周期收益（实解） | 判定 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **花艺师等级（type=11，53 档）** | ✅ | ❌ | — | — | **0** | **元宝2370** + 加速卡1445 + 12 称号 | ✅ **P0** |
| **收藏线（type=12，53 档）** | ✅ | ❌ | — | — | **0** | **元宝2370** + 金币993000 | ✅ **P0** |
| **花艺创作线（type=13，53 档）** | ✅ | ❌ | — | — | **0** | **元宝2370** + 水滴3970 | ✅ **P0** |
| 花艺创作（每件花瓶首造） | ❌ | ✅ | 制作花艺 `gs.flowerArt.makeFlowerArt` | ⚠️ 部分（花架/花艺模块在） | 花材 + 花瓶 | 花艺经验(item 6)×N | ⚠️ |
| 繁荣度奖励 | ❌ | ✅ | 摆装饰顶到 100 点 | ❌ | 装饰 | **未验证**（配置 reward 列空值） | ❌ 低 |
| 花灵图鉴抽卡 | ❌ | ✅ | 抽 | ❌ | **盲盒券×1/抽**（礼包买） | 花灵经验×80 + 花坊币×120 / 格 | ❌ 付费 |
| 花灵派遣 | ❌ | ✅ | 派遣花灵 `gs.flowerElvesPlace.dispatch` | ❌ | 派遣位（3/4/5 位要元宝50/100/200） | 月令币 = 派数×1~4 | ⚠️ |

### 7.3 公会 / 社交

| 玩法 | 白送? | 需动作? | 动作是什么 | 动作覆盖? | 成本 | 单周期收益（实解） | 判定 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 公会宝箱 `gs.fml.recvBox` | — | — | — | ❌ | — | **无**（0 UI 调用 + 配置 `$boxes` 空） | ❌ 死接口 |
| 公会建设·视频捐献 | ❌ | ✅ | 看广告 `shareId=14` | ❌ | 广告 | **元宝10** + 公会币20 + 财富20 | ❌ PC 无广告 |
| **公会建设·金币捐献** | ❌ | ✅ | 点金币捐献 | ❌ | **金币10000×5/日** | **公会币50 + 财富50 + 积分50 / 日** | ⚠️ 可选 |
| 公会建设·元宝捐献 | ❌ | ✅ | 点元宝捐献 | ❌ | **元宝10×5/日** | 公会币100 + 财富100 | ❌ 净亏元宝 |
| 公会森林能量 | ❌ | ✅ | 收能量（攒能量靠建设/耗水滴） | ❌ | 0 | 能量(1039)，最终树奖励**未验证** | ⚠️ 低 |
| 公会花展分享 | ❌ | ✅ | 别人来偷/你去偷 | ❌ | 花展位元宝50/150/300 | **未验证** | ❌ 需真人 |
| 物品交换 | ❌ | ✅ | 好友上架 + 交换 | ❌ | 物品 | **未验证** | ❌ 需好友 |
| 公会赛任务/宝箱 | ❌ | ✅ | 领任务→收获花朵→交任务→开箱 | ❌ | 花材 + 时间 | **元宝35~50**（排名奖）+ 30 项加权宝箱（材料为主）+ 竞赛币兑换 | ⚠️ 仅账号 A |
| 公会头衔/荣誉 | ❌ | ✅ | 打公会赛拿名次 | ❌ | 团队成绩 | **展示性，≈0** | ❌ |
| 好友分享奖励 | ❌ | ✅ | 分享 + 好友点击 | ❌ | — | 元宝50 + 18 种道具（**配置 `closed=1`**） | ❌ 功能关闭 |
| **珍珠每日免费** | ✅ | ❌ | — | ⚠️ 已实现但默认没跑 | 0 | **雇佣书×2 / 日** | ✅ **P1** |
| **珍珠雇佣收取** | ❌ | ✅ | 雇人（雇佣书×1） | ✅ 已实现 | 雇佣书 | **珍珠 ≈100 / 位 / 2h** | ✅ 已实现 |
| 珍珠抽奖 | ❌ | ✅ | 抽 | ✅ `gs.pearl.draw` 已注册 | **珍珠100/抽** | 元宝期望 **3.55/抽**（10 连 35.5） | ⚠️ 中性 |

---

## 8. 收益最大化排序（Top 优先级）

> 排序依据 = **元宝当量收益 × 可达性 ÷ 实现成本**。三档：P0（立刻做）/ P1（低成本补）/ P2（要新建动作）/ 不做。

### P0 —— 纯领取、零前置、元宝最大（合计约 **7975 元宝**）

| 序 | 玩法 | 接口 | 元宝 | 前置 | 实现成本 |
| --- | --- | --- | --- | --- | --- |
| 1 | **花艺三线达档领取** | `gs.collectRwd.recv {type:11}` / `{12}` / `{13}` | **7110** | **无**（不需要公会/好友/付费） | 低：读 `collectRwdTot.rwdMap`，按 `isCanRecv` 逐档循环 |
| 2 | **系统任务一键领** | `gs.taskSys.recvOneKey {classify,grpId}` | **865** | 主线 ≥ 第 29 步（`c_open[friend]`）；**需经验白名单** | 中：先解决经验闸 |

> ⚠️ **P0-1 的坑**：`CollectRwdMgr.isCanRecv` 判定 `exp > c_flowerCollect[type*10000+lvl+1].exp` ⇒ **必须循环领直到不能领**，一次 `recv` 只升一级。53 档 ⇒ 最多 53 次请求/类型。

### P1 —— 低成本接线（合计约 **3640 元宝/年 + 每日 2 雇佣书**）

| 序 | 玩法 | 接口 | 收益 | 前置 | 缺口 |
| --- | --- | --- | --- | --- | --- |
| 3 | **周活跃任务** | `gs.taskWeek.recv {id}` | **70 元宝/周** | 活跃度（每日任务已在跑） | 只缺"领" |
| 4 | **成长之路宝箱** | `gs.roadGrow.recvBox {idx}`（idx=0..3） | 金币1万 + VIP卡1天×2 + 花种×1 | `recv` 已实现 | 只缺 `recvBox` |
| 5 | **珍珠每日免费** | `gs.pearl.recvDailyFree` | 雇佣书×2/日 | 已实现 | **默认没开，改默认值** |
| 6 | **成就一键领** | `gs.taskAch.recvOneKey {id}` | 17 个花种/花瓶 | 累计自动达成 | 需新接线；收益为花种（要额外种植变现） |

### P2 —— 需新建动作

| 序 | 玩法 | 需要的动作 | 收益 | 说明 |
| --- | --- | --- | --- | --- |
| 7 | **花灵派遣** | `gs.flowerElvesPlace.dispatch` | 月令币（派数×1~4） | 纯自己发起（不需好友/公会）；要花灵库存 |
| 8 | **花艺创作（每件）** | `gs.flowerArt.makeFlowerArt` + `gs.collectRwd.recvArtCreateRwdByVase` | 花艺经验 | 花架/花艺模块已有基础，可复用 |
| 9 | **公会建设·金币捐献** | `gs.fml.bld {id:2}` ×5/日 | 公会币/财富/积分 | **仅账号 A**；收益间接（公会商店材料） |
| 10 | **公会赛** | `gs.fmlRace.takeTask/finishTask/openFmlRaceBox` | 元宝35~50 + 加权材料箱 | **仅账号 A + 赛季期 + 花材** |

### 明确不做（写进 spec 防后人重开）

| 玩法 | 不做的硬理由 |
| --- | --- |
| 邀请任务 | 需真人拉新 10~65 人，不可自给 |
| 好友分享奖励 | `c_open[frdSharePrefix].closed=1`（**功能已关闭**）+ `c_open[sys_callFriend].closed=1` + PC 端 `sdk.isEnabled("invite")=false` 连分享都发不出 |
| 物品交换 | 需**好友** + 对方上架（`getFriendList` / `exchangeProduct`） |
| 公会花展分享 | 需其他公会成员真的挂花展被偷 |
| 公会宝箱 `gs.fml.recvBox` | 客户端 0 UI 调用 + `c_fmlBld.$boxes` 配置空值，疑为废弃接口 |
| 公会头衔/荣誉 | 展示性，无属性/不加元宝；依赖公会赛名次 |
| 花灵图鉴抽卡 | 付费道具（盲盒券只能礼包买）驱动，产出非元宝 |
| 公会建设·元宝捐献 | 5×10=50 元宝只换公会币，**净亏** |
| 公会建设·视频捐献 | 需广告能力，PC 端不可用 |
| 装饰繁荣度 | 配置 `reward` 列空值，收益不可量化 |
| 剧情选项奖励 | 收益不明（选项奖励未验证）+ 消耗稀缺剧情星星 |

---

## 9. 未验证项（诚实标注）

| # | 未验证内容 | 为什么没法验证 |
| --- | --- | --- |
| 1 | **我们账号到底有没有好友** | `work/` 对 `frdTot` 零命中，`runtime/status/**` 与 `runtime/logs/**` 无好友字段留痕；又不能连账号查 |
| 2 | `c_task_inv.deduct`（115~2500）的语义 | 客户端无引用点，前序 §14.4 未验证项 4 仍未解 |
| 3 | `c_task_sys.$limitTimes={"1":15,"2":15}` 是"每日限领 15 次"还是别的 | 客户端 `TaskCtrl_sys` 无消费点 |
| 4 | `c_task_ach.type` 枚举名（1001/1002/1003/1005/1006/1008/1009/1010/1011/1012/4/1） | 配置只有数字，客户端无枚举常量表 |
| 5 | `c_flowerCollect.getWays`（6/8/12）→ 具体获取途径 | `JumpUT.jump(code)` 的 code 映射表未找到 |
| 6 | 花艺创作每件作品的奖励数量 N | 服务端 `$usrTot.oi.bi[6]` 下发的加成值，配置层不可解 |
| 7 | 装饰繁荣度奖励（`c_decorateProsperityLv.reward`） | 列存在但配置行无值；客户端会因此抛错 ⇒ 推断服务端直发 |
| 8 | 公会森林能量树的最终产出 | `c_fmlForestInfo` 只有 1 行且无 reward 列 |
| 9 | 公会花展 `$baseRwd/$takeRwd/$takeAllRwd/takePercent=25` 对应的具体物品 | `c_fmlFlowerShare` 数据行只有 `unlockCost`，无 reward 行；`takePercent` 语义（返还比例？）未验证 |
| 10 | `gs.fmlHonor.honorBuy {suitId}` 的 cost 与产出 | `c_fmlHonor` 只有排名→繁荣币、merit→称号 两张表；`suitId` 对应的商品表未定位 |
| 11 | `c_fmlRace.prize` 第三列（23 / 8）的含义 | 客户端 `PFmlRaceRwdPanel._refreshRwdList` 只读前两列 |
| 12 | `c_task_roadGrow` 57 个行为节点的 `type` 语义（39 个 type 值） | `$classifications` 只有数字列表 |
| 13 | 剧情选项奖励的实际内容 | `c_npc` 解码 0 行（前序 §14.4 未验证项 3 仍成立）；`c_npcDialog` 3927 行无 reward 字段 |
| 14 | 花灵派遣 `$takeTime` 与"颜色"的映射细节 | `c_flowerElvesBook.$takeTime=[1800,3600,5400,7200]` 按 item color 索引，但 color 与索引的对应关系只从代码 `d[a.color-1]` 推断 |
| 15 | `c_fml.$lvlRqd=13` / `$unlockLvl=[25,30]` / `$unlock=[[11,800000,20],[11,1120000,28]]` 的语义 | 客户端引用点未逐条追完；本文改用 `c_open[sys_fml].cnd` 作为权威解锁条件 |

---

## 10. 只读声明

本次为**只读侦察**：未修改 `work/` 任何业务代码，未执行 git 写操作，未访问 43722 控制台，未让任何账号执行 once / auto-plant，未发送任何游戏请求，未连接任何账号。
所有写入仅限 `docs/specs/2026-12-09-gameplay-handbook/` 与 `runtime/tmp/gameplay-growth/`。

### 产物索引

| 路径 | 内容 |
| --- | --- |
| `runtime/tmp/gameplay-growth/lib.mjs` | 工具库（配置实解 + game.js 类索引 + grep） |
| `runtime/tmp/gameplay-growth/tables/*.json` | 22 张关键配置表的全量实解 JSON |
| `runtime/tmp/gameplay-growth/0x-*.mjs` … `5x-*.mjs` | 30+ 个只读探针脚本（公会/好友前提、花艺/花灵、公会 9 入口、任务成长、珍珠） |
| `runtime/tmp/gameplay-growth/*.txt` | 各探针的完整输出留档 |
