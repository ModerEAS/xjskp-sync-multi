# 官方 550.0.7 配置差异与自动化适配分析

- 日期：2026-12-31
- 角色：只读配置差异分析员
- 已读手册：`docs/guides/workflow.md`、`docs/guides/automation.md`、`docs/guides/safety.md`、`docs/guides/code-gates.md`
- 写边界：本次仅新增本报告。未修改业务代码、测试、配置、runtime 状态或设置；未执行 `git add` / `git commit` / `git push`；未发游戏请求、未登录、未启停 worker 或控制台；未自建工作树。
- 隐私口径：本文只使用表名、字段名、计数、相对路径、公开配置编号/名称和公开接口名；不含账号、昵称、凭据或本机绝对路径。
- 证据等级：`[配置]` 为解码官方静态表所得；`[代码]` 为当前工作树或游戏客户端包静态读取所得；`[未验证]` 为尚未做服务端/实机确认。全文是只读分析，不是实机验收。

## 1. 结论摘要

| 主题 | 结论 | 摘要 |
| --- | --- | --- |
| 数据解码与总体结构 | **兼容** | 旧 369 表、46,557 行 → 新 381 表、47,693 行；新增 12 表、无删表；57 表有行或字段变化（12 表新增、45 表修改）。无删除列、无列类型变化；`decodeConfigRows` 可直接读取全部表。 |
| `c_flowerVase` 3144 缺 `coordinate` | **兼容** | 是官方新包里的按行省略，不是解码丢失、不是删列；旧包已有 40 个正编号行省略该字段。旧客户端两套包读取点都有真值保护；自动化运行时没有读取该字段的业务代码；只影响严格兼容审计。当前工作树已出现针对它的可选白名单补丁。 |
| 旧自动化奖励/冷却/资格主表 | **兼容** | `c_shop_giftbag`、`c_orderRwd`、`c_orderCustomerNpc`、`c_benefitBox`、`c_task_dly`、`c_waterwheel`、`c_task_main`、`c_sign` 完全未变；`c_share` 旧行未改；`c_flower` 现有行的经济字段未改；`c_open` 旧条目未改。 |
| 苗寨联动：苗岭花事 | **需适配** | 静态配置让接口结构可确认，但奖励箱来自活动实例任务数据、未写在本表；要协议化须先补活动账本与实机额度证据，本轮不接入。 |
| 苗寨联动：苗锦织绣、苗寨寻芳 | **不可协议化** | 苗锦织绣是卡包/合成/好友交换类玩法；苗寨寻芳是消耗罗盘、随机步数与随机事件玩法。均不满足“确定能拿、免费、无需真人配合/无随机抽取”的自动化边界。 |
| 种花赢真花 / 贺卡加购礼包 | **不可协议化** | 实物奖励（贺卡、实物花束、礼包）要填写收货信息，含概率档位、抽奖式发奖和氪金加购；按红线不触碰。 |
| 师徒系统 `c_mentor*` | **不可协议化** | 接口很多，但核心是两人关系、申请/同意、教学、出师及好友协作；`sys_mentor` 静态 `closed:1`。不采集或提交他者标识。 |
| 巧理花庭 `c_actTidyRoom` | **不可协议化** | 需实时小游戏 `gameStart`/`gameSync` 自证过程；默认产出被下调（整理币 40→20、积分 5000→2600），按现行规则不做小游戏自动化。 |
| 累计充值 `c_rchgSum` / 付费加购 | **不可协议化** | 新增 7 档累计充值回馈及 `sys_rchgSum` 付费门槛；只能真实付费，不做也不建议绕过。 |
| 其他展示/文本/物品目录/跳转/邮件等变动 | **兼容** | 未改变旧自动化读取的奖励、次数、冷却或资格判定；新增邮件/奖励组无独立可领入口证据，不纳入。 |

### 1.1 需要适配的事项（只有以下两类）

1. **严格兼容审计需放行 `c_flowerVase.coordinate` 行级省略。** 当前工作树已有并行写入的未提交改动（`work/game-data-compatibility.mjs` 的 `OPTIONAL_OMITTED_FIELDS` 白名单与说明），并补了 `work/game-data-compatibility.test.mjs`；不是本次改动，也不是旧 HEAD 行为。若整合时丢弃该补丁，旧严格校验会把 3144 报成 `missing-field`。
2. **`c_rchgSum.itemID` 旧行的值形由标量变数组（仅未来读取方需注意）。** 当前自动化非测试代码没有 `c_rchgSum` 消费者，所以本轮无需改业务；以后若要有意读取，需按数组归一化，不能沿用标量假设。

> 说明：截至本报告落盘，工作树中 `work/game-data-compatibility.mjs`、`work/game-data-compatibility.test.mjs` 已有并行未提交修改。本报告只读引用，未改它们。

## 2. 数据口径与总体差异

- 旧基线：`work/g-data.f950a.text`（541.0.24，8,318,604 字节）。新官方数据：`runtime/tmp/official-550.0.7/data/g-data.83c85.text`（550.0.7，8,437,097 字节）。
- 先读 `runtime/tmp/official-550.0.7/out-table-diff.json`，再用 `work/flower-level-config.mjs` 的 `listConfigTables` / `decodeConfigRows` 重算了表名、行数、字段与差异；结果与摘要一致。
- `before.tables=369`、`before.rows=46,557`；`after.tables=381`、`after.rows=47,693`。净增 12 表、1,136 行。`tables` 共 57 项：`added=12`、`changed=45`、`removed=0`。
- 61 行级/字段级统计包含解码器返回的 `id=-1` 默认行；例如 `c_flowerVase` 130 行是 129 个正编号 + 1 个 `-1` 行。`c_orderFlower` 的唯一“改动行”也是 `-1` 默认行，并非真实订单奖励变化。
- 全量字段层：没有 `fieldsRemoved` 或 `colTypeChanged`；有新增列的表为 `c_act`、`c_card`、`c_chatBubble`、`c_deckTerm1`、`c_decorate`、`c_fmlShip`、`c_infoBg`、`c_itemTime`、`c_medal`、`c_rchgSum`。通用解码器按字段映射读取，新增可选字段本身不导致旧消费者失败。

### 2.1 旧自动化重点表核对

| 表 | 旧→新（行） | 差异 | 结论 |
| --- | ---: | --- | --- |
| `c_shop_giftbag` | 20→20 | 完全未变 | **兼容**：免费礼包清单/`shareId`/`dLimit`/`cd` 未变 |
| `c_orderRwd` | 261→261 | 完全未变 | **兼容**：订单奖励档位未变 |
| `c_orderCustomerNpc` | 14→14 | 完全未变 | **兼容**：顾客订单 NPC 条件/次数未变 |
| `c_benefitBox` | 105→105 | 完全未变 | **兼容**：成长之路/福利箱类型、权重、奖励未变 |
| `c_task_dly` | 12→12 | 完全未变 | **兼容**：日常任务奖励/积分未变 |
| `c_task_main` | 701→701 | 完全未变 | **兼容**：主线资格未变 |
| `c_sign` | 61→61 | 完全未变 | **兼容**：签到奖励梯度未变 |
| `c_waterwheel` | 1→1 | 完全未变 | **兼容**：水车桶上限、间隔、奖励编号未变 |
| `c_orderFlower` | 7→7 | 仅 `id=-1` 的 `$boatComeLine`/`$boatBackLine` 画线坐标改；6 个实际行不变 | **兼容**：动画外观，不动订单花艺奖励 |
| `c_orderCustomerNpcPath` | 18→18 | 9 行 `path` 坐标改，行数/字段不变 | **兼容**：动线外观；非法/不存在的奖励条件变化无 |
| `c_flower` | 731→793 | +62 新花；6 个现有行只改外观字段（23723 的 `genusType` 5→1、23728 `isBlockPic` 移除） | **兼容**：现有奖励/成本/时间字段未改；新花全部 `isHide:1`，不得当作普通可种花自动纳入 |
| `c_flowerVase` | 130→139 | +9 花瓶；3019 外观排布改变；3144 少 `coordinate` | **兼容**：见 §3 |
| `c_flowerLvl` | 6,164→6,226 | +62 行，无改/删 | **兼容**：随新花补齐的等级配置 |
| `c_flowerArt` | 1,724→1,879 | +155 行，无改/删 | **兼容**：花艺配方扩充，旧行未改 |
| `c_share` | 101→108 | +102..108，共 7 行；无改/删 | **兼容（旧奖励）**：旧编号和上限未改；新行依赖新系统，见 §4.1 |
| `c_open` | 540→551 | +11 行，无改/删 | **兼容（旧资格）**：旧开关逐值不变；新开关见 §4.1 |
| `c_act` | 177→184 | +8、-1、23 行改字段；新列 `type` | **兼容**：活动登记与展示标签刷新，未直接改旧奖励表 |
| `c_actTidyRoom` | 64→64 | 63 张地图/规则全改、collect 61 改；默认奖励下调 | **不可协议化**：见 §4.5 |
| `c_rchgSum` | 13→20 | +7 档；旧 12 档 `itemID` 标量→数组；默认行加 `$hideItem` | **不可协议化**：付费累计充值，见 §4.6 |
| `c_item` | 8,091→8,445 | +389/-35/202 行改 | **兼容**：字段仅名称/描述/图标/获取途径等展示属性，无库存/期限/可用条件列；以新物品支撑新玩法 |
| `c_itemTime` | 41→43 | +1175/1176/1177、-2206，3 行 `countId` 改绑 | **兼容（结构）**；新增 3 行实物券属 **不可协议化**，见 §4.3 |
| `c_mail` / `c_rwd` | 368→376 / 272→274 | 分别 +8 / +2，无改/删 | **兼容**：新增邮件/奖励组没有新自动领取入口，见 §4.7 |

## 3. `c_flowerVase` 3144 的 `coordinate` 缺失：官方省略，运行时安全

### 3.1 配置证据 `[配置]`

- 表结构没有删列：`c_flowerVase` 的字段映射仍含 `coordinate`；`out-table-diff.json` 对该表 `fieldsRemoved=[]`。
- 旧版正编号 129 行：89 行显式有 `coordinate`，40 行没有；新版正编号 138 行：89 行显式有，49 行没有。**旧版本来就大量省略**，不是 550.0.7 首次出现。
- 3144：旧版显式 `[0,20]`（数组长度 2）；新版解码对象没有该键，其余 `flowers`/`flowerVaseType`/`flowerPos`/`ratio`/`scale`/`achExpAdd`/`shareId`/`isHide` 等逐值不变。不是空数组、不是 `null`。
- 新增 9 行 `3148..3156`：`3149` 显式带坐标；其余 8 行省略。计入 3144 后，新包无 `coordinate` 的正编号行共 49 个。
- 9 个新增花瓶全部 `shareId:6`、`isHide:1`；新旧全部正编号行都是 `shareId:6`。所以不会开启新分享奖励配置，也不改变首次花艺分享按 `artId` 的判定。
- 另一变动行 3019 只改 `flowers`、`flowerVaseType`、`flowerPos` 的展示排布；`shareId`、`achExpAdd` 等未变。

**判断：官方按行省略可选外观坐标。** 依据是原始新数据该行不存在该键、表仍声明字段、旧包已有 40 个同字段省略行，且客户端早有真值保护；不是本地解码器/同步丢字段。所谓“官方故意”只能从模式和客户端约定判断，无法读官方意图；可以高置信地按“可选字段省略”处理。

### 3.2 运行时消费者 `[代码]`

- **自动化运行时：无业务消费者。** 在 `work/**/*.mjs`（排除测试与兼容模块）搜索 `c_flowerVase` / `coordinate`：只有 `work/flower-art-first-share-reward.mjs`、`work/garden-share-reward-line.mjs` 的说明文字和 `work/sync-static-config-audit.mjs` 的计数表名；`work/flower-level-config.mjs` 的行解码遇缺失值只是不写该属性，不会报错。
- **游戏客户端：有 3 个外观读取点，但全部带保护。** `work/game-pkg-latest/tar/game.js`（单行压缩包）约字符位 1,173,875 / 2,560,686 / 5,383,054；旧包 `work/game-pkg/tar/game.js` 同构在约 828,495 / 1,850,345 / 3,845,353。
  1. 花架/花瓶详情图标：`s.coordinate && (r._x = ..., r._y = ...)`，缺失时直接跳过，保留原默认。
  2. 图鉴/花架列表：先置 `x=0, y=-125`，再用 `coordinate` 覆盖；随后 `getFlowerDbScale(..., undefined, ...)` 内部先把 `undefined` 归一为 `null`，不访问下标。
  3. 背包/图鉴格子：默认 `x=-70, y=-10`，`if (_.coordinate)` 为假才不追加偏移。
- 因此缺坐标不会造成客户端异常；它只表现为 3144 用客户端给未配置坐标的默认摆放。旧版已有 40 个同类行，这条约定早已存在。

### 3.3 适配结论与建议

- **运行时：兼容。** 不建议给 3144 补一个伪造的 `[0,20]`，也不要改游戏客户端或自动化业务；保留官方缺失即可。
- **兼容性审计：需适配。** HEAD 的 `work/game-data-compatibility.mjs` 原先把非空字段丢失报 `missing-field`；当前工作树已加入 `OPTIONAL_OMITTED_FIELDS = new Set(["c_flowerVase.coordinate"])` 并在 `auditDependentFieldTypes` 放行，同时有回归测试。这比全表忽略坐标更窄。整合时保留该改动即可。

## 4. 新增与变化活动逐项分析

### 4.1 `c_share` 新 7 行与 `c_open` 新 11 行 `[配置]`

`c_share` 原有 101 行（含 `id=-1`）不变；新正编号 102..108。七行共同：`limitType=1`（按日）、`limit=999`、无 `cd`/`rwWay`/`shareVideoConv`/`hasVideo`。领取总线仍是现有 `gs.usr.share {shareId, ext}`；新增行本身不改变旧编号的奖池或日限。

| shareId | tag | openId | 新行特有字段 / 奖励 | 判断 |
| ---: | --- | --- | --- | --- |
| 102 | `sharingRecruitApprentice` | `share_sysMentor` | 无显式奖励、无 `hasShare` | **不可协议化**：收徒关系/首次收徒 |
| 103 | `sharingSeekMentor` | `share_sysMentor` | 无显式奖励、无 `hasShare` | **不可协议化**：拜师关系 |
| 104 | `sharingMedalBestie` | `share_sysMedalBestie` | `hasShare=1`，无显式 `award` | **不可协议化**：闺蜜打卡/社交 |
| 105 | `sharingFmlAnnualShow` | `share_fmlAnnualShow` | `hasShare=1`，无显式 `award` | **不可协议化**：公会年度总结海报；客户端有 `UT.share(105,{opType:2},...,{base64})` 直调，依赖生成海报和平台分享 |
| 106 | `sharingGraduate` | `share_sysMentor` | `award=[[1,10]]`（10 元宝），无 `hasShare`、无次数外额外条件 | **不可协议化**：需出师关系解锁；仅配置奖励不等于可独立调用 |
| 107 | `sharingMulitRealFlowerWw` | `act_realMultiPro` | 无显式奖励 | **不可协议化**：旺旺联动/实物活动 |
| 108 | `sharingApprenticeGraduation` | `share_sysMentor` | `award=[[1,10]]`（10 元宝） | **不可协议化**：徒弟出师关系 |

补充：在最新客户端包对 `.share(数字)` 做字面量扫描，新编号里仅 105 命中；其余 6 行未按数字字面直接命中（可能由配置/服务端/新 UI 触发，未实证）。没有证据可把它们当作独立每日可领项；`106/108` 即使有 10 元宝 `award`，触发资格需要师徒出师，静态配置看不到可领状态，不得直接发请求。

`c_open` 新增 11 条、旧条目零修改（`sysNumber` 1294–1300 及 157–160）：

| id | 公开条件字段（原文数值） | 判断 |
| --- | --- | --- |
| `act_miao` | `cnd=[["$mainTask","800001"]]` | **不可直接协议化**：苗寨联动总入口需主线；未满足时 11001/11002/11003 都不可用（客户端 `isOpen` 还要求显示活动存在） |
| `act_realMultiPro` | `lvl=1` | **不可协议化**：种花赢真花；真实奖品 |
| `act_realFlowerAddMore` | `lvl=1` | **不可协议化**：1 元实物加购 |
| `sys_mentor` | `lvl=18`，`closed:1` | **不可协议化**：师徒系统静态关闭标志 |
| `sys_rchgSum` | 原文 `cnd=[["$lvl","30"],["$rchgSumExp","80000"]]`、`isCndOr=1`、`closed:1`（无独立 `lvl` 字段） | **不可协议化**：累计充值 |
| `sys_rchgSumHide` | `lvl=1` | **兼容（展示开关）**：充值/显隐 UI，不提供奖励 |
| `act_miaoNotice` | `cnd=[["$mainTask","50001"]]`，`ext` 指向任务 `800001` | **兼容（通知）**：不提供奖励 |
| `share_sysMentorFirstApprentice` | `lvl=1` | **不可协议化**：收徒首次分享资格 |
| `share_sysMentorFirstMentor` | `lvl=1` | **不可协议化**：拜师首次分享资格 |
| `share_sysMedalBestie` | `lvl=1` | **不可协议化**：闺蜜打卡分享资格 |
| `share_fmlAnnualShow` | `lvl=1` | **不可协议化**：公会年度总结分享资格 |

（`sys_rchgSum` 的 `cnd` 有两项且 `isCndOr=1`；本报告不推断客户端对 OR 的具体求值语义，只记录原值。）

`c_openCnd`：+`$rchgSumExp`（累充经验值解锁，注释字段即此意）；`c_jumpCnd`：+208–212 分别指向苗锦华章（11002）、师徒系统、种花赢真花（4205）、苗令花事（11001）、苗寨寻芳（11003）；均为入口/提示，不带独立奖励。

### 4.2 苗寨联动（`c_open.act_miao` 主线 800001 门槛后）

`c_act` 中新增并 `isAct:1`：11001 苗岭花事、11002 苗锦织绣、11003 苗寨寻芳。三张主表/辅助表共新增 5 张：`c_actMiaoFloralAffairs` 1 行、`c_actMiaoTravelCard` 3 行、`c_actMiaoTravelEvent` 15 行、`c_actMiaoTravelMap` 91 行、`c_actMiaoTravelShowcase` 6 行（行数含默认行）。

#### 4.2.1 苗岭花事（11001）— **需适配（协议化候选，不立即接入）**

- **配置**：`c_actMiaoFloralAffairs` 只有默认行 `-1`：`$itemId1=1840`（苗岭清泉）、`$progress=1`、`$maxNum=100`、`$bigShow=23809`（新花展示），`dewRate=[[1,50],[2,55],[3,60],[4,125],[5,200]]`。
- **接口** `[代码]`：`gs.actMiaoFloralAffairs.enter {batchId}`；`useItem {batchId,count}`；`recv {batchId,idx}`。客户端 `getRestNum = max(100 - landGetHist[itemId],0)`；`getProgress=1`；`dewRate` 按花等级映射（>5 取最高档200，命中精确档优先）；未发现独立倒计时字段，重置周期/每日归属由活动实例决定 `[未验证]`。
- **奖励**：静态表没有固定奖励数组；客户端 `getBoxItemList` 从活动实例 `getReachItemListByCtrl` 读取，`recv` 以 `idx` 领箱。`$bigShow=23809` 是展示花编号，不能当作可领奖励。
- **判断**：没有扫码/真人/随机抽奖证据，协议形态简单；但缺少可领箱档位、每档奖励、免费/付费来源与账号是否已解锁 800001 的证据。**本轮需适配，不自动实现**：若后续有活动账本，先只读 `enter`，逐箱记账，单轮/每日上限 fail-closed；绝不能仅凭此表批量 `useItem`。

#### 4.2.2 苗锦织绣（11002）— **不可协议化**

- **关联配置**：`c_deckTerm1` 新增 1 行 `id=11002`（2→3 行）；新增列 `actFirst,actSum,firstprice,lucky,price` 在该行有值：`deckBag=[1844]`、`lucky=80`、`actFirst=[15,20]`、`actSum` 为 5 档累进数组、`mailId=923`、`mailId1=924`、`noticeFlower=[21806..21810]`。同包 `c_deck1` 旧61→新121（+60）、`c_deckBook1` 旧13→新25（+12）；这些是大池子，不能仅据新增行精确断言全都归该活动，但 `c_deckTerm1(11002)` 被客户端 `getActMiaoJewelryCtrl` 读取。
- **接口** `[代码]`：`miaoJewelry` 继承 `ActDeckBaseCtrl`，实际请求前缀 `gs.miaoJewelry.*`：`enter {batchId}`；`recvBoxReward {batchId,boxId}`；`getTradeCntMaxFrds {batchId}`；`tradeCard {batchId,dstUid,deckId,exDeckId}`；`cancelTrade {batchId}`；`acceptTradeInv {batchId,dstUid}`；`rejectTradeInv {batchId,dstUid}`；`recvExchangedCard {batchId}`；`openCardPack {batchId,count}`；`reforge {batchId,consume}`；`recvRepeatRwd {batchId}`。`dstUid` 是其他玩家标识，不在报告或日志中展开。
- **奖励/次数**：有 `recvBoxReward`、`recvRepeatRwd` 及重复部件转邮件机制（`c_mail` 923/924 为重复部件/珍品盒转化，`c_share` 107 为联动分享）；具体奖池在卡牌/卡册动态状态，新增表未提供固定奖励清单。`lucky=80` 等不应当作可拿收益估算。
- **判断**：抽卡包、重铸、与他人换卡/接收好友交换是高风险随机+多人协作。**不可协议化**，也不提供参数/调用建议。

#### 4.2.3 苗寨寻芳（11003）— **不可协议化**

- **接口** `[代码]`：前缀 `gs.actMiaoTravel.*`，全部请求：`enter {batchId}`；`roll {batchId}`；`dealEvent {batchId,idx}`；`giftBuy {batchId,giftId,count}`；`useCard {batchId,itemId,tileId}`。客户端 `isOpen` 要求 `act_miao` 与活动 11003 同时开放。
- **主配置** `c_actMiaoTravelMap`：90 个正编号节点（1–76 常规、1001–1014 隐藏）+ 默认 `-1`。默认行：`$startId=1`、`$endPointId=76`、`$completeId=[1,1010]`、`$consume=[1842,1]`（罗盘）、`$initEnergy=[1842,5]`、`$randomRoll=[1,2,3,4,5,6]`、`$baseReward=10`、`$completeReward=[[1,50],[7,50]]`（元宝50、水滴50）、`$hiddenPath` 两条（到 1001–1007 阈值50；到1008–1014阈值12）、`$hiddenPity=[[1,5000],[2,10000]]`、`$points=1843`、`$change=[11,350]`、`$change2=[3500,11,35]`、`$mailId=922`、`$noticeId=1103`、`$noticeItem=21808`。
- **事件配置** `c_actMiaoTravelEvent`：14 个正编号事件（`type` 1–8；type1×6、type2×2，其余各1）。奖励包括 `[[1001,10..235],[1002,10..235]]`、`[[7,20]]`、`[[1845,1]]`、`[[1849,1]]`、`[[1842,3]]`、`[[7,25]]` 等，权重 `wgt`；type2/3 有 `delayTime=30`；默认行的 `$mysteryShopList=[1,2,3,4]`、`$eventCost=[[1,50],[1,50],[1,50]]`（元宝50×3）、`$flowerCost=5`、`$flowerGrade=[[2,3],[1]]`、`$buff=[[3,5000,5000],[3,10000,5000]]`。
- **用卡** `c_actMiaoTravelCard`：`1845` `value=[1,2,3,4,5,6]`（金罗盘卡，指定接下来6格一格）；`1849` `value=[3,10000]`（金蝶卡，接下来3次寻芳积分翻倍）。消耗/次数：未见独立每日次数或冷却字段，主要靠罗盘 1842 每步耗1、初始5；随机数1–6、隐藏路线保底、随机事件。
- **展示/辅助** `c_actMiaoTravelShowcase`：6 行（5 展示项 + 默认行）。5 项 `totalProgress=3500`，`completeReward` 依次为 `1002/1001/7/1001/1002` 的 50 个 + `[11,18888]`（金币18888）；默认行 `$freeCount=1`、`$progress=100`、`$reward` 为 7/1001/1002 各20、权重3333/3333/3334、`$maxCompleteReward=3`。该表在最新客户端只命中配置白名单，未找到直接读取点；不能据此认定独立协议或可领。
- **判断**：本质是消耗活动道具走随机步数+随机事件+积分兑换；不是确定能拿的到达型奖励。按“抽奖/随机负期望不做”和“不试玩随机过程”，**不可协议化**。

### 4.3 种花赢真花（4205）— **不可协议化**

- **配置与资格**：`c_act` 新增 4205 种花赢真花（无 `isAct`/`type` 便利字段）；`c_open.act_realMultiPro` 新增，`lvl=1`。`c_actRealMultiProbFlower` 仅 1 个默认行：`$realFlowerLv=1`、`$realFlowerMoney=0`、`$realFlowerShare=0`、`$realFlowerTime=10`、`$realFlowerTime2=40`、`$realFlowerItem=[1176,1177,1175]`、`$flowerProbability=[5,6,7,8,10]`、`$flowerProbability2=[10,12,14,16,20]`、`$perProbability=[3333,3333,3333]`、`$perProbability2=[2500,2500,5000]`、`$itemLimitTime=259200`（秒，72小时）、`$TaskOpenId=60001`。
- **概率模板** `c_actRealMultiProbFlowerTemplate`：25 行=24 档+默认。默认 `$valueRange` 13 段（1..10000）；`$dailyTimes` 按段 10,14,16,16,20,20,22,22,24,24,24,24,24；`$eachLowFloRange`、`$eachHighFloRange` 各13段；`$weightJudgeValue` 10个数（500/1000/2000）；`$eachMinute=[0,59]`。24 档 `plan1..plan13` 是权重/方案配置（最高出现2000），不应把它当直接可领次数。
- **接口** `[代码]`：`actRealMultiProbFlower` 继承通用活动基类（`enter`、`recv`、`giftBuy`、`getBigLogList` 等）。客户端显式类型参数只登记 `gs.actRealMultiProbFlower.getBigLogList {batchId}`；面板只调用该只读榜单。没有根据静态表找到可安全自动完成的专用领取/抽奖方法；不得因为活动名字或档位自行尝试。
- **奖励=实物**：`c_item` 中 `1175` 旺旺大礼包、`1176` 真花贺卡/实体花束、`1177` 光萤草贺卡，均为 `type:2` 实体/需填收货信息类；`c_itemTime` 新增 1175–1177 均 `type:1, realItem:1, actTemplate:4205, showTime:259200, tokenType=108/100/107, countId=1862/1863/1864`。
- **关联变化**：`c_itemTime` 另增 `2206` 删除、改绑 `1105/1170/1171` 的 `countId`（1851/1859/1860，纯展示/计数映射）；`c_open.act_realFlowerAddMore` 是 1 元实物加购，`c_act` 新增 4288 贺卡加购礼包。
- **判断**：涉及实体奖品、收货信息、概率抽取与付费加购，**不可协议化**；不要自动化，也不要把奖品写进普通资源期望。

### 4.4 师徒系统（`c_mentor*`）— **不可协议化**

- **资格**：`c_open.sys_mentor` 新增，`lvl=18, closed:1`；`c_act` 无新 1100x 师徒行；`c_share` 102/103/106/108 依赖它。
- **接口** `[代码]`（14 个，`gs.mentor.*`；均从客户端 `request2` 字面量核实）：`enter {}`；`apply {dstUid,type}`；`agree {applyUid,type}`；`reject {applyUid,type}`；`dissolve {apprenticeUid}`；`clearCd {}`；`recvTask {taskId}`；`recvGrade {idx}`；`upgradeGift {apprenticeUid}`；`graduate {}`；`teachRecv {}`；`recvLvl {lvlId}`；`publish {type,text}`；`getTag {uids}`。其中 `dstUid`/`applyUid`/`apprenticeUid`/`uids` 涉及其他玩家标识，绝不采集打印。
- **`c_mentor`**（11 个正编号 0..10 + 默认行）：`id0` 无奖励；`id1..10` 的 `rewards` 均为 `[[1,100],[957,10]]`（元宝100 + 随机培育材料10），`needPoint` 100..1000 每档+100，颜色档1/2/3/4。默认行：`$mentorLvl=35`、`$mentorFlower=150`、`$apprenticeLvl=35`、`$apprenticeCap=3`、`$cdSec=43200`（12小时）、`$offlineDay=7`、`$clearCdCost=1`、`$teachLvlMax=35`、`$teachWeekExp=500000`、`$teachExp=10000`、`$dailyApplyMaster=150`、`$dailyApplyApprentice=150`、`$applyShowLimit=10`、`$friendApplyChar=24`、`$recruitChar=42`、`$teacherPoint=1243`、`$giftBackMailId=2069`、`$pointMailId=2070`。
- **`c_mentorTask`**（46行=45任务+默认）：`label` 1..7，`idx` 分段，`type` 任务码，`value` 目标次数，`score` 2/3/5。默认：`$scoreId=1816`、`$labelMax=7`、`$labelUnlock=[1..7]`、`$grade=[12,35,50,75,100]`、`$gradeReward=[[[1001,50]],[[957,5]],[[1,25]],[[1002,50]]]`（4组/5阈值，未在客户端找到一一对应消费证据，别自行配对）、`$giftGrade=100`、`$giftRewards` 两组（第一组 `[[1,200],[7,200],[1001,200]]`；第二组 `[[1020,1],[8104,1],[1,200],[7,200],[1001,200]]`）、`$giftBasePoint=100`、`$giftCost=[1242,1]`、`$shopId=8001`。
- **`c_mentorRate`**（4档+默认）：评级 B/A/S/SS，分数区间 0–100/101–200/201–300/301–400，原始 `rate` 为 10000/11500/13000/15000（具体倍率换算未做实机确认）。`c_mentorResume`（4项+默认）：`key=fmlRace, flowerArt, flowerNum, charm`，`scoreMax=100`，各有分段 `rule`。两者是评分展示/倍率，不是独立领奖入口。客户端直接读取 `c_mentorRate(1..4)`；`c_mentorTask` 等多数只出现在配置白名单，静态包内消费证据有限。
- **判断**：奖励多与 12 小时关系冷却、收徒/教学/出师等两人行为绑定，还要访问或发布其他玩家标识；不符合“单账号、确定能拿、无需真人配合”。**不可协议化**；不因 `recvTask`/`recvGrade` 等存在纯领奖接口就自动接入，因为前置进度只能靠关系行为产生，且静态已 mark closed。

### 4.5 `c_actTidyRoom`（巧理花庭/5605，`c_act.redCtrl=act_tidyRoom`）— **不可协议化**

- **范围**：64 行（63 张地图表 + 默认行）全部有变动。字段分布：63 行 `map`、`rule` 全改；61 行 `collect` 改；默认行 `$itemType`（大数组）改写、`$reward1`、`$reward2` 下调。其余默认字段未变：`$rounds=[[1,3],[4,6],[7,9],[10,9999999999]]`、`$newRounds=[1,2,3]`、`$rate=[1,5,10,25,100]`、`$boxRwd` 8项、`$scoreNeed` 4档、`$shareId=[93..97]`。
- **奖励变化**：`$reward1: [[1667,40]]→[[1667,20]]`（整理币减半）；`$reward2: [[1666,5000]]→[[1666,2600]]`（积分 5000→2600，-48%）；`$boxRwd` 等未改。`1663` 体力、`1664` 悔步、`1665` 装满、`1668` 奖励宝箱是道具名。
- **接口** `[代码]`：`gs.actTidyRoom.enter {batchId}`；`gameStart {batchId,rate}`；`gameSync {batchId,rate,opType,args}`；`revive {batchId,rate}`；`gameOver {batchId,rate}`；`openBox {batchId,num}`；另有仅测试/开发声明的 `testGameStart {batchId,rate,mapId}`（不应调用）。
- **判断**：这是实时小游戏过程，需要按地图规则自己计算操作并同步；按自动化手册“小游戏自算分、自动答题类明确不做”，**不可协议化**。产出还下降，更不应纳入。

### 4.6 `c_rchgSum`（累计充值）— **不可协议化**

- 13→20 行：新增 `id13..19` 共 7 档，`openId=sys_rchgSum`，`value` 分别为 12000/16000/20000/25000/30000/40000/50000；`reward` 条目数分别 4/37/4/4/4/8/4（大礼包型奖励，非普发免费领取）。
- 旧 1–12 行只把 `itemID` 从单个数字规范成单元素数组（如 1204→[1204]）；默认行新增 `$hideItem` 14项。`c_open` 同步新增 `sys_rchgSum`（lvl30,`$rchgSumExp`80000,closed1）和 `sys_rchgSumHide`；`c_openCnd` 新增 `$rchgSumExp`。`c_jump`/`c_jump_step`/`c_itemJump`/`c_help` 的增量是这些新功能的入口/说明。
- **判断**：累计充值回馈 + 实物/付费加购都要求真钱，**不可协议化**。仅从静态数据也能看出不是零成本到达型奖励；未验证具体充值货币单位。

### 4.7 邮件、通用奖励及其他非自动化变动

- `c_mail` +8：`461`（闺蜜打卡奖励）、`920`、`921`、`922`（苗寨寻芳道具转化）、`923`、`924`（苗锦织绣重复部件/珍品盒转化）、`2069`、`2070`（师徒退师/出师礼）；都带 168 小时 `hours` 且没有 `$reward` 字段。`c_rwd` +2：`5007→mail920`、`5008→mail921`，分别含 4 项奖励；`920/921` 是联动/外部礼包，邮件配置本身不证明账号有资格，不建议靠邮件名触发领取。**结论：兼容（数据读取）；新奖励不列入可协议化**。
- `c_item`/`c_flowerVase`/`c_actTidyRoom` 等已在前文。其他变动（完整计数见附录）都是展示资源、皮肤、UI 提示、引导、音效等：**兼容**，无奖励/冷却判定变化。
- 新增但缺少可核实静态配置的 `c_act` 登记：`5115 枣香啾趣`、`5324 夜梦花庭召回`、`5325 花泉豚趣`（都是仅 `isAct:1` 的名字行）以及 4205/4288（已在 §4.3 归实物）。这三个没有找到同名新增表、奖励数组或专属接口，故**不可协议化（本轮证据不足、不纳入）**；不要凭名字发请求。

## 5. 实施建议（按优先级）

1. **保留/吸收现有兼容白名单改动**：只放行 `c_flowerVase.coordinate` 的行级缺失，不扩大成忽略整个表；回归覆盖 3144 缺坐标、3141 等旧缺坐标、以及其它字段缺失仍旧报错。结论：**需适配（审计层）**；运行时 **兼容**。
2. **旧自动化无需因 550.0.7 调整默认开关、接口、冷却或请求额度**：本次核到的旧奖励/冷却/资格表逐值不变，旧 `c_share` 行、`c_open` 条目也未变。不要重跑或放宽任何实机策略。结论：**兼容**。
3. **本轮不新增自动化入口**：苗锦织绣、苗寨寻芳、真花/加购、师徒、巧理花庭、累计充值均标 **不可协议化**；其中只有 `c_share 106/108` 有 10 元宝静态奖励，但需要出师关系，不是独立可领。不要把它们写进自动化契约或默认开关。
4. **苗岭花事可作为后续只读调研项**：先以测试号查 `c_open.act_miao`/主线 800001/活动实例 `getReachItemListByCtrl` 是否可得，再评估每日获取、奖励净值和 `recv` 存量；在此之前保持不接入。结论：**需适配**，需先补证，而不是现在写请求。
5. **花种策略提醒**：新增 62 种花全部 `isHide:1`，不能把它们当已开放花种或自动选入订单/种植；现有 23723 的 `genusType` 5→1、23728 `isBlockPic` 移除属于分类/展示变化，当前非测试自动化代码未直接读 `genusType`，故不改业务；若后续有按类别选花逻辑，再审新分类。结论：**兼容**。
6. **文档/状态**：本报告只分析配置，未实机；任何新的协议行为仍须走契约登记、经验归类、打包、语法/类型门禁，并由主流程另行验收。

## 6. 复现与证据索引

- 摘要：`runtime/tmp/official-550.0.7/out-table-diff.json`（先读）；辅助脚本 `runtime/tmp/official-541.0.24/audit-and-diff.mjs`、新包 `runtime/tmp/official-550.0.7/audit-and-diff.mjs`；解码 `work/flower-level-config.mjs` 的 `listConfigTables`/`decodeConfigRows`。
- 旧/新数据：`work/g-data.f950a.text` / `runtime/tmp/official-550.0.7/data/g-data.83c85.text`。
- 坐标消费：`work/game-pkg-latest/tar/game.js`（约字符 1,173,875 / 2,560,686 / 5,383,054 及 `getFlowerDbScale` 约795,717）；旧副本 `work/game-pkg/tar/game.js`（约828,495 /1,850,345 /3,845,353）。
- 安全/兼容：`work/game-data-compatibility.mjs` 当前工作树白名单（并行改动）；`work/flower-art-first-share-reward.mjs` 与 `work/garden-share-reward-line.mjs` 仅注释说明，`work/sync-static-config-audit.mjs` 只做行数统计。
- 活动接口：客户端 `work/game-pkg-latest/tar/game.js` 中 `mo.DS.setSingle("G.GS.*IArg_*",...)` 与各 `request2("gs.<iface>.<method>",{...})`；`c_jumpCnd` 208–212、`c_help` 新条目标题与配置 ID 相互印证。
- 本报告中数字来自只读 Node 脚本统计，未写 `runtime/` 或配置；未执行门禁/测试（只读文档任务）。

## 附录 A：57 张变动表完整清单（行数含默认行）

| 表 | 旧→新 | 变更摘要 | 结论 |
| --- | ---: | --- | --- |
| c_act | 177→184 | +8/-1，23改；新增 type | 兼容（活动登记） |
| c_actMiaoFloralAffairs | 0→1 | 新表，1默认行 | 需适配 |
| c_actMiaoTravelCard | 0→3 | 新表，2正行+默认 | 不可协议化 |
| c_actMiaoTravelEvent | 0→15 | 新表，14正行+默认 | 不可协议化 |
| c_actMiaoTravelMap | 0→91 | 新表，90正行+默认 | 不可协议化 |
| c_actMiaoTravelShowcase | 0→6 | 新表，5正行+默认 | 不可协议化 |
| c_actRealMultiProbFlower | 0→1 | 新表，默认行 | 不可协议化 |
| c_actRealMultiProbFlowerTemplate | 0→25 | 新表，24档+默认 | 不可协议化 |
| c_actTidyRoom | 64→64 | 全部改动，默认奖励下调 | 不可协议化 |
| c_attribute | 22→23 | +1 | 兼容（内容） |
| c_card | 10→10 | 1改，新增展示列 | 兼容（展示） |
| c_chatBubble | 51→53 | +2，1改，新增展示列 | 兼容（展示） |
| c_chatHeadRim | 112→116 | +4 | 兼容（外观） |
| c_deck1 | 61→121 | +60 | 不可协议化（苗锦织绣牌池） |
| c_deckBook1 | 13→25 | +12 | 不可协议化（苗锦织绣卡册） |
| c_deckTerm1 | 2→3 | +11002；+5新列 | 不可协议化 |
| c_decorate | 310→311 | +1，73改，新增4列 | 兼容（装饰展示） |
| c_decorateSuit | 16→16 | 3改 | 兼容（装饰展示） |
| c_decorateSupply | 0→2 | 新表，2行 | 兼容（装饰供给） |
| c_emoji | 36→37 | +1 | 兼容（展示） |
| c_fashionSuit | 107→107 | 7改，+10新列（含 unitId 变更） | 兼容（外观） |
| c_fashionUnit | 671→671 | +33/-33替换 | 兼容（外观目录） |
| c_flower | 731→793 | +62；6改 | 兼容（旧经济字段未变） |
| c_flowerArt | 1724→1879 | +155 | 兼容（内容） |
| c_flowerLvl | 6164→6226 | +62 | 兼容（内容） |
| c_flowerVase | 130→139 | +9；3144缺坐标、3019外观 | 兼容 |
| c_fmlShip | 8→10 | +2，5改，新增列 | 兼容（外观） |
| c_fmlTitle | 7→9 | +2 | 兼容（称号） |
| c_guide_soft | 161→164 | +3 | 兼容（引导） |
| c_head | 105→108 | +3 | 兼容（头像） |
| c_help | 314→324 | +10 | 兼容（帮助文本） |
| c_infoBg | 6→6 | 1改，新增展示列 | 兼容（展示） |
| c_item | 8091→8445 | +389/-35，202改 | 兼容（物品展示目录） |
| c_itemJump | 244→249 | +5 | 兼容（跳转） |
| c_itemTime | 41→43 | +1175/76/77，-2206，3改 | 结构兼容；新增实物券不可协议化 |
| c_jump | 301→312 | +11 | 兼容（跳转/入口） |
| c_jumpCnd | 199→204 | +5（208–212） | 兼容（条件展示） |
| c_jump_step | 145→148 | +3 | 兼容（跳转步骤） |
| c_mail | 368→376 | +8 | 兼容（无自动领取） |
| c_mainIcon | 214→216 | +2，2改 | 兼容（入口图标） |
| c_medal | 16→16 | 5改，新增 bestieRwd | 兼容（勋章展示） |
| c_mentor | 0→12 | 新表 | 不可协议化 |
| c_mentorRate | 0→5 | 新表 | 不可协议化（评分展示） |
| c_mentorResume | 0→5 | 新表 | 不可协议化（评分展示） |
| c_mentorTask | 0→46 | 新表 | 不可协议化 |
| c_msgCode | 1748→1836 | +88 | 兼容（文本） |
| c_open | 540→551 | +11 | 兼容（旧条目未变） |
| c_openCnd | 15→16 | +$rchgSumExp | 兼容（条件文本） |
| c_orderCustomerNpcPath | 18→18 | 9条路点 | 兼容（外观） |
| c_orderFlower | 7→7 | 仅-1默认行航线 | 兼容（外观） |
| c_rank | 23→24 | +1 | 兼容（榜单展示） |
| c_rchgSum | 13→20 | +7档；旧12行itemID数组化；默认+$hideItem | 不可协议化 |
| c_rwd | 272→274 | +5007/5008 | 兼容（无自动入口） |
| c_share | 101→108 | +102..108 | 兼容（旧行未变）；新行不可协议化 |
| c_sound | 522→532 | +10 | 兼容（音效） |
| c_sysMsg | 107→114 | +7 | 兼容（文案） |
| c_title | 160→163 | +3 | 兼容（称号） |

结论分类统计（按本报告主题，不是机械按表数）：兼容=旧自动化主表和纯展示/内容扩充；需适配=严格审计白名单与苗岭花事后续补证；不可协议化=苗锦织绣、苗寨寻芳、真花/加购、师徒、巧理花庭、累计充值及其附属实物/分享资格。

### 附录 B：待核实与风险

- **[未验证]** 所有新增活动的服务端实际开放状态、个人账本/奖励档位、错误码、每日/周期重置时间。本报告只有静态配置和客户端字面量，没有发请求、没有登录。
- **[未验证]** `c_actMiaoTravelShowcase`、`c_mentorTask` 多数行在客户端包只出现在配置白名单，可能由动态模板/服务端读取；不要把“接口字符串存在”当“当前账号能领”。
- **[未验证]** `c_act` 4205/4288、5115/5324/5325 的展示/开放含义仅凭登记行推断，未查活动实例；不纳入自动化。
- **风险**：若误把 `isHide:1` 的 62 个新花种当成可种植目标，会引入未开放内容；若给 3144 手工补坐标会制造与官方不一致的本地伪配置；若仅凭 c_share 106/108 的 `award=[[1,10]]` 就调用 `gs.usr.share`，可能给异常账号触发条件不满足或滥用信号。均应避免。
- **变更边界**：本轮仅文档，不承诺实现、不承诺实机，不提供请求预算；后续若进入实现须另立任务。
