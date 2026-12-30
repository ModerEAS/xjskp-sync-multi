# 验收（第一层离线 + per-profile opt-in）

| 项 | 结果 | 证据 |
| --- | --- | --- |
| 独立账号键默认 `false`，worker/admin 仅严格布尔 `true` 为 `true` | 通过（自动） | 新测试 5/5 中默认/归一化项；不改其它默认 |
| 官方 settings 协议可读写该键；admin 非布尔回 400 不部分写入 | 通过（自动） | 新测试 merge/protocol；131/131 settings 回归含协议、服务、客户端；未调用真实 settings API |
| 正式控制台启动的新 worker 只从自己 settings 文件读到 true 才启用 | 通过（自动，离线进程模拟） | 新测试用 os.tmpdir 两个设置文件起独立 Node 子进程：true→true，false/缺失/字符串 true 即使旧 env=1→false；主文件 getter 接线源码护栏通过 |
| 旧全局 env 不再启用任何号，仅 state path 可覆盖 | 通过（自动） | 旧 env helper 已移除；子进程旧 env=1 仍 false；state path 行为原测试与 reset CLI通过 |
| key 被正式白名单/可用性/前端事务状态接纳；无专用新表单控件 | 通过（离线）；UI 控件未实施（本轮不要求） | availability wired:true、canonical/input列表、131/131 回归；文档明确只能官方 API，勿直改档案 |
| 默认关、正常路径不变；仅显式 true 才启用计数控制器 | 通过（自动） | 熔断套件 24/24；缺省/关闭仍原路径；新键不改奖励默认 |
| 只计结构化业务码5000；只已收到响应后累计 | 通过（自动） | 原签名/记录器测试；code12/301/文本/超时/经验保护不计 |
| 同轮 >=3模块且同签 >=5；4次/2模块不提前 | 通过（自动） | 原阈值边界测试 |
| 心跳仅旁证，不前置；120s边界 | 通过（自动） | 原最后1ms/120000ms边界测试 |
| 打开后剩余排队/后续请求不触达transport；在途不取消 | 通过（自动） | 原 gateway 队列集成测试 |
| guard 跨重启/配置关仍保持；心跳/时长不清；显式 reset 才清 | 通过（自动） | 持久化/损坏/loop两轮/CLI测试；改 false 或新进程 enabled=false 仍按 guard fail-closed |
| 持久化失败保守停发 | 通过（自动，进程内） | 原写失败注入：opened且isOpen，persisted:false |
| 日志/状态脱敏，不保存原message/args/token/ID | 通过（自动） | 原状态文件/快照/触发与被阻断日志断言；docs 只占位 |
| typecheck / npm run check / git diff --check | 通过 | fatal 0；check 语法780文件 exit0；diff-check exit0；见 progress.md |
| 实机自然复发与真实官方设置/启停 | **未执行（本任务禁止实机/调用 settings/启停）** | 启用步骤、验证与回滚见 notes/spec；待 lead 另批；不把自动测试当实机 |
| 自动重登/恢复第二层 | 未实施（非目标） | 无自动重启、重登、启停调用 |
