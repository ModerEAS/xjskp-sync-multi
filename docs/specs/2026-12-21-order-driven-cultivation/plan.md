# 订单驱动的新花培育（gs.cultivate.cultivate）方案

Status: 已实现（最小版本，自动化测试通过；**未实机验证**；默认关闭）
日期：2026-12-21
任务：task-127
范围：只做「顾客订单缺新花 → 材料足够时安全开种」；不买材料、不加速、不动订单/花架。

## 1. 背景与结论

- 2026-12-21 顾客订单调查（docs/specs/2026-12-21-customer-order-stock/plan.md）：24 个唯一订单中 18 个暂时没货，原因之一是所需花为 1 级、未培育、库存 0；16/16 同时花艺未激活+花材不足。已培育的 6 种花是 7–8 级，不是「没升级」。
- 自动拒绝后刷新会再次抽到同批缺花，所以需要「订单缺新花 → 主动开种」这一动作；但当时只有 1 种新花（粉郁金香 23008）材料齐全，其余多数缺材料；另有 1 种花（23015）不在花种快照里，状态未知。
- 本轮只实现最小一段：**按订单缺花需求、在服务端账本确认未培育且背包材料足够时，发 1 次 gs.cultivate.cultivate {flowerId}**。后续成熟领取 → 升级 → 种植，只做现状核实与衔接守卫，不擅自扩大。

## 2. 已核实的事实（代码/配置/历史快照，均为只读）

| 项 | 结论 | 依据 |
| --- | --- | --- |
| 开种接口 | `gs.cultivate.cultivate`，参数 `{flowerId}`；`G.GS.cultivateIface.IArg_cultivate={flowerId:0}` | 客户端 540.0.6 game.js：`ICultivate.cultivate` → request2("gs.cultivate.cultivate",{flowerId:this.d.flowerId})；DS schema |
| 培育账本 | `cultivateTot.cultivateMap[flowerId].status`：0 未培育（可开种）/ 1 已开种（培育中）/ 2 已领取成果 | 客户端 checkPlant / getList(0/1/2) 用法；12-21 同步快照与已实机 recv 记录 |
| 开种消耗 | `c_flower[flowerId].culCost`（4 条 [[itemId,count]]，均为 14xx 材料）+ `culTime` 秒 | 配置；2026-12-17 code-audit；尚未经本次实机确认扣料明细 |
| 订单缺新花数据 | `summarizeOrderCustomerStatus(sync).orders[].uncultivatedFlowers`（lvl1 且 have=0、不可种）与 `missingArt` | work/customer-order.mjs（只读，不改） |
| 既有成熟领取 | gs.cultivate.recv 模块默认开启且已实机验证：只看 status===1，**没有看 culTime/是否成熟** | work/cultivation-recv-reward.mjs；docs/specs/2026-12-21-new-flower-reward-auto/ |
| 既有升级 | `getFlowerUpgradeCandidates(sync)` 遍历 cultivateMap 所有行；lvl 满足可升级 + 金币足够 + eliteId 道具足够即成为候选（按 lvl 升序） | work/flower-level-config.mjs、work/flower-upgrade-state.mjs |
| 既有种植 | 候选只收 `lvl>=2` 且 `bag[flowerId] > 0`，按库存升序再 flowerId 升序；库存 0 被过滤 | work/garden-state.mjs summarizePlantCandidates、work/garden-plant-fill.mjs |
| 既有切换/开关 | 没有可复用的账号设置键覆盖「开种」；不新增账号设置键（运行中控制台不识别新键且不能为它重启） | 账号设置 schema 无此项 |

## 3. 设计（最小安全自动流程）

### 3.1 新模块

- `work/cultivation-start-state.mjs`：状态/常量/文件读写/两阶段转移/recv 守卫表（纯数据层，无请求）。
- `work/cultivation-start-reward.mjs`：候选抽取、纯函数判定、请求执行、状态摘要。
- `work/cultivation-start-line.mjs`：dryrun 周期适配层（发请求 + 记录 automationState.orderCultivation）。

状态文件默认：`runtime/system/cultivation-starts/<profileId>.json`（从 `PROFILE_SETTINGS_PATH` 派生，与 recv 状态同构；已加入打包保留目录）。

### 3.2 开关（默认关闭，无新账号设置键）

- 只认环境变量 `AUTO_ORDER_CULTIVATION`：**只有** 值为 `1/true/on/yes`（忽略大小写与首尾空格）才启用；未设/0/false/off/空/其它一律关闭。
- 关闭时 `maybeStartOrderCultivation` 在最前面直接返回：不读账本、不读写状态文件、**零请求**。
- 状态文档显示：`envKey`、`defaultEnabled=false`、`enabled`、`envDisabled`、`realMachineVerified=false` 与说明文字。
- 回滚：去掉 `AUTO_ORDER_CULTIVATION`（或设 0）即可；不要删除已生成的状态文件（删了会丢掉「已尝试」去重，反而可能重发）。

### 3.3 候选与优先级（纯函数 planCultivationStart）

1. 需求：只汇总顾客订单的 `uncultivatedFlowers`（不限订单 status，缺新花的单都算）；`missingQuantity` 累加各订单 `missingArt`（缺失成品数，至少 1），`orderCount` 为单数。
2. 优先级：`missingQuantity` 降序 → `orderCount` 降序 → `flowerId` 升序，取第一朵。
3. 必须同时满足才可开种：
   - 账本 `cultivateMap` 存在且该花条目 `status === 0`（未培育）；条目缺失/状态非数字/1/2 都不可选（未知 fail-closed）；
   - 本次状态里没有尝试过/没有遗留 pending（每花永久去重）；
   - `c_flower` 有该花且 `culCost` 非空、`culTime>0`；材料未知（背包快照缺失/成本配置缺失）一律不可选；
   - 背包里每种 culCost 材料数量 ≥ 需求（只看已有材料；**不买、不借、不花金币/元宝**）；
   - 未处于失败冷却；滚动 24 小时请求数 < 3；单轮最多 1 次。

### 3.4 限流、去重与两阶段落盘

- 单轮最多 1 次：一轮只挑 1 朵。
- 每花永久尝试去重：只要进入 attempts（成功/失败/崩溃恢复）就不再发。
- 滚动 24 小时上限 3 次（失败也计入，重启不清零，按 attempts 的 atMs 计算）。
- 失败/结果未知冷却 30 分钟（cooldownUntil 落盘）。
- 请求前：`pending={flowerId,at,atMs,matureAtMs}` 先写盘；写盘失败 → `state-write-failed`，放弃请求。
- 请求后：成功=accepted:true 清 pending 记 attempts、清 cooldown；失败/异常=accepted:false、error、冷却 30 分钟；状态落盘失败只警告（已完成请求无法撤回）。
- 崩溃恢复：读到 pending → `action:recover`，转 attempts（accepted:null, error:"pending-recovered"）、设冷却，本轮不请求；该花永不重选。

### 3.5 与既有 recv 的衔接（本轮新增的守卫）

问题：既有 recv 只按 `status===1` 选候选、不看 `culTime`；开种请求若把 status 置 1（培育中），下一轮 recv 可能提前发→失败→按「每花只试一次」永久跳过，导致成熟后领不到成果。

最小修法（不改变原有默认行为）：
- 开种成功时把 `matureAtMs = nowMs + culTime*1000 + 2 分钟安全余量` 记入 attempts（pending 也带）。
- 新增 `buildCultivationStartRecvNotBefore / loadCultivationStartRecvNotBefore` 产出 `{flowerId: matureAtMs}`。
- `planCultivationRecv / maybeClaimCultivationRecvReward / buildCultivationRecvStatus` 增加可选 `notBeforeByFlowerId`：未到时间的花不进候选（skip reason `not-matured-yet`）；**不传时与原逻辑完全一致**。
- recv line 默认从开种状态文件读取守卫表；状态文档里的 cultivationRecv 候选也同样过滤。

### 3.6 后续环节现状（未改）

- **成熟领取**：既有 recv 默认开启（已实机）。开种成功后等 culTime 过 +2 分钟，recv 会把 status=1 → 2（既有逻辑）；本轮未实机验证这条新链路。
- **升级**：既有 `autoUpgradeFlowers` 会把 cultivateMap 里的新花（若 lvl 达可升级条件）按 lvl 升序纳入；需要金币 + 对应 eliteId 道具（c_flower 的 22xxx）足够。结构上已自动衔接；实际是否够资源要下一轮快照确认（未实机）。
- **种植/选种**：`summarizePlantCandidates` 只收 lvl>=2 且 bag[flowerId]>0，按库存升序 → 若新解锁花背包有 ≥1 朵，会被优先考虑补库存；但 12-21 实机 recv 后的 23008 库存仍是 0，所以**不会被现有种植自动选中**，这部分缺口本轮不解决。

## 4. 改动文件（本轮）

新增：
- work/cultivation-start-state.mjs
- work/cultivation-start-reward.mjs
- work/cultivation-start-line.mjs
- work/cultivation-start-reward.test.mjs
- docs/specs/2026-12-21-order-driven-cultivation/{plan,progress,acceptance,notes}.md

修改：
- work/inspect-garden-dryrun.mjs（import + 在 recv/share7 之后调用 maybeOrderCultivationAction）
- work/cultivation-recv-reward.mjs（可选成熟守卫，默认行为不变）
- work/cultivation-recv-line.mjs（默认读守卫表，透传 notBeforeByFlowerId）
- work/status-document-store.mjs（顶层 orderCultivation 状态段 + recv 状态带守卫）
- work/automation-state.mjs（orderCultivation: null）
- work/automation-game-contract.mjs（登记 gs.cultivate.cultivate {flowerId}）
- work/experience-settlement-iface.mjs、work/experience-settlement.test.mjs（归 none + 测试清单）
- work/system/package-green.mjs（WORK_FILES 3 个新文件 + RUNTIME_DIRS_TO_PRESERVE 加 system/cultivation-starts；保留其他代理已有改动）
- work/system-package-plan.test.mjs（新账本目录重打包保留断言）

未改：work/customer-order*.mjs、work/order-actions.mjs、work/fixtures/**（未加夹具）；work/system/ 下只按五件套改了 package-green.mjs（WORK_FILES + RUNTIME_DIRS_TO_PRESERVE，保留了其他代理已有行），其余未动。

## 5. 状态文档字段（garden-status.json → orderCultivation）

top-level `orderCultivation`（由 buildOrderCultivationStatus 生成，脱敏，只给字段/计数/game 内 flowerId 与花名，不写路径/账号）：
- 开关：`envKey`、`defaultEnabled`、`envDisabled`、`enabled`、`realMachineVerified`、`realMachineVerifiedText`
- 接口/限流：`iface`、`maxPerRound`、`maxPerDay`、`failureCooldownMs`
- 账本：`ledgerKnown`、`ledgerSourcePath`、`ledgerCounts{total,uncultivated,growing,claimed,unknown}`
- 需求/候选：`demand[]`（flowerId/name/orderCount/missingQuantity）、`demandCount`、`candidates[]`（flowerId/name/ledgerStatus/ledgerVerdict/attempted/materialsEnough/missingMaterials/culTimeSeconds/eligible/skipReason）、`candidatesTotal`、`eligibleFlowerIds`
- 去重/冷却：`attemptedFlowerIds`、`attemptsTotal`、`attemptsInWindow`、`pending`、`cooldownUntil`、`cooldownActive`、`lastAttempt`、`lastError`、`updatedAt`
- 本轮：`reason`、`reasonText`、`lastRound`（去掉 statePath 后的轮次结果）

## 6. 最小实机步骤与请求预算（尚未执行；需用户/主线批准）

前置：只在测试号执行；主号不碰；不重启 43722；不并发登录手机/浏览器；一次只跑 once，不跑 loop。
1. 只读确认：存在订单 `uncultivatedFlowers`；该花在同轮快照 `cultivateMap.status===0`；背包材料 ≥ culCost；状态文件无该花 attempts。
2. 默认关实机（不设 env）跑 1 次 once：预期 **本功能新增请求 0**、无 cultivationStartPlan/Result 日志；状态文档 orderCultivation.enabled=false，orderCultivation.lastRound 为 skip/disabled（若状态写入时已跑过一轮）。
3. 设 `AUTO_ORDER_CULTIVATION=1` 后跑 1 次 once：预期 **恰好 1 条** `gs.cultivate.cultivate {flowerId}`；请求前状态文件有 pending；结束后 pending=null、attempts 1 条；responseKeys 记录供核对。
4. 立刻再跑 1 次 once：预期 **该功能新增请求 0**（同花已 attempts；如仍有其它更优候选则按规则最多再 1 条，建议选单一候选订单时验证）；recv 守卫应在 culTime+2 分钟前阻止对该花 recv。
5. 等到 culTime 之后、真实同步看到 status=1，再观察既有 recv 是否成功（既有模块默认开；新增请求预期 ≤1 条 recv）。若 recv 被拒，立即停止，不改回重试逻辑，把错误码写入 notes。
- 总预算：第 2/4 步各 0 条；第 3 步 1 条 cultivate；第 5 步 ≤1 条 recv（既有模块）；不包含其它默认开启模块的正常请求。超预算立即停止并报告。
- 已知风险见 notes.md（开种请求是否要材料选择位/服务端回包结构/culTime 与 status 语义未实证）。

## 7. 明确未解决 / 下一步

1. **未解决「订单没货」**：只完成按缺花发起开种。材料不足的多数新花仍不会成为候选；花艺未激活、花瓶、自动拒绝策略都不在本任务范围。
2. **后续领取未实机**：开种→status=1→recv 这条链只有单测与守卫设计，没在真机跑过。
3. **升级/种植衔接缺口**：新解锁花需有精英道具+金币才升级；种植需 bag[flowerId]>0 且 lvl>=2，23008 目前库存 0 → 现有种植不会自动把它用于补库存。需要另立任务确认新花种子/鲜花来源与安全补种方案。
4. 材料账本/未知：只做本次快照口径 fail-closed，不做材料商店购买、不做定时刷新等待。
5. 未在真实环境验证 `culTime` 的时钟基准与服务器同步偏差；守卫余量 2 分钟需要实机校准。
