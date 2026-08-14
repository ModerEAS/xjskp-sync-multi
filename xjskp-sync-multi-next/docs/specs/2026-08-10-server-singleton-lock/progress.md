# 单 runtimeDir 服务端跨进程排他进度

Status: Frozen
Stage: Accepted

## 2026-08-10 立项

- 已从 profile settings concurrency 风险中拆为独立正式发布前置。
- 已确认 JSON lock 在 HTTP listen 后写入，端口占用会 fallback，当前不具备跨进程排他。
- 已确认 launcher 预检查与 direct Node 不能构成权威锁。
- 已选定 Draft 方案：Windows named-pipe kernel guard + discovery JSON v2 + instanceId conditional clear。
- 已补齐 contention 窗口：5 秒内同时校验 discovery 并重试同一个 guard，允许在旧 owner 未写 discovery 就崩溃后安全接管。
- 已补齐 version 1 兼容边界：acquire 前预检、acquire 后复检；v1 不识别新 guard，因此正式升级仍必须 quiescent rollout。
- 用户已于 2026-08-10 确认全部冻结决策，本规格进入 T1。
- T1 新增 `work/system-server-singleton.test.mjs` 隔离回归；首次运行 3/3 按预期失败，分别证明同 runtimeDir 可双启动、旧 owner 可删除新 discovery、launcher 会在 guard 前删除 discovery。
- T1 只启动进程内临时 HTTP fixture，未启动正式/长驻服务，未读取账号或恢复真实 desired loops。
- T2 新增 `server-singleton-guard.mjs`，完成 canonical physical path、SHA-256 named-pipe key、同 key 排他、重试同一 guard、owner 识别、fail-closed 与幂等 release。
- T3 接入 server 生命周期与 discovery v2；HTTP/restore/scheduler 前取得 guard，starting/ready/stopping 与 health 对齐，startup 失败完整 rollback，旧 owner 不能清新记录。
- T4 更新 start/stop/CLI：launcher 不提前删除 discovery，stop 使用 session token + instanceId，fallback 只处理已验证 owner 进程树，direct CLI 可复用健康 owner。
- 自动验收：singleton/runtime/package/entrypoint 专项 32 项通过；现有 server 29 项通过；`npm run check` 通过；PowerShell parser 通过；全量 `npm test` 973/973 通过。
- Windows 短生命周期跨进程 crash fixture 已证明 owner 被强制终止后 named pipe 自动释放；未启动真实账号或游戏请求。
- 早期尝试曾被执行策略在启动前拦截；该状态已由后续真实可见控制台验收取代，不再是发布阻断。

## 2026-08-10 可见正式/绿色包验收

- 使用两个现有账号记录的隔离副本创建绿色包；没有复制 desired running 或 active-task，也没有发起游戏请求。
- 绿色包从可见 `start-system.cmd` 启动 v2 owner，在真实 v1 服务占用 43722 时安全使用 43723；第二次启动复用同一 instanceId，没有监听 43724。停止后 owner 退出并清锁，重新启动取得新 instanceId，再次停止成功。
- 使用物理 `正式根目录/release/xjskp-sync-multi-next` 结构复测根级 `.cmd → .ps1 → Node` 重定向：双启动只保留同一 PID/instanceId、没有额外端口；stop 后 owner/端口/lock 全部收敛；随后重新启动和停止成功。
- 可见入口始终保持前台窗口；测试结束后没有遗留临时 server、named-pipe owner 或可见验证控制台。
- 真实 runtime 保持 v1 owner PID 16224/port 43722 健康，账号 2088412652822060 的 running/active 状态和账号 2088802400753333 的 stopped 状态未改变。

## 2026-08-10 风险复审补强

- 后续风险复审确认 `cmd /c` 的 `0xC000013A` 来自无自动化契约的 pause；新增 `XJSKP_NO_PAUSE=1`，默认双击仍暂停，自动化入口不再等待按键。
- 同次真实复测发现根级包装器在括号块内提前展开 `%ERRORLEVEL%`，会把 release 子脚本失败码吞成 0；已把 6 个根级包装器改为无括号重定向并增加真实 cmd 子进程退出码回归。
- 隔离正式目录复测结果：server-running reset 返回 1 且零事务，原 instanceId 健康；stop 返回 0，owner/lock 均收敛。
- 退出码回归已增加 `finally` 删除其自行创建的临时目录；复跑前后既有目录数保持 19，不再继续制造残留。

## 下一步

1. 本规格已 Accepted，`profile-settings-concurrency-hardening` 的 singleton 前置门槛已解除。
2. 后续若进入并发规格 T5，仍必须执行其规定的 quiescent cutover；本验收不授权在线 v1/v2 混跑升级。
