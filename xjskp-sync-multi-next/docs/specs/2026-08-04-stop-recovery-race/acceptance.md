# 用户停止与自动恢复竞态修复验收

Status: Complete

- [x] `desired-runs` 瞬时 `EPERM` 会重试并最终写入正式文件。
- [x] `desired-runs` 不遗留本次 `.tmp` 文件。
- [x] 目标状态持久化失败不会阻止当前 worker 停止。
- [x] 用户停止退出不会安排恢复定时器。
- [x] watchdog 保留已有 `session-expired` 终态，不改写为 `stalled`。
- [x] 真实无终态卡死仍按 `stalled` 自动恢复。
- [x] `npm run check` 通过。
- [x] 停止/恢复定向测试通过：7/7。
- [x] 全量 `npm test` 通过：794/794，失败 0、跳过 0。
- [x] 官方脚本重启后，真实“启动循环 → 停止任务”连续观察约 20 秒，8 次采样均为 `runningCount=0`、`desiredState=stopped`、`recoveryPending=false`、`lastReason=user-stopped`，且停止后日志无继续写入。
