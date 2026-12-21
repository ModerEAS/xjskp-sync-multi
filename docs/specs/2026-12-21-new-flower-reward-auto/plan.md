# 自动补领已成熟的新花培育奖励（gs.cultivate.recv）方案

Status: 已实现并实机验证（2026-12-21 19:36–19:38 测试号两轮 once；默认开启；env AUTO_CULTIVATION_RECV=0 可关）

> 2026-12-21 19:20 按 lead 安全取舍修订：同轮 share7 **只靠服务端真实回包**（不做本地 status=2 投影，不抢跑）；并在打包保留清单里加入两个培育账本目录。
> 2026-12-21 19:38 **实机后更正**：实机前同步发现待领状态已变——23007 已是 status=2/isRecvShareRwd=1（claimed），真正的待领花是 **23008**（status=1/isRecvShareRwd=0）；下文保留原设计时的 18:01 快照/23007 例子，实机候选与结果以 §10 为准。
日期：2026-12-21
执行：子代理 cultivate-recv（task-123）
配置基线：活动版本 540.0.6 / g-data.970f2.text；客户端基线：runtime/game-code/versions/540.0.6-01f8a05e0cbf/tar/game.js

> 脱敏说明：账号只写「测试号」「主号」；原始快照请留 runtime/，本文不写账号编号与绝对路径。

## 0. 一页结论

| 问题 | 结论 | 依据 |
| --- | --- | --- |
| 需求 | 检查「已成熟、还没领成果」的新花并自动补领；**不自动种新花、不买材料** | 用户原话 + task-123 |
| 接口 | `gs.cultivate.recv {flowerId}` | 客户端 `ICultivate.recv` → `request2("gs.cultivate.recv",{flowerId:this.d.flowerId},...)`；DS schema `G.GS.cultivateIface.IArg_recv={flowerId:0}` |
| 候选 | `cultivateTot.cultivateMap[flowerId].status === 1`（已成熟待领取成果） | 设计时 18:01 快照：23007 status=1；**实机前 19:31：23007 已 status=2/isRecvShareRwd=1，23008 status=1/isRecvShareRwd=0 → 实机候选 23008** |
| 直接奖励 | **未发现 recv 专属奖励表**；客户端培育成功弹窗只展示 `c_flower[flowerId].shareRwd`（分享/看广告后的奖励，不是 recv 必给） | c_flower/c_flowerLvl/c_flowerCollect/c_task_main 全量检索；PCultivateRewardDlg._updateValue 只读 shareRwd |
| 确定收益 | recv 把该花标记为已领成果（status 1→2），推动主线「累计培育N种花」计数；主线 42（6/7→7/7）可领 [22007,1]（紫罗兰精华×1），并由既有的主线任务自动提交流程领走 | c_task_main 42 type=1001 value=7 rewards=[[22007,1]]；12-21 18:01 主线 42 为 6/7 |
| 顺带收益 | recv 成功后，23007 变为 status=2 且 isRecvShareRwd=0，可由既有 share7 模块领 [22007,1]+[1,5]+[11,1000]（紫罗兰精华×1、元宝×5、金币×1000）。同轮只在**真实回包**已带 status=2 时领；否则下一轮真实同步后再领 | c_flower[23007].shareRwd；work/cultivation-share-reward.mjs |
| recv 回包结构 | **没有可用的历史 recv 真实回包**；参照同网关回包（share7 实机键：$usrTot/taskTot/shareTot/cultivateTot/statisticsTot）预期可能带 cultivateTot/$usrTot 等，**未证实** | 12-09/12-21 probe 未留下 cultivate.recv 回包 |
| 成功判据 | 不照搬 share 的「必须有 $usrTot」（recv 可能无奖励字段）；请求不抛错即记「已受理」，以服务端账本下一轮 status=2 为最终证据；responseKeys 记入本轮结果供实机核对 | 方案取舍，见 §5 |
| 默认值 | 默认开启（用户明确要求自动补领的到达型领取）；无新增账号设置键，仅 env `AUTO_CULTIVATION_RECV=0` 可关；实机通过后 REAL_MACHINE_VERIFIED=true | lead 指示；AGENTS §18.2 |

## 1. 目标与口径

- 目标：每轮同步后，如果服务端账本里有「已成熟待领取成果」的花，发 **1 次** `gs.cultivate.recv {flowerId}` 领取；不重复、不遍历历史、不发其他请求。
- 「已成熟待领取成果」= `cultivateTot.cultivateMap[flowerId].status === 1`（数值 1）。status=0 未培育；status=2 已领取成果；缺失/非数值 = 未知，不领。
- 非目标 / 明确不做：`gs.cultivate.cultivate`（开始新培育）、`gs.cultivate.clearCulCd`、`gs.cultivate.reduceByItem`、`gs.shopCultivate.buy`、买材料或任何加速；不动花瓶/订单/分享之外的功能。
- 和 share7 的关系：本模块只负责 recv。share7 仍由既有 `work/cultivation-share-reward.mjs` 负责；本模块放在它之前调用，成功后只合并服务端真实回包（不做本地 status=2 投影）。实机回包带 `cultivateTot`，23008 已变 status=2，故同轮 share7 看到可领并成功；若回包未带更新账本，则下一轮真实同步后再领。

## 2. 客户端 / 配置依据（已核实）

1. **请求**：game.js `ICultivate.recv`：
   `r.prototype.recv=function(e,r){this.request2("gs.cultivate.recv",{flowerId:this.d.flowerId},e,r)}`；
   `mo.DS.setSingle("G.GS.cultivateIface.IArg_recv",{flowerId:0})`。
2. **触发链路**：`PCultivateRewardPanel._tap_btn_get` → `cultivateMgr.getMb(i).recv(cb)` → 回调里 `refreshPanel` 并弹 `sys/cultivate/CultivateRewardDlg`（iid=flowerId）。
3. **弹窗奖励**：`PCultivateRewardDlg._updateValue` 仅从 `c_flower[iid].shareRwd` 取奖励列表（前置 `isCanShare(7)||isCanAd(7)`）；`shareRwd` 是分享/看广告后 `gs.usr.share{shareId:7,ext:{opType:1,id}}` 的奖励。**不存在 recv 专属奖励字段**。
4. **配置**：`c_flower[23007]` = {exp:34(订单经验), gld:24, seedId:21007, eliteId:22007, culCost:..., culTime:1920, shareRwd:[[22007,1],[1,5],[11,1000]], ...}；c_flowerLvl 只有 gldCost/cd/harvestExp 等；无 recv 奖励表。
5. **任务**：`c_task_main[420001]` = {type:1001, index:42, desc:"42.累计培育7种花", value:7, rewards:[[22007,1]]}；主线自动提交走既有 `autoSubmitMainTasks`。
6. **账本**：设计时 18:01 快照为 23001 可分享、23002–23006 已领、23007 status=1、23008 起 status=0；18:06 实机已对 23001 完成 share7。**实机前 19:31 复核：23007 已 status=2 且 isRecvShareRwd=1（claimed），23008 status=1 且 isRecvShareRwd=0；实际待领候选为 23008**（见 §10）。

## 3. 设计时未验证项（实机结果见 §10）

- `gs.cultivate.recv` 的真实回包：键有哪些？是否带 `cultivateTot`（含 23007 的新 status）？是否带 `$usrTot`/任务计数（主线 42 经验或进度如何体现）？
- recv 本身有没有直接道具/经验到账：目前没有配置证据；若实机 `$usrTot` 出现经验（item 2）或背包变化，需要回填经验结算归类（当前归 none）并修正本文。
- recv 是否要求某些客户端状态、是否会被服务端拒绝（errMsg 文案与可重试性）：本模块失败也冷却 30 分钟且永不重试该花。
- 主线 42 是否在 recv 后立即变为可领、何时由既有主流程领走：看下一轮状态里 taskMain 与奖励。
- 同轮 share7 能否成功：取决于服务端是否允许 recv 后立刻 share7；不允许则下一轮（sync flush 后）再领，不影响正确性。

## 4. 实现位置与接线

新增（独立模块，不改既有 share 模块）：
- `work/cultivation-recv-state.mjs`：常量、本地状态读写（默认 `runtime/system/cultivation-recv-rewards/<profileId>.json`）。
- `work/cultivation-recv-reward.mjs`：账本抽取、资格判定、两阶段领取引擎、状态摘要 `buildCultivationRecvStatus`。
- `work/cultivation-recv-line.mjs`：一轮入口 `maybeCultivationRecvRewardAction(ws, gsToken, syncValue, cycle, automationState)`，返回 `{ result, syncValue }`。
- `work/cultivation-recv-reward.test.mjs`：单测。

修改：
- `work/inspect-garden-dryrun.mjs`：只加 1 条 import + 在 `maybeCultivationShareRewardAction` **之前**调用并接收 `syncValue`（只此两处最小接线）。
- `work/automation-state.mjs`：`cultivationRecv: null`（最近一轮结果）。
- `work/status-document-store.mjs`：顶层 `cultivationRecv` 状态摘要（复用 share 的读取方式）。
- `work/automation-game-contract.mjs`：登记 `iface("cultivate", "gs.cultivate.recv", ["flowerId"])`。
- `work/experience-settlement-iface.mjs`：`gs.cultivate.recv` 归 `NO_DIRECT_EXPERIENCE_IFACES`（配置无经验奖励证据；若实机证否再改）。
- `work/system/package-green.mjs`：WORK_FILES 加 3 个新模块（测试文件按既有规则处理）；RUNTIME_DIRS_TO_PRESERVE 加 `system/cultivation-recv-rewards` 与 `system/cultivation-share-rewards`（重打包保留账本）。
- `work/system-package-plan.test.mjs`：覆盖重打包保留两个培育账本目录及其内容的断言。
- `docs/specs/2026-12-21-new-flower-reward-auto/plan.md`（本文）。

## 5. 安全约束（硬）

1. **账本先验**：无 `cultivateTot.cultivateMap` → `ledger-unknown` 零请求；只有 `status===1` 可比；缺 status/非数值 → 未知不领。
2. **单轮最多 1 个**：候选按 flowerId 升序取第一个；`CULTIVATION_RECV_MAX_PER_ROUND = 1`。
3. **每花永久只试一次**：attempts 里出现过的 flowerId 永不再发（成功/失败/结果未知都一样），不因账本仍是 status=1 而重发。
4. **两阶段落盘**：请求前把 `pending:{flowerId, at}` 写盘；写盘失败绝不发请求；回包后清 pending、写 attempts；进程崩溃遗留 pending → 下一轮 `recover`：记一次「已尝试、结果未知」并冷却，**绝不重发**。
5. **冷却**：失败/结果未知（含 pending 恢复）后 30 分钟不发。
6. **默认开启 + env 关闭**：`enabled = process.env.AUTO_CULTIVATION_RECV !== "0"`（默认开）；未新增账号设置键以避免 server/client canonical keys 与夹具改动；状态里显示 `defaultEnabled:true`、`realMachineVerified:false`。
7. **成功判据**：`request` 不抛错即记 `claimed:true`（`reason:"accepted"`）；记录 `responseKeys` 与 `responseHasUsrTot` 供实机确认。若响应里有 `cultivateTot.cultivateMap[flowerId].status` 且为 1（未生效），也仍记已尝试、进入冷却（不重发）。若抛错（含 errMsg）→ `claimed:false` + 冷却。
8. **同轮 share7（2026-12-21 按 lead 安全取舍修订）**：成功后**只** `mergeGameSync(syncValue, response)` 合并服务端真实回包；**绝不**在本地把该花 status 投影成 2 去抢跑。若真实回包里该花 status 仍非 2，本轮 share7 看不到候选（跳过、不记 attempt），等下一轮真实同步为 status=2 再领；若真实回包已带 status=2，则 share7 按正常账本同轮可领。理由：既有 share7 对「尝试过的花」无论成败永不再发，抢跑被拒会永久损失该花分享奖励。

## 6. 状态文档字段（顶层 cultivationRecv）

`defaultEnabled`, `envDisabled`, `enabled`, `realMachineVerified`, `ledgerKnown`, `ledgerSourcePath`,
`maturedFlowerIds`, `candidateFlowerIds`（未尝试过的 status=1）, `attemptedFlowerIds`, `claimedFlowerIds`（attempts 里成功）,
`pending`, `attemptsTotal`, `cooldownUntil`, `cooldownActive`, `lastAttempt`, `lastError`,
`lastRound`（action/reason/flowerId/claimed/responseKeys/error/at/cycle）, `candidates`（每花：flowerId/name/status/eligibility/verdict）, `plan`（只读判定：action/reason/candidates）。

## 7. 测试计划

单测（node --test work/cultivation-recv-reward.test.mjs）：
- 账本缺失/未知：开关开也 0 请求；仅 status=1 才候选；status=0/2/缺字段不候选。
- 默认开启（env 不设时）和 `AUTO_CULTIVATION_RECV=0` 关闭零请求。
- 成功路径：仅 1 次 `gs.cultivate.recv`、参数 `{flowerId}`；请求前磁盘已有 pending；返回后 pending 清空、attempts 记成功、冷却为空；同一花下轮（账本仍 status=1）不再发。
- 请求抛错：claimed=false、冷却 30 分钟；冷却期内零请求；同花永不再发。
- pending 崩溃恢复：已有 pending 时零请求，转 attempts 并冷却。
- 多候选：单轮只发第一个；下一轮发第二个（不重复）。
- 状态摘要字段：候选/账本/pending/cooldown/lastRound/lastError/defaultEnabled/realMachineVerified。
- 与 share7 的衔接：adapter 成功后返回的 sync 中该花 status=2 且 isRecvShareRwd=0（share 模块就能领）；如失败 share 逻辑不受影响（下一轮再领）。
- 契约：`gs.cultivate.recv` 在 AUTOMATION_GAME_CONTRACT.argsKeys = ["flowerId"]、经验归类 none；打包 WORK_FILES 含新文件。

回归：node --test 目标文件 + automation-game-contract / experience-settlement / flower-upgrade / cultivation-share 相关 / dryrun-source-bundle 等；node --check 改动文件；node tools/check-all.mjs（含 typecheck）；不跑全量、不提交。

## 8. 实机步骤与请求预算

- **实机前复核（19:31）**：测试号当前待领花是 23008，不是设计时的 23007；下面预期中的 23007 按原快照记录，实际执行与结果见 §10。
- 前提：测试号（只碰测试号，不碰主号）；停在 once，不跑 loop；开始前保存 `garden-status.json` 与 `runtime/system/cultivation-recv-rewards/<profileId>.json`（应不存在）。
- 预期：本轮同步读到 23007 status=1 → 发 **恰好 1 条** `gs.cultivate.recv {"flowerId":23007}` → 若**真实回包**已把 23007 的 status 变为 2 且 isRecvShareRwd=0，同轮 share7 步骤再发 **1 条** `gs.usr.share {shareId:7,ext:{opType:1,id:23007}}`；若回包没带更新账本，同轮不发 share7，下一轮真实同步后再领。**请求预算：recv 1 条 + share7 最多 1 条 = 2 条**（此前 share7 给 23001 的请求已独立发生，不在本次预算内）；若同轮未领到 share7，下一轮补领（+1 条）。不得出现 `gs.cultivate.cultivate` / 买材料 / 其他请求。
- 观察日志：`cultivationRecvClaimPlan`（args/flowerId/candidates）、`cultivationRecvClaimResult`（claimed/responseKeys/responseHasUsrTot/error/saved/reason）、`cultivationRecvSkip`（reason）、`cultivationRecvPendingRecovered`；状态 JSON `cultivationRecv.ledgerKnown/maturedFlowerIds/pending/attemptsTotal/cooldownUntil/lastAttempt/lastRound/lastError`；随后看 `cultivationShareReward.lastRound` 与主线 42 进度/奖励。
- 成功标志：日志只出现 1 次 recv；下一轮 status 从 1→2（cultivationRecv.claimedFlowerIds 含 23007，pending=null，attemptsTotal=1）；cultivationShareReward 对 23007 领到 22007×1/元宝5/金币1000；主线 42 变 7/7 并拿到 22007×1；第二轮/第三轮 0 条 recv 请求。
- 失败处理：若回包抛错/异常 → `cultivationRecvSkip reason=failure-cooldown`，冷却 30 分钟且该花永不重发；备份 state 文件供排查，不要直接删 pending 重试。
- 回滚办法：env `AUTO_CULTIVATION_RECV=0` 立即停发（无需改代码）；或 `git revert` 本任务提交；本地状态文件可保留不需要删（删了也只会让已成功领取的花因 status 变 2 不再成为候选，但失败的花有重发风险，**不要删**）。

## 9. 风险与待定

- 回包/奖励事实已由实机确认：recv 回包含 `taskTot/cultivateTot/collectRwdTot/roadGrow/usrStatsTot`，**不含 `$usrTot`**；请求受理后下一轮同步 status=2，解锁 share7。未观察到 `$usrTot`，是否有不体现在该字段的直接经验道具仍未单独证实，因此经验归类保持 none。
- 若 recv 实际给经验而当前归 none：经验保护不会拦截它；本次实机回包没有 `$usrTot`，未观察到直接经验道具；若后续实机发现经验需改为 conditional 估算。
- 同轮 share7：实机 recv 回包真实带 `cultivateTot`，23008 已变 status=2，share7 同轮发出 1 条并成功（回包含 `$usrTot`）；下一轮 share7 零请求。若未来回包不带更新账本，行为是等下一轮真实同步，不抢跑。
- 实机验证已通过：REAL_MACHINE_VERIFIED=true；请求预算内（recv 1 条 + share7 1 条），次轮零重复（见 §10）。两轮 once 中其它请求来自原有自动化周期，不是新模块。
- `status` 语义来自既有快照与实机（1=成熟待领）；如官方改语义，候选可能不准（仍有永久去重与单轮 1 条兜底）。
## 10. 实机验证结果（2026-12-21 19:34–19:38，测试号）

状态前提更新：
- 19:31 实机前检查发现测试号有一个未预期的自动循环在运行（此前已在跑，非本次新模块触发）；主线先停止该循环，确认两个账号 desired/active 均 stopped 后才按 once 执行。控制台服务全程保持运行、未重启。日志核对：该循环及此前 18:51 的运行都没有 `cultivationRecv` 步骤，没有 `gs.cultivate.recv` 请求。
- 实机前同步已变：23007 已为 status=2/isRecvShareRwd=1/claimed（18:51 的旧功能运行已领走它的 share7）；真正成熟待领的是 **23008**（status=1、isRecvShareRwd=0，ledger pendingRecv=1）。因此实际实机候选是 23008；上文关于 23007 的实机预期仅保留为设计依据，以本节为准。

首轮受控 once（约 19:35–19:36，72.5 秒）：
- 日志恰好 1 次 `cultivationRecvClaimPlan`（flowerId=23008，candidates=1）→ 1 次 `cultivationRecvClaimResult`（claimed=true、saved=true、error=null、responseHasUsrTot=false）；发出 `gs.cultivate.recv {flowerId:23008}`。真实回包键：`taskTot/cultivateTot/collectRwdTot/roadGrow/usrStatsTot`。真实回包带 `cultivateTot`（23008 已 status=2），故同轮 `cultivationShareRewardClaimPlan/Result` 再发 1 条 `gs.usr.share {shareId:7,ext:{opType:1,id:23008}}`，awarded=true、saved=true、error=null；回包含 `$usrTot`。
- 下一轮开始前读取状态：`cultivationRecv.attemptedFlowerIds=[23008]`、`claimedFlowerIds=[23008]`、`pending=null`、`attemptsTotal=1`、`cooldownUntil=null`、`maturedFlowerIds=[]`、`candidateFlowerIds=[]`；服务端同步已见 23008 status=2。首轮写状态时 share 账本摘要仍按同步前快照显示 eligible=1，但持久账本已记 23008 领取成功，次轮没有重发。
- 首轮读取时 `cultivationRecv.realMachineVerified=false` 是实机验证前的常量；实机通过后已改为 true（代码与测试已更新，下一次状态同步展示 true）。

第二轮受控 once（约 19:37，36.9 秒）：
- 只出现 `cultivationRecvSkip reason=no-candidates candidates=0` 与 `cultivationShareRewardSkip reason=no-candidates candidates=0`；**0 条 `gs.cultivate.recv`、0 条 `gs.usr.share`**；两轮均无 `gs.cultivate.cultivate`（不自动开新培育）或本模块买材料请求。
- 状态保持 attemptsTotal=1、claimed=[23008]、cooldown 空；服务端同步后 share 账本 `eligible=0/claimed=8/pendingRecv=0`、23008 `isRecvShareRwd=1/claimed=true`，确认不重复领取。
- 两轮结束后 activeTasks=0、两个账号 desired-state 均 stopped；控制台 43722 全程监听、未停/未重启。

范围与未证实项：
- 两轮 once 仍照常运行原有自动化周期的其它动作，因此金币等资源变化包含其它动作，不能全归因于本模块；本模块只发上述 recv + share7。
- 实机前主线已推进到任务 49（23007 已被更早运行处理），故本次**不能独立复验**「recv 后主线 42 从 6/7→7/7 并领 [22007,1]」；配置/代码层确认 recv 会使该花 status=2 并推进培育计数，但本次实机只证明 recv 受理、23008 由 status=1→2、share7 同轮 awarded=true 以及次轮不重复。经验归类仍为 none（回包无 `$usrTot`，未观察到直接经验道具）。
- 实机证据（脱敏摘要）保存在 `runtime/tmp/play-20261221/live/recv1-summary.json`、`recv2-summary.json`，未跟踪、不进 Git。

