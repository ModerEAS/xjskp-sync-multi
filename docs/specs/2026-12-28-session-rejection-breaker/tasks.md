# 任务（2026-12-30 第一层离线实现）

- [x] T1 完整读手册/现 plan/最新 runbook/session 文档，冻结 golden 与主文件哈希。
- [x] T2 先写失败纯函数/状态/持久化测试：阈值、模块数、签名、旁证120s、非业务不计数、损坏/写失败fail-closed、reset。
- [x] T3 实现中性 breaker、原子持久 guard 与显式 reset CLI。
- [x] T4 写失败集成测试：发送边界、已入队未发截停、已发不取消、记录器只计已发生响应、脱敏枚举、生产 gateway 选项。
- [x] T5 接入 gateway/recorder/main/regular loop；不动业务判定和默认。
- [x] T6 运行新增、相关既有、固定 cycle 回归、typecheck/check/diff；记录未实机项与风险。
