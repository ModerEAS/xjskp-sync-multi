# sign-scan 只读签到账本扫描进度（2026-12-25，task-248）

> 状态：已实现并通过聚焦自动测试；**未实机、未连账号、未提交**。仅实现 `AUTO_ONLY=sign-scan` 只读扫描，不实现/运行领取。

## 1. 背景与口径

- 只读侦察线索（next-free-recon）：只读规范化状态里缺 `signTot`，而默认设置 `claimDailySignReward`/`claimSignGradeReward` 均为 `true`，且 12/24–25 没有领取记录。因此**不能据此断言今天可领或未签**，需要先从登录回包读取真实签到账本。
- 本次只提供只读事实摘要供 lead 决定是否需要隔离领取门；不修改任何默认值，不把缺失账本解释为可领，也不触发任何同步/领取。

## 2. 账本真实位置与字段依据（代码）

- `work/sign-state.mjs` 的 `getSignState(sync)` 按固定顺序读取：`$usrTot.sign` → `usrTot.sign` → `$usrTot.usr.sign` → `usrTot.usr.sign`；命中非空对象后返回其字段路径名。
- 扫描直接复用同文件导出的 `summarizeSignStatus(sync, options)`，不复制第二套签到规则：
  - 计数：`doneCount` + `patches.length`；`signDay = 两者之和 + 1`；`totalSignDays` 在 `signDay === 1`（新周期第 1 天）按客户端口径重置为 0。
  - 今日是否已签：`lTime` 解析为时间后与 `nowMs` 比较本地自然日；`signedToday` 为 `true`/`false`，`lTime` 不可解析时为 `null`。
  - 累计档：`c_sign#-1` 的 `$grade` 阈值与 `gradeRecord` 已领下标；`gradeRecord` 非数组时不可判定。`summarizeSignStatus` 的 `gradeTiers[].received/claimable` 已包含新周期重置语义。
  - 时钟口径沿用 `time-authority`，与既有签到状态机一致。
- 不读取 `signTot`、顶层 `sign` 或 `signTot.*` 等无代码依据字段；单测用顶层 `sign`/`signTot` 诱饵证明不会被误认成账本。
- 复用函数的既有可读取来源：`work/static-config-path.mjs`/`work/sign-config.mjs` 只读解码静态配置；不写任何配置或 runtime 文件。

## 3. 实现概览

### 3.1 新纯函数模块 `work/sign-scan.mjs`

- `buildSignScanReport(syncValue, options)`：纯函数；只调用 `summarizeSignStatus` 并做结构完整性校验；无模块级可变状态、无 `fs` 写入、无任何请求接口。
- `runSignOnlyScan({ syncValue, nowMs, configPath, log })`：调用上面的纯函数，只 `console.log(JSON.stringify(摘要))` 并返回同一对象；不写文件、不写 runtime 状态、不修改 `syncValue`（测试用深冻结对象验证）。
- 只在以下全部成立时 `known=true` / `exists=true`：
  1. `syncValue` 是普通对象；
  2. `summarizeSignStatus` 在既有真实路径找到签到账本且原始值确为普通对象；
  3. `doneCount` 有效（非负有限数字）、`patches` 为数组、`gradeRecord` 为数组且元素为非负整数、`lTime` 可解析从而 `signedToday` 为布尔。
- 缺账本、账本为数组/标量、字段缺失或畸形（`doneCount`/`patches`/`gradeRecord`/`lTime` 任一不完整）：`known=false`、`exists=false`、`signedToday=null`，所有数值计数为 `null`，`phase="scan-blocked"`，`reasons` 给出短码（如 `sign-ledger-missing`、`sign-ledger-invalid`、`done-count-invalid`、`patches-invalid`、`grade-record-invalid`、`l-time-invalid`）。**不默认 0，不默认未签。**
- 配置不可用但账本完整：保留 `known=true`、`signedToday` 与每日计数；`grade*Count`/`pendingActionCount` 为 `null` 并记 `config-unavailable`，不伪造 0 个档位。

### 3.2 输出白名单（仅标量/有限数字/布尔/短状态）

`step="signOnlyScan"`、`autoOnly="sign-scan"`、`scanOnly=true`、`phase`（`scan-observed`/`scan-blocked`）、`reasons`（短码数组）、`syncValid`、`requestAttempted=false`、`loginRequestCount=1`、`readonlySyncRequestCount=0`、`businessRequestCount=0`、`claimRequestCount=0`、`signLedgerPresent`、`ledgerSource`（只可能为 `$usrTot.sign` 等字段路径名或 `null`）、`exists`、`known`、`configAvailable`、`signedToday`（`true`/`false`/`null`）、`doneCount`、`patchCount`、`signDay`、`totalSignDays`、`dailySignPending`、`pendingActionCount`、`gradeThresholdCount`、`gradeClaimedCount`、`gradeUnclaimedCount`、`gradeClaimableCount`。

- 不输出：UID/昵称/账号标识/`profileId`/token/OpenID、配置或 runtime 路径、`syncValue` 原始对象/数组、`gradeRecord` 原始索引列表、`patches` 原值、`lTime` 原时间戳、`sourcePath` 绝对路径、整行日志。
- 累计档只输出阈值/已领/未领/可领**计数**，不输出原始已领下标。

### 3.3 接线（最小改动）

- `work/automation-settings-readers.mjs`：
  - `assertAutoOnlyValueKnown` 白名单加入 `sign-scan`；未知/拼错（如 `sign_scan`、带空格、`SIGN-SCAN`、`sign`）仍抛 `AUTO_ONLY_UNKNOWN`，启动读配置/登录前拒绝。
  - 新增 `resolveSignScanAutoLoop`：仅 `AUTO_ONLY=sign-scan` + `ACTION=auto-loop` + `Number(MAX_CYCLES)=1` 返回启用；`sign-scan` 但非 once 抛 `AUTO_ONLY_SIGN_SCAN_UNSAFE`（带 `reasons`）；其他 `AUTO_ONLY` 值返回未启用。
  - `assertRegularGardenCycleAllowed` 对 `AUTO_ONLY=sign-scan` 抛 `AUTO_ONLY_SIGN_SCAN_REGULAR_CYCLE_FORBIDDEN`，堵住普通整轮回退。
- `work/inspect-garden-dryrun.mjs`：
  - 引入并导出 `resolveSignScanAutoLoop` 与 `runSignScanAutoLoop`；内部 `runSignScanAutoLoop` 再次校验门，未启用抛 `AUTO_ONLY_SIGN_SCAN_GATE_REQUIRED`，仅调用 `runSignOnlyScan({ syncValue, nowMs: Date.now() })`。
  - `mainInternal` 先解析 `signScanRoute`，在 `openGameWsSession`（既有登录）返回后、`collectionScanRoute`/`lazySync`/任何业务请求与状态文档写入之前路由；`try { await runSignScanAutoLoop(...) } finally { ws.close(); } return;`。
  - 复用既有登录链路：整个模式仅这次登录（`loginRequestCount=1`），后续业务请求 0；不进入 `runGardenCycle`。
- `work/system/package-green.mjs`：`WORK_FILES` 在 `collection-scan.mjs` 后插入 `sign-scan.mjs` 一行；该文件原为混合行尾，本次保留原字节，仅新增 LF 行，未整文件转行尾。
- 未改：`work/automation-game-contract.mjs`（无新 iface，无需登记）、`work/experience-settlement*`、`work/sign-line.mjs`、`work/sign-claim.mjs`、`work/sign-state.mjs`、签到 tracker、奖励表、默认值、普通轮行为。

## 4. 请求预算与实机风险

- 计划请求预算：仅既有登录流程 1 次；业务请求 0（领取/补签/祈愿/同步/刷新等全部 0）；写状态 0（不发请求、不写文件/runtime/status）。
- 本次**未实机**：未连账号、未 once、未启停控制台、未读写真实 runtime/设置，符合只读实现任务边界。
- 未实机风险 / 仍缺证据：
  1. 登录回包中签到账本是否稳定出现在 `$usrTot.sign`（或既有回退路径）仅由代码依据与合成 fixture 推断，未用真实登录回包验证；若实机位置不同，本扫描会安全地报 `known=false`/`sign-ledger-missing` 而不会猜值。
  2. `openGameWsSession` 的既有登录串联会做会话包装/字段合并；本次路由读取其返回的 `syncValue`，未实机确认登录回包字段在合并后仍保留该路径。
  3. 既有登录链路自身日志（非本次新增摘要）不在本次白名单控制范围，本次未改动；若要实机采集，应对整个 stdout 另行评审脱敏。
  4. 配置 `c_sign` 缺失时累计档计数为 `null`；实际部署静态配置需实机确认可用。
  5. 本次不提供领取门结论；`signedToday=false`/`gradeClaimableCount>0` 仅是账本事实，是否允许隔离领取必须由 lead 另行决定并单独设计预算/落盘/幂等。

## 5. TDD 与验证记录（2026-12-25）

- 红：先新增 `work/sign-scan.test.mjs`（9 个用例）与 `work/inspect-garden-cycle.auto-only-sign-scan.test.mjs`（5 个用例），执行 `node --test` 两个文件时因 `work/sign-scan.mjs` 尚不存在而两文件均失败（0 pass / 2 file fail），确认测试先红。
- 绿：实现后重跑两文件：`sign-scan.test.mjs` 9/9 通过；`inspect-garden-cycle.auto-only-sign-scan.test.mjs` 5/5 通过。
- 相邻回归（共 98 项通过）：`sign-scan.test.mjs`、`inspect-garden-cycle.auto-only-sign-scan.test.mjs`、`collection-scan.test.mjs`、`inspect-garden-cycle.auto-only-collection-scan.test.mjs`、`sign-state.test.mjs`、`sign-claim.test.mjs`、`sign-line.test.mjs`、`sign-config.test.mjs`（`node --test` 合计 tests 98 / pass 98 / fail 0）。
- 另跑 `inspect-garden-cycle.auto-only-roadgrow-scan.test.mjs`：9/9 通过。
- 语法：对改动的 6 个 `.mjs` 运行 `node --check`，全部通过（exit 0）。
- 类型门禁：`node tools/typecheck.mjs` 通过（致命 0 处 / 基线 0）。
- 总门禁：`node tools/check-all.mjs` 通过（语法 727 文件；类型致命 0 处）。
- 空白：`git diff --check` 通过（exit 0）。
- 未跑全量测试（按任务要求只跑聚焦与相邻回归）；无实机测试，故实机验收项保留未验证。
- 仓库纪律：单分支 `main`，未建分支/worktree，未 `git add`/`commit`/`push`。

## 6. 验收对照

- 验收 1（精确门）：通过；resolver/未知 AUTO_ONLY/非 once/普通轮回退均有单测与源码路由断言。
- 验收 2（仅登录、零业务、零写状态、真实位置）：代码路径与合成测试通过；路由位于登录之后且在任何业务请求前；模块无请求/写接口；未实机确认真实登录回包字段（见风险 1–2）。
- 验收 3（白名单安全摘要/缺失不猜）：通过；27 个白名单字段固定、深冻结输入、标记串不泄漏；缺失/畸形/配置不可用均按规则给 `null`。
- 验收 4（接线/包清单）：通过；`assertAutoOnlyValueKnown`、resolver、反向保护、dryrun 路由/导出、package-green 已接；无需改 contract。
- 验收 5（TDD 与门禁）：红→绿与聚焦/相邻回归、语法、类型、`check-all`、`git diff --check` 均完成；未实机（任务边界）。

## 7. 修改文件

- 新增：`work/sign-scan.mjs`、`work/sign-scan.test.mjs`、`work/inspect-garden-cycle.auto-only-sign-scan.test.mjs`、`docs/specs/2026-12-23-resource-maximization/sign-scan-progress.md`
- 修改：`work/automation-settings-readers.mjs`、`work/inspect-garden-dryrun.mjs`、`work/system/package-green.mjs`

## 8. 后续建议

1. lead 复核 diff 与任务写权限（发布前无需新增契约/经验归类）。
2. 如决定实机，另立受控验证步骤：单次登录 + 零业务请求，先在测试号只读确认输出摘要字形与 `known`；保留完整脱敏评审，不直接开放领取。
3. 只有确认账本读得准后，才按 lead 决策另行设计隔离领取门（本次不包含领取、不修改普通轮）。

建议提交信息：`feat(sign): add read-only AUTO_ONLY=sign-scan ledger scan`

## 9. lead 复核、提交与实机只读结果（2026-12-25 21:48）

- lead 复核并提交 `b0999fe`；亲跑新测/既有签到回归共74/74通过，check-all 727文件0致命，文档隐私检查0命中。随后VIP礼包修复提交为子/后HEAD `34c342a`，实际实机包含 sign-scan。
- 实机一次 `AUTO_ONLY=sign-scan` + once：HTTP200/exit0/completed，约6.2秒；**仅登录1次，只读同步0、业务0、领取0，未写任何状态**。报告白名单：`known=true/exists=true/signedToday=false/doneCount=8/patchCount=0/signDay=9/totalSignDays=8/dailySignPending=true/pendingActionCount=1`；gradeThresholdCount4/claimed1/unclaimed3/claimable0。
- 结论：**今天签到确实未签，存在1个待签动作、第9天（配置奖励候选金币15,000，尚未领取、不计入到账）**。但发现时距零点仅约9分钟，缺少经审阅的签到领取隔离门，不能临时开普通整轮或未验证直发；本轮不冒险发请求。零点后需重新扫描（看每日重置/连续签规则），再实现仅允许签到接口的受控门并实机；若服务端已推进日期/奖励变化，以届时应读账本为准。此遗漏收益如实记录为缺口，不计作收入。
- 结束已恢复基础控制台仅两个 `HANDLE=0`、两号stopped，主号未动；工作区仅文档待提交，无push。
