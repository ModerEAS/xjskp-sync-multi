# 官方 541.0.24 → 550.0.7 代码差异只读审计

已读手册：`docs/guides/workflow.md`、`docs/guides/automation.md`、`docs/guides/safety.md`、`docs/guides/code-gates.md`。

本次为只读代码差异分析，未修改业务代码、测试、配置、runtime 状态或开关，未发游戏请求，未执行 Git 写操作。

## 1. 结论摘要

| 分类 | 结论 | 证据 |
| --- | --- | --- |
| **兼容** | 现有自动化的代码契约保持兼容；既有接口、既有 IArg 与既有响应字段均未被删除，既有审计结论可复现。 | 90/90 个活跃契约接口新旧两侧都存在；77/77 个 schema 型契约接口的 IArg 字段在新旧两侧完全一致；4 个 reference 按契约设计排除。旧字面量接口 787 个全部保留，旧动态接口 617 个全部保留；旧 schema 名称 0 删除、既有字段 0 删除。既有审计 `contract.compatible=true`、`cross.status=compatible`，原因数均为 0。 |
| **需适配** | ① `G.IActGiftCfg` 两个既有字段序号被官方改动，旧序号存在重用；若本地消费/缓存按旧序号解码，需要改用新序号。② 新增活动/系统若纳入自动化，需要按新接口重新登记契约并逐项验证；现有自动化未引用这些新接口。 | 详见 §4、§5。现有 `work/` 源码无 `G.IActGiftCfg` 消费者（只在游戏包文件中命中），所以当前自动化流程不受该项影响。 |
| **不可协议化** | ① `FmlRaceSummary` 只有读取接口 `getInfo`，没有任何领取/领取记录写入接口，展示出的称号/排名等线索不能据此协议化领取。② `actRealMultiProbFlower` 明确可证的只有读取大奖记录的 `getBigLogList`；其基类模板给出的其余写接口名没有新增 IArg 或调用点佐证，暂不可按协议化处理。③ 客户端空态按钮 `PFriendMentorEmptyPanel._tap_btn_mentor` 仅打印日志，不是协议入口。 | 详见 §5 各条；没有现成请求接口的部分不建议靠猜测调用。 |

**一句话：**550.0.7 相对 541.0.24 是“旧契约保持不变 + 多个新活动/新系统接口与模型新增 + 一个旧配置模型字段序号修正”的更新。旧自动化不因接口删除或 IArg 变更而失效；不能把“兼容”误读成“新版所有 schema 都没变”。

本次未发任何游戏请求，未做服务端实测；以下“可用/可实现”只表示客户端代码里存在对应的请求方法，不代表服务端一定接受或奖励一定可领。

## 2. 取证对象、哈希与复现方法

| 项 | 旧基线 | 新官方包 |
| --- | --- | --- |
| 文件 | `runtime/tmp/official-541.0.24/extract/tar/game.js`（541.0.24 官方解包副本；哈希与旧 `work/game-pkg-latest/tar/game.js` 一致） | `runtime/tmp/official-550.0.7/extract/tar/game.js` |
| 字节数 | 12,084,649 | 12,370,341 |
| 行数 | 187 | 190 |
| sha256 | `2d0f2e199d6fb3cb68cf9dcbfb4b88b34707d634af2df649dcfca0c5851a4213` | `b650a909332c5668b7a8825018a07660b7050c57d208fa608fc8247cba098294` |

重要取证说明：审计开始时 `work/game-pkg-latest/tar/game.js` 还是旧基线（sha256 前缀 `2d0f2e19`）；审计期间基线升级任务完成，该路径已变成新版（sha256 前缀 `b650a909`，与官方新包一致）。因此本报告和可复现脚本固定使用哈希校验通过的旧解包副本作为旧侧，不能再用已升级的 `work/game-pkg-latest` 当旧基线。脚本运行时会同时读取并记录当前 `work/game-pkg-latest/tar/game.js` 的哈希，但不会把它作为对比输入。

可复现命令（仓库根目录执行）：

```powershell
bin\node\node.exe runtime\tmp\daily-20261231-code\scan-code.mjs
```

脚本与产物：
- `runtime/tmp/daily-20261231-code/scan-code.mjs`：固定路径、校验哈希前缀、扫描字面量接口、动态接口、全部 DS schema 与新增功能锚点。
- `runtime/tmp/daily-20261231-code/code-diff-evidence.json`：完整结构化证据（所有新增名称、字段、偏移、既有审计覆盖摘要、逐条 IArg/契约核对结果）。

下文偏移均为 **0 起算的 UTF-16 字符偏移**；行号为 1 起算。`game.js` 被压缩，多数内容位于第 152 行（功能 UI 配置多在 117 行附近），故偏移比行号更能定位。

## 3. 接口集合、出现次数与分布变化

### 3.1 字面量 `gs.*.*` 标识

扫描口径：`/\bgs(?:\.[A-Za-z0-9_$]+){2,}\b/g`。两侧的 787/804 个唯一名字全部是精确的三段引号字面量（无四段以上、无裸标识符混入）。

| 指标 | 541.0.24 | 550.0.7 | 变化 |
| --- | ---: | ---: | ---: |
| 唯一名字数 | 787 | 804 | +17 |
| 总出现次数 | 869 | 887 | +18 |
| 删除的旧名字 | — | — | 0 |
| 出现次数变化的同名接口 | — | — | 0 |

频次分布：`{1 次: 717, 2 次: 62, ≥3 次: 8}` → `{1 次: 733, 2 次: 63, ≥3 次: 8}`；即新增 17 个名字中 16 个只出现 1 次，`gs.medalBestie.recvRwd` 出现 2 次。

仅 4 个二级命名空间（domain，取 `gs.<domain>.<method>` 的第二段）发生变化，其余命名空间的出现次数完全不变：

| domain | 旧唯一数 / 旧次数 | 新唯一数 / 新次数 | 新增名字 |
| --- | ---: | ---: | --- |
| `decorate` | 7 / 7 | 8 / 8 | `recvSupply` |
| `fmlRaceSummary` | 0 / 0 | 1 / 1 | `getInfo` |
| `medalBestie` | 0 / 0 | 1 / 2 | `recvRwd`（两处调用） |
| `mentor` | 0 / 0 | 14 / 14 | `enter/apply/agree/reject/dissolve/clearCd/publish/getTag/recvTask/recvLvl/recvGrade/upgradeGift/graduate/teachRecv` |

17 个新增字面量接口的偏移与所在方法（新包）：

| 接口 | 偏移（行） | 包围函数/方法 |
| --- | ---: | --- |
| `gs.decorate.recvSupply` | 9310156（152） | `DecorateUsrCtrl.recvSupply` |
| `gs.fmlRaceSummary.getInfo` | 9066494（152） | `FmlRaceSummaryCtrl.getInfo` |
| `gs.medalBestie.recvRwd` | 9100405 / 9100831（152） | `MedalBestieCtrl.recvRwd` / `recvSelfRwd` |
| `gs.mentor.enter` | 9458998（152） | `netEnter` |
| `gs.mentor.apply` | 9459078（152） | `netApply` |
| `gs.mentor.getTag` | 9459172（152） | `netGetTag` |
| `gs.mentor.agree` | 9459259（152） | `netAgree` |
| `gs.mentor.reject` | 9459357（152） | `netReject` |
| `gs.mentor.dissolve` | 9459456（152） | `netDissolve` |
| `gs.mentor.clearCd` | 9459552（152） | `netClearCd` |
| `gs.mentor.recvTask` | 9459635（152） | `netRecvTask` |
| `gs.mentor.recvGrade` | 9459728（152） | `netRecvGrade` |
| `gs.mentor.upgradeGift` | 9459821（152） | `netUpgradeGift` |
| `gs.mentor.graduate` | 9459921（152） | `netGraduate` |
| `gs.mentor.teachRecv` | 9460004（152） | `netTeachRecv` |
| `gs.mentor.publish` | 9457673（152） | `netPublish` |
| `gs.mentor.recvLvl` | 9457582（152） | `netRecvLvl` |

### 3.2 动态拼接的 `gs.<ifaceName>.<method>`

客户端大量控制器通过 `this._ifaceName = "..."` 加 `"gs." + this._ifaceName + ".方法"` 拼出接口名，不能只靠字面量扫描。本脚本从类定义中解析 `_ifaceName` 赋值所在类，并沿 `__extends` 继承链合并本类与基类的动态方法模板（另纳入 `FlowerPassBaseMgr` 的局部别名模板）。

| 指标 | 541.0.24 | 550.0.7 | 变化 |
| --- | ---: | ---: | ---: |
| `this._ifaceName="..."` 赋值次数 | 128 | 132 | +4 |
| 不同 `_ifaceName` 值 | 126 | 130 | +4 |
| 解析出的有效动态接口名集合 | 617 | 656 | +39 |
| 旧动态接口名被删除 | — | — | 0 |

新增的 4 个 `_ifaceName` 值全部出现在新包；类、基类与偏移如下：

| `_ifaceName` | 赋值偏移 | 控制器类 | 基类/祖先 | 解析出名字数 |
| --- | ---: | --- | --- | ---: |
| `actRealMultiProbFlower` | 9210907 | `ActRealMultiProbFlowerCtrl` | `ActBaseCtrl` | 8 |
| `miaoJewelry` | 9233958 | `ActMiaoJewelryCtrl` | `ActDeckBaseCtrl` | 11 |
| `actMiaoFloralAffairs` | 9288837 | `ActMiaoFloralAffairsCtrl` | `ActBaseCtrl` | 9 |
| `actMiaoTravel` | 9291107 | `ActMiaoTravelCtrl` | `ActBaseCtrl` | 11 |

四个新增动态命名空间的解析结果（这些是“客户端代码可构造的调用名”；不等于服务端已开放）：

- `gs.actRealMultiProbFlower.*`：`enter`、`recv`、`giftBuy`、`buy`、`getBigLogList`、`getOrderExtRwd`、`getBigRwdInfoList`、`recvBoxesPrize`。
- `gs.actMiaoFloralAffairs.*`：`enter`、`recv`、`useItem`、`giftBuy`、`buy`、`getBigLogList`、`getOrderExtRwd`、`getBigRwdInfoList`、`recvBoxesPrize`。
- `gs.actMiaoTravel.*`：`enter`、`roll`、`dealEvent`、`useCard`、`giftBuy`、`recv`、`buy`、`getBigLogList`、`getOrderExtRwd`、`getBigRwdInfoList`、`recvBoxesPrize`。
- `gs.miaoJewelry.*`：`enter`、`recvBoxReward`、`getTradeCntMaxFrds`、`tradeCard`、`cancelTrade`、`acceptTradeInv`、`rejectTradeInv`、`recvExchangedCard`、`openCardPack`、`reforge`、`recvRepeatRwd`。

证据分层：39 个新增动态名字中，只有 9 个有新增的 `G.GS.*Iface.IArg_*` 定义（`actMiaoTravel` 5 个：`dealEvent/enter/giftBuy/roll/useCard`；`actMiaoFloralAffairs` 3 个：`enter/recv/useItem`；`actRealMultiProbFlower` 1 个：`getBigLogList`）。其余 30 个（`miaoJewelry` 全部 11 个，及另三个基类的部分继承模板）只来自 `ActBaseCtrl`/`ActDeckBaseCtrl` 旧有基类模板，不能仅凭继承模板断定服务端都有对应实现。

补充：旧包已有的 `lightSpeakersDeck` **并未被删除**（新包仍有 `ActLightSpeakersDeckCtrl` 且 `_ifaceName="lightSpeakersDeck"`）；新包并列新增 `ActMiaoJewelryCtrl`（`_ifaceName="miaoJewelry"`），二者都继承 `ActDeckBaseCtrl`，所以不是改名替换。

另有 4 处未被上述规则归属的动态拼接（`"gs."+o._ifaceName+".listAskUids"` 1 处，`getRoute()` 3 处）；新旧包各 4 处且代码形态相同，未计入上面的 617/656，也没有新增证据。

### 3.3 合并口径

| 指标 | 541.0.24 | 550.0.7 | 变化 |
| --- | ---: | ---: | ---: |
| 字面量唯一接口 ∪ 已解析动态唯一接口 | 1370 | 1426 | +56 |
| 仅旧包存在 | — | — | 0 |
| 仅新包存在 | — | — | 56（17 字面量 + 39 动态） |

## 4. 契约、IArg 与响应 schema 变化

### 4.1 现有契约独立核对

`work/automation-game-contract.mjs` 共 94 条：`literal` 12、`schema` 75、`dynamic-schema` 2、`composed` 1、`reference` 4。去掉 4 个 reference 后 90 个活跃契约项：旧包保留 90/90，新包保留 90/90；77 个 schema 型接口的 `G.GS.*Iface.IArg_*` 字段在旧、新包逐项完全相同（0 个字段差异）；1 个 composed 接口 `gs.actYzCall.dailyRecv` 两侧都可由动态解析找到。没有活跃契约项落入新增的 56 个接口中。

既有审计 `runtime/tmp/official-550.0.7/out-code-audit.json` 的结论可复现：`contract.compatible=true`、`contract.reasons=0`、`cross.status=compatible`、`cross.reasons=0`，`referencedCount=90`、`preserved=90`、`removed=0`、`unverified=0`；响应闭包 `required=20`、`checked=316`，旧侧 316 个 checked 名称都存在。

### 4.2 全部 DS schema 定义差异

扫描 `mo.DS.setSingle("名称", {…})`（括号平衡解析 + 数据对象求值），两侧均无重复名称、无解析失败：

| 指标 | 541.0.24 | 550.0.7 | 变化 |
| --- | ---: | ---: | ---: |
| DS schema 定义总数 | 1594 | 1634 | +40 |
| `G.GS.*Iface.IArg_*` 入参定义 | 888 | 914 | +26 |
| 其他（响应/同步模型；另含 1 个未变的第三方 IArg） | 706 | 720 | +14 |
| 删除的 schema 名称 | — | — | 0 |
| 既有 schema 定义变更 | — | — | 12 |

注：若按名称里含 `IArg_` 计，另有 `G.thirdPartyIface.IArg_getTokenInfo` 1 个，未变；因此“全部含 IArg_ 字样”为 889→915，`G.GS` 范围才是 888→914。

新增 26 个 `G.GS.*Iface.IArg_*` 名称全部对应上面的 24 个新增接口名（17 字面量 + 9 个有 IArg 的动态），无漏配、无未覆盖：

- `actMiaoFloralAffairs`（3）：`enter{batchId}`、`recv{batchId,idx}`、`useItem{batchId,count}`
- `actMiaoTravel`（5）：`dealEvent{batchId,idx}`、`enter{batchId}`、`giftBuy{batchId,giftId,count}`、`roll{batchId}`、`useCard{batchId,itemId,tileId}`
- `actRealMultiProbFlower`（1）：`getBigLogList{batchId}`
- `decorate`（1）：`recvSupply{id}`
- `fmlRaceSummary`（1）：`getInfo{}`
- `medalBestie`（1）：`recvRwd{medalId,isSelf}`
- `mentor`（14）：`enter{}`、`apply{dstUid,type}`、`agree{applyUid,type}`、`reject{applyUid,type}`、`dissolve{apprenticeUid}`、`clearCd{}`、`publish{type,text}`、`getTag{uids}`、`recvTask{taskId}`、`recvLvl{lvlId}`、`recvGrade{idx}`、`upgradeGift{apprenticeUid}`、`graduate{}`、`teachRecv{}`

新增 14 个非 IArg 模型（无删除）：`G.IActMiaoTravelData`、`G.IActMiaoTravelHold`、`G.IFmlRaceSummary`、`G.IFmlRaceSummaryCfg`、`G.IFmlRaceSummaryCnt`、`G.IMedalBestie`、`G.IMedalBestieAccount`、`G.IMedalBestieInfo`、`G.IMentor`、`G.IMentorApply`、`G.IMentorRelation`、`G.IMentorSettle`、`G.IMentorTot`、`G.IMentorUsr`。

### 4.3 12 个既有 schema 的字段级变更（关键差异）

| 既有 schema | 旧偏移 → 新偏移 | 变更 |
| --- | ---: | --- |
| `G.IActGiftCfg` | 8347864 → 8610634 | **既有字段序号改动**：`shareId:101→107`、`buyGrp:102→108`；其余字段未变 |
| `G.ICommonCfgContent` | 8356109 → 8619083 | 新增 `fmlRaceSummaryCfg:"110:IFmlRaceSummaryCfg"` |
| `G.IExtActRcd` | 8350934 → 8613772 | 新增 `miaoTravelData:"138:IActMiaoTravelData"`、`addBuyMsIdMap:"139:{[msId:number]:number}"` |
| `G.IExtActTmp` | 8352444 → 8615365 | 新增 `itemIds:139`、`itemWgts:140`、`noticeIds:141`、`prob2Days:142` |
| `G.IExtRchgReq` | 8350515 → 8613340 | 新增 `itemMsId:102` |
| `G.IFmlTot` | 8344438 → 8607160 | 新增 `fmlRaceSummary:"138:IFmlRaceSummary"` |
| `G.IOppt` | 8342756 → 8605375 | 新增 `masterUid:119`、`apprenticeUids:120`、`medalMap:"121:{[medalId: number]: IMedal}"`、`infoBgId:122`、`infoBgLvl:123` |
| `G.IRankItem` | 8346659 → 8609418 | 新增 `score2:101` |
| `G.ISyncData` | 8359151 → 8622168 | 新增 `mentorTot:"185:IMentorTot"` |
| `G.ITimeItem` | 8398916 → 8662491 | 新增 `buyChoice:9` |
| `G.IUsrExtTot` | 8348870 → 8611640 | 新增 `medalBestieMap:"102:{[medalId: number]: IMedalBestie}"` |
| `G.IUsrStats` | 8410410 → 8674462 | 新增 `fmlRaceBest:15` |

除 `G.IActGiftCfg` 的 2 个既有字段序号外，其余 11 个 schema 只新增字段（合计 19 个新增字段）；没有字段被删除。

关于 `G.IActGiftCfg`：旧定义里已有 `shareId:101` 与 `flowerChange:101` 同号、`buyGrp:102` 与 `mId:102` 同号的重用；新定义把 `shareId`、`buyGrp` 移到 107、108。`G.IActGiftCfg` 被 `IActTmp.gift`、`IActDailyGiftCfg.giftCfg`、`IRchgOrderToMoney.actGiftInfo` 引用。若某个解码器/缓存按旧序号解析，必须随新版更新；当前 `work` 业务源码没有直接引用这个类型（只命中游戏包），所以不影响现有自动化调用。

### 4.4 既有审计覆盖提醒

既有审计只检查 `AUTOMATION_GAME_CONTRACT.responseSchemaRoots`（20 个根）沿依赖闭包得到的 316 个 schema，不是全量 1594 个。12 个变更 schema 中：
- 已覆盖（7）：`G.ICommonCfgContent`、`G.IFmlTot`、`G.IOppt`、`G.IRankItem`、`G.ISyncData`、`G.IUsrExtTot`、`G.IUsrStats`；它们的变更全是新增字段，所以 `compatible` 成立。
- 未覆盖（5）：`G.IActGiftCfg`、`G.IExtActRcd`、`G.IExtActTmp`、`G.IExtRchgReq`、`G.ITimeItem`；其中只有 `G.IActGiftCfg` 有既有字段序号变化，其余 4 个只是新增字段。

所以 `out-code-audit.json` 的 `compatible` 是正确的契约结论，但它不能证明“全量 schema 没变”；本报告已把闭包外差异补全。

## 5. 新增客户端功能、活动入口与奖励线索

以下均为客户端源码可见的协议与线索，未发请求核实。凡“奖励线索”只是字段/方法命名和返回结构推断，不等于实际可领或建议自动化。

### 5.1 庙会活动簇（`act_miao`，3 个子活动）

- 入口与页签：`ActMiaoDefine.PanelResDefine`（偏移 7307971）配置了三项：`11001` → `actMiao/floralAffairs/ActMiaoFloralAffairsPanel`（偏移 7308129）；`11003` → `actMiao/travel/ActMiaoTravelPanel`（7308360）；`11002` → `actMiao/jewelry/ActMiaoJewelryPanel`（7308898）。配置里 `redCtrl:"actMiao"`、`helpId` 也指向 `act_Miao*`。`ActMiaoFloralAffairsCtrl.isOpen/isActive`、`ActMiaoTravelCtrl.isOpen/isActive` 都要求 `sysOpenCtrl.isOpen("act_miao")` 且活动类型存在；珠宝从 `getShowActByTmpType(11002)` 进入（页面配置 `initMainIndexMap`）。
- **庙会花事 `actMiaoFloralAffairs`**：控制器通过 `_ifaceName` 赋值偏移 9288837；新 IArg 三个：`enter{batchId}`、`recv{batchId,idx}`、`useItem{batchId,count}`。客户端 `getBoxItemList/canRecvBox`、`getScore`、`getGotNum/getRestNum`、`getItemNum` 读取 `score`、`bag`、`ext.landGetHist`、`ext.dewRate` 等，说明存在兑换/领取箱与消耗物品路径。证据：`ActMiaoFloralAffairsCtrl`、`gs.actMiaoFloralAffairs.recv`/`useItem`。
- **庙会游历 `actMiaoTravel`**：控制器赋值 9291107；新 IArg 五个：`enter{batchId}`、`roll{batchId}`、`dealEvent{batchId,idx}`、`useCard{batchId,itemId,tileId}`、`giftBuy{batchId,giftId,count}`；`ActMiaoTravelCtrl` 还有 `getTravelData/getHoldList/getShopGiftIds/getFlowerRwdIdx/getUpgradeLv/isMysteryShopGift` 等方法，代码调用 `giftBuy` 1 次、`useCard` 2 次、`dealEvent` 5 次、`roll` 1 次。新增模型 `G.IActMiaoTravelData`（`pos/lap/eventId/eventTile/holdList/secretWait/inited/flowerId/flowerRwdIdx/upgradeLv/buffQueue/hiddenPityCnt/hiddenEntered/hiddenPityTile/hiddenTileIds`）与 `G.IActMiaoTravelHold`（`eventId/endMs/shopBuyIds`）；`G.IExtActRcd.miaoTravelData` 提供同步数据，`G.IExtActRcd.addBuyMsIdMap` 另有购买关联（代码中用于 `tmpType 4288` 的 `addBuyMsIdMap` 查询，不是 4205）。奖励线索：`flowerRwdIdx`、`upgradeLv`、`holdList[].shopBuyIds`、`hiddenPity*`；活动配置名 `m_c_actMiaoTravelMap`、`m_c_actMiaoTravelEvent`、`m_c_actMiaoTravelCard`、`m_c_actMiaoTravelShowcase`（按代码字符串出现，未读配置内容）。
- **庙会珠宝 `miaoJewelry`**：`ActMiaoJewelryCtrl` 在 9233958 设 `_ifaceName="miaoJewelry"`，继承 `ActDeckBaseCtrl`，因此解析出 11 个动态接口 `gs.miaoJewelry.*`（见 §3.2）；代码中能直接看到 `actMiaoJewelryCtrl.enter`、`openCardPack` 等调用（如 `initMainIndexMap[3]` 分支的 `enter`）。界面路径 `actMiao/jewelry/...`、红点键 `actMiao.jewelryCollect`；同一基类还提供 `recvBoxReward`、`recvRepeatRwd`、`recvExchangedCard`、`reforge`、`tradeCard` 等，涉及开包/领取/交易。**证据强度：**这些名字没有新增 IArg schema，且旧包已有相同基类模板供 `lightSpeakersDeck` 使用；只能确认客户端会拼出这些名字，不能确认服务端全部开放。涉及好友交换/他人玩家标识的路径也不应自动化。

### 5.2 概率多倍花 `actRealMultiProbFlower`

- 控制器 `ActRealMultiProbFlowerCtrl`（`_ifaceName="actRealMultiProbFlower"` 偏移 9210907，基类 `ActBaseCtrl`）；`getActiveActByTmpType(4205)` 出现在页面读取记录处（`e.actRealMultiProbFlowerCtrl` 调用锚点 4243319，`getBigLogList` 调用两处：偏移 4243346、4249842 附近）。配置名 `c_actRealMultiProbFlower`、`c_actRealMultiProbFlowerTemplate`、`m_c_actRealMultiProbFlower`。
- 明确新增的接口只有 `gs.actRealMultiProbFlower.getBigLogList{batchId}`；客户端回调读取 `actTot.actBigRwdLogList`（大奖记录）。新增字段 `IExtActTmp.itemIds:139` 被 `ActRealMultiProbFlowerCtrl.getItemIds()` 读取（读取 `o.d.ext.itemIds`，缺省用 `m_c_actRealMultiProbFlower()`）；`IExtActTmp.prob2Days:142` 被页面读取为 `_prob2Days`，`ActDefine.getProb2DaysTimeRange(..., r.prob2Days)` 使用。`itemWgts`、`noticeIds` 仅有 schema 定义，未看到代码直接读。
- 继承 `ActBaseCtrl` 还解析出 `buy/enter/giftBuy/recv/getOrderExtRwd/getBigRwdInfoList/recvBoxesPrize` 7 个名字，但没有新增 IArg schema 也没有找到对应调用；只能作为“代码模板可构造”，不可当作已开放奖励接口。

### 5.3 师徒系统 `mentor`

- 新增 14 个字面量接口（偏移见 §3.1），`MentorCtrl` 注册在 9461035 附近；配套管理器 `MentorRelationMgr`、`MentorApplyMgr`、`MentorSettleMgr`。界面入口：`sys/friend/mentor/FriendMentorEmptyPanel`（偏移 2654206）及 `FriendMentorPanel`、`FriendMentorInfoPanel`、`FriendMentorInfoTeacherPanel`、`FriendMentorNovicePanel`；配置名 `c_mentor`、`c_mentorTask`、`c_mentorResume`、`c_mentorRate`、`m_c_mentor`。
- 新增模型 `G.IMentor`（`hasRel/point/score/cdEnd/taskRecv/gradeRecv/expMap`）、`G.IMentorUsr`（`applyMasterCnt/applyApprenticeCnt/teachGot/lvlRecv/...`）、`G.IMentorRelation`（`masterUid/status/giftTier/progress/recordMap`）、`G.IMentorSettle`（`masterUid/apprenticeUid/basePoint/rate/point/scores`）、`G.IMentorApply`、`G.IMentorTot`；`G.ISyncData` 新增 `mentorTot:185:IMentorTot`，`G.IOppt` 新增 `masterUid/apprenticeUids/...`。
- 奖励/领取线索：接口里有 `recvTask{taskId}`、`recvLvl{lvlId}`、`recvGrade{idx}`、`teachRecv{}`、`upgradeGift{apprenticeUid}`，模型中对应 `taskRecv/gradeRecv/lvlRecv/teachGot/giftTier/point/scores` 等累计/领取状态字段。协议侧看有可领取方法，但涉及师徒关系、申请/同意/解除/毕业与 `apprenticeUid/dstUid/applyUid` 等他人标识；是否可自动领取决于实际关系与条件，本次只读不实测。注意 `PFriendMentorEmptyPanel._tap_btn_mentor`（偏移 2654048）目前只有 `console.log("师傅")`，是占位按钮，不是协议入口。

### 5.4 挚友/闺蜜徽章 `medalBestie`

- 唯一新增字面量接口 `gs.medalBestie.recvRwd`（两处偏移 9100405 的 `MedalBestieCtrl.recvRwd` 与 9100831 的 `recvSelfRwd`），IArg `{medalId,isSelf}`：`recvSelfRwd` 传 `isSelf:!0`，另处传 `isSelf:!1`。UI `wgts/sys/medal/MedalBestieComp.prefab`（偏移 5729899，`PMedalBestieComp`），事件名 `MedalBestieChg`，于 `gMgr.medalBestieMgr.recvSelfRwd(...)` 一处客户端调用。
- 新增响应模型 `G.IMedalBestie`（`uid/medalId/actBestieInfoList/isRecv/uTime/cTime/recvWay/recvBestieUid`）、`G.IMedalBestieAccount`（`medalId/isAccount`）、`G.IMedalBestieInfo`（`uid/name/time`）；`G.IUsrExtTot` 新增 `medalBestieMap`，`G.IOppt` 新增 `medalMap/infoBgId/infoBgLvl`。奖励线索：`isRecv`、`recvWay`、`recvBestieUid` 与 `recvRwd`；自领与给挚友领取是同一接口不同 `isSelf` 参数。若自动化，应只考虑自己的可领状态，且 `isSelf:false` 路径涉及他人；本次未验证服务端条件。

### 5.5 花坊赛年度总结 `fmlRaceSummary`

- 唯一新增字面量接口 `gs.fmlRaceSummary.getInfo{}`（偏移 9066494，`FmlRaceSummaryCtrl.getInfo`）；客户端调用点在 2889210 附近 `e.gMgr.fmlRaceSummaryCtrl.getInfo`，回调读取 `fmlTot.fmlRaceSummary`；`G.IFmlTot` 新增 `fmlRaceSummary:138`。
- 新增模型 `G.IFmlRaceSummary`（`yearId/fid/joinCnt/firstJoinTime/initRaceLvl/maxRaceLvl/raceLvlUpTime/firstStreak3Time/firstStreak3Cnt/maxStreakCnt/totalWinCnt/winCnt4/yearScore/hasStarFml/starFmlTime/maxStreakExceedRate/totalWinExceedRate/yearWinExceedRate/cTime/uTime/streakCnt/yearScore4/bestRank/bestRankTime`）、`G.IFmlRaceSummaryCfg`（`yearId/statStartMs/statEndMs/entryShowMs/openMs/endMs/rankNeedWin/rankShowNum/starFmlNum`）、`G.IFmlRaceSummaryCnt`（`yearId/type/val/cnt/cTime/uTime`）；`G.ICommonCfgContent` 新增 `fmlRaceSummaryCfg:110`，`G.IUsrStats` 新增 `fmlRaceBest:15`。
- 界面：`e.PFmlRaceSummaryDlg` 偏移 3127746，及 `PFmlRaceSummaryRankDlg`、`wgts/fml/raceSummary/FmlRaceSummaryDlg.prefab` 等；属于展示/排行/年度战绩查看。**没有出现任何 `recv/claim` 或领取记录字段**，因此不能从本包协议推出奖励领取；若要拿奖励需等官方另有入口或另行验证。

### 5.6 装饰补给领取 `decorate.recvSupply`

- 新增字面量接口 `gs.decorate.recvSupply`（偏移 9310156，`DecorateUsrCtrl.recvSupply`），IArg `{id:0}`；客户端触发点 `e.gMgr.decorateUsrCtrl.recvSupply({id:i.d.supplyCfgId}, ...)` 在偏移 5268166 附近（`_tap_btn_recv` 中），回调把 `canRecv` 置 false、`_hasOwn` 置 true 并发出 `decorateSupplay` 事件。属于“补给/已拥有状态”的单次领取协议；与旧 `gs.decorate.recv` 并存（旧接口仍在，新增的只是 `recvSupply`）。

### 5.7 其他新增字段归属提示

- `G.IExtActTmp` 的 `buyChoice`/`ITimeItem.buyChoice`、`G.IRankItem.score2`、`G.IExtRchgReq.itemMsId` 没有在本报告的有限扫描中找到明确的客户端读取位置；它们与活动/充值的展示或排行相关，不能仅凭字段名推断可领奖励。
- `G.IOppt` 的 `infoBgId/infoBgLvl`、`IMedalBestieInfo`、各类 `FmlRaceSummary` 展示字段属于显示/档案信息，不是可领取动作。

## 6. 按“兼容 / 需适配 / 不可协议化”给出行动判断

1. **兼容（无需为旧自动化修改协议代码）**：旧接口名（字面量 787、动态 617）全部保留；旧响应/IArg 字段 0 删除；20 根闭包 316 schema 的既有字段无变更；现有契约 90/90 活跃项可解析。旧自动化继续按原契约工作。
2. **需适配（只在使用新增能力时）**：新增 17 个静态 + 39 个静态可解析动态接口名、26 个新 IArg、14 个新响应模型和 12 个既有模型的新增字段；现有契约未收入它们，不能自动变成可发请求。若要支持某个新活动（如 `act_miao` 或其子活动），需先补契约登记/经验归类/打包与门禁、实机受控验证、账本和额度控制，不应直接循环调用。`G.IActGiftCfg` 的字段序号 101→107、102→108 是唯一旧字段序号变化；使用旧序号的消费者或缓存需改新序号，当前业务源码无该消费者。
3. **不可协议化（目前无接口或证据不足，不能据此做自动化）**：`FmlRaceSummary` 的奖励领取（只有 `getInfo` 读取）；`actRealMultiProbFlower` 除 `getBigLogList` 外的写操作（继承模板无新增 IArg/调用证据）；`PFriendMentorEmptyPanel._tap_btn_mentor` 的占位日志按钮；纯显示字段（`infoBgId/infoBgLvl` 等）。若以后要确认这些，应另行做受控实机探测并记录请求预算；这次只读审计不发请求。

## 7. 复核摘要（可直接重跑）

`bin\node\node.exe runtime\tmp\daily-20261231-code\scan-code.mjs` 当前输出摘要：

```text
旧 2d0f2e19 / 12,084,649 B；新 b650a909 / 12,370,341 B
字面量接口：787 个/869 次 → 804 个/887 次（+17 名字，0 删除，0 同名计数变化）
动态有效接口：617 → 656（+39，0 删除）；_ifaceName 赋值 128 → 132（不同值 126 → 130）
字面量 ∪ 动态：1370 → 1426（+56，0 仅旧存在）
DS schema：1594 → 1634（+40：G.GS IArg +26、其余 +14；0 删除、12 既有变更）
现有契约：94 条（90 活跃 + 4 reference）；活跃保留旧/新 90/90；IArg 字段一致 77/77
既有审计：contract.compatible=true，cross.status=compatible，0 原因；checked=316
闭包外既有字段/序号变化：仅 G.IActGiftCfg（shareId 101→107、buyGrp 102→108）
```

完整证据（所有新增名称、offset、字段、各 schema 偏移）见 `runtime/tmp/daily-20261231-code/code-diff-evidence.json`。
