# AUTO_ONLY=collection-scan 花艺三线达档奖励只读扫描进度

- 日期：2026-12-25
- 任务：树 `tree-4d8edd577e4b1db5` / `task-233`（collection-scan-impl）
- 性质：**只读扫描实现 + 测试 + 本文档；未领取、未改领取逻辑/奖励/默认值；未实机、未连账号、未调 once、未启停控制台、未读写真实 runtime 状态或设置、未提交 Git、未建分支/worktree。**
- 依据：`docs/specs/2026-12-23-resource-maximization/resource-atlas.md` E1/E2/E3；`work/collection-{config,status,state,line}.mjs` 与既有测试；`work/roadgrow-scan.mjs` 及 `work/inspect-garden-cycle.auto-only-roadgrow-scan.test.mjs` 的只读扫描门做法。

## 0. 结论

- 新增精确模式 `AUTO_ONLY=collection-scan`（仅 `ACTION=auto-loop` + `MAX_CYCLES=1` 的 once 语义，与 `roadgrow-scan` 一致）；其它值/非 once 在登录前拒绝，未支持的 `AUTO_ONLY`（含拼错/前后空格）继续在启动前拒绝。
- 该模式只复用一次登录（`openGameWsSession` / `gs.index.login`）回包；**登录后业务请求 0、只读同步 0、`recv` 0**，不调用 `runGardenCycle`、`claimCollectionTiersOnce`、`requestSync`、`rawRequest`，不写任何状态文件。
- 只在登录回包里读 `collectRwdTot.rwdMap`（兼容既有 `$collectRwdTot.rwdMap` 兜底）；仅信任 collect 根，裸顶层 `rwdMap` 不当作账本，避免伪报 `known`。缺账本或结构非法 → `known=false`，可领计数/门槛用 `null`，绝不把缺失账本当 0 可领。
- 对默认三线 type 11/12/13 输出每个账本的 `known/lvl/exp/recvIdsCount/claimedIdCount/eligiblePendingCount/eligiblePendingIds/eligiblePendingTruncated/nextThresholdExp/missingExp`；type 14/15/16 只报告 `type14Present/type15Present/type16Present`，**不纳入可领判定、不扩 `DEFAULT_COLLECTION_TYPES`**。
- **本次未实机**：测试号真实 `collectRwdTot.rwdMap` 是否含 11/12/13、各线 `lvl/exp/recvIds` 与真实可领档位数量仍未知，不能标成“已实机验证”。

## 1. 修改文件与关键位置

- `work/collection-scan.mjs`（新文件，186 行）：纯函数模块，无模块级可变状态、无请求代码。`COLLECTION_SCAN_AUTO_ONLY/EXTRA_TYPES/MAX_ELIGIBLE_IDS`（L21-23）；`buildCollectionScanReport`（L74-175）；`runCollectionOnlyScan`（L177-185，只打印并返回摘要）。
- `work/automation-settings-readers.mjs`：`assertAutoOnlyValueKnown` 白名单加入 `collection-scan`（L272/281/283）；新增 `resolveCollectionScanAutoLoop`（L559-587，非 once 抛 `AUTO_ONLY_COLLECTION_SCAN_UNSAFE`）；`assertRegularGardenCycleAllowed` 新增常规轮禁止分支（L781-787，`AUTO_ONLY_COLLECTION_SCAN_REGULAR_CYCLE_FORBIDDEN`）。
- `work/inspect-garden-dryrun.mjs`：引入 `runCollectionOnlyScan`（L75）；`runCollectionScanAutoLoop` 路由函数（L1029-1042）；`mainInternal` 启动即解析 `collectionScanRoute`（L2826，确保非 once 在登录前拒绝）；登录后、任何业务请求前进入扫描分支并在 `finally` 关闭 WS 后返回（L3018-3029）；导出 `resolveCollectionScanAutoLoop`/`runCollectionScanAutoLoop`（L3429 附近/L3457）。
- `work/system/package-green.mjs`：`WORK_FILES` 登记 `collection-scan.mjs`（L90）。
- `work/collection-scan.test.mjs`（新文件，10 个纯函数用例）：已知账本边界、缺账本、部分缺账本、非法结构、非法 lvl/字符串 exp、缺配置/无配置、`$collectRwdTot` 与裸顶层 `rwdMap` 取舍、日志返回与脱敏。
- `work/inspect-garden-cycle.auto-only-collection-scan.test.mjs`（新文件，6 个集成风格用例）：解析器/白名单/常规轮拒绝、登录前非 once 拒绝与路由门拒绝、直接路由零请求与白名单输出/不泄露原始字段、缺/坏账本保守输出、源码顺序断言、默认值/打包/契约/经验归类不变。

## 2. 输出字段（白名单，无原始对象/路径/profileId/token）

- 顶层标量：`step='collectionOnlyScan'`、`autoOnly='collection-scan'`、`scanOnly=true`、`phase`（`scan-observed`/`scan-blocked`）、`reasons`（白名单原因码）、`syncValid`、`collectRwdTotPresent`、`rwdMapPresent`、`ledgerSource`（仅 `collectRwdTot.rwdMap`/`$collectRwdTot.rwdMap`/`null`）、`configAvailable`、`knownTypeCount`、`allTypesKnown`、`totalEligiblePendingCount`。
- 请求计数：`loginRequestCount=1`、`readonlySyncRequestCount=0`、`businessRequestCount=0`、`recvRequestCount=0`、`requestAttempted=false`。
- 结构计数：`rwdMapKeys`（仅非负安全整数 key，升序）、`rwdMapKeyCount`、`rwdMapNonNumericKeyCount`（只计数不输出 key 名）、`type14Present`、`type15Present`、`type16Present`、`configuredTypes=[11,12,13]`。
- `types[]`（固定 11/12/13 三项）：`type`、`known`、`lvl`、`exp`、`recvIdsCount`（原始数组长度）、`claimedIdCount`（既有 `getCollectionLedger` 解析出的数字 id 数）、`tierConfigAvailable`、`eligiblePendingCount`、`eligiblePendingIds`（依据既有 `isTierClaimable`，上限 256 个，实际配置每线 ≤52 档）、`eligiblePendingTruncated`、`nextThresholdExp`（未领且 `exp>当前exp` 的最近档门槛，无则 null）、`missingExp`（`nextThresholdExp-exp`，无则 null）。
- 未知语义：`known=false` 时 `lvl/exp/recvIdsCount/claimedIdCount/eligiblePendingCount/nextThresholdExp/missingExp` 均为 `null`、`eligiblePendingIds=[]`；任一默认线未知（或任一线档位配置不可用）时 `totalEligiblePendingCount=null`，不给部分合计。

## 3. 请求预算与禁止项（设计口径；本次未实机）

- 实际请求预算：仅登录 1 次（既有登录握手，含 `gs.index.login` 回包）；只读同步 0；业务请求 0；`gs.collectRwd.recv` 0。
- 缺账本不触发任何兜底同步读取：直接 `known=false` 输出供后续判断，不会自动扩到启动读请求或领取请求。
- 路由进入前不读/写业务状态；`runCollectionOnlyScan` 只做纯计算 + 单条 console JSON 日志 + 返回同一摘要对象。
- 不修改 `collection-line/state/status/config` 的领取逻辑、奖励配置、默认值；不修改 `profile-store`/开关默认值。

## 4. TDD 与验证记录

- 先红：`bin\node\node.exe --test work/collection-scan.test.mjs work/inspect-garden-cycle.auto-only-collection-scan.test.mjs` → `tests 2 / pass 0 / fail 2`（`work/collection-scan.mjs` 不存在；`automation-settings-readers.mjs` 无 `resolveCollectionScanAutoLoop` 导出）。
- 实现后首次运行：`tests 16 / pass 15 / fail 1`（纯用例“id-0 边界”误把部分已知合计断言为 2；按“其它两线未知则合计未知”修正为 `null`，并保留 `row.eligiblePendingCount=2` 断言）。
- 新用例最终：`tests 16 / pass 16 / fail 0`（`work/collection-scan.test.mjs` 10 + `work/inspect-garden-cycle.auto-only-collection-scan.test.mjs` 6）。
- 聚焦回归：`work/collection-state.test.mjs`、`work/collection-line.test.mjs`、`work/inspect-garden-cycle.auto-only-roadgrow-scan.test.mjs`、`work/inspect-garden-cycle.auto-only-month-flower.test.mjs`、`work/inspect-garden-cycle.auto-only-benefit-box.test.mjs`、`work/automation-game-contract.test.mjs`、`work/experience-settlement.threshold.test.mjs`、`work/system-check-script.test.mjs` → `tests 85 / pass 85 / fail 0`。
- `bin\node\node.exe --check` 检查 4 个改动/新模块 + 2 个新测试文件 → 全部通过。
- `bin\node\node.exe tools\typecheck.mjs` → 致命 0（基线 0，忽略非致命 3441 条与 6 条查询串误报），exit 0。
- `bin\node\node.exe tools\check-all.mjs` → 720 文件语法检查通过 + 类型门禁通过，exit 0。
- `git diff --check` → 无输出/无空白告警（`package-green.mjs` 新行用 LF 插入，未改既有行）。
- 未运行全量测试；未连接账号；未实机验证。

## 5. 待验证/风险

- 测试号真实登录回包中 `collectRwdTot` 的键名（数字/字符串）、`rwdMap` 是否含 14/15/16、三线真实 `lvl/exp/recvIds` 均未读；受控实机跑 `AUTO_ONLY=collection-scan ACTION=auto-loop MAX_CYCLES=1` 一次即可拿到白名单计数。
- 若实机输出 `collectRwdTotPresent=false` 或 `rwdMapPresent=false`，只能说明登录回包形状与假设不符；应先核对回包结构字段，不得据此发 `recv` 或自动补读业务同步。
- `missingExp/nextThresholdExp` 只是“未领且门槛高于当前 exp 的最近档”的结构提示，不代表奖励价值或领取请求计划。
- 14/15/16 是否可领尚未判定；本模式只报出现与否，后续是否扩展默认类型需另行取证与批准。

## 6. 提交建议（未执行）

- `feat(collection): add read-only AUTO_ONLY=collection-scan mode`

## 7. lead 复核、全量回归与受控实机只读结果（2026-12-25）

- **提交与门禁**：lead 复核并提交 `f644dd4`。亲自复跑扫描纯函数+路由集成+既有 roadgrow-scan：新用例 16/16、该组合全部通过；`tools/check-all.mjs` 退出 0（720 文件、类型致命 0/基线 0）；`git diff --check` 通过。全量回归（313 测试文件、排除巨型集成测试）：**2646 tests / 2621 pass / 25 fail / 0 cancelled / 0 skipped**；较福利宝箱接入后 2630/2606/24 多 16 条测试且全通过，25 条失败名集合与原始基线完全一致，无新增失败（此前偶发通过的 1 条既有 `system API supports selected-profile bulk start and stop with multi-account runtime shape` 本次又红，属既有红）。
- **实机方式**：测试号基础控制台（仅两个 `HANDLE=0`、两号 stopped）重启加载 `f644dd4`，只加 `AUTO_ONLY=collection-scan`、`ACTION=auto-loop`、`MAX_CYCLES=1`（间隔设置 3000ms），使用新进程/新 token/当前句柄唯一一次 once。worker 07:07:49→07:07:52、exitCode 0、completed；HTTP 200。未重试、未改账号设置、未写任何业务状态文件。
- **请求核对**：登录 1 次；只读同步 0；业务请求 0；`gs.collectRwd.recv` 0；`requestAttempted=false`。结束时已恢复基础控制台两个 `HANDLE=0`、两号 stopped、主号未动，资源未变（金币 85949、元宝 1315、水滴 638/130、珍珠 7940、花坊币 609、花材 33/28/14 等）。
- **账本扫描白名单结果**：`collectRwdTotPresent=true`、`rwdMapPresent=true`、来源 `collectRwdTot.rwdMap`；rwdMap 数字键 **[11,12,13]**、非数字键 0；type14/15/16 均未出现；配置可得、3 条线 known 均为 true、`totalEligiblePendingCount=0`。type11：lvl 1、exp 8、recvIds 1、可领 0、下一档门槛 10（差 2）；type12：lvl 3、exp 3、recvIds 3、可领 0、下一档门槛 4（差 1）；type13：lvl 0、exp 4、recvIds 0、可领 0、下一档门槛 10（差 6）。可领 id 均为空、无截断。
- **结论**：账本真实可读，但当前三线实际可领档数 **0**，不实现/不运行领取门、不发任何 recv；E1 仅作为未来经验到档后的候补，若要再查先只读扫描，不凭配置上限 7110 元宝预估已得。无新增默认开关/奖励逻辑改动。
