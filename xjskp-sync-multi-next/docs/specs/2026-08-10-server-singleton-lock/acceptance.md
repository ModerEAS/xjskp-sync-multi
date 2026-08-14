# 单 runtimeDir 服务端跨进程排他验收标准

Status: Frozen
Acceptance: Accepted

## 自动验收

- [x] canonical runtimeDir 使用物理 realpath、Windows 大小写归一和稳定 SHA-256 key。
- [x] 同 guard key 并发 acquire 只有一个成功；不同 key 可以同时成功。
- [x] guard 在 HTTP listen、discovery write、desired restore、scheduler start 之前取得。
- [x] guard contention 不触发其他 HTTP 端口 fallback，不运行 restore/scheduler。
- [x] contention 最多等待 5 秒，每 100 毫秒校验 discovery/health 并重试同一个 guard；guard 释放后可由当前 contender 取得，健康 v2 owner 返回 `SYSTEM_SERVER_ALREADY_RUNNING`，仍占用且无法验证时返回 `SYSTEM_SERVER_SINGLETON_UNRESOLVED`。
- [x] discovery v2 与 health 的 pid、instanceId、canonicalRuntimeDir、guardName、lifecycle 一致。
- [x] JSON 缺失/损坏但 guard 被占用时 contender fail closed，不删除或抢占。
- [x] stale JSON 且 guard 空闲时新 owner 可启动，并保留可恢复诊断备份。
- [x] startup 任一步失败均释放 HTTP/guard，不恢复 desired loops，不留下当前 owner JSON。
- [x] discovery clear 只删除匹配当前 instanceId 的记录；旧 owner 不删除新记录。
- [x] owner crash/强杀后 named pipe 由内核释放，新 owner 可在无手工删锁情况下启动。
- [x] 同一 runtimeDir direct Node 无法绕过；不同 runtimeDir 可同时运行。
- [x] 健康 v1 owner 在 guard acquire 前预检或 acquire 后复检命中时返回 `SYSTEM_SERVER_LEGACY_OWNER_RUNNING`；升级验收明确要求 quiescent rollout，不声称 v1/v2 在线混跑安全。

## 脚本与端到端验收

- [x] start-system 快速复用健康 owner，但 server acquire 仍是最终权威。
- [x] launcher 在 server acquire 前不删除/覆盖 stale 或损坏 discovery；只有 guard owner 能备份和替换记录。
- [x] already-running 时 launcher 打开已验证页面并正常退出；unresolved 时非零退出并显示诊断。
- [x] stop-system 通过 instanceId 停止 owner，不无条件删除 JSON，不操作 named pipe。
- [x] 正式与绿色包 `.cmd → .ps1 → Node` 链路各完成一次双启动、关闭、重启验收。
- [x] 服务入口保持前台可见；源码与入口回归确认没有隐藏窗口、后台任务或无可见会话。
- [x] 根级包装器保留 release 子脚本的真实退出码；`XJSKP_NO_PAUSE=1` 仅为自动化跳过 pause，默认双击可见行为不变。

## 回归与范围

- [x] settings/profile/worker 并发语义未改变。
- [x] 不同绿色包/runtimeDir 仍物理隔离。
- [x] focused tests、`npm run check`、`npm test` 和文档检查通过。
- [x] 未启动真实账号自动化、未调用游戏写接口。
