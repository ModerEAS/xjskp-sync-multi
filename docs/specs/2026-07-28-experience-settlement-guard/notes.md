# 玩家经验精细门禁事实笔记

完整逐接口结算分类和平台循环映射见
[`experience-matrix.md`](experience-matrix.md)。本文件保留关键源码位置、配置摘要和
真实日志证据。

## 客户端源码

- 当前事实源为 `390.0.28`：
  `xjskp-sync-multi-next/work/game-pkg-latest/tar/game.js`。
- 已在当前压缩源码中重新核对 `calOrderFlowerExp`、`calOrderExp`、居民/顾客/宫廷/
  主线/循环便签/组团接口和 `POrderTeamFinishDlg` 最终经验公式。
- 下列 `380.0.25` 行号来自现有格式化产物，用于提供可读位置；它们不是当前版本声明。
- 个人土地收获回调：
  `client-analysis/versions/380.0.25/generated/game.formatted.js:44150`
- 物品 2 映射 `lvlExp`：
  `client-analysis/versions/380.0.25/generated/game.formatted.js:203820`
- 玩家经验条：
  `client-analysis/versions/380.0.25/generated/game.formatted.js:46239`
- 居民订单经验：
  `client-analysis/versions/380.0.25/generated/game.formatted.js:52147`
- 顾客订单奖励计算：
  `client-analysis/versions/380.0.25/generated/game.formatted.js:213417`
- 顾客订单完成按钮：
  `client-analysis/versions/380.0.25/generated/game.formatted.js:53333`
- 宫廷订单经验：
  `client-analysis/versions/380.0.25/generated/game.formatted.js:52782`
- 团队订单领奖经验：
  `client-analysis/versions/380.0.25/generated/game.formatted.js:56635`
- 团队订单提交后累计奖励展示：
  `client-analysis/versions/380.0.25/generated/game.formatted.js:56304`
  和 `client-analysis/versions/380.0.25/generated/game.formatted.js:56482`
- 团队订单完成弹窗与领奖按钮：
  `client-analysis/versions/380.0.25/generated/game.formatted.js:56657`
- 客户端订单技能公式：
  `client-analysis/versions/380.0.25/generated/game.formatted.js:197207`
- 培养技能 UI 描述使用 `flowerAdvance_<skillType>`，类型 2 当前文案为
  “鲜花经验收益增加”：
  `client-analysis/versions/380.0.25/generated/game.formatted.js:18316`
- 培养技能按槽位累计比例及通用取整公式
  `round(base × (1 + skillAdd))`：
  `client-analysis/versions/380.0.25/generated/game.formatted.js:222301`

## 当前平台实现（2026-07-29）

- 经验接口分类、静态配置解码、逐模块预测器和严格边界判断：
  `xjskp-sync-multi-next/work/experience-settlement.mjs`
- 动作级门禁、成功响应合并、物品2审计和同账号经验动作互斥：
  `xjskp-sync-multi-next/work/inspect-garden-dryrun.mjs`
- 组团账号历史最高完整结算经验、冷启动和历史最高值×2门槛：
  `xjskp-sync-multi-next/work/team-order-experience-history.mjs`
- 经验保护门槛固定为当前等级升级需求的0.5%：
  `reserveExp = ceil(requiredExp × 0.005)`；不提供用户配置。
- 已知动作统一按
  `currentExp + predictedMaxExp < requiredExp - reserveExp`
  放行；相等、超过、经验状态未知、预测未知和配置不兼容都跳过当前有经验动作。
- 已知 `predictedMaxExp=0` 不可能导致升级，即使当前已到99.5%保护线也放行。
- 预测门禁不再终止整轮；无经验模块继续运行。只有非预期真实经验或实际经验超过
  预测上界仍停止后续收益动作。
- 无历史冷启动授权携带 `teamOrderReservationId`，只允许准确的49/99越线居民订单请求
  绕过通用经验门禁。
- `gs.usr.lazySync`、登录和心跳属于权威同步接口：其物品2变化会合并到最新快照，
  但不归因成这些接口自身的经验奖励。
- 普通无经验接口若直接返回物品2，或收益动作实际物品2超过预测上界，当前动作响应
  先合并，随后停止后续收益动作。
- 当前生产代码中出现的 51 个字面量 `gs.*` 接口已逐一归入明确白名单或经验分类；
  分类器对任何未登记接口返回 `unknown`，包装器在业务请求发出前失败关闭。不能再用
  “没写进经验集合就按 0 经验”作为默认行为。
- `gs.taskDly.recv`、`gs.taskSys.recv`、`gs.taskSys.recvOneKey` 和
  `gs.pearl.draw` 当前平台未调用，但当前配置已证明它们可以结算玩家经验，因此保持
  `unknown`；未来接入前必须新增对应预测器和测试。
- 组团最终历史样本优先读取 `recvRwd` 响应的物品2增量，不用单纯
  `after.lvlExp - before.lvlExp`；因此领奖同时升级并重置 `lvlExp` 时仍可记录完整样本。
- 新模块及组团运行依赖已加入绿色包白名单和 `npm run check`。

## 当前配置解码结果

- 当前运行时解析器实际选择：
  `xjskp-sync-multi-next/work/g-data.4fd7c.text`。目录中虽然另有其他配置文件，
  但经验预测以 `static-config-path.mjs` 和当前包资源映射选中的文件为准。
- `c_flower`：533 行；`c_flowerArt`：1346 行。
- `c_flowerLvl`：5931 行，5700 行显式包含 `harvestExp`，值域 10～20。
- `c_flowerLvlCfg`：当前等级回退配置包含 `harvestExp=20`。
- `c_task_main`：当前 701 行中，任务 `310001` 奖励经验 200，任务 `400001`
  奖励经验 400。
- `c_actCyclicNote`：36 行，当前奖励均没有物品 2。
- `c_fashionSuit[10040]`：六件套，
  `attrExt=[[114,1]]`、`specialValue=[5000]`，表示完整套装每日首次宫廷订单
  增加 50% 经验。
- `c_monthCard.$expAdd=2500`，即 25%。
- 顾客订单花艺示例：
  - `301612`：基础经验 328。
  - `302009`：基础经验 966。
  - `302920`：基础经验 361。

## 2026-07-29 当前客户端公式纠偏

- 顾客订单不能把所有材料花技能比例相加后作用到花艺基础经验。客户端对每种组成花
  分别读取该花 `c_flower.exp` 与培养技能类型 2，分别调用 `calOrderExp`，再与
  花艺 `cPrice[2]` 相加、乘订单数量，最后乘贵族加成并取整。
- 宫廷订单不是把技能、贵族、套装逐层相乘。客户端先计算花朵基础总经验，再一次性
  使用 `round(baseTotalExp × (1 + nobleAdd + flowerSkillAdd + suitAdd))`。
- 宫廷套装不能读取平台自造布尔字段。完整度来自
  `fashionTot.fashionUnitMap` 六件部件的 `cTime`，当日触发次数来自
  `fashionTot.fashionMap[10040].triggerRcd[114]`；关键状态缺失时预测未知并阻止。
- 修正前已观察到四类预期红灯：未知接口被误归为 `none`、当前配置未解码
  `c_fashionSuit`、顾客订单材料花技能公式错误、宫廷订单真实套装状态无法预测。
  修正后经验模块 13/13、未知接口集成用例 1/1、经验及宫廷聚焦循环用例 12/12
  通过；完整回归结果以本文件末尾本轮验证记录为准。

## 真实日志

当前日志：

`xjskp-sync-multi-next/runtime/logs/2088412652822060/auto-plant-20260728-131109.log`

循环 2 中，第一批土地收获完成后，后续门禁刷新仍重复使用
`currentExp=7225726`；第二批收获也基于同一个值，直到后续等待刷新才变化。
该日志用于证明门禁快照滞后，不用于反推土地服务端精确经验公式。

2026-07-29 首次土地校准失败日志：

`xjskp-sync-multi-next/runtime/logs/2088412652822060/auto-plant-20260729-153127.log`

- 蓝叶苏铁 `23105` 当前培养等级 18，`c_flowerLvl[2310518].harvestExp=20`。
- 账号该花槽位 1 使用技能 `2009`；配置为 `skillType=2`、`valueType=2`、
  `value1=900`，即鲜花经验收益增加 9%。
- 原预测只读取基础值，`predictedMaxExp=20`；真实单块土地响应
  `actualExpDelta=22`，保护器以 `experience-exceeded-prediction` 停止收益动作。
- `round(20 × 1.09)=22` 与真实响应完全一致，证明差异来自花朵培养技能，不是
  猜测的统一 10%系数。

2026-07-29 修正后真实复核日志：

`xjskp-sync-multi-next/runtime/logs/2088412652822060/auto-plant-20260729-154702.log`

- `automationReady` 后首轮逐块收获 46 块成熟土地，`harvestMature` 记录
  `requestedCount=46`、`harvestedCount=46`。
- 土地阶段玩家经验由 `9600933` 增至 `9601945`，累计
  `1012 = 46 × 22`；没有 `experience-exceeded-prediction` 或 `cycleError`。
- 首轮最终 `cycleErrorCount=0`，平台保留同账号循环继续监测。

## 组团延迟结算证据边界

- `takeOrder`/`takeStoredOrder` 创建待结算订单，`submitOrder` 增加
  `orderTeam.rwd[2]`，`recvRwd` 最终写入玩家经验。
- 完成弹窗未见自动倒计时领奖。
- `IOrderTeam` 未见完成奖励的保留截止时间字段。
- `$storeTime=1800` 是未开始订单的暂存时间，不是完成奖励保留时间。
- 当前日志中的约 53 秒等待发生在 `recvRwd` 已发出之后，不能证明“不领奖也能安全
  延迟结算”。
- 未执行跨重启、跨日且不调用 `recvRwd` 的真实账号验证，因此该保留规则仍为未知。

## 已确认的组团经验保护决策

- 组团是不可中途停止的绑定任务；49/99越线前是唯一业务门禁点。
- 当前账号没有完整组团历史且用户开启49/99保护：保持49/99。
- 当前账号没有完整组团历史且用户关闭49/99保护：首场忽略经验门槛并完整执行，
  视为用户明确授权冷启动风险。
- 首场完整结算后记录最终物品2经验，建立账号历史最高值。
- 后续组团上界固定为 `账号历史最高值 × 2`；即使用户继续关闭49/99保护也强制生效。
- 放行要求为：
  `remainingLevelExp > reserveExp + triggeringResidentOrderMaxExp + accountHistoricalMaxFinalExp × 2`。
- 组团开始后暂停同账号其他经验收益动作；提交、等待、恢复和最终领奖都不能被中途
  经验门禁打断。

## 离线验证记录（2026-07-29）

- 已观察预期红灯：新模块不存在、旧快照导致第二笔误放行、权威同步被误判为经验动作、
  跨等级后 `lvlExp` 差值无法建立历史样本、绿色包漏运行依赖。
- 经验配置/历史/状态合并/打包专项：71/71 通过。
- `npm run check`：通过。
- `npm test`：666/666 通过。
- 0.5%门槛专项（经验、历史、循环、订单状态、控制台）：225/225 通过。
- 0.5%门槛改造后的 `npm run check`：通过；`npm test`：667/667 通过。
- 补漏定向测试（零经验、冷启动请求透传、整轮继续、控制台门控）：178/178 通过。
- 补漏完成后的 `npm run check`：通过；`npm test`：669/669 通过。
- 土地培养技能修正的经验与循环聚焦测试：156/156 通过。
- 土地培养技能修正后的 `npm run check`：通过；`npm test`：670/670 通过。
- 已在用户授权的原账号循环中验证蓝叶苏铁单块 22 经验及 46 块连续收获；其他
  花朵/技能组合、临界保护线和组团仍待真实校准。
- 390.0.28 全面复查纠偏后：经验预测/组团历史/状态合并专项 71/71、
  `inspect-garden-cycle.test.mjs` 完整 146/146、`npm run check` 通过、
  `npm test` 673/673 通过。
- 当前生产代码接口扫描共 51 个字面量 `gs.*` 调用：
  `N=38`、`C=2`、`D=8`、`P=3`、`unknown=0`。扫描排除测试和官方客户端包，
  只统计平台生产模块。
- 本轮验证命令只执行离线读取、代码测试和静态检查，没有主动调用真实游戏接口，
  也没有发出启动/停止命令。实时状态文件显示现场原有后台循环在
  2026-07-29 16:38:31 已运行到第 50 轮；因此本轮文件修正只有在进程重启后才会
  被该后台循环加载，不能把离线通过描述成当前进程已生效。

## Task 7 官方结算契约复查（2026-07-29）

### 当前事实源

- `latest-game-info.json`：`appVersion=390.0.28`。
- 官方压缩源码：
  `xjskp-sync-multi-next/work/game-pkg-latest/tar/game.js`。
- 文件大小：`9,666,462` 字节。
- SHA-256：
  `94913887F41D0D96975DB156723F1795C75C3D7FB53FF097D67FEC6629A80D8E`。
- `xjskp-sync-multi-next/client-analysis/latest.json` 仍是 `380.0.25`，因此本任务
  没有用该格式化版本替代当前官方源码作实现依据。

### 官方源码确认的字段职责

- `IUsr` 明确包含 `lvl` 和 `lvlExp`；物品 ID 2 映射到属性名 `lvlExp`。
- `IUsrTot` 同时包含玩家 `data`、出入变化 `oi` 和 `itemAddChg`。
- `UsrCtrl.updateTot` 先用 `data` 更新玩家状态；`oi.bd` 进入背包/属性绝对更新路径。
- `oi.bi`、`oi.bo` 合入物品变化事件并触发变化/新增通知，不直接再次写入
  `lvlExp` 状态。
- `itemAddChg` 用于奖励记录和飞行动画；收获奖励展示同时读取 `oi.bi`。两者是同一
  奖励的不同视图，不能分别累计。
- 当前官方源码没有证明 `$usrTot.data.bag[2]` 是独立可用的玩家经验权威字段；
  解析器会记录该候选，但在缺少官方权威字段时失败关闭，不能猜测采用。

### 平台根因与修复

- 旧 `mergeGameSync` 会先复制绝对 `lvlExp`，随后通用物品合并又把物品 2 的
  `itemAddChg/oi.bi/oi.bo` 加入经验，违反官方状态/展示职责。
- 包装器先合并响应、业务调用方再合并局部快照、轮末回写的链路会让同一展示增量
  再次进入旧合并逻辑。
- 新解析器对同一路径只读取一次，去重 `itemAddChg.itemMap`、记录列表和
  `oi.bi/oi.bo`；绝对值冲突或绝对/展示增量不一致都会保留冲突。
- `mergeGameSync` 和 `mergeExperienceSync` 最终只应用解析出的权威经验状态；
  展示增量只用于计算审计中的实际增量和验证绝对状态，不再修改状态。
- 同等级绝对值下降时保留原经验上界并记录回退；只有响应明确给出更高等级及绝对
  经验时才接受本级经验下降。
- 响应完全没有经验字段时保留原快照并记录 `no-experience-evidence`；这只表示
  “本次没有证据”，不是“服务端确认经验没有变化”。

### Task 7 TDD 与离线验证

- 红灯已实际观察：
  - 缺少 `parseExperienceSettlementEvidence` 导出。
  - 绝对 `lvlExp` 与 `itemAddChg/oi.bi` 被重复累计。
  - 同一响应经包装器与调用方合并后可再次应用。
  - 同等级 `lazySync` 较小快照未失败关闭。
  - 活跃组团在冲突后被提前阻断最终领奖。
  - 已发送但失败、以及请求前阻止的收益动作缺少独立审计身份。
- 绿灯新鲜结果：
  - `garden-state.test.mjs`：57/57。
  - `experience-settlement.test.mjs`：13/13。
  - `team-order-experience-history.test.mjs`：7/7。
  - `inspect-garden-cycle.test.mjs`：149/149。
  - `npm run check`：通过。
  - `npm test`：682/682。

### T7.5 受控真实复核

- 用户明确授权后，使用官方 `stop-system.ps1` 停止 PID `47356`。
- 按用户要求，不使用隐藏窗口；在可见 PowerShell 黑窗口 PID `3212` 中运行官方
  `start-system.ps1 -Port 43722`。新服务 PID `40928` 是该窗口的子进程。
- 通过本地控制台正式会话令牌和 profile start 接口启动账号循环；worker thread
  `1` 达到 `automationReady`。
- 新日志：
  `xjskp-sync-multi-next/runtime/logs/2088412652822060/auto-plant-20260729-180847.log`。

循环 1 的同等级经验链：

1. 第一批 16 块逐块收获：每块预测/实际 `19/19`，
   `9650694 → 9650998`，累计 304。
2. 顾客订单 `exp-1-40`：预测/实际 `474/474`，
   `9650998 → 9651472`。
3. 第二批 16 块逐块收获：每块预测/实际 `11/11`，
   `9651472 → 9651648`，累计 176。

真实响应证据：

- 32 次土地收获均包含绝对 `$usrTot.data.lvlExp`，同时包含展示记录
  `$usrTot.itemAddChg.itemAddRcdList[0].itemMap[2]` 与 `$usrTot.oi.bi[2]`。
- 土地绝对增量与两个展示容器完全一致，全部解析为
  `authoritative-absolute`，没有重复累计。
- 顾客订单包含绝对 `$usrTot.data.lvlExp` 与 `$usrTot.oi.bi[2]`；
  循环 1、2、3 的预测/实际分别为 `474/474`、`141/141`、`323/323`。
- 动作后的 `lazySync` 若不含经验字段，日志正确记录
  `no-experience-evidence`，没有伪称权威确认。
- 截至结构化汇总时，绝对经验审计 35 条，同等级下降 0、证据冲突 0、
  `experienceSnapshotRegression` 0、`experienceUnexpectedSettlement` 0、
  `experience-exceeded-prediction` 0。

18:12:50 最终状态复核：

- 可见窗口 PID `3212`，服务 PID `40928`，worker thread `1`。
- 循环 6，`statusMode=loop-refresh`，44 级经验 `9652960`，门禁未阻止。
- 新日志累计 254 条脱敏审计，其中绝对经验审计 67 条、逐块土地收获 64 次、
  顾客订单 3 笔；冲突、回退、未预期结算、预测超界和致命错误均为 0。
- 服务和循环保留运行。T7.5 对顾客订单与逐块土地收获的最低真实覆盖已完成；
  宫廷、居民、任务和组团的响应形状仍不能据此宣称已实机覆盖。

## 2026-07-30 49/99动态门禁候选链修复

### 现场症状

- 控制台仍显示循环运行，但丝绸49单、建材50单均为“居民订单板停单”。
- 居民订单板总数99，订单材料充足、冷却结束、非视频。
- 账号设置 `teamOrderTriggerProtectionEnabled=false`，当时双倍金币超过3分钟，
  经验保护总进度也未到99.5%。

### 精确根因

- `getSpecialOrderCompletionCounts` 把“需要动态经验判断”误当成“已经决定保护”，
  先令 `pauseSpecialOrders=true`。
- `summarizeSpecialOrder` 因此把订单改成 `canFinish=false`。
- `getAutoSubmitOrderActions` 只能对 `canFinish=true` 的候选调用
  `evaluateTrigger`，造成候选生成与动态判定之间的循环依赖。
- 既有单元测试直接传入手工 `orderStatus`，没有经过
  `summarizeOrderFlowerStatus`，所以没有覆盖该生产路径。

### 修复边界

- 静态49/99保护、组团能力未就绪、双倍金币不超过3分钟继续在状态层提前停单。
- 已有历史的动态经验判定只负责最后一道组团经验空间门禁，不再提前破坏订单自身的
  材料、冷却和视频可提交性。
- 动态放行后只允许一笔越线订单。
- 首次决策创建的组团经验预留成为该次越线的唯一决策；同一动作的提交前复核复用，
  不再次计算。动作不一致时失败关闭。

### 真实证据

- 日志：
  `runtime/logs/2088412652822060/auto-plant-20260730-114313.log`。
- 门禁值：
  - 剩余等级经验：4552659。
  - 0.5%预留：78095。
  - 触发丝绸订单预测上界：550。
  - 账号历史最高完整组团经验：711750。
  - 组团预留上界：1423500。
  - 合计所需空间：1502145。
- `4552659 > 1502145`，真实决策为
  `historical-experience-space-available`，随后99→100。
- 组团运行 `2486e15e0ee7ea3cbef19534` 完成77单，实际经验697630、金币497910、
  错误0、未付费续组。
- 历史文件更新为 `sampleCount=2`、`lastFinalExp=697630`，
  `accountHistoricalMaxFinalExp=711750`。
- 最终运行进程已在决策复用补丁写入之后启动；居民订单板继续到108，账号循环
  保持正常。

## 2026-07-30 居民订单实机漂移

- 官方 `390.0.28` 再次确认普通、丝绸、装饰共用逐花经验链。
- 截至后续监控循环 16，当天日志取得丝绸 60 笔、装饰 62 笔权威绝对经验样本。
- 丝绸 8 笔、装饰 4 笔出现预测高于实际；最大高估分别为 135、270。
- 没有任何实际超过预测上界、冲突、回退或重复累计。
- 旧 `experienceSettlementAudit` 没有保存 `estimate.details`，无法可靠定位具体花朵、
  技能槽或贵族状态；禁止按差值猜测修正公式。
- 已补 `predictionDetails` 脱敏字段及红灯/绿灯测试，新生产日志已证明代码加载。
- 用户后续明确授权 1 笔普通订单样本；长期设置保持关闭，使用显式单轮/单步环境授权。
- `auto-plant-20260730-125846.log` 的 `exp-1-68`：
  `boxId=1`，`23115 × 7 + 23071 × 3`，技能 2 与贵族加成均为 0，
  预测/实际均为 1120，绝对经验 `11802828 → 11803948`。
- 同轮普通、特殊、顾客、宫廷和主线提交计数分别为 `1/0/0/0/0`，未观看广告，
  长期设置执行前后均为 `false`。
- 首次样本轮仍执行了土地收获 32、补种 16、浇水 0；已用成熟地红灯测试补上
  `AUTO_HANDLE_GARDEN_LAND=0`、订单前跳过土地收益动作和订单后立即结束。
- 按当时单笔授权没有再次发请求；样本后曾官方停服。
- 漂移详情和后续证据合同见
  [`task-08a-resident-order-prediction-drift.md`](task-08a-resident-order-prediction-drift.md)。
- 用户随后明确授权开启普通居民订单并继续监控。长期设置已通过正式 API 改为
  `true`，可见 PowerShell 启动链为 `39788 → 36940`，服务保持运行。
- `auto-plant-20260730-131727.log` 截至循环 8 新增丝绸、装饰各 4 笔带完整
  `predictionDetails` 的精确样本；8 笔的技能 2 与贵族加成都为 0，未复现历史漂移。
- 当前丝绸/建材 `68/120`、`70/120`，普通订单仍等待两类每日上限，未绕过门槛、
  未观看广告、未使用付费刷新。
- 循环 13 丝绸 `exp-13-3`：`23126 × 1` 的官方基础经验 185，账号技能 `2010`
  提供类型 2 的 10%，客户端显示链增加 19；另有 `23038 × 5`、基础经验 101。
  当前预测 709，服务端绝对经验和物品 2 增量均证明实际 690，差额正好为 19。
- 后续完整审计已累计 61 笔丝绸、59 笔装饰带逐花预测明细样本。120/120 服务端
  实际都等于逐花基础经验之和；丝绸 12 笔、装饰 7 笔旧预测高估，差额逐笔等于
  培养技能经验。
- 因此已确认特殊订单服务端不采用客户端显示的培养技能经验。用户同意后已用红灯测试
  复现并拆分公式：普通订单保持技能加成，丝绸/装饰以
  `flowerSkillApplied=false`、`skillExp=0` 计算。
- 当前完整样本的贵族加成都为 0，非零贵族分支没有随本次结论外推；未调用真实接口、
  未重启当前实例。

## 2026-07-30 组团经验预留生命周期补强

- 无历史冷启动不是“无需判定”：用户关闭49/99保护只授权
  `evaluateTeamOrderTrigger` 返回 `coldStartBypass`，生产动作仍必须携带精确决策和
  预留 ID。
- 组团预留的复用键为“预留 ID + 接口 + 参数”；仅相同越线动作可以在提交前复核时
  复用，不能把旧放行迁移到新候选。
- 请求前计划变化或居民订单请求明确失败时，组团尚未启动，应立即释放预留。
- 居民订单请求已经成功后出现检查点错误时，服务端可能已经推进49/99并启动组团，
  此时必须保留原子会话，等待恢复或最终结算。
- 确定完成但最终物品2增量不为正时不写历史，但仍应释放预留；正增量路径保持
  “先写历史、后释放预留”。
- 2026-07-30 重载后的当前服务 PID 为 `40044`，账号 worker thread 2
  `ready/running`，循环8、错误0，当前无活跃组团或预留标记。
