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

## 追加：per-profile opt-in（2026-12-30，仍为离线实现）

- 范围：只实现独立账号键 `businessRejectionBreakerEnabled`（默认 `false`）和正式启动读取链路；未调用真实 settings HTTP/CLI、未启停43722或 worker、未连接账号、未请求、未写生产档案、未 commit。测试只在 `os.tmpdir()` 建临时 settings 文件并在 after 清理；证据在未跟踪 `runtime/tmp/session-rejection-breaker-r65/`。
- 先红：新增 `work/repeated-business-rejection-profile-option.test.mjs` 后先跑 → **1 test / 0 pass / 1 fail / exit1**（读取器尚无新 getter，`profile-optin-red.tap`）。未为了变绿删断言。实现后首跑 4/5，仅测试的基线期望漏了 admin normalize 自动补的 legacy alias，修正期望为 `normalizeAdmin({})` 后 **5/5 pass / exit0**（`profile-optin-green.tap`）。
- 实现：两套 defaults 默认 `false`；worker/admin normalize 均 `=== true`；admin merge 显式键只收 JSON 布尔，否则 `INVALID_PROFILE_SETTINGS`/400；`PROFILE_SETTING_INPUT_KEYS`、前端 `PROFILE_SETTINGS_CANONICAL_KEYS`、availability（wired:true）同步。读取器新增 `isBusinessRejectionBreakerEnabledForProfile()`，每次从 `readProfileAutomationSettings()` 取归一化值严格判 true；主文件只在模块初始化建 breaker 时调用它，旧 env helper 与旧 env 单测一并移除，保留 state path 环境覆盖。未添加专用表单控件或改动奖励默认。
- 首层测试更新：旧 breaker 单测 14→13（删除已失效的旧 env 开关测试，新5项专门接管 opt-in 覆盖）；原集成5、loop1、新5 合计 **24/24 pass / exit0**（`profile-optin-all-breaker.tap`）。新子进程测试实证：目标 settings `true` 的新 Node worker getter 为 true；另一文件 `false`、文件缺失、字段 `"true"` 即使 `AUTO_BUSINESS_REJECTION_BREAKER=1` 全为 false。主文件初始化 `enabled` 使用 profile getter，不读旧 env。
- 设置相关9文件回归：首跑 **129/131 pass / 2 fail / exit1**（`profile-optin-settings-regression.tap`）——恢复已接入的客户端 canonical 键列表后（不是改绿断言）转 **131/131 pass / exit0**（`profile-optin-settings-regression-green.tap`）。含 availability、protocol、client、service、v2 store、transaction state/results、runtime profile settings。
- 更广 store/启动回归8文件：首跑 **91/94 pass / 3 fail**（`profile-optin-store-settings-regression.tap`），都是全量 settings 旧期望快照未含新 canonical 默认键；在 `system-profile-store-persistence.test.mjs`、`system-server-start-settings.test.mjs` 的期望对象补 `businessRejectionBreakerEnabled:false`（同步把 `system-process-manager.test.mjs` 的持久快照补同键；纯 expected fixture，不降断言、不改请求业务语义）后 **94/94 pass / exit0**（`profile-optin-store-settings-regression-green.tap`）。再跑 process-manager/start-coordination/reset-cleanup 4文件 **49/49 pass / exit0**（`profile-optin-runtime-more-regression.tap`）。
- 固定既有11文件复跑：**75 tests / 69 pass / 6 fail / exit1**（`profile-optin-fixed11-after.tap`），六个既有失败测试名称/数量与原 `fixed11-after.tap` 基线相同，无新增失败；未修这些既有红。
- 最终门禁：`npm run typecheck` exit0，共4081诊断/忽略4075+查询串6/致命0、基线0（`profile-optin-typecheck.txt`）；`npm run check` exit0，语法 **780 文件**通过，类型 fatal0/基线0；`git diff --check` exit0（`profile-optin-check.txt`）。未运行全仓所有慢测试。

## 追加后的风险 / 未实机

- 旧 `AUTO_BUSINESS_REJECTION_BREAKER=1|true` 故意不再有效，是兼容性变化；若运维脚本仍依赖它，必须切到只对测试号的官方 settings。没有回退旧 env 的隐式兜底。
- 控制器 `enabled` 启动时固定，settings 改动不热更新；operator 须按正式流程启动测试号新进程。没有专用界面开关，官方 API 可读写且 GET 可核验；本轮未实际调用。
- 已开 guard 独立于设置，`false`/重启不清；需按 notes 的批准后 stop→确认→reset→人工启动。真实官方设置/新进程启动/自然复发均待 lead 另批；自动测试只证明代码路径与离线子进程行为，不宣称测试号已实机启用或已验证收益。
