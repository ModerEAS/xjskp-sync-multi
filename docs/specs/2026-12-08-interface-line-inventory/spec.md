# 界面线奖励入口全量盘点（协议化改造前置侦察）

Status: Draft（只读侦察，未改任何业务代码）
日期：2026-12-08
执行者：子代理 interface-line-inventory
范围：客户端 `work/game-pkg-latest/tar/game.js`（11,600,437 字符，522.0.8）、配置表 `runtime/game-data/versions/fe15e/g-data.fe15e.text`（270 表，当前激活）、`work/**/*.mjs`（252 个，自动化侧接线现状）
约束：严格只读。未改 `work/`、未 git 写操作、未碰 43722 控制台、未跑 once、未连账号、未发任何游戏请求。

---

## 0. 结论摘要

| 项 | 结论 |
| --- | --- |
| 盘出多少条「界面线」奖励入口 | **146 条**（去重后 = ctrl.方法 与底层 `gs.*` 接口的组合），涉及 **105 个 ctrl/mgr 类**、**128 个唯一 RPC** |
| 其中能直接指到「某个 UI 类的点击处理」的 | **61 条**（其余 85 条是"由入口类/子面板间接调用"，或其 UI 绑定是动态变量 `n.recv()` 形式，静态不可判） |
| 「错过永久丢失」有几条 | **11 条**（含 1 条付费、1 条已实机确证不可补）——见 §3 |
| 三态分布（146 条口径） | 已实现且默认开 **15 条** / 已实现但默认关或模块已写未接线 **3 条** / **未实现 128 条**；另有 **36 条**「非 recv 形态」的界面按钮（giftBuy/buy/share/take/collectEnergy/useCode 等，见 §2.6），其中 **8 条是付费 giftBuy** |
| 最高优先级 | **邮件附件领取**（永久丢失 + 收益最大 + 模块已写好只差接线）；其次**每日签到三件套**、**周活跃/成就/邀请任务** |
| 并发状态（同批子代理正在改 work/） | 本文三态是 **2026-12-08 23:50 快照**。截至该时点：`work/mail-state.mjs` 已有但 `inspect-garden-dryrun.mjs` 0 引用；`work/sign-state.mjs` + `sign-config.mjs` 已被同批子代理写入，同样未接线。**接线后 §4 的计数会变，以 `stat3.mjs` 重跑为准** |
| 最大的结构性发现 | 活动面板（`Act*Ctrl`，47 个类 / 67 条领取方法）**几乎全部未实现**，且奖励多为「当期有效、活动结束无补领」= 事实上的永久丢失。**基础设施其实齐了**：`batchId` 来自同步包 `actTot`、活动期用本机时间算 `getPhase(0)===2`（见 §2.8）；工作量在「每个活动自己的可领条目语义不同」，不在协议层 |
| 风险面 | 涉广告（`gs.usr.share`）与涉支付（`rchg*`/`vip`/`lvlGift`/`flowerGift`）分别有 8 条与 11 条，**一律不建议协议化或必须默认关** |

---

## 1. 方法与可复现证据链（别人能照着重跑）

1. **类切分**：`game.js` 里每个类都有 `,__reflect(<var>.prototype,"<NS>.<Name>")` 作为**类结束标记**。用该标记的位置作为类边界，切出 **3,638 个类**（偏移 0-based JS 字符偏移）。索引：`runtime/tmp/interface-line-inventory/classes.json`。
2. **RPC 调用点**：全库 `request2("gs.x.y", {...})` 字面量 **772 处** + 动态拼接 **99 处**（形如 `request2("gs."+this._ifaceName+".recv",...)`）+ `gw.*` **5 处**，合计 876 个调用点、**828 个唯一 RPC 名**。逐点回填所属类/方法：`runtime/tmp/interface-line-inventory/class-rpc.json`。
3. **界面绑定判定**：Dlg/Panel/UI/Cell 类里**没有直接 RPC**（0 处），全部通过 `<token>Ctrl.<method>(...)` 间接调用。因此"界面线"证据 = 「UI 类的点击处理方法 → ctrl 方法 → ctrl 里的 `request2`」。自动提取结果：`runtime/tmp/interface-line-inventory/appendix-ui.md`（61 条已解析绑定）、`ui-bindings2.json`（161 个原始命中）。
4. **配置奖励**：走 `runtime/tmp/yuanbao-coverage/lib.mjs` 的 `getRows(表名)`（270 表全解码，含 `id=-1` 的元数据行 `$xxx` 常量）。
5. **三态判定**：`grep -rn "gs.x.y" work/`（剔除 `work/game-pkg*` 旧包与 `*.test.mjs`）+ `work/system/profile-store.mjs:29-74` 的 `DEFAULT_PROFILE_SETTINGS` 与 `AUTO_*` env。
6. **工具**：`runtime/tmp/interface-line-inventory/tools.mjs`（`cls` / `rpc` / `grep` / `callers` / `classes` / `table` / `slice`），任何一条结论都能用它复跑。

> **偏移口径**：本文所有 `game.js@N` 都是 **0-based 字符偏移**（`String.prototype.indexOf` 口径），与前序 spec 一致。

---

## 2. 全清单（按类目分组）

> 列：面板 / 触发条件 / 奖励 / 底层接口 / 入参 / 三态 / 错过 / 广告 / 风险。
> 「错过」三态：`永久`（弹窗一次性且无补领）/ `当期`（刷新周期内可补领，过点即失）/ `不丢`（到达型、累计型，任何时候可补）。
> 「三态」：`已实现`=work 有代码且默认开；`默认关`=有代码但默认不跑（给设置键）；`未实现`=work 零命中。

### 2.1 签到 / 邮件 / 每日免费 / 场景

| # | 面板（中文 / UI 类） | 触发条件 | 奖励 | 底层接口 | 入参 | 三态 | 错过 | 广告 | 风险 |
|---|---|---|---|---|---|---|---|---|---|
| 1 | **每日签到** `PSignDailyBase._tap_btn_sign@4128401` | 每日 1 次，`c_signType` 8 组轮换 | `c_sign` 61 行；偶数档 20 档 × 元宝20 = **400 元宝/轮**，其余档水滴30/金币1万~3万/花坊币40~80 | `gs.sign.sign` | `{patchDay:null}` | 未实现 | **当期**（断签可用元宝补签 `_tap_btn_signPatch@4134686` → 补签后仍可得） | 否 | 低 |
| 2 | **连续登录 7 天** `PSignSevenBase._tap_btn_receive@4156068` | 连续 7 天，每天 1 档 | `c_sign[*].rewards_seven`；合计 水滴155+加速卡75+元宝288+花坊币188+金币107776+材料 | `gs.sign.sign_seven` | `{day}` | 未实现 | **当期**（7 天窗口滚动，断签重置） | 否 | 低 |
| 3 | **签到累计档** `PSignDailyTotRwdComp._tap_grp_totRwd@4147562` | 累计签到 7/14/21/28 天（`c_sign.$grade`） | `c_sign.$gradeReward=[[7,60],[1002,100],[1001,100],[1,100]]` → 水滴60 / 花坊币100 / 雇佣书100 / **元宝100** | `gs.sign.recvGradeRwd` | `{gradeIdx}` | 未实现 | 当期（随签到周期） | 否 | 低 |
| 4 | **邮件附件（含补偿/活动结算）** `PMailDlg._tap_btn_pickAll@2619233`、`PMailDetailDlg._tap_btn_pick@2621473` | 收到邮件即可领；**过期即删** | `c_rwd` 中带 `mail` 字段的 100+ 组附件：元宝最高 ×7200（`c_rwd#327`）、元宝×6000（`#258`）、元宝剑×3000（`#257`）… | `gs.mail.pickOneKey` / `gs.mail.pick` | `{}` / `{msId,allId}` | **模块已实现、主循环未接线**（`work/mail-state.mjs` 290 行 + test 240 行；`inspect-garden-dryrun.mjs` 0 命中） | **永久**（`c_mail` 298 模板 hours 分布：168h×232、48h×15、24h×1；过期服务端删邮件） | 否 | 低 |
| 5 | **侧边栏首签** `PAddSideBarPanel._tap_btn_recv@4586990` | 需先添加侧边栏（渠道 SDK 能力 `sidebar`） | `c_sidebar.$reward=[[1,10],[1,10],[1,10]]` → 元宝 10×3 | `gs.sign.sign` | `{patchDay:null}` | 未实现 | **永久**（一次性渠道任务，`c_channelRwd` 表 0 行，全在 meta） | 否 | 低 |
| 6 | **桌面添加奖励** `PAddDesktopPanel._tap_btn_recv@4585457` | 需先"添加到桌面"（`collectToDesktop`） | `c_sidebar.$desktopReward=[[1,20],[1,20],[1,20]]` → 元宝 20×3 | `gs.sign.sign_seven` | `{day}` | 未实现 | **永久**（一次性） | 否 | 低 |
| 7 | **推送订阅奖励** `PSettingDlg._tap_btn_subscribe@2639980` | 订阅消息推送后 1 次 | `c_msgPush.$reward=[1,100]` → **元宝 100** | `gs.misc.recvMsgPushRwd` | `{}` | 未实现 | **永久**（一次性） | 否 | 低 |
| 8 | **福利宝箱** `PBenefitBoxPanel._tap_btn_draw@4167416` | 每小时 1 箱，上限 8（`c_benefitBox.$boxMax=8,$boxCd=3600`） | 105 行加权池：**元宝 2~12**（wgt 10~600）、花坊币6、水滴、金币、加速卡 | `gs.benefitBox.draw` | `{}` | **已实现** | 不丢（每箱独立刷新） | 否 | 低 |
| 9 | **水滴补领** `PFreeWaterComp._receiveWater@2137404` | 时段 `$freeWaterTime=[[11,14],[17,21]]` | `c_gameCfg.$freeWaterNum=[7,30]` → 水滴 30/次 | `gs.freeWater.recv` | `{idx}` | **已实现** | 当期（当日晚间失效） | 否（`UT.share(13)` 分支另计） | 低 |
| 10 | **水车桶** `PWaterWheelAdDlg._tap_btn_get@2082660` | 桶生成 `$bucketCreateCd=30`，上限 8 | `c_waterwheel.$bucketWaterNum` 水滴 3~7/桶（加权） | `gs.waterwheel.recv` / `.skip` | `{}` | **已实现** | 当期（每日重置） | 否（视频路径走 share 9） | 低 |
| 11 | **珍珠每日免费** `PPearlHireDlg._recvDailyRwd@2093986` | 每日 | `c_pearl.$dailyFree=[1003,2]` → 雇佣书 ×2 | `gs.pearl.recvDailyFree` | `{}` | **已实现** | 当期（每日） | 否 | 低 |
| 12 | **场景随机事件（NPC/气泡）** `PStoryNpc._tap_touchArea@2220226` | 场景内随机 NPC 出现，点击对话后 | `c_randomEvent` 9 行：元宝 3~5（wgt300~1000）、水滴 4~12、珍珠 40~120、花坊币/雇佣书 4~12、土壤包 1~2 | `gs.randomEvent.doAffair` | 见 controller | 未实现 | **当期**（NPC 消失即失） | 否 | 中（连续点击易被判定异常） |
| 13 | **渠道一次性奖励（c_rwd 通路）** `PWxAddDesktopDlg@1186415` `PWxCollectDlg@1187286` `PHwAddDesktopDlg@1197712` `PVivoAddDesktopDlg@1198961` `PHonorAddDesktopDlg@1233005` `PMGameShareGroupDlg@4581413` `PUnionGroupRwdDlg@4595513` `PZfbAddDesktopCell@4864755` `PMtAddDesktopPanel@5093415` `PTBAddDesktopPanel@5090013` 等 15+ 面板 | 各渠道的动作（加桌面/加入群/收藏…），一次性 | `c_rwd` 中 `triggerByClient=1` 的 8 行（元宝 2/100/2/50/50/50/50 + 元宝50水滴20土壤3金币2000）+ `mail` 分组 100+ 组 | `gs.rwd.recv` | `{type}` | 未实现 | **多数永久**（一次性渠道任务；`c_rwd` 无刷新字段） | 否 | 低 |
| 14 | **兑换码** `PRedeemCodeDlg._tap_btn_confirm@2642951`、`PForumBindDlg._doBindCode@4623512` | 有码即可 | `gs.sdkRedeemList` 下发 | `gs.redeem.useCode` | `{code}` | 未实现 | **永久**（码有有效期） | 否 | 中 |
| 15 | **TT 金币任务** `PCoinTaskCell._tap_btn_recv@4588841` | 抖音渠道专有 | `c_ttMoneyTask` 34 行（money 50~80 现金任务） | `gs.ttMoneyTask.recv` | `{taskId}` | 未实现 | 当期 | 否 | 中（渠道返现，非游戏内奖励） |

### 2.2 任务 / 成长 / 成就 / 图鉴

| # | 面板（中文 / UI 类） | 触发条件 | 奖励 | 底层接口 | 入参 | 三态 | 错过 | 广告 | 风险 |
|---|---|---|---|---|---|---|---|---|---|
| 16 | **每日任务单条** `PTaskCell._tap_btn_get@2797004`（type=1）/ `PTaskCell._tap_btn_get@2797120`（type=2） | 每日 0 点刷新，随机 3 条（`$randTaskNum=3`） | `c_task_dly` 11 类：经验 48~1600 + 金币 38~1280 + 活跃分 15~20 | `gs.taskDly.recv` | `{id}` | **已实现** | 当期（每日） | 否 | 低 |
| 17 | **每日活跃宝箱** `PTaskProgressBox._tap_img_box@2798874`（同文件内 `_tap_img_box` 调 `recvBox(idx)`） | 活跃分 30/60/100 | `c_task_dly.$boxes=[[30,951],[60,952],[100,953]]`；另有 `$boxes2=[[60,1024]]`（活动 5501 二阶段额外奖励） | `gs.taskDly.recvBox` | `{idx}` | **已实现**（`$boxes2` 已读入，见 `work/daily-task-state.mjs:149-153`） | 当期（每日） | 否 | 低 |
| 18 | **周活跃任务** `PTaskCell._tap_btn_get`（type=2 分支） | 每周一 0 点刷新 | `c_task_week` 5 档：元宝10+水滴20 / 元宝10+雇佣书2 / 元宝15+加速卡20 / 元宝15+花坊币30 / **元宝20**+雇佣书5 → **元宝合计 70/周** | `gs.taskWeek.recv` | `{id}` | 未实现 | 当期（周一刷新） | 否 | 低 |
| 19 | **主线任务** `taskCtrl_main.recv@1767467` | 按 `c_task_main` 顺序推进 | `c_task_main` 701 行，金币/花坊币/元宝/花种 | `gs.taskMain.recv` | `{}` | **已实现** | 不丢 | 否 | 低 |
| 20 | **成就** `PFloristTaskCell._tap_btn_get@2626245` | 达成即解锁，永久 | `c_task_ach` 18 行：花种 21066~21072 等 + `achPoint` | `gs.taskAch.recv` / `.recvOneKey` | `{id}` / `{id}` | 未实现 | **不丢** | 否 | 低 |
| 21 | **邀请任务** `PActCultivateGiftTaskCell._tap_btn_recv@3286415` | 邀请绑定人数 2~36 | `c_task_inv` 37 行：材料 7~10 件 + **元宝 180/档** | `gs.taskInv.recv` / `.recvOneKey` | `{id,isPro}` / `{id}` | 未实现 | 不丢 | 否 | 低 |
| 22 | **系统任务（173 条）** `taskSys`（客户端 UI 未接线） | 各类行为达成 | `c_task_sys` 174 行中 **173 行含元宝 ×5**（+经验 1~8） | `gs.taskSys.recv` / `.recvOneKey` | `{taskId}` / `{classify,grpId}` | `recv` 未实现；`recvOneKey` 未实现 | 不丢 | 否 | 低 |
| 23 | **成长之路节点** `PRoadGrowTaskIR@4162618` | 按 7 个 label 分组逐日开放 | `c_task_roadGrow` 65 行：type=2 等级节点（元宝10@6级、元宝10@12级）、其余为行为任务 | `gs.roadGrow.recv` | `{id}` | **已实现**（`claimRoadGrowReward` 默认 true） | 不丢 | 否 | 低 |
| 24 | **成长之路宝箱** `PRoadGrowRewardItem._tap_itemIcon@4163175` | 积分 10/25/60/100 | `c_task_roadGrow.$gradeReward=[[11,10000],[1008,1],[1008,1],[21282,1]]` | `gs.roadGrow.recvBox` | `{idx}` | 未实现（`recv` 已接，`recvBox` 未接） | 不丢 | 否 | 低 |
| 25 | **花艺师等级** `PAlbumVaseCollectCell._tap_btn_getRwd@2464773`、`PMedalRwdCell@5506350` | 花艺收集经验达档 | `c_flowerCollect` type=11 共 53 档，**元宝合计 2370**（10→60 递增）+ 加速卡 | `gs.collectRwd.recv` | `{type}` | 未实现 | **不丢** | 否 | 低 |
| 26 | **花艺创作/花瓶收集** `PAlbumVaseLayerListCell._tap_btn_rwd` | 每件花艺首次创作 | `c_flowerCollect` type=13 的 `artCreateRwdList` | `gs.collectRwd.recvArtCreateRwd` / `.recvArtCreateRwdByVase` | `{flowerArtId}` | 未实现 | 不丢 | 否 | 低 |
| 27 | **繁荣度奖励** `PDecorateProsperityCell._tap_btn_getRwd@4999772` | `c_decorateProsperityLv` 100 点 | 装饰繁荣度档位奖励 | `gs.decorate.recv` | `{}` | 未实现 | 不丢 | 否 | 低 |
| 28 | **花灵图鉴抽卡** `PFlowerElvesDrawOpenDlg._openBox@1416093`（`PFlowerElvesDrawCell` 是另一个类，另有 `PFlowerElvesDrawSuccDlg.openBox`） | 每期 `periods` | `c_flowerElvesBookDraw` 157 行（transItems 80 花灵经验 + 花坊币 120） | `gs.flowerElvesBookDraw.draw` | `{periodId,gridPos}` | 未实现 | 挤占型（格子有限） | 否 | 低 |
| 29 | **花灵派遣收取** `PFlowerElvesDispatchDlg` → `flowerElvesPlaceCtrl.recv` / `recvAllReward` | 派遣到期 | `c_flowerElves` / `c_item` | `gs.flowerElvesPlace.recv` / `.recvAllReward` | `{placeId}` / `{}` | 未实现 | 不丢 | 否 | 低 |
| 30 | **战争通行证/花灵密令** `battlePassMgr.recv/recvAll` | 每期 `c_flowerElvesPass` 481 行 | 免费档 `freeReward`（金币/花坊币），付费档 `payReward` | `gs.battlePass.recv` / `.recvAll` | `{bid}` | 未实现 | 当期（赛季结束清） | 否 | 中（`recvAll` 会含付费档，需只领 free） |
| 31 | **章节奖励（主线剧情）** `PStoryMainChapCell@4513298` | 通关章节 | `c_storyMainChapter` 149 章，reward 合计 **元宝300 / 金币45000 / 加速卡900 / 花坊币870 / 雇佣书145 / 水滴750** | **客户端无领取接口**（只有 `gs.storyMain.enter/unlock`）→ 推断服务端通关直发 | — | 不适用（无需实现） | 不丢 | 否 | — |
| 32 | **剧情选项奖励** `PStoryMainDlg._tap_btn_unlock@4518137` | 消耗剧情星星（item 56）解锁小节 | 小节 `dialogueID` 剧情内奖励 | `gs.storyMain.unlock` + `gs.npc.recvStoryRwd` | `{}` / 见 ctrl | 未实现 | 不丢（消耗型） | 否 | 低 |

### 2.3 活动面板族（`Act*Ctrl`，47 个类 / 67 条领取方法）

> **通用形态**：`ActBaseCtrl` 在子类 `ctor_b` 里设置 `this._ifaceName="actXxx"`，领取方法固定为 `recv({batchId,idx})` / `recvOneKey` / `recvTaskPrize({batchId})` / `recvBoxesPrize({batchId,idx})` / `draw({batchId,count})` / `dailyRecv({batchId})`。`batchId` **只能从同步包 `actTot` 拿**，配置表里没有；`c_act` 90 行只有 `{name,id}`，活动期在 `c_actOfficials.$openTime=[[0,0],[24,0]]` 这类 meta 里。
> **错过语义**：活动面板**全部标 `当期`**——活动结束即无法回访，且**客户端/协议层都没有"补领"接口** ⇒ 事实上等于永久丢失。这是本次盘点最大的收益面。

| # | 面板（UI 类 → 接口） | 触发 | 奖励 | 三态 |
|---|---|---|---|---|
| 33 | `PActHoneyItem._tap_btn_get@3203771` → `gs.actHoney.recv` `{batchId,idx}` | 活动 actHoney（tmpType 4001） | `c_actHoney.honeyWgt` 1000~6000 + 活动箱 | 未实现 |
| 34 | `PDrawActPanel.doDraw@2735195` → `gs.actDraw.draw` `{batchId,count}` | 抽奖池 `c_actDrawTerm` 25 期 | `c_actDrawPool` 653 行（大池/时装池） | 未实现 |
| 35 | `PDrawDrawPanel.doDraw@2699250` → `gs.draw.draw` `{num}` | 常驻抽奖（`c_draw` 26 行） | `c_draw` 池（花/时装），`$drawNum=[1,10]` | 未实现 |
| 36 | `PActCyclicStoryTaskCell._tap_btn_get@3331109` → `gs.actCyclicStory.recvOrderRwd` | 莳花纪闻 3 单/轮 | `c_actCyclicStory.$expValue=12500 / $goldValue=20000` | **默认关**（`autoSubmitCyclicStoryOrders=false`） |
| 37 | `PActCyclicVaseItem._tap_btn_get@3337701` → `gs.actCyclicVase.recv` | 花笺集芳（花瓶线） | 同族 `c_actCyclicNote` 36 行 `reward=[[1107,n]]` | 未实现 |
| 38 | `PFlowerGiftCell → actCyclicNoteCtrl.recv` | 花笺集芳任务领取 | 集芳笺 1107 ×1~5 | **默认关**（`autoHandleCyclicNote=false`） |
| 39 | `PActOfficialsCtrl.recvGrpReachPrize`（无直连 UI，由 `act_<tmpId>` 红点驱动） | 活动官员积分达 20000~3295000 共 20 档 | `c_actOfficials` 21 行：**元宝 100~1000 ×20 档** + 金币 | 未实现 |
| 40 | `PPaperRewardCell._tap_grp_rwd@4069821` / `PPaperTaskDlg._tap_btn_get@4080176` → `gs.actPaper.recv` / `.recvTaskPrize` | 折纸活动 | `c_actPaper.$reward` 24 档加权（元宝/水滴/金币/花坊币/雇佣书/土壤） | 未实现 |
| 41 | `PActDragonDrawUI._draw@4096514` / `PActDragonDrawProgress` → `gs.actDrawDragon.*` | 龙舟抽奖 | `c_actDrawDragon` 30 行 | 未实现 |
| 42 | `PActDoubleEleven26Panel._tap_btn_draw@4017722` → `gs.actDoubleEleven26.draw` | 双十一 | `c_actDoubleEleven26` | 未实现 |
| 43 | `PActChristmasZbRaffleLayer._draw@5080700` → `gs.actDrawChristmas.draw` | 圣诞 | — | 未实现 |
| 44 | `PActSpringOutingDecorateUI._draw@5471346` → `gs.actDrawSprSkin.draw` | 春游 | — | 未实现 |
| 45 | `PActDrawDecorateUI._draw@1251788` / `PActAnnivDecorateUI._draw@5912216` → `gs.actDrawZb.draw` | 装扮抽奖 | — | 未实现 |
| 46 | `PActDunHuangMuralDrawLayer._draw@5666671` / `PActDunHuangMuralDrawRcdDlg._onCellClick` → `gs.actDhPicture.draw` / `.recvBoxRwd` | 敦煌壁画 | — | 未实现 |
| 47 | `PActDunHuangDeerRwdCell._tap_itemIcon@5638959` → `gs.actJiuSeLu.recvSpecialRwd` | 九色鹿 | `c_dunHuangDeer` 172 行 `rewardGrid`（水滴50/土壤5/雇佣书60/花坊币60） | 未实现 |
| 48 | `PActAnnivColorWingLayer._draw@5887505` / `.recvBoxesPrize@5894209` → `gs.actAnniv26Wing.*` | 周年庆 | — | 未实现 |
| 49 | `PActSpringFesDrawHelpCell.recvBoxesPrize@5215178` → `gs.actSpringFirework.recvBoxesPrize` | 春节烟花 | `c_actSpringFirework` 30 行 | 未实现 |
| 50 | `PActQixi26FlyTaskDlg._tap_btn_get@6063454` → `gs.actTwinFlight.recvTaskPrize` | 七夕比翼 | — | 未实现 |
| 51 | `PActTeachBookTaskDlg._tap_btn_get@6155080` → `gs.actTeachBook.recvTaskPrize` | 教师节 | — | 未实现 |
| 52 | `PFmlRedPacketRecvDlg._tap_btn_recv@3048547` / `PActSpringFesRedPacketFmlRecvDlg@5252296` → `gs.actFmlRedEnvelope.pick` `{batchId,id}` | 公会红包 | `c_redEnvelope` 4 行 | 未实现 |
| 53 | `PActJyCallPanel._dailyRecv@4216075` / `PActYzCallPanel._dailyRecv@4207059` → `gs.actYzCall.dailyRecv`、`gs.actJyCall.dailyRecv`、`gs.actMamaCall.dailyRecv` | 节日召回类（每日） | — | 未实现 |
| 54 | `PIpFlowerDanceCell._tap_btn_get@4280526` → `gs.actIpFlowerDance.recvTask` | IP 联动 | — | 未实现 |
| 55 | `PCallFriendTaskCell._tap_btn_get@4289980` / `PCallFriendCodeDlg._tap_btn_ok@4291688` → `gs.callFriend.recv` / `.useCode` | 好友召回 | `c_callFriend` 7 行 **元宝 50×多档** | 未实现 |
| 56 | `PActLv60RealFlowerPanel._recvWithDrawAnim@3905952` / `PActLv60RealFlowerUpProDlg@3928856` → `gs.realFlowerLvl.recv` | 实体花等级 | — | 未实现 |
| 57 | `PActCultivateGiftTaskCell._tap_btn_recv@3286415` → `gs.taskInv.recv`（见 #21） | 培育礼包 | — | 未实现 |

> **活动面板剩余 40 余条**（`ActAnniv26LetterCtrl.recvAward`、`ActBigHeartBaseCtrl.recvBoxReward/recvExchangedCard/recvRepeatRwd`、`ActDeckBaseCtrl.*`、`ActLittleGameCtrl.recvTaskPrize/recvGamePrize/recvGamePrizeByScore/openBox`、`ActLightSpeakersDewCtrl.recv`、`ActLightSpeakersExploreCtrl.recvHelp`、`ActJiuSeLuCtrl.recvRwd/recvClearRwd/drawExtraRwd/guideFinish`、`ActGuoqingBack26Ctrl.*`、`ActRedpacketCtrl.redPacketRecv`、`ActFlowerBattleCtrl.recvBoxesPrize`、`ActRankMgr.getRankAward`、`ActCtrl.recvBoxes/recvTLAward/getOrderAward` 等）**全部 `未实现`**，机器可读全表见 `runtime/tmp/interface-line-inventory/master.txt`（146 行全量）与 `appendix-table.md`。

### 2.4 商城 / 礼包 / 抽奖 / 付费

| # | 面板 | 触发 | 奖励 | 接口 / 入参 | 三态 | 错过 | 广告 | 风险 |
|---|---|---|---|---|---|---|---|---|
| 58 | **材料商店免费刷新** `PShopCultivatePanel@2603924` → `shopCultivateCtrl.refresh` | 每日 3 次免费（`c_shop_cultivate.$frTimes=3,$autoRefreshCd=9000`） | 刷新 64 行材料（金币 3200~8000/件） | `gs.shopCultivate.refresh` | **默认关**（`materialShopMidnightRefreshEnabled=false`） | 当期（每日） | 否 | 低 |
| 59 | **免费元宝礼包** `PShopGiftBagCell_Ad` | 每日 4 次（`c_shop_giftbag id=1 dLimit=4 cd=7200`） | **元宝 5/6/7/8** 递增 | `gs.usr.share {shareId:8,ext:{...}}` | **默认关**（`claimShopGiftbagYuanbaoVideo`） | 当期（每日） | **是** | 中 |
| 60 | **限购商店**（`c_shop_item_1/4/5/6/8/9`） | 各店 `tLimit`/`dLimit` 限购 | 花/材料/礼包 | `gs.shop.buy` | 未实现 | 当期 | 否 | 低 |
| 61 | **花礼盒** `PFlowerGiftRwdItem._tap_grp_totRwd@3295335` → `flowerGiftCtrl.recvBox` | 每档需 `rchg` 充值 | `c_flowerGift` 70 行（花+元宝680+土壤40） | `gs.flowerGift.recvBox {pageId,idx}` | 未实现 | 不丢 | 否 | **高（付费）** |
| 62 | **每日累充** `RchgDayCtrl.receive` | 充值对应档 | `c_rchgDays` 43 行（元宝60~500+道具） | `gs.rchgDay.receive {index}` | 未实现 | 当期 | 否 | **高（付费）** |
| 63 | **VIP 奖励** `RchgMgr.recvVipRwd` | VIP 等级 | `c_vip` 11 行 | `gs.vip.recv {vip}` | 未实现 | 不丢 | 否 | **高（付费）** |
| 64 | **充值卡/累充/充值返利** `RchgCardCtrl.recv` / `RchgSumCtrl.recv` / `ActRchgRwdCtrl.recv` | 充值 | — | `gs.rchgCard.recv {type}` / `gs.rchgSum.recv {id}` / `gs.actRchgRwd.recv` | 未实现 | 当期 | 否 | **高（付费）** |
| 65 | **等级礼包（24h 限时）** `LvlGiftCtrl._initLvlGiftList@8579250` | 6/15/22/26 级解锁，**24h 后下架** | `c_lvlGift` 8 行 `time=86400`（元宝 25~1200） | 充值下单 | 未实现 | **永久**（24h 后 `activeMap` 过期即下架） | 否 | **高（付费）** |
| 66 | **行商/月花** `PPeddlerShopDlg._tap_btn_recv@2255802` → `peddlerCtrl.investAccount` | 行商投资结算 | — | `gs.peddler.investAccount {}` | 未实现 | 未验证 | 否 | 中 |

### 2.5 社交 / 公会 / 交易

| # | 面板 | 触发 | 奖励 | 接口 / 入参 | 三态 | 错过 | 广告 | 风险 |
|---|---|---|---|---|---|---|---|---|
| 67 | **好友分享奖励** `PFrdShareDlg._tap_btn_recv@5306232` / `PFrdShareRecvDlg@5311498` / `PFrdShareRwdCell@5313723` | 每周 | `c_frdSharePrefix.$rwd` 16 种（雇佣书/花坊币/苗/土壤/珍珠 200~500）+ `$rwdNew=[1,50]` **元宝 50**；`$shareMax=5` | `gs.frdShare.recvSelfRwd {idx}` / `.recvShareRwd {weekId,inviterUid,idx}` / `.recvBoxRwd {idx}` | 未实现 | 当期（周） | 否 | 低 |
| 68 | **公会宝箱** `FmlCtrl.recvBox` | 公会活跃 | — | `gs.fml.recvBox` | 未实现 | 当期 | 否 | 低 |
| 69 | **公会建设** `c_fmlBld` | 每日 1 次视频捐献 / 5 次金币/元宝捐献 | `c_fmlBld id=1`：**元宝 10** + 公会币20+财富20（shareId=14） | `gs.usr.share {shareId:14,...}` / `gs.fml.bld` | 未实现 | 当期（每日） | **是**（shareId 14） | 中 |
| 70 | **公会森林能量** `PFmlForestEnergyItem._tap_grp_touch@2993904` | 能量产出后 | `c_fmlForest` 4 行 `energyNum` | `gs.fmlForest.collectEnergy {type}` | 未实现 | 当期 | 否 | 低 |
| 71 | **公会花展分享** `PFmlShareGetDlg._tap_btn_confirm@2865842` / `PFmlShareCell_my@2852201` | 每日 | `c_fmlFlowerShare` 5 行 | `gs.fmlFlowerShare.take {dstUid,slotId}` / `.recvRwd {slotIds}` | 未实现 | 当期 | 否 | 低 |
| 72 | **偷花次数购买** `PFriendBestieExchangeDlg._tap_btn_buy@954124` | 每日限 | — | `gs.frdExt.buyStealCnt {frdUid,buyCnt}` | 未实现 | 当期（每日） | 否 | 低 |
| 73 | **物品交换领取** `PProductExchangeShelfCell._tap_grp_recv@4349544` | 好友间交易 | — | `gs.productExchange.recvProduct {shelfId}` | 未实现 | 未验证 | 否 | 低 |
| 74 | **珍珠雇佣收取** `PPearlCollectionDlg._tap_btn_recvPearl@2090555` / `PPearlCollectionDlg._tap_btn_draw@2089969` | 雇佣到期 | `c_pearl.$manyNum=100` → ≈4000 珍珠/次 | `gs.pearlPlace.recvOneKey {}` / `gs.pearl.draw {count}` | **recvOneKey 已实现**；draw 未实现 | 不丢 | 否 | 中（draw 消耗元宝/珍珠） |
| 75 | **公会赛任务/宝箱** `FmlRaceMgr.finishTask/takeTask/refreshFmlRaceBox` | 公会赛期间 | `c_fmlRaceTask` 117 行 | `gs.fmlRace.*` | 未实现 | 当期（赛季） | 否 | 低 |
| 76 | **公会头衔/荣誉** `FmlHonorCtrl.honorBuy`、`FmlTitleCtrl` | 公会等级 | `c_fmlTitle`/`c_fmlTitleLvl` 27 行 | `gs.fmlHonor.honorBuy` / `gs.fml.chgTitle` | 未实现 | 不丢 | 否 | 低 |


### 2.6 补充：36 条「非 recv 形态」的界面按钮入口

> 上面 146 条只统计「领取类方法」（recv/draw/pick…）。界面线上还有一大批按钮走的是 **购买/分享/使用/刷新** 类方法，它们同样是"只有界面上才有入口"，机器可读清单见 `runtime/tmp/interface-line-inventory/supplementary.json`。

| 类别 | 条数 | 代表入口（UI@偏移） | 接口 | 风险 |
|---|---|---|---|---|
| **付费 giftBuy**（礼包直购） | **8** | `PTimeShopVipCell@2352394`、`PDrawGiftCell@2744355`、`PActHoneyGiftCell@3206080`、`PActFlowerBattleGiftBagCell@3224442`、`PActCyclicNoteGiftCell@3305348`、`PActCyclicStoryGiftCell@3316571`、`PActCyclicVaseGiftCell@3331757`、`PActIPDmdGiftCell@4669838` 等 | `gs.<iface>.giftBuy {batchId,giftId,count}` | **高（付费）→ 不做** |
| **商城 buy**（含消耗货币） | 6 | `PShopCultivateCell@2592968`、`PShopNoblePanel@2605394`、`PFmlShopItemPanel@2937753`、`PFmlRaceRwdPanel@3144809`、`PFlowerElvesShopCell@1380874`、`PPhotoShopItemCell@5749017` | `shopCultivate.buy`、`monthFlower.buy`、`shopFmlUsr.refresh`、`shopFmlRace.buy`、`shopFlowerElves.buy`、`photo.buy` | 中（消耗元宝/货币） |
| **免费/低风险领取** | 6 | `PFmlForestEnergyItem@2993904`（`collectEnergy`）、`PFmlShareGetDlg@2865842`（`take`）、`PFriendListCell@2538007`（`helpFrd`）、`PFlowerElvesAttrPanel@1374630`（`recvAidEff`）、`PCallFriendCodeDlg@4291688`（`useCode`）、`PRedeemCodeDlg@2642951`（`useCode`） | 见括号 | 低（`useCode` 中） |
| **刷新/开箱** | 5 | `PCoinTaskDlg@4587300`（`ttMoneyTask.refresh`）、`PActEliminateBoxDlg@3412513`（`actElim.openBox`）、`PFarmHarvestDlg@1716794`（`usrLand.refresh`）、`PShopCultivatePanel@2600169`（`shopCultivate.refresh` 免费 3 次/日）、`PWaterWheelAdDlg@2081902`（`waterwheel.skip`） | 见括号 | 低 |
| **分享** | 3 | `PActLv60RealFlowerPhotoDlg@3941235`（→ `gs.usr.share`）、`PFmlShareChoosePageCell@2857491`（`fmlFlowerShare.share`）、`PActQixi26RecallMainLayer@6099953` / `PActAutumnBack26FlowerPanel@6208331` / `PActHalloween26BackDrawPanel@6372858` / `PActFeastGameBack26UI@6485368`（`unlockDrawRecall`） | 见括号 | 中（涉分享链） |

> **结论**：36 条里有 **8 条是付费直购**（giftBuy，占比 22%），**6 条是消耗货币的商城 buy**，**4 条 unlockDrawRecall**（活动重抽）、4 条 refresh（刷新）。也就是说界面线上「能白拿」的比例并不高；真正「白拿」的集中在 146 条 recv 类里。

### 2.7 `c_rwd` 的 type 编号 ↔ 业务含义（部分已核实）

> `gs.rwd.recv {type}` 是**一个接口承载十几个渠道奖励**的典型"界面线汇聚点"。已核实的映射（证据见 §8.1）：

| type | 含义 | 证据 | 奖励（`c_rwd` 行） | 幂等字段（`IRwd.status`） |
|---|---|---|---|---|
| 1 | 未知（`c_rwd#1 items=[[1,2]]`） | — | 元宝 2 | `IRwd.status`（**`rwdTot` 全库 0 命中，不是字段名**） |
| 2 | 反诈答题/防骗 | `Red_antiFraud.logic_rwd@587532` | `c_rwd#2=[[1,100]]` **元宝 100**、`#3=[[1,2]]` | `IRwd.status`（type=2） |
| 5 | 添加到桌面（`collectToDesktop`） | `Red_addDesktop.onAddDesktopRed@577703` | `c_rwd#5/6=[[1,50]]` **元宝 50**、`#7=[[1,50],[7,20],[957,3],[11,2000]]`、`#8=[[1,50]]` | `IRwd.status`（type=5） |
| 6 | 收藏小游戏（`enterByMiniProgram`） | `Red_collect.onCollectRed@602796` | 同上组 | `IRwd.status`（type=6） |
| 7 | 分享到群 / 群入口 | `Red_shareGroup._onEnterGroup@552692`、`Red_joinGroup`、`Red_unionGroup` | `c_rwd#4 items=[[1,50],[7,30],[1002,50]] mail=501` | `IRwd.status`（type=7） |
| 8 | 支付宝快捷方式（子代理核实） | `rwdMgr.recv(8)` 出现 1 次 | — | `IRwd.status`（type=8） |
| 59 / 101 / 111 | `59` 未知；**`101` 带 `mail=701` ⇒ 走邮件**；**`111` 在 `c_rwd` 里无对应行 ⇒ `getStatus(111)` 恒 0** | 子代理 shop-social-daily 核实 | — | `IRwd.status` |
| 51~58 / 101~103 / 201~351 / 501~510 / 531~544 | **走邮件发放**（`c_rwd.mail` 字段），不是 `recv` 领取 | `c_rwd` 178 行中 100+ 行带 `mail` | 元宝最高 `#327=[[1,7200],[1001,12000],[11,500000]]` | 邮件列表 |

> **重要推论**：`c_rwd` 里带 `mail` 的那 100+ 行**不是"界面线"而是"邮件线"**——它们必须先由服务端发邮件，再走 `gs.mail.pick`（即本文 L1）。所以「邮件领取」这一条实际上吃掉了 `c_rwd` 的大半收益。这是把邮件排到 P0 的第二个理由。

### 2.8 活动面板「协议可领性」的关键机制（自查确证）

读 `ActMgr`（[8202847,8206552]）与 `ActCtrl.getPhase`（@8200682）后确认：

| 机制 | 客户端实现 | 对协议化的含义 |
|---|---|---|
| **batchId 来源** | `ActMgr._onSyncData` 读同步包 **`e.actTot`** 的 `tmpMap / tmpContentMap / taskRcdMap / shopRcdMap / rankMap / noticeMap`；每个活动实体 `d.batchId` 由服务端下发（`mbIdKeys=["batchId"]`） | ✅ **不需要额外 enter 就能拿到 batchId**——只要 `lazySync` 同步包里有 `actTot` |
| **活动期判定** | `ActCtrl.getPhase(0)` = 用 `d.bms / d.ems / d.bdms / d.duration_before / d.duration_after` 四段比较当前时间，返回 **0=未开 1=预热 2=进行中 3=展示期 4=结束**（@8200682） | ✅ **纯本地可算**，不用请求服务端；只要比较 `getPhase(0)===2` 就是"可领期" |
| **活动列表获取** | `ActMgr.getActByTmpType(tmpType)` / `getActiveActByTmpType`（`getPhase(0)==2`）/ `getShowActByTmpType`（2 或 3） | ✅ 用 `tmpType` 索引即可找到对应活动的 batchId |
| **刷新活动批次** | `ActMgr.syncBatchInfo` → `gs.act.syncBatchInfo {batchIdList}`；由 `gs.index.login` 之后的 `act_refreshBatch` 通知触发 | ⚠️ 若同步包里 `actTot` 为空，需要先调一次 `gs.act.syncBatchInfo`（这是**拉取**不是领取，风险低） |
| **奖励记录** | `taskRcdMap / shopRcdMap / rankMap` 分别进 `taskRcdMgr / shopRcdMgr / rankMgr`（幂等依据在这里） | ✅ 判断"是否已领"不用猜，读这三个 map |

> **⇒ 结论修正**：总部在 §0 与 §5.1 说"活动面板 batchId 只能从同步包拿、工程最重"。**进一步核实后，这个判断要放宽**：`batchId` 与活动期**都是本地可得的**（同步包 `actTot` + `getPhase` 本地算），真正的工作量在于**每个活动自己的"可领条目"语义不同**（有的按 idx、有的按 taskId、有的按 giftId），而不是基础设施。
> **⇒ 建议的实施路径**：先做通用骨架（解析 `actTot` → `{tmpType, batchId, phase, rcdMaps}`），再按"配置结构最简单"的顺序逐个接：`actOfficials`（固定 10 档）→ `actPaper` → `actHoney` → 抽奖类 → 卡牌/棋盘类。


---

## 3. 「错过永久丢失」专项（最高优先级，共 11 条 = 硬永久 8 + 时效永久 1 类 + 付费限时 2）

| # | 入口 | 为什么是永久 | 证据 | 收益量级 |
|---|---|---|---|---|
| L1 | **邮件附件（含补偿邮件）** | 服务端按 `eTime` 删邮件，过期附件消失 | `c_mail` 298 模板 `hours` 分布 168h×232 / 48h×15 / **24h×1**；`work/mail-state.mjs:127-139` `resolveMailExpiryAt` 三级推导；`c_rwd` 带 `mail` 分组的附件组 100+ 个，最大 **元宝 7200**（`c_rwd#327`） | **最大**（元宝/水滴/材料全品类） |
| L2 | **升级弹窗分享奖励 `c_share[4]`** | 弹窗只在升级瞬间出现，无第二次入口；**9905 实机已确证**：同请求重发/改历史等级 id 服务端静默不发奖 | `PUsrLvlUpDlg._tap_btn_share@974397`；`c_share[4].award=[[7,5],[1,5],[11,1000]]`、`limit=50,limitType=1`；实机证据 `runtime/tmp/levelup-ad-reward/probe-result-probe-*.json`（id=8 首次 yuanbaoDelta=+5、goldDelta=+1000；重复发 id=8 与改发 id=7 均 delta=0） | 元宝5+水滴5+金币1000 / 次升级 |
| L3 | **侧边栏首签** `gs.sign.sign` | 一次性渠道任务，无重置字段 | `c_sidebar` 8 行只有 `rewards_seven`，奖励在 meta `$reward`；`PAddSideBarPanel@4586990` | 元宝 10×3 = 30 |
| L4 | **添加到桌面奖励** | 同上 | meta `$desktopReward=[[1,20]×3]`；`PAddDesktopPanel@4585457` | 元宝 20×3 = 60 |
| L5 | **推送订阅奖励** | 订阅动作只能发生一次 | `c_msgPush.$reward=[1,100]`；`PSettingDlg@2639980` | 元宝 100 |
| L6 | **等级礼包 `c_lvlGift`** | `time=86400` 24h 后 `activeMap` 过期下架 | `LvlGiftCtrl._initLvlGiftList@8579250` 用 `now<=date(activeMap[giftId])` 过滤 | 元宝 25~1200（**需付费**） |
| L7 | **兑换码** | 码有有效期 | `RedeemCtrl.useCode`；`PRedeemCodeDlg@2642951` | 不定 |
| L8 | **好友召回 `callFriend`** | 召回活动期内有效 | `c_callFriend` 7 行；`PCallFriendTaskCell@4289980`、`PCallFriendCodeDlg@4291688` | 元宝 50×多档 |
| L9 | **邀请码 useCode** | 一次性绑定 | 同上 | 元宝 50 |
| L10 | **活动面板全部领取**（47 个 ctrl / 67 条） | 活动结束即页面消失，**协议层与客户端都没有补领接口** | `c_act` 90 行只有 name/id；活动期在 `c_actOfficials.$openTime` 等 meta；每条 `recv` 都必须带 `batchId` | **中~大**（`c_actOfficials` 元宝 100~1000 ×20 档、`c_actPaper` 元宝多档） |
| L11 | **限时首充/活动限定礼包** | 首充档只对"未充过"的账号出现一次 | `c_rchg` 系列；`PRchgSumPanel@2390959`（首充/累充面板） | **需付费，不做** |

**分类硬口径**：
- **硬永久 8 条** = L1 邮件附件、L2 升级弹窗 share4、L3 侧边栏首签、L4 桌面奖励、L5 推送订阅、L7 兑换码、L8 好友召回、L9 邀请码。判据：配置表/接口**没有任何刷新周期字段**（`c_sidebar`/`c_msgPush`/`c_callFriend` 无 time，`c_mail.hours` 是过期而非刷新），且 `work/` 与客户端都没有补领入口。
- **时效永久 1 类** = L10 活动面板族（47 ctrl / 67 条领取方法）。判据：`c_act` 90 行只有 `{name,id}`、无补领接口（828 个 RPC 名关键词检索 0 命中"补领"语义）。 **活动类里已逐个确认的「永久丢失 5 条」**：① 公会红包 `gs.actFmlRedEnvelope.pick`（过期不可补）② 红包雨 ③ 助力家业 ④ 为紫打call ⑤ 妈妈来电 —— 后 4 条是**当日型**（`tdyCount`/`drTime` 按天刷），过零点即归零。
- **付费限时 2 条** = L6 等级礼包（`c_lvlGift.time=86400`）、L11 首充。**不做**。
- 另有 **"当期丢失"**（签到、周活跃、每日任务/宝箱、水滴补领、珍珠每日、公会建设/森林、好友分享周度）——同周期内可补领，过刷新点归零，**性质上等于永久但周期是每天/每周**，不进"永久"计数。

---

## 4. 三态分布

**统计口径**：146 条 = `ctrl.方法 → gs 接口` 去重后的「领取类」条目（方法名限定为 recv/recvOneKey/recvBox(es)/recvTaskPrize/recvAward/recvRwd/recvTask/draw/dailyRecv/pick/receive/checkRwd）。另有 §2.6 的 36 条「非 recv 形态」入口不在 146 内。数字由 `runtime/tmp/interface-line-inventory/stat3.mjs` 生成，可复跑。

| 状态 | 条数 | 明细（逐条可查 `full-inventory.md`） |
|---|---|---|
| **已实现且默认开** | **15** | `taskDly.recv`、`taskDly.recvBox`、`taskMain.recv`、`taskSys.recv`、`benefitBox.draw`、`freeWater.recv`、`roadGrow.recv`、`orderFlower.recvOrderRwd`、`orderTeam.recvRwd`、`flowerRack.recvSellMoney`、`flowerRack.recvAll`、`pearlPlace.recv`、`pearlPlace.recvOneKey`、`pearl.recvDailyFree`、`waterwheel.recv` |
| **已实现但默认关 / 模块已写未接线** | **3** | `gs.mail.pick` + `gs.mail.pickOneKey`（`work/mail-state.mjs` 290 行 + test 240 行已实现，`inspect-garden-dryrun.mjs` **0 引用**）；`gs.actCyclicStory.recvOrderRwd`（`autoSubmitCyclicStoryOrders=false`） |
| **未实现** | **128** | 其余全部（含 47 个活动 ctrl、签到三件套、周活跃、成就、邀请、花艺师等级、繁荣度、好友分享、公会系列、免费抽奖等） |
| （§2.6 非 recv 形态，另计） | **36** | 默认关 3：`usr.share`（`claimLevelUpShareReward`+7 个 `claim*Video`）、`shopGiftbag.buy`、`shopCultivate.refresh`（`materialShopMidnightRefreshEnabled`）；其余 33 条未实现，其中 **8 条 giftBuy 为付费** |

**动态说明**：截至 2026-12-08 23:50，同批子代理已把 `work/sign-state.mjs`（签到状态机）与 `work/mail-state.mjs`（邮件状态机）写好，但**两者都还没接进 `inspect-garden-dryrun.mjs`**（grep 0 引用）。接线完成后，`gs.sign.sign` / `sign_seven` / `recvGradeRwd` 三件套会从「未实现」变成「已实现」，`gs.mail.pick` / `pickOneKey` 也会从「默认关」变成「已实现」。**复核时请重跑 `runtime/tmp/interface-line-inventory/stat3.mjs`。**

---

## 5. 行动清单（按「收益 × 是否永久丢失 × 风险」排序）

### 5.1 Top 10 最该协议化的

| 排名 | 入口 | 收益 | 永久丢失 | 风险 | 理由 |
|---|---|---|---|---|---|
| 1 | **邮件附件领取**（`gs.mail.pick/pickOneKey`） | ★★★★★ | ✅ 永久 | 低 | 唯一"收益大 + 永久丢失 + 零风险 + 模块已写好"的组合；只差主循环接线（`inspect-garden-dryrun.mjs` 0 引用） |
| 2 | **每日签到 + 连续登录 + 累计档** | ★★★★（元宝 400 + 元宝 288 + 元宝 100/轮） | ✅ 当期 | 低 | 断签即断连、累计档过点不补；`work/sign-state.test.mjs` 已有 266 行测试基础（模块本体在被另派子代理实现） |
| 3 | **周活跃任务**（`gs.taskWeek.recv`） | ★★★（元宝 70/周） | ✅ 当期 | 低 | 5 档纯配置，无前置；周一刷新即归零 |
| 4 | **花艺师等级 + 花艺创作奖励**（`gs.collectRwd.*`） | ★★★★（**元宝 2370 总量**） | ❌ 不丢 | 低 | 纯到达型、无需前置，是"不丢但一直没人领"的典型 |
| 5 | **成就 + 邀请任务**（`gs.taskAch.*` / `gs.taskInv.*`） | ★★★（元宝 180/档 ×多档 + 花种） | ❌ 不丢 | 低 | 一次性，配置简单，有 `recvOneKey` 可一把梭 |
| 6 | **成长之路宝箱**（`gs.roadGrow.recvBox`） | ★★（金币1万+卡包+花） | ❌ 不丢 | 低 | `recv` 已接，`recvBox` 漏接，改动量最小（1 个接口） |
| 7 | **活动面板通用 recv 框架**（47 ctrl / 67 条） | ★★★★（去掉 actOfficials 后） | ✅ 当期（等于永久，含活动类 5 条当日型） | 中 | **基础设施已验证可得**（`actTot.map`→batchId @7923916、`bms/ems`→`getPhase` @8200682）。**⚠️ 原写的「actOfficials 元宝 100~1000 ×20 档」当前版本取不到**（`c_act` 里 `classify:[3]` 行数 = 0，见 §14.2）。建议顺序：`JyCall/YzCall/MamaCall` 的 `dailyRecv{batchId}` → 花笺集芳/莳花纪闻（改默认值）→ 碎玉成瓶/百花成蜜（同父类复制） |
| 8 | **好友分享周奖励**（`gs.frdShare.*`） | ★★★（元宝 50 + 珍珠 200~500） | ✅ 当期（周） | 低 | `$shareMax=5`，需要真人好友数 |
| 9 | **材料商店免费刷新（每日 3 次）** | ★★ | ✅ 当期 | 低 | `c_shop_cultivate.$frTimes=3, $autoRefreshCd=9000`，前 3 次零成本；默认关只因 `materialShopMidnightRefreshEnabled=false`。**常驻抽奖 `gs.draw.draw` 已核实要花元宝 30/抽（`c_draw.$drawCost=[1,30]`），不属于免费档，已从本项剔除** |
| 10 | **场景随机事件 NPC**（`gs.randomEvent.doAffair`） | ★★（元宝 3~5 / 珍珠 40~120） | ✅ 当期 | **中** | 收益可观但"连续点 NPC"行为特征明显，易触发行为风控 |

### 5.2 明确不做（写进 spec 防止后人重开）

| 类 | 入口 | 原因 |
|---|---|---|
| 涉支付 | `c_lvlGift`、`c_rchg`/`c_rchgDays`/`c_vip`/`c_rchgSum`、`gs.flowerGift.recvBox`、`gs.sdk.payByMoney`、`gs.misc.buyMonthCard`、首充面板 | 需要真实付款才能领；协议化 = 绕过付费，封号风险最高 |
| 涉广告（默认关） | `gs.usr.share` shareId 4/8/9/10/11/13/14/15/16 | 绕过广告 = 广告主白付曝光费，违反平台与用户协议；**必须逐项开关，默认关** |
| 需真人关系 | `callFriend.useCode`、`fmlFlowerShare.take`、`productExchange.recvProduct` | 需要活人好友/公会成员配合，多账号自助不可行 |
| 渠道专有 | `c_sidebar`、`c_msgPush`、`c_rwd` 中 `triggerByClient` 行、`ttMoneyTask` | 依赖微信/抖音/华为等渠道 SDK 的回调状态，PC 端 SDK 能力缺失 |

### 5.3 推荐实施顺序

```
P0  邮件接线          （永久丢失 + 模块已就绪 + 零风险）        ← 立即
P1  签到三件套        （当期 + 已有测试基线）                  ← 下一步
P2  周活跃 + 成就 + 邀请 + 成长之路宝箱（纯配置驱动，低风险，一次性扫干净）
P3  花艺师等级 + 花艺创作 + 繁荣度（不丢、纯到达型）
P4  活动面板框架（先做通用 recv 骨架 + batchId 解析，再逐活动接）
P5  好友分享 / 公会系列（需要关系数据）
P6  场景 NPC / 免费抽奖（风控敏感，最后做，需开关默认关）
✗   涉支付、涉广告、需真人关系、渠道专有：不做
```

---

## 6. 每条实现成本估计

> 校准基准（现有模块实际行数）：`benefit-box-state.mjs` 227 + test 114；`mail-state.mjs` 290 + test 240；`level-reward-state.mjs` 521 + test 420；`daily-task-state.mjs` 472 + test 218；`waterwheel-state.mjs` 303 + test 362。接线点 `work/inspect-garden-dryrun.mjs` 单功能约 40~120 行。

| 批次 | 新增文件 | 新增/改动行数 | 说明 |
|---|---|---|---|
| P0 邮件接线 | 0（模块已有） | **~40 行**（`inspect-garden-dryrun.mjs` 接线 + 动作日志文案） + 1 文件 | `mail-state.mjs` 290 行 + test 240 行已存在，仅缺调用方 |
| P1 签到三件套 | 1（`sign-state.mjs`，由 impl-signin 子代理在建） | ~350 行模块 + ~280 行测试 + 6 行 contract + ~60 行接线 = **4 文件 / ~700 行** | `sign-state.test.mjs` 已 266 行 |
| P2 周活跃+成就+邀请+成长宝箱 | 1（`task-extra-state.mjs`） | ~260 行模块 + ~200 行测试 + 8 行 contract + ~50 行接线 = **4 文件 / ~520 行** | 4 个接口全是 `{id}`/`{idx}` 单参；**已核实不含经验**（§14.1）⇒ 不需改经验白名单。**约束**：`roadGrow.recvBox` 的 idx 用 `$grade` 下标 0..3；`taskInv.recv` 的 `isPro` 必须正确否则记错账本 |
| P3 花艺师等级+创作+繁荣度 | 1（`collection-state.mjs`） | ~360 行模块 + ~260 行测试 + 6 行 contract + ~50 行接线 = **4 文件 / ~680 行** | 需要 `collectRwd` 的 `recvIds` 幂等表 |
| P4 活动面板框架 | 1（`activity-claim-state.mjs`）+ 1 配置映射 | ~450 行模块 + ~350 行测试 + ~25 行 contract + ~90 行接线 = **5 文件 / ~920 行** | 需要先打通 `actTot` → `batchId` 映射；每个活动还要单独的"可领判定"（配置差异大） |
| P5 好友分享 / 公会 | 1（`social-state.mjs`） | ~300 行模块 + ~220 行测试 + ~40 行接线 = **4 文件 / ~560 行** | 依赖 `frdShareTot`/`fmlTot` 同步字段 |
| P6 场景 NPC | 1 | ~200 行 + ~150 行测试 + ~40 行接线 = **3 文件 / ~390 行** | 默认关；需限速 |

**合计（P0~P4 必做）**：约 **18 文件 / 3,320 行**；其中 P0+P1 只需约 **1,000 行**就能吃掉"永久丢失 + 当期"里收益最高的两块。

---

## 7. 未验证项（诚实标注）

1. **邮件"过期即删"是服务端行为**，本地无服务端代码；结论依据 `c_mail.hours`（168/48/24/720h）+ `c_rwd` 的 `mail` 分组 + #30「您遗漏了 N 天奖励…本次帮您领取」文案推断，**未实机验证一封过期邮件的附件是否真的消失**。
2. **活动面板的"当期结束后是否有补领入口"** 未逐个核实。多数活动表只有 `time`/`termId`，客户端只有一个入口页；但没有找到任何"补领/重新领取"接口（负结论，覆盖 828 个 RPC 名的关键词检索）。
3. **`batchId` 的实际取值**未验证：`c_act` 90 行只有 `{name,id}`，`batchId` 来自同步包 `actTot`/`actMgr.getActByTmpType()`，本地无 9905 的 `actTot` 快照可对照。
4. **约 40 个活动的 `_ifaceName` 实际字符串**只逐个确认了具名的 12 个（`actHoney`/`actCyclicNote`/`actCyclicStory`/`actCyclicVase`/`actDraw`/`actPaper`/`actDoubleEleven26`/`actFlowerBattle`/`actOfficials`/`actRchgWheel`/`actFmlRedEnvelope`/`actSpringTotRchg`），其余动态拼接形态未逐个取字符串常量值。
5. **`c_storyMainChapter.reward` 的发放路径**：客户端只有 `storyMain.enter/unlock`，**没有领取接口**；推断为服务端通关直发（未验证）。
6. **`gs.rwd.recv` 的 `type` 数字语义**：UI 里出现 `type=2/5/6/7/8/59/101/111`，与 `c_rwd` 行 id 的对应关系未逐个核实（`c_rwd` 有 178 行）。
7. **`c_task_dly.$boxes2=[[60,1024]]`**：客户端 `PTaskProgressBox._refresh@2798879` 只在"活动 5501 第 2 阶段"显示，`work/daily-task-state.mjs:85-87` 已注释"没有第二个领取入口" ⇒ 疑似不可领，未验证。
8. **各接口返回体结构**（是否带经验、是否幂等、失败码）全部未验证；接经验保护时要逐条实机确认。
9. **9905 账号上这些面板的实际可领状态**（哪些按钮现在亮着）需要一次 `lazySync` 只读快照才能确定。
10. **免费抽奖的"免费次数"来源**：`c_draw` 26 行与 `c_actDrawTerm.drawCost` 都是消耗道具（`[1015,1]` / `[1,50]`），**没找到"每日免费 N 次"的字段**——免费次数可能来自服务端 `drawTot`，未验证。

---

## 8. 证据索引

### 8.1 客户端 `work/game-pkg-latest/tar/game.js`（0-based 字符偏移）

| 偏移 | 内容 |
|---|---|
| @4128401 | `PSignDailyBase._tap_btn_sign` → `signCtrl.sign(null)` |
| @4134686 | `PSignDailyBase._tap_btn_signPatch`（元宝补签，`checkItemEnough(1, 元宝)`） |
| @4147562 | `PSignDailyTotRwdComp._tap_grp_totRwd` → `signCtrl.recvGradeRwd(gradeIdx)` |
| @4156068 | `PSignSevenBase._tap_btn_receive` → `signCtrl.sign_seven(day)` |
| @4585457 | `PAddDesktopPanel._tap_btn_recv` → `signCtrl.sign_seven(_day)` |
| @4586990 | `PAddSideBarPanel._tap_btn_recv` → `signCtrl.sign(null)` |
| @2619233 | `PMailDlg._tap_btn_pickAll` → `mailMgr.pickOneKey()` |
| @2621473 | `PMailDetailDlg._tap_btn_pick` → `mailCtrl.pick()` |
| @2639980 | `PSettingDlg._tap_btn_subscribe` → `miscCtrl.recvMsgPushRwd()` |
| @4167416 | `PBenefitBoxPanel._tap_btn_draw` → `benefitBoxCtrl.draw()` |
| @2137404 | `PFreeWaterComp._receiveWater` → `freeWaterCtrl.recv(idx)`（否则 `UT.share(13)`） |
| @2082660 | `PWaterWheelAdDlg._tap_btn_get` → `waterwheelCtrl.skip()` → `recv()` |
| @2090555 / @2089969 | `PPearlCollectionDlg._tap_btn_recvPearl` / `_tap_btn_draw` |
| @2220226 | `PStoryNpc._tap_touchArea` → `randomEventCtrl.doAffair()` |
| @2797004 / @2797120 | `PTaskCell._tap_btn_get` → `taskCtrl_dly_pro.recv`（type=1）/ `taskCtrl_week.recv`（type=2） |
| @2798874 | `PTaskProgressBox._tap_img_box` → `taskCtrl_dly_pro.recvBox(idx)` |
| @4162618 | `PRoadGrowTaskIR._tap_btn_get` → `roadGrowCtrl.recv(cfg.id)` |
| @4163175 | `PRoadGrowRewardItem._tap_itemIcon` → `roadGrowCtrl.recvBox(index)` |
| @2626245 | `PFloristTaskCell._tap_btn_get` → `taskCtrl_ach.recv(id)` |
| @3286415 | `PActCultivateGiftTaskCell._tap_btn_recv` → `taskCtrl_inv.recv(o,1)` |
| @2464773 / @5506350 | `PAlbumVaseCollectCell._tap_btn_getRwd` / `PMedalRwdCell._tap_btn_getRwd` → `collectRwdMgr.recv(type)` |
| @4999772 | `PDecorateProsperityCell._tap_btn_getRwd` → `decorateUsrCtrl.recv()` |
| @1416093 | `PFlowerElvesDrawOpenDlg._openBox` → `flowerElvesBookDrawMgr.draw` |
| @2603924 | `PShopCultivatePanel` → `shopCultivateCtrl.refresh()` |
| @2699250 | `PDrawDrawPanel.doDraw` → `drawCtrl.draw(num)` |
| @2735195 | `PDrawActPanel.doDraw` → `actDrawCtrl.draw(batchId,count)` |
| @5306232 / @5311498 / @5313723 | `PFrdShareDlg` / `PFrdShareRecvDlg` / `PFrdShareRwdCell` → `frdShare.recvSelfRwd/recvShareRwd/recvBoxRwd` |
| @2993904 | `PFmlForestEnergyItem._tap_grp_touch` → `fmlForest.collectEnergy(type)` |
| @2865842 / @2852201 | `PFmlShareGetDlg._tap_btn_confirm` / `PFmlShareCell` → `fmlFlowerShare.take / recvRwd` |
| @3048547 / @5252296 | `PFmlRedPacketRecvDlg` / `PActSpringFesRedPacketFmlRecvDlg` → `actFmlRedEnvelope.pick` |
| @954124 | `PFriendBestieExchangeDlg._tap_btn_buy` → `frdExt.buyStealCnt` |
| @4349544 | `PProductExchangeShelfCell._tap_grp_recv` → `productExchange.recvProduct` |
| @2642951 / @4623512 | `PRedeemCodeDlg` / `PForumBindDlg._doBindCode` → `redeem.useCode` |
| @4588841 | `PCoinTaskCell._tap_btn_recv` → `ttMoneyTaskCtrl.recv(taskId)` |
| @974397 | `PUsrLvlUpDlg._tap_btn_share` → `UT.share(4,{opType:2,id:lvl})` |
| @8579250 | `LvlGiftCtrl._initLvlGiftList`（24h 限时礼包过滤器） |
| @799909 | `UT.share` 主体（adCard 直发 / shareVideoConv opType 2→1） |
| @8200682 | `ActCtrl.getPhase`：用 `bms/ems/bdms` 四段比较本地时间 → **0未开/1预热/2进行中/3展示期/4结束** |
| @8200061 | `ActCtrl._getMs`：活动期四段边界计算（`duration_before/duration_after`） |
| @8202847 | `ActMgr._onSyncData` 读同步包 **`actTot`**（tmpMap/tmpContentMap/taskRcdMap/shopRcdMap/rankMap/noticeMap）→ 每个活动 `d.batchId` 由服务端下发 |
| @8206552 附近 | `ActMgr.syncBatchInfo` → `gs.act.syncBatchInfo {batchIdList}`（拉取活动批次，非领取） |
| @8423458 | `ChannelRwdCtrl._onSyncData` 读同步包 **`e.channelRwd`**（幂等依据） |
| @7936583 | 同步包字段注册表：`channelRwd:"135:IChannelRwd"`、`lvlGift:"136:ILvlGift"`（说明这些都是**同步包里的独立实体**，不用额外 enter） |
| @552692 / @552916 | `Red_shareGroup._onEnterGroup` → `rwdMgr.setCanRecv(7)`（`c_rwd` type=7 = 分享群奖励） |
| @577703 | `Red_addDesktop` → `rwdMgr.getStatus(5)` / `recv(5)`（type=5 = 加桌面奖励） |
| @602796 | `Red_collect` → `rwdMgr.getStatus(6)`（type=6 = 收藏小游戏奖励） |
| @587532 | `Red_antiFraud.logic_rwd` → `rwdMgr.getStatus(2)`（type=2 = 反诈答题奖励） |
| @11600000 附近 | 类索引尾部（`__reflect` 共 3,638 个类） |


### 8.2 配置表

| 表 | 关键值 |
|---|---|
| `c_sign` | 61 行；偶数 id 20 档 `rewards=[[1,20]]`（元宝合计 400）；`rewards_seven` 仅 id 1~7 有 |
| `c_sign` meta | `$newEndDay=30, $circleEndDay=60, $circleDays=30, $grade=[7,14,21,28], $gradeReward=[[7,60],[1002,100],[1001,100],[1,100]], $sevenDayOpen=270001` |
| `c_signType` / `c_signReward` | 8 组渠道签到（`isCycle`）；`c_signReward` 19 行（50 元宝档 / 日常宝箱） |
| `c_mail` | 298 行；`hours`：168×232 / 48×15 / 72×7 / 720×4 / 24×1；meta `$reward=[[1,50],[1001,50],[11,3000]]` |
| `c_rwd` | 178 行；`triggerByClient=1` 8 行；带 `mail` 分组 100+ 行（最大 `#327=[[1,7200],[1001,12000],[11,500000]]`） |
| `c_sidebar` | 8 行 `rewards_seven=[[7,10]×3]`；meta `$reward=[[1,10]×3], $desktopReward=[[1,20]×3], $daydesktopReward=[[1,15]×2]` |
| `c_msgPush` | 40 行；meta `$reward=[1,100]` |
| `c_benefitBox` | 105 行；meta `$boxMax=8, $boxCd=3600, $rwdType=[1,12,16,22,26]`；元宝 12→2 加权 |
| `c_waterwheel` | 1 行 meta：`$bucketCreateCd=30, $bucketExistMax=8, $bucketGetMax=60, $bucketWaterNum=[[7,3..7,2000]], $bucketAdvRate=1000, $bucketShareId=9` |
| `c_task_dly` | 11 任务行 + meta `$boxes=[[30,951],[60,952],[100,953]], $boxes2=[[60,1024]], $randTaskNum=3, $refreshTime=[0]` |
| `c_task_week` | 5 行：元宝 10/10/15/15/**20** + 水滴20/雇佣书2/加速卡20/花坊币30/雇佣书5 |
| `c_task_ach` | 18 行（花种 21066~21072 + `achPoint`） |
| `c_task_inv` | 37 行（材料 7~10 件 + 元宝 180/档） |
| `c_task_sys` | 174 行，**173 行含元宝 ×5** |
| `c_task_roadGrow` | 65 行；meta `$grade=[10,25,60,100], $gradeReward=[[11,10000],[1008,1],[1008,1],[21282,1]], $labelMax=7` |
| `c_flowerCollect` | 170 行；type=11 共 53 档，**元宝合计 2370** |
| `c_actOfficials` | 21 行：元宝 100→1000 共 20 档 + 每日活跃礼包；meta `$openTime=[[0,0],[24,0]], $total=[10,10], $useItems` |
| `c_shop_cultivate` | 64 行；meta `$frTimes=3, $autoRefreshCd=9000` |
| `c_shop_giftbag` | 20 行；id=1 `type=1`「免费元宝礼包」`items=[[1,5],[1,6],[1,7],[1,8]], shareId=8, dLimit=["4"], cd=7200` |
| `c_lvlGift` | 8 行；`time=86400`（24h），`rchg` 250/251/269/270/271/265 |
| `c_share` | 54 行；**无 lvl 字段**；id=4 `award=[[7,5],[1,5],[11,1000]]`；id=8/9/10/11/13/14/15/16 为看视频入口 |
| `c_fmlBld` | 4 行：id=1 视频捐献 `shareId=14, rwds=[[1,10]], dailyCount=1`；id=2/3 金币/元宝捐献 |
| `c_frdSharePrefix` | 4 行；meta `$rwd` 16 组 + `$rwdNew=[1,50], $shareMax=5` |
| `c_callFriend` | 7 行：`reward=[[1,50]]` |
| `c_randomEvent` | 9 行：元宝 3~5、水滴 4~12、珍珠 40~120、花坊币/雇佣书 4~12、土壤 1~2 |
| `c_flowerGift` | 70 行，**全部带 `rchg`**（付费） |
| `c_pearl` | meta：`$dailyFree=[1003,2], $manyNum=100, $hireTime=7200, $freeShareId=10` |
| `c_storyMainChapter` | 149 章；reward 合计 元宝300 / 金币45000 / 加速卡900 / 花坊币870 / 雇佣书145 / 水滴750 |
| `c_draw` | 26 行；meta `$drawCost=[1,30]`（**元宝 30/抽**）、`$drawFirstCost=[1117,1]`、`$drawNum=[1,10]`、`$luckyMax=300`；**无每日免费次数字段** ⇒ `gs.draw.draw` 不应协议化 |
| `c_act` | 90 行，只有 `{name,id}`（无活动期字段） |
| `c_item` 常用 id（全部实查） | 1=元宝、2=经验、7=水滴、11=金币、**17=活跃度**、56=剧情星星、951/952/953=每日活跃礼包、954=随机药剂、955=随机肥料、956=随机土壤、957=随机培育材料、958=随机能量瓶、**1001=加速卡**、1002=花坊币、**1003=雇佣书**、1004=护身符、1008=VIP特权卡(1天)、**1024=一星卡包**、**1006=珍珠**、1107=集芳笺、1108=花史残页、1015=水晶花石、1101=纸蝶、1102=玉蝶、1223=日常宝箱、1340=建材 |

### 8.3 自动化侧（`work/`）

| 位置 | 内容 |
|---|---|
| `work/system/profile-store.mjs:29-74` | `DEFAULT_PROFILE_SETTINGS` 全部开关默认值（7 个视频开关、`claimLevelSysReward/claimRoadGrowReward` 默认 true、`claimLevelUpShareReward` 默认 false） |
| `work/mail-state.mjs:1-290` | 邮件状态判定模块（`MAIL_IFACES` / `resolveMailExpiryAt` / `decideSkip`），**`inspect-garden-dryrun.mjs` 0 引用** |
| `work/sign-state.mjs` + `work/sign-config.mjs` | 签到状态机与配置解析（2026-12-08 23:36 由同批子代理写入；`inspect-garden-dryrun.mjs` 仍 0 引用） |
| `work/daily-task-state.mjs:85-87,149-153` | `$boxes2` 读取与「没有第二个领取入口」注释 |
| `work/automation-game-contract.mjs` | 已登记接口（`benefitBox.draw`@116、`waterwheel.*`@87-88、`freeWater.recv`@85、`taskDly.*`@114-115、`taskMain.recv`@112、`roadGrow.*`@107-110、`pearlPlace.*`@95-96、`pearl.recvDailyFree`@90、`shopCultivate.refresh`@74、`orderFlower.recvOrderRwd`@46、`orderTeam.recvRwd`@65、`flowerRack.*`@71-72、`actCyclicStory.recvOrderRwd`@120） |
| `work/inspect-garden-dryrun.mjs:4409-14735` | 视频奖励 / 免费礼包 / 等级奖励的 env 开关与接线点 |

### 8.4 产物索引（可直接复核）

| 文件 | 内容 |
|---|---|
| `runtime/tmp/interface-line-inventory/master.txt` | **146 条全量清单**（ctrl/方法/RPC/入参/UI 绑定/work 命中） |
| `runtime/tmp/interface-line-inventory/full-inventory.md` | **146 条全量表**（含三态/丢失/广告/风险列） |
| `runtime/tmp/interface-line-inventory/appendix-ui.md` | **61 条 UI 点击绑定表** |
| `runtime/tmp/interface-line-inventory/appendix-table.md` | 131 条按 ctrl 归组的判定表 |
| `runtime/tmp/interface-line-inventory/supplementary.json` | **36 条非 recv 形态**入口（含 8 条付费 giftBuy） |
| `runtime/tmp/interface-line-inventory/judgement.json` | 三态/丢失/广告/风险人工判定映射（可逐条复核） |
| `runtime/tmp/interface-line-inventory/stat3.mjs` | 三态分布可复跑统计 |
| `runtime/tmp/interface-line-inventory/verify-owners.mjs` | 偏移→类名归属复核 |
| `runtime/tmp/interface-line-inventory/self-check3.mjs` | 本文全部 `类名@偏移` 自动比对（正文 55 处 0 不一致，已剔除 §10 勘误表） |
| `runtime/tmp/interface-line-inventory/classes.json` | 3,638 个类的边界索引 |
| `runtime/tmp/interface-line-inventory/class-rpc.json` | 876 个 RPC 调用点 → 类/方法归属 |
| `runtime/tmp/interface-line-inventory/classes-compact.txt` | 239 个含 RPC 的类的一行摘要 |
| `runtime/tmp/interface-line-inventory/tools.mjs` | 只读探针 CLI（cls/rpc/grep/callers/classes/table/slice） |
| `runtime/tmp/interface-line-inventory/BRIEF.md` | 判定口径与输出格式规范 |


### 8.5 IArg Schema 权威表（客户端 `mo.DS.setSingle` 声明，比方法体更可靠）

> 来源：`game.js` 里 `mo.DS.setSingle("G.GS.<Iface>Iface.IArg_<方法>", {...})` 的 schema 声明。**它是服务端参数的权威定义**，比从 `request2` 调用处反推更可靠——方法体里可能有可选参数被省略。提取脚本：`runtime/tmp/interface-line-inventory/task-growth-deep/iarg.txt`（26 条，可直接核对）。

```text
- G.GS.TaskSysIface.IArg_OneKey @7945135  =>  .setSingle("G.GS.TaskSysIface.IArg_OneKey",{classify:0,grpId:1})
- G.GS.TaskSysIface.IArg_Recv @7945077  =>  .setSingle("G.GS.TaskSysIface.IArg_Recv",{taskId:0})
- G.GS.TaskSysIface.IArg_GiftBuy @7945277  =>  .setSingle("G.GS.TaskSysIface.IArg_GiftBuy",{giftId:0})
- G.GS.TaskInvIface.IArg_OneKey @7944970  =>  .setSingle("G.GS.TaskInvIface.IArg_OneKey",{id:0})
- G.GS.TaskInvIface.IArg_recv @7944908  =>  .setSingle("G.GS.TaskInvIface.IArg_recv",{id:0,isPro:1})
- G.GS.TaskAchIface.IArg_recv @7944742  =>  .setSingle("G.GS.TaskAchIface.IArg_recv",{id:0})
- G.GS.taskWeekIface.IArg_recv @8061478  =>  .setSingle("G.GS.taskWeekIface.IArg_recv",{id:0})
- G.GS.roadGrowIface.IArg_recv @8059857  =>  .setSingle("G.GS.roadGrowIface.IArg_recv",{id:0})
- G.GS.roadGrowIface.IArg_recvBox @8059912  =>  .setSingle("G.GS.roadGrowIface.IArg_recvBox",{idx:0})
- G.GS.collectRwdIface.IArg_recv @8040269  =>  .setSingle("G.GS.collectRwdIface.IArg_recv",{type:0})
- G.GS.collectRwdIface.IArg_recvArtCreateRwd @8040328  =>  .setSingle("G.GS.collectRwdIface.IArg_recvArtCreateRwd",{flowerArtId:0})
- G.GS.decorateIface.IArg_recv @8041590  =>  .setSingle("G.GS.decorateIface.IArg_recv",{lvl:0})
- G.GS.battlePassIface.IArg_recv @7945409  =>  .setSingle("G.GS.battlePassIface.IArg_recv",{bid:0,rwdType:1,lvl:2})
- G.GS.battlePassIface.IArg_recvAll @7945483  =>  .setSingle("G.GS.battlePassIface.IArg_recvAll",{bid:0})
- G.GS.flowerElvesPlaceIface.IArg_recv @8043958  =>  .setSingle("G.GS.flowerElvesPlaceIface.IArg_recv",{placeId:0})
- G.GS.flowerElvesPlaceIface.IArg_recvAllReward @8044026  =>  .setSingle("G.GS.flowerElvesPlaceIface.IArg_recvAllReward",{})
- G.GS.flowerElvesBookDrawIface.IArg_draw @8043172  =>  .setSingle("G.GS.flowerElvesBookDrawIface.IArg_draw",{periodId:0,gridPos:1})
- G.GS.storyMainIface.IArg_enter @8061371  =>  .setSingle("G.GS.storyMainIface.IArg_enter",{})
- G.GS.storyMainIface.IArg_unlock @8061424  =>  .setSingle("G.GS.storyMainIface.IArg_unlock",{})
- G.GS.npcIface.IArg_recvStoryRwd @8053916  =>  .setSingle("G.GS.npcIface.IArg_recvStoryRwd",{npcId:0,storyId:1})
- G.GS.flowerElvesPassIface.IArg_recv @8043388  =>  .setSingle("G.GS.flowerElvesPassIface.IArg_recv",{bid:0,rwdType:"1:CONST.FLOWER_PASS.RWD_TYPE",lvl:2})
- G.GS.flowerElvesPassIface.IArg_recvOneKey @8043496  =>  .setSingle("G.GS.flowerElvesPassIface.IArg_recvOneKey",{bid:0})
- G.GS.flowerElvesPassIface.IArg_enter @8043329  =>  .setSingle("G.GS.flowerElvesPassIface.IArg_enter",{})
- G.GS.TaskDlyIface.IArg_recv @7944796  =>  .setSingle("G.GS.TaskDlyIface.IArg_recv",{id:0})
- G.GS.TaskMainIface.IArg_recv @7945026  =>  .setSingle("G.GS.TaskMainIface.IArg_recv",{})
- G.GS.flowerElvesPassIface.IArg_refreshTask @8043641  =>  .setSingle("G.GS.flowerElvesPassIface.IArg_refreshTask",{bid:0})
- G.GS.pearlPlaceIface.IArg_recvOneKey @8056365  =>  .setSingle("G.GS.pearlPlaceIface.IArg_recvOneKey",{})
```

**同批产出的经验影响核查**（`runtime/tmp/interface-line-inventory/task-growth-deep/exp-check.txt`）：

```text
- c_task_sys rows=174 expInRewards={"rewards":11489}
sample rewards sets: ["[[1,5],[2,1]]","[[1,5],[2,2]]","[[1,5],[2,3]]","[[1,5],[2,4]]","[[1,5],[2,5]]","[[1,5],[2,6]]","[[1,5],[2,7]]","[[1,5],[2,8]]"]
classifies: [1,2,null]
addExpc sample: [10,20,30]

- c_task_inv rows=37 exp={}
keys: ["type","value","rewards_pro","deduct","id","$classifications","$rchgIds"]

- c_flowerCollect exp={}
keys: ["type","lvl","name","exp","id","rewards","getWays"]

- c_battlePass exp={}
times: [1,null] rows=141

- c_flowerElvesPass exp={}
times: [1,2,3,4,5,6,7,8,9,10,11,12,null] rows=481

- c_task_roadGrow exp={}
keys: ["label","type","desc","value","rewards","score","idx","jumpTo","jumpQuick","id","param","hisRecord","jumpStep","$classifications","$refreshTime","$grade","$gradeReward","$labelMax"]

- c_task_week exp={}

- c_task_ach exp={}

- c_storyMainChapter exp={}
keys: ["name","sectionId","reward","id","$max","$starMax"]
```

**结论**：`c_task_ach` / `c_task_week` / `c_task_inv` / `c_task_roadGrow` / `c_storyMainChapter` / `c_flowerCollect` 的奖励列表**都不含道具 id 2（经验）**，只有 `c_task_sys` 的 173 行含 `[2,n]`（n=1~8）⇒ **除 `gs.taskSys.recv` / `recvOneKey` 外，其余任务类领取接口都不产生经验，不受经验保护闸拦截**。这是重要简化：P2 批次（周活跃+成就+邀请+成长宝箱）可以直接做，不必改经验白名单。

---

## 9. 只读声明

本次为**只读侦察**：未修改 `work/` 任何业务代码，未执行 git 写操作，未访问 43722 控制台，未让任何账号执行 once，未发送任何游戏请求，未连接任何账号。
所有写入仅限 `docs/specs/2026-12-08-interface-line-inventory/` 与 `runtime/tmp/interface-line-inventory/`。

---

## 10. 勘误（自查发现的偏移/类名修正）

本次盘点用 `,__reflect(...)` 作为类结束标记切类。第一轮脚本用「reflectStart 大于偏移的第一个类」归属（**错**），第二轮改为 `start <= off < end` 二分（**对**）。以下条目已按正确归属修正，若别处看到旧值以此为准：

| 旧（错） | 新（对） | 说明 |
|---|---|---|
| `PWaterWheelDlg@2082660` | `PWaterWheelAdDlg._tap_btn_get@2082660` | 2082660 落在 `PWaterWheelAdDlg[2081944,2083535]`；`PWaterWheelDlg` 只有 `[2081018,2081902]` |
| `PTaskRwdDlg._tap_btn_get@2797045` | `PTaskCell._tap_btn_get@2797004` / `@2797120` | 2797045 落在 `PTaskCell[2795893,2797857]`；`PTaskRwdDlg` 只有 `[2794869,2795854]` 且无 `_tap_btn` |
| `PTaskCell@2795854` | `PTaskRwdDlg` 的结束点（不含领取方法） | 2795854 是边界 |
| `PActDragonDrawUI.recv@4102725` | `PActDragonDrawProgress` 内的调用 | 4102725 落在 `PActDragonDrawProgress` |
| `PFmlShareCell@2852201` | `PFmlShareCell_my@2852201` | 类名带 `_my` 后缀 |
| `PRoadGrowPanel` → recv | `PRoadGrowTaskIR._tap_btn_get@4162618` | `PRoadGrowPanel` 本身没有领取方法 |
| `PFlowerElvesDrawCell@1416093` | `PFlowerElvesDrawOpenDlg._openBox@1416093` | 落在 `PFlowerElvesDrawOpenDlg[1413918,1416196]` |
| `PActYzCallTipDlg@4216075` / `PRedpacketRwdCell@4207059` | `PActJyCallPanel._dailyRecv@4216075` / `PActYzCallPanel._dailyRecv@4207059` | 分别落在 `PActJyCallPanel[4211714,4221482]` 与 `PActYzCallPanel[4204448,4210807]` |
| `_tap_btn_draw@2089969`（未标类） | `PPearlCollectionDlg._tap_btn_draw@2089969` | 落在 `PPearlCollectionDlg[2083535,2091919]` |
| `PFirstRchgPanel@2390959` | `PRchgSumPanel@2390959`（首充/累充面板） | 落在 `PRchgSumPanel[2386188,2392639]` |

**全量自检**：`runtime/tmp/interface-line-inventory/self-check3.mjs` 自动抽出正文所有 `类名@偏移` 逐条比对归属，**当前 55 处 0 不一致**（已排除本节勘误表里的「旧值」）。

---

## 11. 与其他 spec 的关系（不重复、只补位）

| 已有 spec | 它覆盖的 | 本文补的 |
|---|---|---|
| `docs/specs/2026-12-08-level-paid-reward/spec.md` | 升级弹窗 `c_share[4]`、`c_task_sys_lvl`、`c_task_roadGrow` 等级节点 | 本文标为 L2（永久丢失）与 #23，不重复论证；补了 9905 实机「历史等级不发奖」的外部证据位置 |
| `docs/specs/2026-12-08-default-skip-audit/spec.md` | 「默认丢弃/跳过/拒绝」的 41 条（含 7 个看视频开关） | 本文补「**根本没写代码**」的 128 条（那 41 条是代码已存在但不跑） |
| `docs/specs/2026-12-08-video-reward-audit/spec.md` | `c_share` 全 54 行与看视频入口 | 本文复用其结论，统一标「涉广告=是」 |
| `docs/specs/2026-12-08-activity-lifecycle/spec.md` | 活动生命周期 | 本文 §2.8 补活动批次与阶段的本机判定机制（`getPhase`） |

---

## 12. 子代理产出索引

| 子代理 | 目录 | 主题 |
|---|---|---|
| `interface-line-inventory`（本代理） | `runtime/tmp/interface-line-inventory/` | 全量类/RPC 索引、146 条清单、61 条 UI 绑定、三态与风险判定、本 spec |
| `interface-line-inventory/act-panels` | `runtime/tmp/interface-line-inventory/act-panels/` | 47 个活动 ctrl 的 _ifaceName / _cfgName / 入参与协议可领性 |
| `interface-line-inventory/task-growth-deep` | `runtime/tmp/interface-line-inventory/task-growth-deep/` | 任务/成长/图鉴/战令的幂等字段、入参推导、经验影响 |
| `interface-line-inventory/shop-social-daily` | `runtime/tmp/interface-line-inventory/shop-social-daily/` | 商城免费档 / 社交 / 每日免费的免费 vs 付费边界 |

> 子代理报告以各自目录下 `report.md` 为准。

## 13. 类目 C（商城/社交/每日免费）深挖结论 —— 已回收

> 来源：子代理 `shop-social-daily`，完整报告 `runtime/tmp/interface-line-inventory/shop-social-daily/report.md`（122 行）。以下为可直接采信的硬结论，**其中 3 条修正/细化了本文前面的说法**。

### 13.1 真免费档只有 3 条

| 入口 | 接口 | 关键证据 |
|---|---|---|
| 材料商店每日 3 次免费刷新 | `gs.shopCultivate.refresh {}` | `c_shop_cultivate.$frTimes=3`；计费公式 `e<3?0 : e<7?2^(e-3) : min(4e-16,20)`（`BaseCtrl` 静态 @7873034）⇒ 第 1~3 次 0 元宝 |
| 免费元宝礼包 | **`gs.usr.share {shareId:8, ext:{opType:1, id:shopId}}`，不走 buy** | 面板 `PShopGiftBagCell_Ad._tap_btn_ad@2589311`；`_initList` 只要 `shopTmp.shareId` 就渲染广告 cell |
| 场景随机 NPC | `gs.randomEvent.doAffair {eventId}` | `c_randomEvent.$refreshTime=[9,14,20]`、`$eventMax=2` ⇒ **每日最多 6 次** |

### 13.2 修正：材料商店「剩余免费次数」字段

- **`shopCultivateTot` 不存在**（全库 grep total=0）。真实字段是 **`sync.shopCultivate.mrCount`**（`G.IShopCultivate` 字段 4 @7969110；同步包注册 `shopCultivate:"113:IShopCultivate"` @7935917；`ShopCultivateCtrl._onSyncData@8423458`）。
- 语义：**`mrCount` = 已手动刷新次数**，剩余免费 = `$frTimes(3) − mrCount`（客户端原式 @2602353、@2316838）。
- **`work/material-shop-state.mjs` 已经读了**（`getRefreshStatus` :356-376、`getMaterialShopMidnightRefreshPlan` :108-148，计费公式与客户端一致）。**缺口**：未读 `lResetTime` / `lmrTime`，跨天归零完全依赖服务端；`$frResults/$nrResults` 读入未使用。

### 13.3 修正：`gs.rwd.recv` 的幂等字段与 type 全景

- **`rwdTot` 全库 0 命中**（本文 §2.7 里写的 `rwdTot` 是错的），幂等字段实为 **`IRwd.status`**。
- `recv` 实际只出现 **type = 2 / 5 / 6 / 7 / 8**；`getStatus` 出现 2/5/6/7/8/**59/101/111**。
- `c_rwd` **没有 59 与 111 的行**（`getStatus(111)` 恒 0）；**101 带 `mail=701`** ⇒ 走邮件。

### 13.4 修正：`reserve.checkRwd` 已被邮件线覆盖

`c_reserve.mail = 511~515` 正好等于 `c_rwd#511~515`，**全部带 `mail` 字段** ⇒ 预约奖励最终落到邮件，`gs.reserve.checkRwd` **不必单独实现**（P0 邮件线吃掉）。且该接口**服务端推 `reserve_refresh` 事件触发，客户端无 UI 按钮**。

### 13.5 商城 `gs.shop.buy` 的货币分布（细化风险）

| 表 | 行数 | 货币 | 可协议化 |
|---|---|---|---|
| `c_shop_item_1` | 19 | 纸蝶 / 玉蝶（抽奖副产物） | ✅ |
| `c_shop_item_4` | 49 | 其中 **4 行 `rchgId` = 真付费** | ⚠️ 需逐行排除 |
| `c_shop_item_5` | 73 | **71 行元宝** | ⚠️ 花稀缺货币 |
| `c_shop_item_6` | 107 | **106 行花坊币** | ✅ |
| `c_shop_item_8` | 40 | **33 行喵币** | ✅ |
| `c_shop_item_9` | 5 | **3 行元宝** | ⚠️ |
| `c_shop_item_16` | 80 | **79 行绸缎** | ✅ |
| `c_shop_cultivate` | 64 | **63 行纯金币**（2500~16000） | ✅ |

### 13.6 社交入口「需真人」判定（全部确认不可自给自足）

| 入口 | 需真人 | 依据 |
|---|---|---|
| `gs.frdShare.recvSelfRwd {idx}` | **是，≥1 人** | `giftList` + `recvUidMap{idx:uid}`；`$$unselectable:_isRecvSelf` @5305517 |
| `gs.frdShare.recvShareRwd {weekId,inviterUid,idx}` | **是** | 参数全取自服务端下发的 `IFrdShareInviter`，无邀请实体则不存在 |
| `gs.frdShare.recvBoxRwd {idx}` | **是** | `getBoxRwdList` 用 `beRecvCnt` 达 `c_frdSharePrefix` 行 id 2/3/4 |
| `gs.fmlFlowerShare.take / recvRwd` | **是** | 需公会成员挂花展 / 被偷 |
| `gs.frdExt.buyStealCnt {frdUid,buyCnt}` | **是** | 消耗友情币 1305（好友摘花赠予） |
| `gs.fml.recvBox` / `gs.fml.bld` / `gs.fmlForest.collectEnergy` | 只需公会（非真人） | `IFmlMb.boxes` / `bldCountMap` / `energyMap` |

> **PC 端硬限制**：`sdk.isEnabled("invite")` 为 false，`PFrdShareDlg._tap_btn_share@5306627` 直接弹「请前往抖音小游戏端进行分享」⇒ **连分享链都发不出**；直接构造 `recvShareRwd` 等于伪造邀请关系，**风险=高**。

### 13.7 渠道奖励 4 件套：PC 端确定不可用

`gs.channelRwd.*` 4 个方法在客户端**只有定义、0 处调用**；`Red_sidebar.logic_sidebar@843039` 与 `Red_addDesktop.logic_addDesktop@843147` **无条件返回 false**；且 `isTtPc()` / `isZfbPc()` 显式排除 PC。`recvLoginRwd` 的 `day` 来源**未找到**。

> ⚠️ **对本文 §2.1 #5/#6 的澄清**：`PAddSideBarPanel._tap_btn_recv@4586990` 实际调的是 `signCtrl.sign(null)`、`PAddDesktopPanel._tap_btn_recv@4585457` 调的是 `signCtrl.sign_seven(day)` —— **它们不是 channelRwd，而是签到接口的渠道变体**。所以「侧边栏首签 / 桌面奖励」这条奖励**走的是 `gs.sign.*`，不是 `gs.channelRwd.*`**（本文原本就是这样归类的，此处补充证据链以免混淆）。

### 13.8 `c_frdSharePrefix` 的分配在服务端

- 3 行 data 全是水滴；meta `$rwd` 16 组（含**珍珠 200 / 500**）在客户端 **0 引用** ⇒ 分配规则由服务端决定，客户端只负责展示。

---

## 14. 类目 B / A 深挖结论回收（task-growth-deep + act-panels）

> 来源：`runtime/tmp/interface-line-inventory/task-growth-deep/report.md`（151 行）与 `runtime/tmp/interface-line-inventory/act-panels/report.md`（136 行）。下列结论**直接可采信**，并**修正了本文前文的 4 处判断**。

### 14.1 任务/成长类的幂等字段与经验影响（类目 B，16 条接口）

| 接口 | 幂等字段（同步包） | 证据 | 带经验？ |
|---|---|---|---|
| `gs.taskWeek.recv {id}` | `taskTot.week.recvMap` | RPC@8379757 / sync@8379637 | ❌ |
| `gs.taskAch.recv/recvOneKey {id}` | `taskTot.ach.recvMap`（**已领档计数，不是 id 集合**） | @8257458/@8257542/@8256579 | ❌ |
| `gs.taskInv.recv/recvOneKey {id,isPro}` | `taskTot.inv.recvMap` / `recvMap_pro`（**双账本**） | @8259489/@8259585 | ❌ |
| `gs.taskSys.recvOneKey {classify,grpId}` | `taskTot.sysMap[classify].recvMap` | @8263347 / TaskSysMgr@8264042 | ✅ **11489 经验**（`c_task_sys.rewards` 含道具 2） |
| `gs.roadGrow.recvBox {idx}` | `roadGrow.gradeRecord`（已领下标） | @8320857 | ❌ |
| `gs.collectRwd.recv {type}` | `collectRwdTot.rwdMap{type}.recvIds` | @8315758 / Red_album@396550 | ❌ |
| `gs.decorate.recv {lvl}` | `decorateTot.decorateUsr.rcvLvlList` | @8595605 | ❌ |
| `gs.battlePass.recv/recvAll {bid}` | `battlePassTot.reward.free` / `.pay` | @8264407/@8264486 | ❌ |
| `gs.flowerElvesPlace.recv/recvAllReward` | **无**（`elvesId` 清 0 即幂等） | @8437929/@8439384 | ❌ |
| `gs.storyMain.*` | **无已领字段**（`IStoryMain` 只有 chapter/sectionIdx） | @8405873/@8405950 | ❌ |

**关键结论（对 §6 成本估算的重要修正）**：
- **只有 `gs.taskSys.*` 需要进经验保护闸**（累加 11489 经验）；其余 15 条任务/成长接口**逐表核验不含道具 2** ⇒ **P2 批次不需要改经验白名单**，成本从原估 ~610 行降到 ~450 行。
- **前置 enter 几乎不需要**：16 条里**只有 `gs.npc.recvStoryRwd` 需要**（先 `npc.enter`@8406506 → `npc.watchStory`@8406876）；`battlePass` **客户端根本没有 enter 接口**。

**3 个风险点（写进实现约束）**：
1. **禁用 `gs.battlePass.recvAll{bid}`**：它**不带 `rwdType`**，免费 `reward.free` 与付费 `reward.pay` 是两个数组，付费解锁看 `d.orderId`(@8265776) ⇒ **只逐档 `recv` 且限定免费**。同族 `gs.flowerElvesPass.recvOneKey{bid}` 同理（free/pay/addPay 三档）。
2. **`gs.roadGrow.recvBox` 的 `idx` 必须用 `c_task_roadGrow.$grade` 的下标 0..3**，不是值 10/25/60/100。
3. **`gs.taskInv.recv` 的 `isPro` 传错会记错账本**（`recvMap` vs `recvMap_pro`）。

**关键否定结论**：`c_storyMainChapter.reward` 全库 12 处引用、**0 处读取** ⇒ 主线章节奖励**没有领取接口**（`storyMain.enter/unlock` 都只传 `{}`，`unlock` 是扣 item 56 的消费）。`gs.collectRwd.recvArtCreateRwd` 是**死接口**（全库仅定义处 1 处命中）。`gs.flowerElvesBookDraw.draw` / `gs.storyMain.unlock` 是**消费**不是领奖。

### 14.2 活动面板的 batchId 与活动期（类目 A，修正 §2.8）

| 项 | 本文 §2.8 原说法 | 深挖后的准确说法 |
|---|---|---|
| batchId 来源 | 「来自同步包 `actTot`」 | ✅ 正确，并补上 schema：`G.IActTot`@7923916 `{map:{[batchId]:IActInfo}, tmpMap, taskRcdMap, shopRcdMap, rankMap, officialsGrpScoreMap}`；`IActInfo`@7922618 含 `batchId/tmpId/tmpType/bms/ems/duration_after/score/boxes/ext`。**不需要先 enter**。实测证据：`runtime/status/2088452519744405/garden-status.json` 里 `cyclicStory` 有 `batchId:475, tmpId:40030008, phase:2, bms/ems` |
| 活动期来源 | 「`c_actOfficials.$openTime` 这类 meta」 | ⚠️ **需要修正**：全表扫描 `c_act*`（270 表）**没有任何 startTime/endTime**；唯一时间型是 `c_actOfficials.$openTime=[[0,0],[24,0]]`（全天）。**截止时间只能来自同步包 `bms/ems`**，算法 `ActCtrl.getPhase@8200682`：`now<bms→0` / `<ems→2` / `<ems+after→3` / `else 4` |
| 「配置里有明确 time 字段的活动」 | 本文未下结论 | **= 0 个**。但「能用 `bms/ems` 算截止」= **全部** |

**可纯协议领的活动 = 17 组**（batchId 从 `actTot.map` 取、无 enter 前置）。**不可/不建议**：`actOfficials`（见下）、`actDraw` 系列（消耗型，高风险）、`actFlowerBattle` / `actJiuSeLu` / `actCardCollect`（**需先 enter**）。

**收益量化（配置实值）**：

| 活动 | 奖励 | 表/字段 |
|---|---|---|
| 花笺集芳 | 集芳笺 1107 ×1/任务 | `c_actCyclicNote.reward` |
| 莳花纪闻 | 花史残页 1108 ×8~12 | `c_actCyclicStory.items` |
| 碎玉成瓶 | 瓷韵碎片 1109 | — |
| 百花成蜜 | 花蜜 1103 | `c_actHoney` |
| 助力家业 | 助力卡 1041 ×3/日 | `$dailyGetItem` |
| 为紫打call | 荧光棒 1034 ×3 + 紫米币 1118 ×100 | 活动 meta |
| 折纸寄思 | 灵龙玉 1309 ×1 | `c_actPaper.$allTaskRwd` |
| 卡册 | 花坊币1002×50 / 水滴7×60 / 土壤957×10 / 金币11×10000 / 加速卡1001×50 | `c_deckBook.reward` |
| 红包雨 / 公会红包 | 金币 ×8800 / 18800 / 38800 | `c_redEnvelope` |
| 活动官档 | **元宝 100~1000 ×10 档** + 金币 1e4~1e6 | `c_actOfficials` |

**活动类「永久丢失」5 条**：公会红包（`pick` 过期不可补）、红包雨、助力家业、为紫打call、妈妈来电（后 4 条为**当日型**，`tdyCount`/`drTime` 按天刷）⇒ 补进 §3 的 L10 子项。

**⚠️ 重要修正：`actOfficials` 当前版本不可领**。`ActOfficialsCtrl._actCtrlMap` 由 `getActTypeClassify(3)` 构建（= `c_act` 里 `classify` 含 3 的行），而 `c_act` 88 个有效 id 的 classify **只有 `[6]`（7 行）/ `[5]`（1 行），`classify:[3]` 行数 = 0**；UI 侧 `PActOfficials*` 与 `actOfficialsCtrl` 全库 **0 命中**。⇒ 本文 §5.1 Top7 里「含元宝 100~1000 ×20 档」的收益**当前版本取不到**，实施时应先做**其他 17 组**。

### 14.3 活动类 Top3 建议（覆盖本文 §5.1 Top7 的执行顺序）

| 序 | 活动 | 理由 |
|---|---|---|
| 1 | `JyCall` / `YzCall` / `MamaCall` 的 `dailyRecv {batchId}` | 入参最简（只有 batchId）+ **当日型会丢** |
| 2 | 花笺集芳 + 莳花纪闻 | 代码已实现，仅默认关（`autoHandleCyclicNote` / `autoSubmitCyclicStoryOrders`），**改默认值即可** |
| 3 | 碎玉成瓶 + 百花成蜜 | 与已实现的活动**完全同父类模式**（`ActBaseCtrl.recv {batchId,idx}`），复制约 20 行/个 |

**唯一不需要活动期也能领的**：`gs.actCardCollect.openCardPack {cardPackId,num}`（唯一不带 `batchId` 的活动接口）。

### 14.4 类目 A/B 的未验证项（合并）

1. `CONST.FLOWER_PASS.RWD_TYPE` 枚举值未找到定义。
2. `c_decorateProsperityLv.reward` 列未解出（该表只有 1 档，与「100 点」说法不符）。
3. `c_npc` 解码 **0 行** ⇒ `gs.npc.recvStoryRwd` 的奖励无法核对。
4. `c_task_inv.deduct` 语义未明。
5. `taskAch.recvMap` 计数语义是否接受越档 id 未知。
6. `battlePass.recvAll` 服务端是否校验 `orderId` 未知（**因此按最坏情况禁用**）。
7. `storyMain.unlock` 是否顺带发章节奖励未知。
8. `collectRwd.recv` 是一次发 1 档还是补全全部未知。
9. `actOfficials` 是否真无活动：只证明了 `c_act` 无 `classify=3` 行 + UI 无类，**未抓服务端数据**。
10. 未抓真实 `lazySync` 原始包（结构来自 DS schema + 已跑通 work 代码 + `garden-status.json` 实测值）。
11. 服务端 phase 校验强度未知（只读到客户端 UI 前置，如 JyCall 的 `drTime` 是纯客户端判断）。
12. `actDoubleEleven26`：`c_actDoubleEleven26` 表 0 行、`recvFrame` UI 触发点 0 命中。
13. `actSpring*` / `actChristmas*` / `actHalloween*` / `actIP*` / `actAnniv*`（tmpType 5301-5314 / 9101-9110 / 5502-5514）**不在 `c_act` 表**，只做到「类-方法-入参」层。
14. `actMerge2` 只区分了领取类接口，未逐个核对 UI 触发点。
