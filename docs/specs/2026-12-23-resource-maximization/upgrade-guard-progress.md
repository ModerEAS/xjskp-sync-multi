# 自动花朵升级安全闸门与专用隔离入口 — 实现进度

- 日期：2026-12-24（Asia/Shanghai）。
- 归属：时间线树 `tree-4d8edd577e4b1db5`，任务 `task-181`（upgrade-guard-impl）。
- 依据：[upgrade-guard-plan.md](upgrade-guard-plan.md) §4–§5。
- 状态：**离线实现与单测完成；未实机、未发任何游戏/控制台请求、未启停控制台、未改 runtime 账号数据、未改设置、未 git add/commit/push、未建分支或 worktree**。V0–V2 仍待受控实机。
- 脱敏：只用「测试号」「主号」、字段名、花 ID 与计数；不记录账号标识、昵称、凭据、原始同步包或本机绝对路径。

## 1. 实现摘要

### 1.1 新增模块

- `work/flower-upgrade-guard.mjs`：**纯函数**（无 fs、无网络、无模块级可变状态）。
  - 总开关四态 `classifyFlowerUpgradeGuardMode`：未设置/空 = `legacy`（旧路径）；`"0"` = `disabled`；`"guard"` = 新闸门；其它任意值 = `unknown`（调用方 fail-closed，绝不走旧升级）。
  - 参数解析 `resolveFlowerUpgradeGuardConfig`：白名单 + 7 个环境参数；空/缺失用默认值，非法值让整次判定拒绝（`guard-config-invalid`，列出字段名），不会悄悄退回默认值或旧逻辑。
  - 白名单 `parseFlowerUpgradeGuardWhitelist`：逗号分隔正整数花 ID；空 = 全拒；出现 `*`、非数字、空段（含尾逗号）等非法 token → 整份拒绝。
  - 判定 `evaluateFlowerUpgradeGuard` / 批量选择 `planFlowerUpgradeGuardAttempt`；输出 `allow`、`reason`、成本、指纹、只读度量（每滴净花、双口径回本、升级后余额）。
  - 日键 `flowerUpgradeGuardDayKey`：上海自然日 YYYY-MM-DD（UTC+8，同 `loop-measurements.localDayKey`）。
- `work/flower-upgrade-guard-ledger.mjs`：日账本与两阶段 pending。
  - 状态文件：`runtime/system/flower-upgrade-guard/<profileId>.json`（由 `PROFILE_SETTINGS_PATH` 推导，与既有 `month-flower-gate` 等相同；也可显式传 `statePath` 供测试）。
  - 结构：`{ version, profileId, dayKey, attemptsToday, goldSpentToday, pending, updatedAt }`；`pending` 含 `flowerId,lvl,gldCost,eliteId,eliteCost,fingerprint,at,phase,attemptId,settledAt,error`。
  - `readFlowerUpgradeGuardLedger`：文件不存在 → 空账本；JSON 损坏/版本/日键/字段/pending 形状非法 → `ok:false`（调用方零请求拒绝）；跨上海自然日 → 清零 attempts/gold/pending。
  - `prepareFlowerUpgradeGuardAttempt`：请求前原子写 `pending` → 再写 `in-flight`，同时预占 `attemptsToday+1`、`goldSpentToday+gldCost`；任一次写盘失败都不发请求。
  - `settleFlowerUpgradeGuardAttempt`：成功回包 → `confirmed`；业务拒绝 → `failed`；异常/未知 → `unknown`。非 `confirmed` 的 pending 当天阻塞后续尝试（含崩溃残留、失败、未知）；次日随日账本清零。
- `work/flower-upgrade-only-gate.mjs`：`runFlowerUpgradeOnly` 专用一次门编排（请求由调用方注入）。
  - 进入闸门前再次确认 `AUTO_HANDLE_FLOWER_UPGRADE=guard`，否则 `guard-mode-not-enabled` 零请求；白名单空 → `whitelist-empty` 零请求。
  - 只用传入的登录回包 `syncValue`；只通过注入的 `request` 至多调用一次 `gs.cultivate.upgrade {flowerId}`，不发其它业务接口。
  - 输出仅白名单字段（`step/autoOnly/at/phase/reason/rejections/flowerId/lvl/gldCost/eliteId/eliteCost/attemptsToday/goldSpentToday/pendingPhase/ledgerSettled/errorKind` 等），不含 `syncValue`、原始回包、token、设置或余额原文。
- `work/flower-upgrade-guard.test.mjs`：17 条测试，见 §3。

### 1.2 修改模块

- `work/flower-upgrade-line.mjs`：
  - `autoUpgradeFlowers` 开头按总开关分派：`guard` → 新守卫路径 `autoUpgradeFlowersWithGuard`；`unknown` → 记 `flowerUpgradeSkip reason=unknown-mode` 后零请求返回；`legacy`/`0` → 原代码逐字不变（原有「disabled」日志与返回值不变）。
  - 守卫路径：读守卫配置 → 白名单 → 配置/候选 → 读日账本 → 过闸门 → 两阶段落盘 → `rawRequest(gs.cultivate.upgrade)` 恰好一次 → 结账。成功才 `mergeGameSync` 合并回包并返回 `upgradedCount:1`；业务拒绝记 `failedActions` 且 pending 留 `failed`；抛错被本函数捕获，pending 留 `unknown`，不中断整轮其它步骤。
  - 守卫路径不调用旧候选 while 循环；`MODULE_HEALTH` 的 begin/success/failure 仍按老口径上报（未改变既有调用形参）。
  - **未设置 `AUTO_HANDLE_FLOWER_UPGRADE` 时旧路径完全不变**（原有旧升级测试仍绿）。
- `work/automation-settings-readers.mjs`：
  - `assertAutoOnlyValueKnown` 接受新值 `flower-upgrade`；未知值仍抛 `AUTO_ONLY_UNKNOWN`。
  - 新增 `resolveFlowerUpgradeOnlyAutoLoop`：仅 `AUTO_ONLY=flower-upgrade` 且 `ACTION=auto-loop` 且 `MAX_CYCLES=1` 才启用；其它组合抛 `AUTO_ONLY_FLOWER_UPGRADE_UNSAFE`（附 reasons）；其它 AUTO_ONLY 值返回未启用。
  - `assertRegularGardenCycleAllowed` 新增：`AUTO_ONLY=flower-upgrade` 时常规整轮抛 `AUTO_ONLY_FLOWER_UPGRADE_REGULAR_CYCLE_FORBIDDEN`（登录前/常规轮 fail-closed）。
- `work/inspect-garden-dryrun.mjs`：
  - 导入并导出 `runFlowerUpgradeOnlyAutoLoop`（新增 dryrun 包装，仿 month-flower 门）：校验 once 门 → `throwIfAutomationStopped` → 推导账本路径 → 用 `requestSync` 作注入请求调用 `runFlowerUpgradeOnly`。
  - `mainInternal` 各自控门解析处新增 `const flowerUpgradeOnlyRoute = resolveFlowerUpgradeOnlyAutoLoop();`；登录 `openGameWsSession` 之后、首条 `gs.usr.lazySync` 之前新增路由块：`try { await runFlowerUpgradeOnlyAutoLoop(...) } finally { ws.close(); } return;`。
  - 不设置 `AUTO_ONLY` 时路由块不生效，现有各门与普通流程不变。
- `work/system/package-green.mjs`：`WORK_FILES` 增加 `flower-upgrade-guard.mjs`、`flower-upgrade-guard-ledger.mjs`、`flower-upgrade-only-gate.mjs`（`flower-upgrade-line.mjs` 原已在列表）。

### 1.3 契约 / 经验归类 / 打包（AGENTS §18.6）

- 不新增游戏接口：`gs.cultivate.upgrade` 原已登记在 `work/automation-game-contract.mjs`（`argKeys: ["flowerId"]`），并已在 `work/experience-settlement-iface.mjs` 归类为 `none`（非 unknown）。未改动这两个文件，测试中已加断言防止后续丢失。
- 新模块 3 个全部进入 `package-green.mjs` 的 `WORK_FILES`；`npm run check` 的动态语法扫描与 `npm run typecheck` 已通过。

## 2. 判定规则（与 plan §4.3 对应）

1. 总开关必须先为 `guard`；`0`/未设走各自原有语义；其它值 fail-closed。
2. `flowerId` 必须在显式白名单；空/非法全拒。
3. 必须存在：`cultivateMap` 里该花进度且等级与候选一致、当前级与下一级的**精确**逐花等级行（`<flowerId><两位等级>`，不回退通用表）、可读的 `c_flower.gld`。
4. 库存：`stock >= 1` 或（`lvl >= 2` 且当前土地确实在种该花）；`lvl = 1` 升 2 必须 `stock >= 1`（已在种不算）。
5. 首版只认「单步每滴净花上升」：`next.cropGets × next.frequencys > cur.cropGets × cur.frequencys`；只降 `cd`、只加 `seedGets/seedWgt`、多级中间档都拒绝。需求分支首版不实现（仅增产成立才放行）。
6. 双口径回本都必须 `<= MAX_PAYBACK_DAYS`：
   - 直售底价 `sell = ceil(c_flower.gld × 0.45)`；
   - 单地块日净花 `= (86400/cd) × cropGets − 86400/(cd × frequencys)`；
   - 720 滴/日净花 `= 720 × (cropGets × frequencys − 1)`；
   - 回本期 `= gldCost / (增量日净花 × sell)`。参数 23002 的 9→10 实测（离线复算）为单地块 0.77 天、720 滴 0.37 天，与设计表一致。
7. 升级后余额：`gold − gldCost >= MIN_GOLD`（默认 10000）且 `该花精华 − eliteCost >= MIN_ESSENCE`（默认 10）；按升级后余额判，不是当前余额；金币/精华/行/进度缺失均拒绝。
8. 限额：本次调用 `attemptsThisRun < MAX_PER_RUN`（默认 1）；账本 `attemptsToday < MAX_PER_DAY`（默认 1）；`goldSpentToday + gldCost <= MAX_GOLD_PER_DAY`（默认 10000）；任何非 confirmed pending 当天阻塞。

## 3. 测试记录（本次实际执行）

### 3.1 命令与结果

| 命令 | 结果 |
| --- | --- |
| `node --test work/flower-upgrade-guard.test.mjs` | **17/17 通过**（新测试，约 1.0s） |
| `node --test work/flower-upgrade-guard.test.mjs work/inspect-garden-cycle.flower-upgrade-and-order-milestone.test.mjs work/automation-module-health.test.mjs work/flower-upgrade-state.test.mjs work/flower-level-config.test.mjs` | **49/49 通过**，0 失败 |
| `node --test` 既有 8 个 `auto-only-*.test.mjs` + `account-command-gateway-lifecycle.test.mjs` + `system-check-script.test.mjs` | **108/108 通过**，0 失败 |
| `npm run typecheck` | 通过：致命项 0 处 / 基线 0 |
| `npm run check` | 通过：语法检查 715 个文件；类型门禁致命 0 处 / 基线 0 |

### 3.2 新测试覆盖点（17 条）

1. 默认参数保守（10000/10/1/1/10000/3）、总开关四态、白名单空/非法/重复/`*`、各数值 env 非法 fail-closed、小数回本阈值可解析。
2. 白名单空/非法全拒且不回落旧逻辑；白名单不命中 `whitelist-miss`。
3. 显式白名单 23002 全条件通过：成本 7200/120（精华 22002）、每滴净花 5→8、回本 0.77/0.37 天、升级后余额、指纹与既有 `getFlowerUpgradeFingerprint` 一致。
4. 缺配置、缺当前级/下一级精确行、缺进度、进度等级不一致、缺花行、缺精华、缺金币、缺等级梯度字段一律拒绝。
5. 只提速（降 cd）、只加 seedGets/seedWgt、多级路径中间档（2→3 不增产）均 `no-increment`。
6. 双口径回本：单地块慢于 720 滴时拒绝；构造水受限口径更慢的场景，证明第二个口径也真实参与判定。
7. 升级后金币/精华底线边界（恰好够/差 1 点）；当前余额高于底线但升级后跌破也拒绝；库存 0 未种拒绝、在种放行；1→2 必须库存 ≥1。
8. 每轮 1 次（`attemptsThisRun=1`）、每日 1 次（账本 attemptsToday=1）、每日金币上限边界 10000/10001、env 放宽上限生效；pending 的 pending/in-flight/failed/unknown 均阻塞、confirmed 不阻塞；账本日键不一致/缺字段/pending 形状异常拒绝。
9. 账本文件：不存在→空账本；显式 statePath 与 `PROFILE_SETTINGS_PATH` 推导路径一致；非法 profileId 抛 TypeError；prepare 后磁盘 attempts=1/goldSpent=7200/pending=in-flight；settle→confirmed；跨日清零并允许次日；坏 JSON / 坏 pending 拒绝；原子写成功。
10. `autoUpgradeFlowers`：未设置 → 旧路径原样发一次升级且不碰新账本；`0` → disabled；未知值 → 零请求 `unknown-mode`；`guard`+空白名单 → 零请求 `whitelist-empty`；`guard`+非法参数 → 零请求 `guard-config-invalid`。
11. `autoUpgradeFlowers` guard 正例：恰好 1 次 `gs.cultivate.upgrade {flowerId:23002}`，账本 pending=confirmed、attempts=1、goldSpent=7200，指纹/成本字段齐全；同日重复触发零请求 `daily-limit`；次日清零后再发一次。
12. 失败回包 → 1 次请求、pending=failed、当日再次调用零请求 `pending-exists`；网络异常 → 不外抛、pending=unknown、再次调用零请求。
13. 请求前已落盘 pending/in-flight 的「崩溃残留」再次调用零请求；缺状态路径、坏账本、缺下一级行、白名单不命中均零请求且不写账本。
14. `runFlowerUpgradeOnly`：白名单空/非 guard（未设、0、未知值）零请求；缺 statePath 零请求；正例恰好 1 次调用且 `iface/args/message` 正确、返回值只含白名单字段、不含 syncValue/usrTot/cultivateTot/token；重复触发 daily-limit；pending 残留/坏账本零请求。
15. `runFlowerUpgradeOnly`：业务拒绝（抛错带 errMsg 或返回 errMsg）→ failed；网络异常/空响应 → unknown；均占 1 次与 7200 金额度且当天零重发；不增产（只提速）→ 零请求、不写账本。
16. `AUTO_ONLY=flower-upgrade` 解析：仅 exact once 三元组启用；`ACTION=once`、`MAX_CYCLES=2`、缺失 ACTION/MAX_CYCLES 均抛 `AUTO_ONLY_FLOWER_UPGRADE_UNSAFE`；其它门（pearl/month-flower-buy）不被该值误启用；`assertAutoOnlyValueKnown` 接受新值且未知值仍拒绝；`assertRegularGardenCycleAllowed` 对该值抛专用错误、flower-rack 等既有错误不变。
17. 接线断言：`mainInternal` 中解析在登录前；`if (flowerUpgradeOnlyRoute.enabled)` 在 `await openGameWsSession(` 之后、`const lazyRaw = await rawRequest(ws, gsToken, "gs.usr.lazySync")` 之前，路由块调用专包装并 `ws.close()`；`runGardenCycle` 开头仍调用 `assertRegularGardenCycleAllowed()`；`package-green` 列齐 4 个文件；契约 `gs.cultivate.upgrade` 的 `argKeys=["flowerId"]`，经验归类 `{kind:"none", iface:"gs.cultivate.upgrade"}`；dryrun 导出的 `runFlowerUpgradeOnlyAutoLoop` 未启用 once 门抛 `AUTO_ONLY_FLOWER_UPGRADE_GATE_REQUIRED`，空白名单时零请求并返回 `whitelist-empty`。

## 4. 未做 / V0–V2 待实机步骤

- **本次未实机、未登录、未发任何请求、未启停控制台、未改 runtime 账号数据/设置、未改 `AUTO_HANDLE_FLOWER_UPGRADE=0` 的即时止血配置。**
- 在受控实机前，完整普通轮次仍必须按 plan §4.1 显式设置 `AUTO_HANDLE_FLOWER_UPGRADE=0`（或使用不会走完整轮次的隔离门）；新闸门默认不是保守默认，需显式 `guard` 才启用。
- 实机前先重读测试号状态快照（余额、22002 精华、23002 等级/库存、土地、两账号 desired-runs），并按 plan §5.1 记录脱敏前后比对；只碰测试号、主号始终 `stopped`。

### V0 拒绝默认（待执行）

- 环境：`AUTO_ONLY=flower-upgrade`、`ACTION=auto-loop`、`MAX_CYCLES=1`、`AUTO_HANDLE_FLOWER_UPGRADE=guard`，白名单留空（其余门槛默认）。
- 预期：日志 `flowerUpgradeOnly` phase=blocked、reason=`whitelist-empty`；`gs.cultivate.upgrade` **0 次**；请求硬上限：启动/同步 ≤4，业务升级 0，合计 ≤4。
- 记录：测试号前后 `garden-status.json`（脱敏摘要字段/计数）、两账号 desired-runs、关键余额/等级/库存不变；结束停测试号、确认两账号 `stopped`。

### V1 单花正例（待执行，前提：22002 ≥ 130 且金币 ≥ 17,200）

- 环境：同 V0，但白名单只写 `23002`；其他门槛默认（不回退、不临时调低门槛）。
- 预期：**恰好 1 次** `gs.cultivate.upgrade {flowerId:23002}`；23002 9→10；金币 −7,200；22002 −120；其余花等级与 23005/23006/23007 花材库存不变；没有别的业务 iface。
- 请求硬上限：启动/同步 ≤4 + 升级 1，合计 ≤5。
- 若确定性失败：算用掉当日额度，**当天不重试**、不追加预算、不降门槛、不买精华。

### V2 当日重跑（待执行）

- 不改任何 env，V1 结束后立刻再跑同一次 once。
- 预期：0 次升级（`daily-limit`/`daily-cap` 口径）；余额/等级不变；只读启动正常结束；请求硬上限：启动/同步 ≤4，业务升级 0，合计 ≤4。

### 预算与纪律（照抄 plan §5.2）

- 全计划请求硬上限 **13**（含所有登录/同步），业务写请求只有 V1 的 1 次 `gs.cultivate.upgrade`。
- 请求间隔 ≥3 秒；只跑 `once`，不跑 loop；每阶段结束停测试号、确认两个 `desiredState=stopped`、恢复 `AUTO_HANDLE_FLOWER_UPGRADE=0`。
- V1 若 22002 未到 130：只做 V0（≤4）后停，等自然掉落，不降门槛、不买精华、不挪别人的花凑数。
- 日界后的额度恢复不在本次实机预算内（已由单测假时钟覆盖）；需要实机另行批准预算。
- 每阶段记录脱敏状态对比；若超限、出现第二次升级、计划外接口、主号被碰或余额跌破底线，立即停并如实报告，不重试。

## 5. 风险与后续

- **未实机**：登录回包里 `cultivateTot.cultivateMap` 进度字段、`usrLandTot.usrLand.landMap` 在种字段与 `$usrTot.data.bag` 精华键的真实形状尚未用实机闸门验证（离线单测按现有读取函数与现有 fixture 覆盖）；V0 只证明零请求，不能替代 V1 正例。
- **首版只批单步每滴增产**：需求分支不实现；只降 cd、只加种子、多级中间档一律拒绝；23006/23007/23008 当前会被拒（按设计）。
- `MAX_PER_RUN > 1`、`MAX_PER_DAY > 1` 的 env 组合下，本实现仍每次调用最多尝试 1 次（成功即 break；失败/未知被 pending 阻塞当天），这是按 plan §4.4「成功 1 次后立即 break / 当日不重试」的保守取舍；默认值 1/1 不受影响。
- 跨日采用固定 UTC+8 上海自然日键；若有服务器日界变化需同步调整并补测。
- 未做 UI 持久开关（plan §4.2 明确为首版范围外）；默认旧路径仍在，因此完整轮次在实机通过前必须显式 `AUTO_HANDLE_FLOWER_UPGRADE=0`。
- 后续：按 V0→V1→V2 受控实机；通过后再单独立项评估是否把保守默认/UI 设置落地，以及是否设计多级路径。

## 6. 修改文件清单（未提交）

- 新增：`work/flower-upgrade-guard.mjs`、`work/flower-upgrade-guard-ledger.mjs`、`work/flower-upgrade-only-gate.mjs`、`work/flower-upgrade-guard.test.mjs`、`docs/specs/2026-12-23-resource-maximization/upgrade-guard-progress.md`
- 修改：`work/flower-upgrade-line.mjs`、`work/automation-settings-readers.mjs`、`work/inspect-garden-dryrun.mjs`、`work/system/package-green.mjs`

## 7. 提交建议（未执行）

`feat(flower-upgrade): 增加升级安全闸门与 flower-upgrade 单次隔离门`

## 8. 2026-12-26 单次门证据缺陷修复（8df58b5，离线）

- 普通守卫66e8f53已要求独立回读，only-gate旧第113行仍把任意无errMsg回包当confirmed。此时官方响应仅清洗壳，only-gate无after快照；不伪造confirmed。8df58b5将成功壳统一unknown/confirmation-inconclusive（响应自带状态也不单独作证），记录占额且pending阻断，恰1次upgrade/拒绝/异常原语义保持。红23/21/2→绿23/23，lead独立目标23/23+相邻22/22，typecheck/check-all/diff-check通过。未实机、未加请求。后续若需要真正确认成功，应另案批准最多1次独立lazySync回读复用共享证据函数；目前安全但可能漏记已成功的confirmed，不得据此宣称升级失败。

## 9. 2026-12-26 only-gate一次性权威回读（task-181 rev10，离线通过未實机）

- 经单独批准：仅当 `gs.cultivate.upgrade` 返回无errMsg成功壳后，才允许注入的 `readback` 至多调用1次；生产wrapper将其绑定到 `refreshLazySync(ws,gsToken,syncValue,"flowerUpgradeOnlyReadback",{log:false,returnDetails:true})`。只认回读的authoritativePayload，经mergeLandSync合并后复用普通守卫66e8f53的read/build证据：等级严格上升，或金币/精华扣减达成本才confirmed。升级响应自身的value完全不参与确认。
- 任一拒绝/异常/空响应都在回读前结束原语义：拒绝failed、无errMsg但无回读仍unknown；回读抛错/空/payload无效/无变化/扣减不足均unknown confirmation-inconclusive，占当天额度并pending阻断不重发。只读回读失败亦不重试，不新增第三方接口；默认关和预算门未改。领成功 only-gate总线请求最多2（1次upgrade+仅成功壳后1次lazySync），拒绝/异常为1或0。
- `flower-upgrade-line.mjs`只给既有两个纯helper加export，普通守卫调用/行为/默认未改；不发任何实机/网络请求。红测先行27tests/23pass/4fail→实现后27/27，旧23项保留；lead独立重跑47文件 **443/443**、专项27/27、typecheck/check-all/diff-check通过。尚未真实成功升级窗口验证；若真实回读无有效证据仍保持unknown，不冒称confirmed。
