# 珍珠每日免费单次隔离门：方案与进度

- 日期：2026-12-25（Asia/Shanghai）
- 任务：task-242（实现子任务）；当前状态：**主线实机首验确认业务成功到账；首验暴露确认来源缺陷，已修复并通过聚焦/回归/静态门禁；修复版尚待受控复验**。
- 边界：实现子代理未连接账号、未运行 once、未启停控制台、未读写真实 runtime/设置；实机证据均为任务主线回报的脱敏摘要，未重放首验，测试仅用临时目录与假数据。

## 1. 背景与最小方案

测试号既有只读证据显示珍珠每日免费可领，奖励为雇佣书；旧 `work/garden-pearl-line.mjs` 的 `AUTO_ONLY=pearl` + `AUTO_ONLY_PEARL_STAGE=recv-only` 明确只发 `gs.pearlPlace.recvOneKey`，不含 `gs.pearl.recvDailyFree`；完整 `AUTO_ONLY=pearl` 还会继续雇佣等动作。本轮新增独立 `AUTO_ONLY=pearl-daily-free`：不改旧 `AUTO_ONLY=pearl`、旧 `recv-only`、普通整轮与默认值。

- 仅 `AUTO_ONLY=pearl-daily-free` 且 `ACTION=auto-loop`、`MAX_CYCLES=1`、显式安全队列 env 同时满足才启用；未知/拼错/非 once 在登录前抛错。
- 独立模块 `work/pearl-daily-free-gate.mjs`，状态文件为 `runtime/system/pearl-daily-free-gate/<profileId>.json`（version 1）。
- 唯一业务接口 `gs.pearl.recvDailyFree {}` 恰好 1 次；成功后配对 `gs.usr.lazySync {}` 恰好 1 次。禁止 `recvOneKey`、刷新推荐、雇佣或任何其它业务接口。
- 不进入 `runGardenCycle`；启动同步后直接路由，结束即关闭 WS。

## 2. 账本与确认口径（只采信服务端实际字段）

现有 `work/pearl-state.mjs` 的 `summarizePearlStatus(syncValue)` 读取 `pearlTot.pearl.recvDailyDate` 并给出 `exists`、`canRecvDailyFree`、`recvDailyDate`、`hireItemCount`、`dailyFree`。规划时必须同时满足：存在真实 `pearlTot.pearl` 对象、`status.exists===true`、`status.canRecvDailyFree===true`、`recvDailyDate` 是显式有效日期且不是本地今天。日期缺失/非法不当作 0，直接零业务。

配对成功后必须用 `refreshLazySync(..., { returnDetails: true })` 的 `details.syncValue` 完整 `refreshed` 快照做确认：它已把本次 `gs.pearl.recvDailyFree` 回包与配对 `gs.usr.lazySync` 增量折回当前账号状态。**不能直接拿 `details.authoritativePayload` 原始增量判账**：2026-12-25 实机首验确认它只含变化字段、缺少 `pearlTot`/背包完整结构，直接对它 `summarizePearlStatus` 会误落 `verification-unknown`。完整快照中的旧状态本身不满足确认条件，不会因合并保留旧字段而误确认；只有完整快照仍缺失的数据才保持 `null`。

仅当以下任一条成立才 confirmed：
1. 完整 `refreshed` 中后置 `exists===true`、`canRecvDailyFree===false`，且显式 `recvDailyDate` 与本次本地日相同（今日已领标志明确）；
2. 奖励配置 `dailyFree` 给出道具号/数量（文档记录当前静态配置为 `[1003,2]`，核心不写死），且完整发前快照与完整 `refreshed` 中的原始背包字段都显式存在，发后恰好等于发前加配置数量。

完整快照缺失/同步失败/日期不降/库存不增或不足仍落 `verification-unknown`；不把缺失值默认成 0。

## 3. 队列预算与保守余量

启动前 resolver 强制显式 `AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS` 为安全整数且 >=3000，强制显式 `AUTO_REQUEST_QUEUE_MAX_PER_CYCLE` 为 7 或 8（0/缺省无限不被接受）。

最坏路径计数：启动同步 3 条（lazySync + usrLand.refresh + 经验保护刷新）+ 本门领取 1 条 + 网关/经验保护成功回包后可能自动附加的 lazySync 1 条 + 本门配对确认 1 条 + 额外未分配余量 1 条 = 7。`gs.pearl.recvDailyFree` 目前归经验 `none`，但本轮仍保守为自动附加同步留位，不依赖该分类永不变化。运行期 active queue 必须 max 为 7 或 8、min>=3000、sentCount 安全非负且 `sentCount + 4 <= max`（4 = 领取 1 + 自动附加同步预留 1 + 配对 1 + 额外余量 1）；否则 `queue-budget-blocked` 且零业务、不落 attempt。

2026-12-25 实机首验按显式 max=7 运行：实际请求 **5/7** = 启动同步 3 条 + `gs.pearl.recvDailyFree` 1 条 + 配对 `gs.usr.lazySync` 1 条，全部成功；没有触发自动附加 sync，也没有任何其它业务请求或重试。7/8 预算与 4 个剩余名额的保守规则保持不变。

## 4. 两阶段状态与终态

状态只含 version、attempts、updatedAtMs；每条 attempt 只含序号、阶段短码、占位数字、白名单布尔/短码、数字时间戳，不含 profileId、token、原始响应、原始错误文本或路径。

- 新尝试：`pending` 落盘成功后再 `in-flight` 落盘，随后才发唯一业务请求；任一落盘失败即停止，零请求。
- 请求异常：业务拒绝/经验保护阻断→`rejected`；传输/超时等未知→`delivery-unknown`。成功回包后配对同步失败→`verification-unknown`。
- 配对同步成功但确认不足→`verification-unknown`；确认成立→`confirmed`。
- 除 `confirmed` 外的任何历史 attempt、损坏/版本不符状态都会阻断后续；confirmed 的同一本地日也阻断，下一自然日且服务端账本再次可领时才能再有一次（每轮仍恰好上限 1 次）。绝不重发不确定请求。

## 5. 验证记录（持续更新）

- **TDD 红（初版）**：先写 `work/inspect-garden-cycle.auto-only-pearl-daily-free.test.mjs` 后运行，因 `work/pearl-daily-free-gate.mjs` 尚未创建报 `ERR_MODULE_NOT_FOUND`，1/1 失败；实现后转绿，再补两阶段落盘测试。
- **实机缺陷回归 TDD 红→绿**：主线回报首验后，先新增“配对的原始 lazySync 载荷仅为局部增量/为空，完整 merged refreshed 含更新账本”回归；修复前 1/1 红（误判未确认），修复确认来源为完整 `refreshed` 后转绿。
- **新门聚焦（最新）**：`node --test work/inspect-garden-cycle.auto-only-pearl-daily-free.test.mjs` → **14 tests / 14 pass / 0 fail**（约 2.6 秒）。含上述实机缺陷回归，覆盖独立模式与旧模式保持、登录前零网络拒绝、普通轮保护、各账本不可领零业务、恰好一次领取+配对同步、`+2` 入账确认、动态配置奖励不写死、确认缺失/不降/失败阻断、拒绝/未知/损坏状态阻断、同日不重领/次日可领、接口参数白名单、运行期队列与模拟自动附加 sync、状态隐私白名单、pending→in-flight 发前落盘与写失败零请求、默认白名单摘要输出。
- **实机首验（任务主线回报的脱敏汇总）**：测试号实际领取成功；雇佣书 **80→82**，`canRecvDailyFree` **true→false**，`recvDailyDate` 变为当日 10:10:48（Asia/Shanghai）；实际队列 **5/7** 全成功 = 启动同步 3 + `gs.pearl.recvDailyFree` 1 + 配对 `gs.usr.lazySync` 1，无任何其它业务请求。首验当时旧确认代码误落 `verification-unknown` 且 state 的 verification 后置字段全 `null`；业务到账本身成功，未重试、无额外请求。修复版未再次实机。
- **旧行为回归**：旧 `AUTO_ONLY=pearl`（含 recv-only/full）测试 **13/13** 通过；旧 `pearl-state`、`pearl-sync-water`、`pearl-hire` 三组 **14/14** 通过。另 `pearl-and-harvest` 中 1 条与本门无关的既有速度刷新用例失败（缺 `gs.shopCultivate.enter`，已在只读 HEAD 单文件副本复现同样失败；未改该测试或相关业务）；该文件其余 3 条通过。未改任何默认值或奖励配置。
- **语法/静态门禁（修复后重跑）**：本门、测试、包装器等改动 `.mjs` 全部 `node --check` 通过；`node tools/typecheck.mjs` → 致命（TS2304/TS2552/TS2307/TS2305/TS2724/TS2614）**0 处 / 基线 0**；`node tools/check-all.mjs` → 语法 724 个文件通过 + 类型致命 0。
- **格式**：`git diff --check` 通过；`work/system/package-green.mjs` 按原字节只插入 1 行（原文件混合行尾未整体转换，`git diff --numstat` 为 1/0）。
- **默认审计摘要**：导出包装器未传自定义日志时现默认 `console.log(JSON.stringify(entry))`；聚焦运行实测输出 8 条 `pearlDailyFreeOnlyClaim` 白名单摘要（step、autoOnly、phase、reasons、请求计数、确认布尔/数值等 18 键），不含 token、原始对象/回包、statePath 或 profileId。

## 6. 修改文件与审计入口

- `work/pearl-daily-free-gate.mjs`：新独立门常量/状态读写、纯账本计划、动作白名单断言、确认函数（入口 `:444`，头注 `:442`）、运行期队列检查、单次执行状态机（`:541`）；首验修复在 `:698-703`，改用完整 `refreshed` 快照确认。
- `work/automation-settings-readers.mjs`：新值白名单（`:282`）、专用 resolver（`:759`）、普通轮反向保护（`:894`）。
- `work/inspect-garden-dryrun.mjs`：新门导入（`:106`）、包装器（`:1027`）、默认白名单日志（`:1049-1052`）、启动路由变量（`:2919`）/路由（`:3311`）/导出（`:3575`）；只新增该模式路径，不改旧 pearl 或普通线。
- `work/system/package-green.mjs:58`：加入 `pearl-daily-free-gate.mjs`。
- `work/inspect-garden-cycle.auto-only-pearl-daily-free.test.mjs`：新增 14 条聚焦测试；实机缺陷回归位于 `:548`，缺失快照保持 unknown 的直接断言位于 `:650`。
- `docs/specs/2026-12-23-resource-maximization/pearl-daily-free-gate-progress.md`：本进度文档。

## 7. 风险与提交建议

- **修复版尚待实机复验**：首验已经确认业务成功到账，但旧版因确认来源错误落盘 `verification-unknown`。该不确定尝试按失败关闭仍会阻断后续；不能绕过状态重发，须由主线审计既有状态并受控处置，本实现子代理未读写 runtime。
- 完整 `refreshed` 可能来自业务回包更新 + 配对同步合并；旧账本本身不满足确认条件，不会误确认。若完整刷新仍只有旧账本，则保持 `verification-unknown` 并阻断。
- 核心确认依赖配置 `dailyFree` 的 `[itemId,count]` 形状与显式背包字段；首验已证实真实到账与字段变化，后续仍应保留显式字段检查，缺失不默认 0。未把 1003/+2 写死进核心。
- `confirmed` 后若最后状态落盘失败，本轮返回 `confirmed` 且 `statePersisted:false`，磁盘仍保留 `in-flight`，后续会被阻断（安全但需人工审计）。
- 建议提交信息：`feat(pearl): add isolated pearl daily free once gate`。未执行 git add/commit/push，未建分支或工作树，仅 main。

## 8. lead 复核、实机对账、确认修复与零重复复验（2026-12-25）

- **提交/门禁**：lead 复核并提交 `2c3681f`；首验缺陷修复提交 **`86e8140`**。lead 亲跑新门（修复后14条）+旧pearl门/state/sync-water/hire等共 **36/36 通过**；`tools/check-all.mjs` 724 文件语法通过、类型致命0/基线0。全量：修复前 2683 tests / 2658 pass / 25 fail；修复新增1条回归后 **2684 tests / 2660 pass / 24 fail / 0 cancelled / 0 skipped**，24条失败名均属于原25条已知红（其中 system-server-api-runtime 偶发本次通过），无新增失败。
- **实机首验（旧确认代码）**：仅一次 `gs.pearl.recvDailyFree {}`，队列 **5/7 全ok**（启动同步3 + 领取1 + 配对 lazySync1），间隔最小3002ms，无 recvOneKey/refresh/hire 等其它业务。实际奖励：雇佣书 **80→82（+2）**、canRecvDailyFree **true→false**、recvDailyDate 由前日值变为 **2026-12-25 10:10:48** 当地今日；金币93065、元宝1315、水滴638/130、珍珠7940、花坊币609、丝缎50、建材0、花材21/16/2、等级15/经验28117均未变。未重试。
- **确认缺陷与人工对账**：旧版把配对 `lazySync` 的原始增量 `authoritativePayload`（缺完整 pearlTot/背包结构）当完整账本，state误落 `verification-unknown/confirmed:false` 且后置字段全null；不是没领到。lead 用实际服务端已领证据将该唯一 attempt 对账为 confirmed：`confirmed=true`、`canRecvDailyFreeAfter=false`、`receivedTodayAfter=true`、`recvDailyDateAfterMs=今日首验实际时间戳`、`rewardItemCountAfter=82`、`rewardDelta=2`、error=null；未加非白名单字段（状态严格键校验），原文件备份在 runtime/tmp，无新attempt、未把旧账本重发。经该门reader回读 ok=true/attempts=1/confirmed。
- **修复 `86e8140`**：`evaluatePearlDailyFreeVerification` 改传入 `refreshLazySync(...returnDetails).syncValue` 的完整合并refreshed快照，不再用原始局部增量；完整快照仍旧账本仍保守未确认。补回归模拟 raw增量局部/为空而refreshed有更新状态，修复前1红后绿；默认wrapper输出白名单摘要。
- **修复后复验（MAX=7、已领状态）**：一次 once exit0，队列仅 **3/7 启动同步**，`gs.pearl.recvDailyFree` **0次**、无其它业务；计划 blocked reason=pearl-daily-free-already-received-today；state attempts仍1、confirmed及数值未变，资源/账本/经验均未变；两号 stopped、基础控制台仅两个 HANDLE=0、主号未动、工作区干净。
- **剩余验证边界**：修复版在“今日已领零重复”已实机验证；**MAX=7下全新可领自然日自动 confirmation 的端到端正向链路尚未再观测**（旧版实际到账并人工对账已证实）。下一次达到新自然日可领条件时按同门只读先核对日期/状态，再受控 once，不以单测代替实机。未 push。
