# 培育成功分享奖励（c_share[7]）接入方案与实机验证计划

Status: 已实现并实机验证通过（2026-12-21；默认开启，只有账号设置显式 false 才关闭）
日期：2026-12-21
执行：子代理 share7（task-115）
配置基线：活动版本 540.0.6 / 静态配置 `g-data.970f2.text`（c_share / c_flower / c_item）
客户端基线：`runtime/game-code/versions/540.0.6-01f8a05e0cbf/tar/game.js`

> 声明：调查阶段只读侦察，未改业务代码、未调用控制台、未操作测试号、未发任何游戏请求；实现完成后未自行做实机验证（测试号实机由主线在循环停止后执行）。本文档已脱敏，账号统一写「测试号」，不写完整账号编号与绝对路径。

> 2026-12-21 18:10 更新：已用测试号完成实机验证（默认关 0 请求 → 默认开 1 条请求领到 23001 → 复验 0 请求），默认值已改为开并标记 `REAL_MACHINE_VERIFIED=true`；下文写于实机前，涉及“默认关/只有显式 true 才发”的旧描述以 §7 与当前代码为准。

## 0. 一页结论

| 问题 | 结论 | 依据 |
| --- | --- | --- |
| 分享 ID / 配置 | `c_share[7]` = `{name:"培育成功", tag:"sharingCulSuccess", limitType:1, limit:999, hasShare:1, shareVideoConv:1, openId:"share_CulSuccess", shareBg:"7"}`；**该行没有 `award` 字段** | 实解 `c_share` 全表 |
| 奖励内容 | 来自 `c_flower[flowerId].shareRwd`；全表 730 种花同构 `= [[flowerId-1000, 1], [1, 5], [11, 1000]]` = 该花精华×1 + 元宝×5 + 金币×1000 | 实解 `c_flower`（730 行全部匹配）+ `c_item` |
| 客户端触发界面 | `PCultivateRewardDlg`（培育成功奖励弹窗）：`_tap_btn_share` 与 `_tap_btn_ad` 都调 `UT.share(7, {opType:2, id: flowerId})`；弹窗在 `PCultivateRewardPanel._tap_btn_get` 调 `gs.cultivate.recv {flowerId}` 成功后才弹出 | game.js 540.0.6 |
| 实际线上请求 | `gs.usr.share { shareId: 7, ext: { opType: 1, id: flowerId } }`（PC 无分享 SDK → `isCanShare(7)=false`，`shareVideoConv=1` 把 `opType` 2→1） | game.js `UT.share` / `isCanShare`；与分享 4/6 现有实现一致 |
| 服务端记领账本 | 每花一次：`cultivateTot.cultivateMap[flowerId].isRecvShareRwd`（0 未领 / 1 已领） | 12-09 同步包探测 + 客户端 `G.ICultivate` schema |
| 次数 | 服务端配置每天 999 次（按天重置）；但每花只能领一次（730 种花合计上限 730），999 实际不构成约束。`shareTot.map["7"].totCnt=5` 与 12-09 已领 5 朵吻合 | c_share[7] + 12-09 探测 |
| 是否要求“刚 recv” | **静态无法确定**：客户端只在 recv 后给按钮，但协议仅带 `{opType, id}`；先例分享 4 服务端不要求“刚升级”（26 小时后仍发奖）。用 23001（历史已培育、未领）探路 | game.js + 分享 4 实机先例 |
| 默认值 | **初始必须为关**（未实机验证，AGENTS §18.2）；只有显式 `true` 才发；实机通过后再改默认开 + 加一次性迁移 | §18.2 / 用户要求 |
| 本模块职责 | 只领分享奖励；**不调用 `gs.cultivate.recv`**（培育是另一件事，由主线一次性执行） | lead 指示 |

## 1. 调查结论与依据

### 1.1 配置与奖励（实解）

- `c_share[7]` 没有 `award`；客户端弹窗 `_updateValue` 直接读 `c_flower[iid].shareRwd` 渲染奖励列表，因此奖励按花种取。
- 730 种可培育花（flowerId 23001–23730）全部满足：`shareRwd = [[flowerId-1000, 1], [1, 5], [11, 1000]]`。
- 道具名（c_item）：`1=元宝`、`11=金币`、`22001=白百合精华` … `22007=紫罗兰精华`（`220xx = flowerId-1000`）。
- 已核对 23001–23007：
  - 23001 白百合：白百合精华(22001)×1 + 元宝×5 + 金币×1000
  - 23002 康乃馨：康乃馨精华(22002)×1 + 元宝×5 + 金币×1000
  - 23003 铃兰：铃兰精华(22003)×1 + 元宝×5 + 金币×1000
  - 23004 黄百合：黄百合精华(22004)×1 + 元宝×5 + 金币×1000
  - 23005 紫桔梗：紫桔梗精华(22005)×1 + 元宝×5 + 金币×1000
  - 23006 黄郁金香：黄郁金香精华(22006)×1 + 元宝×5 + 金币×1000
  - 23007 紫罗兰：紫罗兰精华(22007)×1 + 元宝×5 + 金币×1000
- 奖励不含经验道具（item 2），因此不涉及经验结算。

### 1.2 客户端触发链路（game.js）

- `PCultivateRewardPanel._tap_btn_get` → `cultivateMgr.getMb(i).recv(cb)`（`ICultivate.recv` → `request2("gs.cultivate.recv", {flowerId})`）→ 回包后 `uiMgr.show("sys/cultivate/CultivateRewardDlg", {data:{iid}})`。
- `PCultivateRewardDlg._updateValue` 读取 `c_flower[iid].shareRwd`，用 `checkShareType(7)` 决定显示“分享/看视频”；PC 上 `isCanShare(7)=false`、`hasShare=1`、`shareVideoConv=1` 使 `checkShareType` 返回 1（视频样式）。
- `_tap_btn_share` / `_tap_btn_ad`：`UT.share(7, {opType:2, id:flowerId})`（部分渠道带 `shareContentType:"newFlower"`）。
- `UT.share`：`isCanShare(7)=false` 且 `shareVideoConv=1` → `hasVideo` 视作 1、`opType` 2→1；PC 无广告 SDK 时走 `netShare` → `gs.usr.share {shareId:7, ext:{opType:1, id:flowerId}}`。
- 弹窗仅由 recv 后出现；服务端是否校验“刚 recv”未知。

### 1.3 服务端账本与次数

- 每花账本：`cultivateTot.cultivateMap[flowerId].isRecvShareRwd`（`G.ICultivate` 字段 7，客户端业务代码不读、仅 schema 定义，属服务端记领字段）。
- `shareTot.map["7"]`（`G.IShare`：`uid/tmpId/shareCnt/recvCnt/recvTime/totCnt/uTime/cTime`）：12-09 快照 `shareCnt=2, recvCnt=2, totCnt=5`。`shareOverRwd` 用 `recvCnt >= c_share.limit` 判超次；`totCnt=5` 与当时 5 朵已领花一致。
- 结论：真正约束是“每花一次”；`limit=999/天` 不是有效闸门（全表 730 种花）。本实现仍设本地每日上限 3 次 + 单轮 1 次，防异常连发。

### 1.4 与现有 9 个默认开入口的对照（本功能 = 第 10 个分享入口）

| 入口 | shareId | 奖励来源 | 账本 | 现有默认 |
| --- | ---: | --- | --- | --- |
| 升级弹窗分享 | 4 | `c_share[4].award` = 水滴5+元宝5+金币1000 | 当前等级一次性（服务端） | 开 |
| 首次制作花艺品分享 | 6 | `c_share[6].award` = 水滴5+元宝5+金币1000 | `flowerArtTot.flowerArt.makeList - sRecvList` 每 artId 一次 | 开 |
| **培育成功分享（本次）** | **7** | **`c_flower[flowerId].shareRwd`** = 该花精华×1 + 元宝×5 + 金币×1000 | **`cultivateTot.cultivateMap[flowerId].isRecvShareRwd`** 每花一次 | **关（未实机验证）** |

- 现有“首次花艺分享”模块四道闸（账本未知不发、单轮 1 次、每日 5 次、两阶段落盘）本模块沿用，并额外加失败冷却与“已尝试花永不重发”。
- 两者奖励都不含经验，`gs.usr.share` 仍被 `classifyAutomationExperienceInterface` 归为 `none`（source `order-video-share-no-experience`）。

### 1.5 测试号 9905 的账本快照（12-09 16:02 探测，唯一一份原始账本；实机前需重读）

| 花 | status | isRecvShareRwd | 含义 |
| --- | ---: | ---: | --- |
| 23001 白百合 | 2 | **0** | 已培育、未领 ⇒ **可领候选（历史已培育）** |
| 23002–23006 | 2 | 1 | 已领（12-03 / 12-07 用户手动分享/看视频领过） |
| 23007 紫罗兰 | **1** | 0 | 成熟待 `recv`（12-07 22:26 开始培育、22:43 成熟）；**recv 前不是本模块候选** |
| 23008 | 0 | 0 | 未培育 |

- 当前状态文档（12-21 17:28）：已培育仍是 23001–23006 共 6 种；主线 42「累计培育 7 种花」6/7；23007 的 `cTimeText=2026-12-07 22:26:00` 与 12-09 探测里 `cultivateMap[23007].cTime` 一致，说明记录仍在，但状态文档不展示 `status`，因此 23007 现在到底是 `status=1`（只差 `gs.cultivate.recv` 一条请求、不需草木灰）还是 `status=0`（需补 1 个草木灰重新培育 6 分 30 秒），必须实机读一次 `cultivateMap` 才能定。
- 状态文档里 `missingCultivationCostText: 草木灰 (1410) x1` 是按成本表对比背包算的，对“未达已培育”的花都会显示，不代表现在必须重新培育。
- 注意：12-09 以来服务端可能重启/回滚，当前 `isRecvShareRwd` 以实机复读为准。

### 1.6 仍需实机回答的问题

1. 服务端是否允许对“历史已培育（非刚 recv）”的花发 `share(7, id)` 并真实发奖？→ 用 23001 探路。
2. 若允许，奖励是否精确等于 `c_flower.shareRwd`（元宝+5、金币+1000、精华+1），且 `isRecvShareRwd` 0→1？
3. 同一朵花重发是否被服务端去重（静默不发奖 / 报错）？—— 本实现从账本+本地 attempts 双重拦截，正常不会重发。
4. 当前 `cultivateMap[23007].status` 是 1 还是 0？决定路线 B 的成本。
5. 9905 循环已停，下一轮 once 是否被经验保护/开关门控按预期跳过 disabled。

## 2. 实现

### 2.1 开关与默认值（初始必须关）

- 键名：`claimCultivationShareReward`；默认 **false**；只有账号设置显式 `true` 才发（`settings?.claimCultivationShareReward === true`，`"true"`/`1` 一律不算）。
- 默认值登记位置（保持两处一致，AGENTS §18.2）：
  1. `work/automation-settings-defaults.mjs`（`DEFAULT_PROFILE_SETTINGS`，dryrun 读取链路）
  2. `work/system/profile-settings-defaults.mjs`（`DEFAULT_PROFILE_SETTINGS`，profile-store/控制台链路）
- 其余接线：`work/automation-settings-normalize.mjs`、`work/system/profile-settings-merge.mjs`（含输入只接受布尔的校验）、`work/system/setting-availability.mjs`（`wired:true`，控制台显示可用）、`work/automation-settings-readers.mjs`（`getCultivationShareDailyLimit()`，支持 `AUTO_CULTIVATION_SHARE_DAILY_LIMIT`）。
- 实机验证通过后（收尾清单）：把两处默认值改 `true`，normalize/merge 改为 `!== false`，加一次性迁移标记；同时把 `CULTIVATION_SHARE_REAL_MACHINE_VERIFIED` 改 `true`。

### 2.2 新模块（自包含）

- `work/cultivation-share-state.mjs`：常量（shareId=7、开关键、日上限 3、单轮 1、失败冷却 30 分钟、默认关、实机验证标记）+ 状态文件读写（`runtime/system/cultivation-share-rewards/<profileId>.json`，tmp+rename 原子写）。
- `work/cultivation-share-reward.mjs`：
  - `extractCultivationShareLedger(sync)`：读 `cultivateTot.cultivateMap`；分类 `eligible/claimed/pending-recv/not-cultivated/unknown`；缺 `isRecvShareRwd` 或未知 status 一律不可领（fail-closed）；同步包无 map ⇒ `known=false`。
  - `planCultivationShareReward(...)`：纯函数；顺序 账本未知 → 开关未显式 true → pending → 失败冷却 → 无候选 → 当日上限。候选 = `eligible` 减去本地 attempts/pending（含历史已培育未领的花，如 23001）。
  - `maybeClaimCultivationShareReward(...)`：两阶段落盘（先写 pending → 落盘失败则不请求；回包后转 attempts 并清 pending；非 `$usrTot` 响应记 `awarded=false` 并进冷却；请求异常记 error 并进冷却）；仅成功（`$usrTot`）清冷却；中断恢复把 pending 记为未知尝试并进冷却；同一朵花尝试过永不再发。
  - `buildCultivationShareRewardStatus(...)`：只读状态摘要（见 2.3）。
  - `extractCultivationShareServerTot(sync)`：只读解析 `shareTot.map["7"]`。
- `work/cultivation-share-reward.test.mjs`：13 个测试（见 §3）。

### 2.3 dryrun 接线与状态字段

- `work/garden-share-reward-line.mjs`：新增 `maybeCultivationShareRewardAction(ws, gsToken, syncValue, cycle, automationState)`；读取账号设置、调用 `maybeClaimCultivationShareReward`、把本轮结果写入 `automationState.cultivationShareReward`；异常只记日志不阻塞主循环。
- `work/inspect-garden-dryrun.mjs`：在 `maybeFlowerArtFirstShareRewardAction` 之后调用 `await maybeCultivationShareRewardAction(ws, gsToken, syncValue, cycle, automationState);`（仅此一处 + import，其余未动）。
- `work/automation-state.mjs`：状态对象新增 `cultivationShareReward: null`（最近一轮结果，供状态文档使用）。
- `work/status-document-store.mjs`：`garden-status.json` 顶层新增 `cultivationShareReward` 段（只读）：
  - `defaultEnabled`（固定 false，初始默认值）、`realMachineVerified`（false）、`realMachineVerifiedText`
  - `configuredEnabled`（读到账号设置显式 true 才为 true）、`effectiveEnabled`
  - `ledger.known` / `ledger.sourcePath`（`cultivateTot.cultivateMap`）/ `ledger.counts {total, eligible, claimed, pendingRecv, notCultivated, unknown}` / `ledger.eligibleFlowerIds` / `ledger.claimedFlowerIds` / `ledger.pendingRecvFlowerIds`
  - `ledger.flowers[]`：`{flowerId, name, status, isRecvShareRwd, eligible, claimed, pendingRecv, verdict, verdictText}`（`verdictText`：`可领` / `已领` / `待 recv（成熟未领取成果）` / `未培育` / `未知（不领）`）
  - `serverShareTot`：`{known, present, shareCnt, recvCnt, recvTimeMs, totCnt, uTimeMs, cTimeMs}`
  - `plan`：`{action, reason, flowerId, candidateCount, candidates, reasonText}`；`action` 为 `skip`/`claim`，`reason` 为 `disabled` / `ledger-unknown` / `failure-cooldown` / `no-candidates` / `daily-limit` / `eligible`
  - `summary`：`{attemptsToday, attemptsTotal, dailyLimit, cooldownUntil, cooldownActive, pending, lastAttempt}`
  - `lastRound`：`{at, cycle, action, reason, flowerId, awarded, responseKeys, error}`（本轮是否发送/结果）
  - `maxPerRound=1`、`dailyLimit=3`、`failureCooldownMs=1800000`
- 状态文件（本地状态）：`runtime/system/cultivation-share-rewards/<PROFILE_ID>.json`。

### 2.4 五件套（AGENTS §18.6）

1. 契约 `work/automation-game-contract.mjs`：`gs.usr.share` 已在表内（`resident-order` 域，参数 `shareId`+`ext`，3 处引用）；本模块只复用 `gs.usr.share`，无新接口字面量 ⇒ **不改契约**，双向集合保持相等。
2. 经验结算 `work/experience-settlement.mjs`：`gs.usr.share` 已有归类（`classifyAutomationExperienceInterface` 返回 `none` / `order-video-share-no-experience`）；分享 7 奖励（精华/元宝/金币）不含经验道具(2) ⇒ **无需改经验结算**。
3. `work/system/package-green.mjs`：**未改**（按任务要求由主线增补）；需追加的新文件：`work/cultivation-share-state.mjs`、`work/cultivation-share-reward.mjs`、`work/cultivation-share-reward.test.mjs`。其余改动文件应已在 WORK_FILES 中，由主线核对。
4. 语法门禁：`npm run check` 自动扫描 `work/**/*.mjs`，已跑通（673 个文件、0 语法错误）。
5. 类型门禁：`npm run typecheck` 绿（致命 0 / 基线 0）。

## 3. 测试

- 先写测试后实现：测试文件先落盘、运行时因模块缺失失败（红），实现后转绿。
- `node --test work/cultivation-share-reward.test.mjs`：**13 pass / 0 fail**（覆盖：参数口径、`$usrTot` 判据、账本分类/缺失 fail-closed、开关显式 true、历史候选 23001、每日上限、失败冷却、两阶段 pending 落盘、无 `$usrTot` 不算成功、请求异常、pending 恢复、落盘失败零请求、同花永不重发换下一朵、状态摘要字段、两处默认值一致与可用性接线、本地日键）。
- 目标回归：`node --test work/cultivation-share-reward.test.mjs work/setting-availability.test.mjs work/status-document-state.test.mjs work/system-profile-store.test.mjs work/inspect-garden-cycle.runtime-profile-settings.test.mjs work/inspect-garden-cycle.runtime-setting-resolvers.test.mjs`：**65 pass / 0 fail**。
- `npm run typecheck`：通过（致命 0 处 / 基线 0）。
- `node --check` 全部改动文件：通过。
- `npm run check`：通过（673 文件语法 + 类型门禁）。
- 未跑全量回归（按任务要求）。

## 4. 实机验证条件与步骤（由主线在 9905 循环停止后执行）

### 4.1 前置

- 9905 循环已停（17:40:30 已确认 stopped）；不得与用户手机/浏览器同时登录测试号。
- 备份：`runtime/settings/<测试号>.json`、`runtime/status/<测试号>/garden-status.json`；记录当前元宝/金币/精华(22001) 余额与主线 42 进度（6/7）。
- 开关临时打开方式（二选一）：
  - **推荐**：在 `runtime/settings/<测试号>.json` 加一行 `"claimCultivationShareReward": true`（该文件就是 `PROFILE_SETTINGS_PATH`；`_meta.settingsRevision` 可不改，直接读文件生效；测完删掉或改 false）。
  - 或通过控制台开关（本次已把该键登记为 wired；注意控制台/服务进程是在改代码之前启动的，需重启后才会识别新键与新状态段）。
- 环境变量仅用于调日上限：`AUTO_CULTIVATION_SHARE_DAILY_LIMIT`（默认 3）。
- 每次只跑 `once`（不跑 loop），请求间隔 ≥3 秒。

### 4.2 路线 A（优先，最省：先默认关 → 再开开关领 23001）

1. **默认关 once（0 条 share 请求）**：不设 `claimCultivationShareReward`（或显式 false）跑一次。判据：日志无 `gs.usr.share` shareId=7；状态 `cultivationShareReward.configuredEnabled=false`、`plan.reason="disabled"`、`lastRound.action="skip"`、`lastRound.reason="disabled"`；其中 `ledger.flowers` 会给出当前每花 `isRecvShareRwd`（核对 23001 是否 0、23002–23006 是否 1、23007 的 status 是 1 还是 0）。
2. **打开开关 once（预算 1 条 share 请求）**：写 `"claimCultivationShareReward": true` 后再跑一次。预期日志：`cultivationShareRewardClaimPlan`（`args: {shareId:7, ext:{opType:1, id:23001}}`）→ `cultivationShareRewardClaimResult`；状态：`lastRound.action="claim"`、`flowerId=23001`、`awarded=true`、`reason="awarded"`、`responseKeys` 含 `$usrTot`。核对余额：元宝 +5、金币 +1000、白百合精华(22001) +1；`cultivateTot.cultivateMap[23001].isRecvShareRwd` 0→1。
   - 若 `awarded=false`（响应无 `$usrTot`，例如只有 `taskTot/shareTot`）或请求报错：说明服务端不允许历史补领或另有校验；记录 `lastRound.error/responseKeys`，状态已把 23001 记入 attempts + 冷却 30 分钟，**不会重发**。转路线 B。
3. **复验不重发**：再跑一次 once。判据：无 shareId=7 请求；若候选池已空 → `plan.reason="no-candidates"`；若还有其它可领花（例如状态回滚导致 23002–23006 某朵变 0，或以后 recv 了 23007）→ 会按单轮 1 次挑下一朵发 1 条（这是设计行为，不是重发）。若想严格只发 1 条，可先在复验前把开关改回 false，验证 `disabled` 零请求。

### 4.3 路线 B（若路线 A 证明“必须刚 recv”，或要验证真实弹窗路径）

1. 先读上一步状态里 `ledger.flowers` 的 23007：
   - `status=1`（很可能，12-07 已成熟）：只需 1 条 `gs.cultivate.recv {flowerId:23007}`（不需草木灰、不需等待；主线 42 顺带 6/7→7/7）。recv 成功后 23007 应变为 `status=2, isRecvShareRwd=0`（下一次同步可见）。
   - `status=0`：需先补 1 个草木灰（1410；材料商店本轮售罄，可免费刷新或等 19:34 刷新）→ `gs.cultivate.cultivate {flowerId:23007}` → 等 390 秒（6 分 30 秒）→ `gs.cultivate.recv {flowerId:23007}`。
2. 打开开关 once：候选会包含 23007（若 23001 仍可领且未尝试，会先选 23001；要专测 23007 且 23001 可领时，注意顺序）。发 `gs.usr.share {shareId:7, ext:{opType:1, id:23007}}`，预期紫罗兰精华(22007)×1 + 元宝×5 + 金币×1000，`isRecvShareRwd` 0→1。
3. 再跑一次验证不重发。

### 4.4 请求预算与资源

- 路线 A：**1 条** `gs.usr.share`（默认关那轮 0 条；复验轮 0 条，除非还有别的候选）。
- 路线 B：`gs.cultivate.recv` **1 条**（若 23007 status=1）+ `gs.usr.share` **1 条**；若 23007 status=0 则另需 1 个草木灰（1410）与 6.5 分钟等待。
- 资源收益：每成功一朵 = 该花精华×1 + 元宝×5 + 金币×1000；9905 当前至少 23001（历史可领）可试。
- 本模块不发 `gs.cultivate.recv`、不发 `gs.cultivate.cultivate`；这些一次性动作由主线按需执行。

### 4.5 实机通过后的收尾

1. 重新读同步确认 `isRecvShareRwd=1`；确认后续 once 零请求；确认状态段 `lastRound` 记录正确。
2. 把 `CULTIVATION_SHARE_REAL_MACHINE_VERIFIED` 改 `true`；按用户/lead 决策决定是否把默认值改 `true`（两处 defaults + normalize/merge `!== false` + 一次性迁移标记；`setting-availability` 注释同步）。
3. 复原开关设置（删掉临时 `claimCultivationShareReward` 或保持与用户决策一致）；保留状态文件作为“已尝试”凭证；恢复 `once`/loop 由主线控制。
4. 主线把 3 个新文件加入 `package-green.mjs` 的 WORK_FILES；更新 acceptance/notes。

## 5. 风险与待定

- **风控/封号风险**：直接发 `gs.usr.share` 绕过平台分享/广告 SDK，违反平台规则与用户协议（与既有 9 个入口同类风险）；仅自有测试号、低频、默认关。
- **历史补领是否被服务端接受**未证实：若被静默忽略，本实现会记 `awarded=false` 并永久排除该花、冷却 30 分钟；不会反复重试。
- **状态文档依赖运行中的设置**：`readProfileAutomationSettings()` 读 `PROFILE_SETTINGS_PATH`；直接改 JSON 后下一轮生效，无需重启；控制台进程则需重启识别新键。
- **9905 当前真实 `isRecvShareRwd`/`status`** 未知（只有 12-09 快照）；路线与预算以实机首轮读数为准。
- **93001/23007 状态**：12-09 为 status=1，但当前状态文档不展示 status；若已回退为 0，需要草木灰。
- 本模块只覆盖 `c_share[7]` 分享奖励，不包含培育自动化（`gs.cultivate.cultivate/recv`）。
- 未跑全量回归；未实机（按分工由主线执行）。

## 6. 文件清单

新增：
- `work/cultivation-share-state.mjs`
- `work/cultivation-share-reward.mjs`
- `work/cultivation-share-reward.test.mjs`
- `docs/specs/2026-12-21-cultivation-share/plan.md`（本文件）
- `docs/specs/2026-12-21-cultivation-share/notes.md`

修改：
- `work/inspect-garden-dryrun.mjs`（import + 1 处周期调用）
- `work/garden-share-reward-line.mjs`（新增 `maybeCultivationShareRewardAction`）
- `work/automation-state.mjs`（新增 `cultivationShareReward: null`）
- `work/status-document-store.mjs`（新增 `cultivationShareReward` 状态段）
- `work/automation-settings-defaults.mjs`、`work/automation-settings-normalize.mjs`、`work/automation-settings-readers.mjs`
- `work/system/profile-settings-defaults.mjs`、`work/system/profile-settings-merge.mjs`、`work/system/setting-availability.mjs`

未改：`AGENTS.md`、`work/automation-game-contract.mjs`、`work/experience-settlement.mjs`。

主线收尾（2026-12-21 18:10）：`work/system/package-green.mjs` 的 WORK_FILES 已追加两个生产模块（`cultivation-share-state.mjs`、`cultivation-share-reward.mjs`；测试文件不进绿色包）；已按实机结果把默认值改为开、`CULTIVATION_SHARE_REAL_MACHINE_VERIFIED` 改为 true，并同步更新了本模块的测试断言。

## 7. 实机验证记录（主线，2026-12-21 18:01–18:07）

- 18:01 第 1 轮 once（当时默认仍为关，测试号设置文件原样）：`cultivationShareRewardSkip` reason=disabled、candidates=1；0 条 share(7) 请求。状态读到实时账本：23001 可领（status=2、isRecvShareRwd=0），23002–23006 已领，23007 status=1（成熟待 recv、isRecvShareRwd=0），其余未培育。
- 随后把默认值改为开（两处默认值、normalize/merge 改为 `!== false`），测试号设置文件仍不写显式键（用缺省值验证）；为避免控制台旧进程不识别新设置键，没有改设置文件，而是让新 worker 直接加载新默认值。
- 18:06 第 2 轮 once：`cultivationShareRewardClaimPlan` 发出 1 条 `gs.usr.share {shareId:7, ext:{opType:1, id:23001}}`；`cultivationShareRewardClaimResult` 为 `awarded=true`、`responseKeys=["$usrTot","taskTot","shareTot","cultivateTot","statisticsTot"]`；随后同步中 `isRecvShareRwd` 变为 1、服务端 `shareTot` 记录增加。
- 18:07 第 3 轮 once：新 worker 同步后 23001 已为已领（claimed 6、eligible 0）；`cultivationShareRewardSkip` reason=no-candidates，0 条 share(7) 请求，确认不重复领取。
- 结论：服务端接受对历史已培育、非刚 recv 的花补领分享奖励；默认开启后 1 条请求领到，后续不再发。23007 仍待 `gs.cultivate.recv`（本次未调用，不在本模块范围）。
- 请求预算实际使用：默认关 0 条 + 开启后 1 条 share(7)，共 1 条；复验 0 条。