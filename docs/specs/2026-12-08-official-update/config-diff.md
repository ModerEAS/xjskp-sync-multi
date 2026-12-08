# 官方版本 522.0.8 → 522.0.14 配置数据差异分析

> 分析人：子代理 official-config-diff（只读侦察）
> 分析时间：2026-12-08
> 数据：官方候选通道落盘 / 官方 CDN 直取，未修改 work/ 下任何源码与配置

Status: Draft（只读侦察结论，不含任何代码改动）

---

## 0. 摘要（结论先行）

1. **真实的 522.0.8 → 522.0.14 配置差异极小**：355 张表、45,009 行 → 355 张表、45,010 行；
   只有 **9 张表**有变化，**没有**新增/删除表，**没有**字段结构（colMap/列类型）变化；
   文件大小 7,551,174 B → 7,551,502 B（**仅 +328 B**）。
2. 所有与自动化直接相关的"上限 / 奖励 / 冷却"表在 522.0.8 → 522.0.14 之间**完全没变**：
   `c_share`、`c_shop_giftbag`、`c_orderRwd`、`c_orderFlower`、`c_orderCustomerNpc`、
   `c_benefitBox`、`c_task_dly`、`c_waterwheel`、`c_gameCfg` —— 逐行逐字段 0 差异。
   变化的 9 张表全部是 **c_flower / c_flowerVase 的屏蔽图标记、c_item 文案与获取途径、
   c_rwd 一档数量、c_help 一条新增、c_guide 结束标记、c_npc 系列剧情标题**。
3. **真正的问题不是 522.0.8 → 522.0.14，而是本地 `work/g-data.*.text` 的 9 份配置全部是陈旧数据**
   （270 表 / 32,121 行 / 4,026,781 B，相当于远早于 522.0.8 的某个版本）。
   - 本地 `c_flower` 只有 533 行、最大 id 23603；真实线上是 **731 行、最大 id 23796**，差 **198 朵花**。
   - 控制台 12:06 的候选审计 `incompatible` 是**陈基线造成的假失败**：
     把基线换成真实 522.0.8 数据后，同一份 522.0.14 候选审计结果为 `compatible`
     （0 条原因，17/17 业务 loader 通过）。
4. `work/g-data.fe15e.text`（控制台当前激活基线）不是 522.0.8 的数据：
   522.0.8 的包引用的是 `g-data.7eb77`，而 7eb77 根本不在本地文件里。
   `findLatestStaticConfigFile()` 按十六进制 token 取"最新"（fe15e=1040734 > daf54 > 9dc40…），
   这恰好挑中了一份内容陈旧的文件。

---

## 1. 版本与数据来源（可复核）

### 1.1 版本 → 资源 → 数据表 的解析链

| 环节 | 522.0.8（本地包，基准） | 522.0.14（官方当前版本） |
| --- | --- | --- |
| 包清单 | `work/game-pkg-latest/Manifest.xml`：`appVersion=522.0.8` | 候选通道实取自官方 pkgUrl |
| `modules.json` 资源索引 | `assets/resources/index.f80f3.js` | `assets/resources/index.7f59b.js` |
| 资源版本配置 | `assets/resources/config.f80f3.json`（官方 CDN 直取，已留档） | `resource-config/resources-config-7f59b.json` |
| 资源 id / 路径 | id=4271，`mo/zh/data/g-data` | id=4271，`mo/zh/data/g-data` |
| uuid（Cocos 压缩 uuid 解码） | `35fc3381-34dc-5c64-ba90-e06c2c6133a8` | 同左（同一资源槽位） |
| **数据版本 token** | **`7eb77`** | **`b0b61`** |
| native 路径 | `assets/resources/native/35/35fc3381-….7eb77.text` | `assets/resources/native/35/35fc3381-….b0b61.text` |
| 落地文件 | [g-data.7eb77.text](runtime/tmp/official-522.0.14/data/g-data.7eb77.text) | [g-data.b0b61.text](runtime/tmp/official-522.0.14/data/g-data.b0b61.text) |
| 字节数 | 7,551,174 | 7,551,502 |
| sha256 | `9ce8547c1c1dbce5fb446272fd67bba188cd74e1aebe1bfe90dee6aa8bc738bf` | `f66fe75a0c69ffcd6a1cbbc51ba8fb780aa845d47bfd5363b0f7df0d0ec9c396` |
| 表数 / 总行数 | 355 / 45,009 | 355 / 45,010 |
| 编码字段总数 | 5,380 | 5,380（无结构变化） |

说明：
- 数据**未加密、未压缩**，是单个 JSON 文本；混淆在于表名、字段名、单元格值 ——
  表名/字段名是 charCode 序列 + 表内 key（`a`）异或，数值是"行 id % 100 + 列哈希"的增量编码。
- **解码方式没有新写**：直接复用工程已有的
  `decodeConfigRows / findConfigTable`（[work/flower-level-config.mjs](work/flower-level-config.mjs)），
  与 `game-data-compatibility.mjs` 审计口径完全一致。
- 522.0.14 的候选产物由控制台候选通道在 2026-12-08 12:06 落盘
  （`runtime/game-data/candidates/mxenm1x3-…/g-data.b0b61.text`），本次只**复制**到
  [runtime/tmp/official-522.0.14/data/](runtime/tmp/official-522.0.14/data/) 做分析，未改动候选目录。
- 522.0.8 的 `g-data.7eb77` 本地缺失，本次按 nativePath 从 `https://hygncdn.babigame.cn/` 只读下载并校验 JSON 可解析。

### 1.2 本地 work/ 下 9 份 g-data 的真面目

| 文件 | token(16 进制) | 字节 | 表数 | 行数 |
| --- | --- | --- | --- | --- |
| g-data.29829.text | 170025 | 3,897,154 | 267 | 31,332 |
| g-data.69b61.text | 432993 | 3,916,907 | 267 | 31,417 |
| **g-data.fe15e.text（控制台当前激活基线）** | 1040734 | 4,026,781 | **270** | **32,121** |
| g-data.6cfce.text | 446414 | 4,052,450 | 273 | 32,318 |
| g-data.9dc40.text | 646208 | 4,052,636 | 273 | 32,320 |
| g-data.daf54.text | 896852 | 4,147,591 | 275 | 32,980 |
| g-data.4fd7c.text | 327036 | 4,234,275 | 283 | 33,529 |
| g-data.19282.text | 103042 | 4,236,650 | 283 | 33,543 |
| g-data.2f3f6.text | 193526 | 4,238,470 | 283 | 33,548 |

- 9 份**没有一份**等于 522.0.8 的 7eb77（355 表 / 45,009 行）。
- 表数最多的一份（283 表）仍比 522.0.8 少 **72 张表**，可见本地表整体停留在更早期版本。
- 9 份分别被 9 个 `work/resources-config-*.json` 引用（一份一版），都不是当前本地包
  `index.f80f3` 所引用的资源版本 —— 这也解释了为什么 `findLatestStaticConfigFile()` 会走
  "按 token 大小兜底"分支并选中 fe15e。

---

## 2. 522.0.8 → 522.0.14 全部变化（9 张表，逐条）

> 判定口径：按行 id 对齐，逐字段 JSON 比较。下列即**全部**差异，无遗漏。

| 表 | 行数 | 变化 |
| --- | --- | --- |
| c_flower | 731 → 731 | 3 行移除 `isBlockPic`（屏蔽图标记清零）：23708、23724、23762 |
| c_flowerVase | 130 → 130 | 1 行移除 `isBlockPic`：3135 |
| c_guide | 497 → 497 | 3 行 `option` 增加 `isEnd: 1`：1017_12、10170_12、10171_12 |
| c_help | 295 → **296** | **新增 1 行**：`act_linkDance` |
| c_item | 7,828 → 7,828 | 2 行：①id 1781 名称/简称"花之舞联动积分"→"花之舞积分"、desc 改写；②id 3133 新增 `getWayText/getWays/getWayIcon`（获取途径="百花成蜜"，way 40） |
| c_npc | 17 → 17 | 1 行：id 4001 `giftDialogue/giftDialogue2` 文案（"朵朵"→"我"） |
| c_npcDialog | 3,927 → 3,927 | 2 行：130518 `type`→4；140805 `name`→"来自霍医师的信\|霍某" |
| c_npcPlot | 226 → 226 | 22 行章节标题改写（霍医师线：第七章"加菜咯"→"忆初见"等） |
| c_rwd | 258 → 258 | 1 行：id 371 奖励 `[[1117,4],[11,186000]]` → `[[1117,3],[11,186000]]`（1117 数量 4→3） |

**没有变化的**（与自动化强相关）：`c_share`、`c_shop_giftbag`、`c_orderRwd`、`c_orderFlower`、
`c_orderCustomerNpc`、`c_benefitBox`、`c_task_dly`、`c_waterwheel`、`c_gameCfg`、
`c_orderTeam`、`c_task_main`、`c_lvl`、`c_flowerLvl`、`c_flowerLvlCfg`、`c_flowerArt`、
`c_flowerAdvanceSkill`、`c_monthCard`、`c_fashionSuit`、`c_fashionUnit`、`c_shop_cultivate`。

> 一致性交叉验证：工程自带审计在"真实基线"下给出的 `diff.tables` 中，
> `c_flower` changedFields=0、`c_item` changedFields=1、`c_orderRwd/c_orderFlower/c_orderCustomerNpc` 均 0，
> 与上面的逐字段结论一致。

---

## 3. 重点表 diff 结论（两张对照）

### 3.1 真实升级：522.0.8 → 522.0.14

| 表 | 行数 0.8 | 行数 0.14 | 新增 | 删除 | 变更行 |
| --- | --- | --- | --- | --- | --- |
| c_share | 88 | 88 | 0 | 0 | **0** |
| c_shop_giftbag | 20 | 20 | 0 | 0 | **0** |
| c_orderRwd | 261 | 261 | 0 | 0 | **0** |
| c_orderFlower | 7 | 7 | 0 | 0 | **0** |
| c_orderCustomerNpc | 14 | 14 | 0 | 0 | **0** |
| c_flower | 731 | 731 | 0 | 0 | 3 |
| c_item | 7,828 | 7,828 | 0 | 0 | 2 |
| c_benefitBox | 105 | 105 | 0 | 0 | **0** |
| c_task_dly | 12 | 12 | 0 | 0 | **0** |
| c_waterwheel | 1 | 1 | 0 | 0 | **0** |
| c_flowerVase | 130 | 130 | 0 | 0 | 1 |

### 3.2 本地陈旧表 → 522.0.14（说明自动化现在"看不见"什么）

| 表 | 本地行数 | 0.14 行数 | 新增 | 删除 | 变更行 | 关键字段变化 |
| --- | --- | --- | --- | --- | --- | --- |
| c_share | 54 | 88 | **34** | 0 | 0 | 已有 id 的 limit/cd/openId 全未变 |
| c_shop_giftbag | 20 | 20 | 0 | 0 | **0** | 免费元宝礼包 shareId=8、dLimit=4、cd=7200 未变 |
| c_orderRwd | 261 | 261 | 0 | 0 | **0** | `$targetNum=[15,30,45,60]` 未变 |
| c_orderFlower | 7 | 7 | 0 | 0 | **0** | `$orderMax=6,$orderCd=42,$dailyMax=1200` 未变 |
| c_orderCustomerNpc | 9 | 14 | **5**(id 8–12) | 0 | 4 | `$npcId` 1..7 → **1..9**；新增字段 `npcId/specialAni/isSpokes/$npcMaxDay`；id 1/6 `maintaskId` 100001→170001 |
| c_flower | 533 | 731 | **198** | 0 | 532 | 新增字段 `isBlockPic/cultivate/coordinate8-12/ratio3/fmlRacePoint/showBackGround/$reward`；`colorType`(40)/`genusType`(30)/`seasonType`(25)/`sunType`(24) 等有值调整 |
| c_item | 5,735 | 7,828 | **2,095** | 2 | 1,119 | 新增字段 `recycle`；大量 `name/sname/name1/desc/color` 文案演进 |
| c_benefitBox | 105 | 105 | 0 | 0 | **0** | `$boxMax=8,$boxCd=3600,$rwdType=[1,12,16,22,26]` 未变 |
| c_task_dly | 12 | 12 | 0 | 0 | 1 | id 30520001（小动物互动）`value` `[2,3]`→`[2]` |
| c_waterwheel | 1 | 1 | 0 | 0 | **0** | `$bucketShareId=9` 未变 |
| c_flowerVase | 109 | 130 | **21**(3127–3147) | 0 | 9 | `flowerPos/ratio/scale/flowerVaseType` 有调整，新增字段 `isBlockPic` |

另：本地 → 0.14 共 **85 张新表**（如 `c_npc*`、`c_peddler`、`c_butler`、`c_act*` 活动系列、
`c_realFlowerLv`、`c_flowerScan` 等），522.0.14 内部 **0 张**表增删。

---

## 4. 新花 id（经验保护的核心输入）

- 本地 `c_flower`：533 行，**最大 id 23603**
- 522.0.8 / 522.0.14：731 行，**最大 id 23796**（两个版本完全相同，0 增删）
- **本地缺 198 个花 id**：
  `23061–23065`（5 个）+ `23604–23796`（193 个，连续）
- 名字可见（取自 `c_item.name`）：23604 洛神凝香、23605 芍华茗宴、23606 清栀玉露、
  23607 月白舞花姜、23610 绛红木百合、23724 霜绽玉茗（exp=200/gld=160，高阶花）等。
- 点名探测（已知服务端出现过的 id）：

| id | 本地有 | 522.0.8 有 | 522.0.14 有 | 名字 | exp | gld |
| --- | --- | --- | --- | --- | --- | --- |
| 23603 | ✅ | ✅ | ✅ | 轻粉蓝铃花 | 99 | 70 |
| 23700 | ❌ | ✅ | ✅ | 粉桃虎刺梅 | 99 | 70 |
| 23708 | ❌ | ✅ | ✅ | 浅樱虎耳草 | 99 | 70 |
| 23718 | ❌ | ✅ | ✅ | 湖蓝鸟尾花 | 99 | 70 |
| 23724 | ❌ | ✅ | ✅ | 霜绽玉茗 | 200 | 160 |
| 23762 | ❌ | ✅ | ✅ | 霜华锦觅 | 99 | 70 |

> **重要结论**：23700 / 23718 / 23762 这些"线上看到的新花"，在 **522.0.8 就已经在配置里**，
> 不是 522.0.14 新增的。它们对自动化"未知"，唯一原因是本地表停在 533 花的旧版本。
> 换言之：**升级 522.0.14 不会让未知花问题变好或变坏，它是一个早已存在的数据陈旧问题。**

---

## 5. 视频 / 分享相关（shareId / limit / cd / openId）

`c_share` 在 522.0.14 中 88 行，字段：`id,key,name,sName,tag,limitType,limit,rwWay,
hasShare,hasVideo,shareVideoConv,award,pram,cd,openId,shareBg,$wxsharing`。

自动化当前硬编码/读取的 id（`work/video-reward.mjs` 的 `VIDEO_SHARE_IDS` 与 `c_waterwheel.$bucketShareId`）
在 **522.0.8 → 522.0.14 之间逐字段完全一致**，且与本地旧表也一致（无变更行）：

| shareId | 名称 | openId | limit | hasVideo | award |
| --- | --- | --- | --- | --- | --- |
| 2 | 看视频减少培育时间比例 | share_CulReduce | 999 | 1 | — |
| 3 | 养花视频加速 | share_PlantSpeed | 6 | 1 | — |
| 5 | 鲜花订单看视频（居民单 1–6） | share_Order | **5** | 1 | — |
| 9 | 水车领取水桶看视频奖励 | share_Bucket | 6 | 1 | [[7,30]] |
| 10 | 观看视频领珍珠 | share_Pearl | 2 | 1 | [[1006,500]] |
| 11 | 看视频双倍金币 | share_DoubleGld | 999 | 1 | — |
| 12 | 福利宝箱分享 | share_BenefitBox | 1 | — | — |
| 13 | 中午/晚上水滴补领 | share_WaterSupplement | 3 | 1 | — |
| 14 | 公会视频建设 | share_FmlBld | 1 | 1 | — |
| 17 | 活动视频礼包 | share_ActGift | 100 | 1 | — |
| 18 | 公会竞赛看视频刷新 | share_FmlRace | 8 | 1 | — |
| 19 | 绸缎看视频（第 7 单） | share_orderSatins | **5** | 1 | — |
| 24 | 折纸看视频 | share_actPaper | 1 | 1 | [[1312,1],[7,10]] |
| 32 | 看视频减少家装建造时间比例 | sharing_BuildCdReduce | 999 | 1 | — |
| 34 | 工坊看视频（第 8 单） | share_orderDecorate | **5** | 1 | — |

- `cd` 字段在这些 id 上全部为空（冷却不受配置 cd 约束，由服务端/limit 控制）。
- 本地 → 0.14 新增的 34 个 shareId（**55–88**）全部是活动分享：灿若繁星、比翼双飞、
  喵铺消消（复活/道具）、小动物甜糕、蚂蚁搬家、杏坛藏简、桂香灯影、等级真花、花萦玉络、
  折纸返场、太空种子、巧手烹糕返场等，limit 多为 1/3/999，与现有视频单链路无关。
- `c_shop_giftbag`：唯一广告礼包 `id=1 免费元宝礼包, type=1, shareId=8, dLimit=["4"], cd=7200`，
  522.0.8→0.14 与本地旧表三方一致。
- `c_waterwheel.$bucketShareId=9`、`$bucketExistMax=8`、`$bucketGetMax=60`、`$bucketCreateCd=30`，
  未变。
- `c_gameCfg`：`$videoSeeNum=1`、`$videoGldAdd=10000`（=1.0 倍）、`$videoDoubleTime=14400`，
  未变。

---

## 6. 对自动化的影响判断

### 6.1 经验保护"未知花"问题（影响：中，但**与本次升级无关**）

- 现状：`work/experience-settlement.mjs` 用配置里的 `c_flower.exp` 计算居民单经验；
  查不到的 id 走 `getUnknownFlowerExpCeiling()` → 用"同色系（`c_item.color`）已知花经验上限 × 系数"
  估算，并标记 `source: "resident-order-config-partial"`、`unknownFlowers[]`。
- 由于本地表只认到 23603，**198 个花 id（占线上 731 的 27%）是未知的**，其中包含近期活动常见花。
  花名表同样有缺口：`work/flower-names.json` **535 条、最大 id 23603**；
  522.0.14 候选花名表 **794 条、最大 id 23900**；两者相差 **259 个 id**
  （198 个 `c_flower` 花 + 61 个具名 `c_item` 道具，含 23604–23796 与 23900 段）。
  只要有未知花进入订单：
  1) 经验区间变成"估算上限"，可能与服务端真实值偏差 → 经验保护判定（是否超保护线）可能误判；
  2) `unknownFlowers` 计数持续 > 0，相关报表/日志会一直处于 partial 状态；
  3) 极端情况下若该花同色系无已知样本 → 直接 `resident-order-flower-config-missing` 未知，保护链断。
- **判断**：这是数据陈旧（缺 198 花）导致，**不是 522.0.14 引入**；升级前后表现一致。

### 6.2 订单上限 / 冷却 / 里程碑（影响：无）

- `c_orderFlower`：`$orderMax=6`、`$orderCd=42`、`$dailyMax=1200`、视频单
  `$videoOrder=18/$videoOrderEnd=5/``$videoOrderRwd=[[1,2,3340],[1,3,3330],[1,4,3300]]` 等全部未变。
- `c_orderRwd.$targetNum=[15,30,45,60]`（居民单里程碑）未变；261 行里程碑档位未变。
- `c_orderCustomerNpc`：`$createCd=[60,300]`、`$createNum=[1,3]`、`$npcMax=3`、`$firstNPC=1000`
  未变；`$npcId` 在 0.8→0.14 未变（1..9），但**比本地旧表多 8、9 两个 NPC**，且 0.14 有 14 行 NPC
  （本地 9 行），NPC 8–12 是新增形象（红衣公子/粉衣少女/谢厨娘/迦迦罗/霍医师）。
  → 若自动化按 NPC 配置分支（例如按 npcId 取名字/形象），需补 5 条，否则只影响展示，不影响接单上限。
- `c_benefitBox`：`$boxMax=8`、`$boxCd=3600`、`$rwdType=[1,12,16,22,26]` 未变。
- `c_task_dly`：`$boxes=[[30,951],[60,952],[100,953]]`、`$boxes2=[[60,1024]]`、`$randTaskNum=3`，
  0.8→0.14 未变；仅 30520001（小动物互动）`value` `[2,3]`→`[2]`（相对本地旧表），属"任务随机次数收敛为固定 2 次"。

### 6.3 视频奖励 shareId 表（影响：无）

- 我们用的 15 个 shareId、`c_shop_giftbag` 免费礼包 shareId=8、水车报 bucketShareId=9
  在 522.0.14 中**一个都没变**，`limit` 也没变（订单类 5/5/5，水车 6，水滴 3，福利箱 1）。
- 新增的 34 个 shareId 与我们无关（活动专属，且需活动开启）。
- → **不需要改任何 shareId 常量或次数上限。**

### 6.4 候选审计 `incompatible` 是假失败（影响：高，可立即修复）

- 控制台 12:06:51 的结果：`candidateVersion=b0b61, compatibilityStatus=incompatible`，
  原因 13 条全部是 `missing-field:c_item.name1:<id>`（id 3112、21590–21593、22590–22593、311201–311204）。
- 复核：这 13 个 id 在 522.0.8 与 522.0.14 中 **`name1` 都是空**（两版逐字节相同），
  只是在**本地旧表 fe15e** 里它们还有 `name1`，于是"基线有、候选没有"被判为不兼容。
- 用真实 522.0.8（7eb77）做基线重跑工程自带审计：
  **`status = compatible`，reasons 0 条，17/17 loader 通过**（结果留档
  [audit-baseline-7eb77.json](runtime/tmp/official-522.0.14/out/audit-baseline-7eb77.json)）。
- → 522.0.14 的数据对现有代码**是兼容的**；卡住的是"选错基线"。

---

## 7. 建议动作（按优先级，供 lead 决策，本代理未做任何修改）

1. **（高）修正基线的来源，而不是继续用 fe15e**：
   `static-config-path.mjs:findLatestStaticConfigFile()` 目前"包引用优先，否则按 16 进制 token 取最大"，
   会挑中内容陈旧但 token 数字更大的文件。合理解法：以"当前本地包 resources-config → g-data 版本"为准；
   本地缺 7eb77 时应下载补齐（或改为与线上一致），而不是退回按 token 猜。
2. **（高）把 522.0.14 的表落到自动化可用的位置**：本代理已把 b0b61 与真实 522.0.8 的 7eb77
   放在 [runtime/tmp/official-522.0.14/data/](runtime/tmp/official-522.0.14/data/)，
   可在评审后走既有候选/激活流程（`prepareGameDataCandidate` + `auditGameDataCompatibility`
   用 7eb77 作 `auditBaselinePath`）正式启用，切勿直接覆盖 `work/g-data.*`。
3. **（中）补 198 个新花 id → 名字映射**：切换数据后 `flower-names.json` 会从 794 条（现有候选审计口径）
   自然补齐；若暂不切表，至少把 23604–23796 的名字合并进花名表，缓解经验保护 partial。
4. **（中）`c_orderCustomerNpc` 新增 5 个 NPC（8–12）+ `$npcId` 扩到 1..9**：
   检查是否存在按 NPC 上界做遍历/校验的代码（`$npcMax=3` 未变，通常无需改，但要确认）。
5. **（低）`c_rwd` 371 行 1117 数量 4→3、`c_item` 3133 新增获取途径、`c_help` 新增 act_linkDance**：
   与自动化无关，若做奖励断言需同步。
6. **（低）文案类变化（c_npc/c_npcDialog/c_npcPlot/c_item 1781）**：只影响 UI 文案与日志可读性。

---

## 8. 复现方式与产物清单

复现命令（只读，node 用 `bin/node/node.exe`）：

```
bin/node/node.exe runtime/tmp/official-522.0.14/download-gdata.mjs        # 下载并校验 7eb77 / 复用 b0b61
bin/node/node.exe runtime/tmp/official-522.0.14/analyze-inventory.mjs     # 表清单对照（338 行→见 out/inventory.json）
bin/node/node.exe runtime/tmp/official-522.0.14/analyze-diff.mjs          # 7eb77 vs b0b61 全表逐字段 diff
bin/node/node.exe runtime/tmp/official-522.0.14/analyze-focus-detail.mjs  # 11 张重点表 0.8→0.14 / 本地→0.14
bin/node/node.exe runtime/tmp/official-522.0.14/analyze-shared-fields.mjs # 共有字段口径 + 新花 id
bin/node/node.exe runtime/tmp/official-522.0.14/analyze-audit.mjs         # 真实基线 vs 陈旧基线 的兼容性审计
```

产物：

| 文件 | 内容 |
| --- | --- |
| [data/g-data.7eb77.text](runtime/tmp/official-522.0.14/data/g-data.7eb77.text) | 真实 522.0.8 配置（7551174 B） |
| [data/g-data.b0b61.text](runtime/tmp/official-522.0.14/data/g-data.b0b61.text) | 522.0.14 配置（7551502 B，候选副本） |
| [data/resources-config-f80f3.json](runtime/tmp/official-522.0.14/data/resources-config-f80f3.json) | 522.0.8 包的资源版本配置（证明 g-data=7eb77） |
| [out/table-diff.json](runtime/tmp/official-522.0.14/out/table-diff.json) | 全表逐字段 diff 明细 |
| [out/focus-detail-diff.json](runtime/tmp/official-522.0.14/out/focus-detail-diff.json) | 重点表两种口径 diff |
| [out/focus-shared-field-diff.json](runtime/tmp/official-522.0.14/out/focus-shared-field-diff.json) | 共有字段口径 + 新字段清单 |
| [out/new-flowers.json](runtime/tmp/official-522.0.14/out/new-flowers.json) | 198 个本地缺失花 id + 名字 + exp/gld |
| [out/audit-baseline-7eb77.json](runtime/tmp/official-522.0.14/out/audit-baseline-7eb77.json) | 真实基线下的 compatible 审计结果 |
| [out/focus-dumps.json](runtime/tmp/official-522.0.14/out/focus-dumps.json) | c_share/c_shop_giftbag/c_orderFlower 等整表转储 |

---

## 9. 风险与未验证项

- **未验证**：本地 9 份 g-data 分别对应的历史 app 版本（无版本标记可查，只能由表数/行数推断"早于 522.0.8"）。
- **未验证**：`c_flower.isBlockPic` 移除（23708/23724/23762）与 `c_flowerVase` 3135 的**业务含义**
  （推测是"图片被屏蔽/审核"标记清零），需要美术/前端侧确认，不影响数值自动化。
- **风险**：本代理只下载了 g-data 与该资源版本配置，**没有**重新下载 522.0.14 整包；
  若官方在 522.0.14 之后又热更了资源版本，`b0b61` 可能已过期（本次以控制台 12:06 候选落盘为准）。
- **风险**：把 7eb77 用作审计基线属于"新口径"，需要 lead 确认是否接受（它确实是当前本地包所引用的版本，
  但与工程里"注册当前基线"的默认逻辑不同）。
- **未涉及**：代码/game.js 侧差异由子代理 official-code-diff 负责，见同目录
  [code-diff.md](docs/specs/2026-12-08-official-update/code-diff.md)（其结论：772 个 `gs.*` 接口与
  1546 个 DS schema 零变化），与本文"配置数值零变化"互为印证。
