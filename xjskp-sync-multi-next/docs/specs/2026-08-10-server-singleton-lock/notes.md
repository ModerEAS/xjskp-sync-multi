# 单 runtimeDir 服务端跨进程排他审计备注

Status: Frozen
Document Type: Evidence Notes
Date: 2026-08-10

## 源码证据

- `work/start-system.ps1:29-57,105-117`
  - JSON/health 检查与 Node 启动之间没有原子锁。
  - unhealthy JSON 会被 launcher 删除。
- `work/system/server.mjs:655-665,907-929`
  - server 先 HTTP listen，再写 discovery JSON。
  - `EADDRINUSE` 会尝试后续最多 30 个端口。
- `work/system/runtime-lock.mjs:55-79`
  - `writeServerLock` 是原子 JSON 替换；`clearServerLock` 无 owner token 条件。
- `work/stop-system.ps1:24-49,51-110`
  - stop script 依赖 JSON port；fallback 以命令行/root 扫描进程，并无条件删除 lock JSON。

## 设计理由

- 固定 HTTP 端口只能排除同端口监听，不能允许不同 runtimeDir 独立运行，也不能证明端口占用者属于本系统。
- 普通 `open(...,"wx")`/mkdir 文件锁在 crash 后留下 stale artifact，需要复杂且易竞态的偷锁协议。
- Windows named pipe 由内核保证同名 listener 排他，并在进程退出时释放，适合当前正式 Windows 运行边界。
- JSON 仍有价值，但只用于 launcher 找到 owner URL、诊断和 stop；所有 destructive clear 必须带 instanceId 条件。

## 独立风险

- 旧 v1 server 不持有 named-pipe guard，不能在线与 v2 安全混跑；依赖 settings concurrency 已冻结的 quiescent cutover。
- contender 只轮询 discovery 会漏掉“owner 在写 discovery 前崩溃”的可恢复窗口；等待期必须重试同一个 guard，同时保持占用且无法验证时 fail closed。
- 非 Windows 正式运行不在本需求中新增；测试需要 transport injection，避免 CI 只能依赖真实 pipe。

## 冻结记录

- 2026-08-10 用户确认 Windows named-pipe guard、contention fail-closed 与 v1 quiescent rollout 三项决策。

## T1 失败证据

- `node --test work/system-server-singleton.test.mjs` 首次运行：0 passed / 3 failed。
- 两个相同 runtimeDir 的 `createSystemServer` composition 使用相同 preferred port 并发启动时，实际 2 个均 fulfilled，证明第二个进程会 HTTP fallback。
- `writeServerLock` 忽略 instanceId、`clearServerLock` 无条件删除，旧 owner clear 后新 discovery 不存在。
- `start-system.ps1` 仍包含 acquire 前 `Remove-Item -LiteralPath $LockPath -Force`。

## T2-T5 自动验收记录

- singleton guard 纯模块专项：7/7 通过，其中 Windows child crash 测试确认内核释放 named pipe。
- singleton server/discovery/脚本专项：11/11 通过；runtime-lock：9/9；package plan：5/5；entrypoint：6/6；现有 server 业务回归：29/29。
- 全量 `npm test` 首轮 972/973，仅暴露 stop-system 既有 wrapper 契约；修正为“只允许已验证 owner 的祖先/子孙进程树”后，全量 973/973 通过。
- `npm run check`、start/stop PowerShell parser、tracked diff whitespace 检查通过。
- 后续已在用户可见独立控制台完成绿色包和物理正式目录结构的双启动、关闭、重启；第二次启动复用同一 instanceId，关闭后 owner/port/lock 收敛，相关 acceptance 已勾选。
- 风险复审补充 `XJSKP_NO_PAUSE=1` 自动化契约，并修复根级包装器吞掉 release 子脚本 `%ERRORLEVEL%`；默认双击可见/pause 行为未改变。
