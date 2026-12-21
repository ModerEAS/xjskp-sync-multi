# 居民订单里程碑「今日完成单数」来源调查与修复方案

日期：2026-12-21
状态：已调查并实施（代码修复 + 测试）；2026-12-21 18:01–18:07 实机验证通过（三轮 once）

## 1. 目标与口径

- 目标：查清「今天做了几单居民订单」在游戏里哪里能看到、数据来自哪个字段；修正里程碑资格判定，让达到 15/30/45/60 档的账号能正常领取 `gs.orderFlower.recvOrderRwd`。
- 里程碑口径（客户端权威）：
  - 客户端 `UT.getOrderTdyNum(1/7/8)` 不是直接读 `cntMap[1/7/8]`，而是按客户端旧编号映射到计数 ID：
    - `getOrderTdyNum(1) = getTdyCount(105)`
    - `getOrderTdyNum(7) = max(getTdyCount(109) - 1, 0)`
    - `getOrderTdyNum(8) = max(getTdyCount(116) - 1, 0)`
  - `getTdyCount(n)` 读 `_usrCntMgr.getMb(n)`；`_usrCntMgr` 由同步包 `r.cntMap` 填充；记录过期（非当日）或缺失时客户端返回 0。
  - 因此「今日完成单数」= `cntMap[105].tdyCnt + max(cntMap[109].tdyCnt - 1, 0) + max(cntMap[116].tdyCnt - 1, 0)`。
  - 该式与游戏订单板/订单页显示的「今日完成」完全一致；它也是居民订单板每日上限 `_checkOrder` 用的口径。

## 2. 结论与依据（区分代码 / 配置 / 实测 / 仍缺）

### 2.1 客户端代码（事实）

- 最新客户端包 `work/game-pkg-latest`（`Manifest.xml` 的 `appVersion=540.0.6`）`tar/game.js`（186 行，关键业务在长行内，以下给字符偏移与行号）：
  - 行 149 偏移 9034968：`function l(r){var n=e.usrCtrl;return 7==r?Math.max(n.getTdyCount(109)-1,0):8==r?Math.max(n.getTdyCount(116)-1,0):n.getTdyCount(105)||0}`
  - 行 149 偏移 9047850：`r.getOrderTdyNum=l`
  - 行 149 偏移 8439187：`getTdyCount=function(r){var n=this._usrCntMgr.getMb(r);return n?e.UT.calIsRefresh(n.rTime)?0:n.tdyCnt||0:0}`
  - 行 149 偏移 8436174：同步 `r.cntMap&&this._usrCntMgr.updateTot({map:r.cntMap})`
  - 行 114 偏移 1928248：里程碑面板 `_init`：`$$canRwd: e.UT.getOrderTdyNum(1)+e.UT.getOrderTdyNum(7)+e.UT.getOrderTdyNum(8) >= n`，`n = c_orderRwd.$targetNum[i-1]`，`$$isRwd = recvIds.includes(i)`；`_tap_btn_get` 在 `$$canRwd && !$$isRwd` 时调 `orderFlowerCtrl.recvOrderRwd(id)`。
  - 行 114 偏移 1935350：居民订单主面板 `_init` 用 `getOrderTdyNum(1/7/8)` 求和 `l`，把 `l` 写入 `_totalNum`，用 `bulter_103` 文案显示今日完成数，并用同一 `l` 计算 `c_orderRwd` 进度条。
  - 行 114 偏移 1886288：`_checkOrder` 用 `getOrderTdyNum(1/7/8)` 对比 `c_orderFlower.$dailyMax/$dailyMax2/$dailyMax3` 决定是否隐藏普通/丝绸/建材订单入口。
  - 行 114 偏移 1948600 附近：订单详情弹窗分别显示 `_flowerOrder`/`_satinOrder`/`_decorateOrder`，也是 `getOrderTdyNum(1/7/8)`。
- 旧包 `work/game-pkg`（`appVersion=351.0.2`）同一处里程碑代码直接写 `getTdyCount(105)+Math.max(getTdyCount(109)-1,0)+Math.max(getTdyCount(116)-1,0)`，与新包映射互相印证。
- 结论：`1/7/8` 只是 `getOrderTdyNum` 的旧编号参数，**从来不是 `cntMap` 的 key**；`cntMap` 的真实 key 是 `105/109/116`。

### 2.2 配置（事实）

- `c_orderRwd` 全局行（`id=-1`）：`$targetNum=[15,30,45,60]`；`target=1..4` 对应四档。
- 每档奖励按等级取 `c_orderRwd` 行：随机若干种农场材料，件数约 `typeNum×itemNum`；测试号 15 级时四档分别为 2×2、2×3、3×3、3×3，即 4/6/9/9 件（合计 28 件）。`experience-settlement` 已归类，不产经验道具。
- `c_orderFlower` 全局行：`$dailyMax=1200`、`$dailyMax2=120`、`$dailyMax3=120`。

### 2.3 测试号实测（只读，2026-12-21 17:04–17:40 循环）

- 现状：`runtime/status/<测试号>/garden-status.json`（17:40:30，cycle 46 `userStopped`）：
  - `ordinaryResidentOrders.completedCount=201`，`completedCountSource=home-popup`，`countType=105`，`homePopupCompletedCount=201`。
  - `specialOrders.completionCounts.satin/decorate.completedCount=0`，对应 `cntMap[109]/[116]` 记录不存在（`official-missing-record`），客户端 `getTdyCount` 返回 0。
  - 旧判定：`orderMilestones.todayCount=null`、`missingCountTypes=[1,7,8]`、`boardCountForDiagnostics=201`、`known=false`、`receivedCount=0`；一次 `recvOrderRwd` 都没发。
- 日志 `runtime/logs/<测试号>/auto-plant-20261221-170444.log`：
  - 4 次里程碑观察（cycle 1/15/29/41）：`boardCountForDiagnostics` 依次 6 / 61 / 123 / 183，全部因 `cntMap[1/7/8]` 缺失判未知；每次仍发了一次 `gs.orderFlower.enter`（因为 `!status.known`），共 4 次，但没有领奖请求。
  - 同时段订单提交：cycle 1 首次观察时已提交普通单 6 单（板计数 6）；cycle 15 时普通 58 + 视频/分享单 3 = 61；cycle 29 时普通 118 + 5 = 123——与 `boardCountForDiagnostics` 逐次吻合，证明该诊断值就是官方「今日完成单数」。
  - 17:40 停止时今日完成 201 单，已超过全部 4 档门槛，`recvIds=[]`，即 4 档均可领。
- 订单页「今日完成」显示口径与里程碑面板、`recvOrderRwd` 的客户端前置条件三者完全一致；用户说「游戏里肯定有地方看」是对的，就是居民订单主面板的今日完成数。

### 2.4 其它可能来源（已排查）

- `statisticsTot.statisticsMap[今日].orderFlowerFinishNum`：经营状况/业务统计。17:28 时测试号为 135 与 `cntMap[105]` 一致；但 17:40 时 `businessStatsCompletedCount=null`，说明会缺失，不能作为唯一来源；且该字段无 `109/116` 的 `-1` 规则。
- 每日任务 `taskTot.dly`「完成 50 次居民订单」：17:32 时显示 61/50，与当时真实 135 不一致（进度同步/口径不同），不能当里程碑计数。
- 顾客订单 `cntMap[107]`：完全不同的业务，与居民里程碑无关。
- 订单详情弹窗只显示普通/丝绸/建材三个分项，均为 `getOrderTdyNum(1/7/8)` 的同一映射。
- 战令/活动/花坊：未发现今日居民订单计数字段；花坊币来自顾客订单 `cntMap[107]` 与顾客订单流程。

### 2.5 仍缺（未验证）

- 服务端 `gs.orderFlower.recvOrderRwd {target}` 的校验条件不可见（无服务端源码）。
  - 客户端只在 `$$canRwd && !$$isRwd` 时发请求，请求体 `{target: 1..4}`，无 token 字段。
  - 推断服务端至少校验：`target` 合法（1..4）、对应档位未领（`recvIds`）、当日完成数达到 `c_orderRwd.$targetNum[target-1]`。
  - 服务端是否用同一 `105/109/116` 口径、是否需要先进入面板、是否对单日/单账号有其他限制，必须实机领一次验证。

## 3. 原设计意图（§18.4）

- 原实现（`work/order-milestone.mjs`）的设计意图是 **fail-closed**：只要不能确定「今日完成单数」，就不领取，避免在未达门槛时误发领取请求、被服务端判异常。依据：`docs/specs/2026-12-16-auto-claim-gap/inventory.md` O1 明确写「计数/recvIds 缺失一律不发（有依据）」，以及 `order-milestone.mjs` 原注释「空 cntMap 更像尚未同步，不能当成今天 0 单，否则会误判可领」。
- 该意图本身正确，应保留；**错误不在 fail-closed，而在读取字段**：原实现把 `getOrderTdyNum(1/7/8)` 的参数当成了 `cntMap` 的 key，因此永远读不到真实存在的 `cntMap[105]/[109]/[116]`，把「服务端已下发 201 单」误判为「计数缺失」，导致永久零领取。原测试（`order-milestone.test.mjs`、cycle 测试）也固化了这个误读，其中注释「实机：居民板已完成 211 单，但服务端今天不下发 cntMap[1]/[7]/[8]」正是证据：当时同步数据里 105/109/116 完整存在。
- 本次修复恢复原意：只在「cntMap 未同步、记录格式无效」时判未知并停手；对客户端明确返回 0 的情况（记录缺失、记录过期）按 0 计，不误领也不会永久卡死。

## 4. 决策

1. **修正计数映射（本次实施）**：
   - `ORDER_MILESTONE_COUNT_TYPES` 改为真实 `cntMap` key `[105, 109, 116]`，并新增 `ORDER_MILESTONE_COUNT_SOURCES` 描述 `{kind, orderType, countType, subtract}`：普通 `105` 不减；丝绸 `109` 减 1 后取 `max(...,0)`；建材 `116` 减 1 后取 `max(...,0)`。
   - `summarizeOrderMilestoneStatus` 用 `getOfficialOrderBoardCountInfo` 读三个计数（与订单板同一函数、同一 `rTime` 当日判定、同一缺失/过期返回 0 口径），再应用 `-1` 下限 0，求和得 `todayCount`；`boardCountForDiagnostics` 用同一结果。
   - `todayCountKnown = cntMap 非空 && 三个计数 countKnown`；`cntMap` 缺失/为空、或记录格式无效（`panel-invalid`）→ 未知，保持 fail-closed。
   - 缺失记录（`official-missing-record`）按客户端 `getTdyCount` 语义记为 0，并在 `missingCountTypes` 标出；记录过期（`official-refresh-zero`）记 0。
   - 修正 `order-constants.mjs`、`order-milestone.mjs` 中把 1/7/8 当 key 的注释与报错文案。
2. **不新增本地计数器（本次不做）**：
   - 用户说「这个应该是你自己去记录这个吧」的背景是以为服务端没有可用计数；现已证实服务端同步的 `cntMap[105]` 就是官方今日完成数，且与游戏界面显示一致，不需要另造一套本地计数。
   - 本地计数还会引入与已提交/已验收订单、视频单（`gs.usr.share`）、失败重试、跨天重置、历史迁移的一致性风险；在官方字段可用时属于无必要复杂度。
   - 若实机验证发现服务端 `recvOrderRwd` 不认 `cntMap[105]` 口径或拒绝领取，再按备选方案实现本地记录（仅作兜底/核对，且只用于本地判定，仍须服务端确认；不能绕过服务端门槛）。
3. **领取链路沿用现有实现**：`orderMilestone` 奖励段已接线；`getAutoReceiveOrderMilestoneActions` 按 target 升序、每档一次；`order-milestone-line.mjs` 进入面板后领取、成功后 `applyOrderMilestoneLocalClaims` 防同轮重复、失败写 10 分钟冷却；`automation-game-contract.mjs` 已登记 `gs.orderFlower.recvOrderRwd ["target"]`，`experience-settlement-iface.mjs` 已归类。

## 5. 实施步骤（已完成项打勾）

**2026-12-21 17:52 更新**：以下检查均已完成。
- [x] 只读调查客户端 `game.js`（新旧包）、配置、测试号状态与日志。
- [x] 写本 `plan.md`。
- [x] 先改测试：`order-milestone.test.mjs`、`inspect-garden-cycle.flower-upgrade-and-order-milestone.test.mjs`、`fixtures/cycle-test-helpers.mjs`，复现旧误读（红）后验证新口径（绿）。
- [x] 修 `order-constants.mjs`、`order-milestone.mjs`。
- [x] 跑 typecheck、`node --check`、目标测试：typecheck 致命 0 处；`node --check` 5 文件通过；3 个目标测试文件共 17 pass / 0 fail。
- [x] 离线模拟测试号 201 单场景（`runtime/tmp/order-count/simulate-201.mjs`）：`known=true, todayCount=201, missingCountTypes=[109,116], unknownCountTypes=[], claimableTargets=[1,2,3,4]`；一次 once 请求序列为 `enter` + `recvOrderRwd{target:1}` ×4；日志 step 为 `orderMilestoneEnter`、`orderMilestoneActionPlan`（每档）、`orderMilestoneReceived`（成功，或失败时 `orderMilestoneActionFailed`）。
- [x] 实机验证（2026-12-21 18:01–18:07 测试号三轮 once）：201 单已知并一次领完 1–4 档；后续轮次 0 次领奖请求。

## 6. 测试计划

- `work/order-milestone.test.mjs`：
  - 105/109/116 求和与 `-1` 下限 0；decoy `1/7/8` 不参与；recvIds 已领档不重复；升序 actions。
  - 仅 105 存在、109/116 缺失 → `todayCount=105 值`、`todayCountKnown=true`、`missingCountTypes=[109,116]`、4 档可领（复现测试号 201/135 单场景）。
  - 空 `cntMap` → 未知、无 action；记录过期 → 0 且 known；记录格式无效 → 未知 fail-closed。
- `work/order-milestone-line.test.mjs`：既有冷却/注入/不重复请求用例，在新 fixture 下继续通过。
- `work/inspect-garden-cycle.flower-upgrade-and-order-milestone.test.mjs`：更新为官方口径；复现测试号 204+3+4=211 场景下进入面板并按 1→2→3→4 领取；旧误读用例改为 fail-closed 空/无效数据用例。
- 命令：`npm run typecheck`；`node --check` 各改动文件；`node --test work/order-milestone.test.mjs work/order-milestone-line.test.mjs work/inspect-garden-cycle.flower-upgrade-and-order-milestone.test.mjs`。

## 7. 实机验证步骤（测试号，主线执行）

前提：17:40 循环已停；先备份/记录 `runtime/status/<测试号>/garden-status.json` 与 `order-status.json`（`orderMilestones.recvIds`、`todayCount`、`receivedCount`）。

1. 只跑 **once / 单轮**（不要开 loop），首轮把 `ORDER_MILESTONE_MAX_ACTIONS_PER_CYCLE=1`，确认只领 1 档；`AUTO_ORDER_MILESTONE` 保持默认开（仅值为 `"0"` 才关）。
2. 预期请求序列（≤2 次）：`gs.orderFlower.enter` → `gs.orderFlower.recvOrderRwd {target:1}`。
3. 检查日志：`orderMilestoneStatus` 应 `known=true, todayCount=当日值(≥201), missingCountTypes=[109,116] 或 [], claimableTargets=[1,2,3,4]`；随后 `orderMilestoneActionPlan`、`orderMilestoneReceived`（target=1，err=null）。
4. 检查同步回包/状态：`orderFlowerTot.orderFlower.recvIds` 包含 1–4；奖励按等级行发放（15 级共 28 件，未逐件核对）。
5. 再跑单轮（`ORDER_MILESTONE_MAX_ACTIONS_PER_CYCLE=1` 或默认 4）领剩余档；每领一档确认 `recvIds` 增加，目标 1→4 升序。
6. 全部领完后（recvIds 含 1..4）再跑一轮：不应出现任何 `recvOrderRwd` 请求；若 `todayCount` 已知且无可领档，`orderMilestoneStatus` 显示 `no-claimable-milestone`，且不会额外发 `enter`。
7. 若服务端拒绝：检查 `orderMilestoneFailed` 的 error 文案；10 分钟内不会重试同一 target；不要连续重发。把错误原文和请求/响应摘要（脱敏）回报，再决定是否启用 §4.2 本地计数备选或调整映射。

## 8. 风险与待定

- **服务端校验**：2026-12-21 实机已确认接受 `recvOrderRwd {target:1..4}`，回包 `G.ISyncData`，`recvIds` 持久化为 `[1,2,3,4]`；后续轮次不再领。
- **缺失 109/116 按 0 处理**：与客户端 `getTdyCount` 一致；如果测试号当天实际做过丝绸/建材单但服务端未下发记录，会低估完成数（只会少领、不会误领），下一轮同步到记录后自动恢复。
- **旧测试/旧注释的误读**：`status-document-store.mjs` 的 `autoReceiveRule` 文案（两处）和 `order-milestone-line.mjs` 一处注释仍写 `cntMap[1/7/8]`；不在本次允许修改文件清单内，已准备补丁交主线合并。
- **历史文档**：`docs/specs/2026-12-17-benefit-max/plan.md` 中「cntMap[1/7/8] 缺失」的表述是旧误读，本 plan 为准；历史文档未改动。
- **时间/时区**：`getOfficialOrderBoardCountInfo` 用本地自然日 `sameLocalDay`，与客户端 `calIsRefresh`（默认 0 点重置）一致；若游戏配置了非 0 点重置，需要复核（当前未见相关配置）。
