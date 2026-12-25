# sign-claim 每日签到单次隔离门进度（2026-12-25，task-252）

> 状态：**已实现、已提交、已实机 confirmed**（最终结果见 §10；第 1–9 节保留实现与实机前记录）。

## 1. 目标与实机线索

只读扫描实机摘要（合成等价 fixture，不贴原始回包）显示：`known=true/exists=true/signedToday=false/doneCount=8/patchCount=0/signDay=9/totalSignDays=8/dailySignPending=true/pendingActionCount=1`，累计档阈值 4 / 已领 1 / 未领 3 / 可领 0。说明今日普通签到可用；但补签需付费、累计档可领数为 0，故本门只做**普通每日签到 1 次**。

## 2. 真实接口与参数依据（不臆造）

- `work/sign-state.mjs` 的 `SIGN_IFACES.sign = "gs.sign.sign"`；`buildPendingActions` 为每日签到构造 `kind:"dailySign", iface: SIGN_IFACES.sign, args:{patchDay:null}`（正常签到 `patchDay:null`；`patchDay>0` 为付费补签扣元宝，恒不构造）。
- `work/sign-claim.mjs` 已登记白名单：`FREE_DAILY_SIGN_ARGS={patchDay:null}`，参数形状严格等价、多键或数字 patchDay 拒绝；累计档为另一 iface `gs.sign.recvGradeRwd`，本门不调用。
- `work/automation-game-contract.mjs` 已登记 `gs.sign.sign ["patchDay"]`；`work/experience-settlement-iface.mjs` 已将 `gs.sign.*` 归「无经验收益」。新增门只复用已登记接口，**无需改契约/经验归类**。
- 配对确认使用既有已登记同步接口 `gs.usr.lazySync`（与 daily-task/vip-gift/scan 同口径），至多 1 次。

## 3. 精确门与实机 env

`resolveSignClaimOnlyAutoLoop`（`work/automation-settings-readers.mjs` L818–849）仅在以下全部成立时启用：

- `AUTO_ONLY=sign-claim`（精确值；`sign_claim`/大小写/尾空格/其它门值不放行，未知值由 `assertAutoOnlyValueKnown` 抛 `AUTO_ONLY_UNKNOWN`）
- `ACTION=auto-loop`
- `Number(MAX_CYCLES)===1`
- `AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS` 显式且为安全整数 ≥3000
- `AUTO_REQUEST_QUEUE_MAX_PER_CYCLE` 显式且为安全整数 5..8（启动同步约 3 条 + 本次签到 1 条 + 配对 sync 1 条，留余量；0/缺省不限量、非整数、<5、>8 均在登录前 `AUTO_ONLY_SIGN_CLAIM_UNSAFE` 拒绝）

普通轮反向保护：`assertRegularGardenCycleAllowed` 对 `AUTO_ONLY=sign-claim` 抛 `AUTO_ONLY_SIGN_CLAIM_REGULAR_CYCLE_FORBIDDEN`（L988–995）。

**实机建议 env**：
```text
AUTO_ONLY=sign-claim ACTION=auto-loop MAX_CYCLES=1 AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS=3000 AUTO_REQUEST_QUEUE_MAX_PER_CYCLE=7
```
（`5..8` 均接受，推荐 7；再带既有 `PROFILE_SETTINGS_PATH`/`PROFILE_ID` 运行环境）。

## 4. 路由、预算与预期请求数

- `work/inspect-garden-dryrun.mjs`：L104 引入模块；L167 引入 resolver；L1069–1091 `runSignClaimOnlyAutoLoop`（未过门抛 `AUTO_ONLY_SIGN_CLAIM_GATE_REQUIRED`）；L3004 解析路由；L3396–3408 位于**启动同步与启动状态落盘之后、常规轮/VIP/珍珠等分支与 `runGardenCycle` 之前**，仅调用 `runSignClaimOnly`，结束后 `ws.close()` 并 return；L3669/L3698 导出。
- 不进入 `runGardenCycle`，不调用旧 `sign-line.mjs` / `sign-claim.mjs` / `runSignClaimRound` / `action-executor`；普通轮默认值、既有签到 tracker/奖励表均未改。
- 业务预算：恰好至多 1 次 `gs.sign.sign {"patchDay":null}`；若回包 `value` 合并后已含完整签到账本且 `signedToday===true` 则 0 次配对同步，否则恰好至多 1 次 `gs.usr.lazySync` 核验；**补签/累计档/祈愿/其它奖励请求 0**。
- 实机预期业务请求：优先 1 条（`gs.sign.sign`）；若回包是部分账本则 2 条（另加 1 条 `gs.usr.lazySync`）。启动同步 3 条与既有登录不计入本门业务动作，但占用队列预算，max=7 足够。

## 5. 判定与状态机

- 规划复用 `buildSignScanReport`（`sign-scan.mjs` → `sign-state.summarizeSignStatus`）：只有 `syncValid/known/exists/configAvailable` 为真、`signedToday===false`、`dailySignPending===true`、`pendingActionCount>=1` 才产生唯一 `dailySign` 动作。缺账本、畸形、`signedToday=null/true`、`dailySignPending` 非 true、配置不可用一律零请求。
- 动作白名单：`assertSignClaimOnlyAction(s)` 要求恰好 1 个动作、`kind==="dailySign"`、`iface==="gs.sign.sign"`、`args` 仅含 `patchDay:null`；错 iface / 数字 patchDay / 额外键 / 多动作均抛 `SIGN_CLAIM_ONLY_ACTION_UNSAFE`。
- 独立状态文件：`runtime/system/sign-claim-gate/<profileId>.json`（`resolveSignClaimOnlyStatePath`，由 `PROFILE_SETTINGS_PATH` 上两级 runtime 推导；不使用 scan 状态、不改 status 文档/tracker）。只写白名单计数、阶段、短码；不写原始回包/token/昵称/路径。
- 两阶段：发前 `pending` 落盘 → 改 `in-flight` 落盘；任一落盘失败都不发请求。发送前状态文件损坏、非法 args/iface、或存在任意非 `confirmed` 历史 attempt（`pending`/`in-flight`/`rejected`/`delivery-unknown`/`verification-unknown`）一律 `state-blocked` 零请求，绝不重发。
- 结果映射：业务拒绝/经验保护拦下 → `rejected`；传输/未知异常 → `delivery-unknown`；回包成功但合并回包与至多一次配对 `gs.usr.lazySync` 后账本仍不能证明 `signedToday===true`（或配对失败/基线非 false）→ `verification-unknown`；以上全部持久化并阻断后续。
- 确认口径：基线 `signedToday===false`，确认账本 `known===true && exists===true && signedToday===true` → `confirmed`；同步报告 `afterSignDay/afterDoneCount/afterTotalSignDays`，`progressed` 仅作辅助信息（新周期重置第 1 天也能凭 `signedToday===true` 确认）。不凭本地日期猜跨日。
- 同日重入：已 `confirmed` 后同日再调用，真实账本 `signedToday===true` → `phase=skipped` 零请求且不再追加 attempt；状态文件里已有 `confirmed` 不阻断跨日——下一日实际账本回到 `signedToday===false` 时允许再次 1 次并新增 attempt。
- 队列运行期预检：`isSafeSignClaimOnlyQueueSnapshot` 要求 max∈[5,8]、min 整数≥3000、sent 非负整数且 `sent+2<=max`；不足 → `queue-budget-blocked` 且不写 attempt、不发请求。

## 6. 白名单输出字段（结果对象/状态文件）

结果：`step,autoOnly="sign-claim",scanOnly=false,claimOnly=true,phase,reasons,iface,args({patchDay:null}或null),requestAttempted,claimRequests,pairedSyncRequests,attemptPhase,confirmed,statePersisted,errorCategory,before*/after*`（`Known/Exists/SignedToday/SignDay/DoneCount/PatchCount/TotalSignDays/DailySignPending/PendingActionCount/GradeThresholdCount/GradeClaimedCount/GradeUnclaimedCount/GradeClaimableCount/ConfigAvailable`，全为布尔/有限数字/null/短状态）。不含账号标识、昵称、token、原始回包、路径或原始账本。

## 7. 测试与验证（2026-12-25）

- 新聚焦测试 `work/sign-claim-gate.test.mjs`（13 用例）：resolver 精确门/队列 env/未知值/普通轮；动作白名单；队列快照；缺账本/畸形/已签/配置不可用零请求；正例回包含完整账本时 1 次请求 confirmed；回包部分则 `gs.sign.sign`+`gs.usr.lazySync` 各 1 次 confirmed；回包成功但账本未证→`verification-unknown` 持久化并阻断重发；业务拒绝/传输未知持久化阻断；pending/in-flight/已拒绝/未知/损坏状态阻断；同日 confirmed 零请求与跨日按真实账本重新允许 1 次；验证纯函数 null 不默认已签；独立状态路径；路由位置/导出/打包清单/不调用旧线。
- 红绿记录：本轮因 Harness 重启及 22:20 时限，先落模块与接线后补测试；首次运行新测试为 **4 pass / 9 fail**（暴露漏 import `requestSync`、fixture 时区日界与路径断言问题），修复后 **13/13 pass**。如实记录：本轮不是严格的「先写测试失败再实现」，但经历了测试失败→修复→全绿的闭环。
- 相邻回归：`sign-claim-gate.test.mjs` + `sign-state.test.mjs` + `sign-claim.test.mjs` + `sign-line.test.mjs` + `sign-config.test.mjs` + `sign-scan.test.mjs` + `vip-gift-auto-only.test.mjs` → **96 tests / 96 pass / 0 fail**。
- 另跑相邻集成：`inspect-garden-cycle.auto-only-daily-task.test.mjs` + `inspect-garden-cycle.auto-only-sign-scan.test.mjs` + `sign-claim-gate.test.mjs` → **32 tests / 32 pass / 0 fail**。
- `node --check`：`sign-claim-gate.mjs`、`sign-claim-gate.test.mjs`、`automation-settings-readers.mjs`、`inspect-garden-dryrun.mjs`、`system/package-green.mjs` 全部通过。
- `node tools/typecheck.mjs`：致命 0 处 / 基线 0。
- `node tools/check-all.mjs`：语法 730 文件通过 + 类型致命 0（exit 0）。
- `git diff --check`：exit 0。未跑全量；未实机；未提交。

## 8. 未实机风险与后续

1. 未实机确认 `gs.sign.sign` 回包结构：若回包含完整新账本可 1 条请求确认；若仅 partial 则走 1 条配对 `gs.usr.lazySync`。若两者都未反映新账本（延迟/字段形状不同），会落 `verification-unknown` 阻断而不重发；需要人工看脱敏状态核对后决定是否调整，不可自动重试。
2. 队列启动同步计数依既有经验（约 3 条）；实际若更多，`sent+2>max` 会先 `queue-budget-blocked`（不写 attempt），可调大 max 至 ≤8 后重试。
3. 状态路径推导依赖 `PROFILE_SETTINGS_PATH` 为 runtime/settings 布局；缺失时 `state-path-unavailable` 零请求。
4. `same-day` 依赖实际同步账本 `signedToday===true`；若同步源陈旧仍报 false，可能发出第二次签到（服务端应拒绝→落 rejected 阻断）；这是按「跨日按实际 ledger、不凭本地猜」的取舍。
5. 本次不改旧签到线/默认值；实机前请 lead 复核 diff 并检查无其它进程同时跑该 profile。

## 9. 修改文件

- 新增：`work/sign-claim-gate.mjs`、`work/sign-claim-gate.test.mjs`、`docs/specs/2026-12-23-resource-maximization/sign-claim-gate-progress.md`
- 修改：`work/automation-settings-readers.mjs`（白名单/注释/`resolveSignClaimOnlyAutoLoop`/普通轮反向保护）、`work/inspect-garden-dryrun.mjs`（导入/runner/路由/导出）、`work/system/package-green.mjs`（L94 单行 `sign-claim-gate.mjs`，保留混合行尾：原 CRLF 588 + LF-only 12 → LF-only 13，未整文件转换）。

建议提交信息：`feat(sign): add isolated AUTO_ONLY=sign-claim daily sign-in gate`

## 10. lead 独立验收与实机结果（2026-12-25 22:09–22:20）

- 提交 `181ea86 feat(sign): add isolated daily sign-in claim gate`；新增独立单次签到门、接线、打包与测试，未改默认值或旧签到线。
- lead 复核并重跑：新门及相邻签到/vip-gift/daily-task等共 **96/96 pass**；`node --check`/`tools/check-all.mjs` exit 0；`tools/typecheck.mjs` exit 0、致命 0、基线 0。未跑全量（此前最新全量均为既有 24 红，无证据表明本门新增红）。
- 实机一次 once（基础 env 两个 HANDLE=0 + 仅 AUTO_ONLY=sign-claim、ACTION=auto-loop、MAX_CYCLES=1、队列 min 3000/max 7）：退出 0；启动同步 3 条（gs.usr.lazySync→gs.usrLand.refresh→gs.usr.lazySync）；唯一业务 **gs.sign.sign {patchDay:null} 1 次、配对 sync 0**；无补签、累计档或其它奖励请求。
- 回包已足够确认，独立读状态 attempts=1、phase=confirmed、iface/args 正确、error=null；验证 signedTodayAfter=true、signDayAfter=10、doneCountAfter=9、totalSignDaysAfter=9。随后只读 sign-scan 复核：登录1、业务0、signedToday=true、doneCount=9、signDay=10、totalSignDays=9、dailySignPending=false、patchCount=0。
- **不编造金币增量**：实机门返回/状态没有 before/after 金币字段；追加只读扫描只保留签到白名单和水滴权威数，水仍648/130，其它资源实时值未落盘。本次只确认签到账本前进和真实领取成功；金币等资源到账差待后续常规快照补读，不按配置候选估算。
- 收尾：worker 停止、两号 stopped、基础控制台仅两 HANDLE=0、主号未动。未 push。
