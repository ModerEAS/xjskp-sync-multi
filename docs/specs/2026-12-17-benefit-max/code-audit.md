# 收益最大化前置代码审计（13 项 + 2 附项）

- 日期：2026-12-17
- 状态：只读审计（未改业务代码、未 git 提交、未发任何游戏请求、未启停控制台；单分支 main，无 worktree）
- 配套主方案：同目录 `plan.md`（benefit-max 维护；本文件只提供代码/配置取证）
- 生效版本：客户端 `530.0.25`（sha256 `5d06f99311074f0090e1636ed88c5bc77990f4abe87664ab6168dcd58e4b784d`，`work/game-pkg-latest/tar/game.js` 11,871,101 字节）；配置 `99ca4`（sha256 `bedb223f…`，`runtime/game-data/versions/99ca4/g-data.99ca4.text` 8,584,723 字节，363 张表；`runtime/status/game-release-active.json` 确认 releaseId `530.0.25-5d06f9931107--99ca4`）。99ca4 相对 899f0 只改了 5 张表（`c_flower`/`c_flowerArt`/`c_flowerVase` 去掉 `isBlockPic`；`c_rchg`/`c_rchg_dy_shop` 删档位），本文件引用的数值字段与 899f0 一致。

## 0. 口径与证据约定

- **A**：代码/配置可直接确定（有字段、公式、条件、字符偏移或表行可复核）。
- **B**：代码只给出规则，实际值/随机结果/服务端内部行为需实测。
- **C**：账号现状或服务端随机数，客户端代码/配置里本来就没有；只能看同步包或实测。
- 引用格式：`work/game-pkg-latest/tar/game.js:114 @2583834 (common/game.js, _updateRefreshNum)` 表示第 114 行内的字符偏移；`:149` 为 `src/assets/scripts/game.js`。配置表引用 `runtime/game-data/versions/99ca4/g-data.99ca4.text` 的表名与行 id（单行 JSON，文件行号无意义）。
- 9905 两个时点，务必分开：
  - **当前状态**：`runtime/status/2088000000000001/garden-status.json`，`updatedAt: 2026-12-17 01:19:31`（等级 12；主线 340001，3/6；水滴 843/65；金币 75222；元宝 1024；花坊币 393；珍珠 3000；双倍金币剩约 4 小时；花架 2 个且空；材料商店 8 行；顾客订单 0 单；无公会）。
  - **旧原始同步包**：`runtime/tmp/activity-sync-probe/probe-9905-dump.json`，`capturedAt: 2026-12-09T08:02:32.882Z`（北京时间 12-09 16:02:32；等级 8；主线 240001；文件名含 `syncValue` 全量同步）。本文件只在“字段存在性/旧值”处引用它，**不当当前值**。

## 1. 总表

| # | 审计项 | 等级 | 代码/配置能确定的核心结论 | 仍需 9905 实测？ |
| ---: | --- | --- | --- | --- |
| 1 | 花精华库存 bag[22001~22730] | **A（结构）/ C（当前值）** | 同步包 `$usrTot.data.bag` 就是全量库存（22xxx 在内）；已有读取函数；现有状态文档/旧探测**不投影 22xxx**，所以当前 9905 花精华库存没有最新值；旧包 12-09 只有 22001~22006 旧值 | 是（一次同步或给状态文档补字段） |
| 2 | 材料商店 code 308 根因与文案 | **A（根因/文案/配置）/ B（服务端校验）** | 308 = `c_msgCode[308]`“商城未解锁”；`c_open` 材料商店要求主线 `400001`（完成 5 次居民订单），9905 当前主线 `340001`（制作 6 件花艺品 3/6）→ 未开放。63 个 SKU 全金币 2500~16000，按 `unlock_lvl` 1/5/10/15/20/25/35 分档；bLimit 全 1；当前 8 行总价 44,760 金币，但 `enter` 308（日志 149 次）→ 0 购买 | 是（完成主线 40 后 `enter`/`buy` 是否通） |
| 3 | 培育线 cultivate/recv 参数与消耗 | **A（协议/材料/时间/1038/加速）/ B（种子扣点/并发上限）** | 开始与领取都只传 `{flowerId}`；`cultivate` 只校验 4 条 `culCost` 材料（14xx）与 4 个材料位，不校验 21xxx；`culTime` 单位是秒（全表 1~54,600s，中位 46,800s≈13h）；1038 每朵限 1 张、缩短剩余 50%；分享最多 5 人×30 分钟；看视频 50%；元宝立即完成 `max(ceil(剩余秒/360),1)`；原始包 bag 无 21xxx 而 `cultivateMap` 有 23001~23008 → 种子更像直接写进 cultivateMap，服务端是否另扣 21xxx 不可见 | 是（start/recv 前后逐项比对 bag 与 cultivateMap；并发；23007） |
| 4 | 花精华 22xxx 掉率 | **B** | 全部 363 表找不到花精华掉率/权重；`c_drop` 只有金币/元宝/铜钱，且客户端仅预加载、0 处 `get("c_drop")`；`c_flowerLvl` 的 `seedGets/seedWgt` 是**种子**掉率，不是精华；收获由服务端发 `itemAddChg`，客户端不计算 | 是（连续收获前后 `bag[22xxx]`，需足够样本） |
| 5 | 背包全量 bag 结构 | **A** | `$usrTot.data.bag`：`{物品id: 数量}`；元宝/金币在 `data.dmd/gld`；经验在 `lvl/lvlExp`；花瓶 3xxx 在 `vaseTot.vaseMap`；21xxx 种子不在 bag；原始包含 7/56/1001/1002/1003/1006/1401·1409·1422·1423·1435/22001~22006/23001~23006/300103·300105·300107；`itemExtMap[7]` 是水滴恢复扩展；无 1038/53 | 部分（当前完整 bag 需一次同步或扩状态文档） |
| 6 | 金币/元宝/水滴/花坊币的获得节奏与上限 | **A（静态可算部分）/ B（随机、邮件、活动）** | 见 §6 分资源表。确定性周期：签到 30 天=元宝300+水滴440+金币10万+花坊币400；周活跃=元宝70+水滴20+花坊币30+雇佣书7；每日任务活跃箱含金币8000/日+花坊币5；挑水工 2×30 水/日；水车 60 桶×3~7 + 视频 6×30；福利箱 1 个/小时、最多 8 个（元宝2~12/水滴5~10/金币200~1000/花坊币3~6）；主线累计元宝1000、金币111.84万、花坊币2610（一次性）；花坊币唯一稳定来源=顾客订单 | 是（实际日收、随机、活动期、邮件） |
| 7 | 花艺制作消耗 | **A（规则/校验）/ B（服务端校验）** | `makeFlowerArt {vaseId, flowersIds, num}`；`c_flowerArt` 1723 行全部 3 个不同花 ID、每件各 1 朵；花瓶 3xxx 是永久解锁（`vaseTot.vaseMap`），制作不扣；未解锁花瓶客户端报 3030；`checkFlowerMax` 用三种花库存的最小值；主线 `curTaskId/1e4 >= 57` 前每次最多 1 件，之后最多 12 件；`num` 件则各花 ×num | 部分（服务端是否另扣花瓶/是否校验解锁） |
| 8 | 花架解锁、收益公式与自动选艺 | **A（公式/配置）/ B（售出与补货）** | 初始开架 1、2；架 3、4 需 4 级 + 2000 金币；架 5、6 需 5 级 + 10000 金币；每架 12 件、每件 240s → 整架 48 分钟；收益=`calSPrice(artId)×num×(1+双倍金币加成)`（1x/2x）；满速 6 架 1x=`sPrice×15/小时`、2x=`sPrice×30/小时`；`flowerRackAutoSelectTargetArt` 默认 false、`targetArtId` 默认 null → 9905 当前只收不上架；9905 只开了 2 个架 | 是（解锁 3~6、自动选艺、上架是否必售出） |
| 9 | 普通/顾客/宫廷订单 | **A（奖励公式/上限/开放条）/ B/C（随机需求与服务端结算）** | 普通=居民鲜花单：6 单位、`$orderCd=42` 秒（原始/当前 `cdTime=cTime+42s`）、类型 1 每日 1200 单；奖励=Σ(`c_flower.gld/exp`×数量)×(1+双倍金币/贵族月卡)；顾客单：`cPrice`×num（1~3），每日 350、并发 3、生成间隔 60~300s；宫廷：主线 730001 才开（9905 未开），7/14/21 点刷新，首刷免费，之后 `min(2×已刷次数,10)` 元宝；奖励=花 gld/exp×数量×(1+双倍+技能1)/(1+贵族+技能2+时装)；需求（花/件数/艺）服务端随机，配置只给范围 | 是（宫廷开放、顾客生成/拒单代价、视频单、随机规则） |
| 10 | 培育完成 `gs.cultivate.recv` 给什么 | **B（奖励）/ A（不自动发）** | 客户端没有 `recv` 奖励表；`c_flower.$reward=[[56,1]]` 是**种植**时给剧情星星（`plantGetItemAni @1655866`），不是培育完成；`shareRwd=[[eliteId,1],[1,5],[11,1000]]` 是**分享/看广告 7“培育成功”**奖励；原始包 23007 到点约 41 小时后仍 `status=1` 未领 → 完成不会自动发；recv 实际发什么客户端看不到 | 是（recv 前后 bag/cultivateMap/图鉴/经验） |
| 11 | 材料商店刷新语义 | **A（次数/自动刷新/替换结构）/ B（重置与是否丢弃未买）** | 每次刷新 8 行（`$frResults/$nrResults=[[1,8]]`）；免费 3 次；第 4 次起 `1,2,4,8,12,16,20` 元宝（`n=3` 起 `2^(n-3)`，`n≥7` 起 `min(4n-16,20)`）；自动刷新间隔 9000s（按 `larTime`）；客户端 `refresh` 无参数，成功后按新 `infoMap` 清空重绘，**无保留/追加未买商品逻辑**；`bRecord` 是本轮已买；`$frResults/$nrResults/$fWeight/$nWeight` 在 game.js 0 引用；刷新是否丢未买/重置 bRecord 需实测 | 是（只读看一次 refresh 前后 infoMap/bRecord） |
| 12 | 公会币 53 与公会商店 | **A（来源/价格/上限）/ B/C（频率与 9905 适用性）** | 9905 无公会（`gs.fml.enter` 返回 109，日志 2131 条），当前不适用；有公会时：建设视频捐 1 次/日=公会币20+元宝10，金币/元宝捐合计 5 次/日（10 币或 20 币）→最高 120 币/日；竞赛排名奖 220~380；公会副本 200~1000；商店 34 个 SKU：100 币→10 件材料/100 加速卡/100 花坊币/100 水滴，每 SKU 限 1，每日 0 点重置，16 格、逐格按 `max(10×已解锁数,10)` 币解锁，首次付费刷新 50 币、之后显示 25 币（客户端展示口径） | 是（仅主号/有公会号可验；9905 不适用） |
| 13 | 升级效果与是否影响售价 | **A（字段语义/不影响定价）/ B（harvestExp/掉落到账）** | 字段在 `c_flowerLvl`（每花 1~20 级，另有 5 位短 id 基础行）与 `c_flowerLvlCfg`（20 级通用档），不在 `c_flower` 行上；`cd`=成熟间隔秒；`frequencys`=可收茬数（收后判断剩余茬）；`cropGets`=每茬朵数；`left`=防偷保底（好友最多偷 `cropGets-left`）；`seedGets/seedWgt`=掉种子数量/权重（/100 显示 %）；`harvestExp`=每次收获经验（game.js 0 引用，服务端结算）；升级不改 `c_flower.gld/exp`、不改 `c_flowerArt.sPrice/cPrice`，只通过产量/茬数/速度/种子/经验间接增收；`sellRange` 只用于花市界面 | 部分（harvestExp、种子/精华实际到账） |
| a | 挑水工免费水滴与 9905 的 0 次 | **A（规则+自动化跳过原因）/ B（实领）** | 30 滴×2 档（11:00–14:00、17:00–21:00），0 点按本地日重置；错过可 `share(13)` 补领（3 次/日）；9905 当前 843 滴≥16 且无空地 → `needsPlanting=false`，自动化在检查时段前就跳过；12-17 01:19 两个时段都未到；12-08 旧包 `recvIdx:[0,1]` 证明账号能领，不是不能领 | 是（窗口内+有可种地/低水时测） |
| b | 水滴恢复与水车 22:30–24:00 清桶 | **A（恢复/水车配置/窗口性质）/ B（9905 实领）** | 水滴 1 滴/120s，显示上限 65，超 65 不再恢复（当前 843）；水车 30s/桶、存储上限 8、每日上限 60、单桶 3~7 滴、视频桶额外 `share(9)` 30 滴×6/日；**22:30–24:00 是自动化本地策略（默认 90 分钟，可用 `WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES` 调/关），不是游戏配置**；窗口内 `forceReceive` 连视频桶也领、每轮上限顶到 60；9905 当前 8/8 桶、0/60 领、水 843、无空地 → 跳过 | 是（有种植需求或清桶窗口时实领） |

---

## 2. 逐项取证

### 1) 花精华库存 bag[22001~22730]：能否只读导出？

**结论**：**结构上可以只读导出（A）；但当前 9905 的最新库存值不在任何现有产物里（C）**。

**证据**：
- 同步包字段：等 12-09 旧包 `runtime/tmp/activity-sync-probe/probe-9905-dump.json` 的 `syncValue.$usrTot.data.bag` 含 `22001:3, 22002:10, 22003:7, 22004:7, 22005:6, 22006:2`（旧值），同时含 23001~23006 花朵与 14xx 材料；`$usrTot.data.itemExtMap` 只有 `7`（水滴恢复扩展），没有 22xxx 的额外账本。
- 现成读取函数：`work/garden-state-items.mjs:156 getBag(sync)`、`:162 getItemCount(sync, itemId)`；`work/flower-upgrade-state.mjs:44,75` 已经用 `getItemCount(sync, requirement.eliteId)` 读 22xxx（升级候选过滤）。
- 现有状态文档**没有**：`work/status-document-store.mjs:1495` 的 `resources` 只投影 7/1006/1002/1106/1340/1/11；`:1680` 的 `inventorySorted` 只按 23xxx 花投影；`:1659` 的 `flowerArtInventory` 读 300xxx 花艺；9905 当前 `garden-status.json` 没有 `bag` 键，也没有 22xxx/14xx/21xxx/3xxx/1038/53 库存字段。
- 当前 9905 状态有 23001~23006 已培育、23007~23012 未培育（23xxx 花条目），但没有任何 22xxx 花精华库存字段；`flowerUpgrade` 相关状态也没有。

**剩余未知/找不到**：
- 当前 9905 的 22xxx 最新值：现有状态文件没有；必须一次只读同步或给状态文档补投影。搜过 `bag`、`22001`、`eliteCount`、`flower-upgrade`、`status-document-store`、9905 状态 JSON 与旧探测文件。
- 22xxx 是否还有除 bag 外的账本：旧包未见；搜 `elite`、`itemExtMap`、`22` 字段。

**是否仍需 9905 实测**：**是**（不是玩法实测，而是一次只读同步/状态字段扩展；若要做 upgrade 决策，至少要知道各主种花的 `bag[22xxx]` 当前值）。

### 2) 材料商店 code 308 根因、文案、开放条件、分档与购买条件

**结论**：**308 的直接原因是主线未到 `400001`，不是等级不够（A）。** 9905 当前主线 `340001`（34.制作 6 件花艺品，3/6），所以进商店 `gs.shopCultivate.enter` 必然被服务端拒；`unlock_lvl` 是商店内商品的等级门槛，不是进入门槛。

**证据**：
- 文案：`c_msgCode[308].text = "商城未解锁"`；同表 309=“商品未解锁”、310=“商店不存在”。客户端没有 308 的抛错逻辑，是服务端返回 `{code:308,args:[]}`。
- 日志：`runtime/logs/2088000000000001/auto-plant-20261217-011907.log:1840` 等 149 条 `materialShopHandleError: "Material shop enter failed: {\"code\":308,\"args\":[]}"`（从 12-16 23:01 到 12-17 01:19；均在 `gs.shopCultivate.enter`，未进入 buy）。
- 开放条件：`c_open` 行 `sys_cultivateShop`（title 材料商店，sysNumber 34）`cnd:[["$mainTask","400001"]]`；`c_task_main` 行 `400001` 是 `index=40, desc:"40.完成5次居民订单", value=5, nextId=410001`。9905 当前 `mainTasks.taskId=340001`、`curValue=3/6`（见 `garden-status.json`）。
- 对比：`sys_cultivateShop_oneClick`（材料商店一键购买）才是 `lvl:32`；客户端读取点在 `common/game.js @2582074`，不要把它当材料商店开放条件。
- 商店 tab 自身也用 `sysOpenCtrl.isOpen("sys_cultivateShop",!0)`（`common/game.js @2595236`），所以主线没到 400001 时客户端 tab 也是锁的；自动化直接发 `enter` 才会拿到 308。
- 63 个 SKU（`c_shop_cultivate` 去掉全局行）：`costs` 全是 `[11,价格]`（金币），价格实测 min **2500**、max **16000**（不是材料方案旧写的 3200~8000 全距）；`bLimit:["1"]` 全 1；`items` 每行 1 或 2 个材料；`unlock_lvl` 分布：`1:15, 5:13, 10:2, 15:10, 20:7, 25:6, 35:10`。`unlock_lvl` 在 game.js 里除了别的模块（fml）之外**没有**被 c_shop_cultivate 使用（服务端按等级筛 infoMap 下发）。
- 全局行：`$autoRefreshCd=9000`、`$frTimes=3`、`$frResults=[[1,8]]`、`$nrResults=[[1,8]]`；每行 `fWeight=80,nWeight=80`。
- 购买条件：客户端 `common/game.js @2575830 _tap_btn_buy` 取面板对象的 `o.items`（当前价格对，不是配置行的奖励物品）做 `checkItemEnough(r[0], r[1])`，再发 `gs.shopCultivate.buy {shopId}`（`src/assets/scripts/game.js @8602222` 附近，`gs.shopCultivate.buy`）；一键购买按钮另走 `buyOneKey`，受 `sys_cultivateShop_oneClick` 32 级控制。
- 9905 当前实际数据：`garden-status.materialShop` 有 8 行 `infoMap`，全金币价，总计 **44,760 金币**（当前金币 75,222，计划 8 项全买），`manualRefreshCount=0`、免费 3/3、`lastRefresh=2026-12-16 22:57:15`、下次自动刷新 `2026-12-17 01:27:15`。这些行是同步包里已有的 `shopCultivate.infoMap`，不代表能 `enter`。

**剩余未知/找不到**：
- 服务端实际 `enter` 校验顺序（主线 vs 等级 vs 公会）、主线 400001 完成后是否立刻放行：客户端无服务端代码。
- 服务端刷新时如何用 `fWeight/nWeight/$frResults/$nrResults` 选行、`unlock_lvl` 如何过滤：客户端 0 引用，静态算不出。
- 当前 9905 的 8 行是哪 8 个 SKU：状态里已有（10001/10002/10011/10020/10023/10034/10111/10122）。

**是否仍需 9905 实测**：**是**。最小验证：完成主线 40（400001）后发一次 `gs.shopCultivate.enter`，确认不再 308；再买 1 件金币材料确认扣款/发货。

### 3) 培育线：协议、材料/种子、时间、加速、并发

**结论（A 部分）**：
- 接口：`gs.cultivate.cultivate/recv/upgrade/clearCulCd/reduceByHelp/reduceByItem/unlockSlot/randomSkill/chooseSkill`（`src @8537157` 一带；`IArg_cultivate/IArg_recv` 等 schema 在 `src @8268242`）；`ICultivate` 结构在 `src @8192798`：`uid,flowerId,lvl,culTime(Date),status,uTime,cTime,isRecvShareRwd,isReduce,reduceByHelpCnt,isUseItem,advanceSlotMap`；`CultivateMgr._onSyncData` 在 `src @8539144` 按 `cultivateTot.cultivateMap` 更新。
- `cultivate` / `recv` 请求体都只有 `{flowerId}`。
- 开始按钮 `common/game.js @2431103 _tap_btn_start`：检查 `c_flower.culCost` 的 4 条材料库存（不足 MSG 2083）与 4 个材料选择位（未选满 MSG 2090）；不检查/不读取任何 21xxx 种子库存。
- 材料：`c_flower.culCost` 每花 4 条，全部 14xx；例 23001 `[[1402,1],[1409,1],[1422,1],[1435,1]]`，23007 `[[1401,5],[1410,5],[1423,5],[1436,1]]`。服务端权威扣 bag[14xx]。
- `culTime` 单位是**秒**：`common/game.js @2424213 _showFlower` 用 `fmtTime01(1e3 * c_flower.culTime)` 显示；`@2438848 _timeUpdated` 取 `r = c_flower.culTime`，剩余秒 `n`，进度 `a = r - n`，`$$max:r`、`$$value:a`；`calClearCulCdCost(n)` 也是按秒。全表 730 行 `culTime`：min 1、max 54,600、中位 46,800（13h）；例 23001=1s、23007=1920s（32min）、23229=21600s（6h）。
- 原始包时间差异常，不能拿来反推单位：12-09 旧包 23007 `cTime=14:26:00.133 → culTime=14:43:04.253`（1024.12s），而配置 `c_flower[23007].culTime=1920`，且该条 `isReduce=1`、`isUseItem=0`；1024s 接近 1920 的一半但多约 64s（可能旧数据被改过/受分享帮助或其他减免影响）。用客户端换算与全表分布定单位，不采信原始时间差。
- 培育卡 1038：`c_item[1038]` 描述“缩短培育剩余所需时间50%”；`c_flower` 全局 `$culMinusItem=[[1038,5000]]`；客户端 `_refresh` 用 `Math.floor(value/100)+"%"` 显示 50%（`@2441954`）；`_intItem` 用 `isUseItem>0` 判已达上限（`@2439990`）；按钮 `_tap_btn_add` 发 `reduceByItem({flowerId,itemId})`（`@2442277`）；`icnt:"1/"+num` → **每次 1 张、每朵花最多 1 次、缩短剩余 50%**。服务端取整与“分享/帮助之后再减”的顺序不可见。
- 其他加速：
  - 分享：`e.UT.share(1,{opType:2,id:flowerId},…,{culUid,culFlowerId})`（`common/game.js @2417142`）；`c_share[1]` `pram=30`；`c_flower` 全局 `$sharingCulTime=1800`（30 分钟/次）、`$sharingCulMinusNum=5`（单朵培育最多 5 次好友帮助）、`$sharingCulMax=10`（每日计数类型 113）；`CultivateMgr` 监听 `cultivate_reduceByHelp` 通知后调 `reduceByHelp`。
  - 看视频：`e.UT.share(2,{opType:1,id:flowerId})`（`@2417589`）；`c_share[2]` `pram=5000`（50%）；`ICultivate.isReduce` 标记一次（原始包 23004/23006/23007 为 1）；`clearCulCd` 另走元宝。
  - 元宝立即完成：`calClearCulCdCost(remSec)=max(ceil(remSec/360),1)`（`src @8096264`；每 6 分钟 1 元宝，最低 1）；`@2440338 _tap_btn_dmd` → `clearCulCd`；`_timeUpdated` 显示价格。
  - 未发现第二件“缩短培育时间”的道具：`$culMinusItem` 只有 1038；搜过 `culMinus`、`CulMinus`、`reduceBy`、`cultivate`、`1038`、`advanceSlotMap`；`c_flowerAdvanceSkill` 的权重是进阶技能随机，不是培育加速。
- 并发：同步结构 `cultivateMap` 以 flowerId 为键，理论上可同时存多条 `status=1`；客户端 `_refreshList @2423136` 与 `PCultivateGrowPanel.init @2433xxx` 只展示 `getList(1)[0]`、`PCultivateRewardPanel.init` 同样只取 `getList(1)[0]`；没有“只能同时 1 个”的客户端校验。原始包只有 1 条 `status=1`（23007）+1 条 `status=0`（23008），不能证明能并行。

**种子 21xxx 的扣减（B）**：
- 客户端开始/领取全程不读 21xxx；`gs.cultivate.cultivate` 只传 `{flowerId}`。
- 原始包（12-09，等级 8）`bag` 里没有任何 21xxx，但 `cultivateMap` 有 23001~23008：23001~23006 `status=2`、`lvl=5/4`；23007 `status=1,lvl=1`；23008 `status=0,lvl=1`。12-17 当前状态里已培育 23001~23006（lvl 6/7）、未培育 23007~23012（lvl 1，且 bag 无 23007/23008）；账号 8→12 级新增的 23009~23012 正对应等级 9~12 的种子 21009~21012。
- 由此只能确定：**种子 21xxx 不留在普通 bag 口径里，获得时被服务端写进 `cultivateMap` 条目**（`c_lvl` 等级奖励 `flower/items` 给 21xxx；`c_item[21007]` getWayText“等级7获得”）。`cultivate` 时是否再从别处扣 21xxx，客户端不可见。

**剩余未知/找不到**：
- 服务端是否允许同时多个 `status=1`；`cultivate` 是否额外扣 21xxx（以及什么时候扣）；23007 现在到底仍是 `status=1` 还是已被重置（状态文档只列 lvl=1 到未培育，不投影 status）。
- 分享/视频/帮助/1038 的叠加顺序、取整和上限（如 `reduceByHelpCnt` 是否受 5 次限制、视频是否对同一花只能一次）；`clearCulCd` 的元宝价格与服务端是否一致。
- 23008 `status=0` 到 `status=1` 的前置（是否需要 4 个材料位都选、是否要扣 21xxx）。

**是否仍需 9905 实测**：**是**。优先测：① `cultivate` 一次前后 `bag[21xxx]/bag[14xx]/cultivateMap` 变化；② 同时开第二个培育看服务端是否拒；③ `recv` 一次前后 bag/cultivateMap；④ 1038 一次前后 `cultivate.culTime` 变化；⑤ 23007 当前 status 与能否 `recv`。

### 4) 花精华 22xxx 掉率：配置有没有？收获奖励怎么生成？

**结论（B）**：**配置里没有花精华掉率/权重/掉落表；客户端也不计算收获掉落。** 只能确定“种对应花时概率获得 + 主线固定给”，实际掉率只能实测。

**证据**：
- `c_item[22001].desc`：“种植白百合时概率获得，可以用于升级鲜花”；`c_flower` 每行 `eliteId`（23001→22001，23229→22229），没有 `drop/rate/wgt/eliteRate` 字段。
- `c_flowerLvl` 字段：`fLvl,lvlUpCost,gldCost,cd,frequencys,cropGets,harvestExp,left,seedGets,seedWgt`；`c_flowerLvlCfg` 20 行同样没有精华掉率；`seedGets/seedWgt` 明确是种子（`c_flowerLvl` 差值 UI 显示 `+seedGets`、`+seedWgt/100%`，`common/game.js @2461981`）。
- 全 363 表扫描：含 `drop|wgt|weight|rate|elite` 字段或出现 `22001~22003` 的表里，唯一掉率表是 `c_drop`（8 行，`weightDrop`），但行内容只有 11 金币 / 1 元宝 / 18 铜钱，完全不含 22xxx；`c_drop` 在 game.js 只出现在预加载名单 `@8114175`，**没有任何 `get("c_drop")` 调用**。`c_flowerAdvanceSkill` 的 `wgt/wgtConfig` 是进阶技能随机，不是掉落。
- 固定来源：`c_task_main` 的 `rewards` 含 22002~22010（全表 700 行合计 22002×3、22003~22010 各×1；到 9905 当前任务 340001 为止含 22002×3、22003~22006 各×1，即旧包 22002=10 等是历史累计）；`c_task_ach` 没有 22xxx，`c_task_week`/`c_task_roadGrow`/`c_share` 没有 22xxx。
- 收获路径：`gs.usrLand.harvest` / `harvestOneKey` 由客户端发请求；响应带 `$usrTot.itemAddChg`（`itemAddMap`/`itemAddRcdList`）与 `$usrTot.oi`；客户端只 `pushItemFly(i.$usrTot.itemAddChg,[16])`、`farmMgr.pushHarvestGain`（`common/game.js @1670751/@1698560` 等），不计算掉落。

**剩余未知/找不到**：
- 花精华真实掉率、是否受 `eliteId` 对应花等级/`cropGets`/`left`/好友偷花影响、每次掉几个；服务端代码不在客户端包，静态表找不到。
- 是否还有未导出/服务端隐藏掉落表：363 张客户端表都扫过，没有；不能排除服务端另有表。

**是否仍需 9905 实测**：**是**，且需要足够样本（连续收获 N 次，记录 `bag[22xxx]` 前后）；这属于 B 类，不能凭客户端配置算。

### 5) 背包全量 bag 结构

**结论（A）**：`$usrTot.data.bag` 是 `{物品id: 数量}` 的普通道具/花/材料/精华/花艺成品库存；**不是**所有资源的统一账本。

**证据**：
- 原始包 `$usrTot.data.bag`（12-09）26 项：`7:691, 56:256, 1001:339, 1002:24, 1003:54, 1006:1000, 1401:5, 1409:3, 1422:1, 1423:3, 1435:1, 22001:3, 22002:10, 22003:7, 22004:7, 22005:6, 22006:2, 23001:106, 23002:80, 23003:62, 23004:97, 23005:98, 23006:80, 300103:3, 300105:12, 300107:3`。
- 不在 bag 的资源：元宝 1 在 `data.dmd`、金币 11 在 `data.gld`（旧包 dmd=477、gld=35452）；经验在 `data.lvl/lvlExp`；花瓶 3xxx 在 `vaseTot.vaseMap`（旧包 `{3001,3002}`）；种子 21xxx 不在 bag（见 §3，直接体现在 `cultivateMap`）；公会币 53 在无公会号没有；1038 旧包也没有；`itemExtMap` 旧包只有 `7`（`{resetNum:65, lems:...}`）。
- 能出现的范围（从 c_item 与旧包）：7/56/1001/1002/1003/1006、14xx 培育材料、22xxx 花精华、23xxx 花朵、300xxx 花艺品；`c_item[1002]` 花坊币、`1001` 加速卡等确实在 bag。
- 当前状态文档只投影一部分：`work/status-document-store.mjs:1495 resources`、`:1680 inventorySorted`（23xxx）、`:1659 flowerArtInventory`（300xxx）；不投影 21xxx/22xxx/14xx/3xxx/1038/53。

**剩余未知/找不到**：当前 9905 完整 bag 没在状态里（只有 7/1002/1006/1/11/23xxx/300xxx 的部分视图）；旧包不是当前值。

**是否仍需 9905 实测**：**部分**。结构 A 已定；若要当前 9905 的 21xxx/22xxx/14xx/1038/53 库存，需一次只读同步或改状态投影（本次只读不做）。

### 6) 金币/元宝/水滴/花坊币：单次量、频率、上限、重置与依赖

**结论（A/B 混合）**：周期性来源里有相当一部分能从 `c_sign`、`c_task_week`、`c_task_dly`、`c_benefitBox`、`c_waterwheel`、`c_gameCfg`、`c_flowerRack`、`c_orderFlower`/`c_orderCustomerNpc` 直接算；随机/邮件/活动/服务端结算属于 B/C。**不要把“理论上限”当日收**；下面区分“固定可算”和“变动/依赖”。

#### 6.1 元宝（item 1）

| 来源 | 单次量 | 频率/上限 | 重置 | 依赖/备注 | 证据 |
| --- | --- | --- | --- | --- | --- |
| 签到（登录有礼） | 30 天每日奖励合计 200；累计档 7/14/21/28 天共 100（第 7 天水滴60、14 天花坊币100、21 天加速卡100、28 天元宝100） | 每天 1 次；30 天周期 → **元宝 300/30 天** | 30 天一轮（`$circleDays=30`）；签到日按服务器日 | 需 `sys_sign` 开放（主线 320001；9905 已开）；7 日签到 `rewards_seven` 元宝合计 288 依赖活动 `$sevenDayOpen=270001`，本工程不做 | `c_sign` id 1~60、全局行；`work/sign-config.mjs:7-13` |
| 周活跃 | 10+10+15+15+20 = **70** | 5 档，活跃 100/200/350/500/650；每周 1 轮 | 每周一 0 点（按任务周期） | 需活跃度达标；9905 当前活跃 60<100 → 不可领 | `c_task_week` 5 行；`docs/specs/2026-12-09-gameplay-handbook/growth-and-social.md` |
| 福利宝箱 | 单次元宝 **2~12**（type1 的元宝档只有 12×权重 10；type2 另有 2~11 档） | 每 3600s 生成 1 个，最多囤 8 个；单轮可画 8 次 | 生成按 `$boxCd`；`$boxMax=8` | 需 `sys_benefitBox`（主线 210001；9905 已开）；随机 | `c_benefitBox` 全局/行；`c_open`；`garden-status.benefitBox` |
| 免费礼包 | 元宝 **5~8** | 每天 4 次，`cd=7200s`；需看视频 `share(8)` | 每日 0 点（`dLimit`） | `c_share[8]` 自身 limit=20/日；实际受 4 次/日限制；需视频开关 | `c_shop_giftbag` 行 1；`c_share` 行 8 |
| 主线任务 | 全 700 行累计 **1000**；到 9905 当前 340001 为 50 | 一次性，随主线推进 | 不重置 | 主线进度 | `c_task_main` 行/全局统计 |
| 成长之路 | 节点全 64 行累计 **160**；4 档宝箱无元宝（金币/VIP 卡/种子） | 一次性 | 不重置 | 节点/积分；默认开关关 | `c_task_roadGrow` 全局 `$gradeReward`/行 |
| 花艺三线达档 | 三线合计 **7110**（2370×3） | 一次性累计档（type 11/12/13） | 不重置 | 达档自动可领，不丢 | `docs/specs/2026-12-16-material-sustain/plan.md:113`、`c_flowerCollect` |
| 分享/看视频 | share 4 升级弹窗 **5**/级；share 6 首次花艺 **5**/artId；share 7 培育成功 **5**/花种；share 11 是双倍金币（非元宝） | 每级/每 artId/每花各 1 次；c_share[4] limit 50/日、[6] 999/日、[7] 999/日 | 日额度；触发型 | 需弹窗事件/首次制作/培育完成 + 广告或分享；风控未计 | `c_share` 行 4/6/7/11；`c_flower.shareRwd`；`common @936008/@2001458` |
| 邮件 | 不固定（附件由服务端给） | 有未领附件；单封过期 168h/222h（`c_mail.hours`） | 按邮件 | 静态表没有附件列；`c_rwd` 有 272 行部分带 `mail` 字段（如 id4 含元宝50/水滴30/花坊币50）；历史文档称单封 5~6000 元宝，属 B | `c_mail`、`c_rwd`；`work/mail-state.mjs`、`2026-12-16-material-sustain/plan.md:106` |
| 活动/节日 | 活动表随机/档位 | 活动在期；多数不可补领 | 活动期 | 活动依赖；本工程只少量接入 | `c_act*`；`2026-12-16-auto-claim-gap/inventory.md` |

#### 6.2 金币（item 11）

| 来源 | 单次量 | 频率/上限 | 重置 | 依赖/备注 | 证据 |
| --- | --- | --- | --- | --- | --- |
| 签到 | 30 天每日奖励合计 **100,000**；7 日额外 107,776 依赖活动，不计 | 每天 1 次 | 30 天周期 | 同元宝签到 | `c_sign` 行汇总 |
| 每日任务 | 任务给金币（如 3006：96；3016：231；3014：38；数值 3 档不同）；活跃箱 30/60/100 给 **1000+2000+5000=8000/日**；`$boxes2` 60 活跃另给一星卡包 1024×1 | 每日 3 个随机任务 + 固定任务（`$randTaskNum=3`）；活跃度 30/60/100 三档 | 0 点（`$refreshTime:[0]`） | 任务完成度；9905 12-16 活跃 60<100 | `c_task_dly` 全局/行；`c_item[951~953,1024]` |
| 普通居民订单 | 变动：每单 Σ(`c_flower.gld`×数量 + 技能1加成) ×(1+双倍金币)；无固定值 | 6 单位、42s 冷却、每日最多 1200 单（类型1） | 0 点（计数 `getOrderTdyNum(1)`） | 花价/需求随机；双倍金币窗口（`$videoGldAdd=10000`→+100%） | `c_orderFlower`；`common @1949693`；`c_formula @8096326` |
| 顾客订单 | 每单 `cPrice[11]`×num（1~3）+ 技能1；例 300101 金币91×件数 | 每日 350 单；并发 3；生成 60~300s | 0 点（`cntMap[107]`） | 需 `sys_orderCustomer`（主线 90001；9905 已开）；花坊币为主 | `c_orderCustomerNpc`；`c_flowerArt`；`common @1983522` |
| 宫廷特供 | 每单 `c_flower.gld`×数量×(1+双倍+技能1)；例见 §9 | 7/14/21 点刷新；首刷免费，之后 `min(2×次数,10)` 元宝 | 每日计数 `getTdyCount(106)` | 需主线 730001（9905 未开） | `c_orderFlower`；`common @1971134`；`c_formula @8096898` |
| 花架 | 每架 `sPrice×12`（1x）或×2（双倍/免广告卡）；例 301722 sPrice=872 → 10464/架（1x）、20928（2x） | 每架 48 分钟；最多 6 架；无每日上限（受花材/花瓶/架位/双倍窗口限制） | 无固定重置；按架上 `num×240s` | 需解锁架位（4/5 级+金币）；9905 当前只有 2 架且空、自动选艺关 | `c_flowerRack`；`src @8556715/@8596446`；`common @1903236` |
| 福利宝箱 | 金币 **200~1000** | 每小时 1 个、最多 8 个 | `$boxCd/$boxMax` | 随机；同元宝 | `c_benefitBox` |
| 成长之路 | 节点 25,000（一次性）+ 宝箱 idx0 10,000 | 一次性 | 不重置 | 节点/积分 | `c_task_roadGrow` |
| 主线 | 全 700 行累计 **1,118,400**；到当前 340001 为 4,650 | 一次性 | 不重置 | 主线进度 | `c_task_main` 汇总 |
| 邮件/活动 | 随机/档位 | 见邮件/活动 | — | B | `c_rwd`、`c_act*` |

#### 6.3 水滴（item 7）

| 来源 | 单次量 | 频率/上限 | 重置 | 依赖/备注 | 证据 |
| --- | --- | --- | --- | --- | --- |
| 自然恢复 | 1 滴/120 秒 → 30/小时、**720/日** | 显示上限 65；超过 65 **不再恢复**（可累计超过，来自奖励/领取） | 持续；不按日重置 | 当前 9905 843/65 已上限，`nextRestoreText=已达自然恢复上限` | `c_gameCfg`；`c_item[7]`；`garden-state.resources.waterDrop` |
| 水车 | 3~7 滴/桶（5 档等权，权重各 2000）；**60 桶/日** → 180~420 滴（期望 300）；视频桶另 `share(9)` 30 滴×6/日=180 | 30s/桶；最多存 8 桶；每日 60 桶；视频桶列表由服务端下发 | 每日 0 点（产品意图；自动化清桶窗口是本地策略） | 需 `sys_waterwheel`（主线 150001；9905 已开）；当前 8/8 桶、0 领、水 843 无空地 → 跳过 | `c_waterwheel`；`c_share[9]`；`c_open`；`work/waterwheel-state.mjs` |
| 挑水工 | 30 滴/档 ×2 档 = **60/日** | 11:00–14:00、17:00–21:00；每档每天 1 次；错过可 `share(13)` 补领（3 次/日） | 本地日（`recvIdx` 按 rTime 同日才有效） | 需 `sys_freeWater`（主线 200001；9905 已开）；自动化只在“有可种地且水<16”时领；9905 当前 0/2、水 843、无空地 | `c_gameCfg`；`c_share[13]`；`work/free-water-state.mjs` |
| 签到 | 30 天每日奖励合计 380 + 累计档 60 = **440/30 天** | 每天 1 次 | 30 天周期 | 7 日额外 155 不计 | `c_sign` |
| 周活跃 | 20/周（第 1 档 100 活跃） | 每周 1 轮 | 周一 | 需活跃 100；9905 当前 60 | `c_task_week` |
| 福利宝箱 | **5~10** | 每小时 1 个、最多 8 个 | `$boxCd/$boxMax` | 随机 | `c_benefitBox` |
| 主线/成长 | 主线累计 20；成长节点累计 60；成长宝箱无 | 一次性 | 不重置 | 主线/成长进度 | `c_task_main`/`c_task_roadGrow` |
| 邮件/活动 | 随机/活动 | — | — | B/C | `c_rwd`/`c_act*` |

#### 6.4 花坊币（item 1002）

| 来源 | 单次量 | 频率/上限 | 重置 | 依赖/备注 | 证据 |
| --- | --- | --- | --- | --- | --- |
| 顾客订单 | 每单 `cPrice[1002]`×num（1~3）→ 1~3；例 300101/300107 都是 1×件数 | 每日 **350 单**；并发 3；生成间隔 `$createCd=60~300s`（服务端还有 `$cusCreateCd=180~300s`、`$cusCreateNum=1~3`） | 0 点（`cntMap[107]`） | 唯一稳定产出；需主线 90001（9905 已开）；需求/件数由服务端随机 | `c_flowerArt.cPrice`；`c_orderCustomerNpc`；`common @1983522`；`2026-12-16-material-sustain/plan.md:229` |
| 签到 | 30 天每日奖励合计 300 + 累计档 100 = **400/30 天** | 每天 1 次 | 30 天周期 | 同签到 | `c_sign` |
| 周活跃 | 30/周（第 4 档 500 活跃） | 每周 1 轮 | 周一 | 需 500 活跃 | `c_task_week` |
| 每日任务 | 活跃 60 档 952 → **5/日** | 每日 | 0 点 | 需 60 活跃 | `c_task_dly`；`c_item[952]` |
| 主线 | 累计 **2610**；到当前 340001 为 10 | 一次性 | 不重置 | 主线进度 | `c_task_main` |
| 成长之路 | 累计 **55** | 一次性 | 不重置 | 节点 | `c_task_roadGrow` |
| 花坊/礼包/VIP 店 | 付费/礼包；非免费产出 | — | — | 不计入免费 | `c_shop_giftbag`；`2026-12-16-material-sustain/plan.md:99` |
| 活动/邮件 | 活动期/随机 | — | — | B/C | `c_act*`/`c_rwd` |

**关于“每天几点重置”（重要）**：
- 明确按本地 0 点的：免费水滴（`$freeWaterTime` 时段/`recvIdx` 按本地日）；水车（产品书面说明“每日 0 点重置”，见 `work/garden-action-time.mjs:104` 与 `waterwheel-red-root-cause.md`）；每日任务/周活跃（`$refreshTime:[0]`/周）；签到按 30 天周期。
- **不确定的**：材料商店 `lResetTime` 原始包为 `2026-12-09T01:01:01.123Z`（北京时间 09:01），`larTime` 是上次自动刷新时间；客户端不自行重置 `mrCount`，由服务端下发。到底按本地 0 点还是服务器 09:01 之类口径，配置里没有直接字段，需实测。
- 订单 `cntMap[107]` 等有 `rTime/uTime`，具体跨日切换由服务端；9905 当前 `orderMilestones` 因 `cntMap[1/7/8]` 缺失而无法确认今日计数（这是自动化口径问题，不代表游戏没有计数）。

**依赖等级/活动/前置的项**（单列）：
- 等级：花架 3~6（4/5 级+金币）；顾客 NPC 解锁（`c_orderCustomerNpc.maintaskId`，1/6→170001、2/3→330001、4/9/10→100001、5→730001、7→480001、8→120001）；`c_lvl.orderFlower` 决定前 5 级订单位 1→5、6 级起 6 个；材料商店 SKU `unlock_lvl` 1/5/10/15/20/25/35；一键购买 32 级；绸缎订单需时尚币 36、建材订单 30 级、组团 26 级。
- 主线：`sys_orderFlower`（`$cultivatedNum ≥ 2`）、`sys_orderCustomer`（90001）、`sys_orderPalace`（730001）、`sys_benefitBox`（210001）、`sys_sign`（320001）、`sys_waterwheel`（150001）、`sys_freeWater`（200001）、`sys_roadGrow`（280001）、`sys_cultivateShop`（400001）；9905 当前 340001，故宫廷/材料商店未开，其余已开。
- 活动：`c_act*` 的表与 `$openTime` 由服务端下发；7 日签到 `$sevenDayOpen=270001`；邮件/活动奖励为 B/C；本次未逐活动展开。

**剩余未知/找不到**：
- 随机/服务端的部分：福利宝箱权重抽取、邮件附件、活动在期与活动奖励、订单随机需求、花架售出与补货、花精华/种子/经验实际到账。
- 每日任务实际可完成上限与任务池（`c_task_dly` 有 11 个任务、`$randTaskNum=3`；9905 12-16 只到 60 活跃，不能据此说每天必到 100）；`$dailyTaskPram`（c_lvl）如何影响任务池未深查。
- 材料商店每日重置时刻（`lResetTime` 原始包 01:01:01Z）、自动刷新是否消耗 `mrCount`/免费次数，客户端不决定，找不到硬证据。
- 活动面板（47 个 ctrl / 67 条领取）本次未逐项展开，只引用既有盘点文档；找不到“所有活动合计每日/每周元宝/水滴”的静态总数。

**是否仍需 9905 实测**：**是**（实际日收、福利箱随机、邮件到账、活动期、材料商店重置点、每日任务实际活跃上限）。本节能给的是 A 类的固定/上限与公式，不能把 B/C 当已得。

### 7) 花艺制作消耗

**结论（A）**：**花材按件扣（每种配方 3 种花、每件各 1 朵），花瓶是一次性永久解锁、制作不扣花瓶。**

**证据**：
- 请求：`IArg_makeFlowerArt {vaseId, flowersIds, num}`；`GameFlowerArtCtrl.makeFlowerArt(vaseId, flowers, num)` → `gs.flowerArt.makeFlowerArt`（`src @8597900` 附近）；`makeFlowerArt` 的 IArg 在 `src` 的 `mo.DS.setSingle` 区。
- 配方：`c_flowerArt` 1723 行全部 3 个不同花 ID；每件 3 种花各 1 朵；`num` 件则各 ×num。
- 花瓶：`vaseTot.vaseMap`（旧包 `{3001,3002}`）是已解锁花瓶；3xxx 不在 bag；制作界面用 `vaseMgr.mbMap` 判 have（`common @981104/@984912`），未解锁弹 MSG 3030（`_tap_btn_make @989508`、`_showFlowerCon @987538`）；`work/flower-rack-art-config.mjs:232-243` 把 vase 标 `stockRequired:false`；`work/flower-rack-target-art.mjs:29` 明确“花架不消耗花瓶”。
- 花材校验：`checkFlowerMax @992891` 遍历 `c_flowerVase[vaseId].flowers` 三种花库存取最小；`_tap_btn_make` 只检查选中三朵库存 >0（不足 MSG 3031）；`PFlowerArtDlg` 的批量上限：`curTaskId/1e4>>0 >= 57 ? 12 : 1`（即主线 57 前每次最多 1 件，之后最多 12 件；`@992891` 里的 `_` 变量）；顾客订单侧 `_checkFlowerEnough @1998210` 对每朵花要求 `getItemNum(flowerId) >= makeNum`，成品要求 `getItemNum(artId) >= needArt`（制作后再交单）。
- 其它：`c_flowerArt.createRwd=[[6,1]]`（首次制作给花艺经验/相关奖励走 `gs.collectRwd.recvArtCreateRwdByVase {vaseId}`）；`sPrice` 775 行有值（全是金币 11），其余用回退 `calCPrice`；`cPrice` 975 行缺失时用回退公式（见 §9）。
- 已知自动化口径问题：`work/customer-order.mjs:174` 用 `bag[vaseId]` 判 `haveVase`，与游戏用 `vaseTot.vaseMap` 判已解锁不一致；若按它判，会把所有花瓶当缺货（**这是自动化代码口径问题，不是游戏扣花瓶**）。

**剩余未知/找不到**：
- 服务端 `makeFlowerArt` 是否校验花瓶已解锁、是否可能扣花瓶（客户端/配方都指向不扣，但服务端代码不可见）；`num` 件时每种花是否严格 ×num（客户端按此算，服务端需实测）。
- 旧包 12-09 的 `vaseTot` 只有 3001/3002，当前 12-17 状态未投影 `vaseTot`；9905 当前究竟解锁了哪些花瓶未知（可能只有 3001/3002）。

**是否仍需 9905 实测**：**部分**。服务端是否扣花瓶/校验解锁需要在实机做一次 `makeFlowerArt` 前后比对 `bag[3xxx]` 与 `vaseTot`；本次只读不测。

### 8) 花架：解锁、收益公式、周期与自动选艺

**结论（A 公式/配置；B 售出与补货）**：
- 解锁：`c_flowerRack` 行 1 `rack:[1,2]` 初始；行 2 `rack:[3,4], unlockLvl:4, unlockCost:[11,2000]`；行 3 `rack:[5,6], unlockLvl:5, unlockCost:[11,10000]`；全局 `$initStage:1, $sellNum:12, $sellTime:240, $lockTime:240`。客户端解锁 `common/game.js @1906130/@2019700`：先判 `usrCtrl.d.lvl < unlockLvl` → MSG 2021；再确认金币 → MSG 2010；发 `gs.flowerRack.unlockStand {standId}`（`src @8556338`）。
- 状态与周期：`FlowerRackMgr.getRackState(rack) @8556715`：无 `sellStartTime`=0 空；`elapsed >= num×$sellTime×1000`=2 可收；否则 1 售卖中。整架 12 件 ×240s = **48 分钟**；`$lockTime=240` 只限制取消售卖，不影响结算。
- 件数上限：`getSellNumMax() @8557542` = `$sellNum`(12) + 居民系统加成 `npcMgr.getTotBonus()[3]`（若居民系统开启）。
- 单价：`calSPrice(artId) @8596446`：有 `c_flowerArt.sPrice` 用时 clone 并加进阶技能 type 1 金币加成；否则 `[11, round(2.3 × Σ c_flower.gld)+技能加成]`。`getSellMoney(artId,num,n) = calSPrice(artId)[1]×num×n`；调用点 `common @1903236` 传 `n = getGldAdd()+1`；`getGldAdd() @8519476` 在广告卡/`videoDouble` 生效时返回 `$videoGldAdd/1e4 = 1`，否则 0 → **收取时按 1x/2x**；上架时不锁倍率。
- 周期与上限：每架 12 件 = 48 分钟，6 架=6 组/48 分钟；满速 1x=`sPrice×12×6/48min = sPrice×15/小时`；2x=`sPrice×30/小时`。例 301722 `sPrice=[11,872]` → 单架 10,464（1x）/20,928（2x）；6 架一轮 62,784（1x）/125,568（2x）。若只有 2 架（9905 当前）则 1x 每 48 分钟 20,928（2x 41,856）。
- 上架/收款接口：`gs.flowerRack.sellOneKey {sellMap}`（`sellMap` 每格 `[artId,count]`）、`sell {rackId,iid,num}`、`recvSellMoney {rackId}`、`recvOneKey {standId}`、`recvAll {}`；`_fillSellData @2034661`、`_tap_btn_sellOne @2031392`。
- 自动选艺行为：默认 `flowerRackTargetArtId:null`、`flowerRackAutoSelectTargetArt:false`（`work/automation-settings-defaults.mjs:50,54`）；`getTargetArt @369` 在 target 为空且 autoSelect=false 时返回 disabled（`targetArtSource:"none"`），`flower-rack-state.mjs` 只收款、不制作/不上架。若 autoSelect=true 且 target=null，`getTargetArtAutoSelection @272` 从候选表中按净金币/小时（扣花材机会成本与订单冲突）自动选；显式 `targetArtId` 优先、不覆盖。9905 当前 `garden-status.flowerRack.targetArt`：`enabled:false, artId:null, targetArtSource:"none", autoSelectReason:"账号设置已关闭自动选择上架花艺（flowerRackAutoSelectTargetArt=false）"`；`rows` 只有 rack 1、2 且都 empty；双倍金币生效到 `2026-12-17 05:19:16`（`collectGoldMultiplier:2`）。
- 成本：`c_flowerRack` 行 2（架 3、4）解锁花 2000 金币，行 3（架 5、6）解锁花 10,000 金币；9905 当前 12 级、75,222 金币，**解锁 3~6 架共需 12,000 金币**（可算，但自动化当前未做解锁）。

**剩余未知/找不到**：
- 上架后是否保证 48 分钟售出、卖不掉是否退回/流拍：客户端只按 `sellStartTime+num×240s` 本地推算可收，没看到“售出失败/流拍”字段；任务 39 曾就此立项，本次代码未找到“兜底 NPC 收购/退回”的明确字段，属 B。
- 自动选艺确实没有检查 `vaseTot.vaseMap`（`flower-rack-art-config.mjs` 候选只要求 `vaseId` 非空、花在已培育集合、花材可做；`getRecipe` 的 vase `stockRequired:false`），可能选出未解锁花瓶的花艺配方；服务端 `makeFlowerArt` 是否拒绝需实测。
- 9905 当前花瓶解锁集合（旧包只 3001/3002），以及花艺库存 300103/300105/300107 在 12-17 是否仍在（状态 `flowerArtInventory` 有值但本次未逐项列）。

**是否仍需 9905 实测**：**是**（解锁 3~6 架、打开自动选艺/指定目标花艺、制作-上架-收款一轮、观察是否必然售出与双倍金币结算）。

### 9) 订单：普通（居民）/顾客/宫廷

**结论（A 奖励公式/上限/开放条件；B/C 随机需求与服务端结算）**：三类订单的奖励公式、开放主线、基础上限与刷新时间可从客户端代码/配置确定；每单具体花种、件数、顾客 `artId`、是否视频单由服务端随机生成，配置只给范围；9905 当前只有普通居民订单在跑（当日已交 6 单），顾客订单 0/350，宫廷订单因主线未到 730001 尚未开放。

#### 9.1 三类对应关系与开放

| 类别 | 客户端控制器 / 接口 | 开放条件 | 9905 当前 |
| --- | --- | --- | --- |
| 普通=居民鲜花订单 | `orderFlowerCtrl`；`gs.orderFlower.enter/finishOrder{boxId}/finishSatinOrder/finishDecorateOrder/recvOrderRwd{target}`（`src @8551294`） | `sys_orderFlower`：`$cultivatedNum ≥ 2` | 已开；今日已交 6 单 |
| 顾客订单 | `orderCustomerCtrl`；`gs.orderCustomer.genOrder{guestNpcIdList}/finishOrder{npcId,guestNpcIdList}/rejectOrder{npcId,guestNpcIdList}`（`src @8554630`、IArg @8282132） | `sys_orderCustomer`：主线 90001 | 已开；当前 0 单/350、调度器 12-17 01:19 曾生成 1 单并拒掉 |
| 宫廷特供 | `orderPalaceCtrl`；`gs.orderPalace.enter/refresh/finishOrder/refreshOrder/getOrderRcdList`（`src @8553300` 起） | `sys_orderPalace`：主线 730001 | **未开**（当前主线 340001）；9905 状态 `palaceOrders.exists:false` |

- 其他订单：`sys_orderSatins` 需 `$fashionCoinNum ≥ 36`；`sys_orderDecorate` 需 30 级；`sys_orderTeam` 需 26 级（9905 未开）。
- 9905 当前 `specialOrders.ordinary.completedCount=6`（来自右下角弹窗 cntMap）；`orderMilestones` 因 `cntMap[1/7/8]` 缺失而 `known:false`、0 领取（自动化口径问题）。

#### 9.2 奖励公式（A，客户端可复核）

**通用**：`calFlowerOrderGld(e,r,n)=round(e*r*(1+n))`、`calFlowerOrderExp` 同（`src @8096326`）。`getGldAdd()`（`src @8519476`）= 广告卡或视频双倍生效时 `$videoGldAdd/1e4 = 10000/10000 = 1`，否则 0；`expAddByNoble()`（`@8519651`）= 月卡有效时 `c_monthCard.$expAdd/1e4 = 2500/10000 = 0.25`，否则 0。

**普通居民订单**（`common/game.js @1949200` 的 `checkFlower`/`@1949693`）：
- 对每个需求花：取 `c_flower[flowerId].gld/exp`；技能 type 1/2 分别给金币/经验加成（`calOrderFlowerGold/Exp`），再 `calFlowerOrderGld(_, 数量, 0)` 累加；
- 显示/结算：金币 = `round(Σ金 × (1 + getGldAdd()))`；经验 = `round(Σ经验 × (1 + expAddByNoble()))`；
- 即双倍金币生效时金币 2x；月卡时经验 1.25x；`videoRwd/视频订单`：`$videoOrder=18`、`$videoOrderEnd=5`、`$videoOrderRwd=[[1,2,3340],[1,3,3330],[1,4,3300]]` 在 game.js **0 引用**（客户端不读），服务端用途未确认（看视频订单的额外奖励档位？）；订单 `isVideo` 标记来自服务端 orderMap。

**顾客订单**（`src @8596812 calOrderCustomerRwd`）：
- 每件成品 `cPrice`：`[[2, 经验], [11, 金币], [1002, 花坊币×1]]`（缺失时回退 `[[2, round(1.68×Σ c_flower.exp)], [11, round(2×Σ c_flower.gld)], $cPrice([1002,1])]`）；
- 技能 type 1 加金币、type 2 加经验；奖励 × `num`（1~3 件）；展示时金币再 ×(1+getGldAdd())、经验 ×(1+expAddByNoble())；
- 示例（c_flowerArt）：300101 `cPrice` 经验 113/金币 91/花坊币 1；300107 经验 113/金币 101/花坊币 1；`num=3` 时花坊币 3；
- 顾客订单还是花坊币唯一稳定来源（§6.4）。

**宫廷特供**（`common/game.js @1971134`）：
- 单笔：`c_flower[flowerId].gld/exp` × `num`；显示金币 = `round(baseGld × (1 + getGldAdd() + 技能1))`；经验 = `round(baseExp × (1 + expAddByNoble() + 技能2 + 时装 suit 10040 加成 M))`；`M` 来自 `c_fashionSuit(10040)` 的 `attrExt`/`specialValue`（穿戴且当日触发次数未满；本次未展开）。
- 刷新：首刷按 `getTdyCount(106) < $palaceOrderFree(1)` 免费；之后 `calOrderRefreshCost(count)=min(2*count,10)`（`src @8096898`）元宝；`$palaceOrderCost=[1,10]`（[元宝, 上限]）。
- 刷新时间：`$palaceOrderTime=[7,14,21]`；`getLastTime/getNextTime @1963431/@1963731` 按本地小时计算；`getNextShipShowTime` 提前 `$boatCreateTime=20` 分钟放船；客户端在下次刷新时刻自动 `enter` 拉新单（`@1965355`）。
- `$palaceOrderList=20` 在 game.js 0 引用（服务端字段，可能为候选/列表大小，不能确定）；`c_lvl.palaceOrderNum`（80~800）客户端订单面板不读，疑似管家/寄存容量，**不要当每日上限**（需服务端确认）。

#### 9.3 每日可接单数、刷新间隔、需求生成

| 订单 | 同时/每日上限 | 刷新/冷却 | 需求生成规则 | 证据 |
| --- | --- | --- | --- | --- |
| 普通居民 | 同时 6 单（`$orderMax=6`；等级 1~5 时 `c_lvl.orderFlower` 1→5，6 级起 6）；每日类型1上限 **1200**（`$dailyMax`） | 每单 `cdTime=cTime+42s`（`$orderCd=42`），刚生成 42s 内 `$$cdTime` 不可交；交单后服务端补新单（原始/当前 cTime→cdTime 均差 42s） | 服务端生成 `orderMap`：`npcId/dialogId/flowers/placeIdx`；`$flowerTypeNum=[1,3]`（每种订单 1~3 种花，旧包/当前均符合）；`$guideOrder=23001` 引导单；客户端不生成、不算权重 | `c_orderFlower`；原始 `orderFlowerTot`；9905 当前 6 单 `cTime=12:41:19Z/cdTime=12:42:01Z`；`common @1896323`、`@1882941` |
| 顾客 | 同时 3（`$cusMax=3` / `$npcMax=3`）；每日 **350**（`$npcMaxDay=350`；客户端 `getTdyCount(107)+管家寄存 ≥ 350` 就停生成） | 客户端约 60~300s 生成访问（`$createCd:[60,300]`）；服务端 `c_flowerArt.$cusCreateCd=[180,300]`、`$cusCreateNum=[1,3]`；`nextGenTime` 来自同步 | 客户端 `genOrder(visitingNpcIds)`，服务端决定每单 `artId/num`（`$cusNeedNum=[1,3]`）；`c_orderCustomerNpc.maintaskId` 控制 NPC 解锁；`$firstNPC=1000` 引导 NPC；`c_orderCustomerNpcPath.$waitTime=[3,7]` | `c_orderCustomerNpc`；`c_flowerArt` 全局；`common @1983522/@1984624`；原始 `orderCustomerTot`（3 单/`createCount:29`） |
| 宫廷 | 同时 1 单（`orderPalace` 单对象）；每日可刷次数客户端未设上限，仅 `getTdyCount(106)` 记刷新次数；首刷免费（1/日）后按 2→10 元宝递增 | 固定 **7/14/21 点** 换单；每日 3 个自然刷新窗口；付费刷新额外增加 | 服务端生成 `flowerId/num`；客户端不生成；`$palaceOrderList=20` 客户端不读；`finishOrder` 无参数 | `c_orderFlower`；`common @1963431/@1971134/@1974437`；`c_open`；原始包无 `orderPalaceTot`（未开） |

**剩余未知/找不到**：
- 各订单随机权重（花种/NPC/件数/artId）在服务端，客户端配置只有范围；无法静态算出每日准确单数/收益。
- 顾客订单 350 上限是“生成数”还是“完成数”：客户端读 `cntMap[107].tdyCnt` 并在生成前判停，`cntMap[107]` 原始包 12-07 为 4，`orderCustomer.createCount=29`（总创建），说明 107 更像当日已完成/已计数的单数；但“拒单是否计入/是否消耗生成额度”需实测。
- 顾客订单拒单代价、`nextGenTime` 与拒单/交付后的推进规则；`orderStockList`（原始包空）与管家寄存关系。
- 普通订单“交单后是否立即生成新单、是否受每日 1200 单上限或 6 单位限制、42s 从何时算”；宫廷 `$palaceOrderList`/`palaceOrderNum` 语义；视频订单 `$videoOrder*` 的真实效果与触发；`isVideo` 单是否可用广告秒交及奖励。
- 9905 宫廷订单未开放：要验证必须推进到主线 73（或只读模拟）；顾客订单当前 0/350，需要观察到账/拒单影响。

**是否仍需 9905 实测**：**是**。优先级：宫廷（主线 73 后）、顾客订单生成/拒绝/交单与 350 计数、普通订单 42s 与 6 位补单、视频订单。

### 10) 培育完成领取 `gs.cultivate.recv` 给什么？有无奖励表？完成是否自动可领？

**结论**：**客户端没有 recv 奖励表（B）；完成不会自动发放/不会自动领取，必须手动点领取（A）。**

**证据**：
- `gs.cultivate.recv {flowerId}`（`src @8537157`）；`PCultivateRewardPanel._tap_btn_get @2435498` 调用 `cultivateMgr.getMb(i).recv(cb)`，成功后弹 `PCultivateRewardDlg`（`@2435856`），面板刷新。
- `PCultivateRewardDlg`（`@2436100` 起）显示的是 `c_item[flowerId].name`（花名）、`c_item[c_flower.seedId].desc`（种子描述）、以及**分享奖励列表**：`c_flower.shareRwd` 的 `[[eliteId,1],[1,5],[11,1000]]`，前提 `UT.isCanShare(7)||isCanAd(7)`（`@2436556`）；这对应 `c_share[7]`“培育成功”（`hasShare:1, shareVideoConv:1`，无 `award` 字段）。`shareRwd` 是**分享/看广告**给的，不是 recv 必给。
- `c_flower` 全局 `$reward=[[56,1]]` 是**种植**时给“剧情星星×1”（`c_item[56]` = 剧情星星；`common/game.js @1655866 plantGetItemAni` 遍历 `m_c_flower().$reward`，56 就减 `tdyLeftStarCnt` 并飘道具）——**不是培育完成奖励**。
- 没找到任何以 `cultivate.recv`/`recv` 为键的奖励表；`c_flower` 除 `culCost/culTime/shareRwd/vaseCfg/eliteId/seedId` 外无 recv 奖励字段；`c_flowerCollect` 是花/花瓶/花艺三线经验达档（type 11/12/13），不是 cultivate recv；`c_task_ach` 有“培育鲜花”计数（type 1001）但奖励是种子/花瓶，不是 recv 直接奖励。搜过 `cultivate.recv`、`recv`、`shareRwd`、`isRecvShareRwd`、`$reward`、`c_flowerCollect`、`cultivateMgr`。
- **不自动发/不自动领的实证**：12-09 旧包 23007 `status=1, lvl=1, culTime=2026-12-07T14:43:04.253Z`，但抓包时（12-09 16:02，距 culTime 约 41 小时）仍是 `status=1`、`isRecvShareRwd=0`，并未自动变 2 或发放；`recv` 是 `PCultivateRewardPanel` 的按钮动作，没有定时器/自动调用。12-17 当前状态里 23007 仍在未培育列表（lvl=1，bag 无 23007），与“未领取”一致。
- 领取后状态变化：领取前 `status=1`（到点后 `CultivateGrowPanel` 会切 `CultivateRewardPanel`，`@2423063` 用 `now >= culTime` 判断）；`recv` 后服务端同步 `cultivateMap` 变为 `status=2`（“已培育/已拥有”）。原始包中 23001~23006 为 `status=2`（且 `lvl` 4/5），23007 为 1、23008 为 0；当前 12-17 状态 23001~23006 已培育（lvl6/7），23007~23012 lvl1。

**剩余未知/找不到**：
- `recv` 到底发什么：是给花 23xxx（1 朵？若干？）、还是只解锁“可种植”并把 `lvl` 置 2、还是给种子/图鉴/经验；客户端不显示发放列表，服务端返回字段未在旧日志出现（旧日志 0 条 `cultivate.recv`）。
- “可种植”的准确判据：`work/customer-order.mjs:57-69` 用 `cultivateMap lvl >= 2`，但这是自动化口径；结合 23007(status=1,lvl=1) 与 23001~06(status=2,lvl>=4)，推测 recv 后 lvl 至少到 2；需实测确认。
- 培育完成是否计入 `c_task_ach` 的“培育鲜花”次数（type 1001）与 `c_flowerCollect` 花线经验：配置有计数/经验线，但触发点是否在 recv，服务端不可见。

**是否仍需 9905 实测**：**是**（最高优先之一）。做一次 `recv`（若 23007 仍是 `status=1` 可直接试；否则先开一个新培育）：记录 `cultivateMap`、bag 全量（21xxx/22xxx/23xxx/3xxx/1/11）、`lvlExp`、`c_task_ach` 进度与 `c_flowerCollect` 经验前后变化；并在 23007 上验证“到点未领是否仍可领”。

### 11) 材料商店刷新语义

**结论（A 结构；B 实机语义）**：
- 每次刷新 = 服务端返回 8 个 `infoMap` 行（`$frResults=[[1,8]]`、`$nrResults=[[1,8]]`；9905 当前 8 行可证）；免费 3 次/日（`$frTimes=3`），第 4 次起 `calCulShopRefreshCost(n)`：`n<3→0`，`3≤n<7→2^(n-3)`，`n≥7→min(4n-16,20)`；即 `n=3→1, 4→2, 5→4, 6→8, 7→12, 8→16, 9+→20` 元宝；`n` 是手动刷新次数 `mrCount`。
- 自动刷新：`$autoRefreshCd=9000`（2.5 小时）；`common/game.js @2586065 _timeUpdated` 用 `larTime + 9000s` 倒计时；`@2584959 _tap_btn_refresh` 检查元宝 MSG 2173 后 `_doRefresh`；`@2585216` 调 `shopCultivateCtrl.refresh()`（`gs.shopCultivate.refresh` 无参数）；成功回调清空并重绘格子（`_doCellAction`），**没有保留/追加未买商品的客户端代码**。
- `infoMap` 是“本轮已刷出的 8 行”，`bRecord` 是已买次数（每行 `bLimit:1`），`lResetTime`/`larTime`/`lmrTime`/`mrCount` 由同步包下发；客户端不自行重置 `mrCount`。
- `$frResults/$nrResults/$fWeight/$nWeight` 在 game.js **0 引用**（只被 `work/material-shop-config.mjs` 读入保存，刷新判定未使用）；服务端按什么权重/结果数选行是 B。
- 现有 `work/material-shop-refresh.mjs:102-113` 明确标注 B8 实验性：刷新是否丢弃未买、`bRecord` 是否随刷新重置未实机确认，不能直接接到刷新判定。
- 9905 当前：`manualRefreshCount=0`、`remainingFreeRefreshTimes=3`、`nextRefreshCostYuanbao=0`、`lastRefresh=2026-12-16 22:57:15`、`next=2026-12-17 01:27:15`；因 308 未进入，购买 0 次。

**剩余未知/找不到**：
- 刷新是否整篮替换（丢弃未买）、是否重置 `bRecord`、自动刷新是否重置 `mrCount`/免费次数、每日重置点（`lResetTime` 原始包 01:01:01Z vs 本地 0 点）、`lmrTime`/`larTime` 的精确更新时机；均需实测或服务端。

**是否仍需 9905 实测**：**是**（先修 308 才谈刷新；只读方案：记录一次免费刷新的 `infoMap`/`bRecord` 前后与 8 行是否全部替换；最好选一个没买/买 1 行的篮子观察）。

### 12) 公会币 53 来源与公会商店

**结论**：**9905 无公会，公会币/公会商店当前不适用（C）；对已入会账号，来源/价格/每日上限可静态确定，竞赛与副本频率仍是 B。**

**证据**：
- 9905 无公会：日志 2131 条 `fmlLandScanError ... gs.fml.enter ... {\"code\":109}`（例 `runtime/logs/2088000000000001/auto-plant-20261207-221845.log:...`）；12-09 旧包 `fmlTot` 只有 `fmlFlowerShow/curFmlRaceBatch/fmlForestTask` 等公共结构，没有公会成员/公会信息；12-17 当前 `fmlLand.exists:false`。
- 来源（有公会时）：
  1. **公会建设** `c_fmlBld`：行 1 视频捐献（`shareId=14`，`dailyCount=1`）→ `ctb=20`（公会币20）+ `wealth=20` + `rwds=[[1,10]]`（元宝10）；行 2 金币捐献（`items=[[11,10000]]`，每日 5 次额度内）→ 公会币10+财富10+score10；行 3 元宝捐献（`items=[[1,10]]`）→ 公会币20+财富20+score20。每日额度：视频 1 次 + 金币/元宝合计 5 次（`$dailyCountMap:{1:1,2:5}`，`bldCountMap[2]+[3] < 5`）→ **最高 20+5×20=120 公会币/日**（全用元宝捐；若全金币捐为 20+5×10=70）；另有元宝 10/日（视频）；重置 0 点。客户端 `common/game.js @2800156 _initData` 显示 `iid:53,count:r.ctb` 可证。
  2. **公会竞赛排名奖** `c_fmlRace.prize`：丁/丙/乙/甲 → `[53,220/260/320/380]` + 元宝35/40/45/50 + 金币328,888/428,888/550,000/666,666 + 花坊币65/85/105/130 + 加速卡100/120/140/160；第三位数字（23/8 等）含义未在客户端用到；发奖条件/周期服务端结算（表有 `$competitionTime` 等调度字段），按赛季/轮次，B。
  3. **公会副本** `c_fmlCopy.mbRwd`：4 档 `[53,200/400/600/1000]` + 个人材料 4001~4007；需公会等级 1/3/5/6（`fmlLvl`）；表有 `$open:72`、`$condition:24`、`$free:3`、`$costNum:3`、`$cd:10`；具体开放频率/次数 B。
  4. 其它：`c_miniGameWater.replace` 个别行出现 `[53,1000]`（活动小游戏兑换/替换，活动期依赖，未深查）；`c_fmlLand`/`c_fmlLandLvl` 是 53 的**消耗**（开地 20~50、升级 120~420），不是来源；`c_actCabinet.map` 的 `[53,...]` 是坐标/地图数据，不是奖励。
- 公会商店 `c_shop_fml`：34 个 SKU（id 10001~10034）：31 个材料 `[[1401..1437,10]]`、`1001` 加速卡×100、`1002` 花坊币×100、`7` 水滴×100；全部 `costs:[53,100]`（100 公会币），`weight:100`，`bLimit:["1"]`，`sort:1..34`。全局：`$resetTime:[0,0]`（每日 0 点重置）、`$frLimit:0`（无免费刷新）、`$nrLimit:999`（付费刷新上限）、`$nrCosts:[53,50]`（首次付费刷新 50 币）、`$shopIdMax:16`（界面 16 格）、`$initShopId:[1]`（初始 1 格）、`$unlockCost:["53","calGuildShopUnlock"]`。
- 解锁/刷新客户端：`common/game.js @2920200 _initList` 按 `$shopIdMax=16` 渲染，未解锁显示 lock；`@2914254 _tap_btn_unlock` 需按顺序解锁，成本 `calGuildShopUnlock(已解锁格数)=max(10×数,10)` 公会币（`src @8097271`）；`_tap_btn_refresh` 用 `nrCosts=[53,50]`，当 `getPaidRefreshCount()>0` 时显示原价 50、现价 `floor(50/2)=25`（即首次付费 50、后续显示 25；是否之后一直 25 需实测；`$nrLimit=999`）；`getShopItems()` 来自服务端 `fmlTot.shopFmlUsr`，客户端只展示/购买（`gs.shopFmlUsr.unlockSlot/refresh/buy/buyAll/buildShop/enter`，`src @8603226` 起）。
- 9905 无公会 → `bag[53]` 无、`gs.shopFmlUsr.*` 不可用；不要为 9905 计算公会收益。

**剩余未知/找不到**：
- 竞赛排名奖的结算周期、名次/参与条件、是否全员发放、第三位数字含义；公会副本开放日期/每日次数/是否需会长；`$frLimit/$nrLimit` 与“首次 50 后续 25”在服务端的精确扣除；12-17 之后 9905 是否有公会（旧包/日志无）。

**是否仍需 9905 实测**：**对 9905 不需要/不适用**（无公会）；若主号或未来有公会账号要验证，需单独批准并记录请求。

### 13) 升级效果与是否影响售价/订单价

**结论（A）**：升级只改变 `c_flowerLvl` 的产出/效率字段（`cd`、`frequencys`、`cropGets`、`left`、`seedGets`、`seedWgt`、`harvestExp`），**不改变单朵花基础价 `c_flower.gld/exp`，也不改变花艺成品价 `c_flowerArt.sPrice/cPrice`，所以不直接影响订单/花架单价**；间接通过产量/茬数/成熟速度/种子/经验提高单位时间收益。

**字段语义与代码用法（A 证据）**：
| 字段 | 语义 | 代码证据 |
| --- | --- | --- |
| `cd` | 每茬成熟/收获间隔（秒，可能被进阶技能 type 5 缩短） | 升级差量显示 `cd` 减少（`common @2461700`）；`c_flowerLvl` 值 23001 1 级 55s、20 级 32s；`work/flower-level-config.mjs` 同用；`HARVEST_INTERVAL_REDUCTION_SKILL_TYPE=5` |
| `frequencys` | 一次种植可收的茬数 | 收花回调 `common @1698445`：`getFlowerLvlCfg(flowerId,lvl).frequencys - land.harvestCnt > 0` 才继续可收；`@1701937` 显示“剩余可收次数 = frequencys - harvestCnt” |
| `cropGets` | 每茬产出花朵数 | 偷花判断 `@1659279`、`@1674438`、`@2044821`：`cropGets - stealUids.length <= left` 则不可偷；收获发放数量服务端 |
| `left` | 主人保底、防偷（好友最多偷 `cropGets-left`） | 同上三处；`@2461865` 升级差量显示 `+left` |
| `seedGets` / `seedWgt` | 收获掉种子的数量 / 权重（`/100` 显示百分比） | `@2461981`：`seedWgt/100+"%"`；`@2461700` 升级差量 `+seedGets`/`+seedWgt%`；实际掉落服务端 |
| `harvestExp` | 每次收获获得的账号经验 | **game.js 0 命中**（搜 `harvestExp`）；`work/experience-settlement-config.mjs:102,110,166` 与 `experience-settlement-estimators-task.mjs:26-33` 用它做经验预测/回退；服务端结算依据（B） |
| `lvlUpCost` / `gldCost` | 升级消耗 `[精英道具id, 数量]` / 金币 | `c_flowerLvl` 精确行 `lvlUpCost=[22001,1]`（`c_flowerLvlCfg` 是标量数量，道具用 `c_flower.eliteId`）；升级面板 `@2474677` 用 `checkItemEnough(11,gldCost)` 与 `checkItemEnough(ed, count)` 发 `gs.cultivate.upgrade{flowerId}` |
| `fLvl` | 等级 | `ICultivate.lvl`；`work/customer-order.mjs:57-69` 以 `lvl>=2` 判可种植（自动化口径，未实机确认） |

**不影响定价的证据**：
- `c_flower` 的 `gld/exp` 是每花固定（如 23001 gld=18, exp=25；23007 gld=24, exp=34；23229 gld=63, exp=90），`c_flowerLvl` 没有价格/订单价字段（只有 `harvestExp`）。
- 订单：普通/宫廷用 `calFlowerOrderGld/Exp(c_flower.gld/exp, num, ...)`；顾客用 `c_flowerArt.cPrice`（或回退 `round(1.68×Σexp)`/`round(2×Σgld)`）；花架用 `c_flowerArt.sPrice`（或回退 `round(2.3×Σgld)`）；只有进阶技能 type 1/2 与双倍金币/月卡/时装加成改变金额。
- `sellRange`（如 23001 `[36,54,86]`）**只**出现在花市界面 `common/game.js @4338823`（FlowerMarket 售卖设置，`_priceArr=sellRange`、`_priceIdx=1`）；订单/花架不读它。搜过 `sellRange`（game.js 仅 1 处）。`c_flower` 全局 `$sellGld=4500,$sellNum=6000,$sellMax=2` 是花市卖花参数，与升级无关。

**剩余未知/找不到**：
- `harvestExp` 实际到账数值、种子/花精华实际掉落（B）；升级后 `cropGets/frequencys` 是否完全按表生效、是否有服务端额外修正；`frequencys` 多茬是否每茬都重置 `cd`；`left` 与 `elvesStealUids`/公会偷花的交互（客户端有 `elvesStealUids` 逻辑但不完整）。

**是否仍需 9905 实测**：**部分**。升级消耗/不影响定价是 A，不需要实测；`harvestExp`/种子/精华实际掉落与部分代码口径需实测（可与 §4 合并做收获样本）。

### a) 挑水工免费水滴（gs.freeWater.recv / freeWater）：条件、次数与 9905 的 0 次

**结论（A 规则/原因；B 实领）**：
- 规则：`c_gameCfg` `$freeWaterNum=[7,30]`（水滴×30）、`$freeWaterTime=[[11,14],[17,21]]`（本地 11:00–14:00、17:00–21:00）、`$freeWaterDmd=[1,5]`；`c_open` `sys_freeWater` 需主线 200001（9905 已开）；`c_share[13]`“中午晚上水滴补领”`limit=3`、`hasVideo:1`（补领，不是正常领取）。
- 客户端：`common/game.js @2115841 _initComps` 读上述配置；`PFreeWaterCell._refreshBtnState @2116724`：时段内且未领 → 状态 1（正常领）；时段结束且未领且 `isCanAd(13)` → 状态 3（看视频补领）；已领 → 状态 2；未到时段 → 倒计时。`_receiveWater @2117912`：正常走 `freeWaterCtrl.recv(idx)`（`src @8548197` → `gs.freeWater.recv {idx}`，IArg @8279732）；补领走 `UT.share(13,{opType:1,id:idx})`。**客户端没有“水滴低于某值才能领”的限制。**
- 同步结构：`freeWater {uid, recvIdx, rTime, uTime, cTime}`；`work/free-water-state.mjs:112-117` 只在 `rTime` 与当前为同一本地日时保留 `recvIdx`，否则视为今日未领；`:125-154` 用 `waterDropLow = hasPlantWaterNeed && count < threshold` 决定 `canReceive`；`:157-224` 生成 `pendingActions`。
- **9905 当前 0 次的代码原因（A）**：`garden-free-water-receive-line.mjs:39-57` 在检查时段/水位**之前**先看 `getPlantWaterRefillContext(next).needsPlanting`；9905 当前 `needsPlanting=false`（`reason:"no-empty-land"`, `reasonText:"当前没有空地需要种植"`），直接 `freeWaterReceiveSkip` 返回。即使有可种地，`free-water-state.mjs:168` 还要求 `waterDrop.count < 16`；9905 当前水 843、`waterDropLow:false`（`threshold:16`）→ 仍不会领。另有 `garden-free-water-receive-line` 的 `autoReceiveRule` 明确“do not use bucket, ad, share, or patch receive”。
- 所以 9905 的 `receivedCountToday:0` 是因为：① 自动化门槛（无空地且水远高于 16）全部跳过；② 12-17 01:19 不在 11–14/17–21 时段（两个 slot 都 `waiting`，`inTimeWindow:false`）。**不是账号不能领/没开功能**。
- 历史证据：12-09 旧包 `freeWater: {recvIdx:[0,1], rTime:"2026-12-08T13:04:11.769Z", uTime:"2026-12-08T13:04:30.000Z", cTime:"2026-12-08T13:04:11.769Z"}` → 12-08 两档都领过（`rTime` 12-09 旧包抓包时值；说明该账号能领）。

**剩余未知/找不到**：
- 服务端是否允许在 843 滴时正常领（客户端不限制，但服务端可能限制“超过上限不可领”？旧包 12-08 时水 691，也>65，仍领了两档 → 倾向不限制）；`$freeWaterDmd=[1,5]` 的元宝补领入口未在 `_receiveWater` 找到（补领走 share 13），其 5 的用途（展示/别的入口）未找到。

**是否仍需 9905 实测**：**是**（窗口内、最好有可种地或低水时验证正常 `recv`；以及高水 843 时能否领；补领 share 13 不在本次自动化范围）。

### b) 水滴自然恢复、水车与 22:30–24:00 清桶窗口

**结论**：
- **恢复（A）**：`c_gameCfg` `$initWater=65`、`$initWaterMax=65`、`$waterRestoreTime=120`、`$plantWaterCost=1`；`c_item[7]` `reset:[[65]]`、`restore:[[1,120000]]` → 每 120 秒自然恢复 1 滴、显示上限 65；超过 65 的部分（奖励/领取累计）保留，但不再自然恢复。9905 当前 843 → `restoreIntervalText:"2分00秒"`、`nextRestoreText:"已达自然恢复上限"`、`restoredCount:0`。
- **水车配置（A）**：`c_waterwheel` 全局：`$bucketCreateCd=30`（30 秒/桶）、`$bucketExistMax=8`（最多存 8）、`$bucketGetMax=60`（每日最多领 60）、`$bucketWaterNum=[[7,3,2000],[7,4,2000],[7,5,2000],[7,6,2000],[7,7,2000]]`（3~7 滴、5 档等权各 2000）、`$bucketAdvRate=1000`（视频桶概率口径，约 10%，客户端不消费该字段）、`$bucketShareId=9`；`c_share[9]` `limit=6`、`award=[[7,30]]`（视频桶奖励，6 次/日×30 滴）。每日 60 桶 + 视频 6 次：期望 60×5+180=480 滴（范围 360~600）。
- **22:30–24:00 不是游戏配置，是自动化本地策略（A）**：`work/garden-action-time.mjs:104-112` 注释“水桶每日 0 点重置…窗口默认 90 分钟（22:30 起），可用 `WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES` 调整；设为 0 关闭”；`:114-130` 按本地 `new Date().setHours(24,0,0,0)` 算距午夜分钟，≤窗口即 `active`。`waterwheel-bucket-line.mjs:54-57` 窗口内传 `forceReceive:true`；`:189-191` 窗口内单轮收桶上限 `max(每轮上限,60)`；`:203-215` 打 `waterwheelMidnightFlush` 日志；窗口内 `waterwheel-state.mjs:154-156` 强制 `waterDropLow=true`，`:190-196` 视频桶也按 `ready-video-base` 跳过视频领基础水。根因/取证见 `docs/specs/2026-12-09-project-slim-modules/waterwheel-red-root-cause.md`（22:30 边界、默认 90、env 0 关闭、是产品有意行为）。
- **9905 当前（B）**：`waterwheel` 状态 `storedBucketCount=8`、`storedBucketMax=8`、`storedBucketAvailable=0`、`claimedBucketCount=0`、`maxBucketCount=60`、`remainingDailyBucketCount=60`、`videoBucketList=[3,5,20,25,28,48]`、`nextBucketNo=1`（非视频）、`configuredSkipVideoBucketsEnabled=true`（当前账号设置已开跳过视频桶）、`autoReceiveEnabled=true`；`canReceive:false`、`reason:"no-empty-land"`、`reasonText:"当前没有空地需要种植"` → 当前 0 领取是因为没有种植需求（水 843 且无空地），不是桶没生成/不能领；`bucketStatePath` 本地文件已加载。旧包 12-09 水车 `count:0, advList:[4,9,22,24,32,37], rTime:2026-12-09T01:01:01Z`（旧值）。
- 若账号设置 `skipWaterwheelVideoBuckets=false` 且下一桶是视频桶：`waterwheel-state.mjs:190-196` 返回 `reason:"next-bucket-video-retained"`、`canReceive:false`、`pendingActions:[]`；`waterwheel-bucket-line.mjs` 领取循环在 `planned` 为空时 break → **会阻塞后续普通桶**，直到 22:30 清桶窗口 `forceReceive` 或打开跳过视频。默认值 `skipWaterwheelVideoBuckets:false`（`work/automation-settings-defaults.mjs:27`）；9905 当前状态是 `true`。

**剩余未知/找不到**：
- `$bucketAdvRate=1000` 的精确语义（是否 10% 概率视频桶、是否只由服务端用）客户端不读；`videoBucketList` 由服务端下发（`advList`），客户端只判断 `nextBucketNo` 是否在其中。
- 水桶每日重置的服务端确切时刻/时区（自动化按本地 0 点做清桶窗口）；桶本地生成与重新进入时的纠正逻辑（`waterwheel-bucket-state-model.mjs`）未逐行审计；若长时间离线是否丢失/补发需实测。

**是否仍需 9905 实测**：**是**（等有种植需求或 22:30 窗口，观察 `storedBucketCount` 8→0、`claimedBucketCount` 0→60、水滴增长；以及默认 `skipWaterwheelVideoBuckets=false` 下视频桶是否真的卡住普通桶）。

---

## 3. 文档引用与可复核度说明

- 本文件所有数值可复算：配置表来自 `runtime/game-data/versions/99ca4/g-data.99ca4.text`；审计脚本与解码表副本在 `runtime/tmp/code-audit/`（`search.mjs`/`slice.mjs`/`tables/*.json`，临时目录、未进版本库）。
- 9905 当前状态引用 `runtime/status/2088000000000001/garden-status.json`（`updatedAt 2026-12-17 01:19:31`）；旧包引用 `runtime/tmp/activity-sync-probe/probe-9905-dump.json`（`capturedAt 2026-12-09T08:02:32.882Z`）。两者时点差 8 天，不要把旧包数值写成当前值。
- 本次未做：未发任何游戏请求、未登录账号、未启停控制台、未修改任何受跟踪文件、未 git 提交、未建 worktree。
