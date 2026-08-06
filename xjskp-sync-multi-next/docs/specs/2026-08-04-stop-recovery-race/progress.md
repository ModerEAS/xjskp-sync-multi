# 用户停止与自动恢复竞态修复进度

Status: Complete

## 2026-08-04：日志诊断与规格冻结

- 10:49:40 的用户停止目标只写入临时文件，正式 `desired-runs` 状态未替换。
- 同期自动化日志多次出现 `EPERM: operation not permitted, rename ...tmp -> garden-status.json`。
- 10:46:13 的循环在 10:53:27 同时出现 `session-expired` 与 `workerStalled`，最终按可恢复 `stalled` 处理。
- 正式目标仍为 `running`，因此 10:53:30 按第一次恢复的 2 秒退避自动启动新循环。
- 10:54:09 的第二次用户停止成功；修复前实时状态已确认无活动 worker、目标为 `stopped`。

## 2026-08-04：实现与离线验证

- `desired-runs` 同账号写入改为串行队列，并对 `EPERM / EBUSY / EACCES` 使用有界短退避重试和临时文件兜底清理。
- 停止流程改为先取消恢复并终止活动 worker，再安全持久化 `stopped`；最终落盘失败会返回 `persistenceWarning`，但不阻断实际停止。
- watchdog 在 worker 已上报结构化退出原因时保留该终态；只有无终态的真实卡死才写入 `stalled`。
- 新增并通过 5 个竞态回归测试；连同网络异常恢复和真实卡死恢复共 7/7 通过。
- `work/system-process-manager.test.mjs` 全部 55/55 通过，`npm run check` 通过。
- 全量 `npm test` 通过：794/794，失败 0、跳过 0。

## 2026-08-04：正式运行包验证

- 使用 `work/stop-system.ps1` 停止旧服务，确认 43722 端口释放。
- 使用 `work/start-system.ps1 -Port 43722` 启动正式包，健康检查确认 PID 19012、根目录和端口正确。
- 账号 2088412652822060 启动到 `automationReady` 后执行用户停止，接口返回 `stopped=true`、`reason=user-stopped`，没有 `persistenceWarning`。
- 停止后连续约 20 秒、8 次采样均保持 `runningCount=0`、`desiredState=stopped`、`recoveryPending=false`、`recoveryStatus=stopped`，没有自动复启。
- 最新日志 `auto-plant-20260804-111344.log` 在停止后的观察窗口内未继续写入。
- 实机启动在停止请求完成前已进入首轮：土地 1001 完成一次采收并增加 18 经验，土地 1002 的采收请求被用户停止打断；未继续执行后续循环。
