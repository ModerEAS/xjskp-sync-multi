# 2026-12-21 限时领取 / 小游戏 / 兑换码 只读研究报告

- 日期：2026-12-21
- Status: Draft（只读调查 + 方案；未改业务代码、未发任何游戏请求、未操作账号/控制台）
- 范围：当前静态配置 `runtime/game-data/versions/970f2/g-data.970f2.text`（364 表）与客户端 `work/game-pkg-latest/tar/game.js`（对应 540.0.6；下文 `@N` 为 0-based 字符偏移）。
- 只读取证脚本：`runtime/tmp/timed-minigame-codes/01-tables.mjs` … `25-offsets.mjs`（只读配置与 `game.js`，不读账号状态）。
- 口径：配置值来自当前版本实解；服务端下发模板/账本字段只看客户端代码，未连服务器。凡标「未验证」的均未实机确认。

## 1. 结论摘要（先看这 7 条）

| # | 系统 | 是不是用户说的「到点可领」 | 结论 |
|---|---|---|---|
| 1 | **免费水滴（挑水工）** | 是，真·每天固定两个钟点窗 | 每天 **11:00–14:00、17:00–21:00** 两个窗口（`c_gameCfg.$freeWaterTime=[[11,14],[17,21]]`），每窗 **30 水滴**（`$freeWaterNum=[7,30]`，7=水滴）。窗口内点「领取」走 `gs.freeWater.recv {idx}`（idx=0/1）。窗口过后若广告可用，按钮会变成「补领」，走 `UT.share(13,{opType:1,id:idx})` 分享/看广告，不是免费直领。**现有自动化已覆盖「窗口内免费领」，未做广告补领。** |
| 2 | **福利宝箱** | 半个：不是固定时刻，是每 1 小时攒 1 个 | `c_benefitBox` 元数据 `$boxMax=8`、`$boxCd=3600`：每 3600 秒积 1 个，最多攒 8 个（一天最多 8 次，任何时刻有存货就能领）。`gs.benefitBox.draw {}` 无参数，按 `c_benefitBox` 的 type/weight 抽奖：type=1 有 5 条（含元宝 2~12、花坊币 6、水滴 10、加速卡 6、金币 200 的固定档），type=2 有 99 条（元宝 1~11 的权重档）。**现有自动化已覆盖。** |
| 3 | **花开有券（actFlowerCoupon，tmpType 7601）** | 是：每日任务 + 指定小时窗 + 每天 1 档 | 每天 5 个任务（`c_actFlowerCoupon.$taskNum=5`，从 7 条任务里给），完成后在**服务端模板给的小时窗 `recvHours` 内**领一张**兑换券（外部券码）**，每天只 1 档，按等级 `lvlMin/lvlMax` 匹配档位。**这不是游戏内兑换码**：客户端拿到 `code`/`codeExpireMs`/`jumpUrl`，复制券码后去抖音官方商店类的外部页面兑换（`WelfareUT.goFlowerCoupon`、`actFlowerCoupon_8~11` 文案）。面额/有效期/窗口小时数都在服务端模板，静态看不到。**现有自动化未覆盖。** |
| 4 | **8 个小游戏（c_miniGame）** | 不是「到点」，是常驻小游戏 | `wx_1001 花花合成`、`wx_1002 长管叠花`、`wx_1003 引水入渠`、`dy_2001 灵活走位`、`dy_2002 花环相扣`、`dy_2003 花园觅物`、`dy_2004 飞花引线`、`dy_2005 花盏合合`。`c_miniGameRwds` 50 条**全部是 `[[11,500]]`=500 金币**（11=金币，不是元宝），50 关共 **25,000 金币/游戏**；`time` 字段是防作弊最短完成秒数（1001 为 0 走默认 3 秒，其余 3 秒），**不是开放时间**。接口 `gs.miniGame.enterMiniGame {type}` → `startMiniGame {copyId,type}` → `endMiniGame {copyId,type}`。**当前 `c_open` 的 8 条 `miniGame_*` 全部 `closed:1`，静态版本默认关闭**；且没有找到「小游戏产出兑换码」的链路。**未实现。** |
| 5 | **游戏内兑换码（gs.redeem）** | 外部输入，不是定时产出 | 入口 `c_open` 的 `sys_redemptionCode`（sysNumber 61，lvl 1，未 closed）；另有一条 `redeem`（sysNumber 1284）`closed:1`。`gs.redeem.getInfo {}` 读，`gs.redeem.useCode {code}` 兑。全配置里**没有可枚举的固定公开码列表**，只有提示文案（`c_msgCode`：无效的兑换码/该激活码不存在等）和「兑换码奖励」邮件。**未实现；适合手工输入 + 提醒，不适合自动。** |
| 6 | **签到（c_sign / 登录有礼）** | 否（只按天，不按钟点） | `c_sign` 61 行，元数据 `$circleDays=30`、`$grade=[7,14,21,28]`、`$gradeReward`、`$sevenDayOpen=270001`；是周期签到，没找到按小时窗口。`c_actAnnivSign`（圣诞签到）12 档，同样不是钟点型。**不属于本次「时间点」目标，未展开。** |
| 7 | **「小游戏拿兑换码再兑换」** | — | **当前版本配置与客户端里没有找到「小游戏 → 游戏内兑换码」的证据。**全表扫 `voucher/jumpUrl/codeExpireMs/recvHours` 只在花开有券相关代码出现；`gs.redeemCodeShow.djdk` 只是埋点 `point:[7,bi]`，不产码。最接近用户描述的是 **花开有券**（任务→窗口内领外部券码→去外部兑换）。 |

## 2. 时间点 / 收益 / 成本 / 自动化一览

| 机会 | 时间点（以本机本地时间 `getHours()` 判） | 条件 / 次数 | 奖励（按配置实解） | 成本 / 广告 | 能否自动化 | 最小接口与请求预算 |
|---|---|---|---|---|---|---|
| 免费水滴窗口 1 | 11:00–14:00（含起点不含终点） | `sys_freeWater` 开放（主线 200001）；`freeWater.recvIdx` 当日未含 0 | 30 水滴 | 免费；窗口内直接领 | **已实现**（窗口内免费；不补领） | `gs.freeWater.recv {idx:0}`，≤1 次/日 |
| 免费水滴窗口 2 | 17:00–21:00 | 同上，idx=1 | 30 水滴 | 同上 | **已实现** | `gs.freeWater.recv {idx:1}`，≤1 次/日 |
| 免费水滴补领 | 窗口结束后、`UT.isCanAd(13)` 为真 | 未领 + 广告可用 | 30 水滴/窗 | **看广告/分享**（`UT.share(13,{opType:1,id:idx})`） | 不建议自动（广告） | 不纳入；预算 0 |
| 福利宝箱 | 无固定钟点：每 3600 秒 +1，上限 8 | 服务端 `benefitBoxTot.benefitBox.drawCnt/resetCntTime`；`sys_benefitBox` 开放（主线 210001） | 抽 `c_benefitBox`：type1 5 条固定档（元宝 2~12 / 花坊币 6 / 水滴 10 / 加速卡 6 / 金币 200），type2 99 条元宝 1~11 权重档；`$rwdType=[1,12,16,22,26]` | 免费；有存货即可领 | **已实现**（≤8 次/日） | `gs.benefitBox.draw {}`，有存货才发，≤8 次/日 |
| 花开有券任务奖 | 任务完成即可领（服务端进度） | 每日 5 条任务（从 7 条里给），`canRecvTaskRwd` 看 `progress >= value` 且未领 | 7 条任务池：3052×2→花坊币5；3006×65→水滴5；3016×25→加速卡5；3023×4→**金币 50,000**；3015×144→花坊币5；3002×192→水滴5；3024×100→加速卡5 | 需要先做对应花瓶（生产）；免费 | 可做**纯领取**（`recvTaskRwd`），但先只读验证 | `gs.actFlowerCoupon.recvTaskRwd {batchId,taskId}`，≤5 次/日 |
| 花开有券档位券 | **`recvHours` 小时窗**（服务端模板，未知具体几点） | `sysOpen act_flowerCoupon` 且活动 7601 在开；主线 680001；任务完成数 ≥ 档位 `needCnt`；等级在 `lvlMin..lvlMax`；当日未领（`hasRecvToday`：`code` 存在或 `recvMap` 任一 ≥1） | 一张外部兑换券（`code` + `codeExpireMs` + `jumpUrl`）；**面额未知**（配置无金额）；过期 `getVoucherCode` 返回 null | 免费；但必须卡小时窗、每天只 1 档 | **只能提醒 / 手工兑换**（券码敏感、外部异业券、档位/窗口服务端给） | 读：`gs.actFlowerCoupon.getRemainStock {batchId}` 可选；领：`recv {batchId,tierId}` ≤1 次/日（成功即停） |
| 8 个小游戏 | 常驻（无时间点）；**当前 `closed:1`** | 每游戏 50 关，`miniGameTot.map[type].rcdMap` 记每关；`c_miniGameRwds.time` 最短 3 秒防作弊 | 每关 500 金币；满打 25,000 金币/游戏（8 个全打 200,000 金币，理论上限） | 要真人玩/按规则过关；免费 | 不建议：全 closed、收益只有金币、需操作游戏且要防作弊时长 | 每关 enter/start/end 3 次 → 50 关 150 次/游戏，预算过高 |
| 游戏内兑换码 | 无固定时间 | 外部输入；`c_open.sys_redemptionCode` 开放 | 按码而定（邮件发放）；静态无公开码表 | 免费 | **只做手工录入/提醒**，不自动试码 | `gs.redeem.getInfo {}`（读）、`useCode {code}`（人工触发） |

## 3. 证据

### 3.1 配置（`runtime/game-data/versions/970f2/g-data.970f2.text`）

- **免费水滴**：`c_gameCfg` 元数据 `$freeWaterTime=[[11,14],[17,21]]`、`$freeWaterNum=[7,30]`、`$freeWaterDmd=[1,5]`（后者只被客户端读来展示/补领状态；补领逻辑见 `PFreeWaterComp._refreshBtnState`）。`c_open.sys_freeWater`：`cnd:[["$mainTask","200001"]]`，未 closed。
- **福利宝箱**：`c_benefitBox` 元数据 `{"$boxMax":8,"$boxCd":3600,"$rwdType":[1,12,16,22,26],"id":-1}`；行 1..5 为 type=1（如 id1 `items:[1,12]`、`wgt:10`、`$rwdShow:"2~12"`；id2 `[1002,6]`；id3 `[7,10]`；id4 `[1001,6]`；id5 `[11,200]`），id 6..104 为 type=2（`[1,11]`…`[1,1]` 共 99 条，各有 `wgt`）。`c_open.sys_benefitBox`：`cnd:[["$mainTask","210001"]]`。
- **花开有券**：`c_act` 行 `{name:"花开有券",isAct:1,id:7601}`；`c_open.act_flowerCoupon`：`cnd:[["$mainTask","680001"]]`，未 closed。`c_actFlowerCoupon` 元数据 `{"$taskNum":5}`；7 行任务：`id|type|value|reward|weight` = `1|3052|2|[[1002,5]]|100`；`2|3006|65|[[7,5]]|100`；`3|3016|25|[[1001,5]]|100`；`4|3023|4|[[11,50000]]|100`；`5|3015|144|[[1002,5]]|100`；`6|3002|192|[[7,5]]|100`；`7|3024|100|[[1001,5]]|100`（物品名：7 水滴、11 金币、1001 加速卡、1002 花坊币）。**档位表、`recvHours`、`jumpUrl`、券面额与有效期都不在静态表，在服务端同步的 `actTot` 模板/实例里。**
- **小游戏**：`c_miniGame` 8 行：`wx_1001 花花合成`、`wx_1002 长管叠花`、`wx_1003 引水入渠`、`dy_2001 灵活走位`、`dy_2002 花环相扣`、`dy_2003 花园觅物`、`dy_2004 飞花引线`、`dy_2005 花盏合合`（均 `lvlMax:50, rwdTypes:1, rwdIds:1`）。`c_miniGameRwds` 51 行（1001..1050 + 元数据）：**50 条全为 `reward:[[11,500]]`**，1001 `time:0`、1002..1050 `time:3`。`c_open` 8 条 `miniGame_*` 全部 `"closed":1`。
- **兑换码**：`c_open` 有 `sys_redemptionCode`（`sysNumber:61,title:"兑换码",lvl:1`）与 `redeem`（`sysNumber:1284,title:"兑换码功能",closed:1`）；`c_informType` 有 `CHAT_TYPE_REDEEM_CODE`；`c_msgCode` 有「无效的兑换码」「该激活码不存在，请核对后重新输入」等；`c_mail` 有 `ttl:兑换码奖励`。全配置没有名为兑换码/礼包码的表，也没有固定公开码清单。
- **签到**：`c_sign` 61 行 + 元数据 `$circleDays=30/$grade=[7,14,21,28]/$gradeReward/$sevenDayOpen=270001`；`c_actAnnivSign` 13 行 + `$reSignItem/$reSign/$maxNum=12`。未发现钟点窗字段。

### 3.2 客户端（`work/game-pkg-latest/tar/game.js`，0-based 偏移）

- **免费水滴**：`PFreeWaterComp` 起 `@2107171`，`_refreshBtnState` `@2107543`：`a` 在 `[startHour:00, endHour:00)` 内且未领→按钮态 1；窗口已过且未领且 `UT.isCanAd(13)`→态 3（补领）；`_tap_btn_get`→`freeWaterCtrl.recv(idx)`，`_tap_btn_patch`→`UT.share(13,{opType:1,id:idx})`。`FreeWaterCtrl.recv` → `gs.freeWater.recv` `@8588983`，参数 `{idx}`；`recvIdx` 按 `calIsRefresh(rTime)` 当日重置。
- **福利宝箱**：`BenefitBoxCtrl` 起 `@8585449`；`getBenefitBoxInfo` `@8586913`（`drawCnt<$boxMax` 且 `elapsed>=$boxCd` 时 `drawCnt += floor(elapsed/$boxCd)`）；`gs.benefitBox.draw` `@8587289`。`work/benefit-box-state.mjs` 头部注释（第 9–15 行）记录了同款语义：`sync.benefitBoxTot.benefitBox={drawCnt,resetCntTime}`；`enterBox({point:[9,bi]})` 只是埋点，不需要调。
- **花开有券**：`ActFlowerCouponCtrl` 起 `@8835331`（长 4173 字符）。`recv` → `gs.actFlowerCoupon.recv {batchId,tierId}` `@8835646`；`getRemainStock {batchId}` `@8835758`（回调取 `$ext.iv`）；`recvTaskRwd {batchId,taskId}` `@8835925`。`canRecvTier` `@8837333`；`hasRecvToday` `@8838303`；`getVoucherCode` `@8838463`（`codeExpireMs>0 && now>=expire` 返回 null）；`isInRecvTime` `@8839104`（`now.getHours()` 落在 `[recvHours[0], recvHours[1])`）；`_ensureDailyLocal` 用 `equalsDay(rTime, now)` 重置 `taskList/recvMap/code`。客户端提示：`getRemainStock<=0`→4923；完成数 < `needCnt`→4924 并跳快速任务 57；不在 `recvHours`→4927（带下次时间）。`WelfareUT.goFlowerCoupon` `@4181543` 附近：复制券码到剪贴板或 `openUrl(jumpUrl)` 去外部兑换。
- **小游戏**：`MiniGameMgr` `@8554779` 附近：`_onSyncData` 读 `miniGameTot`；`enterMiniGame` → `gs.miniGame.enterMiniGame {type}` `@8554870`。`MiniGameCtrl`：`startMiniGame` `@8554223`、`endMiniGame` `@8554347`（参数含 `copyId`、`type`）；`miniGameTot.map[type]` 结构 `IMiniGame`（`miniGameTot:"35:IMiniGameTot"`，`map:"0:{[type:string]:IMiniGame}"`）。`c_miniGameRwds.time` 用于结束时间校验（短于 `time||3` 秒会被拒，见 `c_msgCode` 713 附近代码）。
- **兑换码**：`RedeemCtrl`：`getInfo`→`gs.redeem.getInfo {}`、`useCode`→`gs.redeem.useCode {code}`（`@8544682` 附近）；`PRedeemCodeDlg._tap_btn_confirm`：`code` 不以 `ATLASCODE` 开头时调 `redeemCtrl.useCode({code})`，成功后按邮件/物品展示；`gs.redeemCodeShow.djdk {point:[7,bi]}` 只是埋点（`reportRedeemCode`）。`sdkRedeemList`（`RedeemCtrl.getSdkRedeemInfo`，如 bonbon 论坛绑定）是 SDK 侧数据，不是本游戏码。
- **开关语义**：`SysOpenCtrl.isOpen` 先看 `openCtrl.isOpened(id, ...)`；`OpenCtrl._checkOpened` 在 `$switch.adapters/apiAdaptersMap` 不匹配时返回 false，`_checkHas` 对 `closed` 返回 false；`c_open` 的 `closed:1` 即静态关闭。服务端 `openMap` 是否能动态改开未验证。

### 3.3 现有自动化覆盖（`work/`）

- **免费水滴**：已实现。`work/free-water-state.mjs:10-12` 定义接口 `gs.freeWater.recv`；`:18-19` 兜底窗口与数量；`:76-92` 读 `c_gameCfg.$freeWaterTime/$freeWaterNum/$freeWaterDmd`；`:125-153` 算 `inTimeWindow`（`nowMs>startAtMs && nowMs<endAtMs`）且 `canReceive = waterDropLow && inTimeWindow && !isReceived`（水位低于阈值才领，阈值默认 16 见 `:14`）；`:157-204` 汇总。`work/garden-free-water-receive-line.mjs:31-32` 用环境变量 `AUTO_HANDLE_FREE_WATER==="0"` 关闭（默认开）；只走 `gs.freeWater.recv` 免费领取，未调用 `share(13)` 广告补领。
- **福利宝箱**：已实现。`work/benefit-box-state.mjs:16-18` 接口 `gs.benefitBox.draw`；`:23-24` 默认 `$boxMax=8,$boxCd=3600`；`:122-165`（`resolveAvailableBoxes`）复刻按小时累积、上限 8；`:167-231` 生成可领动作（有存货才产生）。`work/benefit-box-line.mjs:34` 环境变量 `AUTO_BENEFIT_BOX==="0"` 关闭（默认开）。`work/automation-game-contract.mjs:105`（`iface("free-water","gs.freeWater.recv",["idx"])`）、`:155`（`iface("benefit-box","gs.benefitBox.draw",[],{literal:true})`）已登记。
- **未覆盖**：`work/` 中检索不到 `actFlowerCoupon`、`gs.redeem.useCode`、`gs.redeem.getInfo`、`gs.miniGame.*` 的实现（只在契约/经验归类里出现了 freeWater/benefitBox）。
- **新增请求接口的既有门禁**（若将来实现）：须同时登记 `work/automation-game-contract.mjs`、在 `work/experience-settlement.mjs` 归类、进 `work/system/package-green.mjs` 的 WORK_FILES，并通过 `npm run check` 与 `npm run typecheck`（AGENTS §18.6）。本次不实现。

## 4. 只读方案（建议）

### 4.1 总建议

1. **免费水滴与福利宝箱**：无需改动；现有自动化已覆盖「窗口内免费领」与「宝箱按小时累积领」。不要新增广告补领/分享补领（属看广告，且现有实现有意不做）。
2. **花开有券**：唯一值得新增的「定时」机会，但只建议做**只读提醒 + 手工领取/兑换**，不建议自动 `recv` 券码或自动打开外部链接。
3. **小游戏**：8 个当前全 `closed:1`，奖励只有金币（500/关，50 关 25,000），要真实操作且客户端有 3 秒最短完成校验；投入大、收益低、易触发防作弊。**不做自动化**；只在状态页显示「是否开放」即可（0 请求，从同步数据读）。
4. **兑换码**：没有可枚举码表，是外部输入。**只做手工录入入口/提醒**，不自动试码、不遍历码、不在日志/文档打印 code。

### 4.2 分阶段（如用户批准实现）

- **Phase 0（只读，0 请求）**：从测试号已有的同步快照里读 `actTot` 中 tmpType 7601 的活动实例与模板：只输出字段名/计数/是否匹配（例如 `hasActivity`、`recvHours`、`tiers.length`、`needCnt`、`taskList.length`、`hasCode`、`codeExpireMs>now`、`recvMap` 是否非空），不打印 `code`/`jumpUrl`/账号标识。同时确认 `openMap` 是否把 8 个 miniGame 或 `redeem` 动态打开。若没有现成快照，再申请一次测试号只读同步（预算 1 次请求，仅测试号）。
- **Phase 1（只提醒，0 请求）**：状态页新增「花开有券」卡片：是否在开、`recvHours` 窗口（服务端给）、当前等级档位、`needCnt`、今日是否已领、券是否过期（布尔）；到窗口时给本机提醒。不自动请求、不自动兑换、不展示完整券码（需要时由用户点开客户端手动复制）。默认关闭，只有显式开启才显示。
- **Phase 2（测试号单次验证后再决定，默认关）**：只自动化「纯领取」：`recvTaskRwd`（≤5 次/日）与窗口内 `recv`（≤1 次/日）。前置：活动在开、任务完成数≥needCnt、当前在 `recvHours`、当日未领、`getRemainStock` 有库存；两阶段 pending 落盘、单轮 1 次、成功即停、失败冷却；不自动点 `jumpUrl`、不打印/保存明文券码到日志。新增接口必须补齐 §18.6 五项门禁。请求预算：测试号首验 **1 次** `recv`（或先 0 请求只读）；不跑 loop、不遍历。
- **兑换码功能**：若做，只做手工输入框（用户自己贴码）→ 调用一次 `gs.redeem.useCode {code}` 前要求用户确认；不记录明文码；错误按 `c_msgCode` 提示（无效/已使用/过期）。不自动试码。

## 5. 仍不确定项与风险

- **服务端模板未知**：花开有券的 `recvHours` 具体小时、档位 `needCnt`/`lvlMin`/`lvlMax`、`taskList`、`jumpUrl`、券面额、`codeExpireMs` 有效期都来自服务端 `actTot`，静态表没有。需 Phase 0 只读快照确认；现在不能承诺「几点能领」。
- **活动是否在开未知**：`c_act` 只有 `{id:7601,name:"花开有券",isAct:1}`；当前测试号/主号是否有活跃的 7601、主线 680001 是否已达、等级在哪档，均未读取（本次未碰账号状态）。
- **小游戏关闭状态**：`c_open` 8 条 `closed:1`；但 `openMap` 由服务端下发可能动态打开，未实机确认。若打开，也要按真实游戏规则操作，不能改客户端/伪造分数（AGENTS §18.1 明确不做篡改游戏过程）。
- **兑换码入口两条并存**：`sys_redemptionCode`（开放）与 `redeem`（closed:1）谁实际挂出、哪个弹窗触发 `gs.redeem.useCode`，未实机验证；`ATLASCODE` 前缀走特殊分支（可能不是普通码）。
- **外部券风险**：花开有券券码是异业合作券（客户端复制/打开外部页面），不是游戏内资产；面额不明、有 `codeExpireMs` 过期、泄漏后可能被他人使用。**任何日志、状态文档、汇报都不得出现完整 code 或 jumpUrl**（只写「有码/已过期」布尔）。
- **跨天/时区**：客户端用本机 `getHours()` 与 `equalsDay(rTime, now)` 判窗与日重置，服务端账本为准；自动化若按本机时钟调度，需考虑时区（当前 Asia/Shanghai）和服务器重置差异；窗口边界用 `nowMs>start && nowMs<end`（现有 free-water 实现）。
- **误领/防刷**：花开有券每日只 1 档，按等级匹配；升级换档可能错过一档；`getRemainStock` 库存可能为 0（提示 4923）。自动 `recv` 前必须检查当日未领与库存，失败不重试。
- **隐私**：本次只读配置与客户端源码，未读任何账号状态/日志/凭据；未发 HTTP、未调控制台、未启停 43722、未改设置/状态。所有证据为公开静态配置与源码。

## 6. 下一步（只读 / 实机）

1. 主线提供测试号的一份**已有同步快照**（或授权 1 次只读同步），按 Phase 0 的字段白名单检查 `actTot`（7601 的 `recvHours`/tiers/`taskList`/`codeExpireMs`）与 `openMap`（miniGame_*、redeem）。
2. 若确认有活跃 7601：先做 Phase 1 只读提醒（0 请求）；用户确认后再评估 Phase 2 的测试号单次 `recv` 验证。
3. 若用户更关心「小游戏拿兑换码」，请让用户指认入口截图/活动名（不贴账号信息）；当前配置里没有该链路，最接近的是花开有券（外部券）与 8 个小游戏（只给金币）。

## 7. 只读脚本索引（均在 `runtime/tmp/timed-minigame-codes/`）

- `01-tables.mjs`：列 364 表名；`02-schema.mjs`：候选表字段/行数；`03-candidates.mjs`：c_miniGame/c_actFlowerCoupon/c_sign/c_gameCfg；`04-more.mjs`：小游戏奖励表/时间字段全表扫描；`05-src-scan.mjs`/`07-redeem.mjs`/`08-classes.mjs`/`09-redeem-classes.mjs`：客户端类与接口；`10~22`：时间窗/宝箱/花开有券/小游戏细节；`23-check.mjs`/`24-cite.mjs`/`25-offsets.mjs`：行号与偏移引用。
- 全部脚本只 `import` 现有只读库（`runtime/tmp/minigame-research/lib.mjs`）读取静态配置和 `game.js`，不写业务文件、不发请求。
