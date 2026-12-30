# 进度：持续业务拒绝第一层熔断（2026-12-30）

已读手册：`AGENTS.md`；`docs/guides/workflow.md`、`automation.md`、`safety.md`、`code-gates.md`、`splitting.md`、`README.md`（当前版本全文）；已读原 `plan.md`（保留背景）、12-30最新 `runbook.md`、`session-expired-auto-relogin` 三份文档及当前主文件/网关/记录器/loop/心跳源码。

## 边界

- 仅离线实现第一层；未连接账号、未跑 once/loop、未启停 worker/43722、未碰 runtime 游戏数据/主号、未联网、未 git add/commit/push。未实施自动重登/恢复/重启。
- 实现前 golden 在 `runtime/tmp/session-rejection-breaker-r65/`：主文件2424行/102614B/SHA-256 `1a741651…65c7`；另存 gateway core、超时包装、error ledger、loop、package-green golden。

## TDD 红→绿（真实数字）

- 先写新纯测试 `work/repeated-business-rejection-breaker.test.mjs`，模块尚不存在：`node --test --test-reporter=tap …` → **1 test / 0 pass / 1 fail / exit1**（`red-module.tap`）。实现后首跑10/13 pass，修代码遗漏（顶层 category=experience-guard 的 error 若带 errMsg5000不得计数）及2处测试夹具错误，不改验收阈值，最终 **14/14 pass**（含 reset CLI；`unit-final.tap`）。
- 先写集成 `work/repeated-business-rejection-integration.test.mjs`，gateway尚无 requestGate/记录器未接观察：**4 tests / 0 pass / 4 fail / exit1**（`red-integration.tap`）。实现 core/记录器后首跑3/4 pass，修正夹具（经验保护原样 throw 是既有语义，不要求吞错），最终 **5/5 pass**（`integration-green.tap` 为4项版；随后追加生产wrapper第5项并单跑通过）。
- 先写 `work/repeated-business-rejection-loop.test.mjs`，driver忽略注入breaker：**1 test / 0 pass / 1 fail / exit1**（`red-loop.tap`）；实现guard-open纯等待分支后 **1/1 pass**。
- 最终三个新测试文件合跑：**20 tests / 20 pass / 0 fail / exit0**（`new-tests-final.tap`）。覆盖13纯单元+reset CLI、5 gateway/记录器集成（含真实生产wrapper）、1 loop跨重启多轮。

## 实施文件与接线

- 新增 `work/repeated-business-rejection-breaker.mjs`：纯状态机+心跳旁证+原子持久化+reset API。只有结构化 errMsg.code=5000 默认eligible（数值或纯数字字符串）；错误分类为其它 category 或 experience-guard/action-blocked 一律不计；普通 code12/301/其它/文本/超时不计。签名=`sha256("structured-business-rejection:v1:5000")`前12位，不存原文/args。
- 新增 `work/repeated-business-rejection-breaker-reset.mjs`：唯一人工 reset CLI，仅显式运行才删guard，输出固定枚举、不打印路径/账号；worker/loop/心跳不会调用。
- `work/account-command-gateway-core.mjs`：可选 `requestGate`，仅在队列操作内、限流acquire/request boundary前调用 `assertCanSend(iface)`；null默认完全原路径。`work/automation-experience-guard-ws.mjs` 生产gateway透传 `options.repeatedBusinessRejectionBreaker`。
- `work/cycle-error-ledger-line.mjs`：可选 `businessRejectionBreaker/getTimeAuthority`；通用business-rejected记账后喂观察器，达阈值在返回fallback前同步打开并写 `businessRejectionBreakerOpened`；专用阻断错误走 `request-blocked` 脱敏枚举并记moduleHealth固定fingerprint；不吞session/timeout/exp原有rethrow。
- `work/inspect-garden-dryrun.mjs`：模块期创建一轮实例；runGardenCycle开始 `beginCycle` 并在已open时直接返回（零请求）；recorder接breaker和当前 `$timeAuthority`；mainInternal在登录/网络前检查持久guard（open：loop类纯等待、once直接return），生产gateway options与driver context注入；不改正常业务调用/顺序/间隔/默认。
- `work/regular-auto-loop-line.mjs`：guard open时每轮 `businessRejectionBreakerHeld` 脱敏枚举并跳过ensureMailList/runGardenCycle/waitWithOnlineHeartTick（纯 `waitForAutomationDelay`，不重连/不重启）；未打开时原分支照旧。
- `work/system/package-green.mjs`：merge-pkg只登记新breaker模块1条（reset CLI非运行闭包未加入）。

## 验证结果

- 新测试合跑：**20/20 pass，exit0**。
- 相关既有11文件（7 gateway套件 + cycle-error-ledger + dryrun-source-bundle + dryrun-callsite-arity + system-package-plan）：merge后 **78 tests / 78 pass / 0 fail / exit0**（`related-existing-final.tap`）。此前未登记时仅 package-plan 1红，merge后消失，其它既有未改。
- 既有固定11文件（含新模块旧测试与6个known red）：**75 tests / 69 pass / 6 fail / exit1**，失败名单与既定基线逐项相同，无新增红（`fixed11-after.tap`）。6项为之前已记录既有红，本任务未修、不宣称全绿。
- `npm run typecheck`：致命0/基线0，exit0（4075诊断中4069忽略、6查询串误报）。
- `npm run check`：语法检查779个文件通过，类型致命0/基线0，exit0；`git diff --check` exit0。本轮未运行完整全仓慢测试，不把未运行的套件称通过。

## 残余风险与未做

- 计数源是 `createCycleErrorRecorder` 实际记到的已发生业务拒绝（模块=errorStep）；被业务模块内部吞掉、从未上报的错误不计，所以个别路径可能更晚触发（偏保守、不会误发）。5000 为默认唯一 eligible 码；其它结构化码是否纳入后续需证据。
- 心跳只是同期旁证，不是前置；旁证缺失不阻止阈值触发（按lead取证修正）。
- 持久化写失败时本进程立即保持停发，但若随后立即崩溃且磁盘始终不可写，无文件可让新进程识别（不可能在不可写磁盘持久记录）；损坏guard则fail-closed。
- 常规loop及主入口已接；其它专用 AUTO_ONLY 模式若自行捕获5000、不经过本recorder则不累计；所有经account gateway的请求在guard已打开后仍会被发送闸门拦下。需后续如扩展专用模式另立小任务。
- 自动“已验证官方新会话回传清guard”未实现；当前只能人工显式reset。未实机、未证明自然复发下的实际请求数下降；需另批在测试号自然复发或等待时观察，不能人工制造。
