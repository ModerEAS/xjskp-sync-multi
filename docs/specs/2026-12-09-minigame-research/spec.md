# 九个小游戏活动：玩法与自动化可行性研究

Status: Draft（只读侦察，未改任何业务代码）
日期：2026-12-09
执行者：子代理 minigame-research
范围：`work/game-pkg-latest/tar/game.js`（11,632,140 字符，0-based 字符偏移口径）、静态配置 `runtime/game-data/versions/35eb7/g-data.35eb7.text`（355 张表，`findLatestStaticConfigPath` 实解，当前激活）
约束：严格只读。未改 `work/` 任何源码、未执行 git 写操作、未碰 43722 控制台、未跑 once、未连任何账号、未发任何游戏请求。
取证脚本与产出：`runtime/tmp/minigame-research/`（`lib.mjs`、`01-cact.mjs` … `29-cabinet-key.mjs`、`TEMPLATE.md`、每游戏 `<id>/src.txt` + `config.json`）。

---

## 0. 结论摘要（先看这 7 条）

| # | 结论 | 证据 |
|---|---|---|
| 1 | `c_act` 152 行里 `classify` 含 6 的**恰好 9 行**，与任务清单一致：4701/4902/5401/5601/5602/5603/5604/6801/9102 | `c_act` 实解（`runtime/tmp/minigame-research/01-cact.mjs` 输出） |
| 2 | **`classify=6` 不是"玩法难度"标记，而是活动分类/排行身份标记**：它被 `G.RANK.ActRankIdentity` 注册表用来把"活动 id → 分类"，`getActTypeClassify/isUp` 只做分组 | `game.js @8109405`、`@8109463`（`mo.D.each("c_act", …n[c].push(e.id)`） |
| 3 | **9 个里只有 7 个是真·可玩小游戏**：`CONST.CELEBRITY_TYPE_LIST=[4701,5401,5601,6801,5602,5603,5604]`。**4902 焰火迎春 / 9102 身有彩翼 没有 gameStart/gameSync/gameOver**，只有 `burnFirework` / `draw` 抽奖接口，是**放烟花/抽奖演出**，不是需要操作的玩法 | `game.js @7899056`（CELEBRITY_TYPE_LIST）、`ActSpringFireworkCtrl@8499367`、`ActAnniv26WingCtrl@8551568` |
| 4 | 协议分 4 种形态（详见 §2.3）：**A 服务端权威+客户端镜像校验**（4701、5401、5602）/ **B 客户端权威+全量状态上报**（5601、5604、5603，5603 另加服务端计时）/ **C 纯抽奖**（4902、9102）/ **D 每步都是 RPC、服务端持全量状态**（6801） | §2.3 逐条 |
| 5 | **最省力的两个真·小游戏是 5401 鱼乐无穷（2048）和 4701 花漾物语（三消）**：服务端每步都回全量棋盘，客户端只需"在服务端给的盘面上找一个合法操作"发过去，**不需要预测随机、不需要搜索** | `PActGame2048GameLayer._checkMapValid@3441469`、`PActEliminateGamePanel._moveEnd@3394063` |
| 6 | **收益真相：奖励宝箱的元宝期望极低**。7 个游戏共用同一套 `$boxRwd` 权重（`[[1,100,20],[1,5,1000],[1006,100,300],[1006,5,10000],[积分,X,10],[积分,Y,60000],[11,1888,1000],[11,188,60000]]`）⇒ **≈0.0529 元宝/箱 + 0.605 珍珠/箱 + 99.5 金币/箱 + 积分**。元宝大头不在这里；而排行榜（`c_rank` 22 行里正好有这 9 个游戏各一行）发的是**称号 `titleId`**，`c_rank` 里没有任何奖励物品列 ⇒ **整族小游戏的元宝收益可能都很小**（见 §2.4） | `c_actElim/$boxRwd` 等 7 张表实解、`c_rank` 实解（`10-table.mjs c_rank`） |
| 7 | **不建议做任何"伪造上报"**：B 型（5601/5604/5603）客户端确实把完整状态+分数上传，但服务端是否校验**无法从客户端代码验证**；伪造 = 作弊，封号风险，本文一律标注为"作弊面"而非可行方案 | §2.3、§6 |

**初步分级一览（详细见 §4）**

| 活动 | 玩法 | 分级 | 一句话理由 |
|---|---|---|---|
| 4701 花漾物语 | 6×7 三消 + 顾客订单 | 🟡 | 服务端回全量盘面，找合法交换即可 |
| 5401 鱼乐无穷 | 2048（4×4） | 🟡 | 服务端回全量盘面，发方向即可 |
| 5601 香卉甜糕 | 物理落球合成（合成大西瓜） | 🔴/⚫ | 需要物理模拟；不模拟就只能"随便丢" |
| 5602 梳丝引线 | 关卡移动 + dataMd5 校验 | 🟡+ | 需重实现移动/结算逻辑才合法，但不需要 AI |
| 5603 喵铺消消 | 限时 120s 消除 + 柜子摆放 | 🟡 | 客户端上报盘面、服务端计时；需复刻消除/柜子规则
| 5604 行蚁搬画 | 蚂蚁推箱/颜色匹配 | 🔴 | 需要真求解器；且是客户端上报存档 |
| 6801 田园奇趣 | 合成 + 订单 + 仓库 | 🟡/🔴 | 每步都是 RPC、状态全在服务端；但要好收益需合成规划 |
| 4902 焰火迎春 | 抽奖/放烟花 | 🟢 | 一条 `burnFirework` 就结束，无玩法 |
| 9102 身有彩翼 | 周年抽奖 + 进度箱 | 🟢 | 一条 `draw` + `recvBoxesPrize` |

---

## 1. 方法与可复现证据链

1. **配置实解**：`runtime/tmp/minigame-research/lib.mjs` 直接复用仓库已有 `work/static-config-path.mjs` 的 `findLatestStaticConfigPath` 与 `work/flower-level-config.mjs` 的 `decodeConfigRows`（与 `runtime/tmp/yuanbao-coverage/lib.mjs` 同款表名解密），全量 355 表解码。`getRows(表名)` / `meta(表名)`（`id=-1` 行）。
2. **类切分**：`game.js` 每个类以 `,__reflect(<var>.prototype,"<NS>.<Name>")` 结尾，以此切出类边界，`who(off)` 可把任意偏移回填成 `类.方法`。
3. **偏移口径**：本文所有 `@N` 都是 **0-based 字符偏移**。
4. **工具**（任何人可复跑，见 `TEMPLATE.md`）：`11-class.mjs`（单类全文）、`14-classes.mjs`（多类）、`12-inclass.mjs` / `13-grep-classes.mjs`（类内正则）、`10-table.mjs`（表可读化）、`19-find-id.mjs`（全表搜 id）、`09-bundles.mjs`（每游戏源码+配置打包）。
5. **9 个游戏的类清单**：每游戏 bundle 里 `src.txt` 头部就是类清单与偏移；总清点见 `04-classes.mjs` 输出。

---

## 2. 公共机制（不先懂这 5 条，每个游戏的结论都会写错）

### 2.1 `classify=6` 到底是什么（纠正一个常见误解）

`c_act` 的字段是 `{id=tmpType, name, scoreId?, classify?, redCtrl?, isAct?, extParams?, rankId?}`。`classify` 在客户端只有一处用途：

```js
// game.js @8109405 附近（G.RANK.ActRankIdentity 注册代码）
mo.D.each("c_act", function(e) {
  for (var r = e.classify || [0], a = 0, s = r.length; a < s; a++) {
    var c = r[a]; n[c] = n[c] || []; n[c].push(e.id)   // 分类号 -> 活动 id 列表
  }
  o[e.id] = r
});
r.getActTypeClassify = s;  r.isUp = function(e) { … }
```

⇒ `classify` 是**活动列表分组 / 排行榜身份**用的标签，**不代表"这是个需要操作的小游戏"**。
**反证**：9 个里 4902、9102 只有抽奖接口（`burnFirework`/`draw`），没有任何 gameStart/gameSync/gameOver；而真正有整套小游戏协议的 7 个恰好等于 `CONST.CELEBRITY_TYPE_LIST`（`game.js @7899056`）。

> 注：`c_act.celebrityRwd=[itemId,num]`、`c_act.$celebrityMax=5` 与"名人/榜单"相关，**未验证**其具体用法（静态表里没有对应的领取接口，推断为服务端榜单奖励展示位）。

### 2.2 五个跨游戏共同点

1. **活动期只能从服务端 `actTot` 判断**（`ActCtrl.getPhase`），静态表的 `$openTime` 不是活动期 —— 见 `docs/specs/2026-12-09-gameplay-handbook/activities.md` §2.2。本文所有"怎么玩"都只在 `getPhase(0)===2` 时成立。
2. **每个游戏都有一套"体力"道具**（`c_item` 的 `sType=活动id`），是本活动的**唯一日上限**：

   | 活动 | 体力 id | 初始值 `$first` | 每步/每局消耗 |
   |---|---|---|---|
   | 4701 | 1300 | 50 | `ActEliminateDefine.costVit=[1,5,10,25,100]`（按 model） |
   | 5401 | 1320 | 100 | `GAME2048.UT.modeToCost={1:1,2:4,3:8,4:16}` × fishMapType.rate(1 或 2) |
   | 5601 | 1342 | 100 | `c_actDessert.$rate=[1,5,10,25,100]`（按 mode，每球） |
   | 5602 | 1621 | 25 | `c_actSpool.$rate=[1,5,10,25,100]` |
   | 5603 | 1645 | 25 | `c_actCabinet.$rate=[1,5,10,25,100]`；复活 10、加时 10 |
   | 5604 | 1656 | 25 | `c_actAntMoving.$rate=[1,5,10,25,100]`（按 mode，**每局**） |
   | 6801 | 1371 | 50 | 未验证（`$rate` 第三列是分数解锁阈值） |

   体力**补充途径**：①初始值（上表）；②活动任务/服务端每日赠送（在 `actTot` 模板里，静态表查不到）；③**付费礼包** `giftBuy`（❌）。
   **看广告（`c_share` 88 行）一条给体力的都没有**：`c_share` 里 7 个游戏的广告位全是"道具/复活/加时/加格子"（如 id=25 三消视频十字→`[[1303,1]]`、id=45 二合仓库钥匙→`[[1375,1]]`、id=71 喵铺消消时间复活5→`[[1,10]]`）；用体力 id 1300/1320/1342/1621/1645/1656/1371 全表扫描，**零命中**（`28-adshare.mjs` 输出）。
   ⇒ **每日能玩几步的上限仍然 = 未验证**，但可以确定"刷广告续体力"这条路不存在。
3. **奖励宝箱统一模型**：`openBox({batchId,num})` 消耗 `$boxCostId` 个宝箱（宝箱从玩法/订单里掉），权重表 7 个游戏同构（只换"积分道具 id"），按前端展示权重算**期望 ≈0.0529 元宝 / 0.605 珍珠 / 99.5 金币 / 约 47 积分每箱**（`132330` 权重分母）。**实际开箱由服务端决定，此为展示权重推算（未验证）**。
4. **积分/币分两条线**：`$point`（如 4701 的 1315 花漾积分、5604 的 1660 行蚁积分）进**排行榜**；`scoreId`/`$coin`（花漾币 1301、小鱼币 1321…）进**活动商店**（商店数据在服务端 `actTot.shopRcdMap`，静态表零命中 —— 用 `19-find-id.mjs 1301` 验证过）。
5. **结算期折算**：活动 `getPhase` 到 3（展示期）/4（结束）时，剩余体力按 `$powerToScore` 折成币、按 `$scoreToGold` 折成金币（`PActGame2048Panel._enter@3420329` 的 `switch(a){case 3: p=1321,d=$powerToScore; case 4: p=11,d=$scoreToGold}`）。`$scoreToGold` 在 20~60 之间 ⇒ **1 体力 ≈ 20~60 金币**，量级很小。

### 2.3 四种协议形态（这是"能不能自动化"的分水岭）

| 形态 | 特征 | 游戏 | 自动化含义 |
|---|---|---|---|
| **A. 服务端权威 + 客户端镜像校验** | 服务端持有权威盘面；客户端本地跑一份相同模拟；每步回包带**全量盘面/seed**，客户端逐格比对，不一致就报错强制刷新 | 4701、5401、5602 | **最好做**：每步都能拿到权威状态，"找一步合法操作"就够，不必预测 |
| **B. 客户端权威 + 全量存档上报** | 客户端把整局状态（球坐标/速度/棋盘/分支）序列化上传，服务端只存/结算 | 5601（物理球全量状态）、5604（`saveData` JSON）、5603（`cMaps+sltInfo+putInfo`，另加服务端计时） | **两面性**：要么实现客户端那份模拟（难），要么……伪造（作弊，不做） |
| **C. 纯抽奖/演出** | 一条 draw/burnFirework 定结果，无玩法 | 4902、9102 | 🟢 一条 RPC |
| **D. 每步都是独立 RPC** | 每次 move/useItem 都单独请求，状态全在服务端 | 6801 | 服务端权威，但要写出好策略=合成游戏 AI |

### 2.4 排行榜：9 个游戏各有一个周榜，奖励是"称号"而不是元宝

`c_rank` 22 行里**正好有这 9 个游戏各一行**（`id` = 活动 tmpType，`key` = iface 名）：

| id | key | 名称 | 额外字段 |
|---|---|---|---|
| 4701 | actEliminate | 花漾物语 | `titleId=7073` |
| 4902 | actSpringFirework | 新春排行 | `titleId=7089` |
| 5401 | act2048 | 鱼乐无穷 | `titleId=7077` |
| 5601 | actDessert | 香卉甜糕 | `titleId=7081` |
| 5602 | actSpool | 梳丝引线 | `titleId=7089` |
| 5603 | actCabinet | 喵铺消消 | `titleId=7093` |
| 5604 | actAntMoving | 行蚁搬画 | `titleId=7165` |
| 6801 | actMerge2 | 田园奇趣 | `titleId=7085` |
| 9102 | c_actWing | 彩翼星绽 | `icon=1725` |

meta（`id=-1`）：`$num=100`、`$extraNum=300`、`$typeOrder=[1,2,3,4,6]`、`$refreshCd=300`、`$rwdTypeOrder=[2,102]`、`$rankRwdNumMax=200`、`$settlementTime=[7,23]`。
⇒ 每个小游戏的榜是**周榜（结算时间 `[7,23]`，疑为周日 23:00）**，奖励发的是**称号（titleId）**，而 `c_rank` 里**没有任何奖励物品列**（奖励内容在服务端按 `$rwdTypeOrder` 下发）。
⇒ **修正 §0 结论 6 的推论**：宝箱不是元宝大头，排行榜也不是——排行榜给的是称号与少量道具。**整族小游戏的元宝收益很可能就是"宝箱那点 + 活动商店兑换"，量级很小**（最终仍需实测 `$rwdTypeOrder` 对应的服务端奖励表，见 §6 未验证 #4）。

---

## 3. 逐个游戏

> 每节结构：玩法 → 操作粒度 → 协议可解性 → 奖励 → 分级 → 投入产出。

### 3.1 4701 花漾物语（iface `actElim`，ctrl `ActElimCtrl@8473670` + `ActElimMgr@8474740`）

**玩法**：6 列 × 7 行的三消（`ActEliminateDefine.MAP_W=6, MAP_H=7`，`ElimMapMgr@8626393` ctor 里 `mapW=6,mapH=7`）。相邻两格交换，凑成 ≥3 同色即消；消除连带下落+补块，产生 combo（`$comboAdd=0.1`，每层 combo 加分）、4 连/5 连生成道具块（`ActElimMapMgr.swapBlock@8638168` 里 `addBlock(f,h,5,3)/addBlock(...,6,1)`）。**同时有"顾客订单"**：`c_actElim` 每行是一个顾客 `{needColor:[…], needNum:[…], patient:5~12, reward1:[[1314,n],[1301,n]], reward2:[分数]}`，消掉指定颜色/数量即完成订单，得**奖励宝箱 1314 + 花漾币 1301 + 积分**；`patient` 是"耐心"（有道具 1302 静心花茶把耐心设为无限）。
**时间限制**：**无实时倒计时**，回合制；限制来自体力（`costVit`）与"盘面无解即强制刷新"（`_moveEnd` 里 `preMatch()` 为空 → `MSG 2804` + `_refreshNewMap`）。
**每日次数**：体力 1300，`$first=[1300,50]`；model 1~5 每步消耗 1/5/10/25/100 体力（`ActEliminateDefine.costVit`），model 由累计分 `$scoreNeed=[20000,100000,350000,600000]` 解锁。

**操作粒度**：**每次交换 = 1 条 RPC**。
```js
// ActElimCtrl@8473670
move(batchId, model, rowBefore, colBefore, rowAfter, colAfter, ok, err)   // gs.actElim.move
useItem1(batchId, model)                       // 静心花茶（耐心无限）
useItem2(batchId, model, row, col)             // 十字绳结（消整行整列）
refreshMap(batchId, model)                     // 换盘
openBox(batchId, num)                          // gs.actElim.openBox
giftBuy(batchId, giftId, count)                // 付费，❌
```
调用点：`PActEliminateGamePanel._touchIdx@3392013` → 本地 `_elimMapMgr.swapBlock(...)` 先算，只有能消才发；`_gameMove@3392775` 发 `r.move(...)`。

**协议可解性**：**A 型，服务端权威**。
- 棋盘由**服务端下发的 seed** 生成：`ElimMapMgr.initMap(seed)` 里 `this._seedRandom=new SeedRandom(r)` + `random(1,4)`；`setMap(seed, mapData)` 支持直接按服务端 cell 恢复。
- 每步回包后，客户端把本地盘面和服务端 `i.d.map[model].cell` **逐格比对**，不一致就打印并强刷：
```js
// PActEliminateGamePanel._moveEnd@3394063
if (p[d][_].id != l.map[d][_].d.id)
  return console.log("-----双端不一致报错了！-----x："+_+"-----y："+d),
         console.log("-----客户端seed："+l.getSeed()+"-----服务端seed："+o.seed),
         … this._refreshNewMap(), c.forceRefresh=!0, void mo.MSG.show(2805);
```
- ⇒ **服务端会重放/校验操作序列**（seed + 操作序列），这也解释了为什么回包要给 `seed` 和 `oldCell/oldPos` 调试信息。
- **但**：既然每步都拿得到权威盘面，**我们不需要预测连锁**，只要"在服务端盘面上找一对相邻交换能形成 ≥3"（`ElimMapMgr.preMatch@8626393` 就是现成的找法，甚至可以直接抄这段逻辑，纯本地、无随机）。

**奖励**：订单 `reward1=[[1314,1],[1301,1]]`（1~3 个宝箱 + 等量花漾币）、`reward2` 给 50~1000 分；宝箱 1314 开箱期望见 §2.2；积分 1315 进排行榜。
**分级：🟡**。理由：协议层每步都有权威盘面 + 出招只需"找一步合法交换"，不需要搜索/规划；唯一工作量是**移植 `preMatch` 那段匹配扫描**（~60 行）。
**投入产出**：约 **2~3 人日**（移植匹配 + 发 move + 开箱 + 订单判断）；每天收益 = 体力步数 × (订单奖励 + 积分)，元宝主要看排行榜。**值得做**（同类里最稳）。

### 3.2 5401 鱼乐无穷（iface `actGame2048`，ctrl `ActGame2048Ctrl@8481231` + `ActGame2048Mgr@8482366`）

**玩法**：**2048**。4×4 盘（`_initGameCfg@3438820`：`rowNum:4, colNum:4, initNum:2`），有 2 张"鱼图"（`fishMapType` 1/2，1 是普通图，2 是金鱼图，掉落/倍率不同：`$mapConfig=[[1,1,0,1],[2,1,70000,2]]`）、4 个难度 mode（每 mode 有独立合成表 `$create1..4`，如 `$create1=[[1,8500],[2,1500]]` = 85% 出 1 级、15% 出 2 级；`$lvMax=11`）。
**时间限制**：无倒计时（回合制）；`$firstDrop`/卡死由 `_onGameOver` 处理。
**每日次数**：体力 1320，`$first=[1320,100]`；每步消耗 `modeToCost={1:1,2:4,3:8,4:16}` × 鱼图倍率(1 或 2)。

**操作粒度**：**每次滑动 = 1 条 RPC**：`move(batchId, map, model, dir)`（`dir` 1上/2下/3左/4右，见 `PActGame2048Base._onTouchEnd@3430698` 的 `s=a? r.x>0?4:3 : r.y>0?1:2`）。另有 `useEliminate{batchId,map,cells}`（收纳喵 1323）、`useChange{batchId,map,cells}`（偷换喵 1324）、`restart{batchId,map}`、`openBox{batchId,num}`。
**注意**：客户端本地先算一遍 `_gameMgr.move(dir)`（纯 2048 规则），然后**只把方向发给服务端**，不带盘面 ⇒ 服务端自己也有一份盘面（否则无法校验）。

**协议可解性**：**A 型，服务端权威**。
```js
// PActGame2048GameLayer._onMoveEnd@3441987 → s.move(batchId, fishMapType, mode, dir, cb)
// cb 里立刻做双端校验：
_checkMapValid: if (c!==l) { console.log("Act2048：两端数据不一致！行："+r+"，列："+s+"，服务端："+c+"，客户端："+l); … }
// 权威盘面来源：severMap = actGame2048Mgr.getMb(batchId).d.map[fishMapType]
```
⇒ 我们**每步都能拿到服务端盘面**，纯 2048 规则可算 4 个方向的结果，选一个（简单启发式：优先空格多/单调/最大块靠角），服务端回新盘面。**不需要预测新块**（新块由服务端出，不影响"选方向"的合法性）。

**奖励**：分数 `severMap.score`（服务端算），结算 `awardList` 两档；`openBox`；积分 1322 进排行榜；宝箱 1325。
**分级：🟡**。理由：状态权威且每步可见，2048 的启发式是公开成熟套路（角策略 + 空格权重 ~100 行），一天能到很高分。
**投入产出**：约 **1~2 人日**（2048 规则 + 发方向 + 开箱）。**性价比最高**。

### 3.3 5601 香卉甜糕（iface `actDessert`，ctrl `ActDessertCtrl@8489121`）

**玩法**：**物理落球合成**（"合成大西瓜"式）。球是刚体（`cc.RigidBody2D` + 重力），同等级两球相碰合成下一级，`$lvMax=11`（`getRadius` 表 1~11 级半径 19.5→187）。上方有"死亡线"，`checkTouchLine` 里球在线上停留 `touchLineEndTime=5s` 判负（`_lineTime`）。出球顺序：`$firstDrop=[1,1,2,3,4]` 前 5 球固定，之后按 `weight+addWeight*step` 加权随机（`getNextId@3503853`）。
**时间限制**：无倒计时，物理判负；`$gameOver=3`（未验证语义）。
**每日次数**：体力 1342，`$first=[1342,100]`，`$rate=[1,5,10,25,100]`（按 mode 每球）。

**操作粒度**：**没有"移动"RPC**。整局由客户端物理引擎跑，只在**落球/结束/切换**时同步：
```js
// ActDessertCtrl@8489121
gameStart(batchId)                                  // 开局
gameSync(batchId, gameType, args)                   // args = {saveData, operationType, _useItem2SelIdx, mergeLvl}
gameOver(batchId, gameType)                         // 结算
openBox(batchId, num) / giftBuy(...)
```
`saveData` 由 `PActDessertGameBase.clientMap@3503853` 生成：**每个球的 `{lv,isSyn,pos:{x,y},linearVelocity:{x,y},angularVelocity,scale,nodeAngle,isAwake,_lineTime,isFallBall}` + `gameData{step,score,gameStatus,map,curId}`**，即**全量物理状态**。

**协议可解性**：**B 型，客户端权威**。
- `onGameEndTips@3511987`：判负时 `gameSync(batchId, mode, gameData2Args(), cb)` 把整盘上传；
- `_doSettlement@3512500`：`gameOver` 后从 `actTmp d.ext.dessertData.mapData[mode].totalGain` 读奖励 ⇒ **分数与奖励由服务端根据上传的 saveData 结算**；
- 客户端**没有**双端一致性校验代码（没有"不一致"报错）⇒ **服务端是否校验无法从客户端验证**。
- ⇒ 要"合法地玩好"，必须**自己实现物理模拟**（球体碰撞/合成/稳定判定），否则只能盲丢球；要"高分"的捷径是伪造 saveData —— **这是作弊，不做**。

**奖励**：积分 1344、宝箱 1347、花糕币 1343（结算 `totalGain[1343]`）；`$scoreNeed=[4000,24000,64000,160000]` 解锁 mode。
**分级：🔴/⚫**。理由：实时物理 + 客户端上传全量状态，无权威中间态可依。做到"🟡"的唯一路径是**只做"能开局/能结算/不亏体力"的低保**（发一局合法存档就退出），拿不到高分奖励。
**投入产出**：**不建议**。真做需要 2D 刚体物理复刻（5~10 人日）且难以保证与服务端判定一致。

### 3.4 5602 梳丝引线（iface `actSpool`，ctrl `ActSpoolCtrl@8490085`）

**玩法**：**线轴横向滑动拼线**。每条"线轴"是一段长度 1~N 的连续方块串（`PActSpoolItem@3721133` 里叫 `axiArr`，`_buildIcons` 按 `axiArr.length` 换图标 `img_spool_pt_<len>`，`IsGoldAxisData` 是金色变体），停在棋盘某一行 `row`、起始列 `col`；玩家把整条线轴在同一行内滑到目标列 `tarCol`，与竖直方向凑成线（≥3 同色）即消（`reduceOne` 从串头减 1，`calItemDispScore(axiArr)` 算分）。关卡制（`$copy=22` 关，`$copyRange=[[3,6],[3,10],[3,12],[3,14],[3,16],[3,18],[7,18],[7,22],[7,26],[10,26],[13,26],[16,26]]` 是每段的行列数），把一行的格子从 `col` 移到 `tarCol`（`onMoveStart@3681025` 发 `{row, col, tarCol, step, dataMd5}`），相邻同色成线即消；有"技能"（`onUseSkill@3710914`，消耗 MP，`$skillNeed`）与两种道具（1624/1625）。`$combo=[2,3,4]`、`$ext=[1,1.2,1.6,2]` 是连击倍率。
**时间限制**：无倒计时（回合制，"线满/无解"结束，见 `_onOver`）。**每日次数**：体力 1621，`$first=[1621,25]`，`$rate=[1,5,10,25,100]`。

**操作粒度**：**每次移动 = 1 条 `gameSync`**，且**带 `dataMd5`**：
```js
// PActSpoolMainLayer.onMoveStart@3681025
ctrl.gameSync(batchId, mode, {operationType:1, dataMd5:i.dataMd5, row:i.row, col:i.col, tarCol:i.tarCol, step:r.step}, ok, err, this)
// operationType 2 = 道具1（onUseItem1@3706320）；3 = 道具2（onUseItem2@3706583）
// operationType 4 = 技能（onUseSkill@3710914）：{operationType:4, tarRow, tarCol, skillId}
// 结算：gameOver(batchId, mode) → totalGain（_settleGame@3712317）
```
另：`enter({batchId,isInPage})`、`rise({gameType})`（复活，`PActSpoolGameTipDlg._tap_btn_relive@3740921`，`$reviveNeed=[[1,10]]`=10 体力）、`setGuideStatus`。

**协议可解性**：**A 型（带 md5 强校验）**。
- `dataMd5` 说明**服务端要校验"客户端声明的结果状态"与它自己算的是否一致** ⇒ 必须实现与服务端一致的移动/消除/下落逻辑，否则 md5 对不上会走 errorCb（`dealEmptyLine()` → `uiStack.pop()` 直接把人踢出）。
- 服务端把 `step` 也带上，等于服务端维护回合数。
- 客户端**没有**"双端不一致"文案，但 md5 本身就是校验机制，效力等价甚至更强。

**奖励**：`$goldScore=[300,300]`（金币分）、`$goldBox=[[1622,4]]`、积分 1623、线轴币 1622；结算 `totalGain[1622]/[1626]`。
**分级：🟡+**。理由：不需要 AI（找"能成线"的移动即可），但**必须精确复刻客户端逻辑才能算出正确 md5**，工作量大于 4701/5401。
**投入产出**：约 **3~5 人日**（先读通 `PActSpoolItem@3721133` 的移动/成线规则）。收益与 4701 同量级，**优先级低于 4701/5401**。

### 3.5 5603 喵铺消消（iface `actCabinet`，ctrl `ActCabinetCtrl@8463100`）

**玩法**：**限时 120 秒的"消除 + 往柜子里摆货"**。`c_actCabinet.$time=120`（`CabinetElimComp.getMapTimeSec` 也是取这个字段，兜底 180）、`$copy=44` 关（`$copyRange=[[1,3],[4,8],[9,18],[19,38]]` 分段）、`$line=[6,3]`、`$challenge=[6,4]`、`$baseScore=[1,30]`。UI 侧 `PActCabinetElimGameLayer@3851001`（41K）+ `PActCabinetElimGame@3828594`（22K）+ `PActCabinetElimLocker@3813884`（14.7K，柜子/上锁）+ `CabinetElimComp@3787992`（纯工具类）。一关清空（`_isMapCleared`）后 `enterNextMap` 进下一关；`phaseState==4` 判结束 → `reliveGame`（复活）。
**关键设计：倒计时在服务端。** 暂停/恢复都要和服务端对表：
```js
// PActCabinetElimGameLayer._switchTimerSrv@3873301
r.switchModle(batchId, i ? -1 : a, i ? a : -1, cb)  // i=暂停。
// → ActCabinetCtrl.switchModle({batchId, gameTimes:-1, newGameTimes:当前})
// _pauseGameTimer → _switchTimerSrv(true, …) → _pullSrvLeftSec() 从服务端拉剩余秒数
```
⇒ **停表要跟服务端打招呼**：本地停表没用（服务端那本表还在走），必须发 `switchModle(gameTimes:-1, newGameTimes:当前)` 才真正停；恢复同理。⇒ bot 不能"离线慢慢算"，但可以在每次操作前后走一次暂停/恢复来换计算时间（**是否被服务端接受、有没有频率限制，未验证**）。
**每日次数**：体力 1645，`$first=[1645,25]`，`$rate=[1,5,10,25,100]`（按 mode 每步）；复活 `$reviveNeed=[[1,10]]`=10 体力、加时 `$timeNeed=[[1,10]]`=10 体力。
**操作粒度**：**每次状态变化发一条 `gameSync`（全量棋盘）**：
```js
// ActCabinetCtrl@8463100
gameStart(batchId, gameTimes)                                  // 开局/新关，带"局号"
gameSync(batchId, gameTimes, cMaps, sltInfo, putInfo)          // 全量棋盘 + 选择信息 + 放置信息
useItem(batchId, operationType, gameTimes, cMaps, sltInfo)     // 用道具，同样带全量棋盘
gameOver(batchId, gameTimes)                                   // 结算
switchModle(batchId, gameTimes, newGameTimes)                  // 暂停/恢复服务端计时（-1 表示置空）
rise({gameTimes}) 复活 / timeOutRise({gameTimes}) 加时
```
调用点实证：
```js
// PActCabinetElimGameLayer.gameSync@3875022
var c = e.CabinetElimUT.toSrvMaps(i);              // 客户端棋盘 → 上行格式
s._isMapCleared() || (e.flyItemMgr.enable = !1);
l.gameSync(s.ctrl.d.batchId, p, c, o, n, ok, err)  // p=getCurRate()
// onMoveSync@3865964：每次盘面变化后 → _syncPro() → this.gameSync(i,o,n)
// settleGameEnd@3877581：gameOver(batchId, rate) → showSettleDlg(gainMap[coin], gainMap[box])
```

**协议可解性**：**B 型（客户端上报全量状态）+ 服务端计时**。
- 上行 `cMaps` 由 `CabinetElimUT.toSrvMaps(棋盘)` 序列化，另带 `sltInfo`（选中的格子）与 `putInfo`（放置结果）⇒ **棋盘是客户端生成的**，服务端是否校验合法性**未验证**；
- 倒计时在服务端（`_switchTimerSrv`/`_pullSrvLeftSec`），`gameTimes` 作局号防重放；
- 结算奖励来自服务端 `cabinetData.gamePro[rate].gainMap`（`{coin, box}`），不是客户端算的。
⇒ **不伪造的话**：需要实现"在 120 秒内从盘面找可消除组合并摆进柜子"的本地逻辑（BFS/贪心都行，盘面小），**不需要视觉/不需要物理**。

**奖励**：宝箱 1651、珍宝币 1646、积分 1647；`$scoreToGold=60`、`$boxToGold=180`；`$scoreNeed=[2500,15000,40000,100000]` 解锁 mode。
**分级：🟡**（工作量偏大）。理由：操作是"读客户端盘面 → 发合法 gameSync"，没有实时物理/搜索难题；难点在**把客户端那套消除/柜子规则复刻正确**（41K 的 GameLayer 要啃）+ 120 秒时间窗内决策。
**投入产出**：约 **3~5 人日**；收益同 §2.2（宝箱 + 积分 + 排行称号），**优先级低于 4701/5401**。

### 3.6 5604 行蚁搬画（iface `actAntMoving`，ctrl `ActAntMovingCtrl@8491269`）

**玩法**：**关卡制"蚂蚁推箱/颜色匹配"**。`PActAntMovingGameView@3954932`（37K）是本体：格子/轨道（`lane`）上有盒子（`boxs`，有 `color/state/index`），蚂蚁把盒子推到相邻 lane；`getCurrentData()` 返回 `{total, remain}`（剩余盒子数）；`gameWin` 条件是 `gameLogic.status===1`。有 3 个道具：`$item1` 加速（`doAcc`）、`$item2` 指派（`appoint/confirmAppoint`）、`$item3` 掀翻（`upset/doUpset`，需 `getUpsetableBoxCount()>5`）。`$rounds=[[1,3],[4,6],[7,9],[10,9999999999]]` 与 `$newRounds=[1]` 是回合分段。
**时间限制**：无倒计时（回合/步数），有"复活"（`ActAntMovingRescueDlg` → `revive`，`$reviveNeed=[[1,10]]`）。
**每日次数**：**每局消耗体力 `$rate[mode]`=1/5/10/25/100**（`_checkPowerByMode@3998733`：`this.d._vit >= this._mCfg.$rate[i]`），体力 1656 `$first=[1656,25]` ⇒ 初始只能玩 25 局 model0。

**操作粒度**：**全量存档上报 + 5 种 opType**：
```js
// PActAntMovingGameView.gameSync@3991260
gameSync(batchId, rate, opType, args, okCb, errCb)
// opType 0 = 存档（args = JSON.stringify(gameLogic.getSaveData()) + score）—— 退出/定时都会发
// opType 1 = netPlayGame（推完一步后）
// opType 2 = doAcc 加速；3 = confirmAppoint 指派；4 = doUpset 掀翻
// 且 _update@3988600 里：当 antFlag 变化，每 ≥1 秒自动 gameSync(0) 全量上报
```
**协议可解性**：**B 型，客户端权威**。整局逻辑（`_gameLogic`）在客户端，`getSaveData()` 序列化上传；服务端把结果存进 `ext.antMovingData.mapData[rate]`（`{mapId, gameStatus, score, totalGain, reviveUsed, speedUsed}`），`gameOver` 后前端从 `mapData[rate].score` / `totalGain` 读结算 ⇒ **服务端是否校验未验证**（客户端无一致性校验代码）。
**奖励**：`$reward1=[[1661,25]]`、`$pointAdd=[1660,10]`、`$reward2=[[1660,3000]]`、宝箱 1662、`$scoreToGold=60`、`$scoreNeed=[23000,260000,750000,2000000]`（4 档 mode 解锁，最高档 200 万 ⇒ 后期 scoreToGold 60 倍）。
**分级：🔴**。理由：推箱/颜色匹配是**规划问题**（每步要选盒子+方向），且阁楼（`_gameLogic`）逻辑在客户端、没有权威中间态；要么复刻整套逻辑（且要写求解器），要么伪造上报（作弊）。
**投入产出**：**不建议**（5~10 人日，收益仅体力换算的积分）。

### 3.7 6801 田园奇趣（iface `actMerge2`，ctrl `ActMerge2Ctrl@8500979` + `ActMerge2Mgr@8503007`）

**玩法**：**合成 + 订单 + 仓库**。合并盘（`G.GameMerge2.GameMerge2Mgr` @8647587 附近，ctor `_rowNum=4,_colNum=4,_maxCellTypeLimit=11`，实际尺寸由服务端 `actMerge2Tot.map.cell` 给）、仓库（`$warehouseInitNum=4` 格，用钥匙 1375 扩容 `$warehouseUplvCost=[[1375,1]]`、每级 `+1`）、订单（最多 `c_actMerge2Order.$countMax=4` 个，`$refreshRate=30`、`$randomTime=9`、`$orderCreateItemCheck=[100,200]`、`$costNum=[[1,0],[2,20]]` 刷新消耗），订单奖励在 `c_actMerge2Reward` 91 行 + `$jackpot=[[90,1000]]`。`$rate=[[1,0,0],[2,1,100],[4,2,300],[8,3,900],[16,4,2700],[32,5,8100]]`：**第 1 列 = 该 mode 每步体力消耗**（`GameMerge2.UT.modeToCost(r)=$rate[r-1][0]` → 1/2/4/8/16/32，@8652493 附近）、**第 2 列 = 额外等级加成**（`getModeExtAddLvl`）、**第 3 列 = 解锁所需累计分**（`getLastMode@3542153`：`n>=r[a][2]`）。
**时间限制**：无倒计时（回合制）。**每日次数**：体力 1371 `$first=[1371,50]`，每步消耗 = mode 的 `$rate[mode-1][0]` = 1/2/4/8/16/32（已实证）。

**操作粒度**：**每个动作都是一条独立 RPC，且服务端持有全量状态**（`ActMerge2Mgr._onSyncData@8503007`：`e.actMerge2Tot.map && this.updateMbMap(r.map)`）：
```js
move{batchId,oRc,tRc}                // 拖拽：源格→目标格（合并/换位）
useItem{batchId,rc}                  // 用道具（$item1=1374 剪刀？）
splitItem{batchId,sRc,tRc}           // 拆分（"金剪刀" GameMerge2.GoldScissors=1e4）
putOutTemp{batchId}                  // 取出临时格
unlockWarehouse{batchId}             // 扩仓
putInWarehouse{batchId,cell} / putOutWarehouse{batchId,idx}
sellItem{batchId,rc}                 // 卖
recvOrder{batchId,orderId} / refreshOrder / recvProgress
openBox{batchId,num} / switchMode{batchId,modeType} / saveGuide{batchId,guideId}
```
**协议可解性**：**D 型，服务端权威**（客户端只做表现，`PActGameMerge2Base._useItem@3593196` 等发 RPC，回包刷 `actMerge2Tot.map`）。⇒ **不必复刻客户端逻辑**，只要读 `map`（cell/warehouse/orderInfo）就能决策。
**奖励**：积分 1373、田园币 1372、宝箱 1376、`c_actMerge2Reward` 订单奖励 + 90 级 `$jackpot`；`$scoreToGold=30`。
**分级：🟡→🔴**。理由：**协议层最容易（纯服务端权威、状态可读）**，但"怎么走"是**合成游戏规划**：4×4 盘 + 4 个订单 + 仓库，可用"只合成能立刻完成的订单 + 贪心消最高级"拿到大部分，属 🟡；要到最优是 🔴。
**投入产出**：约 **5~10 人日**（合并规则 + 订单匹配 + 贪心规划），**若只做贪心 3~5 人日**。全 9 个里**协议最友好但策略最重**。

### 3.8 4902 焰火迎春（iface `actSpringFirework`，ctrl `ActSpringFireworkCtrl@8499367`）

**玩法**：**抽奖/放烟花**，不是需要操作的小游戏。
```js
// ActSpringFireworkCtrl@8499367（全部方法）
burnFirework(batchId, count)    // gs.actSpringFirework.burnFirework
giftBuy(batchId, giftId, count) // 付费 ❌
recvBoxesPrize(batchId, idx)    // 积分进度箱
```
调用点 `PActSpringFesDrawLayer._draw@5210941`：`burnFirework(batchId, i)`（`i` 是 1 或 10，对应 `$drawNum=[1,10]`），**消耗 `$itemId=1359`**；回包 `{gainItemList, $ext.il}`，前端用 `$fireWorkType[l-1][2]` 累加积分、`$drawProgress×count` 加进度，然后播 `ActSpringFesDrawShowLayer` 演出。
**注意**：`PActSpringFesGameLayer` / `PActSpringFesGamePlayLayer`（"接住掉落物"的玩法）**不是 4902 的**：这两个类 `_actType=5203`、读 `m_c_actReceiveLuck()`、调 `actReceiveLuckCtrl.recvGamePrize` ⇒ 是**5203 接福**活动的玩法，只是资源放在 springFes 目录下（命名误导）。
**奖励**：`c_actSpringFirework` 30 行是奖池（`items:[iid,num], wgt, big`），`$probability88/$probability99 + $id88=2001/$id99=2002` 是**保底机制**（88/99 抽保底？未验证语义）；积分 1361 → `rankId=1361` 排行榜；进度箱 `recvBoxesPrize`。
**分级：🟢**。一条 `burnFirework` 就是全部玩法。
**投入产出**：约 **0.5 人日**。**但**：消耗道具 1359 的来源未验证，**要先算清"道具从哪来"再决定抽不抽**，避免用元宝换彩票。

### 3.9 9102 身有彩翼（iface `actAnniv26Wing`，ctrl `ActAnniv26WingCtrl@8551568`）

**玩法**：**周年庆抽奖 + 彩翼进度演出**，与 4902 同构（`c_actAnnivWing` 与 `c_actSpringFirework` 的 meta 字段**完全一致**，只有数值不同）。
```js
// ActAnniv26WingCtrl@8551568（全部方法）
draw(batchId, count)            // gs.actAnniv26Wing.draw
giftBuy(batchId, giftId, count) // 付费 ❌
recvBoxesPrize(batchId, idx)    // 进度箱
```
调用点 `PActAnnivColorWingLayer._draw@5891670`（`count`=1/10，消耗 `$itemId=1724`）；进度箱 `PActAnnivColorWingProgress._onClickNode@5895360` → `recvBoxesPrize(batchId, rwdId)`。
**奖励**：`c_actAnnivWing` 30 行奖池；积分 1725 → `rankId=1725` 排行榜；`$change1=[1,10]`。
**分级：🟢**。**投入产出**：约 **0.5 人日**，同 4902 的注意事项（先算道具来源）。

---

## 4. 汇总表

| # | 活动（tmpType） | iface | 玩法 | 操作粒度 | 权威方 | 每日上限来源 | 单箱元宝期望* | 分级 | 预估工作量 | 建议 |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 花漾物语 4701 | actElim | 6×7 三消 + 顾客订单 | 每次交换 1 RPC | 服务端（seed 重放+全量回包+双端比对） | 体力 1300（初始 50，每步 1~100） | 0.053 | 🟡 | 2~3 人日 | ✅ 做 |
| 2 | 鱼乐无穷 5401 | actGame2048 | 2048（4×4，2 鱼图×4 mode） | 每次方向 1 RPC | 服务端（回包全量盘面+双端比对） | 体力 1320（初始 100，每步 1/4/8/16×倍率） | 0.053 | 🟡 | 1~2 人日 | ✅ 首选 |
| 3 | 香卉甜糕 5601 | actDessert | 物理落球合成（maxLv 11） | 全量物理状态上报 | **客户端**（上传 saveData，服务端结算 totalGain） | 体力 1342（初始 100，每球 1~100） | 0.053 | 🔴/⚫ | 5~10 人日 | ❌ 不建议 |
| 4 | 梳丝引线 5602 | actSpool | 关卡行列移动+连消+技能 | 每次移动 1 gameSync（带 dataMd5） | 服务端（md5 校验+step） | 体力 1621（初始 25，1~100） | 0.053 | 🟡+ | 3~5 人日 | ⚠️ 次选 |
| 5 | 喵铺消消 5603 | actCabinet | 限时 120s 消除 + 柜子摆放（44 关） | 每次状态变化 1 条 gameSync（全量盘面） | **客户端**上报盘面 + **服务端计时** | 体力 1645（初始 25，每步 1~100；复活/加时各 10） | 0.053 | 🟡 | 3~5 人日 | ⚠️ 次选 |
| 6 | 行蚁搬画 5604 | actAntMoving | 蚂蚁推箱/颜色匹配（关卡制） | opType 0~4 + 全量 saveData JSON | **客户端**（每秒全量上报） | 体力 1656（初始 25，每局 1~100） | 0.053 | 🔴 | 5~10 人日 | ❌ 不建议 |
| 7 | 田园奇趣 6801 | actMerge2 | 合成+订单+仓库（4×4 盘） | 每步 1 RPC（14 种） | 服务端（actMerge2Tot.map 权威） | 体力 1371（初始 50，每步 1/2/4/8/16/32） | 0.053 | 🟡→🔴 | 3~10 人日 | ⚠️ 贪心可做 |
| 8 | 焰火迎春 4902 | actSpringFirework | 抽奖/放烟花 | 1 条 burnFirework | 服务端 | 抽奖道具 1359（来源未验证） | —（另算奖池） | 🟢 | 0.5 人日 | ✅ 但先算成本 |
| 9 | 身有彩翼 9102 | actAnniv26Wing | 周年抽奖+进度箱 | 1 条 draw | 服务端 | 抽奖道具 1724（来源未验证） | —（另算奖池） | 🟢 | 0.5 人日 | ✅ 但先算成本 |

* 单箱元宝期望 = $(100×20 + 5×1000)/132330 ≈ 0.0529$，按客户端展示权重算，**实际开箱由服务端决定（未验证）**。

---

## 5. 投入产出判断（本研究的核心结论）

1. **不要为了"元宝"去做小游戏**：单箱期望 0.0529 元宝，就算每天 50 步拿 3~5 个宝箱，日收益也只有 **0.2 元宝量级**；真正的元宝如果存在，只可能在**排行榜奖励**（服务端 `d.ranks` 模板下发，静态表零命中）或**活动商店**（服务端 `shopRcdMap`）。⇒ **优先顺序应该是"先确认排行榜奖励值不值"**，再决定要不要写 AI。
2. **两个 🟢（4902/9102）要先算成本**：抽奖消耗道具（1359/1724），道具来源未验证；如果只能靠元宝/充值获取，那是**负收益**，不能碰。
3. **性价比排序（若只做 2 个）**：**5401（2048）> 4701（三消）**。两者都是"服务端权威 + 每步可见盘面 + 无随机预测需求"，合起来约 3~5 人日，且实现质量容易验证（能稳定跑完体力）。
4. **5602 是"看起来简单实际上要抄逻辑"的坑**：`dataMd5` 意味着必须精确复刻，边际成本高。
5. **5601 / 5604 / 6801 不建议先做**：前两个是实时物理/推箱规划，第三个是合成规划，都是"AI 成本 >> 每日收益"。
6. **绝对不做伪造上报**：B 型（5601/5604/5603）确实上传完整状态与分数，但这是作弊面，且服务端是否校验完全未知。
   这一条与 `AGENTS.md` §18.1「**明确不做**：付费项目、抽奖、真人好友配合、**需要篡改游戏过程（小游戏自算分、自动答题）**」完全一致 ⇒ 5601/5604 这类"客户端自算分"的游戏，本项目**从原则上一律不做**，不是"难度高所以先放一放"。
   ⇒ **实际可做的收窄为 2 个**：4701 花漾物语、5401 鱼乐无穷（都是服务端权威、每步可校验，不算篡改）。5602/5603 属于"要复刻客户端逻辑、服务端用 md5/计时校验"，原则上可做但成本较高。4902/9102 虽是 🟢，但 `AGENTS.md` §18.1 把**抽奖**也列为"明确不做"（负期望）⇒ 除非用户单独确认，否则也按不做处理。

---

## 6. 未验证清单（必须逐条实测才能落实现）

| # | 未验证项 | 为什么要紧 | 建议验证方式 |
|---|---|---|---|
| 1 | 9 个活动当前是否开启（`actTot` phase 2） | 不开就无从谈起 | 只读抓一次同步包看 `actTot.map`（需账号，本次未做） |
| 2 | 各活动**每日体力产量**（除初始 50/100/25 外） | 决定每天能做多少步 | 抓 `actTot`/`bag` 变更 + 活动任务表。**已排除**：`c_share` 88 行广告位无一条给体力（见 §2.2） |
| 3 | 开箱是**服务端 roll** 还是按 `$boxRwd` 权重 | 决定真实元宝收益 | 大量开箱采样（违反"不连账号"本次没做） |
| 4 | 排行榜奖励（`rankId`/`d.ranks`/`celebrityRwd`）具体值 | **可能才是真正收益** | 抓活动模板 `actTmpMgr` 的 `d.ranks` |
| 5 | 5601/5603/5604 服务端是否校验客户端上传的存档 | 决定"作弊面"是否存在 | **只能抓包实测**，客户端代码无证据 |
| 6 | 5603 的 `cMaps/sltInfo/putInfo` **逐字段结构**（本文只确认了上行来源 `CabinetElimUT.toSrvMaps` 与调度方式） | 决定复刻成本 | 读 `CabinetElimUT.toSrvMaps` 与 `PActCabinetElimGame` 的 putInfo 生成逻辑 |
| 7 | ~~6801 每步体力消耗与 `$rate` 第一列语义~~ | — | **已实证**（`GameMerge2.UT.modeToCost`，见 §3.7） |
| 8 | 4902/9102 抽奖道具 1359/1724 的获取途径 | 决定是否负收益 | `19-find-id.mjs 1359` 已查过静态表零命中（应是活动任务/商店，服务端） |
| 9 | `$gameOver=3`（5601）、`$challenge=[6,4]`（5603）、`$newRounds=[1]`（5604）、`$change1`（4902/9102 保底）语义 | 影响规则描述准确性 | 读对应 UI 联动代码 |

---

## 7. 下一步建议

1. 补齐 §3.5 的 `cMaps/sltInfo/putInfo` **逐字段结构**（`CabinetElimUT.toSrvMaps` 与 `PActCabinetElimGame` 的 putInfo 生成逻辑）。
2. **优先实现 5401 + 4701**：两者都是"读服务端盘面 → 本地选一步合法操作 → 发 RPC"，可以先写成**只读探测**（在 dryrun 里只发 enter 拿 `act*Tot`，不消耗体力），确认字段形状后再接主循环。
3. **实测排行榜奖励**（未验证 #4）——如果排行榜奖励也很低，整族活动可以整体降级为"只做 🟢 的 2 个抽奖活动"。
4. 把本文件的 §2.2 第 2 条（体力表）与 §2.3（协议形态表）作为**后续任何小游戏实现的检查清单**。
