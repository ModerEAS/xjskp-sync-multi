# 持续业务拒绝的第一层熔断（实现规格）

Status: Frozen（2026-12-30 晚，lead 明确授权只实施第一层；原 `plan.md` 保留为背景。同日追加授权最小 per-profile opt-in：旧全局 env 不再启用，只允许本账号设置严格布尔 `true`；不要求完整控制台表单控件，不实机调用设置或启停）。

## 目标与事实口径

目标：服务端在已收到响应中持续返回结构化游戏业务码 5000 时，尽快停止本轮剩余和后续业务请求，避免一整轮继续发大量必失败请求。原因是业务拒绝，不假设会话过期或确定根因；状态、原因、日志均用中性词 `repeated-business-rejected` / `business-rejection-circuit-open`，不写 `session-expired` 或冒称会话异常。

触发：同一轮内，经 `createCycleErrorRecorder` 收到的**已发生**业务拒绝，至少 3 个不同模块（现有 `errorStep` 名）且同一响应码签名累计至少 5 次。第一层只接纳结构化 `errMsg.code` 为 5000 的业务拒绝；只有短签 `sha256(...).slice(0,12)`，不保存 message、args、token 或任何 ID。普通拒绝、code12/额度、301/订单拒绝、其它 code、非 business-rejected、超时、经验保护不计数。

心跳：仅作为同期事实旁证记入 guard（`trusted` / `missing-server-time` / `sample-expired` 等固定枚举及有效期边界）。按 lead 12-30 取证修正，**不是触发前置条件**：首个拒绝前心跳可完全正常，阈值达成立即打开；缺 serverMs 或持续失败跨过样本有效期只增加 `corroborated` 事实，不负责触发或清 guard。样本有效期默认 120000ms，最后 1ms 仍可信，`age >= maxAge` 边界起标过期。

## per-profile opt-in（2026-12-30 追加）

- 唯一启用键：`businessRejectionBreakerEnabled`，独立布尔，worker 的 `work/automation-settings-defaults.mjs` 与管理侧 `work/system/profile-settings-defaults.mjs` 默认均为 `false`；不改任何既有设置/奖励/分享默认值。旧 `AUTO_BUSINESS_REJECTION_BREAKER` 开关代码已移除，不再启用任何账号（包括值 `1`/`true`）；仅 `AUTO_BUSINESS_REJECTION_BREAKER_STATE_PATH` 保留作 guard 文件路径覆盖。
- 归一化 fail-closed：worker `normalizeProfileSettings` 与 admin `normalizeProfileSettings` 只有值严格 `=== true` 才得到 `true`；缺失、`false`、`"true"`、`1`、`null` 等全部得到 `false`。admin `mergeProfileSettings` 在输入显式出现该键时只接受 JSON 布尔，否则抛 `INVALID_PROFILE_SETTINGS`（HTTP 400），不会写入部分字段；`true`/`false` 均保存。`PROFILE_SETTING_INPUT_KEYS`、canonical 键（服务端与前端事务状态）及 `SETTING_AVAILABILITY`（wired:true）同步登记。
- 正式启用路径：官方 settings POST 只对目标测试号提交扁平 `{"businessRejectionBreakerEnabled":true}`（需最新 `If-Match` 与新的 settings transaction id）。正式控制台只给该 worker 传它自己的 `PROFILE_SETTINGS_PATH`；新 worker 在主文件模块初始化时调用 `isBusinessRejectionBreakerEnabledForProfile()`，经既有读取器读取该文件并归一化后固定熔断器 `enabled`。该文件为显式 `false`、缺失或不可归一化时不会开启，即使父进程/worker 环境有旧的 `AUTO_BUSINESS_REJECTION_BREAKER=1`。
- 生效时点与回滚：控制器 `enabled` 是进程启动时读到的值；已运行中的 worker 不因 settings 文件随后改动而打开或关闭该控制器，须按正式流程新起进程后生效。已持久打开（或损坏/不可读）的 guard 是独立安全状态：即使设置改 `false` 或新进程 `enabled=false` 仍继续停发，只有人工 reset 才删。设置 `false` 仅阻止之后新进程因该设置启用；需要停发且 guard 已打开时按 notes 的停 worker→确认→reset→正式启动步骤处理。
- 控制台表单：本轮不新增专用开关控件；官方 settings API 可读写该键，前端 canonical 键已接纳（避免全量快照/事务客户端把新键当未知），但操作者不能从现有表单直接勾选。不得绕过正式设置接口直接改生产档案。离线验证仅使用临时设置文件/子进程，未调用真实 settings API、未启停 worker、未实机开启测试号。

## 状态所有权与动作

- 新模块 `work/repeated-business-rejection-breaker.mjs`：纯计数/短签/心跳旁证/每 profile 原子落盘/人工 reset API；无业务 import、无网络、无自动定时器。实例由主文件模块期创建一次（每次 dry-run 评价独立），并显式注入 recorder 与 account gateway。
- `recordCycleError` 是响应已到后的观察点：成功记账后在通用 business-rejected 路径调用观察器；经验保护、超时、会话过期等原样上抛/跳过。达阈值在该调用内同步打开并落盘，之后才返回给 `runCycleStep` 的 fallback；下个模块请求在发送边界被截停。
- 发送边界在 `account-command-gateway-core` 每个队列操作内、限流预算/请求边界/真正 transport 之前检查 `requestGate.assertCanSend`。已进入 transport 的当前请求不取消；已经排队但未发的下一请求也在此抛中性 `RepeatedBusinessRejectionCircuitOpenError`。阻断不触达 transport、不消耗限流预算、不发探测。
- `runCycleStep` 记录被阻断模块：`cycleErrors` 追加 `{category:"request-blocked",skipped:true,reason,...}`，`moduleHealth.failure` 用固定 fingerprint 记失败，日志仅固定字段和固定安全文案，不写原始服务器 message/args/token/ID。触发时另记 `businessRejectionBreakerOpened` 脱敏枚举（cycle/reason/signature/count/modules/heartbeat/persisted）。
- 同一轮开始 `beginCycle(cycle)` 重置未打开时的计数（同 cycle 幂等）。guard 打开后锁存，不再因计数或后续心跳改变。

## 跨进程与人工恢复

- 打开时原子写 per-profile guard 到 `runtime/system/business-rejection-breakers/<profile-hash>.json`（默认由 `PROFILE_SETTINGS_PATH` + `PROFILE_ID` 推导；也可用 `AUTO_BUSINESS_REJECTION_BREAKER_STATE_PATH` 显式指定）。文件名用 profile 的哈希，不写账号原文。
- 新进程/新模块实例先读 guard：有效 open → 继续停发（即使 opt-in 配置已经关）；文件损坏/不可读 → fail-closed（仍停发、不覆盖文件，需人工 reset）；文件不存在 → 初始关闭。触发时写盘失败 → 内存仍保持 open、状态 `persisted:false,persistenceFailed:true`，绝不降为放行。
- 常规 loop 在 guard open 时每轮只发一条 `businessRejectionBreakerHeld` 脱敏枚举并跳过 `ensureMailList`、`runGardenCycle`、`waitWithOnlineHeartTick`，改用原有 `waitForAutomationDelay` 纯等待，不连接、不尝试重登、不重连、不启停 worker。`mainInternal` 在登录/网络前也先看持久 guard：open 时 loop 类仅纯等待不退出（不触发进程托管重启），once 类直接 return，均零请求。
- 不自动清 guard；心跳正常、新进程/新模块实例、任务健康、经过时间都不清。只提供显式人工 reset：`node work/repeated-business-rejection-breaker-reset.mjs`（同 worker 的 PROFILE_SETTINGS_PATH/PROFILE_ID 或显式 state path 环境），只删除 guard 文件并输出固定枚举 `businessRejectionBreakerManualReset`，不打印路径/账号。先按运维流程官方停止测试号、人工确认，再 reset、再人工/经批准正式启动；本功能不调用停止/启动。未实现自动“新会话回传清 guard”，因此不会因意外的新进程自动解除。

## 默认与验证入口

- 新行为默认关：仅该账号已保存的 `businessRejectionBreakerEnabled` 严格布尔 `true` 才会让新 worker 启用；缺失/`false`/其它值均关，旧全局 env 已不再读取为启用值。该独立账号设置不改任何奖励/分享默认开关（手册现列10个默认开）、正常请求顺序或间隔；本轮未新增专用 UI 控件。
- 默认关且无 guard 文件：计数观察函数直接返回、网关闸门只做 open=false 的纯检查、无新增日志/请求/磁盘写入；原业务路径输出与行为不变。若已有持久 open guard，配置关也保持停发。
- 自然复发验证（留待 lead 批准实机，本次未做）：仅对测试号经官方 settings 保存上述账号键 `true` 并按正式流程启动新 worker（不设也不依赖旧 env），主号保持 `false`；不人工制造 5000。若自然再出现，检查同一轮达第 5 个已记录拒绝/第3模块后，剩余模块出现 `request-blocked` 日志而无 transport 请求；下一轮 `businessRejectionBreakerHeld`、无业务/心跳请求；持久 guard 在重启后仍拦。预期旧版整轮8–10模块持续失败→首轮最多累计到阈值即停（比旧版显著少请求），后续轮0请求、无探测。实际数字只能在复发时如实记录，不把单测当实机。
