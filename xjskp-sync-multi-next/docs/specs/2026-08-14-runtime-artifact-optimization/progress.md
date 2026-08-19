# 进度记录

Status: Task 6 Partial / Performance Gate Pending

> 用户已于 2026-08-14 通过“按计划进行”重新确认修订方案。Task 1～Task 5 已完成；当前只允许进入 Task 6。真实服务、账号停止和历史文件清理仍未授权。

### 独立分支与修订门禁

- 已在 `master` 创建实施前基线提交 `6a1b0cd72665c5c709f762cd805108427e52921e`；
- 已从该基线创建 `codex/runtime-artifact-optimization` 分支；
- 用户明确要求方案修改和后续实现必须在新分支进行，并先写入文档；
- 当前只更新文档中的分支、基线和 Pre-Task 0 门禁，未修改业务代码；
- 客观审计发现的方案缺口尚未关闭，Task 1 状态由 Ready 改为 Blocked。

## 2026-08-14

### 需求重置

- 用户否定了脱离代码和运行产物的旧方案，要求先完整整理需求并以客观证据重新分析。
- `requirements.md` 将需求收敛为 R-01～R-14，明确游戏交互、自动同步与系统运行日志不可改变。
- 删除把 SSE、`runId`、修订号、固定 1 秒/5 秒指标、数据拆分和预设降幅当作既定需求的做法。

### 现状核查

- 锁定目标目录为 `xjskp-sync-multi-next`，未混用相邻 checkout。
- 核查状态生成链：缓存状态任务默认约每 5 秒调度一次，`writeStatusDocuments` 会生成 JSON、HTML 和 Markdown。
- 核查异步写入链：当前 latest-wins writer 支持临时文件清理和 flush，但调用方无法获得每个目标文件的明确提交结果。
- 核查控制台链：页面存在约 5 秒轻量刷新；启动、账号选择和动作后会读取完整状态；服务端 `/status` 从磁盘产物读取并使用 ETag。
- 核查生成 HTML：页面内存在 1 秒倒计时定时器，因此即使磁盘文件不再变化，已打开页面仍可继续变化。
- 核查进程链：停止会等待 Worker 退出；Worker 在 `finally` 中 flush，但当前 readiness 日志与实际文件全部提交之间没有可验证的一致完成语义。

### 生产运行产物核查

- 只读统计时，`runtime/status` 共 341 个文件、387,660,881 字节；其中 249 个临时文件约 376.8 MiB，最新临时文件时间为 2026-08-11 16:30。该存量只能证明历史积压，不能直接证明当前 writer 仍持续泄漏。
- `runtime/logs` 共 471 个文件、约 1.720 GiB。依据 R-03，本方案只记录现状，不修改日志逻辑、内容、级别、格式、写入时机或保留策略。
- “言若”样本的主要产物约为：garden JSON 1.70 MiB、HTML 167 KiB、Markdown 79 KiB、order JSON 156 KiB。
- 活跃期两次 JSON 快照在约 10 秒内有 114 个字段变化，包含更新时间、调度计数、资源和倒计时等；因此不能把“文件变化”直接等同于“业务变化”。
- 账号退出后，对 garden JSON、HTML、Markdown 和 order JSON 的多次 mtime、长度与哈希采样均保持不变。
- 浏览器只读验证中，账号退出且磁盘静止后，已打开 HTML 的倒计时仍从“13分45秒”变为“13分43秒”，直接证明页面自身定时器会破坏停止后静止要求。
- 核查期间“言若”账号因会话失效自然退出：`reason=session-expired`、`category=login-state`、`exitCode=42`、`desiredState=stopped`、恢复被阻止。本次未触发该退出，也未恢复账号。

### 方案冻结

- `requirements.md`：状态改为 Frozen，作为唯一需求基线。
- `spec.md`：按现有数据链、写入链、控制台链和停止链重写，不预设尚未证明的技术机制。
- `tasks.md`：拆为 Task 1～Task 6；后续必须一次只执行一个 Task。
- `acceptance.md`：建立自动验收、浏览器人工验收和需另行授权的真实运行验收边界。
- `notes.md`：记录证据、已确认设计决策、待实施验证项和被排除的旧假设。

### 当前状态

- 需求和实现方案已经用户确认并冻结。
- 本阶段只修改上述规格文档，未修改业务代码。
- 未启动、停止、恢复或重启服务及真实账号。
- 未清理生产日志、状态产物或历史临时文件。
- 未运行产品自动测试；所有实现验收仍为 Not Executed。

### 下一步

先在当前独立分支完成 Pre-Task 0 的方案修订并提交用户复核。只有方案重新确认且用户明确授权“执行 Task 1”后，才开展业务护栏测试和外围基线固化；Task 1 验收完成前不进入后续 Task。

## 2026-08-14 Pre-Task 0 文档审计执行记录

### 当前 Task

- Pre-Task 0：已完成文档修订，等待用户重新确认；Task 1～6 仍阻塞。
- 当前分支：`codex/runtime-artifact-optimization`。
- 当前 HEAD：`2a54b3f2528fbee0b1bcec44aca8cc616fdc6e14`；与 `master` 基线 `6a1b0cd72665c5c709f762cd805108427e52921e` 的共同祖先为该基线。

### 已修改文件

- `docs/specs/2026-08-14-runtime-artifact-optimization/spec.md`
- `docs/specs/2026-08-14-runtime-artifact-optimization/tasks.md`
- `docs/specs/2026-08-14-runtime-artifact-optimization/acceptance.md`
- `docs/specs/2026-08-14-runtime-artifact-optimization/progress.md`
- `docs/specs/2026-08-14-runtime-artifact-optimization/notes.md`
- 冻结的 `requirements.md` 未修改；业务代码未修改。

### 已运行命令和只读证据

- `git rev-parse`、`git merge-base`、当前分支和目标范围 `git diff`：分支/基线符合要求，目标业务代码此前无 tracked diff。
- `Get-FileHash -Algorithm SHA256`：相关源码哈希已写入 `notes.md`。
- `GET http://127.0.0.1:43722/api/runtime`：只读取得实例、active/desired、恢复状态和运行计数；未发出启动、停止、重启或账号请求。
- 递归统计 `runtime/status` 和 `runtime/logs`：只读记录当前数量/字节数，未删除、改写或清理任何文件。

### 当前结论

- 已关闭六类方案审计缺口：garden/order 分链鲜度、时间业务边界、提交真值顺序、及时性测量、HTML/控制台订阅边界、性能 Gate。
- 文档一致性/差异检查已通过并已写入验收；A27 仍需用户重新确认，不能进入 Task 1。

### 下一步

Task 1 已完成；下一步严格只进入 Task 2，先为异步提交真值写稳定失败测试。Task 2 前不得修改控制台读取或真实运行状态。

## 2026-08-14 Task 1 执行记录

### 当前 Task

- Task 1：已完成；Task 2：待执行。
- 用户确认：本轮消息“阅读该目录，按计划进行”解除 Pre-Task 0 重新确认门禁。

### 已修改文件

- `work/runtime-artifact-baseline.mjs`
- `work/runtime-artifact-baseline.test.mjs`
- `docs/specs/2026-08-14-runtime-artifact-optimization/spec.md`
- `docs/specs/2026-08-14-runtime-artifact-optimization/tasks.md`
- `docs/specs/2026-08-14-runtime-artifact-optimization/acceptance.md`
- `docs/specs/2026-08-14-runtime-artifact-optimization/progress.md`
- `docs/specs/2026-08-14-runtime-artifact-optimization/notes.md`

未修改 `work/` 业务实现、服务配置、日志、状态产物和账号数据。

### 已运行命令和结果

- `npm run check`：通过。
- `node --test work/runtime-artifact-baseline.test.mjs work/automation-game-contract.test.mjs work/account-scheduler.test.mjs work/status-doc-write.test.mjs work/order-status-document.test.mjs work/automation-stop.test.mjs`：35/35 通过。
- `node --test --test-name-pattern="(waitWithOnlineHeartTick|refreshStatusSnapshot|reopenGameWsSessionWithRetry)" work/inspect-garden-cycle.test.mjs`：14/14 通过。
- `git diff --check`（目标范围）：通过；Git 的 LF/CRLF 提示不是差异错误。
- 曾尝试把完整 `inspect-garden-cycle.test.mjs` 与其他命令并行运行，120 秒工具上限超时并产生 `EPIPE`；该次未计入通过，随后拆分定向测试并通过。

### Task 1 结果

- 新增离线指标采集器，覆盖产物构建/逻辑字节/实际替换/耗时/队列、完整读取文件数/解析/响应/渲染、生命周期延迟/丢失/重复、游戏请求重试/失败和日志字节。
- 生产 `.mjs`（排除测试和游戏包目录）中 55 个游戏接口引用与冻结 contract 55 项完全一致。
- 心跳请求参数 `{}`、统一 `requestSync` 转发、心跳调度、WebSocket 错误分类、系统日志 tee 具备稳定源代码护栏。
- 夹具自检固定输出：3 次构建、195 逻辑字节、9 次替换、队列峰值 1；1 次完整读取、2 文件、2 次解析、256 字节、1 次渲染；事件到 DOM 40 ms。该数值只证明夹具可重复，不代表真实性能。

### 当前结论

Task 1 验收条件已满足。业务交互/同步/日志当前只完成修改前护栏和测量基础，未完成优化前后等价对比；真实运行、长时间性能和浏览器验收仍未授权/未执行。

### 下一步

进入 Task 2：先为异步 writer 的逐目标 `committed/failed/superseded/unknown` 结果写失败测试，再做最小实现；不进入 Task 3～6。

## 2026-08-14 Task 2 执行记录

### 当前 Task

- Task 2：已完成；Task 3：待执行。
- 本轮只处理异步提交真值、业务指纹抑制和等待阶段固定产物写入；未进入控制台读取、首次完整落盘真实性或页面停止静止改造。

### 修改文件

- `work/system/latest-atomic-writer.mjs`
- `work/status-artifact-writer.mjs`
- `work/status-artifact-fingerprint.mjs`
- `work/system/automation-worker.mjs`
- `work/inspect-garden-dryrun.mjs`
- `work/order-status-document.mjs`
- `work/system/package-green.mjs`
- 相关 writer、指纹和打包计划测试

### 已运行命令和结果

- `npm run precheck`：通过。
- `npm run check`：通过。
- `node --test work/latest-atomic-writer.test.mjs work/status-artifact-fingerprint.test.mjs work/status-doc-write.test.mjs work/order-status-document.test.mjs work/system-package-plan.test.mjs work/runtime-artifact-baseline.test.mjs work/automation-game-contract.test.mjs work/account-scheduler.test.mjs work/automation-stop.test.mjs`：54/54 通过。
- `node --test --test-name-pattern="(runGardenCycle writes compact loop logs while keeping full status documents|waitWithOnlineHeartTick syncs fresh status documents every five seconds without running cycle actions|waitWithOnlineHeartTick writes loop refresh snapshots without overwriting last action flow|waitWithOnlineHeartTick handles near-mature flowers during status refresh)" work/inspect-garden-cycle.test.mjs`：4/4 通过。
- `git diff --check`：通过。

### 当前结论

- 纯时间、倒计时和外围调度字段不再触发三类 garden 产物及 order 产物的实际替换；成熟等业务状态字段仍保留在指纹中，边界变化可触发提交。
- `committed/failed/superseded/unknown` 结果已可逐目标观测，错误结果不会推进成功指纹。
- 游戏接口/参数、心跳和系统日志护栏保持通过；本轮未执行真实运行和性能 Gate P2。

### 下一步

严格进入 Task 3：先写首次完整落盘、部分目标失败、迟到写入和停止封口的稳定失败测试；不得修改控制台完整读取策略。

## 2026-08-14 Task 3 执行记录

### 当前 Task

- Task 3：已完成；Task 4：待执行。
- 本轮只处理首次完整落盘真实性、分链完成状态和停止写入封口；未修改控制台完整读取策略。

### 修改文件

- 新增 `work/runtime-artifact-completion.mjs`、`work/runtime-artifact-completion.test.mjs`。
- 修改 `work/status-artifact-writer.mjs`、`work/inspect-garden-dryrun.mjs`、`work/system/automation-worker.mjs`、`work/system/process-manager.mjs`、`work/system/latest-atomic-writer.mjs` 及对应 writer/停止/打包计划测试。
- 保持 Task 1/Task 2 用户已有改动和工作区外层脏状态不变。

### 已运行命令和结果

- 失败优先证据：新增测试在实现前分别因缺少 completion 模块和 stopped rename 被错误视为 `committed` 而失败；实现后同一组测试通过。
- Task 3 定向回归：104/104 通过，0 failed/cancelled/skipped。
- `npm run precheck`：通过。
- `npm run check`：通过。
- 目标范围 `git diff --check`：通过；LF/CRLF 提示不构成差异错误。

### Task 3 结果

- garden 首次完整状态要求 JSON、HTML、Markdown 三个目标本次均 `committed`；order 的 JSON 独立汇总，不以另一条链成功替代。
- Worker 的 ready 发布等待首个 garden 完整提交；部分失败、结果不确定或迟到回调保持未就绪/被替代状态，active-task 可审计记录分链结果。
- 停止流程在 Worker 最后 flush 后封口；process fallback 只清理约定的状态临时文件，保留无关临时文件。
- 未启动、停止、恢复或重启服务和真实账号，未清理正式 runtime 产物。

### 下一步

严格进入 Task 4：为控制台轻量状态、五类完整读取、迟到响应隔离和恢复提示先写失败测试；不得提前进入 Task 5/6。

## 2026-08-14 Task 4 执行记录

### 当前 Task

- Task 4：已完成；Task 5：待执行。
- 本轮只处理多账号控制台轻量状态、五类完整读取、恢复提示、读取代次保护和 full status 兼容投影；未进入独立 HTML/控制台停止后静止改造。

### 失败优先与实现

- 先新增回归并确认旧实现失败：稳态轮询额外请求选中账号 `/status`，首次打开没有 `full=1`/触发原因，运行传输失败不可见，普通动作会完整读取。
- `refreshLive()` 改为只请求 `/api/runtime`；五类完整读取使用 `first-open`、`manual-refresh`、`account-switch`、`first-complete`、`browser-reconnect` 五个显式触发值，并携带读取代次。
- 启动确认要求本次运行 garden 首次完整落盘后才执行 `first-complete` full read；普通动作、设置保存、停止和稳态轮询只更新轻量/账号列表状态。
- 断线状态显示“状态不再实时”，首次恢复先更新轻量运行态，再为当前账号完整读取一次；服务端 full status 增加 `projection`、`revision`、`readMeta`，页面显示可证明的读取来源。
- 完整读取失败清空当前账号最新 projection 并保留失败元数据；账号切换和刷新响应按 generation 丢弃迟到结果。

### 已修改文件

- `work/system/public/app.js`
- `work/system/server.mjs`
- `work/system-public-app.test.mjs`
- `work/system-server.test.mjs`
- 本目录 `tasks.md`、`progress.md`、`acceptance.md`、`notes.md`

### 已运行命令和结果

- `node --test work/system-public-app.test.mjs work/system-server.test.mjs`：85/85 通过；覆盖稳态零 `/status`、五类触发、恢复去重、普通动作、启动后首次完整落盘、读取失败、账号切换和服务端 full 兼容。
- `npm run precheck`：通过。
- `npm run check`：通过。
- 目标范围 `git diff --check`：通过；LF/CRLF 提示不构成差异错误。

### 当前结论

- Task 4 完成条件在离线 fake DOM/服务端夹具中满足：稳态不再完整轮询，五类触发可审计且恢复去重，读取失败不标记旧数据为本次最新，传输状态可见。
- 未启动、停止、恢复或重启服务和真实账号，未清理正式 runtime 文件；浏览器人工验收、正式 runtime 性能 Gate 和全量 `npm test` 仍未执行。

### 下一步

严格进入 Task 5：先为独立 HTML 和控制台账号专属倒计时/订阅停止补稳定失败测试，不进入 Task 6。

## 2026-08-14 Task 5 执行记录

### 当前 Task

- Task 5：已完成；Task 6：待执行。
- 本轮只处理独立 HTML 的终止静止、运行页轻量生命周期订阅清理和控制台账号专属动态边界；未启动、停止或重启真实服务/账号。

### 修改文件

- `work/inspect-garden-dryrun.mjs`
- `work/status-page-stop.test.mjs`
- `work/system-public-app.test.mjs`
- 本目录 `tasks.md`、`progress.md`、`acceptance.md`、`notes.md`、`spec.md`

### 失败优先与实现

- 终止页回归先在旧实现上失败，证实页面仍含 meta refresh、`.countdown` DOM 查询和 1 秒定时器。
- 终止状态生成 HTML 时不再输出刷新 meta、倒计时脚本或页面订阅。
- 运行页仅以 `/api/profiles/:id/status?full=0` 读取 compact lifecycle 状态；收到停止/会话失效/退出后移除 meta refresh，清除倒计时和 lifecycle timer。页面倒计时仍依据已有绝对截止时间，不读取完整 JSON。
- 控制台保持单一全局 `/api/runtime` 轻量定时器，不增加账号专属 timer；其既有稳态只读 runtime 的回归继续通过。

### 已运行命令和结果

- `node --test work/status-page-stop.test.mjs`：3/3 通过。
- `node --test work/system-public-app.test.mjs`：53/53 通过。
- `node --test work/system-server.test.mjs`：33/33 通过。
- `node --test work/automation-stop.test.mjs`：15/15 通过。
- `npm run precheck`、`npm run check`、`git diff --check`：通过。
- `node --test work/inspect-garden-cycle.test.mjs` 曾运行约 100 秒仍无 TAP 输出，按工具时限主动终止，未计入通过；本轮没有把它误报为绿色。

### Browser 与授权边界

- Browser 只读基线：控制台身份、DOM、截图和 error/warn 日志检查通过。
- 当前 loopback 服务已有两个真实账号运行；没有点击停止、切换运行态或修改账号，因此“真实账号停止后的浏览器人工验收”仍待单独授权。

### 当前结论

Task 5 的离线生成/页面脚本/控制台边界满足；浏览器真实终止流、全量 `npm test` 和性能 Gate 仍未完成。下一步只进入 Task 6。

## 2026-08-14 Task 6 执行记录

### 当前 Task

- Task 6：已完成实现、离线测量和全量回归；性能 P2 门槛仍待确认，不将本 Task 标记为完全完成。
- 本轮新增 Task 6 只读诊断夹具和测试，并将 `system-ui-copy` 断言对齐当前模块边界；未改变生产运行逻辑、真实运行状态或历史文件。

### 已修改文件

- `work/runtime-artifact-task6.mjs`
- `work/runtime-artifact-task6.test.mjs`
- `work/system-ui-copy.test.mjs`
- 本目录 `tasks.md`、`acceptance.md`、`progress.md`、`notes.md`

### 离线同夹具测量

- Task 1 同口径 15 秒/5 秒夹具：固定投影基线为 3 次构建、195 逻辑字节、9 次实际替换；优化后稳态为 0 次构建、0 字节、0 次替换。
- 两侧游戏请求、系统日志、首次完整读取（1 次/2 文件/2 次解析/256 字节/1 次渲染）和首次完整落盘到 DOM 延迟（40 ms）一致。
- 当前进程资源采样（一次 100 ms 离线采样，仅作环境快照）：RSS 42,479,616 B，heapUsed 5,140,664 B，事件循环 p95 25.149439 ms；未据此判定性能目标。

### 临时文件与同类入口 dry-run

- 当前服务只读快照：`instanceId=81ec0a27-2abb-464b-9d3e-ef46d99f0445`，PID `34576`，端口 `43722`，`runningCount=1`；运行账号 `2088412652822060`，另有账号 `2088802400753333` 为 stopped。未发出控制操作。
- `runtime` dry-run：251 个 `.tmp`、376,788,399 B；`status` 249 个/376,788,146 B，`system` 2 个/253 B。所有候选只标记 `retain-until-authorized`，安全删除列表为 0，未删除文件。
- 入口清单覆盖：账号/设置/desired-run/active-task/last-exit/experience-guard、garden/order/team-order/log 产物、独立 HTML 计时器和 compact lifecycle 订阅、控制台单一 `/api/runtime` 定时器、完整 `/status` 五类触发、writer/flush 队列与临时文件；没有实施文件拆分、Buffer 复制缩减或日志策略变化。

### 验证结果

- `npm run precheck`：通过。
- `npm run check`：通过。
- Task 6 相关定向回归：16/16 通过。
- `git diff --check`：通过。
- `work/system-ui-copy.test.mjs`：20/20 通过；断言已对齐 `special-order-view.js` 的模块化展示和实际队列标签。
- `npm test -- --test-reporter=dot`：全量回归退出码 0；包含约 383 秒的 `inspect-garden-cycle.test.mjs` 全文件运行。
- 之前未启动、停止、恢复或重启服务/账号，未清理正式日志、状态产物或历史临时文件；该历史记录不包含 2026-08-15 的已授权现场采样。

### 当前结论

Task 6 的离线测量、临时文件 dry-run、入口覆盖和全量回归已完成；2026-08-15 已补充授权现场采样，真实浏览器停止流未执行，启动“迅速”仍待用户确认，因此 Task 6 保持 Partial / Performance Gate Pending。

## 2026-08-15 Task 6 P2 与并发准入修订

### 用户确认

- P2 目标：所有自动任务完全无卡顿，启动循环、停止任务均迅速响应。
- 用户授权开始多账号长时采样；不接受默认账号在线上限。

### 根因与修改

- 代码证据确认旧实现 `DEFAULT_MAX_PARALLEL_TASKS = 3`，`start-admission.mjs` 和 `server.mjs` 会拒绝超过 3 个账号。
- 默认值改为不限（runtime/API 使用 `maxParallelTasks=null`）；显式 `XJSKP_MAX_PARALLEL_TASKS` 或 runner 注入正整数时仍限流，同账号重复启动保护不变。
- 批量启动从逐个 `await` 改为 `Promise.all` 并行等待；新增并发回归验证四账号同时进入启动路径。

### 验证

- 准入、进程管理、批量 API、打包说明定向回归：106/106 通过。
- 串行全量：`npm test -- --test-concurrency=1 --test-reporter=dot` 退出码 0；`precheck`、`check`、`git diff --check` 通过。
- 最终实例 `804aefc1-f8ff-4c39-9f53-1abd75ad8ea1` / PID `23900`：两个账号约 4 分钟保持 `ready/running`，`lastProgressAt` 持续更新；批量启动约 17.3 秒，批量停止约 2.5 秒，停止后两个账号均为 stopped。

### 当前结论

默认账号上限问题已修复，稳态无卡顿和停止响应已有现场证据；启动响应仍需用户确认 17.3 秒是否满足“迅速”，因此 Task 6 保持 `Partial / Performance Gate Pending`。服务本身保持运行，账号保持停止，不执行历史文件清理。

## 2026-08-15 五账号性能现场采样

### 执行范围

- 在现有服务 `127.0.0.1:43722` 上读取五账号列表、运行态、产物和日志；不重启服务，不发起游戏业务请求，不清理 runtime。
- 按用户本轮请求对五账号执行一次批量启动尝试，并对实际可运行账号做约 100 秒稳态采样。

### 现场结果

- 服务实例 `b6113d38-ddf0-4e28-8539-a0a94110aff1` / PID `20136`；启动前 1 个账号运行，启动后 3 个账号运行。
- 第 1、5 账号启动成功，第 2 账号已在运行；第 3、4 账号因 `serverIdx=null` 被服务端按 `missing-account-server` 跳过。五账号性能测试尚未具备完整样本。
- 批量启动接口耗时约 16.9 秒。稳态采样期间 3 个账号均保持 `ready/running`，进度持续变化，`/api/runtime` 热样本约 25～48 ms。
- RSS/私有内存短时上下波动，未见可据此确认的内存泄漏；日志 512 个/约 1.85 GiB，状态 106 个/约 10.8 MiB，`.tmp` 2 个/253 B。
- 当前日志未见错误、异常、失败、超时或会话失效；周期摘要错误数为 0。两个旧 `.tmp` 与当前目标内容不一致，保留人工复核。

### 当前结论与下一步

- 当前没有证据表明第 1、2、5 账号稳态卡顿；真实五账号 Gate 被第 3、4 账号未验证区服阻断。
- 日志历史体量和旧临时文件是已确认的外围产物热点，但本轮不执行清理或策略变更；启动约 16.9 秒只作为样本记录，不自设“迅速”阈值。
- 需要用户后续授权/安排第 3、4 账号重新验证区服后，才能补做五账号现场样本；若要处理历史日志或 `.tmp`，需另行给出可恢复清理范围。

## 2026-08-15 五账号现场样本补充

### 时间线纠正

- 上一条三账号快照后，当前未再发出验证或启动控制请求；状态文件随后显示第 3、4 账号已分别完成区服验证并于约 16:58:40、16:58:50 启动。具体操作者未知，不作归因。
- 当前已形成完整五账号样本：`runningCount=5`，5 个 active-task 均 `ready/running`，`desiredState=running`，`recoveryStatus=running`，无 `lastTaskExits`。

### 五账号监控结果

- 观察窗口约 100 秒（17:06:52～17:08:33）。5 个账号的进度步骤持续变化，日志尾部每个账号均有 `cycleSummary`，`cycleErrorCount` 非零次数为 0，未发现错误/异常/失败/超时/会话失效。
- `/api/runtime` 冷点约 171 ms，热样本约 39～97 ms；RSS 约 512～584 MiB、私有内存约 571～625 MiB，短时波动正常但没有优化前对照。
- `status` 逻辑文件增加约 113 KiB，`logs` 增加约 477 KiB，`.tmp` 不增加；进程 I/O 计数器大部分采样点为 0，但存在一次大读突发，不能据此给出磁盘 I/O 降幅。

### 当前结论

- 所有账号循环任务当前正常进行，已达到“运行不退出、进度持续刷新、当前窗口无错误”的现场条件。
- “是否有效降低磁盘 I/O/内存”和“是否达到预期效率提升”暂不能判定为通过：缺少同环境优化前五账号基线，当前只能确认没有明显的固定写入膨胀和短时内存单调增长。
- 五账号保持运行，等待更长时间窗口或补采同口径优化前基线；不执行停止和历史文件清理。

## 2026-08-15 组团问题专项与延续监控

- 五账号连续约 7 分钟保持 `ready/running/running`，`runningCount=5`，无 `last-task-exits`、恢复重试或周期错误；Task 6 的正式性能 Gate 仍保持 `Partial / Performance Gate Pending`。
- 言若当前权威居民计数为 91，未达到 99/100 触发点，本次未复现“居民订单 100 次未自动组团”；现有代码在 99→100 前会先执行经验触发判定。
- 已确认的历史异常是 2026-08-11 的 `gs.orderTeam.takeOrder` 被 `experience-guard-settlement-unresolved` 跳过；2026-08-12～14 的 100 次过渡均有 `team-order-completed` 释放记录。下一次继续监控需优先捕获言若真实 99→100 的完整事件序列。
- 诸葛逸萱、叶赫那敏婷的订单状态产物继续更新时间，但居民计数为 `panel-missing`；列为独立状态来源问题，不与循环存活混同。
- 本轮未修改业务代码，五个账号和服务保持运行。

## 2026-08-15 I/O、内存与循环专项监控

- 五账号连续约 4 分钟保持运行，`lastTaskExits={}`；整体循环正常推进。
- 发现间歇性高读 I/O 峰值，采样约 586/209/94/64 MiB/s，但非持续高位；需要后续按文件/操作源继续归因，不能直接认定为状态产物重写。
- RSS 约 515～575 MiB、私有内存约 566.5～626.7 MiB；相对 31.4 GiB 物理内存约 1.85%～1.98%，暂未见整机高内存压力或持续泄漏。
- 肖寻菡第 69 周期发生一次 `flowerUpgradeError(code=301,iid=22028)`，第 70 周期已恢复 `cycleErrorCount=0`；记录为业务动作失败，不是平台循环退出。
- Task 6 性能 Gate 仍保持 `Partial / Performance Gate Pending`。

## 2026-08-15 延续监控补充

- 18:03～18:05 五账号无退出、无恢复重试，循环持续推进。
- I/O 仅观察到一次约 267 MiB/s 读峰值，其他采样接近 0；内存继续保持波动状态。
- 肖寻菡 `flowerUpgradeError(code=301,iid=22028)` 在第 81 周期再次出现，下一周期恢复；应作为独立业务错误处理。
- 言若仍为居民订单 91，组团 99→100 触发链路尚未现场复现。

## 2026-08-15 Task 6-A 实施记录

### 已实施

- `work/game-release-version.mjs`：增加按 rootDir 的活动 release 成功结果缓存；缓存命中前只检查活动指针和必要 bundle 文件的 size/mtime/ctime；指针激活、恢复、文件变化或校验失败会失效并重试；自定义 `fsModule` 仍保持隔离读取，不复用生产缓存。
- `work/status-format.mjs`：增加花名映射按路径和文件 metadata 的缓存；缺失文件不缓存，文件内容变化后重新解析，并返回浅拷贝避免调用方修改缓存。
- `work/inspect-garden-dryrun.mjs`：在一次循环中复用花名映射到订单、顾客、宫廷、等待刷新和状态文档路径；共享映射从结构化摘要中剥离，避免把整张名称表写入日志/汇总。
- 未修改游戏请求、业务决策、订单/组团判定、同步周期或系统日志触发链；未重启当前五账号运行实例，因此新代码尚未作用于当前 PID `20136`。

### 离线验证

- 源码语法检查：3 个修改后的 `.mjs` 文件通过 `node --check`。
- release/status/writer 定向回归：18/18 通过。
- 循环行为定向回归：5/5 通过，覆盖权威快照复用、普通居民订单门禁、组团保护上下文、水车阈值和单步循环隔离。
- 修复摘要名称表泄漏后，循环摘要输出不再包含 `flowerNames` 大对象；`git diff --check` 待本轮文档更新后最终复核。

### 当前状态

- Task 6-A 代码实施完成，离线回归通过。
- 正式运行性能 Gate 仍 Pending：必须在受控重启后用同一五账号集合做至少一轮同口径前后采样，确认 ReadBytes/ReadOperationCount、RSS/Private Memory、周期进度和错误率；本轮未自行重启服务或账号。

## 2026-08-15 Task 6-A 优化后现场 20 分钟采样

- 已按受控步骤停止旧服务，并通过可见独立终端启动新服务；新实例 PID 21988、instanceId 7976336f-c210-4733-bc8f-025f0a975fbb，五个原账号于 19:55:43～19:55:48 全部达到 ready，首轮 garden 三目标均 committed。
- 优化后采样窗口为 19:57:02～20:17:00，40 个约 30 秒采样。五账号起始全部运行；期间 2088802404219277 和 2088612249017721 因 session-expired/exitCode=42/login-state 退出，按用户确认记为正常会话失效；前者后续自动恢复，后者最终为 stopped/blocked。其余应运行账号持续推进。
- 进程读 I/O 最大 516.87 MiB/s，平均采样速率 39.82 MiB/s，>=50 MiB/s 为 6/40；写入最大 3.37 MiB/s、平均 0.19 MiB/s。对照此前五账号窗口最大 1,052.4 MiB/s、27/40 个高读点，峰值约下降 50.9%，高读点数量约下降 77.8%；这不是总 ReadBytes 降幅结论，因为旧窗口未保留可加总的每点速率。
- RSS 357.5～530.3 MiB、Private Memory 387.4～577.9 MiB，未见单调增长；由于本窗口中途出现正常会话失效，不能把绝对内存差异直接归因于缓存优化。
- 收口解析新日志中的 cycleSummary 共 136 条，非零 cycleErrorCount 为 0；另有少量 WS timeout/会话失效日志，但没有形成持续循环错误。高读峰仍无法仅凭进程级计数器归因到单一动作，需文件/线程级追踪继续拆分。

### 现场结论

- release/花名缓存已在新实例加载并产生预期方向的读 I/O 改善：高读峰幅度和频次均低于优化前窗口。
- 业务循环验收：除用户确认的正常会话失效外，运行中的账号持续推进，状态摘要无非零周期错误。
- Performance Gate 仍 Pending：缺少优化前可加总 ReadBytes/ReadOperationCount 与优化后同口径总量，不能宣称总 I/O 已下降 80%；需继续采集或补充更细粒度文件/线程级计数。

## 2026-08-15 第二轮 20 分钟正式运行监控

- 窗口：`18:34:24～18:54:09`，40 个采样，约 19.8 分钟；服务 PID `20136`，`runningCount=5` 全程保持。
- 肖寻菡在窗口开始前已由运行平台恢复为 active；窗口内未再次退出。收口五个账号 `lastProgressStep` 均持续变化，五个 `garden-status.json` 的 `cycleErrorCount=0`。
- 资源：RSS `525.0～632.5 MiB`，Private `570.7～677.0 MiB`；无短时单调增长。I/O 最大 `1,052.4 MiB/s`，其中读 `1,049.5 MiB/s`、写 `3.7 MiB/s`；27/40 个点超过 `50 MiB/s`，但存在连续低 I/O 区间。
- 归因：高峰与多个账号的 `waterwheelStatusRefresh`、顾客订单生成、体验结算/保护刷新、宫廷订单刷新、心跳等交错出现；源码确认共同热点是状态/订单投影中的 `loadFlowerNameMap()` 每次重新触发活动 `game.js`/`g-data` bundle 完整性读取和 SHA-256 校验。当前不能归因于单一游戏业务动作。
- 规格结论更新为：正式运行循环稳定性当前窗口通过；高 I/O 已定位为版本完整性校验读放大；性能 Gate 仍不能标记通过，因为还缺同机器、同账号集合、同业务窗口的优化前 I/O/内存/吞吐对照。
- 本轮未修改生产代码，未改变账号/服务状态，未清理正式产物。

## 2026-08-15 高 I/O 症结进一步收敛

- 源码确认 `writeStatusArtifacts()` 的 fingerprint 去重发生在状态文档完成组装之后；它降低了替换/写入，却没有跳过 `loadFlowerNameMap()` 及其活动 release 完整性校验。
- `loadFlowerNameMap()` 无缓存，单次调用通过指针快照校验和最终校验两次进入 `resolveRelease()`；按当前 `game.js`/`g-data` 尺寸，单次调用的源码级读放大约为 48 MB，且主循环内存在 12 个调用点。
- 因此高 I/O 的主症结已从“状态文件固定重写”收敛为“状态/订单投影触发的活动版本验证读放大”；多个业务动作只是共同触发窗口，不是已证明的单一业务动作根因。
- 本条仅补充证据和文档，没有修改生产代码、没有改变五账号/服务状态。后续若实施修复，应优先做进程级不可变 release 验证缓存，并覆盖指针变化、bundle 替换、失败重试和多账号并发一致性。

### 即时复核补充

- 五账号当前仍持续运行，`runningCount=5`、`lastTaskExits={}`，五个 `summary.cycleErrorCount=0`。
- 诸葛逸萱的 `flowerUpgrade` 子模块仍为 `degraded`，对应两条历史 `301/iid=22021` 失败指纹；这不影响当前循环存活，但说明“循环正常”与“所有模块健康”必须分开验收。
- 该异常属于独立业务拒绝/失败状态保留线索，不改变高 I/O 的主诊断，也未在本轮修改业务代码。

## 2026-08-15 高 I/O 优化方案落档

### 方案

- 在 `game-release-version.mjs` 中缓存同一活动指针的成功 release 验证结果，并消除 `readActiveGameRelease()` 的双重 `resolveRelease()`。
- 在缓存命中前使用活动指针和 bundle 必要文件轻量 metadata 做失效判断；不缓存失败结果，保留 fail-closed 和重试语义。
- 在 `status-format.mjs` 中缓存同一 release 的花名映射；在 `inspect-garden-dryrun.mjs` 循环上下文复用映射。
- 缓存按 Worker 隔离，不假设五个 Worker 共享 JavaScript 模块状态；每个 Worker 每个活动版本最多一次首次完整校验。

### 预期结果

- bundle 校验相关读 I/O 预计下降 90%～99%。
- 进程总读 I/O 建议以同口径 20 分钟对照下降至少 80% 为目标；该目标尚未验收。
- 预计只增加少量 release 元数据和花名映射内存，不缓存完整 `game.js`，不应造成内存单调增长。

### 状态

- 方案已正式进入 Task 6-A 实施准备。
- 尚未修改生产代码，尚未重启服务或账号。
- 言若组团异常、诸葛逸萱 `301/iid=22021` 异常与本方案分离处理。

## 2026-08-15 状态展示上下文缓存修复

- `work/inspect-garden-dryrun.mjs` 增加按状态 JSON 路径隔离的上一状态展示上下文缓存；只缓存 `lastActionWaterDropFlow`、历史周期错误、模块健康和调度器展示信息，不缓存土地、库存、订单或服务器同步快照。
- 缓存设置 5 分钟上限；状态文档三目标未完整提交时不更新缓存；用户停止收口后清除对应缓存；缓存命中失败或过期时仍回退读取磁盘状态。
- 所有业务状态和动作仍从本轮 `syncValue` 生成。回归测试验证：上一轮磁盘 JSON 被替换为非法内容时，循环刷新仍使用当前同步水滴数据，同时只保留上一轮展示用订单流水。
- `status-page-stop.test.mjs` 新增缓存安全边界测试；定向 4/4、循环全量 192/192、停止/文档写入 23/23、release/status 10/10 通过；`npm run precheck`、`npm run check` 通过。
- 本次只降低状态刷新前的完整 JSON 读取，不宣称已消除完整 HTML/Markdown/JSON 投影构建；Performance Gate 继续 Pending，需后续同口径现场采样确认收益。

## 2026-08-15 22:00 继续监控：进程 I/O 峰值与磁盘 I/O 分离

- 当前现场服务 PID `15624`、`lifecycle=ready`，目标 checkout 正确；4 个账号保持 `desiredState/recoveryStatus=running`，`2088612249017721` 保持用户停止，`lastTaskExits` 仅保留该正常停止记录。
- 约 30 秒细采样中，进程 `node` 读速率出现 `676.44 MB/s`、`566.73 MB/s`、`136.49 MB/s` 等瞬时峰值，但物理磁盘读同期约 `0～0.38 MB/s`；因此本轮不能把进程 I/O 读峰表述为持续磁盘读盘。物理磁盘写入仅出现短时峰，未形成持续高写。
- 读峰时循环仍在推进，状态包括 `waterwheelStatusRefresh`、`orderStatusDocumentUpdated`、`cycleSummary`、`loopSleep` 等；日志可见 `gs.waterwheel.enter`、`gs.usr.lazySync` 与经验结算刷新交错。由于 4 个 Worker 共用 PID，不能据此认定单一业务动作是唯一根因。
- 源码级可复现机制：`work/status-artifact-writer.mjs` 在 fingerprint 未命中时先 `readFileSync(target)` 做完整内容比较，再写临时文件并 rename；状态 payload 每轮含时间/摘要变化，容易持续进入该读取路径。当前四账号状态文件合计约 4 MB，`garden-status.json` 最大约 1.56 MB。
- 当前结论收敛为：主问题是“状态/订单工件提交前的完整目标文件比较读”，并被游戏同步响应/状态投影窗口放大；实际磁盘占用没有证明持续高。若要进一步量化各动作贡献，需要文件/线程级 ETW/Procmon 或受控计数器，不能仅凭共享进程计数器归因。
- 本轮只读采样并更新文档，未修改生产代码、未发起额外游戏业务请求、未改变账号运行状态；Performance Gate 继续 Pending。
