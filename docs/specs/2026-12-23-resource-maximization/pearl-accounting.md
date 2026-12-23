# 珍珠到账对账：240 计数、总余额变化与差额归因

- 日期：2026-12-24（Asia/Shanghai）
- 任务：`tree-4d8edd577e4b1db5` / `task-146`（只读核查）
- 状态：**只读核查完成；未发游戏请求、未连接控制台、未改代码或设置、未提交；对账结论不能当作实机回包验证**
- 脱敏：只写字段名、计数和测试号的珍珠总量；不写账号编号、他人 UID、昵称、token、cookie 或本机路径。

## 1. 结论摘要

1. **「7900→8180＝+280」不是同一轮的开始到结束变化，不能直接拿 280 去减 240。** 最新一份持久化轮次测量显示，2026-12-24 06:10:20 这一轮是 **7700→8180＝+480**；再上一轮 04:06 是 **7500→7900＝+400**。所以跨两次本地快照的 +280 实际拆成：`(7700−7900)＋(8180−7700)＝−200＋480＝＋280`。
2. **「`pearlReceivedCount=240`」不是从 `recvOneKey` 回包里读出的到账金额，而是请求发出前按本地状态公式算出的「可领取数」。** 回包成功后被合并进本地状态，但日志没有保存或解析回包里的实际奖励数值。
3. **本机没有保存这次 `recvOneKey` 的原始回包，因此不能直接回答「240 和另外 40 如何构成」。** 最新请求记录只有 4 条请求和成功/耗时；日志、请求队列、状态文档均不含原始 `$usrTot.oi.*` 数值。
4. **现有证据不支持存在独立的「另 40」收入。** 更吻合代码与两轮数字的解释是：**本地同步合并把 `$usrTot.oi.bd[1006]`（动作后余额绝对值）和 `$usrTot.oi.bi[1006]`（本次展示增量）都加进了背包，造成每次领取在本地账上多记一份同额奖励。** 若该假设成立：第二轮真实到账约 200（本地却记 +400，轮后真实余额约 7700、本地 7900）；第三轮真实到账约 240（本地却记 +480，本地 8180 多计 240，真实余额约 7940）。**200/240 的原始回包值、7700/7940 的服务端确认余额目前都是推断，不是已看到原文的事实。**
5. **记账口径：** 目前可核验的只是「请求成功、领取前预测 240、本地账面 8180、本地轮差 +480」。不能把 +280、+480 或推断的 +240 直接记为已核验净收益；最保守口径记 **0**，把 **240** 列为「预期到账、待原始回包或独立余额确认」。若后续只读同步确认余额为 7940，则本轮可确认收益为 240（7700→7940），同时应把上一轮本地多计的 200 和本轮多计的 240 作为账务高估修正。

## 2. 最新状态与日志证据（本地仪器口径）

脱敏来源：`runtime/status/<测试号>/garden-status.json`（mtime 2026-12-24 06:10:20.875 +08，`updatedAt` 06:10:20）、最新日志 `runtime/logs/<测试号>/…061008.log`、`runtime/system/loop-measurements/<测试号>.json`。

### 2.1 最新状态

| 字段 | 值 | 说明 |
| --- | --- | --- |
| `resources.pearlCount` | 8180 | 本地状态合并后的珍珠总量 |
| `summary.autoOnly` | `pearl` | 珍珠单功能轮 |
| `summary.pearlActionCount` | 1 | 一次珍珠动作 |
| `summary.pearlReceivedCount` | 240 | 来自请求前 `canRecvNum`，见 §3.1 |
| `summary.pearlHireCount` / `pearlDailyFreeCount` | 0 / 0 | 无雇佣、无每日免费动作 |
| `summary.cycleErrorCount` | 0 | 摘要无周期错误 |
| `pearl.hireItemCount` | 80 | 雇佣书数量，最新快照仍为 80 |
| `pearl.canRecvNum` | 0 | 请求后本地预测可领数归零 |
| `pearl.freePlaceIds` / 空闲坑位 | `[1]` / 1 个 | 本地快照只有一个空闲坑位 |
| `pearl.canRecvDailyFree` | false | 无每日免费可领标记 |

### 2.2 最新一轮实际请求（来自状态内请求队列）

- 限额：`minIntervalMs=3000`、`maxRequestsPerCycle=8`；本轮 `cycleSentCount=4`、`totalSentCount=4`、`cycleIfacesCount=4`。
- 4 条记录均为 `ok=true`，接口依次为：`gs.usr.lazySync`、`gs.usrLand.refresh`、`gs.usr.lazySync`、`gs.pearlPlace.recvOneKey`。
- **本轮没有** `gs.pearl.getRecommendList`、`gs.pearl.getHireStateByUids`、`gs.pearlPlace.hire`、`gs.pearl.recvDailyFree` 或其它业务请求。
- 日志确认：`pearlRecvOneKey` 明细为 `cycle=1`、`iface=gs.pearlPlace.recvOneKey`、`receivedCount=240`、`dsName=G.ISyncData`、`err=null`；随后 `pearlRecvOnlyStop` 为 `stage=recv-only`、`canRecvNumAfter=0`、`err=null`；汇总 `pearlReceivedCount=240`、`pearlHireCount=0`、`pearlDailyFreeCount=0`。
- 这些证据能证明「本轮只有一次领取请求且成功、本地预测值 240、本地状态被更新到 8180」，**不能证明服务端实际记入 240、480 或任何具体数**。请求队列 `lastRecords` 每条只有 `iface/startedAtMs/durationMs/ok` 四个字段（`work/request-queue.mjs:96-104`），没有回包正文。

### 2.3 连续轮次的本地快照（关键反证：轮初不是 7900）

来源：`runtime/system/loop-measurements/<测试号>.json` 的 `recentRounds`，最后四项（Asia/Shanghai）：

| 轮起始—结束 | 开始珍珠 | 结束珍珠 | 本地 `net.pearl` | 对应日志领取计数与动作 |
| --- | ---: | ---: | ---: | --- |
| 02:02:56—02:03:09 | 7500 | 7500 | 0 | 第一轮雇佣；当轮无 `recvOneKey`（历史进度记录 `pearlReceivedCount=0`） |
| 04:05:58—04:06:07 | 7500 | 7900 | +400 | `pearlRecvOneKey.receivedCount=200`；摘要动作数 2、雇佣 1（含计划外续雇） |
| 06:10:20—06:10:20 | **7700** | **8180** | **+480** | `pearlRecvOneKey.receivedCount=240`；摘要动作数 1、雇佣 0 |

同一份最新 `garden-status.json.measurements.lastRound` 也记录 `start.pearl=7700`、`end.pearl=8180`、`net.pearl=480`。它自己的 `note` 明确写着：本轮净变化包含本轮全部来源，不归因到某个具体动作。

因此：

- 06:10 这一轮本地仪器记录的轮差是 **+480**，不是 +280；+280 是「上一轮本地结束值 7900」减「本轮本地结束值 8180」的跨轮比较。
- 上一轮结束到这一轮开始，同一本地账本从 7900 变回 7700（−200）。04:06 之后到 06:10 之间没有新的自动化运行日志或本地请求记录；这 −200 不是珍珠领取动作本身，也不能仅凭本地文件认定是真实消费。
- 两轮本地涨幅都恰好是日志预测值的 2 倍：200→400、240→480。这不是小误差，而是指向系统性重复记账。

## 3. 240 是什么、480/280 又是什么

### 3.1 `pearlReceivedCount=240` 的来源：请求前预测，不是回包解析

代码证据（只读）：

- `work/garden-pearl-line.mjs:84-118`（`autoHandlePearlRecvOnly`）：先取 `const beforeCanRecvNum = status.canRecvNum`，随后才 `requestSync(..., PEARL_IFACES.recvOneKey, {}, ...)`；合并回包后日志与返回值均直接使用 `beforeCanRecvNum` 作为 `receivedCount`，没有读取回包中的奖励字段。动作文字「已收取 240 珍珠」只是用该预测值拼出的文案。
- `work/pearl-state.mjs:224-239`（`calcCanRecvNum`）用坑位状态 `laborEndTime/everyMakeNum/recvCnt/surplusRecvNum` 与静态配置 `hireTime/gatherCd` 计算可领取数；`:380` 对所有坑位的 `canRecvNum` 求和。最新静态配置读数为 `hireTimeSeconds=7200`、`gatherCdSeconds=180`、`manyNum=100`、`hireItemId=1003`。
- 官方客户端也使用同类本地公式显示可领量，但点击领取成功后，客户端动画数优先取 `$usrTot.oi.bi[1006]`，取不到才退回 `$$canRecvNum`（`work/game-pkg-latest/tar/game.js:114` `_tap_btn_recvPearl`）。这进一步说明**预测值不能替代回包实收值**。

因此 240 的准确含义是：**06:10 同步状态下，本地模型预测当前可领 240 珍珠**。它与实际到账可能相等（实验假设正是如此），但不是原始回包已证实的 240。

### 3.2 原始回包本来应看哪些字段

客户端同步类型定义（`work/game-pkg-latest/tar/game.js:149`，`mo.DS.setSingle`）：

- `G.ISyncData` → `$usrTot: G.IUsrTot`、顶层 `oi: G.IOutIn`、`pearlTot: G.IPearlTot`。
- `G.IUsrTot` 包含 `data: G.IUsr`、`oi: G.IOutIn`、`itemAddChg: G.IItemAddChg`。
- `G.IOutIn` 包含 `bi`、`bo`、`bd` 三个 `{[itemId]: number}` 映射。
- `G.IUsr` 的 `bag` 存背包绝对数量；工具的资源映射里珍珠是 `itemId=1006`，状态余额直接取 `$usrTot.data.bag[1006]`（`work/garden-state-shared.mjs:70`、`work/garden-state-items.mjs:178-193`）。

**原始回包里最关键的核对字段应是：**

1. `$usrTot.oi.bi[1006]`（解码后；编码包内对应 `oi.bi` 的第 0 号压缩键）：官方客户端的「领取动画/获得明细数量」，最接近服务端本次实际新增珍珠数。
2. `$usrTot.oi.bd[1006]`：官方客户端用它作为 `bd` 绝对值更新背包（`_updateBag(s.bd)`），是本次动作后的权威余额候选。
3. `$usrTot.data.bag[1006]`：若回包带完整/更新后的 `IUsr.bag`，这里也可直接看余额。
4. `$usrTot.itemAddChg.itemMap[1006]` / `itemAddRcdList`：另一条物品增减明细；其与 `oi.bi` 的重复计数已有测试防护，但与 `oi.bd` 的组合没有。

**但本机没有这些原始值。** 自动化只保留：请求队列元数据（接口/成功/耗时）、业务日志中的派生计数和合并后的状态文档。`work/game-protocol-gateway.mjs:19-27,95-112` 中 `requestSync` 把清洗后的值交给调用方合并，没有落盘原始响应；最新日志也不含 `$usrTot` 或 `oi` 明细。因此不能从本机文件直接读出 `bi[1006]` 是 240 还是 480、`bd[1006]` 是 7940 还是 8180。

### 3.3 为什么「+40」不可靠；以及高置信度的重复记账候选

按错误口径（7900→8180＝+280）减去预测 240，会剩下 40；但上节已证明 7900 不是本轮的轮初值。按本轮仪器：7700→8180＝+480，差额反而是 240。两种口径没有共同产生一个稳定「40」。

代码审查发现一个直接对应「每次多记一份奖励」的缺口：

1. 官方客户端处理 `$usrTot.oi`：仅把 `s.bd` 通过 `_updateBag(s.bd)` 写入背包；`bi`/`bo` 只合并为物品变化事件，`bi` 另发 `ON_ITEM_ADD`/获得动画，不再往背包余额上加（`work/game-pkg-latest/tar/game.js:149` 中 `updateTot` 内 `var s=r.oi…` 段）。也就是说客户端语义是：**`bd`=动作后绝对值，`bi`=本次增加展示量，二者不能同时相加。**
2. 本工具的合并：`work/garden-state.mjs:33-35,66-68` 调用 `mergeUsrTot` 与 `mergePearlTot`；`mergePearlTot` 只合并 `pearlTot` 的坑位/雇佣/推荐状态，不改珍珠余额。余额来自 `mergeUsrTot`（`work/garden-state-merge-base.mjs:14-43`）：先应用 `data.bag` 绝对值，再应用 `itemAddChg` 增量，然后应用 `oi.bd` 绝对值，最后把 `oi.bi`/`oi.bo` 当增量应用。
3. `applyDeltaUserItem`（`work/garden-state-items.mjs:103-125`）只在增量来源是 `itemAddChg` 时拿到 `updateBag`（`data.bag/itemMap`），并检查「绝对值是否已经包含此次增量」；对 `oi.bd` 不传入该保护。当回包仅用 `$usrTot.oi.bd` 携带新余额、同时用 `$usrTot.oi.bi` 携带展示增量时，`oi.bd` 已把余额设为 7940，`oi.bi=240` 又加到 8180。
4. `getUsrMergeUpdate`（`work/garden-state-items.mjs:68-76`）会同时收拢根级与 `$usrTot` 内部的 `oi`；本案例只需 `$usrTot.oi` 同时含 `bd` 与 `bi` 即可触发。

### 3.4 离线纯内存复算（合成输入，不代表已看到真实 raw）

未发请求、未改文件，只用 `mergeGameSync` 与 `getGardenResourceStatus` 做合成对象复算：

| 合成输入（仅珍珠 1006） | 合并起点→本地珍珠余额 | 本地涨幅 | 对应实机数字 |
| --- | --- | ---: | --- |
| `$usrTot.oi={bd:{1006:7940},bi:{1006:240}}` | 7700→8180 | +480 | 精确命中 06:10 本轮起末值与两倍预测数 |
| `$usrTot.oi={bd:{1006:7700},bi:{1006:200}}` | 7500→7900 | +400 | 精确命中 04:06 上一轮起末值与两倍预测数 |
| `$usrTot.data.bag[1006]=7940` 且 `oi.bi[1006]=240` | 7700→7940 | +240 | 说明若绝对值走 `data.bag`，现有去重可避免重复；缺口特定于 `oi.bd + oi.bi` |

若这两轮真实回包分别含 `bd=7940/bi=240` 与 `bd=7700/bi=200`：

- 04:06 后服务端真实余额约 7700，本地错误记为 7900（多 200）；
- 06:10 启动先从服务端重新同步，所以轮初被校正回 7700（相对旧本地账 −200）；
- 06:10 领取后服务端真实余额约 7940，本地错误记为 8180（多计 240）；
- 于是本地账表看起来是 7900→8180＝+280，真实可归因的 06:10 领取收益应为 240；另外的 +240 是本轮合并虚增，-200 是上一轮虚增的启动校正。**所谓「另 40」并不存在。**

**证据强度分级：**

- **已直接观察（本地）**：06:10 轮初 7700、轮末 8180、轮差 +480；04:06 轮初 7500、轮末 7900、轮差 +400；两轮预测值 200/240；本轮仅 4 条请求且领取成功；合并代码确实会把同一物品的 `oi.bd` 绝对值后再加 `oi.bi` 增量；官方客户端只把 `bd` 写入余额。
- **强推断、待验证**：真实服务端回包同时带 `oi.bd[1006]` 与 `oi.bi[1006]`；两轮真实到账为 200/240；04:06 后真实余额 7700、06:10 后约 7940；本地 7900 和 8180 都是高估值。
- **仍未知**：回包各 raw 字段确切数值；是否存在服务器额外补偿、累计、每日或活动加成；04:06—06:10 之间是否有自动化之外的客户端/人工操作影响余额。本机没有证据支持额外收入，但原始回包缺失使这些无法用本地文件排除。

### 3.5 现有测试为何没有拦住

- `work/garden-state.test.mjs:120-148` 覆盖 `itemAddChg` 与 `oi.bi` 同时出现只加一次；`:150-178` 覆盖 `itemAddChg` 与 `oi.bo`；`:322-345` 单独覆盖 `oi.bd` 是绝对值。
- 只读检查所有 `*.test.mjs`：唯一同时含 `bd` 与 `bi` 字面量的用例是 `garden-state.test.mjs:347-393`，它测的是经验展示字段，不是同一背包物品的绝对值+展示增量。**没有**「同一 `itemId` 同时出现在 `oi.bd` 与 `oi.bi` 时余额只应取一次」的回归断言。
- 本次任务仅只读核查，未修改业务代码或测试。

## 4. 账务处理建议

1. **不要把 +280 或 +480 计为净收益。** +280 混合了两个本地账本时点；+480 是未经原始回包核实的本地合并差。
2. **240 暂记「待核验预期到账」而不是已核验收益。** 它是请求前本地预测，且两轮本地差值均为其 2 倍；在 `oi.bd/oi.bi` 双计假设下，官方回包实际奖励数很可能就是 240，但仍需服务端证据确认。
3. **最保守的当前已核验净收益为 0。** 待只读同步或原始回包数值确认后，再把确认金额（预期 240）入账，并把本地状态高估部分单列为「账务误差/待修正」，不要混入收入。
4. **若修复，优先“只信绝对值，展示增量不入余额”。** 在合并层对同一 `itemId` 已由 `oi.bd` 覆盖时忽略 `oi.bi/bo` 余额累加（或按官方客户端语义，`bi` 只做展示/日志）；补一条最小回归：起点 7700、`oi.bd[1006]=7940`、`oi.bi[1006]=240` 时期望余额 7940 而非 8180。修复属后续独立实现任务，本次未做。

## 5. 是否需要最小实机验证

**需要，但分两级，先做不产生任何收益、最保守的一步：**

1. **优先：只读启动同步对账（不领珍珠）。** 先备份本轮 `runtime` 证据，再在确认 `canRecvNum=0`/不会发 `recvOneKey` 的前提下做一次只启动到同步即停的受控测试，请求预算不超过现有同类启动路径（06:10 同类轮 4 条中包含 1 次领取，故不领取预期为 3 条游戏业务请求，建议事前约定上限 ≤4）。只看新启动后的权威余额：若为 **7940**，即证实最新本地 8180 多计 240、06:10 真实本轮收益为 240、上一轮本地同样多计；若为 **8180**，则两个假设都需改看原始回包，真实本轮涨幅可能确为 480；若为其它值，先停下核对。
2. **确需时：下一次符合条件领取时抓取“仅数值”的原始字段诊断。** 当前坑位空闲且 `canRecvNum=0`，要再次领取需另有新的可领状态（可能涉及雇佣或等待，须另立预算/授权，不在本次任务内）。届时只记录 `beforeCanRecvNum` 及回包 `$usrTot.oi.bd[1006]`、`$usrTot.oi.bi[1006]`、`$usrTot.data.bag[1006]`、`$usrTot.itemAddChg` 是否含 1006/数值，不保存或输出整包、不输出任何账号/玩家标识；请求预算仍不超过 1 次 `recvOneKey` 加启动同步。该步才能把「回包原始字段构成」从推断变为实证。
3. 在做第 1 步前请保留当前 `runtime/status/<测试号>`、最新日志与 `runtime/system/loop-measurements/<测试号>.json` 的受控备份；下一次启动会覆盖状态和轮次视图。备份与实机验证均由有权限的后续流程执行，本子代理未做任何复制或请求。

## 6. 边界与事故披露

- 本次只读访问了仓库内代码、文档及本地运行时状态/日志的脱敏摘要；未连接控制台、未发任何游戏请求、未改账号设置、未提交 Git。
- **隐私事故如实记录**：核查中一次脚本报错，其 Node 错误栈回显了含原始账号目录名及本机用户名的绝对路径。该值只出现在本代理的一次工具报错输出中，未写入本文件或代码，此处不复述；后续路径输出已改为脱敏标签。是否另立清理/记录任务由 lead 决定。
- 除本文件 `docs/specs/2026-12-23-resource-maximization/pearl-accounting.md` 外，本代理未创建或修改任何文件。
