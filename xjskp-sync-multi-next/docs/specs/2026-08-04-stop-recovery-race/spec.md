# 用户停止与自动恢复竞态修复规格

Status: Complete
Date: 2026-08-04

## 目标

修复 Windows 偶发 `EPERM` 文件替换失败时，用户点击“停止任务”却未真正终止 worker，随后又被 watchdog 自动恢复的问题。

## 已确认根因

- `desired-runs/<profile>.json` 先写临时文件再 `rename`；瞬时 `EPERM` 没有重试和清理。
- 停止流程先等待目标状态落盘，再调用实际 worker 停止；落盘异常会截断停止流程。
- worker 已上报 `session-expired` 时，watchdog 仍可能把同一次退出覆盖为可恢复的 `stalled`。

## 实现规则

1. 用户停止必须先取消待执行的恢复任务，并保证当前 worker 的停止不受目标状态落盘失败影响。
2. `desired-runs` 同账号写入必须串行；Windows `EPERM / EBUSY / EACCES` 使用有界短退避重试。
3. 写入成功或最终失败后都不得遗留本次临时文件。
4. 用户停止的持久化最终失败时，当前 worker 仍必须退出，且本次退出不得安排自动恢复；同时记录明确运行时警告。
5. watchdog 发现已有结构化终态时保留原始原因，不得把 `session-expired`、经验保护或用户停止覆盖为 `stalled`。
6. 正常网络异常和真正无终态的 worker 卡死仍保持原有自动恢复能力。

## 明确排除

- 不修改种植、订单、水滴、经验或活动业务规则。
- 不清理历史日志、运行状态或用户现有未提交改动。
- 不更换端口、账号凭据或并发配置。

## 验证边界

- 先用注入式离线测试模拟 `EPERM` 和 watchdog 竞态。
- 运行 `npm run check`、定向测试和全量 `npm test`。
- 通过官方 `work/stop-system.ps1` / `work/start-system.ps1` 重启当前控制台。
- 真实验证只执行启动循环和用户停止，不额外扩大账号业务操作范围。
