# Notes / 后续

- 名称 legacy：目录 `session-rejection-breaker` 沿用12-28计划，但新状态、代码、日志全部是中性业务拒绝语义；不要将5000文案当会话过期专用或已证根因。
- 首层默认关。per-profile opt-in 键为 `businessRejectionBreakerEnabled`（两套设置默认均 `false`，只有本账号 settings 中严格布尔 `true` 才启用）；不改变任何既有奖励开关/设置默认。
- 旧全局 env `AUTO_BUSINESS_REJECTION_BREAKER=1|true` **不再启用任何账号**，breaker 模块已删除对应读取 helper。仅保留 `AUTO_BUSINESS_REJECTION_BREAKER_STATE_PATH` 作为 guard 文件路径覆盖；它只决定文件位置，不启用熔断。部署/旧 runbook 若仍依赖旧 env，必须改为仅对测试号走官方 settings；不要为过渡把旧 env 接回主文件。
- 本轮不新增专用控制台表单控件；`SETTING_AVAILABILITY` 登记为 wired:true，前端 canonical 键已接纳，官方 settings API 可读可写。不要直接改生产 settings 文件或绕过事务/修订校验。
- 安全启用（只在 lead 明确批准、仅测试号进行；本次离线未执行）：
  1. 先用只读 `GET /api/runtime` 确认测试号与主号均已停止、无在途任务/恢复中意图；任一不满足即停。只读 GET 主号 settings 留内存对照，确认主号 `businessRejectionBreakerEnabled=false` 且以后绝不 POST 主号。`GET /api/session` 取得的本地会话 token 只放内存，不打印、不写文档/文件。
  2. 只读 `GET /api/profiles/<测试号>/settings`，将 `settingsEpoch`、`settingsRevision` 只保存在内存或未跟踪 runtime；确认目标键为 `false`。更改后 epoch/revision 会变，下一次写入必须重新 GET，绝不套用旧值。
  3. 仅在上述授权后，对测试号发一次官方设置事务：`POST http://127.0.0.1:43722/api/profiles/<测试号>/settings`，头 `content-type: application/json`、`x-xjskp-session-token: <本机会话 token，不记录>`、`if-match: "<刚读取的 settingsEpoch>:<刚读取的 settingsRevision>"`、`x-xjskp-settings-transaction-id: <新的随机 UUID/16–128 位 [A-Za-z0-9_-]，每笔都新生成>`；请求体是扁平 patch 本身：`{"businessRejectionBreakerEnabled":true}`。不要同时带别的键。冲突/400 则停止并重新只读核对，不盲目重试。
  4. 成功后重新只读 GET 测试号 settings：仅该键变 `true`，其它键/奖励默认保持，记录新 revision；只读 GET 主号确认仍为 `false` 且未被写。设置保存不代表当前已在跑的 worker 立即读取；按正式控制台流程仅停止/启动测试号，让新 worker 读取自己的 `PROFILE_SETTINGS_PATH`。未实机复发前不要把“设置已开”写成“已实机验证”；后续只观察自然复发，不制造 5000。
- 安全回滚：
  1. 先重新只读 GET 测试号 settings 取最新 epoch/revision；对同一测试号 POST 扁平 `{"businessRejectionBreakerEnabled":false}`，用新的 transaction id，成功后 GET 确认。不要让正在运行的旧进程靠改文件热关闭：控制器 enabled 在进程启动时固定。
  2. 按正式流程仅重启测试号的新进程后，`false` 才会让它不启用熔断器。若 guard 从未打开，这就是配置回滚；**若 guard 已持久打开（或文件损坏/不可读），改 `false`/新进程仍保持停发**，这是 fail-closed 预期。
  3. guard 已开时须先由授权运维官方停止测试号、人工确认根因/恢复窗口、确保无在途；再在测试号 worker 相同环境（相同 `PROFILE_SETTINGS_PATH`/`PROFILE_ID`，或相同 `AUTO_BUSINESS_REJECTION_BREAKER_STATE_PATH` 覆盖）人工运行 `node work/repeated-business-rejection-breaker-reset.mjs`。它只删该 guard 文件并输出固定枚举 `businessRejectionBreakerManualReset`，不打印路径/账号、不发请求、不启停。之后才按批准窗口人工启动测试号；不要 reset 主号，不要用旧 If-Match。
- 残余风险/边界：settings 仅启动时读，无热更新；没有专用 UI 开关，只能按上列官方 API 操作；兼容性上旧 env 故意失效，部署脚本不应再用；持久 guard 是最严格一层，人工 reset 才清；损坏/不可读 guard 仍 fail-closed；真实控制台启停与自然复发均未在本轮执行，仍需 lead 另批运维/实机验证。
- 实机最省请求：仅在批准窗口给测试号官方设置该键 true 并新起进程，用自然复发零主动探测观察；记录触发轮计数、触发后已发/被阻断/后续轮请求数、无重启和 guard 跨重启；不达标/不复发如实未验证。
- 若需把未上报的内部拒绝也纳入，须先证明模块身份与计数时机；不要直接读取/打印原始 message 或 args。
