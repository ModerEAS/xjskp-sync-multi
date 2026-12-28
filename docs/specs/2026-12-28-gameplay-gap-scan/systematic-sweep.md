# 2026-12-28 玩法缺口系统化扫面（只读，gameplay-gap-scout）

- 日期：2026-12-28（Asia/Shanghai）；归属：`tree-4d8edd577e4b1db5`；任务/子任务编号未由父级提供。
- 已读手册：`AGENTS.md`、`docs/guides/workflow.md`、`docs/guides/automation.md`、`docs/guides/safety.md`、`docs/guides/code-gates.md`。
- 性质：严格只读的静态调查。未登录、未联网、未开浏览器、未启停控制台、未发任何游戏请求、未改业务代码/默认开关/账本/日志、未执行 Git 写操作；只新增本篇脱敏报告。
- 引用口径：`work/g-data.f950a.text` 是单行加密配置，无法按行引用，用「表#id / 字段」定位；`work/game-pkg-latest/tar/game.js` 是单行压缩文件，用字符偏移 `@数字` 定位；文档用 `路径:行`。

## 0. 先看：基线、数据闸门与已覆盖范围

### 0.1 版本与文件

- 最新声明版本：`work/latest-game-info.json` 的 `data.appVersion=541.0.24`；`docs/specs/2026-12-28-daily-inspection/report.md:11-13` 记 541.0.24、game.js sha256 前 8 位 `2d0f2e19`（12,084,649 字节）、数据 `f950a`、资源 `aabc9`。
- 实读：`work/game-pkg-latest/tar/game.js` 12,084,649 字节；`work/g-data.f950a.text` 解出 369 张配置表；`work/resources-config-aabc9.json` 有 20,668 个 `paths` 项（`uuids` 20,669）。
- **重要数据闸门（未解决）**：2026-12-28 约 21:0x 读 `runtime/status/game-data-active.json`，`activeDataVersion=7eb77`、`activeDataSourceCodeVersion=522.0.8`、`activatedAt=2026-12-08T17:41:21.086Z`（mtime 同刻），与每日巡检“19:07 后 active 数据 f950a”的表述冲突（`docs/specs/2026-12-28-daily-inspection/report.md` §8）。本报告只把 f950a 当「最新可解包配置」，**不宣称它是当前生效指针**；请主线先只读复核这条，再谈实机。
- 最新登录快照只有 `runtime/tmp/daily-20261225/pass-snapshot.json`（`capturedAt=2026-12-24T17:12:15.697Z`，即 12-25 01:12 CST）；12-28 巡检明确没有做登录快照（`report.md:38`，原因为测试号正在运行循环）。所以下文所有“当前可领”都只能写**未知**，不能用 12-25 快照冒充今天。
- 12-25 快照：`actTot.tmpMap` 33 个实例；只有 `actTot`、`flowerPassTot`、`flowerElvesTot` 三个业务账本被保存。`flowerPassTot=null`；`flowerElvesTot.placeMap` 只有 1/2 两个位且 `elvesId=0/elvesNum=0/dispEndTime=null`（空位）；`flowerElvesTot` 无 `passMap`。
- 账号状态：12-23 纪要写测试号主线 490001/49、等级 15（`resource-atlas.md:29-30`）；**最新只读状态（`runtime/status/<测试号>/garden-status.json`，2026-12-28 21:16 CST；用 12-25 快照 accountLabel 与状态目录布尔匹配确认归属）为等级 20、mainTasks.taskId 520001/taskIndex 52**；21:16 的 `cyclicNote.score=0`、`pendingReceiveActions=[]`。**另有等级 40/主线 4260001 的另一个账号状态，不是测试号**；同目录 `activity-free-sweep.md` §1 引用的 20:33 状态即后者，其“已过 680001 门槛”等结论不能套到测试号（测试号 520001 < 590001/680001）。下文按测试号等级 20/主线 520001 判断。

### 0.2 当前自动化实际入口（避免重复数已做项）

- `work/automation-settings-defaults.mjs:25-115` 的 `DEFAULT_PROFILE_SETTINGS` 共 38 键。**默认开**的领取包括：每日签到/累计签到（`claimDailySignReward`、`claimSignGradeReward`）、福利宝箱、每日任务、周活跃、图鉴三线、成长之路宝箱、邮件、为紫打call、升级分享、花艺首次分享、培育成功分享、4 类商城/视频分享、`claimLevelUpShareReward` 等；**默认关**：`claimLevelSysReward=false`、`claimRoadGrowReward=false` 等（部分已由 `AUTO_ONLY` 单次门验证过）。
- `work/automation-game-contract.mjs` 登记的接口共 94 个（按域分：garden 8、daily-task 3、sign 6、task-week 1、collection 1、achievement 1、mail 7、waterwheel 3、pearl 7、flower-rack 4、level-reward 3、orderFlower/orderCustomer 等）。已有域名：签到、花艺三线、花笺、莳花、为紫、周活跃、成长之路、成就 **只有单次门**。
- 常规循环不要想当然覆盖所有合同接口：`work/inspect-garden-dryrun.mjs:2150-2151` 的 `achievementScanRoute/achievementClaimRoute` 仅在 `AUTO_ONLY` 下启用；`work/automation-settings-readers.mjs:621-661` 明确 `achievement-scan`/`achievement-claim` 必须 `ACTION=auto-loop` 且 `MAX_CYCLES=1`。普通循环没有成就自动扫描/领取。
- 12-25 快照的 33 个在期活动里，有已接入的「为紫打call」（5801）；「花笺集芳」（4002）只接了任务轨 `enter/recvTaskRwd`，**进度档 `gs.actCyclicNote.recv` 未接**（见 §1 第 4 项）；其余是抽奖/付费/小游戏、花灵/密令/圣诞等被 `c_open` 锁、或下一期未开始。测试号 21:16 的 `cyclicNote.score=0`（<60），花笺进度档当前也没有资格。**没有发现另一个「现在纯领、未实现」的 12-25 在期活动**；且 12-25 快照不覆盖 12-28 当前在期列表。
- 域的详情（种植/花艺/培育/成长 vs 升级/水车）另有同目录 `farm-growth-sweep.md` 与 `upgrade-waterwheel-gaps.md`；本篇不再重复展开。

### 0.3 动态加载 / 图片线索（是线索，不是已证规则）

- `work/game-pkg-latest/tar/modules.json` 的 `main` 列出 `assets/act/index.b4e13.js`、`assets/actAnniv/index.1d5e4.js`、`assets/actBigHeart/index.e53a6.js`、`assets/actDunHuang/index.895ed.js`、`assets/actIP/index.1c270.js`、`assets/actLightSpeakers/index.40721.js`、`assets/actValentines/index.8626e.js`、`assets/actDraw/index.36acb.js`、`assets/draw/index.2b2c1.js`、`assets/fml/index.3c8dd.js`、`assets/welfare/index.22ff3.js`、`assets/zoo/index.559f7.js` 等；但 `work/game-pkg-latest/tar/assets/` 下实际只有 `raw/native/...wasm`，**这些 bundle 的 JS 不在本地包内**，所以主 `game.js` 里搜不到活动实现不能证明不存在。
- `work/game-pkg-latest/tar/src/settings.69204.json` 的 `assets.projectBundles` 列出 `act,actAnniv,actBigHeart,actDunHuang,actIP,actLightSpeakers,actValentines,draw,dy_2001..2005,fml,miniGame_com,miniGame_wx,npc,npcTrade,sdk,welfare,zoo,actDraw,bl,sys,tt,wx,zfb,debug,spine`；同处 `remoteBundles=[]`、`server=""`。**主 game.js 里仍有 `assetManager`（54 次）、`remoteBundles`（6 次）、`loadBundle`（16 次）、`remoteServerAddress`（6 次）**，是引擎层的远端加载能力；但本包未启用远端列表，也没有打包活动 bundle。
- `work/resources-config-aabc9.json` 只有资源路径清单，无像素；20,668 条中例如 `mo/zh/ui/ui_act_christmasbell26` 等 9 条 `christmasbell26`、`mo/zh/ui/ui_act_christmas26` 等 10 条 `christmas26`、`mo/zh/ui/ui_flowerpass`/`ui_flowerpass2`/`ui_flowerelves*`（443 条）/`ui_flowergift`/`ui_flowerrack`/`ui_benefitbox`；这些只能当人工看图的入口线索。
- `game.js` 的 bundle 解析把 `wgts/actLightSpeakers/`、`wgts/actBigHeart/`、`wgts/actValentines/` 等分配至对应 bundle；`game.js@6891412` 附近可见 `actTmpType:7901/7902/7903` → `actLightSpeakers`；`@5478221` 附近 `6901-6903` → `actBigHeart`；`@9439605` 附近 `actValentines` 匹配 `actGirlsDay/actWhiteValentine/actWhiteDay26`。`c_jump` 的 `layerName` 以 `welfare/` 开头的 3 条是 211 花游太空、257 花开有券、282 花之舞联动。上述 7901-7903/6901-6903/圣诞等不在当前可领范围（见 §2 排除）；**这些名称只是资源名/模块名对应，不证明有奖励按钮**。
- 读资源名没有找到「未见面但能证明的领取」。仍请人工在拿到完整 bundle/图集后重点看：`welfare`、`zoo`、`actValentines`、`actAnniv` 与 `ui_flowerpass*` 这些只有名字的包；在此之前它们归「未证实」，不能写「不存在」。

## 1. 候选（按 确认遗漏且低风险高价值 → 待核实 排序）

> 证据级别：配置=规则存在，不等于今天已领/可领；旧快照=当时状态；**所有金额都是配置聚合或理论上限，不是实收**。没有当前登录账本时一律写「未知」。

### 1. 七日登录（`gs.sign.sign_seven {day}`）— 优先只读核实，疑似规则门已满足

- 配置/接口：`c_sign#1..7.rewards_seven`（7 档，每档 5 条奖励）；meta `$sevenDayOpen=270001`；`c_mainIcon#3002` 有 `menuId=signSeven`、`openId=sys_loginSeven`、`layerName=welfare/signSeven/SignSevenPanel`。`c_open#sys_loginSeven` 的 `cnd=[['$mainTask','260001']]`、无 closed、无 lvl 门槛。`game.js@1742037` 的 `_checkSignShow` 用 `sysOpenCtrl.isOpen('sys_loginSeven')` 且 `recordIdxOfSeven<7` 才展示；`@4266332` 的领奖按钮调 `sign_seven(day)`。主线 52（`520001`）≥ 260001，**静态前置满足**，且 `$sevenDayOpen` 就是主线档、不是限时活动 ID。
- 收益（配置合计，非实收）：元宝 288、水滴 155、金币 107,776、加速卡 75、花坊币 188、随机土壤 5、多种花材与轮生冬青 1。
- 限制：7 个档位；每档由 `sign_seven(day)` 单独领；`recordIdxOfSeven` 是已领/进度账本。
- 当前自动化：**无**。`work/sign-state.mjs:14,25,142` 把七日签到当成「活动/渠道期」只记 `sevenDayNotice`、明确“永不在此出现”（不生成动作）；没有相应设置键。常规签到只做 `gs.sign.sign` 与累计签到档。
- 待核实：旧注释与客户端条件冲突（注释写需活动 `$sevenDayOpen`，客户端按 `c_open` 等级主线开放）。下一步只用登录回包读 `usrTot.sign.recordIdxOfSeven`、`lTime_seven`、`signMap`（12-25 快照未存 `usrTot.sign`；现扫 runtime/status+system+logs 515 个文件均无 `recordIdxOfSeven`，资格未知）。若 0≤值<7 且未领，可设计隔离单日 1 次 `sign_seven({day})`、验前后账本与奖励；值=7 则不是缺口。**现在不得盲发。**

### 2. 花艺图鉴首造奖（`gs.collectRwd.recvArtCreateRwdByVase`）— 确认漏接，资格未读

- 配置/接口：`c_flowerArt.createRwd` 在 1,724 行中有 1,723 行是 `[[6,1]]`，`c_item#6=花艺经验`（“首次制作花艺获得经验”）；`c_flowerVase.achExpAdd=1`；`game.js@2465797` 的 `PAlbumVaseLayerListCell._tap_btn_rwd` 调 `recvArtCreateRwdByVase`，`@8745811` 的 `request2` 实际发 `{flowerArtId: vaseId}`（字段名易混）。
- 收益：每次首次做出对应/该花瓶分组作品，领取花艺经验（单件量配置 `[[6,1]]`，受产出加成）；**不是现金**。`recvArtCreateRwd`（按作品）被旧报告判死接口，真实入口是 ByVase。
- 限制：一次性永久，必须先实际制作花艺（已有 `gs.flowerArt.makeFlowerArt` 能力/合同）；当前是否做出过/领过未知。
- 自动化：`work/automation-game-contract.mjs:150` 明确未登记；工作代码只有注释提到，无执行。
- 待核实：查 `collectRwdTot` 的图鉴首造账本、`flowerArtTot` 与 `flowerArtInventory` 已产作品；同目录 `farm-growth-sweep.md:52` 也把它列为 P1 条件项。只读确认“已做出且未领”的 vase/art 后再决定 1 次受控领取。

### 3. 成就达标奖（`gs.taskAch.recv {id}`，12 个严格免费组）— 只有单次门，没有日常续领

- 配置/接口：`c_task_ach` 17 组（另 meta），奖励每组花种/花瓶 1 件（无元宝/经验）；白名单 12 组 = `[10001,20001,30001,50001,60001,70001,80001,90001,110001,120001,130001,170001]`（`work/achievement-claim-gate.mjs:1-24`），排除 40001/100001/140001/150001/160001。
- 实况：12-26 09:51-09:55 单次门 4 项 confirmed（`iteration-log.md:323`）；11:xx 续领 110001 后 `eligibleCount=0`（`iteration-log.md:343`），其后 11:40/12:44 再扫仍 0。**12-26 以后没有常规扫描**，新成就可能在正常游玩中达标。
- 自动化：仅 `AUTO_ONLY=achievement-claim` 单次、每次最多 1 个白名单 id；不投入普通循环（`automation-settings-readers.mjs:621-661`）。
- 下一步：下次登录只读 `taskTot.ach.recvMap` 与 c_task_ach 阈值，算出白名单新达标集合；0 则不发；有则沿用已有单次门逐项受控。不要调 `taskAch.recvOneKey`（会触达非免费组）。

### 4. 花笺集芳第10期·进度档（`gs.actCyclicNote.recv {batchId,idx}`）— 在期可补，但测试号 0 分当前无权

- 配置/接口：`c_act[4002]`、12-25 快照 `actTot.tmpMap['40025000']` 名「花笺集芳10期」在期（至 01-04）；`game.js@8896426` 的 `ActCyclicNoteCtrl.recv` 发 `gs.actCyclicNote.recv({batchId,idx})`（`@8896474` 字面量），与已接入的 `recvTaskRwd` 不同。`work/cyclic-note-config.mjs` 的 `CYCLIC_NOTE_IFACES` 只有 `enter/recvTaskRwd`；合同无 `.recv`。
- 奖励（`activity-free-sweep.md:63` 从快照服务端模板读出的 3 档，非实收）：60 分→元宝 80+花坊币 350；120 分→元宝 200+加速卡 600；265 分→元宝 600+蓝高山圆币草×1；全领合计元宝 880、花坊币 350、加速卡 600、蓝高山圆币草×1。
- 限制/现状：活动期累计，每档一次；测试号 21:16 状态 `cyclicNote.score=0`、`pendingReceiveActions=[]` → **当前没有可领进度档**（40 级另一个账号才有 score=281，不要拿来填测试号）；`naturalCompletion.enabled=false`。
- 下一步：下次只读快照用 `cyclicNote` 的已领账本 + 服务端模板 `boxes` 对 `score` 判可领 idx；score≥60 才可能。不手动完成/刷新/开槽/买礼；只做纯 `recv({batchId,idx})` 的受控验证。

### 5. 活动视频奖励 `shareId=100`「冬序铃音看视频」— 有明确 award，但主活动锁

- 配置：`c_share#100`：`award=[[1808,1],[7,10]]`、`limit=1`、`limitType=1`、`hasVideo=1`、`rwWay=1`、`openId=share_actChristmasBell26`；`c_open#share_actChristmasBell26` 只有 `lvl=1`、未 closed。`c_item#1808=霜华铃`、`#1809=铃歌进度`（`c_actChristmasBell26` meta `$itemId=1808,$progressItem=1809`）。
- 但：`c_open#act_christmas26` 需 `$mainTask 680001`（主线 52=520001 不满足）；`c_act#5211 冬序铃歌` 在 12-25 快照 `52115000` 在期（至 2027-01-03），但上次每日审计结论为“总入口 c_open 未满足、不展开”（`in-period-1224.md:29`）。`c_actChristmasBell26` 的 `$drumLimit=11`、`$costMultiple=[1,10,50]` 是指令消耗型；**是否能在未开主活动时领 share 100 未知**。
- 限制：`limitType=1` 按天重置，limit=1；视频型（历史接口是 `gs.usr.share`，共享合同已在，但无此 shareId 的专用设置/入口）。
- 下一步：只读确认当前 `actTot.tmpMap` 是否仍含 `52115000`/是否能看 `act_christmas26` 的 `c_open` 状态；不建议在活动未开时对 share 100 做盲测。若主活动解锁且 share 100 确实可领，再评估 1 次。

### 6. 视频加速类：`shareId=3` 养花视频加速（limit 6/日）与 `shareId=2` 培育减时（limit 999，pram=5000）— 只是时间收益

- 配置：`c_share#3`（`hasVideo=1`、`limit=6`、`limitType=1`、无 award）；`c_share#2`（`hasVideo=1`、`limit=999`、`pram=5000`、无 award）。`c_open#share_PlantSpeed`、`share_CulReduce` 均未 closed、无主线门槛（未见到 `cnd`）。
- 收益：不是资源/元宝，是缩短正在进行的养花/培育时间；能间接提高轮转但不能直接计金额。当前是否真能作用、需要什么参数（`id`）未从旧审计确认；`video-reward.mjs:18-35` 的 `VIDEO_SHARE_IDS` 只有静态名单，未见调用。
- 下一步：只读查客户端对应 `UT.share(3,…)`/`UT.share(2,…)` 的调用点与 `ext`，确认是按单/按批次、是否需在生长的花；不先发请求。风险低但收益需时间窗口才可测。

### 7. 通用活动视频礼包 `shareId=17`（活动视频礼包，limit=100）— 收益内容未知

- 配置：`c_share#17`：`hasVideo=1, limit=100, limitType=1, openId=share_ActGift`，**award 为空**（活动专属，按 `batchId` 上下发）；`c_open#share_ActGift` 仅 `lvl=1` 无 cnd。
- 旧审计：`docs/specs/2026-12-08-video-reward-audit/spec.md:163` 把它归为「需活动开启、batchId 参数」；无当前在期活动的可领证据。
- 下一步：只读查最新在期 `actTot.tmpMap` 对应的活动配置里有没有 `shareId=17` 的每日视频礼包；没有就不进候选。不能把 limit=100 当收益。

### 8. 客户端触发奖励 `gs.rwd.recv {type}`（`c_rwd.triggerByClient=1`）— 来源/触发条件未定位

- 配置：`c_rwd` 272 行，其中 `triggerByClient=1` 17 行（id 1,2,3,5,6,7,8,57,58,297,1001,1005-1010）；这些行合计元宝 414、水滴 30、金币 11,000、加速卡 20、花坊币 10、土壤 3 等。`game.js` 里有 `gs.rwd.recv`/`gs.rwd.setCanRecv` 字面量；`work` 无调用（合同也未登记）。
- 未知：哪条红点/事件触发 `rwd`、当前是否有已解锁未领；历史上 `inventory.md:203` 也标过未定位。
- 下一步：只读搜 `game.js` 的 `rwdCtrl.recv` 调用点/c_mainIcon `redCtrl:rwd`，并查快照或同步包有无 `rwdTot` 账本；在触发点没定位前不发送。

### 9. 预约奖励（`gs.reserve.checkRwd`；`c_reserve` 7 行）— 资格未知

- 配置：`c_reserve` 7 行（5 档奖励+空行+meta），合计元宝 729、水滴 190、金币 140,000、加速卡 360、花坊币 320、雇佣书 100 等；每档带 `mail` 511-515。`gs.reserve.checkRwd` 有字面量；`work` 0 引用，合同未登记。
- 未知：`c_reserve` 的 `time` 0/1/2/4/6 代表预约时间档还是条件；当前快照没有 reservation 账本；旧 `inventory.md:204` 标「需账号符合预约条件，9905 未验证」。
- 下一步：只读搜索 `game.js` 中 `checkRwd` 的调用/入口（`c_jump` 是否引 `c_reserve`），并确认状态包有无预约标记；无资格证据不发。

### 10. 活动官员（`gs.actOfficials.recvGrpReachPrize`；`c_actOfficials` 20 档）— 曾经最高固定元宝，但 12-25 不在期

- 配置：`c_actOfficials` 20 行 = type1/2 各 10 档，`stageScore` 20,000→3,295,000；`reward` 累计按可解析数量为元宝 10,000（type1+type2 各 5,000；另 105 行 `[500]` 裸值不能当数量）、金币、每日礼包道具 951-957、903-905 等；接口 `gs.actOfficials.enter/useItem/buyItem/recvGrpReachPrize`（`c_actOfficialsItem` 9 行：301 花金币 100 换分、302 花元宝 20 等）。
- 当前：12-25 快照 `actTot` 没有 Officials 字段/实例（JSON 搜 `official` 0 命中）；`c_open` 无固定入口；计划里它靠活动期 `c_act.extParams` 类活动（旧手册 §5.1）。所以**当前不可领/未在期**；0 请求。
- 自动化：`work` 对 `officials/Officials` 0 引用；`work` 合同未登记（`recvGrpReachPrize` 不在 94 条里）。
- 下一步：只读查最新 `actTot.tmpMap` 是否出现与 `c_actOfficials` 关联的批次和 `stageScore` 进度；有在期且分数达标才谈纯领（不买/不用付费道具换分）。

### 11. 花之密令 / 花灵密令的免费轨 — 被主线锁，`flowerPassTot=null`

- 配置：`c_flowerPass` 761 行（19 期×40 级 + meta）`freeReward` 全表合计：金币 8,740,000、加速卡 8,360、花坊币 5,225、水滴 4,845、元宝 3,040、雇佣书 665；`c_flowerElvesPass` 721 行（18×40+meta）免费轨有金币 5,580,000、水滴 4,680、花坊币 5,760、加速卡 990、月令币/星辰币/天穹币各 180、盲盒券 18。**是 19/18 期全表的配置上限，不是本期、不是收入**。
- 锁定：`c_open#sys_flowerPass` 要 `$mainTask 590001`；`c_open#sys_flowerElves` 要 680001。测试号主线 52=520001 < 590001/680001 → 两者都不满足；12-25 快照 `flowerPassTot=null`、`flowerElvesTot` 无 `passMap`。
- 接口：`game.js@8474014` 有 `G.GS.flowerPassIface.IArg_enter/recv/recvOneKey`（`recv {bid,rwdType,lvl}`、`recvOneKey {bid}`），以及 `flowerElvesPass.enterFlowerElvesPass`。`work` 无调用、无合同登记。
- 下一步：等主线达到 59/68 后再读 `flowerPassTot` 级别与已领记录，只考虑 `freeReward`（不买级、不买付费轨；不把付费轨/付费道具算收益）。

### 12. 花灵派遣 + 花灵双倍（`gs.flowerElvesPlace.recv/recvAllReward`）— 被动收益，但空位且系统锁

- 配置/接口：`c_flowerElves` 5 个派遣位（1/2 免费，3-5 要元宝 50/100/200）；花灵书 `$takeTime=[1800,3600,5400,7200]` 秒；每只 1-4 月令币×数量×倍率；`c_flowerElvesMoney` 月令币/星辰币/天穹币。`gs.flowerElvesPlace.dispatch/recv/recvAllReward/speedUp` 没有在 `work` 中出现。
- 当前：12-25 快照 1/2 号位 `elvesId=0,elvesNum=0,dispEndTime=null`（空）；`flowerElves` 系统 `c_open` 要 680001；12-25 快照无 `passMap`；12-28 00:00 起至 01-04 00:00 的「花灵双倍」`44015000` 虽在 12-25 快照（`bms` 12-28）但现在同样被主线门挡。
- 收益按快照=0 当前；不能计“日均”。下一步：主线解锁后先只读 `flowerElvesTot.placeMap` + 持有花灵数量（`usrTot`）确认能派 1 只；再 1 次 dispatch → 到期 recv；不买槽、不抽盒、不买密令。详见 `farm-growth-sweep.md` §1/§3。

### 13. 花贸市场（`gs.flowerMarket.harvestIncome/recvAll`）— 23 级锁，收益形态未知

- 配置：`c_open#sysFlowerMarket` 只有 `lvl=23`（未 closed）；`c_flowerMarket` 10 行（`saleMax` 1.. 等），`game.js` 有 `flowerMarket.enter/unlockShelf/buyPutCount/putFlower/takeDownFlower/buyFlower/harvestIncome/recvAll/...`；`work` 0 引用。
- 测试号 20 级（12-28）→ 当前不可用。收益可能来自卖花/被动收入，但未证实；不能按人数或单价估。下一步：只读余额/等级，等 ≥23 时读 `flowerMarket` 账本（`harvestIncome` 之类）是否可领；不先投入金币开架。

### 14. 宠物 / 动物园（`gs.zoo.*`）— 25 级锁，可能被动纪念品

- 配置：`c_open#zoo` lvl=25，`zoo_Souvenir`/`zoo_DecorateSuit` 也 25 级；`game.js` 有 `gs.zoo.getGuideEventRwd/recvSouvenirRwd/feedPets/...` 字面量；`work` 0 引用；bundle `zoo` 在 `modules.json` 但源码不在本地。
- 当前不可用（等级 20<25）。`getGuideEventRwd`/`recvSouvenirRwd` 的奖励仅可从配置进一步核对，未读。下一步：先看 `c_zooSouvenir`/`c_zooSouvenirCollect` 的奖励与是否需喂宠物/日常点击（可能低门槛）；只读确认，不把 25 级锁的系统提前做。

## 2. 明确不做 / 不入候选（防止后人不服）

- 抽奖/付费/负期望：`c_actChristmasBell26`（节拍抽池，`$costMultiple=[1,10,50]`、`$drumLimit=11`）、`c_actChristmasSled26`（星愿池）、`c_actChristmasZbRaffle`/`c_actZbRaffle`、`c_actNewYearPray26`/`c_actFirstDay26`、`c_actSlot`（`$freeCd=21600`、`$rechargeNeed=6` 的免费转盘也算抽奖）；即使有免费首抽/免费次，亦不做。`c_actDraw*`/`c_draw` 同类。
- 付费：`c_rchg#132` 等级基金 `cny=60`、`c_lvlGift`（旧文档：等级礼包要充值）、c_flowerPass/花灵密令的 `payReward/pay1/pay2/...` 付费轨、VIP/月卡/免视频月卡。不能用元宝购买的“加速/抽/买等级”也不入自动。
- 真人配合 / 好友 / 公会：`c_task_sys` 173 条（另 meta；元宝合计 865、经验 11,489）的 meta `$openIds={1:'friend',2:'crossFrd'}` → 好友/跨服好友任务，不做；`fml.*`（公会，日志里 share14 为 `guild-not-joined`）、`frdShare/frdSteal`、`c_bestie`（闺蜜，20 级开）需要另一人，不做；`c_callFriend` 邀请回归同理。
- SDK / 渠道 / 外链 / 验证码 / 小游戏自算结果：`c_sidebar` 侧边栏/桌面、`c_msgPush` 订阅推送（c_usr `$otherRwd_1/_2` 等未证实）、`qq_couponGift`，`gs.channelRwd.*`；`verifyCode`、`sign_1` 防诈骗；所有 `miniGame_*`、`actElim`/`act2048`/`actDessert`/`actCabinet`/`actMerge2` 等（需要玩/伪造分数）；`gs.flowerScan.scanReward`（扫码/线下，未证）。
- 当前锁/过期：圣诞 26 系列（`act_christmas26` 主线 680001）、花灵/花灵密令、花之密令（590001）、花市（23 级）、宠物（25 级）、管家（35 级，`butler` closed）、云游商人（主线 1470001）、夜梦花庭等——只登记，不请求。`act_ipFlowerDance`（花之舞联动）`c_open` 为 `lvl=28,closed=1`，虽 12-25 快照有 78015000 也不做。
- 直播/游戏圈/兑换码：另有 `2026-12-28-game-circle-livestream-welfare/recon.md`；本篇未新查，不重开。手工兑换码、问卷、反诈答题同样不做。

## 3. 复核建议（按顺序，全部只读）

1. 先解 `runtime/status/game-data-active.json` 仍 7eb77 与每日巡检“f950a”的矛盾；确认运行 worker 实例加载的配置版本与生效指针。
2. 只读拉一次测试号 `gs.index.login`/同步回包，取 `usrTot.sign.recordIdxOfSeven/lTime_seven`、`taskTot.ach.recvMap`、`collectRwdTot`（或 `flowerArtTot`）、`actTot.tmpMap`。这些没读之前，本文所有“可领”均为待核实。
3. 若有资格：按「七日登录 → 花艺首造 → 成就新达标」逐项开 `AUTO_ONLY` 单次门；每次只 1 请求，前后登记账本；先证明不重复再谈常规接线。不得把理论合计当实收。
4. `shareId=100`/`shareId=17` 等只在确认活动期＋`c_open` 满足后研究；`shareId=3/2` 只是时间收益，不优先。
5. 主线/等级提升到 59/68/23/25 后，按 §1 的 10-13 候选只读重看，不预付资源。

## 4. 本次未能确认（诚实栏）

- 无 12-28 登录快照：不能确认任何“当前未领取权利”；12-25 快照 3 天前有时效。
- 七日的 `recordIdxOfSeven` 未出现在现有状态/日志；既有 `sign-state.mjs` 对它的“活动/渠道”判断与客户端 `sys_loginSeven` 门冲突，尚需实读验证。
- 活动/新 bundle（`welfare`/`zoo`/`actValentines`/`actAnniv` 等）的 JS/Prefab/图集不在本地；资源路径只能作为看图线索，不能证明按钮/奖励。
- 支付/验证/真人/小游戏类未发任何请求、未验证。

（完）