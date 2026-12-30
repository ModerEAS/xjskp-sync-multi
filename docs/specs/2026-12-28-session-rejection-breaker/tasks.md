# 任务（2026-12-30 第一层离线实现）

- [x] T1 完整读手册/现 plan/最新 runbook/session 文档，冻结 golden 与主文件哈希。
- [x] T2 先写失败纯函数/状态/持久化测试：阈值、模块数、签名、旁证120s、非业务不计数、损坏/写失败fail-closed、reset。
- [x] T3 实现中性 breaker、原子持久 guard 与显式 reset CLI。
- [x] T4 写失败集成测试：发送边界、已入队未发截停、已发不取消、记录器只计已发生响应、脱敏枚举、生产 gateway 选项。
- [x] T5 接入 gateway/recorder/main/regular loop；不动业务判定和默认。
- [x] T6 运行新增、相关既有、固定 cycle 回归、typecheck/check/diff；记录未实机项与风险。
- [x] T7 复核官方 settings 默认/归一化/merge/协议/availability/前端 canonical/worker 启动读取链路，选独立键 `businessRejectionBreakerEnabled`；确认不要求完整 UI。
- [x] T8 先写新增的红测（严格布尔默认/false、admin 非法400、协议 patch、两个临时 settings 文件的新 Node worker、主文件接线护栏）：缺导出即红；不改生产档案。
- [x] T9 最小实现两套 defaults/normalize、admin merge、输入/前端 canonical 白名单、availability wired:true、worker getter 与主文件 enabled；旧全局 env 启用 helper 移除，保留 state path 覆盖。
- [x] T10 按新 canonical 全量快照补默认键（不改断言强度），跑新增/熔断套件、settings 21文件相关回归、固定11基线、typecheck/check/diff，保存脱敏证据。
- [x] T11 更新 spec/acceptance/progress/notes 的 per-profile 默认、安全启用/验证/回滚、旧 env 失效及未实机风险。
