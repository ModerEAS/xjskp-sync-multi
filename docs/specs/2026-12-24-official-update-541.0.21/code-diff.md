# 官方 540.0.6 → 541.0.21 代码面差异（只读分析）

- 分析对象：旧包 `runtime/tmp/official-541.0.21/code-analysis/baseline-540.0.6-game.js`（升级前 `work/game-pkg-latest/tar/game.js` 的冻结副本，sha256 `01f8a05e0cbf536d26f2b30908aee61d0fcb36f94c6d9a71cbf5c0b1dec1ea5d`，与 `runtime/tmp/official-540.0.6/extract/tar/game.js` 一致）；新包 `runtime/tmp/official-541.0.21/extract/tar/game.js`（12,084,414 字节，sha256 `d0a9b4f1da6381ee5c95f8bcc6aa1e302f7aec19340e1a755369cc39968b75e6`）。
- 本次只做只读分析：未改 `work/` 业务文件、未改 `work/game-pkg-latest`、未登录、未发业务请求、未 commit。仅新增本文与 `runtime/tmp/official-541.0.21/code-analysis/` 证据。
- 证据目录：`runtime/tmp/official-541.0.21/code-analysis/`。下文所列 JSON/脚本均可复跑。

## 1. 结论摘要

| 项目 | 结论 |
| --- | --- |
| 自动化是否兼容 | **兼容**。`auditAutomationGameContract(newSrc)` → `compatible:true, reasons:[]`；`auditGameCodeCompatibility(旧→新)` → `status:"compatible", reasons:[]`（新→新自比同样 compatible）。 |
| 是否需要适配 | 版本升级本身**不需要改自动化代码**。现有 92 条契约中带 `argSchema` 的 75 条入参结构逐字段一致；20 个响应根 + 313 个闭包 schema 无兼容 reason。 |
| 字面量 `gs.*.*` 集合 | **785 → 787**（出现次数 868 → 869；新增字面量 5、字面量消失 3、出现次数变化 1）。**消失的 3 个不是接口删除**，见 §2。 |
| 真实新增接口 | **20 个**（由 `G.GS.*Iface.IArg_*` schema 推导并与字面量取并集；旧 1068 → 新 1088，删除 0）。全部是 541 新圣诞/元旦活动或召回抽奖接口，见 §2.3。 |
| DS schema（`G.*` + `mo.DS.setSingle`） | **1569 → 1594（+25，删除 0）**：20 个 IArg + 5 个新类型；5 个既有 schema 发生**只新增字段**变化，无字段删除/改名/类型改动。 |
| 新客户端功能 | 新增 5 张节日活动配置表并各有控制器/界面；新增 `ActShareMgr`/`actShareTot` 分享同步与新召回接口；`c_act` 新增 14 行。 |
| 免费可领 | 5 个活动都不是“签到式纯领取”。仅 **5113 花漾心愿（c_actNewYearPray26）** 与满足 `isDrawRecall` 的 **5114 元气破蛋召回（c_actFirstDayBack26）** 有 `hasFreeTimes()` 首抽免费线索；其余 3 个无免费首抽证据。均为代码推断，**未实机、未登录验证开放状态**。 |
| 现在能否直接用于自动化 | 新接口均未进入 `work/automation-game-contract.mjs`（绑定/归类/门禁不通过前不应发请求）。本次建议：只完成版本兼容升级，不顺手加新活动；若要吃首抽，另开任务实机+评估，按活动框架低优先级排队。 |

## 2. `gs.*.*` 接口集合

### 2.1 字面量口径（与 540.0.6 旧报告同口径）

来源 `interface-diff.json`（`analyze.mjs`）：匹配 `/\bgs(?:\.[A-Za-z0-9_$]+){2,}\b/g`。

- 旧 **785** 个、新 **787** 个；旧出现 868 次、新 869 次。
- **字面量新增 5 个（全部 `christmasSled`）**：`gs.christmasSled.dress`、`gs.christmasSled.setMsg`、`gs.christmasSled.getDst`、`gs.christmasSled.recvFrdRwd`、`gs.christmasSled.recvProcessRwd`。
- **字面量消失 3 个**：`gs.actDrawZb.draw`、`gs.actDrawZb.enter`、`gs.actDrawZb.giftBuy`。核对新版 `ActDrawZbCtrl` 后确认**只是改成动态拼接**：`this.request2("gs."+this._ifaceName+".enter|draw|giftBuy", …)`，`_ifaceName="actDrawZb"` 仍在，旧接口没有删除/改名。
- 出现次数变化 1 个：`gs.actAntMoving.enter` 2→1（仍存在，属客户端重复字面量减少，不是协议变化）。
- 因此“按字面量 785→787”会漏掉动态接口；“删 3”是假阳性。**真实删除/改名 0。**

### 2.2 把动态接口算进来

来源 `interface-union.mjs` → `interface-union-diff.json`。

| 口径 | 旧 | 新 | 增 | 删 |
| --- | ---: | ---: | ---: | ---: |
| 字面量集合 | 785 | 787 | 5 | 3（均为动态化假阳性） |
| 由 `G.GS.<ns>Iface.IArg_<method>` 推导 | 868 | 888 | 20 | 0 |
| 并集（字面量 ∪ schema 推导 ∪ 旧契约 `gs.actYzCall.dailyRecv`） | 1068 | 1088 | 20 | 0 |

注：并集是“静态可见口径”；客户端还有基类 `this._ifaceName` 动态拼的端点不一定有 IArg schema。541 新活动里确实存在这种“不在 1088 内”的调用，见 §4（`gs.christmasSled.enter/draw`、`gs.christmasBell.*`）。因此不要把这几个口径当服务端全量协议清单。

### 2.3 真实新增 20 个接口（按命名空间分组）

| 命名空间（新） | 方法 | 个数 | 说明 |
| --- | --- | ---: | --- |
| `gs.actChristmasBack26` | `enter`、`draw`、`giftBuy`、`unlockDrawRecall` | 4 | 欢雪颂冬召回（5322）动态接口 |
| `gs.actFirstDayBack26` | `enter`、`draw`、`unlockDrawRecall` | 3 | 元气破蛋召回（5114）动态接口 |
| `gs.actNewYearPray` | `enter`、`draw` | 2 | 花漾心愿（5113）动态接口 |
| `gs.actDrawZbBack` | `enter`、`draw`、`giftBuy`、`getBigRwdInfoList`、`unlockDrawRecall` | 5 | 装扮抽奖召回（6603）新控制器，继承 `ActDrawZbCtrl` |
| `gs.actDrawZb` | `unlockDrawRecall` | 1 | 旧命名空间新增一个解锁召回方法 |
| `gs.christmasSled` | `dress`、`setMsg`、`getDst`、`recvFrdRwd`、`recvProcessRwd` | 5 | 星辉映礼（5321）新增字面量接口 |
| **合计** | | **20** | 无删除、无改名 |

上述 20 个全部是活动、召回抽奖/装扮抽奖或圣诞社交玩法；**没有**日常签到式免费领取、邮件领取或通用余额/资产改写接口。

## 3. DS schema（`G.*` `mo.DS.setSingle`）变化

来源 `schema-diff.json`（`extractGameSchemas` 逐 schema 比较）；新增字段明细见 `new-schema-fields.mjs` 输出 `new-schema-fields.txt`。

- 旧 **1569** → 新 **1594**，净增 **25**；删除 **0**。
- 新增 25 = **20 个 IArg**（即 §2.3 的 20 个新接口：actChristmasBack26 4 + actFirstDayBack26 3 + actNewYearPray 2 + actDrawZbBack 5 + actDrawZb.unlockDrawRecall 1 + christmasSled 5）+ **5 个新类型**：`G.IAcChristmasShareData`、`G.IActChristmasSledMsg`、`G.IActShare`、`G.IActShareExt`、`G.IActShareTot`。
- 既有 schema 变化 **5 个，全部是新增字段**（旧值为 `<absent>`，不是改旧字段类型）：
  - `G.GS.friendIface.IArg_apply.reason`（新增）
  - `G.IExtActRcd.christmasSled26FrdRwdCnt`（新增）
  - `G.IFrdApply.reason`（新增）
  - `G.IShareExt.actShareData`（新增，新类型 `IAcChristmasShareData`）
  - `G.ISyncData.actShareTot`（新增，新类型 `IActShareTot`）
- 因此**没有任何字段被删除/改名/改类型**，也没发现同一字段旧类型被重定义。

### 3.1 自动化已用接口的入参/响应核对

来源 `contract-detail.json`、`code-audit-summary.json`。

- 契约 92 条证据分类：`literal` 12、`schema` 73、`dynamic-schema` 2、`composed` 1、`reference` 4。带 `argSchema` 的 **75** 条（`schema` 73 + `dynamic-schema` 2）：旧/新均存在、`JSON.stringify` 结构完全一致 **75/75**，期望 `argKeys` 校验通过 **75/75**。
- 其中 `G.GS.friendIface.IArg_apply` 有新增可选字段 `reason`，但**它不是自动化契约使用的 IArg**（不在 75 条中）；没有任何自动化契约 IArg 发生字段变化。
- 响应侧：`responseSchemaRoots` 20 个根；`auditGameCodeCompatibility` 检查闭包 **313** 个 schema，`reasons:[]`。变化的响应 schema 中 `G.ISyncData` 与 `G.IFrdApply` 在闭包内，只新增字段，兼容检查通过；`G.IShareExt`、`G.IExtActRcd` 不在本次响应闭包内。
- `code-audit-summary.json` 还记录 `cross.status/self.status` 均为 `compatible`、`removed:[]`、`unverified:[]`。完整原始结果也可看 lead 的 `runtime/tmp/official-541.0.21/out-code-audit.json`。

## 4. 自动化契约接口在新包是否仍存在（含 reference/composed 噪音）

来源 `contract-detail.json`、`analyze-output.txt`。

- 92 条契约接口：85 条在新包有**字面量**（且旧/新字面量出现次数 92/92 完全一致），4 条 reference、1 条 composed、2 条 dynamic-schema 字面量为 0，由非字面量证据覆盖。
- **reference 4 条**：`gs.orderFlower.finish`、`gs.orderFlower.refreshOrder`、`gs.orderCustomer.enter`、`gs.orderCustomer.refreshOrder`。它们在**旧包、新包的字面量都是 0**，也没有 argSchema；`auditAutomationGameContract` 对 reference 直接标 `present:true` 不验证。它们不是 541 新增问题，但 `compatible:true` **不能证明**这 4 条还存在——只能确认本次没有新增字面量变化。
- **composed 1 条**：`gs.actYzCall.dailyRecv`（ack `actYzCall` 的动态拼接），新旧字面量 0；`extractComposedInterfaceEvidence` 在新包提取到字段 `["batchId"]`，与契约期望一致，是旧契约的既有无字面量项，不属新增噪音。
- **dynamic-schema 2 条**：`gs.actCyclicNote.enter`、`gs.actCyclicStory.enter`；字面量 0，旧/新都靠 `G.GS.actCyclicNoteIface.IArg_enter` / `G.GS.actCyclicStoryIface.IArg_enter` 证明，旧/新 shape 一致、`batchId` 入参校验通过。
- **新增的契约盲点（重要）**：新活动使用 `this._ifaceName` 动态拼接口。`gs.christmasSled.enter`、`gs.christmasSled.draw`、`gs.christmasBell.enter`、`gs.christmasBell.recv`、`gs.christmasBell.recvTaskPrize`、`gs.christmasBell.recvGamePrize` 是新代码调用点/基类方法中可见的端点，但既没有字面 `gs.*` 字样、也没有 IArg schema，因此**不计入 785/787，也不计入 1088 并集**。若要把它们加入自动化，不能只跑现有 contractAudit 就认为被覆盖，需要显式声明 `composed`/`reference` 依据并实机核对。
- 结论：对“已有自动化接口”是**兼容**；契约审计的 `true []` 含 reference 4 条固有盲点，且不会发现新动态接口——升级本身无需改代码，**新增功能没有被现有契约自动覆盖**。

## 5. 新客户端功能 / 活动入口（541.0.21）

### 5.1 五张新配置表 → 活动/控制器/接口/奖励/免费线索

配置来自 `activity-config-rows.json`（解码 `g-data.223d0.text`）；活动名/编号来自 `activity-names.mjs`；类/接口来自 `class-method-summary.*`、`define-snippets.txt`、`free-logic-snippets.txt`、`free-times-def.txt`、`macro-rows.txt`。

| 新配置表 | 对应活动（c_act） | 控制器与接口 | 奖励/关键字段 | 是否免费可领（代码线索） |
| --- | --- | --- | --- | --- |
| `c_actNewYearPray26` | **5113 花漾心愿**（旧名：新岁祈愿） | `ActNewYearPrayCtrl`（extends `ActIPTreasureCtrl`，`_tmpType=5113`,`_cfgName=c_actNewYearPray26`）；`gs.actNewYearPray.enter`、`.draw`；字面 0、schema 2 | 12 档奖池，type1–6；大奖 `21773`；`$itemId:1800`（新岁祈愿抽奖道具）；`$point:1..12`；`$probability:9000`；`$flowerId:23773` | **有首抽免费线索**：基类 `ActBaseDrawBoxCtrl.hasFreeTimes()`=`drawIds.length==0`；红点 `logic_newYearPray` 在活动 phase 2/3 且 **free 或 bag[1800]>0** 时成立。非签到纯领取，未实机。 |
| `c_actFirstDayBack26` | **5114 元气破蛋召回**（旧名：元气破蛋返场） | `ActFirstDayBack26Ctrl`（extends `ActIPTreasureCtrl`，`_tmpType=5114`）；`gs.actFirstDayBack26.enter/.draw/.unlockDrawRecall`；`getMCfg`/`getCfg` | 12 档奖池；大奖 `21366`；`$itemId:1804`；`$probability:9000`；`$drawLimit:2`；`$point:1..12`；`$transRwd:[[1002,2500]]` | **条件免费**：`hasFreeTimes()` 同上，但红点 `logic_firstDayDrawBack26` 额外要求 5114 phase 2/3、**`drawData.isDrawRecall` 为真**且 5113 在场；满足时 `free || bag[1804]>0` 可抽。只对召回资格账号，未实机。 |
| `c_actChristmasBell26` | **5211 冬序铃歌** | `ActChristmasBellCtrl`（extends `ActLittleGameCtrl`，`_ifaceName="christmasBell"`）；**无字面 `gs.christmasBell`、无 IArg schema**；动态调用 `gs.christmasBell.enter/recv/recvTaskPrize/recvGamePrize`（继承自 ActBaseCtrl/ActLittleGameCtrl） | `c_actChristmasBell26` 4 行鼓点；宏行 `$drumLimit:11`、`$itemId:1808`(霜华铃)、`$progressItem:1809`、`$costMultiple:[1,10,50]`、`$reward` 25 档、`$change:[11,3500]`、`$noticeId:1098` | **未发现免费首抽/纯领**：`_checkBellDraw(i)` 要求 `bag[$itemId]>=i`（1/10/50 倍）；`logic_bellTask`/`logic_bellBoxRwd` 依赖任务进度与已领记录。属打鼓小游戏任务/奖励。 |
| `c_actChristmasSled26` | **5321 星辉映礼**（旧名：雪橇寄礼） | `ActChristmasSledCtrl`（extends `ActBaseDrawCtrl`，`_ifaceName="christmasSled"`）；新增字面 5 个：`.dress/.setMsg/.getDst/.recvFrdRwd/.recvProcessRwd`；另动态继承 `.enter/.draw`（无 IArg） | `$drawCost:[1805,1]`(圣夜冰晶)、`$drawNum:[1,10]`、`$drawRwd:[1806,1]`(银鹿币)、`$luckyMax:230`、`$draw1Max:120`、`$process` 4 档、`$shareRwd1`、`$rwdLimit:4`；`c_actChristmasSled26` 28 行奖池（type1 1 行 + type2 27 行），大奖 `21770` | **无免费首抽线索**：`checkSledDraw(i)` 仅 `bag[1805]>=i*1`；进度奖励 `recvProcessRwd` 依赖 `$process` 门槛/分享进度，不是纯领取。 |
| `c_actChristmasBack26` | **5322 欢雪颂冬召回**（旧名：欢颂圣诞返场） | `ActChristmasBack26Ctrl`（extends `ActBaseDrawCtrl`，`_ifaceName="actChristmasBack26"`）；`gs.actChristmasBack26.enter/.draw/.giftBuy/.unlockDrawRecall` | `$drawCost:[1801,1]`(颂冬花铃)、`$drawNum:[1,10]`、`$drawRwd:[1802,1]`(红色欢颂帽)、`$luckyMax:200`、`$drawLimit:10`、`$draw1Max:100`、`$change3:[11,15000]`；`c_actChristmasBack26` 28 行奖池（type1 1 行 + type2 27 行），大奖 `21363` | **无免费首抽**：`_checkChristmasBackDraw(i)` 先要 phase 2/3、**`isDrawRecall`** 且同时有 5321，再 `bag[1801]>=i`；不存在 `hasFreeTimes` 分支。 |

补充：以上 IArg 参数形状举例（详见 `new-schema-fields.txt`）：`enter` 多为 `{batchId}`；`draw` 为 `{batchId,count}`；`giftBuy` 为 `{batchId,giftId,count}`；`unlockDrawRecall` 为 `{batchId}`。`christmasSled` 的 `setMsg` 是 5 字段（dstUid/batchId/code/msg/textId），`recvFrdRwd/getDst` 3 字段，`recvProcessRwd` 为 `{batchId,cnt}`，`dress` 为 `{batchId,dressList}`。

### 5.2 c_act 新增 14 行与改名

- `c_act` 163 → 177 行，**新增 14 行**（均 `isAct:1` 仅 6603 明示；9401–9413 仅 id/name）：
  - `6603` 装扮抽奖召回（有 `ActDrawZbBackCtrl`，新 5 个接口；`gs.actDrawZbBack.*`）
  - `9401` 烟火迎春召回、`9402` 迎新接福召回、`9403` 福运招财召回、`9404` 灵桃添瑞召回、`9405` 摇钱树召回、`9406` 鸿瑞韶光召回
  - `9407` 春节1阶段主活动、`9408` 春节1阶段子活动、`9409` 春节2阶段主活动、`9410` 春节2阶段子活动、`9411` 春节时装抽奖、`9412` 红包雨、`9413` 公会红包
  - 对 9401–9413：新 `game.js` 中 `getActByTmpType(id)`/`getShowActByTmpType(id)`/`_tmpType=id`/`preActType:id` 直查均 0 命中，**未发现按这些 id 的专用新入口代码**；更像配置预留/后续春节活动数据。可确定有 6603 的控制器/接口。
- 同名改名的 4 个旧 id（数据面）：`5113` 新岁祈愿→花漾心愿；`5114` 元气破蛋返场→元气破蛋召回；`5321` 雪橇寄礼→星辉映礼；`5322` 欢颂圣诞返场→欢雪颂冬召回。
- `c_actBackUIInfo` 1→3 行：新增 `type:5322` 与 `type:5211`（id 66035211）的召回/节日背板 UI。

### 5.3 其他新增模块/入口（简）

- 新增 **`ActShareMgr`**（`actShareMgr` 旧包 0 次→新包 10 次）；对应 `G.ISyncData.actShareTot`、`G.IShareExt.actShareData`、`G.IActShare*`、`IAcChristmasShareData`。`_onSyncData` 读 `actShareTot`，`mbIdKeys=["batchId"]`。属分享奖励/同步数据，不是独立免费领取接口。
- 新增/重做的圣诞界面类群：`ActChristmas26Define`、`ActChristmas26Layer`、`ActChristmasBack26Ctrl`、`ActChristmasSled26*`、`ActChristmasBell26*`、`ActFirstDayBack26*`、`ActNewYearPray26*`、`ActDrawZbBackCtrl`、`ActShareMgr` 等（共 194 个仅新包出现、名称含 Christmas/FirstDay/NewYear/Sled/Bell 的标识符，含 Dlg/Layer/Define/Cell）。
- `ActDrawZb` 旧控制器保留并扩展 `unlockDrawRecall`；新 `ActDrawZbBackCtrl` 继承它对应 6603 装扮抽奖召回。

## 6. 对自动化的结论与建议

1. **版本兼容：是。** 现有自动化契约考证全部通过（如 §1、§3.1、§4）；无需为 541.0.21 改 `work/` 代码。前提是 lead 的 `out-code-audit.json` 与本次独立复跑一致（本次已独立复跑得同结论）。
2. **需适配：否（本次）；若要新增利用：“需适配+实机”**。新增 20 个接口均不在 `work/automation-game-contract.mjs`，且 `gs.christmasSled.enter/draw`、`gs.christmasBell.*` 这类动态无 schema 端点现有审计抓不到；如要发请求，按 §18.6 同时补契约（可能需 composed/reference 证据）、经验归类、WORK_FILES、门禁，并先小步实机。
3. **免费机会**：优先候选是 **5113 花漾心愿首抽免费**（客户端 `hasFreeTimes` 明确）；**5114 元气破蛋召回**仅在 `isDrawRecall` 且有 5113 时可能首抽免费。两者都是抽奖/活动框架，RNG 奖励、开放状态与真实扣费未实机；不能按“确定可领”直接排期。其他：5321 星辉映礼/5322 欢雪颂冬召回/5211 冬序铃歌均未见免费首抽，需活动道具或做任务/小游戏。建议**不在本次升级顺手实现**；另开任务用测试号核实 `drawIds` 为空时 `enter→draw(1)` 是否 0 扣道具、开放资格、到账与之后不再重试。
4. **不要混淆数字**：给外部汇报优先写“字面量 785→787（+5/-3，3 个为动态化非真删）；可考证真实新增接口 20，删除/改名 0；schema 1569→1594；契约兼容”。

## 7. 复现与证据路径

均在仓库根执行，Node 用 `.\bin\node\node.exe`。旧基线已冻结，不依赖已可能升级的 `work/game-pkg-latest`。

| 命令（相对仓库根） | 产出/用途 |
| --- | --- |
| `.\bin\node\node.exe runtime/tmp/official-541.0.21/code-analysis/analyze.mjs` | 重跑 §2–§4：`interface-diff.json`、`schema-diff.json`、`contract-detail.json`、`code-audit-summary.json`、`added-interface-context.json`（输出存 `analyze-output.txt` 可 `>` 重定向） |
| `.\bin\node\node.exe runtime/tmp/official-541.0.21/code-analysis/interface-union.mjs` | `interface-union-diff.json`（含动态推导口径） |
| `.\bin\node\node.exe runtime/tmp/official-541.0.21/code-analysis/data-activity-rows.mjs` | `activity-config-rows.json`（五表全部行 + c_act 新/改行） |
| `.\bin\node\node.exe runtime/tmp/official-541.0.21/code-analysis/activity-names.mjs` | `activity-names.txt`（c_act 名称对应） |
| `.\bin\node\node.exe runtime/tmp/official-541.0.21/code-analysis/new-schema-fields.mjs` | `new-schema-fields.txt`（新 IArg 字段形状） |
| `.\bin\node\node.exe runtime/tmp/official-541.0.21/code-analysis/class-method-summary.mjs` | `class-method-summary.json/.txt`（控制器继承链、方法、请求模板） |
| `.\bin\node\node.exe runtime/tmp/official-541.0.21/code-analysis/free-logic-snippets.mjs` | `free-logic-snippets.txt`（5113/5114 免费红点逻辑与 `isDrawRecall`） |
| `.\bin\node\node.exe runtime/tmp/official-541.0.21/code-analysis/free-times-def.mjs` | `free-times-def.txt`（`hasFreeTimes`/`getDrawIds` 定义） |
| `.\bin\node\node.exe runtime/tmp/official-541.0.21/code-analysis/free-times-newctx.mjs` | `free-times-newctx.txt`（红点条件上下文） |
| `.\bin\node\node.exe runtime/tmp/official-541.0.21/code-analysis/macro-rows.mjs` | `macro-rows.txt`（五表宏行成本/奖励字段） |
| `.\bin\node\node.exe runtime/tmp/official-541.0.21/code-analysis/define-snippets.mjs` / `config-name-context.mjs` / `ctrl-mapping-context.mjs` | `define-snippets.txt`、`config-name-context.txt`、`ctrl-mapping-context.txt`（tmpType/界面入口） |
| `.\bin\node\node.exe runtime/tmp/official-541.0.21/code-analysis/new-ctrl-call-methods.mjs` | `new-ctrl-call-methods.txt`（控制器实际调用方法与基类动态模板） |

冻结旧包证据：`runtime/tmp/official-541.0.21/code-analysis/baseline-540.0.6-game.js`（sha256 `01f8a05e…ea5d`，11,920,145 字节；与 `runtime/tmp/official-540.0.6/extract/tar/game.js` 一致）；旧数据 `baseline-540.0.6-g-data.970f2.text`。

**只读声明**：本次仅写本文件与 `runtime/tmp/official-541.0.21/code-analysis/` 证据，未修改 `work/` 业务代码，未改 `work/game-pkg-latest`，未 commit，未发任何业务请求。活动开放状态、服务器扣费、奖励到账均未实机验证。
