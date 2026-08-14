# 单 runtimeDir 服务端跨进程排他任务拆分

Status: Frozen

> 本需求已于 2026-08-10 冻结。按 T1 → T5 顺序实施；任何 Task 都不得隐式启动隐藏 server。

## T1 固化当前重复启动失败证据

- 增加可控的并发 server fixture，证明同 runtimeDir 当前可 fallback 到两个 HTTP 端口。
- 覆盖两个 launcher/direct composition 同时启动、JSON 后写覆盖、旧 owner clear 新记录。
- 失败测试使用隔离 runtimeDir，不恢复真实 desired loops，不接触真实账号。

## T2 实现 singleton guard 纯模块

- 新增可注入的 guard module：canonical runtimeDir、SHA-256 guard key、UUID instanceId、named-pipe acquire/release。
- 覆盖同 key 排他、不同 key 并行、EADDRINUSE、等待期重试同一 guard、不偷锁、释放后重获和 acquire 失败清理。
- 非 Windows 测试使用 injected guard transport，不伪造正式非 Windows 支持。

## T3 接入 server 生命周期与 discovery v2

- server 在 HTTP listen 前 acquire guard。
- 增加 lifecycle starting/ready/stopping、discovery v2、health instanceId 和 conditional clear。
- 增加健康 v1 owner 的 acquire 前预检和 acquire 后复检；命中时释放 guard 并返回专用错误。
- startup 任一步失败必须关闭 HTTP/guard并条件清理。
- 同 runtimeDir contender 不进入 HTTP fallback、不 restore desired loops。

## T4 更新 launcher 与 stop-system

- launcher 把预检查保留为优化，停止在 acquire 前删除 stale/损坏 discovery，并处理 already-running/legacy-owner/unresolved 的确定退出码和诊断。
- stop API/脚本验证 instanceId，移除无条件 JSON 删除；fallback kill 收窄到已验证 owner。
- 保持可见控制台与现有双击入口。

## T5 回归、绿色包与发布门槛验收

- 运行 focused tests、`npm run check`、`npm test`、PowerShell parser 检查和 `git diff --check`。
- 使用隔离绿色包路径并发启动两个可见控制台：一个 owner、一个复用/退出；关闭 owner 后可重新启动。
- 验证 direct Node、默认端口占用、stale JSON、guard owner 在 discovery 写入前崩溃、健康 v1 owner、强杀 crash 和不同 runtimeDir。
- 更新本目录 progress/notes；通过后才解除 settings concurrency 的 singleton 发布门槛。
