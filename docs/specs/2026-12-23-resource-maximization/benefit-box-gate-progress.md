# AUTO_ONLY=benefit-box 福利宝箱单功能隔离门进度

- 日期：2026-12-25
- 任务：`tree-4d8edd577e4b1db5` / `benefit-box-gate-impl` / 团队任务 `task-229`
- 依据：task-228 只读侦察（测试号 known=true、可领 8 箱已满、drawCnt=0；`gs.benefitBox.draw` 已在契约与经验归类；缺口是隔离入口与严格验证）及 lead 本轮验收口径。
- 状态：代码、聚焦单测与门禁完成；**未实机**（未连接账号、未跑 once、未启动/停止控制台、未读取或修改账号设置或 runtime 业务状态、未改默认值、未提交 Git；单 main，未建分支或 worktree）。

## 1. 实现范围

只新增默认关的 `AUTO_ONLY=benefit-box` 受控单次门：仅 `ACTION=auto-loop` + `Number(MAX_CYCLES)=1` 的 once 路径启用；先读登录/启动同步后的福利宝箱账本，满足 `known && canReceive && availableCount > 0` 才在发前落盘后发**至多 1 次** `gs.benefitBox.draw {}`；回包成功后只发**恰好 1 次**配对 `gs.usr.lazySync {}` 核验账本。不调用普通线 `autoReceiveBenefitBox`，不改奖励表、默认值、普通线行为或其它 AUTO_ONLY 门。

### 1.1 修改文件

- `work/benefit-box-only-gate.mjs`（新增，544 行）：状态路径/读写、`planBenefitBoxOnlyClaim` 纯判定、`assertBenefitBoxOnlyDrawActions` 计划断言、`evaluateBenefitBoxDrawVerification` 确认口径（复开审阅新增，293 行）、`runBenefitBoxOnlyClaim` 执行一次。无模块级可变状态。
- `work/automation-settings-readers.mjs`：`assertAutoOnlyValueKnown` 白名单加 `benefit-box`（其它未知值仍 `AUTO_ONLY_UNKNOWN`）；新增 `resolveBenefitBoxOnlyAutoLoop`（约 622 行）；`assertRegularGardenCycleAllowed` 加 `AUTO_ONLY_BENEFIT_BOX_REGULAR_CYCLE_FORBIDDEN`（约 726–733 行）。
- `work/inspect-garden-dryrun.mjs`：导入并接入 `runBenefitBoxOnlyAutoLoop` 适配器（约 942–974 行）；`mainInternal` 在约 2815 行解析路由，在约 3162–3171 行（启动同步之后、`runGardenCycle` 调用（3216 行）之前）按 `benefitBoxOnlyRoute.enabled` 路由，结束即 `ws.close()` 并返回；导出表补 `runBenefitBoxOnlyAutoLoop`（3435 行）。
- `work/system/package-green.mjs`：`WORK_FILES` 第 56 行加入 `benefit-box-only-gate.mjs`。
- `work/inspect-garden-cycle.auto-only-benefit-box.test.mjs`（新增）：18 条聚焦测试。
- 本文件。

未改：`automation-game-contract.mjs`、`experience-settlement*.mjs`、`automation-settings-defaults.mjs`、`work/system/profile-settings-defaults.mjs`、`work/system/profile-store.mjs`、`work/benefit-box-line.mjs`、`work/benefit-box-state.mjs`。未新增依赖。

§18.6 五项：① `gs.benefitBox.draw` 已在 `automation-game-contract.mjs:157` 登记（domain `benefit-box`、literal、无 argKeys）；② 已在 `experience-settlement-iface.mjs:95` 归为无经验（`none`）；`gs.usr.lazySync` 为既有同步接口（`experience-settlement-iface.mjs:38`）；③ `package-green` 的 `WORK_FILES` 已加新模块；④ `node tools/check-all.mjs` 语法门禁动态覆盖 717 个文件通过；⑤ 类型门禁 0 致命。

## 2. 门的设计

### 2.1 启动前判定与路由

- `resolveBenefitBoxOnlyAutoLoop(env)`：仅 `AUTO_ONLY === "benefit-box"` 且 `ACTION === "auto-loop"`、`Number(MAX_CYCLES) === 1`、`AUTO_BENEFIT_BOX !== "0"` 时返回 `{requested:true, enabled:true, reason:"benefit-box-only-single-cycle"}`；非 `benefit-box` 返回 `{requested:false, enabled:false, reason:null}`；启用了但非 once 或既有 `AUTO_BENEFIT_BOX=0` 开关被关时抛 `AUTO_ONLY_BENEFIT_BOX_UNSAFE`（带 reasons）。请求队列策略也必须显式安全：`AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS` 必须是有限数且 >=3000，`AUTO_REQUEST_QUEUE_MAX_PER_CYCLE` 必须是安全整数且仅为 5 或 6；任一缺失、空串、非法或超范围同样在登录前抛 `AUTO_ONLY_BENEFIT_BOX_UNSAFE`（不进入登录/零业务请求）。
- `assertAutoOnlyValueKnown` 只把 `benefit-box` 加入白名单；`benefit_box`、`benefitbox`、大小写不同、带空格或其它未知值继续在启动最前 `AUTO_ONLY_UNKNOWN` 拒绝。
- `assertRegularGardenCycleAllowed` 在 `AUTO_ONLY=benefit-box` 时抛 `AUTO_ONLY_BENEFIT_BOX_REGULAR_CYCLE_FORBIDDEN`，`runGardenCycle` 第一条请求前失败；任何其它 AUTO_ONLY 门解析器对 `benefit-box` 均返回未启用。
- 路由位置：登录并完成既有启动同步（`gs.usr.lazySync`×2、`gs.usrLand.refresh`×1，见 §4）之后、进入常规整轮 `runGardenCycle` 之前；`finally` 关闭 WS 并直接返回。

### 2.2 计划与封顶（只允许 1 箱）

- `planBenefitBoxOnlyClaim(syncValue,{nowMs,config,env})` 复用 `summarizeBenefitBoxStatus`（`benefit-box-state.mjs`）读取 `benefitBoxTot.benefitBox` 等既有账本别名。
- `AUTO_BENEFIT_BOX === "0"` → `setting-disabled`；账本未知/缺失 → `ledger-unknown`；`canReceive !== true` 或 `availableCount<=0` → `no-available`。以上都不产生动作、零请求。
- 只有 `known && canReceive && availableCount>0` 才产出唯一动作 `{iface:"gs.benefitBox.draw", args:{}, maxDraws:1}`；即使账本 available=8 也只有一个动作。
- `assertBenefitBoxOnlyDrawActions` 拒绝：动作数>1、iface 不是 `gs.benefitBox.draw`、`args` 非空对象、`maxDraws !== 1`，错码 `AUTO_ONLY_BENEFIT_BOX_PLAN_UNSAFE`。
- 本门**不调用** `autoReceiveBenefitBox` / `getAutoReceiveBenefitBoxActions`，也**不读** `BENEFIT_BOX_MAX_ACTIONS_PER_CYCLE`（普通线默认 8 的批量循环不进入隔离门）；普通线实现与默认开启保持不变。

### 2.3 状态文件（两阶段，发前落盘）

- 位置：`runtime/system/benefit-box-gate/<profileId>.json`（由 `PROFILE_SETTINGS_PATH` 的上两级目录 + `system/benefit-box-gate/` 推导；也可显式传 `statePath`）。与设置文件、`runtime/status` 状态页分开，不放 docs 或公开状态目录。
- 结构：`{version:1, profileId, attempts:[...], lastObservation, updatedAt}`。attempt 字段白名单：`attemptId, phase, iface, args, maxDraws, baseline:{drawCnt,availableCount,boxMax,boxCdSeconds}, verification, error?, createdAt, updatedAt`；只存数字、短阶段名和脱敏错误类别/短码，不存原始回包、token、昵称或整份 sync。
- 阶段：`pending` → `in-flight` → `confirmed` / `rejected` / `delivery-unknown` / `verification-unknown`。
- 流程：判定可领后，先 `pending` 原子写（临时文件 + fsync + rename），再改 `in-flight` 原子写，然后才发唯一一次 draw。任一次写失败 → `state-write-failed`、零 draw。draw 回包返回时状态文件已是 `in-flight`（测试在 mock ws 的 draw 回调里读文件断言）。
- draw 抛错：`automationClassification.category === "business-rejected"`（或带 errMsg）→ `rejected`；其它（超时/断连/未知异常）→ `delivery-unknown`；只记洗过的 `error:{category,code,stage}`，不再发任何请求。
- draw 成功（`requestSync` 未抛错）：先合并回包（若有 `.value`），再发唯一一次配对 `gs.usr.lazySync`（复用 `refreshLazySync`）。配对 sync 抛错 → `verification-unknown`。配对成功 → 用 `summarizeBenefitBoxStatus` 复核，并交给 `evaluateBenefitBoxDrawVerification(baseline, afterStatus)`：只比较 after 中**实际存在的有限数值**（`drawCntAfter` / `availableCountAfter` 缺失或非法时保持 `null`，绝不默认 0）；`after.known === true` 且至少一个非 null 字段相对发前基线下降 → `confirmed`，否则 `verification-unknown` 阻断。verification 记 `{pairedIface:"gs.usr.lazySync", confirmed, drawCntAfter, availableCountAfter}`（缺失值为 `null`）。
- 阻断：`readBenefitBoxOnlyState` 对损坏 JSON / 版本不对 / attempts 非数组 / 任一 attempt 非法（未知阶段、非 `gs.benefitBox.draw`、args 非空、maxDraws≠1、baseline 非有限数等）返回 `ok:false` → `state-blocked`、零请求且不改写文件。存在任何 `phase !== confirmed` 的旧 attempt → `state-blocked`（reason `prior-unresolved-attempt`，回报 `attemptPhase`），零请求。
- `confirmed` 不阻断下一次 once（每次仍最多 1 箱；用新账本重新判定）；账本再到 0 时 `no-available` 零请求。`statePath` 为 null → `state-blocked`（reason `state-path-unavailable`）零请求，保证不会无状态发请求。
- 队列预算预检（运行期兜底）：若活动请求队列存在，必须 `maxRequestsPerCycle` 为正安全整数且 `cycleSentCount` 为非负安全整数、`cycleSentCount + 2 <= maxRequestsPerCycle`，否则 → `queue-budget-blocked`（reason `request-queue-budget-insufficient`）、零请求且不写 attempt（调整预算后可再跑）。`+2` 为 draw + 配对 sync 两个名额；`max=0`（不限量/未设置）不再视为通过，直接阻断。

### 2.4 开关与默认值

- 未新增账号设置或设置文件字段，因此不涉及 `profile-store` / `profile-settings-defaults` 两处默认一致性；默认（`AUTO_ONLY` 未设置）行为完全不变，门默认关。
- 唯一沿用既有开关 `AUTO_BENEFIT_BOX`：普通线只在字面量 `"0"` 时跳过；本门同样把 `AUTO_BENEFIT_BOX=0` 当作不可绕过（启动前 `AUTO_ONLY_BENEFIT_BOX_UNSAFE`）。普通线默认开（未改）。
- `AUTO_ONLY=benefit-box` 只有显式设置才生效；无新环境变量默认值需要同步。

## 3. 请求预算（首箱 ≤6）

成功首箱的实际游戏协议请求序列（均为既有接口，不新增契约）：

| # | 接口 | 次数 | 位置 |
| --- | --- | --- | --- |
| 1 | `gs.index.login`（登录，回包含 syncValue） | 1 | `openGameWsSession`，`inspect-garden-dryrun.mjs:2993` |
| 2 | `gs.usr.lazySync`（启动） | 1 | 3081 行 |
| 3 | `gs.usrLand.refresh`（启动） | 1 | 3099 行 |
| 4 | `gs.usr.lazySync`（启动经验保护刷新 `refreshExperienceGuardSync`） | 1 | 3122 行 |
| 5 | `gs.benefitBox.draw {}`（唯一一次，仅可领时） | ≤1 | 门内 `requestSync` |
| 6 | `gs.usr.lazySync {}`（仅 draw 成功后的配对核验） | ≤1 | 门内 `refreshLazySync` |

- 合计上限 6：登录 1、同步 4（启动 3 + 配对 1）、draw 1。零可领/账本未知/状态阻断时 draw 与配对 sync 都为 0，只有启动链的既有 4 次（登录 1 + 同步 3）。
- 若失败（业务拒绝/传输未知）只发 draw 一次、不发配对 sync、不重试。若配对 sync 失败/不确认，只多发那一次 sync，不发第二次 draw。
- 队列口径（硬性安全前提）：`AUTO_ONLY=benefit-box` 时必须显式设置 `AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS >= 3000` 且 `AUTO_REQUEST_QUEUE_MAX_PER_CYCLE` 为 `5` 或 `6`。虽然 `gs.index.login` 不经过请求队列，但启动同步 3 次（lazySync ×2 + usrLand.refresh）+ draw 1 + 成功后配对 sync 1 = 队列计数恰好 5；`6` 只多留一个名额。缺失/空/小于 3000/小于 5/大于 6/非安全整数都在登录前 `AUTO_ONLY_BENEFIT_BOX_UNSAFE` 拒绝，绝不会按队列默认 0/0（不限流/不限量）放行。运行期活动队列 `max=0` 或剩余名额不足也会在发 draw 前 `queue-budget-blocked` 零请求。
- 测试严格断言：成功路径 mock ws 恰好 `["gs.benefitBox.draw","gs.usr.lazySync"]` 两次、args 均为 `{}`；失败路径只有 `["gs.benefitBox.draw"]`；状态阻断/无箱/队列不足/未启用均为 0 次。

## 4. TDD 红 → 绿

1. 先写 `work/inspect-garden-cycle.auto-only-benefit-box.test.mjs`（13 条初始测试），未写实现时运行 `bin\node\node.exe --test work\inspect-garden-cycle.auto-only-benefit-box.test.mjs`：`# tests 1 / # pass 0 / # fail 1`，失败原因 `ERR_MODULE_NOT_FOUND`（`work/benefit-box-only-gate.mjs` 不存在）——**红**。
2. 实现门模块、resolver、主入口接线与 package-green 后首次运行：13 条中 11 pass / 2 fail。两条都是测试预期写的字段形态与实际基础设施不符：① contract 的 literal 条目按设计不带 `argKeys`（改为断言 `evidence === "literal"` 且 `argKeys === undefined`）；② 状态文档 summary 只透出 `autoOnly`（白名单字段），不保留任意 extra 字段（改为只断言 `summary.autoOnly === "benefit-box"`，计数以门返回值/mock 请求为准）。没有放宽门行为断言。
3. 修正后 13/13 通过；随后补队列预算预检与第 14 条测试（`queue-budget-blocked`，零请求且不创建 attempt）。终态 **14/14 绿**。
4. 复开审阅（task-229 revision 5）指出确认逻辑缺陷：`afterStatus.known===true` 但 `availableCount` 缺失时旧代码把 `availableAfter` 默认成 0，即使 `drawCnt` 未降也会误判 `confirmed=true`。先补第 15 条回归测试 → **14 pass / 1 fail**（新测试因 helper 尚未导出而红）；修复后 **15/15 绿**。详见 §9。
5. 第三轮审阅（task-229 revision 5 再次打开）：`resolveBenefitBoxOnlyAutoLoop` 旧实现未校验队列安全，`AUTO_REQUEST_QUEUE_*` 缺失时默认 0/0（不限流/不限量）会被放行；运行期预检又只在 `max>0` 时生效。先补 3 条队列安全测试（resolver 队列环境校验、activeQueue `max=0` 阻断、队列预算 5 的完整成功路径）并加登录前缺 `max` 的拒绝断言 → 旧代码首轮运行 **14 pass / 4 fail**（其中 1 条是队列夹具漏处理启动第 3 次同步 `gs.usrLand.refresh`，补夹具后该条单跑通过；其余 3 条为缺失校验导致的真红）；实现 resolver 显式 `min>=3000` 与 `max∈{5,6}` 安全整数校验、运行期 `max>0` 安全整数校验后 → **18/18 绿**。详见 §10。

## 5. 实际测试与门禁计数（本机，2026-12-25）

- `bin\node\node.exe --test work\inspect-garden-cycle.auto-only-benefit-box.test.mjs` → tests 18 / pass 18 / fail 0。
- `benefit-box-state.test.mjs` → tests 9 / pass 9 / fail 0；`benefit-box-line.test.mjs` → tests 6 / pass 6 / fail 0。
- 三文件合并 → tests 33 / pass 33 / fail 0。
- 相邻 AUTO_ONLY 门与打包回归：`auto-only-flower-rack / pearl / roadgrow / roadgrow-scan / roadgrow-box / roadgrow-box60 / roadgrow-claim / month-flower`、`flower-upgrade-guard.test.mjs`、`system-package-plan.test.mjs` 共 10 个文件 → tests 126 / pass 126 / fail 0。
- 以上 13 个文件合并运行 → tests 159 / pass 159 / fail 0。
- `node --check`：`benefit-box-only-gate.mjs`、`inspect-garden-cycle.auto-only-benefit-box.test.mjs`、`automation-settings-readers.mjs`、`inspect-garden-dryrun.mjs`、`system/package-green.mjs` 全部通过（SYNTAX_EXIT=0）。
- `bin\node\node.exe tools\typecheck.mjs` → 致命（TS2304/TS2552/TS2307/TS2305/TS2724/TS2614）0 处 / 基线 0 个条目；共 3401 条诊断，3395 条非致命忽略、6 条查询串误报忽略。
- `bin\node\node.exe tools\check-all.mjs` → 语法检查 717 个文件通过；类型门禁同上，0 致命。
- `git diff --check` → exit 0（无空白错误）；`git status --short` 只有本任务 3 个修改文件 + 2 个新增文件（本文件写入后为本任务文档）。未跑全量测试（按分工留给 lead）。

新测试覆盖点（18 条）：resolver 精确 once 元组/其它门互斥/未知 AUTO_ONLY 与普通轮拒绝；未启用或 `AUTO_BENEFIT_BOX=0` 零请求拒绝；非 once 登录前失败；`runGardenCycle` fail-closed；0 可领/账本缺失/无 statePath 零 draw；正常 1 箱严格两接口序列 + draw 期间已是 in-flight + 回包/计数确认 + 状态文件白名单字段与不含原始回包/token；pending/in-flight/rejected/delivery-unknown/verification-unknown 与 7 种损坏状态全部阻断且不改写；confirmed 后可继续且每轮仍 ≤1 箱、到 0 停；业务拒绝不重试；传输未知不重试；配对 sync 失败或账本不降级为 verification-unknown 并阻断；**缺失字段不默认 0 的确认口径回归**（known=true 且两字段都缺 → false；`availableCount` 缺失但 `drawCnt` 未降 8→8 → false；仅 `drawCnt` 下降 → true；仅 `availableCount` 下降 → true；两字段未降/更高、known=false、非有限值 → false）；8 箱账本仍只产 1 个动作且多动作/带参数/错接口计划被拒；队列预算不足零请求；契约/经验归类/package-green/主入口路由顺序（启动同步之后、`runGardenCycle` 之前）源码断言；**第三轮审阅新增队列安全回归**：resolver 缺失/空/0/2500/非法 `max`（0、2、4、7、6.5、abc、Infinity）/超 6 等一律 `AUTO_ONLY_BENEFIT_BOX_UNSAFE` 且零请求，5 或 6 允许；活动队列 `max=0` 零请求 `queue-budget-blocked`；活动队列 `max=5` 在启动同步 3 次后正好用满 5 次并 `confirmed`。

## 6. 尚未实机（不得宣称已到账）

- 说明：本节是实现交付时的记录；后续 lead 已用测试号完成 8 箱实机，实际结果见 §11。
- 未连接任何账号、未跑 once、未启停控制台、未读取或修改真实账号设置或 runtime 业务状态；测试号与主号都零操作。
- 因此以下均**未验证**：真实服务端对 `gs.benefitBox.draw {}` 的回包形状是否按预期带 sync；配对 lazySync 的 `drawCnt` 是否按本次确认口径下降；真实 `gs.usrLand.refresh`/经验保护启动链是否恰好 3 次同步；实机请求预算 6 是否成立；到账物品（不展示具体奖励断言）。
- 由 lead 决定的受控首验建议：只对测试号用 `AUTO_ONLY=benefit-box` + once（`ACTION=auto-loop`、`MAX_CYCLES=1`），并在 env 显式同时设置 `AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS=3000` 与 `AUTO_REQUEST_QUEUE_MAX_PER_CYCLE=5`（或 6，仅这两个值允许；缺失/非法在登录前 `AUTO_ONLY_BENEFIT_BOX_UNSAFE` 拒绝）；先记录前后 `benefitBoxTot.benefitBox.drawCnt/resetCntTime` 与背包，批准预算 6 次协议请求（队列实需 5：启动同步 3 + draw 1 + 配对 sync 1）；跑后核对实际接口计数只含白名单、状态文件 `phase=confirmed`、账本/计数下降；再做同状态重跑（应因 0 可领或 confirmed 后新账本而 ≤1 箱）与默认关闭（不设 AUTO_ONLY）零影响对照。

## 7. 回归风险与注意事项

1. 普通线未改（`benefit-box-line/state` 原样，默认开），但 `AUTO_ONLY` 白名单新增了 `benefit-box`：任何既有调用方若传入该字面量原本会被 `AUTO_ONLY_UNKNOWN` 拒绝，现在会进入本门；这是本任务预期唯一行为变化。
2. 状态文件 fail-closed：`rejected` / `delivery-unknown` / `verification-unknown` 及损坏状态都不会自动清除，需要人工确认后处理对应 runtime 状态文件才能再跑；这是为避免重发而有意设计。
3. 确认口径依赖「配对 lazySync 后账本相对发前下降」。若服务端延迟回写导致账本不变，结果为 `verification-unknown` 并阻断后续（安全但需人工处理）；若恰逢整点生成使 `availableCount` 不降而 `resetCntTime` 前进，也可能被误判为未确认（不会多发，只会多阻断）。测试号首次实机需核对。
4. `verification-unknown` 时已经发了 draw，不能保证服务端未到账，只是不重试；实机报告应按实际回包/账本证据说明，不能把它当作未领取。
5. 队列安全前提（第三轮审阅后为硬性）：`AUTO_ONLY=benefit-box` 必须显式设置 `AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS >= 3000` 且 `AUTO_REQUEST_QUEUE_MAX_PER_CYCLE` 为安全整数 `5` 或 `6`；缺失/空/非法/超范围在登录前 `AUTO_ONLY_BENEFIT_BOX_UNSAFE`（零业务请求）。运行期活动队列必须 `maxRequestsPerCycle > 0` 且 `cycleSentCount + 2 <= maxRequestsPerCycle`，`max=0`（不限量）也 `queue-budget-blocked`。5 = 启动同步 3 次 + draw + 配对 sync 的实需；6 只多留 1 个名额。启动链将来若新增前置同步请求，必须重新核对预算并同步改 resolver/文档/测试。
6. 源码断言固定了路由在启动同步之后、`runGardenCycle` 之前与：iface 只允许 `gs.benefitBox.draw` 与 `gs.usr.lazySync`。后续若扩展接口或调整启动顺序，必须同步更新契约/经验归类/package-green/测试，不能绕过。
7. `AUTO_BENEFIT_BOX=0` 时本门启动前拒绝（不绕过既有总开关）；未设置或非 `0` 值按既有普通线语义处理。
8. 复开审阅已修：确认只看 after 中非 null 的有限数值；缺失字段不再当 0。若真实配对 sync 回包缺 `drawCnt` 和 `availableCount`，会落 `verification-unknown` 阻断（不会误确认、也不会多发）。任何后续改动都不得把缺失值补成 0 再比较。
9. 第三轮审阅已修：resolver 不再放过未显式设置队列策略的默认 `0/0`；活动队列 `max=0` 也不放行。为避免误配，实机 env 必须同时给出 min=3000 与 max=5（或 6）。

## 8. 提交建议

`feat(benefit-box): 增加 AUTO_ONLY 单箱隔离门与配对账本核验`

建议 lead 复核改动范围、按上述实机方案在测试号受控验证后再并入实机结论；未实机前本文所有「通过」仅指自动测试与门禁。

## 9. 复开审阅修正（task-229 revision 5，2026-12-25）

- 审阅发现：`benefit-box-only-gate.mjs` 旧 494 行 `availableAfter = isFiniteNumber(afterStatus.availableCount) ? afterStatus.availableCount : 0`，当 `afterStatus.known===true` 但 `availableCount` 缺失且 `drawCnt` 未降时，`0 < baseline.availableCount` 会把结果误判为 `confirmed=true`。
- 修改：新增纯函数 `evaluateBenefitBoxDrawVerification(baseline, afterStatus)`（`work/benefit-box-only-gate.mjs:293`），`availableCountAfter`/`drawCntAfter` 缺失或非有限值一律 `null`；`confirmed = known && ((drawCntAfter !== null && drawCntAfter < baseline.drawCnt) || (availableCountAfter !== null && availableCountAfter < baseline.availableCount))`；`runBenefitBoxOnlyClaim` 改用该函数，`verification.availableCountAfter` 与 `entry.availableAfter` 允许为 `null`。其它逻辑未动。
- 回归测试（第 15 条，`work/inspect-garden-cycle.auto-only-benefit-box.test.mjs` 第 580 行起）：known=true 且两字段都缺失 → 不 confirmed；`availableCount` 缺失 + `drawCnt` 8→8 未降 → 不 confirmed；仅 `drawCnt` 下降 → confirmed；仅 `availableCount` 下降 → confirmed；还覆盖两字段未降/更高、known=false、字符串/NaN。
- 红→绿证据：改前运行 → `# tests 15 / # pass 14 / # fail 1`（新测试因 helper 未导出失败）；改后运行 → `# tests 15 / # pass 15 / # fail 0`。
- 重跑计数：见 §5（新门 15/15；与 `benefit-box-state`、`benefit-box-line` 三文件合计 30/30；相邻 AUTO_ONLY 门与打包回归 10 文件 126/126；`node --check` 通过；`tools/typecheck.mjs` 致命 0；`tools/check-all.mjs` 语法 717 文件通过；`git diff --check` exit 0）。本次仍**未实机、未提交**。

## 10. 第三轮审阅修正：队列安全 fail-closed（task-229 revision 5，2026-12-25）

- 审阅发现：`resolveBenefitBoxOnlyAutoLoop` 旧实现未校验 `AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS` / `AUTO_REQUEST_QUEUE_MAX_PER_CYCLE`。主进程请求队列始终激活，但两变量缺失时策略为 0/0（不限流/不限量）；`runBenefitBoxOnlyClaim` 的预检旧写法 `max>0 && ...` 于是直接跳过，可能在无 ≥3 秒间隔、无单轮预算下放行首箱。
- 修改（`work/automation-settings-readers.mjs:642-654`，`resolveBenefitBoxOnlyAutoLoop`）：`AUTO_ONLY=benefit-box` 时要求 `AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS` 显式存在、有限且 >=3000；要求 `AUTO_REQUEST_QUEUE_MAX_PER_CYCLE` 显式存在、为安全整数且只能是 5 或 6。缺失/空串/非法/超范围都加入 reasons，随 `AUTO_ONLY_BENEFIT_BOX_UNSAFE` 在 `mainInternal` 开头（登录/任何网络前）抛出。
- 修改（`work/benefit-box-only-gate.mjs:397-412`）：活动队列存在时，`maxRequestsPerCycle` 必须是安全整数 >0（`max=0` 不再跳过），`cycleSentCount` 必须是非负安全整数，且 `cycleSentCount + 2 <= maxRequestsPerCycle`；否则 `queue-budget-blocked`、零请求、不写 attempt。`+2` = draw + 配对 sync。
- 预算依据：`gs.index.login` 由 `openGameWsSession` 直接 `ws.request`，不占请求队列；该次运行进入队列的请求为启动同步 3 次（`gs.usr.lazySync`×2 + `gs.usrLand.refresh`×1）+ `gs.benefitBox.draw`×1 + 成功后配对 `gs.usr.lazySync`×1 = 5。故允许 5（恰好够）或 6（多 1 个余量）；小于 5 或大于 6 均不接受。
- 新增回归：resolver 对缺失/空/0/2500/abc/NaN 的 min 与缺失/空/0/2/4/7/6.5/abc/Infinity 的 max 全部 `AUTO_ONLY_BENEFIT_BOX_UNSAFE`，5 与 6 允许；`runAutomationSession` 在缺 max 时于登录前拒绝（未连接）；活动队列 `max=0` 零请求 `queue-budget-blocked`；活动队列 `max=5` + 已用 3 个启动同步后，完整成功路径恰好用满 5 次（lazySync、lazySync、usrLand.refresh、benefitBox.draw、lazySync）并 `confirmed`。
- 红→绿：先补测试（新门共 18 条）→ 旧代码首轮 `# tests 18 / # pass 14 / # fail 4`（其中 1 条为队列夹具漏处理启动同步 `gs.usrLand.refresh`，补夹具后单跑通过；另 3 条为 resolver/预检缺失导致的真红）；实现后 → `# tests 18 / # pass 18 / # fail 0`；三文件 33/33；13 个聚焦文件合计 159/159；`node --check` 通过；`tools/typecheck.mjs` 致命 0 / 基线 0；`tools/check-all.mjs` 语法 717 文件通过且类型门禁 0 致命；`git diff --check` exit 0。仍**未实机、未提交**。
- 实机 env 追加硬性前提：`AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS=3000`、`AUTO_REQUEST_QUEUE_MAX_PER_CYCLE=5`（或 6）；缺少任一即启动前 `AUTO_ONLY_BENEFIT_BOX_UNSAFE`，不登录、零业务请求。

## 11. lead 复核、全量回归与 8 箱受控实机结果（2026-12-25）

- **提交与门禁**：lead 复核并提交 `0a45c2a`（含审阅修正：缺失账本字段不按 0 确认；`AUTO_ONLY=benefit-box` 必须显式 `AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS >= 3000` 且 `AUTO_REQUEST_QUEUE_MAX_PER_CYCLE` 只能为 5 或 6）。lead 亲自复跑新门+宝箱状态+原福利线：33/33；`tools/check-all.mjs` 退出 0、717 文件语法通过、类型致命 0/基线 0；`tools/typecheck.mjs` 退出 0。全量回归（311 测试文件、排除巨型集成测试）：**2630 tests / 2606 pass / 24 fail / 0 cancelled / 0 skipped**；较接入前 2612/2587/25 多 18 条测试且全部通过，24 条失败均属于既有红，另 1 条既有偶发 `system API supports selected-profile bulk start and stop with multi-account runtime shape` 本次通过，无新增失败。
- **实机口径**：测试号从基础控制台（仅两个 `HANDLE=0`）重启加载 `0a45c2a`，每箱独立一次：基础控制台→仅加 `AUTO_ONLY=benefit-box`、`ACTION=auto-loop`、`MAX_CYCLES=1`、`AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS=3000`、`AUTO_REQUEST_QUEUE_MAX_PER_CYCLE=5`→新进程/新 token/当前句柄唯一一次 once→严格核对→停 worker→基础控制台重启。未改任何账号设置；每箱后两号 stopped、主号未动；未重试、未超领。
- **请求与状态**：8 次 once 全部 HTTP 200 / worker exitCode 0 / completed；每次队列 5/5（`gs.usr.lazySync`×2 启动 + `gs.usrLand.refresh`×1 + `gs.benefitBox.draw`×1 + 配对 `gs.usr.lazySync`×1），接口均成功、无其它业务接口；间隔均 ≥3000ms（首箱最小 3005ms、第 2 箱 3004ms、后六箱最小 3001–3008ms，其中总第 3 箱仅核对 ≥3000ms）。`runtime/system/benefit-box-gate` 唯一状态文件 attempts 由 1 逐次增到 8，旧记录未改，8 条均 `phase=confirmed`、`confirmed=true`、`drawRequests=1`、`pairedSyncRequests=1`，`availableCount`/`drawCnt` 依次 8→7→6→5→4→3→2→1→0；领完后 `canReceive=false`、pending 0。
- **逐箱可见资源变化**（同口径前后同步；合计仅能证明这些可比字段）：总第 1 箱元宝 +2；第 2 箱水滴 +9；第 3 箱元宝 +3；第 4 箱可比字段全 0；第 5 箱金币 +284；第 6 箱可比字段全 0；第 7 箱金币 +380；第 8 箱元宝 +3。第 4、6 箱已在服务端消耗名额并 confirmed，但现有可比字段未见变化，可能为未纳入可比摘要的物品，不能计作现金收益、也不追发探测确认。
- **8 箱合计可见净增**：金币 85285→85949（**+664**）、元宝 1307→1315（**+8**）、水滴 629→638（**+9**）；珍珠 7940、花坊币 609、丝缎 50、建材 0、雇佣书 80 均未变。加速卡等未在 sync/status 可比字段中，不估算、不计收益。
- **结束状态**：基础控制台仅两个 `HANDLE=0`，两号 stopped、主号/设置未动，账本 availableCount 0 / canReceive false；无剩余今日宝箱可领，停止本项，不重复运行空转。
