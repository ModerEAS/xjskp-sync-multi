# 种植 / 花艺 / 培育 / 成长系统只读扫尾（farm-growth-scout）

- 日期：2026-12-28（北京时间）；共享任务：`task-252`；时间线树：`tree-4d8edd577e4b1db5`。
- 已读手册：`AGENTS.md`、`docs/guides/workflow.md`、`docs/guides/automation.md`、`docs/guides/safety.md`、`docs/guides/code-gates.md`。
- 性质：严格只读调查，不登录账号、不访问游戏/网络/浏览器、不启停控制台、不改代码/设置/账本/日志、不执行 Git 写操作；只写本篇脱敏报告。下文只含相对文件、字段、计数、配置枚举。

## 0. 证据口径与先看的数据异常

- 最新客户端版本：`work/latest-game-info.json` 的 `data.appVersion=541.0.24`；最新包 `work/game-pkg-latest/tar/game.js`，12,084,649 字节。
- 最新可解配置：`work/g-data.f950a.text`。解密后 **369 张表 / 46,557 行**；其中 `c_flower` 731 行。最新资源路径表：`work/resources-config-aabc9.json`，20,668 条路径（`uuids` 20,669）。
- **重要不一致**：2026-12-28 约 20:49 CST 亲读 `runtime/status/game-data-active.json`，仍为 `activeDataVersion=7eb77`、`activeDataSourceCodeVersion=522.0.8`、`activatedAt=2026-12-08T17:41:21.086Z`（文件 mtime 同刻），与 `docs/specs/2026-12-28-daily-inspection/report.md` §8 所写已刷新不一致。本报告只用 f950a 作为“最新可解包配置”，**不宣称它是当前生效指针**；请主线另做仅只读核验，勿据此直接发请求。
- 证据分级：配置文件值只能证明“规则存在/上限”；历史 docs 的实机记录只证明当时；两者都不能替代当前服务端账本。**有配置奖励 ≠ 今天可领/已到账**。
- 客户端字面量自检：`work/game-pkg-latest/tar/game.js` 中 `gs.*` 可读字面量 835 个；`work/automation-game-contract.mjs` 已登记请求 94 个。另有花之密令 / 花灵密令通过基类动态拼出 `gs.<iface>.enter/recv/recvOneKey`，不在字面量抽取中，不能据字面量未命中判不存在。

## 1. 全量模块与自动化对照

| 系统 | 最新配置/接口证据 | 规则、上限、成本（仅配置） | 当前自动化判断 |
| --- | --- | --- | --- |
| 大地块 / 花圃 | `c_farmLand` 65 行（64 块 + 元数据）；`gs.usrLand.*` | 初始 4 块；其余每档解锁 4 块：等级 3/4/6/7/9/13/18/21/24/27/30/33/36/38/40，金币 50→500000/块；`$landMax=64`。下一档是 L18×4 块×3000 金币=12000。 | **已接主循环，扩地被遗漏**：合同含 refresh/plant/plantBatch/water/waterBatch/harvest/harvestOneKey/speedUpFree；`AUTO_WATER`、`AUTO_SPEEDUP_FREE` 未设 `0` 时默认开（`garden-land-plant-line.mjs`）。`unlockLand` 不在合同；付费加速/铲除未接（合理）。 |
| 鲜花升级 / 培育新花 | `c_flower.cultivate`（252 行有值）、`c_flowerLvl` 6164 行、`c_flowerLvlCfg` 20 行；`gs.cultivate.cultivate/recv/upgrade` | 升级/培育是金币、水滴、材料消耗循环；无独立“育种/研究”。 | **已接**：升级调用唯一 `gs.cultivate.upgrade`；但“加固升级”只认显式 `AUTO_HANDLE_FLOWER_UPGRADE=guard`，未设仍走旧路径，不能算 V0–V2 已验收。培育初始成长用 `AUTO_ORDER_CULTIVATION` 显式才开、默认关；`recv` 默认开仅领已成熟。 |
| 肥料 / 土壤 / 培育材料 | `c_item`：1409–1421 九类肥料类材料及随机肥料；“土壤类”同类；无独立表 | 描述用于改变土壤肥力/性质；实际是 `c_flower.culCost` 列出的培育消耗（例：23001 的 `culCost` 含抑菌剂/农家肥/园土等）。`c_shop_cultivate` 64 行是材料商店。 | 未发现独立“肥效/施肥/研究”面板、表或 API；不能把材料当肥效系统。材料商店/购买由 `material-shop` 接，但消耗金币/元宝，非免费。 |
| 鲜花进阶（新，容易漏看） | `c_flowerAdvance` 4 行、`c_flowerAdvanceSkill` 103 行；资源 `mo/zh/dy/floweradv/1..7`；客户端 `flowerAdvance` 48 处；帮助 `sys_flowerAdvance` | 3 个门槛：花等级 10/13/16，解锁耗元宝 30/90/150；`$washItem=1030`（花之精粹）随机改良；7 类技能涉及订单金币/经验、花数、精华、间隔、公会竞赛等；保底说明有 160/280 次改良。 | **未接**：`randomSkill/chooseSkill/clearCulCd/reduceByHelp/reduceByItem/unlockSlot` 7 个客户端动作均不在合同；无 `flower-advance` 模块（仅有配置/审计引用）。成本是元宝/精粹，不是零成本奖励，未核到账与收益前不自动点。 |
| 花瓶 / 花艺制作 | `c_flowerVase` 130 行（129 个+元数据）；`c_flowerArt` 1724 行（1723 配方+元数据） | 每作有 `createRwd`；1723 个配方全部 `[[6,1]]`（仅花艺经验×1，不是金币/元宝）。制作消耗花材/花瓶，产出用于顾客订单/花架。 | `makeFlowerArt` 仅在订单/花架链调用（合同已登记）；无独立自动制作。**首次创作领奖接口未接**：`gs.collectRwd.recvArtCreateRwd`、`.recvArtCreateRwdByVase {vaseId}` 客户端存在，合同只登记 `gs.collectRwd.recv`。旧帮助称需作品做出后在图鉴领取；奖励只花艺经验，价值是助推 13 线。 |
| 花架 | `c_flowerRack` 4 行；7 个 `gs.flowerRack.*` | 需解锁等级/金币；`$sellNum/$sellTime/$lockTime/$initStage`。 | `AUTO_HANDLE_FLOWER_RACK` 默认开、合同有 sell/sellOneKey/recvSellMoney/recvOneKey；但 `flowerRackTargetArtId=null` 且 `flowerRackAutoSelectTargetArt=false`（仍见 `work/automation-settings-defaults.mjs`），无目标时 0 动作。历史固定配方实到账见 atlas；自动选艺仍未验。**这是已确认的最高优先级条件缺口**。 |
| 花艺三线收藏 | `c_flowerCollect` type 11/12/13，各 53 行（lvl0 无奖，52 个有奖档） | 最新 f950a 逐项求和：11=元宝2370+加速卡1445+称号；12=元宝2370+金币993000+称号；13=元宝2370+水滴3970+称号。三线元宝合计 7110；一次性累计、不重置。 | `claimCollectionTierReward=true` 默认开；`collection-config.mjs` 类型=[11,12,13]；单轮/每 type 上限 5，失败冷却 10 分钟；`collection-line/state/status` 已接；12-25 只读扫描三线均可领0（不能当当前水位）。 |
| 收藏 type 14/15/16（已识别但没做） | `c_flowerCollect`：type14 8 行/7 有奖档；type15、16 各5行/4有奖档；`collection-config.mjs` 默认类型仅 11–13 | **最新实解**：14=加速卡150+花坊币100+称号2（旧手册只记加速卡100，已过时）；15、16 各=水滴50+随机培育材料5+加速卡50+花坊币50。 | **未实现，0 请求**；12-25 扫描 `rwdMap` 数字键仅 11–13，无 14–16。`c_help sys_medal` 说明 14 由城市快闪/品牌联动勋章点亮：线上分享或线下现场扫码/工作人员验证，不是零动作；15/16 无 `getWays`、无账本，来源未证。不要盲发 `collectRwd.recv`，仅当登录同步出现对应键且到档再评估。 |
| 花之密令（新赛季免费轨） | `c_flowerPass` 761 行（19期×40级+元数据）；`c_flowerPassTask` 16、`c_flowerPassTerm` 20；`c_open.sys_flowerPass` 需主线 590001 | 免费轨 1–40 级总量（最新 f950a，18/19 期相同）：金币460000、水滴255、加速卡440、雇佣书35、花坊币275、元宝160。等级由密令任务经验来；高级轨/买级为付费。 | **未接**：work 无 `flowerPass` 模块、合同零登记；`FlowerPassBaseCtrl` 仍有 `enter/recv{bid,rwdType,lvl}/recvOneKey{bid}`。12-18/22 文档记测试号无 `flowerPassTot`/门槛未到。只有先出现可读免费档账本才做，只领免费轨，不买级。 |
| 花灵（整块玩法，最大盲区） | `c_flowerElves` 6 行、`c_flowerElvesBook` 235、`c_flowerElvesBookDraw` 235、`c_flowerElvesPass*`、`c_flowerElvesTime/Money`、`c_flowerElvesBookLvl`；资源路径 `mo/zh/dy/flowerelves` 252 条等；`gs.flowerElvesPlace.*` 等 | 全局：`$harvestMax=18`/日收获上限，`$sneakMax=4`/日摘好友，`$addHarvestMax=12`（密令加量）；派遣位5，1/2 免费、3/4/5=元宝50/100/200；每槽1–12只；`$takeTime=[1800,3600,5400,7200]`秒，`$elvesMoney=[1,2,3,4]`/只/趟，按颜色；活动 4401 有倍率。币1014=月令币、1033=星辰币、1046=天穹币（按期间）；`$change=500` 过期1币兑500金币。`c_open.sys_flowerElves` 需主线680001。 | **完全未接**：work 文件对 `flowerElves` 0 命中、合同无任何花灵接口（派遣/收取/图鉴/密令/抽卡均无）。旧 `docs/specs/2026-12-09-gameplay-handbook/growth-and-social.md` §3.7 已判“不需好友/公会、优先级中”，但未进自动化。免费的是用已有花灵占免费位等待并收币；花灵/精灵花来源、持有数量和服务端 `placeMap` 未证。可列入解锁后第一被动候选，不建议现在买槽、抽盒或花元宝。 |
| 花灵密令 / 藏品 / 花灵商店 | `c_flowerElvesPass` 721 行（18期×40级+元数据），`c_flowerElvesTime` 最新 `10006`（2026-12-22 00:00 CST 起）；`c_flowerElvesBookDraw` 为抽盒 | 免费轨 1–40 级（18期）=金币310000、花坊币320、水滴260、加速卡55、天穹币30、盲盒券1。抽卡：`$drawCost=1012` 盲盒券×1；`$roundCnt=12`、有保底权重；`$takeTime` 等。 | 未接；花灵密令赛季进度 `passMap` 12-20 快照未下发；抽盒是道具/付费，不做。免费轨等 `flowerElvesTot.passMap` 出现且到级再谈。 |
| 礼包花圃 `flowerGift` | `c_flowerGift` 106 行（105 个商品+元数据）；`c_flowerGiftTarget` 36；`gs.flowerGift.recvBox{pageId,idx}`；资源 `ui_flowergift` | 商品带 `rchg`=254/263 充值档与 `flowerGift` 返利；target 有加速卡/稀有花等收集返利；帮助称每种仅能购买一次、逐页买满领奖励。 | 未接；**充值付费返利**，非免费；不做。`c_open.sys_flowerGift` 需主线 1150001。 |
| 花贸市场 | `c_flowerMarket` 10 行（9货架+元数据）；14 个 `gs.flowerMarket.*`；帮助 `sys_flowerMarket` | 元数据 `$shelvesMax=9`、`$saleFlowerMax=25`、`$appointCost=1`（可元宝买上架次数）、`$resetTime=0`、`$recordMax=50`；解锁货架/好友买卖/密码/每日上架次数。 | **未接且偏社交**：需好友摊位/买方，不是纯领取；工具合同 0 条；无直接免费被动收益证据。玩家可卖余花但真实买方与价格未知，不排近期。 |
| 识花有礼 `flowerScan` | `c_flowerScan` 469 行（468 花名+元数据），`$rwd=[[11,2000]]`、`$maxRwdLimit=3`、`$flowerRwd=10`；`gs.flowerScan.scanReward/flowerWant` | 配置有金币2000与限次，字段语义仅能确认上限；`c_open.sys_scanFlower` 明确 `closed:1`（还要求主线290001）。 | **关闭/未接**：0 自动化。关闭状态下不得作为收益；若将来 open，先人工看图确认按钮与规则。 |
| 花园管家 `butler` | `c_butler` 6 行（5档+元数据）；`gs.butler.*` 7个；资源 `ui_farm_build/playerback` 为农场主场景 | 元数据 `$hireCost=[1,10]`（1号=元宝）、在线间隔30秒、离线延迟299秒、单次最长8h、收获599秒等；帮助称可自动种收浇水、存桶/订单。 | **未接**：合同无 butler；雇管家消耗元宝/付费且托管期间鲜花不产花灵。无免费档证据，不做。 |
| 公会土地 / 分享 / 能量树 | `c_fmlLand` 22行（最多18块、初始1），`c_fmlLandLvl` 元数据 `$lvlMax=10`（表内可见 stock6→36、time900→600s），`c_fmlFlowerShare` 5，`c_fmlForest` 4，`c_fmlForestInfo` 2；多个 `gs.fml*` | 公会土地用公会币53解锁/升级，每产一朵附2精华；需公会。分享格 `$shareMax=4`、`$takeMax=4`、`$initTakeNum=1`；被拿给金币/经验/4公会币（全拿+5）；`recvRwd` 回收奖励。能量树：`$energyId=1039`，水滴/建设每日有上限、最多存7日，需公会会长申请种现实树苗，非发元宝。 | 合同只接 `gs.fml.enter`、`fmlLand.harvest/harvestAll` 与 `share`（视频分享）；`fmlLand.plant/unlock/upgrade/upgradeProsperity`、`fmlFlowerShare.recvRwd/take/...`、全部 `fmlForest.*` 均无。**公会依赖，非无真人可保底**，留条件候选；别为奖励自建公会。 |
| 宠物 / 动物园 | `c_zoo*` 多表，`c_zooSouvenirCollect`30等；无当前 `zoo*` 同步/合同 | 旧12-23 atlas：配置存在但账本未下发；无 `work` 模块。 | 无当前收益证据；继续等 `zoo*` 账本，不排期。 |
| 现实实物/联动类 | `c_actRealFruit`、`c_actRealFlower`、`c_actRealMultiFlower`、`c_actRealMilkTea*`、`c_actRealFruitTemplate` 等；帮助 `act_realFruit` | 举例：收获100次概率约0.33%得水果礼盒，每期每人一次；需填真实收件信息/配送；另有真花/奶茶/IP联动，需外部参与。 | **明确不自动化**：不碰个人收件信息、不填地址、不依赖线下/真人。不要把“种花赢水果/真花”计算成可自动领取的游戏资源。 |

订单域（对照组）：最新合同已有 `orderFlower` 9 条、`orderCustomer` 6 条、`orderPalace` 3 条、`orderTeam` 6 条相关接口（含分享/制作花艺的跨域项）；居民/特殊/顾客/宫廷/组团/视频订单均有现成模块，不是本次新发现。默认上 `autoSubmitOrdinaryResidentOrdersForLevelUp=false`、`autoSubmitCyclicStoryOrders=false`，普通居民按等级目标提交需显式开；其余受库存、经验保护、队友好意限制。本次未实机，不把旧订单到账当今日结论。

## 2. 图片 / 资源线索与待确认项（不能当已证规则）

- 本机最新解包 `work/game-pkg-latest/tar` 只有基础 `bar*/bg` 图，**没有完整 UI 图集像素**；以下来自 `work/resources-config-aabc9.json` 的路径清单 + `game.js` 字面引用核对，只能作为人工看图的线索，不证明按钮功能或奖励。
- 有配置/接口对应的真模块：`mo/zh/dy/flowerelves/*`（252）+ `mo/zh/ui/ui_flowerelves*`（图鉴/派遣/商店）、`mo/zh/dy/floweradv/1..7`（进阶）、`mo/zh/dy/flowerart`（797）+ `vase`（118）+ `ui_flowerrack`、`mo/zh/ui/ui_flowermarket`、`ui_flowergift`、`ui_scanflower`、`ui_flowerpass`/`ui_flowerpass2`。它们不是“文字没搜到所以不存在”，均已在 §1 入账。
- `mo/zh/dy/sysopen/sys_cultivatefund` 是**未证实图标线索**：`game.js` 未命中此字面量，369 表中也无 `cultivatefund`；最接近的是 `c_open.sys_cultivateGift`（等级基金，`ico_recharge_pyjj`，帮助同时提到“开通培育基金得培育道具”，`c_rchg` id132 `cny=60`）及 `sys_lvlFund`。看起来更像付费基金/旧图标，需人工点开图标确认；不据此发请求。
- `mo/zh/ui/ui_farm_flower_1..4`、`ui_farm_flower_pre`、`ui_farm_build`、`ui_farm_playerback`：`game.js` 的 `_flowerRegex=/ui_farm_flower_(\d+)/` 和初始化资源直接引用，属于主农场/地块外观，不是新玩法。
- `mo/zh/dy/land/23705_d..23707_d`：编号同时出现在 c_flower/c_flowerVase/c_flowerArt/c_flowerScan 等，推测是地块花开/外观态，不是新地种。
- 未发现可确认的独立鱼塘/钓鱼/肥效/研究/育种/果园资源目录；`fish/pond/fertil/research/breed/orchard` 路径 0 命中。注意 `c_act2048`/`c_zooGame2048`（鱼乐无穷等）是小游戏；`c_actMoneyTree`（摇钱树）、`c_actWishTree`（许愿树）、`灵桃添瑞`（付费摘桃）是活动表，未有在期/收益证据；`c_fmlForest` 是公会能量树，非个人农场树。Gil 关键词搜索不到不等于永远不存在，待人工看图/后续版本。

## 3. 优先级与下一步最小验证（仅方案，不领取）

1. **P0 数据闸门**：先解 `game-data-active` 仍 7eb77 的不一致；确认最新配置/运行基线前不发任何请求。并只读复核 `flowerRackTargetArtId=null` + 自动选艺 false 是否仍让最高已知收益项 0 动作（旧实测固定 300206 实到账 75,348 金币，不是今日收益）。
2. **P1 条件已有、零成本可补的遗漏**：`recvArtCreateRwdByVase`（仅对已做出且未领的图鉴作品；奖励=花艺经验，配合13线）；若状态有 `collectRwdTot.rwdMap[14/15/16]` 且到档，再讨论扩展 `DEFAULT_COLLECTION_TYPES`；无键则保持 0 请求。
3. **P1 解锁/有库存后再做**：花灵只做免费槽派遣→到期 `recv/recvAllReward`。先只读确认 `flowerElvesTot.placeMap`、持有花灵颜色/数量与主线680001；不要买槽、抽盒、买密令。其“日均月令币/金币”在无持有量时不能填数字。
4. **P2 条件收益**：花之密令只领免费轨（需主线590001、当期有效、`flowerPassTot` 可读且已到级）；不买级不买高级轨。公会土地/公会分享需已在公会，先等公会账本，不建议为收益入会。
5. **P2 投资决策**：地块解锁（L18 起 4块×3000金币）和鲜花进阶（10/13/16 级、元宝30/90/150+花之精粹）不是免费领取；做前需把增产与订单/花架真实需求联动并实机对照，缺材料/回本证据不做。
6. **明确不做**：礼包花圃充值返利、花灵盲盒抽卡、管家元宝雇佣、花市场好友交易、识花（closed=1）、现实水果/真花（需地址/线下）。对任何新入口先只读账本→0候选则不发；有候选也遵守先 pending、单轮上限、失败冷却，绝不用普通自动循环试探。

## 4. 可复核的最小证据索引

- 当前源码：`work/automation-game-contract.mjs`（94 iface）、`work/automation-settings-defaults.mjs`、`work/automation-settings-readers.mjs`、`work/collection-config.mjs`、`work/collection-state.mjs`、`work/flower-upgrade-line.mjs`、`work/garden-land-plant-line.mjs`。
- 历史证据（只作对照，不代表当前）：`docs/specs/2026-12-23-resource-maximization/resource-atlas.md` C/D/E 与更新节；`docs/specs/2026-12-18-flower-pass-claims/plan.md`；`docs/specs/2026-12-09-gameplay-handbook/growth-and-social.md` §3.1–3.7；`docs/specs/2026-12-16-auto-claim-gap/inventory.md`。
- 本次未运行测试/Git，未连接游戏，未领取；唯一写入为本报告文件。
