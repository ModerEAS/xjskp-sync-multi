已读手册：AGENTS.md 路由；docs/guides/workflow.md、docs/guides/safety.md、docs/guides/code-gates.md、docs/guides/automation.md（开工前完整读取）。

# 进度记录

- 2026-12-30：已完整读手册并只读核对源码、测试；方案落盘。
- 2026-12-30 T1：先写 runner 与系统端到端回归测试。红测命令 `node --test --test-name-pattern="confirmFreshLogin|完整扫码写回|扫码写回后仍缺凭据" work/system-process-manager-recovery-flow.test.mjs work/alipay-login.test.mjs`：tests 3 / pass 1 / fail 2（runner 尚无接口；完整扫码写回后 runtime 仍见旧 session-expired）；未完成档案负例先绿。
- 2026-12-30 T2：`process-manager.mjs` 新增 `confirmFreshLogin(profileId)`；`server-profile-service.mjs` 仅在写回并重读完整靠后调用。同一命令复跑：tests 3 / pass 3 / fail 0，exit 0。
- 2026-12-30 T3（追加）：lead 回报真实扫码三项已捕获后写档案 rename 遇瞬时 EPERM，正式导入重试成功且旧档案未损。判断属同一扫码写回可靠性范围，按 lead 要求加 `profile-store.mjs` 有界重试：先写 2 个测试红（tests 2 / pass 0 / fail 2，import 后首次 rename 遇 EPERM 即失败），实现后同命令 tests 2 / pass 2 / fail 0，exit 0。仅重试 EACCES/EBUSY/EPERM，同一临时文件、最多 4 次重试（延迟 0/25/100/250ms）；耗尽仍抛最后一次原始错误，旧目标未被替换，finally 沿用临时文件清理；其他错误不重试。
- 2026-12-30 直接测试：`node --test work/system-process-manager-recovery-flow.test.mjs` 19/19 pass；`node --test work/alipay-login.test.mjs` 18/18 pass；`node --test work/system-profile-store-persistence.test.mjs` 16/16 pass；均 exit 0、fail 0。
- 2026-12-30 相邻测试（一次命令 7 个文件：profile-store、process-manager-lock-reconcile、profile-start-coordination、profile-start-coordination-integration、server-api-runtime、server、privacy-enforcement）：tests 94 / pass 94 / fail 0，exit 0。
- 2026-12-30 门禁：`npm run typecheck` exit 0（致命 0）；`npm run check` exit 0（node --check 782 个文件通过，类型门禁致命 0）；`git diff --check` exit 0。
- 收尾状态：实现与离线回归完成；未连接/启动/停止账号，未调用控制台端口，未跑 once/loop，未写 runtime，未 add/commit/push。实机主号扫码/手动启动由父级验收，本子任务不标为已实机验证。
- lead 独立复核（2026-12-31 00:32+ CST）：直接三文件 53/53、相邻 7 文件 94/94，均 exit 0；`npm run typecheck`、`npm run check`、`git diff --check` exit 0。复核三处生产改动后提交。
- lead 实机与部署边界：00:14 CST 用户扫码已捕获主号 CTOKEN/PC_USER_ID/PC_TOKEN；正在运行的旧控制台写回遇 EPERM，磁盘探针后目标可独占打开且无 tmp。lead 用正式档案导入接口对原有主号 ID 重试写回三项（旧 BABI_TOKEN/OPEN_ID 保留），随后官方 validate 于 00:22:06 完成 exit 0，00:22:33 正式 start 成功；00:32 c12 healthy/error0/login normal，超过旧约42秒失效点。测试号保持用户停止，只主号 running；已安排 07:30 CST 单次正式 stop。
- **本批 `confirmFreshLogin` 与 rename 重试尚未在运行中的旧控制台加载**，今晚不为了部署重启。上面的实机恢复走了旧的正式 import→validate→start 链路（validate 清除了旧退出记录），不是新代码路径实机通过；新代码路径目前证据为离线单测与端到端假 runner 回归，待明早关闭主号后再按需重启加载验证。

## lead 夜间只读观察（截至 2026-12-31 00:41 CST）

- 主号16:22:33 CST由正式手动启动，c19（00:36）与c26（00:41）均 healthy、unhealthy0、cycleError0、login normal；desired running，测试号保持 stopped。
- 同一主号凭据下，部分启用的分享奖励仍收到结构化`5201`：主号日志c1、c13出现share9/10/13/14 ClaimFailed（share13同轮两次），随后新持久退避生效，在c19/c26的各轮只见CooldownSkip。余额/升级等高风险自动步骤在已审日志仍被安全环境阻断或skip，没有新消费证据。
- **新发现的剩余风险**：`specialOrderSubmitFailed` c5/c11/c18各一次，`kind=ordinary`、`iface=gs.usr.share`、`videoShareId=5`、`cooldownMs=300000`，并非普通订单接口；这条订单类分享路径仍走旧5分钟内存冷却，没有吃刚才的持久未知码退避。到c26暂无第4次，主号仍健康；未临时改设置/停止或重启控制台，继续只读观察并在夜间收尾时评估是否补同码退避。

## r102：视频订单分享结构化未知码接入 per-shareId 持久退避（2026-12-31）

- 范围与依据：主号日志 `specialOrderSubmitFailed` 的 `gs.usr.share`、`videoShareId=5`、`cooldownMs=300000` 走 `state.videoOrderFailureUntil` 的每动作 5 分钟内存冷却；普通视频分享与礼包的 `{code:5201,args:[]}` 已走 `state.videoShareUnknownBackoff` 的 per-shareId 持久退避。两者共用同一 `gs.usr.share` 分享端点。
- 方案（实现前落盘）：仅在视频订单分享失败且 `classifyVideoShareFailure` 判为 `unknown` 并带结构化正整数码时，复用 `recordUnknownShareFailure` 写同一个 `state.videoShareUnknownBackoff[shareId]` / `share-<shareId>.json`；开轮前 `hydrateUnknownShareBackoff` 载入，`isVideoActionCoolingDown` 同时认这个 shareId 级退避。成功（checkpoint 完成后）及明确终态用 `clearUnknownShareBackoff` 清共享 streak；超时/非结构化错误、明确终态本身及原每动作 5 分钟内存冷却保留。
- 粒度结论：结构化未知码按整体 shareId 退避，即同 shareId=5 的其他视频订单动作也停发（5201 响应没有 boxId/动作维度，继续发另一动作会绕过冷却，且会破坏与普通分享路径的共享）。非结构化超时等旧内存冷却仍按 `video:shareId:boxId|kind` 隔离，不误伤不同订单动作；成功/终态只清共享未知 streak，不清其他动作自己的旧内存冷却。普通已配置分享路径本来硬过滤 5/19/34，本改动不改其过滤、去重、请求顺序或额度账。
- 计划：新增专门离线回归（真实 `autoSubmitSpecialOrders` 调用点）先证旧实现红；实现后跑目标、直接相邻、typecheck/`node --check`/`npm run check`/`git diff --check`；不触碰主号/测试号、runtime 设置或控制台，不跑 once/loop，不提交。
- 红测基线（实现前，假 ws，无网络/无真实运行）：`node --test --test-reporter=tap work/video-order-unknown-backoff.test.mjs` → tests 11 / pass 4 / fail 7 / exit 1；序号 1/2/3/4/6/7/8（5201 持久退避、跨重启、成功/终态清、checkpoint 顺序、共享入口）红；序号 5/9/10/11 的保留旧行为（动作级旧 5 分钟、非结构化、已识别 WS 超时直抛）先绿。
- 实现结果：`work/special-order-submit-line.mjs` 复用现有 `state.videoShareUnknownBackoff` Map 与 `share-<shareId>.json` 持久模块，无新状态字段/格式；开轮前只对候选视频订单的 shareId 做 hydrate，计划与 preflight 的 `isVideoActionCoolingDown` 同时识别该 shareId 级记录；请求返回失败后，仅当分类为 `unknown` 且带结构化正整数码（并排除库存短缺分支）才记录，同码 10 分钟→1 小时→6 小时→24 小时封顶、到期一次、换码重计沿用原模块。成功仍在 checkpoint 返回之后清共享 streak；明确终态也清共享 streak，但该失败仍写自己的旧 5 分钟内存冷却；重发/动作隔离/checkpoint/不重放顺序未动。默认冷却时钟仍为 `Date.now()`，仅离线显式 `options.nowMs` 注入时使用它。
- 测试结果（同一命令）：`node --test --test-reporter=tap work/video-order-unknown-backoff.test.mjs` → tests 11 / pass 11 / fail 0 / exit 0。覆盖：首次 5201 只写 shareId5 账本；窗口内停发；升级与 24h 封顶；到期恰好放行；新 state 跨重启读盘续档；checkpoint 前账本仍在、成功后内存/磁盘清；checkpoint 抛错不清；code 12 明确终态清共享账本且旧行为不变；401 普通失败的旧冷却不挡 402；5201 对同 shareId5 的 402 也停发、其他 shareId 不误伤；订单→普通分享与普通分享→订单双向共享/停发；未归类超时文案、非结构化网关文本仍只走旧 5 分钟；已识别 `WS request timeout` 仍原分支直抛不写冷却；上述过程确认 `videoShareConfirmedUsage`/`videoShareClaimCooldownUntil`/`videoShareClaimCache` 均未新增写入（不记额度）。
- 相邻回归：目标新测 + 14 个订单/分享/权限类直接相邻测试文件（video-order-failure-cooldown、video-share-unknown-backoff、video-share-cooldown、video-share-claim-cache、video-share-confirmed-usage、video-share-confirmed-quota、order-actions、video-order、special-order、resident-board、account-command-gateway、time-authority-order-actions-cooldown、inspect-garden-cycle.special-orders、inspect-garden-cycle.special-order-explicit-task）一次命令 → tests 141 / pass 141 / fail 0 / exit 0。另把 `inspect-garden-cycle.experience-guard-atomicity`（3 项中 1 红）和 `inspect-garden-cycle.special-order-refresh`（3 项中 1 红）纳入原批时 tests 136 / pass 134 / fail 2；两红（active team order settle 少一次 lazySync；trigger-adjacent decorate）已用 `git show HEAD:work/special-order-submit-line.mjs` 临时还原基线后各自复现，确认是 HEAD 既有失败，与本次改动无关；随后已逐字节恢复本次实现。未改这两个既有红测。
- 门禁：`npm run typecheck` exit 0（致命 0）；`npm run check` exit 0（`node --check` 783 个文件通过，类型致命 0 / 基线 0）；`git diff --check` exit 0。
- 收尾边界：仅改 `work/special-order-submit-line.mjs`、`work/automation-state.mjs`（仅注释）、新增 `work/video-order-unknown-backoff.test.mjs` 与本进展文档；共 4 个文件，未改既有 spec/plan/acceptance 或状态格式。只共享 `videoShareUnknownBackoff` 的 shareId 级持久/内存账；普通分享路径自己的 `videoShareClaimCooldownUntil`、旧每动作 `videoOrderFailureUntil` 不合并互写，普通配置路径原本硬过滤 5/19/34，去重/取消/额度逻辑未动。仅离线单测，尚未实机验证，也未在运行中的主号旧控制台加载；未连接/启停账号、未跑 once/loop、未访问控制台、未改 runtime/账号设置、未 git add/commit/push。

### r102 · lead独立复核与主号新进程首次实机证据（2026-12-31 01:12 CST）

- lead 逐段审查 `special-order-submit-line.mjs` / `automation-state.mjs` 及新测试，确认复用现有共享账本和 `share-<id>.json`，无新状态结构；5201 未知码在 checkpoint 完成后成功才清共享 streak，普通超时/非结构化与明确终态仍保留原每动作5分钟内存冷却。
- lead 独立复跑：目标11/11；目标+14个直接相邻文件141/141；`npm run typecheck`、`npm run check`、`git diff --check`均exit0、类型门禁致命0。
- **主号手动停止/启动实机证据**：旧主号进程日志c60于17:05:21Z记`cycleError 用户停止`；主号设置于17:05:27Z保存（settingsRevision 26→32，布尔项新增显式`businessRejectionBreakerEnabled=false`，启用项名单与先前一致）。17:05:35Z官方手动start成功产生新主号进程（不经lead启动接口），ready后健康运行。证明用户侧重新扫码+验证后，现在可以从控制台手动启动；未再出现旧session-expired阻塞。
- **补丁实机加载的时序要诚实说明**：新主号worker启动时，子代理刚完成但尚未提交的r102文件已在工作树，因此它加载了该版本；lead于启动后独立审查差异并复跑141/141与门禁通过，提交内容与该加载版本一致。这不是按原计划在停服窗口部署，存在将未验收改动带入新进程的时序风险；结果目前未见回归，但后续仍在主号实机完成退避到期档位核对。
- **5201已连续停发**：新主号c1首次`specialOrderSubmitFailed kind=ordinary videoShareId=5 unknownCode=5201 consecutiveFailures=1 cooldownMs=600000 persisted=true untilMs=…17:15:45Z`，磁盘新写`share-5.json`同码count1；c2–c9无新失败请求。真实主号是否按10min到期只重试一次升1h，待17:15:45Z后只读核对；不把5201说成永久失效。

- **到期一次重试实机通过（17:16:23Z）**：上一笔17:15:45.590Z到期后，主号自然c16于17:16:22Z只发一次，收到同5201，`consecutiveFailures=2`、`cooldownMs=3600000`、until约18:16:22Z、持久count2；17:15:41Z之前c1–c15与到期前c15只有1次失败。随后状态healthy/error0/login normal、仅主号running、测试号stopped。上一档10分钟与升到1小时档均实机，6h/24h更高档与随后成功/终态清账仍待自然发生，不冒充已验。

### r102 · lead 6小时档实机验证（2026-12-31 02:17 CST）

- 同一主号worker（17:05:35Z启动）自然运行到c103；到期前事件核对仅有c1与c16两次失败，c17–c102无提前重试。到until约18:16:22Z后的c103只发一次`specialOrderSubmitFailed`，仍为`gs.usr.share`同5201，`consecutiveFailures=3`、`cooldownMs=21600000`、untilMs=`1798676219624`（2026-12-31T00:16:59.624Z，即08:16:59 CST），`persisted=true`；磁盘`share-5.json` count3/code5201/until一致。
- 02:17:27 CST只读：主号c103 `ok=true`、healthy、unhealthy0、cycleError0、login normal；仅主号运行（同一startedAt），测试号用户停止，未出现5000或新异常消费。**10分钟→1小时→6小时三档均完成主号自然实机**；下一到期08:16已晚于07:30停号计划，因此24小时档和成功/终态清账未自然发生，仍仅离线测试，不称实机。

## 通宵运行与早晨关闭结果（2026-12-31 07:30:55 CST）

- 用户于01:05:21停止旧主号进程，01:05:27正式保存设置，01:05:35手动启动成功，新进程加载了最新提交（包括完整扫码写回清旧阻塞、rename重试、share5退避）；到07:30前一直为同一进程。
- 07:30单次停止日程已投递；随后lead用正式stop API只停主号：HTTP200 stopped=true、耗时625ms。最终 `activeCount=0`，主号/测试号desired/recovery均stopped。主号退出记录 startedAt=17:05:35.821Z、exitedAt=23:30:55.151Z、exitCode=0、signal=null、reason=user-stopped、category=operator、startupState=ready。
- 停后状态：主号最后cycle 548、step userStopped、ok=true、health=healthy、unhealthy0、cycleError0、login normal。整夜只读巡检未见5000，主号未再自动重启或异常退出；测试号整夜保持用户停止。
- 实机边界：新的手动重启与share5三档退避已经真实运行；`confirmFreshLogin` 的第二次真实扫码触发路径仍只离线回归通过，rename瞬时重试仍只注入测试验证。不能把这两条改写为已自然触发。
